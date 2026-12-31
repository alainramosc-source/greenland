/** @jest-environment node */
import {readFileSync} from 'node:fs';
import {createClient} from '@/utils/supabase/server';
import {POST} from './route';
jest.mock('@/utils/supabase/server',()=>({createClient:jest.fn()}));
const origin='https://portal.test';
function send(body,headers={},query='') {
  return POST(new Request(origin+'/diagnostico'+query,{method:'POST',body,
    headers:{origin,'content-type':'application/octet-stream',...headers}}));
}
function auth(capture,label='Test'){
  const rpc=jest.fn().mockResolvedValueOnce({data:{capture,user_id:'test'}})
    .mockResolvedValueOnce({data:[{company:'Test',label}]});
  createClient.mockResolvedValue({rpc});
  return rpc;
}
test('rechaza otro origen, lectura sin captura, formato inválido y exceso sin Content-Length',async()=>{
  expect((await send('xls',{origin:'https://other.test'})).status).toBe(403);
  auth(false);
  expect((await send('xls')).status).toBe(403);
  auth(true);
  expect((await send('xls')).status).toBe(415);
  auth(true);
  expect((await send(Buffer.alloc(4194305))).status).toBe(413);
});
const local=process.env.CUSTOMS_TEST_XLS;
(local?test:test.skip)('reporte local opcional con acceso simulado',async()=>{
  const file=readFileSync(local);
  auth(true,'Otra empresa');
  expect((await send(file)).status).toBe(409);
  const rpc=auth(true,process.env.CUSTOMS_TEST_LABEL);
  const response=await send(file);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json();
  expect(result.pools.length).toBeGreaterThan(0);
  expect(result.pools.every(p=>p.state==='blocked'&&!p.skus.length&&p.reasons.includes('receipts_pending'))).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(2);
  for(const [error,status] of [[{code:'PGRST202'},503],[{code:'other'},409]]){
    auth(true,process.env.CUSTOMS_TEST_LABEL).mockResolvedValueOnce({error});
    const res=await send(file,{},'?cutoff=2026-12-31');
    expect(res.status).toBe(status);
  }
},30000);

test('proxy requiere origen permitido y admite parámetros MIME',async()=>{
  const old=process.env.FISCAL_ALLOWED_ORIGINS;
  try {
    const h={origin:'https://preview.test','x-forwarded-host':'preview.test','x-forwarded-proto':'https','content-type':'Application/Octet-stream; charset=binary'};
    process.env.FISCAL_ALLOWED_ORIGINS='';
    expect((await send('xls',h)).status).toBe(403);
    process.env.FISCAL_ALLOWED_ORIGINS=h.origin;
    auth(false);
    expect((await send('xls',h)).status).toBe(403);
    expect(createClient).toHaveBeenCalled();
    auth(true);
    expect((await send('xls',h)).status).toBe(415);
  } finally {
    if(old===undefined)delete process.env.FISCAL_ALLOWED_ORIGINS;
    else process.env.FISCAL_ALLOWED_ORIGINS=old;
  }
});
