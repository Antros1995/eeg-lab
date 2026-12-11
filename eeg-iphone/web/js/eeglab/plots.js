// SVG charts for the results and the reports of the tiles (instead of the matplotlib figures of the PC).
// The classes svg-title, svg-axis, svg-grid, svg-border take their colors from the theme (app) or from the report.

import { esc } from "./report.js";

// palette of the PC charts (plots.py), validated for the reports
export const BLUE = "#257de0";
export const ORANGE = "#e76624";
export const GREEN = "#00a888";
export const RED = "#d93a3a";
export const PURPLE = "#8e5bd8";
export const GRAY = "#8e8e93";
export const YELLOW = "#e0a800";

/** "Nice" ticks between a and b (about n). */
export function ticks(a, b, n = 5) {
  const rawStep = (b - a) / Math.max(1, n);
  const p10 = 10 ** Math.floor(Math.log10(rawStep || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p10).find((p) => p >= rawStep) ?? 10 * p10;
  const values = [];
  for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-9; v += step) values.push(Number(v.toPrecision(12)));
  return { values, step };
}

const fmt = (v) => (Math.abs(v) >= 1000 ? v.toFixed(0) : String(Number(v.toPrecision(3))));

/**
 * Cartesian chart.
 * @param {object} o
 *   series: [{type: "line"|"points"|"area"|"steps", x, y, y2 (area: lower edge), color, width, dash,
 *            symbol: "o"|"x"|"v"|"|", radius, opacity, name}]
 *   spans: [{x0, x1, color, opacity, name}] (colored vertical zones)
 *   hlines: [{y, color, dash, name}] · vlines: [{x, color, dash}]
 *   title, xLabel, yLabel, xMin, xMax, yMin, yMax, width, height, logY
 */
export function svgPlot({ series = [], spans = [], hlines = [], vlines = [], title = "", xLabel = "",
  yLabel = "", xMin = null, xMax = null, yMin = null, yMax = null, width = 560, height = 250, logY = false }) {
  const ty = (v) => (logY ? Math.log10(Math.max(v, 1e-9)) : v);
  // limits
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const s of series) {
    for (let i = 0; i < s.x.length; i++) {
      const y = s.y[i];
      if (y === null || y === undefined || !Number.isFinite(y)) continue;
      x0 = Math.min(x0, s.x[i]);
      x1 = Math.max(x1, s.x[i]);
      y0 = Math.min(y0, ty(y));
      y1 = Math.max(y1, ty(y));
      if (s.y2) {
        y0 = Math.min(y0, ty(s.y2[i]));
        y1 = Math.max(y1, ty(s.y2[i]));
      }
    }
  }
  for (const o of hlines) {
    y0 = Math.min(y0, ty(o.y));
    y1 = Math.max(y1, ty(o.y));
  }
  for (const f of spans) {
    x0 = Math.min(x0, f.x0);
    x1 = Math.max(x1, f.x1);
  }
  if (!Number.isFinite(x0)) [x0, x1] = [0, 1];
  if (!Number.isFinite(y0)) [y0, y1] = [0, 1];
  if (xMin !== null) x0 = xMin;
  if (xMax !== null) x1 = xMax;
  if (!(x1 > x0)) x1 = x0 + 1;
  if (!(y1 > y0)) {
    y0 -= 1;
    y1 += 1;
  }
  const margin = (y1 - y0) * 0.06;
  y0 = yMin !== null ? ty(yMin) : y0 - margin;
  y1 = yMax !== null ? ty(yMax) : y1 + margin;

  // legend (under the chart, wraps)
  const items = [...series.filter((s) => s.name), ...spans.filter((f) => f.name), ...hlines.filter((o) => o.name)];
  const legendRows = [];
  let row = [];
  let used = 0;
  for (const v of items) {
    const w = 26 + v.name.length * 6.3;
    if (used + w > width - 60 && row.length) {
      legendRows.push(row);
      row = [];
      used = 0;
    }
    row.push([v, used]);
    used += w + 10;
  }
  if (row.length) legendRows.push(row);

  const ml = yLabel ? 58 : 48;
  const mr = 12;
  const mt = title ? 26 : 10;
  const mb = 36 + legendRows.length * 17;
  const w = width - ml - mr;
  const h = height - mt - mb;
  const px = (v) => ml + ((v - x0) / (x1 - x0)) * w;
  const py = (v) => mt + h - ((ty(v) - y0) / (y1 - y0)) * h;
  const pyRaw = (v) => mt + h - ((v - y0) / (y1 - y0)) * h;
  const clip = `c${Math.random().toString(36).slice(2, 9)}`;

  let body = "";
  for (const f of spans) {
    const a = Math.max(px(f.x0), ml);
    const b = Math.min(px(f.x1), ml + w);
    if (b > a) body += `<rect x="${a.toFixed(1)}" y="${mt}" width="${(b - a).toFixed(1)}" height="${h}" fill="${f.color}" fill-opacity="${f.opacity ?? 0.14}"/>`;
  }
  const tY = ticks(y0, y1, 4);
  const tX = ticks(x0, x1, 6);
  let axes = tY.values.map((v) => `<line x1="${ml}" x2="${ml + w}" y1="${pyRaw(v).toFixed(1)}" y2="${pyRaw(v).toFixed(1)}" class="svg-grid"/>
    <text x="${ml - 5}" y="${(pyRaw(v) + 4).toFixed(1)}" text-anchor="end" class="svg-axis">${logY ? `1e${fmt(v)}` : fmt(v)}</text>`).join("");
  axes += tX.values.map((v) => `<text x="${px(v).toFixed(1)}" y="${mt + h + 15}" text-anchor="middle" class="svg-axis">${fmt(v)}</text>`).join("");

  for (const s of series) {
    const color = s.color ?? BLUE;
    const dash = s.dash ? ` stroke-dasharray="${s.dash}"` : "";
    const type = s.type ?? "line";
    if (type === "area") {
      const up = [];
      const down = [];
      for (let i = 0; i < s.x.length; i++) {
        if (!Number.isFinite(s.y[i]) || !Number.isFinite(s.y2[i])) continue;
        up.push(`${px(s.x[i]).toFixed(1)},${py(s.y[i]).toFixed(1)}`);
        down.push(`${px(s.x[i]).toFixed(1)},${py(s.y2[i]).toFixed(1)}`);
      }
      body += `<polygon points="${up.join(" ")} ${down.reverse().join(" ")}" fill="${color}" fill-opacity="${s.opacity ?? 0.16}" stroke="none"/>`;
    } else if (type === "points") {
      const r = s.radius ?? 2.6;
      for (let i = 0; i < s.x.length; i++) {
        if (!Number.isFinite(s.y[i])) continue;
        const X = px(s.x[i]).toFixed(1);
        const Y = py(s.y[i]).toFixed(1);
        if (s.symbol === "x") {
          body += `<path d="M${X - r} ${Y - r}L${+X + r} ${+Y + r}M${X - r} ${+Y + r}L${+X + r} ${Y - r}" stroke="${color}" stroke-width="2"/>`;
        } else if (s.symbol === "v") {
          body += `<path d="M${X - r} ${Y - r}L${+X + r} ${Y - r}L${X} ${+Y + r}Z" fill="${color}"/>`;
        } else if (s.symbol === "|") {
          body += `<line x1="${X}" x2="${X}" y1="${Y - r}" y2="${+Y + r}" stroke="${color}" stroke-width="3"/>`;
        } else {
          body += `<circle cx="${X}" cy="${Y}" r="${r}" fill="${color}" fill-opacity="${s.opacity ?? 0.85}"/>`;
        }
      }
    } else {
      // line (with at most 2 points per pixel column) or steps; the gaps (null) break the line
      const pieces = [];
      let current = [];
      const columns = new Map();
      const flush = () => {
        for (const [c, [mn, mx]] of columns) current.push(mn === mx ? `${c},${mn.toFixed(1)}` : `${c},${mn.toFixed(1)} ${c},${mx.toFixed(1)}`);
        columns.clear();
      };
      let prev = null;
      for (let i = 0; i < s.x.length; i++) {
        const y = s.y[i];
        if (y === null || y === undefined || !Number.isFinite(y)) {
          flush();
          if (current.length) pieces.push(current);
          current = [];
          prev = null;
          continue;
        }
        const X = px(s.x[i]);
        const Y = py(y);
        if (type === "steps" && prev !== null) current.push(`${X.toFixed(1)},${prev.toFixed(1)}`);
        if (s.x.length > 2 * w && type !== "steps") {
          const c = Math.round(X);
          const v = columns.get(c);
          if (!v) columns.set(c, [Y, Y]);
          else {
            v[0] = Math.min(v[0], Y);
            v[1] = Math.max(v[1], Y);
          }
        } else {
          current.push(`${X.toFixed(1)},${Y.toFixed(1)}`);
        }
        prev = Y;
      }
      flush();
      if (current.length) pieces.push(current);
      for (const p of pieces) {
        body += `<polyline points="${p.join(" ")}" fill="none" stroke="${color}" stroke-width="${s.width ?? 1.6}"${dash} stroke-linejoin="round" stroke-linecap="round"/>`;
      }
    }
  }
  for (const o of hlines) {
    body += `<line x1="${ml}" x2="${ml + w}" y1="${py(o.y).toFixed(1)}" y2="${py(o.y).toFixed(1)}" stroke="${o.color ?? "#555"}" stroke-width="1.2"${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}/>`;
  }
  for (const v of vlines) {
    body += `<line x1="${px(v.x).toFixed(1)}" x2="${px(v.x).toFixed(1)}" y1="${mt}" y2="${mt + h}" stroke="${v.color ?? "#555"}" stroke-width="1"${v.dash ? ` stroke-dasharray="${v.dash}"` : ""}/>`;
  }

  let legend = "";
  legendRows.forEach((r, k) => {
    const y = height - 8 - (legendRows.length - 1 - k) * 17;
    for (const [v, x] of r) {
      const X = ml + x;
      let mark;
      if ("x0" in v) mark = `<rect x="${X}" y="${y - 9}" width="18" height="10" fill="${v.color}" fill-opacity="${v.opacity ?? 0.25}"/>`;
      else if (v.type === "points") mark = `<circle cx="${X + 9}" cy="${y - 4}" r="3.5" fill="${v.color}"/>`;
      else if (v.type === "area") mark = `<rect x="${X}" y="${y - 9}" width="18" height="10" fill="${v.color}" fill-opacity="0.3"/>`;
      else mark = `<line x1="${X}" x2="${X + 18}" y1="${y - 4}" y2="${y - 4}" stroke="${v.color ?? "#555"}" stroke-width="2.4"${v.dash ? ` stroke-dasharray="${v.dash}"` : ""}/>`;
      legend += `${mark}<text x="${X + 24}" y="${y}" class="svg-axis">${esc(v.name)}</text>`;
    }
  });

  return `<svg viewBox="0 0 ${width} ${height}" class="svg-plot" role="img" aria-label="${esc(title)}">
    ${title ? `<text x="${ml}" y="16" class="svg-title">${esc(title)}</text>` : ""}
    <defs><clipPath id="${clip}"><rect x="${ml}" y="${mt}" width="${w}" height="${h}"/></clipPath></defs>
    ${axes}
    <g clip-path="url(#${clip})">${body}</g>
    <rect x="${ml}" y="${mt}" width="${w}" height="${h}" fill="none" class="svg-border"/>
    <text x="${ml + w / 2}" y="${mt + h + 31}" text-anchor="middle" class="svg-axis">${esc(xLabel)}</text>
    ${yLabel ? `<text transform="translate(12 ${mt + h / 2}) rotate(-90)" text-anchor="middle" class="svg-axis">${esc(yLabel)}</text>` : ""}
    ${legend}
  </svg>`;
}

/**
 * Horizontal bars with the label on the left and the value on the right.
 * items: [{name, value, color, note}]; line: {x, text, color} (dashed reference line)
 */
export function svgHorizontalBars({ items, title = "", xLabel = "", line = null, width = 560, format = (v) => fmt(v) }) {
  const rowHeight = 24;
  const ml = Math.min(220, 12 + Math.max(...items.map((v) => v.name.length), 4) * 6.4);
  const mr = 120;
  const mt = title ? 30 : 10;
  const h = items.length * rowHeight;
  const height = mt + h + 34;
  const max = Math.max(...items.map((v) => v.value), line?.x ?? 0) * 1.05 || 1;
  const w = width - ml - mr;
  const px = (v) => ml + (v / max) * w;
  let body = "";
  items.forEach((v, k) => {
    const y = mt + k * rowHeight;
    body += `<text x="${ml - 8}" y="${y + 16}" text-anchor="end" class="svg-axis" style="font-size:12px">${esc(v.name)}</text>
      <rect x="${ml}" y="${y + 5}" width="${Math.max(1, px(v.value) - ml).toFixed(1)}" height="${rowHeight - 10}" rx="3" fill="${v.color ?? BLUE}"/>
      <text x="${(px(v.value) + 5).toFixed(1)}" y="${y + 16}" class="svg-axis" style="font-size:12px">${esc(format(v.value))}${v.note ? ` ${esc(v.note)}` : ""}</text>`;
  });
  const tX = ticks(0, max, 5);
  const axes = tX.values.map((v) => `<line x1="${px(v).toFixed(1)}" x2="${px(v).toFixed(1)}" y1="${mt}" y2="${mt + h}" class="svg-grid"/>
    <text x="${px(v).toFixed(1)}" y="${mt + h + 14}" text-anchor="middle" class="svg-axis">${fmt(v)}</text>`).join("");
  const ref = line
    ? `<line x1="${px(line.x).toFixed(1)}" x2="${px(line.x).toFixed(1)}" y1="${mt - 4}" y2="${mt + h}" stroke="${line.color ?? ORANGE}" stroke-width="1.4" stroke-dasharray="5 4"/>
       <text x="${(px(line.x) + 4).toFixed(1)}" y="${mt - 6}" class="svg-axis" style="fill:${line.color ?? ORANGE}">${esc(line.text ?? "")}</text>`
    : "";
  return `<svg viewBox="0 0 ${width} ${height}" class="svg-plot" role="img" aria-label="${esc(title)}">
    ${title ? `<text x="8" y="16" class="svg-title">${esc(title)}</text>` : ""}
    ${axes}${body}${ref}
    <text x="${ml + w / 2}" y="${height - 4}" text-anchor="middle" class="svg-axis">${esc(xLabel)}</text>
  </svg>`;
}

/** Histogram: counts in n intervals between min and max (numpy.histogram with bins=n). */
export function histogram(values, n = 20) {
  const mn = Math.min(...values);
  const mx = Math.max(...values);
  const binWidth = (mx - mn) / n || 1;
  const counts = new Array(n).fill(0);
  for (const v of values) counts[Math.min(n - 1, Math.floor((v - mn) / binWidth))] += 1;
  return { edges: Array.from({ length: n + 1 }, (_, i) => mn + i * binWidth), counts };
}

/** Histogram in SVG (like ax.hist), with an optional vertical line. */
export function svgHistogram({ values, n = 20, title = "", xLabel = "", color = BLUE, line = null, width = 560,
  height = 230 }) {
  const { edges, counts } = histogram(values, n);
  const x = [];
  const y = [];
  counts.forEach((c, i) => {
    x.push(edges[i], edges[i], edges[i + 1], edges[i + 1]);
    y.push(0, c, c, 0);
  });
  return svgPlot({
    title, xLabel, width, height, yMin: 0,
    series: [{ type: "area", x, y, y2: y.map(() => 0), color, opacity: 0.75 }],
    vlines: line ? [{ x: line.x, color: line.color ?? ORANGE }] : [],
    hlines: [],
    spans: [],
  }).replace("</svg>", line?.text
    ? `<text x="${width - 14}" y="${title ? 40 : 24}" text-anchor="end" class="svg-axis" style="fill:${line.color ?? ORANGE}">${esc(line.text)}</text></svg>`
    : "</svg>");
}
