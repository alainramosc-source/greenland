'use client';
import React, { useState, useMemo } from 'react';
import {
  Calendar,
  Lock,
  Unlock,
  Search,
  BookOpen,
  Building2,
  Plus,
  Pencil,
  Link2,
  Loader2,
  AlertTriangle,
  Check,
  X,
} from 'lucide-react';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function formatMonthLabel(monthStart) {
  if (!monthStart) return '—';
  const parts = String(monthStart).split('-');
  const y = parts[0];
  const m = Number(parts[1]) - 1;
  return `${MONTH_NAMES[m] || parts[1]} ${y}`;
}

export default function CatalogoPeriodosTab({
  organization = null,
  accounts = [],
  mappings = [],
  periods = [],
  canCapture = false,
  canApprove = false,
  onSetup,
}) {
  const [search, setSearch] = useState('');
  const [busyAction, setBusyAction] = useState(null);
  const [feedbackErr, setFeedbackErr] = useState(null);

  // Organization form
  const [orgForm, setOrgForm] = useState({
    company: organization?.company || '',
    label: organization?.label || '',
  });
  const [editingOrg, setEditingOrg] = useState(!organization);

  // Year / Month open form (approve only)
  const [newYear, setNewYear] = useState('');
  const [newMonth, setNewMonth] = useState('');

  // Account / Rename / Mapping modals
  const [acctModal, setAcctModal] = useState({ open: false, mode: 'account', form: {} });

  const mappingsByCode = useMemo(() => {
    const map = {};
    for (const m of mappings || []) {
      if (!map[m.code]) map[m.code] = [];
      map[m.code].push(m);
    }
    return map;
  }, [mappings]);

  const periodsByYear = useMemo(() => {
    const map = new Map();
    for (const p of periods || []) {
      const y = String(p.month_start || '').slice(0, 4) || 'Otro';
      if (!map.has(y)) map.set(y, []);
      map.get(y).push(p);
    }
    return Array.from(map.entries());
  }, [periods]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        String(a.code || '').toLowerCase().includes(q) ||
        String(a.label || '').toLowerCase().includes(q)
    );
  }, [accounts, search]);

  const runAction = async (key, action, data, onSuccess) => {
    setFeedbackErr(null);
    setBusyAction(key);
    try {
      const res = await onSetup(action, data);
      if (!res.ok) {
        setFeedbackErr(res.error);
      } else if (onSuccess) {
        onSuccess();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveOrg = async (e) => {
    e.preventDefault();
    const company = String(organization?.company || orgForm.company || '').trim().toUpperCase();
    const label = String(orgForm.label || '').trim();
    if (!company || !label) {
      setFeedbackErr('Captura RFC y razón social válidos.');
      return;
    }
    if (!organization) {
      const ok = confirm(
        `Confirma los datos fiscales antes del primer guardado:\n\nRFC: ${company}\nRazón social: ${label}\n\nEl RFC quedará fijo para esta instalación y después solo se podrá actualizar la razón social.`
      );
      if (!ok) return;
    }
    await runAction('org', 'organization', { company, label }, () => setEditingOrg(false));
  };

  const handleAddYear = async (e) => {
    e.preventDefault();
    const y = parseInt(newYear, 10);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) {
      setFeedbackErr('Ingresa un ejercicio válido (4 dígitos).');
      return;
    }
    await runAction('year', 'year', { year: y }, () => setNewYear(''));
  };

  const handleOpenSingleMonth = async (e) => {
    e.preventDefault();
    const clean = String(newMonth || '').trim();
    if (!/^\d{4}-\d{2}$/.test(clean)) {
      setFeedbackErr('Selecciona un mes válido (YYYY-MM).');
      return;
    }
    await runAction('open-month', 'open', { month_start: `${clean}-01` }, () => setNewMonth(''));
  };

  const handleTogglePeriod = async (p) => {
    const action = p.closed ? 'reopen' : 'close';
    const label = p.closed ? 'reabrir' : 'cerrar';
    if (!confirm(`¿Seguro que deseas ${label} el periodo ${formatMonthLabel(p.month_start)}?`)) {
      return;
    }
    await runAction(`period-${p.month_start}`, action, { month_start: p.month_start });
  };

  const handleAcctModalSubmit = async (e) => {
    e.preventDefault();
    const { mode, form } = acctModal;
    if (mode === 'account') {
      await runAction(
        'acct-modal',
        'account',
        {
          code: String(form.code || '').trim(),
          label: String(form.label || '').trim(),
          nature: form.nature || 'debit',
          postable: form.postable !== false,
        },
        () => setAcctModal({ open: false, mode: 'account', form: {} })
      );
    } else if (mode === 'rename') {
      await runAction(
        'acct-modal',
        'rename',
        {
          code: form.code,
          label: String(form.label || '').trim(),
        },
        () => setAcctModal({ open: false, mode: 'account', form: {} })
      );
    } else if (mode === 'mapping') {
      const payload = {
        code: form.code,
        sat_code: String(form.sat_code || '').trim(),
        edition: String(form.edition || '').trim(),
        valid_from: form.valid_from,
      };
      if (form.valid_until) payload.valid_until = form.valid_until;
      await runAction('acct-modal', 'mapping', payload, () =>
        setAcctModal({ open: false, mode: 'account', form: {} })
      );
    }
  };

  return (
    <div className="space-y-6">
      {feedbackErr && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{feedbackErr}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackErr(null)}
            className="text-rose-500 hover:text-rose-700 bg-transparent border-none cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Organization Setup */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#6a9a04]" />
            <h3 className="text-sm font-black text-slate-900">Empresa / Entidad Fiscal</h3>
          </div>
          {organization && canCapture && !editingOrg && (
            <button
              type="button"
              onClick={() => {
                setOrgForm({ company: organization.company, label: organization.label });
                setEditingOrg(true);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer border-none"
            >
              <Pencil className="w-3 h-3" /> Actualizar razón social
            </button>
          )}
        </div>

        {organization && !editingOrg ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">RFC</span>
              <span className="font-mono font-black text-sm text-slate-900">{organization.company}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Razón Social</span>
              <span className="font-bold text-sm text-slate-900">{organization.label}</span>
            </div>
          </div>
        ) : canCapture ? (
          <form onSubmit={handleSaveOrg} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                RFC {organization ? '(Fijo)' : '*'}
              </label>
              <input
                type="text"
                required
                disabled={Boolean(organization) || busyAction === 'org'}
                placeholder="Ej: XAXX010101000"
                value={organization ? organization.company : orgForm.company}
                onChange={(e) => setOrgForm((f) => ({ ...f, company: e.target.value.toUpperCase() }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold uppercase disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Razón Social *
              </label>
              <input
                type="text"
                required
                disabled={busyAction === 'org'}
                placeholder="Nombre legal de la empresa"
                value={orgForm.label}
                onChange={(e) => setOrgForm((f) => ({ ...f, label: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
              />
            </div>
            <div className="flex items-center gap-2">
              {organization && (
                <button
                  type="button"
                  onClick={() => setEditingOrg(false)}
                  className="px-3 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold cursor-pointer border-none"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={busyAction === 'org'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold cursor-pointer border-none disabled:opacity-50"
              >
                {busyAction === 'org' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Guardar Empresa</span>
              </button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-slate-500">Empresa pendiente de configuración inicial.</p>
        )}
      </div>

      {/* 2. Periods & Fiscal Years (Administered exclusively by Dirección approve=true) */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#6a9a04]" />
            <div>
              <h3 className="text-sm font-black text-slate-900">Ejercicios y Periodos ({periods.length})</h3>
              <p className="text-[11px] text-slate-500">
                Solo Dirección puede abrir ejercicios/periodos, cerrar meses o reabrirlos.
              </p>
            </div>
          </div>

          {canApprove && organization && (
            <div className="flex items-center gap-2 flex-wrap">
              <form onSubmit={handleAddYear} className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={2000}
                  max={2100}
                  placeholder="Año (ej. 2027)"
                  value={newYear}
                  onChange={(e) => setNewYear(e.target.value)}
                  className="w-32 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'year'}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer border-none disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" /> Abrir año
                </button>
              </form>

              <form onSubmit={handleOpenSingleMonth} className="flex items-center gap-1.5">
                <input
                  type="month"
                  value={newMonth}
                  onChange={(e) => setNewMonth(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'open-month'}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs border border-slate-200 cursor-pointer disabled:opacity-50"
                >
                  Abrir mes
                </button>
              </form>
            </div>
          )}
        </div>

        {periodsByYear.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
            No hay periodos creados aún. {canApprove ? 'Usa «Abrir año» para crear los 12 meses de un ejercicio.' : 'Solicita a Dirección abrir el ejercicio contable.'}
          </div>
        ) : (
          <div className="space-y-4">
            {periodsByYear.map(([yr, list]) => (
              <div key={yr} className="space-y-2">
                <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                  Ejercicio {yr}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                  {list.map((p) => (
                    <div
                      key={p.month_start}
                      className={`rounded-xl p-3 border text-xs flex flex-col justify-between gap-2 ${
                        p.closed
                          ? 'bg-slate-100 border-slate-200 text-slate-500'
                          : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      <div>
                        <span className="font-extrabold block">{formatMonthLabel(p.month_start)}</span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider mt-0.5">
                          {p.closed ? (
                            <>
                              <Lock className="w-3 h-3 text-slate-400" /> Cerrado
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3 h-3 text-emerald-600" /> Abierto
                            </>
                          )}
                        </span>
                      </div>
                      {canApprove && (
                        <button
                          type="button"
                          disabled={busyAction === `period-${p.month_start}`}
                          onClick={() => handleTogglePeriod(p)}
                          className="w-full py-1 rounded-lg text-[10px] font-bold bg-white/80 hover:bg-white border border-slate-200 text-slate-700 cursor-pointer disabled:opacity-50"
                        >
                          {p.closed ? 'Reabrir' : 'Cerrar'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Dynamic Chart of Accounts + SAT Mappings */}
      <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#6a9a04]" />
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Catálogo Contable y Mapeo SAT ({accounts.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Catálogo configurable por empresa con vigencias de código agrupador SAT.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar cuenta o código..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
              />
            </div>

            {canCapture && organization && (
              <button
                type="button"
                onClick={() =>
                  setAcctModal({
                    open: true,
                    mode: 'account',
                    form: { code: '', label: '', nature: 'debit', postable: true },
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs cursor-pointer border-none shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" /> Nueva Cuenta
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-4">Código</th>
                <th className="py-2.5 px-4">Nombre</th>
                <th className="py-2.5 px-4">Naturaleza</th>
                <th className="py-2.5 px-4 text-center">Imputable</th>
                <th className="py-2.5 px-4">Mapeo SAT</th>
                {canCapture && <th className="py-2.5 px-4 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={canCapture ? 6 : 5} className="py-10 text-center text-slate-400">
                    {accounts.length === 0
                      ? 'Aún no hay cuentas en el catálogo. Crea tu primera cuenta con «Nueva Cuenta».'
                      : 'Sin coincidencias para esa búsqueda.'}
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const acctMaps = mappingsByCode[acc.code] || [];
                  return (
                    <tr key={acc.code} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono font-black text-slate-900">{acc.code}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-800">{acc.label}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            acc.nature === 'debit'
                              ? 'bg-sky-50 text-sky-700'
                              : 'bg-purple-50 text-purple-700'
                          }`}
                        >
                          {acc.nature === 'debit' ? 'Deudora' : 'Acreedora'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-center font-bold text-emerald-700">
                        {acc.postable ? 'Sí' : 'Agrupadora'}
                      </td>
                      <td className="py-2.5 px-4">
                        {acctMaps.length === 0 ? (
                          <span className="text-slate-300">Sin mapeo</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {acctMaps.map((m) => (
                              <span
                                key={`${m.code}-${m.valid_from}`}
                                className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px]"
                              >
                                {m.sat_code} ({m.edition} · {m.valid_from}→{m.valid_until || '∞'})
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      {canCapture && (
                        <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setAcctModal({
                                open: true,
                                mode: 'rename',
                                form: { code: acc.code, label: acc.label },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] cursor-pointer border-none"
                          >
                            <Pencil className="w-3 h-3" /> Renombrar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAcctModal({
                                open: true,
                                mode: 'mapping',
                                form: {
                                  code: acc.code,
                                  sat_code: '',
                                  edition: '',
                                  valid_from: '',
                                  valid_until: '',
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[10px] cursor-pointer border border-emerald-200"
                          >
                            <Link2 className="w-3 h-3" /> SAT
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Account / Rename / SAT Mapping Modal */}
      {acctModal.open && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-100">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">
                {acctModal.mode === 'account'
                  ? 'Nueva Cuenta Contable'
                  : acctModal.mode === 'rename'
                  ? `Renombrar Cuenta ${acctModal.form.code}`
                  : `Mapeo SAT · Cuenta ${acctModal.form.code}`}
              </h3>
              <button
                type="button"
                onClick={() => setAcctModal({ open: false, mode: 'account', form: {} })}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 bg-transparent border-none cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAcctModalSubmit} className="space-y-3 text-xs">
              {acctModal.mode === 'account' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        Código *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ej: 1102"
                        value={acctModal.form.code || ''}
                        onChange={(e) =>
                          setAcctModal((m) => ({ ...m, form: { ...m.form, code: e.target.value } }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        Naturaleza *
                      </label>
                      <select
                        value={acctModal.form.nature || 'debit'}
                        onChange={(e) =>
                          setAcctModal((m) => ({ ...m, form: { ...m.form, nature: e.target.value } }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                      >
                        <option value="debit">Deudora</option>
                        <option value="credit">Acreedora</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Nombre de la Cuenta *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: Bancos Nacionales"
                      value={acctModal.form.label || ''}
                      onChange={(e) =>
                        setAcctModal((m) => ({ ...m, form: { ...m.form, label: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acctModal.form.postable !== false}
                      onChange={(e) =>
                        setAcctModal((m) => ({ ...m, form: { ...m.form, postable: e.target.checked } }))
                      }
                    />
                    Cuenta imputable (permite movimientos y vínculo bancario)
                  </label>
                </>
              )}

              {acctModal.mode === 'rename' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Nuevo Nombre *
                  </label>
                  <input
                    type="text"
                    required
                    value={acctModal.form.label || ''}
                    onChange={(e) =>
                      setAcctModal((m) => ({ ...m, form: { ...m.form, label: e.target.value } }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                  />
                </div>
              )}

              {acctModal.mode === 'mapping' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        Código Agrupador SAT *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ej: 102.01"
                        value={acctModal.form.sat_code || ''}
                        onChange={(e) =>
                          setAcctModal((m) => ({ ...m, form: { ...m.form, sat_code: e.target.value } }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        Edición / Anexo *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ej: Anexo24-RMF"
                        value={acctModal.form.edition || ''}
                        onChange={(e) =>
                          setAcctModal((m) => ({ ...m, form: { ...m.form, edition: e.target.value } }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        Vigente Desde *
                      </label>
                      <input
                        type="date"
                        required
                        value={acctModal.form.valid_from || ''}
                        onChange={(e) =>
                          setAcctModal((m) => ({ ...m, form: { ...m.form, valid_from: e.target.value } }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        Vigente Hasta (opcional)
                      </label>
                      <input
                        type="date"
                        value={acctModal.form.valid_until || ''}
                        onChange={(e) =>
                          setAcctModal((m) => ({ ...m, form: { ...m.form, valid_until: e.target.value } }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAcctModal({ open: false, mode: 'account', form: {} })}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 bg-transparent border-none cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'acct-modal'}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs cursor-pointer border-none disabled:opacity-50"
                >
                  {busyAction === 'acct-modal' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
