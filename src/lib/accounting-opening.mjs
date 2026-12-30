import { round2, round8 } from './accounting-phase1.mjs';

export const OPENING_LINE_SECTIONS = [
  { id: 'caja', label: 'Caja y Efectivo', hint: 'Fondos fijos y efectivo en caja al cierre' },
  { id: 'clientes', label: 'Clientes y Cuentas por Cobrar', hint: 'Saldos de distribuidores y clientes pendientes de cobro' },
  { id: 'proveedores', label: 'Proveedores Nacionales y Extranjeros', hint: 'Facturas por pagar al cierre (MXN y equivalencia MXN de USD)' },
  { id: 'transito', label: 'Mercancías en Tránsito', hint: 'Contenedores embarcados pendientes de recepción al corte' },
  { id: 'anticipos', label: 'Anticipos y Agencias Aduanales', hint: 'Anticipos a proveedores, clientes y saldos con agencias aduanales' },
  { id: 'impuestos', label: 'Impuestos Pendientes', hint: 'IVA acreditable/pendiente, IVA trasladado, retenciones e ISR' },
  { id: 'activos', label: 'Activos Fijos y Depreciaciones', hint: 'Mobiliario, equipo, transporte y depreciación acumulada' },
  { id: 'capital', label: 'Capital y Resultados Acumulados', hint: 'Capital social, reservas y resultados de ejercicios anteriores' },
];

export const OPENING_SECTION_LABELS = Object.fromEntries(
  OPENING_LINE_SECTIONS.map((s) => [s.id, s.label])
);

export const OPENING_STOCK_PAGE_SIZE = 200;

/**
 * Paginates public.opening_stock(p_starts, p_limit, p_offset) up to 250 rows/page.
 */
export async function fetchAllOpeningStock(supabase, starts, pageSize = OPENING_STOCK_PAGE_SIZE) {
  if (!starts) {
    return { data: [], error: { message: 'Selecciona primero la fecha de apertura.' } };
  }
  const limit = Math.min(Math.max(Number(pageSize) || 100, 1), 250);
  const all = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase.rpc('opening_stock', {
      p_starts: starts,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) {
      return { data: all, error };
    }
    const page = Array.isArray(data) ? data : [];
    all.push(...page);
    if (page.length < limit) break;
    offset += limit;
    if (offset >= 50000) break;
  }

  return { data: all, error: null };
}

/**
 * Creates an empty draft body (zero hardcoded dates, banks, or accounts).
 */
export function createEmptyOpeningBody(starts = '') {
  return {
    starts: starts || '',
    banks: [],
    lines: [],
    channels: [],
    stock: [],
  };
}

/**
 * Clones a server opening.body safely for local editing without mutating server state.
 */
export function cloneOpeningBody(body) {
  if (!body || typeof body !== 'object') return createEmptyOpeningBody('');
  return {
    starts: typeof body.starts === 'string' ? body.starts : '',
    banks: Array.isArray(body.banks) ? body.banks.map((b) => ({ ...b })) : [],
    lines: Array.isArray(body.lines) ? body.lines.map((l) => ({ ...l })) : [],
    channels: Array.isArray(body.channels) ? body.channels.map((c) => ({ ...c })) : [],
    stock: Array.isArray(body.stock) ? body.stock.map((s) => ({ ...s })) : [],
  };
}

/**
 * Deep structural comparison for dirty-state detection (order-sensitive for arrays,
 * key-order-insensitive for plain objects).
 */
export function sameOpeningJson(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((item, idx) => sameOpeningJson(item, b[idx]));
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameOpeningJson(a[k], b[k]))
  );
}

/**
 * Generates a RFC-4122 v4 UUID suitable for PRO opening layer origin_line.
 */
export function generateOriginLineUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isValidNumber(val) {
  if (val === '' || val === null || val === undefined) return false;
  const n = Number(val);
  return Number.isFinite(n);
}

function hasText(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

/**
 * Computes live debit/credit totals, bank lines, inventory accounting block status,
 * and readiness checks mirroring 20261230070800_accounting_opening.sql.
 */
export function evaluateOpeningDraft({
  body,
  banks = [],
  accounts = [],
  warehouses = [],
  openPeriods = [],
  inventoryActive = false,
  holdsCount = 0,
}) {
  const safeBody = body || createEmptyOpeningBody('');
  const banksByCode = new Map((banks || []).map((b) => [b.code, b]));
  const bankAccountCodes = new Set((banks || []).map((b) => b.account_code).filter(Boolean));
  const accountsByCode = new Map((accounts || []).map((a) => [a.code, a]));

  const errors = [];
  const warnings = [];
  const computedLines = [];

  // 1. Date validation
  const starts = String(safeBody.starts || '').trim();
  const startsValidFormat = /^\d{4}-\d{2}-01$/.test(starts);
  const startsPeriodOpen =
    startsValidFormat && (openPeriods || []).some((p) => p.month_start === starts && p.closed === false);
  if (!startsValidFormat) {
    errors.push('Selecciona la fecha de apertura (primer día de un periodo abierto).');
  } else if (!startsPeriodOpen) {
    errors.push(`El periodo ${starts} no se encuentra abierto.`);
  }

  // 2. Manual lines validation
  const manualLines = Array.isArray(safeBody.lines) ? safeBody.lines : [];
  const manualCodes = new Set();
  for (let i = 0; i < manualLines.length; i += 1) {
    const line = manualLines[i] || {};
    const code = String(line.code || '').trim();
    const debit = isValidNumber(line.debit) ? round2(line.debit) : null;
    const credit = isValidNumber(line.credit) ? round2(line.credit) : null;
    const acct = accountsByCode.get(code);

    if (!code || !acct || !acct.postable) {
      errors.push(`Partida #${i + 1}: selecciona una cuenta contable imputable válida.`);
      continue;
    }
    if (bankAccountCodes.has(code)) {
      errors.push(`Partida #${i + 1} (${code}): las cuentas bancarias se capturan solo en la sección Bancos.`);
      continue;
    }
    if (debit === null || credit === null || !((debit > 0 && credit === 0) || (credit > 0 && debit === 0))) {
      errors.push(`Partida #${i + 1} (${code}): captura un importe positivo en Cargo o Abono (y 0 en el otro lado).`);
      continue;
    }
    manualCodes.add(code);
    computedLines.push({
      source: 'manual',
      code,
      debit,
      credit,
      section: line.section || null,
      reference: line.reference || null,
      detail: line.detail || null,
    });
  }

  // 3. Stock accounting block (uses book_cost strictly, NEVER commercial cost)
  const stockRows = Array.isArray(safeBody.stock) ? safeBody.stock : [];
  let stockAccountingIncluded = false;
  let stockAccountingPending = false;
  const stockAccountCodes = new Set();

  if (stockRows.length > 0) {
    if (stockRows.some(row => !Number.isSafeInteger(Number(row.qty)) || Number(row.qty) <= 0)) {
      errors.push('La cantidad de inventario debe ser un entero positivo en todas las filas.');
    }
    const missingBookOrAcct = stockRows.some(
      (s) => !isValidNumber(s?.book_cost) || Number(s.book_cost) <= 0 || !hasText(s?.account_code)
    );

    if (missingBookOrAcct) {
      stockAccountingPending = true;
      warnings.push(
        'Inventario contable pendiente: falta costo contable (book_cost) o cuenta de inventario en una o más filas. Este bloque queda excluido del cuadre provisional hasta completarlo.'
      );
    } else {
      // Check uniform book_cost per product_id and valid exclusive debit inventory accounts
      const bookCostByProduct = new Map();
      const sumsByAccount = new Map();
      let stockValid = true;

      for (const row of stockRows) {
        const pid = row.product_id;
        const qty = Number(row.qty);
        const bc = Number(row.book_cost);
        const acctCode = String(row.account_code || '').trim();
        const acct = accountsByCode.get(acctCode);

        if (!Number.isSafeInteger(qty) || qty <= 0) {
          stockValid = false;
        }
        if (!acct || !acct.postable || acct.nature !== 'debit') {
          errors.push(`Cuenta de inventario "${acctCode}" inválida: debe ser una cuenta deudora e imputable.`);
          stockValid = false;
        }
        if (bankAccountCodes.has(acctCode) || manualCodes.has(acctCode)) {
          errors.push(`Cuenta de inventario "${acctCode}" no puede repetirse en bancos ni en partidas manuales.`);
          stockValid = false;
        }
        if (bookCostByProduct.has(pid) && bookCostByProduct.get(pid) !== bc) {
          errors.push(`SKU ${row.sku || pid}: el costo contable (book_cost) debe ser idéntico en todas las bodegas.`);
          stockValid = false;
        } else {
          bookCostByProduct.set(pid, bc);
        }

        if (stockValid) {
          stockAccountCodes.add(acctCode);
          sumsByAccount.set(acctCode, (sumsByAccount.get(acctCode) || 0) + qty * bc);
        }
      }

      if (stockValid) {
        stockAccountingIncluded = true;
        const sortedCodes = Array.from(sumsByAccount.keys()).sort();
        for (const code of sortedCodes) {
          const val = round2(sumsByAccount.get(code));
          if (val > 0) {
            computedLines.push({
              source: 'stock',
              code,
              debit: val,
              credit: 0,
              section: 'inventarios',
              reference: 'Inventario inicial',
              detail: 'Valuación contable (qty × book_cost)',
            });
          }
        }
      }
    }
  }

  // 4. Bank entries
  const bankEntries = Array.isArray(safeBody.banks) ? safeBody.banks : [];
  const seenBankCodes = new Set();
  for (const entry of bankEntries) {
    const code = String(entry?.code || '').trim();
    const bankMeta = banksByCode.get(code);
    if (!bankMeta) {
      errors.push(`Banco "${code || '?'}" no existe en la configuración.`);
      continue;
    }
    if (seenBankCodes.has(code)) {
      errors.push(`Banco "${code}" está duplicado en la apertura.`);
      continue;
    }
    seenBankCodes.add(code);

    const amount = isValidNumber(entry.amount) ? round2(entry.amount) : null;
    if (amount === null) {
      errors.push(`Banco ${bankMeta.label}: captura un saldo válido (se permite 0.00).`);
      continue;
    }
    let rate = 1;
    if (bankMeta.currency === 'USD') {
      const parsedRate = isValidNumber(entry.rate) ? round8(entry.rate) : null;
      if (parsedRate === null || parsedRate <= 0) {
        errors.push(`Banco ${bankMeta.label} (USD): el tipo de cambio MXN/USD es obligatorio (> 0).`);
        continue;
      }
      rate = parsedRate;
    } else if (entry.rate !== undefined && entry.rate !== null && entry.rate !== '' && Number(entry.rate) !== 1) {
      errors.push(`Banco ${bankMeta.label} (MXN): el tipo de cambio debe ser 1.`);
      continue;
    }

    const mxn = round2(amount * rate);
    if (mxn !== 0) {
      computedLines.push({
        source: 'bank',
        code: bankMeta.account_code,
        debit: mxn > 0 ? mxn : 0,
        credit: mxn < 0 ? round2(-mxn) : 0,
        section: 'bancos',
        reference: bankMeta.code,
        detail:
          bankMeta.currency === 'USD'
            ? `${bankMeta.label} (${amount.toFixed(2)} USD × ${rate})`
            : bankMeta.label,
      });
    }
  }

  // 5. Channels completeness check
  const channels = Array.isArray(safeBody.channels) ? safeBody.channels : [];
  const activeWarehouses = Array.isArray(warehouses) ? warehouses : [];
  const channelByWarehouse = new Map();
  let channelsValid = activeWarehouses.length > 0;
  for (const ch of channels) {
    if (!ch?.warehouse_id) continue;
    channelByWarehouse.set(ch.warehouse_id, ch);
    if (ch.channel !== 'central' && ch.channel !== 'pro') channelsValid = false;
    if (ch.channel === 'central' && ch.pro_id) channelsValid = false;
    if (ch.channel === 'pro' && !ch.pro_id) channelsValid = false;
  }
  const missingChannelWarehouses = activeWarehouses.filter((w) => !channelByWarehouse.has(w.id));
  if (missingChannelWarehouses.length > 0) {
    channelsValid = false;
  }

  // 6. Commercial stock completeness check (for activate_inventory)
  let commercialStockValid = true;
  const seenProOrigins = new Set();
  for (const row of stockRows) {
    const ch = channelByWarehouse.get(row.warehouse_id);
    const qty = Number(row.qty);
    const cost = Number(row.cost);
    if (!ch || !Number.isInteger(qty) || qty <= 0 || !Number.isFinite(cost) || cost <= 0) {
      commercialStockValid = false;
      break;
    }
    if (ch.channel === 'pro') {
      const price = Number(row.price);
      const deliveredOn = String(row.delivered_on || '');
      const originKey = `${row.warehouse_id}:${row.origin_line}`;
      if (
        !row.origin_line ||
        seenProOrigins.has(originKey) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(deliveredOn) ||
        (startsValidFormat && deliveredOn >= starts) ||
        !Number.isFinite(price) ||
        price <= 0
      ) {
        commercialStockValid = false;
        break;
      }
      seenProOrigins.add(originKey);
    }
  }

  // 7. Totals & balance
  const totalDebit = round2(computedLines.reduce((acc, l) => acc + (Number(l.debit) || 0), 0)) || 0;
  const totalCredit = round2(computedLines.reduce((acc, l) => acc + (Number(l.credit) || 0), 0)) || 0;
  const difference = round2(totalDebit - totalCredit) || 0;
  const balanced = totalDebit > 0 && difference === 0;

  // 8. Active banks coverage
  const missingActiveBanks = (banks || [])
    .filter((b) => b.is_active && !seenBankCodes.has(b.code))
    .map((b) => b.code);

  // 9. Final certification checklist
  const finalChecklist = [
    {
      id: 'period',
      label: `Periodo inicial ${starts || '—'} abierto`,
      ok: startsPeriodOpen,
    },
    {
      id: 'inventory_active',
      label: 'Costos comerciales de inventario activados',
      ok: Boolean(inventoryActive),
    },
    {
      id: 'zero_holds',
      label: `Cero bloqueos de costo pendientes (${Number(holdsCount) || 0})`,
      ok: Number(holdsCount) === 0,
    },
    {
      id: 'active_banks',
      label:
        missingActiveBanks.length === 0
          ? 'Todos los bancos activos informados (incluido $0.00)'
          : `Faltan bancos activos: ${missingActiveBanks.join(', ')}`,
      ok: missingActiveBanks.length === 0,
    },
    {
      id: 'stock_accounting',
      label: 'Costo contable uniforme (book_cost) y cuenta exclusiva en todo el stock',
      ok: stockRows.length === 0 || stockAccountingIncluded,
    },
    {
      id: 'balanced',
      label: 'Cargos = Abonos MXN (> $0.00) sin errores de validación',
      ok: balanced && errors.length === 0,
    },
  ];

  const canActivateInventory =
    startsPeriodOpen && !inventoryActive && channelsValid && commercialStockValid && errors.length === 0;

  const canCertifyFinal = finalChecklist.every((item) => item.ok);

  return {
    totalDebit,
    totalCredit,
    difference,
    balanced,
    computedLines,
    stockAccountingIncluded,
    stockAccountingPending,
    stockAccountCodes: Array.from(stockAccountCodes),
    channelsValid,
    missingChannelWarehouses,
    commercialStockValid,
    missingActiveBanks,
    canActivateInventory,
    canCertifyFinal,
    finalChecklist,
    errors,
    warnings,
  };
}

/**
 * Normalizes a draft body into the exact JSON payload expected by public.opening_save.
 * When inventoryActive is true, preserves lockedRows and lockedChannels verbatim
 * (updating only book_cost and account_code on stock) to guarantee strict match
 * against 070800's post-activation lock check.
 */
export function buildOpeningProvisionalPayload({
  body,
  banks = [],
  inventoryActive = false,
  lockedBody = null,
}) {
  const safeBody = body || createEmptyOpeningBody('');
  const banksByCode = new Map((banks || []).map((b) => [b.code, b]));

  const cleanBanks = (safeBody.banks || [])
    .filter((b) => b && hasText(b.code) && banksByCode.has(String(b.code).trim()))
    .map((b) => {
      const code = String(b.code).trim();
      const meta = banksByCode.get(code);
      const amount = round2(b.amount);
      if (meta.currency === 'USD') {
        return { code, amount, rate: round8(b.rate) };
      }
      return { code, amount, rate: 1 };
    });

  const cleanLines = (safeBody.lines || [])
    .filter((l) => l && hasText(l.code))
    .map((l) => {
      const out = {
        code: String(l.code).trim(),
        debit: round2(l.debit || 0) || 0,
        credit: round2(l.credit || 0) || 0,
      };
      if (hasText(l.section)) out.section = String(l.section).trim();
      if (hasText(l.reference)) out.reference = String(l.reference).trim();
      if (hasText(l.detail)) out.detail = String(l.detail).trim();
      return out;
    });

  if (inventoryActive && lockedBody) {
    const lockedStock = Array.isArray(lockedBody.stock) ? lockedBody.stock : [];
    const currentStock = Array.isArray(safeBody.stock) ? safeBody.stock : [];
    const mergedStock = lockedStock.map((orig, idx) => {
      const next = { ...orig };
      const edited = currentStock[idx];
      if (edited) {
        if (isValidNumber(edited.book_cost) && Number(edited.book_cost) > 0) {
          next.book_cost = Number(edited.book_cost);
        } else {
          delete next.book_cost;
        }
        if (hasText(edited.account_code)) {
          next.account_code = String(edited.account_code).trim();
        } else {
          delete next.account_code;
        }
      }
      return next;
    });

    return {
      starts: lockedBody.starts,
      banks: cleanBanks,
      lines: cleanLines,
      channels: Array.isArray(lockedBody.channels) ? lockedBody.channels : [],
      stock: mergedStock,
    };
  }

  const cleanChannels = (safeBody.channels || [])
    .filter((c) => c && c.warehouse_id && (c.channel === 'central' || c.channel === 'pro'))
    .map((c) => ({
      warehouse_id: c.warehouse_id,
      channel: c.channel,
      pro_id: c.channel === 'pro' ? c.pro_id || null : null,
    }));

  const channelByWh = new Map(cleanChannels.map((c) => [c.warehouse_id, c]));

  const cleanStock = (safeBody.stock || []).map((s) => {
    const ch = channelByWh.get(s.warehouse_id);
    const out = {
      warehouse_id: s.warehouse_id,
      product_id: s.product_id,
      qty: Number(s.qty),
      cost: Number(s.cost),
    };
    if (isValidNumber(s.book_cost) && Number(s.book_cost) > 0) {
      out.book_cost = Number(s.book_cost);
    }
    if (hasText(s.account_code)) {
      out.account_code = String(s.account_code).trim();
    }
    if (ch?.channel === 'pro') {
      out.origin_line = s.origin_line;
      out.delivered_on = String(s.delivered_on || '').trim();
      out.price = Number(s.price);
    }
    return out;
  });

  return {
    starts: String(safeBody.starts || '').trim(),
    banks: cleanBanks,
    lines: cleanLines,
    channels: cleanChannels,
    stock: cleanStock,
  };
}

/**
 * Checks whether reconstructed stock from opening_stock() matches the summed qty
 * per (warehouse_id, product_id) in draft stock rows (supporting split PRO layers).
 */
export function compareStockWithSnapshot(snapshotRows = [], draftStockRows = []) {
  const expected = new Map();
  for (const row of snapshotRows || []) {
    const key = `${row.warehouse_id}::${row.product_id}`;
    expected.set(key, {
      warehouse_id: row.warehouse_id,
      product_id: row.product_id,
      sku: row.sku,
      name: row.name,
      expectedQty: Number(row.qty || 0),
      draftQty: 0,
    });
  }

  for (const row of draftStockRows || []) {
    const key = `${row.warehouse_id}::${row.product_id}`;
    const qty = Number(row.qty) || 0;
    if (expected.has(key)) {
      expected.get(key).draftQty += qty;
    } else {
      expected.set(key, {
        warehouse_id: row.warehouse_id,
        product_id: row.product_id,
        sku: row.sku || '—',
        name: row.name || '',
        expectedQty: 0,
        draftQty: qty,
      });
    }
  }

  const mismatches = [];
  const negatives = [];
  for (const item of expected.values()) {
    if (item.expectedQty < 0) negatives.push(item);
    if (item.expectedQty !== item.draftQty) mismatches.push(item);
  }
  return {
    matches: mismatches.length === 0 && negatives.length === 0,
    mismatches,
    negatives,
  };
}

/**
 * Classifies an opening_stock error when the cutoff date has not occurred yet
 * (so the UI can display a helpful pre-cutoff notice instead of a red failure).
 */
export function isPreCutoffError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('corte o página inválida') ||
    msg.includes('corte aún no ocurre') ||
    msg.includes('aún no ocurre')
  );
}

/**
 * Detects whether the 070800 opening RPCs are not yet deployed in Supabase.
 */
export function isOpeningRpcMissingError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('could not find the function') &&
    (msg.includes('opening_read') || msg.includes('opening_save') || msg.includes('opening_stock'))
  );
}
