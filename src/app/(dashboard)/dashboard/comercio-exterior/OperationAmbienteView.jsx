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
  embedAmbienteInNotes,
  evaluateComplianceRegla318AndArt81,
  aggregateDispatchesFromContainers,
  generateCustomsLetterText,
  buildCustomsLetterModel,
  extractSupplierContract,
  getDefaultImporterProfile,
  detectNeedsClarificationLetter,
  toIsoDateInput,
  parseExcelPasteContainers,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';
import { downloadOfficialCustomsLetterPdf } from '@/lib/comercio-exterior/export-letters-pdf.mjs';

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
  const [selectedPoId, setSelectedPoId] = useState(() => purchaseOrders[0]?.id || '');
  const [stageFilter, setStageFilter] = useState('all');
  const [saving, setSaving] = useState(false);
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
      setAmbiente(extractAmbienteFromPO(selectedPO, selectedSupplier, normalizedImporter));
    }
  }, [selectedPO, selectedSupplier, normalizedImporter]);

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
    setAmbiente((prev) => ({ ...prev, [field]: val }));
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

  const totalPoUsd = useMemo(
    () =>
      poItems.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price_usd) || 0),
        0
      ),
    [poItems]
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
        poItems,
      }),
    [ambiente, selectedPO, selectedSupplier, importerFiscalProfile, poItems]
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
      poItems,
      dispatchCode: letterDispatchScope,
    }),
    [
      activeLetterType,
      ambiente,
      selectedPO,
      selectedSupplier,
      normalizedImporter,
      poItems,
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
    () => detectNeedsClarificationLetter(poItems, products),
    [poItems, products]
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
    setAmbiente((prev) => ({ ...prev, containers: parsed }));
    setExcelPasteText('');
    setExcelPasteOpen(false);
    showToast(`Importados ${parsed.length} contenedor(es) desde Excel`);
  };

  const handleSaveAmbiente = async () => {
    if (!selectedPO) return;
    setSaving(true);
    try {
      const updatedNotes = embedAmbienteInNotes(selectedPO.notes || '', ambiente);
      const { error } = await supabase
        .from('purchase_orders')
        .update({
          notes: updatedNotes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedPO.id);
      if (error) throw error;

      setOrders((prev) =>
        prev.map((o) => (o.id === selectedPO.id ? { ...o, notes: updatedNotes } : o))
      );
      showToast(`Ambiente de ${selectedPO.po_number} guardado en base de datos`);
    } catch (err) {
      showToast('Error al guardar ambiente: ' + (err?.message || 'Error'));
    } finally {
      setSaving(false);
    }
  };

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
    setAmbiente((prev) => ({
      ...prev,
      containers: [...(prev.containers || []), newCnt],
    }));
  };

  const handleUpdateContainer = (cntId, field, value) => {
    setAmbiente((prev) => ({
      ...prev,
      containers: (prev.containers || []).map((c) =>
        c.id === cntId ? { ...c, [field]: value } : c
      ),
    }));
  };

  const handleRemoveContainer = (cntId) => {
    setAmbiente((prev) => ({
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
      showToast(`Documento cargado al expediente: ${file.name}`);
    } catch (err) {
      showToast('Error al subir documento: ' + (err?.message || 'Error'));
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

  const filteredOrders = useMemo(() => {
    if (stageFilter === 'all') return orders;
    return orders.filter((o) => {
      const amb = extractAmbienteFromPO(o);
      return amb.stage === stageFilter;
    });
  }, [orders, stageFilter]);

  const currentPoDocs = selectedPO ? poDocsMap[selectedPO.id] || [] : [];

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#8cc63f]" />
          <span>{toast}</span>
        </div>
      )}

      {/* 1. BANDEJA DE OPERACIONES ACTIVAS POR ORDEN DE COMPRA */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
              Trazabilidad Integral de Comercio Exterior (Art. 59 III LA, Art. 81 RLA y Regla 3.1.8 RGCE)
            </span>
            <h2 className="text-base sm:text-lg font-black text-slate-900 m-0">
              Bandeja de Operaciones y Ambientes por Orden de Compra ({orders.length})
            </h2>
          </div>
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
                  Total OC: <strong>USD ${totalPoUsd.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong> ({poItems.length} SKUs) · Tax ID Fabricante: <span className="font-mono font-bold">{selectedSupplier?.taxId || 'Sin capturar'}</span> · C.P. <span className="font-mono font-bold">{selectedSupplier?.zipCode || '—'}</span>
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
                  onClick={handleSaveAmbiente}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-extrabold text-white bg-[#6a9a04] hover:bg-[#5a8503] border-none cursor-pointer shadow-sm"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Guardando...' : 'Guardar Ambiente'}
                </button>
              </div>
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
                          setAmbiente((prev) => ({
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
                        Despacho {ambiente.customsBrokerRef || selectedPO.po_number}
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
                        poItems,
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
                              <button
                                key={doc.id}
                                type="button"
                                onClick={() => handleViewDocument(doc.storage_path)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold cursor-pointer hover:bg-emerald-100"
                              >
                                <Eye className="w-3 h-3" />
                                <span className="truncate max-w-[180px]">{doc.file_name}</span>
                              </button>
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
                            ? '+ Versión'
                            : 'Subir PDF'}
                        </span>
                        <input
                          type="file"
                          className="hidden"
                          accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.xml,.zip"
                          disabled={uploadingSlot === slot.type}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadSlotDocument(f, slot.type);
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
                      setAmbiente((prev) => ({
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
                      setAmbiente((prev) => ({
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
        </div>
      )}

    </div>
  );
}
