// Bluetooth protocol of the NPG Lite with the "Chords BLE" firmware.
// Taken from Chords-Python (chordspy/chords_ble.py): the PC uses the same one.
//
// Every notification of the data characteristic carries 10 samples. Every sample is:
//   1 byte  counter (0-255: grows by 1 at every sample, then starts again from 0)
//   2 bytes per channel, signed big-endian (values of the 12-bit ADC, in counts)
// With 6 channels: 13 bytes per sample, 130 bytes per notification, 50 notifications per second.
// Lost samples show up as jumps of the counter.

export const SERVICE = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
export const DATA_CHARACTERISTIC = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
export const COMMAND_CHARACTERISTIC = "0000ff01-0000-1000-8000-00805f9b34fb";
export const NAME_PREFIXES = ["NPG", "npg"];
export const START_COMMAND = "START";
export const SAMPLE_RATE = 500; // samples per second per channel (fixed in the firmware)
export const SAMPLES_PER_PACKET = 10;

/** Bytes taken by one sample with nChannels channels. */
export function bytesPerSample(nChannels) {
  return 1 + 2 * nChannels;
}

/** Channels from the board name ("NPG-Lite-6CH:…" → 6), or null if the name does not say. */
export function channelsFromName(name) {
  if (!name) return null;
  const n = name.toUpperCase();
  if (n.includes("6CH")) return 6;
  if (n.includes("3CH")) return 3;
  return null;
}

/** Channels deduced from the length of a packet (130 or 13 → 6; 70 or 7 → 3), or null. */
export function channelsFromLength(length) {
  for (const n of [6, 3]) {
    const b = bytesPerSample(n);
    if (length === b * SAMPLES_PER_PACKET || length === b) return n;
  }
  return null;
}

/**
 * Reads the samples of a packet.
 * @param {Uint8Array} bytes
 * @param {number} nChannels
 * @returns {{counters: Uint8Array, values: Int16Array[]} | null} values[c][i] = channel c of sample i;
 *          null if the length is not a multiple of one sample.
 */
export function decode(bytes, nChannels) {
  const b = bytesPerSample(nChannels);
  if (bytes.length === 0 || bytes.length % b !== 0) return null;
  const n = bytes.length / b;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const counters = new Uint8Array(n);
  const values = Array.from({ length: nChannels }, () => new Int16Array(n));
  for (let i = 0; i < n; i++) {
    const base = i * b;
    counters[i] = bytes[base];
    for (let c = 0; c < nChannels; c++) values[c][i] = view.getInt16(base + 1 + 2 * c, false);
  }
  return { counters, values };
}

/**
 * Receives the packets one after another, "unrolls" the counter (0-255 → 0, 1, 2, … without end),
 * counts the lost samples and measures how many samples per second arrive.
 *
 * For every valid packet it calls onBlock({indices, values, time, lost}):
 *   indices[i] = number of the sample from the start (0 = first received; time in s = index / 500),
 *   values[c][i] = ADC counts, time = arrival ms, lost = samples missing before this block.
 * For every gap it calls onGap({lost, index, time}).
 */
export class Receiver {
  constructor({ nChannels = null, rate = SAMPLE_RATE } = {}) {
    this.initialChannels = nChannels;
    this.rate = rate;
    this.onBlock = null;
    this.onGap = null;
    this.reset();
  }

  reset() {
    this.nChannels = this.initialChannels;
    this.absoluteIndex = null; // unrolled counter of the last sample kept
    this.zeroIndex = null; // unrolled counter of the first sample
    this.lastArrival = null;
    this.firstArrival = null;
    this.samples = 0;
    this.lost = 0;
    this.packets = 0;
    this.odd = 0; // packets with a wrong length
    this.duplicates = 0; // samples with the same counter as the previous one (discarded)
    this.arrivals = []; // [time ms, samples] to measure the rate
  }

  /**
   * @param {Uint8Array} bytes  the bytes of one notification
   * @param {number} time       arrival ms (performance.now())
   */
  packet(bytes, time) {
    if (this.nChannels == null) this.nChannels = channelsFromLength(bytes.length);
    const data = this.nChannels ? decode(bytes, this.nChannels) : null;
    if (!data) {
      this.odd++;
      return null;
    }
    const n = data.counters.length;
    const kept = [];
    const indices = [];
    let lostHere = 0;

    for (let i = 0; i < n; i++) {
      const counter = data.counters[i];
      let absolute;
      if (this.absoluteIndex === null) {
        absolute = counter;
        this.zeroIndex = counter;
      } else {
        let jump = (counter - (this.absoluteIndex % 256) + 256) % 256;
        if (i === 0 && this.lastArrival !== null) {
          // After a long pause (> 0.4 s) the counter may have gone round several times:
          // the number of turns that matches the elapsed time is chosen.
          const elapsed = ((time - this.lastArrival) / 1000) * this.rate;
          if (elapsed > 200) {
            const expected = elapsed - (n - 1);
            const turns = Math.max(0, Math.round((expected - jump) / 256));
            jump += 256 * turns;
          }
        }
        if (jump === 0) {
          this.duplicates++;
          continue;
        }
        if (jump > 1) {
          const missing = jump - 1;
          lostHere += missing;
          this.lost += missing;
          if (this.onGap) {
            this.onGap({ lost: missing, index: this.absoluteIndex + 1 - this.zeroIndex, time });
          }
        }
        absolute = this.absoluteIndex + jump;
      }
      this.absoluteIndex = absolute;
      kept.push(i);
      indices.push(absolute - this.zeroIndex);
    }

    this.packets++;
    this.samples += kept.length;
    if (this.firstArrival === null) this.firstArrival = time;
    this.lastArrival = time;
    this.arrivals.push([time, kept.length]);
    while (this.arrivals.length > 2 && this.arrivals[0][0] < time - 10000) this.arrivals.shift();

    const values = data.values.map((channel) =>
      kept.length === n ? channel : Int16Array.from(kept, (i) => channel[i])
    );
    const block = { indices, values, time, lost: lostHere };
    if (this.onBlock) this.onBlock(block);
    return block;
  }

  /** Samples per second arrived in the last `windowMs` ms (null if there is not yet 1 s of data). */
  measuredRate(windowMs = 5000) {
    if (this.arrivals.length < 2) return null;
    const end = this.arrivals[this.arrivals.length - 1][0];
    let k = this.arrivals.length - 1;
    while (k > 0 && this.arrivals[k - 1][0] >= end - windowMs) k--;
    const start = this.arrivals[k][0];
    if (end - start < 1000) return null;
    let sum = 0;
    for (let j = k + 1; j < this.arrivals.length; j++) sum += this.arrivals[j][1];
    return sum / ((end - start) / 1000);
  }

  /** Summary for the page. */
  status(now) {
    const total = this.samples + this.lost;
    return {
      nChannels: this.nChannels,
      samples: this.samples,
      lost: this.lost,
      lostPercent: total ? (100 * this.lost) / total : 0,
      rate: this.measuredRate(),
      packets: this.packets,
      odd: this.odd,
      duplicates: this.duplicates,
      seconds: this.firstArrival === null ? 0 : (now - this.firstArrival) / 1000,
      msSinceLast: this.lastArrival === null ? null : now - this.lastArrival,
    };
  }
}
