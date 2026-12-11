// Compares the other analysis functions of the tiles (web/js/eeglab/analysis.js) with the PC code
// (eeg-lab/eeglab/analysis.py), saved by tools/reference_eeglab_functions.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bandSeries, correlation, epochs, filtered, frequencySnr, meanPsd, psd, rejectArtifacts, ttestWelch,
} from "../web/js/eeglab/analysis.js";

const ref = JSON.parse(readFileSync(new URL("./references/eeglab_functions.json", import.meta.url), "utf-8"));
const signals = JSON.parse(readFileSync(new URL("./references/signals.json", import.meta.url), "utf-8"));
const channel = (name, c, from, to) => Float64Array.from(signals[name].slice(from, to), (r) => r[c]);

function equal(a, b, tolerance, text) {
  assert.equal(a.length, b.length, `${text}: length`);
  let worst = 0;
  let scale = 0;
  for (let i = 0; i < b.length; i++) scale = Math.max(scale, Math.abs(b[i]));
  for (let i = 0; i < b.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  assert.ok(worst <= tolerance * Math.max(scale, 1e-12), `${text}: difference ${worst} (scale ${scale})`);
  return worst / Math.max(scale, 1e-12);
}

test("filtered (50/100 Hz notch with filtfilt + band-pass with sosfiltfilt) equal to the PC", () => {
  let max = 0;
  for (const v of ref.filters) {
    const x = channel(v.signal, v.channel, 0, v.n);
    const y = v.band ? filtered(x, ref.fs, v.band[0], v.band[1]) : filtered(x, ref.fs, null, null);
    max = Math.max(max, equal(y, v.y, 1e-9, `${v.signal} ch${v.channel + 1} ${v.band ?? "notch"}`));
  }
  console.log(`  filters: ${ref.filters.length} cases, maximum relative error ${max.toExponential(1)}`);
});

test("mean_psd and band_series equal to the PC", () => {
  const segs = ref.mean_psd.stretches.map(([a, b]) => channel("meditation", 0, a, b));
  const s = meanPsd(segs, ref.fs);
  equal(s.P.slice(0, ref.mean_psd.P.length), ref.mean_psd.P, 1e-9, "mean_psd");
  for (const [c, expected] of Object.entries(ref.band_series)) {
    const x = channel("meditation", Number(c), 0, signals.meditation.length);
    const T = Float64Array.from(x, (_, i) => i / ref.fs + 100.0);
    const { times, series } = bandSeries(T, x, ref.fs, 10.0, 5.0);
    equal(times, expected.times, 1e-12, "times");
    for (const k of ["delta", "theta", "alfa", "beta", "muscoli"]) equal(series[k], expected[k], 1e-9, `series ${k}`);
  }
});

test("frequency_snr (SSVEP) equal to the PC", () => {
  for (const v of ref.ssvep) {
    const s = psd(Float64Array.from(v.x), ref.fs, 2.0);
    for (const [f0, k] of [[15, "snr15"], [30, "snr30"], [7.5, "snr7"]]) {
      const r = frequencySnr(s, f0);
      assert.ok(Math.abs(r - v[k]) <= 1e-9 * Math.abs(v[k]), `${k} amplitude ${v.amplitude}: ${r} instead of ${v[k]}`);
    }
  }
});

test("epochs (with a gap in the data) and artefact rejection equal to the PC", () => {
  const e = ref.epochs;
  const y = Float64Array.from(e.y);
  const T = Float64Array.from(y, (_, i) => i / ref.fs + e.start_T + (i >= e.gap_from ? e.gap : 0));
  const { axis, ep, kept } = epochs(T, y, e.events, ref.fs, 0.2, 0.8);
  equal(axis, e.axis, 1e-12, "axis");
  assert.deepEqual(kept, e.kept);
  ep.forEach((x, k) => equal(x, e.ep[k], 1e-9, `epoch ${k}`));
  assert.deepEqual(rejectArtifacts(ep), e.ok);
  console.log(`  epochs: ${kept.length} kept, ${e.ok.filter((v) => !v).length} rejected for artefacts`);
});

test("Welch t test (scipy.stats.ttest_ind) and correlation equal to the PC", () => {
  for (const v of ref.ttest) {
    const r = ttestWelch(v.a, v.b);
    assert.ok(Math.abs(r.statistic - v.t) <= 1e-9 * Math.abs(v.t), `t: ${r.statistic} instead of ${v.t}`);
    assert.ok(Math.abs(r.pvalue - v.p) <= 1e-8 * Math.max(v.p, 1e-12), `p: ${r.pvalue} instead of ${v.p}`);
  }
  const c = ref.correlation;
  assert.ok(Math.abs(correlation(c.a, c.b) - c.r) < 1e-12);
});
