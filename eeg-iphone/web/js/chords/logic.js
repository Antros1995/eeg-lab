// The computing part of the Chords-Python apps (chordspy/*.py, MIT, Upside Down Labs), rewritten in
// JavaScript line by line: same filters, same thresholds, same quirks. No drawing here: the
// windows are in app_*.js. The tests (test/test_chords_apps.js) compare every class with the results
// of the original Python code (tools/reference_chords.py).

import { FILTERS, SAMPLE_RATE } from "./coefficients.js";
import {
  std, filtfilt, IIRFilter, fftfreq, hanning, lfilter, linspace, mean, rfftMagnitude, ecgPeaksNeurokit,
  rfft, rfftfreq, simpson, welchBand,
} from "./dsp.js";

/** Queue of samples, like a pylsl.StreamInlet: the apps take the samples with pullChunk. */
export class Inlet {
  constructor() {
    this.queue = [];
  }

  push(sample) {
    this.queue.push(sample);
    if (this.queue.length > 60 * SAMPLE_RATE) this.queue.splice(0, this.queue.length - 60 * SAMPLE_RATE);
  }

  pullChunk(max) {
    return this.queue.splice(0, max);
  }

  pullSample() {
    return this.queue.length ? this.queue.shift() : null;
  }
}

// ------------------------------------------------------------------ GUI Visualization (gui.py)

export class GuiLogic {
  constructor(nChannels = 6, length = 2000) {
    this.nChannels = nChannels;
    this.length = length;
    this.rings = Array.from({ length: nChannels }, () => new Float64Array(length));
    this.write = 0;
  }

  /** Like update_plots(): every sample enters on the right and the rest scrolls to the left (np.roll). */
  update(samples) {
    for (const c of samples) {
      for (let ch = 0; ch < this.nChannels; ch++) this.rings[ch][this.write] = c[ch];
      this.write = (this.write + 1) % this.length;
    }
  }

  data(ch) {
    const a = this.rings[ch];
    const out = new Float64Array(this.length);
    out.set(a.subarray(this.write), 0);
    out.set(a.subarray(0, this.write), this.length - this.write);
    return out;
  }
}

// ------------------------------------------------------------------ EEG with FFT (ffteeg.py)

export const FFT_WINDOW_SIZE = 512;
export const SMOOTHING_WINDOW_SIZE = 10;
export const DISPLAY_DURATION = 4;
export const FFT_BANDS = [["delta", 0.5, 4], ["theta", 4, 8], ["alpha", 8, 12], ["beta", 12, 30], ["gamma", 30, 45]];

export class FftLogic {
  constructor(nChannels = 6) {
    this.nChannels = nChannels;
    const { fft_notch_50: n, fft_band_05_45: b } = FILTERS;
    this.notch = Array.from({ length: nChannels }, () => new IIRFilter(n.b, n.a));
    this.band = Array.from({ length: nChannels }, () => new IIRFilter(b.b, b.a));
    const length = DISPLAY_DURATION * SAMPLE_RATE;
    this.eeg = Array.from({ length: nChannels }, () => new Float64Array(length));
    this.indices = new Array(nChannels).fill(0);
    this.windows = Array.from({ length: nChannels }, () => []); // deque(maxlen=512)
    this.freqs = rfftfreq(FFT_WINDOW_SIZE, 1.0 / SAMPLE_RATE).subarray(1);
    this.hann = hanning(FFT_WINDOW_SIZE);
    this.correction = this.hann.reduce((s, v) => s + v, 0);
    this.smoothing = Array.from({ length: nChannels }, () => []); // deque(maxlen=10)
    this.eegChannels = Array.from({ length: nChannels }, (_, i) => i);
    this.bandChannel = 0;
  }

  /** DataProcessor.process_sample */
  sample(c) {
    for (let ch = 0; ch < this.nChannels; ch++) {
      const y = this.band[ch].step(this.notch[ch].step(c[ch]));
      this.eeg[ch][this.indices[ch]] = y;
      this.indices[ch] = (this.indices[ch] + 1) % this.eeg[ch].length;
      const w = this.windows[ch];
      w.push(y);
      if (w.length > FFT_WINDOW_SIZE) w.shift();
    }
  }

  /** DataProcessor.get_display_data */
  displayData(ch) {
    const a = this.eeg[ch];
    const i = this.indices[ch];
    const out = new Float64Array(a.length);
    out.set(a.subarray(i), 0);
    out.set(a.subarray(0, i), a.length - i);
    return out;
  }

  /** FFTAnalyzer.compute_fft: every call adds a result to the average (the band one too). */
  computeFft(ch) {
    const data = this.windows[ch];
    if (data.length < FFT_WINDOW_SIZE) return null;
    const piece = new Float64Array(FFT_WINDOW_SIZE);
    for (let i = 0; i < FFT_WINDOW_SIZE; i++) piece[i] = data[data.length - FFT_WINDOW_SIZE + i] * this.hann[i];
    const m = rfftMagnitude(piece).subarray(1).map((v) => v * (2.0 / this.correction));
    const s = this.smoothing[ch];
    s.push(m);
    if (s.length > SMOOTHING_WINDOW_SIZE) s.shift();
    const avg = new Float64Array(m.length);
    for (const v of s) for (let k = 0; k < m.length; k++) avg[k] += v[k];
    for (let k = 0; k < m.length; k++) avg[k] /= s.length;
    return avg;
  }

  /** FFTAnalyzer.compute_band_powers: relative powers of the 5 bands. */
  bands(ch) {
    const fft = this.computeFft(ch);
    if (!fft) return null;
    const absolute = FFT_BANDS.map(([, low, high]) => {
      let s = 0;
      for (let k = 0; k < fft.length; k++) if (this.freqs[k] >= low && this.freqs[k] <= high) s += fft[k] ** 2;
      return s;
    });
    const total = absolute.reduce((s, v) => s + v, 0);
    return absolute.map((v) => v / total);
  }

  /** EEGMonitor.update_plot with some samples: returns what has to be drawn. */
  update(samples) {
    for (const c of samples) this.sample(c);
    const fft = {};
    for (let ch = 0; ch < this.nChannels; ch++) if (this.eegChannels.includes(ch)) fft[ch] = this.computeFft(ch);
    return { fft, bands: this.bands(this.bandChannel) };
  }
}

// ------------------------------------------------------------------ EOG with Blinks (eog.py)

export class EogLogic {
  constructor(start = 0) {
    this.bufferSize = SAMPLE_RATE * 5;
    this.data = new Float64Array(this.bufferSize);
    this.times = linspace(0, 5, this.bufferSize);
    this.blinks = new Float64Array(this.bufferSize);
    this.index = 0;
    const f = FILTERS.eog_low_pass_10;
    this.b = f.b;
    this.a = f.a;
    this.zi = f.zi.slice();
    this.peaks = []; // deque of [index, time], maxlen = 5 s of samples
    this.start = start;
    this.filtered = new Float64Array(this.bufferSize);
  }

  /** update_plot when samples arrive (now = time.time()). */
  update(samples, now) {
    for (const c of samples) {
      this.data[this.index] = c[0];
      this.index = (this.index + 1) % this.bufferSize;
    }
    const { y, zf } = lfilter(this.b, this.a, this.data, this.zi); // the whole buffer, with the state carried on
    this.zi = zf;
    this.filtered = y;
    if (now - this.start >= 2) this.detectBlinks(y, now);
    while (this.peaks.length && now - this.peaks[0][1] > 4) this.peaks.shift();
    this.blinks.fill(0);
    for (const [i] of this.peaks) if (i >= 0 && i < this.bufferSize) this.blinks[i] = 1;
  }

  detectBlinks(filtered, now) {
    const threshold = mean(filtered) + 2 * std(filtered);
    const start = Math.max(0, this.index - SAMPLE_RATE);
    const window = filtered.subarray(start, this.index);
    for (const p of this.detectPeaks(window, threshold)) {
      this.peaks.push([start + p, now]);
      if (this.peaks.length > SAMPLE_RATE * 5) this.peaks.shift();
    }
  }

  detectPeaks(s, threshold) {
    const peaks = [];
    let previous = null;
    for (let i = 1; i < s.length - 1; i++) {
      if (s[i] > s[i - 1] && s[i] > s[i + 1] && s[i] > threshold) {
        const t = i / SAMPLE_RATE;
        if (previous !== null && t - previous < 0.1) continue;
        peaks.push(i);
        previous = t;
      }
    }
    return peaks;
  }
}

// ------------------------------------------------------------------ EMG with Envelope (emgenvelope.py)

export class EmgLogic {
  constructor() {
    this.bufferSize = SAMPLE_RATE * 10;
    this.data = new Float64Array(this.bufferSize);
    this.times = linspace(0, 10, this.bufferSize);
    this.index = 0;
    this.rmsWindow = Math.trunc(0.1 * SAMPLE_RATE);
    this.filtered = new Float64Array(this.bufferSize);
    this.envelope = new Float64Array(this.bufferSize);
  }

  update(samples) {
    for (const c of samples) {
      this.data[this.index] = c[0];
      this.index = (this.index + 1) % this.bufferSize;
    }
    const f = FILTERS.emg_high_pass_70;
    this.filtered = filtfilt(f.b, f.a, f.zi, this.data);
    this.envelope = movingRms(this.filtered.map(Math.abs), this.rmsWindow);
  }
}

/** calculate_moving_rms: sqrt(convolve(x², ones(w)/w, "valid")), with zeros in front. */
export function movingRms(x, w) {
  const out = new Float64Array(x.length);
  const weight = 1 / w;
  for (let j = 0; j + w <= x.length; j++) {
    let s = 0;
    for (let k = 0; k < w; k++) s += x[j + k] * x[j + k] * weight;
    out[j + w - 1] = Math.sqrt(s);
  }
  return out;
}

// ------------------------------------------------------------------ ECG with Heart Rate (heartbeat_ecg.py)

export class EcgLogic {
  constructor() {
    this.bufferSize = SAMPLE_RATE * 10;
    this.data = new Float64Array(this.bufferSize);
    this.times = linspace(0, 10, this.bufferSize);
    this.index = 0;
    this.peaks = [];
    this.history = [];
    this.label = "";
    this.filtered = new Float64Array(this.bufferSize);
  }

  update(samples) {
    for (const c of samples) {
      this.data[this.index] = c[0];
      this.index = (this.index + 1) % this.bufferSize;
    }
    const f = FILTERS.ecg_low_pass_20;
    this.filtered = filtfilt(f.b, f.a, f.zi, this.data);
    // On the PC, if no QRS start is found, the original stops with an error; here, no beat.
    this.peaks = ecgPeaksNeurokit(this.filtered, SAMPLE_RATE);
    this.computeRate();
  }

  computeRate() {
    if (this.peaks.length >= 10) {
      const recent = this.peaks.slice(-10);
      const rr = [];
      for (let i = 1; i < recent.length; i++) rr.push(this.times[recent[i]] - this.times[recent[i - 1]]);
      const bpm = 60.0 / mean(rr);
      this.history.push(bpm);
      if (this.history.length > 5) this.history.shift();
      this.label = `Heart Rate: ${Math.trunc(mean(this.history))} BPM`;
    } else {
      this.label = "Heart Rate: Calculating...";
    }
  }
}

// ------------------------------------------------------------------ EOG Keystroke Emulator (keystroke.py)

export class KeystrokeLogic {
  /** action = what to do at a blink (on the PC: press the space bar). */
  constructor(action) {
    this.action = action;
    this.bufferSize = SAMPLE_RATE;
    this.data = new Float64Array(this.bufferSize);
    this.index = 0;
    this.refractory = 0.2;
    this.lastBlink = 0;
    this.blinkInProgress = false;
    this.release = null; // time when the threading.Timer sets blinkInProgress = false again
  }

  /** Before reading a new packet: the expired timers fire. */
  clock(now) {
    if (this.release !== null && this.release <= now) {
      this.release = null;
      this.blinkInProgress = false;
    }
  }

  /** One sample (start_detection reads one sample at a time). */
  sample(c, now) {
    this.data[this.index] = c[0];
    this.index = (this.index + 1) % this.bufferSize;
    const f = FILTERS.eog_low_pass_10;
    const filtered = lfilter(f.b, f.a, this.data);
    const threshold = mean(filtered) + 1.7 * std(filtered);
    const start = Math.max(0, this.index - SAMPLE_RATE);
    const peaks = this.detectPeaks(filtered.subarray(start, this.index), threshold);
    if (peaks.length && now - this.lastBlink > this.refractory) {
      this.lastBlink = now;
      if (!this.blinkInProgress) {
        this.blinkInProgress = true;
        this.action(now);
        this.release = now + this.refractory;
      }
    }
  }

  detectPeaks(s, threshold) {
    const peaks = [];
    for (let i = 1; i < s.length - 1; i++) {
      if (s[i] > s[i - 1] && s[i] > s[i + 1] && s[i] > threshold) {
        if (!peaks.length || i - peaks[peaks.length - 1] > SAMPLE_RATE * this.refractory) peaks.push(i);
      }
    }
    return peaks;
  }
}

// ------------------------------------------------------------------ Morse Decoder (morse_decoder.py)

// Fixed-coefficient filters copied from morse_decoder.py (direct form II, one or two sections).
class EogFilter {
  constructor() { this.z1 = 0.0; this.z2 = 0.0; }
  process(input) {
    let output = input;
    const x = output - (-1.98222893 * this.z1) - (0.98238545 * this.z2);
    output = 0.99115360 * x + -1.98230719 * this.z1 + 0.99115360 * this.z2;
    this.z2 = this.z1;
    this.z1 = x;
    return output;
  }
}

class LowPassFilter {
  constructor() { this.z1 = 0.0; this.z2 = 0.0; }
  process(input) {
    let output = input;
    const x = output - (-1.82269493 * this.z1) - (0.83718165 * this.z2);
    output = 0.00362168 * x + 0.00724336 * this.z1 + 0.00362168 * this.z2;
    this.z2 = this.z1;
    this.z1 = x;
    return output;
  }
}

class NotchFilter {
  constructor() { this.z1_0 = 0.0; this.z2_0 = 0.0; this.z1_1 = 0.0; this.z2_1 = 0.0; }
  process(input) {
    let output = input;
    let x = output - (-1.56858163 * this.z1_0) - (0.96424138 * this.z2_0);
    output = 0.96508099 * x + -1.56202714 * this.z1_0 + 0.96508099 * this.z2_0;
    this.z2_0 = this.z1_0;
    this.z1_0 = x;
    x = output - (-1.61100358 * this.z1_1) - (0.96592171 * this.z2_1);
    output = 1.00000000 * x + -1.61854514 * this.z1_1 + 1.00000000 * this.z2_1;
    this.z2_1 = this.z1_1;
    this.z1_1 = x;
    return output;
  }
}

class Envelope {
  constructor(n) { this.n = n; this.buffer = new Float64Array(n); this.index = 0; this.sum = 0.0; }
  update(c) {
    const a = Math.abs(c);
    this.sum -= this.buffer[this.index];
    this.sum += a;
    this.buffer[this.index] = a;
    this.index = (this.index + 1) % this.n;
    return this.sum / this.n;
  }
}

class Baseline {
  constructor(n = 512) { this.n = n; this.buffer = new Float64Array(n); this.index = 0; this.sum = 0.0; this.full = false; }
  update(c) {
    this.sum -= this.buffer[this.index];
    this.sum += c;
    this.buffer[this.index] = c;
    this.index += 1;
    if (this.index >= this.n) {
      this.index = 0;
      this.full = true;
    }
  }
  value() {
    if (!this.full && this.index === 0) return 0.0;
    const n = this.full ? this.n : this.index;
    return n > 0 ? this.sum / n : 0.0;
  }
}

export const MORSE_CODE = {
  ".-": "A", "-...": "B", "-.-.": "C", "-..": "D", ".": "E", "..-.": "F", "--.": "G", "....": "H", "..": "I",
  ".---": "J", "-.-": "K", ".-..": "L", "--": "M", "-.": "N", "---": "O", ".--.": "P", "--.-": "Q", ".-.": "R",
  "...": "S", "-": "T", "..-": "U", "...-": "V", ".--": "W", "-..-": "X", "-.--": "Y", "--..": "Z",
  "-----": "0", ".----": "1", "..---": "2", "...--": "3", "....-": "4", ".....": "5", "-....": "6",
  "--...": "7", "---..": "8", "----.": "9",
};

export class MorseLogic {
  /** notify(kind, text): "status", "word" or "buffer" (like the labels of the original window). */
  constructor(notify = () => {}) {
    this.notify = notify;
    this.buffer = "";
    this.MAX = 5;
    this.word = "";
    this.adcMid = (2 ** 12 - 1) / 2.0;
    this.BLINK_DEBOUNCE_MS = 200;
    this.DOUBLE_BLINK_MS = 1000;
    this.TRIPLE_BLINK_MS = 1500;
    this.BLINK_THRESHOLD = 200.0;
    this.BLINK_RELEASE_THRESHOLD = this.BLINK_THRESHOLD / 2;
    this.lastBlink = 0;
    this.firstBlink = 0;
    this.secondBlink = 0;
    this.blinks = 0;
    this.blinkActive = false;
    this.blinkReleased = true;
    this.EYE_MOVEMENT_DEBOUNCE_MS = 750;
    this.EYE_MOVEMENT_THRESHOLD = 250.0;
    this.EYE_MOVEMENT_RELEASE_THRESHOLD = 20.0;
    this.lastMovement = 0;
    this.movementActive = false;
    this.movementReleased = true;
    this.lastDirection = null;
    this.previousDeviation = 0.0;
    this.filters = {
      v: [new NotchFilter(), new EogFilter(), new LowPassFilter()],
      h: [new NotchFilter(), new EogFilter(), new LowPassFilter()],
    };
    this.envelope = new Envelope(Math.floor((100 * SAMPLE_RATE) / 1000));
    this.baseline = new Baseline(512);
    this.currentEnvelope = 0.0;
    this.horizontal = 0.0;
  }

  /** run(): one packet of samples read together, with the time in milliseconds. */
  packet(samples, nowMs) {
    for (const c of samples) {
      let v = c[0] - this.adcMid;
      let h = c[1] - this.adcMid;
      for (const f of this.filters.v) v = f.process(v);
      this.currentEnvelope = this.envelope.update(v);
      for (const f of this.filters.h) h = f.process(h);
      this.horizontal = h;
      this.baseline.update(h);
    }
    this.detectBlinks(nowMs);
    this.detectEyes(nowMs);
  }

  deviation() {
    return this.horizontal - this.baseline.value();
  }

  add(symbol) {
    if (this.buffer.length >= this.MAX) this.buffer = "";
    this.buffer += symbol;
    this.notify("buffer", this.buffer);
  }

  send() {
    if (this.buffer.length === 0) return;
    if (this.buffer in MORSE_CODE) {
      this.word += MORSE_CODE[this.buffer];
      this.notify("word", this.word);
    }
    this.buffer = "";
    this.notify("buffer", this.buffer);
  }

  backspace() {
    this.buffer = "";
    if (this.word.length > 0) {
      this.word = this.word.slice(0, -1);
      this.notify("word", this.word);
    }
    this.notify("buffer", this.buffer);
  }

  detectBlinks(time) {
    const high = this.currentEnvelope > this.BLINK_THRESHOLD;
    const low = this.currentEnvelope < this.BLINK_RELEASE_THRESHOLD;
    if (low && this.blinkActive) {
      this.blinkReleased = true;
      this.blinkActive = false;
    }
    const can = this.blinkReleased && time - this.lastBlink >= this.BLINK_DEBOUNCE_MS;
    if (high && !this.blinkActive && can) {
      this.lastBlink = time;
      this.blinkReleased = false;
      this.blinkActive = true;
      if (this.blinks === 0) {
        this.firstBlink = time;
        this.blinks = 1;
        this.notify("status", "Blink detected (1)");
      } else if (this.blinks === 1 && time - this.firstBlink <= this.DOUBLE_BLINK_MS) {
        this.secondBlink = time;
        this.blinks = 2;
        this.notify("status", "Double Blink detected (2)");
      } else if (this.blinks === 2 && time - this.secondBlink <= this.TRIPLE_BLINK_MS) {
        this.notify("status", ">>> TRIPLE BLINK - BACKSPACE <<<");
        this.backspace();
        this.blinks = 0;
      } else {
        this.firstBlink = time;
        this.blinks = 1;
        this.notify("status", "Blink detected (1)");
      }
    }
    if (this.blinks === 2 && time - this.secondBlink > this.TRIPLE_BLINK_MS) {
      this.notify("status", ">>> DOUBLE BLINK - SEND LETTER <<<");
      this.send();
      this.blinks = 0;
    }
    if (this.blinks === 1 && time - this.firstBlink > this.DOUBLE_BLINK_MS) {
      this.blinks = 0;
      this.notify("status", "Ready");
    }
  }

  detectEyes(time) {
    const dev = this.deviation();
    const absolute = Math.abs(dev);
    let direction = null;
    if (dev < -this.EYE_MOVEMENT_THRESHOLD) direction = "LEFT";
    else if (dev > this.EYE_MOVEMENT_THRESHOLD) direction = "RIGHT";
    if (absolute < this.EYE_MOVEMENT_RELEASE_THRESHOLD && this.movementActive) {
      this.movementReleased = true;
      this.movementActive = false;
      this.lastDirection = null;
    }
    let growing = false;
    if (direction === "LEFT" && dev < this.previousDeviation) growing = true;
    else if (direction === "RIGHT" && dev > this.previousDeviation) growing = true;
    this.previousDeviation = dev;
    if (!this.movementActive && direction !== null && this.movementReleased &&
        time - this.lastMovement >= this.EYE_MOVEMENT_DEBOUNCE_MS &&
        (this.lastDirection === null || direction !== this.lastDirection) && growing) {
      this.movementActive = true;
      this.movementReleased = false;
      this.lastMovement = time;
      this.lastDirection = direction;
      if (direction === "LEFT") {
        this.notify("status", ">>> LEFT - DOT <<<");
        this.add(".");
      } else {
        this.notify("status", ">>> RIGHT - DASH <<<");
        this.add("-");
      }
    }
  }
}

// ------------------------------------------------------------------ EEG Beetle Game (beetle.py)

/** calculate_focus_level: (beta + gamma) / total, with the FFT of the whole piece. */
export function focusLevel(eeg, fs = 500) {
  const n = eeg.length;
  const w = hanning(n);
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = eeg[i] * w[i];
  const { re, im } = rfft(x);
  const half = Math.floor(n / 2);
  const freqs = fftfreq(n, 1 / fs);
  const band = (low, high) => {
    let s = 0;
    for (let k = 0; k < half; k++) {
      if (freqs[k] >= low && freqs[k] <= high) s += (Math.hypot(re[k], im[k]) / n) ** 2;
    }
    return Math.sqrt(s);
  };
  const delta = band(0.5, 4);
  const theta = band(4, 8);
  const alpha = band(8, 13);
  const beta = band(13, 30);
  const gamma = band(30, 45);
  return (beta + gamma) / (delta + theta + alpha + beta + gamma);
}

export class BeetleLogic {
  constructor() {
    // apply_filters: lfilter with zero state on ONE sample = the sample times b[0] of the two filters
    this.factor = FILTERS.beetle_notch_50.b[0];
    this.bandFactor = FILTERS.beetle_band_05_48.b[0];
    this.bufferSize = 500;
    this.buffer = [];
    this.x = 380;
    this.y = 530;
    this.upSpeed = 10;
    this.downSpeed = 5;
    this.focusTimeout = 2;
    this.threshold = null;
    this.calibration = 10;
    this.sprite = 0;
    this.animationSpeed = 100;
    this.spriteTimer = 0;
    this.focusTimer = 0;
    this.spriteHeight = 160;
    this.focusLevels = [];
  }

  filter(v) {
    return this.bandFactor * (this.factor * v);
  }

  /** calibrate(): returns the threshold (null if more data are needed). */
  calibrate(filteredValues) {
    if (filteredValues.length < this.bufferSize) return null;
    const levels = [];
    for (let i = 0; i < filteredValues.length; i += this.bufferSize) {
      levels.push(focusLevel(filteredValues.slice(i, i + this.bufferSize)));
    }
    this.threshold = mean(levels) + 0.5 * std(levels);
    return this.threshold;
  }

  start(now) {
    this.lastFocus = now;
    this.lastTrim = now;
  }

  move(steady) {
    const top = 10 + Math.floor(this.spriteHeight / 2);
    const bottom = 580 - Math.floor(this.spriteHeight / 2);
    if (steady) this.y = this.y > top ? this.y - this.upSpeed : top;
    else this.y = this.y < bottom ? this.y + this.downSpeed : bottom;
  }

  /** One turn of the main loop: value of channel 1 (or null if nothing arrived). */
  tick(value, now) {
    if (value !== null) this.buffer.push(this.filter(value));
    if (now - this.lastTrim >= 1) {
      this.lastTrim = now;
      this.buffer = this.buffer.slice(Math.trunc(this.buffer.length * 0.2));
    }
    if (this.buffer.length >= this.bufferSize) {
      const eeg = this.buffer;
      this.buffer = [];
      const level = focusLevel(eeg);
      this.focusLevels.push(level);
      if (level > this.threshold) {
        this.focusTimer = Math.min(this.focusTimeout, this.focusTimer + (now - this.lastFocus));
      } else {
        this.focusTimer = Math.max(0, this.focusTimer - (now - this.lastFocus));
      }
      this.move(this.focusTimer >= this.focusTimeout);
      this.lastFocus = now;
    }
    this.spriteTimer += now - this.lastFocus;
    if (this.spriteTimer >= this.animationSpeed) {
      this.spriteTimer = 0;
      this.sprite = (this.sprite + 1) % 10;
    }
  }
}

// ------------------------------------------------------------------ EEG Tug of War (game.py)

/** bandpower(data, sf, band) of game.py: Welch with nperseg = (2 / low) · sf, then Simpson. */
export function bandPower(data, sf, [low, high]) {
  const { freqs, psd } = welchBand(data, sf, (2 / low) * sf, low, high);
  const inside = [];
  for (let k = 0; k < freqs.length; k++) if (freqs[k] >= low && freqs[k] <= high) inside.push(psd[k]);
  return simpson(inside, freqs[1] - freqs[0]);
}

export class TugOfWarLogic {
  constructor(width, height) {
    this.W = width;
    this.H = height;
    this.radius = 20;
    this.speed = 30;
    this.threshold = 0.7;
    this.reset();
  }

  /** reset_game */
  reset() {
    this.ball = [Math.floor(this.W / 2), Math.floor(this.H / 2)];
    this.data1 = [];
    this.data2 = [];
    this.power1 = [];
    this.power2 = [];
    this.c = 0;
    this.baseline1 = 1;
    this.baseline2 = 1;
    this.dataTime = 0;
    this.queue = [];
    this.winner = null;
  }

  /** The data thread: one sample (channel 1 = player A, channel 2 = player B). */
  sample(c, elapsed) {
    if (c.length < 3) return;
    this.data1.push(c[0]);
    this.data2.push(c[1]);
    if (this.data1.length > 500) {
      this.data1.shift();
      this.data2.shift();
    }
    if (this.data1.length < 500) return;
    const p = (d) => bandPower(d, 500, [13, 30]) / bandPower(d, 500, [8, 13]);
    this.power1.push(p(this.data1));
    this.power2.push(p(this.data2));
    if (elapsed >= 5) {
      if (this.c !== 1) {
        this.baseline1 = Math.max(...this.power1);
        this.baseline2 = Math.max(...this.power2);
        this.c = 1;
        this.dataTime = elapsed;
        this.power1 = [];
        this.power2 = [];
      } else if (elapsed - this.dataTime >= 0.25) {
        const f1 = this.baseline1 > 0 ? (Math.max(...this.power1) - this.baseline1) / this.baseline1 : 0;
        const f2 = this.baseline2 > 0 ? (Math.max(...this.power2) - this.baseline2) / this.baseline2 : 0;
        this.queue.push([f1, f2]);
        this.power1 = [];
        this.power2 = [];
        this.dataTime = elapsed;
      }
    }
  }

  /** One frame of the game (60 per second): update_ball_position and check_win_condition. */
  frame() {
    if (this.queue.length) this.queue.shift();
    const mean10 = (v) => (v.length >= 10 ? mean(v.slice(-10)) : 0);
    const force = mean10(this.power1) - mean10(this.power2);
    if (Math.abs(force) > this.threshold) this.ball[0] += force * this.speed * 0.01;
    if (this.ball[0] < this.radius) this.ball[0] = this.radius;
    else if (this.ball[0] > this.W - this.radius) this.ball[0] = this.W - this.radius;
    if (this.ball[0] <= this.radius) this.winner = "PLAYER B WINS!";
    else if (this.ball[0] >= this.W - this.radius) this.winner = "PLAYER A WINS!";
    return this.winner;
  }
}

// ------------------------------------------------------------------ CSV recording (connection.py) and CSV Plotter

/** The CSV of "Start Recording": Counter,Channel1..N with \r\n line endings (Python csv.writer). */
export class CsvRecorder {
  constructor(nChannels) {
    this.rows = ["Counter," + Array.from({ length: nChannels }, (_, i) => `Channel${i + 1}`).join(",")];
    this.counter = 0;
  }

  sample(values) {
    this.counter += 1;
    this.rows.push(this.counter + "," + values.join(","));
  }

  text() {
    return this.rows.join("\r\n") + "\r\n";
  }

  /** The rows not yet taken (to write the file one piece at a time), then it forgets them. */
  drain() {
    if (!this.rows.length) return "";
    const chunk = this.text();
    this.rows = [];
    return chunk;
  }
}

/** csvplotter.py load_csv: finds the row with "Counter", then the columns that contain "Channel". */
export function readCsv(text) {
  const rows = text.split(/\r\n|\n|\r/);
  const iHeader = rows.findIndex((r) => r.includes("Counter"));
  if (iHeader < 0) throw new Error("CSV file must contain a 'Counter' column.");
  const headers = rows[iHeader].split(",").map((t) => t.trim());
  if (!headers.includes("Counter")) throw new Error("CSV file must contain a 'Counter' column.");
  const columns = headers.filter((t) => t.includes("Channel"));
  const values = Object.fromEntries(columns.map((c) => [c, []]));
  for (const row of rows.slice(iHeader + 1)) {
    if (!row.trim()) continue;
    const cells = row.split(",");
    for (const c of columns) values[c].push(Number(cells[headers.indexOf(c)]));
  }
  return { columns, values };
}
