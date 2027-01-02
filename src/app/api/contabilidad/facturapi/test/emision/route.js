import {afterIssue} from '@/lib/after-issue-test.mjs';
import {zipSync} from 'fflate';
import {createClient} from '@/utils/supabase/server';
import {createClient as admin} from '@supabase/supabase-js';
import {approvedOrigin} from '@/lib/accounting-origin.mjs';
import {provider,testEnabled} from '@/lib/facturapi-issue-test.mjs';

export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const reply=(status,data)=>Response.json(data,{status,headers});
const pending=()=>reply(202,{state:'uncertain',message:'Conserva la solicitud. Reintenta con el mismo identificador para consultar el resultado.'});

export async function POST(req){
  if(!testEnabled(process.env))return reply(503,{error:'Emisión TEST deshabilitada'});
  if(!approvedOrigin(req))return reply(403,{error:'Origen inválido'});
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415,{error:'Se requiere JSON'});
  let input;
  try{
    const chunks=[];let size=0;
    for await(const chunk of req.body){
      size+=chunk.length;if(size>2048)return reply(413,{error:'Solicitud demasiado grande'});
      chunks.push(chunk);
    }
    input=JSON.parse(Buffer.concat(chunks).toString());
  }catch{return reply(400,{error:'JSON inválido'});}
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input?.request_id)||
    !['cancel_test','cancel_status','rep_balance','rep_issue','rep_status','rep_retry','issue','status','retry_global','preview_global','pdf','xml','zip'].includes(input.action))return reply(422,{error:'Acción o identificador inválidos'});
  let actor;
  try{
    const db=await createClient();
    const {data,error}=await db.rpc('accounting_access');
    if(error||!data?.capture||!data.user_id)return reply(403,{error:'Acceso denegado'});
    actor=data.user_id;
  }catch{return reply(503,{error:'Acceso no comprobado'});}
  const db=admin(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const pac=provider(process.env.FACTURAPI_TEST_KEY);
  const args={p_actor:actor,p_request:input.request_id};
  if(['cancel_test','cancel_status','rep_balance','rep_issue','rep_status','rep_retry'].includes(input.action)){
    try{return reply(200,await afterIssue(db,args,input,process.env.FACTURAPI_TEST_KEY));}
    catch{return reply(409,{error:'Sin resultado confirmado TEST'});}
  }
  if(['pdf','xml','zip'].includes(input.action)){
    try{
      const {data,error}=await db.rpc('billing_test_receipt',args);
      if(error||!data?.id)return reply(404,{error:'Sin comprobante TEST confirmado'});
      let bytes;
      if(input.action==='zip'){
        if(!/^[0-9a-f-]{36}$/i.test(data.uuid)) throw Error('UUID incorrecto');
        const [xml,pdf]=await Promise.all(['xml','pdf'].map(format=>pac.file(data,format)));
        const name='TEST-'+data.uuid;
        bytes=zipSync({[name+'.xml']:xml,[name+'.pdf']:pdf},{level:0});
      }else bytes=await pac.file(data,input.action);
      return new Response(bytes,{headers:{...headers,'Content-Type':'application/'+input.action,
        'Content-Disposition':'attachment; filename="TEST-'+data.uuid+'.'+input.action+'"'}});
    }catch{return reply(502,{error:'No se pudo descargar el archivo TEST'});}
  }
  const retry=input.action==='retry_global';
  if((retry||input.action==='issue')&&input.confirm_test!==true)return reply(422,{error:'Confirma la emisión TEST'});
  const {payment_method,payment_form,use}=input;
  try{
    const lookup=retry||input.action==='status'||input.action==='preview_global';
    const {data:job,error}=lookup?await db.rpc('billing_test_lookup',args):await db.rpc('billing_test_dispatch',{...args,p_options:{payment_method,payment_form,use}});
    if(error)return error.code==='P0001'||error.code==='P0002'?reply(409,{error:'Revisa reserva, serie y condiciones TEST'}):pending();
    if(lookup&&!job)return reply(404,{error:'Sin envío registrado para este usuario. Verifica la reserva antes de emitir.'});
    if(lookup&&job.send!==false)return pending();
    const explain=message=>reply(202,{state:'uncertain',message});
    if(input.action==='preview_global'){
      if(job.receipt||!job.invoice?.global)return reply(409,{error:'Solo global pendiente'});
      const preview=await pac.previewGlobal(job.invoice);
      return preview===true?reply(202,{state:'uncertain',preview_ok:true,message:'Vista previa aceptada. Esto no confirma emisión.'}):explain(preview);
    }
    let reason,empty=false;
    let result=job.receipt?null:await pac.resolve(job,(message,missing)=>{reason=message;empty=missing===true});
    if(retry && !job.receipt && !result && empty){
      if(job.invoice?.global?.periodicity!=='04')return reply(409,{error:'Solo global mensual TEST'});
      const preview=await pac.previewGlobal(job.invoice);
      if(preview!==true)return explain(preview);
      const claim=await db.rpc('lab_claim_global_recovery',args);
      if(claim.error||claim.data!==true)return explain('No se autorizó otro envío. Usa Consultar resultado.');
      reason=null;
      result=await pac.resolve({...job,send:true},message=>{reason=message});
    }
    if(!result&&!job.receipt)return reason?explain(reason):pending();
    const {data,error:failed}=await db.rpc('billing_test_receipt',{...args,p_result:result});
    if(failed||!data?.uuid)return explain('Se encontró un comprobante pero no se pudo confirmar su registro local. Conserva la reserva.');
    return reply(200,{state:'issued',test:true,uuid:data.uuid,series:data.series,folio:data.folio,
      customer_rfc:data.customer_rfc,customer_name:data.customer_name,gross:data.gross,confirmed_at:data.confirmed_at,pedimento_count:data.pedimento_count});
  }catch{return pending();}
}
