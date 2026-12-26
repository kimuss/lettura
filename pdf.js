// Estrae il testo da un PDF con pdftotext, sempre in locale: pacchetto poppler-utils su Linux,
// copia inclusa in Git per Windows sul PC.
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const GIT = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git');
const POSTI = process.platform === 'win32'
  ? ['pdftotext', ...['ucrt64', 'mingw64'].map((c) => path.join(GIT, c, 'bin', 'pdftotext.exe'))]
  : ['pdftotext'];

const PROGRAMMA = POSTI.find((p) => {
  try {
    execFileSync(p, ['-v'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch (e) {
    return e.code !== 'ENOENT'; // alcune versioni escono con un errore anche solo per dire la versione
  }
});
export const PDF_DISPONIBILE = Boolean(PROGRAMMA);

// Con -layout le colonne restano allineate: serve per abbinare etichette e valori.
export async function testoPdf(file) {
  const { stdout } = await promisify(execFile)(
    PROGRAMMA,
    ['-layout', '-enc', 'UTF-8', '-l', '20', file, '-'],
    { timeout: 30_000, maxBuffer: 10_000_000, windowsHide: true },
  );
  return stdout;
}
