'use client';
import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  Filter,
  Layers,
  Search,
  UserCheck,
} from 'lucide-react';
import {
  CFDI_PAGE_SIZE,
  BILLING_OPERATIONAL_STATUS_META,
  BILLING_PAYMENT_STATUS_META,
  BILLING_INVOICE_STATUS_META,
  summarizeRemisionesQueue,
  validateRemisionesConsolidation,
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
 * Remisiones inbox inside Contabilidad → Facturación CFDI.
 * Automatically fed from portal Orders (1 row per order) without duplicating capture or loading sheets.
 * Supports 1->1 full, 1->N partial, N->1 consolidated, and independent Commercial Client vs Fiscal Receptor.
 */
export default function FacturacionRemisionesView({
  remisiones = [],
  onConvertToInvoice,
  onOpenHistoryFilter,
}) {
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [opFilter, setOpFilter] = useState('ALL');
  const [payFilter, setPayFilter] = useState('ALL');
  const [billFilter, setBillFilter] = useState('ALL'); // 'ALL' | 'OPEN' | 'pending' | 'partial' | 'invoiced'
  const [page, setPage] = useState(1);

  const [expandedId, setExpandedId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [partialOverrides, setPartialOverrides] = useState({}); // { "orderId::lineId": qty }
  const [consolidationError, setConsolidationError] = useState(null);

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
      if (q) {
        const hay = `${r.order_folio} ${r.commercial_client} ${r.fiscal_receptor_label || ''} ${r.warehouse || ''}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [remisiones, search, warehouseFilter, opFilter, payFilter, billFilter]);

  const summary = useMemo(() => summarizeRemisionesQueue(filtered), [filtered]);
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

  const handleConsolidate = (asPublicGeneral = false) => {
    setConsolidationError(null);
    const check = validateRemisionesConsolidation(selectedRemisiones);
    if (!check.valid) {
      setConsolidationError(check.error);
      return;
    }
    if (onConvertToInvoice) {
      onConvertToInvoice({
        remisiones: selectedRemisiones,
        qtyOverrides: {},
        asPublicGeneral,
        mode: selectedRemisiones.length > 1 ? 'consolidated' : 'full',
      });
    }
  };

  const handleSingleInvoice = (rem, mode = 'full', asPublicGeneral = false) => {
    setConsolidationError(null);
    const check = validateRemisionesConsolidation([rem]);
    if (!check.valid) {
      setConsolidationError(check.error);
      return;
    }
    const overrides = {};
    if (mode === 'partial') {
      let anyQty = 0;
      for (const item of rem.items || []) {
        const key = `${rem.order_id}::${item.line_id}`;
        const raw = partialOverrides[key];
        const qty =
          raw !== undefined && raw !== ''
            ? Math.min(Number(item.pending_qty || 0), Math.max(0, Math.floor(Number(raw))))
            : Number(item.pending_qty || 0);
        overrides[key] = qty;
        anyQty += qty;
      }
      if (anyQty <= 0) {
        setConsolidationError('Captura al menos 1 unidad en "Facturar ahora" para emitir una factura parcial.');
        return;
      }
    }
    if (onConvertToInvoice) {
      onConvertToInvoice({
        remisiones: [rem],
        qtyOverrides: mode === 'partial' ? overrides : {},
        asPublicGeneral,
        mode,
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Header Bar (full filtered dataset) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">Pendiente de Facturar</p>
          <p className="text-lg font-black font-mono text-amber-800 mt-1">{fmtMoney(summary.pendingAmount)}</p>
          <p className="text-[10px] text-slate-500">{fmtInt(summary.pendingUnits)} unidades pendientes</p>
        </div>
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">Remisiones Pendientes</p>
          <p className="text-lg font-black font-mono text-slate-900 mt-1">{fmtInt(summary.pendingCount)}</p>
          <p className="text-[10px] text-slate-500">Sincronizadas desde Pedidos</p>
        </div>
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">Facturadas Parcialmente</p>
          <p className="text-lg font-black font-mono text-orange-700 mt-1">{fmtInt(summary.partialCount)}</p>
          <p className="text-[10px] text-slate-500">Con saldo documental pendiente</p>
        </div>
        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase text-slate-400">Facturadas Completas</p>
          <p className="text-lg font-black font-mono text-emerald-700 mt-1">{fmtInt(summary.invoicedCount)}</p>
          <p className="text-[10px] text-slate-500">De {fmtInt(summary.totalCount)} en filtro</p>
        </div>
      </div>

      {/* Multi-Select Consolidation Action Bar */}
      {selectedRemisiones.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-slate-900 text-white text-xs flex flex-wrap items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#a3e635]" />
            <span className="font-extrabold">
              {selectedRemisiones.length} remisión(es) seleccionada(s) para facturación consolidada (N → 1)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold border-none cursor-pointer"
            >
              <span>Facturar a Público en General</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2.5 py-1.5 rounded-xl bg-transparent hover:bg-white/10 text-slate-300 font-bold border-none cursor-pointer"
            >
              Limpiar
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
              <span>Remisiones Automáticas desde Pedidos ({filtered.length} · máx. {CFDI_PAGE_SIZE}/página)</span>
            </p>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Anterior
              </button>
              <span className="font-bold text-slate-600">
                Pág. {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold border-none cursor-pointer disabled:opacity-40"
              >
                Siguiente <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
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
                setOpFilter(e.target.value);
                setPage(1);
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
                setPayFilter(e.target.value);
                setPage(1);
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
            <select
              aria-label="Filtrar estado facturación"
              value={billFilter}
              onChange={(e) => {
                setBillFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="ALL">Facturación: Todas</option>
              <option value="OPEN">Pendientes y parciales</option>
              {Object.values(BILLING_INVOICE_STATUS_META).map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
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
                const pendingUnits = (rem.items || []).reduce((s, i) => s + Number(i.pending_qty || 0), 0);
                const canInvoice = pendingUnits > 0 && rem.operational_status !== 'canceled';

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
                          <span>Receptor: {rem.fiscal_receptor_label}</span>
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        <span className="font-bold text-slate-900">{fmtInt(totalUnits)}</span>
                        <span className="block text-[10px] text-amber-800 font-bold">
                          Pend: {fmtInt(pendingUnits)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        <span className="font-black text-slate-900">{fmtMoney(rem.total_amount, rem.currency)}</span>
                        {rem.pending_total > 0 && rem.pending_total < rem.total_amount && (
                          <span className="block text-[10px] text-orange-700 font-bold">
                            Pend: {fmtMoney(rem.pending_total, rem.currency)}
                          </span>
                        )}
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
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : rem.order_id)}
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
                              <p className="text-[11px] text-slate-600">Fiscal: {rem.fiscal_receptor_label}</p>
                              <p className="text-[10px] text-slate-500">
                                Al convertir a CFDI puedes cambiar el receptor a cualquier RFC o Público en General sin alterar el pedido.
                              </p>
                            </div>
                            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                              <p className="text-[10px] font-extrabold uppercase text-slate-400">Cobranza Registrada</p>
                              <p className="font-mono font-black text-slate-900">
                                Pagado: {fmtMoney(rem.paid_amount, rem.currency)}
                              </p>
                              <p className="font-mono text-[11px] text-slate-600">
                                Saldo pedido: {fmtMoney(Math.max(0, rem.total_amount - rem.paid_amount), rem.currency)}
                              </p>
                            </div>
                            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                              <p className="text-[10px] font-extrabold uppercase text-slate-400">
                                CFDI Relacionados ({rem.related_cfdis?.length || 0})
                              </p>
                              {!rem.related_cfdis?.length ? (
                                <p className="text-[11px] text-slate-500">Sin facturas emitidas todavía.</p>
                              ) : (
                                <div className="space-y-1">
                                  {rem.related_cfdis.map((c, idx) => (
                                    <p key={idx} className="font-mono text-[11px] text-emerald-800 font-bold">
                                      {c.series}-{c.folio} · {fmtMoney(c.total, rem.currency)}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Partidas con control Original / Entregada / Facturada / Reservada / Pendiente / Facturar ahora */}
                          <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
                            <table className="w-full text-xs text-left border-collapse">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-400">
                                  <th className="py-2 px-3">SKU / Producto</th>
                                  <th className="py-2 px-2 text-right">Original</th>
                                  <th className="py-2 px-2 text-right">Entregada</th>
                                  <th className="py-2 px-2 text-right">Fact. previa</th>
                                  <th className="py-2 px-2 text-right">Reservada</th>
                                  <th className="py-2 px-2 text-right">Pendiente</th>
                                  <th className="py-2 px-3 text-right">Facturar ahora</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {(rem.items || []).map((item) => {
                                  const key = `${rem.order_id}::${item.line_id}`;
                                  const currentVal =
                                    partialOverrides[key] !== undefined ? partialOverrides[key] : item.pending_qty;
                                  return (
                                    <tr key={item.line_id}>
                                      <td className="py-2 px-3">
                                        <span className="font-mono font-black text-slate-900 mr-1.5">{item.sku}</span>
                                        <span className="text-slate-700">{item.description}</span>
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono">{fmtInt(item.original_qty)}</td>
                                      <td className="py-2 px-2 text-right font-mono text-slate-600">
                                        {fmtInt(item.delivered_qty)}
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono text-emerald-700">
                                        {fmtInt(item.invoiced_qty)}
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono text-amber-700">
                                        {fmtInt(item.reserved_qty)}
                                      </td>
                                      <td className="py-2 px-2 text-right font-mono font-black text-slate-900">
                                        {fmtInt(item.pending_qty)}
                                      </td>
                                      <td className="py-2 px-3 text-right">
                                        <input
                                          type="number"
                                          min="0"
                                          max={item.pending_qty}
                                          step="1"
                                          disabled={!canInvoice || item.pending_qty <= 0}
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
                                    className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-extrabold text-xs border border-amber-300 cursor-pointer"
                                  >
                                    Facturar a Público en General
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

                            <Link
                              href={`/dashboard/pedidos/${rem.order_id}`}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs border border-slate-200 no-underline"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> Ver hoja de carga / pedido
                            </Link>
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
