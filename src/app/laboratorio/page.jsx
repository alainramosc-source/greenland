'use client';
import {useState,useEffect} from 'react';
import {createClient} from '@/utils/supabase/client';

const endpoint='/api/contabilidad/facturapi/test/emision';
const money=n=>Number(n).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
const number=n=>n.replace(/^(..)(..)(....)(.......)$/,'$1  $2  $3  $4');
async function rpc(name,args={}){
 const {data,error}=await createClient().rpc(name,args);
 if(error) throw Error(error.code==='42501'?'Acceso exclusivo para el correo autorizado.':error.message);
 return data;
}
export default function Lab(){
 const [lab,set]=useState(null),[busy,wait]=useState(false),[msg,note]=useState(''),[checked,check]=useState(false);
 const [signed,session]=useState(false);
 async function run(fn){
  if(busy)return;
  wait(true);note('');
  try{await fn()}catch(e){note(e.message||'No se pudo completar la solicitud. Actualiza la consulta.')}finally{wait(false)}
 }
 async function load(){
  const {data}=await createClient().auth.getUser();
  session(!!data.user);if(!data.user){set(null);return}
  const state=await rpc('lab_state');
  const [orders,clients,series]=await Promise.all([rpc('billing_orders',{p_filters:{source_type:'order',search:'LAB-001'}}),rpc('billing_catalog',{p_kind:'clients'}),rpc('billing_catalog',{p_kind:'series'})]);
  const order=await rpc('billing_order',{p_source_type:'order',p_source_id:orders.items[0].source_id});
  const line=order.items[0];
  const options=state.lines?null:await rpc('billing_customs_options',{p_product_id:line.product_id});
  if(options?.next_cursor)throw Error('Hay más saldos de los previstos para el ensayo.');
  const parts=state.lines||options.items.map(p=>({...p,qty:p.available}));
  set({state,order,line,parts,customer:clients.items[0],series:series.items[0]});
  check(false);
 }
 useEffect(()=>{run(load)},[]);
 function auth(e){
  e.preventDefault();const form=new FormData(e.currentTarget),action=e.nativeEvent.submitter?.value;
  run(async()=>{
   const creds={email:form.get('email').trim(),password:form.get('password')};
   const api=createClient().auth;
   const {error,data}=await (action==='new'?api.signUp(creds):api.signInWithPassword(creds));
   if(error)throw Error(error.message);
   if(!data.session){note('Confirma el correo de Supabase en Gmail. Después vuelve a esta pestaña e inicia sesión.');return}
   await load();
  });
 }
 async function prepare(){
  const {line,order,customer,series,parts}=lab;
  if(parts.length!==2||parts.reduce((sum,p)=>sum+Number(p.qty),0)!==line.pending_qty)throw Error('El desglose requiere revisión.');
  const k='lab:'+order.source_id;
  const id=localStorage.getItem(k)||crypto.randomUUID();
  localStorage.setItem(k,id);
  await rpc('billing_prepare',{p_request_id:id,p_channel:'individual',p_receiver_id:customer.id,p_series_id:series.id,p_sources:[{
   source_type:'order',source_id:order.source_id,line_id:line.line_id,version:order.version,qty:line.pending_qty,
   customs:parts.map(p=>({id:p.id,qty:p.qty}))
  }]});await load();
 }
 async function call(action){
  const issue=action==='issue',download=['xml','pdf'].includes(action);
  if(issue&&(!checked||lab.state.state!=='reserved'))return;
  if(issue){check(false);set({...lab,state:{...lab.state,state:'uncertain'}})}
  let res;
  try{res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
   action,request_id:lab.state.request_id,...(issue?{confirm_test:true,payment_method:'PUE',payment_form:'03',use:'G01'}:{})
  })})}catch{throw Error('Respuesta perdida. Consulta el resultado antes de continuar.')}
  if(download&&res.ok&&res.headers.get('content-type')?.startsWith('application/'+action)){
   const link=document.createElement('a');link.href=URL.createObjectURL(await res.blob());
   link.download='TEST-'+lab.state.receipt.uuid+'.'+action;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);return
  }
  const data=await res.json();
  if(res.status!==200){note(data.message||data.error||'Consulta el resultado.');return}
  await load();
 }
 return <main><header>GreenLand Products　 /　 Laboratorio CFDI 4.0</header>
 <section><b>FACTURAPI TEST · SIN VALIDEZ FISCAL</b>
 <h1>{signed?'Factura de prueba':'Acceso al laboratorio'}</h1>
 {!signed?<form onSubmit={auth}>
 <p>Usa el correo autorizado. En tu primera visita elige una contraseña exclusiva del laboratorio y pulsa Crear acceso.</p>
 <input name="email" type="email" required placeholder="Correo autorizado" autoComplete="email"/>
 <input name="password" type="password" required minLength={10} placeholder="Contraseña · mínimo 10 caracteres"/>
 <button disabled={busy} value="login">Entrar</button><button disabled={busy} value="new" className="alt">Crear acceso</button>
 </form>:<>
 {lab&&<>
 <p>{lab.order.order_folio} · {lab.customer.legal_name} · {lab.customer.rfc}</p>
 <h2>{lab.line.quantity} × {lab.line.description}</h2>
 <p>{money(lab.line.unit_price)} por pieza · IVA incluido · PUE · 03 · G01</p>
 <table><thead><tr><th>Pedimento simulado</th><th>Piezas</th></tr></thead><tbody>{lab.parts.map(p=><tr key={p.number}><td><code>{number(p.number)}</code></td><td>{p.qty}</td></tr>)}</tbody></table>
 <h2>Total　{money(lab.order.gross)} MXN</h2>
 {!lab.state.request_id?<button disabled={busy} onClick={()=>run(prepare)}>Reservar los dos pedimentos</button>:
 lab.state.receipt?<><p>Confirmado TEST · {lab.state.receipt.series} {lab.state.receipt.folio}</p><p>{lab.state.receipt.uuid}</p>{['xml','pdf'].map(f=><button key={f} disabled={busy} onClick={()=>run(()=>call(f))}>Descargar {f.toUpperCase()}</button>)}</>:
 lab.state.state==='reserved'?<><p><label><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/> Confirmo el envío de estos datos ficticios a Facturapi TEST.</label></p>
 <button disabled={busy||!checked} onClick={()=>run(()=>call('issue'))}>Emitir CFDI TEST</button></>:
 <button disabled={busy} onClick={()=>run(()=>call('status'))}>Consultar resultado</button>}
 </>}
 <hr/><button className="alt" disabled={busy} onClick={()=>run(load)}>Actualizar</button>
 <button className="alt" disabled={busy} onClick={()=>run(async()=>{await createClient().auth.signOut();set(null);session(false)})}>Cerrar sesión</button></>}
 <p role="status">{busy?'Consultando…':msg}</p></section></main>
}
