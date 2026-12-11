// The measures of the "My EEG Lab" apps, without interface (tested with Node against the PC code:
// tools/reference_eeglab_apps.py → test/test_eeglab_apps.js).
//
// The keys of the returned results ("stato", "alfa", "rt_medio_ms"...) and the phase names ("riposo", "uso"...)
// are part of the data format (risultati.json, CSV files), as on the PC.

import {
  FS, THRESHOLDS, WAITING, correlation, std, filtered, muscleIndex, median, alphaPeak, bandPower, bandPowers, psd,
  meanPsd, quality, segment, bandSeries, frequencySnr, epochs, rejectArtifacts, ttestWelch, mean,
} from "./analysis.js";
import { tr } from "../lang.js";

const p2p = (x) => {
  if (!x.length) return null;
  let mn = Infinity;
  let mx = -Infinity;
  for (const v of x) {
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  return mx - mn;
};

/** _mean of headband_test.py: mean of the valid values, null if there are none. */
export const validMean = (values) => {
  const v = values.filter((x) => x !== null && x !== undefined && Number.isFinite(x));
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};

// ---------------------------------------------------------------------- Headband test

/**
 * headband_test.HeadbandTest._measure: all the measures of one position (or of one pair).
 * phases = {riposo, chiusi, aperti, denti, rilassa: [[start, end | null], ...]}, beeps = times of the blink beeps
 */
export function measurePosition(T, x, fs, phases, beeps) {
  const r = {};
  const rest = phases.riposo.filter(([, b]) => b !== null);
  if (rest.length) {
    const q = quality(segment(T, x, ...rest[0]), fs);
    Object.assign(r, { stato: q.stato, motivo: q.motivo, ronzio: q.rapporto_50hz ?? null,
      muscoli_riposo: q.rapporto_muscoli ?? null, ampiezza: q.ampiezza_eeg ?? null });
  } else {
    Object.assign(r, { stato: WAITING, motivo: tr("the rest phase is missing", "manca la fase di riposo"), ronzio: null,
      muscoli_riposo: null, ampiezza: null });
  }
  // alpha: eyes closed against open (the first 3 s of every block are skipped)
  const powers = { chiusi: [], aperti: [] };
  const closedSegments = [];
  for (const name of Object.keys(powers)) {
    for (const [a, b] of phases[name]) {
      if (b === null) continue;
      const seg = segment(T, x, a + 3, b);
      if (seg.length < 5 * fs) continue;
      powers[name].push(bandPower(psd(seg, fs, 2.0, 13), 8, 12));
      if (name === "chiusi") closedSegments.push(seg);
    }
  }
  const po = validMean(powers.aperti);
  const pc = validMean(powers.chiusi);
  r.alfa = po && pc ? pc / po : null;
  r.picco_hz = null;
  if (closedSegments.length) {
    const s = meanPsd(closedSegments, fs, 2.0, 13);
    r.picco_hz = s ? alphaPeak(s) : null;
  }
  // blinks: range after every beep compared with the one at rest
  r.ciglia = null;
  if (beeps.length && rest.length) {
    const y = filtered(x, fs, 0.5, 10.0);
    const after = beeps.map((t) => p2p(segment(T, y, t + 0.05, t + 1.0))).filter((v) => v);
    const [a, b] = rest[0];
    const base = [];
    for (let k = 0; a + 1 + k < b - 1; k++) base.push(p2p(segment(T, y, a + 1 + k, a + 1 + k + 0.95))); // np.arange
    const baseOk = base.filter((v) => v);
    if (after.length && baseOk.length) r.ciglia = median(after) / Math.max(median(baseOk), 1e-9);
  }
  // muscles: index with clenched teeth divided by index with relaxed jaw
  const indices = { denti: [], rilassa: [] };
  for (const name of Object.keys(indices)) {
    for (const [a, b] of phases[name]) {
      if (b === null) continue;
      const seg = segment(T, x, a + 1, b);
      if (seg.length < 1.5 * fs) continue;
      indices[name].push(muscleIndex(psd(seg, fs, 1.0, 46)));
    }
  }
  const teeth = validMean(indices.denti);
  const relax = validMean(indices.rilassa);
  r.muscoli = teeth && relax ? teeth / relax : null;
  return r;
}

// ---------------------------------------------------------------------- Meditation

/**
 * The computing part of meditation.Meditation.analyse.
 * @param {object} o  T, x (analysed signal), start and end of the "meditazione" phase, distractions (their times)
 * @returns {object} duration_s, distractions_min, first, last, threshold, tense_minutes, correlation,
 *   minutes (rows of minuti.csv), peak_hz, before_after, series_minutes, series (columns of
 *   serie_bande.csv) and times (session clock) for the CSV files
 */
export function analyseMeditation({ T, x, start, end, distractions, fs = FS }) {
  const Tm = segment(T, T, start, end);
  const xm = segment(T, x, start, end);
  if (xm.length < 30 * fs) {
    throw new Error(tr("Meditation too short for the analysis (at least 30 seconds are needed).",
      "Meditazione troppo breve per l'analisi (servono almeno 30 secondi)."));
  }
  const { times, series } = bandSeries(Tm, xm, fs, 10.0, 5.0);
  const duration = end - start;
  const minutes = [];
  for (let k = 0; k < Math.ceil(duration / 60); k++) {
    const a = start + 60 * k;
    const b = Math.min(start + 60 * (k + 1), end);
    const seg = segment(Tm, xm, a, b);
    if (seg.length < 10 * fs) continue;
    const s = psd(seg, fs, 2.0, 46);
    const { relative: rel } = bandPowers(s);
    const q = quality(seg, fs);
    minutes.push({ minuto: k + 1, alfa: rel.alfa, theta: rel.theta, beta: rel.beta, delta: rel.delta,
      muscoli: muscleIndex(s), distrazioni: distractions.filter((t) => a <= t && t < b).length,
      qualita: q.stato, motivo: q.motivo });
  }
  const third = duration / 3;
  const stretchMean = (a, b) => {
    const s = psd(segment(Tm, xm, a, b), fs, 2.0, 46);
    return { ...bandPowers(s).relative, muscoli: muscleIndex(s) };
  };
  const first = stretchMean(start, start + third);
  const last = stretchMean(end - third, end);
  const threshold = THRESHOLDS.MUSCLE_YELLOW;
  const tenseMinutes = minutes.filter((r) => r.muscoli >= threshold).map((r) => r.minuto);
  let corr = null;
  if (times.length >= 6 && std(series.beta) > 0 && std(series.muscoli) > 0) corr = correlation(series.beta, series.muscoli);
  let around = null;
  if (distractions.length >= 3 && times.length) {
    const meanIfAny = (inside) => {
      const v = series.alfa.filter((_, i) => inside(times[i]));
      return v.length ? v.reduce((s, y) => s + y, 0) / v.length : null;
    };
    const before = distractions.map((t) => meanIfAny((u) => u >= t - 20 && u < t - 5)).filter((v) => v !== null);
    const after = distractions.map((t) => meanIfAny((u) => u > t + 5 && u <= t + 20)).filter((v) => v !== null);
    if (before.length && after.length) {
      around = { alfa_prima: before.reduce((s, v) => s + v, 0) / before.length,
        alfa_dopo: after.reduce((s, v) => s + v, 0) / after.length };
    }
  }
  const whole = psd(xm, fs, 4.0, 13);
  const peak = whole ? alphaPeak(whole) : null;
  return {
    duration_s: duration, distractions_min: distractions.map((t) => (t - start) / 60), first, last, threshold,
    tense_minutes: tenseMinutes, correlation: corr, minutes, peak_hz: peak, before_after: around,
    series_minutes: times.map((t) => (t - start) / 60), series, times,
  };
}

// ---------------------------------------------------------------------- LED (alpha and flashing light)

/** LedAlpha.compute_value: log10 of the alpha power (8-12 Hz) over the last 2 s, spectrum with 1 s windows. */
export function ledAlphaValue(x, fs = FS) {
  const s = psd(x, fs, 1.0, 13);
  if (!s) return null;
  return Math.log10(Math.max(bandPower(s, 8, 12), 1e-9));
}

/** LedSsvep.compute_value: how much the flashing frequency (and its double) stand out of the spectrum. */
export function ledSsvepValue(x, frequency, fs = FS) {
  const s = psd(x, fs, 2.0, 2 * frequency + 3);
  if (!s) return null;
  const snr1 = frequencySnr(s, frequency);
  const snr2 = 2 * frequency < 45 ? frequencySnr(s, 2 * frequency) : 1.0;
  return Math.log10(Math.max(snr1, 1e-6)) + 0.5 * Math.log10(Math.max(snr2, 1e-6));
}

/** led_ssvep.choose_frequency: regular flashing frequency for the screen (refresh / even number of frames). */
export function chooseFrequency(refresh, wanted = 15.0) {
  const valid = [];
  for (let n = 1; n <= 12; n++) {
    const f = refresh / (2 * n);
    if (f >= 13.5 && f <= 20.5) valid.push(f);
  }
  if (!valid.length) return wanted;
  return valid.reduce((m, f) => (Math.abs(f - wanted) < Math.abs(m - wanted) ? f : m));
}

/**
 * LedWindow._calibrate: threshold halfway between the medians of the two calibration conditions.
 * series = [[t, value, smooth, level, on, phase], ...]; starts = {low: [t...], high: [t...]} by phase name
 * @returns calibration (the same keys as the PC) or null if the data are not enough
 */
export function calibrateLed(series, lowPhase, highPhase, starts, skipS) {
  const values = {};
  for (const name of [lowPhase, highPhase]) {
    values[name] = series.filter(([t, , , , , f]) => f === name && starts[name].some((a) => t >= a + skipS)).map(([, v]) => v);
  }
  const low = values[lowPhase];
  const high = values[highPhase];
  if (low.length < 3 || high.length < 3) return null;
  const mL = median(low);
  const mH = median(high);
  const threshold = (mL + mH) / 2;
  const accuracy = (low.filter((v) => v < threshold).length + high.filter((v) => v > threshold).length) / (low.length + high.length);
  return { mediana_basso: mL, mediana_alto: mH, soglia: threshold, scala: Math.max(mH - mL, 0.15), separazione_log10: mH - mL,
    rapporto: 10 ** (mH - mL), accuratezza_taratura: accuracy, misure_basso: low.length, misure_alto: high.length };
}

/** LedWindow._update_led (the computing part): level 0-1 and on with hysteresis. */
export function ledLevel(smooth, calibration, onBefore) {
  const level = Math.min(1, Math.max(0, 0.5 + (smooth - calibration.soglia) / calibration.scala));
  const on = onBefore ? level > 0.45 : level > 0.55; // hysteresis: no flicker
  return { level, on };
}

/** LedWindow.analyse: how long the LED was on in free use. */
export function ledSummary(series, periodMs) {
  const use = series.filter((s) => s[5] === "uso");
  const on = use.map((s) => s[4]);
  const perc = on.length ? (100 * on.filter(Boolean).length) / on.length : 0.0;
  let switchOns = on.length && on[0] ? 1 : 0;
  for (let i = 1; i < on.length; i++) if (on[i] && !on[i - 1]) switchOns++;
  const timeOn = on.filter(Boolean).length * (periodMs / 1000);
  const meanDuration = switchOns ? timeOn / switchOns : 0.0;
  const firstOn = use.find((s) => s[4]);
  const first = firstOn ? firstOn[0] - use[0][0] : null;
  return { percentuale_acceso: perc, accensioni: switchOns, durata_media_acceso_s: meanDuration,
    secondi_alla_prima_accensione: first };
}

// ---------------------------------------------------------------------- random numbers

/** Random number generator (with a repeatable seed for the tests, otherwise Math.random). */
export class Random {
  constructor(seed = null) {
    if (seed === null) this.random = Math.random;
    else {
      let a = seed >>> 0;
      this.random = () => {
        // mulberry32
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
  }

  uniform(a, b) {
    return a + (b - a) * this.random();
  }

  choice(list) {
    return list[Math.floor(this.random() * list.length)];
  }

  shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}

// ---------------------------------------------------------------------- Go/NoGo

export const GO_LETTERS = "ABCDEFHKLMNPRSTUVZ".split("");
export const NOGO = "X";
export const MIN_RT_MS = 150; // faster responses = anticipated (pressed before seeing)

// Trial outcomes: the values are part of the data format (prove.csv, eventi.csv), as on the PC.
export const CORRECT = "corretta";
export const OMISSION = "omissione";
export const ANTICIPATED = "anticipata";
export const COMMISSION = "commissione";
export const CORRECT_INHIBITION = "inibizione_corretta";

/** gonogo.make_sequence: random order, but with the first 3 letters "go" and never more than 2 X in a row. */
export function makeGoNogoSequence(nGo, nNogo, rng = new Random()) {
  let kinds;
  for (;;) {
    kinds = rng.shuffle([...Array(nGo).fill("go"), ...Array(nNogo).fill("nogo")]);
    if (kinds.slice(0, 3).includes("nogo")) continue;
    if (kinds.some((t, i) => i < kinds.length - 2 && t === "nogo" && kinds[i + 1] === "nogo" && kinds[i + 2] === "nogo")) continue;
    break;
  }
  let previous = null;
  return kinds.map((k) => {
    const letter = k === "nogo" ? NOGO : rng.choice(GO_LETTERS.filter((l) => l !== previous));
    previous = letter;
    return { kind: k, letter, t: null, response_t: null, rt_ms: null, outcome: null };
  });
}

/** gonogo.judge */
export function judgeGoNogo(trial) {
  if (trial.kind === "go") {
    if (trial.rt_ms === null) return OMISSION;
    return trial.rt_ms < MIN_RT_MS ? ANTICIPATED : CORRECT;
  }
  return trial.rt_ms !== null ? COMMISSION : CORRECT_INHIBITION;
}

/** The numeric part of GoNoGo.analyse (trials = only the judged ones of the real test). */
export function goNogoStatistics(trials) {
  const go = trials.filter((p) => p.kind === "go");
  const nogo = trials.filter((p) => p.kind === "nogo");
  const rt = go.filter((p) => p.outcome === CORRECT).map((p) => p.rt_ms);
  if (rt.length < 3) {
    throw new Error(tr("Too few correct responses to compute the times.",
      "Troppo poche risposte corrette per calcolare i tempi."));
  }
  const omissions = go.filter((p) => p.outcome === OMISSION).length;
  const anticipated = go.filter((p) => p.outcome === ANTICIPATED).length;
  const commissions = nogo.filter((p) => p.outcome === COMMISSION).length;
  const m = mean(rt);
  const dev = std(rt, 1);
  const half = (list) => {
    const r = list.filter((p) => p.kind === "go" && p.outcome === CORRECT).map((p) => p.rt_ms);
    const nGo = list.filter((p) => p.kind === "go").length || 1;
    const nNogo = list.filter((p) => p.kind === "nogo").length || 1;
    return { rt_medio_ms: r.length ? mean(r) : null, variabilita_ms: r.length > 1 ? std(r, 1) : null,
      omissioni_pct: (100 * list.filter((p) => p.outcome === OMISSION).length) / nGo,
      commissioni_pct: (100 * list.filter((p) => p.outcome === COMMISSION).length) / nNogo };
  };
  const half1 = half(trials.slice(0, Math.floor(trials.length / 2)));
  const half2 = half(trials.slice(Math.floor(trials.length / 2)));
  return {
    lettere: trials.length, rt_medio_ms: m, rt_mediano_ms: median(rt), variabilita_ms: dev, coefficiente_variazione: dev / m,
    omissioni: omissions, omissioni_pct: (100 * omissions) / Math.max(go.length, 1), commissioni: commissions,
    commissioni_pct: (100 * commissions) / Math.max(nogo.length, 1), anticipate: anticipated, prima_meta: half1,
    seconda_meta: half2, n_go: go.length, n_nogo: nogo.length, rt,
  };
}

/** Mean and standard error of the epochs, sample by sample: {mean, error} */
export function epochMean(ep) {
  const n = ep.length;
  const L = ep[0].length;
  const m = new Float64Array(L);
  const err = new Float64Array(L);
  for (let j = 0; j < L; j++) {
    let s = 0;
    for (const e of ep) s += e[j];
    const mu = s / n;
    let q = 0;
    for (const e of ep) q += (e[j] - mu) ** 2;
    m[j] = mu;
    err[j] = n > 1 ? Math.sqrt(q / (n - 1)) / Math.sqrt(n) : 0;
  }
  return { mean: m, error: err };
}

/** The valid epochs (without artifacts) around the given times, on the already filtered signal. */
export function validEpochs(T, y, times, fs = FS) {
  const { axis, ep, kept } = epochs(T, y, times, fs, 0.2, 0.8);
  const ok = rejectArtifacts(ep);
  return { axis, ep, kept, ok, valid: ep.filter((_, j) => ok[j]) };
}

// ---------------------------------------------------------------------- Oddball (P300)

export const RARE_FRACTION = 0.2;
export const P300_WINDOW = [0.25, 0.5]; // seconds after the sound
// Tone kinds: the values are part of the data format, as on the PC.
export const RARE = "raro";
export const FREQUENT = "frequente";

/** oddball.make_sequence: frequent and rare tones, the first 5 frequent and at least 2 frequent between two rare. */
export function makeOddballSequence(n, rng = new Random()) {
  let nRare = Math.round(n * RARE_FRACTION);
  const nFreq = n - nRare;
  let extra = nFreq - (5 + 2 * nRare);
  if (extra < 0) {
    nRare = Math.max(1, Math.floor((nFreq - 5) / 2));
    extra = nFreq - (5 + 2 * nRare);
  }
  const gaps = new Array(nRare + 1).fill(0);
  for (let i = 0; i < extra; i++) gaps[Math.floor(rng.random() * (nRare + 1))] += 1;
  const sequence = Array(5 + gaps[0]).fill(FREQUENT);
  for (let k = 0; k < nRare; k++) sequence.push(RARE, ...Array(2 + gaps[k + 1]).fill(FREQUENT));
  return sequence;
}

/**
 * The numeric part of Oddball.analyse. tones = [[time, "raro" | "frequente"], ...]
 * @returns means, difference, p300, latency, t test, trials for the CSV (or an error if the valid trials are few)
 */
export function p300Analysis({ T, x, tones, fs = FS }) {
  const y = filtered(x, fs, 0.5, 20.0);
  const groups = {};
  const amplitudes = {};
  const trials = [];
  let axis = null;
  for (const kind of [RARE, FREQUENT]) {
    const times = tones.filter(([, k]) => k === kind).map(([t]) => t);
    const r = validEpochs(T, y, times, fs);
    axis = r.axis;
    const inside = Array.from(axis, (a) => a >= P300_WINDOW[0] && a <= P300_WINDOW[1]);
    const windowMean = (e) => {
      let s = 0;
      let n = 0;
      for (let j = 0; j < e.length; j++) {
        if (inside[j]) {
          s += e[j];
          n++;
        }
      }
      return s / n;
    };
    groups[kind] = r.valid;
    amplitudes[kind] = r.valid.map(windowMean);
    r.kept.forEach((k, j) => trials.push({ kind, time: times[k], valid: r.ok[j], amplitude: windowMean(r.ep[j]) }));
  }
  const nR = groups[RARE].length;
  const nF = groups[FREQUENT].length;
  if (nR < 10 || nF < 20) {
    return { error: tr(`Too few valid trials (rare ${nR}, frequent ${nF}): redo the test with a better signal.`,
      `Troppe poche prove valide (rari ${nR}, frequenti ${nF}): rifai il test con un segnale migliore.`), trials };
  }
  const rare = epochMean(groups[RARE]);
  const freq = epochMean(groups[FREQUENT]);
  const difference = rare.mean.map((v, j) => v - freq.mean[j]);
  let s = 0;
  let n = 0;
  let best = -1;
  for (let j = 0; j < axis.length; j++) {
    if (axis[j] >= P300_WINDOW[0] && axis[j] <= P300_WINDOW[1]) {
      s += difference[j];
      n++;
    }
    if (axis[j] >= 0.25 && axis[j] <= 0.6 && (best < 0 || rare.mean[j] > rare.mean[best])) best = j;
  }
  const test = ttestWelch(amplitudes[RARE], amplitudes[FREQUENT]);
  return { axis, rare, frequent: freq, difference, p300: s / n, latency_ms: axis[best] * 1000, p: test.pvalue,
    t: test.statistic, n_rare: nR, n_frequent: nF, trials, amplitudes };
}

export { FS };
