'use client';

import { createClient } from '@/utils/supabase/client';
import { useEffect, useState, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  FileBox,
  Loader2,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Play,
  Factory,
  FileText,
  Package,
  Plus,
  Trash2,
  Upload,
  Save,
  Eye,
  CheckCircle2,
  Building2,
  Ship,
  Lock,
  Sparkles,
  ClipboardPaste,
  ChevronDown,
  ChevronUp,
  BarChart3,
} from 'lucide-react';
import { formatDateOnly } from '@/utils/formatters';
import { pickSupplierEditableShipmentPayload } from '@/lib/comercio-exterior/supplier-shipment-guard.mjs';
import { normalizeDestinationPort } from '@/lib/comercio-exterior/supplier-booking.mjs';
import { resolveWarehouseIdFromCode } from '@/lib/comercio-exterior/warehouse-resolver.mjs';
import SupplierBookingModal from './components/SupplierBookingModal';
import SupplierAnalyticsView from './components/SupplierAnalyticsView';
import {
  extractAmbienteFromPO,
  extractShipmentsFromPO,
  embedShipmentsInNotes,
  createNewPartialShipment,
  mergeSupplierEditIntoDbShipments,
  computePoFulfillmentSummary,
  computeCrossPoOutboundShipments,
  buildConsolidatedPoItems,
  augmentPoItemsWithContainerExtras,
  extractSkuQtyMapFromContainers,
  getShipmentItemQtyMap,
  extractSupplierContract,
  embedSupplierContractInNotes,
  toIsoDateInput,
  parseExcelPasteContainers,
  getDefaultImporterProfile,
  classifyShippingDocumentSlot,
  filterDocsForShipment,
  buildShipmentDocStoragePath,
  groupShipmentsByOperation,
  matchReceptionToOperationGroup,
  buildDraftReceptionPatchForGroup,
  embedShipmentIdInReceptionNotes,
  classifyPoDocumentationStatus,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';

const STATUS_CONFIG = {
  pendiente: { label: 'Pendiente', icon: Clock, color: '#fbbf24', bg: 'rgba(234,179,8,0.15)' },
  aceptada: { label: 'Aceptada', icon: CheckCircle, color: '#3b82f6', bg: 'rgba(59,130,246,0.15)' },
  en_proceso: { label: 'En Proceso', icon: Play, color: '#8b5cf6', bg: 'rgba(139,92,246,0.15)' },
  completada: { label: 'Completada', icon: CheckCircle, color: '#10b981', bg: 'rgba(16,185,129,0.15)' },
  rechazada: { label: 'Rechazada', icon: XCircle, color: '#ef4444', bg: 'rgba(239,68,68,0.15)' },
  cancelada: { label: 'Cancelada', icon: AlertTriangle, color: '#6b7280', bg: 'rgba(107,114,68,0.15)' },
};

export default function SupplierOrdersPage() {
  const supabase = createClient();
  const [loading, setLoading] = useState(true);
  const [supplierRecord, setSupplierRecord] = useState(null);
  const [serviceOrders, setServiceOrders] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [selectedPoId, setSelectedPoId] = useState('');
  const [shipmentsList, setShipmentsList] = useState([]);
  const [selectedShipmentId, setSelectedShipmentId] = useState('emb-1');
  const [ambiente, setAmbiente] = useState({});
  const [poDocs, setPoDocs] = useState([]);
  const latestAmbienteRef = useRef(ambiente);
  const latestShipmentsRef = useRef(shipmentsList);
  const latestPoDocsRef = useRef(poDocs);
  latestAmbienteRef.current = ambiente;
  latestShipmentsRef.current = shipmentsList;
  latestPoDocsRef.current = poDocs;
  const [saving, setSaving] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [isProfileLocked, setIsProfileLocked] = useState(false);
  const [profileConfirmedAt, setProfileConfirmedAt] = useState('');
  const [supplierPorts, setSupplierPorts] = useState([]);
  const [supplierSkuMappings, setSupplierSkuMappings] = useState([]);
  const [importerBrands, setImporterBrands] = useState(['GREENLAND']);
  const [autoFillBanner, setAutoFillBanner] = useState('');
  const [showContainerPanel, setShowContainerPanel] = useState(false);
  const [excelPasteText, setExcelPasteText] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState(null);
  const [validationErrors, setValidationErrors] = useState([]);
  const [poLoadError, setPoLoadError] = useState('');
  const [poDocFilter, setPoDocFilter] = useState('all'); // 'all' | 'pending' | 'completed'
  const [portalTab, setPortalTab] = useState('orders'); // 'orders' | 'analytics'
  const [bookingConfig, setBookingConfig] = useState(null);
  const [bookingModalPoId, setBookingModalPoId] = useState('');
  const [toast, setToast] = useState(null);
  const [profileForm, setProfileForm] = useState({
    company_name: '',
    tax_id: '',
    address: '',
    zip_code: '',
    default_incoterm: 'FOB',
    contact_name: '',
  });

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    async function loadPortalData() {
      setLoading(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      // Check if Super Admin is previewing a specific manufacturer via sidebar impersonation
      const testMfgId =
        typeof window !== 'undefined'
          ? sessionStorage.getItem('test_view_manufacturer_id')
          : null;

      let mfg = null;
      if (testMfgId) {
        const { data } = await supabase
          .from('suppliers')
          .select('*')
          .eq('id', testMfgId)
          .maybeSingle();
        mfg = data;
      } else if (user) {
        const { data } = await supabase
          .from('suppliers')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
        mfg = data;
      }

      if (mfg) {
        setSupplierRecord(mfg);
        const contractMeta = extractSupplierContract(mfg);
        setIsProfileLocked(Boolean(contractMeta.profileConfirmed));
        setProfileConfirmedAt(contractMeta.profileConfirmedAt || '');
        setSupplierPorts(Array.isArray(contractMeta.loadingPorts) ? contractMeta.loadingPorts : []);
        try {
          const rawImp = localStorage.getItem('importer_fiscal_profile_v1');
          const imp = getDefaultImporterProfile(rawImp ? JSON.parse(rawImp) : {});
          setImporterBrands(imp.brands || ['GREENLAND']);
        } catch {
          setImporterBrands(['GREENLAND']);
        }
        const zipMatch = String(mfg.address || '').match(/\b(\d{5,6})\b/);
        setProfileForm({
          company_name: mfg.company_name || mfg.name || '',
          tax_id: mfg.tax_id || '',
          address: mfg.address || '',
          zip_code: mfg.postal_code || (zipMatch ? zipMatch[1] : ''),
          default_incoterm: mfg.default_incoterm || 'FOB',
          contact_name: mfg.contact_name || '',
        });
      }

      if (mfg && mfg.type === 'manufacturer') {
        const [posRes, skuMapRes, bookingCfgRes] = await Promise.all([
          supabase
            .from('purchase_orders')
            .select(
              '*, items:purchase_order_items(id, product_id, quantity, unit_price_usd, container_name, departure_date, products(name, sku, description, weight_kg))'
            )
            .eq('supplier_id', mfg.id)
            .order('created_at', { ascending: false }),
          supabase
            .from('supplier_sku_mapping')
            .select('product_id, supplier_sku, unit_price_usd, products(sku, name)')
            .eq('supplier_id', mfg.id),
          fetch('/api/comercio-exterior/supplier-booking')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ]);
        if (bookingCfgRes?.ok) {
          setBookingConfig(bookingCfgRes);
          if (Array.isArray(bookingCfgRes?.consignee?.brands) && bookingCfgRes.consignee.brands.length > 0) {
            setImporterBrands(bookingCfgRes.consignee.brands);
          }
        }

        if (posRes.error) {
          console.error('[ManufacturerPortal] purchase_orders query error:', posRes.error);
          setPoLoadError(posRes.error.message || 'Unable to load Purchase Orders');
        } else {
          setPoLoadError('');
        }
        const list = posRes.data || [];
        const maps = (skuMapRes.data || []).map((row) => ({
          product_id: row.product_id,
          supplier_sku: row.supplier_sku,
          unit_price_usd: row.unit_price_usd != null ? Number(row.unit_price_usd) : 0,
          internal_sku: row.products?.sku || '',
          product_name: row.products?.name || '',
        }));
        setSupplierSkuMappings(maps);
        setPurchaseOrders(list);
        if (list.length > 0) {
          setSelectedPoId(list[0].id);
          setAmbiente(extractAmbienteFromPO(list[0], mfg));
        }
      } else {
        const { data } = await supabase
          .from('service_orders')
          .select('*')
          .order('created_at', { ascending: false });
        if (data) setServiceOrders(data);
      }

      setLoading(false);
    }
    loadPortalData();
  }, []);

  const selectedPO = useMemo(
    () => purchaseOrders.find((p) => p.id === selectedPoId) || purchaseOrders[0] || null,
    [purchaseOrders, selectedPoId]
  );

  useEffect(() => {
    if (!selectedPO) return;
    const extractedList = extractShipmentsFromPO(selectedPO, supplierRecord).map((sh) => {
      const next = { ...sh };
      if (!next.brandName || next.brandName === 'SIN MARCA') {
        next.brandName = importerBrands[0] || 'GREENLAND';
      }
      return next;
    });
    setShipmentsList(extractedList);
    const active =
      extractedList.find((s) => s.shipmentId === selectedShipmentId) || extractedList[0];
    setSelectedShipmentId(active.shipmentId);
    setAmbiente(active);
    setAutoFillBanner('');
    setValidationErrors([]);
    setShowContainerPanel((active.containers || []).length > 0);
    async function loadDocs() {
      const { data: recs } = await supabase
        .from('container_receptions')
        .select('id, docs:reception_documents(*)')
        .eq('purchase_order_id', selectedPO.id);
      const allDocs = (recs || []).flatMap((r) => r.docs || []);
      setPoDocs(allDocs);
    }
    loadDocs();
  }, [selectedPO?.id, supplierRecord, supplierPorts, importerBrands]);

  const updateCurrentShipment = (updater) => {
    setAmbiente((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      setShipmentsList((list) =>
        list.map((s) => (s.shipmentId === next.shipmentId ? next : s))
      );
      return next;
    });
  };

  const handleSelectShipment = (shId) => {
    const found = shipmentsList.find((s) => s.shipmentId === shId);
    if (!found) return;
    setSelectedShipmentId(found.shipmentId);
    setAmbiente(found);
    setShowContainerPanel((found.containers || []).length > 0);
    setAutoFillBanner('');
    setValidationErrors([]);
  };

  const handleAddPartialShipment = () => {
    if (!selectedPO) return;
    const crossPo = computeCrossPoOutboundShipments({
      targetPo: selectedPO,
      allOrders: purchaseOrders,
      manufacturers: supplierRecord ? [supplierRecord] : [],
      supplierSkuMappings,
    });
    const newSh = createNewPartialShipment({
      po: selectedPO,
      supplier: supplierRecord,
      existingShipments: shipmentsList,
      poItems: selectedPO.items || [],
      supplierSkuMappings,
      externalShippedByItemId: crossPo.externalShippedByItemId,
    });
    const nextList = [...shipmentsList, newSh];
    setShipmentsList(nextList);
    setSelectedShipmentId(newSh.shipmentId);
    setAmbiente(newSh);
    setShowContainerPanel(false);
    setAutoFillBanner('');
    setValidationErrors([]);
    showToast(
      `Created Shipment #${newSh.shipmentIndex}! Upload documents & select Port of Loading to Save.`
    );
  };

  const handleRemovePartialShipment = async (shId) => {
    if (!selectedPO || shipmentsList.length <= 1) return;
    const target = shipmentsList.find((s) => s.shipmentId === shId);
    const label = target ? `Shipment #${target.shipmentIndex}` : shId;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Remove ${label} from ${selectedPO.po_number}?`)
    ) {
      return;
    }
    const nextList = shipmentsList
      .filter((s) => s.shipmentId !== shId)
      .map((s, idx) => ({ ...s, shipmentIndex: idx + 1 }));
    const nextActive =
      ambiente.shipmentId === shId ? nextList[0] : nextList.find((s) => s.shipmentId === ambiente.shipmentId) || nextList[0];

    setShipmentsList(nextList);
    setSelectedShipmentId(nextActive.shipmentId);
    setAmbiente(nextActive);
    setShowContainerPanel((nextActive.containers || []).length > 0);
    setAutoFillBanner('');

    try {
      const res = await fetch('/api/comercio-exterior/supplier-shipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_tab',
          poId: selectedPO.id,
          shipmentId: shId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Could not remove shipment tab');
      }
      latestAmbienteRef.current = json.activeShipment;
      latestShipmentsRef.current = json.shipments;
      setShipmentsList(json.shipments);
      setSelectedShipmentId(json.activeShipment.shipmentId);
      setAmbiente(json.activeShipment);
      setPurchaseOrders((prev) =>
        prev.map((p) =>
          p.id === selectedPO.id
            ? { ...p, notes: json.updatedNotes, updated_at: json.updatedAt }
            : p
        )
      );
      showToast(`${label} removed and saved.`);
    } catch (err) {
      // Reload clean state if server rejected removal (e.g. tab already has customs/payment data)
      setShipmentsList(shipmentsList);
      setAmbiente(ambiente);
      showToast('Error removing shipment: ' + (err?.message || 'Error'));
    }
  };

  const setAmbField = (field, val) => {
    if (validationErrors.length > 0) setValidationErrors([]);
    updateCurrentShipment((prev) => ({ ...prev, [field]: val }));
  };

  const handleSaveCompanyProfile = async () => {
    if (!supplierRecord || isProfileLocked) return;
    if (
      !profileForm.company_name.trim() ||
      !profileForm.tax_id.trim() ||
      !profileForm.zip_code.trim() ||
      !profileForm.address.trim()
    ) {
      showToast(
        'Please complete Legal Company Name, Tax ID, Postal/Zip Code, and Full Registered Address before confirming.'
      );
      return;
    }
    setSavingProfile(true);
    try {
      let fullAddr = profileForm.address.trim();
      const z = profileForm.zip_code.trim();
      if (z && fullAddr && !fullAddr.includes(z)) {
        fullAddr = `${fullAddr}, ${z}`;
      }
      const confirmedIso = new Date().toISOString();
      const existingContract = extractSupplierContract(supplierRecord);
      const updatedContract = {
        ...existingContract,
        profileConfirmed: true,
        profileConfirmedAt: confirmedIso,
      };
      const updatedNotes = embedSupplierContractInNotes(
        supplierRecord.notes || '',
        updatedContract
      );

      const { error } = await supabase
        .from('suppliers')
        .update({
          company_name: profileForm.company_name.trim(),
          name: profileForm.company_name.trim(),
          tax_id: profileForm.tax_id.trim() || null,
          address: fullAddr || null,
          default_incoterm: profileForm.default_incoterm || 'FOB',
          contact_name: profileForm.contact_name.trim() || null,
          notes: updatedNotes,
        })
        .eq('id', supplierRecord.id);
      if (error) throw error;
      setSupplierRecord((prev) => ({
        ...prev,
        company_name: profileForm.company_name.trim(),
        tax_id: profileForm.tax_id.trim(),
        address: fullAddr,
        default_incoterm: profileForm.default_incoterm,
        notes: updatedNotes,
      }));
      setIsProfileLocked(true);
      setProfileConfirmedAt(confirmedIso);
      showToast('Official Customs Details confirmed & permanently locked for Mexican Customs COVE!');
    } catch (err) {
      showToast('Error: ' + (err?.message || 'Could not confirm profile'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddContainer = () => {
    const idx = (ambiente.containers || []).length + 1;
    updateCurrentShipment((prev) => ({
      ...prev,
      containers: [
        ...(prev.containers || []),
        {
          id: `mfg-cnt-${Date.now()}-${idx}`,
          containerNumber: '',
          sealNumber: '',
          type: '40HQ',
          packages: '',
          grossWeightKg: '',
          netWeightKg: '',
          cbm: '68',
          dispatchCode: idx <= 2 ? '-00' : '-01',
        },
      ],
    }));
  };

  const handleUpdateContainer = (cntId, field, value) => {
    updateCurrentShipment((prev) => ({
      ...prev,
      containers: (prev.containers || []).map((c) =>
        c.id === cntId ? { ...c, [field]: value } : c
      ),
    }));
  };

  const handleRemoveContainer = (cntId) => {
    updateCurrentShipment((prev) => ({
      ...prev,
      containers: (prev.containers || []).filter((c) => c.id !== cntId),
    }));
  };

  const handleSaveManufacturerSubmission = async () => {
    if (!selectedPO) return;
    const missing = [];
    if (!String(ambiente.invoiceNumber || '').trim()) {
      missing.push('Commercial Invoice Number (No. Factura)');
    }
    if (!String(ambiente.invoiceDate || '').trim()) {
      missing.push('Invoice Date');
    }
    if (!String(ambiente.incoterm || '').trim()) {
      missing.push('INCOTERM');
    }
    if (!String(ambiente.incotermPort || '').trim()) {
      missing.push('Port of Loading (POL)');
    }
    if (!(Number(ambiente.finalInvoiceTotalUsd) > 0)) {
      missing.push('Final Commercial Invoice Value (USD)');
    }
    if (missing.length > 0) {
      setValidationErrors(missing);
      showToast(`Cannot save — complete required fields: ${missing.join(', ')}`);
      return;
    }
    setValidationErrors([]);
    setSaving(true);
    try {
      const nextStage =
        ambiente.invoiceNumber && (ambiente.containers || []).length > 0
          ? 'docs_uploaded'
          : ambiente.supplierAccepted
          ? 'in_production'
          : ambiente.stage || 'po_issued';

      const fromCnt = extractSkuQtyMapFromContainers(
        ambiente.containers || [],
        selectedPO.items || [],
        supplierSkuMappings
      );
      const syncedShippedMap =
        fromCnt.totalMatchedQty > 0 && !ambiente.shippedQtyManualOverride
          ? Object.fromEntries(
              Object.entries(fromCnt.qtyByItemId).map(([k, v]) => [k, String(v)])
            )
          : ambiente.shippedQtyByItemId || {};

      const updatedAmb = {
        ...ambiente,
        stage: nextStage,
        shippedQtyByItemId: syncedShippedMap,
        invoicePlaceOfIssue: ambiente.invoicePlaceOfIssue || supplierRecord?.address || '',
      };
      // Server-enforced whitelist + CAS merge via authenticated API (no direct supplier UPDATE on purchase_orders)
      const res = await fetch('/api/comercio-exterior/supplier-shipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert',
          poId: selectedPO.id,
          shipment: pickSupplierEditableShipmentPayload(updatedAmb),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Error saving shipment data');
      }
      const mergedRes = { activeShipment: json.activeShipment, shipments: json.shipments };
      const updatedNotes = json.updatedNotes;

      latestAmbienteRef.current = mergedRes.activeShipment;
      latestShipmentsRef.current = json.shipments;
      setAmbiente(mergedRes.activeShipment);
      setShipmentsList(json.shipments);
      setPurchaseOrders((prev) =>
        prev.map((p) =>
          p.id === selectedPO.id
            ? { ...p, notes: updatedNotes, updated_at: json.updatedAt }
            : p
        )
      );
      showToast(
        `Saved Shipment #${mergedRes.activeShipment.shipmentIndex || 1}! Commercial Invoice, Packing List & Containers synced safely with Foreign Trade.`
      );
    } catch (err) {
      showToast('Error saving data: ' + (err?.message || 'Error'));
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (file, slotType) => {
    if (!file || !selectedPO) return;
    setUploadingSlot(slotType);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const activeAmb = latestAmbienteRef.current || ambiente;
      const activeShId = activeAmb?.shipmentId || selectedShipmentId || 'emb-1';
      const isFirstSh = (activeAmb?.shipmentIndex || 1) === 1;
      const opGroups = groupShipmentsByOperation(
        shipmentsList.length > 0 ? shipmentsList : [activeAmb]
      );
      const activeGroup =
        opGroups.find((g) => g.shipmentIds.includes(activeShId)) ||
        groupShipmentsByOperation([activeAmb])[0];

      const { data: poRecs } = await supabase
        .from('container_receptions')
        .select('id, status, operation_number, bl_number, notes')
        .eq('purchase_order_id', selectedPO.id)
        .order('created_at', { ascending: true });

      const matchedRec = (poRecs || []).find(
        (r) => matchReceptionToOperationGroup(r, opGroups)?.groupKey === activeGroup?.groupKey
      );
      let receptionId = matchedRec?.id;
      if (!receptionId) {
        const { data: whs } = await supabase
          .from('warehouses')
          .select('id, name')
          .eq('is_active', true);
        const defaultWhId =
          resolveWarehouseIdFromCode(selectedPO.destination_code, whs || []) || whs?.[0]?.id;
        const headerPatch = activeGroup
          ? buildDraftReceptionPatchForGroup(activeGroup, '')
          : { notes: embedShipmentIdInReceptionNotes('', activeShId) };
        const { data: newRec, error: recErr } = await supabase
          .from('container_receptions')
          .insert({
            purchase_order_id: selectedPO.id,
            supplier_id: selectedPO.supplier_id || null,
            warehouse_id: defaultWhId,
            status: 'draft',
            created_by: user?.id || null,
            ...headerPatch,
          })
          .select('id')
          .single();
        if (recErr || !newRec) throw recErr || new Error('Could not create document vault');
        receptionId = newRec.id;
      }

      // Overwrite/replace previous versions ONLY within the active shipment (never touch other partial shipments!)
      const currentShipmentDocs = filterDocsForShipment(
        latestPoDocsRef.current || poDocs,
        activeShId,
        isFirstSh
      );
      // Overwrite/replace previous versions ONLY for single-file slots (invoice, packing_list) within the active shipment;
      // pi_confirmation & certificate allow multiple files (e.g. 2 Proforma Invoices in a consolidated Multi-PO shipment)!
      if (['invoice', 'packing_list'].includes(slotType)) {
        const existingSlotDocs = currentShipmentDocs.filter((d) => d.file_type === slotType);
        if (existingSlotDocs.length > 0) {
          const oldPaths = existingSlotDocs.map((d) => d.storage_path).filter(Boolean);
          const oldIds = existingSlotDocs.map((d) => d.id).filter(Boolean);
          if (oldPaths.length > 0) {
            await supabase.storage.from('reception-docs').remove(oldPaths);
          }
          if (oldIds.length > 0) {
            await supabase.from('reception_documents').delete().in('id', oldIds);
          }
        }
      }

      const ext = file.name.split('.').pop();
      const path = buildShipmentDocStoragePath(receptionId, activeShId, slotType, ext);
      const { error: upErr } = await supabase.storage
        .from('reception-docs')
        .upload(path, file, { contentType: file.type });
      if (upErr) throw upErr;

      const { data: docRow, error: dbErr } = await supabase
        .from('reception_documents')
        .insert({
          reception_id: receptionId,
          file_name: file.name,
          file_type: slotType,
          storage_path: path,
          uploaded_by: user?.id || null,
        })
        .select('*')
        .single();
      if (dbErr) throw dbErr;

      const replacedIds = new Set(
        ['invoice', 'packing_list'].includes(slotType)
          ? currentShipmentDocs.filter((d) => d.file_type === slotType).map((d) => d.id)
          : []
      );
      const nextDocs = [...(latestPoDocsRef.current || poDocs).filter((d) => !replacedIds.has(d.id)), docRow];
      latestPoDocsRef.current = nextDocs;
      setPoDocs(nextDocs);

      // Smart Auto-Fill + immediate auto-save to Supabase
      if (['invoice', 'packing_list', 'pi_confirmation'].includes(slotType)) {
        await runSmartParseAndAutoSave(file, slotType);
      }

      showToast(`Document saved (latest version): ${file.name}`);
    } catch (err) {
      showToast('Upload error: ' + (err?.message || 'Error'));
    } finally {
      setUploadingSlot(null);
    }
  };

  const persistShipmentImmediately = async (nextAmb) => {
    if (!selectedPO || !nextAmb) return;
    const nextStage =
      nextAmb.invoiceNumber && (nextAmb.containers || []).length > 0
        ? 'docs_uploaded'
        : nextAmb.supplierAccepted
        ? 'in_production'
        : nextAmb.stage || 'po_issued';
    const finalAmb = {
      ...nextAmb,
      stage: nextStage,
      invoicePlaceOfIssue: nextAmb.invoicePlaceOfIssue || supplierRecord?.address || '',
    };
    // Server-enforced whitelist + CAS merge via authenticated API (no direct supplier UPDATE on purchase_orders)
    const res = await fetch('/api/comercio-exterior/supplier-shipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert',
        poId: selectedPO.id,
        shipment: pickSupplierEditableShipmentPayload(finalAmb),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      throw new Error(json?.error || 'Error saving document metadata');
    }
    // Update refs synchronously so subsequent files in a Bulk Upload ALWAYS merge on top of this update!
    latestAmbienteRef.current = json.activeShipment;
    latestShipmentsRef.current = json.shipments;
    setAmbiente(json.activeShipment);
    setShipmentsList(json.shipments);
    setPurchaseOrders((prev) =>
      prev.map((p) =>
        p.id === selectedPO.id
          ? { ...p, notes: json.updatedNotes, updated_at: json.updatedAt }
          : p
      )
    );
  };

  const runSmartParseAndAutoSave = async (fileObj, slotType) => {
    if (!fileObj || !selectedPO) return;
    try {
      const fd = new FormData();
      fd.append('file', fileObj);
      fd.append('docType', slotType);
      fd.append('loadingPorts', JSON.stringify(supplierPorts || []));
      fd.append(
        'poSkus',
        JSON.stringify(
          Array.from(
            new Set([
              ...(selectedPO.items || [])
                .map((it) => it.sku || it.products?.sku)
                .filter(Boolean),
              ...(supplierSkuMappings || [])
                .map((m) => m.supplier_sku)
                .filter(Boolean),
            ])
          )
        )
      );
      const parseRes = await fetch('/api/comercio-exterior/parse-supplier-doc', {
        method: 'POST',
        body: fd,
      });
      const parsed = await parseRes.json();
      const fields = parsed?.fields;
      if (fields && typeof fields === 'object') {
        const filledLabels = [];
        // Always read from latestAmbienteRef so bulk uploads accumulate cleanly instead of overwriting prior files!
        const nextAmb = { ...(latestAmbienteRef.current || ambiente) };
        const isCommercialInvoice = slotType === 'invoice';
        const isPackingList = slotType === 'packing_list';
        const isProforma = slotType === 'pi_confirmation';

        // Commercial Invoice is authoritative for Invoice #, Date, Total USD & Incoterm.
        // Packing List only fills those if currently empty; Proforma Invoice (PI) never overwrites Commercial Invoice fields.
        if (fields.invoiceNumber && !isProforma && (isCommercialInvoice || !nextAmb.invoiceNumber)) {
          nextAmb.invoiceNumber = fields.invoiceNumber;
          filledLabels.push(`Invoice # ${fields.invoiceNumber}`);
        }
        if (fields.invoiceDateIso && !isProforma && (isCommercialInvoice || !nextAmb.invoiceDate)) {
          nextAmb.invoiceDate = fields.invoiceDateIso;
          filledLabels.push(`Date ${fields.invoiceDateIso}`);
        }
        if (fields.incoterm && (isCommercialInvoice || !nextAmb.incoterm)) {
          nextAmb.incoterm = fields.incoterm;
          filledLabels.push(`INCOTERM ${fields.incoterm}`);
        }
        if (fields.portOfLoading && (isCommercialInvoice || !nextAmb.incotermPort)) {
          nextAmb.incotermPort = fields.portOfLoading;
          filledLabels.push(`Port ${fields.portOfLoading}`);
        }
        if (
          fields.finalInvoiceTotalUsd &&
          Number(fields.finalInvoiceTotalUsd) > 0 &&
          !isProforma &&
          (isCommercialInvoice || !Number(nextAmb.finalInvoiceTotalUsd))
        ) {
          nextAmb.finalInvoiceTotalUsd = String(fields.finalInvoiceTotalUsd);
          filledLabels.push(
            `Total USD $${Number(fields.finalInvoiceTotalUsd).toLocaleString('en-US', {
              minimumFractionDigits: 2,
            })}`
          );
        }
        if (fields.blNumber && !nextAmb.blNumber) {
          nextAmb.blNumber = fields.blNumber;
        }
        // Packing List is authoritative for Containers; Commercial Invoice only fills containers if empty
        if (
          Array.isArray(fields.containers) &&
          fields.containers.length > 0 &&
          (isPackingList || !(nextAmb.containers || []).length)
        ) {
          nextAmb.containers = fields.containers;
          const consolidatedForMatch = buildConsolidatedPoItems({
            primaryPo: selectedPO,
            primaryItems: selectedPO?.items || [],
            linkedPoIds: nextAmb.linkedPoIds || [],
            allOrders: purchaseOrders,
          });
          const cntSkuMap = extractSkuQtyMapFromContainers(
            fields.containers,
            consolidatedForMatch,
            supplierSkuMappings
          );
          if (cntSkuMap.totalMatchedQty > 0) {
            nextAmb.shippedQtyByItemId = Object.fromEntries(
              Object.entries(cntSkuMap.qtyByItemId).map(([k, v]) => [k, String(v)])
            );
            nextAmb.shippedQtyManualOverride = false;
          }
          filledLabels.push(`${fields.containers.length} container(s)`);
          setShowContainerPanel(true);
        }
        if (filledLabels.length > 0) {
          await persistShipmentImmediately(nextAmb);
          setAutoFillBanner((prev) =>
            prev
              ? `${prev} | ${fileObj.name}: ${filledLabels.join(' · ')}`
              : `Auto-filled & saved from ${fileObj.name}: ${filledLabels.join(' · ')}`
          );
        }
      }
    } catch {
      // Keep uploaded file cleanly even if parser couldn't extract fields
    }
  };

  const handleReparseStoredDoc = async (docRow) => {
    if (!docRow?.storage_path) return;
    setUploadingSlot(docRow.file_type);
    try {
      const { data: blob, error } = await supabase.storage
        .from('reception-docs')
        .download(docRow.storage_path);
      if (error || !blob) throw error || new Error('Could not read stored file');
      const fileObj = new File([blob], docRow.file_name, {
        type: blob.type || 'application/pdf',
      });
      await runSmartParseAndAutoSave(fileObj, docRow.file_type);
      showToast(`Auto-filled & saved from ${docRow.file_name}`);
    } catch (err) {
      showToast('Auto-fill error: ' + (err?.message || 'Error'));
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleDeleteStoredDoc = async (docRow) => {
    if (!docRow?.id) return;
    try {
      if (docRow.storage_path) {
        await supabase.storage.from('reception-docs').remove([docRow.storage_path]);
      }
      await supabase.from('reception_documents').delete().eq('id', docRow.id);
      setPoDocs((prev) => prev.filter((d) => d.id !== docRow.id));
      showToast(`Removed file: ${docRow.file_name}`);
    } catch (err) {
      showToast('Error removing file: ' + (err?.message || 'Error'));
    }
  };

  const handleBulkUploadDocs = async (files) => {
    const fileArr = Array.from(files || []).filter(Boolean);
    if (fileArr.length === 0 || !selectedPO) return;
    setAutoFillBanner('');
    // Process Commercial Invoice FIRST, then Packing List, then PI/other so authoritative fields always win cleanly
    const slotPriority = {
      invoice: 1,
      packing_list: 2,
      pi_confirmation: 3,
      certificate: 4,
    };
    const sorted = fileArr
      .map((file) => ({
        file,
        slot: classifyShippingDocumentSlot(file.name, 'manufacturer'),
      }))
      .sort((a, b) => (slotPriority[a.slot] || 9) - (slotPriority[b.slot] || 9));

    for (const { file, slot } of sorted) {
      await handleUploadDoc(file, slot);
    }
    if (sorted.length > 1) {
      showToast(`Uploaded & auto-classified ${sorted.length} files!`);
    }
  };

  const handleApplyExcelPaste = async (rawText) => {
    const consolidatedForPaste = buildConsolidatedPoItems({
      primaryPo: selectedPO,
      primaryItems: selectedPO?.items || [],
      linkedPoIds: ambiente?.linkedPoIds || [],
      allOrders: purchaseOrders,
    });
    const itemsWithMap = consolidatedForPaste.map((it) => {
      const m = supplierSkuMappings.find((x) => x.product_id === it.product_id);
      return {
        ...it,
        sku: it.products?.sku || it.sku || '',
        supplier_sku: m?.supplier_sku || '',
      };
    });
    const parsed = parseExcelPasteContainers(rawText || excelPasteText, {
      defaultDispatch: '-00',
      skuMappings: supplierSkuMappings,
      poItems: itemsWithMap,
    });
    if (parsed.length === 0) {
      showToast('No valid container numbers detected (e.g. WHSU8155936). Copy rows from Excel and paste here.');
      return;
    }
    const cntSkuMap = extractSkuQtyMapFromContainers(
      parsed,
      consolidatedForPaste,
      supplierSkuMappings
    );
    const nextAmb = {
      ...ambiente,
      containers: parsed,
      ...(cntSkuMap.totalMatchedQty > 0
        ? {
            shippedQtyByItemId: Object.fromEntries(
              Object.entries(cntSkuMap.qtyByItemId).map(([k, v]) => [k, String(v)])
            ),
            shippedQtyManualOverride: false,
          }
        : {}),
    };
    setExcelPasteText('');
    setShowContainerPanel(true);
    await persistShipmentImmediately(nextAmb);
    showToast(`Imported & saved ${parsed.length} container(s) from Excel paste!`);
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-slate-500 gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-[#6a9a04]" />
        <p className="font-medium">Loading Supplier / Manufacturer Portal...</p>
      </div>
    );
  }

  // INTERNATIONAL MANUFACTURER PORTAL (BILINGUAL EN / ES)
  if (supplierRecord && supplierRecord.type === 'manufacturer') {
    const ownItems = selectedPO?.items || [];
    const getConsolidatedItemsForSh = (sh) =>
      buildConsolidatedPoItems({
        primaryPo: selectedPO,
        primaryItems: ownItems,
        linkedPoIds: sh?.linkedPoIds || [],
        allOrders: purchaseOrders,
      });
    const consolidatedItems = getConsolidatedItemsForSh(ambiente);
    const items = augmentPoItemsWithContainerExtras({
      poItems: consolidatedItems,
      shipments: ambiente ? [ambiente] : shipmentsList,
      supplierSkuMappings,
    });
    const linkedPoOrders = purchaseOrders.filter((o) =>
      (ambiente?.linkedPoIds || []).map(String).includes(String(o.id))
    );
    const linkableOtherPos = purchaseOrders.filter(
      (o) =>
        selectedPO &&
        String(o.id) !== String(selectedPO.id) &&
        !(ambiente?.linkedPoIds || []).map(String).includes(String(o.id))
    );
    const handleSupplierLinkPo = async (secondaryPoId) => {
      if (!secondaryPoId || !selectedPO) return;
      const target = purchaseOrders.find((o) => String(o.id) === String(secondaryPoId));
      if (!target) return;
      const currLinked = Array.isArray(ambiente?.linkedPoIds) ? ambiente.linkedPoIds.map(String) : [];
      if (currLinked.includes(String(secondaryPoId))) return;
      const nextAmb = {
        ...ambiente,
        linkedPoIds: [...currLinked, String(secondaryPoId)],
      };
      await persistShipmentImmediately(nextAmb);
      showToast(
        `Consolidated ${target.po_number} into this shipment! Upload your Commercial Invoice & Packing List once here.`
      );
    };
    const handleSupplierUnlinkPo = async (secondaryPoId) => {
      const target = purchaseOrders.find((o) => String(o.id) === String(secondaryPoId));
      const targetItemIds = new Set((target?.items || []).map((it) => String(it.id)));
      const nextQtyMap = { ...(ambiente?.shippedQtyByItemId || {}) };
      for (const k of Object.keys(nextQtyMap)) {
        if (targetItemIds.has(String(k))) delete nextQtyMap[k];
      }
      const nextAmb = {
        ...ambiente,
        linkedPoIds: (ambiente?.linkedPoIds || []).filter(
          (id) => String(id) !== String(secondaryPoId)
        ),
        shippedQtyByItemId: nextQtyMap,
      };
      await persistShipmentImmediately(nextAmb);
      if (target) showToast(`Removed ${target.po_number} from this shipment.`);
    };
    const totalPoUsd = items.reduce(
      (s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price_usd) || 0),
      0
    );

    const bookingModalPo = purchaseOrders.find((o) => String(o.id) === String(bookingModalPoId)) || null;
    const handleBookingSentCallback = (resJson) => {
      const updatedMap = new Map(
        (resJson?.updatedPos || []).map((u) => [String(u.poId), u])
      );
      if (updatedMap.size > 0) {
        setPurchaseOrders((prev) =>
          prev.map((po) => {
            const u = updatedMap.get(String(po.id));
            return u
              ? { ...po, notes: u.updatedNotes, updated_at: u.updatedAt }
              : po;
          })
        );
        if (selectedPO && updatedMap.has(String(selectedPO.id))) {
          const u = updatedMap.get(String(selectedPO.id));
          const refreshedShs = extractShipmentsFromPO(
            { ...selectedPO, notes: u.updatedNotes },
            supplierRecord
          );
          setShipmentsList(refreshedShs);
          const active =
            refreshedShs.find((s) => s.shipmentId === selectedShipmentId) || refreshedShs[0];
          if (active) setAmbiente(active);
        }
      }
      showToast(
        `Booking Request sent to Forwarder (${(resJson?.sentTo || []).join(', ')})!`
      );
    };

    return (
      <div className="max-w-[1450px] mx-auto space-y-5 pb-10">
        {toast && (
          <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#8cc63f]" />
            <span>{toast}</span>
          </div>
        )}

        <SupplierBookingModal
          isOpen={Boolean(bookingModalPo)}
          onClose={() => setBookingModalPoId('')}
          primaryPo={bookingModalPo}
          allPurchaseOrders={purchaseOrders}
          supplier={supplierRecord}
          bookingConfig={bookingConfig}
          supplierSkuMappings={supplierSkuMappings}
          supplierPorts={supplierPorts}
          onBookingSent={handleBookingSentCallback}
        />

        {/* Header */}
        <header className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#6a9a04]/10 border border-[#6a9a04]/20 flex items-center justify-center text-[#6a9a04]">
              <Factory className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
                International Manufacturer Portal · Greenland Products Foreign Trade
              </span>
              <h1 className="text-xl font-black text-slate-900 m-0">
                {supplierRecord.company_name || supplierRecord.short_name}
              </h1>
            </div>
          </div>
          <div className="text-right text-xs text-slate-600 font-mono">
            <div>
              <strong>Tax ID:</strong> {supplierRecord.tax_id || 'Pending'}
            </div>
            <div className="max-w-md truncate">
              <strong>Address:</strong> {supplierRecord.address || 'Pending'}
            </div>
          </div>
        </header>

        {/* Top-Level Manufacturer Portal Switcher: Purchase Orders vs. Analytics & Open Backlog */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-2 shadow-sm flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPortalTab('orders')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black border-none cursor-pointer transition-all ${
                portalTab === 'orders'
                  ? 'bg-[#6a9a04] text-white shadow-sm'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>Purchase Orders &amp; Shipments ({purchaseOrders.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setPortalTab('analytics')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black border-none cursor-pointer transition-all ${
                portalTab === 'analytics'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Analytics, Fill Rate &amp; Backlog</span>
            </button>
          </div>
          {selectedPO && portalTab === 'orders' && (
            <button
              type="button"
              onClick={() => setBookingModalPoId(selectedPO.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-black border-none cursor-pointer shadow-xs"
            >
              <Ship className="w-4 h-4" />
              <span>Request Booking (托书) · {selectedPO.po_number}</span>
            </button>
          )}
        </div>

        {portalTab === 'analytics' ? (
          <SupplierAnalyticsView
            purchaseOrders={purchaseOrders}
            supplier={supplierRecord}
            supplierSkuMappings={supplierSkuMappings}
            onOpenPo={(poId) => {
              setSelectedPoId(poId);
              setPortalTab('orders');
            }}
            onRequestBookingForPo={(poId) => setBookingModalPoId(poId)}
          />
        ) : (
        <>

        {/* 1. Manufacturer Fiscal & Address Compliance Card (Mandatory for Mexican Customs Pedimento) */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-black text-slate-900 m-0">
                  1. Factory Official Information for Mexican Customs (Datos Fiscales y Domicilio para Pedimento)
                </h2>
                {isProfileLocked ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase">
                    <Lock className="w-3 h-3" />
                    Official Customs Details Confirmed & Locked
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black uppercase">
                    Action Required on First Login: Verify & Confirm
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 m-0 mt-0.5">
                {isProfileLocked
                  ? `Locked on ${
                      profileConfirmedAt ? profileConfirmedAt.slice(0, 10) : 'confirmation'
                    } to prevent accidental edits against your Master Supply Agreement and Mexican Customs COVE records. Contact Greenland Foreign Trade if you need to request an official change.`
                  : 'First-Login Verification: Please review that your Legal Company Name, Tax ID (Unified Social Credit Code), Full Address, and Postal/Zip Code match your Commercial Invoices exactly, then click "Confirm & Lock Official Customs Details".'}
              </p>
            </div>
            {isProfileLocked ? (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-100 text-slate-600 border border-slate-200 text-xs font-bold select-none">
                <Lock className="w-3.5 h-3.5 text-emerald-600" />
                <span>Confirmed & Locked (Bloqueado)</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSaveCompanyProfile}
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold border-none cursor-pointer shadow-sm"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {savingProfile
                  ? 'Confirming & Locking...'
                  : 'Confirm & Lock Official Customs Details'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Legal Company Name (Razón Social) *
              </label>
              <input
                type="text"
                disabled={isProfileLocked}
                value={profileForm.company_name}
                onChange={(e) =>
                  setProfileForm((p) => ({ ...p, company_name: e.target.value }))
                }
                className={`w-full px-2.5 py-1.5 rounded-lg border font-bold text-xs ${
                  isProfileLocked
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Tax ID / Unified Social Credit Code *
              </label>
              <input
                type="text"
                disabled={isProfileLocked}
                value={profileForm.tax_id}
                onChange={(e) => setProfileForm((p) => ({ ...p, tax_id: e.target.value }))}
                className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-xs ${
                  isProfileLocked
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Postal Code / Zip Code (C.P.) *
              </label>
              <input
                type="text"
                disabled={isProfileLocked}
                placeholder="e.g. 523181"
                value={profileForm.zip_code}
                onChange={(e) => setProfileForm((p) => ({ ...p, zip_code: e.target.value }))}
                className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-xs ${
                  isProfileLocked
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Default INCOTERM
              </label>
              <select
                disabled={isProfileLocked}
                value={profileForm.default_incoterm}
                onChange={(e) =>
                  setProfileForm((p) => ({ ...p, default_incoterm: e.target.value }))
                }
                className={`w-full px-2.5 py-1.5 rounded-lg border font-bold text-xs ${
                  isProfileLocked
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              >
                <option value="FOB">FOB</option>
                <option value="EXW">EXW</option>
                <option value="CIF">CIF</option>
                <option value="CFR">CFR</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[10px] font-bold text-slate-500 uppercase">
                Full Registered Factory Address (Domicilio Completo: Building, Street, No., Town/District, City, Province, Country, Zip Code) *
              </label>
              <input
                type="text"
                disabled={isProfileLocked}
                value={profileForm.address}
                onChange={(e) => setProfileForm((p) => ({ ...p, address: e.target.value }))}
                className={`w-full px-2.5 py-1.5 rounded-lg border font-mono text-xs ${
                  isProfileLocked
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>
          </div>
        </section>

        {/* 2. Purchase Orders Selector */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black text-slate-900 m-0">
              2. Assigned Purchase Orders — My Orders ({purchaseOrders.length})
            </h2>
          </div>

          {poLoadError ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              Unable to load Purchase Orders: {poLoadError}
            </div>
          ) : purchaseOrders.length === 0 ? (
            <div className="p-8 text-center text-slate-400">
              No Purchase Orders assigned to this manufacturer yet.
            </div>
          ) : (
            <>
              {(() => {
                const hostByChildPoId = new Map();
                for (const o of purchaseOrders) {
                  const oShs =
                    o.id === selectedPO?.id && shipmentsList.length > 0
                      ? shipmentsList
                      : extractShipmentsFromPO(o);
                  for (const sh of oShs) {
                    for (const lid of sh.linkedPoIds || []) {
                      if (String(lid) !== String(o.id) && !hostByChildPoId.has(String(lid))) {
                        hostByChildPoId.set(String(lid), {
                          hostPoNumber: o.po_number,
                          invoiceNumber: sh.invoiceNumber || '',
                        });
                      }
                    }
                  }
                }

                const classifiedPos = purchaseOrders.map((po) => {
                  const poShs =
                    po.id === selectedPO?.id && shipmentsList.length > 0
                      ? shipmentsList
                      : extractShipmentsFromPO(po, supplierRecord);
                  const amb = po.id === selectedPO?.id ? ambiente : poShs[0] || extractAmbienteFromPO(po);
                  const hostInfo = hostByChildPoId.get(String(po.id)) || null;
                  const docStatus = classifyPoDocumentationStatus({
                    shipments: poShs,
                    consolidatedHost: hostInfo,
                    poItems: po.items || [],
                    supplierSkuMappings,
                  });
                  return { po, poShs, amb, hostInfo, docStatus };
                });

                const pendingCount = classifiedPos.filter((x) => x.docStatus.bucket === 'pending').length;
                const completedCount = classifiedPos.filter((x) => x.docStatus.bucket === 'completed').length;
                const visiblePos = classifiedPos.filter((x) => {
                  if (poDocFilter === 'pending') return x.docStatus.bucket === 'pending';
                  if (poDocFilter === 'completed') return x.docStatus.bucket === 'completed';
                  return true;
                });

                return (
                  <div className="space-y-3">
                    {/* Filter Tabs + Color Legend */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPoDocFilter('pending')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-all ${
                            poDocFilter === 'pending'
                              ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Pending Action ({pendingCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPoDocFilter('completed')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-all ${
                            poDocFilter === 'completed'
                              ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                              : 'bg-emerald-50/70 text-emerald-800 border-emerald-200 hover:bg-emerald-50'
                          }`}
                        >
                          ✓ Docs Submitted ({completedCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPoDocFilter('all')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-all ${
                            poDocFilter === 'all'
                              ? 'bg-[#6a9a04] text-white border-[#6a9a04] shadow-sm'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-white'
                          }`}
                        >
                          All Orders ({purchaseOrders.length})
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded-full bg-white border border-slate-400 inline-block" /> Pending
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-300 border border-amber-500 inline-block" /> In Progress
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 border border-emerald-600 inline-block" /> Docs Complete
                        </span>
                      </div>
                    </div>

                    {visiblePos.length === 0 ? (
                      <div className="p-5 rounded-xl bg-emerald-50/60 border border-emerald-200 text-center space-y-2">
                        <div className="text-xs font-bold text-emerald-900">
                          {poDocFilter === 'pending'
                            ? 'All Purchase Orders have documentation submitted!'
                            : 'No Purchase Orders with complete documentation yet.'}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPoDocFilter('all')}
                          className="px-3 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-[11px] font-bold cursor-pointer hover:bg-emerald-50"
                        >
                          View All Orders ({purchaseOrders.length})
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {visiblePos.map(({ po, poShs, amb, hostInfo, docStatus }) => {
                          const isSel = po.id === selectedPO?.id;
                          const isConsolidated = docStatus.status === 'consolidated';
                          const isComplete = docStatus.status === 'complete';
                          const isPartial = docStatus.status === 'partial';
                          const poBookings = (poShs || []).flatMap((s) =>
                            Array.isArray(s.bookingRequests) ? s.bookingRequests : []
                          );
                          const latestPoBooking =
                            poBookings.length > 0 ? poBookings[poBookings.length - 1] : null;
                          const poDestPort = normalizeDestinationPort(po);
                          const childNums = (amb.linkedPoIds || [])
                            .map((lid) => purchaseOrders.find((o) => String(o.id) === String(lid))?.po_number)
                            .filter(Boolean);

                          const cardStyle = isComplete
                            ? 'bg-emerald-50 text-emerald-950 border-emerald-300 hover:bg-emerald-100/70'
                            : isConsolidated
                            ? 'bg-indigo-50 text-indigo-950 border-indigo-200 hover:bg-indigo-100/60'
                            : isPartial
                            ? 'bg-amber-50 text-amber-950 border-amber-300 hover:bg-amber-100/70'
                            : 'bg-white text-slate-800 border-slate-300 hover:border-slate-400';

                          const badgeLabel = isComplete
                            ? '✓ Docs Complete'
                            : isConsolidated
                            ? '✓ Consolidated'
                            : isPartial
                            ? docStatus.totalRemaining > 0
                              ? `Partial · ${docStatus.totalRemaining.toLocaleString('en-US')} left`
                              : 'In Progress'
                            : 'Pending';

                          const badgeStyle = isComplete
                            ? 'bg-emerald-600 text-white'
                            : isConsolidated
                            ? 'bg-indigo-600 text-white'
                            : isPartial
                            ? 'bg-amber-500 text-white'
                            : 'bg-slate-100 text-slate-600 border border-slate-200';

                          return (
                            <button
                              key={po.id}
                              type="button"
                              onClick={() => setSelectedPoId(po.id)}
                              className={`px-3.5 py-2 rounded-xl border text-left cursor-pointer transition-all ${cardStyle} ${
                                isSel
                                  ? 'ring-2 ring-[#6a9a04] border-[#6a9a04] shadow-md'
                                  : ''
                              }`}
                            >
                              <div className="font-mono font-black text-xs flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5">
                                  <span>{po.po_number}</span>
                                  {childNums.length > 0 && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900">
                                      + {childNums.join(', ')}
                                    </span>
                                  )}
                                </span>
                                <span className={`text-[9px] font-sans font-extrabold px-1.5 py-0.5 rounded-full whitespace-nowrap ${badgeStyle}`}>
                                  {badgeLabel}
                                </span>
                              </div>
                              <div className="text-[10px] mt-0.5 opacity-80">
                                {isConsolidated
                                  ? `Consolidated in ${hostInfo.hostPoNumber}${hostInfo.invoiceNumber ? ` · Inv ${hostInfo.invoiceNumber}` : ''}`
                                  : `Invoice: ${amb.invoiceNumber || 'Pending'} · Containers: ${docStatus.totalContainers}${docStatus.shipmentsCount > 1 ? ` · ${docStatus.shipmentsCount} shipments` : ''}`}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded bg-slate-900/10 text-slate-700">
                                  {po.destination_code ? `${po.destination_code} → ` : ''}
                                  {poDestPort}
                                </span>
                                {latestPoBooking && (
                                  <span className="text-[9px] font-sans font-extrabold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 border border-indigo-200">
                                    🚢 Booking {latestPoBooking.containerCount}×{latestPoBooking.containerType}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {selectedPO && (
                <div className="space-y-4 pt-3 border-t border-slate-200">
                  {/* Partial Shipments Bar (1 PO -> N Shipments) + PO Remaining Balance */}
                  {(() => {
                    const crossPo = computeCrossPoOutboundShipments({
                      targetPo: selectedPO,
                      allOrders: purchaseOrders,
                      manufacturers: supplierRecord ? [supplierRecord] : [],
                      supplierSkuMappings,
                    });
                    const poFulfillment = computePoFulfillmentSummary(
                      ownItems,
                      shipmentsList,
                      supplierSkuMappings,
                      crossPo.externalShippedByItemId,
                      getConsolidatedItemsForSh
                    );
                    const hasVariance =
                      poFulfillment.netDiff !== 0 || poFulfillment.varianceItems.length > 0;
                    return (
                      <div className="space-y-2">
                        {crossPo.externalShipments.length > 0 && (
                          <div className="px-3 py-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-950 font-semibold flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <strong>Consolidated Multi-PO notice:</strong>{' '}
                              <strong>{crossPo.totalExternalUnits.toLocaleString('en-US')} pcs</strong> of {selectedPO.po_number} are already shipped consolidated under{' '}
                              {crossPo.externalShipments
                                .map((e) => `${e.hostPoNumber}${e.blNumber ? ` (BL ${e.blNumber})` : ''}`)
                                .join(', ')}
                              . <strong>Do not upload duplicate documents here</strong> — balance below already reflects this shipment.
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {crossPo.externalShipments.map((ext) => (
                                <button
                                  key={`${ext.hostPoId}-${ext.shipmentId}`}
                                  type="button"
                                  onClick={() => setSelectedPoId(ext.hostPoId)}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-mono text-[10.5px] font-extrabold border-none cursor-pointer"
                                >
                                  Open {ext.hostPoNumber} →
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {/* Multi-PO Consolidation Selector for Manufacturer */}
                        <div className="px-3 py-2 rounded-xl bg-white border border-indigo-200/80 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-800">
                              Multi-PO Shipment:
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white font-mono text-[10px] font-bold">
                              {selectedPO.po_number} (Primary)
                            </span>
                            {linkedPoOrders.map((lpo) => (
                              <span
                                key={lpo.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-300 font-mono text-[10px] font-extrabold"
                              >
                                <span>+ {lpo.po_number}</span>
                                <button
                                  type="button"
                                  onClick={() => handleSupplierUnlinkPo(lpo.id)}
                                  title={`Remove ${lpo.po_number}`}
                                  className="text-indigo-500 hover:text-rose-600 bg-transparent border-none cursor-pointer p-0 font-black"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                            {linkedPoOrders.length === 0 && (
                              <span className="text-[10.5px] text-slate-500">
                                Combining 2+ POs in the same Commercial Invoice & BL? Link them here so you only upload documents once.
                              </span>
                            )}
                          </div>
                          {linkableOtherPos.length > 0 && (
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) handleSupplierLinkPo(e.target.value);
                              }}
                              className="px-2.5 py-1 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-950 text-[11px] font-extrabold cursor-pointer"
                            >
                              <option value="">+ Consolidate another PO in this shipment...</option>
                              {linkableOtherPos.map((o) => {
                                const totalU = (o.items || []).reduce(
                                  (s, i) => s + (Number(i.quantity) || 0),
                                  0
                                );
                                return (
                                  <option key={o.id} value={o.id}>
                                    {o.po_number} · {(o.items || []).length} SKUs ({totalU.toLocaleString('en-US')} pcs)
                                  </option>
                                );
                              })}
                            </select>
                          )}
                        </div>
                      <div className="p-3 rounded-xl bg-violet-50/70 border border-violet-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-violet-900 mr-1">
                            Shipments for {selectedPO.po_number}:
                          </span>
                          {shipmentsList.map((sh) => {
                            const isActive = sh.shipmentId === ambiente.shipmentId;
                            return (
                              <div key={sh.shipmentId} className="inline-flex items-center">
                                <button
                                  type="button"
                                  onClick={() => handleSelectShipment(sh.shipmentId)}
                                  className={`px-3 py-1.5 text-xs font-extrabold border cursor-pointer transition-all ${
                                    shipmentsList.length > 1 ? 'rounded-l-lg border-r-0' : 'rounded-lg'
                                  } ${
                                    isActive
                                      ? 'bg-violet-700 text-white border-violet-700 shadow-xs'
                                      : 'bg-white text-violet-950 border-violet-200 hover:bg-violet-100'
                                  }`}
                                >
                                  Shipment #{sh.shipmentIndex} ·{' '}
                                  {sh.invoiceNumber || 'Pending Invoice'} ({(sh.containers || []).length} CNT)
                                </button>
                                {shipmentsList.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePartialShipment(sh.shipmentId)}
                                    title={`Delete Shipment #${sh.shipmentIndex}`}
                                    className={`px-2 py-1.5 rounded-r-lg text-xs font-black border cursor-pointer transition-all ${
                                      isActive
                                        ? 'bg-violet-800 hover:bg-rose-600 text-white border-violet-700'
                                        : 'bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border-violet-200'
                                    }`}
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            );
                          })}
                          <button
                            type="button"
                            onClick={handleAddPartialShipment}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold border-none cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>New Partial Shipment</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setBookingModalPoId(selectedPO.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-xs"
                          >
                            <Ship className="w-3.5 h-3.5" />
                            <span>Request Booking (托书)</span>
                          </button>
                        </div>

                        <div className="text-[11px] font-mono font-bold text-violet-900 flex flex-wrap items-center gap-1.5">
                          <span>
                            PO Balance: Ordered {poFulfillment.totalOrdered.toLocaleString('en-US')} ·
                            Shipped {poFulfillment.totalShipped.toLocaleString('en-US')} ·
                          </span>
                          {poFulfillment.totalShipped === 0 ? (
                            <span className="text-slate-600 font-black">
                              Pending {poFulfillment.totalOrdered.toLocaleString('en-US')} PZA
                            </span>
                          ) : !hasVariance ? (
                            <span className="text-emerald-700 font-black">✓ Exact (0 diff)</span>
                          ) : (
                            <>
                              <span
                                className={
                                  poFulfillment.netDiff < 0
                                    ? 'text-amber-700 font-black'
                                    : poFulfillment.netDiff > 0
                                    ? 'text-blue-700 font-black'
                                    : 'text-amber-700 font-black'
                                }
                              >
                                Diff {poFulfillment.netDiff > 0 ? '+' : ''}
                                {poFulfillment.netDiff.toLocaleString('en-US')} PZA
                              </span>
                              {poFulfillment.varianceItems.length > 0 && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-amber-100/90 border border-amber-300 text-amber-900 text-[10px] font-extrabold"
                                  title={poFulfillment.varianceItems
                                    .map(
                                      (v) =>
                                        `${v.sku}: Ordered ${v.ordered}, Shipped ${v.shipped} (${v.diff > 0 ? '+' : ''}${v.diff})`
                                    )
                                    .join(' | ')}
                                >
                                  {poFulfillment.varianceItems
                                    .map((v) => `${v.sku} ${v.diff > 0 ? '+' : ''}${v.diff}`)
                                    .join(' · ')}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                      </div>
                    );
                  })()}

                  {(() => {
                    const poBookings = (shipmentsList || []).flatMap((s) =>
                      Array.isArray(s.bookingRequests) ? s.bookingRequests : []
                    );
                    const latestBk = poBookings.length > 0 ? poBookings[poBookings.length - 1] : null;
                    if (!latestBk) return null;
                    return (
                      <div className="p-3 rounded-xl bg-indigo-50/80 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-700 text-white font-mono text-[10px] font-black">
                            <Ship className="w-3 h-3" /> BOOKING SENT
                          </span>
                          <span className="font-mono font-black text-indigo-950">
                            {latestBk.containerCount}×{latestBk.containerType} · {latestBk.portOfLoading} → {latestBk.portOfDischarge}
                          </span>
                          <span className="text-indigo-900">
                            Ready: <strong>{latestBk.readyDate}</strong>
                            {latestBk.milestones?.targetEtd && (
                              <> · Est. ETD <strong>{latestBk.milestones.targetEtd}</strong> · CUT SI {latestBk.milestones.cutSi} · CUT OFF {latestBk.milestones.cutOff}</>
                            )}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBookingModalPoId(selectedPO.id)}
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-300 text-[11px] font-bold cursor-pointer"
                        >
                          View / Send New Booking
                        </button>
                      </div>
                    );
                  })()}

                  {autoFillBanner && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{autoFillBanner}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setAutoFillBanner('')}
                        className="text-emerald-700 bg-transparent border-none cursor-pointer text-xs font-black"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {/* Step A (Upload First -> Auto-Fill) & Step B (Quick 1-Click Verify) */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* A) Confirm PO & Upload Shipment Documents (Excel / PDF Auto-Fill) */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-black uppercase text-slate-800 block">
                            A) Confirm PO & Upload Documents (Auto-Fill)
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Upload your Excel (.xlsx) or PDF — Invoice #, Date, Port & Containers auto-fill automatically.
                          </span>
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(ambiente.supplierAccepted)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              updateCurrentShipment((prev) => ({
                                ...prev,
                                supplierAccepted: checked,
                                supplierAcceptedAt: checked
                                  ? prev.supplierAcceptedAt ||
                                    new Date().toLocaleDateString('es-MX')
                                  : '',
                              }));
                            }}
                          />
                          <span>Confirm & Accept PO ({selectedPO.po_number})</span>
                        </label>
                      </div>

                      {/* Bulk Multi-File Upload Dropzone (Auto-classifies PI, Invoice, Packing List, Certs) */}
                      <label
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (e.dataTransfer?.files?.length) {
                            handleBulkUploadDocs(e.dataTransfer.files);
                          }
                        }}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-violet-50/80 hover:bg-violet-100/70 border-2 border-dashed border-violet-300 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <Sparkles className="w-4 h-4 text-violet-700 shrink-0" />
                          <div>
                            <div className="font-black text-violet-950">
                              Quick Bulk Upload — Select or Drop Multiple Files at Once
                            </div>
                            <div className="text-[10.5px] text-violet-800/80">
                              Select your PI + Commercial Invoice + Packing List together — auto-sorted & auto-filled!
                            </div>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-700 text-white text-xs font-extrabold shrink-0">
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingSlot ? 'Processing...' : 'Select Multiple Files'}
                        </span>
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          accept=".pdf,.xlsx,.xls,.csv,.jpg,.png"
                          disabled={Boolean(uploadingSlot)}
                          onChange={(e) => {
                            if (e.target.files?.length) {
                              handleBulkUploadDocs(e.target.files);
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>

                      {[
                        {
                          type: 'pi_confirmation',
                          label: '1. Signed Proforma Invoice (PI) / PO Confirmation',
                        },
                        {
                          type: 'invoice',
                          label: '2. Commercial Invoice (Excel .xlsx or PDF) — Auto-fills fields →',
                        },
                        {
                          type: 'packing_list',
                          label: '3. Packing List / Container Breakdown (Excel .xlsx or PDF)',
                        },
                        {
                          type: 'certificate',
                          label: '4. Certificate of Origin / Quality / Other (Optional)',
                        },
                      ].map((slot) => {
                        const shipmentScopedDocs = filterDocsForShipment(
                          poDocs,
                          ambiente?.shipmentId || selectedShipmentId || 'emb-1',
                          (ambiente?.shipmentIndex || 1) === 1
                        );
                        const docsForSlot = shipmentScopedDocs.filter((d) => d.file_type === slot.type);
                        return (
                          <div
                            key={slot.type}
                            className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-slate-800">{slot.label}</div>
                              {docsForSlot.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  {docsForSlot.map((doc) => (
                                    <span
                                      key={doc.id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] text-emerald-800 font-bold"
                                    >
                                      <span className="truncate max-w-[170px]">✓ {doc.file_name}</span>
                                      {['invoice', 'packing_list', 'pi_confirmation'].includes(
                                        slot.type
                                      ) && (
                                        <button
                                          type="button"
                                          onClick={() => handleReparseStoredDoc(doc)}
                                          disabled={uploadingSlot === slot.type}
                                          title="Re-read this file and auto-fill fields"
                                          className="px-1.5 py-0.2 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[9px] font-extrabold border-none cursor-pointer"
                                        >
                                          ⚡ Auto-fill
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteStoredDoc(doc)}
                                        title="Remove file"
                                        className="text-rose-500 hover:text-rose-700 bg-transparent border-none cursor-pointer font-black px-0.5"
                                      >
                                        ×
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold cursor-pointer shrink-0">
                              <Upload className="w-3.5 h-3.5" />
                              <span>
                                {uploadingSlot === slot.type
                                  ? 'Reading...'
                                  : docsForSlot.length > 0 &&
                                    !['certificate', 'pi_confirmation'].includes(slot.type)
                                  ? 'Replace File'
                                  : docsForSlot.length > 0
                                  ? '+ Add File(s)'
                                  : 'Upload Excel / PDF'}
                              </span>
                              <input
                                type="file"
                                multiple={['certificate', 'pi_confirmation'].includes(slot.type)}
                                className="hidden"
                                accept=".pdf,.xlsx,.xls,.csv,.jpg,.png"
                                disabled={uploadingSlot === slot.type}
                                onChange={(e) => {
                                  const files = Array.from(e.target.files || []);
                                  if (files.length === 1) {
                                    handleUploadDoc(files[0], slot.type);
                                  } else if (files.length > 1) {
                                    (async () => {
                                      for (const f of files) {
                                        await handleUploadDoc(f, slot.type);
                                      }
                                    })();
                                  }
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>
                        );
                      })}
                    </div>

                    {/* B) Quick Verify Commercial Invoice Summary (Minimal Typing) */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black uppercase text-slate-800">
                          B) Verify Invoice Details (Auto-Filled · 1-Click Select)
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Brand: {ambiente.brandName || importerBrands[0] || 'GREENLAND'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            1. Commercial Invoice Number (No. Factura) *
                          </label>
                          <input
                            type="text"
                            placeholder="Auto-filled on upload"
                            value={ambiente.invoiceNumber || ''}
                            onChange={(e) => setAmbField('invoiceNumber', e.target.value)}
                            className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-xs ${
                              validationErrors.includes('Commercial Invoice Number (No. Factura)')
                                ? 'border-rose-500 bg-rose-50/50'
                                : 'border-slate-300 bg-white'
                            }`}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            2. Invoice Date (Select Calendar) *
                          </label>
                          <input
                            type="date"
                            value={toIsoDateInput(ambiente.invoiceDate)}
                            onChange={(e) => setAmbField('invoiceDate', e.target.value)}
                            className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-xs ${
                              validationErrors.includes('Invoice Date')
                                ? 'border-rose-500 bg-rose-50/50'
                                : 'border-slate-300 bg-white'
                            }`}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            3. INCOTERM *
                          </label>
                          <select
                            value={ambiente.incoterm || ''}
                            onChange={(e) => setAmbField('incoterm', e.target.value)}
                            className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-xs ${
                              validationErrors.includes('INCOTERM')
                                ? 'border-rose-500 bg-rose-50/50'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            <option value="">-- Select INCOTERM --</option>
                            <option value="FOB">FOB</option>
                            <option value="EXW">EXW</option>
                            <option value="CIF">CIF</option>
                            <option value="CFR">CFR</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            4. Port of Loading (Puerto de Embarque) *
                          </label>
                          {supplierPorts.length > 0 ? (
                            <select
                              value={ambiente.incotermPort || ''}
                              onChange={(e) => setAmbField('incotermPort', e.target.value)}
                              className={`w-full px-2.5 py-1.5 rounded-lg border font-bold text-xs ${
                                validationErrors.includes('Port of Loading (POL)')
                                  ? 'border-rose-500 bg-rose-50/50 text-rose-900'
                                  : !ambiente.incotermPort
                                  ? 'border-amber-400 bg-amber-50/40 text-amber-900'
                                  : 'border-slate-300 bg-white text-slate-900'
                              }`}
                            >
                              <option value="">-- Select Port of Loading (Required) --</option>
                              {!supplierPorts.includes(ambiente.incotermPort) &&
                                ambiente.incotermPort && (
                                  <option value={ambiente.incotermPort}>
                                    {ambiente.incotermPort}
                                  </option>
                                )}
                              {supplierPorts.map((port) => (
                                <option key={port} value={port}>
                                  {port}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              placeholder="Select or enter loading port (Required)"
                              value={ambiente.incotermPort || ''}
                              onChange={(e) => setAmbField('incotermPort', e.target.value)}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs ${
                                validationErrors.includes('Port of Loading (POL)')
                                  ? 'border-rose-500 bg-rose-50/50'
                                  : !ambiente.incotermPort
                                  ? 'border-amber-400 bg-amber-50/40'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                          )}
                        </div>

                        {importerBrands.length > 1 && (
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600">
                              5. Brand / Marca
                            </label>
                            <select
                              value={ambiente.brandName || importerBrands[0]}
                              onChange={(e) => setAmbField('brandName', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                            >
                              {importerBrands.map((b) => (
                                <option key={b} value={b}>
                                  {b}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="block text-[10px] font-bold text-slate-600">
                            Original PO Value (USD)
                          </label>
                          <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100 font-mono font-bold text-xs text-slate-700">
                            USD ${totalPoUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 flex items-center justify-between gap-1">
                            <span>Final Commercial Invoice Value (USD) *</span>
                            {Number(ambiente.finalInvoiceTotalUsd) > 0 &&
                              Math.abs(Number(ambiente.finalInvoiceTotalUsd) - totalPoUsd) >= 0.01 && (
                                <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300">
                                  {Number(ambiente.finalInvoiceTotalUsd) > totalPoUsd ? '+' : ''}
                                  {(Number(ambiente.finalInvoiceTotalUsd) - totalPoUsd).toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}{' '}
                                  vs PO
                                </span>
                              )}
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            placeholder={totalPoUsd.toFixed(2)}
                            value={
                              ambiente.finalInvoiceTotalUsd !== undefined &&
                              ambiente.finalInvoiceTotalUsd !== ''
                                ? ambiente.finalInvoiceTotalUsd
                                : ''
                            }
                            onChange={(e) => setAmbField('finalInvoiceTotalUsd', e.target.value)}
                            className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-black text-xs text-slate-900 ${
                              validationErrors.includes('Final Commercial Invoice Value (USD)')
                                ? 'border-rose-500 bg-rose-50/50'
                                : 'border-slate-300 bg-white'
                            }`}
                          />
                        </div>

                        <div className="col-span-2">
                          <label className="block text-[10px] font-bold text-slate-500">
                            Place of Issue (Auto-filled from Official Factory Address)
                          </label>
                          <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100/80 text-[11px] font-mono text-slate-600 truncate">
                            {ambiente.invoicePlaceOfIssue || supplierRecord.address || '—'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Step C: Optional Excel Copy-Paste Container & SKU Breakdown */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowContainerPanel((v) => !v)}
                        className="flex items-center gap-2 text-left bg-transparent border-none cursor-pointer p-0"
                      >
                        {showContainerPanel ? (
                          <ChevronUp className="w-4 h-4 text-slate-600" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-600" />
                        )}
                        <div>
                          <span className="text-xs font-black uppercase text-slate-800">
                            C) Container & SKU Breakdown — Optional (Excel Copy-Paste · {(ambiente.containers || []).length} container(s))
                          </span>
                          <p className="text-[11px] text-slate-500 m-0">
                            Optional: Auto-extracted when you upload your Packing List Excel/PDF, or simply copy & paste rows from your Excel Container Breakdown tab.
                          </p>
                        </div>
                      </button>
                      {showContainerPanel && (
                        <button
                          type="button"
                          onClick={handleAddContainer}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold border-none cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Row
                        </button>
                      )}
                    </div>

                    {showContainerPanel && (
                      <div className="space-y-3">
                        {/* Quick Excel Paste Box */}
                        <div className="p-3 rounded-xl bg-white border border-dashed border-violet-300 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-violet-900">
                              <ClipboardPaste className="w-3.5 h-3.5 text-violet-600" />
                              Copy & Paste directly from Excel (Container # · Seal · SKU · Qty · Cartons · Gross Weight kg)
                            </span>
                            <button
                              type="button"
                              onClick={() => handleApplyExcelPaste(excelPasteText)}
                              disabled={!excelPasteText.trim()}
                              className="px-3 py-1 rounded-lg bg-violet-700 disabled:opacity-40 text-white text-[11px] font-bold border-none cursor-pointer"
                            >
                              Import Pasted Rows
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={excelPasteText}
                            onChange={(e) => setExcelPasteText(e.target.value)}
                            onPaste={(e) => {
                              const text = e.clipboardData?.getData('text');
                              if (text && text.includes('\t')) {
                                e.preventDefault();
                                handleApplyExcelPaste(text);
                              }
                            }}
                            placeholder="Ctrl+V rows copied from Excel here (auto-imports immediately when pasted from Excel)..."
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono bg-slate-50"
                          />
                        </div>

                        {(ambiente.containers || []).length > 0 && (
                          <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase">
                                <tr>
                                  <th className="py-2 px-2.5">#</th>
                                  <th className="py-2 px-2.5">Container #</th>
                                  <th className="py-2 px-2.5">Seal #</th>
                                  <th className="py-2 px-2.5">SKUs & Qty inside Container</th>
                                  <th className="py-2 px-2.5 text-right">Cartons / Pkgs</th>
                                  <th className="py-2 px-2.5 text-right">Gross Weight (kg)</th>
                                  <th className="py-2 px-2 text-center"></th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 font-mono">
                                {(ambiente.containers || []).map((cnt, idx) => (
                                  <tr key={cnt.id}>
                                    <td className="py-1.5 px-2.5 font-bold text-slate-500">
                                      {idx + 1}
                                    </td>
                                    <td className="py-1.5 px-2.5">
                                      <input
                                        type="text"
                                        placeholder="WHSU8155936"
                                        value={cnt.containerNumber || ''}
                                        onChange={(e) =>
                                          handleUpdateContainer(
                                            cnt.id,
                                            'containerNumber',
                                            e.target.value.toUpperCase()
                                          )
                                        }
                                        className="w-36 px-2 py-1 rounded border border-slate-300 font-mono font-bold text-xs"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2.5">
                                      <input
                                        type="text"
                                        placeholder="Seal #"
                                        value={cnt.sealNumber || ''}
                                        onChange={(e) =>
                                          handleUpdateContainer(
                                            cnt.id,
                                            'sealNumber',
                                            e.target.value
                                          )
                                        }
                                        className="w-28 px-2 py-1 rounded border border-slate-300 font-mono text-xs"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2.5">
                                      <input
                                        type="text"
                                        placeholder="e.g. GL01: 400, GL03: 800"
                                        title={cnt.skuBreakdownText || ''}
                                        value={cnt.skuBreakdownText || ''}
                                        onChange={(e) =>
                                          handleUpdateContainer(
                                            cnt.id,
                                            'skuBreakdownText',
                                            e.target.value
                                          )
                                        }
                                        className="w-full min-w-[260px] px-2 py-1 rounded border border-slate-300 font-mono text-xs"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right">
                                      <input
                                        type="number"
                                        placeholder="1313"
                                        value={cnt.packages || ''}
                                        onChange={(e) =>
                                          handleUpdateContainer(
                                            cnt.id,
                                            'packages',
                                            e.target.value
                                          )
                                        }
                                        className="w-24 px-2 py-1 text-right rounded border border-slate-300 font-mono font-bold text-xs"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right">
                                      <input
                                        type="number"
                                        step="0.01"
                                        placeholder="18500.00"
                                        value={cnt.grossWeightKg || ''}
                                        onChange={(e) =>
                                          handleUpdateContainer(
                                            cnt.id,
                                            'grossWeightKg',
                                            e.target.value
                                          )
                                        }
                                        className="w-28 px-2 py-1 text-right rounded border border-slate-300 font-mono font-bold text-xs"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2 text-center">
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveContainer(cnt.id)}
                                        className="text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* PO Items Table (Factory SKU + Greenland SKU + Shipped Qty adjustment) */}
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase">
                        <tr>
                          <th className="py-2 px-3">Factory SKU (Your Ref)</th>
                          <th className="py-2 px-3">Greenland SKU</th>
                          <th className="py-2 px-3">
                            Detailed Commercial Description (Rule 3.1.8 Point 5)
                          </th>
                          <th className="py-2 px-3 text-right">PO Qty</th>
                          <th className="py-2 px-3 text-right">Final Shipped Qty (Optional)</th>
                          <th className="py-2 px-3 text-right">Unit Price (USD)</th>
                          <th className="py-2 px-3 text-right">Final Total (USD)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {(() => {
                          const resolvedShipmentQtys = getShipmentItemQtyMap(
                            items,
                            ambiente,
                            supplierSkuMappings
                          );
                          return items.map((it) => {
                            const mapRow = supplierSkuMappings.find(
                              (m) => m.product_id === it.product_id
                            );
                            const shippedMap = ambiente.shippedQtyByItemId || {};
                            const hasResolved = Boolean(resolvedShipmentQtys.map);
                            const effectiveQty = hasResolved
                              ? Number(resolvedShipmentQtys.map[it.id] || 0)
                              : Number(it.quantity) || 0;
                            const inputValue = hasResolved ? String(effectiveQty) : '';
                            const rowDiff = effectiveQty - (Number(it.quantity) || 0);

                            return (
                              <tr
                                key={it.id}
                                className={
                                  it.isExtraNotInPo
                                    ? 'bg-amber-50/60'
                                    : it.isLinkedPoItem
                                    ? 'bg-indigo-50/40'
                                    : hasResolved && effectiveQty === 0
                                    ? 'opacity-50'
                                    : ''
                                }
                              >
                                <td className="py-2 px-3 font-black text-violet-800">
                                  {mapRow?.supplier_sku || it.supplier_sku || '—'}
                                </td>
                                <td className="py-2 px-3 font-bold text-[#6a9a04]">
                                  {it.products?.sku || it.sku || '—'}
                                </td>
                                <td className="py-2 px-3 font-sans font-semibold text-slate-800">
                                  <span>{it.products?.name || it.name || '—'}</span>
                                  {it.isLinkedPoItem && (
                                    <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 border border-indigo-300 text-indigo-900 font-mono text-[9px] font-black">
                                      {it.sourcePoNumber || 'Consolidated PO'}
                                    </span>
                                  )}
                                  {it.isExtraNotInPo && (
                                    <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[9px] font-black uppercase">
                                      + Extra (Not in PO)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right text-slate-600">
                                  {Number(it.quantity || 0).toLocaleString('en-US')} PZA
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <input
                                    type="number"
                                    placeholder={String(it.quantity || 0)}
                                    value={inputValue}
                                    onChange={(e) => {
                                      const rawVal = e.target.value;
                                      const baseMap = hasResolved
                                        ? Object.fromEntries(
                                            Object.entries(resolvedShipmentQtys.map).map(([k, v]) => [
                                              k,
                                              String(v),
                                            ])
                                          )
                                        : { ...shippedMap };
                                      const nextMap = { ...baseMap, [it.id]: rawVal };
                                      const nextTotal = items.reduce((sum, row) => {
                                        const q =
                                          nextMap[row.id] !== undefined && nextMap[row.id] !== ''
                                            ? Number(nextMap[row.id]) || 0
                                            : Number(row.quantity) || 0;
                                        return sum + q * (Number(row.unit_price_usd) || 0);
                                      }, 0);
                                      updateCurrentShipment((prev) => ({
                                        ...prev,
                                        shippedQtyByItemId: nextMap,
                                        shippedQtyManualOverride: true,
                                        finalInvoiceTotalUsd: nextTotal.toFixed(2),
                                      }));
                                    }}
                                    className={`w-24 px-2 py-1 text-right rounded border font-mono font-bold text-xs ${
                                      hasResolved && effectiveQty > 0 && rowDiff !== 0
                                        ? 'border-amber-400 bg-amber-50 text-amber-900'
                                        : 'border-slate-300 bg-white text-slate-900'
                                    }`}
                                  />
                                </td>
                                <td className="py-2 px-3 text-right">
                                  ${Number(it.unit_price_usd || 0).toFixed(2)}
                                </td>
                                <td className="py-2 px-3 text-right font-black text-slate-900">
                                  $
                                  {(
                                    effectiveQty * Number(it.unit_price_usd || 0)
                                  ).toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>

                  {validationErrors.length > 0 && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-black">
                          Cannot save yet — all required fields in Section B must be completed:
                        </div>
                        <div className="text-[11px] font-medium mt-0.5">
                          Missing: {validationErrors.join(' · ')}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveManufacturerSubmission}
                      disabled={saving}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-sm font-black border-none cursor-pointer shadow-lg shadow-[#6a9a04]/20"
                    >
                      <Save className="w-4 h-4" />
                      <span>
                        {saving
                          ? 'Saving...'
                          : 'Save & Submit Invoice and Packing Data to Customs Team'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
        </>
        )}
      </div>
    );
  }

  // NATIONAL SERVICE PROVIDER VIEW (existing service_orders)
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-black text-slate-900 tracking-tight">
          Mis Órdenes de Servicio
        </h1>
        <p className="text-slate-500 font-medium mt-1">
          Consulta y gestiona tus órdenes asignadas
        </p>
      </div>

      {serviceOrders.length === 0 ? (
        <div className="bg-white/60 backdrop-blur-md border border-white/50 shadow-sm rounded-2xl p-12 text-center">
          <FileBox size={48} className="mx-auto text-slate-300 mb-4" />
          <h3 className="text-lg font-bold text-slate-600 mb-2">Sin órdenes de servicio</h3>
          <p className="text-sm text-slate-400">
            Cuando Greenland te asigne una orden, aparecerá aquí.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {serviceOrders.map((order) => {
            const sc = STATUS_CONFIG[order.status] || STATUS_CONFIG.pendiente;
            const StatusIcon = sc.icon;
            return (
              <Link
                key={order.id}
                href={`/dashboard/mis-ordenes/${order.id}`}
                className="block"
              >
                <div className="bg-white/60 backdrop-blur-md border border-white/50 shadow-sm rounded-2xl p-6 hover:shadow-md hover:border-[#6a9a04]/30 transition-all">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div
                        className="w-12 h-12 rounded-xl flex items-center justify-center"
                        style={{ background: sc.bg }}
                      >
                        <StatusIcon size={22} style={{ color: sc.color }} />
                      </div>
                      <div>
                        <div className="font-bold text-slate-900">
                          OS #{order.order_number} —{' '}
                          <span className="capitalize">{order.service_type}</span>
                        </div>
                        <div className="text-sm text-slate-500 mt-0.5">
                          {order.scheduled_date
                            ? formatDateOnly(order.scheduled_date, {
                                day: 'numeric',
                                month: 'long',
                                year: 'numeric',
                              })
                            : 'Sin fecha programada'}
                          {order.location && <> · {order.location}</>}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <span
                        className="text-xs font-bold px-3 py-1.5 rounded-full capitalize"
                        style={{ color: sc.color, background: sc.bg }}
                      >
                        {sc.label}
                      </span>
                      <div className="text-sm font-bold text-slate-700 mt-2">
                        $
                        {Number(order.agreed_amount).toLocaleString('es-MX', {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                  </div>
                  {order.description && (
                    <p className="mt-3 text-sm text-slate-500 line-clamp-2">
                      {order.description}
                    </p>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
