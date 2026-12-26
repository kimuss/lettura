import test from 'node:test';
import assert from 'node:assert/strict';
import { analizzaRighe, indovinaCategoria, prezzoFinale, unisciRighe } from '../parser.js';
import { quadra, scegliLettura } from '../unisci.js';

const OGGI = '2026-12-25';

test('scontrino completo', () => {
  const s = analizzaRighe([
    'ESSELUNGA S.P.A.', 'VIA GIAMBOLOGNA 1 20096', 'P.IVA 04916380159', 'DOCUMENTO COMMERCIALE',
    'di vendita o prestazione', 'DESCRIZIONE IVA Prezzo(€)', 'LATTE INTERO 1L 4% 1,59', 'PANE CASERECCIO 4% 2,30',
    '2 x 1,20', 'ACQUA NATURALE 22% 2,40', 'SCONTO FIDATY -0,50', 'SUBTOTALE 5,79', 'TOTALE COMPLESSIVO 5,79',
    'di cui IVA 0,60', 'Pagamento contante 10,00', 'Resto 4,21', '23-12-2026 18:32',
  ], OGGI);
  assert.equal(s.negozio, 'Esselunga');
  assert.equal(s.data, '2026-12-23');
  assert.equal(s.totale, 579);
  assert.deepEqual(s.articoli, [
    { descrizione: 'LATTE INTERO 1L', prezzo: 159, categoria: 'Latticini e uova' },
    { descrizione: 'PANE CASERECCIO', prezzo: 230, categoria: 'Pane, pasta e cereali' },
    { descrizione: 'ACQUA NATURALE', prezzo: 240, categoria: 'Bevande' },
    { descrizione: 'SCONTO FIDATY', prezzo: -50, categoria: 'Altro' },
  ]);
});

test('quantità sotto la descrizione, con e senza importo', () => {
  const s = analizzaRighe(['BANANE', '1,250 kg x 1,60 2,00', 'YOGURT 1,80', '3 x 0,60', 'TOTALE 3,80'], OGGI);
  assert.deepEqual(s.articoli.map((a) => [a.descrizione, a.prezzo]), [['BANANE', 200], ['YOGURT', 180]]);
});

test('prezzi: forme diverse ed errori tipici dell’OCR', () => {
  const casi = { 'A 1,59': 159, 'A 1 ,59': 159, 'A l,59': 159, 'A O,99': 99, 'A -1, ee': -100, 'A 1.234,56': 123456, 'A 0,50-': -50, 'A -0,50': -50, 'A 3.20 B': 320, 'A € 7,00': 700 };
  for (const [riga, cent] of Object.entries(casi)) assert.equal(prezzoFinale(riga)?.cent, cent, riga);
  for (const riga of ['LATTE 1L', 'TEL 02 123456', 'OLIO', '25.12.2026']) assert.equal(prezzoFinale(riga), null, riga);
});

test('data futura o impossibile scartata', () => {
  assert.equal(analizzaRighe(['31/02/2026', '26/12/2026', '01/12/26'], OGGI).data, '2026-12-01');
});

test('scontrino illeggibile: nessun dato inventato', () => {
  assert.deepEqual(analizzaRighe(['##', '...'], OGGI), { negozio: '', data: null, totale: null, articoli: [] });
});

test('descrizione e prezzo separati vengono riuniti anche se la foto pende', () => {
  const righe = unisciRighe([
    { t: '1,59', x: 400, r: 450, y: 112, h: 20 }, { t: 'LATTE', x: 10, r: 90, y: 102, h: 20 },
    { t: 'PANE', x: 10, r: 80, y: 132, h: 20 }, { t: '2,30', x: 400, r: 450, y: 141, h: 20 },
  ]);
  assert.deepEqual(righe, ['LATTE 1,59', 'PANE 2,30']);
});

test('categorie', () => {
  assert.equal(indovinaCategoria('MELE GOLDEN'), 'Frutta e verdura');
  assert.equal(indovinaCategoria('XYZ'), 'Altro');
});

test('tra più letture vince quella che quadra; la data mancante arriva dalle altre', () => {
  const lettura = (...righe) => [righe.map((t, i) => ({ t, x: 0, r: 100, y: i * 30, h: 20 }))];
  const s = scegliLettura([
    lettura('COOP', 'LATTE 1,59', 'TOTALE 3,89', '01/12/2026'),
    lettura('COOP', 'LATTE 1,59', 'PANE 2,30', 'TOTALE 3,89'),
    [[]],
  ], OGGI);
  assert.equal(s.articoli.length, 2);
  assert.equal(s.data, '2026-12-01');
});

test('parole attaccate, come a volte le legge PaddleOCR', () => {
  const s = analizzaRighe([
    'COOP', 'DOCUMENTOCOMMERCIALE', 'LATTEINTERO 4%1,59', 'PANECASERECCIO 2,30',
    'TOTALECOMPLESSIVO 3,89', 'DICUIIVA 0,20', '20-12-202618:32',
  ], OGGI);
  assert.deepEqual(s.articoli.map((a) => [a.descrizione, a.prezzo, a.categoria]), [
    ['LATTEINTERO', 159, 'Latticini e uova'], ['PANECASERECCIO', 230, 'Altro'], // parola chiave corta e attaccata: meglio non indovinare
  ]);
  assert.equal(s.data, '2026-12-20');
  assert.ok(quadra(s));
  assert.ok(!quadra({ ...s, totale: 400 }));
  assert.equal(analizzaRighe(['20/12/2618:32'], OGGI).data, '2026-12-20');
});

test('foto molto inclinata: conta il bordo destro della descrizione', () => {
  const righe = unisciRighe([
    { t: 'LATTE INTERO', x: 10, r: 300, y: 100, fineY: 130, h: 20 }, { t: '1,59', x: 400, r: 450, y: 140, fineY: 145, h: 20 },
    { t: 'PANE FRESCO', x: 10, r: 300, y: 135, fineY: 165, h: 20 }, { t: '2,30', x: 400, r: 450, y: 175, fineY: 180, h: 20 },
  ]);
  assert.deepEqual(righe, ['LATTE INTERO 1,59', 'PANE FRESCO 2,30']);
});

test('l’IVA non viene scambiata per il prezzo, ovunque sia stampata', () => {
  const casi = [
    ['LATTE 4,00% 1,59', 'PANE 10,00% 2,30'],
    ['LATTE 4,00 1,59', 'PANE 10,00 2,30'],
    ['LATTE 1,59 4,00', 'PANE 2,30 10,00'],
    ['LATTE 1,59 4,00 A', 'PANE 2,30 10,00 B'],
    ['LATTE 1,59 4,00%', 'PANE 2,30 10%'],
    ['LATTE 1,59 4', 'PANE 2,30 10'],
    ['LATTE 4,00%', '1,59', 'PANE 10%', '2,30'],
    ['LATTE 4,00', '1,59', 'PANE 10,00', '2,30'],
    ['LATTE', '4,00% 1,59', 'PANE', '10% 2,30'],
  ];
  for (const righe of casi) {
    const s = analizzaRighe(['COOP', ...righe, 'TOTALE 3,89'], OGGI);
    assert.deepEqual(s.articoli.map((a) => [a.descrizione, a.prezzo]), [['LATTE', 159], ['PANE', 230]], righe.join(' | '));
  }
});

test('un prezzo uguale a un’aliquota resta un prezzo', () => {
  const prezzi = (...righe) => analizzaRighe([...righe, 'TOTALE 99,00'], OGGI).articoli.map((a) => [a.descrizione, a.prezzo]);
  assert.deepEqual(prezzi('LATTE 4,00% 1,59', 'OLIO 4,00% 10,00', 'VINO 22,00% 4,00'), [['LATTE', 159], ['OLIO', 1000], ['VINO', 400]]);
  assert.deepEqual(prezzi('LATTE 4,00 1,59', 'OLIO 4,00 10,00'), [['LATTE', 159], ['OLIO', 1000]]);
  assert.deepEqual(prezzi('LATTE 1,59 4,00', 'OLIO 10,00 4,00'), [['LATTE', 159], ['OLIO', 1000]]);
  assert.deepEqual(prezzi('OLIO 4,00', 'PANE 2,30'), [['OLIO', 400], ['PANE', 230]]);
  assert.deepEqual(prezzi('VINO', '2 x 2,00 4,00'), [['VINO', 400]]);
});

test('scontrino Carrefour: asterisco accanto al prezzo, quantità sopra l’articolo, IVA in fondo', () => {
  const s = analizzaRighe([
    'CARREFOUR', 'DOCUMENTO COMMERCIALE', 'di vendita o prestazione', 'DESCRIZIONE PREZZO %Iva',
    'FRISK CLEAN BREATH P 1,99 10,00', '4 X 0,12 22,00', 'SHOPPER BIO CARREFOU 0,48', 'DURACELL POWERB STIL 6,99 22,00',
    'CONFETTURA LAMPONI R 4,29* 10,00', 'NPG CRF PRT 29 PUNT 20', '2 X 2,15 22,00', 'VELINE 3 VELI BOX CR 4,30',
    'EXTRA MAND. ANACAR.S 3,56 10,00', 'Sconto SPESAMICA -1,07', 'BIGNE\' TARTARUGHE 0,85 04,00', '6 UOVA ABF TERRA NAT 2,79 10,00',
    'LIMONI 2,23', 'CON FOGLIA SF 04,00', 'SAC COMPOSTABILE 0,02 22,00', 'DRINK RISO NOCCIOLA 2,10*',
  ], OGGI);
  assert.deepEqual(s.articoli.map((a) => [a.descrizione, a.prezzo]), [
    ['FRISK CLEAN BREATH P', 199], ['SHOPPER BIO CARREFOU', 48], ['DURACELL POWERB STIL', 699], ['CONFETTURA LAMPONI R', 429],
    ['VELINE 3 VELI BOX CR', 430], ['EXTRA MAND. ANACAR.S', 356], ['Sconto SPESAMICA', -107], ['BIGNE\' TARTARUGHE', 85],
    ['6 UOVA ABF TERRA NAT', 279], ['LIMONI CON FOGLIA SF', 223], ['SAC COMPOSTABILE', 2], ['DRINK RISO NOCCIOLA', 210],
  ]);
});

test('asterisco letto in modi diversi', () => {
  for (const prezzo of ['4,29*', '4,29 *', '4,29°', '4,29x', '4,29*10,00', '4,29* 10,00%']) {
    const riga = /10,00/.test(prezzo) ? prezzo : `${prezzo} 10,00`;
    const s = analizzaRighe(['LATTE 1,59 04,00', `CONFETTURA ${riga}`, 'PANE 2,30 04,00'], OGGI);
    assert.deepEqual(s.articoli.map((a) => a.prezzo), [159, 429, 230], prezzo);
  }
});

test('parole della stessa riga con riquadri un po’ sovrapposti', () => {
  const righe = unisciRighe([
    { t: 'OLIVE DOLCI', x: 172, r: 330, y: 560, h: 18 }, { t: '3,95', x: 422, r: 460, y: 558, h: 18 },
    { t: 'LIMONI', x: 172, r: 232, y: 580, h: 18 }, { t: 'CON FOGLIA SF', x: 216, r: 340, y: 577, h: 18 },
    { t: '2,23', x: 422, r: 460, y: 575, h: 18 }, { t: '04,00', x: 472, r: 520, y: 578, h: 18 },
  ]);
  assert.deepEqual(righe, ['OLIVE DOLCI 3,95', 'LIMONI CON FOGLIA SF 2,23 04,00']);
});
