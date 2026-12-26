// Sposta una data AAAA-MM-GG di alcuni mesi, sul giorno voluto o sull'ultimo del mese se non esiste.
export function avanza(data, giorno, mesi) {
  const [anno, mese] = data.split('-').map(Number);
  const ultimo = new Date(Date.UTC(anno, mese + mesi, 0));
  ultimo.setUTCDate(Math.min(giorno, ultimo.getUTCDate()));
  return ultimo.toISOString().slice(0, 10);
}
