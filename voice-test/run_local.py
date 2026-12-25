"""Transcribe the clips with a local faster-whisper model (no key needed).
Usage: python3 -I run_local.py small results/whisper-small.json"""
import json, sys, pathlib, time
from faster_whisper import WhisperModel
root = pathlib.Path(__file__).parent
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", local_files_only=True, cpu_threads=8)
rows = []; t0 = time.time()
for f in sorted((root / "audio").glob("*.wav")):
    i, voice, condition = f.stem.split("_")
    segs, _ = model.transcribe(str(f), language="en", task="transcribe", beam_size=5,
                               condition_on_previous_text=False, temperature=0.0)
    rows.append({"id": i, "voice": voice, "condition": condition, "heard": " ".join(s.text.strip() for s in segs)})
out = root / sys.argv[2]; out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(rows, indent=1))
print(len(rows), "clips in", round(time.time() - t0), "s")
