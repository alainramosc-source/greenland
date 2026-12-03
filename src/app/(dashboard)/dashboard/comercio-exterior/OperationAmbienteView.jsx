'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  FolderOpen,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Ship,
  Package,
  ShieldCheck,
  Plus,
  Trash2,
  Upload,
  Eye,
  Copy,
  ArrowRight,
  Save,
  Building2,
  Scale,
  FileCheck,
  Clock,
  Download,
  Settings,
  ClipboardPaste,
  X,
  PenTool,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import {
  OPERATION_STAGES,
  REQUIRED_DOCUMENT_SLOTS,
  extractAmbienteFromPO,
  extractShipmentsFromPO,
  embedShipmentsInNotes,
  createNewPartialShipment,
  getEffectiveItemsForShipment,
  computePoFulfillmentSummary,
  evaluateComplianceRegla318AndArt81,
  aggregateDispatchesFromContainers,
  generateCustomsLetterText,
  buildCustomsLetterModel,
  extractSupplierContract,
  getDefaultImporterProfile,
  detectNeedsClarificationLetter,
  toIsoDateInput,
  parseExcelPasteContainers,
  classifyShippingDocumentSlot,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';
import { downloadOfficialCustomsLetterPdf } from '@/lib/comercio-exterior/export-letters-pdf.mjs';
import { calculateTerminalStorageStatus } from '@/lib/comercio-exterior/customs-clearance.mjs';
import CustomsClearanceTracker from './CustomsClearanceTracker';
import ShipmentControlTower from './ShipmentControlTower';

export default function OperationAmbienteView({
  purchaseOrders = [],
  manufacturers = [],
  products = [],
  importerFiscalProfile = null,
  onOpenImporterSettings,
  receptions = [],
  onSendDispatchToQuoter,
}) {
  const supabase = createClient();
  const normalizedImporter = useMemo(
    () => getDefaultImporterProfile(importerFiscalProfile || {}),
    [importerFiscalProfile]
  );
  const [orders, setOrders] = useState(purchaseOrders);
  const [subView, setSubView] = useState('tower'); // 'tower' (General Table) | 'detail' (Single Operation Ambiente)
  const [selectedPoId, setSelectedPoId] = useState(() => purchaseOrders[0]?.id || '');
  const [selectedShipmentId, setSelectedShipmentId] = useState('emb-1');
  const [shipmentsList, setShipmentsList] = useState([]);
  const [stageFilter, setStageFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState('');
  const [toast, setToast] = useState(null);
  const [activeLetterType, setActiveLetterType] = useState('carta_318');
  const [letterDispatchScope, setLetterDispatchScope] = useState('ALL');
  const [copiedLetter, setCopiedLetter] = useState(false);
  const [exportingLetterPdf, setExportingLetterPdf] = useState(false);
  const [supplierSkuMappings, setSupplierSkuMappings] = useState([]);
  const [excelPasteOpen, setExcelPasteOpen] = useState(false);
  const [excelPasteText, setExcelPasteText] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState(null);
  const [poDocsMap, setPoDocsMap] = useState(() => {
    const map = {};
    for (const r of receptions || []) {
      if (r.purchase_order_id && Array.isArray(r.docs)) {
        map[r.purchase_order_id] = [...(map[r.purchase_order_id] || []), ...r.docs];
      }
    }
    return map;
  });

  useEffect(() => {
    setOrders(purchaseOrders);
    if (!selectedPoId && purchaseOrders.length > 0) {
      setSelectedPoId(purchaseOrders[0].id);
    }
  }, [purchaseOrders, selectedPoId]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const selectedPO = useMemo(
    () => orders.find((o) => o.id === selectedPoId) || orders[0] || null,
    [orders, selectedPoId]
  );

  const selectedSupplier = useMemo(() => {
    if (!selectedPO) return null;
    return (
      manufacturers.find((m) => String(m.id) === String(selectedPO.supplier_id)) || null
    );
  }, [selectedPO, manufacturers]);

  const supplierContract2027 = useMemo(
    () => (selectedSupplier ? extractSupplierContract(selectedSupplier) : null),
    [selectedSupplier]
  );

  const [ambiente, setAmbiente] = useState(() =>
    selectedPO ? extractAmbienteFromPO(selectedPO, selectedSupplier) : {}
  );

  useEffect(() => {
    if (selectedPO) {
      const extracted = extractShipmentsFromPO(selectedPO, selectedSupplier, normalizedImporter);
      setShipmentsList(extracted);
      const target =
        extracted.find((s) => s.shipmentId === selectedShipmentId) || extracted[0];
      setSelectedShipmentId(target.shipmentId);
      setAmbiente(target);
      setIsDirty(false);
    }
  }, [selectedPO?.id, selectedSupplier?.id]);

  const updateAmbienteDirty = (updater) => {
    setAmbiente((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      setShipmentsList((list) =>
        list.map((s) => (s.shipmentId === next.shipmentId ? next : s))
      );
      return next;
    });
    setIsDirty(true);
  };

  const handleSelectShipmentAdmin = async (shId) => {
    if (isDirty) await handleSaveAmbiente(true);
    const found = shipmentsList.find((s) => s.shipmentId === shId);
    if (!found) return;
    setSelectedShipmentId(found.shipmentId);
    setAmbiente(found);
    setIsDirty(false);
  };

  const handleAddPartialShipmentAdmin = async () => {
    if (!selectedPO) return;
    if (isDirty) await handleSaveAmbiente(true);
    const newSh = createNewPartialShipment({
      po: selectedPO,
      supplier: selectedSupplier,
      importerProfile: normalizedImporter,
      existingShipments: shipmentsList,
      poItems,
    });
    const nextList = [...shipmentsList, newSh];
    setShipmentsList(nextList);
    setSelectedShipmentId(newSh.shipmentId);
    setAmbiente(newSh);
    // Persist immediately so it appears right away in Control Tower
    const updatedNotes = embedShipmentsInNotes(selectedPO.notes || '', nextList);
    await handlePersistOrderAmbiente(selectedPO.id, updatedNotes, newSh, newSh.shipmentId);
    showToast(
      `Embarque Parcial #${newSh.shipmentIndex} creado con el saldo pendiente de ${selectedPO.po_number}`
    );
  };

  const handleRemovePartialShipmentAdmin = async (shId) => {
    if (!selectedPO || shipmentsList.length <= 1) return;
    const nextList = shipmentsList
      .filter((s) => s.shipmentId !== shId)
      .map((s, idx) => ({ ...s, shipmentIndex: idx + 1, shipmentLabel: `Emb. ${idx + 1}` }));
    setShipmentsList(nextList);
    setSelectedShipmentId(nextList[0].shipmentId);
    setAmbiente(nextList[0]);
    const updatedNotes = embedShipmentsInNotes(selectedPO.notes || '', nextList);
    await handlePersistOrderAmbiente(selectedPO.id, updatedNotes, nextList[0], nextList[0].shipmentId);
    showToast('Embarque parcial eliminado');
  };

  useEffect(() => {
    let active = true;
    async function loadSupplierSkus() {
      if (!selectedSupplier?.id) {
        setSupplierSkuMappings([]);
        return;
      }
      const { data } = await supabase
        .from('supplier_sku_mapping')
        .select('product_id, supplier_sku, products(sku, name)')
        .eq('supplier_id', selectedSupplier.id);
      if (active) {
        setSupplierSkuMappings(
          (data || []).map((row) => ({
            product_id: row.product_id,
            supplier_sku: row.supplier_sku,
            internal_sku: row.products?.sku || '',
            product_name: row.products?.name || '',
          }))
        );
      }
    }
    loadSupplierSkus();
    return () => {
      active = false;
    };
  }, [selectedSupplier?.id]);

  const setAmbField = (field, val) => {
    updateAmbienteDirty((prev) => ({ ...prev, [field]: val }));
  };

  const poItems = useMemo(() => {
    if (!selectedPO || !Array.isArray(selectedPO.items)) return [];
    return selectedPO.items.map((it) => {
      const catProd = products.find((p) => p.id === it.product_id);
      return {
        ...it,
        sku: it.products?.sku || catProd?.sku || '',
        name: it.products?.name || catProd?.name || '',
        tariff_fraction: catProd?.tariff_fraction || '',
        igi_rate: catProd?.igi_rate || '',
        unit_cbm: catProd?.unit_cbm || '',
      };
    });
  }, [selectedPO, products]);

  const effectiveShipmentItems = useMemo(
    () => getEffectiveItemsForShipment(poItems, ambiente),
    [poItems, ambiente]
  );

  const poFulfillment = useMemo(
    () => computePoFulfillmentSummary(poItems, shipmentsList),
    [poItems, shipmentsList]
  );

  const totalPoUsd = useMemo(
    () =>
      poItems.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price_usd) || 0),
        0
      ),
    [poItems]
  );

  const totalShipmentUsd = useMemo(
    () =>
      Number(ambiente.finalInvoiceTotalUsd) > 0
        ? Number(ambiente.finalInvoiceTotalUsd)
        : effectiveShipmentItems.reduce(
            (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price_usd) || 0),
            0
          ),
    [ambiente.finalInvoiceTotalUsd, effectiveShipmentItems]
  );

  const compliance = useMemo(
    () =>
      evaluateComplianceRegla318AndArt81({
        ambiente,
        po: selectedPO,
        supplier: {
          company_name: selectedSupplier?.name,
          tax_id: selectedSupplier?.taxId,
          address: selectedSupplier?.address,
          postal_code: selectedSupplier?.zipCode,
        },
        importerProfile: importerFiscalProfile,
        poItems: effectiveShipmentItems,
      }),
    [ambiente, selectedPO, selectedSupplier, importerFiscalProfile, effectiveShipmentItems]
  );

  const dispatches = useMemo(
    () =>
      aggregateDispatchesFromContainers(
        ambiente.containers,
        ambiente.oceanFreightPureUsd,
        ambiente.oceanCarrierChargesUsd,
        ambiente.insuranceUsd
      ),
    [
      ambiente.containers,
      ambiente.oceanFreightPureUsd,
      ambiente.oceanCarrierChargesUsd,
      ambiente.insuranceUsd,
    ]
  );

  const letterParams = useMemo(
    () => ({
      letterType: activeLetterType,
      ambiente,
      po: selectedPO,
      supplier: {
        company_name: selectedSupplier?.name,
        tax_id: selectedSupplier?.taxId,
        address: selectedSupplier?.address,
      },
      importerProfile: normalizedImporter,
      poItems: effectiveShipmentItems,
      dispatchCode: letterDispatchScope,
    }),
    [
      activeLetterType,
      ambiente,
      selectedPO,
      selectedSupplier,
      normalizedImporter,
      effectiveShipmentItems,
      letterDispatchScope,
    ]
  );

  const generatedLetter = useMemo(
    () => generateCustomsLetterText(letterParams),
    [letterParams]
  );

  const letterModel = useMemo(
    () => buildCustomsLetterModel(letterParams),
    [letterParams]
  );

  const needsClarificationLetter = useMemo(
    () => detectNeedsClarificationLetter(effectiveShipmentItems, products),
    [effectiveShipmentItems, products]
  );

  const handleDownloadLetterPdf = async () => {
    setExportingLetterPdf(true);
    try {
      const fname = await downloadOfficialCustomsLetterPdf(letterParams);
      showToast(`PDF membretado generado: ${fname}`);
    } catch (err) {
      showToast('Error al generar PDF: ' + (err?.message || 'Error'));
    } finally {
      setExportingLetterPdf(false);
    }
  };

  const handleApplyExcelPasteAdmin = (rawText) => {
    const parsed = parseExcelPasteContainers(rawText || excelPasteText, {
      defaultDispatch: '-00',
      skuMappings: supplierSkuMappings,
      poItems,
    });
    if (parsed.length === 0) {
      showToast('No se detectaron contenedores válidos (4 letras + 7 dígitos). Copia desde Excel y pega aquí.');
      return;
    }
    updateAmbienteDirty((prev) => ({ ...prev, containers: parsed }));
    setExcelPasteText('');
    setExcelPasteOpen(false);
    showToast(`Importados ${parsed.length} contenedor(es) desde Excel`);
  };

  const handleSaveAmbiente = async (silent = false) => {
    if (!selectedPO) return;
    setSaving(true);
    try {
      const updatedShipments = (shipmentsList.length > 0 ? shipmentsList : [ambiente]).map((s) =>
        s.shipmentId === ambiente.shipmentId ? ambiente : s
      );
      const updatedNotes = embedShipmentsInNotes(selectedPO.notes || '', updatedShipments);
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          notes: updatedNotes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedPO.id);
      if (error) throw error;

      setShipmentsList(updatedShipments);
      setOrders((prev) =>
        prev.map((o) => (o.id === selectedPO.id ? { ...o, notes: updatedNotes } : o))
      );
      setIsDirty(false);
      setLastSavedAt(
        new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
      if (!silent) {
        showToast(
          `Ambiente de ${selectedPO.po_number} (${ambiente.shipmentLabel || 'Emb. 1'}) guardado en base de datos`
        );
      }
    } catch (err) {
      showToast('Error al guardar ambiente: ' + (err?.message || 'Error'));
    } finally {
      setSaving(false);
    }
  };

  // Auto-save silencioso (1.2s después del último cambio) para que nunca se pierdan datos
  useEffect(() => {
    if (!isDirty || !selectedPO || subView !== 'detail') return;
    const timer = setTimeout(() => {
      handleSaveAmbiente(true);
    }, 1200);
    return () => clearTimeout(timer);
  }, [isDirty, ambiente, selectedPO?.id, subView]);

  const handleAddContainer = () => {
    const idx = (ambiente.containers || []).length + 1;
    const newCnt = {
      id: `cnt-${Date.now()}-${idx}`,
      containerNumber: '',
      sealNumber: '',
      type: '40HQ',
      packages: '',
      grossWeightKg: '',
      netWeightKg: '',
      cbm: '68',
      dispatchCode: idx <= 2 ? '-00' : '-01',
    };
    updateAmbienteDirty((prev) => ({
      ...prev,
      containers: [...(prev.containers || []), newCnt],
    }));
  };

  const handleUpdateContainer = (cntId, field, value) => {
    updateAmbienteDirty((prev) => ({
      ...prev,
      containers: (prev.containers || []).map((c) =>
        c.id === cntId ? { ...c, [field]: value } : c
      ),
    }));
  };

  const handleRemoveContainer = (cntId) => {
    updateAmbienteDirty((prev) => ({
      ...prev,
      containers: (prev.containers || []).filter((c) => c.id !== cntId),
    }));
  };

  const handleUploadSlotDocument = async (file, slotType) => {
    if (!file || !selectedPO) return;
    setUploadingSlot(slotType);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      // Find or create a draft container_receptions row linked to this PO to store reception_documents
      let rec = (receptions || []).find((r) => r.purchase_order_id === selectedPO.id);
      let receptionId = rec?.id;

      if (!receptionId) {
        const { data: whs } = await supabase
          .from('warehouses')
          .select('id')
          .eq('is_active', true)
          .limit(1);
        const defaultWhId = whs?.[0]?.id;
        if (!defaultWhId) throw new Error('No se encontró bodega activa para crear expediente');

        const { data: newRec, error: recErr } = await supabase
          .from('container_receptions')
          .insert({
            purchase_order_id: selectedPO.id,
            supplier_id: selectedPO.supplier_id || null,
            warehouse_id: defaultWhId,
            operation_number: ambiente.operationNumber || null,
            customs_broker_ref: ambiente.customsBrokerRef || null,
            bl_number: ambiente.blNumber || null,
            status: 'draft',
            created_by: user?.id || null,
          })
          .select('id')
          .single();
        if (recErr || !newRec) throw recErr || new Error('No se pudo crear expediente');
        receptionId = newRec.id;
      }

      const ext = file.name.split('.').pop();
      const path = `${receptionId}/${slotType}_${Date.now()}.${ext}`;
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

      setPoDocsMap((prev) => ({
        ...prev,
        [selectedPO.id]: [...(prev[selectedPO.id] || []), docRow],
      }));

      // Auto-llenar campos del Ambiente si es BL, Debit Note, Factura Comercial o Packing List
      if (['bl', 'debit_note', 'invoice', 'packing_list'].includes(slotType)) {
        await runVaultDocAutoFill(file, slotType);
      } else {
        showToast(`Documento cargado al expediente: ${file.name}`);
      }
    } catch (err) {
      showToast('Error al subir documento: ' + (err?.message || 'Error'));
    } finally {
      setUploadingSlot(null);
    }
  };

  const runVaultDocAutoFill = async (fileObj, slotType) => {
    if (!fileObj || !selectedPO) return;
    try {
      const fd = new FormData();
      fd.append('file', fileObj);
      fd.append('docType', slotType);
      fd.append(
        'poSkus',
        JSON.stringify(
          Array.from(
            new Set([
              ...poItems.map((it) => it.sku).filter(Boolean),
              ...supplierSkuMappings.map((m) => m.supplier_sku).filter(Boolean),
            ])
          )
        )
      );
      const res = await fetch('/api/comercio-exterior/parse-supplier-doc', {
        method: 'POST',
        body: fd,
      });
      const parsed = await res.json();
      const f = parsed?.fields;
      if (!f || typeof f !== 'object') {
        showToast(`Documento cargado al expediente: ${fileObj.name}`);
        return;
      }

      const filled = [];
      updateAmbienteDirty((prev) => {
        const next = { ...prev };
        const prevCl = next.clearanceByScope?.ALL || {};
        const nextCl = { ...prevCl };
        let clChanged = false;

        if (f.blNumber) {
          next.blNumber = f.blNumber;
          filled.push(`BL ${f.blNumber}`);
        }
        if (f.shippingLineCode) {
          nextCl.shippingLineCode = f.shippingLineCode;
          clChanged = true;
          filled.push(`Naviera ${f.shippingLineCode}`);
        }
        if (f.vesselVoyage) {
          next.vesselVoyage = f.vesselVoyage;
          nextCl.vesselVoyage = f.vesselVoyage;
          clChanged = true;
          filled.push(`Buque ${f.vesselVoyage}`);
        }
        if (f.etdDate) {
          next.etdDate = f.etdDate;
          filled.push(`ETD ${f.etdDate}`);
        }
        if (f.portOfLoading && !next.incotermPort) {
          next.incotermPort = f.portOfLoading;
        }
        if (f.customsOfficeCode) {
          const foundOff = (normalizedImporter.customsOffices || []).find(
            (o) => o.code === f.customsOfficeCode
          );
          if (foundOff) {
            next.customsOfficeCode = foundOff.code;
            next.customsOffice = foundOff.label;
            filled.push(`Aduana ${foundOff.code}`);
          }
        }
        if (f.forwarderRef) {
          nextCl.forwarderRef = f.forwarderRef;
          clChanged = true;
          filled.push(`Ref. Fwd ${f.forwarderRef}`);
        }
        if (f.oceanFreightPureUsd) {
          next.oceanFreightPureUsd = String(f.oceanFreightPureUsd);
          filled.push(`Flete USD $${f.oceanFreightPureUsd}`);
        }
        if (f.oceanCarrierChargesUsd) {
          next.oceanCarrierChargesUsd = String(f.oceanCarrierChargesUsd);
        }
        if (f.insuranceUsd) {
          next.insuranceUsd = String(f.insuranceUsd);
          filled.push(`Seguro USD $${f.insuranceUsd}`);
        }
        if (f.invoiceNumber && (slotType === 'invoice' || !next.invoiceNumber)) {
          next.invoiceNumber = f.invoiceNumber;
          filled.push(`Fact ${f.invoiceNumber}`);
        }
        if (f.invoiceDateIso && (slotType === 'invoice' || !next.invoiceDate)) {
          next.invoiceDate = f.invoiceDateIso;
          filled.push(`Fecha ${f.invoiceDateIso}`);
        }
        if (f.finalInvoiceTotalUsd && Number(f.finalInvoiceTotalUsd) > 0) {
          next.finalInvoiceTotalUsd = String(f.finalInvoiceTotalUsd);
        }

        // Smart container merge: preserve existing SKU breakdown & dispatch assignments while filling missing seals/weights
        if (Array.isArray(f.containers) && f.containers.length > 0) {
          const existing = Array.isArray(next.containers) ? next.containers : [];
          if (existing.length === 0) {
            next.containers = f.containers;
            filled.push(`${f.containers.length} contenedor(es)`);
          } else {
            const byNum = new Map(
              existing.map((c) => [String(c.containerNumber || '').toUpperCase(), c])
            );
            const merged = existing.map((c) => {
              const hit = f.containers.find(
                (fc) =>
                  String(fc.containerNumber || '').toUpperCase() ===
                  String(c.containerNumber || '').toUpperCase()
              );
              if (!hit) return c;
              return {
                ...c,
                sealNumber: c.sealNumber || hit.sealNumber || '',
                packages: c.packages || hit.packages || '',
                grossWeightKg: c.grossWeightKg || hit.grossWeightKg || '',
                type: c.type || hit.type || '40HQ',
              };
            });
            for (const fc of f.containers) {
              const key = String(fc.containerNumber || '').toUpperCase();
              if (key && !byNum.has(key)) merged.push(fc);
            }
            next.containers = merged;
            filled.push(`Contenedores sincronizados (${merged.length})`);
          }
        }

        if (clChanged) {
          next.clearanceByScope = {
            ...(next.clearanceByScope || {}),
            ALL: nextCl,
          };
        }
        return next;
      });

      if (filled.length > 0) {
        showToast(`Auto-llenado desde ${fileObj.name}: ${filled.join(' · ')}`);
      } else {
        showToast(`Documento cargado: ${fileObj.name}`);
      }
    } catch {
      showToast(`Documento cargado: ${fileObj.name}`);
    }
  };

  const handleReparseVaultDoc = async (docRow) => {
    if (!docRow?.storage_path) return;
    setUploadingSlot(docRow.file_type);
    try {
      const { data: blob, error } = await supabase.storage
        .from('reception-docs')
        .download(docRow.storage_path);
      if (error || !blob) throw error || new Error('No se pudo leer el archivo guardado');
      const fileObj = new File([blob], docRow.file_name, {
        type: blob.type || 'application/pdf',
      });
      await runVaultDocAutoFill(fileObj, docRow.file_type);
    } catch (err) {
      showToast('Error al auto-llenar: ' + (err?.message || 'Error'));
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleViewDocument = async (storagePath) => {
    const { data } = await supabase.storage
      .from('reception-docs')
      .createSignedUrl(storagePath, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  const handleBulkUploadVaultDocs = async (files) => {
    const list = Array.from(files || []).filter(Boolean);
    if (list.length === 0 || !selectedPO) return;
    for (const f of list) {
      const autoSlot = classifyShippingDocumentSlot(f.name, 'admin');
      await handleUploadSlotDocument(f, autoSlot);
    }
    if (list.length > 1) {
      showToast(`${list.length} archivos cargados y clasificados automáticamente`);
    }
  };

  const handleDeleteVaultDoc = async (docRow) => {
    if (!docRow?.id || !selectedPO) return;
    try {
      if (docRow.storage_path) {
        await supabase.storage.from('reception-docs').remove([docRow.storage_path]);
      }
      await supabase.from('reception_documents').delete().eq('id', docRow.id);
      setPoDocsMap((prev) => ({
        ...prev,
        [selectedPO.id]: (prev[selectedPO.id] || []).filter((d) => d.id !== docRow.id),
      }));
      showToast(`Archivo eliminado: ${docRow.file_name}`);
    } catch (err) {
      showToast('Error al eliminar archivo: ' + (err?.message || 'Error'));
    }
  };

  const filteredOrders = useMemo(() => {
    if (stageFilter === 'all') return orders;
    return orders.filter((o) => {
      const amb = extractAmbienteFromPO(o);
      return amb.stage === stageFilter;
    });
  }, [orders, stageFilter]);

  const handlePersistOrderAmbiente = async (poId, updatedNotes, nextAmb, targetShipmentId) => {
    try {
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          notes: updatedNotes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', poId);
      if (error) throw error;

      setOrders((prev) =>
        prev.map((o) => (o.id === poId ? { ...o, notes: updatedNotes } : o))
      );
      if (selectedPO && poId === selectedPO.id && nextAmb) {
        setShipmentsList((prev) =>
          prev.map((s) =>
            s.shipmentId === (targetShipmentId || nextAmb.shipmentId) ? nextAmb : s
          )
        );
        if (!targetShipmentId || targetShipmentId === selectedShipmentId) {
          setAmbiente(nextAmb);
        }
      }
      showToast('Cambio guardado en Torre de Control');
    } catch (err) {
      showToast('Error al guardar cambio: ' + (err?.message || 'Error'));
    }
  };

  const currentPoDocs = selectedPO ? poDocsMap[selectedPO.id] || [] : [];

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#8cc63f]" />
          <span>{toast}</span>
        </div>
      )}

      {/* SELECTOR DE SUB-VISTA: TORRE DE CONTROL GENERAL vs AMBIENTE INDIVIDUAL POR OC */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
            Trazabilidad Integral de Comercio Exterior (Torre de Control · Regla 3.1.8 · Art. 81 RLA)
          </span>
          <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
            {subView === 'tower'
              ? `Torre de Control e Histórico General de Importaciones (${orders.length})`
              : `Ambiente Individual · ${selectedPO?.po_number || 'Operación'}`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubView('tower')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black border cursor-pointer transition-all ${
              subView === 'tower'
                ? 'bg-slate-900 text-[#a3e635] border-slate-900 shadow-sm'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Ship className="w-3.5 h-3.5" />
            <span>Torre de Control (Tabla General)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('detail')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black border cursor-pointer transition-all ${
              subView === 'detail'
                ? 'bg-[#6a9a04] text-white border-[#6a9a04] shadow-sm'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Ambiente Individual ({selectedPO?.po_number || 'PO'})</span>
          </button>
        </div>
      </div>

      {subView === 'tower' ? (
        <ShipmentControlTower
          orders={orders}
          manufacturers={manufacturers}
          importerProfile={normalizedImporter}
          onPersistOrderAmbiente={handlePersistOrderAmbiente}
          onSelectOrderToAmbiente={(poId, shId) => {
            setSelectedPoId(poId);
            if (shId) {
              setSelectedShipmentId(shId);
              const poObj = orders.find((o) => o.id === poId);
              if (poObj) {
                const supObj =
                  manufacturers.find((m) => String(m.id) === String(poObj.supplier_id)) || null;
                const shList = extractShipmentsFromPO(poObj, supObj, normalizedImporter);
                setShipmentsList(shList);
                const target = shList.find((s) => s.shipmentId === shId) || shList[0];
                setAmbiente(target);
              }
            }
            setSubView('detail');
          }}
        />
      ) : (
      <>
      {/* 1. BANDEJA DE OPERACIONES ACTIVAS POR ORDEN DE COMPRA */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
              Selector Rápido de Operación
            </span>
            <h2 className="text-base sm:text-lg font-black text-slate-900 m-0">
              Bandeja de Operaciones y Ambientes por Orden de Compra ({orders.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSubView('tower')}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-200 cursor-pointer"
          >
            ← Volver a Torre de Control
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStageFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                stageFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              Todas ({orders.length})
            </button>
            {OPERATION_STAGES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStageFilter(st.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                  stageFilter === st.id
                    ? 'bg-[#6a9a04] text-white border-[#6a9a04]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {st.label}
              </button>
            ))}
        </div>

        {filteredOrders.length === 0 ? (
          <div className="p-8 text-center text-slate-400 border border-dashed border-slate-200 rounded-xl">
            <FolderOpen className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p className="text-xs font-bold m-0">
              No hay Órdenes de Compra en esta etapa. Crea una OC en Cobertura / Compras o selecciona "Todas".
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {filteredOrders.map((po) => {
              const sup = manufacturers.find((m) => String(m.id) === String(po.supplier_id));
              const amb = po.id === selectedPO?.id ? ambiente : extractAmbienteFromPO(po, sup);
              const stObj =
                OPERATION_STAGES.find((s) => s.id === amb.stage) || OPERATION_STAGES[0];
              const isSelected = po.id === selectedPO?.id;

              return (
                <button
                  key={po.id}
                  type="button"
                  onClick={() => setSelectedPoId(po.id)}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#6a9a04]/5 border-[#6a9a04] ring-2 ring-[#6a9a04]/20 shadow-sm'
                      : 'bg-slate-50/70 border-slate-200 hover:bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-black text-xs text-slate-900">
                      {amb.operationNumber ? `${amb.operationNumber} · ` : ''}
                      {po.po_number}
                    </span>
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                      {stObj.label}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#6a9a04] mt-1 truncate">
                    {sup?.shortName || sup?.name || 'Fabricante por asignar'}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1.5 font-mono">
                    <span>Fact: {amb.invoiceNumber || 'Pendiente'}</span>
                    <span>BL: {amb.blNumber || 'Pendiente'}</span>
                  </div>
                  {(() => {
                    const clAll = amb.clearanceByScope?.ALL;
                    if (!clAll?.groundDate) return null;
                    const term =
                      (normalizedImporter.terminalTariffs || []).find(
                        (t) => t.id === clAll.terminalId
                      ) || (normalizedImporter.terminalTariffs || [])[0];
                    const st = calculateTerminalStorageStatus({
                      groundDate: clAll.groundDate,
                      dispatchDate: clAll.portExitDate || clAll.dispatchAppointmentDate,
                      terminal: term,
                      containerCount: Math.max(1, (amb.containers || []).length),
                    });
                    const pillCls =
                      st.status === 'storage_incurred'
                        ? 'bg-rose-100 text-rose-800 border-rose-300'
                        : st.status === 'critical_last_day'
                        ? 'bg-orange-100 text-orange-900 border-orange-300'
                        : st.status === 'warning'
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-emerald-100 text-emerald-800 border-emerald-200';
                    return (
                      <div className="mt-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${pillCls}`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          <span>{st.label}</span>
                        </span>
                      </div>
                    );
                  })()}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. FICHA DEL AMBIENTE DE LA OPERACIÓN SELECCIONADA */}
      {selectedPO && (
        <div className="space-y-4">
          {/* Barra superior de control del Ambiente */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-black px-2.5 py-1 rounded-lg bg-slate-900 text-[#a3e635]">
                    {selectedPO.po_number}
                  </span>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 m-0">
                    Ambiente de Operación · {selectedSupplier?.name || 'Fabricante'}
                  </h3>
                  {supplierContract2027?.status === 'signed' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" /> Contrato Marco 2027 Firmado y Sellado ({supplierContract2027.contractNumber})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold border border-rose-200">
                      <AlertTriangle className="w-3 h-3" /> Contrato Marco 2027 Pendiente de Firma/Sello en Portal
                    </span>
                  )}
                  {ambiente.supplierAccepted ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" /> OC Confirmada por Fabricante (Art. 81 RLA)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold border border-amber-200">
                      <Clock className="w-3 h-3" /> Pendiente Acuse de Aceptación de OC
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1 m-0">
                  Total Embarque ({ambiente.shipmentLabel || 'Emb. 1'}):{' '}
                  <strong className="text-slate-900">
                    USD ${totalShipmentUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>{' '}
                  (Total OC: USD ${totalPoUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) · Tax ID Fabricante:{' '}
                  <span className="font-mono font-bold">{selectedSupplier?.taxId || 'Sin capturar'}</span> · C.P.{' '}
                  <span className="font-mono font-bold">{selectedSupplier?.zipCode || '—'}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Etapa de la operación"
                  value={ambiente.stage || 'po_issued'}
                  onChange={(e) => setAmbField('stage', e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800"
                >
                  {OPERATION_STAGES.map((st) => (
                    <option key={st.id} value={st.id}>
                      Etapa: {st.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => handleSaveAmbiente(false)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-extrabold text-white bg-[#6a9a04] hover:bg-[#5a8503] border-none cursor-pointer shadow-sm"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Guardando...' : 'Guardar Ambiente'}
                </button>
              </div>
            </div>

            {/* Selector de Embarques Parciales (1 OC -> N Embarques independientes) + Saldo de OC */}
            <div className="p-3 rounded-xl bg-violet-50/70 border border-violet-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-violet-900 mr-1">
                    Embarques de {selectedPO.po_number}:
                  </span>
                  {shipmentsList.map((sh) => {
                    const isAct = sh.shipmentId === ambiente.shipmentId;
                    return (
                      <div key={sh.shipmentId} className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => handleSelectShipmentAdmin(sh.shipmentId)}
                          className={`px-3 py-1 rounded-lg text-xs font-extrabold border cursor-pointer transition-all ${
                            isAct
                              ? 'bg-violet-700 text-white border-violet-700 shadow-xs'
                              : 'bg-white text-violet-950 border-violet-200 hover:bg-violet-100'
                          }`}
                        >
                          {sh.shipmentLabel || `Emb. ${sh.shipmentIndex}`} ·{' '}
                          {sh.invoiceNumber || 'Sin factura'} ({(sh.containers || []).length} CNT)
                        </button>
                        {shipmentsList.length > 1 && isAct && (
                          <button
                            type="button"
                            onClick={() => handleRemovePartialShipmentAdmin(sh.shipmentId)}
                            title="Eliminar este embarque parcial"
                            className="ml-1 p-1 rounded text-rose-500 hover:bg-rose-100 bg-transparent border-none cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={handleAddPartialShipmentAdmin}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold border-none cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Nuevo Embarque Parcial</span>
                  </button>
                </div>

                <div className="text-[11px] font-mono font-bold text-violet-950">
                  Saldo OC: Ordenado {poFulfillment.totalOrdered.toLocaleString('es-MX')} · Asignado{' '}
                  {poFulfillment.totalShipped.toLocaleString('es-MX')} · Pendiente por embarcar:{' '}
                  <span
                    className={
                      poFulfillment.totalRemaining > 0
                        ? 'text-amber-700 font-black'
                        : 'text-emerald-700 font-black'
                    }
                  >
                    {poFulfillment.totalRemaining.toLocaleString('es-MX')} PZA
                  </span>
                </div>
              </div>

              {/* Desglose editable de qué SKUs y piezas vienen en ESTE embarque parcial */}
              {poItems.length > 0 && (
                <div className="overflow-x-auto bg-white border border-violet-200/80 rounded-xl">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-violet-100/70 text-violet-950 text-[10px] font-extrabold uppercase">
                      <tr>
                        <th className="py-1.5 px-2.5">SKU Fábrica</th>
                        <th className="py-1.5 px-2.5">SKU Interno</th>
                        <th className="py-1.5 px-2.5">Descripción</th>
                        <th className="py-1.5 px-2.5 text-right">Ordenado OC</th>
                        <th className="py-1.5 px-2.5 text-right">
                          Cant. en {ambiente.shipmentLabel || 'Emb. 1'} (0 = no viene aquí)
                        </th>
                        <th className="py-1.5 px-2.5 text-right">P. Unit USD</th>
                        <th className="py-1.5 px-2.5 text-right">Subtotal Embarque</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {poItems.map((it) => {
                        const mapRow = supplierSkuMappings.find(
                          (m) => m.product_id === it.product_id
                        );
                        const qtyMap = ambiente.shippedQtyByItemId || {};
                        const hasCustom =
                          qtyMap[it.id] !== undefined && qtyMap[it.id] !== '';
                        const effQty = hasCustom
                          ? Number(qtyMap[it.id]) || 0
                          : Number(it.quantity) || 0;
                        return (
                          <tr key={it.id} className={effQty === 0 ? 'opacity-50 bg-slate-50' : ''}>
                            <td className="py-1.5 px-2.5 font-bold text-violet-800">
                              {mapRow?.supplier_sku || '—'}
                            </td>
                            <td className="py-1.5 px-2.5 font-bold text-[#6a9a04]">{it.sku}</td>
                            <td className="py-1.5 px-2.5 font-sans font-semibold text-slate-800">
                              {it.name}
                            </td>
                            <td className="py-1.5 px-2.5 text-right text-slate-600">
                              {Number(it.quantity || 0).toLocaleString('es-MX')}
                            </td>
                            <td className="py-1.5 px-2.5 text-right">
                              <input
                                type="number"
                                min="0"
                                placeholder={String(it.quantity || 0)}
                                value={hasCustom ? qtyMap[it.id] : ''}
                                onChange={(e) => {
                                  const rawVal = e.target.value;
                                  const nextMap = { ...qtyMap, [it.id]: rawVal };
                                  const nextTotal = poItems.reduce((sum, row) => {
                                    const q =
                                      nextMap[row.id] !== undefined && nextMap[row.id] !== ''
                                        ? Number(nextMap[row.id]) || 0
                                        : Number(row.quantity) || 0;
                                    return sum + q * (Number(row.unit_price_usd) || 0);
                                  }, 0);
                                  updateAmbienteDirty((prev) => ({
                                    ...prev,
                                    shippedQtyByItemId: nextMap,
                                    finalInvoiceTotalUsd: nextTotal.toFixed(2),
                                  }));
                                }}
                                className="w-24 px-2 py-0.5 text-right rounded border border-violet-300 bg-white font-mono font-bold text-xs"
                              />
                            </td>
                            <td className="py-1.5 px-2.5 text-right">
                              ${Number(it.unit_price_usd || 0).toFixed(2)}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-black text-slate-900">
                              $
                              {(effQty * Number(it.unit_price_usd || 0)).toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Datos Maestros del Ambiente: Identificación, Contrato Art. 81 RLA, Factura Regla 3.1.8 y Transporte */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Columna 1: Materialidad, Contrato y OC (Art. 59 III LA y Arts. 81 / 81-A RLA) */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                    A) Contrato, OC y Valor (Arts. 81 y 81-A RLA)
                  </span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    MVE / Art. 59 III LA
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">No. Operación</label>
                    <input
                      type="text"
                      placeholder="Ej. Op49"
                      value={ambiente.operationNumber || ''}
                      onChange={(e) => setAmbField('operationNumber', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Ref. Agencia Base</label>
                    <input
                      type="text"
                      placeholder="Ej. MZ26-10003-00"
                      value={ambiente.customsBrokerRef || ''}
                      onChange={(e) => setAmbField('customsBrokerRef', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500">
                      Soporte Contractual (Art. 81 VII y 81-A RLA)
                    </label>
                    <select
                      value={ambiente.contractBackingType || 'contrato_digitalizado'}
                      onChange={(e) => setAmbField('contractBackingType', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                    >
                      <option value="contrato_digitalizado">
                        Contrato Marco Anual 2027 Firmado y Sellado (Red Chop) + OC (Art. 81 VII RLA)
                      </option>
                      <option value="marco_e15">
                        Transición Formato E15 (Solo despachos hasta 31/dic/2026) + OC
                      </option>
                      <option value="solo_oc">
                        Orden de Compra Confirmada + Proforma Invoice (PI)
                      </option>
                      <option value="sin_respaldo">
                        ⚠ Sin Contrato ni OC formal (Incumplimiento Art. 81 RLA)
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Folio Contrato / PI
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. CM-FREEMAN-2026"
                      value={ambiente.contractFolio || ''}
                      onChange={(e) => setAmbField('contractFolio', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Vinculación (Art. 64 LA)
                    </label>
                    <select
                      value={ambiente.vinculacion || 'NO'}
                      onChange={(e) => setAmbField('vinculacion', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    >
                      <option value="NO">NO (Sin vinculación)</option>
                      <option value="SI">SÍ (Con vinculación)</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500">
                      Condiciones de Pago y Ref. Transferencia (T/T Swift)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Condiciones de pago..."
                        value={ambiente.paymentTerms || ''}
                        onChange={(e) => setAmbField('paymentTerms', e.target.value)}
                        className="w-1/2 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Ref. Pago / Swift..."
                        value={ambiente.paymentProofsRef || ''}
                        onChange={(e) => setAmbField('paymentProofsRef', e.target.value)}
                        className="w-1/2 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div className="col-span-2 flex items-center justify-between pt-1">
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(ambiente.supplierAccepted)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          updateAmbienteDirty((prev) => ({
                            ...prev,
                            supplierAccepted: checked,
                            supplierAcceptedAt: checked
                              ? prev.supplierAcceptedAt || new Date().toLocaleDateString('es-MX')
                              : '',
                          }));
                        }}
                      />
                      <span>Acuse de Aceptación del Fabricante recibido</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Columna 2: Datos de Factura / Documento Equivalente (Regla 3.1.8 RGCE) */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                    B) Factura Comercial / Doc. Equivalente (Regla 3.1.8)
                  </span>
                  <span className="text-[10px] font-bold text-violet-700 bg-violet-50 px-2 py-0.5 rounded border border-violet-200">
                    COVE / Art. 36-A LA
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      No. Factura (Folio) *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. CI2026910A9"
                      value={ambiente.invoiceNumber || ''}
                      onChange={(e) => setAmbField('invoiceNumber', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Fecha Expedición *
                    </label>
                    <input
                      type="date"
                      value={toIsoDateInput(ambiente.invoiceDate)}
                      onChange={(e) => setAmbField('invoiceDate', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500">
                      Lugar de Expedición (Ciudad, Provincia, País) *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Dongguan, Guangdong, China"
                      value={ambiente.invoicePlaceOfIssue || ''}
                      onChange={(e) => setAmbField('invoicePlaceOfIssue', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      INCOTERM *
                    </label>
                    <select
                      value={ambiente.incoterm || 'FOB'}
                      onChange={(e) => setAmbField('incoterm', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    >
                      <option value="FOB">FOB</option>
                      <option value="EXW">EXW</option>
                      <option value="CIF">CIF</option>
                      <option value="CFR">CFR</option>
                      <option value="DDP">DDP</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Marca (Catálogo del Importador)
                    </label>
                    <select
                      value={ambiente.brandName || normalizedImporter.brands?.[0] || 'GREENLAND'}
                      onChange={(e) => setAmbField('brandName', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                    >
                      {(normalizedImporter.brands || ['GREENLAND']).map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                      <option value="SIN MARCA">SIN MARCA</option>
                    </select>
                  </div>
                  <div className="col-span-2 space-y-1 pt-1">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(ambiente.invoiceOmittedIncoterm)}
                        onChange={(e) => setAmbField('invoiceOmittedIncoterm', e.target.checked)}
                      />
                      <span>Factura del proveedor omitió INCOTERM (Subsanar con Carta 3.1.8)</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(ambiente.invoiceShortDescriptionNeeds318)}
                        onChange={(e) =>
                          setAmbField('invoiceShortDescriptionNeeds318', e.target.checked)
                        }
                      />
                      <span>
                        Descripciones cortas o sin Marca/Serie en factura (Subsanar con Carta 3.1.8)
                      </span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ambiente.priceMatchesPoConfirmed === false}
                        onChange={(e) =>
                          setAmbField('priceMatchesPoConfirmed', !e.target.checked)
                        }
                      />
                      <span>
                        ⚠ Factura trae error en Precios o Cantidades (Exige Refacturación)
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Columna 3: Forwarder, BL e Incrementables (Art. 65 LA) */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                    C) Embarque (BL) e Incrementables (Art. 65 LA)
                  </span>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    Forwarder / Naviera
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500">
                      Bill of Lading (No. BL / Guía) *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. 025G853060"
                      value={ambiente.blNumber || ''}
                      onChange={(e) => setAmbField('blNumber', e.target.value.toUpperCase())}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Flete Marítimo Puro (USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ambiente.oceanFreightPureUsd || ''}
                      onChange={(e) => setAmbField('oceanFreightPureUsd', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      + Cargos Naviera (USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ambiente.oceanCarrierChargesUsd || ''}
                      onChange={(e) => setAmbField('oceanCarrierChargesUsd', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Seguro Mercancía (USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ambiente.insuranceUsd || ''}
                      onChange={(e) => setAmbField('insuranceUsd', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      ETA Puerto Estimada
                    </label>
                    <input
                      type="date"
                      value={ambiente.etaDate || ''}
                      onChange={(e) => setAmbField('etaDate', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 3. AUDITORÍA NORMATIVA DE LOS 8 REQUISITOS DE LA FACTURA (REGLA 3.1.8 RGCE) Y ART. 81 RLA */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                  Prevención de Multas COVE ($26,160 a $43,620 MXN · Arts. 184-A/B LA) y MVE (Art. 185 II LA)
                </span>
                <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                  Verificador de los 8 Requisitos Obligatorios de la Factura (Regla 3.1.8 RGCE) y Contrato/OC (Art. 81 RLA)
                </h3>
              </div>

              {compliance.needsRefacturacion ? (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-100 text-rose-900 text-xs font-extrabold border border-rose-300">
                  <AlertTriangle className="w-3.5 h-3.5" /> Exige Refacturación del Proveedor (No subsanable con Carta 3.1.8)
                </span>
              ) : compliance.needsCarta318 ? (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold border border-amber-300">
                  <FileCheck className="w-3.5 h-3.5" /> Subsanable con Carta Regla 3.1.8 RGCE ({compliance.fixableItems.length} punto(s))
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 text-xs font-extrabold border border-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 8/8 Requisitos Regla 3.1.8 Completos
                </span>
              )}
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                  <tr>
                    <th className="py-2 px-3">Requisito Regla 3.1.8 RGCE / Art. 36-A LA</th>
                    <th className="py-2 px-3">Dato Registrado en el Ambiente</th>
                    <th className="py-2 px-3">Dictamen / Acción Legal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {compliance.regla318Checks.map((chk) => (
                    <tr
                      key={chk.num}
                      className={
                        chk.status === 'refacturar'
                          ? 'bg-rose-50/80'
                          : chk.status === 'fixable_318'
                          ? 'bg-amber-50/60'
                          : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="py-2 px-3 font-bold text-slate-800">
                        {chk.field}
                        <span className="block text-[10px] font-normal text-slate-500">
                          {chk.requirement}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-800">
                        {chk.value}
                      </td>
                      <td className="py-2 px-3">
                        {chk.status === 'ok' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                            ✓ {chk.remedy}
                          </span>
                        ) : chk.status === 'fixable_318' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold border border-amber-300">
                            ✓ {chk.remedy}
                          </span>
                        ) : chk.status === 'refacturar' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 text-[10px] font-extrabold border border-rose-300">
                            ⚠ {chk.remedy}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-300">
                            Pendiente: {chk.remedy}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 4. DESGLOSE DE CONTENEDORES DEL PACKING LIST Y ARMADOR DE DESPACHOS (-00, -01) */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">
                  Packing List por Contenedor y Subdivisión de BL en Fulles / Despachos
                </span>
                <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                  Contenedores del Embarque ({(ambiente.containers || []).length}) y Armado de Despachos (`-00`, `-01`)
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExcelPasteOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-50 text-violet-800 border border-violet-200 text-xs font-bold cursor-pointer hover:bg-violet-100"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" /> Pegar desde Excel
                </button>
                <button
                  type="button"
                  onClick={handleAddContainer}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold border-none cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar Contenedor
                </button>
              </div>
            </div>

            {excelPasteOpen && (
              <div className="p-3 rounded-xl bg-violet-50/70 border border-dashed border-violet-300 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-violet-950">
                    Pega filas directo del Excel del Packing List / Container Breakdown (Contenedor · Sello · SKU · Piezas · Bultos · Peso Bruto kg)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleApplyExcelPasteAdmin(excelPasteText)}
                    disabled={!excelPasteText.trim()}
                    className="px-3 py-1 rounded-lg bg-violet-700 disabled:opacity-40 text-white text-[11px] font-bold border-none cursor-pointer"
                  >
                    Importar filas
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
                      handleApplyExcelPasteAdmin(text);
                    }
                  }}
                  placeholder="Ctrl+V desde Excel aquí (se importa automáticamente al pegar con tabulaciones)..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-violet-200 bg-white text-xs font-mono"
                />
              </div>
            )}

            {(ambiente.containers || []).length === 0 ? (
              <div className="p-6 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs">
                Aún no hay contenedores registrados en el Packing List de esta operación. Puedes <strong>Pegar desde Excel</strong> o agregar manualmente con <strong>"+ Agregar Contenedor"</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                    <tr>
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5">No. Contenedor</th>
                      <th className="py-2 px-2.5">Sello</th>
                      <th className="py-2 px-2.5">SKUs / Piezas en Contenedor</th>
                      <th className="py-2 px-2.5 text-right">Bultos / Cajas</th>
                      <th className="py-2 px-2.5 text-right">Peso Bruto (kg)</th>
                      <th className="py-2 px-2.5">Asignar a Despacho / Pedimento</th>
                      <th className="py-2 px-2 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {(ambiente.containers || []).map((cnt, idx) => (
                      <tr key={cnt.id} className="hover:bg-slate-50">
                        <td className="py-1.5 px-2.5 font-bold text-slate-500">{idx + 1}</td>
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
                            className="w-36 px-2 py-1 rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            placeholder="Sello..."
                            value={cnt.sealNumber || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'sealNumber', e.target.value)
                            }
                            className="w-24 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            placeholder="Ej. GL01: 400, GL03: 800"
                            value={cnt.skuBreakdownText || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'skuBreakdownText', e.target.value)
                            }
                            className="w-44 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            placeholder="0"
                            value={cnt.packages || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'packages', e.target.value)
                            }
                            className="w-24 px-2 py-1 text-right rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={cnt.grossWeightKg || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'grossWeightKg', e.target.value)
                            }
                            className="w-28 px-2 py-1 text-right rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 font-sans">
                          <select
                            value={cnt.dispatchCode || '-00'}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'dispatchCode', e.target.value)
                            }
                            className="px-2.5 py-1 rounded border border-violet-300 bg-violet-50 font-bold text-violet-950 text-xs"
                          >
                            <option value="-00">Despacho -00 (1er Full / Sencillo)</option>
                            <option value="-01">Despacho -01 (2do Full / Sencillo)</option>
                            <option value="-02">Despacho -02 (3er Full / Sencillo)</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveContainer(cnt.id)}
                            className="text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tarjetas de Despachos consolidados con botón directo al Cotizador y Matriz de Glosa */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {(dispatches.length > 0
                ? dispatches
                : [
                    {
                      dispatchCode: '-00',
                      containerListStr: '',
                      totalGrossWeightKg: 0,
                      totalPackages: 0,
                      allocatedOceanPureUsd: Number(ambiente.oceanFreightPureUsd || 0),
                      allocatedOceanCarrierUsd: Number(ambiente.oceanCarrierChargesUsd || 0),
                      allocatedInsuranceUsd: Number(ambiente.insuranceUsd || 0),
                    },
                  ]
              ).map((dsp) => (
                <div
                  key={dsp.dispatchCode}
                  className="p-3.5 rounded-xl bg-violet-50/60 border border-violet-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-black text-violet-950">
                        Despacho{' '}
                        {String(ambiente.customsBrokerRef || selectedPO.po_number || '').replace(
                          /-\d{2}$/,
                          ''
                        )}
                        {dsp.dispatchCode}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-violet-200 text-violet-800">
                        {dsp.containerListStr || 'Contenedores por asignar'}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-700 m-0">
                      Peso Bruto Esperado: <strong>{dsp.totalGrossWeightKg.toLocaleString('es-MX')} kg</strong> · Bultos Esperados: <strong>{dsp.totalPackages.toLocaleString('es-MX')}</strong> · Flete Puro: <strong>USD ${dsp.allocatedOceanPureUsd.toLocaleString('es-MX')}</strong> · Seguro: <strong>USD ${dsp.allocatedInsuranceUsd.toLocaleString('es-MX')}</strong>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onSendDispatchToQuoter?.({
                        po: selectedPO,
                        supplier: selectedSupplier,
                        ambiente,
                        dispatch: dsp,
                        poItems: effectiveShipmentItems,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-sm shrink-0"
                  >
                    <span>Abrir en Cotizador y Glosar Proforma</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* 4B. SEGUIMIENTO MARÍTIMO Y DESPACHO ADUANERO (RELOJ 7 DÍAS LIBRES · CONTECON / TIMSA / SSA) */}
          <CustomsClearanceTracker
            ambiente={ambiente}
            onChangeAmbiente={updateAmbienteDirty}
            dispatches={dispatches}
            terminalTariffs={normalizedImporter.terminalTariffs}
            onOpenImporterSettings={onOpenImporterSettings}
          />

          {/* 5. BÓVEDA DOCUMENTAL POR ACTOR Y GENERADOR DE LAS 3 CARTAS ADUANALES */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Bóveda Documental */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
                  Expediente Electrónico Único (Art. 59 LA y Art. 81 RLA)
                </span>
                <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                  Bóveda Documental por Actor (Compras · Fabricante · Forwarder · Agencia)
                </h3>
              </div>

              {/* Carga Múltiple con Auto-Clasificación (Drag & Drop o selección múltiple) */}
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer?.files?.length) {
                    handleBulkUploadVaultDocs(e.dataTransfer.files);
                  }
                }}
                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#6a9a04]/5 hover:bg-[#6a9a04]/10 border-2 border-dashed border-[#6a9a04]/40 cursor-pointer transition-colors"
              >
                <div className="text-xs">
                  <div className="font-black text-slate-900">
                    Subir Varios Archivos a la Vez (Arrastra o Selecciona Múltiples)
                  </div>
                  <div className="text-[10.5px] text-slate-600">
                    Clasifica automáticamente BL, Factura, Packing List, Debit Note, Cartas y Pedimento por nombre de archivo.
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#6a9a04] text-white text-xs font-extrabold shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingSlot ? 'Subiendo...' : 'Seleccionar Varios'}</span>
                </span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.xml,.zip"
                  disabled={Boolean(uploadingSlot)}
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      handleBulkUploadVaultDocs(e.target.files);
                    }
                    e.target.value = '';
                  }}
                />
              </label>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {REQUIRED_DOCUMENT_SLOTS.map((slot) => {
                  const uploadedDocs = currentPoDocs.filter((d) => d.file_type === slot.type);
                  return (
                    <div
                      key={slot.type}
                      className="p-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/80 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                            {slot.actorLabel}
                          </span>
                          <span className="font-bold text-slate-900">{slot.label}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 block">
                          {slot.legalBasis}
                        </span>
                        {uploadedDocs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {uploadedDocs.map((doc) => (
                              <span
                                key={doc.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleViewDocument(doc.storage_path)}
                                  className="inline-flex items-center gap-1 bg-transparent border-none text-emerald-800 font-bold cursor-pointer p-0 hover:underline"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span className="truncate max-w-[165px]">{doc.file_name}</span>
                                </button>
                                {['bl', 'debit_note', 'invoice', 'packing_list'].includes(
                                  slot.type
                                ) && (
                                  <button
                                    type="button"
                                    onClick={() => handleReparseVaultDoc(doc)}
                                    disabled={uploadingSlot === slot.type}
                                    title="Leer este documento y auto-llenar campos del ambiente"
                                    className="px-1.5 py-0.2 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[9px] font-extrabold border-none cursor-pointer"
                                  >
                                    ⚡ Auto-llenar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteVaultDoc(doc)}
                                  title="Eliminar archivo"
                                  className="text-rose-500 hover:text-rose-700 bg-transparent border-none cursor-pointer font-black px-0.5"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:border-[#6a9a04] text-[11px] font-bold text-slate-700 cursor-pointer shrink-0">
                        <Upload className="w-3 h-3" />
                        <span>
                          {uploadingSlot === slot.type
                            ? 'Subiendo...'
                            : uploadedDocs.length > 0
                            ? '+ Archivo(s)'
                            : 'Subir'}
                        </span>
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.xml,.zip"
                          disabled={uploadingSlot === slot.type}
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length === 1) {
                              handleUploadSlotDocument(files[0], slot.type);
                            } else if (files.length > 1) {
                              (async () => {
                                for (const f of files) {
                                  await handleUploadSlotDocument(f, slot.type);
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
            </section>

            {/* Generador Automático de las 3 Cartas Aduanales en Hoja Membretada y Firmada */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                    Formatos Oficiales en Hoja Membretada · PDF Firmado Automáticamente
                  </span>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                    Cartas Aduanales (Regla 3.1.8 · No Previo · Aclaratoria)
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDownloadLetterPdf}
                    disabled={exportingLetterPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[11px] font-extrabold border-none cursor-pointer shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exportingLetterPdf ? 'Generando PDF...' : 'Descargar PDF Firmado'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(generatedLetter);
                      setCopiedLetter(true);
                      setTimeout(() => setCopiedLetter(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#6a9a04] text-white text-[11px] font-bold border-none cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedLetter ? '✓ Copiada' : 'Copiar'}</span>
                  </button>
                </div>
              </div>

              {/* Tabs de las 3 Cartas */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'carta_318', label: 'Carta Regla 3.1.8 RGCE' },
                  { id: 'no_previo', label: 'Carta de No Previo' },
                  {
                    id: 'aclaratoria',
                    label: needsClarificationLetter
                      ? 'Carta Aclaratoria (Aplica: Mesas)'
                      : 'Carta Aclaratoria (Solo Mesas)',
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveLetterType(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                      activeLetterType === tab.id
                        ? 'bg-violet-700 text-white border-violet-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Controles rápidos dinámicos por operación: Aduana, Agente Aduanal, Alcance y PO */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">
                    Aduana y Titular
                  </label>
                  <select
                    value={ambiente.customsOfficeCode || letterModel.customsOffice.code}
                    onChange={(e) => {
                      const code = e.target.value;
                      const found = (normalizedImporter.customsOffices || []).find(
                        (o) => o.code === code
                      );
                      updateAmbienteDirty((prev) => ({
                        ...prev,
                        customsOfficeCode: code,
                        customsOffice: found?.label || prev.customsOffice,
                      }));
                    }}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold text-[11px]"
                  >
                    {(normalizedImporter.customsOffices || []).map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">
                    Agente Aduanal (No Previo)
                  </label>
                  <select
                    value={ambiente.brokerPatent || letterModel.broker.patent}
                    onChange={(e) => {
                      const pat = e.target.value;
                      const found = (normalizedImporter.customsBrokers || []).find(
                        (b) => b.patent === pat
                      );
                      updateAmbienteDirty((prev) => ({
                        ...prev,
                        brokerPatent: pat,
                        brokerName: found?.name || prev.brokerName,
                      }));
                    }}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold text-[11px]"
                  >
                    {(normalizedImporter.customsBrokers || []).map((b) => (
                      <option key={b.patent} value={b.patent}>
                        A.A. {b.name} (Pat. {b.patent})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">
                    Alcance y PO
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Alcance de la carta"
                      value={letterDispatchScope}
                      onChange={(e) => setLetterDispatchScope(e.target.value)}
                      className="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold"
                    >
                      <option value="ALL">Embarque Completo</option>
                      {dispatches.map((d) => (
                        <option key={d.dispatchCode} value={d.dispatchCode}>
                          Despacho {d.dispatchCode}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={ambiente.includePoInLetters !== false}
                        onChange={(e) => setAmbField('includePoInLetters', e.target.checked)}
                      />
                      <span>PO</span>
                    </label>
                  </div>
                </div>

                {activeLetterType === 'no_previo' && (
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase">
                      Descripción General en Tabla de No Previo
                    </label>
                    <input
                      type="text"
                      placeholder={letterModel.noPrevioRows[0]?.descripcion}
                      value={ambiente.letterMerchandiseDescription || ''}
                      onChange={(e) => setAmbField('letterMerchandiseDescription', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                    />
                  </div>
                )}

                {activeLetterType === 'aclaratoria' && (
                  <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Fracción</label>
                      <input
                        type="text"
                        value={ambiente.clarificationFraction || '94037003.00'}
                        onChange={(e) => setAmbField('clarificationFraction', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Descripción</label>
                      <input
                        type="text"
                        value={ambiente.clarificationDescription || 'MESA PLEGABLE DE PLASTICO'}
                        onChange={(e) => setAmbField('clarificationDescription', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Uso del producto</label>
                      <input
                        type="text"
                        value={ambiente.clarificationUse || 'Venta al Público'}
                        onChange={(e) => setAmbField('clarificationUse', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              {!normalizedImporter.signatureDataUrl && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold flex items-center justify-between gap-2">
                  <span>
                    <PenTool className="w-3.5 h-3.5 inline mr-1" />
                    Aviso: Aún no has cargado tu <strong>firma digitalizada</strong> ni hoja membretada. Puedes configurarlo en la pestaña <strong>3. Perfil del Importador</strong>.
                  </span>
                  {onOpenImporterSettings && (
                    <button
                      type="button"
                      onClick={onOpenImporterSettings}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold border-none cursor-pointer shrink-0"
                    >
                      Ir a Perfil del Importador →
                    </button>
                  )}
                </div>
              )}

              {/* Vista Previa Real en Hoja Membretada */}
              <div
                className="border border-slate-300 rounded-xl bg-white shadow-inner overflow-y-auto max-h-[500px] text-slate-900 text-[11.5px] leading-relaxed"
                style={
                  normalizedImporter.letterheadBgDataUrl
                    ? {
                        backgroundImage: `url(${normalizedImporter.letterheadBgDataUrl})`,
                        backgroundSize: '100% auto',
                        backgroundRepeat: 'no-repeat',
                        backgroundPosition: 'top center',
                        paddingTop: '115px',
                        paddingBottom: '64px',
                        paddingLeft: '36px',
                        paddingRight: '36px',
                      }
                    : { padding: '24px' }
                }
              >
                {/* Solo mostrar encabezado automático con logo si NO hay hoja membretada completa */}
                {!normalizedImporter.letterheadBgDataUrl && (
                  <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b-2 border-[#6a9a04]">
                    {normalizedImporter.letterheadLogoUrl ? (
                      <img
                        src={normalizedImporter.letterheadLogoUrl}
                        alt={normalizedImporter.name}
                        className="h-10 object-contain"
                      />
                    ) : (
                      <span className="font-black text-[#6a9a04] text-sm">
                        {normalizedImporter.name}
                      </span>
                    )}
                    <div className="text-right text-[10px] text-slate-500 leading-tight">
                      <div className="font-black text-slate-800">{normalizedImporter.name}</div>
                      <div>RFC: {normalizedImporter.rfc}</div>
                      <div>
                        {[normalizedImporter.phone, normalizedImporter.email]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                )}

                {/* Cuerpo de la carta */}
                <div className="whitespace-pre-wrap font-sans text-[11.5px] text-slate-900">
                  {generatedLetter}
                </div>

                {/* Firma Digitalizada en Vista Previa */}
                {normalizedImporter.signatureDataUrl && (
                  <div className="mt-4 flex flex-col items-center">
                    <img
                      src={normalizedImporter.signatureDataUrl}
                      alt="Firma digitalizada"
                      className="h-14 object-contain"
                      style={{ mixBlendMode: 'multiply' }}
                    />
                    <span className="text-[10px] font-bold text-slate-500">
                      Firma digitalizada lista para PDF oficial
                    </span>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Barra fija inferior de Auto-Guardado y Guardar Ambiente siempre visible */}
          <div className="sticky bottom-3 z-30 bg-slate-900/95 backdrop-blur-sm text-white border border-slate-700 rounded-2xl px-4 py-2.5 shadow-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-mono font-black text-[#a3e635]">{selectedPO.po_number}</span>
              <span className="text-slate-300">·</span>
              {saving ? (
                <span className="text-amber-300 font-bold">Guardando cambios automáticamente...</span>
              ) : isDirty ? (
                <span className="text-amber-300 font-bold">● Cambios pendientes (auto-guardando en 1s)...</span>
              ) : (
                <span className="text-emerald-300 font-bold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {lastSavedAt
                    ? `Todos los cambios guardados (${lastSavedAt})`
                    : 'Auto-guardado activo · Todos los cambios al día'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (isDirty) await handleSaveAmbiente(true);
                  setSubView('tower');
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-600 cursor-pointer"
              >
                ← Torre de Control
              </button>
              <button
                type="button"
                onClick={() => handleSaveAmbiente(false)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-xs font-black border-none cursor-pointer shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Guardando...' : 'Guardar Ambiente'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </>
      )}

    </div>
  );
}
