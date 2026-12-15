import { NextResponse } from 'next/server';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { authorizeForeignTradeProfile } from '@/lib/comercio-exterior/api-auth.mjs';
import { getDefaultImporterProfile } from '@/lib/comercio-exterior/operation-ambiente.mjs';

export const runtime = 'nodejs';

const STORAGE_BUCKET = 'reception-docs';
const STORAGE_PATH = 'system/importer-fiscal-profile-v1.json';
const MAX_PROFILE_BYTES = 10 * 1024 * 1024; // 10 MB cap (plenty for letterhead + signature PNG/JPEG)

async function authorizeAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: NextResponse.json({ error: 'No autenticado.' }, { status: 401 }) };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, sub_role, is_active')
    .eq('id', user.id)
    .single();

  const authz = authorizeForeignTradeProfile(profile, { allowSupplier: false });
  if (!authz.ok) {
    return { error: NextResponse.json({ error: authz.error }, { status: authz.status }) };
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return {
      error: NextResponse.json(
        { error: 'Falta configuración de Supabase en el servidor.' },
        { status: 500 }
      ),
    };
  }

  // Use service role when configured (production), or fall back seamlessly to the authenticated admin's session client (localhost)
  const storageClient = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createSupabaseAdmin(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      )
    : supabase;
  return { user, storageClient };
}

export async function GET() {
  try {
    const auth = await authorizeAdmin();
    if (auth.error) return auth.error;

    const { data: blob, error } = await auth.storageClient.storage
      .from(STORAGE_BUCKET)
      .download(STORAGE_PATH);

    if (error || !blob) {
      return NextResponse.json({ ok: true, profile: null });
    }

    const rawText = await blob.text();
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') {
      return NextResponse.json({ ok: true, profile: null });
    }

    return NextResponse.json({
      ok: true,
      profile: getDefaultImporterProfile(parsed),
    });
  } catch (err) {
    console.error('[importer-profile GET] error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al leer perfil del importador' },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const auth = await authorizeAdmin();
    if (auth.error) return auth.error;

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_PROFILE_BYTES) {
      return NextResponse.json(
        { error: 'El perfil con imágenes excede el límite de 10 MB.' },
        { status: 413 }
      );
    }

    let payload = null;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
    }

    const rawProfile = payload?.profile && typeof payload.profile === 'object' ? payload.profile : payload;
    if (!rawProfile || typeof rawProfile !== 'object') {
      return NextResponse.json({ error: 'Perfil inválido.' }, { status: 400 });
    }

    const merged = getDefaultImporterProfile(rawProfile);
    const serialized = JSON.stringify({
      ...merged,
      updatedAt: new Date().toISOString(),
      updatedBy: auth.user.id,
    });
    const buf = Buffer.from(serialized, 'utf8');

    let { error: uploadErr } = await auth.storageClient.storage
      .from(STORAGE_BUCKET)
      .upload(STORAGE_PATH, buf, {
        contentType: 'application/json',
        upsert: true,
        cacheControl: '0',
      });

    // Fallback MIME if bucket restricts application/json
    if (uploadErr && /mime/i.test(String(uploadErr.message || ''))) {
      const retry = await auth.storageClient.storage
        .from(STORAGE_BUCKET)
        .upload(STORAGE_PATH, buf, {
          contentType: 'application/octet-stream',
          upsert: true,
          cacheControl: '0',
        });
      uploadErr = retry.error;
    }

    if (uploadErr) {
      return NextResponse.json(
        { error: uploadErr.message || 'No se pudo guardar el perfil en Supabase Storage' },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, profile: merged });
  } catch (err) {
    console.error('[importer-profile POST] error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al guardar perfil del importador' },
      { status: 500 }
    );
  }
}
