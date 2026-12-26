// Avvia il server su dati temporanei: i dati veri non vengono toccati.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { avanza } from '../fisse.js';
import { PDF_DISPONIBILE } from '../pdf.js';

const PORTA = 3917;
const BASE = `http://127.0.0.1:${PORTA}`;
const dati = fs.mkdtempSync(path.join(os.tmpdir(), 'scontrini-'));
const radice = path.join(import.meta.dirname, '..');
let server;
let cookieLocale; // su Linux il codice serve anche in locale

before(async () => {
  server = spawn(process.execPath, [path.join(radice, 'server.js')], {
    env: { ...process.env, DATI: dati, PORTA: String(PORTA), INDIRIZZO: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await once(server.stdout, 'data');
  if (process.platform !== 'win32') {
    const codice = fs.readFileSync(path.join(dati, 'codice.txt'), 'utf8');
    cookieLocale = (await chiama('POST', '/api/accedi', { codice })).cookie.split(';')[0];
  }
});

after(async () => {
  server.kill();
  await once(server, 'exit');
  fs.rmSync(dati, { recursive: true, force: true });
});

// daAltroDispositivo: parte da 127.0.0.2, che il server non considera "questo PC".
function chiama(metodo, percorso, corpo, { daAltroDispositivo = false, ...intestazioni } = {}) {
  return new Promise((ok, no) => {
    const req = http.request(BASE + percorso, {
      method: metodo,
      localAddress: daAltroDispositivo ? '127.0.0.2' : '127.0.0.1',
      headers: { origin: BASE, ...(cookieLocale && !daAltroDispositivo && { cookie: cookieLocale }), ...intestazioni },
    }, async (res) => {
      const pezzi = [];
      for await (const p of res) pezzi.push(p);
      const testo = Buffer.concat(pezzi).toString('utf8');
      let json;
      try { json = JSON.parse(testo); } catch { /* non è JSON */ }
      ok({ stato: res.statusCode, testo, json, cookie: res.headers['set-cookie']?.[0] });
    });
    req.on('error', no);
    req.end(corpo === undefined || Buffer.isBuffer(corpo) ? corpo : JSON.stringify(corpo));
  });
}

const spesa = (extra = {}) => ({
  negozio: 'Coop', data: '2026-11-10', totale: 1000,
  articoli: [{ descrizione: '=PROVA', prezzo: 700, categoria: 'Bevande' }], ...extra,
});

test('foto: lettura, salvataggio, categoria ricordata, eliminazione', async () => {
  const jpeg = fs.readFileSync(path.join(import.meta.dirname, 'scontrino-finto.jpg'));

  const carica = async () => (await chiama('POST', '/api/foto', jpeg)).json.foto;
  const letto = (await chiama('POST', '/api/leggi', { foto: [await carica()] })).json;
  assert.equal(letto.negozio, 'Conad', JSON.stringify(letto.righe));
  assert.equal(letto.data, '2026-12-22');
  assert.equal(letto.totale, 1532);
  // La precisione cambia con la versione dell'OCR: bastano cinque prezzi giusti su sette.
  const letti = letto.articoli.map((a) => a.prezzo);
  const giusti = [159, 230, 315, 249, 199, 480, -100].filter((p) => letti.includes(p));
  assert.ok(giusti.length >= 5, JSON.stringify(letto.righe));

  letto.articoli[0].categoria = 'Dispensa';
  const { id } = (await chiama('POST', '/api/scontrini', letto)).json;
  assert.equal((await chiama('GET', `/foto/${letto.foto}`)).stato, 200);
  assert.equal((await chiama('POST', '/api/leggi', { foto: [await carica()] })).json.articoli[0].categoria, 'Dispensa');

  assert.equal((await chiama('DELETE', `/api/scontrini/${id}`)).stato, 200);
  assert.equal((await chiama('GET', `/foto/${letto.foto}`)).stato, 404);
});

test('scontrino lungo in tre foto, caricate in disordine', async () => {
  const foto = [];
  for (const n of [3, 1, 2]) {
    const jpeg = fs.readFileSync(path.join(import.meta.dirname, `scontrino-lungo-${n}.jpg`));
    foto.push((await chiama('POST', '/api/foto', jpeg)).json.foto);
  }
  const letto = (await chiama('POST', '/api/leggi', { foto })).json;
  const righe = JSON.stringify(letto.righe);
  assert.equal(letto.staccate, false, righe);
  assert.deepEqual(letto.foto, [foto[1], foto[2], foto[0]]);
  assert.equal(letto.totale, 5795, righe);
  assert.ok(Math.abs(letto.articoli.length - 24) <= 2, righe);

  const { id } = (await chiama('POST', '/api/scontrini', letto)).json;
  assert.deepEqual((await chiama('GET', `/api/scontrini/${id}`)).json.foto, letto.foto);
  await chiama('DELETE', `/api/scontrini/${id}`);
  assert.equal((await chiama('GET', `/foto/${foto[0]}`)).stato, 404);
});

test('spesa: crea, doppione, modifica, riepilogo, ricerca, CSV', async () => {
  const { id } = (await chiama('POST', '/api/scontrini', spesa())).json;
  assert.equal((await chiama('POST', '/api/scontrini', spesa())).stato, 409);
  assert.equal((await chiama('PUT', `/api/scontrini/${id}`, spesa({ totale: 1200 }))).stato, 200);

  const r = (await chiama('GET', '/api/riepilogo?mese=2026-11')).json;
  assert.equal(r.totale, 1200);
  assert.deepEqual(r.categorie, [{ categoria: 'Bevande', totale: 700 }, { categoria: 'Non assegnato', totale: 500 }]);
  assert.deepEqual(r.mesi.at(-1), { mese: '2026-11', totale: 1200 });

  assert.equal((await chiama('GET', '/api/cerca?q=prova')).json.length, 1);
  assert.equal((await chiama('GET', '/api/cerca?q=%25')).json.length, 0);
  assert.match((await chiama('GET', '/api/spese.csv')).testo, /"Coop";12,00;"'=PROVA";"Bevande";7,00/);
});

// PDF minimo con una riga di testo per elemento.
function pdfDi(righe) {
  const testo = `BT /F1 10 Tf 40 780 Td 16 TL ${righe.map((r) => `(${r}) Tj T*`).join(' ')} ET`;
  const oggetti = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${testo.length}>>stream\n${testo}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Courier>>',
  ];
  let pdf = '%PDF-1.4\n';
  const posizioni = oggetti.map((o, i) => {
    const qui = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return `${String(qui).padStart(10, '0')} 00000 n \n`;
  });
  const xref = pdf.length;
  return Buffer.from(`${pdf}xref\n0 6\n0000000000 65535 f \n${posizioni.join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
}

// Su Linux l'installatore mette sempre pdftotext: lì il test non si salta.
test('bolletta PDF: lettura, da pagare, pagata, eliminazione', { skip: process.platform === 'win32' && !PDF_DISPONIBILE }, async () => {
  const pdf = pdfDi([
    'Sorgenia S.p.A.', 'Bolletta n. 77 del 02/12/2026', 'Periodo dal 01/10/2026 al 30/11/2026',
    'Consumo fatturato: 210 kWh', 'Totale da pagare: 64,30 EUR    entro il 28/12/2026',
  ]);
  const { righe, ...letta } = (await chiama('POST', '/api/bolletta', pdf)).json;
  assert.deepEqual(letta, {
    negozio: 'Sorgenia', data: '2026-12-02', totale: 6430, scadenza: '2026-12-28',
    periodo: '01/10/2026 - 30/11/2026', consumo: '210 kWh', pagata: false, pdf: letta.pdf,
    articoli: [{ descrizione: 'Bolletta luce', prezzo: 6430, categoria: 'Bollette' }],
  }, JSON.stringify(righe));

  const { id } = (await chiama('POST', '/api/scontrini', letta)).json;
  assert.equal((await chiama('GET', `/pdf/${letta.pdf}`)).stato, 200);
  assert.equal((await chiama('GET', `/pdf/${letta.pdf}`, undefined, { daAltroDispositivo: true })).stato, 401);
  const daPagare = async () => (await chiama('GET', '/api/riepilogo?mese=2026-12')).json.daPagare.map((s) => s.id);
  assert.deepEqual(await daPagare(), [id]);
  await chiama('POST', `/api/scontrini/${id}/pagata`);
  assert.deepEqual(await daPagare(), []);

  await chiama('DELETE', `/api/scontrini/${id}`);
  assert.equal((await chiama('GET', `/pdf/${letta.pdf}`)).stato, 404);
  assert.equal((await chiama('POST', '/api/bolletta', Buffer.from('ciao'))).stato, 400);
  assert.equal((await chiama('POST', '/api/bolletta', Buffer.from('%PDF-rotto'))).stato, 400);
});

test('spese fisse: registrate una volta, quella eliminata non torna', async () => {
  const oggi = new Date().toLocaleDateString('sv-SE');
  const inizio = avanza(oggi, 1, -2);
  const fissa = { nome: 'Affitto', importo: 65000, categoria: 'Affitto e mutuo', ogniMesi: 1, prossima: inizio, fine: null };
  const { id } = (await chiama('POST', '/api/fisse', fissa)).json;
  const riepilogo = async () => (await chiama('GET', `/api/riepilogo?mese=${inizio.slice(0, 7)}`)).json;
  const affitti = (r) => r.scontrini.filter((s) => s.negozio === 'Affitto');

  let r = await riepilogo();
  assert.equal(affitti(r).length, 1);
  assert.equal(affitti(r)[0].fissa, 1);
  assert.equal(r.fisse[0].prossima, avanza(oggi, 1, 1));
  assert.equal(affitti(await riepilogo()).length, 1);

  await chiama('DELETE', `/api/scontrini/${affitti(r)[0].id}`);
  r = await riepilogo();
  assert.equal(affitti(r).length, 0);

  assert.equal((await chiama('PUT', `/api/fisse/${id}`, { ...fissa, prossima: r.fisse[0].prossima, fine: oggi })).stato, 200);
  assert.equal((await riepilogo()).fisse[0].finita, 1);
  assert.equal((await chiama('DELETE', `/api/fisse/${id}`)).stato, 200);
  const trovati = (await chiama('GET', '/api/cerca?q=affitto')).json;
  assert.equal(trovati.length, 2); // le altre due rate restano
  for (const t of trovati) await chiama('DELETE', `/api/scontrini/${t.id}`);

  for (const errata of [{ importo: 0 }, { ogniMesi: 5 }, { prossima: '2001-01-01' }, { categoria: 'Boh' }]) {
    assert.equal((await chiama('POST', '/api/fisse', { ...fissa, ...errata })).stato, 400, JSON.stringify(errata));
  }
});

test('pagamento: salvato, cercato, esportato', async () => {
  const { id } = (await chiama('POST', '/api/scontrini', spesa({ data: '2026-09-10', pagamento: 'Carta' }))).json;
  const altra = (await chiama('POST', '/api/scontrini', spesa({ data: '2026-09-11' }))).json.id;
  const { scontrini } = (await chiama('GET', '/api/riepilogo?mese=2026-09')).json;
  assert.deepEqual(scontrini.map((s) => s.pagamento), ['', 'Carta']);
  const trovati = async (q) => (await chiama('GET', `/api/cerca?q=prova${q}`)).json.map((t) => t.id);
  assert.deepEqual(await trovati('&pagamento=Carta'), [id]);
  assert.ok(!(await trovati('&pagamento=')).includes(id));
  assert.ok((await trovati('')).includes(id));
  assert.match((await chiama('GET', '/api/spese.csv')).testo, /;sì;"Carta"/);
  await chiama('PUT', `/api/scontrini/${id}`, spesa({ data: '2026-09-10', pagamento: 'Contanti' }));
  assert.equal((await chiama('GET', `/api/scontrini/${id}`)).json.pagamento, 'Contanti');
  assert.equal((await chiama('POST', '/api/scontrini', spesa({ pagamento: 'Conchiglie' }))).stato, 400);
  for (const i of [id, altra]) await chiama('DELETE', `/api/scontrini/${i}`);
});

test('dati non validi rifiutati', async () => {
  for (const errata of [{ negozio: '' }, { data: '2026-02-31' }, { totale: 1.5 }, { articoli: null }, { foto: ['../spese.db'] }]) {
    assert.equal((await chiama('POST', '/api/scontrini', spesa(errata))).stato, 400, JSON.stringify(errata));
  }
  assert.equal((await chiama('POST', '/api/foto', Buffer.alloc(0))).stato, 400);
  assert.equal((await chiama('GET', '/api/scontrini/9999')).stato, 404);
});

test('voce: frase letta da una voce sintetica', { skip: !fs.existsSync(path.join(process.env.WHISPER ?? '/opt/scontrini-voce', 'pronto')) }, async () => {
  const audio = fs.readFileSync(path.join(import.meta.dirname, 'dettato.wav'));
  const { testo, articoli } = (await chiama('POST', '/api/detta', audio)).json;
  // Frase: "latte un euro e cinquanta, pane due euro, mele tre euro e quindici".
  // Basta che la trascrizione funzioni: una parola capita male non deve bloccare l'installazione.
  assert.match(testo, /latte|pane|mele/i);
  assert.ok(articoli.length > 0, testo);
  const rapida = await chiama('POST', '/api/detta-spesa', audio);
  assert.equal(rapida.stato, 200);
  assert.ok(rapida.json.articoli.length > 0, rapida.testo);
});

test('altri siti non possono usare l’app', async () => {
  assert.equal((await chiama('POST', '/api/scontrini', spesa(), { origin: 'http://sito.example' })).stato, 403);
  assert.equal((await chiama('GET', '/api/info', undefined, { host: 'sito.example' })).stato, 403);
});

test('contratti e domande', async () => {
  assert.equal((await chiama('POST', '/api/contratti', { nome: 'Sorgenia luce', scadenza: '2027-02-31' })).stato, 400);
  const { id } = (await chiama('POST', '/api/contratti', { nome: 'Sorgenia', scadenza: '2099-03-15' })).json;
  await chiama('PUT', `/api/contratti/${id}`, { nome: 'Sorgenia luce', scadenza: '2099-04-15', note: 'disdetta prima' });
  assert.deepEqual((await chiama('GET', '/api/riepilogo?mese=2026-11')).json.contratti,
    [{ id, nome: 'Sorgenia luce', scadenza: '2099-04-15', note: 'disdetta prima' }]);
  const r = (await chiama('POST', '/api/domanda', { domanda: 'quando scade il contratto di Sorgenia?' })).json;
  assert.ok(r.capita);
  assert.match(r.risposta, /15 aprile 2099/);
  assert.equal((await chiama('POST', '/api/domanda', { domanda: ' ' })).stato, 400);

  const { id: spesaId } = (await chiama('POST', '/api/scontrini', spesa({ data: '2020-02-10' }))).json;
  assert.match((await chiama('POST', '/api/domanda', { domanda: 'quanto ho speso di prova alla coop a febbraio 2020' })).json.risposta, / 7 euro per prova da Coop/);
  await chiama('DELETE', `/api/scontrini/${spesaId}`);
  assert.equal((await chiama('DELETE', `/api/contratti/${id}`)).stato, 200);
  assert.equal((await chiama('DELETE', `/api/contratti/${id}`)).stato, 404);
});

test('la chiave di Home Assistant permette solo le domande', async () => {
  const chiave = fs.readFileSync(path.join(dati, 'chiave-assistente.txt'), 'utf8');
  const ha = { daAltroDispositivo: true, origin: '', authorization: `Bearer ${chiave}` };
  assert.equal((await chiama('POST', '/api/domanda', { domanda: 'quanto ho speso?' }, ha)).stato, 200);
  assert.equal((await chiama('POST', '/api/domanda', { domanda: 'quanto ho speso?' }, { ...ha, authorization: 'Bearer sbagliata' })).stato, 403);
  assert.equal((await chiama('POST', '/api/domanda', { domanda: 'x' }, { daAltroDispositivo: true })).stato, 401);
  assert.equal((await chiama('POST', '/api/domanda', { domanda: 'x' }, { ...ha, host: 'sito.example' })).stato, 403);
  assert.equal((await chiama('GET', '/api/riepilogo?mese=2026-11', undefined, ha)).stato, 401);
  assert.equal((await chiama('POST', '/api/scontrini', spesa(), ha)).stato, 403);
});

test('da altri dispositivi serve il codice', async () => {
  const fuori = { daAltroDispositivo: true };
  const codice = fs.readFileSync(path.join(dati, 'codice.txt'), 'utf8');
  for (const p of ['/api/info', '/api/riepilogo?mese=2026-11', '/api/spese.csv']) {
    assert.equal((await chiama('GET', p, undefined, fuori)).stato, 401, p);
  }
  const { cookie } = await chiama('POST', '/api/accedi', { codice }, fuori);
  const dentro = await chiama('GET', '/api/info', undefined, { ...fuori, cookie: cookie.split(';')[0] });
  assert.equal(dentro.stato, 200);
  assert.equal(dentro.json.telefono, null);

  for (let i = 0; i < 10; i++) assert.equal((await chiama('POST', '/api/accedi', { codice: 'no' }, fuori)).stato, 401);
  assert.equal((await chiama('POST', '/api/accedi', { codice }, fuori)).stato, 429);
});
