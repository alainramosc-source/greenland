import { formatSatPaymentFormLabel } from './pos-payments.mjs';

function roundMoney(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export const PPD_REP_CONTRACT_PROPOSAL = {
  rpcs: [
    'billing_ppd_receivables(p_after, p_limit, p_filters) -> facturas PPD vigentes con saldo anterior, aplicado fiscal e insoluto paginado.',
    'billing_rep_prepare(p_request_id, p_payment_id, p_allocations[]) -> reserva idempotente de complemento Pagos 2.0 (1 pago -> N CFDI o N pagos -> 1 CFDI).',
    'billing_rep_issue(p_request_id) -> emisión CFDI Tipo P con cálculo definitivo de ImpuestosDR / ImpuestosP en PostgreSQL.',
  ],
  guarantees: [
    'Cobranza comercial (tesorería / pagos de pedidos) y aplicación fiscal (REP Tipo P) se mantienen estrictamente separadas.',
    'Soporta múltiples CFDI liquidados por un mismo pago y múltiples pagos parciales aplicados a una misma factura PPD.',
    'No fija reglas fiscales definitivas de proporcionalidad de impuestos en frontend; la preparación local es borrador previo al contrato de servidor.',
  ],
};

/**
 * Computes fiscal accounts receivable for PPD invoices and commercial-vs-fiscal payment tracking.
 * Supports:
 * - Multiple partial payments applied to a single PPD invoice (chronological partialities #1, #2, ...)
 * - Multiple PPD invoices settled by a single commercial payment (1:N allocation)
 * - Strict separation between commercial collection (`commercialPayments`) and fiscal REP application (`allocations`)
 */
export function computePpdFiscalReceivables(
  ppdInvoices = [],
  commercialPayments = [],
  allocations = []
) {
  const paymentById = new Map((commercialPayments || []).map((p) => [String(p.id), p]));
  const invoiceById = new Map((ppdInvoices || []).map((inv) => [String(inv.id), inv]));

  // Sort allocations chronologically by payment_date then id for deterministic partiality numbering
  const sortedAllocations = [...(allocations || [])].sort((a, b) => {
    const pA = paymentById.get(String(a.payment_id));
    const pB = paymentById.get(String(b.payment_id));
    const dA = String(a.applied_at || pA?.payment_date || '');
    const dB = String(b.applied_at || pB?.payment_date || '');
    if (dA !== dB) return dA.localeCompare(dB);
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  const runningBalanceByInvoice = new Map();
  const partialityCounterByInvoice = new Map();
  const historyByInvoice = new Map();
  const appliedByPayment = new Map();

  for (const inv of ppdInvoices || []) {
    const invId = String(inv.id);
    const baseTotal = roundMoney(inv.invoice_total ?? inv.total ?? 0);
    const priorPaid = roundMoney(inv.prior_rep_paid ?? 0);
    runningBalanceByInvoice.set(invId, roundMoney(Math.max(0, baseTotal - priorPaid)));
    partialityCounterByInvoice.set(invId, Number(inv.prior_partialities ?? 0));
    historyByInvoice.set(invId, []);
  }

  for (const alloc of sortedAllocations) {
    const invId = String(alloc.invoice_id);
    const payId = String(alloc.payment_id);
    if (!invoiceById.has(invId)) continue;

    const amountPaid = roundMoney(alloc.amount_applied);
    const previousBalance = runningBalanceByInvoice.get(invId) ?? 0;
    const unpaidBalance = roundMoney(Math.max(0, previousBalance - amountPaid));
    const nextPartiality = (partialityCounterByInvoice.get(invId) || 0) + 1;

    partialityCounterByInvoice.set(invId, nextPartiality);
    runningBalanceByInvoice.set(invId, unpaidBalance);

    const payment = paymentById.get(payId) || null;
    historyByInvoice.get(invId).push({
      id: alloc.id || `${payId}::${invId}::${nextPartiality}`,
      payment_id: payId,
      payment_ref: payment?.reference || payId,
      payment_date: payment?.payment_date || alloc.applied_at || '',
      payment_form: payment?.payment_form || '03',
      payment_form_label: formatSatPaymentFormLabel(payment?.payment_form || '03'),
      partiality_number: nextPartiality,
      previous_balance: previousBalance,
      amount_paid: amountPaid,
      unpaid_balance: unpaidBalance,
      rep_status: alloc.rep_status || 'draft_pending_rep',
      rep_uuid: alloc.rep_uuid || null,
    });

    appliedByPayment.set(payId, roundMoney((appliedByPayment.get(payId) || 0) + amountPaid));
  }

  const invoices = (ppdInvoices || []).map((inv) => {
    const invId = String(inv.id);
    const invoiceTotal = roundMoney(inv.invoice_total ?? inv.total ?? 0);
    const priorPaid = roundMoney(inv.prior_rep_paid ?? 0);
    const entries = historyByInvoice.get(invId) || [];
    const appliedFromAllocations = roundMoney(entries.reduce((s, e) => s + e.amount_paid, 0));
    const totalAppliedFiscal = roundMoney(priorPaid + appliedFromAllocations);
    const remainingInsoluto = runningBalanceByInvoice.get(invId) ?? roundMoney(Math.max(0, invoiceTotal - totalAppliedFiscal));
    const pendingRepAmount = roundMoney(
      entries.filter((e) => e.rep_status !== 'issued').reduce((s, e) => s + e.amount_paid, 0)
    );
    const status =
      remainingInsoluto <= 0.005
        ? 'paid_fiscal'
        : totalAppliedFiscal > 0
        ? 'partial'
        : 'pending';

    return {
      ...inv,
      id: invId,
      invoice_total: invoiceTotal,
      total_applied_fiscal: totalAppliedFiscal,
      pending_rep_amount: pendingRepAmount,
      remaining_insoluto: remainingInsoluto,
      next_partiality_number: (partialityCounterByInvoice.get(invId) || 0) + 1,
      partialities: entries,
      fiscal_status: status,
    };
  });

  const payments = (commercialPayments || []).map((p) => {
    const payId = String(p.id);
    const amount = roundMoney(p.amount ?? 0);
    const appliedFiscal = appliedByPayment.get(payId) || 0;
    const unappliedCommercial = roundMoney(Math.max(0, amount - appliedFiscal));
    const linkedInvoices = sortedAllocations
      .filter((a) => String(a.payment_id) === payId)
      .map((a) => ({
        invoice_id: String(a.invoice_id),
        folio: invoiceById.get(String(a.invoice_id))
          ? `${invoiceById.get(String(a.invoice_id)).series}-${invoiceById.get(String(a.invoice_id)).folio}`
          : String(a.invoice_id),
        amount_applied: roundMoney(a.amount_applied),
      }));

    return {
      ...p,
      id: payId,
      amount,
      payment_form_label: formatSatPaymentFormLabel(p.payment_form || '03'),
      applied_fiscal: appliedFiscal,
      unapplied_commercial: unappliedCommercial,
      linked_invoices: linkedInvoices,
      isMultiInvoice: linkedInvoices.length > 1,
    };
  });

  const summary = {
    invoiceCount: invoices.length,
    totalInvoiced: roundMoney(invoices.reduce((s, i) => s + i.invoice_total, 0)),
    totalAppliedFiscal: roundMoney(invoices.reduce((s, i) => s + i.total_applied_fiscal, 0)),
    totalInsoluto: roundMoney(invoices.reduce((s, i) => s + i.remaining_insoluto, 0)),
    totalCommercialCollected: roundMoney(payments.reduce((s, p) => s + p.amount, 0)),
    totalCommercialUnapplied: roundMoney(payments.reduce((s, p) => s + p.unapplied_commercial, 0)),
    pendingRepCount: invoices.filter((i) => i.pending_rep_amount > 0).length,
  };

  return {
    commercialAndFiscalSeparated: true,
    simulationOnly: true,
    invoices,
    payments,
    summary,
    contractProposal: PPD_REP_CONTRACT_PROPOSAL,
  };
}

/**
 * Validates applying a commercial payment (1:1 or 1:N) to one or more PPD invoices.
 */
export function validatePpdPaymentApplication({ payment = null, targetAllocations = [], computedInvoices = [] } = {}) {
  const errors = [];
  if (!payment) {
    return { valid: false, errors: ['Selecciona un pago comercial registrado.'] };
  }
  const rows = (targetAllocations || []).filter((r) => Number(r.amount_applied) > 0);
  if (rows.length === 0) {
    return { valid: false, errors: ['Captura al menos un importe mayor a 0 para aplicar a una factura PPD.'] };
  }

  const invById = new Map((computedInvoices || []).map((i) => [String(i.id), i]));
  let totalApplying = 0;
  const receptors = new Set();
  const currencies = new Set();

  for (const row of rows) {
    const inv = invById.get(String(row.invoice_id));
    if (!inv) {
      errors.push(`Factura PPD no encontrada (${row.invoice_id}).`);
      continue;
    }
    const amt = roundMoney(row.amount_applied);
    if (!Number.isFinite(amt) || amt <= 0) {
      errors.push(`Importe inválido en ${inv.series}-${inv.folio}.`);
      continue;
    }
    if (amt > roundMoney(inv.remaining_insoluto) + 0.005) {
      errors.push(
        `El importe aplicado (${amt.toFixed(2)}) excede el saldo insoluto de ${inv.series}-${inv.folio} (${inv.remaining_insoluto.toFixed(2)}).`
      );
    }
    totalApplying = roundMoney(totalApplying + amt);
    if (inv.customer_rfc) receptors.add(String(inv.customer_rfc).toUpperCase());
    currencies.add(inv.currency || 'MXN');
  }

  const availablePayment = roundMoney(payment.unapplied_commercial ?? payment.amount ?? 0);
  if (totalApplying > availablePayment + 0.005) {
    errors.push(
      `El total aplicado (${totalApplying.toFixed(2)}) excede el monto disponible del cobro comercial (${availablePayment.toFixed(2)}).`
    );
  }
  if (receptors.size > 1) {
    errors.push('Un mismo Complemento de Pago (Tipo P) solo puede agrupar facturas del mismo receptor fiscal (RFC).');
  }
  if (currencies.size > 1) {
    errors.push('No mezcles monedas distintas sin confirmar tipo de cambio en el contrato de servidor.');
  }

  return {
    valid: errors.length === 0,
    errors,
    totalApplying,
  };
}

/**
 * Builds a draft preview of CFDI Tipo P (Pagos 2.0) for a single commercial payment
 * covering 1 or N related PPD documents. Does NOT stamp or fix final tax-breakdown rules.
 */
export function buildRepDraftPreview(payment, computedInvoices = []) {
  if (!payment) return null;
  const invById = new Map((computedInvoices || []).map((i) => [String(i.id), i]));
  const doctos = [];

  for (const inv of computedInvoices || []) {
    const matches = (inv.partialities || []).filter((p) => String(p.payment_id) === String(payment.id));
    for (const m of matches) {
      doctos.push({
        id_documento: inv.uuid,
        serie: inv.series,
        folio: inv.folio,
        moneda_dr: inv.currency || 'MXN',
        num_parcialidad: m.partiality_number,
        imp_saldo_ant: m.previous_balance,
        imp_pagado: m.amount_paid,
        imp_saldo_insoluto: m.unpaid_balance,
        customer_rfc: inv.customer_rfc,
        customer_name: inv.customer_name,
      });
    }
  }

  const totalPago = roundMoney(doctos.reduce((s, d) => s + d.imp_pagado, 0));
  return {
    simulationOnly: true,
    type: 'P',
    payment_id: payment.id,
    payment_reference: payment.reference || payment.id,
    fecha_pago: payment.payment_date || '',
    forma_de_pago_p: payment.payment_form || '03',
    forma_de_pago_label: formatSatPaymentFormLabel(payment.payment_form || '03'),
    moneda_p: payment.currency || 'MXN',
    monto_aplicado: totalPago,
    monto_cobro_comercial: roundMoney(payment.amount ?? 0),
    customer_rfc: doctos[0]?.customer_rfc || invById.values().next().value?.customer_rfc || '',
    customer_name: doctos[0]?.customer_name || '',
    doctos_relacionados: doctos,
    notice:
      'Borrador preliminar de Complemento de Pago (CFDI Tipo P). El cálculo definitivo de ImpuestosDR / ImpuestosP y timbrado depende del contrato SQL y PAC de Codex.',
  };
}

/**
 * Strictly synthetic dataset demonstrating:
 * - Multiple partial payments applied to 1 PPD invoice (FT-998)
 * - 1 commercial payment settling 2 PPD invoices (FT-998 + FT-997)
 * - 1 commercial payment received and still pending fiscal REP application
 */
export function createSyntheticPpdReceivablesData() {
  const invoices = [
    {
      id: 'ppd-inv-1',
      series: 'FT',
      folio: 998,
      uuid: '11111111-aaaa-4bbb-8ccc-000000000998',
      customer_name: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      customer_rfc: 'AAA010101AAA',
      currency: 'MXN',
      invoice_total: 10000,
    },
    {
      id: 'ppd-inv-2',
      series: 'FT',
      folio: 997,
      uuid: '11111111-aaaa-4bbb-8ccc-000000000997',
      customer_name: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      customer_rfc: 'AAA010101AAA',
      currency: 'MXN',
      invoice_total: 4000,
    },
  ];

  const payments = [
    {
      id: 'pay-com-1',
      reference: 'SPEI-DEMO-1001',
      payment_date: '2027-01-02',
      payment_form: '03',
      currency: 'MXN',
      amount: 6000,
      commercial_note: 'Cobro comercial registrado en Tesorería',
    },
    {
      id: 'pay-com-2',
      reference: 'SPEI-DEMO-1002',
      payment_date: '2027-01-05',
      payment_form: '03',
      currency: 'MXN',
      amount: 5000,
      commercial_note: 'Segundo abono comercial pendiente de aplicar a REP',
    },
  ];

  // Payment 1 ($6,000) settles $4,000 of FT-998 (Parcialidad #1 -> insoluto $6,000) + $2,000 of FT-997 (Parcialidad #1 -> insoluto $2,000)
  const allocations = [
    {
      id: 'alloc-1',
      payment_id: 'pay-com-1',
      invoice_id: 'ppd-inv-1',
      amount_applied: 4000,
      rep_status: 'draft_pending_rep',
    },
    {
      id: 'alloc-2',
      payment_id: 'pay-com-1',
      invoice_id: 'ppd-inv-2',
      amount_applied: 2000,
      rep_status: 'draft_pending_rep',
    },
  ];

  return { invoices, payments, allocations };
}
