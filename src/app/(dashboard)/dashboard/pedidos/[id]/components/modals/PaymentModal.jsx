'use client';
import React from 'react';
import { X, CreditCard, Loader2, DollarSign, Upload, FileText, Trash2, AlertTriangle, RefreshCw } from 'lucide-react';

export default function PaymentModal({
  showPaymentModal,
  closePaymentModal,
  paymentForm,
  setPaymentForm,
  paymentFile,
  handleSelectPaymentFile,
  handleRegisterPayment,
  pendingDirectPayment,
  handleDiscardPendingPayment,
  actionLoading,
  balance
}) {
  if (!showPaymentModal) return null;
  const isLockedPending = Boolean(pendingDirectPayment);
  const lockedReceiptName = pendingDirectPayment?.receiptName || (pendingDirectPayment?.args?.p_receipt_url ? 'Comprobante privado ya cargado' : null);

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-100 animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5 text-emerald-600">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">Registrar Pago / Abono</h3>
              <p className="text-[10px] text-slate-500 font-semibold">
                Saldo pendiente: ${balance > 0 ? balance.toLocaleString('es-MX', { minimumFractionDigits: 2 }) : '0.00'}
              </p>
            </div>
          </div>
          <button
            onClick={closePaymentModal}
            disabled={actionLoading === 'payment'}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isLockedPending && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Cobro pendiente de confirmación</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              La solicitud anterior (<code className="font-mono">{String(pendingDirectPayment.requestId).slice(0, 8)}</code>) quedó con respuesta incierta. Los datos están bloqueados para verificar primero en el servidor o reintentar con el mismo folio sin riesgo de duplicar el cobro.
            </p>
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Monto ($ MXN) <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-extrabold text-sm">$</span>
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                disabled={isLockedPending || actionLoading === 'payment'}
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                className="w-full text-sm font-black pl-8 pr-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Forma de Pago
              </label>
              <select
                disabled={isLockedPending || actionLoading === 'payment'}
                value={paymentForm.payment_method}
                onChange={(e) => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
                className="w-full text-xs font-semibold px-3 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-slate-800 bg-slate-50/50 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="transferencia">Transferencia SPEI</option>
                <option value="deposito">Depósito Bancario</option>
                <option value="efectivo">Efectivo</option>
                <option value="cheque">Cheque</option>
                <option value="tarjeta">Tarjeta Crédito/Débito</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Fecha de Pago
              </label>
              <input
                type="date"
                disabled={isLockedPending || actionLoading === 'payment'}
                value={paymentForm.payment_date}
                onChange={(e) => setPaymentForm({ ...paymentForm, payment_date: e.target.value })}
                className="w-full text-xs font-semibold px-3 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-slate-800 bg-slate-50/50 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Folio de Referencia / Rastreo
            </label>
            <input
              type="text"
              disabled={isLockedPending || actionLoading === 'payment'}
              placeholder="Ej: 123456789 o Num. Operación SPEI"
              value={paymentForm.reference}
              onChange={(e) => setPaymentForm({ ...paymentForm, reference: e.target.value })}
              className="w-full text-xs font-semibold px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Notas adicionales
            </label>
            <input
              type="text"
              disabled={isLockedPending || actionLoading === 'payment'}
              placeholder="Comprobante verificado en Banorte/Monex, etc."
              value={paymentForm.notes}
              onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
              className="w-full text-xs font-medium px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Comprobante de Pago <span className="text-slate-400 font-normal normal-case">(opcional)</span>
            </label>
            {isLockedPending ? (
              <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600 flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="truncate">{lockedReceiptName || 'Sin comprobante adjunto'}</span>
              </div>
            ) : paymentFile ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">{paymentFile.name}</p>
                    <p className="text-[10px] text-slate-500">
                      {(paymentFile.size / 1024).toFixed(0)} KB · resguardo privado
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectPaymentFile(null)}
                  disabled={actionLoading === 'payment'}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                  title="Quitar comprobante"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 hover:border-emerald-400 hover:bg-emerald-50/30 text-xs font-semibold text-slate-600 cursor-pointer transition-colors">
                <Upload className="w-4 h-4 text-emerald-600" />
                <span>Adjuntar PDF o imagen (máx. 10 MB)</span>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  className="hidden"
                  disabled={actionLoading === 'payment'}
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    handleSelectPaymentFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>

          {paymentForm.payment_method === 'efectivo' && (
            <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              Este cobro en efectivo generará automáticamente su entrada aprobada en Caja.
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 flex-wrap">
          {isLockedPending ? (
            <button
              type="button"
              onClick={handleDiscardPendingPayment}
              disabled={actionLoading === 'payment'}
              className="px-3 py-2 text-[11px] font-bold text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors disabled:opacity-50"
            >
              Descartar y capturar nuevo
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2.5">
            <button
              onClick={closePaymentModal}
              disabled={actionLoading === 'payment'}
              className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-50"
            >
              {isLockedPending ? 'Cerrar' : 'Cancelar'}
            </button>
            <button
              onClick={handleRegisterPayment}
              disabled={actionLoading === 'payment'}
              className={`px-5 py-2.5 text-white font-extrabold text-xs rounded-xl shadow-lg flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 ${
                isLockedPending
                  ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-500/20'
                  : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/20 active:scale-95'
              }`}
            >
              {actionLoading === 'payment' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isLockedPending ? (
                <RefreshCw className="w-4 h-4" />
              ) : (
                <DollarSign className="w-4 h-4" />
              )}
              <span>{isLockedPending ? 'Verificar / Reintentar' : 'Registrar Pago'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
