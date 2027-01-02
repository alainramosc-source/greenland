import {
  auditFiscalProductsAgainstCustoms,
  createSyntheticFiscalProductsAuditData,
} from './fiscal-products-audit.mjs';

describe('Block 12 — Auditoría masiva de productos fiscales (fiscal-products-audit)', () => {
  test('identifies imported incomplete SAT products, unmatched customs SKUs, shared families without duplicating balance, unit discrepancies, and national products without auto-inferring fiscal attributes', () => {
    const { products, customsPools } = createSyntheticFiscalProductsAuditData();
    const originalSnapshot = JSON.stringify(products);
    const audit = auditFiscalProductsAgainstCustoms({ products, customsPools });

    // Strict zero-inference & non-mutation guarantee
    expect(audit.noAutoInference).toBe(true);
    expect(JSON.stringify(products)).toBe(originalSnapshot);
    expect(audit.incomplete).toBe(false);

    // 1. Imported products with documentary balance but incomplete SAT sheet
    expect(audit.counts.importedIncompleteSat).toBe(2); // IMP-NOSAT and VAR-AZUL
    expect(audit.counts.importedIncompleteWithStock).toBe(2);
    const impNoSat = audit.importedIncompleteSat.find((x) => x.sku === 'IMP-NOSAT');
    expect(impNoSat.missingFields).toContain('Clave SAT (8 dígitos)');
    expect(impNoSat.availableByUnit).toEqual({ PZA: 250 });

    // 2. Unmatched customs SKUs (VAR-VERDE + SKU-HUERFANO)
    expect(audit.counts.unmatchedCustomsSkus).toBe(2);
    expect(audit.unmatchedCustomsSkus.map((u) => u.sku).sort()).toEqual(['SKU-HUERFANO', 'VAR-VERDE']);

    // 3. Shared family balance kept ONCE (420 available, 600 initial across 3 variants — NOT multiplied by 3!)
    expect(audit.counts.sharedFamilies).toBe(1);
    expect(audit.sharedFamilies[0]).toMatchObject({
      code: 'FAM-PANEL',
      unit: 'PZA',
      sharedInitial: 600,
      sharedAvailable: 420,
      variantCount: 3,
      readyVariants: 1,
      incompleteVariants: 1,
      missingVariants: 1,
    });

    // 4. Unit discrepancy: MOD-SET-1 has documentary SET vs SAT H87 (flagged, never overwritten)
    expect(audit.counts.unitDiscrepancies).toBe(1);
    expect(audit.unitDiscrepancies[0]).toMatchObject({
      sku: 'MOD-SET-1',
      documentaryUnit: 'SET',
      productUnitKey: 'H87',
    });

    // 5. National product needs no pedimento
    expect(audit.counts.nationalNoPedimento).toBe(1);
    expect(audit.nationalNoPedimento[0]).toMatchObject({
      sku: 'SRV-FLETE',
      needsPedimento: false,
      conflictWithCustoms: false,
    });
  });

  test('flags national product conflict if linked to active documentary balance and marks incomplete when pagination fails', () => {
    const audit = auditFiscalProductsAgainstCustoms({
      products: [
        {
          id: 'p-nat-conflict',
          sku: 'NAT-CONFLICT',
          name: 'Producto Conflictivo',
          product_key: '30151800',
          unit_key: 'H87',
          tax_object: '02',
          iva_rate: '0.16',
          procedencia: 'national',
        },
      ],
      customsPools: [
        {
          id: 99,
          number: '261600016000099',
          code: 'NAT-CONFLICT',
          unit: 'PZA',
          qty: 50,
          available: 50,
          skus: ['NAT-CONFLICT'],
        },
      ],
      customsIncomplete: true,
    });

    expect(audit.incomplete).toBe(true);
    expect(audit.counts.nationalWithCustomsConflict).toBe(1);
    expect(audit.nationalNoPedimento[0].conflictWithCustoms).toBe(true);
  });
});
