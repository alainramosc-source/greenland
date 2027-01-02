import {
  buildCustomsOpeningExcelSheets,
  fetchAllCustomsOpeningPages,
  filterCustomsOpeningPools,
  summarizeCustomsOpeningByUnit,
} from './customs-opening-view.mjs';

function buildSyntheticOpeningPools() {
  const rows = [];
  // 150 PZA pools (some exhausted, some reserved, some billed, some shared family) + 5 SET pools = 155 total
  for (let i = 1; i <= 150; i += 1) {
    const isShared = i <= 3;
    const isExhausted = i % 5 === 0;
    const qty = isExhausted ? 100 : 200;
    const reserved = !isExhausted && i % 4 === 0 ? 20 : 0;
    const billed = isExhausted ? 100 : i % 3 === 0 ? 30 : 0;
    const available = qty - reserved - billed;
    rows.push({
      id: i,
      rev: 2,
      number: `26160001${String(6000000 + i)}`,
      code: isShared ? `FAM-SYN-${i}` : `SKU-SYN-${String(i).padStart(3, '0')}`,
      unit: 'PZA',
      qty,
      reserved,
      billed,
      available,
      state: 'approved',
      skus: isShared ? [`VAR-${i}A`, `VAR-${i}B`, `VAR-${i}C`] : [`SKU-SYN-${String(i).padStart(3, '0')}`],
      evidence: 'Expediente sintético',
    });
  }
  for (let j = 1; j <= 5; j += 1) {
    rows.push({
      id: 150 + j,
      rev: 2,
      number: `26160002${String(6000000 + j)}`,
      code: `MOD-SET-${j}`,
      unit: 'SET',
      qty: 4,
      reserved: j === 1 ? 1 : 0,
      billed: 0,
      available: j === 1 ? 3 : 4,
      state: 'approved',
      skus: [`MOD-SET-${j}`],
      evidence: 'Expediente sintético SET',
    });
  }
  return rows;
}

describe('Block 11 — Apertura documental (customs-opening-view)', () => {
  test('paginates ALL 155 pools pinning p_rev, keeps PZA and SET strictly separated, supports search by SKU/description/pedimento/family, and exports matching Excel sheets', async () => {
    const allPools = buildSyntheticOpeningPools();
    const expectedSummary = summarizeCustomsOpeningByUnit(allPools);
    const serverTotals = expectedSummary.map((u) => ({
      unit: u.unit,
      pools: u.pools,
      available: u.available,
      reserved: u.reserved,
      billed: u.billed,
    }));

    // Simulate paginated customs_read (limit=50 -> 4 pages: 50 + 50 + 50 + 5)
    const readPage = jest.fn(async ({ p_after = 0, p_limit = 50, p_rev = null }) => {
      if (p_after > 0) expect(p_rev).toBe(2); // Must pin rev after page 1!
      const slice = allPools.filter((r) => r.id > p_after).slice(0, p_limit);
      const hasMore = slice.length === p_limit && allPools.some((r) => r.id > slice[slice.length - 1].id);
      return {
        data: {
          rev: 2,
          active: true,
          cutoff: '2026-12-31T23:59:59-06:00',
          sha256: 'a'.repeat(64),
          items: slice,
          next_cursor: hasMore ? slice[slice.length - 1].id : null,
          totals: serverTotals,
        },
        error: null,
      };
    });

    const fetched = await fetchAllCustomsOpeningPages(readPage, { pageSize: 50 });
    expect(fetched.ok).toBe(true);
    expect(fetched.incomplete).toBe(false);
    expect(fetched.pagesLoaded).toBe(4);
    expect(fetched.items).toHaveLength(155);
    expect(fetched.countMatchesTotals).toBe(true);

    const byUnit = summarizeCustomsOpeningByUnit(fetched.items);
    expect(byUnit.map((u) => u.unit)).toEqual(['PZA', 'SET']);
    const pza = byUnit.find((u) => u.unit === 'PZA');
    const setUnit = byUnit.find((u) => u.unit === 'SET');
    expect(pza.pools).toBe(150);
    expect(pza.initial).toBe(pza.available + pza.reserved + pza.billed);
    expect(pza.sharedFamilyPools).toBe(3);
    expect(setUnit).toMatchObject({ pools: 5, initial: 20, reserved: 1, billed: 0, available: 19 });

    // Search by product description, shared variant SKU, family code, and SAT spaced pedimento
    const productsBySku = {
      'VAR-1B': { name: 'Panel Decorativo Sintético' },
      'MOD-SET-1': { name: 'Módulo Expandible Demo' },
    };
    expect(filterCustomsOpeningPools(fetched.items, { query: 'Decorativo', productsBySku })).toHaveLength(1);
    expect(filterCustomsOpeningPools(fetched.items, { query: 'VAR-2C' })).toHaveLength(1);
    expect(filterCustomsOpeningPools(fetched.items, { query: 'FAM-SYN-3' })).toHaveLength(1);
    expect(filterCustomsOpeningPools(fetched.items, { query: '26  16  0002  6000001' })).toHaveLength(1);

    // Filter available vs exhausted vs SET only
    const availableOnly = filterCustomsOpeningPools(fetched.items, { availability: 'AVAILABLE', unit: 'PZA' });
    const exhaustedOnly = filterCustomsOpeningPools(fetched.items, { availability: 'EXHAUSTED', unit: 'PZA' });
    expect(availableOnly.length + exhaustedOnly.length).toBe(150);
    expect(exhaustedOnly.every((p) => p.available === 0)).toBe(true);

    // Full paginated Excel matches totals per unit strictly separated
    const excel = buildCustomsOpeningExcelSheets(fetched.items, {
      rev: fetched.rev,
      active: fetched.active,
      cutoff: fetched.cutoff,
      incomplete: false,
      productsBySku,
    });
    expect(excel.detailRows).toHaveLength(155);
    expect(excel.summaryRows).toHaveLength(2);
    expect(excel.summaryRows.find((r) => r['Unidad'] === 'PZA')['Disponible']).toBe(pza.available);
    expect(excel.summaryRows.find((r) => r['Unidad'] === 'SET')['Disponible']).toBe(19);
    expect(excel.detailRows[0]['Familia Compartida']).toMatch(/3 variantes · saldo único/i);
  });

  test('marks export/load as incomplete if ANY page of customs_read fails mid-pagination', async () => {
    const allPools = buildSyntheticOpeningPools();
    const failingRead = jest.fn(async ({ p_after = 0, p_limit = 50 }) => {
      if (p_after >= 100) {
        return { data: null, error: { message: 'Error de red en página 3' } };
      }
      const slice = allPools.filter((r) => r.id > p_after).slice(0, p_limit);
      return {
        data: { rev: 2, active: true, items: slice, next_cursor: slice[slice.length - 1].id, totals: [] },
        error: null,
      };
    });

    const res = await fetchAllCustomsOpeningPages(failingRead, { pageSize: 50 });
    expect(res.ok).toBe(false);
    expect(res.incomplete).toBe(true);
    expect(res.failedPage).toBe(3);

    const excel = buildCustomsOpeningExcelSheets(res.items, { rev: 2, active: true, incomplete: true });
    expect(excel.summaryRows[0]['Estatus']).toBe('INCOMPLETO (NO DEFINITIVO)');
  });
});
