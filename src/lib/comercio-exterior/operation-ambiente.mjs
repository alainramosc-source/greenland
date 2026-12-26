// Engine for Foreign Trade Operations Ambiente (PO -> Manufacturer Portal -> Containers/Dispatches -> Regla 3.1.8 & Art. 81 RLA Compliance -> Customs Letters -> Quoter & Glosa)
import {
  DEFAULT_TERMINAL_TARIFFS,
  createDefaultClearanceEntry,
} from './customs-clearance.mjs';

export const OPERATION_STAGES = [
  { id: 'po_issued', step: 1, label: '1. OC Emitida', enLabel: '1. PO Issued', color: 'slate' },
  { id: 'in_production', step: 2, label: '2. Confirmada / Producción', enLabel: '2. Confirmed / In Production', color: 'blue' },
  { id: 'docs_uploaded', step: 3, label: '3. Factura 3.1.8 y Packing', enLabel: '3. Invoice & Packing Uploaded', color: 'indigo' },
  { id: 'in_transit', step: 4, label: '4. Embarcado (BL / Forwarder)', enLabel: '4. Shipped (BL / In Transit)', color: 'amber' },
  { id: 'customs_glosa', step: 5, label: '5. Puerto · Glosa y Cartas', enLabel: '5. Port · Customs Glosa', color: 'violet' },
  { id: 'dispatched', step: 6, label: '6. Despachado a Bodega', enLabel: '6. Customs Cleared', color: 'emerald' },
  { id: 'closed', step: 7, label: '7. Recibido y Expediente Cerrado', enLabel: '7. Received & Closed', color: 'green' },
];

export const REQUIRED_DOCUMENT_SLOTS = [
  {
    type: 'po',
    actor: 'importer',
    actorLabel: 'Importador / Compras',
    label: 'Orden de Compra / Contrato (Art. 81 VII RLA)',
    enLabel: 'Purchase Order / Contract',
    legalBasis: 'Art. 59 III LA y Art. 81 VII RLA',
    mandatory: true,
  },
  {
    type: 'pi_confirmation',
    actor: 'manufacturer',
    actorLabel: 'Fabricante',
    label: 'Acuse de Aceptación OC / Proforma Invoice (PI)',
    enLabel: 'Signed PO Confirmation / Proforma Invoice (PI)',
    legalBasis: 'Art. 64 LA y Art. 81 RLA (Acuerdo de voluntades)',
    mandatory: true,
  },
  {
    type: 'invoice',
    actor: 'manufacturer',
    actorLabel: 'Fabricante',
    label: 'Commercial Invoice / Documento Equivalente (COVE)',
    enLabel: 'Commercial Invoice (Final)',
    legalBasis: 'Art. 36-A I a) LA y Regla 3.1.8 RGCE',
    mandatory: true,
  },
  {
    type: 'packing_list',
    actor: 'manufacturer',
    actorLabel: 'Fabricante',
    label: 'Packing List (General y Desglose por Contenedor)',
    enLabel: 'Packing List (with Container Breakdown)',
    legalBasis: 'Art. 36-A I LA y Anexo 22 RGCE',
    mandatory: true,
  },
  {
    type: 'bl',
    actor: 'forwarder',
    actorLabel: 'Forwarder / Naviera',
    label: 'Bill of Lading (MBL / HBL Revalidado)',
    enLabel: 'Bill of Lading (B/L)',
    legalBasis: 'Art. 36-A I b) LA',
    mandatory: true,
  },
  {
    type: 'debit_note',
    actor: 'forwarder',
    actorLabel: 'Forwarder / Naviera',
    label: 'Debit Note / Factura de Flete Marítimo (Incrementable)',
    enLabel: 'Ocean Freight Debit Note / Invoice',
    legalBasis: 'Art. 65 LA (Incrementables)',
    mandatory: true,
  },
  {
    type: 'carta_318',
    actor: 'customs',
    actorLabel: 'Comercio Exterior',
    label: 'Carta Regla 3.1.8 / Carta No Previo / Aclaratoria',
    enLabel: 'Customs Letters (Rule 3.1.8 / No Previo)',
    legalBasis: 'Regla 3.1.8 RGCE',
    mandatory: false,
  },
  {
    type: 'swift_payment',
    actor: 'importer',
    actorLabel: 'Importador / Finanzas',
    label: 'Comprobante de Pago Bancario (SWIFT / T/T)',
    enLabel: 'Bank Payment Proof (SWIFT / T/T)',
    legalBasis: 'Art. 81 V RLA (Obligatorio MVE 2027)',
    mandatory: true,
  },
  {
    type: 'mve_acuse',
    actor: 'customs',
    actorLabel: 'Importador / VUCEM',
    label: 'Manifestación de Valor (Tradicional / Acuse MVE E2 · Folio MNVA)',
    enLabel: 'Value Manifest (Paper MV / Electronic MVE E2 Receipt)',
    legalBasis: 'RGCE 1.5.1 · Art. 59 III LA (Conservar 5 años)',
    mandatory: true,
  },
  {
    type: 'pedimento',
    actor: 'customs',
    actorLabel: 'Agencia Aduanal',
    label: 'Proforma y Pedimento Pagado + Acuses COVE/ED',
    enLabel: 'Customs Pedimento & VUCEM Receipts',
    legalBasis: 'Art. 36 y 59 LA',
    mandatory: true,
  },
];

const AMBIENTE_TAG_PREFIX = '<!--FT_AMBIENTE:';
const AMBIENTE_TAG_SUFFIX = '-->';

export const DEFAULT_CUSTOMS_OFFICES = [
  {
    code: '160',
    label: 'Aduana de Manzanillo (160)',
    shortName: 'MANZANILLO, COL.',
    titular: 'CAP.NAV.CG. DEM. RODOLFO TORRES CHAVEZ.',
    cargo: 'C. TITULAR DE LA ADUANA DE MANZANILLO, COL.',
  },
  {
    code: '510',
    label: 'Aduana de Lázaro Cárdenas (510)',
    shortName: 'LAZARO CARDENAS, MICH.',
    titular: 'ING. RAFAEL EDUARDO GARCIA URBINA',
    cargo: 'TITULAR DE LA ADUANA DE LAZARO CARDENAS',
  },
];

export const DEFAULT_CUSTOMS_BROKERS = [
  {
    patent: '3904',
    name: 'ROBERTO ROCHA GONZALEZ',
    agency: 'BSL NUEVO LAREDO, S.C. (Manzanillo)',
    rfc: '',
    emails: '',
    ccEmails: '',
  },
  {
    patent: '3772',
    name: 'MARIO H. VENEGAS CUBERO',
    agency: 'Lázaro Cárdenas',
    rfc: '',
    emails: '',
    ccEmails: '',
  },
  {
    patent: '1931',
    name: 'PAMELA GEORGINA ENCISO HERNANDEZ',
    agency: '',
    rfc: '',
    emails: '',
    ccEmails: '',
  },
];

export const DEFAULT_SHIPPING_INSTRUCTIONS_CONFIG = {
  forwarderName: 'Shenzhen HYT Supply Chain Co., Ltd.',
  forwarderContact: 'Matias Su',
  forwarderEmail: 'matias.s@hyt-scc.cn',
  forwarderCcEmails: '',
  internalBookingCcEmails: 'alain.ramos@greenland-products.com.mx',
  defaultPortOfLoading: 'NINGBO',
  defaultReleaseType: 'TLX RLS BL电放提单',
  defaultReleaseNote: '等通知电放',
  defaultServiceType: 'PORT TO PORT 港到港',
  defaultTransportType: 'FCL',
  defaultCustomsMode: '一般贸易',
  defaultCustomsNote: '我们自拉自报',
};

export function getDefaultImporterProfile(overrides = {}) {
  const base = {
    name: 'GREENLAND PRODUCTS, S.A. DE C.V.',
    rfc: 'GPR230911971',
    address:
      'BLVD. VITO ALESSIO ROBLES No. Ext. 3550 No. Int. 9 COL. NAZARIO S. ORTIZ GARZA, SALTILLO C.P. 25100 COAHUILA DE ZARAGOZA MEXICO (ESTADOS UNIDOS MEXICANOS)',
    cityState: 'Saltillo, Coahuila',
    legalRepName: 'Alain Alejandro Ramos Cervantes',
    legalRepTitlePrefix: 'LIC.',
    legalRepRfc: 'RACA880428L17',
    phone: '(844) 105 8692',
    email: 'alain.ramos@greenland-products.com.mx',
    notaryDeed:
      'escritura pública 451 de fecha 11 de septiembre de 2023, otorgada ante la fe del Notario Público Lic. José Rubén Villarreal González, Notario Público número 24 de la Ciudad de Piedras Negras, Coahuila de Zaragoza, México.',
    brands: ['GREENLAND'],
    letterheadLogoUrl: '/greenland-logo.png',
    letterheadBgDataUrl: '',
    signatureDataUrl: '',
    customsOffices: DEFAULT_CUSTOMS_OFFICES,
    customsBrokers: DEFAULT_CUSTOMS_BROKERS,
    shippingInstructionsConfig: { ...DEFAULT_SHIPPING_INSTRUCTIONS_CONFIG },
    terminalTariffs: DEFAULT_TERMINAL_TARIFFS,
  };
  const merged = { ...base, ...(overrides || {}) };
  merged.shippingInstructionsConfig = {
    ...DEFAULT_SHIPPING_INSTRUCTIONS_CONFIG,
    ...(overrides?.shippingInstructionsConfig || {}),
  };
  if (!Array.isArray(merged.brands) || merged.brands.length === 0) {
    merged.brands = ['GREENLAND'];
  }
  if (!Array.isArray(merged.customsOffices) || merged.customsOffices.length === 0) {
    merged.customsOffices = DEFAULT_CUSTOMS_OFFICES;
  }
  if (!Array.isArray(merged.customsBrokers) || merged.customsBrokers.length === 0) {
    merged.customsBrokers = DEFAULT_CUSTOMS_BROKERS;
  }
  if (!Array.isArray(merged.terminalTariffs) || merged.terminalTariffs.length === 0) {
    merged.terminalTariffs = DEFAULT_TERMINAL_TARIFFS;
  } else {
    // Auto-migrate legacy placeholder tariffs (TIMSA & APM LZC) to real 2026 CFDI values,
    // keep Contecon & SSA SEMAR 2026 tariffs intact (only filling missing emptyReturnPerContainer),
    // and ensure Hutchison LCT (lct_lzc) is available in the selector.
    const defaultById = new Map(DEFAULT_TERMINAL_TARIFFS.map((t) => [t.id, t]));
    merged.terminalTariffs = merged.terminalTariffs.map((t) => {
      const official = defaultById.get(t?.id);
      if (!official) return t;
      const isLegacyTimsaPlaceholder =
        t?.id === 'timsa_mzo' &&
        (Number(t.baseHandlingPerContainer) === 9800 ||
          (Number(t.storageAdminControlFee) === 4800 &&
            Number(t.storageBrackets?.[0]?.dailyRate) === 3050));
      const isLegacyApmLzcPlaceholder =
        t?.id === 'apm_lzc' &&
        Number(t.storageAdminControlFee) === 4600 &&
        Number(t.baseHandlingPerContainer) === 9600;
      if (
        t.storageAdminControlFee === undefined ||
        isLegacyTimsaPlaceholder ||
        isLegacyApmLzcPlaceholder
      ) {
        return {
          ...official,
          storageBrackets: official.storageBrackets.map((b) => ({ ...b })),
        };
      }
      if (t.emptyReturnPerContainer === undefined && official.emptyReturnPerContainer != null) {
        return { ...t, emptyReturnPerContainer: official.emptyReturnPerContainer };
      }
      return t;
    });
    if (!merged.terminalTariffs.some((t) => t?.id === 'lct_lzc')) {
      const lctDef = defaultById.get('lct_lzc');
      if (lctDef) {
        merged.terminalTariffs = [
          ...merged.terminalTariffs,
          { ...lctDef, storageBrackets: lctDef.storageBrackets.map((b) => ({ ...b })) },
        ];
      }
    }
  }
  return merged;
}

export function createDefaultAmbiente(po = {}, supplier = null, importerProfile = null) {
  const supplierContract = supplier ? extractSupplierContract(supplier) : null;
  const supplierPorts = Array.isArray(supplierContract?.loadingPorts)
    ? supplierContract.loadingPorts
    : [];
  const defaultBrand =
    (Array.isArray(importerProfile?.brands) && importerProfile.brands[0]) || 'GREENLAND';

  return {
    operationNumber: po.operation_number || '',
    customsBrokerRef: '',
    stage: po.status === 'received' ? 'closed' : po.status === 'sent' ? 'in_production' : 'po_issued',
    customsOfficeCode: '160',
    customsOffice: 'Aduana de Manzanillo (160)',
    brokerName: 'ROBERTO ROCHA GONZALEZ',
    brokerPatent: '3904',

    // 1. Art. 81 & 81-A RLA (Contract, PO & MVE Value Materiality)
    contractBackingType: 'contrato_digitalizado', // 'contrato_digitalizado' | 'marco_e15' | 'solo_oc' | 'sin_respaldo'
    contractFolio: supplier?.short_name
      ? `CM-2027-${String(supplier.short_name).toUpperCase().replace(/[^A-Z0-9]/g, '')}`
      : 'CM-2027-001',
    contractDate: '01/01/2027',
    contractValidUntil: '31/12/2027',
    e15Transmitted: false,
    vinculacion: 'NO',
    supplierAccepted: false,
    supplierAcceptedAt: '',
    supplierAcceptedBy: supplier?.contact_name || '',
    proformaInvoiceNumber: '',
    paymentTerms: supplier?.payment_terms || '30% T/T Anticipo, 70% T/T contra copia de BL',
    paymentProofsRef: '',
    royaltiesUsd: '0',
    commissionsUsd: '0',
    discountsUsd: '0',
    discountCreditNoteRef: '',
    priceMatchesPoConfirmed: true,

    // 2. Commercial Invoice / Documento Equivalente (Regla 3.1.8 RGCE - 8 Mandatory Points)
    invoiceNumber: '',
    invoiceDate: '',
    invoicePlaceOfIssue: supplier?.address || '',
    incoterm: supplier?.default_incoterm || 'FOB',
    incotermPort: '',
    originCountry: 'CHINA',
    umcLabel: 'PIEZA',
    currency: 'USD',
    invoiceOmittedIncoterm: false,
    invoiceOmittedPlaceOfIssue: false,
    invoiceShortDescriptionNeeds318: false,
    invoiceBrandModelStatus: 'declarado', // 'declarado' | 'sin_marca_modelo' | 'omitido_subsanar_318'
    brandName: defaultBrand,
    modelNotes: 'SEGÚN CATÁLOGO Y FACTURA',
    commercialDescriptionsNote: '',

    // 2b. Official Customs Letters customizations
    includePoInLetters: true,
    letterMerchandiseDescription: '',
    clarificationFraction: '94037003.00',
    clarificationDescription: 'MESA PLEGABLE DE PLASTICO',
    clarificationNom: 'NOM-133/3-SCFI-1999 (Únicamente corrales y/o encierros para infantes)',
    clarificationNomShort: 'NOM-133/3-SCFI-1999',
    clarificationReason: 'no se trata de corrales y/o encierros para infantes',
    clarificationUse: 'Venta al Público',

    // 3. Transport, Forwarder & Incrementables (Art. 65 LA)
    forwarderName: '',
    vesselVoyage: '',
    blNumber: '',
    etdDate: '',
    etaDate: '',
    oceanFreightPureUsd: '',
    oceanCarrierChargesUsd: '',
    forwardingFeeUsd: '',
    insuranceUsd: '',
    inlandFreightMxn: '',

    // 4. Container-by-Container Packing List & Multi-Dispatch (-00, -01)
    containers: [],

    // 4b. Multi-PO Consolidation (secondary PO IDs consolidated inside this same physical shipment / BL / Invoice)
    linkedPoIds: [],

    // 5. Maritime & Customs Clearance Tracking (by scope: 'ALL', '-00', '-01', etc.)
    clearanceByScope: {
      ALL: createDefaultClearanceEntry(),
    },
  };
}

function readRawAmbienteJsonFromPO(po = {}) {
  if (
    po?.ambiente_data &&
    typeof po.ambiente_data === 'object' &&
    Object.keys(po.ambiente_data).length > 0
  ) {
    return po.ambiente_data;
  }
  if (typeof po?.notes === 'string') {
    const startIdx = po.notes.indexOf(AMBIENTE_TAG_PREFIX);
    if (startIdx !== -1) {
      const endIdx = po.notes.indexOf(AMBIENTE_TAG_SUFFIX, startIdx);
      if (endIdx !== -1) {
        try {
          return JSON.parse(po.notes.slice(startIdx + AMBIENTE_TAG_PREFIX.length, endIdx));
        } catch {}
      }
    }
  }
  return null;
}

function normalizeSingleShipment(base, raw = {}, index = 1) {
  const merged = {
    ...base,
    ...(raw || {}),
    shipmentId: raw?.shipmentId || `emb-${index}`,
    shipmentIndex: index,
    shipmentLabel: raw?.shipmentLabel || `Emb. ${index}`,
    containers: Array.isArray(raw?.containers) ? raw.containers : [],
    linkedPoIds: Array.isArray(raw?.linkedPoIds)
      ? Array.from(new Set(raw.linkedPoIds.map((id) => String(id)).filter(Boolean)))
      : [],
    shippedQtyByItemId:
      raw?.shippedQtyByItemId && typeof raw.shippedQtyByItemId === 'object'
        ? raw.shippedQtyByItemId
        : {},
    bookingRequests: Array.isArray(raw?.bookingRequests) ? raw.bookingRequests : [],
  };

  if (merged.incotermPort === 'Shenzhen / Ningbo, China') {
    merged.incotermPort = base.incotermPort;
  }
  if (!merged.brandName || merged.brandName === 'SIN MARCA') {
    merged.brandName = base.brandName;
  }
  return merged;
}

// Extracts 1..N independent partial shipments from a PO (100% backward compatible with legacy single-object POs)
export function extractShipmentsFromPO(po = {}, supplier = null, importerProfile = null) {
  const base = createDefaultAmbiente(po, supplier, importerProfile);
  const stored = readRawAmbienteJsonFromPO(po);

  if (stored && Array.isArray(stored.shipments) && stored.shipments.length > 0) {
    return stored.shipments.map((s, idx) => normalizeSingleShipment(base, s, idx + 1));
  }

  return [normalizeSingleShipment(base, stored || {}, 1)];
}

export function extractAmbienteFromPO(po = {}, supplier = null, importerProfile = null) {
  return extractShipmentsFromPO(po, supplier, importerProfile)[0];
}

export function stripAmbienteTagFromNotes(notes = '') {
  if (typeof notes !== 'string') return '';
  let result = notes;
  while (true) {
    const startIdx = result.indexOf(AMBIENTE_TAG_PREFIX);
    if (startIdx === -1) break;
    const endIdx = result.indexOf(AMBIENTE_TAG_SUFFIX, startIdx);
    if (endIdx === -1) {
      result = result.slice(0, startIdx);
      break;
    }
    result = result.slice(0, startIdx) + result.slice(endIdx + AMBIENTE_TAG_SUFFIX.length);
  }
  return result.trim();
}

export function embedShipmentsInNotes(cleanNotes = '', shipments = []) {
  const base = stripAmbienteTagFromNotes(cleanNotes);
  const list = Array.isArray(shipments) && shipments.length > 0 ? shipments : [{}];
  const normalizedList = list.map((s, idx) => ({
    ...s,
    shipmentId: s.shipmentId || `emb-${idx + 1}`,
    shipmentIndex: idx + 1,
    shipmentLabel: s.shipmentLabel || `Emb. ${idx + 1}`,
  }));
  const payload = {
    multiShipmentVersion: 1,
    shipments: normalizedList,
  };
  const tag = `${AMBIENTE_TAG_PREFIX}${JSON.stringify(payload)}${AMBIENTE_TAG_SUFFIX}`;
  return base ? `${base}\n${tag}` : tag;
}

export function embedAmbienteInNotes(cleanNotes = '', ambiente = {}) {
  // Backward-compatible wrapper when saving a single flat ambiente object
  if (ambiente && Array.isArray(ambiente.shipments)) {
    return embedShipmentsInNotes(cleanNotes, ambiente.shipments);
  }
  return embedShipmentsInNotes(cleanNotes, [ambiente]);
}

const SKU_MODIFIER_SYNONYMS = {
  BLACK: ['BLACK', 'BLK', 'NEGRO', 'NEGRA'],
  BLK: ['BLACK', 'BLK', 'NEGRO', 'NEGRA'],
  NEGRO: ['BLACK', 'BLK', 'NEGRO', 'NEGRA'],
  NEGRA: ['BLACK', 'BLK', 'NEGRO', 'NEGRA'],
  WHITE: ['WHITE', 'WHT', 'BLANCO', 'BLANCA'],
  WHT: ['WHITE', 'WHT', 'BLANCO', 'BLANCA'],
  BLANCO: ['WHITE', 'WHT', 'BLANCO', 'BLANCA'],
  BLANCA: ['WHITE', 'WHT', 'BLANCO', 'BLANCA'],
  GREY: ['GREY', 'GRAY', 'GRIS'],
  GRAY: ['GREY', 'GRAY', 'GRIS'],
  GRIS: ['GREY', 'GRAY', 'GRIS'],
  BROWN: ['BROWN', 'CAFE', 'MARRON'],
  RATTAN: ['RATTAN', 'RATAN'],
};

function escapeSkuRegex(str = '') {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSkuSearchText(raw = '') {
  return String(raw || '')
    .toUpperCase()
    .replace(/[×✕]/g, 'X');
}

function hasWholeSkuWord(upperText, word) {
  if (!word) return false;
  const rx = new RegExp(`(?:^|[^A-Z0-9])${escapeSkuRegex(word)}(?=$|[^A-Z0-9])`);
  return rx.test(upperText);
}

function tokenizeSkuRef(tokenUpper = '') {
  return normalizeSkuSearchText(tokenUpper)
    .split(/\s+/)
    .map((w) => w.replace(/^[([{]+|[)\]}]+$/g, '').trim())
    .filter(Boolean);
}

function normalizeSkuRefList(skuRefs = []) {
  const list = [];
  for (const r of skuRefs || []) {
    if (!r) continue;
    if (typeof r === 'string') {
      const clean = r.trim();
      if (!clean) continue;
      const token = normalizeSkuSearchText(clean);
      list.push({
        token,
        label: clean.toUpperCase(),
        parts: tokenizeSkuRef(token),
      });
    } else if (r.token) {
      const token = normalizeSkuSearchText(String(r.token).trim());
      if (!token) continue;
      list.push({
        token,
        label: String(r.label || r.token).trim(),
        parts: tokenizeSkuRef(token),
        meta: r.meta,
      });
    }
  }
  // Most specific first: multi-word color/variant SKUs (e.g. "SN-C04 BLACK") BEFORE single-word base codes ("SN-C04R", "SN-C04")
  list.sort((a, b) => b.parts.length - a.parts.length || b.token.length - a.token.length);
  return list;
}

function matchesSkuRefInText(upperText, ref) {
  if (!upperText || !ref?.token) return false;
  if (hasWholeSkuWord(upperText, ref.token)) return true;
  if (ref.parts.length >= 2) {
    // Base SKU code (parts[0]) + EVERY modifier word anywhere in the row text
    // e.g. "SN-C04 BLACK" matches "SN-C04 FOLDING CHAIR BLACK", "SN-F180-6 GREY" matches "SN-F180-6 ... GRAY"
    if (!hasWholeSkuWord(upperText, ref.parts[0])) return false;
    for (let i = 1; i < ref.parts.length; i++) {
      const mod = ref.parts[i];
      const alts = SKU_MODIFIER_SYNONYMS[mod] || [mod];
      if (!alts.some((alt) => hasWholeSkuWord(upperText, alt))) return false;
    }
    return true;
  }
  return false;
}

export function matchSupplierSkuTokenInText(rawText, skuRefs = []) {
  const upper = normalizeSkuSearchText(rawText);
  if (!upper) return '';
  const refs = normalizeSkuRefList(skuRefs);
  for (const ref of refs) {
    if (matchesSkuRefInText(upper, ref)) {
      return ref.label;
    }
  }
  return '';
}

export function matchAllSupplierSkuTokensInText(rawText, skuRefs = []) {
  const upper = normalizeSkuSearchText(rawText);
  if (!upper) return [];
  const refs = normalizeSkuRefList(skuRefs);
  const hits = [];
  const matchedBaseTokens = new Set();
  for (const ref of refs) {
    if (ref.parts.length === 1 && matchedBaseTokens.has(ref.parts[0])) continue;
    if (matchesSkuRefInText(upper, ref)) {
      if (!hits.includes(ref.label)) hits.push(ref.label);
      if (ref.parts.length >= 2) matchedBaseTokens.add(ref.parts[0]);
    }
  }
  return hits;
}

function extractExplicitInternalSkuCode(label = '', knownInternalNormSet = null) {
  const m = String(label || '').trim().match(/\(([A-Z0-9._-]+)\)\s*$/i);
  if (!m) return '';
  const code = m[1].trim().toUpperCase();
  const codeNorm = code.replace(/[^A-Z0-9]/g, '');
  if (/^GL\d+[A-Z0-9-]*$/i.test(code)) return codeNorm;
  if (knownInternalNormSet && knownInternalNormSet.has(codeNorm)) return codeNorm;
  return '';
}

function parseSkuQtySegment(seg = '') {
  const clean = String(seg || '').trim();
  if (!clean) return null;
  // Prefer explicit trailing ": qty" or "= qty" so dimensions like "3×3 FOLDING TENT (GL43): 745" NEVER split on "3×3"!
  const m =
    clean.match(/^(.+?)\s*[:=]\s*([\d,]+(?:\.\d+)?)\s*(?:PZA|PCS|CTNS?|CAJAS?|UNITS?)?\s*$/i) ||
    clean.match(/^(.+?)\s+(?:[xX×]|-)\s+([\d,]+(?:\.\d+)?)\s*(?:PZA|PCS|CTNS?|CAJAS?|UNITS?)?\s*$/i);
  if (!m) return null;
  const label = m[1].trim();
  const qty = Number(String(m[2]).replace(/,/g, '')) || 0;
  if (!label || qty <= 0) return null;
  return { label, qty };
}

// Detects any SKUs loaded inside containers that were NOT originally on the PO (e.g. extra GL06 tables added to fill a 40HQ)
// and appends them as synthetic PO item rows (quantity: 0, isExtraNotInPo: true) with catalog name & FOB price so they appear
// automatically in Supplier Portal, Foreign Trade Admin, PO Balance, Official Letters & Quoter!
export function augmentPoItemsWithContainerExtras({
  poItems = [],
  shipments = [],
  supplierSkuMappings = [],
  products = [],
} = {}) {
  const baseItems = Array.isArray(poItems) ? [...poItems] : [];
  const norm = (s) =>
    String(s || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

  const existingKeys = new Set();
  const existingProductIds = new Set();
  const knownInternalNorms = new Set();
  for (const it of baseItems) {
    if (it.product_id) existingProductIds.add(String(it.product_id));
    const intSku = it.sku || it.products?.sku || '';
    if (intSku) {
      existingKeys.add(norm(intSku));
      knownInternalNorms.add(norm(intSku));
    }
    if (it.supplier_sku) existingKeys.add(norm(it.supplier_sku));
    const mapRow = (supplierSkuMappings || []).find(
      (m) => m.product_id && String(m.product_id) === String(it.product_id)
    );
    if (mapRow?.supplier_sku) existingKeys.add(norm(mapRow.supplier_sku));
  }
  for (const m of supplierSkuMappings || []) {
    const iSku = m.internal_sku || m.sku || m.products?.sku || '';
    if (iSku) knownInternalNorms.add(norm(iSku));
  }
  for (const p of products || []) {
    if (p.sku) knownInternalNorms.add(norm(p.sku));
  }

  // Sort mappings & catalog products longest-SKU-first for unambiguous matching
  const sortedMappings = [...(supplierSkuMappings || [])].sort(
    (a, b) =>
      Math.max(String(b.supplier_sku || '').length, String(b.internal_sku || '').length) -
      Math.max(String(a.supplier_sku || '').length, String(a.internal_sku || '').length)
  );
  const sortedProducts = [...(products || [])].sort(
    (a, b) => String(b.sku || '').length - String(a.sku || '').length
  );

  // Build specificity-ordered lookup refs for all known mappings/products so "SN-C04 BLACK" beats "SN-C04"
  const mappingLookupRefs = [];
  for (const row of sortedMappings) {
    if (row.supplier_sku) {
      mappingLookupRefs.push({ token: String(row.supplier_sku).trim(), label: `map:${row.product_id || norm(row.supplier_sku)}`, meta: row });
    }
    const iSku = row.internal_sku || row.sku || row.products?.sku || '';
    if (iSku) {
      mappingLookupRefs.push({ token: String(iSku).trim(), label: `map:${row.product_id || norm(iSku)}`, meta: row });
    }
  }
  const normalizedMappingLookupRefs = normalizeSkuRefList(mappingLookupRefs);

  const addedExtraKeys = new Set();
  const shList = Array.isArray(shipments) ? shipments : shipments ? [shipments] : [];

  for (const sh of shList) {
    for (const cnt of sh?.containers || []) {
      const raw = String(cnt?.skuBreakdownText || '').trim();
      if (!raw) continue;
      const segments = raw
        .split(/(?:,(?!\d{3}(?!\d))|[;|\n])+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const seg of segments) {
        const parsedSeg = parseSkuQtySegment(seg);
        if (!parsedSeg) continue;
        const leftLabel = parsedSeg.label;
        const qty = parsedSeg.qty;
        const leftNorm = norm(leftLabel);
        if (!leftNorm || qty <= 0) continue;

        const explicitParenNorm = extractExplicitInternalSkuCode(leftLabel, knownInternalNorms);

        // Already belongs to an original PO item?
        let matchedExisting = explicitParenNorm
          ? existingKeys.has(explicitParenNorm)
          : existingKeys.has(leftNorm);

        // Resolve via specificity-ordered token matcher BEFORE any naive substring fallback
        // so "SN-C04 BLACK" never falsely collides with a PO item that only has "SN-C04" (GL03).
        let tokenMatchedMapRow = null;
        if (!explicitParenNorm) {
          const upperLeft = normalizeSkuSearchText(leftLabel);
          for (const ref of normalizedMappingLookupRefs) {
            if (matchesSkuRefInText(upperLeft, ref)) {
              tokenMatchedMapRow = ref.meta;
              break;
            }
          }
          if (tokenMatchedMapRow?.product_id && existingProductIds.has(String(tokenMatchedMapRow.product_id))) {
            matchedExisting = true;
          } else if (tokenMatchedMapRow) {
            const tmInt = norm(tokenMatchedMapRow.internal_sku || tokenMatchedMapRow.sku || tokenMatchedMapRow.products?.sku);
            if (tmInt && existingKeys.has(tmInt)) matchedExisting = true;
          }
        }

        if (!matchedExisting && !explicitParenNorm && !tokenMatchedMapRow) {
          for (const k of existingKeys) {
            if (k.length >= 3 && leftNorm.includes(k)) {
              matchedExisting = true;
              break;
            }
          }
        }
        if (matchedExisting) continue;

        // Look up in supplierSkuMappings first (exact paren code or specificity token match), then catalog products
        let mapHit = explicitParenNorm
          ? sortedMappings.find((row) => {
              const iNorm = norm(row.internal_sku || row.sku || row.products?.sku);
              return iNorm === explicitParenNorm;
            })
          : tokenMatchedMapRow ||
            sortedMappings.find((row) => {
              const sNorm = norm(row.supplier_sku);
              const iNorm = norm(row.internal_sku || row.sku || row.products?.sku);
              return (
                (sNorm.length >= 3 && leftNorm.includes(sNorm)) ||
                (iNorm.length >= 3 && leftNorm.includes(iNorm))
              );
            });
        let prodHit = mapHit?.product_id
          ? sortedProducts.find((p) => String(p.id) === String(mapHit.product_id))
          : explicitParenNorm
          ? sortedProducts.find((p) => norm(p.sku) === explicitParenNorm)
          : sortedProducts.find((p) => {
              const pNorm = norm(p.sku);
              return pNorm.length >= 3 && leftNorm.includes(pNorm);
            });

        if (mapHit?.product_id && existingProductIds.has(String(mapHit.product_id))) continue;
        if (prodHit?.id && existingProductIds.has(String(prodHit.id))) continue;

        const internalSku =
          mapHit?.internal_sku ||
          mapHit?.products?.sku ||
          prodHit?.sku ||
          (leftLabel.match(/\(([A-Z0-9._-]+)\)/i)?.[1] || leftLabel).toUpperCase();
        const supplierSku =
          mapHit?.supplier_sku ||
          (leftLabel.includes('(') ? leftLabel.split('(')[0].trim() : '');
        const productName =
          mapHit?.product_name ||
          mapHit?.products?.name ||
          prodHit?.name ||
          leftLabel;
        const unitPriceUsd =
          Number(mapHit?.unit_price_usd) ||
          Number(prodHit?.fob_price_usd) ||
          0;
        const extraKey = prodHit?.id
          ? `pid:${prodHit.id}`
          : mapHit?.product_id
          ? `pid:${mapHit.product_id}`
          : `sku:${norm(internalSku)}`;

        if (addedExtraKeys.has(extraKey)) continue;
        addedExtraKeys.add(extraKey);
        if (mapHit?.product_id) existingProductIds.add(String(mapHit.product_id));
        if (prodHit?.id) existingProductIds.add(String(prodHit.id));
        if (internalSku) existingKeys.add(norm(internalSku));
        if (supplierSku) existingKeys.add(norm(supplierSku));

        baseItems.push({
          id: `extra-sku-${mapHit?.product_id || prodHit?.id || norm(internalSku)}`,
          product_id: mapHit?.product_id || prodHit?.id || null,
          sku: internalSku,
          supplier_sku: supplierSku,
          name: productName,
          products: { sku: internalSku, name: productName },
          quantity: 0,
          unit_price_usd: unitPriceUsd,
          tariff_fraction: prodHit?.tariff_fraction || '',
          igi_rate: prodHit?.igi_rate || '',
          unit_cbm: prodHit?.unit_cbm || '',
          isExtraNotInPo: true,
        });
      }
    }
  }

  return baseItems;
}

// Extracts per-PO-item quantities from container skuBreakdownText (e.g. "GL43: 745", "GL12: 295, GL13: 273")
export function extractSkuQtyMapFromContainers(
  containers = [],
  poItems = [],
  supplierSkuMappings = []
) {
  const skuToItems = new Map();
  const knownInternalNorms = new Set();
  const rawTokenRefs = [];
  const norm = (s) =>
    String(s || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

  const registerKey = (rawKey, item, isInternal = false) => {
    const cleanRaw = String(rawKey || '').trim();
    const k = norm(cleanRaw);
    if (!k) return;
    if (isInternal) knownInternalNorms.add(k);
    if (!skuToItems.has(k)) skuToItems.set(k, []);
    const arr = skuToItems.get(k);
    if (!arr.some((x) => x.id === item.id)) arr.push(item);
    rawTokenRefs.push({ token: cleanRaw, label: k });
  };

  for (const it of poItems || []) {
    const internalSku = it.sku || it.products?.sku || '';
    if (internalSku) registerKey(internalSku, it, true);
    if (it.supplier_sku) registerKey(it.supplier_sku, it);
    const mapRow = (supplierSkuMappings || []).find(
      (m) => m.product_id && m.product_id === it.product_id
    );
    if (mapRow?.supplier_sku) {
      registerKey(mapRow.supplier_sku, it);
    }
  }
  const sortedTokenRefs = normalizeSkuRefList(rawTokenRefs);

  const counts = {};
  let totalMatchedQty = 0;

  for (const cnt of containers || []) {
    const raw = String(cnt?.skuBreakdownText || '').trim();
    if (!raw) continue;
    // Split entries on commas/semicolons/newlines WITHOUT splitting thousands commas inside numbers like "1,209" or "2,508"!
    const segments = raw
      .split(/(?:,(?!\d{3}(?!\d))|[;|\n])+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const seg of segments) {
      // Match "GL43: 745", "GL43 = 745", "GL43 x 745", "GL43 - 745", "3×3 FOLDING TENT (HEXAGONAL) (GL43): 745"
      const parsedSeg = parseSkuQtySegment(seg);
      if (!parsedSeg) continue;
      const skuKey = norm(parsedSeg.label);
      const qty = parsedSeg.qty;
      if (!skuKey || qty <= 0) continue;

      const explicitParenNorm = extractExplicitInternalSkuCode(parsedSeg.label, knownInternalNorms);
      let matchedItems = explicitParenNorm
        ? skuToItems.get(explicitParenNorm)
        : skuToItems.get(skuKey);

      if ((!matchedItems || matchedItems.length === 0) && !explicitParenNorm) {
        // Specificity-ordered token matcher (e.g. "SN-C04 FOLDING CHAIR BLACK" -> "SN-C04 BLACK" before "SN-C04")
        const upperSegLabel = normalizeSkuSearchText(parsedSeg.label);
        for (const ref of sortedTokenRefs) {
          if (matchesSkuRefInText(upperSegLabel, ref)) {
            matchedItems = skuToItems.get(ref.label);
            if (matchedItems && matchedItems.length > 0) break;
          }
        }
      }
      if ((!matchedItems || matchedItems.length === 0) && !explicitParenNorm) {
        // Fallback: longest known SKU/factory-ref first so e.g. "3×3 FOLDING TENT (HEXAGONAL)" beats short codes
        const sortedEntries = Array.from(skuToItems.entries()).sort(
          (a, b) => b[0].length - a[0].length
        );
        for (const [k, itemsArr] of sortedEntries) {
          if (k.length >= 3 && skuKey.includes(k)) {
            matchedItems = itemsArr;
            break;
          }
        }
      }
      if (matchedItems && matchedItems.length > 0) {
        if (matchedItems.length === 1) {
          const itemId = matchedItems[0].id;
          counts[itemId] = (counts[itemId] || 0) + qty;
        } else {
          // Multi-PO consolidation with shared SKU: allocate FIFO up to each PO item's ordered qty,
          // placing any residual overflow on the final item so zero units are ever lost.
          let remainingToAssign = qty;
          for (let i = 0; i < matchedItems.length && remainingToAssign > 0; i++) {
            const candidate = matchedItems[i];
            const alreadyAssigned = counts[candidate.id] || 0;
            const capacity = Math.max(0, (Number(candidate.quantity) || 0) - alreadyAssigned);
            const isLast = i === matchedItems.length - 1;
            const take = isLast ? remainingToAssign : Math.min(remainingToAssign, capacity);
            if (take > 0) {
              counts[candidate.id] = alreadyAssigned + take;
              remainingToAssign -= take;
            }
          }
        }
        totalMatchedQty += qty;
      }
    }
  }

  if (totalMatchedQty <= 0) {
    return { qtyByItemId: {}, totalMatchedQty: 0 };
  }

  const qtyByItemId = {};
  for (const it of poItems || []) {
    qtyByItemId[it.id] = counts[it.id] || 0;
  }
  return { qtyByItemId, totalMatchedQty };
}

// Builds a unified item list combining the primary PO items + all items from secondary POs consolidated
// inside the same physical shipment (linkedPoIds), preserving each item's real purchase_order_items ID
// and tagging sourcePoId / sourcePoNumber / isLinkedPoItem for clear UI & cross-PO balance tracking.
export function buildConsolidatedPoItems({
  primaryPo = null,
  primaryItems = [],
  linkedPoIds = [],
  allOrders = [],
  products = [],
} = {}) {
  const primaryIdStr = primaryPo?.id != null ? String(primaryPo.id) : '';
  const baseItems = (primaryItems || []).map((it) => ({
    ...it,
    sourcePoId: it.sourcePoId || primaryPo?.id || '',
    sourcePoNumber: it.sourcePoNumber || primaryPo?.po_number || '',
    isLinkedPoItem: Boolean(it.isLinkedPoItem),
  }));

  const cleanLinkedIds = Array.from(
    new Set((linkedPoIds || []).map((id) => String(id)).filter((id) => id && id !== primaryIdStr))
  );
  if (cleanLinkedIds.length === 0) return baseItems;

  const seenItemIds = new Set(baseItems.map((it) => String(it.id)));
  const extraLinkedItems = [];

  for (const linkedId of cleanLinkedIds) {
    const linkedPo = (allOrders || []).find((o) => String(o.id) === linkedId);
    if (!linkedPo || !Array.isArray(linkedPo.items)) continue;
    for (const it of linkedPo.items) {
      if (seenItemIds.has(String(it.id))) continue;
      seenItemIds.add(String(it.id));
      const catProd = (products || []).find((p) => p.id === it.product_id);
      extraLinkedItems.push({
        ...it,
        sku: it.sku || it.products?.sku || catProd?.sku || '',
        name: it.name || it.products?.name || catProd?.name || '',
        tariff_fraction: it.tariff_fraction || catProd?.tariff_fraction || '',
        igi_rate: it.igi_rate ?? catProd?.igi_rate ?? '',
        unit_cbm: it.unit_cbm ?? catProd?.unit_cbm ?? '',
        sourcePoId: linkedPo.id,
        sourcePoNumber: linkedPo.po_number || '',
        isLinkedPoItem: true,
      });
    }
  }

  return [...baseItems, ...extraLinkedItems];
}

// Scans all other POs whose shipments have consolidated targetPo.id in linkedPoIds,
// returning exact per-item quantities already shipped inside those host shipments so
// the partial/secondary PO's remaining balance automatically reflects them!
export function computeCrossPoOutboundShipments({
  targetPo = null,
  allOrders = [],
  manufacturers = [],
  importerProfile = null,
  products = [],
  supplierSkuMappings = [],
} = {}) {
  if (!targetPo?.id) {
    return {
      externalShipments: [],
      externalShippedByItemId: {},
      totalExternalUnits: 0,
      totalExternalUsd: 0,
    };
  }

  const targetIdStr = String(targetPo.id);
  const targetItems = Array.isArray(targetPo.items) ? targetPo.items : [];
  const targetItemById = new Map(targetItems.map((it) => [String(it.id), it]));
  const externalShippedByItemId = {};
  const externalShipments = [];
  let totalExternalUnits = 0;
  let totalExternalUsd = 0;

  for (const otherPo of allOrders || []) {
    if (!otherPo?.id || String(otherPo.id) === targetIdStr) continue;
    const sup =
      (manufacturers || []).find((m) => String(m.id) === String(otherPo.supplier_id)) || null;
    const otherShipments = extractShipmentsFromPO(otherPo, sup, importerProfile);
    const otherBaseItems = (otherPo.items || []).map((it) => {
      const catProd = (products || []).find((p) => p.id === it.product_id);
      return {
        ...it,
        sku: it.sku || it.products?.sku || catProd?.sku || '',
        name: it.name || it.products?.name || catProd?.name || '',
      };
    });

    for (const sh of otherShipments) {
      const linked = Array.isArray(sh.linkedPoIds) ? sh.linkedPoIds.map(String) : [];
      if (!linked.includes(targetIdStr)) continue;

      const consolidated = buildConsolidatedPoItems({
        primaryPo: otherPo,
        primaryItems: otherBaseItems,
        linkedPoIds: linked,
        allOrders,
        products,
      });
      const { map } = getShipmentItemQtyMap(consolidated, sh, supplierSkuMappings);
      const qtyByItemId = {};
      let shUnits = 0;
      let shUsd = 0;

      for (const [idStr, tItem] of targetItemById.entries()) {
        let q = 0;
        if (map && map[tItem.id] != null) {
          q = Number(map[tItem.id]) || 0;
        } else if (sh?.shippedQtyByItemId?.[tItem.id] != null) {
          q = Number(sh.shippedQtyByItemId[tItem.id]) || 0;
        }
        if (q > 0) {
          qtyByItemId[tItem.id] = q;
          externalShippedByItemId[tItem.id] = (externalShippedByItemId[tItem.id] || 0) + q;
          shUnits += q;
          shUsd += q * (Number(tItem.unit_price_usd) || 0);
        }
      }

      if (shUnits > 0 || !map) {
        totalExternalUnits += shUnits;
        totalExternalUsd += shUsd;
        externalShipments.push({
          hostPoId: otherPo.id,
          hostPoNumber: otherPo.po_number || '',
          shipmentId: sh.shipmentId,
          shipmentLabel: sh.shipmentLabel || 'Emb. 1',
          operationNumber: sh.operationNumber || '',
          blNumber: sh.blNumber || '',
          invoiceNumber: sh.invoiceNumber || '',
          customsBrokerRef: sh.customsBrokerRef || '',
          qtyByItemId,
          totalUnits: shUnits,
          totalUsd: Math.round(shUsd * 100) / 100,
        });
      }
    }
  }

  return {
    externalShipments,
    externalShippedByItemId,
    totalExternalUnits,
    totalExternalUsd: Math.round(totalExternalUsd * 100) / 100,
  };
}

// Resolves authoritative per-item quantities for a single shipment:
// 1) Container Packing List SKU breakdown (when present and not manually overridden)
// 2) Explicit shippedQtyByItemId
// 3) null (no shipment-level split declared yet)
export function getShipmentItemQtyMap(
  poItems = [],
  shipment = {},
  supplierSkuMappings = []
) {
  const fromContainers = extractSkuQtyMapFromContainers(
    shipment?.containers || [],
    poItems,
    supplierSkuMappings
  );
  if (fromContainers.totalMatchedQty > 0 && !shipment?.shippedQtyManualOverride) {
    return { map: fromContainers.qtyByItemId, source: 'containers' };
  }

  const rawMap = shipment?.shippedQtyByItemId || {};
  const hasExplicit = Object.values(rawMap).some(
    (v) => v !== '' && v !== undefined && v !== null
  );
  if (hasExplicit) {
    const map = {};
    for (const it of poItems || []) {
      const hasVal = rawMap[it.id] !== '' && rawMap[it.id] !== undefined && rawMap[it.id] !== null;
      map[it.id] = hasVal ? Number(rawMap[it.id]) || 0 : 0;
    }
    return { map, source: 'explicit' };
  }

  if (fromContainers.totalMatchedQty > 0) {
    return { map: fromContainers.qtyByItemId, source: 'containers' };
  }

  return { map: null, source: 'none' };
}

// Creates a new partial shipment for a PO, pre-filling ONLY the remaining unshipped quantities from previous shipments
export function createNewPartialShipment({
  po = {},
  supplier = null,
  importerProfile = null,
  existingShipments = [],
  poItems = [],
  supplierSkuMappings = [],
  externalShippedByItemId = {},
  getItemsForShipment = null,
}) {
  const nextIndex = (existingShipments || []).length + 1;
  const base = createDefaultAmbiente(po, supplier, importerProfile);
  const first = existingShipments?.[0] || {};

  // Calculate remaining qty per PO item using authoritative container breakdown OR explicit split + external consolidated shipments
  const shippedSoFarById = {};
  let anyPreviousDeclared = false;
  for (const [itemId, extQty] of Object.entries(externalShippedByItemId || {})) {
    const q = Number(extQty) || 0;
    if (q > 0) {
      anyPreviousDeclared = true;
      shippedSoFarById[itemId] = (shippedSoFarById[itemId] || 0) + q;
    }
  }
  for (const sh of existingShipments || []) {
    const lookupItems = typeof getItemsForShipment === 'function' ? getItemsForShipment(sh) : poItems;
    const { map } = getShipmentItemQtyMap(lookupItems, sh, supplierSkuMappings);
    if (map) {
      anyPreviousDeclared = true;
      for (const [itemId, qty] of Object.entries(map)) {
        shippedSoFarById[itemId] = (shippedSoFarById[itemId] || 0) + (Number(qty) || 0);
      }
    }
  }

  const remainingMap = {};
  let remainingTotalUsd = 0;
  if (anyPreviousDeclared) {
    for (const it of poItems || []) {
      const ordered = Number(it.quantity) || 0;
      const already = shippedSoFarById[it.id] || 0;
      const rem = Math.max(0, ordered - already);
      remainingMap[it.id] = String(rem);
      remainingTotalUsd += rem * (Number(it.unit_price_usd) || 0);
    }
  }

  return normalizeSingleShipment(
    base,
    {
      shipmentId: `emb-${Date.now()}-${nextIndex}`,
      shipmentIndex: nextIndex,
      shipmentLabel: `Emb. ${nextIndex}`,
      operationNumber: '',
      customsBrokerRef: '',
      stage: 'in_production',
      customsOfficeCode: first.customsOfficeCode || base.customsOfficeCode,
      customsOffice: first.customsOffice || base.customsOffice,
      brokerName: first.brokerName || base.brokerName,
      brokerPatent: first.brokerPatent || base.brokerPatent,
      incoterm: first.incoterm || base.incoterm,
      incotermPort: '',
      brandName: first.brandName || base.brandName,
      supplierAccepted: Boolean(first.supplierAccepted),
      supplierAcceptedAt: first.supplierAcceptedAt || '',
      shippedQtyByItemId: remainingMap,
      finalInvoiceTotalUsd: remainingTotalUsd > 0 ? remainingTotalUsd.toFixed(2) : '',
      containers: [],
      clearanceByScope: { ALL: createDefaultClearanceEntry() },
    },
    nextIndex
  );
}

// Splits a single shipment whose containers are assigned to 2+ dispatches (-00, -01, -02, -03)
// into independent shipment tabs — copying shared invoice/BL/maritime metadata, prorating freight & insurance
// by container count (exact sum!), and giving each dispatch its own independent pedimento & clearance checklist.
export function splitShipmentByDispatches({
  shipment = {},
  existingShipments = [],
  poItems = [],
  supplierSkuMappings = [],
}) {
  const containers = Array.isArray(shipment?.containers) ? shipment.containers : [];
  if (containers.length < 2) return null;

  const groupsMap = new Map();
  for (const cnt of containers) {
    const code = String(cnt?.dispatchCode || '-00').trim() || '-00';
    if (!groupsMap.has(code)) groupsMap.set(code, []);
    groupsMap.get(code).push({ ...cnt, dispatchCode: code });
  }

  const orderedCodes = Array.from(groupsMap.keys()).sort();
  if (orderedCodes.length < 2) return null;

  const totalContainers = containers.length;
  const rawBaseRef = String(shipment.customsBrokerRef || '')
    .trim()
    .replace(/-\d{2}\s*$/, '');

  const prorateSeries = (totalRaw) => {
    const total = Number(totalRaw) || 0;
    if (total <= 0) return orderedCodes.map(() => '');
    let remaining = total;
    return orderedCodes.map((code, idx) => {
      const cnts = groupsMap.get(code).length;
      if (idx === orderedCodes.length - 1) {
        return Math.max(0, Number(remaining.toFixed(2))).toFixed(2);
      }
      const share = Number(((total * cnts) / totalContainers).toFixed(2));
      remaining = Number((remaining - share).toFixed(2));
      return share.toFixed(2);
    });
  };

  const oceanPureShares = prorateSeries(shipment.oceanFreightPureUsd);
  const oceanCarrierShares = prorateSeries(shipment.oceanCarrierChargesUsd);
  const forwardingShares = prorateSeries(shipment.forwardingFeeUsd);
  const insuranceShares = prorateSeries(shipment.insuranceUsd);

  // Prorate finalInvoiceTotalUsd using exact SKU value per container group when available, scaled to match original invoice total
  const origInvoiceTotal = Number(shipment.finalInvoiceTotalUsd) || 0;
  const groupSkuResults = orderedCodes.map((code) => {
    const groupCnts = groupsMap.get(code);
    const extracted = extractSkuQtyMapFromContainers(groupCnts, poItems, supplierSkuMappings);
    let rawUsd = 0;
    if (extracted.totalMatchedQty > 0) {
      for (const it of poItems || []) {
        rawUsd += (Number(extracted.qtyByItemId[it.id]) || 0) * (Number(it.unit_price_usd) || 0);
      }
    }
    return { extracted, rawUsd };
  });
  const totalRawUsd = groupSkuResults.reduce((s, r) => s + r.rawUsd, 0);
  const invoiceShares = (() => {
    if (origInvoiceTotal <= 0) {
      return groupSkuResults.map((r) => (r.rawUsd > 0 ? r.rawUsd.toFixed(2) : ''));
    }
    if (totalRawUsd > 0) {
      let rem = origInvoiceTotal;
      return groupSkuResults.map((r, idx) => {
        if (idx === groupSkuResults.length - 1) {
          return Math.max(0, Number(rem.toFixed(2))).toFixed(2);
        }
        const share = Number(((origInvoiceTotal * r.rawUsd) / totalRawUsd).toFixed(2));
        rem = Number((rem - share).toFixed(2));
        return share.toFixed(2);
      });
    }
    return prorateSeries(origInvoiceTotal);
  })();

  const baseAllClearance = createDefaultClearanceEntry({
    vesselVoyage: shipment.vesselVoyage || '',
    ...(shipment.clearanceByScope?.ALL || {}),
  });

  const nowTs = Date.now();
  const createdTabs = [];
  const splitShipments = orderedCodes.map((code, idx) => {
    const groupCnts = groupsMap.get(code);
    const skuRes = groupSkuResults[idx].extracted;
    const shippedQtyMap =
      skuRes.totalMatchedQty > 0
        ? Object.fromEntries(
            Object.entries(skuRes.qtyByItemId).map(([k, v]) => [k, String(v)])
          )
        : {};

    const scopeOverride = shipment.clearanceByScope?.[code] || {};
    const groupClearance =
      idx === 0
        ? createDefaultClearanceEntry({
            ...baseAllClearance,
            ...scopeOverride,
          })
        : createDefaultClearanceEntry({
            // Shared maritime/arrival facts copied automatically
            shippingLineCode: baseAllClearance.shippingLineCode || '',
            vesselVoyage: baseAllClearance.vesselVoyage || shipment.vesselVoyage || '',
            terminalId: baseAllClearance.terminalId || 'contecon_mzo',
            maritimeMilestone: baseAllClearance.maritimeMilestone || 'in_transit',
            vesselArrivalDate: baseAllClearance.vesselArrivalDate || '',
            groundDate: baseAllClearance.groundDate || '',
            reportedToBroker: Boolean(baseAllClearance.reportedToBroker),
            reportedToBrokerDate: baseAllClearance.reportedToBrokerDate || '',
            revalidated: Boolean(baseAllClearance.revalidated),
            revalidatedAt: baseAllClearance.revalidatedAt || '',
            forwarderRef: baseAllClearance.forwarderRef || '',
            destinationCity: baseAllClearance.destinationCity || '',
            // Per-pedimento checklist & dates stay clean (unless user already filled this scope!)
            proformaReviewed: false,
            proformaReviewedAt: '',
            fundsSent: false,
            fundsSentAt: '',
            pedimentoPaid: false,
            pedimentoPaidAt: '',
            dispatchAppointmentDate: '',
            portExitDate: '',
            dispatched: false,
            modulationResult: '',
            comments: '',
            ...scopeOverride,
          });

    const newShipmentId = idx === 0 ? shipment.shipmentId : `emb-${nowTs}-${idx + 1}`;
    const splitMve =
      shipment.mve && typeof shipment.mve === 'object'
        ? idx === 0
          ? shipment.mve
          : {
              ...shipment.mve,
              mnvaFolio: '',
              pedimentoNumber: '',
              status: 'draft',
              paidEntries: [],
              payableEntries: [],
              compensations: [],
              decrementables: [],
            }
        : shipment.mve;
    const built = {
      ...shipment,
      shipmentId: newShipmentId,
      customsBrokerRef: rawBaseRef ? `${rawBaseRef}${code}` : shipment.customsBrokerRef || '',
      containers: groupCnts,
      shippedQtyByItemId: shippedQtyMap,
      shippedQtyManualOverride: false,
      oceanFreightPureUsd: oceanPureShares[idx],
      oceanCarrierChargesUsd: oceanCarrierShares[idx],
      forwardingFeeUsd: forwardingShares[idx],
      insuranceUsd: insuranceShares[idx],
      finalInvoiceTotalUsd: invoiceShares[idx],
      clearanceByScope: { ALL: groupClearance },
      ...(splitMve !== undefined ? { mve: splitMve } : {}),
    };
    if (idx > 0) createdTabs.push(built);
    return built;
  });

  // Replace the source shipment in-place with the expanded split tabs and re-index 1..N cleanly
  const sourceList =
    Array.isArray(existingShipments) && existingShipments.length > 0
      ? existingShipments
      : [shipment];
  const nextShipments = [];
  let replaced = false;
  for (const sh of sourceList) {
    if (sh.shipmentId === shipment.shipmentId) {
      nextShipments.push(...splitShipments);
      replaced = true;
    } else {
      nextShipments.push(sh);
    }
  }
  if (!replaced) nextShipments.push(...splitShipments);

  const reindexed = nextShipments.map((sh, i) => ({
    ...sh,
    shipmentIndex: i + 1,
    shipmentLabel: `Emb. ${i + 1}`,
  }));

  return {
    shipments: reindexed,
    primaryShipment: reindexed.find((s) => s.shipmentId === shipment.shipmentId) || reindexed[0],
    createdShipments: createdTabs.map(
      (c) => reindexed.find((s) => s.shipmentId === c.shipmentId) || c
    ),
    dispatchCodes: orderedCodes,
  };
}

const SUPPLIER_STAGE_ORDER = ['po_issued', 'in_production', 'docs_uploaded'];

// Safely merges a Supplier Portal edit onto the LIVE database shipments so a stale Manufacturer tab
// can NEVER overwrite Admin/Foreign-Trade fields (Op#, Ref AA, BL, Freight, Insurance, Clearance Dates,
// Naviera, Buque, Terminal, container dispatchCodes, or split shipment tabs created by Admin!).
export function mergeSupplierEditIntoDbShipments({
  dbShipments = [],
  supplierShipment = {},
} = {}) {
  const liveList = Array.isArray(dbShipments) ? [...dbShipments] : [];
  const targetIdx = liveList.findIndex(
    (s) => s.shipmentId && s.shipmentId === supplierShipment.shipmentId
  );

  const buildSafeMergedShipment = (dbBase = {}, sup = {}) => {
    // Preserve Admin's container dispatchCode (-00 / -01 / -02) by matching containerNumber
    const dbDispatchByCnt = new Map(
      (dbBase.containers || [])
        .filter((c) => c?.containerNumber && c?.dispatchCode)
        .map((c) => [String(c.containerNumber).trim().toUpperCase(), c.dispatchCode])
    );
    const mergedContainers = Array.isArray(sup.containers)
      ? sup.containers.map((c) => {
          const key = String(c?.containerNumber || '').trim().toUpperCase();
          const preservedDispatch = key ? dbDispatchByCnt.get(key) : null;
          return preservedDispatch ? { ...c, dispatchCode: preservedDispatch } : c;
        })
      : dbBase.containers || [];

    // Only advance stage within early supplier stages; NEVER downgrade an Admin stage (in_transit, port_clearance, dispatched, closed)
    const dbStage = dbBase.stage || 'po_issued';
    const supStage = sup.stage || 'po_issued';
    const finalStage =
      !SUPPLIER_STAGE_ORDER.includes(dbStage)
        ? dbStage
        : SUPPLIER_STAGE_ORDER.indexOf(supStage) > SUPPLIER_STAGE_ORDER.indexOf(dbStage)
        ? supStage
        : dbStage;

    return {
      // 1. Start from LIVE DB shipment -> preserves 100% of Admin fields:
      //    operationNumber, customsBrokerRef, blNumber, oceanFreightPureUsd, oceanCarrierChargesUsd,
      //    forwardingFeeUsd, insuranceUsd, inlandFreightMxn, etaDate, etdDate, vesselVoyage,
      //    clearanceByScope (ALL dates/checklists/terminal/carrier/comments), customsOffice, broker, letters, etc.
      ...dbBase,
      // 2. Apply ONLY Manufacturer-owned fields:
      shipmentId: dbBase.shipmentId || sup.shipmentId || 'emb-1',
      shipmentIndex: dbBase.shipmentIndex || sup.shipmentIndex || 1,
      shipmentLabel: dbBase.shipmentLabel || sup.shipmentLabel || 'Emb. 1',
      stage: finalStage,
      supplierAccepted:
        sup.supplierAccepted !== undefined ? Boolean(sup.supplierAccepted) : Boolean(dbBase.supplierAccepted),
      supplierAcceptedAt: sup.supplierAcceptedAt || dbBase.supplierAcceptedAt || '',
      supplierAcceptedBy: sup.supplierAcceptedBy || dbBase.supplierAcceptedBy || '',
      invoiceNumber: sup.invoiceNumber || dbBase.invoiceNumber || '',
      invoiceDate: sup.invoiceDate || dbBase.invoiceDate || '',
      invoicePlaceOfIssue: sup.invoicePlaceOfIssue || dbBase.invoicePlaceOfIssue || '',
      incoterm: sup.incoterm || dbBase.incoterm || '',
      incotermPort: sup.incotermPort !== undefined ? sup.incotermPort : dbBase.incotermPort || '',
      brandName: sup.brandName || dbBase.brandName || '',
      finalInvoiceTotalUsd:
        sup.finalInvoiceTotalUsd !== undefined && sup.finalInvoiceTotalUsd !== ''
          ? sup.finalInvoiceTotalUsd
          : dbBase.finalInvoiceTotalUsd || '',
      shippedQtyByItemId:
        sup.shippedQtyByItemId && Object.keys(sup.shippedQtyByItemId).length > 0
          ? sup.shippedQtyByItemId
          : dbBase.shippedQtyByItemId || {},
      shippedQtyManualOverride:
        sup.shippedQtyManualOverride !== undefined
          ? Boolean(sup.shippedQtyManualOverride)
          : Boolean(dbBase.shippedQtyManualOverride),
      linkedPoIds: Array.isArray(sup.linkedPoIds)
        ? Array.from(new Set(sup.linkedPoIds.map((id) => String(id)).filter(Boolean)))
        : Array.isArray(dbBase.linkedPoIds)
        ? dbBase.linkedPoIds
        : [],
      containers: mergedContainers,
      // Fill BL only if Admin hasn't entered one yet
      blNumber: dbBase.blNumber || sup.blNumber || '',
    };
  };

  if (targetIdx >= 0) {
    // Check if Admin already split some of these containers into sibling tabs (e.g. -01, -02)
    const siblingContainerMap = new Map();
    liveList.forEach((sh, i) => {
      if (i === targetIdx) return;
      for (const c of sh.containers || []) {
        const key = String(c?.containerNumber || '').trim().toUpperCase();
        if (key) siblingContainerMap.set(key, i);
      }
    });

    const supContainers = Array.isArray(supplierShipment.containers)
      ? supplierShipment.containers
      : null;
    let filteredSupShipment = supplierShipment;

    if (supContainers && siblingContainerMap.size > 0) {
      const targetContainers = [];
      const siblingUpdatesByIdx = new Map();
      for (const c of supContainers) {
        const key = String(c?.containerNumber || '').trim().toUpperCase();
        if (key && siblingContainerMap.has(key)) {
          const sibIdx = siblingContainerMap.get(key);
          if (!siblingUpdatesByIdx.has(sibIdx)) siblingUpdatesByIdx.set(sibIdx, new Map());
          siblingUpdatesByIdx.get(sibIdx).set(key, c);
        } else {
          targetContainers.push(c);
        }
      }
      // Update matching containers in-place inside sibling Admin tabs without moving them or wiping Admin fields
      for (const [sibIdx, updatesByKey] of siblingUpdatesByIdx.entries()) {
        const sib = liveList[sibIdx];
        liveList[sibIdx] = {
          ...sib,
          containers: (sib.containers || []).map((origCnt) => {
            const k = String(origCnt?.containerNumber || '').trim().toUpperCase();
            const freshCnt = k ? updatesByKey.get(k) : null;
            if (!freshCnt) return origCnt;
            return {
              ...origCnt,
              sealNumber: freshCnt.sealNumber || origCnt.sealNumber,
              packages: freshCnt.packages || origCnt.packages,
              grossWeightKg: freshCnt.grossWeightKg || origCnt.grossWeightKg,
              netWeightKg: freshCnt.netWeightKg || origCnt.netWeightKg,
              cbm: freshCnt.cbm || origCnt.cbm,
              skuBreakdownText: freshCnt.skuBreakdownText || origCnt.skuBreakdownText,
            };
          }),
        };
      }
      filteredSupShipment = { ...supplierShipment, containers: targetContainers };
    }

    const mergedTarget = buildSafeMergedShipment(liveList[targetIdx], filteredSupShipment);
    liveList[targetIdx] = mergedTarget;
    return { shipments: liveList, activeShipment: mergedTarget };
  }

  // Brand-new partial shipment added by supplier -> append cleanly to LIVE DB list without touching existing Admin tabs
  const nextIndex = liveList.length + 1;
  const appended = {
    ...supplierShipment,
    shipmentIndex: nextIndex,
    shipmentLabel: supplierShipment.shipmentLabel || `Emb. ${nextIndex}`,
  };
  liveList.push(appended);
  return { shipments: liveList, activeShipment: appended };
}

// Returns ONLY the PO items (and their shipment-specific quantities & invoiced unit prices) that belong to this specific partial shipment
export function getEffectiveItemsForShipment(
  poItems = [],
  shipment = {},
  supplierSkuMappings = []
) {
  const priceOverrides = shipment?.invoiceUnitPriceByItemId || {};
  const applyPrice = (it) => {
    const rawOv = priceOverrides[it.id];
    const hasOv = rawOv !== '' && rawOv !== undefined && rawOv !== null && Number(rawOv) > 0;
    const origPrice = Number(it.unit_price_usd) || 0;
    return hasOv
      ? { ...it, unit_price_usd: Number(rawOv), originalPoUnitPriceUsd: origPrice }
      : { ...it, originalPoUnitPriceUsd: origPrice };
  };

  const { map } = getShipmentItemQtyMap(poItems, shipment, supplierSkuMappings);
  if (!map) return (poItems || []).map(applyPrice);

  return (poItems || [])
    .map((it) => {
      const qty = Number(map[it.id]) || 0;
      return applyPrice({ ...it, quantity: qty, originalPoQuantity: Number(it.quantity) || 0 });
    })
    .filter((it) => it.quantity > 0);
}

// Summarizes ordered vs shipped across all partial shipments (+ any external Multi-PO consolidated shipments) with exact signed per-SKU variance
export function computePoFulfillmentSummary(
  poItems = [],
  shipments = [],
  supplierSkuMappings = [],
  externalShippedByItemId = {},
  getItemsForShipment = null
) {
  const resolvedPerShipment = (shipments || []).map((sh) => {
    const lookupItems =
      typeof getItemsForShipment === 'function' ? getItemsForShipment(sh) : poItems;
    return {
      sh,
      ...getShipmentItemQtyMap(lookupItems, sh, supplierSkuMappings),
    };
  });

  const rows = (poItems || []).map((it) => {
    const ordered = Number(it.quantity) || 0;
    let ownShippedTotal = 0;
    for (const { sh, map } of resolvedPerShipment) {
      if (map) {
        ownShippedTotal += Number(map[it.id] || 0);
      } else if ((shipments || []).length === 1 && sh?.invoiceNumber) {
        ownShippedTotal += ordered;
      }
    }
    const externalShippedTotal = Number(externalShippedByItemId?.[it.id]) || 0;
    const shippedTotal = ownShippedTotal + externalShippedTotal;
    const diff = shippedTotal - ordered;
    const remaining = Math.max(0, ordered - shippedTotal);
    const overShipped = Math.max(0, shippedTotal - ordered);
    return {
      itemId: it.id,
      sku: it.sku || it.products?.sku || '',
      name: it.name || it.products?.name || '',
      ordered,
      ownShippedTotal,
      externalShippedTotal,
      shippedTotal,
      diff,
      remaining,
      overShipped,
    };
  });

  const totalOrdered = rows.reduce((s, r) => s + r.ordered, 0);
  const totalOwnShipped = rows.reduce((s, r) => s + r.ownShippedTotal, 0);
  const totalExternalShipped = rows.reduce((s, r) => s + r.externalShippedTotal, 0);
  const totalShipped = rows.reduce((s, r) => s + r.shippedTotal, 0);
  const netDiff = totalShipped - totalOrdered;
  const totalRemaining = Math.max(0, totalOrdered - totalShipped);
  const skuShortfallTotal = rows.reduce((s, r) => s + r.remaining, 0);
  const skuOverageTotal = rows.reduce((s, r) => s + r.overShipped, 0);
  const varianceItems = rows
    .filter((r) => r.diff !== 0)
    .map((r) => ({ sku: r.sku || r.name || r.itemId, diff: r.diff, ordered: r.ordered, shipped: r.shippedTotal }));

  return {
    rows,
    totalOrdered,
    totalOwnShipped,
    totalExternalShipped,
    totalShipped,
    netDiff,
    totalRemaining,
    skuShortfallTotal,
    skuOverageTotal,
    varianceItems,
    isFullyAllocated: netDiff === 0 && skuShortfallTotal === 0 && totalShipped > 0,
  };
}

// Audits the 8 mandatory requirements of Regla 3.1.8 RGCE (Documento Equivalente / COVE) and Art. 81/81-A RLA (Contract & PO Materiality)
export function evaluateComplianceRegla318AndArt81({
  ambiente = {},
  po = {},
  supplier = {},
  importerProfile = {},
  poItems = [],
}) {
  const supplierName = String(supplier?.company_name || supplier?.name || '').trim();
  const supplierTaxId = String(supplier?.tax_id || '').trim();
  const supplierAddress = String(supplier?.address || '').trim();
  const supplierHasZip = /\b\d{5,6}\b/.test(supplierAddress) || Boolean(supplier?.postal_code);

  const importerName = String(importerProfile?.name || '').trim();
  const importerRfc = String(importerProfile?.rfc || '').trim();
  const importerAddress = String(importerProfile?.address || '').trim();

  // Check if any product has only a short SKU code without a descriptive commercial name (>6 chars)
  const shortDescSkus = (poItems || [])
    .filter((it) => Number(it.quantity) > 0)
    .filter((it) => {
      const desc = String(it.name || it.products?.name || '').trim();
      return desc.length < 6 || desc.toUpperCase() === String(it.sku || it.products?.sku || '').toUpperCase();
    })
    .map((it) => it.sku || it.products?.sku || 'SKU');

  const regla318Checks = [
    {
      num: 1,
      field: '1. Lugar y Fecha de Expedición',
      requirement: 'Ciudad/país y fecha exacta en que el proveedor emite la factura.',
      value:
        ambiente.invoiceDate && ambiente.invoicePlaceOfIssue
          ? `${ambiente.invoiceDate} · ${ambiente.invoicePlaceOfIssue}`
          : ambiente.invoiceDate || 'Pendiente de capturar fecha y lugar',
      status:
        !ambiente.invoiceDate
          ? 'missing'
          : ambiente.invoiceOmittedPlaceOfIssue || !ambiente.invoicePlaceOfIssue
          ? 'fixable_318'
          : 'ok',
      remedy:
        !ambiente.invoiceDate
          ? 'Capturar fecha de factura'
          : ambiente.invoiceOmittedPlaceOfIssue || !ambiente.invoicePlaceOfIssue
          ? 'Subsanable con Carta Regla 3.1.8 (aclarar lugar de expedición)'
          : 'Completo para COVE',
    },
    {
      num: 2,
      field: '2. Número de Identificación (Folio Factura)',
      requirement: 'Número de folio o serie de la factura comercial (no puede venir en blanco).',
      value: ambiente.invoiceNumber || 'Sin folio de factura',
      status: ambiente.invoiceNumber ? 'ok' : 'missing',
      remedy: ambiente.invoiceNumber
        ? 'Folio registrado'
        : 'Obligatorio: el proveedor debe asignar número de factura',
    },
    {
      num: 3,
      field: '3. Datos del Proveedor / Vendedor',
      requirement: 'Razón social, Tax ID y domicilio completo en el extranjero con C.P. (Art. 151 VI LA).',
      value: supplierName
        ? `${supplierName} · Tax ID: ${supplierTaxId || 'Falta'} · ${supplierAddress || 'Sin domicilio'}`
        : 'Sin proveedor',
      status:
        !supplierName
          ? 'refacturar'
          : !supplierTaxId || !supplierAddress || !supplierHasZip
          ? 'fixable_318'
          : 'ok',
      remedy:
        !supplierName
          ? 'NO subsanable con Carta 3.1.8: si el nombre del proveedor está mal en factura, debe refacturar'
          : !supplierTaxId || !supplierAddress || !supplierHasZip
          ? 'Completar Tax ID / C.P. en Fabricantes y respaldar con Carta 3.1.8 si se omitió en factura'
          : 'Proveedor, Tax ID y C.P. completos',
    },
    {
      num: 4,
      field: '4. Datos del Destinatario y Comprador',
      requirement: 'Razón social, RFC y domicilio fiscal de quien recibe y compra la mercancía.',
      value: importerName ? `${importerName} · RFC ${importerRfc} · ${importerAddress}` : 'Pendiente',
      status: importerName && importerRfc && importerAddress ? 'ok' : 'refacturar',
      remedy:
        importerName && importerRfc && importerAddress
          ? 'Destinatario verificado'
          : 'NO subsanable con Carta 3.1.8: si el destinatario está equivocado en factura, el proveedor debe refacturar',
    },
    {
      num: 5,
      field: '5. Descripción Comercial Detallada, Cantidad, UMC y Valor',
      requirement:
        'Clase, cantidad, UMC, valor unitario y total. Prohibido describir solo con claves o códigos internos.',
      value:
        ambiente.priceMatchesPoConfirmed === false
          ? 'Discrepancia en precios o cantidades vs. OC'
          : shortDescSkus.length > 0 || ambiente.invoiceShortDescriptionNeeds318
          ? `Requiere ampliar descripción comercial (${shortDescSkus.join(', ') || 'marcada por usuario'})`
          : `${(poItems || []).length} partida(s) con descripción comercial, UMC (PZA) y precios unitarios`,
      status:
        ambiente.priceMatchesPoConfirmed === false
          ? 'refacturar'
          : shortDescSkus.length > 0 || ambiente.invoiceShortDescriptionNeeds318
          ? 'fixable_318'
          : 'ok',
      remedy:
        ambiente.priceMatchesPoConfirmed === false
          ? 'CRÍTICO (NO subsanable con Carta 3.1.8): errores en precios o cantidades exigen REFACTURACIÓN del proveedor'
          : shortDescSkus.length > 0 || ambiente.invoiceShortDescriptionNeeds318
          ? 'Subsanable con Carta Regla 3.1.8 (detallar descripción comercial completa de cada SKU)'
          : 'Descripciones comerciales, cantidades y precios consistentes con OC',
    },
    {
      num: 6,
      field: '6. Identificación Individual (Marca, Modelo, Serie)',
      requirement: 'Marca, modelo y serie (o especificaciones técnicas) cuando sea aplicable.',
      value:
        ambiente.invoiceBrandModelStatus === 'omitido_subsanar_318'
          ? `Omitido en factura → Subsanar: Marca "${ambiente.brandName || 'S/M'}" · Modelo "${ambiente.modelNotes || 'S/M'}"`
          : `Marca: ${ambiente.brandName || 'SIN MARCA'} · Modelo: ${ambiente.modelNotes || 'SEGÚN FACTURA'}`,
      status:
        ambiente.invoiceBrandModelStatus === 'omitido_subsanar_318' ? 'fixable_318' : 'ok',
      remedy:
        ambiente.invoiceBrandModelStatus === 'omitido_subsanar_318'
          ? 'Subsanable con Carta Regla 3.1.8 (declarar marca, modelo o series bajo protesta de decir verdad)'
          : 'Identificación declarada',
    },
    {
      num: 7,
      field: '7. INCOTERM Aplicable',
      requirement: 'Clave INCOTERM (EXW, FOB, CIF, CFR, DDP) acorde a la operación y gastos declarados.',
      value: `${ambiente.incoterm || 'FOB'} · ${ambiente.incotermPort || ''}`,
      status:
        !ambiente.incoterm || ambiente.invoiceOmittedIncoterm ? 'fixable_318' : 'ok',
      remedy:
        !ambiente.incoterm || ambiente.invoiceOmittedIncoterm
          ? 'Subsanable con Carta Regla 3.1.8 (declarar INCOTERM correcto bajo protesta de decir verdad)'
          : 'INCOTERM declarado en factura y consistente con incrementables Art. 65 LA',
    },
    {
      num: 8,
      field: '8. Moneda y Descuentos (Art. 66 LA / Art. 81 RLA)',
      requirement: 'Tipo de moneda pactada y desglose de descuentos/bonificaciones si existen.',
      value:
        Number(ambiente.discountsUsd) > 0
          ? `${ambiente.currency || 'USD'} · Descuento: USD ${Number(ambiente.discountsUsd).toFixed(2)} (${ambiente.discountCreditNoteRef || 'Falta Nota de Crédito'})`
          : `${ambiente.currency || 'USD'} · Sin descuentos ni decrementables`,
      status:
        Number(ambiente.discountsUsd) > 0 && !ambiente.discountCreditNoteRef
          ? 'missing'
          : 'ok',
      remedy:
        Number(ambiente.discountsUsd) > 0 && !ambiente.discountCreditNoteRef
          ? 'Art. 81 RLA: todo descuento o bonificación debe respaldarse en factura o con Nota de Crédito'
          : 'Moneda verificada',
    },
  ];

  // Art. 81 & 81-A RLA (Contract & PO Materiality for Manifestación de Valor)
  const art81Checks = [
    {
      key: 'contract_po',
      label: 'Contrato Marco 2027 y Orden de Compra (Art. 59 III LA y Art. 81 VII RLA)',
      ok:
        ambiente.contractBackingType !== 'sin_respaldo' &&
        Boolean(po?.po_number),
      detail:
        ambiente.contractBackingType === 'contrato_digitalizado'
          ? `Contrato Marco 2027 (${ambiente.contractFolio || 'Vigente 01/Ene/2027 - 31/Dic/2027'}) + OC ${po?.po_number || '—'}`
          : ambiente.contractBackingType === 'marco_e15'
          ? `OC ${po?.po_number || '—'} + Transición Formato E15 (Solo aplicable hasta 31/dic/2026)`
          : `OC ${po?.po_number || '—'}`,
    },
    {
      key: 'supplier_acceptance',
      label: 'Acuse de Aceptación del Proveedor / Acuerdo de Voluntades',
      ok: Boolean(ambiente.supplierAccepted || ambiente.proformaInvoiceNumber),
      detail: ambiente.supplierAccepted
        ? `Confirmada por ${ambiente.supplierAcceptedBy || 'Fabricante'}${ambiente.supplierAcceptedAt ? ` (${ambiente.supplierAcceptedAt})` : ''}${ambiente.proformaInvoiceNumber ? ` · PI: ${ambiente.proformaInvoiceNumber}` : ''}`
        : 'Pendiente que el fabricante confirme aceptación de la OC o suba Proforma Invoice (PI)',
    },
    {
      key: 'cross_reference',
      label: 'Trazabilidad Cruzada (OC ↔ Factura Comercial ↔ Pago Bancario)',
      ok: Boolean(po?.po_number && ambiente.invoiceNumber),
      detail: `OC: ${po?.po_number || '—'} ↔ Factura: ${ambiente.invoiceNumber || 'Pendiente'} ↔ Condición Pago: ${ambiente.paymentTerms || '—'}${ambiente.paymentProofsRef ? ` (${ambiente.paymentProofsRef})` : ''}`,
    },
    {
      key: 'vinculacion_royalties',
      label: 'Vinculación Corporativa, Regalías y Comisiones (Arts. 64 a 68 LA)',
      ok: Boolean(ambiente.vinculacion),
      detail: `Vinculación: ${ambiente.vinculacion || 'NO'} · Regalías: USD ${Number(ambiente.royaltiesUsd || 0).toFixed(2)} · Comisiones: USD ${Number(ambiente.commissionsUsd || 0).toFixed(2)}`,
    },
  ];

  const needsCarta318 = regla318Checks.some((c) => c.status === 'fixable_318');
  const needsRefacturacion = regla318Checks.some((c) => c.status === 'refacturar');

  return {
    regla318Checks,
    art81Checks,
    needsCarta318,
    needsRefacturacion,
    fixableItems: regla318Checks.filter((c) => c.status === 'fixable_318'),
  };
}

// Groups containers by dispatchCode (-00, -01, etc.) and calculates total gross weight, packages, SKU quantities, and split freight/insurance
export function aggregateDispatchesFromContainers(
  containers = [],
  totalOceanFreightPureUsd = 0,
  totalOceanCarrierChargesUsd = 0,
  totalInsuranceUsd = 0
) {
  const valid = Array.isArray(containers) ? containers : [];
  if (valid.length === 0) return [];

  const totalCntCount = valid.length;
  const byDispatch = new Map();

  for (const cnt of valid) {
    const code = String(cnt.dispatchCode || '-00').trim() || '-00';
    if (!byDispatch.has(code)) {
      byDispatch.set(code, {
        dispatchCode: code,
        containers: [],
        totalGrossWeightKg: 0,
        totalNetWeightKg: 0,
        totalPackages: 0,
        totalCbm: 0,
        skuQuantities: {},
      });
    }
    const group = byDispatch.get(code);
    group.containers.push(cnt);
    group.totalGrossWeightKg += Number(cnt.grossWeightKg) || 0;
    group.totalNetWeightKg += Number(cnt.netWeightKg) || 0;
    group.totalPackages += Number(cnt.packages) || 0;
    group.totalCbm += Number(cnt.cbm) || 0;

    if (Array.isArray(cnt.skuBreakdown)) {
      for (const sb of cnt.skuBreakdown) {
        if (!sb.sku && !sb.productId) continue;
        const key = sb.sku || sb.productId;
        group.skuQuantities[key] = (group.skuQuantities[key] || 0) + (Number(sb.qty) || 0);
      }
    }
  }

  return Array.from(byDispatch.values()).map((grp) => {
    const share = totalCntCount > 0 ? grp.containers.length / totalCntCount : 1;
    return {
      ...grp,
      containerListStr: grp.containers
        .map((c) => String(c.containerNumber || '').toUpperCase().trim())
        .filter(Boolean)
        .join(', '),
      allocatedOceanPureUsd: Math.round(Number(totalOceanFreightPureUsd || 0) * share * 100) / 100,
      allocatedOceanCarrierUsd:
        Math.round(Number(totalOceanCarrierChargesUsd || 0) * share * 100) / 100,
      allocatedInsuranceUsd: Math.round(Number(totalInsuranceUsd || 0) * share * 100) / 100,
    };
  });
}

// Generates the 3 official customs letters for Greenland / Importer (Carta 3.1.8, Carta de No Previo, Carta Aclaratoria)
export function formatSpanishLetterDate(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const months = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
  ];
  return `${d.getDate()} de ${months[d.getMonth()]} del ${d.getFullYear()}`;
}

export function formatInvoiceDateDdMmYyyy(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '—';
  // YYYY-MM-DD -> DD-MM-YYYY
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}-${iso[2]}-${iso[1]}`;
  // DD/MM/YYYY -> DD-MM-YYYY
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) return `${dmy[1]}-${dmy[2]}-${dmy[3]}`;
  return s;
}

export function toIsoDateInput(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

export function detectNeedsClarificationLetter(poItems = [], products = []) {
  const prodMap = new Map((products || []).map((p) => [String(p.sku || '').toUpperCase(), p]));
  for (const it of poItems || []) {
    const sku = String(it.sku || it.products?.sku || '').toUpperCase();
    const name = String(it.name || it.products?.name || '').toUpperCase();
    const catalogProd = prodMap.get(sku);
    const desc = `${name} ${String(catalogProd?.name || '').toUpperCase()} ${String(catalogProd?.tariff_fraction || '')}`;
    if (
      desc.includes('94037003') ||
      desc.includes('9403.70') ||
      desc.includes('MESA') ||
      desc.includes('TABLE')
    ) {
      return true;
    }
  }
  return false;
}

export function inferLetterMerchandiseDescription(poItems = [], brand = 'GREENLAND') {
  const names = (poItems || [])
    .map((it) => String(it.name || it.products?.name || '').toUpperCase())
    .join(' ');
  const b = String(brand || 'GREENLAND').toUpperCase();
  if (names.includes('TOLDO') || names.includes('CARPA') || names.includes('CANOPY')) {
    return `TOLDOS DE FIBRAS SINTETICAS MARCA ${b}`;
  }
  if (names.includes('MESA') || names.includes('SILLA') || names.includes('TABLE')) {
    return `MESA PLEGABLE MARCA ${b}`;
  }
  return `MERCANCIA COMERCIAL MARCA ${b}`;
}

export function buildCustomsLetterModel({
  letterType = 'carta_318',
  ambiente = {},
  po = {},
  supplier = {},
  importerProfile = {},
  poItems = [],
  dispatchCode = 'ALL',
  letterDate = new Date(),
}) {
  const imp = getDefaultImporterProfile(importerProfile);
  const dateStr = formatSpanishLetterDate(letterDate);

  const offices = imp.customsOffices || DEFAULT_CUSTOMS_OFFICES;
  const termIdAll = String(
    ambiente.clearanceByScope?.ALL?.terminalId || ambiente.clearance?.terminalId || ''
  ).toLowerCase();
  const isLzcTerminal = termIdAll.includes('lzc') || termIdAll.includes('lazaro');
  const rawOfficeCode = String(ambiente.customsOfficeCode || '').trim();
  // A Lázaro Cárdenas terminal (apm_lzc) physically belongs to Aduana 510 — never let legacy default '160' override it!
  const officeCode =
    isLzcTerminal && (!rawOfficeCode || rawOfficeCode === '160')
      ? '510'
      : rawOfficeCode;
  const officeLabel = String(ambiente.customsOffice || '').toUpperCase();
  const selectedOffice =
    offices.find((o) => o.code === officeCode) ||
    offices.find(
      (o) =>
        officeLabel.includes(o.code) ||
        officeLabel.includes(o.shortName.split(',')[0])
    ) ||
    offices[0];

  const brokers = imp.customsBrokers || DEFAULT_CUSTOMS_BROKERS;
  const rawBrokerPat = String(ambiente.brokerPatent || '').trim();
  const brokerPat =
    selectedOffice?.code === '510' && (!rawBrokerPat || rawBrokerPat === '3904')
      ? brokers.find(
          (b) =>
            String(b.patent) === '3772' ||
            String(b.agency || '').toLowerCase().includes('lazaro') ||
            String(b.agency || '').toLowerCase().includes('lázaro')
        )?.patent || rawBrokerPat
      : rawBrokerPat;
  const selectedBroker =
    brokers.find((b) => b.patent === brokerPat) ||
    brokers.find((b) =>
      String(ambiente.brokerName || '')
        .toUpperCase()
        .includes(b.name.split(' ')[0])
    ) ||
    brokers[0];

  const supName = String(supplier?.company_name || supplier?.name || 'PROVEEDOR EXTRANJERO').toUpperCase();
  const supTaxId = String(supplier?.tax_id || supplier?.taxId || 'N/D').trim();
  const rawSupAddr = String(supplier?.address || ambiente.invoicePlaceOfIssue || 'CHINA').trim();
  const supAddr = rawSupAddr.toUpperCase().includes('REPUBLICA POPULAR')
    ? rawSupAddr
    : rawSupAddr.toUpperCase().includes('CHINA')
    ? rawSupAddr.replace(/CHINA\.?$/i, 'CHINA (REPUBLICA POPULAR)')
    : rawSupAddr;

  const dispatches = aggregateDispatchesFromContainers(
    ambiente.containers,
    ambiente.oceanFreightPureUsd,
    ambiente.oceanCarrierChargesUsd,
    ambiente.insuranceUsd
  );
  const selectedDispatch =
    dispatchCode !== 'ALL' ? dispatches.find((d) => d.dispatchCode === dispatchCode) : null;

  const rawContainers = selectedDispatch
    ? selectedDispatch.containers.map((c) => c.containerNumber).filter(Boolean)
    : (ambiente.containers || []).map((c) => c.containerNumber).filter(Boolean);

  const containerListFormatted =
    rawContainers.length > 1
      ? `${rawContainers.slice(0, -1).join(', ')} y ${rawContainers[rawContainers.length - 1]}`
      : rawContainers[0] || 'POR ASIGNAR';

  const fleteUsd = selectedDispatch
    ? selectedDispatch.allocatedOceanPureUsd
    : Number(ambiente.oceanFreightPureUsd || 0);
  const seguroUsd = selectedDispatch
    ? selectedDispatch.allocatedInsuranceUsd
    : Number(ambiente.insuranceUsd || 0);

  const poTotalUsd = (poItems || []).reduce(
    (s, it) => s + Number(it.quantity || 0) * Number(it.unit_price_usd || 0),
    0
  );
  const totalInvoiceUsd =
    Number(ambiente.finalInvoiceTotalUsd) > 0
      ? Number(ambiente.finalInvoiceTotalUsd)
      : poTotalUsd;
  const brand = String(ambiente.brandName || imp.brands?.[0] || 'GREENLAND').toUpperCase();
  const merchandiseDesc =
    String(ambiente.letterMerchandiseDescription || '').trim().toUpperCase() ||
    inferLetterMerchandiseDescription(poItems, brand);

  const invNo = String(ambiente.invoiceNumber || 'POR CONFIRMAR').trim();
  const invDate = formatInvoiceDateDdMmYyyy(ambiente.invoiceDate);
  const linkedPoNumbersFromItems = Array.from(
    new Set(
      (poItems || [])
        .map((it) => String(it?.sourcePoNumber || '').trim())
        .filter(Boolean)
    )
  );
  const primaryPoNo = String(po?.po_number || '').trim();
  const allPoNos = Array.from(
    new Set([primaryPoNo, ...linkedPoNumbersFromItems].filter(Boolean))
  );
  const poNo = allPoNos.join(', ');
  const includePo = ambiente.includePoInLetters !== false && Boolean(poNo);
  const blNo = String(ambiente.blNumber || 'POR CONFIRMAR').trim();

  // Build itemized table rows for Carta de No Previo (1 row per active invoice/PO line, congruent to the cent with totalInvoiceUsd)
  let noPrevioRows = [];
  if (Array.isArray(ambiente.noPrevioTableRows) && ambiente.noPrevioTableRows.length > 0) {
    noPrevioRows = ambiente.noPrevioTableRows;
  } else {
    const activeLineItems = (poItems || []).filter((it) => Number(it.quantity) > 0);
    if (activeLineItems.length > 0) {
      noPrevioRows = activeLineItems.map((it) => {
        const qty = Number(it.quantity) || 0;
        const unitPrice = Number(it.unit_price_usd) || 0;
        // Carta de No Previo MUST use official pedimento tariff description (e.g. TOLDOS DE FIBRAS SINTETICAS MARCA GREENLAND)
        const officialDesc =
          String(ambiente.letterMerchandiseDescription || '').trim().toUpperCase() ||
          inferLetterMerchandiseDescription([it], brand);
        return {
          factura: invNo,
          descripcion: officialDesc,
          valorUsd: Math.round(qty * unitPrice * 100) / 100,
        };
      });
    } else {
      noPrevioRows = [
        {
          factura: invNo,
          descripcion: merchandiseDesc,
          valorUsd: Math.round(Number(totalInvoiceUsd || 0) * 100) / 100,
        },
      ];
    }
  }
  const noPrevioTotalUsd =
    Math.round(noPrevioRows.reduce((s, r) => s + (Number(r.valorUsd) || 0), 0) * 100) / 100;

  const stripDot = (s) => String(s || '').trim().replace(/\.+$/, '');
  const cleanImpAddr = stripDot(imp.address);
  const cleanSupAddr = stripDot(supAddr);

  return {
    letterType,
    dateLine: `${imp.cityState} a ${dateStr}`,
    importer: {
      ...imp,
      address: cleanImpAddr,
    },
    customsOffice: selectedOffice,
    broker: {
      name: String(
        selectedBroker?.patent === brokerPat
          ? selectedBroker?.name || ambiente.brokerName
          : ambiente.brokerName || selectedBroker?.name || 'ROBERTO ROCHA GONZALEZ'
      )
        .replace(/·.*$/, '')
        .trim()
        .toUpperCase(),
      patent: String(selectedBroker?.patent || brokerPat || '3904').trim(),
    },
    supplier: {
      name: supName,
      address: cleanSupAddr,
      taxId: supTaxId,
    },
    invoiceNumber: invNo,
    invoiceDate: invDate,
    poNumber: poNo,
    includePo,
    originCountry: String(ambiente.originCountry || 'CHINA').toUpperCase(),
    incoterm: String(ambiente.incoterm || 'FOB').toUpperCase(),
    brand,
    umc: String(ambiente.umcLabel || 'PIEZA').toUpperCase(),
    fleteUsd,
    seguroUsd,
    blNumber: blNo,
    containerList: containerListFormatted,
    containerCount: rawContainers.length,
    noPrevioRows,
    noPrevioTotalUsd,
    extraNote318: String(ambiente.commercialDescriptionsNote || '').trim(),
    clarification: {
      fraction: String(ambiente.clarificationFraction || '94037003.00').trim(),
      description: String(ambiente.clarificationDescription || 'MESA PLEGABLE DE PLASTICO').trim(),
      nomFull: String(
        ambiente.clarificationNom ||
          'NOM-133/3-SCFI-1999 (Únicamente corrales y/o encierros para infantes)'
      ).trim(),
      nomShort: String(ambiente.clarificationNomShort || 'NOM-133/3-SCFI-1999').trim(),
      reason: String(
        ambiente.clarificationReason || 'no se trata de corrales y/o encierros para infantes'
      ).trim(),
      use: String(ambiente.clarificationUse || 'Venta al Público').trim(),
    },
  };
}

export function generateCustomsLetterText(params = {}) {
  const m = buildCustomsLetterModel(params);
  const fmtMoney = (v) =>
    `$${Number(v || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  if (m.letterType === 'no_previo') {
    const tableLines = m.noPrevioRows
      .map((r) => `| ${r.factura} | ${r.descripcion} | ${fmtMoney(r.valorUsd)} |`)
      .join('\n');

    return [
      m.dateLine,
      ``,
      `A.A. ${m.broker.name}`,
      `Patente ${m.broker.patent}`,
      ``,
      `${m.importer.name} representada por ${m.importer.legalRepName} con domicilio fiscal ubicado en: ${m.importer.address} y RFC: ${m.importer.rfc} acreditando conforme el artículo 19 del Código Fiscal de la Federación mediante ${m.importer.notaryDeed} Por medio del presente expongo la siguiente solicitud: En relación con el despacho aduanero de IMPORTACION que le hemos encomendado por la ${m.customsOffice.label} de la mercancía amparada por las facturas números:`,
      ``,
      `| FACTURA | DESCRIPCION | VALOR USD |`,
      tableLines,
      `| | | TOTAL: ${fmtMoney(m.noPrevioTotalUsd)} USD |`,
      ``,
      `Corresponden a la mercancía importada en los siguientes contenedores: ${m.containerList}, amparados con el B/L Máster // House: ${m.blNumber}${m.includePo ? ` (Orden de Compra: ${m.poNumber})` : ''}.`,
      ``,
      `En virtud de que la naturaleza y características de esas mercancías no hace factible realizar la manipulación necesaria para llevar a cabo un reconocimiento previo de las mismas sin que con ello se le ocasionen daños tanto al producto como a su empaque, a través de la presente solicitamos y autorizamos a usted lleve a cabo el trámite de dicha IMPORTACION siguiendo las instrucciones que a continuación detallamos:`,
      ``,
      `Deberá efectuar el despacho de esos contenedores SIN EFECTUARLES RECONOCIMIENTO PREVIO, en el entendido de que, mi representada reconoce que usted y su personal al seguir esta instrucción no podrán corroborar físicamente que las cantidades de mercancías y sus descripciones detalladas en las facturas corresponden a las que vienen contenidas en los bultos, ni que los números de identificación individual que le proporcionamos en el listado corresponden total o parcialmente en efecto a los que vienen señalados en las mercancías cuyo despacho le hemos encomendado, misma situación con los sellos de los contenedores asignados desde origen y que no pueden ser corroborados por dicha instrucción de no realizar reconocimiento previo.`,
      ``,
      `Se expresa pleno conocimiento de que ustedes como mi agente aduanal autorizado mediante encargo conferido se acogen a los beneficios de excluyentes de responsabilidad expresados en el artículo 54 de la Ley Aduanera en vigor.`,
      ``,
      `En este sentido, le manifiesto que conozco las consecuencias legales que pudieran generarse de existir diferencias entre las mercancías declaradas en los documentos y aquellas que físicamente se presenten al despacho, así como los gastos inherentes al contenedor, motivo por el cual, la empresa que represento asume cualquier responsabilidad de carácter económico o legal que de tal inexactitud se pudiera generar, dentro de lo cual se incluye nuestro compromiso de efectuar el pago de las multas y omisión de contribuciones que llegaran a imponerse.`,
      ``,
      `Sin más por el momento quedo de usted.`,
      ``,
      `ATENTAMENTE`,
      `________________________________`,
      `${m.importer.legalRepName}`,
      `${m.importer.legalRepRfc}`,
      `Representante Legal de ${m.importer.name}`,
    ].join('\n');
  }

  if (m.letterType === 'aclaratoria') {
    return [
      `CARTA ACLARATORIA`,
      m.dateLine,
      ``,
      `AGENCIA NACIONAL DE ADUANAS DE MEXICO`,
      `SECRETARIA DE HACIENDA Y CREDITO PUBLICO`,
      `${m.customsOffice.titular}`,
      `${m.customsOffice.cargo}`,
      `P r e s e n t e.`,
      ``,
      `${m.importer.legalRepTitlePrefix ? `${m.importer.legalRepTitlePrefix} ` : ''}${m.importer.legalRepName}, representante legal de la empresa ${m.importer.name} con RFC ${m.importer.rfc} y con domicilio fiscal en ${m.importer.address} así como para oír y recibir todo tipo de notificaciones con número de teléfono ${m.importer.phone}, con personalidad que acredito bajo ${m.importer.notaryDeed} y con correo electrónico ${m.importer.email}, comparezco ante Ud para hacer de su conocimiento lo siguiente:`,
      ``,
      `Factura: ${m.invoiceNumber}`,
      ...(m.includePo ? [`Orden de Compra (PO): ${m.poNumber}`] : []),
      `Proveedor: ${m.supplier.name}`,
      ``,
      `Así mismo que estamos importando:`,
      `FRACCION: ${m.clarification.fraction}`,
      `DESCRIPCION: ${m.clarification.description}`,
      `Mismos que se encuentran sujetos a ${m.clarification.nomFull}`,
      ``,
      `El presente es con el fin de aclarar que nuestro producto no se encuentra sujeto a dicha ${m.clarification.nomShort} toda vez que ${m.clarification.reason}.`,
      `Así mismo que el uso del producto es: ${m.clarification.use}`,
      ``,
      `Sin más por el momento me reitero a sus órdenes para cualquier duda o aclaración.`,
      ``,
      `Atentamente,`,
      `${m.importer.legalRepName}`,
      `Representante Legal de ${m.importer.name}`,
    ].join('\n');
  }

  // Default: Carta Regla 3.1.8 RGCE (Exact format from Manzanillo & Lázaro Cárdenas templates)
  return [
    m.dateLine,
    ``,
    `AGENCIA NACIONAL DE ADUANAS DE MEXICO`,
    `SECRETARIA DE HACIENDA Y CREDITO PUBLICO`,
    `${m.customsOffice.titular}`,
    `${m.customsOffice.cargo}`,
    `PRESENTE`,
    ``,
    `Yo ${m.importer.legalRepName} en mi carácter de representante legal de la empresa ${m.importer.name} con RFC: ${m.importer.rfc} domicilio fiscal ubicado en ${m.importer.address} comparezco y expongo bajo protesta de decir verdad`,
    ``,
    `Traducción y desglose conforme al Art 65 y Art 36-A fracción I de la Ley Aduanera en Vigor y Regla 3.1.8 de las Reglas Generales de Comercio Exterior vigentes:`,
    ``,
    `Importador: ${m.importer.name}`,
    `Domicilio fiscal: ${m.importer.address}.`,
    `RFC: ${m.importer.rfc}`,
    `Factura Comercial No: ${m.invoiceNumber} de fecha: ${m.invoiceDate}`,
    ...(m.includePo ? [`Orden de Compra (PO): ${m.poNumber}`] : []),
    `Proveedor: ${m.supplier.name}`,
    `Domicilio: ${m.supplier.address}.`,
    `Tax ID: ${m.supplier.taxId}`,
    `Origen: ${m.originCountry}`,
    `Incoterm: ${m.incoterm}`,
    `Marca: ${m.brand}`,
    `UMC: ${m.umc}`,
    `Fletes: ${fmtMoney(m.fleteUsd)} USD`,
    `Seguro: ${fmtMoney(m.seguroUsd)} USD`,
    ``,
    `Declaro bajo protesta de decir verdad:`,
    ...(m.extraNote318 ? [m.extraNote318, ``] : []),
    `Sin más por el momento protesto lo necesario`,
    ``,
    `${m.importer.legalRepName}`,
    `Representante Legal de ${m.importer.name}`,
  ].join('\n');
}

// Quote-aware TSV/CSV row parser so Excel multi-line cells ("SN-F180-19\nWHITE\n...") stay as ONE cell
function parseExcelTsvRows(text = '') {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const s = String(text || '');

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const next = s[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"' && cell.trim() === '') {
        inQuotes = true;
      } else if (ch === '\t') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.length > 0));
}

// Parses tab-separated rows copied straight from an Excel Commercial Invoice / Packing List Container Breakdown
export function parseExcelPasteContainers(
  pastedText = '',
  defaultDispatchOrOpts = '-00'
) {
  const opts =
    typeof defaultDispatchOrOpts === 'object' && defaultDispatchOrOpts !== null
      ? defaultDispatchOrOpts
      : { defaultDispatch: defaultDispatchOrOpts || '-00' };
  const defaultDispatch = opts.defaultDispatch || '-00';
  const skuMappings = Array.isArray(opts.skuMappings) ? opts.skuMappings : [];
  const poItems = Array.isArray(opts.poItems) ? opts.poItems : [];

  const rows = parseExcelTsvRows(pastedText);
  if (rows.length === 0) return [];

  const num = (val) => {
    const cleaned = String(val || '').replace(/[^0-9.-]/g, '');
    if (!cleaned) return NaN;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  };
  const isPureNumberCell = (val) =>
    /^[\s$]*[\d,]+(?:\.\d+)?\s*(?:KGS?|CTNS?|PCS|PKGS?|CBM|M3)?$/i.test(String(val || '').trim());

  // 1. Detect column map from header rows (supports 2-3 row merged Excel headers like:
  //    Quantity -> CTNS | PCS | Unit G.W. | G.W. | Unit N.W. | N.W. | Meas.(CBM)
  //    AND per-carton layouts like: CBM/CTN | Weight/CTN (kg) -> N.W | G.W | Qty/CTN | CTN QTY)
  const colMap = {
    ctns: -1,
    pcs: -1,
    qtyPerCtn: -1,
    unitGw: -1,
    gw: -1,
    unitNw: -1,
    nw: -1,
    unitCbm: -1,
    cbm: -1,
  };
  let headerHasPerCartonWeight = false;

  const isHeaderRow = (cols) => {
    const joined = cols.join(' ').toUpperCase();
    const hasContainer = /\b[A-Z]{4}\d{7}\b/.test(joined);
    if (hasContainer) return false;
    const headerHits = [
      /\bQUANTITY\b/,
      /\bCTNS?\b/,
      /\bCARTONS?\b/,
      /\bPCS\b/,
      /\bQTY\b/,
      /G\.?\s*W\.?/,
      /N\.?\s*W\.?/,
      /GROSS\s*WEIGHT/,
      /NET\s*WEIGHT/,
      /WEIGHT\s*\/\s*CTN/,
      /CBM\s*\/\s*CTN/,
      /QTY\s*\/\s*CTN/,
      /PACKING\s*INFO/,
      /\bHSCODE\b/,
      /\bBOOKING\b/,
      /\bMEAS\b/,
      /\bCBM\b/,
      /\bCONTAINER\b/,
      /\bCONTENEDOR\b/,
      /\bITEM\s*NO\b/,
      /\bDESCRIPTION\b/,
    ].filter((rx) => rx.test(joined)).length;
    return headerHits >= 2 || (headerHits >= 1 && !cols.some((c) => isPureNumberCell(c)));
  };

  for (const cols of rows) {
    if (!isHeaderRow(cols)) continue;
    cols.forEach((rawCell, idx) => {
      const c = rawCell.toUpperCase().replace(/\s+/g, ' ');
      if (!c) return;
      if (/(WEIGHT|WT|KG)\s*\/\s*(CTN|CARTON|BOX|PKG)|WEIGHT\s+PER\s+(CTN|CARTON)/.test(c)) {
        headerHasPerCartonWeight = true;
      }
      if (/(QTY|PCS|PIECES|UNITS?)\s*\/\s*(CTN|CARTON|BOX|PKG)|\b(QTY|PCS)\s+PER\s+(CTN|CARTON)/.test(c)) {
        colMap.qtyPerCtn = idx;
      } else if (/(CBM|MEAS|VOL|M3)\s*\/\s*(CTN|CARTON|BOX|PKG)|UNIT.*(CBM|MEAS|M3)/.test(c)) {
        colMap.unitCbm = idx;
      } else if (/\b(CTNS?|CARTONS?|PKGS?|PACKAGES?|BULTOS)\b/.test(c) && !/\/\s*(CTN|CARTON)/.test(c) && !/CARTON\s*SIZE/.test(c)) {
        colMap.ctns = idx;
      } else if (/\b(PCS|PIECES|PIEZAS|QTY)\b/.test(c) && !/UNIT|\/\s*CTN/.test(c)) {
        colMap.pcs = idx;
      } else if (/(UNIT|\/\s*CTN|PER\s*CTN).*(G\.?\s*W|GROSS)|(G\.?\s*W|GROSS).*(UNIT|\/\s*CTN|PER\s*CTN)/.test(c)) {
        colMap.unitGw = idx;
      } else if (/(G\.?\s*W|GROSS\s*WEIGHT|PESO\s*BRUTO)/.test(c) && !/UNIT/.test(c)) {
        if (headerHasPerCartonWeight && !/TOTAL/.test(c)) {
          colMap.unitGw = idx;
        } else {
          colMap.gw = idx;
        }
      } else if (/(UNIT|\/\s*CTN|PER\s*CTN).*(N\.?\s*W|NET)|(N\.?\s*W|NET).*(UNIT|\/\s*CTN|PER\s*CTN)/.test(c)) {
        colMap.unitNw = idx;
      } else if (/(N\.?\s*W|NET\s*WEIGHT|PESO\s*NETO)/.test(c) && !/UNIT/.test(c)) {
        if (headerHasPerCartonWeight && !/TOTAL/.test(c)) {
          colMap.unitNw = idx;
        } else {
          colMap.nw = idx;
        }
      } else if (/\b(MEAS|CBM|VOL|M3)\b/.test(c)) {
        colMap.cbm = idx;
      }
    });
  }

  // Build normalized lookup list for Supplier SKUs and Internal SKUs (specificity-ordered: multi-word color SKUs before base SKUs)
  const knownRefs = [];
  const supSkuCounts = new Map();
  for (const m of skuMappings) {
    const supUpper = String(m.supplier_sku || '').trim().toUpperCase();
    if (supUpper) supSkuCounts.set(supUpper, (supSkuCounts.get(supUpper) || 0) + 1);
  }
  const colorNameRx = /\b(BLACK|NEGRO|NEGRA|WHITE|BLANCO|BLANCA|GREY|GRAY|GRIS|BROWN|CAFE|RATTAN|RATAN)\b/i;

  for (const m of skuMappings) {
    const supSku = String(m.supplier_sku || '').trim();
    const intSku = String(m.internal_sku || m.sku || m.products?.sku || '').trim();
    const prodName = String(m.product_name || m.products?.name || '').trim();
    if (supSku) {
      const label = intSku ? `${supSku} (${intSku})` : supSku;
      knownRefs.push({
        token: supSku.toUpperCase(),
        label,
      });
      // If two mappings ever share the exact same bare supplier_sku (e.g. both "SN-C04"), also register
      // a color-qualified token from product_name (e.g. "SN-C04 BLACK") so color text disambiguates them.
      if ((supSkuCounts.get(supSku.toUpperCase()) || 0) > 1 && prodName) {
        const cm = prodName.match(colorNameRx);
        if (cm) {
          knownRefs.push({
            token: `${supSku.toUpperCase()} ${cm[1].toUpperCase()}`,
            label,
          });
        }
      }
    }
  }
  for (const it of poItems) {
    const intSku = String(it.sku || it.products?.sku || '').trim();
    const supSku = String(it.supplier_sku || '').trim();
    if (supSku && !knownRefs.some((k) => k.token === supSku.toUpperCase())) {
      knownRefs.push({
        token: supSku.toUpperCase(),
        label: intSku ? `${supSku} (${intSku})` : supSku,
      });
    }
    if (intSku && !knownRefs.some((k) => k.token === intSku.toUpperCase())) {
      knownRefs.push({
        token: intSku.toUpperCase(),
        label: supSku ? `${supSku} (${intSku})` : intSku,
      });
    }
  }
  const normalizedKnownRefs = normalizeSkuRefList(knownRefs);

  const matchSkuInText = (rawText) => {
    const upper = normalizeSkuSearchText(rawText);
    if (!upper) return '';
    for (const ref of normalizedKnownRefs) {
      if (matchesSkuRefInText(upper, ref)) return ref.label;
    }
    // Generic supplier model code (e.g. SN-F180-19, FM-3045, GL54)
    const generic = upper.match(/\b([A-Z]{2,5}-[A-Z0-9]{2,6}(?:-[A-Z0-9]{1,5})?|GL\d{1,3}[A-Z0-9-]*)\b/);
    if (generic && !/^(UNIT|KGS|PCS|CTNS|CBM|FOB|CIF|EXW|40HQ|40GP|20GP)$/.test(generic[1])) {
      return generic[1];
    }
    return '';
  };

  // 2. Parse container header rows and product breakdown rows
  const containersMap = new Map();
  let activeContainerNo = '';

  for (const cols of rows) {
    if (isHeaderRow(cols)) continue;

    const joined = cols.join(' ').trim();
    const upperJoined = joined.toUpperCase();

    // Detect ISO container number (4 letters + 7 digits), with optional "/SEAL" right after
    let foundCnt = '';
    let foundSeal = '';
    let cntColIdx = -1;
    for (let i = 0; i < cols.length; i++) {
      const m = cols[i]
        .toUpperCase()
        .match(/\b([A-Z]{4}\d{7})(?:\s*[/\\-]\s*([A-Z0-9]{4,18}))?\b/);
      if (m) {
        foundCnt = m[1];
        foundSeal = m[2] || '';
        cntColIdx = i;
        break;
      }
    }

    // Skip TOTAL / SUBTOTAL / GRAND TOTAL rows (even when "Total" is not in column A)
    if (!foundCnt && /\b(GRAND\s+)?(SUB)?TOTAL\b/.test(upperJoined)) continue;

    if (foundCnt) {
      activeContainerNo = foundCnt;
      if (!containersMap.has(foundCnt)) {
        const idx = containersMap.size + 1;
        containersMap.set(foundCnt, {
          id: `cnt-paste-${Date.now()}-${idx}`,
          containerNumber: foundCnt,
          sealNumber: foundSeal,
          type: '40HQ',
          packages: 0,
          grossWeightKg: 0,
          netWeightKg: 0,
          cbm: 0,
          dispatchCode: idx <= 2 ? defaultDispatch : '-01',
          skuItems: [],
        });
      } else if (foundSeal && !containersMap.get(foundCnt).sealNumber) {
        containersMap.get(foundCnt).sealNumber = foundSeal;
      }

      // Check if this same row ALSO has product numbers (single-line format) or if it's a container sub-header row (Image 3 format)
      const otherNonEmpty = cols.filter((c, i) => i !== cntColIdx && c.length > 0);
      const hasNumbersOnCntRow = otherNonEmpty.some((c) => isPureNumberCell(c));
      if (!hasNumbersOnCntRow) {
        continue; // Pure container header row like "WHSU8155936/WHLX774124"
      }
    }

    // Do NOT create phantom CNT-1 before we have seen a real container!
    if (!activeContainerNo || !containersMap.has(activeContainerNo)) {
      continue;
    }

    const entry = containersMap.get(activeContainerNo);

    // Detect container type if mentioned
    const typeM = upperJoined.match(/\b(20GP|40GP|40HQ|40HC|45HQ)\b/);
    if (typeM) entry.type = typeM[1] === '40HC' ? '40HQ' : typeM[1];

    // Identify SKU from meaningful text columns (ignore dashes / empty placeholders like "-", "—", "N/A")
    const isEmptyPlaceholder = (val) =>
      /^[-–—./\s]+$/.test(String(val || '').trim()) || /^N\/?A$/i.test(String(val || '').trim());
    const textCells = cols.filter(
      (c, i) => i !== cntColIdx && c && !isPureNumberCell(c) && !isEmptyPlaceholder(c)
    );
    const skuLabel = matchSkuInText(textCells.join(' '));

    // Extract quantities & weights using detected column map first, then smart numeric pattern fallback
    let ctns = colMap.ctns >= 0 ? num(cols[colMap.ctns]) : NaN;
    let pcs = colMap.pcs >= 0 ? num(cols[colMap.pcs]) : NaN;
    const qtyPerCtn = colMap.qtyPerCtn >= 0 ? num(cols[colMap.qtyPerCtn]) : NaN;
    const unitGw = colMap.unitGw >= 0 ? num(cols[colMap.unitGw]) : NaN;
    const unitNw = colMap.unitNw >= 0 ? num(cols[colMap.unitNw]) : NaN;
    const unitCbm = colMap.unitCbm >= 0 ? num(cols[colMap.unitCbm]) : NaN;
    let gw = colMap.gw >= 0 ? num(cols[colMap.gw]) : NaN;
    let nw = colMap.nw >= 0 ? num(cols[colMap.nw]) : NaN;
    let cbm = colMap.cbm >= 0 ? num(cols[colMap.cbm]) : NaN;

    // Fallback when user copied rows WITHOUT headers
    const numericCells = cols
      .filter((c, i) => i !== cntColIdx && isPureNumberCell(c) && !/^\s*\d{8,10}\s*$/.test(c))
      .map((c) => num(c))
      .filter((n) => !Number.isNaN(n));

    if (
      Number.isNaN(ctns) &&
      Number.isNaN(gw) &&
      Number.isNaN(unitGw) &&
      numericCells.length > 0
    ) {
      if (numericCells.length >= 6) {
        // Common Chinese Packing List layout: [CTNS, PCS, Unit GW, Total GW, Unit NW, Total NW, CBM?]
        ctns = numericCells[0];
        pcs = numericCells[1];
        gw = numericCells[3];
        nw = numericCells[5];
        if (numericCells[6] !== undefined) cbm = numericCells[6];
      } else if (numericCells.length === 5) {
        // [CTNS, PCS, Total GW, Total NW, CBM]
        ctns = numericCells[0];
        pcs = numericCells[1];
        gw = numericCells[2];
        nw = numericCells[3];
        cbm = numericCells[4];
      } else if (numericCells.length === 4) {
        // [CTNS, PCS, Total GW, CBM] or [CTNS, Unit GW, Total GW, CBM]
        ctns = numericCells[0];
        pcs = numericCells[1] >= 10 && numericCells[1] >= ctns * 0.5 ? numericCells[1] : ctns;
        gw = numericCells[2];
        cbm = numericCells[3];
      } else if (numericCells.length === 3) {
        // [PCS/CTNS, CTNS/GW, GW]
        ctns = numericCells[0];
        pcs = numericCells[0];
        gw = numericCells[2] > numericCells[1] ? numericCells[2] : numericCells[1];
      } else if (numericCells.length === 2) {
        ctns = numericCells[0];
        pcs = numericCells[0];
        gw = numericCells[1];
      }
    }

    const rowCtns = Number.isFinite(ctns) && ctns > 0 ? ctns : 0;
    const rowPcs =
      Number.isFinite(pcs) && pcs > 0
        ? pcs
        : Number.isFinite(qtyPerCtn) && qtyPerCtn > 0 && rowCtns > 0
        ? qtyPerCtn * rowCtns
        : rowCtns;

    // Resolve total row Gross Weight, Net Weight & CBM — multiplying per-carton unit weights × CTN QTY automatically!
    // Guard: a single carton never weighs > 500 kg or exceeds 10 CBM (if larger, it's already a row/grand total).
    let rowGw = 0;
    if (Number.isFinite(gw) && gw > 0) {
      const looksLikePerCartonGw =
        rowCtns >= 20 && gw <= 150 && gw / rowCtns < 0.5;
      rowGw = looksLikePerCartonGw ? Number((gw * rowCtns).toFixed(2)) : gw;
    } else if (Number.isFinite(unitGw) && unitGw > 0 && rowCtns > 0) {
      rowGw = unitGw <= 500 ? Number((unitGw * rowCtns).toFixed(2)) : unitGw;
    }

    let rowNw = 0;
    if (Number.isFinite(nw) && nw > 0) {
      const looksLikePerCartonNw =
        rowCtns >= 20 && nw <= 150 && nw / rowCtns < 0.5;
      rowNw = looksLikePerCartonNw ? Number((nw * rowCtns).toFixed(2)) : nw;
    } else if (Number.isFinite(unitNw) && unitNw > 0 && rowCtns > 0) {
      rowNw = unitNw <= 500 ? Number((unitNw * rowCtns).toFixed(2)) : unitNw;
    }

    let rowCbm = 0;
    if (Number.isFinite(cbm) && cbm > 0) {
      const looksLikePerCartonCbm = rowCtns >= 20 && cbm < 0.5;
      rowCbm = looksLikePerCartonCbm ? Number((cbm * rowCtns).toFixed(3)) : cbm;
    } else if (Number.isFinite(unitCbm) && unitCbm > 0 && rowCtns > 0) {
      rowCbm = unitCbm <= 10 ? Number((unitCbm * rowCtns).toFixed(3)) : unitCbm;
    }

    // Detect & skip unlabeled Excel subtotal / grand-total rows (including red "Total" rows copied without col A
    // that contain "-" placeholders like "- | - | - | 134.677 | 33714 | 35383 | - | 1669"!)
    const hasPriorData =
      entry.packages > 0 || entry.grossWeightKg > 0 || (entry.skuItems || []).length > 0;
    if (textCells.length === 0 && !skuLabel && hasPriorData) {
      let grandCtns = 0;
      let grandGw = 0;
      let grandCbm = 0;
      for (const c of containersMap.values()) {
        grandCtns += Number(c.packages) || 0;
        grandGw += Number(c.grossWeightKg) || 0;
        grandCbm += Number(c.cbm) || 0;
      }
      const rawGwCandidate = Number.isFinite(gw) && gw > 0 ? gw : Number.isFinite(unitGw) ? unitGw : 0;
      const rawCbmCandidate = Number.isFinite(cbm) && cbm > 0 ? cbm : Number.isFinite(unitCbm) ? unitCbm : 0;

      const ctnsMatchesSum =
        rowCtns > 0 &&
        ((entry.packages > 0 && Math.abs(rowCtns - entry.packages) <= 0.5) ||
          (grandCtns > 0 && Math.abs(rowCtns - grandCtns) <= 0.5));
      const gwMatchesSum =
        (rowGw > 0 &&
          ((entry.grossWeightKg > 0 && Math.abs(rowGw - entry.grossWeightKg) <= 2) ||
            (grandGw > 0 && Math.abs(rowGw - grandGw) <= 5))) ||
        (rawGwCandidate > 0 && grandGw > 0 && Math.abs(rawGwCandidate - grandGw) <= 5);
      const cbmMatchesSum =
        (rowCbm > 0 &&
          ((entry.cbm > 0 && Math.abs(rowCbm - entry.cbm) <= 1) ||
            (grandCbm > 0 && Math.abs(rowCbm - grandCbm) <= 2))) ||
        (rawCbmCandidate > 0 && grandCbm > 0 && Math.abs(rawCbmCandidate - grandCbm) <= 2);

      const looksLikeSubtotalOrGrandTotal =
        ctnsMatchesSum ||
        gwMatchesSum ||
        cbmMatchesSum ||
        ((entry.skuItems || []).length > 0 &&
          ((rowCtns > 0 && rowCtns >= entry.packages) ||
            (rowGw > 0 && rowGw >= entry.grossWeightKg)));
      if (looksLikeSubtotalOrGrandTotal) {
        continue;
      }
    }

    if (skuLabel && rowPcs > 0) {
      const existingSku = entry.skuItems.find((s) => s.sku === skuLabel);
      if (existingSku) {
        existingSku.qty += rowPcs;
        existingSku.packages += rowCtns;
        existingSku.grossWeightKg = Number((existingSku.grossWeightKg + rowGw).toFixed(2));
      } else {
        entry.skuItems.push({
          sku: skuLabel,
          qty: rowPcs,
          packages: rowCtns,
          grossWeightKg: rowGw,
        });
      }
    }

    entry.packages = Number(entry.packages || 0) + rowCtns;
    entry.grossWeightKg = Number((Number(entry.grossWeightKg || 0) + rowGw).toFixed(2));
    entry.netWeightKg = Number((Number(entry.netWeightKg || 0) + rowNw).toFixed(2));
    entry.cbm = Number((Number(entry.cbm || 0) + rowCbm).toFixed(3));
  }

  return Array.from(containersMap.values()).map((c) => ({
    ...c,
    packages: c.packages ? String(c.packages) : '',
    grossWeightKg: c.grossWeightKg ? c.grossWeightKg.toFixed(2) : '',
    netWeightKg: c.netWeightKg ? c.netWeightKg.toFixed(2) : '',
    cbm: c.cbm ? String(c.cbm) : '',
    skuBreakdownText: (c.skuItems || [])
      .map((s) => `${s.sku}: ${Number(s.qty).toLocaleString('en-US')}`)
      .join(', '),
  }));
}

const CONTRACT_TAG_PREFIX = '<!--FT_CONTRACT_2027:';
const CONTRACT_TAG_SUFFIX = '-->';

export function stripSupplierContractTag(rawNotes = '') {
  if (typeof rawNotes !== 'string') return '';
  const sIdx = rawNotes.indexOf(CONTRACT_TAG_PREFIX);
  if (sIdx === -1) return rawNotes.trim();
  const eIdx = rawNotes.indexOf(CONTRACT_TAG_SUFFIX, sIdx);
  if (eIdx === -1) return rawNotes.trim();
  return (rawNotes.slice(0, sIdx) + rawNotes.slice(eIdx + CONTRACT_TAG_SUFFIX.length)).trim();
}

export function extractSupplierContract(supplier = {}) {
  const shortCode = String(supplier?.short_name || supplier?.shortName || supplier?.company_name || 'SUP')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

  const defaults = {
    contractNumber: `CM-2027-${shortCode || '001'}`,
    startDate: '2027-01-01',
    endDate: '2027-12-31',
    status: 'pending_signature', // 'pending_signature' | 'signed'
    signerName: supplier?.contact_name || '',
    signerTitle: 'Authorized Legal Representative / Export Director',
    signedAt: '',
    signatureDataUrl: '',
    redChopDataUrl: '',
    signedPdfPath: '',
    signedPdfName: '',
    documentHash: '',
    incoterm: supplier?.default_incoterm || 'FOB',
    paymentTerms: supplier?.payment_terms || '30% T/T deposit, 70% T/T against B/L copy',
    vinculacion: 'NO',
    profileConfirmed: false,
    profileConfirmedAt: '',
    loadingPorts: [],
  };

  if (typeof supplier?.notes === 'string') {
    const sIdx = supplier.notes.indexOf(CONTRACT_TAG_PREFIX);
    if (sIdx !== -1) {
      const eIdx = supplier.notes.indexOf(CONTRACT_TAG_SUFFIX, sIdx);
      if (eIdx !== -1) {
        try {
          const parsed = JSON.parse(
            supplier.notes.slice(sIdx + CONTRACT_TAG_PREFIX.length, eIdx)
          );
          const merged = { ...defaults, ...parsed };
          merged.loadingPorts = Array.isArray(merged.loadingPorts)
            ? merged.loadingPorts.map((p) => String(p || '').trim()).filter(Boolean)
            : [];
          return merged;
        } catch {}
      }
    }
  }
  return defaults;
}

export function embedSupplierContractInNotes(rawNotes = '', contractData = {}) {
  let clean = typeof rawNotes === 'string' ? rawNotes : '';
  const sIdx = clean.indexOf(CONTRACT_TAG_PREFIX);
  if (sIdx !== -1) {
    const eIdx = clean.indexOf(CONTRACT_TAG_SUFFIX, sIdx);
    if (eIdx !== -1) {
      clean = (clean.slice(0, sIdx) + clean.slice(eIdx + CONTRACT_TAG_SUFFIX.length)).trim();
    }
  }
  const tag = `${CONTRACT_TAG_PREFIX}${JSON.stringify(contractData)}${CONTRACT_TAG_SUFFIX}`;
  return clean ? `${clean}\n${tag}` : tag;
}

// Bilingual (EN / ES) 2027 Master International Supply & Manufacturing Agreement compliant with Mexican Customs Art. 59 III, Arts. 64-68 LA & Art. 81 VII RLA
export function generateMasterSupplyContract2027Text({
  supplier = {},
  importerProfile = {},
  contractData = {},
}) {
  const impName = importerProfile?.name || 'GREENLAND PRODUCTS S.A. DE C.V.';
  const impRfc = importerProfile?.rfc || 'GPR230911971';
  const impAddr =
    importerProfile?.address ||
    'BLVD. VITO ALESSIO ROBLES No. Ext. 3550 No. Int. 9, COL. NAZARIO S ORTIZ GARZA, SALTILLO, C.P. 25100, COAHUILA, MÉXICO';

  const supName =
    supplier?.company_name || supplier?.name || 'FOREIGN MANUFACTURER CO., LTD.';
  const supTaxId = supplier?.tax_id || supplier?.taxId || 'PENDING TAX ID';
  const supAddr = supplier?.address || 'CHINA';
  const cNum = contractData?.contractNumber || 'CM-2027-001';
  const incoterm = contractData?.incoterm || supplier?.default_incoterm || 'FOB';
  const paymentTerms =
    contractData?.paymentTerms ||
    supplier?.payment_terms ||
    '30% T/T deposit upon PO confirmation, 70% T/T against B/L copy';

  return [
    `MASTER INTERNATIONAL SUPPLY & MANUFACTURING AGREEMENT (2027)`,
    `CONTRATO MARCO ANUAL DE SUMINISTRO INTERNACIONAL (ART. 59 III LA Y ART. 81 VII RLA)`,
    `Contract No. / Folio: ${cNum} | Effective Term / Vigencia: January 1, 2027 – December 31, 2027`,
    `================================================================================`,
    ``,
    `1. IDENTIFICATION OF THE PARTIES & NON-AFFILIATION (IDENTIFICACIÓN DE LAS PARTES Y NO VINCULACIÓN - ART. 64 LA)`,
    `• BUYER / IMPORTADOR (COMPRADOR):`,
    `  Legal Name / Razón Social: ${impName}`,
    `  Mexican Tax ID / RFC: ${impRfc}`,
    `  Fiscal Address / Domicilio Fiscal: ${impAddr}`,
    ``,
    `• SELLER / MANUFACTURER (PROVEEDOR EXTRANJERO):`,
    `  Legal Name / Razón Social: ${supName}`,
    `  Unified Social Credit Code / Tax ID: ${supTaxId}`,
    `  Registered Factory Address & Postal Code / Domicilio Completo: ${supAddr}`,
    ``,
    `• CORPORATE NON-AFFILIATION DECLARATION (DECLARACIÓN DE NO VINCULACIÓN):`,
    `  Both parties expressly declare under oath that NO corporate, shareholding, or management affiliation exists between Buyer and Seller ("VINCULACIÓN: NO") within the meaning of Article 68 of the Mexican Customs Law (Ley Aduanera), and all prices reflect arm's-length transaction values.`,
    ``,
    `2. OBJECT, PURCHASE ORDERS & CROSS-TRACEABILITY (OBJETO, ÓRDENES DE COMPRA Y TRAZABILIDAD - ART. 81 VII RLA)`,
    `  This Master Agreement governs all international sales of merchandise manufactured by Seller for Buyer during the 2027 fiscal year (01/Jan/2027 to 31/Dec/2027).`,
    `  Each individual shipment shall be requested via a numbered Purchase Order (PO) issued by Buyer and confirmed by Seller, and invoiced via a Commercial Invoice (Documento Equivalente) that strictly references the corresponding PO number and wire transfer payments (T/T Swift).`,
    ``,
    `3. MANDATORY COMMERCIAL INVOICE REQUIREMENTS (REQUISITOS DE FACTURA COMERCIAL - ART. 36-A LA & REGLA 3.1.8 RGCE)`,
    `  Seller agrees that every Commercial Invoice issued under this Agreement must state:`,
    `  (a) Exact Place and Date of Issue; (b) Unique Invoice Number; (c) Seller's full legal name, Tax ID (${supTaxId}), and complete address including Postal/Zip Code; (d) Buyer's full legal name (${impName}), RFC (${impRfc}), and fiscal address; (e) Detailed commercial description of each item (internal SKU codes alone are prohibited), commercial unit of measure (UMC), quantity, unit price, and total value; (f) Brand, model, or technical specification; (g) Agreed INCOTERM (${incoterm}); and (h) Currency (USD) and any itemized commercial discounts.`,
    ``,
    `4. TRANSACTION VALUE, CURRENCY, INCOTERM & PAYMENT TERMS (PRECIO, MONEDA, INCOTERM Y PAGO - ARTS. 64 Y 65 LA)`,
    `  • Currency / Moneda: United States Dollars (USD).`,
    `  • Agreed INCOTERM / Incoterm Pactado: ${incoterm} (Incoterms® 2020), defining the exact allocation of inland origin charges, ocean freight, and marine insurance under Article 65 of the Mexican Customs Law.`,
    `  • Payment Terms / Condiciones de Pago: ${paymentTerms}, payable exclusively via international bank wire transfer (T/T) from Buyer's corporate bank account to Seller's registered corporate bank account.`,
    ``,
    `5. ROYALTIES, COMMISSIONS & POST-IMPORTATION ADJUSTMENTS (REGALÍAS, COMISIONES Y DESCUENTOS - ARTS. 65 Y 66 LA)`,
    `  The parties confirm that NO undisclosed royalties, license fees, subsequent proceeds, or brokerage commissions are payable by Buyer as a condition of sale of the goods (USD $0.00). Any commercial discount or rebate must be explicitly itemized on the Commercial Invoice or supported by a formal Credit Note prior to customs clearance.`,
    ``,
    `6. EXECUTION BY HANDWRITTEN SIGNATURE AND/OR OFFICIAL COMPANY RED CHOP (FIRMA AUTÓGRAFA Y SELLO OFICIAL DE LA EMPRESA)`,
    `  This Master Agreement is executed electronically and/or with the Seller's Official Company Red Chop (公章 / 合同专用章) and the authorized representative's signature, effective January 1, 2027 through December 31, 2027.`,
  ].join('\n');
}

// Auto-classifies a file into its exact document vault slot based on filename so users can bulk-upload multiple files at once
export function classifyShippingDocumentSlot(fileName = '', mode = 'admin') {
  const n = String(fileName || '').toLowerCase();

  // Proforma Invoice (PI) must be checked BEFORE generic 'invoice'
  if (
    /\bproforma\b/.test(n) ||
    /(?:^|[\s_-])pi(?:[\s_.-]|$|\d)/.test(n) ||
    /po[\s_-]?confirm/.test(n)
  ) {
    return 'pi_confirmation';
  }

  // Packing List / Container Breakdown
  if (
    /packing|pkl|breakdown|contened/.test(n) ||
    /(?:^|[\s_-])pl(?:[\s_.-]|$|\d)/.test(n)
  ) {
    return 'packing_list';
  }

  // Commercial Invoice / Factura Comercial
  if (
    /invoice|factura|comercial/.test(n) ||
    /(?:^|[\s_-])ci(?:[\s_.-]|$|\d)/.test(n)
  ) {
    return 'invoice';
  }

  if (mode === 'admin') {
    if (/(?:^|[\s_-])(mbl|hbl|bl)(?:[\s_.-]|$|\d)/.test(n) || /bill[\s_-]?of[\s_-]?lading|revalid/.test(n)) {
      return 'bl';
    }
    if (/debit|flete|freight|seguro|insur/.test(n)) {
      return 'debit_note';
    }
    if (/carta|3\.?1\.?8|previo|aclarat/.test(n)) {
      return 'carta_318';
    }
    if (/swift|transfer|comprobante[\s_-]?pago|pago[\s_-]?tt|\btt\b|wire|banc/.test(n)) {
      return 'swift_payment';
    }
    if (/\bmve\b|mnva|manifestaci[oó]n[\s_-]?de[\s_-]?valor|formato[\s_-]?e2/.test(n)) {
      return 'mve_acuse';
    }
    if (/pedimento|cove|vucem|acuse/.test(n)) {
      return 'pedimento';
    }
    if (/(?:^|[\s_-])po(?:[\s_.-]|$|\d)/.test(n) || /orden[\s_-]?de[\s_-]?compra|contrato/.test(n)) {
      return 'po';
    }
    return 'carta_318';
  }

  // Manufacturer portal fallback -> Certificate / Other
  return 'certificate';
}

// Per-shipment document isolation helpers (zero DB schema migration: encodes /sh_<shipmentId>/ inside storage_path)
export function getDocShipmentId(doc = {}) {
  const path = String(doc?.storage_path || doc?.storagePath || '');
  const m = path.match(/\/sh_([A-Za-z0-9_-]+)\//);
  return m ? m[1] : null;
}

export function filterDocsForShipment(docs = [], shipmentId = 'emb-1', isFirstShipment = true) {
  const targetId = String(shipmentId || 'emb-1');
  return (Array.isArray(docs) ? docs : []).filter((d) => {
    const docShId = getDocShipmentId(d);
    if (docShId) return docShId === targetId;
    // Legacy documents uploaded before partial-shipment scoping belong exclusively to Shipment #1
    return Boolean(isFirstShipment);
  });
}

export function buildShipmentDocStoragePath(receptionId, shipmentId, slotType, ext = 'pdf') {
  const safeSh = String(shipmentId || 'emb-1').replace(/[^A-Za-z0-9_-]/g, '');
  const cleanExt = String(ext || 'pdf').replace(/[^A-Za-z0-9]/g, '') || 'pdf';
  const uniq = `${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;
  return `${receptionId}/sh_${safeSh}/${slotType}_${uniq}.${cleanExt}`;
}

// ─── Per-Operation Pre-Reception Isolation (1 Op# = 1 Independent Reception) ──────────
const RECEPTION_SHIPMENT_TAG_REGEX = /\[FT_SHIPMENT:([A-Za-z0-9_-]+)\]/;
const RECEPTION_SHIPMENT_TAG_GLOBAL = /\s*\[FT_SHIPMENT:[^\]]*\]/g;

function normalizeOpKey(rawOp = '') {
  const s = String(rawOp || '').trim();
  if (!s) return '';
  return s.replace(/^op\s*/i, 'op').replace(/\s+/g, '').toLowerCase();
}

export function extractShipmentIdFromReceptionNotes(notes = '') {
  const m = String(notes || '').match(RECEPTION_SHIPMENT_TAG_REGEX);
  return m ? m[1] : null;
}

export function stripShipmentTagFromReceptionNotes(notes = '') {
  return String(notes || '').replace(RECEPTION_SHIPMENT_TAG_GLOBAL, '').trim();
}

export function embedShipmentIdInReceptionNotes(notes = '', shipmentId = '') {
  const cleanNotes = stripShipmentTagFromReceptionNotes(notes);
  const safeSh = String(shipmentId || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeSh) return cleanNotes || null;
  const tag = `[FT_SHIPMENT:${safeSh}]`;
  return cleanNotes ? `${cleanNotes}\n${tag}` : tag;
}

/**
 * Groups shipments of a PO by operational arrival (1 Op# = 1 Reception):
 * - Same operationNumber (e.g. Op47 split into -00 / -01 dispatches) -> stay together in 1 reception
 * - Different operationNumber (e.g. Op49 vs Op50) or different BL -> separate independent receptions!
 */
export function groupShipmentsByOperation(shipments = []) {
  const list = Array.isArray(shipments) ? shipments : [];
  const groupsMap = new Map();

  for (const sh of list) {
    if (!sh) continue;
    const shId = String(sh.shipmentId || 'emb-1');
    const opNorm = normalizeOpKey(sh.operationNumber);
    const blNorm = String(sh.blNumber || '').trim().toLowerCase();
    const key = opNorm ? `op:${opNorm}` : blNorm ? `bl:${blNorm}` : `sh:${shId}`;

    let grp = groupsMap.get(key);
    if (!grp) {
      grp = {
        groupKey: key,
        primaryShipmentId: shId,
        shipmentIds: [],
        shipments: [],
      };
      groupsMap.set(key, grp);
    }
    if (!grp.shipmentIds.includes(shId)) grp.shipmentIds.push(shId);
    grp.shipments.push(sh);
  }

  return Array.from(groupsMap.values()).map((grp) => {
    const ops = Array.from(
      new Set(grp.shipments.map((s) => String(s.operationNumber || '').trim()).filter(Boolean))
    );
    const containers = Array.from(
      new Set(
        grp.shipments
          .flatMap((s) => (s.containers || []).map((c) => String(c.containerNumber || '').trim()))
          .filter(Boolean)
      )
    );
    const bls = Array.from(
      new Set(grp.shipments.map((s) => String(s.blNumber || '').trim()).filter(Boolean))
    );
    const brokerRefs = Array.from(
      new Set(grp.shipments.map((s) => String(s.customsBrokerRef || '').trim()).filter(Boolean))
    );
    const pedimentos = Array.from(
      new Set(grp.shipments.map((s) => String(s.mve?.pedimentoNumber || '').trim()).filter(Boolean))
    );
    const invoices = Array.from(
      new Set(grp.shipments.map((s) => String(s.invoiceNumber || '').trim()).filter(Boolean))
    );
    const totalContainerPackages = grp.shipments.reduce(
      (sum, s) => sum + (s.containers || []).reduce((cs, c) => cs + (Number(c.packages) || 0), 0),
      0
    );
    const primarySh = grp.shipments[0] || {};
    return {
      ...grp,
      operationNumber: ops.join(' / ') || null,
      containerNumbers: containers,
      containerLabel: containers.join(' / ') || null,
      blNumber: bls.join(' / ') || null,
      customsBrokerRef: brokerRefs.join(' / ') || null,
      pedimentoNumber: pedimentos.join(' / ') || null,
      invoiceNumbers: invoices,
      totalContainerPackages,
      stage: primarySh.stage || null,
    };
  });
}

/**
 * Matches a container_receptions row to its specific Operation Group within a PO.
 */
export function matchReceptionToOperationGroup(reception = {}, groups = []) {
  const list = Array.isArray(groups) ? groups : [];
  if (list.length === 0) return null;

  const taggedShId = extractShipmentIdFromReceptionNotes(reception?.notes);
  if (taggedShId) {
    const byTag = list.find((g) => g.shipmentIds.includes(taggedShId));
    if (byTag) return byTag;
  }

  const recOp = normalizeOpKey(reception?.operation_number);
  if (recOp && !recOp.includes('/')) {
    const byOp = list.find((g) => normalizeOpKey(g.operationNumber) === recOp);
    if (byOp) return byOp;
  }

  const recBl = String(reception?.bl_number || '').trim().toLowerCase();
  if (recBl && !recBl.includes('/')) {
    const byBl = list.find((g) => String(g.blNumber || '').trim().toLowerCase() === recBl);
    if (byBl) return byBl;
  }

  if (list.length === 1) return list[0];
  return null;
}

/**
 * Builds the scoped draft header patch for a single Operation Group (never mixes sibling Ops!).
 */
export function buildDraftReceptionPatchForGroup(group = {}, existingNotes = '') {
  const patch = {
    notes: embedShipmentIdInReceptionNotes(existingNotes, group.primaryShipmentId),
  };
  if (group.operationNumber) patch.operation_number = group.operationNumber;
  if (group.containerLabel) patch.container_label = group.containerLabel;
  if (group.blNumber) patch.bl_number = group.blNumber;
  if (group.customsBrokerRef) patch.customs_broker_ref = group.customsBrokerRef;
  if (group.pedimentoNumber) patch.pedimento_number = group.pedimentoNumber;
  return patch;
}

/**
 * Classifies a PO's documentation completeness based purely on actual uploaded/captured
 * shipment documents & containers (NOT on legacy `po.status === 'received'`), so both the
 * Manufacturer Portal and the Importer View highlight completed POs in green, in-progress/partial
 * POs in amber, consolidated child POs in indigo, and pending POs in clean white.
 */
export function classifyPoDocumentationStatus({
  shipments = [],
  consolidatedHost = null,
  poItems = [],
  supplierSkuMappings = [],
  externalShippedByItemId = {},
} = {}) {
  const list = Array.isArray(shipments) && shipments.length > 0 ? shipments : [{}];
  const totalContainers = list.reduce(
    (sum, sh) => sum + (Array.isArray(sh?.containers) ? sh.containers.length : 0),
    0
  );
  const invoicesFilled = list.filter((sh) => Boolean(String(sh?.invoiceNumber || '').trim())).length;
  const shipmentsWithDocs = list.filter(
    (sh) =>
      Boolean(String(sh?.invoiceNumber || '').trim()) &&
      Array.isArray(sh?.containers) &&
      sh.containers.length > 0
  ).length;

  // Blank child PO consolidated into a host PO (its documents live under the host PO)
  if (consolidatedHost && invoicesFilled === 0 && totalContainers === 0) {
    return {
      status: 'consolidated',
      bucket: 'completed',
      totalContainers: 0,
      invoicesFilled: 0,
      shipmentsCount: list.length,
      shipmentsWithDocs: 0,
      totalRemaining: 0,
    };
  }

  let totalOrdered = 0;
  let totalShipped = 0;
  let totalRemaining = 0;
  let hasDeclaredQtySplit = false;
  let hasUnshippedSku = false;
  if (Array.isArray(poItems) && poItems.length > 0 && shipmentsWithDocs > 0) {
    const fulfillment = computePoFulfillmentSummary(
      poItems,
      list,
      supplierSkuMappings,
      externalShippedByItemId
    );
    totalOrdered = fulfillment.totalOrdered;
    totalShipped = fulfillment.totalShipped;
    hasDeclaredQtySplit = totalShipped > 0;
    totalRemaining = fulfillment.totalRemaining;
    hasUnshippedSku = (fulfillment.rows || []).some(
      (r) => r.ordered > 0 && r.shippedTotal <= 0
    );
  }

  // Container-fill tolerance (>= 95% shipped and every ordered SKU has > 0 shipped):
  // minor container cube variances (e.g. 4,629 / 4,642 = 99.7%) count as Complete instead of Partial.
  const withinContainerFillTolerance =
    totalOrdered > 0 && !hasUnshippedSku && totalShipped / totalOrdered >= 0.95;

  const allShipmentsDocumented = list.length > 0 && shipmentsWithDocs === list.length;
  const hasPendingUnits =
    hasDeclaredQtySplit && totalRemaining > 0 && !withinContainerFillTolerance;

  if (allShipmentsDocumented && !hasPendingUnits) {
    return {
      status: 'complete',
      bucket: 'completed',
      totalContainers,
      invoicesFilled,
      shipmentsCount: list.length,
      shipmentsWithDocs,
      totalRemaining,
    };
  }

  const anyProgress =
    invoicesFilled > 0 ||
    totalContainers > 0 ||
    list.some(
      (sh) =>
        Boolean(sh?.supplierAccepted) ||
        Boolean(String(sh?.blNumber || '').trim()) ||
        Boolean(String(sh?.operationNumber || '').trim())
    );

  if (anyProgress) {
    return {
      status: 'partial',
      bucket: 'pending',
      totalContainers,
      invoicesFilled,
      shipmentsCount: list.length,
      shipmentsWithDocs,
      totalRemaining,
    };
  }

  return {
    status: 'pending',
    bucket: 'pending',
    totalContainers: 0,
    invoicesFilled: 0,
    shipmentsCount: list.length,
    shipmentsWithDocs: 0,
    totalRemaining,
  };
}
