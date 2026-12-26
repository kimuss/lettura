import test from 'node:test';
import assert from 'node:assert/strict';
import { articoliDaTesto, spesaDaTesto } from '../dettatura.js';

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

// frase -> negozio, totale, pagamento, data, articoli
const OGGI = '2026-12-01';
const IERI = '2026-11-30';
const spese = {
  'quaranta euro benzina da Q8 con carta': ['Q8', 4000, 'Carta', OGGI, [['Benzina', 4000, 'Trasporti']]],
  'Benzina da Q8, 40 euro, con la carta.': ['Q8', 4000, 'Carta', OGGI, [['Benzina', 4000, 'Trasporti']]],
  'Ho speso 45,20 € al Conad con il bancomat.': ['Conad', 4520, 'Carta', OGGI, [['Spesa', 4520, 'Altro']]],
  'spesa all’Esselunga 45 euro e 20 contanti': ['Esselunga', 4520, 'Contanti', OGGI, [['Spesa', 4520, 'Altro']]],
  'ieri pizza da Mario trenta euro carta di credito': ['Mario', 3000, 'Carta', IERI, [['Pizza', 3000, 'Pane, pasta e cereali']]],
  'un caffè al bar un euro e venti in contanti': ['Bar', 120, 'Contanti', OGGI, [['Caffè', 120, 'Ristoranti e bar']]],
  'parcheggio due euro': ['Parcheggio', 200, '', OGGI, [['Parcheggio', 200, 'Trasporti']]],
  'carta igienica 3 euro da Tigotà con carta': ['Tigotà', 300, 'Carta', OGGI, [['Carta igienica', 300, 'Casa e pulizia']]],
  'carta igienica 3 euro': ['Carta igienica', 300, '', OGGI, [['Carta igienica', 300, 'Casa e pulizia']]],
  'pizza da asporto 10 euro': ['Pizza da asporto', 1000, '', OGGI, [['Pizza da asporto', 1000, 'Pane, pasta e cereali']]],
  'divano 1.200 euro da Ikea con bonifico': ['Ikea', 120000, 'Bonifico', OGGI, [['Divano', 120000, 'Altro']]],
  'latte uno e cinquanta, pane due euro, al Conad con carta': ['Conad', 350, 'Carta', OGGI, [['Latte', 150, 'Latticini e uova'], ['Pane', 200, 'Pane, pasta e cereali']]],
  'due euro pane, tre euro latte al Lidl': ['Lidl', 500, '', OGGI, [['Pane', 200, 'Pane, pasta e cereali'], ['Latte', 300, 'Latticini e uova']]],
  'pollo 12 euro dalla rosticceria Da Gino': ['Rosticceria Da Gino', 1200, '', OGGI, [['Pollo', 1200, 'Carne e pesce']]],
  'benzina da Q8 con carta': ['Q8', null, 'Carta', OGGI, [['Benzina', null, 'Trasporti']]],
  'quaranta euro': ['', 4000, '', OGGI, [['Spesa', 4000, 'Altro']]],
  '': ['', null, '', OGGI, []],
};
for (const [frase, attesa] of Object.entries(spese)) {
  test(`spesa rapida: "${frase}"`, () => {
    const s = spesaDaTesto(frase, { oggi: OGGI, negozi: ['Rosticceria Da Gino'] });
    assert.deepEqual([s.negozio, s.totale, s.pagamento, s.data, s.articoli.map((a) => [a.descrizione, a.prezzo, a.categoria])], attesa);
  });
}
