import { round2 } from './accounting-phase1.mjs';

export const FX_SERIES_META = {
  SF60653: {
    code: 'SF60653',
    shortLabel: 'Para solventar obligaciones',
    roleHint: 'Referencia diaria por fecha de liquidación (incluye fines de semana e inhábiles)',
  },
  SF43718: {
    code: 'SF43718',
    shortLabel: 'Tipo de cambio FIX (Determinación)',
    roleHint: 'Determinación diaria de Banxico en días hábiles bancarios',
  },
};

export const FX_BANK_ISSUE_LABELS = {
  opening_required: 'Falta saldo de apertura para esta cuenta USD',
  overdraft_review: 'Saldo inicial USD negativo (requiere revisión de sobregiro)',
  insufficient_usd: 'Salida supera el saldo USD disponible (revisar orden o compras faltantes)',
  allocation_review: 'Aplicaciones a facturas no cuadran con el monto del pago',
  movement_review: 'Movimiento bancario no soportado en el auxiliar USD (revisar operación)',
};

export function translateFxIssue(issue) {
  if (!issue) return null;
  return FX_BANK_ISSUE_LABELS[issue] || issue;
}

export function getSeriesShortLabel(series) {
  return FX_SERIES_META[series]?.shortLabel || series;
}

export function getTodayMonterreyIso(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Monterrey' }).format(now);
}

export function shiftIsoDay(isoDay, deltaDays) {
  if (!isoDay || !/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return '';
  const ms = Date.parse(`${isoDay}T00:00:00Z`);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10);
}

export function validateFxHistoryRange(from, to) {
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { valid: false, error: 'Selecciona fechas válidas de inicio y fin.' };
  }
  if (from > to) {
    return { valid: false, error: 'La fecha inicial no puede ser posterior a la fecha final.' };
  }
  const diffDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  if (diffDays > 365) {
    return { valid: false, error: 'El rango máximo permitido es de 366 días inclusivos.' };
  }
  return { valid: true, error: null, days: diffDays + 1 };
}

export function isFxRpcMissingError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('could not find the function') &&
    (msg.includes('fx_history') || msg.includes('fx_obligations') || msg.includes('fx_preview'))
  );
}

export function isFxMissingOpeningError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return msg.includes('falta apertura para la fecha');
}

/**
 * Groups live USD AP invoices by supplier, preserving totals per supplier.
 */
export function groupFxInvoicesBySupplier(invoices = []) {
  const map = new Map();
  for (const inv of invoices || []) {
    const key = inv.supplier || 'Sin proveedor';
    if (!map.has(key)) {
      map.set(key, {
        supplier: key,
        invoices: [],
        totalUsd: 0,
        totalMxn: 0,
        totalClosingGainMxn: 0,
        hasClosingGain: true,
      });
    }
    const group = map.get(key);
    group.invoices.push(inv);
    group.totalUsd = round2(group.totalUsd + Number(inv.usd || 0)) || 0;
    group.totalMxn = round2(group.totalMxn + Number(inv.mxn || 0)) || 0;
    if (inv.closing_gain_mxn === null || inv.closing_gain_mxn === undefined) {
      group.hasClosingGain = false;
      group.totalClosingGainMxn = null;
    } else if (group.hasClosingGain) {
      group.totalClosingGainMxn =
        round2((group.totalClosingGainMxn || 0) + Number(inv.closing_gain_mxn || 0)) || 0;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.supplier.localeCompare(b.supplier, 'es-MX'));
}

/**
 * Links fx_preview transactions with finance_read('allocations') by payment_id === tx.id.
 */
export function linkFxTransactionsWithAllocations(transactions = [], allocations = []) {
  const allocsByPayment = new Map();
  for (const a of allocations || []) {
    if (!a?.payment_id) continue;
    if (!allocsByPayment.has(a.payment_id)) allocsByPayment.set(a.payment_id, []);
    allocsByPayment.get(a.payment_id).push(a);
  }
  return (transactions || []).map((tx) => ({
    ...tx,
    allocations: allocsByPayment.get(tx.id) || [],
  }));
}

/**
 * Summarizes fx_preview safely per CONTABILIDAD_2027_BANXICO_FX.md:
 * - If ANY USD bank has an issue, aggregate bank totals are hidden (null) so
 *   partial sums are never misread as complete balances.
 * - If close_rate is null, all closing valuation totals remain null.
 */
export function summarizeFxPreview(preview) {
  if (!preview || typeof preview !== 'object') {
    return {
      hasBankIssues: false,
      affectedBanks: [],
      banksUsd: null,
      banksMxn: null,
      banksClosingGainMxn: null,
      invoicesUsd: 0,
      invoicesMxn: 0,
      invoicesClosingGainMxn: null,
      netClosingGainMxn: null,
      realizedGainMxn: null,
    };
  }

  const banks = Array.isArray(preview.banks) ? preview.banks : [];
  const invoices = Array.isArray(preview.invoices) ? preview.invoices : [];
  const transactions = Array.isArray(preview.transactions) ? preview.transactions : [];
  const hasCloseRate = preview.close_rate !== null && preview.close_rate !== undefined;

  const affectedBanks = banks.filter((b) => Boolean(b.issue)).map((b) => b.bank);
  const hasBankIssues = affectedBanks.length > 0;

  let banksUsd = null;
  let banksMxn = null;
  let banksClosingGainMxn = null;

  if (!hasBankIssues) {
    banksUsd = round2(banks.reduce((acc, b) => acc + Number(b.usd || 0), 0)) || 0;
    banksMxn = round2(banks.reduce((acc, b) => acc + Number(b.mxn || 0), 0)) || 0;
    if (hasCloseRate) {
      banksClosingGainMxn =
        round2(banks.reduce((acc, b) => acc + Number(b.closing_gain_mxn || 0), 0)) || 0;
    }
  }

  const invoicesUsd = round2(invoices.reduce((acc, i) => acc + Number(i.usd || 0), 0)) || 0;
  const invoicesMxn = round2(invoices.reduce((acc, i) => acc + Number(i.mxn || 0), 0)) || 0;
  const invoicesClosingGainMxn = hasCloseRate
    ? round2(invoices.reduce((acc, i) => acc + Number(i.closing_gain_mxn || 0), 0)) || 0
    : null;

  const netClosingGainMxn =
    !hasBankIssues && hasCloseRate
      ? round2((banksClosingGainMxn || 0) + (invoicesClosingGainMxn || 0)) || 0
      : null;

  const realizedGainMxn = !hasBankIssues
    ? round2(
        transactions.reduce(
          (acc, t) => acc + (t.gain_mxn !== null && t.gain_mxn !== undefined ? Number(t.gain_mxn) : 0),
          0
        )
      ) || 0
    : null;

  return {
    hasBankIssues,
    affectedBanks,
    banksUsd,
    banksMxn,
    banksClosingGainMxn,
    invoicesUsd,
    invoicesMxn,
    invoicesClosingGainMxn,
    netClosingGainMxn,
    realizedGainMxn,
  };
}
