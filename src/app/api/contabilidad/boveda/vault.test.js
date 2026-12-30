/** @jest-environment node */
import { POST } from './importar/route';
import { GET } from './xml/route';
import { createClient } from '@/utils/supabase/server';
import { createClient as admin } from '@supabase/supabase-js';
import { xml,uuid,firm } from '../../../../../tests/inventory/vault-fixture.mjs';
jest.mock('@/utils/supabase/server',()=>({createClient:jest.fn()}));
jest.mock('@supabase/supabase-js',()=>({createClient:jest.fn()}));

const origin='https://example.invalid';
const savedEnv=process.env;
beforeEach(()=>{
 jest.clearAllMocks();
 process.env={...savedEnv,NEXT_PUBLIC_SUPABASE_URL:origin,NEXT_PUBLIC_SUPABASE_ANON_KEY:'test',
   SUPABASE_SERVICE_ROLE_KEY:'dummy',FISCAL_ALLOWED_ORIGINS:origin};
});
afterEach(()=>{process.env=savedEnv;});
test('proxy solo admite orígenes explícitos con HTTPS',async()=>{
 const proxied=(host,proto='https')=>new Request('http://internal.invalid/importar',{method:'POST',
   headers:{origin:'https://'+host,'x-forwarded-host':host,'x-forwarded-proto':proto}});
 createClient.mockResolvedValue({rpc:async()=>({data:{}})});
 expect((await POST(proxied('untrusted.invalid'))).status).toBe(403);
 expect((await POST(proxied('example.invalid','http'))).status).toBe(403);
 expect(createClient).not.toHaveBeenCalled();
 process.env.VERCEL='1';
 process.env.VERCEL_URL='preview.invalid';
 for(const host of ['example.invalid','preview.invalid']) {
   expect((await (await POST(proxied(host))).json()).error).toBe('Acceso denegado');
 }
 expect(createClient).toHaveBeenCalledTimes(2);
});
test.each(['SUPABASE_SERVICE_ROLE_KEY','NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY'])('falta %s',async key=>{
 delete process.env[key];
 expect((await POST(upload())).status).toBe(503);
 expect(createClient).not.toHaveBeenCalled();
});
function upload(){
 const body=new FormData();
 body.set('request_id',uuid);
 body.append('files',new File([xml()],'file.xml'));
 return new Request(origin+'/importar',{method:'POST',headers:{origin},body});
}
const download=()=>GET(new Request(origin+'/xml?uuid='+uuid));
test('deniega acceso y no abre el cliente de servicio',async()=>{
 createClient.mockResolvedValue({rpc:async()=>({data:{}})});
 expect((await POST(upload())).status).toBe(403);
 expect((await download()).status).toBe(403);
 expect(admin).not.toHaveBeenCalled();
});
test('importa con identidad del servidor y descarga bytes exactos sin caché',async()=>{
 createClient.mockResolvedValue({rpc:async name=>({data:{
  accounting_access:{read:true,capture:true,user_id:'operator'},
  accounting_dashboard:[{company:firm}],fiscal_xml:xml().toString('base64')
 }[name]})});
 const rpc=jest.fn(async()=>({data:{batch_id:uuid}}));
 admin.mockReturnValue({rpc});
 expect((await POST(upload())).status).toBe(200);
 expect(rpc.mock.calls[0][1]).toMatchObject({p_company:firm,p_actor:'operator',p_request:uuid});
 const response=await download();
 expect(response.headers.get('cache-control')).toMatch(/no-store/);
 expect(Buffer.from(await response.arrayBuffer())).toEqual(xml());
});
