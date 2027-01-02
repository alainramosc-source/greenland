/**
 * Unified POS (Venta en Mostrador) payment methods, labels, voucher validation,
 * and sales cut breakdown helpers.
 *
 * Design rules:
 * - Standardize card storage as `credit_card` (SAT 04) and `debit_card` (SAT 28),
 *   preserving full backward compatibility with legacy Spanish/English labels.
 * - Keep physical cash drawer (`efectivo`) strictly separated from cards and transfers.
 * - Never store full card numbers (PAN), CVV/CVC, or sensitive banking details.
 * - Keep bank and terminal completely generic/configurable (zero hardcoded brands).
 */

export const POS_PAYMENT_OPTIONS = [
  {
    value: 'Efectivo',
    canonical: 'efectivo',
    satCode: '01',
    label: 'Efectivo',
    shortLabel: 'Efectivo',
    satLabel: '01 · Efectivo',
    isCard: false,
    affectsCashDrawer: true,
    color: '#10b981',
  },
  {
    value: 'Transferencia',
    canonical: 'transferencia',
    satCode: '03',
    label: 'Transferencia',
    shortLabel: 'Transferencia',
    satLabel: '03 · Transferencia electrónica de fondos',
    isCard: false,
    affectsCashDrawer: false,
    color: '#3b82f6',
  },
  {
    value: 'credit_card',
    canonical: 'credit_card',
    satCode: '04',
    label: 'Tarjeta de Crédito',
    shortLabel: 'T. Crédito',
    satLabel: '04 · Tarjeta de crédito',
    isCard: true,
    affectsCashDrawer: false,
    color: '#7c3aed',
  },
  {
    value: 'debit_card',
    canonical: 'debit_card',
    satCode: '28',
    label: 'Tarjeta de Débito',
    shortLabel: 'T. Débito',
    satLabel: '28 · Tarjeta de débito',
    isCard: true,
    affectsCashDrawer: false,
    color: '#0891b2',
  },
];

const OPTION_BY_CANONICAL = Object.fromEntries(POS_PAYMENT_OPTIONS.map((o) => [o.canonical, o]));

const SAT_FORM_LABELS = {
  '01': '01 · Efectivo',
  '02': '02 · Cheque nominativo',
  '03': '03 · Transferencia electrónica de fondos',
  '04': '04 · Tarjeta de crédito',
  '28': '28 · Tarjeta de débito',
  '99': '99 · Por definir',
};

function stripAccentsLower(raw) {
  return String(raw || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Normalizes any stored POS payment_method value (canonical, SAT code, or legacy
 * Spanish/English label) into one of: 'efectivo' | 'transferencia' | 'credit_card' | 'debit_card' | 'other'.
 */
export function normalizePosPaymentMethod(raw) {
  const norm = stripAccentsLower(raw);
  if (!norm) return 'other';
  if (norm === 'efectivo' || norm === 'cash' || norm === '01') return 'efectivo';
  if (norm === 'transferencia' || norm === 'transfer' || norm === '03') return 'transferencia';
  if (
    norm === 'credit_card' ||
    norm === 'tarjeta de credito' ||
    norm === 'tarjeta_credito' ||
    norm === 'credito' ||
    norm === '04'
  ) {
    return 'credit_card';
  }
  if (
    norm === 'debit_card' ||
    norm === 'tarjeta de debito' ||
    norm === 'tarjeta_debito' ||
    norm === 'debito' ||
    norm === '28'
  ) {
    return 'debit_card';
  }
  return 'other';
}

/**
 * Maps a raw/selected payment value to its canonical database storage string:
 * 'Efectivo' | 'Transferencia' | 'credit_card' | 'debit_card' | null
 */
export function toStoredPosPaymentMethod(raw) {
  const canonical = normalizePosPaymentMethod(raw);
  return OPTION_BY_CANONICAL[canonical]?.value || null;
}

export function isPosCashPayment(raw) {
  return normalizePosPaymentMethod(raw) === 'efectivo';
}

export function isPosCardPayment(raw) {
  const canonical = normalizePosPaymentMethod(raw);
  return canonical === 'credit_card' || canonical === 'debit_card';
}

export function isValidPosPaymentMethod(raw) {
  return normalizePosPaymentMethod(raw) !== 'other';
}

export function getPosPaymentMeta(raw) {
  const canonical = normalizePosPaymentMethod(raw);
  return OPTION_BY_CANONICAL[canonical] || null;
}

/**
 * Single unified formatter for POS terminal, printed ticket, history, Excel/CSV export,
 * and retail statistics.
 */
export function formatPosPaymentLabel(raw, { withSatCode = false } = {}) {
  const meta = getPosPaymentMeta(raw);
  if (meta) {
    return withSatCode ? `${meta.satCode} · ${meta.label}` : meta.label;
  }
  const fallback = String(raw || '').trim();
  return fallback || 'Otro';
}

/**
 * Formats a SAT payment form code (e.g. '01', '03', '04', '28') as code + readable description.
 * Also accepts raw POS method names as fallback.
 */
export function formatSatPaymentFormLabel(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '—';
  if (SAT_FORM_LABELS[trimmed]) return SAT_FORM_LABELS[trimmed];
  const meta = getPosPaymentMeta(trimmed);
  if (meta) return meta.satLabel;
  return `Forma ${trimmed}`;
}

/**
 * Validates an optional card terminal voucher/authorization reference.
 * Strictly blocks full card numbers (13–19 digits) and sensitive keywords (CVV/CVC/NIP/PIN/EXP).
 */
export function validateCardVoucherReference(raw) {
  const value = String(raw || '').trim();
  if (!value) return { valid: true, cleaned: '', error: null };

  const digitsOnly = value.replace(/\D/g, '');
  if (digitsOnly.length >= 13) {
    return {
      valid: false,
      cleaned: '',
      error: 'No captures números completos de tarjeta. Ingresa únicamente el código de autorización o referencia del voucher.',
    };
  }

  if (/\b(cvv|cvc|cid|nip|pin|vencimiento|expira)\b/i.test(value)) {
    return {
      valid: false,
      cleaned: '',
      error: 'No captures códigos de seguridad (CVV/CVC/NIP) ni datos sensibles de la tarjeta.',
    };
  }

  if (value.length > 32) {
    return {
      valid: false,
      cleaned: '',
      error: 'La referencia o autorización del voucher debe tener máximo 32 caracteres.',
    };
  }

  if (!/^[A-Za-z0-9\-_/.#\s]+$/.test(value)) {
    return {
      valid: false,
      cleaned: '',
      error: 'Usa únicamente letras, números y guiones en la referencia del voucher.',
    };
  }

  return { valid: true, cleaned: value.toUpperCase(), error: null };
}

function roundMoney(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Computes an independent sales-cut breakdown across all 4 POS payment methods,
 * strictly excluding cancelled/returned sales and keeping card/transfer totals
 * outside the physical cash drawer balance.
 */
export function summarizePosSalesCut(sales = []) {
  const buckets = {
    efectivo: { canonical: 'efectivo', satCode: '01', label: 'Efectivo', color: '#10b981', affectsCashDrawer: true, count: 0, total: 0 },
    transferencia: { canonical: 'transferencia', satCode: '03', label: 'Transferencia', color: '#3b82f6', affectsCashDrawer: false, count: 0, total: 0 },
    credit_card: { canonical: 'credit_card', satCode: '04', label: 'Tarjeta de Crédito', color: '#7c3aed', affectsCashDrawer: false, count: 0, total: 0 },
    debit_card: { canonical: 'debit_card', satCode: '28', label: 'Tarjeta de Débito', color: '#0891b2', affectsCashDrawer: false, count: 0, total: 0 },
    other: { canonical: 'other', satCode: null, label: 'Otro', color: '#64748b', affectsCashDrawer: false, count: 0, total: 0 },
  };

  let completedCount = 0;
  let cancelledCount = 0;
  let grandTotal = 0;

  for (const sale of sales || []) {
    if (String(sale?.status || '').toLowerCase() === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    const amt = roundMoney(sale?.total ?? sale?.subtotal ?? 0);
    const key = normalizePosPaymentMethod(sale?.payment_method);
    const target = buckets[key] || buckets.other;
    target.count += 1;
    target.total = roundMoney(target.total + amt);
    completedCount += 1;
    grandTotal = roundMoney(grandTotal + amt);
  }

  const cashDrawerTotal = buckets.efectivo.total;
  const cardsTotal = roundMoney(buckets.credit_card.total + buckets.debit_card.total);
  const nonCashTotal = roundMoney(buckets.transferencia.total + cardsTotal + buckets.other.total);

  const orderedMethods = [
    buckets.efectivo,
    buckets.transferencia,
    buckets.credit_card,
    buckets.debit_card,
  ];
  if (buckets.other.count > 0) orderedMethods.push(buckets.other);

  return {
    buckets,
    orderedMethods,
    completedCount,
    cancelledCount,
    grandTotal,
    cashDrawerTotal,
    cardsTotal,
    nonCashTotal,
  };
}
