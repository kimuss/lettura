#!/usr/bin/env bash
# Da eseguire dentro la LXC Debian, come root. Rilanciarlo aggiorna il programma; i dati restano.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive

ORIGINE=$(dirname "$(dirname "$(readlink -f "$0")")")
APP=/opt/scontrini
DATI=/var/lib/scontrini
# Cambiare la sigla finale se cambiano pacchetti o modelli: l'aggiornamento li reinstalla.
VERSIONE_OCR=3.8.0-1
OCR=/opt/scontrini-ocr/$VERSIONE_OCR
VERSIONE_VOCE=1.2.1-2
VOCE=/opt/scontrini-voce/$VERSIONE_VOCE
CERT=/etc/scontrini
TMP=$(mktemp -d)
PROVA=$(mktemp -d)
trap 'rm -rf "$TMP" "$PROVA"' EXIT

echo "== Pacchetti"
# Da Debian 13 questa libreria ha un altro nome.
GLIB=libglib2.0-0t64
[ "$(. /etc/os-release; echo "$VERSION_ID")" != 12 ] || GLIB=libglib2.0-0
PACCHETTI="ca-certificates curl xz-utils libatomic1 python3-venv openssl poppler-utils libgl1 $GLIB"
# shellcheck disable=SC2086
if ! dpkg -s $PACCHETTI >/dev/null 2>&1; then
  apt-get update -q
  apt-get install -y -q --no-install-recommends $PACCHETTI
fi

# Il Node.js di Debian è troppo vecchio: si usa quello ufficiale, controllandone l'impronta.
echo "== Node.js"
case $(dpkg --print-architecture) in
  amd64) ARCH=x64 ;;
  arm64) ARCH=arm64 ;;
  *) echo "Processore non supportato." >&2; exit 1 ;;
esac
SITO=https://nodejs.org/dist/latest-v24.x
curl -fsSL "$SITO/SHASUMS256.txt" -o "$TMP/somme"
FILE=$(awk -v fine="-linux-$ARCH.tar.xz" 'index($2, fine) {print $2}' "$TMP/somme")
VERSIONE=$(echo "$FILE" | cut -d- -f2)
if [ "$(node --version 2>/dev/null || true)" != "$VERSIONE" ]; then
  curl -fsSL "$SITO/$FILE" -o "$TMP/$FILE"
  (cd "$TMP" && grep -F "  $FILE" somme | sha256sum -c -)
  tar -xJf "$TMP/$FILE" -C /usr/local --strip-components=1 --no-same-owner
fi
node --version

# PaddleOCR su ONNX Runtime: non serve PaddlePaddle, molto più pesante.
scarica_modello() { # cartella, progetto, revisione, poi coppie: file impronta
  local cartella=$1 indirizzo="https://huggingface.co/$2/resolve/$3"
  shift 3
  mkdir -p "$cartella"
  while [ $# -gt 0 ]; do
    curl -fsSL --retry 3 "$indirizzo/$1" -o "$cartella/$1"
    (cd "$cartella" && echo "$2  $1" | sha256sum -c -)
    shift 2
  done
}
if [ ! -f "$OCR/pronto" ]; then
  echo "== PaddleOCR (alcuni minuti)"
  rm -rf "$OCR"
  python3 -m venv "$OCR"
  "$OCR/bin/pip" install -q --no-cache-dir --disable-pip-version-check paddleocr==3.8.0 onnxruntime==1.32.0
  scarica_modello "$OCR/modelli/det" PaddlePaddle/PP-OCRv6_small_det_onnx 28fe5895c24fd108c19eb3e8479f4ab385fbfc62 \
    inference.onnx d73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e \
    inference.yml 193f435274bf9f0b5f71a929bbfbcf148282df7e633b34e7c373e8f44741b516
  scarica_modello "$OCR/modelli/rec" PaddlePaddle/PP-OCRv6_small_rec_onnx b8f84f0b80c529de40b4fbb3544b84fa7233a513 \
    inference.onnx 5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634 \
    inference.yml ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1
  chmod -R go=rX "$OCR"
  touch "$OCR/pronto"
fi

# Whisper per la dettatura, in un ambiente separato da PaddleOCR.
if [ ! -f "$VOCE/pronto" ]; then
  echo "== Whisper (alcuni minuti, circa 500 MB)"
  rm -rf "$VOCE"
  python3 -m venv "$VOCE"
  # av fissato: dalla versione 19 manca un'opzione che faster-whisper 1.2.1 usa per aprire l'audio.
  "$VOCE/bin/pip" install -q --no-cache-dir --disable-pip-version-check faster-whisper==1.2.1 av==16.1.0
  scarica_modello "$VOCE/modello" Systran/faster-whisper-small 536b0662742c02347bc0e980a01041f333bce120 \
    config.json b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828 \
    tokenizer.json fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab \
    vocabulary.txt 34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913 \
    model.bin 3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671
  chmod -R go=rX "$VOCE"
  touch "$VOCE/pronto"
fi

echo "== Prova del programma"
id scontrini >/dev/null 2>&1 || useradd --system --home-dir "$DATI" --shell /usr/sbin/nologin scontrini
rm -rf "$APP.nuovo"
cp -r "$ORIGINE" "$APP.nuovo"
chown -R root:root "$APP.nuovo"
chmod -R u=rwX,go=rX "$APP.nuovo"
# Se un test fallisce lo script si ferma qui e la versione già installata resta in funzione.
chown scontrini "$PROVA"
(cd "$APP.nuovo" && runuser -u scontrini -- env TZ=Europe/Rome TMPDIR="$PROVA" OCR_PADDLE="$OCR" WHISPER="$VOCE" node --test)

IP=$(hostname -I | awk '{print $1}')
# Certificato fatto in casa: serve perché i browser danno il microfono solo a pagine HTTPS.
if [ ! -f "$CERT/cert.pem" ]; then
  mkdir -p "$CERT"
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 \
    -subj "/CN=scontrini" -addext "subjectAltName=IP:$IP,DNS:scontrini" \
    -keyout "$CERT/chiave.pem" -out "$CERT/cert.pem" 2>/dev/null
  chown root:scontrini "$CERT/chiave.pem"
  chmod 640 "$CERT/chiave.pem"
fi

echo "== Servizio"
cat > /etc/systemd/system/scontrini.service <<UNIT
[Unit]
Description=Spese e scontrini
After=network-online.target
Wants=network-online.target

[Service]
User=scontrini
WorkingDirectory=$APP
Environment=DATI=$DATI PORTA=3000 TZ=Europe/Rome OCR_PADDLE=$OCR WHISPER=$VOCE CERTIFICATO=$CERT PORTA_SICURA=3443
ExecStart=/usr/local/bin/node server.js
Restart=on-failure
RestartSec=5
StateDirectory=scontrini
StateDirectoryMode=0700
UMask=0077
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl stop scontrini
rm -rf "$APP"
mv "$APP.nuovo" "$APP"
systemctl enable -q scontrini
systemctl start scontrini

for _ in $(seq 20); do
  if curl -fs -o /dev/null http://127.0.0.1:3000/; then
    find /opt/scontrini-ocr -mindepth 1 -maxdepth 1 ! -name "$VERSIONE_OCR" -exec rm -rf {} +
    find /opt/scontrini-voce -mindepth 1 -maxdepth 1 ! -name "$VERSIONE_VOCE" -exec rm -rf {} +
    echo
    echo "Pronto."
    echo "  Indirizzo: https://$IP:3443  (con dettatura; il browser avvisa che il certificato non è riconosciuto)"
    echo "             http://$IP:3000   (senza dettatura)"
    echo "  Impronta del certificato: $(openssl x509 -in "$CERT/cert.pem" -noout -fingerprint -sha256 | cut -d= -f2)"
    echo "  Codice:    $(cat "$DATI/codice.txt")"
    echo "  Chiave per Home Assistant: nel file $DATI/chiave-assistente.txt"
    exit 0
  fi
  sleep 1
done
echo "Il servizio non risponde:" >&2
journalctl -u scontrini -n 30 --no-pager >&2
exit 1
