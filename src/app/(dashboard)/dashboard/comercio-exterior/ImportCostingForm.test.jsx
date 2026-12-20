import { fireEvent, render, screen, within } from '@testing-library/react';
import ImportCostingForm from './ImportCostingForm';
import {
  PRESET_SCENARIOS,
  calculateExcelWorkbookModel,
  initialPedimento,
  reviewPedimento,
} from '@/lib/comercio-exterior/pedimento-review.mjs';
import { generateImportCostingWorkbookBuffer } from '@/lib/comercio-exterior/export-excel.mjs';
import { compareAddressByFactors, KNOWN_SUPPLIERS } from '@/lib/comercio-exterior/glosa.mjs';
import {
  evaluateComplianceRegla318AndArt81,
  aggregateDispatchesFromContainers,
  generateCustomsLetterText,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';

describe('ImportCostingForm & Excel Workbook Model', () => {
  test('reproduces MZ26-9883-00 exact Excel numbers to the centavo', () => {
    const model = calculateExcelWorkbookModel(PRESET_SCENARIOS['MZ26-9883-00']);

    expect(Math.round(model.totalGoodsUsd * 100)).toBe(3218610);
    expect(Math.round(model.totalGoodsMxn * 100)).toBe(61175155);
    expect(Math.round(model.oceanTotalMxn * 100)).toBe(19684000);
    expect(Math.round(model.inlandFreightMxn * 100)).toBe(10750000);
    expect(Math.round(model.valorAduanaMxn * 100)).toBe(78480523);
    expect(Math.round(model.totalRevisionPedimentoMxn * 100)).toBe(41488311);
    expect(Math.round(model.importNetForCostingMxn * 100)).toBe(25687112);
    expect(Math.round(model.totalLandedCostMxn * 100)).toBe(117296267);
    expect(Math.round(model.totalSaleMxn * 100)).toBe(153778000);
    expect(Math.round(model.grossProfitMxn * 100)).toBe(36481733);

    const cxuBySku = Object.fromEntries(
      model.lines
        .filter((line) => line.qty > 0)
        .map((line) => [line.sku, Number(line.cxuMxn.toFixed(2))])
    );
    expect(cxuBySku).toEqual({
      GL01: 543.00,
      GL06: 801.75,
      GL03: 247.81,
    });
  });

  test('reproduces MZ26-9883-01 exact Excel numbers to the centavo', () => {
    const model = calculateExcelWorkbookModel(PRESET_SCENARIOS['MZ26-9883-01']);

    expect(Math.round(model.totalGoodsUsd * 100)).toBe(3756270);
    expect(Math.round(model.totalGoodsMxn * 100)).toBe(71394297);
    expect(Math.round(model.valorAduanaMxn * 100)).toBe(88409866);
    expect(Math.round(model.totalRevisionPedimentoMxn * 100)).toBe(46053300);
    expect(Math.round(model.importNetForCostingMxn * 100)).toBe(28252882);
    expect(Math.round(model.totalLandedCostMxn * 100)).toBe(130081179);
    expect(Math.round(model.totalSaleMxn * 100)).toBe(175737000);
    expect(Math.round(model.grossProfitMxn * 100)).toBe(45655821);

    const cxuBySku = Object.fromEntries(
      model.lines
        .filter((line) => line.qty > 0)
        .map((line) => [line.sku, Number(line.cxuMxn.toFixed(2))])
    );
    expect(cxuBySku).toEqual({
      GL10: 606.03,
      GL02: 408.64,
      GL07: 540.23,
      GL01: 515.99,
      GL03: 223.37,
    });
  });

  test('assigns direct IGI to each SKU without mixing different tariff rates and allocates freight by CBM when available', () => {
    const baseScenario = {
      ...PRESET_SCENARIOS['MZ26-9883-00'],
      allocationMode: 'hybrid_cbm',
      lines: [
        {
          id: 'item-exempt',
          sku: 'SKU-0',
          name: 'Producto voluminoso 0% IGI',
          category: 'MESAS',
          quantity: 100,
          price: 10,
          salePriceMxn: 500,
          igiRate: 0,
          unitCbm: 0.5, // 50 m3 total
        },
        {
          id: 'item-taxed',
          sku: 'SKU-25',
          name: 'Producto compacto 25% IGI',
          category: 'SILLAS',
          quantity: 100,
          price: 10,
          salePriceMxn: 500,
          igiRate: 25,
          unitCbm: 0.05, // 5 m3 total
        },
      ],
    };

    const hybridModel = calculateExcelWorkbookModel(baseScenario);
    expect(hybridModel.usedCbmAllocation).toBe(true);
    expect(hybridModel.useDirectIgi).toBe(true);

    const [exemptLine, taxedLine] = hybridModel.lines;
    // Direct IGI: 0% item has 0 IGI; 25% item pays full IGI
    expect(exemptLine.directIgiMxn).toBe(0);
    expect(taxedLine.directIgiMxn).toBeGreaterThan(0);
    // Freight by CBM: exempt bulky item has 10x CBM so 10x freight allocation
    expect(exemptLine.allocatedFreightMxn).toBeCloseTo(taxedLine.allocatedFreightMxn * 10, 2);
  });

  test('allocates incrementables by purchase value and applies mixed IGI rates in reviewPedimento', () => {
    const values = initialPedimento();
    values.exchangeRate = '20';
    values.rows[0].rate = '8';
    values.rows[2].rate = '16';
    values.rows[3].fixed = '0';
    values.rows[4].rate = '16';
    const items = [{ valueUsd: 100, igiRate: '10' }, { valueUsd: 300, igiRate: '25' }];
    const charges = [
      { amount: '40', currency: 'USD', incrementable: true },
      { amount: '1000', currency: 'MXN', incrementable: false },
    ];
    const result = reviewPedimento(values, items, charges);
    expect(result.items.map(({ base, tax }) => [base, tax])).toEqual([[220000, 22000], [660000, 165000]]);
    expect(result.rows[2].base).toBe(1074040);
    expect(result.total).toBe(365800);
  });

  test('starts clean without Op47 hardcoded data, supports pasting a new operation proforma, and pulls tariff fraction and IGI rate from catalog', () => {
    localStorage.clear();
    render(
      <ImportCostingForm
        products={[
          { id: 'p1', sku: 'GL01', name: 'MESA PLEGABLE 180', price: 790, category: 'MESAS', tariff_fraction: '9403.70.03', igi_rate: '25' },
          { id: 'p2', sku: 'GL03', name: 'SILLA PLEGABLE NEGRA', price: 379, category: 'SILLAS', tariff_fraction: '9401.79.99', igi_rate: '25' },
          { id: 'p3', sku: 'GL07', name: 'Toldo Plegable 3x3', price: 1350, category: 'TOLDOS', tariff_fraction: '6306.22.01', igi_rate: '15' },
        ]}
      />
    );

    const commercialSummary = within(screen.getByRole('region', { name: 'Resumen de costo' }));
    const pedimentoRegion = within(screen.getByRole('region', { name: 'Revisión de pedimento' }));

    // By default starts clean ($0.00) without Op47 hardcoded values
    expect(screen.getByLabelText('Operación o embarque')).toHaveValue('');
    expect(screen.getByLabelText('Referencia o pedimento')).toHaveValue('');
    expect(commercialSummary.getAllByText('$0.00').length).toBeGreaterThan(0);
    expect(pedimentoRegion.getAllByText('$0.00').length).toBeGreaterThan(0);

    // Verify dedicated Precios y Rentabilidad subtab and full-width Glosa de Proforma subtab
    const quoterSubtabs = within(screen.getByRole('tablist', { name: 'Secciones del cotizador' }));
    fireEvent.click(quoterSubtabs.getByRole('tab', { name: /Precios y Rentabilidad/i }));
    const pricingTable = within(screen.getByRole('region', { name: 'Cuadro de precios y utilidad' }));
    expect(pricingTable.getByText(/TOTAL SALE \(INGRESO TOTAL POR VENTA DEL DESPACHO\)/i)).toBeInTheDocument();
    expect(pricingTable.getByText(/GROSS PROFIT \(UTILIDAD BRUTA TOTAL/i)).toBeInTheDocument();

    fireEvent.click(quoterSubtabs.getByRole('tab', { name: /Glosa de Proforma/i }));
    const glosaMatrix = within(screen.getByRole('region', { name: 'Matriz de glosa del pedimento' }));
    expect(glosaMatrix.getByText(/1\. Encabezado del Pedimento y Régimen/i)).toBeInTheDocument();
    expect(glosaMatrix.getByText(/2\. Cotejo de Valores e Incrementables/i)).toBeInTheDocument();
    expect(glosaMatrix.getByText(/5\. Glosa de Partidas del Pedimento/i)).toBeInTheDocument();
    expect(glosaMatrix.getAllByRole('button', { name: /Copiar pliego de glosa/i }).length).toBeGreaterThanOrEqual(1);

    // Test pasting proforma text for a new operation (e.g. Op49 MZ26-10003-00) into the Glosa loader
    fireEvent.click(glosaMatrix.getByRole('button', { name: /Pegar texto/i }));
    const pasteArea = glosaMatrix.getByPlaceholderText(/Pega aquí el texto copiado del PDF/i);
    fireEvent.change(pasteArea, {
      target: {
        value:
          'NUM. DE PEDIMENTO: 26 47 3849 6010003 TIPO CAMBIO: 18.6500 PESO BRUTO: 14500.000 VALOR DOLARES: 25000.00 VALOR ADUANA: 466250 COVE26ABC12345 ONEU1234567',
      },
    });
    fireEvent.click(glosaMatrix.getByRole('button', { name: /Extraer campos a la matriz/i }));
    fireEvent.click(glosaMatrix.getByRole('button', { name: /Expandir todos/i }));
    expect(glosaMatrix.getByDisplayValue('26 47 3849 6010003')).toBeInTheDocument();
    expect(glosaMatrix.getByDisplayValue('ONEU1234567')).toBeInTheDocument();

    const refInput = screen.getByLabelText('Referencia o pedimento');

    // Typing a reference updates the active tab label live, and clicking Duplicar creates a second tab with -01
    fireEvent.change(refInput, { target: { value: 'MZ26-10003-00' } });
    const tablist = within(screen.getByRole('tablist', { name: 'Pestañas de la operación' }));
    expect(tablist.getByRole('tab', { name: 'MZ26-10003-00' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Duplicar/i }));
    expect(tablist.getByRole('tab', { name: 'MZ26-10003-00' })).toBeInTheDocument();
    expect(tablist.getByRole('tab', { name: 'MZ26-10003-01' })).toBeInTheDocument();
    expect(refInput).toHaveValue('MZ26-10003-01');

    // Switch back to Costeo y Aduana to add custom line and verify dual synchronization
    fireEvent.click(quoterSubtabs.getByRole('tab', { name: /Costeo y Aduana/i }));
    const costeoCommercialSummary = within(screen.getByRole('region', { name: 'Resumen de costo' }));
    const costeoPedimentoRegion = within(screen.getByRole('region', { name: 'Revisión de pedimento' }));

    // Add a new custom line on the left and verify it immediately appears in the right pedimento panel
    fireEvent.click(screen.getByRole('button', { name: /Renglón libre/i }));
    expect(costeoPedimentoRegion.getByText('NUEVO PRODUCTO')).toBeInTheDocument();

    // Clicking "Nuevo Ejercicio" resets all fields and totals to $0.00 and removes MESAS/SILLAS rows
    fireEvent.click(screen.getByRole('button', { name: /Nuevo Ejercicio/i }));
    expect(screen.getByLabelText('Operación o embarque')).toHaveValue('');
    expect(screen.getByLabelText('Referencia o pedimento')).toHaveValue('');
    expect(costeoCommercialSummary.getAllByText('$0.00').length).toBeGreaterThan(0);
    expect(costeoPedimentoRegion.getAllByText('$0.00').length).toBeGreaterThan(0);
    expect(costeoPedimentoRegion.queryByText('MESAS')).not.toBeInTheDocument();
    expect(costeoPedimentoRegion.queryByText('SILLAS')).not.toBeInTheDocument();

    // Adding a non-chair/table SKU (e.g. Toldo with 15% IGI and 6306.22.01 fraction) pulls its catalog IGI & fraction
    fireEvent.change(screen.getByLabelText('SKU del catálogo'), { target: { value: 'p3' } });
    expect(costeoPedimentoRegion.getByText(/TOLDOS TOTAL \(Aduana\):/i)).toBeInTheDocument();
    expect(costeoPedimentoRegion.getByText(/IGI · TOLDOS/i)).toBeInTheDocument();
    expect(screen.getByLabelText('IGI % Toldo Plegable 3x3')).toHaveValue(15);
    expect(screen.getByLabelText('Fracción Toldo Plegable 3x3')).toHaveValue('6306.22.01');
    expect(costeoPedimentoRegion.queryByText(/MESAS TOTAL/i)).not.toBeInTheDocument();
    expect(costeoPedimentoRegion.queryByText(/SILLAS TOTAL/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exportar Excel/i })).toBeInTheDocument();
  });

  test('generates a multi-sheet .xlsx workbook buffer with commercial cost, pricing table, pedimento review, and glosa matrix', async () => {
    const buf = await generateImportCostingWorkbookBuffer([
      PRESET_SCENARIOS['MZ26-9883-00'],
      PRESET_SCENARIOS['MZ26-9883-01'],
    ]);
    expect(buf).toBeDefined();
    expect(buf.byteLength).toBeGreaterThan(5000);
  });

  test('verifies supplier addresses by factors regardless of word order and detects missing zip codes or wrong numbers', () => {
    const freemanInvoice =
      'Building 2, Xiaohe Science Park, No.24, Daxin East Road, Daojiao Town, Dongguan, Guangdong, China. 523181';
    const freemanSaaiPedimento =
      'DAXIN EAST ROAD No. Ext. 24 No. Int. NO.2 BLDG, XIAOHE SCIENCE PARK, DAOJIAO TOWN, DONGGUAN, GUANGDONG, C.P. 523181, CHN (REPUBLICA POPULAR)';

    const matchRes = compareAddressByFactors(freemanInvoice, freemanSaaiPedimento);
    expect(matchRes.isMatch).toBe(true);
    expect(matchRes.missingFactors).toHaveLength(0);

    // Altered exterior number (No. 29 instead of 24) and missing zip code 523181
    const wrongPedimento =
      'DAXIN EAST ROAD No. Ext. 29 No. Int. NO.2 BLDG, XIAOHE SCIENCE PARK, DAOJIAO TOWN, DONGGUAN, GUANGDONG, CHN';
    const mismatchRes = compareAddressByFactors(freemanInvoice, wrongPedimento);
    expect(mismatchRes.isMismatch).toBe(true);
    expect(mismatchRes.missingFactors).toContain('24');
    expect(mismatchRes.missingFactors).toContain('523181');
  });

  test('evaluates Regla 3.1.8 RGCE 8 mandatory invoice points, distinguishes fixable 3.1.8 vs refacturacion, aggregates container dispatches, and generates customs letters', () => {
    const baseInput = {
      po: { po_number: 'PO-20260910-01' },
      supplier: {
        company_name: 'GUANGDONG FREEMAN OUTDOOR CO., LTD.',
        tax_id: '91441900684402018R',
        address: 'Building 2, Xiaohe Science Park, No.24, Daxin East Road, Daojiao Town, Dongguan, Guangdong, China. 523181',
        postal_code: '523181',
      },
      importerProfile: {
        name: 'GREENLAND PRODUCTS S.A. DE C.V.',
        rfc: 'GPR230911971',
        address: 'BLVD. VITO ALESSIO ROBLES 3550 INT 9, SALTILLO, C.P. 25100',
      },
      poItems: [
        { sku: 'GL12', name: 'Toldo Plegable 3x4.5 Automatico', quantity: 295, unit_price_usd: 35.98 },
      ],
    };

    // Case 1: Omitted INCOTERM -> Fixable via Carta Regla 3.1.8
    const cmpFixable = evaluateComplianceRegla318AndArt81({
      ...baseInput,
      ambiente: {
        invoiceNumber: 'CI2026910A9',
        invoiceDate: '10/09/2026',
        invoicePlaceOfIssue: 'Dongguan, China',
        incoterm: 'FOB',
        invoiceOmittedIncoterm: true,
        priceMatchesPoConfirmed: true,
      },
    });
    expect(cmpFixable.regla318Checks).toHaveLength(8);
    expect(cmpFixable.needsCarta318).toBe(true);
    expect(cmpFixable.needsRefacturacion).toBe(false);

    // Case 2: Wrong price/quantity on invoice -> Requires Refacturacion (NOT fixable by Carta 3.1.8)
    const cmpRefact = evaluateComplianceRegla318AndArt81({
      ...baseInput,
      ambiente: {
        invoiceNumber: 'CI2026910A9',
        invoiceDate: '10/09/2026',
        invoicePlaceOfIssue: 'Dongguan, China',
        incoterm: 'FOB',
        priceMatchesPoConfirmed: false,
      },
    });
    expect(cmpRefact.needsRefacturacion).toBe(true);

    // Case 3: Multi-container Packing List split across 2 dispatches (-00 and -01)
    const dispatches = aggregateDispatchesFromContainers(
      [
        { containerNumber: 'ONEU4822727', packages: 800, grossWeightKg: 15888, dispatchCode: '-00' },
        { containerNumber: 'TCNU6894371', packages: 935, grossWeightKg: 9823, dispatchCode: '-00' },
        { containerNumber: 'GCXU5508548', packages: 1000, grossWeightKg: 14000, dispatchCode: '-01' },
        { containerNumber: 'ONEU4822218', packages: 869, grossWeightKg: 12727.45, dispatchCode: '-01' },
      ],
      20400,
      320,
      220
    );
    expect(dispatches).toHaveLength(2);
    expect(dispatches[0].dispatchCode).toBe('-00');
    expect(dispatches[0].totalGrossWeightKg).toBe(25711);
    expect(dispatches[0].totalPackages).toBe(1735);
    expect(dispatches[0].allocatedOceanPureUsd).toBe(10200);
    expect(dispatches[0].allocatedInsuranceUsd).toBe(110);

    // Case 4: Generate exact official Carta 3.1.8 (Manzanillo & Lazaro Cardenas), Carta Aclaratoria & No Previo
    const { parseExcelPasteContainers } = require('@/lib/comercio-exterior/operation-ambiente.mjs');

    const carta318Mz = generateCustomsLetterText({
      letterType: 'carta_318',
      ...baseInput,
      ambiente: {
        customsOfficeCode: '160',
        invoiceNumber: 'CI2026910A9',
        invoiceDate: '2026-09-10',
        incoterm: 'FOB',
        oceanFreightPureUsd: '13416',
        insuranceUsd: '101',
      },
    });
    expect(carta318Mz).toContain('Regla 3.1.8 de las Reglas Generales de Comercio Exterior');
    expect(carta318Mz).toContain('RODOLFO TORRES CHAVEZ');
    expect(carta318Mz).toContain('Factura Comercial No: CI2026910A9 de fecha: 10-09-2026');
    expect(carta318Mz).toContain('Marca: GREENLAND');

    const carta318Lc = generateCustomsLetterText({
      letterType: 'carta_318',
      ...baseInput,
      ambiente: {
        customsOfficeCode: '510',
        invoiceNumber: 'CI202667X2',
        invoiceDate: '2026-06-07',
        incoterm: 'FOB',
        oceanFreightPureUsd: '5050',
        insuranceUsd: '55',
      },
    });
    expect(carta318Lc).toContain('RAFAEL EDUARDO GARCIA URBINA');
    expect(carta318Lc).toContain('Fletes: $5,050.00 USD');

    const cartaAclaratoria = generateCustomsLetterText({
      letterType: 'aclaratoria',
      ...baseInput,
      ambiente: {
        customsOfficeCode: '160',
        invoiceNumber: 'SN-26J152-1',
      },
    });
    expect(cartaAclaratoria).toContain('NOM-133/3-SCFI-1999');
    expect(cartaAclaratoria).toContain('94037003.00');

    const cartaNoPrevio = generateCustomsLetterText({
      letterType: 'no_previo',
      ...baseInput,
      ambiente: {
        customsOfficeCode: '160',
        brokerPatent: '1931',
        brokerName: 'PAMELA GEORGINA ENCISO HERNANDEZ',
        invoiceNumber: 'CI202667X2',
        blNumber: '275029877',
        containers: [{ containerNumber: 'UETU7291039' }],
      },
    });
    expect(cartaNoPrevio).toContain('A.A. PAMELA GEORGINA ENCISO HERNANDEZ');
    expect(cartaNoPrevio).toContain('Patente 1931');
    expect(cartaNoPrevio).toContain('UETU7291039');
    expect(cartaNoPrevio).toContain('RACA880428L17');

    // Case 5: Real Excel Copy-Paste Container & SKU Breakdown (exact Image 3 Huzhou multi-line TSV format)
    const realExcelTsv = [
      '\tQuantity\t\tUnit G.W.(KGS)\tG.W.(KGS)\tUnit N.W.(KGS)\tN.W.(KGS)\tMeas.(CBM)',
      '\tCTNS\tPCS\t\t\t\t\t',
      'WHSU8155936/WHLX774124',
      '"SN-F180-19  6FT FOLD IN HALF TABLE\nWHITE\n折叠桌 178*66*74CM"\t1660\t1660\t9.6\t15936.00\t9.00\t14940.00\t68.000',
      'WHSU8696381/WHLX774125',
      '"SN-F180-19  6FT FOLD IN HALF TABLE\nWHITE\n折叠桌 178*66*74CM"\t1660\t1660\t9.6\t15936.00\t9.00\t14940.00\t68.000',
    ].join('\n');

    const pasted = parseExcelPasteContainers(realExcelTsv, {
      defaultDispatch: '-00',
      skuMappings: [{ supplier_sku: 'SN-F180-19', internal_sku: 'GL54' }],
    });
    expect(pasted).toHaveLength(2);
    expect(pasted[0].containerNumber).toBe('WHSU8155936');
    expect(pasted[0].sealNumber).toBe('WHLX774124');
    expect(pasted[0].skuBreakdownText).toBe('SN-F180-19 (GL54): 1,660');
    expect(pasted[0].packages).toBe('1660');
    expect(pasted[0].grossWeightKg).toBe('15936.00');
    expect(pasted[1].containerNumber).toBe('WHSU8696381');
    expect(pasted[1].sealNumber).toBe('WHLX774125');
    expect(pasted[1].grossWeightKg).toBe('15936.00');
  });

  it('counts inclusive 7 free days from ground date (Day 1 = touches ground) and calculates tiered terminal storage with IVA', () => {
    const {
      calculateTerminalStorageStatus,
      DEFAULT_TERMINAL_TARIFFS,
    } = require('@/lib/comercio-exterior/customs-clearance.mjs');

    const contecon = DEFAULT_TERMINAL_TARIFFS.find((t) => t.id === 'contecon_mzo');

    // Day 1 (touches ground Dec 1 even at 11:59pm -> Dec 1 is Day 1 of 7 free)
    const day1 = calculateTerminalStorageStatus({
      groundDate: '2026-12-01',
      referenceTodayIso: '2026-12-01',
      terminal: contecon,
      containerCount: 2,
    });
    expect(day1.totalDaysOnGround).toBe(1);
    expect(day1.freeDaysRemaining).toBe(6);
    expect(day1.chargeableDays).toBe(0);
    expect(day1.lastFreeDayIso).toBe('2026-12-07');
    expect(day1.firstStorageDayIso).toBe('2026-12-08');
    expect(day1.status).toBe('safe');
    expect(day1.storageGrandTotal).toBe(0);

    // Day 7 (Dec 7 -> Last free day, $0 storage, critical warning)
    const day7 = calculateTerminalStorageStatus({
      groundDate: '2026-12-01',
      dispatchDate: '2026-12-07',
      terminal: contecon,
      containerCount: 2,
    });
    expect(day7.totalDaysOnGround).toBe(7);
    expect(day7.freeDaysRemaining).toBe(0);
    expect(day7.chargeableDays).toBe(0);
    expect(day7.status).toBe('critical_last_day');
    expect(day7.storageGrandTotal).toBe(0);

    // Day 8 Contecon (Of. SEMAR 2890/2026: 1 day @ 3036.92 + Admin/Control 5367.11 = 8404.03/cnt * 2 cnt = 16808.06 + 16% IVA = 19497.35)
    const day8 = calculateTerminalStorageStatus({
      groundDate: '2026-12-01',
      dispatchDate: '2026-12-08',
      terminal: contecon,
      containerCount: 2,
    });
    expect(day8.totalDaysOnGround).toBe(8);
    expect(day8.chargeableDays).toBe(1);
    expect(day8.status).toBe('storage_incurred');
    expect(day8.adminControlPerContainer).toBe(5367.11);
    expect(day8.storageAllContainersSubtotal).toBe(16808.06);
    expect(day8.storageIva).toBe(2689.29);
    expect(day8.storageGrandTotal).toBe(19497.35);

    // Day 20 SSA Marine México (Vigente 14-Sep-2026: 13 chargeable days = 3d @ 3127.75 + 5d @ 4184.51 + 5d @ 4601.89 + Admin 4869.92 = 58185.17/cnt)
    const ssa = DEFAULT_TERMINAL_TARIFFS.find((t) => t.id === 'ssa_mzo');
    const day20 = calculateTerminalStorageStatus({
      groundDate: '2026-12-01',
      dispatchDate: '2026-12-20',
      terminal: ssa,
      containerCount: 1,
    });
    expect(day20.totalDaysOnGround).toBe(20);
    expect(day20.chargeableDays).toBe(13);
    expect(day20.bracketBreakdown).toHaveLength(3);
    expect(day20.adminControlPerContainer).toBe(4869.92);
    expect(day20.storagePerContainerSubtotal).toBe(58185.17);

    // Control Tower KPI aggregation across active & historical shipments
    const { computeControlTowerStats } = require('@/lib/comercio-exterior/customs-clearance.mjs');
    const towerStats = computeControlTowerStats([
      {
        isDispatched: false,
        clearance: { revalidated: true, proformaReviewed: false, fundsSent: false, dispatchAppointmentDate: '' },
        storageStatus: day8, // active shipment incurring 3132 MXN storage
      },
      {
        isDispatched: false,
        clearance: { revalidated: false, proformaReviewed: false, fundsSent: false, dispatchAppointmentDate: '' },
        storageStatus: day7, // active shipment on Day 7 last free day
      },
      {
        isDispatched: true,
        clearance: { revalidated: true, proformaReviewed: true, fundsSent: true, dispatchAppointmentDate: '2026-12-08' },
        storageStatus: day8, // historical dispatched shipment that also incurred 3132 MXN storage
      },
    ]);
    expect(towerStats.activeCount).toBe(2);
    expect(towerStats.dispatchedCount).toBe(1);
    expect(towerStats.alertDays5To7Count).toBe(1);
    expect(towerStats.storageIncurredActiveCount).toBe(1);
    expect(towerStats.storageIncurredAllCount).toBe(2);
    expect(towerStats.totalStorageCostMxn).toBe(38994.7);
    expect(towerStats.pendingRevalCount).toBe(1);
    expect(towerStats.pendingFundsCount).toBe(2);
    expect(towerStats.pendingApptCount).toBe(2);
  });

  it('supports 1 PO -> N independent partial shipments with automatic remaining balance calculation (PO-20260921-89 case)', () => {
    const {
      extractShipmentsFromPO,
      embedShipmentsInNotes,
      createNewPartialShipment,
      getEffectiveItemsForShipment,
      computePoFulfillmentSummary,
    } = require('@/lib/comercio-exterior/operation-ambiente.mjs');

    const poItems = [
      { id: 'it-gl54', sku: 'GL54', name: 'Mesa Plegable 1.80 x 66', quantity: 3320, unit_price_usd: 10.95 },
      { id: 'it-gl01', sku: 'GL01', name: 'Mesa Plegable 1.80', quantity: 921, unit_price_usd: 14.9 },
      { id: 'it-gl19', sku: 'GL19', name: 'Mesa Plegable Personal 76', quantity: 612, unit_price_usd: 6.0 },
    ];
    const po = { id: 'po-89', po_number: 'PO-20260921-89', notes: '', items: poItems };

    // Shipment 1 ships ONLY 3,320 pcs of GL54 (2 containers)
    const sh1 = {
      ...extractShipmentsFromPO(po)[0],
      invoiceNumber: 'SN-26J152-1',
      blNumber: '031G606873',
      shippedQtyByItemId: { 'it-gl54': '3320', 'it-gl01': '0', 'it-gl19': '0' },
      finalInvoiceTotalUsd: '36354.00',
    };

    const eff1 = getEffectiveItemsForShipment(poItems, sh1);
    expect(eff1).toHaveLength(1);
    expect(eff1[0].sku).toBe('GL54');
    expect(eff1[0].quantity).toBe(3320);

    // Create Shipment 2 -> automatically pre-fills ONLY the remaining GL01 (921) & GL19 (612)
    const sh2 = createNewPartialShipment({
      po,
      existingShipments: [sh1],
      poItems,
    });
    expect(sh2.shipmentIndex).toBe(2);
    expect(sh2.shippedQtyByItemId['it-gl54']).toBe('0');
    expect(sh2.shippedQtyByItemId['it-gl01']).toBe('921');
    expect(sh2.shippedQtyByItemId['it-gl19']).toBe('612');

    const eff2 = getEffectiveItemsForShipment(poItems, sh2);
    expect(eff2.map((x) => `${x.sku}:${x.quantity}`)).toEqual(['GL01:921', 'GL19:612']);

    // Persist both shipments and verify round-trip + PO fulfillment balance = 0 remaining
    const savedNotes = embedShipmentsInNotes('', [sh1, sh2]);
    const reloaded = extractShipmentsFromPO({ ...po, notes: savedNotes });
    expect(reloaded).toHaveLength(2);
    expect(reloaded[0].invoiceNumber).toBe('SN-26J152-1');
    expect(reloaded[1].shipmentIndex).toBe(2);

    const balance = computePoFulfillmentSummary(poItems, reloaded);
    expect(balance.totalOrdered).toBe(4853);
    expect(balance.totalShipped).toBe(4853);
    expect(balance.totalRemaining).toBe(0);
    expect(balance.isFullyAllocated).toBe(true);
    expect(reloaded[0].incotermPort).toBe('');
    expect(reloaded[1].incotermPort).toBe('');

    // Real-world PO-20260903-56 container-based partial shipment variance check (-15 PZA net: GL43 -20, GL12 +4, GL13 +1)
    const tentPoItems = [
      { id: 'it-gl08', sku: 'GL08', name: 'Toldo 3x3 Negra', quantity: 1160, unit_price_usd: 20.77 },
      { id: 'it-gl43', sku: 'GL43', name: 'Toldo 3x3 Hexagonal', quantity: 765, unit_price_usd: 29.92 },
      { id: 'it-gl07', sku: 'GL07', name: 'Toldo 3x3 Blanca', quantity: 1081, unit_price_usd: 26.41 },
      { id: 'it-gl12', sku: 'GL12', name: 'Toldo 3x4.5', quantity: 291, unit_price_usd: 35.54 },
      { id: 'it-gl13', sku: 'GL13', name: 'Toldo 3x6', quantity: 272, unit_price_usd: 49.29 },
    ];
    const tentShipments = [
      {
        shipmentId: 'emb-1',
        shipmentIndex: 1,
        invoiceNumber: 'CI2026910A9',
        containers: [
          { id: 'c1', containerNumber: 'WHSU6958796', skuBreakdownText: 'GL43: 745' },
          { id: 'c2', containerNumber: 'HPCU5348463', skuBreakdownText: 'GL12: 295, GL13: 273' },
        ],
        shippedQtyByItemId: {},
      },
      {
        shipmentId: 'emb-2',
        shipmentIndex: 2,
        invoiceNumber: 'CI2026910A9-2',
        containers: [
          { id: 'c3', containerNumber: 'WHSU6629759', skuBreakdownText: 'GL07: 1081' },
          { id: 'c4', containerNumber: 'WHSU8647659', skuBreakdownText: 'GL08: 1160' },
        ],
        // Even with stale pre-filled full-PO quantities, real container SKUs must win!
        shippedQtyByItemId: {
          'it-gl08': '1160',
          'it-gl43': '765',
          'it-gl07': '1081',
          'it-gl12': '291',
          'it-gl13': '272',
        },
      },
    ];
    const tentBalance = computePoFulfillmentSummary(tentPoItems, tentShipments);
    expect(tentBalance.totalOrdered).toBe(3569);
    expect(tentBalance.totalShipped).toBe(3554);
    expect(tentBalance.netDiff).toBe(-15);
    expect(tentBalance.totalRemaining).toBe(15);
    expect(tentBalance.isFullyAllocated).toBe(false);
    expect(tentBalance.varianceItems.map((v) => `${v.sku}:${v.diff}`)).toEqual([
      'GL43:-20',
      'GL12:4',
      'GL13:1',
    ]);

    // Excel copy-paste Packing List with unlabeled per-container subtotal rows must NOT double cartons or weights!
    const { parseExcelPasteContainers } = require('@/lib/comercio-exterior/operation-ambiente.mjs');
    const shinaierPaste = [
      '\tQuantity\t\tUnit G.W.(KGS)\tG.W.(KGS)\tUnit N.W.(KGS)\tN.W.(KGS)\tMeas.(CBM)',
      '\tCTNS\tPCS\t\t\t\t\t',
      'ONEU4822727/CNEF54180\t\t\t\t\t\t\t',
      'SN-F180-6 6FT FOLD IN HALF TABLE WHITE\t1209\t1209\t13\t15717.00\t12.50\t15112.50\t67.000',
      'SN-F244 8FT FOLD IN HALF TABLE WHITE\t9\t9\t19\t171.00\t17.50\t157.50\t1.000',
      '\t1218\t\t\t15888\t\t\t68',
      'TCNU6894371/CNEB48562\t\t\t\t\t\t\t',
      'SN-F244 8FT FOLD IN HALF TABLE WHITE\t17\t17\t19\t323.00\t17.50\t297.50\t1.000',
      'SN-C04 FOLDING CHAIR WHITE\t500\t2000\t19\t9500.00\t18.00\t9000.00\t68.000',
      '\t517\t\t\t9823\t\t\t69',
      'GCXU5508548/CNEB48561\t\t\t\t\t\t\t',
      'SN-F180-15 6FT FOLD IN HALF TABLE WHITE\t525\t525\t13.65\t7166.25\t13.30\t6982.50\t34.000',
      'SN-F180-2W 6FT FOLD IN HALF TABLE BLACK\t320\t320\t11\t3520.00\t10.60\t3392.00\t18.000',
      'SN-F122-6 4FT FOLD IN HALF TABLE WHITE\t588\t588\t8.4\t4939.20\t8.00\t4704.00\t17.000',
      'SN-F180-6 6FT FOLD IN HALF TABLE WHITE\t18\t18\t13\t234.00\t12.50\t225.00\t1.000',
      '\t1451\t\t\t15859.45\t\t\t70',
      'ONEU4822218/CNEF54168\t\t\t\t\t\t\t',
      'SN-C17 FOLDING CHAIR WHITE\t418\t2508\t26\t10868.00\t24.60\t10282.80\t68.000',
    ].join('\n');
    const parsedCnts = parseExcelPasteContainers(shinaierPaste, { defaultDispatch: '-00' });
    expect(parsedCnts).toHaveLength(4);
    expect(parsedCnts[0].containerNumber).toBe('ONEU4822727');
    expect(parsedCnts[0].packages).toBe('1218');
    expect(parsedCnts[0].grossWeightKg).toBe('15888.00');
    expect(parsedCnts[1].packages).toBe('517');
    expect(parsedCnts[1].grossWeightKg).toBe('9823.00');
    expect(parsedCnts[2].packages).toBe('1451');
    expect(parsedCnts[2].grossWeightKg).toBe('15859.45');
    expect(parsedCnts[3].packages).toBe('418');
    expect(parsedCnts[3].grossWeightKg).toBe('10868.00');

    // Verify thousands-formatted SKU breakdown ("1,209", "2,000", "2,508") parses full quantities without splitting on commas!
    const { extractSkuQtyMapFromContainers } = require('@/lib/comercio-exterior/operation-ambiente.mjs');
    const shinaierPoItems = [
      { id: 's-gl01', sku: 'GL01', product_id: 'p1', quantity: 1227 },
      { id: 's-gl03', sku: 'GL03', product_id: 'p2', quantity: 2000 },
      { id: 's-gl02', sku: 'GL02', product_id: 'p3', quantity: 588 },
      { id: 's-gl15', sku: 'GL15', product_id: 'p4', quantity: 525 },
      { id: 's-gl04', sku: 'GL04', product_id: 'p5', quantity: 320 },
      { id: 's-gl22', sku: 'GL22', product_id: 'p6', quantity: 2504 },
    ];
    const shinaierMappings = [
      { product_id: 'p1', supplier_sku: 'SN-F180-6', internal_sku: 'GL01' },
      { product_id: 'p2', supplier_sku: 'SN-C04', internal_sku: 'GL03' },
      { product_id: 'p3', supplier_sku: 'SN-F122-6', internal_sku: 'GL02' },
      { product_id: 'p4', supplier_sku: 'SN-F180-15', internal_sku: 'GL15' },
      { product_id: 'p5', supplier_sku: 'SN-F180-2W', internal_sku: 'GL04' },
      { product_id: 'p6', supplier_sku: 'SN-C17', internal_sku: 'GL22' },
    ];
    const mappedParsedCnts = parseExcelPasteContainers(shinaierPaste, {
      defaultDispatch: '-00',
      skuMappings: shinaierMappings,
      poItems: shinaierPoItems,
    });
    const skuMapRes = extractSkuQtyMapFromContainers(
      mappedParsedCnts,
      shinaierPoItems,
      shinaierMappings
    );
    expect(skuMapRes.qtyByItemId['s-gl01']).toBe(1227);
    expect(skuMapRes.qtyByItemId['s-gl03']).toBe(2000);
    expect(skuMapRes.qtyByItemId['s-gl02']).toBe(588);
    expect(skuMapRes.qtyByItemId['s-gl15']).toBe(525);
    expect(skuMapRes.qtyByItemId['s-gl04']).toBe(320);
    expect(skuMapRes.qtyByItemId['s-gl22']).toBe(2508);

    // 1-click split into independent dispatch tabs (e.g. 1 full -00 + 2 sencillos -01 & -02)
    const { splitShipmentByDispatches } = require('@/lib/comercio-exterior/operation-ambiente.mjs');
    const fourCntsWith3Dispatches = mappedParsedCnts.map((c, i) => ({
      ...c,
      dispatchCode: i < 2 ? '-00' : i === 2 ? '-01' : '-02',
    }));
    const sourceSh = {
      shipmentId: 'emb-1',
      shipmentIndex: 1,
      operationNumber: 'Op51',
      customsBrokerRef: 'MZ26-9883-00',
      invoiceNumber: 'SN-26J133-1',
      blNumber: 'ONEYNBG123456',
      oceanFreightPureUsd: '10200.00',
      insuranceUsd: '110.00',
      finalInvoiceTotalUsd: '69748.80',
      containers: fourCntsWith3Dispatches,
      clearanceByScope: {
        ALL: {
          shippingLineCode: 'ONE',
          vesselVoyage: 'ONE AQUILA / 023E',
          terminalId: 'cmsa',
          groundDate: '2026-10-15',
          pedimentoPaid: true,
          modulationResult: 'verde',
        },
      },
    };
    const splitRes = splitShipmentByDispatches({
      shipment: sourceSh,
      existingShipments: [sourceSh],
      poItems: shinaierPoItems,
      supplierSkuMappings: shinaierMappings,
    });
    expect(splitRes).not.toBeNull();
    expect(splitRes.shipments).toHaveLength(3);
    expect(splitRes.shipments.map((s) => s.customsBrokerRef)).toEqual([
      'MZ26-9883-00',
      'MZ26-9883-01',
      'MZ26-9883-02',
    ]);
    expect(splitRes.shipments.map((s) => s.containers.length)).toEqual([2, 1, 1]);
    expect(splitRes.shipments.map((s) => s.oceanFreightPureUsd)).toEqual([
      '5100.00',
      '2550.00',
      '2550.00',
    ]);
    expect(splitRes.shipments.map((s) => s.insuranceUsd)).toEqual(['55.00', '27.50', '27.50']);
    // Shared arrival copied, per-pedimento status isolated cleanly on new tabs!
    expect(splitRes.shipments[1].blNumber).toBe('ONEYNBG123456');
    expect(splitRes.shipments[1].clearanceByScope.ALL.shippingLineCode).toBe('ONE');
    expect(splitRes.shipments[1].clearanceByScope.ALL.groundDate).toBe('2026-10-15');
    expect(splitRes.shipments[1].clearanceByScope.ALL.pedimentoPaid).toBe(false);
    expect(splitRes.shipments[1].clearanceByScope.ALL.modulationResult).toBe('');
    // PO Balance across all 3 split tabs must NOT duplicate a single piece!
    const splitBalance = computePoFulfillmentSummary(
      shinaierPoItems,
      splitRes.shipments,
      shinaierMappings
    );
    expect(splitBalance.totalOrdered).toBe(7164);
    expect(splitBalance.totalShipped).toBe(7168);
    expect(splitBalance.netDiff).toBe(4);

    // Extra SKU inside containers NOT present on original PO (SN-F244 / GL06: 9 + 17 = 26 PZA) must auto-append!
    const { augmentPoItemsWithContainerExtras } = require('@/lib/comercio-exterior/operation-ambiente.mjs');
    const mappingsWithGl06 = [
      ...shinaierMappings,
      {
        product_id: 'p-gl06',
        supplier_sku: 'SN-F244',
        internal_sku: 'GL06',
        product_name: 'Mesa Plegable 2.44',
        unit_price_usd: 26.8,
      },
    ];
    const augmentedItems = augmentPoItemsWithContainerExtras({
      poItems: shinaierPoItems,
      shipments: [sourceSh],
      supplierSkuMappings: mappingsWithGl06,
    });
    const extraGl06 = augmentedItems.find((x) => x.sku === 'GL06');
    expect(extraGl06).toBeTruthy();
    expect(extraGl06.isExtraNotInPo).toBe(true);
    expect(extraGl06.quantity).toBe(0);
    expect(extraGl06.unit_price_usd).toBe(26.8);

    const augmentedBalance = computePoFulfillmentSummary(
      augmentedItems,
      [sourceSh],
      mappingsWithGl06
    );
    expect(augmentedBalance.totalOrdered).toBe(7164);
    expect(augmentedBalance.totalShipped).toBe(7194);
    expect(augmentedBalance.netDiff).toBe(30);
    expect(augmentedBalance.varianceItems.map((v) => `${v.sku}:${v.diff}`)).toEqual([
      'GL22:4',
      'GL06:26',
    ]);

    // Stale Manufacturer tab saving over an already-split Admin PO must NEVER wipe Admin's Op#, Ref AA, BL, Freight, Clearance Dates, or split tabs!
    const { mergeSupplierEditIntoDbShipments } = require('@/lib/comercio-exterior/operation-ambiente.mjs');
    const staleSupplierSave = {
      shipmentId: 'emb-1',
      shipmentIndex: 1,
      stage: 'docs_uploaded',
      operationNumber: '',
      customsBrokerRef: '',
      blNumber: '',
      oceanFreightPureUsd: '',
      insuranceUsd: '',
      invoiceNumber: 'SN-26J133-1',
      invoiceDate: '2026-09-29',
      incoterm: 'FOB',
      incotermPort: 'Ningbo, China',
      finalInvoiceTotalUsd: '69748.80',
      containers: mappedParsedCnts, // All 4 containers from stale supplier tab
      clearanceByScope: { ALL: {} },
    };
    const safeMerged = mergeSupplierEditIntoDbShipments({
      dbShipments: splitRes.shipments, // Admin ALREADY split into 3 tabs (-00, -01, -02) with Op51, BL, Freight, ONE, groundDate!
      supplierShipment: staleSupplierSave,
    });
    expect(safeMerged.shipments).toHaveLength(3);
    expect(safeMerged.shipments[0].operationNumber).toBe('Op51');
    expect(safeMerged.shipments[0].customsBrokerRef).toBe('MZ26-9883-00');
    expect(safeMerged.shipments[0].blNumber).toBe('ONEYNBG123456');
    expect(safeMerged.shipments[0].oceanFreightPureUsd).toBe('5100.00');
    expect(safeMerged.shipments[0].clearanceByScope.ALL.shippingLineCode).toBe('ONE');
    expect(safeMerged.shipments[0].clearanceByScope.ALL.groundDate).toBe('2026-10-15');
    expect(safeMerged.shipments[0].containers).toHaveLength(2); // Keeps ONLY -00's 2 containers!
    expect(safeMerged.shipments[1].customsBrokerRef).toBe('MZ26-9883-01');
    expect(safeMerged.shipments[1].containers).toHaveLength(1); // -01 tab untouched!
    expect(safeMerged.shipments[2].customsBrokerRef).toBe('MZ26-9883-02');
    expect(safeMerged.shipments[2].containers).toHaveLength(1); // -02 tab untouched!

    // Multi-file auto-classifier & per-shipment document isolation verification
    const {
      classifyShippingDocumentSlot,
      filterDocsForShipment,
      buildShipmentDocStoragePath,
    } = require('@/lib/comercio-exterior/operation-ambiente.mjs');
    expect(classifyShippingDocumentSlot('Proforma Invoice SN-26J152-1.xlsx', 'manufacturer')).toBe('pi_confirmation');
    expect(classifyShippingDocumentSlot('Invoice SN-26J152-1.pdf', 'manufacturer')).toBe('invoice');
    expect(classifyShippingDocumentSlot('Packing List.pdf', 'manufacturer')).toBe('packing_list');
    expect(classifyShippingDocumentSlot('MBL_031G606873.pdf', 'admin')).toBe('bl');
    expect(classifyShippingDocumentSlot('Debit Note Freight.pdf', 'admin')).toBe('debit_note');
    expect(classifyShippingDocumentSlot('Carta_No_Previo_SN-26J152-1.pdf', 'admin')).toBe('carta_318');

    const sh2Path = buildShipmentDocStoragePath('rec-1', 'emb-2', 'invoice', 'pdf');
    expect(sh2Path).toMatch(/^rec-1\/sh_emb-2\/invoice_\d+\.pdf$/);
    const mixedDocs = [
      { id: 'd1', file_type: 'invoice', storage_path: 'rec-1/invoice_111.pdf' }, // legacy -> Shipment #1 only
      { id: 'd2', file_type: 'invoice', storage_path: sh2Path }, // Shipment #2 only
    ];
    expect(filterDocsForShipment(mixedDocs, 'emb-1', true).map((d) => d.id)).toEqual(['d1']);
    expect(filterDocsForShipment(mixedDocs, 'emb-2', false).map((d) => d.id)).toEqual(['d2']);
    expect(filterDocsForShipment(mixedDocs, 'emb-3', false)).toEqual([]);
  });

  test('loads dynamic SIN IVA inland freight routes from Proveedores (e.g. GLO) without hardcoded BSL/ENCISO tariffs', () => {
    const {
      stripVatToSubtotal,
      computeInlandFiscalSummary,
      embedInlandRoutesInNotes,
      extractInlandRoutesFromNotes,
      stripInlandRoutesTag,
    } = require('@/lib/comercio-exterior/inland-freight.mjs');

    // Exact VAT stripping (legacy VAT-inclusive quotes -> clean SIN IVA subtotals)
    expect(stripVatToSubtotal(106720)).toBe(92000);
    expect(stripVatToSubtotal(68440)).toBe(59000);
    expect(stripVatToSubtotal(91640)).toBe(79000);
    expect(stripVatToSubtotal(45936)).toBe(39600);
    expect(stripVatToSubtotal(64960)).toBe(56000);

    // Fiscal breakdown for carrier invoice reference (+16% IVA, -4% Autotransporte retention)
    const fiscal = computeInlandFiscalSummary(92000, 0.16, 0.04);
    expect(fiscal.subtotalSinIva).toBe(92000);
    expect(fiscal.ivaMxn).toBe(14720);
    expect(fiscal.retentionMxn).toBe(3680);
    expect(fiscal.netPayableToCarrierMxn).toBe(103040);

    // Embed & extract routes in suppliers.notes without corrupting visible notes
    const rawNotes = embedInlandRoutesInNotes('Transportista preferente puerto Manzanillo', [
      {
        id: 'glo-mzn-slw-full',
        originPort: 'Manzanillo (160)',
        originShort: 'MZN',
        destination: 'Saltillo',
        mode: 'FULL',
        amountSinIva: 92000,
        retentionRate: 0.04,
        tariffYear: '2026',
      },
      {
        id: 'glo-mzn-tla-senc',
        originPort: 'Manzanillo (160)',
        originShort: 'MZN',
        destination: 'Tlalnepantla',
        mode: 'SENCILLO',
        amountSinIva: 54000,
        retentionRate: 0.04,
        tariffYear: '2026',
      },
    ]);
    expect(stripInlandRoutesTag(rawNotes)).toBe('Transportista preferente puerto Manzanillo');
    expect(extractInlandRoutesFromNotes(rawNotes)).toHaveLength(2);

    // Render ImportCostingForm with GLO as a service supplier
    localStorage.clear();
    render(
      <ImportCostingForm
        products={[]}
        serviceSuppliers={[
          {
            id: 'sup-glo',
            company_name: 'GLO Logística',
            short_name: 'GLO',
            service_types: ['flete'],
            notes: rawNotes,
            is_active: true,
          },
        ]}
      />
    );

    const tariffSelect = screen.getByLabelText('Selector de tarifa de flete terrestre');
    const optionTexts = Array.from(tariffSelect.querySelectorAll('option')).map((o) => o.textContent);

    // Zero hardcoded BSL / ENCISO broker names in the inland freight selector
    expect(optionTexts.some((t) => /BSL|ENCISO/i.test(t))).toBe(false);
    // Dynamic GLO SIN IVA routes appear
    expect(optionTexts.some((t) => /GLO.*MZN → Saltillo \(FULL\).*92,000 SIN IVA/i.test(t))).toBe(true);

    // Selecting GLO route populates the exact SIN IVA amount into the landed cost input
    fireEvent.change(tariffSelect, { target: { value: 'sup-glo::glo-mzn-slw-full' } });
    expect(screen.getByLabelText('Flete terrestre nacional MXN')).toHaveValue(92000);
  });

  test('normalizes invoice dates across ISO and DD/MM/YYYY formats and reconciles 1 SKU split into 2 proforma partidas by fraction', () => {
    const {
      normalizeDateToIso,
      areDatesEquivalent,
      parseProformaPartidas,
    } = require('@/lib/comercio-exterior/glosa.mjs');

    expect(normalizeDateToIso('2026-10-22')).toBe('2026-10-22');
    expect(normalizeDateToIso('22/10/2026')).toBe('2026-10-22');
    expect(normalizeDateToIso('22-10-2026')).toBe('2026-10-22');
    expect(normalizeDateToIso('22 OCT 2026')).toBe('2026-10-22');
    expect(areDatesEquivalent('2026-10-22', '22/10/2026')).toBe(true);
    expect(areDatesEquivalent('2026-10-22', '23/10/2026')).toBe(false);

    // Must stop at FIN DE PEDIMENTO and never return duplicate SEC 001 partidas
    const singlePartidaPdfText = `
PARTIDAS
001 94037003 00 0 1 6 3,320.000 6 3,320.00000 CHN CHN IGI 25.00000 1 0 238175 IVA 16.00000 1 0 191760 NOM-050-SCFI-2004
********** FIN DE PEDIMENTO ****** NUM. TOTAL DE PARTIDAS: 1 ****** CLAVE PREVALIDADOR: 010 **********
001 94037003 00 0 1 6 3,320.000
`;
    const parsedSingle = parseProformaPartidas(singlePartidaPdfText);
    expect(parsedSingle).toHaveLength(1);
    expect(parsedSingle[0].seq).toBe(1);
    expect(parsedSingle[0].qty).toBe(3320);
    expect(parsedSingle[0].igiRate).toBe(25);

    // Scenario with 1 SKU (3,320 PZA, 94037003, 25% IGI) vs Proforma splitting by container into 2 partidas (1,660 + 1,660 = 3,320 PZA)
    localStorage.clear();
    render(
      <ImportCostingForm
        products={[]}
        initialScenario={{
          ...PRESET_SCENARIOS['MZ26-9883-00'],
          id: 'TEST-SPLIT-PARTIDAS',
          invoiceDate: '2026-10-22',
          declaredInvoiceDate: '22/10/2026',
          lines: [
            {
              id: 'gl54',
              sku: 'GL54',
              name: 'Mesa Plegable 1.80 x 66',
              category: 'MESAS',
              fraction: '94037003',
              quantity: '3320',
              price: '10.95',
              salePriceMxn: '600',
              igiRate: '25',
              unitCbm: '',
            },
          ],
          declaredPartidas: [
            { seq: 1, fraction: '94037003', nico: '00', qty: 1660, igiRate: 25, ccMxn: 0, nom: 'NOM-050-SCFI-2004' },
            { seq: 2, fraction: '94037003', nico: '00', qty: 1660, igiRate: 25, ccMxn: 0, nom: 'NOM-050-SCFI-2004' },
          ],
        }}
      />
    );

    const quoterSubtabs = within(screen.getByRole('tablist', { name: 'Secciones del cotizador' }));
    fireEvent.click(quoterSubtabs.getByRole('tab', { name: /Glosa de Proforma/i }));
    const glosaMatrix = within(screen.getByRole('region', { name: 'Matriz de glosa del pedimento' }));
    // Reconciled green badge appears, NOT a red mismatch error
    expect(glosaMatrix.getByText(/Cuadra por Fracción \(1 SKU ↔ 2 partidas · 3,320 PZA\)/i)).toBeInTheDocument();
    expect(glosaMatrix.queryByText(/Corregir Fecha de Factura/i)).not.toBeInTheDocument();
    expect(glosaMatrix.queryByText(/Discrepancia en total de partidas/i)).not.toBeInTheDocument();
  });

  test('parses Altamira (810 · Patente 3441) multi-page pedimento layout including comma weights, incrementables, supplier address, BL, container, and all 4 IGI/IGE partidas', () => {
    const { parseProformaText } = require('@/lib/comercio-exterior/glosa.mjs');
    const altamiraText = `
Referencia: DAGA5886
PEDIMENTO
26 81 3441 6100168 IMP A1 IMD
9 18.42500 15,530.500 810
1 7 7
 27,702.40
 510,416
 339,893
 339,893.00 1,013 169,510 0 0
GPR230911971
GREENLAND PRODUCTS S.A DE C.V
VITO ALESSIO ROBLES No Ext. 3550 No. Int. 9 Col. NAZARIO S ORTIZ GARZA C.P.25100 SALTILLO, COAHUILA DE ZARAGOZA, MEXICO
CLAVE DE LA SECCION ADUANERA DE DESPACHO:
810
MARCAS, NÚMEROS Y TOTAL DE BULTOS: S/M S/N 1344
FECHA ENTRADA 18/10/2026
FECHA DE PAGO 27/10/2026
CUADRO DE LIQUIDACION
EFECTIVO
OTROS
TOTAL
 234,806
 0
 234,806
ANEXO DEL PEDIMENTO
91330502MA28C9083E HUZHOU SHINAIER FURNISHING CO., LTD. LINGANG RD No Ext. 11 C.P.313000 DAIXI TOWN,WUXING DISTRICT, HUZHOU CITY, ZHEJIANG, CHINA
VINCULACION
NO
NUMERO DE ACUSE DE VALOR FECHA INCOTERM MONEDA FACT. VAL. MON. FACT. FACTOR MON. FACT. VAL. DOLARES
SN-26J070-1 07/08/2026 FOB USD 18,447.40 1.00000000 18,447.40
COVE268D5SHY8
NÚMERO (GUIA/ORDEN EMBARQUE)/ID MEDUACO23603 M
NÚMERO/TIPO MSNU7425028 3
PARTIDAS
 1
94037003 00 0 1 6 50.000 6 50.00000 CHN CHN IGI/IGE 25.000000 1 0 6,052
MESA PLEGABLE DE PLASTICO IVA 16.000000 1 0 4,873
N3 NOM-050-SCFI-2004
OBSERVACIONES A NIVEL PARTIDA
MARCA:GREENLAND
SKU:SN-F180-15
 2
94037003 00 0 1 6 727.000 6 727.00000 CHN CHN IGI/IGE 25.000000 1 0 61,854
MESA PLEGABLE DE PLASTICO IVA 16.000000 1 0 49,800
N3 NOM-050-SCFI-2004
OBSERVACIONES A NIVEL PARTIDA
MARCA:GREENLAND
SKU:SN-F180-7
 3
94037003 00 0 1 6 260.000 6 260.00000 CHN CHN IGI/IGE 25.000000 1 0 28,056
MESA PLEGABLE DE PLASTICO IVA 16.000000 1 0 22,589
N3 NOM-050-SCFI-2004
OBSERVACIONES A NIVEL PARTIDA
MARCA:GREENLAND
SKU:SN-F180-2W
 4
94037003 00 0 1 6 307.000 6 307.00000 CHN CHN IGI/IGE 25.000000 1 0 31,641
MESA PLEGABLE DE PLASTICO IVA 16.000000 1 0 25,475
N3 NOM-050-SCFI-2004
FIN DE PEDIMENTO NUM. TOTAL DE PARTIDAS: 4 CLAVE PREVALIDADOR: 010
`;

    const parsed = parseProformaText(altamiraText);
    expect(parsed.pedimentoNumber).toBe('26 81 3441 6100168');
    expect(parsed.customsOffice).toBe('810 · Altamira, Tamaulipas');
    expect(parsed.declaredTdcPedimento).toBe('18.425');
    expect(parsed.declaredGrossWeightKg).toBe('15530.5');
    expect(parsed.declaredPackages).toBe('1344');
    expect(parsed.declaredEntryDate).toBe('18/10/2026');
    expect(parsed.declaredPaymentDate).toBe('27/10/2026');
    expect(parsed.declaredValorDolares).toBe('27702.4');
    expect(parsed.declaredValorAduanaMxn).toBe('510416');
    expect(parsed.declaredValorComercialMxn).toBe('339893');
    expect(parsed.declaredSeguroMxn).toBe('1013');
    expect(parsed.declaredFleteMxn).toBe('169510');
    expect(parsed.declaredTotalLiquidationMxn).toBe('234806');
    expect(parsed.declaredImporterRfc).toBe('GPR230911971');
    expect(parsed.declaredImporterAddress).toContain('25100');
    expect(parsed.declaredInvoiceNumber).toBe('SN-26J070-1');
    expect(parsed.declaredCoveNumber).toBe('COVE268D5SHY8');
    expect(parsed.declaredInvoiceDate).toBe('07/08/2026');
    expect(parsed.declaredIncoterm).toBe('FOB');
    expect(parsed.declaredValMonFactUsd).toBe('18447.4');
    expect(parsed.declaredSupplierTaxId).toBe('91330502MA28C9083E');
    expect(parsed.declaredSupplierName).toBe('HUZHOU SHINAIER FURNISHING CO., LTD.');
    expect(parsed.declaredSupplierAddress).toContain('LINGANG RD');
    expect(parsed.declaredSupplierAddress).not.toContain('HUZHOU SHINAIER');
    expect(parsed.declaredVinculacion).toBe('NO');
    expect(parsed.declaredBlNumber).toBe('MEDUACO23603');
    expect(parsed.declaredContainers).toBe('MSNU7425028');
    expect(parsed.declaredPartidas).toHaveLength(4);
    expect(parsed.declaredPartidas.map((p) => `${p.seq}:${p.fraction}:${p.qty}:${p.igiRate}`)).toEqual([
      '1:94037003:50:25',
      '2:94037003:727:25',
      '3:94037003:260:25',
      '4:94037003:307:25',
    ]);
  });

  test('includes Cargo Insurance (Seguro de Mercancía USD) in Commercial Landed Cost and allocates by value share', () => {
    const model = calculateExcelWorkbookModel({
      tdcCompraGoods: '19.8',
      tdcOceanFreight: '19.8',
      tdcPedimento: '19.027',
      oceanFreightPureUsd: '13616',
      oceanCarrierChargesUsd: '444',
      forwardingFeeUsd: '0',
      insuranceUsd: '101',
      inlandFreightMxn: '92672.41',
      dtaRatePermille: '8',
      prvMxn: '330',
      ivaRatePct: '16',
      allocationMode: 'hybrid_cbm',
      lines: [
        {
          id: 'gl54',
          sku: 'GL54',
          name: 'Mesa Plegable 1.80',
          category: 'MESAS',
          fraction: '94037003',
          quantity: '3320',
          price: '10.95',
          salePriceMxn: '550',
          igiRate: '25',
          unitCbm: '',
        },
      ],
      agencyExpenses: [],
    });

    expect(model.includeInsuranceInCommercialCost).toBe(true);
    expect(model.insuranceCommercialMxn).toBeCloseTo(101 * 19.8, 2); // 1,999.80
    expect(model.totalLandedCostMxn).toBeCloseTo(
      model.totalGoodsMxn +
        model.oceanTotalMxn +
        model.forwardingFeeMxn +
        model.insuranceCommercialMxn +
        model.inlandFreightMxn +
        model.importNetForCostingMxn,
      2
    );
    // Single active SKU absorbs 100% of totalLandedCostMxn including insurance
    expect(model.lines[0].totalLineLandedMxn).toBeCloseTo(model.totalLandedCostMxn, 2);
  });

  test('enforces NIF C-4 / IAS 2 standard: strips 16% VAT from retail prices and agency fees for pure SIN IVA margin while tracking full VAT in Treasury Cash Outlay', () => {
    const model = calculateExcelWorkbookModel({
      tdcCompraGoods: '19.8',
      tdcOceanFreight: '19.8',
      tdcPedimento: '19.027',
      oceanFreightPureUsd: '13616',
      oceanCarrierChargesUsd: '444',
      forwardingFeeUsd: '0',
      insuranceUsd: '101',
      inlandFreightMxn: '92672.41',
      dtaRatePermille: '8',
      prvMxn: '330',
      ivaRatePct: '16',
      salePricesIncludeVat: true,
      agencyExpensesIncludeVat: true,
      allocationMode: 'hybrid_cbm',
      lines: [
        {
          id: 'gl54',
          sku: 'GL54',
          name: 'Mesa Plegable 1.80',
          category: 'MESAS',
          fraction: '94037003',
          quantity: '3320',
          price: '10.95',
          salePriceMxn: '550', // Gross PVP incl. 16% IVA
          igiRate: '25',
          unitCbm: '',
        },
      ],
      agencyExpenses: [
        { id: 'hon', name: 'HONORARIOS AGENCIA', amount: '11600', basis: 'value' }, // 10,000 + 1,600 IVA
      ],
    });

    // Agency VAT stripped from Landed Cost: $11,600 / 1.16 = $10,000 net + $1,600 VAT
    expect(model.totalAgencyNetSinIvaMxn).toBeCloseTo(10000, 2);
    expect(model.agencyVatMxn).toBeCloseTo(1600, 2);

    // Sale Revenue stripped of 16% VAT: 3,320 * $550 = $1,826,000 gross -> $1,574,137.93 net + $251,862.07 VAT
    expect(model.totalSaleGrossMxn).toBeCloseTo(1826000, 2);
    expect(model.totalSaleMxn).toBeCloseTo(1826000 / 1.16, 2);
    expect(model.totalSaleVatMxn).toBeCloseTo(1826000 - 1826000 / 1.16, 2);
    expect(model.lines[0].salePriceNetMxn).toBeCloseTo(550 / 1.16, 4);

    // Real Gross Profit = Net Sale SIN IVA - Total Landed Cost SIN IVA (zero fake VAT profit)
    expect(model.grossProfitMxn).toBeCloseTo(model.totalSaleMxn - model.totalLandedCostMxn, 2);

    // Treasury Cash Outlay includes ALL input VAT (customs + agency + inland)
    expect(model.inlandVatMxn).toBeCloseTo(92672.41 * 0.16, 2);
    expect(model.totalOperationInputVatMxn).toBeCloseTo(
      model.customsRecoverableVatMxn + model.agencyVatMxn + model.inlandVatMxn,
      2
    );
    expect(model.totalCashOutlayMxn).toBeCloseTo(
      model.totalLandedCostMxn + model.totalOperationInputVatMxn,
      2
    );
    expect(model.netVatBalanceMxn).toBeCloseTo(
      model.totalSaleVatMxn - model.totalOperationInputVatMxn,
      2
    );
  });

  test('builds executive Customs Broker email draft and Outlook Classic X-Unsent .eml with embedded PDF attachments', () => {
    const {
      buildBrokerEmailDraft,
      buildOutlookUnsentEml,
      parseEmailList,
    } = require('@/lib/comercio-exterior/dispatch-package.mjs');

    expect(parseEmailList('ejecutivo@bsl.com.mx; trafico@bsl.com.mx, invalid-email')).toEqual([
      'ejecutivo@bsl.com.mx',
      'trafico@bsl.com.mx',
    ]);

    const draft = buildBrokerEmailDraft({
      po: { po_number: 'PO-20260921-89', destination_code: 'VITO' },
      supplier: { name: 'HUZHOU SHINAIER FURNISHING CO., LTD.', taxId: '91330502MA28C9083E' },
      ambiente: {
        operationNumber: 'Op48',
        customsBrokerRef: 'MZ26-10002',
        invoiceNumber: 'SN-26J152-1',
        invoiceDate: '2026-10-22',
        blNumber: '031G606873',
        incoterm: 'FOB',
        portOfLoading: 'Ningbo, China',
        etdDate: '2026-10-25',
        shippingLineCode: 'WHLC',
        vesselVoyage: 'WAN HAI 326 / E056',
        oceanFreightPureUsd: '13616',
        insuranceUsd: '101',
        clearance: { etaDate: '2026-11-27', groundDate: '2026-11-28' },
      },
      dispatch: {
        dispatchCode: '-00',
        containerListStr: 'WHSU8155936, WHSU8696381',
        totalGrossWeightKg: 31872,
        totalPackages: 3320,
        allocatedOceanPureUsd: 13616,
        allocatedInsuranceUsd: 101,
        containers: [
          { containerNo: 'WHSU8155936', sealNo: 'WHLX774124', packages: 1660, grossWeightKg: 15936, skusText: 'GL54: 1,660' },
          { containerNo: 'WHSU8696381', sealNo: 'WHLX774125', packages: 1660, grossWeightKg: 15936, skusText: 'GL54: 1,660' },
        ],
      },
      poItems: [{ sku: 'GL54', name: 'Mesa Plegable 1.80', quantity: 3320, unit_price_usd: 10.95 }],
      importerProfile: {
        name: 'GREENLAND PRODUCTS, S.A. DE C.V.',
        rfc: 'GPR230911971',
        legalRepName: 'Alain Alejandro Ramos Cervantes',
        email: 'alain.ramos@greenland-products.com.mx',
      },
      selectedBroker: { patent: '3904', name: 'ROBERTO ROCHA GONZALEZ', agency: 'BSL Manzanillo' },
      selectedOffice: { code: '160', label: 'Aduana de Manzanillo (160)' },
      selectedTerminal: { name: 'Contecon Manzanillo (CMSA)' },
      customInstructions: 'Despachar en modalidad FULL con GLO a Saltillo.',
      attachedFileNames: ['Invoice_SN-26J152-1.pdf', 'Carta_Regla_3_1_8_SN-26J152-1.pdf'],
      attachedDocTypes: ['invoice', 'packing_list', 'carta_318', 'no_previo'],
    });

    expect(draft.subject).toContain('IMPORTACIÓN #48 2026 MXZLO // WHL 031G606873');
    expect(draft.subject).toContain('**GREENLAND PRODUCTS**');
    expect(draft.htmlBody).toContain('WHSU8155936');
    expect(draft.htmlBody).toContain('NINGBO');
    expect(draft.htmlBody).toContain('MANZANILLO');
    expect(draft.htmlBody).toContain('FULL<br/>A<br/>SALTILLO');
    expect(draft.htmlBody).toContain('13,616.00');
    expect(draft.htmlBody).toContain('101.00');
    expect(draft.htmlBody).toContain('Aún tengo pendiente el BL para revalidar');
    expect(draft.htmlBody).toContain('Despachar en modalidad FULL con GLO a Saltillo.');

    const eml = buildOutlookUnsentEml({
      from: 'alain.ramos@greenland-products.com.mx',
      to: 'ejecutivo@bsl.com.mx',
      cc: 'alain.ramos@greenland-products.com.mx',
      subject: draft.subject,
      htmlBody: draft.htmlBody,
      textBody: draft.textBody,
      attachments: [
        {
          fileName: 'Carta_Regla_3_1_8_SN-26J152-1.pdf',
          mimeType: 'application/pdf',
          bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]), // %PDF-1.4
        },
      ],
    });

    expect(eml.startsWith('X-Unsent: 1\r\n')).toBe(true);
    expect(eml).toContain('To: ejecutivo@bsl.com.mx\r\n');
    expect(eml).toContain('Cc: alain.ramos@greenland-products.com.mx\r\n');
    expect(eml).toContain('Content-Type: multipart/mixed;');
    expect(eml).toContain('Content-Disposition: attachment; filename="Carta_Regla_3_1_8_SN-26J152-1.pdf"');
    expect(eml).toContain('JVBERi0xLjQ='); // Base64 of %PDF-1.4
  });
});

describe('MVE · Manifestación de Valor Electrónica (Formato E2 · RGCE 1.5.1 · Art. 81 RLA)', () => {
  test('computeMveSummary reconciles 30/70 payments, Art. 65 incrementables, Circular BSL048/2025 indirect payments vs. commercial compensations, and Art. 66 decrementables', async () => {
    const {
      computeMveSummary,
      buildVucemE2CaptureText,
    } = await import('@/lib/comercio-exterior/mve.mjs');

    const ambiente = {
      invoiceNumber: 'CI2026910A9',
      invoiceDate: '2026-10-15',
      finalInvoiceTotalUsd: '50000.00',
      incoterm: 'FOB',
      oceanFreightPureUsd: '6000.00',
      oceanCarrierChargesUsd: '150.00',
      insuranceUsd: '100.00',
      vinculacion: 'NO',
    };

    const mve = {
      coveNumber: 'COVE268ENTX65',
      mnvaFolio: 'MNVA270001234',
      exchangeRate: '20.00',
      valuationMethod: '1',
      paidEntries: [
        { id: 'p1', date: '2026-09-01', amount: '15000.00', currency: 'USD', exchangeRate: '20.00', form: 'TE' },
      ],
      payableEntries: [
        { id: 'pp1', date: '2026-11-15', amount: '35000.00', currency: 'USD', exchangeRate: '20.00', form: 'TE' },
      ],
      compensations: [
        // Legal Indirect Payment (Art. 64 LA / Art. 112 RLA) -> MUST ADD to Valor en Aduana
        {
          id: 'c1',
          subtype: 'indirect_molds_tools',
          date: '2026-09-20',
          amount: '1000.00',
          currency: 'USD',
          exchangeRate: '20.00',
          reason: 'Moldes y pruebas pagadas por cuenta del proveedor',
        },
        // Genuine Commercial Compensation / Discount -> MUST NOT ADD to Valor en Aduana
        {
          id: 'c2',
          subtype: 'commercial_penalty',
          date: '2026-10-10',
          amount: '500.00',
          currency: 'USD',
          exchangeRate: '20.00',
          reason: 'Penalización comercial por retraso en embarque',
        },
      ],
      decrementables: [
        { id: 'd1', type: 'FLETE_POST', date: '2026-11-01', amount: '250.00', currency: 'USD', exchangeRate: '20.00' },
      ],
    };

    const summary = computeMveSummary({
      ambiente,
      mve,
      importerProfile: { name: 'GREENLAND PRODUCTS SA DE CV', rfc: 'GPR230911971' },
      broker: { name: 'ROBERTO ROCHA', patent: '3904', rfc: 'ROGR700101AAA' },
    });

    expect(summary.totalPaidUsd).toBe(15000);
    expect(summary.totalPayableUsd).toBe(35000);
    expect(summary.paymentsMatchInvoice).toBe(true);
    expect(summary.totalIndirectPaymentsUsd).toBe(1000);
    expect(summary.totalCommercialCompensationsUsd).toBe(500);
    // By default destination carrier charges ($150 ISPS/container protection) are excluded from Art. 65 -> 6,000 + 100 = 6,100 USD
    expect(summary.totalIncrementablesUsd).toBe(6100);
    expect(summary.excludedDestinationChargesUsd).toBe(150);
    expect(summary.totalDecrementablesUsd).toBe(250);
    // Valor en Aduana MXN = (50,000 + 1,000 indirect + 6,100 incr - 250 decr) * 20 = 56,850 * 20 = 1,137,000 MXN
    expect(summary.totalValorAduanaMxn).toBe(1137000);
    expect(summary.consultRfcs.map((r) => r.rfc)).toContain('ROGR700101AAA');

    // When explicitly marked as origin incrementables, carrier charges ARE included -> 6,250 USD -> 1,140,000 MXN
    const summaryWithOriginCarrier = computeMveSummary({
      ambiente,
      mve: { ...mve, includeCarrierChargesAsIncrementable: true },
      importerProfile: { name: 'GREENLAND PRODUCTS SA DE CV', rfc: 'GPR230911971' },
      broker: { name: 'ROBERTO ROCHA', patent: '3904', rfc: 'ROGR700101AAA' },
    });
    expect(summaryWithOriginCarrier.totalIncrementablesUsd).toBe(6250);
    expect(summaryWithOriginCarrier.totalValorAduanaMxn).toBe(1140000);

    const guide = buildVucemE2CaptureText({
      ambiente,
      mveSummary: summary,
      importerProfile: { name: 'GREENLAND PRODUCTS SA DE CV', rfc: 'GPR230911971' },
    });
    expect(guide).toContain('COVE268ENTX65');
    expect(guide).toContain('MNVA270001234');
    expect(guide).toContain('1,137,000.00');
    expect(guide).toContain('ROGR700101AAA');
  });

  test('evaluateMveArt81Readiness enforces all mandatory Art. 81 RLA supports and flips isReadyToTransmit when complete', async () => {
    const {
      computeMveSummary,
      evaluateMveArt81Readiness,
    } = await import('@/lib/comercio-exterior/mve.mjs');

    const ambiente = {
      invoiceNumber: 'SN-26J152-1',
      finalInvoiceTotalUsd: '10000',
      blNumber: '031G606873',
      oceanFreightPureUsd: '2000',
      insuranceUsd: '100',
      incoterm: 'FOB',
    };

    const incompleteSummary = computeMveSummary({
      ambiente,
      mve: { coveNumber: '', exchangeRate: '20' },
    });
    const rIncomplete = evaluateMveArt81Readiness({
      ambiente,
      mveSummary: incompleteSummary,
      shipmentDocs: [],
      supplierContract: null,
    });
    expect(rIncomplete.isReadyToTransmit).toBe(false);
    expect(rIncomplete.mandatoryOkCount).toBeLessThan(rIncomplete.mandatoryTotal);

    const completeSummary = computeMveSummary({
      ambiente,
      mve: {
        coveNumber: 'COVE268TEST99',
        exchangeRate: '20',
        noIndirectPaymentsConfirmed: true,
        paidEntries: [{ id: 'p1', date: '2026-10-01', amount: '10000', currency: 'USD', exchangeRate: '20', form: 'TE' }],
      },
    });
    const rComplete = evaluateMveArt81Readiness({
      ambiente,
      mveSummary: completeSummary,
      shipmentDocs: [
        { file_type: 'invoice', file_name: 'Invoice.pdf' },
        { file_type: 'bl', file_name: 'BL.pdf' },
        { file_type: 'packing_list', file_name: 'PackingList.pdf' },
        { file_type: 'debit_note', file_name: 'DebitNote.pdf' },
        { file_type: 'swift_payment', file_name: 'SWIFT_Pago.pdf' },
      ],
      supplierContract: { status: 'signed', contractNumber: 'GL-2027-01' },
    });
    expect(rComplete.mandatoryOkCount).toBe(rComplete.mandatoryTotal);
    expect(rComplete.isReadyToTransmit).toBe(true);
  });

  test('parseProformaText extracts MNVA folio and crossAuditMveAgainstProforma catches Valor en Aduana & MNVA mismatches before payment', async () => {
    const { parseProformaText } = await import('@/lib/comercio-exterior/glosa.mjs');
    const {
      computeMveSummary,
      crossAuditMveAgainstProforma,
    } = await import('@/lib/comercio-exterior/mve.mjs');

    const proformaSample = [
      'TIPO CAMBIO 20.0000',
      'VALOR ADUANA 1,100,000',
      'EDOCUMENT COVE268ENTX65',
      'EDOCUMENT MNVA270009999',
      'VINCULACION NO',
    ].join('\n');

    const parsed = parseProformaText(proformaSample);
    expect(parsed.declaredCoveNumber).toBe('COVE268ENTX65');
    expect(parsed.declaredMnvaFolio).toBe('MNVA270009999');

    const ambiente = {
      finalInvoiceTotalUsd: '50000',
      oceanFreightPureUsd: '5000',
      vinculacion: 'NO',
    };
    // MVE includes a $2,000 USD indirect payment (+$40,000 MXN) that the broker missed in the proforma!
    const mveSummary = computeMveSummary({
      ambiente,
      mve: {
        coveNumber: 'COVE268ENTX65',
        mnvaFolio: 'MNVA270001234',
        exchangeRate: '20',
        compensations: [
          { id: 'c1', subtype: 'indirect_molds_tools', amount: '2000', currency: 'USD', exchangeRate: '20' },
        ],
      },
    });

    const auditBad = crossAuditMveAgainstProforma({
      mveSummary,
      proforma: {
        ...parsed,
        declaredValorAduanaMxn: '1100000',
        declaredVinculacion: 'NO',
      },
      ambiente,
    });
    expect(auditBad.isClean).toBe(false);
    expect(auditBad.mismatches.map((m) => m.id)).toEqual(
      expect.arrayContaining(['mve_valor_aduana', 'mve_mnva'])
    );

    const auditClean = crossAuditMveAgainstProforma({
      mveSummary,
      proforma: {
        declaredValorAduanaMxn: '1140000',
        declaredCoveNumber: 'COVE268ENTX65',
        declaredMnvaFolio: 'MNVA270001234',
        declaredVinculacion: 'NO',
      },
      ambiente,
    });
    expect(auditClean.isClean).toBe(true);
    expect(auditClean.mismatches).toHaveLength(0);
  });

  test('classifyShippingDocumentSlot auto-routes SWIFT & MVE acuses and splitShipmentByDispatches resets per-pedimento MVE folio on new tabs', async () => {
    const {
      classifyShippingDocumentSlot,
      splitShipmentByDispatches,
    } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');

    expect(classifyShippingDocumentSlot('SWIFT_Transfer_30pct_Freeman.pdf')).toBe('swift_payment');
    expect(classifyShippingDocumentSlot('Acuse_MVE_MNVA270001234.pdf')).toBe('mve_acuse');
    expect(classifyShippingDocumentSlot('Manifestacion_de_Valor_E2.pdf')).toBe('mve_acuse');

    const splitRes = splitShipmentByDispatches({
      shipment: {
        shipmentId: 'emb-1',
        customsBrokerRef: 'MZ26-9883-00',
        oceanFreightPureUsd: '10000',
        insuranceUsd: '200',
        containers: [
          { id: 'c1', containerNumber: 'ONEU1111111', dispatchCode: '-00' },
          { id: 'c2', containerNumber: 'ONEU2222222', dispatchCode: '-01' },
        ],
        mve: {
          valuationMethod: '1',
          exchangeRate: '20.1234',
          coveNumber: 'COVE268SHARED',
          mnvaFolio: 'MNVA270000001',
          pedimentoNumber: '26 16 3904 6001234',
          status: 'transmitted',
          noIndirectPaymentsConfirmed: true,
        },
      },
    });

    expect(splitRes.shipments).toHaveLength(2);
    expect(splitRes.shipments[0].mve.mnvaFolio).toBe('MNVA270000001');
    expect(splitRes.shipments[1].mve.mnvaFolio).toBe('');
    expect(splitRes.shipments[1].mve.pedimentoNumber).toBe('');
    expect(splitRes.shipments[1].mve.status).toBe('draft');
    expect(splitRes.shipments[1].mve.coveNumber).toBe('COVE268SHARED');
    expect(splitRes.shipments[1].mve.exchangeRate).toBe('20.1234');
  });
});

describe('Consolidación Multi-PO (2+ POs en 1 Factura/BL + Parciales + Despachos Individuales)', () => {
  test('consolidates PO-A (full) + PO-B (partial with shared & exclusive SKUs) across 3 containers, splits into individual dispatches, and auto-deducts remaining balance on PO-B', async () => {
    const {
      buildConsolidatedPoItems,
      extractSkuQtyMapFromContainers,
      splitShipmentByDispatches,
      embedShipmentsInNotes,
      computeCrossPoOutboundShipments,
      computePoFulfillmentSummary,
      createNewPartialShipment,
    } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');

    const poA = {
      id: 'po-a',
      po_number: 'PO-20261201-01',
      supplier_id: 'sup-1',
      items: [
        { id: 'item-a-gl01', product_id: 'p-gl01', sku: 'GL01', name: 'Mesa 1.80', quantity: 1000, unit_price_usd: 15 },
      ],
      notes: '',
    };

    const poB = {
      id: 'po-b',
      po_number: 'PO-20261201-02',
      supplier_id: 'sup-1',
      items: [
        // Shared SKU GL01 (ordered 1,000, only 400 ship in this consolidated BL -> 600 remain!)
        { id: 'item-b-gl01', product_id: 'p-gl01', sku: 'GL01', name: 'Mesa 1.80', quantity: 1000, unit_price_usd: 15 },
        // Exclusive SKU GL06 (ordered 500, only 200 ship in this consolidated BL -> 300 remain!)
        { id: 'item-b-gl06', product_id: 'p-gl06', sku: 'GL06', name: 'Mesa 2.44', quantity: 500, unit_price_usd: 22 },
      ],
      notes: '',
    };

    // 1. Consolidate PO-A + PO-B in one physical shipment (1 Invoice, 1 BL, 3 containers, each dispatched individually)
    const consolidatedItems = buildConsolidatedPoItems({
      primaryPo: poA,
      primaryItems: poA.items,
      linkedPoIds: ['po-b'],
      allOrders: [poA, poB],
    });
    expect(consolidatedItems).toHaveLength(3);
    expect(consolidatedItems[1].isLinkedPoItem).toBe(true);
    expect(consolidatedItems[1].sourcePoNumber).toBe('PO-20261201-02');

    const consolidatedShipment = {
      shipmentId: 'emb-1',
      shipmentLabel: 'Emb. 1',
      operationNumber: 'Op51',
      customsBrokerRef: 'MZ26-10500-00',
      invoiceNumber: 'INV-CONSOL-001',
      blNumber: 'BL-CONSOL-3CNT',
      oceanFreightPureUsd: '9000.00',
      insuranceUsd: '150.00',
      linkedPoIds: ['po-b'],
      containers: [
        { id: 'c1', containerNumber: 'WHSU1111111', dispatchCode: '-00', skuBreakdownText: 'GL01: 700' },
        { id: 'c2', containerNumber: 'WHSU2222222', dispatchCode: '-01', skuBreakdownText: 'GL01: 700' },
        { id: 'c3', containerNumber: 'WHSU3333333', dispatchCode: '-02', skuBreakdownText: 'GL06: 200' },
      ],
    };

    // FIFO shared-SKU distribution: 1,400 total GL01 -> 1,000 fills PO-A, 400 goes to PO-B; 200 GL06 -> PO-B
    const extracted = extractSkuQtyMapFromContainers(
      consolidatedShipment.containers,
      consolidatedItems
    );
    expect(extracted.qtyByItemId['item-a-gl01']).toBe(1000);
    expect(extracted.qtyByItemId['item-b-gl01']).toBe(400);
    expect(extracted.qtyByItemId['item-b-gl06']).toBe(200);

    // 2. Split the 3 containers into 3 individual dispatch tabs (-00, -01, -02) so each matches its individual pedimento
    const splitRes = splitShipmentByDispatches({
      shipment: consolidatedShipment,
      existingShipments: [consolidatedShipment],
      poItems: consolidatedItems,
    });
    expect(splitRes.shipments).toHaveLength(3);
    // Every split tab preserves linkedPoIds & prorates $9,000 freight -> $3,000 each
    expect(splitRes.shipments.every((s) => s.linkedPoIds.includes('po-b'))).toBe(true);
    expect(splitRes.shipments.map((s) => s.oceanFreightPureUsd)).toEqual(['3000.00', '3000.00', '3000.00']);

    // Save consolidated shipment back into PO-A notes and verify PO-B automatically sees the deduction!
    const poAWithShipment = {
      ...poA,
      notes: embedShipmentsInNotes('', [consolidatedShipment]),
    };

    const crossPoB = computeCrossPoOutboundShipments({
      targetPo: poB,
      allOrders: [poAWithShipment, poB],
    });
    expect(crossPoB.externalShipments).toHaveLength(1);
    expect(crossPoB.externalShipments[0].hostPoNumber).toBe('PO-20261201-01');
    expect(crossPoB.externalShippedByItemId['item-b-gl01']).toBe(400);
    expect(crossPoB.externalShippedByItemId['item-b-gl06']).toBe(200);
    expect(crossPoB.totalExternalUnits).toBe(600);

    // 3. PO-B fulfillment automatically deducts the 600 units shipped inside PO-A -> 900 remain!
    const poBFulfillment = computePoFulfillmentSummary(
      poB.items,
      [],
      [],
      crossPoB.externalShippedByItemId
    );
    expect(poBFulfillment.totalOrdered).toBe(1500);
    expect(poBFulfillment.totalExternalShipped).toBe(600);
    expect(poBFulfillment.totalShipped).toBe(600);
    expect(poBFulfillment.totalRemaining).toBe(900);

    // 4. When PO-B creates its next shipment (Emb. 2 for the remaining complement), it pre-fills ONLY 600 GL01 + 300 GL06!
    const nextPoBShipment = createNewPartialShipment({
      po: poB,
      existingShipments: [],
      poItems: poB.items,
      externalShippedByItemId: crossPoB.externalShippedByItemId,
    });
    expect(nextPoBShipment.shippedQtyByItemId['item-b-gl01']).toBe('600');
    expect(nextPoBShipment.shippedQtyByItemId['item-b-gl06']).toBe('300');
    // Remaining USD = 600 * 15 ($9,000) + 300 * 22 ($6,600) = $15,600.00
    expect(nextPoBShipment.finalInvoiceTotalUsd).toBe('15600.00');

    // 5. Manufacturer linking PO-B from Supplier Portal preserves linkedPoIds AND protects Admin fields on merge
    const { mergeSupplierEditIntoDbShipments } = await import(
      '@/lib/comercio-exterior/operation-ambiente.mjs'
    );
    const merged = mergeSupplierEditIntoDbShipments({
      dbShipments: [
        {
          shipmentId: 'emb-1',
          operationNumber: 'Op51',
          blNumber: 'BL-ADMIN-001',
          oceanFreightPureUsd: '9000',
          linkedPoIds: [],
        },
      ],
      supplierShipment: {
        shipmentId: 'emb-1',
        invoiceNumber: 'INV-CONSOL-001',
        linkedPoIds: ['po-b'],
      },
    });
    expect(merged.activeShipment.linkedPoIds).toEqual(['po-b']);
    expect(merged.activeShipment.operationNumber).toBe('Op51');
    expect(merged.activeShipment.blNumber).toBe('BL-ADMIN-001');
    expect(merged.activeShipment.oceanFreightPureUsd).toBe('9000');
    expect(merged.activeShipment.invoiceNumber).toBe('INV-CONSOL-001');
  });

  test('parseExcelPasteContainers multiplies per-carton Weight/CTN, CBM/CTN and Qty/CTN × CTN QTY for multi-SKU merged-cell container tables', async () => {
    const { parseExcelPasteContainers } = await import(
      '@/lib/comercio-exterior/operation-ambiente.mjs'
    );

    const pasted = [
      'Packing Item\tHSCODE\tBooking No.\tContainer No.\tSKU\tColors\tPacking Information\t\t\t\t\t\t\t',
      '\t\t\t\t\t\tCarton Size(cm)\t\t\tCBM/CTN (m³)\tWeight/CTN (kg)\t\tQty/CTN\tCTN QTY',
      '\t\t\t\t\t\tL\tW\tH\t\tN.W\tG.W\t\t',
      'FOLDING TENT\t6306120000\t036SZH2610036\tWHSU5777319\tGL43\t"Rojo 180\nAzul 230\nNegro 165\nAzul marino 170"\t157.5\t23\t25\t0.09\t21.3\t22.3\t1\t745',
      '\t\t\tWHSU6822794\tGL07\t"Rojo 100\nAzul 190\nBlanco 100\nVerde 50\nVino 100"\t154.0\t19.5\t20\t0.06\t17.9\t18.9\t1\t540',
      '\t\t\t\tGL43\t"Rojo 50\nAzul 101\nBlanco 100\nVino 83\nNaranja 50"\t157.5\t23\t25\t0.09\t21.3\t22.3\t1\t384',
      'Total\t\t\t\t\t\t-\t-\t-\t134.677\t33714\t35383\t-\t1669',
    ].join('\n');

    const parsed = parseExcelPasteContainers(pasted, {
      poItems: [
        { id: 'i1', sku: 'GL43', supplier_sku: '3×3 FOLDING TENT (HEXAGONAL)' },
        { id: 'i2', sku: 'GL07', supplier_sku: '3×3 FOLDING TENT (WHITE FRAME)' },
      ],
    });

    expect(parsed).toHaveLength(2);
    // Container 1: 745 × 22.3 = 16,613.50 kg GW; 745 × 21.3 = 15,868.50 kg NW; 745 × 0.09 = 67.05 CBM
    expect(parsed[0].containerNumber).toBe('WHSU5777319');
    expect(parsed[0].packages).toBe('745');
    expect(parsed[0].grossWeightKg).toBe('16613.50');
    expect(parsed[0].netWeightKg).toBe('15868.50');
    expect(parsed[0].skuBreakdownText).toContain('745');

    // Container 2: (540 × 18.9 = 10,206.00) + (384 × 22.3 = 8,563.20) = 18,769.20 kg GW; 924 cartons
    expect(parsed[1].containerNumber).toBe('WHSU6822794');
    expect(parsed[1].packages).toBe('924');
    expect(parsed[1].grossWeightKg).toBe('18769.20');
    expect(parsed[1].netWeightKg).toBe('17845.20');
    expect(parsed[1].skuBreakdownText).toContain('GL07): 540');
    expect(parsed[1].skuBreakdownText).toContain('GL43): 384');

    // Also verify when user copies starting from Container No. (omitting Col A "Total") so the red Total row only has dashes "-"
    const pastedWithoutColA = [
      'Container No.\tSKU\tColors\tPacking Information\t\t\t\t\t\t\t',
      '\t\t\tCarton Size(cm)\t\t\tCBM/CTN (m³)\tWeight/CTN (kg)\t\tQty/CTN\tCTN QTY',
      '\t\t\tL\tW\tH\t\tN.W\tG.W\t\t',
      'WHSU5777319\tGL43\t"Rojo 180\nAzul 230"\t157.5\t23\t25\t0.09\t21.3\t22.3\t1\t745',
      'WHSU6822794\tGL07\t"Rojo 100\nAzul 190"\t154.0\t19.5\t20\t0.06\t17.9\t18.9\t1\t540',
      '\tGL43\t"Rojo 50\nAzul 101"\t157.5\t23\t25\t0.09\t21.3\t22.3\t1\t384',
      '\t\t\t-\t-\t-\t134.677\t33714\t35383\t-\t1669',
    ].join('\n');

    const parsedNoColA = parseExcelPasteContainers(pastedWithoutColA, {
      poItems: [
        { id: 'i1', sku: 'GL43', supplier_sku: '3×3 FOLDING TENT (HEXAGONAL)' },
        { id: 'i2', sku: 'GL07', supplier_sku: '3×3 FOLDING TENT (WHITE FRAME)' },
      ],
    });
    expect(parsedNoColA).toHaveLength(2);
    expect(parsedNoColA[0].packages).toBe('745');
    expect(parsedNoColA[0].grossWeightKg).toBe('16613.50');
    expect(parsedNoColA[1].packages).toBe('924');
    expect(parsedNoColA[1].grossWeightKg).toBe('18769.20');

    // Verify "3×3 FOLDING TENT (HEXAGONAL) (GL43): 745" does NOT split on "3×3" into phantom SKU "3"
    // and auto-fills all 3 consolidated PO rows (765 + 364 GL43, 540 GL07) accurately!
    const {
      extractSkuQtyMapFromContainers,
      augmentPoItemsWithContainerExtras,
    } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');
    const consolidatedTentItems = [
      { id: 'po1-gl43', sku: 'GL43', supplier_sku: '3×3 FOLDING TENT (HEXAGONAL)', quantity: 765, unit_price_usd: 29.92 },
      { id: 'po2-gl43', sku: 'GL43', supplier_sku: '3×3 FOLDING TENT (HEXAGONAL)', quantity: 383, unit_price_usd: 29.92 },
      { id: 'po2-gl07', sku: 'GL07', supplier_sku: '3×3 FOLDING TENT (WHITE FRAME)', quantity: 540, unit_price_usd: 26.41 },
    ];
    const augmented = augmentPoItemsWithContainerExtras({
      poItems: consolidatedTentItems,
      shipments: [{ containers: parsedNoColA }],
    });
    expect(augmented).toHaveLength(3); // ZERO phantom SKU "3"!

    const qtyRes = extractSkuQtyMapFromContainers(parsedNoColA, consolidatedTentItems);
    expect(qtyRes.qtyByItemId['po1-gl43']).toBe(765);
    expect(qtyRes.qtyByItemId['po2-gl43']).toBe(364); // 745 + 384 = 1,129 -> 765 fills PO1, 364 goes to PO2
    expect(qtyRes.qtyByItemId['po2-gl07']).toBe(540);

    // Verify buildBrokerEmailDraft reads containerNumber, sealNumber, skuBreakdownText, incotermPort & clearanceByScope.ALL.shippingLineCode
    const { buildBrokerEmailDraft } = await import('@/lib/comercio-exterior/dispatch-package.mjs');
    const brokerDraft = buildBrokerEmailDraft({
      po: { po_number: 'PO-20260903-14' },
      supplier: { name: 'Guangdong Freeman Outdoor Co., Ltd.' },
      ambiente: {
        blNumber: '025G868639',
        incotermPort: 'Shekou, China',
        etaDate: '2026-12-09',
        oceanFreightPureUsd: '12000',
        clearanceByScope: { ALL: { shippingLineCode: 'WHLC' } },
        containers: parsedNoColA,
      },
      allDispatches: [
        { dispatchCode: '-00', containers: [parsedNoColA[0]] },
        { dispatchCode: '-01', containers: [parsedNoColA[1]] },
      ],
      includeAllDispatches: true,
      dispatchDestinations: { '-00': 'QUERETARO', '-01': 'MORELIA' },
      poItems: consolidatedTentItems,
    });
    expect(brokerDraft.htmlBody).toContain('WHSU5777319');
    expect(brokerDraft.htmlBody).toContain('WHSU6822794');
    expect(brokerDraft.htmlBody).toContain('GL43): 745');
    expect(brokerDraft.htmlBody).toContain('GL07): 540');
    expect(brokerDraft.htmlBody).toContain('SHEKOU');
    expect(brokerDraft.htmlBody).toContain('WHL');

    // Verify Carta 3.1.8 reads camelCase supplier.taxId, includes ALL full freight/insurance when dispatchCode='ALL', and lists consolidated POs
    const { buildCustomsLetterModel } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');
    const letter318 = buildCustomsLetterModel({
      letterType: 'carta_318',
      po: { po_number: 'PO-20260903-14' },
      supplier: { name: 'Guangdong Freeman Outdoor Co., Ltd.', taxId: '91441900684402018R', address: 'Dongguan, China' },
      ambiente: {
        invoiceNumber: 'CI2026910F3-10O7',
        invoiceDate: '2026-09-26',
        oceanFreightPureUsd: '12000',
        insuranceUsd: '101',
        containers: [
          { id: 'c1', containerNumber: 'WHSU5777319', dispatchCode: '-00' },
          { id: 'c2', containerNumber: 'WHSU6822794', dispatchCode: '-01' },
        ],
      },
      poItems: [
        { sourcePoNumber: 'PO-20260903-14', quantity: 765, unit_price_usd: 29.92 },
        { sourcePoNumber: 'PO-20260903-25', quantity: 364, unit_price_usd: 29.92 },
      ],
      dispatchCode: 'ALL',
    });
    expect(letter318.supplier.taxId).toBe('91441900684402018R');
    expect(letter318.fleteUsd).toBe(12000);
    expect(letter318.seguroUsd).toBe(101);
    expect(letter318.poNumber).toBe('PO-20260903-14, PO-20260903-25');

    // Verify Carta de No Previo uses official pedimento tariff description, respects invoiced unit prices ($30.77 / $26.71 = $49,162.73),
    // auto-switches to Lázaro Cárdenas (510) + Patente 3772 when terminal is apm_lzc, and includes both POs & containers!
    const { getEffectiveItemsForShipment } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');
    const effInvoicedItems = getEffectiveItemsForShipment(
      [
        { id: 'r1', sku: 'GL43', name: 'Toldo Plegable 3x3 (Hexagonal)', sourcePoNumber: 'PO-20260903-14', quantity: 765, unit_price_usd: 29.92 },
        { id: 'r2', sku: 'GL43', name: 'Toldo Plegable 3x3 (Hexagonal)', sourcePoNumber: 'PO-20260903-25', quantity: 383, unit_price_usd: 29.92 },
        { id: 'r3', sku: 'GL07', name: 'Toldo Plegable 3x3 (Estructura Blanca)', sourcePoNumber: 'PO-20260903-25', quantity: 540, unit_price_usd: 26.41 },
      ],
      {
        shippedQtyByItemId: { r1: '745', r2: '384', r3: '540' },
        shippedQtyManualOverride: true,
        invoiceUnitPriceByItemId: { r1: '30.77', r2: '30.77', r3: '26.71' },
      }
    );
    const letterNoPrevio = buildCustomsLetterModel({
      letterType: 'no_previo',
      po: { po_number: 'PO-20260903-14' },
      supplier: { name: 'Guangdong Freeman Outdoor Co., Ltd.', taxId: '91441900684402018R' },
      ambiente: {
        invoiceNumber: 'CI2026910F3-10O7',
        finalInvoiceTotalUsd: '49162.73',
        blNumber: '025G868639',
        customsOfficeCode: '160', // legacy default -> must auto-upgrade to 510 because terminalId is apm_lzc!
        brokerPatent: '3904',
        clearanceByScope: { ALL: { terminalId: 'apm_lzc' } },
        containers: [
          { id: 'c1', containerNumber: 'WHSU5777319', dispatchCode: '-00' },
          { id: 'c2', containerNumber: 'WHSU6822794', dispatchCode: '-01' },
        ],
      },
      poItems: effInvoicedItems,
      dispatchCode: 'ALL',
    });
    expect(letterNoPrevio.customsOffice.code).toBe('510');
    expect(letterNoPrevio.broker.patent).toBe('3772');
    expect(letterNoPrevio.noPrevioRows).toHaveLength(3);
    expect(letterNoPrevio.noPrevioRows.every((r) => r.descripcion === 'TOLDOS DE FIBRAS SINTETICAS MARCA GREENLAND')).toBe(true);
    expect(letterNoPrevio.noPrevioRows.map((r) => r.valorUsd)).toEqual([22923.65, 11815.68, 14423.4]);
    expect(letterNoPrevio.noPrevioTotalUsd).toBe(49162.73);
    expect(letterNoPrevio.poNumber).toBe('PO-20260903-14, PO-20260903-25');
    expect(letterNoPrevio.containerList).toBe('WHSU5777319 y WHSU6822794');
  });
});

describe('MVE Phase 2 · VUCEM Official E2 SOAP XML, Cadena Original & 5-Year Digital Archive', () => {
  test('validates VUCEM E2 schema, builds deterministic ||cadenaOriginal|| + SOAP XML, and computes 5-year Art. 30 CFF archive manifest with SHA-256', async () => {
    const {
      validateMveForVucemXml,
      buildVucemCadenaOriginal,
      buildVucemMveSoapXml,
      computeMveArchiveCompliance,
      buildMveArchiveManifest,
    } = await import('@/lib/comercio-exterior/mve-vucem.mjs');

    const importerProfile = {
      rfc: 'GPR230911971',
      name: 'GREENLAND PRODUCTS, S.A. DE C.V.',
    };
    const broker = {
      rfc: 'RGR780101AA1',
      name: 'ROBERTO ROCHA GONZALEZ',
      agency: 'BSL Manzanillo',
      patent: '3904',
    };

    const ambiente = {
      operationNumber: 'Op51',
      invoiceNumber: 'CI2026910F3-10O7',
      invoiceDate: '2026-09-10',
      etdDate: '2026-09-15',
      blNumber: '025G868639',
      incoterm: 'FOB',
      vinculacion: 'NO',
      customsOfficeCode: '510',
      brokerPatent: '3772',
      finalInvoiceTotalUsd: '49162.73',
      oceanFreightPureUsd: '12000.00',
      oceanCarrierChargesUsd: '250.00',
      insuranceUsd: '101.00',
      mve: {
        coveNumber: 'COVE269X77M12',
        mnvaFolio: 'MNVA260912345',
        transmittedAt: '2026-12-09',
        pedimentoNumber: '26 51 3772 6012345',
        exchangeRate: '20.0000',
        valuationMethod: '1',
        noIndirectPaymentsConfirmed: true,
        paidEntries: [
          {
            id: 'p1',
            date: '2026-09-03',
            amount: '14748.82',
            currency: 'USD',
            exchangeRate: '20.0000',
            paymentForm: 'TE',
            swiftRef: 'SWIFT-30PCT',
          },
        ],
        payableEntries: [
          {
            id: 'pp1',
            expectedDate: '2026-10-05',
            amount: '34413.91',
            currency: 'USD',
            exchangeRate: '20.0000',
            paymentForm: 'TE',
            paymentMoment: '70% contra copia de BL',
          },
        ],
        compensations: [
          // Commercial discount (NOT an indirect payment per BSL048/2025 -> excluded from compensoPago XML)
          {
            id: 'comp-commercial',
            subtype: 'commercial_quality_discount',
            date: '2026-09-12',
            amount: '300.00',
            currency: 'USD',
            paymentForm: 'CO',
            reason: 'Descuento por cajas dañadas',
          },
        ],
        eDocuments: [
          { id: 'ed1', folio: '0170260088123', docType: 'SWIFT', description: 'Anticipo 30%' },
        ],
      },
    };

    // 1. Validation passes cleanly on complete payload
    const validRes = validateMveForVucemXml({ ambiente, importerProfile, broker });
    expect(validRes.isValidForXml).toBe(true);
    expect(validRes.errors).toEqual([]);

    // 2. Validation blocks missing RFC/COVE
    const badRes = validateMveForVucemXml({
      ambiente: { ...ambiente, mve: { ...ambiente.mve, coveNumber: '' } },
      importerProfile: { rfc: 'BAD' },
      broker,
    });
    expect(badRes.isValidForXml).toBe(false);
    expect(badRes.errors.length).toBeGreaterThanOrEqual(2);

    // 3. Deterministic cadenaOriginal & official SOAP 1.1 XML
    const { cadenaOriginal } = buildVucemCadenaOriginal({ ambiente, importerProfile, broker });
    expect(cadenaOriginal.startsWith('||GPR230911971|RGR780101AA1|TIPFIG.AA|0170260088123|COVE269X77M12|TIPINC.FOB|0|VALADU.VTM|')).toBe(true);
    expect(cadenaOriginal.endsWith('||')).toBe(true);
    expect(cadenaOriginal).toContain('INCRE.GS');
    expect(cadenaOriginal).toContain('INCRE.SG');
    expect(cadenaOriginal).not.toContain('Descuento por cajas dañadas');

    const soap = buildVucemMveSoapXml({
      po: { po_number: 'PO-20260903-14' },
      ambiente,
      importerProfile,
      broker,
    });
    expect(soap.xml).toContain('<soapenv:Envelope');
    expect(soap.xml).toContain('<ing:registroManifestacion>');
    expect(soap.xml).toContain('<ing:cove>COVE269X77M12</ing:cove>');
    expect(soap.xml).toContain('<ing:eDocument>0170260088123</ing:eDocument>');
    expect(soap.xml).toContain(`<ing:cadenaOriginal>${cadenaOriginal}</ing:cadenaOriginal>`);
    // Valor en Aduana MXN excludes destination carrier charges ($250 ISPS/protection) by default:
    // (49162.73 + 12000 + 101) * 20 = 61263.73 * 20 = 1225274.60
    expect(soap.xml).toContain('<ing:totalValorAduana>1225274.60</ing:totalValorAduana>');
    expect(soap.xml).not.toContain('INCRE.GC');
    expect(soap.xml).not.toContain('<ing:compensoPago>');

    // 4. 5-Year Archive Compliance (Art. 59 III LA · Art. 30 CFF) + SHA-256 Manifest
    const completeVaultDocs = [
      { id: 'd1', file_type: 'invoice', file_name: 'CI.pdf', storage_path: 'rec/ci.pdf' },
      { id: 'd2', file_type: 'bl', file_name: 'BL.pdf', storage_path: 'rec/bl.pdf' },
      { id: 'd3', file_type: 'packing_list', file_name: 'PL.pdf', storage_path: 'rec/pl.pdf' },
      { id: 'd4', file_type: 'swift_payment', file_name: 'SWIFT.pdf', storage_path: 'rec/swift.pdf' },
      { id: 'd5', file_type: 'debit_note', file_name: 'DN.pdf', storage_path: 'rec/dn.pdf' },
      { id: 'd6', file_type: 'pi_confirmation', file_name: 'PI.pdf', storage_path: 'rec/pi.pdf' },
      { id: 'd7', file_type: 'mve_acuse', file_name: 'MVE_Acuse.pdf', storage_path: 'rec/mve.pdf' },
      { id: 'd8', file_type: 'pedimento', file_name: 'Pedimento.pdf', storage_path: 'rec/ped.pdf' },
    ];
    const archive = computeMveArchiveCompliance({
      ambiente,
      shipmentDocs: completeVaultDocs,
      referenceToday: '2026-12-09',
    });
    expect(archive.status).toBe('archived_compliant');
    expect(archive.isArchiveComplete).toBe(true);
    expect(archive.retentionUntilDate).toBe('2031-12-09');
    expect(archive.daysRemaining).toBe(1826);

    const manifest = await buildMveArchiveManifest({
      po: { po_number: 'PO-20260903-14' },
      ambiente,
      supplier: { name: 'Guangdong Freeman Outdoor Co., Ltd.', taxId: '91441900684402018R' },
      importerProfile,
      broker,
      shipmentDocs: completeVaultDocs,
    });
    expect(manifest.schemaVersion).toBe('greenland-mve-archive-v2');
    expect(manifest.vucem.soapXmlSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.vucem.cadenaOriginalSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.retention5Years.retentionUntilDate).toBe('2031-12-09');
    expect(manifest.vaultDocumentsIndex).toHaveLength(8);
  });

  test('Per-Operation Pre-Reception Isolation: splits Op49 & Op50 on same PO into 2 independent receptions while keeping Op47 multi-dispatch tabs grouped in 1', async () => {
    const {
      groupShipmentsByOperation,
      matchReceptionToOperationGroup,
      buildDraftReceptionPatchForGroup,
      extractShipmentIdFromReceptionNotes,
      stripShipmentTagFromReceptionNotes,
    } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');

    // Case 1: PO-20260903-56 has 2 distinct operations (Op49 arrived, Op50 still in Manzanillo)
    const groups56 = groupShipmentsByOperation([
      {
        shipmentId: 'emb-1',
        operationNumber: 'Op49',
        blNumber: 'BL-OP49',
        containers: [
          { containerNumber: 'WHSU6958796', packages: 900 },
          { containerNumber: 'HPCU5348463', packages: 900 },
        ],
      },
      {
        shipmentId: 'emb-2',
        operationNumber: 'Op50',
        blNumber: 'BL-OP50',
        containers: [
          { containerNumber: 'WHSU6629759', packages: 850 },
          { containerNumber: 'WHSU8647659', packages: 850 },
        ],
      },
    ]);
    expect(groups56).toHaveLength(2);
    expect(groups56[0].operationNumber).toBe('Op49');
    expect(groups56[0].containerLabel).toBe('WHSU6958796 / HPCU5348463');
    expect(groups56[0].totalContainerPackages).toBe(1800);
    expect(groups56[1].operationNumber).toBe('Op50');
    expect(groups56[1].containerLabel).toBe('WHSU6629759 / WHSU8647659');
    expect(groups56[1].totalContainerPackages).toBe(1700);

    const patch50 = buildDraftReceptionPatchForGroup(groups56[1], 'Nota usuario');
    expect(patch50.operation_number).toBe('Op50');
    expect(patch50.container_label).toBe('WHSU6629759 / WHSU8647659');
    expect(extractShipmentIdFromReceptionNotes(patch50.notes)).toBe('emb-2');
    expect(stripShipmentTagFromReceptionNotes(patch50.notes)).toBe('Nota usuario');

    const matched50 = matchReceptionToOperationGroup({ notes: patch50.notes }, groups56);
    expect(matched50.operationNumber).toBe('Op50');

    // Case 2: Op47 split into 2 dispatch tabs (-00 and -01) under the SAME Op47 -> stays 1 reception!
    const groups47 = groupShipmentsByOperation([
      {
        shipmentId: 'emb-1',
        operationNumber: 'Op47',
        blNumber: 'ONEYNB6BI3968900',
        containers: [{ containerNumber: 'ONEU4822727', packages: 500 }],
      },
      {
        shipmentId: 'emb-2',
        operationNumber: 'Op47',
        blNumber: 'ONEYNB6BI3968900',
        containers: [{ containerNumber: 'TCNU6894371', packages: 500 }],
      },
    ]);
    expect(groups47).toHaveLength(1);
    expect(groups47[0].operationNumber).toBe('Op47');
    expect(groups47[0].containerLabel).toBe('ONEU4822727 / TCNU6894371');
    expect(groups47[0].shipmentIds).toEqual(['emb-1', 'emb-2']);
  });

  test('Calibrated 2026 Terminal Tariffs (TIMSA, APM LZC, Hutchison LCT) + Realistic Broker Advance Budget with Empty Container Return', async () => {
    const {
      DEFAULT_TERMINAL_TARIFFS,
      buildRealisticBrokerExpenseLines,
    } = await import('@/lib/comercio-exterior/customs-clearance.mjs');

    const byId = Object.fromEntries(DEFAULT_TERMINAL_TARIFFS.map((t) => [t.id, t]));
    // Contecon & SSA remain untouched per official 2026 SEMAR schedules
    expect(byId.contecon_mzo.storageAdminControlFee).toBe(5367.11);
    expect(byId.ssa_mzo.storageAdminControlFee).toBe(4869.92);
    // TIMSA, APM LZC, and Hutchison LCT charge $0 Admin & Control
    expect(byId.timsa_mzo.storageAdminControlFee).toBe(0);
    expect(byId.timsa_mzo.baseHandlingPerContainer).toBe(9176.58);
    expect(byId.apm_lzc.storageAdminControlFee).toBe(0);
    expect(byId.apm_lzc.baseHandlingPerContainer).toBe(7877.79);
    expect(byId.lct_lzc.storageAdminControlFee).toBe(0);
    expect(byId.lct_lzc.baseHandlingPerContainer).toBe(9563.79);

    // Full 2 ctrs on TIMSA (SIN IVA): Terminal (18,353.16) + Vacíos MZO (10,600) + BSL real 2026 Full (10,000 + 3,000 + 500 + 500 + 300 + 50 = 14,350) = 43,303.16
    const timsaLines = buildRealisticBrokerExpenseLines({
      terminalId: 'timsa_mzo',
      containerCount: 2,
      includeVat: false,
    });
    const timsaSum = Math.round(timsaLines.reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;
    expect(timsaLines.some((r) => r.id === 'entrega_vacio' && Number(r.amount) === 10600)).toBe(true);
    expect(timsaLines.some((r) => r.id === 'serv_comp' && Number(r.amount) === 3000)).toBe(true);
    expect(timsaLines.some((r) => r.id === 'val_ped' && r.name === 'VALIDACION Y PEDIMENTO')).toBe(true);
    expect(timsaSum).toBe(43303.16);

    // 1-container Sencillo on APM LZC (SIN IVA): Terminal (7,877.79) + Vacío (2,149) + BSL Sencillo (5,000 + 1,500 + 500 + 500 + 300 + 50 = 7,850) = 17,876.79
    const apmSingle = buildRealisticBrokerExpenseLines({
      terminalId: 'apm_lzc',
      containerCount: 1,
      includeVat: false,
    });
    expect(apmSingle.some((r) => r.id === 'honorarios' && Number(r.amount) === 5000)).toBe(true);
    expect(apmSingle.some((r) => r.id === 'serv_comp' && Number(r.amount) === 1500)).toBe(true);

    // Full 2 ctrs on APM LZC (con 16% IVA for exact cash wire to BSL):
    const apmLinesVat = buildRealisticBrokerExpenseLines({
      terminalId: 'apm_lzc',
      containerCount: 2,
      includeVat: true,
    });
    expect(apmLinesVat.some((r) => r.id === 'entrega_vacio' && Number(r.amount) === 4985.68)).toBe(true);
  });

  test('Letterhead pixel safe-zone detection & 2-pass adaptive auto-fit keep all 3 official letters strictly inside header/footer bounds', async () => {
    const {
      computeSafeZonesFromRowInkRatios,
      chooseOptimalLetterScale,
      buildOfficialCustomsLetterPdf,
      DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES,
    } = await import('@/lib/comercio-exterior/export-letters-pdf.mjs');

    // 1. Simulated Greenland stationery (300 rows: top logo rows 0..44 = 15%, bottom diamonds + footer rows 228..299 = 76%..100%)
    const greenlandInk = new Array(300).fill(0);
    for (let y = 8; y <= 44; y++) greenlandInk[y] = 0.12;
    for (let y = 228; y <= 295; y++) greenlandInk[y] = 0.18;

    const zones = computeSafeZonesFromRowInkRatios(greenlandInk);
    expect(zones.detected).toBe(true);
    // Top safe line clears row 44 (15%) + 1.8% buffer -> ~16.8%
    expect(zones.topRatio).toBeGreaterThanOrEqual(0.165);
    expect(zones.topRatio).toBeLessThanOrEqual(0.18);
    // Bottom safe line stays strictly ABOVE row 228 (76%) - 2% buffer -> ~74%
    expect(zones.bottomRatio).toBeLessThanOrEqual(0.745);
    expect(zones.bottomRatio).toBeGreaterThanOrEqual(0.72);
    expect(zones.bottomRatio - zones.topRatio).toBeGreaterThanOrEqual(0.5);

    // Empty / invalid input falls back safely without crashing
    expect(computeSafeZonesFromRowInkRatios([]).bottomRatio).toBe(
      DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES.bottomRatio
    );

    // 2. 2-pass auto-fit scale selector:
    // Case A: Short letter fits comfortably at scale 1.0
    const shortChoice = chooseOptimalLetterScale((s) => ({
      pageCount: 1,
      fits: 125 * s <= 170,
      finalY: 46 + 125 * s,
    }));
    expect(shortChoice.scale).toBe(1.0);
    expect(shortChoice.singlePage).toBe(true);

    // Case B: Medium-long letter (195mm at scale 1.0 vs 170mm safe zone -> fits around 0.86)
    const medChoice = chooseOptimalLetterScale((s) => ({
      pageCount: 1,
      fits: 195 * s <= 170,
      finalY: 46 + 195 * s,
    }));
    expect(medChoice.singlePage).toBe(true);
    expect(medChoice.scale).toBeCloseTo(0.86, 2);

    // Case C: Very long letter (280mm even at 0.74 = 207mm > 170mm -> clean multi-page at readable 0.92)
    const hugeChoice = chooseOptimalLetterScale((s) => ({
      pageCount: 280 * s <= 170 ? 1 : 2,
      fits: 280 * s <= 170,
      finalY: 46 + 100 * s,
    }));
    expect(hugeChoice.singlePage).toBe(false);
    expect(hugeChoice.scale).toBe(0.92);
    expect(hugeChoice.pageCount).toBe(2);

    // 3. End-to-end PDF generation across all 3 official letters (short, medium, and 24-row multi-page Carta de No Previo)
    if (typeof globalThis.TextEncoder === 'undefined') {
      const { TextEncoder, TextDecoder } = require('util');
      globalThis.TextEncoder = TextEncoder;
      globalThis.TextDecoder = TextDecoder;
    }

    const baseParams = {
      po: { po_number: 'PO-20260921-89' },
      supplier: {
        company_name: 'HUZHOU SHINAIER FURNISHING CO., LTD.',
        address: 'NO.11 LINGANG RD, DAIXI TOWN, WUXING DISTRICT, HUZHOU CITY, ZHEJIANG, CHINA',
        tax_id: '91330502MA28C9083E',
      },
      ambiente: {
        invoiceNumber: 'SN-26J152-2',
        invoiceDate: '2026-11-14',
        blNumber: 'OOLU2175364900',
        oceanFreightPureUsd: '5300',
        insuranceUsd: '55',
        finalInvoiceTotalUsd: '17409.80',
        containers: [{ containerNumber: 'OOLU9433462', dispatchCode: '-00' }],
        noPrevioGeneralDescription: 'MESA PLEGABLE MARCA GREENLAND',
      },
      poItems: [
        { id: '1', sku: 'GL01', name: 'Mesa Plegable 1.80', quantity: 1000, unit_price_usd: 17.4098 },
      ],
    };

    for (const letterType of ['carta_318', 'aclaratoria', 'no_previo']) {
      const pdfRes = await buildOfficialCustomsLetterPdf({ ...baseParams, letterType });
      expect(pdfRes.bytes).toBeInstanceOf(Uint8Array);
      expect(pdfRes.bytes.length).toBeGreaterThan(500);
      expect(pdfRes.fileName).toMatch(/\.pdf$/);
    }

    // Also verify a genuinely long multi-invoice Carta de No Previo generates valid PDF without error
    const multiInvoiceRes = await buildOfficialCustomsLetterPdf({
      ...baseParams,
      letterType: 'no_previo',
      ambiente: {
        ...baseParams.ambiente,
        invoiceNumber: Array.from({ length: 18 }, (_, i) => `SN-26J152-${i + 1}`).join(', '),
      },
    });
    expect(multiInvoiceRes.bytes).toBeInstanceOf(Uint8Array);
    expect(multiInvoiceRes.bytes.length).toBeGreaterThan(800);
  });

  test('Glosa decision gate: never approves with 0 checks or missing mandatory fiscal/partida fields', async () => {
    const { evaluateGlosaDecision } = await import('@/lib/comercio-exterior/glosa.mjs');

    // 0 matched checks -> incomplete, NEVER approves or authorizes payment
    const emptyGlosa = evaluateGlosaDecision({
      scenario: { pedimentoNumber: '26 16 3904 6013129' },
      glosaValueChecks: [
        { key: 'declaredTdcPedimento', label: 'TDC', hasDeclared: false, isMismatch: false },
        { key: 'declaredValorAduanaMxn', label: 'Valor Aduana', hasDeclared: false, isMismatch: false },
        { key: 'declaredTotalLiquidationMxn', label: 'Liquidación', hasDeclared: false, isMismatch: false },
      ],
      partidaComparisons: [
        { seq: 1, line: { sku: 'GL01', qty: 100, fraction: '94037003', igiRatePct: 25 }, isMatch: false, isMismatch: false },
      ],
      allChecksStats: { totalMatched: 0, totalMismatched: 0 },
    });
    expect(emptyGlosa.status).toBe('incomplete');
    expect(emptyGlosa.canApprove).toBe(false);
    expect(emptyGlosa.instructionsText).not.toMatch(/GLOSA APROBADA|Proceder a pago/i);
    expect(emptyGlosa.instructionsText).toMatch(/NO AUTORIZAR PAGO/i);
    expect(emptyGlosa.missingRequired.length).toBeGreaterThanOrEqual(4);

    // Partial verification (missing Liquidación & Partidas) -> still incomplete!
    const partialGlosa = evaluateGlosaDecision({
      scenario: { pedimentoNumber: '26 16 3904 6013129' },
      glosaValueChecks: [
        { key: 'declaredTdcPedimento', label: 'TDC', hasDeclared: true, isMismatch: false },
        { key: 'declaredValorAduanaMxn', label: 'Valor Aduana', hasDeclared: true, isMismatch: false },
        { key: 'declaredTotalLiquidationMxn', label: 'Liquidación', hasDeclared: false, isMismatch: false },
      ],
      partidaComparisons: [
        { seq: 1, line: { sku: 'GL01', qty: 100, fraction: '94037003', igiRatePct: 25 }, isMatch: false, isMismatch: false },
      ],
      allChecksStats: { totalMatched: 2, totalMismatched: 0 },
    });
    expect(partialGlosa.status).toBe('incomplete');
    expect(partialGlosa.canApprove).toBe(false);
    expect(partialGlosa.instructionsText).not.toMatch(/GLOSA APROBADA/i);

    // Full verification with all mandatory fields & partidas matching -> approved!
    const fullGlosa = evaluateGlosaDecision({
      scenario: { pedimentoNumber: '26 16 3904 6013129', tdcPedimento: '18.25' },
      glosaValueChecks: [
        { key: 'declaredTdcPedimento', label: 'TDC', hasDeclared: true, isMismatch: false },
        { key: 'declaredValorAduanaMxn', label: 'Valor Aduana', hasDeclared: true, isMismatch: false },
        { key: 'declaredTotalLiquidationMxn', label: 'Liquidación', hasDeclared: true, isMismatch: false },
      ],
      partidaComparisons: [
        { seq: 1, line: { sku: 'GL01', name: 'Mesa', qty: 100, fraction: '94037003', igiRatePct: 25 }, decPartida: { nom: 'NOM-050' }, isMatch: true, isMismatch: false },
      ],
      allChecksStats: { totalMatched: 6, totalMismatched: 0 },
      expectedLiquidation: 120000,
    });
    expect(fullGlosa.status).toBe('approved');
    expect(fullGlosa.canApprove).toBe(true);
    expect(fullGlosa.instructionsText).toMatch(/GLOSA APROBADA SIN DISCREPANCIAS/i);
    expect(fullGlosa.instructionsText).toMatch(/Proceder a pago y despacho/i);
  });

  test('CAS optimistic concurrency: simultaneous saves on Emb. 1 & Emb. 2 retry and preserve both edits', async () => {
    const {
      savePurchaseOrderShipmentsWithCas,
      nextMonotonicIsoTimestamp,
    } = await import('@/lib/comercio-exterior/shipment-persistence.mjs');
    const {
      extractShipmentsFromPO,
      embedShipmentsInNotes,
    } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');

    const initialShipments = [
      { shipmentId: 'emb-1', shipmentIndex: 1, invoiceNumber: 'INV-1', blNumber: 'BL-OLD-1' },
      { shipmentId: 'emb-2', shipmentIndex: 2, invoiceNumber: 'INV-2', blNumber: 'BL-OLD-2' },
    ];
    let dbState = {
      id: 'po-cas-1',
      notes: embedShipmentsInNotes('Nota base', initialShipments),
      updated_at: '2026-12-10T10:00:00.000Z',
    };
    let simulateRaceOnce = true;

    const mockSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { ...dbState }, error: null }),
          }),
        }),
        update: (payload) => ({
          eq: (_col1, _val1) => ({
            eq: (_col2, expectedUpdatedAt) => ({
              select: () => ({
                maybeSingle: async () => {
                  if (simulateRaceOnce) {
                    simulateRaceOnce = false;
                    const tabAShipments = extractShipmentsFromPO({ id: 'po-cas-1', notes: dbState.notes }).map((s) =>
                      s.shipmentId === 'emb-1' ? { ...s, blNumber: 'BL-TAB-A-WIN' } : s
                    );
                    dbState = {
                      ...dbState,
                      notes: embedShipmentsInNotes(dbState.notes, tabAShipments),
                      updated_at: nextMonotonicIsoTimestamp(dbState.updated_at),
                    };
                  }
                  if (expectedUpdatedAt !== dbState.updated_at) {
                    return { data: null, error: null };
                  }
                  dbState = { ...dbState, notes: payload.notes, updated_at: payload.updated_at };
                  return { data: { id: dbState.id, updated_at: dbState.updated_at }, error: null };
                },
              }),
            }),
          }),
        }),
      }),
    };

    const tabBResult = await savePurchaseOrderShipmentsWithCas({
      supabase: mockSupabase,
      poId: 'po-cas-1',
      mergeShipments: (liveNotes) => {
        const list = extractShipmentsFromPO({ id: 'po-cas-1', notes: liveNotes });
        return list.map((s) => (s.shipmentId === 'emb-2' ? { ...s, blNumber: 'BL-TAB-B-WIN' } : s));
      },
    });
    expect(tabBResult.attempts).toBe(2);
    const finalShipments = extractShipmentsFromPO({ id: 'po-cas-1', notes: dbState.notes });
    expect(finalShipments.find((s) => s.shipmentId === 'emb-1')?.blNumber).toBe('BL-TAB-A-WIN');
    expect(finalShipments.find((s) => s.shipmentId === 'emb-2')?.blNumber).toBe('BL-TAB-B-WIN');
  });

  test('Foreign Trade document parsing API guards: enforces roles, supplier docTypes and 15 MB upload ceiling', async () => {
    const {
      authorizeForeignTradeProfile,
      validateForeignTradeUpload,
      MAX_FOREIGN_TRADE_UPLOAD_BYTES,
    } = await import('@/lib/comercio-exterior/api-auth.mjs');

    expect(authorizeForeignTradeProfile(null).ok).toBe(false);
    expect(authorizeForeignTradeProfile({ role: 'distributor', is_active: true }, { allowSupplier: true }).status).toBe(403);
    expect(authorizeForeignTradeProfile({ role: 'supplier', is_active: true }, { allowSupplier: false }).status).toBe(403);
    expect(authorizeForeignTradeProfile({ role: 'supplier', is_active: true }, { allowSupplier: true })).toEqual({ ok: true, actorRole: 'supplier' });
    expect(authorizeForeignTradeProfile({ role: 'admin', sub_role: 'super_admin', is_active: true }, { allowSupplier: false })).toEqual({ ok: true, actorRole: 'admin' });

    const fakeFile = (name, size) => ({ name, size, arrayBuffer: async () => new ArrayBuffer(0) });
    expect(
      validateForeignTradeUpload({
        file: fakeFile('huge.pdf', MAX_FOREIGN_TRADE_UPLOAD_BYTES + 1),
        allowedExtensions: ['.pdf'],
      }).status
    ).toBe(413);
    expect(
      validateForeignTradeUpload({
        file: fakeFile('evil.exe', 1024),
        allowedExtensions: ['.pdf'],
      }).status
    ).toBe(415);
    expect(
      validateForeignTradeUpload({
        file: fakeFile('mbl.pdf', 1024),
        docType: 'bl',
        actorRole: 'supplier',
      }).status
    ).toBe(403);
    expect(
      validateForeignTradeUpload({
        file: fakeFile('invoice.pdf', 1024),
        docType: 'invoice',
        actorRole: 'supplier',
      }).ok
    ).toBe(true);
  });

  test('Supplier shipment endpoint guard: same supplier account can save an invoice (200) and is rejected (403) trying to modify payment/pedimento status', async () => {
    const {
      executeSupplierShipmentMutation,
    } = await import('@/lib/comercio-exterior/supplier-shipment-guard.mjs');
    const {
      extractShipmentsFromPO,
      embedShipmentsInNotes,
    } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');

    const poStore = new Map();
    const seededShipments = [
      {
        shipmentId: 'emb-1',
        shipmentIndex: 1,
        shipmentLabel: 'Emb. 1',
        operationNumber: 'Op51',
        customsBrokerRef: 'MZ26-9883-00',
        blNumber: 'ONEYNBG999999',
        oceanFreightPureUsd: '5300',
        invoiceNumber: '',
        clearanceByScope: {
          ALL: {
            pedimentoPaid: false,
            fundsSent: false,
            revalidated: true,
          },
        },
        containers: [
          { id: 'c1', containerNumber: 'ONEU4822727', dispatchCode: '-00', packages: 500 },
        ],
      },
    ];
    poStore.set('po-sup-1', {
      id: 'po-sup-1',
      supplier_id: 'sup-1',
      po_number: 'PO-20260921-89',
      notes: embedShipmentsInNotes('Nota interna de compras', seededShipments),
      updated_at: '2026-12-10T12:00:00.000Z',
    });
    poStore.set('po-other-2', {
      id: 'po-other-2',
      supplier_id: 'sup-2',
      po_number: 'PO-20260921-99',
      notes: '',
      updated_at: '2026-12-10T12:00:00.000Z',
    });

    const mockAdminSupabase = {
      from: (table) => {
        if (table !== 'purchase_orders') throw new Error('Unexpected table: ' + table);
        return {
          select: () => ({
            eq: (_col, id) => ({
              maybeSingle: async () => ({
                data: poStore.has(id) ? { ...poStore.get(id) } : null,
                error: null,
              }),
            }),
            in: (_col, ids) =>
              Promise.resolve({
                data: ids.filter((id) => poStore.has(id)).map((id) => ({ ...poStore.get(id) })),
                error: null,
              }),
          }),
          update: (payload) => ({
            eq: (_col1, id) => ({
              eq: (_col2, expectedUpdatedAt) => ({
                select: () => ({
                  maybeSingle: async () => {
                    const row = poStore.get(id);
                    if (!row || row.updated_at !== expectedUpdatedAt) {
                      return { data: null, error: null };
                    }
                    const next = { ...row, notes: payload.notes, updated_at: payload.updated_at };
                    poStore.set(id, next);
                    return { data: { id: next.id, updated_at: next.updated_at }, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      },
    };

    const supplierActor = { role: 'supplier', userId: 'user-sup-1', supplierId: 'sup-1' };

    // A) ALLOWED: Same supplier saves Commercial Invoice, PO confirmation & container details -> 200 OK
    const saveInvoiceRes = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: {
        action: 'upsert',
        poId: 'po-sup-1',
        shipment: {
          shipmentId: 'emb-1',
          stage: 'docs_uploaded',
          supplierAccepted: true,
          invoiceNumber: 'CI-2026-888',
          invoiceDate: '2026-12-10',
          finalInvoiceTotalUsd: '25400.00',
          containers: [
            { id: 'c1', containerNumber: 'ONEU4822727', sealNumber: 'SL-99', packages: 500 },
          ],
        },
      },
    });
    expect(saveInvoiceRes.ok).toBe(true);
    expect(saveInvoiceRes.status).toBe(200);

    // Verify invoice saved AND all admin/payment fields & plain PO notes remained untouched!
    const persistedAfterSave = poStore.get('po-sup-1');
    expect(persistedAfterSave.notes).toContain('Nota interna de compras');
    const savedSh = extractShipmentsFromPO(persistedAfterSave)[0];
    expect(savedSh.invoiceNumber).toBe('CI-2026-888');
    expect(savedSh.supplierAccepted).toBe(true);
    expect(savedSh.operationNumber).toBe('Op51');
    expect(savedSh.blNumber).toBe('ONEYNBG999999');
    expect(savedSh.clearanceByScope.ALL.pedimentoPaid).toBe(false);
    expect(savedSh.containers[0].dispatchCode).toBe('-00'); // Admin dispatchCode preserved!

    // B) REJECTED (403): Exact same supplier tries to change payment status (clearanceByScope.pedimentoPaid = true)
    const tamperPaymentRes = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: {
        action: 'upsert',
        poId: 'po-sup-1',
        shipment: {
          shipmentId: 'emb-1',
          invoiceNumber: 'CI-2026-888',
          clearanceByScope: { ALL: { pedimentoPaid: true, fundsSent: true } },
        },
      },
    });
    expect(tamperPaymentRes.ok).toBe(false);
    expect(tamperPaymentRes.status).toBe(403);
    expect(tamperPaymentRes.code).toBe('FORBIDDEN_ADMIN_FIELDS');
    expect(tamperPaymentRes.forbiddenFields).toContain('clearanceByScope');

    // Confirm DB payment status was NOT changed
    const afterTamperSh = extractShipmentsFromPO(poStore.get('po-sup-1'))[0];
    expect(afterTamperSh.clearanceByScope.ALL.pedimentoPaid).toBe(false);
    expect(afterTamperSh.clearanceByScope.ALL.fundsSent).toBe(false);

    // C) REJECTED (403): Same supplier tries to inject raw notes, admin stage, dispatchCode, or edit another supplier's PO
    const tamperRawNotes = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: { action: 'upsert', poId: 'po-sup-1', notes: 'hacked', shipment: { shipmentId: 'emb-1' } },
    });
    expect(tamperRawNotes.status).toBe(403);

    const tamperStage = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: { action: 'upsert', poId: 'po-sup-1', shipment: { shipmentId: 'emb-1', stage: 'dispatched' } },
    });
    expect(tamperStage.status).toBe(403);

    const tamperForeignPo = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: { action: 'upsert', poId: 'po-other-2', shipment: { shipmentId: 'emb-1', invoiceNumber: 'X' } },
    });
    expect(tamperForeignPo.status).toBe(403);
    expect(tamperForeignPo.code).toBe('PO_OWNERSHIP_MISMATCH');

    // D) REJECTED (403): Same supplier tries to delete a shipment tab that already has admin data (Op51)
    const poWithTwoTabs = poStore.get('po-sup-1');
    const twoTabs = [
      ...extractShipmentsFromPO(poWithTwoTabs),
      { shipmentId: 'emb-2', shipmentIndex: 2, invoiceNumber: 'DRAFT-2' },
    ];
    poStore.set('po-sup-1', {
      ...poWithTwoTabs,
      notes: embedShipmentsInNotes(poWithTwoTabs.notes, twoTabs),
    });
    const deleteAdminTabRes = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: { action: 'delete_tab', poId: 'po-sup-1', shipmentId: 'emb-1' },
    });
    expect(deleteAdminTabRes.ok).toBe(false);
    expect(deleteAdminTabRes.status).toBe(403);
    expect(deleteAdminTabRes.code).toBe('SHIPMENT_LOCKED_BY_ADMIN');
  });

  test('Assigned container lock: with 2 containers assigned to dispatches (-00, -01), supplier can save invoice (200) but omitting or renaming an assigned container is rejected (403)', async () => {
    const {
      executeSupplierShipmentMutation,
    } = await import('@/lib/comercio-exterior/supplier-shipment-guard.mjs');
    const {
      extractShipmentsFromPO,
      embedShipmentsInNotes,
    } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');

    let poRow = {
      id: 'po-assigned-1',
      supplier_id: 'sup-1',
      po_number: 'PO-20261001-12',
      notes: embedShipmentsInNotes('OC con 2 despachos asignados', [
        {
          shipmentId: 'emb-1',
          shipmentIndex: 1,
          shipmentLabel: 'Emb. 1',
          operationNumber: 'Op52',
          invoiceNumber: '',
          containers: [
            { id: 'c1', containerNumber: 'ONEU4822727', dispatchCode: '-00', packages: 600, sealNumber: 'S1' },
            { id: 'c2', containerNumber: 'TCNU6894371', dispatchCode: '-01', packages: 550, sealNumber: 'S2' },
          ],
        },
      ]),
      updated_at: '2026-12-10T14:00:00.000Z',
    };

    const mockAdminSupabase = {
      from: () => ({
        select: () => ({
          eq: (_col, id) => ({
            maybeSingle: async () => ({
              data: id === poRow.id ? { ...poRow } : null,
              error: null,
            }),
          }),
        }),
        update: (payload) => ({
          eq: (_col1, id) => ({
            eq: (_col2, expectedUpdatedAt) => ({
              select: () => ({
                maybeSingle: async () => {
                  if (id !== poRow.id || poRow.updated_at !== expectedUpdatedAt) {
                    return { data: null, error: null };
                  }
                  poRow = { ...poRow, notes: payload.notes, updated_at: payload.updated_at };
                  return { data: { id: poRow.id, updated_at: poRow.updated_at }, error: null };
                },
              }),
            }),
          }),
        }),
      }),
    };

    const supplierActor = { role: 'supplier', userId: 'u-sup-1', supplierId: 'sup-1' };

    // 1. ALLOWED (200): Supplier saves Commercial Invoice while both assigned containers stay untouched
    const invoiceSave = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: {
        action: 'upsert',
        poId: 'po-assigned-1',
        shipment: {
          shipmentId: 'emb-1',
          stage: 'docs_uploaded',
          invoiceNumber: 'CI-2026-901',
          invoiceDate: '2026-12-10',
          finalInvoiceTotalUsd: '41250.00',
        },
      },
    });
    expect(invoiceSave.ok).toBe(true);
    expect(invoiceSave.status).toBe(200);
    const shAfterInv = extractShipmentsFromPO(poRow)[0];
    expect(shAfterInv.invoiceNumber).toBe('CI-2026-901');
    expect(shAfterInv.containers.map((c) => `${c.containerNumber}:${c.dispatchCode}`)).toEqual([
      'ONEU4822727:-00',
      'TCNU6894371:-01',
    ]);

    // 2. REJECTED (403): Packing list update OMITS assigned container TCNU6894371
    const omitRes = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: {
        action: 'upsert',
        poId: 'po-assigned-1',
        shipment: {
          shipmentId: 'emb-1',
          containers: [
            { id: 'c1', containerNumber: 'ONEU4822727', packages: 600, sealNumber: 'S1' },
          ],
        },
      },
    });
    expect(omitRes.ok).toBe(false);
    expect(omitRes.status).toBe(403);
    expect(omitRes.code).toBe('ASSIGNED_CONTAINER_LOCKED');
    expect(omitRes.lockedContainers).toEqual(['TCNU6894371']);
    expect(extractShipmentsFromPO(poRow)[0].containers.map((c) => `${c.containerNumber}:${c.dispatchCode}`)).toEqual([
      'ONEU4822727:-00',
      'TCNU6894371:-01',
    ]);

    // 3. REJECTED (403): Packing list update RENAMES assigned container TCNU6894371 -> TCNU9999999
    const renameRes = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: {
        action: 'upsert',
        poId: 'po-assigned-1',
        shipment: {
          shipmentId: 'emb-1',
          containers: [
            { id: 'c1', containerNumber: 'ONEU4822727', packages: 600, sealNumber: 'S1' },
            { id: 'c2', containerNumber: 'TCNU9999999', packages: 550, sealNumber: 'S2' },
          ],
        },
      },
    });
    expect(renameRes.ok).toBe(false);
    expect(renameRes.status).toBe(403);
    expect(renameRes.code).toBe('ASSIGNED_CONTAINER_LOCKED');
    expect(renameRes.lockedContainers).toEqual(['TCNU6894371']);
    expect(extractShipmentsFromPO(poRow)[0].containers.map((c) => `${c.containerNumber}:${c.dispatchCode}`)).toEqual([
      'ONEU4822727:-00',
      'TCNU6894371:-01',
    ]);

    // 4. ALLOWED (200): Packing list keeps BOTH assigned container numbers and updates sealNumber
    const validPackingUpdate = await executeSupplierShipmentMutation({
      actor: supplierActor,
      adminSupabase: mockAdminSupabase,
      rawBody: {
        action: 'upsert',
        poId: 'po-assigned-1',
        shipment: {
          shipmentId: 'emb-1',
          containers: [
            { id: 'c1', containerNumber: 'ONEU4822727', packages: 600, sealNumber: 'S1-NEW' },
            { id: 'c2', containerNumber: 'TCNU6894371', packages: 550, sealNumber: 'S2-NEW' },
          ],
        },
      },
    });
    expect(validPackingUpdate.ok).toBe(true);
    expect(validPackingUpdate.status).toBe(200);
    const shAfterSeal = extractShipmentsFromPO(poRow)[0];
    expect(shAfterSeal.containers.map((c) => `${c.containerNumber}:${c.dispatchCode}:${c.sealNumber}`)).toEqual([
      'ONEU4822727:-00:S1-NEW',
      'TCNU6894371:-01:S2-NEW',
    ]);
  });

  test('Supplier/Manufacturer route isolation: blocks /dashboard/productos and all admin/other routes while allowing /dashboard/mis-ordenes', async () => {
    const { isAllowedDashboardPathForSupplier } = await import('@/lib/comercio-exterior/api-auth.mjs');

    // International Manufacturer: ONLY /dashboard/mis-ordenes & /dashboard/mis-contratos (and subpaths)
    expect(isAllowedDashboardPathForSupplier('/dashboard/mis-ordenes', { isManufacturer: true })).toBe(true);
    expect(isAllowedDashboardPathForSupplier('/dashboard/mis-ordenes/123', { isManufacturer: true })).toBe(true);
    expect(isAllowedDashboardPathForSupplier('/dashboard/mis-contratos', { isManufacturer: true })).toBe(true);
    expect(isAllowedDashboardPathForSupplier('/dashboard/productos', { isManufacturer: true })).toBe(false);
    expect(isAllowedDashboardPathForSupplier('/dashboard/precios', { isManufacturer: true })).toBe(false);
    expect(isAllowedDashboardPathForSupplier('/dashboard/inventarios', { isManufacturer: true })).toBe(false);
    expect(isAllowedDashboardPathForSupplier('/dashboard/comercio-exterior', { isManufacturer: true })).toBe(false);
    expect(isAllowedDashboardPathForSupplier('/dashboard/recepciones', { isManufacturer: true })).toBe(false);
    expect(isAllowedDashboardPathForSupplier('/dashboard/usuarios', { isManufacturer: true })).toBe(false);
    expect(isAllowedDashboardPathForSupplier('/dashboard', { isManufacturer: true })).toBe(false);

    // Mexican Service Supplier: ONLY /dashboard, /dashboard/mis-ordenes, /dashboard/mis-contratos
    expect(isAllowedDashboardPathForSupplier('/dashboard', { isManufacturer: false })).toBe(true);
    expect(isAllowedDashboardPathForSupplier('/dashboard/mis-ordenes', { isManufacturer: false })).toBe(true);
    expect(isAllowedDashboardPathForSupplier('/dashboard/mis-contratos', { isManufacturer: false })).toBe(true);
    expect(isAllowedDashboardPathForSupplier('/dashboard/productos', { isManufacturer: false })).toBe(false);
    expect(isAllowedDashboardPathForSupplier('/dashboard/comercio-exterior', { isManufacturer: false })).toBe(false);
  });

  test('PO documentation status classifier: pending (white), partial/in-progress (amber), complete (green) & consolidated (indigo)', async () => {
    const { classifyPoDocumentationStatus } = await import('@/lib/comercio-exterior/operation-ambiente.mjs');

    // 1. Blank PO (even if historical sent/received with default stage 'closed' or 'in_production') -> stays pending (white)
    expect(
      classifyPoDocumentationStatus({
        shipments: [{ shipmentId: 'emb-1', invoiceNumber: '', containers: [], stage: 'closed' }],
      })
    ).toMatchObject({ status: 'pending', bucket: 'pending' });
    expect(
      classifyPoDocumentationStatus({
        shipments: [{ shipmentId: 'emb-1', invoiceNumber: '', containers: [], stage: 'in_production' }],
      })
    ).toMatchObject({ status: 'pending', bucket: 'pending' });

    // 2. Partial progress (invoice filled, 0 containers) -> partial (amber)
    expect(
      classifyPoDocumentationStatus({
        shipments: [{ shipmentId: 'emb-1', invoiceNumber: 'CI-100', containers: [] }],
      })
    ).toMatchObject({ status: 'partial', bucket: 'pending' });

    // 3. Partial shipment with remaining unshipped units -> stays partial (amber)
    const partialUnitsRes = classifyPoDocumentationStatus({
      shipments: [
        {
          shipmentId: 'emb-1',
          invoiceNumber: 'CI-100',
          containers: [{ containerNumber: 'ONEU1234567', skuBreakdownText: 'GL01: 500' }],
        },
      ],
      poItems: [{ id: 'it1', sku: 'GL01', quantity: 1000 }],
    });
    expect(partialUnitsRes).toMatchObject({ status: 'partial', bucket: 'pending', totalRemaining: 500 });

    // 4. All shipments documented & no remaining pieces -> complete (green)
    expect(
      classifyPoDocumentationStatus({
        shipments: [
          {
            shipmentId: 'emb-1',
            invoiceNumber: 'CI-100',
            containers: [{ containerNumber: 'ONEU1234567', skuBreakdownText: 'GL01: 1000' }],
          },
        ],
        poItems: [{ id: 'it1', sku: 'GL01', quantity: 1000 }],
      })
    ).toMatchObject({ status: 'complete', bucket: 'completed', totalContainers: 1 });

    // 4b. Container-fill tolerance (>= 95% shipped & all SKUs > 0, e.g. 4,629 / 4,642 = 99.7%) -> complete (green)
    expect(
      classifyPoDocumentationStatus({
        shipments: [
          {
            shipmentId: 'emb-1',
            invoiceNumber: 'SN-26J152-3',
            containers: [
              { containerNumber: 'PCIU9184336', skuBreakdownText: 'GL01: 4322, GL04: 307' },
            ],
          },
        ],
        poItems: [
          { id: 'it1', sku: 'GL01', quantity: 4322 },
          { id: 'it2', sku: 'GL04', quantity: 320 },
        ],
      })
    ).toMatchObject({ status: 'complete', bucket: 'completed', totalRemaining: 13 });

    // 4c. Even if >= 95% overall, a completely unshipped SKU (0 shipped) MUST stay partial (amber)
    expect(
      classifyPoDocumentationStatus({
        shipments: [
          {
            shipmentId: 'emb-1',
            invoiceNumber: 'SN-26J152-3',
            containers: [{ containerNumber: 'PCIU9184336', skuBreakdownText: 'GL01: 4600' }],
          },
        ],
        poItems: [
          { id: 'it1', sku: 'GL01', quantity: 4600 },
          { id: 'it2', sku: 'GL04', quantity: 100 },
        ],
      })
    ).toMatchObject({ status: 'partial', bucket: 'pending', totalRemaining: 100 });

    // 5. Consolidated blank child PO -> consolidated (indigo, completed bucket)
    expect(
      classifyPoDocumentationStatus({
        shipments: [{ shipmentId: 'emb-1', invoiceNumber: '', containers: [] }],
        consolidatedHost: { hostPoNumber: 'PO-20260921-89' },
      })
    ).toMatchObject({ status: 'consolidated', bucket: 'completed' });
  });

  test('Terminal & container selectors auto-load 2026 Terminal + Vacíos + BSL budget lines immediately while keeping Precargar Fondos AA button', () => {
    localStorage.clear();
    render(<ImportCostingForm products={[]} />);

    const termSelect = screen.getByLabelText('Terminal para presupuesto de gastos reales');
    const ctrsInput = screen.getByLabelText('Contenedores para presupuesto de gastos reales');

    // Selecting APM LZC immediately populates APM LZC + Vacíos + BSL without clicking the button
    fireEvent.change(termSelect, { target: { value: 'apm_lzc' } });
    expect(screen.getByDisplayValue(/MANIOBRAS TERMINAL APM/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue(/HONORARIOS \(2 cnt/i)).toBeInTheDocument();

    // Changing Ctrs to 1 immediately updates to 1-container Sencillo lines
    fireEvent.change(ctrsInput, { target: { value: '1' } });
    expect(screen.getByDisplayValue(/MANIOBRAS TERMINAL APM.*1 cnt/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue(/HONORARIOS \(1 cnt/i)).toBeInTheDocument();

    // Button remains available for manual reload/reset
    expect(screen.getByRole('button', { name: /Precargar Fondos AA/i })).toBeInTheDocument();
  });

  test('disambiguates multi-word color supplier SKUs (SN-C04 FOLDING CHAIR BLACK -> GL14 vs WHITE -> GL03, SN-C17 BLACK -> GL23, SN-F180-6 GRAY -> GL20) in Excel paste, qty mapping, and extras without cross-contamination', () => {
    const {
      parseExcelPasteContainers,
      extractSkuQtyMapFromContainers,
      augmentPoItemsWithContainerExtras,
      matchSupplierSkuTokenInText,
      matchAllSupplierSkuTokensInText,
    } = require('@/lib/comercio-exterior/operation-ambiente.mjs');

    const shinaierMappings = [
      { product_id: 'p-gl01', supplier_sku: 'SN-F180-6', internal_sku: 'GL01', product_name: 'Mesa Plegable 1.80' },
      { product_id: 'p-gl20', supplier_sku: 'SN-F180-6 GREY', internal_sku: 'GL20', product_name: 'Mesa Plegable 1.80 Gris' },
      { product_id: 'p-gl03', supplier_sku: 'SN-C04', internal_sku: 'GL03', product_name: 'Silla Plegable' },
      { product_id: 'p-gl14', supplier_sku: 'SN-C04 BLACK', internal_sku: 'GL14', product_name: 'Silla Plegable Black' },
      { product_id: 'p-gl17', supplier_sku: 'SN-C04R', internal_sku: 'GL17', product_name: 'Silla Plegable Tipo Ratán' },
      { product_id: 'p-gl22', supplier_sku: 'SN-C17', internal_sku: 'GL22', product_name: 'Silla Plegable Reforzada' },
      { product_id: 'p-gl23', supplier_sku: 'SN-C17 BLACK', internal_sku: 'GL23', product_name: 'Silla Plegable Reforzada Black' },
      { product_id: 'p-gl04', supplier_sku: 'SN-F180-2W', internal_sku: 'GL04', product_name: 'Mesa Plegable 1.80 Black' },
      { product_id: 'p-gl06', supplier_sku: 'SN-F244', internal_sku: 'GL06', product_name: 'Mesa Plegable 2.44' },
    ];

    // Exact PO-20260921-56 scenario: PO ordered GL01, GL17, GL14 (NOT GL03!)
    const poItems = [
      { id: 'it-gl01', product_id: 'p-gl01', sku: 'GL01', supplier_sku: 'SN-F180-6', quantity: 613 },
      { id: 'it-gl17', product_id: 'p-gl17', sku: 'GL17', supplier_sku: 'SN-C04R', quantity: 500 },
      { id: 'it-gl14', product_id: 'p-gl14', sku: 'GL14', supplier_sku: 'SN-C04 BLACK', quantity: 500 },
    ];

    const excelPaste = [
      '\tCTNS\tPCS\tUnit G.W.(KGS)\tG.W.(KGS)\tUnit N.W.(KGS)\tN.W.(KGS)\tMeas.(CBM)',
      'BSIU8139387/CX0974205\t\t\t\t\t\t\t',
      '"SN-F180-6  6FT FOLD IN HALF TABLE WHITE\n折叠桌 180*74*74CM"\t613\t613\t13\t7969.00\t12.50\t7662.50\t35.000',
      '"SN-C04R  FOLDING CHAIR DARK BROWN\n折叠椅45*51*86CM"\t125\t500\t19\t2375.00\t18.00\t2250.00\t17.000',
      '"SN-C04  FOLDING CHAIR BLACK\n折叠椅45*51*86CM"\t125\t500\t19\t2375.00\t18.00\t2250.00\t17.000',
    ].join('\n');

    const parsed = parseExcelPasteContainers(excelPaste, {
      defaultDispatch: '-00',
      skuMappings: shinaierMappings,
      poItems,
    });

    expect(parsed).toHaveLength(1);
    expect(parsed[0].containerNumber).toBe('BSIU8139387');
    expect(parsed[0].sealNumber).toBe('CX0974205');
    expect(parsed[0].packages).toBe('863');
    expect(parsed[0].grossWeightKg).toBe('12719.00');
    expect(parsed[0].skuBreakdownText).toBe(
      'SN-F180-6 (GL01): 613, SN-C04R (GL17): 500, SN-C04 BLACK (GL14): 500'
    );

    // Qty map assigns 500 to GL14 and zero extra GL03 rows are invented!
    const qtyMap = extractSkuQtyMapFromContainers(parsed, poItems, shinaierMappings);
    expect(qtyMap.qtyByItemId).toEqual({
      'it-gl01': 613,
      'it-gl17': 500,
      'it-gl14': 500,
    });
    const augmented = augmentPoItemsWithContainerExtras({
      poItems,
      shipments: [{ containers: parsed }],
      supplierSkuMappings: shinaierMappings,
    });
    expect(augmented).toHaveLength(3);
    expect(augmented.some((it) => it.sku === 'GL03')).toBe(false);

    // Verify all color variants + US/UK spelling + whole-token boundary protection
    const allTokens = shinaierMappings.map((m) => m.supplier_sku);
    expect(matchSupplierSkuTokenInText('SN-C04 FOLDING CHAIR BLACK', allTokens)).toBe('SN-C04 BLACK');
    expect(matchSupplierSkuTokenInText('SN-C04 FOLDING CHAIR WHITE', allTokens)).toBe('SN-C04');
    expect(matchSupplierSkuTokenInText('SN-C04R FOLDING CHAIR DARK BROWN', allTokens)).toBe('SN-C04R');
    expect(matchSupplierSkuTokenInText('SN-C17 FOLDING CHAIR BLACK', allTokens)).toBe('SN-C17 BLACK');
    expect(matchSupplierSkuTokenInText('SN-C17 FOLDING CHAIR WHITE', allTokens)).toBe('SN-C17');
    expect(matchSupplierSkuTokenInText('SN-F180-6 6FT FOLD IN HALF TABLE GRAY', allTokens)).toBe('SN-F180-6 GREY');
    expect(matchSupplierSkuTokenInText('SN-F180-6 6FT FOLD IN HALF TABLE WHITE', allTokens)).toBe('SN-F180-6');
    // Whole-token boundary: SN-C04R must NOT match bare SN-C04 when SN-C04R is absent from list
    expect(matchSupplierSkuTokenInText('SN-C04R FOLDING CHAIR DARK BROWN', ['SN-C04', 'SN-C04 BLACK'])).toBe('');
    // Multi-token line extraction consumes base SKU when variant matched
    expect(matchAllSupplierSkuTokensInText('BSIU8139387 SN-C04 FOLDING CHAIR BLACK', allTokens)).toEqual(['SN-C04 BLACK']);

    // Reverse isolation: PO only has GL03 (SN-C04), container brings extra SN-C04 BLACK (GL14): 500 -> adds GL14 extra and does NOT contaminate GL03
    const poOnlyGl03 = [{ id: 'it-gl03', product_id: 'p-gl03', sku: 'GL03', supplier_sku: 'SN-C04', quantity: 500 }];
    const extraContainer = [{ containerNumber: 'BSIU8139387', skuBreakdownText: 'SN-C04 (GL03): 500, SN-C04 BLACK (GL14): 250' }];
    const augmentedReverse = augmentPoItemsWithContainerExtras({
      poItems: poOnlyGl03,
      shipments: [{ containers: extraContainer }],
      supplierSkuMappings: shinaierMappings,
    });
    expect(augmentedReverse.map((it) => it.sku)).toEqual(['GL03', 'GL14']);
    const qtyReverse = extractSkuQtyMapFromContainers(extraContainer, augmentedReverse, shinaierMappings);
    expect(qtyReverse.qtyByItemId['it-gl03']).toBe(500);
    expect(qtyReverse.qtyByItemId[augmentedReverse[1].id]).toBe(250);
  });

  test('splitShipmentByDispatches + CAS mergeList persists ALL split child tabs with copied BL/Invoice/Carrier, prorated freight/insurance, and sharedDocsFromShipmentId without dropping container #3', async () => {
    const {
      splitShipmentByDispatches,
      extractShipmentsFromPO,
      embedShipmentsInNotes,
    } = require('@/lib/comercio-exterior/operation-ambiente.mjs');
    const { savePurchaseOrderShipmentsWithCas } = require('@/lib/comercio-exterior/shipment-persistence.mjs');

    const poItems = [
      { id: 'it-gl06', product_id: 'p-gl06', sku: 'GL06', unit_price_usd: 22, quantity: 200 },
      { id: 'it-gl02', product_id: 'p-gl02', sku: 'GL02', unit_price_usd: 11.8, quantity: 588 },
    ];
    const initialShipment = {
      shipmentId: 'emb-1',
      shipmentIndex: 1,
      shipmentLabel: 'Emb. 1',
      operationNumber: 'Op53',
      invoiceNumber: 'SN-26J152-3',
      invoiceDate: '2026-11-12',
      blNumber: 'NGRH60208000',
      oceanFreightPureUsd: '16200.00',
      insuranceUsd: '195.00',
      clearanceByScope: { ALL: { shippingLineCode: 'PIL', vesselVoyage: 'PIL VESSEL', terminalId: 'apm_lzc' } },
      containers: [
        { id: 'c1', containerNumber: 'PCIU9184336', dispatchCode: '-00', skuBreakdownText: 'GL06: 100' },
        { id: 'c2', containerNumber: 'BSIU8139387', dispatchCode: '-00', skuBreakdownText: 'GL06: 100' },
        { id: 'c3', containerNumber: 'PIDU4091629', dispatchCode: '-01', skuBreakdownText: 'GL02: 588' },
      ],
    };

    const splitRes = splitShipmentByDispatches({
      shipment: initialShipment,
      existingShipments: [initialShipment],
      poItems,
      supplierSkuMappings: [],
    });
    expect(splitRes).not.toBeNull();
    expect(splitRes.shipments).toHaveLength(2);
    expect(splitRes.createdShipments).toHaveLength(1);

    const createdIdsSet = new Set(splitRes.createdShipments.map((s) => s.shipmentId));
    const enrichedShipments = splitRes.shipments.map((sh) =>
      createdIdsSet.has(sh.shipmentId)
        ? { ...sh, sharedDocsFromShipmentId: splitRes.primaryShipment.shipmentId }
        : sh
    );
    const createdChildren = enrichedShipments.filter((sh) => createdIdsSet.has(sh.shipmentId));

    // Mock DB row holding the pre-split single-tab notes
    let dbRow = {
      id: 'po-56',
      notes: embedShipmentsInNotes('', [initialShipment]),
      updated_at: '2026-12-14T20:00:00.000Z',
    };
    const mockSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({ data: { ...dbRow }, error: null }),
            maybeSingle: async () => ({ data: { ...dbRow }, error: null }),
          }),
        }),
        update: (patch) => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => {
                  dbRow = { ...dbRow, ...patch };
                  return { data: { ...dbRow }, error: null };
                },
              }),
            }),
          }),
        }),
      }),
    };

    const casRes = await savePurchaseOrderShipmentsWithCas({
      supabase: mockSupabase,
      poId: 'po-56',
      fallbackNotes: dbRow.notes,
      mergeShipments: (liveNotes) => {
        const liveList = extractShipmentsFromPO({ id: 'po-56', notes: liveNotes }, null, null);
        const primaryId = splitRes.primaryShipment.shipmentId;
        const merged = liveList.map((s) => (s.shipmentId === primaryId ? splitRes.primaryShipment : s));
        for (const childSh of createdChildren) merged.push(childSh);
        return merged.map((s, idx) => ({ ...s, shipmentIndex: idx + 1, shipmentLabel: `Emb. ${idx + 1}` }));
      },
    });

    const persisted = extractShipmentsFromPO({ id: 'po-56', notes: casRes.updatedNotes }, null, null);
    expect(persisted).toHaveLength(2);
    expect(persisted[0].containers.map((c) => c.containerNumber)).toEqual(['PCIU9184336', 'BSIU8139387']);
    expect(persisted[0].oceanFreightPureUsd).toBe('10800.00');
    expect(persisted[0].insuranceUsd).toBe('130.00');

    expect(persisted[1].containers.map((c) => c.containerNumber)).toEqual(['PIDU4091629']);
    expect(persisted[1].invoiceNumber).toBe('SN-26J152-3');
    expect(persisted[1].blNumber).toBe('NGRH60208000');
    expect(persisted[1].oceanFreightPureUsd).toBe('5400.00');
    expect(persisted[1].insuranceUsd).toBe('65.00');
    expect(persisted[1].sharedDocsFromShipmentId).toBe('emb-1');
    expect(persisted[1].clearanceByScope.ALL.shippingLineCode).toBe('PIL');
  });

  test('strips redundant blank Despacho 1 tabs on load and allows closing the last active tab back to a single En blanco tab', () => {
    localStorage.clear();
    render(
      <ImportCostingForm
        products={[]}
        initialSavedScenarios={[
          {
            id: 'OP-Op53',
            operationRef: 'Op53',
            title: 'Op53 (3 pestañas)',
            updatedAt: '2026-12-18T14:00:00.000Z',
            sheets: [
              { id: 'COT-INICIAL', operationRef: '', title: '', lines: [] },
              {
                id: 'AMB-po53--00',
                operationRef: 'Op53',
                title: 'LZ26-1675-00',
                invoiceNumber: 'SN-26J152-3',
                lines: [{ id: 'l1', sku: 'GL01', quantity: '100', price: '10' }],
              },
            ],
          },
        ]}
      />
    );

    // Blank "Despacho 1" placeholder was stripped automatically; only LZ26-1675-00 tab is shown
    const tablist = screen.getByRole('tablist', { name: 'Pestañas de la operación' });
    expect(within(tablist).getByRole('tab', { name: 'LZ26-1675-00' })).toBeInTheDocument();
    expect(within(tablist).queryByRole('tab', { name: /Despacho 1|En blanco/i })).not.toBeInTheDocument();

    // Closing the last real tab is now allowed and transitions cleanly to a single "En blanco" tab
    fireEvent.click(within(tablist).getByRole('button', { name: 'Cerrar pestaña LZ26-1675-00' }));
    expect(within(tablist).getByRole('tab', { name: 'En blanco' })).toBeInTheDocument();
    expect(within(tablist).queryByRole('button', { name: /Cerrar pestaña/i })).not.toBeInTheDocument();
  });
});
