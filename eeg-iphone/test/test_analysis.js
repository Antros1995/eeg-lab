// Analysis section: estimated states, numbers of a meditation, course over time, distraction signature.
// Spearman and ranks compared with scipy (values written below, computed with scipy.stats).

import assert from "node:assert/strict";
import test from "node:test";

import {
  STATES, associations, baseline, differences, distractionSignature, longestRun, ranks, robustZ, sessionMetrics,
  settlingTime, spearman, stretches, trend, windowStates,
} from "../web/js/analysis/calculations.js";
import { dateOf, kindOf, readCsv, splitCsv } from "../web/js/analysis/data.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} instead of ${b}`);

/** A fake meditation: n windows every 5 s, with values chosen window by window (normalised as in data.js). */
function fake({ n = 60, alpha = () => 0.3, beta = () => 0.2, theta = () => 0.2, delta = () => 0.3, muscles = () => 0.1,
  distractions = [], quality = null, eyes = "chiusi", signal = "Neck centre", score = null } = {}) {
  const t = Array.from({ length: n }, (_, i) => (5 + 5 * i) / 60);
  return {
    folder: "x", signal, eyes, duration_s: 5 * n + 5, distractions,
    series: { t, alpha: t.map((_, i) => alpha(i)), beta: t.map((_, i) => beta(i)), theta: t.map((_, i) => theta(i)),
      delta: t.map((_, i) => delta(i)), muscles: t.map((_, i) => muscles(i)) },
    quality: quality ?? t.map(() => "verde"),
    selfReport: score === null ? null : { concentrazione_1_10: score, ore_sonno: 7, caffe_ultime_3_ore: "no" },
  };
}

test("ranks and Spearman like scipy", () => {
  assert.deepEqual(ranks([1, 2, 2, 3, 3, 3, 10, 0]), [2, 3.5, 3.5, 6, 6, 6, 8, 1]);
  const a = [7, 5, 8, 6, 9, 4, 7, 3];
  close(spearman(a, [40, 32, 55, 30, 61, 20, 38, 25]), 0.9461247469114745);
  close(spearman(a, [1, 2, 2, 3, 3, 3, 10, 0]), 0.3210855462580976);
  assert.equal(spearman([1, 2], [3, 4]), null); // too few
  assert.equal(spearman([1, 1, 1, 1], [1, 2, 3, 4]), null); // constant
});

test("states: the order of the rules and the personal baseline", () => {
  const s = fake({
    n: 6,
    alpha: (i) => [0.3, 0.4, 0.1, 0.3, 0.3, 0.3][i],
    beta: (i) => [0.2, 0.2, 0.2, 0.4, 0.2, 0.5][i],
    theta: (i) => [0.2, 0.2, 0.4, 0.2, 0.2, 0.2][i],
    muscles: (i) => [0.1, 0.1, 0.1, 0.1, 0.5, 0.1][i],
    quality: ["verde", "verde", "verde", "verde", "verde", "rosso"],
  });
  const base = { alpha: 0.3, beta: 0.2, slow: (0.2 + 0.3) / 0.3 };
  assert.deepEqual(windowStates(s, base), ["calm", "calm", "drowsy", "active", "muscles", "noisy"]);
  // the baseline skips the noisy windows and those with tense muscles
  const b = baseline([s]);
  assert.equal(b.windows, 4);
  close(b.alpha, 0.3);
  close(b.beta, 0.2);
  for (const k of windowStates(s, b)) assert.ok(k in STATES);
});

test("longest calm, time to settle in, stretches", () => {
  const t = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
  const states = ["active", "calm", "calm", "neutral", "calm", "calm", "calm"];
  const run = longestRun(t, states, "calm");
  assert.equal(run.n, 3);
  assert.equal(run.seconds, 2 * 5 + 10);
  close(run.start_min, 0.5);
  close(settlingTime(t, states), 0.5 * 60 - 5);
  assert.equal(settlingTime(t, ["calm", "calm", "active"]), null);
  const tt = [5, 10, 15, 20].map((x) => x / 60);
  const st = stretches(tt, ["calm", "calm", "active", "calm"]);
  assert.deepEqual(st.map((x) => x.state), ["calm", "active", "calm"]);
  close(st[0].to, 12.5 / 60);
});

test("numbers of a meditation", () => {
  // half calm (high alpha), a quarter with an active mind, a quarter with tense muscles; 3 distractions in 5 min
  const s = fake({
    n: 60,
    alpha: (i) => (i < 30 ? 0.4 : 0.2),
    beta: (i) => (i >= 30 && i < 45 ? 0.5 : 0.2),
    muscles: (i) => (i >= 45 ? 0.6 : 0.1),
    distractions: [1, 2, 3],
    score: 6,
  });
  const base = { alpha: 0.3, beta: 0.2, slow: 10 };
  const m = sessionMetrics(s, base);
  assert.equal(m.distractions, 3);
  close(m.distractions_10min, (10 * 3) / ((5 * 60 + 5) / 60));
  close(m.percentages.calm, 50);
  close(m.percentages.active, 25);
  close(m.percentages.muscles, 25);
  close(m.calm_pct, (100 * 30) / 45); // over the windows with relaxed muscles
  close(m.muscles_pct, 25);
  assert.equal(m.longest_calm_s, 29 * 5 + 10);
  assert.equal(m.settling_s, 0);
  assert.equal(m.score, 6);
  assert.equal(m.reliable, true);
  close(m.alpha, 100 * (30 * 0.4 + 15 * 0.2) / 45);
});

test("course over time: trend and associations with the score", () => {
  const rows = [3, 4, 5, 6, 7, 8].map((v, i) => ({ score: v, calm_pct: 20 + 10 * i, distractions_10min: 8 - i,
    alpha: 30, active_pct: 10, drowsy_pct: 5, muscles_pct: 3, longest_calm_s: 60, sleep: 6 + (i % 2),
    coffee: i % 2 ? "sì" : "no" }));
  const t = trend(rows, "calm_pct");
  close(t.before, 30);
  close(t.after, 60);
  assert.equal(trend(rows.slice(0, 3), "calm_pct"), null);
  const a = associations(rows);
  close(a.score.find((x) => x.field === "calm_pct").r, 1);
  close(a.score.find((x) => x.field === "distractions_10min").r, -1);
  assert.ok(!a.score.some((x) => x.field === "alpha")); // constant: no correlation
  assert.equal(a.coffee.calm_pct.n_yes, 3);
  assert.deepEqual(associations(rows.slice(0, 5)).score, []); // at least 6 sessions are needed
});

test("distraction signature: the alpha that drops before is visible", () => {
  // alpha that drops in the 20 s before every distraction (every 90 s), beta that rises
  const distractions = [];
  for (let s = 60; s < 600; s += 90) distractions.push(s / 60);
  const before = (i) => distractions.some((d) => { const t = 5 + 5 * i; return t >= d * 60 - 20 && t <= d * 60 - 5; });
  let seed = 3;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.04;
  const s = fake({ n: 130, alpha: (i) => (before(i) ? 0.2 : 0.35) + noise(), beta: (i) => (before(i) ? 0.3 : 0.2) + noise(),
    theta: () => 0.2 + noise(), muscles: () => 0.1 + noise() / 4, distractions });
  const f = distractionSignature([s]);
  assert.equal(f.n_distractions, distractions.length);
  assert.equal(f.enough, false); // 6 < 10
  const alpha = f.features.find((c) => c.id === "alpha");
  const beta = f.features.find((c) => c.id === "beta");
  assert.ok(alpha.difference < -2, `alpha ${alpha.difference}`);
  assert.ok(beta.difference > 2, `beta ${beta.difference}`);
  assert.ok(alpha.p < 0.001);
  // profile: alpha minimum shortly before the distraction, normal far away
  const j = f.profile.seconds.indexOf(-10);
  assert.ok(f.profile.alpha[j] < -2);
  assert.ok(Math.abs(f.profile.alpha[f.profile.seconds.indexOf(30)]) < 1);
  // distractions in the first 25 s are not used
  assert.equal(distractionSignature([{ ...s, distractions: [0.2] }]).n_distractions, 0);
});

test("robust z and differences", () => {
  const z = robustZ([1, 2, 3, 4, 100]);
  close(z[2], 0);
  assert.ok(z[4] > 50);
  assert.deepEqual(robustZ([2, 2, 2]), [null, null, null]);
  const d = differences({ calm_pct: 40, score: null }, { calm_pct: 55, score: 7 });
  assert.equal(d.find((x) => x.field === "calm_pct").delta, 15);
  assert.equal(d.find((x) => x.field === "score").delta, null);
});

test("reading the index and the folders", () => {
  assert.deepEqual(splitCsv('a,"b, c","d ""e"""'), ["a", "b, c", 'd "e"']);
  // the index keeps its Italian column names and folder kinds (data format)
  const t = readCsv("﻿data,ora,cartella\r\n2026-01-15,09:30,2026-01-15_09-30-00_meditazione\r\n");
  assert.deepEqual(t.columns, ["data", "ora", "cartella"]);
  assert.equal(kindOf(t.rows[0][2]), "meditazione");
  assert.equal(kindOf("2026-01-16_16-00-00_test_fascia"), "test_fascia");
  assert.equal(dateOf("2026-01-15_09-30-00_meditazione").getHours(), 9);
});
