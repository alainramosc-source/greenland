import {
  extractShipmentsFromPO,
  mergeSupplierEditIntoDbShipments,
} from './operation-ambiente.mjs';
import { savePurchaseOrderShipmentsWithCas } from './shipment-persistence.mjs';

export const SUPPLIER_ALLOWED_SHIPMENT_FIELDS = Object.freeze([
  'shipmentId',
  'shipmentIndex',
  'shipmentLabel',
  'stage',
  'supplierAccepted',
  'supplierAcceptedAt',
  'supplierAcceptedBy',
  'invoiceNumber',
  'invoiceDate',
  'invoicePlaceOfIssue',
  'incoterm',
  'incotermPort',
  'brandName',
  'finalInvoiceTotalUsd',
  'shippedQtyByItemId',
  'shippedQtyManualOverride',
  'linkedPoIds',
  'containers',
]);

export const SUPPLIER_ALLOWED_CONTAINER_FIELDS = Object.freeze([
  'id',
  'containerNumber',
  'sealNumber',
  'type',
  'packages',
  'grossWeightKg',
  'netWeightKg',
  'cbm',
  'skuBreakdownText',
  'skuItems',
]);

export const SUPPLIER_ALLOWED_STAGES = Object.freeze([
  'po_issued',
  'in_production',
  'docs_uploaded',
]);

const ALLOWED_SHIPMENT_KEY_SET = new Set(SUPPLIER_ALLOWED_SHIPMENT_FIELDS);
const ALLOWED_CONTAINER_KEY_SET = new Set(SUPPLIER_ALLOWED_CONTAINER_FIELDS);

/**
 * Picks ONLY the strictly supplier-editable subset of a shipment object on the client
 * before sending it to `/api/comercio-exterior/supplier-shipment`.
 */
export function pickSupplierEditableShipmentPayload(shipment = {}) {
  const out = {};
  for (const key of SUPPLIER_ALLOWED_SHIPMENT_FIELDS) {
    if (shipment[key] !== undefined) {
      if (key === 'containers' && Array.isArray(shipment.containers)) {
        out.containers = shipment.containers.map((cnt) => {
          const cleanCnt = {};
          for (const cKey of SUPPLIER_ALLOWED_CONTAINER_FIELDS) {
            if (cnt && cnt[cKey] !== undefined) {
              cleanCnt[cKey] = cnt[cKey];
            }
          }
          return cleanCnt;
        });
      } else if (key === 'stage') {
        const st = String(shipment.stage || 'po_issued');
        out.stage = SUPPLIER_ALLOWED_STAGES.includes(st) ? st : 'docs_uploaded';
      } else {
        out[key] = shipment[key];
      }
    }
  }
  return out;
}

/**
 * Server-side strict whitelist validator.
 * Rejects ANY request body or shipment field outside the manufacturer's allowed scope
 * (e.g., clearanceByScope, pedimentoPaid, fundsSent, operationNumber, blNumber, freight,
 * MVE, status, total_amount_usd, raw notes) with HTTP 403 FORBIDDEN_ADMIN_FIELDS.
 */
export function validateAndSanitizeSupplierShipmentPayload(rawBody = {}) {
  if (!rawBody || typeof rawBody !== 'object') {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Payload inválido.' };
  }

  const allowedTopLevel = new Set(['action', 'poId', 'shipment', 'shipmentId']);
  const forbiddenTopLevel = Object.keys(rawBody).filter((k) => !allowedTopLevel.has(k));
  if (forbiddenTopLevel.length > 0) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_ADMIN_FIELDS',
      forbiddenFields: forbiddenTopLevel,
      error: `Campos no permitidos para fabricante: ${forbiddenTopLevel.join(', ')}`,
    };
  }

  const action = String(rawBody.action || 'upsert');
  const poId = String(rawBody.poId || '').trim();
  if (!poId) {
    return { ok: false, status: 400, code: 'MISSING_PO_ID', error: 'Falta el identificador de la OC.' };
  }

  if (action === 'delete_tab') {
    const shipmentId = String(rawBody.shipmentId || '').trim();
    if (!shipmentId) {
      return { ok: false, status: 400, code: 'MISSING_SHIPMENT_ID', error: 'Falta shipmentId a eliminar.' };
    }
    return { ok: true, action: 'delete_tab', poId, shipmentId };
  }

  if (action !== 'upsert') {
    return { ok: false, status: 400, code: 'INVALID_ACTION', error: 'Acción no permitida.' };
  }

  const rawShipment = rawBody.shipment;
  if (!rawShipment || typeof rawShipment !== 'object' || Array.isArray(rawShipment)) {
    return { ok: false, status: 400, code: 'MISSING_SHIPMENT', error: 'Falta el objeto shipment.' };
  }

  const forbiddenFields = Object.keys(rawShipment).filter(
    (k) => !ALLOWED_SHIPMENT_KEY_SET.has(k)
  );
  if (forbiddenFields.length > 0) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_ADMIN_FIELDS',
      forbiddenFields,
      error: `El fabricante no puede modificar campos internos/aduanales: ${forbiddenFields.join(', ')}`,
    };
  }

  if (rawShipment.stage !== undefined) {
    const stageStr = String(rawShipment.stage || '');
    if (!SUPPLIER_ALLOWED_STAGES.includes(stageStr)) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_STAGE',
        forbiddenFields: ['stage'],
        error: `Etapa no permitida para fabricante: ${stageStr}`,
      };
    }
  }

  if (rawShipment.containers !== undefined) {
    if (!Array.isArray(rawShipment.containers)) {
      return { ok: false, status: 400, code: 'INVALID_CONTAINERS', error: 'containers debe ser un arreglo.' };
    }
    for (const cnt of rawShipment.containers) {
      if (!cnt || typeof cnt !== 'object' || Array.isArray(cnt)) {
        return { ok: false, status: 400, code: 'INVALID_CONTAINER', error: 'Contenedor inválido.' };
      }
      const badCntKeys = Object.keys(cnt).filter((k) => !ALLOWED_CONTAINER_KEY_SET.has(k));
      if (badCntKeys.length > 0) {
        return {
          ok: false,
          status: 403,
          code: 'FORBIDDEN_ADMIN_FIELDS',
          forbiddenFields: badCntKeys.map((k) => `containers[].${k}`),
          error: `El fabricante no puede modificar campos internos de contenedor: ${badCntKeys.join(', ')}`,
        };
      }
    }
  }

  const sanitizedShipment = pickSupplierEditableShipmentPayload(rawShipment);
  if (!sanitizedShipment.shipmentId) {
    sanitizedShipment.shipmentId = 'emb-1';
  }

  return {
    ok: true,
    action: 'upsert',
    poId,
    sanitizedShipment,
  };
}

/**
 * Validates that a supplier's incoming `containers` array does NOT omit or rename any
 * container that Comercio Exterior has already assigned to a dispatch (`dispatchCode`).
 * Corrections to assigned container numbers or removals must go through Comercio Exterior.
 */
export function validateSupplierContainersAgainstAssignedDispatches(
  dbShipments = [],
  targetShipmentId = 'emb-1',
  incomingContainers = undefined
) {
  if (incomingContainers === undefined) {
    return { ok: true };
  }
  const dbTarget = (Array.isArray(dbShipments) ? dbShipments : []).find(
    (s) => s?.shipmentId === targetShipmentId
  );
  if (!dbTarget || !Array.isArray(dbTarget.containers) || dbTarget.containers.length === 0) {
    return { ok: true };
  }

  const normCnt = (v) => String(v || '').trim().toUpperCase();
  const assignedNumbers = Array.from(
    new Set(
      dbTarget.containers
        .filter((c) => normCnt(c?.containerNumber) && String(c?.dispatchCode || '').trim())
        .map((c) => normCnt(c.containerNumber))
    )
  );
  if (assignedNumbers.length === 0) {
    return { ok: true };
  }

  const incomingSet = new Set(
    (Array.isArray(incomingContainers) ? incomingContainers : [])
      .map((c) => normCnt(c?.containerNumber))
      .filter(Boolean)
  );

  const missingAssigned = assignedNumbers.filter((num) => !incomingSet.has(num));
  if (missingAssigned.length > 0) {
    return {
      ok: false,
      status: 403,
      code: 'ASSIGNED_CONTAINER_LOCKED',
      lockedContainers: missingAssigned,
      error: `No puedes eliminar ni cambiar el número de contenedor(es) ya asignados a despacho (${missingAssigned.join(', ')}). Esa corrección debe realizarse en Comercio Exterior.`,
    };
  }

  return { ok: true };
}

/**
 * Checks whether a supplier is allowed to remove a partial shipment tab.
 * Blocks removal if Admin/Foreign-Trade already populated any operational or payment data.
 */
export function canSupplierDeleteShipment(shipment = {}) {
  const clearance = shipment?.clearanceByScope || {};
  const hasAdminClearance = Object.values(clearance).some((c) =>
    Boolean(
      c?.pedimentoPaid ||
        c?.fundsSent ||
        c?.revalidated ||
        c?.proformaReviewed ||
        c?.groundDate ||
        c?.dispatchDate ||
        c?.modulationResult ||
        c?.terminalId ||
        c?.shippingLineCode
    )
  );
  const hasAdminData =
    Boolean(String(shipment?.operationNumber || '').trim()) ||
    Boolean(String(shipment?.customsBrokerRef || '').trim()) ||
    Boolean(String(shipment?.blNumber || '').trim()) ||
    Number(shipment?.oceanFreightPureUsd || 0) > 0 ||
    Number(shipment?.oceanCarrierChargesUsd || 0) > 0 ||
    Number(shipment?.insuranceUsd || 0) > 0 ||
    Boolean(String(shipment?.mve?.pedimentoNumber || '').trim()) ||
    Boolean(String(shipment?.mve?.mnvaFolio || '').trim()) ||
    hasAdminClearance;

  if (hasAdminData) {
    return {
      ok: false,
      status: 403,
      code: 'SHIPMENT_LOCKED_BY_ADMIN',
      error:
        'Este embarque ya cuenta con seguimiento aduanal o de pago; solo el administrador puede eliminarlo.',
    };
  }
  return { ok: true };
}

/**
 * Server-side authorized & CAS-protected execution of a supplier shipment mutation.
 * - Verifies PO ownership for supplier actors (`po.supplier_id === actor.supplierId`).
 * - Verifies linkedPoIds also belong to the same supplier (prevents cross-supplier PO linking).
 * - Rejects any attempt to send/modify admin fields (e.g. pedimentoPaid, clearanceByScope, etc.) with 403.
 * - Merges ONLY allowed manufacturer fields atomically with CAS retries via `mergeSupplierEditIntoDbShipments`.
 */
export async function executeSupplierShipmentMutation({
  rawBody,
  actor,
  adminSupabase,
}) {
  if (!actor || !['supplier', 'admin'].includes(actor.role)) {
    return { ok: false, status: 403, code: 'FORBIDDEN_ROLE', error: 'Rol sin permisos.' };
  }

  const parsed = validateAndSanitizeSupplierShipmentPayload(rawBody);
  if (!parsed.ok) {
    return parsed;
  }

  // 1. Load PO metadata and enforce strict supplier ownership
  const { data: poRow, error: poErr } = await adminSupabase
    .from('purchase_orders')
    .select('id, supplier_id, po_number, notes, updated_at')
    .eq('id', parsed.poId)
    .maybeSingle();

  if (poErr) {
    return { ok: false, status: 500, code: 'DB_READ_ERROR', error: poErr.message };
  }
  if (!poRow) {
    return { ok: false, status: 404, code: 'PO_NOT_FOUND', error: 'Orden de compra no encontrada.' };
  }

  if (actor.role === 'supplier') {
    if (!actor.supplierId || String(poRow.supplier_id) !== String(actor.supplierId)) {
      return {
        ok: false,
        status: 403,
        code: 'PO_OWNERSHIP_MISMATCH',
        error: 'No tienes permiso para modificar una Orden de Compra que no pertenece a tu cuenta.',
      };
    }
  }

  // 2. If supplier sends linkedPoIds, verify every linked PO also belongs to the SAME supplier
  if (
    parsed.action === 'upsert' &&
    actor.role === 'supplier' &&
    Array.isArray(parsed.sanitizedShipment.linkedPoIds) &&
    parsed.sanitizedShipment.linkedPoIds.length > 0
  ) {
    const requestedIds = Array.from(
      new Set(parsed.sanitizedShipment.linkedPoIds.map(String).filter(Boolean))
    );
    const { data: linkedRows, error: linkErr } = await adminSupabase
      .from('purchase_orders')
      .select('id, supplier_id')
      .in('id', requestedIds);
    if (linkErr) {
      return { ok: false, status: 500, code: 'DB_READ_ERROR', error: linkErr.message };
    }
    const ownedIds = new Set(
      (linkedRows || [])
        .filter((r) => String(r.supplier_id) === String(actor.supplierId))
        .map((r) => String(r.id))
    );
    const foreignIds = requestedIds.filter((id) => !ownedIds.has(id));
    if (foreignIds.length > 0) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_LINKED_PO',
        error: 'No puedes consolidar Órdenes de Compra de otro fabricante.',
      };
    }
  }

  // 3. Execute atomic CAS write merging ONLY allowed supplier fields into live DB notes
  try {
    if (parsed.action === 'delete_tab') {
      let rejection = null;
      const casRes = await savePurchaseOrderShipmentsWithCas({
        supabase: adminSupabase,
        poId: poRow.id,
        fallbackNotes: poRow.notes || '',
        mergeShipments: (liveNotes) => {
          const liveList = extractShipmentsFromPO({ ...poRow, notes: liveNotes });
          if (liveList.length <= 1) {
            rejection = {
              ok: false,
              status: 400,
              code: 'CANNOT_DELETE_LAST_SHIPMENT',
              error: 'No puedes eliminar el único embarque de la orden.',
            };
            throw new Error(rejection.error);
          }
          const target = liveList.find((s) => s.shipmentId === parsed.shipmentId);
          if (!target) {
            return { shipments: liveList, activeShipment: liveList[0] };
          }
          const delCheck = canSupplierDeleteShipment(target);
          if (!delCheck.ok) {
            rejection = delCheck;
            throw new Error(delCheck.error);
          }
          const nextList = liveList
            .filter((s) => s.shipmentId !== parsed.shipmentId)
            .map((s, idx) => ({ ...s, shipmentIndex: idx + 1 }));
          return { shipments: nextList, activeShipment: nextList[0] };
        },
      });
      return {
        ok: true,
        status: 200,
        shipments: casRes.shipments,
        activeShipment: casRes.meta?.activeShipment || casRes.shipments[0],
        updatedNotes: casRes.updatedNotes,
        updatedAt: casRes.updatedAt,
        attempts: casRes.attempts,
      };
    }

    const casRes = await savePurchaseOrderShipmentsWithCas({
      supabase: adminSupabase,
      poId: poRow.id,
      fallbackNotes: poRow.notes || '',
      mergeShipments: (liveNotes) => {
        const liveList = extractShipmentsFromPO({ ...poRow, notes: liveNotes });
        if (actor.role === 'supplier') {
          const cntCheck = validateSupplierContainersAgainstAssignedDispatches(
            liveList,
            parsed.sanitizedShipment.shipmentId,
            parsed.sanitizedShipment.containers
          );
          if (!cntCheck.ok) {
            const err = new Error(cntCheck.error);
            err.code = cntCheck.code;
            err.lockedContainers = cntCheck.lockedContainers;
            throw err;
          }
        }
        return mergeSupplierEditIntoDbShipments({
          dbShipments: liveList,
          supplierShipment: parsed.sanitizedShipment,
        });
      },
    });

    return {
      ok: true,
      status: 200,
      shipments: casRes.shipments,
      activeShipment: casRes.meta?.activeShipment || casRes.shipments[0],
      updatedNotes: casRes.updatedNotes,
      updatedAt: casRes.updatedAt,
      attempts: casRes.attempts,
    };
  } catch (err) {
    if (err?.code === 'ASSIGNED_CONTAINER_LOCKED') {
      return {
        ok: false,
        status: 403,
        code: 'ASSIGNED_CONTAINER_LOCKED',
        lockedContainers: err.lockedContainers || [],
        error: err.message,
      };
    }
    if (err?.code === 'CONCURRENT_UPDATE_CONFLICT') {
      return { ok: false, status: 409, code: err.code, error: err.message };
    }
    if (err?.message?.includes('seguimiento aduanal')) {
      return { ok: false, status: 403, code: 'SHIPMENT_LOCKED_BY_ADMIN', error: err.message };
    }
    if (err?.message?.includes('único embarque')) {
      return { ok: false, status: 400, code: 'CANNOT_DELETE_LAST_SHIPMENT', error: err.message };
    }
    return {
      ok: false,
      status: 500,
      code: 'SAVE_FAILED',
      error: err?.message || 'Error al guardar embarque.',
    };
  }
}
