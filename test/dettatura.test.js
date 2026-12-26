import test from 'node:test';
import assert from 'node:assert/strict';
import { articoliDaTesto } from '../dettatura.js';

const casi = {
  'latte uno e cinquanta, pane due euro, mele tre e quindici': [['Latte', 150], ['Pane', 200], ['Mele', 315]],
  'Latte 1,50€, pane 2€, mele 3.15.': [['Latte', 150], ['Pane', 200], ['Mele', 315]],
  'Latte, 1,50, pane, 2 euro.': [['Latte', 150], ['Pane', 200]],
  'latte uno cinquanta pane due euro e dieci': [['Latte', 150], ['Pane', 210]],
  'latte a un euro e mezzo e pane ottanta centesimi': [['Latte', 150], ['Pane', 80]],
  'due mele tre euro e tre pere due euro': [['Due mele', 300], ['Tre pere', 200]],
  'un litro di latte 1 euro e 20 centesimi': [['Un litro di latte', 120]],
  'acqua 6 bottiglie € 2,40': [['Acqua 6 bottiglie', 240]],
  'pane e latte ventotto euro e novantanove': [['Pane e latte', 2899]],
  'pane due, mele tre': [['Pane', 200], ['Mele', 300]],
  'caffè trentatré euro': [['Caffè', 3300]],
  'spesa centoventi euro': [['Spesa', 12000]],
  'latte, pane due euro': [['Latte', null], ['Pane', 200]],
  'sconto 1 euro': [['Sconto', -100]],
  'latte 1L 1,59': [['Latte 1L', 159]],
  '': [],
  '2 euro.': [],
};

for (const [frase, attesi] of Object.entries(casi)) {
  test(`dettato: "${frase}"`, () => {
    assert.deepEqual(articoliDaTesto(frase).map((a) => [a.descrizione, a.prezzo]), attesi);
  });
}

test('dettato: categoria proposta', () => {
  assert.equal(articoliDaTesto('latte 1,50')[0].categoria, 'Latticini e uova');
});
