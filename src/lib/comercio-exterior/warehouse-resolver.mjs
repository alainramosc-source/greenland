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
 *   1. PO-level destination_code (SLW, TL, ALT, MRO, QRO, ECH, etc.) — single source of truth
 *   2. Shipment-level clearance destinationCity (fallback only when PO has no destination_code)
 */
export function resolvePreReceptionDestination({
  po = null,
  shipments = [],
  warehouses = [],
  distributors = [],
} = {}) {
  let warehouseId = null;

  // 1. PO destination_code ALWAYS takes priority
  if (po?.destination_code) {
    warehouseId = resolveWarehouseIdFromCode(po.destination_code, warehouses);
  }

  // 2. Fallback to shipment-level destinationCity only if PO has no destination_code
  if (!warehouseId && Array.isArray(shipments) && shipments.length > 0) {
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

/**
 * Detects whether a multi-warehouse reception mixes items belonging to
 * different billing owners (e.g. 2 different PRO distributors, or a PRO
 * warehouse mixed with Saltillo own-stock). Since container_receptions stores
 * a single distributor_id and charge_amount, confirming mixed billing owners
 * in one reception would mischarge one PRO for another's merchandise.
 */
export function detectMultiProBillingConflict({
  items = [],
  defaultWarehouseId = '',
  headerDistributorId = '',
  warehouses = [],
  distributors = [],
} = {}) {
  const whNameById = Object.fromEntries((warehouses || []).map((w) => [w.id, w.name]));
  const ownersMap = new Map(); // key: distributorId | 'OWN_STOCK' -> { key, label, isPro, warehouses: Set, qty }

  for (const item of items || []) {
    const qty = Number(item?.quantity) || 0;
    if (qty <= 0) continue;
    const whId = item?.warehouse_id || defaultWarehouseId;
    if (!whId) continue;

    const ownerDist = resolveDistributorForWarehouse(whId, distributors);
    const key = ownerDist ? ownerDist.id : 'OWN_STOCK';
    const label = ownerDist ? ownerDist.full_name || 'Distribuidor PRO' : 'Saltillo (Stock Propio)';
    const wName = whNameById[whId] || 'Bodega';

    if (!ownersMap.has(key)) {
      ownersMap.set(key, {
        key,
        label,
        isPro: Boolean(ownerDist),
        warehouses: new Set(),
        qty: 0,
      });
    }
    const entry = ownersMap.get(key);
    entry.warehouses.add(wName);
    entry.qty += qty;
  }

  const owners = Array.from(ownersMap.values()).map((o) => ({
    ...o,
    warehouses: Array.from(o.warehouses),
  }));

  if (owners.length > 1) {
    const breakdown = owners
      .map((o) => `${o.warehouses.join('/')} → ${o.label} (${o.qty.toLocaleString('es-MX')} pzas)`)
      .join(' · ');
    const proCount = owners.filter((o) => o.isPro).length;
    const title =
      proCount >= 2
        ? 'Conflicto de cobro: estás mezclando 2 Distribuidores PRO distintos'
        : 'Conflicto de cobro: estás mezclando bodega de Distribuidor PRO con Stock Propio';
    const message =
      `Una recepción solo puede generar cargo a un único Distribuidor PRO. ` +
      `Aquí hay partidas de distintos responsables (${breakdown}). ` +
      `Si la confirmas junta, el 100% del cargo se aplicaría a un solo PRO. ` +
      `Sepárala en 2 recepciones independientes (una por cada destino/PRO).`;
    return {
      hasConflict: true,
      severity: 'block',
      title,
      message,
      owners,
    };
  }

  // Single billing owner across all items: block header distributor mismatch so
  // container_receptions.distributor_id always matches the warehouse commercial channel.
  if (owners.length === 1) {
    const only = owners[0];
    const headerDist = (distributors || []).find((d) => d.id === headerDistributorId) || null;
    if (only.isPro && headerDistributorId !== only.key) {
      return {
        hasConflict: true,
        severity: 'block',
        title: 'Conflicto de canal: selecciona el Distribuidor PRO correcto en el encabezado',
        message:
          `Las partidas van a ${only.warehouses.join('/')} (PRO: ${only.label}), ` +
          `pero en el encabezado está seleccionado ${headerDist ? headerDist.full_name : 'Ninguno (Stock Propio)'}. ` +
          `Selecciona a ${only.label} en Distribuidor PRO arriba antes de confirmar.`,
        owners,
      };
    }
    if (!only.isPro && headerDistributorId) {
      return {
        hasConflict: true,
        severity: 'block',
        title: 'Conflicto de canal: Distribuidor PRO seleccionado para bodega de Stock Propio',
        message:
          `Las partidas van a ${only.warehouses.join('/')} (Stock Propio), ` +
          `pero arriba está seleccionado ${headerDist?.full_name || 'un Distribuidor PRO'}. ` +
          `Cambia el encabezado a "Ninguno (Saltillo / Stock Propio)" o asigna la bodega del PRO antes de confirmar.`,
        owners,
      };
    }
  }

  return {
    hasConflict: false,
    severity: null,
    title: '',
    message: '',
    owners,
  };
}
