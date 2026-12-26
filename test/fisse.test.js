import test from 'node:test';
import assert from 'node:assert/strict';
import { avanza } from '../fisse.js';

test('il 31 diventa ultimo del mese e poi torna 31', () => {
  assert.equal(avanza('2027-01-31', 31, 1), '2027-02-28');
  assert.equal(avanza('2027-02-28', 31, 1), '2027-03-31');
});

test('cambio anno, avanti e indietro', () => {
  assert.equal(avanza('2026-11-05', 5, 3), '2027-02-05');
  assert.equal(avanza('2026-12-25', 25, -12), '2025-12-25');
});
