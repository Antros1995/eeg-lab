"""Reference results of the "My EEG Lab" calculations, made with the PC code
(eeg-lab/eeglab/analysis.py as it is, with real numpy and scipy).

The Node tests (test/test_eeglab.js) redo the same calculations with web/js/eeglab/analysis.js and compare.
Signals: those of test/references/signals.json (synthetic: meditation and 6-channel headband, plus simulated
ECG and EMG, made by tools/reference_chords.py) and some cases built on purpose (flat, saturated, strong hum,
muscles, board interference, short stretches).

Usage: <python of eeg-lab> tools/reference_eeglab.py   (after tools/reference_chords.py)
"""
import json
import os
import sys
from pathlib import Path

import numpy as np

os.environ["EEGLAB_LANG"] = "en"  # the texts are compared with the English ones of the web app
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, os.environ.get("EEG_LAB", str(ROOT.parent / "eeg-lab")))
from eeglab import analysis, config  # noqa: E402

FS = 500
FOLDER = ROOT / "test" / "references"
F_MAX = 70.0  # the spectrum is compared up to 70 Hz (what the traffic light and the plot need)


def built_cases():
    rng = np.random.default_rng(7)
    t = np.arange(2000) / FS
    eeg = 15 * np.sin(2 * np.pi * 10 * t) + rng.normal(0, 8, t.size)
    cases = {
        "flat": 1300 + rng.normal(0, 0.2, t.size),
        "saturated": np.clip(1300 + 2500 * np.sin(2 * np.pi * 0.7 * t) + eeg, 0, 3270),
        "hum_far": 1300 + eeg + 400 * np.sin(2 * np.pi * 50 * t),
        "hum_near": 1500 + eeg + 1650 * np.sin(2 * np.pi * 50 * t),
        "hum_medium": 1300 + eeg + 40 * np.sin(2 * np.pi * 50 * t),
        "muscles": 1300 + eeg + rng.normal(0, 60, t.size) * 0 + 25 * np.sin(2 * np.pi * 37 * t)
        + 25 * np.sin(2 * np.pi * 41 * t) + 20 * np.sin(2 * np.pi * 33.3 * t),
        "board_interference": 1300 + rng.normal(0, 1.5, t.size) + 3 * np.sin(2 * np.pi * 16.5 * t)
        + 10 * np.sin(2 * np.pi * 2 * t),
        "weak": 1300 + rng.normal(0, 1.0, t.size),
        "good": 1300 + eeg,
        "short_1s": (1300 + eeg)[:500],
        "short_1_5s": (1300 + eeg)[:750],
        "too_short": (1300 + eeg)[:400],
    }
    return {k: np.rint(v).astype(int) for k, v in cases.items()}


def entry(name, channel, start, x):
    x = np.asarray(x, dtype=float)
    q = analysis.quality(x, FS)
    f, P = analysis.psd(x, FS, 2.0) if len(x) >= FS // 2 else (None, None)
    v = {"signal": name, "channel": channel, "start": start, "n": int(len(x)), "quality": q}
    if f is not None:
        m = f <= F_MAX
        v["f"] = f[m].tolist()
        v["P"] = P[m].tolist()
        v["bands"] = analysis.band_powers(f, P)[1]
        v["alpha_peak"] = analysis.alpha_peak(f, P)
        v["muscles"] = analysis.muscle_index(f, P)
    return v


def main():
    signals = json.loads((FOLDER / "signals.json").read_text(encoding="utf-8"))
    entries = []
    for name in ("meditation", "headband", "ecg", "emg"):
        X = np.asarray(signals[name], dtype=float)
        channels = range(6) if name in ("meditation", "headband") else [0]
        for start in range(0, len(X) - 2000 + 1, 1000):  # 4 s every 2 s, like the traffic light
            for c in channels:
                entries.append(entry(name, c, start, X[start:start + 2000, c]))
    built = built_cases()
    for name, x in built.items():
        entries.append(entry(name, 0, 0, x))
    output = {
        "fs": FS,
        "thresholds": {k: getattr(config, k) for k in sorted([
            "ADC_MAX", "ADC_MIN", "BANDS", "BOARD_INTERFERENCE_HZ", "LIMIT_MARGIN", "HUM_YELLOW", "HUM_RED",
            "WEAK_THRESHOLD", "MUSCLE_YELLOW", "FLAT_THRESHOLD", "ELECTRONIC_PEAK_THRESHOLD",
            "SATURATED_FRACTION"])},
        "built": {k: v.tolist() for k, v in built.items()},
        "entries": entries,
    }
    (FOLDER / "eeglab_quality.json").write_text(json.dumps(output), encoding="utf-8")
    states = {}
    for v in entries:
        states[v["quality"]["motivo"]] = states.get(v["quality"]["motivo"], 0) + 1
    print(f"{len(entries)} stretches analysed")
    for reason, n in sorted(states.items(), key=lambda x: -x[1]):
        print(f"  {n:4d}  {reason}")


if __name__ == "__main__":
    main()
