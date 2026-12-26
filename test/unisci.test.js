import test from 'node:test';
import assert from 'node:assert/strict';
import { simili, unisciFoto } from '../unisci.js';

const A = ['COOP', 'LATTE 1,59', 'PANE 2,30', 'MELE GOLDEN 3,15', 'RISO ARBORIO 2,10'];
const B = ['PANE 2,30', 'MELE GOLDFN 3,15', 'RISO ARBORIO 2,10', 'BIRRA 1,20', 'ACETO 0,90', 'SALE FINO 0,50'];
const C = ['ACETO 0,90', 'SALE FINO 0,50', 'TOTALE 11,74'];
const TUTTE = ['COOP', 'LATTE 1,59', 'PANE 2,30', 'MELE GOLDEN 3,15', 'RISO ARBORIO 2,10', 'BIRRA 1,20', 'ACETO 0,90', 'SALE FINO 0,50', 'TOTALE 11,74'];

test('righe ripetute contate una volta sola, anche con errori di lettura', () => {
  assert.deepEqual(unisciFoto([A, B, C]), { righe: TUTTE, ordine: [0, 1, 2], staccate: false });
});

test('foto in disordine: ordine ricostruito', () => {
  const esito = unisciFoto([C, A, B]);
  assert.deepEqual(esito.righe, TUTTE);
  assert.deepEqual(esito.ordine, [1, 2, 0]);
});

test('righe tagliate ai bordi e riga saltata', () => {
  const esito = unisciFoto([[...A, '~IRPA'], ['x', 'PANE 2,30', 'RISO ARBORIO 2,10', 'BIRRA 1,20']]);
  assert.deepEqual(esito.righe, ['COOP', 'LATTE 1,59', 'PANE 2,30', 'RISO ARBORIO 2,10', 'BIRRA 1,20']);
});

test('nessuna riga in comune: tutto tenuto e segnalato', () => {
  const esito = unisciFoto([A, C]);
  assert.deepEqual(esito.righe, [...A, ...C]);
  assert.equal(esito.staccate, true);
});

test('una foto sola e foto vuota', () => {
  assert.deepEqual(unisciFoto([A]), { righe: A, ordine: [0], staccate: false });
  assert.deepEqual(unisciFoto([[]]), { righe: [], ordine: [0], staccate: false });
});

test('prezzo diverso: articolo diverso', () => {
  assert.equal(simili('YOGURT 0,60', 'YOGURT 0,80'), false);
  assert.equal(simili('YOGURT BIANCO 0,60', 'Y0GURT BIANCO 0,60'), true);
});
