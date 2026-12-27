import {
  resolveWarehouseIdFromCode,
  resolveDistributorForWarehouse,
  resolvePreReceptionDestination,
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

  test('prefers Torre de Control clearanceByScope.ALL.destinationCity over PO destination_code', () => {
    const res = resolvePreReceptionDestination({
      po: { destination_code: 'SLW' },
      shipments: [{ clearanceByScope: { ALL: { destinationCity: 'TLALNEPANTLA' } } }],
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.matched).toBe(true);
    expect(res.warehouseId).toBe('wh-tl');
    expect(res.distributorId).toBe('pro-tl');
  });

  test('prefers shipment clearance.destinationCity over PO destination_code when specified', () => {
    const res = resolvePreReceptionDestination({
      po: { destination_code: 'SLW' },
      shipments: [{ clearance: { destinationCity: 'Altamira' } }],
      warehouses: WAREHOUSES,
      distributors: DISTRIBUTORS,
    });
    expect(res.matched).toBe(true);
    expect(res.warehouseId).toBe('wh-alt');
    expect(res.distributorId).toBe('pro-alt');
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
});
