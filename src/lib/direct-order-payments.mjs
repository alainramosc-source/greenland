export const DIRECT_PAYMENT_BUCKET = 'payment-receipts';
export const DIRECT_PAYMENT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const DIRECT_PAYMENT_SIGNED_URL_TTL = 60; // seconds

export const ALLOWED_DIRECT_PAYMENT_METHODS = [
  'transferencia',
  'deposito',
  'efectivo',
  'cheque',
  'tarjeta',
];

const EXT_TO_MIME = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const ALLOWED_MIMES = new Set(Object.values(EXT_TO_MIME));

export function getPendingDirectPaymentStorageKey(userId, orderId) {
  if (!userId || !orderId) return null;
  return `greenland:direct_payment_pending:${userId}:${orderId}`;
}

export function loadPendingDirectPayment(storage, userId, orderId) {
  const key = getPendingDirectPaymentStorageKey(userId, orderId);
  if (!key || !storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.requestId || !parsed.args) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function savePendingDirectPayment(storage, userId, orderId, record) {
  const key = getPendingDirectPaymentStorageKey(userId, orderId);
  if (!key || !storage) return false;
  try {
    const raw = JSON.stringify(record);
    storage.setItem(key, raw);
    return storage.getItem(key) === raw;
  } catch {
    return false;
  }
}

export function clearPendingDirectPayment(storage, userId, orderId) {
  const key = getPendingDirectPaymentStorageKey(userId, orderId);
  if (!key || !storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Validates an optional receipt file before uploading to the private
 * `payment-receipts` bucket under `direct-orders/<userId>/<orderId>/<requestId>.<ext>`.
 */
export function validateDirectPaymentReceiptFile(file) {
  if (!file) return { valid: true, ext: null, contentType: null };

  const rawName = String(file.name || '').trim();
  const dotIdx = rawName.lastIndexOf('.');
  const ext = dotIdx > 0 ? rawName.slice(dotIdx + 1).toLowerCase() : '';

  if (!ext || !EXT_TO_MIME[ext]) {
    return {
      valid: false,
      error: 'Formato no permitido. Sube un comprobante PDF, JPG, JPEG, PNG o WEBP.',
    };
  }

  const expectedMime = EXT_TO_MIME[ext];
  const reportedMime = String(file.type || '').trim().toLowerCase();
  if (reportedMime && !ALLOWED_MIMES.has(reportedMime)) {
    return {
      valid: false,
      error: 'El tipo de archivo del comprobante no es válido (usa PDF, JPG, PNG o WEBP).',
    };
  }
  if (
    reportedMime &&
    ((ext === 'pdf' && reportedMime !== 'application/pdf') ||
      (ext !== 'pdf' && reportedMime === 'application/pdf'))
  ) {
    return {
      valid: false,
      error: 'La extensión del archivo no coincide con su contenido.',
    };
  }

  const size = Number(file.size || 0);
  if (!Number.isFinite(size) || size <= 0) {
    return {
      valid: false,
      error: 'El archivo del comprobante está vacío.',
    };
  }
  if (size > DIRECT_PAYMENT_MAX_BYTES) {
    return {
      valid: false,
      error: 'El comprobante supera el tamaño máximo permitido de 10 MB.',
    };
  }

  return {
    valid: true,
    ext,
    contentType: expectedMime,
  };
}

/**
 * Builds the exact relative Storage path required by 20261229070400_direct_order_payments.sql:
 *   direct-orders/<auth.uid()>/<order.id>/<request_id>[_<uploadAttempt>].<ext>
 * On first upload (uploadAttempt === 1) uses `<request_id>.<ext>`.
 * If a previous Storage upload had an uncertain outcome before the RPC ran,
 * incrementing `uploadAttempt` produces a fresh non-colliding path without
 * overwriting objects or assuming a colliding path matches the same bytes.
 */
export function buildDirectPaymentReceiptPath({
  userId,
  orderId,
  requestId,
  ext,
  uploadAttempt = 1,
}) {
  if (!userId || !orderId || !requestId || !ext) {
    throw new Error('Faltan datos para construir la ruta del comprobante.');
  }
  const cleanExt = String(ext).toLowerCase();
  if (!EXT_TO_MIME[cleanExt]) {
    throw new Error('Extensión de comprobante no permitida.');
  }
  const attemptNum = Number(uploadAttempt) || 1;
  const stem = attemptNum > 1 ? `${requestId}_${attemptNum}` : requestId;
  return `direct-orders/${userId}/${orderId}/${stem}.${cleanExt}`;
}

/**
 * Builds normalized arguments for public.register_payment RPC so retries
 * send byte-for-byte identical values under the same p_request_id.
 */
export function buildRegisterPaymentRpcArgs({
  orderId,
  amount,
  paymentMethod,
  reference,
  paymentDate,
  notes,
  receiptUrl,
  requestId,
  fallbackDate,
}) {
  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return { valid: false, error: 'Por favor ingresa un monto válido.' };
  }
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  if (roundedAmount <= 0) {
    return { valid: false, error: 'Por favor ingresa un monto válido.' };
  }

  const normalizedMethod = String(paymentMethod || '').trim().toLowerCase();
  if (!ALLOWED_DIRECT_PAYMENT_METHODS.includes(normalizedMethod)) {
    return { valid: false, error: 'Forma de pago no válida.' };
  }

  if (!orderId) {
    return { valid: false, error: 'Pedido inválido.' };
  }
  if (!requestId) {
    return { valid: false, error: 'Falta el identificador de solicitud.' };
  }

  return {
    valid: true,
    args: {
      p_order_id: orderId,
      p_amount: roundedAmount,
      p_payment_method: normalizedMethod,
      p_reference: reference && String(reference).trim() ? String(reference).trim() : null,
      p_payment_date: paymentDate || fallbackDate,
      p_notes: notes && String(notes).trim() ? String(notes).trim() : null,
      p_receipt_url: receiptUrl && String(receiptUrl).trim() ? String(receiptUrl).trim() : null,
      p_request_id: requestId,
    },
  };
}

/**
 * Classifies the outcome of calling `register_payment`:
 * - 'confirmed': RPC explicitly returned success: true (safe to clear pending state)
 * - 'definitive_reject': RPC explicitly rejected BEFORE insert (no uncertain commit, safe to edit)
 * - 'uncertain': Network/transport error, timeout, or 'Solicitud reutilizada con otros datos'
 *   (MUST preserve pending requestId + original args and verify in order_payments before any new key)
 */
export function classifyRegisterPaymentOutcome({ data, error }) {
  if (!error && data?.success === true) {
    return { kind: 'confirmed', replayed: Boolean(data.replayed) };
  }
  if (error) {
    return {
      kind: 'uncertain',
      message: error.message || 'No se recibió confirmación del servidor.',
    };
  }
  const serverErr = data?.error || 'No se confirmó el registro del pago.';
  if (serverErr.includes('Solicitud reutilizada con otros datos')) {
    return { kind: 'uncertain', message: serverErr };
  }
  if (data && data.success === false) {
    return { kind: 'definitive_reject', message: serverErr };
  }
  return { kind: 'uncertain', message: serverErr };
}

/**
 * Queries public.order_payments by (order_id, direct_request_id) to check
 * whether an uncertain direct payment actually committed on the server.
 */
export async function checkDirectPaymentExists(supabase, orderId, requestId) {
  if (!supabase || !orderId || !requestId) {
    return { status: 'error', payment: null, error: 'Parámetros incompletos' };
  }
  const { data, error } = await supabase
    .from('order_payments')
    .select('id, order_id, amount, payment_method, payment_date, reference, receipt_url, direct_request_id')
    .eq('order_id', orderId)
    .eq('direct_request_id', requestId)
    .maybeSingle();

  if (error) {
    return { status: 'error', payment: null, error: error.message };
  }
  if (data) {
    return { status: 'found', payment: data, error: null };
  }
  return { status: 'not_found', payment: null, error: null };
}

/**
 * Coordinates discarding an uncertain pending direct payment on the server
 * via public.discard_direct_payment_request(p_order_id, p_request_id), which
 * locks the order row to prevent any race with an in-flight register_payment.
 * Returns:
 *  - { status: 'registered' } if the payment already committed
 *  - { status: 'discarded' } if tombstoned on server (safe to mint a new UUID)
 *  - { status: 'error', error } if offline / failed (MUST keep pending lock)
 */
export async function discardDirectPaymentOnServer(supabase, orderId, requestId) {
  if (!supabase || !orderId || !requestId) {
    return { status: 'error', error: 'Parámetros incompletos' };
  }
  try {
    const { data, error } = await supabase.rpc('discard_direct_payment_request', {
      p_order_id: orderId,
      p_request_id: requestId,
    });
    if (error) {
      return { status: 'error', error: error.message || 'No se pudo coordinar el descarte.' };
    }
    if (data?.status === 'registered') {
      return { status: 'registered', error: null };
    }
    if (data?.status === 'discarded') {
      return { status: 'discarded', error: null };
    }
    return { status: 'error', error: 'Respuesta inesperada al descartar solicitud.' };
  } catch (err) {
    return { status: 'error', error: err?.message || 'Error de conexión al descartar solicitud.' };
  }
}
