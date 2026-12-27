'use client';

import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import {
  FolderOpen,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Ship,
  Package,
  ShieldCheck,
  Plus,
  Trash2,
  Upload,
  Eye,
  EyeOff,
  Copy,
  ArrowLeft,
  ArrowRight,
  Save,
  Building2,
  Calculator,
  ChevronDown,
  ChevronUp,
  Scale,
  FileCheck,
  Clock,
  Download,
  Settings,
  ClipboardPaste,
  X,
  PenTool,
  Mail,
  Search,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { resolvePreReceptionDestination } from '@/lib/comercio-exterior/warehouse-resolver.mjs';
import {
  OPERATION_STAGES,
  REQUIRED_DOCUMENT_SLOTS,
  extractAmbienteFromPO,
  extractShipmentsFromPO,
  embedShipmentsInNotes,
  createNewPartialShipment,
  splitShipmentByDispatches,
  augmentPoItemsWithContainerExtras,
  buildConsolidatedPoItems,
  computeCrossPoOutboundShipments,
  getEffectiveItemsForShipment,
  getShipmentItemQtyMap,
  computePoFulfillmentSummary,
  evaluateComplianceRegla318AndArt81,
  aggregateDispatchesFromContainers,
  generateCustomsLetterText,
  buildCustomsLetterModel,
  extractSupplierContract,
  getDefaultImporterProfile,
  detectNeedsClarificationLetter,
  toIsoDateInput,
  parseExcelPasteContainers,
  classifyShippingDocumentSlot,
  filterDocsForShipment,
  buildShipmentDocStoragePath,
  getDocShipmentId,
  groupShipmentsByOperation,
  matchReceptionToOperationGroup,
  buildDraftReceptionPatchForGroup,
  embedShipmentIdInReceptionNotes,
  classifyPoDocumentationStatus,
} from '@/lib/comercio-exterior/operation-ambiente.mjs';
import {
  downloadOfficialCustomsLetterPdf,
  detectLetterheadSafeZones,
  DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES,
  DEFAULT_CORPORATE_SAFE_ZONES,
} from '@/lib/comercio-exterior/export-letters-pdf.mjs';
import { savePurchaseOrderShipmentsWithCas } from '@/lib/comercio-exterior/shipment-persistence.mjs';
import { calculateTerminalStorageStatus } from '@/lib/comercio-exterior/customs-clearance.mjs';
import {
  createDefaultMveData,
  evaluateMveArt81Readiness,
} from '@/lib/comercio-exterior/mve.mjs';
import CustomsClearanceTracker from './CustomsClearanceTracker';
import ShipmentControlTower from './ShipmentControlTower';
import SendBrokerPackageModal from './SendBrokerPackageModal';
import MvePanel from './MvePanel';

const LETTER_PAGE_W = 612; // 8.5 in at 72 DPI (1px === 1pt)
const LETTER_PAGE_H = 792; // 11 in at 72 DPI
const LETTER_MARGIN_X = 56.7; // 20 mm matching export-letters-pdf.mjs

function CustomsLetterSheetPreview({
  letterModel,
  generatedLetter,
  activeLetterType,
  normalizedImporter,
}) {
  const outerRef = useRef(null);
  const contentRef = useRef(null);
  const hasCustomBg = Boolean(normalizedImporter?.letterheadBgDataUrl);

  const [containerWidth, setContainerWidth] = useState(540);
  const [safeZones, setSafeZones] = useState(() =>
    hasCustomBg ? DEFAULT_CUSTOM_LETTERHEAD_SAFE_ZONES : DEFAULT_CORPORATE_SAFE_ZONES
  );
  const [fitMeta, setFitMeta] = useState({ scale: 1, multiPage: false });

  useEffect(() => {
    let active = true;
    if (!hasCustomBg) {
      setSafeZones(DEFAULT_CORPORATE_SAFE_ZONES);
      return;
    }
    detectLetterheadSafeZones(normalizedImporter.letterheadBgDataUrl).then((zones) => {
      if (active && zones) setSafeZones(zones);
    });
    return () => {
      active = false;
    };
  }, [hasCustomBg, normalizedImporter?.letterheadBgDataUrl]);

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(260, el.clientWidth - 16);
      setContainerWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const topSafePx = Math.round(safeZones.topRatio * LETTER_PAGE_H);
  const bottomSafePx = Math.round((1 - safeZones.bottomRatio) * LETTER_PAGE_H);
  const safeHeightPx = Math.max(220, LETTER_PAGE_H - topSafePx - bottomSafePx);

  const parsedLetter = useMemo(() => {
    const repName = String(letterModel?.importer?.legalRepName || '').trim();
    const repRfc = String(letterModel?.importer?.legalRepRfc || '').trim();
    const lines = String(generatedLetter || '').split('\n');
    let cutIdx = lines.length;
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 12); i--) {
      const t = lines[i].trim();
      if (
        t === '' ||
        /^atentamente[,.:]?$/i.test(t) ||
        t === repName ||
        (repRfc && t === repRfc) ||
        t.startsWith('Representante Legal de ') ||
        /^_{4,}$/.test(t)
      ) {
        cutIdx = i;
      } else {
        break;
      }
    }

    const bodyLines = lines.slice(0, cutIdx);
    let idx = 0;
    let centeredTitle = '';
    let rightDateLine = '';

    if (
      activeLetterType === 'aclaratoria' &&
      bodyLines[idx] &&
      bodyLines[idx].trim().toUpperCase() === 'CARTA ACLARATORIA'
    ) {
      centeredTitle = bodyLines[idx].trim();
      idx++;
    }

    while (idx < bodyLines.length && bodyLines[idx].trim() === '') idx++;
    if (bodyLines[idx] && bodyLines[idx].trim() === String(letterModel?.dateLine || '').trim()) {
      rightDateLine = bodyLines[idx].trim();
      idx++;
    }
    while (idx < bodyLines.length && bodyLines[idx].trim() === '') idx++;

    const remainingLines = bodyLines.slice(idx);

    const tableStartIdx =
      activeLetterType === 'no_previo'
        ? remainingLines.findIndex((l) => l.trim().startsWith('| FACTURA |'))
        : -1;
    let tableEndIdx = -1;
    if (tableStartIdx >= 0) {
      tableEndIdx = tableStartIdx;
      while (
        tableEndIdx + 1 < remainingLines.length &&
        remainingLines[tableEndIdx + 1].trim().startsWith('|')
      ) {
        tableEndIdx++;
      }
    }

    const beforeTable =
      tableStartIdx >= 0
        ? remainingLines.slice(0, tableStartIdx).join('\n').trimEnd()
        : remainingLines.join('\n').trimEnd();
    const afterTable =
      tableStartIdx >= 0
        ? remainingLines.slice(tableEndIdx + 1).join('\n').trimStart()
        : '';

    return {
      centeredTitle,
      rightDateLine,
      beforeTable,
      afterTable,
      showAtentamente: activeLetterType === 'no_previo' || activeLetterType === 'aclaratoria',
      showLine: activeLetterType === 'no_previo',
      showRepRfc:
        activeLetterType === 'no_previo' && Boolean(letterModel?.importer?.legalRepRfc),
      compact: activeLetterType === 'no_previo',
    };
  }, [generatedLetter, activeLetterType, letterModel]);

  // Synchronously fit content inside the exact letterhead safe box (mirroring PDF 2-pass auto-fit)
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const applyScale = (s) => {
      if (s >= 0.999) {
        el.style.transform = 'none';
        el.style.width = '100%';
      } else {
        el.style.transform = `scale(${s})`;
        el.style.transformOrigin = 'top left';
        el.style.width = `${(100 / s).toFixed(3)}%`;
      }
    };

    applyScale(1);
    const naturalH = el.scrollHeight;
    if (naturalH <= safeHeightPx) {
      setFitMeta((prev) =>
        prev.scale === 1 && !prev.multiPage ? prev : { scale: 1, multiPage: false }
      );
      return;
    }

    // Binary search largest crisp scale in [0.72, 0.98] that stays strictly above the footer
    let lo = 0.72;
    let hi = 0.98;
    let best = null;
    for (let iter = 0; iter < 6; iter++) {
      const mid = Number(((lo + hi) / 2).toFixed(3));
      applyScale(mid);
      if (el.scrollHeight * mid <= safeHeightPx - 2) {
        best = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    if (best !== null) {
      applyScale(best);
      const rounded = Number(best.toFixed(2));
      setFitMeta((prev) =>
        prev.scale === rounded && !prev.multiPage ? prev : { scale: rounded, multiPage: false }
      );
    } else {
      // Truly multi-page letter: keep crisp readable 100% scale & scroll smoothly inside the safe white box only
      applyScale(1);
      setFitMeta((prev) =>
        prev.scale === 1 && prev.multiPage ? prev : { scale: 1, multiPage: true }
      );
    }
  }, [parsedLetter, safeHeightPx, activeLetterType, normalizedImporter?.signatureDataUrl]);

  const sheetScale = Math.min(1, containerWidth / LETTER_PAGE_W);
  const scaledHeight = Math.round(LETTER_PAGE_H * sheetScale);
  const baseFontPx = activeLetterType === 'no_previo' ? 8.2 : 9.3;
  const baseLineHeight = activeLetterType === 'no_previo' ? 1.35 : 1.38;

  return (
    <div className="border border-slate-300 rounded-xl bg-slate-100/90 shadow-inner overflow-hidden">
      {/* Barra informativa de encuadre proporcional */}
      <div className="px-3 py-1.5 bg-white/90 border-b border-slate-200 flex items-center justify-between gap-2 text-[10px]">
        <span className="font-bold text-slate-600">
          Vista previa proporcional · Hoja Carta (215.9 × 279.4 mm)
        </span>
        {fitMeta.multiPage ? (
          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
            Carta extensa · 2+ págs. en PDF (desplaza dentro del área segura)
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
            1 pág. · Sin empalme con membrete
            {fitMeta.scale < 0.99 ? ` (Auto-ajuste ${Math.round(fitMeta.scale * 100)}%)` : ''}
          </span>
        )}
      </div>

      {/* Escritorio con hoja Carta real escalada proporcionalmente */}
      <div
        ref={outerRef}
        className="p-2 overflow-y-auto max-h-[600px] flex justify-center"
      >
        <div
          style={{
            width: `${Math.round(LETTER_PAGE_W * sheetScale)}px`,
            height: `${scaledHeight}px`,
            position: 'relative',
            flexShrink: 0,
          }}
        >
          <div
            className="bg-white shadow-md border border-slate-200 relative select-text"
            style={{
              width: `${LETTER_PAGE_W}px`,
              height: `${LETTER_PAGE_H}px`,
              transform: `scale(${sheetScale})`,
              transformOrigin: 'top left',
              overflow: 'hidden',
            }}
          >
            {/* Hoja membretada completa (100% × 100%, idéntica al PDF oficial) */}
            {hasCustomBg ? (
              <img
                src={normalizedImporter.letterheadBgDataUrl}
                alt="Hoja membretada"
                className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
              />
            ) : (
              <>
                {/* Encabezado corporativo automático cuando no hay hoja membretada */}
                <div
                  className="absolute flex items-center justify-between gap-3 pb-2 border-b-2 border-[#6a9a04]"
                  style={{
                    top: '28px',
                    left: `${LETTER_MARGIN_X}px`,
                    right: `${LETTER_MARGIN_X}px`,
                  }}
                >
                  {normalizedImporter.letterheadLogoUrl ? (
                    <img
                      src={normalizedImporter.letterheadLogoUrl}
                      alt={normalizedImporter.name}
                      className="h-9 w-auto max-w-[140px] shrink-0 object-contain"
                    />
                  ) : (
                    <span className="font-black text-[#6a9a04] text-sm">
                      {normalizedImporter.name}
                    </span>
                  )}
                  <div className="text-right text-[8px] text-slate-500 leading-tight">
                    <div className="font-black text-slate-800 text-[8.5px]">
                      {normalizedImporter.name}
                    </div>
                    <div>RFC: {normalizedImporter.rfc}</div>
                    <div>
                      {[normalizedImporter.phone, normalizedImporter.email]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </div>
                {/* Pie corporativo automático */}
                <div
                  className="absolute pt-1.5 border-t border-slate-200 text-center text-[7px] text-slate-500 leading-tight"
                  style={{
                    bottom: '22px',
                    left: `${LETTER_MARGIN_X}px`,
                    right: `${LETTER_MARGIN_X}px`,
                  }}
                >
                  {normalizedImporter.name} · RFC {normalizedImporter.rfc} ·{' '}
                  {normalizedImporter.address}
                </div>
              </>
            )}

            {/* Zona segura estrictamente acotada entre encabezado y pie del membrete */}
            <div
              style={{
                position: 'absolute',
                top: `${topSafePx}px`,
                bottom: `${bottomSafePx}px`,
                left: `${LETTER_MARGIN_X}px`,
                right: `${LETTER_MARGIN_X}px`,
                overflowY: fitMeta.multiPage ? 'auto' : 'hidden',
                overflowX: 'hidden',
              }}
            >
              <div
                ref={contentRef}
                className="font-sans text-slate-900"
                style={{
                  fontSize: `${baseFontPx}px`,
                  lineHeight: baseLineHeight,
                }}
              >
                {parsedLetter.centeredTitle && (
                  <div
                    className="text-center font-bold text-slate-900 mb-1"
                    style={{ fontSize: '11.8px' }}
                  >
                    {parsedLetter.centeredTitle}
                  </div>
                )}

                {parsedLetter.rightDateLine && (
                  <div className="text-right text-slate-900 mb-2">
                    {parsedLetter.rightDateLine}
                  </div>
                )}

                <div className="whitespace-pre-wrap text-justify">
                  {parsedLetter.beforeTable}
                </div>

                {activeLetterType === 'no_previo' &&
                  (letterModel?.noPrevioRows || []).length > 0 && (
                    <div className="my-2">
                      <table
                        className="w-full border-collapse font-sans"
                        style={{ fontSize: '7.6px', lineHeight: 1.28 }}
                      >
                        <thead>
                          <tr>
                            <th
                              className="border border-slate-700 px-1.5 py-1 text-center font-bold bg-slate-50/80"
                              style={{ width: '21%' }}
                            >
                              FACTURA
                            </th>
                            <th className="border border-slate-700 px-1.5 py-1 text-center font-bold bg-slate-50/80">
                              DESCRIPCION
                            </th>
                            <th
                              className="border border-slate-700 px-1.5 py-1 text-center font-bold bg-slate-50/80"
                              style={{ width: '23%' }}
                            >
                              VALOR USD
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {letterModel.noPrevioRows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              <td className="border border-slate-700 px-1.5 py-1 text-center font-mono">
                                {row.factura}
                              </td>
                              <td className="border border-slate-700 px-1.5 py-1 text-left">
                                {row.descripcion}
                              </td>
                              <td className="border border-slate-700 px-1.5 py-1 text-center font-mono whitespace-nowrap">
                                $
                                {Number(row.valorUsd || 0).toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                            </tr>
                          ))}
                          <tr>
                            <td colSpan={2} className="border-none" />
                            <td className="border border-slate-700 px-1.5 py-1 text-center font-bold whitespace-nowrap">
                              TOTAL: $
                              {Number(letterModel.noPrevioTotalUsd || 0).toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              USD
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}

                {parsedLetter.afterTable && (
                  <div className="whitespace-pre-wrap text-justify">
                    {parsedLetter.afterTable}
                  </div>
                )}

                {/* Bloque de Firma Centrado (idéntico al PDF oficial en las 3 cartas) */}
                <div
                  className="flex flex-col items-center text-center"
                  style={{ marginTop: parsedLetter.compact ? '6px' : '10px' }}
                >
                  {parsedLetter.showAtentamente && (
                    <div
                      className="font-bold text-slate-900"
                      style={{
                        fontSize: parsedLetter.compact ? '8.5px' : '9.2px',
                        marginBottom: '2px',
                      }}
                    >
                      ATENTAMENTE
                    </div>
                  )}
                  {normalizedImporter?.signatureDataUrl ? (
                    <img
                      src={normalizedImporter.signatureDataUrl}
                      alt="Firma digitalizada"
                      className="object-contain"
                      style={{
                        height: parsedLetter.compact ? '40px' : '48px',
                        mixBlendMode: 'multiply',
                      }}
                    />
                  ) : (
                    <div style={{ height: parsedLetter.compact ? '26px' : '32px' }} />
                  )}
                  {parsedLetter.showLine && (
                    <div
                      className="border-b border-slate-600"
                      style={{ width: '190px', marginTop: '2px', marginBottom: '4px' }}
                    />
                  )}
                  <div
                    className="font-bold text-slate-900 leading-tight"
                    style={{ fontSize: parsedLetter.compact ? '8.8px' : '9.2px' }}
                  >
                    {letterModel?.importer?.legalRepName}
                  </div>
                  {parsedLetter.showRepRfc && (
                    <div
                      className="text-slate-800 leading-tight"
                      style={{ fontSize: parsedLetter.compact ? '8.2px' : '8.8px' }}
                    >
                      {letterModel?.importer?.legalRepRfc}
                    </div>
                  )}
                  <div
                    className="text-slate-800 leading-tight"
                    style={{ fontSize: parsedLetter.compact ? '8.2px' : '8.8px' }}
                  >
                    Representante Legal de {letterModel?.importer?.name}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OperationAmbienteView({
  purchaseOrders = [],
  onOrdersChange,
  manufacturers = [],
  products = [],
  importerFiscalProfile = null,
  onOpenImporterSettings,
  receptions = [],
  onSendDispatchToQuoter,
}) {
  const supabase = createClient();
  const normalizedImporter = useMemo(
    () => getDefaultImporterProfile(importerFiscalProfile || {}),
    [importerFiscalProfile]
  );
  const [orders, setOrders] = useState(purchaseOrders);
  const [subView, setSubView] = useState('tower'); // 'tower' (General Table) | 'detail' (Single Operation Ambiente)
  const [activeDetailTab, setActiveDetailTab] = useState('operacion'); // 'operacion' | 'contenedores' | 'puerto' | 'expediente' | 'cartas' | 'mve'
  const [verifierExpanded, setVerifierExpanded] = useState(null); // null = auto (collapsed if 8/8 green, open if alerts)
  const [showAllVerifierRows, setShowAllVerifierRows] = useState(false);
  const [showLetterPreview, setShowLetterPreview] = useState(false);
  const [dispatchPickerAction, setDispatchPickerAction] = useState(null); // 'broker' | 'quoter' | null
  const [selectedPoId, setSelectedPoId] = useState(() => purchaseOrders[0]?.id || '');
  const [selectedShipmentId, setSelectedShipmentId] = useState('emb-1');
  const [shipmentsList, setShipmentsList] = useState([]);
  const [stageFilter, setStageFilter] = useState('all');
  const [docStatusFilter, setDocStatusFilter] = useState('all'); // 'all' | 'pending' | 'completed'
  const [traySearch, setTraySearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState('');
  const [toast, setToast] = useState(null);
  const [activeLetterType, setActiveLetterType] = useState('carta_318');
  const [letterDispatchScope, setLetterDispatchScope] = useState('ALL');
  const [copiedLetter, setCopiedLetter] = useState(false);
  const [exportingLetterPdf, setExportingLetterPdf] = useState(false);
  const [brokerModalDispatch, setBrokerModalDispatch] = useState(null);
  const [supplierSkuMappings, setSupplierSkuMappings] = useState([]);
  const [excelPasteOpen, setExcelPasteOpen] = useState(false);
  const [excelPasteText, setExcelPasteText] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState(null);
  const [splittingDispatches, setSplittingDispatches] = useState(false);
  const [poDocsMap, setPoDocsMap] = useState(() => {
    const map = {};
    for (const r of receptions || []) {
      if (r.purchase_order_id && Array.isArray(r.docs)) {
        map[r.purchase_order_id] = [...(map[r.purchase_order_id] || []), ...r.docs];
      }
    }
    return map;
  });

  const draftStorageKey = (poId, shId) => `greenland_ambiente_draft_v1::${poId}::${shId}`;

  const saveLocalDraft = (poId, shObj) => {
    if (typeof window === 'undefined' || !poId || !shObj?.shipmentId) return;
    try {
      window.localStorage.setItem(
        draftStorageKey(poId, shObj.shipmentId),
        JSON.stringify({ savedAt: Date.now(), data: shObj })
      );
    } catch {}
  };

  const clearLocalDraft = (poId, shId) => {
    if (typeof window === 'undefined' || !poId || !shId) return;
    try {
      window.localStorage.removeItem(draftStorageKey(poId, shId));
    } catch {}
  };

  const readLocalDraft = (poId, shId, dbUpdatedAt) => {
    if (typeof window === 'undefined' || !poId || !shId) return null;
    try {
      const raw = window.localStorage.getItem(draftStorageKey(poId, shId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const dbTs = Date.parse(dbUpdatedAt || '') || 0;
      if (parsed?.data && parsed.savedAt > dbTs) {
        return parsed.data;
      }
      window.localStorage.removeItem(draftStorageKey(poId, shId));
    } catch {}
    return null;
  };

  // Sync incoming purchaseOrders prop ONLY when prop itself changes (NEVER on selectedPoId change!),
  // and ALWAYS prefer whichever copy has the newer updated_at so saved edits can never be reverted.
  useEffect(() => {
    if (!Array.isArray(purchaseOrders) || purchaseOrders.length === 0) return;
    setOrders((prev) => {
      const prevById = new Map((prev || []).map((o) => [o.id, o]));
      const merged = purchaseOrders.map((incoming) => {
        const local = prevById.get(incoming.id);
        if (!local) return incoming;
        const localTs = Date.parse(local.updated_at || '') || 0;
        const incTs = Date.parse(incoming.updated_at || '') || 0;
        return localTs > incTs ? local : incoming;
      });
      latestOrdersRef.current = merged;
      return merged;
    });
    setSelectedPoId((curr) => curr || purchaseOrders[0]?.id || '');
  }, [purchaseOrders]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const selectedPO = useMemo(
    () => orders.find((o) => o.id === selectedPoId) || orders[0] || null,
    [orders, selectedPoId]
  );

  const selectedSupplier = useMemo(() => {
    if (!selectedPO) return null;
    return (
      manufacturers.find((m) => String(m.id) === String(selectedPO.supplier_id)) || null
    );
  }, [selectedPO, manufacturers]);

  const supplierContract2027 = useMemo(
    () => (selectedSupplier ? extractSupplierContract(selectedSupplier) : null),
    [selectedSupplier]
  );

  const [ambiente, setAmbiente] = useState(() =>
    selectedPO ? extractAmbienteFromPO(selectedPO, selectedSupplier) : {}
  );

  // Always-fresh refs to eliminate stale closures during auto-save, navigation & bulk uploads
  const latestOrdersRef = useRef(orders);
  const latestAmbienteRef = useRef(ambiente);
  const latestShipmentsRef = useRef(shipmentsList);
  const isDirtyRef = useRef(isDirty);
  const selectedPoRef = useRef(selectedPO);
  const selectedShipmentIdRef = useRef(selectedShipmentId);
  latestOrdersRef.current = orders;
  latestAmbienteRef.current = ambiente;
  latestShipmentsRef.current = shipmentsList;
  isDirtyRef.current = isDirty;
  selectedPoRef.current = selectedPO;
  selectedShipmentIdRef.current = selectedShipmentId;

  const hydrateFromPo = (poObj, desiredShId = null) => {
    if (!poObj) return;
    const supObj =
      manufacturers.find((m) => String(m.id) === String(poObj.supplier_id)) || null;
    const extracted = extractShipmentsFromPO(poObj, supObj, normalizedImporter).map((sh) => {
      const recovered = readLocalDraft(poObj.id, sh.shipmentId, poObj.updated_at);
      return recovered ? { ...sh, ...recovered } : sh;
    });
    const wantedId = desiredShId || selectedShipmentIdRef.current;
    const target = extracted.find((s) => s.shipmentId === wantedId) || extracted[0];
    latestShipmentsRef.current = extracted;
    latestAmbienteRef.current = target;
    selectedShipmentIdRef.current = target.shipmentId;
    setShipmentsList(extracted);
    setSelectedShipmentId(target.shipmentId);
    setAmbiente(target);
    const hadLocalDraft = Boolean(readLocalDraft(poObj.id, target.shipmentId, poObj.updated_at));
    isDirtyRef.current = hadLocalDraft;
    setIsDirty(hadLocalDraft);
    setSaveError('');
    if (hadLocalDraft) {
      showToast('Se recuperó un borrador local no guardado — sincronizando con base de datos...');
    }
  };

  // Fetch freshest purchase_orders straight from Supabase on mount so switching tabs or soft nav NEVER shows stale data
  useEffect(() => {
    let active = true;
    async function refreshLiveOrdersFromSupabase() {
      try {
        const { data, error } = await supabase
          .from('purchase_orders')
          .select('id, notes, updated_at, status, items:purchase_order_items(id, product_id, quantity, unit_price_usd, products(name, sku))');
        if (!active || error || !Array.isArray(data) || data.length === 0) return;
        const freshById = new Map(data.map((r) => [r.id, r]));
        let nextMerged = null;
        setOrders((prev) => {
          nextMerged = (prev || []).map((o) => {
            const fresh = freshById.get(o.id);
            if (!fresh) return o;
            const localTs = Date.parse(o.updated_at || '') || 0;
            const freshTs = Date.parse(fresh.updated_at || '') || 0;
            const freshItems = Array.isArray(fresh.items) ? fresh.items : o.items;
            return freshTs >= localTs
              ? { ...o, notes: fresh.notes, updated_at: fresh.updated_at, status: fresh.status, items: freshItems }
              : { ...o, items: freshItems };
          });
          latestOrdersRef.current = nextMerged;
          return nextMerged;
        });
        if (nextMerged) {
          onOrdersChange?.(nextMerged);
          const currentPoId = selectedPoRef.current?.id;
          if (currentPoId && !isDirtyRef.current) {
            const refreshedPo = nextMerged.find((o) => o.id === currentPoId);
            if (refreshedPo) hydrateFromPo(refreshedPo, selectedShipmentIdRef.current);
          }
        }
      } catch {
        // Keep current state if offline
      }
    }
    refreshLiveOrdersFromSupabase();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (selectedPO) {
      hydrateFromPo(selectedPO, selectedShipmentIdRef.current);
    }
  }, [selectedPO?.id, selectedSupplier?.id]);

  const updateAmbienteDirty = (updater) => {
    const prevAmb = latestAmbienteRef.current || ambiente;
    const nextAmb = typeof updater === 'function' ? updater(prevAmb) : updater;
    const prevList =
      latestShipmentsRef.current?.length > 0 ? latestShipmentsRef.current : [nextAmb];
    const nextList = prevList.map((s) =>
      s.shipmentId === nextAmb.shipmentId ? nextAmb : s
    );
    latestAmbienteRef.current = nextAmb;
    latestShipmentsRef.current = nextList;
    isDirtyRef.current = true;
    setAmbiente(nextAmb);
    setShipmentsList(nextList);
    setIsDirty(true);
    setSaveError('');
    if (selectedPoRef.current?.id) {
      saveLocalDraft(selectedPoRef.current.id, nextAmb);
    }
  };

  const handleSelectShipmentAdmin = async (shId) => {
    if (isDirtyRef.current) await handleSaveAmbiente(true);
    const list = latestShipmentsRef.current || shipmentsList;
    const found = list.find((s) => s.shipmentId === shId);
    if (!found) return;
    selectedShipmentIdRef.current = found.shipmentId;
    latestAmbienteRef.current = found;
    isDirtyRef.current = false;
    setSelectedShipmentId(found.shipmentId);
    setAmbiente(found);
    setIsDirty(false);
    setSaveError('');
    setVerifierExpanded(null);
    setShowAllVerifierRows(false);
    setDispatchPickerAction(null);
  };

  const handleSwitchSubView = async (nextView) => {
    if (isDirtyRef.current) {
      await handleSaveAmbiente(true);
    }
    setDispatchPickerAction(null);
    setSubView(nextView);
  };

  const handleSwitchPo = async (poId, targetShId = null) => {
    if (isDirtyRef.current) {
      await handleSaveAmbiente(true);
    }
    const poObj = (latestOrdersRef.current || orders).find((o) => o.id === poId);
    selectedShipmentIdRef.current = targetShId || 'emb-1';
    setSelectedPoId(poId);
    setVerifierExpanded(null);
    setShowAllVerifierRows(false);
    setDispatchPickerAction(null);
    if (poObj) {
      hydrateFromPo(poObj, targetShId || 'emb-1');
    }
  };

  const handleAddPartialShipmentAdmin = async () => {
    if (!selectedPO) return;
    if (isDirtyRef.current) await handleSaveAmbiente(true);
    const curList = latestShipmentsRef.current || shipmentsList;
    const newSh = createNewPartialShipment({
      po: selectedPO,
      supplier: selectedSupplier,
      importerProfile: normalizedImporter,
      existingShipments: curList,
      poItems: ownPoItems,
      supplierSkuMappings,
      externalShippedByItemId: crossPoOutbound.externalShippedByItemId,
      getItemsForShipment: getConsolidatedItemsForShipment,
    });
    const nextList = [...curList, newSh];
    latestShipmentsRef.current = nextList;
    selectedShipmentIdRef.current = newSh.shipmentId;
    latestAmbienteRef.current = newSh;
    setShipmentsList(nextList);
    setSelectedShipmentId(newSh.shipmentId);
    setAmbiente(newSh);
    // Persist immediately so it appears right away in Control Tower
    const updatedNotes = embedShipmentsInNotes(selectedPO.notes || '', nextList);
    await handlePersistOrderAmbiente(selectedPO.id, updatedNotes, newSh, newSh.shipmentId);
    showToast(
      `Embarque Parcial #${newSh.shipmentIndex} creado con el saldo pendiente de ${selectedPO.po_number}`
    );
  };

  const handleRemovePartialShipmentAdmin = async (shId) => {
    const curList = latestShipmentsRef.current || shipmentsList;
    if (!selectedPO || curList.length <= 1) return;
    const nextList = curList
      .filter((s) => s.shipmentId !== shId)
      .map((s, idx) => ({ ...s, shipmentIndex: idx + 1, shipmentLabel: `Emb. ${idx + 1}` }));
    latestShipmentsRef.current = nextList;
    selectedShipmentIdRef.current = nextList[0].shipmentId;
    latestAmbienteRef.current = nextList[0];
    setShipmentsList(nextList);
    setSelectedShipmentId(nextList[0].shipmentId);
    setAmbiente(nextList[0]);
    const updatedNotes = embedShipmentsInNotes(selectedPO.notes || '', nextList);
    await handlePersistOrderAmbiente(
      selectedPO.id,
      updatedNotes,
      nextList[0],
      nextList[0].shipmentId,
      {
        mergeList: (liveList) => {
          const filtered = liveList.filter((s) => s.shipmentId !== shId);
          return (filtered.length > 0 ? filtered : nextList).map((s, idx) => ({
            ...s,
            shipmentIndex: idx + 1,
            shipmentLabel: `Emb. ${idx + 1}`,
          }));
        },
      }
    );
    showToast('Embarque parcial eliminado');
  };

  const handleSplitDispatchesIntoTabs = async () => {
    const po = selectedPoRef.current || selectedPO;
    const currentAmb = latestAmbienteRef.current || ambiente;
    const curList = latestShipmentsRef.current || shipmentsList;
    if (!po || !currentAmb) return;

    const splitRes = splitShipmentByDispatches({
      shipment: currentAmb,
      existingShipments: curList,
      poItems,
      supplierSkuMappings,
    });
    if (!splitRes) {
      showToast('Asigna al menos 2 despachos distintos (-00, -01, -02) en la columna de contenedores para separar en pestañas.');
      return;
    }

    const codesLabel = splitRes.dispatchCodes.join(' / ');
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `¿Separar este embarque en ${splitRes.dispatchCodes.length} pestañas independientes (${codesLabel})?\n\nSe copiarán automáticamente Factura, BL, Naviera, Buque, documentos compartidos y se prorratearán Flete y Seguro por contenedor.`
      )
    ) {
      return;
    }

    setSplittingDispatches(true);
    try {
      // Tag newly split child tabs with sharedDocsFromShipmentId so they inherit shared general docs
      // (PO, PI, Invoice, Packing List, BL, Debit Note, SWIFT, Cartas, Certs) WITHOUT duplicating files
      // in Supabase Storage or creating duplicate rows inside reception_documents!
      const createdIdsSet = new Set((splitRes.createdShipments || []).map((s) => s.shipmentId));
      const enrichedShipments = (splitRes.shipments || []).map((sh) =>
        createdIdsSet.has(sh.shipmentId)
          ? { ...sh, sharedDocsFromShipmentId: splitRes.primaryShipment.shipmentId }
          : sh
      );
      const createdChildren = enrichedShipments.filter((sh) => createdIdsSet.has(sh.shipmentId));
      const updatedNotes = embedShipmentsInNotes(po.notes || '', enrichedShipments);
      latestShipmentsRef.current = enrichedShipments;
      latestAmbienteRef.current = splitRes.primaryShipment;
      selectedShipmentIdRef.current = splitRes.primaryShipment.shipmentId;
      setShipmentsList(enrichedShipments);
      setSelectedShipmentId(splitRes.primaryShipment.shipmentId);
      setAmbiente(splitRes.primaryShipment);
      await handlePersistOrderAmbiente(
        po.id,
        updatedNotes,
        splitRes.primaryShipment,
        splitRes.primaryShipment.shipmentId,
        {
          mergeList: (liveList) => {
            const primaryId = splitRes.primaryShipment.shipmentId;
            const merged = liveList.some((s) => s.shipmentId === primaryId)
              ? liveList.map((s) => (s.shipmentId === primaryId ? splitRes.primaryShipment : s))
              : [...liveList, splitRes.primaryShipment];
            for (const childSh of createdChildren) {
              const idx = merged.findIndex((s) => s.shipmentId === childSh.shipmentId);
              if (idx >= 0) merged[idx] = childSh;
              else merged.push(childSh);
            }
            return merged.map((s, idx) => ({
              ...s,
              shipmentIndex: idx + 1,
              shipmentLabel: `Emb. ${idx + 1}`,
            }));
          },
        }
      );

      showToast(
        `¡Listo! Separado en ${splitRes.dispatchCodes.length} pestañas independientes (${codesLabel}) con BL, Flete, Seguro y documentos compartidos sin duplicar archivos.`
      );
    } finally {
      setSplittingDispatches(false);
    }
  };

  useEffect(() => {
    let active = true;
    async function loadSupplierSkus() {
      if (!selectedSupplier?.id) {
        setSupplierSkuMappings([]);
        return;
      }
      const { data } = await supabase
        .from('supplier_sku_mapping')
        .select('product_id, supplier_sku, unit_price_usd, products(sku, name)')
        .eq('supplier_id', selectedSupplier.id);
      if (active) {
        setSupplierSkuMappings(
          (data || []).map((row) => ({
            product_id: row.product_id,
            supplier_sku: row.supplier_sku,
            unit_price_usd: row.unit_price_usd != null ? Number(row.unit_price_usd) : 0,
            internal_sku: row.products?.sku || '',
            product_name: row.products?.name || '',
          }))
        );
      }
    }
    loadSupplierSkus();
    return () => {
      active = false;
    };
  }, [selectedSupplier?.id]);

  const setAmbField = (field, val) => {
    updateAmbienteDirty((prev) => ({ ...prev, [field]: val }));
  };

  const ownPoItems = useMemo(() => {
    if (!selectedPO || !Array.isArray(selectedPO.items)) return [];
    return selectedPO.items.map((it) => {
      const catProd = products.find((p) => p.id === it.product_id);
      return {
        ...it,
        sku: it.products?.sku || catProd?.sku || '',
        name: it.products?.name || catProd?.name || '',
        tariff_fraction: catProd?.tariff_fraction || '',
        igi_rate: catProd?.igi_rate || '',
        unit_cbm: catProd?.unit_cbm || '',
        sourcePoId: selectedPO.id,
        sourcePoNumber: selectedPO.po_number || '',
        isLinkedPoItem: false,
      };
    });
  }, [selectedPO, products]);

  const getConsolidatedItemsForShipment = useMemo(() => {
    return (sh) =>
      buildConsolidatedPoItems({
        primaryPo: selectedPO,
        primaryItems: ownPoItems,
        linkedPoIds: sh?.linkedPoIds || [],
        allOrders: orders,
        products,
      });
  }, [selectedPO, ownPoItems, orders, products]);

  const poItems = useMemo(() => {
    if (!selectedPO) return [];
    const consolidated = buildConsolidatedPoItems({
      primaryPo: selectedPO,
      primaryItems: ownPoItems,
      linkedPoIds: ambiente?.linkedPoIds || [],
      allOrders: orders,
      products,
    });
    return augmentPoItemsWithContainerExtras({
      poItems: consolidated,
      shipments: ambiente ? [ambiente] : shipmentsList,
      supplierSkuMappings,
      products,
    });
  }, [selectedPO, ownPoItems, ambiente, orders, products, shipmentsList, supplierSkuMappings]);

  const crossPoOutbound = useMemo(
    () =>
      computeCrossPoOutboundShipments({
        targetPo: selectedPO,
        allOrders: orders,
        manufacturers,
        importerProfile: normalizedImporter,
        products,
        supplierSkuMappings,
      }),
    [selectedPO, orders, manufacturers, normalizedImporter, products, supplierSkuMappings]
  );

  const effectiveShipmentItems = useMemo(
    () => getEffectiveItemsForShipment(poItems, ambiente, supplierSkuMappings),
    [poItems, ambiente, supplierSkuMappings]
  );

  const poFulfillment = useMemo(
    () =>
      computePoFulfillmentSummary(
        ownPoItems,
        shipmentsList,
        supplierSkuMappings,
        crossPoOutbound.externalShippedByItemId,
        getConsolidatedItemsForShipment
      ),
    [
      ownPoItems,
      shipmentsList,
      supplierSkuMappings,
      crossPoOutbound.externalShippedByItemId,
      getConsolidatedItemsForShipment,
    ]
  );

  const linkedPoOrders = useMemo(() => {
    const ids = new Set((ambiente?.linkedPoIds || []).map(String));
    return orders.filter((o) => ids.has(String(o.id)));
  }, [orders, ambiente?.linkedPoIds]);

  const candidateLinkableOrders = useMemo(() => {
    if (!selectedPO) return { sameSupplier: [], otherSuppliers: [] };
    const excluded = new Set([
      String(selectedPO.id),
      ...(ambiente?.linkedPoIds || []).map(String),
    ]);
    const sameSupplier = [];
    const otherSuppliers = [];
    for (const o of orders) {
      if (excluded.has(String(o.id))) continue;
      if (selectedPO.supplier_id && String(o.supplier_id) === String(selectedPO.supplier_id)) {
        sameSupplier.push(o);
      } else {
        otherSuppliers.push(o);
      }
    }
    return { sameSupplier, otherSuppliers };
  }, [orders, selectedPO, ambiente?.linkedPoIds]);

  const handleLinkSecondaryPo = (secondaryPoId) => {
    if (!secondaryPoId || !selectedPO) return;
    const target = orders.find((o) => String(o.id) === String(secondaryPoId));
    if (!target) return;
    updateAmbienteDirty((prev) => {
      const curr = Array.isArray(prev.linkedPoIds) ? prev.linkedPoIds.map(String) : [];
      if (curr.includes(String(secondaryPoId))) return prev;
      return {
        ...prev,
        linkedPoIds: [...curr, String(secondaryPoId)],
      };
    });
    showToast(
      `OC ${target.po_number} consolidada en ${ambiente.shipmentLabel || 'Emb. 1'} — sus SKUs ya están listos para surtir y glosar.`
    );
  };

  const handleUnlinkSecondaryPo = (secondaryPoId) => {
    const target = orders.find((o) => String(o.id) === String(secondaryPoId));
    const targetItemIds = new Set((target?.items || []).map((it) => String(it.id)));
    updateAmbienteDirty((prev) => {
      const nextLinked = (prev.linkedPoIds || []).filter(
        (id) => String(id) !== String(secondaryPoId)
      );
      const nextQtyMap = { ...(prev.shippedQtyByItemId || {}) };
      for (const k of Object.keys(nextQtyMap)) {
        if (targetItemIds.has(String(k))) delete nextQtyMap[k];
      }
      return {
        ...prev,
        linkedPoIds: nextLinked,
        shippedQtyByItemId: nextQtyMap,
      };
    });
    if (target) {
      showToast(`OC ${target.po_number} desvinculada de este embarque.`);
    }
  };

  const totalPoUsd = useMemo(
    () =>
      ownPoItems.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price_usd) || 0),
        0
      ),
    [ownPoItems]
  );

  const totalShipmentUsd = useMemo(() => {
    const liveItemsSum = effectiveShipmentItems.reduce(
      (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price_usd) || 0),
      0
    );
    return liveItemsSum > 0 ? liveItemsSum : Number(ambiente.finalInvoiceTotalUsd) || 0;
  }, [ambiente.finalInvoiceTotalUsd, effectiveShipmentItems]);

  const compliance = useMemo(
    () =>
      evaluateComplianceRegla318AndArt81({
        ambiente,
        po: selectedPO,
        supplier: {
          company_name: selectedSupplier?.name,
          tax_id: selectedSupplier?.taxId,
          address: selectedSupplier?.address,
          postal_code: selectedSupplier?.zipCode,
        },
        importerProfile: importerFiscalProfile,
        poItems: effectiveShipmentItems,
      }),
    [ambiente, selectedPO, selectedSupplier, importerFiscalProfile, effectiveShipmentItems]
  );

  const dispatches = useMemo(
    () =>
      aggregateDispatchesFromContainers(
        ambiente.containers,
        ambiente.oceanFreightPureUsd,
        ambiente.oceanCarrierChargesUsd,
        ambiente.insuranceUsd
      ),
    [
      ambiente.containers,
      ambiente.oceanFreightPureUsd,
      ambiente.oceanCarrierChargesUsd,
      ambiente.insuranceUsd,
    ]
  );

  const letterParams = useMemo(
    () => ({
      letterType: activeLetterType,
      ambiente,
      po: selectedPO,
      supplier: {
        company_name: selectedSupplier?.name,
        tax_id: selectedSupplier?.taxId,
        address: selectedSupplier?.address,
      },
      importerProfile: normalizedImporter,
      poItems: effectiveShipmentItems,
      dispatchCode: letterDispatchScope,
    }),
    [
      activeLetterType,
      ambiente,
      selectedPO,
      selectedSupplier,
      normalizedImporter,
      effectiveShipmentItems,
      letterDispatchScope,
    ]
  );

  const generatedLetter = useMemo(
    () => generateCustomsLetterText(letterParams),
    [letterParams]
  );

  const letterModel = useMemo(
    () => buildCustomsLetterModel(letterParams),
    [letterParams]
  );

  const needsClarificationLetter = useMemo(
    () => detectNeedsClarificationLetter(effectiveShipmentItems, products),
    [effectiveShipmentItems, products]
  );

  const handleDownloadLetterPdf = async () => {
    setExportingLetterPdf(true);
    try {
      const fname = await downloadOfficialCustomsLetterPdf(letterParams);
      showToast(`PDF membretado generado: ${fname}`);
    } catch (err) {
      showToast('Error al generar PDF: ' + (err?.message || 'Error'));
    } finally {
      setExportingLetterPdf(false);
    }
  };

  const handleApplyExcelPasteAdmin = (rawText) => {
    const parsed = parseExcelPasteContainers(rawText || excelPasteText, {
      defaultDispatch: '-00',
      skuMappings: supplierSkuMappings,
      poItems,
    });
    if (parsed.length === 0) {
      showToast('No se detectaron contenedores válidos (4 letras + 7 dígitos). Copia desde Excel y pega aquí.');
      return;
    }
    updateAmbienteDirty((prev) => ({ ...prev, containers: parsed }));
    setExcelPasteText('');
    setExcelPasteOpen(false);
    showToast(`Importados ${parsed.length} contenedor(es) desde Excel`);
  };

  // Per-Operation Pre-Reception Sync (1 Op# = 1 Independent Draft Reception)
  // NEVER touches completed receptions and NEVER overwrites a draft where items are already captured.
  const syncDraftReceptionHeader = async (poId, shipmentsArr = []) => {
    if (!poId || !Array.isArray(shipmentsArr) || shipmentsArr.length === 0) return;
    try {
      const opGroups = groupShipmentsByOperation(shipmentsArr);
      if (opGroups.length === 0) return;

      const { data: existingRecs } = await supabase
        .from('container_receptions')
        .select('id, status, supplier_id, warehouse_id, distributor_id, operation_number, container_label, bl_number, notes, items:container_reception_items(id), docs:reception_documents(id, storage_path)')
        .eq('purchase_order_id', poId)
        .order('created_at', { ascending: true });

      const recs = existingRecs || [];
      if (recs.length === 0) return; // Only sync/split once a PO vault/draft exists

      const [{ data: { user } }, { data: whsData }, { data: distData }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('warehouses').select('id, name').eq('is_active', true),
        supabase
          .from('profiles')
          .select('id, assigned_warehouse_id')
          .eq('role', 'distributor')
          .eq('sub_role', 'distributor_pro')
          .eq('is_active', true),
      ]);
      const matchedRecIds = new Set();

      // Pass 1: Match groups to already-tagged / already-matched receptions
      const groupRecMap = new Map();
      for (const rec of recs) {
        const grp = matchReceptionToOperationGroup(rec, opGroups);
        if (grp && !groupRecMap.has(grp.groupKey)) {
          groupRecMap.set(grp.groupKey, rec);
          matchedRecIds.add(rec.id);
        }
      }

      // Pass 2: Claim any untagged legacy draft (0 saved items) for the first unmatched group (e.g. Op49)
      const untaggedLegacyDraft = recs.find(
        (r) => r.status === 'draft' && !matchedRecIds.has(r.id) && (r.items || []).length === 0
      );
      if (untaggedLegacyDraft) {
        const firstUnmatched = opGroups.find((g) => !groupRecMap.has(g.groupKey));
        if (firstUnmatched) {
          groupRecMap.set(firstUnmatched.groupKey, untaggedLegacyDraft);
          matchedRecIds.add(untaggedLegacyDraft.id);
        }
      }

      const templateRec = recs[0];
      for (const grp of opGroups) {
        const existingRec = groupRecMap.get(grp.groupKey);
        const dest = resolvePreReceptionDestination({
          po: selectedPO,
          shipments: grp.shipments,
          warehouses: whsData || [],
          distributors: distData || [],
        });
        const destPatch = dest.matched
          ? { warehouse_id: dest.warehouseId, distributor_id: dest.distributorId }
          : {};
        const patch = {
          ...buildDraftReceptionPatchForGroup(grp, existingRec?.notes || ''),
          ...destPatch,
        };

        if (existingRec) {
          // Only update blank pre-reception drafts (0 captured items) so user-captured drafts are never clobbered
          if (existingRec.status === 'draft' && (existingRec.items || []).length === 0) {
            await supabase
              .from('container_receptions')
              .update(patch)
              .eq('id', existingRec.id)
              .eq('status', 'draft');
          }
        } else if (grp.operationNumber || grp.containerLabel || grp.blNumber) {
          // Create an independent draft pre-reception for this operation (e.g. Op50)
          const { data: created } = await supabase
            .from('container_receptions')
            .insert({
              purchase_order_id: poId,
              supplier_id: templateRec?.supplier_id || selectedPO?.supplier_id || null,
              warehouse_id: dest.matched ? dest.warehouseId : templateRec?.warehouse_id,
              distributor_id: dest.matched ? dest.distributorId : (templateRec?.distributor_id || null),
              status: 'draft',
              created_by: user?.id || null,
              ...patch,
            })
            .select('id')
            .single();

          if (created?.id) {
            // Reassign any documents whose storage_path belongs to this group's shipmentId(s) (zero file copy!)
            const groupShSet = new Set(grp.shipmentIds);
            const docsToMove = recs
              .flatMap((r) => r.docs || [])
              .filter((d) => {
                const docSh = getDocShipmentId(d);
                return docSh && groupShSet.has(docSh);
              })
              .map((d) => d.id)
              .filter(Boolean);
            if (docsToMove.length > 0) {
              await supabase
                .from('reception_documents')
                .update({ reception_id: created.id })
                .in('id', docsToMove);
            }
          }
        }
      }
    } catch {
      // Non-blocking best-effort sync to per-operation draft pre-receptions
    }
  };

  const handleSaveAmbiente = async (silent = false) => {
    const po = selectedPoRef.current || selectedPO;
    const currentAmb = latestAmbienteRef.current || ambiente;
    if (!po || !currentAmb) return false;
    setSaving(true);
    setSaveError('');
    try {
      // Optimistic-concurrency (CAS + retry) save so two concurrent tabs editing different
      // shipments on the same PO can NEVER overwrite each other's changes.
      const casRes = await savePurchaseOrderShipmentsWithCas({
        supabase,
        poId: po.id,
        fallbackNotes: po.notes || '',
        mergeShipments: (liveNotes) => {
          const liveDbShipments = liveNotes
            ? extractShipmentsFromPO({ ...po, notes: liveNotes }, selectedSupplier, normalizedImporter)
            : latestShipmentsRef.current?.length > 0
            ? latestShipmentsRef.current
            : [currentAmb];
          const existsInList = liveDbShipments.some((s) => s.shipmentId === currentAmb.shipmentId);
          return existsInList
            ? liveDbShipments.map((s) => (s.shipmentId === currentAmb.shipmentId ? currentAmb : s))
            : [...liveDbShipments, currentAmb];
        },
      });

      const updatedShipments = casRes.shipments;
      const updatedNotes = casRes.updatedNotes;
      const persistedUpdatedAt = casRes.updatedAt;

      syncDraftReceptionHeader(po.id, updatedShipments);

      latestShipmentsRef.current = updatedShipments;
      setShipmentsList(updatedShipments);

      const nextOrders = (latestOrdersRef.current || orders).map((o) =>
        o.id === po.id ? { ...o, notes: updatedNotes, updated_at: persistedUpdatedAt } : o
      );
      latestOrdersRef.current = nextOrders;
      setOrders(nextOrders);
      onOrdersChange?.(nextOrders);

      clearLocalDraft(po.id, currentAmb.shipmentId);
      isDirtyRef.current = false;
      setIsDirty(false);
      setLastSavedAt(
        new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
      if (!silent) {
        showToast(
          `Ambiente de ${po.po_number} (${currentAmb.shipmentLabel || 'Emb. 1'}) guardado en base de datos`
        );
      }
      return true;
    } catch (err) {
      const msg = err?.message || 'Error al guardar en base de datos';
      setSaveError(msg);
      showToast('Error al guardar ambiente: ' + msg);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Auto-save silencioso (1.2s después del último cambio) para que nunca se pierdan datos
  useEffect(() => {
    if (!isDirty || !selectedPO || subView !== 'detail') return;
    const timer = setTimeout(() => {
      handleSaveAmbiente(true);
    }, 1200);
    return () => clearTimeout(timer);
  }, [isDirty, ambiente, selectedPO?.id, subView]);

  const handleAddContainer = () => {
    const idx = (ambiente.containers || []).length + 1;
    const newCnt = {
      id: `cnt-${Date.now()}-${idx}`,
      containerNumber: '',
      sealNumber: '',
      type: '40HQ',
      packages: '',
      grossWeightKg: '',
      netWeightKg: '',
      cbm: '68',
      dispatchCode: idx <= 2 ? '-00' : '-01',
    };
    updateAmbienteDirty((prev) => ({
      ...prev,
      containers: [...(prev.containers || []), newCnt],
    }));
  };

  const handleUpdateContainer = (cntId, field, value) => {
    updateAmbienteDirty((prev) => ({
      ...prev,
      containers: (prev.containers || []).map((c) =>
        c.id === cntId ? { ...c, [field]: value } : c
      ),
    }));
  };

  const handleRemoveContainer = (cntId) => {
    updateAmbienteDirty((prev) => ({
      ...prev,
      containers: (prev.containers || []).filter((c) => c.id !== cntId),
    }));
  };

  const handleUploadSlotDocument = async (file, slotType) => {
    if (!file || !selectedPO) return;
    setUploadingSlot(slotType);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      // Find or create a per-operation draft container_receptions row for THIS shipment's Op#
      const activeShId = ambiente?.shipmentId || selectedShipmentId || 'emb-1';
      const opGroups = groupShipmentsByOperation(
        shipmentsList.length > 0 ? shipmentsList : [ambiente]
      );
      const activeGroup =
        opGroups.find((g) => g.shipmentIds.includes(activeShId)) ||
        groupShipmentsByOperation([ambiente])[0];

      const { data: livePoRecs } = await supabase
        .from('container_receptions')
        .select('id, status, operation_number, bl_number, notes')
        .eq('purchase_order_id', selectedPO.id)
        .order('created_at', { ascending: true });

      const matchedRec = (livePoRecs || []).find(
        (r) => matchReceptionToOperationGroup(r, opGroups)?.groupKey === activeGroup?.groupKey
      );
      let receptionId = matchedRec?.id;

      if (!receptionId) {
        const [{ data: whs }, { data: dists }] = await Promise.all([
          supabase.from('warehouses').select('id, name').eq('is_active', true),
          supabase
            .from('profiles')
            .select('id, assigned_warehouse_id')
            .eq('role', 'distributor')
            .eq('sub_role', 'distributor_pro')
            .eq('is_active', true),
        ]);
        const dest = resolvePreReceptionDestination({
          po: selectedPO,
          shipments: activeGroup?.shipments || [ambiente],
          warehouses: whs || [],
          distributors: dists || [],
        });
        const defaultWhId = dest.warehouseId;
        if (!defaultWhId) throw new Error('No se encontró bodega activa para crear expediente');

        const headerPatch = activeGroup
          ? buildDraftReceptionPatchForGroup(activeGroup, '')
          : {
              operation_number: ambiente.operationNumber || null,
              container_label:
                (ambiente.containers || [])
                  .map((c) => String(c.containerNumber || '').trim())
                  .filter(Boolean)
                  .join(' / ') || null,
              customs_broker_ref: ambiente.customsBrokerRef || null,
              bl_number: ambiente.blNumber || null,
              notes: embedShipmentIdInReceptionNotes('', activeShId),
            };

        const { data: newRec, error: recErr } = await supabase
          .from('container_receptions')
          .insert({
            purchase_order_id: selectedPO.id,
            supplier_id: selectedPO.supplier_id || null,
            warehouse_id: defaultWhId,
            distributor_id: dest.distributorId,
            status: 'draft',
            created_by: user?.id || null,
            ...headerPatch,
          })
          .select('id')
          .single();
        if (recErr || !newRec) throw recErr || new Error('No se pudo crear expediente');
        receptionId = newRec.id;
      }

      // Replace any previous identical (file_type, file_name) in this same shipment so re-uploads never create duplicates
      const existingSameFile = (currentPoDocs || []).filter(
        (d) =>
          d.file_type === slotType &&
          String(d.file_name || '').trim().toLowerCase() === String(file.name || '').trim().toLowerCase()
      );
      if (existingSameFile.length > 0) {
        const oldPaths = existingSameFile.map((d) => d.storage_path).filter(Boolean);
        const oldIds = existingSameFile.map((d) => d.id).filter(Boolean);
        if (oldPaths.length > 0) {
          await supabase.storage.from('reception-docs').remove(oldPaths);
        }
        if (oldIds.length > 0) {
          await supabase.from('reception_documents').delete().in('id', oldIds);
        }
      }

      const ext = file.name.split('.').pop();
      const path = buildShipmentDocStoragePath(receptionId, activeShId, slotType, ext);
      const { error: upErr } = await supabase.storage
        .from('reception-docs')
        .upload(path, file, { contentType: file.type });
      if (upErr) throw upErr;

      const { data: docRow, error: dbErr } = await supabase
        .from('reception_documents')
        .insert({
          reception_id: receptionId,
          file_name: file.name,
          file_type: slotType,
          storage_path: path,
          uploaded_by: user?.id || null,
        })
        .select('*')
        .single();
      if (dbErr) throw dbErr;

      const replacedIdSet = new Set(existingSameFile.map((d) => d.id));
      setPoDocsMap((prev) => ({
        ...prev,
        [selectedPO.id]: [...(prev[selectedPO.id] || []).filter((d) => !replacedIdSet.has(d.id)), docRow],
      }));

      // Auto-llenar campos del Ambiente si es BL, Debit Note, Factura Comercial o Packing List
      if (['bl', 'debit_note', 'invoice', 'packing_list'].includes(slotType)) {
        await runVaultDocAutoFill(file, slotType);
      } else {
        showToast(`Documento cargado al expediente: ${file.name}`);
      }
    } catch (err) {
      showToast('Error al subir documento: ' + (err?.message || 'Error'));
    } finally {
      setUploadingSlot(null);
    }
  };

  const runVaultDocAutoFill = async (fileObj, slotType) => {
    if (!fileObj || !selectedPO) return;
    try {
      const fd = new FormData();
      fd.append('file', fileObj);
      fd.append('docType', slotType);
      fd.append(
        'poSkus',
        JSON.stringify(
          Array.from(
            new Set([
              ...poItems.map((it) => it.sku).filter(Boolean),
              ...supplierSkuMappings.map((m) => m.supplier_sku).filter(Boolean),
            ])
          )
        )
      );
      const res = await fetch('/api/comercio-exterior/parse-supplier-doc', {
        method: 'POST',
        body: fd,
      });
      const parsed = await res.json();
      const f = parsed?.fields;
      if (!f || typeof f !== 'object') {
        showToast(`Documento cargado al expediente: ${fileObj.name}`);
        return;
      }

      const filled = [];
      updateAmbienteDirty((prev) => {
        const next = { ...prev };
        const prevCl = next.clearanceByScope?.ALL || {};
        const nextCl = { ...prevCl };
        let clChanged = false;

        // Only the Bill of Lading ('bl') slot is authoritative for blNumber; Debit Note / Invoice / Packing List
        // NEVER overwrite an existing BL and NEVER copy a forwarderRef into blNumber!
        const blIsForwarderRef =
          f.blNumber &&
          ((f.forwarderRef && f.blNumber === f.forwarderRef) ||
            /^\d{3}[A-Z]{3}\d{7}$/.test(String(f.blNumber).trim().toUpperCase()));
        if (
          f.blNumber &&
          !blIsForwarderRef &&
          (slotType === 'bl' || (!next.blNumber && slotType !== 'debit_note'))
        ) {
          next.blNumber = f.blNumber;
          filled.push(`BL ${f.blNumber}`);
        }
        if (f.shippingLineCode) {
          nextCl.shippingLineCode = f.shippingLineCode;
          clChanged = true;
          filled.push(`Naviera ${f.shippingLineCode}`);
        }
        if (f.vesselVoyage) {
          next.vesselVoyage = f.vesselVoyage;
          nextCl.vesselVoyage = f.vesselVoyage;
          clChanged = true;
          filled.push(`Buque ${f.vesselVoyage}`);
        }
        if (f.etdDate) {
          next.etdDate = f.etdDate;
          filled.push(`ETD ${f.etdDate}`);
        }
        if (f.portOfLoading && !next.incotermPort) {
          next.incotermPort = f.portOfLoading;
        }
        if (f.customsOfficeCode) {
          const foundOff = (normalizedImporter.customsOffices || []).find(
            (o) => o.code === f.customsOfficeCode
          );
          if (foundOff) {
            next.customsOfficeCode = foundOff.code;
            next.customsOffice = foundOff.label;
            filled.push(`Aduana ${foundOff.code}`);
          }
        }
        if (f.forwarderRef) {
          nextCl.forwarderRef = f.forwarderRef;
          clChanged = true;
          filled.push(`Ref. Fwd ${f.forwarderRef}`);
        }
        // Check if this shipment is part of an already-split multi-dispatch group (same BL / Invoice across sibling tabs)
        const allSiblings = (latestShipmentsRef.current || shipmentsList || []).filter(
          (s) => s.shipmentId !== prev.shipmentId
        );
        const siblingContainerNums = new Set(
          allSiblings.flatMap((s) =>
            (s.containers || [])
              .map((c) => String(c.containerNumber || '').trim().toUpperCase())
              .filter(Boolean)
          )
        );
        const sharedGroupSiblings = allSiblings.filter(
          (s) =>
            (prev.blNumber && s.blNumber && s.blNumber === prev.blNumber) ||
            (prev.invoiceNumber && s.invoiceNumber && s.invoiceNumber === prev.invoiceNumber)
        );
        const curCntCount = (prev.containers || []).length;
        const groupTotalCntCount =
          curCntCount +
          sharedGroupSiblings.reduce((sum, s) => sum + (s.containers || []).length, 0);
        const freightRatio =
          sharedGroupSiblings.length > 0 && curCntCount > 0 && groupTotalCntCount > curCntCount
            ? curCntCount / groupTotalCntCount
            : 1;

        if (f.oceanFreightPureUsd) {
          const val = Number(f.oceanFreightPureUsd) * freightRatio;
          next.oceanFreightPureUsd = val.toFixed(2);
          filled.push(
            freightRatio < 1
              ? `Flete prorrateado (${curCntCount}/${groupTotalCntCount} cnt) USD $${val.toFixed(2)}`
              : `Flete USD $${val.toFixed(2)}`
          );
        }
        if (f.oceanCarrierChargesUsd) {
          next.oceanCarrierChargesUsd = (Number(f.oceanCarrierChargesUsd) * freightRatio).toFixed(2);
        }
        if (f.insuranceUsd) {
          const val = Number(f.insuranceUsd) * freightRatio;
          next.insuranceUsd = val.toFixed(2);
          filled.push(`Seguro USD $${val.toFixed(2)}`);
        }
        if (f.invoiceNumber && slotType !== 'pi_confirmation' && (slotType === 'invoice' || !next.invoiceNumber)) {
          next.invoiceNumber = f.invoiceNumber;
          filled.push(`Fact ${f.invoiceNumber}`);
        }
        if (f.invoiceDateIso && slotType !== 'pi_confirmation' && (slotType === 'invoice' || !next.invoiceDate)) {
          next.invoiceDate = f.invoiceDateIso;
          filled.push(`Fecha ${f.invoiceDateIso}`);
        }
        if (
          f.finalInvoiceTotalUsd &&
          Number(f.finalInvoiceTotalUsd) > 0 &&
          slotType !== 'pi_confirmation' &&
          (slotType === 'invoice' || !Number(next.finalInvoiceTotalUsd))
        ) {
          next.finalInvoiceTotalUsd = String(f.finalInvoiceTotalUsd);
        }

        // Smart container merge: preserve existing SKU breakdown & dispatch assignments while filling missing seals/weights,
        // and NEVER re-import containers that already live inside another split shipment tab!
        if (Array.isArray(f.containers) && f.containers.length > 0) {
          const allowedIncoming = f.containers.filter((fc) => {
            const key = String(fc.containerNumber || '').trim().toUpperCase();
            return !key || !siblingContainerNums.has(key);
          });
          const existing = Array.isArray(next.containers) ? next.containers : [];
          if (existing.length === 0) {
            if (allowedIncoming.length > 0) {
              next.containers = allowedIncoming;
              filled.push(`${allowedIncoming.length} contenedor(es)`);
            }
          } else {
            const byNum = new Map(
              existing.map((c) => [String(c.containerNumber || '').toUpperCase(), c])
            );
            const merged = existing.map((c) => {
              const hit = allowedIncoming.find(
                (fc) =>
                  String(fc.containerNumber || '').toUpperCase() ===
                  String(c.containerNumber || '').toUpperCase()
              );
              if (!hit) return c;
              return {
                ...c,
                sealNumber: c.sealNumber || hit.sealNumber || '',
                packages: c.packages || hit.packages || '',
                grossWeightKg: c.grossWeightKg || hit.grossWeightKg || '',
                type: c.type || hit.type || '40HQ',
              };
            });
            for (const fc of allowedIncoming) {
              const key = String(fc.containerNumber || '').toUpperCase();
              if (key && !byNum.has(key)) merged.push(fc);
            }
            next.containers = merged;
            filled.push(`Contenedores sincronizados (${merged.length})`);
          }
        }

        if (clChanged) {
          next.clearanceByScope = {
            ...(next.clearanceByScope || {}),
            ALL: nextCl,
          };
        }
        return next;
      });

      if (filled.length > 0) {
        showToast(`Auto-llenado desde ${fileObj.name}: ${filled.join(' · ')}`);
      } else {
        showToast(`Documento cargado: ${fileObj.name}`);
      }
    } catch {
      showToast(`Documento cargado: ${fileObj.name}`);
    }
  };

  const handleReparseVaultDoc = async (docRow) => {
    if (!docRow?.storage_path) return;
    setUploadingSlot(docRow.file_type);
    try {
      const { data: blob, error } = await supabase.storage
        .from('reception-docs')
        .download(docRow.storage_path);
      if (error || !blob) throw error || new Error('No se pudo leer el archivo guardado');
      const fileObj = new File([blob], docRow.file_name, {
        type: blob.type || 'application/pdf',
      });
      await runVaultDocAutoFill(fileObj, docRow.file_type);
    } catch (err) {
      showToast('Error al auto-llenar: ' + (err?.message || 'Error'));
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleViewDocument = async (storagePath) => {
    const { data } = await supabase.storage
      .from('reception-docs')
      .createSignedUrl(storagePath, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  };

  const handleBulkUploadVaultDocs = async (files) => {
    const list = Array.from(files || []).filter(Boolean);
    if (list.length === 0 || !selectedPO) return;
    const slotPriority = {
      invoice: 1,
      packing_list: 2,
      bl: 3,
      debit_note: 4,
      pi_confirmation: 5,
    };
    const sorted = list
      .map((file) => ({
        file,
        slot: classifyShippingDocumentSlot(file.name, 'admin'),
      }))
      .sort((a, b) => (slotPriority[a.slot] || 9) - (slotPriority[b.slot] || 9));

    for (const { file, slot } of sorted) {
      await handleUploadSlotDocument(file, slot);
    }
    if (sorted.length > 1) {
      showToast(`${sorted.length} archivos cargados y clasificados automáticamente`);
    }
  };

  const handleDeleteVaultDoc = async (docRow) => {
    if (!docRow?.id || !selectedPO) return;
    try {
      if (docRow.storage_path) {
        await supabase.storage.from('reception-docs').remove([docRow.storage_path]);
      }
      await supabase.from('reception_documents').delete().eq('id', docRow.id);
      setPoDocsMap((prev) => ({
        ...prev,
        [selectedPO.id]: (prev[selectedPO.id] || []).filter((d) => d.id !== docRow.id),
      }));
      showToast(`Archivo eliminado: ${docRow.file_name}`);
    } catch (err) {
      showToast('Error al eliminar archivo: ' + (err?.message || 'Error'));
    }
  };

  // Map secondary PO IDs -> host shipment info so consolidated PO cards never appear "Pendiente"
  const consolidatedHostByPoId = useMemo(() => {
    const map = new Map();
    for (const o of orders) {
      const sup = manufacturers.find((m) => String(m.id) === String(o.supplier_id)) || null;
      const shList =
        o.id === selectedPO?.id && shipmentsList.length > 0
          ? shipmentsList
          : extractShipmentsFromPO(o, sup, normalizedImporter);
      for (const sh of shList) {
        for (const lid of sh.linkedPoIds || []) {
          const key = String(lid);
          if (!key || key === String(o.id)) continue;
          if (!map.has(key)) {
            map.set(key, {
              hostPoId: o.id,
              hostPoNumber: o.po_number || '',
              shipmentId: sh.shipmentId || 'emb-1',
              operationNumber: sh.operationNumber || '',
              invoiceNumber: sh.invoiceNumber || '',
              blNumber: sh.blNumber || '',
              stage: sh.stage || 'po_issued',
            });
          }
        }
      }
    }
    return map;
  }, [orders, manufacturers, selectedPO?.id, shipmentsList, normalizedImporter]);

  const poDocStatusById = useMemo(() => {
    const map = new Map();
    for (const o of orders) {
      const sup = manufacturers.find((m) => String(m.id) === String(o.supplier_id)) || null;
      const shList =
        o.id === selectedPO?.id && shipmentsList.length > 0
          ? shipmentsList
          : extractShipmentsFromPO(o, sup, normalizedImporter);
      const hostedIn = consolidatedHostByPoId.get(String(o.id)) || null;
      map.set(
        o.id,
        classifyPoDocumentationStatus({
          shipments: shList,
          consolidatedHost: hostedIn,
          poItems: o.items || [],
        })
      );
    }
    return map;
  }, [orders, manufacturers, selectedPO?.id, shipmentsList, normalizedImporter, consolidatedHostByPoId]);

  const docStatusCounts = useMemo(() => {
    let pending = 0;
    let completed = 0;
    for (const info of poDocStatusById.values()) {
      if (info.bucket === 'completed') completed++;
      else pending++;
    }
    return { pending, completed };
  }, [poDocStatusById]);

  const filteredOrders = useMemo(() => {
    const q = traySearch.trim().toLowerCase();
    return orders.filter((o) => {
      const sup = manufacturers.find((m) => String(m.id) === String(o.supplier_id)) || null;
      const shList =
        o.id === selectedPO?.id && shipmentsList.length > 0
          ? shipmentsList
          : extractShipmentsFromPO(o, sup, normalizedImporter);

      if (stageFilter !== 'all' && !shList.some((sh) => sh.stage === stageFilter)) {
        return false;
      }
      if (docStatusFilter !== 'all') {
        const docInfo = poDocStatusById.get(o.id);
        if (docStatusFilter === 'pending' && docInfo?.bucket !== 'pending') return false;
        if (docStatusFilter === 'completed' && docInfo?.bucket !== 'completed') return false;
      }
      if (!q) return true;

      const haystack = [
        o.po_number,
        sup?.shortName,
        sup?.name,
        ...shList.flatMap((sh) => [
          sh.operationNumber,
          sh.customsBrokerRef,
          sh.invoiceNumber,
          sh.blNumber,
          ...(sh.containers || []).map((c) => c.containerNumber),
        ]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [
    orders,
    stageFilter,
    docStatusFilter,
    poDocStatusById,
    traySearch,
    manufacturers,
    selectedPO?.id,
    shipmentsList,
    normalizedImporter,
  ]);

  const handlePersistOrderAmbiente = async (
    poId,
    updatedNotes,
    nextAmb,
    targetShipmentId,
    options = {}
  ) => {
    try {
      const targetOrder = (latestOrdersRef.current || orders).find((o) => o.id === poId) || { id: poId };
      const targetSupplier =
        (manufacturers || []).find((m) => String(m.id) === String(targetOrder.supplier_id)) || null;
      const shIdToReplace = targetShipmentId || nextAmb?.shipmentId;
      const customMergeList = typeof options?.mergeList === 'function' ? options.mergeList : null;

      const casRes = await savePurchaseOrderShipmentsWithCas({
        supabase,
        poId,
        fallbackNotes: targetOrder.notes || updatedNotes || '',
        mergeShipments: (liveNotes) => {
          const liveList = extractShipmentsFromPO(
            { ...targetOrder, notes: liveNotes },
            targetSupplier,
            normalizedImporter
          );
          if (customMergeList) {
            return customMergeList(liveList);
          }
          if (nextAmb && shIdToReplace) {
            const exists = liveList.some((s) => s.shipmentId === shIdToReplace);
            return exists
              ? liveList.map((s) => (s.shipmentId === shIdToReplace ? nextAmb : s))
              : [...liveList, nextAmb];
          }
          return extractShipmentsFromPO(
            { ...targetOrder, notes: updatedNotes },
            targetSupplier,
            normalizedImporter
          );
        },
      });

      const persistedNotes = casRes.updatedNotes;
      const persistedUpdatedAt = casRes.updatedAt;
      const nextOrders = (latestOrdersRef.current || orders).map((o) =>
        o.id === poId ? { ...o, notes: persistedNotes, updated_at: persistedUpdatedAt } : o
      );
      latestOrdersRef.current = nextOrders;
      setOrders(nextOrders);
      onOrdersChange?.(nextOrders);

      const curPo = selectedPoRef.current || selectedPO;
      if (curPo && poId === curPo.id && nextAmb) {
        const nextList = casRes.shipments;
        syncDraftReceptionHeader(poId, nextList);
        latestShipmentsRef.current = nextList;
        setShipmentsList(nextList);
        if (!targetShipmentId || targetShipmentId === selectedShipmentIdRef.current) {
          latestAmbienteRef.current = nextAmb;
          setAmbiente(nextAmb);
        }
        clearLocalDraft(poId, targetShipmentId || nextAmb.shipmentId);
      }
      showToast('Cambio guardado en Torre de Control');
    } catch (err) {
      const msg = err?.message || 'Error';
      setSaveError(msg);
      showToast('Error al guardar cambio: ' + msg);
    }
  };

  const currentPoDocs = (() => {
    if (!selectedPO) return [];
    const allPoDocs = poDocsMap[selectedPO.id] || [];
    const ownDocs = filterDocsForShipment(
      allPoDocs,
      ambiente?.shipmentId || selectedShipmentId || 'emb-1',
      (ambiente?.shipmentIndex || 1) === 1
    );
    const sharedSourceId = ambiente?.sharedDocsFromShipmentId;
    if (!sharedSourceId || sharedSourceId === (ambiente?.shipmentId || selectedShipmentId)) {
      return ownDocs;
    }
    const SHARED_DOC_TYPES = new Set([
      'po',
      'pi_confirmation',
      'invoice',
      'packing_list',
      'bl',
      'debit_note',
      'swift_payment',
      'carta_318',
      'certificate',
    ]);
    const inheritedDocs = filterDocsForShipment(allPoDocs, sharedSourceId, true).filter((d) =>
      SHARED_DOC_TYPES.has(d.file_type)
    );
    const seen = new Set(
      ownDocs.map((d) => `${String(d.file_type || '').toLowerCase()}::${String(d.file_name || '').trim().toLowerCase()}`)
    );
    const merged = [...ownDocs];
    for (const doc of inheritedDocs) {
      const k = `${String(doc.file_type || '').toLowerCase()}::${String(doc.file_name || '').trim().toLowerCase()}`;
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(doc);
      }
    }
    return merged;
  })();

  const effectiveDispatches = useMemo(
    () =>
      dispatches.length > 0
        ? dispatches
        : [
            {
              dispatchCode: '-00',
              containerListStr: '',
              totalGrossWeightKg: 0,
              totalPackages: 0,
              allocatedOceanPureUsd: Number(ambiente.oceanFreightPureUsd || 0),
              allocatedOceanCarrierUsd: Number(ambiente.oceanCarrierChargesUsd || 0),
              allocatedInsuranceUsd: Number(ambiente.insuranceUsd || 0),
            },
          ],
    [
      dispatches,
      ambiente.oceanFreightPureUsd,
      ambiente.oceanCarrierChargesUsd,
      ambiente.insuranceUsd,
    ]
  );

  const regla318OkCount = useMemo(
    () => (compliance.regla318Checks || []).filter((c) => c.status === 'ok').length,
    [compliance.regla318Checks]
  );

  const regla318State = compliance.needsRefacturacion
    ? 'red'
    : compliance.needsCarta318 || regla318OkCount < 8
    ? 'amber'
    : 'green';

  const isVerifierOpen =
    verifierExpanded !== null ? verifierExpanded : regla318State !== 'green';

  const activePortClock = useMemo(() => {
    const clAll = ambiente?.clearanceByScope?.ALL;
    if (!clAll?.groundDate) return null;
    const term =
      (normalizedImporter.terminalTariffs || []).find((t) => t.id === clAll.terminalId) ||
      (normalizedImporter.terminalTariffs || [])[0];
    return calculateTerminalStorageStatus({
      groundDate: clAll.groundDate,
      dispatchDate: clAll.portExitDate || clAll.dispatchAppointmentDate,
      terminal: term,
      containerCount: Math.max(1, (ambiente.containers || []).length),
    });
  }, [ambiente?.clearanceByScope?.ALL, ambiente?.containers, normalizedImporter.terminalTariffs]);

  const vaultSlotStats = useMemo(() => {
    const total = REQUIRED_DOCUMENT_SLOTS.length;
    const filled = REQUIRED_DOCUMENT_SLOTS.filter((slot) =>
      currentPoDocs.some((d) => d.file_type === slot.type)
    ).length;
    return { filled, total };
  }, [currentPoDocs]);

  const mveReadinessSummary = useMemo(() => {
    if (!selectedPO) return { mandatoryOkCount: 0, mandatoryTotal: 7, isReadyToTransmit: false, mnvaFolio: '' };
    const mveData = createDefaultMveData(ambiente, selectedPO, selectedSupplier);
    const readiness = evaluateMveArt81Readiness({
      mve: mveData,
      ambiente,
      shipmentDocs: currentPoDocs,
      supplierContract: supplierContract2027,
    });
    return {
      ...readiness,
      mnvaFolio: mveData.mnvaFolio || '',
    };
  }, [ambiente, selectedPO, selectedSupplier, currentPoDocs, supplierContract2027]);

  const quickOpOptions = useMemo(() => {
    const active = [];
    const pending = [];
    for (const po of orders) {
      const sup = manufacturers.find((m) => String(m.id) === String(po.supplier_id));
      const poShipments =
        po.id === selectedPO?.id && shipmentsList.length > 0
          ? shipmentsList
          : extractShipmentsFromPO(po, sup, normalizedImporter);
      const ops = Array.from(
        new Set(
          poShipments
            .map((sh) => String(sh.operationNumber || '').trim())
            .filter(Boolean)
        )
      );
      const docInfo = poDocStatusById.get(po.id) || { status: 'pending' };
      const prefix = ops.length > 0 ? `${ops.join(' / ')} · ` : '';
      const supShort = sup?.shortName || sup?.name || 'Fabricante';
      const label = `${prefix}${po.po_number} · ${supShort}`;
      const entry = { id: po.id, label, defaultShipmentId: poShipments[0]?.shipmentId || 'emb-1' };
      if (docInfo.status === 'complete' || docInfo.status === 'partial' || ops.length > 0) {
        active.push(entry);
      } else {
        pending.push(entry);
      }
    }
    return { active, pending };
  }, [orders, manufacturers, selectedPO?.id, shipmentsList, normalizedImporter, poDocStatusById]);

  const handleHeaderReportToBroker = () => {
    if (effectiveDispatches.length > 1) {
      setDispatchPickerAction('broker');
    } else {
      setBrokerModalDispatch(effectiveDispatches[0]);
    }
  };

  const handleHeaderOpenQuoter = () => {
    if (effectiveDispatches.length > 1) {
      setDispatchPickerAction('quoter');
    } else {
      onSendDispatchToQuoter?.({
        po: selectedPO,
        supplier: selectedSupplier,
        ambiente,
        dispatch: effectiveDispatches[0],
        poItems: effectiveShipmentItems,
      });
    }
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#8cc63f]" />
          <span>{toast}</span>
        </div>
      )}

      {subView === 'tower' ? (
        <>
          <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
                Trazabilidad Integral de Comercio Exterior
              </span>
              <h2 className="text-sm sm:text-base font-black text-slate-900 m-0">
                Torre de Control e Histórico General de Importaciones ({orders.length})
              </h2>
            </div>

            {selectedPO && (
              <button
                type="button"
                onClick={() => handleSwitchSubView('detail')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black border bg-slate-50 hover:bg-[#6a9a04] text-slate-800 hover:text-white border-slate-200 hover:border-[#6a9a04] cursor-pointer transition-all"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>
                  Abrir Expediente ({ambiente.operationNumber ? `${ambiente.operationNumber} · ` : ''}
                  {selectedPO.po_number})
                </span>
              </button>
            )}
          </div>

          <ShipmentControlTower
            orders={orders}
            manufacturers={manufacturers}
            importerProfile={normalizedImporter}
            onPersistOrderAmbiente={handlePersistOrderAmbiente}
            onSelectOrderToAmbiente={async (poId, shId) => {
              await handleSwitchPo(poId, shId || 'emb-1');
              setActiveDetailTab('operacion');
              setSubView('detail');
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
          />
        </>
      ) : (
      <>
      {/* 2. ESPACIO DE TRABAJO DE LA OPERACIÓN SELECCIONADA */}
      {selectedPO && (
        <div className="space-y-4">
          {/* CABECERA PERSISTENTE DE LA OPERACIÓN (2 renglones compactos + 6 subpestañas) */}
          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
            {/* Renglón 1: Navegación, selector rápido de Op, resumen clave y acciones globales */}
            <div className="p-3.5 sm:px-5 sm:py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => handleSwitchSubView('tower')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black border border-slate-200 cursor-pointer shrink-0 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Torre de Control</span>
                </button>

                <select
                  aria-label="Cambiar de operación"
                  value={selectedPO.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const opt = [...quickOpOptions.active, ...quickOpOptions.pending].find(
                      (o) => String(o.id) === String(nextId)
                    );
                    handleSwitchPo(nextId, opt?.defaultShipmentId || 'emb-1');
                  }}
                  className="max-w-[300px] sm:max-w-[360px] px-3 py-1.5 rounded-xl bg-slate-900 text-[#a3e635] font-mono text-xs font-black border border-slate-800 cursor-pointer"
                >
                  {quickOpOptions.active.length > 0 && (
                    <optgroup label={`Operaciones Activas / Documentadas (${quickOpOptions.active.length})`}>
                      {quickOpOptions.active.map((o) => (
                        <option key={o.id} value={o.id} className="bg-white text-slate-900">
                          {o.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {quickOpOptions.pending.length > 0 && (
                    <optgroup label={`OC Pendientes / Históricas (${quickOpOptions.pending.length})`}>
                      {quickOpOptions.pending.map((o) => (
                        <option key={o.id} value={o.id} className="bg-white text-slate-900">
                          {o.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-600 pl-1">
                  <span className="font-bold text-slate-900">
                    USD ${totalShipmentUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="text-slate-300">·</span>
                  {supplierContract2027?.status === 'signed' ? (
                    <span
                      title={`Contrato Marco 2027 Firmado (${supplierContract2027.contractNumber})`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Contrato OK
                    </span>
                  ) : (
                    <span
                      title="Contrato Marco 2027 Pendiente de Firma/Sello en Portal"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold border border-rose-200"
                    >
                      <AlertTriangle className="w-3 h-3" /> Sin Contrato 2027
                    </span>
                  )}
                  {ambiente.supplierAccepted ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" /> OC Confirmada
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold border border-amber-200">
                      <Clock className="w-3 h-3" /> Acuse OC Pend.
                    </span>
                  )}
                  {Array.isArray(ambiente.bookingRequests) &&
                    ambiente.bookingRequests.length > 0 && (() => {
                      const latestBk =
                        ambiente.bookingRequests[ambiente.bookingRequests.length - 1];
                      return (
                        <span
                          title={`Booking (托书) enviado a ${(latestBk.sentTo || []).join(', ')} · Ready ${latestBk.readyDate}${latestBk.milestones?.targetEtd ? ` · Est. ETD ${latestBk.milestones.targetEtd}` : ''}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-extrabold border border-sky-200 font-mono"
                        >
                          <Ship className="w-3 h-3" /> Booking {latestBk.containerCount}×{latestBk.containerType} · Ready {latestBk.readyDate}
                        </span>
                      );
                    })()}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Etapa de la operación"
                  value={ambiente.stage || 'po_issued'}
                  onChange={(e) => setAmbField('stage', e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800"
                >
                  {OPERATION_STAGES.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleHeaderReportToBroker}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-xs"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Reportar al AA</span>
                </button>

                <button
                  type="button"
                  onClick={handleHeaderOpenQuoter}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-xs"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Cotizador / Glosa</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveAmbiente(false)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black text-white bg-[#6a9a04] hover:bg-[#5a8503] border-none cursor-pointer shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Guardando...' : 'Guardar'}</span>
                </button>

                {isDirty && !saving ? (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                    ● Sin guardar
                  </span>
                ) : lastSavedAt && !saveError ? (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                    ✓ {lastSavedAt}
                  </span>
                ) : null}
              </div>
            </div>

            {/* Renglón 2: Embarques de la OC + Chips de alertas/estado clicables */}
            <div className="px-3.5 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mr-0.5">
                  Embarques:
                </span>
                {shipmentsList.map((sh) => {
                  const isAct = sh.shipmentId === ambiente.shipmentId;
                  const refSuffixMatch = String(sh.customsBrokerRef || '').match(/(-\d{2})\s*$/);
                  const refSuffix = refSuffixMatch ? refSuffixMatch[1] : '';
                  return (
                    <div key={sh.shipmentId} className="inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => handleSelectShipmentAdmin(sh.shipmentId)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer transition-all ${
                          isAct
                            ? 'bg-violet-700 text-white border-violet-700 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-300'
                        }`}
                      >
                        {sh.shipmentLabel || `Emb. ${sh.shipmentIndex}`}
                        {sh.operationNumber ? ` · ${sh.operationNumber}` : ''}
                        {refSuffix ? ` (${refSuffix})` : ''} · {(sh.containers || []).length} CNT
                      </button>
                      {shipmentsList.length > 1 && isAct && (
                        <button
                          type="button"
                          onClick={() => handleRemovePartialShipmentAdmin(sh.shipmentId)}
                          title="Eliminar este embarque parcial"
                          className="ml-0.5 p-1 rounded text-rose-500 hover:bg-rose-100 bg-transparent border-none cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={handleAddPartialShipmentAdmin}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-900 hover:text-white text-slate-700 text-[11px] font-bold border border-slate-300 cursor-pointer transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>Embarque</span>
                </button>
                <span className="text-[10.5px] font-mono font-bold text-slate-500 ml-1">
                  Saldo OC:{' '}
                  {poFulfillment.totalShipped === 0 ? (
                    <span className="text-slate-700">Pend. {poFulfillment.totalOrdered.toLocaleString('es-MX')}</span>
                  ) : poFulfillment.netDiff === 0 && (poFulfillment.varianceItems || []).length === 0 ? (
                    <span className="text-emerald-700 font-black">✓ Exacto</span>
                  ) : (
                    <span className="text-amber-700 font-black">
                      {poFulfillment.netDiff > 0 ? '+' : ''}
                      {poFulfillment.netDiff.toLocaleString('es-MX')} PZA
                    </span>
                  )}
                </span>
              </div>

              {/* Semáforos clicables: llevan directo a su subpestaña */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveDetailTab('operacion');
                    setVerifierExpanded(true);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold cursor-pointer ${
                    regla318State === 'red'
                      ? 'bg-rose-100 text-rose-900 border-rose-300'
                      : regla318State === 'amber'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-emerald-100 text-emerald-900 border-emerald-200'
                  }`}
                >
                  {regla318State === 'red' ? (
                    <AlertTriangle className="w-3 h-3" />
                  ) : (
                    <CheckCircle2 className="w-3 h-3" />
                  )}
                  <span>
                    {regla318State === 'red'
                      ? '3.1.8: Refacturar'
                      : `${regla318OkCount}/8 Regla 3.1.8`}
                  </span>
                </button>

                {activePortClock && (
                  <button
                    type="button"
                    onClick={() => setActiveDetailTab('puerto')}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold cursor-pointer ${
                      activePortClock.status === 'storage_incurred'
                        ? 'bg-rose-100 text-rose-800 border-rose-300'
                        : activePortClock.status === 'critical_last_day'
                        ? 'bg-orange-100 text-orange-900 border-orange-300'
                        : activePortClock.status === 'warning'
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>{activePortClock.label}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveDetailTab('expediente')}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border bg-white hover:bg-slate-100 text-slate-700 border-slate-200 text-[10.5px] font-extrabold cursor-pointer"
                >
                  <FolderOpen className="w-3 h-3 text-[#6a9a04]" />
                  <span>
                    Expediente {vaultSlotStats.filled}/{vaultSlotStats.total}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveDetailTab('mve')}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold cursor-pointer ${
                    mveReadinessSummary.mnvaFolio
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                      : mveReadinessSummary.isReadyToTransmit
                      ? 'bg-blue-100 text-blue-900 border-blue-200'
                      : 'bg-indigo-50 text-indigo-900 border-indigo-200'
                  }`}
                >
                  <Scale className="w-3 h-3" />
                  <span>
                    {mveReadinessSummary.mnvaFolio
                      ? `MVE ✓ ${mveReadinessSummary.mnvaFolio}`
                      : `MVE ${mveReadinessSummary.mandatoryOkCount}/${mveReadinessSummary.mandatoryTotal}`}
                  </span>
                </button>
              </div>
            </div>

            {/* Renglón 3: Subnavegación de 6 subpestañas enfocadas */}
            <div className="px-3.5 sm:px-5 py-2 bg-white flex flex-wrap items-center gap-1.5">
              {[
                {
                  id: 'operacion',
                  label: 'Operación',
                  icon: FileText,
                  badge: regla318State === 'red' ? '!' : regla318State === 'amber' ? `${regla318OkCount}/8` : null,
                  badgeTone:
                    regla318State === 'red'
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-100 text-amber-900',
                },
                {
                  id: 'contenedores',
                  label: 'Contenedores',
                  icon: Package,
                  badge: String((ambiente.containers || []).length),
                  badgeTone: 'bg-slate-200/80 text-slate-700',
                },
                {
                  id: 'puerto',
                  label: 'Puerto y Despacho',
                  icon: Ship,
                  badge:
                    activePortClock?.status === 'storage_incurred'
                      ? 'Almac.'
                      : activePortClock?.status === 'critical_last_day' || activePortClock?.status === 'warning'
                      ? 'Alerta'
                      : null,
                  badgeTone:
                    activePortClock?.status === 'storage_incurred'
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-500 text-white',
                },
                {
                  id: 'expediente',
                  label: 'Expediente',
                  icon: FolderOpen,
                  badge: `${vaultSlotStats.filled}/${vaultSlotStats.total}`,
                  badgeTone: 'bg-slate-200/80 text-slate-700',
                },
                {
                  id: 'cartas',
                  label: 'Cartas Aduanales',
                  icon: FileCheck,
                  badge: needsClarificationLetter ? '3' : '2',
                  badgeTone: 'bg-slate-200/80 text-slate-700',
                },
                {
                  id: 'mve',
                  label: 'MVE',
                  icon: Scale,
                  badge: mveReadinessSummary.mnvaFolio
                    ? '✓'
                    : `${mveReadinessSummary.mandatoryOkCount}/${mveReadinessSummary.mandatoryTotal}`,
                  badgeTone: mveReadinessSummary.mnvaFolio
                    ? 'bg-emerald-600 text-white'
                    : 'bg-indigo-100 text-indigo-900',
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeDetailTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveDetailTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black border cursor-pointer transition-all ${
                      isActive
                        ? 'bg-slate-900 text-[#a3e635] border-slate-900 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    {tab.badge && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black leading-none ${
                          isActive ? 'bg-white/15 text-white' : tab.badgeTone
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {saveError && (
              <div className="mx-4 mb-3 p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Error al guardar en base de datos: {saveError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleSaveAmbiente(false)}
                  className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-extrabold border-none cursor-pointer"
                >
                  Reintentar guardado
                </button>
              </div>
            )}
          </section>

          {/* SUBPESTAÑA 1: OPERACIÓN (Partidas, Consolidación, Bloques A/B/C y Verificador 3.1.8) */}
          {activeDetailTab === 'operacion' && (
          <>
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                  {selectedSupplier?.name || 'Fabricante'} · {ambiente.shipmentLabel || 'Emb. 1'}
                  {ambiente.operationNumber ? ` (${ambiente.operationNumber})` : ''}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 m-0">
                  Total Embarque:{' '}
                  <strong className="text-slate-900">
                    USD ${totalShipmentUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>{' '}
                  (Total OC: USD ${totalPoUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) · Tax ID:{' '}
                  <span className="font-mono font-bold">{selectedSupplier?.taxId || 'Sin capturar'}</span> · C.P.{' '}
                  <span className="font-mono font-bold">{selectedSupplier?.zipCode || '—'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveDetailTab('expediente')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#6a9a04]/10 hover:bg-[#6a9a04]/20 text-[#4f7403] border border-[#6a9a04]/30 text-xs font-extrabold cursor-pointer transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Subir PDFs / Auto-llenar ({vaultSlotStats.filled}/{vaultSlotStats.total})</span>
              </button>
            </div>

            <div className="p-3 rounded-xl bg-violet-50/70 border border-violet-200 space-y-2.5">
              {/* CONSOLIDACIÓN MULTI-PO: Vincular 2+ Órdenes de Compra en este mismo embarque / BL / Factura */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/90 border border-indigo-200/80">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-800">
                    Consolidación Multi-PO:
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white font-mono text-[10px] font-bold">
                    {selectedPO.po_number} (Principal)
                  </span>
                  {linkedPoOrders.map((lpo) => (
                    <span
                      key={lpo.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-300 font-mono text-[10px] font-extrabold"
                    >
                      <span>+ {lpo.po_number}</span>
                      <button
                        type="button"
                        onClick={() => handleUnlinkSecondaryPo(lpo.id)}
                        title={`Quitar ${lpo.po_number} de este embarque`}
                        className="text-indigo-500 hover:text-rose-600 bg-transparent border-none cursor-pointer p-0 leading-none"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  {linkedPoOrders.length === 0 && (
                    <span className="text-[10.5px] text-slate-500">
                      ¿Esta factura/BL incluye mercancía de otra OC? Vincúlala aquí para descontar su saldo automáticamente.
                    </span>
                  )}
                </div>
                {(candidateLinkableOrders.sameSupplier.length > 0 ||
                  candidateLinkableOrders.otherSuppliers.length > 0) && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleLinkSecondaryPo(e.target.value);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-950 text-[11px] font-extrabold cursor-pointer"
                  >
                    <option value="">+ Consolidar otra PO en este embarque...</option>
                    {candidateLinkableOrders.sameSupplier.length > 0 && (
                      <optgroup label={`Mismo fabricante (${selectedSupplier?.shortName || 'Proveedor'})`}>
                        {candidateLinkableOrders.sameSupplier.map((o) => {
                          const totalU = (o.items || []).reduce(
                            (s, i) => s + (Number(i.quantity) || 0),
                            0
                          );
                          return (
                            <option key={o.id} value={o.id}>
                              {o.po_number} · {(o.items || []).length} SKUs ({totalU.toLocaleString('es-MX')} PZA)
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                    {candidateLinkableOrders.otherSuppliers.length > 0 && (
                      <optgroup label="Otras Órdenes de Compra">
                        {candidateLinkableOrders.otherSuppliers.map((o) => {
                          const sup = manufacturers.find(
                            (m) => String(m.id) === String(o.supplier_id)
                          );
                          return (
                            <option key={o.id} value={o.id}>
                              {o.po_number} · {sup?.shortName || 'Proveedor'}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                  </select>
                )}
              </div>

              {/* BANNER EN PO SECUNDARIA / PARCIAL: muestra parciales ya enviados consolidados en otra PO */}
              {crossPoOutbound.externalShipments.length > 0 && (
                <div className="p-2.5 rounded-xl bg-indigo-50/90 border border-indigo-300 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-black text-indigo-950 text-[11px]">
                      Parciales de esta OC ya embarcados en otra PO ({crossPoOutbound.totalExternalUnits.toLocaleString('es-MX')} PZA · USD $
                      {crossPoOutbound.totalExternalUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                      })})
                    </div>
                    <div className="text-[10.5px] text-indigo-800">
                      Descontados automáticamente del saldo pendiente de {selectedPO.po_number}. Al crear un nuevo embarque parcial, solo se precargará el remanente real.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 items-center">
                    <button
                      type="button"
                      onClick={() => {
                        const remMap = {};
                        let remUsd = 0;
                        for (const it of ownPoItems) {
                          const ext = Number(crossPoOutbound.externalShippedByItemId?.[it.id] || 0);
                          const rem = Math.max(0, (Number(it.quantity) || 0) - ext);
                          remMap[it.id] = String(rem);
                          remUsd += rem * (Number(it.unit_price_usd) || 0);
                        }
                        updateAmbienteDirty((prev) => ({
                          ...prev,
                          shippedQtyByItemId: { ...(prev.shippedQtyByItemId || {}), ...remMap },
                          shippedQtyManualOverride: true,
                          finalInvoiceTotalUsd: remUsd > 0 ? remUsd.toFixed(2) : prev.finalInvoiceTotalUsd,
                        }));
                        showToast(
                          `Saldo restante precargado en ${ambiente.shipmentLabel || 'Emb. 1'} (descontando parciales consolidados).`
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[10.5px] font-extrabold border-none cursor-pointer"
                    >
                      <span>Precargar saldo restante en {ambiente.shipmentLabel || 'Emb. 1'}</span>
                    </button>
                    {crossPoOutbound.externalShipments.map((ext) => (
                      <button
                        key={`${ext.hostPoId}-${ext.shipmentId}`}
                        type="button"
                        onClick={() => handleSelectOrder(ext.hostPoId, ext.shipmentId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-300 text-indigo-950 font-mono text-[10.5px] font-extrabold cursor-pointer"
                      >
                        <span>
                          {ext.operationNumber ? `${ext.operationNumber} · ` : ''}
                          {ext.hostPoNumber} ({ext.shipmentLabel})
                          {ext.blNumber ? ` · BL ${ext.blNumber}` : ''} · {ext.totalUnits.toLocaleString('es-MX')} PZA
                        </span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Desglose auto-llenado (desde Packing List) y editable de qué SKUs y piezas vienen en ESTE embarque parcial */}
              {poItems.length > 0 && (() => {
                const resolvedQty = getShipmentItemQtyMap(poItems, ambiente, supplierSkuMappings);
                const hasResolved = Boolean(resolvedQty.map);
                return (
                <div className="overflow-x-auto bg-white border border-violet-200/80 rounded-xl">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-violet-100/70 text-violet-950 text-[10px] font-extrabold uppercase">
                      <tr>
                        <th className="py-1.5 px-2.5">SKU Fábrica</th>
                        <th className="py-1.5 px-2.5">SKU Interno</th>
                        <th className="py-1.5 px-2.5">Descripción</th>
                        <th className="py-1.5 px-2.5 text-right">Ordenado OC</th>
                        <th className="py-1.5 px-2.5 text-right">
                          Cant. en {ambiente.shipmentLabel || 'Emb. 1'}{' '}
                          {resolvedQty.source === 'containers' ? (
                            <span className="ml-1 px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[9px] font-black normal-case">
                              Auto Packing List
                            </span>
                          ) : (
                            '(0 = no viene aquí)'
                          )}
                        </th>
                        <th className="py-1.5 px-2.5 text-right">P. Unit USD</th>
                        <th className="py-1.5 px-2.5 text-right">Subtotal Embarque</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {poItems.map((it) => {
                        const mapRow = supplierSkuMappings.find(
                          (m) => m.product_id === it.product_id
                        );
                        const qtyMap = ambiente.shippedQtyByItemId || {};
                        const effQty = hasResolved
                          ? Number(resolvedQty.map[it.id] || 0)
                          : Number(it.quantity) || 0;
                        const inputVal = hasResolved ? String(effQty) : '';
                        const rowDiff = effQty - (Number(it.quantity) || 0);
                        return (
                          <tr
                            key={it.id}
                            className={
                              it.isExtraNotInPo
                                ? 'bg-amber-50/60'
                                : it.isLinkedPoItem
                                ? 'bg-indigo-50/40'
                                : hasResolved && effQty === 0
                                ? 'opacity-45 bg-slate-50'
                                : ''
                            }
                          >
                            <td className="py-1.5 px-2.5 font-bold text-violet-800">
                              {mapRow?.supplier_sku || it.supplier_sku || '—'}
                            </td>
                            <td className="py-1.5 px-2.5 font-bold text-[#6a9a04]">{it.sku}</td>
                            <td className="py-1.5 px-2.5 font-sans font-semibold text-slate-800">
                              <span>{it.name}</span>
                              {it.isLinkedPoItem && (
                                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 border border-indigo-300 text-indigo-900 font-mono text-[9px] font-black">
                                  {it.sourcePoNumber || 'Otra OC'}
                                </span>
                              )}
                              {it.isExtraNotInPo && (
                                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[9px] font-black uppercase">
                                  + Extra fuera de OC
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2.5 text-right text-slate-600">
                              <div>{Number(it.quantity || 0).toLocaleString('es-MX')}</div>
                              {!it.isLinkedPoItem &&
                                Number(crossPoOutbound.externalShippedByItemId?.[it.id] || 0) > 0 && (
                                  <div className="text-[9px] font-sans font-bold text-indigo-700">
                                    -{Number(crossPoOutbound.externalShippedByItemId[it.id]).toLocaleString('es-MX')} en otra PO
                                  </div>
                                )}
                            </td>
                            <td className="py-1.5 px-2.5 text-right">
                              <input
                                type="number"
                                min="0"
                                placeholder={String(it.quantity || 0)}
                                value={inputVal}
                                onChange={(e) => {
                                  const rawVal = e.target.value;
                                  const baseMap = hasResolved
                                    ? Object.fromEntries(
                                        Object.entries(resolvedQty.map).map(([k, v]) => [k, String(v)])
                                      )
                                    : { ...qtyMap };
                                  const nextMap = { ...baseMap, [it.id]: rawVal };
                                  const priceMap = ambiente.invoiceUnitPriceByItemId || {};
                                  const nextTotal = poItems.reduce((sum, row) => {
                                    const q =
                                      nextMap[row.id] !== undefined && nextMap[row.id] !== ''
                                        ? Number(nextMap[row.id]) || 0
                                        : Number(row.quantity) || 0;
                                    const p =
                                      priceMap[row.id] !== undefined &&
                                      priceMap[row.id] !== '' &&
                                      Number(priceMap[row.id]) > 0
                                        ? Number(priceMap[row.id])
                                        : Number(row.unit_price_usd) || 0;
                                    return sum + q * p;
                                  }, 0);
                                  updateAmbienteDirty((prev) => ({
                                    ...prev,
                                    shippedQtyByItemId: nextMap,
                                    shippedQtyManualOverride: true,
                                    finalInvoiceTotalUsd: nextTotal.toFixed(2),
                                  }));
                                }}
                                className={`w-24 px-2 py-0.5 text-right rounded border font-mono font-bold text-xs ${
                                  hasResolved && effQty > 0 && rowDiff !== 0
                                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                                    : 'border-violet-300 bg-white text-slate-900'
                                }`}
                              />
                            </td>
                            <td className="py-1.5 px-2.5 text-right">
                              {(() => {
                                const priceMap = ambiente.invoiceUnitPriceByItemId || {};
                                const hasOverride =
                                  priceMap[it.id] !== undefined &&
                                  priceMap[it.id] !== '' &&
                                  Number(priceMap[it.id]) > 0;
                                const effPrice = hasOverride
                                  ? Number(priceMap[it.id])
                                  : Number(it.unit_price_usd || 0);
                                const priceDiffers =
                                  hasOverride &&
                                  Math.abs(effPrice - Number(it.unit_price_usd || 0)) > 0.001;
                                return (
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    title={
                                      priceDiffers
                                        ? `Precio facturado modificado (Precio OC: $${Number(it.unit_price_usd || 0).toFixed(2)})`
                                        : 'Precio unitario de factura USD (editable si difiere de la OC)'
                                    }
                                    value={hasOverride ? priceMap[it.id] : Number(it.unit_price_usd || 0).toFixed(2)}
                                    onChange={(e) => {
                                      const rawP = e.target.value;
                                      const nextPriceMap = { ...priceMap, [it.id]: rawP };
                                      const nextTotal = poItems.reduce((sum, row) => {
                                        const q = hasResolved
                                          ? Number(resolvedQty.map[row.id] || 0)
                                          : Number(row.quantity) || 0;
                                        const pVal =
                                          nextPriceMap[row.id] !== undefined &&
                                          nextPriceMap[row.id] !== '' &&
                                          Number(nextPriceMap[row.id]) > 0
                                            ? Number(nextPriceMap[row.id])
                                            : Number(row.unit_price_usd) || 0;
                                        return sum + q * pVal;
                                      }, 0);
                                      updateAmbienteDirty((prev) => ({
                                        ...prev,
                                        invoiceUnitPriceByItemId: nextPriceMap,
                                        finalInvoiceTotalUsd: nextTotal.toFixed(2),
                                      }));
                                    }}
                                    className={`w-20 px-1.5 py-0.5 text-right rounded border font-mono font-bold text-xs ${
                                      priceDiffers
                                        ? 'border-indigo-400 bg-indigo-50 text-indigo-950'
                                        : 'border-slate-200 bg-white text-slate-800'
                                    }`}
                                  />
                                );
                              })()}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-black text-slate-900">
                              $
                              {(() => {
                                const ov = ambiente.invoiceUnitPriceByItemId?.[it.id];
                                const unitP =
                                  ov !== undefined && ov !== '' && Number(ov) > 0
                                    ? Number(ov)
                                    : Number(it.unit_price_usd || 0);
                                return (effQty * unitP).toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                });
                              })()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                );
              })()}
            </div>

            {/* Datos Maestros del Ambiente: Identificación, Contrato Art. 81 RLA, Factura Regla 3.1.8 y Transporte */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Columna 1: Materialidad, Contrato y OC (Art. 59 III LA y Arts. 81 / 81-A RLA) */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                    A) Contrato, OC y Valor (Arts. 81 y 81-A RLA)
                  </span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    MVE / Art. 59 III LA
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">No. Operación</label>
                    <input
                      type="text"
                      placeholder="Ej. Op49"
                      value={ambiente.operationNumber || ''}
                      onChange={(e) => setAmbField('operationNumber', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Ref. Agencia Base</label>
                    <input
                      type="text"
                      placeholder="Ej. MZ26-10003-00"
                      value={ambiente.customsBrokerRef || ''}
                      onChange={(e) => setAmbField('customsBrokerRef', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500">
                      Soporte Contractual (Art. 81 VII y 81-A RLA)
                    </label>
                    <select
                      value={ambiente.contractBackingType || 'contrato_digitalizado'}
                      onChange={(e) => setAmbField('contractBackingType', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                    >
                      <option value="contrato_digitalizado">
                        Contrato Marco Anual 2027 Firmado y Sellado (Red Chop) + OC (Art. 81 VII RLA)
                      </option>
                      <option value="marco_e15">
                        Transición Formato E15 (Solo despachos hasta 31/dic/2026) + OC
                      </option>
                      <option value="solo_oc">
                        Orden de Compra Confirmada + Proforma Invoice (PI)
                      </option>
                      <option value="sin_respaldo">
                        ⚠ Sin Contrato ni OC formal (Incumplimiento Art. 81 RLA)
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Folio Contrato / PI
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. CM-FREEMAN-2026"
                      value={ambiente.contractFolio || ''}
                      onChange={(e) => setAmbField('contractFolio', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Vinculación (Art. 64 LA)
                    </label>
                    <select
                      value={ambiente.vinculacion || 'NO'}
                      onChange={(e) => setAmbField('vinculacion', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    >
                      <option value="NO">NO (Sin vinculación)</option>
                      <option value="SI">SÍ (Con vinculación)</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500">
                      Condiciones de Pago y Ref. Transferencia (T/T Swift)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Condiciones de pago..."
                        value={ambiente.paymentTerms || ''}
                        onChange={(e) => setAmbField('paymentTerms', e.target.value)}
                        className="w-1/2 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Ref. Pago / Swift..."
                        value={ambiente.paymentProofsRef || ''}
                        onChange={(e) => setAmbField('paymentProofsRef', e.target.value)}
                        className="w-1/2 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div className="col-span-2 flex items-center justify-between pt-1">
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(ambiente.supplierAccepted)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          updateAmbienteDirty((prev) => ({
                            ...prev,
                            supplierAccepted: checked,
                            supplierAcceptedAt: checked
                              ? prev.supplierAcceptedAt || new Date().toLocaleDateString('es-MX')
                              : '',
                          }));
                        }}
                      />
                      <span>Acuse de Aceptación del Fabricante recibido</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Columna 2: Datos de Factura / Documento Equivalente (Regla 3.1.8 RGCE) */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                    B) Factura Comercial / Doc. Equivalente (Regla 3.1.8)
                  </span>
                  <span className="text-[10px] font-bold text-violet-700 bg-violet-50 px-2 py-0.5 rounded border border-violet-200">
                    COVE / Art. 36-A LA
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      No. Factura (Folio) *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. CI2026910A9"
                      value={ambiente.invoiceNumber || ''}
                      onChange={(e) => setAmbField('invoiceNumber', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Fecha Expedición *
                    </label>
                    <input
                      type="date"
                      value={toIsoDateInput(ambiente.invoiceDate)}
                      onChange={(e) => setAmbField('invoiceDate', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500">
                      Lugar de Expedición (Ciudad, Provincia, País) *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Dongguan, Guangdong, China"
                      value={ambiente.invoicePlaceOfIssue || ''}
                      onChange={(e) => setAmbField('invoicePlaceOfIssue', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      INCOTERM *
                    </label>
                    <select
                      value={ambiente.incoterm || 'FOB'}
                      onChange={(e) => setAmbField('incoterm', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    >
                      <option value="FOB">FOB</option>
                      <option value="EXW">EXW</option>
                      <option value="CIF">CIF</option>
                      <option value="CFR">CFR</option>
                      <option value="DDP">DDP</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Marca (Catálogo del Importador)
                    </label>
                    <select
                      value={ambiente.brandName || normalizedImporter.brands?.[0] || 'GREENLAND'}
                      onChange={(e) => setAmbField('brandName', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                    >
                      {(normalizedImporter.brands || ['GREENLAND']).map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                      <option value="SIN MARCA">SIN MARCA</option>
                    </select>
                  </div>
                  <div className="col-span-2 space-y-1 pt-1">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(ambiente.invoiceOmittedIncoterm)}
                        onChange={(e) => setAmbField('invoiceOmittedIncoterm', e.target.checked)}
                      />
                      <span>Factura del proveedor omitió INCOTERM (Subsanar con Carta 3.1.8)</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(ambiente.invoiceShortDescriptionNeeds318)}
                        onChange={(e) =>
                          setAmbField('invoiceShortDescriptionNeeds318', e.target.checked)
                        }
                      />
                      <span>
                        Descripciones cortas o sin Marca/Serie en factura (Subsanar con Carta 3.1.8)
                      </span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ambiente.priceMatchesPoConfirmed === false}
                        onChange={(e) =>
                          setAmbField('priceMatchesPoConfirmed', !e.target.checked)
                        }
                      />
                      <span>
                        ⚠ Factura trae error en Precios o Cantidades (Exige Refacturación)
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Columna 3: Forwarder, BL e Incrementables (Art. 65 LA) */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                    C) Embarque (BL) e Incrementables (Art. 65 LA)
                  </span>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    Forwarder / Naviera
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Bill of Lading (No. BL / Guía) *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. 025G853060"
                      value={ambiente.blNumber || ''}
                      onChange={(e) => setAmbField('blNumber', e.target.value.toUpperCase())}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Ref. Forwarder (Job / Booking)
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. 002SZH2609090"
                      value={ambiente.clearanceByScope?.ALL?.forwarderRef || ''}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        updateAmbienteDirty((prev) => ({
                          ...prev,
                          clearanceByScope: {
                            ...(prev.clearanceByScope || {}),
                            ALL: {
                              ...(prev.clearanceByScope?.ALL || {}),
                              forwarderRef: val,
                            },
                          },
                        }));
                      }}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Flete Marítimo Puro (USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ambiente.oceanFreightPureUsd || ''}
                      onChange={(e) => setAmbField('oceanFreightPureUsd', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      + Cargos Naviera (USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ambiente.oceanCarrierChargesUsd || ''}
                      onChange={(e) => setAmbField('oceanCarrierChargesUsd', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      Seguro Mercancía (USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ambiente.insuranceUsd || ''}
                      onChange={(e) => setAmbField('insuranceUsd', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      ETA Puerto Estimada
                    </label>
                    <input
                      type="date"
                      value={ambiente.etaDate || ''}
                      onChange={(e) => setAmbField('etaDate', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 3. AUDITORÍA NORMATIVA DE LOS 8 REQUISITOS DE LA FACTURA (REGLA 3.1.8 RGCE) — PANEL INTELIGENTE DESPLEGABLE */}
          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setVerifierExpanded(!isVerifierOpen)}
              className={`w-full p-4 sm:px-5 sm:py-3.5 flex flex-wrap items-center justify-between gap-2 text-left border-none cursor-pointer transition-colors ${
                regla318State === 'red'
                  ? 'bg-rose-50/80 hover:bg-rose-50'
                  : regla318State === 'amber'
                  ? 'bg-amber-50/70 hover:bg-amber-50'
                  : 'bg-emerald-50/60 hover:bg-emerald-50'
              }`}
            >
              <div className="min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                  Prevención de Multas COVE ($26,160 a $43,620 MXN) y MVE (Art. 185 II LA)
                </span>
                <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                  Verificador de los 8 Requisitos de la Factura (Regla 3.1.8 RGCE) y Art. 81 RLA
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {regla318State === 'red' ? (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-100 text-rose-900 text-xs font-extrabold border border-rose-300">
                    <AlertTriangle className="w-3.5 h-3.5" /> Requiere corrección / Refacturación
                  </span>
                ) : regla318State === 'amber' ? (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold border border-amber-300">
                    <FileCheck className="w-3.5 h-3.5" /> {regla318OkCount}/8 completos · {8 - regla318OkCount} pendiente(s)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 text-xs font-extrabold border border-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 8/8 Requisitos Completos
                  </span>
                )}
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/90 border border-slate-200 text-[11px] font-bold text-slate-700">
                  {isVerifierOpen ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" /> Ocultar
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" /> Ver detalle
                    </>
                  )}
                </span>
              </div>
            </button>

            {isVerifierOpen && (() => {
              const pendingChecks = compliance.regla318Checks.filter((c) => c.status !== 'ok');
              const showingFilteredPending =
                regla318State !== 'green' && pendingChecks.length > 0 && !showAllVerifierRows;
              const rowsToShow = showingFilteredPending ? pendingChecks : compliance.regla318Checks;
              return (
                <div className="p-4 sm:p-5 border-t border-slate-200 space-y-2.5">
                  {regla318State !== 'green' && pendingChecks.length > 0 && pendingChecks.length < 8 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-600">
                        {showingFilteredPending
                          ? `Mostrando solo los ${pendingChecks.length} requisito(s) que requieren atención:`
                          : 'Mostrando los 8 requisitos completos:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllVerifierRows((v) => !v)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold border border-slate-200 cursor-pointer"
                      >
                        {showingFilteredPending ? 'Ver todos los 8 requisitos' : 'Mostrar solo pendientes'}
                      </button>
                    </div>
                  )}

                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                        <tr>
                          <th className="py-2 px-3">Requisito Regla 3.1.8 RGCE / Art. 36-A LA</th>
                          <th className="py-2 px-3">Dato Registrado en el Ambiente</th>
                          <th className="py-2 px-3">Dictamen / Acción Legal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rowsToShow.map((chk) => (
                          <tr
                            key={chk.num}
                            className={
                              chk.status === 'refacturar'
                                ? 'bg-rose-50/80'
                                : chk.status === 'fixable_318'
                                ? 'bg-amber-50/60'
                                : 'hover:bg-slate-50/70'
                            }
                          >
                            <td className="py-2 px-3 font-bold text-slate-800">
                              {chk.field}
                              <span className="block text-[10px] font-normal text-slate-500">
                                {chk.requirement}
                              </span>
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-800">
                              {chk.value}
                            </td>
                            <td className="py-2 px-3">
                              {chk.status === 'ok' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                                  ✓ {chk.remedy}
                                </span>
                              ) : chk.status === 'fixable_318' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold border border-amber-300">
                                  ✓ {chk.remedy}
                                </span>
                              ) : chk.status === 'refacturar' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 text-[10px] font-extrabold border border-rose-300">
                                  ⚠ {chk.remedy}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-300">
                                  Pendiente: {chk.remedy}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </section>
          </>
          )}

          {/* SUBPESTAÑA 2: CONTENEDORES Y ARMADO DE DESPACHOS (-00, -01) */}
          {activeDetailTab === 'contenedores' && (
          <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">
                  Packing List por Contenedor y Subdivisión de BL en Fulles / Despachos
                </span>
                <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                  Contenedores del Embarque ({(ambiente.containers || []).length}) y Armado de Despachos (`-00`, `-01`)
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {dispatches.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleSplitDispatchesIntoTabs}
                    disabled={splittingDispatches}
                    title="Crea una pestaña independiente por cada despacho (-00, -01, -02) copiando BL, Factura, Naviera, documentos y prorrateando Flete/Seguro"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 disabled:opacity-50 text-white text-xs font-extrabold border-none cursor-pointer shadow-sm"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>
                      {splittingDispatches
                        ? 'Separando despachos...'
                        : `Separar en ${dispatches.length} Pestañas (${dispatches
                            .map((d) => d.dispatchCode)
                            .join(' / ')})`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExcelPasteOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-50 text-violet-800 border border-violet-200 text-xs font-bold cursor-pointer hover:bg-violet-100"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" /> Pegar desde Excel
                </button>
                <button
                  type="button"
                  onClick={handleAddContainer}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold border-none cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar Contenedor
                </button>
              </div>
            </div>

            {excelPasteOpen && (
              <div className="p-3 rounded-xl bg-violet-50/70 border border-dashed border-violet-300 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-violet-950">
                    Pega filas directo del Excel del Packing List / Container Breakdown (Contenedor · Sello · SKU · Piezas · Bultos · Peso Bruto kg)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleApplyExcelPasteAdmin(excelPasteText)}
                    disabled={!excelPasteText.trim()}
                    className="px-3 py-1 rounded-lg bg-violet-700 disabled:opacity-40 text-white text-[11px] font-bold border-none cursor-pointer"
                  >
                    Importar filas
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={excelPasteText}
                  onChange={(e) => setExcelPasteText(e.target.value)}
                  onPaste={(e) => {
                    const text = e.clipboardData?.getData('text');
                    if (text && text.includes('\t')) {
                      e.preventDefault();
                      handleApplyExcelPasteAdmin(text);
                    }
                  }}
                  placeholder="Ctrl+V desde Excel aquí (se importa automáticamente al pegar con tabulaciones)..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-violet-200 bg-white text-xs font-mono"
                />
              </div>
            )}

            {(ambiente.containers || []).length === 0 ? (
              <div className="p-6 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs">
                Aún no hay contenedores registrados en el Packing List de esta operación. Puedes <strong>Pegar desde Excel</strong> o agregar manualmente con <strong>"+ Agregar Contenedor"</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wider">
                    <tr>
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5">No. Contenedor</th>
                      <th className="py-2 px-2.5">Sello</th>
                      <th className="py-2 px-2.5">SKUs / Piezas en Contenedor</th>
                      <th className="py-2 px-2.5 text-right">Bultos / Cajas</th>
                      <th className="py-2 px-2.5 text-right">Peso Bruto (kg)</th>
                      <th className="py-2 px-2.5">Asignar a Despacho / Pedimento</th>
                      <th className="py-2 px-2 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {(ambiente.containers || []).map((cnt, idx) => (
                      <tr key={cnt.id} className="hover:bg-slate-50">
                        <td className="py-1.5 px-2.5 font-bold text-slate-500">{idx + 1}</td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            placeholder="WHSU8155936"
                            value={cnt.containerNumber || ''}
                            onChange={(e) =>
                              handleUpdateContainer(
                                cnt.id,
                                'containerNumber',
                                e.target.value.toUpperCase()
                              )
                            }
                            className="w-36 px-2 py-1 rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            placeholder="Sello..."
                            value={cnt.sealNumber || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'sealNumber', e.target.value)
                            }
                            className="w-24 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            placeholder="Ej. GL01: 400, GL03: 800"
                            value={cnt.skuBreakdownText || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'skuBreakdownText', e.target.value)
                            }
                            className="w-44 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            placeholder="0"
                            value={cnt.packages || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'packages', e.target.value)
                            }
                            className="w-24 px-2 py-1 text-right rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={cnt.grossWeightKg || ''}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'grossWeightKg', e.target.value)
                            }
                            className="w-28 px-2 py-1 text-right rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 font-sans">
                          <select
                            value={cnt.dispatchCode || '-00'}
                            onChange={(e) =>
                              handleUpdateContainer(cnt.id, 'dispatchCode', e.target.value)
                            }
                            className="px-2.5 py-1 rounded border border-violet-300 bg-violet-50 font-bold text-violet-950 text-xs"
                          >
                            <option value="-00">Despacho -00 (1er Full / Sencillo)</option>
                            <option value="-01">Despacho -01 (2do Full / Sencillo)</option>
                            <option value="-02">Despacho -02 (3er Full / Sencillo)</option>
                            <option value="-03">Despacho -03 (4to Full / Sencillo)</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveContainer(cnt.id)}
                            className="text-slate-400 hover:text-rose-600 bg-transparent border-none cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tarjetas de Despachos consolidados con botón directo al Cotizador y Matriz de Glosa */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {(dispatches.length > 0
                ? dispatches
                : [
                    {
                      dispatchCode: '-00',
                      containerListStr: '',
                      totalGrossWeightKg: 0,
                      totalPackages: 0,
                      allocatedOceanPureUsd: Number(ambiente.oceanFreightPureUsd || 0),
                      allocatedOceanCarrierUsd: Number(ambiente.oceanCarrierChargesUsd || 0),
                      allocatedInsuranceUsd: Number(ambiente.insuranceUsd || 0),
                    },
                  ]
              ).map((dsp) => (
                <div
                  key={dsp.dispatchCode}
                  className="p-3.5 rounded-xl bg-violet-50/60 border border-violet-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-black text-violet-950">
                        Despacho{' '}
                        {String(ambiente.customsBrokerRef || selectedPO.po_number || '').replace(
                          /-\d{2}$/,
                          ''
                        )}
                        {dsp.dispatchCode}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-violet-200 text-violet-800">
                        {dsp.containerListStr || 'Contenedores por asignar'}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-700 m-0">
                      Peso Bruto Esperado: <strong>{dsp.totalGrossWeightKg.toLocaleString('es-MX')} kg</strong> · Bultos Esperados: <strong>{dsp.totalPackages.toLocaleString('es-MX')}</strong> · Flete Puro: <strong>USD ${dsp.allocatedOceanPureUsd.toLocaleString('es-MX')}</strong> · Seguro: <strong>USD ${dsp.allocatedInsuranceUsd.toLocaleString('es-MX')}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setBrokerModalDispatch(dsp)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-sm"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Reportar a AA (Outlook / Correo)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSendDispatchToQuoter?.({
                          po: selectedPO,
                          supplier: selectedSupplier,
                          ambiente,
                          dispatch: dsp,
                          poItems: effectiveShipmentItems,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-extrabold border-none cursor-pointer shadow-sm"
                    >
                      <span>Abrir en Cotizador y Glosar Proforma</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
          )}

          {/* SUBPESTAÑA 3: PUERTO Y DESPACHO (RELOJ 7 DÍAS LIBRES · CONTECON / TIMSA / SSA) */}
          {activeDetailTab === 'puerto' && (
          <CustomsClearanceTracker
            ambiente={ambiente}
            onChangeAmbiente={updateAmbienteDirty}
            dispatches={dispatches}
            terminalTariffs={normalizedImporter.terminalTariffs}
            customsOffices={normalizedImporter.customsOffices}
            customsBrokers={normalizedImporter.customsBrokers}
            onOpenImporterSettings={onOpenImporterSettings}
          />
          )}

          {/* SUBPESTAÑA 6: MANIFESTACIÓN DE VALOR ELECTRÓNICA (MVE · FORMATO E2 · ART. 81 RLA) */}
          {activeDetailTab === 'mve' && (
          <MvePanel
            po={selectedPO}
            ambiente={ambiente}
            supplier={selectedSupplier}
            importerProfile={normalizedImporter}
            shipmentDocs={currentPoDocs}
            supplierContract={supplierContract2027}
            fallbackInvoiceUsd={totalShipmentUsd}
            onChangeAmbiente={updateAmbienteDirty}
            onNotify={showToast}
            defaultExpanded
            alwaysOpen
          />
          )}

          {/* SUBPESTAÑA 4: EXPEDIENTE / BÓVEDA DOCUMENTAL POR ACTOR (ANCHO COMPLETO) */}
          {activeDetailTab === 'expediente' && (
            <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#6a9a04]">
                    Expediente Electrónico Único (Art. 59 LA y Art. 81 RLA)
                  </span>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                    Bóveda Documental por Actor (Compras · Fabricante · Forwarder · Agencia)
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-extrabold ${
                    vaultSlotStats.filled === vaultSlotStats.total
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : 'bg-slate-100 text-slate-800 border-slate-200'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#6a9a04]" />
                  <span>
                    {vaultSlotStats.filled} de {vaultSlotStats.total} apartados con archivo ({currentPoDocs.length} total)
                  </span>
                </span>
              </div>

              {/* Carga Múltiple con Auto-Clasificación (Drag & Drop o selección múltiple) */}
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer?.files?.length) {
                    handleBulkUploadVaultDocs(e.dataTransfer.files);
                  }
                }}
                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#6a9a04]/5 hover:bg-[#6a9a04]/10 border-2 border-dashed border-[#6a9a04]/40 cursor-pointer transition-colors"
              >
                <div className="text-xs">
                  <div className="font-black text-slate-900">
                    Subir Varios Archivos a la Vez (Arrastra o Selecciona Múltiples)
                  </div>
                  <div className="text-[10.5px] text-slate-600">
                    Clasifica automáticamente BL, Factura, Packing List, Debit Note, Cartas y Pedimento por nombre de archivo.
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#6a9a04] text-white text-xs font-extrabold shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingSlot ? 'Subiendo...' : 'Seleccionar Varios'}</span>
                </span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.xml,.zip"
                  disabled={Boolean(uploadingSlot)}
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      handleBulkUploadVaultDocs(e.target.files);
                    }
                    e.target.value = '';
                  }}
                />
              </label>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {REQUIRED_DOCUMENT_SLOTS.map((slot) => {
                  const uploadedDocs = currentPoDocs.filter((d) => d.file_type === slot.type);
                  return (
                    <div
                      key={slot.type}
                      className="p-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/80 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                            {slot.actorLabel}
                          </span>
                          <span className="font-bold text-slate-900">{slot.label}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 block">
                          {slot.legalBasis}
                        </span>
                        {uploadedDocs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {uploadedDocs.map((doc) => (
                              <span
                                key={doc.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleViewDocument(doc.storage_path)}
                                  className="inline-flex items-center gap-1 bg-transparent border-none text-emerald-800 font-bold cursor-pointer p-0 hover:underline"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span className="truncate max-w-[165px]">{doc.file_name}</span>
                                </button>
                                {['bl', 'debit_note', 'invoice', 'packing_list'].includes(
                                  slot.type
                                ) && (
                                  <button
                                    type="button"
                                    onClick={() => handleReparseVaultDoc(doc)}
                                    disabled={uploadingSlot === slot.type}
                                    title="Leer este documento y auto-llenar campos del ambiente"
                                    className="px-1.5 py-0.2 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[9px] font-extrabold border-none cursor-pointer"
                                  >
                                    ⚡ Auto-llenar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteVaultDoc(doc)}
                                  title="Eliminar archivo"
                                  className="text-rose-500 hover:text-rose-700 bg-transparent border-none cursor-pointer font-black px-0.5"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:border-[#6a9a04] text-[11px] font-bold text-slate-700 cursor-pointer shrink-0">
                        <Upload className="w-3 h-3" />
                        <span>
                          {uploadingSlot === slot.type
                            ? 'Subiendo...'
                            : uploadedDocs.length > 0
                            ? '+ Archivo(s)'
                            : 'Subir'}
                        </span>
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.xml,.zip"
                          disabled={uploadingSlot === slot.type}
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length === 1) {
                              handleUploadSlotDocument(files[0], slot.type);
                            } else if (files.length > 1) {
                              (async () => {
                                for (const f of files) {
                                  await handleUploadSlotDocument(f, slot.type);
                                }
                              })();
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* SUBPESTAÑA 5: CARTAS ADUANALES EN HOJA MEMBRETADA Y FIRMADA */}
          {activeDetailTab === 'cartas' && (
            <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                    Formatos Oficiales en Hoja Membretada · PDF Firmado Automáticamente
                  </span>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 m-0">
                    Cartas Aduanales (Regla 3.1.8 · No Previo · Aclaratoria)
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDownloadLetterPdf}
                    disabled={exportingLetterPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[11px] font-extrabold border-none cursor-pointer shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exportingLetterPdf ? 'Generando PDF...' : 'Descargar PDF Firmado'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(generatedLetter);
                      setCopiedLetter(true);
                      setTimeout(() => setCopiedLetter(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#6a9a04] text-white text-[11px] font-bold border-none cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedLetter ? '✓ Copiada' : 'Copiar'}</span>
                  </button>
                </div>
              </div>

              {/* Tabs de las 3 Cartas */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'carta_318', label: 'Carta Regla 3.1.8 RGCE' },
                  { id: 'no_previo', label: 'Carta de No Previo' },
                  {
                    id: 'aclaratoria',
                    label: needsClarificationLetter
                      ? 'Carta Aclaratoria (Aplica: Mesas)'
                      : 'Carta Aclaratoria (Solo Mesas)',
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveLetterType(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                      activeLetterType === tab.id
                        ? 'bg-violet-700 text-white border-violet-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Controles rápidos dinámicos por operación: Aduana, Agente Aduanal, Alcance y PO */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">
                    Aduana y Titular
                  </label>
                  <select
                    value={letterModel.customsOffice.code}
                    onChange={(e) => {
                      const code = e.target.value;
                      const found = (normalizedImporter.customsOffices || []).find(
                        (o) => o.code === code
                      );
                      const matchedBroker = (normalizedImporter.customsBrokers || []).find((b) => {
                        const ag = String(b.agency || '').toLowerCase();
                        if (code === '510') {
                          return ag.includes('lazaro') || ag.includes('lázaro') || String(b.patent) === '3772';
                        }
                        if (code === '160') {
                          return ag.includes('manzanillo') || String(b.patent) === '3904';
                        }
                        return false;
                      });
                      updateAmbienteDirty((prev) => {
                        const prevClAll = prev.clearanceByScope?.ALL || {};
                        const nextTerminalId =
                          code === '510' && !String(prevClAll.terminalId || '').includes('lzc')
                            ? 'apm_lzc'
                            : code === '160' && String(prevClAll.terminalId || '').includes('lzc')
                            ? 'contecon_mzo'
                            : prevClAll.terminalId;
                        return {
                          ...prev,
                          customsOfficeCode: code,
                          customsOffice: found?.label || prev.customsOffice,
                          ...(matchedBroker
                            ? {
                                brokerPatent: matchedBroker.patent,
                                brokerName: matchedBroker.name,
                              }
                            : {}),
                          ...(nextTerminalId !== prevClAll.terminalId
                            ? {
                                clearanceByScope: {
                                  ...(prev.clearanceByScope || {}),
                                  ALL: { ...prevClAll, terminalId: nextTerminalId },
                                },
                              }
                            : {}),
                        };
                      });
                    }}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold text-[11px]"
                  >
                    {(normalizedImporter.customsOffices || []).map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">
                    Agente Aduanal (No Previo)
                  </label>
                  <select
                    value={letterModel.broker.patent}
                    onChange={(e) => {
                      const pat = e.target.value;
                      const found = (normalizedImporter.customsBrokers || []).find(
                        (b) => b.patent === pat
                      );
                      updateAmbienteDirty((prev) => ({
                        ...prev,
                        brokerPatent: pat,
                        brokerName: found?.name || prev.brokerName,
                      }));
                    }}
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold text-[11px]"
                  >
                    {(normalizedImporter.customsBrokers || []).map((b) => (
                      <option key={b.patent} value={b.patent}>
                        A.A. {b.name} (Pat. {b.patent})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase">
                    Alcance y PO
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Alcance de la carta"
                      value={letterDispatchScope}
                      onChange={(e) => setLetterDispatchScope(e.target.value)}
                      className="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold"
                    >
                      <option value="ALL">Embarque Completo</option>
                      {dispatches.map((d) => (
                        <option key={d.dispatchCode} value={d.dispatchCode}>
                          Despacho {d.dispatchCode}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={ambiente.includePoInLetters !== false}
                        onChange={(e) => setAmbField('includePoInLetters', e.target.checked)}
                      />
                      <span>PO</span>
                    </label>
                  </div>
                </div>

                {activeLetterType === 'no_previo' && (
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase">
                      Descripción General en Tabla de No Previo
                    </label>
                    <input
                      type="text"
                      placeholder={letterModel.noPrevioRows[0]?.descripcion}
                      value={ambiente.letterMerchandiseDescription || ''}
                      onChange={(e) => setAmbField('letterMerchandiseDescription', e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                    />
                  </div>
                )}

                {activeLetterType === 'aclaratoria' && (
                  <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Fracción</label>
                      <input
                        type="text"
                        value={ambiente.clarificationFraction || '94037003.00'}
                        onChange={(e) => setAmbField('clarificationFraction', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Descripción</label>
                      <input
                        type="text"
                        value={ambiente.clarificationDescription || 'MESA PLEGABLE DE PLASTICO'}
                        onChange={(e) => setAmbField('clarificationDescription', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Uso del producto</label>
                      <input
                        type="text"
                        value={ambiente.clarificationUse || 'Venta al Público'}
                        onChange={(e) => setAmbField('clarificationUse', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              {!normalizedImporter.signatureDataUrl && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold flex items-center justify-between gap-2">
                  <span>
                    <PenTool className="w-3.5 h-3.5 inline mr-1" />
                    Aviso: Aún no has cargado tu <strong>firma digitalizada</strong> ni hoja membretada. Puedes configurarlo en la pestaña <strong>3. Perfil del Importador</strong>.
                  </span>
                  {onOpenImporterSettings && (
                    <button
                      type="button"
                      onClick={onOpenImporterSettings}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold border-none cursor-pointer shrink-0"
                    >
                      Ir a Perfil del Importador →
                    </button>
                  )}
                </div>
              )}

              {/* Vista Previa Real en Hoja Membretada bajo demanda (colapsada por defecto para reducir ruido visual) */}
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => setShowLetterPreview((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-slate-100/80 hover:bg-slate-100 text-xs font-extrabold text-slate-800 border-none cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {showLetterPreview ? (
                      <EyeOff className="w-3.5 h-3.5 text-violet-700" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 text-violet-700" />
                    )}
                    <span>
                      {showLetterPreview
                        ? 'Ocultar vista previa en hoja membretada'
                        : 'Ver vista previa en hoja membretada (Carta 1:1 con PDF)'}
                    </span>
                  </span>
                  {showLetterPreview ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                {showLetterPreview && (
                  <div className="p-3 bg-white border-t border-slate-200 max-w-2xl mx-auto">
                    <CustomsLetterSheetPreview
                      letterModel={letterModel}
                      generatedLetter={generatedLetter}
                      activeLetterType={activeLetterType}
                      normalizedImporter={normalizedImporter}
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Barra fija inferior de Auto-Guardado y Guardar siempre visible */}
          <div className="sticky bottom-3 z-30 bg-slate-900/95 backdrop-blur-sm text-white border border-slate-700 rounded-2xl px-4 py-2.5 shadow-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-mono font-black text-[#a3e635]">
                {ambiente.operationNumber ? `${ambiente.operationNumber} · ` : ''}
                {selectedPO.po_number}
              </span>
              <span className="text-slate-300">·</span>
              {saving ? (
                <span className="text-amber-300 font-bold">Guardando cambios automáticamente...</span>
              ) : isDirty ? (
                <span className="text-amber-300 font-bold">● Cambios pendientes (auto-guardando en 1s)...</span>
              ) : (
                <span className="text-emerald-300 font-bold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {lastSavedAt
                    ? `Guardado (${lastSavedAt})`
                    : 'Auto-guardado activo · Todo al día'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (isDirty) await handleSaveAmbiente(true);
                  setSubView('tower');
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-600 cursor-pointer"
              >
                ← Torre de Control
              </button>
              <button
                type="button"
                onClick={handleHeaderReportToBroker}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-xs font-extrabold border-none cursor-pointer shadow-sm"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Reportar al AA</span>
              </button>
              <button
                type="button"
                onClick={() => handleSaveAmbiente(false)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8503] text-white text-xs font-black border-none cursor-pointer shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Guardando...' : 'Guardar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </>
      )}

      {/* Selector rápido de Despacho cuando hay múltiples despachos (-00, -01) al usar Reportar al AA / Cotizador */}
      {selectedPO && dispatchPickerAction && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDispatchPickerAction(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-lg w-full p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                  Múltiples Despachos en {ambiente.operationNumber || selectedPO.po_number}
                </span>
                <h3 className="text-base font-black text-slate-900 m-0">
                  {dispatchPickerAction === 'broker'
                    ? 'Selecciona el despacho para Reportar al AA'
                    : 'Selecciona el despacho para abrir en Cotizador / Glosa'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDispatchPickerAction(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 bg-transparent border-none cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {effectiveDispatches.map((dsp) => (
                <button
                  key={dsp.dispatchCode}
                  type="button"
                  onClick={() => {
                    const action = dispatchPickerAction;
                    setDispatchPickerAction(null);
                    if (action === 'broker') {
                      setBrokerModalDispatch(dsp);
                    } else {
                      onSendDispatchToQuoter?.({
                        po: selectedPO,
                        supplier: selectedSupplier,
                        ambiente,
                        dispatch: dsp,
                        poItems: effectiveShipmentItems,
                      });
                    }
                  }}
                  className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-violet-400 hover:bg-violet-50/70 bg-slate-50/60 transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-xs text-slate-900">
                        Despacho{' '}
                        {String(ambiente.customsBrokerRef || selectedPO.po_number || '').replace(
                          /-\d{2}$/,
                          ''
                        )}
                        {dsp.dispatchCode}
                      </span>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white border border-violet-200 text-violet-800">
                        {dsp.containerListStr || 'Sin contenedores asignados'}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-600 m-0">
                      {dsp.totalPackages.toLocaleString('es-MX')} bultos ·{' '}
                      {dsp.totalGrossWeightKg.toLocaleString('es-MX')} kg · Flete USD $
                      {dsp.allocatedOceanPureUsd.toLocaleString('es-MX')}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-violet-700 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Bloque B: Reportar Paquete de Despacho a Agente Aduanal (Outlook .eml + Resend) */}
      {selectedPO && (
        <SendBrokerPackageModal
          isOpen={Boolean(brokerModalDispatch)}
          onClose={() => setBrokerModalDispatch(null)}
          po={selectedPO}
          supplier={selectedSupplier}
          ambiente={ambiente}
          dispatch={brokerModalDispatch}
          allDispatches={dispatches}
          vaultDocuments={currentPoDocs}
          poItems={effectiveShipmentItems}
          importerProfile={normalizedImporter}
          needsClarificationLetter={needsClarificationLetter}
          onOpenImporterSettings={onOpenImporterSettings}
          onRecordDispatched={(entry) => {
            updateAmbienteDirty((prev) => ({
              ...prev,
              clearance: {
                ...(prev.clearance || {}),
                brokerReportedDate: prev.clearance?.brokerReportedDate || entry.date,
              },
              brokerDispatchHistory: [entry, ...(prev.brokerDispatchHistory || [])].slice(0, 20),
            }));
            showToast('Fecha de "Reporte a Agente Aduanal" y bitácora registradas automáticamente.');
          }}
        />
      )}

    </div>
  );
}
