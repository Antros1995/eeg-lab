// The sounds of the experiments (eeg-lab/eeglab/sounds.py), made with the same formula: sum of harmonics,
// ramp at the start and at the end, optional decay. Web Audio: on the iPhone sound starts only after a
// tap of the user, so unlock() must be called in the click of "Start".

const AUDIO_RATE = 44100;

function wave(freq, duration, { volume = 0.4, ramp = 0.005, decay = null, harmonics = [[1, 1.0]] } = {}) {
  const n = Math.floor(AUDIO_RATE * duration);
  const y = new Float32Array(n);
  const weights = Math.max(harmonics.reduce((s, [, p]) => s + p, 0), 1e-9);
  const k = Math.max(1, Math.floor(ramp * AUDIO_RATE));
  for (let i = 0; i < n; i++) {
    const t = i / AUDIO_RATE;
    let v = 0;
    for (const [m, p] of harmonics) v += p * Math.sin(2 * Math.PI * freq * m * t);
    v /= weights;
    if (decay) v *= Math.exp(-t / decay);
    let env = 1;
    if (i < k) env = i / (k - 1 || 1);
    else if (i >= n - k) env = (n - 1 - i) / (k - 1 || 1);
    y[i] = Math.max(-1, Math.min(1, v * env * volume));
  }
  return y;
}

const silence = (duration) => new Float32Array(Math.floor(AUDIO_RATE * duration));

function join(...pieces) {
  const out = new Float32Array(pieces.reduce((s, p) => s + p.length, 0));
  let k = 0;
  for (const p of pieces) {
    out.set(p, k);
    k += p.length;
  }
  return out;
}

const RECIPES = {
  beep: () => wave(880, 0.15), // close your eyes
  double: () => join(wave(880, 0.15), silence(0.12), wave(880, 0.15)), // open your eyes
  bell: () => wave(528, 3.0, { volume: 0.5, ramp: 0.003, decay: 0.9,
    harmonics: [[1, 1.0], [2.0, 0.5], [3.0, 0.25], [4.2, 0.12]] }),
  tick: () => wave(1200, 0.04, { volume: 0.15 }),
  low: () => wave(1000, 0.07, { volume: 0.35 }), // P300: frequent tone
  high: () => wave(1500, 0.07, { volume: 0.35 }), // P300: rare tone
  error: () => wave(220, 0.2, { volume: 0.3 }),
  correct: () => wave(1320, 0.08, { volume: 0.2 }),
  // continuous tone for the LED (exactly 1 s = 220 whole cycles: it loops without clicks)
  led: () => Float32Array.from({ length: AUDIO_RATE }, (_, i) => 0.08 * Math.sin((2 * Math.PI * 220 * i) / AUDIO_RATE)),
};

export class Sounds {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.continuous = null;
  }

  /** To be called inside a click (Start): on the iPhone audio starts only this way. */
  unlock() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch (e) {
      console.warn("Audio not available:", e);
    }
  }

  _buffer(name) {
    if (!this.buffers.has(name)) {
      const data = RECIPES[name]();
      const b = this.ctx.createBuffer(1, data.length, AUDIO_RATE);
      b.copyToChannel(data, 0);
      this.buffers.set(name, b);
    }
    return this.buffers.get(name);
  }

  play(name) {
    if (!this.ctx || !RECIPES[name]) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this._buffer(name);
    s.connect(this.ctx.destination);
    s.start();
  }

  startContinuous(name = "led") {
    if (!this.ctx || this.continuous) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this._buffer(name);
    s.loop = true;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, this.ctx.currentTime);
    g.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 0.15);
    s.connect(g).connect(this.ctx.destination);
    s.start();
    this.continuous = { s, g };
  }

  stopContinuous() {
    if (!this.continuous) return;
    const { s, g } = this.continuous;
    this.continuous = null;
    g.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.15);
    s.stop(this.ctx.currentTime + 0.2);
  }

  close() {
    this.stopContinuous();
    this.ctx?.close();
    this.ctx = null;
  }
}
