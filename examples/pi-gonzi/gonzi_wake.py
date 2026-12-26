#!/usr/bin/env python3
"""
Always-on "Hey Gonzi" listener on the kitchen Pi (127.0.0.1:7784).

Uses the microphone chosen in the wall's Settings (the same
~/.config/gonzi-ears.json as gonzi_ears.py). Never the Pi's default, which is
the Altec speaker's Bluetooth mic and drops playback to phone-call quality.

Does not record or fire while gonzi-ears is listening (a tap) or testing.
POST /pause covers Gonzi talking back so his own voice does not wake him.

The wall hook (Hey Gonzi = tap) is separate: poll GET /heard and POST /ack.

Voices taught with gonzi_voices.py can also wake him when the general model is
unsure; they never stop anyone else from waking him.

  GET  /status  ready, model, mic, paused, ears, heard, score, and recent tries
                (the last times the score rose, for tuning GONZI_WAKE_THRESHOLD)
  GET  /heard   {heard, at}  — does not clear
  POST /ack     clear the last hearing
  POST /pause   {"ms": 8000} or {"off": true}
"""
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from gonzi_ears import ORIGINS, RATE, chosen, mics  # noqa: E402

PORT = int(os.environ.get("GONZI_WAKE_PORT", "7784"))
EARS = os.environ.get("GONZI_EARS_URL", "http://127.0.0.1:7783")
MODEL_PATH = Path(os.environ.get("GONZI_WAKE_MODEL", str(HERE / "models" / "hey_gonzi.onnx"))).expanduser()
# 0.15 for two frames running (2026-12: real calls in the kitchen were peaking at 0.18-0.19,
# under the old 0.2, which gave no false wakes in 10.7 h of held-out speech and noise). Real
# voices score well under the 0.9 the computer voices it was trained on do.
THRESHOLD = float(os.environ.get("GONZI_WAKE_THRESHOLD", "0.15"))
COOLDOWN = float(os.environ.get("GONZI_WAKE_COOLDOWN", "2.5"))
CHUNK = 1280  # 80 ms at 16 kHz, openWakeWord's frame

os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")

_lock = threading.Lock()
_paused_until = 0.0
_heard_at = None
_score = 0.0
_recent = []  # [[time, best score]] of the last near or full hearings; numbers only, no audio
_ready = False
_error = None


def ears_busy():
    """True while a tap recording or mic test holds the microphone."""
    try:
        # /level, not /status: /status asks PipeWire for every microphone, far too much to do all day.
        with urllib.request.urlopen(EARS + "/level", timeout=0.4) as r:
            state = json.load(r).get("state")
        return state in ("listening", "testing")
    except (OSError, ValueError, urllib.error.URLError):
        return False


def paused():
    return time.monotonic() < _paused_until


def wake_mic(found=None):
    """The wall-chosen mic, never Bluetooth. Always-on capture on the Altec
    speaker's mic drops playback to phone-call quality."""
    found = mics() if found is None else found
    want = chosen()
    for m in found:
        if m["name"] == want and not m["bluetooth"]:
            return m
    usb = [m for m in found if not m["bluetooth"] and "usb" in m["name"]]
    wired = [m for m in found if not m["bluetooth"]]
    return (usb or wired or [None])[0]


ECHO = "gonzi_echo"  # gonzi-echo.service: the microphone with the speaker's own sound taken out
ECHO_CONF = HERE / "gonzi-echo.conf"


def echoed(mic):
    """The echo-cancelled source, when it is running and is made from this microphone; else None."""
    import subprocess
    try:
        if f'"{mic}"' not in ECHO_CONF.read_text():
            return None
        found = subprocess.run(["pw-cli", "info", ECHO], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    return ECHO if found.strip() else None


def capture():
    m = wake_mic()
    if not m:
        raise OSError("no microphone")
    import subprocess
    args = [
        "pw-record", "--target", echoed(m["name"]) or m["name"],
        # Stay on it: when a Bluetooth speaker connects, the stream was moved to its microphone,
        # which also drops the speaker to phone-call quality.
        "-P", "{ node.dont-move = true node.dont-reconnect = true }",
        "--rate", str(RATE), "--channels", "1", "--format", "s16", "--latency", "80ms", "-",
    ]
    return subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)


def load_model():
    if not MODEL_PATH.is_file():
        raise FileNotFoundError(f"wake model missing: {MODEL_PATH}")
    from openwakeword.model import Model
    try:
        return Model(wakeword_models=[str(MODEL_PATH)], inference_framework="onnx")
    except TypeError:
        # openwakeword 0.4, the newest that installs on the Pi's Python.
        return Model(wakeword_model_paths=[str(MODEL_PATH)])


def forget(model):
    """Push out what the model last heard, so it cannot fire again on it after a pause."""
    import numpy as np
    silence = np.zeros(CHUNK, dtype=np.int16)
    for _ in range(40):
        model.predict(silence)


def score_of(pred):
    if not pred:
        return 0.0
    if "hey_gonzi" in pred:
        return float(pred["hey_gonzi"])
    return float(max(pred.values()))


VOICES = Path(os.environ.get("GONZI_VOICES", str(HERE / "voices"))).expanduser()
# The general model must at least stir before a taught voice is asked about.
STIR = float(os.environ.get("GONZI_WAKE_STIR", "0.02"))

_voices = (None, None, 0.0)  # (file time, verifier, how sure it must be)


def taught():
    """The voices learned by gonzi_voices.py and how sure to be, or (None, 0); read again when retrained."""
    global _voices
    try:
        at = (VOICES / "verifier.json").stat().st_mtime
    except OSError:
        _voices = (None, None, 0.0)
        return None, 0.0
    if at != _voices[0]:
        try:
            import pickle
            bar = float(json.loads((VOICES / "verifier.json").read_text())["bar"])
            _voices = (at, pickle.loads((VOICES / "verifier.pkl").read_bytes()), bar)
        except Exception as e:
            print(f"voices not loaded: {e}", file=sys.stderr)
            _voices = (at, None, 0.0)
    return _voices[1], _voices[2]


def known_voice(model, value):
    """How sure a taught voice is that this was the call, 0..1."""
    verifier, _ = taught()
    if verifier is None or value < STIR:
        return 0.0
    try:
        return float(verifier.predict_proba(model.preprocessor.get_features(model.model_inputs["hey_gonzi"]))[0][-1])
    except Exception:
        return 0.0


def is_call(value, voice, bar):
    """One frame's verdict: the general model, or a voice it was taught."""
    return value >= THRESHOLD or (bar > 0 and value >= STIR and voice >= bar)


def listen_loop():
    global _ready, _error, _score, _heard_at
    model = None
    proc = None
    last_fire = 0.0
    streak = 0
    try:
        model = load_model()
        with _lock:
            _ready = True
            _error = None
    except Exception as e:
        with _lock:
            _ready = False
            _error = str(e)
        while True:
            time.sleep(5)
            try:
                model = load_model()
                with _lock:
                    _ready = True
                    _error = None
                break
            except Exception as e:
                with _lock:
                    _error = str(e)

    import numpy as np

    while True:
        if paused() or ears_busy():
            if proc is not None:
                proc.kill()
                proc = None
            time.sleep(0.12)
            continue
        if proc is None:
            try:
                forget(model)
                proc = capture()
            except OSError:
                time.sleep(1)
                continue
        want = CHUNK * 2
        chunk = b""
        while len(chunk) < want:
            part = proc.stdout.read(want - len(chunk)) if proc.stdout else b""
            if not part:
                proc.kill()
                proc = None
                break
            chunk += part
        if proc is None or len(chunk) < want:
            continue
        audio = np.frombuffer(chunk, dtype=np.int16)
        try:
            pred = model.predict(audio)
        except Exception:
            continue
        value = score_of(pred)
        voice = known_voice(model, value)
        bar = taught()[1]
        now = time.monotonic()
        with _lock:
            _score = round(value, 3)
            if value >= 0.03:
                if _recent and time.time() - _recent[-1][0] < 2:
                    _recent[-1][1] = max(_recent[-1][1], _score)
                else:
                    _recent.append([round(time.time()), _score])
                    del _recent[:-20]
        if is_call(value, voice, bar):
            streak += 1
        else:
            streak = 0
        if streak >= 2 and now - last_fire >= COOLDOWN and not paused() and not ears_busy():
            last_fire = now
            streak = 0
            with _lock:
                _heard_at = time.time()


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type")
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send(self, code, body=None):
        data = b"" if body is None else json.dumps(body).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Cache-Control", "no-store")
        if data:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def _origin_ok(self):
        origin = self.headers.get("Origin")
        return not origin or origin in ORIGINS

    def do_GET(self):
        if not self._origin_ok():
            return self._send(403, {"error": "not this origin"})
        # Asked twice a second by the wall, so it does no work.
        if self.path == "/heard":
            with _lock:
                return self._send(200, {"heard": _heard_at is not None, "at": _heard_at})
        if self.path != "/status":
            return self._send(404, {"error": "no such route"})
        found = mics()
        m = wake_mic(found)
        with _lock:
            heard_at = _heard_at
            body = {
                "ready": _ready,
                "model": str(MODEL_PATH) if MODEL_PATH.is_file() else None,
                "error": _error,
                "mic": m["name"] if m else None,
                "paused": paused(),
                "ears": "busy" if ears_busy() else "idle",
                "heard": heard_at is not None,
                "at": heard_at,
                "score": _score,
                "recent": list(_recent),
                "voices": sorted(d.name for d in VOICES.glob("*") if d.is_dir()),
            }
        self._send(200, body)

    def do_POST(self):
        origin = self.headers.get("Origin")
        if origin and origin not in ORIGINS:
            return self._send(403, {"error": "not this origin"})
        if origin and "application/json" not in self.headers.get("Content-Type", ""):
            return self._send(403, {"error": "not this origin"})
        try:
            body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", "0")), 256)) or b"{}")
        except ValueError:
            body = {}
        global _paused_until, _heard_at
        if self.path == "/ack":
            with _lock:
                _heard_at = None
            return self._send(200, {"ok": True})
        if self.path == "/pause":
            if isinstance(body, dict) and body.get("off"):
                _paused_until = 0.0
                return self._send(200, {"ok": True, "paused": False})
            ms = 8000
            if isinstance(body, dict) and isinstance(body.get("ms"), (int, float)):
                ms = max(0, min(60000, float(body["ms"])))
            _paused_until = time.monotonic() + (ms / 1000.0)
            return self._send(200, {"ok": True, "paused": True, "ms": ms})
        self._send(404, {"error": "no such route"})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    threading.Thread(target=listen_loop, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
