import {
  validateRfc,
  validateCfdiClient,
  validateCfdiSeries,
  autoDistributePedimentosFifo,
  resolveSinglePedimentoAutoAssign,
  validatePedimentoAllocations,
  calculateCfdiTotals,
  buildFacturapiDraftPayload,
  summarizeCfdiHistory,
  createSyntheticCfdiPreviewData,
  computeRemainingPoolsForLine,
  summarizeRemisionesQueue,
  validateRemisionesConsolidation,
  buildDraftLinesFromRemisiones,
  createSyntheticBillingCenterData,
  computeBillingLinePending,
  formatBillingPendingQty,
  calculateCfdiLine,
  buildBillingOrdersFilters,
  validateGlobalBillingInfo,
  normalizeServerBillingOrigin,
  isBillingRpcMissingError,
  isBillingCatalogRpcMissingError,
  buildBillingCatalogFilters,
  buildBillingProductSaveRow,
  buildBillingClientSaveRow,
  buildBillingSeriesSaveRow,
  chunkCatalogBatch,
  parseContpaqProductsTxt,
  parseEquivalenceRulesText,
  matchContpaqImportToProducts,
  isBillingCustomsRpcMissingError,
  normalizeServerCustomsPool,
  buildBillingCustomsPayloadForLine,
  attachCustomsToBillingPrepareSources,
  validateTestIssueEligibility,
  buildTestIssueBody,
  deriveGlobalPeriodFromTickets,
  detectOrderPaymentBillingAlerts,
  classifyPosTicketsForGlobal,
  computeGlobalSelectionSummary,
  buildGlobalInvoicePreviewBreakdown,
} from './accounting-cfdi.mjs';

describe('accounting-cfdi pure logic', () => {
  test('validates RFC, client fiscal data, and configurable series/folios', () => {
    expect(validateRfc('AAA010101AAA').valid).toBe(true);
    expect(validateRfc('XAXX010101000').valid).toBe(true);
    expect(validateRfc('BAD-RFC').valid).toBe(false);

    const goodClient = validateCfdiClient({
      tax_id: 'aaa010101aaa',
      legal_name: 'empresa ejemplo',
      tax_system: '601',
      zip: '25000',
      default_use: 'G01',
      email: 'fiscal@ejemplo.test',
    });
    expect(goodClient.valid).toBe(true);
    expect(goodClient.cleaned.legal_name).toBe('EMPRESA EJEMPLO');

    expect(validateCfdiClient({ tax_id: 'AAA010101AAA', legal_name: 'X', tax_system: '601', zip: '250' }).valid).toBe(false);

    const goodSeries = validateCfdiSeries({
      series: 'fa',
      type: 'I',
      next_folio: 100,
      expedition_zip: '25000',
    });
    expect(goodSeries.valid).toBe(true);
    expect(goodSeries.cleaned.series).toBe('FA');
    expect(validateCfdiSeries({ series: 'FA', type: 'I', next_folio: 0, expedition_zip: '25000' }).valid).toBe(false);
  });

  test('autoDistributePedimentosFifo assigns oldest pedimentos first (e.g. 13 + 87 = 100) and resolves single-pedimento auto-assignment', () => {
    const pools = [
      { id: 4, number: '261600000000014', date: '2026-06-19', available: 1227 },
      { id: 1, number: '261600000000011', date: '2026-05-18', available: 13 },
      { id: 2, number: '265100000000012', date: '2026-06-16', available: 365 },
    ];
    const fifo = autoDistributePedimentosFifo(pools, 100);
    expect(fifo.assignedTotal).toBe(100);
    expect(fifo.pendingQty).toBe(0);
    expect(fifo.allocationsById).toEqual({ '1': 13, '2': 87 });

    // Single eligible pedimento covering 100% auto-assigns without modal
    const single = resolveSinglePedimentoAutoAssign([{ id: 5, number: '261600000000050', date: '2026-07-10', available: 500 }], 25);
    expect(single.autoAssigned).toBe(true);
    expect(single.allocations[0]).toMatchObject({ pool_id: 5, qty: 25 });

    // Multiple pedimentos do not auto-assign silently as single
    expect(resolveSinglePedimentoAutoAssign(pools, 10).autoAssigned).toBe(false);
  });

  test('validatePedimentoAllocations blocks over-availability, unbalanced totals, and preserves inherited remisión allocations without double deduction', () => {
    const pools = [
      { id: 1, number: '261600000000011', date: '2026-05-18', available: 13 },
      { id: 2, number: '265100000000012', date: '2026-06-16', available: 365 },
    ];

    const exceeds = validatePedimentoAllocations(pools, { '1': 20, '2': 80 }, 100);
    expect(exceeds.valid).toBe(false);
    expect(exceeds.errors[0]).toMatch(/excede la disponibilidad/i);

    const short = validatePedimentoAllocations(pools, { '1': 13, '2': 50 }, 100);
    expect(short.valid).toBe(false);
    expect(short.pendingQty).toBe(37);

    const manualOk = validatePedimentoAllocations(pools, { '1': 10, '2': 90 }, 100);
    expect(manualOk.valid).toBe(true);
    expect(manualOk.allocations).toHaveLength(2);

    // Inherited from remisión
    const inherited = validatePedimentoAllocations([], {}, 20, {
      inheritedAllocations: [
        { pool_id: 1, number: '261600000000011', date: '2026-05-18', qty: 13 },
        { pool_id: 2, number: '265100000000012', date: '2026-06-16', qty: 7 },
      ],
    });
    expect(inherited.valid).toBe(true);
    expect(inherited.inherited).toBe(true);
    expect(inherited.allocations.every((a) => a.inherited_from_remision)).toBe(true);
  });

  test('calculates CFDI 4.0 taxes cleanly, enforces PPD=99, builds Facturapi payload, and excludes canceled invoices from active totals', () => {
    const totals = calculateCfdiTotals([
      { quantity: 10, unit_price: 100, discount: 50, tax_object: '02', iva_rate: 0.16 },
    ]);
    expect(totals.subtotal).toBe(1000);
    expect(totals.discount).toBe(50);
    expect(totals.tax_base).toBe(950);
    expect(totals.iva_transferred).toBe(152);
    expect(totals.total).toBe(1102);

    const synth = createSyntheticCfdiPreviewData();
    const raw = JSON.stringify(synth);
    expect(raw).not.toContain('GPR230911971');
    expect(raw).not.toContain('GL01');
    expect(raw).not.toContain('GL26');

    const badPpd = buildFacturapiDraftPayload({
      client: synth.clients[1],
      series: synth.series[0],
      payment_method: 'PPD',
      payment_form: '03',
      lines: [
        {
          sku: 'SRV-FLETE-01',
          description: 'Servicio',
          product_key: '78101800',
          unit_key: 'E48',
          quantity: 1,
          unit_price: 1000,
          requires_pedimento: false,
        },
      ],
    });
    expect(badPpd.valid).toBe(false);
    expect(badPpd.errors.some((e) => e.includes('99'))).toBe(true);

    const hist = summarizeCfdiHistory(synth.history);
    expect(hist.totalCount).toBe(2);
    expect(hist.validCount).toBe(1);
    expect(hist.canceledCount).toBe(1);
    expect(hist.activeByCurrency).toEqual([
      { currency: 'MXN', count: 1, subtotal: 70690, iva: 11310.4, total: 82000.4 },
    ]);
  });

  test('computes cumulative remaining pool availability across lines and converts partial / consolidated remisiones without double-allocating pools', () => {
    const synth = createSyntheticCfdiPreviewData();
    const center = createSyntheticBillingCenterData();
    const raw = JSON.stringify(center);
    expect(raw).not.toContain('GPR230911971');
    expect(raw).not.toContain('GL01');
    expect(raw).not.toContain('GL26');

    // Remaining pools for line B subtract units already allocated on line A
    const remaining = computeRemainingPoolsForLine(
      synth.availablePoolsBySku,
      'SKU-MULTI-01',
      [{ id: 'l-a', requires_pedimento: true, allocationsById: { '1': 13, '2': 87 } }],
      'l-b'
    );
    expect(remaining.find((p) => p.id === 1).available).toBe(0);
    expect(remaining.find((p) => p.id === 2).available).toBe(365 - 87);

    // Remisiones queue KPIs strictly exclude unreconciled historical order from confirmed pending totals
    const kpi = summarizeRemisionesQueue(center.remisiones);
    expect(kpi.pendingCount).toBe(3);
    expect(kpi.partialCount).toBe(1);
    expect(kpi.invoicedCount).toBe(1);
    expect(kpi.unreconciledCount).toBe(1);
    expect(kpi.pendingAmount).toBe(82000.4 + 246001.2 + 26100.0 + 10440.0);

    // Unreconciled & negative-inconsistent checks
    expect(computeBillingLinePending({ eligible_qty: null, invoiced_qty: 0, reserved_qty: 0 }).unknown).toBe(true);
    expect(formatBillingPendingQty(null)).toBe('Sin cotejar');
    expect(computeBillingLinePending({ eligible_qty: 10, invoiced_qty: 8, reserved_qty: 5 }).inconsistent).toBe(true);
    expect(validateRemisionesConsolidation([center.remisiones[5]]).valid).toBe(false);

    // Consolidation rejects mixing different/unassigned fiscal receptors without explicit confirmation, and rejects channel mismatch
    expect(validateRemisionesConsolidation([center.remisiones[0], center.remisiones[2]]).valid).toBe(false);
    expect(
      validateRemisionesConsolidation([center.remisiones[0], center.remisiones[2]], { targetReceiverId: 'cli-demo-2' }).valid
    ).toBe(true);
    expect(
      validateRemisionesConsolidation([center.remisiones[0], { ...center.remisiones[1], channel: 'pos' }]).valid
    ).toBe(false);

    // Reject fractions and excess quantities WITHOUT silent truncation or clamping
    const chosen = [center.remisiones[0], center.remisiones[1]];
    expect(validateRemisionesConsolidation(chosen).valid).toBe(true);
    const excess = buildDraftLinesFromRemisiones(chosen, { 'ord-demo-102::ol-102-1': 999 }, synth.availablePoolsBySku);
    expect(excess.valid).toBe(false);
    expect(excess.errors[0]).toMatch(/excede el saldo pendiente/i);

    const fractional = buildDraftLinesFromRemisiones(chosen, { 'ord-demo-102::ol-102-1': 10.5 }, synth.availablePoolsBySku);
    expect(fractional.valid).toBe(false);
    expect(fractional.errors[0]).toMatch(/fracción/i);

    // Never invents missing SAT keys or tax rates
    const missingMeta = buildDraftLinesFromRemisiones(
      [
        {
          order_id: 'o-x',
          order_folio: 'ORD-X',
          version: 1,
          items: [{ line_id: 'l-x', sku: 'S', description: 'D', eligible_qty: 5, invoiced_qty: 0, reserved_qty: 0, unit_price: 10 }],
        },
      ],
      {},
      {}
    );
    expect(missingMeta.valid).toBe(true);
    expect(missingMeta.lines[0].product_key).toBe('');
    expect(missingMeta.lines[0].tax_object).toBe('');
    expect(missingMeta.lines[0].pedimento_origin_missing).toBe(true);
    expect(buildFacturapiDraftPayload({ client: synth.clients[1], series: synth.series[0], lines: missingMeta.lines }).valid).toBe(false);

    // Valid partial + consolidated conversion builds explicit p_sources and respects cumulative pool availability
    const built = buildDraftLinesFromRemisiones(
      chosen,
      { 'ord-demo-102::ol-102-1': 100 },
      synth.availablePoolsBySku
    );
    expect(built.valid).toBe(true);
    expect(built.lines).toHaveLength(2);
    expect(built.sources).toEqual([
      { source_type: 'order', source_id: 'ord-demo-101', order_id: 'ord-demo-101', line_id: 'ol-101-1', version: 3, qty: 100 },
      { source_type: 'order', source_id: 'ord-demo-102', order_id: 'ord-demo-102', line_id: 'ol-102-1', version: 5, qty: 100 },
    ]);
    // Line 1 consumes pool 1 (13) + pool 2 (87); Line 2 starts cleanly on pool 2 (100) without touching exhausted pool 1!
    expect(built.lines[0].allocationsById).toEqual({ '1': 13, '2': 87 });
    expect(built.lines[1].allocationsById).toEqual({ '2': 100 });
  });

  test('Contract 02: calculates IVA-inclusive gross prices without adding IVA twice, builds clean billing_orders filters, validates global info, and normalizes server rows', () => {
    // 116.00 gross IVA-included => 100.00 base + 16.00 IVA = 116.00 total (NEVER 134.56!)
    const inc = calculateCfdiLine({ quantity: 2, unit_price: 58, tax_included: true, tax_object: '02', iva_rate: 0.16 });
    expect(inc.tax_base).toBe(100);
    expect(inc.iva_amount).toBe(16);
    expect(inc.total).toBe(116);

    expect(buildBillingOrdersFilters({ source_type: 'pos', from: '', to: '2026-12-31', billing_status: 'ALL', search: ' T1 ' })).toEqual({
      source_type: 'pos',
      to: '2026-12-31',
      search: 'T1',
    });

    expect(validateGlobalBillingInfo({ periodicity: '04', months: '12', year: '2026' })).toEqual({
      valid: true,
      info: { periodicity: '04', months: '12', year: 2026 },
      error: null,
    });
    expect(validateGlobalBillingInfo({ periodicity: '01', months: '12', year: '2026' }).valid).toBe(false);
    expect(isBillingRpcMissingError({ message: 'Could not find the function public.billing_orders' })).toBe(true);

    const row = normalizeServerBillingOrigin({
      source_type: 'order',
      source_id: '00000000-0000-4000-8000-000000000024',
      order_folio: 'ORD-REAL-1',
      day: '2026-12-05',
      commercial_name: 'DISTRIBUIDOR TEST',
      operational_status: 'shipped',
      payment_status: 'paid',
      billing_status: 'reserved',
      gross: 116,
      currency: 'MXN',
      version: 'abc123',
      pending_units: 1,
      pending_total: 29,
      items: [
        { line_id: 'l1', sku: 'SKU1', description: 'Prod', original_qty: 4, invoiced_qty: 0, reserved_qty: 3, pending_qty: 1, unit_price: 29, tax_included: true },
      ],
    });
    expect(row.synthetic).toBe(false);
    expect(row.billing_status).toBe('reserved');
    expect(row.items[0].tax_included).toBe(true);
    expect(row.items[0].pending_qty).toBe(1);
  });

  test('Entrega 03: catalog filters, product/client/series save builders, batch chunking, and CONTPAQi TXT matching', () => {
    expect(isBillingCatalogRpcMissingError({ message: 'Could not find the function public.billing_catalog' })).toBe(true);
    expect(
      buildBillingCatalogFilters('products', { id: '', search: '  SKU-1 ', pending: true })
    ).toEqual({ search: 'SKU-1', pending: true });
    expect(
      buildBillingCatalogFilters('clients', { profile_id: '00000000-0000-4000-8000-000000000099', pending: true })
    ).toEqual({ profile_id: '00000000-0000-4000-8000-000000000099' });

    const prodId = '00000000-0000-4000-8000-000000000010';
    // Switching tax_object away from '02' MUST explicitly emit iva_rate: null
    const prodNonTax = buildBillingProductSaveRow({
      id: prodId,
      sku: 'SKU-A',
      revision: 2,
      product_key: '56101519',
      unit_key: 'h87',
      tax_object: '01',
      iva_rate: '0.16',
      procedencia: 'imported',
    });
    expect(prodNonTax.valid).toBe(true);
    expect(prodNonTax.row).toEqual({
      id: prodId,
      sku: 'SKU-A',
      revision: 2,
      product_key: '56101519',
      unit_key: 'H87',
      tax_object: '01',
      iva_rate: null,
      procedencia: 'imported',
    });

    // keyOnly import emits ONLY { id, sku, revision, product_key }
    const keyOnly = buildBillingProductSaveRow(
      { id: prodId, sku: 'SKU-A', revision: 0, product_key: '30151800', unit_key: 'H87', iva_rate: '0' },
      { keyOnly: true }
    );
    expect(keyOnly.valid).toBe(true);
    expect(keyOnly.row).toEqual({ id: prodId, sku: 'SKU-A', revision: 0, product_key: '30151800' });

    // Client save sets empty email and profile_id to explicit null
    const cli = buildBillingClientSaveRow({
      default_use: 'G03',
      rfc: 'aaa010101aaa',
      legal_name: 'CLIENTE DEMO',
      tax_regime: '601',
      zip_code: '25000',
      email: '   ',
      profile_id: '',
    });
    expect(cli.valid).toBe(true);
    expect(cli.row.default_use).toBe('G03');
    expect(cli.row.email).toBeNull();
    expect(cli.row.profile_id).toBeNull();

    // Series update enforces immutable series/kind and non-decreasing next_folio
    const prevSeries = {
      id: '00000000-0000-4000-8000-000000000050',
      series: 'FA',
      kind: 'I',
      next_folio: 15,
      zip_code: '25000',
      active: true,
      revision: 1,
    };
    expect(buildBillingSeriesSaveRow({ ...prevSeries, next_folio: 14 }, prevSeries).valid).toBe(false);
    expect(buildBillingSeriesSaveRow({ ...prevSeries, series: 'FB' }, prevSeries).valid).toBe(false);
    expect(buildBillingSeriesSaveRow({ ...prevSeries, kind: 'E' }, prevSeries).valid).toBe(false);
    expect(buildBillingSeriesSaveRow({ ...prevSeries, next_folio: 16, active: false }, prevSeries).valid).toBe(true);

    // Batch chunking preserves every row > 500
    const many = Array.from({ length: 503 }, (_, i) => ({ id: String(i) }));
    const chunks = chunkCatalogBatch(many, 500);
    expect(chunks.map((c) => c.length)).toEqual([500, 3]);

    // CONTPAQi TXT parser + configurable equivalence matching + conflict detection
    const txt = [
      'Codigo\tNombre\tClave SAT\tImpuesto 1',
      'FAM-X\tFamilia Demo\t30151800\t0',
      'SKU-EXACT\tProducto Exacto\t56101519\t0',
      'SKU-BAD\tSin clave\t123\t0',
      'ORPHAN-1\tNo existe\t30162000\t0',
    ].join('\n');
    const parsed = parseContpaqProductsTxt(txt);
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.skipped).toHaveLength(1);

    const eqMap = parseEquivalenceRulesText('FAM-X=SKU-VAR-1, SKU-VAR-2');
    const portalCatalog = [
      { id: '00000000-0000-4000-8000-000000000001', sku: 'SKU-EXACT', name: 'Exacto', revision: 0, product_key: null },
      { id: '00000000-0000-4000-8000-000000000002', sku: 'SKU-VAR-1', name: 'Var 1', revision: 1, product_key: null },
      { id: '00000000-0000-4000-8000-000000000003', sku: 'SKU-VAR-2', name: 'Var 2', revision: 0, product_key: '30151800' },
    ];
    const matched = matchContpaqImportToProducts(parsed.rows, portalCatalog, eqMap);
    expect(matched.conflicts).toHaveLength(0);
    expect(matched.proposals).toHaveLength(3);
    expect(matched.proposals.find((p) => p.sku === 'SKU-VAR-1')?.match_type).toBe('equivalence');
    expect(matched.proposals.find((p) => p.sku === 'SKU-VAR-2')?.unchanged).toBe(true);
    expect(matched.unmatched.map((u) => u.source_code)).toEqual(['ORPHAN-1']);
  });

  test('Entrega 04: billing_customs_options normalizer, customs payload rules, and shared-family cross-SKU balance', () => {
    expect(isBillingCustomsRpcMissingError({ message: 'Could not find the function public.billing_customs_options' })).toBe(true);

    const p15 = normalizeServerCustomsPool({
      id: '15',
      number: '261600000000001',
      unit: 'PZA',
      code: 'FAM-SHARED',
      shared: true,
      available: 13,
    });
    const p23 = normalizeServerCustomsPool({
      id: '23',
      number: '261600000000002',
      unit: 'PZA',
      code: 'FAM-SHARED',
      shared: true,
      available: 100,
    });
    expect(p15.id).toBe('15');
    expect(p15.date).toBeNull();
    expect(p15.sharedFamily).toBe(true);

    // Imported H87 valid split sorted deterministically by pool ID
    const okImp = buildBillingCustomsPayloadForLine({ '23': 87, '15': 13 }, 100, {
      procedencia: 'imported',
      unit_key: 'H87',
      pools: [p15, p23],
    });
    expect(okImp.valid).toBe(true);
    expect(okImp.customs).toEqual([
      { id: '15', qty: 13 },
      { id: '23', qty: 87 },
    ]);

    // National omits customs and rejects non-empty allocations
    expect(buildBillingCustomsPayloadForLine({}, 5, { procedencia: 'national' })).toEqual({
      valid: true,
      omitCustoms: true,
      customs: undefined,
      errors: [],
    });
    expect(buildBillingCustomsPayloadForLine({ '15': 5 }, 5, { procedencia: 'national' }).valid).toBe(false);

    // Mixed procedencia and non-H87 unit are blocked
    expect(buildBillingCustomsPayloadForLine({ '15': 5 }, 5, { procedencia: 'mixed', unit_key: 'H87' }).valid).toBe(false);
    expect(buildBillingCustomsPayloadForLine({ '15': 5 }, 5, { procedencia: 'imported', unit_key: 'KGM' }).valid).toBe(false);

    // Cross-SKU shared family pool check: SKU-RED uses 10 of pool #15 (avail 13), SKU-BLUE sees only 3 remaining
    const poolsBySku = { 'SKU-RED': [p15, p23], 'SKU-BLUE': [p15, p23] };
    const crossLines = [
      { id: 'l1', source_id: 's1', line_id: '1', sku: 'SKU-RED', procedencia: 'imported', unit_key: 'H87', requires_pedimento: true, allocationsById: { '15': 10 } },
      { id: 'l2', source_id: 's1', line_id: '2', sku: 'SKU-BLUE', procedencia: 'imported', unit_key: 'H87', requires_pedimento: true, allocationsById: { '15': 5 } },
    ];
    const remForBlue = computeRemainingPoolsForLine(poolsBySku, 'SKU-BLUE', crossLines, 'l2');
    expect(remForBlue.find((p) => p.id === '15')?.available).toBe(3);

    // attachCustomsToBillingPrepareSources catches cumulative over-allocation across shared family SKUs (10 + 5 > 13)
    const attachedOver = attachCustomsToBillingPrepareSources(
      [
        { source_type: 'order', source_id: 's1', version: 'v1', line_id: '1', qty: 10 },
        { source_type: 'order', source_id: 's1', version: 'v1', line_id: '2', qty: 5 },
      ],
      crossLines,
      { '15': p15, '23': p23 }
    );
    expect(attachedOver.valid).toBe(false);
    expect(attachedOver.errors[0]).toMatch(/excedido entre partidas/i);
  });

  test('Entrega 05: validates strict TEST issuance scope and builds minimal server-authoritative payload', () => {
    const reqId = '00000000-0000-4000-8000-0000000000aa';
    const validInput = {
      requestId: reqId,
      channel: 'individual',
      client: { rfc: 'AAA010101AAA' },
      series: { kind: 'I', active: true },
      currency: 'MXN',
      payment_method: 'PUE',
      payment_form: '03',
      use: 'G01',
      lines: [{ sku: 'SKU-1', tax_object: '02', iva_rate: '0.16', discount: 0, ret_iva_rate: 0, ret_isr_rate: 0 }],
    };
    expect(validateTestIssueEligibility(validInput).valid).toBe(true);

    // Rejects Público en General, global channel, PPD without 99, IVA 0.08, and discounts
    expect(validateTestIssueEligibility({ ...validInput, client: { rfc: 'XAXX010101000' } }).valid).toBe(false);
    expect(validateTestIssueEligibility({ ...validInput, channel: 'global' }).valid).toBe(false);
    expect(validateTestIssueEligibility({ ...validInput, payment_method: 'PPD', payment_form: '03' }).valid).toBe(false);
    expect(validateTestIssueEligibility({ ...validInput, payment_method: 'PPD', payment_form: '99' }).valid).toBe(true);
    expect(
      validateTestIssueEligibility({
        ...validInput,
        lines: [{ sku: 'SKU-1', tax_object: '02', iva_rate: '0.08', discount: 0 }],
      }).valid
    ).toBe(false);

    // Body contains strictly the 6 allowed fields (never folio, totals, pedimentos, or receptor)
    expect(
      buildTestIssueBody({ requestId: reqId, payment_method: 'pue', payment_form: '03', use: 'g01' })
    ).toEqual({
      action: 'issue',
      request_id: reqId,
      confirm_test: true,
      payment_method: 'PUE',
      payment_form: '03',
      use: 'G01',
    });
  });

  test('Entrega 06 UX: computes tax-exclusive unit_price_net, strips trailing description commas, derives dynamic Global period, and flags distributor request advisories', () => {
    // 100 units at $116 IVA-inclusive => net unit price = $100.00, tax_base = $10,000.00
    const calc = calculateCfdiLine({
      quantity: 100,
      unit_price: 116,
      tax_included: true,
      tax_object: '02',
      iva_rate: 0.16,
    });
    expect(calc.unit_price_net).toBe(100);
    expect(calc.tax_base).toBe(10000);
    expect(calc.iva_amount).toBe(1600);
    expect(calc.total).toBe(11600);

    // Trailing comma stripped cleanly from product description in draft payload
    const seed = createSyntheticCfdiPreviewData();
    const draft = buildFacturapiDraftPayload({
      client: seed.clients[1],
      series: seed.series[0],
      lines: [
        {
          ...seed.products[2],
          description: 'Servicio nacional ejemplo, ',
          quantity: 1,
          unit_price: 116,
          tax_included: true,
          sourceRemisionFolio: 'ORD-REF-1',
        },
      ],
      availablePoolsBySku: seed.availablePoolsBySku,
    });
    expect(draft.payload.items[0].product.description).toBe('Servicio nacional ejemplo');
    expect(draft.payload.items[0].product.price_net).toBe(100);
    expect(draft.payload.items[0].source_remision_folio).toBe('ORD-REF-1');

    // Dynamic Global period derives 2027-01 from Jan 2027 tickets and flags cross-month selection
    const janTicket = { id: 't1', day: '2027-01-01', billing_status: 'pending' };
    const decTicket = { id: 't2', day: '2026-12-30', billing_status: 'pending' };
    expect(deriveGlobalPeriodFromTickets([], [janTicket])).toEqual({
      year: '2027',
      month: '01',
      mixedMonths: false,
      periods: ['2027-01'],
    });
    expect(deriveGlobalPeriodFromTickets([janTicket, decTicket], [janTicket, decTicket]).mixedMonths).toBe(true);

    // Distributor invoice request advisories remain non-blocking and flag month-end review / clarification
    const noReqAlerts = detectOrderPaymentBillingAlerts(
      { payment_status: 'paid', billing_status: 'pending' },
      { status: 'no_individual_request' }
    );
    expect(noReqAlerts[0]).toMatch(/cierre mensual/i);

    const clarifAlerts = detectOrderPaymentBillingAlerts(
      { payment_status: 'paid', billing_status: 'pending' },
      { status: 'clarification_pending', reason: 'Depósito de tercero', owner: 'Contabilidad' }
    );
    expect(clarifAlerts[0]).toMatch(/Depósito de tercero/);
    expect(clarifAlerts[0]).toMatch(/Contabilidad/);
  });

  test('Entrega 07 UI helpers: classifies POS tickets for Global period (01/03/04/28, payment_review on null), computes full-period bulk selection across pages, and builds payment-form breakdown', () => {
    const tickets = [
      { id: 't-1', folio: 'POS-001', day: '2027-01-01', billing_status: 'invoiced', pos_form: '01', total: 116 },
      { id: 't-2', folio: 'POS-002', day: '2027-01-01', billing_status: 'pending', pos_form: '01', total: 232, pending_total: 232, pending_units: 2 },
      { id: 't-3', folio: 'POS-003', day: '2027-01-02', billing_status: 'pending', pos_form: '03', total: 116, pending_total: 116, pending_units: 1 },
      { id: 't-3c', folio: 'POS-003C', day: '2027-01-02', billing_status: 'pending', pos_form: '04', total: 116, pending_total: 116, pending_units: 1 },
      { id: 't-3d', folio: 'POS-003D', day: '2027-01-02', billing_status: 'pending', pos_form: '28', total: 116, pending_total: 116, pending_units: 1 },
      { id: 't-4', folio: 'POS-004', day: '2026-12-30', billing_status: 'pending', pos_form: '01', total: 116, pending_total: 116, pending_units: 1 },
      { id: 't-5', folio: 'POS-005', day: '2027-01-02', billing_status: 'reserved', pos_form: '01', total: 116 },
      { id: 't-6', folio: 'POS-006', day: '2027-01-02', billing_status: 'pending', pos_form: '', total: 116, pending_total: 116, pending_units: 1 },
      { id: 't-7', folio: 'POS-007', day: '2027-01-02', billing_status: 'pending', pos_form: null, total: 116, pending_total: 116, pending_units: 1 },
    ];

    const classified = classifyPosTicketsForGlobal(tickets, { year: '2027', month: '01' });
    expect(classified.eligibleCount).toBe(4);
    expect(classified.excludedCount).toBe(5);
    expect(classified.eligible.map((e) => e.ticketId)).toEqual(['t-2', 't-3', 't-3c', 't-3d']);
    expect(classified.exclusionCountsByReason).toEqual({
      invoiced: 1,
      outside_period: 1,
      reserved: 1,
      unknown_payment: 1,
      payment_review: 1,
    });

    // Full-period bulk selection spans 120 server-eligible tickets with 2 manual exclusions
    const sel = computeGlobalSelectionSummary(
      { scope: 'all_period', includedIds: new Set(), excludedIds: new Set(['t-3', 't-other-page']) },
      classified.rows,
      { eligible_count: 120 }
    );
    expect(sel.selectedCount).toBe(118);
    expect(sel.periodEligibleCount).toBe(120);
    expect(sel.pageSelectedCount).toBe(3);
    expect(sel.spansUnloadedPages).toBe(true);
    expect(sel.isTicketSelected('t-2', true)).toBe(true);
    expect(sel.isTicketSelected('t-3', true)).toBe(false);
    expect(sel.isTicketSelected('t-1', false)).toBe(false);
    expect(sel.isTicketSelected('t-7', false)).toBe(false);

    // Breakdown groups by payment form (01, 03, 04, 28) and separates subtotal / IVA / total
    const breakdown = buildGlobalInvoicePreviewBreakdown([tickets[1], tickets[2], tickets[3], tickets[4]], {
      year: '2027',
      month: '01',
      scope: 'manual',
    });
    expect(breakdown.previewOnly).toBe(true);
    expect(breakdown.period).toBe('2027-01');
    expect(breakdown.byPaymentForm).toHaveLength(4);
    expect(breakdown.byPaymentForm.map((p) => p.form)).toEqual(['01', '03', '04', '28']);
    expect(breakdown.byPaymentForm[0]).toMatchObject({ form: '01', ticketCount: 1, subtotal: 200, iva: 32, total: 232 });
    expect(breakdown.totals).toEqual({ ticketCount: 4, subtotal: 500, iva: 80, total: 580 });
  });
});

test('POS assigns the Monterrey month even if the listing supplies a UTC date', () => {
  expect(deriveGlobalPeriodFromTickets([{date:'2027-02-01',created_at:'2027-02-01T03:00:00Z'}])).toMatchObject({year:'2027',month:'01'});
});
