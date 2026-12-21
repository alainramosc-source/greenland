'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  X,
  Ship,
  Send,
  Download,
  Calendar,
  Package,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Mail,
  Plus,
} from 'lucide-react';
import {
  CONTAINER_TYPES,
  DEFAULT_CONTAINER_SPECS,
  normalizeDestinationPort,
  areSameDestinationPort,
  computeHytMilestones,
  buildBookingDraftFromPos,
  countPlannedContainersForPo,
} from '@/lib/comercio-exterior/supplier-booking.mjs';
import { extractShipmentsFromPO } from '@/lib/comercio-exterior/operation-ambiente.mjs';

export default function SupplierBookingModal({
  isOpen,
  onClose,
  primaryPo,
  allPurchaseOrders = [],
  supplier = null,
  bookingConfig = null,
  supplierSkuMappings = [],
  supplierPorts = [],
  onBookingSent,
}) {
  const [selectedPoIds, setSelectedPoIds] = useState([]);
  const [form, setForm] = useState(null);
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successInfo, setSuccessInfo] = useState(null);

  const primaryPort = useMemo(
    () => (primaryPo ? normalizeDestinationPort(primaryPo) : 'MANZANILLO'),
    [primaryPo]
  );

  // Other open POs of this manufacturer that share the EXACT SAME destination port
  const samePortOtherPos = useMemo(() => {
    if (!primaryPo) return [];
    return (allPurchaseOrders || []).filter((po) => {
      if (!po || String(po.id) === String(primaryPo.id)) return false;
      if (po.status === 'cancelled' || po.status === 'received') return false;
      return areSameDestinationPort(normalizeDestinationPort(po), primaryPort);
    });
  }, [allPurchaseOrders, primaryPo, primaryPort]);

  const importerProfileForDraft = useMemo(() => {
    if (!bookingConfig) return {};
    return {
      ...(bookingConfig.consignee || {}),
      shippingInstructionsConfig: bookingConfig.shippingInstructionsConfig || {},
    };
  }, [bookingConfig]);

  // Reset selected POs whenever modal opens on a new primaryPo
  useEffect(() => {
    if (!isOpen || !primaryPo) return;
    setSelectedPoIds([String(primaryPo.id)]);
    setErrorMsg('');
    setSuccessInfo(null);
  }, [isOpen, primaryPo?.id]);

  // Rebuild auto-filled draft whenever selectedPoIds change, preserving user-typed readyDate/workingNo/chineseName
  useEffect(() => {
    if (!isOpen || !primaryPo || selectedPoIds.length === 0) return;
    const chosenPos = selectedPoIds
      .map((id) => (allPurchaseOrders || []).find((p) => String(p.id) === String(id)))
      .filter(Boolean);
    if (chosenPos.length === 0) return;

    const res = buildBookingDraftFromPos({
      selectedPos: chosenPos,
      supplier,
      importerProfile: importerProfileForDraft,
      supplierSkuMappings,
      supplierPorts,
      containerType: form?.containerType || '40HQ',
      readyDate: form?.readyDate || '',
      workingNo: form?.workingNo || '',
    });

    if (res.ok) {
      setForm((prev) => ({
        ...res.draft,
        workingNo: prev?.workingNo ?? res.draft.workingNo,
        readyDate: prev?.readyDate || res.draft.readyDate,
        milestones: computeHytMilestones(prev?.readyDate || res.draft.readyDate),
        shipperChineseName:
          prev?.shipperChineseName !== undefined && prev.shipperChineseName !== ''
            ? prev.shipperChineseName
            : res.draft.shipperChineseName,
        noSensitiveCargoConfirmed:
          prev?.noSensitiveCargoConfirmed !== undefined
            ? prev.noSensitiveCargoConfirmed
            : true,
        sensitiveCargoNote: prev?.sensitiveCargoNote || '',
        specialNotes: prev?.specialNotes || '',
      }));
    }
  }, [isOpen, primaryPo?.id, selectedPoIds.join(','), supplier?.id, importerProfileForDraft]);

  if (!isOpen || !primaryPo || !form) return null;

  const existingBookings = extractShipmentsFromPO(primaryPo, supplier).flatMap((sh) =>
    Array.isArray(sh.bookingRequests) ? sh.bookingRequests : []
  );

  const toggleExtraPo = (poId) => {
    const idStr = String(poId);
    setSelectedPoIds((prev) =>
      prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
    );
  };

  const handleContainerChange = (nextCount, nextType) => {
    const cnt = Math.max(1, Math.min(50, Number(nextCount) || 1));
    const type = CONTAINER_TYPES.includes(nextType) ? nextType : '40HQ';
    const specs = DEFAULT_CONTAINER_SPECS[type] || DEFAULT_CONTAINER_SPECS['40HQ'];
    setForm((prev) => ({
      ...prev,
      containerCount: cnt,
      containerType: type,
      grossWeightKg: Math.round(specs.grossWeightKg * cnt),
      measurementCbm: Math.round(specs.cbm * cnt),
    }));
  };

  const handleReadyDateChange = (iso) => {
    setForm((prev) => ({
      ...prev,
      readyDate: iso,
      milestones: computeHytMilestones(iso),
    }));
  };

  const buildPayload = (action) => ({
    action,
    poIds: selectedPoIds,
    readyDate: form.readyDate,
    workingNo: form.workingNo,
    containerCount: Number(form.containerCount) || 1,
    containerType: form.containerType || '40HQ',
    portOfLoading: form.portOfLoading || 'NINGBO',
    shipperChineseName: form.shipperChineseName || '',
    descriptionOfGoods: form.descriptionOfGoods || '',
    hsCodes: form.hsCodes || '',
    totalCartons: Number(form.totalCartons) || 1,
    grossWeightKg: Number(form.grossWeightKg) || 13000,
    measurementCbm: Number(form.measurementCbm) || 68,
    noSensitiveCargoConfirmed: Boolean(form.noSensitiveCargoConfirmed),
    sensitiveCargoNote: form.sensitiveCargoNote || '',
    specialNotes: form.specialNotes || '',
  });

  const handleDownloadExcel = async () => {
    setErrorMsg('');
    setDownloading(true);
    try {
      const res = await fetch('/api/comercio-exterior/supplier-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload('download')),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || 'Could not generate Booking Excel');
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/);
      const fileName =
        match?.[1] ||
        `Booking_Form_${form.workingNo || primaryPo.po_number}_${form.containerCount}X${form.containerType}.xlsx`;

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err?.message || 'Error downloading Booking Excel.');
    } finally {
      setDownloading(false);
    }
  };

  const handleSendBooking = async () => {
    setErrorMsg('');
    if (!form.readyDate) {
      setErrorMsg('Please select the Cargo Ready Date (货好时间) before sending.');
      return;
    }
    if (!form.noSensitiveCargoConfirmed && !String(form.sensitiveCargoNote || '').trim()) {
      setErrorMsg(
        'If cargo contains batteries, chemicals, or sensitive items, please describe them in the notice field.'
      );
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/comercio-exterior/supplier-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload('send')),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Could not send Booking Request email.');
      }
      setSuccessInfo({
        sentTo: json.sentTo || [],
        sentCc: json.sentCc || [],
        fileName: json.fileName,
        bookingRecord: json.bookingRecord,
      });
      onBookingSent?.(json);
    } catch (err) {
      setErrorMsg(err?.message || 'Error sending Booking Request.');
    } finally {
      setSending(false);
    }
  };

  const ms = form.milestones || computeHytMilestones(form.readyDate);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#6a9a04]/25 border border-[#8cc63f]/40 flex items-center justify-center text-[#a3e635] shrink-0">
              <Ship className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#a3e635]">
                Automated Forwarder Booking Form · 订舱委托书 (托书)
              </div>
              <h2 className="text-base sm:text-lg font-black m-0 truncate">
                {form.containerCount}×{form.containerType} · {form.portOfLoading} → {form.portOfDischarge}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center border-none cursor-pointer shrink-0"
            aria-label="Close booking modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {successInfo && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-1.5">
              <div className="flex items-center gap-2 font-black text-sm text-emerald-800">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>Booking Request Sent to Forwarder! (托书已发送)</span>
              </div>
              <div className="text-xs">
                <strong>To:</strong> {successInfo.sentTo.join(', ')}
              </div>
              {successInfo.sentCc.length > 0 && (
                <div className="text-xs">
                  <strong>CC:</strong> {successInfo.sentCc.join(', ')}
                </div>
              )}
              <div className="text-[11px] text-emerald-800">
                Attachment sent: <span className="font-mono font-bold">{successInfo.fileName}</span> (Price-free). You can also download the Excel file below to share on WeChat.
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Multi-PO Same-Port Consolidation */}
          <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-900">
                  1. Purchase Orders Included
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white font-mono text-[10px] font-bold">
                  Destination Port: {primaryPort} (Locked from PO)
                </span>
              </div>
              <span className="text-[11px] text-indigo-800 font-semibold">
                Zero USD prices are ever shared with the forwarder.
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 text-white font-mono text-[11px] font-extrabold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {primaryPo.po_number} ({primaryPo.destination_code || primaryPort} · {countPlannedContainersForPo(primaryPo)} CNT)
              </span>

              {samePortOtherPos.map((po) => {
                const checked = selectedPoIds.includes(String(po.id));
                return (
                  <button
                    key={po.id}
                    type="button"
                    onClick={() => toggleExtraPo(po.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-[11px] font-bold cursor-pointer transition-all ${
                      checked
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white text-indigo-950 border-indigo-300 hover:bg-indigo-100/70'
                    }`}
                  >
                    {checked ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {po.po_number} ({po.destination_code || primaryPort} · {countPlannedContainersForPo(po)} CNT)
                    </span>
                  </button>
                );
              })}
            </div>
            {samePortOtherPos.length > 0 && (
              <p className="text-[10.5px] text-indigo-800/80 m-0">
                Shipping multiple POs to <strong>{primaryPort}</strong> together? Click any same-port PO above to combine them into ONE Booking Form (托书) automatically.
              </p>
            )}
          </div>

          {/* 2. Quick Factory Inputs (~10 seconds) */}
          <div className="p-4 rounded-xl bg-[#6a9a04]/5 border border-[#6a9a04]/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#365314]">
                2. Confirm Ready Date & Container Plan (Quick Check — 95% Auto-Filled)
              </span>
              <span className="text-[10.5px] font-bold text-slate-600">
                Terms: {form.incoterm} · {form.transportType} · {form.releaseType}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-black text-slate-700 uppercase mb-1">
                  Cargo Ready Date (货好时间) *
                </label>
                <input
                  type="date"
                  value={form.readyDate || ''}
                  onChange={(e) => handleReadyDateChange(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border-2 border-[#6a9a04] bg-white font-mono font-bold text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Container Qty (箱量) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={form.containerCount}
                  onChange={(e) => handleContainerChange(e.target.value, form.containerType)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono font-black text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Container Type (箱型)
                </label>
                <select
                  value={form.containerType}
                  onChange={(e) => handleContainerChange(form.containerCount, e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono font-black text-xs text-slate-900"
                >
                  {CONTAINER_TYPES.map((ct) => (
                    <option key={ct} value={ct}>
                      {ct}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Port of Loading (装货港)
                </label>
                {supplierPorts.length > 0 ? (
                  <select
                    value={form.portOfLoading}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, portOfLoading: e.target.value }))
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                  >
                    {!supplierPorts.includes(form.portOfLoading) && form.portOfLoading && (
                      <option value={form.portOfLoading}>{form.portOfLoading}</option>
                    )}
                    {supplierPorts.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={form.portOfLoading || ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        portOfLoading: e.target.value.toUpperCase(),
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                  />
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Working No. / Ref (工作号 · Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 26J164"
                  value={form.workingNo || ''}
                  onChange={(e) => setForm((prev) => ({ ...prev, workingNo: e.target.value }))}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Shipper Chinese Company Name (发货人公司中文名 · Saved automatically)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 湖州诗奈尔家居有限公司"
                  value={form.shipperChineseName || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, shipperChineseName: e.target.value }))
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                />
              </div>
            </div>

            {/* Live HYT Operational Milestones */}
            {ms.targetEtd && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <div className="p-2 rounded-lg bg-white border border-slate-200">
                  <div className="text-[9.5px] font-bold text-slate-400 uppercase flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#6a9a04]" /> Earliest Empty Pickup
                  </div>
                  <div className="font-mono font-black text-slate-900 mt-0.5">
                    {ms.earliestEmptyPickup}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white border border-slate-200">
                  <div className="text-[9.5px] font-bold text-slate-400 uppercase">
                    CUT SI (ETD - 4d)
                  </div>
                  <div className="font-mono font-black text-indigo-800 mt-0.5">{ms.cutSi}</div>
                </div>
                <div className="p-2 rounded-lg bg-white border border-slate-200">
                  <div className="text-[9.5px] font-bold text-slate-400 uppercase">
                    CUT OFF Customs (ETD - 2d)
                  </div>
                  <div className="font-mono font-black text-amber-700 mt-0.5">{ms.cutOff}</div>
                </div>
                <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                  <div className="text-[9.5px] font-bold text-emerald-700 uppercase">
                    Target ETD (Ready + 7d)
                  </div>
                  <div className="font-mono font-black text-emerald-950 mt-0.5">
                    {ms.targetEtd}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Estimated Cargo Details (Auto-Calculated, Editable) */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-slate-600" />
                3. Estimated Cargo Summary (Pre-Stuffing Estimate — Editable)
              </span>
              <span className="text-[10.5px] text-slate-500">
                Total Units: <strong>{Number(form.totalUnits || 0).toLocaleString('en-US')} PCS</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Est. Total Cartons (件数 CTNS)
                </label>
                <input
                  type="number"
                  min={1}
                  value={form.totalCartons}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, totalCartons: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Est. Gross Weight (KGS 毛重)
                </label>
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={form.grossWeightKg}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, grossWeightKg: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Est. Measurement (CBM 尺码)
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.1"
                  value={form.measurementCbm}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, measurementCbm: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  Description of Goods (货物品名及规格)
                </label>
                <textarea
                  rows={3}
                  value={form.descriptionOfGoods || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, descriptionOfGoods: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                  China HS Code(s) (海关编码)
                </label>
                <textarea
                  rows={3}
                  value={form.hsCodes || ''}
                  onChange={(e) => setForm((prev) => ({ ...prev, hsCodes: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-[11px]"
                />
              </div>
            </div>

            {/* Cargo Safety / Non-Hazardous Declaration (HYT Mandatory Rule) */}
            <div
              className={`p-3 rounded-xl border ${
                form.noSensitiveCargoConfirmed
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : 'bg-rose-50 border-rose-300'
              } space-y-2`}
            >
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.noSensitiveCargoConfirmed)}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      noSensitiveCargoConfirmed: e.target.checked,
                    }))
                  }
                  className="mt-0.5"
                />
                <span className="text-[11px] font-bold text-slate-800">
                  <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-emerald-600" />
                  I confirm this shipment contains <strong>general non-hazardous cargo ONLY</strong> — NO batteries, chemicals, liquids, or sensitive goods. (普通货物，不含电池、化学品或其他敏感货物)
                </span>
              </label>
              {!form.noSensitiveCargoConfirmed && (
                <input
                  type="text"
                  placeholder="Required: Describe sensitive/battery/chemical items for forwarder clearance..."
                  value={form.sensitiveCargoNote || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, sensitiveCargoNote: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-rose-300 bg-white text-xs"
                />
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Optional Remarks for Forwarder (备注)
              </label>
              <input
                type="text"
                placeholder="e.g. Prefer direct vessel to Lázaro Cárdenas / split into 2 lots if needed..."
                value={form.specialNotes || ''}
                onChange={(e) => setForm((prev) => ({ ...prev, specialNotes: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
          </div>

          {/* 4. Email Routing Preview (Authoritative from Perfil del Importador) */}
          <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-indigo-600" />
              Email Distribution (Configured in Greenland Importer Profile)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="font-bold text-slate-500">To (Forwarder): </span>
                <span className="font-mono font-bold text-indigo-800">
                  {form.forwarderEmail || 'Not configured'}
                </span>
                {form.forwarderName && (
                  <span className="text-slate-500"> ({form.forwarderName})</span>
                )}
              </div>
              <div>
                <span className="font-bold text-slate-500">CC (Always Included): </span>
                <span className="font-mono text-slate-700">
                  {[
                    supplier?.email,
                    form.internalBookingCcEmails,
                    form.forwarderCcEmails,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'Greenland Foreign Trade'}
                </span>
              </div>
            </div>
          </div>

          {/* Previous Bookings History on this PO */}
          {existingBookings.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="text-[10px] font-black uppercase text-slate-500">
                Previous Booking Requests Logged on {primaryPo.po_number} ({existingBookings.length})
              </div>
              <div className="space-y-1">
                {existingBookings.slice(-3).reverse().map((bk) => (
                  <div
                    key={bk.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-slate-200"
                  >
                    <span className="font-mono font-bold text-slate-800">
                      {bk.containerCount}×{bk.containerType} · {bk.portOfDischarge}
                      {bk.workingNo ? ` · Ref ${bk.workingNo}` : ''}
                    </span>
                    <span className="text-slate-500">
                      Ready: <strong>{bk.readyDate}</strong> · Sent{' '}
                      {String(bk.requestedAt || '').slice(0, 10)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadExcel}
            disabled={downloading || sending}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-extrabold cursor-pointer disabled:opacity-50"
          >
            {downloading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4 text-slate-700" />
            )}
            <span>Download Booking Excel (.xlsx · WeChat)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-transparent hover:bg-slate-200/70 text-slate-600 text-xs font-bold border-none cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSendBooking}
              disabled={sending || downloading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-xs font-black border-none cursor-pointer shadow-md disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{sending ? 'Sending Booking...' : 'Send Booking to Forwarder (托书)'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
