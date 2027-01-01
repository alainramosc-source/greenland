'use client';
import {useState,useEffect} from 'react';
import {createClient} from '@/utils/supabase/client';

async function rpc(name,args={}){
 const {data,error}=await createClient().rpc(name,args);
 if(error) throw Error(error.code==='42501'?'Acceso exclusivo para el correo autorizado.':error.message);
 return data;
}
export default function Lab(){
 const [busy,wait]=useState(false),[msg,note]=useState('');
 const [signed,session]=useState(false);
 async function run(fn){
  if(busy)return;
  wait(true);note('');
  try{await fn()}catch(e){note(e.message||'No se pudo completar la solicitud. Actualiza la consulta.')}finally{wait(false)}
 }
 async function load(){
  const {data}=await createClient().auth.getUser();
  session(!!data.user);if(!data.user){return}
  await rpc('lab_state');window.location.replace('/dashboard/contabilidad');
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
 return <main><header>GreenLand Products　 /　 Laboratorio CFDI 4.0</header>
 <section><b>FACTURAPI TEST · SIN VALIDEZ FISCAL</b>
 <h1>{signed?'Portal de pruebas':'Acceso al laboratorio'}</h1>
 {!signed?<form onSubmit={auth}>
 <p>Usa el correo autorizado. En tu primera visita elige una contraseña exclusiva del laboratorio y pulsa Crear acceso.</p>
 <input name="email" type="email" required placeholder="Correo autorizado" autoComplete="email"/>
 <input name="password" type="password" required minLength={10} placeholder="Contraseña · mínimo 10 caracteres"/>
 <button disabled={busy} value="login">Entrar</button><button disabled={busy} value="new" className="alt">Crear acceso</button>
 </form>:<>
 <p>Comprobando acceso al portal de pruebas…</p>
 <hr/><button className="alt" disabled={busy} onClick={()=>run(load)}>Actualizar</button>
 <button className="alt" disabled={busy} onClick={()=>run(async()=>{await createClient().auth.signOut();session(false)})}>Cerrar sesión</button></>}
 <p role="status">{busy?'Consultando…':msg}</p></section></main>
}
