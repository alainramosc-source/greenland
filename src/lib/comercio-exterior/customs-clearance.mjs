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
  {
    code: 'PIL',
    name: 'PIL (Pacific International Lines)',
    trackUrl: (bl, cnt) =>
      `https://www.pilship.com/en-our-track-and-trace-pil-pacific-international-lines/120.html?ref=${encodeURIComponent(bl || cnt || '')}`,
  },
  {
    code: 'HDMU',
    name: 'HMM (Hyundai Merchant Marine)',
    trackUrl: (bl, cnt) =>
      `https://www.hmm21.com/e-service/general/trackNTrace/TrackNTrace.do?blNo=${encodeURIComponent(bl || cnt || '')}`,
  },
  {
    code: 'YMLU',
    name: 'Yang Ming Line',
    trackUrl: (bl, cnt) =>
      `https://www.yangming.com/e-service/Track_Trace/track_trace_cargo_tracking.aspx?rdolType=BL&str=${encodeURIComponent(bl || cnt || '')}`,
  },
  {
    code: 'TSLU',
    name: 'T.S. Lines',
    trackUrl: () => `https://www.tslines.com/en/cargo-tracking`,
  },
  {
    code: 'CULU',
    name: 'CU Lines (China United Lines)',
    trackUrl: () => `https://www.culines.com/en/cargo-tracking`,
  },
  {
    code: 'KMTC',
    name: 'KMTC Line',
    trackUrl: () => `https://www.ekmtc.com/index.html#/cargo-tracking`,
  },
  {
    code: 'SITC',
    name: 'SITC Container Lines',
    trackUrl: () => `https://www.sitcline.com/cargo-tracking`,
  },
  {
    code: 'SELD',
    name: 'Sea Lead Shipping',
    trackUrl: () => `https://www.sea-lead.com/track-shipment/`,
  },
  {
    code: 'APLU',
    name: 'APL',
    trackUrl: (bl, cnt) =>
      `https://www.apl.com/ebusiness/tracking/search?Reference=${encodeURIComponent(cnt || bl || '')}`,
  },
  {
    code: 'OTHER',
    name: 'Otra Naviera',
    trackUrl: () => '',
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

// Editable port terminal tariffs calibrated to official 2026 SEMAR / Terminal schedules (40ft full container, MXN + IVA)
// All rates are 100% editable in Tab 3 (Perfil del Importador) so 2026 -> 2027 updates take seconds.
export const DEFAULT_TERMINAL_TARIFFS = [
  {
    id: 'contecon_mzo',
    name: 'Contecon Manzanillo (CMSA)',
    portCode: '160',
    portLabel: 'Manzanillo (160)',
    tariffYear: '2026 (Of. 2890/2026)',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 9959.47, // 3.1 Muelle-Patio 4632.82 + 4.1 Entrega SPF 4052.38 + Muellaje 40ft 289.26 + 12.18 Ctrl Doc 858.01 + 12.21 Trazab 127.00
    emptyReturnPerContainer: 5300, // Mediana 2026 patios Manzanillo (CIMA $5,500 / Impala $5,300 / Express Port & PTD $5,000 SIN IVA)
    previoPerContainer: 3746.12, // 7.1 Previo ocular (7.2 Previo en ruta: 3405.39)
    rojoInspectionPerContainer: 7730.78, // 7.5 Desconsolidación y consolidación
    storageAdminControlFee: 5367.11, // 6.1 Servicio de Administración y Control (cargo único por contenedor al exceder 7 días libres)
    storageBrackets: [
      { label: 'Día 8 en adelante (40ft)', fromDay: 8, toDay: 999, dailyRate: 3036.92 }, // 5.2 Contenedor lleno 40/45 pies
    ],
  },
  {
    id: 'timsa_mzo',
    name: 'TIMSA Manzanillo',
    portCode: '160',
    portLabel: 'Manzanillo (160)',
    tariffYear: '2026 (CFDI TIMSA)',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 9176.58, // CFDI 2026 (15 ops / 49 ctrs): Carga camión $3,685 + Descarga patio $2,400 + Acarreo $1,750 + Ctrl info $1,000 + Seg $163.79 + ASIPONA $177.79
    emptyReturnPerContainer: 5300, // Mediana 2026 patios Manzanillo (CIMA / Impala / Express Port / PTD SIN IVA)
    previoPerContainer: 3800,
    rojoInspectionPerContainer: 7600,
    storageAdminControlFee: 0, // TIMSA NO cobra "Admón y Control" aparte — su concepto 200050 ya incluye manejo y custodia
    storageBrackets: [
      { label: 'Días 8 a 10 (1–3 almac.)', fromDay: 8, toDay: 10, dailyRate: 2650 }, // CFDI TIMSA 2026 clave 200050: $2,650.00/día
      { label: 'Días 11 a 15 (4–8 almac.)', fromDay: 11, toDay: 15, dailyRate: 2750 }, // CFDI TIMSA 2026 clave 200050: $2,750.00/día
      { label: 'Día 16 en adelante', fromDay: 16, toDay: 999, dailyRate: 3500 },
    ],
  },
  {
    id: 'ssa_mzo',
    name: 'SSA Marine México (TEC I Manzanillo)',
    portCode: '160',
    portLabel: 'Manzanillo (160)',
    tariffYear: '2026 (14-Sep-2026)',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 10007.43, // 1.2 Costado-Patio 4600.45 + 3.1 Entrega SPF 4010.97 + 31 Muellaje 40ft 340.23 + 32 Ctrl Doc 950.00 + 7.1 Monitoreo 105.78
    emptyReturnPerContainer: 5300, // Mediana 2026 patios Manzanillo (SSA/CIMA/Impala SIN IVA)
    previoPerContainer: 3896.6, // 4.5 Previo ocular (4.6 Previo en ruta: 3251.70)
    rojoInspectionPerContainer: 7913.46, // 4.1 Desconsolidación y consolidación
    storageAdminControlFee: 4869.92, // 6. Servicio de Administración y Control (cargo único por contenedor al exceder 7 días libres)
    storageBrackets: [
      { label: 'Días 8 a 10 (1–3 almac.)', fromDay: 8, toDay: 10, dailyRate: 3127.75 }, // 5.1.2.1
      { label: 'Días 11 a 15 (4–8 almac.)', fromDay: 11, toDay: 15, dailyRate: 4184.51 }, // 5.1.2.2
      { label: 'Día 16 en adelante (9+)', fromDay: 16, toDay: 999, dailyRate: 4601.89 }, // 5.1.2.3
    ],
  },
  {
    id: 'apm_lzc',
    name: 'APM Terminals (Lázaro Cárdenas)',
    portCode: '510',
    portLabel: 'Lázaro Cárdenas (510)',
    tariffYear: '2026 (CFDI APM LZC)',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 7877.79, // CFDI 2026 (5 ops / 13 ctrs): Costado-Patio $3,971 + Entrega SPF $3,011 + Ctrl Doc $500 + Muellaje $232 + ISPS $163.79
    emptyReturnPerContainer: 2149, // CFDI 2026 APM LZC: Descarga camión 40HC vacío $2,149 SIN IVA
    previoPerContainer: 3800,
    rojoInspectionPerContainer: 7500,
    storageAdminControlFee: 0, // APM Lázaro Cárdenas NO cobra "Admón y Control" aparte
    storageBrackets: [
      { label: 'Día 8 en adelante (40HC)', fromDay: 8, toDay: 999, dailyRate: 2340 }, // CFDI 2026 APM LZC: $2,181–$2,499 (med. $2,340/día)
    ],
  },
  {
    id: 'lct_lzc',
    name: 'Hutchison LCT (Lázaro Cárdenas)',
    portCode: '510',
    portLabel: 'Lázaro Cárdenas (510)',
    tariffYear: '2026 (CFDI LCT)',
    currency: 'MXN',
    freeDays: 7,
    ivaRate: 0.16,
    baseHandlingPerContainer: 9563.79, // CFDI 2026 (7 ops / 14 ctrs): SERV A $8,217 + Ctrl Electrónico $922 + Muellaje $261 + ISPS $163.79
    emptyReturnPerContainer: 2684, // CFDI 2026 LCT: Descarga contenedor vacío camión $2,367–$3,000 (med. $2,684 SIN IVA)
    previoPerContainer: 3800,
    rojoInspectionPerContainer: 17523, // CFDI 2026 LCT: SERV C-DESYCON CAMION ($14,725–$17,523)
    storageAdminControlFee: 0, // Hutchison LCT NO cobra "Admón y Control" aparte
    storageBrackets: [
      { label: 'Día 8 en adelante (40ft)', fromDay: 8, toDay: 999, dailyRate: 2647 }, // CFDI 2026 LCT: Almacenaje $2,647/día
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
      adminControlPerContainer: 0,
      adminControlAllContainers: 0,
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

  // One-time "Servicio de Administración y Control" fee (Numeral 6 SSA / 6.1 Contecon) triggered ONLY when exceeding freeDays
  const adminControlPerContainer =
    chargeableDays > 0 ? Math.round((Number(term?.storageAdminControlFee) || 0) * 100) / 100 : 0;
  const adminControlAllContainers = Math.round(adminControlPerContainer * count * 100) / 100;

  storagePerContainerSubtotal =
    Math.round((storagePerContainerSubtotal + adminControlPerContainer) * 100) / 100;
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
    adminControlPerContainer,
    adminControlAllContainers,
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

/**
 * Builds realistic 2026 broker/port cash-advance lines for the Costing Simulator (ImportCostingForm)
 * using the EXACT literal concept names from 2026 Terminal & BSL CFDIs:
 * - Terminal Base Handling (Descarga, Entrega a camión, Control Doc, Muellaje, Seguridad ISPS) × N containers
 * - Empty Container Return in Yard (Manzanillo $5,300 / APM LZC $2,149 / LCT $2,684 SIN IVA) × N containers
 * - BSL Nuevo Laredo real 2026 formula: HONORARIOS ($5,000 × N), SERVICIO COMPLEMENTARIO ($1,500 × N),
 *   VALIDACION Y PEDIMENTO ($500), COVE ($500), DIGITALIZACION ($300), CNT ($50) — no legacy CCP!
 */
export function buildRealisticBrokerExpenseLines({
  terminalId = 'timsa_mzo',
  terminalTariffs = DEFAULT_TERMINAL_TARIFFS,
  containerCount = 2,
  includeVat = true,
} = {}) {
  const tariffs =
    Array.isArray(terminalTariffs) && terminalTariffs.length > 0
      ? terminalTariffs
      : DEFAULT_TERMINAL_TARIFFS;
  const term =
    tariffs.find((t) => t.id === terminalId) ||
    DEFAULT_TERMINAL_TARIFFS.find((t) => t.id === terminalId) ||
    tariffs[0];

  const ctrs = Math.max(1, Number(containerCount) || 1);
  const vatMult = includeVat ? 1 + (Number(term?.ivaRate) || 0.16) : 1;
  const fmtVal = (sinIva) => String(Math.round(Number(sinIva || 0) * vatMult * 100) / 100);

  const basePerCtr = Number(term?.baseHandlingPerContainer) || 9176.58;
  const emptyPerCtr =
    Number(term?.emptyReturnPerContainer) ||
    (String(term?.portCode || '') === '510' ? 2400 : 5300);

  const shortTermName = String(term?.name || 'Terminal').split('(')[0].trim();
  const portLabel = String(term?.portCode || '') === '510' ? 'LZC' : 'MZO';

  return [
    {
      id: 'maniobras_terminal',
      name: `MANIOBRAS TERMINAL ${shortTermName.toUpperCase()} (${ctrs} cnt · Descarga, Entrega, Ctrl Doc, Muellaje, ISPS)`,
      amount: fmtVal(basePerCtr * ctrs),
      basis: 'cbm',
    },
    {
      id: 'entrega_vacio',
      name: `ENTREGA DE CONTENEDOR VACÍO EN PATIO ${portLabel} (${ctrs} cnt · CIMA/Impala/Patio)`,
      amount: fmtVal(emptyPerCtr * ctrs),
      basis: 'cbm',
    },
    {
      id: 'honorarios',
      name: `HONORARIOS (${ctrs} cnt × $5,000)`,
      amount: fmtVal(5000 * ctrs),
      basis: 'value',
    },
    {
      id: 'serv_comp',
      name: `SERVICIO COMPLEMENTARIO (${ctrs} cnt × $1,500)`,
      amount: fmtVal(1500 * ctrs),
      basis: 'value',
    },
    {
      id: 'val_ped',
      name: 'VALIDACION Y PEDIMENTO',
      amount: fmtVal(500),
      basis: 'value',
    },
    {
      id: 'cove',
      name: 'COVE',
      amount: fmtVal(500),
      basis: 'value',
    },
    {
      id: 'digitalizacion',
      name: 'DIGITALIZACION',
      amount: fmtVal(300),
      basis: 'value',
    },
    {
      id: 'cnt',
      name: 'CNT',
      amount: fmtVal(50),
      basis: 'value',
    },
  ];
}

