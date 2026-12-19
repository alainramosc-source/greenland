import {
  extractCursor,
  advancePollCursor,
  buildCompositeCursorFilter,
  combineOrFiltersWithAnd,
  sanitizePostgrestSearch,
  buildConversationSearchOrFilter,
  matchesConversationFilters,
  mergeMessagesChronologically,
  mergeConversationsByRecency,
  getPendingStatusMessageIds,
  applyMessageStatusUpdates,
} from './inbox-sync';

describe('Inbox sync & pagination helpers (5 audit findings)', () => {
  test('Finding 1: builds server-side search filter combinable with composite cursor in one PostgREST .or()', () => {
    const clean = sanitizePostgrestSearch('  María, (844)%*  ');
    expect(clean).toBe('María 844');

    const searchOr = buildConversationSearchOrFilter(clean, ['contact-1', 'contact-2']);
    expect(searchOr).toBe('last_message_preview.ilike."%María 844%",contact_id.in.(contact-1,contact-2)');

    const cursorOr = buildCompositeCursorFilter(
      'last_message_at',
      { ts: '2026-12-19T06:00:00.000+00:00', id: 'conv-60' },
      'before'
    );
    const combined = combineOrFiltersWithAnd(searchOr, cursorOr);
    expect(combined).toBe(
      'and(or(last_message_preview.ilike."%María 844%",contact_id.in.(contact-1,contact-2)),or(last_message_at.lt."2026-12-19T06:00:00.000+00:00",and(last_message_at.eq."2026-12-19T06:00:00.000+00:00",id.lt."conv-60")))'
    );

    expect(
      matchesConversationFilters(
        { contact_name: 'María González', platform: 'whatsapp', unread_count: 2 },
        { searchTerm: 'maría', platformFilter: 'whatsapp', showUnreadOnly: true }
      )
    ).toBe(true);
    expect(
      matchesConversationFilters(
        { contact_name: 'María González', platform: 'instagram', unread_count: 0 },
        { searchTerm: 'maría', platformFilter: 'whatsapp', showUnreadOnly: true }
      )
    ).toBe(false);
  });

  test('Finding 2: Realtime delivering a newer message does not advance poll cursor or drop missed earlier messages', () => {
    const m0 = { id: 'm0', conversation_id: 'chat-1', direction: 'inbound', content: 'Hola', created_at: '2026-12-19T10:00:00.000Z' };
    const m1 = { id: 'm1', conversation_id: 'chat-1', direction: 'inbound', content: 'Missed during blip', created_at: '2026-12-19T10:00:01.000Z' };
    const m2 = { id: 'm2', conversation_id: 'chat-1', direction: 'inbound', content: 'Arrived via Realtime', created_at: '2026-12-19T10:00:03.000Z' };

    // Initial server load establishes authoritative poll cursor at m0
    let pollCursor = advancePollCursor(null, [m0], 'created_at');
    expect(pollCursor).toEqual({ ts: m0.created_at, id: 'm0' });

    // Realtime delivers m2 first; pollCursor MUST NOT change
    let msgs = mergeMessagesChronologically([m0], [m2], { expectedConversationId: 'chat-1' });
    expect(msgs.map(m => m.id)).toEqual(['m0', 'm2']);
    expect(pollCursor).toEqual({ ts: m0.created_at, id: 'm0' });

    // Next incremental poll queries after pollCursor (m0) and recovers [m1, m2]
    const polled = [m1, m2];
    pollCursor = advancePollCursor(pollCursor, polled, 'created_at');
    msgs = mergeMessagesChronologically(msgs, polled, { expectedConversationId: 'chat-1' });

    // m1 is recovered in exact chronological order before m2, with zero duplicates
    expect(msgs.map(m => m.id)).toEqual(['m0', 'm1', 'm2']);
    expect(pollCursor).toEqual({ ts: m2.created_at, id: 'm2' });
  });

  test('Finding 3: composite (timestamp, id) cursor preserves records sharing identical timestamps', () => {
    const sameTs = '2026-12-19T10:00:00.000Z';
    const rowA = { id: '00000000-0000-0000-0000-000000000001', conversation_id: 'c1', created_at: sameTs, content: 'A' };
    const rowB = { id: '00000000-0000-0000-0000-000000000002', conversation_id: 'c1', created_at: sameTs, content: 'B' };

    const beforeCursor = extractCursor(rowB, 'created_at');
    const beforeFilter = buildCompositeCursorFilter('created_at', beforeCursor, 'before');
    expect(beforeFilter).toBe(
      `created_at.lt."${sameTs}",and(created_at.eq."${sameTs}",id.lt."${rowB.id}")`
    );

    const afterCursor = extractCursor(rowA, 'created_at');
    const afterFilter = buildCompositeCursorFilter('created_at', afterCursor, 'after');
    expect(afterFilter).toBe(
      `created_at.gt."${sameTs}",and(created_at.eq."${sameTs}",id.gt."${rowA.id}")`
    );

    // Deterministic tie-breaking order on identical timestamps
    const mergedMsgs = mergeMessagesChronologically([rowB], [rowA], { expectedConversationId: 'c1' });
    expect(mergedMsgs.map(m => m.id)).toEqual([rowA.id, rowB.id]);

    const mergedConvs = mergeConversationsByRecency(
      [{ id: rowA.id, last_message_at: sameTs }],
      [{ id: rowB.id, last_message_at: sameTs }]
    );
    expect(mergedConvs.map(c => c.id)).toEqual([rowB.id, rowA.id]);
  });

  test('Finding 4: rejects messages belonging to a different conversation to prevent cross-chat leakage', () => {
    const chatBMsg = { id: 'b-1', conversation_id: 'chat-B', direction: 'inbound', content: 'Hola B', created_at: '2026-12-19T10:05:00.000Z' };
    const staleChatAMsg = { id: 'a-old', conversation_id: 'chat-A', direction: 'inbound', content: 'Old A', created_at: '2026-12-19T09:00:00.000Z' };

    const result = mergeMessagesChronologically([chatBMsg], [staleChatAMsg], {
      expectedConversationId: 'chat-B',
    });
    expect(result).toEqual([chatBMsg]);
  });

  test('Finding 5: selects only non-terminal outbound messages for status refresh and reconciles delivery/read updates', () => {
    const messages = [
      { id: 'm1', direction: 'inbound', status: 'delivered' },
      { id: 'm2', direction: 'outbound', status: 'read' },
      { id: 'm3', direction: 'outbound', status: 'failed' },
      { id: 'm4', direction: 'outbound', status: 'sent' },
      { id: 'm5', direction: 'outbound', status: 'delivered' },
      { id: 'opt-123', direction: 'outbound', status: 'sending' },
    ];

    const pendingIds = getPendingStatusMessageIds(messages);
    expect(pendingIds).toEqual(['m5', 'm4']);

    const unchanged = applyMessageStatusUpdates(messages, [{ id: 'm4', status: 'sent' }]);
    expect(unchanged).toBe(messages);

    const updated = applyMessageStatusUpdates(messages, [
      { id: 'm4', status: 'delivered' },
      { id: 'm5', status: 'read' },
    ]);
    expect(updated.find(m => m.id === 'm4').status).toBe('delivered');
    expect(updated.find(m => m.id === 'm5').status).toBe('read');
    // Terminal and inbound rows remain untouched
    expect(updated.find(m => m.id === 'm2').status).toBe('read');
    expect(updated.find(m => m.id === 'm3').status).toBe('failed');
  });
});
