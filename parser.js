// Trasforma le righe dell'OCR in uno scontrino: negozio, data, totale, articoli.
// Tutti gli importi sono in centesimi interi.

const PAROLE_CATEGORIA = {
  'Surgelati': 'surgel gelat findus bastoncini ghiaccio',
  'Animali': 'crocchett lettier croccantin whiskas friskies felix purina',
  'Casa e pulizia': 'deters detergente ammorb candegg spugn sacch carta scottex igienica piatti lavastov sgrassat alluminio pellicola lampadin pile tovagliol shopper sacchetto bust',
  'Igiene e salute': 'shampoo sapone dentifr bagnosch bagnodoc deodor assorb pannolin rasoi crema spazzolin cerott farmac cotton',
  'Bevande': 'acqua birra vino cola succo aranciata prosecco spritz gin bibita the te pepsi fanta',
  'Dolci e snack': 'biscott ciocc cioc merendin patatine nutella caramell torta snack cracker crackers brioche panettone pandoro kinder',
  'Latticini e uova': 'latte yogurt yog burro mozz mozzarella formagg parmig grana ricotta uova panna stracchin gorgonz mascarp philadelphia pecorin',
  'Carne e pesce': 'pollo manzo suino vitello tacchin prosc prosciutto salame salsicc bresaola mortad wurstel macinat hamburger tonno salmone pesce merluzz gamber speck pancetta carne bistecc',
  'Frutta e verdura': 'mele mela banan aranc limon pere pera uva fragol kiwi insalat pomod zucchin melanz carot patat cipoll aglio finocch spinac broccol peper lattuga clementin mandarin verdur frutta funghi avocado rucola',
  'Pane, pasta e cereali': 'pane panin pasta spaghett penne fusilli riso farina cereal grissin focacc pizza gnocch tortell fette piadin barilla',
  'Dispensa': 'olio aceto sale zucchero caffe passata pelati sugo pesto legum fagiol ceci lenticch maionese ketchup miele marmell dado spezie lievito',
};

export const CATEGORIE = [
  'Frutta e verdura', 'Carne e pesce', 'Latticini e uova', 'Pane, pasta e cereali', 'Dispensa',
  'Dolci e snack', 'Surgelati', 'Bevande', 'Casa e pulizia', 'Igiene e salute', 'Animali',
  'Ristoranti e bar', 'Trasporti', 'Bollette', 'Affitto e mutuo', 'Abbonamenti', 'Assicurazioni e tasse',
  'Abbigliamento', 'Altro',
];

export const NEGOZI = [
  'Esselunga', 'Conad', 'Coop', 'Lidl', 'Eurospin', 'Carrefour', 'Aldi', 'Penny', 'Despar', 'Interspar',
  'Eurospar', 'Bennet', 'Famila', 'Crai', 'Todis', 'Tigros', 'Iperal', 'Pam', 'Panorama', 'Sigma', 'Simply',
  'Auchan', 'Unes', 'Tigotà', 'Acqua & Sapone', 'NaturaSì', 'Il Gigante', 'Dpiù', 'MD', 'Ikea', 'Decathlon',
];

const semplifica = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function indovinaCategoria(descrizione) {
  const parole = semplifica(descrizione).split(/[^a-z0-9]+/).filter(Boolean);
  for (const [categoria, chiavi] of Object.entries(PAROLE_CATEGORIA)) {
    // Le chiavi corte devono coincidere con la parola intera, le altre bastano come inizio.
    const trovata = chiavi.split(' ').some((k) => parole.some((p) => (k.length <= 4 ? p === k : p.startsWith(k))));
    if (trovata) return categoria;
  }
  return 'Altro';
}

// L'OCR spesso separa descrizione (a sinistra) e prezzo (a destra): li riunisce sulla stessa riga.
export function unisciRighe(pezzi) {
  const righe = [];
  for (const p of [...pezzi].sort((a, b) => a.x - b.x)) {
    let migliore = null;
    let distanza = Infinity;
    for (const r of righe) {
      const d = Math.abs(r.fineY - p.y);
      // I riquadri di due parole vicine possono sovrapporsi un po': conta che "p" stia quasi tutto a destra.
      if (r.r - p.x <= Math.min(p.h * 1.5, (p.r - p.x) / 2, (r.r - r.x) / 2) && d < Math.max(r.h, p.h) * 0.7 && d < distanza) {
        migliore = r;
        distanza = d;
      }
    }
    if (migliore) {
      migliore.t += ' ' + p.t;
      migliore.r = Math.max(migliore.r, p.r);
      migliore.fineY = p.fineY ?? p.y;
    } else {
      righe.push({ t: p.t, x: p.x, r: p.r, y: p.y, fineY: p.fineY ?? p.y, h: p.h });
    }
  }
  return righe.sort((a, b) => a.y - b.y).map((r) => r.t.replace(/\s+/g, ' ').trim());
}

// Prezzo a fine riga. Accetta "1,59", "1 ,59", "1.234,56", "-0,50", "0,50-", "l,59" e una sigla IVA finale ("A", "N4").
const PREZZO_FINALE =
  /(?:^|[\s€]|(?<=%))([-–—]?)\s*€?\s*((?:\d{1,3}\.(?=\d{3}[.,]))?[\dOoIl]{1,4})\s?[.,]\s?([\dOoIle]{2})\s*(?:€|EUR)?\s*([-–—]?)\s*(?:[A-Z*]{1,2}|N\d)?$/;

export function prezzoFinale(riga) {
  const m = PREZZO_FINALE.exec(riga);
  if (!m || !/\d/.test(m[2] + m[3])) return null;
  // Lo zero barrato di certe stampanti viene letto come "e".
  const cifre = (s) => s.replace(/\./g, '').replace(/[Ooe]/g, '0').replace(/[Il]/g, '1');
  const cent = Number(cifre(m[2])) * 100 + Number(cifre(m[3]));
  return { cent: m[1] || m[4] ? -cent : cent, prima: riga.slice(0, m.index).trim() };
}

function trovaData(righe, oggi) {
  for (const riga of righe) {
    for (const m of riga.matchAll(/(?<!\d)(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(20\d{2}|\d{2})(?!\d(?!\d?:\d))/g)) {
      const [g, me] = [Number(m[1]), Number(m[2])];
      const a = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      const d = new Date(Date.UTC(a, me - 1, g));
      if (d.getUTCMonth() !== me - 1 || d.getUTCDate() !== g) continue;
      const iso = d.toISOString().slice(0, 10);
      if (iso <= oggi && a >= 2010) return iso;
    }
  }
  return null;
}

function trovaNegozio(righe) {
  const testata = righe.slice(0, 12).map(semplifica).join('\n');
  for (const nome of NEGOZI) {
    const chiave = semplifica(nome).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?<![a-z0-9])${chiave}(?![a-z0-9])`).test(testata)) return nome;
  }
  const scarta = /^(via|viale|piazza|corso|p\.?\s?iva|tel|c\.?f|documento|di vendita|cap\b)|\d{5}/i;
  return righe.slice(0, 8).find((r) => (r.match(/\p{L}/gu) || []).length >= 3 && !scarta.test(r)) ?? '';
}

const SUBTOTALE = /sub\s?-?\s?tot/i;
// PaddleOCR a volte attacca le parole: "TOTALECOMPLESSIVO".
const TOTALE = /\bt[o0]ta[l1I]e(?:\b|comp|eur)/i;
const NON_TOTALE = /iva|sconti|risparmi|punti|articoli|pezzi/i;
const FINE_ARTICOLI = /pagament|contant[ei]|\bresto\b|bancomat|carta\s?di\s?credito|importo\s?pagato|di\s?cui\s?iva/i;
const NON_ARTICOLO = /^(descrizione|prezzo|euro|iva)\b|p\.?\s?iva|documento\s?commerciale/i;
const QUANTITA = /^(?:n\.?\s?)?\d+(?:[.,]\d+)?\s*(?:kg|pz|g)?\s*[xX*×]\s*€?\s*\d+\s?[.,]\s?\d{2}(?:\s*€?(?:\/kg)?)?/i;

const pulisciDescrizione = (s) =>
  s.replace(/(?:^|\s+)(?:\d{1,2}(?:[.,]\d{1,2})?\s?%|(?:0?4|0?5|10|22)[.,]00|VI\*?|€)\s*$/i, '').replace(/^[^\p{L}\d]+|[\s.:;*_-]+$/gu, '').trim();

// Colonna IVA: "4%", "4,00%" oppure, se il simbolo non è stampato o letto, "4,00" e "22".
const IMPORTO = String.raw`\d{1,4}\s?[.,]\s?\d{2}[-–—]?`;
const ALIQUOTA = String.raw`(?:0?4|0?5|10|22)\s?[.,]\s?00`;
const PERCENTO_DOPO = new RegExp(String.raw`(?<=${IMPORTO}\s*€?)\s*(?<!\d)\d{1,2}(?:\s?[.,]\s?\d{1,2})?\s?%\s*[A-Z*]{0,2}$`);
const INTERA_DOPO = new RegExp(String.raw`(?<=\s${IMPORTO}\s*€?)\s+(?:0?4|0?5|10|22)$`);
const DECIMALE_DOPO = new RegExp(String.raw`(?<=\s${IMPORTO}\s*€?)\s+${ALIQUOTA}\s*[A-Z*]{0,2}$`);
const DECIMALE_PRIMA = new RegExp(String.raw`\s${ALIQUOTA}\s?%?\s+${IMPORTO}\s*[A-Z*]{0,2}$`);
// Segno stampato accanto al prezzo ("4,29*"): l'OCR può leggere l'asterisco in altri modi.
const SEGNO_DOPO = /(\d\s?[.,]\s?\d{2})(?:\s?[*°•'"]|[xX×](?=\s|$))\s*/g;
const SOLO_ALIQUOTA = new RegExp(String.raw`\s${ALIQUOTA}$`);

// "2 X 2,15": quanto fa, in centesimi.
function contoQuantita(riga) {
  const m = /^(?:n\.?\s?)?(\d+(?:[.,]\d+)?)\D*?[xX*×]\s*€?\s*(\d+)\s?[.,]\s?(\d{2})/i.exec(riga);
  return m && Math.round(Number(m[1].replace(',', '.')) * (Number(m[2]) * 100 + Number(m[3])));
}

// "2 X 2,15 22,00": l'ultimo importo è l'IVA se non è il risultato del conto.
function togliIvaQuantita(riga) {
  const [conto, fine] = [contoQuantita(riga), prezzoFinale(riga)];
  if (conto === null || !fine || !DECIMALE_DOPO.test(riga)) return riga;
  return Math.abs(conto - fine.cent) <= 1 ? riga : riga.replace(DECIMALE_DOPO, '');
}

// Descrizione letta in due pezzi: "LIMONI 2,23" e "CON FOGLIA 04,00" sono un solo articolo.
// Il primo ha il prezzo senza IVA, il secondo l'IVA senza prezzo.
function riunisciSpezzate(righe) {
  const uscita = [];
  for (const riga of righe) {
    const prima = uscita.at(-1) ?? '';
    const prezzo = prezzoFinale(prima);
    const spezzata = SOLO_ALIQUOTA.test(riga) && !DECIMALE_DOPO.test(riga) && !QUANTITA.test(riga) && /\p{L}{2}/u.test(riga)
      && prezzo?.cent > 0 && /\p{L}{2}/u.test(prezzo.prima) && !prezzoFinale(prezzo.prima) && !QUANTITA.test(prima)
      && !SOLO_ALIQUOTA.test(prima) && !TOTALE.test(prima) && !SUBTOTALE.test(prima)
      // Dopo "4 X 0,12 22,00" l'articolo non ripete l'IVA: è completo così.
      && !QUANTITA.test(uscita.at(-2) ?? '');
    if (spezzata) {
      const aliquota = riga.match(SOLO_ALIQUOTA)[0];
      uscita[uscita.length - 1] = `${prezzo.prima} ${riga.replace(SOLO_ALIQUOTA, '')}${prima.slice(prezzo.prima.length)}${aliquota}`;
    } else uscita.push(riga);
  }
  return uscita;
}

// Toglie l'IVA stampata dopo il prezzo. Senza "%" un "4,00" finale può essere un prezzo vero:
// lo si considera IVA solo se lo scontrino ha di solito l'aliquota in fondo.
function togliIvaFinale(lette) {
  let righe = lette.map((r) => (QUANTITA.test(r) ? r : r.replace(SEGNO_DOPO, '$1 ').trim()));
  const conta = (forma, altra) => righe.filter((r) => forma.test(r) && !altra.test(r) && !QUANTITA.test(r)).length;
  const inFondo = conta(DECIMALE_DOPO, DECIMALE_PRIMA) > conta(DECIMALE_PRIMA, DECIMALE_DOPO);
  if (inFondo) righe = riunisciSpezzate(righe);
  righe = righe.map((riga) => {
    if (QUANTITA.test(riga) && !PERCENTO_DOPO.test(riga)) return inFondo ? togliIvaQuantita(riga) : riga;
    const senza = riga.replace(PERCENTO_DOPO, '').replace(INTERA_DOPO, '');
    return inFondo ? senza.replace(DECIMALE_DOPO, '') : senza;
  });
  return { righe, inFondo };
}

// Un articolo può avere anche, per i controlli di unisci.js:
// conto: quanto fa la riga "2 X 1,25" stampata sopra, se è diverso dal prezzo letto;
// ignoto: il prezzo non è stato letto, al suo posto c'era solo l'IVA.
export function analizzaRighe(righe, oggi) {
  let totale = null;
  let sconti = null; // "Totale sconti", se stampato
  let conto = null; // risultato di "2 X 1,25", in attesa dell'articolo sulla riga sotto
  let sospesa = ''; // descrizione rimasta senza prezzo, in attesa della riga "2 x 1,20  2,40"
  let soloIva = null; // ultimo articolo, se il suo prezzo può essere in realtà l'aliquota
  const articoli = [];

  const pulite = togliIvaFinale(righe);
  for (const riga of pulite.righe) {
    const prezzo = prezzoFinale(riga);
    if (SUBTOTALE.test(riga)) continue;
    if (TOTALE.test(riga)) {
      // "Totale sconti -13,25" riassume righe già lette: non è né un articolo né il totale.
      if (NON_TOTALE.test(riga)) {
        if (/sconti/i.test(riga) && prezzo) sconti = Math.abs(prezzo.cent);
        continue;
      }
      if (prezzo) {
        totale = prezzo.cent;
        break;
      }
      continue;
    }
    if (FINE_ARTICOLI.test(riga)) {
      // Totale non leggibile: gli articoli sono comunque finiti.
      if (articoli.length) break;
      continue;
    }
    if (NON_ARTICOLO.test(riga)) continue;
    // Senza un secondo importo la quantità riguarda l'articolo sopra, se il prezzo torna, o quello sotto.
    if (QUANTITA.test(riga) && !prezzoFinale(riga.replace(QUANTITA, '').trim())) {
      const fa = contoQuantita(riga);
      conto = articoli.at(-1)?.prezzo === fa ? null : fa;
      soloIva = null;
      continue;
    }
    if (!prezzo) {
      const nome = pulisciDescrizione(riga);
      if (pulite.inFondo && conto && (nome.match(/\p{L}/gu) || []).length >= 2) {
        // Prezzo non letto, ma la riga sopra dice quanto fa.
        articoli.push({ descrizione: nome, prezzo: conto, categoria: indovinaCategoria(nome) });
        soloIva = articoli.at(-1); // se il prezzo è da solo sulla riga sotto, vale quello
        sospesa = '';
      } else sospesa = riga;
      conto = null;
      continue;
    }

    let descrizione = pulisciDescrizione(prezzo.prima);
    if (!descrizione && soloIva) {
      // "LATTE 4,00" e sotto, da solo, "1,59": il primo era l'IVA.
      soloIva.prezzo = prezzo.cent;
      delete soloIva.ignoto;
      soloIva = null;
      continue;
    }
    soloIva = null;
    // Prezzo finito sulla riga sotto: l'aliquota, da una parte o dall'altra, dice che è un articolo.
    if (!descrizione && (/%$/.test(sospesa) || /\d\s?%$/.test(prezzo.prima))) descrizione = pulisciDescrizione(sospesa);
    if (QUANTITA.test(riga)) {
      conto = null;
      if (!sospesa) continue;
      descrizione = pulisciDescrizione(sospesa);
    }
    sospesa = '';
    if ((descrizione.match(/\p{L}/gu) || []).length < 2) continue;
    const cent = /^(sconto|buono|abbuono)/i.test(descrizione) ? -Math.abs(prezzo.cent) : prezzo.cent;
    const articolo = { descrizione, prezzo: cent, categoria: indovinaCategoria(descrizione) };
    articoli.push(articolo);
    if (SOLO_ALIQUOTA.test(riga) && !QUANTITA.test(riga)) {
      soloIva = articolo;
      if (pulite.inFondo && conto === null) articolo.ignoto = true;
    }
    if (conto !== null && conto !== cent && cent > 0) articolo.conto = conto;
    conto = null;
  }

  return { negozio: trovaNegozio(righe), data: trovaData(righe, oggi), totale, articoli, ...(sconti !== null && { sconti }) };
}
