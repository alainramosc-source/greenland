import test from 'node:test';
import assert from 'node:assert/strict';
import {linkReceiptEvidence} from '../../src/lib/customs-evidence.mjs';
const a='261600000000001',b='261600000000002';
const row={operation_number:'OP1',sku:'A',pedimento_number:a+' / '+b,id:'line1',qty:10};
const e={operation:'op1',sku:'A',number:a,qty:7,reference:'ref',invoice:'F',containers:'X'};
const parts=[e,{...e,number:b,qty:3}];
test('desglose por operación y SKU con trazabilidad',()=>{
 assert.equal(linkReceiptEvidence([row],parts)[0].split[1].qty,3);
 assert.equal(linkReceiptEvidence([row],[])[0].split,undefined);
});
test('rechaza duplicidad, ambigüedad, otra operación, pedimento ajeno y evidencia incompleta',()=>{
 for(const bad of [[e],[e,e],[{...e,operation:'OP2'}],[{...e,qty:10,number:'261600000000003'}],[{...e,qty:10,invoice:''}]])
   assert.throws(()=>linkReceiptEvidence([row],bad));
 assert.throws(()=>linkReceiptEvidence([row,{...row,id:'line2'}],parts));
});
