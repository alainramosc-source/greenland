'use client';
import React, { useState, useMemo, useEffect } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FileMinus2,
  Layers,
  Loader2,
  Receipt,
  Store,
  Warehouse,
} from 'lucide-react';
import {
  BILLING_INVOICE_STATUS_META,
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
  separateGlobal = false, posTickets = [],
  posServerMode = false,
  posLoading = false,
  posSummary = null,
  posPageNumber = 1,
  posCanPrev = false,
  posCanNext = false,
  posNotice = null,
  onPosPrevPage,
  onPosNextPage,
  proConsignment = [],
  ppdPendingRep = [],
  onConvertPosTickets,
  onConvertProSale,
  onStartCreditNote,
}) {
  const [selectedPosIds, setSelectedPosIds] = useState(() => new Set());
  const initialPeriod = useMemo(() => deriveGlobalPeriodFromTickets([], posTickets), []);
  const [globalMonth, setGlobalMonth] = useState(initialPeriod.month);
  const [globalYear, setGlobalYear] = useState(initialPeriod.year);
  const [periodTouched, setPeriodTouched] = useState(false);
  const [globalError, setGlobalError] = useState(null);

  const selectedTicketsList = useMemo(
    () => (posTickets || []).filter((t) => selectedPosIds.has(t.id || t.source_id)),
    [posTickets, selectedPosIds]
  );

  const derivedPeriod = useMemo(
    () => deriveGlobalPeriodFromTickets(selectedTicketsList, posTickets),
    [selectedTicketsList, posTickets]
  );

  useEffect(() => {
    if (selectedTicketsList.length > 0 && !derivedPeriod.mixedMonths) {
      setGlobalMonth(derivedPeriod.month);
      setGlobalYear(derivedPeriod.year);
    } else if (!periodTouched && posTickets.length > 0) {
      setGlobalMonth(derivedPeriod.month);
      setGlobalYear(derivedPeriod.year);
    }
  }, [selectedTicketsList.length, derivedPeriod.month, derivedPeriod.year, derivedPeriod.mixedMonths, periodTouched, posTickets.length]);

  const togglePos = (id) => {
    setGlobalError(null);
    setSelectedPosIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (mode === 'mostrador') {
    const selectedTickets = selectedTicketsList;
    const handleGlobalConvert = () => {
      setGlobalError(null);
      if (derivedPeriod.mixedMonths) {
        setGlobalError(
          `Los tickets seleccionados pertenecen a meses distintos (${derivedPeriod.periods.join(', ')}). La Factura Global mensual SAT admite únicamente tickets de un mismo mes.`
        );
        return;
      }
      if (selectedTicketsList.length && (globalMonth !== derivedPeriod.month || String(globalYear) !== derivedPeriod.year)) {
        setGlobalError('El periodo debe coincidir con los tickets seleccionados.');
        return;
      }
      const check = validateGlobalBillingInfo({ periodicity: '04', months: globalMonth, year: globalYear });
      if (!check.valid) {
        setGlobalError(check.error);
        return;
      }
      if (onConvertPosTickets) {
        onConvertPosTickets(selectedTickets, true, check.info);
      }
    };

    return (
      <div className="space-y-4">
        {posNotice && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold">
            {posNotice}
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

        <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2">
            <Store className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                Ventas de Mostrador (POS) · Facturación Individual o Global Mensual
              </h3>
              <p className="text-[11px] text-slate-500">
                Comparte el mismo control de saldo que la autofactura: un ticket reservado o facturado queda bloqueado de otras selecciones. Precios MXN con IVA incluido.
              </p>
            </div>
          </div>
          {separateGlobal ? <p>Para el cierre mensual abre <b>Global POS TEST</b>.</p> : <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Mes Factura Global"
              value={globalMonth}
              onChange={(e) => {
                setPeriodTouched(true);
                setGlobalMonth(e.target.value);
              }}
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
              value={globalYear}
              onChange={(e) => {
                setPeriodTouched(true);
                setGlobalYear(e.target.value);
              }}
              className="w-20 px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs font-bold"
            />
            <button
              type="button"
              disabled={selectedTickets.length === 0}
              onClick={handleGlobalConvert}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-40"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Factura Global ({selectedTickets.length} seleccionados)</span>
            </button>
          </div>}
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
                    <th className="py-2.5 px-3 w-8" />
                    <th className="py-2.5 px-3">Ticket / Fecha</th>
                    <th className="py-2.5 px-3">Descripción</th>
                    <th className="py-2.5 px-3 text-right">Unidades</th>
                    <th className="py-2.5 px-3 text-right">Total (IVA inc.)</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {posTickets.map((t) => {
                    const tid = t.id || t.source_id;
                    const folio = t.folio || t.order_folio;
                    const status = t.billing_status || 'pending';
                    const meta = BILLING_INVOICE_STATUS_META[status] || BILLING_INVOICE_STATUS_META.pending;
                    const selectable = status === 'pending';
                    return (
                      <tr key={tid} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox" hidden={separateGlobal}
                            aria-label={`Seleccionar ticket ${folio}`}
                            disabled={!selectable}
                            checked={selectedPosIds.has(tid)}
                            onChange={() => togglePos(tid)}
                          />
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          <p className="font-black text-slate-900">{folio}</p>
                          <p className="text-[10px] text-slate-500">
                            {t.date} {t.payment_form ? `· Forma ${t.payment_form}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800">
                          {t.customer_label || t.commercial_client || 'Venta Mostrador'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {t.units ?? t.pending_units ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                          {fmtMoney(t.total ?? t.total_amount)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${meta.badge}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={!selectable}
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
