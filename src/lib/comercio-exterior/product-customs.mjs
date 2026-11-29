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

  return {
    origin_type: originType === 'national' ? 'national' : 'import',
    tariff_fraction: originType === 'national' ? '' : tariffFraction,
    igi_rate: originType === 'national' ? '' : igiRate,
    unit_cbm: unitCbm,
    cleanDescription,
  };
}

export function buildDescriptionWithCustoms(cleanDescription = '', customs = {}) {
  const base = String(cleanDescription || '').replace(CUSTOMS_TAG_REGEX, '').trim();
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
  };
  const tag = `[ADUANA:${JSON.stringify(meta)}]`;
  return base ? `${base}\n${tag}` : tag;
}
