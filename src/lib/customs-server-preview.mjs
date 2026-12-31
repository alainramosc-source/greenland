import {fetchInquiry,inquiryParts} from './customs-inquiry.mjs';
import {reconcileCustoms} from './customs-reconcile.mjs';

export async function receiptPreview(db,company,day,report){
  const receipts=[], pending=[];
  const {items,snapshot}=await fetchInquiry(db,company,day);
  for(const row of items){
      const parts=inquiryParts(row);
      const reason=row.claimed?'already_claimed':!row.reception_date?'date_required':
        !row.sku?.trim()?'sku_required':!parts.length?'number_or_split_required':
        !Number.isSafeInteger(row.qty)||row.qty<=0?'quantity_required':null;
      if(reason){pending.push({...row,reason});continue;}
      // The receipt schema lacks the documentary unit. Never infer it from the ERP.
      receipts.push({...row,status:'completed',evidence:parts[0]?.evidence,numbers:parts.map(p=>p.number),unit:'SIN_CONFIRMAR'});
    }

  const result=reconcileCustoms({report,receipts});
  for(const pool of result.pools){
    if(pool.received!==null) pool.reasons.push('unit_unverified');
    pool.reasons=pool.reasons.map(r=>r==='erp_only'?'no_exact_match':r==='unit_mismatch'?'unit_unverified':r);
    pool.reasons=[...new Set(pool.reasons)];
  }
  return {...result,pending:[...pending,...(result.pending??[])],day,snapshot,lineCount:items.length,stage:'receipt_exact_preview'};
}
