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

    // Verify dedicated Pricing & Profitability table and 5-block Glosa Matrix are rendered
    const pricingTable = within(screen.getByRole('region', { name: 'Cuadro de precios y utilidad' }));
    expect(pricingTable.getByText(/TOTAL SALE \(INGRESO TOTAL POR VENTA DEL DESPACHO\)/i)).toBeInTheDocument();
    expect(pricingTable.getByText(/GROSS PROFIT \(UTILIDAD BRUTA TOTAL/i)).toBeInTheDocument();

    const glosaMatrix = within(screen.getByRole('region', { name: 'Matriz de glosa del pedimento' }));
    expect(glosaMatrix.getByText(/1\. Encabezado del Pedimento y Régimen/i)).toBeInTheDocument();
    expect(glosaMatrix.getByText(/2\. Cotejo de Valores e Incrementables/i)).toBeInTheDocument();
    expect(glosaMatrix.getByText(/5\. Glosa de Partidas del Pedimento/i)).toBeInTheDocument();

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

    // Add a new custom line on the left and verify it immediately appears in the right pedimento panel
    fireEvent.click(screen.getByRole('button', { name: /Renglón libre/i }));
    expect(pedimentoRegion.getByText('NUEVO PRODUCTO')).toBeInTheDocument();

    // Clicking "Nuevo Ejercicio" resets all fields and totals to $0.00 and removes MESAS/SILLAS rows
    fireEvent.click(screen.getByRole('button', { name: /Nuevo Ejercicio/i }));
    expect(screen.getByLabelText('Operación o embarque')).toHaveValue('');
    expect(screen.getByLabelText('Referencia o pedimento')).toHaveValue('');
    expect(commercialSummary.getAllByText('$0.00').length).toBeGreaterThan(0);
    expect(pedimentoRegion.getAllByText('$0.00').length).toBeGreaterThan(0);
    expect(pedimentoRegion.queryByText('MESAS')).not.toBeInTheDocument();
    expect(pedimentoRegion.queryByText('SILLAS')).not.toBeInTheDocument();

    // Adding a non-chair/table SKU (e.g. Toldo with 15% IGI and 6306.22.01 fraction) pulls its catalog IGI & fraction
    fireEvent.change(screen.getByLabelText('SKU del catálogo'), { target: { value: 'p3' } });
    expect(pedimentoRegion.getByText(/TOLDOS TOTAL \(Aduana\):/i)).toBeInTheDocument();
    expect(pedimentoRegion.getByText(/IGI · TOLDOS/i)).toBeInTheDocument();
    expect(screen.getByLabelText('IGI % Toldo Plegable 3x3')).toHaveValue(15);
    expect(screen.getByLabelText('Fracción Toldo Plegable 3x3')).toHaveValue('6306.22.01');
    expect(pedimentoRegion.queryByText(/MESAS TOTAL/i)).not.toBeInTheDocument();
    expect(pedimentoRegion.queryByText(/SILLAS TOTAL/i)).not.toBeInTheDocument();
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
});
