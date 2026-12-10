import { calculateCustomsLiquidation } from './customs-liquidation.mjs';
import { compareProformaFields } from './glosa.mjs';

const concepts = ['DTA', 'IGI', 'IVA de importación', 'PRV', 'IVA de PRV'];
const standardRates = { DTA: '8', 'IVA de importación': '16', 'IVA de PRV': '16' };
const toCents = (value) => Math.round(Number(value) * 100);

// Real 2026 CFDI concept template for new Costing / Quoter sheets (exact BSL & Terminal SAT descriptions)
export const REAL_2026_AGENCY_EXPENSE_TEMPLATE = [
  { id: 'maniobras_terminal', name: 'MANIOBRAS TERMINAL (Descarga, Entrega, Ctrl Doc, Muellaje, ISPS)', amount: '0', basis: 'cbm' },
  { id: 'entrega_vacio', name: 'ENTREGA DE CONTENEDOR VACÍO EN PATIO (CIMA/Impala/Patio)', amount: '0', basis: 'cbm' },
  { id: 'honorarios', name: 'HONORARIOS', amount: '0', basis: 'value' },
  { id: 'serv_comp', name: 'SERVICIO COMPLEMENTARIO', amount: '0', basis: 'value' },
  { id: 'val_ped', name: 'VALIDACION Y PEDIMENTO', amount: '0', basis: 'value' },
  { id: 'cove', name: 'COVE', amount: '0', basis: 'value' },
  { id: 'digitalizacion', name: 'DIGITALIZACION', amount: '0', basis: 'value' },
  { id: 'cnt', name: 'CNT', amount: '0', basis: 'value' },
];

export const DEFAULT_AGENCY_EXPENSES = [
  { id: 'recep_1', name: 'RECEP CNTR (Contenedor 1)', amount: '3714.81', basis: 'cbm' },
  { id: 'recep_2', name: 'RECEP CNTR (Contenedor 2)', amount: '3714.81', basis: 'cbm' },
  { id: 'maniobras', name: 'MANIOBRAS DESC', amount: '29279.75', basis: 'cbm' },
  { id: 'val_ped', name: 'VAL Y PED', amount: '580', basis: 'value' },
  { id: 'cnt', name: 'CNT', amount: '58', basis: 'value' },
  { id: 'ccp', name: 'CCP', amount: '754', basis: 'value' },
  { id: 'cove', name: 'COVE', amount: '580', basis: 'value' },
  { id: 'serv_comp', name: 'SERV COMPLEMENT', amount: '3480', basis: 'value' },
  { id: 'digitalizacion', name: 'DIGITALIZACION', amount: '340', basis: 'value' },
  { id: 'honorarios', name: 'HONORARIOS AGENCIA', amount: '11600', basis: 'value' },
];

// Dynamic inland freight tariffs are now configured per carrier in /dashboard/proveedores (SIN IVA).
// Keep only the manual entry here so no legacy hardcoded broker names (BSL/ENCISO) or VAT-inclusive amounts leak into UI selectors.
export const INLAND_FREIGHT_TARIFFS = [
  { id: 'manual', carrier: 'Captura Manual / Directa', destination: 'Tarifa SIN IVA', mode: 'MANUAL', amount: 0 },
];

export const PRESET_SCENARIOS = {
  'MZ26-9883-00': {
    id: 'MZ26-9883-00',
    title: 'MZ26-9883-00 · Primer Full (Op47)',
    operationRef: 'Op47',
    poNumber: 'PO-20260812-09',
    invoiceNumber: 'SN-26J133-1',
    invoiceDate: '2026-09-29',
    incoterm: 'FOB',
    blNumber: 'ONEYNB6BI3968900',
    containers: 'ONEU4822727, TCNU6894371',
    expectedGrossWeightKg: '25711',
    declaredGrossWeightKg: '9823',
    expectedPackages: '1735',
    declaredPackages: '1735',
    supplierName: 'Huzhou Shinaier Furnishing Co., Ltd',
    supplierTaxId: '91330502MA28C9083E',
    supplierAddress: 'No.11 Lingang Rd., Daixi Town, Wuxing, Huzhou, Zhejiang',
    tdcCompraGoods: '19.0067',
    tdcOceanFreight: '19',
    tdcPedimento: '18.4677',
    oceanFreightPureUsd: '10200',
    oceanCarrierChargesUsd: '160',
    forwardingFeeUsd: '0',
    inlandFreightMxn: '107500',
    inlandTariffId: 'manual',
    insuranceUsd: '110',
    includeInsuranceInCommercialCost: false,
    salePricesIncludeVat: false,
    agencyExpensesIncludeVat: false,
    dtaRatePermille: '8',
    prvMxn: '290',
    declaredPrvMxn: '330',
    ivaRatePct: '16',
    allocationMode: 'hybrid_cbm',
    lines: [
      { id: 'm180', sku: 'GL01', supplierSku: 'SN-F180-6', name: 'MESAS 1.80', category: 'MESAS', fraction: '94037003', quantity: '1209', price: '14.90', salePriceMxn: '720', igiRate: '25', unitCbm: '' },
      { id: 'm122', sku: 'GL02', supplierSku: 'SN-F122', name: 'MESAS 1.22', category: 'MESAS', fraction: '94037003', quantity: '0', price: '11.80', salePriceMxn: '520', igiRate: '25', unitCbm: '' },
      { id: 'sn76', sku: 'GL05', supplierSku: 'SN-76', name: 'MESA SN76', category: 'MESAS', fraction: '94037003', quantity: '0', price: '6.00', salePriceMxn: '280', igiRate: '25', unitCbm: '' },
      { id: 'sneg', sku: 'GL04', supplierSku: 'SN-C04-B', name: 'SILLAS NEGRAS', category: 'SILLAS', fraction: '94017999', quantity: '0', price: '6.80', salePriceMxn: '340', igiRate: '25', unitCbm: '' },
      { id: 'rf154', sku: 'GL08', supplierSku: 'RF-154', name: 'MESA RF154', category: 'MESAS', fraction: '94037003', quantity: '0', price: '27.60', salePriceMxn: '1250', igiRate: '25', unitCbm: '' },
      { id: 'm244', sku: 'GL06', supplierSku: 'SN-F244', name: 'MESA 2.44', category: 'MESAS', fraction: '94037003', quantity: '26', price: '22.00', salePriceMxn: '1050', igiRate: '25', unitCbm: '' },
      { id: 'sbla', sku: 'GL03', supplierSku: 'SN-C04', name: 'SILLAS BLANCAS', category: 'SILLAS', fraction: '94017999', quantity: '2000', price: '6.80', salePriceMxn: '320', igiRate: '25', unitCbm: '' },
      { id: 'm180b', sku: 'GL07', supplierSku: 'SN-F180-B', name: 'MESAS 1.80 BLACK', category: 'MESAS', fraction: '94037003', quantity: '0', price: '15.60', salePriceMxn: '570', igiRate: '25', unitCbm: '' },
    ],
    agencyExpenses: DEFAULT_AGENCY_EXPENSES.map((e) => ({ ...e })),
  },
  'MZ26-9883-01': {
    id: 'MZ26-9883-01',
    title: 'MZ26-9883-01 · Segundo Full (Op47)',
    operationRef: 'Op47',
    poNumber: 'PO-20260812-09',
    invoiceNumber: 'SN-26J133-1',
    invoiceDate: '2026-09-29',
    incoterm: 'FOB',
    blNumber: 'ONEYNB6BI3968900',
    containers: 'GCXU5508548, ONEU4822218',
    expectedGrossWeightKg: '26727.45',
    declaredGrossWeightKg: '26727.45',
    expectedPackages: '1869',
    declaredPackages: '1869',
    supplierName: 'Huzhou Shinaier Furnishing Co., Ltd',
    supplierTaxId: '91330502MA28C9083E',
    supplierAddress: 'No.11 Lingang Rd., Daixi Town, Wuxing, Huzhou, Zhejiang',
    tdcCompraGoods: '19.0067',
    tdcOceanFreight: '19',
    tdcPedimento: '18.4677',
    oceanFreightPureUsd: '10200',
    oceanCarrierChargesUsd: '160',
    forwardingFeeUsd: '0',
    inlandFreightMxn: '107500',
    inlandTariffId: 'manual',
    insuranceUsd: '110',
    includeInsuranceInCommercialCost: false,
    salePricesIncludeVat: false,
    agencyExpensesIncludeVat: false,
    dtaRatePermille: '8',
    prvMxn: '330',
    declaredPrvMxn: '330',
    ivaRatePct: '16',
    allocationMode: 'hybrid_cbm',
    lines: [
      { id: 'm180p', sku: 'GL10', supplierSku: 'SN-F180-P', name: 'MESAS 1.80 PREMIUM', category: 'MESAS', fraction: '94037003', quantity: '525', price: '17.50', salePriceMxn: '870', igiRate: '25', unitCbm: '' },
      { id: 'm122_2', sku: 'GL02', supplierSku: 'SN-F122', name: 'MESAS 1.22', category: 'MESAS', fraction: '94037003', quantity: '588', price: '11.80', salePriceMxn: '520', igiRate: '25', unitCbm: '' },
      { id: 'm180b_2', sku: 'GL07', supplierSku: 'SN-F180-B', name: 'MESAS 1.80 BLACK', category: 'MESAS', fraction: '94037003', quantity: '320', price: '15.60', salePriceMxn: '720', igiRate: '25', unitCbm: '' },
      { id: 'sneg_2', sku: 'GL04', supplierSku: 'SN-C04-B', name: 'SILLAS NEGRAS', category: 'SILLAS', fraction: '94017999', quantity: '0', price: '6.80', salePriceMxn: '300', igiRate: '25', unitCbm: '' },
      { id: 'm244_2', sku: 'GL06', supplierSku: 'SN-F244', name: 'MESA 2.44', category: 'MESAS', fraction: '94037003', quantity: '0', price: '22.00', salePriceMxn: '1070', igiRate: '25', unitCbm: '' },
      { id: 'm180_2', sku: 'GL01', supplierSku: 'SN-F180-6', name: 'MESA 1.80', category: 'MESAS', fraction: '94037003', quantity: '18', price: '14.90', salePriceMxn: '670', igiRate: '25', unitCbm: '' },
      { id: 'sbla_2', sku: 'GL03', supplierSku: 'SN-C04-645', name: 'SILLAS BLANCAS', category: 'SILLAS', fraction: '94017999', quantity: '2508', price: '6.45', salePriceMxn: '300', igiRate: '25', unitCbm: '' },
      { id: 'sc04b_2', sku: 'GL14', supplierSku: 'SN-C04-W', name: 'SILLAS SN-C04 BLANCA', category: 'SILLAS', fraction: '94017999', quantity: '0', price: '6.80', salePriceMxn: '720', igiRate: '25', unitCbm: '' },
    ],
    agencyExpenses: DEFAULT_AGENCY_EXPENSES.map((e) => ({ ...e })),
  },
};

export function initialPedimento() {
  return {
    exchangeRate: '',
    additionalVatBase: '',
    include: false,
    recoverVat: false,
    rows: concepts.map((concept) => ({
      concept,
      rate: standardRates[concept] ?? '',
      fixed: concept === 'PRV' ? '330' : '',
      declared: '',
    })),
  };
}

function duty(concept, baseCents, rate, unit = 100, roundingCents = 100) {
  if (baseCents == null || rate === '') return null;
  return calculateCustomsLiquidation([
    {
      concept,
      baseCents,
      rate: { numerator: Math.round(Number(rate) * 10000), denominator: unit * 10000 },
      roundingCents,
    },
  ]).totalCents;
}

export function reviewPedimento(values, products, charges) {
  const goodsUsd = products?.reduce((sum, product) => sum + product.valueUsd, 0) ?? null;
  const exchangeRate = Number(values.exchangeRate);
  const incrementablesUsd = charges
    .filter(({ incrementable, amount }) => incrementable && amount)
    .reduce(
      (sum, { currency, amount }) =>
        sum + (currency === 'USD' ? Number(amount) : Number(amount) / exchangeRate),
      0
    );
  const customsValue =
    goodsUsd > 0 && exchangeRate > 0 && Number.isFinite(incrementablesUsd)
      ? toCents((goodsUsd + incrementablesUsd) * exchangeRate)
      : null;
  try {
    const [dta, , iva, prv, prvVat] = values.rows;
    const dtaPrecise = duty('DTA', customsValue, dta.rate, 1000, 1);
    let cumulativeUsd = 0;
    let assignedBase = 0;
    const items =
      customsValue == null
        ? []
        : products
            .filter(({ valueUsd }) => valueUsd > 0)
            .map((product) => {
              cumulativeUsd += product.valueUsd;
              const cumulativeBase = Math.round((customsValue * cumulativeUsd) / goodsUsd);
              const base = cumulativeBase - assignedBase;
              assignedBase = cumulativeBase;
              return { ...product, base, tax: duty('IGI', base, product.igiRate, 100, 1) };
            });
    const igi =
      items.length && items.every(({ tax }) => tax != null)
        ? items.reduce((sum, { tax }) => sum + tax, 0)
        : null;
    const ivaBase =
      igi == null || dtaPrecise == null
        ? null
        : customsValue + igi + dtaPrecise + toCents(values.additionalVatBase);
    let accumulatedCustomsBase = 0;
    let assignedVatAdditions = 0;
    const ivaAmount =
      ivaBase == null || iva.rate === ''
        ? null
        : items.reduce((sum, item) => {
            accumulatedCustomsBase += item.base;
            const vatAdditions = Math.round(
              ((ivaBase - customsValue - igi) * accumulatedCustomsBase) / customsValue
            );
            const itemVatBase = item.base + item.tax + vatAdditions - assignedVatAdditions;
            assignedVatAdditions = vatAdditions;
            return sum + duty('IVA de importación', itemVatBase, iva.rate);
          }, 0);
    const prvAmount = prv.fixed === '' ? null : toCents(prv.fixed);
    const bases = [customsValue, customsValue, ivaBase, null, prvAmount];
    const expected = [
      duty('DTA', customsValue, dta.rate, 1000),
      igi == null ? null : Math.round(igi / 100) * 100,
      ivaAmount,
      prvAmount,
      duty('IVA de PRV', prvAmount, prvVat.rate),
    ];
    const rows = values.rows.map((row, index) => ({
      ...row,
      base: bases[index],
      expected: expected[index],
      declared: row.declared === '' ? null : toCents(row.declared),
    }));
    const compared = compareProformaFields(rows);
    const total = rows.every(({ expected: exp }) => exp != null)
      ? calculateCustomsLiquidation(
          rows.map(({ concept, expected: exp }) => ({ concept, fixedCents: exp }))
        ).totalCents
      : null;
    const recoverable = values.recoverVat && total != null ? rows[2].expected + rows[4].expected : 0;
    return { customsValue, goodsUsd, incrementablesUsd, items, rows: compared, total, recoverable };
  } catch {
    return {
      customsValue,
      goodsUsd,
      incrementablesUsd,
      items: [],
      rows: [],
      total: null,
      recoverable: 0,
      error: true,
    };
  }
}

export function inferProductFamily(name = '', rawCategory = '') {
  const cat = String(rawCategory || '').toUpperCase().trim();
  if (cat && cat !== 'GENERAL' && cat !== 'SIN CATEGORÍA' && cat !== 'SIN CATEGORIA') {
    return cat;
  }
  const text = `${cat} ${String(name || '').toUpperCase()}`;
  if (text.includes('TOLDO') || text.includes('CARPA')) return 'TOLDOS';
  if (text.includes('LAMBRIN EXT') || text.includes('LAMBRÍN EXT')) return 'LAMBRÍN EXTERIOR';
  if (text.includes('LAMBRIN') || text.includes('LAMBRÍN') || text.includes('WPC')) return 'LAMBRÍN';
  if (text.includes('ANGULO') || text.includes('ÁNGULO') || text.includes('ESQUINERO')) return 'ÁNGULO';
  if (text.includes('CABINA')) return 'CABINAS PLEGABLES';
  if (text.includes('MARMOL') || text.includes('MÁRMOL')) return 'MÁRMOL PVC';
  if (text.includes('PIEDRA')) return 'PIEDRA FLEXIBLE';
  if (text.includes('CLADDING') || text.includes('WALL')) return 'WALL CLADDING';
  if (text.includes('SILLA') || text.includes('BANCA') || text.includes('BANCO')) return 'SILLAS';
  if (text.includes('MESA')) return 'MESAS';
  return 'MERCANCÍA GENERAL';
}

// Computes the full dual-panel Excel workbook model (Left: Commercial Landed Cost & Margin; Right: Revisión Pedimento + Agency Expenses)
export function calculateExcelWorkbookModel(scenario) {
  const tdcGoods = Number(scenario.tdcCompraGoods) || 0;
  const tdcOcean = Number(scenario.tdcOceanFreight) || tdcGoods || 0;
  const tdcPedimento = Number(scenario.tdcPedimento) || 0;

  const oceanPureUsd = Number(scenario.oceanFreightPureUsd) || 0;
  const oceanCarrierUsd = Number(scenario.oceanCarrierChargesUsd) || 0;
  const oceanTotalUsd = oceanPureUsd + oceanCarrierUsd;
  const oceanTotalMxn = oceanTotalUsd * tdcOcean;

  const forwardingFeeUsd = Number(scenario.forwardingFeeUsd) || 0;
  const forwardingFeeMxn = forwardingFeeUsd * tdcOcean;
  const inlandFreightMxn = Number(scenario.inlandFreightMxn) || 0;
  const insuranceUsd = Number(scenario.insuranceUsd) || 0;
  const includeInsuranceInCommercialCost = scenario.includeInsuranceInCommercialCost !== false;
  const insuranceCommercialMxn = includeInsuranceInCommercialCost ? insuranceUsd * tdcOcean : 0;

  const dtaRate = (Number(scenario.dtaRatePermille) || 8) / 1000;
  const prvMxn = Number(scenario.prvMxn) || 0;
  const ivaRate = (Number(scenario.ivaRatePct) || 16) / 100;
  // NIF C-4 / IAS 2 defaults for real operations (legacy Op47 presets explicitly pass false for historical Excel parity)
  const salePricesIncludeVat = scenario.salePricesIncludeVat !== false;
  const agencyExpensesIncludeVat = scenario.agencyExpensesIncludeVat !== false;

  const rawLines = (scenario.lines || []).map((line) => {
    const qty = Math.max(0, parseInt(line.quantity, 10) || 0);
    const unitPriceUsd = Math.max(0, Number(line.price) || 0);
    const totalUsd = qty * unitPriceUsd;
    const totalMxn = totalUsd * tdcGoods;
    const salePriceMxn = Math.max(0, Number(line.salePriceMxn) || 0);
    const hasIgi =
      line.igiRate !== '' && line.igiRate != null && Number.isFinite(Number(line.igiRate)) && Number(line.igiRate) >= 0;
    const igiRatePct = hasIgi ? Number(line.igiRate) : 0;
    const igiDecimal = igiRatePct / 100;
    const fraction = String(line.fraction || line.tariff_fraction || '').trim();
    const unitCbm = Number(line.unitCbm) > 0 ? Number(line.unitCbm) : 0;
    const totalCbm = qty * unitCbm;
    return {
      ...line,
      fraction,
      hasIgi,
      qty,
      unitPriceUsd,
      totalUsd,
      totalMxn,
      salePriceMxn,
      igiRate: hasIgi ? String(line.igiRate) : '',
      igiDecimal,
      igiRatePct,
      unitCbm: line.unitCbm ?? '',
      unitCbmNum: unitCbm,
      totalCbm,
    };
  });

  const totalGoodsUsd = rawLines.reduce((s, l) => s + l.totalUsd, 0);
  const totalGoodsMxn = totalGoodsUsd * tdcGoods;
  const totalUnits = rawLines.reduce((s, l) => s + l.qty, 0);
  const totalCbm = rawLines.reduce((s, l) => s + l.totalCbm, 0);

  // Helper to resolve the display family/category of a line dynamically (never hardcodes MESAS/SILLAS for other products)
  const getLineFamily = (l) => {
    const explicit = String(l.category || '').toUpperCase().trim();
    const inferred = inferProductFamily(l.name, '');
    // If the line was tagged 'MESAS' by legacy default but its name is clearly another product (e.g. Toldo, Lambrín), use inferred
    if ((!explicit || explicit === 'MESAS') && inferred !== 'MESAS' && inferred !== 'MERCANCÍA GENERAL') {
      return inferred;
    }
    return explicit || inferred;
  };

  // Helper to classify a line as SILLAS vs MESAS for legacy properties
  const isMesaLine = (l) => getLineFamily(l) === 'MESAS';

  // Category totals in USD for the Pedimento header (MESAS vs SILLAS legacy + dynamic categoryGroups)
  const mesasUsd = rawLines
    .filter((l) => isMesaLine(l))
    .reduce((s, l) => s + l.totalUsd, 0);
  const sillasUsd = rawLines
    .filter((l) => getLineFamily(l) === 'SILLAS')
    .reduce((s, l) => s + l.totalUsd, 0);

  // Pedimento values at TDC Pedimento
  const fletePedimentoMxn = oceanPureUsd * tdcPedimento;
  const mesasPedimentoMxn = mesasUsd * tdcPedimento;
  const sillasPedimentoMxn = sillasUsd * tdcPedimento;
  const otrosIncrPedimentoMxn = insuranceUsd * tdcPedimento;
  const valorDolaresPedimento = totalGoodsUsd + oceanPureUsd + insuranceUsd;
  const valorComercialPedimentoMxn = totalGoodsUsd * tdcPedimento;
  const valorAduanaMxn = valorDolaresPedimento * tdcPedimento;

  // Per-line customs value and direct IGI
  const linesWithCustoms = rawLines.map((l) => {
    const family = getLineFamily(l);
    const valueShare = totalGoodsUsd > 0 && l.qty > 0 ? l.totalUsd / totalGoodsUsd : 0;
    const commercialPedimentoMxn = l.totalUsd * tdcPedimento;
    const incrementablesPedimentoMxn = (fletePedimentoMxn + otrosIncrPedimentoMxn) * valueShare;
    const customsValueMxn = valorAduanaMxn * valueShare;
    const directIgiMxn = customsValueMxn * l.igiDecimal;
    return {
      ...l,
      category: family,
      valueShare,
      commercialPedimentoMxn,
      incrementablesPedimentoMxn,
      customsValueMxn,
      directIgiMxn,
    };
  });

  // Dynamic grouping by active product family (MESAS, SILLAS, TOLDOS, LAMBRÍN, ÁNGULO, CABINAS PLEGABLES, MÁRMOL PVC, PIEDRA FLEXIBLE, WALL CLADDING, etc.)
  const groupMap = new Map();
  for (const line of linesWithCustoms) {
    if (line.qty <= 0) continue;
    const key = line.category || 'MERCANCÍA';
    const current = groupMap.get(key) || {
      category: key,
      skus: [],
      units: 0,
      totalUsd: 0,
      commercialPedimentoMxn: 0,
      customsValueMxn: 0,
      igiMxn: 0,
    };
    if (line.sku && !current.skus.includes(line.sku)) {
      current.skus.push(line.sku);
    }
    current.units += line.qty;
    current.totalUsd += line.totalUsd;
    current.commercialPedimentoMxn += line.commercialPedimentoMxn;
    current.customsValueMxn += line.customsValueMxn;
    current.igiMxn += line.directIgiMxn;
    groupMap.set(key, current);
  }
  const categoryGroups = Array.from(groupMap.values());

  const sillaCustomsTotalMxn = linesWithCustoms
    .filter((l) => l.category === 'SILLAS')
    .reduce((s, l) => s + l.customsValueMxn, 0);
  const mesaCustomsTotalMxn = linesWithCustoms
    .filter((l) => l.category === 'MESAS')
    .reduce((s, l) => s + l.customsValueMxn, 0);

  const igiMesasMxn = linesWithCustoms
    .filter((l) => l.category === 'MESAS')
    .reduce((s, l) => s + l.directIgiMxn, 0);
  const igiSillasMxn = linesWithCustoms
    .filter((l) => l.category === 'SILLAS')
    .reduce((s, l) => s + l.directIgiMxn, 0);
  const totalIgiMxn = linesWithCustoms.reduce((s, l) => s + l.directIgiMxn, 0);

  const dtaMxn = valorAduanaMxn * dtaRate;
  const effectivePrvMxn = valorAduanaMxn > 0 || totalGoodsUsd > 0 ? prvMxn : 0;
  const ivaPrvMxn = effectivePrvMxn * ivaRate;
  const ivaImportacionMxn = (valorAduanaMxn + dtaMxn + totalIgiMxn) * ivaRate;

  const agencyExpenses = (scenario.agencyExpenses || DEFAULT_AGENCY_EXPENSES).map((e) => {
    const grossNum = Math.max(0, Number(e.amount) || 0);
    const netSinIvaNum = agencyExpensesIncludeVat && ivaRate > 0 ? grossNum / (1 + ivaRate) : grossNum;
    const vatNum = grossNum - netSinIvaNum;
    return {
      ...e,
      amountNum: grossNum,
      netSinIvaNum,
      vatNum,
    };
  });
  const totalAgencyExpensesMxn = agencyExpenses.reduce((s, e) => s + e.amountNum, 0);
  const totalAgencyNetSinIvaMxn = agencyExpenses.reduce((s, e) => s + e.netSinIvaNum, 0);
  const agencyVatMxn = totalAgencyExpensesMxn - totalAgencyNetSinIvaMxn;
  const agencyCbmExpensesMxn = agencyExpenses
    .filter((e) => e.basis === 'cbm')
    .reduce((s, e) => s + e.netSinIvaNum, 0);
  const agencyValueExpensesMxn = totalAgencyNetSinIvaMxn - agencyCbmExpensesMxn;

  const totalContributionsMxn = dtaMxn + effectivePrvMxn + ivaPrvMxn + totalIgiMxn + ivaImportacionMxn;
  const totalRevisionPedimentoMxn = totalContributionsMxn + totalAgencyExpensesMxn;
  const customsRecoverableVatMxn = ivaImportacionMxn + ivaPrvMxn;
  const inlandVatMxn = inlandFreightMxn * ivaRate;
  const totalRecoverableVatMxn = customsRecoverableVatMxn + agencyVatMxn;
  const totalOperationInputVatMxn = totalRecoverableVatMxn + inlandVatMxn;

  // Under NIF C-4 / IAS 2: Landed Cost excludes ALL recoverable VAT (IVA Importación, IVA PRV, and IVA inside Agency Expenses)
  const importNetForCostingMxn = totalRevisionPedimentoMxn - totalRecoverableVatMxn;

  const totalLandedCostMxn =
    totalGoodsMxn +
    oceanTotalMxn +
    forwardingFeeMxn +
    insuranceCommercialMxn +
    inlandFreightMxn +
    importNetForCostingMxn;
  // Treasury Cash Outlay (Fondeo en Banco): includes recoverable VAT disbursed on customs, agency, and inland freight
  const totalCashOutlayMxn = totalLandedCostMxn + totalOperationInputVatMxn;

  // Check if CBM allocation can be used for freight/port pools
  const activeLines = linesWithCustoms.filter((l) => l.qty > 0);
  const cbmPendingSkus = activeLines
    .filter((l) => !(l.unitCbmNum > 0))
    .map((l) => l.sku || l.name);
  const igiPendingSkus = activeLines
    .filter((l) => !l.hasIgi)
    .map((l) => l.sku || l.name);
  const fractionPendingSkus = activeLines
    .filter((l) => !l.fraction)
    .map((l) => l.sku || l.name);
  const allocationMode = scenario.allocationMode || 'hybrid_cbm';
  const usedCbmAllocation =
    allocationMode === 'hybrid_cbm' && activeLines.length > 0 && cbmPendingSkus.length === 0;
  const useDirectIgi = allocationMode !== 'value_only';

  // Cost pools for per-SKU CXU
  const freightAndPortPoolMxn =
    oceanTotalMxn + forwardingFeeMxn + inlandFreightMxn + (usedCbmAllocation ? agencyCbmExpensesMxn : 0);
  const generalValuePoolMxn =
    insuranceCommercialMxn +
    dtaMxn +
    effectivePrvMxn +
    (usedCbmAllocation ? agencyValueExpensesMxn : totalAgencyNetSinIvaMxn) +
    (useDirectIgi ? 0 : totalIgiMxn);

  const computedLines = linesWithCustoms.map((l) => {
    const salePriceGrossMxn = l.salePriceMxn;
    const salePriceNetMxn =
      salePricesIncludeVat && ivaRate > 0 ? salePriceGrossMxn / (1 + ivaRate) : salePriceGrossMxn;
    if (l.qty <= 0 || totalGoodsUsd <= 0) {
      return {
        ...l,
        salePriceGrossMxn,
        salePriceNetMxn,
        cbmShare: 0,
        allocatedFreightMxn: 0,
        allocatedGeneralMxn: 0,
        allocatedIgiMxn: 0,
        totalLineLandedMxn: 0,
        cxuMxn: null,
        cxuClassicValueMxn: null,
        totalSaleGrossMxn: 0,
        totalSaleMxn: 0,
        saleVatMxn: 0,
        unitProfitMxn: null,
        marginPct: null,
      };
    }

    const cbmShare = usedCbmAllocation && totalCbm > 0 ? l.totalCbm / totalCbm : l.valueShare;
    const allocatedFreightMxn = freightAndPortPoolMxn * cbmShare;
    const allocatedGeneralMxn = generalValuePoolMxn * l.valueShare;
    const allocatedIgiMxn = useDirectIgi ? l.directIgiMxn : 0;

    const totalLineLandedMxn =
      l.totalMxn + allocatedFreightMxn + allocatedGeneralMxn + allocatedIgiMxn;
    const cxuMxn = totalLineLandedMxn / l.qty;

    // Classic 100% value-based CXU (exact Excel C18 * % / QTY) for instant comparison
    const cxuClassicValueMxn = (totalLandedCostMxn * l.valueShare) / l.qty;

    const totalSaleGrossMxn = l.qty * salePriceGrossMxn;
    const totalSaleMxn = l.qty * salePriceNetMxn;
    const saleVatMxn = totalSaleGrossMxn - totalSaleMxn;
    const unitProfitMxn = salePriceNetMxn > 0 ? salePriceNetMxn - cxuMxn : null;
    const marginPct =
      salePriceNetMxn > 0 && unitProfitMxn != null ? (unitProfitMxn / salePriceNetMxn) * 100 : null;

    return {
      ...l,
      salePriceGrossMxn,
      salePriceNetMxn,
      cbmShare,
      allocatedFreightMxn,
      allocatedGeneralMxn,
      allocatedIgiMxn,
      totalLineLandedMxn,
      cxuMxn,
      cxuClassicValueMxn,
      totalSaleGrossMxn,
      totalSaleMxn,
      saleVatMxn,
      unitProfitMxn,
      marginPct,
    };
  });

  const totalSaleGrossMxn = computedLines.reduce((s, l) => s + l.totalSaleGrossMxn, 0);
  const totalSaleMxn = computedLines.reduce((s, l) => s + l.totalSaleMxn, 0);
  const totalSaleVatMxn = totalSaleGrossMxn - totalSaleMxn;
  const grossProfitMxn = totalSaleMxn - totalLandedCostMxn;
  const overallMarginPct = totalSaleMxn > 0 ? (grossProfitMxn / totalSaleMxn) * 100 : 0;
  const netVatBalanceMxn = totalSaleVatMxn - totalOperationInputVatMxn;

  return {
    tdcGoods,
    tdcOcean,
    tdcPedimento,
    totalUnits,
    totalCbm,
    usedCbmAllocation,
    useDirectIgi,
    cbmPendingSkus,
    igiPendingSkus,
    fractionPendingSkus,
    // Left panel: Commercial summary
    totalGoodsUsd,
    totalGoodsMxn,
    oceanPureUsd,
    oceanCarrierUsd,
    oceanTotalUsd,
    oceanTotalMxn,
    forwardingFeeUsd,
    forwardingFeeMxn,
    includeInsuranceInCommercialCost,
    insuranceCommercialMxn,
    inlandFreightMxn,
    importNetForCostingMxn,
    totalLandedCostMxn,
    salePricesIncludeVat,
    agencyExpensesIncludeVat,
    customsRecoverableVatMxn,
    agencyVatMxn,
    totalAgencyNetSinIvaMxn,
    inlandVatMxn,
    totalRecoverableVatMxn,
    totalOperationInputVatMxn,
    totalCashOutlayMxn,
    totalSaleGrossMxn,
    totalSaleMxn,
    totalSaleVatMxn,
    netVatBalanceMxn,
    grossProfitMxn,
    overallMarginPct,
    // Right panel: Revisión Pedimento
    categoryGroups,
    fletePedimentoMxn,
    mesasUsd,
    mesasPedimentoMxn,
    sillasUsd,
    sillasPedimentoMxn,
    insuranceUsd,
    otrosIncrPedimentoMxn,
    valorDolaresPedimento,
    valorComercialPedimentoMxn,
    valorAduanaMxn,
    sillaCustomsTotalMxn,
    mesaCustomsTotalMxn,
    dtaMxn,
    prvMxn: effectivePrvMxn,
    ivaPrvMxn,
    igiMesasMxn,
    igiSillasMxn,
    totalIgiMxn,
    ivaImportacionMxn,
    totalContributionsMxn,
    agencyExpenses,
    totalAgencyExpensesMxn,
    totalRevisionPedimentoMxn,
    lines: computedLines,
  };
}
