import ExcelJS from 'exceljs';
import {
  extractShipmentsFromPO,
  extractSupplierContract,
  computePoFulfillmentSummary,
  computeCrossPoOutboundShipments,
  buildConsolidatedPoItems,
  classifyPoDocumentationStatus,
  getDefaultImporterProfile,
} from './operation-ambiente.mjs';

export const CONTAINER_TYPES = ['40HQ', '40NOR', '40GP', '20GP'];

export const DEFAULT_CONTAINER_SPECS = {
  '40HQ': { grossWeightKg: 13000, cbm: 68 },
  '40NOR': { grossWeightKg: 13000, cbm: 58 },
  '40GP': { grossWeightKg: 12000, cbm: 58 },
  '20GP': { grossWeightKg: 9500, cbm: 28 },
};

const KNOWN_CHINESE_NAMES = [
  { match: /SHINAIER|HUZHOU/i, chineseName: '湖州诗奈尔家居有限公司' },
];

export function stripAccentsUpper(str = '') {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

export function normalizeDestinationPort(poOrPort = '', destinationCode = '') {
  const rawPort =
    typeof poOrPort === 'object' && poOrPort !== null
      ? poOrPort.destination_port || ''
      : poOrPort || '';
  const rawCode =
    typeof poOrPort === 'object' && poOrPort !== null
      ? poOrPort.destination_code || destinationCode || ''
      : destinationCode || '';

  const pNorm = stripAccentsUpper(rawPort);
  const cNorm = stripAccentsUpper(rawCode);

  if (pNorm.includes('LAZARO') || pNorm.includes('LZC') || ['TL', 'MRO', 'QRO'].includes(cNorm)) {
    return 'LÁZARO CÁRDENAS';
  }
  if (pNorm.includes('MANZANILLO') || pNorm.includes('MZO') || cNorm === 'SLW') {
    return 'MANZANILLO';
  }
  if (pNorm.includes('ALTAMIRA') || pNorm.includes('ALT') || cNorm === 'ALT') {
    return 'ALTAMIRA';
  }
  if (pNorm.includes('VERACRUZ') || cNorm === 'VER') {
    return 'VERACRUZ';
  }
  return String(rawPort || '').trim().toUpperCase() || 'MANZANILLO';
}

export function areSameDestinationPort(portA = '', portB = '') {
  return stripAccentsUpper(normalizeDestinationPort(portA)) ===
    stripAccentsUpper(normalizeDestinationPort(portB));
}

export function inferSupplierChineseName(supplier = {}) {
  const contractMeta = extractSupplierContract(supplier);
  if (contractMeta?.chineseName && String(contractMeta.chineseName).trim()) {
    return String(contractMeta.chineseName).trim();
  }
  const hay = `${supplier?.company_name || ''} ${supplier?.short_name || ''} ${supplier?.name || ''}`;
  for (const entry of KNOWN_CHINESE_NAMES) {
    if (entry.match.test(hay)) return entry.chineseName;
  }
  return '';
}

/**
 * Exact factory carton packing rules:
 * - Chairs SN-C04 / CN04 (GL03, GL14): 4 pcs / carton
 * - Chairs SN-C17 / C17 (GL17, GL22, GL23): 6 pcs / carton
 * - Tables & general items: 1 pc / carton
 */
export function getUnitsPerCarton({ greenlandSku = '', supplierSku = '', productName = '' } = {}) {
  const g = stripAccentsUpper(greenlandSku);
  const s = stripAccentsUpper(supplierSku);
  const n = stripAccentsUpper(productName);

  if (
    g === 'GL17' ||
    g === 'GL22' ||
    g === 'GL23' ||
    /\bC17\b|SN-?C17/.test(s) ||
    /\bC17\b|RAT[AÁ]N/.test(n)
  ) {
    return 6;
  }
  if (
    g === 'GL03' ||
    g === 'GL14' ||
    /\bC04\b|\bCN04\b|SN-?C04/.test(s) ||
    (n.includes('SILLA') && !n.includes('C17') && !n.includes('RAT'))
  ) {
    return 4;
  }
  return 1;
}

export function estimateCartonsForQuantity(qty, skuInfo = {}) {
  const q = Math.max(0, Number(qty) || 0);
  if (q <= 0) return 0;
  const perCtn = getUnitsPerCarton(skuInfo);
  return Math.ceil(q / perCtn);
}

/**
 * Suggests real HBL English Goods Descriptions & China HS Codes from PO items.
 */
export function inferBookingGoodsAndHsCodes(items = []) {
  const descLines = new Set();
  const hsCodes = new Set();

  let has6ftWhite = false;
  let has6ftDark = false;
  let hasChairWhite = false;
  let hasChairBlack = false;
  let hasChairRattan = false;
  const genericDescriptions = new Set();

  for (const it of items || []) {
    const g = stripAccentsUpper(it.greenlandSku || it.products?.sku || it.sku || '');
    const s = stripAccentsUpper(it.factorySku || it.supplier_sku || '');
    const name = stripAccentsUpper(it.description || it.products?.name || it.name || '');

    const isChair =
      ['GL03', 'GL14', 'GL17', 'GL22', 'GL23'].includes(g) ||
      /C04|CN04|C17/.test(s) ||
      name.includes('SILLA') ||
      name.includes('CHAIR');

    if (isChair) {
      hsCodes.add('9401809099');
      if (g === 'GL14' || g === 'GL23' || name.includes('BLACK') || name.includes('NEGR') || s.includes('BLACK')) {
        hasChairBlack = true;
      } else if (g === 'GL17' || name.includes('RATAN') || name.includes('RATTAN')) {
        hasChairRattan = true;
      } else {
        hasChairWhite = true;
      }
      continue;
    }

    const is6ft =
      ['GL01', 'GL04', 'GL09', 'GL15', 'GL16'].includes(g) ||
      /F180/.test(s) ||
      name.includes('1.80') ||
      name.includes('6FT');
    if (is6ft) {
      hsCodes.add('9403700000');
      if (g === 'GL04' || g === 'GL16' || name.includes('BLACK') || name.includes('NEGR') || name.includes('RATAN') || name.includes('BROWN') || name.includes('CAFE')) {
        has6ftDark = true;
      } else {
        has6ftWhite = true;
      }
      continue;
    }

    const is8ft = g === 'GL06' || /F244/.test(s) || name.includes('2.44') || name.includes('8FT');
    if (is8ft) {
      hsCodes.add('9403700000');
      descLines.add('8FT FOLD IN HALF TABLE WHITE');
      continue;
    }

    const is4ft = g === 'GL02' || /F122/.test(s) || name.includes('1.22') || name.includes('4FT');
    if (is4ft) {
      hsCodes.add('9403700000');
      descLines.add('4FT FOLD IN HALF TABLE WHITE');
      continue;
    }

    const isSquare = g === 'GL05' || /F86/.test(s) || name.includes('86') || name.includes('SQUARE');
    if (isSquare) {
      hsCodes.add('9403700000');
      descLines.add('SQUARE FOLD IN HALF TABLE');
      continue;
    }

    const isPersonal = g === 'GL19' || /SN-?76/.test(s) || name.includes('PERSONAL') || name.includes('76');
    if (isPersonal) {
      hsCodes.add('9403700000');
      descLines.add('PERSONAL TABLE');
      continue;
    }

    // Generic non-Shinaier product (e.g. canopies, tents, grills, furniture)
    if (name.includes('CARPA') || name.includes('TENT') || name.includes('TOLDO') || name.includes('CANOPY')) {
      hsCodes.add('6306220090');
      genericDescriptions.add('FOLDING CANOPY TENT');
    } else if (name.includes('MESA') || name.includes('TABLE')) {
      hsCodes.add('9403700000');
      genericDescriptions.add(name);
    } else if (name) {
      genericDescriptions.add(name);
    }
  }

  const orderedDesc = [];
  if (has6ftWhite && has6ftDark) {
    orderedDesc.push('6FT FOLD IN HALF TABLE WHITE AND DARK BROWN');
  } else if (has6ftWhite) {
    orderedDesc.push('6FT FOLD IN HALF TABLE WHITE');
  } else if (has6ftDark) {
    orderedDesc.push('6FT FOLD IN HALF TABLE DARK BROWN / BLACK');
  }
  for (const line of [
    '8FT FOLD IN HALF TABLE WHITE',
    '4FT FOLD IN HALF TABLE WHITE',
    'SQUARE FOLD IN HALF TABLE',
    'PERSONAL TABLE',
  ]) {
    if (descLines.has(line)) orderedDesc.push(line);
  }
  if (hasChairWhite && hasChairBlack) {
    orderedDesc.push('FOLDING CHAIR WHITE AND BLACK');
  } else if (hasChairBlack && hasChairRattan) {
    orderedDesc.push('FOLDING CHAIR RATTAN AND BLACK');
  } else if (hasChairWhite) {
    orderedDesc.push('FOLDING CHAIR WHITE');
  } else if (hasChairBlack) {
    orderedDesc.push('FOLDING CHAIR BLACK');
  } else if (hasChairRattan) {
    orderedDesc.push('FOLDING CHAIR RATTAN');
  }
  for (const gDesc of genericDescriptions) {
    if (!orderedDesc.includes(gDesc)) orderedDesc.push(gDesc);
  }

  return {
    descriptionOfGoods: orderedDesc.join('\n') || 'FOLDING FURNITURE',
    hsCodes: Array.from(hsCodes).join('\n') || '9403700000',
  };
}

function addDaysToIsoDate(isoDateStr, days) {
  if (!isoDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDateStr).trim())) return '';
  const [y, m, d] = String(isoDateStr).trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Calculates HYT Forwarder operational milestones from Cargo Ready Date:
 * - Target ETD: Ready Date + 7 days
 * - Earliest Empty Container Pickup: ETD - 7 days (= Ready Date)
 * - CUT SI (Shipping Instructions deadline): ETD - 4 days
 * - CUT OFF (China Customs deadline): ETD - 2 days
 */
export function computeHytMilestones(readyDateIso = '') {
  const clean = String(readyDateIso || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return {
      readyDate: '',
      targetEtd: '',
      earliestEmptyPickup: '',
      cutSi: '',
      cutOff: '',
    };
  }
  const targetEtd = addDaysToIsoDate(clean, 7);
  return {
    readyDate: clean,
    targetEtd,
    earliestEmptyPickup: addDaysToIsoDate(targetEtd, -7),
    cutSi: addDaysToIsoDate(targetEtd, -4),
    cutOff: addDaysToIsoDate(targetEtd, -2),
  };
}

export function countPlannedContainersForPo(po = {}) {
  const items = Array.isArray(po?.items) ? po.items : [];
  const named = new Set(
    items.map((it) => String(it?.container_name || '').trim()).filter(Boolean)
  );
  if (named.size > 0) return named.size;
  const totalCbm = items.reduce(
    (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.products?.unit_cbm) || 0),
    0
  );
  if (totalCbm > 0) return Math.max(1, Math.round(totalCbm / 68));
  return 1;
}

/**
 * Builds an auto-filled, price-free Booking Form draft from 1 or more POs sharing the same destination port.
 */
export function buildBookingDraftFromPos({
  selectedPos = [],
  supplier = null,
  importerProfile = null,
  supplierSkuMappings = [],
  supplierPorts = [],
  containerType = '40HQ',
  readyDate = '',
  workingNo = '',
} = {}) {
  const pos = (Array.isArray(selectedPos) ? selectedPos : []).filter(Boolean);
  if (pos.length === 0) {
    return { ok: false, error: 'Select at least one Purchase Order for booking.' };
  }

  const normalizedPorts = pos.map((po) => normalizeDestinationPort(po));
  const primaryPort = normalizedPorts[0];
  const hasMixedPorts = normalizedPorts.some((p) => !areSameDestinationPort(p, primaryPort));
  if (hasMixedPorts) {
    return {
      ok: false,
      code: 'MIXED_DESTINATION_PORTS',
      error: `All Purchase Orders in a single Booking Request must share the same destination port (${primaryPort}).`,
    };
  }

  const imp = getDefaultImporterProfile(importerProfile || {});
  const siCfg = imp.shippingInstructionsConfig || {};
  const safeType = CONTAINER_TYPES.includes(containerType) ? containerType : '40HQ';
  const specs = DEFAULT_CONTAINER_SPECS[safeType] || DEFAULT_CONTAINER_SPECS['40HQ'];

  const skuByProductId = new Map(
    (supplierSkuMappings || []).map((m) => [String(m.product_id), m])
  );

  // Build clean cargo breakdown WITHOUT ANY USD PRICES!
  const cargoBreakdownRows = [];
  let totalPlannedContainers = 0;
  let totalCartons = 0;
  let totalUnits = 0;
  let computedCatalogCbm = 0;
  let allHaveCatalogCbm = true;

  for (const po of pos) {
    totalPlannedContainers += countPlannedContainersForPo(po);
    const poPort = normalizeDestinationPort(po);
    for (const it of po.items || []) {
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qty <= 0) continue;
      const mapRow = skuByProductId.get(String(it.product_id));
      const factorySku = mapRow?.supplier_sku || it.supplier_sku || '';
      const greenlandSku = it.products?.sku || it.sku || '';
      const description = it.products?.name || it.name || '';
      const unitsPerCarton = getUnitsPerCarton({
        greenlandSku,
        supplierSku: factorySku,
        productName: description,
      });
      const estimatedCartons = estimateCartonsForQuantity(qty, {
        greenlandSku,
        supplierSku: factorySku,
        productName: description,
      });
      const unitCbm = Number(it.products?.unit_cbm || 0);
      if (unitCbm > 0) {
        computedCatalogCbm += qty * unitCbm;
      } else {
        allHaveCatalogCbm = false;
      }

      totalUnits += qty;
      totalCartons += estimatedCartons;

      cargoBreakdownRows.push({
        poId: String(po.id),
        poNumber: po.po_number || '',
        containerGroup: it.container_name || 'Container 1',
        departureDate: it.departure_date || '',
        factorySku: factorySku || '—',
        greenlandSku: greenlandSku || '—',
        description: description || '—',
        quantity: qty,
        unitsPerCarton,
        estimatedCartons,
        destinationCode: po.destination_code || '',
        destinationPort: poPort,
      });
    }
  }

  const containerCount = Math.max(1, totalPlannedContainers);
  const grossWeightKg = Math.round(specs.grossWeightKg * containerCount);
  const measurementCbm =
    allHaveCatalogCbm && computedCatalogCbm > 0
      ? Math.round(computedCatalogCbm * 100) / 100
      : Math.round(specs.cbm * containerCount);

  const { descriptionOfGoods, hsCodes } = inferBookingGoodsAndHsCodes(cargoBreakdownRows);

  const defaultPol =
    (Array.isArray(supplierPorts) && supplierPorts.length > 0 && supplierPorts[0]) ||
    siCfg.defaultPortOfLoading ||
    'NINGBO';

  const consigneeBlock = [
    imp.name || 'GREENLAND PRODUCTS, S.A. DE C.V.',
    `ADDRESS: ${imp.address || ''}`,
    `TAX ID: ${imp.rfc || 'GPR230911971'}`,
    `CONTACT: ${String(imp.legalRepName || 'ALAIN A. RAMOS CERVANTES').toUpperCase()}`,
    `TEL: ${imp.phone || '(844) 105 8692'}`,
    `EMAIL: ${imp.email || 'alain.ramos@greenland-products.com.mx'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const shipperName = supplier?.company_name || supplier?.name || supplier?.short_name || '';
  const shipperAddress = supplier?.address || '';
  const shipperBlock = [shipperName, shipperAddress].filter(Boolean).join('\n');

  const todayIso = new Date().toISOString().slice(0, 10);
  const effectiveReadyDate = readyDate || todayIso;

  return {
    ok: true,
    draft: {
      poIds: pos.map((p) => String(p.id)),
      poNumbers: pos.map((p) => p.po_number || String(p.id)),
      shipperName,
      shipperAddress,
      shipperBlock,
      shipperChineseName: inferSupplierChineseName(supplier),
      shipperContact: supplier?.contact_name || '',
      shipperEmail: supplier?.email || '',
      shipperPhone: supplier?.phone || '',
      consigneeBlock,
      notifyParty: 'SAME AS CONSIGNEE',
      workingNo: String(workingNo || '').trim(),
      readyDate: effectiveReadyDate,
      milestones: computeHytMilestones(effectiveReadyDate),
      containerCount,
      containerType: safeType,
      incoterm: supplier?.default_incoterm || 'FOB',
      releaseType: siCfg.defaultReleaseType || 'TLX RLS BL电放提单',
      releaseNote: siCfg.defaultReleaseNote || '等通知电放',
      serviceType: siCfg.defaultServiceType || 'PORT TO PORT 港到港',
      transportType: siCfg.defaultTransportType || 'FCL',
      customsMode: siCfg.defaultCustomsMode || '一般贸易',
      customsNote: siCfg.defaultCustomsNote || '我们自拉自报',
      portOfLoading: String(defaultPol || 'NINGBO').trim().toUpperCase(),
      portOfDischarge: primaryPort,
      placeOfDelivery: primaryPort,
      marksAndNos: 'N/M',
      descriptionOfGoods,
      hsCodes,
      totalUnits,
      totalCartons,
      grossWeightKg,
      measurementCbm,
      noSensitiveCargoConfirmed: true,
      sensitiveCargoNote: '',
      specialNotes: '',
      cargoBreakdownRows,
      forwarderName: siCfg.forwarderName || 'Shenzhen HYT Supply Chain Co., Ltd.',
      forwarderContact: siCfg.forwarderContact || 'Matias Su',
      forwarderEmail: siCfg.forwarderEmail || 'matias.s@hyt-scc.cn',
      forwarderCcEmails: siCfg.forwarderCcEmails || '',
      internalBookingCcEmails: siCfg.internalBookingCcEmails || imp.email || '',
    },
  };
}

/**
 * Generates the bilingual HYT Booking Form (.xlsx) matching the real 托书 structure,
 * plus Sheet 2 with a clean, price-free PO & Container SKU breakdown.
 */
export async function buildBookingExcelBuffer(booking = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Greenland Products Foreign Trade Portal';
  wb.created = new Date();

  const ws = wb.addWorksheet('Booking Form 托书', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
  });

  ws.columns = [
    { width: 14 }, // A: Marks / Labels
    { width: 18 }, // B
    { width: 24 }, // C
    { width: 16 }, // D: HS Code
    { width: 16 }, // E: Qty / Labels right
    { width: 18 }, // F: Weight / Values right
    { width: 16 }, // G: CBM / Extra right
  ];

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
  const navyFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  const slateFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  const greenFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFCCB' } };
  const warnFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };

  const applyRangeStyle = (startCell, endCell, styleFn) => {
    const start = ws.getCell(startCell);
    const end = ws.getCell(endCell);
    for (let r = start.row; r <= end.row; r++) {
      for (let c = start.col; c <= end.col; c++) {
        styleFn(ws.getRow(r).getCell(c));
      }
    }
  };

  // Row 1: Title Banner
  ws.mergeCells('A1:G1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `SHIPPING BOOKING FORM / 订舱委托书 (托书) — ${(booking.poNumbers || []).join(' + ') || 'FCL BOOKING'}`;
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = navyFill;
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  // Row 2: Shipper Header + Chinese Name
  ws.mergeCells('A2:D2');
  ws.getCell('A2').value = 'SHIPPER / EXPORTER (COMPLETE NAME AND ADDRESS)';
  ws.getCell('A2').font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1E293B' } };
  ws.getCell('A2').fill = slateFill;

  ws.getCell('E2').value = '发货人公司中文名';
  ws.getCell('E2').font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1E293B' } };
  ws.getCell('E2').fill = slateFill;

  ws.mergeCells('F2:G2');
  ws.getCell('F2').value = booking.shipperChineseName || '';
  ws.getCell('F2').font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
  ws.getRow(2).height = 20;

  // Row 3-5: Shipper Body (left) + Working No / Ready Date / Containers (right)
  ws.mergeCells('A3:D5');
  ws.getCell('A3').value = booking.shipperBlock || `${booking.shipperName || ''}\n${booking.shipperAddress || ''}`.trim();
  ws.getCell('A3').font = { name: 'Calibri', size: 10 };
  ws.getCell('A3').alignment = { vertical: 'top', wrapText: true };

  const cntSummary = `${Number(booking.containerCount) || 1}X${booking.containerType || '40HQ'}`;
  const workLine = [
    booking.workingNo ? `工作号：${booking.workingNo}` : '',
    booking.readyDate ? `货好时间：${booking.readyDate}` : '货已好',
    cntSummary,
  ]
    .filter(Boolean)
    .join('   ');

  ws.mergeCells('E3:G3');
  ws.getCell('E3').value = workLine;
  ws.getCell('E3').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF365314' } };
  ws.getCell('E3').fill = greenFill;
  ws.getCell('E3').alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getCell('E4').value = 'PO Reference(s)';
  ws.getCell('E4').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('E4').fill = slateFill;
  ws.mergeCells('F4:G4');
  ws.getCell('F4').value = (booking.poNumbers || []).join(', ');
  ws.getCell('F4').font = { name: 'Calibri', size: 10, bold: true };

  ws.getCell('E5').value = 'Forwarder / 货代';
  ws.getCell('E5').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('E5').fill = slateFill;
  ws.mergeCells('F5:G5');
  ws.getCell('F5').value = `${booking.forwarderName || 'HYT'}${booking.forwarderContact ? ` (${booking.forwarderContact})` : ''}`;
  ws.getCell('F5').font = { name: 'Calibri', size: 9 };
  ws.getRow(3).height = 22;
  ws.getRow(4).height = 20;
  ws.getRow(5).height = 20;

  // Row 6: Consignee Header + Trade Terms
  ws.mergeCells('A6:D6');
  ws.getCell('A6').value = 'CONSIGNEE (NON-NEGOTIABLE UNLESS CONSIGNED TO ORDER)';
  ws.getCell('A6').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('A6').fill = slateFill;

  ws.getCell('E6').value = '条款 / Terms';
  ws.getCell('E6').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('E6').fill = slateFill;
  ws.mergeCells('F6:G6');
  ws.getCell('F6').value = booking.incoterm || 'FOB';
  ws.getCell('F6').font = { name: 'Calibri', size: 10, bold: true };
  ws.getRow(6).height = 20;

  // Row 7-11: Consignee Block (left) + HYT Standard Terms (right)
  ws.mergeCells('A7:D11');
  ws.getCell('A7').value = booking.consigneeBlock || '';
  ws.getCell('A7').font = { name: 'Calibri', size: 9.5 };
  ws.getCell('A7').alignment = { vertical: 'top', wrapText: true };

  const rightTerms = [
    ['放单方式 / Release', booking.releaseType || 'TLX RLS BL电放提单', booking.releaseNote || '等通知电放'],
    ['服务类型 / Service', booking.serviceType || 'PORT TO PORT 港到港', ''],
    ['运输类型 / Mode', booking.transportType || 'FCL', cntSummary],
    ['报关方式 / Customs', booking.customsMode || '一般贸易', booking.customsNote || '我们自拉自报'],
    ['货好时间 / Ready Date', booking.readyDate || '', booking.milestones?.targetEtd ? `Est. ETD: ${booking.milestones.targetEtd}` : ''],
  ];
  rightTerms.forEach(([label, val1, val2], idx) => {
    const r = 7 + idx;
    ws.getCell(`E${r}`).value = label;
    ws.getCell(`E${r}`).font = { name: 'Calibri', size: 9, bold: true };
    ws.getCell(`E${r}`).fill = slateFill;
    ws.getCell(`F${r}`).value = val1;
    ws.getCell(`F${r}`).font = { name: 'Calibri', size: 9.5, bold: idx === 0 || idx === 2 };
    ws.getCell(`G${r}`).value = val2;
    ws.getCell(`G${r}`).font = { name: 'Calibri', size: 9, color: { argb: 'FF475569' } };
    ws.getRow(r).height = 20;
  });

  // Row 12-13: Notify Party (left) + Trucking/Contact (right)
  ws.mergeCells('A12:D12');
  ws.getCell('A12').value = 'NOTIFY PARTY (COMPLETE MAILING ADDRESS)';
  ws.getCell('A12').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('A12').fill = slateFill;

  ws.getCell('E12').value = '联系人 / Contact';
  ws.getCell('E12').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('E12').fill = slateFill;
  ws.mergeCells('F12:G12');
  ws.getCell('F12').value = [booking.shipperContact, booking.shipperPhone || booking.shipperEmail]
    .filter(Boolean)
    .join(' · ');
  ws.getCell('F12').font = { name: 'Calibri', size: 9.5 };

  ws.mergeCells('A13:D13');
  ws.getCell('A13').value = booking.notifyParty || 'SAME AS CONSIGNEE';
  ws.getCell('A13').font = { name: 'Calibri', size: 10, bold: true };

  ws.getCell('E13').value = '做柜地址 / Factory';
  ws.getCell('E13').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('E13').fill = slateFill;
  ws.mergeCells('F13:G13');
  ws.getCell('F13').value = booking.shipperAddress || '';
  ws.getCell('F13').font = { name: 'Calibri', size: 8.5 };
  ws.getCell('F13').alignment = { wrapText: true };
  ws.getRow(12).height = 20;
  ws.getRow(13).height = 26;

  // Row 14-17: Routing (Vessel, POL, POD, Place of Delivery)
  ws.mergeCells('A14:B14');
  ws.getCell('A14').value = 'VESSEL AND VOYAGE NO';
  ws.getCell('A14').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('A14').fill = slateFill;
  ws.mergeCells('C14:D14');
  ws.getCell('C14').value = 'PORT OF LOADING (装货港)';
  ws.getCell('C14').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('C14').fill = slateFill;
  ws.mergeCells('E14:G14');
  ws.getCell('E14').value = 'TARGET SCHEDULE / 预计船期节点';
  ws.getCell('E14').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('E14').fill = slateFill;

  ws.mergeCells('A15:B15');
  ws.getCell('A15').value = 'TO BE ASSIGNED BY FORWARDER';
  ws.getCell('A15').font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
  ws.mergeCells('C15:D15');
  ws.getCell('C15').value = String(booking.portOfLoading || 'NINGBO').toUpperCase();
  ws.getCell('C15').font = { name: 'Calibri', size: 11, bold: true };
  ws.mergeCells('E15:G15');
  ws.getCell('E15').value = booking.milestones?.targetEtd
    ? `ETD ~${booking.milestones.targetEtd} · CUT SI ${booking.milestones.cutSi} · CUT OFF ${booking.milestones.cutOff}`
    : '';
  ws.getCell('E15').font = { name: 'Calibri', size: 9, color: { argb: 'FF334155' } };

  ws.mergeCells('A16:B16');
  ws.getCell('A16').value = 'PORT OF DISCHARGE (卸货港)';
  ws.getCell('A16').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('A16').fill = slateFill;
  ws.mergeCells('C16:D16');
  ws.getCell('C16').value = 'PLACE OF DELIVERY (交货地)';
  ws.getCell('C16').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('C16').fill = slateFill;
  ws.mergeCells('E16:G16');
  ws.getCell('E16').value = 'CONTAINER QTY & TYPE (箱型箱量)';
  ws.getCell('E16').font = { name: 'Calibri', size: 9, bold: true };
  ws.getCell('E16').fill = slateFill;

  ws.mergeCells('A17:B17');
  ws.getCell('A17').value = booking.portOfDischarge || 'MANZANILLO';
  ws.getCell('A17').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  ws.mergeCells('C17:D17');
  ws.getCell('C17').value = booking.placeOfDelivery || booking.portOfDischarge || 'MANZANILLO';
  ws.getCell('C17').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  ws.mergeCells('E17:G17');
  ws.getCell('E17').value = cntSummary;
  ws.getCell('E17').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF365314' } };
  ws.getCell('E17').alignment = { horizontal: 'center', vertical: 'middle' };

  [14, 15, 16, 17].forEach((r) => {
    ws.getRow(r).height = 20;
  });

  // Row 18-19: Cargo Table Headers
  ws.getCell('A18').value = 'Marks / Nos\n唛头/号码';
  ws.mergeCells('B18:C18');
  ws.getCell('B18').value = 'Description of Goods\n货物品名及规格 (中英文)';
  ws.getCell('D18').value = 'HS CODE\n海关编码';
  ws.getCell('E18').value = 'Quantity & Package\n件数及包装';
  ws.getCell('F18').value = 'Gross Weight\n(KGS) 毛重';
  ws.getCell('G18').value = 'Measurement\n(CBM) 尺码';
  ['A18', 'B18', 'D18', 'E18', 'F18', 'G18'].forEach((addr) => {
    const cell = ws.getCell(addr);
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = navyFill;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws.getRow(18).height = 30;

  // Row 19: Cargo Values
  ws.getCell('A19').value = booking.marksAndNos || 'N/M';
  ws.getCell('A19').alignment = { horizontal: 'center', vertical: 'top', wrapText: true };
  ws.mergeCells('B19:C19');
  ws.getCell('B19').value = booking.descriptionOfGoods || '';
  ws.getCell('B19').alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
  ws.getCell('D19').value = booking.hsCodes || '';
  ws.getCell('D19').alignment = { horizontal: 'center', vertical: 'top', wrapText: true };
  ws.getCell('E19').value = `${Number(booking.totalCartons || 0).toLocaleString('en-US')} CTNS\n(${Number(booking.totalUnits || 0).toLocaleString('en-US')} PCS)`;
  ws.getCell('E19').alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getCell('E19').font = { name: 'Calibri', size: 10, bold: true };
  ws.getCell('F19').value = Number(booking.grossWeightKg || 0);
  ws.getCell('F19').numFmt = '#,##0.00';
  ws.getCell('F19').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('F19').font = { name: 'Calibri', size: 10, bold: true };
  ws.getCell('G19').value = Number(booking.measurementCbm || 0);
  ws.getCell('G19').numFmt = '#,##0.00';
  ws.getCell('G19').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell('G19').font = { name: 'Calibri', size: 10, bold: true };
  const descLineCount = Math.max(4, String(booking.descriptionOfGoods || '').split('\n').length + 1);
  ws.getRow(19).height = Math.min(180, descLineCount * 16 + 16);

  // Row 20: Hazardous / Sensitive Cargo Declaration (per HYT policy)
  ws.mergeCells('A20:G20');
  ws.getCell('A20').value = booking.noSensitiveCargoConfirmed
    ? 'CARGO SAFETY DECLARATION / 敏感货声明: General non-hazardous cargo ONLY — NO batteries, chemicals, liquids, magnetic or sensitive goods. (普通货物，不含电池、化学品或其他敏感货物)'
    : `SENSITIVE CARGO NOTICE / 敏感货说明: ${booking.sensitiveCargoNote || 'Please verify special cargo handling before booking.'}`;
  ws.getCell('A20').font = {
    name: 'Calibri',
    size: 9,
    bold: true,
    color: { argb: booking.noSensitiveCargoConfirmed ? 'FF166534' : 'FF991B1B' },
  };
  ws.getCell('A20').fill = booking.noSensitiveCargoConfirmed ? greenFill : warnFill;
  ws.getCell('A20').alignment = { vertical: 'middle', wrapText: true };
  ws.getRow(20).height = 24;

  // Row 21: Optional Special Notes
  if (String(booking.specialNotes || '').trim()) {
    ws.mergeCells('A21:G21');
    ws.getCell('A21').value = `REMARKS / 备注: ${String(booking.specialNotes).trim()}`;
    ws.getCell('A21').font = { name: 'Calibri', size: 9 };
    ws.getCell('A21').alignment = { vertical: 'middle', wrapText: true };
    ws.getRow(21).height = 22;
  }

  const footerRow = String(booking.specialNotes || '').trim() ? 22 : 21;
  ws.mergeCells(`A${footerRow}:D${footerRow + 2}`);
  ws.getCell(`A${footerRow}`).value =
    '托运单是托运货物,安排运输及出具提单的依据,船名,货名,唛头,件数,重量,尺码等各项内容必须填写无误,因托运单填写或资料不全引起的货物不能及时出运,运错目的地,提单错误不能结汇,不能提货而产生的一切责任,风险,纠纷,费用等概由托运人承担。';
  ws.getCell(`A${footerRow}`).font = { name: 'Calibri', size: 8.5, color: { argb: 'FF475569' } };
  ws.getCell(`A${footerRow}`).alignment = { vertical: 'middle', wrapText: true };

  ws.mergeCells(`E${footerRow}:G${footerRow + 2}`);
  ws.getCell(`E${footerRow}`).value = 'Signature & Chops\nBy Shipper\n托运人签名盖章';
  ws.getCell(`E${footerRow}`).font = { name: 'Calibri', size: 10, bold: true };
  ws.getCell(`E${footerRow}`).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getRow(footerRow).height = 20;
  ws.getRow(footerRow + 1).height = 20;
  ws.getRow(footerRow + 2).height = 20;

  // Apply crisp grid borders across entire Sheet 1
  applyRangeStyle('A2', `G${footerRow + 2}`, (cell) => {
    cell.border = thinBorder;
  });

  // Sheet 2: Cargo Breakdown (NO USD PRICES!)
  const ws2 = wb.addWorksheet('Cargo Breakdown (No Prices)', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws2.columns = [
    { header: 'PO Number', key: 'poNumber', width: 20 },
    { header: 'Planned Container', key: 'containerGroup', width: 18 },
    { header: 'Factory SKU', key: 'factorySku', width: 18 },
    { header: 'Greenland SKU', key: 'greenlandSku', width: 14 },
    { header: 'Product Description', key: 'description', width: 34 },
    { header: 'Qty (PCS)', key: 'quantity', width: 12 },
    { header: 'Pcs / Ctn', key: 'unitsPerCarton', width: 11 },
    { header: 'Est. Cartons', key: 'estimatedCartons', width: 14 },
    { header: 'Dest. Code', key: 'destinationCode', width: 12 },
    { header: 'Port of Discharge', key: 'destinationPort', width: 20 },
  ];

  const headerRow2 = ws2.getRow(1);
  headerRow2.height = 24;
  headerRow2.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = navyFill;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder;
  });

  for (const r of booking.cargoBreakdownRows || []) {
    const added = ws2.addRow({
      poNumber: r.poNumber || '',
      containerGroup: r.containerGroup || '',
      factorySku: r.factorySku || '',
      greenlandSku: r.greenlandSku || '',
      description: r.description || '',
      quantity: Number(r.quantity || 0),
      unitsPerCarton: Number(r.unitsPerCarton || 1),
      estimatedCartons: Number(r.estimatedCartons || 0),
      destinationCode: r.destinationCode || '',
      destinationPort: r.destinationPort || '',
    });
    added.eachCell((cell, colNumber) => {
      cell.border = thinBorder;
      cell.font = { name: 'Calibri', size: 10 };
      if ([6, 7, 8].includes(colNumber)) {
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  const totalRow2 = ws2.addRow({
    poNumber: 'TOTAL (ESTIMATED)',
    containerGroup: cntSummary,
    factorySku: '',
    greenlandSku: '',
    description: `${(booking.poNumbers || []).length} PO(s) · Quantities estimated prior to stuffing`,
    quantity: Number(booking.totalUnits || 0),
    unitsPerCarton: '',
    estimatedCartons: Number(booking.totalCartons || 0),
    destinationCode: '',
    destinationPort: booking.portOfDischarge || '',
  });
  totalRow2.eachCell((cell, colNumber) => {
    cell.border = thinBorder;
    cell.fill = greenFill;
    cell.font = { name: 'Calibri', size: 10, bold: true };
    if ([6, 8].includes(colNumber)) {
      cell.numFmt = '#,##0';
      cell.alignment = { horizontal: 'right' };
    }
  });

  const arrayBuf = await wb.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuf);
  const safeRef = String(booking.workingNo || (booking.poNumbers || [])[0] || 'BOOKING')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32);
  const safePort = stripAccentsUpper(booking.portOfDischarge || 'MX').replace(/[^A-Z0-9]+/g, '_');
  const fileName = `Booking_Form_${safeRef}_${cntSummary}_${safePort}.xlsx`;

  return { buffer, fileName };
}

/**
 * Builds clean bilingual EN/ZH email content for sending the Booking Form (托书) to the forwarder.
 */
export function buildBookingEmailContent(booking = {}) {
  const poList = (booking.poNumbers || []).join(' + ') || 'PO';
  const cntSummary = `${Number(booking.containerCount) || 1}x${booking.containerType || '40HQ'}`;
  const refSuffix = booking.workingNo ? ` · Ref ${booking.workingNo}` : '';
  const subject = `[Booking Request 托书] ${cntSummary} · ${booking.portOfDischarge || 'MEXICO'} · ${poList}${refSuffix}`;

  const ms = booking.milestones || computeHytMilestones(booking.readyDate);
  const safeHtml = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const textBody = [
    `Dear ${booking.forwarderContact || 'Forwarder Team'},`,
    '',
    `Please find attached our Shipping Booking Form (托书) for ${cntSummary} from ${booking.portOfLoading || 'NINGBO'} to ${booking.portOfDischarge || 'MEXICO'}.`,
    '',
    `Shipper: ${booking.shipperName || ''}${booking.shipperChineseName ? ` (${booking.shipperChineseName})` : ''}`,
    `Consignee: GREENLAND PRODUCTS, S.A. DE C.V. (RFC: GPR230911971)`,
    `Purchase Order(s): ${poList}`,
    booking.workingNo ? `Working No. (工作号): ${booking.workingNo}` : null,
    `Container Qty & Type: ${cntSummary} (${booking.incoterm || 'FOB'} · ${booking.transportType || 'FCL'} · ${booking.releaseType || 'TLX RLS BL'})`,
    `Cargo Ready Date (货好时间): ${booking.readyDate || 'Ready'}`,
    ms.targetEtd
      ? `Target Schedule: Est. ETD ${ms.targetEtd} | Empty Pickup ${ms.earliestEmptyPickup} | CUT SI ${ms.cutSi} | CUT OFF ${ms.cutOff}`
      : null,
    `Estimated Cargo: ${Number(booking.totalCartons || 0).toLocaleString('en-US')} CTNS (${Number(booking.totalUnits || 0).toLocaleString('en-US')} PCS) | ${Number(booking.grossWeightKg || 0).toLocaleString('en-US')} KGS | ${Number(booking.measurementCbm || 0).toLocaleString('en-US')} CBM`,
    `Cargo Safety: ${booking.noSensitiveCargoConfirmed ? 'Non-hazardous general cargo ONLY (no batteries, chemicals, or sensitive goods).' : booking.sensitiveCargoNote || 'Special cargo note attached.'}`,
    booking.specialNotes ? `Remarks: ${booking.specialNotes}` : null,
    '',
    'Please reply all with vessel schedule, freight rate confirmation, and S/O once booked.',
    'Thank you!',
  ]
    .filter((x) => x !== null)
    .join('\n');

  const htmlBody = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; max-width: 680px; line-height: 1.5;">
      <div style="background: #0f172a; color: #ffffff; padding: 16px 20px; border-radius: 10px 10px 0 0;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #a3e635; font-weight: 700;">
          Shipping Booking Request · 订舱委托书 (托书)
        </div>
        <h2 style="margin: 4px 0 0; font-size: 18px;">
          ${safeHtml(cntSummary)} · ${safeHtml(booking.portOfLoading || 'NINGBO')} → ${safeHtml(booking.portOfDischarge || 'MEXICO')}
        </h2>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; padding: 18px 20px; border-radius: 0 0 10px 10px; background: #ffffff;">
        <p style="margin-top: 0;">Dear <strong>${safeHtml(booking.forwarderContact || 'Team')}</strong>,</p>
        <p>Please find attached the bilingual <strong>Booking Form (托书 .xlsx)</strong> for the shipment below. Kindly check vessel schedule &amp; freight rate and reply all to keep both factory and Greenland in copy.</p>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 14px 0;">
          <tr><td style="padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; font-weight: 700; width: 34%;">Shipper / 发货人</td><td style="padding: 6px 10px; border: 1px solid #e2e8f0;">${safeHtml(booking.shipperName)}${booking.shipperChineseName ? `<br/><span style="color:#475569;">${safeHtml(booking.shipperChineseName)}</span>` : ''}</td></tr>
          <tr><td style="padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; font-weight: 700;">Purchase Order(s)</td><td style="padding: 6px 10px; border: 1px solid #e2e8f0; font-family: monospace; font-weight: 700;">${safeHtml(poList)}${booking.workingNo ? ` · Ref: ${safeHtml(booking.workingNo)}` : ''}</td></tr>
          <tr><td style="padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; font-weight: 700;">Routing / 航线</td><td style="padding: 6px 10px; border: 1px solid #e2e8f0;"><strong>${safeHtml(booking.portOfLoading || 'NINGBO')}</strong> → <strong>${safeHtml(booking.portOfDischarge || 'MEXICO')}</strong> (${safeHtml(booking.incoterm || 'FOB')} · ${safeHtml(booking.releaseType || 'TLX RLS BL')})</td></tr>
          <tr><td style="padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; font-weight: 700;">Containers / 箱型箱量</td><td style="padding: 6px 10px; border: 1px solid #e2e8f0; font-weight: 700; color: #365314;">${safeHtml(cntSummary)}</td></tr>
          <tr><td style="padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; font-weight: 700;">Cargo Ready / 货好时间</td><td style="padding: 6px 10px; border: 1px solid #e2e8f0;"><strong>${safeHtml(booking.readyDate || 'Ready')}</strong>${ms.targetEtd ? `<br/><span style="font-size:12px; color:#475569;">Target ETD ~${safeHtml(ms.targetEtd)} · Empty Pickup ${safeHtml(ms.earliestEmptyPickup)} · CUT SI ${safeHtml(ms.cutSi)} · CUT OFF ${safeHtml(ms.cutOff)}</span>` : ''}</td></tr>
          <tr><td style="padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; font-weight: 700;">Est. Cargo / 预计货量</td><td style="padding: 6px 10px; border: 1px solid #e2e8f0;">${Number(booking.totalCartons || 0).toLocaleString('en-US')} CTNS (${Number(booking.totalUnits || 0).toLocaleString('en-US')} PCS) · ${Number(booking.grossWeightKg || 0).toLocaleString('en-US')} KGS · ${Number(booking.measurementCbm || 0).toLocaleString('en-US')} CBM</td></tr>
        </table>
        <div style="padding: 10px 12px; border-radius: 8px; background: ${booking.noSensitiveCargoConfirmed ? '#ecfdf5' : '#fef2f2'}; border: 1px solid ${booking.noSensitiveCargoConfirmed ? '#a7f3d0' : '#fecaca'}; font-size: 12px; color: ${booking.noSensitiveCargoConfirmed ? '#065f46' : '#991b1b'};">
          <strong>Cargo Safety Declaration:</strong> ${
            booking.noSensitiveCargoConfirmed
              ? 'General non-hazardous cargo ONLY — no batteries, chemicals, or sensitive goods.'
              : safeHtml(booking.sensitiveCargoNote || 'Special cargo notice specified in attached Booking Form.')
          }
        </div>
        ${
          booking.specialNotes
            ? `<p style="font-size: 12.5px; color: #334155; margin-top: 12px;"><strong>Remarks:</strong> ${safeHtml(booking.specialNotes)}</p>`
            : ''
        }
        <p style="font-size: 12px; color: #64748b; margin-top: 16px; margin-bottom: 0;">
          Sent via Greenland Products Manufacturer Portal · Reply All keeps Forwarder, Factory, and Greenland Foreign Trade synchronized.
        </p>
      </div>
    </div>
  `.trim();

  return { subject, htmlBody, textBody };
}

/**
 * Pure Manufacturer Analytics & Open Backlog aggregator.
 * Strictly isolated to the provided supplier's own purchaseOrders (FOB USD & units only — ZERO MXN, ZERO margins, ZERO duties).
 */
export function computeSupplierAnalyticsAndBacklog({
  purchaseOrders = [],
  supplier = null,
  supplierSkuMappings = [],
  yearFilter = 'all',
} = {}) {
  const allPos = (Array.isArray(purchaseOrders) ? purchaseOrders : []).filter(
    (po) => po && po.status !== 'cancelled'
  );

  const yearsSet = new Set();
  for (const po of allPos) {
    const y = String(po.created_at || '').slice(0, 4);
    if (/^\d{4}$/.test(y)) yearsSet.add(y);
  }
  const availableYears = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));

  const filteredPos =
    yearFilter && yearFilter !== 'all'
      ? allPos.filter((po) => String(po.created_at || '').slice(0, 4) === String(yearFilter))
      : allPos;

  const skuMapByProductId = new Map(
    (supplierSkuMappings || []).map((m) => [String(m.product_id), m])
  );

  // Detect host PO consolidation map across all POs so consolidated child POs count as shipped
  const hostByChildPoId = new Map();
  for (const po of allPos) {
    const shs = extractShipmentsFromPO(po, supplier);
    for (const sh of shs) {
      for (const lid of sh.linkedPoIds || []) {
        if (String(lid) !== String(po.id) && !hostByChildPoId.has(String(lid))) {
          hostByChildPoId.set(String(lid), {
            hostPoNumber: po.po_number,
            invoiceNumber: sh.invoiceNumber || '',
          });
        }
      }
    }
  }

  let totalOrderedUsd = 0;
  let totalOrderedUnits = 0;
  let totalShippedUnits = 0;
  let totalPendingUnits = 0;
  let containersShipped = 0;
  let activeBookingsCount = 0;
  let docsCompletePos = 0;
  let docsPendingPos = 0;

  const skuAgg = new Map();
  const monthAgg = new Map();
  const openBacklogPos = [];

  for (const po of filteredPos) {
    const poShipments = extractShipmentsFromPO(po, supplier);
    const crossPo = computeCrossPoOutboundShipments({
      targetPo: po,
      allOrders: allPos,
      manufacturers: supplier ? [supplier] : [],
      supplierSkuMappings,
    });
    const getConsolidatedItemsForSh = (sh) =>
      buildConsolidatedPoItems({
        primaryPo: po,
        primaryItems: po.items || [],
        linkedPoIds: sh?.linkedPoIds || [],
        allOrders: allPos,
      });

    const fulfillment = computePoFulfillmentSummary(
      po.items || [],
      poShipments,
      supplierSkuMappings,
      crossPo.externalShippedByItemId,
      getConsolidatedItemsForSh
    );

    const hostInfo = hostByChildPoId.get(String(po.id)) || null;
    const docStatus = classifyPoDocumentationStatus({
      shipments: poShipments,
      consolidatedHost: hostInfo,
      poItems: po.items || [],
      supplierSkuMappings,
    });
    if (docStatus.bucket === 'completed') {
      docsCompletePos += 1;
    } else {
      docsPendingPos += 1;
    }

    // Containers & Bookings on this PO
    const poBookings = poShipments.flatMap((sh) =>
      Array.isArray(sh.bookingRequests) ? sh.bookingRequests : []
    );
    const latestBooking =
      poBookings.length > 0
        ? [...poBookings].sort((a, b) =>
            String(b.requestedAt || '').localeCompare(String(a.requestedAt || ''))
          )[0]
        : null;

    const poContainerNumbers = new Set();
    for (const sh of poShipments) {
      for (const c of sh.containers || []) {
        const key = String(c?.containerNumber || c?.id || '').trim().toUpperCase();
        if (key) poContainerNumbers.add(key);
      }
    }
    containersShipped += poContainerNumbers.size;
    if (latestBooking && poContainerNumbers.size === 0) {
      activeBookingsCount += 1;
    }

    const monthKey = String(po.created_at || '').slice(0, 7) || 'Unknown';
    if (!monthAgg.has(monthKey)) {
      monthAgg.set(monthKey, {
        monthKey,
        poCount: 0,
        orderedUnits: 0,
        orderedUsd: 0,
        shippedUnits: 0,
      });
    }
    const mEntry = monthAgg.get(monthKey);
    mEntry.poCount += 1;

    const pendingSkus = [];
    let poOrderedUnits = 0;
    let poShippedUnits = 0;
    let poPendingUnits = 0;

    const shippedByItemId = Object.fromEntries(
      (fulfillment.rows || []).map((r) => [String(r.itemId), Number(r.shippedTotal) || 0])
    );

    for (const it of po.items || []) {
      const ordered = Math.max(0, Number(it.quantity) || 0);
      const shipped = Math.max(0, Number(shippedByItemId[String(it.id)] || 0));
      const pending = Math.max(0, ordered - shipped);
      const unitPrice = Number(it.unit_price_usd || 0);
      const orderedUsd = ordered * unitPrice;

      totalOrderedUsd += orderedUsd;
      totalOrderedUnits += ordered;
      totalShippedUnits += shipped;
      totalPendingUnits += pending;

      poOrderedUnits += ordered;
      poShippedUnits += shipped;
      poPendingUnits += pending;

      mEntry.orderedUnits += ordered;
      mEntry.orderedUsd += orderedUsd;
      mEntry.shippedUnits += shipped;

      const mapRow = skuMapByProductId.get(String(it.product_id));
      const factorySku = mapRow?.supplier_sku || it.supplier_sku || it.products?.sku || '—';
      const greenlandSku = it.products?.sku || it.sku || '—';
      const description = it.products?.name || it.name || '—';
      const skuKey = String(it.product_id || `${factorySku}::${greenlandSku}`);

      if (!skuAgg.has(skuKey)) {
        skuAgg.set(skuKey, {
          productId: it.product_id || skuKey,
          factorySku,
          greenlandSku,
          description,
          orderedQty: 0,
          shippedQty: 0,
          pendingQty: 0,
          totalOrderedUsd: 0,
          latestUnitPriceUsd: unitPrice,
        });
      }
      const sEntry = skuAgg.get(skuKey);
      sEntry.orderedQty += ordered;
      sEntry.shippedQty += shipped;
      sEntry.pendingQty += pending;
      sEntry.totalOrderedUsd += orderedUsd;
      if (unitPrice > 0) sEntry.latestUnitPriceUsd = unitPrice;

      if (pending > 0) {
        pendingSkus.push({
          factorySku,
          greenlandSku,
          description,
          ordered,
          shipped,
          pending,
        });
      }
    }

    if (poPendingUnits > 0 && po.status !== 'received' && !hostInfo) {
      openBacklogPos.push({
        poId: po.id,
        poNumber: po.po_number,
        createdAt: po.created_at,
        destinationCode: po.destination_code || '',
        destinationPort: normalizeDestinationPort(po),
        plannedContainers: countPlannedContainersForPo(po),
        orderedUnits: poOrderedUnits,
        shippedUnits: poShippedUnits,
        pendingUnits: poPendingUnits,
        fillRatePct: poOrderedUnits > 0 ? Math.round((poShippedUnits / poOrderedUnits) * 1000) / 10 : 0,
        latestBooking,
        pendingSkus,
      });
    }
  }

  const skuRows = Array.from(skuAgg.values())
    .map((s) => ({
      ...s,
      fillRatePct: s.orderedQty > 0 ? Math.min(100, Math.round((s.shippedQty / s.orderedQty) * 1000) / 10) : 0,
    }))
    .sort((a, b) => b.totalOrderedUsd - a.totalOrderedUsd);

  const monthlyTrend = Array.from(monthAgg.values())
    .filter((m) => m.monthKey !== 'Unknown')
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((m) => {
      const [y, mo] = m.monthKey.split('-');
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const label = `${monthNames[Math.max(0, Number(mo) - 1)] || mo} ${y}`;
      return { ...m, monthLabel: label };
    });

  const overallFillRatePct =
    totalOrderedUnits > 0
      ? Math.min(100, Math.round((totalShippedUnits / totalOrderedUnits) * 1000) / 10)
      : 0;

  return {
    availableYears,
    kpis: {
      totalOrderedUsd: Math.round(totalOrderedUsd * 100) / 100,
      totalOrderedUnits,
      totalShippedUnits,
      totalPendingUnits,
      overallFillRatePct,
      containersShipped,
      activeBookingsCount,
      totalPos: filteredPos.length,
      docsCompletePos,
      docsPendingPos,
    },
    skuRows,
    monthlyTrend,
    openBacklogPos,
  };
}
