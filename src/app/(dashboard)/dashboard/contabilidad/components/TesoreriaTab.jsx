'use client';
import React, { useState, useMemo } from 'react';
import {
  Landmark,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  RefreshCw,
  Info,
  Pencil,
  Power,
  X,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import {
  FINANCE_KIND_LABELS,
  buildBankSavePayload,
} from '@/lib/accounting-phase1.mjs';

const fmtCurr = (amount, currency = 'MXN') => {
  const n = Number(amount || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
};

export default function TesoreriaTab({
  banks = [],
  banksByCode = {},
  accounts = [],
  groupedTransactions = [],
  canCapture = false,
  hasOrganization = false,
  hasOpenPeriods = false,
  onOpenCapture,
  onSaveBank,
}) {
  const [showInactive, setShowInactive] = useState(false);
  const [bankModal, setBankModal] = useState({ open: false, mode: 'create', form: {} });
  const [savingBank, setSavingBank] = useState(false);
  const [bankError, setBankError] = useState(null);

  const visibleBanks = useMemo(
    () => (showInactive ? banks : banks.filter((b) => b.is_active)),
    [banks, showInactive]
  );

  const usedAccountCodes = useMemo(
    () => new Set(banks.map((b) => b.account_code)),
    [banks]
  );

  const eligibleDebitAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.postable && a.nature === 'debit' && !usedAccountCodes.has(a.code)
      ),
    [accounts, usedAccountCodes]
  );

  const activeMxnCount = banks.filter((b) => b.is_active && b.currency === 'MXN').length;
  const activeUsdCount = banks.filter((b) => b.is_active && b.currency === 'USD').length;

  const openCreateBank = () => {
    setBankError(null);
    setBankModal({
      open: true,
      mode: 'create',
      form: {
        code: '',
        label: '',
        bank_name: '',
        currency: 'MXN',
        account_code: eligibleDebitAccounts[0]?.code || '',
        account_number_last4: '',
        clabe: '',
      },
    });
  };

  const openEditBank = (b) => {
    setBankError(null);
    setBankModal({
      open: true,
      mode: 'edit',
      form: {
        code: b.code,
        label: b.label,
        bank_name: b.bank_name,
        account_number_last4: b.account_number_last4 || '',
        clabe: '',
        has_clabe: b.has_clabe,
        clabe_last4: b.clabe_last4,
        clearClabe: false,
      },
    });
  };

  const handleBankSubmit = async (e) => {
    e.preventDefault();
    setBankError(null);
    const built = buildBankSavePayload({ action: bankModal.mode, form: bankModal.form });
    if (!built.valid) {
      setBankError(built.error);
      return;
    }
    setSavingBank(true);
    try {
      const res = await onSaveBank(built.args.p_action, built.args.p_data);
      if (res.ok) {
        setBankModal({ open: false, mode: 'create', form: {} });
      } else {
        setBankError(res.error);
      }
    } finally {
      setSavingBank(false);
    }
  };

  const handleToggleActive = async (b) => {
    const action = b.is_active ? 'deactivate' : 'activate';
    const label = b.is_active ? 'desactivar' : 'activar';
    if (!confirm(`¿Seguro que deseas ${label} la cuenta "${b.label}"? El historial se conserva intacto.`)) {
      return;
    }
    const res = await onSaveBank(action, { code: b.code });
    if (!res.ok) alert(res.error);
  };

  return (
    <div className="space-y-6">
      {/* Header Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-slate-900">Cuentas Bancarias y Movimientos Capturados</h2>
          <p className="text-xs text-slate-500">
            Espejo operativo de egresos y compras de divisas. No realiza transferencias bancarias reales.
          </p>
        </div>
        {canCapture && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!hasOrganization}
              onClick={openCreateBank}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 font-extrabold text-xs border border-slate-200 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Landmark className="w-3.5 h-3.5 text-[#6a9a04]" />
              <span>Nueva Cuenta Bancaria</span>
            </button>
            <button
              type="button"
              disabled={!hasOpenPeriods || activeMxnCount + activeUsdCount === 0}
              onClick={() => onOpenCapture('payment')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs shadow-md shadow-[#6a9a04]/20 cursor-pointer border-none transition-all disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Registrar Pago Ejecutado</span>
            </button>
            <button
              type="button"
              disabled={!hasOpenPeriods || activeMxnCount === 0 || activeUsdCount === 0}
              onClick={() => onOpenCapture('fx_purchase')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs cursor-pointer border-none transition-all disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Compra de Dólares</span>
            </button>
          </div>
        )}
      </div>

      {/* Filter inactive toggle */}
      {banks.some((b) => !b.is_active) && (
        <div className="flex justify-end">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-slate-300"
            />
            Mostrar cuentas inactivas ({banks.filter((b) => !b.is_active).length})
          </label>
        </div>
      )}

      {/* Bank Cards */}
      {visibleBanks.length === 0 ? (
        <div className="bg-white/70 border border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-2">
          <Landmark className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">Aún no hay cuentas bancarias dadas de alta</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Crea primero al menos una cuenta contable deudora en Catálogo y después da de alta tus cuentas bancarias MXN o USD desde el botón «Nueva Cuenta Bancaria».
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleBanks.map((b) => {
            const isUsd = b.currency === 'USD';
            return (
              <div
                key={b.code}
                className={`rounded-2xl p-5 border shadow-sm backdrop-blur-md space-y-3 ${
                  !b.is_active
                    ? 'bg-slate-100/80 border-slate-200 opacity-75'
                    : isUsd
                    ? 'bg-gradient-to-br from-emerald-50/90 to-white border-emerald-200'
                    : 'bg-white/80 border-slate-200/80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isUsd ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <Landmark className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-slate-900 truncate">{b.label}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {b.bank_name} · <span className="font-mono">{b.code}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        isUsd ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {b.currency}
                    </span>
                    {!b.is_active && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-600">
                        Inactiva
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>Mayor: <strong className="font-mono text-slate-700">{b.account_code}</strong></span>
                  {b.account_number_last4 && (
                    <span>Cta: <strong className="font-mono">••••{b.account_number_last4}</strong></span>
                  )}
                  {b.has_clabe && (
                    <span>CLABE: <strong className="font-mono">••••{b.clabe_last4}</strong></span>
                  )}
                </div>

                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Estado de Apertura
                    </span>
                    {b.opening_status === 'final' ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                        Apertura Definitiva{b.opening_date ? ` · ${b.opening_date}` : ''}
                      </span>
                    ) : b.opening_status === 'provisional' ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                        Apertura Provisional{b.opening_date ? ` · ${b.opening_date}` : ''}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">
                        Sin apertura
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 font-semibold">Saldo inicial</span>
                      <span className="font-mono font-bold text-slate-800">
                        {b.opening_balance !== null && b.opening_balance !== undefined
                          ? fmtCurr(b.opening_balance, b.currency)
                          : 'Sin apertura'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 font-semibold">
                        Movimiento neto{b.opening_date ? ` (desde ${b.opening_date})` : ''}
                      </span>
                      <span className="font-mono font-bold text-slate-800">
                        {fmtCurr(b.net_movement, b.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="pt-1.5 border-t border-slate-100/80 flex items-baseline justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      Saldo en Libros
                    </span>
                    <span className="text-lg font-black font-mono text-slate-900">
                      {b.book_balance !== null && b.book_balance !== undefined
                        ? fmtCurr(b.book_balance, b.currency)
                        : 'Sin apertura'}
                    </span>
                  </div>

                  <p className="text-[10px] text-slate-400">
                    El saldo en libros no implica conciliación bancaria.
                  </p>
                </div>

                {canCapture && (
                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => openEditBank(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer border-none"
                    >
                      <Pencil className="w-3 h-3" /> Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(b)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border-none ${
                        b.is_active
                          ? 'bg-rose-50 hover:bg-rose-100 text-rose-700'
                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      <Power className="w-3 h-3" /> {b.is_active ? 'Desactivar' : 'Activar'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Notice */}
      <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900">
        <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <span>
          Las compras de dólares muestran sus <strong>dos piernas agrupadas</strong> (cargo origen MXN + comisión y abono destino USD) bajo el mismo folio de solicitud.
        </span>
      </div>

      {/* Transactions Ledger */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Movimientos Bancarios Capturados ({groupedTransactions.length})
          </h3>
        </div>

        <div className="divide-y divide-slate-100">
          {groupedTransactions.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Aún no hay movimientos bancarios capturados.
            </div>
          ) : (
            groupedTransactions.map((tx) => {
              const ref = tx.body?.reference || '—';
              const subtitle =
                tx.body?.concept ||
                (tx.body?.case_ref
                  ? `${tx.body?.agency ? `${tx.body.agency} · ` : ''}Ref. aduanal: ${tx.body.case_ref}`
                  : null) ||
                (tx.kind === 'fx_purchase' ? 'Compra de divisas' : '');
              const who =
                tx.body?.supplier ||
                tx.body?.agency ||
                (tx.kind === 'fx_purchase' ? 'Operación Cambiaria' : 'Movimiento');

              return (
                <div
                  key={tx.request_id}
                  className="px-5 py-3.5 flex items-center justify-between flex-wrap gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-slate-900">{who}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px]">
                        {FINANCE_KIND_LABELS[tx.kind] || tx.kind}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">Ref: {ref}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {tx.day} {subtitle ? `· ${subtitle}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap">
                    {tx.legs.map((leg) => {
                      const isPositive = leg.amount > 0;
                      const bankLabel = banksByCode[leg.bank]?.label || leg.bank;
                      return (
                        <div
                          key={`${tx.request_id}-${leg.bank}`}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border ${
                            isPositive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {isPositive ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                          <span>{bankLabel}:</span>
                          <span>{fmtCurr(leg.amount, leg.currency)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Create / Edit Bank Modal */}
      {bankModal.open && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-100">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">
                {bankModal.mode === 'create' ? 'Nueva Cuenta Bancaria' : `Editar Cuenta ${bankModal.form.code}`}
              </h3>
              <button
                type="button"
                onClick={() => setBankModal({ open: false, mode: 'create', form: {} })}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 bg-transparent border-none cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {bankError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{bankError}</span>
              </div>
            )}

            <form onSubmit={handleBankSubmit} className="space-y-3 text-xs">
              {bankModal.mode === 'create' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Código Único *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: CTA-MXN-01"
                      value={bankModal.form.code || ''}
                      onChange={(e) =>
                        setBankModal((m) => ({ ...m, form: { ...m.form, code: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Moneda *
                    </label>
                    <select
                      value={bankModal.form.currency || 'MXN'}
                      onChange={(e) =>
                        setBankModal((m) => ({ ...m, form: { ...m.form, currency: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                    >
                      <option value="MXN">MXN</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Alias de Cuenta *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Operativa MXN"
                    value={bankModal.form.label || ''}
                    onChange={(e) =>
                      setBankModal((m) => ({ ...m, form: { ...m.form, label: e.target.value } }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Institución Bancaria *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Banco / Casa de Bolsa"
                    value={bankModal.form.bank_name || ''}
                    onChange={(e) =>
                      setBankModal((m) => ({ ...m, form: { ...m.form, bank_name: e.target.value } }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              </div>

              {bankModal.mode === 'create' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Cuenta Contable Vinculada (Deudora e Imputable) *
                  </label>
                  {eligibleDebitAccounts.length === 0 ? (
                    <p className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                      No hay cuentas contables deudoras disponibles. Da de alta una en la pestaña Catálogo y Configuración primero.
                    </p>
                  ) : (
                    <select
                      required
                      value={bankModal.form.account_code || ''}
                      onChange={(e) =>
                        setBankModal((m) => ({
                          ...m,
                          form: { ...m.form, account_code: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold bg-white"
                    >
                      <option value="">Selecciona una cuenta...</option>
                      {eligibleDebitAccounts.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.code} — {a.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Últimos 4 dígitos cuenta
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="Ej: 0042"
                    value={bankModal.form.account_number_last4 || ''}
                    onChange={(e) =>
                      setBankModal((m) => ({
                        ...m,
                        form: { ...m.form, account_number_last4: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    CLABE (18 dígitos)
                  </label>
                  <input
                    type="text"
                    maxLength={18}
                    disabled={bankModal.form.clearClabe}
                    placeholder={
                      bankModal.mode === 'edit' && bankModal.form.has_clabe
                        ? `Dejar vacío para conservar (••••${bankModal.form.clabe_last4})`
                        : '18 dígitos numéricos'
                    }
                    value={bankModal.form.clabe || ''}
                    onChange={(e) =>
                      setBankModal((m) => ({ ...m, form: { ...m.form, clabe: e.target.value } }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>

              {bankModal.mode === 'edit' && bankModal.form.has_clabe && (
                <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(bankModal.form.clearClabe)}
                    onChange={(e) =>
                      setBankModal((m) => ({
                        ...m,
                        form: { ...m.form, clearClabe: e.target.checked, clabe: '' },
                      }))
                    }
                  />
                  Eliminar CLABE almacenada (requiere conservar últimos 4 dígitos)
                </label>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBankModal({ open: false, mode: 'create', form: {} })}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 bg-transparent border-none cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingBank || (bankModal.mode === 'create' && eligibleDebitAccounts.length === 0)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs cursor-pointer border-none disabled:opacity-50"
                >
                  {savingBank && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar Cuenta</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
