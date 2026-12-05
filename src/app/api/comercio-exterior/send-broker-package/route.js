import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createClient } from '@/utils/supabase/server';
import { parseEmailList } from '@/lib/comercio-exterior/dispatch-package.mjs';

let _resend;
function getResend() {
  if (!_resend) {
    _resend = new Resend((process.env.RESEND_API_KEY || '').trim());
  }
  return _resend;
}

const FROM_EMAIL = 'Greenland Comercio Exterior <pedidos@greenland-products.com.mx>';
const MAX_TOTAL_BYTES = 24 * 1024 * 1024; // 24 MB safe ceiling below Resend 40 MB limit

export async function POST(request) {
  try {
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
    if (
      !profile?.is_active ||
      profile.role !== 'admin' ||
      !['super_admin', 'accountant'].includes(profile.sub_role)
    ) {
      return NextResponse.json({ error: 'Sin permisos de Comercio Exterior.' }, { status: 403 });
    }

    if (!(process.env.RESEND_API_KEY || '').trim()) {
      return NextResponse.json(
        { error: 'RESEND_API_KEY no está configurada en el servidor. Usa "Abrir Borrador en Outlook (.eml)".' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const toList = parseEmailList(Array.isArray(body.to) ? body.to.join(',') : body.to);
    const ccList = parseEmailList(Array.isArray(body.cc) ? body.cc.join(',') : body.cc).filter(
      (e) => !toList.includes(e)
    );
    const replyTo = String(body.replyTo || user.email || '').trim();
    const subject = String(body.subject || '').trim();
    const htmlBody = String(body.htmlBody || '').trim();
    const textBody = String(body.textBody || '').trim();

    if (toList.length === 0) {
      return NextResponse.json(
        { error: 'Captura al menos un correo destinatario válido en "Para".' },
        { status: 400 }
      );
    }
    if (!subject) {
      return NextResponse.json({ error: 'El asunto del correo es obligatorio.' }, { status: 400 });
    }

    const attachments = [];
    let totalBytes = 0;

    // 1. Generated PDF customs letters sent from client as base64
    for (const letter of Array.isArray(body.generatedLetters) ? body.generatedLetters : []) {
      if (!letter?.base64 || !letter?.fileName) continue;
      const buf = Buffer.from(String(letter.base64), 'base64');
      totalBytes += buf.length;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return NextResponse.json(
          { error: 'Los adjuntos superan el límite de 24 MB. Desmarca algún archivo pesado o usa el borrador .eml.' },
          { status: 413 }
        );
      }
      attachments.push({
        filename: String(letter.fileName),
        content: buf,
      });
    }

    // 2. Vault documents fetched server-side from Supabase Storage (reception-docs)
    for (const vdoc of Array.isArray(body.vaultDocs) ? body.vaultDocs : []) {
      if (!vdoc?.storagePath) continue;
      const { data: blob, error: dlErr } = await supabase.storage
        .from('reception-docs')
        .download(vdoc.storagePath);
      if (dlErr || !blob) {
        console.warn('Could not download vault doc for broker email:', vdoc.storagePath, dlErr);
        continue;
      }
      const arrBuf = await blob.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      totalBytes += buf.length;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return NextResponse.json(
          { error: 'Los adjuntos superan el límite de 24 MB. Desmarca algún archivo pesado o usa el borrador .eml.' },
          { status: 413 }
        );
      }
      attachments.push({
        filename: String(vdoc.fileName || vdoc.storagePath.split('/').pop() || 'documento.pdf'),
        content: buf,
      });
    }

    const { data, error } = await getResend().emails.send({
      from: FROM_EMAIL,
      to: toList,
      ...(ccList.length > 0 ? { cc: ccList } : {}),
      ...(replyTo ? { replyTo } : {}),
      subject,
      html: htmlBody || `<pre>${textBody}</pre>`,
      text: textBody,
      attachments,
    });

    if (error) {
      console.error('Resend broker package error:', error);
      return NextResponse.json(
        { error: error.message || 'Resend rechazó el envío del correo.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      messageId: data?.id || null,
      sentTo: toList,
      sentCc: ccList,
      attachmentCount: attachments.length,
    });
  } catch (err) {
    console.error('send-broker-package fatal error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error inesperado al enviar paquete al agente aduanal.' },
      { status: 500 }
    );
  }
}
