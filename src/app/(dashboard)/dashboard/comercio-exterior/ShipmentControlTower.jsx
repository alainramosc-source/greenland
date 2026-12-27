'use client';

import React, { useMemo, useState } from 'react';
import {
  Ship,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Search,
  Download,
  ArrowRight,
  MessageSquare,
  Loader2,
  Filter,
} from 'lucide-react';
import {
  extractShipmentsFromPO,
  embedShipmentsInNotes,
  getEffectiveItemsForShipment,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';
import {
  DEFAULT_TERMINAL_TARIFFS,
  createDefaultClearanceEntry,
  calculateTerminalStorageStatus,
  inferProductCategoryLabel,
  computeControlTowerStats,
  getLocalTodayIso,
} from '@/lib/comercio-exterior/customs-clearance.mjs';
import { resolveDefaultDestinationCity } from '@/lib/comercio-exterior/dispatch-package.mjs';

const fmtMxn = (val) =>
  `$${Number(val || 0).toLocaleString('es-MX', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })} MXN`;

const FILTER_TABS = [
  { id: 'active', label: 'Vivos (Sin Despachar)' },
  { id: 'all', label: 'Todos (Vivos + Histórico)' },
  { id: 'on_ground', label: 'En Piso' },
  { id: 'alert_5_7', label: 'Alerta Días 5–7' },
  { id: 'storage', label: 'Con Almacenaje' },
  { id: 'no_reval', label: 'Falta Revalidar' },
  { id: 'no_proforma', label: 'Falta Proforma' },
  { id: 'no_funds', label: 'Falta Fondos' },
  { id: 'no_appt', label: 'Falta Cita' },
  { id: 'dispatched', label: 'Histórico Despachados' },
];

export default function ShipmentControlTower({
  orders = [],
  manufacturers = [],
  importerProfile = null,
  onSelectOrderToAmbiente,
  onPersistOrderAmbiente,
}) {
  const [filterMode, setFilterMode] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [savingPoId, setSavingPoId] = useState(null);
  const [draftEdits, setDraftEdits] = useState({});

  const tariffs = useMemo(
    () =>
      Array.isArray(importerProfile?.terminalTariffs) &&
      importerProfile.terminalTariffs.length > 0
        ? importerProfile.terminalTariffs
        : DEFAULT_TERMINAL_TARIFFS,
    [importerProfile]
  );

  // Build normalized rows: 1 PO -> 1..N independent partial shipment rows
  // Automatically hides blank placeholder rows of secondary POs that are already consolidated into a host Multi-PO shipment!
  const rows = useMemo(() => {
    const shipmentsByPoId = new Map();
    const consolidatedSecondaryPoIds = new Set();
    for (const po of orders || []) {
      const sup = manufacturers.find((m) => String(m.id) === String(po.supplier_id)) || null;
      const shipments = extractShipmentsFromPO(po, sup, importerProfile);
      shipmentsByPoId.set(String(po.id), { sup, shipments });
      for (const amb of shipments) {
        for (const lid of amb.linkedPoIds || []) {
          if (String(lid) !== String(po.id)) consolidatedSecondaryPoIds.add(String(lid));
        }
      }
    }

    const out = [];
    for (const po of orders || []) {
      const entry = shipmentsByPoId.get(String(po.id));
      const sup = entry?.sup || null;
      const shipments = entry?.shipments || [];
      const totalShipmentsForPo = shipments.length;
      const isConsolidatedChildPo = consolidatedSecondaryPoIds.has(String(po.id));

      for (const amb of shipments) {
        const isBlankPlaceholder =
          !String(amb.invoiceNumber || '').trim() &&
          !String(amb.blNumber || '').trim() &&
          !String(amb.operationNumber || '').trim() &&
          (amb.containers || []).length === 0;
        if (isConsolidatedChildPo && isBlankPlaceholder) {
          continue; // Already represented inside its host Multi-PO shipment row (+1 PO badge)
        }
        const rowKey = `${po.id}::${amb.shipmentId}`;
        const effItems = getEffectiveItemsForShipment(po.items || [], amb);
        const linkedPoCities = [
          po.destination_code ? resolveDefaultDestinationCity(po) : '',
          ...(Array.isArray(amb.linkedPoIds)
            ? amb.linkedPoIds
                .map((lid) => orders.find((o) => String(o.id) === String(lid)))
                .filter((lpo) => lpo?.destination_code)
                .map((lpo) => resolveDefaultDestinationCity(lpo))
            : []),
        ].filter(Boolean);
        const poDerivedDestination = Array.from(new Set(linkedPoCities)).join(' / ');
        const savedDestinationCity = String(amb.clearanceByScope?.ALL?.destinationCity || '').trim();
        // Ignore stale 'SALTILLO' that older versions of createDefaultClearanceEntry stamped on every PO
        const effectiveDestinationCity =
          poDerivedDestination &&
          (!savedDestinationCity ||
            (savedDestinationCity.toUpperCase() === 'SALTILLO' &&
              poDerivedDestination.toUpperCase() !== 'SALTILLO'))
            ? poDerivedDestination
            : savedDestinationCity || poDerivedDestination;
        const baseClearance = createDefaultClearanceEntry({
          vesselVoyage: amb.vesselVoyage || '',
          productCategory: inferProductCategoryLabel(effItems.length ? effItems : po.items || []),
          ...(amb.clearanceByScope?.ALL || {}),
          destinationCity: effectiveDestinationCity,
        });
        const localDraft = draftEdits[rowKey] || {};
        const mergedAmb = { ...amb, ...(localDraft.ambPatch || {}) };
        const mergedClearance = { ...baseClearance, ...(localDraft.clPatch || {}) };

        const term =
          tariffs.find((t) => t.id === mergedClearance.terminalId) || tariffs[0];
        const containerCount = Math.max(1, (mergedAmb.containers || []).length);
        const isDispatched = Boolean(
          mergedClearance.dispatched ||
            mergedClearance.portExitDate ||
            mergedAmb.stage === 'dispatched' ||
            mergedAmb.stage === 'closed'
        );

        const storageStatus = calculateTerminalStorageStatus({
          groundDate: mergedClearance.groundDate,
          dispatchDate:
            mergedClearance.portExitDate ||
            (mergedClearance.dispatched ? mergedClearance.dispatchAppointmentDate : ''),
          terminal: term,
          containerCount,
        });

        const linkedPoNumbers = Array.isArray(mergedAmb.linkedPoIds)
          ? mergedAmb.linkedPoIds
              .map((lid) => orders.find((o) => String(o.id) === String(lid))?.po_number)
              .filter(Boolean)
          : [];

        out.push({
          rowKey,
          shipmentId: amb.shipmentId,
          shipmentIndex: amb.shipmentIndex || 1,
          totalShipmentsForPo,
          allPoShipments: shipments,
          linkedPoNumbers,
          po,
          supplier: sup,
          ambiente: mergedAmb,
          clearance: mergedClearance,
          terminal: term,
          containerCount,
          isDispatched,
          storageStatus,
        });
      }
    }
    return out;
  }, [orders, manufacturers, importerProfile, tariffs, draftEdits]);

  const stats = useMemo(() => computeControlTowerStats(rows), [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterMode === 'active' && r.isDispatched) return false;
      if (filterMode === 'dispatched' && !r.isDispatched) return false;
      if (filterMode === 'on_ground' && (r.isDispatched || r.storageStatus.totalDaysOnGround === 0))
        return false;
      if (
        filterMode === 'alert_5_7' &&
        (r.isDispatched ||
          !['warning', 'critical_last_day'].includes(r.storageStatus.status))
      )
        return false;
      if (filterMode === 'storage' && !(r.storageStatus.chargeableDays > 0)) return false;
      if (filterMode === 'no_reval' && (r.isDispatched || r.clearance.revalidated)) return false;
      if (filterMode === 'no_proforma' && (r.isDispatched || r.clearance.proformaReviewed))
        return false;
      if (filterMode === 'no_funds' && (r.isDispatched || r.clearance.fundsSent)) return false;
      if (filterMode === 'no_appt' && (r.isDispatched || r.clearance.dispatchAppointmentDate))
        return false;

      if (q) {
        const hay = [
          r.ambiente.operationNumber,
          r.po.po_number,
          ...(r.linkedPoNumbers || []),
          r.ambiente.invoiceNumber,
          ...(r.ambiente.containers || []).map((c) => c.containerNumber),
          r.supplier?.shortName,
          r.supplier?.name,
          r.ambiente.blNumber,
          r.clearance.forwarderRef,
          r.ambiente.customsBrokerRef,
          r.terminal?.name,
          r.clearance.destinationCity,
          r.clearance.productCategory,
          r.clearance.comments,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, filterMode, searchQuery]);

  const setDraftField = (rowKey, bucket, key, val) => {
    setDraftEdits((prev) => ({
      ...prev,
      [rowKey]: {
        ambPatch: {
          ...(prev[rowKey]?.ambPatch || {}),
          ...(bucket === 'amb' ? { [key]: val } : {}),
        },
        clPatch: {
          ...(prev[rowKey]?.clPatch || {}),
          ...(bucket === 'cl' ? { [key]: val } : {}),
        },
      },
    }));
  };

  const commitRowUpdate = async (row, { ambPatch = {}, clPatch = {} } = {}) => {
    setSavingPoId(row.rowKey);
    try {
      const nextClearance = {
        ...row.clearance,
        ...clPatch,
      };
      const nextAmb = {
        ...row.ambiente,
        ...ambPatch,
        clearanceByScope: {
          ...(row.ambiente.clearanceByScope || {}),
          ALL: nextClearance,
        },
      };
      const updatedShipments = (row.allPoShipments || [nextAmb]).map((sh) =>
        sh.shipmentId === row.shipmentId ? nextAmb : sh
      );
      const updatedNotes = embedShipmentsInNotes(row.po.notes || '', updatedShipments);
      await onPersistOrderAmbiente?.(row.po.id, updatedNotes, nextAmb, row.shipmentId);
      setDraftEdits((prev) => {
        const copy = { ...prev };
        delete copy[row.rowKey];
        return copy;
      });
    } finally {
      setSavingPoId(null);
    }
  };

  const handleExportControlTowerExcel = async () => {
    const XLSX = await import('xlsx');
    const sheetRows = filteredRows.map((r) => ({
      'NO. OP': r.ambiente.operationNumber || '',
      'ORDEN COMPRA (PO)': r.po.po_number || '',
      FABRICANTE: r.supplier?.shortName || r.supplier?.name || '',
      'FACTURA COMERCIAL': r.ambiente.invoiceNumber || '',
      'NO. BL': r.ambiente.blNumber || '',
      CONTENEDORES: (r.ambiente.containers || [])
        .map((c) => c.containerNumber)
        .filter(Boolean)
        .join(', '),
      'REF. FORWARDER': r.clearance.forwarderRef || '',
      'REF. AA': r.ambiente.customsBrokerRef || '',
      CNTRS: r.containerCount,
      TERMINAL: r.terminal?.name || '',
      'ARRIBO (ATA)': r.clearance.vesselArrivalDate || '',
      'EN PISO (DIA 1)': r.clearance.groundDate || '',
      'DIAS EN PISO': r.storageStatus.totalDaysOnGround || 0,
      'DIAS ALMACENAJE': r.storageStatus.chargeableDays || 0,
      'ALMACENAJE EST. (C/IVA)': r.storageStatus.storageGrandTotal || 0,
      'REPORTADO AA': r.clearance.reportedToBroker || r.clearance.reportedToBrokerDate ? 'SI' : 'NO',
      REVALIDADO: r.clearance.revalidated ? 'SI' : 'NO',
      PROFORMA: r.clearance.proformaReviewed ? 'SI' : 'NO',
      FONDOS: r.clearance.fundsSent ? 'SI' : 'NO',
      'PAGO PEDIMENTO': r.clearance.pedimentoPaid ? 'SI' : 'NO',
      'CITA DESPACHO': r.clearance.dispatchAppointmentDate || '',
      DESPACHADO: r.isDispatched ? 'SI' : 'NO',
      DESTINO: r.clearance.destinationCity || '',
      PRODUCTO: r.clearance.productCategory || '',
      COMENTARIOS: r.clearance.comments || '',
    }));

    const ws = XLSX.utils.json_to_sheet(sheetRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Torre de Control');
    XLSX.writeFile(wb, `Torre_Control_Importaciones_${getLocalTodayIso()}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* 1. KPI STRIP EJECUTIVO */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setFilterMode('active')}
          className="text-left p-3.5 rounded-2xl bg-white border border-slate-200 shadow-xs hover:border-sky-400 transition-all cursor-pointer"
        >
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
            Embarques Vivos
          </span>
          <div className="text-2xl font-black text-slate-900 mt-0.5 font-mono">
            {stats.activeCount}
          </div>
          <span className="text-[11px] font-bold text-sky-700">
            {stats.onGroundActiveCount} actualmente en piso
          </span>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('alert_5_7')}
          className={`text-left p-3.5 rounded-2xl border shadow-xs transition-all cursor-pointer ${
            stats.alertDays5To7Count > 0
              ? 'bg-amber-50 border-amber-300 hover:border-amber-500'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
            Alerta Días 5–7 Libres
          </span>
          <div className="text-2xl font-black text-amber-950 mt-0.5 font-mono">
            {stats.alertDays5To7Count}
          </div>
          <span className="text-[11px] font-bold text-amber-700">
            Próximos a vencer días libres
          </span>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('storage')}
          className={`text-left p-3.5 rounded-2xl border shadow-xs transition-all cursor-pointer ${
            stats.storageIncurredAllCount > 0
              ? 'bg-rose-50 border-rose-300 hover:border-rose-500'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-800">
            Almacenajes (Activos / Hist.)
          </span>
          <div className="text-xl font-black text-rose-950 mt-0.5 font-mono">
            {stats.storageIncurredActiveCount} / {stats.storageIncurredAllCount}
          </div>
          <span className="text-[11px] font-extrabold text-rose-700 font-mono">
            Total: {fmtMxn(stats.totalStorageCostMxn)}
          </span>
        </button>

        <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-1.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
            Pendientes (Embarques Vivos)
          </span>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setFilterMode('no_reval')}
              className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-violet-100 text-[10px] font-black text-slate-800 border-none cursor-pointer"
            >
              Reval: {stats.pendingRevalCount}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('no_proforma')}
              className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-violet-100 text-[10px] font-black text-slate-800 border-none cursor-pointer"
            >
              Proforma: {stats.pendingProformaCount}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('no_funds')}
              className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-violet-100 text-[10px] font-black text-slate-800 border-none cursor-pointer"
            >
              Fondos: {stats.pendingFundsCount}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('no_appt')}
              className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-violet-100 text-[10px] font-black text-slate-800 border-none cursor-pointer"
            >
              Cita: {stats.pendingApptCount}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setFilterMode('dispatched')}
          className="text-left p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 shadow-xs hover:border-emerald-400 transition-all cursor-pointer"
        >
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
            Histórico Despachados
          </span>
          <div className="text-2xl font-black text-emerald-950 mt-0.5 font-mono">
            {stats.dispatchedCount}
          </div>
          <span className="text-[11px] font-bold text-emerald-700">
            de {stats.totalShipments} totales
          </span>
        </button>
      </div>

      {/* 2. BARRA DE FILTROS, BÚSQUEDA Y EXPORTACIÓN */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por Op, PO, BL, Ref. Forwarder, Ref. AA, Terminal, Destino o Comentario..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs font-medium outline-none"
              />
            </div>
            <span className="text-xs font-bold text-slate-500">
              Mostrando {filteredRows.length} de {rows.length}
            </span>
          </div>

          <button
            type="button"
            onClick={handleExportControlTowerExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar Torre a Excel (.xlsx)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Filter className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
          {FILTER_TABS.map((ft) => (
            <button
              key={ft.id}
              type="button"
              onClick={() => setFilterMode(ft.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                filterMode === ft.id
                  ? 'bg-slate-900 text-[#a3e635] border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {ft.label}
            </button>
          ))}
        </div>

        {/* 3. TABLA HORIZONTAL INTERACTIVA (EDICIÓN EN LÍNEA CON AUTO-GUARDADO) */}
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-[11px] whitespace-nowrap">
            <thead className="bg-slate-900 text-slate-100 text-[10px] font-extrabold uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-2.5 sticky left-0 bg-slate-900 z-10">Op / PO / Factura</th>
                <th className="py-2.5 px-2">No. BL y Contenedores</th>
                <th className="py-2.5 px-2">Ref. Forwarder</th>
                <th className="py-2.5 px-2">Ref. AA</th>
                <th className="py-2.5 px-2 text-center">CNTs</th>
                <th className="py-2.5 px-2">Terminal / Puerto</th>
                <th className="py-2.5 px-2">Arribo (ATA)</th>
                <th className="py-2.5 px-2">En Piso (Día 1)</th>
                <th className="py-2.5 px-2">Días / Almacenaje</th>
                <th className="py-2.5 px-1.5 text-center" title="Reportado al Agente Aduanal">
                  Rep. AA
                </th>
                <th className="py-2.5 px-1.5 text-center" title="BL Revalidado">
                  Reval.
                </th>
                <th className="py-2.5 px-1.5 text-center" title="Proforma Recibida y Glosada">
                  Prof.
                </th>
                <th className="py-2.5 px-1.5 text-center" title="Fondos Enviados">
                  Fondos
                </th>
                <th className="py-2.5 px-1.5 text-center" title="Pedimento Pagado">
                  Pago Ped.
                </th>
                <th className="py-2.5 px-2">Cita Despacho</th>
                <th className="py-2.5 px-1.5 text-center" title="Despachado / Salida de Puerto">
                  Desp.
                </th>
                <th className="py-2.5 px-2">Destino</th>
                <th className="py-2.5 px-2">Producto</th>
                <th className="py-2.5 px-2">Comentarios / Incidencias</th>
                <th className="py-2.5 px-2 text-right">Ambiente</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={20} className="py-10 text-center text-slate-400 font-medium">
                    No hay embarques que coincidan con el filtro seleccionado.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const st = r.storageStatus;
                  const isSaving = savingPoId === r.rowKey;
                  const rowBg = r.isDispatched
                    ? 'bg-emerald-50/25 hover:bg-emerald-50/50'
                    : st.status === 'storage_incurred'
                    ? 'bg-rose-50/50 hover:bg-rose-50/80'
                    : st.status === 'critical_last_day'
                    ? 'bg-orange-50/50 hover:bg-orange-50/80'
                    : 'bg-white hover:bg-slate-50';

                  const dayBadgeCls =
                    st.status === 'storage_incurred'
                      ? 'bg-rose-100 text-rose-900 border-rose-300'
                      : st.status === 'critical_last_day'
                      ? 'bg-orange-100 text-orange-950 border-orange-400'
                      : st.status === 'warning'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : st.status === 'safe'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border-slate-200';

                  return (
                    <tr key={r.rowKey} className={rowBg}>
                      {/* Sticky Op / PO / Supplier */}
                      <td className="py-1.5 px-2.5 sticky left-0 bg-inherit z-10 border-r border-slate-200/70">
                        <button
                          type="button"
                          onClick={() => onSelectOrderToAmbiente?.(r.po.id, r.shipmentId)}
                          className="text-left bg-transparent border-none cursor-pointer p-0 group"
                        >
                          <div className="font-mono font-black text-slate-900 group-hover:text-[#6a9a04] flex items-center gap-1">
                            <span>{r.ambiente.operationNumber || r.po.po_number}</span>
                            {r.totalShipmentsForPo > 1 && (
                              <span className="px-1.5 py-0.2 rounded bg-violet-100 text-violet-800 border border-violet-200 text-[9px] font-black">
                                Emb {r.shipmentIndex}/{r.totalShipmentsForPo}
                              </span>
                            )}
                            {(r.linkedPoNumbers || []).length > 0 && (
                              <span
                                title={`Consolidada con: ${r.linkedPoNumbers.join(', ')}`}
                                className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 text-[9px] font-black"
                              >
                                +{r.linkedPoNumbers.length} PO
                              </span>
                            )}
                            {isSaving && <Loader2 className="w-3 h-3 animate-spin text-[#6a9a04]" />}
                          </div>
                          <div className="text-[10px] text-slate-500 font-semibold truncate max-w-[145px]">
                            {r.ambiente.operationNumber ? `${r.po.po_number} · ` : ''}
                            {r.supplier?.shortName || r.supplier?.name || 'Fabricante'}
                          </div>
                          {r.ambiente.invoiceNumber && (
                            <div className="text-[9.5px] font-mono font-bold text-violet-700 truncate max-w-[145px]">
                              Fact: {r.ambiente.invoiceNumber}
                            </div>
                          )}
                          {Array.isArray(r.ambiente.bookingRequests) &&
                            r.ambiente.bookingRequests.length > 0 && (() => {
                              const latestBk =
                                r.ambiente.bookingRequests[r.ambiente.bookingRequests.length - 1];
                              return (
                                <div
                                  className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.2 rounded bg-sky-100 text-sky-900 border border-sky-200 font-mono text-[9px] font-extrabold max-w-[148px] truncate"
                                  title={`Booking solicitado (${latestBk.containerCount}×${latestBk.containerType} · ${latestBk.portOfDischarge} · Ready ${latestBk.readyDate}${latestBk.milestones?.targetEtd ? ` · Est. ETD ${latestBk.milestones.targetEtd}` : ''})`}
                                >
                                  🚢 {latestBk.containerCount}×{latestBk.containerType} · Ready {latestBk.readyDate}
                                </div>
                              );
                            })()}
                        </button>
                      </td>

                      {/* BL + Container numbers list */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="text"
                          placeholder="BL..."
                          value={r.ambiente.blNumber || ''}
                          onChange={(e) =>
                            setDraftField(r.rowKey, 'amb', 'blNumber', e.target.value.toUpperCase())
                          }
                          onBlur={(e) =>
                            commitRowUpdate(r, {
                              ambPatch: { blNumber: e.target.value.toUpperCase() },
                            })
                          }
                          className="w-32 px-1.5 py-1 rounded border border-slate-200 focus:border-[#6a9a04] bg-white/90 font-mono font-bold text-[11px]"
                        />
                        {(r.ambiente.containers || []).length > 0 && (
                          <div
                            className="text-[9.5px] font-mono text-slate-500 truncate max-w-[135px] mt-0.5"
                            title={(r.ambiente.containers || [])
                              .map((c) => c.containerNumber)
                              .filter(Boolean)
                              .join(', ')}
                          >
                            {(r.ambiente.containers || [])
                              .map((c) => c.containerNumber)
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        )}
                      </td>

                      {/* Forwarder Ref */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="text"
                          placeholder="Ref. Fwd..."
                          value={r.clearance.forwarderRef || ''}
                          onChange={(e) =>
                            setDraftField(r.rowKey, 'cl', 'forwarderRef', e.target.value.toUpperCase())
                          }
                          onBlur={(e) =>
                            commitRowUpdate(r, {
                              clPatch: { forwarderRef: e.target.value.toUpperCase() },
                            })
                          }
                          className="w-28 px-1.5 py-1 rounded border border-slate-200 focus:border-[#6a9a04] bg-white/90 font-mono text-[11px]"
                        />
                      </td>

                      {/* AA Ref */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="text"
                          placeholder="MZ26-..."
                          value={r.ambiente.customsBrokerRef || ''}
                          onChange={(e) =>
                            setDraftField(
                              r.rowKey,
                              'amb',
                              'customsBrokerRef',
                              e.target.value.toUpperCase()
                            )
                          }
                          onBlur={(e) =>
                            commitRowUpdate(r, {
                              ambPatch: { customsBrokerRef: e.target.value.toUpperCase() },
                            })
                          }
                          className="w-28 px-1.5 py-1 rounded border border-slate-200 focus:border-[#6a9a04] bg-white/90 font-mono font-bold text-[11px]"
                        />
                      </td>

                      {/* CNTs */}
                      <td className="py-1.5 px-2 text-center font-mono font-black text-slate-800">
                        {r.containerCount}
                      </td>

                      {/* Terminal */}
                      <td className="py-1.5 px-1.5">
                        <select
                          value={r.clearance.terminalId || r.terminal?.id || ''}
                          onChange={(e) =>
                            commitRowUpdate(r, { clPatch: { terminalId: e.target.value } })
                          }
                          className="w-36 px-1.5 py-1 rounded border border-slate-200 bg-white font-bold text-[11px] text-slate-800"
                        >
                          {tariffs.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name.replace(' Manzanillo', '').replace(' (CMSA)', '')} ({t.portCode})
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Arrival ATA */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="date"
                          value={r.clearance.vesselArrivalDate || ''}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: {
                                vesselArrivalDate: e.target.value,
                                maritimeMilestone: e.target.value
                                  ? 'arrived'
                                  : r.clearance.maritimeMilestone,
                              },
                            })
                          }
                          className="px-1.5 py-1 rounded border border-slate-200 bg-white font-mono text-[10px]"
                        />
                      </td>

                      {/* Ground Date (Day 1) */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="date"
                          value={r.clearance.groundDate || ''}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: {
                                groundDate: e.target.value,
                                maritimeMilestone: e.target.value
                                  ? 'discharged'
                                  : r.clearance.maritimeMilestone,
                              },
                            })
                          }
                          className="px-1.5 py-1 rounded border border-rose-200 bg-white font-mono font-bold text-[10px]"
                        />
                      </td>

                      {/* Floor Days & Storage Badge */}
                      <td className="py-1.5 px-2">
                        {st.status === 'pending' ? (
                          <span className="text-[10px] text-slate-400">Sin piso</span>
                        ) : (
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black ${dayBadgeCls}`}
                            >
                              {st.status === 'storage_incurred' ? (
                                <AlertTriangle className="w-2.5 h-2.5" />
                              ) : (
                                <Clock className="w-2.5 h-2.5" />
                              )}
                              <span>
                                Día {st.totalDaysOnGround}/{st.freeDays}
                                {st.chargeableDays > 0 ? ` (+${st.chargeableDays}d)` : ''}
                              </span>
                            </span>
                            {st.storageGrandTotal > 0 && (
                              <div className="text-[10px] font-mono font-black text-rose-700">
                                {fmtMxn(st.storageGrandTotal)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* 5 Inline Checkboxes */}
                      <td className="py-1.5 px-1.5 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[#6a9a04] cursor-pointer"
                          checked={Boolean(
                            r.clearance.reportedToBroker || r.clearance.reportedToBrokerDate
                          )}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: {
                                reportedToBroker: e.target.checked,
                                reportedToBrokerDate: e.target.checked
                                  ? r.clearance.reportedToBrokerDate || getLocalTodayIso()
                                  : '',
                              },
                            })
                          }
                        />
                      </td>
                      <td className="py-1.5 px-1.5 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[#6a9a04] cursor-pointer"
                          checked={Boolean(r.clearance.revalidated)}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: {
                                revalidated: e.target.checked,
                                revalidatedAt: e.target.checked ? getLocalTodayIso() : '',
                              },
                            })
                          }
                        />
                      </td>
                      <td className="py-1.5 px-1.5 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[#6a9a04] cursor-pointer"
                          checked={Boolean(r.clearance.proformaReviewed)}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: {
                                proformaReviewed: e.target.checked,
                                proformaReviewedAt: e.target.checked ? getLocalTodayIso() : '',
                              },
                            })
                          }
                        />
                      </td>
                      <td className="py-1.5 px-1.5 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[#6a9a04] cursor-pointer"
                          checked={Boolean(r.clearance.fundsSent)}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: {
                                fundsSent: e.target.checked,
                                fundsSentAt: e.target.checked ? getLocalTodayIso() : '',
                              },
                            })
                          }
                        />
                      </td>
                      <td className="py-1.5 px-1.5 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[#6a9a04] cursor-pointer"
                          checked={Boolean(r.clearance.pedimentoPaid)}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: {
                                pedimentoPaid: e.target.checked,
                                pedimentoPaidAt: e.target.checked ? getLocalTodayIso() : '',
                              },
                            })
                          }
                        />
                      </td>

                      {/* Cita de Despacho */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="date"
                          value={r.clearance.dispatchAppointmentDate || ''}
                          onChange={(e) =>
                            commitRowUpdate(r, {
                              clPatch: { dispatchAppointmentDate: e.target.value },
                            })
                          }
                          className="px-1.5 py-1 rounded border border-slate-200 bg-white font-mono text-[10px]"
                        />
                      </td>

                      {/* Despachado */}
                      <td className="py-1.5 px-1.5 text-center">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-emerald-600 cursor-pointer"
                          checked={Boolean(r.isDispatched)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            commitRowUpdate(r, {
                              ambPatch: {
                                stage: checked ? 'dispatched' : 'customs_glosa',
                              },
                              clPatch: {
                                dispatched: checked,
                                portExitDate: checked
                                  ? r.clearance.portExitDate ||
                                    r.clearance.dispatchAppointmentDate ||
                                    getLocalTodayIso()
                                  : '',
                                maritimeMilestone: checked ? 'cleared' : 'discharged',
                              },
                            });
                          }}
                        />
                      </td>

                      {/* Destino */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="text"
                          placeholder="Destino PO"
                          value={r.clearance.destinationCity || ''}
                          onChange={(e) =>
                            setDraftField(
                              r.rowKey,
                              'cl',
                              'destinationCity',
                              e.target.value.toUpperCase()
                            )
                          }
                          onBlur={(e) =>
                            commitRowUpdate(r, {
                              clPatch: { destinationCity: e.target.value.toUpperCase() },
                            })
                          }
                          className="w-24 px-1.5 py-1 rounded border border-slate-200 bg-white/90 font-bold text-[10px]"
                        />
                      </td>

                      {/* Producto */}
                      <td className="py-1.5 px-1.5">
                        <input
                          type="text"
                          placeholder="MOBILIARIO"
                          value={r.clearance.productCategory || ''}
                          onChange={(e) =>
                            setDraftField(
                              r.rowKey,
                              'cl',
                              'productCategory',
                              e.target.value.toUpperCase()
                            )
                          }
                          onBlur={(e) =>
                            commitRowUpdate(r, {
                              clPatch: { productCategory: e.target.value.toUpperCase() },
                            })
                          }
                          className="w-24 px-1.5 py-1 rounded border border-slate-200 bg-white/90 font-bold text-[10px]"
                        />
                      </td>

                      {/* Comentarios / Incidencias */}
                      <td className="py-1.5 px-1.5">
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            placeholder="Ej. Previo, retraso patio, rojo..."
                            value={r.clearance.comments || ''}
                            onChange={(e) =>
                              setDraftField(r.rowKey, 'cl', 'comments', e.target.value)
                            }
                            onBlur={(e) =>
                              commitRowUpdate(r, {
                                clPatch: { comments: e.target.value },
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-52 px-2 py-1 rounded border border-slate-200 focus:border-violet-400 bg-white/95 text-[11px]"
                          />
                        </div>
                      </td>

                      {/* Abrir Ambiente */}
                      <td className="py-1.5 px-2 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectOrderToAmbiente?.(r.po.id, r.shipmentId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-[#6a9a04] text-white text-[10px] font-extrabold border-none cursor-pointer transition-colors"
                        >
                          <span>Ambiente</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
