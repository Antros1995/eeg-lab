"""Settings shared by all the apps."""
import os
from pathlib import Path

from .lang import tr

# Folders
EEGLAB_DIR = Path(__file__).resolve().parent.parent          # .../eeg-lab
ROOT_DIR = EEGLAB_DIR.parent                                  # the folder that contains eeg-lab
# Every session is saved here, outside the code. Override with the EEGLAB_DATA environment variable.
# The folder name "sessioni" is part of the data format (see docs/data-format.md).
DATA_DIR = Path(os.environ.get("EEGLAB_DATA", str(ROOT_DIR / "data" / "sessioni")))

# LSL stream published by Chords-Python
STREAM_TYPE = "EXG"
STREAM_NAME = "BioAmpDataStream"
NOMINAL_RATE = 500                      # samples per second per channel
SECONDS_WITHOUT_DATA = 2.0              # longer than this without samples: "data interrupted"
# Tests only: use just the stream with this source id (e.g. "UDL-SIMULATORE"). Empty = automatic choice.
SOURCE = os.environ.get("EEGLAB_SOURCE", "")
UNIT = tr("raw ADC counts (not microvolts)", "conteggi ADC grezzi (non microvolt)")

# Automated tests only: shortens every duration (1 = real durations)
DURATION_SCALE = float(os.environ.get("EEGLAB_DURATION_SCALE", "1"))

# Signal-check thresholds. PROVISIONAL: to be tuned on real recordings.
HUM_YELLOW = 1.0              # power ratio 48-52 Hz / 1-40 Hz
HUM_RED = 5.0                 # above: "strong hum". Red ONLY if the signal comes close to the ADC limits,
                              # otherwise yellow: the 50 Hz filter removes it (chosen for the dry headband,
                              # where the hum is 50-60 times the EEG but the signal stays far from the limits)
ADC_MIN, ADC_MAX = 0, 3270    # observed limits of the raw signal (counts)
LIMIT_MARGIN = 200            # "close to the limits" = less than 200 counts from 0 or 3270
MUSCLE_YELLOW = 0.35          # power ratio 30-45 Hz / 1-30 Hz
FLAT_THRESHOLD = 0.5          # standard deviation (counts) below which the signal is flat
# EEG amplitude (square root of the 1-40 Hz power, counts) below which the channel is not measuring the body.
# Measured on real data: EEG with gel electrodes 11-18; unconnected channels 0.4-3 (only the board's own noise,
# with an electronic interference at 16.5 Hz that ends up in "beta"). Before this threshold they looked "green".
WEAK_THRESHOLD = 4.0
# Electronic interference of the board: narrow peak at 16.5 Hz (or 33 Hz) between 13 and 40 Hz.
# "Peakiness" = peak / median of the 13-40 Hz spectrum. Real EEG with gel electrodes: 2-5;
# unconnected or badly connected channels: 15-200.
BOARD_INTERFERENCE_HZ = ((16.0, 17.0), (33.0, 34.0))
ELECTRONIC_PEAK_THRESHOLD = 15.0
SATURATED_FRACTION = 0.01     # fraction of samples stuck at the minimum/maximum value

# Frequency bands (Hz). The keys are part of the data format (saved results use "alfa").
BANDS = {
    "delta": (1.0, 4.0),
    "theta": (4.0, 8.0),
    "alfa": (8.0, 12.0),
    "beta": (13.0, 30.0),
}

# Interface colours
COLOR_BACKGROUND = "#1b1f2a"
COLOR_PANEL = "#252b3a"
COLOR_TEXT = "#e9ecf2"
COLOR_TEXT_DIM = "#9aa3b5"
COLOR_ACCENT = "#6c8cff"
COLOR_GREEN = "#2ecc71"
COLOR_YELLOW = "#f1c40f"
COLOR_RED = "#e74c3c"
COLOR_GREY = "#7f8c8d"
