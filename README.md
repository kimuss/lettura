# Spese e scontrini

Legge le foto degli scontrini e i PDF delle bollette, registra le spese fisse e tiene il conto. La lettura è locale (OCR di Windows sul PC, PaddleOCR su Linux, `pdftotext` per i PDF): nessun servizio esterno, nessun costo.

## Sempre accesa su Proxmox (LXC)

Con il progetto pubblicato su GitHub, dalla **Shell** del nodo Proxmox (`UTENTE/NOME` = progetto GitHub, in due punti):

```bash
REPO=UTENTE/NOME bash -c "$(curl -fsSL https://raw.githubusercontent.com/UTENTE/NOME/HEAD/proxmox/crea-lxc.sh)"
```

Alla fine compaiono indirizzo e codice di accesso. Lo stesso comando, rilanciato, aggiorna il programma: i dati restano.

- Per usare una LXC Debian già esistente, aggiungere in fondo `_ NUMERO`.
- Altra rete: aggiungere `RETE=vmbr1` davanti.
- Senza GitHub, da PowerShell in questa cartella:

```powershell
tar -czf scontrini.tar.gz --exclude=scontrini.tar.gz --exclude=data --exclude=.claude --exclude=.git .
scp scontrini.tar.gz proxmox/crea-lxc.sh root@IP_PROXMOX:/root/
ssh -t root@IP_PROXMOX bash /root/crea-lxc.sh
```

- Lettura: PaddleOCR (PP-OCRv6 small) su ONNX Runtime. Si carica alla prima foto e si spegne dopo 10 minuti senza lavoro, per liberare memoria.
- Dati e codice di accesso: `/var/lib/scontrini` dentro la LXC. Copia di sicurezza: backup della LXC da Proxmox.
- Stato e messaggi: `systemctl status scontrini`, `journalctl -u scontrini`.
- Conviene riservare alla LXC un indirizzo fisso nel router.

### Dettare gli articoli

Nella scheda di una spesa: **Detta articoli**, parla ("latte uno e cinquanta, pane due euro"), poi **Fine**. Massimo 60 secondi. Il prezzo detto è quello totale della riga.

La trascrizione la fa Whisper dentro la LXC: l'audio non esce dalla rete di casa e viene cancellato subito dopo. Disponibile solo nella LXC.

I browser danno il microfono solo a pagine sicure: usare `https://INDIRIZZO:3443`. Il certificato è fatto in casa, quindi al primo accesso il browser avvisa: confrontare l'impronta con quella mostrata dall'installatore, poi proseguire.

## Uso sul PC Windows

1. Doppio clic su `avvia.cmd`: si apre http://localhost:3000.
2. **Leggi scontrino**: scegli la foto, controlla i dati, salva. L'app avvisa se la somma degli articoli non torna col totale.
3. **Aggiungi a mano**: per spese senza foto.

Se cambi la categoria di un articolo e salvi, la volta dopo viene proposta quella.

Scontrino lungo: fino a 6 foto, ripetendo 3-4 righe tra una e la successiva. Si scelgono insieme, oppure una alla volta con **Altra foto**. L'app riconosce le righe ripetute, mette le foto in ordine e conta ogni articolo una volta sola. Se nella zona ripetuta c'è lo stesso articolo su più righe uguali, il conteggio può sbagliare: controllare l'avviso sul totale.

Foto migliori: scontrino piatto, dritto, ben illuminato, che riempie l'inquadratura.

## Bollette

**Bolletta PDF**: scegli il file, confronta importo e scadenza con il PDF, salva. Fornitore, data, periodo e consumo vengono letti quando possibile; il resto si completa a mano. Il PDF resta conservato con la spesa.

- Finché non è pagata, la bolletta sta in **Da pagare**. Con addebito automatico: spunta **Pagata** prima di salvare.
- Conta nel mese della data di emissione, non della scadenza.
- PDF fatti solo di immagini: i dati si scrivono a mano.
- Sul PC Windows serve `pdftotext`, incluso in Git per Windows; se manca, il pulsante non compare. Nella LXC lo mette l'installatore.

## Spese fisse

Affitto, rate, abbonamenti: **Spese fisse**, poi **Aggiungi**. Alla data prevista la spesa si registra da sola, già pagata. Se il programma era spento, recupera alla prima apertura. Una spesa registrata si può correggere o eliminare senza toccare le successive.

Attenzione ai doppioni: una bolletta con importo sempre uguale va messa tra le spese fisse oppure caricata in PDF, non entrambe.

## Dal telefono, con il programma sul PC

Stesso Wi-Fi del PC, programma acceso. Indirizzo e codice sono in fondo alla pagina aperta sul PC. Alla prima apertura Windows può chiedere il permesso per Node.js: consentilo solo per le **reti private**.

Il collegamento è HTTP, non cifrato: usalo solo sulla rete di casa e non aprire la porta sul router. Per cambiare codice, scrivine uno nuovo (almeno 8 caratteri) in `data\codice.txt` e riavvia.

## Dati sul PC

Tutto in `data\` (`spese.db`, `foto\` e `pdf\`). Copia di sicurezza: a programma spento, copia la cartella `data`.

## Sviluppo

Serve Node.js 24 o superiore; nessuna libreria da installare. Test: `npm test`.
