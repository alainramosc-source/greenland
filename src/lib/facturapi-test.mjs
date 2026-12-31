import {buildFacturapiDraftPayload,createSyntheticCfdiPreviewData,CFDI_PAYMENT_FORMS,CFDI_USES} from './accounting-cfdi.mjs';

function check(condition){
  if(!condition) throw Error('Datos de prueba inválidos');
}
const amount=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;

// No accepting arbitrary PAC JSON, real customer data or warehouse records.
export function testInvoice(input){
  const {clients,series,products,availablePoolsBySku}=createSyntheticCfdiPreviewData();
  const client=clients.find(c=>c.id===input.clientId);
  const serie=series.find(s=>s.id===input.seriesId&&s.active&&s.type==='I');
  check(client&&serie&&Array.isArray(input.lines)&&input.lines.length>0&&input.lines.length<=100);
  check(['PUE','PPD'].includes(input.payment_method)&&CFDI_PAYMENT_FORMS.some(f=>f.code===input.payment_form));
  check((input.payment_method==='PPD')===(input.payment_form==='99'));
  check(CFDI_USES.some(u=>u.code===input.use&&u.code!=='CP01'));
  check(input.currency==='MXN'||(input.currency==='USD'&&amount(input.exchange_rate,0.000001,9999)));
  const lines=input.lines.map(line=>{
    const product=products.find(p=>p.sku===line.sku);
    check(product&&!line.inheritedAllocations&&Number.isSafeInteger(line.quantity)&&amount(line.quantity,1,1000000));
    check(amount(line.unit_price,0.01,1000000)&&amount(line.discount,0,line.quantity*line.unit_price));
    check(['01','02'].includes(line.tax_object)&&[0,0.16,'exempt'].includes(line.iva_rate));
    check(amount(line.ret_iva_rate,0,1)&&amount(line.ret_isr_rate,0,1));
    const allocationsById=line.allocationsById;
    check(allocationsById&&typeof allocationsById==='object'&&!Array.isArray(allocationsById));
    for(const [id,qty] of Object.entries(allocationsById)){
      check(availablePoolsBySku[product.sku]?.some(p=>String(p.id)===id)&&Number.isSafeInteger(qty)&&qty>=0);
    }
    return {...product,quantity:line.quantity,unit_price:line.unit_price,discount:line.discount,
      tax_object:line.tax_object,iva_rate:line.iva_rate,ret_iva_rate:line.ret_iva_rate,ret_isr_rate:line.ret_isr_rate,allocationsById};
  });
  const draft=buildFacturapiDraftPayload({client,series:serie,lines,availablePoolsBySku,
    payment_form:input.payment_form,payment_method:input.payment_method,use:input.use,
    currency:input.currency,exchange_rate:input.exchange_rate});
  check(draft.valid);
  const d=draft.payload;
  return {type:'I',series:d.series,folio_number:d.folio_number,
    payment_method:d.payment_method,payment_form:d.payment_form,currency:d.currency,use:d.use,
    ...(d.currency==='USD'?{exchange:d.exchange}:{}),
    customer:{legal_name:client.legal_name,tax_id:client.tax_id,tax_system:client.tax_system,address:{zip:client.zip}},
    items:d.items.map(({product,quantity,discount,customs_keys})=>({
      product,quantity,discount,...(customs_keys.length?{customs_keys}:{})
    }))};
}
