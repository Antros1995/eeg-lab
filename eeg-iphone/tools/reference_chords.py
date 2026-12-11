"""Runs the ORIGINAL code of the Chords-Python apps on test signals and saves the results in
eeg-iphone\\test\\references\\*.json. The Node tests (test\\test_chords_apps.js) make the JavaScript version
do the same calculations and check that the results are equal.

What is fake and what is real:
- REAL: the chordspy files (imported or executed as they are), numpy, scipy, neurokit2, PyQt5/pyqtgraph
  (real but invisible windows, QT_QPA_PLATFORM=offscreen).
- FAKE: the LSL stream (it gives the samples in packets of 10 every 20 ms, like the board), the clock
  (time.time moves forward when this script says so, so the result is always the same), pygame and tkinter
  (no window; what would be drawn is recorded).
- SYNTHETIC: all the test signals (signals.json) are generated here with a fixed seed. No real recording is used.

Usage: <python with the Chords-Python requirements> tools\\reference_chords.py [name ...]
Set CHORDS_PYTHON to the Chords-Python folder if it is not next to this repository.
No Chords file is modified.
"""
import ast
import contextlib
import io
import json
import math
import os
import sys
import tempfile
import types
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

ROOT = Path(__file__).resolve().parent.parent
CHORDS = Path(os.environ.get("CHORDS_PYTHON", ROOT.parent / "Chords-Python"))
CHORDSPY = CHORDS / "chordspy"
OUTPUT = ROOT / "test" / "references"
sys.path.insert(0, str(CHORDS))

import queue  # noqa: E402,F401  (imported before replacing time/threading for the games)
import numpy as np  # noqa: E402
import pylsl  # noqa: E402
import scipy.integrate  # noqa: E402,F401
import scipy.signal  # noqa: E402,F401
import neurokit2  # noqa: E402,F401

FS = 500
PACKET = 10  # samples per Bluetooth packet (one every 20 ms)


# ------------------------------------------------------------------ fake clock and LSL

class Clock:
    def __init__(self):
        self.t = 0.0
        self.timers = []  # (when, function) for the fake threading.Timer

    def go(self, t):
        self.t = max(self.t, t)
        due = sorted([x for x in self.timers if x[0] <= self.t], key=lambda x: x[0])
        self.timers = [x for x in self.timers if x[0] > self.t]
        for _, f in due:
            f()


CLOCK = Clock()
FAKE_TIME = types.SimpleNamespace(
    time=lambda: CLOCK.t,
    perf_counter=lambda: CLOCK.t,
    sleep=lambda s: CLOCK.go(CLOCK.t + s),
)


def arrival(index):
    """Moment when sample number `index` arrives (in packet index // 10)."""
    return (index // PACKET + 1) * PACKET / FS


class FakeInfo:
    def __init__(self, n):
        self.n = n

    def nominal_srate(self):
        return float(FS)

    def channel_count(self):
        return self.n

    def name(self):
        return "BioAmpDataStream"


class FakeInlet:
    """Like pylsl.StreamInlet, but the samples arrive according to CLOCK (10 every 20 ms)."""

    def __init__(self, samples, at_end=None, before_giving=None):
        self.samples = [[float(v) for v in row] for row in samples]
        self.read = 0
        self.taken = []  # how many samples every call returned
        self.at_end = at_end  # called when a blocking pull_sample() runs out of data
        self.before_giving = before_giving  # called before returning a sample (for the games)

    def info(self):
        return FakeInfo(len(self.samples[0]))

    def arrived(self):
        return min(len(self.samples), PACKET * int(math.floor(CLOCK.t * FS / PACKET + 1e-9)))

    def _wait(self, timeout):
        """Without samples ready: waits for the next packet (at most `timeout` seconds)."""
        if self.read < self.arrived():
            return True
        if self.read >= len(self.samples):
            if timeout is None:
                if self.at_end:
                    self.at_end()
                return False
            CLOCK.go(CLOCK.t + timeout)
            return False
        following = arrival(self.read)
        if timeout is None or following <= CLOCK.t + timeout:
            CLOCK.go(following)
            return True
        CLOCK.go(CLOCK.t + timeout)
        return False

    def pull_chunk(self, timeout=0.0, max_samples=1024):
        if timeout and timeout > 0:
            self._wait(timeout)
        n = max(0, min(max_samples, self.arrived() - self.read))
        out = self.samples[self.read:self.read + n]
        self.read += n
        self.taken.append(n)
        return out, [CLOCK.t] * n

    def pull_sample(self, timeout=None):
        if not self._wait(timeout):
            self.taken.append(0)
            return (None, None) if timeout is not None else ([], None)
        if self.before_giving:
            self.before_giving(self.read)
        sample = self.samples[self.read]
        self.read += 1
        self.taken.append(1)
        return sample, CLOCK.t


CURRENT_INLET = None
pylsl.resolve_streams = lambda *a, **k: [FakeInfo(len(CURRENT_INLET.samples[0]))]
pylsl.resolve_byprop = lambda *a, **k: [FakeInfo(len(CURRENT_INLET.samples[0]))]
pylsl.StreamInlet = lambda info, *a, **k: CURRENT_INLET


def new_inlet(samples, **options):
    global CURRENT_INLET
    CLOCK.__init__()
    CURRENT_INLET = FakeInlet(samples, **options)
    return CURRENT_INLET


def as_list(v):
    return [float(x) for x in np.asarray(v).ravel()]


# ------------------------------------------------------------------ synthetic test signals

def pink_noise(rng, n, scale):
    """Noise with a 1/f spectrum, like the background of the EEG."""
    spectrum = np.fft.rfft(rng.normal(0, 1, n))
    f = np.fft.rfftfreq(n, 1 / FS)
    f[0] = f[1]
    x = np.fft.irfft(spectrum / np.sqrt(f), n)
    return scale * x / x.std()


def board_noise(rng, n, amplitude=1.0):
    """A channel that touches nothing: board noise with the electronic interference at 16.5 Hz (and 33 Hz)."""
    t = np.arange(n) / FS
    return (1300 + rng.normal(0, amplitude, n) + 1.5 * amplitude * np.sin(2 * np.pi * 16.5 * t)
            + 0.7 * amplitude * np.sin(2 * np.pi * 33 * t + 1.0))


def synthetic_eeg(rng, n, alpha_hz=8.5, alpha=12.0, background=9.0, hum=3.0, offset=1300):
    """EEG-like signal in board counts: 1/f background, alpha bursts with a slowly changing envelope, mains hum."""
    t = np.arange(n) / FS
    envelope = 0.5 + 0.5 * np.sin(2 * np.pi * 0.07 * t + rng.uniform(0, 6)) ** 2
    phase = 2 * np.pi * alpha_hz * t + 0.3 * np.cumsum(rng.normal(0, 0.02, n))
    return (offset + 20 * np.sin(2 * np.pi * 0.05 * t) + pink_noise(rng, n, background)
            + alpha * envelope * np.sin(phase) + hum * np.sin(2 * np.pi * 50 * t))


def signals():
    rng = np.random.default_rng(2026)
    t = np.arange(12500) / FS  # 25 s

    # meditation: channel 1 = EEG on the neck with alpha and two stretches of tense muscles, the others unconnected
    eeg = synthetic_eeg(rng, t.size)
    for a, b in [(9.0, 11.0), (19.0, 20.5)]:
        inside = (t >= a) & (t < b)
        muscles = scipy.signal.sosfiltfilt(scipy.signal.butter(4, [30, 45], "bandpass", fs=FS, output="sos"),
                                           rng.normal(0, 1, t.size))
        eeg[inside] += 25 * muscles[inside] / muscles.std()
    meditation = np.column_stack([eeg] + [board_noise(rng, t.size) for _ in range(5)])

    # headband: forehead (channels 1-3) not touching, neck (channels 4-6) connected but with strong hum
    th = np.arange(10000) / FS  # 20 s
    headband = [board_noise(rng, th.size, 1.3) for _ in range(3)]
    for k, hum in enumerate([300.0, 120.0, 40.0]):
        x = synthetic_eeg(rng, th.size, alpha_hz=9.0, alpha=18.0, background=12.0, hum=hum, offset=1500 + 200 * k)
        if k == 0:  # the first one comes off the skin for a moment and hits the limits of the ADC
            inside = (th >= 7.0) & (th < 8.2)
            x[inside] += 2600 * np.sin(np.pi * (th[inside] - 7.0) / 1.2)
        headband.append(np.clip(x, 0, 3270))
    headband = np.column_stack(headband)

    # fake ECG (neurokit2) in board counts, with hum and noise
    import neurokit2 as nk
    ecg_mv = nk.ecg_simulate(duration=25, sampling_rate=FS, heart_rate=72, random_state=42)
    ecg = np.rint(1300 + 400 * ecg_mv + 15 * np.sin(2 * np.pi * 50 * t) + rng.normal(0, 3, t.size))

    # eyes: blinks (bumps of 0.06 s) on a slowly drifting background
    eog = 1300 + 30 * np.sin(2 * np.pi * 0.2 * t) + 10 * np.sin(2 * np.pi * 50 * t) + rng.normal(0, 8, t.size)
    for c in [2.0, 3.1, 5.5, 6.0, 9.3, 12.0, 12.4, 15.8, 18.0, 21.5, 21.8, 22.1]:
        eog += 500 * np.exp(-((t - c) ** 2) / (2 * 0.06 ** 2))
    eog = np.rint(eog)

    # muscles: strong noise in stretches
    emg = 1300 + 20 * np.sin(2 * np.pi * 50 * t) + rng.normal(0, 5, t.size)
    for a, b, amp in [(3, 5, 120), (9, 10.5, 300), (15, 18, 80)]:
        inside = (t >= a) & (t < b)
        emg[inside] += rng.normal(0, amp, inside.sum())
    emg = np.rint(emg)

    # Morse: channel 1 = blinks (vertical), channel 2 = eyes left/right (horizontal)
    tm = np.arange(17500) / FS  # 35 s
    vert = 2048 + rng.normal(0, 6, tm.size) + 8 * np.sin(2 * np.pi * 50 * tm)
    horiz = 2048 + rng.normal(0, 6, tm.size) + 8 * np.sin(2 * np.pi * 50 * tm)
    sequence = [("L", 2.0), ("L", 4.0), ("L", 6.0), ("B", 8.0), ("B", 8.45),  # ... = S, send
                ("R", 11.0), ("R", 13.0), ("R", 15.0), ("B", 17.0), ("B", 17.45),  # --- = O, send
                ("L", 20.0), ("R", 22.0), ("B", 24.0), ("B", 24.4), ("B", 24.8),  # .- then 3 blinks = delete
                ("R", 27.0), ("B", 29.5), ("B", 29.9)]  # - = T, send
    for kind, c in sequence:
        if kind == "B":
            vert += 900 * np.exp(-((tm - c) ** 2) / (2 * 0.05 ** 2))
        else:
            sign = -1 if kind == "L" else 1
            inside = (tm >= c) & (tm < c + 0.5)
            horiz[inside] += sign * 700
    morse = np.column_stack([np.rint(vert), np.rint(horiz), np.full(tm.size, 2048), np.full(tm.size, 2048),
                             np.full(tm.size, 2048), np.full(tm.size, 2048)])

    def six(column):  # same values on 6 channels (the apps read channel 1)
        return np.column_stack([column] + [np.full(column.size, 1300)] * 5)

    return {
        "meditation": np.rint(meditation).astype(int).tolist(),
        "headband": np.rint(headband).astype(int).tolist(),
        "ecg": six(ecg).astype(int).tolist(),
        "eog": six(eog).astype(int).tolist(),
        "emg": six(emg).astype(int).tolist(),
        "morse": morse.astype(int).tolist(),
        # Tug of War: player A = channel 1, B = channel 2 → here the two neck channels of the headband
        "game": np.rint(headband[:, [3, 4, 5, 0, 1, 2]]).astype(int).tolist(),
        # Tug of War where after 6 s player A has a lot of beta (20 Hz) and must win
        "game_win": game_win(rng),
    }


def game_win(rng):
    t = np.arange(15000) / FS  # 30 s
    alpha = lambda: 40 * np.sin(2 * np.pi * 10 * t + rng.uniform(0, 6))  # noqa: E731
    a = 1300 + alpha() + rng.normal(0, 5, t.size) + np.where(t > 6, 60 * np.sin(2 * np.pi * 20 * t), 0)
    b = 1300 + alpha() + rng.normal(0, 5, t.size)
    rest = np.full(t.size, 1300)
    return np.rint(np.column_stack([a, b, rest, rest, rest, rest])).astype(int).tolist()


# ------------------------------------------------------------------ apps with Qt windows (real, invisible)

def rounds(inlet, period, update, every_round=None, max_rounds=100000, start=0.0):
    """Calls update() every `period` seconds until all the samples are used up.
    start = delay of the first round (on the PC the window takes a moment to open and meanwhile data arrives)."""
    k = 0
    while inlet.read < len(inlet.samples) and k < max_rounds:
        CLOCK.go(start + k * period)
        before = inlet.read
        with contextlib.redirect_stdout(io.StringIO()):
            update()
        if every_round:
            every_round(k, inlet.read - before)
        k += 1
    return k


def ref_gui(data):
    import chordspy.gui as gui

    inlet = new_inlet(data)

    class Curve:
        y = None

        def setData(self, *a):
            self.y = np.array(a[-1])

    gui.inlet, gui.num_channels, gui.time = inlet, 6, FAKE_TIME
    gui.data = np.zeros((6, 2000))
    gui.curves = [Curve() for _ in range(6)]
    gui.last_data_time, gui.stream_active = None, True
    checks = {}

    def every_round(k, n):
        if k in (500, 1000) or inlet.read == len(inlet.samples):
            checks[k] = [as_list(c.y) for c in gui.curves]

    rounds(inlet, 0.010, gui.update_plots, every_round)
    return {"period": 0.010, "max_samples": 10, "taken": inlet.taken, "checks": checks}


def ref_fft(data):
    import chordspy.ffteeg as ffteeg

    inlet = new_inlet(data)
    ffteeg.time = FAKE_TIME
    with contextlib.redirect_stdout(io.StringIO()):
        w = ffteeg.EEGMonitor()
    bars, checks = {}, {}

    def every_round(k, n):
        if n:
            bars[k] = [float(x) for x in w.brainwave_bars.opts["height"]]
        if k in (400, 900):
            checks[k] = {
                "fft": [as_list(c.yData) if c.yData is not None else None for _, c in w.fft_curves],
                "eeg": [as_list(c.yData) for _, c in w.eeg_curves],
            }

    rounds(inlet, 0.020, w.update_plot, every_round)
    return {"period": 0.020, "max_samples": 50, "taken": inlet.taken, "bars": bars, "checks": checks}


def ref_eog(data):
    import chordspy.eog as eog

    inlet = new_inlet(data)
    eog.time = FAKE_TIME
    w = eog.EOGMonitor()
    peaks, checks = {}, {}

    def every_round(k, n):
        if n:
            peaks[k] = [len(w.detected_peaks), sorted({int(i) for i, _ in w.detected_peaks})]
        if k in (600, 1200):
            checks[k] = {"filtered": as_list(w.eog_plot.listDataItems()[0].yData), "blinks": as_list(w.blink_data)}

    rounds(inlet, 0.015, w.update_plot, every_round)
    return {"period": 0.015, "max_samples": 30, "taken": inlet.taken, "peaks": peaks, "checks": checks}


def ref_emg(data):
    import chordspy.emgenvelope as emg

    inlet = new_inlet(data)
    emg.time = FAKE_TIME
    w = emg.EMGMonitor()
    checks = {}

    def every_round(k, n):
        if k in (400, 1100):
            checks[k] = {"filtered": as_list(w.emg_curve.yData), "envelope": as_list(w.envelope_curve.yData)}

    rounds(inlet, 0.015, w.update_plot, every_round)
    return {"period": 0.015, "max_samples": 30, "taken": inlet.taken, "checks": checks}


def ref_ecg(data):
    import chordspy.heartbeat_ecg as ecg

    inlet = new_inlet(data)
    ecg.time = FAKE_TIME
    w = ecg.ECGMonitor()
    labels, peaks, checks = {}, {}, {}
    last = [None]

    def every_round(k, n):
        if n:
            text = w.heart_rate_label.text()
            if text != last[0]:
                labels[k] = text
                last[0] = text
            peaks[k] = [int(p) for p in w.r_peaks]
        if k in (1200, 2300):
            checks[k] = {"filtered": as_list(w.ecg_curve.yData)}

    # With a first block of only 10 samples the original stops with an error (neurokit2 returns an empty
    # float vector and heartbeat_ecg.py:159 uses it as an index). On the PC the first block is usually
    # 30 samples, because the window takes a moment to open: here it starts at 0.1 s.
    rounds(inlet, 0.010, w.update_plot, every_round, start=0.1)
    return {"period": 0.010, "start": 0.1, "max_samples": 30, "taken": inlet.taken, "labels": labels,
            "peaks": peaks, "checks": checks}


# ------------------------------------------------------------------ apps with tkinter or pygame

def extract(file_name, names):
    """Takes from the original file only the given definitions (functions or classes), identical text."""
    source = (CHORDSPY / file_name).read_text(encoding="utf-8")
    tree = ast.parse(source)
    pieces = [ast.get_source_segment(source, n) for n in tree.body
              if isinstance(n, (ast.FunctionDef, ast.ClassDef)) and n.name in names]
    return "\n\n".join(pieces)


class Dummy:
    """Object that accepts any call (tkinter buttons, windows)."""

    def __getattr__(self, name):
        return lambda *a, **k: None


def ref_keystroke(data):
    from scipy.signal import butter, lfilter

    inlet = new_inlet(data)
    presses = []

    class FakeTimer:
        def __init__(self, interval, function):
            self.when, self.function = CLOCK.t + interval, function

        def start(self):
            CLOCK.timers.append((self.when, self.function))

    namespace = {"np": np, "butter": butter, "lfilter": lfilter, "pylsl": pylsl, "time": FAKE_TIME,
                 "threading": types.SimpleNamespace(Timer=FakeTimer), "popup": Dummy(), "sys": sys}
    exec(extract("keystroke.py", {"EOGPeakDetector"}), namespace)
    detector = namespace["EOGPeakDetector"](Dummy(), lambda: presses.append([CLOCK.t, inlet.read]), Dummy())
    with contextlib.redirect_stdout(io.StringIO()):
        detector.initialize_stream()
        detector.start_detection()
    return {"presses": presses, "taken": len(inlet.taken)}


def ref_morse(data):
    import chordspy.morse_decoder as md

    inlet = new_inlet(data)
    md.time = FAKE_TIME
    events = []
    with contextlib.redirect_stdout(io.StringIO()):
        s = md.MorseCodeEOGSystem()
    s.update_status_gui = lambda text: events.append([int(CLOCK.t * 1000), "status", text])
    s.update_word_gui = lambda text: events.append([int(CLOCK.t * 1000), "word", text])
    s.update_buffer_gui = lambda: events.append([int(CLOCK.t * 1000), "buffer", s.morse_buffer])
    with contextlib.redirect_stdout(io.StringIO()):
        s.run()
    return {"events": events, "word": s.decoded_word, "taken": inlet.taken}


def fake_pygame(log, screen=(800, 600)):
    """Fake pygame module: no windows; display.update lets 1 ms pass; the drawings are recorded."""

    class Rect:
        def __init__(self, x=0, y=0, w=10, h=10):
            self.left, self.top, self.width, self.height, self.x, self.y = x, y, w, h, x, y

        def inflate(self, *a):
            return self

        def collidepoint(self, *a):
            return False

    class Surface:
        def __init__(self, name="screen", w=0, h=0):
            self.name, self.w, self.h = name, w, h

        def get_height(self):
            return self.h

        def get_width(self):
            return self.w

        def get_rect(self, **k):
            return Rect()

        def fill(self, *a):
            pass

        def blit(self, s, pos):
            pos = [pos.x, pos.y] if isinstance(pos, Rect) else list(pos)
            log.append([round(CLOCK.t, 6), s.name, pos])

    pg = types.ModuleType("pygame")
    pg.QUIT, pg.MOUSEBUTTONDOWN = 256, 1025
    pg.init = pg.quit = lambda: None
    pg.Rect = Rect
    pg.display = types.SimpleNamespace(
        set_mode=lambda *a, **k: Surface("screen", *screen), set_caption=lambda *a: None,
        update=lambda *a: CLOCK.go(CLOCK.t + 0.001), flip=lambda *a: None,
        Info=lambda: types.SimpleNamespace(current_w=screen[0], current_h=screen[1]))

    def font(*a, **k):
        return types.SimpleNamespace(render=lambda text, *a: Surface("text:" + text, 100, 30))

    pg.font = types.SimpleNamespace(SysFont=font, Font=font)
    pg.image = types.SimpleNamespace(load=lambda p: Surface(Path(p).stem, 1000, 1000))
    pg.transform = types.SimpleNamespace(smoothscale=lambda s, d: Surface(s.name, *d))
    pg.draw = types.SimpleNamespace(rect=lambda *a, **k: None, circle=lambda *a, **k: None)
    pg.event = types.SimpleNamespace(get=lambda: [])
    pg.mixer = types.SimpleNamespace(init=lambda: None, Sound=lambda p: Dummy())
    pg.time = types.SimpleNamespace(Clock=lambda: Dummy())
    pg.mouse = types.SimpleNamespace(get_pos=lambda: (0, 0))
    return pg


def ref_beetle(data):
    log = []
    inlet = new_inlet(data)
    traces = []  # every call to pull_sample: [moment after the call, value of channel 1 or None]
    original = inlet.pull_sample

    def pull_sample(timeout=None):
        sample, t = original(timeout)
        traces.append([CLOCK.t, None if sample is None else sample[0]])
        return sample, t

    inlet.pull_sample = pull_sample
    source = (CHORDSPY / "beetle.py").read_text(encoding="utf-8")
    old = {k: sys.modules.get(k) for k in ("pygame", "time")}
    sys.modules["pygame"] = fake_pygame(log)
    sys.modules["time"] = FAKE_TIME
    phases = {}

    class Output(io.StringIO):
        """Notes when the calibration ends and when the game starts (from the prints of the original file)."""

        def write(self, text):
            for key, start in (("calibration", "Calibration Complete"), ("game", "STARTING GAME")):
                if text.startswith(start):
                    phases[key] = [len(traces), CLOCK.t]
            return super().write(text)

    output = Output()
    try:
        with contextlib.redirect_stdout(output):
            namespace = {"__name__": "beetle_test", "__file__": str(CHORDSPY / "beetle.py")}
            try:
                exec(compile(source, "beetle.py", "exec"), namespace)
            except SystemExit:
                pass
    finally:
        for k, v in old.items():
            sys.modules[k] = v
    lines = output.getvalue().splitlines()
    threshold = float(namespace["focus_threshold"])  # the print rounds it to 3 decimals: the real one is taken
    focus = []
    for r in lines:
        try:
            focus.append(float(r))
        except ValueError:
            pass
    drawings = [d for d in log if d[1].startswith("Beetle")]
    changes = [d for i, d in enumerate(drawings) if i == 0 or d[1:] != drawings[i - 1][1:]]
    return {"traces": traces, "phases": phases, "threshold": threshold, "focus": focus, "beetle": changes}


def ref_game(data, screen=(1920, 1080)):
    source = (CHORDSPY / "game.py").read_text(encoding="utf-8")
    log = []
    events = []  # ["c", index] sample given to the thread, ["f", t, x] frame
    namespace = {"__name__": "game_test", "__file__": str(CHORDSPY / "game.py")}
    following = [0.0]

    def frames_until(_index):
        while following[0] <= CLOCK.t:
            if namespace["game_started"] and not namespace["paused"]:
                f1 = f2 = 0
                if not namespace["eeg_queue"].empty():
                    f1, f2 = namespace["eeg_queue"].get()
                with contextlib.redirect_stdout(io.StringIO()):
                    namespace["update_ball_position"](f1, f2)
                winner = namespace["check_win_condition"]()
                if winner:
                    namespace["paused"] = True
                    # in pause the data thread spins forever: here the test ends
                    namespace["running"] = False
                    events.append(["v", round(following[0], 6), winner])
            events.append(["f", round(following[0], 6), float(namespace["ball_pos"][0])])
            following[0] += 1 / 60
        events.append(["c", _index])

    def end():
        namespace["running"] = False

    new_inlet(data, at_end=end, before_giving=frames_until)
    old = {k: sys.modules.get(k) for k in ("pygame", "time", "threading")}
    sys.modules["pygame"] = fake_pygame(log, screen)
    sys.modules["time"] = FAKE_TIME
    sys.modules["threading"] = types.SimpleNamespace(Thread=lambda *a, **k: Dummy())
    queued = []
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            exec(compile(source, "game.py", "exec"), namespace)
            namespace["reset_game"]()  # like the Start button
            original_put = namespace["eeg_queue"].put
            namespace["eeg_queue"].put = lambda v: (queued.append([round(CLOCK.t, 6), list(map(float, v))]),
                                                    original_put(v))
            namespace["eeg_data_thread"](namespace["eeg_queue"])
    finally:
        for k, v in old.items():
            sys.modules[k] = v
    return {"screen": list(screen), "events": events, "queued": queued}


def ref_csv(data):
    from chordspy.connection import Connection

    folder = Path(tempfile.mkdtemp())
    fake = types.SimpleNamespace(recording_active=False, num_channels=6, csv_file=None, csv_writer=None)
    file = folder / "test.csv"
    with contextlib.redirect_stdout(io.StringIO()):
        Connection.start_csv_recording(fake, str(file))
        for row in data[:300]:
            Connection.log_to_csv(fake, list(row))
        Connection.stop_csv_recording(fake)
    text = file.read_bytes().decode("ascii")
    file.unlink()
    folder.rmdir()
    return {"samples": data[:300], "text": text}


# ------------------------------------------------------------------ go

if __name__ == "__main__":
    import pyqtgraph as pg

    app = pg.mkQApp()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    s = signals()
    (OUTPUT / "signals.json").write_text(json.dumps(s), encoding="utf-8")
    jobs = [
        ("gui", ref_gui, "meditation"), ("fft", ref_fft, "meditation"), ("eog", ref_eog, "eog"),
        ("emg", ref_emg, "emg"), ("ecg", ref_ecg, "ecg"), ("keystroke", ref_keystroke, "eog"),
        ("morse", ref_morse, "morse"), ("beetle", ref_beetle, "meditation"), ("game", ref_game, "game"),
        ("game_win", lambda d: ref_game(d, (800, 600)), "game_win"),
        ("csv", ref_csv, "meditation"),
    ]
    only = set(sys.argv[1:])
    for name, function, signal in jobs:
        if only and name not in only:
            continue
        result = function(s[signal])
        result["signal"] = signal
        text = json.dumps(result)
        (OUTPUT / f"{name}.json").write_text(text, encoding="utf-8")
        print(f"{name:10s} {len(text) / 1024:8.0f} KB")
