// Unisce le righe di più foto dello stesso scontrino, riconoscendo le righe ripetute tra una foto e l'altra.
import { analizzaRighe, prezzoFinale, unisciRighe } from './parser.js';

const chiave = (s) => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

function distanza(a, b) {
  let prima = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const riga = [i];
    for (let j = 1; j <= b.length; j++) {
      riga[j] = Math.min(prima[j] + 1, riga[j - 1] + 1, prima[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prima = riga;
  }
  return prima[b.length];
}

// Stessa riga letta in due foto: qualche lettera può cambiare, il prezzo no.
export function simili(a, b) {
  const [pa, pb] = [prezzoFinale(a), prezzoFinale(b)];
  if (pa && pb && pa.cent !== pb.cent) return false;
  const [ka, kb] = [chiave(a), chiave(b)];
  const lunga = Math.max(ka.length, kb.length);
  return Math.min(ka.length, kb.length) >= 3 && distanza(ka, kb) <= lunga * 0.25;
}

// Miglior sovrapposizione tra la fine di "a" e l'inizio di "b"; tollera righe tagliate o non lette.
// Servono almeno due righe in comune. Restituisce { punti, coppie: [[i, j], ...] } o null.
export function sovrapposizione(a, b) {
  const punti = [Array.from({ length: b.length + 1 }, (_, j) => -j)];
  const uguali = [];
  for (let i = 1; i <= a.length; i++) {
    punti[i] = [0]; // la sovrapposizione può cominciare in qualunque punto di "a"
    uguali[i] = [];
    for (let j = 1; j <= b.length; j++) {
      uguali[i][j] = simili(a[i - 1], b[j - 1]);
      punti[i][j] = Math.max(
        punti[i - 1][j - 1] + (uguali[i][j] ? 2 : -1), punti[i - 1][j] - 1, punti[i][j - 1] - 1,
      );
    }
  }
  const ultima = punti[a.length];
  let j = ultima.indexOf(Math.max(...ultima));
  let i = a.length;
  const totale = ultima[j];
  const coppie = [];
  while (i > 0 && j > 0) {
    if (punti[i][j] === punti[i - 1][j - 1] + (uguali[i][j] ? 2 : -1)) {
      if (uguali[i][j]) coppie.unshift([i - 1, j - 1]);
      i--;
      j--;
    } else if (punti[i][j] === punti[i - 1][j] - 1) i--;
    else j--;
  }
  return totale > 0 && coppie.length >= 2 ? { punti: totale, coppie } : null;
}

function* permutazioni(elementi) {
  if (elementi.length < 2) return void (yield elementi);
  for (const [i, primo] of elementi.entries()) {
    for (const resto of permutazioni(elementi.toSpliced(i, 1))) yield [primo, ...resto];
  }
}

// foto: elenco di righe per ogni foto, in qualunque ordine.
// staccate: true se tra due foto vicine non ci sono righe in comune.
export function unisciFoto(foto) {
  const legami = foto.map((a, i) => foto.map((b, j) => (i === j ? null : sovrapposizione(a, b))));
  let ordine;
  let massimo = -1;
  for (const p of permutazioni(foto.map((_, i) => i))) {
    const punti = p.slice(1).reduce((t, n, k) => t + (legami[p[k]][n]?.punti ?? 0), 0);
    if (punti > massimo) [massimo, ordine] = [punti, p]; // a parità resta l'ordine di arrivo
  }

  const righe = [];
  let inizio = 0;
  let staccate = false;
  for (const [k, n] of ordine.entries()) {
    const legame = k + 1 < ordine.length ? legami[n][ordine[k + 1]] : null;
    if (!legame) {
      righe.push(...foto[n].slice(inizio));
      staccate ||= k + 1 < ordine.length;
      inizio = 0;
      continue;
    }
    // Si passa da una foto all'altra a metà delle righe comuni: i bordi sono la parte letta peggio.
    const [i, j] = legame.coppie[Math.floor((legame.coppie.length - 1) / 2)];
    righe.push(...foto[n].slice(inizio, i + 1));
    inizio = j + 1;
  }
  return { righe, ordine, staccate };
}

const scarto = (s) =>
  s.totale === null || !s.articoli.length
    ? Infinity
    : Math.abs(s.totale - s.articoli.reduce((t, a) => t + a.prezzo, 0));

// Lettura completa: data presente e somma degli articoli uguale al totale, senza prezzi ricavati per differenza.
export const quadra = (s) => scarto(s) === 0 && s.data !== null && !s.stimato;

const inEuro = (cent) => (cent / 100).toFixed(2).replace('.', ',');

function* gruppi(elementi) {
  for (const a of elementi) yield [a];
  for (const [i, a] of elementi.entries()) for (const b of elementi.slice(i + 1)) if (a.n !== b.n) yield [a, b];
}

// Correzioni possibili: il conto "2 X 1,25" e ciò che le altre letture dicono di diverso.
function correzioni(articoli, altre) {
  const possibili = new Map();
  const proponi = (c) => possibili.set(`${c.n} ${c.prezzo} ${c.nuovo ? chiave(c.nuovo.descrizione) : ''}`, c);
  articoli.forEach((a, n) => a.conto && proponi({ n, prezzo: a.conto, delta: a.conto - a.prezzo }));
  for (const altra of altre) {
    let da = 0;
    for (const b of altra.articoli) {
      if (b.ignoto) continue;
      const kb = chiave(b.descrizione);
      const n = articoli.findIndex((a, i) => {
        const ka = chiave(a.descrizione);
        return i >= da && distanza(ka, kb) <= Math.max(ka.length, kb.length) * 0.25;
      });
      if (n >= 0) {
        if (articoli[n].prezzo !== b.prezzo) proponi({ n, prezzo: b.prezzo, delta: b.prezzo - articoli[n].prezzo });
        da = n + 1;
      } else proponi({ n: da - 0.5, prezzo: b.prezzo, delta: b.prezzo, nuovo: b });
    }
  }
  return [...possibili.values()];
}

// Se la somma non fa il totale prova a trovare da sola il prezzo sbagliato; altrimenti segna le righe sospette.
// Corregge solo quando la soluzione è una: nel dubbio non tocca niente.
export function sistema(s, altre = []) {
  let articoli = s.articoli.map((a) => ({ ...a }));
  const manca = () => s.totale - articoli.reduce((t, a) => t + a.prezzo, 0);
  let stimato = false;

  if (s.totale !== null && articoli.length && manca() !== 0) {
    const giuste = [];
    for (const g of gruppi(correzioni(articoli, altre))) {
      if (giuste.length && g.length > giuste[0].length) break;
      if (g.reduce((t, c) => t + c.delta, 0) === manca()) giuste.push(g);
    }
    if (giuste.length === 1) {
      const nuovi = [];
      for (const c of giuste[0]) {
        if (c.nuovo) nuovi.push(c);
        else Object.assign(articoli[c.n], { prezzo: c.prezzo, ignoto: false, conto: null, nota: `Corretto da ${inEuro(articoli[c.n].prezzo)}: così torna il totale.` });
      }
      for (const c of nuovi.sort((a, b) => b.n - a.n)) {
        articoli.splice(Math.ceil(c.n), 0, { ...c.nuovo, conto: null, nota: 'Recuperato da un’altra lettura: così torna il totale.' });
      }
    }
    // Un solo prezzo non letto: è quello che manca per arrivare al totale. Non vale se gli sconti sono letti male.
    const ignoti = articoli.filter((a) => a.ignoto);
    const scontati = articoli.reduce((t, a) => t - Math.min(a.prezzo, 0), 0);
    const prezzo = ignoti.length === 1 ? manca() + ignoti[0].prezzo : 0;
    if (manca() !== 0 && prezzo > 0 && !articoli.some((a) => a.conto) && (s.sconti == null || s.sconti === scontati)) {
      Object.assign(ignoti[0], { prezzo, ignoto: false, nota: 'Prezzo non letto: calcolato dal totale.' });
      stimato = true;
    }
    if (manca() !== 0) {
      for (const a of articoli) {
        if (a.conto) a.nota = `La riga della quantità fa ${inEuro(a.conto)}.`;
        else if (a.ignoto) a.nota = 'Prezzo non letto: questo sembra l’IVA.';
        else if (a.prezzo < 0 && s.sconti != null && s.sconti !== scontati) a.nota = `Gli sconti letti fanno ${inEuro(scontati)}, lo scontrino dice ${inEuro(s.sconti)}.`;
      }
    }
  }
  articoli = articoli.map(({ conto, ignoto, ...a }) => a);
  return { ...s, articoli, ...(stimato && { stimato }) };
}

// Ogni lettura contiene i pezzi di tutte le foto, una lista per foto: vince quella in cui gli articoli si avvicinano di più al totale.
export function scegliLettura(letture, oggi) {
  const esiti = letture
    .map((foto) => {
      const unite = unisciFoto(foto.map(unisciRighe));
      return { ...analizzaRighe(unite.righe, oggi), ...unite };
    })
    .sort((a, b) => {
      const [x, y] = [scarto(a), scarto(b)];
      return x === y ? b.articoli.length - a.articoli.length : x - y;
    });
  const primo = (campo) => esiti.find((s) => s[campo])?.[campo];
  return sistema({
    ...esiti[0],
    negozio: primo('negozio') ?? '',
    data: primo('data') ?? null,
    totale: esiti[0].totale ?? primo('totale') ?? null,
  }, esiti.slice(1));
}
