'use client';
import React,{useState,useEffect,useRef} from 'react';

const money=c=>(c/100).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
const cents=v=>/^\d{1,12}(\.\d{1,2})?$/.test(String(v))?Math.round(Number(v)*100):NaN;
const input='border border-slate-300 px-3 py-2 rounded-lg w-full bg-white';
const button='px-3 py-2 rounded-xl bg-slate-900 text-white font-bold disabled:opacity-40';
async function rpc(name,args){
 const {createClient}=await import('@/utils/supabase/client');
 const {data,error}=await createClient().rpc(name,args);
 if(error||!data)throw Error(error?.code==='P0001'?error.message:'Sin confirmación. Actualiza antes de volver a registrar.');
 return data;
}
export default function CardSettlement({canApprove}){
 const [page,setPage]=useState(null),[stack,setStack]=useState([null]),[chosen,choose]=useState({});
 const [refs,setRefs]=useState({}),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 const [date,setDate]=useState(''),[ref,setRef]=useState(''),[fee,setFee]=useState('0'),[tax,setTax]=useState('0'),[net,setNet]=useState('');
 const [confirmed,confirm]=useState(false);
 const lock=useRef(false);
 async function run(fn){
  if(lock.current)return;
  lock.current=true;setBusy(true);setMsg('');
  try{await fn()}catch(e){setMsg(e.message)}finally{lock.current=false;setBusy(false)}
 }
 async function load(next){
  const data=await rpc('lab_card_page',{p_after:next.at(-1)});
  setPage(data);setStack(next);
 }
 useEffect(()=>{run(()=>load([null]))},[]);
 const tickets=Object.values(chosen);
 const gross=tickets.reduce((s,t)=>s+cents(t.amount),0);
 const expected=gross-cents(fee)-cents(tax);
 const valid=tickets.length>0&&date&&/^[A-Z0-9-]{4,32}$/i.test(ref)&&ref.replace(/\D/g,'').length<=12&&expected>0&&expected===cents(net);
 function saveVoucher(t){
  run(async()=>{
   await rpc('lab_card_reference',{p_id:t.id,p_voucher:refs[t.id]});
   await load(stack);setMsg('Autorización guardada para '+t.folio);
  });
 }
 function match(){
  if(!valid||!confirmed)return;
  run(async()=>{
   await rpc('lab_card_match',{p_id:crypto.randomUUID(),p_tickets:Object.keys(chosen),p_posted:date,p_ref:ref,p_fee:fee,p_tax:tax,p_net:net});
   choose({});confirm(false);setRef('');setNet('');setTax('0');setFee('0');
   await load([null]);setMsg('Depósito conciliado · '+money(expected)+' MXN');
  });
 }
 return <section className="bg-white rounded-2xl border p-5 text-sm space-y-4">
  <div className="flex justify-between gap-3 flex-wrap"><div><h2 className="font-black text-lg">Conciliación de tarjetas · TEST</h2>
  <p>Registro manual en MXN. Usa referencias ficticias. Sin conexión bancaria ni movimientos de caja.</p></div>
  <button className={button} disabled={busy} onClick={()=>run(async()=>{choose({});confirm(false);await load([null])})}>Actualizar</button></div>
  <p role="status" className="font-bold text-indigo-900">{msg}</p>
  {page&&<fieldset disabled={busy} className="min-w-0 space-y-4" onChange={()=>confirm(false)}>
  <div className="bg-sky-50 rounded-xl p-3">Pendientes de depósito · {page.pending} tickets · <b>{money(cents(page.amount))}</b> · Conciliados {page.settled}</div>
  <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr>{['Ticket','Fecha','Tarjeta','Venta','Autorización del voucher','Depósito'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
  <tbody>{page.items.map(t=><tr key={t.id} className="border-t">
   <td className="p-2 font-bold"><label>{canApprove&&!t.deposit&&<input type="checkbox" checked={!!chosen[t.id]} onChange={e=>{const next={...chosen};if(e.target.checked)next[t.id]=t;else delete next[t.id];choose(next)}}/>} {t.folio}</label></td>
   <td>{t.sold}</td><td>{t.form==='04'?'04 · Crédito':'28 · Débito'}</td><td>{money(cents(t.amount))}</td>
   <td className="py-2">{t.voucher||(t.deposit?'Sin referencia':<div className="flex gap-1 max-w-60"><input aria-label={'Voucher '+t.folio} className={input} maxLength={12} value={refs[t.id]||''} onChange={e=>setRefs({...refs,[t.id]:e.target.value})}/><button className={button} disabled={!/^[A-Z0-9]{4,12}$/i.test(refs[t.id]||'')} onClick={()=>saveVoucher(t)}>Guardar</button></div>)}</td>
   <td className="p-2">{t.deposit?<details><summary className="cursor-pointer text-emerald-800 font-bold">{t.deposit.bank_ref} · {t.deposit.posted}</summary>
    Depósito completo · {money(cents(t.deposit.net))} · Comisión {money(cents(t.deposit.fee))} · IVA {money(cents(t.deposit.fee_tax))}</details>:'Pendiente'}</td>
  </tr>)}</tbody></table></div>
  <p className="text-xs">La autorización es opcional. Guarda el código de 4 a 12 letras o dígitos antes de conciliar. No ingreses datos de la tarjeta.</p>
  <div className="flex gap-2"><button disabled={stack.length===1} className={button} onClick={()=>run(()=>load(stack.slice(0,-1)))}>Anterior</button>
  <button disabled={!page.next_cursor} className={button} onClick={()=>run(()=>load([...stack,page.next_cursor]))}>Siguiente</button></div>
  {canApprove&&tickets.length>0&&<div className="space-y-3 rounded-xl bg-slate-50 p-4">
   <b>{tickets.map(t=>t.folio).join(', ')} · Bruto {money(gross)}</b>
   <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
   <label>Fecha del abono<input className={input} type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
   <label>Referencia del depósito<input className={input} value={ref} placeholder="DEP-001" maxLength={32} onChange={e=>setRef(e.target.value)}/></label>
   {[[fee,setFee,'Comisión sin IVA'],[tax,setTax,'IVA de comisión'],[net,setNet,'Abono bancario']].map(([v,set,label])=><label key={label}>{label}<input className={input} type="number" min="0" step="0.01" value={v} onChange={e=>set(e.target.value)}/></label>)}</div>
   <p>Neto esperado · {Number.isFinite(expected)?money(expected):'—'} · Diferencia · {Number.isFinite(expected-cents(net))?money(cents(net)-expected):'—'}</p>
  </div>}
  </fieldset>}
  {canApprove&&tickets.length>0&&<div className="flex flex-wrap gap-4 items-center">
   <label><input type="checkbox" disabled={!valid||busy} checked={confirmed} onChange={e=>confirm(e.target.checked)}/> Confirmo los tickets y el abono TEST. El cierre es definitivo en el laboratorio.</label>
   <button className={button} disabled={busy||!confirmed||!valid} onClick={match}>Conciliar depósito TEST</button>
  </div>}
 </section>
}
