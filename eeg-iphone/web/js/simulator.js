// Fake board: sends real 130-byte packets (same format as the NPG Lite), so all the rest of the
// interface (decoding included) can be tried without the board.
// It has the same shape as the real connections (see connection.js).

import { SAMPLE_RATE, SAMPLES_PER_PACKET, bytesPerSample } from "./board.js";
import { tr } from "./lang.js";

/**
 * Builds a packet in the board format.
 * @param {number} counter      counter of the first sample (then +1 per sample, modulo 256)
 * @param {number[][]} samples  samples[i][c] = value of channel c in sample i
 */
export function makePacket(counter, samples) {
  const nChannels = samples[0].length;
  const b = bytesPerSample(nChannels);
  const bytes = new Uint8Array(b * samples.length);
  const view = new DataView(bytes.buffer);
  samples.forEach((values, i) => {
    bytes[i * b] = (counter + i) % 256;
    values.forEach((v, c) => view.setInt16(i * b + 1 + 2 * c, v, false));
  });
  return bytes;
}

function gaussian() {
  // Box-Muller
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * Fake signal: 6 channels (1-3 forehead with blinks, 4-6 back of the head with stronger alpha),
 * centred at about 1300 counts, 50 Hz hum, noise. Alpha rises and falls every 20 s
 * (like eyes closed / open).
 */
export class Simulator {
  constructor({ nChannels = 6, losses = 0 } = {}) {
    this.nChannels = nChannels;
    this.losses = losses; // probability of losing a packet (to test the count)
    this.name = `Simulator-${nChannels}CH`;
    this.onPacket = () => {};
    this.onStatus = () => {};
    this.onDisconnected = () => {};
    this._timer = null;
  }

  async connect() {
    this.onStatus(tr("Simulator started", "Simulatore avviato"));
    this._start = performance.now();
    this._generated = 0;
    this._slow = new Float64Array(this.nChannels); // slow drift
    this._blink = -1;
    this._nextBlink = 2;
    this._timer = setInterval(() => this._generate(), 20);
  }

  async disconnect() {
    clearInterval(this._timer);
    this._timer = null;
    this.onDisconnected(null);
  }

  _value(c, t) {
    const back = c >= 3;
    const eyesClosed = Math.floor(t / 20) % 2 === 1;
    const alphaAmp = (back ? 9 : 3) * (eyesClosed ? 2.2 : 1) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 0.3 * t + c));
    const alpha = alphaAmp * Math.sin(2 * Math.PI * (10 + 0.3 * Math.sin(0.5 * t)) * t);
    const hum = 25 * Math.sin(2 * Math.PI * 50 * t + 0.4 * c);
    this._slow[c] += 0.2 * gaussian() - 0.002 * this._slow[c];
    let blink = 0;
    if (!back) {
      const dt = t - this._blink;
      if (dt >= 0 && dt < 0.3) blink = (c === 1 ? 140 : 100) * Math.sin((Math.PI * dt) / 0.3);
    }
    const v = 1300 + 40 * c + alpha + hum + this._slow[c] + 4 * gaussian() + blink;
    return Math.max(0, Math.min(4095, Math.round(v)));
  }

  _generate() {
    const now = performance.now();
    const due = Math.floor(((now - this._start) / 1000) * SAMPLE_RATE);
    while (due - this._generated >= SAMPLES_PER_PACKET) {
      const samples = [];
      for (let i = 0; i < SAMPLES_PER_PACKET; i++) {
        const t = (this._generated + i) / SAMPLE_RATE;
        if (t >= this._nextBlink) {
          this._blink = t;
          this._nextBlink = t + 3 + 3 * Math.random();
        }
        const row = [];
        for (let c = 0; c < this.nChannels; c++) row.push(this._value(c, t));
        samples.push(row);
      }
      const packet = makePacket(this._generated % 256, samples);
      this._generated += SAMPLES_PER_PACKET;
      if (Math.random() >= this.losses) this.onPacket(packet, now);
    }
  }
}
