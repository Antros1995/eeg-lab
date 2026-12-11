// The computations of the "My EEG Lab" tiles (eeg-lab/eeglab/analysis.py and config.py on the PC) rewritten in
// JavaScript with the same algorithms: Welch spectrum like scipy (periodic Hann window, half
// overlap, removing the straight line from every piece), powers with the trapezoid rule, traffic light with the
// same rules and thresholds. test/test_eeglab.js compares them with the PC results
// (tools/reference_eeglab.py).

import { filtfilt } from "../chords/dsp.js";
import { FILTERS } from "./coefficients.js";
import { tr } from "../lang.js";

export const FS = 500;

// Traffic-light states: the values are part of the data format (saved results), as on the PC.
export const GREEN = "verde";
export const YELLOW = "giallo";
export const RED = "rosso";
export const WAITING = "attesa";

/** CSS class of a state (the classes are in English, the saved values in Italian). */
export const STATE_CLASS = { verde: "green", giallo: "yellow", rosso: "red", attesa: "waiting" };

// config.py (PROVISIONAL thresholds, the same as the PC)
export const THRESHOLDS = {
  HUM_YELLOW: 1.0,
  HUM_RED: 5.0,
  ADC_MIN: 0,
  ADC_MAX: 3270,
  LIMIT_MARGIN: 200,
  MUSCLE_YELLOW: 0.35,
  FLAT_THRESHOLD: 0.5,
  WEAK_THRESHOLD: 4.0,
  BOARD_INTERFERENCE_HZ: [[16.0, 17.0], [33.0, 34.0]],
  ELECTRONIC_PEAK_THRESHOLD: 15.0,
  SATURATED_FRACTION: 0.01,
};

// The keys are part of the data format ("alfa" in the saved results), as in config.BANDS on the PC.
export const BANDS = { delta: [1.0, 4.0], theta: [4.0, 8.0], alfa: [8.0, 12.0], beta: [13.0, 30.0] };

// ---------------------------------------------------------------------- spectrum and bands

const tables = new Map();
function table(n) {
  let t = tables.get(n);
  if (!t) {
    const cos = new Float64Array(n);
    const sin = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      cos[j] = Math.cos((2 * Math.PI * j) / n);
      sin[j] = Math.sin((2 * Math.PI * j) / n);
    }
    const window = new Float64Array(n);
    let sum2 = 0;
    for (let j = 0; j < n; j++) {
      window[j] = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n); // get_window("hann", n), periodic
      sum2 += window[j] * window[j];
    }
    t = { cos, sin, window, sum2 };
    tables.set(n, t);
  }
  return t;
}

/** scipy.signal.detrend(type "linear"): removes the least-squares straight line. */
function detrend(y) {
  const n = y.length;
  const tm = (n - 1) / 2;
  let ym = 0;
  for (let i = 0; i < n; i++) ym += y[i];
  ym /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - tm) * (y[i] - ym);
    den += (i - tm) * (i - tm);
  }
  const slope = den ? num / den : 0;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = y[i] - (ym + slope * (i - tm));
  return out;
}

/**
 * analysis.psd: Welch spectrum (scipy.signal.welch with nperseg = min(len, window·fs), noverlap = half,
 * linear detrend, Hann, density, one-sided). fMax limits the computed frequencies (the others are not needed).
 * @returns {{f: Float64Array, P: Float64Array} | null}
 */
export function psd(x, fs = FS, windowS = 2.0, fMax = Infinity) {
  const n = Math.min(x.length, Math.round(windowS * fs));
  if (n < Math.trunc(fs * 0.5)) return null;
  const noverlap = Math.floor(n / 2);
  const step = n - noverlap;
  const pieces = Math.floor((x.length - n) / step) + 1;
  const val = 1.0 / (n * (1.0 / fs)); // numpy.fft.rfftfreq
  const kLast = Math.floor(n / 2);
  let kMax = kLast;
  while (kMax > 0 && kMax * val > fMax) kMax--;
  const { cos, sin, window, sum2 } = table(n);
  const P = new Float64Array(kMax + 1);
  const piece = new Float64Array(n);
  for (let s = 0; s < pieces; s++) {
    const y = detrend(x.subarray ? x.subarray(s * step, s * step + n) : x.slice(s * step, s * step + n));
    for (let j = 0; j < n; j++) piece[j] = y[j] * window[j];
    for (let k = 0; k <= kMax; k++) {
      let re = 0;
      let im = 0;
      let idx = 0;
      for (let j = 0; j < n; j++) {
        re += piece[j] * cos[idx];
        im -= piece[j] * sin[idx];
        idx += k;
        if (idx >= n) idx -= n;
      }
      P[k] += re * re + im * im;
    }
  }
  const scale = 1 / (fs * sum2) / pieces;
  const f = new Float64Array(kMax + 1);
  for (let k = 0; k <= kMax; k++) {
    f[k] = k * val;
    const doubled = k > 0 && !(n % 2 === 0 && k === kLast);
    P[k] *= scale * (doubled ? 2 : 1);
  }
  return { f, P };
}

/** analysis.band_power: power integrated between two frequencies (trapezoids). */
export function bandPower({ f, P }, low, high) {
  let first = -1;
  let last = -1;
  for (let k = 0; k < f.length; k++) {
    if (f[k] >= low && f[k] <= high) {
      if (first < 0) first = k;
      last = k;
    }
  }
  if (first < 0) return 0.0;
  if (first === last) return P[first] * (f[1] - f[0]);
  let s = 0;
  for (let k = first; k < last; k++) s += ((f[k + 1] - f[k]) * (P[k] + P[k + 1])) / 2;
  return s;
}

/** analysis.band_powers: absolute and relative power (of the 1-30 Hz total) of every band. */
export function bandPowers(spectrum) {
  const absolute = {};
  for (const [name, [lo, hi]] of Object.entries(BANDS)) absolute[name] = bandPower(spectrum, lo, hi);
  const total = bandPower(spectrum, 1.0, 30.0) || 1e-12;
  const relative = {};
  for (const name of Object.keys(BANDS)) relative[name] = absolute[name] / total;
  return { absolute, relative };
}

/** analysis.alpha_peak: frequency where the spectrum is highest between 7 and 13 Hz. */
export function alphaPeak({ f, P }, low = 7.0, high = 13.0) {
  let best = -1;
  for (let k = 0; k < f.length; k++) {
    if (f[k] >= low && f[k] <= high && (best < 0 || P[k] > P[best])) best = k;
  }
  return best < 0 ? null : f[best];
}

/** analysis.muscle_index: power 30-45 Hz relative to 1-30 Hz. */
export function muscleIndex(spectrum) {
  return bandPower(spectrum, 30, 45) / Math.max(bandPower(spectrum, 1, 30), 1e-12);
}

function median(v) {
  const s = Float64Array.from(v).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** analysis.board_interference: between 13 and 40 Hz the narrow peak at 16.5 or 33 Hz dominates. */
export function boardInterference({ f, P }) {
  const fm = [];
  const Pm = [];
  for (let k = 0; k < f.length; k++) {
    if (f[k] >= 13 && f[k] <= 40) {
      fm.push(f[k]);
      Pm.push(P[k]);
    }
  }
  if (fm.length < 5) return false;
  let iMax = 0;
  for (let k = 1; k < Pm.length; k++) if (Pm[k] > Pm[iMax]) iMax = k;
  const sharp = Pm[iMax] / Math.max(median(Pm), 1e-12);
  const peak = fm[iMax];
  const near = THRESHOLDS.BOARD_INTERFERENCE_HZ.some(([lo, hi]) => lo <= peak && peak <= hi);
  return near && sharp >= THRESHOLDS.ELECTRONIC_PEAK_THRESHOLD;
}

const round = (v, digits) => Number(v.toFixed(digits)); // like Python round() (except exact ties)

/**
 * analysis.quality: the traffic light of a stretch of signal (4-5 s recommended).
 * The keys ("stato", "motivo", "consiglio", ...) are part of the data format, as on the PC.
 * @returns {{stato: "verde"|"giallo"|"rosso"|"attesa", motivo: string, consiglio: string, ...numbers}}
 */
export function quality(x, fs = FS) {
  const r = { stato: WAITING, motivo: tr("Collecting data...", "Sto raccogliendo i dati..."), consiglio: "" };
  if (x.length < fs) return r;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of x) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const m = sum / x.length;
  let q = 0;
  let nMin = 0;
  let nMax = 0;
  for (const v of x) {
    q += (v - m) * (v - m);
    if (v === min) nMin++;
    if (v === max) nMax++;
  }
  const dev = Math.sqrt(q / x.length);
  const extremes = (nMax + nMin) / x.length;
  const spectrum = psd(x, fs, 2.0, 52);
  const pEeg = bandPower(spectrum, 1, 40);
  const p50 = bandPower(spectrum, 48, 52);
  const humRatio = p50 / Math.max(pEeg, 1e-12);
  const muscleRatio = muscleIndex(spectrum);
  Object.assign(r, {
    deviazione: round(dev, 2),
    frazione_estremi: round(extremes, 4),
    ampiezza_eeg: round(Math.sqrt(pEeg), 2),
    ampiezza_50hz: round(Math.sqrt(p50), 2),
    rapporto_50hz: round(humRatio, 3),
    rapporto_muscoli: round(muscleRatio, 3),
  });
  const S = THRESHOLDS;
  const set = (stato, motivo, consiglio = "") => Object.assign(r, { stato, motivo, consiglio });
  if (dev < S.FLAT_THRESHOLD) {
    set(RED, tr("Flat signal", "Segnale piatto"),
      tr("The cable or the electrode seems detached. Check the snaps and the connector.",
        "Il cavo o l'elettrodo sembra staccato. Controlla i bottoncini e il connettore."));
  } else if (extremes > S.SATURATED_FRACTION) {
    set(RED, tr("Saturated signal (hits the limit)", "Segnale saturo (tocca il limite)"),
      tr("Very poor contact or movement: press the electrodes well and keep still.",
        "Contatto pessimo o movimento: premi bene gli elettrodi e stai fermo."));
  } else if (Math.sqrt(pEeg) < S.WEAK_THRESHOLD) {
    set(RED, tr("Signal too weak (not measuring the body)", "Segnale troppo debole (non misura il corpo)"),
      tr("The channel only sees the board's noise: check that the cable is in the right pin, that the electrode " +
        "or snap touches the skin and, with the headband, that the switches are on CN.",
      "Il canale vede solo il rumore della scheda: controlla che il cavo sia infilato nel pin giusto, che " +
        "l'elettrodo o il bottoncino tocchi la pelle e, con la fascia, che le levette siano su CN."));
  } else if (boardInterference(spectrum)) {
    set(RED, tr("Electronic interference from the board (not EEG)", "Disturbo elettronico della scheda (non è EEG)"),
      tr("The signal is dominated by a 16.5 Hz interference from the board: usually the electrode touches poorly " +
        "or the cable is not fully inserted. Reattach the snap and press the headband against the skin.",
      "Il segnale è dominato da un disturbo della scheda a 16,5 Hz: di solito l'elettrodo tocca male o il " +
        "cavo non è infilato bene. Riaggancia il bottoncino e premi la fascia contro la pelle."));
  } else if (humRatio >= S.HUM_RED &&
      (min < S.ADC_MIN + S.LIMIT_MARGIN || max > S.ADC_MAX - S.LIMIT_MARGIN)) {
    set(RED, tr("Too much mains hum (50 Hz)", "Troppo ronzio della corrente (50 Hz)"),
      tr("The hum is so strong that the signal almost reaches the board's limits. Unplug the charger, do not " +
        "touch the PC, press the electrodes well, twist the cables together, move away from sockets and " +
        "extension leads.",
      "Il ronzio è così forte che il segnale arriva quasi ai limiti della scheda. Stacca il caricatore, non " +
        "toccare il PC, premi bene gli elettrodi, intreccia i cavi, allontanati da prese e prolunghe."));
  } else if (humRatio >= S.HUM_RED) {
    set(YELLOW, tr("Strong hum (weak contact), the filter removes it",
      "Ronzio forte (contatto debole), il filtro lo toglie"),
    tr("Usable. To improve it: charger unplugged, skin slightly moistened under the electrodes (especially CN " +
        "and REF), headband a little tighter, away from sockets.",
    "Si può usare. Per migliorare: caricatore staccato, pelle appena inumidita sotto gli elettrodi " +
        "(soprattutto CN e REF), fascia un po' più stretta, lontano da prese."));
  } else if (humRatio >= S.HUM_YELLOW) {
    set(YELLOW, tr("Mains hum a little high", "Ronzio della corrente un po' alto"),
      tr("Fine for a try. To improve it: charger unplugged, cables twisted together, wait 1-2 minutes for the " +
        "contact to settle.",
      "Va bene per provare. Per migliorare: caricatore staccato, cavi intrecciati, aspetta 1-2 minuti che " +
        "il contatto si stabilizzi."));
  } else if (muscleRatio >= S.MUSCLE_YELLOW) {
    set(YELLOW, tr("Tense muscles (neck or jaw)", "Muscoli tesi (collo o mascella)"),
      tr("Rest your head, relax your shoulders and jaw, do not clench your teeth.",
        "Appoggia la testa, rilassa le spalle e la mascella, non stringere i denti."));
  } else {
    set(GREEN, tr("Good signal", "Segnale buono"));
  }
  return r;
}

/** analysis.worst */
export function worst(states) {
  const order = { [RED]: 3, [YELLOW]: 2, [WAITING]: 1, [GREEN]: 0 };
  if (!states.length) return WAITING;
  return states.reduce((a, b) => ((order[b] ?? 0) > (order[a] ?? 0) ? b : a));
}

/** scipy.signal.sosfilt with the initial state zi (one row per section). */
function sosfilt(sos, x, zi) {
  let y = x;
  for (let s = 0; s < sos.length; s++) {
    const [b0, b1, b2, , a1, a2] = sos[s];
    let [z0, z1] = zi[s];
    const out = new Float64Array(y.length);
    for (let i = 0; i < y.length; i++) {
      const xi = y[i];
      const yi = b0 * xi + z0;
      z0 = b1 * xi - a1 * yi + z1;
      z1 = b2 * xi - a2 * yi;
      out[i] = yi;
    }
    y = out;
  }
  return y;
}

/** scipy.signal.sosfiltfilt (padtype "odd", default padlen). */
export function sosfiltfilt({ sos, zi, padlen }, x) {
  const n = x.length;
  if (n <= padlen) throw new Error(`sosfiltfilt: more than ${padlen} samples are needed`);
  const ext = new Float64Array(n + 2 * padlen);
  for (let i = 0; i < padlen; i++) ext[i] = 2 * x[0] - x[padlen - i];
  ext.set(x, padlen);
  for (let i = 0; i < padlen; i++) ext[padlen + n + i] = 2 * x[n - 1] - x[n - 2 - i];
  const x0 = ext[0];
  let y = sosfilt(sos, ext, zi.map((r) => r.map((v) => v * x0)));
  const y0 = y[y.length - 1];
  y.reverse();
  y = sosfilt(sos, y, zi.map((r) => r.map((v) => v * y0)));
  y.reverse();
  return y.slice(padlen, padlen + n);
}

/**
 * analysis.filtered: zero-delay filter (forwards and backwards). Removes the mean; with at least 3 s of signal
 * removes 50 and 100 Hz (notch) and, with low and high, applies the 2nd-order Butterworth band-pass.
 * Available bands: 1-40, 0.5-10, 0.5-20 Hz (the ones used by the apps; tools/make_coefficients.py).
 */
export function filtered(x, fs = FS, low = 1.0, high = 40.0, notch = true) {
  let m = 0;
  for (const v of x) m += v;
  m /= x.length || 1;
  let y = Float64Array.from(x, (v) => v - m);
  if (y.length < 3 * fs) return y;
  if (notch) {
    for (const name of ["notch_50", "notch_100"]) {
      const { b, a, zi } = FILTERS[name];
      y = filtfilt(b, a, zi, y);
    }
  }
  if (low && high) {
    const f = FILTERS[`band_${low}_${high}`];
    if (!f) throw new Error(`Band-pass ${low}-${high} Hz not available`);
    y = sosfiltfilt(f, y);
  }
  return y;
}

// ---------------------------------------------------------------------- other functions of analysis.py

/** analysis.segment: the values of x with start <= T < end. */
export function segment(T, x, start, end) {
  let a = 0;
  while (a < T.length && !(T[a] >= start)) a++;
  let b = a;
  while (b < T.length && T[b] < end) b++;
  // T is increasing: the stretch is contiguous (like the numpy mask)
  return x.subarray ? x.subarray(a, b) : x.slice(a, b);
}

/** analysis.mean_psd: mean spectrum of several segments, weighted by length. */
export function meanPsd(segments, fs = FS, windowS = 2.0, fMax = Infinity) {
  let sums = null;
  let fOut = null;
  let weights = 0;
  for (const x of segments) {
    const s = psd(x, fs, windowS, fMax);
    if (!s) continue;
    if (sums === null) {
      sums = Float64Array.from(s.P, (v) => v * x.length);
      fOut = s.f;
    } else if (s.P.length === sums.length) {
      for (let k = 0; k < sums.length; k++) sums[k] += s.P[k] * x.length;
    } else continue;
    weights += x.length;
  }
  if (sums === null) return null;
  return { f: fOut, P: Float64Array.from(sums, (v) => v / weights) };
}

/** analysis.band_series: relative band powers over sliding windows, plus the muscle index.
 *  The series keys ("alfa", "muscoli"...) are the column names of serie_bande.csv. */
export function bandSeries(T, x, fs = FS, windowS = 10.0, stepS = 5.0) {
  const n = Math.trunc(windowS * fs);
  const p = Math.max(1, Math.trunc(stepS * fs));
  const times = [];
  const series = { delta: [], theta: [], alfa: [], beta: [], muscoli: [] };
  for (let i = 0; i + n <= x.length; i += p) {
    const s = psd(x.subarray(i, i + n), fs, 2.0, 46); // bands up to 30 Hz, muscles up to 45: the rest is not needed
    if (!s) continue;
    const { relative } = bandPowers(s);
    times.push(T[i + Math.floor(n / 2)]);
    for (const name of Object.keys(BANDS)) series[name].push(relative[name]);
    series.muscoli.push(muscleIndex(s));
  }
  return { times, series };
}

/** analysis.frequency_snr: how much the power at f0 stands out from the nearby frequencies. */
export function frequencySnr({ f, P }, f0, halfPeak = 0.3, neighbours = [0.8, 2.5]) {
  let sp = 0;
  let np = 0;
  let sa = 0;
  let na = 0;
  for (let k = 0; k < f.length; k++) {
    if (f[k] >= f0 - halfPeak && f[k] <= f0 + halfPeak) {
      sp += P[k];
      np++;
    }
    const d = Math.abs(f[k] - f0);
    if (d >= neighbours[0] && d <= neighbours[1]) {
      sa += P[k];
      na++;
    }
  }
  if (!np || !na) return 1.0;
  return sp / np / Math.max(sa / na, 1e-12);
}

/** First index with T[i] >= t (numpy.searchsorted, left side). */
function searchSorted(T, t) {
  let lo = 0;
  let hi = T.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (T[m] < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/**
 * analysis.epochs: cuts the signal around every event and removes the mean of the stretch before.
 * @returns {{axis: Float64Array, ep: Float64Array[], kept: number[]}}
 */
export function epochs(T, y, eventTimes, fs = FS, before = 0.2, after = 0.8) {
  const nBefore = Math.round(before * fs);
  const nAfter = Math.round(after * fs);
  const axis = Float64Array.from({ length: nBefore + nAfter }, (_, i) => (i - nBefore) / fs);
  const ep = [];
  const kept = [];
  eventTimes.forEach((t, k) => {
    const i = searchSorted(T, t);
    if (i - nBefore < 0 || i + nAfter > y.length) return;
    let gap = 0;
    for (let j = i - nBefore + 1; j < i + nAfter; j++) gap = Math.max(gap, T[j] - T[j - 1]);
    if (gap > 0.05) return; // gaps in the data (more than 50 ms between two samples)
    const e = Float64Array.from(y.subarray(i - nBefore, i + nAfter));
    let m = 0;
    for (let j = 0; j < nBefore; j++) m += e[j];
    m /= nBefore;
    for (let j = 0; j < e.length; j++) e[j] -= m;
    ep.push(e);
    kept.push(k);
  });
  return { axis, ep, kept };
}

/** analysis.reject_artifacts: true for the epochs to keep (range not anomalous). */
export function rejectArtifacts(ep) {
  if (!ep.length) return [];
  const ranges = ep.map((e) => {
    let mn = Infinity;
    let mx = -Infinity;
    for (const v of e) {
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    return mx - mn;
  });
  const med = median(ranges);
  const mad = median(ranges.map((v) => Math.abs(v - med))) * 1.4826;
  const threshold = med + 3 * Math.max(mad, 1e-9);
  return ranges.map((v) => v <= threshold);
}

// ---------------------------------------------------------------------- statistics (numpy / scipy)

export const mean = (v) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);
export { median };

/** Standard deviation (ddof 0 like the numpy default, 1 like std(ddof=1)). */
export function std(v, ddof = 0) {
  const m = mean(v);
  let s = 0;
  for (const x of v) s += (x - m) * (x - m);
  return Math.sqrt(s / (v.length - ddof));
}

/** numpy.corrcoef(a, b)[0, 1] */
export function correlation(a, b) {
  const ma = mean(a);
  const mb = mean(b);
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < a.length; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

/** log Γ(x): Stirling series after moving x above 15 (double precision). */
function lgamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  let shift = 0;
  while (x < 15) {
    shift += Math.log(x);
    x += 1;
  }
  const x2 = 1 / (x * x);
  const series = (1 / 12 + x2 * (-1 / 360 + x2 * (1 / 1260 + x2 * (-1 / 1680 + x2 * (1 / 1188
    + x2 * (-691 / 360360 + x2 / 156)))))) / x;
  return (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI) + series - shift;
}

/** Regularized incomplete beta function I_x(a, b) (Lentz continued fraction). */
function incompleteBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  const lbeta = lgamma(a + b) - lgamma(a) - lgamma(b);
  const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b + lbeta) / a;
  const TINY = 1e-300;
  let f = 1;
  let C = 1;
  let D = 0;
  for (let i = 0; i <= 400; i++) {
    const m = Math.floor(i / 2);
    let num;
    if (i === 0) num = 1;
    else if (i % 2 === 0) num = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    else num = -((a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    D = 1 + num * D;
    if (Math.abs(D) < TINY) D = TINY;
    D = 1 / D;
    C = 1 + num / C;
    if (Math.abs(C) < TINY) C = TINY;
    const cd = C * D;
    f *= cd;
    if (Math.abs(1 - cd) < 1e-15) break;
  }
  return front * (f - 1);
}

/** scipy.stats.ttest_ind(a, b, equal_var=False): two-tailed Welch t test. */
export function ttestWelch(a, b) {
  const na = a.length;
  const nb = b.length;
  const va = std(a, 1) ** 2 / na;
  const vb = std(b, 1) ** 2 / nb;
  const t = (mean(a) - mean(b)) / Math.sqrt(va + vb);
  const df = (va + vb) ** 2 / (va ** 2 / (na - 1) + vb ** 2 / (nb - 1));
  const p = incompleteBeta(df / (df + t * t), df / 2, 0.5);
  return { statistic: t, pvalue: p, df };
}
