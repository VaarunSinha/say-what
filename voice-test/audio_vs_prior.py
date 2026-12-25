"""Who does the "correcting": the audio or the decoder's language habit?

For every clip, score the sentence that was spoken against its partner (the same
sentence with the mistake added or removed), twice: with the real audio and with
silence. The silent score is the decoder's habit alone. Then try subtracting a
share (alpha) of that habit from the audio score.

This is a forced choice between two known sentences, so it is a diagnostic, not
a transcription method.

Usage: python3 -I audio_vs_prior.py small results/audio-vs-prior-small.json
"""
import json, math, pathlib, sys
import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio, pad_or_trim
from faster_whisper.tokenizer import Tokenizer

root = pathlib.Path(__file__).parent
sentences = {s["id"]: s for s in json.loads((root / "sentences.json").read_text())}
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", local_files_only=True, cpu_threads=8)
tok = Tokenizer(model.hf_tokenizer, model.model.is_multilingual, task="transcribe", language="en")


def partner(i):  # sentences are listed in right/mistake pairs
    n = int(i)
    return f"{n + 1 if n % 2 else n - 1:02d}"


def encode(audio):
    features = model.feature_extractor(audio)
    return model.encode(pad_or_trim(features)), min(len(audio) // 160, 3000)


def logprob(encoded, frames, text):
    tokens = tok.encode(" " + text)
    result = model.model.align(encoded, tok.sot_sequence, [tokens], frames)[0]
    return sum(math.log(max(p, 1e-12)) for p in result.text_token_probs)


silence, _ = encode(np.zeros(16000 * 2, dtype=np.float32))
habit = {}
rows = []
for f in sorted((root / "audio").glob("*.wav")):
    i, voice, condition = f.stem.split("_")
    encoded, frames = encode(decode_audio(str(f)))
    row = {"id": i, "voice": voice, "condition": condition, "mistake": not sentences[i]["ok"]}
    for name, j in (("said", i), ("other", partner(i))):
        text = sentences[j]["text"]
        if (text, frames) not in habit:
            habit[(text, frames)] = logprob(silence, frames, text)
        row[name + "_audio"] = logprob(encoded, frames, text)
        row[name + "_silence"] = habit[(text, frames)]
    rows.append(row)

out = root / sys.argv[2]
out.write_text(json.dumps(rows, indent=1))

indian = {"rishi", "tara"}
print(f"{len(rows)} clips. Share where the spoken sentence outscores its partner:")
for label, voices in (("Indian voices", indian), ("all voices", None)):
    group = [r for r in rows if voices is None or r["voice"] in voices]
    for mistake, kind in ((True, "mistake spoken"), (False, "correct spoken")):
        sub = [r for r in group if r["mistake"] == mistake]
        silent = sum(r["said_silence"] > r["other_silence"] for r in sub)
        print(f"\n{label}, {kind} (n={len(sub)})\n  silence only: {100 * silent / len(sub):.0f}%")
        for alpha in (0, 0.25, 0.5, 0.75, 1.0):
            win = sum(
                (r["said_audio"] - alpha * r["said_silence"]) > (r["other_audio"] - alpha * r["other_silence"])
                for r in sub
            )
            print(f"  alpha {alpha:<4}: {100 * win / len(sub):.0f}%")
