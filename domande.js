// Risponde alle domande sulle spese con regole fisse: nessun modello linguistico.
// La frase si divide in periodo, pagamento, soggetto (negozio, bolletta, categoria, articolo) e tipo di domanda.
// Una parola non riconosciuta diventa il soggetto: si risponde "non trovo", mai un totale che non c'entra.
import { intero, semplice } from './dettatura.js';
import { avanza } from './fisse.js';
import { NEGOZI } from './parser.js';

export const ESEMPI = [
  'Quanto ho speso di corrente negli ultimi 3 mesi?',
  'Somma tutte le spese al Conad',
  'Quando scade il contratto di Sorgenia?',
  'Cosa devo pagare?',
  'Ho speso più del mese scorso?',
  'In cosa spendo di più?',
];

// ---------- Date e testi ----------

const giorniDopo = (data, n) => new Date(Date.parse(data) + n * 86_400_000).toISOString().slice(0, 10);
const distanza = (da, a) => Math.round((Date.parse(a) - Date.parse(da)) / 86_400_000);
const giornoDi = (data) => Number(data.slice(8));
const inizioMese = (data) => `${data.slice(0, 7)}-01`;
const fineMese = (data) => avanza(data, 31, 0);
const lunedi = (data) => giorniDopo(data, -((new Date(data).getUTCDay() + 6) % 7));

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const nomeMese = (data) => MESI[Number(data.slice(5, 7)) - 1];
const maiuscola = (s) => s[0].toUpperCase() + s.slice(1);
const numero = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2, useGrouping: 'always' });
const conCentesimi = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const euro = (cent) => `${(cent % 100 ? conCentesimi : numero).format(cent / 100)} euro`;
const quanti = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;
const inFila = (voci) => (voci.length < 2 ? voci.join('') : `${voci.slice(0, -1).join(', ')} e ${voci.at(-1)}`);
const somma = (righe) => righe.reduce((t, r) => t + r.importo, 0);

// Solo lettere semplici, cifre e spazi: "Tigotà" e "l'ultima" diventano "tigota" e "l ultima".
const pulisci = (s) => semplice(s).replace(/[^a-z0-9]+/g, ' ').trim();
const parole = (s) => pulisci(s).split(' ').filter(Boolean);
// "mela" e "mele", "birra" e "birre": si confronta la parola senza la vocale finale.
const radice = (p) => (p.length > 3 ? p.replace(/[aeiou]$/, '') : p);
const contiene = (testo, cercate) => {
  const presenti = new Set(parole(testo).map(radice));
  return cercate.every((p) => presenti.has(radice(p)));
};

// ---------- Periodi ----------

const MESE = `(${MESI.join('|')})`;
const DATA = `(?:(\\d{1,2}|primo) )?${MESE}(?: (?:del )?(20\\d\\d))?`;
const UNITA = '(giorn[oi]|settiman[ae]|mes[ei]|bimestr[ei]|trimestr[ei]|quadrimestr[ei]|semestr[ei]|ann[oi])';
const MESI_UNITA = { mes: 1, bim: 2, tri: 3, qua: 4, sem: 6, ann: 12 };
const PLURALE = /^(giorni|settimane|mesi|bimestri|trimestri|quadrimestri|semestri|anni)$/;
const NOMI_UNITA = { gio: ['giorno', 'giorni'], set: ['settimana', 'settimane'], mes: ['mese', 'mesi'], bim: ['bimestre', 'bimestri'], tri: ['trimestre', 'trimestri'], qua: ['quadrimestre', 'quadrimestri'], sem: ['semestre', 'semestri'], ann: ['anno', 'anni'] };

function creaPeriodi(oggi) {
  const dire = (data) => `${giornoDi(data)}${giornoDi(data) === 1 ? '°' : ''} ${nomeMese(data)}${data.slice(0, 4) === oggi.slice(0, 4) ? '' : ` ${data.slice(0, 4)}`}`;

  const mese = (data, perNome = false) => {
    const da = inizioMese(data);
    const nome = perNome ? null : da === inizioMese(oggi) ? 'questo mese' : da === avanza(oggi, 1, -1) ? 'il mese scorso'
      : null;
    const esteso = `${/^a/.test(nomeMese(da)) ? 'ad' : 'a'} ${nomeMese(da)}${da.slice(0, 4) === oggi.slice(0, 4) ? '' : ` ${da.slice(0, 4)}`}`;
    return { tipo: 'mese', da, a: fineMese(da), nome: nome ?? esteso };
  };
  const anno = (a) => ({
    tipo: 'anno', da: `${a}-01-01`, a: `${a}-12-31`,
    nome: a === Number(oggi.slice(0, 4)) ? "quest'anno" : a === Number(oggi.slice(0, 4)) - 1 ? "l'anno scorso" : `nel ${a}`,
  });
  const settimana = (data) => {
    const da = lunedi(data);
    const questa = lunedi(oggi);
    return {
      tipo: 'settimana', da, a: giorniDopo(da, 6),
      nome: da === questa ? 'questa settimana' : da === giorniDopo(questa, -7) ? 'la settimana scorsa' : `nella settimana del ${dire(da)}`,
    };
  };
  const giorno = (data) => ({
    tipo: 'giorno', da: data, a: data,
    nome: data === oggi ? 'oggi' : data === giorniDopo(oggi, -1) ? 'ieri' : data === giorniDopo(oggi, 1) ? 'domani' : `il ${dire(data)}`,
  });
  const tratto = (da, a) => (da <= a ? { tipo: 'tratto', da, a, nome: `dal ${dire(da)} ${a === oggi ? 'a oggi' : `al ${dire(a)}`}` } : null);

  // Senza anno si intende l'ultima volta che quel mese è arrivato, o la prossima se si parla di futuro.
  function data(g, nome, a, { futuro = false, fine = false } = {}) {
    const m = MESI.indexOf(nome) + 1;
    let anno = Number(a ?? oggi.slice(0, 4));
    const giornoMese = g === 'primo' ? 1 : g ? Number(g) : null;
    const componi = () => {
      const primo = `${anno}-${String(m).padStart(2, '0')}-01`;
      if (giornoMese === null) return fine ? fineMese(primo) : primo;
      const esatta = avanza(primo, giornoMese, 0);
      return giornoMese >= 1 && giornoDi(esatta) === giornoMese ? esatta : null; // 31 aprile
    };
    let esito = componi();
    if (esito && !a && !futuro && (giornoMese === null ? inizioMese(esito) : esito) > oggi) { anno--; esito = componi(); }
    if (esito && !a && futuro && esito < oggi) { anno++; esito = componi(); }
    return esito;
  }

  const indietro = (n, unita) => {
    const u = unita.slice(0, 3);
    if (u === 'gio') return giorniDopo(oggi, -n + 1);
    if (u === 'set') return giorniDopo(oggi, -7 * n + 1);
    return giorniDopo(avanza(oggi, giornoDi(oggi), -n * MESI_UNITA[u]), 1);
  };
  const avanti = (n, unita) => {
    const u = unita.slice(0, 3);
    if (u === 'gio') return giorniDopo(oggi, n);
    if (u === 'set') return giorniDopo(oggi, 7 * n);
    return avanza(oggi, giornoDi(oggi), n * MESI_UNITA[u]);
  };
  // "ultimi mesi" senza numero vale tre.
  const quantita = (n, unita) => {
    const v = n ? intero(n) : PLURALE.test(unita) ? 3 : 1;
    return v >= 1 && v <= 999 ? v : null;
  };
  const ultimi = (n, unita) => {
    const v = quantita(n, unita);
    if (!v) return null;
    const da = indietro(v, unita);
    const [uno, tanti] = NOMI_UNITA[unita.slice(0, 3)];
    const f = unita.startsWith('sett');
    const nome = v === 1 ? `${f ? "nell'ultima" : "nell'ultimo"} ${uno}` : `${f ? 'nelle ultime' : 'negli ultimi'} ${v} ${tanti}`;
    return { tipo: 'ultimi', da, a: oggi, nome: `${nome}, dal ${dire(da)} a oggi,` };
  };
  const prossimi = (n, unita) => {
    const v = quantita(n, unita);
    if (!v) return null;
    const a = avanti(v, unita);
    return { tipo: 'futuro', da: oggi, a, nome: `da oggi al ${dire(a)}` };
  };
  const calendario = (unita, passo) => {
    const u = unita.slice(0, 3);
    if (u === 'gio') return passo ? null : giorno(oggi);
    if (u === 'set') return settimana(giorniDopo(oggi, 7 * passo));
    if (u === 'mes') return mese(avanza(oggi, 1, passo));
    return u === 'ann' ? anno(Number(oggi.slice(0, 4)) + passo) : null;
  };
  const passato = '(?:scors[oaie]|passat[oaie]|precedent[ei])';

  const MODELLI = [
    ['(?:da|dal|tra|fra|dall)(?: il)? (\\d{1,2}|primo) (?:al|e il|e) (\\d{1,2}) ' + MESE + '(?: (?:del )?(20\\d\\d))?',
      ([, g1, g2, m, a]) => { const x = data(g1, m, a); const y = data(g2, m, a ?? x?.slice(0, 4)); return x && y && tratto(x, y); }],
    [`(?:da|dal|dall|tra|fra)(?: il)? ${DATA} (?:a|ad|al|e|fino a|fino ad|fino al)(?: il)? ${DATA}`,
      ([, g1, m1, a1, g2, m2, a2]) => {
        const y = data(g2, m2, a2, { fine: true });
        let x = y && data(g1, m1, a1 ?? y.slice(0, 4));
        if (x > y && !a1) x = data(g1, m1, String(Number(y.slice(0, 4)) - 1)); // da novembre a febbraio
        return x && y && tratto(x, y);
      }],
    [`entro(?: il| la)?(?: fine)?(?: di)? ${DATA}`, ([, g, m, a]) => { const y = data(g, m, a, { futuro: true, fine: true }); return y && y >= oggi ? { ...tratto(oggi, y), tipo: 'futuro', nome: `da oggi al ${dire(y)}` } : null; }],
    ['entro(?: la)? fine (?:del |dell |di )?(?:quest[oa]? )?(mese|anno)', ([, u]) => ({ tipo: 'futuro', da: oggi, a: calendario(u, 0).a, nome: `da oggi al ${dire(calendario(u, 0).a)}` })],
    ['(?:da|dall)(?: l)? inizio (?:del |dell |di )?(?:quest[oa]? )?(mese|anno)', ([, u]) => ({ ...calendario(u, 0) })],
    [`(?:da|dal|dall)(?: il)? ${DATA}(?: (?:a|ad|fino a|fino ad) (?:oggi|ora|adesso))?`, ([, g, m, a]) => { const x = data(g, m, a); return x && tratto(x, oggi); }],
    ['dal (20\\d\\d)', ([, a]) => tratto(`${a}-01-01`, oggi)],
    [DATA, ([, g, m, a]) => { const x = data(g, m, a); return x && (g ? giorno(x) : mese(x, true)); }],
    ['(?:nel|del|anno|il) (20\\d\\d)', ([, a]) => anno(Number(a))],
    [`ultim[oaie] (?:(\\w+) )?${UNITA}`, ([, n, u]) => ultimi(n, u)],
    [`(?:scors[ie]|passat[ie]) (?:(\\w+) )?${UNITA}`, ([, n, u]) => ultimi(n, u)],
    [`${UNITA} ${passato}`, ([, u]) => (PLURALE.test(u) ? ultimi(null, u) : calendario(u, -1))],
    [`(?:scors[oa]|passat[oa]) ${UNITA}`, ([, u]) => calendario(u, -1)],
    [`(\\w+) ${UNITA} fa`, ([, n, u]) => {
      const v = intero(n);
      if (!v) return null;
      return u.startsWith('gio') ? giorno(giorniDopo(oggi, -v)) : calendario(u, -v);
    }],
    [`(?:quest[oa]?|in quest[oa]?|stess[oa]) ${UNITA}(?: (?:corrente|in corso))?`, ([, u]) => (PLURALE.test(u) ? null : calendario(u, 0))],
    [`${UNITA} (?:corrente|in corso)`, ([, u]) => calendario(u, 0)],
    [`prossim[oa] ${UNITA}`, ([, u]) => ({ ...(calendario(u, 1) ?? prossimi(null, u)), nome: `${u.startsWith('sett') ? 'la prossima' : 'il prossimo'} ${u}` })],
    [`${UNITA} prossim[oa]`, ([, u]) => ({ ...(calendario(u, 1) ?? prossimi(null, u)), nome: `${u.startsWith('sett') ? 'la prossima' : 'il prossimo'} ${u}` })],
    [`prossim[ie] (?:(\\w+) )?${UNITA}`, ([, n, u]) => prossimi(n, u)],
    [`(?:entro|tra|fra) (\\w+) ${UNITA}`, ([, n, u]) => prossimi(n, u)],
    ['(?:l )?altro ieri|avantieri|ieri l altro', () => giorno(giorniDopo(oggi, -2))],
    ['ieri(?: sera| mattina)?', () => giorno(giorniDopo(oggi, -1))],
    ['oggi|stamattina|stasera', () => giorno(oggi)],
    ['domani', () => giorno(giorniDopo(oggi, 1))],
  ].map(([modello, crea]) => [new RegExp(`\\b(?:${modello})\\b`), crea]);

  // Ogni periodo trovato viene coperto con barre, così le posizioni nella frase restano giuste.
  function cerca(testo) {
    const trovati = [];
    for (const [modello, crea] of MODELLI) {
      for (let m; (m = modello.exec(testo));) {
        const periodo = crea(m);
        if (!periodo) break;
        trovati.push({ ...periodo, posto: m.index });
        testo = testo.slice(0, m.index) + '|'.repeat(m[0].length) + testo.slice(m.index + m[0].length);
      }
    }
    return { periodi: trovati.sort((a, b) => a.posto - b.posto), resto: testo };
  }
  return { cerca, dire, mese, calendario, tratto };
}

// ---------- Soggetto della domanda ----------

const PAGAMENTI = [
  ['Carta', ' con carta', /\b(?:(?:con|tramite|su|in) (?:(?:la|una|mia) )*carta(?! (?:da|igienica|forno|regalo|assorbente))(?: di (?:credito|debito))?|(?:(?:con|col|tramite) )?(?:il )?(?:bancomat|postepay|pos))\b/],
  ['Contanti', ' in contanti', /\b(?:(?:in|con|coi) )?(?:i )?contant[ei]\b/],
  ['Bonifico', ' con bonifico', /\b(?:(?:con|tramite) )?(?:un )?bonific[oi]\b/],
  ['Addebito', ' con addebito', /\b(?:(?:con|in) )?(?:l )?addebit[oi](?: (?:automatic[oi]|dirett[oi]|in conto))?\b/],
];

// Tipi di bolletta: parole nella domanda, parole nella descrizione salvata, come si dicono.
const TIPI = [
  [/^(?:luce|corrente|elettric\w*|energia)$/, /\b(?:luce|corrente|elettric|energia)/, 'luce'],
  [/^(?:gas|metano)$/, /\b(?:gas|metano)\b/, 'gas'],
  [/^(?:acqua|idric\w*)$/, /\b(?:acqua|idric)/, 'acqua'],
  [/^(?:rifiuti|tari|spazzatura|immondizia)$/, /\b(?:rifiuti|tari)\b/, 'rifiuti'],
  [/^(?:telefon\w*|internet|fibra|adsl|wifi|cellulare)$/, /\b(?:telefon|internet|fibra|adsl|wifi|cellulare)/, 'telefono e internet'],
];
const CATEGORIE_BOLLETTE = ['Bollette', 'Abbonamenti'];

const ALIMENTARI = ['Frutta e verdura', 'Carne e pesce', 'Latticini e uova', 'Pane, pasta e cereali', 'Dispensa', 'Dolci e snack', 'Surgelati', 'Bevande'];
const PAROLE_CATEGORIE = [
  [/^(?:alimentar[ei]|cibo|mangiare)$/, ALIMENTARI, 'alimentari'],
  [/^(?:frutta|verdur[ae])$/, ['Frutta e verdura']],
  [/^(?:carne|pesce)$/, ['Carne e pesce']],
  [/^latticini$/, ['Latticini e uova']],
  [/^(?:cereali)$/, ['Pane, pasta e cereali']],
  [/^dispensa$/, ['Dispensa']],
  [/^(?:dolci|snack|merend[ae])$/, ['Dolci e snack']],
  [/^surgelati$/, ['Surgelati']],
  [/^bevande$/, ['Bevande']],
  [/^(?:puliz[ia]\w*)$/, ['Casa e pulizia']],
  [/^(?:igiene|salute)$/, ['Igiene e salute']],
  [/^animali$/, ['Animali']],
  [/^(?:ristorant[ei]|bar|fuori)$/, ['Ristoranti e bar']],
  [/^trasport[oi]$/, ['Trasporti']],
  [/^(?:affitt[oi]|mutu[oi])$/, ['Affitto e mutuo']],
  [/^abbonament[oi]$/, ['Abbonamenti']],
  [/^(?:assicurazion[ei]|tass[ae])$/, ['Assicurazioni e tasse']],
  [/^(?:abbigliamento|vestiti)$/, ['Abbigliamento']],
];

const DAVANTI_A_NEGOZIO = new Set(['da', 'dal', 'dallo', 'dalla', 'dall', 'al', 'allo', 'alla', 'all', 'in', 'presso']);
const VUOTE = new Set(`a ad al allo alla all ai agli alle da dal dallo dalla dall dai dagli dalle di del dello della dell dei degli delle in nel nello
  nella nell nei negli nelle con col coi su sul sulla sui per tra fra il lo la l i gli le un uno una e ed o od che chi cosa cos come quale quali qual
  dove quando quanto quanti quanta quante perche se non si mi ci ce c ne me mia mio mie miei noi nostro nostra io tu ti
  ho hai ha abbiamo hanno e era sono siamo stato stata stati state stavo esiste
  speso spesa spese spendo spendiamo spendere spendevo pagato pagata pagati pagate pago paghiamo pagare pagamento pagamenti pagai devo dobbiamo deve
  dovrei comprato comprata comprati comprate compro compriamo comprare acquisto acquisti acquistato preso presa fatto fatta fatte fatti andato andata andati
  costa costano costato costata costava costo costi prezzo prezzi
  somma sommare sommami totale totali tutto tutta tutti tutte complessivo complessivamente sempre assoluto finora ora adesso gia ancora circa
  importo importi soldi euro uscite uscita conto conti scontrino scontrini negozio negozi categoria categorie supermercato supermercati
  volta volte media medio medi mediamente mese mensile mensili mensilmente anno annuale settimana settimanale giorno ogni
  ultimo ultima ultimi ultime recente recenti prossimo prossima prossimi prossime
  piu meno maggiore maggiori massima massimo minimo minima alta alto altre cara caro grande grossa grosso costosa costoso bassa basso piccola economica
  confronta confronto confrontami rispetto differenza stesso stessa periodo classifica principali principale
  contratto contratti disdetta disdire scade scadono scadenza scadenze scaduta scaduto scadute scaduti scadra scaduti arriva arrivano rinnovo rinnova finisce finiscono
  rata rate fissa fisse fisso fissi ricorrente ricorrenti sospeso arretrate arretrati
  consumo consumi consumato consumata consumiamo kwh kilowattora chilowattora smc metri cubi mc
  elenca elenco elencami mostra mostrami dimmi dammi fammi vedere sapere vorrei voglio puoi quante lista registrato registrata registrate
  chiedi chiedere alle ok ciao grazie favore piacere oppure invece risultano risulta sta stanno vado andiamo vai incide spendi`.split(/\s+/));

const categoriaDi = (p) => PAROLE_CATEGORIE.find(([modello]) => modello.test(p));
const tipoDi = (p) => TIPI.find(([modello]) => modello.test(p));

// Il più lungo gruppo di parole che è un negozio conosciuto: { da, a, corrisponde, nome }.
function trovaNegozio(pezzi, spese) {
  const usati = [...new Set(spese.map((s) => s.negozio))];
  const nomi = [...usati, ...NEGOZI].map((nome) => ({ nome, parole: parole(nome) })).filter((n) => n.parole.length);
  for (let quante = pezzi.length; quante > 0; quante--) {
    for (let i = 0; i + quante <= pezzi.length; i++) {
      const gruppo = pezzi.slice(i, i + quante).map((p) => p.parola);
      if (quante === 1 && (categoriaDi(gruppo[0]) || tipoDi(gruppo[0]))) continue;
      const dentro = (n) => n.some((_, k) => gruppo.every((p, j) => p === n[k + j]));
      const trovati = nomi.filter((n) => dentro(n.parole));
      if (!trovati.length) continue;
      const preciso = trovati.some((n) => n.parole.length === quante);
      const articolo = spese.some((s) => s.articoli.some((a) => a.categoria !== 'Bollette' && contiene(a.descrizione, gruppo)));
      if (!preciso && articolo && !DAVANTI_A_NEGOZIO.has(pezzi[i].prima)) continue;
      const nelleSpese = usati.filter((n) => dentro(parole(n)));
      return {
        da: i, a: i + quante,
        corrisponde: (nome) => dentro(parole(nome)),
        nome: nelleSpese.length === 1 ? nelleSpese[0] : (trovati.find((n) => n.parole.length === quante)?.nome ?? gruppo.map(maiuscola).join(' ')),
      };
    }
  }
  return null;
}

function trovaSoggetto(testo, spese) {
  const tutte = testo.split(/[ |]+/).filter(Boolean);
  let pezzi = tutte.map((parola, i) => ({ parola, prima: tutte[i - 1] })).filter((p) => !VUOTE.has(p.parola));
  const bolletta = pezzi.some((p) => /^(?:bollett[ae]|utenz[ae])$/.test(p.parola));
  pezzi = pezzi.filter((p) => !/^(?:bollett[ae]|utenz[ae])$/.test(p.parola));
  const dette = pezzi.map((p) => p.parola);

  const negozio = trovaNegozio(pezzi, spese);
  if (negozio) pezzi.splice(negozio.da, negozio.a - negozio.da);

  let tipo = null;
  const conTipo = pezzi.find((p) => tipoDi(p.parola));
  if (conTipo) {
    const candidato = tipoDi(conTipo.parola);
    // "acqua" senza "bolletta" di solito è quella in bottiglia: vale la bolletta solo se non è mai stata comprata.
    const bottiglia = candidato[2] === 'acqua' && !bolletta
      && spese.some((s) => s.articoli.some((a) => !CATEGORIE_BOLLETTE.includes(a.categoria) && contiene(a.descrizione, ['acqua'])));
    if (!bottiglia) {
      tipo = candidato;
      pezzi = pezzi.filter((p) => tipoDi(p.parola) !== candidato);
    }
  }
  const conCategoria = !tipo && (pezzi.find((p) => p.parola === 'fuori') ?? pezzi.find((p) => categoriaDi(p.parola)));
  let categoria = conCategoria ? categoriaDi(conCategoria.parola) : null;
  let altre = pezzi.map((p) => p.parola);
  if (categoria) {
    const senza = altre.filter((p) => categoriaDi(p) !== categoria && !(categoria[1][0] === 'Ristoranti e bar' && p === 'mangiare'));
    const ce = (cat, cercate) => spese.some((s) => s.articoli.some((a) => cat.includes(a.categoria) && (contiene(a.descrizione, cercate) || contiene(s.negozio, cercate))));
    // "abbonamento palestra" registrato in un'altra categoria: valgono le parole, non la categoria.
    const comeParole = () => spese.some((s) => contiene(s.negozio, altre) || s.articoli.some((a) => contiene(a.descrizione, altre)));
    if (ce(categoria[1], senza) || !comeParole()) altre = senza;
    else categoria = null;
  }

  // Importo della spesa che riguarda il soggetto; null se non c'entra.
  const categorie = tipo ? CATEGORIE_BOLLETTE : categoria ? categoria[1] : bolletta ? ['Bollette'] : null;
  function voce(s) {
    if (negozio && !negozio.corrisponde(s.negozio)) return null;
    if (!categorie && !altre.length) return { spesa: s, importo: s.totale, articoli: s.articoli };
    const adatti = s.articoli.filter((a) => (!categorie || categorie.includes(a.categoria)) && (!tipo || tipo[1].test(semplice(a.descrizione))));
    let articoli = adatti.filter((a) => contiene(a.descrizione, altre));
    if (!articoli.length && altre.length && contiene(s.negozio, altre)) {
      if (!categorie) return { spesa: s, importo: s.totale, articoli: s.articoli };
      articoli = adatti;
    }
    return articoli.length ? { spesa: s, importo: articoli.reduce((t, a) => t + a.prezzo, 0), articoli } : null;
  }

  const etichetta = [
    tipo ? ` in bollette ${{ luce: 'della luce', gas: 'del gas', acqua: "dell'acqua", rifiuti: 'dei rifiuti' }[tipo[2]] ?? `di ${tipo[2]}`}`
      : categoria ? ` in ${categoria[2] ?? categoria[1][0]}` : bolletta ? ' in bollette' : '',
    altre.length ? ` per ${altre.join(' ')}` : '',
    negozio ? ` da ${negozio.nome}` : '',
  ].join('');

  // Contratti e spese fisse hanno solo un nome: devono esserci tutte le parole dette.
  const nomeAdatto = (nome) => dette.every((p) => contiene(nome, [p]) || tipoDi(p)?.[1].test(semplice(nome)));
  return {
    vuoto: !etichetta, etichetta, voce, nomeAdatto, tipo, bolletta,
    soloArticolo: altre.length > 0 && !tipo && !bolletta, soloNegozio: Boolean(negozio) && !categorie && !altre.length,
    detto: dette.join(' ') || (bolletta ? 'bollette' : ''),
  };
}

// ---------- Risposte ----------

/**
 * dati: { spese: [{ negozio, data, totale, scadenza, pagata, consumo, pagamento, articoli }], fisse, contratti }
 * Restituisce { capita, risposta }.
 */
export function rispondi(domanda, dati, oggi) {
  const { cerca, dire, mese, calendario, tratto } = creaPeriodi(oggi);
  const { fisse, contratti } = dati;
  const spese = [...dati.spese].sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : b.id - a.id)); // dalla più recente
  const si = (risposta) => ({ capita: true, risposta: maiuscola(risposta.replace(/,\./g, '.')) });

  const { periodi, resto: senzaPeriodi } = cerca(pulisci(domanda));
  let testo = senzaPeriodi;
  let modo = null;
  for (const [nome, etichetta, modello] of PAGAMENTI) {
    if (modello.test(testo) && !modo) {
      modo = { nome, etichetta };
      testo = testo.replace(modello, '|');
    }
  }
  const dice = (modello) => modello.test(testo);
  const soggetto = trovaSoggetto(testo, spese);
  const di = soggetto.etichetta + (modo?.etichetta ?? '');
  const periodo = periodi[0] ?? null;

  const adatte = spese.filter((s) => !modo || s.pagamento === modo.nome).map(soggetto.voce).filter(Boolean);
  const nel = (p, righe = adatte) => (p ? righe.filter((r) => r.spesa.data >= p.da && r.spesa.data <= p.a) : righe);
  const prima = spese.at(-1)?.data;
  const sempre = { da: '0000-01-01', a: '9999-12-31', nome: prima ? `in tutto, dal ${dire(prima)},` : 'in tutto' };
  const frase = (r) => `${dire(r.spesa.data)}, ${r.spesa.negozio}, ${euro(r.importo)}`;
  const tra = (data) => {
    const g = distanza(oggi, data);
    if (g === 0) return 'oggi';
    if (g === 1) return 'domani';
    return g > 0 ? `il ${dire(data)}, tra ${g} giorni` : `il ${dire(data)}, ${quanti(-g, 'giorno', 'giorni')} fa`;
  };
  const niente = (p) => {
    if (!spese.length) return si('non ci sono ancora spese registrate.');
    if (!adatte.length) return si(`non trovo spese${di}.`);
    return si(`${p.nome} non trovo spese${di}. L'ultima è del ${frase(adatte[0])}.`);
  };

  // ---- Scadenze, contratti e bollette da pagare
  const daPagare = spese.filter((s) => !s.pagata)
    .filter((s) => soggetto.vuoto || soggetto.voce(s))
    .sort((a, b) => ((a.scadenza ?? '9') < (b.scadenza ?? '9') ? -1 : 1));
  const suoi = contratti.filter((c) => soggetto.nomeAdatto(c.nome)).sort((a, b) => (a.scadenza < b.scadenza ? -1 : 1));
  const fisseAttive = fisse.filter((f) => !f.fine || f.prossima <= f.fine);
  const sueFisse = fisseAttive.filter((f) => soggetto.nomeAdatto(f.nome) || (soggetto.detto && soggetto.voce({
    negozio: f.nome, articoli: [{ descrizione: f.nome, categoria: f.categoria, prezzo: f.importo }], totale: f.importo,
  }))).sort((a, b) => (a.prossima < b.prossima ? -1 : 1));

  const diBolletta = (s) => `${s.negozio}, ${euro(s.totale)}, ${!s.scadenza ? 'senza scadenza' : s.scadenza < oggi ? `scaduta ${tra(s.scadenza)}` : `scade ${tra(s.scadenza)}`}`;
  const diContratto = (c) => `il contratto ${c.nome} ${c.scadenza < oggi ? 'è scaduto' : 'scade'} ${tra(c.scadenza)}${c.note ? `. Nota: ${c.note.replace(/\.$/, '')}` : ''}`;
  const elencaDaPagare = (righe) => {
    const totale = righe.reduce((t, s) => t + s.totale, 0);
    return righe.length === 1 ? `da pagare: ${diBolletta(righe[0])}.`
      : `da pagare: ${righe.length} bollette o spese, ${euro(totale)}. ${righe.slice(0, 5).map(diBolletta).map(maiuscola).join('. ')}${righe.length > 5 ? `. E altre ${righe.length - 5}` : ''}.`;
  };

  if (dice(/\bcontratt|\bdisd/)) {
    if (!contratti.length) return si('non ci sono contratti registrati. Si aggiungono nella scheda Contratti.');
    if (!suoi.length) return si(`non trovo un contratto per ${soggetto.detto}.`);
    const scelti = periodo ? suoi.filter((c) => c.scadenza >= periodo.da && c.scadenza <= periodo.a) : suoi;
    if (!scelti.length) return si(`${periodo.nome} non scade nessun contratto${soggetto.detto ? ` per ${soggetto.detto}` : ''}.`);
    const futuri = !periodo && !soggetto.detto ? scelti.filter((c) => c.scadenza >= oggi) : scelti;
    return si(`${(futuri.length ? futuri : scelti).slice(0, 5).map(diContratto).map(maiuscola).join('. ')}.`);
  }

  if (dice(/\bspes[ae] fiss|\bfiss[ei]\b|\bricorrent/)) {
    if (!sueFisse.length) return si('non trovo spese fisse attive.');
    const alMese = Math.round(sueFisse.reduce((t, f) => t + f.importo / f.ogni_mesi, 0));
    const elenco = sueFisse.slice(0, 6).map((f) => `${f.nome} ${euro(f.importo)}, prossima ${tra(f.prossima)}`);
    return si(`le spese fisse pesano ${euro(alMese)} al mese. ${elenco.join('. ')}${sueFisse.length > 6 ? `. E altre ${sueFisse.length - 6}` : ''}.`);
  }

  if (dice(/\bscad|\bquando (?:devo pagare|dobbiamo pagare|pago|paghiamo|si paga|arriva|finisce|si rinnova)|\bprossim[ao]\b/)) {
    const entro = periodo?.a ?? null;
    const bollette = daPagare.filter((s) => !entro || (s.scadenza && s.scadenza <= entro));
    if (dice(/\bscadut/)) {
      const scadute = daPagare.filter((s) => s.scadenza && s.scadenza < oggi);
      return si(scadute.length ? elencaDaPagare(scadute) : `non risultano pagamenti scaduti${di}.`);
    }
    if (!soggetto.vuoto) {
      const righe = [...bollette.map(diBolletta), ...(soggetto.bolletta ? [] : suoi.filter((c) => !entro || c.scadenza <= entro).map(diContratto))];
      if (!righe.length) {
        for (const f of sueFisse) righe.push(`${f.nome}: prossimo pagamento ${tra(f.prossima)}, ${euro(f.importo)}${f.fine ? `. Finisce il ${dire(f.fine)}` : ''}`);
      }
      if (righe.length) return si(`${righe.slice(0, 5).map(maiuscola).join('. ')}.`);
      return si(`non trovo scadenze per ${soggetto.detto}.`);
    }
    const limite = entro ?? giorniDopo(oggi, 30);
    const righe = [
      ...daPagare.filter((s) => s.scadenza && s.scadenza <= limite).map((s) => [s.scadenza, diBolletta(s)]),
      ...contratti.filter((c) => c.scadenza >= oggi && c.scadenza <= limite).map((c) => [c.scadenza, diContratto(c)]),
      ...fisseAttive.filter((f) => f.prossima <= limite).map((f) => [f.prossima, `${f.nome}, ${euro(f.importo)}, si paga ${tra(f.prossima)}`]),
    ].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (!righe.length) return si(`fino al ${dire(limite)} non ci sono scadenze.`);
    return si(`fino al ${dire(limite)}: ${quanti(righe.length, 'scadenza', 'scadenze')}. ${righe.slice(0, 6).map((r) => maiuscola(r[1])).join('. ')}${righe.length > 6 ? `. E altre ${righe.length - 6}` : ''}.`);
  }

  if (dice(/\bda pagare\b|\b(?:devo|dobbiamo|resta|restano) (?:ancora )?(?:da )?pagare\b|\bnon (?:ancora )?pagat|\bnon (?:ho|abbiamo) (?:ancora )?pagato|\barretrat|\bin sospeso/)) {
    const scelte = periodo ? daPagare.filter((s) => s.scadenza && s.scadenza <= periodo.a) : daPagare;
    if (scelte.length) return si(elencaDaPagare(scelte));
    return si(`${periodo ? `${periodo.nome} ` : ''}non risulta niente da pagare${di}.`);
  }

  if (/^(?:ho|abbiamo|e stat[ao]|sono state) (?:gia )?pagat[oaie]\b/.test(testo) && !soggetto.vuoto && !dice(/\bpiu\b|\bmeno\b/)) {
    if (daPagare.length) return si(`no, è ancora ${elencaDaPagare(daPagare)}`);
    const pagate = nel(periodo).filter((r) => r.spesa.pagata);
    return si(pagate.length ? `sì, risulta pagata: ${frase(pagate[0])}.` : `${periodo ? `${periodo.nome} ` : ''}non trovo pagamenti${di}.`);
  }

  // ---- Consumi scritti nelle bollette
  if (dice(/\bconsum|\bkwh\b|\b[kc]h?ilowattora\b|\bsmc\b|\bmetri cubi\b/)) {
    const p = periodo ?? sempre;
    const chiesta = dice(/\bkwh\b|ilowattora/) ? 'kwh' : dice(/\bsmc\b/) ? 'smc' : null;
    const totali = new Map();
    let lette = 0;
    for (const r of nel(p)) {
      const m = /(\d[\d.]*(?:,\d+)?)\s*(kwh|smc|mc|m³)/i.exec(r.spesa.consumo);
      if (!m || (chiesta && m[2].toLowerCase() !== chiesta)) continue;
      lette++;
      totali.set(m[2], (totali.get(m[2]) ?? 0) + Number(m[1].replace(/\./g, '').replace(',', '.')));
    }
    if (!lette) return si(`${p.nome} non trovo consumi${di}: si leggono solo dalle bollette che li riportano.`);
    return si(`${p.nome} risultano ${inFila([...totali].map(([u, n]) => `${numero.format(n)} ${u}`))}${di}, letti da ${quanti(lette, 'bolletta', 'bollette')}.`);
  }

  // ---- Confronti
  const confronto = dice(/\bconfront|\brispetto\b|\bdifferenza\b|\bpiu o meno\b|\b(?:piu|meno) (?:del|dello|dell|della|di|che)?(?: |\|)*\|/)
    || (periodi.length > 1 && dice(/\bpiu\b|\bmeno\b/));
  if (confronto && !dice(/\bdove\b|\bcosa\b|\bqual/)) {
    let [a, b] = periodi;
    if (!b) {
      const passo = { mese: 'mese', anno: 'anno', settimana: 'settimana' }[a?.tipo ?? 'mese'];
      if (a && !passo) {
        const lunga = distanza(a.da, a.a) + 1;
        b = tratto(giorniDopo(a.da, -lunga), giorniDopo(a.da, -1));
      } else if (!a || (a.da <= oggi && a.a >= oggi)) {
        a = calendario(passo, 0);
        b = calendario(passo, -1);
      } else {
        [a, b] = [calendario(passo, 0), a];
      }
    }
    // Un periodo ancora in corso si confronta con gli stessi giorni dell'altro.
    const inCorso = a.tipo === b.tipo && a.da <= oggi && a.a > oggi && b.a < oggi;
    const fino = !inCorso ? b.a
      : a.tipo === 'mese' ? avanza(b.da, giornoDi(oggi), 0)
      : a.tipo === 'anno' ? avanza(`${b.da.slice(0, 4)}${oggi.slice(4, 7)}-01`, giornoDi(oggi), 0)
      : giorniDopo(b.da, distanza(a.da, oggi));
    const qui = somma(nel({ da: a.da, a: inCorso ? oggi : a.a }));
    const la = somma(nel({ da: b.da, a: fino }));
    const scarto = qui - la;
    const esito = !scarto ? 'stessa cifra' : `${euro(Math.abs(scarto))} in ${scarto > 0 ? 'più' : 'meno'}${la > 0 ? `, circa il ${numero.format(Math.round(Math.abs(scarto) / la * 1000) / 10)} per cento` : ''}`;
    const intero = inCorso && fino < b.a ? ` ${maiuscola(b.nome)}, per intero: ${euro(somma(nel(b)))}.` : '';
    return si(`${a.nome} hai speso ${euro(qui)}${di}. ${maiuscola(b.nome)}${inCorso && fino < b.a ? ', negli stessi giorni,' : ''} ${euro(la)}: ${esito}.${intero}`);
  }

  // ---- Prezzo di un articolo
  if (dice(/\bcost(?:a|ano|ava|o|i)\b|\bprezz/) && soggetto.soloArticolo) {
    const p = periodo ?? sempre;
    const acquisti = nel(p).flatMap((r) => r.articoli.filter((x) => x.prezzo > 0).map((x) => ({ ...x, spesa: r.spesa })));
    if (!acquisti.length) return niente(p);
    const [ultimo] = acquisti;
    const minimo = acquisti.reduce((m, x) => (x.prezzo < m.prezzo ? x : m));
    const dove = (x) => `${euro(x.prezzo)} da ${x.spesa.negozio} il ${dire(x.spesa.data)}`;
    const base = `${ultimo.descrizione}: ultimo prezzo ${dove(ultimo)}.`;
    return si(minimo.prezzo < ultimo.prezzo ? `${base} Il più basso: ${minimo.descrizione}, ${dove(minimo)}.` : `${base}${acquisti.length > 1 ? ' È anche il più basso trovato.' : ''}`);
  }

  // ---- Spesa più alta o più bassa
  const alta = dice(/\bpiu (?:alt|car|gross|costos|grand)|\bmassim|\bmaggior/);
  if (alta || dice(/\bpiu (?:bass|piccol|economic)|\bminim/)) {
    const p = periodo ?? sempre;
    const righe = nel(p).filter((r) => r.importo > 0);
    if (!righe.length) return niente(p);
    const scelta = righe.reduce((m, r) => ((alta ? r.importo > m.importo : r.importo < m.importo) ? r : m));
    return si(`${p.nome} la spesa più ${alta ? 'alta' : 'bassa'}${di} è: ${frase(scelta)}.`);
  }

  // ---- Classifiche
  if (dice(/\bdi piu\b|\bclassifica\b|\bprincipal/)) {
    const p = periodo ?? sempre;
    const righe = nel(p);
    if (!righe.length) return niente(p);
    const perNegozio = dice(/\bdove\b|\bnegoz|\bsupermercat|\bda chi\b/) || !soggetto.vuoto;
    const totali = new Map();
    const aggiungi = (nome, cent) => totali.set(nome, (totali.get(nome) ?? 0) + cent);
    for (const r of righe) {
      if (perNegozio) aggiungi(r.spesa.negozio, r.importo);
      else {
        for (const x of r.articoli) aggiungi(x.categoria, x.prezzo);
        const scarto = r.importo - r.articoli.reduce((t, x) => t + x.prezzo, 0);
        if (scarto) aggiungi('Non assegnato', scarto);
      }
    }
    const primi = [...totali].sort((x, y) => y[1] - x[1]).slice(0, 3);
    return si(`${p.nome} hai speso di più${di} ${perNegozio ? 'da' : 'in'}: ${primi.map(([nome, cent]) => `${nome}, ${euro(cent)}`).join('; ')}.`);
  }

  // ---- Medie: "al mese" si calcola sui mesi interi già passati
  const presente = dice(/\b(?:spendo|spendiamo|pago|paghiamo|compro)\b/);
  if (dice(/\bmedi[ao]?\b|\bmediamente\b|\bal mese\b|\bogni mese\b|\bmensil/) || (presente && !periodo)) {
    if (presente && !dice(/\bmedi/) && sueFisse.length && !soggetto.vuoto && !periodo) {
      return si(`${sueFisse.map((f) => `${f.nome}: ${euro(f.importo)} ${f.ogni_mesi === 1 ? 'al mese' : f.ogni_mesi === 12 ? "all'anno" : `ogni ${f.ogni_mesi} mesi`}, prossimo pagamento ${tra(f.prossima)}`).join('. ')}.`);
    }
    if (dice(/\b(?:a|per|ogni) (?:volta|spesa|scontrino|bolletta)\b|\b(?:spesa|scontrino) medi[ao]\b/) && !dice(/\bmese\b|\bmensil/)) {
      const p = periodo ?? sempre;
      const righe = nel(p);
      if (!righe.length) return niente(p);
      return si(`${p.nome} la media${di} è ${euro(Math.round(somma(righe) / righe.length))} per volta, su ${quanti(righe.length, 'spesa', 'spese')}.`);
    }
    if (!adatte.length) return niente(sempre);
    // Si parte dal primo mese registrato: i mesi senza dati abbasserebbero la media.
    let da = periodo ? inizioMese(periodo.da) : avanza(oggi, 1, -12);
    if (da < inizioMese(prima)) da = inizioMese(prima);
    let a = periodo && periodo.a < inizioMese(oggi) ? fineMese(periodo.a) : giorniDopo(inizioMese(oggi), -1);
    const soloQuesto = a < da;
    if (soloQuesto) { da = inizioMese(oggi); a = oggi; }
    const mesi = (Number(a.slice(0, 4)) - Number(da.slice(0, 4))) * 12 + Number(a.slice(5, 7)) - Number(da.slice(5, 7)) + 1;
    const totale = somma(nel({ da, a }));
    if (soloQuesto) return si(`manca ancora un mese intero per fare la media. Questo mese, finora, ${euro(totale)}${di}.`);
    const quali = mesi === 1 ? `sul solo mese di ${nomeMese(da)} ${da.slice(0, 4)}` : `su ${mesi} mesi interi, da ${nomeMese(da)} ${da.slice(0, 4)} a ${nomeMese(a)} ${a.slice(0, 4)}`;
    return si(`in media ${euro(Math.round(totale / mesi))} al mese${di}, ${quali}.`);
  }

  // ---- Conteggi, ultima volta, elenchi
  if (dice(/\bquant[ei] (?:volt|spes|scontrin|bollett|acquist)/)) {
    const p = periodo ?? sempre;
    const righe = nel(p);
    if (!righe.length) return niente(p);
    return si(`${p.nome} trovo ${quanti(righe.length, 'spesa', 'spese')}${di}, in totale ${euro(somma(righe))}.`);
  }
  const comprato = dice(/\bcosa (?:ho|abbiamo) (?:comprato|preso|acquistato)/);
  if (dice(/\bultim[ao]\b|\bquando\b/) || (comprato && !periodo)) {
    const p = periodo ?? sempre;
    const [r] = nel(p);
    if (!r) return niente(p);
    const giorni = distanza(r.spesa.data, oggi);
    const cosa = comprato || soggetto.soloNegozio || soggetto.vuoto
      ? r.articoli.slice(0, 8).map((x) => x.descrizione).join(', ') : '';
    return si(`l'ultima spesa${di} è del ${frase(r)}${giorni > 1 ? `, ${giorni} giorni fa` : ''}.${cosa && cosa !== r.spesa.negozio ? ` Dentro: ${cosa}${r.articoli.length > 8 ? ` e altri ${r.articoli.length - 8}` : ''}.` : ''}`);
  }
  if (comprato) {
    const righe = nel(periodo);
    const comprati = righe.flatMap((r) => r.articoli.map((x) => x.descrizione));
    if (!righe.length) return niente(periodo);
    return si(`${periodo.nome} hai speso ${euro(somma(righe))}${di}. ${comprati.length ? `${comprati.slice(0, 12).join(', ')}${comprati.length > 12 ? ` e altri ${comprati.length - 12}` : ''}.` : ''}`.trim());
  }
  if (dice(/\belenc|\bmostra|\bquali\b|\bche spese\b|\blista\b/)) {
    const p = periodo ?? sempre;
    const righe = nel(p);
    if (!righe.length) return niente(p);
    return si(`${p.nome} ${quanti(righe.length, 'spesa', 'spese')}${di}, ${euro(somma(righe))}. ${righe.length > 5 ? 'Le ultime 5: ' : ''}${righe.slice(0, 5).map(frase).join('. ')}.`);
  }

  // ---- Somma: la domanda più comune
  if (dice(/\bquant|\bsomm|\btotal|\bspes[aeo]\b|\bpagat|\bcostat|\bbollett|\buscit/)) {
    // Senza periodo né soggetto si intende il mese in corso, come nella pagina iniziale.
    const tutto = dice(/\btutt|\bsempre\b|\bassoluto\b/);
    const p = periodo ?? (soggetto.vuoto && !modo && !tutto ? mese(oggi) : sempre);
    const righe = nel(p);
    if (!righe.length) return niente(p);
    const aperte = righe.filter((r) => !r.spesa.pagata);
    const senzaTipo = soggetto.tipo ? spese.filter((s) => s.data >= p.da && s.data <= p.a
      && s.articoli.some((x) => x.categoria === 'Bollette' && !TIPI.some(([, modello]) => modello.test(semplice(x.descrizione))))).length : 0;
    return si(`${p.nome} hai speso ${euro(somma(righe))}${di}, in ${quanti(righe.length, 'spesa', 'spese')}.`
      + (aperte.length ? ` Di questi, ${euro(somma(aperte))} sono ancora da pagare.` : '')
      + (senzaTipo ? ` Non ho contato ${quanti(senzaTipo, 'bolletta senza tipo indicato', 'bollette senza tipo indicato')}.` : ''));
  }

  return { capita: false, risposta: `Non ho capito la domanda. Prova così: ${ESEMPI[0]} Oppure: ${ESEMPI[3]}` };
}
