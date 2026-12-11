// Analysis section: the calculations (no page; tested with node --test in test/test_analysis.js).
//
// They start from the meditation sessions already saved: the band series every 5 s (10 s windows,
// serie_bande.csv), the distractions marked and the end-of-session answers. Nothing here measures
// "concentration": they are estimates to compare only with yourself, in the same conditions
// (same signal, same eyes open or closed). It is not a diagnosis.

import { THRESHOLDS, RED, correlation, std, mean, ttestWelch } from "../eeglab/analysis.js";
import { tr } from "../lang.js";

export const STEP_S = 5; // one window every 5 s
export const WINDOW_S = 10; // 10 s long

/** The estimated states of every 10 s window, in the order they are decided. */
export const STATES = {
  noisy: { name: tr("Noisy signal", "Segnale disturbato"), short: tr("noisy", "disturbo"),
    explain: tr("Electrode coming off or too much hum: here the waves cannot be read.",
      "Elettrodo che si stacca o troppo ronzio: qui le onde non si possono leggere.") },
  muscles: { name: tr("Tense muscles", "Muscoli tesi"), short: tr("muscles", "muscoli"),
    explain: tr("Neck, jaw or forehead contracted: beta is inflated by the tension.",
      "Collo, mascella o fronte contratti: il beta è gonfiato dalla tensione.") },
  drowsy: { name: tr("Drowsiness", "Sonnolenza"), short: tr("drowsy", "sonnolenza"),
    explain: tr("Slow waves (theta and delta) much stronger than alpha compared with your usual: were you dozing off?",
      "Onde lente (theta e delta) molto più forti dell'alfa rispetto al tuo solito: ti stavi assopendo?") },
  active: { name: tr("Active mind", "Mente attiva"), short: tr("active", "attiva"),
    explain: tr("Beta higher than your usual with relaxed muscles: thoughts, plans, reasoning.",
      "Beta più alto del tuo solito con i muscoli rilassati: pensieri, progetti, ragionamenti.") },
  calm: { name: tr("Calm", "Calmo"), short: tr("calm", "calmo"),
    explain: tr("Alpha equal to or above your usual, without drowsiness or active mind.",
      "Alfa pari o sopra il tuo solito, senza sonnolenza né mente attiva.") },
  neutral: { name: tr("In between", "Intermedio"), short: tr("in between", "intermedio"),
    explain: tr("Nothing in particular: alpha a little below your usual.", "Niente di particolare: alfa un po' sotto il tuo solito.") },
};
export const STATE_ORDER = ["calm", "neutral", "active", "drowsy", "muscles", "noisy"];

export const STATE_THRESHOLDS = {
  muscles: THRESHOLDS.MUSCLE_YELLOW, // muscle index (30-45 / 1-30 Hz), as in the report
  drowsy: 1.5, // (theta + delta) / alpha at least 1.5 times your usual
  active: 1.3, // beta at least 1.3 times your usual
  calm: 1.0, // alpha at least equal to your usual
  validWindows: 0.6, // below 60% readable windows the session is "not very reliable"
  sustainedCalm: 3, // calm windows in a row to say "you settled in" (20 s)
};

const finite = (v) => typeof v === "number" && Number.isFinite(v);

export function medianOf(v) {
  const s = v.filter(finite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const meanOf = (v) => {
  const s = v.filter(finite);
  return s.length ? mean(s) : null;
};

/** Slow waves compared with alpha: (theta + delta) / alpha. */
export const slowRatio = (theta, delta, alpha) => (alpha > 0 ? (theta + delta) / alpha : null);

/** Key of the comparison group: same signal and same eyes. */
export const comparisonKey = (s) => `${s.signalKey ?? s.signal}|${s.eyes}`;

/**
 * Your "usual" (medians) over the readable windows of the given sessions, usually all those with the same
 * comparison key. → {alpha, beta, slow, windows, sessions}
 */
export function baseline(sessions) {
  const alpha = [];
  const beta = [];
  const slow = [];
  for (const s of sessions) {
    const S = s.series;
    for (let i = 0; i < S.t.length; i++) {
      if (s.quality?.[i] === RED) continue;
      if (finite(S.muscles[i]) && S.muscles[i] >= STATE_THRESHOLDS.muscles) continue;
      alpha.push(S.alpha[i]);
      beta.push(S.beta[i]);
      slow.push(slowRatio(S.theta[i], S.delta[i], S.alpha[i]));
    }
  }
  return { alpha: medianOf(alpha), beta: medianOf(beta), slow: medianOf(slow), windows: alpha.length, sessions: sessions.length };
}

/** The estimated state of every window. */
export function windowStates(s, base) {
  const S = s.series;
  return S.t.map((_, i) => {
    if (s.quality?.[i] === RED) return "noisy";
    if (finite(S.muscles[i]) && S.muscles[i] >= STATE_THRESHOLDS.muscles) return "muscles";
    if (!base || !finite(base.alpha)) return "neutral";
    const l = slowRatio(S.theta[i], S.delta[i], S.alpha[i]);
    if (finite(l) && finite(base.slow) && l >= STATE_THRESHOLDS.drowsy * base.slow) return "drowsy";
    if (finite(base.beta) && S.beta[i] >= STATE_THRESHOLDS.active * base.beta) return "active";
    if (S.alpha[i] >= STATE_THRESHOLDS.calm * base.alpha) return "calm";
    return "neutral";
  });
}

/** Consecutive stretches of the same state: [{state, from, to}] with from/to in minutes (edges of the 5 s windows). */
export function stretches(t, states) {
  const out = [];
  for (let i = 0; i < states.length; i++) {
    const from = Math.max(0, t[i] - STEP_S / 2 / 60);
    const to = t[i] + STEP_S / 2 / 60;
    const last = out[out.length - 1];
    if (last && last.state === states[i] && Math.abs(last.to - from) < 1e-6) last.to = to;
    else out.push({ state: states[i], from, to });
  }
  return out;
}

/** The longest run of consecutive windows with the given state: {n, seconds, start_min}. */
export function longestRun(t, states, state) {
  let best = { n: 0, seconds: 0, start_min: null };
  let n = 0;
  for (let i = 0; i < states.length; i++) {
    n = states[i] === state ? n + 1 : 0;
    if (n > best.n) best = { n, seconds: (n - 1) * STEP_S + WINDOW_S, start_min: t[i - n + 1] };
  }
  return best;
}

/** How long it took you to "settle in": the first window of 3 calm in a row. In seconds from the start, or null. */
export function settlingTime(t, states, howMany = STATE_THRESHOLDS.sustainedCalm) {
  let n = 0;
  for (let i = 0; i < states.length; i++) {
    n = states[i] === "calm" ? n + 1 : 0;
    if (n === howMany) return Math.max(0, (t[i - howMany + 1] * 60) - WINDOW_S / 2);
  }
  return null;
}

/** The numbers of a meditation. `s` is a normalised session (see data.js), `base` your usual. */
export function sessionMetrics(s, base) {
  const S = s.series;
  const states = windowStates(s, base);
  const n = states.length;
  const count = Object.fromEntries(STATE_ORDER.map((k) => [k, 0]));
  for (const st of states) count[st]++;
  const percentages = Object.fromEntries(STATE_ORDER.map((k) => [k, n ? (100 * count[k]) / n : 0]));
  const valid = states.map((st) => st !== "noisy" && st !== "muscles");
  const nValid = valid.filter(Boolean).length;
  const ofValid = (k) => (nValid ? (100 * count[k]) / nValid : null);
  const validAlpha = S.alpha.filter((_, i) => valid[i]);
  const alphaMean = meanOf(validAlpha);
  const variability = validAlpha.length >= 3 && alphaMean > 0 ? std(validAlpha, 1) / alphaMean : null;
  const readable = states.filter((st) => st !== "noisy").length;
  const durationMin = s.duration_s / 60;
  const calm = longestRun(S.t, states, "calm");
  const percentOfValid = (v) => { const m = meanOf(v.filter((_, i) => valid[i])); return m !== null ? 100 * m : null; };
  return {
    states,
    duration_min: durationMin,
    distractions: s.distractions.length,
    distractions_10min: durationMin > 0 ? (10 * s.distractions.length) / durationMin : null,
    percentages,
    calm_pct: ofValid("calm"), // over the readable windows with relaxed muscles
    active_pct: ofValid("active"),
    drowsy_pct: ofValid("drowsy"),
    muscles_pct: readable ? (100 * count.muscles) / readable : null,
    longest_calm_s: calm.seconds,
    longest_calm_start_min: calm.start_min,
    settling_s: settlingTime(S.t, states),
    alpha_variability: variability,
    alpha: alphaMean !== null ? 100 * alphaMean : null,
    beta: percentOfValid(S.beta),
    theta: percentOfValid(S.theta),
    muscles: meanOf(S.muscles.filter((_, i) => states[i] !== "noisy")),
    valid_windows_pct: n ? (100 * nValid) / n : 0,
    reliable: n > 0 && nValid / n >= STATE_THRESHOLDS.validWindows,
    peak_hz: s.peak_hz ?? null,
    // from the end-of-session answers (keys of "autovalutazione" in info.json: data format)
    score: s.selfReport?.concentrazione_1_10 ?? null,
    sleep: s.selfReport?.ore_sonno ?? null,
    coffee: s.selfReport?.caffe_ultime_3_ore ?? null, // "sì" / "no" (data values)
  };
}

// ------------------------------------------------------------------ course over time

/** The fields followed over time, with name and unit. `direction`: +1 if "higher" is the desired direction
 * for meditation, -1 the opposite, 0 if there is no right direction. */
export const FIELDS = {
  calm_pct: { name: tr("Calm time", "Tempo calmo"), unit: "%", decimals: 0, direction: 1 },
  distractions_10min: { name: tr("Distractions every 10 min", "Distrazioni ogni 10 min"), unit: "", decimals: 1, direction: 0 },
  longest_calm_s: { name: tr("Longest calm", "Calma più lunga"), unit: "s", decimals: 0, direction: 1 },
  settling_s: { name: tr("Time to settle in", "Tempo per entrare"), unit: "s", decimals: 0, direction: -1 },
  alpha: { name: tr("Mean alpha", "Alfa medio"), unit: "%", decimals: 0, direction: 0 },
  active_pct: { name: tr("Active mind", "Mente attiva"), unit: "%", decimals: 0, direction: -1 },
  drowsy_pct: { name: tr("Drowsiness", "Sonnolenza"), unit: "%", decimals: 0, direction: -1 },
  muscles_pct: { name: tr("Tense muscles", "Muscoli tesi"), unit: "%", decimals: 0, direction: -1 },
  alpha_variability: { name: tr("Alpha variability", "Variabilità dell'alfa"), unit: "", decimals: 2, direction: -1 },
  score: { name: tr("Your score", "Il tuo voto"), unit: "/10", decimals: 0, direction: 1 },
};

/** Ranks with ties at their mean (like scipy.stats.rankdata). */
export function ranks(v) {
  const order = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(v.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}

/** Spearman correlation (scipy.stats.spearmanr without the p value). null if it cannot be computed. */
export function spearman(a, b) {
  const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => finite(x) && finite(y));
  if (pairs.length < 3) return null;
  const ra = ranks(pairs.map((c) => c[0]));
  const rb = ranks(pairs.map((c) => c[1]));
  if (std(ra) === 0 || std(rb) === 0) return null;
  return correlation(ra, rb);
}

/**
 * How a field changes over time. rows: [{metrics}] in date order.
 * → {before, after, n} (mean of the first and of the second half, at least 4 sessions are needed) or null
 */
export function trend(rows, field) {
  const v = rows.map((r) => r[field]).filter(finite);
  if (v.length < 4) return null;
  const half = Math.floor(v.length / 2);
  return { before: mean(v.slice(0, half)), after: mean(v.slice(v.length - half)), n: v.length };
}

/**
 * What goes together with your score and with the conditions (sleep, coffee). rows: metrics of the sessions.
 * → {score: [{field, r, n}], sleep: [...], coffee: {field: {yes, no, n_yes, n_no}}, with_score, with_sleep, n_yes, n_no}
 */
export function associations(rows, minimum = 6) {
  const withScore = rows.filter((r) => finite(r.score));
  const fields = ["calm_pct", "distractions_10min", "alpha", "active_pct", "drowsy_pct", "muscles_pct", "longest_calm_s"];
  const score = withScore.length >= minimum
    ? fields.map((c) => ({ field: c, r: spearman(withScore.map((r) => r.score), withScore.map((r) => r[c])), n: withScore.length }))
      .filter((x) => x.r !== null)
    : [];
  const withSleep = rows.filter((r) => finite(r.sleep));
  const sleep = withSleep.length >= minimum
    ? ["calm_pct", "distractions_10min", "drowsy_pct", "score"]
      .map((c) => ({ field: c, r: spearman(withSleep.map((r) => r.sleep), withSleep.map((r) => r[c])), n: withSleep.length }))
      .filter((x) => x.r !== null)
    : [];
  const yes = rows.filter((r) => r.coffee === "sì");
  const no = rows.filter((r) => r.coffee === "no");
  const coffee = {};
  if (yes.length >= 3 && no.length >= 3) {
    for (const c of ["calm_pct", "distractions_10min", "active_pct", "score"]) {
      const a = yes.map((r) => r[c]).filter(finite);
      const b = no.map((r) => r[c]).filter(finite);
      if (a.length >= 3 && b.length >= 3) coffee[c] = { yes: mean(a), no: mean(b), n_yes: a.length, n_no: b.length };
    }
  }
  return { score, sleep, coffee, with_score: withScore.length, with_sleep: withSleep.length, n_yes: yes.length, n_no: no.length };
}

/** Words for a correlation (always with the number next to it). */
export function correlationStrength(r) {
  const a = Math.abs(r);
  if (a < 0.2) return tr("no link", "nessun legame");
  if (a < 0.4) return tr("weak link", "legame debole");
  if (a < 0.6) return tr("moderate link", "legame moderato");
  return tr("strong link", "legame forte");
}

// ------------------------------------------------------------------ distraction signature

export const FEATURES = {
  alpha: tr("Alpha", "Alfa"),
  theta: "Theta",
  beta: "Beta",
  slow: tr("Slow waves / alpha", "Onde lente / alfa"),
  muscles: tr("Muscles", "Muscoli"),
};
export const SIGNATURE = { before: [-20, -5], far: 30, start: 30, profile: 30, minBefore: 25 }; // seconds

/** Robust z within a session: (v - median) / (1.4826 · MAD); if the MAD is 0 it uses the standard deviation. */
export function robustZ(v) {
  const m = medianOf(v);
  if (m === null) return v.map(() => null);
  const mad = medianOf(v.filter(finite).map((x) => Math.abs(x - m)));
  let scale = 1.4826 * (mad ?? 0);
  if (!(scale > 0)) scale = std(v.filter(finite), 1);
  if (!(scale > 0)) return v.map(() => null);
  return v.map((x) => (finite(x) ? (x - m) / scale : null));
}

/**
 * What happens in the waves shortly before you notice you have been distracted, compared with the moments far
 * from the distractions. Values in robust z within every session (0 = your usual in that session).
 * → {n_distractions, n_sessions, features: [{id, name, before, far, difference, d, p, n_before, n_far}],
 *    profile: {seconds: [...], <id>: [...], n: [...]}, enough}
 */
export function distractionSignature(sessions) {
  const ids = Object.keys(FEATURES);
  const before = Object.fromEntries(ids.map((k) => [k, []]));
  const far = Object.fromEntries(ids.map((k) => [k, []]));
  const seconds = [];
  for (let o = -SIGNATURE.profile; o <= SIGNATURE.profile; o += STEP_S) seconds.push(o);
  const sums = Object.fromEntries(ids.map((k) => [k, seconds.map(() => 0)]));
  const counts = seconds.map(() => 0);
  let nDistractions = 0;
  let nSessions = 0;

  for (const s of sessions) {
    const S = s.series;
    const ts = S.t.map((m) => m * 60); // seconds from the start of the meditation
    const good = ts.map((_, i) => s.quality?.[i] !== RED);
    const raw = {
      alpha: S.alpha, theta: S.theta, beta: S.beta, muscles: S.muscles,
      slow: S.t.map((_, i) => slowRatio(S.theta[i], S.delta[i], S.alpha[i])),
    };
    const z = Object.fromEntries(ids.map((k) => [k, robustZ(raw[k].map((v, i) => (good[i] ? v : null)))]));
    const distractions = s.distractions.map((m) => m * 60);
    let used = 0;
    for (const td of distractions) {
      if (td < SIGNATURE.minBefore) continue; // too close to the start: there is not enough meditation before
      const inside = ts.map((t, i) => good[i] && t >= td + SIGNATURE.before[0] && t <= td + SIGNATURE.before[1]);
      if (!inside.some(Boolean)) continue;
      used++;
      for (const k of ids) {
        const v = z[k].filter((x, i) => inside[i] && finite(x));
        if (v.length) before[k].push(mean(v));
      }
      for (let i = 0; i < ts.length; i++) {
        if (!good[i]) continue;
        const o = Math.round((ts[i] - td) / STEP_S) * STEP_S;
        if (Math.abs(o) > SIGNATURE.profile) continue;
        const j = seconds.indexOf(o);
        counts[j]++;
        for (const k of ids) if (finite(z[k][i])) sums[k][j] += z[k][i];
      }
    }
    if (used) {
      nSessions++;
      nDistractions += used;
      for (let i = 0; i < ts.length; i++) {
        if (!good[i] || ts[i] < SIGNATURE.start) continue;
        if (distractions.some((td) => Math.abs(ts[i] - td) < SIGNATURE.far)) continue;
        for (const k of ids) if (finite(z[k][i])) far[k].push(z[k][i]);
      }
    }
  }

  const features = ids.map((k) => {
    const a = before[k];
    const b = far[k];
    const out = { id: k, name: FEATURES[k], n_before: a.length, n_far: b.length,
      before: a.length ? mean(a) : null, far: b.length ? mean(b) : null, difference: null, d: null, p: null };
    if (a.length && b.length) out.difference = out.before - out.far;
    if (a.length >= 2 && b.length >= 2) {
      const sa = std(a, 1);
      const sb = std(b, 1);
      const pooled = Math.sqrt(((a.length - 1) * sa ** 2 + (b.length - 1) * sb ** 2) / (a.length + b.length - 2));
      if (pooled > 0) out.d = out.difference / pooled;
      if (sa > 0 || sb > 0) out.p = ttestWelch(a, b).pvalue;
    }
    return out;
  });
  const profile = { seconds, n: counts };
  for (const k of ids) profile[k] = sums[k].map((v, j) => (counts[j] ? v / counts[j] : null));
  return { n_distractions: nDistractions, n_sessions: nSessions, features, profile, enough: nDistractions >= 10 };
}

// ------------------------------------------------------------------ comparison between two sessions

/** The differences between two meditations (b − a) on the fields of FIELDS. */
export function differences(ma, mb) {
  return Object.entries(FIELDS).map(([field, c]) => {
    const a = ma[field];
    const b = mb[field];
    return { field, ...c, a: finite(a) ? a : null, b: finite(b) ? b : null,
      delta: finite(a) && finite(b) ? b - a : null };
  });
}

// ------------------------------------------------------------------ all together

/**
 * The usual of every group (same signal and same eyes) and the numbers of every meditation.
 * sessions: from the oldest. → {rows: [{s, m, key}], groups: Map(key → {base, folders})}
 */
export function analyseAll(sessions) {
  const byGroup = new Map();
  for (const s of sessions) {
    const k = comparisonKey(s);
    if (!byGroup.has(k)) byGroup.set(k, []);
    byGroup.get(k).push(s);
  }
  const groups = new Map();
  for (const [k, list] of byGroup) groups.set(k, { base: baseline(list), folders: list.map((s) => s.folder) });
  const rows = sessions.map((s) => {
    const key = comparisonKey(s);
    return { s, key, m: sessionMetrics(s, groups.get(key).base) };
  });
  return { rows, groups };
}

/** The usual of the OTHER meditations of the same group (medians), if there are at least `minimum`. */
export function othersUsual(rows, row, minimum = 2) {
  const others = rows.filter((r) => r.key === row.key && r.s.folder !== row.s.folder && r.m.reliable);
  if (others.length < minimum) return null;
  const out = { n: others.length };
  for (const c of ["calm_pct", "distractions_10min", "longest_calm_s", "settling_s", "alpha", "muscles_pct"]) {
    out[c] = medianOf(others.map((r) => r.m[c]));
  }
  return out;
}
