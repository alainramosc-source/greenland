/** @jest-environment node */
import { GET } from './route';
import { createClient } from '@supabase/supabase-js';
import { downloadRates } from '@/lib/banxico-sie.mjs';
jest.mock('@supabase/supabase-js',()=>({createClient:jest.fn()}));
jest.mock('@/lib/banxico-sie.mjs',()=>({...jest.requireActual('@/lib/banxico-sie.mjs'),downloadRates:jest.fn()}));

const original=process.env;
beforeEach(()=>{
  jest.resetAllMocks();
  process.env={...original,CRON_SECRET:'fixture',BANXICO_TOKEN:'dummy',SUPABASE_SERVICE_ROLE_KEY:'dummy',NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid'};
});
afterEach(()=>{process.env=original;});
const request=(key='fixture')=>GET(new Request('https://example.invalid/api/contabilidad/banxico',{headers:{authorization:'Bearer '+key}}));
test('rechaza credenciales incorrectas sin consultar Banxico',async()=>{
 for(const key of ['','fixturX']) expect((await request(key)).status).toBe(401);
 expect(downloadRates).not.toHaveBeenCalled();
});
test('separa errores SIE y base de datos',async()=>{
 downloadRates.mockRejectedValueOnce(Error('fetch')).mockResolvedValue([]);
 expect((await request()).status).toBe(502);
 expect(createClient).not.toHaveBeenCalled();
 createClient.mockReturnValue({rpc:jest.fn().mockRejectedValueOnce(Error('network')).mockResolvedValueOnce({error:{}}).mockResolvedValue({data:0})});
 expect((await request()).status).toBe(500);
 expect((await request()).status).toBe(500);
 expect((await request()).status).toBe(200);
});
