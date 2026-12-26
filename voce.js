// Trascrizione della voce con Whisper, dentro questo computer: l'audio non esce e viene cancellato subito.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { creaLettore } from './lettore.js';

const WHISPER = process.env.WHISPER ?? '/opt/scontrini-voce';
export const VOCE_DISPONIBILE = fs.existsSync(path.join(WHISPER, 'pronto'));

const trascriviFile = creaLettore(
  path.join(WHISPER, 'bin', 'python'),
  ['-I', path.join(import.meta.dirname, 'voce.py'), path.join(WHISPER, 'modello')],
  { env: { PATH: process.env.PATH, HOME: os.tmpdir(), HF_HUB_OFFLINE: '1' } },
);

export async function trascrivi(audio) {
  const file = path.join(os.tmpdir(), `voce-${crypto.randomUUID()}`);
  fs.writeFileSync(file, audio, { mode: 0o600 });
  try {
    return await trascriviFile({ file });
  } finally {
    fs.rmSync(file, { force: true });
  }
}
