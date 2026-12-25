"""Synthetic stand-in for real recordings: macOS voices read every sentence.
Spanish voices reading English give a rough Spanish accent. NOT a substitute for people."""
import json, subprocess, pathlib
root = pathlib.Path(__file__).parent
out = root / "audio"; out.mkdir(exist_ok=True)
VOICES = {"rishi": "Rishi", "tara": "Tara", "monica": "Mónica", "paulina": "Paulina"}
for s in json.loads((root / "sentences.json").read_text()):
    for key, voice in VOICES.items():
        aiff = out / f"{s['id']}_{key}.aiff"
        subprocess.run(["say", "-v", voice, "-o", str(aiff), s["text"]], check=True)
        clean = out / f"{s['id']}_{key}_clean.wav"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(aiff), "-ar", "16000", "-ac", "1", str(clean)], check=True)
        # phone-in-a-room version: band-limited with pink noise underneath
        noisy = out / f"{s['id']}_{key}_noisy.wav"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(clean), "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.025:r=16000:seed=7",
            "-filter_complex", "[0]highpass=f=200,lowpass=f=3800[v];[v][1]amix=inputs=2:duration=first:normalize=0", "-ar", "16000", "-ac", "1", str(noisy)], check=True)
        aiff.unlink()
print(len(list(out.glob("*.wav"))), "clips")
