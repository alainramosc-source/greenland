export async function afterIssue(db,args,input,key,send=fetch){
  if(!/^sk_test_[\w-]+$/.test(key))throw Error();
  const {data:job,error}=await db.rpc('billing_test_lookup',args);
  const {id,uuid}=job?.receipt||{};
  if(error||!uuid||!id||!/^[-\w]+$/.test(id))throw Error();
  const call=async(suffix='',method='GET')=>{
    const response=await send('https://www.facturapi.io/v2/invoices/'+id+suffix,{
      method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(14000),
      headers:{Authorization:'Bearer '+key}
    });
    if(!response.ok)throw Error();
    return response.json();
  };
  const verify=x=>{
    if(x.id!==id||x.livemode!==false||x.type!=='I'||x.uuid?.toLowerCase()!==uuid.toLowerCase())throw Error();
    return x;
  };
  let invoice=verify(await call());
  if(input.action==='rep_balance'){
    const a=Number(input.amount);
    if(invoice.status!=='valid'||invoice.cancellation_status!=='none'||invoice.currency!=='MXN'||
      invoice.payment_method!=='PPD'||job.invoice.payment_method!=='PPD'||!/^\d{1,10}(\.\d{1,2})?$/.test(String(input.amount))||!(a>0))throw Error();
    const s=await call('/payment-summary?amount='+a);
    if(s.currency!=='MXN'||s.uuid?.toLowerCase()!==uuid.toLowerCase()||s.amount!==a||
       !Number.isFinite(s.last_balance)||a>s.last_balance||!Number.isInteger(s.installment)||s.installment<1)throw Error();
    return {installment:s.installment,before:s.last_balance,after:Math.round((s.last_balance-a)*100)/100};
  }
  if(input.action==='cancel_test'){
    if(input.confirm_uuid!==uuid||!['02','03'].includes(input.motive)||invoice.status!=='valid'||
       invoice.cancellation_status!=='none'||invoice.payment_method!=='PUE'||job.invoice.global)throw Error();
    const claim=await db.rpc('lab_cancel_test',{...args,p_motive:input.motive});
    if(claim.error||claim.data!==true)throw Error();
    invoice=verify(await call('?motive='+input.motive,'DELETE'));
  }else if(input.action!=='cancel_status')throw Error();
  const state=invoice.status==='canceled'?'canceled':
    ['pending','rejected','expired'].includes(invoice.cancellation_status)?invoice.cancellation_status:'unknown';
  const saved=await db.rpc('lab_cancel_test',{...args,p_state:state});
  if(saved.error)throw Error();
  return {state};
}
