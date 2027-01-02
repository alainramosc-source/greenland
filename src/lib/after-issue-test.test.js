import {afterIssue} from './after-issue-test.mjs';
function setup(method='PUE',claim=true){
 const receipt={id:'test',uuid:'abc'};
 const db={rpc:jest.fn(async n=>({data:n==='billing_test_lookup'?{receipt,invoice:{payment_method:method}}:claim}))};
 const invoice={...receipt,payment_method:method,livemode:false,type:'I',currency:'MXN',status:'valid',cancellation_status:'none'};
 const send=jest.fn(async(url,opt)=>({ok:true,json:async()=>url.includes('payment-summary')?
 {uuid:'abc',currency:'MXN',amount:25,last_balance:100,installment:2}:opt.method==='DELETE'?{...invoice,status:'canceled'}:invoice}));
 return {run:input=>afterIssue(db,{},input,'sk_test_demo',send),send,db,invoice};
}
const cancel={action:'cancel_test',motive:'02',confirm_uuid:'abc'};
test('requires claim and confirmation',async()=>{
 const x=setup('PUE',false);
 await expect(x.run(cancel)).rejects.toThrow();
 await expect(x.run({...cancel,confirm_uuid:''})).rejects.toThrow();
 expect(x.send.mock.calls.every(([,o])=>o.method==='GET')).toBe(true);
});
test('confirmed cancellation only',async()=>{
 const x=setup();expect(await x.run(cancel)).toEqual({state:'canceled'});
 expect(x.db.rpc).toHaveBeenLastCalledWith('lab_cancel_test',{p_state:'canceled'});
});
test('status cannot cancel',async()=>{
 const x=setup();await x.run({action:'cancel_status'});expect(x.send).toHaveBeenCalledTimes(1);
});
test('PPD only and no overpayment',async()=>{
 const a={action:'rep_balance',amount:25};
 await expect(setup().run(a)).rejects.toThrow();
 const x=setup('PPD');
 expect(await x.run(a)).toEqual({installment:2,before:100,after:75});
 await expect(x.run({...a,amount:101})).rejects.toThrow();
 x.invoice.livemode=true;await expect(x.run(a)).rejects.toThrow();
});
test('two separate PPD payments settle balance, status never posts',async()=>{
 const orig={id:'i',uuid:'abc',payment_method:'PPD',status:'valid',type:'I',currency:'MXN',livemode:false,cancellation_status:'none'};
 const customer={tax_id:'demo'};
 let n=1,last_balance=100,row;
 const db={rpc:async(name,args)=>{
   const p=args.p_data;
   if(!p)return {data:{receipt:orig,invoice:{...orig,customer}}};
   if(p.action==='reserve')row={...p};
   if(p.action==='finish'){row.uuid=p.uuid;last_balance-=row.amount;n++;}
   return {data:row};
 }};
 const send=jest.fn(async(url,opt)=>({ok:true,json:async()=>opt.body?
  {...JSON.parse(opt.body),status:'valid',id:'test',livemode:false,uuid:'payment'+n}:
  url.includes('payment-summary')?{uuid:'abc',currency:'MXN',installment:n,last_balance,amount:Number(url.split('=')[1])}:orig}));
 for(const amount of [40,60]){
  const input={amount,n,prior:last_balance,form:'03',paid_at:new Date().toISOString(),op:String(n).repeat(36),action:'rep_issue',confirm_uuid:'abc'};
  const run=x=>afterIssue(db,{},x,'sk_test_demo',send);
  const result=await run(input);
  expect(result.uuid).toBeTruthy();
  expect(await run({...input,action:'rep_status'})).toEqual(result);
  await expect(run(input)).rejects.toThrow();
 }
 expect(last_balance).toBe(0);
 expect(send.mock.calls.filter(([,o])=>o.method==='POST'&&o.body.includes('external_id'))).toHaveLength(2);
});
