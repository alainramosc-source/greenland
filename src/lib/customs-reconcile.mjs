// Server-side proposal only. Balances in the ERP already include historical movements.
import {customsNumber} from './customs-opening.mjs';

function token(value){
  if(typeof value!=='string'||!value.trim()) throw Error('Falta identificador');
  return value.trim().toUpperCase();
}
function quantity(n,min=0){
  if(!Number.isSafeInteger(n)||n<min)throw Error('Cantidad inválida');
  return n;
}
const key=(number,code)=>JSON.stringify([number,code]);
export function normalizeCharge(value){
  if(value==null)return null;
  if(typeof value==='string' && /^[-+]?\d+(?:\.\d+)?$/.test(value.trim()))value=Number(value);
  if(!Number.isFinite(value))throw Error('Cargo de recepción inválido');
  return value;
}
export function reconcileCustoms({report,receipts,families=[],unused=[],historical=[],includedLineIds=[]}){
  const aliases=new Map(),balances=new Map(),byNumber=new Set();
  const confirmed=new Map(),lines=new Set(),sources=new Map(),pending=[],unresolved=new Set(),receipted=new Set();
  const included=new Set(includedLineIds.map(token));
  for(const {code,skus} of families){
    for(const sku of skus){
      const s=token(sku);
      if(aliases.has(s))throw Error('Equivalencia ambigua');
      aliases.set(s,token(code));
    }
  }
  for(const {number,evidence} of unused){
    const p=customsNumber(number);
    if(confirmed.has(p)||!evidence?.trim())throw Error('Confirmación inválida');
    confirmed.set(p,evidence);
  }
  for(const pair of report.pairs){
    const number=customsNumber(pair.number),code=token(pair.code),k=key(number,code);
    if(balances.has(k))throw Error('Saldo duplicado');
    balances.set(k,{number,code,unit:token(pair.unit),qty:quantity(pair.qty),purchased:quantity(pair.purchased)});
    byNumber.add(number);
  }
  for(const line of receipts){
    if(line.status!=='completed'||normalizeCharge(line.charge_amount)<0)continue;
    const id=token(line.id);
    if(included.has(id))throw Error('Partida ya incluida en apertura');
    if(lines.has(id))throw Error('Partida de recepción duplicada');
    lines.add(id);
    const sku=token(line.sku),unit=token(line.unit),qty=quantity(line.qty,1);
    const numbers=line.numbers.map(customsNumber);
    if(!numbers.length||new Set(numbers).size!==numbers.length)throw Error('Pedimentos de recepción inválidos');
    for(const n of numbers)receipted.add(n);
    const parts=numbers.length===1?[{number:numbers[0],qty}]:line.split;
    if(!parts?.length){
      pending.push({id,sku,qty,numbers,reason:'split_required'});
      numbers.forEach(n=>unresolved.add(n));
      continue;
    }
    const seen=new Set();
    let total=0;
    for(const part of parts){
      const n=customsNumber(part.number);
      if(!numbers.includes(n)||seen.has(n))throw Error('Pedimento ajeno o repetido en desglose');
      seen.add(n);
      total=quantity(total+quantity(part.qty,1));
      const code=byNumber.has(n)?aliases.get(sku)??sku:sku;
      const k=key(n,code);
      const src=sources.get(k)??{number:n,code,unit,received:0,skus:new Set(),links:[]};
      if(src.unit!==unit)throw Error('Unidades incompatibles en recepción');
      src.received=quantity(src.received+part.qty);
      src.skus.add(sku);
      src.links.push({id,sku,qty:part.qty,evidence:part.evidence??line.evidence??null});
      sources.set(k,src);
    }
    if(total!==qty)throw Error('Desglose sin cuadre');
  }
  const pools=[];
  for(const k of new Set([...balances.keys(),...sources.keys()])){
    const erp=balances.get(k),src=sources.get(k),{number,code,unit}=erp??src;
    const reasons=[];
    const evidence=confirmed.get(number);
    if(unresolved.has(number))reasons.push('split_required');
    if(erp){
      if(evidence)reasons.push('already_in_erp');
      if(!src)reasons.push('erp_only');
      else if(erp.unit!==src.unit)reasons.push('unit_mismatch');
      else if(erp.purchased!==src.received)reasons.push('purchase_mismatch');
    }else if(byNumber.has(number))reasons.push('code_missing');
    else if(!evidence)reasons.push('usage_unknown');
    else reasons.push('verify_other_movements');
    // Null denotes unknown, not a zero or a balance eligible for sale.
    const qty=erp?erp.qty:byNumber.has(number)||!evidence||unresolved.has(number)?null:src.received;
    pools.push({number,declared_office:number.slice(2,4),code,unit,qty,state:'blocked',source:erp?'erp':'receipt',
      purchased:erp?.purchased??null,received:src?.received??null,skus:[...(src?.skus??[])],
      links:src?.links??[],reasons,evidence:erp?report.sha256:evidence??null});
  }
  const known=new Set([...byNumber,...pools.map(p=>p.number),...unresolved]);
  for(const item of historical){
    const number=customsNumber(item.number);
    if(known.has(number))throw Error('Pedimento histórico ya incluido');
    known.add(number);
    pending.push({number,qty:quantity(item.qty,1),unit:token(item.unit),evidence:item.evidence,
      reason:'historical_sku_and_opening_required'});
  }
  for(const number of confirmed.keys())if(!receipted.has(number))throw Error('Confirmación sin recepción');
  // Manual ERP labels remain in the original report only.
  return {pools,pending,officeIssues:[],sha256:report.sha256};
}

// Analyst proposal only. Evidence must come from a server-side review, never an upload field.
export function proposeErpLinks(diagnostic, reviews){
  const index=new Map(diagnostic.pools.map(p=>[key(p.number,p.code),p]));
  const proposals=new Map();
  for(const review of reviews){
    const k=key(customsNumber(review.number),token(review.code));
    const pool=index.get(k);
    if(!pool?.reasons.includes('erp_only')||pool.state!=='blocked'||proposals.has(k))
      throw Error('Partida sin origen inválida o repetida');
    if(!/^[a-f0-9]{64}$/.test(diagnostic.sha256)||review.sha256!==diagnostic.sha256||
       typeof review.evidence!=='string'||!review.evidence.trim()||
       !Array.isArray(review.skus)||!review.skus.length)
      throw Error('Falta evidencia de la revisión');
    const skus=review.skus.map(token);
    if(new Set(skus).size!==skus.length)throw Error('SKU repetido');
    proposals.set(k,{skus,evidence:review.evidence.trim()});
  }
  return {...diagnostic,pools:diagnostic.pools.map(p=>{
    const proposal=proposals.get(key(p.number,p.code));
    return proposal?{...p,proposal}:p;
  })};
}
