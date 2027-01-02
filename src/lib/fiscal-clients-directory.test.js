import {
  auditFiscalClientsDirectory,
  extractReceptorsFromCfdiXml,
  getFiscalClientMissingFields,
} from './fiscal-clients-directory.mjs';

describe('Block 14 — Clientes fiscales y directorio de distribuidores (fiscal-clients-directory)', () => {
  test('supports multiple fiscal receptors per distributor (1:N) + independent clients, detects duplicate RFCs & incomplete data without mutating commercial profiles', () => {
    const distributors = [
      { id: 'dist-1', full_name: 'Distribuidor Norte Demo', email: 'norte@ejemplo.test' },
      { id: 'dist-2', full_name: 'Distribuidor Sur Demo', email: 'sur@ejemplo.test' },
    ];
    const distSnapshot = JSON.stringify(distributors);

    const clients = [
      { id: 'c1', profile_id: 'dist-1', tax_id: 'AAA010101AAA', legal_name: 'RAZON NORTE UNO', tax_system: '601', zip: '64000' },
      { id: 'c2', profile_id: 'dist-1', tax_id: 'BBB020202BBB', legal_name: 'RAZON NORTE DOS', tax_system: '601', zip: '64010' },
      { id: 'c3', profile_id: null, tax_id: 'AAA010101AAA', legal_name: 'DUPLICADO INDEP', tax_system: '601', zip: '64000' },
      { id: 'c4', profile_id: null, tax_id: 'CCC030303CCC', legal_name: 'INCOMPLETO DEMO', tax_system: '', zip: '123' },
    ];

    const audit = auditFiscalClientsDirectory(clients, distributors);

    // Commercial profiles untouched & zero automatic receptor assignment
    expect(JSON.stringify(distributors)).toBe(distSnapshot);
    expect(audit.commercialProfileMutated).toBe(false);
    expect(audit.autoAssignedDefaultReceptor).toBe(false);

    // Multi-receptor 1:N on dist-1, zero receptors on dist-2
    expect(audit.summary.distributorsWithMultipleReceptors).toBe(1);
    expect(audit.summary.distributorsWithoutReceptor).toBe(1);
    expect(audit.summary.linkedClients).toBe(2);
    expect(audit.summary.independentClients).toBe(2);

    // Duplicate RFC AAA010101AAA & incomplete client c4 detected
    expect(audit.duplicateRfcs).toEqual([
      expect.objectContaining({ rfc: 'AAA010101AAA', count: 2 }),
    ]);
    expect(audit.incompleteClients).toHaveLength(1);
    expect(getFiscalClientMissingFields(clients[3])).toEqual([
      'Régimen fiscal (3 dígitos)',
      'CP fiscal (5 dígitos)',
    ]);
  });

  test('extracts and deduplicates fiscal receptors from historical CFDI 3.3 / 4.0 XMLs and compares against existing catalog', () => {
    const xml1 = `<cfdi:Comprobante Version="4.0" Fecha="2026-10-10T10:00:00"><cfdi:Receptor Rfc="DDD040404DDD" Nombre="COMERCIAL CUATRO" DomicilioFiscalReceptor="25000" RegimenFiscalReceptor="601" UsoCFDI="G01"/></cfdi:Comprobante>`;
    const xml2 = `<cfdi:Comprobante Version="4.0" Fecha="2026-10-20T10:00:00"><cfdi:Receptor Rfc="AAA010101AAA" Nombre="RAZON NORTE UNO" DomicilioFiscalReceptor="64999" RegimenFiscalReceptor="601" UsoCFDI="G03"/></cfdi:Comprobante>`;
    const xmlBad = `<cfdi:Comprobante Version="4.0"></cfdi:Comprobante>`;

    const existing = [
      { id: 'c1', tax_id: 'AAA010101AAA', legal_name: 'RAZON NORTE UNO', tax_system: '601', zip: '64000' },
    ];

    const res = extractReceptorsFromCfdiXml(
      [
        { name: 'f1.xml', content: xml1 },
        { name: 'f2.xml', content: xml2 },
        { name: 'bad.xml', content: xmlBad },
      ],
      existing
    );

    expect(res.summary).toMatchObject({
      filesProcessed: 3,
      uniqueReceptors: 2,
      newCount: 1,
      differsCount: 1,
      rejectedCount: 1,
    });
    expect(res.proposals.find((p) => p.tax_id === 'DDD040404DDD').status).toBe('new');
    const diffRow = res.proposals.find((p) => p.tax_id === 'AAA010101AAA');
    expect(diffRow.status).toBe('differs');
    expect(diffRow.diffs[0]).toMatch(/64000 → 64999/);
  });
});
