#!/usr/bin/env bash
# Crea una LXC Debian con Spese e scontrini, oppure aggiorna quella che c'è già.
# Dalla Shell del nodo Proxmox (UTENTE/NOME = progetto GitHub):
#   REPO=UTENTE/NOME bash -c "$(curl -fsSL https://raw.githubusercontent.com/UTENTE/NOME/HEAD/proxmox/crea-lxc.sh)"
# Con il numero di una LXC Debian accesa la usa al posto di crearne una: ... )" _ 105
# Senza GitHub: bash crea-lxc.sh, con scontrini.tar.gz nella stessa cartella.
set -euo pipefail

RETE=${RETE:-vmbr0}
# La lettura delle foto usa tutti i core assegnati: fino a 4, se il nodo li ha.
CORE=${CORE:-$(( $(nproc) < 4 ? $(nproc) : 4 ))}
NOME=scontrini

errore() { echo "ERRORE: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] && command -v pct >/dev/null || errore "va eseguito come root nella Shell del nodo Proxmox."

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
QUI=$(dirname "$(readlink -f "${BASH_SOURCE[0]:-/nessuno}")")
if [ -f "$QUI/scontrini.tar.gz" ]; then
  cp "$QUI/scontrini.tar.gz" "$TMP/scontrini.tar.gz"
else
  [ -n "${REPO:-}" ] || errore "manca REPO=UTENTE/NOME davanti al comando."
  curl -fsSL "https://github.com/$REPO/archive/HEAD.tar.gz" -o "$TMP/scontrini.tar.gz" \
    || errore "progetto $REPO non scaricabile: controlla il nome e che sia pubblico."
fi

# Archivio adatto al contenuto richiesto: se ce n'è uno solo lo usa, altrimenti chiede.
scegli_archivio() { # tipo di contenuto, domanda
  local nomi voci=() n
  mapfile -t nomi < <(pvesm status --content "$1" | awk 'NR > 1 && $3 == "active" {print $1}')
  case ${#nomi[@]} in
    0) errore "nessun archivio Proxmox attivo accetta \"$1\"." ;;
    1) echo "${nomi[0]}" ;;
    *)
      for n in "${nomi[@]}"; do voci+=("$n" ""); done
      whiptail --title "Spese e scontrini" --menu "$2" 18 60 8 "${voci[@]}" 3>&1 1>&2 2>&3 || errore "annullato."
      ;;
  esac
}
conferma() { whiptail --title "Spese e scontrini" --yesno "$1" 14 64 || errore "annullato."; }

ID=${1:-$(pct list | awk -v nome="$NOME" 'NR > 1 && $NF == nome && !visto++ {print $1}')}
if [ -n "$ID" ]; then
  pct status "$ID" | grep -q running || errore "la LXC $ID non esiste o è spenta."
  conferma "Installo o aggiorno il programma nella LXC $ID?"$'\n\n'"I dati già salvati restano."
else
  DISCO=${DISCO:-$(scegli_archivio rootdir "Dove metto il disco della LXC?")}
  TEMPLATE=${TEMPLATE:-$(scegli_archivio vztmpl "Dove scarico il modello Debian?")}
  ID=$(pvesh get /cluster/nextid | tr -d '"')
  conferma "Creo la LXC $ID ($NOME)?"$'\n\n'"Debian 13, $CORE core, 4 GB RAM, disco 8 GB su $DISCO"$'\n'"Rete $RETE con indirizzo automatico (DHCP)"$'\n'"Avvio insieme a Proxmox"
  pveam update >/dev/null || errore "elenco dei modelli non aggiornabile: controlla la rete del nodo."
  MODELLO=$(pveam available --section system | awk '$2 ~ /^debian-13-standard.*amd64/ {print $2}' | sort -V | tail -n 1)
  [ -n "$MODELLO" ] || errore "modello Debian 13 non trovato: aggiorna Proxmox."
  pveam list "$TEMPLATE" | grep -F "$MODELLO" >/dev/null || pveam download "$TEMPLATE" "$MODELLO"
  echo "Creo la LXC $ID..."
  pct create "$ID" "$TEMPLATE:vztmpl/$MODELLO" \
    --hostname "$NOME" --unprivileged 1 --features nesting=1 \
    --cores "$CORE" --cpuunits 50 --memory 4096 --swap 512 --rootfs "$DISCO:8" \
    --net0 "name=eth0,bridge=$RETE,ip=dhcp" --onboot 1
  pct start "$ID"
fi

echo "Attendo la rete nella LXC $ID..."
for _ in $(seq 30); do
  if pct exec "$ID" -- getent hosts deb.debian.org >/dev/null 2>&1; then pronta=1; break; fi
  sleep 2
done
[ "${pronta:-}" ] || errore "la LXC $ID non raggiunge Internet. Sistema la rete e rilancia lo stesso comando."

pct push "$ID" "$TMP/scontrini.tar.gz" /root/scontrini.tar.gz
# L'archivio di GitHub ha una cartella in più: si cerca dove è finito l'installatore.
pct exec "$ID" -- sh -c '
  set -e
  rm -rf /root/scontrini
  mkdir /root/scontrini
  tar -xzf /root/scontrini.tar.gz --no-same-owner -C /root/scontrini
  script=$(find /root/scontrini -path "*/proxmox/installa.sh")
  bash "$script"
  rm -rf /root/scontrini /root/scontrini.tar.gz
' || errore "installazione non riuscita. Dopo la correzione rilancia lo stesso comando."
