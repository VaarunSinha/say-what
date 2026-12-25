#!/usr/bin/env python3
"""Local speech-to-text for `npm run dev`. Nothing leaves this machine.

Uses a faster-whisper model that is already downloaded (default: small). This is
weaker than the Whisper large-v3-turbo used in production, so don't judge the
game's hearing by it.

Run: python3 -I dev/local_stt.py [model]
"""
import io
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from faster_whisper import WhisperModel

PORT = 8788
MAX_BYTES = 600_000
MODEL = sys.argv[1] if len(sys.argv) > 1 else "small"

model = WhisperModel(MODEL, device="cpu", compute_type="int8", local_files_only=True)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("content-length") or 0)
        if self.path != "/transcribe" or not 0 < length <= MAX_BYTES:
            return self.send_error(400)
        audio = io.BytesIO(self.rfile.read(length))  # held in memory, never saved
        try:
            segments, info = model.transcribe(
                audio, language="en", beam_size=5, condition_on_previous_text=False
            )
            text = " ".join(s.text.strip() for s in segments)
        except Exception as error:  # unreadable audio
            return self.send_error(500, str(error)[:100])
        body = json.dumps({"text": text, "duration": info.duration}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"Local speech server on http://127.0.0.1:{PORT} (model: {MODEL})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
