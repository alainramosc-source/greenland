import {
  computeFreightLegPayable,
  sumFreightLegsSinIva,
  sumFreightLegsPayable,
  embedFreightLegsInNotes,
  parseFreightLegsFromNotes,
  stripFreightLegsTag,
  createDefaultFreightLegs,
  buildFreightLegServiceOrderPayload,
  reconcileFreightLegsWithServiceOrders,
} from './freight-legs.mjs';

describe('Multi-Leg National Freight Engine (freight-legs.mjs)', () => {
  test('computes per-leg GLO payable amounts and exact SIN IVA / payable sums across Full + Sencillo legs', () => {
    const legs = [
      { id: 'leg_1', label: 'Full (-00)', containers: 'PCIU9184336 / BSIU8139387', customsRef: 'LZ26-1675-00', amountSinIva: '79000', taxMode: 'with_iva' },
      { id: 'leg_2', label: 'Sencillo (-01)', containers: 'PIDU4091629', customsRef: 'LZ26-1675-01', amountSinIva: '54000', taxMode: 'with_iva' },
    ];

    expect(computeFreightLegPayable(79000, 'with_iva')).toBe(91640);
    expect(computeFreightLegPayable(54000, 'with_iva')).toBe(62640);
    expect(computeFreightLegPayable(50000, 'net_with_ret')).toBe(56000);
    expect(computeFreightLegPayable(50000, 'sin_iva')).toBe(50000);

    expect(sumFreightLegsSinIva(legs)).toBe(133000);
    expect(sumFreightLegsPayable(legs)).toBe(154280);
  });

  test('auto-splits 3 containers (Op53 case) into Full (-00) + Sencillo (-01) with refs and containers', () => {
    const legs = createDefaultFreightLegs({
      currentFreightNational: '79000',
      currentTaxMode: 'with_iva',
      containerLabel: 'PCIU9184336 / BSIU8139387 / PIDU4091629',
      customsBrokerRef: 'LZ26-1675-00 / LZ26-1675-01',
    });

    expect(legs).toHaveLength(2);
    expect(legs[0]).toMatchObject({
      label: 'Full (-00)',
      containers: 'PCIU9184336 / BSIU8139387',
      customsRef: 'LZ26-1675-00',
      amountSinIva: '79000',
      taxMode: 'with_iva',
    });
    expect(legs[1]).toMatchObject({
      label: 'Sencillo (-01)',
      containers: 'PIDU4091629',
      customsRef: 'LZ26-1675-01',
      amountSinIva: '',
      taxMode: 'with_iva',
    });
  });

  test('auto-splits 4 containers into Full 1 (-00) + Full 2 (-01)', () => {
    const legs = createDefaultFreightLegs({
      containerLabel: 'C1 / C2 / C3 / C4',
      customsBrokerRef: 'LZ26-1700-00 / LZ26-1700-01',
    });

    expect(legs).toHaveLength(2);
    expect(legs[0].label).toBe('Full 1 (-00)');
    expect(legs[0].containers).toBe('C1 / C2');
    expect(legs[1].label).toBe('Full 2 (-01)');
    expect(legs[1].containers).toBe('C3 / C4');
  });

  test('embeds, parses, and cleanly strips <!--FREIGHT_LEGS:...--> without corrupting user notes or other tags', () => {
    const legs = [
      { id: 'leg_1', label: 'Full (-00)', containers: 'PCIU9184336 / BSIU8139387', customsRef: 'LZ26-1675-00', amountSinIva: '79000', taxMode: 'with_iva' },
      { id: 'leg_2', label: 'Sencillo (-01)', containers: 'PIDU4091629', customsRef: 'LZ26-1675-01', amountSinIva: '54000', taxMode: 'net_with_ret' },
    ];
    const originalNotes = '[FT_SHIPMENT:sh_123]\nDescarga sin novedad en Tlalnepantla';
    const embedded = embedFreightLegsInNotes(originalNotes, legs);

    expect(embedded).toContain('<!--FREIGHT_LEGS:');
    expect(embedded).toContain('[FT_SHIPMENT:sh_123]');
    expect(embedded).toContain('Descarga sin novedad en Tlalnepantla');

    const parsed = parseFreightLegsFromNotes(embedded);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].amountSinIva).toBe('79000');
    expect(parsed[1].taxMode).toBe('net_with_ret');

    const stripped = stripFreightLegsTag(embedded);
    expect(stripped).not.toContain('FREIGHT_LEGS');
    expect(stripped).toContain('Descarga sin novedad en Tlalnepantla');
  });

  test('builds per-leg GLO service_orders payload with distinct description, reference_info, and agreed_amount', () => {
    const leg1 = {
      id: 'leg_1',
      label: 'Full (-00)',
      containers: 'PCIU9184336 / BSIU8139387',
      customsRef: 'LZ26-1675-00',
      amountSinIva: '79000',
      taxMode: 'with_iva',
    };
    const payload = buildFreightLegServiceOrderPayload(leg1, 0, 2, {
      receptionId: 'rec-53',
      operationNumber: 'Op53',
      containerLabel: 'PCIU9184336 / BSIU8139387 / PIDU4091629',
      pedimentoNumber: '26 51 3772 6057216 / 26 51 3772 6057217',
      customsBrokerRef: 'LZ26-1675-00 / LZ26-1675-01',
      poNumbers: ['PO-20260921-56'],
      destination: 'Bodega Tlalnepantla',
      receptionDate: '2026-12-26',
    });

    expect(payload).toEqual({
      reception_id: 'rec-53',
      description: 'Flete contenedor PCIU9184336 / BSIU8139387 — Op53 · Viaje 1/2 (Full (-00))',
      location: 'Bodega Tlalnepantla',
      reference_info:
        'Tramo: Viaje 1/2 (Full (-00)) | Contenedor: PCIU9184336 / BSIU8139387 | Pedimento: 26 51 3772 6057216 / 26 51 3772 6057217 | Ref. Aduanal: LZ26-1675-00 | Operación: Op53 | POs: PO-20260921-56 | Destino: Bodega Tlalnepantla',
      agreed_amount: 91640,
      scheduled_date: '2026-12-26',
    });
  });

  test('reconciles parsed legs with existing DB service_orders by id or order index', () => {
    const parsed = [
      { id: 'leg_1', label: 'Full (-00)', amountSinIva: '79000', taxMode: 'with_iva' },
      { id: 'leg_2', label: 'Sencillo (-01)', amountSinIva: '54000', taxMode: 'with_iva' },
    ];
    const dbOrders = [
      { id: 'so-uuid-1', description: 'Flete ... Viaje 1/2', agreed_amount: 91640 },
      { id: 'so-uuid-2', description: 'Flete ... Viaje 2/2', agreed_amount: 62640 },
    ];
    const merged = reconcileFreightLegsWithServiceOrders(parsed, dbOrders);
    expect(merged[0].serviceOrderId).toBe('so-uuid-1');
    expect(merged[1].serviceOrderId).toBe('so-uuid-2');

    // Fallback when notes tag is absent but 2 service_orders already exist
    const fallback = reconcileFreightLegsWithServiceOrders([], dbOrders);
    expect(fallback).toHaveLength(2);
    expect(fallback[0].serviceOrderId).toBe('so-uuid-1');
    expect(fallback[1].agreed_amount).toBeUndefined();
    expect(fallback[1].amountSinIva).toBe('62640');
  });
});
