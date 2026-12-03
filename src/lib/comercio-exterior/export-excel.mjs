import { calculateExcelWorkbookModel } from './pedimento-review.mjs';
import { compareAddressByFactors, KNOWN_SUPPLIERS } from './glosa.mjs';

function cleanStr(v) {
  return String(v ?? '')
    .toUpperCase()
    .replace(/[.,\s-]+/g, '')
    .trim();
}

function cleanCntSet(v) {
  return String(v ?? '')
    .toUpperCase()
    .split(/[,;\s]+/)
    .map((c) => c.trim())
    .filter(Boolean)
    .sort()
    .join(',');
}

// Builds a structured multi-sheet Excel (.xlsx) workbook buffer from the open sheets of an Import Operation
// Reproduces the two-panel layout (Left: Commercial Landed Cost, SKUs & Pricing/Profitability; Right: Revisión Pedimento, Agency Expenses & Full Glosa Matrix)
export async function generateImportCostingWorkbookBuffer(sheets = []) {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default || ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Greenland Products · Comercio Exterior';
  workbook.created = new Date();

  const validSheets = Array.isArray(sheets) && sheets.length > 0 ? sheets : [];

  const currencyFmt = '$#,##0.00';
  const intCurrencyFmt = '$#,##0';
  const usdFmt = '"USD" #,##0.00';
  const pctFmt = '0.00%';
  const tdcFmt = '0.0000';

  const headerDarkFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  const headerGreenFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4D7C0F' } };
  const headerVioletFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } };
  const subHeaderFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  const totalGreenFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  const totalVioletFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F3FF' } };
  const okFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
  const errFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  };

  validSheets.forEach((scenario, idx) => {
    const model = calculateExcelWorkbookModel(scenario);
    const rawName = (scenario.title || `Despacho ${idx + 1}`).replace(/[\\/*?:[\]]/g, ' ').trim();
    const sheetName = rawName.slice(0, 31) || `Despacho ${idx + 1}`;
    const ws = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 3 }],
    });

    // Set column widths: Left panel (A-H), spacer (I), Right panel (J-N)
    ws.columns = [
      { key: 'A', width: 32 }, // Concepto / Modelo
      { key: 'B', width: 14 }, // SKU / QTY
      { key: 'C', width: 16 }, // Unit USD / Fracción
      { key: 'D', width: 16 }, // Total USD / CXU
      { key: 'E', width: 13 }, // % Valor / Precio Venta
      { key: 'F', width: 12 }, // IGI % / Venta Total
      { key: 'G', width: 16 }, // CXU / Utilidad u
      { key: 'H', width: 16 }, // Total Lote / % Utilidad
      { key: 'I', width: 4 },  // Spacer
      { key: 'J', width: 32 }, // Right Panel: Concepto Pedimento / Glosa
      { key: 'K', width: 18 }, // Right Panel: Tasa / Esperado
      { key: 'L', width: 18 }, // Right Panel: Exacto MXN / Declarado Proforma
      { key: 'M', width: 18 }, // Right Panel: Pedimento Redondeado / Estado Glosa
    ];

    // TOP BANNER (Row 1-2)
    ws.mergeCells('A1:H1');
    ws.getCell('A1').value = `COSTEO COMERCIAL Y RENTABILIDAD · ${scenario.operationRef ? `${scenario.operationRef} · ` : ''}${scenario.title || sheetName}`;
    ws.getCell('A1').font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
    ws.getCell('A1').fill = headerGreenFill;

    ws.mergeCells('J1:M1');
    ws.getCell('J1').value = `REVISIÓN PEDIMENTO (IMPUESTOS + GASTOS) Y GLOSA · ${scenario.pedimentoNumber || scenario.title || ''}`;
    ws.getCell('J1').font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
    ws.getCell('J1').fill = headerVioletFill;

    // Row 2: Exchange rates & metadata
    ws.getCell('A2').value = 'TDC COMPRA (Mercancía):';
    ws.getCell('A2').font = { bold: true, size: 9 };
    ws.getCell('B2').value = model.tdcGoods;
    ws.getCell('B2').numFmt = tdcFmt;
    ws.getCell('B2').font = { bold: true, size: 10 };

    ws.getCell('C2').value = 'TDC COMPRA 2 (Flete Mar.):';
    ws.getCell('C2').font = { bold: true, size: 9 };
    ws.getCell('D2').value = model.tdcOcean;
    ws.getCell('D2').numFmt = tdcFmt;
    ws.getCell('D2').font = { bold: true, size: 10 };

    ws.getCell('E2').value = 'Enfoque CXU:';
    ws.getCell('E2').font = { bold: true, size: 9 };
    ws.mergeCells('F2:H2');
    ws.getCell('F2').value =
      scenario.allocationMode === 'value_only'
        ? 'Tradicional (100% por % Valor)'
        : model.usedCbmAllocation
        ? 'Nuevo (IGI Directo + Flete por m³)'
        : 'Nuevo (IGI Directo + Flete por % Valor)';
    ws.getCell('F2').font = { bold: true, size: 9, color: { argb: 'FF365314' } };

    ws.getCell('J2').value = 'TDC PEDIMENTO (DOF):';
    ws.getCell('J2').font = { bold: true, size: 9 };
    ws.getCell('K2').value = model.tdcPedimento;
    ws.getCell('K2').numFmt = tdcFmt;
    ws.getCell('K2').font = { bold: true, size: 10, color: { argb: 'FF4C1D95' } };

    ws.getCell('L2').value = 'Clave / Aduana:';
    ws.getCell('L2').font = { bold: true, size: 9 };
    ws.getCell('M2').value = `${scenario.operationType || 'IMP'} · ${scenario.pedimentoKey || 'A1'} · ${scenario.destinationKey || 'IMD'} (${scenario.customsOffice || '—'})`;
    ws.getCell('M2').font = { bold: true, size: 9 };

    // =========================================================================
    // LEFT PANEL: 1) DESGLOSE DE PARTIDAS (SKUs), 2) RESUMEN DE COSTO ATERRIZADO, 3) CUADRO DE PRECIOS Y UTILIDAD
    // =========================================================================
    let leftRow = 4;

    // 1. SKU Breakdown Table Header
    const skuHeaders = [
      'MODELO / PRODUCTO',
      'SKU',
      'FRACCIÓN',
      'QTY (PZAS)',
      'UNIT COST USD',
      'TOTAL USD',
      '% VALOR',
      'IGI %',
    ];
    skuHeaders.forEach((h, i) => {
      const cell = ws.getCell(leftRow, i + 1);
      cell.value = h;
      cell.font = { bold: true, size: 9, color: { argb: 'FF1E293B' } };
      cell.fill = subHeaderFill;
      cell.border = thinBorder;
    });
    leftRow++;

    const activeLines = model.lines.filter((l) => l.qty > 0);
    for (const line of activeLines) {
      ws.getCell(leftRow, 1).value = line.name;
      ws.getCell(leftRow, 2).value = line.sku;
      ws.getCell(leftRow, 3).value = line.fraction || '—';
      ws.getCell(leftRow, 4).value = line.qty;
      ws.getCell(leftRow, 4).numFmt = '#,##0';
      ws.getCell(leftRow, 5).value = line.unitPriceUsd;
      ws.getCell(leftRow, 5).numFmt = usdFmt;
      ws.getCell(leftRow, 6).value = line.totalUsd;
      ws.getCell(leftRow, 6).numFmt = usdFmt;
      ws.getCell(leftRow, 7).value = line.valueShare;
      ws.getCell(leftRow, 7).numFmt = pctFmt;
      ws.getCell(leftRow, 8).value = line.igiRatePct / 100;
      ws.getCell(leftRow, 8).numFmt = pctFmt;
      for (let c = 1; c <= 8; c++) ws.getCell(leftRow, c).border = thinBorder;
      leftRow++;
    }

    // SKU Totals Row
    ws.getCell(leftRow, 1).value = 'TOTAL MERCANCÍA';
    ws.getCell(leftRow, 1).font = { bold: true, size: 9 };
    ws.getCell(leftRow, 4).value = model.totalUnits;
    ws.getCell(leftRow, 4).numFmt = '#,##0';
    ws.getCell(leftRow, 4).font = { bold: true, size: 9 };
    ws.getCell(leftRow, 6).value = model.totalGoodsUsd;
    ws.getCell(leftRow, 6).numFmt = usdFmt;
    ws.getCell(leftRow, 6).font = { bold: true, size: 9 };
    ws.getCell(leftRow, 7).value = activeLines.length > 0 ? 1 : 0;
    ws.getCell(leftRow, 7).numFmt = pctFmt;
    ws.getCell(leftRow, 7).font = { bold: true, size: 9 };
    for (let c = 1; c <= 8; c++) {
      ws.getCell(leftRow, c).fill = subHeaderFill;
      ws.getCell(leftRow, c).border = thinBorder;
    }
    leftRow += 2;

    // 2. Commercial Landed Cost Summary (5 Rows + Total)
    ws.mergeCells(leftRow, 1, leftRow, 8);
    ws.getCell(leftRow, 1).value = 'RESUMEN DE COSTO COMERCIAL ATERRIZADO';
    ws.getCell(leftRow, 1).font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    ws.getCell(leftRow, 1).fill = headerDarkFill;
    leftRow++;

    ['RUBRO DE COSTO', 'DETALLE', 'MONTO USD', 'TDC', 'MONTO MXN'].forEach((h, idxCol) => {
      const colMap = [1, 2, 6, 7, 8];
      const cell = ws.getCell(leftRow, colMap[idxCol]);
      cell.value = h;
      cell.font = { bold: true, size: 9 };
      cell.fill = subHeaderFill;
    });
    for (let c = 1; c <= 8; c++) {
      ws.getCell(leftRow, c).fill = subHeaderFill;
      ws.getCell(leftRow, c).border = thinBorder;
    }
    leftRow++;

    const summaryRows = [
      {
        label: 'MERCANCÍA (PRODUCT)',
        detail: `${activeLines.length} SKU(s) activos`,
        usd: model.totalGoodsUsd,
        tdc: model.tdcGoods,
        mxn: model.totalGoodsMxn,
      },
      {
        label: 'FLETE MARÍTIMO (OCEAN FRE)',
        detail: `Flete puro USD ${model.oceanPureUsd.toFixed(2)} + Naviera USD ${model.oceanCarrierUsd.toFixed(2)}`,
        usd: model.oceanTotalUsd,
        tdc: model.tdcOcean,
        mxn: model.oceanTotalMxn,
      },
      {
        label: 'GASTOS FORWARDER (FORW FEE)',
        detail: 'Cargos forwarder USD',
        usd: model.forwardingFeeUsd,
        tdc: model.tdcOcean,
        mxn: model.forwardingFeeMxn,
      },
      {
        label: 'SEGURO DE MERCANCÍA (CARGO INS.)',
        detail: 'Seguro de carga USD (prorrateado por valor)',
        usd: model.insuranceUsd,
        tdc: model.tdcOcean,
        mxn: model.insuranceCommercialMxn,
      },
      {
        label: 'FLETE TERRESTRE (INLAND FRE)',
        detail: 'Transporte nacional puerto a bodega',
        usd: null,
        tdc: null,
        mxn: model.inlandFreightMxn,
      },
      {
        label: 'ADUANA E IMPUESTOS (NETO SIN IVA)',
        detail: `Total Liquidación y Agencia (${model.totalRevisionPedimentoMxn.toFixed(2)}) menos IVA acreditable (${model.totalRecoverableVatMxn.toFixed(2)})`,
        usd: null,
        tdc: model.tdcPedimento,
        mxn: model.importNetForCostingMxn,
      },
    ];

    for (const sr of summaryRows) {
      ws.getCell(leftRow, 1).value = sr.label;
      ws.getCell(leftRow, 1).font = { bold: true, size: 9 };
      ws.mergeCells(leftRow, 2, leftRow, 5);
      ws.getCell(leftRow, 2).value = sr.detail;
      ws.getCell(leftRow, 2).font = { size: 9, color: { argb: 'FF475569' } };
      if (sr.usd != null) {
        ws.getCell(leftRow, 6).value = sr.usd;
        ws.getCell(leftRow, 6).numFmt = usdFmt;
      }
      if (sr.tdc != null) {
        ws.getCell(leftRow, 7).value = sr.tdc;
        ws.getCell(leftRow, 7).numFmt = tdcFmt;
      }
      ws.getCell(leftRow, 8).value = sr.mxn;
      ws.getCell(leftRow, 8).numFmt = currencyFmt;
      ws.getCell(leftRow, 8).font = { bold: true, size: 9 };
      for (let c = 1; c <= 8; c++) ws.getCell(leftRow, c).border = thinBorder;
      leftRow++;
    }

    // Total Landed Cost Row
    ws.mergeCells(leftRow, 1, leftRow, 5);
    ws.getCell(leftRow, 1).value = 'COSTO TOTAL ATERRIZADO (SIN IVA ACREDITABLE)';
    ws.getCell(leftRow, 1).font = { bold: true, size: 10, color: { argb: 'FF14532D' } };
    ws.getCell(leftRow, 6).value =
      model.totalGoodsUsd +
      model.oceanTotalUsd +
      model.forwardingFeeUsd +
      (model.includeInsuranceInCommercialCost ? model.insuranceUsd : 0);
    ws.getCell(leftRow, 6).numFmt = usdFmt;
    ws.getCell(leftRow, 6).font = { bold: true, size: 9 };
    ws.getCell(leftRow, 8).value = model.totalLandedCostMxn;
    ws.getCell(leftRow, 8).numFmt = currencyFmt;
    ws.getCell(leftRow, 8).font = { bold: true, size: 11, color: { argb: 'FF14532D' } };
    for (let c = 1; c <= 8; c++) {
      ws.getCell(leftRow, c).fill = totalGreenFill;
      ws.getCell(leftRow, c).border = thinBorder;
    }
    leftRow++;

    // Cash Outlay Row (incl. recoverable VAT — Treasury Cash Flow)
    ws.mergeCells(leftRow, 1, leftRow, 5);
    ws.getCell(leftRow, 1).value = 'FONDEO EN BANCO (FLUJO · INCLUYE IVA ACREDITABLE)';
    ws.getCell(leftRow, 1).font = { bold: true, size: 9, color: { argb: 'FF78350F' } };
    ws.mergeCells(leftRow, 6, leftRow, 7);
    ws.getCell(leftRow, 6).value = `IVA Acred: $${(model.totalOperationInputVatMxn ?? model.totalRecoverableVatMxn).toFixed(2)}`;
    ws.getCell(leftRow, 6).font = { size: 9, color: { argb: 'FF78350F' } };
    ws.getCell(leftRow, 8).value = model.totalCashOutlayMxn;
    ws.getCell(leftRow, 8).numFmt = currencyFmt;
    ws.getCell(leftRow, 8).font = { bold: true, size: 10, color: { argb: 'FF78350F' } };
    for (let c = 1; c <= 8; c++) ws.getCell(leftRow, c).border = thinBorder;
    leftRow += 2;

    // 3. Dedicated Pricing & Profitability Table (NIF C-4: CXU SIN IVA vs VENTA NETA SIN IVA)
    ws.mergeCells(leftRow, 1, leftRow, 8);
    ws.getCell(leftRow, 1).value = model.salePricesIncludeVat
      ? 'CUADRO DE PRECIOS Y UTILIDAD REAL POR MODELO (NIF C-4 · SIN IVA)'
      : 'CUADRO DE PRECIOS DE VENTA Y UTILIDAD POR MODELO (CXU vs. VENTA)';
    ws.getCell(leftRow, 1).font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    ws.getCell(leftRow, 1).fill = headerGreenFill;
    leftRow++;

    const pricingHeaders = [
      'MODELO / PRODUCTO',
      'SKU',
      'QTY',
      'CXU (SIN IVA MXN)',
      model.salePricesIncludeVat ? 'PRECIO NETO (SIN IVA)' : 'PRECIO VENTA MXN',
      model.salePricesIncludeVat ? 'VENTA NETA (SIN IVA)' : 'VENTA TOTAL (SALE COST)',
      'UTILIDAD / PZA (UXU)',
      '% UTILIDAD',
    ];
    pricingHeaders.forEach((h, i) => {
      const cell = ws.getCell(leftRow, i + 1);
      cell.value = h;
      cell.font = { bold: true, size: 9 };
      cell.fill = subHeaderFill;
      cell.border = thinBorder;
    });
    leftRow++;

    for (const line of activeLines) {
      ws.getCell(leftRow, 1).value = line.name;
      ws.getCell(leftRow, 2).value = line.sku;
      ws.getCell(leftRow, 3).value = line.qty;
      ws.getCell(leftRow, 3).numFmt = '#,##0';
      ws.getCell(leftRow, 4).value = line.cxuMxn || 0;
      ws.getCell(leftRow, 4).numFmt = currencyFmt;
      ws.getCell(leftRow, 4).font = { bold: true, size: 9 };
      ws.getCell(leftRow, 5).value = (model.salePricesIncludeVat ? line.salePriceNetMxn : line.salePriceMxn) || 0;
      ws.getCell(leftRow, 5).numFmt = currencyFmt;
      ws.getCell(leftRow, 6).value = line.totalSaleMxn || 0;
      ws.getCell(leftRow, 6).numFmt = currencyFmt;
      ws.getCell(leftRow, 6).font = { bold: true, size: 9 };
      ws.getCell(leftRow, 7).value = line.unitProfitMxn || 0;
      ws.getCell(leftRow, 7).numFmt = currencyFmt;
      ws.getCell(leftRow, 8).value = line.marginPct != null ? line.marginPct / 100 : 0;
      ws.getCell(leftRow, 8).numFmt = pctFmt;
      ws.getCell(leftRow, 8).font = { bold: true, size: 9 };
      for (let c = 1; c <= 8; c++) ws.getCell(leftRow, c).border = thinBorder;
      leftRow++;
    }

    // TOTAL SALE Row
    ws.mergeCells(leftRow, 1, leftRow, 5);
    ws.getCell(leftRow, 1).value = 'TOTAL SALE (INGRESO TOTAL POR VENTA DEL DESPACHO)';
    ws.getCell(leftRow, 1).font = { bold: true, size: 10 };
    ws.getCell(leftRow, 6).value = model.totalSaleMxn;
    ws.getCell(leftRow, 6).numFmt = currencyFmt;
    ws.getCell(leftRow, 6).font = { bold: true, size: 10 };
    for (let c = 1; c <= 8; c++) {
      ws.getCell(leftRow, c).fill = subHeaderFill;
      ws.getCell(leftRow, c).border = thinBorder;
    }
    leftRow++;

    // GROSS PROFIT Row
    ws.mergeCells(leftRow, 1, leftRow, 5);
    ws.getCell(leftRow, 1).value = 'GROSS PROFIT (UTILIDAD BRUTA TOTAL = TOTAL SALE − COSTO TOTAL)';
    ws.getCell(leftRow, 1).font = { bold: true, size: 10, color: { argb: 'FF14532D' } };
    ws.mergeCells(leftRow, 6, leftRow, 7);
    ws.getCell(leftRow, 6).value = model.grossProfitMxn;
    ws.getCell(leftRow, 6).numFmt = currencyFmt;
    ws.getCell(leftRow, 6).font = { bold: true, size: 11, color: { argb: 'FF14532D' } };
    ws.getCell(leftRow, 8).value = model.overallMarginPct / 100;
    ws.getCell(leftRow, 8).numFmt = pctFmt;
    ws.getCell(leftRow, 8).font = { bold: true, size: 10, color: { argb: 'FF14532D' } };
    for (let c = 1; c <= 8; c++) {
      ws.getCell(leftRow, c).fill = totalGreenFill;
      ws.getCell(leftRow, c).border = thinBorder;
    }

    // =========================================================================
    // RIGHT PANEL (Columns J to M): 1) VALOR EN ADUANA, 2) CONTRIBUCIONES, 3) AGENCIA, 4) MATRIZ DE GLOSA
    // =========================================================================
    let rightRow = 4;

    // 1. Base Valor en Aduana
    ['BASE VALOR EN ADUANA', 'DETALLE', 'MONTO USD', 'MONTO MXN (ADUANA)'].forEach((h, i) => {
      const cell = ws.getCell(rightRow, 10 + i);
      cell.value = h;
      cell.font = { bold: true, size: 9 };
      cell.fill = subHeaderFill;
      cell.border = thinBorder;
    });
    rightRow++;

    const addCustomsBaseRow = (label, detail, usd, mxn, isTotal = false) => {
      ws.getCell(rightRow, 10).value = label;
      ws.getCell(rightRow, 10).font = { bold: true, size: 9 };
      ws.getCell(rightRow, 11).value = detail;
      ws.getCell(rightRow, 11).font = { size: 9 };
      ws.getCell(rightRow, 12).value = usd;
      ws.getCell(rightRow, 12).numFmt = usdFmt;
      ws.getCell(rightRow, 13).value = mxn;
      ws.getCell(rightRow, 13).numFmt = currencyFmt;
      ws.getCell(rightRow, 13).font = { bold: true, size: isTotal ? 10 : 9 };
      for (let c = 10; c <= 13; c++) {
        ws.getCell(rightRow, c).border = thinBorder;
        if (isTotal) ws.getCell(rightRow, c).fill = totalVioletFill;
      }
      rightRow++;
    };

    addCustomsBaseRow('FLETE (Marítimo Puro)', 'Incrementable', model.oceanPureUsd, model.fletePedimentoMxn);
    for (const grp of model.categoryGroups) {
      addCustomsBaseRow(
        grp.category,
        grp.skus.join(', '),
        grp.totalUsd,
        grp.commercialPedimentoMxn
      );
    }
    addCustomsBaseRow('OTROS INCR (Seguro)', 'Incrementable', model.insuranceUsd, model.otrosIncrPedimentoMxn);
    addCustomsBaseRow(
      'TOTAL VALOR EN ADUANA',
      `TDC ${model.tdcPedimento}`,
      model.valorDolaresPedimento,
      model.valorAduanaMxn,
      true
    );

    for (const grp of model.categoryGroups) {
      ws.getCell(rightRow, 10).value = `${grp.category} TOTAL (Con Incrementables):`;
      ws.getCell(rightRow, 10).font = { bold: true, size: 9, color: { argb: 'FF475569' } };
      ws.getCell(rightRow, 13).value = grp.customsValueMxn;
      ws.getCell(rightRow, 13).numFmt = currencyFmt;
      ws.getCell(rightRow, 13).font = { bold: true, size: 9 };
      rightRow++;
    }
    rightRow++;

    // 2. Cuadro de Contribuciones
    ['CONTRIBUCIÓN ADUANAL', 'TASA', 'CÁLCULO EXACTO MXN', 'PEDIMENTO (PESOS)'].forEach((h, i) => {
      const cell = ws.getCell(rightRow, 10 + i);
      cell.value = h;
      cell.font = { bold: true, size: 9 };
      cell.fill = subHeaderFill;
      cell.border = thinBorder;
    });
    rightRow++;

    const addContribRow = (name, rateStr, exactMxn) => {
      ws.getCell(rightRow, 10).value = name;
      ws.getCell(rightRow, 10).font = { bold: true, size: 9 };
      ws.getCell(rightRow, 11).value = rateStr;
      ws.getCell(rightRow, 12).value = exactMxn;
      ws.getCell(rightRow, 12).numFmt = currencyFmt;
      ws.getCell(rightRow, 13).value = Math.round(exactMxn);
      ws.getCell(rightRow, 13).numFmt = intCurrencyFmt;
      ws.getCell(rightRow, 13).font = { bold: true, size: 9 };
      for (let c = 10; c <= 13; c++) ws.getCell(rightRow, c).border = thinBorder;
      rightRow++;
    };

    addContribRow('DTA', '0.008 (8‰)', model.dtaMxn);
    addContribRow('PRV', 'Cuota fija', model.prvMxn);
    addContribRow('IVA PRV (Acreditable)', '16%', model.ivaPrvMxn);
    for (const grp of model.categoryGroups) {
      addContribRow(`IGI · ${grp.category}`, 'Por SKU', grp.igiMxn);
    }
    addContribRow('IVA IMPORTACIÓN (Acreditable)', '16%', model.ivaImportacionMxn);

    const expectedLiquidation =
      Math.round(model.dtaMxn) +
      Math.round(model.prvMxn) +
      Math.round(model.ivaPrvMxn) +
      Math.round(model.totalIgiMxn) +
      Math.round(model.ivaImportacionMxn);

    ws.getCell(rightRow, 10).value = 'SUBTOTAL LIQUIDACIÓN ADUANAL';
    ws.getCell(rightRow, 10).font = { bold: true, size: 9 };
    ws.getCell(rightRow, 12).value = model.totalContributionsMxn;
    ws.getCell(rightRow, 12).numFmt = currencyFmt;
    ws.getCell(rightRow, 12).font = { bold: true, size: 9 };
    ws.getCell(rightRow, 13).value = expectedLiquidation;
    ws.getCell(rightRow, 13).numFmt = intCurrencyFmt;
    ws.getCell(rightRow, 13).font = { bold: true, size: 10 };
    for (let c = 10; c <= 13; c++) {
      ws.getCell(rightRow, c).fill = subHeaderFill;
      ws.getCell(rightRow, c).border = thinBorder;
    }
    rightRow += 2;

    // 3. Gastos de Agencia Aduanal y Maniobras
    ['GASTOS DE AGENCIA Y MANIOBRAS', 'BASE PRORRATEO', '', 'IMPORTE MXN'].forEach((h, i) => {
      const cell = ws.getCell(rightRow, 10 + i);
      cell.value = h;
      cell.font = { bold: true, size: 9 };
      cell.fill = subHeaderFill;
      cell.border = thinBorder;
    });
    rightRow++;

    for (const exp of model.agencyExpenses) {
      ws.getCell(rightRow, 10).value = exp.name;
      ws.getCell(rightRow, 11).value = exp.basis === 'cbm' ? 'Maniobra / m³' : 'Agencia / Valor';
      ws.getCell(rightRow, 13).value = exp.amountNum;
      ws.getCell(rightRow, 13).numFmt = currencyFmt;
      for (let c = 10; c <= 13; c++) ws.getCell(rightRow, c).border = thinBorder;
      rightRow++;
    }

    ws.getCell(rightRow, 10).value = 'TOTAL LIQUIDACIÓN Y AGENCIA ADUANAL';
    ws.getCell(rightRow, 10).font = { bold: true, size: 9 };
    ws.getCell(rightRow, 13).value = model.totalRevisionPedimentoMxn;
    ws.getCell(rightRow, 13).numFmt = currencyFmt;
    ws.getCell(rightRow, 13).font = { bold: true, size: 10 };
    for (let c = 10; c <= 13; c++) {
      ws.getCell(rightRow, c).fill = totalVioletFill;
      ws.getCell(rightRow, c).border = thinBorder;
    }
    rightRow++;

    ws.getCell(rightRow, 10).value = '(-) IVA Importación + IVA PRV acreditables';
    ws.getCell(rightRow, 13).value = -model.totalRecoverableVatMxn;
    ws.getCell(rightRow, 13).numFmt = currencyFmt;
    for (let c = 10; c <= 13; c++) ws.getCell(rightRow, c).border = thinBorder;
    rightRow++;

    ws.getCell(rightRow, 10).value = '(=) COSTO NETO DE ADUANA E IMPUESTOS (SIN IVA)';
    ws.getCell(rightRow, 10).font = { bold: true, size: 9, color: { argb: 'FF14532D' } };
    ws.getCell(rightRow, 13).value = model.importNetForCostingMxn;
    ws.getCell(rightRow, 13).numFmt = currencyFmt;
    ws.getCell(rightRow, 13).font = { bold: true, size: 10, color: { argb: 'FF14532D' } };
    for (let c = 10; c <= 13; c++) {
      ws.getCell(rightRow, c).fill = totalGreenFill;
      ws.getCell(rightRow, c).border = thinBorder;
    }
    rightRow += 2;

    // 4. MATRIZ DE GLOSA DEL PEDIMENTO (COTEJO CAMPO POR CAMPO)
    ws.mergeCells(rightRow, 10, rightRow, 13);
    ws.getCell(rightRow, 10).value = 'MATRIZ DE GLOSA DEL PEDIMENTO (ESPERADO vs. PROFORMA)';
    ws.getCell(rightRow, 10).font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    ws.getCell(rightRow, 10).fill = headerVioletFill;
    rightRow++;

    ['PUNTO DE GLOSA', 'ESPERADO (DOCS / CÁLCULO)', 'DECLARADO EN PROFORMA', 'ESTADO'].forEach((h, i) => {
      const cell = ws.getCell(rightRow, 10 + i);
      cell.value = h;
      cell.font = { bold: true, size: 9 };
      cell.fill = subHeaderFill;
      cell.border = thinBorder;
    });
    rightRow++;

    const glosaRows = [
      {
        label: 'Tipo de Cambio Pedimento',
        exp: model.tdcPedimento ? model.tdcPedimento.toFixed(4) : '',
        dec: scenario.declaredTdcPedimento || '',
        ok:
          scenario.declaredTdcPedimento !== '' &&
          scenario.declaredTdcPedimento != null &&
          Math.abs(Number(scenario.declaredTdcPedimento) - model.tdcPedimento) <= 0.0001,
      },
      {
        label: 'Valor Dólares (USD)',
        exp: model.valorDolaresPedimento.toFixed(2),
        dec: scenario.declaredValorDolares || '',
        ok:
          scenario.declaredValorDolares !== '' &&
          scenario.declaredValorDolares != null &&
          Math.abs(Number(scenario.declaredValorDolares) - model.valorDolaresPedimento) <= 0.5,
      },
      {
        label: 'Valor en Aduana (MXN)',
        exp: String(Math.round(model.valorAduanaMxn)),
        dec: scenario.declaredValorAduanaMxn || '',
        ok:
          scenario.declaredValorAduanaMxn !== '' &&
          scenario.declaredValorAduanaMxn != null &&
          Math.abs(Number(scenario.declaredValorAduanaMxn) - Math.round(model.valorAduanaMxn)) <= 2,
      },
      {
        label: 'Valor Comercial (MXN)',
        exp: String(Math.round(model.valorComercialPedimentoMxn)),
        dec: scenario.declaredValorComercialMxn || '',
        ok:
          scenario.declaredValorComercialMxn !== '' &&
          scenario.declaredValorComercialMxn != null &&
          Math.abs(Number(scenario.declaredValorComercialMxn) - Math.round(model.valorComercialPedimentoMxn)) <= 2,
      },
      {
        label: 'Fletes Incrementables (MXN)',
        exp: String(Math.round(model.fletePedimentoMxn)),
        dec: scenario.declaredFleteMxn || '',
        ok:
          scenario.declaredFleteMxn !== '' &&
          scenario.declaredFleteMxn != null &&
          Math.abs(Number(scenario.declaredFleteMxn) - Math.round(model.fletePedimentoMxn)) <= 2,
      },
      {
        label: 'Seguros Incrementables (MXN)',
        exp: String(Math.round(model.otrosIncrPedimentoMxn)),
        dec: scenario.declaredSeguroMxn || '',
        ok:
          scenario.declaredSeguroMxn !== '' &&
          scenario.declaredSeguroMxn != null &&
          Math.abs(Number(scenario.declaredSeguroMxn) - Math.round(model.otrosIncrPedimentoMxn)) <= 2,
      },
      {
        label: 'Flete en Observaciones Pág. 2 (USD)',
        exp: model.oceanPureUsd ? model.oceanPureUsd.toFixed(2) : '',
        dec: scenario.declaredObsFleteUsd || '',
        ok:
          scenario.declaredObsFleteUsd !== '' &&
          scenario.declaredObsFleteUsd != null &&
          Math.abs(Number(scenario.declaredObsFleteUsd) - model.oceanPureUsd) <= 0.5,
      },
      {
        label: 'Seguro en Observaciones Pág. 2 (USD)',
        exp: model.insuranceUsd ? model.insuranceUsd.toFixed(2) : '',
        dec: scenario.declaredObsSeguroUsd || '',
        ok:
          scenario.declaredObsSeguroUsd !== '' &&
          scenario.declaredObsSeguroUsd != null &&
          Math.abs(Number(scenario.declaredObsSeguroUsd) - model.insuranceUsd) <= 0.5,
      },
      {
        label: 'Total Efectivo Liquidación (MXN)',
        exp: String(expectedLiquidation),
        dec: scenario.declaredTotalLiquidationMxn || '',
        ok:
          scenario.declaredTotalLiquidationMxn !== '' &&
          scenario.declaredTotalLiquidationMxn != null &&
          Math.abs(Number(scenario.declaredTotalLiquidationMxn) - expectedLiquidation) <= 5,
      },
      {
        label: 'BL / Guía de Embarque',
        exp: scenario.blNumber || '',
        dec: scenario.declaredBlNumber || '',
        ok:
          Boolean(scenario.blNumber && scenario.declaredBlNumber) &&
          cleanStr(scenario.blNumber) === cleanStr(scenario.declaredBlNumber),
      },
      {
        label: 'Contenedores (CNT #)',
        exp: scenario.containers || '',
        dec: scenario.declaredContainers || '',
        ok:
          Boolean(scenario.containers && scenario.declaredContainers) &&
          cleanCntSet(scenario.containers) === cleanCntSet(scenario.declaredContainers),
      },
      {
        label: 'Peso Bruto Total (kg)',
        exp: scenario.expectedGrossWeightKg || '',
        dec: scenario.declaredGrossWeightKg || '',
        ok:
          scenario.expectedGrossWeightKg !== '' &&
          scenario.declaredGrossWeightKg !== '' &&
          Math.abs(Number(scenario.expectedGrossWeightKg) - Number(scenario.declaredGrossWeightKg)) <= 0.01,
      },
      {
        label: 'Total de Bultos / Cajas',
        exp: scenario.expectedPackages || '',
        dec: scenario.declaredPackages || '',
        ok:
          scenario.expectedPackages !== '' &&
          scenario.declaredPackages !== '' &&
          Number(scenario.expectedPackages) === Number(scenario.declaredPackages),
      },
      {
        label: 'No. de Factura Comercial',
        exp: scenario.invoiceNumber || '',
        dec: scenario.declaredInvoiceNumber || '',
        ok:
          Boolean(scenario.invoiceNumber && scenario.declaredInvoiceNumber) &&
          cleanStr(scenario.invoiceNumber) === cleanStr(scenario.declaredInvoiceNumber),
      },
      {
        label: 'Acuse COVE',
        exp: scenario.coveNumber || '',
        dec: scenario.declaredCoveNumber || '',
        ok:
          Boolean(scenario.coveNumber && scenario.declaredCoveNumber) &&
          cleanStr(scenario.coveNumber) === cleanStr(scenario.declaredCoveNumber),
      },
      {
        label: 'Fecha de Factura',
        exp: scenario.invoiceDate || '',
        dec: scenario.declaredInvoiceDate || '',
        ok:
          Boolean(scenario.invoiceDate && scenario.declaredInvoiceDate) &&
          cleanStr(scenario.invoiceDate) === cleanStr(scenario.declaredInvoiceDate),
      },
      {
        label: 'Incoterm',
        exp: scenario.incoterm || 'FOB',
        dec: scenario.declaredIncoterm || '',
        ok:
          Boolean(scenario.incoterm && scenario.declaredIncoterm) &&
          cleanStr(scenario.incoterm) === cleanStr(scenario.declaredIncoterm),
      },
      {
        label: 'Proveedor (Razón Social)',
        exp: scenario.supplierName || '',
        dec: scenario.declaredSupplierName || '',
        ok:
          Boolean(scenario.supplierName && scenario.declaredSupplierName) &&
          cleanStr(scenario.supplierName) === cleanStr(scenario.declaredSupplierName),
      },
      {
        label: 'ID Fiscal / Tax ID Proveedor',
        exp: scenario.supplierTaxId || '',
        dec: scenario.declaredSupplierTaxId || '',
        ok:
          Boolean(scenario.supplierTaxId && scenario.declaredSupplierTaxId) &&
          cleanStr(scenario.supplierTaxId) === cleanStr(scenario.declaredSupplierTaxId),
      },
      (() => {
        const refTax = String(scenario.supplierTaxId || '').toUpperCase().trim();
        const refName = String(scenario.supplierName || '').toUpperCase().trim();
        const matched = KNOWN_SUPPLIERS.find(
          (s) =>
            (s.taxId && refTax && refTax.includes(s.taxId)) ||
            (refName && refName.length >= 4 && (refName.includes(s.shortName.toUpperCase()) || s.name.toUpperCase().includes(refName)))
        );
        const expAddr = String(scenario.supplierAddress || matched?.address || '').trim();
        const decAddr = String(scenario.declaredSupplierAddress || '').trim();
        const cmp = compareAddressByFactors(expAddr, decAddr);
        return {
          label: 'Domicilio Fiscal del Proveedor (Por Factores)',
          exp: expAddr,
          dec: decAddr,
          ok: cmp.isMatch,
          statusText:
            cmp.status === 'pending'
              ? 'Por verificar'
              : cmp.isMatch
              ? `✓ OK (${cmp.matchedCount}/${cmp.expectedCount} factores)`
              : `⚠ ${cmp.diffText}`,
        };
      })(),
      {
        label: 'Vinculación Aduanal',
        exp: scenario.expectedVinculacion || 'NO',
        dec: scenario.declaredVinculacion || '',
        ok:
          Boolean((scenario.expectedVinculacion || 'NO') && scenario.declaredVinculacion) &&
          cleanStr(scenario.expectedVinculacion || 'NO') === cleanStr(scenario.declaredVinculacion),
      },
    ];

    for (const gr of glosaRows) {
      const hasBoth = String(gr.exp ?? '').trim() !== '' && String(gr.dec ?? '').trim() !== '';
      ws.getCell(rightRow, 10).value = gr.label;
      ws.getCell(rightRow, 10).font = { bold: true, size: 9 };
      ws.getCell(rightRow, 11).value = String(gr.exp ?? '');
      ws.getCell(rightRow, 12).value = String(gr.dec ?? '');
      ws.getCell(rightRow, 13).value =
        gr.statusText || (!hasBoth ? 'Por verificar' : gr.ok ? '✓ OK' : '⚠ DIFIERE');
      ws.getCell(rightRow, 13).font = {
        bold: true,
        size: 9,
        color: { argb: !hasBoth ? 'FF64748B' : gr.ok ? 'FF065F46' : 'FF991B1B' },
      };
      if (hasBoth) {
        ws.getCell(rightRow, 13).fill = gr.ok ? okFill : errFill;
      }
      for (let c = 10; c <= 13; c++) ws.getCell(rightRow, c).border = thinBorder;
      rightRow++;
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return buffer;
}
