// Compares the calculations of the "My EEG Lab" tiles (web/js/eeglab/analysis.js) with those of the PC
// (eeg-lab/eeglab/analysis.py), saved by tools/reference_eeglab.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alphaPeak, bandPowers, muscleIndex, psd, quality } from "../web/js/eeglab/analysis.js";

const ref = JSON.parse(readFileSync(new URL("./references/eeglab_quality.json", import.meta.url), "utf-8"));
const signals = JSON.parse(readFileSync(new URL("./references/signals.json", import.meta.url), "utf-8"));

function stretch(v) {
  if (ref.built[v.signal]) return Float64Array.from(ref.built[v.signal]);
  return Float64Array.from(signals[v.signal].slice(v.start, v.start + v.n), (row) => row[v.channel]);
}

const close = (a, b, rel, text) =>
  assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-12), `${text}: ${a} instead of ${b}`);

test("Traffic light (analysis.quality): same colour, same reason and same numbers as the PC", () => {
  let n = 0;
  for (const v of ref.entries) {
    const q = quality(stretch(v));
    const expected = v.quality;
    const where = `${v.signal} channel ${v.channel + 1} from ${v.start}`;
    assert.equal(q.stato, expected.stato, where);
    assert.equal(q.motivo, expected.motivo, where);
    assert.equal(q.consiglio, expected.consiglio, where);
    for (const k of ["deviazione", "frazione_estremi", "ampiezza_eeg", "ampiezza_50hz", "rapporto_50hz", "rapporto_muscoli"]) {
      const decimals = k === "frazione_estremi" ? 4 : k.startsWith("rapporto") ? 3 : 2;
      if (k in expected) assert.ok(Math.abs(q[k] - expected[k]) <= 1.01 * 10 ** -decimals,
        `${where} ${k}: ${q[k]} instead of ${expected[k]}`);
    }
    n++;
  }
  console.log(`  Traffic light: ${n} stretches, all equal to the PC`);
});

test("Welch spectrum, bands, alpha peak and muscle index equal to scipy", () => {
  let error = 0;
  for (const v of ref.entries) {
    if (!v.f) continue;
    const s = psd(stretch(v), ref.fs, 2.0, 70);
    assert.equal(s.f.length, v.f.length, "number of frequencies");
    for (let k = 0; k < v.f.length; k++) {
      assert.equal(s.f[k], v.f[k]);
      const e = Math.abs(s.P[k] - v.P[k]) / Math.max(Math.abs(v.P[k]), 1e-6);
      error = Math.max(error, e);
    }
    const whole = psd(stretch(v), ref.fs, 2.0);
    const { relative } = bandPowers(whole);
    for (const name of Object.keys(v.bands)) close(relative[name], v.bands[name], 1e-9, `band ${name}`);
    assert.equal(alphaPeak(whole), v.alpha_peak);
    close(muscleIndex(whole), v.muscles, 1e-9, "muscles");
  }
  assert.ok(error < 1e-9, `maximum relative error ${error}`);
  console.log(`  Spectrum: maximum relative error ${error.toExponential(1)}`);
});
