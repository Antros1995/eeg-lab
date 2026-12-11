"""Reference results of the other functions of eeg-lab/eeglab/analysis.py used by the tiles
(filters, mean spectrum, bands over time, SSVEP, epochs, artefact rejection, Welch t test, correlation),
computed with the PC code as it is. test/test_eeglab_functions.js compares them with web/js/eeglab/analysis.js.

Usage: <python of eeg-lab> tools/reference_eeglab_functions.py   (after tools/reference_chords.py)
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
from scipy import stats

os.environ["EEGLAB_LANG"] = "en"
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, os.environ.get("EEG_LAB", str(ROOT.parent / "eeg-lab")))
from eeglab import analysis  # noqa: E402

FS = 500
FOLDER = ROOT / "test" / "references"


def as_list(v):
    return [None if not np.isfinite(x) else float(x) for x in np.asarray(v, dtype=float)]


def main():
    signals = json.loads((FOLDER / "signals.json").read_text(encoding="utf-8"))
    meditation = np.asarray(signals["meditation"], dtype=float)  # 25 s, synthetic meditation
    headband = np.asarray(signals["headband"], dtype=float)      # 20 s, synthetic 6-channel headband
    rng = np.random.default_rng(11)
    out = {"fs": FS}

    # ---- filters
    filters = []
    for name, X in (("meditation", meditation), ("headband", headband)):
        for c in (0, 3):
            x = X[:3000, c]
            for band in ((None, None), (1.0, 40.0), (0.5, 10.0), (0.5, 20.0)):
                y = analysis.filtered(x, FS, *band)
                filters.append({"signal": name, "channel": c, "n": 3000, "band": list(band) if band[0] else None,
                                "y": as_list(y)})
    short = meditation[:1200, 0]
    filters.append({"signal": "meditation", "channel": 0, "n": 1200, "band": [1.0, 40.0],
                    "y": as_list(analysis.filtered(short, FS, 1.0, 40.0))})
    out["filters"] = filters

    # ---- mean spectrum of segments of different length
    segs = [meditation[0:3000, 0], meditation[4000:6500, 0], meditation[7000:11000, 0]]
    f, P = analysis.mean_psd(segs, FS)
    out["mean_psd"] = {"stretches": [[0, 3000], [4000, 6500], [7000, 11000]], "f": as_list(f[f <= 60]),
                       "P": as_list(P[f <= 60])}

    # ---- bands over time (meditation)
    T = np.arange(len(meditation)) / FS + 100.0
    series = {}
    for c in (0, 1):
        times, s = analysis.band_series(T, meditation[:, c], FS, 10.0, 5.0)
        series[c] = {"times": as_list(times), **{k: as_list(v) for k, v in s.items()}}
    out["band_series"] = series

    # ---- SSVEP: 15 Hz peak added to the signal
    t = np.arange(1000) / FS
    ssvep = []
    for amplitude in (0.0, 3.0, 10.0):
        x = meditation[2000:3000, 0] + amplitude * np.sin(2 * np.pi * 15.0 * t)
        f, P = analysis.psd(x, FS, 2.0)
        ssvep.append({"amplitude": amplitude, "x": as_list(x), "snr15": analysis.frequency_snr(f, P, 15.0),
                      "snr30": analysis.frequency_snr(f, P, 30.0), "snr7": analysis.frequency_snr(f, P, 7.5)})
    out["ssvep"] = ssvep

    # ---- epochs and artefact rejection (with a gap in the times to test the 50 ms rule)
    x_art = meditation[:, 0].copy()
    x_art[5000:5100] += 400 * np.hanning(100)      # a "blink" at 110 s: that epoch must be rejected
    y = analysis.filtered(x_art, FS, 0.5, 20.0)
    T2 = T.copy()
    T2[6000:] += 0.08          # 80 ms gap after sample 6000
    events = list(np.arange(100.6, 124.0, 1.3)) + [100.05, 124.9]
    axis, ep, kept = analysis.epochs(T2, y, events, FS, 0.2, 0.8)
    ok = analysis.reject_artifacts(ep)
    out["epochs"] = {"gap_from": 6000, "gap": 0.08, "start_T": 100.0, "events": as_list(events), "axis": as_list(axis),
                     "kept": [int(k) for k in kept], "ok": [bool(v) for v in ok],
                     "ep": [as_list(e) for e in ep], "y": as_list(y)}

    # ---- Welch t test and correlation
    ttest = []
    for n1, n2, shift in ((40, 160, 0.0), (40, 160, 0.4), (12, 30, 0.9), (60, 60, -0.2), (10, 25, 1.2)):
        a = rng.normal(shift, 1.0, n1) * 7
        b = rng.normal(0.0, 1.3, n2) * 7
        r = stats.ttest_ind(a, b, equal_var=False)
        ttest.append({"a": as_list(a), "b": as_list(b), "t": float(r.statistic), "p": float(r.pvalue)})
    out["ttest"] = ttest
    a, b = rng.normal(size=50), rng.normal(size=50)
    b = 0.6 * a + 0.4 * b
    out["correlation"] = {"a": as_list(a), "b": as_list(b), "r": float(np.corrcoef(a, b)[0, 1])}

    (FOLDER / "eeglab_functions.json").write_text(json.dumps(out), encoding="utf-8")
    print("filters:", len(filters), "· epochs kept:", len(kept), "valid:", int(np.sum(ok)),
          "· p of the t tests:", [round(x["p"], 4) for x in ttest])


if __name__ == "__main__":
    main()
