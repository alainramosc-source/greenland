'use client';
import React, {useEffect,useState,useRef} from 'react';
import {deriveGlobalPeriodFromTickets} from '@/lib/accounting-cfdi.mjs';

const money=n=>Number(n).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
const forms={'01':'01 · Efectivo','03':'03 · Transferencia','04':'04 · Tarjeta de crédito','28':'28 · Tarjeta de débito'};
const reasons={external_invoiced:'Facturado en CONTPAQi',review:'En revisión',eligible:'Incluido',invoiced:'Ya facturado',reserved:'Reservado',historical:'Histórico',partial:'Parcial'};
const btn='rounded-xl bg-slate-900 px-4 py-2 text-white font-bold disabled:opacity-40';
async function call(args){
 const {createClient}=await import('@/utils/supabase/client');
 const {data,error}=await createClient().rpc('lab_global_pos',args);
 if(error?.code==="P0001") throw Object.assign(new Error(error.message),{rejected:true}); if(error||!data) throw Error(error?.message||'No se pudo consultar el corte');
 return data;
}
export default function GlobalPosTest({scope,series,issue,download,onDone}){
 const key='global-pos-test-v1'+scope;
 const [job,setJob]=useState(null),[ready,setReady]=useState(false);
 const [month,setMonth]=useState(()=>{const p=deriveGlobalPeriodFromTickets();return p.year+'-'+p.month});
 const [review,setReview]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [confirmed,confirm]=useState(false),[pages,setPages]=useState([null]),[receipt,setReceipt]=useState(null);
 const [validated,validate]=useState(false);
 const lock=useRef(false);
 useEffect(()=>{
  try{const saved=JSON.parse(localStorage.getItem(key));if(saved){setJob(saved);setMonth(saved.period)}setReady(true)}
  catch{setError('No se pudo recuperar la sesión de Factura Global.')}
 },[key]);
 function persist(next){localStorage.setItem(key,JSON.stringify(next));setJob(next)}
 async function run(fn){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{await fn()}catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
 }
 function refresh(stack){return run(async()=>{
  const data=await call({p_period:month,p_after:stack.at(-1)});
  if(stack.length>1 && review.snapshot!==data.snapshot){setReview(null);throw Error('El corte cambió. Vuelve a revisar el mes.')}
  setReview(data);setPages(stack)
 })}
 function reserve(){return run(async()=>{
  const next=job||{period:month,id:crypto.randomUUID(),series:series.id,label:series.series,zip:series.expedition_zip,
   snapshot:review.snapshot,total:review.total,form:review.form,count:review.count,phase:'preparing'};
  persist(next);
  let result;try{ result=await call({p_period:next.period,p_request:next.id,p_series:next.series,p_snapshot:next.snapshot}); }catch(e){if(e.rejected){localStorage.removeItem(key);setJob(null);setReview(null)}throw e}
  persist({...next,phase:result.state==='reserved'?'reserved':'status'});
 })}
 function send(check,retry=false){return run(async()=>{
  const args={request_id:job.id,action:check?'status':'issue',payment_method:'PUE',payment_form:job.form,use:'S01'};
  if(!check){if(!confirmed||job.phase!=='reserved')return;args.confirm_test=true;persist({...job,phase:'status'})}
  if(retry){if(!validated||!confirmed)return;args.action='retry_global';args.confirm_test=true;validate(false);confirm(false)}
  const res=await issue(args);
  if(!res.ok)throw Error(res.error||'Resultado pendiente. Consulta de nuevo.');
  setReceipt(res.data);localStorage.removeItem(key);onDone(job.id,res.data);
 })}
 return <section className="bg-white border rounded-2xl p-5 space-y-4 text-sm">
  <h2 className="font-black text-lg">Factura global mensual · Mostrador TEST</h2>
  <p>Solo tickets nacionales pendientes con IVA 16% y pago identificado. Se incluyen todas las páginas del mes en horario de Monterrey.</p>
  <div className="flex flex-wrap gap-3 items-center">
   <input aria-label="Mes de cierre" className="border rounded-xl p-2" type="month" value={month} disabled={busy||!!job} onChange={e=>{setMonth(e.target.value);setReview(null);setError('')}}/>
   {!job&&<button className={btn} disabled={!ready||busy||!month} onClick={()=>refresh([null])}>Revisar mes</button>}
   <b>PÚBLICO EN GENERAL · XAXX010101000 · 616 · S01 · PUE</b>
  </div>
  {review&&!job&&<>
   <div className="bg-sky-50 rounded-xl p-4">Incluidos {review.count} · Excluidos {review.excluded} · En revisión {review.blocked} · <b>{money(review.total)} MXN</b> · {forms[review.form]||'Sin pago seleccionado'} · Serie {series?.series} · CP {series?.expedition_zip}</div>
   {review.deciding_ticket&&<div className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{review.breakdown.map(g=><div className="border rounded-xl p-3" key={g.form}>
     <b>{forms[g.form]}</b><p>{g.tickets} {g.tickets===1?'ticket':'tickets'} · {money(g.amount)}</p>
    </div>)}</div>
    <p>Forma de pago del CFDI según el ticket de mayor importe · <b>{review.deciding_ticket} · {forms[review.form]}</b>. En empate se usa el primer folio en orden alfabético.</p>
   </div>}
   <table className="w-full text-left"><thead><tr><th>Ticket</th><th>Pago</th><th>Importe</th><th>Estado</th></tr></thead>
    <tbody>{review.items.map(t=><tr key={t.id} className="border-t"><td className="py-2">{t.ticket}</td><td>{forms[t.form]||'Revisar'}</td><td>{money(t.gross)}</td><td>{reasons[t.reason]||t.reason}</td></tr>)}</tbody></table>
   <div className="flex gap-3">
   {pages.length>1&&<button disabled={busy} onClick={()=>refresh(pages.slice(0,-1))}>Anterior</button>}
   {review.next_cursor&&<button disabled={busy} onClick={()=>refresh([...pages,review.next_cursor])}>Siguiente</button>}
   <button className={btn} disabled={busy||!series?.id||!review.count||!!review.blocked||!forms[review.form]} onClick={reserve}>Reservar todos los incluidos · TEST</button></div>
  </>}
  {job&&!receipt&&<div className="p-4 bg-amber-50 rounded-xl space-y-3">
   <p>{job.period} · {job.count} ticket(s) · {money(job.total)} MXN · {forms[job.form]} · Serie {job.label} · CP {job.zip}</p>
   {job.phase==='preparing'?<button disabled={busy} className={btn} onClick={reserve}>Recuperar reserva con el mismo identificador</button>:job.phase==='reserved'?<>
    <label className="block"><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/> Confirmo emitir la global en Facturapi TEST, sin validez fiscal</label>
    <button className={btn} disabled={busy||!confirmed} onClick={()=>send(false)}>Emitir global TEST</button>
   </>:<><button className={btn} disabled={busy} onClick={()=>send(true)}>Consultar resultado</button>
    <button className={btn} disabled={busy} onClick={()=>run(async()=>{
      const response=await issue({action:'preview_global',request_id:job.id});
      validate(response.data?.preview_ok===true);confirm(false);
      setError(response.error||'Revisa el estado de la solicitud.');
    })}>Validar borrador sin emitir</button>
    {validated&&<div className="mt-3 space-y-2">
     <label className="block"><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/> Confirmo reintentar la global TEST con el mismo folio y la misma reserva</label>
     <button className={btn} disabled={busy||!confirmed} onClick={()=>send(true,true)}>Reintentar global corregida · TEST</button>
    </div>}</>}
  </div>}
  {receipt&&<div className="space-y-3"><p>Emitida TEST · {receipt.series}-{receipt.folio} · {receipt.uuid}</p>
   <button className={btn} onClick={()=>download(job.id,'zip',receipt.uuid)}>Descargar ZIP (XML + PDF)</button></div>}
  {busy&&<p role="status">Procesando…</p>}{error&&<p role="alert" className={validated?"text-emerald-800":"text-red-700"}>{error}</p>}
 </section>
}