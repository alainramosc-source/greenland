import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCustomsNumber,validateCustomsOffice} from '../../src/lib/customs-number.mjs';
import {customsNumber} from '../../src/lib/customs-opening.mjs';
test('captura estricta y formato CFDI',()=>{
  const pdf='26  51  1931  6000085';
  assert.equal(parseCustomsNumber('265119316000085').formatted,pdf);
  assert.equal(validateCustomsOffice(pdf,'51').office,'51');
  assert.throws(()=>validateCustomsOffice(pdf,'16'),/51.*16/);
  assert.throws(()=>validateCustomsOffice(pdf,null));
  for(const bad of ['26 51 1931 6000085','26511931600008','2651193160000850','26511931600008A','265  1  1931  6000085'])
    assert.throws(()=>parseCustomsNumber(bad));
});
test('lectura histórica sin mover separadores arbitrarios',()=>{
  assert.equal(customsNumber("'26 51 1931 6000085"),'265119316000085');
  assert.throws(()=>customsNumber('265 1 1931 6000085'));
});
