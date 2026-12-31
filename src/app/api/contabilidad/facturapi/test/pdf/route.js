import {createClient} from '@/utils/supabase/server';
import {approvedOrigin} from '@/lib/accounting-origin.mjs';
import {testInvoice} from '@/lib/facturapi-test.mjs';

export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(status,error)=>Response.json({error},{status,headers});

export async function POST(req){
  if(!approvedOrigin(req)) return fail(403,'Origen inválido');
  const key=process.env.FACTURAPI_TEST_KEY;
  if(!(process.env.VERCEL_ENV==='preview'||(!process.env.VERCEL_ENV&&process.env.NODE_ENV!=='production'))||
    !/^sk_test_[a-zA-Z0-9_-]+$/.test(key||''))return fail(503,'PDF TEST disponible solo en pruebas con llave de prueba.');
  if(!req.body||req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
    return fail(415,'Envía un borrador JSON');
  try{
    const db=await createClient();
    const {data,error}=await db.rpc('accounting_access');
    if(error||!data?.user_id||data.capture!==true)return fail(403,'Acceso denegado');
  }catch{return fail(503,'No se pudo verificar el acceso');}
  let payload;
  try{
    const parts=[];
    let size=0;
    for await(const part of req.body){
      size+=part.length;
      if(size>131072)return fail(413,'Borrador demasiado grande');
      parts.push(part);
    }
    payload=testInvoice(JSON.parse(Buffer.concat(parts).toString()));
  }catch{return fail(422,'Revisa los datos. Usa cliente, serie de ingreso y productos de demostración sin remisiones heredadas.');}
  try{
    const res=await fetch('https://www.facturapi.io/v2/invoices/preview/pdf',{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/pdf'},
      body:JSON.stringify(payload)
    });
    if(!res.ok)return fail(502,'Facturapi TEST rechazó la vista previa (HTTP '+res.status+').');
    const pdf=Buffer.from(await res.arrayBuffer());
    if(pdf.subarray(0,5).toString()!=='%PDF-')return fail(502,'Respuesta sin PDF válido.');
    return new Response(pdf,{headers:{...headers,'Content-Type':'application/pdf',
      'Content-Disposition':'attachment; filename="CFDI-TEST-sin-timbrar.pdf"'}});
  }catch{return fail(502,'No se pudo descargar el PDF de prueba.');}
}
