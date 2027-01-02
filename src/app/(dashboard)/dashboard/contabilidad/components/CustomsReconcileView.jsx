'use client';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileWarning,
  Filter,
  GitCompare,
  Layers,
  Loader2,
  Lock,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CUSTOMS_PAGE_SIZE,
  CUSTOMS_OPENING_CATEGORY_META,
  RECONCILE_REASON_META,
  classifyCustomsOpeningPool,
  parseCustomsReconciliationCsv,
  formatSatPedimento,
  decodeCustomsPedimento,
  formatDocumentaryQty,
  translateReconcileReason,
  summarizeReconciliationDiagnostic,
  validateCustomsDiagnosticFile,
  validateCustomsCutoffDay,
} from '@/lib/accounting-customs.mjs';

const fmtInt = (val) => {
  if (val === null || val === undefined) return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-MX', { maximumFractionDigits: 0 });
};

export default function CustomsReconcileView({
  diagnostic = null,
  localOnly = false,
  isSynthetic = false,
  fileName = '',
  canCapture = false,
  loading = false,
  error = null,
  onRunDiagnostic = null,
  onClearDiagnostic = null,
}) {
  const [sourceFilter, setSourceFilter] = useState('ALL'); // 'ALL' | 'erp' | 'receipt'
  const [openingCategoryFilter, setOpeningCategoryFilter] = useState('ALL'); // 'ALL' | 'erp_balance' | 'matched_purchase' | 'additional_receipt' | 'without_receipt' | 'pending_clarification'
  const [reasonFilter, setReasonFilter] = useState('ALL'); // 'ALL' | 'WITH_ISSUES' | 'CLEAN' | <reason>
  const [qtyFilter, setQtyFilter] = useState('ALL'); // 'ALL' | 'POSITIVE' | 'ZERO' | 'UNKNOWN'
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);

  // Local read-only CSV reconciliation preview (never calls SQL or activates balances)
  const [csvPreviewDiagnostic, setCsvPreviewDiagnostic] = useState(null);
  const [csvPreviewFileName, setCsvPreviewFileName] = useState('');
  const csvInputRef = useRef(null);

  // Pending queue filters & visual pagination (50 rows/page)
  const [pendingReasonFilter, setPendingReasonFilter] = useState('ALL');
  const [pendingSearchText, setPendingSearchText] = useState('');
  const [pendingPage, setPendingPage] = useState(1);

  // Operator-selected cutoff date & retained binary file for optional exact receipt crossing
  const [cutoffDay, setCutoffDay] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [pendingActionMode, setPendingActionMode] = useState('erp_only'); // 'erp_only' | 'cutoff'
  const [localFileError, setLocalFileError] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    setPage(1);
    setPendingPage(1);
    setOpeningCategoryFilter('ALL');
    if (diagnostic) {
      setCsvPreviewDiagnostic(null);
      setCsvPreviewFileName('');
    }
  }, [diagnostic]);

  const activeDiagnostic = csvPreviewDiagnostic || diagnostic;
  const activeFileName = csvPreviewDiagnostic ? csvPreviewFileName : fileName;
  const activeIsSynthetic = csvPreviewDiagnostic ? false : isSynthetic;

  const summary = useMemo(() => summarizeReconciliationDiagnostic(activeDiagnostic), [activeDiagnostic]);
  const pools = Array.isArray(activeDiagnostic?.pools) ? activeDiagnostic.pools : [];
  const pending = Array.isArray(activeDiagnostic?.pending) ? activeDiagnostic.pending : [];
  const officeIssues = Array.isArray(activeDiagnostic?.officeIssues) ? activeDiagnostic.officeIssues : [];
  const sharedFamilyPools = useMemo(
    () => pools.filter((p) => Array.isArray(p.skus) && p.skus.length > 1),
    [pools]
  );

  const filteredPools = useMemo(() => {
    const q = searchText.trim().toUpperCase();
    return pools.filter((p) => {
      if (sourceFilter !== 'ALL' && p.source !== sourceFilter) return false;
      if (openingCategoryFilter !== 'ALL') {
        const cls = classifyCustomsOpeningPool(p);
        if (openingCategoryFilter === 'erp_balance' && !cls.isErpBalance) return false;
        if (openingCategoryFilter === 'matched_purchase' && cls.primaryCategory !== 'matched_purchase') return false;
        if (openingCategoryFilter === 'additional_receipt' && cls.primaryCategory !== 'additional_receipt') return false;
        if (openingCategoryFilter === 'without_receipt' && cls.primaryCategory !== 'without_receipt') return false;
        if (openingCategoryFilter === 'pending_clarification' && !cls.needsClarification) return false;
      }
      const reasons = Array.isArray(p.reasons) ? p.reasons : [];
      if (reasonFilter === 'WITH_ISSUES' && reasons.length === 0) return false;
      if (reasonFilter === 'CLEAN' && reasons.length > 0) return false;
      if (
        reasonFilter !== 'ALL' &&
        reasonFilter !== 'WITH_ISSUES' &&
        reasonFilter !== 'CLEAN' &&
        !reasons.includes(reasonFilter)
      ) {
        return false;
      }
      if (qtyFilter === 'UNKNOWN' && p.qty !== null && p.qty !== undefined) return false;
      if (qtyFilter === 'ZERO' && (p.qty === null || p.qty === undefined || Number(p.qty) !== 0)) return false;
      if (qtyFilter === 'POSITIVE' && (p.qty === null || p.qty === undefined || Number(p.qty) <= 0)) return false;
      if (q) {
        const matchNumber = String(p.number || '').includes(q.replace(/\s+/g, ''));
        const matchCode = String(p.code || '').toUpperCase().includes(q);
        const matchOp = String(p.operation || '').toUpperCase().includes(q);
        const matchObs = String(p.observation || '').toUpperCase().includes(q);
        const matchSku = (p.skus || []).some((s) => String(s).toUpperCase().includes(q));
        const matchProposal = (p.proposal?.skus || []).some((s) => String(s).toUpperCase().includes(q));
        if (!matchNumber && !matchCode && !matchOp && !matchObs && !matchSku && !matchProposal) return false;
      }
      return true;
    });
  }, [pools, sourceFilter, openingCategoryFilter, reasonFilter, qtyFilter, searchText]);

  const totalPages = Math.max(1, Math.ceil(filteredPools.length / CUSTOMS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visiblePools = filteredPools.slice(
    (safePage - 1) * CUSTOMS_PAGE_SIZE,
    safePage * CUSTOMS_PAGE_SIZE
  );

  const filteredPending = useMemo(() => {
    const q = pendingSearchText.trim().toUpperCase();
    return pending.filter((item) => {
      if (pendingReasonFilter !== 'ALL' && item.reason !== pendingReasonFilter) return false;
      if (q) {
        const haystack = [
          item.id,
          item.reception_id,
          item.operation_number,
          item.pedimento_number,
          item.number,
          item.sku,
          ...(Array.isArray(item.numbers) ? item.numbers : []),
        ]
          .filter(Boolean)
          .join(' ')
          .toUpperCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [pending, pendingReasonFilter, pendingSearchText]);

  const pendingTotalPages = Math.max(1, Math.ceil(filteredPending.length / CUSTOMS_PAGE_SIZE));
  const safePendingPage = Math.min(pendingPage, pendingTotalPages);
  const visiblePending = filteredPending.slice(
    (safePendingPage - 1) * CUSTOMS_PAGE_SIZE,
    safePendingPage * CUSTOMS_PAGE_SIZE
  );

  const executeUpload = async (file, mode = 'erp_only') => {
    setLocalFileError(null);
    if (!file) return;
    if (!canCapture) {
      setLocalFileError('Tu usuario no cuenta con permiso de captura para ejecutar prevalidaciones.');
      return;
    }
    setCsvPreviewDiagnostic(null);
    setCsvPreviewFileName('');
    const check = validateCustomsDiagnosticFile(file);
    if (!check.valid) {
      setLocalFileError(check.error);
      return;
    }
    setSelectedFile(file);
    if (mode === 'cutoff') {
      const dayCheck = validateCustomsCutoffDay(cutoffDay);
      if (!dayCheck.valid) {
        setLocalFileError(dayCheck.error);
        return;
      }
      if (onRunDiagnostic) {
        await onRunDiagnostic(file, { cutoff: dayCheck.day });
      }
      return;
    }
    if (onRunDiagnostic) {
      await onRunDiagnostic(file);
    }
  };

  const handleFileInputChange = async (e) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    const mode = pendingActionMode;
    setPendingActionMode('erp_only');
    await executeUpload(file, mode);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (loading || !canCapture || !onRunDiagnostic) return;
    const file = e.dataTransfer?.files?.[0] || null;
    await executeUpload(file, 'erp_only');
  };

  const handleTriggerPrevalidation = () => {
    setLocalFileError(null);
    setPendingActionMode('erp_only');
    fileInputRef.current?.click();
  };

  const handleTriggerExactCross = async () => {
    setLocalFileError(null);
    const dayCheck = validateCustomsCutoffDay(cutoffDay);
    if (!dayCheck.valid) {
      setLocalFileError(dayCheck.error);
      return;
    }
    if (selectedFile) {
      await executeUpload(selectedFile, 'cutoff');
      return;
    }
    setPendingActionMode('cutoff');
    fileInputRef.current?.click();
  };

  const handleCsvPreviewChange = async (e) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    setLocalFileError(null);
    if (!file) return;
    setCsvPreviewDiagnostic(null);
    setCsvPreviewFileName('');
    if (file.size > 5 * 1024 * 1024) return setLocalFileError('El archivo CSV supera 5 MB.');
    if (!String(file.name || '').toLowerCase().endsWith('.csv')) {
      setLocalFileError('Para vista previa documental selecciona un archivo .csv de cotejo o revisión.');
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseCustomsReconciliationCsv(text, { fileName: file.name });
      if (!parsed.ok) {
        setLocalFileError(parsed.error);
        return;
      }
      setSelectedFile(null);
      onClearDiagnostic?.();
      setCsvPreviewDiagnostic(parsed.diagnostic);
      setCsvPreviewFileName(file.name);
      setOpeningCategoryFilter('ALL');
      setPage(1);
      setPendingPage(1);
    } catch (err) {
      setLocalFileError(err?.message || 'No se pudo leer el archivo CSV.');
    }
  };

  const displayError = localFileError || (csvPreviewDiagnostic ? null : error?.message) || null;
  const displayErrorStatus = !localFileError && error?.status ? error.status : null;

  const formatUnitQtySummary = (qtyByUnit = {}) => {
    const entries = Object.entries(qtyByUnit).filter(([, q]) => Number(q) > 0);
    if (entries.length === 0) return '0 uds.';
    return entries.map(([u, q]) => `${fmtInt(q)} ${u}`).join(' · ');
  };

  return (
    <div className="space-y-5">
      {/* XLS Prevalidation & Optional Cutoff Receipt Cross-Check Panel */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-slate-700" />
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                {localOnly ? 'Revisión local de pedimentos · Solo lectura' : 'Prevalidación XLS y Cruce Exacto Opcional al Corte (Solo lectura · Sin guardado)'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {localOnly ? 'El XLS se lee en este navegador. Verifica la razón social del archivo. No se compara con la empresa TEST ni se guardan saldos. Máximo 4 MiB.' : <>Envía únicamente el archivo binario <code>.xls</code> sin formato (hoja única <code>Pedimentos</code>, máx. 4 MiB). El servidor valida razón social, estructura y aduanas sin modificar saldos ni enviar datos a <code>customs_save</code>.</>}
              </p>
            </div>
          </div>
          {((onClearDiagnostic && diagnostic && !isSynthetic) || csvPreviewDiagnostic) && (
            <button
              type="button"
              onClick={() => {
                setLocalFileError(null);
                setSelectedFile(null);
                setCsvPreviewDiagnostic(null);
                setCsvPreviewFileName('');
                setOpeningCategoryFilter('ALL');
                if (onClearDiagnostic) onClearDiagnostic();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold border-none cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Limpiar diagnóstico
            </button>
          )}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!loading && canCapture && onRunDiagnostic) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-4 transition-colors space-y-3 ${
            isDragging ? 'border-slate-900 bg-slate-50' : 'border-slate-200 bg-slate-50/50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-slate-800">
                {canCapture
                  ? 'Arrastra aquí el reporte Pedimentos (.xls) o elige una acción de diagnóstico'
                  : 'Se requiere permiso de captura (Dirección o Contabilidad) para cargar el reporte XLS'}
              </p>
              <p className="text-[11px] text-slate-500">
                El archivo debe contener una sola hoja llamada Pedimentos.
              </p>
              {selectedFile && (
                <p className="text-[11px] text-slate-700 pt-0.5">
                  Archivo en sesión: <strong className="font-mono text-slate-900">{selectedFile.name}</strong>
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                aria-label="Seleccionar archivo XLS de Pedimentos"
                accept=".xls,application/vnd.ms-excel,application/octet-stream"
                onChange={handleFileInputChange}
                disabled={!canCapture || loading || !onRunDiagnostic}
                className="hidden"
              />
              <button
                type="button"
                disabled={!canCapture || loading || !onRunDiagnostic}
                onClick={handleTriggerPrevalidation}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Procesando XLS...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>Cargar XLS para prevalidación</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Second action: Optional Exact Cross-Check with Server Receptions by Operator-Selected Cutoff Date */}
          <div className="pt-3 border-t border-slate-200/80 flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1 flex-1 min-w-[220px]">
              {!localOnly && <label
                htmlFor="customs-cutoff-day"
                className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-600"
              >
                Fecha de corte elegida por operador (no certificada por el XLS)
              </label>}
              <div className="flex flex-wrap items-center gap-2">
                {!localOnly && <><div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="customs-cutoff-day"
                    type="date"
                    aria-label="Fecha de corte elegida por operador"
                    value={cutoffDay}
                    onChange={(e) => {
                      setCutoffDay(e.target.value);
                      setLocalFileError(null);
                    }}
                    disabled={!canCapture || loading || !onRunDiagnostic}
                    className="pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs text-slate-900 disabled:opacity-50"
                  />
                </div>
                <button
                  type="button"
                  disabled={!canCapture || loading || !onRunDiagnostic}
                  onClick={handleTriggerExactCross}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <GitCompare className="w-3.5 h-3.5" />
                  <span>Cruzar con recepciones al corte</span>
                </button></>}
                <input
                  ref={csvInputRef}
                  type="file"
                  aria-label="Seleccionar archivo CSV de cotejo documental"
                  accept=".csv,text/csv"
                  onChange={handleCsvPreviewChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs border border-slate-300 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Revisar CSV de cotejo (solo lectura)</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-500">
                {localOnly ? 'Para revisar el cruce con recepciones utiliza el CSV de cotejo.' : <>Consulta recepciones completadas con <code>reception_date &lt;= fecha</code> en servidor (<code>?cutoff=AAAA-MM-DD</code>) o carga localmente un CSV de cotejo/revisión para inspeccionar clasificaciones sin activar saldos.</>}
              </p>
            </div>
          </div>
        </div>

        {displayError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p>
                {displayErrorStatus ? (
                  <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-rose-200 text-rose-950 font-mono text-[10px] font-black">
                    HTTP {displayErrorStatus}
                  </span>
                ) : null}
                {displayError}
              </p>
            </div>
          </div>
        )}

        {activeDiagnostic && !activeIsSynthetic && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 pt-1">
            {activeFileName && (
              <span>
                Archivo: <strong className="font-mono text-slate-900">{activeFileName}</strong>
              </span>
            )}
            {activeDiagnostic.sha256 && (
              <span title={activeDiagnostic.sha256}>
                SHA-256:{' '}
                <strong className="font-mono text-slate-900">
                  {activeDiagnostic.sha256.slice(0, 12)}…{activeDiagnostic.sha256.slice(-8)}
                </strong>
              </span>
            )}
            {Number.isSafeInteger(activeDiagnostic.blockCount) && (
              <span>
                Bloques leídos: <strong className="font-mono text-slate-900">{fmtInt(activeDiagnostic.blockCount)}</strong>
              </span>
            )}
            {Number.isSafeInteger(activeDiagnostic.lineCount) && (
              <span>
                Partidas recepción evaluadas:{' '}
                <strong className="font-mono text-slate-900">{fmtInt(activeDiagnostic.lineCount)}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      {!activeDiagnostic ? (
        <div className="bg-white/85 border border-dashed border-slate-300 rounded-2xl p-8 text-center space-y-2 text-xs text-slate-600">
          <GitCompare className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="font-black text-slate-800">Sin diagnóstico de conciliación cargado todavía</p>
          <p className="max-w-lg mx-auto text-slate-500">
            {localOnly ? 'Selecciona el XLS de CONTPAQi o el CSV de cotejo.' : <>Carga el archivo binario <code>.xls</code> de CONTPAQi arriba para ejecutar la prevalidación (<code>Solo CONTPAQi · falta cruzar recepciones</code>), elige una fecha de corte para el cruce exacto o revisa localmente un CSV de cotejo documental.</>}
          </p>
        </div>
      ) : (
        <>
          {/* Explicit Stage Banner: CSV Preview vs Exact Receipt Preview vs Solo CONTPAQi */}
          {summary.isOpeningCsvPreview ? (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-950 flex items-start gap-2.5">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-900 text-white text-[10px] font-black uppercase tracking-wider">
                    Revisión Documental de Apertura (CSV local · Sin activar)
                  </span>
                  <span className="font-mono text-[10px] text-emerald-800">stage: opening_csv_preview</span>
                </div>
                <p className="text-[11px] text-emerald-900 leading-relaxed">
                  Vista local de solo lectura para distinguir saldos ERP, compras cotejadas, recepciones adicionales, partidas sin recepción asociada y documentos pendientes de aclaración. Los saldos por familia se contabilizan una sola vez sin duplicarse por variante y ningún saldo queda activado.
                </p>
              </div>
            </div>
          ) : summary.isReceiptExactPreview ? (
            <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-300 text-xs text-indigo-950 flex items-start gap-2.5">
              <GitCompare className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-indigo-900 text-white text-[10px] font-black uppercase tracking-wider">
                    Cruce exacto XLS + Recepciones (Vista previa bloqueada)
                  </span>
                  <span className="font-mono text-[10px] text-indigo-800">stage: receipt_exact_preview</span>
                  {summary.day && (
                    <span className="px-2 py-0.5 rounded-full bg-white border border-indigo-300 font-mono text-[10px] font-black text-indigo-950">
                      Corte elegido por operador: {summary.day} (no certificado por XLS)
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-indigo-900 leading-relaxed">
                  Comparación exacta por pedimento único y SKU con recepciones completadas hasta la fecha elegida por el operador. La recepción aporta cantidad sin unidad documental verificada (<code>unit_unverified</code>); las partidas sin pedimento único, sin datos o ya reclamadas pasan a la bandeja de pendientes. No inferir equivalencias ni disponibilidad.
                </p>
                {summary.snapshot && (
                  <p className="text-[10px] font-mono text-indigo-700" title={summary.snapshot}>
                    Snapshot (solo control de consistencia): {summary.snapshot.slice(0, 12)}… · Partidas leídas:{' '}
                    {fmtInt(summary.lineCount)}
                  </p>
                )}
              </div>
            </div>
          ) : (
            summary.isErpOnlyPreview && (
              <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-300 text-xs text-sky-950 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-full bg-sky-900 text-white text-[10px] font-black uppercase tracking-wider">
                      Solo CONTPAQi · falta cruzar recepciones
                    </span>
                    <span className="font-mono text-[10px] text-sky-800">
                      stage: {activeDiagnostic.stage || 'erp_only_preview'}
                    </span>
                  </div>
                  <p className="text-[11px] text-sky-900 leading-relaxed">
                    {localOnly && <strong className="block">Empresa del XLS · {activeDiagnostic.companyLabel}</strong>}
                    Esta prevalidación refleja exclusivamente el archivo ERP. Las recepciones del portal, las equivalencias por familia y el cotejo documental aún no se han cruzado en servidor. Las cifras mostradas son <strong>propuestas bloqueadas</strong>, no saldos disponibles para facturar.
                  </p>
                </div>
              </div>
            )
          )}

          {/* Block 6 — 5-Category Documentary Opening Classification Strip (interactive filter, never duplicates family variants) */}
          <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Vistas de Conciliación Documental de Apertura (Bloqueadas · Sin activar)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Distingue saldos ERP, compras cotejadas, recepciones adicionales, partidas sin recepción asociada y documentos pendientes de aclaración. Los saldos por familia se cuentan una sola vez sin duplicar por variante.
                </p>
              </div>
              {openingCategoryFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => {
                    setOpeningCategoryFilter('ALL');
                    setPage(1);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold border-none cursor-pointer"
                >
                  Mostrar todas las categorías
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {[
                {
                  key: 'erp_balance',
                  meta: CUSTOMS_OPENING_CATEGORY_META.erp_balance,
                  count: summary.byOpeningCategory.erpBalance.pairs,
                  sub: formatUnitQtySummary(summary.byOpeningCategory.erpBalance.qtyByUnit),
                  extra:
                    summary.byOpeningCategory.erpBalance.sharedFamilyPairs > 0
                      ? `${summary.byOpeningCategory.erpBalance.sharedFamilyPairs} familia(s) compartidas`
                      : `${summary.byOpeningCategory.erpBalance.positivePairs} con saldo > 0`,
                },
                {
                  key: 'matched_purchase',
                  meta: CUSTOMS_OPENING_CATEGORY_META.matched_purchase,
                  count: summary.byOpeningCategory.matchedPurchase.pairs,
                  sub: formatUnitQtySummary(summary.byOpeningCategory.matchedPurchase.qtyByUnit),
                  extra: `${summary.byOpeningCategory.matchedPurchase.positivePairs} con saldo > 0`,
                },
                {
                  key: 'additional_receipt',
                  meta: CUSTOMS_OPENING_CATEGORY_META.additional_receipt,
                  count: summary.byOpeningCategory.additionalReceipt.pairs,
                  sub: formatUnitQtySummary(summary.byOpeningCategory.additionalReceipt.qtyByUnit),
                  extra: `${summary.byOpeningCategory.additionalReceipt.unknownPairs} por confirmar`,
                },
                {
                  key: 'without_receipt',
                  meta: CUSTOMS_OPENING_CATEGORY_META.without_receipt,
                  count: summary.byOpeningCategory.withoutReceipt.pairs,
                  sub: formatUnitQtySummary(summary.byOpeningCategory.withoutReceipt.qtyByUnit),
                  extra: `${summary.byOpeningCategory.withoutReceipt.positivePairs} con saldo > 0`,
                },
                {
                  key: 'pending_clarification',
                  meta: CUSTOMS_OPENING_CATEGORY_META.pending_clarification,
                  count: summary.byOpeningCategory.pendingClarification.totalItems,
                  sub: `${summary.byOpeningCategory.pendingClarification.pairs} par(es) · ${summary.byOpeningCategory.pendingClarification.pendingItems} pendiente(s)`,
                  extra: `${summary.byOpeningCategory.pendingClarification.officeMismatchPairs} aduana(s) por cotejar`,
                },
              ].map((card) => {
                const active = openingCategoryFilter === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setOpeningCategoryFilter((prev) => (prev === card.key ? 'ALL' : card.key));
                      setPage(1);
                    }}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1 ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                        : 'bg-slate-50/70 hover:bg-white text-slate-800 border-slate-200'
                    }`}
                  >
                    <p
                      className={`text-[10px] font-extrabold uppercase tracking-wider ${
                        active ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {card.meta.label}
                    </p>
                    <p className="text-lg font-black font-mono">{fmtInt(card.count)}</p>
                    <p className={`text-[11px] font-mono font-bold ${active ? 'text-emerald-300' : 'text-slate-700'}`}>
                      {card.sub}
                    </p>
                    <p className={`text-[10px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>{card.extra}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Strict Diagnostic Notice */}
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-extrabold">Diagnóstico preliminar · Todas las partidas permanecen bloqueadas</p>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                Este diagnóstico permanece separado del formulario de apertura, no se envía a <code>customs_save</code> y no habilita saldos para facturar. Los conteos se separan por <strong>bloque de almacén</strong>, <strong>par documental</strong> y <strong>número de pedimento</strong> (no sumar grupos superpuestos). Una cantidad <strong>Desconocida</strong> (<code>null</code>) jamás se convierte en cero.
              </p>
            </div>
          </div>

          {/* 3-Level Separated Diagnostic Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Level 1: Distinct Pedimento Numbers */}
            <div className="bg-white/85 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Nivel 1 · Por Número de Pedimento
              </p>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Pedimentos distintos</span>
                  <span className="font-mono font-black text-slate-900">
                    {fmtInt(summary.byNumber.totalUniqueNumbers)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Con discrepancia de aduana</span>
                  <span className="font-mono font-black text-rose-700">
                    {fmtInt(summary.byNumber.numbersWithOfficeIssue)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Con alguna incidencia</span>
                  <span className="font-mono font-bold text-amber-800">
                    {fmtInt(summary.byNumber.numbersWithAnyException)}
                  </span>
                </div>
              </div>
            </div>

            {/* Level 2: Documentary Pairs (pools) */}
            <div className="bg-white/85 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Nivel 2 · Por Par Documental (Pedimento/Código)
              </p>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Total pares (ERP / Recepción)</span>
                  <span className="font-mono font-black text-slate-900">
                    {fmtInt(summary.byPair.totalPools)}{' '}
                    <span className="font-normal text-slate-500">
                      ({fmtInt(summary.byPair.erpPools)} / {fmtInt(summary.byPair.receiptPools)})
                    </span>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Con saldo &gt; 0 · Agotados (0)</span>
                  <span className="font-mono font-bold text-slate-800">
                    <span className="text-emerald-700">{fmtInt(summary.byPair.positiveQtyPools)}</span> ·{' '}
                    <span className="text-slate-500">{fmtInt(summary.byPair.exhaustedQtyPools)}</span>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Cantidad desconocida (null)</span>
                  <span className="font-mono font-black text-amber-700">
                    {fmtInt(summary.byPair.unknownQtyPools)}
                  </span>
                </div>
                {summary.byPair.receiptsPendingPairs > 0 && (
                  <div className="flex justify-between pt-1 border-t border-slate-100">
                    <span className="text-sky-800 font-semibold">Pendientes de cruzar recepciones</span>
                    <span className="font-mono font-black text-sky-900">
                      {fmtInt(summary.byPair.receiptsPendingPairs)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Level 3: Warehouse Blocks & Blocking Pending Items */}
            <div className="bg-white/85 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Nivel 3 · Bloques de Almacén y Pendientes
              </p>
              <div className="space-y-1.5 text-xs">
                {summary.byBlock.totalBlocks !== null && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Bloques leídos en reporte XLS</span>
                    <span className="font-mono font-black text-slate-900">
                      {fmtInt(summary.byBlock.totalBlocks)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">Bloques con incidencia de aduana</span>
                  <span className="font-mono font-black text-rose-700">
                    {fmtInt(summary.byBlock.officeIssueBlocks)}
                  </span>
                </div>
                {summary.lineCount !== null && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Partidas de recepción al corte</span>
                    <span className="font-mono font-black text-indigo-900">{fmtInt(summary.lineCount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">Total pendientes bloqueantes</span>
                  <span className="font-mono font-black text-purple-800">{fmtInt(summary.pendingCount)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Warehouse-Block Office Issues Detail (no extrapolation to other codes) */}
          {officeIssues.length > 0 && (
            <details className="bg-white/85 border border-rose-200 rounded-2xl p-4 shadow-xs text-xs">
              <summary className="cursor-pointer font-extrabold text-rose-900 flex items-center justify-between">
                <span>
                  Detalle de incidencias de aduana por bloque de almacén ({officeIssues.length} bloque(s) · sin extrapolar a otros productos)
                </span>
              </summary>
              <div className="mt-3 overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-[11px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rose-100 text-[10px] font-extrabold uppercase text-slate-400">
                      <th className="py-1.5 px-2">Pedimento</th>
                      <th className="py-1.5 px-2">Código</th>
                      <th className="py-1.5 px-2">Almacén</th>
                      <th className="py-1.5 px-2">Etiqueta reporte</th>
                      <th className="py-1.5 px-2">Reportada vs. Esperada</th>
                      <th className="py-1.5 px-2">Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rose-50">
                    {officeIssues.slice(0, 100).map((issue, idx) => (
                      <tr key={`oi-${issue.number}-${issue.code || ''}-${issue.warehouse || idx}-${idx}`}>
                        <td className="py-1.5 px-2 font-mono font-bold whitespace-pre">
                          {formatSatPedimento(issue.number)}
                        </td>
                        <td className="py-1.5 px-2 font-mono font-bold text-slate-800">{issue.code || '—'}</td>
                        <td className="py-1.5 px-2 text-slate-700">{issue.warehouse || '—'}</td>
                        <td className="py-1.5 px-2 text-slate-600">{issue.label || 'Sin etiqueta'}</td>
                        <td className="py-1.5 px-2 font-mono">
                          <span className="text-rose-700 font-bold">{issue.reported ?? '—'}</span> ≠{' '}
                          <span className="text-emerald-700 font-bold">{issue.expected ?? '—'}</span>
                        </td>
                        <td className="py-1.5 px-2 text-rose-800 font-semibold">
                          {translateReconcileReason(issue.reason)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {officeIssues.length > 100 && (
                  <p className="pt-2 text-[10px] text-slate-500">
                    Mostrando los primeros 100 bloques de {officeIssues.length}.
                  </p>
                )}
              </div>
            </details>
          )}

          {/* Known Proposal Quantities by Unit (strictly excluding qty=null and keeping ERP vs Receipt separate) */}
          {summary.byUnitKnownOnly.length > 0 && (
            <div className="bg-white/85 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    Subtotales Preliminares de Propuestas Conocidas por Unidad (Bloqueadas)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Excluye pares con cantidad desconocida (<code>null</code>), separa ERP de recepciones y jamás equivale a saldo disponible para facturar ni a existencia física.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {summary.byUnitKnownOnly.map((u) => (
                  <div key={u.unit} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white font-mono text-[10px] font-black">
                        {u.unit}
                      </span>
                      {u.unknownPools > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                          {u.unknownPools} desconocido(s) excluidos
                        </span>
                      )}
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Propuesta ERP (bloqueada)</span>
                      <span className="font-mono font-bold text-slate-900">{fmtInt(u.erpKnownQty)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Recepciones sin uso (prop.)</span>
                      <span className="font-mono font-bold text-sky-800">{fmtInt(u.receiptKnownQty)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Paginated Pending Queue (50 rows/page, preserving original receipt/historical identifiers) */}
          {pending.length > 0 && (
            <div className="bg-white/85 border border-purple-200 rounded-2xl p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                  <FileWarning className="w-4 h-4 text-purple-700" />
                  <span>
                    Bandeja Separada de Pendientes Bloqueantes ({filteredPending.length}
                    {filteredPending.length !== pending.length ? ` de ${pending.length}` : ''})
                  </span>
                </h3>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    aria-label="Página anterior de pendientes"
                    disabled={safePendingPage <= 1}
                    onClick={() => setPendingPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-900 font-bold border-none cursor-pointer disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                  </button>
                  <span className="font-bold text-purple-900">
                    Pág. {safePendingPage} / {pendingTotalPages}
                  </span>
                  <button
                    type="button"
                    aria-label="Página siguiente de pendientes"
                    disabled={safePendingPage >= pendingTotalPages}
                    onClick={() => setPendingPage((p) => Math.min(pendingTotalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-900 hover:bg-purple-800 text-white font-bold border-none cursor-pointer disabled:opacity-40"
                  >
                    Siguiente <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label="Buscar en pendientes"
                  value={pendingSearchText}
                  onChange={(e) => {
                    setPendingSearchText(e.target.value);
                    setPendingPage(1);
                  }}
                  placeholder="Buscar operación, pedimento, SKU o ID..."
                  className="px-2.5 py-1.5 rounded-xl border border-purple-200 font-mono text-xs"
                />
                <select
                  aria-label="Filtrar motivo de pendiente"
                  value={pendingReasonFilter}
                  onChange={(e) => {
                    setPendingReasonFilter(e.target.value);
                    setPendingPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-purple-200 bg-white text-xs font-bold"
                >
                  <option value="ALL">Motivo pendiente: Todos ({pending.length})</option>
                  {summary.pendingByReason.map(({ reason, count }) => (
                    <option key={reason} value={reason}>
                      {translateReconcileReason(reason)} ({count})
                    </option>
                  ))}
                </select>
              </div>

              {visiblePending.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  No hay partidas pendientes que coincidan con el filtro.
                </p>
              ) : (
                <div className="space-y-2">
                  {visiblePending.map((item, idx) => {
                    const meta = RECONCILE_REASON_META[item.reason] || {
                      label: item.reason,
                      badge: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    return (
                      <div
                        key={`${item.id || item.number || idx}-${idx}`}
                        className="p-3 rounded-xl bg-purple-50/40 border border-purple-200/70 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${meta.badge}`}>
                              {meta.label}
                            </span>
                            {item.operation_number && (
                              <span className="px-1.5 py-0.5 rounded bg-white border border-purple-200 font-mono text-[10px] font-black text-purple-950">
                                {item.operation_number}
                              </span>
                            )}
                            {item.number && (
                              <span className="font-mono font-black text-slate-900 whitespace-pre">
                                {formatSatPedimento(item.number)}
                              </span>
                            )}
                            {item.pedimento_number && (
                              <span className="font-mono font-bold text-slate-800">
                                Pedimento orig.: {item.pedimento_number}
                              </span>
                            )}
                            {item.sku && <span className="font-mono font-bold text-slate-800">SKU: {item.sku}</span>}
                            {item.reception_date && (
                              <span className="font-mono text-[10px] text-slate-500">
                                Fecha: {item.reception_date}
                              </span>
                            )}
                          </div>
                          {Array.isArray(item.numbers) && item.numbers.length > 0 && (
                            <p className="text-[11px] font-mono text-slate-600">
                              Pedimentos: {item.numbers.map((n) => formatSatPedimento(n)).join(' / ')}
                            </p>
                          )}
                          {(item.id || item.reception_id) && (
                            <p className="text-[10px] font-mono text-slate-500">
                              {item.id ? `Línea: ${item.id}` : ''}
                              {item.id && item.reception_id ? ' · ' : ''}
                              {item.reception_id ? `Recepción: ${item.reception_id}` : ''}
                            </p>
                          )}
                          {item.evidence && <p className="text-[11px] text-slate-600">{item.evidence}</p>}
                        </div>
                        <div className="text-right font-mono font-black text-slate-900">
                          {fmtInt(item.qty)} {item.unit || ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Shared Family Equivalences Visualization */}
          {sharedFamilyPools.length > 0 && (
            <div className="bg-white/85 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-purple-700" />
                  <span>Visualización de Equivalencias Compartidas por Familia ({sharedFamilyPools.length})</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Cada fila representa un único saldo compartido entre las variantes respaldadas por el pedimento; nunca se multiplica por color.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {sharedFamilyPools.slice(0, 12).map((p) => (
                  <div
                    key={`fam-${p.number}-${p.code}`}
                    className="p-3 rounded-xl bg-purple-50/30 border border-purple-200/70 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-slate-900 whitespace-pre">
                        {formatSatPedimento(p.number)}
                      </span>
                      <span className="font-mono font-black text-purple-900">
                        {formatDocumentaryQty(p.qty)} {p.unit}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Familia origen: <strong className="font-mono">{p.code}</strong>
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {p.skus.map((s) => (
                        <span
                          key={s}
                          className="px-1.5 py-0.5 rounded bg-white border border-purple-200 font-mono text-[10px] font-bold text-purple-900"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Exceptions & Reconciled Pairs Explorer (50 rows/page) */}
          <div className="bg-white/85 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5" />
                  <span>Bandeja de Conciliación y Excepciones ({filteredPools.length} pares)</span>
                </p>
                <div className="flex items-center gap-2 text-xs">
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

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                <input
                  type="text"
                  aria-label="Buscar en conciliación"
                  value={searchText}
                  onChange={(e) => {
                    setSearchText(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Buscar pedimento, código, op. o SKU..."
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
                />
                <select
                  aria-label="Filtrar clasificación documental"
                  value={openingCategoryFilter}
                  onChange={(e) => {
                    setOpeningCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="ALL">Vista: Todas ({pools.length})</option>
                  <option value="erp_balance">Saldos ERP ({summary.byOpeningCategory.erpBalance.pairs})</option>
                  <option value="matched_purchase">Compras cotejadas ({summary.byOpeningCategory.matchedPurchase.pairs})</option>
                  <option value="additional_receipt">Recepciones adicionales ({summary.byOpeningCategory.additionalReceipt.pairs})</option>
                  <option value="without_receipt">Sin recepción asociada ({summary.byOpeningCategory.withoutReceipt.pairs})</option>
                  <option value="pending_clarification">Pendientes de aclaración ({summary.byOpeningCategory.pendingClarification.pairs})</option>
                </select>
                <select
                  aria-label="Filtrar origen"
                  value={sourceFilter}
                  onChange={(e) => {
                    setSourceFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="ALL">Origen: Todos</option>
                  <option value="erp">ERP (CONTPAQi)</option>
                  <option value="receipt">Recepción (Portal)</option>
                </select>
                <select
                  aria-label="Filtrar saldo"
                  value={qtyFilter}
                  onChange={(e) => {
                    setQtyFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="ALL">Saldo: Todos</option>
                  <option value="POSITIVE">Con saldo (&gt; 0)</option>
                  <option value="ZERO">Agotados (0 real)</option>
                  <option value="UNKNOWN">Desconocido (null)</option>
                </select>
                <select
                  aria-label="Filtrar incidencia"
                  value={reasonFilter}
                  onChange={(e) => {
                    setReasonFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="ALL">Incidencias: Todas</option>
                  <option value="WITH_ISSUES">Solo con incidencias</option>
                  <option value="CLEAN">Sin incidencias (cuadrados)</option>
                  {summary.byPair.byReason.map(({ reason, count }) => (
                    <option key={reason} value={reason}>
                      {translateReconcileReason(reason)} ({count})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {visiblePools.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                No hay pares que coincidan con el filtro seleccionado.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 px-3">Pedimento (SAT) / Aduana</th>
                      <th className="py-2.5 px-3">Código / Origen</th>
                      <th className="py-2.5 px-3">SKUs Vinculados</th>
                      <th className="py-2.5 px-3 text-right">Comp. ERP / Recib.</th>
                      <th className="py-2.5 px-3 text-right">Propuesta (Bloqueada)</th>
                      <th className="py-2.5 px-3">Incidencias Acumulativas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visiblePools.map((p) => {
                      const decoded = decodeCustomsPedimento(p.number);
                      const isUnknown = p.qty === null || p.qty === undefined;
                      const isZero = !isUnknown && Number(p.qty) === 0;
                      const reasons = Array.isArray(p.reasons) ? p.reasons : [];
                      const openingCls = classifyCustomsOpeningPool(p);

                      return (
                        <tr key={`${p.number}-${p.code}`} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <p className="font-mono font-black text-slate-900 whitespace-pre">
                              {formatSatPedimento(p.number)}
                            </p>
                            {decoded && (
                              <p className="text-[10px] text-slate-500">
                                Aduana {decoded.officeCode} · {decoded.officeLabel}
                              </p>
                            )}
                            {p.operation && (
                              <p className="text-[10px] font-mono font-bold text-indigo-700">{p.operation}</p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap space-y-1">
                            <p className="font-mono font-bold text-slate-900">{p.code}</p>
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                  p.source === 'erp'
                                    ? 'bg-indigo-50 text-indigo-800'
                                    : 'bg-teal-50 text-teal-800'
                                }`}
                              >
                                {p.source === 'erp' ? 'ERP' : 'Recepción'} · {p.unit}
                              </span>
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${openingCls.meta.badge}`}
                              >
                                {openingCls.meta.shortLabel}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 space-y-1">
                            {openingCls.isSharedFamily && (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200 text-[9px] font-extrabold">
                                Saldo compartido ({openingCls.variantCount} variantes · sin duplicar)
                              </span>
                            )}
                            <div className="flex flex-wrap gap-1">
                              {(p.skus || []).length === 0 ? (
                                <span className="text-[10px] text-slate-400 italic">Sin SKU vinculado</span>
                              ) : (
                                p.skus.map((s) => (
                                  <span
                                    key={s}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold"
                                  >
                                    {s}
                                  </span>
                                ))
                              )}
                            </div>
                            {p.proposal && Array.isArray(p.proposal.skus) && p.proposal.skus.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="text-[9px] font-extrabold uppercase text-amber-800">
                                  Propuesta revisión:
                                </span>
                                {p.proposal.skus.map((s) => (
                                  <span
                                    key={`prop-${s}`}
                                    className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-mono text-[10px] font-bold"
                                  >
                                    {s}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {fmtInt(p.purchased)} / {fmtInt(p.received)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {isUnknown ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 border border-amber-300 font-extrabold text-[10px]">
                                Desconocido
                              </span>
                            ) : isZero ? (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-mono font-bold text-[10px]">
                                0 (Agotado)
                              </span>
                            ) : (
                              <span className="font-mono font-black text-slate-900">
                                {formatDocumentaryQty(p.qty)}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {reasons.length === 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                                <CheckCircle2 className="w-3 h-3" /> Cuadrado (bloqueado hasta revisión)
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {reasons.map((r) => {
                                  const rMeta = RECONCILE_REASON_META[r] || {
                                    label: r,
                                    badge: 'bg-slate-100 text-slate-700 border-slate-200',
                                  };
                                  return (
                                    <span
                                      key={r}
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${rMeta.badge}`}
                                    >
                                      {rMeta.label}
                                    </span>
                                  );
                                })}
                              </div>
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
        </>
      )}
    </div>
  );
}
