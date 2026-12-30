import {
  validateDirectPaymentReceiptFile,
  buildDirectPaymentReceiptPath,
  buildRegisterPaymentRpcArgs,
  classifyRegisterPaymentOutcome,
  checkDirectPaymentExists,
  discardDirectPaymentOnServer,
  getPendingDirectPaymentStorageKey,
  loadPendingDirectPayment,
  savePendingDirectPayment,
  clearPendingDirectPayment,
  DIRECT_PAYMENT_MAX_BYTES,
} from './direct-order-payments.mjs';

test('refuses a payment attempt when session storage cannot persist it', () => {
  const record = { requestId: 'r', args: {} };
  expect(savePendingDirectPayment(null, 'u', 'o', record)).toBe(false);
  expect(savePendingDirectPayment({ setItem() { throw new Error('quota'); } }, 'u', 'o', record)).toBe(false);
  expect(savePendingDirectPayment(createMemoryStorage(), 'u', 'o', record)).toBe(true);
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('direct-order-payments helpers', () => {
  const uid = 'c5055cdc-db7a-469d-8c6b-78b44051941b';
  const orderId = '11111111-1111-4111-8111-111111111111';
  const reqId = '22222222-2222-4222-8222-222222222222';

  test('accepts valid PDF/JPG/PNG/WEBP files and normalizes uppercase extension', () => {
    expect(
      validateDirectPaymentReceiptFile({ name: 'SPEI_01.PDF', type: 'application/pdf', size: 12000 })
    ).toEqual({ valid: true, ext: 'pdf', contentType: 'application/pdf' });

    expect(
      validateDirectPaymentReceiptFile({ name: 'ticket.JPG', type: 'image/jpeg', size: 5000 })
    ).toEqual({ valid: true, ext: 'jpg', contentType: 'image/jpeg' });

    expect(
      validateDirectPaymentReceiptFile({ name: 'foto.webp', type: '', size: 4200 })
    ).toEqual({ valid: true, ext: 'webp', contentType: 'image/webp' });
  });

  test('rejects disallowed extensions, mismatched MIME, empty and oversized files', () => {
    expect(
      validateDirectPaymentReceiptFile({ name: 'script.svg', type: 'image/svg+xml', size: 100 }).valid
    ).toBe(false);

    expect(
      validateDirectPaymentReceiptFile({ name: 'fake.pdf', type: 'image/png', size: 100 }).valid
    ).toBe(false);

    expect(
      validateDirectPaymentReceiptFile({ name: 'empty.pdf', type: 'application/pdf', size: 0 }).valid
    ).toBe(false);

    expect(
      validateDirectPaymentReceiptFile({
        name: 'huge.pdf',
        type: 'application/pdf',
        size: DIRECT_PAYMENT_MAX_BYTES + 1,
      }).valid
    ).toBe(false);
  });

  test('builds relative path matching 20261229070400_direct_order_payments.sql regex, including non-colliding storage retries', () => {
    const sqlRegex = new RegExp(
      `^direct-orders/${uid}/${orderId}/[a-zA-Z0-9_-]+\\.(pdf|jpg|jpeg|png|webp)$`
    );

    const firstPath = buildDirectPaymentReceiptPath({
      userId: uid,
      orderId,
      requestId: reqId,
      ext: 'PDF',
      uploadAttempt: 1,
    });
    expect(firstPath).toBe(`direct-orders/${uid}/${orderId}/${reqId}.pdf`);
    expect(sqlRegex.test(firstPath)).toBe(true);

    const retryPath = buildDirectPaymentReceiptPath({
      userId: uid,
      orderId,
      requestId: reqId,
      ext: 'pdf',
      uploadAttempt: 2,
    });
    expect(retryPath).toBe(`direct-orders/${uid}/${orderId}/${reqId}_2.pdf`);
    expect(retryPath).not.toBe(firstPath);
    expect(sqlRegex.test(retryPath)).toBe(true);
  });

  test('builds normalized register_payment RPC args with idempotent request_id and null empty fields', () => {
    const res = buildRegisterPaymentRpcArgs({
      orderId,
      amount: '1500.556',
      paymentMethod: 'Efectivo',
      reference: '   ',
      paymentDate: '2027-01-03',
      notes: '  Pago cliente única ocasión  ',
      receiptUrl: `direct-orders/${uid}/${orderId}/${reqId}.pdf`,
      requestId: reqId,
      fallbackDate: '2027-01-02',
    });

    expect(res).toEqual({
      valid: true,
      args: {
        p_order_id: orderId,
        p_amount: 1500.56,
        p_payment_method: 'efectivo',
        p_reference: null,
        p_payment_date: '2027-01-03',
        p_notes: 'Pago cliente única ocasión',
        p_receipt_url: `direct-orders/${uid}/${orderId}/${reqId}.pdf`,
        p_request_id: reqId,
      },
    });
  });

  test('rejects zero/negative amounts and invalid payment methods', () => {
    expect(
      buildRegisterPaymentRpcArgs({
        orderId,
        amount: 0.001,
        paymentMethod: 'transferencia',
        requestId: reqId,
        fallbackDate: '2027-01-02',
      }).valid
    ).toBe(false);

    expect(
      buildRegisterPaymentRpcArgs({
        orderId,
        amount: 100,
        paymentMethod: 'cripto',
        requestId: reqId,
        fallbackDate: '2027-01-02',
      }).valid
    ).toBe(false);
  });

  test('persists, reloads, and clears pending uncertain payment keyed by userId and orderId', () => {
    const storage = createMemoryStorage();
    const record = {
      requestId: reqId,
      status: 'uncertain',
      args: { p_order_id: orderId, p_amount: 100000, p_request_id: reqId },
    };

    expect(getPendingDirectPaymentStorageKey(uid, orderId)).toBe(
      `greenland:direct_payment_pending:${uid}:${orderId}`
    );
    savePendingDirectPayment(storage, uid, orderId, record);

    expect(loadPendingDirectPayment(storage, uid, orderId)).toEqual(record);
    // Scoped by user and order: another user or order cannot see it
    expect(loadPendingDirectPayment(storage, 'other-user', orderId)).toBeNull();
    expect(loadPendingDirectPayment(storage, uid, 'other-order')).toBeNull();

    clearPendingDirectPayment(storage, uid, orderId);
    expect(loadPendingDirectPayment(storage, uid, orderId)).toBeNull();
  });

  test('classifies transport errors and requestId reuse conflicts as uncertain, while preserving definitive pre-insert rejects', () => {
    expect(
      classifyRegisterPaymentOutcome({ data: { success: true, replayed: false }, error: null })
    ).toEqual({ kind: 'confirmed', replayed: false });

    expect(
      classifyRegisterPaymentOutcome({ data: { success: true, replayed: true }, error: null })
    ).toEqual({ kind: 'confirmed', replayed: true });

    expect(
      classifyRegisterPaymentOutcome({ data: null, error: { message: 'Failed to fetch' } }).kind
    ).toBe('uncertain');

    expect(
      classifyRegisterPaymentOutcome({
        data: { success: false, error: 'Solicitud reutilizada con otros datos' },
        error: null,
      }).kind
    ).toBe('uncertain');

    expect(
      classifyRegisterPaymentOutcome({
        data: { success: false, error: 'Pedido cancelado o rechazado' },
        error: null,
      }).kind
    ).toBe('definitive_reject');
  });

  test('checkDirectPaymentExists resolves found, not_found, and error states cleanly', async () => {
    const makeSupabase = (result) => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => result,
            }),
          }),
        }),
      }),
    });

    const found = await checkDirectPaymentExists(
      makeSupabase({ data: { id: 'pay-99', direct_request_id: reqId, amount: 100000 }, error: null }),
      orderId,
      reqId
    );
    expect(found.status).toBe('found');
    expect(found.payment.id).toBe('pay-99');

    const missing = await checkDirectPaymentExists(
      makeSupabase({ data: null, error: null }),
      orderId,
      reqId
    );
    expect(missing.status).toBe('not_found');

    const failed = await checkDirectPaymentExists(
      makeSupabase({ data: null, error: { message: 'network down' } }),
      orderId,
      reqId
    );
    expect(failed.status).toBe('error');
  });

  test('discardDirectPaymentOnServer handles registered, discarded, and transport error responses', async () => {
    const registered = await discardDirectPaymentOnServer(
      { rpc: async () => ({ data: { status: 'registered' }, error: null }) },
      orderId,
      reqId
    );
    expect(registered).toEqual({ status: 'registered', error: null });

    const discarded = await discardDirectPaymentOnServer(
      { rpc: async () => ({ data: { status: 'discarded' }, error: null }) },
      orderId,
      reqId
    );
    expect(discarded).toEqual({ status: 'discarded', error: null });

    const offline = await discardDirectPaymentOnServer(
      { rpc: async () => ({ data: null, error: { message: 'Failed to fetch' } }) },
      orderId,
      reqId
    );
    expect(offline.status).toBe('error');
  });
});
