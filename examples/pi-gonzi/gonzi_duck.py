"""
Mutes the Pi's other sound while Gonzi listens and talks, so the microphone
does not pick up the music, and brings it back after: Spotify, AirPlay, anything else playing through PipeWire. The wall's own
browser is left alone, because Gonzi's voice comes from it; the wall mutes its
own music (client/src/wall/gonzi/duck.ts).

Each app's volume from before is kept in ~/.config/gonzi-duck.json until it is
put back, so a restart mid-sentence does not leave the music quiet. A volume
changed by hand in the meantime is left as it was changed.
"""
import json
import os
import re
import subprocess
import threading
import time

SAVED = os.path.expanduser("~/.config/gonzi-duck.json")
# How much of an app's volume is left while ducked: none.
FRACTION = 0.0
# A wall that went away mid-talk must not leave the house quiet. It asks again while it is still talking.
LASTS_SECONDS = 90


def _run(args):
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""


def streams():
    """[(id, app)] for every app playing sound that may be turned down."""
    try:
        dump = json.loads(_run(["pw-dump"]) or "[]")
    except ValueError:
        return []
    out = []
    for o in dump:
        info = o.get("info") or {}
        props = info.get("props") or {}
        if props.get("media.class") != "Stream/Output/Audio":
            continue
        app = props.get("application.name") or props.get("node.name") or ""
        binary = props.get("application.process.binary") or ""
        if "chrom" in (app + " " + binary).lower():
            continue
        if any("channelVolumes" in p for p in (info.get("params") or {}).get("Props") or []):
            out.append((o.get("id"), app))
    return out


def get_volume(stream):
    hit = re.search(r"Volume:\s*([0-9.]+)", _run(["wpctl", "get-volume", str(stream)]))
    return float(hit.group(1)) if hit else None


def set_volume(stream, volume):
    _run(["wpctl", "set-volume", str(stream), f"{volume:.2f}"])


class Ducker:
    def __init__(self, path=SAVED, find=streams, get=get_volume, put=set_volume, clock=time.monotonic):
        self.path, self.find, self.get, self.put, self.clock = path, find, get, put, clock
        self.until = 0.0
        self.lock = threading.Lock()
        try:
            with open(path) as f:
                # {app: [volume before, volume while ducked]}
                self.saved = {k: v for k, v in json.load(f).items() if isinstance(v, list) and len(v) == 2}
        except (OSError, ValueError, AttributeError):
            self.saved = {}

    def _keep(self):
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with open(self.path, "w") as f:
                json.dump(self.saved, f)
        except OSError:
            pass

    def set(self, on):
        with self.lock:
            self.until = self.clock() + LASTS_SECONDS if on else 0.0
        self.step()

    def step(self):
        """Bring every app in line: quieter while ducked, as it was once not."""
        with self.lock:
            if self.clock() < self.until:
                for stream, app in self.find():
                    now = self.get(stream)
                    if now is None:
                        continue
                    if app not in self.saved:
                        self.saved[app] = [now, round(now * FRACTION, 2)]
                        self._keep()
                    before, low = self.saved[app]
                    # Only what is still at its old level: a change by hand stands.
                    if abs(now - before) < 0.011 and abs(now - low) >= 0.011:
                        self.put(stream, low)
                return
            if not self.saved:
                return
            back = set()
            for stream, app in self.find():
                if app not in self.saved:
                    continue
                before, low = self.saved[app]
                now = self.get(stream)
                if now is None:
                    continue
                if abs(now - low) < 0.011:
                    self.put(stream, before)
                back.add(app)
            # An app that has gone is put back when it next plays.
            if back:
                for app in back:
                    del self.saved[app]
                self._keep()

    def watch(self):
        while True:
            time.sleep(1)
            if self.saved or self.clock() < self.until:
                self.step()
