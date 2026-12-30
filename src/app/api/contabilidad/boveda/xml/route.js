import { createClient } from '@/utils/supabase/server';
import { uuidPattern } from '@/lib/fiscal-parser.mjs';

export const dynamic='force-dynamic';
export async function GET(req) {
  const uuid=new URL(req.url).searchParams.get('uuid');
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  if(!uuidPattern.test(uuid)) return new Response(null,{status:400,headers});
  const db=await createClient();
  const {data:access}=await db.rpc('accounting_access');
  if(!access?.read) return new Response(null,{status:403,headers});
  const {data,error}=await db.rpc('fiscal_xml',{p_uuid:uuid});
  if(error || !data) return new Response(null,{status:error?503:404,headers});
  return new Response(Buffer.from(data,'base64'),{headers:{...headers,
    'Content-Type':'application/xml','Content-Disposition':'attachment; filename="'+uuid+'.xml"'}});
}
