// The numpy / scipy / neurokit2 functions used by the Chords-Python apps, rewritten in JavaScript
// following the same algorithms (even the order of the operations, where it matters), so the results are equal
// to the PC ones. The tests in test/test_chords_apps.js compare them with values computed in Python.

// ---------------------------------------------------------------- filters (scipy.signal)

/** scipy.signal.lfilter (transposed direct form II, a[0] = 1). With zi it returns {y, zf}. */
export function lfilter(b, a, x, zi = null) {
  const n = Math.max(b.length, a.length);
  const bb = new Float64Array(n);
  const aa = new Float64Array(n);
  bb.set(b);
  aa.set(a);
  const z = new Float64Array(n - 1);
  if (zi) z.set(zi);
  const y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const yi = z[0] + bb[0] * xi;
    for (let k = 0; k < n - 2; k++) z[k] = z[k + 1] + xi * bb[k + 1] - yi * aa[k + 1];
    if (n > 1) z[n - 2] = xi * bb[n - 1] - yi * aa[n - 1];
    y[i] = yi;
  }
  return zi ? { y, zf: Array.from(z) } : y;
}

/** Filter that works one sample at a time, with state (like lfilter with zi kept from one call to the next). */
export class IIRFilter {
  constructor(b, a, zi = null) {
    this.n = Math.max(b.length, a.length);
    this.b = new Float64Array(this.n);
    this.a = new Float64Array(this.n);
    this.b.set(b);
    this.a.set(a);
    this.z = new Float64Array(this.n - 1);
    if (zi) this.z.set(zi);
  }

  step(xi) {
    const { b, a, z, n } = this;
    const yi = z[0] + b[0] * xi;
    for (let k = 0; k < n - 2; k++) z[k] = z[k + 1] + xi * b[k + 1] - yi * a[k + 1];
    if (n > 1) z[n - 2] = xi * b[n - 1] - yi * a[n - 1];
    return yi;
  }
}

/** scipy.signal.filtfilt with the default settings (padtype "odd", padlen = 3·max(len(a), len(b))).
 *  zi = scipy.signal.lfilter_zi(b, a), computed in Python (coefficients.js). */
export function filtfilt(b, a, zi, x) {
  const edge = 3 * Math.max(a.length, b.length);
  const n = x.length;
  if (n <= edge) throw new Error(`filtfilt: more than ${edge} samples are needed`);
  const ext = new Float64Array(n + 2 * edge);
  for (let i = 0; i < edge; i++) ext[i] = 2 * x[0] - x[edge - i];
  ext.set(x, edge);
  for (let i = 0; i < edge; i++) ext[edge + n + i] = 2 * x[n - 1] - x[n - 2 - i];
  const x0 = ext[0];
  let { y } = lfilter(b, a, ext, zi.map((v) => v * x0));
  const y0 = y[y.length - 1];
  y.reverse();
  ({ y } = lfilter(b, a, y, zi.map((v) => v * y0)));
  y.reverse();
  return y.slice(edge, edge + n);
}

// ---------------------------------------------------------------- statistics (numpy)

/** numpy pairwise sum (pairwise_sum, blocks of 8 and 128) over x[start .. start+n). */
function pairwiseSum(x, start, n) {
  if (n < 8) {
    let s = 0.0;
    for (let i = 0; i < n; i++) s += x[start + i];
    return s;
  }
  if (n <= 128) {
    const r = [0, 1, 2, 3, 4, 5, 6, 7].map((j) => x[start + j]);
    let i = 8;
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] += x[start + i + j];
    let s = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
    for (; i < n; i++) s += x[start + i];
    return s;
  }
  let n2 = Math.floor(n / 2);
  n2 -= n2 % 8;
  return pairwiseSum(x, start, n2) + pairwiseSum(x, start + n2, n - n2);
}

/** numpy.sum of a vector: the first element plus the pairwise sum of the others. */
export function sum(x) {
  if (x.length === 0) return 0;
  return x[0] + pairwiseSum(x, 1, x.length - 1);
}

/** numpy.mean */
export function mean(x) {
  return sum(x) / x.length;
}

/** numpy.std (population, ddof = 0). */
export function std(x) {
  const m = mean(x);
  const q = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) q[i] = (x[i] - m) * (x[i] - m);
  return Math.sqrt(sum(q) / x.length);
}

/** numpy.rint: rounds to even when the decimal part is exactly 0.5. */
export function rint(v) {
  const r = Math.round(v);
  return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** numpy.linspace(start, stop, n) (with the last value exactly equal to stop). */
export function linspace(start, stop, n) {
  const y = new Float64Array(n);
  const step = (stop - start) / (n - 1);
  for (let i = 0; i < n; i++) y[i] = i * step + start;
  if (n > 1) y[n - 1] = stop;
  return y;
}

/** numpy.hanning(M) (symmetric window). */
export function hanning(m) {
  const w = new Float64Array(m);
  if (m === 1) {
    w[0] = 1;
    return w;
  }
  for (let i = 0; i < m; i++) {
    const n = 1 - m + 2 * i;
    w[i] = 0.5 + 0.5 * Math.cos((Math.PI * n) / (m - 1));
  }
  return w;
}

/** scipy.signal.get_window("hann", m) (periodic, the one used by welch). */
export function periodicHann(m) {
  const w = new Float64Array(m);
  for (let i = 0; i < m; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / m);
  return w;
}

/** numpy.gradient (central differences inside, first order at the edges). */
export function gradient(f) {
  const n = f.length;
  const g = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) g[i] = (f[i + 1] - f[i - 1]) / 2;
  g[0] = f[1] - f[0];
  g[n - 1] = f[n - 1] - f[n - 2];
  return g;
}

// ---------------------------------------------------------------- FFT (numpy.fft)

const twiddleCache = new Map();

function twiddles(n) {
  let g = twiddleCache.get(n);
  if (!g) {
    g = { cos: new Float64Array(n), sin: new Float64Array(n) };
    for (let k = 0; k < n; k++) {
      g.cos[k] = Math.cos((2 * Math.PI * k) / n);
      g.sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
    twiddleCache.set(n, g);
  }
  return g;
}

/** Fourier transform of a real signal: returns {re, im} of the frequencies 0 … n/2
 *  (like numpy.fft.rfft). n power of 2 → fast FFT; otherwise direct sum (small n). */
export function rfft(x) {
  const n = x.length;
  const half = Math.floor(n / 2) + 1;
  const re = new Float64Array(half);
  const im = new Float64Array(half);
  if (n > 1 && (n & (n - 1)) === 0) {
    const r = Float64Array.from(x);
    const i0 = new Float64Array(n);
    fftRadix2(r, i0);
    re.set(r.subarray(0, half));
    im.set(i0.subarray(0, half));
    return { re, im };
  }
  const { cos, sin } = twiddles(n);
  for (let k = 0; k < half; k++) {
    let sr = 0;
    let si = 0;
    for (let t = 0, idx = 0; t < n; t++, idx = (idx + k) % n) {
      sr += x[t] * cos[idx];
      si -= x[t] * sin[idx];
    }
    re[k] = sr;
    im[k] = si;
  }
  return { re, im };
}

function fftRadix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  const { cos, sin } = twiddles(n);
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step];
        const wi = -sin[k * step];
        const a = i + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/** |rfft(x)| for every frequency. */
export function rfftMagnitude(x) {
  const { re, im } = rfft(x);
  const m = new Float64Array(re.length);
  for (let k = 0; k < re.length; k++) m[k] = Math.hypot(re[k], im[k]);
  return m;
}

/** numpy.fft.rfftfreq(n, d). */
export function rfftfreq(n, d) {
  const f = new Float64Array(Math.floor(n / 2) + 1);
  const val = 1 / (n * d);
  for (let k = 0; k < f.length; k++) f[k] = k * val;
  return f;
}

/** numpy.fft.fftfreq(n, d) (positive and negative frequencies). */
export function fftfreq(n, d) {
  const f = new Float64Array(n);
  const val = 1 / (n * d);
  const half = Math.floor((n - 1) / 2) + 1;
  for (let k = 0; k < half; k++) f[k] = k * val;
  for (let k = half; k < n; k++) f[k] = (k - n) * val;
  return f;
}

// ---------------------------------------------------------------- spectrum (scipy.signal.welch)

/** scipy.signal.welch(x, fs, nperseg) with the default settings: periodic hann window,
 *  half overlap, mean removed from every segment, density, one-sided, mean of the segments. */
export function welch(x, fs, nperseg) {
  nperseg = Math.trunc(nperseg); // scipy: nperseg = int(nperseg)
  if (nperseg > x.length) nperseg = x.length;
  const win = periodicHann(nperseg);
  let sum2 = 0;
  for (let i = 0; i < nperseg; i++) sum2 += win[i] * win[i];
  const scale = 1 / (fs * sum2);
  const noverlap = Math.floor(nperseg / 2);
  const step = nperseg - noverlap;
  const nSeg = Math.floor((x.length - noverlap) / step);
  const nFreq = Math.floor(nperseg / 2) + 1;
  const psd = new Float64Array(nFreq);
  const seg = new Float64Array(nperseg);
  for (let s = 0; s < nSeg; s++) {
    const start = s * step;
    let m = 0;
    for (let i = 0; i < nperseg; i++) m += x[start + i];
    m /= nperseg;
    for (let i = 0; i < nperseg; i++) seg[i] = (x[start + i] - m) * win[i];
    const { re, im } = rfft(seg);
    for (let k = 0; k < nFreq; k++) {
      let p = (re[k] * re[k] + im[k] * im[k]) * scale;
      if (k > 0 && (nperseg % 2 === 1 || k < nFreq - 1)) p *= 2;
      psd[k] += p;
    }
  }
  for (let k = 0; k < nFreq; k++) psd[k] /= nSeg;
  return { freqs: rfftfreq(nperseg, 1 / fs), psd };
}

/** Like welch, but computes only the frequencies between low and high (the others stay 0): much faster
 *  when only one band is needed (bandpower of the Tug of War, 4 times for every sample). */
export function welchBand(x, fs, nperseg, low, high) {
  nperseg = Math.trunc(nperseg);
  if (nperseg > x.length) nperseg = x.length;
  const win = periodicHann(nperseg);
  let sum2 = 0;
  for (let i = 0; i < nperseg; i++) sum2 += win[i] * win[i];
  const scale = 1 / (fs * sum2);
  const noverlap = Math.floor(nperseg / 2);
  const step = nperseg - noverlap;
  const nSeg = Math.floor((x.length - noverlap) / step);
  const freqs = rfftfreq(nperseg, 1 / fs);
  const nFreq = freqs.length;
  const bins = [];
  for (let k = 0; k < nFreq; k++) if (freqs[k] >= low && freqs[k] <= high) bins.push(k);
  const psd = new Float64Array(nFreq);
  const { cos, sin } = twiddles(nperseg);
  const seg = new Float64Array(nperseg);
  for (let s = 0; s < nSeg; s++) {
    const start = s * step;
    let m = 0;
    for (let i = 0; i < nperseg; i++) m += x[start + i];
    m /= nperseg;
    for (let i = 0; i < nperseg; i++) seg[i] = (x[start + i] - m) * win[i];
    for (const k of bins) {
      let sr = 0;
      let si = 0;
      for (let t = 0, idx = 0; t < nperseg; t++, idx = (idx + k) % nperseg) {
        sr += seg[t] * cos[idx];
        si -= seg[t] * sin[idx];
      }
      let p = (sr * sr + si * si) * scale;
      if (k > 0 && (nperseg % 2 === 1 || k < nFreq - 1)) p *= 2;
      psd[k] += p;
    }
  }
  for (const k of bins) psd[k] /= nSeg;
  return { freqs, psd };
}

/** scipy.integrate.simpson(y, dx=dx) (scipy 1.14: with an even number of points it corrects the last
 *  interval following Cartwright; with 2 points it uses trapezoids). */
export function simpson(y, dx) {
  const n = y.length;
  const base = (end) => {
    let s = 0;
    for (let i = 0; i < end; i += 2) s += y[i] + 4.0 * y[i + 1] + y[i + 2];
    return (s * dx) / 3.0;
  };
  if (n % 2 === 1) return base(n - 2);
  if (n === 2) return 0.5 * dx * (y[1] + y[0]);
  let result = base(n - 3);
  const alpha = (2 * dx ** 2 + 3 * dx * dx) / (6 * (dx + dx));
  const beta = (dx ** 2 + 3.0 * dx * dx) / (6 * dx);
  const eta = (1 * dx ** 3) / (6 * dx * (dx + dx));
  result += alpha * y[n - 1] + beta * y[n - 2] - eta * y[n - 3];
  return result;
}

// ---------------------------------------------------------------- peaks (scipy.signal, scipy.ndimage)

/** scipy.ndimage.uniform_filter1d(x, size, mode="nearest") with the same algorithm (running sum). */
export function uniformFilterNearest(x, size) {
  const n = x.length;
  const size1 = Math.floor(size / 2);
  const size2 = size - size1 - 1;
  const ext = new Float64Array(n + size1 + size2);
  for (let i = 0; i < size1; i++) ext[i] = x[0];
  ext.set(x, size1);
  for (let i = 0; i < size2; i++) ext[size1 + n + i] = x[n - 1];
  const out = new Float64Array(n);
  let tmp = 0.0;
  for (let i = 0; i < size; i++) tmp += ext[i];
  tmp /= size;
  out[0] = tmp;
  for (let i = 1; i < n; i++) {
    tmp += (ext[i + size - 1] - ext[i - 1]) / size;
    out[i] = tmp;
  }
  return out;
}

/** scipy.signal.find_peaks(x, prominence=(None, None)): local maxima (in the middle of plateaus) and prominences. */
export function findPeaks(x) {
  const peaks = [];
  let i = 1;
  const iMax = x.length - 1;
  while (i < iMax) {
    if (x[i - 1] < x[i]) {
      let ahead = i + 1;
      while (ahead < iMax && x[ahead] === x[i]) ahead++;
      if (x[ahead] < x[i]) {
        peaks.push(Math.floor((i + ahead - 1) / 2));
        i = ahead;
      }
    }
    i++;
  }
  const prominences = peaks.map((p) => {
    let left = x[p];
    for (let j = p; j >= 0 && x[j] <= x[p]; j--) if (x[j] < left) left = x[j];
    let right = x[p];
    for (let j = p; j <= x.length - 1 && x[j] <= x[p]; j++) if (x[j] < right) right = x[j];
    return x[p] - Math.max(left, right);
  });
  return { peaks, prominences };
}

/** neurokit2.ecg_findpeaks(signal, sampling_rate, method="neurokit") (neurokit2 0.2.10). */
export function ecgPeaksNeurokit(signal, fs) {
  const smoothwindow = 0.1;
  const avgwindow = 0.75;
  const gradthreshweight = 1.5;
  const minlenweight = 0.4;
  const mindelay = rint(fs * 0.3);
  const grad = gradient(signal);
  const absgrad = grad.map(Math.abs);
  const smoothgrad = uniformFilterNearest(absgrad, Math.trunc(rint(smoothwindow * fs)));
  const avggrad = uniformFilterNearest(smoothgrad, Math.trunc(rint(avgwindow * fs)));
  const qrs = new Uint8Array(signal.length);
  for (let i = 0; i < signal.length; i++) qrs[i] = smoothgrad[i] > gradthreshweight * avggrad[i] ? 1 : 0;
  const starts = [];
  let ends = [];
  for (let i = 0; i < qrs.length - 1; i++) {
    if (!qrs[i] && qrs[i + 1]) starts.push(i);
    if (qrs[i] && !qrs[i + 1]) ends.push(i);
  }
  if (starts.length === 0) return [];
  ends = ends.filter((f) => f > starts[0]);
  const numQrs = Math.min(starts.length, ends.length);
  let sumLen = 0;
  for (let i = 0; i < numQrs; i++) sumLen += ends[i] - starts[i];
  const minLen = (sumLen / numQrs) * minlenweight; // numpy: mean of an empty vector = NaN
  const peaks = [0];
  for (let i = 0; i < numQrs; i++) {
    const start = starts[i];
    const end = ends[i];
    if (end - start < minLen) continue;
    const { peaks: locmax, prominences } = findPeaks(signal.subarray(start, end));
    if (locmax.length > 0) {
      let best = 0;
      for (let j = 1; j < prominences.length; j++) if (prominences[j] > prominences[best]) best = j;
      const peak = start + locmax[best];
      if (peak - peaks[peaks.length - 1] > mindelay) peaks.push(peak);
    }
  }
  peaks.shift();
  return peaks;
}
