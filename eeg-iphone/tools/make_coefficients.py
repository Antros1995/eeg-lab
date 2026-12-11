"""Computes with scipy the coefficients of the filters used by the Chords-Python apps and by eeg-lab, and writes them
in web/js/chords/coefficients.js and web/js/eeglab/coefficients.js, so the JavaScript version uses numbers that
are identical bit for bit.

The board (NPG Lite, Chords BLE firmware) always runs at 500 Hz: Chords-Python publishes the LSL stream at 500.
The calls below are copied from the chordspy files (named next to every filter).

Usage: <root>\\eegenv\\Scripts\\python.exe tools\\make_coefficients.py   (from the eeg-iphone folder)
"""
import json
from pathlib import Path

import scipy
from scipy.signal import butter, iirnotch, lfilter_zi, sosfilt_zi

FS = 500
WEB_JS = Path(__file__).resolve().parent.parent / "web" / "js"


def iir(b, a, with_zi=False):
    entry = {"b": [float(x) for x in b], "a": [float(x) for x in a]}
    if with_zi:
        entry["zi"] = [float(x) for x in lfilter_zi(b, a)]
    return entry


def chords_filters():
    filters = {}
    # heartbeat_ecg.py:75  butter(4, 20.0 / (0.5 * fs), btype='low')  → used with filtfilt
    filters["ecg_low_pass_20"] = iir(*butter(4, 20.0 / (0.5 * FS), btype="low"), with_zi=True)
    # emgenvelope.py:76  butter(4, 70.0 / (0.5 * fs), btype='high')  → used with filtfilt
    filters["emg_high_pass_70"] = iir(*butter(4, 70.0 / (0.5 * FS), btype="high"), with_zi=True)
    # eog.py:80 and keystroke.py:57  butter(4, 10.0 / (0.5 * fs), btype='low'); eog.py:81 uses lfilter_zi
    filters["eog_low_pass_10"] = iir(*butter(4, 10.0 / (0.5 * FS), btype="low"), with_zi=True)
    # ffteeg.py:29-30  iirnotch(50, 30, fs) and butter(4, [0.5/(fs/2), 45/(fs/2)], btype='band')
    filters["fft_notch_50"] = iir(*iirnotch(50, 30, FS))
    filters["fft_band_05_45"] = iir(*butter(4, [0.5 / (FS / 2), 45.0 / (FS / 2)], btype="band"))
    # beetle.py:43-44  iirnotch(50/(fs/2), 30) and butter(4, [0.5/(fs/2), 48/(fs/2)], btype='band')
    filters["beetle_notch_50"] = iir(*iirnotch(50.0 / (FS / 2), 30.0))
    filters["beetle_band_05_48"] = iir(*butter(4, [0.5 / (FS / 2), 48.0 / (FS / 2)], btype="band"))
    return filters


# The bands used by analysis.filtered in the PC apps: 1-40 (plots, check), 0.5-10 (blinks in the Headband
# test), 0.5-20 (Go/NoGo and Oddball)
EEGLAB_BANDS = [(1.0, 40.0), (0.5, 10.0), (0.5, 20.0)]


def sos_filter(sos):
    """Filter in second-order sections, as scipy.signal.sosfiltfilt uses it."""
    sections = len(sos)
    ntaps = 2 * sections + 1 - min(int((sos[:, 2] == 0).sum()), int((sos[:, 5] == 0).sum()))
    return {"sos": [[float(v) for v in row] for row in sos],
            "zi": [[float(v) for v in row] for row in sosfilt_zi(sos)],
            "padlen": 3 * ntaps}   # default padlen of sosfiltfilt


def eeglab_filters():
    """Filters of eeg-lab/eeglab/analysis.py (filtered): 50 and 100 Hz notch with filtfilt and 2nd-order
    Butterworth band-pass with sosfiltfilt (as on the PC)."""
    filters = {
        "notch_50": iir(*iirnotch(50.0, 30.0, FS), with_zi=True),
        "notch_100": iir(*iirnotch(100.0, 30.0, FS), with_zi=True),
    }
    for low, high in EEGLAB_BANDS:
        sos = butter(2, [low, high], btype="bandpass", fs=FS, output="sos")
        filters[f"band_{low:g}_{high:g}"] = sos_filter(sos)
    return filters


HEADER = "// GENERATED FILE from tools/make_coefficients.py (scipy " + scipy.__version__ + "): do not edit by hand.\n"

if __name__ == "__main__":
    destination = WEB_JS / "eeglab" / "coefficients.js"
    destination.write_text(
        HEADER + "// Filters of eeg-lab/eeglab/analysis.py at " + str(FS) + " Hz.\n"
        "export const FILTERS = " + json.dumps(eeglab_filters(), indent=2) + ";\n",
        encoding="utf-8",
    )
    print("Written:", destination)
    destination = WEB_JS / "chords" / "coefficients.js"
    destination.write_text(
        HEADER + "// Coefficients of the filters of the Chords-Python apps at " + str(FS) + " Hz, identical to the PC ones.\n"
        "export const SAMPLE_RATE = " + str(FS) + ";\n"
        "export const FILTERS = " + json.dumps(chords_filters(), indent=2) + ";\n",
        encoding="utf-8",
    )
    print("Written:", destination)
