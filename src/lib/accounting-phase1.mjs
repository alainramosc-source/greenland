export const ACCOUNTING_PAGE_SIZE = 200;

export const COST_HOLD_LABELS = {
  opening_required: 'Apertura pendiente',
  channel_required: 'Bodega sin canal',
  channel_mismatch: 'Canal incompatible',
  central_shortage: 'Existencia central insuficiente',
  pro_shortage: 'Capa PRO insuficiente',
  credit_mismatch: 'Crédito de traspaso distinto',
  destination_terms_required: 'Traspaso requiere términos destino',
  pro_adjustment_terms_required: 'Ajuste PRO requiere capas',
  adjustment_cost_required: 'Ajuste sin costo de referencia',
  original_cost_required: 'Devolución sin costo original',
  legacy_return_requires_reconciliation: 'Devolución histórica por conciliar',
};

export const FINANCE_KIND_LABELS = {
  invoice: 'Factura de Proveedor',
  payment: 'Pago Ejecutado',
  fx_purchase: 'Compra de Dólares',
  bsl_advance: 'Anticipo a Agencia Aduanal',
  bsl_apply: 'Comprobación Aduanal',
  bsl_refund: 'Devolución de Agencia Aduanal',
};

export function translateHoldReason(reason) {
  if (!reason) return null;
  return COST_HOLD_LABELS[reason] || reason;
}

export function round2(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

export function round8(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1e8) / 1e8;
}

export function getPendingFinanceStorageKey(userId, company) {
  if (!userId || !company) return null;
  return `greenland:finance_record_pending:${userId}:${company}`;
}

export function savePendingFinanceRequest(storage, userId, company, record) {
  const key = getPendingFinanceStorageKey(userId, company);
  if (!key || !storage) return false;
  try {
    const raw = JSON.stringify(record);
    storage.setItem(key, raw);
    return storage.getItem(key) === raw;
  } catch {
    return false;
  }
}

export function loadPendingFinanceRequest(storage, userId, company) {
  const key = getPendingFinanceStorageKey(userId, company);
  if (!key || !storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.requestId || !parsed.args) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingFinanceRequest(storage, userId, company) {
  const key = getPendingFinanceStorageKey(userId, company);
  if (!key || !storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage removal errors
  }
}

/**
 * Checks whether a date YYYY-MM-DD falls inside an open accounting period.
 */
export function isDateInOpenPeriod(day, periods = []) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return false;
  const monthStart = `${String(day).slice(0, 7)}-01`;
  return (periods || []).some((p) => p.month_start === monthStart && p.closed === false);
}

/**
 * Returns today's Monterrey date ONLY if it falls inside an open period;
 * otherwise returns '' (never invents a hardcoded year or date).
 */
export function getInitialOpenPeriodDay(periods = [], todayIso = null) {
  const candidate =
    todayIso ||
    new Date().toLocaleDateString('en-CA', { timeZone: 'America/Monterrey' });
  if (isDateInOpenPeriod(candidate, periods)) return candidate;
  return '';
}

/**
 * Paginates an authorized accounting RPC (`accounting_dashboard` or `finance_read`)
 * until an incomplete page is returned, per CONTABILIDAD_2027_RPC_FASE1.md.
 */
export async function fetchAllAccountingPages(supabase, rpcName, view, pageSize = ACCOUNTING_PAGE_SIZE) {
  const limit = Math.min(Math.max(Number(pageSize) || 100, 1), 250);
  const all = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase.rpc(rpcName, {
      p_view: view,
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
 * Groups raw bank_transactions rows by request_id so paired legs of an
 * fx_purchase (source MXN + target USD) render together cleanly.
 */
export function groupBankTransactionsByRequest(rows = []) {
  const map = new Map();
  for (const row of rows || []) {
    const key = row.request_id;
    if (!map.has(key)) {
      map.set(key, {
        request_id: key,
        day: row.day,
        kind: row.kind,
        actor: row.actor,
        body: row.body || {},
        legs: [],
      });
    }
    map.get(key).legs.push({
      bank: row.bank,
      amount: Number(row.amount || 0),
      currency: row.currency,
    });
  }
  return Array.from(map.values());
}

/**
 * Checks whether a recorded finance_request_status response matches a pending attempt.
 */
// JSONB may reorder object keys. Array order and value types must match.
function sameJson(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

export function isFinanceRejection(error) {
  // Only explicit database validation errors establish a rollback.
  return ['P0001', '23505', '23503', '23514', '23502', '22P02', '22003', '22007', '22008'].includes(error?.code);
}

export function matchesPendingFinanceRecord(statusRes, pendingArgs) {
  if (!statusRes || statusRes.status !== 'recorded' || !pendingArgs) return false;
  return (
    statusRes.id === pendingArgs.p_request_id &&
    statusRes.kind === pendingArgs.p_kind &&
    statusRes.day === pendingArgs.p_day &&
    Boolean(pendingArgs.p_data) && sameJson(statusRes.data, pendingArgs.p_data)
  );
}

/**
 * Builds and validates arguments for public.finance_record(p_request_id, p_kind, p_day, p_data)
 * using strictly dynamic bank accounts from finance_read('banks').
 */
export function buildFinanceRecordPayload({ requestId, kind, day, form = {}, banks = [] }) {
  if (!requestId) {
    return { valid: false, error: 'Falta el identificador único de operación.' };
  }
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(String(day).trim())) {
    return { valid: false, error: 'Selecciona una fecha efectiva válida dentro de un periodo abierto.' };
  }
  const reference = String(form.reference || '').trim();
  if (!reference) {
    return { valid: false, error: 'La referencia documental o bancaria es obligatoria.' };
  }

  const amount = round2(form.amount);
  if (amount === null || amount <= 0) {
    return { valid: false, error: 'El importe debe ser mayor a 0 (máximo 2 decimales).' };
  }

  const activeBanksByCode = new Map(
    (banks || []).filter((b) => b.is_active).map((b) => [b.code, b])
  );

  if (kind === 'invoice') {
    const supplier = String(form.supplier || '').trim();
    const folio = String(form.folio || '').trim();
    const currency = String(form.currency || 'USD').toUpperCase();
    if (!supplier || !folio) {
      return { valid: false, error: 'Proveedor y folio de factura son obligatorios.' };
    }
    if (currency !== 'MXN' && currency !== 'USD') {
      return { valid: false, error: 'La moneda debe ser MXN o USD.' };
    }
    const baseRate = currency === 'MXN' ? 1 : round8(form.base_rate);
    if (baseRate === null || baseRate <= 0) {
      return { valid: false, error: 'Captura el tipo de cambio base (MXN por USD).' };
    }
    const data = { reference, supplier, folio, currency, amount, base_rate: baseRate };
    const dueDate = String(form.due_date || '').trim();
    if (dueDate) data.due_date = dueDate;
    return { valid: true, args: { p_request_id: requestId, p_kind: kind, p_day: day, p_data: data } };
  }

  if (kind === 'payment') {
    const bankCode = String(form.bank || '').trim();
    const bankObj = activeBanksByCode.get(bankCode);
    if (!bankObj) {
      return { valid: false, error: 'Selecciona una cuenta bancaria activa.' };
    }
    const supplier = String(form.supplier || '').trim();
    const concept = String(form.concept || '').trim();
    if (!supplier || !concept) {
      return { valid: false, error: 'Beneficiario / proveedor y concepto son obligatorios.' };
    }
    const data = { reference, bank: bankCode, supplier, amount, concept };
    if (bankObj.currency === 'USD') {
      const rate = round8(form.rate);
      if (rate === null || rate <= 0) {
        return { valid: false, error: 'Captura el tipo de cambio del pago en USD.' };
      }
      data.rate = rate;
    }

    const rawAllocs = Array.isArray(form.allocations) ? form.allocations : [];
    const activeAllocs = rawAllocs
      .map((a) => ({ invoice_id: a.invoice_id, amount: round2(a.amount) }))
      .filter((a) => a.invoice_id && a.amount !== null && a.amount > 0);

    if (activeAllocs.length > 0) {
      const allocSum = round2(activeAllocs.reduce((acc, a) => acc + a.amount, 0));
      if (allocSum !== amount) {
        return {
          valid: false,
          error: `La suma aplicada a facturas ($${allocSum.toLocaleString('es-MX', { minimumFractionDigits: 2 })}) debe coincidir exactamente con el monto del pago ($${amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}).`,
        };
      }
      data.allocations = activeAllocs;
    }
    return { valid: true, args: { p_request_id: requestId, p_kind: kind, p_day: day, p_data: data } };
  }

  if (kind === 'fx_purchase') {
    const sourceCode = String(form.source_bank || '').trim();
    const targetCode = String(form.target_bank || '').trim();
    const sourceBank = activeBanksByCode.get(sourceCode);
    const targetBank = activeBanksByCode.get(targetCode);
    if (!sourceBank || sourceBank.currency !== 'MXN') {
      return { valid: false, error: 'Selecciona una cuenta bancaria origen activa en MXN.' };
    }
    if (!targetBank || targetBank.currency !== 'USD') {
      return { valid: false, error: 'Selecciona una cuenta bancaria destino activa en USD.' };
    }
    const usd = round2(form.usd);
    if (usd === null || usd <= 0) {
      return { valid: false, error: 'Captura los dólares adquiridos (USD > 0).' };
    }
    const rawFee =
      form.fee_mxn === '' || form.fee_mxn === null || form.fee_mxn === undefined
        ? 0
        : round2(form.fee_mxn);
    if (rawFee === null || rawFee < 0) {
      return { valid: false, error: 'La comisión bancaria debe ser 0 o positiva.' };
    }
    return {
      valid: true,
      args: {
        p_request_id: requestId,
        p_kind: kind,
        p_day: day,
        p_data: {
          reference,
          source_bank: sourceCode,
          target_bank: targetCode,
          amount,
          usd,
          fee_mxn: rawFee,
        },
      },
    };
  }

  if (kind === 'bsl_advance' || kind === 'bsl_apply' || kind === 'bsl_refund') {
    const agency = String(form.agency || '').trim();
    const caseRef = String(form.case_ref || '').trim().toUpperCase();
    if (!agency) {
      return { valid: false, error: 'Captura el nombre de la agencia aduanal.' };
    }
    if (!caseRef) {
      return { valid: false, error: 'Captura la referencia aduanal del expediente.' };
    }
    const data = { reference, agency, case_ref: caseRef, amount };
    if (kind !== 'bsl_apply') {
      const bankCode = String(form.bank || '').trim();
      const bankObj = activeBanksByCode.get(bankCode);
      if (!bankObj || bankObj.currency !== 'MXN') {
        return { valid: false, error: 'Anticipos y devoluciones aduanales requieren una cuenta bancaria activa en MXN.' };
      }
      data.bank = bankCode;
    }
    return { valid: true, args: { p_request_id: requestId, p_kind: kind, p_day: day, p_data: data } };
  }

  return { valid: false, error: 'Tipo de operación financiera no reconocido.' };
}

/**
 * Validates bank account creation/edit payload for public.finance_bank_save.
 */
export function buildBankSavePayload({ action, form = {} }) {
  const code = String(form.code || '').trim().toUpperCase();
  if (!code) return { valid: false, error: 'El código único de cuenta bancaria es obligatorio.' };

  if (action === 'activate' || action === 'deactivate') {
    return { valid: true, args: { p_action: action, p_data: { code } } };
  }

  const label = String(form.label || '').trim();
  const bankName = String(form.bank_name || '').trim();
  const last4 = String(form.account_number_last4 || '').trim();
  const clabe = String(form.clabe || '').trim();

  if (!label || !bankName) {
    return { valid: false, error: 'Alias e institución bancaria son obligatorios.' };
  }
  if (last4 && !/^[0-9]{4}$/.test(last4)) {
    return { valid: false, error: 'Los últimos 4 dígitos deben ser exactamente 4 números (conserva ceros iniciales).' };
  }
  if (clabe && !/^[0-9]{18}$/.test(clabe)) {
    return { valid: false, error: 'La CLABE debe tener exactamente 18 dígitos (conserva ceros iniciales).' };
  }

  if (action === 'create') {
    const currency = String(form.currency || '').toUpperCase();
    const accountCode = String(form.account_code || '').trim();
    if (currency !== 'MXN' && currency !== 'USD') {
      return { valid: false, error: 'Selecciona la moneda (MXN o USD).' };
    }
    if (!accountCode) {
      return { valid: false, error: 'Selecciona una cuenta contable deudora e imputable exclusiva.' };
    }
    if (!last4 && !clabe) {
      return { valid: false, error: 'Captura al menos los últimos 4 dígitos de cuenta o la CLABE (18 dígitos).' };
    }
    const data = { code, label, bank_name: bankName, currency, account_code: accountCode };
    if (last4) data.account_number_last4 = last4;
    if (clabe) data.clabe = clabe;
    return { valid: true, args: { p_action: 'create', p_data: data } };
  }

  if (action === 'edit') {
    const data = { code, label, bank_name: bankName };
    if (form.account_number_last4 !== undefined) {
      data.account_number_last4 = last4;
    }
    if (form.clearClabe) {
      if (!last4) {
        return { valid: false, error: 'Para vaciar la CLABE debes conservar los últimos 4 dígitos de cuenta.' };
      }
      data.clabe = '';
    } else if (clabe) {
      data.clabe = clabe;
    }
    return { valid: true, args: { p_action: 'edit', p_data: data } };
  }

  return { valid: false, error: 'Acción bancaria inválida.' };
}
