#!/usr/bin/env python3
"""
The Interface — Pi device helper (2026-12).

A tiny local service on the kitchen Pi that the wall's Settings screen calls:
audio outputs and volume (PipeWire/WirePlumber), Bluetooth speakers and phones
(bluetoothctl), the monitor's brightness and volume over DDC/CI (ddcutil), and
the screen's power (wlopm) with an optional overnight schedule. What is playing
(Spotify and the YouTube window) is in media.py beside it.

It listens on 127.0.0.1 only, so nothing off the Pi can reach it, and it answers
only the wall's own origin (INTERFACE_ORIGINS). Standard library only.

Run as the desktop user (a systemd --user service), so it shares the user's
PipeWire session and Wayland display.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import media

PORT = int(os.environ.get("INTERFACE_HELPER_PORT", "7781"))
ORIGINS = {o.strip() for o in os.environ.get("INTERFACE_ORIGINS", "http://192.168.4.2:7780,http://localhost:7780,http://127.0.0.1:7780").split(",") if o.strip()}
STATE_PATH = os.path.expanduser("~/.config/interface-helper.json")
MAC = re.compile(r"^[0-9A-F]{2}(:[0-9A-F]{2}){5}$")
HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")
os.environ.setdefault("WAYLAND_DISPLAY", "wayland-0")

_lock = threading.Lock()
_state = {"soft_brightness": 100, "night": {"enabled": False, "off": "23:00", "on": "06:30"}, "screen_on": None, "woke_until": 0, "day_brightness": None}
_scan = {"until": 0}


def load_state():
    try:
        with open(STATE_PATH) as f:
            saved = json.load(f)
        _state.update({k: v for k, v in saved.items() if k in ("soft_brightness", "night", "day_brightness")})
        _touch["port"] = saved.get("touch_port")
    except (OSError, ValueError):
        pass


def save_state():
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    with open(STATE_PATH, "w") as f:
        json.dump({"soft_brightness": _state["soft_brightness"], "night": _state["night"], "day_brightness": _state["day_brightness"], "touch_port": _touch["port"]}, f)


def run(args, timeout=15):
    """Run a command; return (ok, stdout). Never raises."""
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        return p.returncode == 0, p.stdout + p.stderr
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, str(e)


# ── audio ────────────────────────────────────────────────────────────────────

def audio():
    ok, out = run(["pw-dump"], timeout=10)
    sinks = []
    if ok:
        try:
            for o in json.loads(out):
                props = (o.get("info") or {}).get("props") or {}
                # auto_null is PipeWire's stand-in when there is nothing to play through.
                if o.get("type", "").endswith("Node") and props.get("media.class") == "Audio/Sink" and props.get("node.name") != "auto_null":
                    sinks.append({
                        "id": o["id"],
                        "name": props.get("node.description") or props.get("node.name") or f"Output {o['id']}",
                        "bluetooth": str(props.get("node.name", "")).startswith("bluez_output"),
                    })
        except ValueError:
            pass
    default = None
    ok, out = run(["wpctl", "inspect", "@DEFAULT_AUDIO_SINK@"], timeout=5)
    m = re.search(r"^id (\d+)", out, re.M) if ok else None
    if m:
        default = int(m.group(1))
    volume, muted = None, False
    ok, out = run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"], timeout=5)
    m = re.search(r"Volume:\s*([\d.]+)", out) if ok else None
    if m:
        volume = round(float(m.group(1)) * 100)
        muted = "MUTED" in out
    for s in sinks:
        s["default"] = s["id"] == default
        # Friendlier names for the Pi's own outputs.
        if not s["bluetooth"]:
            s["name"] = "Monitor speakers (HDMI)" if "HDMI" in s["name"] else "Headphone jack" if "Stereo" in s["name"] else s["name"]
    return {"outputs": sinks, "volume": volume, "muted": muted}


def monitor_has_speakers():
    """True when a connected monitor is telling the Pi it can play sound (its ELD lists a format)."""
    for path in glob.glob("/proc/asound/card*/eld#*"):
        try:
            with open(path) as f:
                m = re.search(r"^sad_count\s+(\d+)", f.read(), re.M)
        except OSError:
            continue
        if m and int(m.group(1)) > 0:
            return True
    return False


def find_monitor_sound():
    """
    WirePlumber looks at each output once, when it starts. A monitor that was still off then
    is left out for good and sound goes nowhere, so have it look again.
    Returns True when it had to.
    """
    if not monitor_has_speakers():
        return False
    ok, out = run(["pw-dump"], timeout=10)
    if not ok or re.search(r'"node\.name":\s*"alsa_output[^"]*hdmi', out):
        return False
    run(["systemctl", "--user", "restart", "wireplumber.service"])
    return True


def monitor_sound_loop():
    """Every 10 s, waiting longer after each try that did not help (a minute, up to an hour)."""
    wait = 60
    while True:
        pause = 10
        try:
            if find_monitor_sound():
                pause, wait = wait, min(wait * 2, 3600)
            else:
                wait = 60
        except Exception:  # keep the loop alive whatever one pass does
            pass
        time.sleep(pause)


def set_output(sink_id):
    ids = {s["id"] for s in audio()["outputs"]}
    if sink_id not in ids:
        return False, "That output is not available."
    ok, out = run(["wpctl", "set-default", str(sink_id)])
    return ok, "" if ok else out


def set_volume(level):
    level = max(0, min(100, int(level)))
    ok, out = run(["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", f"{level / 100:.2f}"])
    run(["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", "0"])
    return ok, "" if ok else out


# ── bluetooth ────────────────────────────────────────────────────────────────

def bt(*args, timeout=20):
    return run(["bluetoothctl", *args], timeout=timeout)


def worth_showing(info):
    """A device just found is listed only if it has a name of its own and plays sound: not tags, sensors, watches and TVs' beacons."""
    named = re.search(r"^\s*Name: \S", info, re.M)
    return bool(named and re.search(r"Icon: audio-|Audio Sink|0000110b", info, re.I))


def bluetooth():
    ok, out = bt("show", timeout=5)
    powered = ok and "Powered: yes" in out
    discoverable = ok and "Discoverable: yes" in out
    devices = []
    if ok:
        _, listing = bt("devices", timeout=5)
        for line in listing.splitlines():
            m = re.match(r"Device ([0-9A-F:]{17}) (.+)", line.strip())
            if not m:
                continue
            mac, name = m.group(1), m.group(2)
            _, info = bt("info", mac, timeout=5)
            icon = re.search(r"Icon: (\S+)", info)
            paired, connected = "Paired: yes" in info, "Connected: yes" in info
            if not (paired or connected or worth_showing(info)):
                continue
            devices.append({
                "mac": mac,
                "name": name,
                "paired": paired,
                "connected": connected,
                "kind": icon.group(1) if icon else "",
                # A speaker or headphones to play to; a phone plays to us.
                "audio": bool(re.search(r"Audio Sink|0000110b", info, re.I)),
                "phone": bool(icon and icon.group(1).startswith("phone")),
            })
    return {"available": ok, "powered": powered, "discoverable": discoverable, "scanning": time.time() < _scan["until"], "devices": devices}


def bt_scan(seconds=20):
    _scan["until"] = time.time() + seconds
    # "bredr" is the kind of Bluetooth speakers use; "on" also hears every low-energy gadget in range.
    threading.Thread(target=lambda: bt("--timeout", str(seconds), "scan", "bredr", timeout=seconds + 5), daemon=True).start()
    return True, ""


def bt_action(action, mac):
    if not MAC.match(mac or ""):
        return False, "That is not a Bluetooth address."
    if action == "connect":
        bt("pair", mac, timeout=25)
        bt("trust", mac, timeout=5)
        ok, out = bt("connect", mac, timeout=25)
        if ok:
            # A speaker becomes the output the moment it connects.
            threading.Thread(target=_follow_bluetooth_sink, args=(mac,), daemon=True).start()
        return ok, "" if ok else "Could not connect. Put the speaker in pairing mode and try again."
    if action == "disconnect":
        ok, out = bt("disconnect", mac, timeout=10)
        return ok, "" if ok else out
    if action == "forget":
        ok, out = bt("remove", mac, timeout=10)
        return ok, "" if ok else out
    return False, "Unknown Bluetooth action."


def _follow_bluetooth_sink(mac):
    want = "bluez_output." + mac.replace(":", "_")
    for _ in range(20):
        ok, out = run(["pw-dump"], timeout=10)
        if ok:
            try:
                for o in json.loads(out):
                    props = (o.get("info") or {}).get("props") or {}
                    if str(props.get("node.name", "")).startswith(want):
                        run(["wpctl", "set-default", str(o["id"])])
                        return
            except ValueError:
                pass
        time.sleep(1)


def bt_power(on):
    if on:
        run(["rfkill", "unblock", "bluetooth"], timeout=5)
    ok, out = bt("power", "on" if on else "off", timeout=10)
    return ok, "" if ok else "Bluetooth would not turn on. It may still be blocked: re-run the Pi setup."


def bt_discoverable(on, seconds=180):
    """Let a phone find and pair with the Pi (as a speaker), for a few minutes."""
    if on:
        bt("pairable", "on", timeout=5)
        bt("discoverable-timeout", str(seconds), timeout=5)
    ok, out = bt("discoverable", "on" if on else "off", timeout=5)
    return ok, "" if ok else out


# ── display ──────────────────────────────────────────────────────────────────

_ddc_lock = threading.Lock()   # one request to the monitor at a time: two at once collide
_seen_lock = threading.Lock()
_seen = {}                     # VCP code → (when to ask again, what it said)


def ddc(*args, timeout=10):
    if not shutil.which("ddcutil"):
        return False, "ddcutil missing"
    with _ddc_lock:
        out = run(["ddcutil", "--noverify", *args], timeout=timeout)
    if args[0] == "setvcp":
        with _seen_lock:
            _seen.pop(args[1], None)
    return out


def vcp(code):
    ok, out = ddc("getvcp", code, "--brief")
    m = re.search(r"VCP \w+ C (\d+) (\d+)", out) if ok else None
    return (int(m.group(1)), int(m.group(2))) if m else None


def remembered(code):
    """A monitor reading, asked for again after ten minutes (a minute if it failed) or once it is set here.
    Every page asks for the settings once a minute; the monitor need not hear of it."""
    with _seen_lock:
        until, value = _seen.get(code, (0, None))
        if time.monotonic() >= until:
            value = vcp(code)
            _seen[code] = (time.monotonic() + (600 if value else 60), value)
        return value


def display():
    bright = remembered("10")
    vol = remembered("62")
    return {
        "brightness": round(bright[0] * 100 / max(1, bright[1])) if bright else _state["soft_brightness"],
        "hardware_brightness": bright is not None,
        "monitor_volume": round(vol[0] * 100 / max(1, vol[1])) if vol else None,
        "soft_brightness": _state["soft_brightness"],
        "screen_on": _state["screen_on"],
        "night": _state["night"],
    }


def set_brightness(level):
    level = max(5, min(100, int(level)))
    cur = remembered("10")
    if cur:
        ok, out = ddc("setvcp", "10", str(round(level * cur[1] / 100)))
        if ok:
            return True, ""
    # No hardware control: the wall dims itself by this much.
    with _lock:
        _state["soft_brightness"] = level
        save_state()
    return True, ""


def set_monitor_volume(level):
    cur = remembered("62")
    if not cur:
        return False, "This monitor does not take volume over HDMI."
    ok, out = ddc("setvcp", "62", str(round(max(0, min(100, int(level))) * cur[1] / 100)))
    return ok, "" if ok else out


def screen(on):
    """Sleep or wake the screen without cutting the picture: the backlight goes to 0 and the wall
    draws black over itself. Cutting the signal (wlopm --off) also powers down the monitor's USB
    touchscreen, so no tap could ever wake it."""
    cur = vcp("10")
    if on:
        run(["wlopm", "--on", "*"], timeout=5)  # in case something else turned the output off
        day = _state["day_brightness"]
        if day and (cur is None or cur[0] == 0):
            ok, out = ddc("setvcp", "10", str(day))
            if not ok:
                return False, out  # still dark: the night loop tries again
    elif cur and cur[0] > 0:
        with _lock:
            _state["day_brightness"] = cur[0]
            save_state()
        ddc("setvcp", "10", "0")
    _state["screen_on"] = on
    return True, ""


def in_night(now=None):
    night = _state["night"]
    if not night.get("enabled"):
        return False
    t = (now or datetime.now()).strftime("%H:%M")
    off, on = night["off"], night["on"]
    return (off <= t or t < on) if off > on else (off <= t < on)


def night_loop():
    """Every 30 s: off inside the night window (unless woken by a touch), on outside it."""
    while True:
        try:
            want_on = not in_night() or time.time() < _state["woke_until"]
            if want_on != _state["screen_on"]:
                screen(want_on)
        except Exception:  # keep the loop alive whatever one pass does
            pass
        time.sleep(30)


def wake(minutes=10):
    _state["woke_until"] = time.time() + minutes * 60
    return screen(True)


# ── touchscreen ──────────────────────────────────────────────────────────────
# The touch half of the monitor is a USB device of its own, so a loose cable leaves a
# picture that does not answer a finger. Watch for that, restart its USB port (which
# usb-ports.rules lets this user do), and let the wall say so. Some drop-outs only clear
# when the Pi's USB power is cut, and a Pi 4 cuts it only with every socket off at once, so
# that is the next step when restarting the one socket has not helped. Software cannot push a
# plug back in: when the cable is out, this keeps trying and the touchscreen works again
# as soon as it is in.

SYS = "/sys"
USB_NAME = re.compile(r"^\d+-\d+(\.\d+)*$")
_touch = {"present": False, "port": None, "lost_at": None, "tries": 0, "next_try": 0, "all_at": 0, "all_wait": 0}


def find_touch():
    """(is a touchscreen attached, the Pi's USB port it hangs from). Direct input is bit 1 of the device's properties."""
    for path in glob.glob(f"{SYS}/class/input/event*"):
        try:
            with open(f"{path}/device/properties") as f:
                if not int(f.read().split()[-1], 16) & 2:
                    continue
        except (OSError, ValueError, IndexError):
            continue
        parts = os.path.realpath(path).split("/")
        chain = [i for i, part in enumerate(parts) if USB_NAME.match(part)]
        if not chain:
            continue
        # A Pi 4's four sockets hang from a hub on its own board (2109:3431): the socket is one step further out.
        first = "/".join(parts[:chain[0] + 1])
        try:
            with open(f"{first}/idVendor") as v, open(f"{first}/idProduct") as d:
                onboard = (v.read().strip(), d.read().strip()) == ("2109", "3431")
        except OSError:
            onboard = False
        at = chain[1] if onboard and len(chain) > 1 else chain[0]
        return True, os.path.realpath("/".join(parts[:at + 1]) + "/port")
    return False, None


def write_port(port, value):
    try:
        with open(f"{port}/disable", "w") as f:
            f.write(value)
        return True
    except OSError:
        return False


def restart_port(port, rest=2):
    """Turn one USB port off and on again. It is always turned back on."""
    if not port or not os.access(f"{port}/disable", os.W_OK):
        return False
    try:
        off = write_port(port, "1")
        time.sleep(rest)
    finally:
        on = write_port(port, "0")
    return off and on


def all_ports():
    """Every socket of a Pi 4, USB 2 and USB 3, or nothing on any other machine."""
    try:
        with open(f"{SYS}/bus/usb/devices/1-1/idVendor") as v, open(f"{SYS}/bus/usb/devices/1-1/idProduct") as d:
            if (v.read().strip(), d.read().strip()) != ("2109", "3431"):
                return []
    except OSError:
        return []
    ports = glob.glob(f"{SYS}/bus/usb/devices/1-1:1.0/1-1-port*") + glob.glob(f"{SYS}/bus/usb/devices/2-0:1.0/usb2-port*")
    return sorted(port for port in ports if os.access(f"{port}/disable", os.W_OK))


def usb_drive():
    """Is a disk on USB? Its power must not be cut under it."""
    return any("/usb" in os.path.realpath(path) for path in glob.glob(f"{SYS}/block/sd*"))


def restart_all(rest=6):
    """Cut the Pi's USB power and restore it: the same as unplugging the screen. The camera and microphone blink too."""
    ports = all_ports()
    if not ports or usb_drive():
        return False
    print("touchscreen: restarting every USB port", flush=True)
    try:
        for port in ports:
            write_port(port, "1")
        time.sleep(rest)
    finally:
        for port in ports:
            write_port(port, "0")
    return True


def touch_pass(now):
    """One look. Lost for 5 s: restart the port, then again after 15 s, 30 s, a minute, and up to every 5 minutes.
    From the third try, restart every port instead, at most after 5 minutes, then 10, 20, 40 and once an hour."""
    present, port = find_touch()
    if present:
        if _touch["lost_at"] is not None:
            print(f"touchscreen back after {now - _touch['lost_at']:.0f} s and {_touch['tries']} port restarts", flush=True)
        if port != _touch["port"]:
            _touch["port"] = port
            save_state()
        _touch.update(present=True, lost_at=None, tries=0)
        return
    _touch["present"] = False
    if not _touch["port"]:
        return  # this screen has never had a touchscreen
    if _touch["lost_at"] is None:
        _touch.update(lost_at=now, tries=0, next_try=now + 5, all_at=0, all_wait=0)
        print("touchscreen lost", flush=True)
    elif now >= _touch["next_try"]:
        _touch["tries"] += 1
        if _touch["tries"] >= 3 and now >= _touch["all_at"] and restart_all():
            _touch["all_wait"] = min(3600, max(300, _touch["all_wait"] * 2))
            _touch["all_at"] = now + _touch["all_wait"]
        else:
            restart_port(_touch["port"])
        _touch["next_try"] = now + min(300, 15 * 2 ** (_touch["tries"] - 1))


def touch_loop():
    for port in [_touch["port"], *all_ports()]:  # in case this stopped between off and on
        if port:
            write_port(port, "0")
    while True:
        try:
            touch_pass(time.monotonic())
        except Exception:  # keep the loop alive whatever one pass does
            pass
        time.sleep(2)


def touch():
    return {"lost": _touch["lost_at"] is not None, "tries": _touch["tries"]}


# ── http ─────────────────────────────────────────────────────────────────────

def status():
    return {"audio": audio(), "bluetooth": bluetooth(), "display": display(), "music": music()}


STARTED = time.time()


def read_first(path, default=None):
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return default


def system():
    """The Pi itself: how long it has been up, how warm and how busy it is."""
    up = read_first("/proc/uptime", "0").split()[0]
    temp = read_first("/sys/class/thermal/thermal_zone0/temp")
    mem = {}
    for line in (read_first("/proc/meminfo", "") or "").splitlines():
        key, _, rest = line.partition(":")
        if key in ("MemTotal", "MemAvailable"):
            mem[key] = int(rest.split()[0]) // 1024
    disk = shutil.disk_usage("/")
    load = os.getloadavg()
    return {
        "hostname": os.uname().nodename,
        "uptime_s": int(float(up)),
        "load": [round(x, 2) for x in load],
        "cpus": os.cpu_count(),
        "cpu_temp_c": round(int(temp) / 1000, 1) if temp and temp.strip().isdigit() else None,
        "memory_mb": {"total": mem.get("MemTotal"), "available": mem.get("MemAvailable")},
        "disk_gb": {"total": round(disk.total / 1e9, 1), "free": round(disk.free / 1e9, 1)},
        "helper_uptime_s": int(time.time() - STARTED),
    }


def report():
    """One small summary for The Burrow, so a house agent can answer "how is the wall doing?"."""
    st = status()
    md = media.media()
    sp, yt = md.get("spotify") or {}, md.get("youtube") or {}
    now = sp.get("now") or {}
    ytnow = yt.get("now") or {}
    out = next((o for o in st["audio"]["outputs"] if o.get("default")), None)
    return {
        "system": system(),
        "touch": touch(),
        "display": {k: st["display"][k] for k in ("screen_on", "brightness", "night")},
        "audio": {"volume": st["audio"]["volume"], "muted": st["audio"]["muted"], "output": out["name"] if out else None},
        "bluetooth": {"powered": st["bluetooth"]["powered"], "connected": [d["name"] for d in st["bluetooth"]["devices"] if d.get("connected")]},
        "services": st["music"],
        "playing": {
            "spotify": {"signed_in": media.signed_in(), "status": sp.get("status"), "title": now.get("title"), "artist": now.get("artist"), "from": (now.get("from") or {}).get("name")},
            "youtube": {"open": bool(yt.get("open")), "title": ytnow.get("title"), "channel": ytnow.get("channel") or ytnow.get("author"), "playing": bool(ytnow.get("playing"))},
        },
    }


def music():
    def active(unit):
        ok, out = run(["systemctl", "--user", "is-active", unit], timeout=5)
        return out.strip() == "active"
    return {"spotify": active("interface-spotify"), "airplay": active("interface-airplay"), "name": "The Interface"}


ROUTES = {
    "/audio/output": lambda b: set_output(int(b.get("id", -1))),
    "/audio/volume": lambda b: set_volume(b.get("level", 50)),
    "/bluetooth/power": lambda b: bt_power(bool(b.get("on"))),
    "/bluetooth/scan": lambda b: bt_scan(),
    "/bluetooth/discoverable": lambda b: bt_discoverable(bool(b.get("on"))),
    "/bluetooth/connect": lambda b: bt_action("connect", b.get("mac")),
    "/bluetooth/disconnect": lambda b: bt_action("disconnect", b.get("mac")),
    "/bluetooth/forget": lambda b: bt_action("forget", b.get("mac")),
    "/display/brightness": lambda b: set_brightness(b.get("level", 100)),
    "/display/volume": lambda b: set_monitor_volume(b.get("level", 50)),
    "/display/screen": lambda b: screen(bool(b.get("on"))),
    "/display/wake": lambda b: wake(),
    "/display/night": lambda b: set_night(b),
}


def set_night(body):
    off, on = body.get("off", "23:00"), body.get("on", "06:30")
    if not (HHMM.match(off) and HHMM.match(on)):
        return False, "Times look like 23:00."
    with _lock:
        _state["night"] = {"enabled": bool(body.get("enabled")), "off": off, "on": on}
        save_state()
    return True, ""


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type")
            # The wall's page is on the LAN and this is loopback: Chrome asks first (Private Network Access).
            self.send_header("Access-Control-Allow-Private-Network", "true")
        return origin in ORIGINS

    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _picture(self, found):
        if not found:
            return self._send(404, {"error": "no such picture"})
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", found[0])
        self.send_header("Cache-Control", "max-age=86400")
        self.send_header("Content-Length", str(len(found[1])))
        self.end_headers()
        self.wfile.write(found[1])

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.headers.get("Origin") and self.headers.get("Origin") not in ORIGINS:
            return self._send(403, {"error": "not this origin"})
        if self.path == "/status":
            return self._send(200, status())
        if self.path == "/asleep":
            return self._send(200, {"asleep": _state["screen_on"] is False})
        if self.path == "/touch":
            return self._send(200, touch())
        if self.path == "/media":
            return self._send(200, media.media())
        if self.path.startswith("/media/cover/"):
            return self._picture(media.cover(self.path.rsplit("/", 1)[1]))
        if self.path == "/report":
            return self._send(200, report())
        if self.path == "/ping":
            return self._send(200, {"ok": True})
        self._send(404, {"error": "no such route"})

    def do_POST(self):
        # Only the wall's own page: a JSON POST from any other origin is refused (and cannot pass the preflight).
        # The YouTube window's extension has one route of its own, and nothing else has that one.
        report = self.path == "/youtube/report"
        allowed = self.headers.get("Origin") == media.EXTENSION_ORIGIN if report else self.headers.get("Origin") in ORIGINS
        if not allowed or "application/json" not in self.headers.get("Content-Type", ""):
            return self._send(403, {"error": "not this origin"})
        route = media.youtube_report if report else media.ROUTES.get(self.path) or ROUTES.get(self.path)
        if not route:
            return self._send(404, {"error": "no such route"})
        try:
            length = min(int(self.headers.get("Content-Length", "0")), 4096)
            body = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._send(400, {"error": "send JSON"})
        try:
            if report:
                # A finger on YouTube keeps the screen awake at night, as one on the wall does.
                if in_night() and int(body.get("idle", 0)) < 3:
                    _state["woke_until"] = time.time() + 600
                    if not _state["screen_on"]:
                        screen(True)
                return self._send(200, route(body))
            ok, message = route(body)
        except (TypeError, ValueError):
            return self._send(400, {"error": "that is not a number"})
        more = {"media": media.media()} if self.path.startswith("/media/") else {"status": status()}
        self._send(200 if ok else 409, {"ok": ok, "message": message, **more})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    load_state()
    threading.Thread(target=night_loop, daemon=True).start()
    threading.Thread(target=monitor_sound_loop, daemon=True).start()
    threading.Thread(target=touch_loop, daemon=True).start()
    media.start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
