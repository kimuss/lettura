import test from 'node:test';
import assert from 'node:assert/strict';
import { bollettaDaTesto } from '../bolletta.js';

const OGGI = '2026-12-25';
const leggi = (testo) => {
  const { righe, articoli, ...b } = bollettaDaTesto(testo, OGGI);
  return { ...b, descrizione: articoli[0].descrizione };
};

test('luce: valori accanto alle etichette', () => {
  assert.deepEqual(leggi(`
    Enel Energia S.p.A.                         Bolletta n. 004512 del 05/12/2026
    Mercato libero. Scadenza condizioni economiche: 30/06/2027
    Periodo di fatturazione: dal 01/10/2026 al 30/11/2026
    Consumo annuo: 2.150 kWh
    Consumo fatturato: 312 kWh          Prezzo medio 0,28 €/kWh
    Totale da pagare   € 1.087,42       entro il 28/12/2026
    IVA 10%  8,10
  `), {
    negozio: 'Enel Energia', data: '2026-12-05', totale: 108742, scadenza: '2026-12-28',
    periodo: '01/10/2026 - 30/11/2026', consumo: '312 kWh', descrizione: 'Bolletta luce',
  });
});

test('gas: valori sotto le etichette, in colonna', () => {
  assert.deepEqual(leggi([
    'HERA COMM                                        ',
    'Data emissione        Scadenza               Totale bolletta',
    '3 dicembre 2026       7 gennaio 2027         € 85,40',
    'Consumo totale        Periodo ottobre 2026 - novembre 2026',
    '64 Smc',
  ].join('\n')), {
    negozio: 'Hera', data: '2026-12-03', totale: 8540, scadenza: '2027-01-07',
    periodo: 'ottobre 2026 - novembre 2026', consumo: '64 Smc', descrizione: 'Bolletta gas',
  });
});

test('fornitore sconosciuto e credito', () => {
  const b = leggi('Acque del Borgo S.r.l.\nServizio idrico integrato\nFattura 12 del 01.12.2026\nImporto da pagare: -12,30 €');
  assert.equal(b.negozio, 'Acque del Borgo');
  assert.equal(b.totale, -1230);
  assert.equal(b.descrizione, 'Bolletta acqua');
});

test('PDF senza testo o con date impossibili: campi vuoti, nessun errore', () => {
  assert.deepEqual(leggi(''), {
    negozio: '', data: null, totale: null, scadenza: null, periodo: '', consumo: '', descrizione: 'Bolletta',
  });
  assert.equal(leggi('Scadenza 31/02/2027').scadenza, null);
});
