/** @jest-environment node */
import {readFileSync} from 'node:fs';
import {previewLocalXls} from './customs-local-preview.mjs';
test('rechaza contenido no XLS y tamaños excesivos',async()=>{
  await expect(previewLocalXls(new Blob(['texto']))).rejects.toThrow(/binario/);
  await expect(previewLocalXls({size:4194305})).rejects.toThrow(/MiB/);
});
const local=process.env.CUSTOMS_TEST_XLS;
(local?test:test.skip)('el XLS local solo produce saldos bloqueados',async()=>{
  const data=await previewLocalXls(new Blob([readFileSync(local)]));
  expect(data.pools.length).toBeGreaterThan(0);
  expect(data.pools.every(p=>p.state==='blocked')).toBe(true);
  expect(data.companyLabel).toBeTruthy();
  console.info('Partidas, saldo, alertas',data.pools.length,data.pools.reduce((n,p)=>n+p.qty,0),data.officeIssues.length);
});
