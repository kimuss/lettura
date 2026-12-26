import test from 'node:test';
import assert from 'node:assert/strict';
import { ESEMPI, rispondi } from '../domande.js';

const OGGI = '2026-12-26';
let id = 0;
const spesa = (negozio, data, articoli, altro = {}) => ({
  id: ++id, negozio, data, totale: articoli.reduce((t, a) => t + a[1], 0),
  scadenza: null, pagata: 1, consumo: '', pagamento: '', ...altro,
  articoli: articoli.map(([descrizione, prezzo, categoria]) => ({ descrizione, prezzo, categoria })),
});
const dati = {
  spese: [
    spesa('Conad', '2026-12-20', [['Latte intero', 159, 'Latticini e uova'], ['Pane', 230, 'Pane, pasta e cereali']], { pagamento: 'Carta' }),
    spesa('CONAD CITY SRL', '2026-11-10', [['Latte intero', 149, 'Latticini e uova'], ['Acqua naturale', 200, 'Bevande']], { pagamento: 'Contanti' }),
    spesa('Lidl', '2026-11-28', [['Latte', 109, 'Latticini e uova']]),
    spesa('Sorgenia', '2026-12-05', [['Bolletta luce', 8050, 'Bollette']], { consumo: '210 kWh', pagata: 0, scadenza: '2026-12-30' }),
    spesa('Sorgenia', '2026-10-05', [['Bolletta luce', 7000, 'Bollette']], { consumo: '1.190,5 kWh' }),
    spesa('Sorgenia', '2026-06-05', [['Bolletta luce', 5000, 'Bollette']]),
    spesa('Sorgenia', '2026-11-07', [['Bolletta gas', 9000, 'Bollette']]),
    spesa('Affitto', '2026-12-01', [['Affitto', 65000, 'Affitto e mutuo']]),
  ],
  fisse: [{ nome: 'Affitto', importo: 65000, categoria: 'Affitto e mutuo', ogni_mesi: 1, prossima: '2027-01-01', fine: null }],
  contratti: [
    { nome: 'Sorgenia luce', scadenza: '2027-03-15', note: 'disdetta 30 giorni prima' },
    { nome: 'Assicurazione auto', scadenza: '2027-01-10', note: '' },
  ],
};
const chiedi = (domanda, altri = dati) => rispondi(domanda, altri, OGGI).risposta;

test('somme: periodo, negozio, bolletta, categoria, articolo e pagamento', () => {
  for (const [domanda, atteso] of [
    ['Quanto ho pagato negli ultimi 3 mesi di corrente?', /dal 27 settembre a oggi, hai speso 150,50 euro in bollette della luce.*80,50 euro sono ancora da pagare/],
    ['quanto ho pagato negli ultimi tre mesi di corrente', /150,50 euro/],
    ['Somma tutte le spese al Conad', /^In tutto.* 7,38 euro da Conad, in 2 spese/],
    ['quanto ho speso di latte al conad con la carta', / 1,59 euro per latte da Conad con carta/],
    ['quanto ho speso in contanti', / 3,49 euro in contanti/],
    ['quanto ho speso di gas a novembre', /^A novembre hai speso 90 euro/],
    ['quanto ho speso da ottobre a novembre', /^Dal 1° ottobre al 30 novembre hai speso 164,58 euro/],
    ['quanto ho speso di acqua', / 2 euro per acqua/],
    ['quanto ho speso in alimentari', / 8,47 euro in alimentari/],
    ['quanto ho speso', /^Questo mese hai speso 734,39 euro/],
  ]) assert.match(chiedi(domanda), atteso, domanda);
});

test('una parola sconosciuta non diventa mai un totale generale', () => {
  assert.equal(chiedi('quanto ho speso dal dentista'), 'Non trovo spese per dentista.');
  assert.equal(chiedi("quanto ho speso all'Esselunga"), 'Non trovo spese da Esselunga.');
  assert.match(chiedi('quanto ho speso di latte a gennaio'), /^A gennaio non trovo spese per latte\. L'ultima è del 20 dicembre/);
  assert.equal(rispondi('accendi la luce', dati, OGGI).capita, false);
  assert.equal(rispondi('', dati, OGGI).capita, false);
});

test('scadenze, contratti, bollette da pagare e spese fisse', () => {
  for (const [domanda, atteso] of [
    ['Quando scade il contratto di Sorgenia?', /^Il contratto Sorgenia luce scade il 15 marzo 2027, tra 79 giorni\. Nota: disdetta/],
    ["quando scade l'assicurazione dell'auto", /^Il contratto Assicurazione auto scade il 10 gennaio 2027/],
    ['quando scade il contratto del telefono', /^Non trovo un contratto per telefono/],
    ['quando scade la bolletta della luce', /^Sorgenia, 80,50 euro, scade il 30 dicembre, tra 4 giorni\.$/],
    ['cosa scade nei prossimi 30 giorni', /3 scadenze\. Sorgenia.*Affitto.*Assicurazione auto/],
    ['cosa devo pagare', /^Da pagare: Sorgenia, 80,50 euro/],
    ['ho pagato la bolletta della luce', /^No, è ancora da pagare/],
    ['ho pagato la bolletta del gas', /^Sì, risulta pagata: 7 novembre/],
    ['ci sono bollette scadute', /^Non risultano pagamenti scaduti/],
    ["quando pago l'affitto", /^Affitto: prossimo pagamento il 1° gennaio 2027/],
    ['quanto spendo di spese fisse', /650 euro al mese/],
  ]) assert.match(chiedi(domanda), atteso, domanda);
});

test('confronti, medie, prezzi, classifiche, consumi, ultima volta', () => {
  for (const [domanda, atteso] of [
    ['ho speso più del mese scorso?', /^Questo mese hai speso 734,39 euro.*negli stessi giorni, 93,49 euro: 640,90 euro in più.*per intero: 94,58 euro/],
    ['confronta novembre e ottobre', /^A novembre hai speso 94,58 euro\. A ottobre 70 euro: 24,58 euro in più/],
    ['quanto spendo in media al mese di luce', /^In media 20 euro al mese in bollette della luce, su 6 mesi interi/],
    ['quanto costa il latte', /ultimo prezzo 1,59 euro da Conad.*più basso: Latte, 1,09 euro da Lidl/],
    ['in cosa spendo di più', /Affitto e mutuo, 650 euro; Bollette, 290,50 euro/],
    ['dove ho speso di più a novembre', /^A novembre hai speso di più da: Sorgenia, 90 euro/],
    ['qual è la spesa più alta di novembre', /7 novembre, Sorgenia, 90 euro/],
    ["quanti kilowattora ho consumato quest'anno", /1\.400,5 kWh, letti da 2 bollette/],
    ["quante volte sono andato al conad quest'anno", /2 spese da Conad/],
    ["cosa ho comprato l'ultima volta al conad", /20 dicembre, Conad, 3,89 euro.*Dentro: Latte intero, Pane/],
  ]) assert.match(chiedi(domanda), atteso, domanda);
});

test('senza dati risponde comunque, e capisce tutti gli esempi', () => {
  const vuoti = { spese: [], fisse: [], contratti: [] };
  for (const e of [...ESEMPI, 'quanto spendo al mese', 'dove spendo di più', 'quanto costa il pane', 'confronta novembre e ottobre', 'quali contratti ho', 'quali bollette ho pagato']) {
    for (const d of [dati, vuoti]) assert.equal(rispondi(e, d, OGGI).capita, true, e);
  }
  // A cavallo dell'anno, a fine mese e nell'anno bisestile le date non devono rompersi.
  for (const giorno of ['2026-01-01', '2026-03-31', '2028-02-29', '2026-12-31']) {
    for (const e of ['quanto ho speso il mese scorso', 'quanto ho speso negli ultimi 6 mesi', 'ho speso più dell’anno scorso?', 'quanto ho speso da novembre a febbraio', 'cosa scade il prossimo mese']) {
      const { capita, risposta } = rispondi(e, dati, giorno);
      assert.ok(capita && !/undefined|NaN|Invalid/.test(risposta), `${giorno} ${e}: ${risposta}`);
    }
  }
});
