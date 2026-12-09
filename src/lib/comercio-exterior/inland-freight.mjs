// Engine for Dynamic Inland Freight Routes & Tariffs (National Trucking Carriers in /dashboard/proveedores)
// Persisted safely inside suppliers.notes via <!--FT_INLAND_ROUTES:...--> so zero DB migration is required
// All tariffs are stored and applied SIN IVA (net subtotal) to match Landed Cost SIN IVA acreditable.

const INLAND_ROUTES_TAG_PREFIX = '<!--FT_INLAND_ROUTES:';
const INLAND_ROUTES_TAG_SUFFIX = '-->';

export const ORIGIN_PORT_OPTIONS = [
  { code: '160', shortLabel: 'MZN', label: 'Manzanillo (160)' },
  { code: '510', shortLabel: 'LZC', label: 'Lázaro Cárdenas (510)' },
  { code: '430', shortLabel: 'VER', label: 'Veracruz (430)' },
  { code: '810', shortLabel: 'ALT', label: 'Altamira (810)' },
  { code: 'OTHER', shortLabel: 'OTRO', label: 'Otro Puerto / Origen' },
];

export const INLAND_MODALITY_OPTIONS = [
  { value: 'FULL', label: "FULL (2×40' HC / Doble)" },
  { value: 'SENCILLO', label: "SENCILLO (1×40' HC)" },
  { value: '20FT', label: "SENCILLO 20'" },
  { value: 'CAJA_53', label: "Caja Seca 53' (Transbordo)" },
];

// Optional 1-click starter template (explicitly SIN IVA — historical quotes converted by ÷ 1.16)
// Never injected automatically into the quoter; only loaded if user explicitly clicks "Precargar rutas base SIN IVA" inside a carrier.
// GLO Shipping & Services invoices under ClaveProdServ 81141601 (Servicio Logístico): +16% IVA, 0% retention.
export const SUGGESTED_STARTER_ROUTES_SIN_IVA = [
  { originPort: 'Manzanillo (160)', originShort: 'MZN', destination: 'Saltillo', mode: 'FULL', amountSinIva: 92672.41, retentionRate: 0, tariffYear: '2026' },
  { originPort: 'Manzanillo (160)', originShort: 'MZN', destination: 'Saltillo', mode: 'SENCILLO', amountSinIva: 59000, retentionRate: 0, tariffYear: '2026' },
  { originPort: 'Manzanillo (160)', originShort: 'MZN', destination: 'Tlalnepantla', mode: 'FULL', amountSinIva: 79000, retentionRate: 0, tariffYear: '2026' },
  { originPort: 'Manzanillo (160)', originShort: 'MZN', destination: 'Tlalnepantla', mode: 'SENCILLO', amountSinIva: 54000, retentionRate: 0, tariffYear: '2026' },
  { originPort: 'Manzanillo (160)', originShort: 'MZN', destination: 'Morelia', mode: 'FULL', amountSinIva: 67000, retentionRate: 0, tariffYear: '2026' },
  { originPort: 'Manzanillo (160)', originShort: 'MZN', destination: 'Morelia', mode: 'SENCILLO', amountSinIva: 45000, retentionRate: 0, tariffYear: '2026' },
  { originPort: 'Lázaro Cárdenas (510)', originShort: 'LZC', destination: 'Morelia', mode: 'SENCILLO', amountSinIva: 39600, retentionRate: 0, tariffYear: '2026' },
  { originPort: 'Lázaro Cárdenas (510)', originShort: 'LZC', destination: 'Tlalnepantla', mode: 'SENCILLO', amountSinIva: 56000, retentionRate: 0, tariffYear: '2026' },
];

export function stripVatToSubtotal(amountWithVat, ivaRate = 0.16) {
  const num = Number(amountWithVat);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round((num / (1 + ivaRate)) * 100) / 100;
}

export function computeInlandFiscalSummary(subtotalSinIva, ivaRate = 0.16, retentionRate = 0) {
  const subtotal = Math.max(0, Number(subtotalSinIva) || 0);
  const iva = Math.round(subtotal * ivaRate * 100) / 100;
  const retention = Math.round(subtotal * retentionRate * 100) / 100;
  const totalWithIva = Math.round((subtotal + iva) * 100) / 100;
  const netPayableToCarrier = Math.round((subtotal + iva - retention) * 100) / 100;
  return {
    subtotalSinIva: subtotal,
    ivaMxn: iva,
    retentionMxn: retention,
    totalWithIvaMxn: totalWithIva,
    netPayableToCarrierMxn: netPayableToCarrier,
  };
}

export function normalizeInlandRoute(raw = {}, index = 0) {
  const originPort = String(raw.originPort || 'Manzanillo (160)').trim();
  const matchedOrigin = ORIGIN_PORT_OPTIONS.find(
    (o) =>
      o.label.toLowerCase() === originPort.toLowerCase() ||
      o.shortLabel.toLowerCase() === String(raw.originShort || '').toLowerCase()
  );
  const originShort =
    String(raw.originShort || '').trim().toUpperCase() ||
    matchedOrigin?.shortLabel ||
    originPort.slice(0, 3).toUpperCase();

  const amountSinIva = Math.max(0, Number(raw.amountSinIva ?? raw.amount ?? 0) || 0);
  const ivaRate = raw.ivaRate != null ? Number(raw.ivaRate) : 0.16;
  const retentionRate = raw.retentionRate != null ? Number(raw.retentionRate) : 0;

  return {
    id: String(raw.id || `route_${Date.now()}_${index}`),
    originPort,
    originShort,
    destination: String(raw.destination || '').trim(),
    mode: String(raw.mode || 'FULL').trim().toUpperCase(),
    amountSinIva: Math.round(amountSinIva * 100) / 100,
    ivaRate: Number.isFinite(ivaRate) ? ivaRate : 0.16,
    retentionRate: Number.isFinite(retentionRate) ? retentionRate : 0,
    tariffYear: String(raw.tariffYear || '2026').trim(),
    notes: String(raw.notes || '').trim(),
    active: raw.active !== false,
  };
}

export function stripInlandRoutesTag(rawNotes = '') {
  const str = String(rawNotes || '');
  const start = str.indexOf(INLAND_ROUTES_TAG_PREFIX);
  if (start === -1) return str.trim();
  const end = str.indexOf(INLAND_ROUTES_TAG_SUFFIX, start + INLAND_ROUTES_TAG_PREFIX.length);
  if (end === -1) return str.slice(0, start).trim();
  return `${str.slice(0, start)} ${str.slice(end + INLAND_ROUTES_TAG_SUFFIX.length)}`.trim();
}

export function extractInlandRoutesFromNotes(rawNotes = '') {
  const str = String(rawNotes || '');
  const start = str.indexOf(INLAND_ROUTES_TAG_PREFIX);
  if (start === -1) return [];
  const end = str.indexOf(INLAND_ROUTES_TAG_SUFFIX, start + INLAND_ROUTES_TAG_PREFIX.length);
  if (end === -1) return [];
  const jsonStr = str.slice(start + INLAND_ROUTES_TAG_PREFIX.length, end).trim();
  try {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((r, idx) => normalizeInlandRoute(r, idx));
  } catch {
    return [];
  }
}

export function embedInlandRoutesInNotes(rawNotes = '', routes = []) {
  const cleanNotes = stripInlandRoutesTag(rawNotes);
  const normalized = (Array.isArray(routes) ? routes : [])
    .map((r, idx) => normalizeInlandRoute(r, idx))
    .filter((r) => r.destination || r.amountSinIva > 0);
  if (normalized.length === 0) {
    return cleanNotes || null;
  }
  const tag = `${INLAND_ROUTES_TAG_PREFIX}${JSON.stringify(normalized)}${INLAND_ROUTES_TAG_SUFFIX}`;
  return cleanNotes ? `${cleanNotes}\n${tag}` : tag;
}

export function buildDynamicInlandTariffs(serviceSuppliers = []) {
  const groups = [];
  const flatTariffs = [];

  for (const sup of Array.isArray(serviceSuppliers) ? serviceSuppliers : []) {
    if (sup?.is_active === false) continue;
    const carrierName = String(sup.short_name || sup.company_name || sup.name || 'Transportista').trim();
    const routes = extractInlandRoutesFromNotes(sup.notes).filter((r) => r.active && r.amountSinIva > 0);
    if (routes.length === 0) continue;

    const carrierItems = routes.map((r) => {
      const fiscal = computeInlandFiscalSummary(r.amountSinIva, r.ivaRate, r.retentionRate);
      return {
        id: `${sup.id}::${r.id}`,
        routeId: r.id,
        supplierId: sup.id,
        carrier: carrierName,
        originPort: r.originPort,
        originShort: r.originShort,
        destination: r.destination,
        mode: r.mode,
        amount: r.amountSinIva,
        amountSinIva: r.amountSinIva,
        ivaRate: r.ivaRate,
        retentionRate: r.retentionRate,
        tariffYear: r.tariffYear,
        notes: r.notes,
        fiscal,
        label: `${carrierName} · ${r.originShort} → ${r.destination} (${r.mode}) — $${r.amountSinIva.toLocaleString('es-MX')} SIN IVA`,
      };
    });

    groups.push({
      supplierId: sup.id,
      carrier: carrierName,
      routes: carrierItems,
    });
    flatTariffs.push(...carrierItems);
  }

  return { groups, flatTariffs };
}
