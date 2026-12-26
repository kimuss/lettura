// Trasforma una frase dettata ("latte uno e cinquanta, pane 2 euro") in articoli.
import { indovinaCategoria } from './parser.js';

const semplice = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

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

function intero(p) {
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
