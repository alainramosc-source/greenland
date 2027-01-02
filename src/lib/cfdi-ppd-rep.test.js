import {
  buildRepDraftPreview,
  computePpdFiscalReceivables,
  createSyntheticPpdReceivablesData,
  validatePpdPaymentApplication,
} from './cfdi-ppd-rep.mjs';

describe('Block 16 — Complementos de pago PPD (cfdi-ppd-rep)', () => {
  test('computes multi-invoice single payment (1:N) AND multiple partial payments on 1 invoice (N:1) with exact previous, paid, and unpaid balances while separating commercial vs fiscal layers', () => {
    const { invoices, payments, allocations } = createSyntheticPpdReceivablesData();

    // Add 2nd payment ($5,000) partially applied: $3,500 to FT-998 (Parcialidad #2!) + $1,500 to FT-997 (Parcialidad #2!)
    const extendedAllocations = [
      ...allocations,
      { id: 'alloc-3', payment_id: 'pay-com-2', invoice_id: 'ppd-inv-1', amount_applied: 3500 },
      { id: 'alloc-4', payment_id: 'pay-com-2', invoice_id: 'ppd-inv-2', amount_applied: 1500 },
    ];

    const state = computePpdFiscalReceivables(invoices, payments, extendedAllocations);
    expect(state.commercialAndFiscalSeparated).toBe(true);
    expect(state.simulationOnly).toBe(true);

    // FT-998 ($10,000): Parc #1 Ant 10000 / Pag 4000 / Insol 6000; Parc #2 Ant 6000 / Pag 3500 / Insol 2500
    const ft998 = state.invoices.find((i) => i.id === 'ppd-inv-1');
    expect(ft998.partialities).toHaveLength(2);
    expect(ft998.partialities[0]).toMatchObject({
      partiality_number: 1,
      previous_balance: 10000,
      amount_paid: 4000,
      unpaid_balance: 6000,
    });
    expect(ft998.partialities[1]).toMatchObject({
      partiality_number: 2,
      previous_balance: 6000,
      amount_paid: 3500,
      unpaid_balance: 2500,
    });
    expect(ft998.remaining_insoluto).toBe(2500);

    // FT-997 ($4,000): Parc #1 Ant 4000 / Pag 2000 / Insol 2000; Parc #2 Ant 2000 / Pag 1500 / Insol 500
    const ft997 = state.invoices.find((i) => i.id === 'ppd-inv-2');
    expect(ft997.remaining_insoluto).toBe(500);

    // Both payments are multi-CFDI (1 payment -> 2 PPD invoices)
    const p1 = state.payments.find((p) => p.id === 'pay-com-1');
    expect(p1.isMultiInvoice).toBe(true);
    expect(p1.applied_fiscal).toBe(6000);
    expect(p1.unapplied_commercial).toBe(0);

    // Draft REP Type P preview includes both related documents with exact partiality balances
    const repDraft = buildRepDraftPreview(p1, state.invoices);
    expect(repDraft.type).toBe('P');
    expect(repDraft.simulationOnly).toBe(true);
    expect(repDraft.monto_aplicado).toBe(6000);
    expect(repDraft.doctos_relacionados).toHaveLength(2);
  });

  test('rejects over-applying beyond invoice unpaid balance or beyond unapplied commercial payment, and rejects mixing different fiscal receptors in 1 REP', () => {
    const { invoices, payments, allocations } = createSyntheticPpdReceivablesData();
    const state = computePpdFiscalReceivables(invoices, payments, allocations);
    const pay2 = state.payments.find((p) => p.id === 'pay-com-2'); // $5,000 unapplied

    // Exceeds FT-997 insoluto ($2,000)
    const overInvoice = validatePpdPaymentApplication({
      payment: pay2,
      targetAllocations: [{ invoice_id: 'ppd-inv-2', amount_applied: 2500 }],
      computedInvoices: state.invoices,
    });
    expect(overInvoice.valid).toBe(false);
    expect(overInvoice.errors[0]).toMatch(/excede el saldo insoluto/i);

    // Exceeds commercial payment amount ($5,000)
    const overPayment = validatePpdPaymentApplication({
      payment: pay2,
      targetAllocations: [{ invoice_id: 'ppd-inv-1', amount_applied: 5500 }],
      computedInvoices: state.invoices,
    });
    expect(overPayment.valid).toBe(false);
    expect(overPayment.errors[0]).toMatch(/excede el monto disponible del cobro comercial/i);

    // Different RFC receptors in single REP -> rejected
    const mixedRfc = validatePpdPaymentApplication({
      payment: pay2,
      targetAllocations: [
        { invoice_id: 'ppd-inv-1', amount_applied: 1000 },
        { invoice_id: 'ppd-other-rfc', amount_applied: 1000 },
      ],
      computedInvoices: [
        ...state.invoices,
        { id: 'ppd-other-rfc', series: 'FT', folio: 990, customer_rfc: 'ZZZ990101ZZZ', currency: 'MXN', remaining_insoluto: 3000 },
      ],
    });
    expect(mixedRfc.valid).toBe(false);
    expect(mixedRfc.errors[0]).toMatch(/mismo receptor fiscal/i);
  });
});
