"""Signal calculations: spectrum, band power, quality, evoked responses."""
import numpy as np
from scipy import signal

from . import config
from .lang import tr

# Quality states. The values are part of the data format (saved in minuti.csv, info.json...).
GREEN, YELLOW, RED, WAITING = "verde", "giallo", "rosso", "attesa"


def state_name(state):
    """Name of a quality state in the interface language."""
    return {GREEN: tr("green", "verde"), YELLOW: tr("yellow", "giallo"), RED: tr("red", "rosso"),
            WAITING: tr("waiting", "attesa")}.get(state, state)


# ---------------------------------------------------------------------- spectrum and bands
def psd(x, fs, window_s=2.0):
    """Power spectrum (Welch's method). Returns (frequencies, power) or (None, None)."""
    x = np.asarray(x, dtype=float)
    n = min(len(x), int(round(window_s * fs)))
    if n < int(fs * 0.5):
        return None, None
    return signal.welch(x, fs=fs, nperseg=n, noverlap=n // 2, detrend="linear", window="hann")


def band_power(f, P, low, high):
    """Power integrated between two frequencies."""
    m = (f >= low) & (f <= high)
    if m.sum() == 0:
        return 0.0
    if m.sum() == 1:
        return float(P[m][0] * (f[1] - f[0]))
    return float(np.trapezoid(P[m], f[m]))


def band_powers(f, P):
    """Absolute and relative power (of the 1-30 Hz total) of every band."""
    absolute = {name: band_power(f, P, lo, hi) for name, (lo, hi) in config.BANDS.items()}
    total = band_power(f, P, 1.0, 30.0) or 1e-12
    relative = {name: v / total for name, v in absolute.items()}
    return absolute, relative


def alpha_peak(f, P, low=7.0, high=13.0):
    """Individual alpha frequency: where the spectrum is highest between 7 and 13 Hz."""
    m = (f >= low) & (f <= high)
    if m.sum() == 0:
        return None
    return float(f[m][np.argmax(P[m])])


def mean_psd(segments, fs, window_s=2.0):
    """Mean spectrum of several segments (weighted by length)."""
    sums, weights, f_out = None, 0, None
    for x in segments:
        f, P = psd(x, fs, window_s)
        if f is None:
            continue
        if sums is None:
            sums, f_out = P * len(x), f
        elif len(P) == len(sums):
            sums = sums + P * len(x)
        else:
            continue
        weights += len(x)
    if sums is None:
        return None, None
    return f_out, sums / weights


def power_series(T, x, fs, low, high, window_s=2.0, step_s=0.5):
    """Power in one band over sliding windows. Returns (centre times, powers)."""
    n = int(window_s * fs)
    p = max(1, int(step_s * fs))
    times, values = [], []
    for i in range(0, len(x) - n + 1, p):
        f, P = psd(x[i:i + n], fs, window_s=1.0)
        if f is None:
            continue
        times.append(T[i + n // 2])
        values.append(band_power(f, P, low, high))
    return np.asarray(times), np.asarray(values)


def muscle_index(f, P):
    """Muscle tension: power 30-45 Hz relative to 1-30 Hz (muscles mostly affect the high frequencies)."""
    return band_power(f, P, 30, 45) / max(band_power(f, P, 1, 30), 1e-12)


def band_series(T, x, fs, window_s=10.0, step_s=5.0):
    """Relative power of every band over sliding windows (for long sessions), plus the muscle index.

    The series keys ("alfa", "muscoli"...) are the column names of serie_bande.csv.
    """
    n = int(window_s * fs)
    p = max(1, int(step_s * fs))
    times = []
    series = {name: [] for name in list(config.BANDS) + ["muscoli"]}
    for i in range(0, len(x) - n + 1, p):
        f, P = psd(x[i:i + n], fs, window_s=2.0)
        if f is None:
            continue
        _, rel = band_powers(f, P)
        times.append(T[i + n // 2])
        for name in config.BANDS:
            series[name].append(rel[name])
        series["muscoli"].append(muscle_index(f, P))
    return np.asarray(times), {k: np.asarray(v) for k, v in series.items()}


def frequency_snr(f, P, f0, half_peak=0.3, neighbours=(0.8, 2.5)):
    """How much the power at f0 stands out from the nearby frequencies (ratio)."""
    peak = (f >= f0 - half_peak) & (f <= f0 + half_peak)
    dist = np.abs(f - f0)
    around = (dist >= neighbours[0]) & (dist <= neighbours[1])
    if peak.sum() == 0 or around.sum() == 0:
        return 1.0
    return float(P[peak].mean() / max(P[around].mean(), 1e-12))


# ---------------------------------------------------------------------- signal quality
def quality(x, fs):
    """Rates a stretch of signal (4-5 s recommended). Returns a dict with state, reason and advice.

    The keys ("stato", "motivo", "consiglio", ...) are part of the data format.
    """
    x = np.asarray(x, dtype=float)
    result = {"stato": WAITING, "motivo": tr("Collecting data...", "Sto raccogliendo i dati..."), "consiglio": ""}
    if len(x) < fs:
        return result
    dev = float(x.std())
    extremes = (np.sum(x == x.max()) + np.sum(x == x.min())) / len(x)
    f, P = psd(x, fs, 2.0)
    p_eeg = band_power(f, P, 1, 40)
    p_50 = band_power(f, P, 48, 52)
    hum_ratio = p_50 / max(p_eeg, 1e-12)
    muscle_ratio = muscle_index(f, P)
    result.update({
        "deviazione": round(dev, 2),
        "frazione_estremi": round(float(extremes), 4),
        "ampiezza_eeg": round(float(np.sqrt(p_eeg)), 2),
        "ampiezza_50hz": round(float(np.sqrt(p_50)), 2),
        "rapporto_50hz": round(float(hum_ratio), 3),
        "rapporto_muscoli": round(float(muscle_ratio), 3),
    })
    if dev < config.FLAT_THRESHOLD:
        result.update(stato=RED, motivo=tr("Flat signal", "Segnale piatto"),
                      consiglio=tr("The cable or the electrode seems detached. Check the snaps and the connector.",
                                   "Il cavo o l'elettrodo sembra staccato. Controlla i bottoncini e il connettore."))
    elif extremes > config.SATURATED_FRACTION:
        result.update(stato=RED, motivo=tr("Saturated signal (hits the limit)", "Segnale saturo (tocca il limite)"),
                      consiglio=tr("Very poor contact or movement: press the electrodes well and keep still.",
                                   "Contatto pessimo o movimento: premi bene gli elettrodi e stai fermo."))
    elif np.sqrt(p_eeg) < config.WEAK_THRESHOLD:
        # only the board's background noise: the electrode is not connected to the body
        result.update(stato=RED, motivo=tr("Signal too weak (not measuring the body)",
                                           "Segnale troppo debole (non misura il corpo)"),
                      consiglio=tr("The channel only sees the board's noise: check that the cable is in the right "
                                   "pin, that the electrode or snap touches the skin and, with the headband, that "
                                   "the switches are on CN.",
                                   "Il canale vede solo il rumore della scheda: controlla che il cavo sia infilato "
                                   "nel pin giusto, che l'elettrodo o il bottoncino tocchi la pelle e, con la "
                                   "fascia, che le levette siano su CN."))
    elif board_interference(f, P):
        result.update(stato=RED, motivo=tr("Electronic interference from the board (not EEG)",
                                           "Disturbo elettronico della scheda (non è EEG)"),
                      consiglio=tr("The signal is dominated by a 16.5 Hz interference from the board: usually the "
                                   "electrode touches poorly or the cable is not fully inserted. Reattach the snap "
                                   "and press the headband against the skin.",
                                   "Il segnale è dominato da un disturbo della scheda a 16,5 Hz: di solito "
                                   "l'elettrodo tocca male o il cavo non è infilato bene. Riaggancia il bottoncino "
                                   "e premi la fascia contro la pelle."))
    elif hum_ratio >= config.HUM_RED and (
            x.min() < config.ADC_MIN + config.LIMIT_MARGIN or x.max() > config.ADC_MAX - config.LIMIT_MARGIN):
        result.update(stato=RED, motivo=tr("Too much mains hum (50 Hz)", "Troppo ronzio della corrente (50 Hz)"),
                      consiglio=tr("The hum is so strong that the signal almost reaches the board's limits. Unplug "
                                   "the charger, do not touch the PC, press the electrodes well, twist the cables "
                                   "together, move away from sockets and extension leads.",
                                   "Il ronzio è così forte che il segnale arriva quasi ai limiti della scheda. "
                                   "Stacca il caricatore, non toccare il PC, premi bene gli elettrodi, intreccia "
                                   "i cavi, allontanati da prese e prolunghe."))
    elif hum_ratio >= config.HUM_RED:
        # strong hum, but the signal stays far from the limits: the 50 Hz filter removes it
        result.update(stato=YELLOW, motivo=tr("Strong hum (weak contact), the filter removes it",
                                              "Ronzio forte (contatto debole), il filtro lo toglie"),
                      consiglio=tr("Usable. To improve it: charger unplugged, skin slightly moistened under the "
                                   "electrodes (especially CN and REF), headband a little tighter, away from "
                                   "sockets.",
                                   "Si può usare. Per migliorare: caricatore staccato, pelle appena inumidita "
                                   "sotto gli elettrodi (soprattutto CN e REF), fascia un po' più stretta, lontano "
                                   "da prese."))
    elif hum_ratio >= config.HUM_YELLOW:
        result.update(stato=YELLOW, motivo=tr("Mains hum a little high", "Ronzio della corrente un po' alto"),
                      consiglio=tr("Fine for a try. To improve it: charger unplugged, cables twisted together, "
                                   "wait 1-2 minutes for the contact to settle.",
                                   "Va bene per provare. Per migliorare: caricatore staccato, cavi intrecciati, "
                                   "aspetta 1-2 minuti che il contatto si stabilizzi."))
    elif muscle_ratio >= config.MUSCLE_YELLOW:
        result.update(stato=YELLOW, motivo=tr("Tense muscles (neck or jaw)", "Muscoli tesi (collo o mascella)"),
                      consiglio=tr("Rest your head, relax your shoulders and jaw, do not clench your teeth.",
                                   "Appoggia la testa, rilassa le spalle e la mascella, non stringere i denti."))
    else:
        result.update(stato=GREEN, motivo=tr("Good signal", "Segnale buono"))
    return result


def board_interference(f, P):
    """True if the narrow peak of the board's electronic interference (16.5 or 33 Hz) dominates 13-40 Hz."""
    m = (f >= 13) & (f <= 40)
    if m.sum() < 5:
        return False
    fm, Pm = f[m], P[m]
    peak = fm[np.argmax(Pm)]
    peakiness = Pm.max() / max(np.median(Pm), 1e-12)
    near = any(lo <= peak <= hi for lo, hi in config.BOARD_INTERFERENCE_HZ)
    return near and peakiness >= config.ELECTRONIC_PEAK_THRESHOLD


def worst(states):
    order = {RED: 3, YELLOW: 2, WAITING: 1, GREEN: 0}
    return max(states, key=lambda s: order.get(s, 0)) if states else WAITING


# ---------------------------------------------------------------------- filters and evoked responses
def filtered(x, fs, low=None, high=None, notch=True):
    """Zero-phase filter (forward and backward): 50 Hz notch and band-pass."""
    y = np.asarray(x, dtype=float) - np.mean(x)
    if len(y) < 3 * fs:
        return y
    if notch:
        for f0 in (50.0, 100.0):
            if f0 < fs / 2:
                b, a = signal.iirnotch(f0, 30.0, fs)
                y = signal.filtfilt(b, a, y)
    if low and high:
        sos = signal.butter(2, [low, high], btype="bandpass", fs=fs, output="sos")
        y = signal.sosfiltfilt(sos, y)
    elif low:
        sos = signal.butter(2, low, btype="highpass", fs=fs, output="sos")
        y = signal.sosfiltfilt(sos, y)
    elif high:
        sos = signal.butter(4, high, btype="lowpass", fs=fs, output="sos")
        y = signal.sosfiltfilt(sos, y)
    return y


def epochs(T, y, event_times, fs, before=0.2, after=0.8):
    """Cuts the signal around every event and removes the mean of the stretch before the event.

    Returns (time axis in s, matrix epochs x samples, indices of the events kept).
    """
    n_before = int(round(before * fs))
    n_after = int(round(after * fs))
    axis = np.arange(-n_before, n_after) / fs
    results, kept = [], []
    for k, t in enumerate(event_times):
        i = int(np.searchsorted(T, t))
        if i - n_before < 0 or i + n_after > len(y):
            continue
        # skip epochs with gaps in the data (more than 50 ms between two samples)
        if np.max(np.diff(T[i - n_before:i + n_after])) > 0.05:
            continue
        ep = y[i - n_before:i + n_after].copy()
        ep -= ep[:n_before].mean()
        results.append(ep)
        kept.append(k)
    if not results:
        return axis, np.zeros((0, len(axis))), []
    return axis, np.vstack(results), kept


def reject_artifacts(ep):
    """Mask of the epochs to keep: drops those with an abnormal range (eye blinks, movements)."""
    if len(ep) == 0:
        return np.zeros(0, dtype=bool)
    span = ep.max(axis=1) - ep.min(axis=1)
    median = np.median(span)
    mad = np.median(np.abs(span - median)) * 1.4826
    threshold = median + 3 * max(mad, 1e-9)
    return span <= threshold


def segment(T, x, start, end):
    m = (T >= start) & (T < end)
    return x[m]
