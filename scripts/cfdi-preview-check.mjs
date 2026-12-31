// Only for the isolated review branch. No real customer, email, invoice or stored PDF.
import {createSyntheticCfdiPreviewData,autoDistributePedimentosFifo} from '../src/lib/accounting-cfdi.mjs';
import {testInvoice} from '../src/lib/facturapi-test.mjs';

if(process.env.VERCEL_ENV==='preview' && process.env.VERCEL_GIT_COMMIT_REF==='preview/cfdi-test-01'){
  const key=process.env.FACTURAPI_TEST_KEY;
  if(!/^sk_test_[a-zA-Z0-9_-]+$/.test(key||''))console.log('CFDI_PREVIEW missing_test_key');
  else {
    const seed=createSyntheticCfdiPreviewData();
    const lines=[100,25].map((quantity,i)=>{
      const product=seed.products[i];
      const {allocationsById}=autoDistributePedimentosFifo(seed.availablePoolsBySku[product.sku],quantity);
      return {...product,quantity,allocationsById,discount:0,ret_isr_rate:0,ret_iva_rate:0};
    });
    const payload=testInvoice({clientId:seed.clients[1].id,seriesId:seed.series[0].id,payment_method:'PUE',
      payment_form:'03',use:'G01',currency:'MXN',lines});
    try{
      const res=await fetch('https://www.facturapi.io/v2/invoices/preview/pdf',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/pdf'},
        body:JSON.stringify(payload)
      });
      const bytes=Buffer.from(await res.arrayBuffer());
      const ok=res.ok&&bytes.subarray(0,5).toString()==='%PDF-'&&bytes.includes(Buffer.from('%%EOF'));
      console.log('CFDI_PREVIEW',res.status,ok?'PDF_OK':'NO_PDF',ok?bytes.length:0);
    }catch{console.log('CFDI_PREVIEW transport_error')}
  }
}
