import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { authorizeForeignTradeProfile } from '@/lib/comercio-exterior/api-auth.mjs';
import { parseEmailList } from '@/lib/comercio-exterior/dispatch-package.mjs';
import {
  getDefaultImporterProfile,
  extractShipmentsFromPO,
  extractSupplierContract,
  embedSupplierContractInNotes,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';
import { savePurchaseOrderShipmentsWithCas } from '@/lib/comercio-exterior/shipment-persistence.mjs';
import {
  CONTAINER_TYPES,
  areSameDestinationPort,
  normalizeDestinationPort,
  computeHytMilestones,
  buildBookingDraftFromPos,
  buildBookingExcelBuffer,
  buildBookingEmailContent,
} from '@/lib/comercio-exterior/supplier-booking.mjs';

export const runtime = 'nodejs';

const STORAGE_BUCKET = 'reception-docs';
const STORAGE_PATH = 'system/importer-fiscal-profile-v1.json';
const FROM_EMAIL = 'Greenland Comercio Exterior <pedidos@greenland-products.com.mx>';

let _resend;
function getResend() {
  if (!_resend) {
    _resend = new Resend((process.env.RESEND_API_KEY || '').trim());
  }
  return _resend;
}

function getServiceClientOrFallback(sessionClient) {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return createSupabaseAdmin(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
  }
  return sessionClient;
}

async function loadAuthoritativeImporterProfile(storageClient) {
  try {
    const { data: blob, error } = await storageClient.storage
      .from(STORAGE_BUCKET)
      .download(STORAGE_PATH);
    if (!error && blob) {
      const parsed = JSON.parse(await blob.text());
      if (parsed && typeof parsed === 'object') {
        return getDefaultImporterProfile(parsed);
      }
    }
  } catch (err) {
    console.warn('[supplier-booking] falling back to default importer profile:', err?.message);
  }
  return getDefaultImporterProfile({});
}

async function authenticateBookingActor() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: NextResponse.json({ error: 'Not authenticated.' }, { status: 401 }) };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, sub_role, is_active')
    .eq('id', user.id)
    .single();

  const authz = authorizeForeignTradeProfile(profile, { allowSupplier: true });
  if (!authz.ok) {
    return { error: NextResponse.json({ error: authz.error }, { status: authz.status }) };
  }

  const adminSupabase = getServiceClientOrFallback(supabase);
  let supplierRow = null;
  if (authz.actorRole === 'supplier') {
    const { data: sup, error: supErr } = await adminSupabase
      .from('suppliers')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();
    if (supErr || !sup?.id) {
      return {
        error: NextResponse.json(
          { error: 'No manufacturer profile linked to your account.' },
          { status: 403 }
        ),
      };
    }
    supplierRow = sup;
  }

  return {
    user,
    actorRole: authz.actorRole,
    supplierRow,
    adminSupabase,
  };
}

/**
 * GET: Returns ONLY safe Consignee & Forwarder Booking metadata for the Manufacturer Portal
 * (never exposes internal customs tariffs, signatures, notary deeds, or other suppliers).
 */
export async function GET() {
  try {
    const auth = await authenticateBookingActor();
    if (auth.error) return auth.error;

    const imp = await loadAuthoritativeImporterProfile(auth.adminSupabase);
    return NextResponse.json({
      ok: true,
      consignee: {
        name: imp.name,
        rfc: imp.rfc,
        address: imp.address,
        legalRepName: imp.legalRepName,
        phone: imp.phone,
        email: imp.email,
        brands: imp.brands || ['GREENLAND'],
      },
      shippingInstructionsConfig: imp.shippingInstructionsConfig,
    });
  } catch (err) {
    console.error('[supplier-booking GET] error:', err);
    return NextResponse.json(
      { error: err?.message || 'Unable to load booking configuration.' },
      { status: 500 }
    );
  }
}

/**
 * POST: Generates bilingual HYT Booking Form (.xlsx) and either returns it for download
 * (`action: 'download'`) or emails it directly via Resend (`action: 'send'`) using
 * recipients configured in Perfil del Importador, and logs the booking request on each PO via CAS.
 */
export async function POST(request) {
  try {
    const auth = await authenticateBookingActor();
    if (auth.error) return auth.error;

    let body = null;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
    }

    const action = String(body?.action || 'download').toLowerCase();
    if (!['download', 'send'].includes(action)) {
      return NextResponse.json({ error: 'Invalid booking action.' }, { status: 400 });
    }

    const poIds = Array.from(
      new Set((Array.isArray(body?.poIds) ? body.poIds : []).map(String).filter(Boolean))
    );
    if (poIds.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one Purchase Order for booking.' },
        { status: 400 }
      );
    }

    // 1. Load POs (WITHOUT unit_price_usd — prices are never needed for booking!)
    const { data: poRows, error: poErr } = await auth.adminSupabase
      .from('purchase_orders')
      .select(
        'id, supplier_id, po_number, destination_code, destination_port, status, notes, updated_at, items:purchase_order_items(id, product_id, quantity, container_name, departure_date, products(name, sku, description, weight_kg))'
      )
      .in('id', poIds);

    if (poErr) {
      return NextResponse.json({ error: poErr.message }, { status: 500 });
    }
    if (!poRows || poRows.length !== poIds.length) {
      return NextResponse.json(
        { error: 'One or more Purchase Orders could not be found.' },
        { status: 404 }
      );
    }

    // 2. Enforce strict ownership & single-supplier consistency
    const distinctSupplierIds = Array.from(
      new Set(poRows.map((p) => String(p.supplier_id || '')).filter(Boolean))
    );
    if (distinctSupplierIds.length !== 1) {
      return NextResponse.json(
        { error: 'All Purchase Orders in a Booking Request must belong to the same manufacturer.' },
        { status: 403 }
      );
    }

    const targetSupplierId = distinctSupplierIds[0];
    if (auth.actorRole === 'supplier' && String(auth.supplierRow?.id) !== targetSupplierId) {
      return NextResponse.json(
        { error: 'You are not authorized to book Purchase Orders belonging to another manufacturer.' },
        { status: 403 }
      );
    }

    // Load supplier & SKU mappings
    let supplier = auth.supplierRow;
    if (!supplier || String(supplier.id) !== targetSupplierId) {
      const { data: supData } = await auth.adminSupabase
        .from('suppliers')
        .select('*')
        .eq('id', targetSupplierId)
        .maybeSingle();
      supplier = supData;
    }

    const { data: skuMapRows } = await auth.adminSupabase
      .from('supplier_sku_mapping')
      .select('product_id, supplier_sku')
      .eq('supplier_id', targetSupplierId);

    // 3. Enforce SAME destination port across all selected POs
    const primaryPort = normalizeDestinationPort(poRows[0]);
    if (poRows.some((p) => !areSameDestinationPort(normalizeDestinationPort(p), primaryPort))) {
      return NextResponse.json(
        {
          error: `Cannot combine Purchase Orders with different destination ports in a single Booking Request (expected ${primaryPort}).`,
          code: 'MIXED_DESTINATION_PORTS',
        },
        { status: 400 }
      );
    }

    // 4. Load authoritative Importer Profile (consignee & forwarder email recipients)
    const imp = await loadAuthoritativeImporterProfile(auth.adminSupabase);
    const contractMeta = extractSupplierContract(supplier || {});

    // 5. Build server-verified draft & merge supplier's editable operational inputs
    const baseDraftRes = buildBookingDraftFromPos({
      selectedPos: poRows,
      supplier,
      importerProfile: imp,
      supplierSkuMappings: skuMapRows || [],
      supplierPorts: contractMeta.loadingPorts || [],
      containerType: CONTAINER_TYPES.includes(body?.containerType) ? body.containerType : '40HQ',
      readyDate: String(body?.readyDate || '').trim(),
      workingNo: String(body?.workingNo || '').trim(),
    });

    if (!baseDraftRes.ok) {
      return NextResponse.json({ error: baseDraftRes.error }, { status: 400 });
    }

    const cleanReadyDate = String(body?.readyDate || baseDraftRes.draft.readyDate || '').trim();
    const safeContainerCount = Math.max(
      1,
      Math.min(50, Math.round(Number(body?.containerCount) || baseDraftRes.draft.containerCount))
    );
    const safeContainerType = CONTAINER_TYPES.includes(body?.containerType)
      ? body.containerType
      : baseDraftRes.draft.containerType;

    const finalBooking = {
      ...baseDraftRes.draft,
      readyDate: cleanReadyDate,
      milestones: computeHytMilestones(cleanReadyDate),
      workingNo: String(body?.workingNo ?? baseDraftRes.draft.workingNo ?? '').trim().slice(0, 60),
      containerCount: safeContainerCount,
      containerType: safeContainerType,
      portOfLoading: String(body?.portOfLoading || baseDraftRes.draft.portOfLoading || 'NINGBO')
        .trim()
        .toUpperCase()
        .slice(0, 60),
      // Port of Discharge & Place of Delivery are locked to the PO's authoritative destination_port
      portOfDischarge: primaryPort,
      placeOfDelivery: primaryPort,
      shipperChineseName: String(
        body?.shipperChineseName ?? baseDraftRes.draft.shipperChineseName ?? ''
      )
        .trim()
        .slice(0, 120),
      descriptionOfGoods: String(
        body?.descriptionOfGoods || baseDraftRes.draft.descriptionOfGoods || ''
      )
        .trim()
        .slice(0, 2000),
      hsCodes: String(body?.hsCodes || baseDraftRes.draft.hsCodes || '')
        .trim()
        .slice(0, 200),
      totalCartons: Math.max(
        1,
        Math.round(Number(body?.totalCartons) || baseDraftRes.draft.totalCartons || 1)
      ),
      grossWeightKg: Math.max(
        1,
        Math.round((Number(body?.grossWeightKg) || baseDraftRes.draft.grossWeightKg || 1) * 100) /
          100
      ),
      measurementCbm: Math.max(
        0.1,
        Math.round((Number(body?.measurementCbm) || baseDraftRes.draft.measurementCbm || 1) * 100) /
          100
      ),
      noSensitiveCargoConfirmed: body?.noSensitiveCargoConfirmed !== false,
      sensitiveCargoNote: String(body?.sensitiveCargoNote || '').trim().slice(0, 400),
      specialNotes: String(body?.specialNotes || '').trim().slice(0, 600),
    };

    const { buffer, fileName } = await buildBookingExcelBuffer(finalBooking);

    // Optional: persist shipperChineseName on supplier profile if newly entered
    if (
      supplier?.id &&
      finalBooking.shipperChineseName &&
      finalBooking.shipperChineseName !== contractMeta.chineseName
    ) {
      try {
        const updatedSupplierNotes = embedSupplierContractInNotes(supplier.notes || '', {
          ...contractMeta,
          chineseName: finalBooking.shipperChineseName,
        });
        await auth.adminSupabase
          .from('suppliers')
          .update({ notes: updatedSupplierNotes })
          .eq('id', supplier.id);
      } catch (cnErr) {
        console.warn('[supplier-booking] could not cache supplier chineseName:', cnErr?.message);
      }
    }

    // Action 1: Direct Excel Download (for WeChat / offline sharing)
    if (action === 'download') {
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    // Action 2: Send Direct Email to Forwarder (CC Factory + Greenland Internal) + Persist Booking Record
    if (!(process.env.RESEND_API_KEY || '').trim()) {
      return NextResponse.json(
        {
          error:
            'RESEND_API_KEY is not configured on this server. Please use "Download Booking Excel (.xlsx)" to share via email/WeChat.',
        },
        { status: 500 }
      );
    }

    const siCfg = imp.shippingInstructionsConfig || {};
    const toList = parseEmailList(siCfg.forwarderEmail);
    if (toList.length === 0) {
      return NextResponse.json(
        {
          error:
            'No Forwarder email is configured in Importer Profile (Perfil del Importador → Sección 7). Ask Greenland Foreign Trade to add the Forwarder email.',
        },
        { status: 400 }
      );
    }

    const ccRaw = [
      ...parseEmailList(siCfg.forwarderCcEmails),
      ...parseEmailList(siCfg.internalBookingCcEmails),
      ...parseEmailList(supplier?.email),
      ...(auth.actorRole === 'supplier' ? parseEmailList(auth.user?.email) : []),
    ];
    const ccList = Array.from(new Set(ccRaw)).filter((e) => !toList.includes(e));
    const replyTo = supplier?.email || auth.user?.email || imp.email || '';

    const { subject, htmlBody, textBody } = buildBookingEmailContent(finalBooking);

    const { data: emailData, error: emailErr } = await getResend().emails.send({
      from: FROM_EMAIL,
      to: toList,
      ...(ccList.length > 0 ? { cc: ccList } : {}),
      ...(replyTo ? { replyTo } : {}),
      subject,
      html: htmlBody,
      text: textBody,
      attachments: [
        {
          filename: fileName,
          content: buffer,
        },
      ],
    });

    if (emailErr) {
      console.error('[supplier-booking] Resend error:', emailErr);
      return NextResponse.json(
        { error: emailErr.message || 'Email provider rejected the booking email.' },
        { status: 502 }
      );
    }

    const bookingRecord = {
      id: `bk-${Date.now()}`,
      requestedAt: new Date().toISOString(),
      requestedBy: auth.user.email || auth.user.id,
      requestedByRole: auth.actorRole,
      messageId: emailData?.id || null,
      fileName,
      workingNo: finalBooking.workingNo,
      readyDate: finalBooking.readyDate,
      milestones: finalBooking.milestones,
      containerCount: finalBooking.containerCount,
      containerType: finalBooking.containerType,
      portOfLoading: finalBooking.portOfLoading,
      portOfDischarge: finalBooking.portOfDischarge,
      totalCartons: finalBooking.totalCartons,
      grossWeightKg: finalBooking.grossWeightKg,
      measurementCbm: finalBooking.measurementCbm,
      poIds: finalBooking.poIds,
      poNumbers: finalBooking.poNumbers,
      sentTo: toList,
      sentCc: ccList,
      noSensitiveCargoConfirmed: finalBooking.noSensitiveCargoConfirmed,
    };

    // Persist bookingRecord onto every included PO safely via CAS (WITHOUT altering invoice/packing quantities!)
    const updatedPos = [];
    for (const poRow of poRows) {
      try {
        const casRes = await savePurchaseOrderShipmentsWithCas({
          supabase: auth.adminSupabase,
          poId: poRow.id,
          fallbackNotes: poRow.notes || '',
          mergeShipments: (liveNotes) => {
            const liveList = extractShipmentsFromPO({ ...poRow, notes: liveNotes }, supplier, imp);
            const first = liveList[0] || { shipmentId: 'emb-1', shipmentIndex: 1 };
            const existingBookings = Array.isArray(first.bookingRequests)
              ? first.bookingRequests
              : [];
            const nextFirst = {
              ...first,
              bookingRequests: [...existingBookings, bookingRecord].slice(-20),
            };
            const nextList = [nextFirst, ...liveList.slice(1)];
            return { shipments: nextList };
          },
        });
        updatedPos.push({
          poId: poRow.id,
          updatedNotes: casRes.updatedNotes,
          updatedAt: casRes.updatedAt,
        });
      } catch (casErr) {
        console.error(`[supplier-booking] CAS persist failed for PO ${poRow.id}:`, casErr);
      }
    }

    return NextResponse.json({
      ok: true,
      messageId: emailData?.id || null,
      sentTo: toList,
      sentCc: ccList,
      fileName,
      bookingRecord,
      updatedPos,
    });
  } catch (err) {
    console.error('[supplier-booking POST] fatal error:', err);
    return NextResponse.json(
      { error: err?.message || 'Unexpected error processing booking request.' },
      { status: 500 }
    );
  }
}
