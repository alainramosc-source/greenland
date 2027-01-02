export async function afterIssue(db,args,input,key,send=fetch){
  if(!/^sk_test_[\w-]+$/.test(key))throw Error();
  const {data:job,error}=await db.rpc('billing_test_lookup',args);
  const {id,uuid}=job?.receipt||{};
  if(error||!uuid||!id||!/^[-\w]+$/.test(id))throw Error();
  const call=async(suffix='',method='GET',body=null,root=false)=>{
    const response=await send('https://www.facturapi.io/v2/invoices'+(root?'':'/'+id)+suffix,{
      method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(14000),
      headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})
    });
    if(!response.ok){
      if(method==='POST'&&[400,422].includes(response.status)){
        const e=await response.json();
        return {warning:'Facturapi TEST '+response.status+' '+String(e.message||'').replace(/sk_\w+/g,'***').slice(0,220)};
      }
      throw Error();
    }
    if(suffix==='/preview/pdf')return {};
    if(suffix.endsWith('/xml'))return response.text();
    return response.json();
  };
  const verify=x=>{
    if(x.id!==id||x.livemode!==false||x.type!=='I'||x.uuid?.toLowerCase()!==uuid.toLowerCase())throw Error();
    return x;
  };
  const op=input.op;
  const ledger=async data=>{
    if(!/^[a-f0-9-]{36}$/i.test(op))throw Error();
    const saved=await db.rpc('lab_rep_job',{...args,p_op:op,p_data:data});
    if(saved.error||!saved.data)throw Error();
    return saved.data;
  };
  const external='rep-'+op;
  async function prepare(row,s){
    const {uuid,amount,installment,last_balance,taxes}=s;
    if(Number(amount)!==Number(row.amount)||s.currency!=='MXN')throw Error();
    const doc={uuid,amount,installment,last_balance,taxes};
    const payment={date:new Date(row.paid_at).toISOString(),payment_form:row.form,related_documents:[doc]};
    let warning;
    for(const data of [payment,[payment]]){
      const body={type:'P',customer:job.invoice.customer,complements:[{type:'pago',data}]};
      const preview=await call('/preview/pdf','POST',body,true);
      if(!preview.warning)return {...body,external_id:external,idempotency_key:external};
      warning=preview.warning;
    }
    return {warning};
  }
  async function finish(rep,row){
    if(rep?.warning)return rep;
    if(rep?.type!=='P'||rep.livemode!==false||rep.status!=='valid'||rep.external_id!==external||
       rep.customer?.tax_id!==job.invoice.customer.tax_id||!rep.id||!rep.uuid)throw Error();
    const p=rep.complements?.find(c=>c.type==='pago')?.data;
    const payment=Array.isArray(p)?p[0]:p;
    const doc=payment?.related_documents?.[0];
    if(doc?.uuid?.toLowerCase()!==uuid.toLowerCase()||Number(doc.amount)!==Number(row.amount)||
      Number(doc.installment)!==row.n||payment.payment_form!==row.form){
      if(!/^[\w-]+$/.test(rep.id))throw Error();
      const xml=await call('/'+rep.id+'/xml','GET',null,true);
      const only=(tag)=>{
        const nodes=xml.match(new RegExp('<(?:[\\w-]+:)?'+tag+'\\s[^>]*>','g'));
        if(nodes?.length!==1)throw Error();
        return Object.fromEntries([...nodes[0].matchAll(/\s(\w+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
      };
      const rel=only('DoctoRelacionado');
      if(only('TimbreFiscalDigital').UUID?.toLowerCase()!==rep.uuid.toLowerCase()||
         only('Pago').FormaDePagoP!==row.form||rel.IdDocumento?.toLowerCase()!==uuid.toLowerCase()||
         Number(rel.NumParcialidad)!==row.n||Number(rel.ImpPagado)!==Number(row.amount)||
         Number(rel.ImpSaldoAnt)!==Number(row.prior))return {warning:'XML no coincide con el abono'};
    }
    const stored=await ledger({action:'finish',id:rep.id,uuid:rep.uuid});
    return {uuid:stored.uuid};
  }
  if(['rep_status','rep_retry'].includes(input.action)){
    const row=await ledger({action:'read'});
    if(row.uuid)return {uuid:row.uuid};
    const result=await call('?external_id='+encodeURIComponent(external)+'&limit=2','GET',null,true);
    if(result.total_results===0){
      const s=await call('/payment-summary?amount='+row.amount);
      if(s.installment!==row.n||s.last_balance!==Number(row.prior)||s.uuid?.toLowerCase()!==uuid.toLowerCase())return {warning:'Saldo cambiado. No reenviar.'};
      const draft=await prepare(row,s);
      if(input.action==='rep_retry'&&!draft.warning&&input.confirm_uuid===uuid){
        const inv=verify(await call());
        if(inv.status!=='valid'||inv.cancellation_status!=='none'||inv.payment_method!=='PPD')throw Error();
        return finish(await call('','POST',draft,true),row);
      }
      return {warning:draft.warning||'Sin REP encontrado. Borrador aceptado.'};
    }
    if(result.total_results!==1)throw Error();
    return finish(result.data[0],row);
  }
  let invoice=verify(await call());
  if(['rep_balance','rep_issue'].includes(input.action)){
    const a=Number(input.amount);
    if(invoice.status!=='valid'||invoice.cancellation_status!=='none'||invoice.currency!=='MXN'||
      invoice.payment_method!=='PPD'||job.invoice.payment_method!=='PPD'||!/^\d{1,10}(\.\d{1,2})?$/.test(String(input.amount))||!(a>0))throw Error();
    const s=await call('/payment-summary?amount='+a);
    if(s.currency!=='MXN'||s.uuid?.toLowerCase()!==uuid.toLowerCase()||s.amount!==a||
       !Number.isFinite(s.last_balance)||a>s.last_balance||!Number.isInteger(s.installment)||s.installment<1)throw Error();
    if(input.action==='rep_issue'){
      if(input.confirm_uuid!==uuid||input.n!==s.installment||input.prior!==s.last_balance||
        !['01','03','04','28'].includes(input.form)||!Number.isFinite(Date.parse(input.paid_at))||
        Date.parse(input.paid_at)>Date.now()||Date.parse(input.paid_at)<Date.parse(invoice.date))throw Error();
      const body=await prepare({paid_at:input.paid_at,form:input.form,amount:a},s);
      if(body.warning)return body;
      const row=await ledger({action:'reserve',amount:a,n:s.installment,prior:s.last_balance,form:input.form,paid_at:input.paid_at});
      return finish(await call('','POST',body,true),row);
    }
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
