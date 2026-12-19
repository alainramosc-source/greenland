// Pure helpers for Inbox pagination, composite keyset cursors, incremental sync,
// cross-conversation safety, server-side search filters, and message status reconciliation.

export const TERMINAL_MESSAGE_STATUSES = new Set(['read', 'failed']);

function toTimestampMs(value) {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? 0 : ms;
}

function compareStrings(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

/**
 * Deterministic ascending comparator on (timestamp, id).
 * Matches PostgreSQL `ORDER BY <tsField> ASC, id ASC` (including millisecond ties).
 */
export function compareTimestampIdAsc(a, b, tsField = 'created_at') {
  const diff = toTimestampMs(a?.[tsField]) - toTimestampMs(b?.[tsField]);
  if (diff !== 0) return diff;
  // Tie-break on raw ISO string (preserves microsecond precision if present), then id
  const rawDiff = compareStrings(a?.[tsField], b?.[tsField]);
  if (rawDiff !== 0) return rawDiff;
  return compareStrings(a?.id, b?.id);
}

/**
 * Deterministic descending comparator on (timestamp, id).
 * Matches PostgreSQL `ORDER BY <tsField> DESC, id DESC`.
 */
export function compareTimestampIdDesc(a, b, tsField = 'last_message_at') {
  return compareTimestampIdAsc(b, a, tsField);
}

/**
 * Extracts a composite keyset cursor `{ ts, id }` from a database row.
 */
export function extractCursor(row, tsField) {
  if (!row || !row.id || !row[tsField]) return null;
  return { ts: String(row[tsField]), id: String(row.id) };
}

/**
 * Compares two cursors `{ ts, id }` in ascending order.
 */
export function compareCursorsAsc(a, b) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const diff = toTimestampMs(a.ts) - toTimestampMs(b.ts);
  if (diff !== 0) return diff;
  const rawDiff = compareStrings(a.ts, b.ts);
  if (rawDiff !== 0) return rawDiff;
  return compareStrings(a.id, b.id);
}

/**
 * Advances an authoritative server-confirmed poll cursor ONLY from server-polled rows
 * (never from Realtime payloads). Guarantees the cursor never moves backward and never
 * jumps past unpolled intermediate rows.
 */
export function advancePollCursor(currentCursor, polledRows, tsField) {
  let next = currentCursor || null;
  for (const row of polledRows || []) {
    const candidate = extractCursor(row, tsField);
    if (!candidate) continue;
    if (!next || compareCursorsAsc(candidate, next) > 0) {
      next = candidate;
    }
  }
  return next;
}

/**
 * Builds a PostgREST `.or(...)` filter expression for a composite `(tsField, id)` cursor.
 * - direction === 'before': rows strictly older than cursor (for DESC pagination)
 * - direction === 'after':  rows strictly newer than cursor (for ASC incremental polling)
 */
export function buildCompositeCursorFilter(tsField, cursor, direction = 'before') {
  if (!cursor?.ts || !cursor?.id) return null;
  const op = direction === 'after' ? 'gt' : 'lt';
  const safeTs = String(cursor.ts).replace(/"/g, '');
  const safeId = String(cursor.id).replace(/"/g, '');
  return `${tsField}.${op}."${safeTs}",and(${tsField}.eq."${safeTs}",id.${op}."${safeId}")`;
}

/**
 * Combines one or two PostgREST OR-expression strings with logical AND inside a single
 * `.or(...)` call (`and(or(A),or(B))`), avoiding duplicate `or=` query parameters.
 */
export function combineOrFiltersWithAnd(orFilterA, orFilterB) {
  if (orFilterA && orFilterB) {
    return `and(or(${orFilterA}),or(${orFilterB}))`;
  }
  return orFilterA || orFilterB || null;
}

/**
 * Sanitizes user search text before embedding inside a PostgREST `ilike` filter.
 */
export function sanitizePostgrestSearch(rawTerm) {
  return String(rawTerm || '')
    .replace(/[%*,()"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds the PostgREST `.or(...)` expression for searching conversations on the server
 * across `last_message_preview` and matched `contact_id`s.
 */
export function buildConversationSearchOrFilter(sanitizedTerm, matchedContactIds = []) {
  if (!sanitizedTerm) return null;
  const clauses = [`last_message_preview.ilike."%${sanitizedTerm}%"`];
  const validIds = (matchedContactIds || [])
    .map((id) => String(id || '').replace(/"/g, '').trim())
    .filter(Boolean);
  if (validIds.length > 0) {
    clauses.push(`contact_id.in.(${validIds.join(',')})`);
  }
  return clauses.join(',');
}

/**
 * Checks whether a conversation row matches the currently active search/platform/unread filters.
 * Used to keep server-filtered views up to date when live Realtime/poll updates arrive.
 */
export function matchesConversationFilters(conv, { searchTerm = '', platformFilter = null, showUnreadOnly = false } = {}) {
  if (!conv) return false;
  if (platformFilter && conv.platform !== platformFilter) return false;
  if (showUnreadOnly && !(Number(conv.unread_count) > 0)) return false;
  const q = String(searchTerm || '').trim().toLowerCase();
  if (q) {
    const inName = String(conv.contact_name || '').toLowerCase().includes(q);
    const inPhone = String(conv.contact_phone || '').toLowerCase().includes(q);
    const inPreview = String(conv.last_message_preview || '').toLowerCase().includes(q);
    if (!inName && !inPhone && !inPreview) return false;
  }
  return true;
}

/**
 * Merges incoming messages into the active chat list safely:
 * - Drops any message belonging to a different conversation when `expectedConversationId` is set
 * - Deduplicates by `id` (updating fields such as `status` if already present)
 * - Reconciles optimistic (`opt-*`) messages with their persisted counterparts
 * - Sorts persisted messages deterministically by `(created_at ASC, id ASC)` so out-of-order
 *   messages recovered by incremental polling land in their exact chronological slot.
 */
export function mergeMessagesChronologically(prevMessages = [], incomingMessages = [], options = {}) {
  const { expectedConversationId = null } = options;
  const filteredIncoming = (incomingMessages || []).filter((m) => {
    if (!m || !m.id) return false;
    if (expectedConversationId && m.conversation_id && m.conversation_id !== expectedConversationId) {
      return false;
    }
    return true;
  });

  if (filteredIncoming.length === 0) return prevMessages;

  const persistedMap = new Map();
  const optimistic = [];

  for (const m of prevMessages || []) {
    if (!m || !m.id) continue;
    if (String(m.id).startsWith('opt-')) {
      optimistic.push(m);
    } else {
      persistedMap.set(m.id, m);
    }
  }

  let changed = false;

  for (const incoming of filteredIncoming) {
    if (String(incoming.id).startsWith('opt-')) {
      optimistic.push(incoming);
      changed = true;
      continue;
    }

    const existing = persistedMap.get(incoming.id);
    if (existing) {
      const merged = { ...existing, ...incoming };
      const diff = Object.keys(incoming).some((k) => existing[k] !== merged[k]);
      if (diff) {
        persistedMap.set(incoming.id, merged);
        changed = true;
      }
    } else {
      const optIdx = optimistic.findIndex(
        (m) => m.content === incoming.content && m.direction === incoming.direction
      );
      if (optIdx >= 0) {
        optimistic.splice(optIdx, 1);
      }
      persistedMap.set(incoming.id, incoming);
      changed = true;
    }
  }

  if (!changed) return prevMessages;

  const sortedPersisted = Array.from(persistedMap.values()).sort((a, b) =>
    compareTimestampIdAsc(a, b, 'created_at')
  );
  return [...sortedPersisted, ...optimistic];
}

/**
 * Merges incoming conversations into a list, deduplicating by `id` and sorting
 * deterministically by `(last_message_at DESC, id DESC)`.
 */
export function mergeConversationsByRecency(prevConversations = [], incomingConversations = []) {
  if (!incomingConversations || incomingConversations.length === 0) return prevConversations;

  const byId = new Map();
  for (const c of prevConversations || []) {
    if (c?.id) byId.set(c.id, c);
  }
  for (const c of incomingConversations) {
    if (!c?.id) continue;
    const existing = byId.get(c.id);
    byId.set(c.id, existing ? { ...existing, ...c } : c);
  }

  return Array.from(byId.values()).sort((a, b) =>
    compareTimestampIdDesc(a, b, 'last_message_at')
  );
}

/**
 * Returns the IDs of persisted outbound messages whose delivery/read status is still non-terminal
 * (`pending`, `sending`, `sent`, `delivered`), capped to the most recent `maxCount`.
 */
export function getPendingStatusMessageIds(messages = [], maxCount = 30) {
  const pending = [];
  for (let i = (messages || []).length - 1; i >= 0 && pending.length < maxCount; i--) {
    const m = messages[i];
    if (!m || !m.id || String(m.id).startsWith('opt-')) continue;
    if (m.direction !== 'outbound') continue;
    if (TERMINAL_MESSAGE_STATUSES.has(m.status)) continue;
    pending.push(m.id);
  }
  return pending;
}

/**
 * Applies `{ id, status }` updates returned from the database to the current message array.
 * Returns the original array reference if no status actually changed.
 */
export function applyMessageStatusUpdates(prevMessages = [], statusRows = []) {
  if (!statusRows || statusRows.length === 0) return prevMessages;
  const statusById = new Map();
  for (const row of statusRows) {
    if (row?.id && row.status) statusById.set(row.id, row.status);
  }
  if (statusById.size === 0) return prevMessages;

  let changed = false;
  const next = prevMessages.map((m) => {
    const nextStatus = statusById.get(m.id);
    if (nextStatus && nextStatus !== m.status) {
      changed = true;
      return { ...m, status: nextStatus };
    }
    return m;
  });
  return changed ? next : prevMessages;
}
