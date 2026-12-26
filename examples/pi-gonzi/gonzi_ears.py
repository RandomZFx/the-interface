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
  POST /duck    {"on": bool}: the Pi's other sound down, or back (gonzi_duck.py)
  POST /test    {"seconds": 6}: the meter runs, nothing is kept (Settings' mic test)
  POST /mic     {"name": node name}: record from this microphone from now on
  POST /gain    {"level": 0..100}: the chosen microphone's input level
  GET  /level   {"state": "idle" | "listening" | "testing", "level": 0..1, "left": ms | null}
  GET  /status  the microphones the Pi has, which one Gonzi uses, its input level

Which microphone: the one chosen in the wall's Settings (kept in
~/.config/gonzi-ears.json), else the first USB one. A Bluetooth speaker's own
microphone is used only when chosen: recording through it turns the speaker's
music down to phone-call quality. The Pi's default microphone is left alone.
"""
import array
import io
import json
import math
import os
import re
import subprocess
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gonzi_duck import Ducker  # noqa: E402

PORT = int(os.environ.get("GONZI_EARS_PORT", "7783"))
ORIGINS = {o.strip() for o in os.environ.get("INTERFACE_ORIGINS", "http://192.168.4.2:7780").split(",") if o.strip()}
CONFIG = os.path.expanduser("~/.config/gonzi-ears.json")
RATE = 16000
STEP = 1600  # 100 ms
MAX_SECONDS = 60
NO_SPEECH_SECONDS = 8
SPEECH = 0.5  # how sure the detector must be that a step holds a voice

os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")

_lock = threading.Lock()
_now = {"state": "idle", "level": 0.0, "left": None}
_stop = threading.Event()
_cancel = threading.Event()
_duck = Ducker()
_vad = False  # not looked for yet


class PauseWatch:
    """When you have stopped talking. With the speech detector, only a voice counts
    (not a fan, a pan or a hum), and only one near as loud as your own, so chatter
    across the room does not keep him listening. Without it, the rule of Gonzi's
    chat (web/src/voice.ts): the room is the quietest moment of the last 8 s."""

    def __init__(self, pause_ms):
        self.pause_ms = pause_ms
        self.recent = []
        self.peak = 0.0
        self.spoken_ms = 0
        self.quiet_since = None

    def step(self, level, now_ms, speech=None):
        """level: loudness 0..1; speech: how sure the detector is that it is a voice, or None without one."""
        self.recent.append(level)
        if len(self.recent) > 80:
            self.recent.pop(0)
        room = min(self.recent)
        if speech is None:
            self.peak = max(level, self.peak * 0.995)
            talking = level > max(0.01, room * 2, self.peak * 0.15)
        else:
            voice = speech >= SPEECH
            # Only a voice sets how loud "you" are: a slammed door must not.
            self.peak = max(level if voice else 0.0, self.peak * 0.995)
            talking = voice and level > max(0.008, self.peak * 0.15)
        if talking:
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


def detector():
    """Silero's speech detector, which openWakeWord brings with it, as a function of
    one step's samples giving 0..1; None where it is not installed."""
    global _vad
    if _vad is False:
        try:
            import numpy as np
            from openwakeword.vad import VAD
            _vad = (VAD(), np)
        except Exception as e:  # ears still work, by loudness alone
            print(f"no speech detector: {e}", file=sys.stderr)
            _vad = None
    if _vad is None:
        return None
    model, np = _vad
    model.reset_states()
    return lambda chunk: float(model.predict(np.frombuffer(chunk, dtype=np.int16), frame_size=800))


def rms(samples):
    if not samples:
        return 0.0
    return math.sqrt(sum(s * s for s in samples) / len(samples)) / 32768.0


def _run(args, timeout=5):
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""


def chosen():
    try:
        with open(CONFIG) as f:
            name = json.load(f).get("mic")
        return name if isinstance(name, str) else None
    except (OSError, ValueError):
        return None


def mics():
    """Every microphone PipeWire has: [{id, name, label, bluetooth}]."""
    try:
        dump = json.loads(_run(["pw-dump"], timeout=8) or "[]")
    except ValueError:
        dump = []
    out = []
    for o in dump:
        props = ((o.get("info") or {}).get("props")) or {}
        # gonzi_echo is the wake word's echo-cancelled copy of a microphone, not one to choose.
        if props.get("media.class") != "Audio/Source" or props.get("node.name") == "gonzi_echo":
            continue
        name = props.get("node.name") or ""
        label = props.get("node.nick") or props.get("node.description") or name
        label = re.sub(r"\s+(Analog|Digital)\s+(Stereo|Mono|Surround.*)$", "", label)
        out.append({"id": o.get("id"), "name": name, "label": label, "bluetooth": name.startswith("bluez_")})
    return out


def current(found=None):
    """The microphone Gonzi records from, or None when the Pi has none it may use."""
    found = mics() if found is None else found
    want = chosen()
    for m in found:
        if m["name"] == want:
            return m
    usb = [m for m in found if not m["bluetooth"] and "usb" in m["name"]]
    wired = [m for m in found if not m["bluetooth"]]
    return (usb or wired or [None])[0]


def gain(m):
    if not m:
        return None
    hit = re.search(r"Volume:\s*([0-9.]+)", _run(["wpctl", "get-volume", str(m["id"])]))
    return round(float(hit.group(1)) * 100) if hit else None


_last_mic = None  # (microphone, when): finding it asks PipeWire for everything, which delays the recording
MIC_KEEP_S = 30


def quick_mic():
    """The microphone to record from, remembered briefly so recording starts sooner."""
    global _last_mic
    if _last_mic and time.monotonic() - _last_mic[1] < MIC_KEEP_S and chosen() in (None, _last_mic[0]["name"]):
        return _last_mic[0]
    m = current()
    _last_mic = (m, time.monotonic()) if m else None
    return m


def mic():
    m = quick_mic()
    if not m:
        raise OSError("no microphone")
    args = ["pw-record", "--target", m["name"], "--rate", str(RATE), "--channels", "1", "--format", "s16", "--latency", "100ms"]
    return subprocess.Popen(args + ["-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)


def record(pause_s, test_s=0):
    """Raw PCM from now until a pause, a stop or the time limit; None if nothing was said or it was cancelled.
    With test_s, only the meter runs, for that long, and nothing is kept."""
    _stop.clear()
    _cancel.clear()
    watch = PauseWatch(int(pause_s * 1000)) if pause_s > 0 and not test_s else None
    hear = detector() if watch else None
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
                    global _last_mic
                    _last_mic = None
                    raise OSError("the microphone stopped")
                chunk += part
            if not test_s:
                pcm += chunk
            samples = array.array("h", chunk)
            level = rms(samples)
            now_ms = (time.monotonic() - t0) * 1000
            step = watch.step(level, now_ms, hear(chunk) if hear else None) if watch else ("speaking" if level > 0.01 else "waiting")
            spoke = spoke or step == "speaking"
            with _lock:
                _now.update(state="testing" if test_s else "listening", level=round(min(1.0, level * 6), 3), left=watch.left(now_ms) if watch else None)
            if _cancel.is_set() or (test_s and now_ms >= test_s * 1000):
                return None
            if _stop.is_set() or step == "stop" or now_ms >= MAX_SECONDS * 1000:
                break
            if not spoke and not test_s and now_ms >= NO_SPEECH_SECONDS * 1000:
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
        if self.path == "/status":
            found = mics()
            m = current(found)
            with _lock:
                state = _now["state"]
            return self._send(200, {"mics": [{"name": x["name"], "label": x["label"], "bluetooth": x["bluetooth"]} for x in found], "mic": m["name"] if m else None, "gain": gain(m), "state": state})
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
        if self.path == "/duck":
            _duck.set(isinstance(body, dict) and body.get("on") is True)
            return self._send(200, {"ok": True})
        if self.path == "/mic":
            name = body.get("name") if isinstance(body, dict) else None
            if not any(m["name"] == name for m in mics()):
                return self._send(400, {"error": "no such microphone"})
            os.makedirs(os.path.dirname(CONFIG), exist_ok=True)
            with open(CONFIG, "w") as f:
                json.dump({"mic": name}, f)
            return self._send(200, {"ok": True})
        if self.path == "/gain":
            level = body.get("level") if isinstance(body, dict) else None
            m = current()
            if not m or not isinstance(level, (int, float)):
                return self._send(400, {"error": "no microphone, or no level"})
            _run(["wpctl", "set-volume", str(m["id"]), f"{max(0, min(100, level)) / 100:.2f}"])
            return self._send(200, {"ok": True, "gain": gain(m)})
        if self.path == "/test":
            with _lock:
                if _now["state"] != "idle":
                    return self._send(409, {"error": "the microphone is busy"})
                _now["state"] = "testing"
            seconds = body.get("seconds", 6) if isinstance(body, dict) else 6
            seconds = min(15.0, max(1.0, float(seconds))) if isinstance(seconds, (int, float)) else 6.0
            def run():
                try:
                    record(0, seconds)
                except OSError:
                    with _lock:
                        _now.update(state="idle", level=0.0, left=None)
            threading.Thread(target=run, daemon=True).start()
            return self._send(200, {"ok": True})
        if self.path != "/listen":
            return self._send(404, {"error": "no such route"})
        with _lock:
            if _now["state"] != "idle":
                return self._send(409, {"error": "the microphone is busy"})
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
    threading.Thread(target=_duck.watch, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
