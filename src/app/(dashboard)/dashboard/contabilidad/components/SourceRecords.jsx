'use client';
import React,{useEffect,useState} from 'react';
import MostradorCotejoView from './MostradorCotejoView';

export async function recordSource(kind,row,revision,details){
 try{
  const {createClient}=await import('@/utils/supabase/client');
  const {data,error}=await createClient().rpc('lab_source_record',{p_kind:kind,p_id:row.source_id,p_revision:revision,p_version:row.version,p_data:details});
  if(error||!data?.persisted)return {ok:false,error:error?.code==='P0001'?error.message:'Sin confirmación. Actualiza y revisa el registro antes de reintentar.'};
  return {ok:true,data};
 }catch{return {ok:false,error:'Conexión interrumpida. Verifica el registro antes de reintentar.'}}
}

export default function SourceRecords({load,history,warehouses,onChange,onHistory}){
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let active=true;
  (async()=>{
   let after=null,snapshot; const tickets=[],seen=new Set();
   do{
    const res=await load({filters:{source_type:'pos'},after,limit:50});
    if(!active)return;
    if(!res?.ok||!Array.isArray(res.data?.items)||(after&&snapshot!==res.data.snapshot))throw Error();
    snapshot=res.data.snapshot;
    for(const t of res.data.items){
     if(seen.has(t.source_id))throw Error();
     seen.add(t.source_id);tickets.push(t);
    }
    after=res.data.next_cursor;
    if(after&&!res.data.items.length)throw Error();
   }while(after);
   if(active)setRows(tickets);
  })().catch(()=>{if(active)setError('No se pudo verificar la lista completa de tickets.')});
  return ()=>{active=false};
 },[load,retry]);
 if(error)return <button onClick={()=>{setError('');setRetry(n=>n+1)}}>{error} Reintentar</button>;
 if(!rows)return <p>Cargando tickets…</p>;
 const links=new Map();
 history.forEach(h=>h.included_tickets?.forEach(t=>links.set(t.id,h)));
 const tickets=rows.map(t=>({...t,warehouse:warehouses?.[t.pos_warehouse]?.name||t.pos_warehouse,related_cfdi:links.get(t.source_id)}));
 async function save(id,data){
  const row=rows.find(t=>t.source_id===id);
  const result=await recordSource('pos',row,row.external_match?.revision||0,data);
  if(result.ok){
   setRows(prev=>prev.map(t=>t.source_id===id?{...t,external_match:result.data,billing_status:result.data.status}:t));
   onChange();
  }
  return result;
 }
 return <><p className="text-xs p-3 bg-amber-50 rounded-xl">Solo TEST · Un comprobante externo por ticket completo. El registro y los casos en revisión bloquean la facturación individual y global. No se valida el UUID ante el SAT.</p>
 <MostradorCotejoView tickets={tickets} useSyntheticFallback={false} onSaveExternalMatch={save} onOpenHistoryFilter={onHistory}/></>;
}
