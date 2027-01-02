'use client';
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { createClient } from '@/utils/supabase/client';
import { fetchInquiry, inquiryParts } from '@/lib/customs-inquiry.mjs';
import { parseCustomsNumber } from '@/lib/customs-number.mjs';
import {
  CUSTOMS_OPENING_FETCH_PAGE_SIZE,
  CUSTOMS_OPENING_UI_PAGE_SIZE,
  buildCustomsOpeningExcelSheets,
  fetchAllCustomsOpeningPages,
  filterCustomsOpeningPools,
  resolvePoolDescription,
  summarizeCustomsOpeningByUnit,
} from '@/lib/customs-opening-view.mjs';
import { decodeCustomsPedimento } from '@/lib/accounting-customs.mjs';
import { todayMX } from '@/utils/formatters';
import CustomsReconcileView from './CustomsReconcileView';

const fmt = (n) => Number(n ?? 0).toLocaleString('es-MX');
const norm = (s) => String(s ?? '').toUpperCase().replace(/\s/g, '');
const size = 50;

export default function PedimentosConsulta({canCapture,onRunCustomsDiagnostic,startWithReconciliation=false,productsBySku=null}){
  const [view,setView]=useState(startWithReconciliation ? 'Conciliar XLS / CSV' : 'Recepciones');
  const [data,setData]=useState(null), [error,setError]=useState('');
  const [refresh,setRefresh]=useState(0), [page,setPage]=useState(0), [search,setSearch]=useState('');
  const [diagnostic,setDiagnostic]=useState(null), [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!canCapture || view!=='Recepciones')return;
    let current=true;
    setData(null);setError('');setPage(0);
    fetchInquiry(createClient()).then(result=>{if(current)setData(result)})
      .catch(()=>{if(current)setError('No se pudo recuperar el corte completo. Vuelve a consultar.')});
    return ()=>{current=false};
  },[refresh,canCapture,view]);
  const rows=useMemo(()=> (data?.items||[]).flatMap(r=>{
    const parts=inquiryParts(r);
    return (parts.length?parts:[{number:null,qty:r.qty}]).map(p=>({
      id:r.id,op:r.operation_number,sku:r.sku,day:r.reception_date,qty:p.qty,
      number:p.number?parseCustomsNumber(p.number).formatted:'Por cotejar',
      invoice:p.evidence?.invoice,containers:p.evidence?.containers,ref:p.evidence?.reference
    }));
  }).sort((a,b)=>String(b.day).localeCompare(String(a.day))||String(a.sku).localeCompare(String(b.sku))),[data]);
  const filtered=useMemo(()=>rows.filter(r=>Object.values(r).some(v=>norm(v).includes(norm(search)))),[rows,search]);
  if(!canCapture)return <p>Sin acceso a la consulta de pedimentos.</p>;
  async function run(file,opts){
    setBusy(true);setDiagnostic(null);
    try{
      if(startWithReconciliation){
        const {previewLocalXls}=await import('@/lib/customs-local-preview.mjs');
        setDiagnostic({diagnostic:await previewLocalXls(file),fileName:file.name});
        return;
      }
      const res=await onRunCustomsDiagnostic(file,opts);
      setDiagnostic(res.ok?{diagnostic:res.data,fileName:file.name}:{error:{status:res.status,message:res.error}});
    } catch {setDiagnostic({error:{status:0,message:'Revisa que sea el XLS binario de Pedimentos de CONTPAQi, con una sola hoja y saldos válidos.'}})}
    finally{setBusy(false)}
  }
  return <section className="space-y-4 text-slate-800">
    <div className="flex flex-wrap gap-2 items-center">
      {['Recepciones','Conciliar XLS / CSV','Apertura TEST'].map(v=><button key={v} type="button" onClick={()=>setView(v)}
        className={'rounded-full px-4 py-2 text-xs font-bold '+(view===v?'bg-slate-900 text-white':'bg-white border')}>{v}</button>)}
      <span className="ml-auto text-xs font-bold text-emerald-800">Solo consulta</span>
    </div>
    {view==='Apertura TEST'?<OpeningBalances productsBySku={productsBySku}/>:view==='Conciliar XLS / CSV'?<CustomsReconcileView localOnly={startWithReconciliation} {...diagnostic} loading={busy} canCapture={canCapture} onRunDiagnostic={run} onClearDiagnostic={()=>setDiagnostic(null)}/>:
    <div className="rounded-2xl border bg-white/90 p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">Recepciones por pedimento</h2>
        <button type="button" className="rounded-full border px-3 py-1 text-xs" onClick={()=>setRefresh(n=>n+1)}>Actualizar</button>
      </div>
      <p className="text-sm text-slate-600">Entradas históricas de mercancía. Las cantidades recibidas no indican disponibilidad para facturar.</p>
      {error?<p role="alert">{error}</p>:!data?<p>Cargando recepciones…</p>:<>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[['Recepciones',new Set(data.items.map(i=>i.reception_id)).size],['Partidas',data.items.length],['Filas con pedimento',rows.filter(r=>r.number!=='Por cotejar').length],['Piezas recibidas',data.received]].map(([k,v])=>
            <div key={k} className="bg-emerald-50 rounded-xl p-3 text-xs">{k}<strong className="block mt-1 text-xl">{fmt(v)}</strong></div>)}
        </div>
        <input type="search" aria-label="Buscar en recepciones" className="border rounded-lg w-full px-3 py-2 text-sm" value={search}
          placeholder="Buscar operación, SKU, pedimento, contenedor o factura" onChange={e=>{setSearch(e.target.value);setPage(0)}}/>
        <div className="overflow-x-auto"><table className="w-full text-xs text-left whitespace-nowrap">
          <thead className="bg-slate-100"><tr>{['Fecha','Operación','SKU','Pedimento','Recibido','Referencia','Factura','Contenedores del pedimento'].map(t=><th className="p-3" key={t}>{t}</th>)}</tr></thead>
          <tbody>{filtered.slice(page*size,(page+1)*size).map(r=><tr key={r.id+r.number} className="border-b hover:bg-green-50">
            {[r.day,r.op,r.sku,r.number,fmt(r.qty),r.ref,r.invoice,r.containers].map((v,i)=><td key={i} className={'p-3 '+(i===3?'whitespace-pre font-mono font-bold':'')}>{v||'—'}</td>)}
          </tr>)}</tbody>
        </table></div>
        <div className="flex gap-4 items-center text-xs">
          <span className="mr-auto">{fmt(filtered.length)} filas · Página {page+1} de {Math.max(1,Math.ceil(filtered.length/size))}</span>
          <button type="button" className="disabled:opacity-40" disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button>
          <button type="button" className="disabled:opacity-40" disabled={(page+1)*size>=filtered.length} onClick={()=>setPage(page+1)}>Siguiente</button>
        </div>
        <p className="text-xs text-slate-500">La referencia, factura y contenedores aparecen cuando existe un desglose documental adicional.</p>
      </>}
    </div>}
  </section>;
}

export function OpeningBalances({ productsBySku: externalProductsBySku = null }) {
  const [query, setQuery] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('ALL'); // 'ALL' | 'AVAILABLE' | 'EXHAUSTED' | 'RESERVED' | 'BILLED'
  const [unitFilter, setUnitFilter] = useState('ALL');
  const [sharedOnly, setSharedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const [openingData, setOpeningData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState('');
  const [loadedProductsBySku, setLoadedProductsBySku] = useState({});

  const effectiveProductsBySku = externalProductsBySku || loadedProductsBySku;

  const loadFullOpening = useCallback(async () => {
    setLoading(true);
    setExportFeedback('');
    const client = createClient();

    // Fetch all pages of the pinned revision using cursor pagination (limit 100 per contract)
    const res = await fetchAllCustomsOpeningPages(
      (args) => client.rpc('customs_read', args),
      { pageSize: CUSTOMS_OPENING_FETCH_PAGE_SIZE }
    );

    // Optional read-only description map from products catalog (non-blocking)
    if (!externalProductsBySku) {
      try {
        const map={},seen=new Set();
        let after=null;
        do{
          if(seen.has(after))throw Error();
          seen.add(after);
          const {data,error}=await client.rpc('billing_catalog',{p_kind:'products',p_filters:{},p_after:after,p_limit:100});
          if(error||!Array.isArray(data?.items))throw Error();
          for(const p of data.items)map[String(p.sku).trim().toUpperCase()]={name:p.name};
          after=data.next_cursor;
        }while(after);
        setLoadedProductsBySku(map);
      } catch {
        setLoadedProductsBySku({});
        setExportFeedback('No fue posible cargar las descripciones. Consulta por SKU o pedimento.');
      }
    }
    setOpeningData(res.countMatchesTotals===false?{...res,incomplete:true,error:"El total recibido cambió. Actualiza el corte."}:res);
    setPage(1);
    setLoading(false);
  }, [externalProductsBySku]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await loadFullOpening();
    })();
    return () => {
      active = false;
    };
  }, [loadFullOpening, refreshTick]);

  const allItems = useMemo(() => (Array.isArray(openingData?.items) ? openingData.items : []), [openingData]);
  const unitSummariesAll = useMemo(
    () => summarizeCustomsOpeningByUnit(allItems, openingData?.totals || null),
    [allItems, openingData]
  );

  const filteredItems = useMemo(
    () =>
      filterCustomsOpeningPools(allItems, {
        query,
        availability: availabilityFilter,
        unit: unitFilter,
        sharedOnly,
        productsBySku: effectiveProductsBySku,
      }),
    [allItems, query, availabilityFilter, unitFilter, sharedOnly, effectiveProductsBySku]
  );

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / CUSTOMS_OPENING_UI_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleItems = filteredItems.slice(
    (safePage - 1) * CUSTOMS_OPENING_UI_PAGE_SIZE,
    safePage * CUSTOMS_OPENING_UI_PAGE_SIZE
  );

  const handleExportExcel = () => {
    if (!openingData) return;
    setExporting(true);
    setExportFeedback('');
    try {
      const targetItems = filteredItems;
      const { summaryRows, detailRows } = buildCustomsOpeningExcelSheets(targetItems, {
        rev: openingData.rev,
        active: openingData.active,
        cutoff: openingData.cutoff,
        incomplete: openingData.incomplete,
        productsBySku: effectiveProductsBySku,
      });

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Resumen por Unidad');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows), 'Detalle Apertura Documental');
      XLSX.writeFile(wb, `apertura_documental_rev${openingData.rev || 0}_${todayMX()}.xlsx`);
      setExportFeedback(
        openingData.incomplete
          ? `Excel generado con advertencia INCOMPLETO (${detailRows.length} partidas cargadas).`
          : `Excel completo exportado (${detailRows.length} partidas · PZA y SET separados).`
      );
    } catch (err) {
      setExportFeedback(`No se pudo exportar Excel: ${err?.message || 'error inesperado'}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="rounded-2xl border bg-white p-5 space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-lg text-slate-900">Saldos documentales · Apertura TEST</h2>
          <p className="text-xs text-slate-600">
            Consulta paginada sobre <code>customs_read</code>. Las unidades (PZA y SET) se muestran estrictamente por separado. Inventario físico y saldo documental son independientes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshTick((n) => n + 1)}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 cursor-pointer disabled:opacity-40"
          >
            Actualizar
          </button>
          <button
            type="button"
            disabled={loading || exporting || !openingData || filteredItems.length === 0}
            onClick={handleExportExcel}
            className="rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-1.5 text-xs font-extrabold border-none cursor-pointer disabled:opacity-40"
          >
            {exporting ? 'Exportando…' : `Exportar Excel completo (${fmt(filteredItems.length)})`}
          </button>
        </div>
      </div>

      {exportFeedback && (
        <p className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
          {exportFeedback}
        </p>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">Consultando todas las páginas de la apertura documental…</p>
      ) : !openingData ? (
        <p role="alert" className="text-xs text-rose-700 font-bold">
          No se pudo consultar la apertura. Vuelve a intentar.
        </p>
      ) : (
        <>
          {openingData.incomplete && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold"
            >
              Consulta incompleta (no definitiva): {openingData.error || 'Falló la lectura de una página del corte.'}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black text-slate-900">
              Revisión {openingData.rev} · {openingData.active ? 'Activa en TEST' : 'Bloqueada'}
            </span>
            {openingData.cutoff && (
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono">
                Corte {new Date(openingData.cutoff).toLocaleDateString('es-MX', { timeZone: 'America/Monterrey' })}
              </span>
            )}
            <span className="text-slate-500">
              ({openingData.pagesLoaded} página(s) leídas · {fmt(allItems.length)} partidas)
            </span>
          </div>

          {/* Strictly Separated Per-Unit Indicators (PZA vs SET — NEVER blended!) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {unitSummariesAll.map((u) => (
              <div
                key={u.unit}
                className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white font-mono text-[10px] font-black">
                    Unidad: {u.unit}
                  </span>
                  <span className="text-[11px] font-bold text-slate-600">
                    {fmt(u.pools)} partidas ({fmt(u.availablePools)} con saldo · {fmt(u.exhaustedPools)} agotadas)
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <span className="block font-sans text-[10px] font-bold text-slate-500">Saldo inicial</span>
                    <strong className="text-slate-900">{fmt(u.initial)} {u.unit}</strong>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <span className="block font-sans text-[10px] font-bold text-amber-700">Reservado</span>
                    <strong className="text-amber-800">{fmt(u.reserved)} {u.unit}</strong>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <span className="block font-sans text-[10px] font-bold text-indigo-700">Facturado</span>
                    <strong className="text-indigo-800">{fmt(u.billed)} {u.unit}</strong>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-200">
                    <span className="block font-sans text-[10px] font-bold text-emerald-700">Disponible</span>
                    <strong className="text-emerald-900">{fmt(u.available)} {u.unit}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Search & Filter Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
            <input
              type="search"
              aria-label="Buscar por SKU, descripción, pedimento o familia"
              placeholder="Buscar SKU, descripción, pedimento o familia..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 border border-slate-200 rounded-xl px-3 py-2 text-xs"
            />
            <select
              aria-label="Filtrar disponibilidad documental"
              value={availabilityFilter}
              onChange={(e) => {
                setAvailabilityFilter(e.target.value);
                setPage(1);
              }}
              className="border border-slate-200 rounded-xl px-2.5 py-2 bg-white font-bold text-xs"
            >
              <option value="ALL">Saldo: Todos ({fmt(allItems.length)})</option>
              <option value="AVAILABLE">Solo disponibles (&gt; 0)</option>
              <option value="EXHAUSTED">Solo agotados (0)</option>
              <option value="RESERVED">Con reserva (&gt; 0)</option>
              <option value="BILLED">Con facturado (&gt; 0)</option>
            </select>
            <select
              aria-label="Filtrar unidad documental"
              value={unitFilter}
              onChange={(e) => {
                setUnitFilter(e.target.value);
                setPage(1);
              }}
              className="border border-slate-200 rounded-xl px-2.5 py-2 bg-white font-bold text-xs"
            >
              <option value="ALL">Unidades: Todas (separadas)</option>
              {unitSummariesAll.map((u) => (
                <option key={u.unit} value={u.unit}>
                  Solo {u.unit} ({fmt(u.pools)})
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sharedOnly}
                onChange={(e) => {
                  setSharedOnly(e.target.checked);
                  setPage(1);
                }}
              />
              <span>Solo familias compartidas</span>
            </label>
          </div>

          {!visibleItems.length ? (
            <p className="text-xs text-slate-500 py-6 text-center">Sin coincidencias para los filtros seleccionados.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase text-slate-500">
                    {['Pedimento / Aduana', 'Familia / Código', 'SKUs / Descripción', 'Inicial', 'Reservado', 'Facturado', 'Disponible'].map((h) => (
                      <th className="p-2" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleItems.map((p) => {
                    const decoded = decodeCustomsPedimento(p.number);
                    const desc = resolvePoolDescription(p, effectiveProductsBySku);
                    const skus = Array.isArray(p.skus) ? p.skus : [];
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="p-2 whitespace-nowrap">
                          <p className="font-mono font-bold whitespace-pre text-slate-900">
                            {parseCustomsNumber(p.number).formatted}
                          </p>
                          {decoded && (
                            <p className="text-[10px] text-slate-500">
                              Aduana {decoded.officeCode} · {decoded.officeLabel}
                            </p>
                          )}
                        </td>
                        <td className="p-2 font-mono font-bold text-slate-800 whitespace-nowrap">
                          <p>{p.code}</p>
                          {skus.length > 1 && (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200 text-[9px] font-extrabold">
                              Familia ({skus.length} var.)
                            </span>
                          )}
                        </td>
                        <td className="p-2">
                          <p className="font-mono text-[11px] font-bold text-slate-700">{skus.join(' / ') || '—'}</p>
                          {desc && <p className="text-[10px] text-slate-500">{desc}</p>}
                        </td>
                        <td className="p-2 font-mono">{fmt(p.qty)}</td>
                        <td className="p-2 font-mono text-amber-800">{fmt(p.reserved)}</td>
                        <td className="p-2 font-mono text-indigo-800">{fmt(p.billed)}</td>
                        <td className="p-2 font-mono font-black text-slate-900 whitespace-nowrap">
                          {fmt(p.available)} {p.unit}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100">
            <span className="text-slate-600 font-bold">
              {fmt(filteredItems.length)} partidas filtradas · Página {safePage} de {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="px-3 py-1 rounded-lg bg-slate-100 font-bold disabled:opacity-40 cursor-pointer border-none"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </button>
              <button
                type="button"
                className="px-3 py-1 rounded-lg bg-slate-900 text-white font-bold disabled:opacity-40 cursor-pointer border-none"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Siguiente
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
