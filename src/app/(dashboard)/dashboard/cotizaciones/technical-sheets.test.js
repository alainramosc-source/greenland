import { TextEncoder, TextDecoder } from 'util';
if (typeof global.TextEncoder === 'undefined') global.TextEncoder = TextEncoder;
if (typeof global.TextDecoder === 'undefined') global.TextDecoder = TextDecoder;

import {
  TECHNICAL_SHEETS,
  getTechnicalSheetByKey,
  listTechnicalSheetsForBrand,
  matchTechnicalSheetForTemplate,
} from './technical-sheets';
import generateQuotationPDF from './pdf-generator';

describe('Cotizaciones — Cabina Plegable technical sheet', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
  });

  test('matches Cabina Plegable templates under Greenland Spaces only', () => {
    expect(matchTechnicalSheetForTemplate({ brand: 'spaces', name: 'Cabina Plegable' })).toBe('cabina_plegable');
    expect(matchTechnicalSheetForTemplate({ brand: 'spaces', name: 'Cabina Plegable Modular 20 ft' })).toBe('cabina_plegable');
    expect(matchTechnicalSheetForTemplate({ brand: 'spaces', name: 'Casa Expandible 20 ft' })).toBe('');
    expect(matchTechnicalSheetForTemplate({ brand: 'products', name: 'Mesa Plegable 1.80' })).toBe('');
    expect(listTechnicalSheetsForBrand('spaces')).toHaveLength(1);
    expect(listTechnicalSheetsForBrand('products')).toHaveLength(0);
  });

  test('contains all 4 sections from technical spec sheet', () => {
    const sheet = getTechnicalSheetByKey('cabina_plegable');
    expect(sheet).toBe(TECHNICAL_SHEETS.cabina_plegable);
    expect(sheet.generalData.rows).toHaveLength(6);
    expect(sheet.technicalSpecs.items).toHaveLength(10);
    expect(sheet.electricalAccessories.rows).toHaveLength(6);
    expect(sheet.highlights.items).toHaveLength(4);
  });

  test('generates a clean 2-page PDF (no orphan QR page) matching COT-2026-230 layout', async () => {
    const baseQuote = {
      brand: 'spaces',
      folio: 'COT-2026-230',
      quote_date: '2026-12-21',
      validity_days: 15,
      currency: 'MXN',
      includes_iva: true,
      client_name: 'Victor Valdes Garcia',
      client_company: 'TRINITY RAIL',
      client_phone: '866 135 9471',
      client_email: 'Victor.ValdesGarcia@trin.net',
      city: 'Monclova, Coahuila',
      intro_text:
        'Agradecemos su interés en nuestras soluciones modulares GreenLand Spaces. A continuación presentamos nuestra propuesta comercial:',
      conditions: JSON.stringify([
        'Precios en Moneda Nacional (MXN), IVA incluido.',
        'Vigencia: 15 días naturales a partir de la fecha de emisión.',
        'Forma de pago: 50% anticipo, 50% contra entrega.',
        'Incluye entrega e instalación.',
        'No incluye maniobras de descarga ni maniobras especiales por condiciones del sitio.',
      ]),
      notes:
        'Instalación rápida en minutos. Materiales reciclables. Alto desempeño térmico y acústico. Usos múltiples sin obra civil.',
      subtotal: 81280,
      iva_amount: 0,
      total: 81280,
    };

    const items = [
      {
        sku: 'GL30',
        name: 'Folding Container / Cabina Plegable',
        description: 'Cabina plegable modular 20 ft',
        unit_price: 70000,
        quantity: 1,
        quantity_unit: 'pzs',
        total: 70000,
      },
      {
        name: 'Envío',
        unit_price: 9280,
        quantity: 1,
        quantity_unit: 'pzs',
        total: 9280,
      },
      {
        name: 'Instalación',
        unit_price: 2000,
        quantity: 1,
        quantity_unit: 'pzs',
        total: 2000,
      },
    ];

    const docWithout = await generateQuotationPDF({ quotation: baseQuote, items });
    expect(docWithout.getNumberOfPages()).toBe(1);

    const docWith = await generateQuotationPDF({
      quotation: { ...baseQuote, technical_sheet: 'cabina_plegable' },
      items,
    });
    expect(docWith.getNumberOfPages()).toBe(2);
  });
});
