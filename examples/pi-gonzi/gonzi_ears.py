#!/usr/bin/env python3
"""
Gonzi's ears on the kitchen Pi (2026-12): records one thing said into the Pi's
microphone (the C920 webcam) when the wall asks, and hands it back to the wall
page as a WAV. The wall sends it on to Gonzi through The Interface's server.

Chromium will not give a microphone to the wall's plain-http page, so the Pi
records instead. Nothing records until the wall's Gonzi button is tapped;
nothing is written to disk or logged.

It listens on 127.0.0.1 only and answers only the wall's own origin
(INTERFACE_ORIGINS), as the Pi helper does. Standard library only.

  POST /listen  record now; answers when you stop talking (a pause of
                {"pause": seconds}, default 2.5) with audio/wav, or 204 when
                nothing was said
  POST /stop    finish the recording now (it is still sent)
  POST /cancel  throw the recording away
  GET  /level   {"state": "idle" | "listening", "level": 0..1, "left": ms | null}
"""
import array
import io
import json
import math
import os
import subprocess
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("GONZI_EARS_PORT", "7783"))
ORIGINS = {o.strip() for o in os.environ.get("INTERFACE_ORIGINS", "http://192.168.1.85:7780").split(",") if o.strip()}
MIC = os.environ.get("GONZI_MIC", "").strip()
RATE = 16000
STEP = 1600  # 100 ms
MAX_SECONDS = 60
NO_SPEECH_SECONDS = 8

os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")

_lock = threading.Lock()
_now = {"state": "idle", "level": 0.0, "left": None}
_stop = threading.Event()
_cancel = threading.Event()


class PauseWatch:
    """The same rule as Gonzi's chat (web/src/voice.ts): the room is the quietest
    moment of the last 8 s, and a pause is judged against how loud you just spoke."""

    def __init__(self, pause_ms):
        self.pause_ms = pause_ms
        self.recent = []
        self.peak = 0.0
        self.spoken_ms = 0
        self.quiet_since = None

    def step(self, level, now_ms):
        self.recent.append(level)
        if len(self.recent) > 80:
            self.recent.pop(0)
        room = min(self.recent)
        self.peak = max(level, self.peak * 0.995)
        loud = max(0.01, room * 2, self.peak * 0.15)
        if level > loud:
            self.spoken_ms += 100
            self.quiet_since = None
            return "speaking"
        if self.spoken_ms < 300:
            return "waiting"
        if self.quiet_since is None:
            self.quiet_since = now_ms
        return "stop" if now_ms - self.quiet_since >= self.pause_ms else "quiet"

    def left(self, now_ms):
        return None if self.quiet_since is None else max(0, self.pause_ms - (now_ms - self.quiet_since))


def rms(samples):
    if not samples:
        return 0.0
    return math.sqrt(sum(s * s for s in samples) / len(samples)) / 32768.0


def mic():
    args = ["pw-record", "--rate", str(RATE), "--channels", "1", "--format", "s16", "--latency", "100ms"]
    if MIC:
        args += ["--target", MIC]
    return subprocess.Popen(args + ["-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)


def record(pause_s):
    """Raw PCM from now until a pause, a stop or the time limit; None if nothing was said or it was cancelled."""
    _stop.clear()
    _cancel.clear()
    watch = PauseWatch(int(pause_s * 1000)) if pause_s > 0 else None
    proc = mic()
    pcm = bytearray()
    t0 = time.monotonic()
    spoke = False
    try:
        while True:
            want = STEP * 2
            chunk = b""
            while len(chunk) < want:
                part = proc.stdout.read(want - len(chunk))
                if not part:
                    raise OSError("the microphone stopped")
                chunk += part
            pcm += chunk
            samples = array.array("h", chunk)
            level = rms(samples)
            now_ms = (time.monotonic() - t0) * 1000
            step = watch.step(level, now_ms) if watch else ("speaking" if level > 0.01 else "waiting")
            spoke = spoke or step == "speaking"
            with _lock:
                _now.update(state="listening", level=round(min(1.0, level * 6), 3), left=watch.left(now_ms) if watch else None)
            if _cancel.is_set():
                return None
            if _stop.is_set() or step == "stop" or now_ms >= MAX_SECONDS * 1000:
                break
            if not spoke and now_ms >= NO_SPEECH_SECONDS * 1000:
                return None
    finally:
        proc.kill()
        with _lock:
            _now.update(state="idle", level=0.0, left=None)
    return bytes(pcm) if spoke else None


def as_wav(pcm):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm)
    return out.getvalue()


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type")
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send(self, code, body=None, kind="application/json"):
        data = b"" if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
        self.send_response(code)
        self._cors()
        self.send_header("Cache-Control", "no-store")
        if data:
            self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.headers.get("Origin") and self.headers.get("Origin") not in ORIGINS:
            return self._send(403, {"error": "not this origin"})
        if self.path == "/level":
            with _lock:
                return self._send(200, dict(_now))
        self._send(404, {"error": "no such route"})

    def do_POST(self):
        if self.headers.get("Origin") not in ORIGINS or "application/json" not in self.headers.get("Content-Type", ""):
            return self._send(403, {"error": "not this origin"})
        try:
            body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", "0")), 256)) or b"{}")
        except ValueError:
            body = {}
        if self.path == "/stop":
            _stop.set()
            return self._send(200, {"ok": True})
        if self.path == "/cancel":
            _cancel.set()
            return self._send(200, {"ok": True})
        if self.path != "/listen":
            return self._send(404, {"error": "no such route"})
        with _lock:
            if _now["state"] == "listening":
                return self._send(409, {"error": "already listening"})
            _now["state"] = "listening"
        pause = body.get("pause", 2.5) if isinstance(body, dict) else 2.5
        pause = min(6.0, max(0.0, float(pause))) if isinstance(pause, (int, float)) else 2.5
        try:
            pcm = record(pause)
        except OSError:
            with _lock:
                _now.update(state="idle", level=0.0, left=None)
            return self._send(503, {"error": "no microphone: plug one in"})
        if not pcm:
            return self._send(204)
        self._send(200, as_wav(pcm), "audio/wav")

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
