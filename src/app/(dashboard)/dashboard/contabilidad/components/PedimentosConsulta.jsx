'use client';
import React,{useEffect,useMemo,useState} from 'react';
import {createClient} from '@/utils/supabase/client';
import {fetchInquiry,inquiryParts} from '@/lib/customs-inquiry.mjs';
import {parseCustomsNumber} from '@/lib/customs-number.mjs';
import CustomsReconcileView from './CustomsReconcileView';

const fmt=n=>Number(n).toLocaleString('es-MX');
const norm=s=>String(s??'').toUpperCase().replace(/\s/g,'');
const size=50;
export default function PedimentosConsulta({canCapture,onRunCustomsDiagnostic,startWithReconciliation=false}){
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
    {view==='Apertura TEST'?<OpeningBalances/>:view==='Conciliar XLS / CSV'?<CustomsReconcileView localOnly={startWithReconciliation} {...diagnostic} loading={busy} canCapture={canCapture} onRunDiagnostic={run} onClearDiagnostic={()=>setDiagnostic(null)}/>:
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

function OpeningBalances(){
  const [query,setQuery]=useState('');
  const [request,setRequest]=useState({filter:'',pages:[0]});
  const [result,setResult]=useState(null);
  const [failed,setFailed]=useState(false);
  const {pages,filter,rev}=request;
  useEffect(()=>{
    let current=true;
    setResult(null);setFailed(false);
    async function read(){
      const args={p_after:pages.at(-1),p_limit:50,p_rev:rev??null};
      if(filter)args[/^[0-9]{15}$/.test(filter)?'p_number':'p_sku']=filter;
      const {data,error}=await createClient().rpc('customs_read',args);
      if(error||!Array.isArray(data?.items))throw Error();
      if(current)setResult(data);
    }
    read().catch(()=>{if(current)setFailed(true)});
    return ()=>{current=false};
  },[request]);
  return <div className="rounded-2xl border bg-white p-5 space-y-4 text-sm">
    <h2 className="font-bold text-lg">Saldos documentales · Apertura TEST</h2>
    <p>Consulta guardada en el laboratorio. Las unidades se muestran por separado. Para facturar se requiere además el producto con su ficha fiscal.</p>
    <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();setRequest({filter:norm(query),pages:[0]})}}>
      <input className="border rounded-xl px-3 py-2 w-72" aria-label="SKU o pedimento completo" placeholder="SKU o pedimento completo" value={query} onChange={e=>setQuery(e.target.value)}/>
      <button className="bg-slate-900 text-white rounded-xl px-4">Buscar</button>
      <button type="button" className="border rounded-xl px-4" onClick={()=>{setQuery('');setRequest({filter:'',pages:[0]})}}>Ver todos</button>
    </form>
    {failed?<p role="alert">No se pudo consultar la apertura. Vuelve a buscar.</p>:!result?<p>Consultando saldos…</p>:<>
      <p className="font-bold">Revisión {result.rev} · {result.active?'Activa en TEST':'Sin activar'} · Corte {new Date(result.cutoff).toLocaleDateString('es-MX',{timeZone:'America/Monterrey'})}</p>
      {result.totals.map(t=><div key={t.unit} className="rounded-xl bg-emerald-50 p-3"><strong>{fmt(t.available)} {t.unit} disponibles</strong> · {fmt(t.reserved)} reservadas · {fmt(t.billed)} facturadas · {fmt(t.pools)} partidas</div>)}
      {!result.items.length?<p>Sin coincidencias.</p>:<div className="overflow-auto"><table className="w-full text-left text-xs">
        <thead><tr>{['Pedimento','Código','SKU asociados','Inicial','Reserva','Facturado','Disponible'].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead>
        <tbody>{result.items.map(p=><tr key={p.id} className="border-t"><td className="p-2 font-mono whitespace-pre">{parseCustomsNumber(p.number).formatted}</td><td>{p.code}</td><td>{p.skus.join(' / ')}</td><td>{fmt(p.qty)}</td><td>{fmt(p.reserved)}</td><td>{fmt(p.billed)}</td><td className="font-bold">{fmt(p.available)} {p.unit}</td></tr>)}</tbody>
      </table></div>}
      <div className="flex gap-4"><button className="disabled:opacity-40" disabled={pages.length===1} onClick={()=>setRequest({filter,rev:result.rev,pages:pages.slice(0,-1)})}>Anterior</button>Página {pages.length}<button className="disabled:opacity-40" disabled={!result.next_cursor} onClick={()=>setRequest({filter,rev:result.rev,pages:[...pages,result.next_cursor]})}>Siguiente</button></div>
    </>}
  </div>
}
