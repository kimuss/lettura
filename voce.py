"""Trascrive audio in italiano con Whisper (faster-whisper), senza usare Internet.

Uso: voce.py CARTELLA_MODELLO
Per ogni riga {"file": ...} su stdin scrive una riga {"esito": "testo"} o {"errore": ...}.
"""
import json
import os
import sys

# Le librerie possono scrivere messaggi su stdout: li si manda su stderr e si tiene a parte il canale vero.
risposte = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)

from faster_whisper import WhisperModel  # noqa: E402

modello = WhisperModel(
    sys.argv[1],
    device="cpu",
    compute_type="int8",
    cpu_threads=len(os.sched_getaffinity(0)),
    local_files_only=True,
)


def trascrivi(file):
    # Niente initial_prompt: con esempi di soli prezzi in euro "99 centesimi" diventava "99,00 €".
    segmenti, _ = modello.transcribe(
        file,
        language="it",
        vad_filter=True,  # scarta il silenzio, dove Whisper tende a inventare parole
        condition_on_previous_text=False,
    )
    return " ".join(s.text.strip() for s in segmenti)


for linea in sys.stdin:
    try:
        risposta = {"esito": trascrivi(json.loads(linea)["file"])}
    except Exception as e:  # un audio difettoso non deve spegnere il programma
        risposta = {"errore": f"{type(e).__name__}: {e}"}
    print(json.dumps(risposta), file=risposte, flush=True)
