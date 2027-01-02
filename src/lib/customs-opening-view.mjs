import { decodeCustomsPedimento, formatSatPedimento } from './accounting-customs.mjs';

export const CUSTOMS_OPENING_UI_PAGE_SIZE = 50;
export const CUSTOMS_OPENING_FETCH_PAGE_SIZE = 100; // Contract max limit for customs_read (1..100)

function toNonNegNumber(val) {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function normSearch(val) {
  return String(val ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/**
 * Paginates ALL rows from `customs_read` pinning `p_rev` after page 1 and advancing `p_after = next_cursor`
 * until `next_cursor === null`.
 *
 * Guarantees:
 * - Never silently truncates at 50 or 100 rows.
 * - Deduplicates by `id` and detects stalled/looping cursors.
 * - If ANY page fails, stops immediately with `{ ok: false, incomplete: true }` and never presents
 *   the partial result as a definitive dataset or export.
 */
export async function fetchAllCustomsOpeningPages(
  readPageFn,
  { rev = null, pageSize = CUSTOMS_OPENING_FETCH_PAGE_SIZE, filters = {}, maxPages = 200 } = {}
) {
  if (typeof readPageFn !== 'function') {
    return {
      ok: false,
      incomplete: true,
      error: 'No se proporcionó lector paginado de apertura documental.',
      rev: 0,
      active: false,
      cutoff: null,
      sha256: null,
      items: [],
      totals: [],
      pagesLoaded: 0,
    };
  }

  const safeLimit = Math.max(1, Math.min(100, Number(pageSize) || 100));
  const collected = [];
  const seenIds = new Set();
  let pinnedRev = rev ?? null;
  let after = 0;
  let active = false;
  let cutoff = null;
  let sha256 = null;
  let totals = [];
  let pagesLoaded = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    let res;
    try {
      res = await readPageFn({
        p_rev: pinnedRev,
        p_after: after,
        p_limit: safeLimit,
        ...filters,
      });
    } catch (err) {
      return {
        ok: false,
        incomplete: true,
        failedPage: page,
        error: err?.message || `Error al consultar la página ${page} de la apertura documental.`,
        rev: pinnedRev || 0,
        active,
        cutoff,
        sha256,
        items: collected,
        totals,
        pagesLoaded,
      };
    }

    if (res?.error) {
      return {
        ok: false,
        incomplete: true,
        failedPage: page,
        error: res.error?.message || String(res.error) || `Error en página ${page} de customs_read.`,
        rev: pinnedRev || 0,
        active,
        cutoff,
        sha256,
        items: collected,
        totals,
        pagesLoaded,
      };
    }

    const data = res?.data ?? res;
    if (!data || !Array.isArray(data.items)) {
      return {
        ok: false,
        incomplete: true,
        failedPage: page,
        error: `Respuesta inválida en página ${page} de apertura documental.`,
        rev: pinnedRev || 0,
        active,
        cutoff,
        sha256,
        items: collected,
        totals,
        pagesLoaded,
      };
    }

    if (pinnedRev === null && data.rev !== undefined && data.rev !== null) {
      pinnedRev = Number(data.rev);
    }
    active = Boolean(data.active);
    if (data.cutoff) cutoff = data.cutoff;
    if (data.sha256) sha256 = data.sha256;
    if (Array.isArray(data.totals) && totals.length === 0) {
      totals = data.totals;
    }

    pagesLoaded += 1;
    let added = 0;
    for (const item of data.items) {
      const idKey = String(item?.id ?? `${item?.number || ''}::${item?.code || ''}`);
      if (seenIds.has(idKey)) continue;
      seenIds.add(idKey);
      collected.push(item);
      added += 1;
    }

    const nextCursor = data.next_cursor ?? null;
    if (nextCursor === null || nextCursor === undefined) {
      const expectedTotalPools = totals.reduce((sum, t) => sum + Number(t?.pools || 0), 0);
      const countMatchesTotals = expectedTotalPools === 0 || collected.length === expectedTotalPools;
      return {
        ok: true,
        incomplete: false,
        failedPage: null,
        error: null,
        rev: pinnedRev || 0,
        active,
        cutoff,
        sha256,
        items: collected,
        totals,
        pagesLoaded,
        countMatchesTotals,
      };
    }

    if (added === 0 || nextCursor === after) {
      return {
        ok: false,
        incomplete: true,
        failedPage: page,
        error: 'Se detectó repetición de cursor en la apertura documental; la descarga se detuvo como incompleta.',
        rev: pinnedRev || 0,
        active,
        cutoff,
        sha256,
        items: collected,
        totals,
        pagesLoaded,
      };
    }

    after = nextCursor;
  }

  return {
    ok: false,
    incomplete: true,
    failedPage: maxPages,
    error: `La consulta superó el límite de seguridad (${maxPages} páginas) y se marcó como incompleta.`,
    rev: pinnedRev || 0,
    active,
    cutoff,
    sha256,
    items: collected,
    totals,
    pagesLoaded,
  };
}

/**
 * Resolves a human-readable product description for a documentary pool from an optional
 * `productsBySku` lookup map (keyed by uppercase SKU). Never invents descriptions.
 */
export function resolvePoolDescription(pool = {}, productsBySku = {}) {
  if (pool?.description) return String(pool.description).trim();
  const candidates = [...(Array.isArray(pool?.skus) ? pool.skus : []), pool?.code].filter(Boolean);
  const names = [];
  const seen = new Set();
  for (const rawSku of candidates) {
    const skuKey = String(rawSku).trim().toUpperCase();
    const match = productsBySku?.[skuKey];
    const label = typeof match === 'string' ? match : match?.name || match?.description || '';
    if (label && !seen.has(label)) {
      seen.add(label);
      names.push(label);
    }
  }
  return names.join(' / ');
}

/**
 * Filters documentary opening pools by SKU, product description, pedimento (15-digit or spaced),
 * family/origin code, availability (available / exhausted / reserved / billed), unit (PZA / SET),
 * and shared-family toggle.
 */
export function filterCustomsOpeningPools(
  items = [],
  { query = '', availability = 'ALL', unit = 'ALL', sharedOnly = false, productsBySku = {} } = {}
) {
  const qNorm = normSearch(query);
  const qCompact = qNorm.replace(/\s+/g, '');
  const unitFilter = String(unit || 'ALL').toUpperCase();

  return (items || []).filter((p) => {
    const poolUnit = String(p?.unit || 'SIN_UNIDAD').toUpperCase();
    if (unitFilter !== 'ALL' && poolUnit !== unitFilter) return false;

    const available = toNonNegNumber(p?.available);
    const reserved = toNonNegNumber(p?.reserved);
    const billed = toNonNegNumber(p?.billed);
    if (availability === 'AVAILABLE' && available <= 0) return false;
    if (availability === 'EXHAUSTED' && available !== 0) return false;
    if (availability === 'RESERVED' && reserved <= 0) return false;
    if (availability === 'BILLED' && billed <= 0) return false;

    const skus = Array.isArray(p?.skus) ? p.skus : [];
    if (sharedOnly && skus.length <= 1) return false;

    if (qNorm) {
      const pedCompact = String(p?.number || '').replace(/\s+/g, '').toUpperCase();
      const codeNorm = normSearch(p?.code);
      const skuMatch = skus.some((s) => normSearch(s).includes(qNorm));
      const descNorm = normSearch(resolvePoolDescription(p, productsBySku));
      const evidenceNorm = normSearch(p?.evidence);
      const matches =
        (qCompact && pedCompact.includes(qCompact)) ||
        codeNorm.includes(qNorm) ||
        skuMatch ||
        descNorm.includes(qNorm) ||
        evidenceNorm.includes(qNorm);
      if (!matches) return false;
    }

    return true;
  });
}

/**
 * Summarizes documentary opening balances strictly separated by unit (e.g., PZA vs SET).
 * NEVER sums PZA and SET into a single blended total.
 */
export function summarizeCustomsOpeningByUnit(items = [], serverTotals = null) {
  const map = new Map();

  for (const p of items || []) {
    const unit = String(p?.unit || 'SIN_UNIDAD').toUpperCase();
    if (!map.has(unit)) {
      map.set(unit, {
        unit,
        pools: 0,
        initial: 0,
        reserved: 0,
        billed: 0,
        available: 0,
        availablePools: 0,
        exhaustedPools: 0,
        sharedFamilyPools: 0,
      });
    }
    const bucket = map.get(unit);
    const qty = toNonNegNumber(p?.qty);
    const reserved = toNonNegNumber(p?.reserved);
    const billed = toNonNegNumber(p?.billed);
    const available = toNonNegNumber(p?.available);

    bucket.pools += 1;
    bucket.initial += qty;
    bucket.reserved += reserved;
    bucket.billed += billed;
    bucket.available += available;
    if (available > 0) bucket.availablePools += 1;
    else bucket.exhaustedPools += 1;
    if (Array.isArray(p?.skus) && p.skus.length > 1) bucket.sharedFamilyPools += 1;
  }

  // When only a single server page is loaded, preserve server-computed full totals if items list is empty
  if (map.size === 0 && Array.isArray(serverTotals) && serverTotals.length > 0) {
    for (const t of serverTotals) {
      const unit = String(t?.unit || 'SIN_UNIDAD').toUpperCase();
      const reserved = toNonNegNumber(t?.reserved);
      const billed = toNonNegNumber(t?.billed);
      const available = toNonNegNumber(t?.available);
      map.set(unit, {
        unit,
        pools: toNonNegNumber(t?.pools),
        initial: available + reserved + billed,
        reserved,
        billed,
        available,
        availablePools: 0,
        exhaustedPools: 0,
        sharedFamilyPools: 0,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.unit.localeCompare(b.unit));
}

/**
 * Shared Excel builder for full paginated Apertura Documental export.
 * Keeps PZA and SET strictly separated in the summary sheet and flags incomplete datasets clearly.
 */
export function buildCustomsOpeningExcelSheets(
  items = [],
  { rev = 0, active = false, cutoff = null, incomplete = false, productsBySku = {} } = {}
) {
  const byUnit = summarizeCustomsOpeningByUnit(items);
  const statusTag = incomplete ? 'INCOMPLETO (NO DEFINITIVO)' : active ? 'ACTIVA' : 'SIN ACTIVAR';
  const cutoffStr = cutoff
    ? new Date(cutoff).toLocaleDateString('es-MX', { timeZone: 'America/Monterrey' })
    : '—';

  const summaryRows = byUnit.map((u) => ({
    'Unidad': u.unit,
    'Partidas': u.pools,
    'Con Saldo (>0)': u.availablePools,
    'Agotadas (0)': u.exhaustedPools,
    'Familias Compartidas': u.sharedFamilyPools,
    'Saldo Inicial': u.initial,
    'Reservado': u.reserved,
    'Facturado': u.billed,
    'Disponible': u.available,
    'Revisión': rev,
    'Fecha Corte (MTY)': cutoffStr,
    'Estatus': statusTag,
  }));

  const detailRows = (items || []).map((p) => {
    const decoded = decodeCustomsPedimento(p.number);
    const skus = Array.isArray(p.skus) ? p.skus : [];
    const desc = resolvePoolDescription(p, productsBySku);
    return {
      'ID Partida': p.id ?? '',
      'Pedimento (SAT)': formatSatPedimento(p.number),
      'Aduana': decoded ? `${decoded.officeCode} · ${decoded.officeLabel}` : '—',
      'Código / Familia': p.code || '',
      'SKUs Asociados': skus.join(' / '),
      'Descripción': desc || '—',
      'Familia Compartida': skus.length > 1 ? `Sí (${skus.length} variantes · saldo único)` : 'No',
      'Unidad': String(p.unit || '').toUpperCase(),
      'Saldo Inicial': toNonNegNumber(p.qty),
      'Reservado': toNonNegNumber(p.reserved),
      'Facturado': toNonNegNumber(p.billed),
      'Disponible': toNonNegNumber(p.available),
      'Estado': p.state || '—',
      'Revisión': rev,
      'Estatus Corte': statusTag,
    };
  });

  return {
    byUnit,
    summaryRows,
    detailRows,
  };
}
