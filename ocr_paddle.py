"""Legge foto con PaddleOCR (PP-OCRv6 small su ONNX Runtime), senza usare Internet.

Uso: ocr_paddle.py CARTELLA_MODELLI
Per ogni riga {"file": ..., "lato": ...} su stdin scrive una riga {"esito": [...]} o {"errore": ...}.
"lato" è la misura massima, in pixel, dell'immagine usata per trovare il testo.
"""
import json
import os
import sys

# Le librerie possono scrivere messaggi su stdout: li si manda su stderr e si tiene a parte il canale vero.
risposte = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)

from paddleocr import PaddleOCR  # noqa: E402

modelli = sys.argv[1]
ocr = PaddleOCR(
    text_detection_model_name="PP-OCRv6_small_det",
    text_detection_model_dir=os.path.join(modelli, "det"),
    text_recognition_model_name="PP-OCRv6_small_rec",
    text_recognition_model_dir=os.path.join(modelli, "rec"),
    use_doc_orientation_classify=False,
    use_doc_unwarping=False,
    use_textline_orientation=False,
    device="cpu",
    engine="onnxruntime",
    engine_config={
        # In una LXC ONNX Runtime conterebbe i core del nodo, non quelli assegnati.
        "intra_op_num_threads": len(os.sched_getaffinity(0)),
        # Ogni foto ha misure diverse: senza riserva la memoria torna libera dopo ogni lettura.
        "enable_cpu_mem_arena": False,
    },
)


def leggi(file, lato):
    righe = []
    for pagina in ocr.predict(
        file,
        text_det_limit_side_len=lato,
        text_det_limit_type="max",
        text_rec_score_thresh=0.5,
    ):
        for testo, poligono in zip(pagina["rec_texts"], pagina["rec_polys"]):
            # Angoli in ordine: alto sinistra, alto destra, basso destra, basso sinistra.
            (x1, y1), (x2, y2), (x3, y3), (x4, y4) = [(float(x), float(y)) for x, y in poligono]
            if testo.strip():
                righe.append({
                    "t": testo.strip(),
                    "x": min(x1, x4),
                    "r": max(x2, x3),
                    "y": (y1 + y4) / 2,
                    "fineY": (y2 + y3) / 2,
                    "h": max(y4 - y1, y3 - y2),
                })
    return righe


for linea in sys.stdin:
    try:
        richiesta = json.loads(linea)
        risposta = {"esito": leggi(richiesta["file"], richiesta["lato"])}
    except Exception as e:  # una foto difettosa non deve spegnere il lettore
        risposta = {"errore": f"{type(e).__name__}: {e}"}
    print(json.dumps(risposta), file=risposte, flush=True)
