// Digital filters for the live signal (sample by sample, like a device).
// Biquads with the formulas of R. Bristow-Johnson ("Audio EQ Cookbook"), transposed direct form II.

const Q_BUTTERWORTH_4 = [0.5411961, 1.3065630]; // two biquads = 4th-order Butterworth

export class Biquad {
  constructor(b0, b1, b2, a1, a2) {
    Object.assign(this, { b0, b1, b2, a1, a2 });
    this.z1 = 0;
    this.z2 = 0;
  }

  static _make(kind, f, fs, q) {
    const w0 = (2 * Math.PI * f) / fs;
    const cosw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    let b0, b1, b2;
    if (kind === "low") [b0, b1, b2] = [(1 - cosw) / 2, 1 - cosw, (1 - cosw) / 2];
    else if (kind === "high") [b0, b1, b2] = [(1 + cosw) / 2, -(1 + cosw), (1 + cosw) / 2];
    else [b0, b1, b2] = [1, -2 * cosw, 1]; // notch
    return new Biquad(b0 / a0, b1 / a0, b2 / a0, (-2 * cosw) / a0, (1 - alpha) / a0);
  }

  static lowPass(f, fs, q = Math.SQRT1_2) { return Biquad._make("low", f, fs, q); }
  static highPass(f, fs, q = Math.SQRT1_2) { return Biquad._make("high", f, fs, q); }
  static notch(f, fs, q = 30) { return Biquad._make("notch", f, fs, q); }

  step(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }
}

/**
 * Filter of the live EEG signal, as on the PC: 1-40 Hz band-pass (4th-order Butterworth
 * per side) + 50 Hz notch. The first value is subtracted from all the following ones, so the DC
 * part (about 1300 counts) does not start the filter with a "kick" that lasts seconds.
 */
export class EEGFilter {
  constructor(fs, { low = 1, high = 40, mains = 50 } = {}) {
    this.stages = [
      ...Q_BUTTERWORTH_4.map((q) => Biquad.highPass(low, fs, q)),
      ...Q_BUTTERWORTH_4.map((q) => Biquad.lowPass(high, fs, q)),
      Biquad.notch(mains, fs),
    ];
    this.x0 = null;
  }

  step(x) {
    if (this.x0 === null) this.x0 = x;
    let y = x - this.x0;
    for (const s of this.stages) y = s.step(y);
    return y;
  }

  reset() {
    this.x0 = null;
    for (const s of this.stages) s.reset();
  }
}
