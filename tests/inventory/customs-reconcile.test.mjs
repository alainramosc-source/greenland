import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileCustoms,proposeErpLinks} from '../../src/lib/customs-reconcile.mjs';

const a='261600000000001',b='261600000000002';
const line={id:'A',numbers:[a],status:'completed',sku:'RED',unit:'PZA',qty:7};
const pair={number:a,code:'F',qty:0,purchased:10,unit:'PZA'};
const report={pairs:[pair],officeIssues:[],sha256:'a'.repeat(64)};
const families=[{code:'F',skus:['RED','BLUE']}];
const receipts=[line,{...line,id:'B',sku:'BLUE',qty:3}];
const run=options=>reconcileCustoms({report,receipts,families,...options});
test('impide reingreso conocido y conserva la propuesta separada del saldo',()=>{
 assert.throws(()=>run({includedLineIds:['a']}),/ya incluida/);
 const diagnostic=run({receipts:[]});
 const review={number:a,code:'F',skus:['red'],evidence:'doc-1',sha256:report.sha256};
 for(const change of [{sha256:'otro'},{skus:['RED','red']},{evidence:' '}]){
   assert.throws(()=>proposeErpLinks(diagnostic,[{...review,...change}]));
 }
 const [pool]=proposeErpLinks(diagnostic,[review]).pools;
 assert.deepEqual(pool.proposal.skus,['RED']);
 assert.deepEqual(pool.skus,[]);
 assert.equal(pool.state,'blocked');
 assert.equal(pool.qty,0);
});
test('no revive agotados ni multiplica saldos o resta dos veces',()=>{
 const {pools}=run({});
 assert.equal(pools.length,1);
 assert.deepEqual(pools[0].skus,['RED','BLUE']);
 assert.equal(pools[0].qty,0);
 assert.equal(pools[0].received,10);
 assert.deepEqual(pools[0].reasons,[]);
 const conflict=run({unused:[{number:a,evidence:'manual'}]}).pools[0];
 assert.equal(conflict.qty,0);
 assert.deepEqual(conflict.reasons,['already_in_erp']);
});
test('no asigna saldo a un código ausente si ya existe el pedimento',()=>{
 const {pools}=run({families:[],unused:[{number:a,evidence:'manual'}]});
 assert.equal(pools.filter(x=>x.qty===null).length,2);
 assert.equal(pools.find(x=>x.code==='RED').reasons[0],'code_missing');
});
test('un desglose parcial o duplicado nunca aporta saldo',()=>{
 const multi={...line,numbers:[a,b]};
 const unused=[{number:b,evidence:'check'}];
 assert.equal(run({receipts:[multi],unused}).pending[0].reason,'split_required');
 for(const split of [[{number:a,qty:3}],[{number:a,qty:3},{number:a,qty:4}]]){
  assert.throws(()=>run({receipts:[{...multi,split}],unused}));
 }
 const split=[{number:a,qty:3},{number:b,qty:4}];
 const parts=run({receipts:[{...multi,split}],unused}).pools;
 assert.equal(parts.find(x=>x.number===b).qty,4);
 assert.equal(parts.find(x=>x.number===b).code,'RED');
 assert(parts.every(x=>x.state==='blocked'));
});
test('histórico separado, procedencia desconocida sin saldo y excepciones visibles',()=>{
 const historical=[{number:b,unit:'SET',qty:4,evidence:'INV'}];
 const {pools,pending}=run({historical,report:{...report,officeIssues:[{number:a,reason:'office_mismatch'}]}});
 assert.equal(pending.length,1);assert.equal(pools.length,1);
 assert.deepEqual(pools[0].reasons,[]);
 assert.equal(pools[0].declared_office,'16');
 assert.throws(()=>run({historical:[{...historical[0],number:a}]}));
 const extra=run({receipts:[{...line,numbers:[b]}]}).pools.find(x=>x.number===b);
 assert.equal(extra.qty,null);assert.deepEqual(extra.reasons,['usage_unknown']);
});
test('excluye borradores y créditos, rechaza origen o equivalencia repetidos',()=>{
 const {pools}=run({receipts:[{...line,status:'draft'},{...line,charge_amount:-1}]});
 assert.equal(pools[0].received,null);
 assert.throws(()=>run({receipts:[line,line]}));
 assert.throws(()=>run({families:[...families,...families]}));
});

test('no propaga aduana a otros códigos ni asigna variantes por familia sin origen',()=>{
 const officeIssues=['A','B'].map(warehouse=>({warehouse,number:a,code:'F',reason:'office_mismatch'}));
 const result=run({receipts:[],report:{...report,officeIssues,pairs:[pair,{...pair,code:'OTHER'}]}});
 assert.deepEqual(result.officeIssues,[]);
 assert.deepEqual(result.pools[0].reasons,['erp_only']);
 assert.deepEqual(result.pools[0].skus,[]);
 assert.deepEqual(result.pools[1].reasons,['erp_only']);
});
test('descarta crédito textual y rechaza cargos corruptos',()=>{
 for(const charge_amount of ['','NaN','1,00',Infinity,{},false])
   assert.throws(()=>run({receipts:[{...line,charge_amount}]}),/Cargo/);
 assert.equal(run({receipts:[{...line,charge_amount:'-1.00'}]}).pools[0].received,null);
});

test('cruce exacto sin inferir unidad, ni repetir partidas o mezclar cortes',async()=>{
 const {receiptPreview}=await import('../../src/lib/customs-server-preview.mjs');
 const row={id:'a',sku:'F',pedimento_number:a,qty:10,reception_date:'2026-01-01'};
 const runPreview=s=>receiptPreview({rpc:async(_,p)=>({data:{total:2,snapshot:p.p_after?s:'A',items:[p.p_after?{...row,id:'b',claimed:'opening'}:row]}})},'test','2026-01-01',report);
 await assert.rejects(runPreview('B'),/corte/);
 const r=await runPreview('A');
 assert.equal(r.pools[0].received,10);
 assert.equal(r.pools[0].qty,0);
 assert.deepEqual(r.pools[0].reasons,['unit_unverified']);
 assert.equal(r.pending[0].reason,'already_claimed');
});
