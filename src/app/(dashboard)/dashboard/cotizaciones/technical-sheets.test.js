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

  test('generates a clean 2-page PDF when Cabina Plegable technical sheet is attached', async () => {
    const baseQuote = {
      brand: 'spaces',
      folio: 'COT-2026-0099',
      quote_date: '2026-12-21',
      validity_days: 15,
      currency: 'MXN',
      includes_iva: false,
      client_name: 'Juan Pérez',
      client_company: 'Constructora Norte',
      city: 'Saltillo, Coahuila',
      intro_text: 'Presentamos cotización de Cabina Plegable Modular 20 ft.',
      conditions: JSON.stringify(['50% anticipo, 50% contra entrega', 'Entrega en Saltillo']),
      notes: 'Precios sujetos a disponibilidad.',
      subtotal: 150000,
      iva_amount: 24000,
      total: 174000,
    };

    const items = [
      {
        name: 'Cabina Plegable Modular 20 ft',
        description: '5.80 m x 2.48 m x 2.56 m',
        unit_price: 150000,
        quantity: 1,
        quantity_unit: 'unidad',
        total: 150000,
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
