'use client';
import React, { useState, useMemo, useEffect } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  FileCheck2,
  FileMinus2,
  Info,
  Layers,
  Loader2,
  Receipt,
  Store,
  Warehouse,
  X,
} from 'lucide-react';
import {
  BILLING_INVOICE_STATUS_META,
  POS_GLOBAL_EXCLUSION_REASONS,
  buildGlobalInvoicePreviewBreakdown,
  classifyPosTicketsForGlobal,
  computeGlobalSelectionSummary,
  deriveGlobalPeriodFromTickets,
  validateGlobalBillingInfo,
} from '@/lib/accounting-cfdi.mjs';

const fmtMoney = (val, currency = 'MXN') => {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '—';
  return `${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
};

const fmtInt = (val) => {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-MX', { maximumFractionDigits: 0 });
};

/**
 * Dedicated operational billing channels inside Contabilidad → Facturación CFDI:
 * - Mostrador (POS) with individual or Global CFDI (XAXX010101000) consolidation
 * - Consignación PRO with 6 strictly separated control metrics
 * - Complementos de Pago (PPD)
 * - Notas de Crédito (Egreso Tipo E)
 */
export default function FacturacionCanalesView({
  mode = 'mostrador', // 'mostrador' | 'pro' | 'complementos' | 'notas_credito'
  separateGlobal = false,
  onOpenGlobalPos = null,
  posTickets = [],
  posServerMode = false,
  posLoading = false,
  posSummary = null,
  posPageNumber = 1,
  posCanPrev = false,
  posCanNext = false,
  posNotice = null,
  onPosPrevPage,
  onPosNextPage,
  onOpenHistoryFilter = null,
  highlightedTicketFolio = '',
  onClearHighlightedTicket = null,
  proConsignment = [],
  ppdPendingRep = [],
  onConvertPosTickets,
  onConvertProSale,
  onStartCreditNote,
}) {
  // Full-period selection state: supports both manual multi-page selection (`includedIds`)
  // and server-wide full-period selection (`scope: 'all_period'` + `excludedIds`).
  const [selectionScope, setSelectionScope] = useState('manual'); // 'manual' | 'all_period'
  const [includedIds, setIncludedIds] = useState(() => new Set());
  const [excludedIds, setExcludedIds] = useState(() => new Set());
  const [cachedTicketsById, setCachedTicketsById] = useState(() => new Map());

  const initialPeriod = useMemo(() => deriveGlobalPeriodFromTickets([], posTickets), []);
  const [globalMonth, setGlobalMonth] = useState(initialPeriod.month);
  const [globalYear, setGlobalYear] = useState(initialPeriod.year);
  const [periodTouched, setPeriodTouched] = useState(false);
  const [globalError, setGlobalError] = useState(null);
  const [showGlobalBreakdown, setShowGlobalBreakdown] = useState(false);
  const [showExclusionSummary, setShowExclusionSummary] = useState(false);

  const autoDerivedPeriod = useMemo(
    () => deriveGlobalPeriodFromTickets([], posTickets),
    [posTickets]
  );

  const activeGlobalYear = periodTouched ? globalYear : autoDerivedPeriod.year;
  const activeGlobalMonth = periodTouched ? globalMonth : autoDerivedPeriod.month;

  const classification = useMemo(
    () => classifyPosTicketsForGlobal(posTickets, { year: activeGlobalYear, month: activeGlobalMonth }),
    [posTickets, activeGlobalYear, activeGlobalMonth]
  );

  const selectionSummary = useMemo(
    () =>
      computeGlobalSelectionSummary(
        { scope: selectionScope, includedIds, excludedIds },
        classification.rows,
        posServerMode ? posSummary : null
      ),
    [selectionScope, includedIds, excludedIds, classification.rows, posServerMode, posSummary]
  );

  // Loaded tickets currently selected (preserving manually selected tickets from previously visited pages)
  const selectedLoadedTickets = useMemo(() => {
    if (selectionScope === 'all_period') {
      return classification.eligible
        .filter((r) => !excludedIds.has(r.ticketId))
        .map((r) => r.ticket);
    }
    const pageById = new Map((posTickets || []).map((t) => [t.id || t.source_id, t]));
    const result = [];
    for (const id of includedIds) {
      const found = pageById.get(id) || cachedTicketsById.get(id);
      if (found) result.push(found);
    }
    return result;
  }, [selectionScope, classification.eligible, excludedIds, posTickets, includedIds, cachedTicketsById]);

  const derivedPeriod = useMemo(
    () => deriveGlobalPeriodFromTickets(selectedLoadedTickets, posTickets),
    [selectedLoadedTickets, posTickets]
  );

  useEffect(() => {
    if (selectionScope === 'manual' && selectedLoadedTickets.length > 0 && !derivedPeriod.mixedMonths) {
      setGlobalMonth(derivedPeriod.month);
      setGlobalYear(derivedPeriod.year);
    } else if (!periodTouched && posTickets.length > 0) {
      setGlobalMonth(derivedPeriod.month);
      setGlobalYear(derivedPeriod.year);
    }
  }, [
    selectionScope,
    selectedLoadedTickets.length,
    derivedPeriod.month,
    derivedPeriod.year,
    derivedPeriod.mixedMonths,
    periodTouched,
    posTickets.length,
  ]);

  const clearSelection = () => {
    setGlobalError(null);
    setSelectionScope('manual');
    setIncludedIds(new Set());
    setExcludedIds(new Set());
    setCachedTicketsById(new Map());
  };

  const handleChangePeriod = (nextYear, nextMonth) => {
    setPeriodTouched(true);
    setGlobalYear(nextYear);
    setGlobalMonth(nextMonth);
    clearSelection();
  };

  const togglePos = (ticket) => {
    const id = ticket.id || ticket.source_id;
    setGlobalError(null);
    if (selectionScope === 'all_period') {
      setExcludedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      return;
    }
    setIncludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setCachedTicketsById((prev) => {
      const next = new Map(prev);
      if (includedIds.has(id)) next.delete(id);
      else next.set(id, ticket);
      return next;
    });
  };

  const handleSelectAllPeriod = () => {
    setGlobalError(null);
    setSelectionScope('all_period');
    setExcludedIds(new Set());
    setIncludedIds(new Set());
  };

  const globalBreakdown = useMemo(
    () =>
      buildGlobalInvoicePreviewBreakdown(selectedLoadedTickets, {
        year: activeGlobalYear,
        month: activeGlobalMonth,
        scope: selectionScope,
        periodEligibleCount: selectionSummary.periodEligibleCount,
        excludedCount: selectionSummary.manualExcludedCount,
        serverPendingTotal: posServerMode ? posSummary?.pending_total : null,
      }),
    [
      selectedLoadedTickets,
      activeGlobalYear,
      activeGlobalMonth,
      selectionScope,
      selectionSummary.periodEligibleCount,
      selectionSummary.manualExcludedCount,
      posServerMode,
      posSummary?.pending_total,
    ]
  );

  if (mode === 'mostrador') {
    const handleGlobalConvert = () => {
      setGlobalError(null);
      if (selectionScope === 'all_period' && selectionSummary.spansUnloadedPages) {
        setGlobalError(
          `La selección abarca ${selectionSummary.selectedCount} tickets de todo el periodo ${activeGlobalYear}-${activeGlobalMonth} (en múltiples páginas del servidor). Su consolidación directa se habilitará al conectar el contrato SQL de Factura Global.`
        );
        return;
      }
      if (derivedPeriod.mixedMonths) {
        setGlobalError(
          `Los tickets seleccionados pertenecen a meses distintos (${derivedPeriod.periods.join(', ')}). La Factura Global mensual SAT admite únicamente tickets de un mismo mes.`
        );
        return;
      }
      const check = validateGlobalBillingInfo({ periodicity: '04', months: activeGlobalMonth, year: activeGlobalYear });
      if (!check.valid) {
        setGlobalError(check.error);
        return;
      }
      if (onConvertPosTickets) {
        onConvertPosTickets(selectedLoadedTickets, true, check.info);
      }
    };

    const exclusionReasonEntries = Object.entries(classification.exclusionCountsByReason);
    const normalizedHighlight = String(highlightedTicketFolio || '').trim().toUpperCase();

    return (
      <div className="space-y-4">
        {posNotice && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold">
            {posNotice}
          </div>
        )}

        {normalizedHighlight && (
          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-950 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              Navegación desde Historial · Mostrando referencia del ticket{' '}
              <code className="font-mono font-black">{highlightedTicketFolio}</code>
            </span>
            {onClearHighlightedTicket && (
              <button
                type="button"
                onClick={onClearHighlightedTicket}
                className="px-2 py-0.5 rounded-lg bg-white hover:bg-sky-100 text-sky-900 font-bold border border-sky-200 cursor-pointer text-[11px]"
              >
                Limpiar resaltado
              </button>
            )}
          </div>
        )}

        {posSummary && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-white/90 border border-slate-200 rounded-2xl p-3.5 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase text-slate-400">Pendiente POS</p>
              <p className="text-base font-black font-mono text-amber-800 mt-0.5">
                {fmtMoney(posSummary.pending_total, posSummary.currency || 'MXN')}
              </p>
              <p className="text-[10px] text-slate-500">{fmtInt(posSummary.pending_units)} u. pendientes</p>
            </div>
            <div className="bg-white/90 border border-slate-200 rounded-2xl p-3.5 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase text-slate-400">Total Tickets (Filtro)</p>
              <p className="text-base font-black font-mono text-slate-900 mt-0.5">{fmtInt(posSummary.total_count)}</p>
            </div>
            <div className="bg-white/90 border border-slate-200 rounded-2xl p-3.5 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase text-slate-400">Históricos</p>
              <p className="text-base font-black font-mono text-purple-800 mt-0.5">{fmtInt(posSummary.historical_count)}</p>
            </div>
            <div className="bg-white/90 border border-slate-200 rounded-2xl p-3.5 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase text-slate-400">En Revisión</p>
              <p className="text-base font-black font-mono text-rose-700 mt-0.5">{fmtInt(posSummary.review_count)}</p>
            </div>
          </div>
        )}

        {/* Resumen Visual de Factura Global Mensual (oculto si separateGlobal apunta a Global POS TEST) */}
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <Store className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                  Ventas de Mostrador (POS) · {separateGlobal ? 'Facturación Individual de Tickets' : 'Facturación Individual o Global Mensual'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Comparte el mismo control de saldo que la autofactura: un ticket reservado o facturado queda excluido automáticamente. Hereda la forma de pago del ticket (01, 03, 04 o 28) sin selección manual. <strong>Solo tickets de Mostrador POS</strong> (los pedidos de distribuidores nunca se incorporan automáticamente).
                </p>
              </div>
            </div>
            {separateGlobal ? (
              <div className="flex items-center gap-2 text-xs text-slate-700 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2">
                <span>
                  Para el cierre mensual abre <strong>Global POS TEST</strong>.
                </span>
                {onOpenGlobalPos && (
                  <button
                    type="button"
                    onClick={onOpenGlobalPos}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[11px] border-none cursor-pointer"
                  >
                    Abrir Global POS TEST
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Mes Factura Global"
                  value={activeGlobalMonth}
                  onChange={(e) => handleChangePeriod(activeGlobalYear, e.target.value)}
                  className="px-2 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-xs font-bold"
                >
                  {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => (
                    <option key={m} value={m}>
                      Mes {m}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  aria-label="Año Factura Global"
                  value={activeGlobalYear}
                  onChange={(e) => handleChangePeriod(e.target.value, activeGlobalMonth)}
                  className="w-20 px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs font-bold"
                />
                <button
                  type="button"
                  disabled={selectionSummary.selectedCount === 0}
                  onClick={() => setShowGlobalBreakdown(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 font-extrabold text-xs cursor-pointer disabled:opacity-40"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Desglose previo ({selectionSummary.selectedCount})</span>
                </button>
                <button
                  type="button"
                  disabled={selectionSummary.selectedCount === 0}
                  onClick={handleGlobalConvert}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-40"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Factura Global ({selectionSummary.selectedCount} seleccionados)</span>
                </button>
              </div>
            )}
          </div>

          {!separateGlobal && (
            <>
              {/* 4-metric Global Period Eligibility Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <p className="text-[10px] font-extrabold uppercase text-emerald-800">
                    Elegibles · {activeGlobalYear}-{activeGlobalMonth}
                  </p>
                  <p className="text-sm font-black font-mono text-emerald-950 mt-0.5">
                    {fmtInt(selectionSummary.periodEligibleCount)} ticket(s)
                  </p>
                  <p className="text-[10px] text-emerald-800 font-mono">
                    {posServerMode && selectionSummary.periodEligibleCount > classification.eligibleCount
                      ? `Pág. actual: ${classification.eligibleCount} (${fmtMoney(classification.eligibleTotal)})`
                      : fmtMoney(classification.eligibleTotal)}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] font-extrabold uppercase text-slate-500">Excluidos (vista)</p>
                    {classification.excludedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowExclusionSummary((v) => !v)}
                        className="text-[10px] font-bold text-indigo-700 underline bg-transparent border-none cursor-pointer p-0"
                      >
                        {showExclusionSummary ? 'Ocultar motivos' : 'Ver motivos'}
                      </button>
                    )}
                  </div>
                  <p className="text-sm font-black font-mono text-slate-800 mt-0.5">
                    {fmtInt(classification.excludedCount)} ticket(s)
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {classification.excludedCount === 0
                      ? 'Sin exclusiones en esta página'
                      : `${exclusionReasonEntries.length} motivo(s) detectado(s)`}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
                  <p className="text-[10px] font-extrabold uppercase text-indigo-800">Selección Global Activa</p>
                  <p className="text-sm font-black font-mono text-indigo-950 mt-0.5">
                    {fmtInt(selectionSummary.selectedCount)} de {fmtInt(selectionSummary.periodEligibleCount)}
                  </p>
                  <p className="text-[10px] text-indigo-800">
                    {selectionScope === 'all_period'
                      ? `Periodo completo${selectionSummary.manualExcludedCount > 0 ? ` (−${selectionSummary.manualExcludedCount} excl.)` : ''}`
                      : 'Selección manual'}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200">
                  <p className="text-[10px] font-extrabold uppercase text-amber-900">Importe Seleccionado (Vista)</p>
                  <p className="text-sm font-black font-mono text-amber-950 mt-0.5">
                    {fmtMoney(globalBreakdown.totals.total)}
                  </p>
                  <p className="text-[10px] text-amber-900 font-mono">
                    Sub {fmtMoney(globalBreakdown.totals.subtotal)} · IVA {fmtMoney(globalBreakdown.totals.iva)}
                  </p>
                </div>
              </div>

              {/* Exclusion Reason Breakdown Strip */}
              {(showExclusionSummary || classification.excludedCount > 0) && exclusionReasonEntries.length > 0 && (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-extrabold text-slate-600 mr-1">Motivos de exclusión en página:</span>
                  {exclusionReasonEntries.map(([code, count]) => {
                    const rMeta = POS_GLOBAL_EXCLUSION_REASONS[code];
                    return (
                      <span
                        key={code}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${rMeta?.badge || 'bg-slate-100 text-slate-700 border-slate-200'}`}
                      >
                        <span>{rMeta?.label || code}:</span>
                        <span className="font-mono">{count}</span>
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Full-Period Bulk Selection Bar (never limited to the 50-row visible page!) */}
              <div className="p-2.5 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <CheckSquare className="w-4 h-4 text-[#a3e635] shrink-0" />
                  {selectionScope === 'all_period' ? (
                    <span className="font-bold">
                      Seleccionados todos los elegibles del periodo{' '}
                      <strong className="font-mono text-[#a3e635]">
                        {activeGlobalYear}-{activeGlobalMonth}
                      </strong>
                      : <strong className="font-mono">{fmtInt(selectionSummary.selectedCount)}</strong> de{' '}
                      <strong className="font-mono">{fmtInt(selectionSummary.periodEligibleCount)}</strong>
                      {selectionSummary.manualExcludedCount > 0 && (
                        <span className="ml-1 text-amber-300">
                          ({selectionSummary.manualExcludedCount} excluido(s) manualmente)
                        </span>
                      )}
                      {selectionSummary.spansUnloadedPages && (
                        <span className="ml-1.5 text-[10px] text-slate-300">
                          · Abarca páginas adicionales en servidor (pág. actual: {selectionSummary.pageSelectedCount}/
                          {selectionSummary.pageEligibleCount})
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="font-semibold text-slate-200">
                      Selección masiva por periodo completo (respeta paginación de servidor):{' '}
                      <strong className="text-white">{fmtInt(selectionSummary.selectedCount)}</strong> seleccionado(s).
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={selectionSummary.periodEligibleCount === 0}
                    onClick={handleSelectAllPeriod}
                    className="px-2.5 py-1 rounded-lg bg-[#6a9a04] hover:bg-[#598203] text-white font-extrabold text-[11px] border-none cursor-pointer disabled:opacity-40"
                  >
                    Seleccionar todos los elegibles del periodo ({fmtInt(selectionSummary.periodEligibleCount)})
                  </button>
                  {selectionSummary.selectedCount > 0 && (
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-[11px] border-none cursor-pointer"
                    >
                      Limpiar selección
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {globalError && (
          <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold">
            {globalError}
          </div>
        )}

        <div className="bg-white/90 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          {posServerMode && (
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-600">
                Página {posPageNumber} (cursor de servidor · máx. 50/página)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!posCanPrev || posLoading}
                  onClick={onPosPrevPage}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                </button>
                <button
                  type="button"
                  disabled={!posCanNext || posLoading}
                  onClick={onPosNextPage}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold border-none cursor-pointer disabled:opacity-40"
                >
                  Siguiente <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {posLoading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-[#6a9a04]" />
              <span>Consultando tickets de mostrador...</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase text-slate-400">
                    {!separateGlobal && <th className="py-2.5 px-3 w-8" />}
                    <th className="py-2.5 px-3">Ticket / Fecha</th>
                    <th className="py-2.5 px-3">Descripción</th>
                    <th className="py-2.5 px-3 text-right">Unidades</th>
                    <th className="py-2.5 px-3 text-right">Total (IVA inc.)</th>
                    <th className="py-2.5 px-3">{separateGlobal ? 'Estado' : 'Estado / Elegibilidad Global'}</th>
                    <th className="py-2.5 px-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classification.rows.map((entry) => {
                    const t = entry.ticket;
                    const tid = entry.ticketId;
                    const folio = t.folio || t.order_folio;
                    const status = t.billing_status || 'pending';
                    const meta = BILLING_INVOICE_STATUS_META[status] || BILLING_INVOICE_STATUS_META.pending;
                    const individualSelectable = status === 'pending' && entry.exclusion_reason !== 'external_invoiced' && !String(t.external_folio || '').trim() && !t.external_invoiced;
                    const globalChecked = selectionSummary.isTicketSelected(tid, entry.eligible);
                    const isHighlighted = normalizedHighlight && String(folio || '').toUpperCase() === normalizedHighlight;
                    const linkedCfdi =
                      t.related_cfdi ||
                      (Array.isArray(t.related_cfdis) && t.related_cfdis[0]) ||
                      (t.cfdi_folio ? { folio: t.cfdi_folio, series: t.cfdi_series || '' } : null);
                    const linkedCfdiQuery = linkedCfdi
                      ? linkedCfdi.series && linkedCfdi.folio
                        ? `${linkedCfdi.series}-${linkedCfdi.folio}`
                        : String(linkedCfdi.folio || linkedCfdi.uuid || '')
                      : '';

                    return (
                      <tr
                        key={tid}
                        className={isHighlighted ? 'bg-amber-50/90 ring-1 ring-inset ring-amber-300' : 'hover:bg-slate-50/60'}
                      >
                        {!separateGlobal && (
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              aria-label={`Seleccionar ticket ${folio}`}
                              disabled={!entry.eligible}
                              checked={globalChecked}
                              onChange={() => togglePos(t)}
                            />
                          </td>
                        )}
                        <td className="py-2.5 px-3 font-mono">
                          <p className="font-black text-slate-900">{folio}</p>
                          <p className="text-[10px] text-slate-500">
                            {t.date || t.day}{' '}
                            {t.pos_form || t.payment_form ? `· Forma ${t.pos_form || t.payment_form}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800">
                          {t.customer_label || t.commercial_client || 'Venta Mostrador'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {t.units ?? t.pending_units ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                          {fmtMoney(t.total ?? t.total_amount ?? t.gross)}
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${meta.badge}`}>
                              {meta.label}
                            </span>
                            {!separateGlobal && (
                              entry.eligible ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  Elegible Global
                                </span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    entry.exclusion_meta?.badge || 'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  Excluido: {entry.exclusion_label}
                                </span>
                              )
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                          {status === 'invoiced' && onOpenHistoryFilter && (
                            <button
                              type="button"
                              onClick={() => onOpenHistoryFilter(linkedCfdiQuery || String(folio || ''))}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-extrabold border border-emerald-200 cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>{linkedCfdiQuery ? `Ver CFDI ${linkedCfdiQuery}` : 'Ver CFDI'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!individualSelectable}
                            onClick={() => onConvertPosTickets && onConvertPosTickets([t], false, null)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-extrabold border-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" /> Facturar ticket
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modal de Desglose Previo a Emisión de Factura Global */}
        {showGlobalBreakdown && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Desglose previo Factura Global"
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-xs">
              <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
                <div>
                  <h4 className="font-black text-sm flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#a3e635]" />
                    <span>Desglose previo · Factura Global Mensual ({globalBreakdown.period})</span>
                  </h4>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Público en General (XAXX010101000) · Periodicidad 04 (Mensual) · Selección:{' '}
                    <strong>{fmtInt(globalBreakdown.selectedPeriodCount)}</strong> ticket(s)
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar desglose global"
                  onClick={() => setShowGlobalBreakdown(false)}
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border-none cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 flex items-start gap-2">
                  <Info className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    <strong>Vista previa de diseño UI (sin timbrado):</strong> el cálculo definitivo de impuestos, redondeo SAT y forma de pago predominante se conectará al contrato SQL oficial de Factura Global. Incluye exclusivamente tickets elegibles de Mostrador POS.
                  </p>
                </div>

                {globalBreakdown.isPartialPagePreview && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-semibold">
                    Selección de periodo completo activa ({fmtInt(globalBreakdown.selectedPeriodCount)} tickets en servidor). La tabla inferior muestra únicamente los {fmtInt(globalBreakdown.loadedTicketCount)} tickets cargados en la página actual; PostgreSQL consolidará el conjunto completo al emitir.
                  </div>
                )}

                {/* Resumen agrupado por Forma de Pago */}
                <div className="space-y-1.5">
                  <h5 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    1. Desglose por Forma de Pago SAT
                  </h5>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-400">
                          <th className="py-2 px-3">Forma de Pago</th>
                          <th className="py-2 px-3 text-right">Tickets</th>
                          <th className="py-2 px-3 text-right">Subtotal</th>
                          <th className="py-2 px-3 text-right">IVA</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {globalBreakdown.byPaymentForm.map((pf) => (
                          <tr key={pf.form}>
                            <td className="py-2 px-3 font-bold text-slate-900">{pf.label}</td>
                            <td className="py-2 px-3 text-right font-mono">{fmtInt(pf.ticketCount)}</td>
                            <td className="py-2 px-3 text-right font-mono">{fmtMoney(pf.subtotal)}</td>
                            <td className="py-2 px-3 text-right font-mono">{fmtMoney(pf.iva)}</td>
                            <td className="py-2 px-3 text-right font-mono font-black text-slate-900">{fmtMoney(pf.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Detalle por Ticket */}
                <div className="space-y-1.5">
                  <h5 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    2. Detalle por Ticket ({fmtInt(globalBreakdown.rows.length)} en vista previa)
                  </h5>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-64 overflow-y-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="sticky top-0 bg-slate-50">
                        <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-400">
                          <th className="py-2 px-3">Ticket</th>
                          <th className="py-2 px-3">Fecha</th>
                          <th className="py-2 px-3">Forma de Pago</th>
                          <th className="py-2 px-3 text-right">Subtotal</th>
                          <th className="py-2 px-3 text-right">IVA</th>
                          <th className="py-2 px-3 text-right">Total (IVA inc.)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {globalBreakdown.rows.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2 px-3 font-mono font-black text-slate-900">{r.folio}</td>
                            <td className="py-2 px-3 font-mono text-slate-600">{r.date}</td>
                            <td className="py-2 px-3 text-slate-700">{r.payment_form_label}</td>
                            <td className="py-2 px-3 text-right font-mono">{fmtMoney(r.subtotal)}</td>
                            <td className="py-2 px-3 text-right font-mono">{fmtMoney(r.iva)}</td>
                            <td className="py-2 px-3 text-right font-mono font-black text-slate-900">{fmtMoney(r.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-900 text-white font-mono font-black">
                          <td colSpan={3} className="py-2.5 px-3 font-sans uppercase text-[10px]">
                            Totales de tickets en vista ({fmtInt(globalBreakdown.totals.ticketCount)})
                          </td>
                          <td className="py-2.5 px-3 text-right">{fmtMoney(globalBreakdown.totals.subtotal)}</td>
                          <td className="py-2.5 px-3 text-right">{fmtMoney(globalBreakdown.totals.iva)}</td>
                          <td className="py-2.5 px-3 text-right text-[#a3e635]">{fmtMoney(globalBreakdown.totals.total)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  La emisión oficial de Factura Global se habilitará al recibir el contrato SQL del periodo.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowGlobalBreakdown(false)}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold border border-slate-200 cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    disabled={globalBreakdown.isPartialPagePreview || selectedLoadedTickets.length === 0}
                    title={
                      globalBreakdown.isPartialPagePreview
                        ? 'Selección multi-página lista para conectarse al contrato SQL de Factura Global en servidor.'
                        : undefined
                    }
                    onClick={() => {
                      setShowGlobalBreakdown(false);
                      handleGlobalConvert();
                    }}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-40"
                  >
                    Preparar borrador Global (Preview)
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'pro') {
    return (
      <div className="space-y-4">
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-extrabold">Consignación PRO · Alimentada por Ventas a Público reportadas (no por traspasos)</p>
            <p className="text-[11px] text-amber-900 leading-relaxed">
              Mantiene estrictamente independientes: inventario en consignación, saldo comercial de control, mercancía vendida por el PRO, cobranza recibida, pendiente de facturar y facturada. El momento fiscal definitivo queda sujeto a validación del despacho.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {proConsignment.map((pro) => (
            <div key={pro.id} className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Warehouse className="w-4 h-4 text-purple-700" />
                  <div>
                    <p className="font-black text-slate-900">{pro.distributor_name}</p>
                    <p className="text-[11px] text-slate-500">
                      {pro.warehouse} · Periodo {pro.period}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onConvertProSale && onConvertProSale(pro)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer"
                >
                  <FileCheck2 className="w-3.5 h-3.5" /> Preparar factura de liquidación PRO
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="block font-sans text-[9px] font-extrabold uppercase text-slate-400">Inv. Consignación</span>
                  <span className="font-black text-slate-900">{fmtInt(pro.consignment_inventory_units)} u.</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="block font-sans text-[9px] font-extrabold uppercase text-slate-400">Saldo Control Com.</span>
                  <span className="font-black text-slate-900">{fmtMoney(pro.commercial_control_balance)}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200">
                  <span className="block font-sans text-[9px] font-extrabold uppercase text-sky-700">Vendido por PRO</span>
                  <span className="font-black text-sky-950">{fmtInt(pro.sold_by_pro_units)} u.</span>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="block font-sans text-[9px] font-extrabold uppercase text-emerald-700">Cobranza Recibida</span>
                  <span className="font-black text-emerald-900">{fmtMoney(pro.collected_amount)}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300">
                  <span className="block font-sans text-[9px] font-extrabold uppercase text-amber-800">Pend. Facturar</span>
                  <span className="font-black text-amber-950">{fmtMoney(pro.pending_invoice_amount)}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="block font-sans text-[9px] font-extrabold uppercase text-slate-400">Ya Facturado</span>
                  <span className="font-black text-slate-700">{fmtInt(pro.invoiced_units)} u.</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'complementos') {
    return (
      <div className="bg-white/90 border border-slate-200 rounded-2xl shadow-xs overflow-hidden text-xs">
        <div className="p-4 border-b border-slate-100 flex items-center gap-2">
          <Receipt className="w-4 h-4 text-slate-700" />
          <div>
            <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
              Complementos de Pago (REP · Facturas PPD con Cobros Pendientes)
            </h3>
            <p className="text-[11px] text-slate-500">
              Facturas emitidas con método <code>PPD</code> y cobros confirmados pendientes de emitir CFDI Tipo <code>P</code>.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase text-slate-400">
                <th className="py-2.5 px-3">Factura PPD</th>
                <th className="py-2.5 px-3">Receptor</th>
                <th className="py-2.5 px-3 text-right">Total CFDI</th>
                <th className="py-2.5 px-3 text-right">Cobrado sin REP</th>
                <th className="py-2.5 px-3 text-right">Saldo Insoluto</th>
                <th className="py-2.5 px-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ppdPendingRep.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-3 font-mono">
                    <p className="font-black text-slate-900">
                      {row.series}-{row.folio} (Parc. #{row.partiality_number})
                    </p>
                    <p className="text-[10px] text-slate-500">{row.uuid}</p>
                  </td>
                  <td className="py-2.5 px-3">
                    <p className="font-bold text-slate-900">{row.customer_name}</p>
                    <p className="font-mono text-[10px] text-slate-500">{row.customer_rfc}</p>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">{fmtMoney(row.invoice_total, row.currency)}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-black text-amber-800">
                    {fmtMoney(row.paid_uncomplemented, row.currency)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                    {fmtMoney(row.remaining_balance, row.currency)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      disabled={true}
                      title="Emisión de REP Tipo P pendiente de conexión Facturapi TEST."
                      className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-500 text-[11px] font-bold border-none cursor-not-allowed"
                    >
                      Emitir REP (Pendiente)
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white/90 border border-slate-200 rounded-2xl p-6 shadow-xs text-xs space-y-3">
      <div className="flex items-start gap-2.5">
        <FileMinus2 className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="font-black text-sm text-slate-900">Notas de Crédito · CFDI Tipo E (Egreso)</h3>
          <p className="text-slate-600 leading-relaxed max-w-2xl">
            Utiliza esta sección para documentar devoluciones, descuentos o bonificaciones relacionadas a un CFDI de ingreso vigente (Relación SAT <code>01</code> Nota de crédito o <code>03</code> Devolución de mercancía).
          </p>
        </div>
      </div>
      <div className="pt-1">
        <button
          type="button"
          onClick={() => onStartCreditNote && onStartCreditNote()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer"
        >
          <FileMinus2 className="w-3.5 h-3.5" />
          <span>Preparar borrador de Nota de Crédito (Tipo E)</span>
        </button>
      </div>
    </div>
  );
}
