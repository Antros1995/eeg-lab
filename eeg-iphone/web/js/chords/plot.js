// Plots on <canvas> that imitate pyqtgraph (the Chords windows on the PC): same axes, same ticks
// (algorithm of AxisItem.tickSpacing), same automatic padding (ViewBox.suggestPadding), grid,
// title on top, axis labels, lines, points and bars. Long lines are reduced to
// minimum/maximum per pixel column (like setDownsampling "peak"): the drawing stays the same.

const all = new Set();
let requested = false;

function loop() {
  requested = false;
  for (const p of all) if (p.dirty && p.visible()) p.draw();
}

function request() {
  if (!requested) {
    requested = true;
    requestAnimationFrame(loop);
  }
}

const FONT = '-apple-system, "Segoe UI", system-ui, sans-serif';

/** pyqtgraph ViewBox.suggestPadding: between 0.02 and 0.1 depending on the size in pixels. */
function autoPadding(pixels) {
  return pixels > 0 ? Math.min(0.1, Math.max(0.02, 1 / Math.sqrt(pixels))) : 0.02;
}

/** pyqtgraph AxisItem.tickSpacing: tick levels [step, ...] from the largest. */
function tickSpacing(min, max, pixels) {
  const diff = Math.abs(max - min);
  if (!(diff > 0) || !(pixels > 0)) return [];
  const optimal = diff / Math.max(2, Math.log(pixels));
  const unit = 10 ** Math.floor(Math.log10(optimal));
  const intervals = [1, 2, 10, 20, 100].map((v) => v * unit);
  let i = 0;
  while (intervals[i + 1] <= optimal) i++;
  const levels = [intervals[i + 2], intervals[i + 1]];
  const maxTicks = pixels / Math.min(pixels / 20, 30);
  if (diff / intervals[i] <= maxTicks) levels.push(intervals[i]);
  return levels;
}

function formatTick(v, step) {
  const digits = Math.max(0, Math.ceil(-Math.log10(step)));
  const t = v.toFixed(digits);
  return t === "-0" ? "0" : t;
}

export class Plot {
  /**
   * @param {HTMLElement} container  the plot fills it completely
   * @param {object} o  background, foreground (axes and texts), title, left/bottom (axis labels),
   *   grid (0-1, 0 = none), x/y: fixed [min, max] or null (automatic), paddingX/paddingY: number or "auto",
   *   ticksX: [[value, text], ...] fixed ticks, formatY: (value, step) => text, axisTextColor,
   *   leftColor, titleColor, visible: () => bool,
   *   zoomY: true or {anchor: value that stays still} = vertical zoom (wheel, two fingers; double
   *   tap = back as it was), like setMouseEnabled(y=True) in pyqtgraph
   */
  constructor(container, o = {}) {
    this.o = { background: "#000", foreground: "#969696", grid: 0, x: null, y: null, paddingX: "auto",
      paddingY: "auto", ...o };
    this.series = [];
    this.container = container;
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText = "display:block;width:100%;height:100%";
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d");
    this.visible = o.visible || (() => true);
    this.dirty = true;
    this.observer = new ResizeObserver(() => this.update());
    this.observer.observe(container);
    this.zoom = 1;
    if (o.zoomY) this._enableZoom();
    all.add(this);
  }

  _enableZoom() {
    const c = this.canvas;
    c.style.touchAction = "pan-x";
    const change = (factor) => {
      this.zoom = Math.min(1000, Math.max(0.0005, this.zoom * factor));
      this.update();
    };
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      change(Math.exp(e.deltaY * 0.002));
    }, { passive: false });
    c.addEventListener("dblclick", () => {
      this.zoom = 1;
      this.update();
    });
    const fingers = new Map();
    let distance = null;
    const measure = () => {
      const [a, b] = [...fingers.values()];
      return Math.max(10, Math.abs(a.y - b.y));
    };
    c.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      fingers.set(e.pointerId, { y: e.clientY });
      if (fingers.size === 2) distance = measure();
    });
    c.addEventListener("pointermove", (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { y: e.clientY });
      if (fingers.size === 2 && distance) {
        const d = measure();
        change(distance / d);
        distance = d;
      }
    });
    const lift = (e) => {
      fingers.delete(e.pointerId);
      distance = null;
    };
    c.addEventListener("pointerup", lift);
    c.addEventListener("pointercancel", lift);
    let lastTap = 0;
    c.addEventListener("touchend", (e) => {
      if (e.touches.length) return;
      const t = performance.now();
      if (t - lastTap < 300) {
        this.zoom = 1;
        this.update();
      }
      lastTap = t;
    });
  }

  /** Line: {color, width}; then series.data(x, y) (x = null → 0, 1, 2, …). */
  line({ color = "#fff", width = 1 } = {}) {
    return this._add({ kind: "line", color, width });
  }

  /** Points: {border, fill, size} (pyqtgraph symbol='o', symbolPen, symbolBrush, symbolSize). */
  points({ border = "rgb(200,200,200)", fill = "rgb(50,50,150)", size = 10 } = {}) {
    return this._add({ kind: "points", border, fill, size });
  }

  /** Bars: {width, colors}; data(x, heights). */
  bars({ width = 0.5, colors = [] } = {}) {
    return this._add({ kind: "bars", width, colors });
  }

  _add(s) {
    s.x = null;
    s.y = new Float64Array(0);
    s.shown = true;
    s.data = (x, y) => {
      s.x = x;
      s.y = y;
      this.update();
    };
    s.show = (v) => {
      s.shown = v;
      this.update();
    };
    this.series.push(s);
    return s;
  }

  update() {
    this.dirty = true;
    request();
  }

  destroy() {
    all.delete(this);
    this.observer.disconnect();
    this.canvas.remove();
  }

  _dataLimits(axis) {
    let min = Infinity;
    let max = -Infinity;
    for (const s of this.series) {
      if (!s.shown || !s.y.length) continue;
      if (axis === "y") {
        for (const v of s.y) {
          if (v < min) min = v;
          if (v > max) max = v;
        }
        if (s.kind === "bars") {
          min = Math.min(min, 0);
          max = Math.max(max, 0);
        }
      } else if (s.x) {
        const half = s.kind === "bars" ? s.width / 2 : 0;
        for (const v of s.x) {
          if (v - half < min) min = v - half;
          if (v + half > max) max = v + half;
        }
      } else {
        min = Math.min(min, 0);
        max = Math.max(max, s.y.length - 1);
      }
    }
    if (!Number.isFinite(min)) return [0, 1];
    if (min === max) return [min - 0.5, max + 0.5];
    return [min, max];
  }

  _range(axis, pixels) {
    const fixed = this.o[axis];
    let [min, max] = fixed || this._dataLimits(axis);
    if (axis === "y" && this.zoom !== 1) {
      const still = this.o.zoomY?.anchor ?? (min + max) / 2; // the value that stays still
      [min, max] = [still + (min - still) * this.zoom, still + (max - still) * this.zoom];
    }
    let m = this.o[axis === "x" ? "paddingX" : "paddingY"];
    if (m === "auto") m = autoPadding(pixels);
    const d = (max - min) * m;
    return [min - d, max + d];
  }

  draw() {
    this.dirty = false;
    const ratio = window.devicePixelRatio || 1;
    const W = this.container.clientWidth;
    const H = this.container.clientHeight;
    if (!W || !H) return;
    if (this.canvas.width !== Math.round(W * ratio) || this.canvas.height !== Math.round(H * ratio)) {
      this.canvas.width = Math.round(W * ratio);
      this.canvas.height = Math.round(H * ratio);
    }
    const ctx = this.ctx;
    const o = this.o;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = o.background;
    ctx.fillRect(0, 0, W, H);

    const axisText = o.axisTextColor || o.foreground;
    const titleHeight = o.title ? 22 : 6;
    const bottomHeight = 20 + (o.bottom ? 16 : 0);
    const leftLabelWidth = o.left ? 18 : 0;
    ctx.font = `11px ${FONT}`;

    // the y axis first, to know how wide the tick text is
    const height = Math.max(10, H - titleHeight - bottomHeight);
    const [y0, y1] = this._range("y", height);
    const levelsY = tickSpacing(y0, y1, height);
    const ticksY = this._ticks(y0, y1, levelsY, height, () => 14, o.formatY);
    let textWidth = 0;
    for (const t of ticksY) if (t.text) textWidth = Math.max(textWidth, ctx.measureText(t.text).width);
    const left = leftLabelWidth + textWidth + 10;
    const width = Math.max(10, W - left - 10);
    const [x0, x1] = this._range("x", width);
    const ticksX = o.ticksX
      ? o.ticksX.map(([v, text]) => ({ v, text, level: 0 }))
      : this._ticks(x0, x1, tickSpacing(x0, x1, width), width, (t) => ctx.measureText(t).width + 8);

    const px = (v) => left + ((v - x0) / (x1 - x0)) * width;
    const py = (v) => titleHeight + (1 - (v - y0) / (y1 - y0)) * height;

    // grid
    if (o.grid > 0) {
      ctx.save();
      ctx.globalAlpha = o.grid;
      ctx.strokeStyle = o.foreground;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const t of ticksX) {
        const x = Math.round(px(t.v)) + 0.5;
        ctx.moveTo(x, titleHeight);
        ctx.lineTo(x, titleHeight + height);
      }
      for (const t of ticksY) {
        const y = Math.round(py(t.v)) + 0.5;
        ctx.moveTo(left, y);
        ctx.lineTo(left + width, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // data (clipped to the plot area)
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, titleHeight, width, height);
    ctx.clip();
    for (const s of this.series) {
      if (!s.shown || !s.y.length) continue;
      if (s.kind === "line") this._line(s, px, py, width);
      else if (s.kind === "points") this._points(s, px, py);
      else this._bars(s, px, py, y0, y1);
    }
    ctx.restore();

    // axes, ticks and numbers
    ctx.strokeStyle = o.foreground;
    ctx.fillStyle = axisText;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left - 0.5, titleHeight);
    ctx.lineTo(left - 0.5, titleHeight + height + 0.5);
    ctx.lineTo(left + width, titleHeight + height + 0.5);
    for (const t of ticksY) {
      const y = Math.round(py(t.v)) + 0.5;
      ctx.moveTo(left, y);
      ctx.lineTo(left + (t.level === 0 ? 5 : 3), y);
    }
    for (const t of ticksX) {
      const x = Math.round(px(t.v)) + 0.5;
      ctx.moveTo(x, titleHeight + height);
      ctx.lineTo(x, titleHeight + height - (t.level === 0 ? 5 : 3));
    }
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of ticksY) if (t.text) ctx.fillText(t.text, left - 4, py(t.v));
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const t of ticksX) if (t.text) ctx.fillText(t.text, px(t.v), titleHeight + height + 4);

    // axis labels and title
    ctx.font = `12px ${FONT}`;
    if (o.bottom) {
      ctx.textBaseline = "bottom";
      ctx.fillText(o.bottom, left + width / 2, H - 1);
    }
    if (o.left) {
      ctx.save();
      ctx.translate(12, titleHeight + height / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textBaseline = "middle";
      ctx.fillStyle = o.leftColor || axisText;
      ctx.fillText(o.left, 0, 0);
      ctx.restore();
    }
    if (o.title) {
      ctx.font = `13px ${FONT}`;
      ctx.fillStyle = o.titleColor || o.foreground;
      ctx.textBaseline = "middle";
      ctx.fillText(o.title, left + width / 2, 11);
    }
  }

  /**
   * The visible ticks and their numbers. Like pyqtgraph (AxisItem.generateDrawSpecs, textFillLimits):
   * the numbers of a level are written as long as the space taken by the texts stays under a limit that
   * goes down as the numbers increase. `space(text)` = pixels taken by a number.
   */
  _ticks(min, max, levels, pixels, space, format = formatTick) {
    const LIMITS = [[0, 0.8], [2, 0.6], [4, 0.4], [6, 0.2]];
    const ticks = [];
    const seen = new Set();
    let written = 0;
    let taken = 0;
    let enough = false;
    levels.forEach((step, level) => {
      const first = Math.ceil(min / step);
      const last = Math.floor(max / step);
      if (last - first > 200) return;
      const fresh = [];
      for (let k = first; k <= last; k++) {
        const v = k * step;
        const key = v.toPrecision(12);
        if (seen.has(key)) continue;
        seen.add(key);
        fresh.push({ v, level, text: format(v, step) });
      }
      let limit = 0.8;
      for (const [n, l] of LIMITS) if (written >= n) limit = l;
      const here = fresh.reduce((t, x) => t + space(x.text), 0);
      if (!enough && (taken + here) / pixels <= limit) {
        written += fresh.length;
        taken += here;
      } else {
        enough = true;
        for (const x of fresh) x.text = null;
      }
      ticks.push(...fresh);
    });
    return ticks;
  }

  _line(s, px, py, width) {
    const ctx = this.ctx;
    const n = s.y.length;
    const x = s.x;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (n > 3 * width) {
      // minimum and maximum per pixel column
      let column = null;
      let mn = 0;
      let mx = 0;
      let first = true;
      const close = () => {
        if (column === null) return;
        if (first) {
          ctx.moveTo(column, py(mn));
          first = false;
        } else ctx.lineTo(column, py(mn));
        ctx.lineTo(column, py(mx));
      };
      for (let i = 0; i < n; i++) {
        const c = Math.round(px(x ? x[i] : i));
        const v = s.y[i];
        if (c !== column) {
          close();
          column = c;
          mn = mx = v;
        } else {
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      close();
    } else {
      for (let i = 0; i < n; i++) {
        const X = px(x ? x[i] : i);
        const Y = py(s.y[i]);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      }
    }
    ctx.stroke();
  }

  _points(s, px, py) {
    const ctx = this.ctx;
    const r = s.size / 2;
    ctx.lineWidth = 1;
    for (let i = 0; i < s.y.length; i++) {
      ctx.beginPath();
      ctx.arc(px(s.x ? s.x[i] : i), py(s.y[i]), r, 0, 2 * Math.PI);
      if (s.fill) {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      if (s.border) {
        ctx.strokeStyle = s.border;
        ctx.stroke();
      }
    }
  }

  _bars(s, px, py, y0, y1) {
    const ctx = this.ctx;
    const base = py(Math.max(y0, Math.min(y1, 0)));
    for (let i = 0; i < s.y.length; i++) {
      const xc = s.x ? s.x[i] : i;
      const a = px(xc - s.width / 2);
      const b = px(xc + s.width / 2);
      const top = py(s.y[i]);
      ctx.fillStyle = s.colors[i % s.colors.length] || "#888";
      ctx.fillRect(a, Math.min(top, base), b - a, Math.abs(base - top));
      ctx.strokeStyle = this.o.foreground;
      ctx.lineWidth = 1;
      ctx.strokeRect(a, Math.min(top, base), b - a, Math.abs(base - top));
    }
  }
}

/** Repeats `step` every `ms` milliseconds (like QTimer.start(ms)); returns the function that stops it. */
export function timer(ms, step) {
  const id = setInterval(() => {
    try {
      step();
    } catch (e) {
      console.error(e);
    }
  }, ms);
  return () => clearInterval(id);
}

/** Creates an element with a style and a text and appends it to `parent`. */
export function element(parent, tag, style = "", text = "") {
  const el = document.createElement(tag);
  if (style) el.style.cssText = style;
  if (text) el.textContent = text;
  parent.appendChild(el);
  return el;
}

/** "The stream has stopped for more than 2 s" → the app closes, as on the PC. */
export class StreamWatch {
  constructor(last = null) {
    this.last = last;
  }
  data() {
    this.last = performance.now();
  }
  stopped() {
    return this.last !== null && performance.now() - this.last > 2000;
  }
}
