import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { authorizeForeignTradeProfile } from '@/lib/comercio-exterior/api-auth.mjs';
import {
  buildSignedVucemMvePackage,
  buildVucemConsultaSoapXml,
  sendVucemSoapRequest,
  redactWssePasswordFromXml,
} from '@/lib/comercio-exterior/vucem-ws-client.mjs';

export const runtime = 'nodejs';

const MAX_KEY_FILE_BYTES = 128 * 1024; // 128 KB ceiling for .cer / .key files

export async function POST(request) {
  try {
    // 1. Authenticate & strictly authorize foreign-trade admin ONLY (never suppliers/distributors)
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role, sub_role, is_active')
      .eq('id', user.id)
      .single();

    const authz = authorizeForeignTradeProfile(profile, { allowSupplier: false });
    if (!authz.ok) {
      return NextResponse.json({ error: authz.error }, { status: authz.status });
    }

    let formData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ error: 'Se esperaba multipart/form-data.' }, { status: 400 });
    }

    const mode = String(formData.get('mode') || '').trim().toLowerCase();
    if (!['dry_run_sign', 'test_connection', 'transmit'].includes(mode)) {
      return NextResponse.json(
        { error: 'Modo inválido. Usa dry_run_sign, test_connection o transmit.' },
        { status: 400 }
      );
    }

    // Mode B: Read-Only Connection & WS-Security Credential Test (ConsultaManifestacionService)
    // Creates ZERO records on VUCEM.
    if (mode === 'test_connection') {
      const rfc = String(formData.get('importerRfc') || '').trim().toUpperCase();
      const wssePassword = String(formData.get('wssePassword') || '').trim();
      const sampleFolio = String(formData.get('mnvaFolio') || '').trim().toUpperCase();

      if (!rfc) {
        return NextResponse.json(
          { error: 'Falta el RFC del importador para probar conexión VUCEM.' },
          { status: 400 }
        );
      }
      if (!wssePassword) {
        return NextResponse.json(
          { error: 'Captura tu Clave Web Service de VUCEM para probar la autenticación.' },
          { status: 400 }
        );
      }

      const { xml, endpoint } = buildVucemConsultaSoapXml({
        rfc,
        wssePassword,
        mnvaFolio: sampleFolio,
      });

      const resp = await sendVucemSoapRequest({
        endpoint,
        xml,
        timeoutMs: 25000,
      });

      const credentialsAccepted =
        !resp.parsed.authRejected &&
        resp.httpStatus >= 200 &&
        resp.httpStatus < 500 &&
        Boolean(resp.rawXml.trim());

      return NextResponse.json({
        ok: credentialsAccepted,
        mode: 'test_connection',
        endpoint,
        httpStatus: resp.httpStatus,
        latencyMs: resp.latencyMs,
        credentialsAccepted,
        authRejected: resp.parsed.authRejected,
        hasSoapFault: resp.parsed.hasSoapFault,
        faultCode: resp.parsed.faultCode,
        faultString: resp.parsed.faultString,
        messages: resp.parsed.messages,
        mnvaFolio: resp.parsed.mnvaFolio,
        summary: resp.parsed.authRejected
          ? 'VUCEM rechazó las credenciales WS-Security (verifica tu RFC y Clave Web Service de 64 caracteres).'
          : credentialsAccepted
          ? `¡Conexión TLS y Clave Web Service VUCEM verificadas en ${resp.latencyMs} ms! (Consulta de solo lectura — no se creó ninguna MVE).`
          : `VUCEM respondió HTTP ${resp.httpStatus}. Revisa el mensaje del servidor.`,
      });
    }

    // Modes A (dry_run_sign) & D (transmit): require payload JSON + .cer + .key + passphrase in memory
    let payloadJson = null;
    try {
      payloadJson = JSON.parse(String(formData.get('payload') || '{}'));
    } catch {
      return NextResponse.json({ error: 'Payload MVE inválido.' }, { status: 400 });
    }

    const cerFile = formData.get('cerFile');
    const keyFile = formData.get('keyFile');
    const passphrase = String(formData.get('passphrase') || '');
    const wssePassword = String(formData.get('wssePassword') || '').trim();
    const confirmLiveTransmission =
      String(formData.get('confirmLiveTransmission') || '').toLowerCase() === 'true';

    if (!cerFile || typeof cerFile.arrayBuffer !== 'function') {
      return NextResponse.json(
        { error: 'Adjunta tu certificado público e.firma (.cer).' },
        { status: 400 }
      );
    }
    if (!keyFile || typeof keyFile.arrayBuffer !== 'function') {
      return NextResponse.json(
        { error: 'Adjunta tu llave privada e.firma (.key).' },
        { status: 400 }
      );
    }
    if (cerFile.size > MAX_KEY_FILE_BYTES || keyFile.size > MAX_KEY_FILE_BYTES) {
      return NextResponse.json(
        { error: 'Archivo .cer o .key excede el tamaño permitido (128 KB).' },
        { status: 413 }
      );
    }
    if (!passphrase) {
      return NextResponse.json(
        { error: 'Captura la contraseña de tu llave privada e.firma (.key).' },
        { status: 400 }
      );
    }

    const cerBuffer = Buffer.from(await cerFile.arrayBuffer());
    const keyBuffer = Buffer.from(await keyFile.arrayBuffer());

    // Cryptographically validate .cer, decrypt .key in memory, verify keypair match, sign ||cadenaOriginal||
    let pkg;
    try {
      pkg = buildSignedVucemMvePackage({
        po: payloadJson.po || {},
        ambiente: payloadJson.ambiente || {},
        importerProfile: payloadJson.importerProfile || {},
        broker: payloadJson.broker || null,
        cerBuffer,
        keyBuffer,
        passphrase,
        wssePassword: mode === 'transmit' ? wssePassword : '',
      });
    } catch (cryptoErr) {
      return NextResponse.json(
        { error: cryptoErr?.message || 'Error al validar o firmar con e.firma.' },
        { status: 400 }
      );
    } finally {
      // Zero out private key bytes in memory immediately after signing
      keyBuffer.fill(0);
    }

    // Mode A: Offline Dry-Run Sign & Audit (0% SAT contact)
    if (mode === 'dry_run_sign') {
      return NextResponse.json({
        ok: true,
        mode: 'dry_run_sign',
        contactedVucem: false,
        validation: pkg.validation,
        certSummary: pkg.certSummary,
        signatureVerified: pkg.signatureVerified,
        signaturePreview: pkg.signaturePreview,
        segmentCount: pkg.segmentCount,
        cadenaOriginal: pkg.cadenaOriginal,
        endpoint: pkg.endpoint,
        signedSoapXml: pkg.redactedSoapXml,
        summary: pkg.validation.isValidForXml
          ? 'Prueba Offline exitosa: e.firma vigente, par .cer/.key verificado, firma RSA-SHA256 válida y XML Formato E2 listo para VUCEM (NO se envió al SAT).'
          : `Firma RSA-SHA256 verificada correctamente con tu e.firma, pero faltan ${pkg.validation.errors.length} dato(s) en la MVE antes de transmitir en vivo.`,
      });
    }

    // Mode D: Live Transmission to VUCEM IngresoManifestacionService
    if (!confirmLiveTransmission) {
      return NextResponse.json(
        {
          error:
            'Falta confirmación explícita (confirmLiveTransmission) para transmitir a VUCEM Producción.',
        },
        { status: 400 }
      );
    }
    if (!pkg.validation.isValidForXml) {
      return NextResponse.json(
        {
          error: `No se puede transmitir a VUCEM con errores pendientes: ${pkg.validation.errors.join(' | ')}`,
          validation: pkg.validation,
        },
        { status: 400 }
      );
    }
    if (!wssePassword) {
      return NextResponse.json(
        { error: 'Captura tu Clave Web Service de VUCEM para transmitir en vivo.' },
        { status: 400 }
      );
    }

    const liveResp = await sendVucemSoapRequest({
      endpoint: pkg.endpoint,
      xml: pkg.signedSoapXml,
      timeoutMs: 30000,
    });

    const transmittedAt = new Date().toISOString().slice(0, 10);
    const success = liveResp.parsed.ok && Boolean(liveResp.parsed.mnvaFolio || liveResp.parsed.numeroOperacion);

    return NextResponse.json({
      ok: success,
      mode: 'transmit',
      contactedVucem: true,
      httpStatus: liveResp.httpStatus,
      latencyMs: liveResp.latencyMs,
      mnvaFolio: liveResp.parsed.mnvaFolio,
      numeroOperacion: liveResp.parsed.numeroOperacion,
      transmittedAt: success ? transmittedAt : '',
      authRejected: liveResp.parsed.authRejected,
      hasSoapFault: liveResp.parsed.hasSoapFault,
      faultCode: liveResp.parsed.faultCode,
      faultString: liveResp.parsed.faultString,
      messages: liveResp.parsed.messages,
      certSummary: pkg.certSummary,
      acuseXml: redactWssePasswordFromXml(liveResp.rawXml),
      signedRequestXml: pkg.redactedSoapXml,
    });
  } catch (err) {
    console.error('[vucem-mve POST] error:', err?.message);
    return NextResponse.json(
      { error: err?.message || 'Error interno en el servicio MVE VUCEM.' },
      { status: 500 }
    );
  }
}
