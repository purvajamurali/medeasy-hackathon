import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePharmacyCommand as p } from '../src/voice/pharmacy.js';

const items = [{ medicine_name: 'Telmisartan' }, { medicine_name: 'Pantoprazole' }, { medicine_name: 'Metformin' }];

test('pharmacist voice commands', () => {
  assert.deepEqual(p('item two verified', items), { action: 'verified', index: 1 });
  assert.deepEqual(p('Metformin checked', items), { action: 'verified', index: 2 });
  assert.deepEqual(p('verify all', items), { action: 'verify_all' });
  assert.deepEqual(p('item 1 unavailable only 10 tablets left', items), { action: 'unavailable', index: 0, note: 'only 10 tablets left' });
  assert.deepEqual(p('pantoprazole out of stock', items), { action: 'unavailable', index: 1, note: 'Out of stock' });
  assert.deepEqual(p('item three needs clarification strength is unclear', items), { action: 'clarification', index: 2, note: 'strength is unclear' });
  assert.deepEqual(p('read item two', items), { action: 'read', index: 1 });
  assert.deepEqual(p('read the prescription', items), { action: 'read_all' });
  assert.deepEqual(p('counsel the patient', items), { action: 'counsel' });
  assert.deepEqual(p('send query to doctor', items), { action: 'query_doctor' });
  assert.deepEqual(p('dispense', items), { action: 'dispense' });
  assert.deepEqual(p('stop listening', items), { action: 'stop' });
  assert.equal(p('item nine verified', items), null, 'out of range');
  assert.equal(p('good morning', items), null);
});
