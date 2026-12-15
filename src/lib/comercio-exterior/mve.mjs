// Manifestación de Valor Electrónica (MVE) — Formato E2 (RGCE 1.5.1 · Anexo 1 · Art. 59 III LA · Art. 81 RLA · Circular BSL048/2025)
// Pure domain engine: state model, E2 Valor en Aduana MXN math, Art. 81 RLA 10-fraction audit,
// Indirect Payment vs. Commercial Compensation legal classifier, VUCEM E2 copy-ready summary, and PDF export.

export const MVE_VALUATION_METHODS = [
  { code: '1', label: '1 · Valor de transacción de las mercancías importadas (Art. 64 LA)' },
  { code: '2', label: '2 · Valor de transacción de mercancías idénticas (Art. 72 LA)' },
  { code: '3', label: '3 · Valor de transacción de mercancías similares (Art. 73 LA)' },
  { code: '4', label: '4 · Valor de precio unitario de venta (Art. 74 LA)' },
  { code: '5', label: '5 · Valor reconstruido de las mercancías (Art. 77 LA)' },
  { code: '6', label: '6 · Último recurso (Art. 78 LA)' },
];

export const MVE_PAYMENT_FORMS = [
  { code: 'TE', label: 'TE · Transferencia Electrónica (SWIFT / T/T)' },
  { code: 'EF', label: 'EF · Efectivo' },
  { code: 'CH', label: 'CH · Cheque' },
  { code: 'LC', label: 'LC · Carta de Crédito' },
  { code: 'CO', label: 'CO · Compensación' },
  { code: 'OT', label: 'OT · Otro (Especificar)' },
];

export const MVE_INCREMENTABLE_TYPES = [
  { code: 'FLETE', label: 'Flete Marítimo / Transporte Internacional (Art. 65 I d)' },
  { code: 'SEGURO', label: 'Seguro de Mercancía en Tránsito (Art. 65 I d)' },
  { code: 'CARGOS_NAVIERA', label: 'Gastos Conexos / Cargos Naviera Origen (Art. 65 I d)' },
  { code: 'COMISIONES', label: 'Comisiones y Gastos de Corretaje — excepto compra (Art. 65 I a)' },
  { code: 'EMBALAJES', label: 'Envases, Embalajes y Mano de Obra (Art. 65 I b-c)' },
  { code: 'REGALIAS', label: 'Regalías y Derechos de Licencia (Art. 65 III)' },
  { code: 'OTROS', label: 'Otros Incrementables Art. 65 LA' },
];

export const MVE_DECREMENTABLE_TYPES = [
  { code: 'FLETE_POST', label: 'Transporte / Seguro posterior a la llegada a territorio nacional (Art. 66 II b)' },
  { code: 'CONSTRUCCION', label: 'Construcción, instalación, armado o mantenimiento posterior (Art. 66 II a)' },
  { code: 'CONTRIBUCIONES', label: 'Contribuciones y cuotas compensatorias en México (Art. 66 II c)' },
  { code: 'OTROS', label: 'Otros gastos no integrables (Art. 66 LA)' },
];

// Circular BSL048/2025: Distinguishes legal Indirect Payments (Art. 64 LA + Art. 112 RLA -> MUST be added to Customs Value in "Compenso Pago")
// from genuine Civil/Commercial Compensations (quality discounts / penalties against supplier -> do NOT increase Customs Value).
export const MVE_COMPENSATION_SUBTYPES = [
  {
    code: 'indirect_lab_cert',
    label: 'Pago indirecto: Pruebas de laboratorio / certificaciones a cargo del proveedor',
    isIndirectPayment: true,
    legalEffect: 'SUMA al Valor en Aduana (Art. 64 LA / Art. 112 RLA) — declarar en Compenso Pago',
  },
  {
    code: 'indirect_molds_tools',
    label: 'Pago indirecto: Moldes, troqueles o herramientas del proveedor',
    isIndirectPayment: true,
    legalEffect: 'SUMA al Valor en Aduana (Art. 64 y 65 II LA) — declarar en Compenso Pago',
  },
  {
    code: 'indirect_supplier_debt',
    label: 'Pago indirecto: Liquidación de deuda del proveedor con terceros (flete origen, demoras, etc.)',
    isIndirectPayment: true,
    legalEffect: 'SUMA al Valor en Aduana (Art. 112 RLA) — declarar en Compenso Pago',
  },
  {
    code: 'commercial_quality_discount',
    label: 'Compensación comercial: Descuento / bonificación por defecto de calidad o faltante',
    isIndirectPayment: false,
    legalEffect: 'NO es pago indirecto — reducción legítima de precio (respaldar con Nota de Crédito Art. 81 X)',
  },
  {
    code: 'commercial_penalty',
    label: 'Compensación comercial: Penalidad o devolución a cargo del proveedor',
    isIndirectPayment: false,
    legalEffect: 'NO es pago indirecto — documentar con acuerdo/nota de crédito para auditoría',
  },
];

export const VUCEM_MAX_FILE_BYTES = 3 * 1024 * 1024; // 3.0 MB strict VUCEM e-Document limit

export function createDefaultMveData(overrides = {}) {
  return {
    status: 'draft', // 'draft' | 'ready_for_vucem' | 'sent_to_broker' | 'transmitted'
    valuationMethod: '1',
    coveNumber: '',
    mnvaFolio: '', // 13-char folio MNVAXXXXXXXXX returned by VUCEM
    transmittedAt: '',
    exchangeRate: '', // TC del pedimento / pago en MXN por USD (si vacío usa el del escenario/pedimento)
    pedimentoNumber: '',
    consultRfcs: [], // [{ rfc, name, figureType: 'AA' | 'AGENCIA' | 'REP_LEGAL' }]
    paidEntries: [], // [{ id, date, amount, currency, exchangeRate, paymentForm, specify, swiftRef }]
    payableEntries: [], // [{ id, expectedDate, amount, currency, exchangeRate, paymentForm, specify, paymentMoment }]
    compensations: [], // [{ id, date, amount, currency, exchangeRate, paymentForm, subtype, reason, merchandiseBenefit }]
    decrementables: [], // [{ id, date, type, amount, currency, exchangeRate, notes }]
    eDocuments: [], // [{ id, folio, docType, description }]
    noIndirectPaymentsConfirmed: false,
    // Destination carrier charges (ISPS, container protection, release fees) are NOT Art. 65 incrementables by default;
    // opt-in only if a shipment has true origin carrier/forwarding charges that must be added to Valor en Aduana.
    includeCarrierChargesAsIncrementable: false,
    includeForwardingAsIncrementable: false,
    notes: '',
    ...(overrides || {}),
  };
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Computes the complete Formato E2 (MVE) totals in both USD and MXN,
 * combining the shipment's Art. 65 incrementables with explicit Paid, Payable,
 * Indirect Payments (Compenso Pago), and Art. 66 Decrementables.
 */
export function computeMveSummary({
  ambiente = {},
  mve = {},
  fallbackExchangeRate = 0,
  fallbackInvoiceUsd = 0,
  importerProfile = {},
  broker = null,
} = {}) {
  const data = createDefaultMveData(mve);
  const baseTc =
    Number(data.exchangeRate) > 0
      ? Number(data.exchangeRate)
      : Number(fallbackExchangeRate) > 0
      ? Number(fallbackExchangeRate)
      : 0;

  const toMxn = (amount, currency = 'USD', rowTc = 0) => {
    const amt = Number(amount) || 0;
    if (amt === 0) return 0;
    const cur = String(currency || 'USD').toUpperCase();
    if (cur === 'MXN') return round2(amt);
    const tc = Number(rowTc) > 0 ? Number(rowTc) : baseTc;
    return tc > 0 ? round2(amt * tc) : 0;
  };

  // 1. Precio Pagado (Precio ya transferido al proveedor)
  let totalPaidUsd = 0;
  let totalPaidMxn = 0;
  for (const row of data.paidEntries || []) {
    const amt = Number(row.amount) || 0;
    if (String(row.currency || 'USD').toUpperCase() === 'USD') totalPaidUsd += amt;
    totalPaidMxn += toMxn(amt, row.currency, row.exchangeRate);
  }

  // 2. Precio por Pagar (Saldo pendiente al proveedor)
  let totalPayableUsd = 0;
  let totalPayableMxn = 0;
  for (const row of data.payableEntries || []) {
    const amt = Number(row.amount) || 0;
    if (String(row.currency || 'USD').toUpperCase() === 'USD') totalPayableUsd += amt;
    totalPayableMxn += toMxn(amt, row.currency, row.exchangeRate);
  }

  // 3. Compenso Pago / Pagos Indirectos (Circular BSL048/2025)
  // ONLY items classified as legal Indirect Payments (Art. 64 LA / Art. 112 RLA) add to Valor en Aduana!
  let totalIndirectPaymentsUsd = 0;
  let totalIndirectPaymentsMxn = 0;
  let totalCommercialCompensationsUsd = 0;
  for (const row of data.compensations || []) {
    const meta = MVE_COMPENSATION_SUBTYPES.find((s) => s.code === row.subtype);
    const isIndirect = meta ? meta.isIndirectPayment : true;
    const amt = Number(row.amount) || 0;
    if (isIndirect) {
      if (String(row.currency || 'USD').toUpperCase() === 'USD') totalIndirectPaymentsUsd += amt;
      totalIndirectPaymentsMxn += toMxn(amt, row.currency, row.exchangeRate);
    } else if (String(row.currency || 'USD').toUpperCase() === 'USD') {
      totalCommercialCompensationsUsd += amt;
    }
  }

  // 4. Incrementables Art. 65 LA (auto-pulled from Ambiente: Ocean Freight Pure + Carrier Charges + Forwarding + Insurance + Royalties + Commissions)
  const autoIncrementables = [];
  const pushIncr = (code, label, rawAmt) => {
    const amt = Number(rawAmt) || 0;
    if (amt > 0) {
      autoIncrementables.push({
        code,
        label,
        amount: round2(amt),
        currency: 'USD',
        exchangeRate: baseTc,
        amountMxn: toMxn(amt, 'USD', baseTc),
        paidByImporter: true,
        erogationDate: ambiente.etdDate || ambiente.invoiceDate || '',
      });
    }
  };
  pushIncr('FLETE', 'Flete Marítimo Internacional (Art. 65 I d)', ambiente.oceanFreightPureUsd);
  if (data.includeCarrierChargesAsIncrementable) {
    pushIncr('CARGOS_NAVIERA', 'Cargos Naviera Origen / Conexos (Art. 65 I d)', ambiente.oceanCarrierChargesUsd);
  }
  if (data.includeForwardingAsIncrementable) {
    pushIncr('OTROS', 'Forwarding Fee / Otros Incrementables (Art. 65 I d)', ambiente.forwardingFeeUsd);
  }
  pushIncr('SEGURO', 'Seguro de Mercancía en Tránsito (Art. 65 I d)', ambiente.insuranceUsd);
  pushIncr('REGALIAS', 'Regalías y Derechos de Licencia (Art. 65 III)', ambiente.royaltiesUsd);
  pushIncr('COMISIONES', 'Comisiones y Gastos de Corretaje (Art. 65 I a)', ambiente.commissionsUsd);

  const excludedDestinationChargesUsd = round2(
    (!data.includeCarrierChargesAsIncrementable ? Number(ambiente.oceanCarrierChargesUsd) || 0 : 0) +
      (!data.includeForwardingAsIncrementable ? Number(ambiente.forwardingFeeUsd) || 0 : 0)
  );

  const totalIncrementablesUsd = round2(
    autoIncrementables.reduce((s, r) => s + r.amount, 0)
  );
  const totalIncrementablesMxn = round2(
    autoIncrementables.reduce((s, r) => s + r.amountMxn, 0)
  );

  // 5. Decrementables Art. 66 LA
  let totalDecrementablesUsd = 0;
  let totalDecrementablesMxn = 0;
  for (const row of data.decrementables || []) {
    const amt = Number(row.amount) || 0;
    if (String(row.currency || 'USD').toUpperCase() === 'USD') totalDecrementablesUsd += amt;
    totalDecrementablesMxn += toMxn(amt, row.currency, row.exchangeRate);
  }

  const invoiceValueUsd = round2(
    Number(fallbackInvoiceUsd) > 0
      ? Number(fallbackInvoiceUsd)
      : Number(ambiente.finalInvoiceTotalUsd) || 0
  );
  const declaredPaymentsUsd = round2(totalPaidUsd + totalPayableUsd);
  const paymentVsInvoiceDiffUsd =
    invoiceValueUsd > 0 && declaredPaymentsUsd > 0
      ? round2(declaredPaymentsUsd - invoiceValueUsd)
      : invoiceValueUsd > 0
      ? round2(-invoiceValueUsd)
      : 0;

  // If user hasn't itemized paid/payable tranches yet, estimate Valor en Aduana using invoiceValueUsd * baseTc so they can preview immediately
  const hasItemizedPayments =
    (data.paidEntries || []).length > 0 || (data.payableEntries || []).length > 0;
  const effectiveCommercialMxn = hasItemizedPayments
    ? round2(totalPaidMxn + totalPayableMxn + totalIndirectPaymentsMxn)
    : round2(toMxn(invoiceValueUsd, 'USD', baseTc) + totalIndirectPaymentsMxn);

  const totalValorAduanaMxn = Math.max(
    0,
    round2(effectiveCommercialMxn + totalIncrementablesMxn - totalDecrementablesMxn)
  );
  const totalValorAduanaUsd = round2(
    (hasItemizedPayments ? declaredPaymentsUsd : invoiceValueUsd) +
      totalIndirectPaymentsUsd +
      totalIncrementablesUsd -
      totalDecrementablesUsd
  );

  const consultRfcs =
    Array.isArray(data.consultRfcs) && data.consultRfcs.length > 0
      ? data.consultRfcs
      : broker?.rfc
      ? [
          {
            rfc: broker.rfc,
            name: broker.agency || broker.name || 'Agencia Aduanal',
            figureType: 'AA',
          },
        ]
      : [];

  return {
    mve: data,
    baseExchangeRate: baseTc,
    invoiceValueUsd,
    hasItemizedPayments,
    totalPaidUsd: round2(totalPaidUsd),
    totalPaidMxn: round2(totalPaidMxn),
    totalPayableUsd: round2(totalPayableUsd),
    totalPayableMxn: round2(totalPayableMxn),
    declaredPaymentsUsd,
    paymentVsInvoiceDiffUsd,
    paymentsMatchInvoice:
      hasItemizedPayments && invoiceValueUsd > 0 && Math.abs(paymentVsInvoiceDiffUsd) <= 0.05,
    totalIndirectPaymentsUsd: round2(totalIndirectPaymentsUsd),
    totalIndirectPaymentsMxn: round2(totalIndirectPaymentsMxn),
    totalCommercialCompensationsUsd: round2(totalCommercialCompensationsUsd),
    incrementables: autoIncrementables,
    excludedDestinationChargesUsd,
    totalIncrementablesUsd,
    totalIncrementablesMxn,
    totalDecrementablesUsd: round2(totalDecrementablesUsd),
    totalDecrementablesMxn: round2(totalDecrementablesMxn),
    totalValorAduanaUsd,
    totalValorAduanaMxn,
    consultRfcs,
    importerRfc: importerProfile?.rfc || '',
    importerName: importerProfile?.name || '',
  };
}

/**
 * Evaluates the 10 mandatory annexes of Art. 81 RLA (Documentos anexos a la MVE)
 * plus VUCEM transmission readiness (RGCE 1.5.1).
 */
export function evaluateMveArt81Readiness({
  ambiente = {},
  mveSummary = null,
  shipmentDocs = [],
  supplierContract = null,
}) {
  const summary = mveSummary || computeMveSummary({ ambiente, mve: ambiente.mve });
  const docs = Array.isArray(shipmentDocs) ? shipmentDocs : [];
  const hasDoc = (...types) => docs.some((d) => types.includes(d.file_type));

  const checklist = [
    {
      fraction: 'Art. 81 I',
      label: 'Factura Comercial / Documento Equivalente (COVE)',
      required: true,
      ok: Boolean(ambiente.invoiceNumber && hasDoc('invoice')),
      detail: hasDoc('invoice')
        ? `Factura ${ambiente.invoiceNumber || ''} cargada${summary.mve.coveNumber ? ` · ${summary.mve.coveNumber}` : ' (falta folio COVE)'}`
        : 'Sube el PDF de la Commercial Invoice',
    },
    {
      fraction: 'Art. 81 II',
      label: 'Conocimiento de Embarque (B/L) y Packing List',
      required: true,
      ok: Boolean(hasDoc('bl') && hasDoc('packing_list')),
      detail:
        hasDoc('bl') && hasDoc('packing_list')
          ? `BL ${ambiente.blNumber || ''} + Packing List en bóveda`
          : `Falta: ${[!hasDoc('bl') && 'Bill of Lading', !hasDoc('packing_list') && 'Packing List'].filter(Boolean).join(', ')}`,
    },
    {
      fraction: 'Art. 81 III',
      label: 'Comprobante de Origen / Procedencia (si aplica trato arancelario)',
      required: false,
      ok: true,
      detail: hasDoc('certificate')
        ? 'Certificado en bóveda'
        : 'Opcional (China sin TLC — origen declarado en factura)',
    },
    {
      fraction: 'Art. 81 IV',
      label: 'Garantía Art. 36-A I e) LA (Cuenta Aduanera de Garantía, si aplica)',
      required: false,
      ok: true,
      detail: 'No aplica salvo mercancía sujeta a precio estimado',
    },
    {
      fraction: 'Art. 81 V',
      label: 'Comprobante de Pago Bancario (Transferencia SWIFT / T/T)',
      required: true,
      ok: Boolean(
        hasDoc('swift_payment') ||
          (summary.mve.payableEntries?.length > 0 && summary.mve.paidEntries?.length === 0)
      ),
      detail: hasDoc('swift_payment')
        ? 'Comprobante SWIFT/T/T cargado en bóveda'
        : summary.mve.payableEntries?.length > 0 && summary.mve.paidEntries?.length === 0
        ? 'Operación declarada 100% Precio por Pagar (subir SWIFT al liquidar)'
        : 'Sube el comprobante bancario (SWIFT / transferencia) en Bóveda',
    },
    {
      fraction: 'Art. 81 VI',
      label: 'Gastos de Transporte, Seguros y Conexos (Debit Note)',
      required: true,
      ok: Boolean(hasDoc('debit_note') || summary.totalIncrementablesUsd === 0),
      detail: hasDoc('debit_note')
        ? `Debit Note cargada · Incrementables USD $${summary.totalIncrementablesUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
        : 'Sube la Debit Note del forwarder para soportar Art. 65 LA',
    },
    {
      fraction: 'Art. 81 VII',
      label: 'Contrato Marco y/o Orden de Compra (Materialidad)',
      required: true,
      ok: Boolean(hasDoc('po', 'pi_confirmation') || supplierContract?.status === 'signed'),
      detail:
        supplierContract?.status === 'signed'
          ? `Contrato Marco firmado (${supplierContract.contractNumber || '2027'}) + OC/PI`
          : hasDoc('po', 'pi_confirmation')
          ? 'OC / PI firmada en bóveda'
          : 'Sube la OC / PI confirmada o firma el Contrato Marco',
    },
    {
      fraction: 'Art. 81 VIII',
      label: 'Soporte de Incrementables Art. 65 LA (y validación pagos indirectos)',
      required: true,
      ok: Boolean(
        summary.mve.noIndirectPaymentsConfirmed ||
          (summary.mve.compensations || []).length > 0
      ),
      detail:
        (summary.mve.compensations || []).length > 0
          ? `${summary.mve.compensations.length} registro(s) en Compenso Pago / Pagos Indirectos`
          : summary.mve.noIndirectPaymentsConfirmed
          ? 'Confirmado: sin pagos indirectos (Circular BSL048/2025)'
          : 'Confirma si hubo pagos indirectos (moldes, pruebas, deudas del proveedor)',
    },
    {
      fraction: 'Art. 81 IX',
      label: 'Cuadre Precio Pagado + Por Pagar vs. Factura Comercial',
      required: true,
      ok: summary.paymentsMatchInvoice,
      detail: summary.paymentsMatchInvoice
        ? `Cuadra al 100%: USD $${summary.declaredPaymentsUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
        : summary.hasItemizedPayments
        ? `Diferencia de USD $${summary.paymentVsInvoiceDiffUsd.toFixed(2)} vs. factura ($${summary.invoiceValueUsd.toFixed(2)})`
        : 'Registra al menos un tramo en Precio Pagado o Precio por Pagar',
    },
    {
      fraction: 'Art. 81 X',
      label: 'Notas de Crédito / Descuentos especiales (si aplica)',
      required: false,
      ok: true,
      detail:
        summary.totalCommercialCompensationsUsd > 0
          ? `Descuento/compensación por USD $${summary.totalCommercialCompensationsUsd.toFixed(2)} — adjuntar Nota de Crédito`
          : 'Sin descuentos especiales declarados',
    },
  ];

  const mandatoryItems = checklist.filter((c) => c.required);
  const mandatoryOkCount = mandatoryItems.filter((c) => c.ok).length;
  const totalOkCount = checklist.filter((c) => c.ok).length;

  return {
    checklist,
    mandatoryOkCount,
    mandatoryTotal: mandatoryItems.length,
    totalOkCount,
    totalCount: checklist.length,
    isReadyToTransmit:
      mandatoryOkCount === mandatoryItems.length &&
      summary.baseExchangeRate > 0 &&
      Boolean(summary.mve.coveNumber),
  };
}

/**
 * Cross-audits the MVE (Formato E2) against a parsed Pedimento Proforma (from glosa.mjs).
 * Catches Valor en Aduana MXN, COVE, MNVA folio, and Vinculación mismatches BEFORE paying the pedimento!
 */
export function crossAuditMveAgainstProforma({
  mveSummary,
  proforma = {},
  ambiente = {},
}) {
  if (!mveSummary) return { checks: [], mismatches: [], isClean: true };
  const checks = [];

  // 1. Valor en Aduana MXN (MVE vs Pedimento Proforma)
  const declaredVaMxn = Number(proforma.declaredValorAduanaMxn) || 0;
  if (mveSummary.totalValorAduanaMxn > 0 && declaredVaMxn > 0) {
    const diff = round2(declaredVaMxn - mveSummary.totalValorAduanaMxn);
    checks.push({
      id: 'mve_valor_aduana',
      label: 'Valor en Aduana MXN (MVE E2 vs. Pedimento)',
      expected: `$${mveSummary.totalValorAduanaMxn.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
      declared: `$${declaredVaMxn.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
      status: Math.abs(diff) <= 10 ? 'matches' : 'differs',
      diff,
      note:
        Math.abs(diff) <= 10
          ? 'Cuadra dentro de tolerancia de redondeo'
          : `Discrepancia de $${diff.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN — riesgo multa 130%–150% si no se alinea antes de pagar`,
    });
  }

  // 2. COVE Number (MVE vs Pedimento)
  const expCove = String(mveSummary.mve?.coveNumber || '').trim().toUpperCase();
  const decCove = String(proforma.declaredCoveNumber || '').trim().toUpperCase();
  if (expCove || decCove) {
    checks.push({
      id: 'mve_cove',
      label: 'Acuse de Valor (COVE vinculado a MVE)',
      expected: expCove || 'Pendiente capturar en MVE',
      declared: decCove || 'No detectado en proforma',
      status: !expCove || !decCove ? 'needs_review' : expCove === decCove ? 'matches' : 'differs',
      note:
        expCove && decCove && expCove !== decCove
          ? 'El COVE de la MVE no coincide con el declarado en el pedimento'
          : '',
    });
  }

  // 3. Folio MNVA (RGCE 1.5.1 Fracc. III — obligatorio en bloque e-Document a partir de 15 Ene 2027)
  const expMnva = String(mveSummary.mve?.mnvaFolio || '').trim().toUpperCase();
  const decMnva = String(proforma.declaredMnvaFolio || '').trim().toUpperCase();
  if (expMnva || decMnva) {
    checks.push({
      id: 'mve_mnva',
      label: 'Folio e-Document MVE (MNVA · RGCE 1.5.1)',
      expected: expMnva || 'Sin folio MNVA capturado',
      declared: decMnva || 'No declarado en proforma',
      status: !expMnva || !decMnva ? 'needs_review' : expMnva === decMnva ? 'matches' : 'differs',
      note:
        expMnva && !decMnva
          ? `Falta declarar el folio ${expMnva} en el bloque e-Document del pedimento`
          : expMnva && decMnva && expMnva !== decMnva
          ? `La proforma declara ${decMnva} pero el folio MVE es ${expMnva}`
          : '',
    });
  }

  // 4. Vinculación (Art. 68 LA)
  const expVinc = String(ambiente.vinculacion || 'NO').trim().toUpperCase();
  const decVinc = String(proforma.declaredVinculacion || '').trim().toUpperCase();
  if (decVinc) {
    checks.push({
      id: 'mve_vinculacion',
      label: 'Vinculación Importador–Proveedor (MVE vs. Pedimento)',
      expected: expVinc,
      declared: decVinc,
      status: expVinc === decVinc ? 'matches' : 'differs',
      note: expVinc !== decVinc ? 'Contradicción en vinculación entre MVE y Pedimento' : '',
    });
  }

  const mismatches = checks.filter((c) => c.status === 'differs');
  return {
    checks,
    mismatches,
    isClean: mismatches.length === 0,
  };
}

/**
 * Generates a clean copy-ready VUCEM Formato E2 Capture Sheet (plain text)
 * so the importer can paste directly into VUCEM without typos or send to BSL.
 */
export function buildVucemE2CaptureText({
  po = {},
  ambiente = {},
  supplier = {},
  mveSummary = null,
}) {
  const s = mveSummary || computeMveSummary({ ambiente, mve: ambiente.mve });
  const m = s.mve;
  const methodObj =
    MVE_VALUATION_METHODS.find((x) => x.code === m.valuationMethod) || MVE_VALUATION_METHODS[0];
  const fmtMxn = (v) =>
    `$${Number(v || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN`;
  const fmtUsd = (v) =>
    `USD $${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const lines = [
    `=== MANIFESTACIÓN DE VALOR ELECTRÓNICA (MVE · FORMATO E2 · RGCE 1.5.1) ===`,
    `Operación: ${ambiente.operationNumber || '—'} | OC: ${po.po_number || '—'} | Ref. AA: ${ambiente.customsBrokerRef || '—'}`,
    ``,
    `1. DATOS DEL IMPORTADOR`,
    `   RFC: ${s.importerRfc || '—'}`,
    `   Razón Social: ${s.importerName || '—'}`,
    ``,
    `2. RFCs DE CONSULTA (AGENTE / AGENCIA ADUANAL)`,
    ...(s.consultRfcs.length > 0
      ? s.consultRfcs.map((r) => `   • ${r.rfc} — ${r.name} (${r.figureType || 'AA'})`)
      : [`   • Pendiente agregar RFC de consulta de Agencia Aduanal`]),
    ``,
    `3. INFORMACIÓN ACUSE DE VALOR Y PEDIMENTO`,
    `   COVE: ${m.coveNumber || 'PENDIENTE'}`,
    `   Factura Comercial: ${ambiente.invoiceNumber || '—'} (Fecha: ${ambiente.invoiceDate || '—'})`,
    `   Proveedor: ${supplier?.name || supplier?.company_name || '—'} (Tax ID: ${supplier?.taxId || supplier?.tax_id || '—'})`,
    `   Método de Valoración: ${methodObj.label}`,
    `   INCOTERM: ${ambiente.incoterm || 'FOB'} ${ambiente.incotermPort || ''}`.trim(),
    `   ¿Existe vinculación?: ${ambiente.vinculacion || 'NO'}`,
    `   Pedimento: ${m.pedimentoNumber || 'Pendiente'} | Patente: ${ambiente.brokerPatent || '—'} | Aduana: ${ambiente.customsOfficeCode || '—'}`,
    `   Tipo de Cambio Base: ${s.baseExchangeRate || 'PENDIENTE'}`,
    ``,
    `4. PRECIO PAGADO (${(m.paidEntries || []).length} exhibición(es))`,
    ...((m.paidEntries || []).length > 0
      ? m.paidEntries.map(
          (p, i) =>
            `   ${i + 1}) Fecha: ${p.date || '—'} | Importe: ${p.currency || 'USD'} ${Number(p.amount || 0).toFixed(2)} | TC: ${p.exchangeRate || s.baseExchangeRate || '—'} | Forma: ${p.paymentForm || 'TE'}${p.swiftRef ? ` | Ref SWIFT: ${p.swiftRef}` : ''}`
        )
      : [`   (Sin pagos registrados aún)`]),
    ``,
    `5. PRECIO POR PAGAR (${(m.payableEntries || []).length} exhibición(es))`,
    ...((m.payableEntries || []).length > 0
      ? m.payableEntries.map(
          (p, i) =>
            `   ${i + 1}) Fecha est.: ${p.expectedDate || '—'} | Importe: ${p.currency || 'USD'} ${Number(p.amount || 0).toFixed(2)} | TC: ${p.exchangeRate || s.baseExchangeRate || '—'} | Forma: ${p.paymentForm || 'TE'} | Momento: ${p.paymentMoment || 'Contra copia BL'}`
        )
      : [`   (Sin saldos por pagar)`]),
    ``,
    `6. COMPENSO PAGO / PAGOS INDIRECTOS (Art. 64 LA · Art. 112 RLA · Circular BSL048/2025)`,
    ...((m.compensations || []).length > 0
      ? m.compensations.map((c, i) => {
          const meta = MVE_COMPENSATION_SUBTYPES.find((x) => x.code === c.subtype);
          return `   ${i + 1}) [${meta?.isIndirectPayment === false ? 'COMPENSACIÓN COMERCIAL' : 'PAGO INDIRECTO'}] Fecha: ${c.date || '—'} | ${c.currency || 'USD'} ${Number(c.amount || 0).toFixed(2)} | Motivo: ${c.reason || meta?.label || '—'}`;
        })
      : [
          `   ${m.noIndirectPaymentsConfirmed ? 'Confirmado: SIN pagos indirectos ni compensaciones.' : 'Pendiente confirmar si existieron pagos indirectos.'}`,
        ]),
    ``,
    `7. INCREMENTABLES (ART. 65 LA)`,
    ...(s.incrementables.length > 0
      ? s.incrementables.map(
          (inc) =>
            `   • ${inc.label}: ${fmtUsd(inc.amount)} (${fmtMxn(inc.amountMxn)}) | A cargo del importador: SÍ`
        )
      : [`   • Sin incrementables capturados`]),
    ``,
    `8. DECREMENTABLES (ART. 66 LA)`,
    ...((m.decrementables || []).length > 0
      ? m.decrementables.map(
          (dec) =>
            `   • ${dec.type || 'OTROS'}: ${dec.currency || 'USD'} ${Number(dec.amount || 0).toFixed(2)} (${dec.notes || ''})`
        )
      : [`   • $0.00 MXN`]),
    ``,
    `9. RESUMEN DE VALOR EN ADUANA (EN MONEDA NACIONAL — FORMATO E2)`,
    `   Importe total del precio pagado:        ${fmtMxn(s.totalPaidMxn)} (${fmtUsd(s.totalPaidUsd)})`,
    `   Importe total del precio por pagar:     ${fmtMxn(s.totalPayableMxn)} (${fmtUsd(s.totalPayableUsd)})`,
    ...(s.totalIndirectPaymentsMxn > 0
      ? [`   Pagos indirectos (Compenso Pago):       ${fmtMxn(s.totalIndirectPaymentsMxn)} (${fmtUsd(s.totalIndirectPaymentsUsd)})`]
      : []),
    `   Importe total de incrementables:        ${fmtMxn(s.totalIncrementablesMxn)} (${fmtUsd(s.totalIncrementablesUsd)})`,
    `   Importe total de decrementables:        ${fmtMxn(s.totalDecrementablesMxn)}`,
    `   ------------------------------------------------------------`,
    `   TOTAL DEL VALOR EN ADUANA:              ${fmtMxn(s.totalValorAduanaMxn)} (${fmtUsd(s.totalValorAduanaUsd)})`,
    ``,
    `10. e-DOCUMENTS ANEXOS Y FOLIO MVE`,
    `    Folio MVE (MNVA): ${m.mnvaFolio || 'PENDIENTE DE TRANSMISIÓN EN VUCEM'}`,
    ...((m.eDocuments || []).length > 0
      ? m.eDocuments.map((ed) => `    • ${ed.folio} (${ed.docType || 'Anexo Art. 81'}) ${ed.description || ''}`.trim())
      : [`    • Adjuntar e-Documents de Factura, BL, Packing, SWIFT, Contrato y Debit Note`]),
  ];

  return lines.join('\n');
}

/**
 * Generates an official printable Formato E2 Draft PDF (for 5-year Art. 30 CFF archive or sending to BSL)
 * using jsPDF (already installed in package.json).
 */
export async function downloadMveFormatoE2Pdf({
  po = {},
  ambiente = {},
  supplier = {},
  importerProfile = {},
  mveSummary = null,
}) {
  const { jsPDF } = await import('jspdf');
  const s = mveSummary || computeMveSummary({ ambiente, mve: ambiente.mve, importerProfile });
  const m = s.mve;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 42;
  const contentW = pageW - margin * 2;
  let y = 44;

  const ensureSpace = (needed = 40) => {
    if (y + needed > 740) {
      doc.addPage();
      y = 44;
    }
  };

  const fmtMxn = (v) =>
    `$${Number(v || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN`;
  const fmtUsd = (v) =>
    `USD $${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentW, 44, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('MANIFESTACIÓN DE VALOR ELECTRÓNICA (MVE · FORMATO E2)', margin + 12, y + 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `RGCE 1.5.1 · Art. 59 III LA · Art. 81 RLA · Borrador de Trabajo y Archivo Digital (Art. 30 CFF — 5 años)`,
    margin + 12,
    y + 33
  );
  y += 58;

  const drawSection = (title) => {
    ensureSpace(34);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 18, 'F');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(title, margin + 8, y + 12);
    y += 24;
  };

  const drawRow = (label, value) => {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(String(label || ''), margin + 4, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(String(value || '—'), contentW - 185);
    doc.text(wrapped, margin + 185, y);
    y += Math.max(14, wrapped.length * 11 + 3);
  };

  drawSection('1. DATOS DE LA MANIFESTACIÓN DE VALOR E IMPORTADOR');
  drawRow('RFC del Importador:', s.importerRfc || importerProfile?.rfc || '—');
  drawRow('Razón Social:', s.importerName || importerProfile?.name || '—');
  drawRow('Operación / OC / Ref. AA:', `${ambiente.operationNumber || '—'} · ${po.po_number || '—'} · ${ambiente.customsBrokerRef || '—'}`);
  drawRow('Folio VUCEM MVE (MNVA):', m.mnvaFolio || 'PENDIENTE DE TRANSMISIÓN EN VUCEM');
  drawRow(
    'RFCs de Consulta:',
    s.consultRfcs.length > 0
      ? s.consultRfcs.map((r) => `${r.rfc} (${r.name} · ${r.figureType || 'AA'})`).join(' | ')
      : 'Por designar'
  );

  drawSection('2. INFORMACIÓN ACUSE DE VALOR (COVE) Y PEDIMENTO');
  const methodObj =
    MVE_VALUATION_METHODS.find((x) => x.code === m.valuationMethod) || MVE_VALUATION_METHODS[0];
  drawRow('Número de COVE:', m.coveNumber || 'Pendiente');
  drawRow('Factura Comercial:', `${ambiente.invoiceNumber || '—'} · Fecha: ${ambiente.invoiceDate || '—'} · ${fmtUsd(s.invoiceValueUsd)}`);
  drawRow('Proveedor / Tax ID:', `${supplier?.name || supplier?.company_name || '—'} (${supplier?.taxId || supplier?.tax_id || '—'})`);
  drawRow('Método de Valoración:', methodObj.label);
  drawRow('INCOTERM / Vinculación:', `${ambiente.incoterm || 'FOB'} ${ambiente.incotermPort || ''} · Vinculación: ${ambiente.vinculacion || 'NO'}`);
  drawRow('Pedimento / Patente / Aduana:', `${m.pedimentoNumber || 'Pendiente'} · Patente ${ambiente.brokerPatent || '—'} · Aduana ${ambiente.customsOfficeCode || '—'}`);
  drawRow('Tipo de Cambio Base:', s.baseExchangeRate ? `${s.baseExchangeRate} MXN/USD` : 'Pendiente');

  drawSection('3. PRECIO PAGADO, PRECIO POR PAGAR Y COMPENSO PAGO (PAGOS INDIRECTOS)');
  for (const [i, p] of (m.paidEntries || []).entries()) {
    drawRow(
      `Precio Pagado #${i + 1}:`,
      `${p.date || '—'} · ${p.currency || 'USD'} ${Number(p.amount || 0).toFixed(2)} · TC ${p.exchangeRate || s.baseExchangeRate || '—'} · ${p.paymentForm || 'TE'}${p.swiftRef ? ` · Ref: ${p.swiftRef}` : ''}`
    );
  }
  for (const [i, p] of (m.payableEntries || []).entries()) {
    drawRow(
      `Precio por Pagar #${i + 1}:`,
      `Est. ${p.expectedDate || '—'} · ${p.currency || 'USD'} ${Number(p.amount || 0).toFixed(2)} · TC ${p.exchangeRate || s.baseExchangeRate || '—'} · ${p.paymentForm || 'TE'} · ${p.paymentMoment || ''}`
    );
  }
  for (const [i, c] of (m.compensations || []).entries()) {
    const meta = MVE_COMPENSATION_SUBTYPES.find((x) => x.code === c.subtype);
    drawRow(
      `Compenso Pago #${i + 1}:`,
      `[${meta?.isIndirectPayment === false ? 'Comercial' : 'Pago Indirecto'}] ${c.date || '—'} · ${c.currency || 'USD'} ${Number(c.amount || 0).toFixed(2)} · ${c.reason || meta?.label || ''}`
    );
  }
  if (
    !(m.paidEntries || []).length &&
    !(m.payableEntries || []).length &&
    !(m.compensations || []).length
  ) {
    drawRow('Pagos:', 'Sin exhibiciones capturadas aún (calculado sobre valor comercial de factura)');
  }

  drawSection('4. INCREMENTABLES (ART. 65 LA) Y DECREMENTABLES (ART. 66 LA)');
  for (const inc of s.incrementables) {
    drawRow(inc.label, `${fmtUsd(inc.amount)} = ${fmtMxn(inc.amountMxn)} (A cargo importador: SÍ)`);
  }
  if (s.incrementables.length === 0) drawRow('Incrementables Art. 65:', '$0.00 MXN');
  for (const dec of m.decrementables || []) {
    drawRow(`Decrementable (${dec.type || 'Art. 66'}):`, `${dec.currency || 'USD'} ${Number(dec.amount || 0).toFixed(2)} · ${dec.notes || ''}`);
  }

  drawSection('5. DETERMINACIÓN DEL VALOR EN ADUANA (MONEDA NACIONAL)');
  drawRow('Importe total Precio Pagado:', `${fmtMxn(s.totalPaidMxn)} (${fmtUsd(s.totalPaidUsd)})`);
  drawRow('Importe total Precio por Pagar:', `${fmtMxn(s.totalPayableMxn)} (${fmtUsd(s.totalPayableUsd)})`);
  if (s.totalIndirectPaymentsMxn > 0) {
    drawRow('Pagos Indirectos (Compenso Pago):', `${fmtMxn(s.totalIndirectPaymentsMxn)} (${fmtUsd(s.totalIndirectPaymentsUsd)})`);
  }
  drawRow('Importe total Incrementables:', `${fmtMxn(s.totalIncrementablesMxn)} (${fmtUsd(s.totalIncrementablesUsd)})`);
  drawRow('Importe total Decrementables:', `${fmtMxn(s.totalDecrementablesMxn)}`);

  ensureSpace(34);
  doc.setFillColor(236, 253, 245);
  doc.rect(margin, y, contentW, 24, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(6, 95, 70);
  doc.text('TOTAL DEL VALOR EN ADUANA (MN):', margin + 10, y + 16);
  doc.text(`${fmtMxn(s.totalValorAduanaMxn)}   (${fmtUsd(s.totalValorAduanaUsd)})`, pageW - margin - 10, y + 16, {
    align: 'right',
  });
  y += 34;

  if ((m.eDocuments || []).length > 0) {
    drawSection('6. e-DOCUMENTS ANEXOS (ART. 81 RLA)');
    for (const ed of m.eDocuments) {
      drawRow(ed.folio || 'e-Document', `${ed.docType || ''} ${ed.description || ''}`.trim());
    }
  }

  const safeRef = String(ambiente.operationNumber || ambiente.invoiceNumber || po.po_number || 'MVE')
    .replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `MVE_Formato_E2_${safeRef}.pdf`;
  doc.save(fileName);
  return fileName;
}
