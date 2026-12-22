#!/usr/bin/env python3
"""
Teach "Hey Gonzi" the voices of the house, from a few phrases each.

    python gonzi_voices.py add <name>     record one person, then train
    python gonzi_voices.py remove <name>  forget a person, then train
    python gonzi_voices.py train          train again from the saved recordings

This is openWakeWord's "custom verifier" (Apache-2.0,
github.com/dscripka/openWakeWord, docs/custom_verifier_models.md): a small
model on the same audio features as the wake model, taught from these
recordings. It differs in two ways. The frames learned from are the best ones
of each phrase however low they score (a voice the wake model misses is the one
worth teaching), and gonzi_wake.py only lets it ADD wakes: what woke Gonzi
before still does, for anyone.

The recordings stay on this Pi, in voices/<name>/.
"""
import json
import os
import pickle
import shutil
import subprocess
import sys
import time
import urllib.request
import warnings
import wave
from pathlib import Path

warnings.filterwarnings("ignore")  # onnxruntime grumbles about a graphics card the Pi does not have

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

VOICES = Path(os.environ.get("GONZI_VOICES", str(HERE / "voices"))).expanduser()
VERIFIER = VOICES / "verifier.pkl"
WAKE = os.environ.get("GONZI_WAKE_URL", "http://127.0.0.1:7784")
RATE = 16000
CHUNK = 1280
# The verifier must be at least this sure, and surer than it ever was of other talk.
MIN_SURE = 0.5
CALLS = [
    "Hey Gonzi", "Hey Gonzi", "Hey Gonzi, in your normal voice",
    "Hey Gonzi, quickly", "Hey Gonzi, a bit quieter", "Hey Gonzi, from across the room",
]
TALK = [
    "What's on the calendar today, and what should we make for dinner tonight?",
    "Can you add milk, eggs and coffee to the list before we go to the store?",
    "I'm going to take the trash out, then we can watch something together.",
]


def read(path):
    import numpy as np
    with wave.open(str(path), "rb") as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)


def frames(model, name, audio):
    """[(wake model score, features)] for each 80 ms of a clip, heard after a moment of quiet."""
    import numpy as np
    quiet = np.zeros(CHUNK, dtype=np.int16)
    for _ in range(40):
        model.predict(quiet)
    audio = np.concatenate([audio, np.zeros(CHUNK * 6, dtype=np.int16)])
    out = []
    for i in range(0, len(audio) - CHUNK + 1, CHUNK):
        score = float(model.predict(audio[i:i + CHUNK])[name])
        out.append((score, model.preprocessor.get_features(model.model_inputs[name]).copy()))
    return out


def phrase_frames(model, name, audio):
    """The frames where the phrase ends: the best scoring one and its neighbours."""
    found = frames(model, name, audio)
    best = max(range(len(found)), key=lambda i: found[i][0])
    return [f for _, f in found[max(0, best - 1):best + 2]]


def clips():
    """{person: ([calls], [talk])} from the saved recordings."""
    out = {}
    for d in sorted(p for p in VOICES.glob("*") if p.is_dir()):
        out[d.name] = (sorted(d.glob("call-*.wav")), sorted(d.glob("talk-*.wav")))
    return out


def fit(calls, talk):
    import numpy as np
    from openwakeword.custom_verifier_model import train_verifier_model
    x = np.vstack([np.vstack(f) for f in calls + talk])
    y = np.array([1] * sum(len(f) for f in calls) + [0] * sum(len(f) for f in talk))
    return train_verifier_model(x, y)


def sure(verifier, feats):
    return float(max(verifier.predict_proba(f)[0][-1] for f in feats))


def train():
    """Learn from every recording, and say how well it did on phrases it had not heard."""
    import gonzi_wake
    saved = clips()
    call_files = [f for calls, _ in saved.values() for f in calls]
    talk_files = [f for _, talk in saved.values() for f in talk]
    if not call_files or not talk_files:
        for f in (VERIFIER, VOICES / "verifier.json"):
            f.unlink(missing_ok=True)
        print("No voices saved: Hey Gonzi is back to the general model alone.")
        return None
    model = gonzi_wake.load_model()
    name = "hey_gonzi"
    calls = [phrase_frames(model, name, read(f)) for f in call_files]
    # Other talk, plus quiet and hiss, so silence is never taken for a call.
    import numpy as np
    rng = np.random.default_rng(1)
    talk = [[f for _, f in frames(model, name, read(p))] for p in talk_files]
    talk.append([f for _, f in frames(model, name, rng.normal(0, 300, RATE * 4).astype(np.int16))])

    # Each call, and each sentence, scored by a verifier that was taught without it.
    held_calls = [sure(fit(calls[:i] + calls[i + 1:], talk), calls[i]) for i in range(len(calls))] if len(calls) > 1 else []
    held_talk = [sure(fit(calls, talk[:i] + talk[i + 1:]), talk[i]) for i in range(len(talk) - 1)]
    bar = min(0.9, max([MIN_SURE] + [t + 0.1 for t in held_talk]))

    VOICES.mkdir(parents=True, exist_ok=True)
    VERIFIER.write_bytes(pickle.dumps(fit(calls, talk)))
    result = {
        "people": list(saved), "bar": round(bar, 3),
        "calls": len(calls), "recognised": sum(s >= bar for s in held_calls),
        "other_talk_taken_for_a_call": sum(t >= bar for t in held_talk),
    }
    (VOICES / "verifier.json").write_text(json.dumps(result))
    print(f"Learned {', '.join(saved)}. Recognised {result['recognised']} of {result['calls']} calls it had not been taught; "
          f"took {result['other_talk_taken_for_a_call']} of {len(held_talk)} other sentences for a call.")
    return result


def hush(ms):
    """Keep the listener from waking Gonzi while someone is being recorded."""
    try:
        urllib.request.urlopen(urllib.request.Request(
            f"{WAKE}/pause", data=json.dumps({"ms": ms} if ms else {"off": True}).encode(),
            headers={"content-type": "application/json"}), timeout=2)
    except OSError:
        pass


def record(path, seconds):
    import numpy as np
    import gonzi_wake
    mic = gonzi_wake.wake_mic()
    if not mic:
        raise SystemExit("No microphone.")
    proc = subprocess.Popen(
        ["pw-record", "--target", mic["name"], "--rate", str(RATE), "--channels", "1", "--format", "s16", "-"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
    pcm = bytearray()
    want = int(RATE * seconds) * 2
    try:
        while len(pcm) < want:
            part = proc.stdout.read(want - len(pcm))
            if not part:
                raise SystemExit("The microphone stopped.")
            pcm += part
    finally:
        proc.kill()
    samples = np.frombuffer(bytes(pcm), dtype=np.int16).astype(float)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(bytes(pcm))
    # The loudest half second: too little means nothing was said.
    step = RATE // 2
    return max(np.sqrt(np.mean(samples[i:i + step] ** 2)) for i in range(0, len(samples) - step, step // 2))


def ask(path, words, seconds):
    while True:
        input(f"\n  Press Enter, then say:  {words}")
        hush(int(seconds * 1000) + 2000)
        time.sleep(0.3)
        print("  … listening", flush=True)
        # This microphone hears a quiet room at about 500.
        loud = record(path, seconds)
        # Over this the C920 is overloaded and what it records is squashed out of shape.
        if loud > 9000:
            print("  That came in too loud. Step back a little, or turn the microphone down in the wall's Settings.")
        elif loud > 800:
            print("  got it")
            return
        else:
            print("  I didn't hear anything, let's try that one again.")


def add(who):
    folder = VOICES / who
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    print(f"Teaching Gonzi {who}'s voice. Music off, and stand where you usually talk to him.")
    try:
        for i, words in enumerate(CALLS, 1):
            ask(folder / f"call-{i}.wav", words, 3.5)
        for i, words in enumerate(TALK, 1):
            ask(folder / f"talk-{i}.wav", words, 6)
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    finally:
        hush(0)
    print("\nLearning…")
    train()


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    person = "".join(c for c in (sys.argv[2] if len(sys.argv) > 2 else "").lower() if c.isalnum() or c in "-_")
    if command == "add" and person:
        add(person)
    elif command == "remove" and person:
        shutil.rmtree(VOICES / person, ignore_errors=True)
        train()
    elif command == "train":
        train()
    else:
        raise SystemExit(__doc__)
