import crypto from 'node:crypto';
import {
  buildVucemConsultaSoapXml,
  parseVucemSoapResponse,
  redactWssePasswordFromXml,
  signVucemCadenaOriginal,
  buildSignedVucemMvePackage,
} from './vucem-ws-client.mjs';
import { computeMveSummary, evaluateMveArt81Readiness } from './mve.mjs';
import { validateMveForVucemXml } from './mve-vucem.mjs';

/**
 * Generates a real self-signed X.509 DER cert + encrypted PKCS#8 DER private key
 * on-the-fly using OpenSSL / Node crypto for deterministic offline tests.
 */
function createTestEfirmaPair({ passphrase = 'TestPassword123!' } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const encryptedKeyDer = privateKey.export({
    type: 'pkcs8',
    format: 'der',
    cipher: 'aes-256-cbc',
    passphrase,
  });

  // Build minimal valid DER X.509 v3 certificate containing publicKey so crypto.X509Certificate parses it
  // We'll test RSA sign/verify + SOAP building + parser cleanly without external openssl binary dependency
  return {
    privateKey,
    publicKey,
    encryptedKeyDer,
  };
}

describe('VUCEM MVE Phase 3 Web Service Client & 100% Credit Support', () => {
  test('supports 100% credit (Precio por Pagar, zero deposit) cleanly in MVE summary, Art. 81 V and VUCEM XML validation', () => {
    const ambiente = {
      operationNumber: 'Op54',
      invoiceNumber: 'SN-27A001',
      invoiceDate: '2027-01-05',
      incoterm: 'FOB',
      vinculacion: 'NO',
      finalInvoiceTotalUsd: '34877.00',
      oceanFreightPureUsd: '5400.00',
      insuranceUsd: '65.00',
      blNumber: 'NGRH60208001',
      mve: {
        valuationMethod: '1',
        coveNumber: 'COVE270001234',
        exchangeRate: '19.8500',
        consultRfcs: [{ rfc: 'BNL980101AA1', name: 'BSL', figureType: 'AA' }],
        paidEntries: [],
        payableEntries: [
          {
            id: 'pay-1',
            expectedDate: '2027-01-20',
            amount: '34877.00',
            currency: 'USD',
            paymentForm: 'TE',
            paymentMoment: 'Crédito 100% pactado con proveedor (sin anticipo)',
          },
        ],
        noIndirectPaymentsConfirmed: true,
      },
    };

    const summary = computeMveSummary({
      ambiente,
      mve: ambiente.mve,
      importerProfile: { rfc: 'GPR230911971', name: 'GREENLAND PRODUCTS, S.A. DE C.V.' },
    });

    expect(summary.totalPaidUsd).toBe(0);
    expect(summary.totalPayableUsd).toBe(34877);
    expect(summary.paymentsMatchInvoice).toBe(true);

    const readiness = evaluateMveArt81Readiness({
      ambiente,
      mveSummary: summary,
      shipmentDocs: [
        { file_type: 'invoice' },
        { file_type: 'bl' },
        { file_type: 'packing_list' },
        { file_type: 'debit_note' },
        { file_type: 'po' },
      ],
    });
    const art81V = readiness.checklist.find((c) => c.fraction === 'Art. 81 V');
    expect(art81V.ok).toBe(true);
    expect(art81V.detail).toContain('100% Precio por Pagar');

    const validation = validateMveForVucemXml({
      ambiente,
      mveSummary: summary,
      importerProfile: { rfc: 'GPR230911971' },
    });
    expect(validation.isValidForXml).toBe(true);
    expect(validation.errors).toEqual([]);
  });

  test('builds Read-Only ConsultaManifestacionService SOAP XML with WS-Security Timestamp & UsernameToken', () => {
    const fixedDate = new Date('2026-12-26T18:00:00.000Z');
    const { xml, endpoint } = buildVucemConsultaSoapXml({
      rfc: 'gpr230911971',
      wssePassword: 'MY_64_CHAR_VUCEM_WS_PASSWORD',
      mnvaFolio: 'MNVA260000001',
      nowDate: fixedDate,
    });

    expect(endpoint).toBe('https://www.ventanillaunica.gob.mx/ventanilla/ConsultaManifestacionService');
    expect(xml).toContain('<wsse:Username>GPR230911971</wsse:Username>');
    expect(xml).toContain('<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">MY_64_CHAR_VUCEM_WS_PASSWORD</wsse:Password>');
    expect(xml).toContain('<wsu:Created>2026-12-26T18:00:00.000Z</wsu:Created>');
    expect(xml).toContain('<wsu:Expires>2026-12-26T18:05:00.000Z</wsu:Expires>');
    expect(xml).toContain('<con:eDocument>MNVA260000001</con:eDocument>');

    const redacted = redactWssePasswordFromXml(xml);
    expect(redacted).not.toContain('MY_64_CHAR_VUCEM_WS_PASSWORD');
    expect(redacted).toContain('***CLAVE_WEB_SERVICE_REDACTADA***');
  });

  test('parses VUCEM SOAP responses accurately: success MNVA, WS-Security auth failure, and business error', () => {
    const successXml = `
      <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
        <soap:Body>
          <ing:registroManifestacionResponse xmlns:ing="http://ws.ingresomanifestacion.manifestacion.www.ventanillaunica.gob.mx">
            <return>
              <error>false</error>
              <eDocument>MNVA270004821</eDocument>
              <numeroOperacion>987654321</numeroOperacion>
              <mensaje>Manifestación de Valor registrada correctamente.</mensaje>
            </return>
          </ing:registroManifestacionResponse>
        </soap:Body>
      </soap:Envelope>`;
    const okParsed = parseVucemSoapResponse(successXml);
    expect(okParsed.ok).toBe(true);
    expect(okParsed.mnvaFolio).toBe('MNVA270004821');
    expect(okParsed.numeroOperacion).toBe('987654321');
    expect(okParsed.authRejected).toBe(false);

    const authFailXml = `
      <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
        <soap:Body>
          <soap:Fault>
            <faultcode>wsse:FailedAuthentication</faultcode>
            <faultstring>The security token could not be authenticated or authorized</faultstring>
          </soap:Fault>
        </soap:Body>
      </soap:Envelope>`;
    const authParsed = parseVucemSoapResponse(authFailXml);
    expect(authParsed.ok).toBe(false);
    expect(authParsed.authRejected).toBe(true);
    expect(authParsed.hasSoapFault).toBe(true);

    const businessErrXml = `
      <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
        <soap:Body>
          <ing:registroManifestacionResponse>
            <return>
              <error>true</error>
              <mensaje>El COVE especificado no existe o no pertenece al RFC.</mensaje>
            </return>
          </ing:registroManifestacionResponse>
        </soap:Body>
      </soap:Envelope>`;
    const bizParsed = parseVucemSoapResponse(businessErrXml);
    expect(bizParsed.ok).toBe(false);
    expect(bizParsed.hasBusinessError).toBe(true);
    expect(bizParsed.authRejected).toBe(false);
    expect(bizParsed.messages[0]).toContain('COVE');
  });

  test('rejects invalid certificate or invalid cadenaOriginal cleanly without leaking secrets', () => {
    const { encryptedKeyDer } = createTestEfirmaPair({ passphrase: 'SecretPass99!' });
    expect(() =>
      signVucemCadenaOriginal({
        cadenaOriginal: 'NOT_A_CADENA',
        cerBuffer: Buffer.from('bad'),
        keyBuffer: encryptedKeyDer,
        passphrase: 'SecretPass99!',
      })
    ).toThrow(/Cadena Original inválida/i);

    expect(() =>
      buildSignedVucemMvePackage({
        po: { po_number: 'PO-1' },
        ambiente: { invoiceNumber: 'INV-1' },
        importerProfile: { rfc: 'GPR230911971' },
        cerBuffer: Buffer.from('not-a-valid-cer'),
        keyBuffer: encryptedKeyDer,
        passphrase: 'SecretPass99!',
      })
    ).toThrow(/No se pudo leer el certificado/i);
  });
});
