// Compares the analyses of the tiles (web/js/eeglab/measures.js) with the PC code (eeg-lab/eeglab/apps/*.py),
// run on fake sessions by tools/reference_eeglab_apps.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FREQUENT, GO_LETTERS, NOGO, RARE, Random, analyseMeditation, calibrateLed, chooseFrequency, goNogoStatistics,
  judgeGoNogo, ledAlphaValue, ledLevel, ledSsvepValue, ledSummary, makeGoNogoSequence, makeOddballSequence,
  measurePosition, p300Analysis,
} from "../web/js/eeglab/measures.js";

const ref = JSON.parse(readFileSync(new URL("./references/eeglab_apps.json", import.meta.url), "utf-8"));
const FS = ref.fs;

/** base64 of Int16 (samples × channels) → one Float64Array per channel */
function decode(b64, n, channels) {
  const bytes = Uint8Array.from(Buffer.from(b64, "base64"));
  const v = new Int16Array(bytes.buffer);
  assert.equal(v.length, n * channels);
  return Array.from({ length: channels }, (_, c) => Float64Array.from({ length: n }, (_, i) => v[i * channels + c]));
}

const times = (n) => Float64Array.from({ length: n }, (_, i) => ref.t0 + i / FS);

/** Numbers equal within the relative tolerance (null with null, strings and booleans identical). */
function close(a, b, text, tolerance = 1e-9) {
  if (b === null || b === undefined) {
    assert.ok(a === null || a === undefined, `${text}: expected null, got ${a}`);
    return;
  }
  if (typeof b !== "number") {
    assert.deepEqual(a, b, text);
    return;
  }
  assert.equal(typeof a, "number", `${text}: expected ${b}, got ${a}`);
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(Math.abs(b), 1e-12) || Math.abs(a - b) < 1e-12,
    `${text}: ${a} instead of ${b}`);
}

function closeObjects(a, b, text, tolerance = 1e-9) {
  for (const k of Object.keys(b)) close(a?.[k], b[k], `${text}.${k}`, tolerance);
}

test("Headband test: the measures of 6 snaps and 15 pairs are equal to the PC", () => {
  const h = ref.headband;
  const X = decode(h.data, h.n, h.channels);
  const T = times(h.n);
  const states = new Set();
  for (const r of h.results) {
    const x = r.channels.length === 1 ? X[r.channels[0]] : X[r.channels[0]].map((v, i) => v - X[r.channels[1]][i]);
    const m = measurePosition(T, x, FS, h.phases, h.beeps);
    for (const k of ["stato", "motivo", "ronzio", "muscoli_riposo", "ampiezza", "alfa", "picco_hz", "ciglia", "muscoli"]) {
      close(m[k], r[k], `${r.name} ${k}`);
    }
    states.add(r.stato);
  }
  assert.ok(states.size >= 3, "the test case contains green, yellow and red channels");
});

test("Meditation: minutes, thirds, muscles, distractions, dominant rhythm and band series equal to the PC", () => {
  const m = ref.meditation;
  const [x] = decode(m.data, m.n, 1);
  const d = analyseMeditation({ T: times(m.n), x, start: m.start, end: m.end, distractions: m.distractions, fs: FS });
  const r = m.results;
  close(d.duration_s, r.durata_s, "duration");
  closeObjects(d.first, r.primo_terzo, "first third");
  closeObjects(d.last, r.ultimo_terzo, "last third");
  assert.equal(d.minutes.length, r.minuti.length);
  d.minutes.forEach((row, i) => closeObjects(row, r.minuti[i], `minute ${i + 1}`));
  assert.deepEqual(Object.keys(d.minutes[0]), Object.keys(r.minuti[0]), "columns of minuti.csv");
  assert.deepEqual(d.tense_minutes, r.minuti_con_muscoli_tesi);
  close(d.correlation, r.somiglianza_beta_muscoli, "beta/muscles correlation");
  closeObjects(d.before_after, r.attorno_distrazioni, "around the distractions");
  close(d.peak_hz, r.ritmo_dominante_hz, "dominant rhythm");
  const { header, rows } = m.band_series;
  assert.deepEqual(["tempo_s", ...Object.keys(d.series)], header, "columns of serie_bande.csv");
  assert.equal(d.times.length, rows.length);
  rows.forEach((row, i) => {
    close(d.times[i] - ref.t0, row[0], `time ${i}`, 1e-4);
    header.slice(1).forEach((k, j) => close(d.series[k][i], row[j + 1], `${k}[${i}]`));
  });
  const summary = `${m.distractions.length} distractions; alpha ${(100 * d.first.alfa).toFixed(0)}%→${(100 * d.last.alfa).toFixed(0)}%`;
  assert.equal(summary, m.summary);
});

test("LED: alpha and flashing-light values, flash frequency, calibration and summary equal to the PC", () => {
  const l = ref.led;
  const [x] = decode(l.data, l.n, 1);
  for (const v of l.alpha) close(ledAlphaValue(x.subarray(v.start, v.start + 2 * FS)), v.value, `alpha from ${v.start}`);
  for (const v of l.ssvep) {
    close(ledSsvepValue(x.subarray(v.start, v.start + 2 * FS), v.frequency), v.value, `ssvep ${v.frequency} Hz from ${v.start}`);
  }
  for (const [refresh, f] of Object.entries(l.frequencies)) close(chooseFrequency(Number(refresh)), f, `refresh ${refresh}`, 1e-12);
  for (const [k, s] of l.sessions.entries()) {
    const starts = {};
    for (const name of ["cal_aperti", "cal_chiusi"]) starts[name] = s.phases.filter(([n]) => n === name).map(([, a]) => a);
    const calibrationSeries = s.series.filter(([, , , , , phase]) => phase !== "uso");
    const c = calibrateLed(calibrationSeries, "cal_aperti", "cal_chiusi", starts, 3.0);
    closeObjects(c, s.calibration, `session ${k} calibration`);
    let on = false;
    for (const [i, [, , smooth, level, wasOn, phase]] of s.series.entries()) {
      if (phase !== "uso") continue;
      const r = ledLevel(smooth, c, on);
      close(r.level, level, `session ${k} level ${i}`);
      assert.equal(r.on, wasOn, `session ${k} on ${i}`);
      on = r.on;
    }
    closeObjects(ledSummary(s.series, 250), {
      percentuale_acceso: s.results.percentuale_acceso, accensioni: s.results.accensioni,
      durata_media_acceso_s: s.results.durata_media_acceso_s,
      secondi_alla_prima_accensione: s.results.secondi_alla_prima_accensione,
    }, `session ${k} summary`);
  }
});

test("Go/NoGo: outcomes and statistics equal to the PC; sequences with the same rules", () => {
  const g = ref.gonogo;
  for (const [i, p] of g.trials.entries()) assert.equal(judgeGoNogo(p), p.outcome, `trial ${i + 1}`);
  const s = goNogoStatistics(g.trials);
  const r = g.results;
  for (const k of ["lettere", "rt_medio_ms", "rt_mediano_ms", "variabilita_ms", "coefficiente_variazione", "omissioni",
    "omissioni_pct", "commissioni", "commissioni_pct", "anticipate"]) close(s[k], r[k], k);
  closeObjects(s.prima_meta, r.prima_meta, "first half");
  closeObjects(s.seconda_meta, r.seconda_meta, "second half");
  for (let seed = 1; seed <= 30; seed++) {
    const q = makeGoNogoSequence(120, 40, new Random(seed));
    assert.equal(q.length, 160);
    assert.equal(q.filter((p) => p.kind === "nogo").length, 40);
    assert.ok(q.slice(0, 3).every((p) => p.kind === "go"));
    q.forEach((p, i) => {
      assert.equal(p.letter === NOGO, p.kind === "nogo");
      if (p.kind === "go") assert.ok(GO_LETTERS.includes(p.letter));
      if (i > 0 && p.kind === "go") assert.notEqual(p.letter, q[i - 1].letter, "never the same go letter twice in a row");
      if (i > 1) assert.ok(!(p.kind === "nogo" && q[i - 1].kind === "nogo" && q[i - 2].kind === "nogo"), "never 3 X in a row");
    });
  }
});

test("Oddball: P300, latency, t test, valid trials and means equal to the PC; sequences with the same rules", () => {
  const o = ref.oddball;
  const [x] = decode(o.data, o.n, 1);
  const r = p300Analysis({ T: times(o.n), x, tones: o.tones, fs: FS });
  assert.equal(r.error, undefined);
  const p = o.results;
  close(r.p300, p.p300_differenza_250_500ms, "difference 250-500 ms");
  close(r.latency_ms, p.latenza_picco_rari_ms, "latency");
  close(r.p, p.p_valore, "p", 1e-6);
  assert.equal(r.n_rare, p.prove_valide_rari);
  assert.equal(r.n_frequent, p.prove_valide_frequenti);
  assert.equal(r.axis.length, o.means.rows.length);
  o.means.rows.forEach(([ms, mr, mf, diff], j) => {
    close(r.axis[j] * 1000, ms, `ms ${j}`, 1e-3);
    close(r.rare.mean[j], mr, `rare mean ${j}`);
    close(r.frequent.mean[j], mf, `frequent mean ${j}`);
    close(r.difference[j], diff, `difference ${j}`);
  });
  assert.equal(r.trials.length, o.trials.rows.length);
  o.trials.rows.forEach(([kind, time, valid, amplitude], j) => {
    const q = r.trials[j];
    assert.equal(q.kind, kind);
    close(q.time - ref.t0, time, `time of trial ${j}`, 1e-5);
    assert.equal(q.valid, valid, `trial ${j} valid`);
    assert.ok(Math.abs(q.amplitude - amplitude) <= 6e-4, `amplitude of trial ${j}: ${q.amplitude} instead of ${amplitude}`);
  });
  assert.ok(o.trials.rows.some(([, , valid]) => !valid), "the test case contains rejected trials");
  for (const n of [90, 250, 400]) {
    for (let seed = 1; seed <= 20; seed++) {
      const s = makeOddballSequence(n, new Random(seed));
      assert.equal(s.length, n);
      assert.equal(s.filter((v) => v === RARE).length, Math.round(n * 0.2));
      assert.ok(s.slice(0, 5).every((v) => v === FREQUENT));
      let afterRare = Infinity;
      for (const v of s) {
        if (v === RARE) {
          assert.ok(afterRare >= 2, "at least 2 frequent between two rare");
          afterRare = 0;
        } else afterRare += 1;
      }
    }
  }
});
