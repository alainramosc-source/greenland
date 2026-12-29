import {
  resolveWarehouseIdFromCode,
  resolveDistributorForWarehouse,
  resolvePreReceptionDestination,
  detectMultiProBillingConflict,
} from './warehouse-resolver.mjs';

const WAREHOUSES = [
  { id: 'wh-vito', name: 'Bodega Vito Alessio' },
  { id: 'wh-ech', name: 'Bodega Echeverría' },
  { id: 'wh-tl', name: 'Tlalnepantla' },
  { id: 'wh-alt', name: 'Altamira' },
  { id: 'wh-mro', name: 'Morelia' },
  { id: 'wh-qro', name: 'Querétaro' },
];

const DISTRIBUTORS = [
  { id: 'pro-tl', full_name: 'Distribuidor TL', assigned_warehouse_id: 'wh-tl' },
  { id: 'pro-alt', full_name: 'Distribuidor ALT', assigned_warehouse_id: 'wh-alt' },
  { id: 'pro-mro', full_name: 'Distribuidor MRO', assigned_warehouse_id: 'wh-mro' },
  { id: 'pro-qro', full_name: 'Distribuidor QRO', assigned_warehouse_id: 'wh-qro' },
];

describe('warehouse-resolver', () => {
  test('maps standard PO destination codes and city names to the right warehouse', () => {
    expect(resolveWarehouseIdFromCode('TL', WAREHOUSES)).toBe('wh-tl');
    expect(resolveWarehouseIdFromCode('ALT', WAREHOUSES)).toBe('wh-alt');
    expect(resolveWarehouseIdFromCode('MRO', WAREHOUSES)).toBe('wh-mro');
    expect(resolveWarehouseIdFromCode('QRO', WAREHOUSES)).toBe('wh-qro');
    expect(resolveWarehouseIdFromCode('SLW', WAREHOUSES)).toBe('wh-vito');
    expect(resolveWarehouseIdFromCode('VITO', WAREHOUSES)).toBe('wh-vito');
    expect(resolveWarehouseIdFromCode('ECH', WAREHOUSES)).toBe('wh-ech');
    expect(resolveWarehouseIdFromCode('Querétaro, Qro.', WAREHOUSES)).toBe('wh-qro');
    expect(resolveWarehouseIdFromCode('Tlalnepantla', WAREHOUSES)).toBe('wh-tl');
  });

  test('resolves PRO distributor for PRO warehouses and null for Saltillo own-stock warehouses', () => {
    expect(resolveDistributorForWarehouse('wh-tl', DISTRIBUTORS)?.id).toBe('pro-tl');
    expect(resolveDistributorForWarehouse('wh-alt', DISTRIBUTORS)?.id).toBe('pro-alt');
    expect(resolveDistributorForWarehouse('wh-vito', DISTRIBUTORS)).toBeNull();
    expect(resolveDistributorForWarehouse('wh-ech', DISTRIBUTORS)).toBeNull();
  });

  test('PO destination_code always takes priority over stale Torre de Control destinationCity', () => {
    const res = resolvePreReceptionDestination({
      po: { destination_code: 'QRO' },
      shipments: [{ clearanceByScope: { ALL: { destinationCity: 'SALTILLO' } } }],
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.matched).toBe(true);
    expect(res.warehouseId).toBe('wh-qro');
    expect(res.distributorId).toBe('pro-qro');
  });

  test('falls back to shipment destinationCity only when PO destination_code is empty', () => {
    const res = resolvePreReceptionDestination({
      po: { destination_code: '' },
      shipments: [{ clearanceByScope: { ALL: { destinationCity: 'TLALNEPANTLA' } } }],
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.matched).toBe(true);
    expect(res.warehouseId).toBe('wh-tl');
    expect(res.distributorId).toBe('pro-tl');
  });

  test('uses PO destination_code when shipment destinationCity is blank', () => {
    const res = resolvePreReceptionDestination({
      po: { destination_code: 'TL' },
      shipments: [{ clearance: { destinationCity: '' } }],
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.matched).toBe(true);
    expect(res.warehouseId).toBe('wh-tl');
    expect(res.distributorId).toBe('pro-tl');
  });

  test('returns matched=false when neither shipment city nor PO code matches', () => {
    const res = resolvePreReceptionDestination({
      po: { destination_code: null },
      shipments: [],
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.matched).toBe(false);
    expect(res.warehouseId).toBe('wh-vito');
    expect(res.distributorId).toBeNull();
  });

  test('blocks multi-warehouse reception mixing 2 different PRO distributors (e.g. Queretaro + Morelia)', () => {
    const res = detectMultiProBillingConflict({
      items: [
        { warehouse_id: 'wh-qro', quantity: 765 },
        { warehouse_id: 'wh-mro', quantity: 383 },
        { warehouse_id: 'wh-mro', quantity: 540 },
      ],
      defaultWarehouseId: 'wh-qro',
      headerDistributorId: 'pro-qro',
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.hasConflict).toBe(true);
    expect(res.severity).toBe('block');
    expect(res.owners).toHaveLength(2);
  });

  test('blocks reception mixing a PRO warehouse with Saltillo own-stock warehouse', () => {
    const res = detectMultiProBillingConflict({
      items: [
        { warehouse_id: 'wh-qro', quantity: 500 },
        { warehouse_id: 'wh-vito', quantity: 500 },
      ],
      defaultWarehouseId: 'wh-qro',
      headerDistributorId: 'pro-qro',
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.hasConflict).toBe(true);
    expect(res.severity).toBe('block');
  });

  test('allows Saltillo multi-warehouse (Vito Alessio + Echeverria) with zero conflict', () => {
    const res = detectMultiProBillingConflict({
      items: [
        { warehouse_id: 'wh-vito', quantity: 500 },
        { warehouse_id: 'wh-ech', quantity: 500 },
      ],
      defaultWarehouseId: 'wh-vito',
      headerDistributorId: '',
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.hasConflict).toBe(false);
  });

  test('blocks when items belong to one PRO warehouse but header distributor does not match', () => {
    const res = detectMultiProBillingConflict({
      items: [{ warehouse_id: 'wh-mro', quantity: 923 }],
      defaultWarehouseId: 'wh-mro',
      headerDistributorId: 'pro-qro',
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.hasConflict).toBe(true);
    expect(res.severity).toBe('block');
  });

  test('blocks when items belong to a PRO warehouse but header distributor is empty (Own Stock)', () => {
    const res = detectMultiProBillingConflict({
      items: [{ warehouse_id: 'wh-mro', quantity: 500 }],
      defaultWarehouseId: 'wh-mro',
      headerDistributorId: '',
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.hasConflict).toBe(true);
    expect(res.severity).toBe('block');
  });

  test('blocks when items belong to Saltillo own-stock warehouse but a PRO distributor is selected in header', () => {
    const res = detectMultiProBillingConflict({
      items: [{ warehouse_id: 'wh-vito', quantity: 500 }],
      defaultWarehouseId: 'wh-vito',
      headerDistributorId: 'pro-qro',
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.hasConflict).toBe(true);
    expect(res.severity).toBe('block');
  });
});
