import { createClient } from '@/utils/supabase/server';
import { createClient as createAdmin } from '@supabase/supabase-js';
import { prepareFiscalBatch,uuidPattern } from '@/lib/fiscal-parser.mjs';
import { validateVaultUploadFiles } from '@/lib/accounting-fiscal-vault.mjs';

export const runtime='nodejs';
export const maxDuration=60;
const fail=(error,status)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});

function approvedOrigin(req) {
  const origin=req.headers.get('origin');
  if (!origin || origin==='null') return false;
  if (origin===new URL(req.url).origin) return true;
  // A forwarded header by itself must never authorize a different origin.
  const host=req.headers.get('x-forwarded-host');
  if (!host || req.headers.get('x-forwarded-proto')!=='https' || origin!=='https://'+host) return false;
  const allowed=(process.env.FISCAL_ALLOWED_ORIGINS || '').split(',').map(s=>s.trim());
  if(process.env.VERCEL==='1'){
    for(const domain of [process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL]){
      if(domain) allowed.push('https://'+domain);
    }
  }
  return allowed.includes(origin);
}

export async function POST(req){
  if(!approvedOrigin(req)) return fail('Origen inválido',403);
  if(!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
     !process.env.SUPABASE_SERVICE_ROLE_KEY) return fail('Falta configuración de Supabase en el servidor',503);
  const db=await createClient();
  const {data:access}=await db.rpc('accounting_access');
  if(!access?.capture || !access.user_id) return fail('Acceso denegado',403);
  const {data:org,error}=await db.rpc('accounting_dashboard',{p_view:'organization'});
  if(error || !org?.[0]?.company) return fail('Verifica la configuración de la empresa',409);
  const company=org[0].company;
  if(Number(req.headers.get('content-length'))>4500000) return fail('Divide la carga en lotes más pequeños',413);
  let prepared,requestId;
  try {
    const form=await req.formData();
    requestId=form.get('request_id');
    if(!uuidPattern.test(requestId)) return fail('Identificador de solicitud inválido',400);
    const selection=validateVaultUploadFiles(form.getAll('files'));
    if(!selection.valid) return fail(selection.errors.join(' '),400);
    prepared=await prepareFiscalBatch(selection.files,company);
    if(Buffer.byteLength(JSON.stringify(prepared))>24*1024*1024) return fail('Divide el lote por tamaño procesado',413);
  }catch{
    return fail('No se guardó el lote. Revisa formato, tamaño, nombres, cifrado y contenido del ZIP.',422);
  }
  try {
    const admin=createAdmin(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,
      {auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await admin.rpc('fiscal_ingest',{p_actor:access.user_id,p_company:company,p_request:requestId,
      p_manifest:prepared.manifest,p_rows:prepared.rows});
    if(error?.code==='22023') return fail('Solicitud reutilizada con otros archivos',409);
    if(error?.code==='42501') return fail('Acceso denegado',403);
    if(error || data?.batch_id!==requestId.toLowerCase()) throw Error();
    return Response.json(data,{headers:{'Cache-Control':'no-store'}});
  }catch{
    return fail('No se confirmó la carga. Reintenta con el mismo folio.',503);
  }
}
