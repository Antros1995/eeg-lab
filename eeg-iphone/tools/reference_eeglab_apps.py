"""Reference results of the analyses of the tiles (Headband test, Meditation, LED, Go/NoGo, Oddball),
computed with the PC code as it is (eeg-lab/eeglab/apps/*.py) on fake but realistic sessions.
test/test_eeglab_apps.js compares them with web/js/eeglab/measures.js.

The PC functions are methods of Qt windows: here they are called with a "fake" object in place of the window,
which has only what the analysis needs (signal, phases, events, save_csv...). No window is opened and no file
is written in eeg-lab or in the sessions folder. All the signals are synthetic.

Usage: <python of eeg-lab> tools/reference_eeglab_apps.py
(in PowerShell first: $env:PYTHONIOENCODING = "utf-8")
"""
import base64
import json
import os
import random
import sys
import tempfile
from itertools import combinations
from pathlib import Path
from types import SimpleNamespace

os.environ["EEGLAB_LANG"] = "en"
os.environ["EEGLAB_DATA"] = tempfile.mkdtemp(prefix="eeglab_ref_")  # empty history for the Go/NoGo
import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, os.environ.get("EEG_LAB", str(ROOT.parent / "eeg-lab")))
from eeglab.apps import gonogo, headband_test, led_alpha, led_ssvep, meditation, oddball  # noqa: E402

FS = 500
T0 = 1000.0
FOLDER = ROOT / "test" / "references"


def times(n):
    return T0 + np.arange(n) / FS


def encode(X):
    """Integer matrix (samples × channels) → base64 of little-endian Int16 (row by row)."""
    return base64.b64encode(np.asarray(X, dtype="<i2").tobytes()).decode("ascii")


def clean(v):
    """numpy numbers → JSON numbers (NaN/inf → None), recursively."""
    if isinstance(v, dict):
        return {k: clean(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [clean(x) for x in v]
    if isinstance(v, (np.bool_, bool)):
        return bool(v)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        return float(v) if np.isfinite(v) else None
    return v


class FakeSession:
    def __init__(self, events=()):
        self.t0 = T0
        self.events = list(events)
        self.folder = Path(os.environ["EEGLAB_DATA"]) / "fake"
        self.csv = {}

    def save_csv(self, name, header, rows, description=None):
        self.csv[name] = {"header": list(header), "rows": [list(r) for r in rows]}

    def save_figure(self, fig, name, description=""):
        plt.close(fig)
        return name

    def event(self, *a, **k):
        pass


class Mute:
    """In place of the Qt widgets: accepts any call."""

    def __getattr__(self, name):
        return lambda *a, **k: None


def phases_from(listing):
    """[(name, start_s, end_s)] → phase_times(name) as on the PC."""
    def phase_times(name):
        return [(T0 + a, T0 + b) for n, a, b in listing if n == name]
    return phase_times


def blink_wave(n_samples, amplitude):
    return amplitude * np.hanning(n_samples)


# ====================================================================== Headband test
def headband_case(rng):
    phases = [("riposo", 0, 6), ("ciglia", 6, 12), ("chiusi", 12, 21), ("aperti", 21, 30), ("chiusi", 30, 39),
              ("aperti", 39, 48), ("denti", 48, 51), ("rilassa", 51, 54), ("denti", 54, 57), ("rilassa", 57, 60)]
    beep_s = [7.0, 8.5, 10.0]
    n = 60 * FS
    t = np.arange(n) / FS
    X = np.zeros((n, 6))
    closed = np.zeros(n, bool)
    teeth = np.zeros(n, bool)
    for name, a, b in phases:
        m = (t >= a) & (t < b)
        if name == "chiusi":
            closed |= m
        if name == "denti":
            teeth |= m
    for c in range(6):
        back = c >= 3
        noise = rng.normal(0, 7 + c, n)
        slow = 14 * np.sin(2 * np.pi * 2.3 * t + c) + 9 * np.sin(2 * np.pi * 6.2 * t + 2 * c)
        alpha_amplitude = np.where(closed, 22 if back else 5, 6 if back else 4)
        alpha = alpha_amplitude * np.sin(2 * np.pi * (9.5 + 0.3 * c) * t + c)
        hum = (2 + 25 * c) * np.sin(2 * np.pi * 50 * t + 0.4 * c)
        muscles = np.where(teeth, rng.normal(0, 25 if c in (0, 2, 3, 5) else 8, n), 0)
        x = 1300 + 20 * c + noise + slow + alpha + hum + muscles
        if not back:  # the blinks are seen at the front
            for b in beep_s:
                i = int((b + 0.25) * FS)
                x[i:i + 150] += blink_wave(150, 160 - 40 * c)
        X[:, c] = x
    X[:, 4] = 1300 + rng.normal(0, 0.8, n)  # Neck centre unconnected: too weak
    X = np.clip(np.round(X), 0, 3270)
    T = times(n)
    phase_times = phases_from(phases)
    pc_phases = {name: phase_times(name) for name in ("riposo", "chiusi", "aperti", "denti", "rilassa")}
    beeps = [T0 + b for b in beep_s]
    names = headband_test.SHORT_NAMES
    derivations = [(names[i], [i], X[:, i]) for i in range(6)]
    derivations += [(f"{names[i]} – {names[j]}", [i, j], X[:, i] - X[:, j]) for i, j in combinations(range(6), 2)]
    results = []
    for name, channels, x in derivations:
        r = headband_test.HeadbandTest._measure(None, T, x, FS, pc_phases, beeps)
        results.append({"name": name, "channels": channels, **r})
    return {"data": encode(X), "channels": 6, "n": n,
            "phases": {k: [list(p) for p in v] for k, v in pc_phases.items()}, "beeps": beeps, "results": results}


# ====================================================================== Meditation
def meditation_case(rng):
    n = 150 * FS
    t = np.arange(n) / FS
    alpha = (14 + 6 * np.sin(2 * np.pi * t / 70)) * np.sin(2 * np.pi * 9.8 * t)
    theta = (4 + 3 * (t / 150)) * np.sin(2 * np.pi * 6.1 * t + 1)
    tension = np.clip((t - 80) / 50, 0, 1)
    muscles = tension * rng.normal(0, 14, n)
    x = 1300 + rng.normal(0, 6, n) + alpha + theta + muscles + 30 * np.sin(2 * np.pi * 50 * t)
    x = np.clip(np.round(x), 0, 3270)
    T = times(n)
    distractions = [T0 + s for s in (22.3, 47.0, 71.8, 99.5, 128.2)]
    events = [(d, "distrazione", str(k + 1)) for k, d in enumerate(distractions)]
    session = FakeSession(events)
    fake = SimpleNamespace(signal=lambda: (T, x), stream=SimpleNamespace(fs=FS), session=session,
                           phase_times=phases_from([("meditazione", 5, 145)]))
    outcome = meditation.Meditation.analyse(fake, True)
    return {"data": encode(x[:, None]), "channels": 1, "n": n, "start": T0 + 5, "end": T0 + 145,
            "distractions": distractions, "results": outcome["results"], "band_series": session.csv["serie_bande.csv"],
            "summary": outcome["summary"]}


# ====================================================================== LED
def led_case(rng):
    n = 30 * FS
    t = np.arange(n) / FS
    base = 1300 + rng.normal(0, 6, n) + (8 + 6 * np.sin(2 * np.pi * t / 9)) * np.sin(2 * np.pi * 10.2 * t)
    flash = (np.where(t > 15, 3.0, 0.0) * np.sin(2 * np.pi * 15.0 * t)
             + np.where(t > 15, 1.5, 0.0) * np.sin(2 * np.pi * 30 * t))
    x = np.round(base + flash)
    alpha = []
    ssvep = []
    for k in range(0, 28 * FS, 500 * 3):
        seg = x[k:k + 2 * FS]
        alpha.append({"start": k, "value": led_alpha.LedAlpha.compute_value(None, seg, FS)})
        for f in (15.0, 18.0, 20.0, 22.5):
            fake = SimpleNamespace(frequency=f)
            ssvep.append({"start": k, "frequency": f, "value": led_ssvep.LedSsvep.compute_value(fake, seg, FS)})
    frequencies = {str(r): led_ssvep.choose_frequency(r) for r in (30, 50, 60, 75, 90, 100, 120, 144, 165, 240, 24)}

    # a fake LED session: values every 250 ms in calibration and use, then calibration and summary as on the PC
    sessions = []
    for k, (low, high, use_mean) in enumerate(((1.0, 1.6, 1.3), (1.2, 1.25, 1.2), (1.5, 1.0, 1.2))):
        listing = [("preparazione", 0, 8), ("cal_aperti", 8, 28), ("cal_chiusi", 28, 48), ("uso", 48, 108)]
        series = []
        smooth = None
        on = False
        calibration = None
        fake = SimpleNamespace(LOW_PHASE="cal_aperti", HIGH_PHASE="cal_chiusi", SKIP_S=3.0, MIN_SEPARATION=0.1,
                               phase_times=phases_from(listing), r_subtext=Mute(), session=FakeSession(),
                               calibrated=False, calibration=None)
        for i in range(int(100 / 0.25)):
            ts = 8.0 + 0.25 * i
            name = next(n for n, a, b in listing if a <= ts < b)
            if name == "uso" and calibration is None:
                fake.series = series
                led_alpha.LedWindow._calibrate(fake)
                calibration = fake.calibration or {}
            mean = {"cal_aperti": low, "cal_chiusi": high}.get(name, use_mean + 0.3 * np.sin(ts / 3))
            v = float(mean + rng.normal(0, 0.08))
            smooth = v if smooth is None else 0.6 * smooth + 0.4 * v
            level = None
            if calibration:
                level = float(np.clip(0.5 + (smooth - calibration["soglia"]) / calibration["scala"], 0, 1))
                on = level > 0.45 if on else level > 0.55
            series.append((T0 + ts, v, smooth, level, on, name))
        fake.series = series
        fake.VALUE_NAME = "potenza_alfa"
        fake.PERIOD_MS = 250
        fake.result_explanation_html = lambda: ""
        outcome = led_alpha.LedWindow.analyse(fake, True)
        sessions.append({"series": [list(s) for s in series], "phases": [[n, T0 + a, T0 + b] for n, a, b in listing],
                         "calibration": fake.calibration, "results": outcome["results"]})
    return {"data": encode(x[:, None]), "n": n, "alpha": alpha, "ssvep": ssvep, "frequencies": frequencies,
            "sessions": sessions}


# ====================================================================== Go/NoGo
def gonogo_case(rng):
    sequence = gonogo.make_sequence(120, 40, random.Random(7))
    trials = []
    t = T0 + 5
    for k, p in enumerate(sequence):
        p = dict(p)
        p["t"] = t
        u = rng.random()
        if p["kind"] == "go":
            rt = None if u < 0.04 else (rng.uniform(90, 140) if u < 0.06 else float(rng.normal(380 + 0.4 * k, 55)))
        else:
            rt = float(rng.normal(330, 40)) if u < 0.2 else None
        p["rt_ms"] = rt
        p["response_t"] = None if rt is None else t + rt / 1000
        p["outcome"] = gonogo.judge(p)
        trials.append(p)
        t += rng.uniform(1.1, 1.4)
    session = FakeSession()
    fake = SimpleNamespace(block="test", trials=trials, session=session, with_eeg=False, KIND="go_nogo",
                           practice_results=[], parameters={})
    outcome = gonogo.GoNoGo.analyse(fake, True)
    return {"trials": trials, "results": outcome["results"], "csv": session.csv["prove.csv"]}


# ====================================================================== Oddball
def oddball_case(rng):
    sequence = oddball.make_sequence(90, random.Random(3))
    n = 125 * FS
    t = np.arange(n) / FS
    x = 1300 + rng.normal(0, 7, n) + 9 * np.sin(2 * np.pi * 10 * t) + 40 * np.sin(2 * np.pi * 50 * t)
    tones = []
    ts = 4.0
    axis = np.arange(int(0.8 * FS)) / FS
    p300 = 9 * np.exp(-((axis - 0.34) ** 2) / (2 * 0.06 ** 2))
    n1 = -4 * np.exp(-((axis - 0.1) ** 2) / (2 * 0.02 ** 2))
    for kind in sequence:
        i = int(round(ts * FS))
        x[i:i + len(axis)] += n1 + (p300 if kind == oddball.RARE else 0.15 * p300)
        tones.append((T0 + ts, kind))
        ts += rng.uniform(1.1, 1.4)
    for s in (20.37, 61.02, 97.5):  # blinks: these trials must be rejected
        i = int(s * FS)
        x[i:i + 160] += blink_wave(160, 260)
    x = np.clip(np.round(x), 0, 3270)
    T = times(n)
    session = FakeSession()
    fake = SimpleNamespace(signal=lambda: (T, x), stream=SimpleNamespace(fs=FS), session=session, tones=tones,
                           count=17)
    outcome = oddball.Oddball.analyse(fake, True)
    return {"data": encode(x[:, None]), "n": n, "tones": [list(v) for v in tones], "results": outcome["results"],
            "means": session.csv["medie.csv"], "trials": session.csv["prove.csv"],
            "sequence_ok": all(v == oddball.FREQUENT for v in sequence[:5])}


def main():
    rng = np.random.default_rng(2026)
    out = {"fs": FS, "t0": T0, "headband": headband_case(rng), "meditation": meditation_case(rng),
           "led": led_case(rng), "gonogo": gonogo_case(rng), "oddball": oddball_case(rng)}
    path = FOLDER / "eeglab_apps.json"
    path.write_text(json.dumps(clean(out), ensure_ascii=False), encoding="utf-8")
    h = out["headband"]["results"]
    print(f"Written {path} ({path.stat().st_size // 1024} KB)")
    print("headband:", [(r["name"], r["stato"], None if r["alfa"] is None else round(r["alfa"], 2)) for r in h[:6]])
    print("meditation:", out["meditation"]["summary"])
    print("led:", [s["results"]["percentuale_acceso"] for s in out["led"]["sessions"]])
    print("gonogo:", {k: out["gonogo"]["results"][k] for k in ("rt_medio_ms", "omissioni", "commissioni", "anticipate")})
    r = out["oddball"]["results"]
    print("oddball:", r["giudizio"], r["prove_valide_rari"], r["prove_valide_frequenti"], r["p_valore"])


if __name__ == "__main__":
    main()
