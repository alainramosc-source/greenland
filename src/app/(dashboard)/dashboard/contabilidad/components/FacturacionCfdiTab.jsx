'use client';
import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Eye,
  FileCheck2,
  FileCode2,
  FileMinus2,
  FilePlus2,
  FileText,
  FlaskConical,
  Hash,
  History,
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
import { formatSatPedimento } from '@/lib/accounting-customs.mjs';
import {
  CFDI_PAGE_SIZE,
  CFDI_TYPES,
  CFDI_PAYMENT_METHODS,
  CFDI_PAYMENT_FORMS,
  CFDI_USES,
  CFDI_TAX_REGIMES,
  CFDI_TAX_OBJECTS,
  CFDI_STATUS_META,
  validateCfdiClient,
  validateCfdiSeries,
  autoDistributePedimentosFifo,
  resolveSinglePedimentoAutoAssign,
  validatePedimentoAllocations,
  computeRemainingPoolsForLine,
  buildDraftLinesFromRemisiones,
  buildFacturapiDraftPayload,
  summarizeCfdiHistory,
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

export default function FacturacionCfdiTab({
  organization = null,
  canCapture = false,
}) {
  const seed = useMemo(() => createSyntheticCfdiPreviewData(), []);
  const billingCenter = useMemo(() => createSyntheticBillingCenterData(), []);

  const [subView, setSubView] = useState('nueva'); // 'remisiones' | 'mostrador' | 'pro' | 'nueva' | 'historial' | 'complementos' | 'notas_credito' | 'clientes' | 'series'
  const [clients, setClients] = useState(() => seed.clients);
  const [seriesList, setSeriesList] = useState(() => seed.series);
  const [history] = useState(() => seed.history);
  const [products] = useState(() => seed.products);
  const [availablePoolsBySku] = useState(() => seed.availablePoolsBySku);
  const [draftOriginMeta, setDraftOriginMeta] = useState(null); // { channel, folios, commercialClients, mode }

  // Invoice draft state
  const [selectedClientId, setSelectedClientId] = useState(() => seed.clients[1]?.id || seed.clients[0]?.id || '');
  const [selectedSeriesId, setSelectedSeriesId] = useState(() => seed.series[0]?.id || '');
  const [paymentMethod, setPaymentMethod] = useState('PUE');
  const [paymentForm, setPaymentForm] = useState('03');
  const [cfdiUse, setCfdiUse] = useState(() => seed.clients[1]?.default_use || 'G01');
  const [currency, setCurrency] = useState('MXN');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [lines, setLines] = useState(() => [
    buildInitialLineFromProduct(seed.products[0], seed.availablePoolsBySku, 100),
    buildInitialLineFromProduct(seed.products[1], seed.availablePoolsBySku, 25),
  ]);

  // Modal states
  const [pickerLineId, setPickerLineId] = useState(null);
  const [showPreview, setShowPreview] = useState(false);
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

  // Client form state
  const [clientForm, setClientForm] = useState({
    tax_id: '',
    legal_name: '',
    tax_system: '601',
    zip: '',
    default_use: 'G01',
    email: '',
  });
  const [clientError, setClientError] = useState(null);
  const [clientSearch, setClientSearch] = useState('');

  // Series form state
  const [seriesForm, setSeriesForm] = useState({
    series: '',
    type: 'I',
    next_folio: '1',
    expedition_zip: '',
    label: '',
  });
  const [seriesError, setSeriesError] = useState(null);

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
        availablePoolsBySku,
      }),
    [selectedClient, selectedSeries, paymentMethod, paymentForm, cfdiUse, currency, exchangeRate, lines, availablePoolsBySku]
  );

  const pickerLine = useMemo(() => lines.find((l) => l.id === pickerLineId) || null, [lines, pickerLineId]);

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

  const handleConvertRemisiones = ({ remisiones: chosen, qtyOverrides = {}, asPublicGeneral = false, mode = 'full' }) => {
    const built = buildDraftLinesFromRemisiones(chosen, qtyOverrides, availablePoolsBySku);
    if (!built.length) return;
    const ingSeries = seriesList.find((s) => s.active !== false && s.type === 'I');
    if (ingSeries) setSelectedSeriesId(ingSeries.id);
    if (asPublicGeneral) {
      handleSetPublicGeneral();
    } else if (chosen[0]?.fiscal_client_id && clients.some((c) => c.id === chosen[0].fiscal_client_id)) {
      handleSelectClient(chosen[0].fiscal_client_id);
    }
    setLines(built);
    setDraftOriginMeta({
      channel: 'Remisiones (Pedidos)',
      mode,
      folios: chosen.map((r) => r.order_folio),
      commercialClients: Array.from(new Set(chosen.map((r) => r.commercial_client))),
    });
    setSubView('nueva');
  };

  const handleConvertPosTickets = (tickets, asGlobal = false) => {
    const pseudoRemisiones = (tickets || []).map((t) => ({
      order_id: t.id,
      order_folio: t.folio,
      commercial_client: t.customer_label,
      items: t.items || [],
    }));
    const built = buildDraftLinesFromRemisiones(pseudoRemisiones, {}, availablePoolsBySku);
    if (!built.length) return;
    const ingSeries = seriesList.find((s) => s.active !== false && s.type === 'I');
    if (ingSeries) setSelectedSeriesId(ingSeries.id);
    if (asGlobal) handleSetPublicGeneral();
    setLines(built);
    setDraftOriginMeta({
      channel: asGlobal ? 'Factura Global Mostrador (POS)' : 'Venta Mostrador (POS)',
      mode: asGlobal ? 'global' : 'ticket',
      folios: (tickets || []).map((t) => t.folio),
      commercialClients: Array.from(new Set((tickets || []).map((t) => t.customer_label))),
    });
    setSubView('nueva');
  };

  const handleConvertProSale = (pro) => {
    const pseudoRem = {
      order_id: pro.id,
      order_folio: `${pro.warehouse} (${pro.period})`,
      commercial_client: pro.distributor_name,
      items: pro.items || [],
    };
    const built = buildDraftLinesFromRemisiones([pseudoRem], {}, availablePoolsBySku);
    if (!built.length) return;
    const ingSeries = seriesList.find((s) => s.active !== false && s.type === 'I');
    if (ingSeries) setSelectedSeriesId(ingSeries.id);
    if (pro.fiscal_client_id && clients.some((c) => c.id === pro.fiscal_client_id)) {
      handleSelectClient(pro.fiscal_client_id);
    }
    setLines(built);
    setDraftOriginMeta({
      channel: 'Consignación PRO · Ventas a Público',
      mode: 'pro',
      folios: [pseudoRem.order_folio],
      commercialClients: [pro.distributor_name],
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

  // Client creation
  const handleAddClient = (e) => {
    e.preventDefault();
    setClientError(null);
    const check = validateCfdiClient(clientForm);
    if (!check.valid) {
      setClientError(check.errors[0]);
      return;
    }
    const created = { ...check.cleaned, id: `cli-${Date.now()}` };
    setClients((prev) => [created, ...prev]);
    setClientForm({ tax_id: '', legal_name: '', tax_system: '601', zip: '', default_use: 'G01', email: '' });
  };

  // Series creation
  const handleAddSeries = (e) => {
    e.preventDefault();
    setSeriesError(null);
    const check = validateCfdiSeries({
      ...seriesForm,
      next_folio: Number.parseInt(seriesForm.next_folio, 10),
    });
    if (!check.valid) {
      setSeriesError(check.errors[0]);
      return;
    }
    if (seriesList.some((s) => s.series === check.cleaned.series)) {
      setSeriesError(`La serie ${check.cleaned.series} ya existe.`);
      return;
    }
    const created = { ...check.cleaned, id: `ser-${Date.now()}` };
    setSeriesList((prev) => [...prev, created]);
    setSeriesForm({ series: '', type: 'I', next_folio: '1', expedition_zip: '', label: '' });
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
  const filteredHistory = useMemo(() => {
    const q = histSearch.trim().toUpperCase();
    return history.filter((r) => {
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
                Facturación CFDI 4.0 · Ambiente TEST (Diseño Local)
              </span>
              <span className="text-[11px] font-bold text-indigo-800">Sin timbrado real ni consumo de saldos</span>
            </div>
            <p className="text-[11px] text-indigo-900 leading-relaxed">
              Esta pantalla opera en modo diseño local con datos sintéticos mientras se conecta el backend de Facturapi TEST, las reservas documentales de pedimentos y los catálogos en servidor. Ningún CFDI se timbra ni modifica inventarios.
            </p>
          </div>
        </div>
      </div>

      {/* Sub-view Navigation (Unified Billing Center inside Contabilidad) */}
      <div className="bg-white/90 border border-slate-200 rounded-2xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'remisiones', label: `Remisiones (${billingCenter.remisiones.length})`, icon: ClipboardList },
            { id: 'mostrador', label: `Mostrador (${billingCenter.posTickets.length})`, icon: Store },
            { id: 'pro', label: `Consignación PRO (${billingCenter.proConsignment.length})`, icon: Warehouse },
            { id: 'nueva', label: 'Nueva Factura CFDI 4.0', icon: FilePlus2 },
            { id: 'historial', label: `Historial (${history.length})`, icon: History },
            { id: 'complementos', label: `Complementos PPD (${billingCenter.ppdPendingRep.length})`, icon: Receipt },
            { id: 'notas_credito', label: 'Notas de Crédito', icon: FileMinus2 },
            { id: 'clientes', label: `Clientes Fiscales (${clients.length})`, icon: Users },
            { id: 'series', label: `Series y Folios (${seriesList.length})`, icon: Hash },
          ].map((tab) => {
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
        <FacturacionRemisionesView
          remisiones={billingCenter.remisiones}
          onConvertToInvoice={handleConvertRemisiones}
          onOpenHistoryFilter={(folio) => {
            setHistSearch(folio);
            setSubView('historial');
          }}
        />
      )}

      {/* SUBVIEWS CANALES: MOSTRADOR / CONSIGNACIÓN PRO / COMPLEMENTOS PPD / NOTAS DE CRÉDITO */}
      {['mostrador', 'pro', 'complementos', 'notas_credito'].includes(subView) && (
        <FacturacionCanalesView
          mode={subView}
          posTickets={billingCenter.posTickets}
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
                onClick={() => setDraftOriginMeta(null)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-sky-100 text-sky-900 font-bold border border-sky-200 cursor-pointer"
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
                onClick={handleSetPublicGeneral}
                className="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 text-[11px] font-extrabold cursor-pointer"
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
                  value={selectedClientId}
                  onChange={(e) => handleSelectClient(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900"
                >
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
                  value={selectedSeries?.id || ''}
                  onChange={(e) => setSelectedSeriesId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono font-bold text-slate-900"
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
                  value={cfdiUse}
                  onChange={(e) => setCfdiUse(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900"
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
                  Método de Pago
                </label>
                <select
                  aria-label="Método de pago"
                  value={paymentMethod}
                  onChange={(e) => handlePaymentMethodChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900"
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
                  Forma de Pago
                </label>
                <select
                  aria-label="Forma de pago"
                  value={paymentForm}
                  disabled={paymentMethod === 'PPD'}
                  onChange={(e) => setPaymentForm(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-900 disabled:bg-slate-100"
                >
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
                {products.map((prod) => (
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
                </button>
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
                      const pools = availablePoolsBySku[String(line.sku || '').toUpperCase()] || [];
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
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleHistory.map((r) => {
                    const meta = CFDI_STATUS_META[r.status] || CFDI_STATUS_META.draft;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 font-mono font-black text-slate-900 whitespace-nowrap">
                          {r.series}-{r.folio}{' '}
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">{r.type}</span>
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
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBVIEW 3: CLIENTES FISCALES CONFIGURABLES */}
      {subView === 'clientes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleAddClient}
            className="lg:col-span-5 bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs"
          >
            <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
              Alta de Cliente Fiscal (CFDI 4.0)
            </h3>
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 font-semibold">
              Catálogo temporal de demostración (solo en memoria del navegador; no se guarda en base de datos ni se envía al PDF TEST externo).
            </p>
            {clientError && (
              <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                {clientError}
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
              disabled={!canCapture}
              className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
            >
              Agregar cliente (borrador local)
            </button>
          </form>

          <div className="lg:col-span-7 bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
                Catálogo de Clientes Fiscales ({filteredClients.length})
              </h3>
              <input
                type="text"
                aria-label="Buscar cliente fiscal"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="Buscar RFC o razón social..."
                className="px-2.5 py-1 rounded-xl border border-slate-200 font-mono text-xs"
              />
            </div>
            <div className="space-y-2">
              {filteredClients.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-black text-slate-900">{c.legal_name}</p>
                    <p className="font-mono text-[11px] text-slate-600">
                      RFC: {c.tax_id} · Régimen {c.tax_system} · CP {c.zip} · Uso {c.default_use}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-500">{c.email || 'Sin correo'}</span>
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
            <h3 className="font-extrabold uppercase tracking-wider text-slate-700">Nueva Serie y Folio</h3>
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 font-semibold">
              Catálogo temporal de demostración (solo local; no consume folios ni persiste en servidor).
            </p>
            {seriesError && (
              <div role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                {seriesError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Serie</label>
                <input
                  type="text"
                  aria-label="Código serie"
                  value={seriesForm.series}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, series: e.target.value.toUpperCase() }))}
                  placeholder="FA"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 mb-1">Folio Siguiente</label>
                <input
                  type="number"
                  min="1"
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
                  value={seriesForm.type}
                  onChange={(e) => setSeriesForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white"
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
            </div>
            <button
              type="submit"
              disabled={!canCapture}
              className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold border-none cursor-pointer disabled:opacity-45"
            >
              Registrar serie (borrador local)
            </button>
          </form>

          <div className="lg:col-span-7 bg-white/90 border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5 text-xs">
            <h3 className="font-extrabold uppercase tracking-wider text-slate-700">
              Series Configuradas ({seriesList.length})
            </h3>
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
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                  {s.active !== false ? 'Activa' : 'Inactiva'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PEDIMENTO ALLOCATION PICKER MODAL */}
      {pickerLine && (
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
              requestedQty={Number(pickerLine.quantity)}
              pools={computeRemainingPoolsForLine(availablePoolsBySku, pickerLine.sku, lines, pickerLine.id)}
              allocationsById={pickerLine.allocationsById || {}}
              mode={pickerLine.allocationMode || 'mixed'}
              documentType="facturacion"
              inheritedAllocations={pickerLine.inheritedAllocations}
              sourceRemisionFolio={pickerLine.sourceRemisionFolio}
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
      )}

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

              {/* Conceptos + Información Aduanera */}
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-400">
                      <th className="py-2 px-3">Cant.</th>
                      <th className="py-2 px-3">Clave / Unidad</th>
                      <th className="py-2 px-3">Descripción e Información Aduanera</th>
                      <th className="py-2 px-3 text-right">P. Unitario</th>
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
                          <p className="font-bold text-slate-900">{item.product.description}</p>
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
                          {fmtMoney(item.product.price, currency)}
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
