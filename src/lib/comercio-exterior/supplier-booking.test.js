import ExcelJS from 'exceljs';
import {
  normalizeDestinationPort,
  areSameDestinationPort,
  getUnitsPerCarton,
  estimateCartonsForQuantity,
  inferBookingGoodsAndHsCodes,
  computeHytMilestones,
  buildBookingDraftFromPos,
  buildBookingExcelBuffer,
  buildBookingEmailContent,
  computeSupplierAnalyticsAndBacklog,
} from './supplier-booking.mjs';
import {
  embedShipmentsInNotes,
  embedSupplierContractInNotes,
} from './operation-ambiente.mjs';
import { buildDescriptionWithCustoms } from './product-customs.mjs';

const SHINAIER = {
  id: 'sup-shinaier',
  company_name: 'HUZHOU SHINAIER FURNISHING CO., LTD',
  short_name: 'Shinaier',
  address: 'NO.11 LINGANG RD., DAIXI TOWN, WUXING DISTRICT, HUZHOU CITY, ZHEJIANG, 313000 CHINA',
  contact_name: 'Jacqueline Wang',
  email: 'jacqueline@shinaier.cn',
  default_incoterm: 'FOB',
  notes: embedSupplierContractInNotes('', { chineseName: '湖州诗奈尔家居有限公司' }),
};

const SKU_MAPPINGS = [
  { product_id: 'p-gl01', supplier_sku: 'SN-F180-6', internal_sku: 'GL01' },
  { product_id: 'p-gl03', supplier_sku: 'SN-C04', internal_sku: 'GL03' },
  { product_id: 'p-gl14', supplier_sku: 'SN-C04 BLACK', internal_sku: 'GL14' },
  { product_id: 'p-gl17', supplier_sku: 'SN-C04R', internal_sku: 'GL17' },
  { product_id: 'p-gl22', supplier_sku: 'SN-C17', internal_sku: 'GL22' },
  { product_id: 'p-gl23', supplier_sku: 'SN-C17 BLACK', internal_sku: 'GL23' },
  { product_id: 'p-gl19', supplier_sku: 'SN-76', internal_sku: 'GL19' },
];

const makeProd = (sku, name, customs = {}, weightKg = 0) => ({
  sku,
  name,
  weight_kg: weightKg,
  description: buildDescriptionWithCustoms('', customs),
});

const PO_43_LZC = {
  id: 'po-43',
  po_number: 'PO-20261019-43',
  supplier_id: 'sup-shinaier',
  destination_code: 'MRO',
  destination_port: 'LÁZARO CÁRDENAS',
  status: 'sent',
  created_at: '2026-10-19T12:00:00Z',
  notes: '',
  items: [
    {
      id: 'it-1',
      product_id: 'p-gl22',
      quantity: 1255,
      unit_price_usd: 6.45,
      container_name: 'Container 1',
      products: makeProd('GL22', 'Silla Plegable C17', {
        tariff_fraction: '9401.80.99',
        igi_rate: 25,
        units_per_carton: 6,
        export_hs_code: '9401809099',
        export_description_en: 'FOLDING CHAIR WHITE',
      }),
    },
    {
      id: 'it-2',
      product_id: 'p-gl23',
      quantity: 1255,
      unit_price_usd: 6.8,
      container_name: 'Container 1',
      products: makeProd('GL23', 'Silla Plegable C17 Black', {
        tariff_fraction: '9401.80.99',
        igi_rate: 25,
        units_per_carton: 6,
        export_hs_code: '9401809099',
        export_description_en: 'FOLDING CHAIR BLACK',
      }),
    },
    {
      id: 'it-3',
      product_id: 'p-gl01',
      quantity: 490,
      unit_price_usd: 14.9,
      container_name: 'Container 2',
      products: makeProd('GL01', 'Mesa Plegable 1.80', {
        tariff_fraction: '9403.70.03',
        igi_rate: 25,
        units_per_carton: 1,
        export_hs_code: '9403700000',
        export_description_en: '6FT FOLD IN HALF TABLE WHITE',
      }),
    },
  ],
};

const PO_88_LZC = {
  id: 'po-88',
  po_number: 'PO-20261019-88',
  supplier_id: 'sup-shinaier',
  destination_code: 'TL',
  destination_port: 'LÁZARO CÁRDENAS',
  status: 'sent',
  created_at: '2026-10-19T13:00:00Z',
  notes: '',
  items: [
    {
      id: 'it-4',
      product_id: 'p-gl01',
      quantity: 1227,
      unit_price_usd: 14.9,
      container_name: 'Container 1',
      products: makeProd('GL01', 'Mesa Plegable 1.80', {
        tariff_fraction: '9403.70.03',
        igi_rate: 25,
        units_per_carton: 1,
        export_hs_code: '9403700000',
        export_description_en: '6FT FOLD IN HALF TABLE WHITE',
      }),
    },
    {
      id: 'it-5',
      product_id: 'p-gl19',
      quantity: 1225,
      unit_price_usd: 6.0,
      container_name: 'Container 2',
      products: makeProd('GL19', 'Mesa Plegable Personal 76', {
        tariff_fraction: '9403.70.03',
        igi_rate: 25,
        units_per_carton: 1,
        export_hs_code: '9403700000',
        export_description_en: 'PERSONAL TABLE',
      }),
    },
    {
      id: 'it-6',
      product_id: 'p-gl03',
      quantity: 500,
      unit_price_usd: 6.8,
      container_name: 'Container 3',
      products: makeProd('GL03', 'Silla Plegable', {
        tariff_fraction: '9401.80.99',
        igi_rate: 25,
        units_per_carton: 4,
        export_hs_code: '9401809099',
        export_description_en: 'FOLDING CHAIR WHITE',
      }),
    },
  ],
};

const PO_99_MZO = {
  id: 'po-99',
  po_number: 'PO-20261105-99',
  supplier_id: 'sup-shinaier',
  destination_code: 'SLW',
  destination_port: 'MANZANILLO',
  status: 'sent',
  created_at: '2026-11-05T10:00:00Z',
  notes: '',
  items: [
    {
      id: 'it-7',
      product_id: 'p-gl01',
      quantity: 900,
      unit_price_usd: 14.9,
      container_name: 'Container 1',
      products: makeProd('GL01', 'Mesa Plegable 1.80', {
        tariff_fraction: '9403.70.03',
        igi_rate: 25,
        units_per_carton: 1,
      }),
    },
  ],
};

describe('supplier-booking engine (100% data-driven, zero hardcoding)', () => {
  test('reads units_per_carton strictly from product catalog metadata with clean default of 1', () => {
    const chair4 = makeProd('GL17', 'Silla Tipo Ratán', { units_per_carton: 4 });
    const chair6 = makeProd('GL22', 'Silla C17', { units_per_carton: 6 });
    const anyOtherImporterSku = makeProd('ACME-99', 'Industrial Valve', { units_per_carton: 12 });
    const unconfiguredSku = { sku: 'GL03', name: 'Silla sin configurar', description: '' };

    expect(getUnitsPerCarton(chair4)).toBe(4);
    expect(getUnitsPerCarton(chair6)).toBe(6);
    expect(getUnitsPerCarton(anyOtherImporterSku)).toBe(12);
    // Zero hardcoding: unconfigured product defaults cleanly to 1 even if SKU is GL03!
    expect(getUnitsPerCarton(unconfiguredSku)).toBe(1);

    expect(estimateCartonsForQuantity(500, chair4)).toBe(125);
    expect(estimateCartonsForQuantity(1255, chair6)).toBe(210);
    expect(estimateCartonsForQuantity(120, anyOtherImporterSku)).toBe(10);
  });

  test('normalizes destination ports from PO codes and blocks mixed-port consolidation', () => {
    expect(normalizeDestinationPort({ destination_code: 'SLW' })).toBe('MANZANILLO');
    expect(normalizeDestinationPort({ destination_code: 'MRO' })).toBe('LÁZARO CÁRDENAS');
    expect(normalizeDestinationPort({ destination_code: 'TL' })).toBe('LÁZARO CÁRDENAS');
    expect(areSameDestinationPort('LAZARO CARDENAS', 'LÁZARO CÁRDENAS')).toBe(true);
    expect(areSameDestinationPort('MANZANILLO', 'LÁZARO CÁRDENAS')).toBe(false);

    const mixed = buildBookingDraftFromPos({
      selectedPos: [PO_43_LZC, PO_99_MZO],
      supplier: SHINAIER,
      supplierSkuMappings: SKU_MAPPINGS,
    });
    expect(mixed.ok).toBe(false);
    expect(mixed.code).toBe('MIXED_DESTINATION_PORTS');
  });

  test('consolidates same-port Multi-PO (PO-43 + PO-88 = 5x40HQ to Lázaro Cárdenas) with zero USD prices in breakdown', () => {
    const res = buildBookingDraftFromPos({
      selectedPos: [PO_43_LZC, PO_88_LZC],
      supplier: SHINAIER,
      supplierSkuMappings: SKU_MAPPINGS,
      readyDate: '2026-12-20',
      workingNo: '26J164',
    });

    expect(res.ok).toBe(true);
    const d = res.draft;
    expect(d.portOfDischarge).toBe('LÁZARO CÁRDENAS');
    expect(d.containerCount).toBe(5);
    expect(d.containerType).toBe('40HQ');
    expect(d.grossWeightKg).toBe(65000);
    expect(d.measurementCbm).toBe(340);
    // Expected cartons: ceil(1255/6)=210 + ceil(1255/6)=210 + 490 + 1227 + 1225 + ceil(500/4)=125 = 3487
    expect(d.totalCartons).toBe(3487);
    expect(d.shipperChineseName).toBe('湖州诗奈尔家居有限公司');
    expect(d.milestones).toEqual({
      readyDate: '2026-12-20',
      targetEtd: '2026-12-27',
      earliestEmptyPickup: '2026-12-20',
      cutSi: '2026-12-23',
      cutOff: '2026-12-25',
    });

    // Verify ZERO price fields exist in cargoBreakdownRows
    for (const row of d.cargoBreakdownRows) {
      expect(row.unit_price_usd).toBeUndefined();
      expect(row.unitPriceUsd).toBeUndefined();
      expect(row.totalUsd).toBeUndefined();
      expect(row.amount).toBeUndefined();
    }

    const { descriptionOfGoods, hsCodes } = inferBookingGoodsAndHsCodes(d.cargoBreakdownRows);
    expect(descriptionOfGoods).toContain('6FT FOLD IN HALF TABLE WHITE');
    expect(descriptionOfGoods).toContain('PERSONAL TABLE');
    expect(descriptionOfGoods).toContain('FOLDING CHAIR WHITE');
    expect(hsCodes).toContain('9403700000');
    expect(hsCodes).toContain('9401809099');
  });

  test('computes weight and CBM from catalog when all items have weight_kg and unit_cbm configured', () => {
    const poWithSpecs = {
      id: 'po-specs',
      po_number: 'PO-ACME-01',
      destination_port: 'MANZANILLO',
      items: [
        {
          id: 's1',
          product_id: 'p-acme',
          quantity: 100,
          container_name: 'Container 1',
          products: makeProd(
            'ACME-01',
            'Solar Panel Kit',
            { unit_cbm: 0.45, units_per_carton: 2, tariff_fraction: '8541.43.01' },
            18.5
          ),
        },
      ],
    };
    const res = buildBookingDraftFromPos({
      selectedPos: [poWithSpecs],
      supplier: { id: 'sup-acme', company_name: 'ACME SOLAR LTD', notes: '' },
    });
    expect(res.ok).toBe(true);
    expect(res.draft.totalCartons).toBe(50);
    expect(res.draft.grossWeightKg).toBe(1850);
    expect(res.draft.measurementCbm).toBe(45);
    expect(res.draft.descriptionOfGoods).toBe('SOLAR PANEL KIT');
    expect(res.draft.hsCodes).toBe('85414301');
    expect(res.draft.shipperChineseName).toBe('');
  });

  test('generates bilingual Excel workbook with 2 sheets and zero USD price leakage', async () => {
    const res = buildBookingDraftFromPos({
      selectedPos: [PO_43_LZC, PO_88_LZC],
      supplier: SHINAIER,
      supplierSkuMappings: SKU_MAPPINGS,
      readyDate: '2026-12-20',
      workingNo: '26J164',
    });
    const { buffer, fileName } = await buildBookingExcelBuffer(res.draft);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(4000);
    expect(fileName).toContain('26J164');
    expect(fileName).toContain('5X40HQ');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Booking Form 托书',
      'Cargo Breakdown (No Prices)',
    ]);

    const allText = [];
    for (const ws of wb.worksheets) {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          if (cell.value != null) allText.push(String(cell.value));
        });
      });
    }
    const joined = allText.join(' | ');
    expect(joined).toContain('湖州诗奈尔家居有限公司');
    expect(joined).toContain('LÁZARO CÁRDENAS');
    expect(joined).toContain('TLX RLS BL电放提单');
    expect(joined).not.toContain('14.90');
    expect(joined).not.toContain('6.45');
    expect(joined).not.toContain('UNIT PRICE');
    expect(joined).not.toContain('AMOUNT (USD)');

    const email = buildBookingEmailContent(res.draft);
    expect(email.subject).toContain('5x40HQ');
    expect(email.subject).toContain('PO-20261019-43 + PO-20261019-88');
    expect(email.textBody).not.toContain('14.90');
  });

  test('computes HYT operational milestones accurately', () => {
    expect(computeHytMilestones('2026-12-28')).toEqual({
      readyDate: '2026-12-28',
      targetEtd: '2027-01-04',
      earliestEmptyPickup: '2026-12-28',
      cutSi: '2026-12-31',
      cutOff: '2027-01-02',
    });
  });

  test('computes Supplier Analytics & Open Backlog with accurate fill rate and strict FOB USD scope', () => {
    const shippedPoNotes = embedShipmentsInNotes('', [
      {
        shipmentId: 'emb-1',
        shipmentIndex: 1,
        invoiceNumber: 'SN-26J152',
        stage: 'docs_uploaded',
        containers: [{ id: 'c1', containerNumber: 'WHSU8155936' }],
        shippedQtyByItemId: { 'it-7': '600' },
        bookingRequests: [
          {
            id: 'bk-1',
            readyDate: '2026-11-10',
            containerCount: 1,
            containerType: '40HQ',
            requestedAt: '2026-11-06T10:00:00Z',
          },
        ],
      },
    ]);

    const poShippedPartial = { ...PO_99_MZO, notes: shippedPoNotes };
    const analytics = computeSupplierAnalyticsAndBacklog({
      purchaseOrders: [PO_43_LZC, poShippedPartial],
      supplier: SHINAIER,
      supplierSkuMappings: SKU_MAPPINGS,
      yearFilter: 'all',
    });

    expect(analytics.availableYears).toEqual(['2026']);
    expect(analytics.kpis.totalOrderedUnits).toBe(1255 + 1255 + 490 + 900);
    expect(analytics.kpis.totalShippedUnits).toBe(600);
    expect(analytics.kpis.totalPendingUnits).toBe(1255 + 1255 + 490 + 300);
    expect(analytics.kpis.containersShipped).toBe(1);
    expect(analytics.openBacklogPos).toHaveLength(2);

    const gl01 = analytics.skuRows.find((r) => r.greenlandSku === 'GL01');
    expect(gl01.factorySku).toBe('SN-F180-6');
    expect(gl01.orderedQty).toBe(1390);
    expect(gl01.shippedQty).toBe(600);
    expect(gl01.pendingQty).toBe(790);
  });
});
