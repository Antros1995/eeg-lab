// Compares the JavaScript logic of the Chords apps (web/js/chords/logic.js) with the results of the ORIGINAL
// Python code, saved by tools/reference_chords.py in test/references/*.json.
// The samples are given in the same order and at the same moments (packets of 10 every 20 ms).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  BeetleLogic, EcgLogic, EmgLogic, EogLogic, FftLogic, GuiLogic, KeystrokeLogic, MorseLogic, TugOfWarLogic,
  CsvRecorder, readCsv,
} from "../web/js/chords/logic.js";

const load = (name) => JSON.parse(readFileSync(new URL(`./references/${name}.json`, import.meta.url), "utf8"));
const SIGNALS = load("signals");
const arrival = (i) => ((Math.floor(i / 10) + 1) * 10) / 500;

/** Maximum error between two vectors, relative to the largest value of the reference. */
function error(js, py) {
  assert.equal(js.length, py.length, "different lengths");
  let scale = 1;
  for (const v of py) scale = Math.max(scale, Math.abs(v));
  let worst = 0;
  for (let i = 0; i < py.length; i++) worst = Math.max(worst, Math.abs(js[i] - py[i]));
  return worst / scale;
}

function equal(js, py, tolerance, what) {
  const e = error(Array.from(js), py);
  assert.ok(e <= tolerance, `${what}: relative error ${e.toExponential(2)} > ${tolerance}`);
  return e;
}

/** Repeats the timer rounds of the Python app: at every round k it takes taken[k] samples. */
function* rounds(ref, signal) {
  let read = 0;
  for (let k = 0; k < ref.taken.length; k++) {
    const n = ref.taken[k];
    const samples = signal.slice(read, read + n);
    read += n;
    yield { k, samples, now: (ref.start || 0) + k * ref.period };
  }
}

test("GUI Visualization: the last 2000 samples of every channel, like gui.py", () => {
  const ref = load("gui");
  const app = new GuiLogic(6);
  let checks = 0;
  for (const { k, samples } of rounds(ref, SIGNALS[ref.signal])) {
    if (samples.length) app.update(samples);
    if (ref.checks[k]) {
      ref.checks[k].forEach((py, ch) => equal(app.data(ch), py, 0, `round ${k} channel ${ch + 1}`));
      checks++;
    }
  }
  assert.ok(checks >= 2);
});

test("EEG with FFT: filters, smoothed FFT and 5 relative bands equal to ffteeg.py", () => {
  const ref = load("fft");
  const app = new FftLogic(6);
  let bars = [0, 0, 0, 0, 0];
  let worst = 0;
  let comparisons = 0;
  for (const { k, samples } of rounds(ref, SIGNALS[ref.signal])) {
    if (!samples.length) continue;
    const { fft, bands } = app.update(samples);
    if (bands) bars = bands;
    worst = Math.max(worst, equal(bars, ref.bars[k], 1e-9, `bands at round ${k}`));
    comparisons++;
    const c = ref.checks[k];
    if (c) {
      c.eeg.forEach((py, ch) => equal(app.displayData(ch), py, 1e-9, `EEG channel ${ch + 1} round ${k}`));
      c.fft.forEach((py, ch) => equal(fft[ch], py, 1e-9, `FFT channel ${ch + 1} round ${k}`));
    }
  }
  assert.ok(comparisons > 1000, `only ${comparisons} comparisons`);
  console.log(`  FFT: ${comparisons} rounds compared, maximum error on the bands ${worst.toExponential(1)}`);
});

test("EOG with Blinks: same filtered signal and same blinks as eog.py", () => {
  const ref = load("eog");
  const app = new EogLogic(0);
  let blinks = 0;
  for (const { k, samples, now } of rounds(ref, SIGNALS[ref.signal])) {
    if (!samples.length) continue;
    app.update(samples, now);
    const [howMany, indices] = ref.peaks[k];
    assert.equal(app.peaks.length, howMany, `number of peaks at round ${k}`);
    assert.deepEqual([...new Set(app.peaks.map((p) => p[0]))].sort((a, b) => a - b), indices, `peaks at round ${k}`);
    blinks = Math.max(blinks, indices.length);
    const c = ref.checks[k];
    if (c) {
      equal(app.filtered, c.filtered, 1e-9, `filtered at round ${k}`);
      equal(app.blinks, c.blinks, 0, `blinks at round ${k}`);
    }
  }
  assert.ok(blinks > 0, "no blink found: the test proves nothing");
});

test("EMG with Envelope: 70 Hz high-pass and envelope equal to emgenvelope.py", () => {
  const ref = load("emg");
  const app = new EmgLogic();
  let checks = 0;
  for (const { k, samples } of rounds(ref, SIGNALS[ref.signal])) {
    if (samples.length) app.update(samples);
    const c = ref.checks[k];
    if (c) {
      equal(app.filtered, c.filtered, 1e-9, `filtered at round ${k}`);
      equal(app.envelope, c.envelope, 1e-9, `envelope at round ${k}`);
      checks++;
    }
  }
  assert.equal(checks, 2);
});

test("ECG with Heart Rate: same beats (neurokit2) and same BPM label as heartbeat_ecg.py", () => {
  const ref = load("ecg");
  const app = new EcgLogic();
  let last = null;
  const labels = {};
  for (const { k, samples } of rounds(ref, SIGNALS[ref.signal])) {
    if (!samples.length) continue;
    app.update(samples);
    assert.deepEqual(app.peaks, ref.peaks[k], `beats at round ${k}`);
    if (app.label !== last) {
      labels[k] = app.label;
      last = app.label;
    }
    if (ref.checks[k]) equal(app.filtered, ref.checks[k].filtered, 1e-9, `filtered at round ${k}`);
  }
  assert.deepEqual(labels, ref.labels);
  assert.ok(Object.values(ref.labels).some((s) => /\d+ BPM/.test(s)), "no BPM computed");
  console.log(`  ECG: ${Object.values(labels).join(" → ")}`);
});

test("EOG Keystroke Emulator: the 'space' fires at the same moments as keystroke.py", () => {
  const ref = load("keystroke");
  const signal = SIGNALS[ref.signal];
  const presses = [];
  let i = 0;
  const app = new KeystrokeLogic((now) => presses.push([now, i + 1]));
  for (; i < signal.length; i++) {
    const now = arrival(i);
    if (i % 10 === 0) app.clock(now);
    app.sample(signal[i], now);
  }
  assert.deepEqual(presses, ref.presses);
});

test("Morse Decoder: same dots, dashes, letters and deletions as morse_decoder.py", () => {
  const ref = load("morse");
  const signal = SIGNALS[ref.signal];
  const events = [];
  let nowMs = 0;
  const app = new MorseLogic((kind, text) => events.push([nowMs, kind, text]));
  for (let p = 0; p * 10 < signal.length; p++) {
    nowMs = Math.trunc(arrival(p * 10) * 1000);
    app.packet(signal.slice(p * 10, p * 10 + 10), nowMs);
  }
  const expected = ref.events.filter((e) => e[2] !== "Stream disconnected!");
  assert.deepEqual(events, expected);
  assert.equal(app.word, ref.word);
  console.log(`  Morse: decoded word "${app.word}" (the same as the PC)`);
});

test("EEG Beetle Game: same threshold, same focus and same beetle moves as beetle.py", () => {
  const ref = load("beetle");
  const app = new BeetleLogic();
  const [calibrationEnd] = ref.phases.calibration;
  const [gameStart, tStart] = ref.phases.game;
  const calibration = ref.traces.slice(0, calibrationEnd).filter(([, v]) => v !== null).map(([, v]) => app.filter(v));
  equal([app.calibrate(calibration)], [ref.threshold], 1e-12, "threshold");
  app.start(tStart);
  const moves = [];
  for (const [t, v] of ref.traces.slice(gameStart)) {
    app.tick(v, t);
    const move = [Math.round(t * 1e6) / 1e6, `Beetle${app.sprite + 1}`, [app.x - 40, app.y - 40]];
    const previous = moves[moves.length - 1];
    if (!previous || previous[1] !== move[1] || previous[2][1] !== move[2][1]) moves.push(move);
  }
  equal(app.focusLevels, ref.focus, 1e-9, "focus");
  assert.deepEqual(moves, ref.beetle);
});

for (const [name, description] of [["game", "synthetic headband data"], ["game_win", "A wins"]]) {
  test(`EEG Tug of War (${description}): same beta/alpha force and same ball run as game.py`, () => {
    const ref = load(name);
    const signal = SIGNALS[ref.signal];
    const app = new TugOfWarLogic(...ref.screen);
    let paused = false;
    let done = null;
    let frames = 0;
    const frame = (t) => {
      if (done === t) return;
      done = t;
      if (!paused && app.frame()) paused = true;
    };
    for (const e of ref.events) {
      if (e[0] === "c") app.sample(signal[e[1]], arrival(e[1]));
      else if (e[0] === "v") {
        frame(e[1]);
        assert.equal(app.winner, e[2]);
      } else {
        frame(e[1]);
        equal([app.ball[0]], [e[2]], 1e-9, `ball at ${e[1]} s`);
        frames++;
      }
    }
    const x = ref.events.filter((e) => e[0] === "f").map((e) => e[2]);
    const winner = ref.events.find((e) => e[0] === "v");
    if (name === "game_win") assert.equal(winner?.[2], "PLAYER A WINS!", "in this test A must win");
    console.log(`  Tug of War (${description}): ${frames} frames, ball from ${x[0]} to ` +
      `${x[x.length - 1].toFixed(1)}${winner ? `, ${winner[2]} at ${winner[1].toFixed(1)} s` : ""}`);
  });
}

test("CSV recording: file byte-identical to the Chords one, and the CSV Plotter reads it back", () => {
  const ref = load("csv");
  const r = new CsvRecorder(6);
  for (const c of ref.samples) r.sample(c);
  assert.equal(r.text(), ref.text);
  const { columns, values } = readCsv(ref.text);
  assert.deepEqual(columns, ["Channel1", "Channel2", "Channel3", "Channel4", "Channel5", "Channel6"]);
  columns.forEach((c, i) => assert.deepEqual(values[c], ref.samples.map((row) => row[i])));

  // as the app writes it (one piece per second): the pieces put together give the same file
  const inPieces = new CsvRecorder(6);
  let file = inPieces.drain();
  ref.samples.forEach((c, i) => {
    inPieces.sample(c);
    if (i % 137 === 0) file += inPieces.drain();
  });
  file += inPieces.drain();
  assert.equal(file, ref.text);
  assert.equal(inPieces.drain(), "");
});
