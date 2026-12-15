import { NextResponse } from 'next/server';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { authorizeForeignTradeProfile } from '@/lib/comercio-exterior/api-auth.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

const STORAGE_BUCKET = 'reception-docs';
const STORAGE_PATH = 'system/costing-scenarios-v1.json';
const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024; // 10 MB cap
const MAX_SCENARIOS = 150;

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
    .select('role, sub_role, is_active, full_name')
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

  const storageClient = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createSupabaseAdmin(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      )
    : supabase;

  return {
    user,
    authorName: profile?.full_name || user.email || 'Admin',
    storageClient,
  };
}

function mergeScenariosById(existing = [], incoming = []) {
  const byId = new Map();
  for (const item of existing) {
    if (item && typeof item === 'object' && item.id) {
      byId.set(String(item.id), item);
    }
  }
  for (const item of incoming) {
    if (!item || typeof item !== 'object' || !item.id) continue;
    const key = String(item.id);
    const prev = byId.get(key);
    if (!prev) {
      byId.set(key, item);
      continue;
    }
    const prevTs = Date.parse(prev.updatedAt || '') || 0;
    const nextTs = Date.parse(item.updatedAt || '') || 0;
    if (nextTs >= prevTs) {
      byId.set(key, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0))
    .slice(0, MAX_SCENARIOS);
}

async function readCloudScenarios(storageClient) {
  const { data: blob, error } = await storageClient.storage
    .from(STORAGE_BUCKET)
    .download(STORAGE_PATH);
  if (error || !blob) return [];
  try {
    const parsed = JSON.parse(await blob.text());
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.scenarios)) return parsed.scenarios;
    return [];
  } catch {
    return [];
  }
}

async function writeCloudScenarios(storageClient, scenarios, updatedBy) {
  const serialized = JSON.stringify({
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy,
    scenarios,
  });
  const buf = Buffer.from(serialized, 'utf8');

  let { error: uploadErr } = await storageClient.storage
    .from(STORAGE_BUCKET)
    .upload(STORAGE_PATH, buf, {
      contentType: 'application/json',
      upsert: true,
      cacheControl: '0',
    });

  if (uploadErr && /mime/i.test(String(uploadErr.message || ''))) {
    const retry = await storageClient.storage
      .from(STORAGE_BUCKET)
      .upload(STORAGE_PATH, buf, {
        contentType: 'application/octet-stream',
        upsert: true,
        cacheControl: '0',
      });
    uploadErr = retry.error;
  }

  if (uploadErr) {
    throw new Error(uploadErr.message || 'No se pudieron guardar los ejercicios en Supabase Storage');
  }
}

export async function GET() {
  try {
    const auth = await authorizeAdmin();
    if (auth.error) return auth.error;

    const scenarios = await readCloudScenarios(auth.storageClient);
    return NextResponse.json({ ok: true, scenarios }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[costing-scenarios GET] error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al leer ejercicios guardados' },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const auth = await authorizeAdmin();
    if (auth.error) return auth.error;

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_PAYLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Los ejercicios exceden el límite de 10 MB.' },
        { status: 413 }
      );
    }

    let payload = null;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
    }

    const action = String(payload?.action || 'upsert');
    const existing = await readCloudScenarios(auth.storageClient);
    let nextScenarios = existing;

    if (action === 'delete') {
      const targetId = String(payload?.scenarioId || '').trim();
      if (!targetId) {
        return NextResponse.json({ error: 'Falta scenarioId.' }, { status: 400 });
      }
      nextScenarios = existing.filter((s) => String(s?.id) !== targetId);
    } else if (action === 'merge') {
      const incoming = Array.isArray(payload?.scenarios) ? payload.scenarios : [];
      const stamped = incoming
        .filter((s) => s && typeof s === 'object' && s.id)
        .map((s) => ({
          ...s,
          savedBy: s.savedBy || auth.authorName,
          updatedAt: s.updatedAt || new Date().toISOString(),
        }));
      nextScenarios = mergeScenariosById(existing, stamped);
    } else {
      const scenario = payload?.scenario;
      if (!scenario || typeof scenario !== 'object' || !scenario.id) {
        return NextResponse.json({ error: 'Ejercicio inválido.' }, { status: 400 });
      }
      const stamped = {
        ...scenario,
        savedBy: auth.authorName,
        updatedAt: new Date().toISOString(),
      };
      // Explicit upsert always wins for this scenario.id
      nextScenarios = [
        stamped,
        ...existing.filter((s) => String(s?.id) !== String(stamped.id)),
      ].slice(0, MAX_SCENARIOS);
    }

    await writeCloudScenarios(auth.storageClient, nextScenarios, auth.user.id);
    return NextResponse.json({ ok: true, scenarios: nextScenarios }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[costing-scenarios POST] error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al guardar ejercicios' },
      { status: 500 }
    );
  }
}
