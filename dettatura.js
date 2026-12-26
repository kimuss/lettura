// Trasforma una frase dettata in articoli ("latte uno e cinquanta, pane 2 euro")
// oppure in una spesa intera ("quaranta euro benzina da Q8 con carta").
import { indovinaCategoria, NEGOZI } from './parser.js';

export const semplice = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Numeri scritti in lettere, da zero a 999.
const NUMERI = new Map();
{
  const unita = ['', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici',
    'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
  const decine = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
  for (let n = 0; n < 1000; n++) {
    const centinaia = Math.floor(n / 100);
    const resto = n % 100;
    let coda = unita[resto];
    if (resto >= 20) {
      const d = decine[Math.floor(resto / 10)];
      const u = resto % 10;
      coda = (u === 1 || u === 8 ? d.slice(0, -1) : d) + unita[u]; // ventuno, ventotto
    }
    NUMERI.set((centinaia ? (centinaia > 1 ? unita[centinaia] : '') + 'cento' : '') + coda, n);
  }
  NUMERI.delete('');
  NUMERI.set('zero', 0).set('un', 1).set('una', 1);
}

const PEZZI = /\d+(?:[.,:]\d{1,2})?(?![\d\p{L}])|€|[\p{L}\p{M}\d'’%-]+|[,.;:!?\n]/gu;
const eSeparatore = (p) => p === undefined || /^[,.;:!?\n]$/.test(p);
const eEuro = (p) => p !== undefined && /^(€|euro)$/i.test(p);
const eCentesimi = (p) => p !== undefined && /^(centesim[oi]|cent)$/i.test(p);

export function intero(p) {
  if (p === undefined) return null;
  return /^\d+$/.test(p) ? Number(p) : (NUMERI.get(semplice(p)) ?? null);
}

// Prezzo che comincia al pezzo i: { cent, fine } oppure null se lì c'è una parola o una quantità.
function prezzo(pezzi, i, conNome) {
  if (eEuro(pezzi[i])) i++; // "€ 1,50"
  const decimale = /^(\d+)[.,:](\d{1,2})$/.exec(pezzi[i] ?? '');
  if (decimale) {
    const cent = Number(decimale[1]) * 100 + Number(decimale[2].padEnd(2, '0'));
    return { cent, fine: eEuro(pezzi[i + 1]) ? i + 2 : i + 1 };
  }
  const n = intero(pezzi[i]);
  if (n === null) return null;
  if (eCentesimi(pezzi[i + 1])) return { cent: n, fine: i + 2 };

  const euro = eEuro(pezzi[i + 1]);
  let j = i + (euro ? 2 : 1);
  const congiunto = semplice(pezzi[j] ?? '') === 'e';
  if (congiunto) j++;
  if (congiunto && /^mezzo$/i.test(pezzi[j] ?? '')) return { cent: n * 100 + 50, fine: j + 1 };
  const c = intero(pezzi[j]);
  if (c !== null && c < 100 && !eEuro(pezzi[j + 1])) {
    const chiuso = eSeparatore(pezzi[j + 1]) || eCentesimi(pezzi[j + 1]);
    // "uno e cinquanta" e "uno cinquanta" sì; "due euro e tre mele" no: tre è una quantità.
    const valido = congiunto || euro ? chiuso || c >= 10 : c >= 10 && !eCentesimi(pezzi[j + 1]);
    if (valido) return { cent: n * 100 + c, fine: eCentesimi(pezzi[j + 1]) ? j + 2 : j + 1 };
  }
  if (euro) return { cent: n * 100, fine: i + 2 };
  // Numero da solo: è un prezzo se chiude la frase ("pane due,"), altrimenti una quantità ("due mele").
  return conNome && eSeparatore(pezzi[i + 1]) ? { cent: n * 100, fine: i + 1 } : null;
}

// Gli articoli senza prezzo hanno prezzo null: si completano a mano.
export function articoliDaTesto(testo) {
  const pezzi = testo.match(PEZZI) ?? [];
  const articoli = [];
  let nome = [];

  const chiudi = (cent) => {
    const descrizione = nome.join(' ')
      .replace(/^(?:(?:e|poi|anche|ancora)\s+)+/i, '')
      .replace(/(?:\s+(?:a|da|per|costa|costano|prezzo|€))+$/i, '')
      .trim();
    nome = [];
    if ((descrizione.match(/\p{L}/gu) ?? []).length < 2) return;
    articoli.push({
      descrizione: descrizione[0].toUpperCase() + descrizione.slice(1),
      prezzo: cent !== null && /^sconto/i.test(descrizione) ? -cent : cent,
      categoria: indovinaCategoria(descrizione),
    });
  };

  for (let i = 0; i < pezzi.length;) {
    const p = prezzo(pezzi, i, nome.length > 0);
    if (p) {
      chiudi(p.cent); // un prezzo senza nome si ignora
      i = p.fine;
    } else if (eSeparatore(pezzi[i])) {
      // Una pausa tra nome e prezzo ("latte, 1,50") non chiude l'articolo.
      if (nome.length && !prezzo(pezzi, i + 1, true)) chiudi(null);
      i++;
    } else {
      nome.push(pezzi[i++]);
    }
  }
  if (nome.length) chiudi(null);
  return articoli;
}

// ---------- Spesa rapida ----------

export const PAGAMENTI = ['Carta', 'Contanti', 'Bonifico', 'Addebito'];

const frase = (modello) => new RegExp(`(?<![\\p{L}\\d])(?:${modello})(?![\\p{L}\\d])`, 'iu');
// "carta" da sola può essere un articolo (carta igienica): vale come pagamento solo dopo "con" o a fine frase.
const MODI = [
  ['Carta', frase('(?:(?:con|tramite)\\s+(?:(?:la|una|mia)\\s+)*)?carta\\s+di\\s+(?:credito|debito)')],
  ['Carta', frase('(?:con|tramite)\\s+(?:(?:la|una|mia)\\s+)*carta(?!\\s+(?:da|igienica|forno|regalo|assorbente))')],
  ['Carta', frase('(?:(?:con|col|tramite)\\s+(?:il\\s+)?)?(?:bancomat|postepay|pos|apple pay|google pay)')],
  ['Carta', /(?<![\p{L}\d])carta(?=[\s.!]*$)/iu],
  ['Contanti', frase('(?:(?:in|con|coi)\\s+(?:i\\s+)?)?(?:contant[ei]|cash)')],
  ['Bonifico', frase('(?:(?:con|tramite)\\s+)?(?:un\\s+)?bonifico')],
  ['Addebito', frase('(?:con\\s+)?addebito(?:\\s+(?:automatico|diretto|in conto))?')],
];
const GIORNI_FA = [
  [2, frase("(?:l['’]\\s*)?altro\\s*ieri|avantieri")],
  [1, frase('ieri(?:\\s+(?:sera|mattina|pomeriggio))?')],
  [0, frase('oggi|stamattina|stasera')],
];
const VERBI = /(?<![\p{L}\d])(?:ho\s+)?(?:speso|pagat[oaie]|preso|comprato|fatto)(?![\p{L}\d])/giu;

// Nomi riconosciuti anche senza "da" o "al", con la categoria più probabile.
const ALTRI_NEGOZI = {
  'Q8': 'Trasporti', 'Eni': 'Trasporti', 'Esso': 'Trasporti', 'Tamoil': 'Trasporti', 'IP': 'Trasporti',
  'Trenitalia': 'Trasporti', 'Autogrill': 'Ristoranti e bar', "McDonald's": 'Ristoranti e bar', 'Amazon': null,
};
const LUOGHI = [
  ['Trasporti', frase('benzina|benzinaio|gasolio|diesel|carburante|parcheggio|taxi|treno|autobus|pedaggio|autostrada|metano|gpl')],
  ['Ristoranti e bar', frase('ristorante|trattoria|pizzeria|bar|gelateria|colazione|pranzo|cena|aperitivo')],
];

const PREPOSIZIONE = /^(?:da|dal|dallo|dalla|dall|al|allo|alla|all|in|presso)$/i;
// "da asporto", "al chilo", "in tutto": non sono negozi.
const NON_NEGOZIO = /^(?:asporto|cucina|bagno|bere|mangiare|forno|notte|barba|chilo|kg|etto|litro|pezzo|mese|totale|tutto)$/i;
const FINE_NOME = /^(?:per|con|in|e|ho|di|da|dal|dalla|al|alla)$/i;

const inPezzi = (testo) => testo.match(PEZZI) ?? [];
const maiuscola = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Toglie dalla frase il primo modello trovato e restituisce il valore abbinato.
function estrai(testo, modelli, seManca) {
  for (const [valore, modello] of modelli) {
    if (modello.test(testo)) return [valore, testo.replace(modello, ' , ')];
  }
  return [seManca, testo];
}

// Restituisce { nome, da, a }: i pezzi da togliere dalla frase; null se il negozio non è stato detto.
function trovaNegozio(pezzi, giaUsati) {
  const nomi = (elenco) => elenco.map((nome) => ({ nome, chiave: inPezzi(nome).map(semplice) }))
    .filter((n) => n.chiave.length).sort((a, b) => b.chiave.length - a.chiave.length);
  const famosi = nomi([...NEGOZI, ...Object.keys(ALTRI_NEGOZI)]);
  const tutti = nomi([...giaUsati, ...NEGOZI, ...Object.keys(ALTRI_NEGOZI)]);
  const inizia = (i, elenco) => elenco.find((n) => n.chiave.every((k, j) => k === semplice(pezzi[i + j] ?? '')));
  const dopo = pezzi.flatMap((p, i) => (PREPOSIZIONE.test(p) ? [i] : []));

  for (const i of dopo) {
    const noto = inizia(i + 1, tutti);
    if (noto) return { nome: noto.nome, da: i, a: i + 1 + noto.chiave.length };
  }
  for (let i = 0; i < pezzi.length; i++) {
    const noto = inizia(i, famosi);
    if (noto) return { nome: noto.nome, da: i, a: i + noto.chiave.length };
  }
  for (const i of dopo) {
    let a = i + 1;
    while (a < pezzi.length && a <= i + 3 && /\p{L}/u.test(pezzi[a]) && intero(pezzi[a]) === null && !FINE_NOME.test(pezzi[a])) a++;
    if (a > i + 1 && !NON_NEGOZIO.test(pezzi[i + 1])) return { nome: maiuscola(pezzi.slice(i + 1, a).join(' ')), da: i, a };
  }
  return null;
}

function descrizioneDa(pezzi) {
  const nome = pezzi.filter((p) => !eSeparatore(p)).join(' ')
    .replace(/^(?:(?:e|di|per|la|il|lo|un|una|euro)\s+)+/i, '')
    .replace(/(?:(?:^|\s+)(?:a|da|di|per|con|in|e|costa|costano))+$/i, '')
    .trim();
  return (nome.match(/\p{L}/gu) ?? []).length < 2 ? '' : maiuscola(nome);
}

// Quello che non si capisce resta vuoto o null: si completa a mano.
export function spesaDaTesto(testo, { oggi, negozi = [] }) {
  let resto = testo
    .replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2') // 1.200 euro
    .replace(/(?<![\p{L}\d])(d?all)['’]\s*/giu, '$1 ');
  let pagamento, giorniFa;
  [pagamento, resto] = estrai(resto, MODI, '');
  [giorniFa, resto] = estrai(resto, GIORNI_FA, 0);
  const giorno = new Date(`${oggi}T00:00:00Z`);
  giorno.setUTCDate(giorno.getUTCDate() - giorniFa);

  const pezzi = inPezzi(resto.replace(VERBI, ' '));
  const trovato = trovaNegozio(pezzi, negozi);
  if (trovato) pezzi.splice(trovato.da, trovato.a - trovato.da, ',');
  while (pezzi.length && eSeparatore(pezzi[0])) pezzi.shift();

  const prezzi = [];
  for (let i = 0; i < pezzi.length;) {
    const p = prezzo(pezzi, i, true);
    if (p) prezzi.push({ inizio: i, ...p });
    i = p ? p.fine : i + 1;
  }

  let articoli;
  if (prezzi.length > 1 && prezzi[0].inizio > 0) {
    articoli = articoliDaTesto(pezzi.join(' '));
  } else if (prezzi.length > 1) { // "due euro pane, tre euro latte"
    articoli = prezzi.map((p, k) => ({ descrizione: descrizioneDa(pezzi.slice(p.fine, prezzi[k + 1]?.inizio)) || 'Spesa', prezzo: p.cent }));
  } else {
    const [p] = prezzi;
    const nome = p ? [...pezzi.slice(0, p.inizio), ',', ...pezzi.slice(p.fine)] : pezzi;
    articoli = p || nome.length || trovato ? [{ descrizione: descrizioneDa(nome) || 'Spesa', prezzo: p?.cent ?? null }] : [];
  }

  const unica = articoli.length === 1 && articoli[0].descrizione !== 'Spesa' ? articoli[0].descrizione : '';
  const negozio = trovato?.nome ?? unica;
  for (const a of articoli) {
    const luogo = LUOGHI.find(([, modello]) => modello.test(`${a.descrizione} ${negozio}`))?.[0];
    const probabile = indovinaCategoria(a.descrizione);
    a.categoria = luogo ?? (probabile === 'Altro' ? ALTRI_NEGOZI[negozio] ?? 'Altro' : probabile);
  }
  const completi = articoli.length > 0 && articoli.every((a) => a.prezzo !== null);
  return {
    negozio,
    data: giorno.toISOString().slice(0, 10),
    totale: completi ? articoli.reduce((n, a) => n + a.prezzo, 0) : null,
    pagamento,
    articoli,
  };
}
