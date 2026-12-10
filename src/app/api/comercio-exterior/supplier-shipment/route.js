import { NextResponse } from 'next/server';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { authorizeForeignTradeProfile } from '@/lib/comercio-exterior/api-auth.mjs';
import { executeSupplierShipmentMutation } from '@/lib/comercio-exterior/supplier-shipment-guard.mjs';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    // 1. Authenticate Supabase session
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    // 2. Authorize active supplier OR foreign-trade admin (preview mode)
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, sub_role, is_active')
      .eq('id', user.id)
      .single();

    const authz = authorizeForeignTradeProfile(profile, { allowSupplier: true });
    if (!authz.ok) {
      return NextResponse.json({ error: authz.error }, { status: authz.status });
    }

    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json(
        { error: 'Falta configuración de servicio Supabase en el servidor.' },
        { status: 500 }
      );
    }

    const adminSupabase = createSupabaseAdmin(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    // 3. Resolve supplier ownership record for supplier accounts
    let supplierId = null;
    if (authz.actorRole === 'supplier') {
      const { data: supRow, error: supErr } = await adminSupabase
        .from('suppliers')
        .select('id')
        .eq('user_id', user.id)
        .maybeSingle();
      if (supErr || !supRow?.id) {
        return NextResponse.json(
          { error: 'No se encontró un perfil de fabricante vinculado a tu cuenta.' },
          { status: 403 }
        );
      }
      supplierId = supRow.id;
    }

    let rawBody = null;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Cuerpo JSON inválido.' }, { status: 400 });
    }

    // 4. Validate strict whitelist, verify PO ownership & perform CAS merge server-side
    const result = await executeSupplierShipmentMutation({
      rawBody,
      actor: {
        role: authz.actorRole,
        userId: user.id,
        supplierId,
      },
      adminSupabase,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          code: result.code,
          ...(result.forbiddenFields ? { forbiddenFields: result.forbiddenFields } : {}),
          ...(result.lockedContainers ? { lockedContainers: result.lockedContainers } : {}),
        },
        { status: result.status || 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      shipments: result.shipments,
      activeShipment: result.activeShipment,
      updatedNotes: result.updatedNotes,
      updatedAt: result.updatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Error interno al guardar embarque del fabricante.' },
      { status: 500 }
    );
  }
}
