'use client';
import React from 'react';
import {
  Ship,
  Plus,
  FileCheck2,
  RotateCcw,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { FINANCE_KIND_LABELS } from '@/lib/accounting-phase1.mjs';

const fmtMxn = (n) =>
  `$${Math.abs(Number(n || 0)).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} MXN`;

export default function BslTab({
  bslSummary = [],
  bslMovements = [],
  activeBanks = [],
  banksByCode = {},
  canCapture = false,
  hasOpenPeriods = false,
  onOpenCapture,
}) {
  const hasMxnBank = activeBanks.some((b) => b.currency === 'MXN');
  const totalPositive = bslSummary
    .filter((b) => Number(b.balance) > 0)
    .reduce((s, b) => s + Number(b.balance), 0);
  const totalNegative = bslSummary
    .filter((b) => Number(b.balance) < 0)
    .reduce((s, b) => s + Math.abs(Number(b.balance)), 0);

  return (
    <div className="space-y-6">
      {/* KPIs + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 flex-1">
          <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl p-4 shadow-sm">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Expedientes Aduanales</p>
            <p className="text-xl font-black text-slate-900 mt-0.5">{bslSummary.length}</p>
          </div>
          <div className="bg-emerald-50/80 backdrop-blur-md border border-emerald-200 rounded-2xl p-4 shadow-sm">
            <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Saldo a Favor</p>
            <p className="text-xl font-black text-emerald-800 mt-0.5">{fmtMxn(totalPositive)}</p>
          </div>
          <div
            className={`backdrop-blur-md border rounded-2xl p-4 shadow-sm ${
              totalNegative > 0 ? 'bg-amber-50/80 border-amber-300' : 'bg-white/80 border-slate-200/80'
            }`}
          >
            <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Importe a Cargo</p>
            <p className="text-xl font-black text-amber-800 mt-0.5">{fmtMxn(totalNegative)}</p>
          </div>
        </div>

        {canCapture && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!hasOpenPeriods || !hasMxnBank}
              onClick={() => onOpenCapture('bsl_advance')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs cursor-pointer border-none shadow-sm disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Anticipo</span>
            </button>
            <button
              type="button"
              disabled={!hasOpenPeriods}
              onClick={() => onOpenCapture('bsl_apply')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs cursor-pointer border-none shadow-sm disabled:opacity-50"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>Comprobación</span>
            </button>
            <button
              type="button"
              disabled={!hasOpenPeriods || !hasMxnBank}
              onClick={() => onOpenCapture('bsl_refund')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-extrabold text-xs cursor-pointer border border-slate-200 shadow-xs disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Devolución</span>
            </button>
          </div>
        )}
      </div>

      {/* Cases Grid grouped by (agency, case_ref) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {bslSummary.length === 0 ? (
          <div className="col-span-full bg-white/70 border border-dashed border-slate-300 rounded-2xl p-10 text-center text-xs text-slate-400">
            No hay expedientes de agencias aduanales capturados aún.
          </div>
        ) : (
          bslSummary.map((c) => {
            const bal = Number(c.balance || 0);
            const isZero = Math.abs(bal) < 0.005;
            const isOwed = bal < 0;
            const key = `${c.agency}::${c.case_ref}`;
            return (
              <div
                key={key}
                className={`rounded-2xl p-4 border shadow-sm space-y-3 ${
                  isOwed
                    ? 'bg-amber-50/70 border-amber-300'
                    : isZero
                    ? 'bg-emerald-50/50 border-emerald-200'
                    : 'bg-white/80 border-slate-200/80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Ship className="w-4 h-4 text-[#6a9a04] shrink-0" />
                      <span className="font-mono font-black text-sm text-slate-900 truncate">
                        {c.case_ref}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-slate-500 truncate mt-0.5">{c.agency}</p>
                  </div>
                  {isZero ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] shrink-0">
                      <CheckCircle2 className="w-3 h-3" /> Saldado
                    </span>
                  ) : isOwed ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px] shrink-0">
                      <AlertTriangle className="w-3 h-3" /> A cargo
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[10px] shrink-0">
                      Por comprobar
                    </span>
                  )}
                </div>

                <div>
                  <p className="text-[10px] uppercase font-bold text-slate-400">
                    {isOwed ? 'Saldo por liquidar a agencia' : 'Saldo disponible en anticipo'}
                  </p>
                  <p className={`text-xl font-black mt-0.5 ${isOwed ? 'text-amber-800' : 'text-slate-900'}`}>
                    {isOwed ? '-' : ''}
                    {fmtMxn(bal)}
                  </p>
                </div>

                {canCapture && hasOpenPeriods && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/60">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCapture('bsl_apply', { agency: c.agency, case_ref: c.case_ref })
                      }
                      className="flex-1 py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold cursor-pointer border-none"
                    >
                      Comprobar
                    </button>
                    {bal > 0 && hasMxnBank && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCapture('bsl_refund', {
                            agency: c.agency,
                            case_ref: c.case_ref,
                            amount: String(bal),
                          })
                        }
                        className="py-1.5 px-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold cursor-pointer border border-slate-200"
                      >
                        Devolver
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Movements Timeline */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Historial de Movimientos Aduanales ({bslMovements.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {bslMovements.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">Sin movimientos aduanales registrados.</p>
          ) : (
            bslMovements.map((m) => {
              const isAdvance = m.kind === 'bsl_advance';
              const isRefund = m.kind === 'bsl_refund';
              const bankLabel = m.body?.bank ? banksByCode[m.body.bank]?.label || m.body.bank : null;
              return (
                <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-800">{m.agency}</span>
                      <span className="font-mono font-black text-slate-900">{m.case_ref}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isAdvance
                            ? 'bg-blue-50 text-blue-700'
                            : isRefund
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {FINANCE_KIND_LABELS[m.kind] || m.kind}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        Ref: {m.body?.reference || '—'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {m.day}
                      {bankLabel ? ` · ${bankLabel}` : ' · Aplicación documental (sin salida bancaria)'}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-black ${
                      isAdvance ? 'text-blue-700' : isRefund ? 'text-emerald-700' : 'text-slate-800'
                    }`}
                  >
                    {isAdvance ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : isRefund ? (
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                    ) : null}
                    {isAdvance ? '+' : '-'}
                    {fmtMxn(m.amount)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
