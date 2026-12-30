'use client';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Calendar,
  Search,
  AlertTriangle,
  Info,
  Landmark,
  FileSpreadsheet,
  RefreshCw,
  Loader2,
  FlaskConical,
} from 'lucide-react';
import {
  getSeriesShortLabel,
  translateFxIssue,
  getTodayMonterreyIso,
  shiftIsoDay,
  validateFxHistoryRange,
  groupFxInvoicesBySupplier,
  linkFxTransactionsWithAllocations,
  summarizeFxPreview,
} from '@/lib/accounting-fx.mjs';

const fmtMoney = (val, currency = 'MXN') => {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
};

const fmtGain = (val) => {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} MXN`;
};

const fmtRate = (val, decimals = 4) => {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-MX', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const fmtTimestamp = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('es-MX', {
    timeZone: 'America/Monterrey',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function MultidivisaTab({
  openingState = { opening: null },
  banksByCode = {},
  allocations = [],
  onLoadFxObligations,
  onLoadFxHistory,
  onLoadFxPreview,
}) {
  const todayIso = useMemo(() => getTodayMonterreyIso(), []);
  const openingStarts = openingState?.opening?.starts || '';

  const [rpcPendingMigration, setRpcPendingMigration] = useState(false);

  // 1. Daily obligations lookup (SF60653)
  const [obligationDay, setObligationDay] = useState(() => todayIso);
  const [obligationRes, setObligationRes] = useState(null);
  const [loadingObligation, setLoadingObligation] = useState(false);
  const [obligationError, setObligationError] = useState(null);

  // 2. Historical Banxico table
  const [historyFrom, setHistoryFrom] = useState(() => shiftIsoDay(todayIso, -30));
  const [historyTo, setHistoryTo] = useState(() => todayIso);
  const [seriesFilter, setSeriesFilter] = useState('ALL');
  const [historyRows, setHistoryRows] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState(null);

  // 3. FX Preview / Closing Simulator
  const [previewDay, setPreviewDay] = useState(() =>
    openingStarts && openingStarts > todayIso ? openingStarts : todayIso
  );
  const [closeOptions, setCloseOptions] = useState([]);
  const [selectedCloseId, setSelectedCloseId] = useState('');
  const [previewData, setPreviewData] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewNotice, setPreviewNotice] = useState(null); // { type: 'info'|'error', text }

  // Sub-navigation inside Multidivisa
  const [subView, setSubView] = useState('simulador'); // 'simulador' | 'historico'

  const obligationSeq = React.useRef(0);
  const historySeq = React.useRef(0);
  const previewSeq = React.useRef(0);
  const fetchObligation = useCallback(
    async (day) => {
      const seq = ++obligationSeq.current;
      setObligationRes(null);
      setObligationError(null);
      if (!day || !onLoadFxObligations) return setLoadingObligation(false);
      setLoadingObligation(true);
      try {
        const res = await onLoadFxObligations(day);
        if (seq !== obligationSeq.current) return;
        if (res.rpcMissing) {
          setRpcPendingMigration(true);
          return;
        }
        if (!res.ok) {
          setObligationError(res.error);
          setObligationRes(null);
        } else {
          setRpcPendingMigration(false);
          setObligationRes(res.data);
        }
      } finally {
        if (seq === obligationSeq.current) setLoadingObligation(false);
      }
    },
    [onLoadFxObligations]
  );

  const fetchHistory = useCallback(
    async (from, to) => {
      const seq = ++historySeq.current;
      setHistoryRows([]);
      if (!onLoadFxHistory) return;
      const check = validateFxHistoryRange(from, to);
      if (!check.valid) {
        setHistoryError(check.error);
        return;
      }
      setLoadingHistory(true);
      setHistoryError(null);
      try {
        const res = await onLoadFxHistory(from, to);
        if (seq !== historySeq.current) return;
        if (res.rpcMissing) {
          setRpcPendingMigration(true);
          return;
        }
        if (!res.ok) {
          setHistoryError(res.error);
          setHistoryRows([]);
        } else {
          setRpcPendingMigration(false);
          setHistoryRows(res.data || []);
        }
      } finally {
        if (seq === historySeq.current) setLoadingHistory(false);
      }
    },
    [onLoadFxHistory]
  );

  const fetchCloseOptionsAndPreview = useCallback(
    async (day, explicitCloseId = '') => {
      const seq = ++previewSeq.current;
      setPreviewData(null);
      if (!explicitCloseId) setCloseOptions([]);
      if (!day || !onLoadFxPreview || !onLoadFxHistory) return setLoadingPreview(false);
      setLoadingPreview(true);
      setPreviewNotice(null);
      try {
        const [optsRes, prevRes] = await Promise.all([
          onLoadFxHistory(day, day),
          onLoadFxPreview(day, explicitCloseId ? Number(explicitCloseId) : null),
        ]);

        if (seq !== previewSeq.current) return;
        if (optsRes.rpcMissing || prevRes.rpcMissing) {
          setRpcPendingMigration(true);
          return;
        }
        setRpcPendingMigration(false);

        const dayOpts = optsRes.ok ? optsRes.data || [] : [];
        setCloseOptions(dayOpts);

        if (!prevRes.ok) {
          setPreviewData(null);
          setPreviewNotice({
            type: prevRes.missingOpening ? 'info' : 'error',
            text: prevRes.missingOpening
              ? 'Aún no hay una apertura guardada igual o anterior a la fecha seleccionada. Guarda un borrador provisional en Apertura Contable o elige una fecha a partir del inicio de apertura.'
              : prevRes.error,
          });
        } else {
          setPreviewData(prevRes.data);
        }
      } finally {
        if (seq === previewSeq.current) setLoadingPreview(false);
      }
    },
    [onLoadFxHistory, onLoadFxPreview]
  );

  // Initial load on mount
  useEffect(() => {
    fetchObligation(obligationDay);
    fetchHistory(historyFrom, historyTo);
    fetchCloseOptionsAndPreview(previewDay, '');
  }, []);

  const handlePreviewDayChange = (nextDay) => {
    setPreviewDay(nextDay);
    setSelectedCloseId('');
    fetchCloseOptionsAndPreview(nextDay, '');
  };

  const resetHistory = () => {
    historySeq.current++;
    setHistoryRows([]);
    setHistoryError(null);
    setLoadingHistory(false);
  };

  const handleCloseIdChange = (nextCloseId) => {
    setSelectedCloseId(nextCloseId);
    if (previewDay) {
      fetchCloseOptionsAndPreview(previewDay, nextCloseId);
    }
  };

  const summary = useMemo(() => summarizeFxPreview(previewData), [previewData]);
  const linkedTransactions = useMemo(
    () => linkFxTransactionsWithAllocations(previewData?.transactions || [], allocations),
    [previewData?.transactions, allocations]
  );
  const groupedInvoices = useMemo(
    () => groupFxInvoicesBySupplier(previewData?.invoices || []),
    [previewData?.invoices]
  );

  const filteredHistory = useMemo(() => {
    const rows = Array.isArray(historyRows) ? [...historyRows] : [];
    rows.sort((a, b) => String(b.day).localeCompare(String(a.day)) || String(a.series).localeCompare(String(b.series)));
    if (seriesFilter === 'ALL') return rows;
    return rows.filter((r) => r.series === seriesFilter);
  }, [historyRows, seriesFilter]);

  if (rpcPendingMigration) {
    return (
      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-6 text-xs text-amber-950 space-y-2">
        <div className="flex items-center gap-2 font-black text-sm">
          <AlertTriangle className="w-5 h-5 text-amber-600" />
          <span>Banxico y Multidivisa en espera de migración SQL 070900</span>
        </div>
        <p className="text-amber-900 leading-relaxed">
          La interfaz de Multidivisa está lista, pero las funciones{' '}
          <code>fx_obligations</code>, <code>fx_history</code> y <code>fx_preview</code> aún no se han aplicado en Supabase. En cuanto quede desplegada <code>070900</code>, recarga esta pestaña.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Diagnostic Simulation Banner */}
      <div className="p-4 rounded-2xl bg-indigo-50/80 border border-indigo-200 text-xs text-indigo-950 flex items-start gap-2.5">
        <FlaskConical className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <p className="font-extrabold">Vista de Diagnóstico y Simulación Multidivisa (Solo Lectura)</p>
          <p className="text-[11px] text-indigo-900 leading-relaxed">
            La proyección se reconstruye desde la apertura sin incorporar revaluaciones de meses previos. No genera ni sustituye pólizas publicadas ni selecciona criterio fiscal automático. <strong>No sumar simulaciones mensuales.</strong>
          </p>
        </div>
      </div>

      {/* Quick Lookup Card: SF60653 Para solventar obligaciones */}
      <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-black text-slate-900">
                Tipo de Cambio Banxico · Para Solventar Obligaciones (SF60653)
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black font-mono">
                SF60653
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Consulta por fecha exacta de liquidación (incluidos sábados, domingos y días inhábiles). Nunca desplaza fechas ni sustituye con FIX o spot.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="Fecha para solventar obligaciones"
              value={obligationDay}
              onChange={(e) => {
                setObligationDay(e.target.value);
                fetchObligation(e.target.value);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800"
            />
            <button
              type="button"
              disabled={loadingObligation || !obligationDay}
              onClick={() => fetchObligation(obligationDay)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-50"
            >
              {loadingObligation ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>Consultar</span>
            </button>
          </div>
        </div>

        {obligationError ? (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
            {obligationError}
          </div>
        ) : obligationRes ? (
          obligationRes.available && obligationRes.observation ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 items-center">
              <div className="md:col-span-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  Fecha de aplicación: {obligationRes.day}
                </p>
                <p className="text-2xl font-black font-mono text-emerald-950 mt-0.5">
                  ${fmtRate(obligationRes.observation.rate, 4)}{' '}
                  <span className="text-xs font-bold text-emerald-700">MXN / USD</span>
                </p>
              </div>
              <div className="md:col-span-8 text-[11px] text-emerald-900 space-y-1">
                <p className="font-bold">{obligationRes.observation.title}</p>
                <p className="text-emerald-800">
                  Serie: <strong className="font-mono">{obligationRes.series}</strong> · ID observación:{' '}
                  <strong className="font-mono">#{obligationRes.observation.id}</strong> · Consultado:{' '}
                  {fmtTimestamp(obligationRes.observation.fetched_at)}
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
              <Info className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                <strong>Sin dato para esta fecha</strong> ({obligationRes.day} · {obligationRes.series}). No se realiza arrastre ni sustitución automática.
              </span>
            </div>
          )
        ) : null}
      </div>

      {/* Sub-view Switcher */}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setSubView('simulador')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
            subView === 'simulador'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <DollarSign className="w-3.5 h-3.5" />
          <span>Auxiliar USD y Simulador de Cierre</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('historico')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
            subView === 'historico'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Histórico Banxico SIE ({filteredHistory.length})</span>
        </button>
      </div>

      {/* SUBVIEW 1: AUXILIAR USD Y SIMULADOR DE CIERRE */}
      {subView === 'simulador' && (
        <div className="space-y-5">
          {/* Cutoff Date & Observation Selector */}
          <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                  Fecha de corte (inclusiva)
                </label>
                <input
                  type="date"
                  aria-label="Fecha de corte simulación"
                  value={previewDay}
                  onChange={(e) => handlePreviewDayChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800"
                />
              </div>

              <div className="md:col-span-7">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                  Observación SIE para simular revaluación de cierre ({previewDay || '—'})
                </label>
                <select
                  aria-label="Observación de cierre"
                  value={selectedCloseId}
                  onChange={(e) => handleCloseIdChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800"
                >
                  <option value="">— Sin TC de cierre (mostrar solo valor en libros) —</option>
                  {closeOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.series} · {getSeriesShortLabel(opt.series)} · ${fmtRate(opt.rate, 4)} MXN/USD (ID #{opt.id})
                    </option>
                  ))}
                </select>
                {closeOptions.length === 0 && (
                  <p className="text-[10px] text-amber-700 mt-1">
                    Sin dato para esta fecha en Banxico SIE. Los resultados de revaluación de cierre se mostrarán vacíos.
                  </p>
                )}
              </div>

              <div className="md:col-span-2 flex justify-end">
                <button
                  type="button"
                  disabled={loadingPreview || !previewDay}
                  onClick={() => fetchCloseOptionsAndPreview(previewDay, selectedCloseId)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-50"
                >
                  {loadingPreview ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Recalcular</span>
                </button>
              </div>
            </div>

            {previewNotice && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
                  previewNotice.type === 'info'
                    ? 'bg-blue-50 border-blue-200 text-blue-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{previewNotice.text}</span>
              </div>
            )}

            {/* Aggregate KPIs (bank aggregates hidden when any bank has an issue) */}
            {previewData && (
              <>
                {summary.hasBankIssues && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Totales de bancos ocultos por incidencia:</strong> revisa la(s) cuenta(s){' '}
                      <strong className="font-mono">{summary.affectedBanks.join(', ')}</strong> antes de interpretar saldos o resultados consolidados.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Bancos USD (Libros)
                    </p>
                    <p className="text-lg font-black font-mono text-slate-900 mt-1">
                      {summary.hasBankIssues ? 'Incidencia' : fmtMoney(summary.banksUsd, 'USD')}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {summary.hasBankIssues ? 'Total oculto' : fmtMoney(summary.banksMxn, 'MXN')}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Realizada en Pagos USD
                    </p>
                    <p
                      className={`text-lg font-black font-mono mt-1 ${
                        summary.realizedGainMxn === null
                          ? 'text-slate-400'
                          : summary.realizedGainMxn >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {summary.hasBankIssues ? 'Incidencia' : fmtGain(summary.realizedGainMxn)}
                    </p>
                    <p className="text-[10px] text-slate-400">Positivo = utilidad cambiaria</p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      CxP USD Vivas (Libros)
                    </p>
                    <p className="text-lg font-black font-mono text-slate-900 mt-1">
                      {fmtMoney(summary.invoicesUsd, 'USD')}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {fmtMoney(summary.invoicesMxn, 'MXN')}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                      Revaluación Simulada Neta
                    </p>
                    <p
                      className={`text-lg font-black font-mono mt-1 ${
                        summary.netClosingGainMxn === null
                          ? 'text-slate-400'
                          : summary.netClosingGainMxn >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {summary.hasBankIssues
                        ? 'Incidencia'
                        : summary.netClosingGainMxn === null
                        ? 'Selecciona TC'
                        : fmtGain(summary.netClosingGainMxn)}
                    </p>
                    <p className="text-[10px] text-indigo-700">
                      {previewData.close_rate
                        ? `Simulado a $${fmtRate(previewData.close_rate, 4)} MXN/USD`
                        : 'Solo simulación · sin póliza'}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Bank USD Auxiliary Cards */}
          {previewData && (
            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-emerald-700" />
                <span>Auxiliar de Cuentas Bancarias en USD ({(previewData.banks || []).length})</span>
              </h3>

              {(previewData.banks || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 bg-white border border-dashed border-slate-200 rounded-2xl">
                  No hay cuentas bancarias en USD dadas de alta.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {(previewData.banks || []).map((b) => {
                    const meta = banksByCode[b.bank];
                    const hasIssue = Boolean(b.issue);
                    return (
                      <div
                        key={b.bank}
                        className={`rounded-2xl p-5 border shadow-xs space-y-3 ${
                          hasIssue
                            ? 'bg-amber-50/70 border-amber-300'
                            : 'bg-white border-emerald-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-black text-slate-900">{meta?.label || b.bank}</p>
                            <p className="text-[11px] font-mono text-slate-500">{b.bank}</p>
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                            USD
                          </span>
                        </div>

                        {hasIssue ? (
                          <div className="p-3 rounded-xl bg-amber-100/80 border border-amber-300 text-xs text-amber-950 space-y-1">
                            <p className="font-extrabold flex items-center gap-1.5">
                              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                              <span>Incidencia: {b.issue}</span>
                            </p>
                            <p className="text-[11px]">{translateFxIssue(b.issue)}</p>
                            <p className="text-[10px] text-amber-800">
                              El historial de esta cuenta se cortó en el primer problema y sus totales permanecen ocultos.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100">
                            <div className="flex justify-between">
                              <span className="text-slate-500">Saldo USD</span>
                              <span className="font-mono font-black text-slate-900">{fmtMoney(b.usd, 'USD')}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Valor en libros MXN</span>
                              <span className="font-mono font-bold text-slate-800">{fmtMoney(b.mxn, 'MXN')}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">TC promedio ponderado</span>
                              <span className="font-mono font-bold text-slate-800">
                                {b.avg_rate !== null && b.avg_rate !== undefined
                                  ? `$${fmtRate(b.avg_rate, 4)}`
                                  : '—'}
                              </span>
                            </div>
                            <div className="flex justify-between pt-1.5 border-t border-slate-100">
                              <span className="text-slate-500 font-bold">Valuación simulada</span>
                              <span
                                className={`font-mono font-black ${
                                  b.closing_gain_mxn === null || b.closing_gain_mxn === undefined
                                    ? 'text-slate-400'
                                    : Number(b.closing_gain_mxn) >= 0
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {fmtGain(b.closing_gain_mxn)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Transactions Trace (Purchases + Payments + Linked Allocations) */}
          {previewData && (
            <div className="bg-white/85 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Trazabilidad de Movimientos USD y Diferencias Cambiarias ({linkedTransactions.length})
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Ordenado por fecha efectiva, creación e ID. Comisiones bancarias separadas del costo de divisas.
                  </p>
                </div>
              </div>

              {linkedTransactions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No hay movimientos USD registrados entre la apertura y {previewDay}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        <th className="py-2.5 px-3">Fecha / Banco</th>
                        <th className="py-2.5 px-3">Operación y Facturas Aplicadas</th>
                        <th className="py-2.5 px-3 text-right">Delta USD</th>
                        <th className="py-2.5 px-3 text-right">Costo / Compra MXN</th>
                        <th className="py-2.5 px-3 text-right">Base CxP MXN</th>
                        <th className="py-2.5 px-3 text-right">Dif. Cambiaria</th>
                        <th className="py-2.5 px-3 text-right">Saldo Post-Op</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {linkedTransactions.map((tx) => {
                        const isPurchase = tx.kind === 'fx_purchase';
                        const gainNum = tx.gain_mxn !== null && tx.gain_mxn !== undefined ? Number(tx.gain_mxn) : null;
                        return (
                          <tr key={`${tx.bank}-${tx.id}`} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <p className="font-bold text-slate-900">{tx.day}</p>
                              <p className="text-[10px] font-mono text-slate-500">
                                {banksByCode[tx.bank]?.label || tx.bank}
                              </p>
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                  isPurchase
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {isPurchase ? 'Compra USD' : 'Pago USD'}
                              </span>
                              {tx.fee_mxn > 0 && (
                                <span className="ml-1.5 text-[10px] text-slate-500">
                                  Comisión aparte: {fmtMoney(tx.fee_mxn, 'MXN')}
                                </span>
                              )}
                              {tx.allocations.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {tx.allocations.map((a) => (
                                    <span
                                      key={`${a.payment_id}-${a.invoice_id}`}
                                      className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono"
                                    >
                                      {a.supplier} · {a.folio} ({fmtMoney(a.amount, 'USD')})
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap ${
                                Number(tx.delta_usd) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {Number(tx.delta_usd) > 0 ? '+' : ''}
                              {fmtMoney(tx.delta_usd, 'USD')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-800 whitespace-nowrap">
                              {isPurchase ? fmtMoney(tx.purchase_mxn, 'MXN') : fmtMoney(tx.bank_cost_mxn, 'MXN')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-800 whitespace-nowrap">
                              {fmtMoney(tx.basis_mxn, 'MXN')}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono font-black whitespace-nowrap ${
                                gainNum === null
                                  ? 'text-slate-400'
                                  : gainNum >= 0
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {gainNum !== null && (
                                <span className="inline-flex items-center gap-1 justify-end">
                                  {gainNum >= 0 ? (
                                    <TrendingUp className="w-3 h-3" />
                                  ) : (
                                    <TrendingDown className="w-3 h-3" />
                                  )}
                                  {fmtGain(gainNum)}
                                </span>
                              )}
                              {gainNum === null && '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                              <p className="font-bold text-slate-900">{fmtMoney(tx.usd, 'USD')}</p>
                              <p className="text-[10px] text-slate-500">{fmtMoney(tx.mxn, 'MXN')}</p>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Open USD AP Invoices Grouped by Supplier */}
          {previewData && (
            <div className="bg-white/85 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-slate-600" />
                  <span>Facturas Vivas en USD por Proveedor ({(previewData.invoices || []).length})</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Solo incluye documentos registrados en Facturas Vivas (<code>ap_invoices</code>). Las partidas manuales de apertura no crean facturas pagables.
                </p>
              </div>

              {groupedInvoices.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No hay facturas USD con saldo pendiente al {previewDay}.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {groupedInvoices.map((grp) => (
                    <div key={grp.supplier} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-black text-slate-900">
                          {grp.supplier}{' '}
                          <span className="font-normal text-slate-400">({grp.invoices.length} factura(s))</span>
                        </p>
                        <div className="flex items-center gap-4 text-xs font-mono">
                          <span className="font-bold text-slate-900">{fmtMoney(grp.totalUsd, 'USD')}</span>
                          <span className="text-slate-600">Libros: {fmtMoney(grp.totalMxn, 'MXN')}</span>
                          <span
                            className={`font-black ${
                              grp.totalClosingGainMxn === null
                                ? 'text-slate-400'
                                : grp.totalClosingGainMxn >= 0
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                            }`}
                          >
                            Cierre: {fmtGain(grp.totalClosingGainMxn)}
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px] text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-100 text-[10px] font-bold uppercase text-slate-400">
                              <th className="py-1.5 pr-2">Folio</th>
                              <th className="py-1.5 px-2 text-right">TC Base</th>
                              <th className="py-1.5 px-2 text-right">Saldo USD</th>
                              <th className="py-1.5 px-2 text-right">Libros MXN</th>
                              <th className="py-1.5 pl-2 text-right">Valuación Cierre</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {grp.invoices.map((inv) => (
                              <tr key={inv.id}>
                                <td className="py-1.5 pr-2 font-mono font-bold text-slate-800">{inv.folio}</td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-600">
                                  ${fmtRate(inv.base_rate, 4)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900">
                                  {fmtMoney(inv.usd, 'USD')}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700">
                                  {fmtMoney(inv.mxn, 'MXN')}
                                </td>
                                <td
                                  className={`py-1.5 pl-2 text-right font-mono font-bold ${
                                    inv.closing_gain_mxn === null || inv.closing_gain_mxn === undefined
                                      ? 'text-slate-400'
                                      : Number(inv.closing_gain_mxn) >= 0
                                      ? 'text-emerald-700'
                                      : 'text-rose-700'
                                  }`}
                                >
                                  {fmtGain(inv.closing_gain_mxn)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 2: HISTÓRICO BANXICO SIE */}
      {subView === 'historico' && (
        <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-end gap-2.5 flex-wrap">
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Desde</label>
                <input
                  type="date"
                  aria-label="Histórico desde"
                  value={historyFrom}
                  onChange={(e) => { resetHistory(); setHistoryFrom(e.target.value); }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Hasta</label>
                <input
                  type="date"
                  aria-label="Histórico hasta"
                  value={historyTo}
                  onChange={(e) => { resetHistory(); setHistoryTo(e.target.value); }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Serie</label>
                <select
                  aria-label="Filtrar serie Banxico"
                  value={seriesFilter}
                  onChange={(e) => setSeriesFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800"
                >
                  <option value="ALL">Todas (SF60653 y SF43718)</option>
                  <option value="SF60653">SF60653 · Para solventar obligaciones</option>
                  <option value="SF43718">SF43718 · FIX (Determinación)</option>
                </select>
              </div>
              <button
                type="button"
                disabled={loadingHistory}
                onClick={() => fetchHistory(historyFrom, historyTo)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-50"
              >
                {loadingHistory ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                <span>Consultar Rango</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">Máximo 366 días inclusivos · revisión más reciente por serie y día.</p>
          </div>

          {historyError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              {historyError}
            </div>
          )}

          {filteredHistory.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Sin dato para este rango de fechas. No se realiza arrastre ni sustitución por spot.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Fecha Observada</th>
                    <th className="py-2 px-3">Serie</th>
                    <th className="py-2 px-3">Título Original SIE</th>
                    <th className="py-2 px-3 text-right">TC (MXN/USD)</th>
                    <th className="py-2 pl-3 text-right">Consultado (Monterrey)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistory.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/60">
                      <td className="py-2 pr-3 font-mono font-bold text-slate-900 whitespace-nowrap">{row.day}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black font-mono ${
                            row.series === 'SF60653'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {row.series}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600">{row.title}</td>
                      <td className="py-2 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                        ${fmtRate(row.rate, 4)}
                      </td>
                      <td className="py-2 pl-3 text-right text-[11px] text-slate-400 whitespace-nowrap">
                        {fmtTimestamp(row.fetched_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
