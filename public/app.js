const vista = document.getElementById('vista');
const messaggio = document.getElementById('messaggio');
const azioni = document.getElementById('azioni');
const fascia = document.getElementById('fascia');
const fileFoto = document.getElementById('file-foto');
const filePdf = document.getElementById('file-pdf');

const oggi = () => new Date().toLocaleDateString('sv-SE');

let info = null;
let annullaDettatura = null; // presente solo mentre il microfono è acceso
let meseCorrente = oggi().slice(0, 7);
let filtroPagamento = null; // null = tutti, vuoto = non indicato

// ---------- Utilità ----------

const formatoEuro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const euro = (cent) => formatoEuro.format(cent / 100);
const perCampo = (cent) => (cent == null ? '' : (cent / 100).toFixed(2).replace('.', ','));
const giornoMese = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
const dataBreve = (iso) => iso.split('-').reverse().join('/');
const nomeMese = (mese, stile = 'long') =>
  new Date(`${mese}-15T12:00:00`).toLocaleDateString('it-IT', stile === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' });

// "1.234,56", "12.5" e "12" -> centesimi; null se non è un importo.
function centesimi(testo) {
  let t = testo.replace(/[\s€]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  return /^-?\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}

// Crea un elemento; i testi passano sempre da textContent, mai da HTML.
function el(tag, attributi = {}, ...figli) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attributi)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...figli.filter((f) => f != null));
  return e;
}

// Icone disegnate con lo stesso tratto, su griglia 24.
const ICONE = {
  fotocamera: 'M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6z',
  piu: 'M12 5v14M5 12h14',
  documento: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  microfono: 'M12 3.5a2.8 2.8 0 0 0-2.8 2.8v5a2.8 2.8 0 0 0 5.6 0v-5A2.8 2.8 0 0 0 12 3.5zM5.8 11a6.2 6.2 0 0 0 12.4 0M12 17.2V21M9 21h6',
  sinistra: 'M15 5l-7 7 7 7',
  destra: 'M9 5l7 7-7 7',
  togli: 'M7 7l10 10M17 7L7 17',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  errore: 'M12 4l9 16H3zM12 10v4.5M12 17.2v.1',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 7.8v.1',
  attesa: 'M12 3a9 9 0 1 0 9 9',
  cerca: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20',
  scarica: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  cestino: 'M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
};
function icona(nome) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icona ${nome}`);
  svg.setAttribute('aria-hidden', 'true');
  const tratto = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  tratto.setAttribute('d', ICONE[nome]);
  svg.append(tratto);
  return svg;
}

// tipo: info, ok, errore, attesa
function avvisa(testo, tipo = 'info') {
  messaggio.className = tipo;
  messaggio.hidden = !testo;
  messaggio.replaceChildren(...(testo ? [icona(tipo), el('span', {}, testo)] : []));
}

// Le azioni della testata servono solo nel mese: durante una modifica farebbero perdere il lavoro.
function cambiaSchermo(nome, ...contenuto) {
  annullaDettatura?.();
  document.body.dataset.schermo = nome;
  azioni.hidden = nome !== 'mese';
  if (nome !== 'mese') fascia.replaceChildren();
  vista.replaceChildren(...contenuto);
}

async function api(percorso, metodo = 'GET', corpo) {
  const risposta = await fetch(percorso, {
    method: metodo,
    body: corpo === undefined || corpo instanceof Blob ? corpo : JSON.stringify(corpo),
  });
  const dati = await risposta.json();
  if (!risposta.ok) {
    if (risposta.status === 401 && percorso !== '/api/accedi') mostraAccesso();
    throw Object.assign(new Error(dati.errore), dati);
  }
  return dati;
}

const prova = (lavoro) => async (...argomenti) => {
  try {
    await lavoro(...argomenti);
  } catch (e) {
    avvisa(e.message, 'errore');
  }
};

// ---------- Accesso ----------

function mostraAccesso() {
  const codice = el('input', { inputMode: 'numeric', autocomplete: 'off', required: true });
  cambiaSchermo('accesso',
    el('form', {
      className: 'scheda accesso',
      onsubmit: prova(async (ev) => {
        ev.preventDefault();
        await api('/api/accedi', 'POST', { codice: codice.value });
        avvisa('');
        await avvia();
      }),
    },
    el('h2', {}, 'Accedi'),
    el('label', {}, 'Codice di accesso', codice),
    el('p', { className: 'tenue' }, 'È nel file codice.txt, nella cartella dati del programma.'),
    el('button', { className: 'primario' }, 'Entra')),
  );
  codice.focus();
}

// ---------- Mese ----------

function spostaMese(passi) {
  const [a, m] = meseCorrente.split('-').map(Number);
  meseCorrente = new Date(Date.UTC(a, m - 1 + passi, 1)).toISOString().slice(0, 7);
  return mostraMese();
}

function graficoCategorie(categorie, totale) {
  const massimo = Math.max(...categorie.map((c) => c.totale), 1);
  return el('ul', { className: 'barre' }, ...categorie.map((c) => {
    const barra = el('span', { className: 'barra' });
    barra.style.width = `${Math.max(0, (c.totale / massimo) * 100)}%`;
    return el('li', {},
      el('span', { className: 'nome' }, c.categoria),
      el('span', { className: 'pista' }, barra),
      el('span', { className: 'quota numero' }, totale > 0 ? `${Math.round((c.totale / totale) * 100)}%` : ''),
      el('span', { className: 'numero' }, euro(c.totale)));
  }));
}

function graficoMesi(mesi) {
  const massimo = Math.max(...mesi.map((m) => m.totale), 1);
  return el('ul', { className: 'colonne' }, ...mesi.map((m) => {
    const colonna = el('span', { className: 'colonna' });
    colonna.style.height = `${Math.max(0, (m.totale / massimo) * 100)}%`;
    const attuale = m.mese === meseCorrente;
    return el('li', { className: attuale ? 'attuale' : '', ariaCurrent: attuale ? 'true' : null },
      el('button', {
        type: 'button',
        title: `${nomeMese(m.mese)}: ${euro(m.totale)}`,
        onclick: prova(() => { meseCorrente = m.mese; return mostraMese(); }),
      },
      el('span', { className: 'numero' }, formatoEuro.format(Math.round(m.totale / 100)).replace(/,00/, '')),
      el('span', { className: 'spazio' }, colonna),
      el('span', {}, nomeMese(m.mese, 'short'))));
  }));
}

function rigaElenco(id, giorno, titolo, sotto, importo) {
  return el('li', {}, el('button', { type: 'button', onclick: prova(() => apri(id)) },
    el('span', { className: 'giorno' }, giorno),
    el('span', { className: 'voce' }, el('strong', {}, titolo), el('small', {}, sotto)),
    el('span', { className: 'numero' }, euro(importo))));
}

function elencoMese(r) {
  const scelti = r.scontrini.filter((s) => filtroPagamento === null || s.pagamento === filtroPagamento);
  if (!r.scontrini.length) {
    return el('div', { className: 'vuoto' },
      el('p', {}, 'Nessuna spesa in questo mese.'),
      el('p', { className: 'tenue' }, 'Leggi uno scontrino, carica una bolletta, oppure aggiungi una spesa a mano.'));
  }
  const elenco = el('ul', { className: 'elenco' }, ...scelti.map((s) => {
    const tipo = s.fissa ? 'Spesa fissa' : !s.pagata ? 'Da pagare' : `${s.articoli} ${s.articoli === 1 ? 'articolo' : 'articoli'}`;
    return rigaElenco(s.id, giornoMese(s.data), s.negozio, s.pagamento ? `${tipo}, ${s.pagamento}` : tipo, s.totale);
  }));
  if (filtroPagamento === null) return elenco;
  return el('div', {},
    el('p', { className: 'somma-filtro', role: 'status' },
      el('span', {}, `${filtroPagamento || 'Non indicato'}: ${scelti.length} ${scelti.length === 1 ? 'spesa' : 'spese'}`),
      el('strong', { className: 'numero' }, euro(scelti.reduce((t, s) => t + s.totale, 0)))),
    elenco);
}

function quandoScade(scadenza, passata = 'Scaduta') {
  if (!scadenza) return 'Senza scadenza';
  const giorni = Math.round((Date.parse(scadenza) - Date.parse(oggi())) / 86_400_000);
  if (giorni === 0) return 'Scade oggi';
  if (giorni === 1) return 'Scade domani';
  const quanti = `${Math.abs(giorni)} ${giorni === -1 ? 'giorno' : 'giorni'}`;
  return giorni > 0 ? `Scade il ${dataBreve(scadenza)}, tra ${quanti}` : `${passata} da ${quanti}, il ${dataBreve(scadenza)}`;
}

function schedaDaPagare(bollette) {
  return el('section', { className: 'scheda' },
    el('div', { className: 'titolo-elenco' }, el('h2', {}, 'Da pagare'),
      el('strong', { className: 'numero' }, euro(bollette.reduce((t, b) => t + b.totale, 0)))),
    el('ul', { className: 'elenco scadenze' }, ...bollette.map((b) =>
      el('li', { className: b.scadenza && b.scadenza < oggi() ? 'scaduta' : '' },
        el('button', { type: 'button', onclick: prova(() => apri(b.id)) },
          el('span', { className: 'voce' }, el('strong', {}, b.negozio), el('small', {}, quandoScade(b.scadenza))),
          el('span', { className: 'numero' }, euro(b.totale))),
        el('button', {
          type: 'button',
          className: 'segna',
          ariaLabel: `Segna come pagata: ${b.negozio}`,
          onclick: prova(async () => {
            await api(`/api/scontrini/${b.id}/pagata`, 'POST');
            await mostraMese();
            avvisa(`${b.negozio}: segnata come pagata.`, 'ok');
          }),
        }, icona('ok'), 'Pagata')))));
}

const FREQUENZE = { 1: 'Ogni mese', 2: 'Ogni 2 mesi', 3: 'Ogni 3 mesi', 4: 'Ogni 4 mesi', 6: 'Ogni 6 mesi', 12: 'Ogni anno' };

function schedaFisse(fisse) {
  return el('section', { className: 'scheda' },
    el('div', { className: 'titolo-elenco' }, el('h2', {}, 'Spese fisse'),
      el('button', { type: 'button', className: 'leggero', onclick: () => { avvisa(''); mostraFissa(); } }, icona('piu'), 'Aggiungi')),
    fisse.length
      ? el('ul', { className: 'elenco' }, ...fisse.map((f) => el('li', {},
          el('button', { type: 'button', className: `fisse${f.finita ? ' finita' : ''}`, onclick: () => { avvisa(''); mostraFissa(f); } },
            el('span', { className: 'voce' }, el('strong', {}, f.nome),
              el('small', {}, f.finita ? 'Terminata' : `${FREQUENZE[f.ogniMesi]}, prossima il ${dataBreve(f.prossima)}`)),
            el('span', { className: 'numero' }, euro(f.importo))))))
      : el('p', { className: 'tenue' }, 'Affitto, rate, abbonamenti: li inserisci una volta e si registrano da soli alla data giusta.'));
}

function schedaContratti(contratti) {
  return el('section', { className: 'scheda' },
    el('div', { className: 'titolo-elenco' }, el('h2', {}, 'Contratti'),
      el('button', { type: 'button', className: 'leggero', onclick: () => { avvisa(''); mostraContratto(); } }, icona('piu'), 'Aggiungi')),
    contratti.length
      ? el('ul', { className: 'elenco' }, ...contratti.map((c) => el('li', { className: c.scadenza < oggi() ? 'scaduta' : '' },
          el('button', { type: 'button', className: 'fisse', onclick: () => { avvisa(''); mostraContratto(c); } },
            el('span', { className: 'voce' }, el('strong', {}, c.nome), el('small', {}, quandoScade(c.scadenza, 'Scaduto')))))))
      : el('p', { className: 'tenue' }, 'Luce, gas, telefono, assicurazione: scrivi quando scadono e potrai chiederlo.'));
}

function schedaDomanda() {
  const campo = el('input', { required: true, maxLength: 300, placeholder: info.esempi[0], ariaLabel: 'Domanda sulle spese', enterKeyHint: 'send' });
  const risposta = el('p', { className: 'risposta', role: 'status', hidden: true });
  const chiedi = prova(async () => {
    const chiesta = campo.value;
    const r = await api('/api/domanda', 'POST', { domanda: chiesta });
    if (chiesta !== campo.value) return;
    avvisa('');
    risposta.hidden = false;
    risposta.textContent = r.risposta;
  });
  return el('section', { className: 'scheda' },
    el('h2', {}, 'Chiedi alle spese'),
    el('form', { className: 'domanda', onsubmit: (ev) => { ev.preventDefault(); chiedi(); } },
      campo, el('button', { className: 'primario' }, 'Chiedi')),
    risposta,
    el('details', {}, el('summary', {}, 'Esempi'),
      el('ul', { className: 'esempi' }, ...info.esempi.map((e) => el('li', {},
        el('button', { type: 'button', className: 'leggero', onclick: () => { campo.value = e; chiedi(); } }, e))))));
}

async function mostraMese() {
  const r = await api(`/api/riepilogo?mese=${meseCorrente}`);
  const elenco = el('div', {}, elencoMese(r));
  const aggiornaElenco = prova(async () => {
    const testo = ricerca.value.trim();
    const filtro = filtroPagamento;
    if (testo.length < 2) return elenco.replaceChildren(elencoMese(r));
    const trovati = await api(`/api/cerca?q=${encodeURIComponent(testo)}${filtro === null ? '' : `&pagamento=${encodeURIComponent(filtro)}`}`);
    if (testo !== ricerca.value.trim() || filtro !== filtroPagamento) return;
    elenco.replaceChildren(trovati.length
      ? el('ul', { className: 'elenco' }, ...trovati.map((t) =>
          rigaElenco(t.id, giornoMese(t.data), t.descrizione ?? t.negozio, `${t.negozio}, ${dataBreve(t.data)}`, t.prezzo ?? 0)))
      : el('p', { className: 'vuoto tenue' }, `Nessun articolo o negozio contiene “${testo}”${filtro === null ? '' : ' con questo pagamento'}.`));
  });
  let attesa;
  const ricerca = el('input', {
    type: 'search',
    placeholder: 'Cerca in tutti i mesi',
    ariaLabel: 'Cerca articolo o negozio in tutti i mesi',
    oninput: () => {
      clearTimeout(attesa);
      attesa = setTimeout(aggiornaElenco, 250);
    },
  });
  const filtri = [['Tutti i pagamenti', null], ...info.pagamenti.map((p) => [p, p]), ['Non indicato', '']];
  const filtro = el('select', {
    ariaLabel: 'Filtra per pagamento',
    onchange: () => { filtroPagamento = filtri[filtro.selectedIndex][1]; aggiornaElenco(); },
  }, ...filtri.map(([nome, valore]) => el('option', { selected: valore === filtroPagamento }, nome)));

  const precedente = r.mesi.at(-2);
  fascia.replaceChildren(
    el('div', { className: 'mese' },
      el('button', { type: 'button', ariaLabel: 'Mese precedente', onclick: prova(() => spostaMese(-1)) }, icona('sinistra')),
      el('h2', {}, nomeMese(r.mese)),
      el('button', { type: 'button', ariaLabel: 'Mese successivo', onclick: prova(() => spostaMese(1)) }, icona('destra'))),
    el('p', { className: 'totale' }, euro(r.totale)),
    el('p', { className: 'confronto-mese' }, `${nomeMese(precedente.mese)}: ${euro(precedente.totale)}`));

  const { telefono } = info;
  cambiaSchermo('mese',
    r.daPagare.length ? schedaDaPagare(r.daPagare) : '',
    r.mesi.some((m) => m.totale) ? el('div', { className: 'scheda grafici' },
      el('section', {}, el('h2', {}, 'Per categoria'),
        r.categorie.length ? graficoCategorie(r.categorie, r.totale) : el('p', { className: 'tenue' }, 'Nessuna spesa in questo mese.')),
      el('section', {}, el('h2', {}, 'Ultimi sei mesi'), graficoMesi(r.mesi))) : '',
    el('section', { className: 'scheda' },
      el('div', { className: 'titolo-elenco' }, el('h2', {}, 'Spese del mese'),
        el('div', { className: 'filtri' }, filtro, el('label', { className: 'ricerca' }, icona('cerca'), ricerca))),
      elenco),
    schedaDomanda(),
    schedaFisse(r.fisse),
    schedaContratti(r.contratti),
    el('footer', {},
      el('p', { className: 'tenue' }, 'Scontrino lungo? Fai più foto ripetendo 3-4 righe tra una e l’altra, poi sceglile insieme.'),
      telefono && el('p', { className: 'tenue' }, 'Dal telefono, sulla stessa rete Wi-Fi: ',
        el('strong', {}, telefono.indirizzi.join(' oppure ') || 'nessuna rete trovata'), ', codice ', el('strong', {}, telefono.codice)),
      el('a', { href: '/api/spese.csv' }, icona('scarica'), 'Esporta tutto per Excel (CSV)')));
}

// ---------- Spese fisse ----------

function mostraFissa(f = {}) {
  const nome = el('input', { value: f.nome ?? '', required: true, maxLength: 100 });
  const importo = el('input', { value: perCampo(f.importo), required: true, inputMode: 'decimal', className: 'importo' });
  const categoria = el('select', {}, ...info.categorie.map((c) => el('option', { selected: c === (f.categoria ?? 'Abbonamenti') }, c)));
  const frequenza = el('select', {}, ...Object.entries(FREQUENZE).map(([mesi, t]) => el('option', { value: mesi, selected: Number(mesi) === (f.ogniMesi ?? 1) }, t)));
  const prossima = el('input', { type: 'date', value: f.prossima ?? '', required: true });
  const fine = el('input', { type: 'date', value: f.fine ?? '' });
  const torna = async (testo) => { await mostraMese(); avvisa(testo, 'ok'); };

  cambiaSchermo('fissa', el('form', {
    className: 'scheda modulo singola',
    onsubmit: prova(async (ev) => {
      ev.preventDefault();
      const dati = {
        nome: nome.value, importo: centesimi(importo.value), categoria: categoria.value,
        ogniMesi: Number(frequenza.value), prossima: prossima.value, fine: fine.value || null,
      };
      if (!(dati.importo > 0)) return avvisa('L’importo non è valido (esempio: 650,00).', 'errore');
      ev.submitter.disabled = true;
      try {
        await api(f.id ? `/api/fisse/${f.id}` : '/api/fisse', f.id ? 'PUT' : 'POST', dati);
      } finally {
        ev.submitter.disabled = false;
      }
      await torna('Salvata.');
    }),
  },
  el('h2', {}, f.id ? 'Modifica spesa fissa' : 'Nuova spesa fissa'),
  el('div', { className: 'campi' },
    el('label', {}, 'Nome', nome), el('label', {}, 'Importo €', importo),
    el('label', {}, 'Categoria', categoria), el('label', {}, 'Frequenza', frequenza),
    el('label', {}, 'Prossima data', prossima), el('label', {}, 'Ultima data (facoltativa)', fine)),
  el('p', { className: 'tenue' }, f.id
    ? 'Le modifiche valgono dalla prossima data. Le spese già registrate non cambiano.'
    : 'Con una data passata, fino a un anno fa, vengono registrate anche le spese da allora a oggi.'),
  el('div', { className: 'fondo' },
    el('button', { className: 'primario' }, 'Salva'),
    el('button', { type: 'button', onclick: prova(async () => { avvisa(''); await mostraMese(); }) }, 'Annulla'),
    f.id ? el('button', {
      type: 'button',
      className: 'pericolo leggero',
      onclick: prova(async () => {
        if (!confirm('Eliminare questa spesa fissa? Le spese già registrate restano.')) return;
        await api(`/api/fisse/${f.id}`, 'DELETE');
        await torna('Eliminata.');
      }),
    }, icona('cestino'), 'Elimina') : null)));
  if (!f.id) nome.focus();
  scrollTo(0, 0);
}

// ---------- Contratti ----------

function mostraContratto(c = {}) {
  const nome = el('input', { value: c.nome ?? '', required: true, maxLength: 100, placeholder: 'Sorgenia luce' });
  const scadenza = el('input', { type: 'date', value: c.scadenza ?? '', required: true });
  const note = el('input', { value: c.note ?? '', maxLength: 300, placeholder: 'disdetta 30 giorni prima' });
  const torna = async (testo) => { await mostraMese(); avvisa(testo, 'ok'); };

  cambiaSchermo('contratto', el('form', {
    className: 'scheda modulo singola',
    onsubmit: prova(async (ev) => {
      ev.preventDefault();
      ev.submitter.disabled = true;
      try {
        await api(c.id ? `/api/contratti/${c.id}` : '/api/contratti', c.id ? 'PUT' : 'POST',
          { nome: nome.value, scadenza: scadenza.value, note: note.value });
      } finally {
        ev.submitter.disabled = false;
      }
      await torna('Salvato.');
    }),
  },
  el('h2', {}, c.id ? 'Modifica contratto' : 'Nuovo contratto'),
  el('div', { className: 'campi' },
    el('label', {}, 'Nome', nome), el('label', {}, 'Scadenza', scadenza),
    el('label', { className: 'larga' }, 'Note (facoltative)', note)),
  el('p', { className: 'tenue' }, 'Nel nome metti fornitore e tipo: sono le parole che userai nelle domande.'),
  el('div', { className: 'fondo' },
    el('button', { className: 'primario' }, 'Salva'),
    el('button', { type: 'button', onclick: prova(async () => { avvisa(''); await mostraMese(); }) }, 'Annulla'),
    c.id ? el('button', {
      type: 'button',
      className: 'pericolo leggero',
      onclick: prova(async () => {
        if (!confirm('Eliminare questo contratto?')) return;
        await api(`/api/contratti/${c.id}`, 'DELETE');
        await torna('Eliminato.');
      }),
    }, icona('cestino'), 'Elimina') : null)));
  if (!c.id) nome.focus();
  scrollTo(0, 0);
}

// ---------- Scheda scontrino ----------

function mostraScheda(s) {
  const nuovo = !s.id;
  const negozio = el('input', { value: s.negozio ?? '', required: true, maxLength: 100 });
  const data = el('input', { type: 'date', value: s.data ?? '', required: true });
  const totale = el('input', { value: perCampo(s.totale), inputMode: 'decimal', required: true, className: 'importo' });
  const note = el('input', { value: s.note ?? '', maxLength: 1000 });
  const pagamento = el('select', {}, ...['', ...info.pagamenti].map((p) =>
    el('option', { value: p, selected: p === (s.pagamento ?? '') }, p || 'Non indicato')));
  const corpo = el('tbody');
  const confronto = el('p', { className: 'confronto', role: 'status' });
  const foto = s.foto ?? [];
  const bolletta = Boolean(s.pdf || s.scadenza || s.pagata === false);
  const scadenza = el('input', { type: 'date', value: s.scadenza ?? '' });
  const pagata = el('input', { type: 'checkbox', checked: s.pagata ?? true });
  const periodo = el('input', { value: s.periodo ?? '', maxLength: 60 });
  const consumo = el('input', { value: s.consumo ?? '', maxLength: 60 });
  let totalePrima = s.totale ?? null;
  let modificato = false;

  const leggiArticoli = () => [...corpo.rows].map((r) => {
    const [descrizione, prezzo] = r.querySelectorAll('input');
    return { descrizione: descrizione.value.trim(), prezzo: centesimi(prezzo.value), categoria: r.querySelector('select').value };
  });

  function confronta() {
    const t = centesimi(totale.value);
    const righe = leggiArticoli();
    const somma = righe.reduce((n, a) => n + (a.prezzo ?? 0), 0);
    const torna = t === somma;
    confronto.hidden = !righe.length;
    confronto.classList.toggle('torna', torna);
    confronto.replaceChildren(icona(torna ? 'ok' : 'errore'), el('span', {},
      torna ? `Articoli e totale coincidono: ${euro(somma)}`
      : t === null ? `Gli articoli fanno ${euro(somma)}. Inserisci il totale.`
      : `Gli articoli fanno ${euro(somma)}, il totale è ${euro(t)}. Differenza ${euro(t - somma)}`));
  }

  function aggiungi(a = { descrizione: '', prezzo: null, categoria: 'Altro' }) {
    const riga = el('tr', {},
      el('td', {}, el('input', { value: a.descrizione, required: true, maxLength: 200, ariaLabel: 'Articolo' })),
      el('td', {}, el('select', { ariaLabel: 'Categoria' },
        ...info.categorie.map((c) => el('option', { selected: c === a.categoria }, c)))),
      el('td', {}, el('input', { value: perCampo(a.prezzo), required: true, inputMode: 'decimal', className: 'importo', ariaLabel: 'Prezzo' })),
      el('td', {}, el('button', {
        type: 'button', className: 'leggero', ariaLabel: 'Togli articolo', onclick: () => { riga.remove(); modificato = true; confronta(); },
      }, icona('togli'))));
    corpo.append(riga);
    return riga;
  }
  (s.articoli ?? []).forEach(aggiungi);

  // Una bolletta o una spesa dettata ha di solito una riga sola, pari al totale: correggendo il totale la riga lo segue.
  function allineaRiga() {
    const nuovoTotale = centesimi(totale.value);
    const [riga, altra] = leggiArticoli();
    if ((bolletta || s.testo) && riga && !altra && riga.prezzo === totalePrima) {
      corpo.rows[0].querySelector('.importo').value = perCampo(nuovoTotale);
    }
    totalePrima = nuovoTotale;
  }
  totale.addEventListener('input', allineaRiga);

  async function salva(confermaDoppione = false) {
    const dati = {
      negozio: negozio.value, data: data.value, totale: centesimi(totale.value), note: note.value, pagamento: pagamento.value,
      scadenza: scadenza.value || null, pagata: pagata.checked, periodo: periodo.value, consumo: consumo.value,
      articoli: leggiArticoli(), confermaDoppione,
    };
    if (dati.totale === null) return avvisa('Il totale non è un importo valido (esempio: 12,50).', 'errore');
    const errato = dati.articoli.find((a) => a.prezzo === null);
    if (errato) return avvisa(`Prezzo non valido per "${errato.descrizione}" (esempio: 1,59).`, 'errore');
    try {
      if (nuovo) await api('/api/scontrini', 'POST', { ...dati, foto, pdf: s.pdf });
      else await api(`/api/scontrini/${s.id}`, 'PUT', dati);
    } catch (e) {
      if (e.doppione && confirm(`${e.message} Salvare lo stesso?`)) return salva(true);
      throw e;
    }
    meseCorrente = dati.data.slice(0, 7);
    await mostraMese();
    avvisa('Salvato.', 'ok');
  }

  function aggiungiDettati({ testo, articoli }) {
    if (!articoli.length) return avvisa(testo ? `Ho sentito “${testo}”, ma non ho riconosciuto articoli.` : 'Non ho sentito niente. Riprova.', 'errore');
    articoli.forEach(aggiungi);
    modificato = true;
    // Spesa a mano senza totale: si propone la somma.
    const tutti = leggiArticoli();
    if (!totale.value.trim() && tutti.every((a) => a.prezzo !== null)) {
      totale.value = perCampo(tutti.reduce((n, a) => n + a.prezzo, 0));
    }
    confronta();
    const senza = articoli.filter((a) => a.prezzo === null).map((a) => a.descrizione);
    avvisa(`Ho sentito “${testo}”.${senza.length ? ` Manca il prezzo di: ${senza.join(', ')}.` : ' Controlla prima di salvare.'}`, senza.length ? 'errore' : 'ok');
  }

  const modulo = el('form', {
    className: 'scheda modulo',
    oninput: () => { modificato = true; confronta(); },
    onsubmit: prova(async (ev) => {
      ev.preventDefault();
      const invia = ev.submitter;
      invia.disabled = true;
      try { await salva(); } finally { invia.disabled = false; }
    }),
  },
  el('h2', {}, nuovo ? (foto.length || s.pdf || s.testo ? 'Controlla e salva' : 'Nuova spesa') : 'Modifica'),
  el('div', { className: 'campi' },
    el('label', {}, bolletta ? 'Fornitore' : 'Negozio', negozio), el('label', {}, 'Data', data),
    el('label', {}, 'Totale €', totale), el('label', {}, 'Pagamento', pagamento),
    el('label', { className: 'larga' }, 'Note', note)),
  el('details', { className: 'dati-bolletta', open: bolletta }, el('summary', {}, 'Scadenza e consumi'),
    el('div', { className: 'campi' },
      el('label', {}, 'Scadenza', scadenza),
      el('label', { className: 'spunta' }, pagata, 'Pagata'),
      el('label', {}, 'Periodo', periodo), el('label', {}, 'Consumo', consumo))),
  el('table', {}, el('thead', {}, el('tr', {}, ...['Articolo', 'Categoria', 'Prezzo €', ''].map((t) => el('th', {}, t)))), corpo),
  el('div', { className: 'aggiunte' }, el('button', {
    type: 'button',
    className: 'leggero',
    onclick: () => {
      // Per una spesa a mano la prima riga prende già il totale inserito.
      const riga = aggiungi({ descrizione: '', prezzo: corpo.rows.length ? null : centesimi(totale.value), categoria: 'Altro' });
      riga.querySelector('input').focus();
      confronta();
    },
  }, icona('piu'), 'Aggiungi articolo'), info.voce && pulsanteDetta(el('button', { type: 'button', className: 'leggero' }), {
    nome: 'Detta articoli', esempio: 'latte uno e cinquanta, pane due euro', percorso: '/api/detta', consegna: aggiungiDettati,
  })),
  el('div', { className: 'fondo' },
    confronto,
    el('button', { className: 'primario' }, 'Salva'),
    el('button', {
      type: 'button',
      onclick: prova(async () => {
        if ((modificato || (nuovo && (foto.length || s.pdf || s.testo))) && !confirm('Uscire senza salvare?')) return;
        avvisa('');
        await mostraMese();
      }),
    }, 'Annulla'),
    nuovo ? null : el('button', {
      type: 'button',
      className: 'pericolo leggero',
      onclick: prova(async () => {
        if (!confirm('Eliminare per sempre questa spesa, con foto e PDF?')) return;
        await api(`/api/scontrini/${s.id}`, 'DELETE');
        await mostraMese();
        avvisa('Eliminato.', 'ok');
      }),
    }, icona('cestino'), 'Elimina')));

  const altraFoto = el('input', {
    type: 'file',
    accept: 'image/*',
    multiple: true,
    onchange: prova(async () => {
      if (modificato && !confirm('Rileggo tutte le foto: le correzioni già fatte andranno perse. Continuare?')) {
        altraFoto.value = '';
        return;
      }
      await leggi(altraFoto, foto);
    }),
  });
  const testoLetto = s.righe && el('details', {}, el('summary', {}, 'Testo letto'), el('pre', {}, s.righe.join('\n')));
  const lato = s.pdf ? el('aside', { className: 'scheda' },
    el('a', { className: 'bottone', href: anteprime.get(s.pdf) ?? `/pdf/${s.pdf}`, target: '_blank' }, icona('documento'), 'Apri il PDF'),
    testoLetto)
  : foto.length ? el('aside', { className: 'scheda' }, el('div', { className: 'foto' },
    ...foto.map((f, i) => {
      const indirizzo = anteprime.get(f) ?? `/foto/${f}`;
      return el('a', { href: indirizzo, target: '_blank' }, el('img', { src: indirizzo, alt: `Apri la foto ${i + 1} dello scontrino` }));
    })),
    nuovo ? el('label', { className: 'bottone' }, icona('fotocamera'), 'Altra foto', altraFoto) : null,
    testoLetto) : null;
  cambiaSchermo('scheda', el('div', { className: lato ? 'revisione' : 'singola' }, lato, modulo));
  confronta();
  scrollTo(0, 0);
}

// ---------- Dettatura ----------

const MAX_SECONDI = 60;

// Registra, manda l'audio al server di casa e consegna quello che ha riconosciuto.
function pulsanteDetta(pulsante, { nome, esempio, percorso, consegna }) {
  // Se nel frattempo si è aperta un'altra schermata, il risultato non deve sostituirla.
  const inVista = () => pulsante.isConnected && !pulsante.closest('[hidden]');
  const mostra = (segno, testo) => pulsante.replaceChildren(icona(segno), testo);
  const aRiposo = () => {
    pulsante.disabled = false;
    pulsante.classList.remove('registra');
    mostra('microfono', nome);
  };
  let registratore = null;

  async function registra() {
    if (!navigator.mediaDevices?.getUserMedia) {
      const { portaSicura } = info.voce;
      throw new Error(portaSicura
        ? `Il microfono funziona solo dall’indirizzo sicuro: https://${location.hostname}:${portaSicura}`
        : 'Questo browser non permette di usare il microfono.');
    }
    pulsante.disabled = true; // finché il telefono chiede il permesso
    let flusso;
    try {
      flusso = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      aRiposo();
      throw new Error(e.name === 'NotAllowedError'
        ? 'Microfono non autorizzato: consentilo nelle impostazioni del browser per questa pagina.'
        : 'Microfono non disponibile.');
    }
    const spegni = () => flusso.getTracks().forEach((t) => t.stop());
    if (!inVista()) { // schermata cambiata durante la richiesta
      spegni();
      return aRiposo();
    }

    const pezzi = [];
    let annullata = false;
    let secondi = 0;
    registratore = new MediaRecorder(flusso);
    const conta = () => mostra('ok', `Fine (${secondi} s)`);
    const orologio = setInterval(() => {
      secondi++;
      if (secondi >= MAX_SECONDI) registratore?.stop();
      else conta();
    }, 1000);
    registratore.ondataavailable = (ev) => pezzi.push(ev.data);
    registratore.onstop = prova(async () => {
      clearInterval(orologio);
      spegni();
      registratore = null;
      annullaDettatura = null;
      if (annullata) return aRiposo();
      pulsante.disabled = true;
      pulsante.classList.remove('registra');
      mostra('attesa', 'Trascrivo…');
      try {
        const esito = await api(percorso, 'POST', new Blob(pezzi));
        if (inVista()) consegna(esito);
      } finally {
        aRiposo();
      }
    });
    annullaDettatura = () => { annullata = true; registratore?.stop(); };
    registratore.start();
    pulsante.disabled = false;
    pulsante.classList.add('registra');
    conta();
    avvisa(`Ti ascolto. Esempio: “${esempio}”.`);
  }

  pulsante.addEventListener('click', prova(() => (registratore ? registratore.stop() : registra())));
  aRiposo();
  return pulsante;
}

const pulsanteVoce = document.getElementById('voce');
pulsanteDetta(pulsanteVoce, {
  nome: 'A voce',
  esempio: 'quaranta euro benzina da Q8 con carta',
  percorso: '/api/detta-spesa',
  consegna: (s) => {
    if (!s.articoli.length) return avvisa(s.testo ? `Ho sentito “${s.testo}”, ma non ho riconosciuto la spesa.` : 'Non ho sentito niente. Riprova.', 'errore');
    mostraScheda(s);
    const mancanti = [!s.negozio && 'negozio', s.totale === null && 'importo'].filter(Boolean);
    avvisa(`Ho sentito “${s.testo}”.${mancanti.length ? ` Manca: ${mancanti.join(', ')}.` : ' Controlla prima di salvare.'}`, mancanti.length ? 'errore' : 'ok');
  },
});

async function apri(id) {
  avvisa('');
  mostraScheda(await api(`/api/scontrini/${id}`));
}

// ---------- Foto ----------

// Raddrizza secondo l'orientamento della fotocamera e converte in JPEG.
async function prepara(file) {
  let immagine;
  try {
    immagine = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Formato immagine non supportato: usa JPG o PNG.');
  }
  const scala = Math.min(1, 4000 / Math.max(immagine.width, immagine.height));
  const tela = el('canvas', { width: Math.round(immagine.width * scala), height: Math.round(immagine.height * scala) });
  tela.getContext('2d').drawImage(immagine, 0, 0, tela.width, tela.height);
  return new Promise((ok, no) =>
    tela.toBlob((b) => (b ? ok(b) : no(new Error('Conversione della foto non riuscita.'))), 'image/jpeg', 0.92));
}

const anteprime = new Map(); // nome del file sul server -> indirizzo locale della foto o del PDF

// Carica le foto scelte e rilegge lo scontrino insieme a quelle già presenti.
async function leggi(campo, precedenti = []) {
  const scelte = [...campo.files];
  if (!scelte.length) return;
  if (precedenti.length + scelte.length > 6) {
    campo.value = '';
    throw new Error('Massimo 6 foto per scontrino.');
  }
  campo.disabled = true;
  try {
    const foto = [...precedenti];
    for (const [i, file] of scelte.entries()) {
      avvisa(`Carico la foto ${i + 1} di ${scelte.length}…`, 'attesa');
      const jpeg = await prepara(file);
      const { foto: nome } = await api('/api/foto', 'POST', jpeg);
      anteprime.set(nome, URL.createObjectURL(jpeg));
      foto.push(nome);
    }
    avvisa('Leggo lo scontrino…', 'attesa');
    const letto = await api('/api/leggi', 'POST', { foto });
    mostraScheda(letto);
    const mancanti = [!letto.negozio && 'negozio', !letto.data && 'data', letto.totale === null && 'totale', !letto.articoli.length && 'articoli'].filter(Boolean);
    const problemi = [
      letto.staccate && 'Tra alcune foto non ho trovato righe in comune: controlla che non manchino articoli o che non siano doppi.',
      mancanti.length && `Non letti: ${mancanti.join(', ')}. Completa a mano o aggiungi una foto.`,
    ].filter(Boolean);
    avvisa(problemi.join(' ') || 'Letto. Controlla i dati prima di salvare.', problemi.length ? 'errore' : 'ok');
  } finally {
    campo.disabled = false;
    campo.value = '';
  }
}

async function leggiPdf() {
  const [file] = filePdf.files;
  if (!file) return;
  filePdf.disabled = true;
  try {
    avvisa('Leggo la bolletta…', 'attesa');
    const letta = await api('/api/bolletta', 'POST', file);
    anteprime.set(letta.pdf, URL.createObjectURL(file));
    mostraScheda(letta);
    const mancanti = [!letta.negozio && 'fornitore', !letta.data && 'data', letta.totale === null && 'totale', !letta.scadenza && 'scadenza'].filter(Boolean);
    avvisa(!letta.righe.length ? 'Questo PDF contiene solo immagini, senza testo: completa i dati a mano.'
      : mancanti.length ? `Non letti: ${mancanti.join(', ')}. Completa a mano guardando il PDF.`
      : 'Letta. Confronta importo e scadenza con il PDF prima di salvare.', mancanti.length ? 'errore' : 'ok');
  } finally {
    filePdf.disabled = false;
    filePdf.value = '';
  }
}

filePdf.addEventListener('change', prova(leggiPdf));
fileFoto.addEventListener('change', prova(() => leggi(fileFoto)));

document.getElementById('manuale').addEventListener('click', () => {
  avvisa('');
  mostraScheda({ data: oggi() });
});

// ---------- Avvio ----------

async function avvia() {
  info = await api('/api/info');
  document.getElementById('bolletta').hidden = !info.pdf;
  pulsanteVoce.hidden = !info.voce;
  await mostraMese();
}

for (const segno of document.querySelectorAll('[data-icona]')) segno.replaceWith(icona(segno.dataset.icona));
prova(avvia)();
