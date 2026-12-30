'use client';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  FileCode2,
  UploadCloud,
  Search,
  Filter,
  Eye,
  Download,
  AlertTriangle,
  CheckCircle2,
  Info,
  ChevronLeft,
  ChevronRight,
  X,
  Loader2,
  RefreshCw,
  ShieldAlert,
  FileArchive,
  FlaskConical,
} from 'lucide-react';
import {
  FISCAL_PAGE_SIZE,
  FISCAL_VAULT_LIMITS,
  CFDI_TYPE_META,
  CFDI_DIRECTION_META,
  SAT_STATUS_META,
  IMPORT_RESULT_META,
  createEmptyFiscalFilters,
  generateFiscalRequestId,
  formatBytes,
  validateVaultUploadFiles,
  organizeFiscalSummary,
  createSyntheticFiscalPreviewData,
} from '@/lib/accounting-fiscal-vault.mjs';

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

const fmtDateTime = (iso) => {
  if (!iso) return '—';
  // CFDI timestamps are local wall times without an offset.
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(iso)) return iso.replace('T', ' ');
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

export default function BovedaFiscalTab({
  canCapture = false,
  onLoadFiscalDocuments,
  onLoadFiscalSummary,
  onLoadFiscalDocument,
  onImportFiscalFiles,
}) {
  const [rpcPendingMigration, setRpcPendingMigration] = useState(false);
  const [syntheticMode, setSyntheticMode] = useState(false);

  // Filters & cursor pagination (50 per page)
  const [filters, setFilters] = useState(() => createEmptyFiscalFilters());
  const [appliedFilters, setAppliedFilters] = useState(() => createEmptyFiscalFilters());
  const [cursorStack, setCursorStack] = useState([null]); // stack of cursors for Back navigation
  const [nextCursor, setNextCursor] = useState(null);
  const [items, setItems] = useState([]);
  const [summaryData, setSummaryData] = useState(null);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState(null);

  // Upload state
  const [dragActive, setDragActive] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploadRequestId, setUploadRequestId] = useState(null);
  const [uploadValidationErrors, setUploadValidationErrors] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [uploadUncertain, setUploadUncertain] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [batchResult, setBatchResult] = useState(null);
  const [batchPage, setBatchPage] = useState(1);

  // Detail modal/drawer
  const [detailUuid, setDetailUuid] = useState(null);
  const detailSeq = useRef(0);
  const [detailData, setDetailData] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState(null);

  const querySeqRef = useRef(0);
  const fileInputRef = useRef(null);
  const syntheticDataset = useMemo(() => createSyntheticFiscalPreviewData(), []);

  const currentPageIndex = cursorStack.length - 1;
  const currentCursor = cursorStack[currentPageIndex] ?? null;

  const fetchVaultPage = useCallback(
    async (activeFilters, cursor, fetchSummaryToo = true) => {
      const seq = ++querySeqRef.current;
      setListError(null);

      if (syntheticMode) {
        const filtered = syntheticDataset.documents.filter((doc) => {
          if (activeFilters.from && String(doc.issued_at).slice(0, 10) < activeFilters.from) return false;
          if (activeFilters.to && String(doc.issued_at).slice(0, 10) > activeFilters.to) return false;
          if (activeFilters.direction && doc.direction !== activeFilters.direction) return false;
          if (activeFilters.type && doc.type !== activeFilters.type) return false;
          if (activeFilters.currency && doc.currency !== activeFilters.currency.toUpperCase()) return false;
          if (activeFilters.sat_status && doc.sat_status !== activeFilters.sat_status) return false;
          if (activeFilters.rfc) {
            const needle = activeFilters.rfc.trim().toUpperCase();
            if (!doc.issuer_rfc.includes(needle) && !doc.receiver_rfc.includes(needle)) return false;
          }
          if (activeFilters.uuid && !doc.uuid.toUpperCase().includes(activeFilters.uuid.trim().toUpperCase())) {
            return false;
          }
          return true;
        });
        setItems(filtered);
        setNextCursor(null);
        setSummaryData(syntheticDataset.summary);
        setLoadingList(false);
        return;
      }

      if (!onLoadFiscalDocuments || !onLoadFiscalSummary) return;
      setLoadingList(true);
      try {
        const docsRes = await onLoadFiscalDocuments(activeFilters, cursor, FISCAL_PAGE_SIZE);
        const sumRes = fetchSummaryToo && docsRes.ok
          ? (docsRes.summary ? {ok:true,data:docsRes.summary} : await onLoadFiscalSummary(activeFilters))
          : null;

        if (seq !== querySeqRef.current) return;
        if (docsRes?.rpcMissing || sumRes?.rpcMissing) {
          setRpcPendingMigration(true);
          setItems([]);
          setSummaryData(null);
          return;
        }
        setRpcPendingMigration(false);
        if (fetchSummaryToo) {
          setCursorStack([docsRes.firstCursor ?? null]);
          setSummaryData(null);
        }

        if (!docsRes.ok) {
          setListError(docsRes.error);
          setItems([]);
          setNextCursor(null);
        } else {
          setItems(docsRes.items || []);
          setNextCursor(docsRes.nextCursor ?? null);
        }

        if (fetchSummaryToo && sumRes) {
          if (sumRes.ok) {
            setSummaryData(sumRes.data);
          } else {
            setListError((prev) => prev || sumRes.error);
          }
        }
      } finally {
        if (seq === querySeqRef.current) setLoadingList(false);
      }
    },
    [syntheticMode, syntheticDataset, onLoadFiscalDocuments, onLoadFiscalSummary]
  );

  useEffect(() => {
    fetchVaultPage(appliedFilters, null, true);
  }, [syntheticMode]);

  const handleApplyFilters = (e) => {
    if (e) e.preventDefault();
    const next = { ...filters };
    setAppliedFilters(next);
    setCursorStack([null]);
    setNextCursor(null);
    fetchVaultPage(next, null, true);
  };

  const handleResetFilters = () => {
    const empty = createEmptyFiscalFilters();
    setFilters(empty);
    setAppliedFilters(empty);
    setCursorStack([null]);
    setNextCursor(null);
    fetchVaultPage(empty, null, true);
  };

  const handleNextPage = () => {
    if (!nextCursor || loadingList) return;
    const nextStack = [...cursorStack, nextCursor];
    setCursorStack(nextStack);
    fetchVaultPage(appliedFilters, nextCursor, false);
  };

  const handlePrevPage = () => {
    if (cursorStack.length <= 1 || loadingList) return;
    const prevStack = cursorStack.slice(0, -1);
    const prevCursor = prevStack[prevStack.length - 1] ?? null;
    setCursorStack(prevStack);
    fetchVaultPage(appliedFilters, prevCursor, false);
  };

  // --- Upload handlers ---
  const acceptSelectedFiles = (fileList) => {
    setUploadError(null);
    setUploadUncertain(false);
    setBatchResult(null);
    const check = validateVaultUploadFiles(fileList);
    setUploadValidationErrors(check.errors);
    if (check.valid) {
      setSelectedFiles(check.files);
      setUploadRequestId(generateFiscalRequestId());
    } else {
      setSelectedFiles([]);
      setUploadRequestId(null);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    if (!canCapture || uploading) return;
    acceptSelectedFiles(e.dataTransfer?.files || []);
  };

  const handleExecuteImport = async () => {
    if (!canCapture || selectedFiles.length === 0 || uploading) return;
    const reqId = uploadRequestId || generateFiscalRequestId();
    setUploadRequestId(reqId);
    setUploadError(null);
    setUploading(true);

    try {
      if (syntheticMode) {
        // Synthetic local preview of batch outcome without touching DB or Storage
        setBatchResult({
          batch_id: `demo-${reqId.slice(0, 8)}`,
          received: selectedFiles.length,
          stored: selectedFiles.length,
          duplicates: 0,
          conflicts: 0,
          rejected: 0,
          files: selectedFiles.map((f, idx) => ({
            filename: f.name,
            status: 'stored',
            uuid: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
            reason: 'Vista previa sintética (no guardado en servidor)',
          })),
        });
        setBatchPage(1);
        setSelectedFiles([]);
        setUploadRequestId(null);
        setUploadUncertain(false);
        return;
      }

      const res = await onImportFiscalFiles(selectedFiles, reqId);
      if (res.ok) {
        setBatchResult(res.data);
        setBatchPage(1);
        setSelectedFiles([]);
        setUploadRequestId(null);
        setUploadUncertain(false);
        setCursorStack([null]);
        fetchVaultPage(appliedFilters, null, true);
      } else if (res.uncertain) {
        // Keep exact same request_id + selectedFiles so accountant can safely retry without duplicating
        setUploadUncertain(true);
        setUploadError(res.error);
      } else {
        setUploadUncertain(false);
        setUploadError(res.error);
        if (res.data?.batch_id) setBatchResult(res.data);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleClearUpload = () => {
    setSelectedFiles([]);
    setUploadRequestId(null);
    setUploadValidationErrors([]);
    setUploadError(null);
    setUploadUncertain(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // --- Detail viewer ---
  const openDocumentDetail = async (uuid) => {
    const seq = ++detailSeq.current;
    setDetailUuid(uuid);
    setDetailData(null);
    setDetailError(null);
    if (syntheticMode) {
      setDetailData(syntheticDataset.detailsByUuid[uuid] || null);
      return;
    }
    if (!onLoadFiscalDocument) return;
    setLoadingDetail(true);
    try {
      const res = await onLoadFiscalDocument(uuid);
      if (seq !== detailSeq.current) return;
      if (res.ok) {
        setDetailData(res.data);
      } else {
        setDetailError(res.error);
      }
    } finally {
      if (seq === detailSeq.current) setLoadingDetail(false);
    }
  };

  const summaryOrganized = useMemo(() => organizeFiscalSummary(summaryData), [summaryData]);
  const batchFiles = Array.isArray(batchResult?.files)
    ? batchResult.files
    : Array.isArray(batchResult?.items)
    ? batchResult.items
    : [];
  const batchPageSize = 10;
  const totalBatchPages = Math.max(1, Math.ceil(batchFiles.length / batchPageSize));
  const visibleBatchFiles = batchFiles.slice((batchPage - 1) * batchPageSize, batchPage * batchPageSize);

  // Pending migration screen with optional synthetic preview toggle
  if (rpcPendingMigration && !syntheticMode) {
    return (
      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-6 text-xs text-amber-950 space-y-3">
        <div className="flex items-center gap-2 font-black text-sm">
          <AlertTriangle className="w-5 h-5 text-amber-600" />
          <span>Bóveda Fiscal XML en espera de migración SQL 071000</span>
        </div>
        <p className="text-amber-900 leading-relaxed">
          La interfaz de Bóveda Fiscal está lista, pero las funciones{' '}
          <code>fiscal_documents</code>, <code>fiscal_summary</code>, <code>fiscal_document</code> y el endpoint{' '}
          <code>/api/contabilidad/boveda/importar</code> aún están en desarrollo en local por Codex.
        </p>
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setSyntheticMode(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Previsualizar interfaz con datos sintéticos (solo local)</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Synthetic Preview Banner */}
      {syntheticMode && (
        <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-300 text-xs text-indigo-950 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-start gap-2.5">
            <FlaskConical className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-black">MODO VISTA PREVIA CON DATOS SINTÉTICOS (NO REALES)</p>
              <p className="text-[11px] text-indigo-900">
                Estás visualizando comprobantes ficticios para revisar la experiencia de Bóveda Fiscal mientras se despliega la migración <code>071000</code>. Ningún archivo se guarda en base de datos ni en Storage.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSyntheticMode(false)}
            className="px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold text-xs border-none cursor-pointer"
          >
            Salir de vista previa
          </button>
        </div>
      )}

      {/* Permanent Fiscal Notice */}
      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <p className="text-[11px] leading-relaxed">
          <strong>Resguardo fiscal privado:</strong> la importación y validación estructural de XML/ZIP no acreditan vigencia ante el SAT (estado inicial: <em>Sin verificar</em>), ni registran automáticamente cobranzas, gastos, ventas o movimientos de inventario. Los comprobantes de nómina son exclusivos de Dirección y Contabilidad autorizadas.
        </p>
      </div>

      {/* Upload Dropzone (capture permission only) */}
      {canCapture && (
        <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <FileArchive className="w-4 h-4 text-[#6a9a04]" />
                <span>Carga Masiva de Comprobantes XML y Paquetes ZIP</span>
              </h2>
              <p className="text-[11px] text-slate-500">
                Sube XML individuales o archivos ZIP descargados del SAT y nómina del despacho. El servidor verifica RFC configurado, timbre, UUID, SHA-256 y duplicados automáticamente.
              </p>
            </div>
          </div>

          {/* Explicit Limits Before Upload */}
          <div className="flex flex-wrap gap-2 text-[10px] font-bold text-slate-600">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100">Formatos: .xml y .zip</span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100">
              Máx. {FISCAL_VAULT_LIMITS.maxFilesPerBatch} archivos / lote
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100">
              Máx. {formatBytes(FISCAL_VAULT_LIMITS.maxSingleFileBytes)} por archivo
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100">
              Máx. {formatBytes(FISCAL_VAULT_LIMITS.maxBatchBytes)} comprimidos ({formatBytes(FISCAL_VAULT_LIMITS.maxUncompressedBytes)} descomprimidos)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100">Sin ZIP anidados ni archivos cifrados</span>
          </div>

          {/* Drag & Drop Target */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#6a9a04] bg-[#6a9a04]/5'
                : 'border-slate-300 bg-slate-50/50 hover:border-slate-400'
            }`}
          >
            <UploadCloud className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-extrabold text-slate-700">
              Arrastra y suelta aquí tus archivos XML o paquetes ZIP
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 mb-3">
              Ningún archivo excedente se omite silenciosamente; los límites se validan antes de enviar.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Seleccionar archivos XML o ZIP"
              multiple
              accept=".xml,.zip,application/xml,text/xml,application/zip"
              onChange={(e) => acceptSelectedFiles(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 font-extrabold text-xs border border-slate-300 cursor-pointer disabled:opacity-50"
            >
              <UploadCloud className="w-3.5 h-3.5 text-[#6a9a04]" />
              <span>Elegir archivos XML / ZIP</span>
            </button>
          </div>

          {/* Pre-upload Validation Errors */}
          {uploadValidationErrors.length > 0 && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
              <p className="font-extrabold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Revisa los archivos seleccionados antes de importar:</span>
              </p>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                {uploadValidationErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Selected Batch Ready to Upload */}
          {selectedFiles.length > 0 && (
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-emerald-950">
                <p className="font-extrabold">
                  {selectedFiles.length} archivo(s) listo(s) ·{' '}
                  {formatBytes(selectedFiles.reduce((a, f) => a + Number(f.size || 0), 0))}
                </p>
                <p className="text-[10px] font-mono text-emerald-800">
                  Folio de intento: {uploadRequestId}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={handleClearUpload}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs border border-slate-200 cursor-pointer disabled:opacity-50"
                >
                  Limpiar
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={handleExecuteImport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white font-extrabold text-xs border-none cursor-pointer shadow-sm disabled:opacity-50"
                >
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                  <span>
                    {uploadUncertain ? 'Reintentar mismo lote (sin duplicar)' : 'Importar a Bóveda Fiscal'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Upload Error */}
          {uploadError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Batch Result Summary + Paginated Per-File Breakdown */}
          {batchResult && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Resultado del lote {batchResult.batch_id}</span>
                </p>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-extrabold">
                  <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-800">
                    Recibidos: {batchResult.received ?? 0}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Guardados: {batchResult.stored ?? 0}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-300">
                    Duplicados: {batchResult.duplicates ?? 0}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                    Conflictos: {batchResult.conflicts ?? 0}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                    Rechazados: {batchResult.rejected ?? 0}
                  </span>
                </div>
              </div>

              {visibleBatchFiles.length > 0 && (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-400">
                          <th className="py-1.5 pr-2">Archivo</th>
                          <th className="py-1.5 px-2">Resultado</th>
                          <th className="py-1.5 px-2">UUID</th>
                          <th className="py-1.5 pl-2">Motivo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60">
                        {visibleBatchFiles.map((f, idx) => {
                          const meta = IMPORT_RESULT_META[f.status] || {
                            label: f.status,
                            badge: 'bg-slate-100 text-slate-700',
                          };
                          return (
                            <tr key={`${f.filename}-${idx}`}>
                              <td className="py-1.5 pr-2 font-mono text-slate-800">{f.filename}</td>
                              <td className="py-1.5 px-2">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badge}`}>
                                  {meta.label}
                                </span>
                              </td>
                              <td className="py-1.5 px-2 font-mono text-slate-600">{f.uuid || '—'}</td>
                              <td className="py-1.5 pl-2 text-slate-600">{f.reason || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {totalBatchPages > 1 && (
                    <div className="flex items-center justify-end gap-2 text-[11px]">
                      <button
                        type="button"
                        disabled={batchPage <= 1}
                        onClick={() => setBatchPage((p) => Math.max(1, p - 1))}
                        className="px-2 py-1 rounded bg-white border border-slate-200 cursor-pointer disabled:opacity-40"
                      >
                        Anterior
                      </button>
                      <span className="font-bold text-slate-600">
                        Página {batchPage} de {totalBatchPages}
                      </span>
                      <button
                        type="button"
                        disabled={batchPage >= totalBatchPages}
                        onClick={() => setBatchPage((p) => Math.min(totalBatchPages, p + 1))}
                        className="px-2 py-1 rounded bg-white border border-slate-200 cursor-pointer disabled:opacity-40"
                      >
                        Siguiente
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Server-Computed Summary Indicators (Strictly Separated by Currency, Direction & CFDI Type) */}
      <div className="bg-white/85 border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              Indicadores Fiscales del Filtro Completo ({summaryOrganized.totalCount} comprobantes)
            </h3>
            <p className="text-[11px] text-slate-400">
              Totales calculados sobre todo el filtro en PostgreSQL (nunca desde las 50 filas visibles). Cada moneda y tipo CFDI (I, E, P, N, T) se muestra por separado.
            </p>
          </div>
          {summaryOrganized.unverifiedCount > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">
              Sin verificar SAT: {summaryOrganized.unverifiedCount}
            </span>
          )}
        </div>

        {summaryOrganized.currencies.length === 0 ? (
          <p className="text-xs text-slate-400">Sin totales fiscales para el filtro actual.</p>
        ) : (
          <div className="space-y-4">
            {summaryOrganized.currencies.map((currBlock) => (
              <div
                key={currBlock.currency}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white font-mono font-black text-[11px]">
                    Moneda: {currBlock.currency}
                  </span>
                  <span className="text-[11px] font-bold text-slate-500">
                    {currBlock.totalCount} comprobante(s)
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {[
                    { key: 'issued', title: 'Emitidos', rows: currBlock.issued },
                    { key: 'received', title: 'Recibidos', rows: currBlock.received },
                  ].map((side) => (
                    <div key={side.key} className="bg-white rounded-xl border border-slate-200/80 p-3 space-y-2">
                      <p className="text-[11px] font-black text-slate-800 uppercase tracking-wider">
                        {side.title} ({currBlock.currency})
                      </p>
                      {side.rows.length === 0 ? (
                        <p className="text-[11px] text-slate-400">Sin comprobantes.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-[11px] text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400">
                                <th className="py-1 pr-2">Tipo</th>
                                <th className="py-1 px-1.5 text-right">Cant.</th>
                                <th className="py-1 px-1.5 text-right">Subtotal</th>
                                <th className="py-1 px-1.5 text-right">Trasl.</th>
                                <th className="py-1 px-1.5 text-right">Reten.</th>
                                <th className="py-1 pl-1.5 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {side.rows.map((r) => {
                                const tMeta = CFDI_TYPE_META[r.type] || {
                                  label: r.type,
                                  badge: 'bg-slate-100 text-slate-700',
                                };
                                return (
                                  <tr key={`${side.key}-${r.type}`}>
                                    <td className="py-1.5 pr-2 whitespace-nowrap">
                                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold border ${tMeta.badge}`}>
                                        {r.type} · {tMeta.label}
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono font-bold text-slate-700">
                                      {r.count}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono text-slate-700">
                                      {fmtMoney(r.subtotal, '')}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono text-emerald-700">
                                      {fmtMoney(r.tax_transferred, '')}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono text-amber-700">
                                      {fmtMoney(r.tax_withheld, '')}
                                    </td>
                                    <td className="py-1.5 pl-1.5 text-right font-mono font-black text-slate-900">
                                      {fmtMoney(r.total, '')}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filters Bar */}
      <form
        onSubmit={handleApplyFilters}
        className="bg-white/85 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5" />
            <span>Filtros de Explorador Fiscal</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border-none cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="submit"
              disabled={loadingList}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-50"
            >
              {loadingList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>Buscar</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2.5">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Emisión desde</label>
            <input
              type="date"
              aria-label="Emisión desde"
              value={filters.from}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Emisión hasta</label>
            <input
              type="date"
              aria-label="Emisión hasta"
              value={filters.to}
              onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Sentido</label>
            <select
              aria-label="Sentido CFDI"
              value={filters.direction}
              onChange={(e) => setFilters((f) => ({ ...f, direction: e.target.value }))}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="">Todos</option>
              <option value="issued">Emitidos</option>
              <option value="received">Recibidos</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Tipo CFDI</label>
            <select
              aria-label="Tipo CFDI"
              value={filters.type}
              onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="">Todos</option>
              <option value="I">I · Ingreso</option>
              <option value="E">E · Egreso</option>
              <option value="P">P · Pago (REP)</option>
              <option value="N">N · Nómina</option>
              <option value="T">T · Traslado</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Moneda</label>
            <input
              type="text"
              aria-label="Filtrar moneda"
              value={filters.currency}
              onChange={(e) => setFilters((f) => ({ ...f, currency: e.target.value.toUpperCase() }))}
              placeholder="MXN / USD"
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Estado SAT</label>
            <select
              aria-label="Estado SAT"
              value={filters.sat_status}
              onChange={(e) => setFilters((f) => ({ ...f, sat_status: e.target.value }))}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="">Todos</option>
              <option value="unverified">Sin verificar</option>
              <option value="active">Vigente</option>
              <option value="cancelled">Cancelado</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">RFC</label>
            <input
              type="text"
              aria-label="Buscar RFC"
              value={filters.rfc}
              onChange={(e) => setFilters((f) => ({ ...f, rfc: e.target.value }))}
              placeholder="Emisor o receptor"
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">UUID</label>
            <input
              type="text"
              aria-label="Buscar UUID"
              value={filters.uuid}
              onChange={(e) => setFilters((f) => ({ ...f, uuid: e.target.value }))}
              placeholder="Folio fiscal"
              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
            />
          </div>
        </div>
      </form>

      {listError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{listError}</span>
        </div>
      )}

      {/* Documents Explorer Table (50 rows per page via cursor) */}
      <div className="bg-white/85 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <FileCode2 className="w-4 h-4 text-slate-500" />
            <span>
              Comprobantes Fiscales · Página {currentPageIndex + 1} ({items.length} mostrados · máx. {FISCAL_PAGE_SIZE}/página)
            </span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={cursorStack.length <= 1 || loadingList}
              onClick={handlePrevPage}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border-none cursor-pointer disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
            <button
              type="button"
              disabled={!nextCursor || loadingList}
              onClick={handleNextPage}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold border-none cursor-pointer disabled:opacity-40"
            >
              Siguiente <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {loadingList ? (
          <div className="py-14 flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#6a9a04]" />
            <p className="text-xs font-bold">Consultando bóveda fiscal...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 text-center text-xs text-slate-400">
            No se encontraron comprobantes con los filtros actuales.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">Emisión / Timbrado</th>
                  <th className="py-2.5 px-3">Sentido / Tipo</th>
                  <th className="py-2.5 px-3">Folio / UUID</th>
                  <th className="py-2.5 px-3">Contraparte (Emisor / Receptor)</th>
                  <th className="py-2.5 px-3 text-right">Impuestos</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                  <th className="py-2.5 px-3">SAT</th>
                  <th className="py-2.5 px-3 text-right">Visor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((doc) => {
                  const dirMeta = CFDI_DIRECTION_META[doc.direction] || {
                    label: doc.direction,
                    badge: 'bg-slate-100 text-slate-700',
                  };
                  const typeMeta = CFDI_TYPE_META[doc.type] || {
                    label: doc.type,
                    badge: 'bg-slate-100 text-slate-700',
                  };
                  const satMeta = SAT_STATUS_META[doc.sat_status] || SAT_STATUS_META.unverified;
                  const counterpartyRfc = doc.direction === 'issued' ? doc.receiver_rfc : doc.issuer_rfc;
                  const counterpartyName = doc.direction === 'issued' ? doc.receiver_name : doc.issuer_name;

                  return (
                    <tr key={doc.uuid} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <p className="font-bold text-slate-900">{fmtDateTime(doc.issued_at)}</p>
                        <p className="text-[10px] text-slate-400">Timbre: {fmtDateTime(doc.stamped_at)}</p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap space-y-1">
                        <div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${dirMeta.badge}`}>
                            {dirMeta.label}
                          </span>
                        </div>
                        <div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${typeMeta.badge}`}>
                            {doc.type} · {typeMeta.label}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-800">
                          {[doc.series, doc.folio].filter(Boolean).join('-') || 'Sin folio'}
                        </p>
                        <p className="text-[10px] font-mono text-slate-500">{doc.uuid}</p>
                      </td>
                      <td className="py-2.5 px-3 max-w-[240px]">
                        <p className="font-mono font-bold text-slate-900">{counterpartyRfc}</p>
                        <p className="text-[11px] text-slate-600 truncate">{counterpartyName}</p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        <p className="text-[11px] text-emerald-700">
                          Trasl: {fmtMoney(doc.tax_transferred, '')}
                        </p>
                        <p className="text-[10px] text-amber-700">
                          Reten: {fmtMoney(doc.tax_withheld, '')}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                        {fmtMoney(doc.total, doc.currency)}
                        {doc.currency && doc.currency !== 'MXN' && doc.exchange_rate && (
                          <p className="text-[10px] font-normal text-slate-400">TC {doc.exchange_rate}</p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${satMeta.badge}`}>
                          {satMeta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDocumentDetail(doc.uuid)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold border-none cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Ver CFDI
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

      {/* CFDI Detail Viewer Modal */}
      {detailUuid && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 border border-slate-100">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2 flex-wrap">
                  <span>Detalle del Comprobante Fiscal</span>
                  {detailData?.header?.type && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                        CFDI_TYPE_META[detailData.header.type]?.badge || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {detailData.header.type} · {CFDI_TYPE_META[detailData.header.type]?.label || detailData.header.type}
                    </span>
                  )}
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{detailUuid}</p>
              </div>
              <div className="flex items-center gap-2">
                {!syntheticMode && detailData?.header && (
                  <a
                    href={`/api/contabilidad/boveda/xml?uuid=${encodeURIComponent(detailUuid)}`}
                    download={`${detailUuid}.xml`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold no-underline"
                  >
                    <Download className="w-3.5 h-3.5" /> Descargar XML Original
                  </a>
                )}
                <button
                  type="button"
                  aria-label="Cerrar visor CFDI"
                  onClick={() => setDetailUuid(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 bg-transparent border-none cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {loadingDetail ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin text-[#6a9a04]" />
                <p className="text-xs font-bold">Cargando detalle fiscal...</p>
              </div>
            ) : detailError ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                {detailError}
              </div>
            ) : detailData?.header ? (
              <div className="space-y-5 text-xs">
                {/* Header Metadata */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="space-y-1">
                    <p className="text-[10px] font-extrabold uppercase text-slate-400">Emisor</p>
                    <p className="font-black text-slate-900">{detailData.header.issuer_name}</p>
                    <p className="font-mono text-slate-600">{detailData.header.issuer_rfc}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[10px] font-extrabold uppercase text-slate-400">Receptor</p>
                    <p className="font-black text-slate-900">{detailData.header.receiver_name}</p>
                    <p className="font-mono text-slate-600">{detailData.header.receiver_rfc}</p>
                  </div>
                  <div className="space-y-1 pt-2 border-t border-slate-200/70">
                    <p>
                      <span className="text-slate-500">Emisión:</span>{' '}
                      <strong>{fmtDateTime(detailData.header.issued_at)}</strong>
                    </p>
                    <p>
                      <span className="text-slate-500">Timbrado:</span>{' '}
                      <strong>{fmtDateTime(detailData.header.stamped_at)}</strong>
                    </p>
                    <p>
                      <span className="text-slate-500">Método / Forma:</span>{' '}
                      <strong>
                        {detailData.header.payment_method || '—'} / {detailData.header.payment_form || '—'}
                      </strong>
                    </p>
                  </div>
                  <div className="space-y-1 pt-2 border-t border-slate-200/70">
                    <p>
                      <span className="text-slate-500">Total:</span>{' '}
                      <strong className="font-mono text-slate-900">
                        {fmtMoney(detailData.header.total, detailData.header.currency)}
                      </strong>
                    </p>
                    <p>
                      <span className="text-slate-500">Estado SAT:</span>{' '}
                      <strong>{SAT_STATUS_META[detailData.header.sat_status]?.label || 'Sin verificar'}</strong>
                    </p>
                    {detailData.header.sha256 && (
                      <p className="text-[10px] font-mono text-slate-400 truncate">
                        SHA-256: {detailData.header.sha256}
                      </p>
                    )}
                  </div>
                </div>

                {/* Payroll Privacy Notice if Type N */}
                {detailData.header.type === 'N' && (
                  <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-purple-900 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-purple-700 shrink-0" />
                    <span>
                      <strong>Comprobante de Nómina restringido:</strong> visible exclusivamente para Dirección y Contabilidad autorizadas.
                    </span>
                  </div>
                )}

                {/* Concepts */}
                {Array.isArray(detailData.concepts) && detailData.concepts.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Conceptos ({detailData.concepts.length})
                    </h4>
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-[11px] text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-400">
                            <th className="py-2 px-3">Clave / SKU</th>
                            <th className="py-2 px-3">Descripción y Pedimentos</th>
                            <th className="py-2 px-3 text-right">Cant.</th>
                            <th className="py-2 px-3 text-right">P. Unitario</th>
                            <th className="py-2 px-3 text-right">Importe</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailData.concepts.map((c, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-mono">
                                <p className="font-bold text-slate-800">{c.product_key || '—'}</p>
                                {c.sku && <p className="text-[10px] text-slate-500">{c.sku}</p>}
                              </td>
                              <td className="py-2 px-3">
                                <p className="text-slate-900 font-semibold">{c.description}</p>
                                {Array.isArray(c.pedimentos) && c.pedimentos.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {c.pedimentos.map((ped) => (
                                      <span
                                        key={ped}
                                        className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px]"
                                      >
                                        Pedimento: {ped}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">{c.qty}</td>
                              <td className="py-2 px-3 text-right font-mono">
                                {fmtMoney(c.unit_price, detailData.header.currency)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                                {fmtMoney(c.amount, detailData.header.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Taxes */}
                {Array.isArray(detailData.taxes) && detailData.taxes.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Impuestos y Retenciones
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {detailData.taxes.map((t, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between"
                        >
                          <div>
                            <p className="font-bold text-slate-800">
                              {t.kind === 'withheld' ? 'Retención' : 'Traslado'} · {t.tax}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              Base: {fmtMoney(t.base, detailData.header.currency)}
                              {t.rate !== null && t.rate !== undefined ? ` · Tasa ${(Number(t.rate) * 100).toFixed(2)}%` : ''}
                            </p>
                          </div>
                          <span className="font-mono font-black text-slate-900">
                            {fmtMoney(t.amount, detailData.header.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* REP Payment Complement Applications */}
                {Array.isArray(detailData.complements?.payments) && detailData.complements.payments.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">
                      Aplicaciones de Complemento de Pago (REP)
                    </h4>
                    {detailData.complements.payments.map((pay, pIdx) => (
                      <div key={pIdx} className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2">
                        <div className="flex flex-wrap justify-between gap-2 text-[11px]">
                          <span>
                            Fecha pago: <strong>{fmtDateTime(pay.payment_date)}</strong> · Forma:{' '}
                            <strong>{pay.payment_form}</strong>
                          </span>
                          <span className="font-mono font-black text-sky-900">
                            Monto pago: {fmtMoney(pay.amount, pay.currency)}
                          </span>
                        </div>
                        {Array.isArray(pay.documents) && pay.documents.length > 0 && (
                          <div className="overflow-x-auto bg-white rounded-lg border border-sky-100">
                            <table className="w-full text-[11px] text-left border-collapse">
                              <thead>
                                <tr className="border-b border-sky-100 text-[10px] font-bold uppercase text-slate-400">
                                  <th className="py-1.5 px-2">Documento Relacionado (UUID)</th>
                                  <th className="py-1.5 px-2 text-center">Parc.</th>
                                  <th className="py-1.5 px-2 text-right">Saldo Ant.</th>
                                  <th className="py-1.5 px-2 text-right">Pagado</th>
                                  <th className="py-1.5 px-2 text-right">Insoluto</th>
                                  <th className="py-1.5 px-2 text-right">Impuestos</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {pay.documents.map((d, dIdx) => (
                                  <tr key={dIdx}>
                                    <td className="py-1.5 px-2 font-mono text-slate-800">{d.related_uuid}</td>
                                    <td className="py-1.5 px-2 text-center font-bold">{d.installment}</td>
                                    <td className="py-1.5 px-2 text-right font-mono">
                                      {fmtMoney(d.prev_balance, d.currency)}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-700">
                                      {fmtMoney(d.paid_amount, d.currency)}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900">
                                      {fmtMoney(d.remaining_balance, d.currency)}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-mono text-slate-600">
                                      {Array.isArray(d.taxes) && d.taxes.length > 0
                                        ? d.taxes.map((tx) => `${tx.tax} ${fmtMoney(tx.amount, '')}`).join(', ')
                                        : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Sources / Import Audit */}
                {Array.isArray(detailData.sources) && detailData.sources.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <h4 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Trazabilidad de Origen ({detailData.sources.length})
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {detailData.sources.map((src, sIdx) => (
                        <span
                          key={sIdx}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 font-mono text-[10px]"
                        >
                          {src.filename} · Lote {src.batch_id} · {fmtDateTime(src.imported_at)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
