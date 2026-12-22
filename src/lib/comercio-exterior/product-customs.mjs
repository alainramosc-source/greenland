// Parses and serializes product customs metadata (Origen: Importación/Nacional, Fracción Arancelaria, % IGI, m³)
// Works transparently with both dedicated DB columns (origin_type, tariff_fraction, igi_rate, unit_cbm)
// and structured metadata inside products.description so it persists even before DB migration is applied.

const CUSTOMS_TAG_REGEX = /\n?\[ADUANA:(\{[^\n\]]*\})\]\s*$/;

export function extractProductCustoms(product = {}) {
  let embedded = {};
  const rawDesc = String(product.description || '');
  const match = rawDesc.match(CUSTOMS_TAG_REGEX);
  if (match) {
    try {
      embedded = JSON.parse(match[1]);
    } catch {}
  }

  const cleanDescription = rawDesc.replace(CUSTOMS_TAG_REGEX, '').trim();

  const originType =
    product.origin_type ||
    embedded.origin_type ||
    'import'; // 'import' | 'national'

  const tariffFraction =
    product.tariff_fraction != null && product.tariff_fraction !== ''
      ? String(product.tariff_fraction).trim()
      : embedded.tariff_fraction
      ? String(embedded.tariff_fraction).trim()
      : '';

  const rawIgi =
    product.igi_rate != null && product.igi_rate !== ''
      ? product.igi_rate
      : embedded.igi_rate != null && embedded.igi_rate !== ''
      ? embedded.igi_rate
      : '';

  const igiRate =
    rawIgi !== '' && Number.isFinite(Number(rawIgi)) ? String(Number(rawIgi)) : '';

  const rawCbm =
    product.unit_cbm != null && product.unit_cbm !== ''
      ? product.unit_cbm
      : embedded.unit_cbm != null && embedded.unit_cbm !== ''
      ? embedded.unit_cbm
      : '';

  const unitCbm =
    rawCbm !== '' && Number(rawCbm) > 0 ? String(Number(rawCbm)) : '';

  const rawUnitsPerCarton =
    product.units_per_carton != null && product.units_per_carton !== ''
      ? product.units_per_carton
      : embedded.units_per_carton != null && embedded.units_per_carton !== ''
      ? embedded.units_per_carton
      : '';

  const unitsPerCarton =
    rawUnitsPerCarton !== '' && Number(rawUnitsPerCarton) >= 1
      ? String(Math.round(Number(rawUnitsPerCarton)))
      : '1';

  const exportDescriptionEn =
    product.export_description_en != null && String(product.export_description_en).trim() !== ''
      ? String(product.export_description_en).trim()
      : embedded.export_description_en
      ? String(embedded.export_description_en).trim()
      : '';

  const exportHsCode =
    product.export_hs_code != null && String(product.export_hs_code).trim() !== ''
      ? String(product.export_hs_code).trim()
      : embedded.export_hs_code
      ? String(embedded.export_hs_code).trim()
      : '';

  return {
    origin_type: originType === 'national' ? 'national' : 'import',
    tariff_fraction: originType === 'national' ? '' : tariffFraction,
    igi_rate: originType === 'national' ? '' : igiRate,
    unit_cbm: unitCbm,
    units_per_carton: unitsPerCarton,
    export_description_en: exportDescriptionEn,
    export_hs_code: originType === 'national' ? '' : exportHsCode,
    cleanDescription,
  };
}

export function buildDescriptionWithCustoms(cleanDescription = '', customs = {}) {
  const base = String(cleanDescription || '').replace(CUSTOMS_TAG_REGEX, '').trim();
  const parsedPcsPerCtn = Number(customs.units_per_carton);
  const meta = {
    origin_type: customs.origin_type === 'national' ? 'national' : 'import',
    tariff_fraction:
      customs.origin_type === 'national' ? '' : String(customs.tariff_fraction || '').trim(),
    igi_rate:
      customs.origin_type === 'national' || customs.igi_rate === '' || customs.igi_rate == null
        ? null
        : Number(customs.igi_rate),
    unit_cbm:
      customs.unit_cbm === '' || customs.unit_cbm == null || !(Number(customs.unit_cbm) > 0)
        ? null
        : Number(customs.unit_cbm),
    units_per_carton:
      Number.isFinite(parsedPcsPerCtn) && parsedPcsPerCtn >= 1 ? Math.round(parsedPcsPerCtn) : 1,
    ...(String(customs.export_description_en || '').trim()
      ? { export_description_en: String(customs.export_description_en).trim() }
      : {}),
    ...(customs.origin_type !== 'national' && String(customs.export_hs_code || '').trim()
      ? { export_hs_code: String(customs.export_hs_code).trim() }
      : {}),
  };
  const tag = `[ADUANA:${JSON.stringify(meta)}]`;
  return base ? `${base}\n${tag}` : tag;
}
