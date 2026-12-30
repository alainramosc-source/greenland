'use client';
import React, { useState, useMemo } from 'react';
import {
  FileText,
  DollarSign,
  Plus,
  RefreshCw,
  CheckCircle2,
  Clock,
  CreditCard,
} from 'lucide-react';

const fmtNum = (n, dec = 2) =>
  Number(n || 0).toLocaleString('es-MX', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });

export default function FacturasFxTab({
  invoices = [],
  allocations = [],
  fxPurchases = [],
  activeBanks = [],
  banksByCode = {},
  canCapture = false,
  hasOpenPeriods = false,
  onOpenCapture,
}) {
  const [subTab, setSubTab] = useState('invoices');

  const totals = useMemo(() => {
    let openUsd = 0;
    let openMxn = 0;
    let openBaseMxnTotal = 0;
    let openCount = 0;

    for (const inv of invoices) {
      const out = Number(inv.outstanding || 0);
      if (out > 0) {
        openCount += 1;
        if (inv.currency === 'USD') openUsd += out;
        else openMxn += out;
        openBaseMxnTotal += Number(inv.outstanding_mxn_base || 0);
      }
    }
    return { openUsd, openMxn, openBaseMxnTotal, openCount };
  }, [invoices]);

  const firstActiveBankByCurrency = (currency) =>
    activeBanks.find((b) => b.currency === currency)?.code || '';

  const canBuyFx =
    hasOpenPeriods &&
    activeBanks.some((b) => b.currency === 'MXN') &&
    activeBanks.some((b) => b.currency === 'USD');

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Facturas Vivas USD</p>
          <p className="text-2xl font-black text-slate-900 mt-1">${fmtNum(totals.openUsd)} USD</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{totals.openCount} factura(s) con saldo abierto</p>
        </div>

        <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Saldo Base MXN (Sin Revaluar)</p>
          <p className="text-2xl font-black text-slate-900 mt-1">${fmtNum(totals.openBaseMxnTotal)} MXN</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Incluye ${fmtNum(totals.openMxn)} MXN nacionales</p>
        </div>

        <div className="bg-emerald-50/80 backdrop-blur-md border border-emerald-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">Compras USD Capturadas</p>
          <p className="text-2xl font-black text-emerald-800 mt-1">
            ${fmtNum(fxPurchases.reduce((s, f) => s + Number(f.usd || 0), 0))} USD
          </p>
          <p className="text-[11px] text-emerald-700/80 mt-0.5">{fxPurchases.length} operación(es) cambiarias</p>
        </div>
      </div>

      {/* Subtabs + Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold">
          {[
            { id: 'invoices', label: `Facturas Vivas (${invoices.length})` },
            { id: 'fx', label: `Compras USD (${fxPurchases.length})` },
            { id: 'allocations', label: `Aplicaciones de Pago (${allocations.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer border-none ${
                subTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'bg-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canCapture && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!hasOpenPeriods}
              onClick={() => onOpenCapture('invoice')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs cursor-pointer border-none shadow-sm disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Factura</span>
            </button>
            <button
              type="button"
              disabled={!canBuyFx}
              onClick={() => onOpenCapture('fx_purchase')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs cursor-pointer border-none shadow-sm disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Compra USD</span>
            </button>
          </div>
        )}
      </div>

      {/* Subtab: Invoices */}
      {subTab === 'invoices' && (
        <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Proveedor / Folio / Ref</th>
                  <th className="py-3 px-4">Fecha / Venc.</th>
                  <th className="py-3 px-4 text-right">Importe</th>
                  <th className="py-3 px-4 text-right">TC Base</th>
                  <th className="py-3 px-4 text-right">Pagado</th>
                  <th className="py-3 px-4 text-right">Saldo</th>
                  <th className="py-3 px-4 text-right">Saldo Base MXN</th>
                  <th className="py-3 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Sin facturas de proveedores capturadas aún.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => {
                    const isPaid = Number(inv.outstanding || 0) <= 0;
                    const defaultBank = firstActiveBankByCurrency(inv.currency);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-black text-slate-900">{inv.supplier}</div>
                          <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <FileText className="w-3 h-3 text-slate-400" />
                            <span>{inv.folio}</span>
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                              {inv.currency}
                            </span>
                            {inv.reference && (
                              <span className="text-slate-400">· {inv.reference}</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <div>{inv.day}</div>
                          <div className="text-[11px] text-slate-400">
                            {inv.due_date ? `Vence: ${inv.due_date}` : 'Sin vencimiento'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-800">
                          ${fmtNum(inv.amount)} {inv.currency}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          {Number(inv.base_rate).toFixed(4)}
                        </td>
                        <td className="py-3 px-4 text-right text-emerald-700 font-bold">
                          ${fmtNum(inv.paid)}
                        </td>
                        <td className="py-3 px-4 text-right font-black text-slate-900">
                          {isPaid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Liquidada
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700">
                              <Clock className="w-3.5 h-3.5" /> ${fmtNum(inv.outstanding)} {inv.currency}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-700">
                          ${fmtNum(inv.outstanding_mxn_base)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {canCapture && hasOpenPeriods && !isPaid && defaultBank ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenCapture('payment', {
                                  supplier: inv.supplier,
                                  bank: defaultBank,
                                  concept: `Pago factura ${inv.folio}`,
                                  amount: String(inv.outstanding),
                                  preselectedInvoiceId: inv.id,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-[11px] cursor-pointer"
                            >
                              <CreditCard className="w-3 h-3" />
                              <span>Pagar</span>
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab: FX Purchases */}
      {subTab === 'fx' && (
        <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Fecha</th>
                  <th className="py-3 px-4">Referencia</th>
                  <th className="py-3 px-4">Origen → Destino</th>
                  <th className="py-3 px-4 text-right">USD Comprados</th>
                  <th className="py-3 px-4 text-right">MXN Pagados</th>
                  <th className="py-3 px-4 text-right">Comisión MXN</th>
                  <th className="py-3 px-4 text-right">TC Spot Pactado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fxPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      Sin compras de dólares registradas aún.
                    </td>
                  </tr>
                ) : (
                  fxPurchases.map((f) => (
                    <tr key={f.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-700">{f.day}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{f.reference || '—'}</td>
                      <td className="py-3 px-4 text-slate-600 font-semibold">
                        {(banksByCode[f.source_bank]?.label || f.source_bank || '—')} →{' '}
                        {(banksByCode[f.target_bank]?.label || f.target_bank || '—')}
                      </td>
                      <td className="py-3 px-4 text-right font-black text-emerald-700">
                        +${fmtNum(f.usd)} USD
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-slate-800">
                        ${fmtNum(f.mxn)} MXN
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500">
                        ${fmtNum(f.fee)} MXN
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-slate-900">
                        {Number(f.spot || 0).toFixed(4)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab: Allocations */}
      {subTab === 'allocations' && (
        <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Fecha Pago</th>
                  <th className="py-3 px-4">Proveedor</th>
                  <th className="py-3 px-4">Factura</th>
                  <th className="py-3 px-4 text-right">Aplicado</th>
                  <th className="py-3 px-4 text-right">TC de Pago</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allocations.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      Sin aplicaciones de pago registradas aún.
                    </td>
                  </tr>
                ) : (
                  allocations.map((a) => (
                    <tr key={`${a.payment_id}-${a.invoice_id}`} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-700">{a.day}</td>
                      <td className="py-3 px-4 font-bold text-slate-900">{a.supplier}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{a.folio}</td>
                      <td className="py-3 px-4 text-right font-black text-emerald-700">
                        <span className="inline-flex items-center gap-1">
                          <DollarSign className="w-3 h-3" />
                          {fmtNum(a.amount)} {a.currency}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-600">
                        {Number(a.payment_rate || 1).toFixed(4)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
