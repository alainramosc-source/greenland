/**
 * Block 14 — Fiscal Clients & Distributor Directory helpers.
 *
 * Design guarantees:
 * - Supports multiple fiscal receptors linked to a single portal distributor (1:N)
 *   as well as independent fiscal clients (`profile_id === null`).
 * - Detects duplicate RFCs and incomplete SAT fields without mutating commercial profiles.
 * - Never auto-assigns a definitive fiscal receptor to an order.
 * - Extracts receptors from historical emitted CFDI 3.3 / 4.0 XML files for human review.
 */

const RFC_RE = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/i;
const ZIP_RE = /^\d{5}$/;
const REGIME_RE = /^\d{3}$/;
const GENERIC_RFCS = new Set(['XAXX010101000', 'XEXX010101000']);

export const CLIENTS_DIRECTORY_CONTRACT_PROPOSAL = {
  rpcs: [
    'billing_catalog(p_kind => clients) con soporte multi-receptor por profile_id (1:N) y contador de duplicados RFC.',
    'billing_catalog_save(p_kind => clients) permitiendo múltiples filas con el mismo profile_id y RFC distinto, bloqueando RFC duplicado cuando corresponda.',
    'billing_profile_hint(p_profile_id) solo lectura sin modificar profiles.',
  ],
  guarantees: [
    'Nunca modifica los perfiles comerciales originales (profiles).',
    'Nunca asigna automáticamente un receptor fiscal definitivo a pedidos ni remisiones.',
    'La importación desde XML históricos es vista previa de revisión; el usuario confirma cada alta o actualización.',
  ],
};

function normRfc(val) {
  return String(val || '').trim().toUpperCase();
}

function normText(val) {
  return String(val || '').trim();
}

/**
 * Returns missing or invalid SAT 4.0 fields for a fiscal client row.
 */
export function getFiscalClientMissingFields(client = {}) {
  const missing = [];
  const rfc = normRfc(client.tax_id || client.rfc);
  const legalName = normText(client.legal_name || client.name);
  const regime = normText(client.tax_system || client.tax_regime);
  const zip = normText(client.zip || client.zip_code);

  if (!RFC_RE.test(rfc)) missing.push('RFC válido');
  if (!legalName) missing.push('Razón social');
  if (!REGIME_RE.test(regime)) missing.push('Régimen fiscal (3 dígitos)');
  if (!ZIP_RE.test(zip)) missing.push('CP fiscal (5 dígitos)');
  return missing;
}

/**
 * Audits fiscal clients together with portal distributors:
 * - Groups 1:N receptors per distributor without mutating distributor profiles
 * - Separates independent clients (`profile_id == null`)
 * - Flags duplicate RFCs and incomplete SAT sheets
 */
export function auditFiscalClientsDirectory(clients = [], distributors = []) {
  const distById = new Map((distributors || []).map((d) => [String(d.id), d]));
  const rfcGroups = new Map();
  const byDistributorMap = new Map();

  for (const d of distributors || []) {
    byDistributorMap.set(String(d.id), {
      distributor_id: String(d.id),
      full_name: d.full_name || d.name || 'Distribuidor',
      email: d.email || '',
      receptors: [],
      incompleteCount: 0,
      hasMultipleReceptors: false,
      commercialProfileMutated: false,
    });
  }

  const enrichedClients = (clients || []).map((c) => {
    const rfc = normRfc(c.tax_id || c.rfc);
    const legalName = normText(c.legal_name || c.name);
    const regime = normText(c.tax_system || c.tax_regime);
    const zip = normText(c.zip || c.zip_code);
    const profileId = c.profile_id ? String(c.profile_id) : null;
    const missingFields = getFiscalClientMissingFields(c);
    const isGeneric = GENERIC_RFCS.has(rfc);

    if (rfc && !isGeneric) {
      if (!rfcGroups.has(rfc)) rfcGroups.set(rfc, []);
      rfcGroups.get(rfc).push(c.id || rfc);
    }

    const row = {
      ...c,
      tax_id: rfc,
      legal_name: legalName,
      tax_system: regime,
      zip,
      profile_id: profileId,
      distributor_name: profileId ? distById.get(profileId)?.full_name || 'Distribuidor vinculado' : null,
      isIndependent: !profileId,
      isGeneric,
      missingFields,
      isComplete: missingFields.length === 0,
      duplicateRfc: false,
    };

    if (profileId) {
      if (!byDistributorMap.has(profileId)) {
        byDistributorMap.set(profileId, {
          distributor_id: profileId,
          full_name: row.distributor_name,
          email: '',
          receptors: [],
          incompleteCount: 0,
          hasMultipleReceptors: false,
          commercialProfileMutated: false,
        });
      }
      const distEntry = byDistributorMap.get(profileId);
      distEntry.receptors.push(row);
      if (!row.isComplete) distEntry.incompleteCount += 1;
      distEntry.hasMultipleReceptors = distEntry.receptors.length > 1;
    }

    return row;
  });

  const duplicateRfcs = [];
  for (const [rfc, ids] of rfcGroups.entries()) {
    if (ids.length > 1) {
      duplicateRfcs.push({ rfc, count: ids.length, clientIds: ids });
    }
  }
  const dupSet = new Set(duplicateRfcs.map((d) => d.rfc));
  for (const row of enrichedClients) {
    if (dupSet.has(row.tax_id)) row.duplicateRfc = true;
  }

  const distributorsDirectory = Array.from(byDistributorMap.values()).sort(
    (a, b) => b.receptors.length - a.receptors.length || a.full_name.localeCompare(b.full_name)
  );
  const independentClients = enrichedClients.filter((c) => c.isIndependent);
  const incompleteClients = enrichedClients.filter((c) => !c.isComplete);

  return {
    commercialProfileMutated: false,
    autoAssignedDefaultReceptor: false,
    clients: enrichedClients,
    distributorsDirectory,
    independentClients,
    incompleteClients,
    duplicateRfcs,
    summary: {
      totalClients: enrichedClients.length,
      linkedClients: enrichedClients.length - independentClients.length,
      independentClients: independentClients.length,
      incompleteClients: incompleteClients.length,
      duplicateRfcGroups: duplicateRfcs.length,
      distributorsTotal: distributorsDirectory.length,
      distributorsWithMultipleReceptors: distributorsDirectory.filter((d) => d.hasMultipleReceptors).length,
      distributorsWithoutReceptor: distributorsDirectory.filter((d) => d.receptors.length === 0).length,
    },
    contractProposal: CLIENTS_DIRECTORY_CONTRACT_PROPOSAL,
  };
}

function readXmlAttr(tagStr, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = String(tagStr || '').match(re);
  if (!m) return '';
  return (m[1] ?? m[2] ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

/**
 * Extracts unique fiscal receptors from historical emitted CFDI 3.3 / 4.0 XML strings
 * for review against the current client catalog. Never writes automatically.
 */
export function extractReceptorsFromCfdiXml(xmlFiles = [], existingClients = []) {
  const existingByRfc = new Map();
  for (const c of existingClients || []) {
    const rfc = normRfc(c.tax_id || c.rfc);
    if (rfc && !existingByRfc.has(rfc)) existingByRfc.set(rfc, c);
  }

  const byRfc = new Map();
  const rejected = [];

  for (const entry of xmlFiles || []) {
    const fileName = typeof entry === 'string' ? 'cfdi.xml' : entry?.name || 'cfdi.xml';
    const xml = typeof entry === 'string' ? entry : String(entry?.content || '');

    const receptorMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?Receptor\b[^>]*>/i);
    if (!receptorMatch) {
      rejected.push({ fileName, reason: 'No contiene nodo Receptor CFDI.' });
      continue;
    }
    const tag = receptorMatch[0];
    const rfc = normRfc(readXmlAttr(tag, 'Rfc'));
    if (!RFC_RE.test(rfc)) {
      rejected.push({ fileName, reason: `RFC de receptor inválido o ausente (${rfc || 'vacío'}).` });
      continue;
    }

    const legalName = normText(readXmlAttr(tag, 'Nombre')).toUpperCase();
    const zip = normText(readXmlAttr(tag, 'DomicilioFiscalReceptor'));
    const regime = normText(readXmlAttr(tag, 'RegimenFiscalReceptor'));
    const uso = normText(readXmlAttr(tag, 'UsoCFDI')).toUpperCase();

    const compMatch = xml.match(/<(?:[a-zA-Z0-9_-]+:)?Comprobante\b[^>]*>/i);
    const fecha = compMatch ? readXmlAttr(compMatch[0], 'Fecha') : '';
    const version = compMatch ? readXmlAttr(compMatch[0], 'Version') : '';

    if (!byRfc.has(rfc)) {
      byRfc.set(rfc, {
        tax_id: rfc,
        legal_name: legalName,
        zip,
        tax_system: regime,
        default_use: uso || 'G01',
        xmlCount: 0,
        latestDate: fecha,
        versions: new Set(),
        conflicts: [],
        isGeneric: GENERIC_RFCS.has(rfc),
      });
    }

    const bucket = byRfc.get(rfc);
    bucket.xmlCount += 1;
    if (version) bucket.versions.add(version);
    if (fecha && (!bucket.latestDate || fecha > bucket.latestDate)) {
      bucket.latestDate = fecha;
    }
    // Prefer populated values from CFDI 4.0 while flagging conflicts between historical XMLs
    if (legalName && bucket.legal_name && legalName !== bucket.legal_name) {
      if (!bucket.conflicts.includes('Razón social distinta entre XML')) {
        bucket.conflicts.push('Razón social distinta entre XML');
      }
    } else if (legalName && !bucket.legal_name) {
      bucket.legal_name = legalName;
    }
    if (zip && bucket.zip && zip !== bucket.zip) {
      if (!bucket.conflicts.includes('CP fiscal distinto entre XML')) {
        bucket.conflicts.push('CP fiscal distinto entre XML');
      }
    } else if (zip && !bucket.zip) {
      bucket.zip = zip;
    }
    if (regime && bucket.tax_system && regime !== bucket.tax_system) {
      if (!bucket.conflicts.includes('Régimen fiscal distinto entre XML')) {
        bucket.conflicts.push('Régimen fiscal distinto entre XML');
      }
    } else if (regime && !bucket.tax_system) {
      bucket.tax_system = regime;
    }
  }

  const proposals = Array.from(byRfc.values()).map((item) => {
    const existing = existingByRfc.get(item.tax_id) || null;
    const missingFields = getFiscalClientMissingFields(item);
    const diffs = [];
    if (existing) {
      const exName = normText(existing.legal_name).toUpperCase();
      const exZip = normText(existing.zip || existing.zip_code);
      const exReg = normText(existing.tax_system || existing.tax_regime);
      if (item.legal_name && exName && item.legal_name !== exName) diffs.push(`Razón social: "${exName}" → "${item.legal_name}"`);
      if (item.zip && exZip && item.zip !== exZip) diffs.push(`CP: ${exZip} → ${item.zip}`);
      if (item.tax_system && exReg && item.tax_system !== exReg) diffs.push(`Régimen: ${exReg} → ${item.tax_system}`);
    }

    const status = item.isGeneric
      ? 'generic'
      : !existing
      ? 'new'
      : diffs.length > 0
      ? 'differs'
      : 'matched';

    return {
      ...item,
      versions: Array.from(item.versions).sort(),
      existingId: existing?.id || null,
      missingFields,
      diffs,
      status,
    };
  });

  return {
    proposals,
    rejected,
    summary: {
      filesProcessed: (xmlFiles || []).length,
      uniqueReceptors: proposals.length,
      newCount: proposals.filter((p) => p.status === 'new').length,
      differsCount: proposals.filter((p) => p.status === 'differs').length,
      matchedCount: proposals.filter((p) => p.status === 'matched').length,
      rejectedCount: rejected.length,
    },
  };
}
