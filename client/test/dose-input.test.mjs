import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretDose } from '../src/lib/doseInput.js';

const atenolol = { form: 'tablet', strengths: ['25 mg', '50 mg'] };
const syrup = { form: 'syrup', strengths: ['250 mg/5 ml'] };

test('"50 mg" typed as dose becomes the strength', () => {
  const r = interpretDose('50 mg', atenolol);
  assert.equal(r.strength, '50 mg');
  assert.equal(r.dose_qty, undefined);
  assert.match(r.note, /strength/);
});
test('a bare "50" on a tablet is the strength, not 50 tablets', () => {
  assert.equal(interpretDose('50', atenolol).strength, '50 mg');
});
test('small numbers and counted units stay the dose', () => {
  assert.deepEqual(interpretDose('2', atenolol), { dose_qty: 2 });
  assert.deepEqual(interpretDose('1 tablet', atenolol), { dose_qty: 1, dose_unit: 'tablet' });
  assert.deepEqual(interpretDose('half', atenolol), { dose_qty: 0.5 });
  assert.deepEqual(interpretDose('5', syrup), { dose_qty: 5 });
});
test('strength and dose together', () => {
  assert.deepEqual(interpretDose('50 milligram 1 tab', atenolol), { strength: '50 mg', dose_qty: 1, dose_unit: 'tablet' });
  assert.equal(interpretDose('250 mg per 5 ml', syrup).strength, '250 mg/5 ml');
});
