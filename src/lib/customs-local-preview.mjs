import {offices} from './customs-offices.mjs';
import {readCustomsReport} from './customs-report.mjs';
import {reconcileCustoms} from './customs-reconcile.mjs';
export async function previewLocalXls(file){
  if(file.size>4194304)throw Error('El límite es 4 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(![208,207,17,224,161,177,26,225].every((v,i)=>bytes[i]===v))throw Error('Selecciona el XLS binario de CONTPAQi.');
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const sha=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const report=readCustomsReport(bytes,offices,sha);
  if(typeof report.companyLabel!=='string'||!report.companyLabel.trim())throw Error('Falta la razón social del reporte.');
  const result=reconcileCustoms({report,receipts:[]});
  for(const pool of result.pools)pool.reasons=pool.reasons.map(r=>r==='erp_only'?'receipts_pending':r);
  return {...result,officeIssues:report.officeIssues,companyLabel:report.companyLabel,blockCount:report.blocks.length,stage:'erp_only_preview'};
}
