const url='https://www.facturapi.io/v2/invoices';
export function testEnabled(env){
  return env.FACTURAPI_TEST_ISSUE==='enabled' && /^sk_test_[a-zA-Z0-9_-]+$/.test(env.FACTURAPI_TEST_KEY||'') &&
    (env.VERCEL_ENV==='preview'||(!env.VERCEL_ENV&&env.NODE_ENV==='development')) &&
    Boolean(env.SUPABASE_SERVICE_ROLE_KEY && env.NEXT_PUBLIC_SUPABASE_URL &&
      env.FACTURAPI_TEST_DATABASE===env.NEXT_PUBLIC_SUPABASE_URL);
}
export function provider(key,send=fetch){
  if(!/^sk_test_[a-zA-Z0-9_-]+$/.test(key||'')) throw Error('TEST only');
  const call=(suffix,body)=>send(url+suffix,{
    method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
    headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  return {
    async resolve(job){
      if(job.receipt) return null;
      const response=job.send===true?await call('',job.invoice):
        await call('?external_id='+encodeURIComponent(job.invoice.external_id)+'&limit=2');
      if(!response.ok) return null;
      const body=await response.json();
      const invoice=job.send===true?body:body.total_results===1&&body.data?.length===1?body.data[0]:null;
      if(!invoice||invoice.livemode!==false||invoice.status!=='valid'||invoice.type!=='I'||
        invoice.external_id!==job.invoice.external_id||invoice.customer?.tax_id!==job.invoice.customer.tax_id||
        !invoice.id||!invoice.uuid) return null;
      const {id,uuid,status,livemode,external_id,series,folio_number,total,currency}=invoice;
      return {id,uuid,status,livemode,external_id,series,folio_number,total,currency};
    },
    async file(receipt,format){
      if(!['pdf','xml'].includes(format)||!receipt?.id||!/^[\w-]+$/.test(receipt.id))throw Error('Archivo inválido');
      const response=await call('/'+receipt.id+'/'+format);
      if(!response.ok)throw Error('Descarga pendiente');
      const bytes=Buffer.from(await response.arrayBuffer());
      if(format==='pdf'?bytes.subarray(0,5).toString()!=='%PDF-':
        !(/<cfdi:Comprobante\b/.test(bytes.toString())&&bytes.toString().toLowerCase().includes(receipt.uuid.toLowerCase())))
        throw Error('Archivo inválido');
      return bytes;
    }
  };
}
