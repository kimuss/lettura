// Ricava i dati di una bolletta dal testo del PDF. Quello che non si trova resta null: lo completa l'utente.
const FORNITORI = [
  ['Servizio Elettrico Nazionale'], ['Enel Energia', 'enel(?: energia)?'], ['Plenitude', 'eni plenitude|plenitude|eni gas e luce'],
  ['A2A', 'a2a(?: energia)?'], ['Edison', 'edison(?: energia)?'], ['Iren', 'iren(?: mercato)?'], ['Hera', 'hera(?: comm)?'],
  ['Acea', 'acea(?: energia| ato \\d)?'], ['Sorgenia'], ['Engie'], ['E.ON', 'e\\.on(?: energia)?'], ['Illumia'],
  ['Octopus Energy'], ['NeN'], ['Pulsee'], ['Wekiwi'], ['Dolomiti Energia'], ['Alperia'], ['AGSM AIM'], ['Estra'],
  ['Duferco Energia'], ['Optima Italia'], ['Axpo'], ['VIVIgas', 'vivigas'], ['Acquedotto Pugliese'], ['Abbanoa'],
  ['Publiacqua'], ['SMAT'], ['TIM', 'tim|telecom italia'], ['Vodafone'], ['WindTre', 'wind ?tre|wind 3'], ['Fastweb'],
  ['Iliad'], ['Tiscali'], ['Sky', 'sky(?: wifi| italia)?'], ['PosteMobile', 'poste ?mobile'], ['ho. Mobile', 'ho\\. mobile'], ['Kena Mobile'],
].map(([nome, forma = nome.toLowerCase().replaceAll('.', '\\.')]) => [nome, new RegExp(`(?<![\\p{L}\\d])(?:${forma})(?![\\p{L}\\d])`, 'giu')]);

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MESE = MESI.join('|');
const GIORNO = `(?<!\\d)\\d{1,2}(?:[/.-]\\d{1,2}[/.-](?:20\\d{2}|\\d{2})(?!\\d)|°?\\s+(?:${MESE})\\s+20\\d{2})`;
const IMPORTO = '(?<![\\d.,/])[-–]?\\s?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+),\\d{2}(?![\\d%]|\\s?%)';

function dataIso(testo) {
  const m = /^(\d{1,2})(?:[/.-](\d{1,2})[/.-](\d+)|°?\s+(\p{L}+)\s+(\d+))$/u.exec(testo.trim());
  if (!m) return null;
  const mese = m[2] ? Number(m[2]) : MESI.indexOf(m[4].toLowerCase()) + 1;
  const anno = Number(m[3] ?? m[5]);
  const d = new Date(Date.UTC(anno < 100 ? 2000 + anno : anno, mese - 1, Number(m[1])));
  return d.getUTCMonth() === mese - 1 && d.getUTCDate() === Number(m[1]) ? d.toISOString().slice(0, 10) : null;
}

const centesimi = (s) => Math.round(Number(s.replace(/[.\s]/g, '').replace('–', '-').replace(',', '.')) * 100);

// Cerca il valore a destra dell'etichetta; se non c'è, nelle tre righe sotto, nella colonna più vicina.
function accanto(righe, etichette, valore, escludi) {
  for (const etichetta of etichette) {
    for (const [i, riga] of righe.entries()) {
      const m = etichetta.exec(riga);
      if (!m) continue;
      const inizio = m.index + m[0].length;
      // L'esclusione guarda solo la frase dell'etichetta, non le altre colonne della riga.
      const frase = riga.slice(0, m.index).split(/\s{2,}/).at(-1) + riga.slice(m.index).split(/\s{2,}/)[0];
      if (escludi?.test(frase)) continue;
      const aDestra = new RegExp(valore, 'iu').exec(riga.slice(inizio));
      if (aDestra) return aDestra[0];
      const centro = m.index + m[0].length / 2;
      for (const sotto of righe.slice(i + 1, i + 4)) {
        const vicini = [...sotto.matchAll(new RegExp(valore, 'giu'))]
          .map((v) => ({ testo: v[0], distanza: Math.abs(v.index + v[0].length / 2 - centro) }))
          .filter((v) => v.distanza <= 30)
          .sort((a, b) => a.distanza - b.distanza);
        if (vicini.length) return vicini[0].testo;
      }
    }
  }
  return null;
}

function trovaFornitore(testo, righe) {
  let migliore = { nome: '', volte: 0 };
  for (const [nome, forma] of FORNITORI) {
    const volte = [...testo.matchAll(forma)].length;
    if (volte > migliore.volte) migliore = { nome, volte };
  }
  if (migliore.nome) return migliore.nome;
  // Fornitore sconosciuto: il primo nome di società nella pagina.
  for (const riga of righe) {
    const societa = /(\S.*?)\s+(?:S\.?\s?p\.?\s?A|S\.?\s?r\.?\s?l)(?![\p{L}\d])/iu.exec(riga)?.[1].split(/\s{2,}/).at(-1);
    if (societa) return societa.slice(0, 100);
  }
  return '';
}

function trovaTipo(testo) {
  const quante = (forma) => [...testo.matchAll(forma)].length;
  const luce = quante(/\d\s*kWh\b/gi);
  const gas = quante(/\d\s*Smc\b/gi);
  if (luce || gas) return luce >= gas ? 'luce' : 'gas';
  const [tipo, volte] = [
    ['luce', quante(/energia elettrica/gi)],
    ['gas', quante(/gas naturale/gi)],
    ['acqua', quante(/servizio idrico|acquedotto|fognatura|depurazione/gi)],
    ['rifiuti', quante(/\bTARI\b|rifiuti/gi)],
    ['telefono', quante(/fibra|telefon|internet|\bSIM\b/gi)],
  ].sort((a, b) => b[1] - a[1])[0];
  return volte ? tipo : '';
}

function trovaPeriodo(testo) {
  const giorni = new RegExp(`(${GIORNO})\\s*(?:al|a|-|–)\\s*(${GIORNO})`, 'iu').exec(testo);
  if (giorni) return `${giorni[1]} - ${giorni[2]}`.replace(/\s+/g, ' ');
  const mesi = new RegExp(`periodo[^\\n]{0,60}?((?:${MESE})(?:\\s+20\\d{2})?\\s*(?:-|–|/|a)\\s*(?:${MESE})\\s+20\\d{2}|(?:${MESE})\\s+20\\d{2})`, 'iu').exec(testo);
  return mesi ? mesi[1].replace(/\s+/g, ' ') : '';
}

export function bollettaDaTesto(testo, oggi) {
  const righe = testo.split(/\r?\n|\f/).filter((r) => r.trim());
  const totale = accanto(righe, [
    /(?:totale|importo|quanto)\s+(?:devo\s+|totale\s+)?(?:da\s+)?pagare/i,
    /totale\s+(?:della\s+|del\s+)?(?:bolletta|fattura|documento)/i,
    /da\s+pagare/i,
    /importo\s+totale/i,
  ], IMPORTO, /rate(?:izz|\b)/i);
  const scadenza = accanto(righe, [
    /(?:pagare|pagamento|pagarla)\s+entro(?:\s+il)?/i, /data\s+(?:di\s+)?scadenza/i, /scadenza|scade\s+il/i, /entro\s+il/i,
  ], GIORNO, /offert|contratt|condizion|mercato|reclam|autolettur/i);
  const data = accanto(righe, [
    /data\s+(?:di\s+)?(?:emissione|fattura|bolletta|documento)/i, /emess[ao]\s+(?:il|in\s+data)/i, /(?:bolletta|fattura)\b.{0,60}?\bdel\b/i,
  ], GIORNO);
  const consumo = accanto(righe, [/consum[oi]\s+(?:totale|fatturat[oi]|del\s+periodo)/i, /consum[oi]/i],
    '(?<![\\d.,])\\d[\\d.]*(?:,\\d+)?\\s*(?:kWh|Smc|mc|m³)(?![\\p{L}\\d])', /annu|medi[oa]/i);

  const tipo = trovaTipo(testo);
  const cent = totale === null ? null : centesimi(totale);
  const emessa = data && dataIso(data);
  return {
    negozio: trovaFornitore(testo, righe),
    data: emessa && emessa <= oggi ? emessa : null,
    totale: cent,
    scadenza: scadenza && dataIso(scadenza),
    periodo: trovaPeriodo(testo),
    consumo: consumo?.replace(/\s+/g, ' ') ?? '',
    articoli: [{ descrizione: `Bolletta ${tipo}`.trim(), prezzo: cent, categoria: 'Bollette' }],
    righe: righe.slice(0, 400).map((r) => r.trim().replace(/\s{2,}/g, '  ')),
  };
}
