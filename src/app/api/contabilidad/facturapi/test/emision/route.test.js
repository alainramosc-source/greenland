/** @jest-environment node */
import {POST} from './route';
import {createClient} from '@/utils/supabase/server';
import {createClient as admin} from '@supabase/supabase-js';
jest.mock('@/utils/supabase/server',()=>({createClient:jest.fn()}));
jest.mock('@supabase/supabase-js',()=>({createClient:jest.fn()}));
const env=process.env,realFetch=global.fetch;
const origin='https://portal.test', request_id='00000000-0000-4000-8000-000000000010';
const input={action:'issue',request_id,confirm_test:true,payment_method:'PUE',payment_form:'03',use:'G01'};
const run=(extra={})=>POST(new Request(origin+'/test',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({...input,...extra})}));
const invoice={external_id:'test-'+request_id,customer:{tax_id:'AAA010101AAA'},type:'I'};
const result={...invoice,uuid:request_id,id:'abc',livemode:false,status:'valid'};
let rpc;
beforeEach(()=>{
 process.env={...env,VERCEL_ENV:'preview',FACTURAPI_TEST_KEY:'sk_test_dummy',FACTURAPI_TEST_ISSUE:'enabled',
  FACTURAPI_TEST_DATABASE:origin,NEXT_PUBLIC_SUPABASE_URL:origin,SUPABASE_SERVICE_ROLE_KEY:'dummy'};
 global.fetch=jest.fn();
 createClient.mockResolvedValue({rpc:async()=>({data:{capture:true,user_id:'actor'}})});
 rpc=jest.fn();admin.mockReturnValue({rpc});
});
afterEach(()=>{process.env=env;global.fetch=realFetch;});
test('production, live key, unexpected database and no access are blocked',async()=>{
 process.env.VERCEL_ENV='production';expect((await run()).status).toBe(503);
 process.env.VERCEL_ENV='preview';process.env.FACTURAPI_TEST_KEY='sk_live_dummy';expect((await run()).status).toBe(503);
 process.env.FACTURAPI_TEST_KEY='sk_test_dummy';process.env.FACTURAPI_TEST_DATABASE='other';expect((await run()).status).toBe(503);
 process.env.FACTURAPI_TEST_DATABASE=origin;createClient.mockResolvedValue({rpc:async()=>({data:{capture:false}})});
 expect((await run()).status).toBe(403);expect(global.fetch).not.toHaveBeenCalled();
});
test('lost response then reconcile with GET only, never resubmit',async()=>{
 rpc.mockResolvedValueOnce({data:{send:true,invoice}}).mockResolvedValueOnce({data:{send:false,invoice}}).mockResolvedValueOnce({data:result});
 global.fetch.mockRejectedValueOnce(Error('timeout')).mockResolvedValueOnce(Response.json({total_results:1,data:[result]}));
 expect((await run()).status).toBe(202);expect((await run({action:'status'})).status).toBe(200);
 expect(global.fetch.mock.calls.map(x=>x[1].method)).toEqual(['POST','GET']);
 expect(global.fetch.mock.calls[1][0]).toContain('external_id=test-'+request_id);
});
test('409 never releases reservations or marks issued',async()=>{
 rpc.mockResolvedValueOnce({data:{send:true,invoice}});
 global.fetch.mockResolvedValueOnce(new Response('',{status:409}));
 expect((await run()).status).toBe(202);expect(rpc).toHaveBeenCalledTimes(1);
});
test('downloads are scoped to the saved provider ID',async()=>{
 rpc.mockResolvedValue({data:result});
 global.fetch.mockResolvedValueOnce(new Response('%PDF-1.7')).mockResolvedValueOnce(new Response('<cfdi:Comprobante UUID="'+request_id+'"/>')).mockResolvedValueOnce(new Response('<html/>'));
 for(const action of ['pdf','xml']){
  const res=await run({action,id:'other'});expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(global.fetch.mock.calls.at(-1)[0]).toBe('https://www.facturapi.io/v2/invoices/abc/'+action);
 }
 expect((await run({action:'xml'})).status).toBe(502);
});

test('status without dispatch cannot issue or allocate a folio',async()=>{
 rpc.mockResolvedValueOnce({data:null});
 expect((await run({action:'status'})).status).toBe(404);
 expect(rpc).toHaveBeenCalledWith('billing_test_lookup',{p_actor:'actor',p_request:request_id});
 expect(global.fetch).not.toHaveBeenCalled();
});

test('ZIP downloads a single confirmed receipt without issuing or changing its bytes',async()=>{
 const {unzipSync}=require('fflate');
 rpc.mockResolvedValue({data:result});
 const xml='<cfdi:Comprobante UUID="'+request_id+'"/>';
 global.fetch.mockResolvedValueOnce(new Response(xml)).mockResolvedValueOnce(new Response('%PDF-1.4'));
 const response=await run({action:'zip'});
 expect(response.headers.get('content-type')).toBe('application/zip');
 const entries=unzipSync(new Uint8Array(await response.arrayBuffer()));
 expect(Buffer.from(entries['TEST-'+request_id+'.xml']).toString()).toBe(xml);
 expect(Buffer.from(entries['TEST-'+request_id+'.pdf']).toString()).toBe('%PDF-1.4');
 expect(rpc.mock.calls.map(c=>c[0])).toEqual(['billing_test_receipt']);
 expect(global.fetch.mock.calls.map(c=>c[1].method)).toEqual(['GET','GET']);
});
test('ZIP refuses a mismatched XML instead of returning a partial archive',async()=>{
 rpc.mockResolvedValue({data:result});
 global.fetch.mockResolvedValueOnce(new Response('<cfdi:Comprobante/>')).mockResolvedValueOnce(new Response('%PDF-1.4'));
 expect((await run({action:'zip'})).status).toBe(502);
});

test('global diagnostic can only preview a stored global, never dispatch it',async()=>{
 rpc.mockResolvedValue({data:{send:false,invoice:{...invoice,global:{periodicity:'04'}}}});
 global.fetch.mockResolvedValueOnce(Response.json({message:'Campo inválido'},{status:400}));
 const response=await run({action:'preview_global'});
 expect((await response.json()).message).toContain('Campo inválido');
 expect(global.fetch.mock.calls[0][0]).toBe('https://www.facturapi.io/v2/invoices/preview/pdf');
 expect(rpc.mock.calls.map(c=>c[0])).toEqual(['billing_test_lookup']);
});

test.each(['preview_global','issue'])('monthly global maps SAT 04 to month without mutating the saved dispatch: %s',async action=>{
 const saved={...invoice,global:{periodicity:'04',months:'01',year:2027}};
 rpc.mockResolvedValueOnce({data:{send:action==='issue',invoice:saved}});
 global.fetch.mockResolvedValueOnce(new Response('',{status:400}));
 await run({action});
 expect(global.fetch).toHaveBeenCalledTimes(1);
 const [url,opts]=global.fetch.mock.calls[0];
 expect(url).toBe('https://www.facturapi.io/v2/invoices'+(action==='issue'?'':'/preview/pdf'));
 expect(JSON.parse(opts.body)).toEqual({...saved,global:{periodicity:'month',months:'01',year:2027}});
 expect(saved.global.periodicity).toBe('04');
});
const recoveryInvoice={...invoice,global:{periodicity:'04',months:'01',year:2027},idempotency_key:invoice.external_id,folio_number:7};
test('corrected retry checks, previews, claims once and preserves folio and key',async()=>{
 rpc.mockResolvedValueOnce({data:{send:false,invoice:recoveryInvoice}}).mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:result});
 global.fetch.mockResolvedValueOnce(Response.json({total_results:0,data:[]})).mockResolvedValueOnce(new Response('%PDF-1.4')).mockResolvedValueOnce(Response.json(result));
 expect((await run({action:'retry_global'})).status).toBe(200);
 expect(rpc.mock.calls.map(c=>c[0])).toEqual(['billing_test_lookup','lab_claim_global_recovery','billing_test_receipt']);
 expect(global.fetch.mock.calls.map(c=>c[1].method)).toEqual(['GET','POST','POST']);
 expect(JSON.parse(global.fetch.mock.calls[2][1].body)).toEqual({...recoveryInvoice,global:{...recoveryInvoice.global,periodicity:'month'}});
});
test.each([{total_results:1,data:[result]},{total_results:0},{total_results:2,data:[]}])('never resends if lookup is not unequivocally empty',async body=>{
 rpc.mockResolvedValueOnce({data:{send:false,invoice:recoveryInvoice}}).mockResolvedValueOnce({data:result});
 global.fetch.mockResolvedValueOnce(Response.json(body));
 await run({action:'retry_global'});
 expect(global.fetch).toHaveBeenCalledTimes(1);
});
test('denied retry claim cannot issue',async()=>{
 rpc.mockResolvedValueOnce({data:{send:false,invoice:recoveryInvoice}}).mockResolvedValueOnce({data:false});
 global.fetch.mockResolvedValueOnce(Response.json({total_results:0,data:[]})).mockResolvedValueOnce(new Response('%PDF-1.4'));
 expect((await run({action:'retry_global'})).status).toBe(202);
 expect(global.fetch).toHaveBeenCalledTimes(2);
});
