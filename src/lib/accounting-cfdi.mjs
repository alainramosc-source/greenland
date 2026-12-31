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
];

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
  if (!/^[A-Z0-9-]{1,10}$/.test(code)) {
    errors.push('La serie debe contener entre 1 y 10 caracteres alfanuméricos (ej. A, F, NC).');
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
 */
export function calculateCfdiLine(line = {}) {
  const quantity = Math.max(0, Number(line.quantity || 0));
  const unitPrice = Math.max(0, Number(line.unit_price || 0));
  const gross = roundMoney(quantity * unitPrice);
  const discount = Math.min(gross, Math.max(0, roundMoney(line.discount || 0)));
  const taxBase = roundMoney(gross - discount);
  const taxObject = String(line.tax_object || '02');
  const ivaRate = taxObject === '02' && line.iva_rate !== 'exempt' ? Number(line.iva_rate ?? 0.16) : 0;
  const ivaAmount = taxObject === '02' && line.iva_rate !== 'exempt' ? roundMoney(taxBase * ivaRate) : 0;
  const retIvaRate = taxObject === '02' ? Math.max(0, Number(line.ret_iva_rate || 0)) : 0;
  const retIsrRate = taxObject === '02' ? Math.max(0, Number(line.ret_isr_rate || 0)) : 0;
  const retIvaAmount = roundMoney(taxBase * retIvaRate);
  const retIsrAmount = roundMoney(taxBase * retIsrRate);
  const total = roundMoney(taxBase + ivaAmount - retIvaAmount - retIsrAmount);

  return {
    quantity,
    unit_price: unitPrice,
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
        description: String(line.description || '').trim(),
        product_key: String(line.product_key || '').trim(),
        unit_key: String(line.unit_key || '').trim(),
        price: line.calc.unit_price,
        tax_included: false,
        taxability: line.calc.tax_object,
        taxes,
      },
      customs_allocations: formattedCustoms,
      customs_keys: formattedCustoms.map((c) => c.pedimento),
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
  delivered: { code: 'delivered', label: 'Entregado', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  canceled: { code: 'canceled', label: 'Cancelado', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

export const BILLING_PAYMENT_STATUS_META = {
  unpaid: { code: 'unpaid', label: 'Sin pago', badge: 'bg-slate-100 text-slate-600 border-slate-200' },
  partial: { code: 'partial', label: 'Abono parcial', badge: 'bg-amber-100 text-amber-900 border-amber-200' },
  paid: { code: 'paid', label: 'Pagado', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
};

export const BILLING_INVOICE_STATUS_META = {
  pending: { code: 'pending', label: 'Pendiente', badge: 'bg-amber-100 text-amber-900 border-amber-300' },
  partial: { code: 'partial', label: 'Parcial', badge: 'bg-orange-100 text-orange-950 border-orange-300' },
  invoiced: { code: 'invoiced', label: 'Facturada', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  canceled: { code: 'canceled', label: 'Cancelada', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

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
 */
export function summarizeRemisionesQueue(remisiones = []) {
  let totalCount = 0;
  let pendingCount = 0;
  let partialCount = 0;
  let invoicedCount = 0;
  let pendingUnits = 0;
  let pendingAmount = 0;

  for (const r of remisiones || []) {
    totalCount += 1;
    if (r.billing_status === 'pending') pendingCount += 1;
    else if (r.billing_status === 'partial') partialCount += 1;
    else if (r.billing_status === 'invoiced') invoicedCount += 1;

    if (r.billing_status === 'pending' || r.billing_status === 'partial') {
      const linePendingUnits = (r.items || []).reduce((s, it) => s + Math.max(0, Number(it.pending_qty || 0)), 0);
      pendingUnits += linePendingUnits;
      pendingAmount = roundMoney(pendingAmount + Number(r.pending_total || 0));
    }
  }

  return {
    totalCount,
    pendingCount,
    partialCount,
    invoicedCount,
    pendingUnits,
    pendingAmount,
  };
}

/**
 * Validates whether a set of selected remisiones can be consolidated into a single CFDI (N -> 1).
 */
export function validateRemisionesConsolidation(selected = []) {
  if (!Array.isArray(selected) || selected.length === 0) {
    return { valid: false, error: 'Selecciona al menos una remisión con partidas pendientes.' };
  }
  const currencies = new Set();
  for (const r of selected) {
    if (r.operational_status === 'canceled' || r.billing_status === 'canceled') {
      return { valid: false, error: `La remisión ${r.order_folio} está cancelada.` };
    }
    const pendingTotal = (r.items || []).reduce((s, it) => s + Math.max(0, Number(it.pending_qty || 0)), 0);
    if (pendingTotal <= 0) {
      return { valid: false, error: `La remisión ${r.order_folio} no tiene unidades pendientes por facturar.` };
    }
    currencies.add(String(r.currency || 'MXN').toUpperCase());
  }
  if (currencies.size > 1) {
    return { valid: false, error: 'No se pueden consolidar remisiones de distintas monedas en un mismo CFDI.' };
  }
  return { valid: true, currency: [...currencies][0] || 'MXN', error: null };
}

/**
 * Converts 1 remisión (full or partial) or N remisiones (consolidated) into CFDI draft lines,
 * preserving exact source traceability and respecting cumulative documentary pool availability.
 */
export function buildDraftLinesFromRemisiones(selected = [], qtyOverridesByLineKey = {}, availablePoolsBySku = {}) {
  const built = [];
  const consumedByPool = new Map();

  for (const rem of selected || []) {
    for (const item of rem.items || []) {
      const pendingQty = Math.max(0, Math.floor(Number(item.pending_qty || 0)));
      if (pendingQty <= 0) continue;
      const lineKey = `${rem.order_id}::${item.line_id}`;
      const overrideRaw = qtyOverridesByLineKey[lineKey];
      const requested =
        overrideRaw !== undefined && overrideRaw !== null && overrideRaw !== ''
          ? Math.min(pendingQty, Math.max(0, Math.floor(Number(overrideRaw))))
          : pendingQty;
      if (requested <= 0) continue;

      const skuKey = String(item.sku || '').toUpperCase();
      const rawPools = availablePoolsBySku[skuKey] || [];
      const effectivePools = rawPools.map((p) => ({
        ...p,
        available: Math.max(0, Math.floor(Number(p.available || 0)) - (consumedByPool.get(String(p.id)) || 0)),
      }));

      let allocationsById = {};
      let autoAssignedSingle = false;
      let allocationMode = 'mixed';

      if (item.requires_pedimento) {
        const single = resolveSinglePedimentoAutoAssign(effectivePools, requested);
        if (single.autoAssigned) {
          const pid = String(single.allocations[0].pool_id);
          allocationsById = { [pid]: requested };
          consumedByPool.set(pid, (consumedByPool.get(pid) || 0) + requested);
          autoAssignedSingle = true;
          allocationMode = 'auto';
        } else {
          const fifo = autoDistributePedimentosFifo(effectivePools, requested);
          allocationsById = fifo.allocationsById;
          for (const [pid, qty] of Object.entries(allocationsById)) {
            consumedByPool.set(pid, (consumedByPool.get(pid) || 0) + Number(qty || 0));
          }
          allocationMode = 'mixed';
        }
      }

      built.push({
        id: `from-${rem.order_id}-${item.line_id}`,
        sku: item.sku,
        description: item.description,
        product_key: item.product_key || '56101519',
        unit_key: item.unit_key || 'H87',
        unit_label: item.unit_label || 'PZA',
        quantity: requested,
        max_billable_qty: pendingQty,
        unit_price: Number(item.unit_price || 0),
        discount: 0,
        tax_object: item.tax_object || '02',
        iva_rate: item.iva_rate ?? 0.16,
        ret_iva_rate: 0,
        ret_isr_rate: 0,
        requires_pedimento: Boolean(item.requires_pedimento),
        allocationsById,
        allocationMode,
        autoAssignedSingle,
        inheritedAllocations: null,
        sourceRemisionFolio: rem.order_folio,
        sourceOrderId: rem.order_id,
        sourceLineId: item.line_id,
      });
    }
  }

  return built;
}

/**
 * Strictly synthetic Billing Center preview data (Remisiones, Mostrador POS, Consignación PRO, PPD pending REP).
 * ZERO real company RFCs, SKUs, names, or pedimentos.
 */
export function createSyntheticBillingCenterData() {
  const remisiones = [
    {
      order_id: 'ord-demo-101',
      order_folio: 'ORD-DEMO-101',
      date: '2026-12-30',
      warehouse: 'Bodega Central A',
      commercial_client: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      fiscal_client_id: 'cli-demo-2',
      fiscal_receptor_label: 'DISTRIBUIDORA EJEMPLO DEL NORTE (AAA010101AAA)',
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
          original_qty: 100,
          delivered_qty: 100,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 100,
          unit_price: 706.9,
          requires_pedimento: true,
        },
      ],
    },
    {
      order_id: 'ord-demo-102',
      order_folio: 'ORD-DEMO-102',
      date: '2026-12-30',
      warehouse: 'Bodega Central A',
      commercial_client: 'DISTRIBUIDORA EJEMPLO DEL NORTE',
      fiscal_client_id: 'cli-demo-2',
      fiscal_receptor_label: 'DISTRIBUIDORA EJEMPLO DEL NORTE (AAA010101AAA)',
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
          original_qty: 500,
          delivered_qty: 500,
          invoiced_qty: 200,
          reserved_qty: 0,
          pending_qty: 300,
          unit_price: 706.9,
          requires_pedimento: true,
        },
      ],
    },
    {
      order_id: 'ord-demo-103',
      order_folio: 'ORD-DEMO-103',
      date: '2026-12-29',
      warehouse: 'Bodega Central B',
      commercial_client: 'DIRECCION · VENTA MAYORISTA UNICA OCASION',
      fiscal_client_id: 'cli-demo-1',
      fiscal_receptor_label: 'Receptor independiente (elegir RFC o Público en General)',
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
          original_qty: 50,
          delivered_qty: 50,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 50,
          unit_price: 450.0,
          requires_pedimento: true,
        },
      ],
    },
    {
      order_id: 'ord-demo-104',
      order_folio: 'ORD-DEMO-104',
      date: '2026-12-28',
      warehouse: 'Bodega Central A',
      commercial_client: 'CLIENTE COMERCIAL DEMO C',
      fiscal_client_id: 'cli-demo-2',
      fiscal_receptor_label: 'DISTRIBUIDORA EJEMPLO DEL NORTE (AAA010101AAA)',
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
          original_qty: 1,
          delivered_qty: 1,
          invoiced_qty: 1,
          reserved_qty: 0,
          pending_qty: 0,
          unit_price: 1200.0,
          requires_pedimento: false,
        },
      ],
    },
    {
      order_id: 'ord-demo-105',
      order_folio: 'ORD-DEMO-105',
      date: '2026-12-30',
      warehouse: 'Bodega Central B',
      commercial_client: 'CLIENTE EN PREPARACION DEMO',
      fiscal_client_id: 'cli-demo-1',
      fiscal_receptor_label: 'PUBLICO EN GENERAL (XAXX010101000)',
      currency: 'MXN',
      operational_status: 'preparing',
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
          original_qty: 20,
          delivered_qty: 0,
          invoiced_qty: 0,
          reserved_qty: 0,
          pending_qty: 20,
          unit_price: 450.0,
          requires_pedimento: true,
        },
      ],
    },
  ];

  const posTickets = [
    {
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
          pending_qty: 5,
          unit_price: 450.0,
          requires_pedimento: true,
        },
      ],
    },
    {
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
          pending_qty: 2,
          unit_price: 706.9,
          requires_pedimento: true,
        },
      ],
    },
  ];

  const proConsignment = [
    {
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
