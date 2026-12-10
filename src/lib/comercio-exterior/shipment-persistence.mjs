import { embedShipmentsInNotes } from './operation-ambiente.mjs';

/**
 * Computes a strictly monotonic ISO timestamp greater than the previous updated_at
 * so two writes occurring within the same millisecond still produce distinct CAS versions.
 */
export function nextMonotonicIsoTimestamp(previousUpdatedAt = null, nowMs = Date.now()) {
  const prevMs = previousUpdatedAt ? Date.parse(previousUpdatedAt) : 0;
  const baseMs = Number.isFinite(prevMs) && prevMs >= nowMs ? prevMs + 1 : nowMs;
  return new Date(baseMs).toISOString();
}

/**
 * Optimistic-concurrency (Compare-And-Swap) writer for purchase_orders.notes shipment blocks.
 *
 * Prevents lost updates when two tabs or roles (e.g. Admin editing Emb. 1 + Admin/Manufacturer
 * editing Emb. 2) save concurrently on the same PO:
 *   1. Reads the freshest (notes, updated_at) row from Supabase.
 *   2. Calls `mergeShipments(liveNotes)` to merge ONLY the caller's target shipment into the live list.
 *   3. Executes an atomic conditional UPDATE guarded by `.eq('updated_at', expectedUpdatedAt)`
 *      (or `.is('updated_at', null)` when unset).
 *   4. If another writer modified the row between read and write (0 rows returned), automatically
 *      re-reads and re-merges up to `maxRetries` times so BOTH changes are preserved.
 */
export async function savePurchaseOrderShipmentsWithCas({
  supabase,
  poId,
  fallbackNotes = '',
  mergeShipments,
  maxRetries = 4,
}) {
  if (!supabase || !poId || typeof mergeShipments !== 'function') {
    throw new Error('Parámetros inválidos para guardar embarques con control de versión.');
  }

  let attempts = 0;

  while (attempts < maxRetries) {
    attempts += 1;

    const { data: liveRow, error: readErr } = await supabase
      .from('purchase_orders')
      .select('id, notes, updated_at')
      .eq('id', poId)
      .maybeSingle();

    if (readErr) {
      throw readErr;
    }
    if (!liveRow) {
      throw new Error('No se encontró la Orden de Compra en Supabase (verifica permisos o sesión).');
    }

    const baseNotes = liveRow.notes ?? fallbackNotes ?? '';
    const mergedResult = await mergeShipments(baseNotes, liveRow);
    const nextShipments = Array.isArray(mergedResult)
      ? mergedResult
      : mergedResult?.shipments;

    if (!Array.isArray(nextShipments)) {
      throw new Error('No se pudo construir la lista actualizada de embarques.');
    }

    const updatedNotes = embedShipmentsInNotes(baseNotes, nextShipments);
    const nextUpdatedAt = nextMonotonicIsoTimestamp(liveRow.updated_at);

    let updateQuery = supabase
      .from('purchase_orders')
      .update({
        notes: updatedNotes,
        updated_at: nextUpdatedAt,
      })
      .eq('id', poId);

    if (liveRow.updated_at) {
      updateQuery = updateQuery.eq('updated_at', liveRow.updated_at);
    } else {
      updateQuery = updateQuery.is('updated_at', null);
    }

    const { data: updatedRow, error: writeErr } = await updateQuery
      .select('id, updated_at')
      .maybeSingle();

    if (writeErr) {
      throw writeErr;
    }

    if (updatedRow) {
      return {
        updatedRow,
        updatedNotes,
        updatedAt: updatedRow.updated_at || nextUpdatedAt,
        shipments: nextShipments,
        meta: Array.isArray(mergedResult) ? {} : mergedResult,
        attempts,
      };
    }

    // 0 rows matched the CAS predicate -> another tab/user updated the row concurrently; retry with fresh read!
  }

  const conflictErr = new Error(
    'Conflicto de edición simultánea: otro usuario o pestaña guardó cambios en esta OC al mismo tiempo. Intenta guardar de nuevo.'
  );
  conflictErr.code = 'CONCURRENT_UPDATE_CONFLICT';
  throw conflictErr;
}
