import {
  fetchAllAccountingPages,
  groupBankTransactionsByRequest,
  buildFinanceRecordPayload,
  buildBankSavePayload,
  translateHoldReason,
  savePendingFinanceRequest,
  loadPendingFinanceRequest,
  clearPendingFinanceRequest,
  getInitialOpenPeriodDay,
  matchesPendingFinanceRecord,
  isFinanceRejection,
} from './accounting-phase1.mjs';

test('recovery checks the whole payment including allocations regardless of JSONB key order', () => {
  const args = {p_request_id:'x', p_kind:'payment', p_day:'2027-01-01',
    p_data:{amount:10, allocations:[{invoice_id:'a', amount:10}]}};
  const status = {status:'recorded', id:'x', kind:'payment', day:args.p_day};
  expect(matchesPendingFinanceRecord(status,args)).toBe(false);
  status.data = {allocations:[{amount:10, invoice_id:'a'}], amount:10};
  expect(matchesPendingFinanceRecord(status,args)).toBe(true);
  status.data.allocations[0].invoice_id='b';
  expect(matchesPendingFinanceRecord(status,args)).toBe(false);
});

test('gateway and incomplete responses never establish rollback', () => {
  expect(isFinanceRejection({message:'Bad Gateway'})).toBe(false);
  expect(isFinanceRejection(null)).toBe(false);
  expect(isFinanceRejection({code:'23514'})).toBe(true);
});

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

describe('accounting-phase1 helpers (configurable, zero-hardcode)', () => {
  const reqId = '11111111-1111-4111-8111-111111111111';
  const invId1 = '22222222-2222-4222-8222-222222222222';
  const invId2 = '33333333-3333-4333-8333-333333333333';

  const BANKS = [
    { code: 'CTA-A', label: 'Operativa MXN', currency: 'MXN', is_active: true },
    { code: 'CTA-B', label: 'Divisas USD', currency: 'USD', is_active: true },
    { code: 'CTA-OLD', label: 'Cuenta Cerrada', currency: 'MXN', is_active: false },
  ];

  test('paginates RPC views until an incomplete page is returned', async () => {
    const calls = [];
    const mockSupabase = {
      rpc: async (name, params) => {
        calls.push({ name, params });
        if (params.p_offset === 0) return { data: [{ id: 1 }, { id: 2 }], error: null };
        return { data: [{ id: 3 }], error: null };
      },
    };

    const res = await fetchAllAccountingPages(mockSupabase, 'accounting_dashboard', 'costs', 2);
    expect(res.error).toBeNull();
    expect(res.data).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(calls).toHaveLength(2);
    expect(calls[1].params.p_offset).toBe(2);
  });

  test('groups paired fx_purchase bank legs under a single request_id', () => {
    const grouped = groupBankTransactionsByRequest([
      { request_id: reqId, bank: 'CTA-A', amount: -18020, currency: 'MXN', kind: 'fx_purchase', day: '2027-01-03', body: { reference: 'FX-1' } },
      { request_id: reqId, bank: 'CTA-B', amount: 1000, currency: 'USD', kind: 'fx_purchase', day: '2027-01-03', body: { reference: 'FX-1' } },
    ]);

    expect(grouped).toHaveLength(1);
    expect(grouped[0].legs).toHaveLength(2);
    expect(grouped[0].legs.map((l) => l.bank)).toEqual(['CTA-A', 'CTA-B']);
  });

  test('does not invent a default date if no matching open period exists', () => {
    expect(getInitialOpenPeriodDay([], '2027-01-15')).toBe('');
    expect(
      getInitialOpenPeriodDay([{ month_start: '2027-01-01', closed: true }], '2027-01-15')
    ).toBe('');
    expect(
      getInitialOpenPeriodDay([{ month_start: '2027-01-01', closed: false }], '2027-01-15')
    ).toBe('2027-01-15');
  });

  test('builds dynamic payment and fx_purchase payloads using configured active banks only', () => {
    const inactiveBank = buildFinanceRecordPayload({
      requestId: reqId,
      kind: 'payment',
      day: '2027-01-06',
      banks: BANKS,
      form: { reference: 'SPEI-1', bank: 'CTA-OLD', supplier: 'Prov', amount: '100', concept: 'Servicio' },
    });
    expect(inactiveBank.valid).toBe(false);

    const usdPayment = buildFinanceRecordPayload({
      requestId: reqId,
      kind: 'payment',
      day: '2027-01-06',
      banks: BANKS,
      form: {
        reference: 'SWIFT-1',
        bank: 'CTA-B',
        supplier: 'Fabricante',
        amount: '700',
        concept: 'Mercancía',
        rate: '18.25',
        allocations: [
          { invoice_id: invId1, amount: '500' },
          { invoice_id: invId2, amount: '200' },
        ],
      },
    });
    expect(usdPayment.valid).toBe(true);
    expect(usdPayment.args.p_data.allocations).toHaveLength(2);

    const fx = buildFinanceRecordPayload({
      requestId: reqId,
      kind: 'fx_purchase',
      day: '2027-01-07',
      banks: BANKS,
      form: {
        reference: 'FX-1',
        source_bank: 'CTA-A',
        target_bank: 'CTA-B',
        amount: '18000',
        usd: '1000',
        fee_mxn: '',
      },
    });
    expect(fx.valid).toBe(true);
    expect(fx.args.p_data).toEqual({
      reference: 'FX-1',
      source_bank: 'CTA-A',
      target_bank: 'CTA-B',
      amount: 18000,
      usd: 1000,
      fee_mxn: 0,
    });
  });

  test('validates customs agency operations with agency + case_ref and dynamic MXN bank', () => {
    const missingAgency = buildFinanceRecordPayload({
      requestId: reqId,
      kind: 'bsl_advance',
      day: '2027-01-08',
      banks: BANKS,
      form: { reference: 'SPEI-2', case_ref: 'MZ27-01', bank: 'CTA-A', amount: '800' },
    });
    expect(missingAgency.valid).toBe(false);

    const bslApply = buildFinanceRecordPayload({
      requestId: reqId,
      kind: 'bsl_apply',
      day: '2027-01-08',
      banks: BANKS,
      form: { reference: 'CTA-1', agency: 'Agencia Norte', case_ref: 'mz27-01', amount: '620' },
    });
    expect(bslApply.valid).toBe(true);
    expect(bslApply.args.p_data).toEqual({
      reference: 'CTA-1',
      agency: 'Agencia Norte',
      case_ref: 'MZ27-01',
      amount: 620,
    });
  });

  test('validates dynamic bank account create/edit preserving leading zeros', () => {
    const created = buildBankSavePayload({
      action: 'create',
      form: {
        code: 'cta-mxn',
        label: 'Cuenta Operativa',
        bank_name: 'Institución Ejemplo',
        currency: 'MXN',
        account_code: '1102',
        account_number_last4: '0042',
        clabe: '012345678901234567',
      },
    });
    expect(created.valid).toBe(true);
    expect(created.args.p_data.account_number_last4).toBe('0042');
    expect(created.args.p_data.clabe).toBe('012345678901234567');

    // Edit omitting clabe preserves existing CLABE
    const edited = buildBankSavePayload({
      action: 'edit',
      form: {
        code: 'CTA-MXN',
        label: 'Cuenta Renombrada',
        bank_name: 'Institución Ejemplo',
        account_number_last4: '0042',
        clabe: '',
      },
    });
    expect(edited.valid).toBe(true);
    expect('clabe' in edited.args.p_data).toBe(false);
  });

  test('persists, reloads, matches and clears pending finance request by user_id and company', () => {
    const storage = createMemoryStorage();
    const record = {
      requestId: reqId,
      args: { p_request_id: reqId, p_kind: 'payment', p_day: '2027-01-03', p_data: { amount: 500 } },
    };

    expect(savePendingFinanceRequest(storage, 'u-1', 'TST250101AAA', record)).toBe(true);
    expect(loadPendingFinanceRequest(storage, 'u-1', 'TST250101AAA')).toEqual(record);
    expect(loadPendingFinanceRequest(storage, 'u-2', 'TST250101AAA')).toBeNull();
    expect(
      matchesPendingFinanceRecord(
        { status: 'recorded', id: reqId, kind: 'payment', day: '2027-01-03', data: { amount: 500 } },
        record.args
      )
    ).toBe(true);

    clearPendingFinanceRequest(storage, 'u-1', 'TST250101AAA');
    expect(loadPendingFinanceRequest(storage, 'u-1', 'TST250101AAA')).toBeNull();
  });

  test('translates known hold reasons to Spanish labels', () => {
    expect(translateHoldReason('opening_required')).toBe('Apertura pendiente');
    expect(translateHoldReason('channel_mismatch')).toBe('Canal incompatible');
  });
});
