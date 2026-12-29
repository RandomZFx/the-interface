"""
The Interface — what is playing on the Pi (2026-12): Spotify and the YouTube window.

Spotify: Soloist (interface-spotify.service) tells every change through `soloist ctl trace`,
and takes play, pause, next and the rest through `soloist ctl`. Its own port is loopback only.
Covers are fetched here, so the wall's page still talks to nothing but this helper.

YouTube: the real youtube.com in a full-screen browser window of its own over the wall
(YouTube refuses to open inside another page). The small extension in youtube-extension/ puts
a Home button on it and reports here once a second; the answer carries what the wall asked for.

One sound at a time: what starts last plays, and the other pauses.
"""
import hashlib
import json
import os
import re
import subprocess
import threading
import time
import urllib.request
from collections import OrderedDict

from raise_window import raise_window

HERE = os.path.dirname(os.path.abspath(__file__))
SOLOIST = os.path.join(HERE, "soloist")
EXTENSION = os.path.join(HERE, "youtube-extension")
EXTENSION_ORIGIN = "chrome-extension://hcnfcpikgdmapbdmnjifkjbmpjeihddi"
PROFILE = os.path.expanduser("~/.local/share/interface-youtube")
AGAIN_PATH = os.path.expanduser("~/.config/interface-media.json")
UNIT = "interface-youtube"
SPOTIFY_URI = re.compile(r"^spotify:[A-Za-z0-9:_%.-]{1,200}$")
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
COVER_URL = re.compile(r"^https://[a-z0-9.-]+\.(scdn\.co|spotifycdn\.com)/[^\s]+$")

IDLE_CLOSE = 15 * 60   # a window nobody plays or touches gives its memory back
LOW_MEMORY = 400       # MB free: under this, a hidden window with no video is not worth keeping ready
SILENT_CLOSE = 30      # no word from the page: an error page or a hang, with no Home button to leave by

_lock = threading.RLock()


def run(args, timeout=15):
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        return p.returncode == 0, p.stdout + p.stderr
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, str(e)


# ── Spotify ──────────────────────────────────────────────────────────────────

_spotify = {"ready": False, "status": "idle", "item": None, "context": None, "position": {}, "volume": None, "is_active": False, "options": {}, "queue": []}
_again = []
_covers = {}              # key → address, only ever addresses Spotify named
_pictures = OrderedDict()  # key → (type, bytes)


def deco(entity, *path):
    at = (entity or {}).get("decorations") or {}
    for part in path:
        at = at.get(part) if isinstance(at, dict) else None
    return at


def name_of(entity):
    return deco(entity, "identity", "name") or ""


def cover_of(entity):
    """This side's key for an entity's picture (or its album's); None when it has none."""
    pictures = deco(entity, "visual_identity", "cover") or deco(deco(entity, "parent", "entity"), "visual_identity", "cover") or []
    by_size = {p.get("size"): p.get("url") for p in pictures if isinstance(p, dict)}
    url = by_size.get("xlarge") or by_size.get("large") or by_size.get("default") or by_size.get("small")
    return keep_cover(url)


def keep_cover(url):
    if not url or not COVER_URL.match(url):
        return None
    key = hashlib.sha1(url.encode()).hexdigest()[:20]
    _covers[key] = url
    if len(_covers) > 400:
        _covers.pop(next(iter(_covers)))
    return key


def cover(key):
    """(type, bytes) of a picture Spotify named, fetched once and kept for a while."""
    with _lock:
        if key in _pictures:
            _pictures.move_to_end(key)
            return _pictures[key]
        url = _covers.get(key)
    if not url:
        return None
    try:
        with urllib.request.urlopen(url, timeout=8) as res:
            kind, data = res.headers.get("Content-Type", ""), res.read(3_000_000)
    except OSError:
        return None
    if not kind.startswith("image/"):
        return None
    with _lock:
        _pictures[key] = (kind, data)
        while len(_pictures) > 24:
            _pictures.popitem(last=False)
    return kind, data


def by_line(item):
    names = [name_of((one or {}).get("entity")) for one in deco(item, "creators") or []]
    return ", ".join(n for n in names if n) or name_of(deco(item, "parent", "entity"))


def song(item):
    return {"title": name_of(item), "artist": by_line(item), "cover": cover_of(item)}


def spotify_event(event):
    """One message from Soloist. A snapshot replaces; the small ones each change their own part."""
    kind = event.get("type")
    with _lock:
        was = _spotify["status"]
        if kind == "auth_state":
            _spotify["is_active"] = bool(event.get("is_active"))
        elif kind in ("playback_state", "track_changed", "playback_changed", "context_changed", "options_changed", "position_sync", "volume_changed", "device_changed"):
            for part in ("status", "item", "context", "position", "volume", "is_active", "options"):
                if part in event:
                    _spotify[part] = event[part]
        elif kind == "queue_changed":
            _spotify["queue"] = [one.get("item") for one in event.get("next") or event.get("upcoming") or [] if isinstance(one, dict) and one.get("item")][:8]
        started = _spotify["status"] == "playing" and was != "playing"
        if _spotify["status"] == "playing":
            remember_context()
    if started and _youtube["now"] and _youtube["now"].get("playing"):
        tell_youtube("pause")
    return kind


def remember_context():
    """Keep the last few playlists and albums for Play again, newest first."""
    context = _spotify["context"] or {}
    uri, name = context.get("uri") or "", name_of(context)
    if not name or not SPOTIFY_URI.match(uri) or context.get("entity_type") in ("track", "episode", "ad"):
        return
    if _again and _again[0]["uri"] == uri and _again[0].get("url"):
        return
    url = _covers.get(cover_of(context) or cover_of(_spotify["item"]) or "")
    _again[:] = [{"uri": uri, "name": name, "url": url}] + [one for one in _again if one["uri"] != uri][:11]
    try:
        os.makedirs(os.path.dirname(AGAIN_PATH), exist_ok=True)
        with open(AGAIN_PATH, "w") as f:
            json.dump(_again, f)
    except OSError:
        pass


def spotify_position(now_ms):
    at = _spotify["position"] or {}
    moved = (now_ms - at.get("timestamp_ms", now_ms)) * (at.get("speed") or 0) if _spotify["status"] == "playing" else 0
    return max(0, round(at.get("position_ms", 0) + moved))


def spotify():
    with _lock:
        item, context, options = _spotify["item"], _spotify["context"], _spotify["options"] or {}
        has = bool(item and name_of(item)) and _spotify["is_active"] and _spotify["status"] != "idle"
        duration = deco(item, "playback", "duration_ms") or 0
        return {
            "ready": _spotify["ready"],
            "status": _spotify["status"] if has else "idle",
            "now": {
                **song(item), "position": min(spotify_position(time.time() * 1000), duration or 1 << 40), "duration": duration,
                "from": {"kind": context.get("entity_type"), "name": name_of(context)} if context and name_of(context) else None,
            } if has else None,
            "volume": _spotify["volume"], "shuffle": bool(options.get("shuffle")), "repeat": options.get("repeat") or "off",
            "queue": [song(one) for one in _spotify["queue"][:5]] if has else [],
            "again": [{"uri": one["uri"], "name": one["name"], "cover": keep_cover(one.get("url"))} for one in _again[:3]],
        }


def ctl(*args, timeout=8):
    return run([SOLOIST, "ctl", *args], timeout=timeout)


def signed_in():
    """Whether a Spotify account is on the speaker; None when Soloist does not say."""
    ok, out = ctl("status", timeout=4)
    found = re.search(r"logged in:\s*(yes|no)", out) if ok else None
    return found.group(1) == "yes" if found else None


def spotify_do(body):
    """What the wall's Spotify buttons send."""
    act, args = body.get("do"), None
    if act in ("play", "pause", "next", "prev"):
        args = [act]
    elif act == "volume":
        args = ["volume", str(max(0, min(100, int(body.get("level", 50)))))]
    elif act == "seek":
        args = ["seek", str(max(0, int(body.get("ms", 0))))]
    elif act == "shuffle":
        args = ["shuffle", "on" if body.get("on") else "off"]
    elif act == "repeat" and body.get("mode") in ("off", "context", "track"):
        args = ["repeat", body["mode"]]
    elif act == "again" and SPOTIFY_URI.match(str(body.get("uri", ""))):
        if not _spotify["is_active"]:
            ctl("activate")
        args = ["play", body["uri"]]
    if not args:
        return False, "Spotify has no such button."
    ok, _ = ctl(*args)
    time.sleep(0.3)  # the change comes back through trace; answer with it
    return ok, "" if ok else "Spotify did not answer. Start a song from your phone once, then try again."


def read_queue():
    ok, out = ctl("queue", "5", "--json")
    if not ok:
        return
    try:
        answer = json.loads(out)
        spotify_event({**answer, "type": "queue_changed"} if isinstance(answer, dict) else {"type": "queue_changed", "next": answer})
    except (ValueError, AttributeError):
        pass


def spotify_loop():
    """Follow Soloist for as long as it runs, and pick it up again when it restarts."""
    while True:
        try:
            p = subprocess.Popen([SOLOIST, "ctl", "trace"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
            for line in p.stdout:
                try:
                    kind = spotify_event(json.loads(line[line.index("{"):]))
                except (ValueError, AttributeError, TypeError):
                    continue
                _spotify["ready"] = True
                if kind in ("playback_state", "track_changed", "context_changed"):
                    threading.Thread(target=read_queue, daemon=True).start()
            p.wait()
        except OSError:
            pass
        with _lock:
            _spotify.update(ready=False, status="idle", item=None, is_active=False, queue=[])
        time.sleep(5)


# ── YouTube ──────────────────────────────────────────────────────────────────

_youtube = {"opened_at": 0, "heard_at": 0, "active_at": 0, "now": None, "shown": False, "command": None}
WATCH = "https://www.youtube.com/watch?v="


def youtube_open_now():
    """Is the window there (it has been heard from), or still starting?"""
    return _youtube["opened_at"] > 0


def youtube_args(url):
    return [
        "chromium", f"--user-data-dir={PROFILE}", f"--load-extension={EXTENSION}", "--kiosk", "--force-device-scale-factor=1.25",
        "--ozone-platform=wayland", "--disable-wayland-ime", "--touch-events=enabled", "--force-dark-mode",
        # Typing is done on the extension's own keyboard (keyboard.js), so the desktop's must not come up too.
        # Never the Pi's own video chip: when YouTube changes sharpness mid-video its driver hangs, and takes the
        # kernel's workers with it until a restart. One core decodes 720p well (extension format.js).
        "--disable-accelerated-video-decode",
        "--no-first-run", "--noerrdialogs", "--disable-infobars", "--disable-session-crashed-bubble", "--password-store=basic",
        "--autoplay-policy=no-user-gesture-required", "--check-for-update-interval=31536000",
        "--disable-background-timer-throttling", "--disable-features=Translate,IntensiveWakeUpThrottling", f"--app={url}",
    ]


def tell_youtube(command, **more):
    _youtube["command"] = {"command": command, **more}


def youtube_open(body):
    """Open the window, on a video when one is named. Already open: bring it back on top."""
    video = body.get("video")
    if video is not None and not VIDEO_ID.match(str(video)):
        return False, "That is not a YouTube video."
    with _lock:
        if youtube_open_now() and _youtube["heard_at"]:
            if video:
                tell_youtube("open", url=WATCH + video)
            # The window's own way back (a new window) is slower, and only for a desktop that will not raise it.
            if not raise_window(lambda app: "youtube" in app) and not video:
                tell_youtube("front")
            return True, ""
        if youtube_open_now():
            return True, ""  # starting
        now = time.time()
        _youtube.update(opened_at=now, heard_at=0, active_at=now, now=None, shown=False, command=None)
    env = [f"--setenv={k}={os.environ[k]}" for k in ("WAYLAND_DISPLAY", "XDG_RUNTIME_DIR") if k in os.environ]
    run(["systemctl", "--user", "stop", UNIT], timeout=10)
    ok, out = run(["systemd-run", "--user", "--collect", "--quiet", f"--unit={UNIT}", "--property=KillMode=mixed", "--property=TimeoutStopSec=5", *env, *youtube_args(WATCH + video if video else "https://www.youtube.com/")])
    if not ok:
        _youtube["opened_at"] = 0
    return ok, "" if ok else "YouTube would not open."


def youtube_gone():
    _youtube.update(opened_at=0, heard_at=0, now=None, shown=False, command=None)


def youtube_close(body=None):
    run(["systemctl", "--user", "stop", UNIT], timeout=15)
    youtube_gone()
    return True, ""


def youtube_do(body):
    act = body.get("do")
    if act not in ("play", "pause", "next", "hide"):
        return False, "YouTube has no such button."
    if not youtube_open_now():
        return False, "YouTube is not open."
    tell_youtube(act)
    return True, ""


def youtube_report(body):
    """The window's word, once a second. The answer is what the wall asked for since the last one."""
    now, playing = time.time(), body.get("now") if isinstance(body.get("now"), dict) else None
    with _lock:
        was = bool(_youtube["now"] and _youtube["now"].get("playing"))
        is_playing = bool(playing and playing.get("playing"))
        if not _youtube["opened_at"]:
            _youtube["opened_at"] = now  # this helper restarted while the window was up
        elif not _youtube["heard_at"]:
            print(f"youtube: window up after {now - _youtube['opened_at']:.1f} s", flush=True)
        _youtube.update(heard_at=now, now=playing, shown=bool(body.get("shown")))
        if is_playing or int(body.get("idle", 0)) < 3:
            _youtube["active_at"] = now
        command, _youtube["command"] = _youtube["command"], None
    if is_playing and not was and _spotify["status"] == "playing":
        threading.Thread(target=ctl, args=("pause",), daemon=True).start()
    return command or {"command": None}


def memory_free():
    """MB the Pi can still give out; None where it does not say."""
    try:
        with open("/proc/meminfo") as f:
            found = re.search(r"^MemAvailable:\s+(\d+)", f.read(), re.M)
    except OSError:
        return None
    return int(found.group(1)) // 1024 if found else None


def youtube_pass(now):
    """Close a window nobody uses, one that went quiet, and notice one that closed itself."""
    if not _youtube["opened_at"]:
        return
    heard = _youtube["heard_at"] or _youtube["opened_at"]
    if now - heard > 4:
        ok, out = run(["systemctl", "--user", "is-active", UNIT], timeout=5)
        if out.strip() not in ("active", "activating"):
            youtube_gone()
            return
    if now - heard > SILENT_CLOSE + (30 if not _youtube["heard_at"] else 0) or now - _youtube["active_at"] > IDLE_CLOSE:
        youtube_close()
    elif _youtube["heard_at"] and not _youtube["shown"] and not _youtube["now"]:
        free = memory_free()
        if free is not None and free < LOW_MEMORY:
            youtube_close()


def youtube_loop():
    while True:
        try:
            youtube_pass(time.time())
        except Exception:  # keep the loop alive whatever one pass does
            pass
        time.sleep(2)


def youtube():
    return {
        "open": youtube_open_now(), "opening": youtube_open_now() and not _youtube["heard_at"],
        "shown": _youtube["shown"], "now": _youtube["now"],
    }


# ── both ─────────────────────────────────────────────────────────────────────

def media():
    return {"spotify": spotify(), "youtube": youtube()}


ROUTES = {
    "/media/spotify": spotify_do,
    "/media/youtube/open": youtube_open,
    "/media/youtube/close": youtube_close,
    "/media/youtube": youtube_do,
}


def start():
    try:
        with open(AGAIN_PATH) as f:
            _again[:] = [one for one in json.load(f) if SPOTIFY_URI.match(one.get("uri", ""))]
    except (OSError, ValueError, AttributeError, TypeError):
        pass
    threading.Thread(target=youtube_loop, daemon=True).start()
    if os.path.exists(SOLOIST):
        threading.Thread(target=spotify_loop, daemon=True).start()
