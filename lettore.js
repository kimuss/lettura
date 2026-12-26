import readline from 'node:readline';
import { spawn } from 'node:child_process';

export const ATTESA_MS = 120_000;
const RIPOSO_MS = 10 * 60_000;

// Tiene acceso un programma che risponde con una riga JSON a ogni riga JSON ricevuta.
// Parte alla prima richiesta e si spegne dopo un periodo senza lavoro, per liberare memoria.
export function creaLettore(comando, argomenti, opzioni = {}, { attesa = ATTESA_MS, riposo = RIPOSO_MS } = {}) {
  let attivo = null;
  let coda = Promise.resolve();

  function avvia() {
    const processo = spawn(comando, argomenti, { ...opzioni, stdio: ['pipe', 'pipe', 'inherit'] });
    processo.on('error', (e) => console.error(`${comando} non avviato:`, e.message));
    processo.stdin.on('error', () => {}); // la chiusura si rileva già dalla mancata risposta
    const righe = readline.createInterface({ input: processo.stdout })[Symbol.asyncIterator]();
    return { processo, righe, spegnimento: undefined };
  }

  function chiudi() {
    clearTimeout(attivo?.spegnimento);
    attivo?.processo.kill();
    attivo = null;
  }

  async function domanda(richiesta) {
    attivo ??= avvia();
    clearTimeout(attivo.spegnimento);
    attivo.processo.stdin.write(`${JSON.stringify(richiesta)}\n`);
    let scadenza;
    let risposta;
    try {
      const { value, done } = await Promise.race([
        attivo.righe.next(),
        new Promise((_, no) => { scadenza = setTimeout(() => no(new Error('Lettore: tempo scaduto.')), attesa); }),
      ]);
      if (done) throw new Error('Lettore interrotto.');
      risposta = JSON.parse(value);
    } catch (e) {
      chiudi(); // la prossima richiesta riparte da un programma pulito
      throw e;
    } finally {
      clearTimeout(scadenza);
    }
    attivo.spegnimento = setTimeout(chiudi, riposo).unref();
    if (risposta.errore) throw new Error(risposta.errore);
    return risposta.esito;
  }

  // Una richiesta alla volta: due insieme raddoppierebbero solo la memoria.
  return (richiesta) => {
    const esito = coda.then(() => domanda(richiesta));
    coda = esito.catch(() => {});
    return esito;
  };
}
