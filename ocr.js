// Lettura del testo da una foto, sempre in locale: OCR di Windows sul PC, PaddleOCR su Linux.
// Restituisce più letture; ognuna ha, per ogni foto, una lista di pezzi { t, x, r, y, h }
// (testo, sinistra, destra, centro, altezza).
// PaddleOCR aggiunge fineY: altezza del centro sul bordo destro, utile se la foto pende.
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ATTESA_MS, creaLettore } from './lettore.js';

const esegui = promisify(execFile);

const OCR_PADDLE = process.env.OCR_PADDLE ?? '/opt/scontrini-ocr';
const leggiConPaddle = creaLettore(
  path.join(OCR_PADDLE, 'bin', 'python'),
  ['-I', path.join(import.meta.dirname, 'ocr_paddle.py'), path.join(OCR_PADDLE, 'modelli')],
  {
    env: {
      PATH: process.env.PATH,
      HOME: os.tmpdir(),
      PADDLE_PDX_CACHE_HOME: path.join(os.tmpdir(), 'paddlex'),
      PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK: 'True', // i modelli sono già su disco: niente Internet
    },
  },
);

async function leggiConWindows(file) {
  const { stdout } = await esegui(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(import.meta.dirname, 'ocr.ps1'), '-Immagine', file],
    { timeout: ATTESA_MS, maxBuffer: 20_000_000, windowsHide: true },
  );
  return JSON.parse(stdout);
}

// file: le foto di uno stesso scontrino.
// soddisfa(letture): true se quelle già fatte bastano e si può evitare la lettura più lenta.
export async function leggiTesto(file, soddisfa) {
  if (process.platform === 'win32') {
    const perFoto = await Promise.all(file.map(leggiConWindows));
    // Una foto molto grande può avere meno letture delle altre: vale la sua ultima.
    const quante = Math.max(...perFoto.map((l) => l.length));
    return Array.from({ length: quante }, (_, k) => perFoto.map((l) => l[Math.min(k, l.length - 1)]));
  }
  const letture = [];
  for (const lato of [1920, 3200]) {
    letture.push(await Promise.all(file.map((f) => leggiConPaddle({ file: f, lato }))));
    if (soddisfa(letture)) break;
  }
  return letture;
}
