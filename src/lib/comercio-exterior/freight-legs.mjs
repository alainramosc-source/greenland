// Pure helper module for Multi-Leg National Freight (Múltiples viajes / Órdenes GLO por recepción)
// Persists leg breakdown in container_receptions.notes via <!--FREIGHT_LEGS:...--> so zero DB migration is required.
// Each leg creates its own service_orders row linked to the same reception_id (1:1 with GLO's CFDI + Carta Porte),
// while container_receptions.freight_national stores the exact sum SIN IVA for NIF C-4 landed cost / avg_cost.

import { computeInlandFiscalSummary } from './inland-freight.mjs';

const FREIGHT_LEGS_TAG_PREFIX = '<!--FREIGHT_LEGS:';
const FREIGHT_LEGS_TAG_SUFFIX = '-->';

const VALID_TAX_MODES = new Set(['with_iva', 'net_with_ret', 'sin_iva']);

export function normalizeFreightTaxMode(mode) {
  const m = String(mode || '').trim();
  return VALID_TAX_MODES.has(m) ? m : 'with_iva';
}

export function round2(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function computeFreightLegPayable(amountSinIva, taxMode = 'with_iva') {
  const base = Math.max(0, Number(amountSinIva) || 0);
  if (base <= 0) return 0;
  const mode = normalizeFreightTaxMode(taxMode);
  if (mode === 'sin_iva') return round2(base);
  const retention = mode === 'net_with_ret' ? 0.04 : 0;
  return computeInlandFiscalSummary(base, 0.16, retention).netPayableToCarrierMxn;
}

export function normalizeFreightLeg(raw = {}, index = 0) {
  const amountRaw = raw.amountSinIva ?? raw.amount_sin_iva ?? '';
  const amountStr =
    amountRaw === '' || amountRaw === null || amountRaw === undefined
      ? ''
      : String(amountRaw);
  return {
    id: String(raw.id || `leg_${index + 1}`),
    serviceOrderId: raw.serviceOrderId ? String(raw.serviceOrderId) : null,
    label: String(raw.label ?? `Viaje ${index + 1}`).trim(),
    containers: String(raw.containers || '').trim(),
    customsRef: String(raw.customsRef || raw.customs_ref || '').trim(),
    amountSinIva: amountStr,
    taxMode: normalizeFreightTaxMode(raw.taxMode || raw.tax_mode),
  };
}

export function sumFreightLegsSinIva(legs = []) {
  if (!Array.isArray(legs) || legs.length === 0) return 0;
  const sum = legs.reduce((acc, leg) => acc + Math.max(0, Number(leg?.amountSinIva) || 0), 0);
  return round2(sum);
}

export function sumFreightLegsPayable(legs = []) {
  if (!Array.isArray(legs) || legs.length === 0) return 0;
  const sum = legs.reduce(
    (acc, leg) => acc + computeFreightLegPayable(leg?.amountSinIva, leg?.taxMode),
    0
  );
  return round2(sum);
}

export function stripFreightLegsTag(rawNotes = '') {
  const str = String(rawNotes || '');
  const start = str.indexOf(FREIGHT_LEGS_TAG_PREFIX);
  if (start === -1) return str.trim();
  const end = str.indexOf(FREIGHT_LEGS_TAG_SUFFIX, start + FREIGHT_LEGS_TAG_PREFIX.length);
  if (end === -1) return str.slice(0, start).trim();
  return `${str.slice(0, start)} ${str.slice(end + FREIGHT_LEGS_TAG_SUFFIX.length)}`.trim();
}

export function parseFreightLegsFromNotes(rawNotes = '') {
  const str = String(rawNotes || '');
  const start = str.indexOf(FREIGHT_LEGS_TAG_PREFIX);
  if (start === -1) return [];
  const end = str.indexOf(FREIGHT_LEGS_TAG_SUFFIX, start + FREIGHT_LEGS_TAG_PREFIX.length);
  if (end === -1) return [];
  const jsonStr = str.slice(start + FREIGHT_LEGS_TAG_PREFIX.length, end).trim();
  try {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed) || parsed.length < 2) return [];
    return parsed.map((item, idx) => normalizeFreightLeg(item, idx));
  } catch {
    return [];
  }
}

export function embedFreightLegsInNotes(rawNotes = '', legs = []) {
  const cleanNotes = stripFreightLegsTag(rawNotes);
  if (!Array.isArray(legs) || legs.length < 2) {
    return cleanNotes || null;
  }
  const serialized = legs.map((leg, idx) => {
    const norm = normalizeFreightLeg(leg, idx);
    return {
      id: norm.id,
      ...(norm.serviceOrderId ? { serviceOrderId: norm.serviceOrderId } : {}),
      label: norm.label,
      ...(norm.containers ? { containers: norm.containers } : {}),
      ...(norm.customsRef ? { customsRef: norm.customsRef } : {}),
      amountSinIva: norm.amountSinIva === '' ? '' : round2(norm.amountSinIva),
      taxMode: norm.taxMode,
    };
  });
  const tag = `${FREIGHT_LEGS_TAG_PREFIX}${JSON.stringify(serialized)}${FREIGHT_LEGS_TAG_SUFFIX}`;
  return cleanNotes ? `${cleanNotes}\n${tag}` : tag;
}

function splitSlashList(raw = '') {
  return String(raw || '')
    .split(/[\/,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Generates smart default freight legs when the user splits a single national freight into multiple trips.
 * - 3 containers -> Viaje 1: Full (-00) [ctr1 / ctr2] + Viaje 2: Sencillo (-01) [ctr3]
 * - 4 containers -> Viaje 1: Full 1 (-00) [ctr1 / ctr2] + Viaje 2: Full 2 (-01) [ctr3 / ctr4]
 * - Otherwise    -> Viaje 1 (-00) + Viaje 2 (-01)
 */
export function createDefaultFreightLegs({
  currentFreightNational = '',
  currentTaxMode = 'with_iva',
  containerLabel = '',
  customsBrokerRef = '',
} = {}) {
  const ctrs = splitSlashList(containerLabel);
  const refs = splitSlashList(customsBrokerRef);
  const taxMode = normalizeFreightTaxMode(currentTaxMode);
  const firstAmount =
    currentFreightNational !== '' && Number(currentFreightNational) > 0
      ? String(currentFreightNational)
      : '';

  if (ctrs.length === 3) {
    return [
      normalizeFreightLeg(
        {
          id: 'leg_1',
          label: 'Full (-00)',
          containers: `${ctrs[0]} / ${ctrs[1]}`,
          customsRef: refs[0] || '',
          amountSinIva: firstAmount,
          taxMode,
        },
        0
      ),
      normalizeFreightLeg(
        {
          id: 'leg_2',
          label: 'Sencillo (-01)',
          containers: ctrs[2],
          customsRef: refs[1] || '',
          amountSinIva: '',
          taxMode,
        },
        1
      ),
    ];
  }

  if (ctrs.length === 4) {
    return [
      normalizeFreightLeg(
        {
          id: 'leg_1',
          label: 'Full 1 (-00)',
          containers: `${ctrs[0]} / ${ctrs[1]}`,
          customsRef: refs[0] || '',
          amountSinIva: firstAmount,
          taxMode,
        },
        0
      ),
      normalizeFreightLeg(
        {
          id: 'leg_2',
          label: 'Full 2 (-01)',
          containers: `${ctrs[2]} / ${ctrs[3]}`,
          customsRef: refs[1] || '',
          amountSinIva: '',
          taxMode,
        },
        1
      ),
    ];
  }

  return [
    normalizeFreightLeg(
      {
        id: 'leg_1',
        label: 'Viaje 1 (-00)',
        containers: ctrs[0] || '',
        customsRef: refs[0] || '',
        amountSinIva: firstAmount,
        taxMode,
      },
      0
    ),
    normalizeFreightLeg(
      {
        id: 'leg_2',
        label: 'Viaje 2 (-01)',
        containers: ctrs.slice(1).join(' / '),
        customsRef: refs[1] || '',
        amountSinIva: '',
        taxMode,
      },
      1
    ),
  ];
}

/**
 * Builds the service_orders payload for a specific freight leg.
 */
export function buildFreightLegServiceOrderPayload(leg, index, totalLegs, ctx = {}) {
  const norm = normalizeFreightLeg(leg, index);
  const formattedOp = String(ctx.operationNumber || '').trim();
  const containersText = norm.containers || String(ctx.containerLabel || '').trim();
  const customsRefText = norm.customsRef || String(ctx.customsBrokerRef || '').trim();
  const legTag = norm.label
    ? `Viaje ${index + 1}/${totalLegs} (${norm.label})`
    : `Viaje ${index + 1}/${totalLegs}`;

  const baseDesc = `Flete contenedor ${containersText} — ${formattedOp}`.replace(/\s+/g, ' ').trim();
  const description = `${baseDesc} · ${legTag}`.replace(/\s+/g, ' ').trim();

  const poList = Array.isArray(ctx.poNumbers) ? ctx.poNumbers.filter(Boolean) : [];
  const refParts = [
    `Tramo: ${legTag}`,
    containersText && `Contenedor: ${containersText}`,
    ctx.pedimentoNumber && `Pedimento: ${ctx.pedimentoNumber}`,
    customsRefText && `Ref. Aduanal: ${customsRefText}`,
    formattedOp && `Operación: ${formattedOp}`,
    poList.length > 0 && `POs: ${poList.join(' / ')}`,
    ctx.destination && `Destino: ${ctx.destination}`,
  ].filter(Boolean);

  return {
    reception_id: ctx.receptionId,
    description,
    location: ctx.destination || '',
    reference_info: refParts.join(' | '),
    agreed_amount: computeFreightLegPayable(norm.amountSinIva, norm.taxMode),
    scheduled_date: ctx.receptionDate || null,
  };
}

/**
 * Reconciles freight legs parsed from notes with existing service_orders rows in DB
 * (used when opening an already-completed multi-leg reception).
 */
export function reconcileFreightLegsWithServiceOrders(parsedLegs = [], serviceOrders = []) {
  const orders = Array.isArray(serviceOrders) ? serviceOrders : [];
  if (Array.isArray(parsedLegs) && parsedLegs.length >= 2) {
    return parsedLegs.map((leg, idx) => {
      const matched =
        (leg.serviceOrderId && orders.find((o) => o.id === leg.serviceOrderId)) ||
        orders[idx] ||
        null;
      return {
        ...normalizeFreightLeg(leg, idx),
        serviceOrderId: matched?.id || leg.serviceOrderId || null,
      };
    });
  }

  // Fallback if reception already has >1 service_orders in DB even without notes tag
  if (orders.length > 1) {
    return orders.map((order, idx) => {
      const labelMatch = String(order.description || '').match(/\(([^)]+)\)\s*$/);
      return normalizeFreightLeg(
        {
          id: `leg_${idx + 1}`,
          serviceOrderId: order.id,
          label: labelMatch?.[1] || `Viaje ${idx + 1}`,
          amountSinIva: order.agreed_amount != null ? String(order.agreed_amount) : '',
          taxMode: 'sin_iva',
        },
        idx
      );
    });
  }

  return [];
}
