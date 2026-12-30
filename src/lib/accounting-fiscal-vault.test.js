import {
  FISCAL_VAULT_LIMITS,
  buildFiscalFiltersPayload,
  validateVaultUploadFiles,
  organizeFiscalSummary,
  isFiscalRpcMissingError,
  createSyntheticFiscalPreviewData,
} from './accounting-fiscal-vault.mjs';

describe('accounting-fiscal-vault pure helpers', () => {
  test('validateVaultUploadFiles accepts XML/ZIP within limits and rejects invalid/excess without omitting', () => {
    const ok = validateVaultUploadFiles([
      { name: 'cfdi_1.xml', size: 4096 },
      { name: 'paquete_octubre.zip', size: 1024 * 1024 },
    ]);
    expect(ok.valid).toBe(true);
    expect(ok.files).toHaveLength(2);
    expect(ok.errors).toEqual([]);

    const badExt = validateVaultUploadFiles([
      { name: 'factura.pdf', size: 2048 },
      { name: 'vacio.xml', size: 0 },
    ]);
    expect(badExt.valid).toBe(false);
    expect(badExt.files).toEqual([]);
    expect(badExt.errors).toHaveLength(2);

    const tooMany = validateVaultUploadFiles(
      Array.from({ length: FISCAL_VAULT_LIMITS.maxFilesPerBatch + 1 }, (_, i) => ({
        name: `f_${i}.xml`,
        size: 100,
      }))
    );
    expect(tooMany.valid).toBe(false);
    expect(tooMany.files).toEqual([]);
    expect(tooMany.errors[0]).toMatch(/límite por lote/i);
  });

  test('organizeFiscalSummary keeps currencies, directions and CFDI types strictly separated (never merges P into I or USD into MXN)', () => {
    const organized = organizeFiscalSummary({
      total_count: 5,
      unverified_count: 5,
      by_group: [
        { currency: 'USD', direction: 'received', type: 'I', count: 1, subtotal: 4200, tax_transferred: 0, tax_withheld: 0, total: 4200 },
        { currency: 'MXN', direction: 'issued', type: 'P', count: 1, subtotal: 0, tax_transferred: 0, tax_withheld: 0, total: 69600 },
        { currency: 'MXN', direction: 'issued', type: 'I', count: 2, subtotal: 120000, tax_transferred: 19200, tax_withheld: 0, total: 139200 },
        { currency: 'MXN', direction: 'received', type: 'I', count: 1, subtotal: 50000, tax_transferred: 8000, tax_withheld: 2000, total: 56000 },
      ],
    });

    expect(organized.totalCount).toBe(5);
    expect(organized.currencies.map((c) => c.currency)).toEqual(['MXN', 'USD']);
    const mxn = organized.currencies[0];
    expect(mxn.issued.map((r) => r.type)).toEqual(['I', 'P']);
    expect(mxn.issued[0].total).toBe(139200);
    expect(mxn.issued[1].total).toBe(69600);
    expect(mxn.received[0].tax_withheld).toBe(2000);
  });

  test('buildFiscalFiltersPayload strips invalid values and normalizes RFC/UUID/currency', () => {
    const payload = buildFiscalFiltersPayload({
      from: '2026-10-01',
      to: 'bad-date',
      direction: 'received',
      type: 'P',
      rfc: ' aaa010101aaa ',
      uuid: ' 11111111-2222-4333-8444-555555555501 ',
      currency: 'usd',
      sat_status: 'unverified',
    });
    expect(payload).toEqual({
      from: '2026-10-01',
      direction: 'received',
      type: 'P',
      rfc: 'AAA010101AAA',
      uuid: '11111111-2222-4333-8444-555555555501',
      currency: 'USD',
      sat_status: 'unverified',
    });
  });

  test('synthetic preview dataset is explicitly marked synthetic and uses zero real RFCs', () => {
    const data = createSyntheticFiscalPreviewData();
    expect(data.synthetic).toBe(true);
    expect(data.documents.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(data)).not.toContain('GPR230911971');
    expect(JSON.stringify(data).toLowerCase()).not.toContain('greenland');
  });

  test('isFiscalRpcMissingError detects missing 071000 RPCs cleanly', () => {
    expect(isFiscalRpcMissingError({ message: 'Could not find the function public.fiscal_documents' })).toBe(true);
    expect(isFiscalRpcMissingError({ message: 'Acceso contable no autorizado' })).toBe(false);
  });
});
