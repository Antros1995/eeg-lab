"""Interactive reports to open in the browser: a single HTML file that works offline.

It contains a small chart engine (SVG + JavaScript, no external libraries) with:
- a vertical line that follows the mouse and a box with the values explained in words;
- a clickable legend to hide/show the curves;
- markers on the important moments (e.g. distractions) with their explanation;
- charts synchronised on the same time axis;
- a "Show the numbers" button (table) for every chart; keyboard: left/right arrows.
Colours: palette checked for colour blindness, automatic light and dark theme.
"""
import html as html_lib
import json

from .lang import ITALIAN, LANG, tr

CSS = r"""
:root {
  color-scheme: light;
  --page: #f9f9f9; --surface: #ffffff; --text: #191919; --text-2: #666666;
  --grid: #e7e7e7; --axis: #c2c2c2; --border: rgba(11,11,11,0.10);
  --s1: #257de0; --s2: #f47230; --s3: #00b894; --neutral: #7a7a7a;
  --warning: #fbb315; --warning-text: #8a5a00; --good: #0aac23; --good-text: #006c10; --critical: #dc3c3d;
  --shadow: 0 6px 20px rgba(0,0,0,0.12);
}
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) {
    color-scheme: dark;
    --page: #0b0b0b; --surface: #191919; --text: #efefef; --text-2: #9c9c9c;
    --grid: #303030; --axis: #474747; --border: rgba(255,255,255,0.10);
    --s1: #338ced; --s2: #e76624; --s3: #00a888; --neutral: #a3a3a3;
    --warning-text: #fbb315; --good-text: #53c556; --shadow: 0 6px 20px rgba(0,0,0,0.5);
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --page: #0b0b0b; --surface: #191919; --text: #efefef; --text-2: #9c9c9c;
  --grid: #303030; --axis: #474747; --border: rgba(255,255,255,0.10);
  --s1: #338ced; --s2: #e76624; --s3: #00a888; --neutral: #a3a3a3;
  --warning-text: #fbb315; --good-text: #53c556; --shadow: 0 6px 20px rgba(0,0,0,0.5);
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--text);
       font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 980px; margin: 0 auto; padding: 28px 16px 56px; }
h1 { font-size: 28px; margin: 0 0 4px; }
h2 { font-size: 20px; margin: 0 0 6px; }
h3 { font-size: 16px; margin: 18px 0 6px; }
p { margin: 6px 0; }
.subtitle { color: var(--text-2); margin-bottom: 18px; }
.dim { color: var(--text-2); }
.warning-band { background: var(--surface); border: 1px solid var(--warning); border-radius: 10px; padding: 8px 12px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
        padding: 20px 22px; margin: 16px 0; }
.explain { color: var(--text-2); font-size: 14px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin: 16px 0; }
.tile { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; }
.tile .label { color: var(--text-2); font-size: 13px; }
.tile .value { font-size: 30px; font-weight: 600; line-height: 1.25; margin: 2px 0; }
.tile .note { color: var(--text-2); font-size: 13px; }
.in-short { list-style: none; padding: 0; margin: 6px 0 0; }
.in-short li { display: flex; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--grid); }
.in-short li:last-child { border-bottom: none; }
.icon { flex: 0 0 22px; text-align: center; font-weight: 700; }
.icon.good { color: var(--good-text); } .icon.warning { color: var(--warning-text); }
.icon.info { color: var(--text-2); }
.chart { position: relative; margin-top: 10px; }
.plot { outline: none; border-radius: 8px; }
.plot:focus-visible { box-shadow: 0 0 0 2px var(--s1); }
.plot svg { display: block; overflow: visible; }
.plot svg text { fill: var(--text-2); font-size: 12px; font-variant-numeric: tabular-nums; }
.gridline { stroke: var(--grid); stroke-width: 1; }
.axis { stroke: var(--axis); stroke-width: 1; }
.line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.threshold { stroke: var(--warning); stroke-width: 1.5; stroke-dasharray: 5 4; }
.plot svg text.threshold-label { fill: var(--warning-text); font-size: 12px; font-weight: 600; }
.zone { fill: var(--warning); opacity: 0.22; }
.marker { stroke: var(--text-2); stroke-width: 1; opacity: 0.55; }
.sign { cursor: help; outline: none; }
.sign-dot { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.5; }
.sign:hover .sign-dot, .sign:focus .sign-dot { fill: var(--text); stroke: var(--text); }
.plot svg text.sign-text { font-size: 10px; font-weight: 700; fill: var(--text); pointer-events: none; }
.sign:hover text.sign-text, .sign:focus text.sign-text { fill: var(--surface); }
.crosshair { stroke: var(--text-2); stroke-width: 1; }
.point { stroke: var(--surface); stroke-width: 2; }
.plot svg text.direct { fill: var(--text); font-size: 12px; }
.legend { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 6px; }
.legend button { display: inline-flex; align-items: center; gap: 7px; font: inherit; font-size: 13px;
                 color: var(--text); background: transparent; border: 1px solid var(--border);
                 border-radius: 999px; padding: 3px 11px 3px 9px; cursor: pointer; }
.legend button[aria-pressed="false"] { color: var(--text-2); opacity: 0.55; }
.legend button[aria-pressed="false"] .key { opacity: 0.35; }
.key { display: inline-block; width: 16px; height: 3px; border-radius: 2px; }
.tooltip { position: absolute; z-index: 5; pointer-events: none; opacity: 0; transition: opacity 0.08s;
           background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow);
           border-radius: 10px; padding: 9px 12px; font-size: 13px; min-width: 190px; max-width: 300px; }
.tt-title { color: var(--text-2); margin-bottom: 4px; }
.tt-row { display: flex; align-items: center; gap: 8px; padding: 1px 0; }
.tt-row strong { font-size: 15px; min-width: 42px; }
.tt-name { color: var(--text-2); }
.tt-key { flex: 0 0 12px; height: 3px; border-radius: 2px; }
.tt-note { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--grid); }
.tt-note.warning { color: var(--warning-text); font-weight: 600; }
.tt-note.good { color: var(--good-text); font-weight: 600; }
.show-table { font: inherit; font-size: 13px; color: var(--s1); background: none; border: none;
              padding: 6px 0 0; cursor: pointer; }
.table-box { max-height: 340px; overflow: auto; margin-top: 6px; }
.scroll { overflow-x: auto; }
.scroll table { min-width: 520px; }
code { overflow-wrap: anywhere; }
table { border-collapse: collapse; width: 100%; font-size: 14px; font-variant-numeric: tabular-nums; }
th, td { padding: 6px 8px; border-bottom: 1px solid var(--grid); text-align: right; }
th { color: var(--text-2); font-weight: 600; position: sticky; top: 0; background: var(--surface); }
th:first-child, td:first-child { text-align: left; }
td.warning { color: var(--warning-text); font-weight: 600; }
.glossary dt { font-weight: 600; margin-top: 10px; }
.glossary dd { margin: 2px 0 0; color: var(--text-2); }
.details summary { cursor: pointer; font-weight: 600; }
.details ul { color: var(--text-2); }
code { background: var(--page); border: 1px solid var(--border); border-radius: 4px; padding: 0 4px; font-size: 13px; }
@media (max-width: 560px) { .tile .value { font-size: 26px; } .card { padding: 16px; } }
"""

# Texts used by the chart engine, in the interface language
LABELS = {
    "locale": tr("en-GB", "it-IT"),
    "legendTip": tr("Click to hide or show this curve", "Clicca per nascondere o mostrare questa curva"),
    "showNumbers": tr("Show the numbers ▾", "Mostra i numeri ▾"),
    "hideNumbers": tr("Hide the numbers ▴", "Nascondi i numeri ▴"),
}

JS = r"""
(function () {
"use strict";
const SVGNS = "http://www.w3.org/2000/svg";
const fmt = (v, d) => Number(v).toLocaleString(L.locale, {minimumFractionDigits: d || 0, maximumFractionDigits: d || 0});
const minSec = m => { const s = Math.max(0, Math.round(m * 60)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
window.fmt = fmt; window.minSec = minSec;

function S(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function H(tag, attrs, text) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
function ticks(min, max, n) {
  const span = (max - min) || 1, rough = span / Math.max(1, n);
  const mag = Math.pow(10, Math.floor(Math.log10(rough))), r = rough / mag;
  const step = (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) out.push(Math.round(v / step) * step || 0);
  return out;
}
const groups = {};

window.table = function (t) {
  const tb = H("table"), thead = H("thead"), tr = H("tr"), body = H("tbody");
  t.columns.forEach(c => tr.appendChild(H("th", null, c)));
  thead.appendChild(tr); tb.appendChild(thead);
  t.rows.forEach(r => {
    const row = H("tr");
    r.forEach(c => {
      const td = H("td", null, typeof c === "object" && c !== null ? c.text : c);
      if (c && c.cls) td.className = c.cls;
      row.appendChild(td);
    });
    body.appendChild(row);
  });
  tb.appendChild(body);
  return tb;
};

window.lineChart = function (container, cfg) {
  const HEIGHT = cfg.height || 250;
  const M = {l: 48, r: cfg.directLabels ? 64 : 18, t: 22, b: 36};
  const X = cfg.x, hidden = new Set();
  const fig = H("div", {class: "chart"});
  container.appendChild(fig);
  if (cfg.series.length > 1) {
    const leg = H("div", {class: "legend"});
    cfg.series.forEach(s => {
      const b = H("button", {type: "button", "aria-pressed": "true", title: L.legendTip});
      const k = H("span", {class: "key"}); k.style.background = s.colour;
      b.appendChild(k); b.appendChild(document.createTextNode(s.name));
      b.addEventListener("click", () => {
        if (hidden.has(s.id)) { hidden.delete(s.id); b.setAttribute("aria-pressed", "true"); }
        else if (hidden.size < cfg.series.length - 1) { hidden.add(s.id); b.setAttribute("aria-pressed", "false"); }
        width = 0; draw();
      });
      leg.appendChild(b);
    });
    fig.appendChild(leg);
  }
  const area = H("div", {class: "plot", tabindex: "0", role: "img", "aria-label": cfg.description || ""});
  fig.appendChild(area);
  const tip = H("div", {class: "tooltip", "aria-hidden": "true"});
  fig.appendChild(tip);
  let g = null, index = null, width = 0;

  function draw() {
    const W = Math.max(260, area.clientWidth);
    if (W === width && g) return;
    width = W;
    area.textContent = "";
    const svg = S("svg", {width: W, height: HEIGHT, viewBox: "0 0 " + W + " " + HEIGHT}, area);
    const vis = cfg.series.filter(s => !hidden.has(s.id));
    let yMin = cfg.yMin != null ? cfg.yMin : 0, yMax = cfg.yMax;
    if (yMax == null) {
      yMax = Math.max(...vis.map(s => Math.max(...s.values.filter(v => v != null))));
      if (cfg.threshold) yMax = Math.max(yMax, cfg.threshold.value);
      yMax = yMax * 1.1;
    }
    const x0 = X[0], x1 = X[X.length - 1];
    const px = v => M.l + (v - x0) / ((x1 - x0) || 1) * (W - M.l - M.r);
    const py = v => HEIGHT - M.b - (v - yMin) / ((yMax - yMin) || 1) * (HEIGHT - M.t - M.b);
    ticks(yMin, yMax, 4).forEach(t => {
      S("line", {x1: M.l, x2: W - M.r, y1: py(t), y2: py(t), class: "gridline"}, svg);
      S("text", {x: M.l - 8, y: py(t) + 4, "text-anchor": "end"}, svg).textContent = cfg.formatY(t);
    });
    S("line", {x1: M.l, x2: W - M.r, y1: HEIGHT - M.b, y2: HEIGHT - M.b, class: "axis"}, svg);
    ticks(x0, x1, Math.max(3, Math.floor((W - M.l - M.r) / 70))).forEach(t => {
      S("text", {x: px(t), y: HEIGHT - M.b + 18, "text-anchor": "middle"}, svg).textContent = cfg.formatX ? cfg.formatX(t) : fmt(t);
    });
    if (cfg.titleX) S("text", {x: W - M.r, y: HEIGHT - 2, "text-anchor": "end"}, svg).textContent = cfg.titleX;
    if (cfg.threshold) {
      const ys = py(cfg.threshold.value);
      if (cfg.shadeAbove) {
        const id = "clip" + Math.random().toString(36).slice(2);
        const clip = S("clipPath", {id: id}, S("defs", {}, svg));
        S("rect", {x: M.l, y: M.t - 10, width: W - M.l - M.r, height: Math.max(0, ys - M.t + 10)}, clip);
        vis.forEach(s => {
          let d = "", on = false, first = null, last = null;
          s.values.forEach((v, i) => { if (v == null) return; const x = px(X[i]); d += (on ? "L" : "M") + x.toFixed(1) + " " + py(v).toFixed(1); on = true; if (first == null) first = x; last = x; });
          if (on) S("path", {d: d + "L" + last.toFixed(1) + " " + ys + "L" + first.toFixed(1) + " " + ys + "Z", class: "zone", "clip-path": "url(#" + id + ")"}, svg);
        });
      }
      S("line", {x1: M.l, x2: W - M.r, y1: ys, y2: ys, class: "threshold"}, svg);
      S("text", {x: M.l + 6, y: ys - 6, class: "threshold-label"}, svg).textContent = cfg.threshold.label;
    }
    (cfg.markers || []).forEach(mk => S("line", {x1: px(mk.x), x2: px(mk.x), y1: M.t, y2: HEIGHT - M.b, class: "marker"}, svg));
    vis.forEach(s => {
      let d = "", on = false;
      s.values.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? "L" : "M") + px(X[i]).toFixed(1) + " " + py(v).toFixed(1); on = true; });
      S("path", {d: d, class: "line", stroke: s.colour}, svg);
    });
    if (cfg.directLabels && vis.length <= 4) {
      const ends = vis.map(s => { let i = s.values.length - 1; while (i > 0 && s.values[i] == null) i--; return {s: s, y: py(s.values[i])}; })
                      .sort((a, b) => a.y - b.y);
      if (ends.every((f, i) => i === 0 || f.y - ends[i - 1].y >= 15))
        ends.forEach(f => { S("text", {x: W - M.r + 8, y: f.y + 4, class: "direct"}, svg).textContent = f.s.shortName || f.s.name; });
    }
    const cross = S("line", {y1: M.t, y2: HEIGHT - M.b, class: "crosshair", visibility: "hidden"}, svg);
    const points = vis.map(s => S("circle", {r: 4.5, class: "point", fill: s.colour, visibility: "hidden"}, svg));
    (cfg.markers || []).forEach(mk => {
      const x = px(mk.x);
      const gr = S("g", {class: "sign", tabindex: "0", role: "button", "aria-label": mk.title + ". " + mk.text}, svg);
      S("rect", {x: x - 13, y: M.t - 14, width: 26, height: HEIGHT - M.t - M.b + 14, fill: "transparent"}, gr);
      S("circle", {cx: x, cy: M.t - 4, r: 9, class: "sign-dot"}, gr);
      S("text", {x: x, y: M.t - 0.5, "text-anchor": "middle", class: "sign-text"}, gr).textContent = mk.short;
      const open = () => { fill({title: mk.title, rows: [], notes: [{text: mk.text}]}); place(x); hideCross(); };
      gr.addEventListener("pointerenter", open); gr.addEventListener("focus", open);
      gr.addEventListener("pointerleave", hide); gr.addEventListener("blur", hide);
    });
    g = {px: px, py: py, W: W, cross: cross, points: points, vis: vis};
  }

  function nearest(xv) {
    let best = 0, distance = Infinity;
    for (let i = 0; i < X.length; i++) { const d = Math.abs(X[i] - xv); if (d < distance) { distance = d; best = i; } }
    return best;
  }
  function highlight(i, withTooltip) {
    index = i;
    if (!g) return;
    const x = g.px(X[i]);
    g.cross.setAttribute("x1", x); g.cross.setAttribute("x2", x); g.cross.setAttribute("visibility", "visible");
    g.vis.forEach((s, k) => {
      const v = s.values[i], p = g.points[k];
      if (v == null) { p.setAttribute("visibility", "hidden"); return; }
      p.setAttribute("cx", x); p.setAttribute("cy", g.py(v)); p.setAttribute("visibility", "visible");
    });
    if (withTooltip) { fill(cfg.tooltip(i, g.vis)); place(x); } else tip.style.opacity = 0;
  }
  function fill(c) {
    tip.textContent = "";
    tip.appendChild(H("div", {class: "tt-title"}, c.title));
    (c.rows || []).forEach(r => {
      const row = H("div", {class: "tt-row"}), k = H("span", {class: "tt-key"});
      k.style.background = r.colour || "var(--text-2)";
      row.appendChild(k); row.appendChild(H("strong", null, r.value)); row.appendChild(H("span", {class: "tt-name"}, r.name));
      tip.appendChild(row);
    });
    (c.notes || []).forEach(n => tip.appendChild(H("div", {class: "tt-note" + (n.type ? " " + n.type : "")}, n.text)));
  }
  function place(x) {
    tip.style.opacity = 1;
    const w = tip.offsetWidth;
    let left = x + 16;
    if (left + w > fig.clientWidth) left = x - w - 16;
    tip.style.left = Math.max(0, left) + "px";
    tip.style.top = (area.offsetTop + M.t + 4) + "px";
  }
  function hideCross() {
    if (!g) return;
    g.cross.setAttribute("visibility", "hidden");
    g.points.forEach(p => p.setAttribute("visibility", "hidden"));
  }
  function hide() { tip.style.opacity = 0; hideCross(); }
  function sync(i) {
    if (!cfg.group) return;
    (groups[cfg.group] || []).forEach(o => { if (o !== api) { if (i == null) o.hide(); else o.showX(X[i]); } });
  }
  area.addEventListener("pointermove", e => {
    if (e.target.closest && e.target.closest(".sign")) return;
    const r = area.getBoundingClientRect();
    const xv = X[0] + (e.clientX - r.left - M.l) / (g.W - M.l - M.r) * (X[X.length - 1] - X[0]);
    const i = nearest(xv);
    highlight(i, true); sync(i);
  });
  area.addEventListener("pointerleave", () => { hide(); sync(null); });
  area.addEventListener("focus", () => { highlight(index == null ? 0 : index, true); sync(index); });
  area.addEventListener("blur", () => { hide(); sync(null); });
  area.addEventListener("keydown", e => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? 1 : -1;
    const i = Math.max(0, Math.min(X.length - 1, (index == null ? 0 : index) + step));
    highlight(i, true); sync(i);
  });
  const api = {hide: hide, showX: xv => highlight(nearest(xv), false)};
  if (cfg.group) (groups[cfg.group] = groups[cfg.group] || []).push(api);
  if (cfg.table) {
    const b = H("button", {type: "button", class: "show-table", "aria-expanded": "false"}, L.showNumbers);
    const box = H("div", {class: "table-box"});
    box.hidden = true;
    b.addEventListener("click", () => {
      const open = box.hidden;
      box.hidden = !open;
      b.setAttribute("aria-expanded", String(open));
      b.textContent = open ? L.hideNumbers : L.showNumbers;
      if (open && !box.firstChild) box.appendChild(window.table(cfg.table));
    });
    fig.appendChild(b); fig.appendChild(box);
  }
  new ResizeObserver(() => draw()).observe(area);
  draw();
  return api;
};
})();
"""


def esc(text):
    """Text made safe inside HTML."""
    return html_lib.escape(str(text))


def number(v, decimals=0):
    """Number in the interface language (thousands separator and decimal point)."""
    if v is None:
        return "–"
    text = f"{v:,.{decimals}f}"
    if ITALIAN:
        return text.replace(",", "§").replace(".", ",").replace("§", ".")
    return text


def tile(label, value, note=""):
    return (f"<div class='tile'><div class='label'>{esc(label)}</div>"
            f"<div class='value'>{esc(value)}</div><div class='note'>{esc(note)}</div></div>")


def bullet(kind, text_html):
    """A row of the 'In short' box. kind: good, warning, info."""
    icons = {"good": "✓", "warning": "⚠", "info": "●"}
    names = {"good": tr("good", "bene"), "warning": tr("warning", "attenzione"), "info": tr("information", "informazione")}
    return (f"<li><span class='icon {kind}' role='img' aria-label='{names[kind]}'>{icons[kind]}</span>"
            f"<span>{text_html}</span></li>")


def page(title, body_html, data, script):
    """Complete page. `data` ends up as JSON inside the page; `script` uses it for the charts."""
    data_json = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    labels_json = json.dumps(LABELS, ensure_ascii=False)
    return f"""<!doctype html>
<html lang="{LANG}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<style>{CSS}</style></head>
<body><main>
{body_html}
</main>
<script type="application/json" id="data">{data_json}</script>
<script>const L = {labels_json};</script>
<script>{JS}</script>
<script>
"use strict";
const D = JSON.parse(document.getElementById("data").textContent);
{script}
</script>
</body></html>"""
