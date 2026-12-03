// Engine for Maritime Tracking (Nowports-ready milestone schema) + Customs Clearance Tracking
// + Inclusive 7-Free-Day Clock (Day 1 = day containers touch ground regardless of time of day)
// + Editable Port Terminal Storage & Handling Tariffs (Contecon, TIMSA, SSA Manzanillo & Lázaro Cárdenas)

export const SHIPPING_LINES = [
  {
    code: 'WHL',
    name: 'Wan Hai Lines',
    trackUrl: (bl, cnt) =>
      `https://www.wanhai.com/views/cargoTrack/CargoTrack.xhtml?file_num=${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'ONE',
    name: 'ONE (Ocean Network Express)',
    trackUrl: (bl, cnt) =>
      `https://ecomm.one-line.com/one-ecom/manage-shipment/cargo-tracking?rnum=${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'MSC',
    name: 'MSC (Mediterranean Shipping Co.)',
    trackUrl: (bl, cnt) =>
      `https://www.msc.com/en/track-a-shipment?trackingNumber=${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'MAEU',
    name: 'Maersk',
    trackUrl: (bl, cnt) =>
      `https://www.maersk.com/tracking/${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'CMDU',
    name: 'CMA CGM',
    trackUrl: (bl, cnt) =>
      `https://www.cma-cgm.com/ebusiness/tracking/search?Reference=${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'COSU',
    name: 'COSCO Shipping',
    trackUrl: (bl, cnt) =>
      `https://elines.coscoshipping.com/ebusiness/cargoTracking?trackingType=CONTAINER&number=${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'HLCU',
    name: 'Hapag-Lloyd',
    trackUrl: (bl, cnt) =>
      `https://www.hapag-lloyd.com/en/online-business/track/track-by-container-solution.html?container=${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'EGLV',
    name: 'Evergreen Line',
    trackUrl: (bl, cnt) =>
      `https://ct.shipmentlink.com/servlet/TDB1_CargoTracking.do?BL_NO=${encodeURIComponent(bl || cnt || '')}`,
  },
  {
    code: 'OOLU',
    name: 'OOCL',
    trackUrl: (bl, cnt) =>
      `https://www.oocl.com/eng/ourservices/eservices/cargotracking/Pages/cargotracking.aspx`,
  },
  {
    code: 'ZIMU',
    name: 'ZIM',
    trackUrl: (bl, cnt) =>
      `https://www.zim.com/tools/track-a-shipment?consnumber=${encodeURIComponent(cnt || bl || '')}`,
  },
];

export const MARITIME_MILESTONES = [
  { id: 'gate_in', label: 'Gate In Origen' },
  { id: 'loaded', label: 'Cargado a Buque' },
  { id: 'departed', label: 'Zarpó (ETD)' },
  { id: 'in_transit', label: 'En Tránsito Marítimo' },
  { id: 'arrived', label: 'Buque en Puerto (ATA)' },
  { id: 'discharged', label: 'En Piso (Terminal)' },
  { id: 'cleared', label: 'Despachado / Salida' },
];

// Editable port terminal tariffs (pre-seeded structure for Manzanillo: Contecon, TIMSA, SSA + Lázaro Cárdenas)
// All rates are 100% editable in Tab 3 (Perfil del Importador) so 2026 -> 2027 updates take seconds.
export const DEFAULT_TERMINAL_TARIFFS = [
  {
    id: 'contecon_mzo',
    name: 'Contecon Manzanillo (CMSA)',
    portCode: '160',
    portLabel: 'Manzanillo (160)',
    tariffYear: '2026',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 6850, // Maniobra base carga a transporte / entrega lleno (editable)
    previoPerContainer: 4200,
    rojoInspectionPerContainer: 5800,
    storageBrackets: [
      { label: 'Días 8 a 15', fromDay: 8, toDay: 15, dailyRate: 1350 },
      { label: 'Días 16 a 30', fromDay: 16, toDay: 30, dailyRate: 1950 },
      { label: 'Día 31 en adelante', fromDay: 31, toDay: 999, dailyRate: 2650 },
    ],
  },
  {
    id: 'timsa_mzo',
    name: 'TIMSA Manzanillo',
    portCode: '160',
    portLabel: 'Manzanillo (160)',
    tariffYear: '2026',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 6200,
    previoPerContainer: 3900,
    rojoInspectionPerContainer: 5400,
    storageBrackets: [
      { label: 'Días 8 a 15', fromDay: 8, toDay: 15, dailyRate: 1220 },
      { label: 'Días 16 a 30', fromDay: 16, toDay: 30, dailyRate: 1780 },
      { label: 'Día 31 en adelante', fromDay: 31, toDay: 999, dailyRate: 2450 },
    ],
  },
  {
    id: 'ssa_mzo',
    name: 'SSA México Manzanillo',
    portCode: '160',
    portLabel: 'Manzanillo (160)',
    tariffYear: '2026',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 14935.36, // Calibrado vs CFDI real SSA 2026 (Control Doc + Seg + Admón + Muellaje + Entrega + Muelle-Patio, sin IVA)
    previoPerContainer: 4100,
    rojoInspectionPerContainer: 5600,
    storageBrackets: [
      { label: 'Días 8 a 10 (1-3 almac.)', fromDay: 8, toDay: 10, dailyRate: 3127.75 },
      { label: 'Días 11 a 15 (4-8 almac.)', fromDay: 11, toDay: 15, dailyRate: 4184.51 },
      { label: 'Día 16 en adelante', fromDay: 16, toDay: 999, dailyRate: 5100 },
    ],
  },
  {
    id: 'apm_lzc',
    name: 'APM Terminals / Hutchison LCT (Lázaro Cárdenas)',
    portCode: '510',
    portLabel: 'Lázaro Cárdenas (510)',
    tariffYear: '2026',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 6400,
    previoPerContainer: 4000,
    rojoInspectionPerContainer: 5500,
    storageBrackets: [
      { label: 'Días 8 a 15', fromDay: 8, toDay: 15, dailyRate: 1250 },
      { label: 'Días 16 a 30', fromDay: 16, toDay: 30, dailyRate: 1850 },
      { label: 'Día 31 en adelante', fromDay: 31, toDay: 999, dailyRate: 2500 },
    ],
  },
];

export function createDefaultClearanceEntry(overrides = {}) {
  return {
    shippingLineCode: '',
    vesselVoyage: '',
    forwarderRef: '', // Ej. 036SZH2610007
    maritimeMilestone: 'in_transit',
    terminalId: 'contecon_mzo',
    vesselArrivalDate: '', // ATA (Fecha llegada buque)
    groundDate: '', // Fecha en que contenedores tocan piso (Día 1 inclusivo)
    reportedToBroker: false,
    reportedToBrokerDate: '', // Fecha reporte al Agente Aduanal
    dispatchAppointmentDate: '', // Fecha de cita de despacho
    portExitDate: '', // Fecha salida real de puerto
    dispatched: false, // Despachado / Salida de puerto confirmada
    revalidated: false,
    revalidatedAt: '',
    proformaReviewed: false,
    proformaReviewedAt: '',
    fundsSent: false,
    fundsSentAt: '',
    pedimentoPaid: false,
    pedimentoPaidAt: '',
    modulationResult: 'pending', // 'pending' | 'verde' | 'rojo'
    destinationCity: 'SALTILLO',
    productCategory: '',
    comments: '', // Ej. "Se tuvo que hacer previo", "Retraso por saturación en patio"
    notes: '',
    ...(overrides || {}),
  };
}

function parseIsoDateToUtcMs(isoDateStr) {
  if (!isoDateStr || typeof isoDateStr !== 'string') return null;
  const m = isoDateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addDaysIso(isoDateStr, daysToAdd) {
  const ms = parseIsoDateToUtcMs(isoDateStr);
  if (ms === null) return '';
  const d = new Date(ms + daysToAdd * 86400000);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

export function getLocalTodayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCarrierTrackingUrl(carrierCode = '', blNumber = '', containerNumber = '') {
  const found = SHIPPING_LINES.find((c) => c.code === carrierCode);
  if (!found) return '';
  return found.trackUrl(blNumber, containerNumber);
}

/**
 * Calculates inclusive days on ground and tiered terminal storage costs.
 * Rule: Day containers touch ground = Day 1 (even if discharged at 11:59 PM).
 * Free days = terminal.freeDays (default 7 -> Days 1..7 free, Day 8 = 1st chargeable storage day).
 */
export function calculateTerminalStorageStatus({
  groundDate = '',
  dispatchDate = '',
  referenceTodayIso = '',
  terminal = null,
  containerCount = 1,
}) {
  const term = terminal || DEFAULT_TERMINAL_TARIFFS[0];
  const freeDays = Math.max(1, Number(term?.freeDays ?? 7));
  const ivaRate = Number(term?.ivaRate ?? 0.16);
  const count = Math.max(1, Number(containerCount) || 1);
  const currency = term?.currency || 'MXN';
  const brackets = Array.isArray(term?.storageBrackets) && term.storageBrackets.length > 0
    ? term.storageBrackets
    : DEFAULT_TERMINAL_TARIFFS[0].storageBrackets;

  const groundMs = parseIsoDateToUtcMs(groundDate);
  if (groundMs === null) {
    return {
      status: 'pending',
      label: 'Sin fecha en piso',
      freeDays,
      totalDaysOnGround: 0,
      freeDaysRemaining: freeDays,
      chargeableDays: 0,
      lastFreeDayIso: '',
      firstStorageDayIso: '',
      isFinalized: false,
      currency,
      containerCount: count,
      storagePerContainerSubtotal: 0,
      storageAllContainersSubtotal: 0,
      storageIva: 0,
      storageGrandTotal: 0,
      baseHandlingAllContainers: Math.round(Number(term?.baseHandlingPerContainer || 0) * count * 100) / 100,
      bracketBreakdown: [],
    };
  }

  const isFinalized = Boolean(parseIsoDateToUtcMs(dispatchDate));
  const endIso = isFinalized ? dispatchDate : (referenceTodayIso || getLocalTodayIso());
  const endMs = parseIsoDateToUtcMs(endIso);

  const rawDiffDays = endMs !== null ? Math.floor((endMs - groundMs) / 86400000) : 0;
  // Inclusive counting: touching ground = Day 1
  const totalDaysOnGround = rawDiffDays < 0 ? 0 : rawDiffDays + 1;
  const freeDaysRemaining = Math.max(0, freeDays - totalDaysOnGround);
  const chargeableDays = Math.max(0, totalDaysOnGround - freeDays);

  const lastFreeDayIso = addDaysIso(groundDate, freeDays - 1);
  const firstStorageDayIso = addDaysIso(groundDate, freeDays);

  // Calculate tiered storage across day numbers (from freeDays+1 up to totalDaysOnGround)
  let storagePerContainerSubtotal = 0;
  const bracketBreakdown = [];

  if (chargeableDays > 0) {
    for (const br of brackets) {
      const fromD = Math.max(freeDays + 1, Number(br.fromDay) || freeDays + 1);
      const toD = Number(br.toDay) || 9999;
      if (totalDaysOnGround < fromD) continue;
      const daysInBracket = Math.min(totalDaysOnGround, toD) - fromD + 1;
      if (daysInBracket > 0) {
        const rate = Number(br.dailyRate) || 0;
        const amount = Math.round(daysInBracket * rate * 100) / 100;
        storagePerContainerSubtotal += amount;
        bracketBreakdown.push({
          label: br.label || `Días ${fromD}-${toD}`,
          days: daysInBracket,
          dailyRate: rate,
          subtotalPerContainer: amount,
          subtotalAllContainers: Math.round(amount * count * 100) / 100,
        });
      }
    }
  }

  storagePerContainerSubtotal = Math.round(storagePerContainerSubtotal * 100) / 100;
  const storageAllContainersSubtotal = Math.round(storagePerContainerSubtotal * count * 100) / 100;
  const storageIva = Math.round(storageAllContainersSubtotal * ivaRate * 100) / 100;
  const storageGrandTotal = Math.round((storageAllContainersSubtotal + storageIva) * 100) / 100;

  let status = 'safe';
  let label = `Día ${totalDaysOnGround} de ${freeDays} libres`;

  if (totalDaysOnGround === 0) {
    status = 'scheduled';
    label = 'Descarga programada';
  } else if (chargeableDays > 0) {
    status = 'storage_incurred';
    label = `Almacenaje incurrido: +${chargeableDays} día(s) (Día ${totalDaysOnGround})`;
  } else if (totalDaysOnGround === freeDays) {
    status = 'critical_last_day';
    label = `¡ÚLTIMO DÍA LIBRE! (Día ${totalDaysOnGround} de ${freeDays})`;
  } else if (totalDaysOnGround >= freeDays - 2) {
    status = 'warning';
    label = `Día ${totalDaysOnGround} de ${freeDays} (${freeDaysRemaining} día(s) libre(s))`;
  }

  return {
    status,
    label,
    freeDays,
    totalDaysOnGround,
    freeDaysRemaining,
    chargeableDays,
    lastFreeDayIso,
    firstStorageDayIso,
    isFinalized,
    currency,
    containerCount: count,
    storagePerContainerSubtotal,
    storageAllContainersSubtotal,
    storageIva,
    storageGrandTotal,
    baseHandlingAllContainers: Math.round(Number(term?.baseHandlingPerContainer || 0) * count * 100) / 100,
    bracketBreakdown,
  };
}

export function inferProductCategoryLabel(poItems = []) {
  const txt = (poItems || [])
    .map((it) => `${it.name || it.products?.name || ''} ${it.sku || it.products?.sku || ''}`.toUpperCase())
    .join(' ');
  if (!txt.trim()) return 'GENERAL';
  if (txt.includes('TOLDO') || txt.includes('CARPA') || txt.includes('CANOPY')) return 'TOLDOS';
  if (txt.includes('LAMBRIN') || txt.includes('DECK') || txt.includes('WPC') || txt.includes('PANEL') || txt.includes('MARMOL')) return 'LAMBRIN / DECO';
  if (txt.includes('MESA') || txt.includes('SILLA') || txt.includes('BANCA') || txt.includes('TABLE')) return 'MOBILIARIO';
  if (txt.includes('CASA') || txt.includes('CAPSULA') || txt.includes('EXPANDIBLE')) return 'SPACES';
  return 'GENERAL';
}

export function computeControlTowerStats(rows = []) {
  let totalShipments = rows.length;
  let activeCount = 0;
  let dispatchedCount = 0;
  let onGroundActiveCount = 0;
  let alertDays5To7Count = 0;
  let storageIncurredAllCount = 0;
  let storageIncurredActiveCount = 0;
  let totalStorageCostMxn = 0;
  let activeStorageCostMxn = 0;
  let pendingRevalCount = 0;
  let pendingProformaCount = 0;
  let pendingFundsCount = 0;
  let pendingApptCount = 0;

  for (const r of rows) {
    const isDispatched = Boolean(r.isDispatched);
    const st = r.storageStatus || {};
    const hasStorage = Number(st.chargeableDays || 0) > 0;
    const costMxn = st.currency === 'USD' ? Number(st.storageGrandTotal || 0) * 18.5 : Number(st.storageGrandTotal || 0);

    if (hasStorage) {
      storageIncurredAllCount++;
      totalStorageCostMxn += costMxn;
    }

    if (isDispatched) {
      dispatchedCount++;
    } else {
      activeCount++;
      if (st.totalDaysOnGround > 0) {
        onGroundActiveCount++;
      }
      if (st.status === 'warning' || st.status === 'critical_last_day') {
        alertDays5To7Count++;
      }
      if (hasStorage) {
        storageIncurredActiveCount++;
        activeStorageCostMxn += costMxn;
      }
      if (!r.clearance?.revalidated) pendingRevalCount++;
      if (!r.clearance?.proformaReviewed) pendingProformaCount++;
      if (!r.clearance?.fundsSent) pendingFundsCount++;
      if (!r.clearance?.dispatchAppointmentDate) pendingApptCount++;
    }
  }

  return {
    totalShipments,
    activeCount,
    dispatchedCount,
    onGroundActiveCount,
    alertDays5To7Count,
    storageIncurredAllCount,
    storageIncurredActiveCount,
    totalStorageCostMxn: Math.round(totalStorageCostMxn * 100) / 100,
    activeStorageCostMxn: Math.round(activeStorageCostMxn * 100) / 100,
    pendingRevalCount,
    pendingProformaCount,
    pendingFundsCount,
    pendingApptCount,
  };
}

