// Single source of truth for resolving a PO / Foreign Trade shipment destination
// to its actual warehouse_id and assigned Distributor PRO (if any).

export const WAREHOUSE_CODE_KEYWORDS = {
  VITO: ['vito', 'saltillo'],
  SLW: ['vito', 'saltillo'],
  SALTILLO: ['vito', 'saltillo'],
  ECH: ['echeverr'],
  ECHEVERRIA: ['echeverr'],
  TL: ['tlaln'],
  TLALNEPANTLA: ['tlaln'],
  MRO: ['morelia'],
  MORELIA: ['morelia'],
  QRO: ['queretaro'],
  QUERETARO: ['queretaro'],
  ALT: ['altamira'],
  ALTAMIRA: ['altamira'],
};

const normalizePlain = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function resolveWarehouseIdFromCode(codeOrCity, warehousesList = []) {
  if (!codeOrCity || !Array.isArray(warehousesList) || warehousesList.length === 0) return null;
  const raw = String(codeOrCity).trim();
  if (!raw) return null;

  const upperKey = normalizePlain(raw).toUpperCase();
  const mappedKeywords = WAREHOUSE_CODE_KEYWORDS[upperKey];
  if (mappedKeywords) {
    const found = warehousesList.find((w) =>
      mappedKeywords.some((k) => normalizePlain(w.name).includes(k))
    );
    if (found?.id) return found.id;
  }

  // Direct substring match against normalized warehouse name (handles full names like "Bodega Tlalnepantla", "Morelia, Mich.")
  const plainInput = normalizePlain(raw);
  for (const [, keywords] of Object.entries(WAREHOUSE_CODE_KEYWORDS)) {
    if (keywords.some((k) => plainInput.includes(k))) {
      const found = warehousesList.find((w) =>
        keywords.some((k) => normalizePlain(w.name).includes(k))
      );
      if (found?.id) return found.id;
    }
  }

  const direct = warehousesList.find((w) => {
    const wName = normalizePlain(w.name).replace(/^bodega\s+/, '');
    return wName && (wName.includes(plainInput) || plainInput.includes(wName));
  });
  return direct?.id || null;
}

export function resolveDistributorForWarehouse(warehouseId, distributorsList = []) {
  if (!warehouseId || !Array.isArray(distributorsList) || distributorsList.length === 0) {
    return null;
  }
  return distributorsList.find((d) => d.assigned_warehouse_id === warehouseId) || null;
}

/**
 * Resolves the real destination warehouse & PRO distributor for a draft pre-reception.
 * Priority:
 *   1. Shipment-level clearance.destinationCity (when explicitly filled in Comercio Exterior)
 *   2. PO-level destination_code (SLW, TL, ALT, MRO, QRO, ECH, etc.)
 */
export function resolvePreReceptionDestination({
  po = null,
  shipments = [],
  warehouses = [],
  distributors = [],
} = {}) {
  let warehouseId = null;

  // 1. Check shipment-level destinationCity overrides (from Torre de Control: clearanceByScope.ALL.destinationCity)
  if (Array.isArray(shipments) && shipments.length > 0) {
    const extractShipmentCity = (s) => {
      if (!s || typeof s !== 'object') return '';
      if (s.clearanceByScope?.ALL?.destinationCity) return s.clearanceByScope.ALL.destinationCity;
      if (s.clearanceByScope && typeof s.clearanceByScope === 'object') {
        for (const entry of Object.values(s.clearanceByScope)) {
          if (entry?.destinationCity) return entry.destinationCity;
        }
      }
      return s.clearance?.destinationCity || s.destinationCity || '';
    };

    const resolvedFromShipments = Array.from(
      new Set(
        shipments
          .map(extractShipmentCity)
          .filter(Boolean)
          .map((city) => resolveWarehouseIdFromCode(city, warehouses))
          .filter(Boolean)
      )
    );
    if (resolvedFromShipments.length === 1) {
      warehouseId = resolvedFromShipments[0];
    }
  }

  // 2. Fallback to PO destination_code
  if (!warehouseId && po?.destination_code) {
    warehouseId = resolveWarehouseIdFromCode(po.destination_code, warehouses);
  }

  if (!warehouseId) {
    return {
      matched: false,
      warehouseId: warehouses?.[0]?.id || null,
      distributorId: null,
      distributor: null,
    };
  }

  const distributor = resolveDistributorForWarehouse(warehouseId, distributors);
  return {
    matched: true,
    warehouseId,
    distributorId: distributor?.id || null,
    distributor,
  };
}
