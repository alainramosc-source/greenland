import {
  createEmptyOpeningBody,
  cloneOpeningBody,
  sameOpeningJson,
  evaluateOpeningDraft,
  buildOpeningProvisionalPayload,
  compareStockWithSnapshot,
  isPreCutoffError,
  isOpeningRpcMissingError,
  fetchAllOpeningStock,
} from './accounting-opening.mjs';

test('no trunca cantidades fraccionarias aunque todavía falte costo contable', () => {
  const body = {...createEmptyOpeningBody(), stock:[{qty:'1.5', cost:10}]};
  expect(buildOpeningProvisionalPayload({body,banks:[]}).stock[0].qty).toBe(1.5);
  expect(evaluateOpeningDraft({body,banks:[],accounts:[],warehouses:[],periods:[]}).errors.join(' ')).toMatch(/entero positivo/);
});

const ACCOUNTS = [
  { code: '1101', label: 'Caja', nature: 'debit', postable: true },
  { code: '1102', label: 'Banco MXN', nature: 'debit', postable: true },
  { code: '1104', label: 'Banco USD', nature: 'debit', postable: true },
  { code: '1131', label: 'Inventario Central', nature: 'debit', postable: true },
  { code: '1132', label: 'Inventario PRO', nature: 'debit', postable: true },
  { code: '3101', label: 'Capital Social', nature: 'credit', postable: true },
  { code: '1000', label: 'Activo', nature: 'debit', postable: false },
];

const BANKS = [
  { code: 'B-MXN', currency: 'MXN', account_code: '1102', label: 'Banco MXN', is_active: true },
  { code: 'B-USD', currency: 'USD', account_code: '1104', label: 'Banco USD', is_active: true },
];

const WAREHOUSES = [
  { id: 'wh-central', name: 'Bodega Central' },
  { id: 'wh-pro', name: 'Bodega PRO' },
];

const OPEN_PERIODS = [{ month_start: '2027-01-01', closed: false }];

describe('accounting-opening pure helpers', () => {
  test('createEmptyOpeningBody contains zero hardcoded dates or company data', () => {
    const empty = createEmptyOpeningBody();
    expect(empty).toEqual({
      starts: '',
      banks: [],
      lines: [],
      channels: [],
      stock: [],
    });
  });

  test('evaluateOpeningDraft computes bank MXN conversion, zero-balance explicit, and overdraft', () => {
    const body = {
      starts: '2027-01-01',
      banks: [
        { code: 'B-MXN', amount: 0, rate: 1 },
        { code: 'B-USD', amount: 100.5, rate: 20.1234 },
      ],
      lines: [{ code: '3101', debit: 0, credit: 2022.4, section: 'capital', reference: 'AP-1', detail: 'Saldo inicial' }],
      channels: [],
      stock: [],
    };
    const res = evaluateOpeningDraft({
      body,
      banks: BANKS,
      accounts: ACCOUNTS,
      warehouses: WAREHOUSES,
      openPeriods: OPEN_PERIODS,
    });
    expect(res.errors).toEqual([]);
    expect(res.totalDebit).toBe(2022.4);
    expect(res.totalCredit).toBe(2022.4);
    expect(res.balanced).toBe(true);
    expect(res.missingActiveBanks).toEqual([]);
    // Zero-balance MXN bank should not generate a 0-amount line
    expect(res.computedLines.some((l) => l.code === '1102')).toBe(false);
  });

  test('evaluateOpeningDraft requires rate > 0 on USD bank even when amount is 0', () => {
    const body = {
      starts: '2027-01-01',
      banks: [{ code: 'B-USD', amount: 0, rate: 0 }],
      lines: [],
      channels: [],
      stock: [],
    };
    const res = evaluateOpeningDraft({
      body,
      banks: BANKS,
      accounts: ACCOUNTS,
      warehouses: WAREHOUSES,
      openPeriods: OPEN_PERIODS,
    });
    expect(res.errors.some((e) => e.includes('tipo de cambio'))).toBe(true);
  });

  test('evaluateOpeningDraft rejects repeating bank account_code in manual lines', () => {
    const body = {
      starts: '2027-01-01',
      banks: [{ code: 'B-MXN', amount: 500, rate: 1 }],
      lines: [{ code: '1102', debit: 500, credit: 0, section: 'caja' }],
      channels: [],
      stock: [],
    };
    const res = evaluateOpeningDraft({
      body,
      banks: BANKS,
      accounts: ACCOUNTS,
      warehouses: WAREHOUSES,
      openPeriods: OPEN_PERIODS,
    });
    expect(res.errors.some((e) => e.includes('sección Bancos'))).toBe(true);
  });

  test('stock excludes entire inventory block from provisional balance when any book_cost or account_code is missing', () => {
    const body = {
      starts: '2027-01-01',
      banks: [{ code: 'B-MXN', amount: 1000, rate: 1 }],
      lines: [],
      channels: [
        { warehouse_id: 'wh-central', channel: 'central', pro_id: null },
        { warehouse_id: 'wh-pro', channel: 'pro', pro_id: 'dist-1' },
      ],
      stock: [
        { warehouse_id: 'wh-central', product_id: 'p-1', qty: 10, cost: 21, book_cost: 20, account_code: '1131' },
        { warehouse_id: 'wh-pro', product_id: 'p-1', qty: 5, cost: 19, price: 25, origin_line: 'uuid-1', delivered_on: '2026-12-01' },
      ],
    };
    const res = evaluateOpeningDraft({
      body,
      banks: BANKS,
      accounts: ACCOUNTS,
      warehouses: WAREHOUSES,
      openPeriods: OPEN_PERIODS,
    });
    expect(res.stockAccountingPending).toBe(true);
    expect(res.stockAccountingIncluded).toBe(false);
    // Only the $1,000 bank line is included in totalDebit
    expect(res.totalDebit).toBe(1000);
    expect(res.canActivateInventory).toBe(true);
    expect(res.canCertifyFinal).toBe(false);
  });

  test('stock uses book_cost (never commercial cost) and rejects non-uniform book_cost across warehouses for same SKU', () => {
    const body = {
      starts: '2027-01-01',
      banks: [
        { code: 'B-MXN', amount: 1000, rate: 1 },
        { code: 'B-USD', amount: 0, rate: 20 },
      ],
      lines: [{ code: '3101', debit: 0, credit: 1300, section: 'capital' }],
      channels: [
        { warehouse_id: 'wh-central', channel: 'central', pro_id: null },
        { warehouse_id: 'wh-pro', channel: 'pro', pro_id: 'dist-1' },
      ],
      stock: [
        { warehouse_id: 'wh-central', product_id: 'p-1', qty: 10, cost: 99, book_cost: 20, account_code: '1131' },
        { warehouse_id: 'wh-pro', product_id: 'p-1', qty: 5, cost: 88, price: 110, origin_line: 'uuid-1', delivered_on: '2026-12-01', book_cost: 20, account_code: '1132' },
      ],
    };
    const okRes = evaluateOpeningDraft({
      body,
      banks: BANKS,
      accounts: ACCOUNTS,
      warehouses: WAREHOUSES,
      openPeriods: OPEN_PERIODS,
      inventoryActive: true,
      holdsCount: 0,
    });
    expect(okRes.errors).toEqual([]);
    // 1000 bank + 10*20 (1131) + 5*20 (1132) = 1300 (ignores cost 99 & 88)
    expect(okRes.totalDebit).toBe(1300);
    expect(okRes.totalCredit).toBe(1300);
    expect(okRes.canCertifyFinal).toBe(true);

    // Now break uniformity on book_cost for same SKU
    const badBody = cloneOpeningBody(body);
    badBody.stock[1].book_cost = 22;
    const badRes = evaluateOpeningDraft({
      body: badBody,
      banks: BANKS,
      accounts: ACCOUNTS,
      warehouses: WAREHOUSES,
      openPeriods: OPEN_PERIODS,
      inventoryActive: true,
      holdsCount: 0,
    });
    expect(badRes.errors.some((e) => e.includes('idéntico en todas las bodegas'))).toBe(true);
    expect(badRes.canCertifyFinal).toBe(false);
  });

  test('buildOpeningProvisionalPayload preserves locked commercial stock & channels after inventory activation', () => {
    const lockedBody = {
      starts: '2027-01-01',
      banks: [{ code: 'B-MXN', amount: 100, rate: 1 }],
      lines: [],
      channels: [{ warehouse_id: 'wh-central', channel: 'central', pro_id: null }],
      stock: [{ warehouse_id: 'wh-central', product_id: 'p-1', qty: 10, cost: 21 }],
    };
    const edited = cloneOpeningBody(lockedBody);
    // Attempt to mutate cost/qty + update book_cost & account_code
    edited.stock[0].cost = 999;
    edited.stock[0].qty = 500;
    edited.stock[0].book_cost = 20;
    edited.stock[0].account_code = '1131';
    edited.channels = [];

    const payload = buildOpeningProvisionalPayload({
      body: edited,
      banks: BANKS,
      inventoryActive: true,
      lockedBody,
    });
    // Locked fields must remain verbatim from lockedBody
    expect(payload.channels).toEqual(lockedBody.channels);
    expect(payload.stock[0]).toEqual({
      warehouse_id: 'wh-central',
      product_id: 'p-1',
      qty: 10,
      cost: 21,
      book_cost: 20,
      account_code: '1131',
    });
  });

  test('compareStockWithSnapshot supports split PRO layers summing to snapshot qty', () => {
    const snapshot = [
      { warehouse_id: 'wh-pro', product_id: 'p-1', sku: 'GL01', name: 'Mesa', qty: 15 },
    ];
    const splitDraft = [
      { warehouse_id: 'wh-pro', product_id: 'p-1', qty: 10 },
      { warehouse_id: 'wh-pro', product_id: 'p-1', qty: 5 },
    ];
    expect(compareStockWithSnapshot(snapshot, splitDraft).matches).toBe(true);

    const mismatched = [{ warehouse_id: 'wh-pro', product_id: 'p-1', qty: 14 }];
    expect(compareStockWithSnapshot(snapshot, mismatched).matches).toBe(false);
  });

  test('sameOpeningJson compares objects regardless of key order', () => {
    expect(sameOpeningJson({ a: 1, b: [1, { x: 2, y: 3 }] }, { b: [1, { y: 3, x: 2 }], a: 1 })).toBe(true);
    expect(sameOpeningJson({ a: 1 }, { a: 2 })).toBe(false);
  });

  test('error classifiers detect pre-cutoff and missing 070800 RPC cleanly', () => {
    expect(isPreCutoffError({ message: 'Corte o página inválida' })).toBe(true);
    expect(isPreCutoffError({ message: 'El corte aún no ocurre' })).toBe(true);
    expect(isPreCutoffError({ message: 'Acceso contable no autorizado' })).toBe(false);
    expect(
      isOpeningRpcMissingError({ message: 'Could not find the function public.opening_read() in the schema cache' })
    ).toBe(true);
    expect(isOpeningRpcMissingError({ message: 'Versión desactualizada, recarga' })).toBe(false);
  });

  test('fetchAllOpeningStock paginates until incomplete page', async () => {
    const calls = [];
    const mockSupabase = {
      rpc: jest.fn(async (fn, args) => {
        calls.push({ fn, args });
        if (args.p_offset === 0) {
          return { data: [{ product_id: 'p1' }, { product_id: 'p2' }], error: null };
        }
        return { data: [{ product_id: 'p3' }], error: null };
      }),
    };
    const res = await fetchAllOpeningStock(mockSupabase, '2027-01-01', 2);
    expect(res.error).toBeNull();
    expect(res.data).toHaveLength(3);
    expect(calls).toHaveLength(2);
    expect(calls[1].args).toEqual({ p_starts: '2027-01-01', p_limit: 2, p_offset: 2 });
  });
});
