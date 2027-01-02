import {createHash} from 'node:crypto';
import {readCustomsReport} from './customs-report.mjs';
export {customsNumber} from './customs-report.mjs';
export function parseCustomsReport(bytes,officeCodes=new Map()){
  return readCustomsReport(bytes,officeCodes,createHash('sha256').update(bytes).digest('hex'));
}
