'use client';
import React,{useState,useRef} from 'react';
import CardMethods from '../../venta-mostrador/components/CardMethods';

export default function LabCardTicket({scope,onSaved}){
 const key='lab-card-v1:'+scope;
 const [pending,setPending]=useState(()=>{try{return JSON.parse(localStorage.getItem(key))}catch{return null}});
 const [voucher,setVoucher]=useState(pending?.p_voucher||'');
 const [method,setMethod]=useState(pending?.p_method||'');
 const [qty,setQty]=useState(pending?.p_qty||1);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const lock=useRef(false);
 async function save(){
  if(lock.current)return;
  lock.current=true;setBusy(true);setMessage('');
  try{
   const args=pending||{p_id:crypto.randomUUID(),p_method:method,p_qty:Number(qty),p_voucher:voucher.trim()||null};
   localStorage.setItem(key,JSON.stringify(args));setPending(args);
   const {createClient}=await import('@/utils/supabase/client');
   const {data,error}=await createClient().rpc('lab_card_ticket_v2',{p_voucher:null,...args});
   if(error||!data){
    if(error?.code==='P0001'){localStorage.removeItem(key);setPending(null);setMessage(error.message);return}
    throw Error();
   }
   localStorage.removeItem(key);setPending(null);setMethod('');setQty(1);setVoucher('');
   setMessage(data.folio+' · '+data.product+' · '+args.p_method+' ('+data.form+') · $'+Number(data.total).toFixed(2)+' MXN');
   onSaved();
  }catch{setMessage('Sin confirmación. Reintenta el mismo ticket antes de crear otro.')}
  finally{lock.current=false;setBusy(false)}
 }
 return <details className="rounded-xl border p-4 bg-white text-sm" open={!!pending||!!message}>
  <summary className="font-bold cursor-pointer">Terminal de tarjetas · Simular ticket TEST</summary>
  <p className="my-3">Producto nacional de prueba. Usa solo códigos ficticios de 4 a 12 letras o dígitos. Nunca ingreses datos de tarjeta. Sin conexión bancaria, cobros ni movimientos de inventario.</p>
  <div className="flex flex-wrap gap-3 items-center">
   <CardMethods value={method} onChange={setMethod} disabled={busy||!!pending}/>
   <label>Piezas <input className="border rounded-lg p-2 w-20" type="number" min="1" max="100" value={qty} disabled={busy||!!pending} onChange={e=>setQty(e.target.value)}/></label>
   <label>Autorización opcional <input placeholder="Ej. 001234" maxLength={12} className="border rounded-lg p-2 w-36" disabled={busy||!!pending} value={voucher} onChange={e=>setVoucher(e.target.value)}/></label>
   <button type="button"  className="bg-slate-900 text-white rounded-xl p-3 disabled:opacity-40" disabled={(!!voucher&&!/^[a-z0-9]{4,12}$/i.test(voucher))||!method||busy||!Number.isInteger(Number(qty))||qty<1||qty>100} onClick={save}>
   {busy?'Registrando…':pending?'Reintentar mismo ticket':'Crear ticket TEST'}</button>
  </div>
  <p className="font-bold mt-2" role="status">{message}</p>
 </details>
}
