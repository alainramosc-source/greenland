// MVE Phase 3 — VUCEM Web Service Cryptographic e.firma Signer, WS-Security SOAP Builder & Response Parser
// Security design: .cer, .key, passphrase, and VUCEM Web Service password live strictly in memory per request;
// NEVER logged, NEVER persisted to DB or Storage, and NEVER echoed back in API responses.

import crypto from 'node:crypto';
import {
  VUCEM_SOAP_ENDPOINT_PROD,
  validateMveForVucemXml,
  buildVucemCadenaOriginal,
  buildVucemMveSoapXml,
} from './mve-vucem.mjs';

export const VUCEM_SOAP_CONSULTA_ENDPOINT_PROD =
  'https://www.ventanillaunica.gob.mx/ventanilla/ConsultaManifestacionService';

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function derBufferToPem(buf, label) {
  const b64 = Buffer.from(buf).toString('base64');
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

function normalizeCertToPemAndBase64(cerInput) {
  const raw = Buffer.isBuffer(cerInput) ? cerInput : Buffer.from(cerInput || '');
  if (raw.length === 0) {
    throw new Error('El archivo de certificado (.cer) está vacío.');
  }
  const asUtf8 = raw.toString('utf8');
  if (asUtf8.includes('-----BEGIN CERTIFICATE-----')) {
    const cleanB64 = asUtf8
      .replace(/-----BEGIN CERTIFICATE-----/g, '')
      .replace(/-----END CERTIFICATE-----/g, '')
      .replace(/\s+/g, '');
    return {
      pem: asUtf8,
      certificateBase64: cleanB64,
    };
  }
  const cleanB64 = raw.toString('base64');
  return {
    pem: derBufferToPem(raw, 'CERTIFICATE'),
    certificateBase64: cleanB64,
  };
}

function extractRfcFromX509Subject(subjectStr = '') {
  // SAT e.firma certificates store RFC in OID 2.5.4.45 (x500UniqueIdentifier) as "RFC / CURP" or "RFC"
  const lines = String(subjectStr || '').split(/\r?\n/);
  for (const line of lines) {
    const matchOid = line.match(/(?:x500UniqueIdentifier|2\.5\.4\.45|uniqueIdentifier)\s*=\s*(.+)$/i);
    if (matchOid) {
      const firstPart = matchOid[1].split('/')[0].trim().toUpperCase();
      const rfcMatch = firstPart.match(/[A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3}/);
      if (rfcMatch) return rfcMatch[0];
    }
  }
  const fallback = String(subjectStr || '').toUpperCase().match(/\b([A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3})\b/);
  return fallback ? fallback[1] : '';
}

function extractCommonNameFromSubject(subjectStr = '') {
  const m = String(subjectStr || '').match(/(?:^|\n)CN\s*=\s*([^\n]+)/i);
  return m ? m[1].trim() : '';
}

/**
 * Parses an X.509 SAT e.firma certificate (.cer DER or PEM), checks validity window,
 * extracts holder name & RFC, and produces clean Base64 for <ing:certificado>.
 */
export function parseAndValidateEfirmaCert(cerBuffer, expectedImporterRfc = '') {
  const { pem, certificateBase64 } = normalizeCertToPemAndBase64(cerBuffer);
  let x509;
  try {
    x509 = new crypto.X509Certificate(pem);
  } catch (err) {
    throw new Error(`No se pudo leer el certificado (.cer): ${err?.message || 'formato inválido'}`);
  }

  const now = Date.now();
  const validFromDate = new Date(x509.validFrom);
  const validToDate = new Date(x509.validTo);
  const isNotYetValid = Number.isFinite(validFromDate.getTime()) && now < validFromDate.getTime();
  const isExpired = Number.isFinite(validToDate.getTime()) && now > validToDate.getTime();
  const daysUntilExpiry = Number.isFinite(validToDate.getTime())
    ? Math.ceil((validToDate.getTime() - now) / (1000 * 60 * 60 * 24))
    : null;

  const certRfc = extractRfcFromX509Subject(x509.subject);
  const holderName = extractCommonNameFromSubject(x509.subject);
  const expectedClean = String(expectedImporterRfc || '').trim().toUpperCase();
  const rfcMatchesImporter = !expectedClean || !certRfc ? true : certRfc === expectedClean;

  return {
    x509,
    certificateBase64,
    holderName,
    certRfc,
    serialNumber: x509.serialNumber || '',
    subject: x509.subject || '',
    issuer: x509.issuer || '',
    validFrom: Number.isFinite(validFromDate.getTime()) ? validFromDate.toISOString().slice(0, 10) : '',
    validTo: Number.isFinite(validToDate.getTime()) ? validToDate.toISOString().slice(0, 10) : '',
    isExpired,
    isNotYetValid,
    daysUntilExpiry,
    rfcMatchesImporter,
  };
}

/**
 * Loads an encrypted SAT e.firma private key (.key PKCS#8 DER or PEM) in memory.
 */
export function loadEfirmaPrivateKey(keyBuffer, passphrase = '') {
  const raw = Buffer.isBuffer(keyBuffer) ? keyBuffer : Buffer.from(keyBuffer || '');
  if (raw.length === 0) {
    throw new Error('El archivo de llave privada (.key) está vacío.');
  }
  const pass = String(passphrase ?? '');
  const asUtf8 = raw.toString('utf8');
  const isPem = asUtf8.includes('-----BEGIN ');

  try {
    if (isPem) {
      return crypto.createPrivateKey({
        key: asUtf8,
        format: 'pem',
        ...(pass ? { passphrase: pass } : {}),
      });
    }
    return crypto.createPrivateKey({
      key: raw,
      format: 'der',
      type: 'pkcs8',
      ...(pass ? { passphrase: pass } : {}),
    });
  } catch (err) {
    const msg = String(err?.message || '');
    if (/bad decrypt|wrong password|EVP_DecryptFinal|mac verify failure/i.test(msg)) {
      throw new Error('Contraseña de la e.firma incorrecta para este archivo .key.');
    }
    if (/unsupported/i.test(msg)) {
      throw new Error(
        'Esta llave .key usa un cifrado legado (DES/3DES antiguo) bloqueado por OpenSSL 3. Renueva/convierte la llave o avísanos para habilitar el decodificador PKCS#8 legacy.'
      );
    }
    throw new Error(`No se pudo abrir la llave privada (.key): ${msg || 'formato inválido'}`);
  }
}

/**
 * Cryptographically signs the VUCEM ||cadenaOriginal|| using RSA-SHA256 with the SAT e.firma,
 * verifies that .key matches .cer, and verifies the resulting signature locally before transmission.
 */
export function signVucemCadenaOriginal({
  cadenaOriginal,
  cerBuffer,
  keyBuffer,
  passphrase,
  expectedImporterRfc = '',
}) {
  if (!cadenaOriginal || !String(cadenaOriginal).startsWith('||')) {
    throw new Error('Cadena Original inválida (debe iniciar y terminar con ||).');
  }

  const certInfo = parseAndValidateEfirmaCert(cerBuffer, expectedImporterRfc);
  if (certInfo.isExpired) {
    throw new Error(`El certificado e.firma venció el ${certInfo.validTo}. Renueva tu e.firma antes de transmitir.`);
  }
  if (certInfo.isNotYetValid) {
    throw new Error(`El certificado e.firma aún no inicia vigencia (inicia ${certInfo.validFrom}).`);
  }
  if (!certInfo.rfcMatchesImporter) {
    throw new Error(
      `El RFC del certificado (${certInfo.certRfc}) no coincide con el RFC del importador en la MVE (${expectedImporterRfc}).`
    );
  }

  const privateKey = loadEfirmaPrivateKey(keyBuffer, passphrase);

  const payloadBuf = Buffer.from(String(cadenaOriginal), 'utf8');
  const signatureBuf = crypto.sign('RSA-SHA256', payloadBuf, privateKey);
  const signatureBase64 = signatureBuf.toString('base64');

  // Self-verify signature against .cer public key -> proves .key matches .cer AND RSA-SHA256 digest is intact
  const verified = crypto.verify('RSA-SHA256', payloadBuf, certInfo.x509.publicKey, signatureBuf);
  if (!verified) {
    throw new Error(
      'La llave privada (.key) NO corresponde a este certificado (.cer). Verifica que ambos archivos sean del mismo par de e.firma.'
    );
  }

  return {
    verified: true,
    algorithm: 'RSA-SHA256',
    certificateBase64: certInfo.certificateBase64,
    signatureBase64,
    certSummary: {
      holderName: certInfo.holderName,
      certRfc: certInfo.certRfc,
      serialNumber: certInfo.serialNumber,
      validFrom: certInfo.validFrom,
      validTo: certInfo.validTo,
      daysUntilExpiry: certInfo.daysUntilExpiry,
      rfcMatchesImporter: certInfo.rfcMatchesImporter,
    },
  };
}

/**
 * Builds a Read-Only SOAP 1.1 Envelope for VUCEM ConsultaManifestacionService
 * to test WS-Security credentials (RFC + Clave Web Service) without creating any MVE.
 */
export function buildVucemConsultaSoapXml({
  rfc = '',
  wssePassword = '',
  mnvaFolio = '',
  nowDate = new Date(),
} = {}) {
  const cleanRfc = String(rfc || '').trim().toUpperCase();
  const cleanPwd = String(wssePassword || '').trim();
  const cleanFolio = String(mnvaFolio || 'MNVA000000000').trim().toUpperCase();
  const createdIso = nowDate.toISOString();
  const expiresIso = new Date(nowDate.getTime() + 5 * 60 * 1000).toISOString();

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"
                  xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"
                  xmlns:con="http://ws.consultamanifestacion.manifestacion.www.ventanillaunica.gob.mx">
  <soapenv:Header>
    <wsse:Security soapenv:mustUnderstand="1">
      <wsu:Timestamp>
        <wsu:Created>${escapeXml(createdIso)}</wsu:Created>
        <wsu:Expires>${escapeXml(expiresIso)}</wsu:Expires>
      </wsu:Timestamp>
      <wsse:UsernameToken>
        <wsse:Username>${escapeXml(cleanRfc)}</wsse:Username>
        <wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">${escapeXml(cleanPwd)}</wsse:Password>
      </wsse:UsernameToken>
    </wsse:Security>
  </soapenv:Header>
  <soapenv:Body>
    <con:consultaManifestacion>
      <con:datosManifestacion>
        <con:rfcImportador>${escapeXml(cleanRfc)}</con:rfcImportador>
        <con:eDocument>${escapeXml(cleanFolio)}</con:eDocument>
      </con:datosManifestacion>
    </con:consultaManifestacion>
  </soapenv:Body>
</soapenv:Envelope>`;

  return {
    xml,
    endpoint: VUCEM_SOAP_CONSULTA_ENDPOINT_PROD,
  };
}

function decodeXmlEntities(str = '') {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function extractXmlTags(xml = '', localTagName = '') {
  const rx = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localTagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localTagName}>`, 'gi');
  const results = [];
  let m;
  while ((m = rx.exec(String(xml || ''))) !== null) {
    const val = decodeXmlEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    if (val) results.push(val);
  }
  return results;
}

/**
 * Parses a VUCEM SOAP response (IngresoManifestacionService, ConsultaManifestacionService, or SOAP Fault).
 */
export function parseVucemSoapResponse(rawXml = '') {
  const xml = String(rawXml || '');
  const faultCode = extractXmlTags(xml, 'faultcode')[0] || '';
  const faultString = extractXmlTags(xml, 'faultstring')[0] || '';
  const hasSoapFault = Boolean(faultCode || faultString);

  const errorFlags = extractXmlTags(xml, 'error');
  const hasBusinessError = errorFlags.some((v) => v.toLowerCase() === 'true' || v === '1');

  const messages = Array.from(
    new Set([
      ...extractXmlTags(xml, 'mensaje'),
      ...extractXmlTags(xml, 'descripcion'),
      ...extractXmlTags(xml, 'leyenda'),
      ...(faultString ? [faultString] : []),
    ])
  );

  // Extract MNVA folio (e.g. MNVA270001234) or numeroOperacion
  const eDocCandidates = [
    ...extractXmlTags(xml, 'eDocument'),
    ...extractXmlTags(xml, 'folio'),
    ...extractXmlTags(xml, 'numeroManifestacion'),
  ];
  const mnvaMatch =
    eDocCandidates.find((v) => /^MNVA[A-Z0-9]{6,}$/i.test(v)) ||
    (xml.match(/\b(MNVA[A-Z0-9]{6,16})\b/i)?.[1] || '');
  const numeroOperacion = extractXmlTags(xml, 'numeroOperacion')[0] || '';

  const authRejected =
    /InvalidSecurity|FailedAuthentication|Authentication|Credenciales|contrasen|contraseñ|unauthorized|password/i.test(
      `${faultCode} ${faultString} ${messages.join(' ')}`
    );

  return {
    ok: !hasSoapFault && !hasBusinessError && !authRejected,
    hasSoapFault,
    hasBusinessError,
    authRejected,
    faultCode,
    faultString,
    mnvaFolio: mnvaMatch ? mnvaMatch.toUpperCase() : '',
    numeroOperacion,
    messages,
  };
}

/**
 * Redacts the Web Service password from a signed SOAP XML before returning it for download/archiving.
 */
export function redactWssePasswordFromXml(xml = '') {
  return String(xml || '').replace(
    /(<wsse:Password\b[^>]*>)([\s\S]*?)(<\/wsse:Password>)/gi,
    '$1***CLAVE_WEB_SERVICE_REDACTADA***$3'
  );
}

/**
 * Prepares a fully validated & e.firma-signed SOAP XML package ready for dry-run audit or live VUCEM transmission.
 */
export function buildSignedVucemMvePackage({
  po = {},
  ambiente = {},
  importerProfile = {},
  broker = null,
  cerBuffer,
  keyBuffer,
  passphrase,
  wssePassword = '',
}) {
  const validation = validateMveForVucemXml({
    ambiente,
    importerProfile,
    broker,
  });

  const { cadenaOriginal, segmentCount } = buildVucemCadenaOriginal({
    ambiente,
    importerProfile,
    broker,
  });

  const expectedRfc = String(importerProfile?.rfc || '').trim().toUpperCase();
  const signed = signVucemCadenaOriginal({
    cadenaOriginal,
    cerBuffer,
    keyBuffer,
    passphrase,
    expectedImporterRfc: expectedRfc,
  });

  const soap = buildVucemMveSoapXml({
    po,
    ambiente,
    importerProfile,
    broker,
    signatureData: {
      certificateBase64: signed.certificateBase64,
      signatureBase64: signed.signatureBase64,
      wsseUsername: expectedRfc,
      wssePassword: wssePassword || 'CLAVE_WEB_SERVICE_VUCEM',
    },
  });

  return {
    validation,
    cadenaOriginal,
    segmentCount,
    certSummary: signed.certSummary,
    signatureVerified: signed.verified,
    signaturePreview: `${signed.signatureBase64.slice(0, 24)}...${signed.signatureBase64.slice(-16)}`,
    endpoint: VUCEM_SOAP_ENDPOINT_PROD,
    signedSoapXml: soap.xml,
    redactedSoapXml: redactWssePasswordFromXml(soap.xml),
  };
}

/**
 * Executes an HTTPS SOAP 1.1 POST call to VUCEM with clean timeout handling.
 */
export async function sendVucemSoapRequest({
  endpoint,
  soapAction = '',
  xml,
  timeoutMs = 25000,
  fetchImpl = fetch,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        ...(soapAction ? { SOAPAction: soapAction } : {}),
      },
      body: xml,
      signal: controller.signal,
    });
    const rawXml = await res.text();
    const latencyMs = Date.now() - startedAt;
    const parsed = parseVucemSoapResponse(rawXml);
    return {
      httpStatus: res.status,
      latencyMs,
      rawXml,
      parsed,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s) al conectar con VUCEM.`);
    }
    throw new Error(`Error de red al conectar con VUCEM: ${err?.message || 'sin respuesta'}`);
  } finally {
    clearTimeout(timer);
  }
}
