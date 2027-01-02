'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FlaskConical,
  Layers,
  Lock,
  Plus,
  Receipt,
  X,
} from 'lucide-react';
import {
  buildRepDraftPreview,
  computePpdFiscalReceivables,
  createSyntheticPpdReceivablesData,
  validatePpdPaymentApplication,
} from '@/lib/cfdi-ppd-rep.mjs';

const fmtMoney = (val, currency = 'MXN') => {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '—';
  return `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
};

export default function ComplementosPpdView({
  initialInvoices = null,
  initialPayments = null,
  initialAllocations = null,
}) {
  const seed = useMemo(() => createSyntheticPpdReceivablesData(), []);
  const isSynthetic = !Array.isArray(initialInvoices);

  const [invoices] = useState(() => (Array.isArray(initialInvoices) ? initialInvoices : seed.invoices));
  const [payments, setPayments] = useState(() =>
    Array.isArray(initialPayments) ? initialPayments : seed.payments
  );
  const [allocations, setAllocations] = useState(() =>
    Array.isArray(initialAllocations) ? initialAllocations : seed.allocations
  );

  // Selected payment for multi-invoice or partial application
  const [selectedPaymentId, setSelectedPaymentId] = useState(() =>
    (Array.isArray(initialPayments) ? initialPayments : seed.payments).find((p) => p.id)?.id || ''
  );
  const [draftAmountsByInv, setDraftAmountsByInv] = useState({});
  const [applyError, setApplyError] = useState('');
  const [applySuccess, setApplySuccess] = useState('');

  // New commercial payment registration (simulation only, separated from fiscal application)
  const [newPayRef, setNewPayRef] = useState('');
  const [newPayDate, setNewPayDate] = useState('2027-01-06');
  const [newPayForm, setNewPayForm] = useState('03');
  const [newPayAmount, setNewPayAmount] = useState('');

  // REP Type P draft preview modal
  const [previewPaymentId, setPreviewPaymentId] = useState(null);

  const state = useMemo(
    () => computePpdFiscalReceivables(invoices, payments, allocations),
    [invoices, payments, allocations]
  );

  const selectedPayment = useMemo(
    () => state.payments.find((p) => p.id === selectedPaymentId) || state.payments[0] || null,
    [state.payments, selectedPaymentId]
  );

  const previewDraft = useMemo(() => {
    if (!previewPaymentId) return null;
    const pay = state.payments.find((p) => p.id === previewPaymentId);
    return pay ? buildRepDraftPreview(pay, state.invoices) : null;
  }, [previewPaymentId, state]);

  const handleRegisterCommercialPayment = (e) => {
    e.preventDefault();
    setApplyError('');
    setApplySuccess('');
    const amt = Number(newPayAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setApplyError('Captura un importe mayor a 0 para registrar el cobro comercial.');
      return;
    }
    const id = `pay-sim-${Date.now()}-${payments.length + 1}`;
    setPayments((prev) => [
      ...prev,
      {
        id,
        reference: newPayRef.trim() || `COBRO-${prev.length + 1}`,
        payment_date: newPayDate,
        payment_form: newPayForm,
        currency: 'MXN',
        amount: Math.round(amt * 100) / 100,
        commercial_note: 'Cobro comercial local (pendiente de aplicación fiscal)',
      },
    ]);
    setSelectedPaymentId(id);
    setNewPayRef('');
    setNewPayAmount('');
    setApplySuccess('Cobro comercial registrado en simulación. Aplícalo abajo a una o más facturas PPD para preparar el REP.');
  };

  const handleApplyToPpd = (e) => {
    e.preventDefault();
    setApplyError('');
    setApplySuccess('');
    if (!selectedPayment) return;

    const targetAllocations = Object.entries(draftAmountsByInv)
      .map(([invoice_id, raw]) => ({ invoice_id, amount_applied: Number(raw) }))
      .filter((r) => Number.isFinite(r.amount_applied) && r.amount_applied > 0);

    const check = validatePpdPaymentApplication({
      payment: selectedPayment,
      targetAllocations,
      computedInvoices: state.invoices,
    });
    if (!check.valid) {
      setApplyError(check.errors[0]);
      return;
    }

    const newRows = targetAllocations.map((t, idx) => ({
      id: `alloc-sim-${Date.now()}-${idx}`,
      payment_id: selectedPayment.id,
      invoice_id: t.invoice_id,
      amount_applied: Math.round(t.amount_applied * 100) / 100,
      rep_status: 'draft_pending_rep',
    }));
    setAllocations((prev) => [...prev, ...newRows]);
    setDraftAmountsByInv({});
    setApplySuccess(
      `Aplicación fiscal preparada (${fmtMoney(check.totalApplying)} en ${newRows.length} factura(s) PPD). Revisa el borrador del Complemento Tipo P.`
    );
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Governance & Separation Banner */}
      <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Receipt className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-black uppercase tracking-wider text-indigo-950">
                Cuentas por Cobrar Fiscales y Complementos de Pago (PPD · REP Tipo P)
              </h3>
              {isSynthetic && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-900 text-white text-[10px] font-black">
                  <FlaskConical className="w-3 h-3" /> Borrador local (contrato SQL/PAC pendiente)
                </span>
              )}
            </div>
            <p className="text-[11px] text-indigo-900">
              <strong>Cobranza comercial y aplicación fiscal se mantienen separadas.</strong> Permite aplicar un mismo pago a varias facturas PPD y múltiples pagos parciales a una factura, calculando saldo anterior, importe pagado y saldo insoluto sin timbrar todavía.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-indigo-200 text-[10px] font-extrabold">
          <Lock className="w-3 h-3" /> Sin timbrado REP
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white border border-slate-200">
          <p className="text-[10px] font-extrabold uppercase text-slate-500">Cartera Facturada PPD</p>
          <p className="text-base font-black font-mono text-slate-900 mt-0.5">{fmtMoney(state.summary.totalInvoiced)}</p>
          <p className="text-[10px] text-slate-500">{state.summary.invoiceCount} factura(s) PPD</p>
        </div>
        <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200">
          <p className="text-[10px] font-extrabold uppercase text-emerald-800">Aplicado Fiscal (REP)</p>
          <p className="text-base font-black font-mono text-emerald-900 mt-0.5">{fmtMoney(state.summary.totalAppliedFiscal)}</p>
          <p className="text-[10px] text-emerald-800">Vinculado a parcialidades</p>
        </div>
        <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200">
          <p className="text-[10px] font-extrabold uppercase text-amber-800">Saldo Insoluto Fiscal</p>
          <p className="text-base font-black font-mono text-amber-950 mt-0.5">{fmtMoney(state.summary.totalInsoluto)}</p>
          <p className="text-[10px] text-amber-800">Pendiente por liquidar en REP</p>
        </div>
        <div className="p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200">
          <p className="text-[10px] font-extrabold uppercase text-sky-800">Cobranza Comercial sin Aplicar</p>
          <p className="text-base font-black font-mono text-sky-950 mt-0.5">{fmtMoney(state.summary.totalCommercialUnapplied)}</p>
          <p className="text-[10px] text-sky-800">De {fmtMoney(state.summary.totalCommercialCollected)} cobrados</p>
        </div>
      </div>

      {/* PPD Invoices Table with Partiality Ledger */}
      <div className="bg-white/95 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-100">
          <h4 className="font-extrabold uppercase tracking-wider text-slate-700">
            1. Facturas PPD y Desglose de Parcialidades (Saldo Anterior · Pagado · Saldo Insoluto)
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase text-slate-400">
                <th className="py-2.5 px-3">Factura PPD / UUID</th>
                <th className="py-2.5 px-3">Receptor</th>
                <th className="py-2.5 px-3 text-right">Total CFDI</th>
                <th className="py-2.5 px-3 text-right">Aplicado Fiscal</th>
                <th className="py-2.5 px-3 text-right">Saldo Insoluto</th>
                <th className="py-2.5 px-3">Parcialidades</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.invoices.map((inv) => (
                <tr key={inv.id} className="align-top hover:bg-slate-50/60">
                  <td className="py-2.5 px-3 font-mono">
                    <p className="font-black text-slate-900">
                      {inv.series}-{inv.folio}
                    </p>
                    <p className="text-[10px] text-slate-500">{inv.uuid}</p>
                  </td>
                  <td className="py-2.5 px-3">
                    <p className="font-bold text-slate-900">{inv.customer_name}</p>
                    <p className="font-mono text-[10px] text-slate-500">{inv.customer_rfc}</p>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">{fmtMoney(inv.invoice_total, inv.currency)}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-800">
                    {fmtMoney(inv.total_applied_fiscal, inv.currency)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-black text-amber-900">
                    {fmtMoney(inv.remaining_insoluto, inv.currency)}
                  </td>
                  <td className="py-2.5 px-3 space-y-1">
                    {inv.partialities.length === 0 ? (
                      <span className="text-[10px] text-slate-400">Sin parcialidades aplicadas</span>
                    ) : (
                      inv.partialities.map((p) => (
                        <div
                          key={p.id}
                          className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[10px] space-y-0.5"
                        >
                          <p className="font-black text-slate-800">
                            Parc. #{p.partiality_number} · {p.payment_ref} ({p.payment_form_label})
                          </p>
                          <p className="text-slate-600">
                            Ant: {fmtMoney(p.previous_balance, inv.currency)} · Pag: {fmtMoney(p.amount_paid, inv.currency)} · Insol: {fmtMoney(p.unpaid_balance, inv.currency)}
                          </p>
                        </div>
                      ))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Commercial Payments + N:M Fiscal Application Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Commercial Payments List & Registration */}
        <div className="lg:col-span-6 bg-white/95 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
          <h4 className="font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-sky-700" />
            <span>2. Cobranza Comercial Recibida ({state.payments.length})</span>
          </h4>
          <div className="space-y-2">
            {state.payments.map((p) => (
              <div
                key={p.id}
                className={`p-3 rounded-xl border space-y-1.5 ${
                  selectedPayment?.id === p.id ? 'bg-indigo-50/70 border-indigo-300' : 'bg-slate-50/70 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono font-black text-slate-900">
                      {p.reference} · {fmtMoney(p.amount, p.currency)}
                    </p>
                    <p className="text-[10px] text-slate-600">
                      {p.payment_date} · {p.payment_form_label}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedPaymentId(p.id)}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-bold text-slate-800 cursor-pointer"
                    >
                      {selectedPayment?.id === p.id ? 'Seleccionado' : 'Aplicar'}
                    </button>
                    {p.linked_invoices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPreviewPaymentId(p.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-extrabold border-none cursor-pointer"
                      >
                        <Eye className="w-3 h-3" /> Borrador REP
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                  <span className="text-emerald-800 font-bold">Aplicado: {fmtMoney(p.applied_fiscal, p.currency)}</span>
                  <span className="text-sky-800 font-bold">Sin aplicar: {fmtMoney(p.unapplied_commercial, p.currency)}</span>
                  {p.isMultiInvoice && (
                    <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 font-sans font-extrabold">
                      Multi-CFDI ({p.linked_invoices.length} facturas)
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleRegisterCommercialPayment} className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-2">
            <input
              type="text"
              aria-label="Referencia cobro comercial"
              value={newPayRef}
              onChange={(e) => setNewPayRef(e.target.value)}
              placeholder="Referencia bancaria..."
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
            />
            <input
              type="date"
              aria-label="Fecha cobro comercial"
              value={newPayDate}
              onChange={(e) => setNewPayDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
            />
            <select
              aria-label="Forma de pago cobro comercial"
              value={newPayForm}
              onChange={(e) => setNewPayForm(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="03">03 · Transferencia</option>
              <option value="01">01 · Efectivo</option>
              <option value="04">04 · Tarjeta de crédito</option>
              <option value="28">28 · Tarjeta de débito</option>
            </select>
            <input
              type="number"
              step="0.01"
              aria-label="Importe cobro comercial"
              value={newPayAmount}
              onChange={(e) => setNewPayAmount(e.target.value)}
              placeholder="Importe ($)"
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
            />
            <button
              type="submit"
              className="col-span-2 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold border-none cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Registrar cobro comercial (simulación)
            </button>
          </form>
        </div>

        {/* Apply Selected Commercial Payment to 1 or N PPD Invoices */}
        <form
          onSubmit={handleApplyToPpd}
          className="lg:col-span-6 bg-white/95 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3"
        >
          <div>
            <h4 className="font-extrabold uppercase tracking-wider text-slate-700">
              3. Aplicación Fiscal del Pago a Facturas PPD (1:N o Parcialidad)
            </h4>
            {selectedPayment && (
              <p className="text-[11px] text-slate-600 mt-0.5">
                Pago activo: <strong className="font-mono">{selectedPayment.reference}</strong> · Disponible por aplicar:{' '}
                <strong className="font-mono text-sky-900">
                  {fmtMoney(selectedPayment.unapplied_commercial, selectedPayment.currency)}
                </strong>
              </p>
            )}
          </div>

          {selectedPayment && selectedPayment.unapplied_commercial > 0 ? (
            <div className="space-y-2">
              {state.invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-mono font-black text-slate-900">
                      {inv.series}-{inv.folio} · Próx. Parc. #{inv.next_partiality_number}
                    </p>
                    <p className="text-[10px] font-mono text-amber-900 font-bold">
                      Insoluto: {fmtMoney(inv.remaining_insoluto, inv.currency)}
                    </p>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={inv.remaining_insoluto <= 0}
                    aria-label={`Importe a aplicar a ${inv.series}-${inv.folio}`}
                    value={draftAmountsByInv[inv.id] ?? ''}
                    onChange={(e) =>
                      setDraftAmountsByInv((prev) => ({ ...prev, [inv.id]: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-32 px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono text-right text-xs disabled:opacity-40"
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
              Este cobro comercial ya está aplicado al 100%. Selecciona un pago con saldo sin aplicar (botón <strong>Aplicar</strong>) o registra un nuevo cobro comercial para asignarlo a facturas PPD.
            </p>
          )}

          {applyError && (
            <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-bold flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{applyError}</span>
            </div>
          )}

          {applySuccess && (
            <div role="status" className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold flex items-start gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{applySuccess}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={!selectedPayment || selectedPayment.unapplied_commercial <= 0}
              className="px-3.5 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#598203] text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
            >
              Aplicar pago a PPD (borrador REP)
            </button>
            <button
              type="button"
              disabled={true}
              title="Timbrado REP Tipo P pendiente de contrato SQL y PAC de Codex."
              className="px-3 py-2 rounded-xl bg-slate-200 text-slate-500 font-bold border-none cursor-not-allowed"
            >
              Emitir REP Tipo P (Pendiente)
            </button>
          </div>
        </form>
      </div>

      {/* REP Type P Draft Preview Modal */}
      {previewDraft && (
        <div
          role="dialog"
          aria-label="Vista previa borrador Complemento de Pago"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden text-xs">
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h4 className="font-black text-sm">Borrador Complemento de Pago (CFDI Tipo P · Pagos 2.0)</h4>
                <p className="text-[10px] font-mono text-slate-300">
                  Pago {previewDraft.payment_reference} · {previewDraft.fecha_pago} · {previewDraft.forma_de_pago_label}
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar borrador REP"
                onClick={() => setPreviewPaymentId(null)}
                className="p-1 rounded-lg bg-slate-800 text-white border-none cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px]">
                {previewDraft.notice}
              </p>
              <div className="flex justify-between font-mono font-bold text-slate-900">
                <span>Receptor: {previewDraft.customer_rfc}</span>
                <span>Monto aplicado REP: {fmtMoney(previewDraft.monto_aplicado, previewDraft.moneda_p)}</span>
              </div>
              <table className="w-full text-[11px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5">CFDI</th>
                    <th className="py-1.5">Parc.</th>
                    <th className="py-1.5 text-right">Saldo Ant.</th>
                    <th className="py-1.5 text-right">Pagado</th>
                    <th className="py-1.5 text-right">Insoluto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {previewDraft.doctos_relacionados.map((d, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 font-bold">{d.serie}-{d.folio}</td>
                      <td className="py-1.5">#{d.num_parcialidad}</td>
                      <td className="py-1.5 text-right">{fmtMoney(d.imp_saldo_ant, d.moneda_dr)}</td>
                      <td className="py-1.5 text-right font-black text-emerald-800">{fmtMoney(d.imp_pagado, d.moneda_dr)}</td>
                      <td className="py-1.5 text-right font-black text-amber-900">{fmtMoney(d.imp_saldo_insoluto, d.moneda_dr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
