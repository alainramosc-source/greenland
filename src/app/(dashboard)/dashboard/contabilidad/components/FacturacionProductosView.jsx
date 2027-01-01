'use client';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Filter,
  Loader2,
  Package,
  RefreshCw,
  Save,
  Search,
  Upload,
} from 'lucide-react';
import {
  CFDI_PAGE_SIZE,
  CFDI_TAX_OBJECTS,
  BILLING_IVA_RATE_OPTIONS,
  BILLING_PROCEDENCIA_OPTIONS,
  normalizeBillingProductRow,
  buildBillingProductSaveRow,
  parseContpaqProductsTxt,
  parseEquivalenceRulesText,
  matchContpaqImportToProducts,
} from '@/lib/accounting-cfdi.mjs';

const EMPTY_FALLBACK_PRODUCTS = [];

export default function FacturacionProductosView({
  canCapture = false,
  fallbackProducts = EMPTY_FALLBACK_PRODUCTS,
  onLoadBillingCatalog = null,
  onLoadAllBillingCatalogProducts = null,
  onSaveBillingCatalog = null,
}) {
  const [serverMode, setServerMode] = useState(false);
  const [rpcMissing, setRpcMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  // Filters & cursor pagination
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [cursors, setCursors] = useState([null]);
  const [nextCursor, setNextCursor] = useState(null);

  // Page rows + server-computed KPIs
  const [rows, setRows] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);

  // Local edits keyed by product UUID (only modified rows)
  const [editsById, setEditsById] = useState({});
  const [savingBatch, setSavingBatch] = useState(false);

  // Bulk SAT key importer state (CONTPAQi TXT/CSV)
  const [showImporter, setShowImporter] = useState(false);
  const [rawImportText, setRawImportText] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [equivalenceText, setEquivalenceText] = useState('');
  const [importCatalogPool, setImportCatalogPool] = useState(null);
  const [loadingImportCatalog, setLoadingImportCatalog] = useState(false);
  const [selectedProposalIds, setSelectedProposalIds] = useState({});
  const [importingBatch, setImportingBatch] = useState(false);
  const [importFeedback, setImportFeedback] = useState(null);

  const syntheticNormalized = useMemo(
    () =>
      (fallbackProducts || []).map((p, idx) =>
        normalizeBillingProductRow({
          id: p.id || `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
          sku: p.sku,
          name: p.name || p.description || '',
          product_key: p.product_key || null,
          unit_key: p.unit_key || null,
          tax_object: p.tax_object || null,
          iva_rate: p.iva_rate ?? null,
          procedencia: p.procedencia || (p.requires_pedimento ? 'imported' : 'national'),
          revision: p.revision ?? 0,
        })
      ),
    [fallbackProducts]
  );

  const loadPage = useCallback(
    async ({ after = null, search = appliedSearch, pending = pendingOnly } = {}) => {
      if (!onLoadBillingCatalog) {
        setServerMode(false);
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await onLoadBillingCatalog({
          kind: 'products',
          filters: { search, pending },
          after,
          limit: CFDI_PAGE_SIZE,
        });
        if (res.rpcMissing) {
          setRpcMissing(true);
          setServerMode(false);
          return;
        }
        if (!res.ok) {
          setErrorMsg(res.error || 'No se pudo cargar el catálogo fiscal de productos.');
          return;
        }
        setRpcMissing(false);
        setServerMode(true);
        const data = res.data || {};
        const items = Array.isArray(data.items) ? data.items.map(normalizeBillingProductRow) : [];
        setRows(items);
        setTotalCount(Number(data.total_count ?? items.length));
        setPendingCount(Number(data.pending_count ?? items.filter((r) => !r.ready).length));
        setNextCursor(data.next_cursor || null);
      } finally {
        setLoading(false);
      }
    },
    [onLoadBillingCatalog, appliedSearch, pendingOnly]
  );

  useEffect(() => {
    loadPage({ after: null, search: appliedSearch, pending: pendingOnly });
  }, [loadPage, appliedSearch, pendingOnly]);

  const effectiveRows = useMemo(() => {
    if (serverMode) return rows;
    const q = appliedSearch.trim().toLowerCase();
    return syntheticNormalized.filter((r) => {
      if (pendingOnly && r.ready) return false;
      if (q && !`${r.sku} ${r.name}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [serverMode, rows, syntheticNormalized, appliedSearch, pendingOnly]);

  const effectiveTotal = serverMode ? totalCount : effectiveRows.length;
  const effectivePending = serverMode ? pendingCount : effectiveRows.filter((r) => !r.ready).length;
  const effectiveReady = Math.max(0, effectiveTotal - effectivePending);

  const handleApplyFilters = (e) => {
    if (e) e.preventDefault();
    setCursors([null]);
    setAppliedSearch(searchInput.trim());
  };

  const handleTogglePending = (checked) => {
    setCursors([null]);
    setPendingOnly(checked);
  };

  const handleFieldChange = (row, field, value) => {
    setEditsById((prev) => {
      const current = prev[row.id] || {
        id: row.id,
        sku: row.sku,
        revision: row.revision,
        product_key: row.product_key ?? '',
        unit_key: row.unit_key ?? '',
        tax_object: row.tax_object ?? '',
        iva_rate: row.iva_rate ?? '',
        procedencia: row.procedencia ?? '',
      };
      const next = { ...current, [field]: value };
      // Contract Entrega 03: changing tax_object away from '02' MUST clear iva_rate to null
      if (field === 'tax_object' && value !== '02') {
        next.iva_rate = '';
      }
      return { ...prev, [row.id]: next };
    });
  };

  const dirtyList = useMemo(() => Object.values(editsById), [editsById]);

  const handleSaveDirtyBatch = async () => {
    if (!canCapture || dirtyList.length === 0 || savingBatch) return;
    setErrorMsg(null);
    setNotice(null);

    const payloadRows = [];
    for (const draft of dirtyList) {
      const built = buildBillingProductSaveRow(draft);
      if (!built.valid) {
        setErrorMsg(`SKU ${draft.sku}: ${built.errors[0]}`);
        return;
      }
      payloadRows.push(built.row);
    }

    if (!serverMode || !onSaveBillingCatalog) {
      setNotice(
        `Validación local OK (${payloadRows.length} producto(s)). Aplica la migración 20261231062000 para persistir en servidor.`
      );
      setEditsById({});
      return;
    }

    setSavingBatch(true);
    try {
      const res = await onSaveBillingCatalog('products', payloadRows);
      if (!res.ok) {
        const prefix = res.uncertain
          ? 'Respuesta incierta del servidor. Recarga el catálogo antes de reintentar: '
          : 'Error al guardar lote (se conserva tu selección para corrección): ';
        setErrorMsg(`${prefix}${res.error || 'No se pudo completar el guardado.'}`);
        return;
      }
      setEditsById({});
      setNotice(`Se guardaron ${res.saved.length || payloadRows.length} producto(s) en el catálogo fiscal.`);
      setCursors([null]);
      await loadPage({ after: null, search: appliedSearch, pending: pendingOnly });
    } finally {
      setSavingBatch(false);
    }
  };

  // Bulk Importer: hydrate full catalog (paginated) on open so matches are never capped at 50
  const handleToggleImporter = async () => {
    const nextOpen = !showImporter;
    setShowImporter(nextOpen);
    setImportFeedback(null);
    if (nextOpen && serverMode && onLoadAllBillingCatalogProducts && importCatalogPool === null) {
      setLoadingImportCatalog(true);
      const res = await onLoadAllBillingCatalogProducts();
      setLoadingImportCatalog(false);
      if (res.ok) {
        setImportCatalogPool(res.items.map(normalizeBillingProductRow));
      } else {
        setImportFeedback({ type: 'error', text: res.error || 'No se pudo leer el catálogo completo para previsualizar.' });
      }
    }
  };

  const handleImportFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    const text = await file.text();
    setRawImportText(text);
    setImportFeedback(null);
  };

  const parsedImport = useMemo(() => {
    if (!rawImportText.trim()) return { rows: [], skipped: [], errors: [] };
    return parseContpaqProductsTxt(rawImportText);
  }, [rawImportText]);

  const equivalenceMap = useMemo(() => parseEquivalenceRulesText(equivalenceText), [equivalenceText]);

  const importMatch = useMemo(() => {
    const pool = serverMode ? importCatalogPool || rows : syntheticNormalized;
    return matchContpaqImportToProducts(parsedImport.rows, pool, equivalenceMap);
  }, [parsedImport.rows, serverMode, importCatalogPool, rows, syntheticNormalized, equivalenceMap]);

  const proposalSelectionSignature = useMemo(
    () =>
      importMatch.proposals
        .map((p) => `${p.id}:${p.proposed_product_key}:${p.hasConflict ? 1 : 0}:${p.unchanged ? 1 : 0}`)
        .join('|'),
    [importMatch.proposals]
  );

  useEffect(() => {
    const nextSel = {};
    for (const p of importMatch.proposals) {
      if (!p.hasConflict && !p.unchanged) {
        nextSel[p.id] = true;
      }
    }
    setSelectedProposalIds(nextSel);
  }, [proposalSelectionSignature]);

  const confirmedProposals = useMemo(
    () => importMatch.proposals.filter((p) => selectedProposalIds[p.id] && !p.hasConflict),
    [importMatch.proposals, selectedProposalIds]
  );

  const handleApplyBulkImport = async () => {
    if (!canCapture || confirmedProposals.length === 0 || importingBatch) return;
    setImportFeedback(null);

    const payloadRows = [];
    for (const prop of confirmedProposals) {
      // Contract Entrega 03: send ONLY { id, sku, revision, product_key } (never unit/price/IVA)
      const built = buildBillingProductSaveRow(
        {
          id: prop.id,
          sku: prop.sku,
          revision: prop.revision,
          product_key: prop.proposed_product_key,
        },
        { keyOnly: true }
      );
      if (!built.valid) {
        setImportFeedback({ type: 'error', text: `${prop.sku}: ${built.errors[0]}` });
        return;
      }
      payloadRows.push(built.row);
    }

    if (!serverMode || !onSaveBillingCatalog) {
      setImportFeedback({
        type: 'ok',
        text: `Vista previa validada (${payloadRows.length} ClaveProdServ listas). Aplica la migración 20261231062000 para persistir en servidor.`,
      });
      return;
    }

    setImportingBatch(true);
    try {
      const res = await onSaveBillingCatalog('products', payloadRows);
      if (!res.ok) {
        setImportFeedback({
          type: 'error',
          text: res.uncertain
            ? `Respuesta incierta del servidor. Recarga el catálogo antes de reintentar: ${res.error}`
            : `No se aplicó el lote (tu selección se conserva intacta): ${res.error}`,
        });
        return;
      }
      setImportFeedback({
        type: 'ok',
        text: `Se importaron ${res.saved.length || payloadRows.length} Clave(s) SAT correctamente (sin tocar unidad, precio ni IVA).`,
      });
      setImportCatalogPool(null);
      setCursors([null]);
      await loadPage({ after: null, search: appliedSearch, pending: pendingOnly });
      if (onLoadAllBillingCatalogProducts) {
        const refreshed = await onLoadAllBillingCatalogProducts();
        if (refreshed.ok) setImportCatalogPool(refreshed.items.map(normalizeBillingProductRow));
      }
    } finally {
      setImportingBatch(false);
    }
  };

  return (
    <div className="space-y-4">
      {rpcMissing && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-semibold">
          Modo demostración local: las RPC <code>billing_catalog</code> / <code>billing_catalog_save</code> (20261231062000) aún no están aplicadas en este entorno.
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded-2xl bg-white/90 border border-slate-200 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
            Total Productos en Filtro
          </p>
          <p className="text-xl font-black font-mono text-slate-900 mt-0.5">{effectiveTotal}</p>
          <p className="text-[11px] text-slate-500">Calculado en {serverMode ? 'PostgreSQL' : 'borrador local'}</p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white/90 border border-slate-200 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-600">
            Pendientes de Configurar SAT
          </p>
          <p className="text-xl font-black font-mono text-amber-700 mt-0.5">{effectivePending}</p>
          <p className="text-[11px] text-slate-500">Bloquean preparación CFDI hasta completarse</p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white/90 border border-slate-200 shadow-xs">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
            Listos para Facturar CFDI 4.0
          </p>
          <p className="text-xl font-black font-mono text-emerald-700 mt-0.5">{effectiveReady}</p>
          <p className="text-[11px] text-slate-500">Clave SAT, unidad, objeto, tasa y procedencia completos</p>
        </div>
      </div>

      {/* Action Bar & Filters */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[#6a9a04]" />
            <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
              Catálogo Fiscal de Productos (Fuente Única SAT)
            </h3>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                serverMode
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {serverMode ? 'Persistente (DB)' : 'Demo local'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleImporter}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 font-extrabold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{showImporter ? 'Ocultar Importador TXT/CSV' : 'Importar Claves SAT (TXT/CSV)'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCursors([null]);
                loadPage({ after: null, search: appliedSearch, pending: pendingOnly });
              }}
              disabled={loading}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Recargar</span>
            </button>
            {canCapture && (
              <button
                type="button"
                disabled={dirtyList.length === 0 || savingBatch}
                onClick={handleSaveDirtyBatch}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#598203] text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
              >
                {savingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Guardar cambios ({dirtyList.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Search + Pending filter + Cursor pagination */}
        <form onSubmit={handleApplyFilters} className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Buscar producto fiscal"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar por SKU o nombre..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold border-none cursor-pointer"
            >
              Buscar
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={pendingOnly}
                onChange={(e) => handleTogglePending(e.target.checked)}
                className="accent-amber-600"
              />
              <Filter className="w-3 h-3 text-amber-700" />
              <span>Pendientes de configurar SAT</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={cursors.length <= 1 || loading}
              onClick={() => {
                if (cursors.length <= 1) return;
                const prevStack = cursors.slice(0, -1);
                setCursors(prevStack);
                loadPage({ after: prevStack[prevStack.length - 1] ?? null, search: appliedSearch, pending: pendingOnly });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
            <span className="font-bold text-slate-600">Pág. {cursors.length}</span>
            <button
              type="button"
              disabled={!nextCursor || loading}
              onClick={() => {
                if (!nextCursor) return;
                setCursors((prev) => [...prev, nextCursor]);
                loadPage({ after: nextCursor, search: appliedSearch, pending: pendingOnly });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold border-none cursor-pointer disabled:opacity-40"
            >
              Siguiente <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>

        {errorMsg && (
          <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {notice && (
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* BULK IMPORTER PANEL (CONTPAQi TXT/CSV) */}
      {showImporter && (
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-indigo-700" />
              <h4 className="font-black text-indigo-950 uppercase tracking-wider">
                Importador Masivo de ClaveProdServ SAT (TXT / CSV)
              </h4>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">
              Solo importa Clave SAT (8 dígitos) · Nunca infiere unidad, precio ni IVA
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="space-y-2">
              <label className="block text-[10px] font-extrabold uppercase text-indigo-900">
                1. Cargar archivo TXT/CSV o pegar listado (Código + Clave SAT)
              </label>
              <input
                type="file"
                aria-label="Archivo TXT o CSV de productos"
                accept=".txt,.csv,.tsv,text/plain,text/csv"
                onChange={handleImportFileUpload}
                className="block w-full text-xs file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-900 file:text-white file:font-bold"
              />
              {importFileName && (
                <p className="text-[11px] text-indigo-800 font-semibold">Archivo cargado: {importFileName}</p>
              )}
              <textarea
                aria-label="Contenido TXT o CSV de claves SAT"
                rows={4}
                value={rawImportText}
                onChange={(e) => setRawImportText(e.target.value)}
                placeholder={'Codigo\tNombre\tClave SAT\nSKU-01\tProducto ejemplo\t56101519'}
                className="w-full p-2.5 rounded-xl border border-indigo-200 bg-white font-mono text-[11px]"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-[10px] font-extrabold uppercase text-indigo-900">
                2. Reglas de equivalencia histórica (opcional, una por línea: COD_HIST=SKU1, SKU2)
              </label>
              <textarea
                aria-label="Reglas de equivalencia histórica"
                rows={5}
                value={equivalenceText}
                onChange={(e) => setEquivalenceText(e.target.value)}
                placeholder={'# Ejemplo configurable por empresa:\nFAM-A=SKU-01, SKU-02'}
                className="w-full p-2.5 rounded-xl border border-indigo-200 bg-white font-mono text-[11px]"
              />
              <p className="text-[11px] text-indigo-800">
                Cada SKU destino requiere confirmación explícita antes de guardarse. Los códigos repetidos con distinta clave se marcan en conflicto y no se aplican.
              </p>
            </div>
          </div>

          {loadingImportCatalog && (
            <p className="text-[11px] text-indigo-800 font-semibold flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cargando catálogo completo de productos (paginado)...
            </p>
          )}

          {parsedImport.errors.length > 0 && (
            <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
              {parsedImport.errors[0]}
            </div>
          )}

          {importFeedback && (
            <div
              role={importFeedback.type === 'error' ? 'alert' : 'status'}
              className={`p-2.5 rounded-xl border font-semibold ${
                importFeedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              {importFeedback.text}
            </div>
          )}

          {(importMatch.proposals.length > 0 || importMatch.unmatched.length > 0 || importMatch.conflicts.length > 0) && (
            <div className="space-y-2.5 bg-white rounded-xl border border-indigo-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-extrabold text-slate-800">
                  Vista previa: {importMatch.proposals.length} coincidencia(s) · {importMatch.conflicts.length} conflicto(s) ·{' '}
                  {importMatch.unmatched.length} sin empate
                </p>
                {canCapture && (
                  <button
                    type="button"
                    disabled={confirmedProposals.length === 0 || importingBatch}
                    onClick={handleApplyBulkImport}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-900 hover:bg-indigo-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                  >
                    {importingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Guardar claves confirmadas ({confirmedProposals.length})</span>
                  </button>
                )}
              </div>

              {importMatch.conflicts.length > 0 && (
                <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-[11px]">
                  <strong>Conflictos detectados (excluidos):</strong>{' '}
                  {importMatch.conflicts.map((c) => `${c.sku} (${c.keys.join(' vs ')})`).join('; ')}
                </div>
              )}

              {importMatch.proposals.length > 0 && (
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-[11px] text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-400">
                        <th className="py-1.5 px-2 w-8">Aplicar</th>
                        <th className="py-1.5 px-2">SKU Portal</th>
                        <th className="py-1.5 px-2">Origen Archivo</th>
                        <th className="py-1.5 px-2">Clave Actual</th>
                        <th className="py-1.5 px-2">Clave Propuesta</th>
                        <th className="py-1.5 px-2">Empate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importMatch.proposals.map((p) => (
                        <tr key={p.id} className={p.hasConflict ? 'bg-rose-50/70' : ''}>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Confirmar clave SAT para ${p.sku}`}
                              disabled={p.hasConflict || !canCapture}
                              checked={Boolean(selectedProposalIds[p.id]) && !p.hasConflict}
                              onChange={(e) =>
                                setSelectedProposalIds((prev) => ({ ...prev, [p.id]: e.target.checked }))
                              }
                            />
                          </td>
                          <td className="py-1.5 px-2 font-mono font-black text-slate-900">
                            {p.sku} <span className="font-sans font-normal text-slate-500">· {p.name}</span>
                          </td>
                          <td className="py-1.5 px-2 font-mono text-slate-600">{p.source_code}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-500">{p.current_product_key || '—'}</td>
                          <td className="py-1.5 px-2 font-mono font-black text-indigo-900">{p.proposed_product_key}</td>
                          <td className="py-1.5 px-2">
                            {p.hasConflict ? (
                              <span className="text-rose-700 font-bold">Conflicto</span>
                            ) : p.unchanged ? (
                              <span className="text-slate-400">Sin cambio</span>
                            ) : p.match_type === 'equivalence' ? (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold">Equivalencia</span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">Exacto</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {importMatch.unmatched.length > 0 && (
                <details className="text-[11px] text-slate-600">
                  <summary className="cursor-pointer font-bold">
                    Ver {importMatch.unmatched.length} código(s) sin empate en el portal
                  </summary>
                  <ul className="mt-1 space-y-0.5 pl-4 list-disc font-mono">
                    {importMatch.unmatched.slice(0, 50).map((u, idx) => (
                      <li key={idx}>
                        {u.source_code} ({u.product_key}) — {u.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      {/* Editable Products Fiscal Table */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-3">SKU / Producto</th>
                <th className="py-2.5 px-2">Clave SAT (8 díg.)</th>
                <th className="py-2.5 px-2">Unidad SAT</th>
                <th className="py-2.5 px-2">Objeto Impuesto</th>
                <th className="py-2.5 px-2">Tasa IVA</th>
                <th className="py-2.5 px-2">Procedencia</th>
                <th className="py-2.5 px-3 text-center">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && effectiveRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin inline mr-2" />
                    Cargando productos fiscales...
                  </td>
                </tr>
              ) : effectiveRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400 font-semibold">
                    No hay productos que coincidan con el filtro actual.
                  </td>
                </tr>
              ) : (
                effectiveRows.map((row) => {
                  const edit = editsById[row.id];
                  const isDirty = Boolean(edit);
                  const valKey = edit ? edit.product_key : row.product_key ?? '';
                  const valUnit = edit ? edit.unit_key : row.unit_key ?? '';
                  const valObj = edit ? edit.tax_object : row.tax_object ?? '';
                  const valIva = edit ? edit.iva_rate : row.iva_rate ?? '';
                  const valProc = edit ? edit.procedencia : row.procedencia ?? '';
                  const ivaDisabled = !canCapture || valObj !== '02';

                  return (
                    <tr key={row.id} className={isDirty ? 'bg-lime-50/60' : 'hover:bg-slate-50/60'}>
                      <td className="py-2 px-3">
                        <p className="font-mono font-black text-slate-900">{row.sku}</p>
                        <p className="text-[11px] text-slate-500 max-w-[220px] truncate" title={row.name}>
                          {row.name}
                        </p>
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          maxLength={8}
                          disabled={!canCapture}
                          aria-label={`Clave SAT ${row.sku}`}
                          value={valKey}
                          onChange={(e) => handleFieldChange(row, 'product_key', e.target.value.replace(/\D/g, ''))}
                          placeholder="8 dígitos"
                          className="w-24 px-2 py-1 rounded-lg border border-slate-200 font-mono text-xs bg-white disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          maxLength={3}
                          disabled={!canCapture}
                          aria-label={`Unidad SAT ${row.sku}`}
                          value={valUnit}
                          onChange={(e) => handleFieldChange(row, 'unit_key', e.target.value.toUpperCase())}
                          placeholder="H87"
                          className="w-16 px-2 py-1 rounded-lg border border-slate-200 font-mono text-xs bg-white disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <select
                          disabled={!canCapture}
                          aria-label={`Objeto impuesto ${row.sku}`}
                          value={valObj}
                          onChange={(e) => handleFieldChange(row, 'tax_object', e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs max-w-[155px] disabled:bg-slate-100"
                        >
                          <option value="">Sin definir</option>
                          {CFDI_TAX_OBJECTS.map((o) => (
                            <option key={o.code} value={o.code}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <select
                          disabled={ivaDisabled}
                          aria-label={`Tasa IVA ${row.sku}`}
                          value={valObj === '02' ? valIva : ''}
                          onChange={(e) => handleFieldChange(row, 'iva_rate', e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs disabled:bg-slate-100 disabled:text-slate-400"
                        >
                          <option value="">{valObj === '02' ? 'Elegir...' : 'N/A'}</option>
                          {BILLING_IVA_RATE_OPTIONS.map((t) => (
                            <option key={t.code} value={t.code}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <select
                          disabled={!canCapture}
                          aria-label={`Procedencia ${row.sku}`}
                          value={valProc}
                          onChange={(e) => handleFieldChange(row, 'procedencia', e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs max-w-[150px] disabled:bg-slate-100"
                        >
                          <option value="">Sin definir</option>
                          {BILLING_PROCEDENCIA_OPTIONS.map((pr) => (
                            <option key={pr.code} value={pr.code}>
                              {pr.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        {isDirty ? (
                          <span className="px-2 py-0.5 rounded-full bg-lime-100 text-lime-900 border border-lime-300 text-[10px] font-extrabold">
                            Editado
                          </span>
                        ) : row.ready ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                            Listo CFDI
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-extrabold">
                            Pendiente SAT
                          </span>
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
    </div>
  );
}
