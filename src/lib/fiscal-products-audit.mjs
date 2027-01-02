import { formatSatPedimento } from './accounting-customs.mjs';

const SAT_KEY_RE = /^\d{8}$/;

/**
 * Expected SAT unit_key families for purely diagnostic comparison against documentary units.
 * Strictly read-only diagnostic check — NEVER auto-infers or overwrites product unit_key!
 */
const EXPECTED_SAT_UNIT_BY_DOC_UNIT = {
  PZA: new Set(['H87', 'EA', 'C62']),
  SET: new Set(['SET', 'KT', 'XPK']),
  M2: new Set(['MTK']),
  M: new Set(['MTR']),
  KG: new Set(['KGM']),
  CAJA: new Set(['XBX', 'BX']),
};

export const FISCAL_AUDIT_CONTRACT_PROPOSAL = {
  sources: [
    'billing_catalog(p_kind => products) paginado completo',
    'customs_read(p_rev, p_after, p_limit => 100) paginado completo',
  ],
  guarantees: [
    'Solo diagnóstico de lectura: jamás infiere claves SAT, IVA, unidades ni procedencia.',
    'Mantiene unidades documentales (PZA y SET) separadas y familias compartidas sin multiplicar saldo por variante.',
    'Si falla cualquier página del catálogo o de pedimentos, marca la auditoría como incompleta.',
  ],
};

function normSku(val) {
  return String(val || '').trim().toUpperCase();
}

function getMissingFiscalFields(product = {}) {
  const missing = [];
  const pk = String(product.product_key || '').trim();
  const uk = String(product.unit_key || '').trim().toUpperCase();
  const to = String(product.tax_object || '').trim();
  const iva = product.iva_rate !== null && product.iva_rate !== undefined && product.iva_rate !== '' ? String(product.iva_rate).trim() : '';
  const proc = String(product.procedencia || '').trim().toLowerCase();

  if (!SAT_KEY_RE.test(pk)) missing.push('Clave SAT (8 dígitos)');
  if (!uk) missing.push('Unidad SAT');
  if (!to) missing.push('Objeto de impuesto');
  if (to === '02' && !iva) missing.push('Tasa IVA');
  if (!proc) missing.push('Procedencia');
  return missing;
}

function addUnitQty(target, unit, qty) {
  const u = String(unit || 'SIN_UNIDAD').toUpperCase();
  const n = Number(qty || 0);
  if (!Number.isFinite(n)) return;
  target[u] = (target[u] || 0) + n;
}

/**
 * Cross-audits portal fiscal products against documentary customs pools.
 * Strictly read-only diagnostic: NEVER infers SAT keys, IVA, units, or procedencia.
 */
export function auditFiscalProductsAgainstCustoms({
  products = [],
  customsPools = [],
  productsIncomplete = false,
  customsIncomplete = false,
} = {}) {
  const productsBySku = new Map();
  for (const p of products || []) {
    const sku = normSku(p?.sku);
    if (!sku) continue;
    productsBySku.set(sku, {
      ...p,
      sku,
      missingFields: getMissingFiscalFields(p),
    });
  }

  // Index documentary pools by associated SKU (preserving per-unit available balances)
  const poolsBySku = new Map();
  const sharedFamilies = [];

  for (const pool of customsPools || []) {
    const skus = Array.isArray(pool?.skus) ? pool.skus.map(normSku).filter(Boolean) : [];
    const effectiveSkus = skus.length > 0 ? skus : [normSku(pool?.code)].filter(Boolean);
    const unit = String(pool?.unit || 'SIN_UNIDAD').toUpperCase();
    const available = Math.max(0, Number(pool?.available ?? pool?.qty ?? 0));
    const initial = Math.max(0, Number(pool?.qty ?? available));

    for (const sku of effectiveSkus) {
      if (!poolsBySku.has(sku)) {
        poolsBySku.set(sku, {
          sku,
          pools: [],
          units: new Set(),
          availableByUnit: {},
          initialByUnit: {},
        });
      }
      const entry = poolsBySku.get(sku);
      entry.pools.push(pool);
      entry.units.add(unit);
      addUnitQty(entry.availableByUnit, unit, available);
      addUnitQty(entry.initialByUnit, unit, initial);
    }

    if (skus.length > 1) {
      const variants = skus.map((sku) => {
        const prod = productsBySku.get(sku);
        if (!prod) {
          return { sku, status: 'missing_in_catalog', missingFields: ['SKU no encontrado en catálogo'] };
        }
        return {
          sku,
          name: prod.name || '',
          status: prod.missingFields.length === 0 ? 'ready' : 'incomplete',
          missingFields: prod.missingFields,
          unit_key: prod.unit_key || '',
          procedencia: prod.procedencia || '',
        };
      });

      sharedFamilies.push({
        id: pool.id ?? `${pool.number}-${pool.code}`,
        number: pool.number,
        pedimentoFormatted: formatSatPedimento(pool.number),
        code: pool.code || '',
        unit,
        // Shared balance stored ONCE for the entire family (NEVER multiplied by variant count!)
        sharedInitial: initial,
        sharedAvailable: available,
        variantCount: skus.length,
        variants,
        readyVariants: variants.filter((v) => v.status === 'ready').length,
        incompleteVariants: variants.filter((v) => v.status === 'incomplete').length,
        missingVariants: variants.filter((v) => v.status === 'missing_in_catalog').length,
      });
    }
  }

  const importedIncompleteSat = [];
  const unmatchedCustomsSkus = [];
  const unitDiscrepancies = [];
  const nationalNoPedimento = [];

  // 1) Inspect all SKUs referenced by documentary customs pools
  for (const [sku, docInfo] of poolsBySku.entries()) {
    const prod = productsBySku.get(sku);
    const hasPositiveAvailable = Object.values(docInfo.availableByUnit).some((v) => v > 0);
    const unitsList = Array.from(docInfo.units).sort();

    if (!prod) {
      unmatchedCustomsSkus.push({
        sku,
        poolsCount: docInfo.pools.length,
        units: unitsList,
        availableByUnit: docInfo.availableByUnit,
        initialByUnit: docInfo.initialByUnit,
        hasPositiveAvailable,
        samplePedimentos: docInfo.pools.slice(0, 3).map((p) => formatSatPedimento(p.number)),
      });
      continue;
    }

    if (prod.missingFields.length > 0) {
      importedIncompleteSat.push({
        id: prod.id,
        sku: prod.sku,
        name: prod.name || '',
        procedencia: prod.procedencia || '',
        product_key: prod.product_key || '',
        unit_key: prod.unit_key || '',
        missingFields: prod.missingFields,
        poolsCount: docInfo.pools.length,
        units: unitsList,
        availableByUnit: docInfo.availableByUnit,
        hasPositiveAvailable,
        reason: hasPositiveAvailable
          ? 'Con saldo documental disponible y ficha SAT incompleta'
          : 'Asociado a pedimento histórico con ficha SAT incompleta',
      });
    }

    // Check unit discrepancy between documentary unit and product SAT unit_key (diagnostic only!)
    const prodUnitKey = String(prod.unit_key || '').trim().toUpperCase();
    if (prodUnitKey) {
      for (const docUnit of unitsList) {
        const expectedSet = EXPECTED_SAT_UNIT_BY_DOC_UNIT[docUnit];
        if (expectedSet && !expectedSet.has(prodUnitKey)) {
          unitDiscrepancies.push({
            id: `${prod.id || sku}::${docUnit}`,
            sku: prod.sku,
            name: prod.name || '',
            documentaryUnit: docUnit,
            productUnitKey: prodUnitKey,
            expectedSatUnits: Array.from(expectedSet),
            availableQty: docInfo.availableByUnit[docUnit] || 0,
            message: `Pedimento en ${docUnit} vs ficha fiscal con unidad SAT ${prodUnitKey} (revisar equivalencia sin sobrescribir automáticamente).`,
          });
        }
      }
    }
  }

  // 2) Inspect catalog products for imported-without-customs-incomplete & national products
  const seenIncompleteSkus = new Set(importedIncompleteSat.map((x) => x.sku));
  for (const prod of productsBySku.values()) {
    const proc = String(prod.procedencia || '').trim().toLowerCase();
    const docInfo = poolsBySku.get(prod.sku);

    if ((proc === 'imported' || proc === 'mixed') && prod.missingFields.length > 0 && !seenIncompleteSkus.has(prod.sku)) {
      importedIncompleteSat.push({
        id: prod.id,
        sku: prod.sku,
        name: prod.name || '',
        procedencia: prod.procedencia || '',
        product_key: prod.product_key || '',
        unit_key: prod.unit_key || '',
        missingFields: prod.missingFields,
        poolsCount: 0,
        units: [],
        availableByUnit: {},
        hasPositiveAvailable: false,
        reason: 'Marcado importado/mixto con ficha SAT incompleta (sin saldo documental vinculado)',
      });
    }

    if (proc === 'national') {
      const hasActiveCustoms = Boolean(
        docInfo && Object.values(docInfo.availableByUnit).some((v) => v > 0)
      );
      nationalNoPedimento.push({
        id: prod.id,
        sku: prod.sku,
        name: prod.name || '',
        product_key: prod.product_key || '',
        unit_key: prod.unit_key || '',
        ready: prod.missingFields.length === 0,
        missingFields: prod.missingFields,
        needsPedimento: false,
        conflictWithCustoms: hasActiveCustoms,
        availableByUnit: docInfo?.availableByUnit || {},
        note: hasActiveCustoms
          ? 'Conflicto: marcado como nacional pero tiene saldo documental de importación activo (revisar procedencia).'
          : 'Nacional / servicio: no requiere pedimento documental.',
      });
    }
  }

  const incomplete = Boolean(productsIncomplete || customsIncomplete);

  return {
    incomplete,
    productsIncomplete: Boolean(productsIncomplete),
    customsIncomplete: Boolean(customsIncomplete),
    noAutoInference: true,
    counts: {
      totalProducts: productsBySku.size,
      totalCustomsPools: (customsPools || []).length,
      importedIncompleteSat: importedIncompleteSat.length,
      importedIncompleteWithStock: importedIncompleteSat.filter((x) => x.hasPositiveAvailable).length,
      unmatchedCustomsSkus: unmatchedCustomsSkus.length,
      sharedFamilies: sharedFamilies.length,
      unitDiscrepancies: unitDiscrepancies.length,
      nationalNoPedimento: nationalNoPedimento.length,
      nationalWithCustomsConflict: nationalNoPedimento.filter((x) => x.conflictWithCustoms).length,
    },
    importedIncompleteSat,
    unmatchedCustomsSkus,
    sharedFamilies,
    unitDiscrepancies,
    nationalNoPedimento,
    contractProposal: FISCAL_AUDIT_CONTRACT_PROPOSAL,
  };
}

/**
 * Strictly synthetic dataset for Block 12 bulk fiscal product audit tests and preview.
 */
export function createSyntheticFiscalProductsAuditData() {
  const products = [
    {
      id: 'p-1',
      sku: 'IMP-NOSAT',
      name: 'Artículo Importado Sin Clave',
      product_key: '',
      unit_key: 'H87',
      tax_object: '02',
      iva_rate: '0.16',
      procedencia: 'imported',
    },
    {
      id: 'p-2',
      sku: 'VAR-ROJO',
      name: 'Panel Decorativo Rojo',
      product_key: '30151800',
      unit_key: 'H87',
      tax_object: '02',
      iva_rate: '0.16',
      procedencia: 'imported',
    },
    {
      id: 'p-3',
      sku: 'VAR-AZUL',
      name: 'Panel Decorativo Azul',
      product_key: '',
      unit_key: '',
      tax_object: '',
      iva_rate: null,
      procedencia: '',
    },
    {
      id: 'p-4',
      sku: 'MOD-SET-1',
      name: 'Estructura Modular Set',
      product_key: '95131603',
      unit_key: 'H87', // Discrepancy vs documentary unit SET
      tax_object: '02',
      iva_rate: '0.16',
      procedencia: 'imported',
    },
    {
      id: 'p-5',
      sku: 'SRV-FLETE',
      name: 'Servicio de Envío Nacional',
      product_key: '78101800',
      unit_key: 'E48',
      tax_object: '02',
      iva_rate: '0.16',
      procedencia: 'national',
    },
  ];

  const customsPools = [
    {
      id: 101,
      number: '261600016000101',
      code: 'IMP-NOSAT',
      unit: 'PZA',
      qty: 300,
      available: 250,
      skus: ['IMP-NOSAT'],
    },
    {
      id: 102,
      number: '261600016000102',
      code: 'FAM-PANEL',
      unit: 'PZA',
      qty: 600,
      available: 420,
      skus: ['VAR-ROJO', 'VAR-AZUL', 'VAR-VERDE'], // VAR-VERDE missing from catalog!
    },
    {
      id: 103,
      number: '261600016000103',
      code: 'MOD-SET-1',
      unit: 'SET',
      qty: 4,
      available: 4,
      skus: ['MOD-SET-1'],
    },
    {
      id: 104,
      number: '261600016000104',
      code: 'SKU-HUERFANO',
      unit: 'PZA',
      qty: 80,
      available: 80,
      skus: ['SKU-HUERFANO'],
    },
  ];

  return { products, customsPools };
}
