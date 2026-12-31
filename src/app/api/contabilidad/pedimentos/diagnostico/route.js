import { approvedOrigin } from '@/lib/accounting-origin.mjs';
import { createClient } from '@/utils/supabase/server';
import { parseCustomsReport } from '@/lib/customs-opening.mjs';
import { reconcileCustoms } from '@/lib/customs-reconcile.mjs';
import { receiptPreview } from '@/lib/customs-server-preview.mjs';

export const runtime = 'nodejs';
const limit = 4 * 1024 * 1024;
const offices = new Map([
  ['MANZANILLO, MANZANILLO, COLIMA.', '16'],
  ['LAZARO CARDENAS, LAZARO CARDENAS, MICHOACAN.', '51'],
  ['ALTAMIRA, ALTAMIRA, TAMAULIPAS.', '81'],
  ['MAZATLAN, MAZATLAN, SINALOA.', '18'],
  ['PROGRESO, PROGRESO, YUCATAN.', '28'],
]);
const normalize = value => typeof value === 'string' ? value.trim().replace(/\s+/g,' ').toUpperCase() : '';
const headers = {'Cache-Control':'private, no-store','Content-Type':'application/json'};
const fail = (status,error) => Response.json({error},{status,headers});

// First pass only. Never accept receipts, decisions or balances from the client.
export async function POST(req) {
  if (!approvedOrigin(req)) return fail(403,'Origen inválido');
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/octet-stream' || !req.body)
    return fail(415,'Envía el XLS binario de Pedimentos');
  if (Number(req.headers.get('content-length')) > limit) return fail(413,'Máximo 4 MiB');
  const day=new URL(req.url).searchParams.get('cutoff');
  if(day!==null && (!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||
    new Date(day).toISOString().slice(0,10)!==day)) return fail(400,'Fecha de corte inválida');
  let company,db;
  try {
    db = await createClient();
    const access = await db.rpc('accounting_access');
    if (access.error || access.data?.capture !== true || !access.data.user_id)
      return fail(403,'Acceso denegado');
    const org = await db.rpc('accounting_dashboard',{p_view:'organization'});
    company = org.data?.[0];
    if (org.error || !company?.company || !normalize(company.label))
      return fail(409,'Verifica la empresa configurada');
  } catch { return fail(503,'No se pudo verificar el acceso'); }

  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req.body) {
      size += chunk.byteLength;
      if (size > limit) return fail(413,'Máximo 4 MiB');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.subarray(0,8).toString('hex') !== 'd0cf11e0a1b11ae1')
      return fail(415,'Se requiere XLS binario sin formato');
    const report = parseCustomsReport(bytes, offices);
    if (normalize(report.companyLabel) !== normalize(company.label))
      return fail(409,'La razón social del reporte no coincide');
    let result;
    if(day){
      try {result=await receiptPreview(db,company.company,day,report);}
      catch(error){
        if(error.code==='RECEIPT_RPC_UNAVAILABLE')return fail(503,'El cruce con recepciones aún no está disponible.');
        return fail(409,'No se pudo verificar el corte completo de recepciones. Reintenta el cruce.');
      }
    }else{
      result = {...reconcileCustoms({report,receipts:[]}),stage:'erp_only_preview'};
      for (const pool of result.pools)
        pool.reasons = pool.reasons.map(r => r === 'erp_only' ? 'receipts_pending' : r);
    }
    const body = JSON.stringify({...result,blockCount:report.blocks.length});
    if (Buffer.byteLength(body) > limit) return fail(413,'Diagnóstico demasiado grande para vista previa. Sin resultados parciales.');
    return new Response(body,{headers});
  } catch { return fail(422,'Revisa formato, movimientos y saldos del reporte Pedimentos'); }
}
