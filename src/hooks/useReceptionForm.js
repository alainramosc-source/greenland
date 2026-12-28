import { todayMX } from '@/utils/formatters';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { Html5Qrcode } from 'html5-qrcode';
import {
  buildDynamicInlandTariffs,
  computeInlandFiscalSummary,
} from '@/lib/comercio-exterior/inland-freight.mjs';
import {
  computeFreightLegPayable,
  sumFreightLegsSinIva,
  sumFreightLegsPayable,
  stripFreightLegsTag,
  parseFreightLegsFromNotes,
  embedFreightLegsInNotes,
  createDefaultFreightLegs,
  buildFreightLegServiceOrderPayload,
  reconcileFreightLegsWithServiceOrders,
} from '@/lib/comercio-exterior/freight-legs.mjs';
import {
  resolveWarehouseIdFromCode,
  resolvePreReceptionDestination,
  detectMultiProBillingConflict,
} from '@/lib/comercio-exterior/warehouse-resolver.mjs';
import {
  extractShipmentsFromPO,
  groupShipmentsByOperation,
  matchReceptionToOperationGroup,
  extractShipmentIdFromReceptionNotes,
  embedShipmentIdInReceptionNotes,
  extractSkuQtyMapFromContainers,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';

export const cleanOperationNumber = (rawOp) => {
  if (!rawOp) return '';
  const val = rawOp.trim();
  if (/^op/i.test(val)) return val.replace(/^(op\s*)+/i, 'Op');
  return `Op${val}`;
};

export const isUserAuthorizedToEdit = (email, name) => {
  const e = (email || '').toLowerCase().trim();
  const n = (name || '').toLowerCase().trim();
  return (
    e === 'alain.ramosc@gmail.com' ||
    e === 'alain.ramos@greenland-products.com.mx' ||
    e.includes('alain.ramos') ||
    n.includes('alain ramos')
  );
};

export const getWarehouseFromCode = (code, warehousesList = []) =>
  resolveWarehouseIdFromCode(code, warehousesList);

// Etiquetas técnicas que versiones anteriores guardaban dentro de las notas.
// Ya no se usan (la bodega vive en container_reception_items.warehouse_id).
const stripTechnicalTags = (notes) =>
  stripFreightLegsTag(
    (notes || '')
      .replace(/\[ITEM_WAREHOUSES:[^\]]*\]/g, '')
      .replace(/\[BODEGAS:[^\]]*\]/g, '')
      .replace(/\[Full - POs vinculadas:[^\]]*\]/g, '')
      .replace(/\[FT_SHIPMENT:[^\]]*\]/g, '')
  ).trim();

// Scopes PO items strictly to the SKUs & quantities shipped in a matched Operation Group (e.g. Op49 only, not Op50).
// Falls back to the full poItems list when the shipment has no container SKU breakdown captured yet.
const scopeItemsToOperationGroup = (poItems = [], matchedGroup = null) => {
  if (!matchedGroup || !Array.isArray(matchedGroup.shipments) || matchedGroup.shipments.length === 0) {
    return poItems;
  }
  const skuQtyMap = {};
  for (const sh of matchedGroup.shipments) {
    const shMap = extractSkuQtyMapFromContainers(sh.containers || [], poItems);
    for (const [sku, qty] of Object.entries(shMap || {})) {
      const k = String(sku || '').trim().toUpperCase();
      if (k && Number(qty) > 0) {
        skuQtyMap[k] = (skuQtyMap[k] || 0) + Number(qty);
      }
    }
  }
  if (Object.keys(skuQtyMap).length === 0) return poItems;

  const remainingBySku = { ...skuQtyMap };
  const scoped = [];
  for (const item of poItems) {
    const skuKey = String(item.sku || '').trim().toUpperCase();
    const avail = Number(remainingBySku[skuKey] || 0);
    if (avail <= 0) continue;
    const take = Math.min(avail, Number(item.quantity) || avail);
    if (take > 0) {
      scoped.push({ ...item, quantity: take });
      remainingBySku[skuKey] = avail - take;
    }
  }
  return scoped.length > 0 ? scoped : poItems;
};

const toNum = (v) => Number(v) || 0;
const today = () => todayMX();

export function useReceptionForm() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('id');
  const poParam = searchParams.get('po');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Catalogs
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [distributors, setDistributors] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [serviceSuppliers, setServiceSuppliers] = useState([]);

  // User
  const [userId, setUserId] = useState(null);
  const [userEmail, setUserEmail] = useState('');
  const [userName, setUserName] = useState('');

  // Form State
  const [form, setForm] = useState({
    supplier_id: '',
    purchase_order_id: '', // PO Principal
    warehouse_id: '', // Bodega Principal / Predeterminada
    distributor_id: '',
    reception_date: today(),
    container_label: '',
    pedimento_number: '',
    bl_number: '',
    operation_number: '',
    customs_broker_ref: '',
    freight_maritime: '',
    shipping_line_charges: '',
    cargo_insurance: '',
    freight_national: '',
    freight_order_tax_mode: editId ? 'sin_iva' : 'with_iva', // 'with_iva' (+16% = 1.16, GLO Servicio Logístico) | 'net_with_ret' (+16% -4% = 1.12) | 'sin_iva' (1.00)
    freight_external: false, // true = transportista externo/no frecuente: no se genera orden de flete
    freight_external_carrier: '',
    import_taxes: '',
    port_handling: '',
    customs_broker: '',
    other_costs: '',
    other_costs_description: '',
    exchange_rate_goods: '',
    exchange_rate_freight: '',
    notes: '',
    status: 'draft',
  });

  // Multi-PO State: [{ id, po_number, supplier_id, supplier_name, destination_warehouse_id, is_final }]
  const [linkedPOs, setLinkedPOs] = useState([]);
  // Multi-leg national freight (2+ GLO trips in one reception, e.g., Full -00 + Sencillo -01)
  const [freightLegs, setFreightLegs] = useState([]);
  const [items, setItems] = useState([]); // [{ id, product_id, name, sku, quantity, warehouse_id, purchase_order_id, po_number, unit_origin_cost, unit_pro_price }]
  const [loadingPoItems, setLoadingPoItems] = useState(false);
  const [poLoadFeedback, setPoLoadFeedback] = useState(null);
  const [isFinalReception, setIsFinalReception] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [receptionId, setReceptionId] = useState(editId);
  const pendingReceptionIdRef = useRef(editId);
  const receptionWriteRef = useRef(false);
  const ftShipmentIdRef = useRef(null);
  const [documents, setDocuments] = useState([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Barcode / Scanner
  const [entryMode, setEntryMode] = useState('manual'); // 'manual' | 'scan'
  const [showReceptionScanner, setShowReceptionScanner] = useState(false);
  const [scanFeedback, setScanFeedback] = useState(null);
  const receptionScannerRef = useRef(null);
  const receptionScannerStoppingRef = useRef(false);
  const scanSearchRef = useRef(null);
  const lastScanKeystrokeRef = useRef(0);
  const scanBarcodeBufferRef = useRef('');

  useEffect(() => {
    fetchData();
    return () => {
      if (receptionScannerRef.current) {
        try {
          receptionScannerRef.current.stop();
        } catch {}
      }
    };
  }, []);

  const toLinkedPO = (po, destinationWarehouseId = po.destination_warehouse_id) => ({
    id: po.id,
    po_number: po.po_number,
    supplier_id: po.supplier_id,
    supplier_name: po.supplier_name || suppliers.find(s => s.id === po.supplier_id)?.short_name || 'Sin proveedor',
    destination_warehouse_id: destinationWarehouseId,
    is_final: false,
  });

  const fetchData = async () => {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      router.push('/login');
      return;
    }
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, full_name, email')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'admin') {
      router.push('/dashboard');
      return;
    }

    setUserId(user.id);
    setUserEmail(user.email || profile?.email || '');
    setUserName(profile?.full_name || '');

    const [productsRes, warehousesRes, distributorsRes, suppliersRes, posRes] = await Promise.all([
      supabase.from('products').select('id, name, sku, price').eq('is_active', true).order('sku'),
      supabase.from('warehouses').select('*').eq('is_active', true).order('name'),
      supabase.from('profiles').select('id, full_name, client_number, assigned_warehouse_id').eq('role', 'distributor').eq('sub_role', 'distributor_pro').eq('is_active', true).order('full_name'),
      supabase.from('suppliers').select('id, name, company_name, short_name, type, service_types, notes, is_active').order('short_name'),
      supabase.from('purchase_orders').select('id, po_number, status, supplier_id, destination_code').in('status', ['draft', 'sent', 'partially_received']).order('created_at', { ascending: false }),
    ]);
    if (posRes.error) console.error('PO fetch error:', posRes.error);

    const allWarehouses = warehousesRes.data || [];
    const allSuppliers = suppliersRes.data || [];
    setProducts(productsRes.data || []);
    setWarehouses(allWarehouses);
    setDistributors(distributorsRes.data || []);
    const activeSuppliers = allSuppliers.filter(s => s.is_active);
    setSuppliers(activeSuppliers);
    setServiceSuppliers(activeSuppliers.filter(s => !s.type || s.type === 'service'));

    const supplierMap = Object.fromEntries(allSuppliers.map(s => [s.id, s.short_name]));
    const enrichPO = (po) => ({
      ...po,
      supplier_name: supplierMap[po.supplier_id] || 'Sin proveedor',
      destination_warehouse_id: getWarehouseFromCode(po.destination_code, allWarehouses),
    });
    const posList = (posRes.data || []).map(enrichPO);

    // If editing, load existing data
    if (editId) {
      const { data: reception } = await supabase
        .from('container_receptions')
        .select('*')
        .eq('id', editId)
        .single();

      if (reception) {
        const resolvedLinkedPOs = [];
        if (reception.purchase_order_id) {
          let matchedPo = posList.find(p => p.id === reception.purchase_order_id);
          if (!matchedPo) {
            // PO ya cerrada: no viene en la lista de POs activas
            const { data: singlePo } = await supabase
              .from('purchase_orders')
              .select('id, po_number, status, supplier_id, destination_code, notes')
              .eq('id', reception.purchase_order_id)
              .single();
            if (singlePo) {
              matchedPo = enrichPO(singlePo);
              posList.push(matchedPo);
            }
          }
          if (matchedPo) resolvedLinkedPOs.push(toLinkedPO(matchedPo));
        }

        if (reception.linked_purchase_orders?.length) {
          const { data: savedPOs, error: savedPOError } = await supabase.from('purchase_orders')
            .select('id, po_number, status, supplier_id, destination_code, notes')
            .in('id', reception.linked_purchase_orders.map(po => po.id));
          if (savedPOError) throw savedPOError;
          const enriched = (savedPOs || []).map(enrichPO);
          enriched.forEach(po => { if (!posList.some(p => p.id === po.id)) posList.push(po); });
          resolvedLinkedPOs.length = 0;
          reception.linked_purchase_orders.forEach(link => {
            resolvedLinkedPOs.push({
              ...toLinkedPO(enriched.find(po => po.id === link.id) || link),
              is_final: !!link.is_final,
            });
          });
        }
        if (resolvedLinkedPOs.length > 0) setLinkedPOs(resolvedLinkedPOs);

        ftShipmentIdRef.current = extractShipmentIdFromReceptionNotes(reception.notes);

        setForm({
          supplier_id: reception.supplier_id || '',
          purchase_order_id: reception.purchase_order_id || '',
          warehouse_id: reception.warehouse_id || '',
          distributor_id: reception.distributor_id || '',
          reception_date: reception.reception_date || today(),
          container_label: reception.container_label || '',
          pedimento_number: reception.pedimento_number || '',
          bl_number: reception.bl_number || '',
          operation_number: reception.operation_number || '',
          customs_broker_ref: reception.customs_broker_ref || '',
          freight_maritime: reception.freight_maritime || '',
          shipping_line_charges: reception.shipping_line_charges || '',
          cargo_insurance: reception.cargo_insurance || '',
          freight_national: reception.freight_national || '',
          freight_order_tax_mode: reception.status === 'completed' ? 'sin_iva' : 'with_iva',
          freight_external: !!reception.freight_external,
          freight_external_carrier: reception.freight_external_carrier || '',
          import_taxes: reception.import_taxes || '',
          port_handling: reception.port_handling || '',
          customs_broker: reception.customs_broker || '',
          other_costs: reception.other_costs || '',
          other_costs_description: reception.other_costs_description || '',
          exchange_rate_goods: reception.exchange_rate_goods || '',
          exchange_rate_freight: reception.exchange_rate_freight || '',
          notes: stripTechnicalTags(reception.notes),
          status: reception.status,
        });

        const [{ data: existingItems }, { data: existingDocs }, { data: existingServiceOrders }] = await Promise.all([
          supabase.from('container_reception_items').select('*, product:products(name, sku)').eq('reception_id', editId),
          supabase.from('reception_documents').select('*').eq('reception_id', editId).order('created_at'),
          supabase
            .from('service_orders')
            .select('id, description, agreed_amount, created_at')
            .eq('reception_id', editId)
            .order('created_at', { ascending: true }),
        ]);

        const parsedLegs = parseFreightLegsFromNotes(reception.notes);
        const reconciledLegs = reconcileFreightLegsWithServiceOrders(parsedLegs, existingServiceOrders || []);
        if (reconciledLegs.length >= 2) {
          setFreightLegs(reconciledLegs);
        }

        if ((existingItems || []).length > 0) {
          // NEVER overwrite or touch already-captured items!
          setItems((existingItems || []).map(i => ({
            id: i.id,
            product_id: i.product_id,
            name: i.product?.name,
            sku: i.product?.sku,
            quantity: i.quantity,
            warehouse_id: i.warehouse_id || reception.warehouse_id || '',
            purchase_order_id: i.purchase_order_id || reception.purchase_order_id || null,
            unit_origin_cost: i.unit_origin_cost || '',
            unit_pro_price: i.unit_pro_price || '',
          })));
        } else if (reception.status === 'draft' && resolvedLinkedPOs.length > 0) {
          // Draft pre-reception created from Foreign Trade with 0 saved items:
          // Auto-preload items scoped STRICTLY to this reception's matched Operation Group (e.g. Op49 only, NOT Op50)
          // WITHOUT touching any header/cost/doc field already captured!
          const poIdsToLoad = resolvedLinkedPOs.map(p => p.id);
          let matchedOpGroup = null;
          let resolvedDraftWarehouseId = reception.warehouse_id || '';
          try {
            const { data: hostPoRow } = await supabase
              .from('purchase_orders')
              .select('id, destination_code, notes')
              .eq('id', resolvedLinkedPOs[0].id)
              .maybeSingle();
            let scopedShipments = [];
            if (hostPoRow?.notes && String(hostPoRow.notes).includes('FT_AMBIENTE:')) {
              const ftShipments = extractShipmentsFromPO(hostPoRow);
              const opGroups = groupShipmentsByOperation(ftShipments);
              matchedOpGroup = matchReceptionToOperationGroup(reception, opGroups);
              if (matchedOpGroup && !ftShipmentIdRef.current) {
                ftShipmentIdRef.current = matchedOpGroup.primaryShipmentId;
              }
              scopedShipments = matchedOpGroup ? matchedOpGroup.shipments : ftShipments;
              const extraConsolidatedIds = Array.from(
                new Set(
                  scopedShipments
                    .flatMap(sh => Array.isArray(sh.linkedPoIds) ? sh.linkedPoIds : [])
                    .map(String)
                    .filter(id => id && !poIdsToLoad.map(String).includes(id))
                )
              );
              if (extraConsolidatedIds.length > 0) {
                const { data: extraPoRows } = await supabase
                  .from('purchase_orders')
                  .select('id, po_number, status, supplier_id, destination_code')
                  .in('id', extraConsolidatedIds);
                for (const epo of (extraPoRows || []).map(enrichPO)) {
                  if (!posList.some(p => p.id === epo.id)) posList.push(epo);
                  resolvedLinkedPOs.push(toLinkedPO(epo));
                  poIdsToLoad.push(epo.id);
                }
                setLinkedPOs([...resolvedLinkedPOs]);
              }
            }

            // Ensure blank pre-reception drafts open with their PO's real destination warehouse & PRO
            const dest = resolvePreReceptionDestination({
              po: hostPoRow,
              shipments: scopedShipments,
              warehouses: allWarehouses,
              distributors: distributorsRes.data || [],
            });
            if (dest.matched) {
              resolvedDraftWarehouseId = dest.warehouseId;
              setForm(f => ({
                ...f,
                warehouse_id: dest.warehouseId,
                distributor_id: dest.distributorId || '',
              }));
            }
          } catch {
            // Best-effort Multi-PO / Operation Group detection
          }

          const rawPreloadedItems = [];
          const fallbackAllItems = [];
          for (const pid of poIdsToLoad) {
            try {
              const { items: fetchedPoItems, allItems: fetchedAllItems } = await fetchPOItems(
                pid,
                resolvedDraftWarehouseId,
                allWarehouses,
                { productsCatalog: productsRes.data || [] }
              );
              rawPreloadedItems.push(...fetchedPoItems);
              fallbackAllItems.push(...fetchedAllItems);
            } catch (preloadErr) {
              console.warn('Auto-preload PO items failed for', pid, preloadErr);
            }
          }
          const preloadedItems = scopeItemsToOperationGroup(rawPreloadedItems, matchedOpGroup);
          setItems(preloadedItems);
          if (preloadedItems.length > 0) {
            setPoLoadFeedback({
              type: 'success',
              text: matchedOpGroup?.operationNumber
                ? `Se precargaron ${preloadedItems.length} partidas exclusivas de ${matchedOpGroup.operationNumber} sin modificar tus datos capturados.`
                : `Se precargaron ${preloadedItems.length} partidas desde la(s) PO(s) vinculadas sin modificar tus datos capturados.`,
            });
          } else if (fallbackAllItems.length > 0) {
            setPoLoadFeedback({
              type: 'warning',
              text: 'La PO vinculada figura con saldo pendiente en 0 (por recepciones previas). Usa "Cargar productos de PO" si deseas jalar sus partidas originales y ajustar cantidades.',
            });
          }
        } else {
          setItems([]);
        }
        // Silently auto-clean historical duplicate rows created by prior dispatch splits
        // (root cause already fixed in OperationAmbienteView; keep earliest canonical copy of each doc)
        const rawDocs = existingDocs || [];
        const seenDocKeys = new Set();
        const canonicalDocs = [];
        const legacyDuplicateDocs = [];
        for (const doc of rawDocs) {
          const k = `${String(doc.file_type || 'other').toLowerCase()}::${String(doc.file_name || '').trim().toLowerCase()}`;
          if (seenDocKeys.has(k)) {
            legacyDuplicateDocs.push(doc);
          } else {
            seenDocKeys.add(k);
            canonicalDocs.push(doc);
          }
        }
        setDocuments(canonicalDocs);
        if (legacyDuplicateDocs.length > 0 && reception.status === 'draft') {
          const dupIds = legacyDuplicateDocs.map(d => d.id).filter(Boolean);
          const dupPaths = legacyDuplicateDocs.map(d => d.storage_path).filter(Boolean);
          // Fire-and-forget background cleanup so historical drafts self-heal cleanly
          (async () => {
            try {
              if (dupPaths.length > 0) {
                await supabase.storage.from('reception-docs').remove(dupPaths);
              }
              if (dupIds.length > 0) {
                await supabase.from('reception_documents').delete().in('id', dupIds);
              }
            } catch {
              // Non-fatal cleanup
            }
          })();
        }
      }
    }

    setPurchaseOrders(posList);

    // Preload PO if query param exists
    if (poParam && !editId) {
      setForm(f => ({ ...f, purchase_order_id: poParam }));
      await handlePOChange(poParam, distributorsRes.data || []);
    }

    setLoading(false);
  };

  // Helper to fetch PO items with pending quantities (resilient + direct fallback)
  const fetchPOItems = async (poId, defaultWarehouseFallback = '', whList = warehouses, options = {}) => {
    const { includeAlreadyReceived = false, productsCatalog = products } = options;
    const { data: po, error: poError } = await supabase
      .from('purchase_orders')
      .select('*, items:purchase_order_items(id, product_id, quantity, unit_price_usd, products(name, sku))')
      .eq('id', poId)
      .single();

    if (poError) {
      console.error('fetchPOItems purchase_orders error:', poError);
    }

    let resolvedPo = po;
    let rawItems = Array.isArray(po?.items) ? po.items : [];

    // Fallback: query purchase_order_items directly if nested select returned empty or errored
    if (!resolvedPo || rawItems.length === 0) {
      if (!resolvedPo) {
        const { data: plainPo } = await supabase
          .from('purchase_orders')
          .select('id, po_number, status, supplier_id, destination_code, notes')
          .eq('id', poId)
          .maybeSingle();
        resolvedPo = plainPo || null;
      }
      if (resolvedPo) {
        const { data: directItems, error: directErr } = await supabase
          .from('purchase_order_items')
          .select('id, product_id, quantity, unit_price_usd, products(name, sku)')
          .eq('purchase_order_id', poId);
        if (directErr) {
          console.error('fetchPOItems direct purchase_order_items error:', directErr);
        } else if (Array.isArray(directItems) && directItems.length > 0) {
          rawItems = directItems;
        }
      }
    }

    if (!resolvedPo) {
      return { po: null, items: [], allItems: [], remainingItems: [], error: poError?.message || 'PO no encontrada' };
    }

    const receivedMap = {};
    if (resolvedPo.status === 'partially_received') {
      try {
        // Explicit line links include secondary POs in Full receptions.
        const { data: linkedItems, error: linkedError } = await supabase
          .from('container_reception_items')
          .select('product_id, quantity, reception:container_receptions!inner(status)')
          .eq('purchase_order_id', poId)
          .eq('reception.status', 'completed');
        if (linkedError) {
          console.warn('fetchPOItems linkedItems query warning:', linkedError);
        } else {
          for (const ri of linkedItems || []) {
            receivedMap[ri.product_id] = (receivedMap[ri.product_id] || 0) + Number(ri.quantity || 0);
          }
        }
        // Older receptions have only the header link.
        const { data: pastReceptions, error: pastError } = await supabase
          .from('container_receptions')
          .select('id')
          .eq('purchase_order_id', poId)
          .eq('status', 'completed');
        if (pastError) {
          console.warn('fetchPOItems pastReceptions query warning:', pastError);
        } else if (pastReceptions?.length) {
          const { data: legacyItems, error: legacyError } = await supabase
            .from('container_reception_items')
            .select('product_id, quantity')
            .in('reception_id', pastReceptions.map(rec => rec.id))
            .is('purchase_order_id', null);
          if (legacyError) {
            console.warn('fetchPOItems legacyItems query warning:', legacyError);
          } else {
            for (const ri of legacyItems || []) {
              receivedMap[ri.product_id] = (receivedMap[ri.product_id] || 0) + Number(ri.quantity || 0);
            }
          }
        }
      } catch (receivedErr) {
        console.warn('fetchPOItems receivedMap calculation failed, using full quantities:', receivedErr);
      }
    }

    const catalogById = Object.fromEntries((productsCatalog || []).map(p => [p.id, p]));
    const assignedWarehouse = getWarehouseFromCode(resolvedPo.destination_code, whList) || defaultWarehouseFallback || '';

    const allItems = rawItems
      .map(i => {
        const catProd = catalogById[i.product_id];
        const orderedQty = Number(i.quantity) || 0;
        return {
          product_id: i.product_id,
          name: i.products?.name || catProd?.name || '',
          sku: i.products?.sku || catProd?.sku || '',
          quantity: orderedQty,
          warehouse_id: assignedWarehouse,
          purchase_order_id: resolvedPo.id,
          po_number: resolvedPo.po_number,
          unit_origin_cost: i.unit_price_usd ?? '',
          unit_pro_price: '',
        };
      })
      .filter(i => i.product_id && i.quantity > 0);

    const remainingItems = allItems
      .map(i => ({
        ...i,
        quantity: i.quantity - (receivedMap[i.product_id] || 0),
      }))
      .filter(i => i.quantity > 0);

    return {
      po: resolvedPo,
      items: includeAlreadyReceived ? allItems : remainingItems,
      allItems,
      remainingItems,
      error: null,
    };
  };

  // Non-destructive manual/on-demand loader: NEVER modifies form, documents, or existing items.
  const loadItemsFromLinkedPOs = async () => {
    const targetPoIds = Array.from(
      new Set(
        [
          ...linkedPOs.map(p => p.id),
          ...(form.purchase_order_id ? [form.purchase_order_id] : []),
        ].filter(Boolean)
      )
    );
    if (targetPoIds.length === 0) {
      setPoLoadFeedback({
        type: 'warning',
        text: 'Primero vincula una Orden de Compra (PO) en la parte superior.',
      });
      return;
    }

    setLoadingPoItems(true);
    setPoLoadFeedback(null);
    try {
      // Best-effort: detect this reception's matched Operation Group (e.g. Op49 only) and Multi-PO consolidated IDs
      const expandedPoIds = [...targetPoIds];
      let matchedOpGroup = null;
      try {
        const { data: hostPoRow } = await supabase
          .from('purchase_orders')
          .select('id, notes')
          .eq('id', targetPoIds[0])
          .maybeSingle();
        if (hostPoRow?.notes && String(hostPoRow.notes).includes('FT_AMBIENTE:')) {
          const ftShipments = extractShipmentsFromPO(hostPoRow);
          const opGroups = groupShipmentsByOperation(ftShipments);
          matchedOpGroup = matchReceptionToOperationGroup(
            {
              operation_number: form.operation_number,
              bl_number: form.bl_number,
              notes: ftShipmentIdRef.current ? `[FT_SHIPMENT:${ftShipmentIdRef.current}]` : '',
            },
            opGroups
          );
          const scopedShipments = matchedOpGroup ? matchedOpGroup.shipments : ftShipments;
          const extraIds = Array.from(
            new Set(
              scopedShipments
                .flatMap(sh => Array.isArray(sh.linkedPoIds) ? sh.linkedPoIds : [])
                .map(String)
                .filter(id => id && !expandedPoIds.map(String).includes(id))
            )
          );
          if (extraIds.length > 0) {
            const { data: extraPoRows } = await supabase
              .from('purchase_orders')
              .select('id, po_number, status, supplier_id, destination_code')
              .in('id', extraIds);
            const extraLinked = [];
            for (const epo of extraPoRows || []) {
              expandedPoIds.push(epo.id);
              extraLinked.push(toLinkedPO(epo, getWarehouseFromCode(epo.destination_code, warehouses)));
            }
            if (extraLinked.length > 0) {
              setLinkedPOs(prev => {
                const existingIds = new Set(prev.map(p => p.id));
                return [...prev, ...extraLinked.filter(p => !existingIds.has(p.id))];
              });
            }
          }
        }
      } catch {
        // Ignore Multi-PO / Operation Group lookup error
      }

      const existingKeys = new Set(
        items.map(i => `${i.purchase_order_id || form.purchase_order_id || ''}::${i.product_id}`)
      );

      const rawRemaining = [];
      const rawAllFallback = [];
      let totalFoundInDb = 0;

      for (const pid of expandedPoIds) {
        const res = await fetchPOItems(pid, form.warehouse_id || '', warehouses, {
          productsCatalog: products,
        });
        totalFoundInDb += res.allItems.length;
        rawRemaining.push(...res.remainingItems);
        rawAllFallback.push(...res.allItems);
      }

      const scopedRemaining = scopeItemsToOperationGroup(rawRemaining, matchedOpGroup);
      const scopedAllFallback = scopeItemsToOperationGroup(rawAllFallback, matchedOpGroup);
      const newRemaining = scopedRemaining.filter(
        row => !existingKeys.has(`${row.purchase_order_id || ''}::${row.product_id}`)
      );
      const newAllFallback = scopedAllFallback.filter(
        row => !existingKeys.has(`${row.purchase_order_id || ''}::${row.product_id}`)
      );

      if (newRemaining.length > 0) {
        setItems(prev => [...prev, ...newRemaining]);
        setPoLoadFeedback({
          type: 'success',
          text: `✅ Se cargaron ${newRemaining.length} partidas desde la(s) PO(s) vinculadas. Ningún campo capturado fue modificado.`,
        });
        return;
      }

      if (newAllFallback.length > 0) {
        const ok = window.confirm(
          `Las partidas de la(s) PO(s) vinculadas ya figuran como recibidas en otra recepción (saldo pendiente = 0).\n\n` +
          `¿Deseas cargar de todos modos las ${newAllFallback.length} partidas originales de la PO para ajustar las cantidades manualmente?\n` +
          `(No se borrará ningún dato que ya tengas capturado.)`
        );
        if (ok) {
          setItems(prev => [...prev, ...newAllFallback]);
          setPoLoadFeedback({
            type: 'success',
            text: `✅ Se cargaron ${newAllFallback.length} partidas originales de la PO. Ajusta las cantidades si corresponde.`,
          });
        } else {
          setPoLoadFeedback({
            type: 'warning',
            text: 'No se agregaron partidas porque el saldo pendiente de la PO es 0.',
          });
        }
        return;
      }

      if (totalFoundInDb > 0) {
        setPoLoadFeedback({
          type: 'info',
          text: 'Todas las partidas de la(s) PO(s) vinculadas ya están presentes en la tabla.',
        });
      } else {
        setPoLoadFeedback({
          type: 'warning',
          text: 'La Orden de Compra vinculada no tiene partidas registradas en purchase_order_items.',
        });
      }
    } catch (err) {
      console.error('loadItemsFromLinkedPOs error:', err);
      setPoLoadFeedback({
        type: 'warning',
        text: `No se pudieron cargar las partidas de la PO: ${err?.message || 'Error inesperado'}`,
      });
    } finally {
      setLoadingPoItems(false);
    }
  };

  // Handle Primary PO selection change
  const handlePOChange = async (poId, distList = distributors) => {
    if (!poId) {
      setForm(f => ({ ...f, purchase_order_id: '' }));
      setLinkedPOs(prev => prev.slice(1));
      setItems(prev => prev.filter(i => i.purchase_order_id !== form.purchase_order_id));
      return;
    }

    const { po, items: poItems } = await fetchPOItems(poId, form.warehouse_id);
    if (!po) return;

    const poWarehouse = getWarehouseFromCode(po.destination_code, warehouses) || form.warehouse_id;
    setForm(f => ({
      ...f,
      purchase_order_id: poId,
      warehouse_id: f.warehouse_id || poWarehouse,
      supplier_id: f.supplier_id || po.supplier_id || '',
    }));

    // Auto-detect distributor by warehouse if not selected
    if (poWarehouse && !form.distributor_id) {
      const matchDist = distList.find(d => d.assigned_warehouse_id === poWarehouse);
      if (matchDist) setForm(f => ({ ...f, distributor_id: matchDist.id }));
    }

    setLinkedPOs(prev => [toLinkedPO(po, poWarehouse), ...prev.slice(1)]);

    // Replace primary PO items, preserving secondary items
    setItems(prev => {
      const secondaryItems = prev.filter(i => i.purchase_order_id && i.purchase_order_id !== form.purchase_order_id);
      return [...poItems, ...secondaryItems];
    });
  };

  // Add Secondary PO (For Full double container arrival)
  const addSecondaryPO = async (poId) => {
    if (!poId) return;
    if (linkedPOs.some(p => p.id === poId)) {
      alert('Esta Orden de Compra ya está vinculada a esta recepción');
      return;
    }

    const { po, items: poItems } = await fetchPOItems(poId, form.warehouse_id);
    if (!po) return;

    const secondaryWarehouse = getWarehouseFromCode(po.destination_code, warehouses) || form.warehouse_id;
    setLinkedPOs(prev => [...prev, toLinkedPO(po, secondaryWarehouse)]);
    setItems(prev => [...prev, ...poItems]);
  };

  // Remove a linked PO
  const removeLinkedPO = (poId) => {
    setLinkedPOs(prev => prev.filter(p => p.id !== poId));
    setItems(prev => prev.filter(i => i.purchase_order_id !== poId));
    if (form.purchase_order_id === poId) {
      const remaining = linkedPOs.filter(p => p.id !== poId);
      setForm(f => ({ ...f, purchase_order_id: remaining[0]?.id || '' }));
    }
  };

  // Toggle closure for a specific PO
  const togglePOFinal = (poId, isFinal) => {
    setLinkedPOs(prev => prev.map(p => (p.id === poId ? { ...p, is_final: isFinal } : p)));
    if (linkedPOs.length === 1 && linkedPOs[0].id === poId) {
      setIsFinalReception(isFinal);
    }
  };

  const handleWarehouseChange = (whId) => {
    const prevWhId = form.warehouse_id;
    const matchDist = distributors.find(d => d.assigned_warehouse_id === whId);
    setForm(f => ({ ...f, warehouse_id: whId, distributor_id: matchDist?.id || '' }));
    // Keep all items that followed the previous header warehouse (or had no warehouse) synced with the new header warehouse,
    // while preserving any row where the user explicitly selected a different branch (multibodega).
    if (form.status !== 'completed') {
      setItems(prev =>
        prev.map(item =>
          !item.warehouse_id || item.warehouse_id === prevWhId
            ? { ...item, warehouse_id: whId }
            : item
        )
      );
    }
  };

  const handleProductSearch = (q) => {
    setProductSearch(q);
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const s = q.toLowerCase();
    const existingIds = items.map(i => i.product_id);
    setSearchResults(
      products
        .filter(p => (p.name?.toLowerCase().includes(s) || p.sku?.toLowerCase().includes(s)) && !existingIds.includes(p.id))
        .slice(0, 5)
    );
  };

  // New line item, defaulting to the header warehouse and primary PO
  const newItem = (product, quantity) => ({
    product_id: product.id,
    name: product.name,
    sku: product.sku,
    quantity,
    warehouse_id: form.warehouse_id || '',
    purchase_order_id: linkedPOs[0]?.id || form.purchase_order_id || null,
    po_number: linkedPOs[0]?.po_number || null,
    unit_origin_cost: '',
    unit_pro_price: '',
  });

  const addProduct = (product) => {
    setItems(prev => [...prev, newItem(product, 0)]);
    setProductSearch('');
    setSearchResults([]);
  };

  const removeItem = (idx) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  const updateItem = (idx, field, value) => {
    setItems(prev => prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));
  };

  // Barcode / Scanner
  const flashScanFeedback = (type, message, ms) => {
    setScanFeedback({ type, message });
    setTimeout(() => setScanFeedback(null), ms);
  };

  const handleReceptionScan = (scannedSku) => {
    const sku = scannedSku.trim().toUpperCase();
    const product = products.find(p => p.sku?.toUpperCase() === sku);

    if (!product) {
      flashScanFeedback('error', `Código "${sku}" no encontrado`, 3000);
      return;
    }

    const existingIndex = items.findIndex(i => i.product_id === product.id);
    if (existingIndex >= 0) {
      const newQty = (Number(items[existingIndex].quantity) || 0) + 1;
      setItems(prev => prev.map((it, i) => (i === existingIndex ? { ...it, quantity: newQty } : it)));
      flashScanFeedback('success', `${sku} — ${product.name} (${newQty} pzas)`, 2000);
    } else {
      setItems(prev => [...prev, newItem(product, 1)]);
      flashScanFeedback('success', `${sku} — ${product.name} agregado (1 pza)`, 2000);
    }
  };

  const openReceptionScanner = async () => {
    setShowReceptionScanner(true);
    setTimeout(async () => {
      try {
        const html5QrCode = new Html5Qrcode('reception-barcode-reader');
        receptionScannerRef.current = html5QrCode;
        await html5QrCode.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 150 } },
          decodedText => handleReceptionScan(decodedText),
          () => {}
        );
      } catch (err) {
        setShowReceptionScanner(false);
        flashScanFeedback('error', 'No se pudo acceder a la cámara', 3000);
      }
    }, 350);
  };

  const closeReceptionScanner = async () => {
    if (receptionScannerRef.current && !receptionScannerStoppingRef.current) {
      receptionScannerStoppingRef.current = true;
      try {
        await receptionScannerRef.current.stop();
      } catch {}
      receptionScannerRef.current = null;
      receptionScannerStoppingRef.current = false;
    }
    setShowReceptionScanner(false);
  };

  const handleScanKeyDown = (e) => {
    const now = Date.now();
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = scanSearchRef.current?.value?.trim();
      if (val) {
        handleReceptionScan(val);
        scanSearchRef.current.value = '';
      }
      scanBarcodeBufferRef.current = '';
      return;
    }
    if (e.key.length === 1) {
      if (now - lastScanKeystrokeRef.current > 300) scanBarcodeBufferRef.current = '';
      scanBarcodeBufferRef.current += e.key;
      lastScanKeystrokeRef.current = now;
    }
  };

  // Calculations (MXN — NIF C-4 / IAS 2: Landed Cost is 100% SIN IVA)
  const tcGoods = Number(form.exchange_rate_goods) || 1;
  const tcFreight = Number(form.exchange_rate_freight) || 1;
  const totalOriginCostUSD = useMemo(() => {
    return items.reduce((s, i) => s + toNum(i.quantity) * toNum(i.unit_origin_cost), 0);
  }, [items]);
  const totalOriginCostMXN = totalOriginCostUSD * tcGoods;
  const totalAdditionalCosts =
    (toNum(form.freight_maritime) + toNum(form.shipping_line_charges) + toNum(form.cargo_insurance)) * tcFreight +
    toNum(form.freight_national) +
    toNum(form.import_taxes) +
    toNum(form.port_handling) +
    toNum(form.customs_broker) +
    toNum(form.other_costs);
  const totalLandedCost = totalOriginCostMXN + totalAdditionalCosts;
  const totalQuantity = useMemo(() => items.reduce((s, i) => s + toNum(i.quantity), 0), [items]);

  // Dynamic trucking routes (SIN IVA) from /dashboard/proveedores (e.g. GLO)
  const { groups: inlandTariffGroups } = useMemo(
    () => buildDynamicInlandTariffs(serviceSuppliers),
    [serviceSuppliers]
  );

  const isMultiFreight = !form.freight_external && freightLegs.length >= 2;

  const syncFreightTotalFromLegs = (nextLegs) => {
    const sumSinIva = sumFreightLegsSinIva(nextLegs);
    setForm(f => ({ ...f, freight_national: sumSinIva > 0 ? String(sumSinIva) : '' }));
  };

  const enableMultiFreightLegs = () => {
    const defaults = createDefaultFreightLegs({
      currentFreightNational: form.freight_national,
      currentTaxMode: form.freight_order_tax_mode,
      containerLabel: form.container_label,
      customsBrokerRef: form.customs_broker_ref,
    });
    setFreightLegs(defaults);
    syncFreightTotalFromLegs(defaults);
  };

  const disableMultiFreightLegs = () => {
    const sumSinIva = sumFreightLegsSinIva(freightLegs);
    const firstTaxMode = freightLegs[0]?.taxMode || form.freight_order_tax_mode || 'with_iva';
    setFreightLegs([]);
    setForm(f => ({
      ...f,
      freight_national: sumSinIva > 0 ? String(sumSinIva) : f.freight_national,
      freight_order_tax_mode: firstTaxMode,
    }));
  };

  const addFreightLeg = () => {
    setFreightLegs(prev => {
      const nextNum = prev.length + 1;
      const next = [
        ...prev,
        {
          id: `leg_${Date.now()}_${nextNum}`,
          serviceOrderId: null,
          label: `Viaje ${nextNum}`,
          containers: '',
          customsRef: '',
          amountSinIva: '',
          taxMode: form.freight_order_tax_mode || 'with_iva',
        },
      ];
      syncFreightTotalFromLegs(next);
      return next;
    });
  };

  const updateFreightLeg = (legId, patch) => {
    setFreightLegs(prev => {
      const next = prev.map(leg => (leg.id === legId ? { ...leg, ...patch } : leg));
      syncFreightTotalFromLegs(next);
      return next;
    });
  };

  const removeFreightLeg = (legId) => {
    setFreightLegs(prev => {
      const remaining = prev.filter(leg => leg.id !== legId);
      if (remaining.length < 2) {
        const lone = remaining[0];
        setForm(f => ({
          ...f,
          freight_national: lone?.amountSinIva ?? '',
          freight_order_tax_mode: lone?.taxMode || f.freight_order_tax_mode || 'with_iva',
        }));
        return [];
      }
      syncFreightTotalFromLegs(remaining);
      return remaining;
    });
  };

  // Separate GLO Service Order payable amount from NIF C-4 SIN IVA inventory cost
  // GLO Shipping & Services invoices under Servicio Logístico (81141601): +16% IVA, 0% retention (default 'with_iva')
  const freightServiceOrderAmount = useMemo(() => {
    if (isMultiFreight) {
      return sumFreightLegsPayable(freightLegs);
    }
    const baseSinIva = toNum(form.freight_national);
    if (baseSinIva <= 0) return 0;
    const mode = form.freight_order_tax_mode || 'with_iva';
    if (mode === 'sin_iva') return Math.round(baseSinIva * 100) / 100;
    const retention = mode === 'net_with_ret' ? 0.04 : 0;
    return computeInlandFiscalSummary(baseSinIva, 0.16, retention).netPayableToCarrierMxn;
  }, [isMultiFreight, freightLegs, form.freight_national, form.freight_order_tax_mode]);

  // Reference VAT (16%) on Mexican national services (not added to inventory; Treasury / IVA Acreditable only)
  const estimatedServicesVatMxn = useMemo(() => {
    const nationalServicesSinIva =
      toNum(form.freight_national) +
      toNum(form.port_handling) +
      toNum(form.customs_broker) +
      toNum(form.other_costs);
    return Math.round(nationalServicesSinIva * 0.16 * 100) / 100;
  }, [form.freight_national, form.port_handling, form.customs_broker, form.other_costs]);

  const getLandedPerUnit = (item) => {
    if (totalOriginCostMXN === 0 || !item.quantity) return 0;
    const itemOriginMXN = toNum(item.quantity) * toNum(item.unit_origin_cost) * tcGoods;
    const additionalShare = totalAdditionalCosts * (itemOriginMXN / totalOriginCostMXN);
    return (itemOriginMXN + additionalShare) / (toNum(item.quantity) || 1);
  };

  const chargeAmount = useMemo(() => {
    return form.distributor_id
      ? items.reduce((s, i) => s + toNum(i.quantity) * toNum(i.unit_pro_price), 0)
      : 0;
  }, [form.distributor_id, items]);

  const multiProConflict = useMemo(
    () =>
      detectMultiProBillingConflict({
        items,
        defaultWarehouseId: form.warehouse_id,
        headerDistributorId: form.distributor_id,
        warehouses,
        distributors,
      }),
    [items, form.warehouse_id, form.distributor_id, warehouses, distributors]
  );

  // Documents
  const handleUploadDoc = async (file, docType = 'other') => {
    if (!file) return;
    let rid = receptionId;
    if (!rid) {
      if (!form.warehouse_id) {
        alert('Primero selecciona una bodega para guardar');
        return;
      }
      const { data: newRec, error } = await supabase
        .from('container_receptions')
        .insert({
          supplier_id: form.supplier_id || null,
          purchase_order_id: linkedPOs[0]?.id || form.purchase_order_id || null,
          warehouse_id: form.warehouse_id,
          distributor_id: form.distributor_id || null,
          reception_date: form.reception_date,
          container_label: form.container_label || null,
          operation_number: form.operation_number || null,
          status: 'draft',
          created_by: userId,
        })
        .select('id')
        .single();
      if (error || !newRec) {
        alert('Error al guardar borrador: ' + (error?.message || ''));
        return;
      }
      rid = newRec.id;
      setReceptionId(rid);
    }

    setUploadingDoc(true);
    try {
      const ext = file.name.split('.').pop();
      const path = `${rid}/${docType}_${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('reception-docs').upload(path, file, { contentType: file.type });
      if (upErr) throw upErr;
      const { data: docRow, error: dbErr } = await supabase
        .from('reception_documents')
        .insert({
          reception_id: rid,
          file_name: file.name,
          file_type: docType,
          storage_path: path,
          uploaded_by: userId,
        })
        .select('*')
        .single();
      if (dbErr) throw dbErr;
      setDocuments(prev => [...prev, docRow]);
    } catch (err) {
      alert('Error al subir: ' + err.message);
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteDoc = async (docId, storagePath) => {
    if (!confirm('¿Eliminar este documento?')) return;
    await supabase.storage.from('reception-docs').remove([storagePath]);
    await supabase.from('reception_documents').delete().eq('id', docId);
    setDocuments(prev => prev.filter(d => d.id !== docId));
  };

  const handleViewDoc = async (storagePath) => {
    const { data } = await supabase.storage.from('reception-docs').createSignedUrl(storagePath, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  // ─── Shared save helpers ────────────────────────────────────────────────

  const warehouseOf = (item) => item.warehouse_id || form.warehouse_id;
  const warehouseName = (id) => warehouses.find(w => w.id === id)?.name || '';

  // Unified destination string for the freight service order
  const getUnifiedDestination = () => {
    const names = [...new Set(items.map(warehouseOf).filter(Boolean))].map(warehouseName).filter(Boolean);
    const withPrefix = (n) => (n.toLowerCase().includes('bodega') ? n : `Bodega ${n}`);
    if (names.length > 1) return names.map(withPrefix).join(' / ') + ' (Full)';
    if (names.length === 1) return withPrefix(names[0]);
    return suppliers.find(s => s.id === form.supplier_id)?.short_name || 'Puerto';
  };

  const buildNotes = (legsOverride = null) => {
    let notes = stripTechnicalTags(form.notes);
    if (linkedPOs.length > 1) {
      const poListTag = `[Full - POs vinculadas: ${linkedPOs.map(p => p.po_number).join(' / ')}]`;
      notes = notes ? `${poListTag}\n${notes}` : poListTag;
    }
    if (ftShipmentIdRef.current) {
      notes = embedShipmentIdInReceptionNotes(notes, ftShipmentIdRef.current) || '';
    }
    const activeLegs = legsOverride ?? (isMultiFreight ? freightLegs : []);
    if (activeLegs.length >= 2) {
      notes = embedFreightLegsInNotes(notes, activeLegs) || '';
    }
    return notes || null;
  };

  // Fields that can be edited even after the reception is completed
  const buildEditableFields = () => ({
    container_label: form.container_label || null,
    pedimento_number: form.pedimento_number || null,
    bl_number: form.bl_number?.trim() || null,
    operation_number: cleanOperationNumber(form.operation_number) || null,
    customs_broker_ref: form.customs_broker_ref || null,
    reception_date: form.reception_date,
    freight_maritime: toNum(form.freight_maritime),
    shipping_line_charges: toNum(form.shipping_line_charges),
    cargo_insurance: toNum(form.cargo_insurance),
    freight_national: toNum(form.freight_national),
    freight_external: !!form.freight_external,
    freight_external_carrier: form.freight_external ? (form.freight_external_carrier?.trim() || null) : null,
    import_taxes: toNum(form.import_taxes),
    port_handling: toNum(form.port_handling),
    customs_broker: toNum(form.customs_broker),
    other_costs: toNum(form.other_costs),
    other_costs_description: form.other_costs_description || null,
    exchange_rate_goods: Number(form.exchange_rate_goods) || 1,
    exchange_rate_freight: Number(form.exchange_rate_freight) || 1,
    total_origin_cost: totalOriginCostMXN,
    total_additional_costs: totalAdditionalCosts,
    total_landed_cost: totalLandedCost,
    notes: buildNotes(),
  });

  const validateBasics = () => {
    if (!form.warehouse_id) {
      alert('Selecciona una bodega principal en el encabezado');
      return false;
    }
    if (items.length === 0) {
      alert('Agrega al menos un producto');
      return false;
    }
    if (form.freight_external && !form.freight_external_carrier?.trim()) {
      alert('Indica el nombre del transportista externo del flete nacional');
      return false;
    }
    return true;
  };

  // One stable ID survives retries (including a lost response on the first save).
  const saveReception = async (confirmReception = false) => {
    if (receptionWriteRef.current) return null;
    receptionWriteRef.current = true;
    const id = receptionId || pendingReceptionIdRef.current || crypto.randomUUID();
    pendingReceptionIdRef.current = id;
    try {
      const activePOs = linkedPOs.length > 0
        ? linkedPOs
        : form.purchase_order_id
          ? [{ id: form.purchase_order_id, is_final: isFinalReception }]
          : [];
      const { data, error } = await supabase.rpc('save_container_reception_atomic', {
        p_reception_id: id,
        p_header: {
          ...buildEditableFields(),
          supplier_id: form.supplier_id || linkedPOs[0]?.supplier_id || null,
          purchase_order_id: linkedPOs[0]?.id || form.purchase_order_id || null,
          warehouse_id: form.warehouse_id,
          distributor_id: form.distributor_id || null,
        },
        p_items: items.map(i => ({
          product_id: i.product_id,
          quantity: toNum(i.quantity),
          unit_origin_cost: toNum(i.unit_origin_cost),
          unit_pro_price: form.distributor_id ? (Number(i.unit_pro_price) || null) : null,
          warehouse_id: warehouseOf(i) || null,
          purchase_order_id: i.purchase_order_id || null,
        })),
        p_linked_pos: activePOs.map(po => ({ id: po.id, is_final: !!po.is_final })),
        p_confirm: confirmReception,
      });
      if (error || !data?.success) {
        alert('No se guardó la recepción: ' + (error?.message || data?.error || 'Error desconocido. Puedes reintentar.'));
        return null;
      }
      setReceptionId(data.id);
      return data;
    } catch (error) {
      alert('No se guardó la recepción: ' + (error?.message || 'Error de conexión. Puedes reintentar.'));
      return null;
    } finally {
      receptionWriteRef.current = false;
    }
  };

  const saveDraft = async () => (await saveReception(false))?.id || null;

  // Creates or updates the inland freight service order(s) linked to this reception.
  // Supports both single-leg (1 service_order) and multi-leg (N service_orders, e.g., Full -00 + Sencillo -01).
  const syncFreightServiceOrder = async (id, { matchByOperation = false } = {}) => {
    try {
      const formattedOp = cleanOperationNumber(form.operation_number);
      const destLocation = getUnifiedDestination();
      const poNumbers = linkedPOs.map(p => p.po_number).filter(Boolean);

      let { data: existingList, error: fetchErr } = await supabase
        .from('service_orders')
        .select('id, supplier_id')
        .eq('reception_id', id)
        .order('created_at', { ascending: true });
      if (fetchErr) {
        console.error('Error fetching service_orders:', fetchErr);
        return { error: fetchErr.message };
      }

      let existingOrders = existingList || [];
      if (existingOrders.length === 0 && matchByOperation && formattedOp) {
        // Legacy orders created before reception_id existed
        const { data: matched } = await supabase
          .from('service_orders')
          .select('id, supplier_id')
          .ilike('description', `%${formattedOp}%`)
          .order('created_at', { ascending: false })
          .limit(1);
        if (matched?.length) existingOrders = matched;
      }

      // Transportista externo / no frecuente: no se genera orden de servicio
      if (form.freight_external) {
        if (existingOrders.length > 0) {
          return {
            warning:
              existingOrders.length > 1
                ? `Esta recepción ya tenía ${existingOrders.length} órdenes de flete con el transportista registrado. Como ahora el flete es externo, revisa y cancela esas órdenes en Proveedores si no aplican.`
                : 'Esta recepción ya tenía una orden de flete con el transportista registrado. Como ahora el flete es externo, revisa y cancela esa orden en Proveedores si no aplica.',
          };
        }
        return {};
      }

      const resolveFreightSupplierId = async () => {
        if (existingOrders[0]?.supplier_id) return existingOrders[0].supplier_id;
        const { data: fleteSuppliers } = await supabase
          .from('suppliers')
          .select('id')
          .contains('service_types', ['flete'])
          .eq('is_active', true)
          .limit(1);
        return fleteSuppliers?.[0]?.id || null;
      };

      // ─── Multi-leg mode (2+ GLO trips in one reception) ─────────────────
      if (isMultiFreight) {
        const supplierId = await resolveFreightSupplierId();
        if (!supplierId) {
          return { error: 'No hay transportista activo registrado para el flete (GLO).' };
        }

        const usedOrderIds = new Set();
        const updatedLegs = [];
        const errors = [];

        for (let i = 0; i < freightLegs.length; i++) {
          const leg = freightLegs[i];
          const payload = buildFreightLegServiceOrderPayload(leg, i, freightLegs.length, {
            receptionId: id,
            operationNumber: formattedOp,
            containerLabel: form.container_label,
            pedimentoNumber: form.pedimento_number,
            customsBrokerRef: form.customs_broker_ref,
            poNumbers,
            destination: destLocation,
            receptionDate: form.reception_date,
          });

          // Match existing order by saved serviceOrderId first, otherwise first unused existing row
          let targetOrder =
            (leg.serviceOrderId &&
              existingOrders.find(o => o.id === leg.serviceOrderId && !usedOrderIds.has(o.id))) ||
            existingOrders.find(o => !usedOrderIds.has(o.id)) ||
            null;

          if (targetOrder) {
            usedOrderIds.add(targetOrder.id);
            const { error: updErr } = await supabase
              .from('service_orders')
              .update(payload)
              .eq('id', targetOrder.id);
            if (updErr) {
              errors.push(`Viaje ${i + 1} (${leg.label || 'Flete'}): ${updErr.message}`);
            }
            updatedLegs.push({ ...leg, serviceOrderId: targetOrder.id });
          } else {
            const { data: inserted, error: insErr } = await supabase
              .from('service_orders')
              .insert({
                ...payload,
                supplier_id: supplierId,
                service_type: 'flete',
                status: 'completada',
                ...(userId ? { created_by: userId } : {}),
              })
              .select('id')
              .single();
            if (insErr) {
              errors.push(`Viaje ${i + 1} (${leg.label || 'Flete'}): ${insErr.message}`);
              updatedLegs.push(leg);
            } else {
              if (inserted?.id) usedOrderIds.add(inserted.id);
              updatedLegs.push({ ...leg, serviceOrderId: inserted?.id || null });
            }
          }
        }

        // Persist the linked serviceOrderId UUIDs inside container_receptions.notes so future edits map 1:1
        setFreightLegs(updatedLegs);
        await supabase
          .from('container_receptions')
          .update({ notes: buildNotes(updatedLegs) })
          .eq('id', id);

        const unusedCount = existingOrders.filter(o => !usedOrderIds.has(o.id)).length;
        const warning =
          unusedCount > 0
            ? `Esta recepción tenía ${existingOrders.length} órdenes de flete en Proveedores y ahora dejaste ${freightLegs.length}. Revisa en Proveedores si sobra ${unusedCount === 1 ? '1 orden' : `${unusedCount} órdenes`} para cancelarla manualmente.`
            : undefined;

        return {
          count: updatedLegs.length,
          ...(errors.length > 0 ? { error: errors.join('\n') } : {}),
          ...(warning ? { warning } : {}),
        };
      }

      // ─── Single-leg mode (default: 1 GLO service_order) ─────────────────
      const refParts = [
        form.container_label && `Contenedor: ${form.container_label}`,
        form.pedimento_number && `Pedimento: ${form.pedimento_number}`,
        form.customs_broker_ref && `Ref. Aduanal: ${form.customs_broker_ref}`,
        formattedOp && `Operación: ${formattedOp}`,
        poNumbers.length > 0 && `POs: ${poNumbers.join(' / ')}`,
        destLocation && `Destino: ${destLocation}`,
      ].filter(Boolean);

      const fields = {
        reception_id: id,
        description: `Flete contenedor ${form.container_label || ''} — ${formattedOp || ''}`.replace(/\s+/g, ' ').trim(),
        location: destLocation,
        reference_info: refParts.join(' | '),
        agreed_amount: freightServiceOrderAmount || toNum(form.freight_national),
        scheduled_date: form.reception_date,
      };

      if (existingOrders.length > 0) {
        await supabase.from('service_orders').update(fields).eq('id', existingOrders[0].id);
        if (existingOrders.length > 1) {
          return {
            warning: `Esta recepción tenía ${existingOrders.length} órdenes de flete en Proveedores y ahora dejaste 1 solo flete. Se actualizó la primera orden; revisa y cancela las adicionales en Proveedores si ya no aplican.`,
          };
        }
        return { count: 1 };
      }

      const supplierId = await resolveFreightSupplierId();
      if (supplierId) {
        await supabase.from('service_orders').insert({
          ...fields,
          supplier_id: supplierId,
          service_type: 'flete',
          status: 'completada',
          ...(userId ? { created_by: userId } : {}),
        });
      }
      return { count: 1 };
    } catch (soErr) {
      console.error('Error syncing service order:', soErr);
      return { error: soErr?.message || 'Error al sincronizar órdenes de flete' };
    }
  };


  // ─── Actions ────────────────────────────────────────────────────────────

  // Save changes on an ALREADY COMPLETED reception (Alain Ramos only).
  // Does not touch stock; adjusts the product's avg_cost if landed costs changed.
  const handleSaveCompleted = async () => {
    if (form.freight_external && !form.freight_external_carrier?.trim()) {
      alert('Indica el nombre del transportista externo del flete nacional');
      return;
    }
    if (isMultiFreight && freightLegs.some(leg => toNum(leg.amountSinIva) <= 0)) {
      alert('Todos los viajes de flete nacional deben tener un monto SIN IVA mayor a 0 (o elimina los viajes vacíos).');
      return;
    }
    setSaving(true);

    const { error: recErr } = await supabase
      .from('container_receptions')
      .update(buildEditableFields())
      .eq('id', editId);
    if (recErr) {
      alert('Error al actualizar la recepción: ' + recErr.message);
      setSaving(false);
      return;
    }

    // Costos ANTES de editar (para ajustar avg_cost con la diferencia)
    const { data: oldRows } = await supabase
      .from('container_reception_items')
      .select('product_id, quantity, unit_landed_cost')
      .eq('reception_id', editId);
    const oldByProduct = {};
    for (const r of oldRows || []) {
      const o = oldByProduct[r.product_id] || (oldByProduct[r.product_id] = { qty: 0, landed: Number(r.unit_landed_cost) || 0 });
      o.qty += Number(r.quantity) || 0;
    }

    const avgErrors = [];
    const doneProducts = new Set();
    for (const item of items) {
      const newLanded = getLandedPerUnit(item);
      const { error } = await supabase
        .from('container_reception_items')
        .update({ unit_landed_cost: newLanded, warehouse_id: warehouseOf(item) || null })
        .eq('reception_id', editId)
        .eq('product_id', item.product_id);
      if (error) { console.error('Error updating item', item.sku, error); continue; }

      // Costo promedio: (avg × stock + piezas del lote aún en stock × Δcosto) / stock
      if (doneProducts.has(item.product_id)) continue;
      doneProducts.add(item.product_id);
      const old = oldByProduct[item.product_id];
      const oldLanded = old?.landed || 0;
      const delta = newLanded - oldLanded;
      if (!old || oldLanded <= 0 || newLanded <= 0 || Math.abs(delta) < 0.005) continue;

      const [{ data: stockRows }, { data: prod }] = await Promise.all([
        supabase.from('warehouse_stock').select('stock_quantity').eq('product_id', item.product_id),
        supabase.from('products').select('avg_cost').eq('id', item.product_id).single(),
      ]);
      const totalStock = (stockRows || []).reduce((s, r) => s + (Number(r.stock_quantity) || 0), 0);
      const oldAvg = Number(prod?.avg_cost) || 0;
      if (totalStock <= 0 || oldAvg <= 0) continue;
      const qtyInStock = Math.min(old.qty, totalStock);
      const newAvg = (oldAvg * totalStock + qtyInStock * delta) / totalStock;
      if (newAvg <= 0) continue;
      const { error: avgErr } = await supabase
        .from('products')
        .update({ avg_cost: Math.round(newAvg * 100) / 100 })
        .eq('id', item.product_id);
      if (avgErr) avgErrors.push(`${item.sku}: ${avgErr.message}`);
    }
    if (avgErrors.length) alert('⚠️ No se pudo actualizar el costo promedio de:\n' + avgErrors.join('\n'));

    const soResult = await syncFreightServiceOrder(editId, { matchByOperation: true });

    setSaving(false);
    const extraNotices = [
      soResult?.warning ? `⚠️ ${soResult.warning}` : '',
      soResult?.error ? `⚠️ Error sincronizando órdenes de flete:\n${soResult.error}` : '',
    ].filter(Boolean);
    alert(
      (form.freight_external
        ? `✅ Recepción actualizada. Flete externo (${form.freight_external_carrier}): no se generó orden de flete.`
        : isMultiFreight
          ? `✅ Recepción actualizada exitosamente. Se sincronizaron ${freightLegs.length} órdenes de flete (GLO).`
          : '✅ Recepción actualizada exitosamente. Orden de flete sincronizada.') +
      (extraNotices.length ? `\n\n${extraNotices.join('\n\n')}` : '')
    );
    router.push('/dashboard/recepciones');
  };

  // Save Draft
  const handleSave = async () => {
    if (!validateBasics()) return;
    setSaving(true);
    const id = await saveDraft();
    setSaving(false);
    if (id) alert('Recepción guardada como borrador');
  };

  // Confirm Reception
  const handleConfirm = async () => {
    if (!validateBasics()) return;
    if (items.some(i => !i.quantity || Number(i.quantity) <= 0)) {
      alert('Todos los productos deben tener cantidad mayor a 0');
      return;
    }
    if (form.distributor_id && items.some(i => !i.unit_pro_price || Number(i.unit_pro_price) <= 0)) {
      alert('Todos los productos deben tener precio PRO asignado');
      return;
    }
    if (multiProConflict?.hasConflict && multiProConflict.severity === 'block') {
      alert(`⛔ ${multiProConflict.title}\n\n${multiProConflict.message}`);
      return;
    }
    if (isMultiFreight && freightLegs.some(leg => toNum(leg.amountSinIva) <= 0)) {
      alert('Todos los viajes de flete nacional deben tener un monto SIN IVA mayor a 0 (o elimina los viajes vacíos).');
      return;
    }

    // Warehouse breakdown for the confirmation dialog
    const whSummaryMap = {};
    items.forEach(i => {
      const wName = warehouseName(warehouseOf(i)) || 'Bodega';
      whSummaryMap[wName] = (whSummaryMap[wName] || 0) + Number(i.quantity);
    });
    const whSummaryText = Object.entries(whSummaryMap).map(([name, qty]) => `  • ${name}: ${qty} pzas`).join('\n');
    const poSummaryText = linkedPOs.length > 0
      ? `• Órdenes de Compra (POs):\n` + linkedPOs.map(p => `  • ${p.po_number} (${p.supplier_name}) ${p.is_final ? '[Cerrar PO]' : '[Parcial]'}`).join('\n') + '\n'
      : '';
    const isMultiWarehouse = Object.keys(whSummaryMap).length > 1;
    const freightConfirmText = form.freight_external
      ? `• Flete nacional con transportista externo (${form.freight_external_carrier}): NO se generará orden de flete\n`
      : isMultiFreight
        ? `• Órdenes de flete para transportista (GLO) — ${freightLegs.length} viajes independientes:\n` +
          freightLegs
            .map(
              (leg, idx) =>
                `  • Viaje ${idx + 1}/${freightLegs.length}${leg.label ? ` (${leg.label})` : ''}: $${computeFreightLegPayable(leg.amountSinIva, leg.taxMode).toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`
            )
            .join('\n') +
          `\n  Total GLO: $${freightServiceOrderAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN\n`
        : `• Orden de flete para transportista (GLO): $${(freightServiceOrderAmount || toNum(form.freight_national)).toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN\n`;

    if (
      !confirm(
        `¿Confirmar recepción?\n\n` +
        `• Total: ${items.length} partidas (${totalQuantity} pzas)\n` +
        `• Costo Inventario (NIF C-4 SIN IVA): $${totalLandedCost.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN\n` +
        (isMultiWarehouse
          ? `• Distribución Multibodega:\n${whSummaryText}\n`
          : `• Ingreso a ${warehouseName(form.warehouse_id)}\n`) +
        poSummaryText +
        (form.distributor_id
          ? `• Se generará un cargo de $${chargeAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })} al distribuidor PRO\n`
          : '') +
        freightConfirmText +
        `\nEsta acción no se puede deshacer.`
      )
    ) {
      return;
    }

    setConfirming(true);

    try {
      const result = await saveReception(true);
      if (!result) return;
      let multiFreightNotice = '';
      if (!result.already_completed && !form.freight_external) {
        if (isMultiFreight) {
          // RPC created service_order #1 atomically; now update #1 for Viaje 1 and insert Viaje 2..N linked to reception_id
          const soSync = await syncFreightServiceOrder(result.id);
          if (soSync?.error) {
            multiFreightNotice = `\n\n⚠️ La recepción e inventario se confirmaron, pero hubo un error creando las órdenes de flete divididas:\n${soSync.error}`;
          } else {
            multiFreightNotice = `\n• Se generaron ${freightLegs.length} órdenes independientes de flete (GLO) para facturación por viaje.`;
          }
        } else if (
          freightServiceOrderAmount > 0 &&
          Math.abs(freightServiceOrderAmount - toNum(form.freight_national)) >= 0.01
        ) {
          // Sync GLO service order agreed_amount with the payable invoice total (+16% IVA / -4% Ret.) while keeping inventory 100% SIN IVA
          await supabase
            .from('service_orders')
            .update({ agreed_amount: freightServiceOrderAmount })
            .eq('reception_id', result.id);
        }
      }
      alert(
        (result.already_completed ? 'Esta recepción ya estaba confirmada. No se duplicó inventario.' : '✅ Recepción confirmada exitosamente') +
        multiFreightNotice +
        (result.warning ? '\n\n⚠️ ' + result.warning : '')
      );
      router.push('/dashboard/recepciones');
    } catch (error) {
      alert('No se confirmó la recepción: ' + (error?.message || 'Error de conexión. Puedes reintentar.'));
    } finally {
      setConfirming(false);
    }
  };

  return {
    loading,
    saving,
    confirming,
    editId,
    form,
    setForm,
    items,
    setItems,
    warehouses,
    suppliers,
    purchaseOrders,
    distributors,
    // Multi-PO
    linkedPOs,
    addSecondaryPO,
    removeLinkedPO,
    togglePOFinal,
    loadingPoItems,
    poLoadFeedback,
    loadItemsFromLinkedPOs,
    isFinalReception,
    setIsFinalReception,
    productSearch,
    searchResults,
    entryMode,
    setEntryMode,
    showReceptionScanner,
    scanFeedback,
    scanSearchRef,
    documents,
    uploadingDoc,
    userId,
    userEmail,
    userName,
    isAuthorized: isUserAuthorizedToEdit(userEmail, userName),
    isCompleted: form.status === 'completed',
    // Math
    tcGoods,
    tcFreight,
    totalOriginCostUSD,
    totalOriginCostMXN,
    totalAdditionalCosts,
    totalLandedCost,
    totalQuantity,
    chargeAmount,
    multiProConflict,
    getLandedPerUnit,
    inlandTariffGroups,
    freightServiceOrderAmount,
    estimatedServicesVatMxn,
    // Multi-leg national freight
    freightLegs,
    isMultiFreight,
    enableMultiFreightLegs,
    disableMultiFreightLegs,
    addFreightLeg,
    updateFreightLeg,
    removeFreightLeg,
    // Methods
    handlePOChange,
    handleWarehouseChange,
    handleProductSearch,
    addProduct,
    removeItem,
    updateItem,
    openReceptionScanner,
    closeReceptionScanner,
    handleScanKeyDown,
    handleUploadDoc,
    handleDeleteDoc,
    handleViewDoc,
    handleSave,
    handleConfirm,
    handleSaveCompleted,
  };
}
