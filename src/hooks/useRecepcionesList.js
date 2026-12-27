'use client';
import { todayMX } from '@/utils/formatters';
import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import * as XLSX from 'xlsx';
import {
  extractShipmentsFromPO,
  OPERATION_STAGES,
  groupShipmentsByOperation,
  matchReceptionToOperationGroup,
  buildDraftReceptionPatchForGroup,
  getDocShipmentId,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';
import { resolvePreReceptionDestination } from '@/lib/comercio-exterior/warehouse-resolver.mjs';
import { computeReceptionFreightMetrics } from '@/lib/comercio-exterior/freight-analytics.mjs';

export function normalizeSearchText(str) {
  return (str || '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function cleanAlphaNumeric(str) {
  return normalizeSearchText(str).replace(/[^a-z0-9]/gi, '');
}

// Créditos PRO por traspaso de inventario: se guardan como "recepción" con cargo
// negativo para que resten del saldo del distribuidor (ver useInventarios.js).
// No son contenedores, así que no se muestran ni se cuentan en este módulo.
const isProTransferCredit = (r) => Number(r.charge_amount) < 0;

// Bodegas de una recepción, a partir del warehouse_id de cada partida.
export function getReceptionWarehousesInfo(r, whList = []) {
  const whMap = Object.fromEntries(whList.map(w => [w.id, w.name]));
  const ids = [...new Set((r.items || []).map(i => i.warehouse_id || r.warehouse_id).filter(Boolean))];
  if (ids.length === 0 && r.warehouse_id) ids.push(r.warehouse_id);

  const fullNames = ids.map(id => whMap[id] || r.warehouse?.name || '—');
  return {
    isMulti: ids.length > 1,
    names: fullNames.map(n => n.replace(/^Bodega\s+/i, '')),
    fullName: fullNames.join(' / ') || '—',
  };
}

const STATUS_LABELS = { completed: 'Completada', draft: 'Borrador', cancelled: 'Cancelada' };

// Module-level lock prevents React StrictMode double-mount from inserting duplicate split drafts
let reconcileInFlightPromise = null;

export function useRecepcionesList() {
  const [receptions, setReceptions] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [previewReception, setPreviewReception] = useState(null);
  const [toast, setToast] = useState(null);

  const supabase = createClient();
  const router = useRouter();

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();

      if (profile?.role !== 'admin') {
        router.push('/dashboard');
        return;
      }

      const fetchAllReceptions = () =>
        supabase
          .from('container_receptions')
          .select(`
            *,
            warehouse:warehouses(id, name),
            distributor:profiles!container_receptions_distributor_id_fkey(full_name, client_number),
            po:purchase_orders(po_number, destination_code, notes, items:purchase_order_items(quantity)),
            items:container_reception_items(id, quantity, product_id, unit_origin_cost, unit_landed_cost, unit_pro_price, warehouse_id, product:products(name, sku)),
            docs:reception_documents(id, storage_path)
          `)
          .order('created_at', { ascending: false });

      // If another StrictMode mount is already reconciling drafts, await it first before querying
      if (reconcileInFlightPromise) {
        try { await reconcileInFlightPromise; } catch {}
      }

      const [{ data: whsData }, { data: distsData }, { data: initialRecsData, error }] = await Promise.all([
        supabase.from('warehouses').select('id, name, is_active').order('name'),
        supabase
          .from('profiles')
          .select('id, full_name, client_number, assigned_warehouse_id')
          .eq('role', 'distributor')
          .eq('sub_role', 'distributor_pro')
          .eq('is_active', true),
        fetchAllReceptions(),
      ]);
      if (error) throw error;

      // One-time automatic reconciliation: if a PO has 2+ distinct operations (e.g. Op49 + Op50)
      // still collapsed into 1 legacy draft row (with 0 saved items), split into 1 independent draft per Op#
      // and move each Op's reception_documents (/sh_<shipmentId>/) without copying any files in Storage.
      let recsData = initialRecsData || [];
      let didSplitAny = false;
      if (!reconcileInFlightPromise) {
        let releaseLock;
        reconcileInFlightPromise = new Promise(resolve => { releaseLock = resolve; });
        try {
          const byPo = new Map();
          for (const r of recsData) {
            if (!r.purchase_order_id || isProTransferCredit(r)) continue;
            const list = byPo.get(r.purchase_order_id) || [];
            list.push(r);
            byPo.set(r.purchase_order_id, list);
          }

          for (const [poId, poRecs] of byPo.entries()) {
            const poObj = poRecs.find(r => r.po?.notes && String(r.po.notes).includes('FT_AMBIENTE:'))?.po;
            if (!poObj) continue;
            const shipments = extractShipmentsFromPO(poObj);
            const opGroups = groupShipmentsByOperation(shipments);
            if (opGroups.length <= 1) continue;

            // Match existing receptions to their groups
            const groupRecMap = new Map();
            const matchedRecIds = new Set();
            for (const rec of poRecs) {
              const grp = matchReceptionToOperationGroup(rec, opGroups);
              if (grp && !groupRecMap.has(grp.groupKey)) {
                groupRecMap.set(grp.groupKey, rec);
                matchedRecIds.add(rec.id);
              }
            }

            // Check if there is an untagged legacy empty draft (0 items) that needs to be claimed & split
            const legacyEmptyDraft = poRecs.find(
              r => r.status === 'draft' && !matchedRecIds.has(r.id) && (r.items || []).length === 0
            );
            if (legacyEmptyDraft) {
              const firstUnmatched = opGroups.find(g => !groupRecMap.has(g.groupKey));
              if (firstUnmatched) {
                const patch = buildDraftReceptionPatchForGroup(firstUnmatched, legacyEmptyDraft.notes || '');
                await supabase
                  .from('container_receptions')
                  .update(patch)
                  .eq('id', legacyEmptyDraft.id)
                  .eq('status', 'draft');
                groupRecMap.set(firstUnmatched.groupKey, legacyEmptyDraft);
                matchedRecIds.add(legacyEmptyDraft.id);
                didSplitAny = true;
              }
            }

            // Create independent draft rows for any remaining unmatched Operation Groups (e.g. Op50)
            const templateRec = legacyEmptyDraft || poRecs[0];
            for (const grp of opGroups) {
              if (groupRecMap.has(grp.groupKey)) continue;
              if (!grp.operationNumber && !grp.containerLabel && !grp.blNumber) continue;
              const patch = buildDraftReceptionPatchForGroup(grp, '');
              const dest = resolvePreReceptionDestination({
                po: poObj,
                shipments: grp.shipments,
                warehouses: whsData || [],
                distributors: distsData || [],
              });
              const { data: created } = await supabase
                .from('container_receptions')
                .insert({
                  purchase_order_id: poId,
                  supplier_id: templateRec?.supplier_id || null,
                  warehouse_id: dest.matched ? dest.warehouseId : templateRec?.warehouse_id,
                  distributor_id: dest.matched ? dest.distributorId : (templateRec?.distributor_id || null),
                  status: 'draft',
                  created_by: user.id,
                  ...patch,
                })
                .select('id')
                .single();

              if (created?.id) {
                didSplitAny = true;
                const groupShSet = new Set(grp.shipmentIds);
                const docsToMove = poRecs
                  .flatMap(r => r.docs || [])
                  .filter(d => {
                    const docSh = getDocShipmentId(d);
                    return docSh && groupShSet.has(docSh);
                  })
                  .map(d => d.id)
                  .filter(Boolean);
                if (docsToMove.length > 0) {
                  await supabase
                    .from('reception_documents')
                    .update({ reception_id: created.id })
                    .in('id', docsToMove);
                }
              }
            }
          }

          // Backfill warehouse_id & distributor_id on blank pre-reception drafts (0 captured items)
          // whose placeholder warehouse doesn't match their PO destination_code / FT shipment city.
          // NEVER touches completed receptions or drafts with captured items.
          for (const rec of recsData) {
            if (rec.status !== 'draft' || (rec.items || []).length > 0 || !rec.po || isProTransferCredit(rec)) {
              continue;
            }
            let scopedShipments = [];
            if (rec.po.notes && String(rec.po.notes).includes('FT_AMBIENTE:')) {
              try {
                const shipments = extractShipmentsFromPO(rec.po);
                const opGroups = groupShipmentsByOperation(shipments);
                const matchedGroup = matchReceptionToOperationGroup(rec, opGroups);
                scopedShipments = matchedGroup ? matchedGroup.shipments : shipments;
              } catch {}
            }
            const dest = resolvePreReceptionDestination({
              po: rec.po,
              shipments: scopedShipments,
              warehouses: whsData || [],
              distributors: distsData || [],
            });
            if (!dest.matched) continue;
            const targetDistId = dest.distributorId || null;
            const currentDistId = rec.distributor_id || null;
            if (rec.warehouse_id !== dest.warehouseId || currentDistId !== targetDistId) {
              const { error: syncWhErr } = await supabase
                .from('container_receptions')
                .update({
                  warehouse_id: dest.warehouseId,
                  distributor_id: targetDistId,
                })
                .eq('id', rec.id)
                .eq('status', 'draft');
              if (!syncWhErr) didSplitAny = true;
            }
          }

          if (didSplitAny) {
            const { data: refreshedRecs } = await fetchAllReceptions();
            if (refreshedRecs) recsData = refreshedRecs;
          }
        } catch (reconcileErr) {
          console.warn('Multi-operation pre-reception reconciliation warning:', reconcileErr);
        } finally {
          reconcileInFlightPromise = null;
          releaseLock();
        }
      }

      setWarehouses(whsData || []);
      setReceptions((recsData || []).filter(r => !isProTransferCredit(r)));
      if (isManualRefresh) showToast('Datos actualizados');
    } catch (err) {
      console.error('Error fetching receptions:', err);
      showToast('Error al cargar datos', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Enriched list with warehouse info + live Foreign Trade pre-reception sync for draft PO vaults
  const enrichedReceptions = useMemo(() => {
    return receptions.map(r => {
      const totalUnits = (r.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0);
      let next = {
        ...r,
        _whInfo: getReceptionWarehousesInfo(r, warehouses),
        _totalUnits: totalUnits,
        _ftMeta: null,
      };

      if (r.status === 'draft' && r.po?.notes && String(r.po.notes).includes('FT_AMBIENTE:')) {
        try {
          const shipments = extractShipmentsFromPO(r.po);
          const opGroups = groupShipmentsByOperation(shipments);
          const matchedGroup = matchReceptionToOperationGroup(r, opGroups);

          // Scope enrichment STRICTLY to this reception's own Operation Group (never merge Op49 + Op50!)
          const scopedShipments = matchedGroup ? matchedGroup.shipments : shipments;
          const uniqueOps = Array.from(
            new Set(scopedShipments.map(s => String(s.operationNumber || '').trim()).filter(Boolean))
          );
          const uniqueContainers = Array.from(
            new Set(
              scopedShipments
                .flatMap(s => (s.containers || []).map(c => String(c.containerNumber || '').trim()))
                .filter(Boolean)
            )
          );
          const uniqueBls = Array.from(
            new Set(scopedShipments.map(s => String(s.blNumber || '').trim()).filter(Boolean))
          );
          const uniqueInvoices = Array.from(
            new Set(scopedShipments.map(s => String(s.invoiceNumber || '').trim()).filter(Boolean))
          );
          const uniquePedimentos = Array.from(
            new Set(scopedShipments.map(s => String(s.mve?.pedimentoNumber || '').trim()).filter(Boolean))
          );
          const primarySh = scopedShipments[0] || {};
          const stageObj = OPERATION_STAGES.find(st => st.id === primarySh.stage);
          const containerPkgs = scopedShipments.reduce(
            (sum, s) => sum + (s.containers || []).reduce((cs, c) => cs + (Number(c.packages) || 0), 0),
            0
          );
          const poOrderedUnits = (r.po.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);

          const fallbackLabel =
            uniqueContainers.join(' / ') ||
            (uniqueBls.length > 0 ? `BL ${uniqueBls[0]}` : '') ||
            (uniqueInvoices.length > 0 ? `Fact. ${uniqueInvoices[0]}` : '') ||
            `Expediente ${r.po.po_number || ''}`.trim();

          next = {
            ...next,
            operation_number: r.operation_number || uniqueOps.join(' / ') || null,
            container_label: r.container_label || fallbackLabel || null,
            bl_number: r.bl_number || uniqueBls.join(' / ') || null,
            pedimento_number: r.pedimento_number || uniquePedimentos.join(' / ') || null,
            _ftMeta: {
              isPreReception: (r.items || []).length === 0,
              stageLabel: stageObj?.label || 'En Comercio Exterior',
              containerCount: uniqueContainers.length,
              expectedUnits: containerPkgs > 0 ? containerPkgs : opGroups.length > 1 ? 0 : poOrderedUnits,
              invoiceNumbers: uniqueInvoices,
            },
          };
        } catch {
          // Keep raw draft row if PO notes cannot be parsed
        }
      }

      return next;
    });
  }, [receptions, warehouses]);

  // Overall statistics
  const stats = useMemo(() => {
    const completed = enrichedReceptions.filter(r => r.status === 'completed');
    const sum = (list, fn) => list.reduce((s, r) => s + fn(r), 0);

    return {
      totalCount: enrichedReceptions.length,
      draftsCount: enrichedReceptions.filter(r => r.status === 'draft').length,
      completedCount: completed.length,
      cancelledCount: enrichedReceptions.filter(r => r.status === 'cancelled').length,
      totalUnitsReceived: sum(completed, r => r._totalUnits),
      totalLandedValue: sum(completed, r => Number(r.total_landed_cost || 0)),
      totalChargesGenerated: sum(completed, r => Number(r.charge_amount || 0)),
    };
  }, [enrichedReceptions]);

  // Filtered receptions
  const filtered = useMemo(() => {
    return enrichedReceptions.filter(r => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;

      if (warehouseFilter === 'multibodega') {
        if (!r._whInfo.isMulti) return false;
      } else if (warehouseFilter !== 'all') {
        const matches =
          r.warehouse_id === warehouseFilter ||
          (r.items || []).some(i => i.warehouse_id === warehouseFilter);
        if (!matches) return false;
      }

      if (searchTerm && searchTerm.trim()) {
        const normQuery = normalizeSearchText(searchTerm).replace(/\s+/g, ' ').trim();
        const alphaQuery = cleanAlphaNumeric(searchTerm);

        const rawCombined = [
          r.pedimento_number,
          r.bl_number,
          r.container_label,
          r.operation_number,
          r.customs_broker_ref,
          r.distributor?.full_name,
          r.distributor?.client_number,
          r._whInfo.fullName,
          r._whInfo.isMulti ? 'multibodega' : '',
          r.po?.po_number,
          r.notes,
          ...(r.items || []).flatMap(i => [i.product?.name, i.product?.sku]),
        ].filter(Boolean).join(' ');
        const normCombined = normalizeSearchText(rawCombined).replace(/\s+/g, ' ');
        const alphaCombined = cleanAlphaNumeric(rawCombined);

        // 1. Texto normal  2. Ignorando espacios/guiones (pedimentos, contenedores)
        // 3. Cada palabra por separado
        const matches =
          normCombined.includes(normQuery) ||
          (alphaQuery && alphaCombined.includes(alphaQuery)) ||
          normQuery.split(' ').filter(Boolean).every(token => {
            const alphaToken = cleanAlphaNumeric(token);
            return normCombined.includes(token) || (alphaToken && alphaCombined.includes(alphaToken));
          });

        if (!matches) return false;
      }

      return true;
    });
  }, [enrichedReceptions, statusFilter, warehouseFilter, searchTerm]);

  // Excel export
  const exportToExcel = () => {
    try {
      const rows = filtered.map(r => {
        const fm = computeReceptionFreightMetrics(r);
        return {
          'Operación': r.operation_number || 'S/N',
          'Contenedor / Contenedores': r.container_label || 'Sin etiqueta',
          '# Contenedores': fm.containerCount,
          'PO Principal': r.po?.po_number || '',
          'Bodega de Destino': r._whInfo.fullName,
          'Tipo Destino': r._whInfo.isMulti ? 'MULTIBODEGA' : 'Unitaria',
          'Distribuidor PRO': r.distributor
            ? `${r.distributor.full_name} (${r.distributor.client_number || ''})`
            : 'Stock Propio (Saltillo)',
          'Fecha Recepción': r.reception_date || '',
          'Pedimento': r.pedimento_number || '',
          'BL / Guía': r.bl_number || '',
          'Ref. Aduanal': r.customs_broker_ref || '',
          'Partidas (SKUs)': (r.items || []).length,
          'Total Piezas': r._totalUnits,
          'Flete Marítimo Puro (USD)': fm.freightMaritimeUsd,
          'Flete Marítimo / Contenedor (USD)': fm.freightPerContainerUsd,
          'Cargos Naviera / Forwarder (USD)': fm.shippingLineChargesUsd,
          'Seguro de Mercancía (USD)': fm.cargoInsuranceUsd,
          'Total Marítimo / Contenedor (USD)': fm.totalMaritimePerContainerUsd,
          'TC Flete': fm.exchangeRateFreight,
          'Flete Nacional SIN IVA (MXN)': fm.freightNationalMxn,
          'Flete Nacional / Contenedor (MXN)': fm.freightNationalPerContainerMxn,
          'Costo Origen (MXN)': Number(r.total_origin_cost || 0),
          'Costos Adicionales Landed (MXN)': Number(r.total_additional_costs || 0),
          'Costo Landed Total (MXN)': Number(r.total_landed_cost || 0),
          'Cargo Generado PRO (MXN)': Number(r.charge_amount || 0),
          'Estatus': STATUS_LABELS[r.status] || 'Cancelada',
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Recepciones');
      XLSX.writeFile(wb, `Recepciones_Contenedores_${todayMX()}.xlsx`);
      showToast('Reporte de recepciones exportado exitosamente');
    } catch (err) {
      console.error('Error exporting to excel:', err);
      showToast('Error al exportar reporte', 'error');
    }
  };

  return {
    receptions: enrichedReceptions,
    filtered,
    warehouses: warehouses.filter(w => w.is_active),
    loading,
    refreshing,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    warehouseFilter,
    setWarehouseFilter,
    previewReception,
    setPreviewReception,
    stats,
    toast,
    refreshData: () => fetchData(true),
    exportToExcel,
  };
}
