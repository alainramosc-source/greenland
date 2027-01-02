'use client';
import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Archive,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  Filter,
  Layers,
  Loader2,
  Lock,
  Search,
  UserCheck,
} from 'lucide-react';
import {
  CFDI_PAGE_SIZE,
  BILLING_OPERATIONAL_STATUS_META,
  BILLING_PAYMENT_STATUS_META,
  BILLING_INVOICE_STATUS_META,
  DISTRIBUTOR_INVOICE_REQUEST_STATUS_META,
  computeBillingLinePending,
  formatBillingPendingQty,
  summarizeRemisionesQueue,
  validateRemisionesConsolidation,
  detectOrderPaymentBillingAlerts,
} from '@/lib/accounting-cfdi.mjs';

const fmtMoney = (val, currency = 'MXN') => {
  if (val === null || val === undefined) return 'Sin cotejar';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return `${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
};

const fmtInt = (val) => {
  if (val === null || val === undefined) return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-MX', { maximumFractionDigits: 6 });
};

/**
 * Remisiones inbox inside Contabilidad → Facturación CFDI.
 * Aligned with docs/CONTABILIDAD_2027_REMISIONES_TEST.md:
 * - Separates unreconciled/historical rows from confirmed pending totals.
 * - Separates fulfilled_qty (surtido) from delivered_qty (entrega) and eligible_qty.
 * - Never truncates quantities silently or silently substitutes incompatible fiscal receptors.
 * - Never renders live links to synthetic demo order IDs.
 */
export default function FacturacionRemisionesView({
  portalLab = false,
  remisiones = [],
  clients = [],
  serverMode = false,
  serverSummary = null,
  serverLoading = false,
  serverNotice = null,
  serverPageNumber = 1,
  serverCanPrev = false,
  serverCanNext = false,
  onServerPrevPage,
  onServerNextPage,
  onServerFilterChange,
  onExpandRow,
  onLoadOrderReceipts = null,
  onSaveInvoiceRequest = null,
  canCapture = false,
  canApprove = false,
  onSetBoundary,
  onDownloadTestCfdiFile = null,
  onConvertToInvoice,
  onOpenHistoryFilter,
}) {
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [opFilter, setOpFilter] = useState('ALL');
  const [payFilter, setPayFilter] = useState('ALL');
  const [billFilter, setBillFilter] = useState('ALL');
  const [requestFilter, setRequestFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [expandedId, setExpandedId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [consolidationReceiverId, setConsolidationReceiverId] = useState('');
  const [partialOverrides, setPartialOverrides] = useState({}); // { "orderId::lineId": rawString }
  const [invoiceRequestsByOrder, setInvoiceRequestsByOrder] = useState({}); // { [orderId]: { status, reason, owner } }
  const [consolidationError, setConsolidationError] = useState(null);
  const [convertingBusy, setConvertingBusy] = useState(false);
  const [boundaryDay, setBoundaryDay] = useState('');
  const [boundaryBusy, setBoundaryBusy] = useState(false);
  const [boundaryFeedback, setBoundaryFeedback] = useState(null);

  const handleSaveBoundary = async () => {
    if (!onSetBoundary || !canApprove || !boundaryDay || boundaryBusy) return;
    setBoundaryBusy(true);
    setBoundaryFeedback(null);
    try {
      const res = await onSetBoundary(boundaryDay);
      if (res?.ok) {
        setBoundaryFeedback({ type: 'success', text: `Frontera histórica fijada en ${res.day} (inmutable).` });
      } else {
        setBoundaryFeedback({ type: 'error', text: res?.error || 'No se pudo fijar la fecha de corte.' });
      }
    } finally {
      setBoundaryBusy(false);
    }
  };

  const warehouses = useMemo(
    () => Array.from(new Set((remisiones || []).map((r) => r.warehouse).filter(Boolean))).sort(),
    [remisiones]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return (remisiones || []).filter((r) => {
      if (warehouseFilter !== 'ALL' && r.warehouse !== warehouseFilter) return false;
      if (opFilter !== 'ALL' && r.operational_status !== opFilter) return false;
      if (payFilter !== 'ALL' && r.payment_status !== payFilter) return false;
      if (billFilter === 'OPEN' && !['pending', 'partial'].includes(r.billing_status)) return false;
      if (billFilter !== 'ALL' && billFilter !== 'OPEN' && r.billing_status !== billFilter) return false;
      if (requestFilter !== 'ALL') {
        const reqStatus = invoiceRequestsByOrder[r.order_id]?.status || r.invoice_request_status || 'not_classified';
        if (reqStatus !== requestFilter) return false;
      }
      if (q) {
        const hay = `${r.order_folio} ${r.commercial_client} ${r.fiscal_receptor_label || ''} ${r.warehouse || ''}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [remisiones, search, warehouseFilter, opFilter, payFilter, billFilter, requestFilter, invoiceRequestsByOrder]);

  const summary = useMemo(() => summarizeRemisionesQueue(filtered), [filtered]);
  const requestCounts = useMemo(() => {
    const counts = {
      individual_requested: 0,
      no_individual_request: 0,
      clarification_pending: 0,
    };
    for (const r of remisiones || []) {
      const st = invoiceRequestsByOrder[r.order_id]?.status || r.invoice_request_status || 'not_classified';
      if (Object.hasOwn(counts, st)) counts[st] += 1;
    }
    return counts;
  }, [remisiones, invoiceRequestsByOrder]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / CFDI_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * CFDI_PAGE_SIZE, safePage * CFDI_PAGE_SIZE);

  const selectedRemisiones = useMemo(
    () => (remisiones || []).filter((r) => selectedIds.has(r.order_id)),
    [remisiones, selectedIds]
  );

  const toggleSelect = (orderId) => {
    setConsolidationError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const handleConsolidate = async (asPublicGeneral = false) => {
    if (convertingBusy) return;
    setConsolidationError(null);
    const publicClient = clients.find((c) => c.tax_id === 'XAXX010101000');
    const targetReceiverId = asPublicGeneral
      ? publicClient?.id || 'PUBLIC_GENERAL'
      : consolidationReceiverId || null;

    const check = validateRemisionesConsolidation(selectedRemisiones, { targetReceiverId });
    if (!check.valid) {
      setConsolidationError(check.error);
      return;
    }
    if (onConvertToInvoice) {
      const maybePromise = onConvertToInvoice({
        remisiones: selectedRemisiones,
        qtyOverrides: {},
        explicitOnly: false,
        resolvedReceiverId: check.resolvedReceiverId,
        asPublicGeneral,
        mode: selectedRemisiones.length > 1 ? 'consolidated' : 'full',
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        setConvertingBusy(true);
        try {
          const res = await maybePromise;
          if (res && !res.ok && res.error) setConsolidationError(res.error);
        } finally {
          setConvertingBusy(false);
        }
      } else if (maybePromise && !maybePromise.ok && maybePromise.error) {
        setConsolidationError(maybePromise.error);
      }
    }
  };

  const handleSingleInvoice = async (rem, mode = 'full', asPublicGeneral = false) => {
    if (convertingBusy) return;
    setConsolidationError(null);
    const publicClient = clients.find((c) => c.tax_id === 'XAXX010101000');
    const targetReceiverId = asPublicGeneral ? publicClient?.id || 'PUBLIC_GENERAL' : null;
    const check = validateRemisionesConsolidation([rem], { targetReceiverId });
    if (!check.valid) {
      setConsolidationError(check.error);
      return;
    }

    const overrides = {};
    if (mode === 'partial') {
      for (const item of rem.items || []) {
        const key = `${rem.order_id}::${item.line_id}`;
        const raw = partialOverrides[key];
        // Pass raw operator value strictly without silent Math.floor / Math.min clamping!
        overrides[key] = raw !== undefined ? raw : item.pending_qty;
      }
    }

    if (onConvertToInvoice) {
      const maybePromise = onConvertToInvoice({
        remisiones: [rem],
        qtyOverrides: mode === 'partial' ? overrides : {},
        explicitOnly: mode === 'partial',
        resolvedReceiverId: check.resolvedReceiverId,
        asPublicGeneral,
        mode,
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        setConvertingBusy(true);
        try {
          const res = await maybePromise;
          if (res && !res.ok && res.error) setConsolidationError(res.error);
        } finally {
          setConvertingBusy(false);
        }
      } else if (maybePromise && !maybePromise.ok && maybePromise.error) {
        setConsolidationError(maybePromise.error);
      }
    }
  };

  const effectiveSummary = serverMode && serverSummary
    ? {
        totalCount: Number(serverSummary.total_count ?? 0),
        pendingAmount: Number(serverSummary.pending_total ?? 0),
        pendingUnits: Number(serverSummary.pending_units ?? 0),
        unreconciledCount: Number(serverSummary.historical_count ?? 0),
        reviewCount: Number(serverSummary.review_count ?? 0),
        pendingCount: summary.pendingCount,
        partialCount: summary.partialCount,
        invoicedCount: summary.invoicedCount,
      }
    : { ...summary, reviewCount: 0 };

  return (
    <div className="space-y-4">
      {serverNotice && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold">
          {serverNotice}
        </div>
      )}

      {/* Dirección-only Immutable Boundary Setter (billing_set_boundary) */}
      {serverMode && canApprove && onSetBoundary && effectiveSummary.unreconciledCount > 0 && (
        <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200 text-xs text-purple-950 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="font-extrabold flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-purple-700" />
              <span>Frontera histórica de facturación (Solo Dirección · Inmutable una vez fijada)</span>
            </p>
            <p className="text-[11px] text-purple-900">
              Pedidos anteriores a esta fecha inclusiva (horario Monterrey) permanecen como <code>historical</code> sin saldo facturable. Concilia primero tus facturas externas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="Fecha inicial de facturación"
              value={boundaryDay}
              onChange={(e) => setBoundaryDay(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-purple-300 bg-white font-mono text-xs"
            />
            <button
              type="button"
              disabled={!boundaryDay || boundaryBusy}
              onClick={handleSaveBoundary}
              className="px-3 py-1.5 rounded-xl bg-purple-900 hover:bg-purple-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-45"
            >
              {boundaryBusy ? 'Guardando...' : 'Fijar corte'}
            </button>
          </div>
          {boundaryFeedback && (
            <p className={`w-full text-[11px] font-bold ${boundaryFeedback.type === 'success' ? 'text-emerald-800' : 'text-rose-800'}`}>
              {boundaryFeedback.text}
            </p>
          )}
        </div>
      )}

      {/* KPI Header Bar (confirmed totals separated from unreconciled/historical rows) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">Pendiente Confirmado</p>
          <p className="text-lg font-black font-mono text-amber-800 mt-1">{fmtMoney(effectiveSummary.pendingAmount)}</p>
          <p className="text-[10px] text-slate-500">
            {fmtInt(effectiveSummary.pendingUnits)} u. · excluye sin cotejar
          </p>
        </div>
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">
            {serverMode ? 'Total Pedidos (Filtro)' : 'Pendientes'}
          </p>
          <p className="text-lg font-black font-mono text-slate-900 mt-1">
            {fmtInt(serverMode ? effectiveSummary.totalCount : effectiveSummary.pendingCount)}
          </p>
          <p className="text-[10px] text-slate-500">Sincronizadas desde Pedidos</p>
        </div>
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">
            {serverMode ? 'En Revisión' : 'Parciales'}
          </p>
          <p className="text-lg font-black font-mono text-orange-700 mt-1">
            {fmtInt(serverMode ? effectiveSummary.reviewCount : effectiveSummary.partialCount)}
          </p>
          <p className="text-[10px] text-slate-500">
            {serverMode ? 'Diferencias precio/total' : 'Con saldo pendiente'}
          </p>
        </div>
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">Sin Cotejar (Histórico)</p>
          <p className="text-lg font-black font-mono text-purple-800 mt-1">{fmtInt(effectiveSummary.unreconciledCount)}</p>
          <p className="text-[10px] text-slate-500">Excluidas del importe</p>
        </div>
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">Facturadas</p>
          <p className="text-lg font-black font-mono text-emerald-700 mt-1">{fmtInt(effectiveSummary.invoicedCount)}</p>
          <p className="text-[10px] text-slate-500">De {fmtInt(effectiveSummary.totalCount)} en filtro</p>
        </div>
      </div>

      {/* Multi-Select Consolidation Action Bar with explicit final Fiscal Receptor confirmation */}
      {selectedRemisiones.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-slate-900 text-white text-xs space-y-2.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#a3e635]" />
              <span className="font-extrabold">
                {selectedRemisiones.length} remisión(es) seleccionada(s) para consolidación (N → 1)
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                setConsolidationReceiverId('');
                setConsolidationError(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-bold border-none cursor-pointer"
            >
              Limpiar selección
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Receptor fiscal final para consolidación"
              value={consolidationReceiverId}
              onChange={(e) => {
                setConsolidationReceiverId(e.target.value);
                setConsolidationError(null);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-white text-slate-900 font-bold text-xs border-none"
            >
              <option value="">Receptor final (requerido si difieren o faltan)...</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.tax_id} · {c.legal_name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleConsolidate(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#598203] text-white font-extrabold border-none cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Consolidar en 1 Factura CFDI</span>
            </button>
            <button
              type="button"
              onClick={() => handleConsolidate(true)}
              title="Emite con RFC genérico XAXX010101000 (no equivale automáticamente a Factura Global SAT)."
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold border-none cursor-pointer"
            >
              <span>Usar receptor Público en General (XAXX)</span>
            </button>
          </div>
        </div>
      )}

      {consolidationError && (
        <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{consolidationError}</span>
        </div>
      )}

      {/* Main Queue Card */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5" />
              <span>
                Remisiones Automáticas desde Pedidos ({serverMode ? effectiveSummary.totalCount : filtered.length} · máx. {CFDI_PAGE_SIZE}/página)
              </span>
            </p>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={serverMode ? !serverCanPrev || serverLoading : safePage <= 1}
                onClick={() => (serverMode && onServerPrevPage ? onServerPrevPage() : setPage((p) => Math.max(1, p - 1)))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Anterior
              </button>
              <span className="font-bold text-slate-600">
                {serverMode ? `Pág. ${serverPageNumber}` : `Pág. ${safePage} / ${totalPages}`}
              </span>
              <button
                type="button"
                disabled={serverMode ? !serverCanNext || serverLoading : safePage >= totalPages}
                onClick={() => (serverMode && onServerNextPage ? onServerNextPage() : setPage((p) => Math.min(totalPages, p + 1)))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold border-none cursor-pointer disabled:opacity-40"
              >
                Siguiente <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (serverMode && onServerFilterChange) {
                onServerFilterChange({
                  search,
                  operational_status: opFilter,
                  payment_status: payFilter,
                  billing_status: billFilter === 'OPEN' ? 'ALL' : billFilter,
                });
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2"
          >
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Buscar remisión"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Pedido, cliente comercial o RFC..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <select
              aria-label="Filtrar bodega remisiones"
              value={warehouseFilter}
              onChange={(e) => {
                setWarehouseFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="ALL">Bodega: Todas</option>
              {warehouses.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar estado operativo"
              value={opFilter}
              onChange={(e) => {
                const next = e.target.value;
                setOpFilter(next);
                setPage(1);
                if (serverMode && onServerFilterChange) {
                  onServerFilterChange({
                    search,
                    operational_status: next,
                    payment_status: payFilter,
                    billing_status: billFilter === 'OPEN' ? 'ALL' : billFilter,
                  });
                }
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="ALL">Operativo: Todos</option>
              {Object.values(BILLING_OPERATIONAL_STATUS_META).map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar estado cobranza"
              value={payFilter}
              onChange={(e) => {
                const next = e.target.value;
                setPayFilter(next);
                setPage(1);
                if (serverMode && onServerFilterChange) {
                  onServerFilterChange({
                    search,
                    operational_status: opFilter,
                    payment_status: next,
                    billing_status: billFilter === 'OPEN' ? 'ALL' : billFilter,
                  });
                }
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="ALL">Cobranza: Todas</option>
              {Object.values(BILLING_PAYMENT_STATUS_META).map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Filtrar estado facturación"
                value={billFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setBillFilter(next);
                  setPage(1);
                  if (serverMode && onServerFilterChange) {
                    onServerFilterChange({
                      search,
                      operational_status: opFilter,
                      payment_status: payFilter,
                      billing_status: next === 'OPEN' ? 'ALL' : next,
                    });
                  }
                }}
                className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
              >
                <option value="ALL">Facturación: Todas</option>
                <option value="OPEN">Pendientes y parciales</option>
                {Object.values(BILLING_INVOICE_STATUS_META).map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </select>
              {serverMode && onServerFilterChange && (
                <button
                  type="submit"
                  disabled={serverLoading}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold border-none cursor-pointer disabled:opacity-45"
                >
                  Buscar
                </button>
              )}
            </div>
            <select
              aria-label="Filtrar solicitud de factura"
              value={requestFilter}
              onChange={(e) => {
                setRequestFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold sm:col-span-2 lg:col-span-2"
            >
              <option value="ALL">Solicitud distribuidor: Todas</option>
              {Object.values(DISTRIBUTOR_INVOICE_REQUEST_STATUS_META).map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
            <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-end gap-1.5 text-[10px]">
              {!onSaveInvoiceRequest && (
                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                  Solicitudes distribuidor: vista local (pendiente de persistencia SQL)
                </span>
              )}
              {requestCounts.individual_requested > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 border border-sky-200 font-extrabold">
                  Solicitadas: {requestCounts.individual_requested}
                </span>
              )}
              {requestCounts.no_individual_request > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-300 font-extrabold">
                  Sin solicitud: {requestCounts.no_individual_request}
                </span>
              )}
              {requestCounts.clarification_pending > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 border border-amber-300 font-extrabold">
                  Aclaración: {requestCounts.clarification_pending}
                </span>
              )}
            </div>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-3 w-8" />
                <th className="py-2.5 px-3">Fecha / Pedido</th>
                <th className="py-2.5 px-3">Cliente Comercial / Receptor Fiscal</th>
                <th className="py-2.5 px-3 text-right">Piezas (Pend.)</th>
                <th className="py-2.5 px-3 text-right">Total / Pendiente</th>
                <th className="py-2.5 px-3">Operativo · Cobranza · Facturación</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((rem) => {
                const isExpanded = expandedId === rem.order_id;
                const opMeta = BILLING_OPERATIONAL_STATUS_META[rem.operational_status] || BILLING_OPERATIONAL_STATUS_META.preparing;
                const payMeta = BILLING_PAYMENT_STATUS_META[rem.payment_status] || BILLING_PAYMENT_STATUS_META.unpaid;
                const billMeta = BILLING_INVOICE_STATUS_META[rem.billing_status] || BILLING_INVOICE_STATUS_META.pending;
                const totalUnits = (rem.items || []).reduce((s, i) => s + Number(i.original_qty || 0), 0);
                const hasUnknown =
                  ['unreconciled', 'historical', 'review', 'preparing'].includes(rem.billing_status) ||
                  (rem.items || []).some((i) => computeBillingLinePending(i).unknown);
                const hasInconsistent = (rem.items || []).some((i) => computeBillingLinePending(i).inconsistent);
                const pendingUnits = hasUnknown
                  ? null
                  : rem.items && rem.items.length > 0
                    ? rem.items.reduce((s, i) => {
                        const p = computeBillingLinePending(i);
                        return s + (p.pendingQty ?? 0);
                      }, 0)
                    : rem.pending_units ?? null;
                const canInvoice =
                  !hasUnknown &&
                  !hasInconsistent &&
                  Number(pendingUnits || 0) > 0 &&
                  !['canceled', 'rejected'].includes(rem.operational_status) &&
                  !['canceled', 'historical', 'review', 'preparing', 'invoiced'].includes(rem.billing_status);

                return (
                  <React.Fragment key={rem.order_id}>
                    <tr className={isExpanded ? 'bg-slate-50' : 'hover:bg-slate-50/60'}>
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar remisión ${rem.order_folio}`}
                          disabled={!canInvoice}
                          checked={selectedIds.has(rem.order_id)}
                          onChange={() => toggleSelect(rem.order_id)}
                          className="cursor-pointer disabled:opacity-40"
                        />
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <p className="font-mono font-black text-slate-900">{rem.order_folio}</p>
                        <p className="text-[10px] text-slate-500">
                          {rem.date} · {rem.warehouse}
                        </p>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900">{rem.commercial_client}</p>
                        <p className="text-[10px] text-slate-500 flex items-center gap-1">
                          <UserCheck className="w-3 h-3 text-slate-400" />
                          <span>{rem.fiscal_receptor_label}</span>
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        <span className="font-bold text-slate-900">{fmtInt(totalUnits)}</span>
                        <span
                          className={`block text-[10px] font-bold ${
                            hasUnknown ? 'text-purple-800' : hasInconsistent ? 'text-rose-700' : 'text-amber-800'
                          }`}
                        >
                          Pend: {formatBillingPendingQty(pendingUnits)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        <span className="font-black text-slate-900">{fmtMoney(rem.total_amount, rem.currency)}</span>
                        {rem.pending_total === null ? (
                          <span className="block text-[10px] text-purple-800 font-bold">Sin cotejar</span>
                        ) : rem.pending_total > 0 && rem.pending_total < rem.total_amount ? (
                          <span className="block text-[10px] text-orange-700 font-bold">
                            Pend: {fmtMoney(rem.pending_total, rem.currency)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${opMeta.badge}`}>
                            {opMeta.label}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${payMeta.badge}`}>
                            {payMeta.label}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${billMeta.badge}`}>
                            {billMeta.label}
                          </span>
                          {(() => {
                            const reqCode =
                              invoiceRequestsByOrder[rem.order_id]?.status ||
                              rem.invoice_request_status ||
                              'not_classified';
                            if (reqCode === 'not_classified') return null;
                            const rMeta = DISTRIBUTOR_INVOICE_REQUEST_STATUS_META[reqCode];
                            return rMeta ? (
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${rMeta.badge}`}>
                                {rMeta.label}
                              </span>
                            ) : null;
                          })()}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpen = isExpanded ? null : rem.order_id;
                            setExpandedId(nextOpen);
                            if (nextOpen && onExpandRow && !rem.synthetic) {
                              onExpandRow(rem.source_type || 'order', rem.source_id || rem.order_id);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold border-none cursor-pointer"
                        >
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          <span>Ficha</span>
                        </button>
                        {canInvoice && (
                          <button
                            type="button"
                            onClick={() => handleSingleInvoice(rem, 'full', false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-extrabold border-none cursor-pointer"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" /> Facturar
                          </button>
                        )}
                      </td>
                    </tr>

                    {/* Expandable Detail Ficha */}
                    {isExpanded && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={7} className="p-4 border-t border-slate-200 space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                              <p className="text-[10px] font-extrabold uppercase text-slate-400">
                                Cliente Comercial vs. Receptor Fiscal
                              </p>
                              <p className="font-bold text-slate-900">Comercial: {rem.commercial_client}</p>
                              <p className="text-[11px] text-slate-600">{rem.fiscal_receptor_label}</p>
                              <p className="text-[10px] text-slate-500">
                                Ningún receptor se asigna en silencio: confirma siempre el RFC final (o Público en General) al preparar el CFDI.
                              </p>
                            </div>
                            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                              <p className="text-[10px] font-extrabold uppercase text-slate-400">
                                Cobranza Registrada (Referencia)
                              </p>
                              <p className="font-mono font-black text-slate-900">
                                Pagado: {fmtMoney(rem.paid_amount, rem.currency)}
                              </p>
                              <p className="font-mono text-[11px] text-slate-600">
                                Saldo pedido: {fmtMoney(Math.max(0, rem.total_amount - rem.paid_amount), rem.currency)}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                El cobro no dispara facturación automática ni fija método/forma como en POS.
                              </p>
                            </div>
                            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5">
                              {((portalLab || onLoadOrderReceipts) && !rem.synthetic) ? (
                                <OrderReceipts
                                  key={rem.order_id}
                                  orderId={rem.order_id}
                                  currency={rem.currency}
                                  canCapture={canCapture}
                                  onLoadOrderReceipts={onLoadOrderReceipts}
                                  onDownloadTestCfdiFile={onDownloadTestCfdiFile}
                                  onOpenHistoryFilter={onOpenHistoryFilter}
                                />
                              ) : (
                                <>
                                  <p className="text-[10px] font-extrabold uppercase text-slate-400">
                                    CFDI Relacionados ({rem.related_cfdis?.length || 0})
                                  </p>
                                  {!rem.related_cfdis?.length ? (
                                    <p className="text-[11px] text-slate-500">
                                      {hasUnknown
                                        ? 'Pedido histórico sin cotejar contra CFDI externos.'
                                        : 'Sin facturas emitidas todavía.'}
                                    </p>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {rem.related_cfdis.map((c, idx) => {
                                        const applied = c.applied ?? c.total;
                                        const isConsolidated = Number(c.total) !== Number(applied);
                                        return (
                                          <div key={idx} className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-0.5">
                                            <div className="flex items-center justify-between gap-1 flex-wrap">
                                              <span className="font-mono text-[11px] text-emerald-900 font-black">
                                                {c.series}-{c.folio} · {fmtMoney(applied, rem.currency)} de este pedido
                                              </span>
                                              {isConsolidated && (
                                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[9px] font-extrabold">
                                                  Consolidado
                                                </span>
                                              )}
                                            </div>
                                            {isConsolidated && (
                                              <p className="text-[10px] text-slate-600 font-mono">
                                                Total del CFDI: {fmtMoney(c.total, rem.currency)}
                                              </p>
                                            )}
                                            {c.uuid && <p className="font-mono text-[10px] text-slate-500 break-all">{c.uuid}</p>}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          {/* Solicitud de Factura y Aclaraciones (Pedidos · independiente de Cobranza y Saldo Facturable) */}
                          {(() => {
                            const reqState = invoiceRequestsByOrder[rem.order_id] || {
                              revision: rem.invoice_request_revision||0,
                              status: rem.invoice_request_status || 'not_classified',
                              reason: rem.clarification_reason || '',
                              owner: rem.clarification_owner || '',
                            };
                            const alerts = detectOrderPaymentBillingAlerts(rem, reqState);
                            const updateReq = (patch) => {
                              const next = { ...reqState, ...patch, dirty:true, error:null };
                              setInvoiceRequestsByOrder((prev) => ({ ...prev, [rem.order_id]: next }));

                            };
                            return (
                              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-[10px] font-extrabold uppercase text-slate-500">
                                        Solicitud de Factura y Aclaraciones (Pedidos · independiente de cobranza)
                                      </p>
                                      {onSaveInvoiceRequest ? (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-extrabold">
                                          {reqState.dirty?'Cambios sin guardar':reqState.revision?'Guardado en TEST':'Sin registrar'}
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[9px] font-extrabold">
                                          Borrador local (pendiente de persistencia SQL)
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-slate-500">
                                      Distribuidor, pagador y receptor fiscal pueden diferir. Los pedidos sin solicitud individual <strong>nunca se incorporan automáticamente a Factura Global</strong> ni adoptan el RFC del depositante.
                                    </p>
                                  </div>
                                  <select
                                    aria-label={`Estado de solicitud ${rem.order_folio}`}
                                    value={reqState.status}
                                    disabled={!!reqState.busy} onChange={(e) => updateReq({ status: e.target.value })}
                                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-900"
                                  >
                                    {Object.values(DISTRIBUTOR_INVOICE_REQUEST_STATUS_META).map((m) => (
                                      <option key={m.code} value={m.code}>
                                        {m.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                {reqState.status === 'clarification_pending' && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <input
                                      type="text"
                                      aria-label={`Motivo aclaración ${rem.order_folio}`}
                                      value={reqState.reason}
                                      disabled={!!reqState.busy} onChange={(e) => updateReq({ reason: e.target.value })}
                                      placeholder="Motivo (ej. depósito de tercero, confirmar RFC receptor)..."
                                      className="px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50/40 text-xs"
                                    />
                                    <input
                                      type="text"
                                      aria-label={`Responsable aclaración ${rem.order_folio}`}
                                      value={reqState.owner}
                                      disabled={!!reqState.busy} onChange={(e) => updateReq({ owner: e.target.value })}
                                      placeholder="Responsable de seguimiento..."
                                      className="px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50/40 text-xs"
                                    />
                                  </div>
                                )}
                                {onSaveInvoiceRequest && reqState.dirty && <div>
                                  <button type="button" className="bg-slate-900 text-white p-2 rounded-xl" disabled={reqState.busy} onClick={async()=>{
                                    const id=rem.order_id;
                                    setInvoiceRequestsByOrder(prev=>({...prev,[id]:{...reqState,busy:true}}));
                                    const res=await onSaveInvoiceRequest(rem,reqState);
                                    setInvoiceRequestsByOrder(prev=>({...prev,[id]:res.ok?res.data:{...reqState,busy:false,error:res.error}}));
                                  }}>{reqState.busy?'Guardando…':'Guardar solicitud TEST'}</button>
                                  {reqState.error&&<p role="alert">{reqState.error}</p>}
                                </div>}
                                {alerts.length > 0 && (
                                  <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px] space-y-0.5">
                                    {alerts.map((al, i) => (
                                      <p key={i} className="font-semibold">
                                        {al}
                                      </p>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* Partidas: Original / Surtida / Entregada / Elegible / Fact. previa / Reservada / Pendiente / Facturar ahora */}
                          <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
                            <table className="w-full text-xs text-left border-collapse">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-400">
                                  <th className="py-2 px-3">SKU / Producto</th>
                                  <th className="py-2 px-2 text-right">Original</th>
                                  <th className="py-2 px-2 text-right">Surtida</th>
                                  <th className="py-2 px-2 text-right">Entregada</th>
                                  <th className="py-2 px-2 text-right">Elegible</th>
                                  <th className="py-2 px-2 text-right">Fact. / Res.</th>
                                  <th className="py-2 px-2 text-right">Pendiente</th>
                                  <th className="py-2 px-3 text-right">Facturar ahora</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {(rem.items || []).map((item) => {
                                  const key = `${rem.order_id}::${item.line_id}`;
                                  const pCheck = computeBillingLinePending(item);
                                  const currentVal =
                                    partialOverrides[key] !== undefined
                                      ? partialOverrides[key]
                                      : pCheck.pendingQty ?? '';
                                  return (
                                    <tr key={item.line_id}>
                                      <td className="py-2 px-3">
                                        <span className="font-mono font-black text-slate-900 mr-1.5">{item.sku}</span>
                                        <span className="text-slate-700">{item.description}</span>
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono">{fmtInt(item.original_qty)}</td>
                                      <td className="py-2 px-2 text-right font-mono text-sky-800">
                                        {fmtInt(item.fulfilled_qty)}
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono text-slate-600">
                                        {fmtInt(item.delivered_qty)}
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono text-slate-800">
                                        {item.eligible_qty === null ? 'Sin cotejar' : fmtInt(item.eligible_qty)}
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono text-slate-600">
                                        <span className="text-emerald-700">{fmtInt(item.invoiced_qty)}</span> /{' '}
                                        <span className="text-amber-700">{fmtInt(item.reserved_qty)}</span>
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono font-black text-slate-900">
                                        {formatBillingPendingQty(pCheck.pendingQty)}
                                      </td>
                                      <td className="py-2 px-3 text-right">
                                        <input
                                          type="number"
                                          min="0"
                                          step="any"
                                          disabled={!canInvoice || pCheck.unknown || pCheck.inconsistent || pCheck.pendingQty <= 0}
                                          aria-label={`Facturar ahora ${rem.order_folio} ${item.sku}`}
                                          value={currentVal}
                                          onChange={(e) =>
                                            setPartialOverrides((prev) => ({ ...prev, [key]: e.target.value }))
                                          }
                                          className="w-20 text-right px-2 py-1 rounded-lg border border-slate-300 font-mono font-black text-xs disabled:bg-slate-100"
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {/* Ficha Actions */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {canInvoice && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleSingleInvoice(rem, 'full', false)}
                                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer"
                                  >
                                    Facturar completa
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSingleInvoice(rem, 'partial', false)}
                                    className="px-3 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#598203] text-white font-extrabold text-xs border-none cursor-pointer"
                                  >
                                    Facturar parcialmente
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSingleInvoice(rem, 'full', true)}
                                    title="Emite con RFC genérico XAXX010101000 (distinto a una Factura Global SAT)."
                                    className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-extrabold text-xs border border-amber-300 cursor-pointer"
                                  >
                                    Receptor Público en General (XAXX)
                                  </button>
                                </>
                              )}
                              {rem.related_cfdis?.length > 0 && onOpenHistoryFilter && (
                                <button
                                  type="button"
                                  onClick={() => onOpenHistoryFilter(String(rem.related_cfdis[0].folio))}
                                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs border border-slate-200 cursor-pointer"
                                >
                                  Ver facturas relacionadas
                                </button>
                              )}
                            </div>

                            {rem.synthetic ? (
                              <button
                                type="button"
                                disabled={true}
                                title="Enlace a la hoja de carga real disponible al conectar la RPC billing_orders."
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-400 font-bold text-xs border border-slate-200 cursor-not-allowed"
                              >
                                <Lock className="w-3.5 h-3.5" /> Hoja de carga (solo pedidos reales)
                              </button>
                            ) : (
                              <Link
                                href={`/dashboard/pedidos/${rem.order_id}`}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs border border-slate-200 no-underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5" /> Ver hoja de carga / pedido
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function OrderReceipts({
  orderId,
  currency,
  canCapture = false,
  onLoadOrderReceipts = null,
  onDownloadTestCfdiFile = null,
  onOpenHistoryFilter = null,
}) {
  const [pages, setPages] = useState([null]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const [zipBusyId, setZipBusyId] = useState('');
  const [zipError, setZipError] = useState('');

  React.useEffect(() => {
    let active = true;
    setError(false);
    setResult(null);
    async function fetchPage() {
      const after = pages[pages.length - 1];
      if (onLoadOrderReceipts) {
        const data = await onLoadOrderReceipts(orderId, after);
        if (!Array.isArray(data?.items)) throw new Error();
        if (active) setResult(data);
        return;
      }
      const { createClient } = await import('@/utils/supabase/client');
      const { data, error: rpcErr } = await createClient().rpc('lab_order_receipts', {
        p_order: orderId,
        p_after: after,
      });
      if (rpcErr || !Array.isArray(data?.items)) throw new Error();
      if (active) setResult(data);
    }
    fetchPage().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [orderId, pages, onLoadOrderReceipts]);

  const handleDownloadZip = async (receipt) => {
    if (!onDownloadTestCfdiFile || !canCapture || !receipt?.request_id || zipBusyId) return;
    setZipError('');
    setZipBusyId(receipt.request_id);
    try {
      const res = await onDownloadTestCfdiFile(receipt.request_id, 'zip', receipt.uuid || `${receipt.series}-${receipt.folio}`);
      if (!res?.ok) {
        setZipError(res?.error || 'No se pudo descargar el ZIP (XML + PDF).');
      }
    } finally {
      setZipBusyId('');
    }
  };

  if (error) {
    return (
      <div className="space-y-1">
        <p className="text-[10px] font-extrabold uppercase text-slate-400">CFDI Relacionados</p>
        <button
          type="button"
          onClick={() => setPages([...pages])}
          className="text-[11px] font-bold text-rose-700 underline bg-transparent border-none cursor-pointer p-0"
        >
          No se pudieron consultar los CFDI. Reintentar
        </button>
      </div>
    );
  }
  if (!result) {
    return <p className="text-[11px] text-slate-500">Consultando CFDI relacionados…</p>;
  }

  return (
    <div className="text-xs space-y-2">
      <div className="flex items-center justify-between gap-1">
        <p className="text-[10px] font-extrabold uppercase text-slate-500">
          CFDI Relacionados ({result.total_count})
        </p>
        {result.total_count > 1 && (
          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 text-[9px] font-extrabold">
            Facturación parcial ({result.total_count} CFDI)
          </span>
        )}
      </div>
      {zipError && (
        <p role="alert" className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
          {zipError}
        </p>
      )}
      {!result.total_count && (
        <p className="text-[11px] text-slate-500">Sin CFDI TEST visibles para tu usuario.</p>
      )}
      <div className="space-y-1.5">
        {result.items.map((c) => {
          const isConsolidated = Number(c.total) !== Number(c.applied);
          const isDownloading = zipBusyId === c.request_id;
          return (
            <div key={c.uuid} className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-1">
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span className="font-mono text-[11px] font-black text-emerald-950">
                  {c.series}-{c.folio} · {fmtMoney(c.applied, currency)} aplicado a este pedido
                </span>
                {isConsolidated && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[9px] font-extrabold">
                    Consolidado
                  </span>
                )}
              </div>
              {isConsolidated && (
                <p className="text-[10px] font-mono text-indigo-900 font-semibold">
                  Total del CFDI consolidado: {fmtMoney(c.total, currency)}
                </p>
              )}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="font-mono text-[10px] text-slate-600 break-all">{c.uuid}</p>
                <div className="inline-flex items-center gap-2">
                  {canCapture && onDownloadTestCfdiFile && c.request_id && (
                    <button
                      type="button"
                      disabled={Boolean(zipBusyId)}
                      onClick={() => handleDownloadZip(c)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-900 hover:bg-indigo-800 text-white text-[10px] font-extrabold border-none cursor-pointer disabled:opacity-45"
                    >
                      <Archive className="w-3 h-3" />
                      <span>{isDownloading ? 'Descargando ZIP...' : 'ZIP (XML+PDF)'}</span>
                    </button>
                  )}
                  {onOpenHistoryFilter && (
                    <button
                      type="button"
                      onClick={() => onOpenHistoryFilter(`${c.series}-${c.folio}`)}
                      className="text-[10px] font-extrabold text-slate-700 hover:text-slate-950 underline bg-transparent border-none cursor-pointer p-0"
                    >
                      Ver en historial
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {(pages.length > 1 || result.next_cursor) && (
        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            disabled={pages.length <= 1}
            onClick={() => setPages(pages.slice(0, -1))}
            className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold border-none cursor-pointer disabled:opacity-40"
          >
            Anterior
          </button>
          <span className="text-[10px] text-slate-500 font-bold">Pág. {pages.length}</span>
          <button
            type="button"
            disabled={!result.next_cursor}
            onClick={() => setPages([...pages, result.next_cursor])}
            className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold border-none cursor-pointer disabled:opacity-40"
          >
            Siguiente
          </button>
        </div>
      )}
    </div>
  );
}
