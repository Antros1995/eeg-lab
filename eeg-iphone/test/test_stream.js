// Locking the sample times to the phone clock (web/js/eeglab/stream.js): with a board running at 501 samples
// per second instead of 500 and the variable Bluetooth delays, the sample times must not drift away from the
// phone clock as the minutes go by (the Oddball P300 needs it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Stream } from "../web/js/eeglab/stream.js";

function run(trueRate, minutes, seed = 1) {
  let a = seed;
  const random = () => ((a = (a * 1103515245 + 12345) % 2147483648) / 2147483648);
  const hub = { nChannels: 1, addListener() {}, removeListener() {} };
  const stream = new Stream(hub, 30);
  const errors = []; // assigned time − true moment (phone clock) when the board measured the sample
  const start = 1000; // s, phone clock
  const blocks = Math.round((minutes * 60 * trueRate) / 10);
  for (let k = 0; k < blocks; k++) {
    const indices = Array.from({ length: 10 }, (_, i) => 10 * k + i);
    const truth = (i) => start + i / trueRate;
    const delay = 0.015 + 0.03 * random() ** 3; // Bluetooth: 15 ms plus a tail of variable delays
    let lastT = null;
    stream.addListener((T) => (lastT = T));
    stream.receive({ indices, values: [new Float64Array(10)], time: (truth(indices[9]) + delay) * 1000, lost: 0 });
    stream.listeners.clear();
    if (k % 50 === 0) errors.push([truth(indices[9]) - start, lastT[9] - truth(indices[9])]);
  }
  return errors;
}

test("the sample times follow the phone clock even if the board runs at 501/s", () => {
  for (const rate of [500, 501, 499.5]) {
    const errors = run(rate, 8);
    const later = errors.filter(([t]) => t > 40).map(([, e]) => e);
    const min = Math.min(...later);
    const max = Math.max(...later);
    // almost constant delay (mean Bluetooth latency + tracking of the drift), no growing drift
    assert.ok(max - min < 0.012, `${rate}/s: the error varies by ${((max - min) * 1000).toFixed(1)} ms`);
    assert.ok(Math.abs(max) < 0.06, `${rate}/s: error ${(max * 1000).toFixed(1)} ms`);
    // without correction, at 501/s the error would be almost 1 second after 8 minutes
    console.log(`${rate}/s: error between ${(min * 1000).toFixed(1)} and ${(max * 1000).toFixed(1)} ms after the first minute`);
  }
});
