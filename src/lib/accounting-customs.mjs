import { parseCustomsNumber, validateCustomsOffice } from './customs-number.mjs';

export const CUSTOMS_PAGE_SIZE = 50;
export const CUSTOMS_DIAGNOSTIC_MAX_BYTES = 4 * 1024 * 1024; // 4 MiB exact server limit

/**
 * Client-side pre-check before uploading the binary XLS to POST /api/contabilidad/pedimentos/diagnostico.
 * Server still enforces OLE2 header, 4 MiB streaming limit, single sheet "Pedimentos", and company label.
 */
export function validateCustomsDiagnosticFile(file) {
  if (!file) {
    return { valid: false, error: 'Selecciona el archivo binario .xls de Pedimentos (CONTPAQi).' };
  }
  const name = String(file.name || '').trim();
  const lower = name.toLowerCase();
  if (!lower.endsWith('.xls')) {
    return {
      valid: false,
      error: 'Solo se admite el reporte binario .xls sin formato de CONTPAQi (no .xlsx ni .csv).',
    };
  }
  const size = Number(file.size ?? 0);
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: 'El archivo seleccionado está vacío.' };
  }
  if (size > CUSTOMS_DIAGNOSTIC_MAX_BYTES) {
    return {
      valid: false,
      error: 'El archivo excede el máximo de 4 MiB. El servidor rechaza archivos mayores sin entregar muestras parciales.',
    };
  }
  return { valid: true, error: null };
}

/**
 * Validates an operator-selected inclusive cutoff date (AAAA-MM-DD) matching route.js.
 */
export function validateCustomsCutoffDay(day) {
  const clean = String(day ?? '').trim();
  if (!clean) {
    return { valid: false, day: null, error: 'Selecciona una fecha de corte (AAAA-MM-DD) para cruzar recepciones.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean) || !Number.isFinite(Date.parse(clean)) || new Date(clean).toISOString().slice(0, 10) !== clean) {
    return { valid: false, day: null, error: 'La fecha de corte debe ser una fecha calendario válida (AAAA-MM-DD).' };
  }
  return { valid: true, day: clean, error: null };
}

export const CUSTOMS_POOL_STATE_META = {
  approved: {
    code: 'approved',
    label: 'Aprobada',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  blocked: {
    code: 'blocked',
    label: 'Bloqueada',
    badge: 'bg-amber-100 text-amber-900 border-amber-200',
  },
  excluded: {
    code: 'excluded',
    label: 'Excluida',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export const CUSTOMS_HOLD_STATE_LABELS = {
  reserved: 'Reservado (borrador)',
  pending_pac: 'Enviado al PAC',
  uncertain_timeout: 'Respuesta incierta PAC (retenido)',
  issued: 'Facturado (CFDI emitido)',
  released: 'Liberado',
  rejected: 'Rechazado por PAC',
};

export const CUSTOMS_OFFICES_MX = {
  '16': 'Manzanillo, Col.',
  '20': 'Matamoros, Tamps.',
  '24': 'Nuevo Laredo, Tamps.',
  '27': 'Nogales, Son.',
  '30': 'Reynosa, Tamps.',
  '40': 'Tijuana, B.C.',
  '43': 'Veracruz, Ver.',
  '47': 'AICM, CDMX',
  '51': 'Lázaro Cárdenas, Mich.',
  '64': 'Querétaro, Qro.',
  '65': 'Toluca, Edo. Méx.',
  '80': 'Colombia, N.L.',
  '81': 'Altamira, Tamps.',
  '85': 'AIFA, Edo. Méx.',
};

/**
 * Normalizes a pedimento string to its 15-digit canonical key (e.g. "261639046012987").
 * Delegates strict validation to shared customs-number.mjs. Returns null if invalid.
 */
export function normalizeCustomsNumber(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace(/^'/, '').replace(/^(\d{2}) (\d{2}) (\d{4}) (\d{7})$/, '$1$2$3$4');
  try {
    return parseCustomsNumber(cleaned).number;
  } catch {
    return null;
  }
}

/**
 * Formats a 15-digit canonical pedimento into the official SAT CFDI 4.0 21-character
 * format with double spaces: "AA  AA  PPPP  NNNNNNN".
 */
export function formatSatPedimento(canonicalOrRaw) {
  const key = normalizeCustomsNumber(canonicalOrRaw);
  if (!key) return String(canonicalOrRaw || '—');
  return parseCustomsNumber(key).formatted;
}

/**
 * Progressive input mask enforcing exact SAT pedimento segments (2 + 2 + 4 + 7 digits).
 */
export function maskSatPedimentoInput(raw) {
  const input = String(raw ?? '');
  const digits = input.replace(/ /g, '');
  // Preserve invalid input for correction. Never silently turn a paste into another valid number.
  if (!/^\d{0,15}$/.test(digits) || (digits.length === 15 && input.includes(' ') && !normalizeCustomsNumber(input))) return input;
  const parts = [];
  if (digits.length > 0) parts.push(digits.slice(0, 2));
  if (digits.length > 2) parts.push(digits.slice(2, 4));
  if (digits.length > 4) parts.push(digits.slice(4, 8));
  if (digits.length > 8) parts.push(digits.slice(8, 15));
  return parts.join('  ');
}

/**
 * Decodes year, customs office code (segment 2), patent (segment 3) and progressive (segment 4).
 */
export function decodeCustomsPedimento(canonicalOrRaw) {
  const key = normalizeCustomsNumber(canonicalOrRaw);
  if (!key) return null;
  const year = key.slice(0, 2);
  const officeCode = key.slice(2, 4);
  const patent = key.slice(4, 8);
  const progressive = key.slice(8, 15);
  return {
    canonical: key,
    satFormatted: formatSatPedimento(key),
    year,
    officeCode,
    officeLabel: CUSTOMS_OFFICES_MX[officeCode] || `Aduana ${officeCode}`,
    patent,
    progressive,
  };
}

/**
 * Flags a discrepancy when a declared customs office code or label conflicts with
 * segment 2 of the pedimento number (e.g. pedimento "26 51 ..." vs declared "16 - Manzanillo").
 */
export function detectCustomsOfficeMismatch(canonicalOrRaw, declaredOfficeCode = null, declaredOfficeName = null) {
  const decoded = decodeCustomsPedimento(canonicalOrRaw);
  if (!decoded) return null;
  const declaredCode = declaredOfficeCode ? String(declaredOfficeCode).trim().padStart(2, '0') : null;
  if (declaredCode) {
    try {
      validateCustomsOffice(decoded.canonical, declaredCode);
    } catch (err) {
      return err.message;
    }
  }
  const nameLower = String(declaredOfficeName || '').toLowerCase();
  if (nameLower) {
    if (nameLower.includes('manzanillo') && decoded.officeCode !== '16') {
      return `Discrepancia de aduana: etiqueta "${declaredOfficeName}" corresponde a aduana 16, pero el pedimento tiene clave ${decoded.officeCode} (${decoded.officeLabel}).`;
    }
    if ((nameLower.includes('lázaro') || nameLower.includes('lazaro')) && decoded.officeCode !== '51') {
      return `Discrepancia de aduana: etiqueta "${declaredOfficeName}" corresponde a aduana 51, pero el pedimento tiene clave ${decoded.officeCode} (${decoded.officeLabel}).`;
    }
    if (nameLower.includes('altamira') && decoded.officeCode !== '81') {
      return `Discrepancia de aduana: etiqueta "${declaredOfficeName}" corresponde a aduana 81, pero el pedimento tiene clave ${decoded.officeCode} (${decoded.officeLabel}).`;
    }
  }
  return null;
}

/**
 * Compact display format with single spaces for tables: "AA AA PPPP NNNNNNN".
 */
export function formatCompactPedimento(canonicalOrRaw) {
  const key = normalizeCustomsNumber(canonicalOrRaw);
  if (!key) return String(canonicalOrRaw || '—');
  return `${key.slice(0, 2)} ${key.slice(2, 4)} ${key.slice(4, 8)} ${key.slice(8, 15)}`;
}

export function generateCustomsRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function normalizeSkuToken(val) {
  return String(val || '').trim().toUpperCase();
}

export function parseSkuListInput(raw) {
  if (Array.isArray(raw)) {
    const unique = [];
    const seen = new Set();
    for (const item of raw) {
      const token = normalizeSkuToken(item);
      if (token && !seen.has(token)) {
        seen.add(token);
        unique.push(token);
      }
    }
    return unique;
  }
  return parseSkuListInput(String(raw || '').split(/[\s,;]+/));
}

export function isCustomsRpcMissingError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('could not find the function') &&
    (msg.includes('customs_read') || msg.includes('customs_save') || msg.includes('customs_activate'))
  );
}

/**
 * Validates and builds the exact JSON payload expected by public.customs_save(p_request, p_previous, p_data).
 * Mirrors every constraint in 20261231000538_customs_opening.sql.
 */
export function buildCustomsSavePayload(draft = {}) {
  const errors = [];
  const cutoff = String(draft.cutoff || '').trim();
  const sha256 = String(draft.sha256 || '').trim().toLowerCase();
  const rawPools = Array.isArray(draft.pools) ? draft.pools : [];

  if (!cutoff || Number.isNaN(Date.parse(cutoff))) {
    errors.push('Captura una fecha y hora de corte válida (ISO-8601).');
  }
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    errors.push('Se requiere la huella SHA-256 (64 caracteres hex) del archivo de corte.');
  }
  if (rawPools.length === 0) {
    errors.push('Agrega al menos una partida documental de apertura.');
  }

  const seenNumberCode = new Set();
  const seenApprovedNumberSku = new Set();
  const cleanPools = [];

  for (let i = 0; i < rawPools.length; i += 1) {
    const row = rawPools[i] || {};
    const idx = i + 1;
    const number = normalizeCustomsNumber(row.number);
    const code = normalizeSkuToken(row.code);
    const unit = String(row.unit || '').trim();
    const state = String(row.state || '').trim();
    const evidence = String(row.evidence || '').trim();
    const office = String(row.declared_office ?? '').trim();
    if (office && !/^\d{2}$/.test(office)) errors.push(`Partida #${idx}: clave de aduana inválida.`);
    if (state === 'approved' && number) {
      try { validateCustomsOffice(number, office); }
      catch (err) { errors.push(`Partida #${idx}: ${err.message}`); }
    }
    const qtyNum = Number(row.qty);
    const skus = parseSkuListInput(row.skus || []);

    if (!number) {
      errors.push(`Partida #${idx}: el pedimento debe tener exactamente 15 dígitos.`);
    }
    if (!code) {
      errors.push(`Partida #${idx}: captura el código documental original (en mayúsculas).`);
    }
    if (!unit) {
      errors.push(`Partida #${idx}: la unidad de medida es obligatoria.`);
    }
    if (!/^\d+$/.test(String(row.qty ?? '')) || !Number.isSafeInteger(qtyNum) || qtyNum < 0) {
      errors.push(`Partida #${idx}: la cantidad debe ser un entero mayor o igual a 0.`);
    }
    if (!CUSTOMS_POOL_STATE_META[state]) {
      errors.push(`Partida #${idx}: estado inválido (usa approved, blocked o excluded).`);
    }
    if (!evidence) {
      errors.push(`Partida #${idx}: la referencia de evidencia es obligatoria.`);
    }
    if (state === 'approved' && skus.length === 0) {
      errors.push(`Partida #${idx} (${code || '?'}): una partida aprobada requiere al menos un SKU respaldado.`);
    }

    if (number && code) {
      const ncKey = `${number}::${code}`;
      if (seenNumberCode.has(ncKey)) {
        errors.push(`Partida #${idx}: el par pedimento ${number} / código ${code} está duplicado.`);
      } else {
        seenNumberCode.add(ncKey);
      }
    }

    if (number && state === 'approved') {
      for (const sku of skus) {
        const nsKey = `${number}::${sku}`;
        if (seenApprovedNumberSku.has(nsKey)) {
          errors.push(`Partida #${idx}: el SKU ${sku} está duplicado en partidas aprobadas del pedimento ${number}.`);
        } else {
          seenApprovedNumberSku.add(nsKey);
        }
      }
    }

    cleanPools.push({
      declared_office: office || null,
      number: number || String(row.number || ''),
      code,
      unit,
      qty: Number.isSafeInteger(qtyNum) ? qtyNum : 0,
      state,
      evidence,
      skus,
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    payload: {
      cutoff,
      sha256,
      pools: cleanPools,
    },
  };
}

/**
 * Applies configurable company family equivalences (e.g. family code -> allowed variant SKUs)
 * to matching pools WITHOUT ever duplicating rows or multiplying quantities across colors.
 */
export function applyFamilyEquivalences(pools = [], equivalences = []) {
  const map = new Map();
  for (const eq of equivalences || []) {
    const code = normalizeSkuToken(eq?.code);
    const skus = parseSkuListInput(eq?.skus || []);
    if (code && skus.length > 0) {
      map.set(code, skus);
    }
  }
  return (pools || []).map((pool) => {
    const code = normalizeSkuToken(pool.code);
    if (pool.reasons?.some(r => ['erp_only','receipts_pending','no_exact_match'].includes(r)))
      return { ...pool, state:'blocked', skus:[] };
    if (!map.has(code)) return { ...pool };
    return {
      ...pool,
      skus: [...map.get(code)],
    };
  });
}

/**
 * Builds the suggested allocation plan for a single SKU (for PedimentoAllocationPicker),
 * consuming oldest eligible approved pools first (e.g. 7 from A + 93 from B = 100).
 * Never produces negative remainders.
 */
export function suggestPedimentoAllocation(pools = [], sku, requestedQty) {
  const targetSku = normalizeSkuToken(sku);
  const need = Number(requestedQty);
  if (!targetSku || !Number.isSafeInteger(need) || need <= 0) {
    return { complete: false, remainingNeed: Math.max(0, need || 0), allocations: [] };
  }

  const eligible = (pools || [])
    .filter(
      (p) =>
        p.state === 'approved' &&
        Number(p.available || 0) > 0 &&
        Array.isArray(p.skus) &&
        p.skus.some((k) => normalizeSkuToken(k) === targetSku)
    )
    .sort((a, b) => Number(a.id || 0) - Number(b.id || 0));

  let left = need;
  const allocations = [];
  for (const pool of eligible) {
    if (left <= 0) break;
    const avail = Number(pool.available || 0);
    const take = Math.min(avail, left);
    allocations.push({
      id: pool.id,
      number: pool.number,
      code: pool.code,
      unit: pool.unit,
      available: avail,
      qty: take,
      remaining: avail - take,
      sharedFamily: Array.isArray(pool.skus) && pool.skus.length > 1,
    });
    left -= take;
  }

  return {
    complete: left === 0,
    remainingNeed: left,
    allocations,
  };
}

/**
 * Deep structural comparison for dirty-state / conflict checks.
 */
export function sameCustomsJson(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((item, idx) => sameCustomsJson(item, b[idx]));
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameCustomsJson(a[k], b[k]))
  );
}

/**
 * Strictly synthetic preview dataset (zero real company pedimentos or SKUs)
 * for visual validation while 20261231000538 remains local-only.
 */
export function createSyntheticCustomsPreviewData() {
  const items = [
    {
      id: 101,
      rev: 1,
      number: '261600000000001',
      declared_office: '16',
      code: 'ITEM-DEMO',
      unit: 'PZA',
      qty: 7,
      state: 'approved',
      evidence: 'Reporte ejemplo sintético · lote A',
      skus: ['SKU-A'],
      reserved: 0,
      billed: 0,
      available: 7,
    },
    {
      id: 102,
      rev: 1,
      number: '261600000000002',
      declared_office: '16',
      code: 'ITEM-DEMO',
      unit: 'PZA',
      qty: 500,
      state: 'approved',
      evidence: 'Reporte ejemplo sintético · lote B',
      skus: ['SKU-A'],
      reserved: 0,
      billed: 0,
      available: 500,
    },
    {
      id: 103,
      rev: 1,
      number: '261600000000003',
      code: 'FAMILIA-DEMO',
      unit: 'PZA',
      qty: 1200,
      state: 'approved',
      evidence: 'Equivalencia histórica compartida (no replicada por color)',
      skus: ['VAR-ROJO', 'VAR-AZUL', 'VAR-GRIS'],
      reserved: 100,
      billed: 250,
      available: 850,
    },
    {
      id: 104,
      rev: 1,
      number: '261600000000004',
      code: 'PENDIENTE-DEMO',
      unit: 'SET',
      qty: 4,
      state: 'blocked',
      evidence: 'Pendiente de cotejo documental antes de aprobar',
      skus: [],
      reserved: 0,
      billed: 0,
      available: 0,
    },
  ];

  return {
    synthetic: true,
    rev: 1,
    active: false,
    cutoff: '2026-12-31T23:59:59-06:00',
    sha256: 'a'.repeat(64),
    items,
    next_cursor: null,
    totals: [
      { unit: 'PZA', pools: 3, available: 1357, reserved: 100, billed: 250 },
      { unit: 'SET', pools: 1, available: 0, reserved: 0, billed: 0 },
    ],
  };
}

export const RECONCILE_REASON_META = {
  office_mismatch: {
    code: 'office_mismatch',
    label: 'Discrepancia de aduana (etiqueta ≠ pedimento)',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  office_unverified: {
    code: 'office_unverified',
    label: 'Aduana sin verificar en catálogo',
    severity: 'medium',
    badge: 'bg-amber-100 text-amber-900 border-amber-200',
  },
  split_required: {
    code: 'split_required',
    label: 'Requiere desglose multi-pedimento',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  already_in_erp: {
    code: 'already_in_erp',
    label: 'Conflicto: marcado sin uso pero ya existe en ERP',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  receipts_pending: {
    code: 'receipts_pending',
    label: 'Solo CONTPAQi · falta cruzar recepciones',
    severity: 'high',
    badge: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  erp_only: {
    code: 'erp_only',
    label: 'Solo en ERP (sin recepción en portal)',
    severity: 'low',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  unit_mismatch: {
    code: 'unit_mismatch',
    label: 'Unidad incompatible entre ERP y recepción',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  purchase_mismatch: {
    code: 'purchase_mismatch',
    label: 'Compra ERP ≠ cantidad recibida',
    severity: 'medium',
    badge: 'bg-amber-100 text-amber-900 border-amber-200',
  },
  code_missing: {
    code: 'code_missing',
    label: 'SKU ausente en pedimento ya registrado en ERP',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  usage_unknown: {
    code: 'usage_unknown',
    label: 'Uso en facturación desconocido (saldo no determinado)',
    severity: 'high',
    badge: 'bg-amber-100 text-amber-900 border-amber-200',
  },
  verify_other_movements: {
    code: 'verify_other_movements',
    label: 'Sin uso confirmado · verificar evidencia y movimientos',
    severity: 'medium',
    badge: 'bg-sky-100 text-sky-900 border-sky-200',
  },
  historical_sku_and_opening_required: {
    code: 'historical_sku_and_opening_required',
    label: 'Histórico pendiente de SKU y cotejo de apertura',
    severity: 'high',
    badge: 'bg-purple-100 text-purple-900 border-purple-200',
  },
  no_exact_match: {
    code: 'no_exact_match',
    label: 'Falta cruce exacto con recepción',
    severity: 'medium',
    badge: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  unit_unverified: {
    code: 'unit_unverified',
    label: 'Unidad documental por confirmar',
    severity: 'medium',
    badge: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  already_claimed: {
    code: 'already_claimed',
    label: 'Partida ya incluida previamente',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-900 border-rose-300',
  },
  date_required: {
    code: 'date_required',
    label: 'Falta fecha de recepción',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  sku_required: {
    code: 'sku_required',
    label: 'Falta SKU en recepción',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  number_or_split_required: {
    code: 'number_or_split_required',
    label: 'Falta pedimento único o requiere desglose',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  quantity_required: {
    code: 'quantity_required',
    label: 'Cantidad de recepción inválida',
    severity: 'high',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

export function translateReconcileReason(reason) {
  return RECONCILE_REASON_META[reason]?.label || reason;
}

export const CUSTOMS_OPENING_CATEGORY_META = {
  erp_balance: {
    key: 'erp_balance',
    label: 'Saldos ERP',
    shortLabel: 'Saldo ERP',
    description: 'Partidas originadas en reporte histórico ERP (saldo único por par/familia)',
    badge: 'bg-indigo-50 text-indigo-900 border-indigo-200',
  },
  matched_purchase: {
    key: 'matched_purchase',
    label: 'Compras cotejadas',
    shortLabel: 'Compra cotejada',
    description: 'Partidas ERP con recepción cotejada en portal',
    badge: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  additional_receipt: {
    key: 'additional_receipt',
    label: 'Recepciones adicionales',
    shortLabel: 'Recepción adicional',
    description: 'Recepciones fuera del ERP por verificar antes de apertura',
    badge: 'bg-sky-50 text-sky-900 border-sky-200',
  },
  without_receipt: {
    key: 'without_receipt',
    label: 'Sin recepción asociada',
    shortLabel: 'Sin recepción asociada',
    description: 'Saldos históricos ERP sin recepción equivalente registrada en portal',
    badge: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  pending_clarification: {
    key: 'pending_clarification',
    label: 'Pendientes de aclaración',
    shortLabel: 'Pendiente de aclaración',
    description: 'Discrepancia de aduana, verificación con originales, uso desconocido o vínculo pendiente',
    badge: 'bg-amber-50 text-amber-950 border-amber-300',
  },
};

function stripAccentsLowerText(val) {
  return String(val || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const CLARIFICATION_REASONS = new Set([
  'office_mismatch',
  'office_unverified',
  'split_required',
  'already_in_erp',
  'unit_mismatch',
  'unit_unverified',
  'purchase_mismatch',
  'code_missing',
  'usage_unknown',
  'historical_sku_and_opening_required',
  'already_claimed',
  'date_required',
  'sku_required',
  'number_or_split_required',
  'quantity_required',
]);

/**
 * Classifies a documentary opening pool/row into the 5 Block 6 review views:
 * - Saldos ERP (`isErpBalance`)
 * - Compras cotejadas (`matched_purchase`)
 * - Recepciones adicionales (`additional_receipt`)
 * - Partidas sin recepción asociada (`without_receipt`)
 * - Documentos pendientes de aclaración (`needsClarification` / `pending_clarification`)
 *
 * Shared-family rule: a pool with multiple variant SKUs (`skus.length > 1`)
 * counts its quantity ONCE per `(number, code)` pool and NEVER multiplies by variants.
 */
export function classifyCustomsOpeningPool(pool = {}) {
  const reasons = Array.isArray(pool.reasons) ? pool.reasons : [];
  const rawClass = stripAccentsLowerText(pool.classification || pool.clasificacion || '');
  const rawObs = stripAccentsLowerText(pool.observation || pool.observacion || '');
  const skus = Array.isArray(pool.skus) ? pool.skus.filter(Boolean) : [];

  const hasClarificationReason = reasons.some((r) => CLARIFICATION_REASONS.has(r));
  const hasClarificationObs =
    rawObs.includes('cotejar aduana') ||
    rawObs.includes('verificar con originales') ||
    rawObs.includes('verificar producto') ||
    rawObs.includes('unidad portal por confirmar') ||
    rawObs.includes('unidad por confirmar') ||
    rawObs.includes('pendiente') ||
    rawClass.includes('por vincular') ||
    rawClass.includes('aclaracion');
  const needsClarification =
    hasClarificationReason ||
    hasClarificationObs ||
    pool.qty === null ||
    pool.qty === undefined;

  const isAdditionalReceipt =
    pool.source === 'receipt' ||
    rawClass.includes('fuera del erp') ||
    rawClass.includes('recepcion adicional');

  const isPendingLink =
    rawClass.includes('por vincular') ||
    reasons.includes('historical_sku_and_opening_required');

  const isErpBalance = !isAdditionalReceipt && !isPendingLink && (pool.source === 'erp' || pool.purchased != null || pool.availableErp != null);

  const isWithoutReceipt =
    rawClass.includes('sin recepcion') ||
    reasons.includes('erp_only') ||
    reasons.includes('no_exact_match') ||
    (isErpBalance && (pool.received === null || pool.received === undefined) && !rawClass.includes('compra cotejada'));

  const isMatchedPurchase =
    !isAdditionalReceipt &&
    !isPendingLink &&
    !isWithoutReceipt &&
    (rawClass.includes('compra cotejada') || (isErpBalance && pool.received !== null && pool.received !== undefined));

  let primaryCategory = 'pending_clarification';
  if (isPendingLink) {
    primaryCategory = 'pending_clarification';
  } else if (isAdditionalReceipt) {
    primaryCategory = 'additional_receipt';
  } else if (isMatchedPurchase) {
    primaryCategory = 'matched_purchase';
  } else if (isWithoutReceipt) {
    primaryCategory = 'without_receipt';
  }

  return {
    primaryCategory,
    isErpBalance,
    isMatchedPurchase,
    isAdditionalReceipt,
    isWithoutReceipt,
    needsClarification,
    isSharedFamily: skus.length > 1,
    variantCount: skus.length,
    meta: CUSTOMS_OPENING_CATEGORY_META[primaryCategory],
  };
}

function parseCsvRowsRfc4180(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
}

function parseOptionalNonNegInt(raw) {
  const s = String(raw ?? '').trim().replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

/**
 * Parses a local documentary opening reconciliation CSV (read-only preview, never activates balances).
 * Supports the 12-column schema:
 * Pedimento, Código origen, Unidad, Clasificación, Compra ERP, Recibido portal,
 * Disponible ERP, Por verificar fuera ERP, SKU recepción, Operación, Observación, Estado.
 *
 * Shared-family guarantee: rows with multiple SKUs in `SKU recepción` stay a SINGLE pool
 * with shared quantity (never duplicated per variant).
 */
export function parseCustomsReconciliationCsv(csvText, { fileName = 'conciliacion.csv' } = {}) {
  const rawRows = parseCsvRowsRfc4180(csvText);
  if (rawRows.length < 2) {
    return {
      ok: false,
      error: 'El archivo CSV está vacío o no contiene filas de datos.',
      diagnostic: null,
    };
  }

  const headers = rawRows[0].map((h) => stripAccentsLowerText(h));
  const colIdx = (candidates) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxPedimento = colIdx(['pedimento']);
  const idxCodigo = colIdx(['codigo origen', 'codigo']);
  const idxUnidad = colIdx(['unidad']);
  const idxClasif = colIdx(['clasificacion']);
  const idxCompraErp = colIdx(['compra erp']);
  const idxRecibido = colIdx(['recibido portal', 'recibido']);
  const idxDispErp = colIdx(['disponible erp']);
  const idxFueraErp = colIdx(['por verificar fuera erp', 'fuera erp']);
  const idxSkuRec = colIdx(['sku recepcion', 'sku']);
  const idxOperacion = colIdx(['operacion']);
  const idxObs = colIdx(['observacion']);
  const idxEstado = colIdx(['estado']);

  if (idxPedimento < 0 || idxCodigo < 0 || idxClasif < 0) {
    return {
      ok: false,
      error: 'El CSV no contiene las columnas mínimas esperadas (Pedimento, Código origen, Clasificación).',
      diagnostic: null,
    };
  }

  const pools = [];
  const pending = [];
  const officeIssues = [];
  const seen = new Set();

  for (let r = 1; r < rawRows.length; r += 1) {
    const cols = rawRows[r];
    const get = (idx) => (idx >= 0 ? String(cols[idx] ?? '').trim() : '');

    const rawPed = get(idxPedimento);
    const number = normalizeCustomsNumber(rawPed);
    const invalid = error => ({ok:false, error: 'Fila ' + (r+1) + ' · ' + error, diagnostic:null});
    if (!number || !get(idxCodigo) || !get(idxUnidad) || !get(idxClasif) || cols.length !== headers.length)
      return invalid('Revisa pedimento, código, unidad y clasificación.');
    const key = number + '|' + normalizeSkuToken(get(idxCodigo));
    if (seen.has(key)) return invalid('Pedimento y código repetidos. Revisa el saldo antes de continuar.');
    seen.add(key);
    for (const idx of [idxCompraErp, idxRecibido, idxDispErp, idxFueraErp]) {
      const value = get(idx);
      if (value && (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(value) ||
          !Number.isSafeInteger(parseOptionalNonNegInt(value))))
        return invalid('Las cantidades deben ser enteras y no negativas.');
    }
    const code = normalizeSkuToken(get(idxCodigo)) || `ROW-${r}`;
    const unit = normalizeSkuToken(get(idxUnidad)) || 'PZA';
    const classification = get(idxClasif);
    const classNorm = stripAccentsLowerText(classification);
    const purchased = parseOptionalNonNegInt(get(idxCompraErp));
    const received = parseOptionalNonNegInt(get(idxRecibido));
    const availableErp = parseOptionalNonNegInt(get(idxDispErp));
    const outsideErp = parseOptionalNonNegInt(get(idxFueraErp));
    const skuRecRaw = get(idxSkuRec);
    const operation = get(idxOperacion);
    const observation = get(idxObs);
    const obsNorm = stripAccentsLowerText(observation);
    const statusLabel = get(idxEstado) || 'Sin activar';

    const skus = parseSkuListInput(skuRecRaw.replace(/\//g, ','));

    // Rows explicitly marked as pending historical linking go into the separate pending queue
    if (classNorm.includes('por vincular')) {
      pending.push({
        id: `csv-pending-${r}`,
        number: normalizeCustomsNumber(rawPed) || rawPed,
        operation_number: operation || null,
        sku: skus[0] || code,
        qty: availableErp ?? outsideErp ?? received ?? purchased ?? 0,
        unit,
        classification,
        evidence: observation || classification,
        reason: 'historical_sku_and_opening_required',
      });
      continue;
    }

    const isAdditional = classNorm.includes('fuera del erp') || classNorm.includes('recepcion adicional');
    const isWithoutReceipt = classNorm.includes('sin recepcion');

    const reasons = [];
    if (obsNorm.includes('cotejar aduana')) {
      reasons.push('office_mismatch');
      const decoded = decodeCustomsPedimento(number);
      officeIssues.push({
        number,
        code,
        warehouse: operation || 'CSV Cotejo',
        label: observation,
        expected: decoded?.officeCode || null,
        reported: 'Por verificar',
        reason: 'office_mismatch',
      });
    }
    if (obsNorm.includes('unidad portal por confirmar') || obsNorm.includes('unidad por confirmar')) reasons.push('unit_unverified');
    if (isWithoutReceipt) reasons.push('erp_only');
    if (isAdditional) reasons.push('verify_other_movements');
    if (obsNorm.includes('verificar con originales')) reasons.push('split_required');

    const qty = isAdditional ? outsideErp ?? received : availableErp;

    pools.push({
      number,
      code,
      unit,
      qty,
      state: 'blocked', // Strictly blocked in read-only reconciliation preview
      statusLabel,
      source: isAdditional ? 'receipt' : 'erp',
      classification,
      observation,
      operation: operation || null,
      purchased,
      received,
      availableErp,
      outsideErp,
      skus,
      reasons,
      evidence: observation || null,
    });
  }

  return {
    ok: true,
    error: null,
    diagnostic: {
      stage: 'opening_csv_preview',
      fileName,
      blockCount: rawRows.length - 1,
      officeIssues,
      pools,
      pending,
    },
  };
}

/**
 * Formats a documentary reconciliation quantity strictly distinguishing:
 * - null / undefined -> "Desconocido" (NEVER converted to 0)
 * - 0 -> "0 (Agotado)"
 * - > 0 -> formatted integer
 */
export function formatDocumentaryQty(qty) {
  if (qty === null || qty === undefined) return 'Desconocido';
  const n = Number(qty);
  if (!Number.isFinite(n)) return 'Desconocido';
  if (n === 0) return '0 (Agotado)';
  return n.toLocaleString('es-MX', { maximumFractionDigits: 0 });
}

/**
 * Summarizes a Phase 2 reconciliation diagnostic strictly separating counts by:
 * 1) warehouse blocks (officeIssues),
 * 2) documentary pairs (pools), and
 * 3) distinct pedimento numbers,
 * without ever summing overlapping exception groups or treating qty=null as 0.
 */
export function summarizeReconciliationDiagnostic(diagnostic = {}) {
  const pools = Array.isArray(diagnostic?.pools) ? diagnostic.pools : [];
  const pending = Array.isArray(diagnostic?.pending) ? diagnostic.pending : [];
  const officeIssues = Array.isArray(diagnostic?.officeIssues) ? diagnostic.officeIssues : [];

  const uniqueNumbers = new Set();
  const numbersWithOfficeIssue = new Set();
  const numbersWithAnyException = new Set();
  const reasonPairCounts = new Map();
  const unitBuckets = new Map();

  let erpPools = 0;
  let receiptPools = 0;
  let positiveQtyPools = 0;
  let exhaustedQtyPools = 0;
  let unknownQtyPools = 0;
  let sharedFamilyPools = 0;
  let receiptsPendingPairs = 0;
  let proposalPools = 0;
  let officeIssuePairs = 0;
  let officeIssuePositivePairs = 0;

  for (const p of pools) {
    if (p.number) uniqueNumbers.add(p.number);
    if (p.source === 'erp') erpPools += 1;
    else receiptPools += 1;

    if (Array.isArray(p.skus) && p.skus.length > 1) sharedFamilyPools += 1;
    if (p.proposal && Array.isArray(p.proposal.skus) && p.proposal.skus.length > 0) proposalPools += 1;

    const reasons = Array.isArray(p.reasons) ? p.reasons : [];
    if (reasons.length > 0 && p.number) numbersWithAnyException.add(p.number);
    if (reasons.includes('receipts_pending')) receiptsPendingPairs += 1;

    const hasOfficeIssue = reasons.includes('office_mismatch') || reasons.includes('office_unverified');
    if (hasOfficeIssue) {
      officeIssuePairs += 1;
      if (p.number) numbersWithOfficeIssue.add(p.number);
      if (p.qty !== null && p.qty !== undefined && Number(p.qty) > 0) {
        officeIssuePositivePairs += 1;
      }
    }

    for (const r of reasons) {
      reasonPairCounts.set(r, (reasonPairCounts.get(r) || 0) + 1);
    }

    const unit = String(p.unit || 'SIN_UNIDAD').toUpperCase();
    if (!unitBuckets.has(unit)) {
      unitBuckets.set(unit, {
        unit,
        erpKnownQty: 0,
        receiptKnownQty: 0,
        knownPools: 0,
        exhaustedPools: 0,
        unknownPools: 0,
      });
    }
    const bucket = unitBuckets.get(unit);

    if (p.qty === null || p.qty === undefined) {
      unknownQtyPools += 1;
      bucket.unknownPools += 1;
    } else if (Number(p.qty) === 0) {
      exhaustedQtyPools += 1;
      bucket.exhaustedPools += 1;
      bucket.knownPools += 1;
    } else {
      positiveQtyPools += 1;
      bucket.knownPools += 1;
      if (p.source === 'erp') bucket.erpKnownQty += Number(p.qty);
      else bucket.receiptKnownQty += Number(p.qty);
    }
  }

  for (const issue of officeIssues) {
    if (issue?.number) numbersWithOfficeIssue.add(issue.number);
  }

  const stage = typeof diagnostic?.stage === 'string' ? diagnostic.stage : null;
  const blockCount = Number.isSafeInteger(diagnostic?.blockCount) ? diagnostic.blockCount : null;
  const lineCount = Number.isSafeInteger(diagnostic?.lineCount) ? diagnostic.lineCount : null;
  const day = typeof diagnostic?.day === 'string' ? diagnostic.day : null;
  const snapshot = typeof diagnostic?.snapshot === 'string' ? diagnostic.snapshot : null;

  const pendingReasonCounts = new Map();
  for (const item of pending) {
    const r = String(item?.reason || 'unknown');
    pendingReasonCounts.set(r, (pendingReasonCounts.get(r) || 0) + 1);
  }

  // 5-view Block 6 Documentary Opening Classification (shared-family pools counted ONCE, never per variant)
  const makeCatBucket = () => ({
    pairs: 0,
    positivePairs: 0,
    exhaustedPairs: 0,
    unknownPairs: 0,
    sharedFamilyPairs: 0,
    qtyByUnit: {},
  });
  const addToCat = (bucket, p, isSharedFamily) => {
    bucket.pairs += 1;
    if (isSharedFamily) bucket.sharedFamilyPairs += 1;
    const u = String(p.unit || 'SIN_UNIDAD').toUpperCase();
    if (p.qty === null || p.qty === undefined) {
      bucket.unknownPairs += 1;
    } else if (Number(p.qty) === 0) {
      bucket.exhaustedPairs += 1;
    } else {
      bucket.positivePairs += 1;
      bucket.qtyByUnit[u] = (bucket.qtyByUnit[u] || 0) + Number(p.qty);
    }
  };

  const erpBalance = makeCatBucket();
  const matchedPurchase = makeCatBucket();
  const additionalReceipt = makeCatBucket();
  const withoutReceipt = makeCatBucket();
  const pendingClarificationPools = makeCatBucket();

  for (const p of pools) {
    const cls = classifyCustomsOpeningPool(p);
    if (cls.isErpBalance) addToCat(erpBalance, p, cls.isSharedFamily);
    if (cls.primaryCategory === 'matched_purchase') addToCat(matchedPurchase, p, cls.isSharedFamily);
    if (cls.primaryCategory === 'additional_receipt') addToCat(additionalReceipt, p, cls.isSharedFamily);
    if (cls.primaryCategory === 'without_receipt') addToCat(withoutReceipt, p, cls.isSharedFamily);
    if (cls.needsClarification) addToCat(pendingClarificationPools, p, cls.isSharedFamily);
  }

  const byOpeningCategory = {
    erpBalance,
    matchedPurchase,
    additionalReceipt,
    withoutReceipt,
    pendingClarification: {
      ...pendingClarificationPools,
      pendingItems: pending.length,
      totalItems: pendingClarificationPools.pairs + pending.length,
      officeMismatchPairs: officeIssuePairs,
    },
  };

  return {
    stage,
    day,
    snapshot,
    lineCount,
    isErpOnlyPreview: stage === 'erp_only_preview' || (stage !== 'receipt_exact_preview' && stage !== 'opening_csv_preview' && pools.length > 0 && receiptsPendingPairs === pools.length),
    isReceiptExactPreview: stage === 'receipt_exact_preview',
    isOpeningCsvPreview: stage === 'opening_csv_preview',
    byOpeningCategory,
    byNumber: {
      totalUniqueNumbers: uniqueNumbers.size,
      numbersWithOfficeIssue: numbersWithOfficeIssue.size,
      numbersWithAnyException: numbersWithAnyException.size,
    },
    byPair: {
      totalPools: pools.length,
      erpPools,
      receiptPools,
      positiveQtyPools,
      exhaustedQtyPools,
      unknownQtyPools,
      sharedFamilyPools,
      receiptsPendingPairs,
      proposalPools,
      officeIssuePairs,
      officeIssuePositivePairs,
      byReason: Array.from(reasonPairCounts.entries())
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    },
    byBlock: {
      totalBlocks: blockCount,
      officeIssueBlocks: officeIssues.length,
    },
    byUnitKnownOnly: Array.from(unitBuckets.values()).sort((a, b) => a.unit.localeCompare(b.unit)),
    pendingCount: pending.length,
    pendingByReason: Array.from(pendingReasonCounts.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    splitPendingCount: pending.filter((x) => x.reason === 'split_required').length,
    numberOrSplitPendingCount: pending.filter((x) => x.reason === 'number_or_split_required').length,
    alreadyClaimedPendingCount: pending.filter((x) => x.reason === 'already_claimed').length,
    historicalPendingCount: pending.filter((x) => x.reason === 'historical_sku_and_opening_required').length,
  };
}

/**
 * Strictly synthetic Phase 2 diagnostic preview (zero real company SKUs, pedimentos or RFCs)
 * covering unknown qty (null), exhausted (0), shared family, office_mismatch, split_required and historical pending.
 */
export function createSyntheticReconcilePreviewData() {
  return {
    synthetic: true,
    sha256: 'b'.repeat(64),
    officeIssues: [
      { number: '265100000000005', code: 'ITEM-B', warehouse: 'ALMACEN-1', label: 'MANZANILLO', expected: '51', reported: '16', reason: 'office_mismatch' },
      { number: '265100000000005', code: 'ITEM-B', warehouse: 'ALMACEN-2', label: 'MANZANILLO', expected: '51', reported: '16', reason: 'office_mismatch' },
    ],
    pools: [
      {
        number: '261600000000001',
        code: 'FAM-DEMO',
        unit: 'PZA',
        qty: 850,
        state: 'blocked',
        source: 'erp',
        purchased: 1200,
        received: 1200,
        skus: ['VAR-ROJO', 'VAR-AZUL', 'VAR-GRIS'],
        links: [{ id: 'rec-1', sku: 'VAR-ROJO', qty: 600 }, { id: 'rec-2', sku: 'VAR-AZUL', qty: 600 }],
        reasons: [],
        evidence: 'b'.repeat(64),
      },
      {
        number: '261600000000002',
        code: 'ITEM-AGOTADO',
        unit: 'PZA',
        qty: 0,
        state: 'blocked',
        source: 'erp',
        purchased: 500,
        received: 500,
        skus: ['ITEM-AGOTADO'],
        links: [{ id: 'rec-3', sku: 'ITEM-AGOTADO', qty: 500 }],
        reasons: [],
        evidence: 'b'.repeat(64),
      },
      {
        number: '265100000000005',
        code: 'ITEM-B',
        unit: 'PZA',
        qty: 290,
        state: 'blocked',
        source: 'erp',
        purchased: 290,
        received: 290,
        skus: ['ITEM-B'],
        links: [{ id: 'rec-4', sku: 'ITEM-B', qty: 290 }],
        reasons: ['office_mismatch'],
        evidence: 'b'.repeat(64),
      },
      {
        number: '261600000000009',
        code: 'ITEM-SIN-CONFIRMAR',
        unit: 'PZA',
        qty: null,
        state: 'blocked',
        source: 'receipt',
        purchased: null,
        received: 400,
        skus: ['ITEM-SIN-CONFIRMAR'],
        links: [{ id: 'rec-5', sku: 'ITEM-SIN-CONFIRMAR', qty: 400 }],
        reasons: ['usage_unknown'],
        evidence: null,
      },
      {
        number: '261600000000010',
        code: 'ITEM-NUEVO',
        unit: 'PZA',
        qty: 1500,
        state: 'blocked',
        source: 'receipt',
        purchased: null,
        received: 1500,
        skus: ['ITEM-NUEVO'],
        links: [{ id: 'rec-6', sku: 'ITEM-NUEVO', qty: 1500 }],
        reasons: ['verify_other_movements'],
        evidence: 'Confirmación preliminar Dirección (pendiente evidencia servidor)',
      },
    ],
    pending: [
      {
        id: 'rec-multi-1',
        sku: 'ITEM-MULTI',
        qty: 1200,
        numbers: ['261600000000020', '261600000000021'],
        reason: 'split_required',
      },
      {
        number: '261600000000099',
        qty: 4,
        unit: 'SET',
        evidence: 'Expediente histórico sin SKU confirmado',
        reason: 'historical_sku_and_opening_required',
      },
    ],
  };
}
