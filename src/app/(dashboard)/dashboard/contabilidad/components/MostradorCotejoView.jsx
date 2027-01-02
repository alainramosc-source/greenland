'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSearch,
  FlaskConical,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  POS_RECON_PAGE_SIZE,
  POS_RECON_STATUS_META,
  classifyPosReconTicket,
  createSyntheticPosReconTickets,
  evaluateExternalMatchCapture,
  filterPosReconRows,
  summarizePosReconQueue,
} from '@/lib/pos-reconciliation.mjs';
import { formatPosPaymentLabel } from '@/lib/pos-payments.mjs';

const fmtMoney = (val) => {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '—';
  return `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN`;
};

const EMPTY_LIST = [];

/**
 * Bandeja de Cotejo de Mostrador (POS) para distinguir facturación en portal,
 * facturación externa en CONTPAQi, pendientes, cancelados y casos en revisión.
 *
 * Mientras llega el contrato SQL de servidor (`onSaveExternalMatch === null`),
 * toda captura se maneja estrictamente como borrador local en memoria y NUNCA
 * se muestra como guardada en base de datos.
 */
export default function MostradorCotejoView({
  tickets = EMPTY_LIST,
  useSyntheticFallback = true,
  onSaveExternalMatch = null,
  onOpenHistoryFilter = null,
}) {
  const isSimulatedStorage = !onSaveExternalMatch;
  const sourceTickets = useMemo(() => {
    if (Array.isArray(tickets) && tickets.length > 0) return tickets;
    return useSyntheticFallback ? createSyntheticPosReconTickets() : EMPTY_LIST;
  }, [tickets, useSyntheticFallback]);

  const usingSyntheticDataset = !(Array.isArray(tickets) && tickets.length > 0) && useSyntheticFallback;

  // Locator filters: folio, fecha (rango), bodega, importe (rango), estado
  const [folioFilter, setFolioFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [amountMin, setAmountMin] = useState('');
  const [amountMax, setAmountMax] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  // Local drafts by ticketId (never labeled as persisted while SQL contract is pending)
  const [localDraftsById, setLocalDraftsById] = useState({});
  const [editingTicketId, setEditingTicketId] = useState(null);
  const [formState, setFormState] = useState({
    external_folio: '',
    external_uuid: '',
    external_date: '',
    external_amount: '',
    notes: '',
  });
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState(null);

  const classifiedAll = useMemo(
    () =>
      sourceTickets.map((t) => {
        const tid = t.id || t.source_id;
        return classifyPosReconTicket(t, localDraftsById[tid] || null);
      }),
    [sourceTickets, localDraftsById]
  );

  const warehouses = useMemo(
    () => Array.from(new Set(classifiedAll.map((r) => r.warehouse).filter(Boolean))).sort(),
    [classifiedAll]
  );

  const filtered = useMemo(
    () =>
      filterPosReconRows(classifiedAll, {
        folio: folioFilter,
        dateFrom,
        dateTo,
        warehouse: warehouseFilter,
        amountMin,
        amountMax,
        status: statusFilter,
      }),
    [classifiedAll, folioFilter, dateFrom, dateTo, warehouseFilter, amountMin, amountMax, statusFilter]
  );

  const summary = useMemo(() => summarizePosReconQueue(filtered), [filtered]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / POS_RECON_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * POS_RECON_PAGE_SIZE, safePage * POS_RECON_PAGE_SIZE);

  const editingRow = useMemo(
    () => classifiedAll.find((r) => r.ticketId === editingTicketId) || null,
    [classifiedAll, editingTicketId]
  );

  const liveEval = useMemo(
    () => (editingRow ? evaluateExternalMatchCapture(editingRow.ticket, formState) : null),
    [editingRow, formState]
  );

  const openEditor = (row) => {
    setSaveFeedback(null);
    setEditingTicketId(row.ticketId);
    const existing = row.externalMatch;
    setFormState({
      external_folio: existing?.external_folio || '',
      external_uuid: existing?.external_uuid || '',
      external_date: existing?.external_date || row.day || '',
      external_amount:
        existing?.external_amount !== undefined && existing?.external_amount !== ''
          ? String(existing.external_amount)
          : String(row.amount || ''),
      notes: existing?.notes || '',
    });
  };

  const closeEditor = () => {
    setEditingTicketId(null);
    setSaveFeedback(null);
  };

  const handleApplyCapture = async (e) => {
    e.preventDefault();
    if (!editingRow || saveBusy) return;
    setSaveFeedback(null);
    const evaluated = evaluateExternalMatchCapture(editingRow.ticket, formState);

    if (onSaveExternalMatch) {
      setSaveBusy(true);
      try {
        const res = await onSaveExternalMatch(editingRow.ticketId, {
          ...evaluated.cleaned,
          status: evaluated.status,
          review_reasons: evaluated.reviewReasons,
        });
        if (!res?.ok) {
          setSaveFeedback({ type: 'error', text: res?.error || 'No se pudo registrar el cotejo en el servidor.' });
          return;
        }
        setSaveFeedback({
          type: 'success',
          text:
            res.data?.status === 'external_invoiced'
              ? `Cotejo externo registrado para ${editingRow.folio}.`
              : `Ticket ${editingRow.folio} enviado a En revisión por evidencia incompleta o diferencias.`,
        });
        setEditingTicketId(null);
      } finally {
        setSaveBusy(false);
      }
      return;
    }

    // Local preview mode (SQL contract pending): store strictly as unsaved draft
    setLocalDraftsById((prev) => ({
      ...prev,
      [editingRow.ticketId]: { ...evaluated.cleaned, persisted: false },
    }));
    setSaveFeedback({
      type: evaluated.status === 'external_invoiced' ? 'draft_ok' : 'draft_review',
      text:
        evaluated.status === 'external_invoiced'
          ? `Borrador local preparado para ${editingRow.folio} (sin guardar en base de datos; pendiente contrato SQL).`
          : `Borrador local clasificado En revisión para ${editingRow.folio} por falta de evidencia o diferencias (sin guardar en BD).`,
    });
    setEditingTicketId(null);
  };

  const handleDiscardDraft = (ticketId) => {
    setLocalDraftsById((prev) => {
      const next = { ...prev };
      delete next[ticketId];
      return next;
    });
    if (editingTicketId === ticketId) setEditingTicketId(null);
  };

  const clearFilters = () => {
    setFolioFilter('');
    setDateFrom('');
    setDateTo('');
    setWarehouseFilter('ALL');
    setAmountMin('');
    setAmountMax('');
    setStatusFilter('ALL');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Contract-Pending Warning Banner (NEVER show local drafts as persisted on server) */}
      {isSimulatedStorage && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
          <FlaskConical className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-black">
              Bandeja de Cotejo de Mostrador · Modo borrador local (contrato SQL pendiente)
            </p>
            <p className="text-[11px] text-amber-900 leading-relaxed">
              Las capturas de facturación externa (CONTPAQi) permanecen únicamente en memoria local del navegador y{' '}
              <strong>no se guardan en el servidor ni excluyen tickets de la Factura Global todavía</strong>.
              {usingSyntheticDataset ? ' Mostrando tickets simulados de demostración.' : ''}
            </p>
          </div>
        </div>
      )}

      {saveFeedback && (
        <div
          role={saveFeedback.type === 'error' ? 'alert' : 'status'}
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            saveFeedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : saveFeedback.type === 'draft_review'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-sky-50 border-sky-200 text-sky-950'
          }`}
        >
          <span>{saveFeedback.text}</span>
          <button
            type="button"
            onClick={() => setSaveFeedback(null)}
            className="p-1 rounded bg-transparent border-none text-current cursor-pointer"
            aria-label="Cerrar aviso de cotejo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 5-Status Summary Cards over full filtered dataset */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
        {[
          { key: 'portal_invoiced', tone: 'text-emerald-800 border-emerald-200 bg-emerald-50/50' },
          { key: 'external_invoiced', tone: 'text-sky-900 border-sky-200 bg-sky-50/50' },
          { key: 'pending', tone: 'text-amber-900 border-amber-200 bg-amber-50/50' },
          { key: 'review', tone: 'text-rose-900 border-rose-200 bg-rose-50/50' },
          { key: 'canceled', tone: 'text-slate-700 border-slate-200 bg-slate-50/70' },
        ].map(({ key, tone }) => {
          const meta = POS_RECON_STATUS_META[key];
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setStatusFilter((prev) => (prev === key ? 'ALL' : key));
                setPage(1);
              }}
              className={`text-left rounded-2xl border p-3 shadow-xs cursor-pointer transition-all ${tone} ${
                statusFilter === key ? 'ring-2 ring-slate-900' : ''
              }`}
            >
              <p className="text-[10px] font-extrabold uppercase opacity-80">{meta.label}</p>
              <p className="text-base font-black font-mono mt-0.5">{summary.counts[key]}</p>
              <p className="text-[10px] font-mono opacity-80">{fmtMoney(summary.totals[key])}</p>
            </button>
          );
        })}
      </div>

      {/* Multi-Criteria Ticket Locator Bar (Folio, Fecha, Bodega, Importe, Estado) */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileSearch className="w-4 h-4 text-slate-700" />
            <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
              Localizador y Cotejo de Tickets de Mostrador ({filtered.length} encontrados)
            </h3>
            {summary.counts.localDraftCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-extrabold">
                {summary.counts.localDraftCount} borrador(es) local(es) sin guardar en BD
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] border-none cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Limpiar filtros
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Buscar ticket por folio o UUID"
              value={folioFilter}
              onChange={(e) => {
                setFolioFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Folio ticket, folio externo o UUID..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
            />
          </div>
          <input
            type="date"
            aria-label="Fecha desde cotejo"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
          />
          <input
            type="date"
            aria-label="Fecha hasta cotejo"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
          />
          <select
            aria-label="Filtrar bodega cotejo"
            value={warehouseFilter}
            onChange={(e) => {
              setWarehouseFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-bold text-xs"
          >
            <option value="ALL">Bodega: Todas</option>
            {warehouses.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1">
            <input
              type="number"
              step="0.01"
              min="0"
              aria-label="Importe mínimo cotejo"
              value={amountMin}
              onChange={(e) => {
                setAmountMin(e.target.value);
                setPage(1);
              }}
              placeholder="Mín $"
              className="w-1/2 px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              aria-label="Importe máximo cotejo"
              value={amountMax}
              onChange={(e) => {
                setAmountMax(e.target.value);
                setPage(1);
              }}
              placeholder="Máx $"
              className="w-1/2 px-2 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
            />
          </div>
          <select
            aria-label="Filtrar estado cotejo"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-bold text-xs"
          >
            <option value="ALL">Estado: Todos</option>
            {Object.values(POS_RECON_STATUS_META).map((m) => (
              <option key={m.code} value={m.code}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table + Visual Pagination (max 50/page) */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between text-xs">
          <span className="font-bold text-slate-600">
            Mostrando {visible.length} de {filtered.length} ticket(s) (máx. {POS_RECON_PAGE_SIZE}/página)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
            <span className="font-bold text-slate-600">
              Pág. {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold border-none cursor-pointer disabled:opacity-40"
            >
              Siguiente <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase text-slate-400">
                <th className="py-2.5 px-3">Ticket / Fecha / Bodega</th>
                <th className="py-2.5 px-3">Forma Pago</th>
                <th className="py-2.5 px-3 text-right">Importe Ticket</th>
                <th className="py-2.5 px-3">Estado de Cotejo</th>
                <th className="py-2.5 px-3">Evidencia / Referencia CFDI</th>
                <th className="py-2.5 px-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No se encontraron tickets de mostrador con los filtros actuales.
                  </td>
                </tr>
              ) : (
                visible.map((row) => {
                  const isEditing = editingTicketId === row.ticketId;
                  const hasDraft = Object.hasOwn(localDraftsById, row.ticketId);
                  return (
                    <React.Fragment key={row.ticketId}>
                      <tr className={isEditing ? 'bg-sky-50/60' : 'hover:bg-slate-50/60'}>
                        <td className="py-2.5 px-3">
                          <p className="font-mono font-black text-slate-900">{row.folio}</p>
                          <p className="text-[10px] text-slate-500">
                            {row.day || 'Sin fecha'} · {row.warehouse}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-700">
                          {formatPosPaymentLabel(row.paymentMethod)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                          {fmtMoney(row.amount)}
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${row.meta.badge}`}>
                              {row.meta.label}
                            </span>
                            {row.isLocalDraft && (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-100 text-amber-950 border border-amber-300">
                                Borrador local · sin guardar
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] space-y-0.5">
                          {row.reconStatus === 'portal_invoiced' && row.portalCfdi && (
                            <div>
                              <span className="font-mono font-bold text-emerald-900">
                                {row.portalCfdi.series ? `${row.portalCfdi.series}-${row.portalCfdi.folio}` : row.portalCfdi.folio || 'CFDI Portal'}
                              </span>
                              {row.portalCfdi.uuid && (
                                <p className="font-mono text-[10px] text-slate-500 break-all">{row.portalCfdi.uuid}</p>
                              )}
                            </div>
                          )}
                          {row.externalMatch && (
                            <div className="space-y-0.5">
                              <p className="font-mono font-bold text-slate-900">
                                Externo: {row.externalMatch.external_folio || 'Sin folio'} · {row.externalMatch.external_date || 'Sin fecha'} ·{' '}
                                {row.externalMatch.external_amount !== '' ? fmtMoney(row.externalMatch.external_amount) : 'Sin importe'}
                              </p>
                              <p className="font-mono text-[10px] text-slate-500 break-all">
                                {row.externalMatch.external_uuid
                                  ? `UUID: ${row.externalMatch.external_uuid}`
                                  : 'UUID no capturado (opcional cuando no esté disponible)'}
                              </p>
                            </div>
                          )}
                          {row.reviewReasons.length > 0 && (
                            <ul className="list-disc pl-4 text-[10px] font-semibold text-rose-800 space-y-0.5">
                              {row.reviewReasons.map((reason, idx) => (
                                <li key={idx}>{reason}</li>
                              ))}
                            </ul>
                          )}
                          {row.reconStatus === 'pending' && (
                            <span className="text-[10px] text-slate-400">Sin comprobante vinculado</span>
                          )}
                          {row.reconStatus === 'canceled' && (
                            <span className="text-[10px] text-slate-400">Ticket cancelado / devuelto</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {row.reconStatus === 'portal_invoiced' && onOpenHistoryFilter && row.portalCfdi?.folio && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenHistoryFilter(
                                  row.portalCfdi.series
                                    ? `${row.portalCfdi.series}-${row.portalCfdi.folio}`
                                    : String(row.portalCfdi.folio)
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-[11px] font-bold cursor-pointer"
                            >
                              Ver CFDI
                            </button>
                          )}
                          {row.editable ? (
                            <>
                              <button
                                type="button"
                                onClick={() => (isEditing ? closeEditor() : openEditor(row))}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-extrabold border-none cursor-pointer"
                              >
                                <ClipboardCheck className="w-3.5 h-3.5" />
                                <span>{row.externalMatch ? 'Editar cotejo' : 'Cotejar externo'}</span>
                              </button>
                              {hasDraft && (
                                <button
                                  type="button"
                                  onClick={() => handleDiscardDraft(row.ticketId)}
                                  className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold border-none cursor-pointer"
                                >
                                  Descartar
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-400">Bloqueado</span>
                          )}
                          </div>
                        </td>
                      </tr>

                      {/* Expandable External Evidence Capture Form */}
                      {isEditing && liveEval && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={6} className="p-4 border-t border-slate-200">
                            <form onSubmit={handleApplyCapture} className="space-y-3 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="font-black text-slate-900">
                                    Captura de facturación externa (CONTPAQi) · Ticket {row.folio}
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    Importe ticket: <strong className="font-mono">{fmtMoney(row.amount)}</strong> · Fecha ticket:{' '}
                                    <strong className="font-mono">{row.day || '—'}</strong> · Si falta evidencia o hay diferencia de importe/fecha, el ticket quedará <strong>En revisión</strong>.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={closeEditor}
                                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 cursor-pointer"
                                  aria-label="Cerrar captura externa"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                                    Folio externo *
                                  </label>
                                  <input
                                    type="text"
                                    aria-label="Folio externo"
                                    value={formState.external_folio}
                                    onChange={(e) => setFormState((f) => ({ ...f, external_folio: e.target.value }))}
                                    placeholder="Ej. EXT-2450"
                                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-xs font-bold"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                                    UUID fiscal (opcional)
                                  </label>
                                  <input
                                    type="text"
                                    aria-label="UUID externo"
                                    value={formState.external_uuid}
                                    onChange={(e) => setFormState((f) => ({ ...f, external_uuid: e.target.value }))}
                                    placeholder="Cuando esté disponible..."
                                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                                    Fecha CFDI externo *
                                  </label>
                                  <input
                                    type="date"
                                    aria-label="Fecha CFDI externo"
                                    value={formState.external_date}
                                    onChange={(e) => setFormState((f) => ({ ...f, external_date: e.target.value }))}
                                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-xs font-bold"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                                    Importe CFDI externo (MXN) *
                                  </label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    aria-label="Importe CFDI externo"
                                    value={formState.external_amount}
                                    onChange={(e) => setFormState((f) => ({ ...f, external_amount: e.target.value }))}
                                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-xs font-bold"
                                  />
                                </div>
                                <div className="sm:col-span-2 lg:col-span-4">
                                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                                    Observaciones / evidencia adicional (opcional)
                                  </label>
                                  <input
                                    type="text"
                                    aria-label="Observaciones cotejo externo"
                                    value={formState.notes}
                                    onChange={(e) => setFormState((f) => ({ ...f, notes: e.target.value }))}
                                    placeholder="Ej. PDF localizado en carpeta CONTPAQi, pendiente XML..."
                                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                                  />
                                </div>
                              </div>

                              {/* Live Evaluation Preview */}
                              {liveEval.hasDifferencesOrMissing ? (
                                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1">
                                  <p className="font-extrabold flex items-center gap-1.5 text-[11px]">
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                    <span>Quedará clasificado En revisión:</span>
                                  </p>
                                  <ul className="list-disc pl-5 text-[11px] space-y-0.5">
                                    {liveEval.reviewReasons.map((reason, idx) => (
                                      <li key={idx}>{reason}</li>
                                    ))}
                                  </ul>
                                </div>
                              ) : (
                                <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-950 flex items-center gap-2 text-[11px] font-bold">
                                  <CheckCircle2 className="w-4 h-4 text-sky-700 shrink-0" />
                                  <span>
                                    Evidencia consistente con el ticket (clasificará como Facturado externo · CONTPAQi
                                    {isSimulatedStorage ? ' en borrador local sin guardar en BD' : ''}).
                                  </span>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={closeEditor}
                                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold border border-slate-200 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="submit"
                                  disabled={saveBusy}
                                  className={`px-3.5 py-1.5 rounded-xl text-white font-extrabold border-none cursor-pointer disabled:opacity-50 ${
                                    liveEval.hasDifferencesOrMissing
                                      ? 'bg-rose-700 hover:bg-rose-800'
                                      : 'bg-slate-900 hover:bg-slate-800'
                                  }`}
                                >
                                  {saveBusy
                                    ? 'Registrando...'
                                    : isSimulatedStorage
                                    ? liveEval.hasDifferencesOrMissing
                                      ? 'Dejar En revisión (borrador local)'
                                      : 'Aplicar borrador local (sin guardar en BD)'
                                    : liveEval.hasDifferencesOrMissing
                                    ? 'Enviar a revisión'
                                    : 'Confirmar cotejo externo'}
                                </button>
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
