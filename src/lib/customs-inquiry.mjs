import {parseCustomsNumber} from './customs-number.mjs';

export async function fetchInquiry(db,company=null,day=null){
  let snapshot,total,received,after=null;
  const items=[];
  do {
    const {data,error}=await db.rpc('customs_inquiry_page',{p_company:company,p_day:day,p_after:after});
    if(error?.code==='PGRST202'||error?.code==='42883')
      throw Object.assign(Error('RPC no disponible'),{code:'RECEIPT_RPC_UNAVAILABLE'});
    if(error||!data?.snapshot||!Array.isArray(data.items)||!Number.isSafeInteger(data.total)||data.total<0)
      throw Error('No se pudieron consultar las recepciones');
    snapshot??=data.snapshot;
    total??=data.total;
    received??=data.received;
    if(snapshot!==data.snapshot||total!==data.total||(!data.items.length&&items.length<total))
      throw Error('Cambió el corte. Actualiza la consulta.');
    for(const row of data.items){
      if(!row.id||(after&&row.id<=after)||items.length>=total)throw Error('Cursor inconsistente');
      after=row.id;
      items.push(row);
    }
  } while(items.length<total);
  return {items,snapshot,received};
}

export function inquiryParts(row){
  try {
    const numbers=row.pedimento_number.split('/').map(s=>parseCustomsNumber(s.trim().replace(/^(\d{2}) {1,2}(\d{2}) {1,2}(\d{4}) {1,2}(\d{7})$/,'$1$2$3$4')).number);
    if(new Set(numbers).size!==numbers.length||!Number.isSafeInteger(row.qty)||row.qty<=0)return [];
    if(numbers.length===1)return [{number:numbers[0],qty:row.qty}];
    if(!Array.isArray(row.split)||new Set(row.split.map(p=>p.number)).size!==row.split.length||
       row.split.some(p=>!numbers.includes(p.number)||!Number.isSafeInteger(p.qty)||p.qty<=0||!p.evidence?.invoice)||
       row.split.reduce((s,p)=>s+p.qty,0)!==row.qty)return [];
    return row.split;
  } catch {return [];}
}
