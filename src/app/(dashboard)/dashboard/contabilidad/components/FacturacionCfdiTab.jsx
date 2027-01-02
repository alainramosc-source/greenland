'use client';
import SourceRecords,{recordSource} from './SourceRecords';
import CardSettlement from './CardSettlement';
import LabCardTicket from './LabCardTicket';
import GlobalPosTest from './GlobalPosTest';
import AuditoriaProductosFiscalesView from './AuditoriaProductosFiscalesView';
import ClientesFiscalesDirectorioPanel from './ClientesFiscalesDirectorioPanel';
import CfdiCancelacionModal from './CfdiCancelacionModal';
import ComplementosPpdView from './ComplementosPpdView';
import {fetchAllCustomsOpeningPages} from '@/lib/customs-opening-view.mjs';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  ExternalLink,
  Eye,
  FileCheck2,
  FileCode2,
  FileMinus2,
  FilePlus2,
  FileText,
  FlaskConical,
  Hash,
  History,
  Layers,
  Link2,
  Lock,
  Package,
  Plus,
  Receipt,
  Search,
  Store,
  Trash2,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import PedimentoAllocationPicker from '@/components/customs/PedimentoAllocationPicker';
import FacturacionRemisionesView from './FacturacionRemisionesView';
import FacturacionCanalesView from './FacturacionCanalesView';
import FacturacionProductosView from './FacturacionProductosView';
import { formatSatPedimento } from '@/lib/accounting-customs.mjs';
import {
  CFDI_PAGE_SIZE,
  CFDI_TYPES,
  CFDI_PAYMENT_METHODS,
  CFDI_PAYMENT_FORMS,
  POS_ALLOWED_PAYMENT_FORMS,
  CFDI_USES,
  CFDI_TAX_REGIMES,
  CFDI_TAX_OBJECTS,
  CFDI_STATUS_META,
  validateCfdiClient,
  validateCfdiSeries,
  normalizeBillingProductRow,
  normalizeBillingClientRow,
  normalizeBillingSeriesRow,
  normalizeServerCustomsPool,
  buildBillingClientSaveRow,
  buildBillingSeriesSaveRow,
  attachCustomsToBillingPrepareSources,
  generateBillingRequestId,
  validateTestIssueEligibility,
  buildTestIssueBody,
  savePendingTestIssue,
  loadPendingTestIssue,
  clearPendingTestIssue,
  autoDistributePedimentosFifo,
  resolveSinglePedimentoAutoAssign,
  validatePedimentoAllocations,
  computeRemainingPoolsForLine,
  buildDraftLinesFromRemisiones,
  buildFacturapiDraftPayload,
  summarizeCfdiHistory,
  normalizeServerBillingOrigin,
  createSyntheticCfdiPreviewData,
  createSyntheticBillingCenterData,
} from '@/lib/accounting-cfdi.mjs';

const fmtMoney = (val, currency = 'MXN') => {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '—';
  return `${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
};

const fmtInt = (val) => {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-MX', { maximumFractionDigits: 0 });
};

function buildInitialLineFromProduct(product, availablePoolsBySku, quantity = 100) {
  const skuKey = String(product.sku || '').toUpperCase();
  const pools = availablePoolsBySku[skuKey] || [];
  let allocationsById = {};
  let autoAssignedSingle = false;
  let allocationMode = 'mixed';

  if (product.requires_pedimento) {
    const single = resolveSinglePedimentoAutoAssign(pools, quantity);
    if (single.autoAssigned) {
      allocationsById = { [String(single.allocations[0].pool_id)]: quantity };
      autoAssignedSingle = true;
      allocationMode = 'auto';
    } else {
      const fifo = autoDistributePedimentosFifo(pools, quantity);
      allocationsById = fifo.allocationsById;
      allocationMode = 'mixed';
    }
  }

  return {
    id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sku: product.sku,
    description: product.description,
    product_key: product.product_key,
    unit_key: product.unit_key,
    unit_label: product.unit_label || 'PZA',
    quantity,
    unit_price: product.unit_price,
    discount: 0,
    tax_object: product.tax_object || '02',
    iva_rate: product.iva_rate ?? 0.16,
    ret_iva_rate: 0,
    ret_isr_rate: 0,
    requires_pedimento: Boolean(product.requires_pedimento),
    allocationsById,
    allocationMode,
    autoAssignedSingle,
    inheritedAllocations: null,
    sourceRemisionFolio: '',
  };
}

const EMPTY_OBJECT = {};
const EMPTY_ARRAY = [];

export default function FacturacionCfdiTab({
  organization = null,
  actorId,
  portalLab=false,
  canCapture = false,
  canApprove = false,
  warehousesById = EMPTY_OBJECT,
  activeDistributors = EMPTY_ARRAY,
  onSetBillingBoundary = null,
  onLoadBillingOrders = null,
  onLoadBillingOrderDetail = null,
  onPrepareBillingRequest = null,
  onLoadBillingCatalog = null,
  onLoadAllBillingCatalogProducts = null,
  onSaveBillingCatalog = null,
  onLoadBillingProfileHint = null,
  onLoadBillingCustomsOptions = null,
  onIssueTestCfdi = null,
  onDownloadTestCfdiFile = null,
}) {
  const seed = useMemo(() => createSyntheticCfdiPreviewData(), []);
  const billingCenter = useMemo(() => createSyntheticBillingCenterData(), []);

  const [subView, setSubView] = useState('nueva'); // 'remisiones' | 'mostrador' | 'pro' | 'nueva' | 'historial' | 'complementos' | 'notas_credito' | 'productos' | 'clientes' | 'series'
  const [cancelTarget,setCancelTarget]=useState(null);
  const [clients, setClients] = useState(() => seed.clients);
  const [seriesList, setSeriesList] = useState(() => seed.series);
  const [historyRevision,refreshHistory]=useState(0);
  const [history, setHistory] = useState(()=>portalLab?[]:seed.history);
  useEffect(()=>{
    if(!portalLab)return;
    let active=true;
    (async()=>{
      const {createClient}=await import('@/utils/supabase/client');
      let cursor=null; const rows=[];
      do{
        const {data,error}=await createClient().rpc('lab_history',{p_after:cursor});
        if(error||!active)return;
        rows.push(...data.items);cursor=data.next_cursor;
      }while(cursor);
      setHistory(rows.map(row=>({...row,id:row.request_id,environment:"test"})));
    })();
    return ()=>{active=false};
  },[portalLab,historyRevision,actorId]);
  const [products] = useState(() => seed.products);
  const [availablePoolsBySku] = useState(() => seed.availablePoolsBySku);
  const [draftOriginMeta, setDraftOriginMeta] = useState(null); // { channel, folios, commercialClients, mode, sources, globalInfo }

  // Live Contract 02 billing_orders / billing_order state (gracefully falls back to synthetic when RPC is local-only)
  const [billingRpcPending, setBillingRpcPending] = useState(false);
  const [serverRemisiones, setServerRemisiones] = useState(null);
  const [serverRemSummary, setServerRemSummary] = useState(null);
  const [serverRemCursors, setServerRemCursors] = useState([null]);
  const [serverRemNextCursor, setServerRemNextCursor] = useState(null);
  const [serverRemSnapshot, setServerRemSnapshot] = useState(null);
  const [serverRemFilters, setServerRemFilters] = useState({});
  const [serverRemLoading, setServerRemLoading] = useState(false);
  const [serverRemNotice, setServerRemNotice] = useState(null);

  const [serverPosTickets, setServerPosTickets] = useState(null);
  const [serverPosSummary, setServerPosSummary] = useState(null);
  const [serverPosCursors, setServerPosCursors] = useState([null]);
  const [serverPosNextCursor, setServerPosNextCursor] = useState(null);
  const [serverPosSnapshot, setServerPosSnapshot] = useState(null);
  const [serverPosLoading, setServerPosLoading] = useState(false);
  const [serverPosNotice, setServerPosNotice] = useState(null);
  const [expandedGlobalHistoryId, setExpandedGlobalHistoryId] = useState(null);
  const [highlightedPosTicketFolio, setHighlightedPosTicketFolio] = useState('');

  const fetchServerChannelPage = useCallback(
    async (sourceType, after = null, expectedSnapshot = null, extraFilters = null) => {
      if (!onLoadBillingOrders) return;
      const isPos = sourceType === 'pos';
      const activeExtra = extraFilters !== null ? extraFilters : isPos ? {} : serverRemFilters;
      if (isPos) {
        setServerPosLoading(true);
        setServerPosNotice(null);
      } else {
        setServerRemLoading(true);
        setServerRemNotice(null);
      }
      try {
        const res = await onLoadBillingOrders({
          filters: { ...activeExtra, source_type: sourceType },
          after,
          limit: CFDI_PAGE_SIZE,
        });
        if (res.rpcMissing) {
          setBillingRpcPending(true);
          return;
        }
        if (!res.ok) {
          const msg = res.error || 'No se pudo consultar la bandeja de facturación.';
          if (isPos) setServerPosNotice(msg);
          else setServerRemNotice(msg);
          return;
        }
        setBillingRpcPending(false);
        const data = res.data || {};
        // Contract 02: if snapshot changed mid-pagination, restart cleanly from page 1
        if (after && expectedSnapshot && data.snapshot && data.snapshot !== expectedSnapshot) {
          const notice = 'El corte cambió durante la paginación; se reinició a la página 1 para mantener consistencia.';
          if (isPos) {
            setServerPosCursors([null]);
            setServerPosNotice(notice);
          } else {
            setServerRemCursors([null]);
            setServerRemNotice(notice);
          }
          await fetchServerChannelPage(sourceType, null, null, activeExtra);
          return;
        }
        const normalized = (Array.isArray(data.items) ? data.items : []).map((row) =>
          normalizeServerBillingOrigin(row, warehousesById)
        );
        if (isPos) {
          setServerPosTickets(normalized);
          setServerPosSummary(data.summary || null);
          setServerPosNextCursor(data.next_cursor || null);
          setServerPosSnapshot(data.snapshot || null);
        } else {
          setServerRemisiones(normalized);
          setServerRemSummary(data.summary || null);
          setServerRemNextCursor(data.next_cursor || null);
          setServerRemSnapshot(data.snapshot || null);
        }
      } finally {
        if (isPos) setServerPosLoading(false);
        else setServerRemLoading(false);
      }
    },
    [onLoadBillingOrders, warehousesById, serverRemFilters]
  );

  useEffect(() => {
    if (!onLoadBillingOrders || billingRpcPending) return;
    if (subView === 'remisiones' && serverRemisiones === null && !serverRemLoading) {
      fetchServerChannelPage('order', null, null);
    } else if (subView === 'mostrador' && serverPosTickets === null && !serverPosLoading) {
      fetchServerChannelPage('pos', null, null);
    }
  }, [subView, onLoadBillingOrders, billingRpcPending, serverRemisiones, serverRemLoading, serverPosTickets, serverPosLoading, fetchServerChannelPage]);

  const handleLoadServerOrderDetail = useCallback(
    async (sourceType, sourceId) => {
      if (!onLoadBillingOrderDetail) return null;
      const res = await onLoadBillingOrderDetail(sourceType, sourceId);
      if (!res.ok || !res.data) return null;
      const detailed = normalizeServerBillingOrigin(res.data, warehousesById);
      if (sourceType === 'pos') {
        setServerPosTickets((prev) =>
          Array.isArray(prev) ? prev.map((t) => (t.source_id === sourceId ? detailed : t)) : prev
        );
      } else {
        setServerRemisiones((prev) =>
          Array.isArray(prev) ? prev.map((r) => (r.source_id === sourceId ? detailed : r)) : prev
        );
      }
      return detailed;
    },
    [onLoadBillingOrderDetail, warehousesById]
  );

  const handleSetBoundaryAndReload = useCallback(
    async (day) => {
      if (!onSetBillingBoundary) return { ok: false, error: 'RPC no conectada.' };
      const res = await onSetBillingBoundary(day);
      if (res.ok) {
        setServerRemCursors([null]);
        setServerPosCursors([null]);
        setServerRemisiones(null);
        setServerPosTickets(null);
        await fetchServerChannelPage('order', null, null);
      }
      return res;
    },
    [onSetBillingBoundary, fetchServerChannelPage]
  );

  // Invoice draft state
  const [selectedClientId, setSelectedClientId] = useState(() => seed.clients[1]?.id || seed.clients[0]?.id || '');
  const [selectedSeriesId, setSelectedSeriesId] = useState(() => seed.series[0]?.id || '');
  const [paymentMethod, setPaymentMethod] = useState('PUE');
  const [paymentForm, setPaymentForm] = useState('03');
  const [cfdiUse, setCfdiUse] = useState(() => seed.clients[1]?.default_use || 'G01');
  const [currency, setCurrency] = useState('MXN');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [lines, setLines] = useState(()=>portalLab?[]:[buildInitialLineFromProduct(seed.products[0],seed.availablePoolsBySku,100),buildInitialLineFromProduct(seed.products[1],seed.availablePoolsBySku,25)]);

  // Modal states
  const [pickerLineId, setPickerLineId] = useState(null);
  const [serverCustomsByProductId, setServerCustomsByProductId] = useState({});
  const [prepareBusy, setPrepareBusy] = useState(false);
  const [pendingPrepare, setPendingPrepare] = useState(null); // { requestId, payload, uncertain, error, result }
  // Entrega 05: Facturapi TEST issuance state (zero auto-send; persists exact body before dispatch)
  const [confirmTestIssue, setConfirmTestIssue] = useState(false);
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueState, setIssueState] = useState(null); // { status: 'uncertain'|'issued'|'error'|'disabled'|'conflict', body, receipt, error }
  const issueScope = actorId ? ':' + actorId + ':' + (organization?.company || '') : '';
  const [recoveredIssue, setRecoveredIssue] = useState(null); // persisted uncertain attempt recovered from storage
  const [downloadBusyKey, setDownloadBusyKey] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    if (!canCapture || !onIssueTestCfdi) return;
    const saved = loadPendingTestIssue(issueScope);
    if (saved?.body?.request_id) {
      setRecoveredIssue(saved);
    }
  }, [canCapture, onIssueTestCfdi, issueScope]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  async function downloadTestPdf() {
    if (pdfBusy || !canCapture || !draftEvaluation.valid) return;
    setPdfError('');
    if (!seed.clients.some(c=>c.id===selectedClientId) ||
        !seed.series.some(s=>s.id===selectedSeriesId&&s.type==='I') ||
        lines.some(l=>l.inheritedAllocations || !seed.products.some(p=>p.sku===l.sku&&p.description===l.description))) {
      setPdfError('El PDF externo admite solo clientes y productos de demostración con su descripción original, serie de ingreso y sin remisiones.');
      return;
    }
    setPdfBusy(true);
    try {
      const response=await fetch('/api/contabilidad/facturapi/test/pdf',{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({clientId:selectedClientId,seriesId:selectedSeriesId,
          payment_method:paymentMethod,payment_form:paymentForm,use:cfdiUse,
          currency,exchange_rate:Number(exchangeRate),
          lines:lines.map(({sku,quantity,unit_price,discount,tax_object,iva_rate,ret_iva_rate,ret_isr_rate,allocationsById})=>
            ({sku,quantity,unit_price,discount,tax_object,iva_rate,ret_iva_rate,ret_isr_rate,allocationsById}))})
      });
      if(!response.ok){
        let result=null;
        try { result=await response.json(); } catch { result=null; }
        setPdfError(result?.error || 'No se pudo generar la vista previa.');
        return;
      }
      const ctype=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if(ctype!=='application/pdf') throw Error();
      const url=URL.createObjectURL(await response.blob());
      const a=document.createElement('a');
      a.href=url;
      a.download='CFDI-TEST-sin-timbrar.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    } catch {setPdfError('No se pudo descargar el PDF de prueba.');}
    finally {setPdfBusy(false);}
  }

  // Client form state (supports both persistent billing_catalog and local demo fallback)
  const [catalogRpcPending, setCatalogRpcPending] = useState(false);
  const [serverClientsMode, setServerClientsMode] = useState(false);
  const [serverClientsAttempted, setServerClientsAttempted] = useState(false);
  const [serverClientsLoading, setServerClientsLoading] = useState(false);
  const [serverClientsTotal, setServerClientsTotal] = useState(null);
  const [serverClientsCursors, setServerClientsCursors] = useState([null]);
  const [serverClientsNextCursor, setServerClientsNextCursor] = useState(null);
  const [editingClient, setEditingClient] = useState(null);
  const [clientSaving, setClientSaving] = useState(false);
  const [clientNotice, setClientNotice] = useState(null);
  const [hintLoadingId, setHintLoadingId] = useState(null);
  const [clientForm, setClientForm] = useState({
    id: '',
    profile_id: '',
    revision: 0,
    tax_id: '',
    legal_name: '',
    tax_system: '601',
    zip: '',
    default_use: 'G01',
    email: '',
  });
  const [clientError, setClientError] = useState(null);
  const [clientSearch, setClientSearch] = useState('');

  // Series form state (supports persistent billing_catalog + immutable series/kind on edit)
  const [serverSeriesMode, setServerSeriesMode] = useState(false);
  const [serverSeriesAttempted, setServerSeriesAttempted] = useState(false);
  const [serverSeriesLoading, setServerSeriesLoading] = useState(false);
  const [serverSeriesTotal, setServerSeriesTotal] = useState(null);
  const [serverSeriesCursors, setServerSeriesCursors] = useState([null]);
  const [serverSeriesNextCursor, setServerSeriesNextCursor] = useState(null);
  const [editingSeries, setEditingSeries] = useState(null);
  const [seriesSaving, setSeriesSaving] = useState(false);
  const [seriesNotice, setSeriesNotice] = useState(null);
  const [seriesForm, setSeriesForm] = useState({
    id: '',
    revision: 0,
    series: '',
    type: 'I',
    next_folio: '1',
    expedition_zip: '',
    label: '',
    active: true,
  });
  const [seriesError, setSeriesError] = useState(null);

  const fetchServerClientsPage = useCallback(
    async ({ after = null, search = '' } = {}) => {
      if (!onLoadBillingCatalog) return;
      setServerClientsLoading(true);
      setClientError(null);
      try {
        const res = await onLoadBillingCatalog({
          kind: 'clients',
          filters: { search },
          after,
          limit: CFDI_PAGE_SIZE,
        });
        if (res.rpcMissing) {
          setCatalogRpcPending(true);
          setServerClientsMode(false);
          return;
        }
        if (!res.ok) {
          setClientError(res.error || 'No se pudo cargar el catálogo de clientes fiscales.');
          return;
        }
        setCatalogRpcPending(false);
        setServerClientsMode(true);
        const data = res.data || {};
        const items = Array.isArray(data.items) ? data.items.map(normalizeBillingClientRow) : [];
        setClients(items);
        setSelectedClientId((prev) => {
          if (items.some((c) => c.id === prev)) return prev;
          return prev && prev.startsWith('cli-demo-') ? '' : prev;
        });
        setServerClientsTotal(Number(data.total_count ?? items.length));
        setServerClientsNextCursor(data.next_cursor || null);
      } finally {
        setServerClientsLoading(false);
      }
    },
    [onLoadBillingCatalog]
  );

  const fetchServerSeriesPage = useCallback(
    async ({ after = null } = {}) => {
      if (!onLoadBillingCatalog) return;
      setServerSeriesLoading(true);
      setSeriesError(null);
      try {
        const res = await onLoadBillingCatalog({
          kind: 'series',
          filters: {},
          after,
          limit: CFDI_PAGE_SIZE,
        });
        if (res.rpcMissing) {
          setCatalogRpcPending(true);
          setServerSeriesMode(false);
          return;
        }
        if (!res.ok) {
          setSeriesError(res.error || 'No se pudo cargar el catálogo de series y folios.');
          return;
        }
        setCatalogRpcPending(false);
        setServerSeriesMode(true);
        const data = res.data || {};
        const items = Array.isArray(data.items) ? data.items.map(normalizeBillingSeriesRow) : [];
        setSeriesList(items);
        setSelectedSeriesId((prev) => {
          if (items.some((s) => s.id === prev)) return prev;
          const activeI = items.find((s) => s.active !== false && s.type === 'I');
          return activeI?.id || items[0]?.id || '';
        });
        setServerSeriesTotal(Number(data.total_count ?? items.length));
        setServerSeriesNextCursor(data.next_cursor || null);
      } finally {
        setServerSeriesLoading(false);
      }
    },
    [onLoadBillingCatalog]
  );

  // Entrega 06: preload persistent clients & series once so Nueva Factura dropdowns always show real DB records
  useEffect(() => {
    if (!onLoadBillingCatalog || catalogRpcPending) return;
    if (!serverClientsAttempted && !serverClientsLoading) {
      setServerClientsAttempted(true);
      fetchServerClientsPage({ after: null, search: '' });
    }
    if (!serverSeriesAttempted && !serverSeriesLoading) {
      setServerSeriesAttempted(true);
      fetchServerSeriesPage({ after: null });
    }
  }, [
    onLoadBillingCatalog,
    catalogRpcPending,
    serverClientsAttempted,
    serverClientsLoading,
    serverSeriesAttempted,
    serverSeriesLoading,
    fetchServerClientsPage,
    fetchServerSeriesPage,
  ]);

  // History filters & pagination (50/page)
  const [histSearch, setHistSearch] = useState('');
  const [histStatus, setHistStatus] = useState('ALL');
  const [histType, setHistType] = useState('ALL');
  const [histPage, setHistPage] = useState(1);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const activeSeries = useMemo(() => seriesList.filter((s) => s.active !== false), [seriesList]);
  const selectedSeries = useMemo(
    () => seriesList.find((s) => s.id === selectedSeriesId) || activeSeries[0] || null,
    [seriesList, activeSeries, selectedSeriesId]
  );

  // Merge server-fetched pools with synthetic demo pools for cross-line shared availability checks
  const effectiveAvailablePoolsBySku = useMemo(() => {
    const merged = { ...availablePoolsBySku };
    for (const line of lines) {
      if (!line.product_id) continue;
      const st = serverCustomsByProductId[line.product_id];
      if (st && st.loaded && !st.rpcMissing && !st.error) {
        merged[String(line.sku || '').toUpperCase()] = st.items;
      }
    }
    return merged;
  }, [availablePoolsBySku, lines, serverCustomsByProductId]);

  const draftEvaluation = useMemo(
    () =>
      buildFacturapiDraftPayload({
        client: selectedClient,
        series: selectedSeries,
        payment_method: paymentMethod,
        payment_form: paymentForm,
        use: cfdiUse,
        currency,
        exchange_rate: Number(exchangeRate || 1),
        lines,
        availablePoolsBySku: effectiveAvailablePoolsBySku,
      }),
    [selectedClient, selectedSeries, paymentMethod, paymentForm, cfdiUse, currency, exchangeRate, lines, effectiveAvailablePoolsBySku]
  );

  const pickerLine = useMemo(() => lines.find((l) => l.id === pickerLineId) || null, [lines, pickerLineId]);

  // Entrega 04: lazy paginated billing_customs_options loader per product_id
  const fetchCustomsOptionsPage = useCallback(
    async (productId, after = '0', append = false) => {
      if (!onLoadBillingCustomsOptions || !productId) return;
      setServerCustomsByProductId((prev) => ({
        ...prev,
        [productId]: {
          items: append ? prev[productId]?.items || [] : [],
          available: prev[productId]?.available ?? 0,
          nextCursor: prev[productId]?.nextCursor ?? null,
          loading: true,
          error: null,
          rpcMissing: false,
        },
      }));
      const res = await onLoadBillingCustomsOptions({
        productId,
        after: after || '0',
        limit: CFDI_PAGE_SIZE,
      });
      setServerCustomsByProductId((prev) => {
        const existing = append ? prev[productId]?.items || [] : [];
        const incoming = (res.items || []).map(normalizeServerCustomsPool);
        const byId = new Map(existing.map((p) => [String(p.id), p]));
        for (const p of incoming) byId.set(String(p.id), p);
        return {
          ...prev,
          [productId]: {
            items: Array.from(byId.values()),
            available: res.ok ? Number(res.available ?? 0) : prev[productId]?.available ?? 0,
            nextCursor: res.ok ? res.nextCursor ?? null : null,
            loading: false,
            error: res.ok ? null : res.error || 'No se pudieron consultar los pedimentos habilitados.',
            rpcMissing: Boolean(res.rpcMissing),
            loaded: true,
          },
        };
      });
    },
    [onLoadBillingCustomsOptions]
  );

  useEffect(() => {
    if (!pickerLine?.product_id || !onLoadBillingCustomsOptions) return;
    const state = serverCustomsByProductId[pickerLine.product_id];
    if (!state) {
      fetchCustomsOptionsPage(pickerLine.product_id, '0', false);
    }
  }, [pickerLine?.product_id, onLoadBillingCustomsOptions, serverCustomsByProductId, fetchCustomsOptionsPage]);

  const knownPoolsById = useMemo(() => {
    const out = {};
    for (const list of Object.values(effectiveAvailablePoolsBySku)) {
      for (const p of list || []) {
        out[String(p.id)] = p;
      }
    }
    return out;
  }, [effectiveAvailablePoolsBySku]);

  // Entrega 04: Idempotent TEST reservation preview via billing_prepare (NO PAC / NO stamping)
  const handlePrepareTestReservation = async (retryExisting = false) => {
    if (!onPrepareBillingRequest || !canCapture || prepareBusy) return;
    if (retryExisting && pendingPrepare?.payload) {
      setPrepareBusy(true);
      try {
        const res = await onPrepareBillingRequest({
          requestId: pendingPrepare.requestId,
          ...pendingPrepare.payload,
        });
        setPendingPrepare((prev) =>
          prev
            ? {
                ...prev,
                uncertain: Boolean(res.uncertain),
                error: res.ok ? null : res.error || 'No se pudo completar la reserva TEST.',
                result: res.ok ? res.data : null,
              }
            : null
        );
      } finally {
        setPrepareBusy(false);
      }
      return;
    }

    if (!draftOriginMeta?.sources?.length) return;
    if (!selectedClientId || !selectedSeriesId) {
      setPendingPrepare({
        requestId: null,
        payload: null,
        uncertain: false,
        error: 'Selecciona un receptor fiscal guardado y una serie de ingreso activa antes de preparar.',
        result: null,
      });
      return;
    }

    const missingSatLine = lines.find((ln) => !/^\d{8}$/.test(String(ln.product_key || '').trim()));
    if (missingSatLine) {
      setPendingPrepare({
        requestId: null,
        payload: null,
        uncertain: false,
        error: `Falta clave SAT válida (8 dígitos) para ${missingSatLine.sku || missingSatLine.description || 'un concepto'}. Configúrala en Productos Fiscales antes de preparar la reserva.`,
        result: null,
      });
      return;
    }

    const attached = attachCustomsToBillingPrepareSources(draftOriginMeta.sources, lines, knownPoolsById);
    if (!attached.valid) {
      setPendingPrepare({
        requestId: null,
        payload: null,
        uncertain: false,
        error: attached.errors[0] || 'Revisa el desglose documental de pedimentos.',
        result: null,
      });
      return;
    }

    const channel = draftOriginMeta.mode === 'global' ? 'global' : 'individual';
    const requestId = generateBillingRequestId();
    const payload = {
      channel,
      receiverId: selectedClientId,
      seriesId: selectedSeriesId,
      sources: attached.sources.map(({ order_id: _omit, ...rest }) => rest),
      globalInfo: channel === 'global' ? draftOriginMeta.globalInfo || null : null,
    };

    setPrepareBusy(true);
    try {
      const res = await onPrepareBillingRequest({ requestId, ...payload });
      setPendingPrepare({
        requestId,
        payload,
        uncertain: Boolean(res.uncertain),
        error: res.ok ? null : res.error || 'No se pudo reservar el origen facturable.',
        result: res.ok ? res.data : null,
      });
      if (res.ok) {
        setIssueState(null);
        setConfirmTestIssue(false);
        setDownloadError('');
      }
    } finally {
      setPrepareBusy(false);
    }
  };

  // Entrega 05: Eligibility check for Facturapi TEST individual issuance
  const testIssueEligibility = useMemo(() => {
    const reqId = pendingPrepare?.result?.request_id || pendingPrepare?.requestId || '';
    const ch = pendingPrepare?.payload?.channel || (draftOriginMeta?.mode === 'global' ? 'global' : 'individual');
    return validateTestIssueEligibility({
      requestId: reqId,
      channel: ch,
      client: selectedClient,
      series: selectedSeries,
      currency,
      payment_method: paymentMethod,
      payment_form: paymentMethod === 'PPD' ? '99' : paymentForm,
      use: cfdiUse,
      lines,
    });
  }, [pendingPrepare, draftOriginMeta, selectedClient, selectedSeries, currency, paymentMethod, paymentForm, cfdiUse, lines]);

  const draftLockedByReservation = Boolean(
    pendingPrepare?.result || issueState?.status === 'uncertain' || issueState?.status === 'issued'
  );

  const finalizeIssuedReceipt = useCallback(
    async (requestId, data, meta = {}) => {
      if (loadPendingTestIssue(issueScope)?.body?.request_id === requestId) clearPendingTestIssue(issueScope);
      setRecoveredIssue(null);
      const receipt = {
        request_id: requestId,
        uuid: data.uuid,
        series: data.series,
        folio: data.folio,
        test: true,
      };
      setIssueState({
        status: 'issued',
        body: meta.body || null,
        receipt,
        error: null,
      });
      // Append to local visible history with original request_id so XML/PDF buttons work from Historial too
      refreshHistory(v=>v+1);
      setHistory((prev) => {
        if (prev.some((h) => h.request_id === requestId || h.uuid === data.uuid)) return prev;
        return [
          {
            id: `cfdi-test-${requestId}`,
            request_id: requestId,
            series: data.series,
            folio: data.folio,
            type: 'I',
            uuid: data.uuid,
            issued_at: data.confirmed_at || new Date().toISOString(),
            customer_rfc: data.customer_rfc || '—',
            customer_name: data.customer_name || 'RECEPTOR TEST',
            currency: 'MXN',
            subtotal: null,
            iva: null,
            total: data.gross ?? null,
            status: 'valid',
            pedimento_count: data.pedimento_count ?? null,
            environment: 'test',
          },
          ...prev,
        ];
      });
      // Refresh series counter, customs availability cache, and live queues after issuance
      setServerCustomsByProductId({});
      if (serverSeriesMode && onLoadBillingCatalog) {
        fetchServerSeriesPage({ after: null });
      }
      if (serverRemisiones !== null) {
        fetchServerChannelPage('order', null, null);
      }
      if (serverPosTickets !== null) {
        fetchServerChannelPage('pos', null, null);
      }
    },
    [
      selectedClient,
      draftEvaluation.totals,
      pendingPrepare?.result?.gross,
      lines,
      issueScope,
      serverSeriesMode,
      onLoadBillingCatalog,
      fetchServerSeriesPage,
      serverRemisiones,
      serverPosTickets,
      fetchServerChannelPage,
    ]
  );

  const handleIssueOrConsultTestCfdi = async (overrideBody = null) => {
    if (!onIssueTestCfdi || !canCapture || issueBusy) return;
    setDownloadError('');

    let bodyToSend = overrideBody || (issueState?.status === 'uncertain' ? issueState.body : null);
    const consulting = Boolean(bodyToSend);
    if (!bodyToSend) {
      if (!confirmTestIssue) {
        setIssueState({
          status: 'error',
          body: null,
          receipt: null,
          error: 'Marca la casilla de confirmación de emisión TEST antes de continuar.',
        });
        return;
      }
      if (!testIssueEligibility.valid) {
        setIssueState({
          status: 'error',
          body: null,
          receipt: null,
          error: testIssueEligibility.errors[0],
        });
        return;
      }
      const reqId = pendingPrepare?.result?.request_id || pendingPrepare?.requestId;
      bodyToSend = buildTestIssueBody({
        requestId: reqId,
        payment_method: paymentMethod,
        payment_form: paymentMethod === 'PPD' ? '99' : paymentForm,
        use: cfdiUse,
      });
    }

    // Contract Entrega 05: persist exact body BEFORE sending so uncertain / lost response never loses request_id
    const existing = loadPendingTestIssue(issueScope);
    if (!consulting && existing?.body?.request_id && existing.body.request_id !== bodyToSend.request_id) {
      setRecoveredIssue(existing);
      return;
    }
    if (!consulting && !savePendingTestIssue({body: bodyToSend, savedAt: new Date().toISOString()}, issueScope)) {
      setIssueState({status:'error', body:null, receipt:null, error:'No se pudo guardar la solicitud. No se envió al PAC.'});
      return;
    }

    setIssueBusy(true);
    try {
      const res = await onIssueTestCfdi(consulting ? { action: 'status', request_id: bodyToSend.request_id } : bodyToSend);
      if (res.ok && res.data?.uuid) {
        await finalizeIssuedReceipt(bodyToSend.request_id, res.data, {
          body: bodyToSend,
          customerRfc: consulting ? '' : selectedClient?.tax_id,
          customerName: consulting ? '' : selectedClient?.legal_name,
        });
        return;
      }
      if (res.uncertain) {
        setIssueState({
          status: 'uncertain',
          body: bodyToSend,
          receipt: null,
          error: res.error,
        });
        setRecoveredIssue((prev) =>
          prev?.body?.request_id === bodyToSend.request_id
            ? { ...prev, body: bodyToSend }
            : { body: bodyToSend, savedAt: new Date().toISOString() }
        );
        return;
      }
      // Definite rejection (409 / 503 / 422): clear uncertain pending flag ONLY if 503/422 before dispatch;
      // on 409 keep request_id visible so user can inspect without rotating UUID
      if (!consulting && (res.status === 503 || res.status === 422)) {
        clearPendingTestIssue(issueScope);
      }
      setIssueState({
        status: res.disabled ? 'disabled' : res.status === 409 ? 'conflict' : 'error',
        body: bodyToSend,
        receipt: null,
        error: res.error || 'No se pudo emitir el CFDI TEST.',
      });
    } finally {
      setIssueBusy(false);
    }
  };

  const handleDownloadTestFile = async (requestId, format, uuidLabel = '') => {
    if (!onDownloadTestCfdiFile || !canCapture || downloadBusyKey) return;
    setDownloadError('');
    const key = `${requestId}:${format}`;
    setDownloadBusyKey(key);
    try {
      const res = await onDownloadTestCfdiFile(requestId, format, uuidLabel);
      if (!res.ok) {
        setDownloadError(res.error || `No se pudo descargar el archivo ${format.toUpperCase()} TEST.`);
      }
    } finally {
      setDownloadBusyKey('');
    }
  };

  const handleSelectClient = (clientId) => {
    setSelectedClientId(clientId);
    const found = clients.find((c) => c.id === clientId);
    if (found?.default_use) setCfdiUse(found.default_use);
  };

  const handleSetPublicGeneral = () => {
    const pub = clients.find((c) => c.tax_id === 'XAXX010101000');
    if (pub) {
      setSelectedClientId(pub.id);
      setCfdiUse('S01');
    }
  };

  // Entrega 06: Hydrate server origin rows (billing_order) + persisted SAT product sheets (billing_catalog)
  const hydrateOriginsWithFiscalProducts = useCallback(
    async (rawOrigins = [], sourceType = 'order') => {
      const detailedList = [];
      for (const orig of rawOrigins || []) {
        if (!orig.synthetic && (sourceType === 'pos' || !Array.isArray(orig.items) || orig.items.length === 0) && onLoadBillingOrderDetail) {
          const detailed = await handleLoadServerOrderDetail(orig.source_type || sourceType, orig.source_id || orig.order_id || orig.id);
          if (detailed) {
            detailedList.push(detailed);
            continue;
          }
        }
        detailedList.push(sourceType === 'pos' && !orig.synthetic ? { ...orig, pos_form: null } : orig);
      }

      if (!onLoadBillingCatalog) return detailedList;

      // Collect unique real product UUIDs that need persisted SAT metadata
      const productIds = Array.from(
        new Set(
          detailedList
            .filter((o) => !o.synthetic)
            .flatMap((o) => (o.items || []).map((it) => it.product_id))
            .filter(Boolean)
        )
      );
      if (productIds.length === 0) return detailedList;

      const fiscalById = new Map();
      await Promise.all(
        productIds.map(async (pid) => {
          const res = await onLoadBillingCatalog({ kind: 'products', filters: { id: pid }, limit: 1 });
          if (res?.ok && Array.isArray(res.data?.items) && res.data.items[0]) {
            fiscalById.set(pid, normalizeBillingProductRow(res.data.items[0]));
          }
        })
      );
      if (fiscalById.size === 0) return detailedList;

      return detailedList.map((orig) => {
        if (orig.synthetic) return orig;
        return {
          ...orig,
          items: (orig.items || []).map((it) => {
            const fp = it.product_id ? fiscalById.get(it.product_id) : null;
            if (!fp) return it;
            const procedencia = fp.procedencia || it.procedencia || null;
            const requiresPedimento =
              procedencia === 'imported' || procedencia === 'mixed'
                ? true
                : procedencia === 'national'
                ? false
                : it.requires_pedimento;
            return {
              ...it,
              product_key: fp.product_key ?? it.product_key ?? '',
              unit_key: fp.unit_key ?? it.unit_key ?? '',
              tax_object: fp.tax_object ?? it.tax_object ?? '',
              iva_rate: fp.tax_object === '02' ? fp.iva_rate ?? it.iva_rate : null,
              procedencia,
              requires_pedimento: requiresPedimento,
              fiscal_ready: Boolean(fp.ready),
            };
          }),
        };
      });
    },
    [onLoadBillingOrderDetail, handleLoadServerOrderDetail, onLoadBillingCatalog]
  );

  const finishConvertRemisiones = ({
    hydrated,
    qtyOverrides = {},
    explicitOnly = false,
    resolvedReceiverId = null,
    asPublicGeneral = false,
    mode = 'full',
  }) => {
    const built = buildDraftLinesFromRemisiones(hydrated, qtyOverrides, effectiveAvailablePoolsBySku, { explicitOnly });
    if (!built.valid) {
      return { ok: false, error: built.errors[0] || 'No se pudieron preparar las partidas seleccionadas.' };
    }
    const ingSeries = seriesList.find((s) => s.active !== false && s.type === 'I');
    if (ingSeries) setSelectedSeriesId(ingSeries.id);
    if (asPublicGeneral) {
      handleSetPublicGeneral();
    } else if (resolvedReceiverId && clients.some((c) => c.id === resolvedReceiverId)) {
      handleSelectClient(resolvedReceiverId);
    } else {
      // Never assume or silently assign a default fiscal receptor when unassigned!
      setSelectedClientId('');
    }
    setLines(built.lines);
    setPendingPrepare(null);
    setIssueState(null);
    setConfirmTestIssue(false);
    setDraftOriginMeta({
      channel: 'Remisiones (Pedidos)',
      mode,
      folios: hydrated.map((r) => r.order_folio),
      commercialClients: Array.from(new Set(hydrated.map((r) => r.commercial_client))),
      sources: built.sources,
      requiresExplicitReceiver: !asPublicGeneral && !resolvedReceiverId,
    });
    setSubView('nueva');
    return { ok: true, error: null };
  };

  const handleConvertRemisiones = ({
    remisiones: chosen,
    qtyOverrides = {},
    explicitOnly = false,
    resolvedReceiverId = null,
    asPublicGeneral = false,
    mode = 'full',
  }) => {
    const needsServerHydration = (chosen || []).some((r) => !r.synthetic);
    if (!needsServerHydration) {
      return finishConvertRemisiones({
        hydrated: chosen,
        qtyOverrides,
        explicitOnly,
        resolvedReceiverId,
        asPublicGeneral,
        mode,
      });
    }
    return hydrateOriginsWithFiscalProducts(chosen, 'order').then((hydrated) =>
      finishConvertRemisiones({
        hydrated,
        qtyOverrides,
        explicitOnly,
        resolvedReceiverId,
        asPublicGeneral,
        mode,
      })
    );
  };

  const handleConvertPosTickets = async (tickets, asGlobal = false, globalInfo = null) => {
    const hydrated = await hydrateOriginsWithFiscalProducts(tickets, 'pos');
    const ticketPayment = !asGlobal && hydrated.length === 1 && !hydrated[0].synthetic;
    if (ticketPayment) {
      setPaymentMethod('PUE');
      setPaymentForm(POS_ALLOWED_PAYMENT_FORMS.includes(hydrated[0].pos_form) ? hydrated[0].pos_form : '');
    }
    const pseudoRemisiones = hydrated.map((t) => ({
      synthetic: t.synthetic,
      source_type: 'pos',
      source_id: t.source_id || t.id,
      order_id: t.id || t.source_id,
      order_folio: t.folio || t.order_folio,
      version: t.version ?? 1,
      commercial_client: t.customer_label || t.commercial_client,
      items: t.items || [],
    }));
    const built = buildDraftLinesFromRemisiones(pseudoRemisiones, {}, effectiveAvailablePoolsBySku);
    if (!built.valid) return;
    const ingSeries = seriesList.find((s) => s.active !== false && s.type === 'I');
    if (ingSeries) setSelectedSeriesId(ingSeries.id);
    if (asGlobal) handleSetPublicGeneral();
    else setSelectedClientId('');
    setLines(built.lines);
    setPendingPrepare(null);
    setIssueState(null);
    setConfirmTestIssue(false);
    setDraftOriginMeta({
      channel: asGlobal ? 'Factura Global Mostrador (POS)' : 'Venta Mostrador (POS)',
      mode: asGlobal ? 'global' : 'ticket', ticketPayment,
      folios: pseudoRemisiones.map((t) => t.order_folio),
      commercialClients: Array.from(new Set(pseudoRemisiones.map((t) => t.commercial_client))),
      sources: built.sources,
      globalInfo: asGlobal ? globalInfo : null,
      requiresExplicitReceiver: !asGlobal,
    });
    setSubView('nueva');
  };

  const handleConvertProSale = (pro) => {
    const pseudoRem = {
      order_id: pro.id,
      order_folio: `${pro.warehouse} (${pro.period})`,
      version: pro.version ?? 1,
      commercial_client: pro.distributor_name,
      items: pro.items || [],
    };
    const built = buildDraftLinesFromRemisiones([pseudoRem], {}, availablePoolsBySku);
    if (!built.valid) return;
    const ingSeries = seriesList.find((s) => s.active !== false && s.type === 'I');
    if (ingSeries) setSelectedSeriesId(ingSeries.id);
    if (pro.fiscal_client_id && clients.some((c) => c.id === pro.fiscal_client_id)) {
      handleSelectClient(pro.fiscal_client_id);
    } else {
      setSelectedClientId('');
    }
    setLines(built.lines);
    setPendingPrepare(null);
    setDraftOriginMeta({
      channel: 'Consignación PRO · Ventas a Público',
      mode: 'pro',
      folios: [pseudoRem.order_folio],
      commercialClients: [pro.distributor_name],
      sources: built.sources,
      requiresExplicitReceiver: !pro.fiscal_client_id,
    });
    setSubView('nueva');
  };

  const handleStartCreditNote = () => {
    const ncSeries = seriesList.find((s) => s.active !== false && s.type === 'E');
    if (ncSeries) setSelectedSeriesId(ncSeries.id);
    setDraftOriginMeta({
      channel: 'Nota de Crédito (CFDI Tipo E)',
      mode: 'credit_note',
      folios: [],
      commercialClients: [],
    });
    setSubView('nueva');
  };

  const handlePaymentMethodChange = (nextMethod) => {
    setPaymentMethod(nextMethod);
    if (nextMethod === 'PPD') {
      setPaymentForm('99');
    } else if (paymentForm === '99') {
      setPaymentForm('03');
    }
  };

  const handleAddProductLine = (sku) => {
    const prod = products.find((p) => p.sku === sku) || products[0];
    if (!prod) return;
    setLines((prev) => [...prev, buildInitialLineFromProduct(prod, availablePoolsBySku, 10)]);
  };

  const handleAddInheritedRemisionDemoLine = () => {
    const prod = products[0];
    if (!prod) return;
    const pools = availablePoolsBySku[prod.sku] || [];
    const first = pools[0];
    const second = pools[1];
    if (!first || !second) return;
    setLines((prev) => [
      ...prev,
      {
        id: `line-rem-${Date.now()}`,
        sku: prod.sku,
        description: `${prod.description} (desde Remisión)`,
        product_key: prod.product_key,
        unit_key: prod.unit_key,
        unit_label: prod.unit_label || 'PZA',
        quantity: 20,
        unit_price: prod.unit_price,
        discount: 0,
        tax_object: '02',
        iva_rate: 0.16,
        ret_iva_rate: 0,
        ret_isr_rate: 0,
        requires_pedimento: true,
        allocationsById: { [String(first.id)]: 13, [String(second.id)]: 7 },
        allocationMode: 'auto',
        autoAssignedSingle: false,
        inheritedAllocations: [
          { pool_id: first.id, number: first.number, date: first.date, qty: 13 },
          { pool_id: second.id, number: second.number, date: second.date, qty: 7 },
        ],
        sourceRemisionFolio: 'REM-DEMO-001',
      },
    ]);
  };

  const handleUpdateLine = (lineId, patch) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        const next = { ...l, ...patch };
        if (Object.hasOwn(patch, 'quantity') && next.requires_pedimento && !next.inheritedAllocations) {
          const qtyNum = Number(next.quantity || 0);
          const pools = availablePoolsBySku[String(next.sku || '').toUpperCase()] || [];
          const single = resolveSinglePedimentoAutoAssign(pools, qtyNum);
          if (single.autoAssigned) {
            next.allocationsById = { [String(single.allocations[0].pool_id)]: qtyNum };
            next.autoAssignedSingle = true;
          } else {
            next.autoAssignedSingle = false;
            if (next.allocationMode === 'auto') {
              next.allocationsById = autoDistributePedimentosFifo(pools, qtyNum).allocationsById;
            }
          }
        }
        return next;
      })
    );
  };

  const handleRemoveLine = (lineId) => {
    setLines((prev) => prev.filter((l) => l.id !== lineId));
    if (pickerLineId === lineId) setPickerLineId(null);
  };

  const resetClientForm = () => {
    setEditingClient(null);
    setClientForm({
      id: '',
      profile_id: '',
      revision: 0,
      tax_id: '',
      legal_name: '',
      tax_system: '601',
      zip: '',
      default_use: 'G01',
      email: '',
    });
  };

  // Prefill from portal distributor using billing_profile_hint + duplicate check by profile_id / RFC
  const handlePrefillDistributor = async (dist) => {
    setClientError(null);
    setClientNotice(null);
    if (!dist?.id) return;

    // 1. Check if a fiscal client already exists linked to this profile_id
    if (serverClientsMode && onLoadBillingCatalog) {
      setHintLoadingId(dist.id);
      try {
        const existingRes = await onLoadBillingCatalog({
          kind: 'clients',
          filters: { profile_id: dist.id },
          limit: 5,
        });
        const existingItems = Array.isArray(existingRes?.data?.items)
          ? existingRes.data.items.map(normalizeBillingClientRow)
          : [];
        if (existingItems.length > 0) {
          const found = existingItems[0];
          setEditingClient(found);
          setClientForm({
            id: found.id,
            profile_id: found.profile_id || dist.id,
            revision: found.revision,
            tax_id: found.tax_id,
            legal_name: found.legal_name,
            tax_system: found.tax_system || '601',
            zip: found.zip,
            default_use: found.default_use || 'G01',
            email: found.email || '',
          });
          setClientNotice(
            `El distribuidor ${dist.full_name} ya tiene cliente fiscal registrado (${found.tax_id}). Se cargó para edición sin duplicar.`
          );
          return;
        }

        // 2. Call billing_profile_hint to prefill RFC, legal_name, regime, zip_code, email
        if (onLoadBillingProfileHint) {
          const hintRes = await onLoadBillingProfileHint(dist.id);
          if (hintRes.ok && hintRes.data) {
            const h = hintRes.data;
            const hintRfc = String(h.rfc || '').trim().toUpperCase();
            // Check by RFC in server catalog to prevent duplicate RFC
            if (hintRfc) {
              const rfcRes = await onLoadBillingCatalog({
                kind: 'clients',
                filters: { search: hintRfc },
                limit: 10,
              });
              const rfcMatch = (Array.isArray(rfcRes?.data?.items) ? rfcRes.data.items : [])
                .map(normalizeBillingClientRow)
                .find((c) => c.tax_id === hintRfc);
              if (rfcMatch) {
                setEditingClient(rfcMatch);
                setClientForm({
                  id: rfcMatch.id,
                  profile_id: rfcMatch.profile_id || dist.id,
                  revision: rfcMatch.revision,
                  tax_id: rfcMatch.tax_id,
                  legal_name: rfcMatch.legal_name,
                  tax_system: rfcMatch.tax_system || '601',
                  zip: rfcMatch.zip,
                  default_use: rfcMatch.default_use || 'G01',
                  email: rfcMatch.email || '',
                });
                setClientNotice(
                  `El RFC ${hintRfc} ya existe en el catálogo fiscal. Se cargó para vincular/editar sin duplicar.`
                );
                return;
              }
            }
            setEditingClient(null);
            setClientForm({
              id: '',
              profile_id: h.profile_id || dist.id,
              revision: 0,
              tax_id: hintRfc,
              legal_name: String(h.legal_name || dist.full_name || '').trim().toUpperCase(),
              tax_system: String(h.tax_regime || '601').trim(),
              zip: String(h.zip_code || '').trim(),
              default_use: 'G01',
              email: String(h.email || dist.email || '').trim(),
            });
            setClientNotice(`Datos fiscales precargados desde distribuidor ${dist.full_name}. Verifica y guarda.`);
            return;
          }
        }
      } finally {
        setHintLoadingId(null);
      }
    }

    // Local fallback
    const localFound = clients.find((c) => c.profile_id === dist.id);
    if (localFound) {
      setEditingClient(localFound);
      setClientForm({
        id: localFound.id,
        profile_id: localFound.profile_id || dist.id,
        revision: localFound.revision || 0,
        tax_id: localFound.tax_id,
        legal_name: localFound.legal_name,
        tax_system: localFound.tax_system || '601',
        zip: localFound.zip,
        default_use: localFound.default_use || 'G01',
        email: localFound.email || '',
      });
      return;
    }
    setEditingClient(null);
    setClientForm((f) => ({
      ...f,
      id: '',
      profile_id: dist.id,
      revision: 0,
      legal_name: String(dist.full_name || '').trim().toUpperCase(),
      email: dist.email || f.email,
    }));
  };

  const handleEditClient = (client) => {
    setClientError(null);
    setClientNotice(null);
    setEditingClient(client);
    setClientForm({
      id: client.id,
      profile_id: client.profile_id || '',
      revision: Number(client.revision ?? 0),
      tax_id: client.tax_id || client.rfc || '',
      legal_name: client.legal_name || '',
      tax_system: client.tax_system || client.tax_regime || '601',
      zip: client.zip || client.zip_code || '',
      default_use: client.default_use || 'G01',
      email: client.email || '',
    });
  };

  // Client creation / update (persistent via billing_catalog_save or local demo fallback)
  const handleAddClient = async (e) => {
    e.preventDefault();
    setClientError(null);
    setClientNotice(null);

    if (serverClientsMode && onSaveBillingCatalog) {
      const built = buildBillingClientSaveRow({
        id: editingClient ? editingClient.id : undefined,
        profile_id: clientForm.profile_id || null,
        rfc: clientForm.tax_id,
        legal_name: clientForm.legal_name,
        tax_regime: clientForm.tax_system,
        zip_code: clientForm.zip,
        default_use: clientForm.default_use,
        email: clientForm.email,
        revision: editingClient ? editingClient.revision : 0,
      });
      if (!built.valid) {
        setClientError(built.errors[0]);
        return;
      }
      setClientSaving(true);
      try {
        const res = await onSaveBillingCatalog('clients', [built.row]);
        if (!res.ok) {
          setClientError(
            res.uncertain
              ? `Respuesta incierta al guardar cliente. Recarga el catálogo antes de reintentar: ${res.error}`
              : res.error || 'No se pudo guardar el cliente fiscal.'
          );
          return;
        }
        setClientNotice(
          editingClient
            ? `Cliente ${built.row.rfc} actualizado correctamente.`
            : `Cliente ${built.row.rfc} registrado en el catálogo fiscal.`
        );
        resetClientForm();
        setServerClientsCursors([null]);
        await fetchServerClientsPage({ after: null, search: clientSearch });
      } finally {
        setClientSaving(false);
      }
      return;
    }

    const check = validateCfdiClient(clientForm);
    if (!check.valid) {
      setClientError(check.errors[0]);
      return;
    }
    if (editingClient) {
      setClients((prev) =>
        prev.map((c) =>
          c.id === editingClient.id
            ? { ...c, ...check.cleaned, id: editingClient.id, profile_id: clientForm.profile_id || null }
            : c
        )
      );
      resetClientForm();
      return;
    }
    const created = { ...check.cleaned, id: `cli-${Date.now()}`, profile_id: clientForm.profile_id || null };
    setClients((prev) => [created, ...prev]);
    resetClientForm();
  };

  const resetSeriesForm = () => {
    setEditingSeries(null);
    setSeriesForm({
      id: '',
      revision: 0,
      series: '',
      type: 'I',
      next_folio: '1',
      expedition_zip: '',
      label: '',
      active: true,
    });
  };

  const handleEditSeries = (ser) => {
    setSeriesError(null);
    setSeriesNotice(null);
    setEditingSeries(ser);
    setSeriesForm({
      id: ser.id,
      revision: Number(ser.revision ?? 0),
      series: ser.series || '',
      type: ser.kind || ser.type || 'I',
      next_folio: String(ser.next_folio ?? 1),
      expedition_zip: ser.zip_code || ser.expedition_zip || '',
      label: ser.label || '',
      active: ser.active !== false,
    });
  };

  // Series creation / update (persistent via billing_catalog_save or local demo fallback)
  const handleAddSeries = async (e) => {
    e.preventDefault();
    setSeriesError(null);
    setSeriesNotice(null);

    if (serverSeriesMode && onSaveBillingCatalog) {
      const built = buildBillingSeriesSaveRow(
        {
          id: editingSeries ? editingSeries.id : undefined,
          series: seriesForm.series,
          kind: seriesForm.type,
          next_folio: seriesForm.next_folio,
          zip_code: seriesForm.expedition_zip,
          label: seriesForm.label,
          active: seriesForm.active,
          revision: editingSeries ? editingSeries.revision : 0,
        },
        editingSeries
      );
      if (!built.valid) {
        setSeriesError(built.errors[0]);
        return;
      }
      setSeriesSaving(true);
      try {
        const res = await onSaveBillingCatalog('series', [built.row]);
        if (!res.ok) {
          setSeriesError(
            res.uncertain
              ? `Respuesta incierta al guardar serie. Recarga antes de reintentar: ${res.error}`
              : res.error || 'No se pudo guardar la serie fiscal.'
          );
          return;
        }
        setSeriesNotice(
          editingSeries
            ? `Serie ${built.row.series} actualizada correctamente.`
            : `Serie ${built.row.series} (${built.row.kind}) registrada en el catálogo fiscal.`
        );
        resetSeriesForm();
        setServerSeriesCursors([null]);
        await fetchServerSeriesPage({ after: null });
      } finally {
        setSeriesSaving(false);
      }
      return;
    }

    const check = validateCfdiSeries({
      ...seriesForm,
      next_folio: Number.parseInt(seriesForm.next_folio, 10),
    });
    if (!check.valid) {
      setSeriesError(check.errors[0]);
      return;
    }
    if (!editingSeries && seriesList.some((s) => s.series === check.cleaned.series)) {
      setSeriesError(`La serie ${check.cleaned.series} ya existe.`);
      return;
    }
    if (editingSeries) {
      setSeriesList((prev) =>
        prev.map((s) =>
          s.id === editingSeries.id ? { ...s, ...check.cleaned, id: editingSeries.id, active: seriesForm.active } : s
        )
      );
      resetSeriesForm();
      return;
    }
    const created = { ...check.cleaned, id: `ser-${Date.now()}`, active: seriesForm.active };
    setSeriesList((prev) => [...prev, created]);
    resetSeriesForm();
  };

  // Filtered clients
  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toUpperCase();
    if (!q) return clients;
    return clients.filter(
      (c) => c.tax_id.toUpperCase().includes(q) || c.legal_name.toUpperCase().includes(q)
    );
  }, [clients, clientSearch]);

  // Filtered & paginated history (totals computed over full filtered dataset)
  function resetPosList() {
    setHighlightedPosTicketFolio('');
    if (portalLab) {
      setServerPosCursors([null]);
      fetchServerChannelPage('pos');
    }
  }
  const linkedPosTickets = useMemo(() => {
    const byId = new Map();
    for (const receipt of history) {
      for (const ticket of receipt.included_tickets || []) byId.set(ticket.id, receipt);
    }
    return (serverPosTickets || []).map(t => ({...t, related_cfdi: byId.get(t.source_id) || t.related_cfdi}));
  }, [history, serverPosTickets]);
  const filteredHistory = useMemo(() => {
    const q = histSearch.trim().toUpperCase();
    const exact = q && history.some(h=>(h.series+'-'+h.folio).toUpperCase()===q);
    return history.filter((r) => {
      if(exact && (r.series+'-'+r.folio).toUpperCase()!==q)return false;
      if (histStatus !== 'ALL' && r.status !== histStatus) return false;
      if (histType !== 'ALL' && r.type !== histType) return false;
      if (q) {
        const hay = `${r.series}-${r.folio} ${r.uuid || ''} ${r.customer_rfc || ''} ${r.customer_name || ''}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [history, histSearch, histStatus, histType]);

  const historySummary = useMemo(() => summarizeCfdiHistory(filteredHistory), [filteredHistory]);
  const histTotalPages = Math.max(1, Math.ceil(filteredHistory.length / CFDI_PAGE_SIZE));
  const safeHistPage = Math.min(histPage, histTotalPages);
  const visibleHistory = filteredHistory.slice(
    (safeHistPage - 1) * CFDI_PAGE_SIZE,
    safeHistPage * CFDI_PAGE_SIZE
  );

  const issuerLabel = organization?.label || 'ENTIDAD EMISORA CONFIGURADA';
  const issuerRfc = organization?.company || 'RFC-CONFIGURADO';

  return (
    <div className="space-y-5">
      {/* Local TEST Mode Banner */}
      <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-300 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <FlaskConical className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-full bg-indigo-900 text-white text-[10px] font-black uppercase tracking-wider">
                Facturación CFDI 4.0 · Ambiente TEST · Sin validez fiscal
              </span>
              <span className="text-[11px] font-bold text-indigo-800">Sin timbrado LIVE ni afectación a producción</span>
            </div>
            <p className="text-[11px] text-indigo-900 leading-relaxed">
              Esta pantalla opera en ambiente aislado TEST. La emisión LIVE y la autofactura permanecen deshabilitadas; producción e inventarios físicos no se modifican.
            </p>
          </div>
        </div>
      </div>

      {/* Entrega 05: Recovered Uncertain TEST Issue Banner (ZERO auto-send; manual Consultar resultado) */}
      {canCapture && onIssueTestCfdi && recoveredIssue?.body?.request_id && issueState?.status !== 'issued' && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <p className="font-black flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Emisión TEST pendiente de confirmación (resultado incierto)</span>
            </p>
            <p className="text-[11px] text-amber-900">
              Conserva la reserva sin rotar el identificador. Pulsa <strong>Consultar resultado</strong> para verificar con el mismo UUID:{' '}
              <code className="font-mono font-bold">{recoveredIssue.body.request_id}</code>
            </p>
          </div>
          <button
            type="button"
            disabled={issueBusy}
            onClick={() => handleIssueOrConsultTestCfdi(recoveredIssue.body)}
            className="px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-extrabold text-xs border-none cursor-pointer disabled:opacity-50"
          >
            {issueBusy ? 'Consultando...' : 'Consultar resultado'}
          </button>
        </div>
      )}

      {/* Sub-view Navigation (Unified Billing Center inside Contabilidad) */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'remisiones', label: `Remisiones (${serverRemSummary?.total_count ?? (portalLab?0:billingCenter.remisiones.length)})`, icon: ClipboardList },
            { id: 'mostrador', label: `Mostrador (${serverPosSummary?.total_count ?? (portalLab?'…':billingCenter.posTickets.length)})`, icon: Store },
            ...(portalLab && canCapture && actorId ? [{id:'global_pos',label:'Global POS TEST',icon:Store},{id:'external_pos',label:'Cotejo POS',icon:Store},{id:'card_match',label:'Conciliación TPV',icon:Store}] : []),
            { id: 'pro', label: `Consignación PRO (${billingCenter.proConsignment.length})`, icon: Warehouse },
            { id: 'nueva', label: 'Nueva Factura CFDI 4.0', icon: FilePlus2 },
            { id: 'historial', label: `Historial (${history.length})`, icon: History },
            { id: 'complementos', label: `Complementos PPD (${billingCenter.ppdPendingRep.length})`, icon: Receipt },
            { id: 'notas_credito', label: 'Notas de Crédito', icon: FileMinus2 },
            { id: 'productos', label: 'Productos Fiscales', icon: Package },
            ...(portalLab && canCapture ? [
              {id:'audit',label:'Auditoría SAT',icon:Package},
              {id:'directory',label:'Directorio y XML',icon:Users},
              {id:'rep_preview',label:'Simular complemento PPD',icon:Receipt},
            ]:[]),
            { id: 'clientes', label: `Clientes Fiscales (${serverClientsTotal ?? clients.length})`, icon: Users },
            { id: 'series', label: `Series y Folios (${serverSeriesTotal ?? seriesList.length})`, icon: Hash },
          ].filter(t=>!portalLab||!['pro','complementos','notas_credito'].includes(t.id)).map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowPreview(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#6a9a04] hover:bg-[#598203] text-white font-extrabold text-xs border-none cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Vista Previa CFDI</span>
        </button>
      </div>

      {/* SUBVIEW 0: REMISIONES AUTOMÁTICAS DESDE PEDIDOS */}
      {subView === 'remisiones' && (
        <FacturacionRemisionesView portalLab={portalLab}
          onSaveInvoiceRequest={portalLab && canCapture ? async (row,next)=>{
            const result=await recordSource('order',row,next.revision||0,next);
            if(result.ok)setServerRemisiones(prev=>prev?.map(r=>r.source_id===row.source_id?{...r,invoice_request_status:result.data.status,invoice_request_revision:result.data.revision,clarification_reason:result.data.reason,clarification_owner:result.data.owner}:r));
            return result;
          }:null}
          remisiones={serverRemisiones && !billingRpcPending ? serverRemisiones : portalLab ? [] : billingCenter.remisiones}
          clients={clients}
          serverMode={Boolean(serverRemisiones && !billingRpcPending)}
          serverSummary={serverRemSummary}
          serverLoading={serverRemLoading}
          serverNotice={
            billingRpcPending
              ? 'Modo demostración local: las RPC billing_orders / billing_order (20261231055616) aún no están aplicadas en este entorno.'
              : serverRemNotice
          }
          serverPageNumber={serverRemCursors.length}
          serverCanPrev={serverRemCursors.length > 1}
          serverCanNext={Boolean(serverRemNextCursor)}
          onServerPrevPage={() => {
            if (serverRemCursors.length <= 1) return;
            const prevStack = serverRemCursors.slice(0, -1);
            setServerRemCursors(prevStack);
            fetchServerChannelPage('order', prevStack[prevStack.length - 1] ?? null, serverRemSnapshot);
          }}
          onServerNextPage={() => {
            if (!serverRemNextCursor) return;
            setServerRemCursors((prev) => [...prev, serverRemNextCursor]);
            fetchServerChannelPage('order', serverRemNextCursor, serverRemSnapshot);
          }}
          onServerFilterChange={(nextFilters) => {
            setServerRemFilters(nextFilters || {});
            setServerRemCursors([null]);
            fetchServerChannelPage('order', null, null, nextFilters || {});
          }}
          onExpandRow={handleLoadServerOrderDetail}
          canCapture={canCapture}
          canApprove={canApprove}
          onSetBoundary={onSetBillingBoundary ? handleSetBoundaryAndReload : null}
          onDownloadTestCfdiFile={onDownloadTestCfdiFile}
          onConvertToInvoice={handleConvertRemisiones}
          onOpenHistoryFilter={(folio) => {
            setHistStatus('ALL'); setHistType('ALL'); setHistSearch(folio);
            setSubView('historial');
          }}
        />
      )}

      {portalLab && canCapture && actorId && subView==='external_pos' &&
        <SourceRecords key={issueScope} history={history} warehouses={warehousesById} load={onLoadBillingOrders}
          onChange={()=>{setServerPosTickets(null);setServerPosSummary(null);setServerPosCursors([null])}}
          onHistory={query=>{setHistPage(1);setHistType('ALL');setHistStatus('ALL');setHistSearch(query);setSubView('historial')}}/>}
      {portalLab && canCapture && actorId && subView==='card_match' && <CardSettlement key={issueScope} canApprove={canApprove}/>}
      {portalLab && canCapture && actorId && subView==='global_pos' && <GlobalPosTest key={issueScope} scope={issueScope}
          series={serverSeriesMode ? activeSeries.find(s=>s.type==='I') : null}
          issue={onIssueTestCfdi} download={handleDownloadTestFile}
          onDone={(id,data)=>{refreshHistory(v=>v+1);setHistory(prev=>[{...data,id,request_id:id,issued_at:data.confirmed_at,total:data.gross,currency:"MXN",type:"I",status:"valid"},...prev.filter(h=>h.request_id!==id)]);setServerPosTickets(null);fetchServerSeriesPage({after:null});}}/>}

      {portalLab && canCapture && actorId && subView==='mostrador' &&
        <LabCardTicket key={issueScope} scope={issueScope} onSaved={resetPosList}/>}
      {/* SUBVIEWS CANALES: MOSTRADOR / CONSIGNACIÓN PRO / COMPLEMENTOS PPD / NOTAS DE CRÉDITO */}
      {['mostrador', 'pro', 'complementos', 'notas_credito'].includes(subView) && (
        <FacturacionCanalesView
          separateGlobal={portalLab}
          onOpenGlobalPos={portalLab && canCapture && actorId ? () => setSubView('global_pos') : null}
          mode={subView}
          posTickets={serverPosTickets && !billingRpcPending ? linkedPosTickets : portalLab ? [] : billingCenter.posTickets}
          posServerMode={Boolean(serverPosTickets && !billingRpcPending)}
          posLoading={serverPosLoading}
          posSummary={serverPosSummary}
          posPageNumber={serverPosCursors.length}
          posCanPrev={serverPosCursors.length > 1}
          posCanNext={Boolean(serverPosNextCursor)}
          posNotice={
            billingRpcPending
              ? 'Modo demostración local: las RPC de mostrador (20261231055616) aún no están aplicadas en este entorno.'
              : serverPosNotice
          }
          onPosPrevPage={() => {
            if (serverPosCursors.length <= 1) return;
            const prevStack = serverPosCursors.slice(0, -1);
            setServerPosCursors(prevStack);
            fetchServerChannelPage('pos', prevStack[prevStack.length - 1] ?? null, serverPosSnapshot);
          }}
          onPosNextPage={() => {
            if (!serverPosNextCursor) return;
            setServerPosCursors((prev) => [...prev, serverPosNextCursor]);
            fetchServerChannelPage('pos', serverPosNextCursor, serverPosSnapshot);
          }}
          onOpenHistoryFilter={(query) => {
            setHistPage(1);setHistType('ALL');setHistStatus('ALL');setHistSearch(query);
            setSubView('historial');
          }}
          highlightedTicketFolio={highlightedPosTicketFolio}
          onClearHighlightedTicket={resetPosList}
          proConsignment={billingCenter.proConsignment}
          ppdPendingRep={billingCenter.ppdPendingRep}
          onConvertPosTickets={handleConvertPosTickets}
          onConvertProSale={handleConvertProSale}
          onStartCreditNote={handleStartCreditNote}
        />
      )}

      {/* SUBVIEW 1: NUEVA FACTURA CFDI 4.0 */}
      {subView === 'nueva' && (
        <div className="space-y-5">
          {/* Origin Traceability Banner (Commercial Client independent of Fiscal Receptor) */}
          {draftOriginMeta && (
            <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-950 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-black">
                  Origen: {draftOriginMeta.channel}
                  {draftOriginMeta.folios?.length ? ` · ${draftOriginMeta.folios.join(', ')}` : ''}
                </p>
                {draftOriginMeta.commercialClients?.length > 0 && (
                  <p className="text-[11px] text-sky-900">
                    Cliente comercial en pedido: <strong>{draftOriginMeta.commercialClients.join(' / ')}</strong> · Puedes seleccionar abajo un <strong>Receptor Fiscal</strong> distinto (o Público en General) sin modificar el pedido original.
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={draftLockedByReservation}
                onClick={() => setDraftOriginMeta(null)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-sky-100 text-sky-900 font-bold border border-sky-200 cursor-pointer disabled:opacity-45"
              >
                Limpiar origen
              </button>
            </div>
          )}

          {/* Header Fiscal Fields */}
          <div className="bg-white/90 border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-slate-700" />
                <span>1. Receptor Fiscal, Serie y Condiciones CFDI 4.0</span>
              </h3>
              <button
                type="button"
                disabled={draftLockedByReservation}
                onClick={handleSetPublicGeneral}
                className="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 text-[11px] font-extrabold cursor-pointer disabled:opacity-45"
              >
                Facturar a Público en General (XAXX010101000)
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="md:col-span-2">
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Cliente Receptor
                </label>
                <select
                  aria-label="Cliente receptor"
                  disabled={draftLockedByReservation}
                  value={selectedClientId}
                  onChange={(e) => handleSelectClient(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900 disabled:bg-slate-100"
                >
                  <option value="">— Seleccionar receptor fiscal (obligatorio) —</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.tax_id} · {c.legal_name} (CP {c.zip} · Reg. {c.tax_system})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Serie y Folio Siguiente
                </label>
                <select
                  aria-label="Serie y folio"
                  disabled={draftLockedByReservation}
                  value={selectedSeries?.id || ''}
                  onChange={(e) => setSelectedSeriesId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono font-bold text-slate-900 disabled:bg-slate-100"
                >
                  {activeSeries.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.series}-{s.next_folio} ({s.type}) · CP {s.expedition_zip}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Uso CFDI SAT
                </label>
                <select
                  aria-label="Uso CFDI"
                  disabled={issueState?.status === 'uncertain' || issueState?.status === 'issued'}
                  value={cfdiUse}
                  onChange={(e) => setCfdiUse(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900 disabled:bg-slate-100"
                >
                  {CFDI_USES.map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Método de Pago {draftOriginMeta?.ticketPayment && '· Del ticket'}
                </label>
                <select
                  aria-label="Método de pago"
                  disabled={draftOriginMeta?.ticketPayment || issueState?.status === 'uncertain' || issueState?.status === 'issued'}
                  value={paymentMethod}
                  onChange={(e) => handlePaymentMethodChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900 disabled:bg-slate-100"
                >
                  {CFDI_PAYMENT_METHODS.map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Forma de Pago {draftOriginMeta?.ticketPayment && (paymentForm ? '· Del ticket' : '· Revisar cobro en Mostrador')}
                </label>
                <select
                  aria-label="Forma de pago"
                  value={paymentForm}
                  disabled={draftOriginMeta?.ticketPayment || paymentMethod === 'PPD' || issueState?.status === 'uncertain' || issueState?.status === 'issued'}
                  onChange={(e) => setPaymentForm(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900 disabled:bg-slate-100"
                >
                  {draftOriginMeta?.ticketPayment && !paymentForm && <option value="">Pago sin identificar</option>}
                  {CFDI_PAYMENT_FORMS.map((f) => (
                    <option key={f.code} value={f.code}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Moneda
                </label>
                <select
                  aria-label="Moneda CFDI"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono font-bold text-slate-900"
                >
                  <option value="MXN">MXN · Peso Mexicano</option>
                  <option value="USD">USD · Dólar Americano</option>
                </select>
              </div>

              {currency !== 'MXN' && (
                <div>
                  <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                    Tipo de Cambio
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    aria-label="Tipo de cambio"
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold text-slate-900"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Conceptos & Pedimentos per Line */}
          <div className="bg-white/90 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-slate-700" />
                  <span>2. Conceptos, Impuestos y Pedimentos por Partida ({lines.length})</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Si un SKU importado tiene un único pedimento disponible suficiente, se asigna automáticamente sin abrir ventana. Con varios pedimentos, usa el selector FIFO / Manual / Mixto.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {portalLab ? <span className="text-xs">Selecciona las partidas desde Remisiones o Mostrador.</span> : <>{products.map((prod) => (
                  <button
                    key={prod.sku}
                    type="button"
                    onClick={() => handleAddProductLine(prod.sku)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold border-none cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> {prod.sku}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleAddInheritedRemisionDemoLine}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-extrabold border border-indigo-200 cursor-pointer"
                >
                  <Link2 className="w-3 h-3" /> Simular desde Remisión
                </button></>}
              </div>
            </div>

            {draftEvaluation.totals.lines.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Agrega al menos un concepto para construir la vista previa CFDI 4.0.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 px-3">SKU / Concepto SAT</th>
                      <th className="py-2.5 px-2 text-right">Cant.</th>
                      <th className="py-2.5 px-2 text-right">Precio Unit.</th>
                      <th className="py-2.5 px-2 text-right">Desc.</th>
                      <th className="py-2.5 px-2">Impuestos</th>
                      <th className="py-2.5 px-3">Pedimentos (Documental)</th>
                      <th className="py-2.5 px-3 text-right">Importe</th>
                      <th className="py-2.5 px-2 text-right">Quitar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftEvaluation.totals.lines.map((line) => {
                      const pools = computeRemainingPoolsForLine(effectiveAvailablePoolsBySku, line.sku, lines, line.id);
                      const pedCheck = line.requires_pedimento
                        ? validatePedimentoAllocations(pools, line.allocationsById || {}, Number(line.quantity), {
                            inheritedAllocations: line.inheritedAllocations,
                          })
                        : null;

                      return (
                        <tr key={line.id} className="hover:bg-slate-50/50 align-top">
                          <td className="py-2.5 px-3 min-w-[230px] space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-black">
                                {line.sku || 'GEN'}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                SAT {line.product_key} · {line.unit_key}
                              </span>
                              {line.sourceRemisionFolio && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 font-mono text-[9px] font-extrabold">
                                  Origen: {line.sourceRemisionFolio}
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              aria-label={`Descripción ${line.sku}`}
                              value={line.description}
                              onChange={(e) => handleUpdateLine(line.id, { description: e.target.value })}
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-900"
                            />
                          </td>

                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              disabled={Boolean(line.inheritedAllocations)}
                              aria-label={`Cantidad ${line.sku}`}
                              value={line.quantity}
                              onChange={(e) =>
                                handleUpdateLine(line.id, {
                                  quantity: Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0),
                                })
                              }
                              className="w-20 text-right px-2 py-1 rounded-lg border border-slate-200 font-mono font-bold text-slate-900 disabled:bg-slate-100"
                            />
                          </td>

                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Precio ${line.sku}`}
                              value={line.unit_price}
                              onChange={(e) =>
                                handleUpdateLine(line.id, { unit_price: Number(e.target.value || 0) })
                              }
                              className="w-24 text-right px-2 py-1 rounded-lg border border-slate-200 font-mono font-bold text-slate-900"
                            />
                          </td>

                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Descuento ${line.sku}`}
                              value={line.discount}
                              onChange={(e) =>
                                handleUpdateLine(line.id, { discount: Number(e.target.value || 0) })
                              }
                              className="w-20 text-right px-2 py-1 rounded-lg border border-slate-200 font-mono text-slate-700"
                            />
                          </td>

                          <td className="py-2.5 px-2 whitespace-nowrap space-y-1">
                            <select
                              aria-label={`Objeto impuesto ${line.sku}`}
                              value={line.tax_object}
                              onChange={(e) => handleUpdateLine(line.id, { tax_object: e.target.value })}
                              className="block w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold"
                            >
                              {CFDI_TAX_OBJECTS.map((o) => (
                                <option key={o.code} value={o.code}>
                                  {o.code}
                                </option>
                              ))}
                            </select>
                            {line.tax_object === '02' && (
                              <select
                                aria-label={`Tasa IVA ${line.sku}`}
                                value={String(line.iva_rate)}
                                onChange={(e) =>
                                  handleUpdateLine(line.id, {
                                    iva_rate: e.target.value === 'exempt' ? 'exempt' : Number(e.target.value),
                                  })
                                }
                                className="block w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px]"
                              >
                                <option value="0.16">IVA 16%</option>
                                <option value="0">IVA 0%</option>
                                <option value="exempt">Exento</option>
                              </select>
                            )}
                          </td>

                          <td className="py-2.5 px-3 min-w-[210px]">
                            {!line.requires_pedimento ? (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-bold">
                                Nacional / Servicio (sin pedimento)
                              </span>
                            ) : line.inheritedAllocations ? (
                              <button
                                type="button"
                                onClick={() => setPickerLineId(line.id)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-[11px] font-extrabold cursor-pointer"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                <span>
                                  Heredado {line.sourceRemisionFolio} ({pedCheck?.allocations?.length || 0} ped.)
                                </span>
                              </button>
                            ) : line.autoAssignedSingle && pedCheck?.valid ? (
                              <button
                                type="button"
                                onClick={() => setPickerLineId(line.id)}
                                className="text-left inline-flex flex-col px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-[10px] font-extrabold cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> Auto-asignado (pedimento único)
                                </span>
                                <span className="font-mono whitespace-pre text-[10px] text-emerald-800">
                                  {formatSatPedimento(pedCheck.allocations[0]?.number)} ({fmtInt(line.quantity)}/{fmtInt(line.quantity)})
                                </span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPickerLineId(line.id)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border cursor-pointer ${
                                  pedCheck?.valid
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-200'
                                    : 'bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-300'
                                }`}
                              >
                                {pedCheck?.valid ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                                    <span>
                                      {pedCheck.allocations.length} pedimento(s) · {fmtInt(pedCheck.assignedTotal)}/{fmtInt(line.quantity)}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                    <span>
                                      Asignar pedimentos ({fmtInt(pedCheck?.assignedTotal || 0)}/{fmtInt(line.quantity)})
                                    </span>
                                  </>
                                )}
                              </button>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                            {fmtMoney(line.calc.total, currency)}
                          </td>

                          <td className="py-2.5 px-2 text-right">
                            <button
                              type="button"
                              aria-label={`Eliminar concepto ${line.sku}`}
                              onClick={() => handleRemoveLine(line.id)}
                              className="p-1.5 rounded-lg bg-transparent hover:bg-rose-50 text-slate-400 hover:text-rose-600 border-none cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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

          {/* Validation & Totals Bar */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 space-y-2">
              {!draftEvaluation.valid ? (
                <div role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1">
                  <p className="font-black flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    <span>Validaciones pendientes antes de timbrar ({draftEvaluation.errors.length})</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                    {draftEvaluation.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-black">Borrador CFDI 4.0 estructurado y cuadrado</p>
                    <p className="text-[11px] text-emerald-900">
                      Todas las partidas importadas tienen pedimentos asignados sin exceder disponibilidad ni duplicar consumos de remisión.
                    </p>
                  </div>
                </div>
              )}
              {canCapture && draftOriginMeta?.sources?.length > 0 && onPrepareBillingRequest && (
                <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-black">
                      Reserva documental TEST (<code>billing_prepare</code> · sin PAC ni timbrado)
                    </span>
                    <div className="flex items-center gap-2">
                      {pendingPrepare?.uncertain && pendingPrepare?.payload ? (
                        <button
                          type="button"
                          disabled={prepareBusy}
                          onClick={() => handlePrepareTestReservation(true)}
                          className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                        >
                          {prepareBusy ? 'Reintentando...' : 'Reintentar reserva TEST (mismo UUID)'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={prepareBusy || (draftOriginMeta?.ticketPayment && !paymentForm) || Boolean(pendingPrepare?.result)}
                          onClick={() => handlePrepareTestReservation(false)}
                          className="px-3 py-1.5 rounded-xl bg-indigo-900 hover:bg-indigo-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                        >
                          {prepareBusy
                            ? 'Reservando...'
                            : pendingPrepare?.result
                            ? 'Reserva TEST registrada'
                            : 'Preparar reserva TEST'}
                        </button>
                      )}
                    </div>
                  </div>
                  {pendingPrepare?.error && (
                    <div role="alert" className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                      {pendingPrepare.error}
                      {pendingPrepare.uncertain && pendingPrepare.requestId && (
                        <span className="block font-mono text-[10px] mt-0.5">
                          UUID conservado para reintento idempotente: {pendingPrepare.requestId}
                        </span>
                      )}
                    </div>
                  )}
                  {pendingPrepare?.result && (
                    <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
                      Reserva TEST creada · Estado: <strong>{pendingPrepare.result.state}</strong> · Total:{' '}
                      <span className="font-mono">{fmtMoney(pendingPrepare.result.gross, pendingPrepare.result.currency || currency)}</span>{' '}
                      · Folio solicitud: <span className="font-mono">{pendingPrepare.result.request_id}</span>
                    </div>
                  )}

                  {/* Entrega 05: Emisión Facturapi TEST (solo laboratorio, botón y confirmación separados de Vista Previa) */}
                  {pendingPrepare?.result && onIssueTestCfdi && (
                    <div className="pt-2 border-t border-indigo-200 space-y-2">
                      {issueState?.status === 'issued' && issueState.receipt ? (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-full bg-indigo-900 text-white text-[10px] font-black uppercase">
                                TEST · SIN VALIDEZ FISCAL
                              </span>
                              <span className="font-mono font-black text-sm">
                                {issueState.receipt.series}-{issueState.receipt.folio}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-emerald-900">
                              UUID: <strong>{issueState.receipt.uuid}</strong>
                            </span>
                          </div>
                          {onDownloadTestCfdiFile && (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={Boolean(downloadBusyKey)}
                                onClick={() =>
                                  handleDownloadTestFile(issueState.receipt.request_id, 'xml', issueState.receipt.uuid)
                                }
                                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                              >
                                {downloadBusyKey === `${issueState.receipt.request_id}:xml`
                                  ? 'Descargando XML...'
                                  : 'Descargar XML'}
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(downloadBusyKey)}
                                onClick={() =>
                                  handleDownloadTestFile(issueState.receipt.request_id, 'pdf', issueState.receipt.uuid)
                                }
                                className="px-3 py-1.5 rounded-xl bg-[#6a9a04] hover:bg-[#598203] text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                              >
                                {downloadBusyKey === `${issueState.receipt.request_id}:pdf`
                                  ? 'Descargando PDF...'
                                  : 'Descargar PDF'}
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(downloadBusyKey)}
                                onClick={() =>
                                  handleDownloadTestFile(issueState.receipt.request_id, 'zip', issueState.receipt.uuid)
                                }
                                className="px-3 py-1.5 rounded-xl bg-indigo-900 hover:bg-indigo-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                              >
                                {downloadBusyKey === `${issueState.receipt.request_id}:zip`
                                  ? 'Descargando ZIP...'
                                  : 'Descargar ZIP (XML + PDF)'}
                              </button>
                              <span className="text-[10px] text-emerald-800">
                                El ZIP incluye XML + PDF en un solo archivo. Si Chrome pregunta al bajar el <code>.xml</code> suelto, elige <strong>Conservar</strong>.
                              </span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          {!testIssueEligibility.valid && (
                            <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] font-semibold">
                              {testIssueEligibility.errors[0]}
                            </div>
                          )}

                          {issueState?.status === 'uncertain' ? (
                            <div role="alert" className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2">
                              <p className="font-bold">{issueState.error}</p>
                              <p className="font-mono text-[10px]">
                                Solicitud bloqueada (sin editar ni rotar UUID): {issueState.body?.request_id}
                              </p>
                              <button
                                type="button"
                                disabled={issueBusy}
                                onClick={() => handleIssueOrConsultTestCfdi(issueState.body)}
                                className="px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                              >
                                {issueBusy ? 'Consultando...' : 'Consultar resultado'}
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <label className="flex items-start gap-2 text-[11px] font-semibold text-indigo-950 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={confirmTestIssue}
                                  disabled={issueBusy || !testIssueEligibility.valid}
                                  onChange={(e) => setConfirmTestIssue(e.target.checked)}
                                  className="mt-0.5 accent-indigo-900"
                                />
                                <span>
                                  Confirmo emitir CFDI 4.0 en ambiente <strong>Facturapi TEST</strong> (el servidor asignará folio, reconstruirá conceptos/pedimentos y consumirá la reserva; sin validez fiscal).
                                </span>
                              </label>
                              <button
                                type="button"
                                disabled={issueBusy || !confirmTestIssue || !testIssueEligibility.valid}
                                onClick={() => handleIssueOrConsultTestCfdi(null)}
                                className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
                              >
                                {issueBusy ? 'Emitiendo CFDI TEST...' : 'Emitir CFDI TEST'}
                              </button>
                            </div>
                          )}

                          {issueState?.error && issueState.status !== 'uncertain' && (
                            <div role="alert" className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                              {issueState.error}
                            </div>
                          )}
                        </>
                      )}

                      {downloadError && (
                        <div role="alert" className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                          {downloadError}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-white/95 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono font-bold text-slate-900">
                  {fmtMoney(draftEvaluation.totals.subtotal, currency)}
                </span>
              </div>
              {draftEvaluation.totals.discount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Descuento</span>
                  <span className="font-mono font-bold text-rose-700">
                    -{fmtMoney(draftEvaluation.totals.discount, currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>IVA Trasladado</span>
                <span className="font-mono font-bold text-slate-900">
                  {fmtMoney(draftEvaluation.totals.iva_transferred, currency)}
                </span>
              </div>
              {draftEvaluation.totals.total_retained > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Retenciones</span>
                  <span className="font-mono font-bold text-amber-800">
                    -{fmtMoney(draftEvaluation.totals.total_retained, currency)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-black text-slate-950">
                <span>Total CFDI</span>
                <span className="font-mono">{fmtMoney(draftEvaluation.totals.total, currency)}</span>
              </div>

              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowPreview(true)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs border-none cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" /> Vista Previa
                </button>
                <button
                  type="button"
                  disabled={true}
                  title="Timbrado deshabilitado en modo diseño local mientras concluye la integración backend de Facturapi TEST y reservas de pedimentos."
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white font-extrabold text-xs border-none opacity-45 cursor-not-allowed"
                >
                  <Lock className="w-3.5 h-3.5" /> Timbrar TEST (Pendiente)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBVIEW 2: HISTORIAL PAGINADO DE COMPROBANTES */}
      {subView === 'historial' && (
        <div className="space-y-4">
          {/* Totals calculated over full filtered dataset (active only, grouped by currency) */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs">
              <p className="text-[10px] font-extrabold uppercase text-slate-400">Comprobantes (Filtro)</p>
              <p className="text-lg font-black font-mono text-slate-900 mt-1">{fmtInt(historySummary.totalCount)}</p>
              <p className="text-[10px] text-slate-500">
                Vigentes: {historySummary.validCount} · Cancelados: {historySummary.canceledCount}
              </p>
            </div>
            {historySummary.activeByCurrency.map((b) => (
              <div key={b.currency} className="bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs md:col-span-3">
                <p className="text-[10px] font-extrabold uppercase text-slate-400">
                  Total Vigente ({b.currency}) · Excluye cancelados
                </p>
                <div className="grid grid-cols-3 gap-3 mt-1.5 font-mono">
                  <div>
                    <span className="block text-[10px] text-slate-400">Subtotal</span>
                    <span className="font-black text-slate-900">{fmtMoney(b.subtotal, b.currency)}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">IVA</span>
                    <span className="font-black text-slate-900">{fmtMoney(b.iva, b.currency)}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">Total</span>
                    <span className="font-black text-emerald-700">{fmtMoney(b.total, b.currency)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white/90 border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  Historial de Comprobantes CFDI ({filteredHistory.length} · máx. {CFDI_PAGE_SIZE}/página)
                </p>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={safeHistPage <= 1}
                    onClick={() => setHistPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                  </button>
                  <span className="font-bold text-slate-600">
                    Pág. {safeHistPage} / {histTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeHistPage >= histTotalPages}
                    onClick={() => setHistPage((p) => Math.min(histTotalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold border-none cursor-pointer disabled:opacity-40"
                  >
                    Siguiente <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Buscar en historial CFDI"
                    value={histSearch}
                    onChange={(e) => {
                      setHistSearch(e.target.value);
                      setHistPage(1);
                    }}
                    placeholder="Folio, UUID, RFC o cliente..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 font-mono text-xs"
                  />
                </div>
                <select
                  aria-label="Filtrar tipo CFDI"
                  value={histType}
                  onChange={(e) => {
                    setHistType(e.target.value);
                    setHistPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="ALL">Tipo: Todos</option>
                  {CFDI_TYPES.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtrar estatus CFDI"
                  value={histStatus}
                  onChange={(e) => {
                    setHistStatus(e.target.value);
                    setHistPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="ALL">Estatus: Todos</option>
                  {Object.values(CFDI_STATUS_META).map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-3">Folio / Tipo</th>
                    <th className="py-2.5 px-3">UUID Fiscal</th>
                    <th className="py-2.5 px-3">Receptor</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3">Pedimentos</th>
                    <th className="py-2.5 px-3">Estatus</th>
                    <th className="py-2.5 px-3 text-right">Archivos TEST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleHistory.map((r) => {
                    const meta = CFDI_STATUS_META[r.status] || CFDI_STATUS_META.draft;
                    const includedTickets = Array.isArray(r.included_tickets) ? r.included_tickets : [];
                    const isGlobalCfdi = Boolean(r.is_global ?? (includedTickets.length > 0));
                    const isGlobalExpanded = expandedGlobalHistoryId === r.id;
                    return (
                      <React.Fragment key={r.id}>
                        <tr className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-3 font-mono font-black text-slate-900 whitespace-nowrap">
                            <div>
                              {r.series}-{r.folio}{' '}
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">{r.type}</span>
                              {r.environment === 'test' && (
                                <span className="ml-1 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[9px] font-black">
                                  TEST
                                </span>
                              )}
                              {isGlobalCfdi && (
                                <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 text-[9px] font-black">
                                  GLOBAL{r.global_period ? ` ${r.global_period}` : ''}
                                </span>
                              )}
                            </div>
                            {isGlobalCfdi && includedTickets.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedGlobalHistoryId(isGlobalExpanded ? null : r.id)}
                                className="mt-1 inline-flex items-center gap-1 text-[10px] font-sans font-extrabold text-indigo-800 hover:text-indigo-950 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded-lg border border-indigo-200 cursor-pointer"
                              >
                                {isGlobalExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                <span>
                                  {isGlobalExpanded ? 'Ocultar' : 'Ver'} tickets incluidos ({includedTickets.length})
                                </span>
                              </button>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{r.uuid || 'Sin timbrar'}</td>
                          <td className="py-2.5 px-3">
                            <p className="font-bold text-slate-900">{r.customer_name}</p>
                            <p className="font-mono text-[10px] text-slate-500">{r.customer_rfc}</p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                            {fmtMoney(r.total, r.currency)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-700">{r.pedimento_count} ped.</td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${meta.badge}`}>
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {r.request_id && canCapture && onDownloadTestCfdiFile ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={Boolean(downloadBusyKey)}
                                  onClick={() => handleDownloadTestFile(r.request_id, 'xml', r.uuid)}
                                  className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold border-none cursor-pointer disabled:opacity-45"
                                >
                                  XML
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(downloadBusyKey)}
                                  onClick={() => handleDownloadTestFile(r.request_id, 'pdf', r.uuid)}
                                  className="px-2 py-1 rounded-lg bg-[#6a9a04] hover:bg-[#598203] text-white text-[10px] font-bold border-none cursor-pointer disabled:opacity-45"
                                >
                                  PDF
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(downloadBusyKey)}
                                  onClick={() => handleDownloadTestFile(r.request_id, 'zip', r.uuid)}
                                  className="px-2 py-1 rounded-lg bg-indigo-900 hover:bg-indigo-800 text-white text-[10px] font-bold border-none cursor-pointer disabled:opacity-45"
                                >
                                  ZIP
                                </button>
                                {portalLab && canCapture && r.uuid && <button type="button" className="border rounded-lg px-2 text-xs" onClick={()=>setCancelTarget(r)}>Simular cancelación</button>}
                                {portalLab && canCapture && r.uuid && <TestFollowup row={r} refresh={refreshHistory}/>}
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                        {isGlobalCfdi && isGlobalExpanded && includedTickets.length > 0 && (
                          <tr className="bg-indigo-50/40">
                            <td colSpan={7} className="p-3.5 border-t border-indigo-200">
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                                    <Layers className="w-3.5 h-3.5" />
                                    <span>
                                      Trazabilidad bidireccional · Tickets incluidos en {r.series}-{r.folio} ({includedTickets.length})
                                    </span>
                                  </p>
                                  {r.global_period && (
                                    <span className="font-mono text-[10px] font-bold text-indigo-800">
                                      Periodo Global: {r.global_period}
                                    </span>
                                  )}
                                </div>
                                <div className="overflow-x-auto bg-white border border-indigo-200 rounded-xl">
                                  <table className="w-full text-[11px] text-left border-collapse">
                                    <thead>
                                      <tr className="bg-indigo-50/70 border-b border-indigo-200 text-[10px] font-extrabold uppercase text-indigo-800">
                                        <th className="py-1.5 px-3">Ticket POS</th>
                                        <th className="py-1.5 px-3">Fecha</th>
                                        <th className="py-1.5 px-3">Forma Pago</th>
                                        <th className="py-1.5 px-3 text-right">Subtotal</th>
                                        <th className="py-1.5 px-3 text-right">IVA</th>
                                        <th className="py-1.5 px-3 text-right">Total</th>
                                        <th className="py-1.5 px-3 text-right">Navegar</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {includedTickets.map((tk, idx) => (
                                        <tr key={tk.id || tk.folio || idx}>
                                          <td className="py-1.5 px-3 font-mono font-black text-slate-900">{tk.folio}</td>
                                          <td className="py-1.5 px-3 font-mono text-slate-600">{tk.date || tk.day || '—'}</td>
                                          <td className="py-1.5 px-3 font-mono text-slate-700">
                                            {tk.payment_form ? `Forma ${tk.payment_form}` : '—'}
                                          </td>
                                          <td className="py-1.5 px-3 text-right font-mono">{fmtMoney(tk.subtotal, r.currency)}</td>
                                          <td className="py-1.5 px-3 text-right font-mono">{fmtMoney(tk.iva, r.currency)}</td>
                                          <td className="py-1.5 px-3 text-right font-mono font-black text-slate-900">
                                            {fmtMoney(tk.total, r.currency)}
                                          </td>
                                          <td className="py-1.5 px-3 text-right">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setHighlightedPosTicketFolio(tk.folio);
                                                if (portalLab) {
                                                  setServerPosCursors([null]);
                                                  fetchServerChannelPage('pos',null,null,{search:tk.folio});
                                                }
                                                setSubView('mostrador');
                                              }}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold border-none cursor-pointer"
                                            >
                                              <ExternalLink className="w-3 h-3" /> Ver en Mostrador
                                            </button>
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBVIEW 2B: PRODUCTOS FISCALES (FUENTE ÚNICA + IMPORTADOR SAT) */}
      {portalLab && canCapture && subView==='rep_preview' && <section><p className="p-3 bg-amber-50">Simulación con ejemplos. No registra pagos ni emite complementos.</p><ComplementosPpdView/></section>}
      {portalLab && canCapture && cancelTarget && <CfdiCancelacionModal key={cancelTarget.uuid} cfdi={cancelTarget} canCapture onClose={()=>setCancelTarget(null)}/>}
      {portalLab && canCapture && ['audit','directory'].includes(subView) &&
        <CatalogReview key={subView} kind={subView} load={onLoadBillingCatalog} distributors={activeDistributors}
          edit={c=>{handleEditClient(c);setSubView('clientes')}}
          prepare={(proposal,profile_id='')=>{
            if(!serverClientsMode)return;
            setEditingClient(null);setClientError(null);
            setClientForm({id:null,revision:0,profile_id,tax_id:proposal.tax_id||'',legal_name:proposal.legal_name||'',zip:proposal.zip||'',tax_system:proposal.tax_system||'',default_use:proposal.default_use||'',email:''});
            setClientNotice('Revisa el receptor antes de guardar. El perfil comercial se conserva.');
            setSubView('clientes');
          }} />}
      {subView === 'productos' && (
        <FacturacionProductosView
          canCapture={canCapture}
          fallbackProducts={products}
          onLoadBillingCatalog={onLoadBillingCatalog}
          onLoadAllBillingCatalogProducts={onLoadAllBillingCatalogProducts}
          onSaveBillingCatalog={onSaveBillingCatalog}
        />
      )}

      {/* SUBVIEW 3: CLIENTES FISCALES CONFIGURABLES */}
      {subView === 'clientes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleAddClient}
            className="lg:col-span-5 bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                {editingClient ? `Editar Cliente Fiscal (${editingClient.tax_id})` : 'Alta de Cliente Fiscal (CFDI 4.0)'}
              </h3>
              {editingClient && (
                <button
                  type="button"
                  onClick={resetClientForm}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer text-[10px]"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            {serverClientsMode ? (
              <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5 font-semibold">
                Catálogo fiscal persistente conectado a PostgreSQL (<code>billing_clients</code>). Soporta distribuidores vinculados y clientes independientes (<code>profile_id: null</code>).
              </p>
            ) : (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 font-semibold">
                {catalogRpcPending
                  ? 'Modo demostración local: aplica la migración 20261231062000 para persistir clientes fiscales en servidor.'
                  : 'Catálogo temporal de demostración (solo en memoria del navegador; no se guarda en base de datos ni se envía al PDF TEST externo).'}
              </p>
            )}
            {Array.isArray(activeDistributors) && activeDistributors.length > 0 && (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <p className="text-[10px] font-extrabold uppercase text-slate-500">
                  Precargar datos fiscales de distribuidor existente ({activeDistributors.length})
                </p>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {activeDistributors.slice(0, 20).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      disabled={hintLoadingId === d.id}
                      onClick={() => handlePrefillDistributor(d)}
                      className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                    >
                      {hintLoadingId === d.id ? 'Consultando...' : `+ ${d.full_name}`}
                    </button>
                  ))}
                </div>
                {clientForm.profile_id && (
                  <div className="flex items-center justify-between text-[10px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-2 py-1">
                    <span className="font-bold">Vinculado a distribuidor del portal</span>
                    <button
                      type="button"
                      onClick={() => setClientForm((f) => ({ ...f, profile_id: '' }))}
                      className="underline font-bold bg-transparent border-none text-indigo-900 cursor-pointer"
                    >
                      Desvincular (cliente independiente)
                    </button>
                  </div>
                )}
              </div>
            )}
            {clientError && (
              <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                {clientError}
              </div>
            )}
            {clientNotice && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
                {clientNotice}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">RFC</label>
                <input
                  type="text"
                  aria-label="RFC cliente"
                  value={clientForm.tax_id}
                  onChange={(e) => setClientForm((f) => ({ ...f, tax_id: e.target.value.toUpperCase() }))}
                  placeholder="AAA010101AAA"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">CP Fiscal</label>
                <input
                  type="text"
                  aria-label="CP fiscal cliente"
                  maxLength={5}
                  value={clientForm.zip}
                  onChange={(e) => setClientForm((f) => ({ ...f, zip: e.target.value }))}
                  placeholder="25000"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Razón Social (tal como aparece en Constancia SAT)
                </label>
                <input
                  type="text"
                  aria-label="Razón social cliente"
                  value={clientForm.legal_name}
                  onChange={(e) => setClientForm((f) => ({ ...f, legal_name: e.target.value.toUpperCase() }))}
                  placeholder="RAZON SOCIAL SIN REGIMEN SOCIETARIO"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">
                  Régimen Fiscal SAT
                </label>
                <select
                  aria-label="Régimen fiscal cliente"
                  value={clientForm.tax_system}
                  onChange={(e) => setClientForm((f) => ({ ...f, tax_system: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white"
                >
                  {CFDI_TAX_REGIMES.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Uso CFDI</label>
                <select
                  aria-label="Uso CFDI cliente"
                  value={clientForm.default_use}
                  onChange={(e) => setClientForm((f) => ({ ...f, default_use: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white"
                >
                  {CFDI_USES.map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Correo</label>
                <input
                  type="email"
                  aria-label="Correo cliente"
                  value={clientForm.email}
                  onChange={(e) => setClientForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="fiscal@cliente.test"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={!canCapture || clientSaving}
              className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
            >
              {clientSaving
                ? 'Guardando...'
                : serverClientsMode
                ? editingClient
                  ? 'Actualizar cliente fiscal'
                  : 'Guardar cliente fiscal'
                : editingClient
                ? 'Actualizar cliente (borrador local)'
                : 'Agregar cliente (borrador local)'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                Catálogo de Clientes Fiscales ({serverClientsMode ? serverClientsTotal ?? clients.length : filteredClients.length})
              </h3>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label="Buscar cliente fiscal"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && serverClientsMode) {
                      e.preventDefault();
                      setServerClientsCursors([null]);
                      fetchServerClientsPage({ after: null, search: clientSearch });
                    }
                  }}
                  placeholder="Buscar RFC o razón social..."
                  className="px-2.5 py-1 rounded-xl border border-slate-200 font-mono text-xs"
                />
                {serverClientsMode && (
                  <button
                    type="button"
                    disabled={serverClientsLoading}
                    onClick={() => {
                      setServerClientsCursors([null]);
                      fetchServerClientsPage({ after: null, search: clientSearch });
                    }}
                    className="px-2.5 py-1 rounded-xl bg-slate-900 text-white font-bold border-none cursor-pointer disabled:opacity-45"
                  >
                    Buscar
                  </button>
                )}
              </div>
            </div>
            {serverClientsMode && (
              <div className="flex items-center justify-end gap-2 text-[11px]">
                <button
                  type="button"
                  disabled={serverClientsCursors.length <= 1 || serverClientsLoading}
                  onClick={() => {
                    const prevStack = serverClientsCursors.slice(0, -1);
                    setServerClientsCursors(prevStack);
                    fetchServerClientsPage({ after: prevStack[prevStack.length - 1] ?? null, search: clientSearch });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
                >
                  <ChevronLeft className="w-3 h-3" /> Anterior
                </button>
                <span className="font-bold text-slate-500">Pág. {serverClientsCursors.length}</span>
                <button
                  type="button"
                  disabled={!serverClientsNextCursor || serverClientsLoading}
                  onClick={() => {
                    if (!serverClientsNextCursor) return;
                    setServerClientsCursors((prev) => [...prev, serverClientsNextCursor]);
                    fetchServerClientsPage({ after: serverClientsNextCursor, search: clientSearch });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 text-white font-bold border-none cursor-pointer disabled:opacity-40"
                >
                  Siguiente <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            )}
            <div className="space-y-2">
              {(serverClientsMode ? clients : filteredClients).map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="font-black text-slate-900">{c.legal_name}</p>
                      {c.profile_id ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[9px] font-extrabold">
                          Distribuidor
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[9px] font-bold">
                          Independiente
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-slate-600">
                      RFC: {c.tax_id} · Régimen {c.tax_system} · CP {c.zip}
                      {c.default_use ? ` · Uso ${c.default_use}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500">{c.email || 'Sin correo'}</span>
                    {canCapture && (
                      <button
                        type="button"
                        onClick={() => handleEditClient(c)}
                        className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 cursor-pointer"
                      >
                        Editar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBVIEW 4: SERIES Y FOLIOS CONFIGURABLES */}
      {subView === 'series' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleAddSeries}
            className="lg:col-span-5 bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                {editingSeries ? `Editar Serie ${editingSeries.series}` : 'Nueva Serie y Folio'}
              </h3>
              {editingSeries && (
                <button
                  type="button"
                  onClick={resetSeriesForm}
                  className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold border-none cursor-pointer text-[10px]"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            {serverSeriesMode ? (
              <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5 font-semibold">
                Series fiscales persistentes (<code>billing_series</code>). Código y tipo son inmutables tras crearse; el folio siguiente nunca retrocede.
              </p>
            ) : (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 font-semibold">
                {catalogRpcPending
                  ? 'Modo demostración local: aplica la migración 20261231062000 para persistir series y folios.'
                  : 'Catálogo temporal de demostración (solo local; no consume folios ni persiste en servidor).'}
              </p>
            )}
            {seriesError && (
              <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                {seriesError}
              </div>
            )}
            {seriesNotice && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
                {seriesNotice}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Serie</label>
                <input
                  type="text"
                  aria-label="Código serie"
                  disabled={Boolean(editingSeries && editingSeries.revision > 0)}
                  value={seriesForm.series}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, series: e.target.value.toUpperCase() }))}
                  placeholder="FA"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Folio Siguiente</label>
                <input
                  type="number"
                  min={editingSeries ? Number(editingSeries.next_folio || 1) : 1}
                  aria-label="Folio siguiente"
                  value={seriesForm.next_folio}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, next_folio: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Tipo CFDI</label>
                <select
                  aria-label="Tipo serie"
                  disabled={Boolean(editingSeries && editingSeries.revision > 0)}
                  value={seriesForm.type}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white disabled:bg-slate-100"
                >
                  {CFDI_TYPES.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">CP Expedición</label>
                <input
                  type="text"
                  maxLength={5}
                  aria-label="CP expedición serie"
                  value={seriesForm.expedition_zip}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, expedition_zip: e.target.value }))}
                  placeholder="25000"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Etiqueta</label>
                <input
                  type="text"
                  aria-label="Etiqueta serie"
                  value={seriesForm.label}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, label: e.target.value }))}
                  placeholder="Facturación General"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200"
                />
              </div>
              <label className="col-span-2 inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seriesForm.active !== false}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, active: e.target.checked }))}
                  className="accent-[#6a9a04]"
                />
                <span>Serie activa para preparación CFDI</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={!canCapture || seriesSaving}
              className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
            >
              {seriesSaving
                ? 'Guardando...'
                : serverSeriesMode
                ? editingSeries
                  ? 'Actualizar serie fiscal'
                  : 'Guardar serie fiscal'
                : editingSeries
                ? 'Actualizar serie (borrador local)'
                : 'Registrar serie (borrador local)'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                Series Configuradas ({serverSeriesMode ? serverSeriesTotal ?? seriesList.length : seriesList.length})
              </h3>
              {serverSeriesMode && (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    disabled={serverSeriesCursors.length <= 1 || serverSeriesLoading}
                    onClick={() => {
                      const prevStack = serverSeriesCursors.slice(0, -1);
                      setServerSeriesCursors(prevStack);
                      fetchServerSeriesPage({ after: prevStack[prevStack.length - 1] ?? null });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold border-none cursor-pointer disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3 h-3" /> Anterior
                  </button>
                  <span className="font-bold text-slate-500">Pág. {serverSeriesCursors.length}</span>
                  <button
                    type="button"
                    disabled={!serverSeriesNextCursor || serverSeriesLoading}
                    onClick={() => {
                      if (!serverSeriesNextCursor) return;
                      setServerSeriesCursors((prev) => [...prev, serverSeriesNextCursor]);
                      fetchServerSeriesPage({ after: serverSeriesNextCursor });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 text-white font-bold border-none cursor-pointer disabled:opacity-40"
                  >
                    Siguiente <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
            {seriesList.map((s) => (
              <div
                key={s.id}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <p className="font-mono font-black text-slate-900">
                    Serie {s.series} · Siguiente folio: #{s.next_folio} · Tipo {s.type}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {s.label} · Lugar de expedición CP {s.expedition_zip}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      s.active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {s.active !== false ? 'Activa' : 'Inactiva'}
                  </span>
                  {canCapture && (
                    <button
                      type="button"
                      onClick={() => handleEditSeries(s)}
                      className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 cursor-pointer"
                    >
                      Editar
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PEDIMENTO ALLOCATION PICKER MODAL */}
      {pickerLine && (() => {
        const serverSt = pickerLine.product_id ? serverCustomsByProductId[pickerLine.product_id] : null;
        const usingServerPools = Boolean(serverSt && serverSt.loaded && !serverSt.rpcMissing && !serverSt.error);
        const pickerPools = computeRemainingPoolsForLine(
          effectiveAvailablePoolsBySku,
          pickerLine.sku,
          lines,
          pickerLine.id
        );
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Selector de Pedimentos"
            className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          >
            <div className="w-full max-w-3xl">
              <PedimentoAllocationPicker
                sku={pickerLine.sku}
                description={pickerLine.description}
                unitLabel={pickerLine.unit_label || 'PZA'}
                unitKey={pickerLine.unit_key || 'H87'}
                procedencia={
                  pickerLine.procedencia || (pickerLine.requires_pedimento ? 'imported' : 'national')
                }
                requestedQty={Number(pickerLine.quantity)}
                pools={pickerPools}
                allocationsById={pickerLine.allocationsById || {}}
                mode={usingServerPools ? 'manual' : pickerLine.allocationMode || 'mixed'}
                documentType="facturacion"
                inheritedAllocations={pickerLine.inheritedAllocations}
                sourceRemisionFolio={pickerLine.sourceRemisionFolio}
                lockedReservation={Boolean(pendingPrepare?.result)}
                hasConfirmedDates={usingServerPools ? false : null}
                serverAvailableTotal={usingServerPools ? serverSt.available : null}
                loading={Boolean(serverSt?.loading)}
                canLoadMore={Boolean(usingServerPools && serverSt.nextCursor)}
                onLoadMore={
                  usingServerPools && serverSt.nextCursor && pickerLine.product_id
                    ? () => fetchCustomsOptionsPage(pickerLine.product_id, serverSt.nextCursor, true)
                    : null
                }
                onChange={(nextMap) =>
                  handleUpdateLine(pickerLine.id, { allocationsById: nextMap, autoAssignedSingle: false })
                }
                onModeChange={(nextMode) => handleUpdateLine(pickerLine.id, { allocationMode: nextMode })}
                onConfirm={(nextMap) => {
                  handleUpdateLine(pickerLine.id, { allocationsById: nextMap, autoAssignedSingle: false });
                  setPickerLineId(null);
                }}
                onCancel={() => setPickerLineId(null)}
              />
            </div>
          </div>
        );
      })()}

      {/* CFDI 4.0 PRINT PREVIEW MODAL */}
      {showPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vista previa de factura CFDI 4.0"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden text-xs max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-[#a3e635]" />
                <div>
                  <h3 className="font-black text-sm">Vista Previa · Representación Impresa CFDI 4.0</h3>
                  <p className="text-[11px] text-slate-300">
                    AMBIENTE TEST · BORRADOR LOCAL SIN TIMBRAR NI VALIDEZ FISCAL
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar vista previa"
                onClick={() => setShowPreview(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border-none cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Emisor & Folio */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-[10px] font-extrabold uppercase text-slate-400">Emisor</p>
                  <p className="text-base font-black text-slate-950">{issuerLabel}</p>
                  <p className="font-mono text-slate-600">RFC: {issuerRfc}</p>
                  <p className="text-[11px] text-slate-500">
                    Lugar de expedición: CP {selectedSeries?.expedition_zip || '—'}
                  </p>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2.5 py-1 rounded-full bg-amber-100 text-amber-950 font-black text-[10px] border border-amber-300 mb-1">
                    BORRADOR TEST · SIN TIMBRAR
                  </span>
                  <p className="font-mono text-lg font-black text-slate-950">
                    {selectedSeries?.series || '—'}-{selectedSeries?.next_folio || 1}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Tipo {selectedSeries?.type || 'I'} · {paymentMethod} · Forma {paymentMethod === 'PPD' ? '99' : paymentForm} · Uso {cfdiUse}
                  </p>
                </div>
              </div>

              {/* Receptor */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <p className="text-[10px] font-extrabold uppercase text-slate-400">Receptor</p>
                  <p className="font-black text-slate-900">{selectedClient?.legal_name || 'Sin cliente'}</p>
                  <p className="font-mono text-slate-600">RFC: {selectedClient?.tax_id || '—'}</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[10px] font-extrabold uppercase text-slate-400">Datos Fiscales SAT</p>
                  <p className="text-slate-700">
                    Régimen: <strong>{selectedClient?.tax_system || '—'}</strong> · CP:{' '}
                    <strong className="font-mono">{selectedClient?.zip || '—'}</strong>
                  </p>
                  <p className="text-slate-500">{selectedClient?.email || 'Sin correo'}</p>
                </div>
              </div>

              {/* Referencias de Remisiones / Tickets de Origen (control interno, no se timbra al SAT) */}
              {draftOriginMeta?.folios?.length > 0 && (
                <div className="p-3 rounded-2xl bg-sky-50 border border-sky-200 text-sky-950 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase text-sky-700">
                      Referencias de origen (control interno · no altera el XML SAT)
                    </p>
                    <p className="font-mono font-black text-xs text-sky-950">
                      {draftOriginMeta.channel}: {draftOriginMeta.folios.join(', ')}
                    </p>
                  </div>
                  {draftOriginMeta.commercialClients?.length > 0 && (
                    <span className="text-[11px] text-sky-800 font-semibold">
                      Comercial: {draftOriginMeta.commercialClients.join(' / ')}
                    </span>
                  )}
                </div>
              )}

              {/* Conceptos + Información Aduanera */}
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-400">
                      <th className="py-2 px-3">Cant.</th>
                      <th className="py-2 px-3">Clave / Unidad</th>
                      <th className="py-2 px-3">Descripción e Información Aduanera</th>
                      <th className="py-2 px-3 text-right">P. Unitario (sin IVA)</th>
                      <th className="py-2 px-3 text-right">Importe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftEvaluation.payload.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3 font-mono font-bold">{fmtInt(item.quantity)}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                          {item.product.product_key} / {item.product.unit_key}
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-bold text-slate-900">{item.product.description}</p>
                            {item.source_remision_folio && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 font-mono text-[9px] font-extrabold">
                                Ref: {item.source_remision_folio}
                              </span>
                            )}
                          </div>
                          {item.customs_allocations.length > 0 && (
                            <div className="space-y-0.5 pt-0.5">
                              {item.customs_allocations.map((c, ci) => (
                                <p key={ci} className="font-mono text-[10px] text-slate-600 whitespace-pre">
                                  Pedimento: <strong>{c.pedimento}</strong> ({fmtInt(c.qty)} u.)
                                  {c.inherited_from_remision ? ' · Heredado Remisión' : ''}
                                </p>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          <span className="font-bold text-slate-900">
                            {fmtMoney(item.product.price_net ?? item.product.price, currency)}
                          </span>
                          {item.product.tax_included && (
                            <span className="block text-[9px] text-slate-400">
                              IVA inc. origen: {fmtMoney(item.product.price, currency)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black">
                          {fmtMoney(draftEvaluation.totals.lines[idx]?.calc.tax_base || 0, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="flex justify-end">
                <div className="w-full max-w-xs space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Subtotal</span>
                    <span className="font-mono font-bold">{fmtMoney(draftEvaluation.totals.subtotal, currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">IVA Trasladado</span>
                    <span className="font-mono font-bold">{fmtMoney(draftEvaluation.totals.iva_transferred, currency)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-black pt-1.5 border-t border-slate-200">
                    <span>Total</span>
                    <span className="font-mono">{fmtMoney(draftEvaluation.totals.total, currency)}</span>
                  </div>
                </div>
              </div>

              {/* Collapsible Facturapi v2 JSON Preview */}
              {canCapture && <div className="space-y-2">
                <button type="button" disabled={pdfBusy||!draftEvaluation.valid} onClick={downloadTestPdf}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-white text-xs font-bold disabled:opacity-40">
                  {pdfBusy?'Generando PDF…':'Descargar PDF de Facturapi TEST'}
                </button>
                <p className="text-xs text-slate-600">Solo datos de demostración. No consume folio, reserva mercancía ni timbra.</p>
                {pdfError && <p role="alert" className="text-xs text-red-700">{pdfError}</p>}
              </div>}
              <details className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                <summary className="cursor-pointer font-extrabold text-slate-700 flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>Ver borrador interno con asignaciones de pedimentos</span>
                </summary>
                <pre className="mt-2 max-h-56 overflow-auto bg-slate-900 text-slate-100 p-3 rounded-xl text-[10px]">
                  {JSON.stringify(draftEvaluation.payload, null, 2)}
                </pre>
              </details>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CatalogReview({kind,load,distributors,edit,prepare}){
 const [result,setResult]=useState(null);
 const [attempt,retry]=useState(0);
 useEffect(()=>{
   let current=true;
   setResult(null);
   async function readAll(){
     const audit=kind==='audit', records=new Map(), cursors=new Set();
     let after=null,total=null;
     do {
       if(cursors.has(after))throw Error();
       cursors.add(after);
       const res=await load({kind:audit?'products':'clients',filters:{},limit:100,after});
       if(!current)return;
       if(!res.ok || !Array.isArray(res.data?.items))throw Error();
       const {items,total_count,next_cursor}=res.data;
       if(total===null)total=Number(total_count);
       if(total!==Number(total_count))throw Error();
       for(const item of items){
         if(!item.id||records.has(item.id))throw Error();
         records.set(item.id,audit?normalizeBillingProductRow(item):normalizeBillingClientRow(item));
       }
       after=next_cursor;
     }while(after);
     if(records.size!==total)throw Error();
     let pools=[];
     if(audit){
       const {createClient}=await import('@/utils/supabase/client');
       const db=createClient();
       const opening=await fetchAllCustomsOpeningPages(args=>db.rpc('customs_read',args));
       if(!opening.ok||!opening.active||opening.incomplete||!opening.countMatchesTotals)throw Error();
       pools=opening.items;
     }
     if(current)setResult({records:Array.from(records.values()),pools});
   }
   readAll().catch(()=>{if(current)setResult({error:true})});
   return ()=>{current=false};
 },[kind,attempt,load]);
 if(!result)return <p>Consultando todas las páginas…</p>;
 if(result.error)return <p role="alert">No se pudo verificar el catálogo completo. <button onClick={()=>retry(n=>n+1)}>Reintentar</button></p>;
 return kind==='audit'?<AuditoriaProductosFiscalesView products={result.records} customsPools={result.pools}/>:
 <ClientesFiscalesDirectorioPanel clients={result.records} distributors={distributors} onEditClient={edit}
 onLoadXmlProposalToForm={p=>prepare(p)} onSelectDistributorForNewReceptor={d=>prepare({},d.distributor_id)}/>;
}

function TestFollowup({row,refresh}){
  const [busy,setBusy]=useState(false);
  const [amount,setAmount]=useState('');
  const [message,setMessage]=useState('');
  const [reason,setReason]=useState('');
  const [quote,setQuote]=useState(null);
  const [form,setForm]=useState('');
  const [date,setDate]=useState('');
  const payments=row.payments||[];
  const pending=payments.some(p=>!p.uuid);
  const remaining=Math.round((Number(row.total)-payments.filter(p=>p.uuid).reduce((s,p)=>s+Number(p.amount),0))*100)/100;
  async function run(action,op){
    if(action==='rep_retry'&&!window.confirm('Reintentar el mismo REP en TEST con la misma referencia?'))return;
    if(action==='rep_issue'&&!window.confirm('¿Emitir REP TEST por MXN '+amount+' para '+row.series+'-'+row.folio+'?'))return;
    if(busy)return;
    if(action==='cancel_test'&&!window.confirm('¿Cancelar en Facturapi TEST '+row.series+'-'+row.folio+' con motivo '+reason+'? Los saldos se liberan al confirmarse.'))return;
    setBusy(true);setMessage('');
    try{
      const res=await fetch('/api/contabilidad/facturapi/test/emision',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,request_id:row.request_id,amount,motive:reason,form,paid_at:date?new Date(date).toISOString():undefined,n:quote?.installment,prior:quote?.before,op:op||quote?.op,confirm_uuid:['rep_retry','rep_issue','cancel_test'].includes(action)?row.uuid:undefined})});
      if(res.status!==200)throw Error();
      const x=await res.json();
      if(x.warning){setMessage(x.warning);return;}
      if(action==='rep_balance')setQuote({...x,op:crypto.randomUUID()});
      if(x.uuid){setMessage('REP TEST '+x.uuid);setQuote(null);setAmount('');return;}
      setMessage(action==='rep_balance'?'Parcialidad '+x.installment+' · Anterior $'+x.before.toFixed(2)+' · Restante $'+x.after.toFixed(2)+' MXN · Sin emitir':({
        pending:'Pendiente de aceptación',rejected:'Rechazada',expired:'Vencida',canceled:'Cancelado en TEST',unknown:'Sin cancelación confirmada'
      })[x.state]);
    }catch{setQuote(null);setMessage(action==='rep_balance'?'Verifica importe y saldo PPD.':'Sin confirmación. Consulta el estado antes de continuar.');}
    finally{setBusy(false);refresh(v=>v+1);}
  }
  if(row.status==='canceled')return <small>Cancelado TEST · Liberación confirmada</small>;
  return <details className="text-xs text-left whitespace-normal p-2"><summary>Seguimiento TEST</summary>
    {row.payment_method==='PPD'&&<div className="grid gap-2"><b>Saldo local {remaining.toFixed(2)} MXN</b>{payments.map(p=><div key={p.op}>Parcialidad {p.n} · {p.amount} · {p.uuid||<><button disabled={busy} onClick={()=>run('rep_status',p.op)}>Recuperar REP</button>{message==='Sin REP encontrado. Borrador aceptado.'&&<button disabled={busy} onClick={()=>run('rep_retry',p.op)}>Reintentar mismo REP TEST</button>}</>}</div>)}{!pending&&remaining>0&&<><input aria-label="Abono MXN" placeholder="Abono MXN" disabled={busy} value={amount} onChange={e=>{setQuote(null);setAmount(e.target.value);setMessage('')}}/>
      <button disabled={busy||!amount} onClick={()=>run('rep_balance')}>Consultar parcialidad sin emitir</button>
      {quote&&<><select aria-label="Forma de pago REP" value={form} onChange={e=>setForm(e.target.value)}><option value="">Forma de pago</option><option value="01">Efectivo</option><option value="03">Transferencia</option><option value="04">Crédito</option><option value="28">Débito</option></select>
      <label>Fecha y hora local del pago<input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label>
      <button disabled={busy||!date||!form} onClick={()=>run('rep_issue')}>Emitir complemento TEST</button></>}
      </>}</div>}
    {row.payment_method==='PUE'&&!row.is_global&&!row.cancel_state&&<div>
      <select aria-label="Motivo TEST" value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}>
        <option value="">Selecciona motivo</option><option value="02">02 · Error sin relación</option><option value="03">03 · Operación no realizada</option>
      </select>
      <button className="text-red-700" disabled={!reason||busy} onClick={()=>run('cancel_test')}>Cancelar en TEST</button>
    </div>}
    <button disabled={busy} onClick={()=>run('cancel_status')}>Consultar cancelación</button>
    <p role="status">{busy?'Consultando…':message||({pending:'En espera',unknown:'Por confirmar',expired:'Vencida',rejected:'Rechazada'})[row.cancel_state]}</p>
  </details>
}
