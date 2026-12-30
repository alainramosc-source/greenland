'use client';
import React, { useState, useMemo } from 'react';
import {
  Search,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Info,
} from 'lucide-react';
import { translateHoldReason } from '@/lib/accounting-phase1.mjs';

const fmtMoney = (v) =>
  v === null || v === undefined
    ? '—'
    : `$${Number(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CostosTab({
  costs = [],
  holds = [],
  exceptions = [],
  warehousesById = {},
  distributorsById = {},
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | ready | pending
  const [expandedSku, setExpandedSku] = useState(null);
  const [showExceptions, setShowExceptions] = useState(false);

  const readyCount = useMemo(() => costs.filter((c) => !c.pending).length, [costs]);
  const pendingCount = useMemo(() => costs.filter((c) => Boolean(c.pending)).length, [costs]);

  const filteredCosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return costs.filter((c) => {
      if (statusFilter === 'ready' && c.pending) return false;
      if (statusFilter === 'pending' && !c.pending) return false;
      if (!q) return true;
      return (
        String(c.sku || '').toLowerCase().includes(q) ||
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.pending || '').toLowerCase().includes(q)
      );
    });
  }, [costs, search, statusFilter]);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white/70 backdrop-blur-md border border-slate-200/80 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">SKUs Monitoreados</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{costs.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{readyCount} listos · {pendingCount} pendientes</p>
        </div>

        <div className="bg-white/70 backdrop-blur-md border border-emerald-200/80 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">Costeo Central Activo</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">{readyCount}</p>
          <p className="text-[11px] text-emerald-600/80 mt-0.5">Sin bloqueo ni apertura pendiente</p>
        </div>

        <div className={`backdrop-blur-md border rounded-2xl p-4 shadow-sm ${
          holds.length > 0 ? 'bg-amber-50/80 border-amber-300' : 'bg-white/70 border-slate-200/80'
        }`}>
          <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">Bloqueos Activos (Holds)</p>
          <p className="text-2xl font-black text-amber-800 mt-1">{holds.length}</p>
          <p className="text-[11px] text-amber-700/80 mt-0.5">Requieren conciliación o apertura</p>
        </div>

        <div className="bg-white/70 backdrop-blur-md border border-slate-200/80 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Bitácora Incidencias</p>
          <p className="text-2xl font-black text-slate-800 mt-1">{exceptions.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Historial de alertas (no son saldos)</p>
        </div>
      </div>

      {/* Info Banner about Commercial vs Book Cost */}
      <div className="flex items-start gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
        <Info className="w-4 h-4 text-[#6a9a04] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-slate-800">Inteligencia de Costos Separados:</strong> el <strong>Costo Contable</strong> corresponde a <code className="px-1 py-0.5 rounded bg-white border border-slate-200 text-[11px]">products.avg_cost</code> (promedio global); el <strong>Costo Central</strong> refleja únicamente el inventario ajeno a distribuidores PRO; y las <strong>Capas PRO</strong> muestran el costo real puesto en destino y precio pactado por recepción. Cuando falta apertura o existe un bloqueo, el producto aparece como pendiente sin calcular márgenes ficticios.
        </p>
      </div>

      {/* Active Holds Alert */}
      {holds.length > 0 && (
        <div className="bg-amber-50/90 border border-amber-300 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-900 font-extrabold text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>Productos con bloqueo comercial activo ({holds.length})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {holds.map((h) => (
              <div
                key={h.product_id}
                className="bg-white/90 border border-amber-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-black text-slate-900">{h.sku || h.product_id.slice(0, 8)}</span>
                  <span className="text-slate-400 ml-2">seq #{h.first_seq}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[11px]">
                  {translateHoldReason(h.reason)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search + Filter */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar por SKU, nombre o motivo..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-xs font-medium rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#6a9a04]/25 focus:border-[#6a9a04] bg-white"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold">
            {[
              { id: 'all', label: `Todos (${costs.length})` },
              { id: 'ready', label: `Activos (${readyCount})` },
              { id: 'pending', label: `Pendientes (${pendingCount})` },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer border-none ${
                  statusFilter === f.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'bg-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">SKU / Producto</th>
                <th className="py-3 px-4 text-right">Costo Contable</th>
                <th className="py-3 px-4 text-right">Costo Central</th>
                <th className="py-3 px-4 text-right">Exist. Central</th>
                <th className="py-3 px-4 text-right">Reposición</th>
                <th className="py-3 px-4 text-center">Capas PRO</th>
                <th className="py-3 px-4">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredCosts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400 font-medium">
                    No se encontraron productos con ese filtro.
                  </td>
                </tr>
              ) : (
                filteredCosts.map((c) => {
                  const layers = Array.isArray(c.pro_layers) ? c.pro_layers : [];
                  const isExpanded = expandedSku === c.product_id;
                  return (
                    <React.Fragment key={c.product_id}>
                      <tr className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-black text-slate-900">{c.sku}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[260px]">{c.name}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-700">
                          {fmtMoney(c.book_cost)}
                        </td>
                        <td className="py-3 px-4 text-right font-black text-slate-900">
                          {c.pending ? (
                            <span className="text-amber-600 font-semibold">Pendiente</span>
                          ) : (
                            fmtMoney(c.central_avg_cost)
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-700">
                          {c.pending || c.central_units === null || c.central_units === undefined
                            ? '—'
                            : Number(c.central_units).toLocaleString('es-MX')}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-400 font-medium">
                          {c.replacement_cost !== null && c.replacement_cost !== undefined
                            ? fmtMoney(c.replacement_cost)
                            : 'Sin cotización'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {layers.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setExpandedSku(isExpanded ? null : c.product_id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold text-[11px] cursor-pointer border border-indigo-200"
                            >
                              <Layers className="w-3 h-3" />
                              <span>{layers.length} capa{layers.length > 1 ? 's' : ''}</span>
                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {c.pending ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px]">
                              <Clock className="w-3 h-3" />
                              {translateHoldReason(c.pending)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                              <CheckCircle2 className="w-3 h-3" />
                              Activo
                            </span>
                          )}
                        </td>
                      </tr>
                      {isExpanded && layers.length > 0 && (
                        <tr className="bg-indigo-50/40">
                          <td colSpan={7} className="px-6 py-3">
                            <div className="text-[11px] font-bold text-indigo-900 mb-2">
                              Capas comerciales PRO activas (PEPS por recepción)
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {layers.map((l, idx) => {
                                const unitMargin = Number(l.price) - Number(l.cost);
                                const pct = Number(l.price) > 0 ? (unitMargin / Number(l.price)) * 100 : null;
                                return (
                                  <div
                                    key={`${l.origin_line}-${idx}`}
                                    className="bg-white border border-indigo-200/80 rounded-xl p-2.5 text-[11px] space-y-1"
                                  >
                                    <div className="flex items-center justify-between font-bold text-slate-800">
                                      <span>{warehousesById[l.warehouse_id] || 'Bodega PRO'}</span>
                                      <span className="text-indigo-700">{Number(l.qty).toLocaleString('es-MX')} pzas</span>
                                    </div>
                                    <div className="text-slate-500">
                                      PRO: {distributorsById[l.pro_id] || l.pro_id?.slice(0, 8)}
                                    </div>
                                    <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                                      <span>Costo: <strong>{fmtMoney(l.cost)}</strong></span>
                                      <span>Pactado: <strong>{fmtMoney(l.price)}</strong></span>
                                    </div>
                                    {pct !== null && (
                                      <div className="text-emerald-700 font-bold">
                                        Margen capa: {fmtMoney(unitMargin)} ({pct.toFixed(1)}%)
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Collapsible Exceptions Audit Log */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setShowExceptions(!showExceptions)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left bg-transparent border-none cursor-pointer hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-slate-500" />
            <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
              Historial de Incidencias Técnicas ({exceptions.length})
            </span>
          </div>
          {showExceptions ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </button>

        {showExceptions && (
          <div className="border-t border-slate-100 divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {exceptions.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Sin incidencias registradas.</p>
            ) : (
              exceptions.map((ex) => (
                <div key={ex.id} className="px-5 py-3 flex items-start justify-between gap-4 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-500">#{ex.id}</span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[11px]">
                        {ex.source_table}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 font-bold text-[11px]">
                        {ex.reason}
                      </span>
                    </div>
                    {ex.evidence && (
                      <p className="font-mono text-[10px] text-slate-500 break-all">
                        {JSON.stringify(ex.evidence)}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {ex.recorded_at ? new Date(ex.recorded_at).toLocaleString('es-MX') : ''}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
