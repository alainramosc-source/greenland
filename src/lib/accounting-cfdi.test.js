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

    // Remisiones queue KPIs
    const kpi = summarizeRemisionesQueue(center.remisiones);
    expect(kpi.pendingCount).toBe(3);
    expect(kpi.partialCount).toBe(1);
    expect(kpi.invoicedCount).toBe(1);

    // Consolidate ORD-DEMO-101 (100 u.) + partial ORD-DEMO-102 (100 of 300 u.) on same SKU-MULTI-01
    const chosen = [center.remisiones[0], center.remisiones[1]];
    expect(validateRemisionesConsolidation(chosen).valid).toBe(true);
    const built = buildDraftLinesFromRemisiones(
      chosen,
      { 'ord-demo-102::ol-102-1': 100 },
      synth.availablePoolsBySku
    );
    expect(built).toHaveLength(2);
    // Line 1 consumes pool 1 (13) + pool 2 (87); Line 2 starts cleanly on pool 2 (100) without touching exhausted pool 1!
    expect(built[0].allocationsById).toEqual({ '1': 13, '2': 87 });
    expect(built[1].allocationsById).toEqual({ '2': 100 });
  });
});
