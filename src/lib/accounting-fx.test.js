import {
  translateFxIssue,
  getSeriesShortLabel,
  shiftIsoDay,
  validateFxHistoryRange,
  isFxRpcMissingError,
  isFxMissingOpeningError,
  groupFxInvoicesBySupplier,
  linkFxTransactionsWithAllocations,
  summarizeFxPreview,
} from './accounting-fx.mjs';

describe('accounting-fx pure helpers', () => {
  test('validateFxHistoryRange enforces max 366 inclusive days and chronological order', () => {
    expect(validateFxHistoryRange('2026-01-01', '2026-12-31')).toEqual({
      valid: true,
      error: null,
      days: 365,
    });
    expect(validateFxHistoryRange('2026-01-01', '2027-01-01')).toEqual({
      valid: true,
      error: null,
      days: 366,
    });
    expect(validateFxHistoryRange('2026-01-01', '2027-01-02').valid).toBe(false);
    expect(validateFxHistoryRange('2026-05-10', '2026-05-01').valid).toBe(false);
    expect(shiftIsoDay('2026-01-06', -5)).toBe('2026-01-01');
  });

  test('summarizeFxPreview hides bank totals when any USD bank has an issue', () => {
    const previewWithIssue = {
      close_rate: 20,
      banks: [
        { bank: 'USD-1', issue: null, usd: 100, mxn: 1900, avg_rate: 19, closing_gain_mxn: 100 },
        { bank: 'USD-2', issue: 'insufficient_usd', usd: null, mxn: null, avg_rate: null, closing_gain_mxn: null },
      ],
      transactions: [{ id: 'tx-1', gain_mxn: 50 }],
      invoices: [{ id: 'inv-1', supplier: 'Prov A', folio: 'F-1', base_rate: 19, usd: 100, mxn: 1900, closing_gain_mxn: -100 }],
    };

    const res = summarizeFxPreview(previewWithIssue);
    expect(res.hasBankIssues).toBe(true);
    expect(res.affectedBanks).toEqual(['USD-2']);
    expect(res.banksUsd).toBeNull();
    expect(res.banksMxn).toBeNull();
    expect(res.banksClosingGainMxn).toBeNull();
    expect(res.netClosingGainMxn).toBeNull();
    expect(res.realizedGainMxn).toBeNull();
    // Invoices are still summarized independently
    expect(res.invoicesUsd).toBe(100);
    expect(res.invoicesClosingGainMxn).toBe(-100);
  });

  test('summarizeFxPreview computes clean bank, invoice, realized and net closing gains when no issues exist', () => {
    const cleanPreview = {
      close_rate: 19.5,
      banks: [
        { bank: 'USD-1', issue: null, usd: 1000, mxn: 19000, avg_rate: 19, closing_gain_mxn: 500 },
      ],
      transactions: [
        { id: 'tx-1', kind: 'fx_purchase', gain_mxn: null },
        { id: 'tx-2', kind: 'payment', gain_mxn: 120.5 },
        { id: 'tx-3', kind: 'payment', gain_mxn: -20.5 },
      ],
      invoices: [
        { id: 'inv-1', supplier: 'China A', folio: 'A-1', base_rate: 18, usd: 200, mxn: 3600, closing_gain_mxn: -300 },
      ],
    };

    const res = summarizeFxPreview(cleanPreview);
    expect(res.hasBankIssues).toBe(false);
    expect(res.banksUsd).toBe(1000);
    expect(res.banksMxn).toBe(19000);
    expect(res.banksClosingGainMxn).toBe(500);
    expect(res.invoicesUsd).toBe(200);
    expect(res.invoicesMxn).toBe(3600);
    expect(res.invoicesClosingGainMxn).toBe(-300);
    expect(res.netClosingGainMxn).toBe(200);
    expect(res.realizedGainMxn).toBe(100);

    // Without close_rate, closing gains remain strictly null
    const noClose = summarizeFxPreview({ ...cleanPreview, close_rate: null });
    expect(noClose.banksClosingGainMxn).toBeNull();
    expect(noClose.invoicesClosingGainMxn).toBeNull();
    expect(noClose.netClosingGainMxn).toBeNull();
  });

  test('groupFxInvoicesBySupplier aggregates invoices per supplier and preserves null closing gains', () => {
    const groups = groupFxInvoicesBySupplier([
      { id: '1', supplier: 'Fab B', folio: '1', usd: 100, mxn: 1800, closing_gain_mxn: null },
      { id: '2', supplier: 'Fab A', folio: '2', usd: 50, mxn: 900, closing_gain_mxn: -25 },
      { id: '3', supplier: 'Fab A', folio: '3', usd: 150, mxn: 2700, closing_gain_mxn: -75 },
    ]);
    expect(groups.map((g) => g.supplier)).toEqual(['Fab A', 'Fab B']);
    expect(groups[0].totalUsd).toBe(200);
    expect(groups[0].totalMxn).toBe(3600);
    expect(groups[0].totalClosingGainMxn).toBe(-100);
    expect(groups[1].totalClosingGainMxn).toBeNull();
  });

  test('linkFxTransactionsWithAllocations attaches matching allocations by payment_id', () => {
    const linked = linkFxTransactionsWithAllocations(
      [
        { id: 'p-1', kind: 'payment' },
        { id: 'p-2', kind: 'fx_purchase' },
      ],
      [
        { payment_id: 'p-1', invoice_id: 'i-1', folio: 'F-10', supplier: 'Prov', amount: 250 },
        { payment_id: 'p-1', invoice_id: 'i-2', folio: 'F-11', supplier: 'Prov', amount: 150 },
      ]
    );
    expect(linked[0].allocations).toHaveLength(2);
    expect(linked[1].allocations).toEqual([]);
  });

  test('error classifiers and labels behave as expected', () => {
    expect(translateFxIssue('opening_required')).toContain('apertura');
    expect(getSeriesShortLabel('SF60653')).toContain('obligaciones');
    expect(isFxRpcMissingError({ message: 'Could not find the function public.fx_preview' })).toBe(true);
    expect(isFxMissingOpeningError({ message: 'Falta apertura para la fecha' })).toBe(true);
  });
});
