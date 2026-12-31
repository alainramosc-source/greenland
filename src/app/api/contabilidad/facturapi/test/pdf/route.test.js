/** @jest-environment node */
import {createClient} from '@/utils/supabase/server';
import {createSyntheticCfdiPreviewData} from '@/lib/accounting-cfdi.mjs';
import {POST} from './route';
jest.mock('@/utils/supabase/server',()=>({createClient:jest.fn()}));
const seed=createSyntheticCfdiPreviewData();
const item={sku:seed.products[0].sku,quantity:100,unit_price:706.9,discount:0,tax_object:'02',iva_rate:0.16,
  ret_iva_rate:0,ret_isr_rate:0,allocationsById:{1:13,2:87}};
const input={clientId:seed.clients[1].id,seriesId:seed.series[0].id,payment_method:'PUE',payment_form:'03',currency:'MXN',use:'G01',lines:[item]};
const origin='https://greenland.test';
const run=(body=input,o=origin)=>POST(new Request(origin+'/pdf',{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(body)}));
const originalFetch=global.fetch;
const old=process.env;
beforeEach(()=>{
 process.env={...old,VERCEL_ENV:'preview',FACTURAPI_TEST_KEY:'sk_test_dummy'};
 global.fetch=jest.fn().mockResolvedValue(new Response('%PDF-1.7'));
 createClient.mockResolvedValue({rpc:async()=>({data:{capture:true,user_id:'session'}})});
});
afterEach(()=>{global.fetch=originalFetch;process.env=old;});
test('13 + 87 en un concepto, sin metadata interna ni contactos',async()=>{
 const response=await run({...input,customer:{tax_id:'other'},environment:'live'});
 expect(response.status).toBe(200);
 expect(response.headers.get('content-type')).toBe('application/pdf');
 expect(global.fetch).toHaveBeenCalledTimes(1);
 const [url,opts]=global.fetch.mock.calls[0];
 expect(url).toBe('https://www.facturapi.io/v2/invoices/preview/pdf');
 const body=JSON.parse(opts.body);
 expect(body.customer.tax_id).toBe(seed.clients[1].tax_id);
 expect(body.items[0].customs_keys).toEqual(['26  16  0000  0000011','26  51  0000  0000012']);
 expect(opts.body).not.toMatch(/email|pool_id|customs_allocations|expedition_zip|environment|sk_test/);
});
test('sin acceso, otro origen, LIVE o producción jamás contactan al PAC',async()=>{
 expect((await run(input,'https://other.test')).status).toBe(403);
 createClient.mockResolvedValueOnce({rpc:async()=>({data:{capture:false}})});
 expect((await run()).status).toBe(403);
 process.env.VERCEL_ENV='production';
 expect((await run()).status).toBe(503);
 process.env.VERCEL_ENV='preview';
 process.env.FACTURAPI_TEST_KEY='sk_live_dummy';
 expect((await run()).status).toBe(503);
 expect(global.fetch).not.toHaveBeenCalled();
});
test('no se duplica disponibilidad, ni se aceptan remisiones, series o precios indebidos',async()=>{
 for(const change of [{lines:[item,item]},{lines:[{...item,inheritedAllocations:[{}]}]},{lines:[{...item,discount:999999}]},{seriesId:seed.series[1].id},{payment_method:'PPD'}])
   expect((await run({...input,...change})).status).toBe(422);
 expect(global.fetch).not.toHaveBeenCalled();
});
test('rechaza la petición sin cuerpo antes de llamar al proveedor',async()=>{
 const res=await POST(new Request(origin+'/pdf',{method:'POST',headers:{origin,'content-type':'application/json'}}));
 expect(res.status).toBe(415);
 expect(global.fetch).not.toHaveBeenCalled();
});
test('respuesta inválida o error del proveedor se aísla',async()=>{
 global.fetch.mockResolvedValueOnce(new Response('error privado',{status:400})).mockResolvedValueOnce(new Response('html'));
 for(let i=0;i<2;i++){
   const res=await run();
   expect(res.status).toBe(502);
   expect(await res.text()).not.toContain('privado');
 }
});
