function fieldStatus(expected, declared, tolerance) {
  if (expected == null || expected === '' || declared == null || declared === '') {
    return { status: 'needs_review', difference: null };
  }

  if (typeof expected === 'number' && typeof declared === 'number') {
    if (!Number.isFinite(expected) || !Number.isFinite(declared)) {
      return { status: 'needs_review', difference: null };
    }
    const difference = declared - expected;
    return { status: Math.abs(difference) <= tolerance ? 'matches' : 'differs', difference };
  }

  return { status: expected === declared ? 'matches' : 'differs', difference: null };
}

// The caller normalizes units and identifiers before comparison.
export function compareProformaFields(fields) {
  return fields.map((field) => {
    const { expected, declared, tolerance = 0 } = field;
    if (!Number.isFinite(tolerance) || tolerance < 0) {
      throw new RangeError('Field tolerance must be finite and nonnegative');
    }
    return { ...field, ...fieldStatus(expected, declared, tolerance) };
  });
}

function cleanNum(str) {
  if (str == null || str === '') return '';
  const cleaned = String(str).replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? String(n) : '';
}

const MONTH_NAME_MAP = {
  JAN: '01', ENE: '01',
  FEB: '02',
  MAR: '03',
  APR: '04', ABR: '04',
  MAY: '05',
  JUN: '06',
  JUL: '07',
  AUG: '08', AGO: '08',
  SEP: '09', SEPT: '09', SET: '09',
  OCT: '10',
  NOV: '11',
  DEC: '12', DIC: '12',
};

// Normalizes common invoice/pedimento date formats (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, 22 OCT 2026, OCT 22 2026) to YYYY-MM-DD
export function normalizeDateToIso(raw = '') {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';

  // 1. ISO YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    const [, y, m, d] = iso;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (standard Mexican pedimento format)
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    let first = Number(dmy[1]);
    let second = Number(dmy[2]);
    const year = dmy[3];
    // If month slot > 12 and day slot <= 12, it was MM/DD/YYYY
    if (second > 12 && first <= 12) {
      return `${year}-${String(first).padStart(2, '0')}-${String(second).padStart(2, '0')}`;
    }
    return `${year}-${String(second).padStart(2, '0')}-${String(first).padStart(2, '0')}`;
  }

  // 3. DD MON YYYY (e.g. 22 OCT 2026 or 22/OCT/2026)
  const dMonY = s.match(/^(\d{1,2})[\s/.-]+([A-Z]{3,4})[\s/.,-]+(\d{4})$/);
  if (dMonY && MONTH_NAME_MAP[dMonY[2]]) {
    return `${dMonY[3]}-${MONTH_NAME_MAP[dMonY[2]]}-${String(dMonY[1]).padStart(2, '0')}`;
  }

  // 4. MON DD, YYYY (e.g. OCT 22, 2026)
  const monDY = s.match(/^([A-Z]{3,4})[\s/.-]+(\d{1,2})[\s,.-]+(\d{4})$/);
  if (monDY && MONTH_NAME_MAP[monDY[1]]) {
    return `${monDY[3]}-${MONTH_NAME_MAP[monDY[1]]}-${String(monDY[2]).padStart(2, '0')}`;
  }

  return '';
}

export function areDatesEquivalent(a = '', b = '') {
  const isoA = normalizeDateToIso(a);
  const isoB = normalizeDateToIso(b);
  if (isoA && isoB) return isoA === isoB;
  return (
    String(a || '').toUpperCase().replace(/[^0-9A-Z]/g, '') ===
    String(b || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  );
}

// Empty default array (manufacturers are loaded dynamically from Supabase `suppliers` table in /dashboard/fabricantes)
export const KNOWN_SUPPLIERS = [];

export function normalizeManufacturersList(rawList = []) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter(Boolean)
    .map((m) => {
      const address = String(m.address || '').trim();
      const zipFromAddr = address.match(/\b(\d{5,6})\b/);
      return {
        id: String(m.id || m.shortName || m.short_name || m.name || ''),
        shortName: String(m.shortName || m.short_name || m.company_name || m.name || '').trim(),
        name: String(m.name || m.company_name || m.shortName || m.short_name || '').trim(),
        taxId: String(m.taxId || m.tax_id || m.rfc || '').trim(),
        zipCode: String(m.zipCode || m.postal_code || m.zip_code || (zipFromAddr ? zipFromAddr[1] : '')).trim(),
        address,
        defaultIncoterm: String(m.defaultIncoterm || m.default_incoterm || 'FOB').trim(),
        notes: String(m.notes || ''),
      };
    })
    .filter((m) => m.name || m.shortName);
}

// Equivalence map for English/Spanish/SAAI address abbreviations
const ADDRESS_SYNONYMS = {
  BUILDING: 'BLDG',
  BLDG: 'BLDG',
  EDIFICIO: 'BLDG',
  ROAD: 'RD',
  RD: 'RD',
  STREET: 'ST',
  ST: 'ST',
  AVENUE: 'AVE',
  AVE: 'AVE',
  BOULEVARD: 'BLVD',
  BLVD: 'BLVD',
  ROOM: 'RM',
  RM: 'RM',
  FLOOR: 'FL',
  FL: 'FL',
  CHN: 'CHINA',
  CHINA: 'CHINA',
  MEX: 'MEXICO',
  MEXICO: 'MEXICO',
};

// SAAI formatting labels and optional administrative suffixes that may appear in invoice or pedimento without changing physical location
const ADDRESS_FILLER_WORDS = new Set([
  'ADD',
  'ADDRESS',
  'DOMICILIO',
  'NO',
  'NUM',
  'NUMERO',
  'NUMBER',
  'EXT',
  'EXTERIOR',
  'INT',
  'INTERIOR',
  'CP',
  'C',
  'P',
  'ZIP',
  'CODE',
  'POSTAL',
  'CITY',
  'PROVINCE',
  'PROV',
  'DISTRICT',
  'DIST',
  'TOWN',
  'COMMUNITY',
  'INTERSECTION',
  'OF',
  'AND',
  'THE',
  'REPUBLICA',
  'POPULAR',
  'ESTADOS',
  'UNIDOS',
  'MEXICANOS',
  'COL',
  'COLONIA',
  'DE',
  'DEL',
  'LA',
]);

export function tokenizeAddressFactors(rawAddress = '') {
  const normalized = String(rawAddress || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

  if (!normalized) return { factors: [], numbers: [], words: [] };

  const rawTokens = normalized.split(/\s+/).filter(Boolean);
  const factors = [];
  const numbers = [];
  const words = [];

  for (const tok of rawTokens) {
    if (ADDRESS_FILLER_WORDS.has(tok)) continue;
    const mapped = ADDRESS_SYNONYMS[tok] || tok;
    if (!factors.includes(mapped)) {
      factors.push(mapped);
      if (/^\d+$/.test(mapped)) {
        numbers.push(mapped);
      } else {
        words.push(mapped);
      }
    }
  }

  return { factors, numbers, words };
}

// Compares an expected address (from Invoice/Catalog) vs a declared address (from SAAI Pedimento Proforma)
// Order-independent: verifies that all numbers (street #, building #, zip code) and all core location words match.
export function compareAddressByFactors(expectedAddress = '', declaredAddress = '') {
  const expTrim = String(expectedAddress || '').trim();
  const decTrim = String(declaredAddress || '').trim();

  if (!expTrim || !decTrim) {
    return {
      status: 'pending',
      isMatch: false,
      isMismatch: false,
      matchedCount: 0,
      totalExpected: 0,
      expectedCount: 0,
      missingFactors: [],
      extraNumbers: [],
      summary: 'Por verificar',
      diffText: '',
    };
  }

  const exp = tokenizeAddressFactors(expTrim);
  const dec = tokenizeAddressFactors(decTrim);
  const decSet = new Set(dec.factors);
  const decWordsConcat = dec.words.join('');
  const expNumSet = new Set(exp.numbers);

  const missingFactors = exp.factors.filter((f) => {
    if (decSet.has(f)) return false;
    // If PDF/OCR glued two alphabetic words across a comma or line wrap (e.g. PARKDAOJIAO or GUANGDONGDONGGUAN), still match the word factor
    if (!/^\d+$/.test(f) && f.length >= 3 && decWordsConcat.includes(f)) {
      return false;
    }
    return true;
  });
  // Detect if proforma declared a different street number, building number, or zip code not in expected
  const extraNumbers = dec.numbers.filter((n) => !expNumSet.has(n));

  const matchedCount = exp.factors.length - missingFactors.length;
  const isMatch = exp.factors.length > 0 && missingFactors.length === 0 && extraNumbers.length === 0;
  const isMismatch = !isMatch;

  let summary = '';
  if (isMatch) {
    summary = `✓ OK (${matchedCount}/${exp.factors.length} factores)`;
  } else {
    const parts = [];
    if (missingFactors.length > 0) {
      parts.push(`Falta en proforma: ${missingFactors.join(', ')}`);
    }
    if (extraNumbers.length > 0) {
      parts.push(`Número distinto en proforma: ${extraNumbers.join(', ')}`);
    }
    summary = parts.join(' · ');
  }

  return {
    status: isMatch ? 'match' : 'mismatch',
    isMatch,
    isMismatch,
    matchedCount,
    totalExpected: exp.factors.length,
    expectedCount: exp.factors.length,
    missingFactors,
    extraNumbers,
    summary,
    diffText: isMatch ? '' : summary,
  };
}

// Extracts line items (partidas 001, 002, 003...) from Page 2 of a Mexican Pedimento Proforma
export function parseProformaPartidas(text = '') {
  const partidas = [];
  if (!text.includes('PARTIDAS')) return partidas;

  let afterPartidas = text.slice(text.indexOf('PARTIDAS'));
  const finIdx = afterPartidas.search(/FIN\s+DE\s+PEDIMENTO/i);
  if (finIdx !== -1) {
    afterPartidas = afterPartidas.slice(0, finIdx);
  }

  const blocks = [];
  const regexA = /\b(\d{8})\s*\n\s*(0\d{2})\s*\n\s*(\d{2})\s*\n[\s\S]*?(?=\b\d{8}\s*\n\s*0\d{2}\b|\*{4,}|FIN\s+DE\s+PEDIMENTO|$)/g;
  let m;
  while ((m = regexA.exec(afterPartidas))) {
    blocks.push({
      seq: Number(m[2]),
      fraction: m[1],
      nico: m[3],
      raw: m[0],
    });
  }

  if (blocks.length === 0) {
    const regexB = /\b(0\d{2})\s+(\d{8})\s+(\d{2})\b[\s\S]*?(?=\b0\d{2}\s+\d{8}\s+\d{2}\b|\*{4,}|FIN\s+DE\s+PEDIMENTO|$)/g;
    while ((m = regexB.exec(afterPartidas))) {
      blocks.push({
        seq: Number(m[1]),
        fraction: m[2],
        nico: m[3],
        raw: m[0],
      });
    }
  }

  // Format C (Altamira / SAAI Patente 3441 style): SEC without leading zeros on its own line (" 1\n94037003 00 0 1 6 50.000 ... IGI/IGE 25.000000")
  if (blocks.length === 0) {
    const regexC = /(?:^|\n)\s*(\d{1,3})\s*\n\s*(\d{8})\s+(\d{2})\b[\s\S]*?(?=(?:\n\s*\d{1,3}\s*\n\s*\d{8}\s+\d{2}\b)|\*{4,}|FIN\s+DE\s+PEDIMENTO|$)/g;
    while ((m = regexC.exec(afterPartidas))) {
      blocks.push({
        seq: Number(m[1]),
        fraction: m[2],
        nico: m[3],
        raw: m[0],
      });
    }
  }

  // Deduplicate by partida sequence number (SEC 001, 002...); keep the richest parsed entry per seq
  const bySeq = new Map();
  for (const b of blocks) {
    const qtyMatch = b.raw.match(/\b(\d+(?:,\d{3})*)\.000\b/);
    const igiMatch = b.raw.match(/IGI(?:\/IGE)?\s+([0-9]+(?:\.[0-9]+)?)\s+\d+\s+\d+\s+([0-9,]+)/i);
    const ivaMatch = b.raw.match(/IVA\s+([0-9]+(?:\.[0-9]+)?)\s+\d+\s+\d+\s+([0-9,]+)/i);
    const ccMatch = b.raw.match(/\b(?:C\.?C\.?|CUOTA\s+COMP)\s+([0-9]+(?:\.[0-9]+)?)\s+\d+\s+\d+\s+([0-9,]+)/i);
    const nomMatch = b.raw.match(/\b(NOM-[0-9A-Z-]+)\b/i);
    const countriesMatch = b.raw.match(/\b([A-Z]{3})\s*\n?\s*([A-Z]{3})\b/);

    const entry = {
      seq: b.seq,
      fraction: b.fraction,
      nico: b.nico,
      qty: qtyMatch ? Number(cleanNum(qtyMatch[1])) : null,
      igiRate: igiMatch ? Number(cleanNum(igiMatch[1])) : null,
      igiMxn: igiMatch ? Number(cleanNum(igiMatch[2])) : null,
      ivaRate: ivaMatch ? Number(cleanNum(ivaMatch[1])) : null,
      ivaMxn: ivaMatch ? Number(cleanNum(ivaMatch[2])) : null,
      ccMxn: ccMatch ? Number(cleanNum(ccMatch[2])) : 0,
      nom: nomMatch ? nomMatch[1].toUpperCase() : '',
      sellerCountry: countriesMatch ? countriesMatch[1] : 'CHN',
      originCountry: countriesMatch ? countriesMatch[2] : 'CHN',
    };
    const score = (e) =>
      (e.qty != null ? 2 : 0) + (e.igiRate != null ? 2 : 0) + (e.ivaRate != null ? 1 : 0) + (e.nom ? 1 : 0);
    const existing = bySeq.get(entry.seq);
    if (!existing || score(entry) > score(existing)) {
      bySeq.set(entry.seq, entry);
    }
  }

  for (const entry of bySeq.values()) {
    partidas.push(entry);
  }

  return partidas;
}

// Deterministic parser for Mexican Pedimento Proforma text (supports both inline and BSL/SAAI multi-line tabular PDFs)
export function parseProformaText(rawText = '') {
  const text = String(rawText || '').replace(/\r/g, '\n');
  if (!text.trim()) return {};

  const extracted = {};

  // 1. Reference (e.g. REF: MZ26-10003-00) & Pedimento Number (e.g. 26 16 3904 6013129)
  const pedMatch =
    text.match(/NUM(?:ERO|\.)?\s*DE?\s*PEDIMENTO[:\s]*([0-9]{2}\s+[0-9]{2}\s+[0-9]{4}\s+[0-9]{7})/i) ||
    text.match(/\b([0-9]{2}\s+[0-9]{2}\s+[0-9]{4}\s+[0-9]{7})\b/);
  if (pedMatch) extracted.pedimentoNumber = pedMatch[1].replace(/\s+/g, ' ').trim();

  const refMatch = text.match(/\b(MZ\d{2}-\d{4,5}-\d{2})\b/i);
  if (refMatch && !extracted.pedimentoNumber) {
    extracted.pedimentoNumber = refMatch[1].toUpperCase();
  }

  // 2. Tipo Operación / Clave Pedimento / Régimen / Aduana
  if (/\bIMP\b/.test(text)) extracted.operationType = 'IMP';
  else if (/\bEXP\b/.test(text)) extracted.operationType = 'EXP';

  const cveMatch = text.match(/CVE\.?\s*PED(?:IMENTO|IM)?[:\s]*([A-Z][0-9])/i) || text.match(/\b(A1|IN|AF|F4|V1)\b/);
  if (cveMatch) extracted.pedimentoKey = cveMatch[1].toUpperCase();

  const regMatch = text.match(/REGIMEN[:\s]*(IMD|ITE|EXD)/i) || text.match(/\b(IMD|ITE|EXD)\b/);
  if (regMatch) extracted.destinationKey = regMatch[1].toUpperCase();

  const CUSTOMS_OFFICE_BY_CODE = {
    '160': '160 · Manzanillo, Colima',
    '510': '510 · Lázaro Cárdenas, Michoacán',
    '810': '810 · Altamira, Tamaulipas',
    '430': '430 · Veracruz, Veracruz',
    '240': '240 · Nuevo Laredo, Tamaulipas',
    '470': '470 · AICM / Aeropuerto',
  };

  if (/MANZANILLO,\s*COLIMA/i.test(text)) {
    const secMatch = text.match(/DE\s*DESPACHO[:\s]*\n?\s*(\d{2,3})/i) || text.match(/\b(160|470)\b/);
    extracted.customsOffice = secMatch ? `${secMatch[1]} · Manzanillo, Colima` : 'Manzanillo, Colima';
  }

  // 3. BSL / SAAI Tabular Line: "9 20.00000 35248.000 160" or Altamira "9 18.42500 15,530.500 810"
  const bslHeaderLine = text.match(
    /\b(\d{1,2})\s+([12]\d\.\d{4,5})\s+(\d{1,3}(?:,\d{3})*(?:\.\d{3})?|\d+(?:\.\d{3})?)\s+(\d{2,3})\b/
  );
  if (bslHeaderLine) {
    extracted.declaredTdcPedimento = cleanNum(bslHeaderLine[2]);
    extracted.declaredGrossWeightKg = cleanNum(bslHeaderLine[3]);
    if (!extracted.customsOffice) {
      extracted.customsOffice =
        CUSTOMS_OFFICE_BY_CODE[bslHeaderLine[4]] || `${bslHeaderLine[4]} · Aduana ${bslHeaderLine[4]}`;
    }
  }

  if (!extracted.customsOffice) {
    const secDesp = text.match(/ADUANERA\s+DE\s+DESPACHO[:\s]*\n?\s*(\d{3})\b/i) || text.match(/ADUANA\s*E\/S[:\s]*\n?\s*(\d{3})\b/i);
    if (secDesp) {
      extracted.customsOffice =
        CUSTOMS_OFFICE_BY_CODE[secDesp[1]] || `${secDesp[1]} · Aduana ${secDesp[1]}`;
    }
  }

  if (!extracted.declaredTdcPedimento) {
    const tdcMatch =
      text.match(/TIPO\s*(?:DE\s*)?CAMBIO[:\s]*([12]\d\.[0-9]{4,5})/i) ||
      text.match(/\b([12]\d\.[0-9]{5})\b/);
    if (tdcMatch) extracted.declaredTdcPedimento = cleanNum(tdcMatch[1]);
  }
  if (!extracted.declaredGrossWeightKg) {
    const pesoMatch = text.match(/PESO\s*BRUTO[:\s]*([0-9,]+(?:\.[0-9]+)?)/i);
    if (pesoMatch) extracted.declaredGrossWeightKg = cleanNum(pesoMatch[1]);
  }

  // 4. Total de Bultos & Importer RFC / Name / Address (Generic for any Mexican importer)
  const importerBlockMatch = text.match(
    /\b([A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3})\s*\n\s*(\d{1,6})\s*\n\s*([A-Z0-9 .,;&-]+)\s*\n\s*(\d{2}\/\d{2}\/\d{4})/i
  );
  if (importerBlockMatch) {
    extracted.declaredImporterRfc = importerBlockMatch[1].toUpperCase();
    extracted.declaredPackages = cleanNum(importerBlockMatch[2]);
    extracted.declaredImporterName = importerBlockMatch[3].replace(/\s+/g, ' ').trim();
    extracted.declaredEntryDate = importerBlockMatch[4];
  } else {
    const rfcMatch =
      text.match(/Clave\s+en\s+el\s+RFC[:\s]*\n?\s*([A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3})\b/i) ||
      text.match(/RFC[:\s]*\n?\s*([A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3})\b/i) ||
      text.match(/\b(GPR\d{6}[A-Z0-9]{3})\b/i);
    if (rfcMatch) extracted.declaredImporterRfc = rfcMatch[1].toUpperCase();

    const bultosInline = text.match(
      /(?:TOTAL\s*DE\s*)?BULTOS[:\s]*(?:S\/M\s*)?(?:S\/N\s*)?([0-9,]+)\b/i
    );
    if (bultosInline && !/^[A-Z]+$/i.test(bultosInline[1])) {
      extracted.declaredPackages = cleanNum(bultosInline[1]);
    }
  }

  // Generic Importer Fiscal Address in SAAI header (between DOMICILIO: and VAL. SEGUROS, or directly via Mexican C.P. line on Page 1)
  const domIdx = text.search(/DOMICILIO\s*:/i);
  const valSegIdx = text.search(/VAL\.?\s*SEGUROS/i);
  if (domIdx !== -1 && valSegIdx !== -1 && valSegIdx > domIdx) {
    const domChunk = text
      .slice(domIdx, valSegIdx)
      .replace(/^DOMICILIO\s*:/i, '')
      .replace(/TASAS\s+A\s+NIVEL\s+PEDIMENTO[\s\S]*/i, '')
      .replace(/\b(?:DTA|PRV|CNT)\b[\s\S]*/i, '')
      .replace(/\bPAGO\s*\n\s*\d{2}\/\d{2}\/\d{4}/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const mexAddrMatch = domChunk.match(
      /([A-Z0-9 .,#-]+C\.?P\.?\s*\d{5}[A-Z0-9 .,()-]*?(?:MEXICO|MEX)(?:\s*\(ESTADOS\s*UNIDOS\s*MEXICANOS\))?)/i
    );
    if (mexAddrMatch) {
      extracted.declaredImporterAddress = mexAddrMatch[1].replace(/\s+/g, ' ').trim();
    } else if (domChunk.length > 10 && !/NOMBRE,\s*DENOMINACION/i.test(domChunk)) {
      extracted.declaredImporterAddress = domChunk;
    }
  }
  if (!extracted.declaredImporterAddress) {
    // Altamira layout prints labels first and values block below (RFC -> Importer Name -> Address with C.P. -> VALOR DECREMENTABLES)
    const page1Chunk = text.slice(0, Math.max(2500, text.search(/CUADRO\s+DE\s+LIQUIDACION/i)));
    const altImporterAddr = page1Chunk.match(
      /([A-Z0-9 .,#-]{8,}C\.?P\.?\s*\d{5}[\s\S]{3,100}?(?:MEXICO|MÉXICO))/i
    );
    if (altImporterAddr) {
      extracted.declaredImporterAddress = altImporterAddr[1].replace(/\s+/g, ' ').trim();
    }
  }
  if (!extracted.declaredImporterRfc) {
    const page1Rfc = text.slice(0, 2000).match(/\b([A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3})\b/);
    if (page1Rfc) extracted.declaredImporterRfc = page1Rfc[1].toUpperCase();
  }

  if (!extracted.declaredEntryDate) {
    const entryInline = text.match(/FECHA\s+(?:DE\s+)?ENTRADA[:\s]*(\d{2}\/\d{2}\/\d{4})/i);
    if (entryInline) extracted.declaredEntryDate = entryInline[1];
  }

  const paymentDateMatch =
    text.match(/FECHA\s+DE\s+PAGO[:\s]*(\d{2}\/\d{2}\/\d{4})/i) ||
    text.match(/\b(?:A1|IN|AF|F4|V1)\s*\n\s*(\d{2}\/\d{2}\/\d{4})\b/);
  if (paymentDateMatch) {
    extracted.declaredPaymentDate = paymentDateMatch[1];
  }

  // 5. Valores: VALOR DOLARES, VALOR ADUANA, PRECIO PAGADO/VALOR COMERCIAL
  const valDolInline = text.match(/VALOR\s*DOLARES[:\s]*\$?\s*([0-9,]+\.[0-9]{2})/i);
  if (valDolInline) extracted.declaredValorDolares = cleanNum(valDolInline[1]);

  const valAduInline = text.match(/VALOR\s*ADUANA[:\s]*\$?\s*([0-9,]{4,15})\b/i);
  if (valAduInline) extracted.declaredValorAduanaMxn = cleanNum(valAduInline[1]);

  const valComInline = text.match(/VALOR\s*COMERCIAL[:\s]*\$?\s*([0-9,]{4,15})\b/i);
  if (valComInline) extracted.declaredValorComercialMxn = cleanNum(valComInline[1]);

  const bslStackedValues = text.match(
    /\b([0-9]{1,3}(?:,[0-9]{3})+\.[0-9]{2})\s*\n\s*([0-9]{1,3}(?:,[0-9]{3})+)\s*\n\s*([0-9]{1,3}(?:,[0-9]{3})+)\b/
  );
  if (bslStackedValues) {
    extracted.declaredValorDolares = cleanNum(bslStackedValues[1]);
    extracted.declaredValorAduanaMxn = cleanNum(bslStackedValues[2]);
    extracted.declaredValorComercialMxn = cleanNum(bslStackedValues[3]);
  }

  // 6. Incrementables (VAL. SEGUROS | SEGUROS | FLETES | EMBALAJES | OTROS INCREMENTABLES)
  // Supports both plain integers ("1056757 1995 268857 0 0") and comma/decimal formatted ("339,893.00 1,013 169,510 0 0")
  const bslIncrLine = text.match(
    /\n\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{2})?|\d{4,10}(?:\.[0-9]{2})?)\s+([0-9,]+(?:\.[0-9]{2})?)\s+([0-9,]+(?:\.[0-9]{2})?)\s+0(?:\.00)?\s+0(?:\.00)?\b/
  );
  if (bslIncrLine) {
    extracted.declaredValSegurosMxn = cleanNum(bslIncrLine[1]);
    extracted.declaredSeguroMxn = cleanNum(bslIncrLine[2]);
    extracted.declaredFleteMxn = cleanNum(bslIncrLine[3]);
  } else {
    const fletesInline = text.match(/FLETES[:\s]*\$?\s*([0-9,]+(?:\.[0-9]+)?)/i);
    if (fletesInline) extracted.declaredFleteMxn = cleanNum(fletesInline[1]);
    const segurosInline = text.match(/(?:VAL\.?\s*)?SEGUROS[:\s]*\$?\s*([0-9,]+(?:\.[0-9]+)?)/i);
    if (segurosInline) extracted.declaredSeguroMxn = cleanNum(segurosInline[1]);
  }

  // Page 2 OBSERVACIONES Incrementables in USD (e.g. FLETE:$13,416.00 USD / SEGURO:$101.00 USD)
  const obsFleteUsdMatch = text.match(/FLETE\s*:\s*\$\s*([0-9,]+(?:\.[0-9]+)?)\s*USD/i);
  if (obsFleteUsdMatch) {
    extracted.declaredObsFleteUsd = cleanNum(obsFleteUsdMatch[1]);
  }
  const obsSeguroUsdMatch = text.match(/SEGURO\s*:\s*\$\s*([0-9,]+(?:\.[0-9]+)?)\s*USD/i);
  if (obsSeguroUsdMatch) {
    extracted.declaredObsSeguroUsd = cleanNum(obsSeguroUsdMatch[1]);
  }

  // 7. Cuadro de Liquidación (EFECTIVO / TOTAL and Cuota Compensatoria C.C. detection)
  const bslTotalBlock =
    text.match(/EFECTIVO\s+OTROS\s+TOTAL\s+([0-9,]{4,12})/i) ||
    text.match(/TOTAL\s*\n\s*([0-9]{1,3}(?:,[0-9]{3})+)\s*\n\s*\1/i) ||
    text.match(/EFECTIVO[:\s]*\$?\s*([0-9]{1,3}(?:,[0-9]{3})+)\b/i);
  if (bslTotalBlock) {
    extracted.declaredTotalLiquidationMxn = cleanNum(bslTotalBlock[1]);
  }

  const ccHeaderMatch = text.match(/\b(?:C\.?C\.?|CUOTA\s+COMPENSATORIA)\s+0\s+([1-9][0-9,]*)\b/i);
  extracted.declaredCcMxn = ccHeaderMatch ? cleanNum(ccHeaderMatch[1]) : '0';

  // 8. COVE, Folio MVE (MNVA), Factura, Fecha, Incoterm, VAL. MON. FACT, Proveedor, Tax ID, Domicilio Proveedor, Vinculación
  const mnvaMatch = text.match(/\b(MNVA[0-9A-Z]{6,14})\b/i);
  if (mnvaMatch) {
    extracted.declaredMnvaFolio = mnvaMatch[1].toUpperCase();
  }

  const coveMatch = text.match(/\b(COVE[0-9A-Z]{6,15})\b/i);
  if (coveMatch) {
    extracted.declaredCoveNumber = coveMatch[1].toUpperCase();
    const afterCove = text.slice(text.indexOf(coveMatch[0]) + coveMatch[0].length);
    const invBelow = afterCove.match(/^\s*\n\s*([A-Z0-9][A-Z0-9-]{4,20})\s*\n/i);
    if (invBelow && !/^(FECHA|FOB|USD|EXW|CIF)$/i.test(invBelow[1])) {
      extracted.declaredInvoiceNumber = invBelow[1].trim();
    }
  }

  const dateNearFob = text.match(
    /(?:([A-Z0-9][A-Z0-9/-]{3,24})\s+)?(\d{2}\/\d{2}\/\d{4})\s+(FOB|EXW|CIF|CFR|DAP|DDP)\s+(USD|EUR|MXN)\s+([0-9,]+\.[0-9]{2})/i
  );
  if (dateNearFob) {
    if (
      !extracted.declaredInvoiceNumber &&
      dateNearFob[1] &&
      !/^(FECHA|COVE[0-9A-Z]+|FOB|USD|EXW|CIF|VALOR|FACT)$/i.test(dateNearFob[1])
    ) {
      extracted.declaredInvoiceNumber = dateNearFob[1].trim();
    }
    extracted.declaredInvoiceDate = dateNearFob[2];
    extracted.declaredIncoterm = dateNearFob[3].toUpperCase();
    extracted.declaredValMonFactUsd = cleanNum(dateNearFob[5]);
  } else {
    const dateOnly = text.match(/COVE[0-9A-Z]+\s*\n\s*[A-Z0-9-]+\s*\n\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (dateOnly) extracted.declaredInvoiceDate = dateOnly[1];
    const incotermMatch = text.match(/\b(FOB|EXW|CIF|CFR|DAP|DDP)\s*\n\s*USD\s*\n\s*([0-9,]+\.[0-9]{2})/i);
    if (incotermMatch) {
      extracted.declaredIncoterm = incotermMatch[1].toUpperCase();
      extracted.declaredValMonFactUsd = cleanNum(incotermMatch[2]);
    }
  }

  // Supplier Tax ID, Name, Vinculación, and Address
  const supplierMatch = text.match(/\b([A-Z][A-Z0-9 .,]{4,55}(?:CO\.,?\s*LTD\.?|LIMITED|CORP\.))/);
  if (supplierMatch && !supplierMatch[1].includes('GREENLAND')) {
    extracted.declaredSupplierName = supplierMatch[1].replace(/\s+/g, ' ').trim();
  }

  const taxIdMatch = text.match(/\b(91[0-9A-Z]{15,18})\b/);
  if (taxIdMatch) {
    extracted.declaredSupplierTaxId = taxIdMatch[1];
    // Extract Supplier Address right after Tax ID up to NUM. CFDI / NUMERO DE ACUSE DE VALOR / VINCULACION
    const afterTax = text.slice(text.indexOf(taxIdMatch[0]) + taxIdMatch[0].length);
    const addrEndIdx = afterTax.search(
      /NUM\.?\s*CFDI\s*O\s*DOCUMENTO\s*EQUIVALENTE|N[UÚ]MERO\s+DE\s+ACUSE\s+DE\s+VALOR|\bVINCULACION\b/i
    );
    if (addrEndIdx > 0) {
      let rawSupplierAddr = afterTax.slice(0, addrEndIdx);
      // In Altamira format, supplier legal name appears right between Tax ID and Address on the same row — strip it so only the address remains
      if (extracted.declaredSupplierName) {
        const escapedName = extracted.declaredSupplierName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        rawSupplierAddr = rawSupplierAddr.replace(new RegExp(escapedName, 'i'), '');
      }
      rawSupplierAddr = rawSupplierAddr
        .replace(/\bVINCULACION\b/gi, '')
        .replace(/^\s*NO\s*$/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (rawSupplierAddr.length > 5) {
        extracted.declaredSupplierAddress = rawSupplierAddr;
      }
    }
  }

  const vincMatch = text.match(/VINCULACION\s*\n?\s*(NO|SI)\b/i);
  if (vincMatch) {
    extracted.declaredVinculacion = vincMatch[1].toUpperCase();
  }

  // 9. BL / Guía & Contenedores
  const guiaMatch =
    text.match(/(?:NO\.|N[UÚ]MERO)\s*\\?\(?GUIA\/ORDEN\s*EMBARQUE\\?\)?\/ID[:\s]*\n?\s*([A-Z0-9]{8,20})\b/i) ||
    text.match(/\bBL\s+(?:REV\s+)?([A-Z0-9]{8,20})\.pdf\b/i) ||
    text.match(/\b(ONEY[0-9A-Z]{8,16}|036[A-Z0-9]{8,16}|025[A-Z0-9]{7,16}|MAEU[0-9A-Z]{8,14}|COSU[0-9A-Z]{8,14}|MEDU[0-9A-Z]{8,14}|HLCU[0-9A-Z]{8,14})\b/i);
  if (guiaMatch) {
    extracted.declaredBlNumber = guiaMatch[1].toUpperCase().replace(/M$/, '');
  }

  const cntMatches = [...text.matchAll(/\b([A-Z]{3}U[0-9]{7})\b/g)].map((m) => m[1]);
  if (cntMatches.length > 0) {
    extracted.declaredContainers = [...new Set(cntMatches)].join(', ');
  }

  // 10. Partidas (Page 2)
  const partidas = parseProformaPartidas(text);
  if (partidas.length > 0) {
    extracted.declaredPartidas = partidas;
  }

  return extracted;
}

const DEFAULT_FMT_MXN = (val, decimals = 0) =>
  `$${Number(val || 0).toLocaleString('es-MX', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} MXN`;

/**
 * Single source of truth for the Pedimento Glosa verdict (UI banner + copyable broker instructions).
 * Guarantees that "GLOSA APROBADA / Proceder a pago y despacho" can NEVER be emitted with
 * zero checks matched or with mandatory fiscal/partida fields still unverified.
 */
export function evaluateGlosaDecision({
  scenario = {},
  glosaValueChecks = [],
  glosaDocChecks = { transport: [], commercial: [], importer: null },
  partidaComparisons = [],
  partidaCountMismatch = null,
  fractionPendingSkus = [],
  igiPendingSkus = [],
  mveCrossAudit = null,
  allChecksStats = { totalMatched: 0, totalMismatched: 0 },
  expectedLiquidation = 0,
  expectedWeight = 0,
  declaredWeight = 0,
  expectedPkgs = 0,
  declaredPkgs = 0,
  fmtMxn = DEFAULT_FMT_MXN,
} = {}) {
  const errors = [];

  for (const check of glosaValueChecks || []) {
    if (check.isMismatch) {
      const fmt = typeof check.format === 'function' ? check.format : (v) => String(v ?? '');
      errors.push(
        `• Corregir ${check.label}: la proforma declara ${fmt(check.declaredNum)} y el valor esperado es ${fmt(check.expected)} (diferencia: ${check.diff > 0 ? '+' : ''}${fmt(check.diff)}).`
      );
    }
  }

  const docChecksAll = [
    ...(glosaDocChecks?.transport || []),
    ...(glosaDocChecks?.commercial || []),
  ];
  for (const check of docChecksAll) {
    if (check.isMismatch) {
      if (check.isCriticalAddress) {
        errors.push(
          `• [CRÍTICO · Art. 151 VI y 184-A Ley Aduanera] Corregir ${check.label} (${check.diffText}): la proforma declara "${check.dec}" y según factura/directorio oficial los factores son "${check.exp}".`
        );
      } else {
        errors.push(
          `• Corregir ${check.label}: la proforma declara "${check.dec}" y según soporte documental debe ser "${check.exp}".`
        );
      }
    }
  }

  if (glosaDocChecks?.importer?.isMismatch) {
    errors.push(
      `• [CRÍTICO] Corregir Datos Fiscales del Importador en encabezado (${glosaDocChecks.importer.diffText}): debe ser ${glosaDocChecks.importer.expectedName || 'Razón Social del Importador'}, RFC ${glosaDocChecks.importer.expectedRfc || '—'}, ${glosaDocChecks.importer.expectedAddress || '—'}.`
    );
  }

  if (partidaCountMismatch) {
    errors.push(
      `• Discrepancia en total de partidas: el cotizador tiene ${partidaCountMismatch.activeCount} SKU(s) (${partidaCountMismatch.activeTotalQty.toLocaleString('es-MX')} PZA) y la proforma declara ${partidaCountMismatch.decCount} partida(s) (${partidaCountMismatch.declaredTotalQty.toLocaleString('es-MX')} PZA).`
    );
  }

  for (const pc of partidaComparisons || []) {
    if (pc.isMismatch && pc.decPartida) {
      const diffs = [];
      if (pc.fracMatch === false) {
        diffs.push(`Fracción dice ${pc.cleanDecFrac} y debe ser ${pc.cleanExpFrac}`);
      }
      if (pc.qtyMatch === false) {
        diffs.push(`Cantidad dice ${pc.decPartida.qty} PZA y debe ser ${pc.line.qty} PZA`);
      }
      if (pc.igiMatch === false) {
        diffs.push(`Tasa IGI dice ${pc.decPartida.igiRate}% y debe ser ${pc.line.igiRatePct}%`);
      }
      if (pc.hasCcError) {
        diffs.push(`Trae Cuota Compensatoria indebida por ${fmtMxn(pc.decPartida.ccMxn, 0)}`);
      }
      errors.push(
        `• Corregir Partida #${pc.seq} (${pc.line.sku} · ${pc.line.name}): ${diffs.join(' | ')}.`
      );
    }
  }

  if (fractionPendingSkus?.length > 0) {
    errors.push(
      `• Falta capturar Fracción Arancelaria en catálogo para SKU(s): ${fractionPendingSkus.join(', ')}.`
    );
  }
  if (igiPendingSkus?.length > 0) {
    errors.push(
      `• Falta capturar tasa de IGI (%) en catálogo para SKU(s): ${igiPendingSkus.join(', ')}.`
    );
  }

  if (mveCrossAudit?.mismatches?.length > 0) {
    for (const mc of mveCrossAudit.mismatches) {
      if (mc.id === 'mve_valor_aduana') {
        errors.push(
          `• [CRÍTICO · MVE Formato E2 · RGCE 1.5.1] ${mc.label}: MVE calcula ${mc.expected} vs. Proforma declara ${mc.declared}. ${mc.note}.`
        );
      }
    }
  }

  if (scenario?.glosaCustomNotes && String(scenario.glosaCustomNotes).trim()) {
    errors.push(`• Observación adicional: ${String(scenario.glosaCustomNotes).trim()}`);
  }

  // Mandatory checks that MUST be captured & verified on the proforma before green-lighting payment
  const missingRequired = [];
  const valueByKey = new Map((glosaValueChecks || []).map((c) => [c.key, c]));
  const requiredValues = [
    { key: 'declaredTdcPedimento', label: 'Tipo de Cambio del Pedimento' },
    { key: 'declaredValorAduanaMxn', label: 'Valor en Aduana (MXN)' },
    { key: 'declaredTotalLiquidationMxn', label: 'Total Efectivo Liquidación (MXN)' },
  ];
  for (const req of requiredValues) {
    const check = valueByKey.get(req.key);
    if (!check || !check.hasDeclared) {
      missingRequired.push(req.label);
    }
  }

  const activePartidas = partidaComparisons || [];
  const verifiedPartidasCount = activePartidas.filter((pc) => pc.isMatch).length;
  if (activePartidas.length > 0) {
    if (verifiedPartidasCount === 0) {
      missingRequired.push('Partidas del Pedimento (Página 2)');
    } else if (verifiedPartidasCount < activePartidas.length && !partidaCountMismatch) {
      missingRequired.push(
        `Partidas sin cotejar (${activePartidas.length - verifiedPartidasCount} de ${activePartidas.length})`
      );
    }
  } else {
    missingRequired.push('Al menos 1 SKU / partida activa en el cotizador');
  }

  const totalMatched = Number(allChecksStats?.totalMatched || 0);
  const totalMismatched = Number(allChecksStats?.totalMismatched || 0);
  const pedimentoRef = scenario?.pedimentoNumber || scenario?.title || 'el pedimento';

  if (errors.length > 0) {
    const issueCount = Math.max(errors.length, totalMismatched);
    return {
      status: 'rejected',
      canApprove: false,
      hasAnyIssue: true,
      errors,
      missingRequired,
      bannerMessage: `Se detectaron ${issueCount} discrepancia(s) u omisión(es) contra la proforma (${totalMatched} puntos sí coinciden).`,
      instructionsText: [
        `⚠ GLOSA CON OBSERVACIONES (${errors.length} corrección(es) solicitada(s) para ${pedimentoRef}):`,
        ...errors,
        `→ Solicito corregir los puntos anteriores y enviar proforma actualizada antes de pago.`,
      ].join('\n'),
    };
  }

  if (totalMatched === 0 || missingRequired.length > 0) {
    const pendingList =
      missingRequired.length > 0
        ? missingRequired
        : ['Cargar proforma PDF o capturar los valores declarados del pedimento'];
    return {
      status: 'incomplete',
      canApprove: false,
      hasAnyIssue: false,
      errors: [],
      missingRequired: pendingList,
      bannerMessage:
        totalMatched === 0
          ? 'Sube la proforma PDF o llena las columnas para ejecutar el cotejo automático (aún no aprobado).'
          : `Cotejo parcial (${totalMatched} punto(s) coinciden). Faltan campos obligatorios antes de dar visto bueno: ${pendingList.join(', ')}.`,
      instructionsText: [
        `⏳ GLOSA PENDIENTE / INCOMPLETA (${totalMatched} punto(s) cotejados para ${pedimentoRef} — NO AUTORIZAR PAGO TODAVÍA):`,
        ...pendingList.map((item) => `• Falta verificar contra proforma: ${item}.`),
        `→ Sube la proforma PDF completa o captura los campos obligatorios pendientes para poder emitir el visto bueno de glosa.`,
      ].join('\n'),
    };
  }

  const activeSummary = activePartidas
    .map(
      (pc) =>
        `Partida #${pc.seq} ${pc.line.sku} (${pc.line.qty} PZA · Fracción ${pc.line.fraction || '—'} · IGI ${pc.line.igiRatePct}%${pc.decPartida?.nom ? ` · ${pc.decPartida.nom}` : ''})`
    )
    .join(' | ');

  return {
    status: 'approved',
    canApprove: true,
    hasAnyIssue: false,
    errors: [],
    missingRequired: [],
    bannerMessage: `Glosa Verificada: ${totalMatched} puntos cotejados coinciden al 100% entre tus documentos y la proforma.`,
    instructionsText: [
      `✓ GLOSA APROBADA SIN DISCREPANCIAS (${totalMatched} puntos cotejados contra proforma ${scenario?.pedimentoNumber || scenario?.title || ''}):`,
      `• Valores, Tipo de Cambio (${scenario?.tdcPedimento || '—'}), Liquidación (${fmtMxn(expectedLiquidation, 0)}), BL (${scenario?.blNumber || scenario?.declaredBlNumber || '—'}), Contenedores (${scenario?.containers || scenario?.declaredContainers || '—'}), Peso Bruto (${(expectedWeight || declaredWeight).toLocaleString('es-MX')} kg), Bultos (${expectedPkgs || declaredPkgs}), Factura (${scenario?.invoiceNumber || scenario?.declaredInvoiceNumber || '—'}), COVE (${scenario?.coveNumber || scenario?.declaredCoveNumber || '—'}) y Domicilio Fiscal del Proveedor por factores verificados.`,
      activeSummary ? `• Partidas verificadas: ${activeSummary}.` : '',
      `→ Visto bueno de Glosa. Proceder a pago y despacho.`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
