import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { bollettaDaTesto } from './bolletta.js';
import { articoliDaTesto, spesaDaTesto, PAGAMENTI } from './dettatura.js';
import { ESEMPI, rispondi as rispondiDomanda } from './domande.js';
import { avanza } from './fisse.js';
import { leggiTesto } from './ocr.js';
import { CATEGORIE } from './parser.js';
import { PDF_DISPONIBILE, testoPdf } from './pdf.js';
import { quadra, scegliLettura } from './unisci.js';
import { VOCE_DISPONIBILE, trascrivi } from './voce.js';

const RADICE = import.meta.dirname;
const DATI = path.resolve(process.env.DATI ?? path.join(RADICE, 'data'));
const FOTO = path.join(DATI, 'foto');
const PDF = path.join(DATI, 'pdf');
const ATTESA = path.join(DATI, 'in_attesa'); // foto e PDF letti ma non ancora salvate
const PORTA = Number(process.env.PORTA ?? 3000);
const INDIRIZZO = process.env.INDIRIZZO ?? '0.0.0.0';
// I browser danno il microfono solo alle pagine HTTPS: con un certificato si apre anche la porta sicura.
const CERTIFICATO = process.env.CERTIFICATO; // cartella con cert.pem e chiave.pem
const PORTA_SICURA = Number(process.env.PORTA_SICURA ?? 3443);

fs.mkdirSync(FOTO, { recursive: true });
fs.mkdirSync(PDF, { recursive: true });
fs.rmSync(ATTESA, { recursive: true, force: true });
fs.mkdirSync(ATTESA);

// ---------- Database (importi sempre in centesimi) ----------

const db = new DatabaseSync(path.join(DATI, 'spese.db'));
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS scontrini (
    id INTEGER PRIMARY KEY,
    negozio TEXT NOT NULL,
    data TEXT NOT NULL,
    totale INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    foto TEXT -- nomi separati da virgola, dall'alto in basso
  );
  CREATE TABLE IF NOT EXISTS articoli (
    id INTEGER PRIMARY KEY,
    scontrino_id INTEGER NOT NULL REFERENCES scontrini(id) ON DELETE CASCADE,
    descrizione TEXT NOT NULL,
    prezzo INTEGER NOT NULL,
    categoria TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_scontrini_data ON scontrini(data);
  CREATE INDEX IF NOT EXISTS idx_articoli_scontrino ON articoli(scontrino_id);
  CREATE INDEX IF NOT EXISTS idx_articoli_descrizione ON articoli(descrizione COLLATE NOCASE);
  CREATE TABLE IF NOT EXISTS fisse (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL,
    importo INTEGER NOT NULL,
    categoria TEXT NOT NULL,
    ogni_mesi INTEGER NOT NULL,
    giorno INTEGER NOT NULL, -- 31 vale "ultimo del mese" nei mesi più corti
    prossima TEXT NOT NULL, -- prima data non ancora registrata
    fine TEXT
  );
  CREATE TABLE IF NOT EXISTS contratti (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL,
    scadenza TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT ''
  );
`);
// Colonne arrivate dopo la prima versione: si aggiungono ai database già in uso.
const colonne = db.prepare('PRAGMA table_info(scontrini)').all().map((c) => c.name);
for (const [nome, tipo] of [
  ['scadenza', 'TEXT'],
  ['pagata', 'INTEGER NOT NULL DEFAULT 1'],
  ['periodo', "TEXT NOT NULL DEFAULT ''"],
  ['consumo', "TEXT NOT NULL DEFAULT ''"],
  ['pdf', 'TEXT'],
  ['pagamento', "TEXT NOT NULL DEFAULT ''"], // vuoto = non indicato
  ['fissa_id', 'INTEGER REFERENCES fisse(id) ON DELETE SET NULL'],
]) {
  if (!colonne.includes(nome)) db.exec(`ALTER TABLE scontrini ADD COLUMN ${nome} ${tipo}`);
}

function transazione(lavoro) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const esito = lavoro();
    db.exec('COMMIT');
    return esito;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---------- Errori e lettura richieste ----------

class Errore extends Error {
  constructor(stato, messaggio, extra = {}) {
    super(messaggio);
    this.stato = stato;
    this.extra = extra;
  }
}

async function leggiCorpo(req, massimo) {
  const pezzi = [];
  let lunghezza = 0;
  for await (const p of req) {
    lunghezza += p.length;
    if (lunghezza > massimo) throw new Errore(413, 'File troppo grande.');
    pezzi.push(p);
  }
  return Buffer.concat(pezzi);
}

async function leggiJson(req) {
  try {
    return JSON.parse((await leggiCorpo(req, 1_000_000)).toString('utf8'));
  } catch (e) {
    if (e instanceof Errore) throw e;
    throw new Errore(400, 'Richiesta non valida.');
  }
}

// ---------- Accesso: libero dal PC Windows su cui gira, con codice da ogni altro dispositivo ----------

const FILE_CODICE = path.join(DATI, 'codice.txt');
if (!fs.existsSync(FILE_CODICE)) {
  fs.writeFileSync(FILE_CODICE, String(crypto.randomInt(10_000_000, 100_000_000)));
}
const CODICE = fs.readFileSync(FILE_CODICE, 'utf8').trim();
if (CODICE.length < 8) throw new Error(`Il codice in ${FILE_CODICE} deve avere almeno 8 caratteri.`);
const impronta = (s) => crypto.createHmac('sha256', CODICE).update(s).digest('hex');
const SESSIONE = impronta('sessione');
const uguali = (a, b) => crypto.timingSafeEqual(Buffer.from(impronta(a)), Buffer.from(impronta(b)));

// Home Assistant usa una chiave sua: può solo fare domande, non vede né cambia altro.
const FILE_CHIAVE = path.join(DATI, 'chiave-assistente.txt');
if (!fs.existsSync(FILE_CHIAVE)) fs.writeFileSync(FILE_CHIAVE, crypto.randomBytes(24).toString('hex'), { mode: 0o600 });
const CHIAVE = fs.readFileSync(FILE_CHIAVE, 'utf8').trim();
if (CHIAVE.length < 32) throw new Error(`La chiave in ${FILE_CHIAVE} deve avere almeno 32 caratteri.`);

function conChiave(req) {
  const chiave = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
  return Boolean(chiave) && uguali(chiave, CHIAVE);
}

const MAX_TENTATIVI = 10;
const BLOCCO_MS = 15 * 60_000;
const tentativi = new Map(); // ip -> { n, fino }

// Su un server Linux serve sempre il codice: un eventuale proxy farebbe sembrare locale chiunque.
const SU_PC = process.platform === 'win32';
const eLocale = (req) => SU_PC && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

function autenticato(req) {
  if (eLocale(req)) return true;
  const cookie = /(?:^|;\s*)sessione=([0-9a-f]+)/.exec(req.headers.cookie ?? '');
  return Boolean(cookie) && uguali(cookie[1], SESSIONE);
}

// Blocca i siti esterni che provano a usare l'app attraverso il browser (CSRF e DNS rebinding).
function controllaProvenienza(req, assistente) {
  const host = req.headers.host ?? '';
  const nome = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (nome !== 'localhost' && !net.isIP(nome)) throw new Errore(403, 'Indirizzo non ammesso.');
  // Un sito esterno non conosce la chiave: chi la presenta non è un browser ingannato.
  if (!assistente && req.method !== 'GET' && req.headers.origin !== `${req.socket.encrypted ? 'https' : 'http'}://${host}`) {
    throw new Errore(403, 'Provenienza non ammessa.');
  }
}

async function accedi(req, res) {
  const ip = req.socket.remoteAddress;
  const { codice } = await leggiJson(req);
  let t = tentativi.get(ip);
  if (!t || t.fino < Date.now()) t = { n: 0, fino: Date.now() + BLOCCO_MS };
  if (t.n >= MAX_TENTATIVI) throw new Errore(429, 'Troppi tentativi. Riprova tra 15 minuti.');
  if (!uguali(String(codice ?? '').trim(), CODICE)) {
    t.n++;
    tentativi.set(ip, t);
    throw new Errore(401, 'Codice errato.');
  }
  tentativi.delete(ip);
  res.setHeader('Set-Cookie', `sessione=${SESSIONE}; HttpOnly; SameSite=Strict; Path=/; Max-Age=15552000`);
  return { ok: true };
}

function indirizziRete() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => `http://${i.address}:${PORTA}`);
}

// ---------- Lettura foto e PDF ----------

const NOME_FOTO = /^[0-9a-f-]{36}\.jpg$/;
const NOME_PDF = /^[0-9a-f-]{36}\.pdf$/;
const MAX_FOTO = 6;
const oggi = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-GG, ora locale

async function caricaFoto(req) {
  const immagine = await leggiCorpo(req, 20_000_000);
  if (immagine.subarray(0, 3).toString('hex') !== 'ffd8ff') {
    throw new Errore(400, 'La foto deve essere un JPEG.');
  }
  return { foto: mettiInAttesa(immagine, 'jpg') };
}

function mettiInAttesa(contenuto, estensione) {
  // Il programma resta acceso a lungo: via i file caricati da oltre un giorno e mai salvati.
  for (const nome of fs.readdirSync(ATTESA)) {
    const vecchio = path.join(ATTESA, nome);
    if (fs.statSync(vecchio).mtimeMs < Date.now() - 24 * 3_600_000) fs.rmSync(vecchio, { force: true });
  }
  const nome = `${crypto.randomUUID()}.${estensione}`;
  fs.writeFileSync(path.join(ATTESA, nome), contenuto);
  return nome;
}

async function leggiBolletta(req) {
  if (!PDF_DISPONIBILE) throw new Errore(404, 'La lettura dei PDF non è installata su questo computer.');
  const contenuto = await leggiCorpo(req, 20_000_000);
  if (!contenuto.subarray(0, 1024).includes('%PDF-')) throw new Errore(400, 'Il file non è un PDF.');
  const pdf = mettiInAttesa(contenuto, 'pdf');
  let testo;
  try {
    testo = await testoPdf(path.join(ATTESA, pdf));
  } catch (e) {
    console.error('PDF non letto:', e.stderr || e.message);
    fs.rmSync(path.join(ATTESA, pdf), { force: true });
    throw new Errore(400, 'PDF non leggibile: forse è danneggiato o protetto da password.');
  }
  const bolletta = bollettaDaTesto(testo, oggi());
  ricordaCategorie(bolletta.articoli);
  const aCredito = bolletta.totale !== null && bolletta.totale <= 0;
  return { ...bolletta, pagata: aCredito, pdf };
}

function controllaPdf(pdf) {
  if (pdf == null) return null;
  if (!NOME_PDF.test(pdf) || !fs.existsSync(path.join(ATTESA, pdf))) {
    throw new Errore(400, 'PDF non più disponibile: caricalo di nuovo.');
  }
  return pdf;
}

function controllaFoto(foto) {
  if (!Array.isArray(foto) || foto.length > MAX_FOTO || new Set(foto).size !== foto.length) {
    throw new Errore(400, `Foto non valide: massimo ${MAX_FOTO} per scontrino.`);
  }
  if (!foto.every((f) => NOME_FOTO.test(f) && fs.existsSync(path.join(ATTESA, f)))) {
    throw new Errore(400, 'Foto non più disponibile: caricala di nuovo.');
  }
  return foto;
}

// Se l'articolo è già stato salvato in passato, vale la categoria scelta allora.
function ricordaCategorie(articoli) {
  const nota = db.prepare(
    'SELECT categoria FROM articoli WHERE descrizione = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1',
  );
  for (const a of articoli) a.categoria = nota.get(a.descrizione)?.categoria ?? a.categoria;
}

async function ascolta(req) {
  if (!VOCE_DISPONIBILE) throw new Errore(404, 'La dettatura non è installata su questo computer.');
  const audio = await leggiCorpo(req, 10_000_000);
  if (!audio.length) throw new Errore(400, 'Registrazione vuota.');
  try {
    return await trascrivi(audio);
  } catch (e) {
    console.error('Trascrizione fallita:', e);
    throw new Errore(500, 'Trascrizione non riuscita. Riprova.');
  }
}

async function detta(req) {
  const testo = await ascolta(req);
  const articoli = articoliDaTesto(testo);
  ricordaCategorie(articoli);
  return { testo, articoli };
}

// Una frase sola per tutta la spesa: "quaranta euro benzina da Q8 con carta".
async function dettaSpesa(req) {
  const testo = await ascolta(req);
  const negozi = db.prepare('SELECT DISTINCT negozio FROM scontrini').all().map((r) => r.negozio);
  const spesa = spesaDaTesto(testo, { oggi: oggi(), negozi });
  ricordaCategorie(spesa.articoli);
  return { testo, ...spesa };
}

// Legge una o più foto dello stesso scontrino.
async function leggiFoto(req) {
  const foto = controllaFoto((await leggiJson(req))?.foto);
  if (!foto.length) throw new Errore(400, 'Nessuna foto.');

  let scontrino;
  try {
    const file = foto.map((f) => path.join(ATTESA, f));
    const letture = await leggiTesto(file, (fatte) => quadra(scegliLettura(fatte, oggi())));
    scontrino = scegliLettura(letture, oggi());
  } catch (e) {
    console.error('OCR fallito:', e.stderr || e);
    throw new Errore(500, 'Lettura della foto non riuscita.');
  }

  ricordaCategorie(scontrino.articoli);
  const { ordine, ...resto } = scontrino;
  return { ...resto, foto: ordine.map((i) => foto[i]) };
}

// ---------- Scontrini ----------

const importoValido = (n) => Number.isSafeInteger(n) && Math.abs(n) <= 100_000_000;

function dataValida(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

const testo = (v, max) => String(v ?? '').trim().slice(0, max);

function dataFacoltativa(v, nome) {
  if (v == null || v === '') return null;
  if (!dataValida(String(v))) throw new Errore(400, `${nome} non valida.`);
  return v;
}

function valida(c) {
  const negozio = testo(c?.negozio, 100);
  if (!negozio) throw new Errore(400, 'Manca il negozio.');
  if (!dataValida(String(c.data))) throw new Errore(400, 'Data non valida.');
  if (!importoValido(c.totale)) throw new Errore(400, 'Totale non valido.');
  if (!Array.isArray(c.articoli)) throw new Errore(400, 'Articoli non validi.');
  const pagamento = c.pagamento ?? '';
  if (pagamento !== '' && !PAGAMENTI.includes(pagamento)) throw new Errore(400, 'Pagamento non valido.');
  const articoli = c.articoli.map((a) => {
    const descrizione = testo(a?.descrizione, 200);
    if (!descrizione || !importoValido(a.prezzo) || !CATEGORIE.includes(a.categoria)) {
      throw new Errore(400, `Articolo non valido: ${descrizione || 'senza nome'}.`);
    }
    return { descrizione, prezzo: a.prezzo, categoria: a.categoria };
  });
  return {
    negozio,
    data: c.data,
    totale: c.totale,
    note: testo(c.note, 1000),
    articoli,
    scadenza: dataFacoltativa(c.scadenza, 'Scadenza'),
    pagata: c.pagata === false ? 0 : 1,
    periodo: testo(c.periodo, 60),
    consumo: testo(c.consumo, 60),
    pagamento,
  };
}

function inserisciArticoli(id, articoli) {
  const q = db.prepare('INSERT INTO articoli (scontrino_id, descrizione, prezzo, categoria) VALUES (?, ?, ?, ?)');
  for (const a of articoli) q.run(id, a.descrizione, a.prezzo, a.categoria);
}

async function crea(req) {
  const corpo = await leggiJson(req);
  const s = valida(corpo);
  const foto = controllaFoto(corpo.foto ?? []);
  const pdf = controllaPdf(corpo.pdf);
  if (!corpo.confermaDoppione) {
    const doppione = db
      .prepare('SELECT id FROM scontrini WHERE data = ? AND totale = ? AND negozio = ? COLLATE NOCASE')
      .get(s.data, s.totale, s.negozio);
    if (doppione) throw new Errore(409, 'Esiste già una spesa con stesso nome, data e totale.', { doppione: true });
  }
  return transazione(() => {
    const { lastInsertRowid } = db
      .prepare(`INSERT INTO scontrini (negozio, data, totale, note, foto, scadenza, pagata, periodo, consumo, pagamento, pdf)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(s.negozio, s.data, s.totale, s.note, foto.join(',') || null, s.scadenza, s.pagata, s.periodo, s.consumo, s.pagamento, pdf);
    inserisciArticoli(lastInsertRowid, s.articoli);
    for (const f of foto) fs.renameSync(path.join(ATTESA, f), path.join(FOTO, f));
    if (pdf) fs.renameSync(path.join(ATTESA, pdf), path.join(PDF, pdf));
    return { id: Number(lastInsertRowid) };
  });
}

function trova(id) {
  const s = db.prepare('SELECT * FROM scontrini WHERE id = ?').get(id);
  if (!s) throw new Errore(404, 'Scontrino non trovato.');
  return { ...s, pagata: Boolean(s.pagata), foto: s.foto?.split(',') ?? [] };
}

const dettaglio = (id) => ({
  ...trova(id),
  articoli: db.prepare('SELECT descrizione, prezzo, categoria FROM articoli WHERE scontrino_id = ? ORDER BY id').all(id),
});

async function modifica(req, id) {
  const s = valida(await leggiJson(req));
  trova(id);
  transazione(() => {
    db.prepare(`UPDATE scontrini SET negozio = ?, data = ?, totale = ?, note = ?,
                scadenza = ?, pagata = ?, periodo = ?, consumo = ?, pagamento = ? WHERE id = ?`)
      .run(s.negozio, s.data, s.totale, s.note, s.scadenza, s.pagata, s.periodo, s.consumo, s.pagamento, id);
    db.prepare('DELETE FROM articoli WHERE scontrino_id = ?').run(id);
    inserisciArticoli(id, s.articoli);
  });
  return { id };
}

function elimina(id) {
  const { foto, pdf } = trova(id);
  db.prepare('DELETE FROM scontrini WHERE id = ?').run(id);
  for (const f of foto) fs.rmSync(path.join(FOTO, f), { force: true });
  if (pdf) fs.rmSync(path.join(PDF, pdf), { force: true });
  return { ok: true };
}

function segnaPagata(id) {
  trova(id);
  db.prepare('UPDATE scontrini SET pagata = 1 WHERE id = ?').run(id);
  return { ok: true };
}

// ---------- Spese fisse ----------

function validaFissa(c) {
  const nome = testo(c?.nome, 100);
  if (!nome) throw new Errore(400, 'Manca il nome.');
  if (!importoValido(c.importo) || c.importo <= 0) throw new Errore(400, 'Importo non valido.');
  if (!CATEGORIE.includes(c.categoria)) throw new Errore(400, 'Categoria non valida.');
  if (![1, 2, 3, 4, 6, 12].includes(c.ogniMesi)) throw new Errore(400, 'Frequenza non valida.');
  if (!dataValida(String(c.prossima))) throw new Errore(400, 'Prossima data non valida.');
  // Una data vecchia registra anche le rate passate: oltre un anno è quasi sempre un errore di battitura.
  if (c.prossima < avanza(oggi(), Number(oggi().slice(8)), -12)) throw new Errore(400, 'La data può essere al massimo di un anno fa.');
  const fine = dataFacoltativa(c.fine, 'Ultima data');
  return { nome, importo: c.importo, categoria: c.categoria, ogniMesi: c.ogniMesi, prossima: c.prossima, fine };
}

function trovaFissa(id) {
  const f = db.prepare('SELECT * FROM fisse WHERE id = ?').get(id);
  if (!f) throw new Errore(404, 'Spesa fissa non trovata.');
  return f;
}

async function creaFissa(req) {
  const f = validaFissa(await leggiJson(req));
  const { lastInsertRowid } = db
    .prepare('INSERT INTO fisse (nome, importo, categoria, ogni_mesi, giorno, prossima, fine) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(f.nome, f.importo, f.categoria, f.ogniMesi, Number(f.prossima.slice(8)), f.prossima, f.fine);
  return { id: Number(lastInsertRowid) };
}

async function modificaFissa(req, id) {
  const f = validaFissa(await leggiJson(req));
  const prima = trovaFissa(id);
  // A febbraio "il 31" appare come 28: se la data non è stata toccata, il giorno scelto resta 31.
  const giorno = f.prossima === prima.prossima ? prima.giorno : Number(f.prossima.slice(8));
  db.prepare('UPDATE fisse SET nome = ?, importo = ?, categoria = ?, ogni_mesi = ?, giorno = ?, prossima = ?, fine = ? WHERE id = ?')
    .run(f.nome, f.importo, f.categoria, f.ogniMesi, giorno, f.prossima, f.fine, id);
  return { id };
}

function eliminaFissa(id) {
  trovaFissa(id);
  db.prepare('DELETE FROM fisse WHERE id = ?').run(id); // le spese già registrate restano
  return { ok: true };
}

// Registra le spese fisse arrivate a oggi. "prossima" avanza sempre: una spesa eliminata a mano non ritorna.
function registraFisse() {
  const giorno = oggi();
  const arrivate = db.prepare('SELECT * FROM fisse WHERE prossima <= ? AND (fine IS NULL OR prossima <= fine)').all(giorno);
  if (!arrivate.length) return;
  transazione(() => {
    const gia = db.prepare('SELECT 1 FROM scontrini WHERE fissa_id = ? AND data = ?');
    const spesa = db.prepare('INSERT INTO scontrini (negozio, data, totale, fissa_id) VALUES (?, ?, ?, ?)');
    for (const f of arrivate) {
      let data = f.prossima;
      for (; data <= giorno && (!f.fine || data <= f.fine); data = avanza(data, f.giorno, f.ogni_mesi)) {
        if (gia.get(f.id, data)) continue;
        const { lastInsertRowid } = spesa.run(f.nome, data, f.importo, f.id);
        inserisciArticoli(lastInsertRowid, [{ descrizione: f.nome, prezzo: f.importo, categoria: f.categoria }]);
      }
      db.prepare('UPDATE fisse SET prossima = ? WHERE id = ?').run(data, f.id);
    }
  });
}

// ---------- Contratti ----------

function validaContratto(c) {
  const nome = testo(c?.nome, 100);
  if (!nome) throw new Errore(400, 'Manca il nome.');
  if (!dataValida(String(c.scadenza))) throw new Errore(400, 'Scadenza non valida.');
  return { nome, scadenza: c.scadenza, note: testo(c.note, 300) };
}

async function creaContratto(req) {
  const c = validaContratto(await leggiJson(req));
  const { lastInsertRowid } = db.prepare('INSERT INTO contratti (nome, scadenza, note) VALUES (?, ?, ?)').run(c.nome, c.scadenza, c.note);
  return { id: Number(lastInsertRowid) };
}

async function modificaContratto(req, id) {
  const c = validaContratto(await leggiJson(req));
  const { changes } = db.prepare('UPDATE contratti SET nome = ?, scadenza = ?, note = ? WHERE id = ?').run(c.nome, c.scadenza, c.note, id);
  if (!changes) throw new Errore(404, 'Contratto non trovato.');
  return { id };
}

function eliminaContratto(id) {
  if (!db.prepare('DELETE FROM contratti WHERE id = ?').run(id).changes) throw new Errore(404, 'Contratto non trovato.');
  return { ok: true };
}

const contratti = () => db.prepare('SELECT id, nome, scadenza, note FROM contratti ORDER BY scadenza, nome').all();

// ---------- Domande ----------

async function domanda(req) {
  const frase = testo((await leggiJson(req))?.domanda, 300);
  if (!frase) throw new Errore(400, 'Scrivi una domanda.');
  registraFisse();
  const spese = db.prepare('SELECT id, negozio, data, totale, scadenza, pagata, consumo, pagamento FROM scontrini').all();
  const perSpesa = new Map(spese.map((s) => [s.id, (s.articoli = [])]));
  for (const { scontrino_id: id, ...a } of db.prepare('SELECT scontrino_id, descrizione, prezzo, categoria FROM articoli ORDER BY id').all()) {
    perSpesa.get(id).push(a);
  }
  const fisse = db.prepare('SELECT nome, importo, categoria, ogni_mesi, prossima, fine FROM fisse').all();
  return rispondiDomanda(frase, { spese, fisse, contratti: contratti() }, oggi());
}

// ---------- Riepiloghi ----------

function riepilogo(mese) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mese)) throw new Errore(400, 'Mese non valido.');
  registraFisse();
  const scontrini = db
    .prepare(`SELECT s.id, s.negozio, s.data, s.totale, s.pagata, s.pagamento, s.fissa_id IS NOT NULL AS fissa,
                (SELECT COUNT(*) FROM articoli a WHERE a.scontrino_id = s.id) AS articoli
              FROM scontrini s WHERE substr(s.data, 1, 7) = ? ORDER BY s.data DESC, s.id DESC`)
    .all(mese);
  const totale = scontrini.reduce((t, s) => t + s.totale, 0);
  const categorie = db
    .prepare(`SELECT a.categoria, SUM(a.prezzo) AS totale
              FROM articoli a JOIN scontrini s ON s.id = a.scontrino_id
              WHERE substr(s.data, 1, 7) = ? GROUP BY a.categoria ORDER BY totale DESC`)
    .all(mese);
  // Differenza tra totali degli scontrini e somma degli articoli letti.
  const resto = totale - categorie.reduce((t, c) => t + c.totale, 0);
  if (resto) categorie.push({ categoria: 'Non assegnato', totale: resto });

  const [anno, m] = mese.split('-').map(Number);
  const somma = db.prepare('SELECT COALESCE(SUM(totale), 0) AS t FROM scontrini WHERE substr(data, 1, 7) = ?');
  const mesi = Array.from({ length: 6 }, (_, i) => {
    const chiave = new Date(Date.UTC(anno, m - 6 + i, 1)).toISOString().slice(0, 7);
    return { mese: chiave, totale: somma.get(chiave).t };
  });
  const daPagare = db
    .prepare('SELECT id, negozio, data, totale, scadenza FROM scontrini WHERE pagata = 0 ORDER BY scadenza IS NULL, scadenza, id')
    .all();
  const fisse = db
    .prepare(`SELECT id, nome, importo, categoria, ogni_mesi AS ogniMesi, prossima, fine,
                fine IS NOT NULL AND prossima > fine AS finita FROM fisse ORDER BY finita, prossima, nome`)
    .all();
  return { mese, totale, categorie, mesi, scontrini, daPagare, fisse, contratti: contratti() };
}

// pagamento: null = tutti, vuoto = non indicato.
function cerca(testo, pagamento) {
  const modello = `%${testo.replace(/[\\%_]/g, '\\$&')}%`;
  return db
    .prepare(`SELECT s.id, s.negozio, s.data, a.descrizione, a.prezzo
              FROM scontrini s LEFT JOIN articoli a ON a.scontrino_id = s.id
              WHERE (a.descrizione LIKE ?1 ESCAPE '\\' OR s.negozio LIKE ?1 ESCAPE '\\')
                AND (?2 IS NULL OR s.pagamento = ?2)
              ORDER BY s.data DESC, s.id DESC, a.id LIMIT 200`)
    .all(modello, pagamento);
}

function esportaCsv() {
  const righe = db
    .prepare(`SELECT s.id, s.data, s.negozio, s.totale, a.descrizione, a.categoria, a.prezzo, s.note, s.scadenza, s.pagata, s.pagamento
              FROM scontrini s LEFT JOIN articoli a ON a.scontrino_id = s.id ORDER BY s.data, s.id, a.id`)
    .all();
  const euro = (c) => (c === null ? '' : (c / 100).toFixed(2).replace('.', ','));
  // L'apostrofo impedisce a Excel di eseguire come formula un testo letto dalla foto.
  const cella = (v) => `"${String(v ?? '').replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
  const corpo = righe.map((r) =>
    [r.id, r.data, cella(r.negozio), euro(r.totale), cella(r.descrizione), cella(r.categoria), euro(r.prezzo), cella(r.note),
      r.scadenza ?? '', r.pagata ? 'sì' : 'no', cella(r.pagamento)].join(';'),
  );
  return '\ufeff' + ['Scontrino;Data;Negozio;Totale scontrino;Articolo;Categoria;Prezzo;Note;Scadenza;Pagata;Pagamento', ...corpo].join('\r\n');
}

// ---------- Server ----------

const TIPI = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const STATICI = { '/': 'index.html', '/app.js': 'app.js', '/stile.css': 'stile.css' };

function inviaFile(res, file, tipo) {
  if (!fs.existsSync(file)) throw new Errore(404, 'File non trovato.');
  res.writeHead(200, { 'Content-Type': tipo });
  res.end(fs.readFileSync(file));
}

async function gestisci(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const rotta = `${req.method} ${url.pathname}`;
  const assistente = rotta === 'POST /api/domanda' && conChiave(req);
  controllaProvenienza(req, assistente);
  if (assistente) return domanda(req);

  if (req.method === 'GET' && Object.hasOwn(STATICI, url.pathname)) {
    const nome = STATICI[url.pathname];
    return inviaFile(res, path.join(RADICE, 'public', nome), TIPI[path.extname(nome)]);
  }
  if (rotta === 'POST /api/accedi') return accedi(req, res);
  if (!autenticato(req)) throw new Errore(401, 'Serve il codice di accesso.');

  if (rotta === 'GET /api/info') {
    // Il codice si mostra solo sullo schermo del PC.
    return {
      categorie: CATEGORIE,
      pagamenti: PAGAMENTI,
      esempi: ESEMPI,
      pdf: PDF_DISPONIBILE,
      voce: VOCE_DISPONIBILE ? { portaSicura: CERTIFICATO ? PORTA_SICURA : null } : null,
      telefono: eLocale(req) ? { indirizzi: indirizziRete(), codice: CODICE } : null,
    };
  }
  if (rotta === 'POST /api/foto') return caricaFoto(req);
  if (rotta === 'POST /api/leggi') return leggiFoto(req);
  if (rotta === 'POST /api/detta') return detta(req);
  if (rotta === 'POST /api/detta-spesa') return dettaSpesa(req);
  if (rotta === 'POST /api/bolletta') return leggiBolletta(req);
  if (rotta === 'POST /api/fisse') return creaFissa(req);
  if (rotta === 'POST /api/contratti') return creaContratto(req);
  if (rotta === 'POST /api/domanda') return domanda(req);
  if (rotta === 'POST /api/scontrini') return crea(req);
  if (rotta === 'GET /api/riepilogo') return riepilogo(url.searchParams.get('mese') ?? '');
  if (rotta === 'GET /api/cerca') return cerca(url.searchParams.get('q') ?? '', url.searchParams.get('pagamento'));
  if (rotta === 'GET /api/spese.csv') {
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="spese.csv"',
    });
    return void res.end(esportaCsv());
  }

  const foto = /^GET \/foto\/([^/]+)$/.exec(rotta)?.[1];
  if (foto && NOME_FOTO.test(foto)) return inviaFile(res, path.join(FOTO, foto), 'image/jpeg');
  const pdf = /^GET \/pdf\/([^/]+)$/.exec(rotta)?.[1];
  if (pdf && NOME_PDF.test(pdf)) return inviaFile(res, path.join(PDF, pdf), 'application/pdf');

  const fissa = Number(/^\/api\/fisse\/(\d+)$/.exec(url.pathname)?.[1]);
  if (fissa && req.method === 'PUT') return modificaFissa(req, fissa);
  if (fissa && req.method === 'DELETE') return eliminaFissa(fissa);

  const contratto = Number(/^\/api\/contratti\/(\d+)$/.exec(url.pathname)?.[1]);
  if (contratto && req.method === 'PUT') return modificaContratto(req, contratto);
  if (contratto && req.method === 'DELETE') return eliminaContratto(contratto);

  const pagata = Number(/^POST \/api\/scontrini\/(\d+)\/pagata$/.exec(rotta)?.[1]);
  if (pagata) return segnaPagata(pagata);
  const id = Number(/^\/api\/scontrini\/(\d+)$/.exec(url.pathname)?.[1]);
  if (id && req.method === 'GET') return dettaglio(id);
  if (id && req.method === 'PUT') return modifica(req, id);
  if (id && req.method === 'DELETE') return elimina(id);
  throw new Errore(404, 'Pagina non trovata.');
}

async function rispondi(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'");
  const json = (stato, dati) => {
    res.writeHead(stato, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(dati));
  };
  try {
    const esito = await gestisci(req, res);
    if (!res.writableEnded) json(200, esito);
  } catch (e) {
    if (!(e instanceof Errore)) console.error(e);
    if (res.headersSent) return res.end();
    json(e.stato ?? 500, { errore: e instanceof Errore ? e.message : 'Errore interno.', ...e.extra });
  }
}

function apri(server, porta, pronto) {
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Porta ${porta} occupata: forse il programma è già aperto.` : e);
    process.exit(1);
  });
  server.listen(porta, INDIRIZZO, pronto);
}

if (CERTIFICATO) {
  const leggiPem = (nome) => fs.readFileSync(path.join(CERTIFICATO, nome));
  apri(https.createServer({ cert: leggiPem('cert.pem'), key: leggiPem('chiave.pem') }, rispondi), PORTA_SICURA);
}
apri(http.createServer(rispondi), PORTA, () => {
  if (!SU_PC) return console.log(`In ascolto sulla porta ${PORTA}. Codice di accesso in ${FILE_CODICE}`);
  console.log(`\n  Da questo PC:   http://localhost:${PORTA}`);
  if (INDIRIZZO === '0.0.0.0') {
    for (const i of indirizziRete()) console.log(`  Dal telefono:   ${i}`);
    console.log(`  Codice accesso: ${CODICE}`);
  }
  console.log('\n  Chiudi questa finestra per spegnere il programma.\n');
});
