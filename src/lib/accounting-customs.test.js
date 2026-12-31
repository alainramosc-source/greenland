import {
  normalizeCustomsNumber,
  formatSatPedimento,
  formatCompactPedimento,
  maskSatPedimentoInput,
  decodeCustomsPedimento,
  detectCustomsOfficeMismatch,
  buildCustomsSavePayload,
  applyFamilyEquivalences,
  suggestPedimentoAllocation,
  isCustomsRpcMissingError,
  createSyntheticCustomsPreviewData,
  formatDocumentaryQty,
  summarizeReconciliationDiagnostic,
  createSyntheticReconcilePreviewData,
  validateCustomsDiagnosticFile,
  validateCustomsCutoffDay,
  translateReconcileReason,
  CUSTOMS_DIAGNOSTIC_MAX_BYTES,
} from './accounting-customs.mjs';

describe('accounting-customs pure helpers', () => {
  test('normalizes 15-digit pedimento and formats official SAT CFDI 4.0 21-char double-space string', () => {
    expect(normalizeCustomsNumber("'26 16 3904 6012987")).toBe('261639046012987');
    expect(normalizeCustomsNumber('26  16  3904  6012987')).toBe('261639046012987');
    expect(normalizeCustomsNumber('6012987')).toBeNull();
    expect(formatSatPedimento('261639046012987')).toBe('26  16  3904  6012987');
    expect(formatSatPedimento('261639046012987').length).toBe(21);
    expect(formatCompactPedimento('261639046012987')).toBe('26 16 3904 6012987');
  });

  test('buildCustomsSavePayload enforces approved SKU requirement, unique (number, code), and unique approved (number, sku)', () => {
    const valid = buildCustomsSavePayload({
      cutoff: '2026-12-31T23:59:59-06:00',
      sha256: 'a'.repeat(64),
      pools: [
        {
          number: '26 16 0000 0000001',
          declared_office: '16',
          code: 'familia',
          unit: 'PZA',
          qty: 7,
          state: 'approved',
          evidence: 'Exp 1',
          skus: ['rojo', 'azul'],
        },
      ],
    });
    expect(valid.valid).toBe(true);
    expect(valid.payload.pools[0]).toEqual({
      number: '261600000000001',
      declared_office: '16',
      code: 'FAMILIA',
      unit: 'PZA',
      qty: 7,
      state: 'approved',
      evidence: 'Exp 1',
      skus: ['ROJO', 'AZUL'],
    });

    const dupSkuSamePedimento = buildCustomsSavePayload({
      cutoff: '2026-12-31T23:59:59-06:00',
      sha256: 'a'.repeat(64),
      pools: [
        { number: '261600000000001', code: 'A', unit: 'PZA', qty: 10, state: 'approved', evidence: 'E1', skus: ['SKU1'] },
        { number: '261600000000001', code: 'B', unit: 'PZA', qty: 20, state: 'approved', evidence: 'E2', skus: ['SKU1'] },
      ],
    });
    expect(dupSkuSamePedimento.valid).toBe(false);
    expect(dupSkuSamePedimento.errors.some((e) => e.includes('duplicado en partidas aprobadas'))).toBe(true);

    const approvedEmptySkus = buildCustomsSavePayload({
      cutoff: '2026-12-31T23:59:59-06:00',
      sha256: 'a'.repeat(64),
      pools: [
        { number: '261600000000001', code: 'A', unit: 'PZA', qty: 10, state: 'approved', evidence: 'E1', skus: [] },
      ],
    });
    expect(approvedEmptySkus.valid).toBe(false);
  });

  test('applyFamilyEquivalences assigns shared variant SKUs without multiplying rows or quantities', () => {
    const pools = [
      { number: '261600000000001', code: 'FAM-1', unit: 'PZA', qty: 100, state: 'blocked', skus: [] },
      { number: '261600000000002', code: 'OTRO', unit: 'PZA', qty: 50, state: 'blocked', skus: [] },
    ];
    const updated = applyFamilyEquivalences(pools, [{ code: 'fam-1', skus: 'var-a, var-b, var-c' }]);
    expect(updated).toHaveLength(2);
    expect(updated[0].qty).toBe(100);
    expect(updated[0].skus).toEqual(['VAR-A', 'VAR-B', 'VAR-C']);
    expect(updated[1].skus).toEqual([]);
  });

  test('suggestPedimentoAllocation splits 100 units across oldest eligible pools (7 from A + 93 from B = 407 remaining)', () => {
    const pools = [
      { id: 1, number: '261600000000001', code: 'FAM', unit: 'PZA', state: 'approved', skus: ['RED', 'BLUE'], available: 7 },
      { id: 2, number: '261600000000002', code: 'FAM', unit: 'PZA', state: 'approved', skus: ['RED', 'BLUE'], available: 500 },
      { id: 3, number: '261600000000003', code: 'FAM', unit: 'PZA', state: 'blocked', skus: ['RED'], available: 999 },
    ];
    const plan = suggestPedimentoAllocation(pools, 'RED', 100);
    expect(plan.complete).toBe(true);
    expect(plan.remainingNeed).toBe(0);
    expect(plan.allocations).toEqual([
      expect.objectContaining({ id: 1, qty: 7, remaining: 0, sharedFamily: true }),
      expect.objectContaining({ id: 2, qty: 93, remaining: 407, sharedFamily: true }),
    ]);

    const shortPlan = suggestPedimentoAllocation(pools, 'BLUE', 600);
    expect(shortPlan.complete).toBe(false);
    expect(shortPlan.remainingNeed).toBe(93);
  });

  test('masks pedimento segments strictly and detects customs office mismatch (e.g. 51 vs 16 Manzanillo)', () => {
    expect(maskSatPedimentoInput('265119316000085')).toBe('26  51  1931  6000085');
    for (const bad of ['265119316000085999','26x5119316000085','265 1 1931 6000085']) {
      expect(normalizeCustomsNumber(maskSatPedimentoInput(bad))).toBeNull();
    }
    const decoded = decodeCustomsPedimento('265119316000085');
    expect(decoded.officeCode).toBe('51');
    expect(decoded.officeLabel).toMatch(/Lázaro Cárdenas/i);
    expect(decoded.patent).toBe('1931');
    expect(detectCustomsOfficeMismatch('265119316000085', '16', 'MANZANILLO')).toMatch(/aduana 51/i);
    expect(detectCustomsOfficeMismatch('265119316000085', '51', 'Lázaro Cárdenas')).toBeNull();
  });

  test('synthetic preview data contains zero hardcoded Greenland SKUs or RFCs and detects missing RPC', () => {
    const synth = createSyntheticCustomsPreviewData();
    const raw = JSON.stringify(synth);
    expect(synth.synthetic).toBe(true);
    expect(raw).not.toContain('GPR230911971');
    expect(raw).not.toContain('GL01');
    expect(raw).not.toContain('GL26');
    expect(isCustomsRpcMissingError({ message: 'Could not find the function public.customs_read' })).toBe(true);
  });

  test('Phase 2 reconciliation summary distinguishes unknown qty (null) from exhausted (0) and separates block/pair/number counts', () => {
    expect(formatDocumentaryQty(null)).toBe('Desconocido');
    expect(formatDocumentaryQty(undefined)).toBe('Desconocido');
    expect(formatDocumentaryQty(0)).toBe('0 (Agotado)');
    expect(formatDocumentaryQty(1200)).toBe('1,200');

    const synth = createSyntheticReconcilePreviewData();
    const raw = JSON.stringify(synth);
    expect(raw).not.toContain('GPR230911971');
    expect(raw).not.toContain('GL01');
    expect(raw).not.toContain('GL26');

    const summary = summarizeReconciliationDiagnostic(synth);
    expect(summary.byBlock.officeIssueBlocks).toBe(2);
    expect(summary.byPair.officeIssuePairs).toBe(1);
    expect(summary.byNumber.numbersWithOfficeIssue).toBe(1);
    expect(summary.byPair.unknownQtyPools).toBe(1);
    expect(summary.byPair.exhaustedQtyPools).toBe(1);
    expect(summary.byPair.positiveQtyPools).toBe(3);
    expect(summary.byPair.sharedFamilyPools).toBe(1);
    expect(summary.splitPendingCount).toBe(1);
    expect(summary.historicalPendingCount).toBe(1);

    // Known quantities exclude qty=null and keep ERP vs Receipt separate
    const pza = summary.byUnitKnownOnly.find((u) => u.unit === 'PZA');
    expect(pza.erpKnownQty).toBe(850 + 290);
    expect(pza.receiptKnownQty).toBe(1500);
    expect(pza.unknownPools).toBe(1);
  });
});

test('familias no resuelven por sí solas un saldo sin recepción cotejada',()=>{
  for(const reason of ['erp_only','receipts_pending']){
    const [p]=applyFamilyEquivalences([{code:'F',reasons:[reason],skus:[]}],[{code:'F',skus:['X']}]);
    expect(p).toMatchObject({state:'blocked',skus:[]});
  }
});

test('validateCustomsDiagnosticFile enforces binary .xls, non-empty, and 4 MiB limit; summary detects erp_only_preview', () => {
  expect(validateCustomsDiagnosticFile(null).valid).toBe(false);
  expect(validateCustomsDiagnosticFile({ name: 'Pedimentos.xlsx', size: 1024 }).valid).toBe(false);
  expect(validateCustomsDiagnosticFile({ name: 'Pedimentos.csv', size: 1024 }).valid).toBe(false);
  expect(validateCustomsDiagnosticFile({ name: 'Pedimentos.xls', size: 0 }).valid).toBe(false);
  expect(validateCustomsDiagnosticFile({ name: 'Pedimentos.xls', size: CUSTOMS_DIAGNOSTIC_MAX_BYTES + 1 }).valid).toBe(false);
  expect(validateCustomsDiagnosticFile({ name: 'Pedimentos.XLS', size: 1024 }).valid).toBe(true);

  const previewSummary = summarizeReconciliationDiagnostic({
    stage: 'erp_only_preview',
    blockCount: 1194,
    sha256: 'c'.repeat(64),
    officeIssues: [
      { number: '265100000000001', code: 'A', warehouse: 'ALM-1', expected: '51', reported: '16', reason: 'office_mismatch' },
    ],
    pools: [
      {
        number: '265100000000001',
        code: 'A',
        unit: 'PZA',
        qty: 290,
        state: 'blocked',
        source: 'erp',
        skus: [],
        proposal: { skus: ['A'], evidence: 'rev-1' },
        reasons: ['office_mismatch', 'receipts_pending'],
      },
    ],
    pending: [],
  });
  expect(previewSummary.stage).toBe('erp_only_preview');
  expect(previewSummary.isErpOnlyPreview).toBe(true);
  expect(previewSummary.byBlock.totalBlocks).toBe(1194);
  expect(previewSummary.byBlock.officeIssueBlocks).toBe(1);
  expect(previewSummary.byPair.receiptsPendingPairs).toBe(1);
  expect(previewSummary.byPair.proposalPools).toBe(1);
});

test('validateCustomsCutoffDay validates calendar dates and summary tracks receipt_exact_preview and Delivery 03 reasons', () => {
  expect(validateCustomsCutoffDay('').valid).toBe(false);
  expect(validateCustomsCutoffDay('2026-02-31').valid).toBe(false);
  expect(validateCustomsCutoffDay('31-12-2026').valid).toBe(false);
  expect(validateCustomsCutoffDay('2026-12-31')).toEqual({ valid: true, day: '2026-12-31', error: null });

  for (const code of [
    'no_exact_match',
    'unit_unverified',
    'already_claimed',
    'date_required',
    'sku_required',
    'number_or_split_required',
    'quantity_required',
  ]) {
    expect(translateReconcileReason(code)).not.toBe(code);
  }

  const exactSummary = summarizeReconciliationDiagnostic({
    stage: 'receipt_exact_preview',
    day: '2026-12-31',
    snapshot: 'abcd1234abcd1234abcd1234abcd1234',
    lineCount: 1001,
    blockCount: 500,
    sha256: 'f'.repeat(64),
    officeIssues: [],
    pools: [
      {
        number: '261600000000001',
        code: 'SKU-1',
        unit: 'PZA',
        qty: 10,
        state: 'blocked',
        source: 'erp',
        skus: ['SKU-1'],
        reasons: ['unit_unverified'],
      },
      {
        number: '261600000000002',
        code: 'SKU-2',
        unit: 'PZA',
        qty: 5,
        state: 'blocked',
        source: 'erp',
        skus: [],
        reasons: ['no_exact_match'],
      },
    ],
    pending: [
      { id: 'l-1', reception_id: 'r-1', operation_number: 'Op99', pedimento_number: 'A / B', qty: 10, reason: 'number_or_split_required' },
      { id: 'l-2', reception_id: 'r-2', operation_number: 'Op98', pedimento_number: '261600000000001', qty: 5, reason: 'already_claimed' },
    ],
  });

  expect(exactSummary.isReceiptExactPreview).toBe(true);
  expect(exactSummary.isErpOnlyPreview).toBe(false);
  expect(exactSummary.day).toBe('2026-12-31');
  expect(exactSummary.lineCount).toBe(1001);
  expect(exactSummary.pendingCount).toBe(2);
  expect(exactSummary.numberOrSplitPendingCount).toBe(1);
  expect(exactSummary.alreadyClaimedPendingCount).toBe(1);
});
