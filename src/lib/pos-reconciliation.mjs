/**
 * Pure reconciliation helpers for Mostrador (POS) external billing matching (e.g. CONTPAQi).
 *
 * Rules:
 * - Locates tickets by folio, date range, warehouse, and amount (exact or range).
 * - Strictly distinguishes 5 states:
 *   1) portal_invoiced  — invoiced inside this portal
 *   2) external_invoiced — matched to an external CFDI (CONTPAQi) with complete consistent evidence
 *   3) pending          — pending invoicing
 *   4) canceled         — canceled / returned ticket
 *   5) review           — missing evidence, amount/date discrepancy, invalid UUID, or flagged for review
 * - Never marks unsaved local drafts as persisted on the server while the SQL contract is pending.
 * - Zero hardcoded real business RFCs, SKUs, company names, or bank brands.
 */

export const POS_RECON_PAGE_SIZE = 50;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export const POS_RECON_STATUS_META = {
  portal_invoiced: {
    code: 'portal_invoiced',
    label: 'Facturado en portal',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  external_invoiced: {
    code: 'external_invoiced',
    label: 'Facturado externo (CONTPAQi)',
    badge: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  pending: {
    code: 'pending',
    label: 'Pendiente',
    badge: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  review: {
    code: 'review',
    label: 'En revisión',
    badge: 'bg-rose-100 text-rose-900 border-rose-300',
  },
  canceled: {
    code: 'canceled',
    label: 'Cancelado',
    badge: 'bg-slate-200 text-slate-700 border-slate-300',
  },
};

function extractIsoDay(ticket = {}) {
  const raw = String(ticket.day || ticket.date || ticket.created_at || '').trim();
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

/**
 * Evaluates external CFDI evidence captured for a POS ticket.
 * - Requires external_folio, external_date (YYYY-MM-DD), and external_amount > 0.
 * - external_uuid is optional when unavailable, but if provided must be a valid 36-char SAT UUID.
 * - Any missing required field, invalid UUID, amount mismatch (any cent), or external date
 *   earlier than the ticket date automatically classifies the ticket as `review`.
 */
export function evaluateExternalMatchCapture(ticket = {}, input = {}) {
  const folio = String(input.external_folio || '').trim().toUpperCase();
  const uuid = String(input.external_uuid || '').trim().toUpperCase();
  const date = String(input.external_date || '').trim();
  const rawAmount = input.external_amount;
  const amount = rawAmount === '' || rawAmount === null || rawAmount === undefined ? NaN : Number(rawAmount);
  const notes = String(input.notes || '').trim();

  const ticketTotal = roundMoney(ticket.total ?? ticket.total_amount ?? ticket.gross ?? 0);
  const ticketDay = extractIsoDay(ticket);
  const reviewReasons = [];

  if (!folio) {
    reviewReasons.push('Falta folio del comprobante externo.');
  }
  if (uuid && !UUID_RE.test(uuid)) {
    reviewReasons.push('El UUID capturado no tiene formato SAT válido (8-4-4-4-12).');
  }
  if (!ISO_DAY_RE.test(date)) {
    reviewReasons.push('Falta fecha válida del comprobante externo (AAAA-MM-DD).');
  } else if (ticketDay && date < ticketDay) {
    reviewReasons.push(`La fecha del CFDI externo (${date}) es anterior a la fecha del ticket (${ticketDay}).`);
  }

  let diffAmount = null;
  if (!Number.isFinite(amount) || amount <= 0) {
    reviewReasons.push('Falta importe válido mayor a 0 del comprobante externo.');
  } else {
    const roundedExternal = roundMoney(amount);
    diffAmount = roundMoney(roundedExternal - ticketTotal);
    if (diffAmount !== 0 || roundedExternal !== amount) {
      reviewReasons.push(
        `Diferencia de importe: ticket ${ticketTotal.toFixed(2)} MXN vs. comprobante externo ${roundedExternal.toFixed(2)} MXN (dif. ${diffAmount > 0 ? '+' : ''}${diffAmount.toFixed(2)}).`
      );
    }
  }

  const hasDifferencesOrMissing = reviewReasons.length > 0;
  return {
    status: hasDifferencesOrMissing ? 'review' : 'external_invoiced',
    hasDifferencesOrMissing,
    reviewReasons,
    uuidAvailable: Boolean(uuid && UUID_RE.test(uuid)),
    diffAmount,
    cleaned: {
      external_folio: folio,
      external_uuid: uuid,
      external_date: date,
      external_amount: Number.isFinite(amount) && amount > 0 ? roundMoney(amount) : '',
      notes,
    },
  };
}

/**
 * Classifies a single POS ticket (merging any unsaved local external-match draft)
 * into one of the 5 canonical reconciliation statuses.
 */
export function classifyPosReconTicket(ticket = {}, localDraft = null) {
  const ticketId = ticket.id || ticket.source_id;
  const folio = ticket.folio || ticket.order_folio || ticket.sale_number || String(ticketId || '');
  const day = extractIsoDay(ticket);
  const warehouse = ticket.warehouse || ticket.warehouse_name || 'Sin bodega';
  const amount = roundMoney(ticket.total ?? ticket.total_amount ?? ticket.gross ?? 0);
  const opStatus = String(ticket.operational_status || ticket.status || '').toLowerCase();
  const billStatus = String(ticket.billing_status || '').toLowerCase();

  const portalCfdi =
    ticket.related_cfdi ||
    (Array.isArray(ticket.related_cfdis) && ticket.related_cfdis[0]) ||
    (ticket.portal_cfdi_folio || ticket.portal_cfdi_uuid
      ? { series: ticket.portal_cfdi_series || '', folio: ticket.portal_cfdi_folio || '', uuid: ticket.portal_cfdi_uuid || '' }
      : null);

  // 1. Canceled tickets cannot be externally matched
  if (opStatus === 'canceled' || opStatus === 'cancelled' || billStatus === 'canceled') {
    return {
      ticket,
      ticketId,
      folio,
      day,
      warehouse,
      amount,
      paymentMethod: ticket.pos_form ?? ticket.payment_form ?? ticket.payment_method ?? '',
      reconStatus: 'canceled',
      meta: POS_RECON_STATUS_META.canceled,
      editable: false,
      persisted: true,
      isLocalDraft: false,
      portalCfdi: null,
      externalMatch: null,
      reviewReasons: [],
    };
  }

  // 2. Portal-invoiced tickets are locked against external override
  if (billStatus === 'invoiced' || Boolean(portalCfdi)) {
    return {
      ticket,
      ticketId,
      folio,
      day,
      warehouse,
      amount,
      paymentMethod: ticket.pos_form ?? ticket.payment_form ?? ticket.payment_method ?? '',
      reconStatus: 'portal_invoiced',
      meta: POS_RECON_STATUS_META.portal_invoiced,
      editable: false,
      persisted: true,
      isLocalDraft: false,
      portalCfdi,
      externalMatch: null,
      reviewReasons: [],
    };
  }

  // 3. External match (either unsaved local draft or server-provided external_match)
  const activeMatch = localDraft || ticket.external_match || null;
  if (activeMatch) {
    const evalRes = evaluateExternalMatchCapture(ticket, activeMatch);
    const isLocalDraft = activeMatch.persisted !== true;
    if (!isLocalDraft && (activeMatch.status==='review'||billStatus==='review')) {
      evalRes.status='review';
      if (!evalRes.reviewReasons.length) evalRes.reviewReasons.push('Verifica el importe, fecha y evidencia del ticket.');
    }
    return {
      ticket,
      ticketId,
      folio,
      day,
      warehouse,
      amount,
      paymentMethod: ticket.pos_form ?? ticket.payment_form ?? ticket.payment_method ?? '',
      reconStatus: evalRes.status,
      meta: POS_RECON_STATUS_META[evalRes.status],
      editable: isLocalDraft || activeMatch.status!=='external_invoiced',
      persisted: !isLocalDraft,
      isLocalDraft,
      portalCfdi: null,
      externalMatch: {
        ...evalRes.cleaned,
        diffAmount: evalRes.diffAmount,
        uuidAvailable: evalRes.uuidAvailable,
      },
      reviewReasons: evalRes.reviewReasons,
    };
  }

  // 4. Tickets already flagged for review / historical unreconciled
  if (billStatus === 'reserved' || billStatus === 'review' || billStatus === 'historical' || billStatus === 'unreconciled') {
    const defaultReason =
      ticket.review_reason ||
      (billStatus === 'historical' || billStatus === 'unreconciled'
        ? 'Ticket anterior al corte sin cotejo externo confirmado.'
        : 'Ticket marcado en revisión (verificar evidencia o importes).');
    return {
      ticket,
      ticketId,
      folio,
      day,
      warehouse,
      amount,
      paymentMethod: ticket.pos_form ?? ticket.payment_form ?? ticket.payment_method ?? '',
      reconStatus: 'review',
      meta: POS_RECON_STATUS_META.review,
      editable: false,
      persisted: false,
      isLocalDraft: false,
      portalCfdi: null,
      externalMatch: null,
      reviewReasons: [defaultReason],
    };
  }

  // 5. Pending
  return {
    ticket,
    ticketId,
    folio,
    day,
    warehouse,
    amount,
    paymentMethod: ticket.pos_form ?? ticket.payment_form ?? ticket.payment_method ?? '',
    reconStatus: 'pending',
    meta: POS_RECON_STATUS_META.pending,
    editable: true,
    persisted: false,
    isLocalDraft: false,
    portalCfdi: null,
    externalMatch: null,
    reviewReasons: [],
  };
}

/**
 * Filters classified reconciliation rows by folio/UUID, date range, warehouse, amount range, and status.
 */
export function filterPosReconRows(rows = [], filters = {}) {
  const q = String(filters.folio || '').trim().toUpperCase();
  const dateFrom = String(filters.dateFrom || '').trim();
  const dateTo = String(filters.dateTo || '').trim();
  const warehouse = String(filters.warehouse || 'ALL');
  const status = String(filters.status || 'ALL');
  const minRaw = filters.amountMin;
  const maxRaw = filters.amountMax;
  const hasMin = minRaw !== '' && minRaw !== null && minRaw !== undefined && Number.isFinite(Number(minRaw));
  const hasMax = maxRaw !== '' && maxRaw !== null && maxRaw !== undefined && Number.isFinite(Number(maxRaw));
  const amountMin = hasMin ? Number(minRaw) : null;
  const amountMax = hasMax ? Number(maxRaw) : null;

  return (rows || []).filter((r) => {
    if (status !== 'ALL' && r.reconStatus !== status) return false;
    if (warehouse !== 'ALL' && r.warehouse !== warehouse) return false;
    if (dateFrom && ISO_DAY_RE.test(dateFrom) && (!r.day || r.day < dateFrom)) return false;
    if (dateTo && ISO_DAY_RE.test(dateTo) && (!r.day || r.day > dateTo)) return false;
    if (hasMin && r.amount < amountMin - 0.001) return false;
    if (hasMax && r.amount > amountMax + 0.001) return false;
    if (q) {
      const portalFolio = r.portalCfdi
        ? `${r.portalCfdi.series || ''}-${r.portalCfdi.folio || ''} ${r.portalCfdi.uuid || ''}`
        : '';
      const extText = r.externalMatch
        ? `${r.externalMatch.external_folio || ''} ${r.externalMatch.external_uuid || ''}`
        : '';
      const hay = `${r.folio} ${portalFolio} ${extText} ${r.warehouse}`.toUpperCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Computes full-filter KPI counts and totals across all 5 reconciliation statuses.
 */
export function summarizePosReconQueue(rows = []) {
  const counts = {
    total: 0,
    portal_invoiced: 0,
    external_invoiced: 0,
    pending: 0,
    review: 0,
    canceled: 0,
    localDraftCount: 0,
  };
  const totals = {
    portal_invoiced: 0,
    external_invoiced: 0,
    pending: 0,
    review: 0,
    canceled: 0,
  };

  for (const r of rows || []) {
    counts.total += 1;
    if (r.isLocalDraft) counts.localDraftCount += 1;
    if (Object.hasOwn(counts, r.reconStatus)) {
      counts[r.reconStatus] += 1;
      totals[r.reconStatus] = roundMoney(totals[r.reconStatus] + Number(r.amount || 0));
    }
  }

  return { counts, totals };
}

/**
 * Strictly synthetic preview dataset for local design & unit testing while the SQL contract is pending.
 * Covers all 5 reconciliation statuses across multiple warehouses, dates, amounts, and payment forms.
 */
export function createSyntheticPosReconTickets() {
  return [
    {
      synthetic: true,
      id: 'recon-demo-1',
      folio: 'VMP-270101-001',
      date: '2027-01-01',
      warehouse: 'Bodega Central A',
      payment_method: 'Efectivo',
      total: 116.0,
      billing_status: 'invoiced',
      related_cfdi: { series: 'LAB', folio: 6, uuid: '11111111-2222-3333-4444-555555555551' },
    },
    {
      synthetic: true,
      id: 'recon-demo-2',
      folio: 'VMP-261229-014',
      date: '2026-12-29',
      warehouse: 'Bodega Central A',
      payment_method: 'Transferencia',
      total: 1450.0,
      billing_status: 'pending',
      external_match: {
        persisted: false,
        external_folio: 'EXT-2410',
        external_uuid: '22222222-3333-4444-5555-666666666662',
        external_date: '2026-12-29',
        external_amount: 1450.0,
        notes: 'Ejemplo simulado de comprobante externo (sin guardar en servidor).',
      },
    },
    {
      synthetic: true,
      id: 'recon-demo-3',
      folio: 'VMP-270101-002',
      date: '2027-01-01',
      warehouse: 'Bodega Central B',
      payment_method: 'credit_card',
      total: 580.0,
      billing_status: 'pending',
    },
    {
      synthetic: true,
      id: 'recon-demo-4',
      folio: 'VMP-261230-018',
      date: '2026-12-30',
      warehouse: 'Bodega Central B',
      payment_method: 'debit_card',
      total: 928.0,
      billing_status: 'review',
      review_reason: 'Falta evidencia de folio/importe en comprobante externo.',
    },
    {
      synthetic: true,
      id: 'recon-demo-5',
      folio: 'VMP-261228-009',
      date: '2026-12-28',
      warehouse: 'Bodega Central A',
      payment_method: 'Efectivo',
      total: 348.0,
      operational_status: 'canceled',
      billing_status: 'canceled',
    },
  ];
}
