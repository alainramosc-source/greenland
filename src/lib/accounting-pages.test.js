import {fetchAllAccountingPages} from './accounting-phase1.mjs';
import {fetchAllOpeningStock} from './accounting-opening.mjs';
import {fetchAccountingDirectory} from './accounting-pages.mjs';

test.each([50000,50001])('contabilidad y apertura recuperan %i filas sin truncar',async n=>{
  const db={rpc:async (_, {p_limit,p_offset})=>({data:Array.from({length:Math.min(n-p_offset,p_limit)},(_,i)=>({product_id:i+p_offset,warehouse_id:'A'}))})};
  for(const result of [await fetchAllAccountingPages(db,'accounting_dashboard','costs',250),await fetchAllOpeningStock(db,'2027-01-01',250)]){
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(n);
    expect(result.data[n-1].product_id).toBe(n-1);
  }
});
test.each([{data:null,error:{message:'network'}},{data:null},{data:[{id:1}]}])('no acepta páginas parciales, inválidas o repetidas',async bad=>{
 const db={rpc:async (_,p)=>p.p_offset ? bad : {data:[{id:1}]}};
 const result=await fetchAllAccountingPages(db,'finance_read','invoices',1);
 expect(result.error).toBeTruthy();
 expect(result.data).toEqual([]);
});
test('directorio por cursor con límite del servidor inferior al solicitado',async()=>{
 const query=()=>({order(){return this;},limit(){return {data:[{id:1}],gt:(_,id)=>({data:id===3?[]:[{id:id+1}]})};}});
 expect((await fetchAccountingDirectory(query)).data.map(r=>r.id)).toEqual([1,2,3]);
});
