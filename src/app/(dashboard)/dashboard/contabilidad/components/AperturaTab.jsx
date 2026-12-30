'use client';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Scale,
  Landmark,
  Layers,
  Warehouse,
  FileCheck2,
  Plus,
  Trash2,
  Save,
  ShieldCheck,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Info,
  RefreshCw,
  Loader2,
  Split,
  X,
} from 'lucide-react';
import {
  OPENING_LINE_SECTIONS,
  OPENING_SECTION_LABELS,
  createEmptyOpeningBody,
  cloneOpeningBody,
  sameOpeningJson,
  generateOriginLineUuid,
  evaluateOpeningDraft,
  buildOpeningProvisionalPayload,
  compareStockWithSnapshot,
} from '@/lib/accounting-opening.mjs';

const fmtMxn = (val) => {
  const n = Number(val || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const fmtNum = (val, decimals = 2) => {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-MX', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const WIZARD_STEPS = [
  { id: 'bancos', label: '1. Bancos', icon: Landmark },
  { id: 'partidas', label: '2. Partidas por Sección', icon: Layers },
  { id: 'inventarios', label: '3. Bodegas e Inventarios', icon: Warehouse },
  { id: 'resumen', label: '4. Póliza y Certificación', icon: FileCheck2 },
];

export default function AperturaTab({
  openingState = { opening: null, inventory_active: false, holds: 0, warehouses: [] },
  openingPendingMigration = false,
  banks = [],
  accounts = [],
  openPeriods = [],
  costs = [],
  activeDistributors = [],
  warehousesById = {},
  canCapture = false,
  canApprove = false,
  onLoadOpeningStock,
  onSaveOpening,
}) {
  const serverOpening = openingState?.opening || null;
  const serverRevision = Number(serverOpening?.revision || 0);
  const isFinal = serverOpening?.status === 'final';
  const inventoryActive = Boolean(openingState?.inventory_active);
  const holdsCount = Number(openingState?.holds || 0);
  const warehouses = Array.isArray(openingState?.warehouses) ? openingState.warehouses : [];

  const [step, setStep] = useState('bancos');
  const [activeSection, setActiveSection] = useState(OPENING_LINE_SECTIONS[0].id);
  const [draft, setDraft] = useState(() =>
    serverOpening?.body ? cloneOpeningBody(serverOpening.body) : createEmptyOpeningBody('')
  );
  const lastSyncedRevisionRef = useRef(serverRevision);
  const [conflictCopy, setConflictCopy] = useState(null);

  const [savingAction, setSavingAction] = useState(null);
  const [feedback, setFeedback] = useState(null); // { type: 'success'|'error'|'info'|'conflict', text }
  const [confirmModal, setConfirmModal] = useState(null); // 'activate_inventory' | 'final' | null

  // Reconstructed stock snapshot from opening_stock()
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [snapshotRows, setSnapshotRows] = useState([]);
  const [snapshotMeta, setSnapshotMeta] = useState(null); // { loadedAt, preCutoff, message }

  // Sync draft when server revision changes (initial load or after successful save)
  useEffect(() => {
    if (serverOpening?.body) {
      if (lastSyncedRevisionRef.current !== serverRevision || !draft.starts) {
        setDraft(cloneOpeningBody(serverOpening.body));
        lastSyncedRevisionRef.current = serverRevision;
      }
    }
  }, [serverOpening, serverRevision]);

  const productsById = useMemo(() => {
    const map = {};
    for (const c of costs || []) {
      map[c.product_id] = { sku: c.sku, name: c.name, book_cost: c.book_cost };
    }
    for (const s of snapshotRows || []) {
      map[s.product_id] = { sku: s.sku, name: s.name, book_cost: s.current_book_cost };
    }
    return map;
  }, [costs, snapshotRows]);

  const bankAccountCodes = useMemo(
    () => new Set((banks || []).map((b) => b.account_code).filter(Boolean)),
    [banks]
  );

  const stockAccountCodesInDraft = useMemo(
    () => new Set((draft.stock || []).map((s) => String(s.account_code || '').trim()).filter(Boolean)),
    [draft.stock]
  );

  const manualEligibleAccounts = useMemo(
    () =>
      (accounts || []).filter(
        (a) => a.postable && !bankAccountCodes.has(a.code) && !stockAccountCodesInDraft.has(a.code)
      ),
    [accounts, bankAccountCodes, stockAccountCodesInDraft]
  );

  const inventoryEligibleAccounts = useMemo(
    () => {
      const manualUsed = new Set((draft.lines || []).map((l) => String(l.code || '').trim()).filter(Boolean));
      return (accounts || []).filter(
        (a) => a.postable && a.nature === 'debit' && !bankAccountCodes.has(a.code) && !manualUsed.has(a.code)
      );
    },
    [accounts, bankAccountCodes, draft.lines]
  );

  const evaluation = useMemo(
    () =>
      evaluateOpeningDraft({
        body: draft,
        banks,
        accounts,
        warehouses,
        openPeriods,
        inventoryActive,
        holdsCount,
      }),
    [draft, banks, accounts, warehouses, openPeriods, inventoryActive, holdsCount]
  );

  const normalizedDraftPayload = useMemo(
    () =>
      buildOpeningProvisionalPayload({
        body: draft,
        banks,
        inventoryActive,
        lockedBody: serverOpening?.body || null,
      }),
    [draft, banks, inventoryActive, serverOpening?.body]
  );

  const isDirty = useMemo(() => {
    if (!serverOpening?.body) {
      return Boolean(
        draft.starts ||
          (draft.banks || []).length > 0 ||
          (draft.lines || []).length > 0 ||
          (draft.channels || []).length > 0 ||
          (draft.stock || []).length > 0
      );
    }
    return !sameOpeningJson(normalizedDraftPayload, serverOpening.body);
  }, [normalizedDraftPayload, serverOpening?.body, draft]);

  const snapshotComparison = useMemo(() => {
    if (!snapshotRows.length) return null;
    return compareStockWithSnapshot(snapshotRows, draft.stock || []);
  }, [snapshotRows, draft.stock]);

  const channelByWarehouse = useMemo(
    () => new Map((draft.channels || []).map((c) => [c.warehouse_id, c])),
    [draft.channels]
  );

  const canEdit = canCapture && !isFinal && !openingPendingMigration;
  const canEditCommercialStock = canEdit && !inventoryActive;

  // --- Handlers: Banks ---
  const bankEntryByCode = useMemo(
    () => new Map((draft.banks || []).map((b) => [b.code, b])),
    [draft.banks]
  );

  const toggleBankIncluded = (bankMeta, include) => {
    if (!canEdit) return;
    setDraft((prev) => {
      const rest = (prev.banks || []).filter((b) => b.code !== bankMeta.code);
      if (!include) return { ...prev, banks: rest };
      return {
        ...prev,
        banks: [
          ...rest,
          {
            code: bankMeta.code,
            amount: 0,
            rate: bankMeta.currency === 'USD' ? '' : 1,
          },
        ],
      };
    });
  };

  const updateBankEntry = (bankMeta, field, value) => {
    if (!canEdit) return;
    setDraft((prev) => {
      const exists = (prev.banks || []).some((b) => b.code === bankMeta.code);
      const base = exists
        ? prev.banks
        : [...(prev.banks || []), { code: bankMeta.code, amount: 0, rate: bankMeta.currency === 'USD' ? '' : 1 }];
      return {
        ...prev,
        banks: base.map((b) => (b.code === bankMeta.code ? { ...b, [field]: value } : b)),
      };
    });
  };

  // --- Handlers: Manual Lines ---
  const addManualLine = (sectionId) => {
    if (!canEdit) return;
    setDraft((prev) => ({
      ...prev,
      lines: [
        ...(prev.lines || []),
        {
          code: manualEligibleAccounts[0]?.code || '',
          debit: 0,
          credit: 0,
          section: sectionId,
          reference: '',
          detail: '',
        },
      ],
    }));
  };

  const updateManualLine = (index, patch) => {
    if (!canEdit) return;
    setDraft((prev) => ({
      ...prev,
      lines: (prev.lines || []).map((l, idx) => (idx === index ? { ...l, ...patch } : l)),
    }));
  };

  const removeManualLine = (index) => {
    if (!canEdit) return;
    setDraft((prev) => ({
      ...prev,
      lines: (prev.lines || []).filter((_, idx) => idx !== index),
    }));
  };

  // --- Handlers: Channels ---
  const setWarehouseChannel = (warehouseId, channel, proId = null) => {
    if (!canEditCommercialStock) return;
    setDraft((prev) => {
      const others = (prev.channels || []).filter((c) => c.warehouse_id !== warehouseId);
      if (!channel) return { ...prev, channels: others };
      return {
        ...prev,
        channels: [
          ...others,
          {
            warehouse_id: warehouseId,
            channel,
            pro_id: channel === 'pro' ? proId || '' : null,
          },
        ],
      };
    });
  };

  // --- Handlers: Stock Snapshot & Layers ---
  const handleLoadSnapshot = async () => {
    if (!draft.starts) {
      setFeedback({ type: 'error', text: 'Selecciona primero la fecha de apertura.' });
      return;
    }
    setLoadingSnapshot(true);
    setFeedback(null);
    try {
      const res = await onLoadOpeningStock(draft.starts);
      if (!res.ok) {
        if (res.preCutoff) {
          setSnapshotMeta({
            loadedAt: null,
            preCutoff: true,
            message: `El corte del ${draft.starts} aún no ocurre en hora de Monterrey. Mientras tanto puedes avanzar capturando bancos, partidas por sección y clasificación de bodegas en borrador provisional.`,
          });
        } else {
          setSnapshotMeta({
            loadedAt: null,
            preCutoff: false,
            message: res.error || 'No se pudo consultar opening_stock.',
          });
        }
        return;
      }
      setSnapshotRows(res.data || []);
      setSnapshotMeta({
        loadedAt: new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }),
        preCutoff: false,
        message: null,
      });
    } finally {
      setLoadingSnapshot(false);
    }
  };

  const applySnapshotToDraft = () => {
    if (!canEditCommercialStock || !snapshotRows.length) return;
    setDraft((prev) => {
      const existingByKey = new Map();
      for (const row of prev.stock || []) {
        const key = `${row.warehouse_id}::${row.product_id}`;
        if (!existingByKey.has(key)) existingByKey.set(key, []);
        existingByKey.get(key).push(row);
      }

      const chMap = new Map((prev.channels || []).map((c) => [c.warehouse_id, c]));
      const nextStock = [];

      for (const snap of snapshotRows) {
        if (Number(snap.qty) <= 0) continue;
        const key = `${snap.warehouse_id}::${snap.product_id}`;
        const existing = existingByKey.get(key);
        if (existing && existing.length > 0) {
          // Keep user's previously captured commercial costs/layers & book costs
          nextStock.push(...existing);
        } else {
          const ch = chMap.get(snap.warehouse_id);
          const row = {
            warehouse_id: snap.warehouse_id,
            product_id: snap.product_id,
            qty: Number(snap.qty),
            cost: '',
            book_cost: '',
            account_code: '',
          };
          if (ch?.channel === 'pro') {
            row.origin_line = generateOriginLineUuid();
            row.delivered_on = '';
            row.price = '';
          }
          nextStock.push(row);
        }
      }
      return { ...prev, stock: nextStock };
    });
  };

  const updateStockRow = (index, patch) => {
    if (!canEdit) return;
    setDraft((prev) => ({
      ...prev,
      stock: (prev.stock || []).map((row, idx) => {
        if (idx !== index) return row;
        if (inventoryActive) {
          // Strictly allow ONLY book_cost and account_code after activation
          const safePatch = {};
          if (Object.hasOwn(patch, 'book_cost')) safePatch.book_cost = patch.book_cost;
          if (Object.hasOwn(patch, 'account_code')) safePatch.account_code = patch.account_code;
          return { ...row, ...safePatch };
        }
        return { ...row, ...patch };
      }),
    }));
  };

  const applyBookCostToSku = (productId, bookCost) => {
    if (!canEdit || !productId) return;
    setDraft((prev) => ({
      ...prev,
      stock: (prev.stock || []).map((row) =>
        row.product_id === productId ? { ...row, book_cost: bookCost } : row
      ),
    }));
  };

  const splitProLayer = (index) => {
    if (!canEditCommercialStock) return;
    setDraft((prev) => {
      const target = prev.stock[index];
      if (!target) return prev;
      const newLayer = {
        warehouse_id: target.warehouse_id,
        product_id: target.product_id,
        qty: 1,
        cost: target.cost || '',
        book_cost: target.book_cost || '',
        account_code: target.account_code || '',
        origin_line: generateOriginLineUuid(),
        delivered_on: target.delivered_on || '',
        price: target.price || '',
      };
      const copy = [...prev.stock];
      copy.splice(index + 1, 0, newLayer);
      return { ...prev, stock: copy };
    });
  };

  const removeStockRow = (index) => {
    if (!canEditCommercialStock) return;
    setDraft((prev) => ({
      ...prev,
      stock: (prev.stock || []).filter((_, idx) => idx !== index),
    }));
  };

  // --- Handlers: Save / Activate / Final ---
  const handleSaveProvisional = async () => {
    if (!canEdit) return;
    setFeedback(null);
    if (evaluation.errors.length > 0) {
      setFeedback({ type: 'error', text: evaluation.errors[0] });
      return;
    }
    setSavingAction('provisional');
    try {
      const res = await onSaveOpening('provisional', serverRevision, normalizedDraftPayload);
      if (res.ok) {
        const nextRev = Number(res.data?.opening?.revision || serverRevision + 1);
        lastSyncedRevisionRef.current = nextRev;
        if (res.data?.opening?.body) {
          setDraft(cloneOpeningBody(res.data.opening.body));
        }
        setFeedback({
          type: 'success',
          text: `Apertura provisional guardada (Revisión #${nextRev}). Tarjetas bancarias actualizadas.`,
        });
      } else if (res.conflict) {
        setConflictCopy(normalizedDraftPayload);
        setFeedback({
          type: 'conflict',
          text: `${res.error} Se detectó una revisión más reciente en el servidor (Rev. #${res.latest?.opening?.revision || '?'}). Revisa los datos antes de reintentar.`,
        });
      } else if (res.uncertain) {
        if (!sameOpeningJson(normalizedDraftPayload, res.latest?.opening?.body || {})) {
          setConflictCopy(normalizedDraftPayload);
        }
        setFeedback({
          type: 'conflict',
          text: `${res.error} Última revisión confirmada en servidor: #${res.latest?.opening?.revision ?? serverRevision}.`,
        });
      } else {
        setFeedback({ type: 'error', text: res.error || 'No se pudo guardar el borrador.' });
      }
    } finally {
      setSavingAction(null);
    }
  };

  const handleConfirmDirectorAction = async () => {
    if (!confirmModal || !canApprove) return;
    const action = confirmModal;
    setConfirmModal(null);
    setFeedback(null);
    setSavingAction(action);
    try {
      const res = await onSaveOpening(action, serverRevision, {});
      if (res.ok) {
        const nextOpening = res.data?.opening;
        if (nextOpening?.revision) {
          lastSyncedRevisionRef.current = Number(nextOpening.revision);
        }
        if (nextOpening?.body) {
          setDraft(cloneOpeningBody(nextOpening.body));
        }
        if (action === 'activate_inventory') {
          const remainingHolds = Number(res.data?.holds || 0);
          setFeedback({
            type: remainingHolds > 0 ? 'info' : 'success',
            text:
              remainingHolds > 0
                ? `Costos comerciales activados. Atención: permanecen ${remainingHolds} bloqueo(s) de costo que requieren revisión en Inteligencia de Costos antes de certificar.`
                : 'Costos comerciales de inventario activados correctamente sin bloqueos pendientes.',
          });
        } else {
          setFeedback({
            type: 'success',
            text: `Apertura Definitiva certificada (Revisión #${nextOpening?.revision || serverRevision + 1}). Póliza de apertura publicada en el libro mayor.`,
          });
        }
      } else {
        setFeedback({ type: 'error', text: res.error || 'No se pudo ejecutar la acción.' });
      }
    } finally {
      setSavingAction(null);
    }
  };

  const reloadServerDraft = () => {
    if (serverOpening?.body) {
      setDraft(cloneOpeningBody(serverOpening.body));
      lastSyncedRevisionRef.current = serverRevision;
      setFeedback({ type: 'info', text: `Borrador restaurado a la Revisión #${serverRevision} del servidor.` });
    }
  };

  // Lines displayed in summary (server lines if clean, else live computed lines)
  const previewLines = useMemo(() => {
    if (!isDirty && Array.isArray(serverOpening?.lines) && serverOpening.lines.length > 0) {
      return serverOpening.lines;
    }
    return evaluation.computedLines;
  }, [isDirty, serverOpening?.lines, evaluation.computedLines]);

  const accountsByCode = useMemo(
    () => new Map((accounts || []).map((a) => [a.code, a])),
    [accounts]
  );

  // Count manual lines per section (plus any custom sections from server)
  const sectionCounts = useMemo(() => {
    const counts = {};
    for (const l of draft.lines || []) {
      const sec = l.section || 'otras';
      counts[sec] = (counts[sec] || 0) + 1;
    }
    return counts;
  }, [draft.lines]);

  if (openingPendingMigration) {
    return (
      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-6 text-xs text-amber-950 space-y-2">
        <div className="flex items-center gap-2 font-black text-sm">
          <AlertTriangle className="w-5 h-5 text-amber-600" />
          <span>Apertura Contable en espera de migración SQL 070800</span>
        </div>
        <p className="text-amber-900 leading-relaxed">
          La interfaz del asistente de Apertura Contable está lista, pero las funciones{' '}
          <code>opening_read</code>, <code>opening_stock</code> y <code>opening_save</code> aún no han sido aplicadas en Supabase. En cuanto se despliegue <code>070800</code>, recarga esta vista.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sticky Permanent Balance Bar */}
      <div className="sticky top-2 z-20 bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl p-4 shadow-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-black text-slate-900">Apertura Contable</h2>
                {isFinal ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                    <Lock className="w-3 h-3" /> Definitiva · Rev. #{serverRevision}
                  </span>
                ) : serverRevision > 0 ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                    Provisional · Rev. #{serverRevision}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                    Sin guardar
                  </span>
                )}
                {inventoryActive ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Inventarios Activados
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                    Inventarios Pendientes
                  </span>
                )}
                {holdsCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                    Bloqueos: {holdsCount}
                  </span>
                )}
                {isDirty && !isFinal && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">
                    Cambios sin guardar
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {draft.starts
                  ? `Inicio del libro: ${draft.starts} (corte al cierre del mes anterior · America/Monterrey)`
                  : 'Selecciona el primer día de un periodo abierto para iniciar la conversión'}
              </p>
            </div>
          </div>

          {/* Live Debit / Credit / Diff Totals */}
          <div className="flex items-center gap-4 flex-wrap">
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Cargos MXN</p>
              <p className="text-sm font-black text-slate-900 font-mono">{fmtMxn(evaluation.totalDebit)}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Abonos MXN</p>
              <p className="text-sm font-black text-slate-900 font-mono">{fmtMxn(evaluation.totalCredit)}</p>
            </div>
            <div
              className={`px-3 py-1.5 rounded-xl border text-right ${
                evaluation.balanced
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <p className="text-[10px] font-extrabold uppercase tracking-wider">
                {evaluation.balanced ? 'Cuadrada' : 'Diferencia MXN'}
              </p>
              <p className="text-sm font-black font-mono">{fmtMxn(evaluation.difference)}</p>
            </div>
          </div>
        </div>

        {evaluation.stockAccountingPending && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
            <Info className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Inventario contable pendiente:</strong> falta costo contable (<code>book_cost</code>) o cuenta exclusiva en una o más filas de stock; todo el bloque de inventario se excluye del cuadre provisional hasta completarlo.
            </span>
          </div>
        )}

        {/* Action Buttons Row */}
        {!isFinal && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2 flex-wrap">
              <label className="text-[11px] font-bold text-slate-600">Periodo inicial:</label>
              <select
                aria-label="Fecha de apertura"
                value={draft.starts || ''}
                disabled={!canEdit || serverRevision > 0}
                onChange={(e) => setDraft((prev) => ({ ...prev, starts: e.target.value }))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-white disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="">— Selecciona periodo abierto —</option>
                {openPeriods.map((p) => (
                  <option key={p.month_start} value={p.month_start}>
                    {p.month_start}
                  </option>
                ))}
              </select>
              {serverRevision > 0 && (
                <span className="text-[10px] text-slate-400">Fijo desde la primera captura</span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {canEdit && (
                <button
                  type="button"
                  disabled={Boolean(savingAction) || !draft.starts}
                  onClick={handleSaveProvisional}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs border-none cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {savingAction === 'provisional' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Guardar Borrador Provisional</span>
                </button>
              )}

              {canApprove && !inventoryActive && (
                <button
                  type="button"
                  disabled={
                    Boolean(savingAction) ||
                    serverRevision === 0 ||
                    isDirty ||
                    !evaluation.canActivateInventory
                  }
                  onClick={() => setConfirmModal('activate_inventory')}
                  title={
                    isDirty
                      ? 'Guarda primero el borrador provisional antes de activar inventarios'
                      : 'Solo Dirección: inicializa saldos centrales y capas PRO'
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-45"
                >
                  <Warehouse className="w-3.5 h-3.5" />
                  <span>Activar Costos de Inventario</span>
                </button>
              )}

              {canApprove && (
                <button
                  type="button"
                  disabled={
                    Boolean(savingAction) ||
                    serverRevision === 0 ||
                    isDirty ||
                    !evaluation.canCertifyFinal
                  }
                  onClick={() => setConfirmModal('final')}
                  title={
                    isDirty
                      ? 'Guarda primero el borrador provisional antes de certificar'
                      : 'Solo Dirección: publica la póliza definitiva de apertura'
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-45"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Certificar Apertura Definitiva</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {conflictCopy && (
        <details className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <summary>Consultar mi intento anterior para comparar con la versión del servidor</summary>
          <p>Esta copia solo se conserva mientras permanezcas en esta pestaña. Revisa las diferencias antes de guardar.</p>
          <pre className="max-h-64 overflow-auto">{JSON.stringify(conflictCopy, null, 2)}</pre>
          <button type="button" onClick={() => setConflictCopy(null)}>Descartar copia</button>
        </details>
      )}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-between flex-wrap gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedback.type === 'conflict'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : feedback.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          {feedback.type === 'conflict' && serverOpening?.body && (
            <button
              type="button"
              onClick={reloadServerDraft}
              className="px-3 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-extrabold border-none cursor-pointer"
            >
              Cargar versión del servidor (Rev. #{serverRevision})
            </button>
          )}
        </div>
      )}

      {/* Wizard Step Selector */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {WIZARD_STEPS.map((s) => {
          const Icon = s.icon;
          const active = step === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{s.label}</span>
            </button>
          );
        })}
      </div>

      {/* STEP 1: BANCOS */}
      {step === 'bancos' && (
        <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900">Saldos Iniciales de Bancos</h3>
              <p className="text-xs text-slate-500">
                Captura el saldo en moneda original (se permite <code>0.00</code> explícito o sobregiro negativo). Las cuentas bancarias generan su partida contable automáticamente y no deben repetirse en partidas manuales.
              </p>
            </div>
          </div>

          {banks.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl">
              Da de alta tus cuentas bancarias en la pestaña <strong>Tesorería y Bancos</strong> para capturar sus saldos de apertura.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Incluir</th>
                    <th className="py-2 px-3">Cuenta Bancaria</th>
                    <th className="py-2 px-3">Mayor</th>
                    <th className="py-2 px-3">Moneda</th>
                    <th className="py-2 px-3">Saldo Moneda Original</th>
                    <th className="py-2 px-3">TC Cierre (MXN/USD)</th>
                    <th className="py-2 pl-3 text-right">Equivalencia MXN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {banks.map((b) => {
                    const entry = bankEntryByCode.get(b.code);
                    const included = Boolean(entry);
                    const isUsd = b.currency === 'USD';
                    const amt = included ? Number(entry.amount) : 0;
                    const rate = isUsd ? Number(entry?.rate) : 1;
                    const mxn =
                      included && Number.isFinite(amt) && Number.isFinite(rate) && rate > 0
                        ? Math.round(amt * rate * 100) / 100
                        : null;

                    return (
                      <tr key={b.code} className={included ? 'bg-white' : 'bg-slate-50/50 text-slate-400'}>
                        <td className="py-3 pr-3">
                          <input
                            type="checkbox"
                            aria-label={`Incluir banco ${b.code}`}
                            checked={included}
                            disabled={!canEdit}
                            onChange={(e) => toggleBankIncluded(b, e.target.checked)}
                            className="rounded border-slate-300"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-extrabold text-slate-900">{b.label}</p>
                          <p className="text-[11px] text-slate-500">
                            {b.bank_name} · <span className="font-mono">{b.code}</span>
                            {!b.is_active && ' (Inactiva)'}
                          </p>
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-slate-700">{b.account_code}</td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              isUsd ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {b.currency}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            step="0.01"
                            aria-label={`Saldo ${b.code}`}
                            disabled={!canEdit || !included}
                            value={included ? entry.amount : ''}
                            onChange={(e) => updateBankEntry(b, 'amount', e.target.value)}
                            placeholder="0.00"
                            className="w-36 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-slate-900 disabled:bg-slate-100"
                          />
                        </td>
                        <td className="py-3 px-3">
                          {isUsd ? (
                            <input
                              type="number"
                              step="0.0001"
                              min="0"
                              aria-label={`Tipo de cambio ${b.code}`}
                              disabled={!canEdit || !included}
                              value={included ? entry.rate ?? '' : ''}
                              onChange={(e) => updateBankEntry(b, 'rate', e.target.value)}
                              placeholder="Obligatorio > 0"
                              className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs text-slate-900 disabled:bg-slate-100"
                            />
                          ) : (
                            <span className="font-mono text-slate-500">1.0000</span>
                          )}
                        </td>
                        <td className="py-3 pl-3 text-right font-mono font-black text-slate-900">
                          {included ? (mxn !== null ? fmtMxn(mxn) : '—') : 'Sin capturar'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {evaluation.missingActiveBanks.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Para certificar la apertura definitiva deben estar informados todos los bancos activos (incluso con saldo <code>$0.00</code>). Pendientes:{' '}
                <strong>{evaluation.missingActiveBanks.join(', ')}</strong>.
              </span>
            </div>
          )}
        </div>
      )}

      {/* STEP 2: PARTIDAS MANUALES POR SECCIÓN */}
      {step === 'partidas' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 space-y-1.5">
            {OPENING_LINE_SECTIONS.map((sec) => {
              const count = sectionCounts[sec.id] || 0;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold truncate">{sec.label}</p>
                    <p className={`text-[10px] truncate ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                      {sec.hint}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 bg-white/85 border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  {OPENING_SECTION_LABELS[activeSection] || activeSection}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Importes MXN positivos en un solo lado (Cargo o Abono). La referencia y el detalle quedan como evidencia JSON; no crean facturas pagables ni auxiliares operativos.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => addManualLine(activeSection)}
                  disabled={manualEligibleAccounts.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar Partida</span>
                </button>
              )}
            </div>

            {(() => {
              const sectionEntries = (draft.lines || [])
                .map((line, idx) => ({ line, idx }))
                .filter(({ line }) => (line.section || 'otras') === activeSection);

              if (sectionEntries.length === 0) {
                return (
                  <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                    Sin partidas capturadas en esta sección.
                  </div>
                );
              }

              return (
                <div className="space-y-3">
                  {sectionEntries.map(({ line, idx }) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                        <div className="md:col-span-5">
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Cuenta Contable (imputable)
                          </label>
                          <select
                            disabled={!canEdit}
                            value={line.code || ''}
                            onChange={(e) => updateManualLine(idx, { code: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 disabled:bg-slate-100"
                          >
                            <option value="">— Selecciona cuenta —</option>
                            {manualEligibleAccounts.map((a) => (
                              <option key={a.code} value={a.code}>
                                {a.code} · {a.label} ({a.nature === 'debit' ? 'D' : 'A'})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="md:col-span-3">
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Cargo MXN
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={!canEdit}
                            value={line.debit ?? 0}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateManualLine(idx, {
                                debit: val,
                                credit: Number(val) > 0 ? 0 : line.credit,
                              });
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-900 disabled:bg-slate-100"
                          />
                        </div>
                        <div className="md:col-span-3">
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Abono MXN
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={!canEdit}
                            value={line.credit ?? 0}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateManualLine(idx, {
                                credit: val,
                                debit: Number(val) > 0 ? 0 : line.debit,
                              });
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-900 disabled:bg-slate-100"
                          />
                        </div>
                        <div className="md:col-span-1 flex justify-end">
                          {canEdit && (
                            <button
                              type="button"
                              aria-label="Eliminar partida"
                              onClick={() => removeManualLine(idx)}
                              className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 bg-transparent border-none cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={line.reference || ''}
                          onChange={(e) => updateManualLine(idx, { reference: e.target.value })}
                          placeholder="Referencia documental (ej. Balanza cierre, auxiliar CxC)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 disabled:bg-slate-100"
                        />
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={line.detail || ''}
                          onChange={(e) => updateManualLine(idx, { detail: e.target.value })}
                          placeholder="Detalle o evidencia de la partida"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 disabled:bg-slate-100"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* STEP 3: BODEGAS (CANALES) E INVENTARIOS */}
      {step === 'inventarios' && (
        <div className="space-y-5">
          {/* 3A. Warehouse Channel Classification */}
          <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Clasificación de Bodegas (Central vs. Consignación PRO)
                </h3>
                <p className="text-xs text-slate-500">
                  Confirma manualmente el canal de cada bodega activa. El sistema nunca infiere el canal por nombre.
                  {inventoryActive && ' Bloqueado tras activar costos comerciales.'}
                </p>
              </div>
              {inventoryActive && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200">
                  <Lock className="w-3 h-3" /> Canales congelados
                </span>
              )}
            </div>

            {warehouses.length === 0 ? (
              <p className="text-xs text-slate-400">No se encontraron bodegas activas.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {warehouses.map((wh) => {
                  const current = channelByWarehouse.get(wh.id);
                  return (
                    <div
                      key={wh.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-black text-slate-900">{wh.name}</p>
                        {!current && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                            Sin clasificar
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          aria-label={`Canal de ${wh.name}`}
                          disabled={!canEditCommercialStock}
                          value={current?.channel || ''}
                          onChange={(e) => setWarehouseChannel(wh.id, e.target.value, null)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 disabled:bg-slate-100"
                        >
                          <option value="">— Selecciona canal —</option>
                          <option value="central">Bodega Central</option>
                          <option value="pro">Consignación PRO</option>
                        </select>

                        {current?.channel === 'pro' && (
                          <select
                            aria-label={`Distribuidor PRO de ${wh.name}`}
                            disabled={!canEditCommercialStock}
                            value={current.pro_id || ''}
                            onChange={(e) => setWarehouseChannel(wh.id, 'pro', e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 disabled:bg-slate-100"
                          >
                            <option value="">— Distribuidor PRO activo —</option>
                            {activeDistributors.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.full_name || d.email || d.id}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3B. Stock Cutoff Reconstruction & Dual Cost Table */}
          <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Existencias al Corte · Costo Comercial vs. Costo Contable
                </h3>
                <p className="text-xs text-slate-500">
                  El <strong>costo comercial</strong> (<code>cost</code> / capas PRO) alimenta rentabilidad operativa. El{' '}
                  <strong>costo contable</strong> (<code>book_cost</code>, uniforme por SKU) valúa el asiento contable de apertura.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={loadingSnapshot || !draft.starts}
                  onClick={handleLoadSnapshot}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 font-extrabold text-xs border border-slate-200 cursor-pointer disabled:opacity-50"
                >
                  {loadingSnapshot ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Reconstruir existencias al corte</span>
                </button>
                {canEditCommercialStock && snapshotRows.length > 0 && (
                  <button
                    type="button"
                    onClick={applySnapshotToDraft}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Cargar {snapshotRows.length} filas del corte</span>
                  </button>
                )}
              </div>
            </div>

            {snapshotMeta?.message && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
                  snapshotMeta.preCutoff
                    ? 'bg-blue-50 border-blue-200 text-blue-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{snapshotMeta.message}</span>
              </div>
            )}

            {snapshotComparison && !snapshotComparison.matches && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1">
                <p className="font-extrabold">
                  Diferencias detectadas frente al corte reconstruido ({snapshotComparison.mismatches.length} bodega/SKU):
                </p>
                {snapshotComparison.negatives.length > 0 && (
                  <p className="text-rose-700 font-bold">
                    Atención: {snapshotComparison.negatives.length} registro(s) presentan existencia reconstruida negativa y deben conciliarse antes de activar.
                  </p>
                )}
                <p className="text-[11px]">
                  Para bodegas PRO puedes dividir un mismo SKU en múltiples capas por recepción siempre que la suma de unidades coincida con el corte.
                </p>
              </div>
            )}

            {snapshotRows.length > 0 && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                <Info className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  El promedio actual mostrado como referencia (<code>avg_cost</code>) es solo informativo; confirma los costos comerciales y contables contra tu archivo de cierre.
                </span>
              </div>
            )}

            {(draft.stock || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Aún no hay filas de inventario cargadas en el borrador. Reconstruye existencias al llegar el corte para comenzar.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-2">Bodega / Canal</th>
                      <th className="py-2 px-2">SKU / Producto</th>
                      <th className="py-2 px-2">Qty</th>
                      <th className="py-2 px-2">Costo Comercial</th>
                      <th className="py-2 px-2">Capa PRO (Fecha / Precio)</th>
                      <th className="py-2 px-2 bg-sky-50/70 text-sky-800">Costo Contable (book_cost)</th>
                      <th className="py-2 px-2 bg-sky-50/70 text-sky-800">Cuenta Inventario</th>
                      <th className="py-2 pl-2 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(draft.stock || []).map((row, idx) => {
                      const ch = channelByWarehouse.get(row.warehouse_id);
                      const isPro = ch?.channel === 'pro';
                      const prod = productsById[row.product_id] || {};
                      const whName =
                        warehouses.find((w) => w.id === row.warehouse_id)?.name ||
                        warehousesById[row.warehouse_id] ||
                        row.warehouse_id;
                      return (
                        <tr key={`${row.warehouse_id}-${row.product_id}-${row.origin_line || idx}`}>
                          <td className="py-2.5 pr-2 align-top">
                            <p className="font-bold text-slate-800">{whName}</p>
                            <span
                              className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                isPro
                                  ? 'bg-purple-100 text-purple-800'
                                  : ch?.channel === 'central'
                                  ? 'bg-slate-100 text-slate-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {isPro ? 'PRO' : ch?.channel === 'central' ? 'Central' : 'Sin canal'}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <p className="font-mono font-bold text-slate-900">{prod.sku || row.product_id}</p>
                            <p className="text-[11px] text-slate-500 max-w-[160px] truncate">{prod.name || ''}</p>
                            {prod.book_cost !== undefined && prod.book_cost !== null && (
                              <p className="text-[10px] text-slate-400">
                                Ref. avg_cost: ${fmtNum(prod.book_cost)}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <input
                              type="number"
                              step="1"
                              min="1"
                              disabled={!canEditCommercialStock}
                              value={row.qty ?? ''}
                              onChange={(e) => updateStockRow(idx, { qty: e.target.value })}
                              className="w-16 px-2 py-1 rounded-lg border border-slate-200 font-mono text-xs disabled:bg-slate-100"
                            />
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={!canEditCommercialStock}
                              value={row.cost ?? ''}
                              onChange={(e) => updateStockRow(idx, { cost: e.target.value })}
                              placeholder="Costo comercial"
                              className="w-24 px-2 py-1 rounded-lg border border-slate-200 font-mono text-xs disabled:bg-slate-100"
                            />
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            {isPro ? (
                              <div className="space-y-1">
                                <input
                                  type="date"
                                  disabled={!canEditCommercialStock}
                                  value={row.delivered_on || ''}
                                  onChange={(e) => updateStockRow(idx, { delivered_on: e.target.value })}
                                  className="w-32 px-2 py-1 rounded-lg border border-slate-200 text-[11px] disabled:bg-slate-100"
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  disabled={!canEditCommercialStock}
                                  value={row.price ?? ''}
                                  onChange={(e) => updateStockRow(idx, { price: e.target.value })}
                                  placeholder="Precio PRO"
                                  className="w-32 px-2 py-1 rounded-lg border border-slate-200 font-mono text-[11px] disabled:bg-slate-100"
                                />
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">No aplica (Central)</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 align-top bg-sky-50/40">
                            <div className="space-y-1">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                disabled={!canEdit}
                                value={row.book_cost ?? ''}
                                onChange={(e) => updateStockRow(idx, { book_cost: e.target.value })}
                                placeholder="Uniforme SKU"
                                className="w-24 px-2 py-1 rounded-lg border border-sky-200 bg-white font-mono text-xs disabled:bg-slate-100"
                              />
                              {canEdit && row.book_cost && (
                                <button
                                  type="button"
                                  onClick={() => applyBookCostToSku(row.product_id, row.book_cost)}
                                  className="block text-[10px] font-bold text-sky-700 hover:underline bg-transparent border-none p-0 cursor-pointer"
                                >
                                  Copiar a este SKU
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 align-top bg-sky-50/40">
                            <select
                              disabled={!canEdit}
                              value={row.account_code || ''}
                              onChange={(e) => updateStockRow(idx, { account_code: e.target.value })}
                              className="w-36 px-2 py-1 rounded-lg border border-sky-200 bg-white text-[11px] font-bold disabled:bg-slate-100"
                            >
                              <option value="">— Cuenta Inv. —</option>
                              {inventoryEligibleAccounts.map((a) => (
                                <option key={a.code} value={a.code}>
                                  {a.code} · {a.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 pl-2 align-top text-right whitespace-nowrap">
                            {canEditCommercialStock && isPro && (
                              <button
                                type="button"
                                title="Dividir en otra capa PRO"
                                onClick={() => splitProLayer(idx)}
                                className="p-1.5 rounded-lg text-purple-700 hover:bg-purple-50 bg-transparent border-none cursor-pointer"
                              >
                                <Split className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canEditCommercialStock && (
                              <button
                                type="button"
                                title="Quitar fila"
                                onClick={() => removeStockRow(idx)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 bg-transparent border-none cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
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
      )}

      {/* STEP 4: PÓLIZA CALCULADA Y CHECKLIST DE CERTIFICACIÓN */}
      {step === 'resumen' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-white/85 border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div>
              <h3 className="text-sm font-black text-slate-900">Requisitos para Certificación Definitiva</h3>
              <p className="text-[11px] text-slate-500">
                La certificación definitiva genera el evento contable y publica la póliza de apertura inmutable en una sola transacción. No cierres el mes inicial antes de finalizar.
              </p>
            </div>

            <div className="space-y-2">
              {evaluation.finalChecklist.map((item) => (
                <div
                  key={item.id}
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 ${
                    item.ok
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  {item.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <span className="font-semibold">{item.label}</span>
                </div>
              ))}
            </div>

            {!canApprove && !isFinal && (
              <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900">
                Tu rol de Contabilidad puede capturar y guardar borradores provisionales ilimitados. La activación de costos comerciales y la certificación definitiva corresponden exclusivamente a Dirección.
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-white/85 border border-slate-200 rounded-2xl p-5 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Asiento Calculado de Apertura ({previewLines.length} líneas)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Vista de solo lectura (bancos + inventario contable agrupado + partidas manuales). Nunca se reenvía como partidas manuales.
                </p>
              </div>
            </div>

            {previewLines.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                Aún no hay partidas calculadas en el asiento de apertura.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-2">Cuenta</th>
                      <th className="py-2 px-2">Referencia / Sección</th>
                      <th className="py-2 px-2 text-right">Cargo MXN</th>
                      <th className="py-2 pl-2 text-right">Abono MXN</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewLines.map((l, i) => {
                      const acct = accountsByCode.get(l.code);
                      return (
                        <tr key={`${l.code}-${i}`}>
                          <td className="py-2 pr-2">
                            <span className="font-mono font-bold text-slate-900">{l.code}</span>{' '}
                            <span className="text-slate-600">{acct?.label || ''}</span>
                          </td>
                          <td className="py-2 px-2 text-[11px] text-slate-500">
                            {l.section ? `${OPENING_SECTION_LABELS[l.section] || l.section}` : 'Automática'}
                            {l.reference ? ` · ${l.reference}` : ''}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-slate-900">
                            {Number(l.debit) > 0 ? fmtMxn(l.debit) : '—'}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono font-bold text-slate-900">
                            {Number(l.credit) > 0 ? fmtMxn(l.credit) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 font-black text-slate-900">
                      <td colSpan={2} className="py-2.5 pr-2">
                        Total Asiento
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">{fmtMxn(evaluation.totalDebit)}</td>
                      <td className="py-2.5 pl-2 text-right font-mono">{fmtMxn(evaluation.totalCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for Dirección Actions */}
      {confirmModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-100">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">
                {confirmModal === 'activate_inventory'
                  ? 'Confirmar Activación de Costos de Inventario'
                  : 'Confirmar Certificación Definitiva'}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 bg-transparent border-none cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {confirmModal === 'activate_inventory' ? (
              <div className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
                <p>
                  Esta es una acción <strong>única e irreversible</strong> (usa la Revisión #{serverRevision} guardada).
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Inicializa saldos comerciales centrales y capas PRO por recepción.</li>
                  <li>No modifica existencias físicas ni <code>products.avg_cost</code>.</li>
                  <li>Reprocesa en orden los movimientos posteriores al corte ({draft.starts}) y libera bloqueos resueltos.</li>
                  <li>Ejecutar preferentemente en una ventana tranquila (usa bloqueo <code>NOWAIT</code>).</li>
                </ul>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
                <p>
                  Vas a certificar la <strong>Apertura Definitiva</strong> con la Revisión #{serverRevision} guardada (Cargos = Abonos ={' '}
                  <strong className="font-mono">{fmtMxn(evaluation.totalDebit)} MXN</strong>).
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Genera el evento contable y publica la póliza de apertura inmutable en el libro mayor.</li>
                  <li>Bloquea cualquier edición posterior de la apertura inicial.</li>
                  <li>Confirma solo después de conciliar auxiliares y cierre con el despacho contable.</li>
                </ul>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border-none cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDirectorAction}
                className={`px-4 py-2 rounded-xl text-white font-extrabold text-xs border-none cursor-pointer ${
                  confirmModal === 'activate_inventory'
                    ? 'bg-slate-900 hover:bg-slate-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {confirmModal === 'activate_inventory'
                  ? 'Sí, Activar Inventarios'
                  : 'Sí, Certificar Definitiva'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
