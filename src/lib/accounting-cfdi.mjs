import { normalizeCustomsNumber, formatSatPedimento } from './accounting-customs.mjs';

export const CFDI_PAGE_SIZE = 50;

export const CFDI_TYPES = [
  { code: 'I', label: 'I · Ingreso (Factura)' },
  { code: 'E', label: 'E · Egreso (Nota de crédito)' },
  { code: 'P', label: 'P · Pago (REP)' },
  { code: 'T', label: 'T · Traslado' },
];

export const CFDI_PAYMENT_METHODS = [
  { code: 'PUE', label: 'PUE · Pago en una sola exhibición' },
  { code: 'PPD', label: 'PPD · Pago en parcialidades o diferido' },
];

export const CFDI_PAYMENT_FORMS = [
  { code: '01', label: '01 · Efectivo' },
  { code: '02', label: '02 · Cheque nominativo' },
  { code: '03', label: '03 · Transferencia electrónica de fondos' },
  { code: '04', label: '04 · Tarjeta de crédito' },
  { code: '28', label: '28 · Tarjeta de débito' },
  { code: '99', label: '99 · Por definir' },
];

export const CFDI_USES = [
  { code: 'G01', label: 'G01 · Adquisición de mercancías' },
  { code: 'G03', label: 'G03 · Gastos en general' },
  { code: 'I01', label: 'I01 · Construcciones' },
  { code: 'I02', label: 'I02 · Mobiliario y equipo de oficina' },
  { code: 'S01', label: 'S01 · Sin efectos fiscales' },
  { code: 'CP01', label: 'CP01 · Pagos' },
];

export const CFDI_TAX_REGIMES = [
  { code: '601', label: '601 · General de Ley Personas Morales' },
  { code: '603', label: '603 · Personas Morales con Fines no Lucrativos' },
  { code: '605', label: '605 · Sueldos y Salarios' },
  { code: '606', label: '606 · Arrendamiento' },
  { code: '612', label: '612 · Personas Físicas con Actividades Empresariales' },
  { code: '616', label: '616 · Sin obligaciones fiscales' },
  { code: '621', label: '621 · Incorporación Fiscal' },
  { code: '625', label: '625 · Actividades Empresariales Plataformas Tecnológicas' },
  { code: '626', label: '626 · Régimen Simplificado de Confianza (RESICO)' },
];

export const CFDI_TAX_OBJECTS = [
  { code: '02', label: '02 · Sí objeto de impuesto' },
  { code: '01', label: '01 · No objeto de impuesto' },
  { code: '03', label: '03 · Sí objeto y no obligado al desglose' },
  { code: '04', label: '04 · Sí objeto y no causa impuesto' },
];

export const BILLING_IVA_RATE_OPTIONS = [
  { code: '0.16', label: 'IVA 16%' },
  { code: '0.08', label: 'IVA 8% (Frontera)' },
  { code: '0', label: 'Tasa 0%' },
  { code: 'exempt', label: 'Exento' },
];

export const BILLING_PROCEDENCIA_OPTIONS = [
  { code: 'imported', label: 'Importado (requiere pedimento)' },
  { code: 'national', label: 'Nacional (sin pedimento)' },
  { code: 'mixed', label: 'Mixto (por existencia/lote)' },
];

export const BILLING_CATALOG_BATCH_MAX = 500;

export const CFDI_STATUS_META = {
  draft: {
    code: 'draft',
    label: 'Borrador local',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  pending_pac: {
    code: 'pending_pac',
    label: 'Pendiente PAC (Reserva activa)',
    badge: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  uncertain_timeout: {
    code: 'uncertain_timeout',
    label: 'Incertidumbre PAC (Retenido)',
    badge: 'bg-orange-100 text-orange-950 border-orange-300',
  },
  valid: {
    code: 'valid',
    label: 'Vigente (TEST)',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  canceled: {
    code: 'canceled',
    label: 'Cancelado',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

export function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function validateRfc(raw) {
  const rfc = String(raw || '').trim().toUpperCase();
  if (!rfc) return { valid: false, rfc: '', error: 'El RFC es obligatorio.' };
  if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) {
    return { valid: false, rfc, error: 'Formato de RFC inválido (12 caracteres PM o 13 PF).' };
  }
  return { valid: true, rfc, error: null };
}

export function validateFiscalZip(raw) {
  const zip = String(raw || '').trim();
  if (!/^\d{5}$/.test(zip)) {
    return { valid: false, zip, error: 'El código postal fiscal debe tener exactamente 5 dígitos.' };
  }
  return { valid: true, zip, error: null };
}

export function validateCfdiClient(client = {}) {
  const errors = [];
  const rfcCheck = validateRfc(client.tax_id);
  if (!rfcCheck.valid) errors.push(rfcCheck.error);
  const legalName = String(client.legal_name || '').trim().toUpperCase();
  if (!legalName) errors.push('La razón social o nombre fiscal es obligatoria.');
  const taxSystem = String(client.tax_system || '').trim();
  if (!/^\d{3}$/.test(taxSystem)) errors.push('Selecciona un régimen fiscal SAT válido (3 dígitos).');
  const zipCheck = validateFiscalZip(client.zip);
  if (!zipCheck.valid) errors.push(zipCheck.error);
  const defaultUse = String(client.default_use || 'G03').trim().toUpperCase();
  const email = String(client.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push('El correo electrónico fiscal no tiene un formato válido.');
  }
  return {
    valid: errors.length === 0,
    errors,
    cleaned: {
      id: client.id || null,
      tax_id: rfcCheck.rfc,
      legal_name: legalName,
      tax_system: taxSystem,
      zip: zipCheck.zip,
      default_use: defaultUse,
      email,
    },
  };
}

export function validateCfdiSeries(series = {}) {
  const errors = [];
  const code = String(series.series || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{1,25}$/.test(code)) {
    errors.push('La serie debe contener entre 1 y 25 caracteres alfanuméricos, guion o guion bajo (ej. A, F, NC).');
  }
  const type = String(series.type || 'I').trim().toUpperCase();
  if (!CFDI_TYPES.some((t) => t.code === type)) {
    errors.push('Tipo de comprobante CFDI inválido.');
  }
  const nextFolio = Number(series.next_folio);
  if (!Number.isSafeInteger(nextFolio) || nextFolio < 1) {
    errors.push('El folio inicial/siguiente debe ser un entero mayor o igual a 1.');
  }
  const zipCheck = validateFiscalZip(series.expedition_zip);
  if (!zipCheck.valid) errors.push(`Lugar de expedición: ${zipCheck.error}`);

  return {
    valid: errors.length === 0,
    errors,
    cleaned: {
      id: series.id || null,
      series: code,
      type,
      next_folio: Number.isSafeInteger(nextFolio) ? nextFolio : 1,
      expedition_zip: zipCheck.zip,
      label: String(series.label || '').trim() || `Serie ${code}`,
      active: series.active !== false,
    },
  };
}

/**
 * Sorts eligible pedimento pools oldest-first (by date ascending, then id ascending)
 * for deterministic FIFO documentary assignment.
 * Documentary assignment is completely independent from weighted-average accounting cost.
 */
export function sortPedimentoPoolsFifo(pools = []) {
  return [...(pools || [])]
    .filter((p) => Number(p?.available ?? 0) > 0)
    .sort((a, b) => {
      const da = String(a?.date || '9999-12-31');
      const db = String(b?.date || '9999-12-31');
      if (da !== db) return da.localeCompare(db);
      return Number(a?.id || 0) - Number(b?.id || 0);
    });
}

/**
 * Auto-distributes requested integer quantity across eligible pools oldest-first (FIFO).
 * Returns map { [poolId]: assignedQty } and summary metrics.
 */
export function autoDistributePedimentosFifo(pools = [], requestedQty = 0) {
  const target = Number(requestedQty);
  const sorted = sortPedimentoPoolsFifo(pools);
  const map = {};
  if (!Number.isSafeInteger(target) || target <= 0) {
    return { allocationsById: map, assignedTotal: 0, pendingQty: Math.max(0, Number.isFinite(target) ? target : 0) };
  }
  let left = target;
  for (const pool of sorted) {
    const avail = Math.max(0, Math.floor(Number(pool.available || 0)));
    const take = Math.min(avail, left);
    if (take > 0) {
      map[String(pool.id)] = take;
      left -= take;
    }
  }
  return {
    allocationsById: map,
    assignedTotal: target - left,
    pendingQty: left,
  };
}

/**
 * Checks whether a single eligible pedimento covers 100% of the requested quantity,
 * enabling silent auto-assignment without forcing a picker dialog open.
 */
export function resolveSinglePedimentoAutoAssign(pools = [], requestedQty = 0) {
  const target = Number(requestedQty);
  const eligible = sortPedimentoPoolsFifo(pools);
  if (!Number.isSafeInteger(target) || target <= 0) {
    return { autoAssigned: false, allocations: [] };
  }
  if (eligible.length === 1 && Number(eligible[0].available || 0) >= target) {
    const only = eligible[0];
    return {
      autoAssigned: true,
      allocations: [
        {
          pool_id: only.id,
          number: normalizeCustomsNumber(only.number) || only.number,
          date: only.date || null,
          available: Number(only.available),
          qty: target,
        },
      ],
    };
  }
  return { autoAssigned: false, allocations: [] };
}

/**
 * Validates a manual, automatic, or mixed allocation map { [poolId]: qty } against
 * eligible pools and requested quantity.
 * Blocks negative values, non-integers, exceeding availability, or unbalanced totals.
 */
export function validatePedimentoAllocations(pools = [], allocationsById = {}, requestedQty = 0, options = {}) {
  const target = Number(requestedQty);
  const errors = [];
  if (!Number.isSafeInteger(target) || target <= 0) {
    return {
      valid: false,
      assignedTotal: 0,
      pendingQty: 0,
      overAssignedQty: 0,
      totalAvailable: 0,
      errors: ['La cantidad solicitada debe ser un entero mayor a 0.'],
      allocations: [],
    };
  }

  // Inherited remisión allocations are read-only and traceable: never deduct twice
  if (Array.isArray(options.inheritedAllocations) && options.inheritedAllocations.length > 0) {
    const inheritedTotal = options.inheritedAllocations.reduce((s, a) => s + Number(a.qty || 0), 0);
    const valid = inheritedTotal === target && options.inheritedAllocations.every(a =>
      Number.isSafeInteger(a.qty) && a.qty > 0 && normalizeCustomsNumber(a.number) && a.pool_id != null);
    return {
      valid,
      inherited: true,
      assignedTotal: inheritedTotal,
      pendingQty: Math.max(0, target - inheritedTotal),
      overAssignedQty: Math.max(0, inheritedTotal - target),
      totalAvailable: inheritedTotal,
      errors: valid ? [] : ['La asignación heredada de la remisión no coincide con la cantidad solicitada.'],
      allocations: options.inheritedAllocations.map((a) => ({
        ...a,
        number: normalizeCustomsNumber(a.number) || a.number,
        inherited_from_remision: true,
      })),
    };
  }

  const sorted = sortPedimentoPoolsFifo(pools);
  const totalAvailable = sorted.reduce((acc, p) => acc + Math.max(0, Math.floor(Number(p.available || 0))), 0);
  let assignedTotal = 0;
  const allocations = [];

  for (const pool of sorted) {
    const key = String(pool.id);
    const raw = allocationsById[key];
    if (raw === undefined || raw === null || raw === '') continue;
    const qty = Number(raw);
    const avail = Math.max(0, Math.floor(Number(pool.available || 0)));
    if (!Number.isSafeInteger(qty) || qty < 0) {
      errors.push(`Pedimento ${formatSatPedimento(pool.number)}: captura una cantidad entera mayor o igual a 0.`);
      continue;
    }
    if (qty > avail) {
      errors.push(
        `Pedimento ${formatSatPedimento(pool.number)}: la cantidad (${qty}) excede la disponibilidad (${avail}).`
      );
      continue;
    }
    if (qty > 0) {
      assignedTotal += qty;
      allocations.push({
        pool_id: pool.id,
        number: normalizeCustomsNumber(pool.number) || pool.number,
        date: pool.date || null,
        available: avail,
        qty,
      });
    }
  }

  const pendingQty = Math.max(0, target - assignedTotal);
  const overAssignedQty = Math.max(0, assignedTotal - target);

  if (overAssignedQty > 0) {
    errors.push(`Excediste la cantidad solicitada por ${overAssignedQty} unidad(es).`);
  } else if (pendingQty > 0) {
    errors.push(`Faltan ${pendingQty} unidad(es) por asignar para completar ${target}.`);
  }

  return {
    valid: errors.length === 0 && assignedTotal === target,
    inherited: false,
    assignedTotal,
    pendingQty,
    overAssignedQty,
    totalAvailable,
    errors,
    allocations,
  };
}

/**
 * Calculates CFDI 4.0 line amounts and taxes cleanly (2 decimals per SAT Anexo 20).
 * Supports both tax-exclusive prices (default) and IVA-inclusive gross prices (`tax_included: true`,
 * as stored in portal orders & POS counter_sales — never double-charges IVA!).
 */
export function calculateCfdiLine(line = {}) {
  const quantity = Math.max(0, Number(line.quantity || 0));
  const unitPrice = Math.max(0, Number(line.unit_price || 0));
  const rawGross = roundMoney(quantity * unitPrice);
  const discount = Math.min(rawGross, Math.max(0, roundMoney(line.discount || 0)));
  const taxObject = String(line.tax_object || '02');
  const ivaRate = taxObject === '02' && line.iva_rate !== 'exempt' ? Number(line.iva_rate ?? 0.16) : 0;
  const retIvaRate = taxObject === '02' ? Math.max(0, Number(line.ret_iva_rate || 0)) : 0;
  const retIsrRate = taxObject === '02' ? Math.max(0, Number(line.ret_isr_rate || 0)) : 0;

  let gross = rawGross;
  let taxBase = roundMoney(rawGross - discount);
  let ivaAmount = 0;

  if (line.tax_included === true && taxObject === '02' && line.iva_rate !== 'exempt' && ivaRate > 0) {
    const netInclusive = roundMoney(rawGross - discount);
    taxBase = roundMoney(netInclusive / (1 + ivaRate));
    ivaAmount = roundMoney(netInclusive - taxBase);
    gross = roundMoney(taxBase + discount);
  } else if (taxObject === '02' && line.iva_rate !== 'exempt') {
    ivaAmount = roundMoney(taxBase * ivaRate);
  }

  const retIvaAmount = roundMoney(taxBase * retIvaRate);
  const retIsrAmount = roundMoney(taxBase * retIsrRate);
  const total = roundMoney(taxBase + ivaAmount - retIvaAmount - retIsrAmount);
  const unitPriceNet =
    line.tax_included === true && quantity > 0
      ? Math.round((gross / quantity + Number.EPSILON) * 1e6) / 1e6
      : unitPrice;

  return {
    quantity,
    unit_price: unitPrice,
    unit_price_net: unitPriceNet,
    tax_included: Boolean(line.tax_included),
    gross,
    discount,
    tax_base: taxBase,
    tax_object: taxObject,
    iva_rate: line.iva_rate === 'exempt' ? 'exempt' : ivaRate,
    iva_amount: ivaAmount,
    ret_iva_rate: retIvaRate,
    ret_iva_amount: retIvaAmount,
    ret_isr_rate: retIsrRate,
    ret_isr_amount: retIsrAmount,
    total,
  };
}

export function calculateCfdiTotals(lines = []) {
  let subtotal = 0;
  let discount = 0;
  let taxBase = 0;
  let ivaTransferred = 0;
  let retIva = 0;
  let retIsr = 0;

  const computedLines = (lines || []).map((line) => {
    const calc = calculateCfdiLine(line);
    subtotal = roundMoney(subtotal + calc.gross);
    discount = roundMoney(discount + calc.discount);
    taxBase = roundMoney(taxBase + calc.tax_base);
    ivaTransferred = roundMoney(ivaTransferred + calc.iva_amount);
    retIva = roundMoney(retIva + calc.ret_iva_amount);
    retIsr = roundMoney(retIsr + calc.ret_isr_amount);
    return { ...line, calc };
  });

  const totalRetained = roundMoney(retIva + retIsr);
  const total = roundMoney(subtotal - discount + ivaTransferred - totalRetained);

  return {
    lines: computedLines,
    subtotal,
    discount,
    tax_base: taxBase,
    iva_transferred: ivaTransferred,
    ret_iva: retIva,
    ret_isr: retIsr,
    total_retained: totalRetained,
    total,
  };
}

/**
 * Validates the complete CFDI 4.0 draft and produces a Facturapi v2 compatible preview payload.
 * Never stamps directly from the browser.
 */
export function buildFacturapiDraftPayload({
  client,
  series,
  payment_method = 'PUE',
  payment_form = '03',
  use = 'G01',
  currency = 'MXN',
  exchange_rate = 1,
  export_code = '01',
  lines = [],
  availablePoolsBySku = {},
} = {}) {
  const errors = [];
  if (!client || !validateRfc(client.tax_id).valid) {
    errors.push('Selecciona un cliente con datos fiscales válidos (RFC, razón social, régimen y CP).');
  }
  if (!series || !series.series) {
    errors.push('Selecciona una serie y folio activos.');
  }
  if (payment_method === 'PPD' && payment_form !== '99') {
    errors.push('Para método PPD (Parcialidades o diferido), la forma de pago SAT debe ser 99 · Por definir.');
  }
  if (currency !== 'MXN' && (!Number.isFinite(Number(exchange_rate)) || Number(exchange_rate) <= 0)) {
    errors.push('Captura un tipo de cambio válido para moneda extranjera.');
  }
  if (!Array.isArray(lines) || lines.length === 0) {
    errors.push('Agrega al menos un concepto a la factura.');
  }

  const computed = calculateCfdiTotals(lines);
  const facturapiItems = [];
  const used = new Map();

  for (let i = 0; i < computed.lines.length; i += 1) {
    const line = computed.lines[i];
    const idx = i + 1;
    if (!String(line.description || '').trim()) {
      errors.push(`Concepto #${idx}: la descripción es obligatoria.`);
    }
    if (!/^\d{8}$/.test(String(line.product_key || '').trim())) {
      errors.push(`Concepto #${idx}: la clave SAT de producto/servicio debe tener 8 dígitos.`);
    }
    if (!String(line.unit_key || '').trim()) {
      errors.push(`Concepto #${idx}: la clave de unidad SAT es obligatoria.`);
    }
    if (!Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0) {
      errors.push(`Concepto #${idx}: la cantidad debe ser mayor a 0.`);
    }
    if (!Number.isFinite(Number(line.unit_price)) || Number(line.unit_price) < 0) {
      errors.push(`Concepto #${idx}: el precio unitario no puede ser negativo.`);
    }
    if (!['01', '02', '03'].includes(String(line.tax_object || ''))) {
      errors.push(`Concepto #${idx}: el objeto de impuesto SAT es obligatorio (no se infiere automáticamente).`);
    }
    if (String(line.tax_object || '') === '02' && line.iva_rate !== 'exempt' && !Number.isFinite(Number(line.iva_rate))) {
      errors.push(`Concepto #${idx}: la tasa de IVA es obligatoria.`);
    }
    if (line.pedimento_origin_missing) {
      errors.push(`Concepto #${idx}: falta confirmar la procedencia documental del producto (importado vs. nacional).`);
    }

    let formattedCustoms = [];
    if (line.requires_pedimento) {
      const pools = availablePoolsBySku[String(line.sku || '').toUpperCase()] || [];
      const check = validatePedimentoAllocations(pools, line.allocationsById || {}, Number(line.quantity), {
        inheritedAllocations: line.inheritedAllocations,
      });
      if (!check.valid) {
        errors.push(`Concepto #${idx} (${line.sku || line.description}): ${check.errors[0]}`);
      } else {
        // A pool may be shared across lines and colour variants. Inherited
        // reservations have already reduced available stock.
        for (const allocation of check.allocations) {
          if (allocation.inherited_from_remision) continue;
          const key = String(allocation.pool_id);
          const pool = pools.find(p => String(p.id) === key);
          const sum = (used.get(key) || 0) + allocation.qty;
          if (!pool || sum > Number(pool.available)) {
            errors.push(`Concepto #${idx}: la suma de las partidas excede el saldo del pedimento ${formatSatPedimento(allocation.number)}.`);
          }
          used.set(key, sum);
        }
        formattedCustoms = check.allocations.map((a) => ({
          pool_id: a.pool_id,
          pedimento: formatSatPedimento(a.number),
          qty: a.qty,
          inherited_from_remision: Boolean(a.inherited_from_remision),
        }));
      }
    }

    const taxes = [];
    if (line.calc.tax_object === '02') {
      if (line.calc.iva_rate === 'exempt') {
        taxes.push({ type: 'IVA', factor: 'Exento' });
      } else {
        taxes.push({ type: 'IVA', rate: line.calc.iva_rate, withholding: false });
      }
      if (line.calc.ret_iva_rate > 0) {
        taxes.push({ type: 'IVA', rate: line.calc.ret_iva_rate, withholding: true });
      }
      if (line.calc.ret_isr_rate > 0) {
        taxes.push({ type: 'ISR', rate: line.calc.ret_isr_rate, withholding: true });
      }
    }

    facturapiItems.push({
      quantity: line.calc.quantity,
      discount: line.calc.discount > 0 ? line.calc.discount : undefined,
      product: {
        sku: line.sku || undefined,
        description: String(line.description || '').trim().replace(/,+\s*$/, ''),
        product_key: String(line.product_key || '').trim(),
        unit_key: String(line.unit_key || '').trim(),
        price: line.calc.unit_price,
        price_net: line.calc.unit_price_net,
        tax_included: Boolean(line.tax_included),
        taxability: line.calc.tax_object,
        taxes,
      },
      customs_allocations: formattedCustoms,
      customs_keys: formattedCustoms.map((c) => c.pedimento),
      source_remision_folio: line.sourceRemisionFolio || '',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    totals: computed,
    payload: {
      environment: 'test_local_preview',
      type: series?.type || 'I',
      series: series?.series || '',
      folio_number: series?.next_folio || 1,
      payment_method,
      payment_form: payment_method === 'PPD' ? '99' : payment_form,
      use,
      currency,
      exchange: currency === 'MXN' ? 1 : Number(exchange_rate || 1),
      export: export_code,
      expedition_zip: series?.expedition_zip || '',
      customer: client
        ? {
            legal_name: client.legal_name,
            tax_id: client.tax_id,
            tax_system: client.tax_system,
            email: client.email || undefined,
            address: { zip: client.zip },
          }
        : null,
      items: facturapiItems,
    },
  };
}

/**
 * Computes summary indicators over a full history dataset without summing canceled invoices
 * or mixing currencies.
 */
export function summarizeCfdiHistory(records = []) {
  const byCurrency = new Map();
  let totalCount = 0;
  let validCount = 0;
  let draftCount = 0;
  let pendingPacCount = 0;
  let canceledCount = 0;

  for (const r of records || []) {
    totalCount += 1;
    if (r.status === 'valid') validCount += 1;
    else if (r.status === 'draft') draftCount += 1;
    else if (r.status === 'pending_pac' || r.status === 'uncertain_timeout') pendingPacCount += 1;
    else if (r.status === 'canceled') canceledCount += 1;

    if (r.status === 'valid') {
      const cur = String(r.currency || 'MXN').toUpperCase();
      if (!byCurrency.has(cur)) {
        byCurrency.set(cur, { currency: cur, count: 0, subtotal: 0, iva: 0, total: 0 });
      }
      const b = byCurrency.get(cur);
      b.count += 1;
      b.subtotal = roundMoney(b.subtotal + Number(r.subtotal || 0));
      b.iva = roundMoney(b.iva + Number(r.iva || 0));
      b.total = roundMoney(b.total + Number(r.total || 0));
    }
  }

  return {
    totalCount,
    validCount,
    draftCount,
    pendingPacCount,
    canceledCount,
    activeByCurrency: Array.from(byCurrency.values()).sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

/**
 * Strictly synthetic Facturación CFDI 4.0 preview data (ZERO real company RFCs, SKUs, clients or pedimentos).
 */
export function createSyntheticCfdiPreviewData() {
  const clients = [
    {
      id: 'cli-demo-1',
      tax_id: 'XAXX010101000',
      legal_name: 'PUBLICO EN GENERAL',
      tax_system: '616',
      zip: '64000',
      default_use: 'S01',
      email: 'facturacion@ejemplo.test',
    },
    {
      id: 'cli-demo-2',
      tax_id: 'AAA010101AAA',
      legal_name: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      tax_system: '601',
      zip: '25000',
      default_use: 'G01',
      email: 'cuentas@distribuidora-ejemplo.test',
    },
  ];

  const series = [
    {
      id: 'ser-demo-1',
      series: 'FT',
      type: 'I',
      next_folio: 1001,
      expedition_zip: '25000',
      label: 'Facturación Ingreso (TEST)',
      active: true,
    },
    {
      id: 'ser-demo-2',
      series: 'NCT',
      type: 'E',
      next_folio: 1,
      expedition_zip: '25000',
      label: 'Notas de Crédito (TEST)',
      active: true,
    },
  ];

  const products = [
    {
      sku: 'SKU-MULTI-01',
      description: 'Artículo importado demo (múltiples pedimentos)',
      product_key: '56101519',
      unit_key: 'H87',
      unit_label: 'Pieza',
      unit_price: 706.9,
      requires_pedimento: true,
      tax_object: '02',
      iva_rate: 0.16,
    },
    {
      sku: 'SKU-UNICO-02',
      description: 'Artículo importado demo (un solo pedimento suficiente)',
      product_key: '56101519',
      unit_key: 'H87',
      unit_label: 'Pieza',
      unit_price: 450.0,
      requires_pedimento: true,
      tax_object: '02',
      iva_rate: 0.16,
    },
    {
      sku: 'SRV-FLETE-01',
      description: 'Servicio nacional de logística y maniobra (sin pedimento)',
      product_key: '78101800',
      unit_key: 'E48',
      unit_label: 'Servicio',
      unit_price: 1200.0,
      requires_pedimento: false,
      tax_object: '02',
      iva_rate: 0.16,
    },
  ];

  const availablePoolsBySku = {
    'SKU-MULTI-01': [
      { id: 1, number: '261600000000011', date: '2026-05-18', available: 13, unit: 'PZA', sharedFamily: false },
      { id: 2, number: '265100000000012', date: '2026-06-16', available: 365, unit: 'PZA', sharedFamily: true, familyCode: 'FAM-DEMO' },
      { id: 3, number: '265100000000013', date: '2026-06-16', available: 770, unit: 'PZA', sharedFamily: false },
      { id: 4, number: '261600000000014', date: '2026-06-19', available: 1227, unit: 'PZA', sharedFamily: false },
    ],
    'SKU-UNICO-02': [
      { id: 5, number: '261600000000050', date: '2026-07-10', available: 500, unit: 'PZA', sharedFamily: false },
    ],
  };

  const history = [
    {
      id: 'cfdi-demo-1',
      series: 'FT',
      folio: 1000,
      type: 'I',
      uuid: '11111111-2222-3333-4444-555555555555',
      issued_at: '2026-12-30T18:10:00-06:00',
      customer_rfc: 'AAA010101AAA',
      customer_name: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      currency: 'MXN',
      subtotal: 70690.0,
      iva: 11310.4,
      total: 82000.4,
      status: 'valid',
      pedimento_count: 2,
      environment: 'test',
    },
    {
      id: 'cfdi-demo-2',
      series: 'FT',
      folio: 999,
      type: 'I',
      uuid: '66666666-7777-8888-9999-000000000000',
      issued_at: '2026-12-29T12:00:00-06:00',
      customer_rfc: 'XAXX010101000',
      customer_name: 'PUBLICO EN GENERAL',
      currency: 'MXN',
      subtotal: 1000.0,
      iva: 160.0,
      total: 1160.0,
      status: 'canceled',
      pedimento_count: 1,
      environment: 'test',
      is_global: true,
      global_period: '2026-12',
      included_tickets: [
        {
          id: 'pos-demo-hist-1',
          folio: 'POS-2026-0039',
          date: '2026-12-28',
          payment_form: '01',
          subtotal: 600.0,
          iva: 96.0,
          total: 696.0,
        },
        {
          id: 'pos-demo-hist-2',
          folio: 'POS-2026-0040',
          date: '2026-12-29',
          payment_form: '03',
          subtotal: 400.0,
          iva: 64.0,
          total: 464.0,
        },
      ],
    },
  ];

  return {
    synthetic: true,
    clients,
    series,
    products,
    availablePoolsBySku,
    history,
  };
}

export const BILLING_OPERATIONAL_STATUS_META = {
  preparing: { code: 'preparing', label: 'En preparación', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  picking: { code: 'picking', label: 'En surtido', badge: 'bg-sky-100 text-sky-900 border-sky-200' },
  fulfilled: { code: 'fulfilled', label: 'Surtido (sin entrega)', badge: 'bg-cyan-100 text-cyan-900 border-cyan-200' },
  closed: {code:'closed',label:'Cerrado',badge:'bg-emerald-100 text-emerald-800'},
  shipped: {code:'shipped',label:'Enviado',badge:'bg-sky-100 text-sky-800'},
  completed: {code:'completed',label:'Completado',badge:'bg-emerald-100 text-emerald-800'},
  delivered: { code: 'delivered', label: 'Entregado', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  canceled: { code: 'canceled', label: 'Cancelado', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  rejected: { code: 'rejected', label: 'Rechazado', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

export const BILLING_PAYMENT_STATUS_META = {
  unpaid: { code: 'unpaid', label: 'Sin pago', badge: 'bg-slate-100 text-slate-600 border-slate-200' },
  partial: { code: 'partial', label: 'Abono parcial', badge: 'bg-amber-100 text-amber-900 border-amber-200' },
  paid: { code: 'paid', label: 'Pagado', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
};

export const BILLING_INVOICE_STATUS_META = {
  external_invoiced: {code:'external_invoiced',label:'Externo · CONTPAQi',badge:'bg-indigo-50 text-indigo-800'},
  historical: { code: 'historical', label: 'Histórico (antes de corte)', badge: 'bg-purple-100 text-purple-900 border-purple-300' },
  preparing: { code: 'preparing', label: 'En preparación', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  review: { code: 'review', label: 'En revisión', badge: 'bg-rose-100 text-rose-900 border-rose-300' },
  pending: { code: 'pending', label: 'Pendiente', badge: 'bg-amber-100 text-amber-900 border-amber-300' },
  partial: { code: 'partial', label: 'Parcial', badge: 'bg-orange-100 text-orange-950 border-orange-300' },
  reserved: { code: 'reserved', label: 'Reservada', badge: 'bg-indigo-100 text-indigo-900 border-indigo-300' },
  invoiced: { code: 'invoiced', label: 'Facturada', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  unreconciled: { code: 'unreconciled', label: 'Sin cotejar', badge: 'bg-purple-100 text-purple-900 border-purple-300' },
  inconsistent: { code: 'inconsistent', label: 'Inconsistente', badge: 'bg-rose-100 text-rose-900 border-rose-300' },
  canceled: { code: 'canceled', label: 'Cancelada', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

export function isBillingRpcMissingError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('could not find the function') &&
    (msg.includes('billing_orders') ||
      msg.includes('billing_order') ||
      msg.includes('billing_prepare') ||
      msg.includes('billing_set_boundary'))
  );
}

export function generateBillingRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Builds clean p_filters JSONB for public.billing_orders, strictly omitting empty/ALL values
 * so PostgreSQL date/uuid casts never fail on empty strings.
 */
export function buildBillingOrdersFilters(filters = {}) {
  const out = {};
  if (filters.source_type && filters.source_type !== 'ALL') out.source_type = filters.source_type;
  if (filters.from && /^\d{4}-\d{2}-\d{2}$/.test(filters.from)) out.from = filters.from;
  if (filters.to && /^\d{4}-\d{2}-\d{2}$/.test(filters.to)) out.to = filters.to;
  if (filters.billing_status && filters.billing_status !== 'ALL') out.billing_status = filters.billing_status;
  if (filters.operational_status && filters.operational_status !== 'ALL') out.operational_status = filters.operational_status;
  if (filters.payment_status && filters.payment_status !== 'ALL') out.payment_status = filters.payment_status;
  if (filters.warehouse_id && filters.warehouse_id !== 'ALL') out.warehouse_id = filters.warehouse_id;
  if (filters.search && String(filters.search).trim()) out.search = String(filters.search).trim();
  return out;
}

/**
 * Validates SAT monthly global invoice parameters for billing_prepare(p_channel='global').
 */
export function validateGlobalBillingInfo(info = {}) {
  const periodicity = String(info?.periodicity || '04').trim();
  const months = String(info?.months || '').trim().padStart(2, '0');
  const yearNum = Number.parseInt(String(info?.year || ''), 10);
  if (periodicity !== '04') {
    return { valid: false, error: 'Solo se admite periodicidad mensual SAT (04) en esta fase.' };
  }
  if (!/^(0[1-9]|1[0-2])$/.test(months)) {
    return { valid: false, error: 'Selecciona un mes válido (01 a 12) para la Factura Global.' };
  }
  if (!Number.isSafeInteger(yearNum) || yearNum < 2020 || yearNum > 2099) {
    return { valid: false, error: 'Captura un año válido de 4 dígitos para la Factura Global.' };
  }
  return { valid: true, info: { periodicity: '04', months, year: yearNum }, error: null };
}

/**
 * Adapts a server row returned by billing_orders / billing_order (20261231055616) into the
 * normalized UI shape used by FacturacionRemisionesView and FacturacionCanalesView.
 */
export function normalizeServerBillingOrigin(row = {}, warehousesById = {}) {
  const status = row.billing_status || 'historical';
  const items = Array.isArray(row.items)
    ? row.items.map((it) => ({
        line_id: String(it.line_id),
        product_id: it.product_id || null,
        warehouse_id: it.warehouse_id || null,
        sku: it.sku || '',
        description: it.description || '',
        product_key: it.product_key || '',
        unit_key: it.unit_key || '',
        unit_label: it.unit_label || 'PZA',
        tax_object: it.tax_object || '02',
        iva_rate: it.iva_rate !== undefined ? it.iva_rate : 0.16,
        tax_included: it.tax_included !== false,
        original_qty: it.original_qty ?? it.quantity ?? null,
        fulfilled_qty: it.fulfilled_qty ?? null,
        delivered_qty: it.delivered_qty ?? null,
        eligible_qty: Object.hasOwn(it, 'pending_qty') ? it.original_qty : null,
        invoiced_qty: it.invoiced_qty ?? 0,
        reserved_qty: it.reserved_qty ?? 0,
        pending_qty: Object.hasOwn(it, 'pending_qty') ? it.pending_qty : null,
        unit_price: Number(it.unit_price ?? 0),
        requires_pedimento: it.requires_pedimento ?? false,
      }))
    : [];

  const firstWhId = items.find((i) => i.warehouse_id)?.warehouse_id || null;
  const warehouseName = firstWhId && warehousesById[firstWhId] ? warehousesById[firstWhId].name || firstWhId : '—';

  return {
    synthetic: false,
    source_type: row.source_type || 'order',
    pos_form: row.pos_form ?? null,
    channel: row.source_type === 'pos' ? 'pos' : 'orders',
    invoice_request_status: row.invoice_request?.status,
    clarification_reason: row.invoice_request?.reason,
    clarification_owner: row.invoice_request?.owner,
    invoice_request_revision: row.invoice_request?.revision || 0,
    order_id: row.source_id,
    source_id: row.source_id,
    order_folio: row.order_folio || String(row.source_id || '').slice(0, 8),
    date: row.day || (row.created_at ? String(row.created_at).slice(0, 10) : ''),
    created_at: row.created_at || null,
    warehouse: warehouseName,
    commercial_customer_id: row.commercial_customer_id || null,
    commercial_client: row.commercial_name || (row.source_type === 'pos' ? 'Venta Mostrador' : 'Cliente sin nombre'),
    fiscal_client_id: null,
    fiscal_receptor_label: 'Confirmar receptor fiscal al facturar',
    currency: row.currency || 'MXN',
    version: row.version || null,
    operational_status: row.operational_status || 'preparing',
    payment_status: row.payment_status || 'unpaid',
    billing_status: status === 'issued' ? 'invoiced' : status === 'external_contpaqi' ||
      (status === 'pending' && (row.external_invoiced === true || String(row.external_folio || '').trim()))
      ? 'external_invoiced' : status,
    total_amount: Number(row.gross ?? 0),
    pending_total: row.pending_total === undefined ? null : row.pending_total === null ? null : Number(row.pending_total),
    pending_units: row.pending_units === undefined ? null : row.pending_units === null ? null : Number(row.pending_units),
    paid_amount: row.payment_status === 'paid' ? Number(row.gross ?? 0) : 0,
    related_cfdi: row.related_cfdi || null,
    related_cfdis: Array.isArray(row.related_cfdis) ? row.related_cfdis : [],
    items,
  };
}

/**
 * Computes line pending quantity strictly without truncating fractions or silently clamping negatives:
 * pending_qty = eligible_qty - invoiced_qty - reserved_qty.
 * Returns { pendingQty: null | number, inconsistent: boolean, unknown: boolean }.
 */
export function computeBillingLinePending(item = {}) {
  if (item.eligible_qty === null || item.eligible_qty === undefined || item.pending_qty === null) {
    return { pendingQty: null, inconsistent: false, unknown: true };
  }
  const eligible = Number(item.eligible_qty);
  const invoiced = Number(item.invoiced_qty ?? 0);
  const reserved = Number(item.reserved_qty ?? 0);
  if (!Number.isFinite(eligible) || !Number.isFinite(invoiced) || !Number.isFinite(reserved)) {
    return { pendingQty: null, inconsistent: false, unknown: true };
  }
  const diff = Math.round((eligible - invoiced - reserved) * 1e6) / 1e6;
  if (diff < 0) {
    return { pendingQty: diff, inconsistent: true, unknown: false };
  }
  return { pendingQty: diff, inconsistent: false, unknown: false };
}

/**
 * Formats a billing pending quantity preserving unknown (null) and inconsistency (< 0) strictly.
 */
export function formatBillingPendingQty(val) {
  if (val === null || val === undefined) return 'Sin cotejar';
  const n = Number(val);
  if (!Number.isFinite(n)) return 'Sin cotejar';
  if (n < 0) return `Inconsistente (${n})`;
  return n.toLocaleString('es-MX', { maximumFractionDigits: 6 });
}

/**
 * Computes effective documentary availability per pool for a single line being edited,
 * subtracting allocations already assigned to the same pool_id on OTHER non-inherited lines.
 */
export function computeRemainingPoolsForLine(availablePoolsBySku = {}, sku = '', lines = [], excludeLineId = null) {
  const pools = availablePoolsBySku[String(sku || '').toUpperCase()] || [];
  const usedElsewhere = new Map();
  for (const line of lines || []) {
    if (!line || line.id === excludeLineId || !line.requires_pedimento || line.inheritedAllocations) continue;
    for (const [poolId, rawQty] of Object.entries(line.allocationsById || {})) {
      const q = Number(rawQty || 0);
      if (Number.isSafeInteger(q) && q > 0) {
        usedElsewhere.set(String(poolId), (usedElsewhere.get(String(poolId)) || 0) + q);
      }
    }
  }
  return pools.map((p) => {
    const taken = usedElsewhere.get(String(p.id)) || 0;
    return {
      ...p,
      available: Math.max(0, Math.floor(Number(p.available || 0)) - taken),
      usedElsewhere: taken,
    };
  });
}

/**
 * Summarizes the Remisiones queue over the full filtered dataset (mirrors PostgreSQL server KPIs).
 * Strictly excludes unreconciled / unknown rows from confirmed pending totals and tracks them separately,
 * and separates confirmed amounts by currency.
 */
export function summarizeRemisionesQueue(remisiones = []) {
  let totalCount = 0;
  let pendingCount = 0;
  let partialCount = 0;
  let invoicedCount = 0;
  let unreconciledCount = 0;
  let inconsistentCount = 0;
  let pendingUnits = 0;
  let pendingAmount = 0;
  const pendingByCurrency = new Map();

  for (const r of remisiones || []) {
    totalCount += 1;
    const hasUnknownItem = (r.items || []).some((it) => computeBillingLinePending(it).unknown);
    const hasInconsistentItem = (r.items || []).some((it) => computeBillingLinePending(it).inconsistent);

    if (r.billing_status === 'inconsistent' || hasInconsistentItem) {
      inconsistentCount += 1;
      continue;
    }
    if (r.billing_status === 'unreconciled' || hasUnknownItem || r.pending_total === null) {
      unreconciledCount += 1;
      continue;
    }

    if (r.billing_status === 'pending') pendingCount += 1;
    else if (r.billing_status === 'partial') partialCount += 1;
    else if (r.billing_status === 'invoiced') invoicedCount += 1;

    if (r.billing_status === 'pending' || r.billing_status === 'partial') {
      const linePendingUnits = (r.items || []).reduce((s, it) => {
        const p = computeBillingLinePending(it);
        return s + (p.pendingQty && p.pendingQty > 0 ? p.pendingQty : 0);
      }, 0);
      pendingUnits += linePendingUnits;
      const amt = Number(r.pending_total || 0);
      pendingAmount = roundMoney(pendingAmount + amt);
      const cur = String(r.currency || 'MXN').toUpperCase();
      pendingByCurrency.set(cur, roundMoney((pendingByCurrency.get(cur) || 0) + amt));
    }
  }

  return {
    totalCount,
    pendingCount,
    partialCount,
    invoicedCount,
    unreconciledCount,
    inconsistentCount,
    pendingUnits,
    pendingAmount,
    pendingByCurrency: Array.from(pendingByCurrency.entries())
      .map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

/**
 * Validates whether a set of selected remisiones can be prepared/consolidated into a single CFDI.
 * Enforces:
 * - No canceled, rejected, unreconciled (unknown qty), or inconsistent (< 0) orders
 * - Same channel/origin (never mix orders, POS, PRO)
 * - Same currency and tax treatment
 * - Compatible final fiscal receptor: NEVER silently substitutes different confirmed receptors!
 *   If receptors differ or are missing, requires explicit confirmed targetReceiverId.
 */
export function validateRemisionesConsolidation(selected = [], options = {}) {
  if (!Array.isArray(selected) || selected.length === 0) {
    return { valid: false, error: 'Selecciona al menos una remisión con partidas pendientes.' };
  }
  const currencies = new Set();
  const channels = new Set();
  const treatments = new Set();
  const suggestedReceivers = new Set();
  let hasUnassignedReceiver = false;

  for (const r of selected) {
    if (
      r.operational_status === 'canceled' ||
      r.operational_status === 'rejected' ||
      r.billing_status === 'canceled'
    ) {
      return { valid: false, error: `La remisión ${r.order_folio} está cancelada o rechazada.` };
    }
    if (r.billing_status === 'unreconciled' || r.pending_total === null) {
      return {
        valid: false,
        error: `La remisión ${r.order_folio} está sin cotejar (histórico o saldo desconocido). No se puede asumir pendiente.`,
      };
    }

    let orderPendingTotal = 0;
    const hasLoadedItems = Array.isArray(r.items) && r.items.length > 0;
    if (hasLoadedItems) {
      for (const it of r.items) {
        const p = computeBillingLinePending(it);
        if (p.unknown) {
          return {
            valid: false,
            error: `La remisión ${r.order_folio} (${it.sku}) tiene cantidad pendiente desconocida / sin cotejar.`,
          };
        }
        if (p.inconsistent) {
          return {
            valid: false,
            error: `La remisión ${r.order_folio} (${it.sku}) presenta inconsistencia negativa (${p.pendingQty}).`,
          };
        }
        orderPendingTotal += p.pendingQty;
      }
    } else if (!r.synthetic && Number.isFinite(Number(r.pending_units))) {
      // Server summary rows from billing_orders omit `items` until hydrated by billing_order()
      orderPendingTotal = Number(r.pending_units);
    }

    if (orderPendingTotal <= 0) {
      return { valid: false, error: `La remisión ${r.order_folio} no tiene unidades pendientes por facturar.` };
    }

    currencies.add(String(r.currency || 'MXN').toUpperCase());
    channels.add(String(r.channel || 'orders'));
    treatments.add(String(r.tax_treatment || 'standard'));

    if (r.fiscal_client_id) {
      suggestedReceivers.add(String(r.fiscal_client_id));
    } else {
      hasUnassignedReceiver = true;
    }
  }

  if (channels.size > 1) {
    return { valid: false, error: 'No se pueden consolidar documentos de canales u orígenes distintos en un mismo CFDI.' };
  }
  if (currencies.size > 1) {
    return { valid: false, error: 'No se pueden consolidar remisiones de distintas monedas en un mismo CFDI.' };
  }
  if (treatments.size > 1) {
    return { valid: false, error: 'No se pueden consolidar remisiones con tratamientos fiscales incompatibles.' };
  }

  const explicitReceiver = options?.targetReceiverId ? String(options.targetReceiverId) : null;
  if (!explicitReceiver && suggestedReceivers.size > 1) {
    return {
      valid: false,
      requiresReceiverConfirmation: true,
      error: 'Las remisiones seleccionadas tienen receptores fiscales distintos. No se sustituyen en silencio; elige un receptor final compatible o factúralas por separado.',
    };
  }
  if (!explicitReceiver && hasUnassignedReceiver && suggestedReceivers.size > 0 && selected.length > 1) {
    return {
      valid: false,
      requiresReceiverConfirmation: true,
      error: 'Una o más remisiones seleccionadas no tienen receptor fiscal asignado. Confirma explícitamente el receptor final antes de consolidar.',
    };
  }

  const resolvedReceiverId =
    explicitReceiver || (suggestedReceivers.size === 1 && !hasUnassignedReceiver ? [...suggestedReceivers][0] : null);

  return {
    valid: true,
    currency: [...currencies][0] || 'MXN',
    channel: [...channels][0] || 'orders',
    resolvedReceiverId,
    requiresExplicitReceiverSelection: !resolvedReceiverId,
    error: null,
  };
}

/**
 * DEMO / PREVIEW ONLY helper (keep outside real stamping until server billing_prepare RPC is connected).
 * Converts 1 or N remisiones into draft lines AND an explicit billing_prepare p_sources payload:
 * - Strictly preserves original quantities WITHOUT silent Math.floor / Math.min truncation.
 * - Rejects fractions when integer required, rejects qty > pending_qty, rejects unknown/negative pending_qty.
 * - NEVER invents fallback SAT product_key, unit_key, tax_object, iva_rate, or requires_pedimento!
 * - In explicit partial mode (`explicitOnly: true`), omitted lines contribute 0.
 */
export function buildDraftLinesFromRemisiones(
  selected = [],
  qtyOverridesByLineKey = {},
  availablePoolsBySku = {},
  options = {}
) {
  const built = [];
  const sources = [];
  const errors = [];
  const consumedByPool = new Map();
  const explicitOnly = Boolean(options?.explicitOnly);

  for (const rem of selected || []) {
    for (const item of rem.items || []) {
      const pendingCheck = computeBillingLinePending(item);
      if (pendingCheck.unknown) {
        errors.push(`${rem.order_folio} (${item.sku}): cantidad pendiente sin cotejar (desconocida).`);
        continue;
      }
      if (pendingCheck.inconsistent) {
        errors.push(`${rem.order_folio} (${item.sku}): saldo pendiente inconsistente (${pendingCheck.pendingQty}).`);
        continue;
      }
      const pendingQty = pendingCheck.pendingQty;
      if (pendingQty <= 0) continue;

      const lineKey = `${rem.order_id}::${item.line_id}`;
      const hasOverride = Object.hasOwn(qtyOverridesByLineKey || {}, lineKey);
      if (explicitOnly && !hasOverride) continue;

      const rawRequested = hasOverride ? qtyOverridesByLineKey[lineKey] : pendingQty;
      if (rawRequested === '' || rawRequested === null || rawRequested === undefined) {
        if (explicitOnly) continue;
        errors.push(`${rem.order_folio} (${item.sku}): captura una cantidad válida.`);
        continue;
      }

      const requested = Number(rawRequested);
      if (!Number.isFinite(requested) || requested < 0) {
        errors.push(`${rem.order_folio} (${item.sku}): la cantidad solicitada (${rawRequested}) no es válida.`);
        continue;
      }
      if (requested === 0) continue;

      // Preserve original precision: never truncate fractions silently; documentary pedimento items require integers
      if (item.requires_pedimento && !Number.isSafeInteger(requested)) {
        errors.push(
          `${rem.order_folio} (${item.sku}): la cantidad (${rawRequested}) contiene fracción y no se trunca automáticamente.`
        );
        continue;
      }
      if (requested > pendingQty) {
        errors.push(
          `${rem.order_folio} (${item.sku}): la cantidad solicitada (${requested}) excede el saldo pendiente (${pendingQty}).`
        );
        continue;
      }

      const skuKey = String(item.sku || '').toUpperCase();
      const rawPools = availablePoolsBySku[skuKey] || [];
      const effectivePools = rawPools.map((p) => ({
        ...p,
        available: Math.max(0, Math.floor(Number(p.available || 0)) - (consumedByPool.get(String(p.id)) || 0)),
      }));

      let allocationsById = {};
      let autoAssignedSingle = false;
      let allocationMode = 'manual';

      if (item.requires_pedimento === true) {
        const allHaveDates = effectivePools.length > 0 && effectivePools.every((p) => Boolean(p.date));
        const single = resolveSinglePedimentoAutoAssign(effectivePools, requested);
        if (allHaveDates && single.autoAssigned) {
          const pid = String(single.allocations[0].pool_id);
          allocationsById = { [pid]: requested };
          consumedByPool.set(pid, (consumedByPool.get(pid) || 0) + requested);
          autoAssignedSingle = true;
          allocationMode = 'auto';
        } else if (allHaveDates) {
          const fifo = autoDistributePedimentosFifo(effectivePools, requested);
          allocationsById = fifo.allocationsById;
          for (const [pid, qty] of Object.entries(allocationsById)) {
            consumedByPool.set(pid, (consumedByPool.get(pid) || 0) + Number(qty || 0));
          }
          allocationMode = 'mixed';
        } else {
          // Entrega 04: no confirmed documentary date -> prefer manual selection, never assume FIFO by ID
          allocationsById = {};
          allocationMode = 'manual';
        }
      }

      // Preserve exact source fiscal metadata (null/'' if missing — never invent SAT keys or tax rates!)
      const resolvedSourceId = rem.source_id || rem.order_id;
      built.push({
        id: `from-${rem.order_id}-${item.line_id}`,
        product_id: item.product_id || null,
        sku: item.sku ?? '',
        description: item.description ?? '',
        product_key: item.product_key ?? '',
        unit_key: item.unit_key ?? '',
        unit_label: item.unit_label ?? '',
        quantity: requested,
        max_billable_qty: pendingQty,
        unit_price: item.unit_price ?? 0,
        discount: item.discount ?? 0,
        tax_included: Boolean(item.tax_included),
        tax_object: item.tax_object ?? '',
        iva_rate: item.iva_rate !== undefined ? item.iva_rate : null,
        ret_iva_rate: item.ret_iva_rate ?? 0,
        ret_isr_rate: item.ret_isr_rate ?? 0,
        procedencia: item.procedencia || (item.requires_pedimento === true ? 'imported' : item.requires_pedimento === false ? 'national' : null),
        requires_pedimento: item.requires_pedimento === true,
        pedimento_origin_missing: item.requires_pedimento === null || item.requires_pedimento === undefined,
        allocationsById,
        allocationMode,
        autoAssignedSingle,
        inheritedAllocations: null,
        sourceRemisionFolio: rem.order_folio,
        sourceType: rem.source_type || (rem.channel === 'pos' ? 'pos' : 'order'),
        source_id: resolvedSourceId,
        line_id: String(item.line_id),
        source_line_key: `${resolvedSourceId}::${item.line_id}`,
        sourceOrderId: rem.order_id,
        sourceLineId: item.line_id,
        sourceVersion: rem.version ?? null,
      });

      sources.push({
        source_type: rem.source_type || (rem.channel === 'pos' ? 'pos' : 'order'),
        source_id: rem.source_id || rem.order_id,
        order_id: rem.order_id,
        line_id: String(item.line_id),
        version: rem.version ?? null,
        qty: requested,
      });
    }
  }

  return {
    valid: errors.length === 0 && built.length > 0,
    errors: errors.length > 0 ? errors : built.length === 0 ? ['No se seleccionaron partidas con cantidad > 0.'] : [],
    lines: built,
    sources,
  };
}

/**
 * Strictly synthetic Billing Center preview data (Remisiones, Mostrador POS, Consignación PRO, PPD pending REP).
 * ZERO real company RFCs, SKUs, names, or pedimentos.
 * Marked synthetic: true so simulated order links are never rendered as live navigation routes.
 */
export function createSyntheticBillingCenterData() {
  const remisiones = [
    {
      synthetic: true,
      channel: 'orders',
      tax_treatment: 'standard',
      version: 3,
      order_id: 'ord-demo-101',
      order_folio: 'ORD-DEMO-101',
      date: '2026-12-30',
      warehouse: 'Bodega Central A',
      commercial_client: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      fiscal_client_id: 'cli-demo-2',
      fiscal_receptor_label: 'Sugerido: DISTRIBUIDORA EJEMPLO DEL NORTE (AAA010101AAA)',
      currency: 'MXN',
      operational_status: 'delivered',
      payment_status: 'paid',
      billing_status: 'pending',
      total_amount: 82000.4,
      pending_total: 82000.4,
      paid_amount: 82000.4,
      related_cfdis: [],
      items: [
        {
          line_id: 'ol-101-1',
          sku: 'SKU-MULTI-01',
          description: 'Artículo importado demo (múltiples pedimentos)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          original_qty: 100,
          fulfilled_qty: 100,
          delivered_qty: 100,
          eligible_qty: 100,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 100,
          unit_price: 706.9,
          requires_pedimento: true,
          reason: null,
        },
      ],
    },
    {
      synthetic: true,
      channel: 'orders',
      tax_treatment: 'standard',
      version: 5,
      order_id: 'ord-demo-102',
      order_folio: 'ORD-DEMO-102',
      date: '2026-12-30',
      warehouse: 'Bodega Central A',
      commercial_client: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      fiscal_client_id: 'cli-demo-2',
      fiscal_receptor_label: 'Sugerido: DISTRIBUIDORA EJEMPLO DEL NORTE (AAA010101AAA)',
      currency: 'MXN',
      operational_status: 'delivered',
      payment_status: 'partial',
      billing_status: 'partial',
      total_amount: 410002.0,
      pending_total: 246001.2,
      paid_amount: 200000.0,
      related_cfdis: [{ series: 'FT', folio: 998, status: 'valid', total: 164000.8 }],
      items: [
        {
          line_id: 'ol-102-1',
          sku: 'SKU-MULTI-01',
          description: 'Artículo importado demo (múltiples pedimentos)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          original_qty: 500,
          fulfilled_qty: 500,
          delivered_qty: 500,
          eligible_qty: 500,
          invoiced_qty: 200,
          reserved_qty: 0,
          pending_qty: 300,
          unit_price: 706.9,
          requires_pedimento: true,
          reason: null,
        },
      ],
    },
    {
      synthetic: true,
      channel: 'orders',
      tax_treatment: 'standard',
      version: 2,
      order_id: 'ord-demo-103',
      order_folio: 'ORD-DEMO-103',
      date: '2026-12-29',
      warehouse: 'Bodega Central B',
      commercial_client: 'DIRECCION · VENTA MAYORISTA UNICA OCASION',
      fiscal_client_id: null,
      fiscal_receptor_label: 'Sin receptor asignado (elegir RFC final explícitamente)',
      currency: 'MXN',
      operational_status: 'delivered',
      payment_status: 'paid',
      billing_status: 'pending',
      total_amount: 26100.0,
      pending_total: 26100.0,
      paid_amount: 26100.0,
      related_cfdis: [],
      items: [
        {
          line_id: 'ol-103-1',
          sku: 'SKU-UNICO-02',
          description: 'Artículo importado demo (un solo pedimento suficiente)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          original_qty: 50,
          fulfilled_qty: 50,
          delivered_qty: 50,
          eligible_qty: 50,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 50,
          unit_price: 450.0,
          requires_pedimento: true,
          reason: null,
        },
      ],
    },
    {
      synthetic: true,
      channel: 'orders',
      tax_treatment: 'standard',
      version: 4,
      order_id: 'ord-demo-104',
      order_folio: 'ORD-DEMO-104',
      date: '2026-12-28',
      warehouse: 'Bodega Central A',
      commercial_client: 'CLIENTE COMERCIAL DEMO C',
      fiscal_client_id: 'cli-demo-2',
      fiscal_receptor_label: 'Sugerido: DISTRIBUIDORA EJEMPLO DEL NORTE (AAA010101AAA)',
      currency: 'MXN',
      operational_status: 'delivered',
      payment_status: 'paid',
      billing_status: 'invoiced',
      total_amount: 1392.0,
      pending_total: 0,
      paid_amount: 1392.0,
      related_cfdis: [{ series: 'FT', folio: 1000, status: 'valid', total: 1392.0 }],
      items: [
        {
          line_id: 'ol-104-1',
          sku: 'SRV-FLETE-01',
          description: 'Servicio nacional de logística y maniobra (sin pedimento)',
          product_key: '78101800',
          unit_key: 'E48',
          unit_label: 'SRV',
          tax_object: '02',
          iva_rate: 0.16,
          original_qty: 1,
          fulfilled_qty: 1,
          delivered_qty: 1,
          eligible_qty: 1,
          invoiced_qty: 1,
          reserved_qty: 0,
          pending_qty: 0,
          unit_price: 1200.0,
          requires_pedimento: false,
          reason: null,
        },
      ],
    },
    {
      synthetic: true,
      channel: 'orders',
      tax_treatment: 'standard',
      version: 1,
      order_id: 'ord-demo-105',
      order_folio: 'ORD-DEMO-105',
      date: '2026-12-30',
      warehouse: 'Bodega Central B',
      commercial_client: 'CLIENTE EN PREPARACION DEMO',
      fiscal_client_id: null,
      fiscal_receptor_label: 'Sin receptor asignado',
      currency: 'MXN',
      operational_status: 'fulfilled',
      payment_status: 'unpaid',
      billing_status: 'pending',
      total_amount: 10440.0,
      pending_total: 10440.0,
      paid_amount: 0,
      related_cfdis: [],
      items: [
        {
          line_id: 'ol-105-1',
          sku: 'SKU-UNICO-02',
          description: 'Artículo importado demo (un solo pedimento suficiente)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          original_qty: 20,
          fulfilled_qty: 20,
          delivered_qty: 0,
          eligible_qty: 20,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 20,
          unit_price: 450.0,
          requires_pedimento: true,
          reason: null,
        },
      ],
    },
    {
      synthetic: true,
      channel: 'orders',
      tax_treatment: 'standard',
      version: 1,
      order_id: 'ord-demo-106',
      order_folio: 'ORD-HIST-099',
      date: '2026-10-15',
      warehouse: 'Bodega Central A',
      commercial_client: 'PEDIDO HISTORICO ANTERIOR AL CORTE',
      fiscal_client_id: null,
      fiscal_receptor_label: 'Sin cotejar contra CFDI histórico',
      currency: 'MXN',
      operational_status: 'delivered',
      payment_status: 'paid',
      billing_status: 'unreconciled',
      total_amount: 58000.0,
      pending_total: null,
      paid_amount: 58000.0,
      related_cfdis: [],
      items: [
        {
          line_id: 'ol-106-1',
          sku: 'SKU-MULTI-01',
          description: 'Artículo importado demo (múltiples pedimentos)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          original_qty: 70,
          fulfilled_qty: 70,
          delivered_qty: 70,
          eligible_qty: null,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: null,
          unit_price: 706.9,
          requires_pedimento: true,
          reason: 'historical_unverified',
        },
      ],
    },
  ];

  const posTickets = [
    {
      synthetic: true,
      channel: 'pos',
      version: 1,
      id: 'pos-demo-1',
      folio: 'POS-2026-0041',
      date: '2026-12-30',
      payment_form: '01',
      customer_label: 'Venta Mostrador General',
      units: 5,
      subtotal: 2250.0,
      iva: 360.0,
      total: 2610.0,
      billing_status: 'pending',
      items: [
        {
          line_id: 'pos-l-1',
          sku: 'SKU-UNICO-02',
          description: 'Artículo importado demo (un solo pedimento suficiente)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          eligible_qty: 5,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 5,
          unit_price: 450.0,
          requires_pedimento: true,
        },
      ],
    },
    {
      synthetic: true,
      channel: 'pos',
      version: 1,
      id: 'pos-demo-2',
      folio: 'POS-2026-0042',
      date: '2026-12-30',
      payment_form: '03',
      customer_label: 'Venta Mostrador Transferencia',
      units: 2,
      subtotal: 1413.8,
      iva: 226.21,
      total: 1640.01,
      billing_status: 'pending',
      items: [
        {
          line_id: 'pos-l-2',
          sku: 'SKU-MULTI-01',
          description: 'Artículo importado demo (múltiples pedimentos)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          eligible_qty: 2,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 2,
          unit_price: 706.9,
          requires_pedimento: true,
        },
      ],
    },
  ];

  const proConsignment = [
    {
      synthetic: true,
      channel: 'pro',
      version: 1,
      id: 'pro-demo-1',
      distributor_name: 'DISTRIBUIDOR PRO DEMO NORTE',
      warehouse: 'Bodega PRO Demo 1',
      period: '2026-12',
      fiscal_client_id: 'cli-demo-2',
      consignment_inventory_units: 420,
      commercial_control_balance: 315000.0,
      sold_by_pro_units: 40,
      sold_by_pro_amount: 32800.16,
      collected_amount: 25000.0,
      pending_invoice_units: 40,
      pending_invoice_amount: 32800.16,
      invoiced_units: 0,
      items: [
        {
          line_id: 'pro-l-1',
          sku: 'SKU-MULTI-01',
          description: 'Artículo importado demo (múltiples pedimentos)',
          product_key: '56101519',
          unit_key: 'H87',
          unit_label: 'PZA',
          tax_object: '02',
          iva_rate: 0.16,
          eligible_qty: 40,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 40,
          unit_price: 706.9,
          requires_pedimento: true,
        },
      ],
    },
  ];

  const ppdPendingRep = [
    {
      id: 'ppd-demo-1',
      series: 'FT',
      folio: 998,
      uuid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      issued_at: '2026-12-20',
      customer_rfc: 'AAA010101AAA',
      customer_name: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      invoice_total: 164000.8,
      paid_uncomplemented: 80000.0,
      remaining_balance: 84000.8,
      currency: 'MXN',
      partiality_number: 1,
    },
  ];

  return {
    synthetic: true,
    remisiones,
    posTickets,
    proConsignment,
    ppdPendingRep,
  };
}

// ============================================================================
// Entrega 03 — Catálogos Fiscales Persistentes (billing_catalog / save / hint)
// ============================================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAT_PRODUCT_KEY_RE = /^\d{8}$/;
const SAT_UNIT_KEY_RE = /^[A-Z0-9]{2,3}$/;
const ALLOWED_TAX_OBJECTS = new Set(['01', '02', '03', '04']);
const ALLOWED_IVA_RATES = new Set(['0', '0.08', '0.16', 'exempt']);
const ALLOWED_PROCEDENCIAS = new Set(['national', 'imported', 'mixed']);

export function isBillingCatalogRpcMissingError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('could not find the function') &&
    (msg.includes('billing_catalog') ||
      msg.includes('billing_catalog_save') ||
      msg.includes('billing_profile_hint'))
  );
}

/**
 * Builds clean p_filters JSONB for public.billing_catalog, strictly omitting
 * empty strings so PostgreSQL UUID casts never fail on "".
 */
export function buildBillingCatalogFilters(kind = 'products', filters = {}) {
  const out = {};
  const id = String(filters?.id || '').trim();
  if (id && UUID_RE.test(id)) out.id = id;
  const search = String(filters?.search || '').trim();
  if (search) out.search = search;
  if (kind === 'products' && filters?.pending === true) {
    out.pending = true;
  }
  if (kind === 'clients') {
    const profileId = String(filters?.profile_id || '').trim();
    if (profileId && UUID_RE.test(profileId)) out.profile_id = profileId;
  }
  return out;
}

export function normalizeBillingIvaRate(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === '0' || s === '0.0' || s === '0.00') return '0';
  if (s === '0.08' || s === '8' || s === '8%') return '0.08';
  if (s === '0.16' || s === '16' || s === '16%') return '0.16';
  if (s === 'exempt' || s === 'exento') return 'exempt';
  return s;
}

export function normalizeBillingProductRow(row = {}) {
  const taxObject = row.tax_object ? String(row.tax_object).trim() : null;
  const ivaRate = taxObject === '02' ? normalizeBillingIvaRate(row.iva_rate) : null;
  const productKey = row.product_key ? String(row.product_key).trim() : null;
  const unitKey = row.unit_key ? String(row.unit_key).trim().toUpperCase() : null;
  const procedencia = row.procedencia ? String(row.procedencia).trim().toLowerCase() : null;
  const ready =
    typeof row.ready === 'boolean'
      ? row.ready
      : Boolean(productKey && unitKey && procedencia && taxObject && (taxObject !== '02' || ivaRate !== null));
  return {
    id: row.id || '',
    sku: row.sku || '',
    name: row.name || '',
    product_key: productKey,
    unit_key: unitKey,
    tax_object: taxObject,
    iva_rate: ivaRate,
    procedencia,
    ready,
    revision: Number.isSafeInteger(Number(row.revision)) ? Number(row.revision) : 0,
  };
}

export function normalizeBillingClientRow(row = {}) {
  const rfc = String(row.rfc ?? row.tax_id ?? '').trim().toUpperCase();
  const legalName = String(row.legal_name || '').trim();
  const taxRegime = String(row.tax_regime ?? row.tax_system ?? '').trim();
  const zipCode = String(row.zip_code ?? row.zip ?? '').trim();
  const email = row.email ? String(row.email).trim() : '';
  return {
    id: row.id || '',
    profile_id: row.profile_id || null,
    rfc,
    tax_id: rfc,
    legal_name: legalName,
    tax_regime: taxRegime,
    tax_system: taxRegime,
    zip_code: zipCode,
    zip: zipCode,
    default_use: row.default_use || (rfc === 'XAXX010101000' ? 'S01' : 'G01'),
    email,
    revision: Number.isSafeInteger(Number(row.revision)) ? Number(row.revision) : 0,
  };
}

export function normalizeBillingSeriesRow(row = {}) {
  const series = String(row.series || '').trim().toUpperCase();
  const kind = String(row.kind ?? row.type ?? 'I').trim().toUpperCase();
  const zipCode = String(row.zip_code ?? row.expedition_zip ?? '').trim();
  const nextFolio = Number(row.next_folio ?? 1);
  return {
    id: row.id || '',
    series,
    kind,
    type: kind,
    next_folio: Number.isSafeInteger(nextFolio) && nextFolio >= 1 ? nextFolio : 1,
    zip_code: zipCode,
    expedition_zip: zipCode,
    active: row.active !== false,
    label: row.label || `Serie ${series} (${kind})`,
    revision: Number.isSafeInteger(Number(row.revision)) ? Number(row.revision) : 0,
  };
}

/**
 * Validates and builds a single row for public.billing_catalog_save('products', [...]).
 * - When `keyOnly: true` (CONTPAQi TXT bulk import), emits ONLY { id, sku, revision, product_key }.
 * - When full form edit, explicitly emits `null` for cleared fields so PostgreSQL JSONB merge clears them,
 *   and ALWAYS forces `iva_rate: null` when `tax_object !== '02'`.
 */
export function buildBillingProductSaveRow(input = {}, options = {}) {
  const errors = [];
  const id = String(input.id || '').trim();
  const sku = String(input.sku || '');
  const revision = Number(input.revision ?? 0);

  if (!UUID_RE.test(id)) errors.push('ID de producto inválido (se requiere UUID).');
  if (!sku.trim()) errors.push('El SKU del producto es obligatorio para confirmar equivalencia.');
  if (!Number.isSafeInteger(revision) || revision < 0) errors.push('Revisión del catálogo inválida.');

  const rawKey = input.product_key === null || input.product_key === undefined ? '' : String(input.product_key).trim();
  const productKey = rawKey === '' ? null : rawKey;
  if (productKey !== null && !SAT_PRODUCT_KEY_RE.test(productKey)) {
    errors.push(`Clave SAT inválida (${productKey}): debe tener exactamente 8 dígitos.`);
  }

  if (options?.keyOnly) {
    if (productKey === null) {
      errors.push('La importación masiva requiere una Clave SAT de 8 dígitos por producto.');
    }
    return {
      valid: errors.length === 0,
      errors,
      row: { id, sku, revision, product_key: productKey },
    };
  }

  const rawUnit = input.unit_key === null || input.unit_key === undefined ? '' : String(input.unit_key).trim().toUpperCase();
  const unitKey = rawUnit === '' ? null : rawUnit;
  if (unitKey !== null && !SAT_UNIT_KEY_RE.test(unitKey)) {
    errors.push(`Clave de unidad SAT inválida (${unitKey}): 2 o 3 caracteres alfanuméricos (ej. H87, E48, KGM).`);
  }

  const rawObj = input.tax_object === null || input.tax_object === undefined ? '' : String(input.tax_object).trim();
  const taxObject = rawObj === '' ? null : rawObj;
  if (taxObject !== null && !ALLOWED_TAX_OBJECTS.has(taxObject)) {
    errors.push(`Objeto de impuesto SAT inválido (${taxObject}).`);
  }

  let ivaRate = normalizeBillingIvaRate(input.iva_rate);
  if (taxObject !== '02') {
    ivaRate = null;
  } else if (ivaRate !== null && !ALLOWED_IVA_RATES.has(ivaRate)) {
    errors.push(`Tasa de IVA inválida (${ivaRate}).`);
  }

  const rawProc = input.procedencia === null || input.procedencia === undefined ? '' : String(input.procedencia).trim().toLowerCase();
  const procedencia = rawProc === '' ? null : rawProc;
  if (procedencia !== null && !ALLOWED_PROCEDENCIAS.has(procedencia)) {
    errors.push(`Procedencia inválida (${procedencia}).`);
  }

  return {
    valid: errors.length === 0,
    errors,
    row: {
      id,
      sku,
      revision,
      product_key: productKey,
      unit_key: unitKey,
      tax_object: taxObject,
      iva_rate: ivaRate,
      procedencia,
    },
  };
}

export function hasAnyProductFiscalInput(draft = {}) {
  return Boolean(
    String(draft.product_key || '').trim() ||
      String(draft.unit_key || '').trim() ||
      String(draft.tax_object || '').trim() ||
      String(draft.iva_rate || '').trim() ||
      String(draft.procedencia || '').trim()
  );
}

/**
 * Validates and builds a single row for public.billing_catalog_save('clients', [...]).
 */
export function buildBillingClientSaveRow(input = {}) {
  const check = validateCfdiClient({
    id: input.id,
    tax_id: input.rfc ?? input.tax_id,
    legal_name: input.legal_name,
    tax_system: input.tax_regime ?? input.tax_system,
    zip: input.zip_code ?? input.zip,
    default_use: input.default_use || 'G01',
    email: input.email || '',
  });
  const errors = [...check.errors];
  const id = input.id && UUID_RE.test(String(input.id)) ? String(input.id) : generateBillingRequestId();
  const revision = Number(input.revision ?? 0);
  if (!Number.isSafeInteger(revision) || revision < 0) errors.push('Revisión del cliente inválida.');

  const rawProfileId = input.profile_id ? String(input.profile_id).trim() : '';
  const profileId = rawProfileId ? rawProfileId : null;
  if (profileId && !UUID_RE.test(profileId)) {
    errors.push('Identificador de distribuidor (profile_id) inválido.');
  }

  return {
    valid: errors.length === 0,
    errors,
    row: {
      id,
      profile_id: profileId,
      rfc: check.cleaned.tax_id,
      legal_name: check.cleaned.legal_name,
      tax_regime: check.cleaned.tax_system,
      zip_code: check.cleaned.zip,
      default_use: check.cleaned.default_use,
      email: check.cleaned.email ? check.cleaned.email : null,
      revision,
    },
  };
}

/**
 * Validates and builds a single row for public.billing_catalog_save('series', [...]).
 * Enforces immutability of `series` and `kind` and non-decreasing `next_folio` on updates.
 */
export function buildBillingSeriesSaveRow(input = {}, previousRow = null) {
  const check = validateCfdiSeries({
    id: input.id,
    series: input.series,
    type: input.kind ?? input.type,
    next_folio: Number.parseInt(String(input.next_folio ?? ''), 10),
    expedition_zip: input.zip_code ?? input.expedition_zip,
    label: input.label,
    active: input.active !== false,
  });
  const errors = [...check.errors];
  const id = input.id && UUID_RE.test(String(input.id)) ? String(input.id) : generateBillingRequestId();
  const revision = Number(input.revision ?? 0);
  if (!Number.isSafeInteger(revision) || revision < 0) errors.push('Revisión de serie inválida.');

  if (previousRow && revision > 0) {
    if (check.cleaned.series !== String(previousRow.series || '').toUpperCase()) {
      errors.push('El código de serie es inmutable después de crearse.');
    }
    if (check.cleaned.type !== String(previousRow.kind ?? previousRow.type ?? '').toUpperCase()) {
      errors.push('El tipo CFDI de la serie es inmutable después de crearse.');
    }
    if (check.cleaned.next_folio < Number(previousRow.next_folio || 1)) {
      errors.push(`El folio siguiente no puede retroceder por debajo de ${previousRow.next_folio}.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    row: {
      id,
      series: check.cleaned.series,
      kind: check.cleaned.type,
      next_folio: check.cleaned.next_folio,
      zip_code: check.cleaned.expedition_zip,
      active: input.active !== false,
      revision,
    },
  };
}

/**
 * Splits a catalog save array into deterministic chunks of at most `maxSize` (default 500)
 * without discarding trailing items.
 */
export function chunkCatalogBatch(rows = [], maxSize = BILLING_CATALOG_BATCH_MAX) {
  const safeMax = Math.max(1, Math.min(BILLING_CATALOG_BATCH_MAX, Number(maxSize) || BILLING_CATALOG_BATCH_MAX));
  const list = Array.isArray(rows) ? rows : [];
  const chunks = [];
  for (let i = 0; i < list.length; i += safeMax) {
    chunks.push(list.slice(i, i + safeMax));
  }
  return chunks;
}

function splitDelimitedLine(line, delimiter) {
  if (delimiter === '\t') return line.split('\t').map((c) => c.trim());
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses a CONTPAQi product catalog export (TXT/TSV/CSV) and extracts ONLY:
 * - source_code (normalized uppercase)
 * - source_name
 * - product_key (strictly 8-digit SAT ClaveProdServ)
 * NEVER imports unit_key, price, or IVA (CONTPAQi exports omit unit and emit 0% tax).
 */
export function parseContpaqProductsTxt(rawText = '') {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length === 0) {
    return { rows: [], skipped: [], errors: ['El archivo está vacío.'] };
  }

  const first = rawLines[0];
  const delimiter = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  const headerCells = splitDelimitedLine(first, delimiter).map((h) => h.toLowerCase());

  const findCol = (patterns) =>
    headerCells.findIndex((h) => patterns.some((p) => h.includes(p)));

  let codeIdx = findCol(['código', 'codigo', 'sku', 'clave producto', 'ccodigoproducto']);
  let nameIdx = findCol(['nombre', 'descripción', 'descripcion', 'cnombreproducto']);
  let satIdx = findCol(['clave sat', 'clavesat', 'cclavesat', 'prodserv', 'product_key']);
  let startRow = 1;

  if (codeIdx === -1 || satIdx === -1) {
    // Fallback for headerless 2- or 3-column files: [code, (name), sat_key]
    const firstCols = splitDelimitedLine(first, delimiter);
    const satPos = firstCols.findIndex((c) => SAT_PRODUCT_KEY_RE.test(c));
    if (satPos >= 1) {
      codeIdx = 0;
      nameIdx = satPos >= 2 ? 1 : -1;
      satIdx = satPos;
      startRow = 0;
    } else {
      return {
        rows: [],
        skipped: [],
        errors: ['No se encontraron columnas de Código/SKU y Clave SAT de 8 dígitos en el archivo.'],
      };
    }
  }

  const rows = [];
  const skipped = [];
  const seenCodes = new Map();

  for (let i = startRow; i < rawLines.length; i += 1) {
    const cols = splitDelimitedLine(rawLines[i], delimiter);
    const code = String(cols[codeIdx] || '').trim().toUpperCase();
    const name = nameIdx >= 0 ? String(cols[nameIdx] || '').trim() : '';
    const satKey = String(cols[satIdx] || '').trim();

    if (!code) continue;
    if (!SAT_PRODUCT_KEY_RE.test(satKey)) {
      skipped.push({ line: i + 1, source_code: code, reason: `Clave SAT inválida o ausente (${satKey || 'vacía'})` });
      continue;
    }
    const prev = seenCodes.get(code);
    if (prev && prev !== satKey) {
      skipped.push({ line: i + 1, source_code: code, reason: `Código repetido con distinta Clave SAT (${prev} vs ${satKey})` });
      continue;
    }
    if (!prev) {
      seenCodes.set(code, satKey);
      rows.push({ line: i + 1, source_code: code, source_name: name, product_key: satKey });
    }
  }

  return { rows, skipped, errors: [] };
}

/**
 * Parses user-supplied equivalence rules text (one per line: `HIST_CODE=SKU1, SKU2`).
 * Keeps all historical mappings 100% configurable from the UI with zero hardcoded SKUs.
 */
export function parseEquivalenceRulesText(rawText = '') {
  const map = {};
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  for (const line of lines) {
    const eqPos = line.indexOf('=');
    const sepPos = eqPos >= 0 ? eqPos : line.indexOf(':');
    if (sepPos <= 0) continue;
    const sourceCode = line.slice(0, sepPos).trim().toUpperCase();
    const targets = line
      .slice(sepPos + 1)
      .split(/[,;\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (sourceCode && targets.length > 0) {
      map[sourceCode] = Array.from(new Set([...(map[sourceCode] || []), ...targets]));
    }
  }
  return map;
}

/**
 * Matches parsed CONTPAQi rows against the live portal product catalog using exact SKU matches
 * and explicit user-supplied equivalence rules. Flags conflicts (multiple keys targeting one SKU)
 * and unmatched codes, and emits ONLY `{ id, sku, revision, product_key }` proposals.
 */
export function matchContpaqImportToProducts(parsedRows = [], portalProducts = [], equivalenceMap = {}) {
  const byUpperSku = new Map();
  for (const prod of portalProducts || []) {
    if (prod?.sku) byUpperSku.set(String(prod.sku).trim().toUpperCase(), prod);
  }

  const proposalsById = new Map();
  const conflicts = [];
  const unmatched = [];

  for (const src of parsedRows || []) {
    const srcCode = String(src.source_code || '').trim().toUpperCase();
    const mappedSkus = Array.isArray(equivalenceMap?.[srcCode]) && equivalenceMap[srcCode].length > 0
      ? equivalenceMap[srcCode]
      : null;

    const targetSkus = mappedSkus ? mappedSkus : [srcCode];
    const matchType = mappedSkus ? 'equivalence' : 'exact';
    let matchedAny = false;

    for (const targetSku of targetSkus) {
      const portalProd = byUpperSku.get(String(targetSku).trim().toUpperCase());
      if (!portalProd) {
        if (mappedSkus) {
          unmatched.push({
            source_code: srcCode,
            source_name: src.source_name || '',
            product_key: src.product_key,
            reason: `SKU destino ${targetSku} no encontrado en el catálogo cargado.`,
          });
        }
        continue;
      }
      matchedAny = true;
      const existing = proposalsById.get(portalProd.id);
      if (existing && existing.proposed_product_key !== src.product_key) {
        conflicts.push({
          id: portalProd.id,
          sku: portalProd.sku,
          keys: [existing.proposed_product_key, src.product_key],
          sources: [existing.source_code, srcCode],
        });
        existing.hasConflict = true;
        continue;
      }
      if (!existing) {
        proposalsById.set(portalProd.id, {
          id: portalProd.id,
          sku: portalProd.sku,
          name: portalProd.name || '',
          revision: Number(portalProd.revision ?? 0),
          current_product_key: portalProd.product_key || null,
          proposed_product_key: src.product_key,
          source_code: srcCode,
          source_name: src.source_name || '',
          match_type: matchType,
          unchanged: portalProd.product_key === src.product_key,
          hasConflict: false,
        });
      }
    }

    if (!matchedAny && !mappedSkus) {
      unmatched.push({
        source_code: srcCode,
        source_name: src.source_name || '',
        product_key: src.product_key,
        reason: 'Sin coincidencia exacta por SKU; agrega una regla de equivalencia si corresponde.',
      });
    }
  }

  return {
    proposals: Array.from(proposalsById.values()).sort((a, b) => a.sku.localeCompare(b.sku)),
    conflicts,
    unmatched,
  };
}

// ============================================================================
// Entrega 04 — Reservas Documentales Integradas (billing_customs_options / prepare)
// ============================================================================

const POOL_ID_RE = /^[1-9][0-9]{0,18}$/;

export function isBillingCustomsRpcMissingError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return msg.includes('could not find the function') && msg.includes('billing_customs_options');
}

/**
 * Normalizes a pool row returned by public.billing_customs_options into the
 * UI picker shape while preserving pool `id` as textual bigint (never pedimento number)
 * and keeping `date: null` when no confirmed documentary date exists.
 */
export function normalizeServerCustomsPool(row = {}) {
  const id = String(row.id ?? '').trim();
  return {
    id,
    number: String(row.number || '').trim(),
    date: row.date || null,
    unit: row.unit || 'PZA',
    code: row.code || '',
    shared: Boolean(row.shared),
    sharedFamily: Boolean(row.shared),
    familyCode: row.code || '',
    available: Math.max(0, Math.floor(Number(row.available || 0))),
    serverBacked: true,
  };
}

function compareBigIntIds(a, b) {
  try {
    const ba = BigInt(a);
    const bb = BigInt(b);
    return ba < bb ? -1 : ba > bb ? 1 : 0;
  } catch {
    return String(a).localeCompare(String(b));
  }
}

/**
 * Builds and validates the `customs` attribute for a single item in billing_prepare p_sources.
 * - National products omit `customs` completely.
 * - Mixed procedencia is blocked until per-entry resolution.
 * - Imported products require unit_key === 'H87', positive integer quantities, valid textual pool IDs,
 *   unique pool ID per line, and exact sum === expectedQty, sorted deterministically by pool ID.
 */
export function buildBillingCustomsPayloadForLine(
  allocationsById = {},
  expectedQty = 0,
  options = {}
) {
  const procedencia = String(options.procedencia || (options.requires_pedimento ? 'imported' : 'national'))
    .trim()
    .toLowerCase();
  const unitKey = options.unit_key ? String(options.unit_key).trim().toUpperCase() : '';

  if (procedencia === 'national') {
    const hasAny = Object.values(allocationsById || {}).some((v) => Number(v) > 0);
    if (hasAny) {
      return {
        valid: false,
        omitCustoms: true,
        customs: undefined,
        errors: ['Producto nacional no debe enviar desglose de pedimentos.'],
      };
    }
    return { valid: true, omitCustoms: true, customs: undefined, errors: [] };
  }

  if (procedencia !== 'imported') {
    return {
      valid: false,
      omitCustoms: false,
      customs: undefined,
      errors: ['Cotejar procedencia mixta por entrada antes de preparar CFDI.'],
    };
  }

  if (unitKey && unitKey !== 'H87') {
    return {
      valid: false,
      omitCustoms: false,
      customs: undefined,
      errors: [`Falta equivalencia de unidad documental (solo H87 con PZA en esta entrega; actual: ${unitKey}).`],
    };
  }

  const targetQty = Number(expectedQty);
  if (!Number.isSafeInteger(targetQty) || targetQty <= 0) {
    return {
      valid: false,
      omitCustoms: false,
      customs: undefined,
      errors: ['La cantidad importada debe ser un entero positivo para asignar pedimentos.'],
    };
  }

  const knownPoolsById = new Map();
  if (Array.isArray(options.pools)) {
    for (const p of options.pools) {
      knownPoolsById.set(String(p.id), p);
    }
  }

  const errors = [];
  const entries = [];
  let sum = 0;

  for (const [rawId, rawQty] of Object.entries(allocationsById || {})) {
    if (rawQty === '' || rawQty === null || rawQty === undefined) continue;
    const qty = Number(rawQty);
    if (qty === 0) continue;
    const id = String(rawId).trim();
    if (!POOL_ID_RE.test(id)) {
      errors.push(`ID de saldo documental inválido (${id}): usa el ID del saldo, nunca el número de pedimento.`);
      continue;
    }
    if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 999999999) {
      errors.push(`Cantidad inválida (${rawQty}) para saldo #${id}: debe ser entero positivo.`);
      continue;
    }
    if (knownPoolsById.size > 0) {
      const pool = knownPoolsById.get(id);
      if (!pool) {
        errors.push(`El saldo #${id} no está habilitado en el corte documental vigente.`);
        continue;
      }
      if (qty > Number(pool.available || 0)) {
        errors.push(`El saldo #${id} excede disponibilidad (${qty} > ${pool.available}).`);
        continue;
      }
    }
    entries.push({ id, qty });
    sum += qty;
  }

  if (entries.length === 0) {
    errors.push('Falta desglose de pedimentos para partida importada.');
  } else if (sum !== targetQty) {
    errors.push(`Desglose de pedimentos no cuadra (${sum} asignadas vs ${targetQty} solicitadas).`);
  }

  entries.sort((a, b) => compareBigIntIds(a.id, b.id));

  return {
    valid: errors.length === 0,
    omitCustoms: false,
    customs: errors.length === 0 ? entries : undefined,
    errors,
  };
}

/**
 * Attaches validated `customs` arrays to each source entry for public.billing_prepare,
 * verifying cumulative usage across all lines (including shared family pools across SKUs).
 */
export function attachCustomsToBillingPrepareSources(sources = [], lines = [], poolsById = {}) {
  const errors = [];
  const enriched = [];
  const usedByPoolId = new Map();

  for (let i = 0; i < (sources || []).length; i += 1) {
    const src = sources[i];
    const line = (lines || []).find(
      (l) =>
        (l.source_id && l.source_id === src.source_id && String(l.line_id) === String(src.line_id)) ||
        (l.source_line_key && l.source_line_key === `${src.source_id}::${src.line_id}`)
    ) || lines[i];

    const procedencia = line?.procedencia || (line?.requires_pedimento ? 'imported' : 'national');
    const unitKey = line?.unit_key || 'H87';
    const check = buildBillingCustomsPayloadForLine(line?.allocationsById || {}, src.qty, {
      procedencia,
      unit_key: unitKey,
    });
    if (!check.valid) {
      errors.push(`${line?.sku || src.line_id}: ${check.errors[0]}`);
      continue;
    }

    if (check.omitCustoms) {
      const { customs: _drop, ...cleanSrc } = src;
      enriched.push(cleanSrc);
    } else {
      for (const part of check.customs) {
        const nextTotal = (usedByPoolId.get(part.id) || 0) + part.qty;
        usedByPoolId.set(part.id, nextTotal);
        const known = poolsById?.[part.id];
        if (known && nextTotal > Number(known.available || 0)) {
          errors.push(
            `Saldo documental #${part.id} (${formatSatPedimento(known.number)}) excedido entre partidas (${nextTotal} > ${known.available}).`
          );
        }
      }
      enriched.push({ ...src, customs: check.customs });
    }
  }

  return {
    valid: errors.length === 0,
    sources: enriched,
    errors,
  };
}

// ============================================================================
// Entrega 05 — Emisión Facturapi TEST y Descarga XML/PDF (solo laboratorio)
// ============================================================================

const PENDING_TEST_ISSUE_KEY = 'erp_cfdi_test_issue_pending_v1';

/**
 * Validates whether a reserved request meets the strict Entrega 05 laboratory scope:
 * - individual channel, MXN, specific fiscal receptor (no XAXX/XEXX), active I series
 * - PUE/PPD with PPD <=> payment_form === '99', 2-digit form, valid 3-char SAT use
 * - All lines: tax_object === '02', IVA 0 or 0.16, zero discounts, zero retentions
 */
export function validateTestIssueEligibility({
  requestId,
  channel = 'individual',
  client = null,
  series = null,
  currency = 'MXN',
  payment_method = 'PUE',
  payment_form = '03',
  use = 'G01',
  lines = [],
} = {}) {
  const errors = [];
  if (!UUID_RE.test(String(requestId || ''))) {
    errors.push('Se requiere una reserva TEST registrada (request_id UUID) antes de emitir.');
  }
  if (channel !== 'individual') {
    errors.push('La emisión TEST de esta entrega admite únicamente facturas individuales (no global ni autofactura).');
  }
  if (String(currency || '').toUpperCase() !== 'MXN') {
    errors.push('La emisión TEST de esta entrega admite únicamente moneda MXN.');
  }
  const rfc = String(client?.rfc ?? client?.tax_id ?? '').trim().toUpperCase();
  if (!rfc || rfc === 'XAXX010101000' || rfc === 'XEXX010101000') {
    errors.push('La emisión TEST individual requiere un receptor fiscal específico (no Público en General ni extranjero genérico).');
  }
  const seriesKind = String(series?.kind ?? series?.type ?? '').toUpperCase();
  if (!series || series.active === false || seriesKind !== 'I') {
    errors.push('Se requiere una serie de ingreso (Tipo I) activa.');
  }
  if (!['PUE', 'PPD'].includes(payment_method)) {
    errors.push('Método de pago inválido (usa PUE o PPD).');
  }
  if (!/^\d{2}$/.test(String(payment_form || ''))) {
    errors.push('Forma de pago SAT inválida (2 dígitos).');
  }
  if ((payment_method === 'PPD') !== (payment_form === '99')) {
    errors.push('PPD requiere forma de pago 99 (Por definir), y PUE requiere forma distinta de 99.');
  }
  if (!/^[A-Z]\d{2}$/.test(String(use || '').trim().toUpperCase())) {
    errors.push('Uso CFDI SAT inválido.');
  }
  for (const line of lines || []) {
    if (String(line.tax_object || '') !== '02') {
      errors.push(`${line.sku || 'Concepto'}: la emisión TEST admite únicamente Objeto de Impuesto 02.`);
    }
    const normIva = normalizeBillingIvaRate(line.iva_rate);
    if (normIva !== '0' && normIva !== '0.16') {
      errors.push(`${line.sku || 'Concepto'}: la emisión TEST admite únicamente IVA 0% o 16%.`);
    }
    if (Number(line.discount || 0) > 0) {
      errors.push(`${line.sku || 'Concepto'}: descuentos no habilitados en esta entrega TEST.`);
    }
    if (Number(line.ret_iva_rate || 0) > 0 || Number(line.ret_isr_rate || 0) > 0) {
      errors.push(`${line.sku || 'Concepto'}: retenciones adicionales no habilitadas en esta entrega TEST.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Builds the exact JSON payload for POST /api/contabilidad/facturapi/test/emision (action: 'issue').
 * Never sends folio, amounts, pedimentos, or receptor from the browser.
 */
export function buildTestIssueBody({ requestId, payment_method, payment_form, use }) {
  return {
    action: 'issue',
    request_id: String(requestId || '').trim(),
    confirm_test: true,
    payment_method: String(payment_method || '').trim().toUpperCase(),
    payment_form: String(payment_form || '').trim(),
    use: String(use || '').trim().toUpperCase(),
  };
}

export function savePendingTestIssue(attempt, scope = '') {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(PENDING_TEST_ISSUE_KEY + scope, JSON.stringify(attempt));
    return true;
  } catch {
    return false;
  }
}

export function loadPendingTestIssue(scope = '') {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PENDING_TEST_ISSUE_KEY + scope);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !UUID_RE.test(String(parsed.body?.request_id || ''))) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingTestIssue(scope = '') {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(PENDING_TEST_ISSUE_KEY + scope);
  } catch {
    // ignore storage errors
  }
}

// ============================================================================
// Entrega 06 — Periodo Global dinámico y Solicitudes de Factura (Pedidos)
// ============================================================================

/**
 * Extracts YYYY-MM from a ticket (`date`, `day`, or `created_at`) in America/Monterrey.
 */
function extractTicketYearMonth(ticket = {}) {
  const dayStr = String(ticket.day || ticket.date || '').trim();
  const mDay = dayStr.match(/^(\d{4})-(\d{2})/);
  if (mDay && !ticket.created_at) return { year: mDay[1], month: mDay[2] };
  if (ticket.created_at) {
    const dt = new Date(ticket.created_at);
    if (!Number.isNaN(dt.getTime())) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Monterrey',
        year: 'numeric',
        month: '2-digit',
      }).formatToParts(dt);
      const year = parts.find((p) => p.type === 'year')?.value;
      const month = parts.find((p) => p.type === 'month')?.value;
      if (year && month) return { year, month };
    }
  }
  return null;
}

/**
 * Derives the default monthly Factura Global period (Monterrey time) from:
 * 1) Selected POS tickets (flags mixedMonths if tickets span multiple months),
 * 2) Otherwise the first pending POS ticket in the loaded list,
 * 3) Otherwise the current calendar month/year in America/Monterrey (never hardcoded).
 */
export function deriveGlobalPeriodFromTickets(selectedTickets = [], allTickets = [], now = new Date()) {
  const selectedPeriods = new Set();
  for (const t of selectedTickets || []) {
    const ym = extractTicketYearMonth(t);
    if (ym) selectedPeriods.add(`${ym.year}-${ym.month}`);
  }
  if (selectedPeriods.size > 1) {
    const first = [...selectedPeriods].sort()[0].split('-');
    return {
      year: first[0],
      month: first[1],
      mixedMonths: true,
      periods: [...selectedPeriods].sort(),
    };
  }
  if (selectedPeriods.size === 1) {
    const [year, month] = [...selectedPeriods][0].split('-');
    return { year, month, mixedMonths: false, periods: [`${year}-${month}`] };
  }

  for (const t of allTickets || []) {
    if (t.billing_status && t.billing_status !== 'pending') continue;
    const ym = extractTicketYearMonth(t);
    if (ym) {
      return { year: ym.year, month: ym.month, mixedMonths: false, periods: [`${ym.year}-${ym.month}`] };
    }
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Monterrey',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value || String(now.getUTCFullYear());
  const month = parts.find((p) => p.type === 'month')?.value || String(now.getUTCMonth() + 1).padStart(2, '0');
  return { year, month, mixedMonths: false, periods: [`${year}-${month}`] };
}

/**
 * Independent invoice request workflow status for Distributor Orders (Pedidos):
 * Strictly separated from payment_status (Cobranza) and billing_status (Saldo facturable).
 * Paying an order NEVER auto-triggers individual invoicing or assigns Público en General.
 */
export const DISTRIBUTOR_INVOICE_REQUEST_STATUS_META = {
  not_classified: {
    code: 'not_classified',
    label: 'Sin clasificar',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  individual_requested: {
    code: 'individual_requested',
    label: 'Solicitud individual',
    badge: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  no_individual_request: {
    code: 'no_individual_request',
    label: 'Sin solicitud individual',
    badge: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  clarification_pending: {
    code: 'clarification_pending',
    label: 'Pendiente de aclaración',
    badge: 'bg-amber-100 text-amber-950 border-amber-300',
  },
};

/**
 * Produces non-blocking reference advisories for Distributor Orders (never locks payment method/form
 * and never invents payment data or auto-substitutes fiscal receptors).
 */
export function detectOrderPaymentBillingAlerts(rem = {}, requestInfo = null) {
  const alerts = [];
  const reqStatus = requestInfo?.status || rem.invoice_request_status || 'not_classified';

  if (rem.payment_status === 'paid' && reqStatus === 'no_individual_request' && ['pending', 'partial'].includes(rem.billing_status)) {
    alerts.push('Venta cobrada sin solicitud individual: revisa su tratamiento fiscal al cierre mensual (no se asigna Público en General en automático).');
  }
  if (reqStatus === 'clarification_pending') {
    const reason = String(requestInfo?.reason || rem.clarification_reason || '').trim();
    const owner = String(requestInfo?.owner || rem.clarification_owner || '').trim();
    alerts.push(
      `Aclaración pendiente${owner ? ` (${owner})` : ''}${reason ? `: ${reason}` : ': confirma receptor o evidencia de cobro antes de emitir.'}`
    );
  }
  if (rem.payment_status === 'unpaid' && reqStatus === 'individual_requested') {
    alerts.push('Solicitud individual en pedido sin cobro registrado: verifica si corresponde emitir como PPD (99) o esperar comprobante.');
  }
  return alerts;
}

// ============================================================================
// Entrega 07 (Diseño UI) — Factura Global Mensual de Mostrador (POS)
// Helpers puros de clasificación, selección de periodo completo (paginada) y
// vista previa de desglose. NO fijan reglas fiscales definitivas hasta recibir
// el contrato SQL de Factura Global.
// ============================================================================

// Allowed SAT payment forms for Mostrador (POS) tickets (Efectivo, Transferencia, Crédito, Débito).
// Strictly generic SAT catalog codes — zero bank or terminal brand names hardcoded.
export const POS_ALLOWED_PAYMENT_FORMS = ['01', '03', '04', '28'];

export const POS_GLOBAL_EXCLUSION_REASONS = {
  external_invoiced: {code:'external_invoiced', label:'Facturado externamente (CONTPAQi)', badge:'bg-indigo-50 text-indigo-800'},
  invoiced: {
    code: 'invoiced',
    label: 'Ya facturado individualmente',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  reserved: {
    code: 'reserved',
    label: 'Reservado (trámite / autofactura)',
    badge: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  },
  historical: {
    code: 'historical',
    label: 'Anterior a corte (histórico)',
    badge: 'bg-purple-100 text-purple-900 border-purple-300',
  },
  review: {
    code: 'review',
    label: 'En revisión (importes o datos)',
    badge: 'bg-rose-100 text-rose-900 border-rose-300',
  },
  canceled: {
    code: 'canceled',
    label: 'Ticket cancelado',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
  },
  outside_period: {
    code: 'outside_period',
    label: 'Fuera del periodo seleccionado',
    badge: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  payment_review: {
    code: 'payment_review',
    label: 'Forma de pago pendiente de confirmar (en revisión)',
    badge: 'bg-amber-100 text-amber-950 border-amber-300',
  },
  unknown_payment: {
    code: 'unknown_payment',
    label: 'Forma de pago sin identificar',
    badge: 'bg-amber-100 text-amber-950 border-amber-300',
  },
  no_pending_balance: {
    code: 'no_pending_balance',
    label: 'Sin saldo facturable pendiente',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

const PAYMENT_FORM_LABEL_MAP = Object.fromEntries(CFDI_PAYMENT_FORMS.map((f) => [f.code, f.label]));

/**
 * Classifies Mostrador (POS) tickets for a selected YYYY-MM monthly Global period
 * into eligible vs excluded with explicit reason codes and summary counts.
 */
export function classifyPosTicketsForGlobal(tickets = [], { year = null, month = null } = {}) {
  const targetYear = year ? String(year).trim().padStart(4, '0') : '';
  const targetMonth = month ? String(month).trim().padStart(2, '0') : '';
  const targetPeriod = /^\d{4}$/.test(targetYear) && /^\d{2}$/.test(targetMonth) ? `${targetYear}-${targetMonth}` : null;

  const rows = [];
  const eligible = [];
  const excluded = [];
  const exclusionCountsByReason = {};
  let eligibleTotal = 0;
  let excludedTotal = 0;

  for (const t of tickets || []) {
    const ticketId = t.id || t.source_id;
    const status = String(t.billing_status || 'pending').toLowerCase();
    const opStatus = String(t.operational_status || '').toLowerCase();
    const ym = extractTicketYearMonth(t);
    const ticketPeriod = ym ? `${ym.year}-${ym.month}` : null;
    const amount = roundMoney(t.pending_total ?? t.total ?? t.total_amount ?? t.gross ?? 0);

    const rawPosForm = t.pos_form;
    const rawPayForm = t.payment_form;
    const normalizedForm = String(rawPosForm ?? rawPayForm ?? '').trim();
    // Confirmed rule: a payment form pending hydration (null/undefined) MUST stay
    // in review (`payment_review`) until confirmed. Only SAT codes 01/03/04/28 are valid POS forms.
    const isExplicitUnknownPayment =
      t.payment_form_unknown === true ||
      normalizedForm.toUpperCase() === 'UNKNOWN' ||
      rawPosForm === '' ||
      rawPayForm === '' ||
      (normalizedForm !== '' && !POS_ALLOWED_PAYMENT_FORMS.includes(normalizedForm));
    const isPaymentPendingHydration = !isExplicitUnknownPayment && !normalizedForm;

    let reason = null;
    if (opStatus === 'canceled' || status === 'canceled') {
      reason = 'canceled';
    } else if (status === 'external_invoiced' || status === 'external_contpaqi' ||
      t.external_invoiced === true || String(t.external_folio || '').trim()) {
      reason = 'external_invoiced';
    } else if (status === 'invoiced') {
      reason = 'invoiced';
    } else if (status === 'reserved') {
      reason = 'reserved';
    } else if (status === 'historical' || status === 'unreconciled') {
      reason = 'historical';
    } else if (status === 'review' || status === 'preparing') {
      reason = 'review';
    } else if (targetPeriod && ticketPeriod && ticketPeriod !== targetPeriod) {
      reason = 'outside_period';
    } else if (isExplicitUnknownPayment) {
      reason = 'unknown_payment';
    } else if (isPaymentPendingHydration) {
      reason = 'payment_review';
    } else if (t.pending_units !== undefined && t.pending_units !== null && Number(t.pending_units) <= 0) {
      reason = 'no_pending_balance';
    }

    const reasonMeta = reason ? POS_GLOBAL_EXCLUSION_REASONS[reason] : null;
    const entry = {
      ticket: t,
      ticketId,
      ticketPeriod,
      eligible: !reason,
      exclusion_reason: reason,
      exclusion_label:
        reason === 'outside_period' && ticketPeriod
          ? `${reasonMeta.label} (${ticketPeriod})`
          : reasonMeta?.label || null,
      exclusion_meta: reasonMeta,
      amount,
    };

    rows.push(entry);
    if (entry.eligible) {
      eligible.push(entry);
      eligibleTotal = roundMoney(eligibleTotal + amount);
    } else {
      excluded.push(entry);
      excludedTotal = roundMoney(excludedTotal + roundMoney(t.total ?? t.total_amount ?? t.gross ?? 0));
      exclusionCountsByReason[reason] = (exclusionCountsByReason[reason] || 0) + 1;
    }
  }

  return {
    targetPeriod,
    rows,
    eligible,
    excluded,
    exclusionCountsByReason,
    eligibleCount: eligible.length,
    excludedCount: excluded.length,
    eligibleTotal,
    excludedTotal,
  };
}

/**
 * Computes full-period bulk selection metrics independent of the currently visible
 * server page (supports `scope: 'all_period'` with per-ticket `excludedIds` across pages).
 */
export function computeGlobalSelectionSummary(
  selectionState = { scope: 'manual', includedIds: new Set(), excludedIds: new Set() },
  classifiedPageRows = [],
  serverPeriodSummary = null
) {
  const scope = selectionState?.scope === 'all_period' ? 'all_period' : 'manual';
  const includedIds = selectionState?.includedIds instanceof Set ? selectionState.includedIds : new Set();
  const excludedIds = selectionState?.excludedIds instanceof Set ? selectionState.excludedIds : new Set();

  const pageEligible = (classifiedPageRows || []).filter((r) => r.eligible);
  const pageEligibleCount = pageEligible.length;

  let periodEligibleCount = pageEligibleCount;
  if (serverPeriodSummary) {
    if (Number.isFinite(Number(serverPeriodSummary.eligible_count))) {
      periodEligibleCount = Math.max(0, Number(serverPeriodSummary.eligible_count));
    } else if (Number.isFinite(Number(serverPeriodSummary.pending_count))) {
      periodEligibleCount = Math.max(0, Number(serverPeriodSummary.pending_count));
    }
  }

  const isTicketSelected = (ticketId, isEligible) => {
    if (!isEligible) return false;
    if (scope === 'all_period') return !excludedIds.has(ticketId);
    return includedIds.has(ticketId);
  };

  const pageSelectedCount = pageEligible.filter((r) => isTicketSelected(r.ticketId, true)).length;
  const selectedCount =
    scope === 'all_period'
      ? Math.max(0, periodEligibleCount - excludedIds.size)
      : includedIds.size;

  return {
    scope,
    selectedCount,
    pageSelectedCount,
    pageEligibleCount,
    periodEligibleCount,
    manualExcludedCount: excludedIds.size,
    spansUnloadedPages: scope === 'all_period' ? periodEligibleCount > pageEligibleCount : selectedCount > pageSelectedCount,
    isTicketSelected,
  };
}

/**
 * Builds a UI-only pre-issuance breakdown for Monthly Factura Global by ticket and
 * by SAT payment form (01 Efectivo, 03 Transferencia, etc.).
 * Clearly flagged `previewOnly: true` — final fiscal consolidation & rounding are
 * delegated to Codex's upcoming Factura Global SQL contract.
 */
export function buildGlobalInvoicePreviewBreakdown(selectedTickets = [], options = {}) {
  const {
    year = '',
    month = '',
    scope = 'manual',
    periodEligibleCount = null,
    excludedCount = 0,
    serverPendingTotal = null,
  } = options || {};

  const rows = [];
  const formBuckets = new Map();
  let totalSubtotal = 0;
  let totalIva = 0;
  let totalGross = 0;

  for (const t of selectedTickets || []) {
    const gross = roundMoney(t.pending_total ?? t.total ?? t.total_amount ?? t.gross ?? 0);
    let subtotal;
    let iva;
    let taxEstimated = false;

    if (
      t.subtotal !== undefined &&
      t.subtotal !== null &&
      t.iva !== undefined &&
      t.iva !== null &&
      Math.abs(roundMoney(Number(t.subtotal) + Number(t.iva)) - gross) <= 0.02
    ) {
      subtotal = roundMoney(t.subtotal);
      iva = roundMoney(t.iva);
    } else {
      subtotal = roundMoney(gross / 1.16);
      iva = roundMoney(gross - subtotal);
      taxEstimated = true;
    }

    const rawForm = String(t.pos_form ?? t.payment_form ?? '').trim();
    const formCode = rawForm || 'UNSPECIFIED';
    const formLabel = PAYMENT_FORM_LABEL_MAP[formCode] || (rawForm ? `Forma ${rawForm}` : 'Por confirmar desde servidor');

    const row = {
      id: t.id || t.source_id,
      folio: t.folio || t.order_folio,
      date: t.date || t.day || '—',
      payment_form: formCode,
      payment_form_label: formLabel,
      units: t.units ?? t.pending_units ?? null,
      subtotal,
      iva,
      total: gross,
      taxEstimated,
    };
    rows.push(row);

    totalSubtotal = roundMoney(totalSubtotal + subtotal);
    totalIva = roundMoney(totalIva + iva);
    totalGross = roundMoney(totalGross + gross);

    if (!formBuckets.has(formCode)) {
      formBuckets.set(formCode, {
        form: formCode,
        label: formLabel,
        ticketCount: 0,
        subtotal: 0,
        iva: 0,
        total: 0,
      });
    }
    const b = formBuckets.get(formCode);
    b.ticketCount += 1;
    b.subtotal = roundMoney(b.subtotal + subtotal);
    b.iva = roundMoney(b.iva + iva);
    b.total = roundMoney(b.total + gross);
  }

  const byPaymentForm = Array.from(formBuckets.values()).sort((a, b) => {
    if (a.form === 'UNSPECIFIED') return 1;
    if (b.form === 'UNSPECIFIED') return -1;
    return a.form.localeCompare(b.form);
  });

  const effectivePeriodCount =
    scope === 'all_period' && Number.isFinite(Number(periodEligibleCount))
      ? Math.max(0, Number(periodEligibleCount) - Number(excludedCount || 0))
      : rows.length;

  return {
    previewOnly: true,
    period: year && month ? `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}` : '',
    scope,
    selectedPeriodCount: effectivePeriodCount,
    loadedTicketCount: rows.length,
    excludedCount: Number(excludedCount || 0),
    isPartialPagePreview: scope === 'all_period' && effectivePeriodCount > rows.length,
    serverPendingTotal: serverPendingTotal != null ? roundMoney(serverPendingTotal) : null,
    rows,
    byPaymentForm,
    totals: {
      ticketCount: rows.length,
      subtotal: totalSubtotal,
      iva: totalIva,
      total: totalGross,
    },
  };
}
