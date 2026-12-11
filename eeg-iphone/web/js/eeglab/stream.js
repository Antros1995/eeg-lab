// The part of eeg-lab/eeglab/stream.py: receives the board blocks from the hub and keeps the last
// minutes of signal of all the channels, with the time of every sample.
// The time comes from the board counter (index / 500 Hz) locked to the phone clock: so the
// lost samples leave a gap in the times, as on the PC with LSL. The lock is updated slowly (moving
// average of "arrival − index/500" with a 10 s memory): if the board clock runs a little faster or slower
// than the phone one (for example 501 samples per second instead of 500), the times do not drift
// from the events (sounds, taps) as the minutes go by. It is what LSL does on the PC (proc_dejitter).

import { FS } from "./analysis.js";
import { tr } from "../lang.js";

export const SECONDS_WITHOUT_DATA = 2.0; // config.SECONDS_WITHOUT_DATA
export const LOCK_MEMORY_S = 10.0; // how quickly the lock follows the drift of the board clock

/** The clock shared by data and events (seconds). */
export const clock = () => performance.now() / 1000;

export class Stream {
  constructor(hub, secondsKept = 120) {
    this.hub = hub;
    this.fs = FS;
    this.capacity = Math.round(secondsKept * FS);
    this.nChannels = hub.nChannels || 6;
    this.T = new Float64Array(this.capacity);
    this.X = Array.from({ length: this.nChannels }, () => new Float64Array(this.capacity));
    this.written = 0; // samples received in all
    this.t0 = null; // clock of the sample with index 0
    this.lastIndex = null;
    this.lastArrival = null; // clock of the last block
    this.lost = 0;
    this.listeners = new Set();
    this._receive = (b) => this.receive(b);
    this.active = false;
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.hub.addListener(this._receive);
  }

  stop() {
    this.active = false;
    this.hub.removeListener(this._receive);
  }

  /** fn(T, X) for every block: T = Float64Array of the times, X[c] = Float64Array of the values of channel c. */
  addListener(fn) {
    this.listeners.add(fn);
  }

  removeListener(fn) {
    this.listeners.delete(fn);
  }

  receive({ indices, values, time, lost }) {
    const n = indices.length;
    if (!n) return;
    // the board reconnected (the counter starts again): the clock is locked again
    if (this.lastIndex !== null && indices[0] <= this.lastIndex) this.t0 = null;
    const offset = time / 1000 - indices[n - 1] / FS; // arrival of the last sample − index / 500
    if (this.t0 === null) this.t0 = offset;
    else {
      // exponential moving average: follows the slow drift and smooths the variable Bluetooth delays
      const step = Math.min(1, Math.max(0, indices[n - 1] - this.lastIndex) / FS / LOCK_MEMORY_S);
      this.t0 += step * (offset - this.t0);
    }
    this.lastIndex = indices[n - 1];
    this.lastArrival = clock();
    this.lost += lost || 0;
    const T = new Float64Array(n);
    for (let i = 0; i < n; i++) T[i] = this.t0 + indices[i] / FS;
    const X = [];
    for (let c = 0; c < this.nChannels; c++) X.push(Float64Array.from(values[c] || new Float64Array(n)));
    for (let i = 0; i < n; i++) {
      const k = (this.written + i) % this.capacity;
      this.T[k] = T[i];
      for (let c = 0; c < this.nChannels; c++) this.X[c][k] = X[c][i];
    }
    this.written += n;
    for (const fn of this.listeners) fn(T, X);
  }

  /** The last `seconds` of signal: {T, X: [channel] → Float64Array}. */
  last(seconds) {
    const n = Math.min(this.written, this.capacity, Math.round(seconds * this.fs));
    const T = new Float64Array(n);
    const X = Array.from({ length: this.nChannels }, () => new Float64Array(n));
    const start = this.written - n;
    for (let i = 0; i < n; i++) {
      const k = (start + i) % this.capacity;
      T[i] = this.T[k];
      for (let c = 0; c < this.nChannels; c++) X[c][i] = this.X[c][k];
    }
    return { T, X };
  }

  /** Samples per second measured over the last 5 s (null if not measurable yet). */
  measuredRate() {
    return this.hub.receiver?.measuredRate() ?? null;
  }

  dataInterrupted() {
    return this.lastArrival !== null && clock() - this.lastArrival > SECONDS_WITHOUT_DATA;
  }

  /** The description saved in info.json (the keys are part of the data format). */
  infoDict() {
    return {
      nome: this.hub.connection?.name ?? "?",
      canali: this.nChannels,
      freq_nominale: FS,
      collegamento: tr("Direct Bluetooth (EEG Lab app for iPhone)", "Bluetooth diretto (app EEG Lab per iPhone)"),
    };
  }
}
