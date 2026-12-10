// MVE Phase 2 — Official VUCEM Formato E2 XML / SOAP Envelope, Cadena Original (e.firma),
// Pre-Transmission Schema Validation, and 5-Year Digital Archive Compliance (Art. 59 III LA · Art. 30 CFF · RGCE 1.5.1)

import {
  MVE_COMPENSATION_SUBTYPES,
  computeMveSummary,
  evaluateMveArt81Readiness,
} from './mve.mjs';

export const VUCEM_SOAP_ENDPOINT_PROD =
  'https://www.ventanillaunica.gob.mx/ventanilla/IngresoManifestacionService';

export const VUCEM_VALUATION_CATALOG = {
  '1': { vucemCode: 'VALADU.VTM', satMethod: '1', label: 'Valor de transacción de las mercancías importadas' },
  '2': { vucemCode: 'VALADU.VMI', satMethod: '2', label: 'Valor de transacción de mercancías idénticas' },
  '3': { vucemCode: 'VALADU.VMS', satMethod: '3', label: 'Valor de transacción de mercancías similares' },
  '4': { vucemCode: 'VALADU.VPU', satMethod: '4', label: 'Valor de precio unitario de venta' },
  '5': { vucemCode: 'VALADU.VR', satMethod: '5', label: 'Valor reconstruido de las mercancías' },
  '6': { vucemCode: 'VALADU.UR', satMethod: '6', label: 'Último recurso' },
};

export const VUCEM_PAYMENT_FORM_CATALOG = {
  TE: 'FORPAG.TE',
  EF: 'FORPAG.EF',
  CH: 'FORPAG.CH',
  LC: 'FORPAG.LC',
  CO: 'FORPAG.CO',
  OT: 'FORPAG.OT',
};

export const VUCEM_INCREMENTABLE_CATALOG = {
  FLETE: 'INCRE.GS',
  SEGURO: 'INCRE.SG',
  CARGOS_NAVIERA: 'INCRE.GC',
  COMISIONES: 'INCRE.CG',
  EMBALAJES: 'INCRE.EE',
  REGALIAS: 'INCRE.RD',
  OTROS: 'INCRE.OT',
};

export const VUCEM_DECREMENTABLE_CATALOG = {
  FLETE_POST: 'DECRE.GT',
  CONSTRUCCION: 'DECRE.CI',
  CONTRIBUCIONES: 'DECRE.CC',
  OTROS: 'DECRE.OT',
};

export const VUCEM_INCOTERM_CATALOG = {
  FOB: 'TIPINC.FOB',
  CIF: 'TIPINC.CIF',
  CFR: 'TIPINC.CFR',
  EXW: 'TIPINC.EXW',
  FCA: 'TIPINC.FCA',
  DDP: 'TIPINC.DDP',
  DAP: 'TIPINC.DAP',
  CPT: 'TIPINC.CPT',
  CIP: 'TIPINC.CIP',
  FAS: 'TIPINC.FAS',
};

export const VUCEM_FIGURE_CATALOG = {
  AA: 'TIPFIG.AA',
  AGENCIA: 'TIPFIG.AGA',
  REP_LEGAL: 'TIPFIG.RLE',
};

const RFC_REGEX = /^[A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtAmountXml(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function fmtRateXml(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n.toFixed(4) : '0.0000';
}

function normalizeDateIso(value) {
  const s = String(value || '').trim().slice(0, 10);
  return ISO_DATE_REGEX.test(s) ? s : '';
}

function getIndirectCompensations(mve = {}) {
  return (mve.compensations || []).filter((row) => {
    const meta = MVE_COMPENSATION_SUBTYPES.find((s) => s.code === row.subtype);
    return meta ? meta.isIndirectPayment : true;
  });
}

/**
 * Strictly validates an MVE payload against VUCEM IngresoManifestacionService rules
 * BEFORE generating the SOAP XML / cadenaOriginal for e.firma signing.
 */
export function validateMveForVucemXml({
  ambiente = {},
  mveSummary = null,
  importerProfile = {},
  broker = null,
} = {}) {
  const s =
    mveSummary ||
    computeMveSummary({ ambiente, mve: ambiente.mve, importerProfile, broker });
  const m = s.mve || {};
  const errors = [];
  const warnings = [];

  const rfc = String(s.importerRfc || importerProfile?.rfc || '').trim().toUpperCase();
  if (!rfc) {
    errors.push('Falta el RFC del importador en el Perfil de Importador.');
  } else if (!RFC_REGEX.test(rfc)) {
    errors.push(`RFC del importador con formato inválido: "${rfc}".`);
  }

  const cove = String(m.coveNumber || '').trim().toUpperCase();
  if (!cove) {
    errors.push('Falta el número de Acuse de Valor (COVE) en la sección 1 de la MVE.');
  } else if (!/^COVE[A-Z0-9]{6,}$/.test(cove)) {
    warnings.push(`El formato del COVE ("${cove}") no sigue el prefijo estándar COVE + alfanumérico.`);
  }

  if (!(s.baseExchangeRate > 0)) {
    errors.push('Falta capturar el Tipo de Cambio del pedimento (MXN/USD) > 0.');
  }

  if (!(s.consultRfcs && s.consultRfcs.length > 0)) {
    errors.push('Agrega al menos un RFC de consulta (Agente o Agencia Aduanal) para que pueda vincular la MVE al pedimento.');
  } else {
    for (const c of s.consultRfcs) {
      const crfc = String(c.rfc || '').trim().toUpperCase();
      if (!RFC_REGEX.test(crfc)) {
        errors.push(`RFC de consulta inválido: "${crfc || 'vacío'}".`);
      }
    }
  }

  if (!s.hasItemizedPayments) {
    errors.push('Registra al menos un tramo en Precio Pagado o Precio por Pagar antes de generar el XML VUCEM.');
  } else if (!s.paymentsMatchInvoice && s.invoiceValueUsd > 0) {
    errors.push(
      `La suma de Precio Pagado + Por Pagar (USD $${s.declaredPaymentsUsd.toFixed(2)}) no cuadra con el valor factura (USD $${s.invoiceValueUsd.toFixed(2)}).`
    );
  }

  for (const [idx, p] of (m.paidEntries || []).entries()) {
    if (!normalizeDateIso(p.date)) {
      errors.push(`Precio Pagado #${idx + 1}: falta fecha de pago en formato AAAA-MM-DD.`);
    }
    if (!(Number(p.amount) > 0)) {
      errors.push(`Precio Pagado #${idx + 1}: el importe debe ser mayor a 0.`);
    }
  }

  for (const [idx, p] of (m.payableEntries || []).entries()) {
    if (!(Number(p.amount) > 0)) {
      errors.push(`Precio por Pagar #${idx + 1}: el importe debe ser mayor a 0.`);
    }
    if (!normalizeDateIso(p.expectedDate) && !String(p.paymentMoment || '').trim()) {
      errors.push(`Precio por Pagar #${idx + 1}: indica fecha estimada o situación/momento de pago.`);
    }
  }

  for (const [idx, c] of getIndirectCompensations(m).entries()) {
    if (!normalizeDateIso(c.date)) {
      errors.push(`Compenso Pago #${idx + 1}: falta fecha de compensación/pago indirecto.`);
    }
    if (!String(c.reason || '').trim()) {
      warnings.push(`Compenso Pago #${idx + 1}: recomienda detallar el motivo legal para auditoría.`);
    }
  }

  if (!m.noIndirectPaymentsConfirmed && (m.compensations || []).length === 0) {
    warnings.push('Confirma la casilla "Sin pagos indirectos" (Circular BSL048/2025) para blindar auditoría Art. 81 VIII.');
  }

  if (!(m.eDocuments || []).some((d) => String(d.folio || '').trim())) {
    warnings.push('No hay folios e-Document VUCEM vinculados todavía (anexos Art. 81 RLA).');
  }

  return {
    isValidForXml: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Builds the deterministic VUCEM pipe-delimited original string (||...||)
 * used as input to RSA-SHA256 e.firma signing in IngresoManifestacionService.
 */
export function buildVucemCadenaOriginal({
  ambiente = {},
  mveSummary = null,
  importerProfile = {},
  broker = null,
} = {}) {
  const s =
    mveSummary ||
    computeMveSummary({ ambiente, mve: ambiente.mve, importerProfile, broker });
  const m = s.mve || {};
  const tokens = [];

  const pushToken = (val) => {
    const clean = String(val ?? '').trim();
    if (clean !== '') tokens.push(clean);
  };

  // 1. Importer RFC
  pushToken(String(s.importerRfc || importerProfile?.rfc || '').toUpperCase());

  // 2. Personas de Consulta (RFC + Tipo Figura)
  for (const c of s.consultRfcs || []) {
    pushToken(String(c.rfc || '').toUpperCase());
    pushToken(VUCEM_FIGURE_CATALOG[c.figureType] || VUCEM_FIGURE_CATALOG.AA);
  }

  // 3. e-Documents (Anexos Art. 81 RLA)
  for (const ed of m.eDocuments || []) {
    const folio = String(ed.folio || '').trim().toUpperCase();
    if (folio) pushToken(folio);
  }

  // 4. Información COVE + Incoterm + Vinculación + Método Valoración
  const incotermCode = String(ambiente.incoterm || 'FOB').trim().toUpperCase();
  const methodMeta = VUCEM_VALUATION_CATALOG[m.valuationMethod] || VUCEM_VALUATION_CATALOG['1'];
  const existeVinculacion = String(ambiente.vinculacion || 'NO').trim().toUpperCase() === 'SI' ? '1' : '0';

  pushToken(String(m.coveNumber || '').trim().toUpperCase());
  pushToken(VUCEM_INCOTERM_CATALOG[incotermCode] || `TIPINC.${incotermCode}`);
  pushToken(existeVinculacion);
  pushToken(methodMeta.vucemCode);

  // 5. Precio Pagado
  for (const p of m.paidEntries || []) {
    pushToken(normalizeDateIso(p.date));
    pushToken(fmtAmountXml(p.amount));
    pushToken(VUCEM_PAYMENT_FORM_CATALOG[p.paymentForm] || 'FORPAG.TE');
    pushToken(String(p.currency || 'USD').toUpperCase());
    pushToken(fmtRateXml(Number(p.exchangeRate) > 0 ? p.exchangeRate : s.baseExchangeRate));
  }

  // 6. Precio por Pagar
  for (const p of m.payableEntries || []) {
    if (normalizeDateIso(p.expectedDate)) pushToken(normalizeDateIso(p.expectedDate));
    pushToken(fmtAmountXml(p.amount));
    if (p.paymentMoment) pushToken(p.paymentMoment);
    pushToken(VUCEM_PAYMENT_FORM_CATALOG[p.paymentForm] || 'FORPAG.TE');
    pushToken(String(p.currency || 'USD').toUpperCase());
    pushToken(fmtRateXml(Number(p.exchangeRate) > 0 ? p.exchangeRate : s.baseExchangeRate));
  }

  // 7. Compenso Pago (ONLY legal Indirect Payments — Circular BSL048/2025)
  for (const c of getIndirectCompensations(m)) {
    pushToken(normalizeDateIso(c.date));
    pushToken(c.reason || 'Pago indirecto Art. 64 LA');
    pushToken(VUCEM_PAYMENT_FORM_CATALOG[c.paymentForm] || 'FORPAG.CO');
    pushToken(fmtAmountXml(c.amount));
    pushToken(String(c.currency || 'USD').toUpperCase());
    pushToken(fmtRateXml(Number(c.exchangeRate) > 0 ? c.exchangeRate : s.baseExchangeRate));
  }

  // 8. Incrementables Art. 65 LA
  for (const inc of s.incrementables || []) {
    pushToken(VUCEM_INCREMENTABLE_CATALOG[inc.code] || 'INCRE.OT');
    pushToken(normalizeDateIso(inc.erogationDate) || normalizeDateIso(ambiente.invoiceDate));
    pushToken(fmtAmountXml(inc.amount));
    pushToken(String(inc.currency || 'USD').toUpperCase());
    pushToken(fmtRateXml(inc.exchangeRate || s.baseExchangeRate));
    pushToken(inc.paidByImporter ? '1' : '0');
  }

  // 9. Decrementables Art. 66 LA
  for (const dec of m.decrementables || []) {
    pushToken(VUCEM_DECREMENTABLE_CATALOG[dec.type] || 'DECRE.OT');
    pushToken(normalizeDateIso(dec.date) || normalizeDateIso(ambiente.invoiceDate));
    pushToken(fmtAmountXml(dec.amount));
    pushToken(String(dec.currency || 'USD').toUpperCase());
    pushToken(fmtRateXml(Number(dec.exchangeRate) > 0 ? dec.exchangeRate : s.baseExchangeRate));
  }

  // 10. Totales en Moneda Nacional (Formato E2)
  pushToken(fmtAmountXml(s.totalPaidMxn));
  pushToken(fmtAmountXml(s.totalPayableMxn));
  pushToken(fmtAmountXml(s.totalIncrementablesMxn));
  pushToken(fmtAmountXml(s.totalDecrementablesMxn));
  pushToken(fmtAmountXml(s.totalValorAduanaMxn));

  const cadenaOriginal = `||${tokens.join('|')}||`;
  return {
    cadenaOriginal,
    segmentCount: tokens.length,
  };
}

/**
 * Generates the official VUCEM SOAP 1.1 Envelope XML for IngresoManifestacionService (Formato E2),
 * pre-populated with cadenaOriginal and clean placeholders for the e.firma certificate & RSA-SHA256 signature.
 */
export function buildVucemMveSoapXml({
  po = {},
  ambiente = {},
  mveSummary = null,
  importerProfile = {},
  broker = null,
  signatureData = {},
} = {}) {
  const s =
    mveSummary ||
    computeMveSummary({ ambiente, mve: ambiente.mve, importerProfile, broker });
  const m = s.mve || {};
  const { cadenaOriginal } = buildVucemCadenaOriginal({
    ambiente,
    mveSummary: s,
    importerProfile,
    broker,
  });

  const rfcImportador = String(s.importerRfc || importerProfile?.rfc || '').trim().toUpperCase();
  const incotermCode = String(ambiente.incoterm || 'FOB').trim().toUpperCase();
  const incotermVucem = VUCEM_INCOTERM_CATALOG[incotermCode] || `TIPINC.${incotermCode}`;
  const methodMeta = VUCEM_VALUATION_CATALOG[m.valuationMethod] || VUCEM_VALUATION_CATALOG['1'];
  const existeVinculacion = String(ambiente.vinculacion || 'NO').trim().toUpperCase() === 'SI' ? '1' : '0';

  const personasConsultaXml = (s.consultRfcs || [])
    .map(
      (c) => `          <ing:personaConsulta>
            <ing:rfc>${escapeXml(String(c.rfc || '').trim().toUpperCase())}</ing:rfc>
            <ing:tipoFigura>${escapeXml(VUCEM_FIGURE_CATALOG[c.figureType] || VUCEM_FIGURE_CATALOG.AA)}</ing:tipoFigura>
          </ing:personaConsulta>`
    )
    .join('\n');

  const eDocsXml = (m.eDocuments || [])
    .filter((d) => String(d.folio || '').trim())
    .map(
      (d) => `          <ing:documentos>
            <ing:eDocument>${escapeXml(String(d.folio || '').trim().toUpperCase())}</ing:eDocument>
          </ing:documentos>`
    )
    .join('\n');

  const pedimentoBlockXml = m.pedimentoNumber
    ? `          <ing:pedimentos>
            <ing:pedimento>${escapeXml(m.pedimentoNumber)}</ing:pedimento>
            <ing:patente>${escapeXml(ambiente.brokerPatent || '')}</ing:patente>
            <ing:aduana>${escapeXml(ambiente.customsOfficeCode || '')}</ing:aduana>
          </ing:pedimentos>`
    : '';

  const paidXml = (m.paidEntries || [])
    .map(
      (p) => `            <ing:precioPagado>
              <ing:fechaPago>${escapeXml(normalizeDateIso(p.date))}</ing:fechaPago>
              <ing:total>${fmtAmountXml(p.amount)}</ing:total>
              <ing:tipoPago>${escapeXml(VUCEM_PAYMENT_FORM_CATALOG[p.paymentForm] || 'FORPAG.TE')}</ing:tipoPago>${
                p.paymentForm === 'OT' && p.specify
                  ? `\n              <ing:especifique>${escapeXml(p.specify)}</ing:especifique>`
                  : ''
              }
              <ing:tipoMoneda>${escapeXml(String(p.currency || 'USD').toUpperCase())}</ing:tipoMoneda>
              <ing:tipoCambio>${fmtRateXml(Number(p.exchangeRate) > 0 ? p.exchangeRate : s.baseExchangeRate)}</ing:tipoCambio>
            </ing:precioPagado>`
    )
    .join('\n');

  const payableXml = (m.payableEntries || [])
    .map(
      (p) => `            <ing:precioPorPagar>
              ${
                normalizeDateIso(p.expectedDate)
                  ? `<ing:fechaPago>${escapeXml(normalizeDateIso(p.expectedDate))}</ing:fechaPago>`
                  : `<ing:situacionNofechaPago>${escapeXml(p.paymentMoment || 'Contra copia de BL')}</ing:situacionNofechaPago>`
              }
              <ing:total>${fmtAmountXml(p.amount)}</ing:total>
              <ing:tipoPago>${escapeXml(VUCEM_PAYMENT_FORM_CATALOG[p.paymentForm] || 'FORPAG.TE')}</ing:tipoPago>
              <ing:tipoMoneda>${escapeXml(String(p.currency || 'USD').toUpperCase())}</ing:tipoMoneda>
              <ing:tipoCambio>${fmtRateXml(Number(p.exchangeRate) > 0 ? p.exchangeRate : s.baseExchangeRate)}</ing:tipoCambio>
            </ing:precioPorPagar>`
    )
    .join('\n');

  const compensoXml = getIndirectCompensations(m)
    .map(
      (c) => `            <ing:compensoPago>
              <ing:fecha>${escapeXml(normalizeDateIso(c.date))}</ing:fecha>
              <ing:motivo>${escapeXml(c.reason || 'Pago indirecto Art. 64 LA')}</ing:motivo>
              <ing:prestacionMercancia>${escapeXml(c.merchandiseBenefit || 'Relacionado a la mercancía importada')}</ing:prestacionMercancia>
              <ing:tipoPago>${escapeXml(VUCEM_PAYMENT_FORM_CATALOG[c.paymentForm] || 'FORPAG.CO')}</ing:tipoPago>
            </ing:compensoPago>`
    )
    .join('\n');

  const incrementablesXml = (s.incrementables || [])
    .map(
      (inc) => `            <ing:incrementables>
              <ing:tipoIncrementable>${escapeXml(VUCEM_INCREMENTABLE_CATALOG[inc.code] || 'INCRE.OT')}</ing:tipoIncrementable>
              <ing:fechaErogacion>${escapeXml(normalizeDateIso(inc.erogationDate) || normalizeDateIso(ambiente.invoiceDate))}</ing:fechaErogacion>
              <ing:importe>${fmtAmountXml(inc.amount)}</ing:importe>
              <ing:tipoMoneda>${escapeXml(String(inc.currency || 'USD').toUpperCase())}</ing:tipoMoneda>
              <ing:tipoCambio>${fmtRateXml(inc.exchangeRate || s.baseExchangeRate)}</ing:tipoCambio>
              <ing:aCargoImportador>${inc.paidByImporter ? '1' : '0'}</ing:aCargoImportador>
            </ing:incrementables>`
    )
    .join('\n');

  const decrementablesXml = (m.decrementables || [])
    .map(
      (dec) => `            <ing:decrementables>
              <ing:tipoDecrementable>${escapeXml(VUCEM_DECREMENTABLE_CATALOG[dec.type] || 'DECRE.OT')}</ing:tipoDecrementable>
              <ing:fechaErogacion>${escapeXml(normalizeDateIso(dec.date) || normalizeDateIso(ambiente.invoiceDate))}</ing:fechaErogacion>
              <ing:importe>${fmtAmountXml(dec.amount)}</ing:importe>
              <ing:tipoMoneda>${escapeXml(String(dec.currency || 'USD').toUpperCase())}</ing:tipoMoneda>
              <ing:tipoCambio>${fmtRateXml(Number(dec.exchangeRate) > 0 ? dec.exchangeRate : s.baseExchangeRate)}</ing:tipoCambio>
            </ing:decrementables>`
    )
    .join('\n');

  const certBase64 = signatureData.certificateBase64 || 'PENDIENTE_CERTIFICADO_CER_BASE64';
  const firmaBase64 = signatureData.signatureBase64 || 'PENDIENTE_FIRMA_EFIRMA_RSA_SHA256_BASE64';
  const wsseUser = signatureData.wsseUsername || rfcImportador || 'RFC_IMPORTADOR';
  const wssePassword = signatureData.wssePassword || 'CLAVE_WEB_SERVICE_VUCEM';

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- MVE Formato E2 (RGCE 1.5.1 · Anexo 1 · Art. 59 III LA) -->
<!-- Operación: ${escapeXml(ambiente.operationNumber || '—')} | OC: ${escapeXml(po.po_number || '—')} | Endpoint: ${VUCEM_SOAP_ENDPOINT_PROD} -->
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"
                  xmlns:ing="http://ws.ingresomanifestacion.manifestacion.www.ventanillaunica.gob.mx">
  <soapenv:Header>
    <wsse:Security soapenv:mustUnderstand="1">
      <wsse:UsernameToken>
        <wsse:Username>${escapeXml(wsseUser)}</wsse:Username>
        <wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">${escapeXml(wssePassword)}</wsse:Password>
      </wsse:UsernameToken>
    </wsse:Security>
  </soapenv:Header>
  <soapenv:Body>
    <ing:registroManifestacion>
      <ing:informacionManifestacion>
        <ing:firmaElectronica>
          <ing:certificado>${escapeXml(certBase64)}</ing:certificado>
          <ing:cadenaOriginal>${escapeXml(cadenaOriginal)}</ing:cadenaOriginal>
          <ing:firma>${escapeXml(firmaBase64)}</ing:firma>
        </ing:firmaElectronica>
        <ing:importador-exportador>
          <ing:rfc>${escapeXml(rfcImportador)}</ing:rfc>
        </ing:importador-exportador>
        <ing:datosManifestacionValor>
${personasConsultaXml}
${eDocsXml}
          <ing:informacionCove>
            <ing:cove>${escapeXml(String(m.coveNumber || '').trim().toUpperCase())}</ing:cove>
            <ing:incoterm>${escapeXml(incotermVucem)}</ing:incoterm>
            <ing:existeVinculacion>${existeVinculacion}</ing:existeVinculacion>
            <ing:metodoValoracion>${escapeXml(methodMeta.vucemCode)}</ing:metodoValoracion>
${pedimentoBlockXml ? `${pedimentoBlockXml}\n` : ''}${paidXml ? `${paidXml}\n` : ''}${payableXml ? `${payableXml}\n` : ''}${compensoXml ? `${compensoXml}\n` : ''}${incrementablesXml ? `${incrementablesXml}\n` : ''}${decrementablesXml ? `${decrementablesXml}\n` : ''}          </ing:informacionCove>
          <ing:valorEnAduana>
            <ing:totalPrecioPagado>${fmtAmountXml(s.totalPaidMxn)}</ing:totalPrecioPagado>
            <ing:totalPrecioPorPagar>${fmtAmountXml(s.totalPayableMxn)}</ing:totalPrecioPorPagar>
            <ing:totalIncrementables>${fmtAmountXml(s.totalIncrementablesMxn)}</ing:totalIncrementables>
            <ing:totalDecrementables>${fmtAmountXml(s.totalDecrementablesMxn)}</ing:totalDecrementables>
            <ing:totalValorAduana>${fmtAmountXml(s.totalValorAduanaMxn)}</ing:totalValorAduana>
          </ing:valorEnAduana>
        </ing:datosManifestacionValor>
      </ing:informacionManifestacion>
    </ing:registroManifestacion>
  </soapenv:Body>
</soapenv:Envelope>
`;

  return {
    xml,
    cadenaOriginal,
    endpoint: VUCEM_SOAP_ENDPOINT_PROD,
  };
}

/**
 * Computes 5-year statutory digital archive compliance (Art. 59 Fracc. III LA & Art. 30 CFF).
 */
export function computeMveArchiveCompliance({
  ambiente = {},
  mveSummary = null,
  shipmentDocs = [],
  supplierContract = null,
  referenceToday = null,
} = {}) {
  const s = mveSummary || computeMveSummary({ ambiente, mve: ambiente.mve });
  const m = s.mve || {};
  const docs = Array.isArray(shipmentDocs) ? shipmentDocs : [];
  const readiness = evaluateMveArt81Readiness({
    ambiente,
    mveSummary: s,
    shipmentDocs: docs,
    supplierContract,
  });

  const hasMnvaFolio = Boolean(String(m.mnvaFolio || '').trim());
  const hasMveAcusePdf = docs.some((d) => d.file_type === 'mve_acuse');
  const hasPedimentoPdf = docs.some((d) => d.file_type === 'pedimento');
  const hasAllArt81Mandatory = readiness.mandatoryOkCount === readiness.mandatoryTotal;

  const baseDateStr =
    normalizeDateIso(m.transmittedAt) ||
    normalizeDateIso(ambiente.invoiceDate) ||
    normalizeDateIso(ambiente.etdDate) ||
    '';

  let retentionUntilDate = '';
  let daysRemaining = null;
  if (baseDateStr) {
    const [yr, mo, da] = baseDateStr.split('-').map(Number);
    const expiry = new Date(Date.UTC(yr + 5, mo - 1, da));
    retentionUntilDate = expiry.toISOString().slice(0, 10);
    const nowDate = referenceToday ? new Date(`${normalizeDateIso(referenceToday)}T00:00:00Z`) : new Date();
    const diffMs = expiry.getTime() - nowDate.getTime();
    daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  }

  const pillars = [
    {
      id: 'mnva_folio',
      label: 'Folio MNVA VUCEM registrado',
      ok: hasMnvaFolio,
      detail: hasMnvaFolio ? m.mnvaFolio : 'Pendiente transmitir en VUCEM',
    },
    {
      id: 'mve_acuse_pdf',
      label: 'Acuse MVE Electrónica en Bóveda',
      ok: hasMveAcusePdf,
      detail: hasMveAcusePdf ? 'PDF Acuse MVE resguardado' : 'Sube el acuse MVE al slot de Bóveda',
    },
    {
      id: 'pedimento_pdf',
      label: 'Pedimento Pagado + Acuses COVE/ED',
      ok: hasPedimentoPdf,
      detail: hasPedimentoPdf ? 'Pedimento resguardado en Bóveda' : 'Sube el pedimento pagado',
    },
    {
      id: 'art81_annexes',
      label: 'Anexos obligatorios Art. 81 RLA',
      ok: hasAllArt81Mandatory,
      detail: `${readiness.mandatoryOkCount}/${readiness.mandatoryTotal} obligatorios completos`,
    },
  ];

  const completedPillars = pillars.filter((p) => p.ok).length;
  const isArchiveComplete = completedPillars === pillars.length;
  const status = !hasMnvaFolio
    ? 'pending_transmission'
    : isArchiveComplete
    ? daysRemaining != null && daysRemaining <= 0
      ? 'retention_completed'
      : 'archived_compliant'
    : 'incomplete_archive';

  return {
    status,
    retentionStartDate: baseDateStr,
    retentionUntilDate,
    daysRemaining,
    completedPillars,
    totalPillars: pillars.length,
    isArchiveComplete,
    pillars,
    readiness,
  };
}

/**
 * Computes SHA-256 hex digest using Web Crypto (browser) or Node crypto (tests/SSR).
 */
export async function computeSha256Hex(text = '') {
  const input = String(text || '');
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const { createHash } = await import('crypto');
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Builds the tamper-evident 5-year Audit Dossier Manifest JSON (Art. 59 III LA / Art. 30 CFF)
 * containing valuation totals, cadenaOriginal, SHA-256 fingerprint of the XML, and full vault document index.
 */
export async function buildMveArchiveManifest({
  po = {},
  ambiente = {},
  supplier = null,
  importerProfile = {},
  broker = null,
  shipmentDocs = [],
  supplierContract = null,
} = {}) {
  const summary = computeMveSummary({
    ambiente,
    mve: ambiente.mve,
    importerProfile,
    broker,
  });
  const { xml, cadenaOriginal, endpoint } = buildVucemMveSoapXml({
    po,
    ambiente,
    mveSummary: summary,
    importerProfile,
    broker,
  });
  const validation = validateMveForVucemXml({
    ambiente,
    mveSummary: summary,
    importerProfile,
    broker,
  });
  const archive = computeMveArchiveCompliance({
    ambiente,
    mveSummary: summary,
    shipmentDocs,
    supplierContract,
  });

  const [xmlSha256, cadenaSha256] = await Promise.all([
    computeSha256Hex(xml),
    computeSha256Hex(cadenaOriginal),
  ]);

  return {
    schemaVersion: 'greenland-mve-archive-v2',
    legalBasis: 'RGCE 1.5.1 · Anexo 1 Formato E2 · Art. 59 Fracc. III LA · Art. 81 RLA · Art. 30 CFF (5 años)',
    generatedAt: new Date().toISOString(),
    operation: {
      operationNumber: ambiente.operationNumber || null,
      poNumber: po.po_number || null,
      customsBrokerRef: ambiente.customsBrokerRef || null,
      invoiceNumber: ambiente.invoiceNumber || null,
      invoiceDate: ambiente.invoiceDate || null,
      blNumber: ambiente.blNumber || null,
      incoterm: ambiente.incoterm || 'FOB',
      vinculacion: ambiente.vinculacion || 'NO',
      customsOfficeCode: ambiente.customsOfficeCode || null,
      brokerPatent: ambiente.brokerPatent || null,
    },
    importer: {
      rfc: summary.importerRfc || null,
      name: summary.importerName || null,
    },
    supplier: supplier
      ? {
          name: supplier.name || supplier.company_name || null,
          taxId: supplier.taxId || supplier.tax_id || null,
          country: supplier.country || 'CHINA',
        }
      : null,
    vucem: {
      endpoint,
      coveNumber: summary.mve.coveNumber || null,
      mnvaFolio: summary.mve.mnvaFolio || null,
      transmittedAt: summary.mve.transmittedAt || null,
      pedimentoNumber: summary.mve.pedimentoNumber || null,
      consultRfcs: summary.consultRfcs,
      eDocuments: summary.mve.eDocuments || [],
      cadenaOriginal,
      cadenaOriginalSha256: cadenaSha256,
      soapXmlSha256: xmlSha256,
      validation,
    },
    valuationMxn: {
      baseExchangeRate: summary.baseExchangeRate,
      totalPaidMxn: summary.totalPaidMxn,
      totalPayableMxn: summary.totalPayableMxn,
      totalIndirectPaymentsMxn: summary.totalIndirectPaymentsMxn,
      totalIncrementablesMxn: summary.totalIncrementablesMxn,
      totalDecrementablesMxn: summary.totalDecrementablesMxn,
      totalValorAduanaMxn: summary.totalValorAduanaMxn,
      totalValorAduanaUsd: summary.totalValorAduanaUsd,
    },
    retention5Years: {
      status: archive.status,
      retentionStartDate: archive.retentionStartDate || null,
      retentionUntilDate: archive.retentionUntilDate || null,
      daysRemaining: archive.daysRemaining,
      completedPillars: archive.completedPillars,
      totalPillars: archive.totalPillars,
      pillars: archive.pillars,
    },
    vaultDocumentsIndex: (shipmentDocs || []).map((d) => ({
      id: d.id || null,
      fileType: d.file_type || 'other',
      fileName: d.file_name || '',
      storagePath: d.storage_path || '',
      uploadedAt: d.created_at || null,
    })),
  };
}
