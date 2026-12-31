'use client';
import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Lock,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { formatSatPedimento } from '@/lib/accounting-customs.mjs';
import {
  sortPedimentoPoolsFifo,
  autoDistributePedimentosFifo,
  validatePedimentoAllocations,
} from '@/lib/accounting-cfdi.mjs';

const fmtInt = (val) => {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-MX', { maximumFractionDigits: 0 });
};

/**
 * Reusable documentary pedimento allocation picker for Remisiones and Facturación CFDI 4.0.
 * - Supports Automatic (FIFO oldest-first), Mixed (auto + free edits), and Manual modes.
 * - Prevents exceeding available documentary units or confirming unbalanced totals.
 * - Locks and traces inherited remisión allocations so invoicing never deducts twice.
 * - Completely independent from accounting weighted-average inventory cost (avg_cost).
 */
export default function PedimentoAllocationPicker({
  sku = '',
  description = '',
  unitLabel = 'PZA',
  requestedQty = 0,
  pools = [],
  allocationsById = {},
  mode = 'mixed', // 'auto' | 'mixed' | 'manual'
  documentType = 'facturacion', // 'facturacion' | 'remision'
  inheritedAllocations = null,
  sourceRemisionFolio = '',
  readOnly = false,
  onChange,
  onModeChange,
  onConfirm,
  onCancel,
}) {
  const sortedPools = useMemo(() => sortPedimentoPoolsFifo(pools), [pools]);

  const validation = useMemo(
    () =>
      validatePedimentoAllocations(sortedPools, allocationsById, requestedQty, {
        inheritedAllocations,
      }),
    [sortedPools, allocationsById, requestedQty, inheritedAllocations]
  );

  const isInherited = Boolean(validation.inherited);
  const effectiveReadOnly = readOnly || isInherited;

  const emitChange = (nextMap, nextMode = mode) => {
    if (effectiveReadOnly) return;
    if (onModeChange && nextMode !== mode) onModeChange(nextMode);
    if (onChange) onChange(nextMap);
  };

  const handleRedistributeFifo = () => {
    if (effectiveReadOnly) return;
    const { allocationsById: fifoMap } = autoDistributePedimentosFifo(sortedPools, requestedQty);
    emitChange(fifoMap, mode === 'manual' ? 'mixed' : mode);
  };

  const handleSelectMode = (nextMode) => {
    if (effectiveReadOnly) return;
    if (nextMode === 'auto') {
      const { allocationsById: fifoMap } = autoDistributePedimentosFifo(sortedPools, requestedQty);
      emitChange(fifoMap, 'auto');
      return;
    }
    if (nextMode === 'mixed') {
      const hasAny = Object.values(allocationsById || {}).some((v) => Number(v) > 0);
      if (!hasAny) {
        const { allocationsById: fifoMap } = autoDistributePedimentosFifo(sortedPools, requestedQty);
        emitChange(fifoMap, 'mixed');
        return;
      }
      if (onModeChange) onModeChange('mixed');
      return;
    }
    if (onModeChange) onModeChange('manual');
  };

  const handleRowQtyChange = (poolId, rawVal) => {
    if (effectiveReadOnly) return;
    const key = String(poolId);
    const next = { ...(allocationsById || {}) };
    if (rawVal === '') {
      delete next[key];
    } else {
      const parsed = Number(rawVal);
      next[key] = Number.isFinite(parsed) ? parsed : rawVal;
    }
    const nextMode = mode === 'auto' ? 'mixed' : mode;
    emitChange(next, nextMode);
  };

  const handleAutocompleteRemaining = () => {
    if (effectiveReadOnly) return;
    let remaining = Number(requestedQty) - validation.assignedTotal;
    if (!Number.isSafeInteger(remaining) || remaining <= 0) return;

    const next = { ...(allocationsById || {}) };
    // Pass 1: preserve operator's manually entered rows by filling untouched (0/empty) rows oldest-first
    for (const pool of sortedPools) {
      if (remaining <= 0) break;
      const key = String(pool.id);
      const current = Math.max(0, Math.floor(Number(next[key] || 0)));
      if (current > 0) continue;
      const avail = Math.max(0, Math.floor(Number(pool.available || 0)));
      if (avail <= 0) continue;
      const add = Math.min(avail, remaining);
      next[key] = add;
      remaining -= add;
    }
    // Pass 2: if still short, top up remaining capacity on partially-filled rows oldest-first
    for (const pool of sortedPools) {
      if (remaining <= 0) break;
      const key = String(pool.id);
      const current = Math.max(0, Math.floor(Number(next[key] || 0)));
      const avail = Math.max(0, Math.floor(Number(pool.available || 0)));
      const room = Math.max(0, avail - current);
      if (room <= 0) continue;
      const add = Math.min(room, remaining);
      next[key] = current + add;
      remaining -= add;
    }
    emitChange(next, mode === 'auto' ? 'mixed' : mode);
  };

  const handleRowFillRemaining = (pool) => {
    if (effectiveReadOnly) return;
    const key = String(pool.id);
    const current = Math.max(0, Math.floor(Number((allocationsById || {})[key] || 0)));
    const avail = Math.max(0, Math.floor(Number(pool.available || 0)));
    const otherAssigned = validation.assignedTotal - current;
    const neededForRow = Math.max(0, Number(requestedQty) - otherAssigned);
    const targetVal = Math.min(avail, neededForRow);
    const next = { ...(allocationsById || {}), [key]: targetVal };
    if (targetVal === 0) delete next[key];
    emitChange(next, mode === 'auto' ? 'mixed' : mode);
  };

  const handleClear = () => {
    if (effectiveReadOnly) return;
    emitChange({}, 'manual');
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden text-xs">
      {/* Header */}
      <div className="p-4 border-b border-slate-100 bg-slate-50/70 space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[10px] font-black">
                {sku || 'SKU'}
              </span>
              <h4 className="font-black text-slate-900 text-sm">
                {description || 'Asignación documental de pedimentos'}
              </h4>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                {documentType === 'remision' ? 'Remisión' : 'Facturación CFDI 4.0'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Control estrictamente documental: independiente del método de costo promedio ponderado contable (<code>avg_cost</code>).
            </p>
          </div>

          {!effectiveReadOnly && (
            <div className="flex items-center gap-1 bg-white border border-slate-200 p-1 rounded-xl">
              {[
                { id: 'auto', label: 'Automática (FIFO)' },
                { id: 'mixed', label: 'Mixta' },
                { id: 'manual', label: 'Manual' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectMode(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border-none cursor-pointer transition-colors ${
                    mode === m.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-transparent text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Permanent Requested / Assigned / Pending Counter Bar */}
        <div className="grid grid-cols-3 gap-2">
          <div className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase text-slate-400">Solicitada</span>
            <span className="font-mono font-black text-slate-900">
              {fmtInt(requestedQty)} {unitLabel}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase text-slate-400">Asignada</span>
            <span
              className={`font-mono font-black ${
                validation.valid
                  ? 'text-emerald-700'
                  : validation.overAssignedQty > 0
                    ? 'text-rose-700'
                    : 'text-amber-700'
              }`}
            >
              {fmtInt(validation.assignedTotal)} {unitLabel}
            </span>
          </div>
          <div
            className={`p-2.5 rounded-xl border flex items-center justify-between ${
              validation.valid
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            <span className="text-[10px] font-extrabold uppercase">
              {validation.overAssignedQty > 0 ? 'Excedente' : 'Pendiente'}
            </span>
            <span className="font-mono font-black">
              {validation.overAssignedQty > 0
                ? `+${fmtInt(validation.overAssignedQty)}`
                : fmtInt(validation.pendingQty)}{' '}
              {unitLabel}
            </span>
          </div>
        </div>
      </div>

      {/* Inherited Remisión Notice (zero double deduction) */}
      {isInherited ? (
        <div className="p-4 space-y-3">
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 flex items-start gap-2">
            <Link2 className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-extrabold">
                Pedimentos heredados de Remisión {sourceRemisionFolio ? `(${sourceRemisionFolio})` : ''} · Trazabilidad bloqueada
              </p>
              <p className="text-[11px] text-indigo-900">
                Esta factura respeta los pedimentos asignados previamente en la remisión para evitar doble afectación sobre el auxiliar documental.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-400">
                  <th className="py-2 px-3">Pedimento (SAT)</th>
                  <th className="py-2 px-3">Fecha</th>
                  <th className="py-2 px-3 text-right">Cantidad Heredada</th>
                  <th className="py-2 px-3 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {validation.allocations.map((a, idx) => (
                  <tr key={`${a.pool_id || a.number}-${idx}`}>
                    <td className="py-2 px-3 font-mono font-black text-slate-900 whitespace-pre">
                      {formatSatPedimento(a.number)}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-600">{a.date || '—'}</td>
                    <td className="py-2 px-3 text-right font-mono font-black text-indigo-800">
                      {fmtInt(a.qty)}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-bold">
                        <Lock className="w-3 h-3" /> Sin doble descuento
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="p-4 space-y-3">
          {/* Quick Action Buttons */}
          {!effectiveReadOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRedistributeFifo}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-[11px] border-none cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Redistribuir (FIFO)
                </button>
                <button
                  type="button"
                  disabled={validation.pendingQty <= 0}
                  onClick={handleAutocompleteRemaining}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#6a9a04]/15 hover:bg-[#6a9a04]/25 text-[#4a6c03] font-extrabold text-[11px] border-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Wand2 className="w-3.5 h-3.5" /> Autocompletar restante
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 font-bold text-[11px] border border-slate-200 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Limpiar
                </button>
              </div>
              <span className="text-[11px] text-slate-500">
                Total disponible documental:{' '}
                <strong className="font-mono text-slate-900">{fmtInt(validation.totalAvailable)}</strong> {unitLabel}
              </span>
            </div>
          )}

          {/* Pedimentos Table (modeled on ERP reference + portal UX) */}
          {sortedPools.length === 0 ? (
            <div className="p-6 text-center rounded-xl border border-dashed border-rose-300 bg-rose-50/60 text-rose-900 space-y-1">
              <AlertTriangle className="w-5 h-5 text-rose-600 mx-auto" />
              <p className="font-extrabold">Sin pedimentos con disponibilidad documental para {sku}</p>
              <p className="text-[11px] text-rose-800">
                No es posible timbrar partidas importadas sin respaldo de pedimento disponible.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    <th className="py-2 px-3">Pedimento (SAT)</th>
                    <th className="py-2 px-3">Fecha</th>
                    <th className="py-2 px-3 text-right">Disponible</th>
                    <th className="py-2 px-3 text-right">Asignar</th>
                    <th className="py-2 px-3 text-right">Restante</th>
                    {!effectiveReadOnly && <th className="py-2 px-3 text-right">Acción</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedPools.map((pool) => {
                    const key = String(pool.id);
                    const rawVal = allocationsById?.[key] ?? '';
                    const assignedNum = rawVal === '' ? 0 : Number(rawVal);
                    const avail = Math.max(0, Math.floor(Number(pool.available || 0)));
                    const exceeds = Number.isFinite(assignedNum) && assignedNum > avail;
                    const remaining = Number.isFinite(assignedNum) ? Math.max(0, avail - assignedNum) : avail;

                    return (
                      <tr key={key} className={assignedNum > 0 ? 'bg-emerald-50/30' : 'hover:bg-slate-50/60'}>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <p className="font-mono font-black text-slate-900 whitespace-pre">
                            {formatSatPedimento(pool.number)}
                          </p>
                          {pool.sharedFamily && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[9px] font-extrabold">
                              Saldo compartido {pool.familyCode ? `· ${pool.familyCode}` : ''}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {pool.date || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                          {fmtInt(avail)}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <input
                            type="number"
                            min="0"
                            max={avail}
                            step="1"
                            aria-label={`Asignar pedimento ${formatSatPedimento(pool.number)}`}
                            value={rawVal}
                            disabled={effectiveReadOnly}
                            onChange={(e) => handleRowQtyChange(pool.id, e.target.value)}
                            placeholder="0"
                            className={`w-24 text-right px-2 py-1 rounded-lg border font-mono font-black text-xs ${
                              exceeds
                                ? 'border-rose-400 bg-rose-50 text-rose-900'
                                : 'border-slate-300 bg-white text-slate-900'
                            }`}
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-500 whitespace-nowrap">
                          {exceeds ? (
                            <span className="text-rose-700 font-bold">Excede</span>
                          ) : (
                            fmtInt(remaining)
                          )}
                        </td>
                        {!effectiveReadOnly && (
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleRowFillRemaining(pool)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold border-none cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" /> Completar
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/80 font-mono font-black text-slate-900">
                    <td className="py-2 px-3" colSpan={2}>
                      Total
                    </td>
                    <td className="py-2 px-3 text-right">{fmtInt(validation.totalAvailable)}</td>
                    <td className="py-2 px-3 text-right">{fmtInt(validation.assignedTotal)}</td>
                    <td className="py-2 px-3 text-right">
                      {fmtInt(Math.max(0, validation.totalAvailable - validation.assignedTotal))}
                    </td>
                    {!effectiveReadOnly && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Footer Status & Confirmation */}
      <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          {validation.valid ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {fmtInt(validation.assignedTotal)} de {fmtInt(requestedQty)} {unitLabel} asignadas · Pendientes: 0
              </span>
            </span>
          ) : (
            <span role="alert" className="inline-flex items-center gap-1.5 text-rose-700">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{validation.errors[0]}</span>
            </span>
          )}
        </div>

        {(onConfirm || onCancel) && (
          <div className="flex items-center gap-2">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs border border-slate-200 cursor-pointer"
              >
                Cerrar
              </button>
            )}
            {onConfirm && !effectiveReadOnly && (
              <button
                type="button"
                disabled={!validation.valid}
                onClick={() => onConfirm(allocationsById, validation)}
                className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Confirmar asignación
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
