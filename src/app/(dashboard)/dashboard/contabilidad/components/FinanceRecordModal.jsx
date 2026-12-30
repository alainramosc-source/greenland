'use client';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Loader2, Check, AlertTriangle, RefreshCw } from 'lucide-react';
import {
  buildFinanceRecordPayload,
  FINANCE_KIND_LABELS,
  getInitialOpenPeriodDay,
} from '@/lib/accounting-phase1.mjs';

export default function FinanceRecordModal({
  open,
  kind,
  initialPrefill = {},
  banks = [],
  activeBanks = [],
  openPeriods = [],
  openInvoices = [],
  pendingCapture = null,
  onClose,
  onSubmit,
}) {
  const requestIdRef = useRef(null);

  const [day, setDay] = useState('');
  const [form, setForm] = useState({});
  const [allocMap, setAllocMap] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const isLockedPending = Boolean(pendingCapture);
  const effectiveKind = isLockedPending ? pendingCapture.args.p_kind : kind;

  const activeMxnBanks = useMemo(
    () => activeBanks.filter((b) => b.currency === 'MXN'),
    [activeBanks]
  );
  const activeUsdBanks = useMemo(
    () => activeBanks.filter((b) => b.currency === 'USD'),
    [activeBanks]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);

    if (pendingCapture) {
      // Recover exact persisted requestId and 4 arguments — NEVER mint a new UUID while uncertain!
      requestIdRef.current = pendingCapture.requestId;
      const d = pendingCapture.args.p_data || {};
      setDay(pendingCapture.args.p_day || '');
      setForm({
        reference: d.reference || '',
        supplier: d.supplier || '',
        folio: d.folio || '',
        currency: d.currency || 'USD',
        amount: d.amount !== undefined ? String(d.amount) : '',
        base_rate: d.base_rate !== undefined ? String(d.base_rate) : '',
        due_date: d.due_date || '',
        bank: d.bank || '',
        source_bank: d.source_bank || '',
        target_bank: d.target_bank || '',
        concept: d.concept || '',
        rate: d.rate !== undefined ? String(d.rate) : '',
        usd: d.usd !== undefined ? String(d.usd) : '',
        fee_mxn: d.fee_mxn !== undefined ? String(d.fee_mxn) : '0',
        agency: d.agency || '',
        case_ref: d.case_ref || '',
      });
      if (Array.isArray(d.allocations)) {
        setAllocMap(
          Object.fromEntries(d.allocations.map((a) => [a.invoice_id, String(a.amount)]))
        );
      } else {
        setAllocMap({});
      }
      return;
    }

    if (!kind) return;
    requestIdRef.current = crypto.randomUUID();
    setDay(getInitialOpenPeriodDay(openPeriods));

    const defaultPaymentBank = initialPrefill.bank || activeBanks[0]?.code || '';
    const defaultMxnBank = initialPrefill.bank || activeMxnBanks[0]?.code || '';
    const defaultUsdBank = activeUsdBanks[0]?.code || '';

    setForm({
      reference: '',
      supplier: initialPrefill.supplier || '',
      folio: '',
      currency: initialPrefill.currency || 'USD',
      amount: initialPrefill.amount || '',
      base_rate: '',
      due_date: '',
      bank: kind === 'payment' ? defaultPaymentBank : defaultMxnBank,
      source_bank: defaultMxnBank,
      target_bank: defaultUsdBank,
      concept: initialPrefill.concept || '',
      rate: '',
      usd: '',
      fee_mxn: '0',
      agency: initialPrefill.agency || '',
      case_ref: initialPrefill.case_ref || '',
    });

    if (kind === 'payment' && initialPrefill.preselectedInvoiceId) {
      setAllocMap({
        [initialPrefill.preselectedInvoiceId]: initialPrefill.amount || '',
      });
    } else {
      setAllocMap({});
    }
  }, [open, kind, initialPrefill, pendingCapture, openPeriods, activeBanks, activeMxnBanks, activeUsdBanks]);

  const selectedPaymentBank = useMemo(
    () => banks.find((b) => b.code === form.bank) || null,
    [banks, form.bank]
  );

  const matchingInvoices = useMemo(() => {
    if (effectiveKind !== 'payment' || !selectedPaymentBank) return [];
    const currency = selectedPaymentBank.currency;
    const sup = String(form.supplier || '').trim().toLowerCase();
    return openInvoices.filter((inv) => {
      if (inv.currency !== currency) return false;
      if (sup && String(inv.supplier || '').trim().toLowerCase() !== sup) return false;
      return true;
    });
  }, [effectiveKind, selectedPaymentBank, form.supplier, openInvoices]);

  const fxPreview = useMemo(() => {
    if (effectiveKind !== 'fx_purchase') return null;
    const mxn = Number(form.amount);
    const usd = Number(form.usd);
    const fee = Number(form.fee_mxn || 0);
    if (!Number.isFinite(mxn) || !Number.isFinite(usd) || mxn <= 0 || usd <= 0) return null;
    return {
      spot: mxn / usd,
      totalChargeMxn: mxn + (Number.isFinite(fee) && fee >= 0 ? fee : 0),
    };
  }, [effectiveKind, form.amount, form.usd, form.fee_mxn]);

  if (!open || !effectiveKind) return null;

  const noOpenPeriods = openPeriods.length === 0 && !isLockedPending;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || noOpenPeriods) return;
    setError(null);

    let argsToSend;
    if (isLockedPending) {
      // Strictly replay EXACT persisted arguments & UUID
      argsToSend = pendingCapture.args;
    } else {
      const allocations = Object.entries(allocMap)
        .filter(([, amt]) => Number(amt) > 0)
        .map(([invoice_id, amt]) => ({ invoice_id, amount: amt }));

      const built = buildFinanceRecordPayload({
        requestId: requestIdRef.current,
        kind: effectiveKind,
        day,
        form: { ...form, allocations },
        banks,
      });

      if (!built.valid) {
        setError(built.error);
        return;
      }
      argsToSend = built.args;
    }

    setSubmitting(true);
    try {
      const res = await onSubmit(argsToSend);
      if (res.ok) {
        if (res.recovered) {
          alert('La operación pendiente sí quedó registrada en el servidor. Se actualizó la vista sin duplicarla.');
        }
        onClose();
      } else {
        setError(res.error || 'No se pudo completar el registro.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4 border border-slate-100 my-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-black text-slate-900">
              {FINANCE_KIND_LABELS[effectiveKind] || 'Registrar Operación'}
            </h3>
            <p className="text-[11px] text-slate-500">
              Captura inmutable con evento contable · Folio{' '}
              <code className="font-mono text-[10px]">{String(requestIdRef.current || '').slice(0, 8)}</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer border-none bg-transparent"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isLockedPending && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-1">
            <div className="font-extrabold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Captura pendiente de confirmación en el servidor</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Los cuatro argumentos y el folio permanecen bloqueados para verificar con <code>finance_request_status</code> o reintentar exactamente la misma operación sin duplicarla.
            </p>
          </div>
        )}

        {noOpenPeriods && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold">
            No hay periodos abiertos configurados. Solicita a Dirección abrir un ejercicio o mes antes de capturar.
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {/* Date + Reference */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Fecha Efectiva (Periodo Abierto) *
              </label>
              <input
                type="date"
                required
                disabled={isLockedPending || submitting || noOpenPeriods}
                value={day}
                onChange={(e) => setDay(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-800 disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Referencia / Soporte *
              </label>
              <input
                type="text"
                required
                disabled={isLockedPending || submitting}
                placeholder="Ej: SPEI-001 / BL-1 / SWIFT"
                value={form.reference || ''}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-800 disabled:bg-slate-100"
              />
            </div>
          </div>

          {/* INVOICE */}
          {effectiveKind === 'invoice' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Proveedor *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isLockedPending || submitting}
                    placeholder="Nombre del proveedor"
                    value={form.supplier || ''}
                    onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Folio Factura *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isLockedPending || submitting}
                    placeholder="Ej: CI-001 / F-100"
                    value={form.folio || ''}
                    onChange={(e) => setForm({ ...form, folio: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Moneda *
                  </label>
                  <select
                    disabled={isLockedPending || submitting}
                    value={form.currency || 'USD'}
                    onChange={(e) => setForm({ ...form, currency: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white disabled:bg-slate-100"
                  >
                    <option value="USD">USD</option>
                    <option value="MXN">MXN</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Importe *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    disabled={isLockedPending || submitting}
                    value={form.amount || ''}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    TC Base {form.currency === 'USD' ? '*' : '(MXN=1)'}
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    disabled={isLockedPending || submitting || form.currency === 'MXN'}
                    value={form.currency === 'MXN' ? '1' : form.base_rate || ''}
                    onChange={(e) => setForm({ ...form, base_rate: e.target.value })}
                    placeholder="MXN por USD"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Fecha de Vencimiento (opcional)
                </label>
                <input
                  type="date"
                  disabled={isLockedPending || submitting}
                  value={form.due_date || ''}
                  onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 disabled:bg-slate-100"
                />
              </div>
            </>
          )}

          {/* PAYMENT */}
          {effectiveKind === 'payment' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Cuenta Bancaria Activa *
                  </label>
                  <select
                    required
                    disabled={isLockedPending || submitting}
                    value={form.bank || ''}
                    onChange={(e) => {
                      setForm({ ...form, bank: e.target.value });
                      setAllocMap({});
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white disabled:bg-slate-100"
                  >
                    <option value="">Selecciona cuenta...</option>
                    {activeBanks.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.label} ({b.currency})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Importe ({selectedPaymentBank?.currency || '—'}) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    disabled={isLockedPending || submitting}
                    value={form.amount || ''}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Beneficiario / Proveedor *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isLockedPending || submitting}
                    placeholder="Nombre del beneficiario"
                    value={form.supplier || ''}
                    onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Concepto *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isLockedPending || submitting}
                    placeholder="Descripción del pago"
                    value={form.concept || ''}
                    onChange={(e) => setForm({ ...form, concept: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold disabled:bg-slate-100"
                  />
                </div>
              </div>

              {selectedPaymentBank?.currency === 'USD' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Tipo de Cambio del Pago (MXN/USD) *
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    disabled={isLockedPending || submitting}
                    placeholder="MXN por USD"
                    value={form.rate || ''}
                    onChange={(e) => setForm({ ...form, rate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono disabled:bg-slate-100"
                  />
                </div>
              )}

              {matchingInvoices.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 block">
                    Aplicar a Facturas Vivas (Opcional · suma debe igualar pago)
                  </span>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {matchingInvoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-slate-800">{inv.folio}</span>
                          <span className="text-[10px] text-slate-500 ml-1.5">
                            {inv.supplier} · Saldo: ${Number(inv.outstanding).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          disabled={isLockedPending || submitting}
                          value={allocMap[inv.id] ?? ''}
                          onChange={(e) =>
                            setAllocMap((prev) => ({ ...prev, [inv.id]: e.target.value }))
                          }
                          className="w-28 px-2 py-1 text-right font-bold rounded-lg border border-slate-200 disabled:bg-slate-100"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* FX PURCHASE (dynamic source_bank MXN + target_bank USD) */}
          {effectiveKind === 'fx_purchase' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Cuenta Origen (MXN Activa) *
                  </label>
                  <select
                    required
                    disabled={isLockedPending || submitting}
                    value={form.source_bank || ''}
                    onChange={(e) => setForm({ ...form, source_bank: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white disabled:bg-slate-100"
                  >
                    <option value="">Selecciona origen MXN...</option>
                    {activeMxnBanks.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.label} ({b.bank_name})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Cuenta Destino (USD Activa) *
                  </label>
                  <select
                    required
                    disabled={isLockedPending || submitting}
                    value={form.target_bank || ''}
                    onChange={(e) => setForm({ ...form, target_bank: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white disabled:bg-slate-100"
                  >
                    <option value="">Selecciona destino USD...</option>
                    {activeUsdBanks.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.label} ({b.bank_name})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    MXN (Antes Com.) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    disabled={isLockedPending || submitting}
                    value={form.amount || ''}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    USD Recibidos *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    disabled={isLockedPending || submitting}
                    value={form.usd || ''}
                    onChange={(e) => setForm({ ...form, usd: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black text-emerald-700 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Comisión MXN
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={isLockedPending || submitting}
                    value={form.fee_mxn ?? '0'}
                    onChange={(e) => setForm({ ...form, fee_mxn: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 disabled:bg-slate-100"
                  />
                </div>
              </div>

              {fxPreview && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
                  <span>
                    TC Spot: <strong className="font-mono">{fxPreview.spot.toFixed(4)}</strong>
                  </span>
                  <span>
                    Cargo Origen MXN:{' '}
                    <strong>
                      ${fxPreview.totalChargeMxn.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </strong>
                  </span>
                </div>
              )}
            </>
          )}

          {/* CUSTOMS AGENCY (dynamic agency + case_ref + MXN bank) */}
          {(effectiveKind === 'bsl_advance' ||
            effectiveKind === 'bsl_apply' ||
            effectiveKind === 'bsl_refund') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Agencia Aduanal *
                </label>
                <input
                  type="text"
                  required
                  disabled={isLockedPending || submitting}
                  placeholder="Nombre de la agencia"
                  value={form.agency || ''}
                  onChange={(e) => setForm({ ...form, agency: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Referencia Expediente *
                </label>
                <input
                  type="text"
                  required
                  disabled={isLockedPending || submitting}
                  placeholder="Ej: MZ27-01"
                  value={form.case_ref || ''}
                  onChange={(e) => setForm({ ...form, case_ref: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold uppercase disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Importe MXN *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  disabled={isLockedPending || submitting}
                  value={form.amount || ''}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-black disabled:bg-slate-100"
                />
              </div>
              {effectiveKind !== 'bsl_apply' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Cuenta Bancaria MXN *
                  </label>
                  <select
                    required
                    disabled={isLockedPending || submitting}
                    value={form.bank || ''}
                    onChange={(e) => setForm({ ...form, bank: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white disabled:bg-slate-100"
                  >
                    <option value="">Selecciona cuenta MXN...</option>
                    {activeMxnBanks.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.label} ({b.bank_name})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer border-none bg-transparent"
            >
              {isLockedPending ? 'Cerrar' : 'Cancelar'}
            </button>
            <button
              type="submit"
              disabled={submitting || noOpenPeriods}
              className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-white font-extrabold text-xs cursor-pointer border-none shadow-md disabled:opacity-50 ${
                isLockedPending
                  ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-500/20'
                  : 'bg-[#6a9a04] hover:bg-[#5a8403] shadow-[#6a9a04]/20'
              }`}
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isLockedPending ? (
                <RefreshCw className="w-4 h-4" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>{isLockedPending ? 'Verificar / Reintentar' : 'Guardar Operación'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
