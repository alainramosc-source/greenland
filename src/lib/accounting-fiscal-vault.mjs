export const FISCAL_PAGE_SIZE = 50;

export const FISCAL_VAULT_LIMITS = {
  maxFilesPerBatch: 500,
  maxSingleFileBytes: 4 * 1024 * 1024,
  maxBatchBytes: 4 * 1024 * 1024,
  maxUncompressedBytes: 12 * 1024 * 1024,
  allowedExtensions: ['.xml', '.zip'],
};

export const CFDI_TYPE_META = {
  I: { code: 'I', label: 'Ingreso', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  E: { code: 'E', label: 'Egreso', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  P: { code: 'P', label: 'Pago (REP)', badge: 'bg-sky-100 text-sky-800 border-sky-200' },
  N: { code: 'N', label: 'Nómina', badge: 'bg-purple-100 text-purple-800 border-purple-200' },
  T: { code: 'T', label: 'Traslado', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export const CFDI_DIRECTION_META = {
  issued: { code: 'issued', label: 'Emitido', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  received: { code: 'received', label: 'Recibido', badge: 'bg-teal-50 text-teal-800 border-teal-200' },
};

export const SAT_STATUS_META = {
  unverified: { code: 'unverified', label: 'Sin verificar', badge: 'bg-slate-100 text-slate-600 border-slate-200' },
  active: { code: 'active', label: 'Vigente', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  cancelled: { code: 'cancelled', label: 'Cancelado', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

export const IMPORT_RESULT_META = {
  stored: { label: 'Guardado', badge: 'bg-emerald-100 text-emerald-800' },
  duplicate: { label: 'Duplicado (mismo SHA-256)', badge: 'bg-slate-100 text-slate-700' },
  conflict: { label: 'Conflicto (UUID con bytes distintos)', badge: 'bg-amber-100 text-amber-900' },
  rejected: { label: 'Rechazado', badge: 'bg-rose-100 text-rose-800' },
};

export function createEmptyFiscalFilters() {
  return {
    from: '',
    to: '',
    direction: '',
    type: '',
    rfc: '',
    uuid: '',
    currency: '',
    sat_status: '',
  };
}

export function buildFiscalFiltersPayload(filters = {}) {
  const out = {};
  const trim = (v) => (typeof v === 'string' ? v.trim() : '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(trim(filters.from))) out.from = trim(filters.from);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trim(filters.to))) out.to = trim(filters.to);
  if (filters.direction === 'issued' || filters.direction === 'received') out.direction = filters.direction;
  if (CFDI_TYPE_META[filters.type]) out.type = filters.type;
  if (trim(filters.rfc)) out.rfc = trim(filters.rfc).toUpperCase();
  if (trim(filters.uuid)) out.uuid = trim(filters.uuid).toUpperCase();
  if (trim(filters.currency)) out.currency = trim(filters.currency).toUpperCase();
  if (SAT_STATUS_META[filters.sat_status]) out.sat_status = filters.sat_status;
  return out;
}

export function generateFiscalRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Validates selected XML / ZIP files BEFORE uploading.
 * Per CONTABILIDAD_2027_BOVEDA_XML.md: never silently omit excess files;
 * report every violation explicitly before upload.
 */
export function validateVaultUploadFiles(fileList = [], limits = FISCAL_VAULT_LIMITS) {
  const files = Array.from(fileList || []);
  const errors = [];
  const validFiles = [];
  let totalBytes = 0;

  if (files.length === 0) {
    return { valid: false, files: [], totalBytes: 0, errors: ['Selecciona al menos un archivo XML o ZIP.'] };
  }

  if (files.length > limits.maxFilesPerBatch) {
    errors.push(
      `Se seleccionaron ${files.length} archivos y el límite por lote es de ${limits.maxFilesPerBatch}. Divide la carga en varios lotes; ningún archivo se omitirá silenciosamente.`
    );
  }

  for (const file of files) {
    const name = String(file?.name || '');
    const lower = name.toLowerCase();
    const size = Number(file?.size || 0);
    const hasAllowedExt = limits.allowedExtensions.some((ext) => lower.endsWith(ext));

    if (!hasAllowedExt) {
      errors.push(`"${name || 'Archivo sin nombre'}": formato no permitido (solo .xml o .zip).`);
      continue;
    }
    if (size <= 0) {
      errors.push(`"${name}": el archivo está vacío (0 bytes).`);
      continue;
    }
    if (size > limits.maxSingleFileBytes) {
      errors.push(
        `"${name}": excede el límite individual de ${formatBytes(limits.maxSingleFileBytes)} (${formatBytes(size)}).`
      );
      continue;
    }

    totalBytes += size;
    validFiles.push(file);
  }

  if (totalBytes > limits.maxBatchBytes) {
    errors.push(
      `El tamaño total del lote (${formatBytes(totalBytes)}) excede el límite de ${formatBytes(limits.maxBatchBytes)}. Divide los archivos en lotes más pequeños.`
    );
  }

  return {
    valid: errors.length === 0 && validFiles.length === files.length,
    files: errors.length === 0 ? validFiles : [],
    totalBytes,
    errors,
  };
}

/**
 * Organizes server-computed fiscal_summary rows strictly separated by currency,
 * direction (issued vs received), and CFDI type (I, E, P, N, T).
 * Never mixes currencies or adds Payment (P) amounts into Income (I).
 */
export function organizeFiscalSummary(summary) {
  if (!summary || typeof summary !== 'object') {
    return { totalCount: 0, currencies: [], unverifiedCount: 0 };
  }

  const rows = Array.isArray(summary.by_group)
    ? summary.by_group
    : Array.isArray(summary.groups)
    ? summary.groups
    : [];

  const byCurrency = new Map();
  let computedCount = 0;

  for (const row of rows) {
    const currency = String(row.currency || 'XXX').toUpperCase();
    const direction = row.direction === 'issued' ? 'issued' : 'received';
    const type = String(row.type || '').toUpperCase();
    const count = Number(row.count || 0);
    computedCount += count;

    if (!byCurrency.has(currency)) {
      byCurrency.set(currency, {
        currency,
        totalCount: 0,
        issued: [],
        received: [],
      });
    }
    const bucket = byCurrency.get(currency);
    bucket.totalCount += count;
    bucket[direction].push({
      type,
      count,
      subtotal: Number(row.subtotal || 0),
      tax_transferred: Number(row.tax_transferred || 0),
      tax_withheld: Number(row.tax_withheld || 0),
      total: Number(row.total || 0),
    });
  }

  const typeOrder = ['I', 'E', 'P', 'N', 'T'];
  const currencies = Array.from(byCurrency.values())
    .sort((a, b) => a.currency.localeCompare(b.currency))
    .map((c) => ({
      ...c,
      issued: c.issued.sort((a, b) => typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type)),
      received: c.received.sort((a, b) => typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type)),
    }));

  return {
    totalCount: Number(summary.total_count ?? computedCount),
    unverifiedCount: Number(summary.unverified_count ?? 0),
    currencies,
  };
}

export function isFiscalRpcMissingError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('could not find the function') &&
    (msg.includes('fiscal_documents') ||
      msg.includes('fiscal_summary') ||
      msg.includes('fiscal_document'))
  );
}

/**
 * Strictly synthetic preview data (generic SAT test RFCs only — zero real company data)
 * for visual review and accountant UX validation while 071000 backend is built in parallel.
 */
export function createSyntheticFiscalPreviewData() {
  const documents = [
    {
      uuid: '11111111-2222-4333-8444-555555555501',
      issued_at: '2026-10-28T16:40:00-06:00',
      stamped_at: '2026-10-28T16:40:04-06:00',
      direction: 'issued',
      type: 'I',
      series: 'A',
      folio: '1042',
      issuer_rfc: 'EKU9003173C9',
      issuer_name: 'EMPRESA DEMO SA DE CV',
      receiver_rfc: 'XEXX010101000',
      receiver_name: 'DISTRIBUIDOR DEMO NORTE',
      payment_method: 'PPD',
      payment_form: '99',
      currency: 'MXN',
      exchange_rate: 1,
      subtotal: 120000,
      tax_transferred: 19200,
      tax_withheld: 0,
      total: 139200,
      sat_status: 'unverified',
      sha256: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3000000000000000000000001',
    },
    {
      uuid: '11111111-2222-4333-8444-555555555502',
      issued_at: '2026-10-29T10:15:00-06:00',
      stamped_at: '2026-10-29T10:15:02-06:00',
      direction: 'issued',
      type: 'P',
      series: 'REP',
      folio: '310',
      issuer_rfc: 'EKU9003173C9',
      issuer_name: 'EMPRESA DEMO SA DE CV',
      receiver_rfc: 'XEXX010101000',
      receiver_name: 'DISTRIBUIDOR DEMO NORTE',
      payment_method: null,
      payment_form: '03',
      currency: 'MXN',
      exchange_rate: 1,
      subtotal: 0,
      tax_transferred: 0,
      tax_withheld: 0,
      total: 69600,
      sat_status: 'unverified',
      sha256: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3000000000000000000000002',
    },
    {
      uuid: '11111111-2222-4333-8444-555555555503',
      issued_at: '2026-10-25T11:20:00-06:00',
      stamped_at: '2026-10-25T11:20:06-06:00',
      direction: 'received',
      type: 'I',
      series: 'F',
      folio: '8821',
      issuer_rfc: 'AAA010101AAA',
      issuer_name: 'TRANSPORTES LOGISTICOS DEMO',
      receiver_rfc: 'EKU9003173C9',
      receiver_name: 'EMPRESA DEMO SA DE CV',
      payment_method: 'PUE',
      payment_form: '03',
      currency: 'MXN',
      exchange_rate: 1,
      subtotal: 50000,
      tax_transferred: 8000,
      tax_withheld: 2000,
      total: 56000,
      sat_status: 'unverified',
      sha256: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3000000000000000000000003',
    },
    {
      uuid: '11111111-2222-4333-8444-555555555504',
      issued_at: '2026-10-22T09:00:00-06:00',
      stamped_at: '2026-10-22T09:00:05-06:00',
      direction: 'received',
      type: 'I',
      series: 'USD',
      folio: '904',
      issuer_rfc: 'BBB020202BBB',
      issuer_name: 'NAVIERA DEMO INTERNACIONAL',
      receiver_rfc: 'EKU9003173C9',
      receiver_name: 'EMPRESA DEMO SA DE CV',
      payment_method: 'PPD',
      payment_form: '99',
      currency: 'USD',
      exchange_rate: 19.85,
      subtotal: 4200,
      tax_transferred: 0,
      tax_withheld: 0,
      total: 4200,
      sat_status: 'unverified',
      sha256: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3000000000000000000000004',
    },
    {
      uuid: '11111111-2222-4333-8444-555555555505',
      issued_at: '2026-10-15T18:00:00-06:00',
      stamped_at: '2026-10-15T18:00:03-06:00',
      direction: 'issued',
      type: 'N',
      series: 'NOM',
      folio: '2026-20',
      issuer_rfc: 'EKU9003173C9',
      issuer_name: 'EMPRESA DEMO SA DE CV',
      receiver_rfc: 'XAXX010101000',
      receiver_name: 'COLABORADOR DEMO (NÓMINA RESTRINGIDA)',
      payment_method: 'PUE',
      payment_form: '99',
      currency: 'MXN',
      exchange_rate: 1,
      subtotal: 18500,
      tax_transferred: 0,
      tax_withheld: 2150,
      total: 16350,
      sat_status: 'unverified',
      sha256: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3000000000000000000000005',
    },
  ];

  const detailsByUuid = {
    '11111111-2222-4333-8444-555555555501': {
      header: documents[0],
      concepts: [
        {
          product_key: '56101500',
          unit_key: 'H87',
          sku: 'DEMO-01',
          description: 'Mesa plegable comercial (ejemplo sintético)',
          qty: 100,
          unit_price: 1200,
          amount: 120000,
          pedimentos: ['26 16 3904 6000001'],
        },
      ],
      taxes: [{ kind: 'transferred', tax: 'IVA', rate: 0.16, base: 120000, amount: 19200 }],
      related: [],
      complements: {},
      sources: [{ batch_id: 'demo-batch-1', filename: 'emitida_1042.xml', imported_at: '2026-10-31T12:00:00Z' }],
    },
    '11111111-2222-4333-8444-555555555502': {
      header: documents[1],
      concepts: [{ product_key: '84111506', unit_key: 'ACT', description: 'Pago', qty: 1, unit_price: 0, amount: 0 }],
      taxes: [],
      related: [],
      complements: {
        payments: [
          {
            payment_date: '2026-10-29T09:30:00-06:00',
            payment_form: '03',
            currency: 'MXN',
            amount: 69600,
            documents: [
              {
                related_uuid: '11111111-2222-4333-8444-555555555501',
                installment: 1,
                prev_balance: 139200,
                paid_amount: 69600,
                remaining_balance: 69600,
                currency: 'MXN',
                taxes: [{ kind: 'transferred', tax: 'IVA', rate: 0.16, base: 60000, amount: 9600 }],
              },
            ],
          },
        ],
      },
      sources: [{ batch_id: 'demo-batch-1', filename: 'rep_310.xml', imported_at: '2026-10-31T12:00:00Z' }],
    },
    '11111111-2222-4333-8444-555555555503': {
      header: documents[2],
      concepts: [
        {
          product_key: '78101802',
          unit_key: 'E48',
          description: 'Servicio de flete terrestre de contenedor (ejemplo sintético)',
          qty: 1,
          unit_price: 50000,
          amount: 50000,
        },
      ],
      taxes: [
        { kind: 'transferred', tax: 'IVA', rate: 0.16, base: 50000, amount: 8000 },
        { kind: 'withheld', tax: 'IVA', rate: 0.04, base: 50000, amount: 2000 },
      ],
      related: [],
      complements: {},
      sources: [{ batch_id: 'demo-batch-1', filename: 'recibida_8821.xml', imported_at: '2026-10-31T12:00:00Z' }],
    },
    '11111111-2222-4333-8444-555555555504': {
      header: documents[3],
      concepts: [
        {
          product_key: '78101700',
          unit_key: 'E48',
          description: 'Flete marítimo internacional USD (ejemplo sintético)',
          qty: 1,
          unit_price: 4200,
          amount: 4200,
        },
      ],
      taxes: [],
      related: [],
      complements: {},
      sources: [{ batch_id: 'demo-batch-1', filename: 'naviera_904.xml', imported_at: '2026-10-31T12:00:00Z' }],
    },
    '11111111-2222-4333-8444-555555555505': {
      header: documents[4],
      concepts: [
        {
          product_key: '84111505',
          unit_key: 'ACT',
          description: 'Pago de nómina quincenal (ejemplo sintético)',
          qty: 1,
          unit_price: 18500,
          amount: 18500,
        },
      ],
      taxes: [{ kind: 'withheld', tax: 'ISR', rate: null, base: 18500, amount: 2150 }],
      related: [],
      complements: {
        payroll: {
          period_start: '2026-10-01',
          period_end: '2026-10-15',
          total_perceptions: 18500,
          total_deductions: 2150,
        },
      },
      sources: [{ batch_id: 'demo-batch-1', filename: 'nomina_q20.xml', imported_at: '2026-10-31T12:00:00Z' }],
    },
  };

  const summary = {
    total_count: documents.length,
    unverified_count: documents.length,
    by_group: [
      { currency: 'MXN', direction: 'issued', type: 'I', count: 1, subtotal: 120000, tax_transferred: 19200, tax_withheld: 0, total: 139200 },
      { currency: 'MXN', direction: 'issued', type: 'P', count: 1, subtotal: 0, tax_transferred: 0, tax_withheld: 0, total: 69600 },
      { currency: 'MXN', direction: 'issued', type: 'N', count: 1, subtotal: 18500, tax_transferred: 0, tax_withheld: 2150, total: 16350 },
      { currency: 'MXN', direction: 'received', type: 'I', count: 1, subtotal: 50000, tax_transferred: 8000, tax_withheld: 2000, total: 56000 },
      { currency: 'USD', direction: 'received', type: 'I', count: 1, subtotal: 4200, tax_transferred: 0, tax_withheld: 0, total: 4200 },
    ],
  };

  return { synthetic: true, documents, detailsByUuid, summary };
}
