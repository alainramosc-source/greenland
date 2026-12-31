import {customsNumber} from './customs-opening.mjs';

// A dated snapshot and separate documentary lines. Never allocate by quantity alone.
export function linkReceiptEvidence(rows, evidence) {
  const groups=new Map(), consumed=new Set(), ids=new Set();
  const key=(op,sku)=>JSON.stringify([op.trim().toUpperCase(),sku.trim().toUpperCase()]);
  for(const item of evidence){
    const k=key(item.operation,item.sku);
    if(!item.reference?.trim()||!item.invoice?.trim()||!item.containers?.trim()||
       !Number.isSafeInteger(item.qty)||item.qty<=0)throw Error('Evidencia incompleta');
    const items=groups.get(k)??[];
    const number=customsNumber(item.number);
    if(items.some(x=>x.number===number))throw Error('Desglose repetido');
    items.push({number,qty:item.qty,evidence:{reference:item.reference,invoice:item.invoice,containers:item.containers}});
    groups.set(k,items);
  }
  const result=rows.map(row=>{
    if(!row.id||ids.has(row.id))throw Error('Identificador ausente o repetido');
    ids.add(row.id);
    const numbers=row.pedimento_number.split('/').map(customsNumber);
    const k=key(row.operation_number,row.sku),split=groups.get(k);
    if(split){
      if(consumed.has(k)||split.some(x=>!numbers.includes(x.number))||
         split.reduce((sum,x)=>sum+x.qty,0)!==row.qty)throw Error('Desglose incompatible con la partida '+row.id);
      consumed.add(k);
    }
    return {...row,numbers,split,status:'completed'};
  });
  if(consumed.size!==groups.size)throw Error('Desglose sin recepción');
  return result;
}
