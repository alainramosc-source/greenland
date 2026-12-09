'use client';

import React, { useMemo, useState } from 'react';
import {
  Ship,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Anchor,
  Calendar,
  DollarSign,
  ShieldCheck,
  Settings,
} from 'lucide-react';
import {
  SHIPPING_LINES,
  MARITIME_MILESTONES,
  DEFAULT_TERMINAL_TARIFFS,
  createDefaultClearanceEntry,
  calculateTerminalStorageStatus,
  getCarrierTrackingUrl,
  getLocalTodayIso,
} from '@/lib/comercio-exterior/customs-clearance.mjs';

const fmtMoney = (val, currency = 'MXN') => {
  const n = Number(val || 0);
  const formatted = n.toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'USD' ? `USD $${formatted}` : `$${formatted} MXN`;
};

const fmtShortDate = (iso) => {
  if (!iso) return '—';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

export default function CustomsClearanceTracker({
  ambiente = {},
  onChangeAmbiente,
  dispatches = [],
  terminalTariffs = DEFAULT_TERMINAL_TARIFFS,
  customsOffices = [],
  customsBrokers = [],
  onOpenImporterSettings,
}) {
  const [activeScope, setActiveScope] = useState('ALL');

  const availableScopes = useMemo(() => {
    const scopes = [
      {
        code: 'ALL',
        label: 'Embarque Completo',
        containerCount: Math.max(1, (ambiente.containers || []).length),
        firstContainer: (ambiente.containers || [])[0]?.containerNumber || '',
      },
    ];
    for (const d of dispatches || []) {
      scopes.push({
        code: d.dispatchCode,
        label: `Despacho ${d.dispatchCode} (${d.containerCount || 1} cnt)`,
        containerCount: Math.max(1, Number(d.containerCount) || 1),
        firstContainer: d.containers?.[0]?.containerNumber || '',
      });
    }
    return scopes;
  }, [ambiente.containers, dispatches]);

  const currentScopeMeta =
    availableScopes.find((s) => s.code === activeScope) || availableScopes[0];

  const clearanceEntry = useMemo(() => {
    const map = ambiente.clearanceByScope || {};
    const baseAll = createDefaultClearanceEntry({
      vesselVoyage: ambiente.vesselVoyage || '',
      ...(map.ALL || {}),
    });
    if (activeScope === 'ALL') return baseAll;
    return createDefaultClearanceEntry({
      ...baseAll,
      ...(map[activeScope] || {}),
    });
  }, [ambiente.clearanceByScope, ambiente.vesselVoyage, activeScope]);

  const updateClearance = (patch) => {
    const map = ambiente.clearanceByScope || {};
    const updatedScopeEntry = {
      ...clearanceEntry,
      ...patch,
    };
    const nextMap = {
      ...map,
      [activeScope]: updatedScopeEntry,
    };
    // Keep vessel/shipping line synced on ALL if editing ALL, AND auto-sync Aduana + Agente Aduanal when Terminal port changes!
    let portSyncPatch = {};
    if (patch.terminalId) {
      const targetTerm = tariffs.find((t) => t.id === patch.terminalId);
      const termText = `${targetTerm?.id || ''} ${targetTerm?.portLabel || ''} ${targetTerm?.name || ''}`.toLowerCase();
      const targetCode =
        termText.includes('lzc') || termText.includes('lazaro') || termText.includes('lázaro')
          ? '510'
          : termText.includes('mzo') || termText.includes('manzanillo')
          ? '160'
          : '';
      if (targetCode) {
        const matchedOff = (customsOffices || []).find((o) => String(o.code) === targetCode);
        const matchedBroker = (customsBrokers || []).find((b) => {
          const ag = String(b.agency || '').toLowerCase();
          if (targetCode === '510') {
            return ag.includes('lazaro') || ag.includes('lázaro') || String(b.patent) === '3772';
          }
          if (targetCode === '160') {
            return ag.includes('manzanillo') || String(b.patent) === '3904';
          }
          return false;
        });
        portSyncPatch = {
          customsOfficeCode: targetCode,
          customsOffice:
            matchedOff?.label ||
            (targetCode === '510'
              ? 'Aduana de Lázaro Cárdenas (510)'
              : 'Aduana de Manzanillo (160)'),
          ...(matchedBroker
            ? {
                brokerPatent: matchedBroker.patent,
                brokerName: matchedBroker.name,
              }
            : {}),
        };
      }
    }

    const nextAmbiente = {
      ...ambiente,
      clearanceByScope: nextMap,
      ...portSyncPatch,
      ...(activeScope === 'ALL' && patch.vesselVoyage !== undefined
        ? { vesselVoyage: patch.vesselVoyage }
        : {}),
    };
    onChangeAmbiente?.(nextAmbiente);
  };

  const tariffs =
    Array.isArray(terminalTariffs) && terminalTariffs.length > 0
      ? terminalTariffs
      : DEFAULT_TERMINAL_TARIFFS;

  const selectedTerminal = useMemo(
    () => tariffs.find((t) => t.id === clearanceEntry.terminalId) || tariffs[0],
    [tariffs, clearanceEntry.terminalId]
  );

  const storageStatus = useMemo(
    () =>
      calculateTerminalStorageStatus({
        groundDate: clearanceEntry.groundDate,
        dispatchDate: clearanceEntry.portExitDate || clearanceEntry.dispatchAppointmentDate,
        terminal: selectedTerminal,
        containerCount: currentScopeMeta?.containerCount || 1,
      }),
    [
      clearanceEntry.groundDate,
      clearanceEntry.portExitDate,
      clearanceEntry.dispatchAppointmentDate,
      selectedTerminal,
      currentScopeMeta?.containerCount,
    ]
  );

  const trackingUrl = getCarrierTrackingUrl(
    clearanceEntry.shippingLineCode,
    ambiente.blNumber,
    currentScopeMeta?.firstContainer
  );

  const checklistItems = [
    { key: 'revalidated', dateKey: 'revalidatedAt', label: 'Revalidado (BL Liberado)' },
    { key: 'proformaReviewed', dateKey: 'proformaReviewedAt', label: 'Proforma Glosada' },
    { key: 'fundsSent', dateKey: 'fundsSentAt', label: 'Fondos Enviados a AA' },
    { key: 'pedimentoPaid', dateKey: 'pedimentoPaidAt', label: 'Pedimento Pagado' },
  ];
  const completedChecks = checklistItems.filter((c) => Boolean(clearanceEntry[c.key])).length;

  const milestoneIdx = Math.max(
    0,
    MARITIME_MILESTONES.findIndex((m) => m.id === (clearanceEntry.maritimeMilestone || 'in_transit'))
  );

  // Clock card color theme based on inclusive 7-free-day status
  const clockCardClass =
    storageStatus.status === 'storage_incurred'
      ? 'bg-rose-50 border-rose-300 text-rose-950'
      : storageStatus.status === 'critical_last_day'
      ? 'bg-orange-50 border-orange-400 text-orange-950'
      : storageStatus.status === 'warning'
      ? 'bg-amber-50 border-amber-300 text-amber-950'
      : storageStatus.status === 'safe'
      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
      : 'bg-slate-50 border-slate-200 text-slate-800';

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-sky-700">
            Tracking Marítimo + Control de Despacho Aduanero · Regla 7 Días Libres Inclusivos (Día 1 = Toca Piso)
          </span>
          <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
            Seguimiento en Despacho Aduanero, Piso en Terminal y Almacenajes (Contecon · TIMSA · SSA)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Alcance del seguimiento de despacho"
            value={activeScope}
            onChange={(e) => setActiveScope(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800"
          >
            {availableScopes.map((sc) => (
              <option key={sc.code} value={sc.code}>
                {sc.label}
              </option>
            ))}
          </select>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-black">
            Checklist: {completedChecks}/{checklistItems.length}
          </span>
        </div>
      </div>

      {/* 1. Tracking Naviero Encaminado (Nowports-ready milestone bar) */}
      <div className="p-3.5 rounded-xl bg-sky-50/50 border border-sky-200/80 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ship className="w-4 h-4 text-sky-700" />
            <span className="text-[11px] font-black uppercase tracking-wider text-sky-950">
              A) Tracking Naviero y Recinto Fiscalizado (Terminal)
            </span>
          </div>
          {trackingUrl && (
            <a
              href={trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold no-underline"
            >
              <span>Rastrear en Naviera</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase">
              Naviera (Carrier)
            </label>
            <select
              value={clearanceEntry.shippingLineCode || ''}
              onChange={(e) => updateClearance({ shippingLineCode: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-xs"
            >
              <option value="">— Seleccionar Naviera —</option>
              {SHIPPING_LINES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase">
              Buque / Viaje (Vessel)
            </label>
            <input
              type="text"
              placeholder="Ej. WAN HAI 517 / E124"
              value={clearanceEntry.vesselVoyage || ''}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/\uFFFD/g, '');
                updateClearance({ vesselVoyage: cleaned.toUpperCase() });
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-600 uppercase flex items-center justify-between">
              <span>Terminal / Patio en Puerto (Tarifario {selectedTerminal?.tariffYear || '2026'})</span>
              {onOpenImporterSettings && (
                <button
                  type="button"
                  onClick={onOpenImporterSettings}
                  className="text-[10px] text-sky-700 hover:underline font-bold bg-transparent border-none cursor-pointer p-0 inline-flex items-center gap-0.5"
                >
                  <Settings className="w-3 h-3" /> Editar Tarifas
                </button>
              )}
            </label>
            <select
              value={clearanceEntry.terminalId || selectedTerminal?.id || ''}
              onChange={(e) => updateClearance({ terminalId: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg border border-sky-300 bg-white font-extrabold text-sky-950 text-xs"
            >
              {tariffs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.portLabel} ({t.freeDays} días libres · Tarifa {t.tariffYear})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Barra de hitos marítimos (lista para conectar API de tracking oceánico) */}
        <div className="flex flex-wrap items-center gap-1 pt-1">
          {MARITIME_MILESTONES.map((ms, idx) => {
            const reached = idx <= milestoneIdx;
            return (
              <button
                key={ms.id}
                type="button"
                onClick={() => updateClearance({ maritimeMilestone: ms.id })}
                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border cursor-pointer transition-all ${
                  idx === milestoneIdx
                    ? 'bg-sky-700 text-white border-sky-700 shadow-xs'
                    : reached
                    ? 'bg-sky-100 text-sky-900 border-sky-300'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {idx + 1}. {ms.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Reloj Inclusivo de 7 Días Libres + Fechas & Checklist de Despacho */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Izquierda (7 cols): Fechas clave + Checklist operativo */}
        <div className="lg:col-span-7 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#6a9a04]" />
              B) Fechas de Despacho Aduanero y Checklist Operativo
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[10px] font-bold text-slate-600">
                1. Llegada Buque (ATA)
              </label>
              <input
                type="date"
                value={clearanceEntry.vesselArrivalDate || ''}
                onChange={(e) =>
                  updateClearance({
                    vesselArrivalDate: e.target.value,
                    maritimeMilestone: e.target.value ? 'arrived' : clearanceEntry.maritimeMilestone,
                  })
                }
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-rose-700">
                2. Tocan Piso (Día 1) *
              </label>
              <input
                type="date"
                value={clearanceEntry.groundDate || ''}
                onChange={(e) =>
                  updateClearance({
                    groundDate: e.target.value,
                    maritimeMilestone: e.target.value ? 'discharged' : clearanceEntry.maritimeMilestone,
                  })
                }
                className="w-full px-2 py-1.5 rounded-lg border-2 border-rose-300 bg-white font-mono font-bold text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600">
                3. Reporte a Agente Aduanal
              </label>
              <input
                type="date"
                value={clearanceEntry.reportedToBrokerDate || ''}
                onChange={(e) => updateClearance({ reportedToBrokerDate: e.target.value })}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600">
                4. Cita de Despacho
              </label>
              <input
                type="date"
                value={clearanceEntry.dispatchAppointmentDate || ''}
                onChange={(e) => updateClearance({ dispatchAppointmentDate: e.target.value })}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600">
                5. Salida Real de Puerto
              </label>
              <input
                type="date"
                value={clearanceEntry.portExitDate || ''}
                onChange={(e) =>
                  updateClearance({
                    portExitDate: e.target.value,
                    maritimeMilestone: e.target.value ? 'cleared' : clearanceEntry.maritimeMilestone,
                  })
                }
                className="w-full px-2 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono font-bold text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600">
                6. Modulación (Semáforo)
              </label>
              <select
                value={clearanceEntry.modulationResult || 'pending'}
                onChange={(e) => updateClearance({ modulationResult: e.target.value })}
                className={`w-full px-2 py-1.5 rounded-lg border font-bold text-xs ${
                  clearanceEntry.modulationResult === 'verde'
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                    : clearanceEntry.modulationResult === 'rojo'
                    ? 'bg-rose-50 border-rose-400 text-rose-900'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <option value="pending">Pendiente</option>
                <option value="verde">🟢 Verde (Desaduanamiento Libre)</option>
                <option value="rojo">🔴 Rojo (Reconocimiento Aduanero)</option>
              </select>
            </div>
          </div>

          {/* Checklist de 4 checks clave (auto-fecha hoy + editable si se capturó después) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {checklistItems.map((item) => {
              const checked = Boolean(clearanceEntry[item.key]);
              return (
                <div
                  key={item.key}
                  className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                    checked
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <label className="inline-flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const isChecked = e.target.checked;
                        updateClearance({
                          [item.key]: isChecked,
                          [item.dateKey]: isChecked
                            ? clearanceEntry[item.dateKey] || getLocalTodayIso()
                            : '',
                        });
                      }}
                    />
                    <span className="truncate">{item.label}</span>
                  </label>
                  {checked && (
                    <input
                      type="date"
                      aria-label={`Fecha ${item.label}`}
                      value={clearanceEntry[item.dateKey] || ''}
                      onChange={(e) =>
                        updateClearance({ [item.dateKey]: e.target.value })
                      }
                      className="px-1.5 py-0.5 rounded-md border border-emerald-300 bg-white/90 text-[10px] font-mono font-bold text-emerald-800 shrink-0"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Comentarios / Incidencias de Puerto (sincronizado con Torre de Control) */}
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
              Comentarios / Incidencias en Puerto (sincronizado con Torre de Control)
            </label>
            <input
              type="text"
              placeholder="Ej. Se tuvo que hacer previo, retraso por saturación en Contecon, tocó rojo en modulación..."
              value={clearanceEntry.comments || ''}
              onChange={(e) => updateClearance({ comments: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            />
          </div>
        </div>

        {/* Derecha (5 cols): Reloj de 7 Días Libres y Calculadora de Almacenaje en Terminal */}
        <div className={`lg:col-span-5 p-4 rounded-xl border-2 space-y-3 ${clockCardClass}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider opacity-80 block">
                Reloj de Piso · {selectedTerminal?.name}
              </span>
              <div className="text-base sm:text-lg font-black flex items-center gap-1.5 mt-0.5">
                {storageStatus.status === 'storage_incurred' ? (
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                ) : storageStatus.status === 'safe' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <Clock className="w-5 h-5 shrink-0" />
                )}
                <span>{storageStatus.label}</span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-lg bg-white/80 border border-current/20 text-[10px] font-mono font-black shrink-0">
              {storageStatus.containerCount} CNT
            </span>
          </div>

          {storageStatus.status === 'pending' ? (
            <p className="text-xs opacity-80 m-0">
              Captura la <strong>Fecha en que Tocan Piso</strong> para activar el contador inclusivo de {storageStatus.freeDays} días libres (tocando piso = Día 1 sin importar la hora).
            </p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 text-center bg-white/80 rounded-xl p-2.5 border border-black/5">
                <div>
                  <div className="text-[10px] font-bold opacity-70 uppercase">Días en Piso</div>
                  <div className="text-lg font-mono font-black">{storageStatus.totalDaysOnGround}</div>
                </div>
                <div>
                  <div className="text-[10px] font-bold opacity-70 uppercase">Último Libre</div>
                  <div className="text-xs font-mono font-black mt-1">
                    {fmtShortDate(storageStatus.lastFreeDayIso)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold opacity-70 uppercase">Inicia Almac.</div>
                  <div className="text-xs font-mono font-black mt-1">
                    {fmtShortDate(storageStatus.firstStorageDayIso)}
                  </div>
                </div>
              </div>

              {/* Desglose de Costos de Almacenaje y Maniobra Base en Terminal */}
              <div className="bg-white/90 rounded-xl p-3 border border-black/10 space-y-1.5 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-700">
                  <span className="inline-flex items-center gap-1">
                    <Anchor className="w-3.5 h-3.5 text-slate-500" />
                    Maniobra base patio ({storageStatus.containerCount} cnt):
                  </span>
                  <span className="font-mono">
                    {fmtMoney(storageStatus.baseHandlingAllContainers, storageStatus.currency)} + IVA
                  </span>
                </div>

                {clearanceEntry.modulationResult === 'rojo' && (
                  <div className="flex items-center justify-between font-bold text-rose-800">
                    <span>Maniobra Reconocimiento Rojo ({storageStatus.containerCount} cnt):</span>
                    <span className="font-mono">
                      {fmtMoney(
                        Number(selectedTerminal?.rojoInspectionPerContainer || 0) *
                          storageStatus.containerCount,
                        storageStatus.currency
                      )}{' '}
                      + IVA
                    </span>
                  </div>
                )}

                <div className="border-t border-slate-200 pt-1.5">
                  {storageStatus.chargeableDays === 0 ? (
                    <div className="flex items-center justify-between font-black text-emerald-800">
                      <span>Almacenajes incurridos:</span>
                      <span className="font-mono">{fmtMoney(0, storageStatus.currency)}</span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {storageStatus.adminControlAllContainers > 0 && (
                        <div className="flex items-center justify-between text-[11px] text-rose-900">
                          <span>
                            Admón y Control (cargo único Día {storageStatus.freeDays + 1}+):{' '}
                            {fmtMoney(storageStatus.adminControlPerContainer, storageStatus.currency)} ×{' '}
                            {storageStatus.containerCount} cnt
                          </span>
                          <span className="font-mono font-bold">
                            {fmtMoney(storageStatus.adminControlAllContainers, storageStatus.currency)}
                          </span>
                        </div>
                      )}
                      {storageStatus.bracketBreakdown.map((br) => (
                        <div
                          key={br.label}
                          className="flex items-center justify-between text-[11px] text-rose-900"
                        >
                          <span>
                            {br.label}: {br.days}d × {fmtMoney(br.dailyRate, storageStatus.currency)} ×{' '}
                            {storageStatus.containerCount} cnt
                          </span>
                          <span className="font-mono font-bold">
                            {fmtMoney(br.subtotalAllContainers, storageStatus.currency)}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between font-black text-rose-950 pt-1 border-t border-rose-200">
                        <span className="inline-flex items-center gap-1">
                          <DollarSign className="w-3.5 h-3.5" />
                          Total Almacenaje + Admón c/IVA (16%):
                        </span>
                        <span className="font-mono text-sm">
                          {fmtMoney(storageStatus.storageGrandTotal, storageStatus.currency)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="text-[10px] text-slate-500 pt-0.5">
                  {storageStatus.isFinalized
                    ? `Conteo cerrado a fecha de ${
                        clearanceEntry.portExitDate ? 'Salida de Puerto' : 'Cita de Despacho'
                      } (${fmtShortDate(
                        clearanceEntry.portExitDate || clearanceEntry.dispatchAppointmentDate
                      )}).`
                    : 'Conteo vivo al día de hoy (captura Cita de Despacho o Salida para cerrarlo).'}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
