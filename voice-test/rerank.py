"""Free transcription with the decoder's habit turned down.

Whisper proposes its five best transcripts. Each is scored with the real audio
and with silence, and re-ranked by (audio score - alpha * silence score). No
expected sentence is used. alpha 0 keeps the best audio score.

Usage: python3 -I rerank.py small results/rerank-small.json
"""
import json, math, pathlib, re, sys
import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio, pad_or_trim
from faster_whisper.tokenizer import Tokenizer

root = pathlib.Path(__file__).parent
sentences = {s["id"]: s for s in json.loads((root / "sentences.json").read_text())}
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", local_files_only=True, cpu_threads=8)
tok = Tokenizer(model.hf_tokenizer, model.model.is_multilingual, task="transcribe", language="en")
ALPHAS = (0, 0.1, 0.2, 0.3, 0.5)


def norm(t):  # same rules as score.py
    t = t.lower().replace("’", "'")
    for a, b in [("i'm", "i am"), ("i'll", "i will"), ("i've", "i have"), ("'ve", " have"), ("thief's", "thief has"),
                 ("thief'd", "thief had"), ("i'd", "i had"), ("t.v.", "tv"), ("television", "tv")]:
        t = t.replace(a, b)
    return " ".join(re.sub(r"[^a-z ]", " ", t).split())


def partner(i):
    n = int(i)
    return f"{n + 1 if n % 2 else n - 1:02d}"


def encode(audio):
    features = model.feature_extractor(audio)
    return model.encode(pad_or_trim(features)), min(len(audio) // 160, 3000)


def logprob(encoded, frames, tokens):
    result = model.model.align(encoded, tok.sot_sequence, [tokens], frames)[0]
    return sum(math.log(max(p, 1e-12)) for p in result.text_token_probs)


silence, _ = encode(np.zeros(16000 * 2, dtype=np.float32))
rows = []
for f in sorted((root / "audio").glob("*.wav")):
    i, voice, condition = f.stem.split("_")
    encoded, frames = encode(decode_audio(str(f)))
    result = model.model.generate(
        encoded, [tok.sot_sequence + [tok.no_timestamps]], beam_size=5, num_hypotheses=5, max_length=64
    )[0]
    guesses = []
    for ids in result.sequences_ids:
        ids = [t for t in ids if t < tok.eot]
        if ids:
            guesses.append(
                {"text": tok.decode(ids).strip(), "audio": logprob(encoded, frames, ids),
                 "silence": logprob(silence, frames, ids)}
            )
    rows.append({"id": i, "voice": voice, "condition": condition, "guesses": guesses})

out = root / sys.argv[2]
out.write_text(json.dumps(rows, indent=1))


def kind(row, text):
    s = sentences[row["id"]]
    if norm(text) == norm(s["text"]):
        return "kept"
    return "swapped" if norm(text) == norm(sentences[partner(row["id"])]["text"]) else "garbled"


for label, voices in (("Indian voices", {"rishi", "tara"}), ("all voices", None)):
    group = [r for r in rows if voices is None or r["voice"] in voices]
    for ok, name in ((False, "mistake spoken"), (True, "correct spoken")):
        sub = [r for r in group if sentences[r["id"]]["ok"] == ok]
        n = len(sub)
        oracle = sum(any(kind(r, g["text"]) == "kept" for g in r["guesses"]) for r in sub)
        print(f"\n{label}, {name} (n={n}); spoken sentence among the guesses: {100 * oracle / n:.0f}%")
        for alpha in ALPHAS:
            picks = [kind(r, max(r["guesses"], key=lambda g: g["audio"] - alpha * g["silence"])["text"]) for r in sub]
            share = {k: 100 * picks.count(k) / n for k in ("kept", "swapped", "garbled")}
            print(f"  alpha {alpha:<4}: kept {share['kept']:.0f}%  swapped {share['swapped']:.0f}%  garbled {share['garbled']:.0f}%")
