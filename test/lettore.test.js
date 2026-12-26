import test from 'node:test';
import assert from 'node:assert/strict';
import { creaLettore } from '../lettore.js';

// Finto lettore: risponde con il proprio pid, oppure sbaglia, muore o tace a richiesta.
const FINTO = `require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => {
  const { fai } = JSON.parse(l);
  if (fai === 'muori') process.exit(1);
  if (fai === 'taci') return;
  console.log(JSON.stringify(fai === 'sbaglia' ? { errore: 'foto rotta' } : { esito: [process.pid] }));
})`;
const crea = (tempi) => creaLettore(process.execPath, ['-e', FINTO], {}, tempi);

test('lettore: resta acceso, regge gli errori e riparte se muore', async () => {
  const leggi = crea({ attesa: 5000, riposo: 60_000 });
  const [[a], [b]] = await Promise.all([leggi({}), leggi({})]);
  assert.equal(a, b);
  await assert.rejects(leggi({ fai: 'sbaglia' }), /foto rotta/);
  assert.deepEqual(await leggi({}), [a]);
  await assert.rejects(leggi({ fai: 'muori' }), /interrotto/);
  assert.notEqual((await leggi({}))[0], a);
  await assert.rejects(leggi({ fai: 'muori' }));
});

test('lettore: tempo scaduto e spegnimento a riposo', async () => {
  const lento = crea({ attesa: 300, riposo: 60_000 });
  await assert.rejects(lento({ fai: 'taci' }), /tempo scaduto/);

  const pigro = crea({ attesa: 5000, riposo: 50 });
  const [primo] = await pigro({});
  await new Promise((ok) => setTimeout(ok, 300));
  assert.notEqual((await pigro({}))[0], primo);
  await assert.rejects(pigro({ fai: 'muori' }));
});

test('programma mancante: errore, non blocco', async () => {
  await assert.rejects(creaLettore('programma-che-non-esiste', [])({}), /interrotto|EPIPE|destroyed/);
});
