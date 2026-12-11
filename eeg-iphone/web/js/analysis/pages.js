// Analysis section: the pages (complete HTML, with the chart engine of the interactive report).
// They open in an iframe inside the app window; a tap on a session sends a message to the
// window (parent.postMessage({action: "open", folder})).

import { esc, number, page, bullet, tile } from "../eeglab/report_web.js";
import { ITALIAN, tr } from "../lang.js";
import {
  FIELDS, SIGNATURE, STATE_ORDER, STATE_THRESHOLDS, STATES, differences, correlationStrength, trend, stretches,
} from "./calculations.js";

// ------------------------------------------------------------------ formats

const LOCALE = ITALIAN ? "it-IT" : "en-GB";
export const longDate = (d) => d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const mediumDate = (d) => d.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" });
export const shortDate = (d) => d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
export const time = (d) => d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });

/** Seconds → "m:ss". */
export function mmss(s) {
  if (s === null || s === undefined || !Number.isFinite(s)) return "–";
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

const pct = (v) => (v === null || v === undefined ? "–" : `${number(v)}%`);
const fieldValue = (field, v) => {
  if (v === null || v === undefined) return "–";
  const c = FIELDS[field];
  if (field === "longest_calm_s" || field === "settling_s") return mmss(v);
  return `${number(v, c.decimals)}${c.unit === "%" || c.unit.startsWith("/") ? c.unit : c.unit ? ` ${c.unit}` : ""}`;
};
const eyesText = (o) => (o === "aperti" ? tr("eyes open", "occhi aperti") : tr("eyes closed", "occhi chiusi"));
/** "sì" / "no" of the data format → word of the interface. */
const coffeeWord = (v) => (v === "sì" ? tr("yes", "sì") : v === "no" ? "no" : v);
const plural = (n, en1, enN, it1, itN) => tr(n === 1 ? en1 : enN, n === 1 ? it1 : itN);
const meditations = (n) => `${n} ${plural(n, "meditation", "meditations", "meditazione", "meditazioni")}`;
const distractionsText = (n) => `${n} ${plural(n, "distraction", "distractions", "distrazione", "distrazioni")}`;

// ------------------------------------------------------------------ style and helpers in the page

const STYLE = `<style>
:root { --st-calm: var(--s1); --st-active: var(--s3); --st-drowsy: var(--s2);
  --st-neutral: #d3d3d3; --st-muscles-bg: #ececec; --st-muscles-lines: #8a8a8a; --st-noisy: #c2c2c2; }
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) { --st-neutral: #444444; --st-muscles-bg: #262626; --st-muscles-lines: #a0a0a0; --st-noisy: #5a5a5a; }
}
:root[data-theme="dark"] { --st-neutral: #444444; --st-muscles-bg: #262626; --st-muscles-lines: #a0a0a0; --st-noisy: #5a5a5a; }
.chip { display: inline-block; width: 14px; height: 14px; border-radius: 4px; vertical-align: -2px; margin-right: 6px; flex: none; }
.chip.calm { background: var(--st-calm); } .chip.active { background: var(--st-active); }
.chip.drowsy { background: var(--st-drowsy); } .chip.neutral { background: var(--st-neutral); }
.chip.muscles { background: repeating-linear-gradient(45deg, var(--st-muscles-lines) 0 2px, var(--st-muscles-bg) 2px 5px); }
.chip.noisy { background: transparent; border: 1.5px dashed var(--st-noisy); }
.state-legend { list-style: none; padding: 0; margin: 12px 0 0; display: grid; gap: 8px; }
.state-legend li { display: flex; align-items: flex-start; gap: 4px; font-size: 14px; line-height: 1.35; }
.state-legend .amount { margin-left: auto; padding-left: 12px; font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
.state-legend .expl { color: var(--text-2); }
.simple-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0 0 6px; font-size: 13px; color: var(--text-2); }
.simple-legend .swatch { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
.clickable tbody tr { cursor: pointer; }
.clickable tbody tr:hover td { background: color-mix(in srgb, var(--s1) 8%, transparent); }
.link-button { appearance: none; border: 0; background: none; color: var(--s1); font: inherit; font-weight: 600; padding: 6px 0; cursor: pointer; }
.empty { text-align: center; color: var(--text-2); padding: 30px 10px; }
.more { color: var(--text-2); font-size: 13px; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
.row-label { font-size: 13px; font-weight: 600; fill: var(--text); }
.distraction-mark { fill: var(--text); }
.session-point { stroke: var(--surface); stroke-width: 2; }
</style>`;

/** Script shared by the pages with a strip of states or a chart per session (uses fmt, minSec and table of the engine). */
function helpers() {
  const T = {
    minutes: tr("minutes", "minuti"),
    minute: tr("minute ", "minuto "),
    fromTo: tr("from minute {a} to {b}", "dal minuto {a} al {b}"),
    nearDistraction: tr("▲ You reported a distraction near here", "▲ Qui vicino hai segnalato una distrazione"),
  };
  return String.raw`
const T = ${JSON.stringify(T)};
const NS = "http://www.w3.org/2000/svg";
function svgEl(tag, a, p) { const x = document.createElementNS(NS, tag); for (const k in a) x.setAttribute(k, a[k]); if (p) p.appendChild(x); return x; }
function htmlEl(tag, a, t) { const x = document.createElement(tag); if (a) for (const k in a) x.setAttribute(k, a[k]); if (t != null) x.textContent = t; return x; }
function niceStep(span, howMany) {
  const rough = span / Math.max(1, howMany), mag = Math.pow(10, Math.floor(Math.log10(rough || 1))), r = rough / mag;
  return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag;
}
function fillTip(tip, c) {
  tip.textContent = "";
  tip.appendChild(htmlEl("div", {class: "tt-title"}, c.title));
  (c.rows || []).forEach(r => {
    const row = htmlEl("div", {class: "tt-row"}), k = htmlEl("span", {class: "tt-key" + (r.chip ? " chip " + r.chip : "")});
    if (!r.chip) k.style.background = r.colour || "var(--text-2)";
    row.appendChild(k); row.appendChild(htmlEl("strong", null, r.value)); row.appendChild(htmlEl("span", {class: "tt-name"}, r.name || ""));
    tip.appendChild(row);
  });
  (c.notes || []).forEach(n => tip.appendChild(htmlEl("div", {class: "tt-note" + (n.type ? " " + n.type : "")}, n.text)));
}
function placeTip(tip, fig, area, x, y) {
  tip.style.opacity = 1;
  const w = tip.offsetWidth;
  let left = x + 16;
  if (left + w > fig.clientWidth) left = x - w - 16;
  tip.style.left = Math.max(0, left) + "px";
  tip.style.top = (area.offsetTop + y) + "px";
}
function openSession(folder) { parent.postMessage({action: "open", folder: folder}, "*"); }

/** Strips of the states over time: one row per session. */
window.stateStrip = function (container, cfg) {
  const fig = htmlEl("div", {class: "chart"}); container.appendChild(fig);
  const area = htmlEl("div", {class: "plot", tabindex: "0", role: "img", "aria-label": cfg.description || ""}); fig.appendChild(area);
  const tip = htmlEl("div", {class: "tooltip", "aria-hidden": "true"}); fig.appendChild(tip);
  const M = {l: 8, r: 8, t: 6, b: 28}, HEIGHT = 36, LABEL = cfg.rows.length > 1 ? 20 : 14, GAP = 12;
  let g = null, width = 0, cursor = null;
  function draw() {
    const W = Math.max(260, area.clientWidth);
    if (W === width && g) return;
    width = W; area.textContent = "";
    const H = M.t + cfg.rows.length * (LABEL + HEIGHT + GAP) - GAP + M.b;
    const svg = svgEl("svg", {width: W, height: H, viewBox: "0 0 " + W + " " + H}, area);
    const pat = svgEl("pattern", {id: "muscle-lines", patternUnits: "userSpaceOnUse", width: 6, height: 6, patternTransform: "rotate(45)"}, svgEl("defs", {}, svg));
    svgEl("rect", {width: 6, height: 6, fill: "var(--st-muscles-bg)"}, pat);
    svgEl("line", {x1: 1, y1: 0, x2: 1, y2: 6, stroke: "var(--st-muscles-lines)", "stroke-width": 2.2}, pat);
    const end = cfg.end || 1;
    const px = m => M.l + Math.max(0, Math.min(1, m / end)) * (W - M.l - M.r);
    const rows = [];
    cfg.rows.forEach((r, k) => {
      const y0 = M.t + k * (LABEL + HEIGHT + GAP) + LABEL;
      if (cfg.rows.length > 1 || r.name) svgEl("text", {x: M.l, y: y0 - 6, class: "row-label"}, svg).textContent = r.name || "";
      svgEl("rect", {x: M.l, y: y0, width: W - M.l - M.r, height: HEIGHT, rx: 4, fill: "var(--grid)", opacity: 0.35}, svg);
      r.stretches.forEach(t => {
        const x = px(t.from), w = Math.max(1, px(t.to) - x - 1);
        if (t.state === "noisy") svgEl("rect", {x: x + 0.75, y: y0 + 0.75, width: Math.max(0.5, w - 1.5), height: HEIGHT - 1.5, rx: 2, fill: "none", stroke: "var(--st-noisy)", "stroke-width": 1.5, "stroke-dasharray": "3 2"}, svg);
        else svgEl("rect", {x: x, y: y0, width: w, height: HEIGHT, rx: 2, fill: t.state === "muscles" ? "url(#muscle-lines)" : "var(--st-" + t.state + ")"}, svg);
      });
      (r.distractions || []).forEach(d => {
        const x = px(d);
        svgEl("path", {d: "M" + (x - 5) + " " + (y0 + HEIGHT + 9) + "L" + (x + 5) + " " + (y0 + HEIGHT + 9) + "L" + x + " " + (y0 + HEIGHT + 2) + "Z", class: "distraction-mark"}, svg);
      });
      rows.push({y0: y0, r: r});
    });
    const step = niceStep(end, Math.max(2, Math.floor((W - M.l - M.r) / 70)));
    for (let v = 0; v <= end + 1e-9; v += step) {
      const x = px(v);
      if (x > W - M.r - 50) continue; // leaves room for "minutes"
      svgEl("text", {x: x, y: H - 6, "text-anchor": v === 0 ? "start" : "middle"}, svg).textContent = fmt(v, step < 1 ? 1 : 0);
    }
    svgEl("text", {x: W - M.r, y: H - 6, "text-anchor": "end"}, svg).textContent = T.minutes;
    const cross = svgEl("line", {y1: M.t, y2: H - M.b + 4, class: "crosshair", visibility: "hidden"}, svg);
    g = {px: px, W: W, rows: rows, cross: cross, end: end};
  }
  function show(m, k) {
    if (!g) return;
    const row = g.rows[k]; if (!row) return;
    const t = row.r.stretches.find(x => m >= x.from && m <= x.to) || row.r.stretches[row.r.stretches.length - 1];
    if (!t) return;
    cursor = {m: m, k: k};
    const x = g.px(m);
    g.cross.setAttribute("x1", x); g.cross.setAttribute("x2", x); g.cross.setAttribute("visibility", "visible");
    const st = cfg.states[t.state];
    const notes = [{text: st.explain}];
    const near = (row.r.distractions || []).findIndex(d => Math.abs(d - m) <= 10 / 60);
    if (near >= 0) notes.push({type: "warning", text: T.nearDistraction});
    fillTip(tip, {title: (row.r.name ? row.r.name + " · " : "") + T.minute + minSec(m),
      rows: [{chip: t.state, value: st.name, name: T.fromTo.replace("{a}", minSec(t.from)).replace("{b}", minSec(t.to))}], notes: notes});
    placeTip(tip, fig, area, x, row.y0 + 4);
  }
  function hide() { tip.style.opacity = 0; if (g) g.cross.setAttribute("visibility", "hidden"); }
  area.addEventListener("pointermove", ev => {
    if (!g) return;
    const b = area.getBoundingClientRect(), y = ev.clientY - b.top;
    let k = g.rows.findIndex(r => y >= r.y0 - LABEL && y <= r.y0 + HEIGHT + GAP);
    if (k < 0) k = 0;
    const m = (ev.clientX - b.left - M.l) / (g.W - M.l - M.r) * g.end;
    show(Math.max(0, Math.min(g.end, m)), k);
  });
  area.addEventListener("pointerleave", hide);
  area.addEventListener("blur", hide);
  area.addEventListener("focus", () => show(cursor ? cursor.m : 0, cursor ? cursor.k : 0));
  area.addEventListener("keydown", ev => {
    if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(ev.key)) return;
    ev.preventDefault();
    const c = cursor || {m: 0, k: 0};
    if (ev.key === "ArrowRight") c.m = Math.min(g.end, c.m + 5 / 60);
    if (ev.key === "ArrowLeft") c.m = Math.max(0, c.m - 5 / 60);
    if (ev.key === "ArrowDown") c.k = Math.min(cfg.rows.length - 1, c.k + 1);
    if (ev.key === "ArrowUp") c.k = Math.max(0, c.k - 1);
    show(c.m, c.k);
  });
  new ResizeObserver(() => draw()).observe(area);
  draw();
};

/** One point per session, joined by a line: for the course over time. */
window.sessionChart = function (container, cfg) {
  const fig = htmlEl("div", {class: "chart"}); container.appendChild(fig);
  if (cfg.series.length > 1) {
    const leg = htmlEl("div", {class: "simple-legend"});
    cfg.series.forEach(s => { const v = htmlEl("span"); const k = htmlEl("span", {class: "swatch"}); k.style.background = s.colour; v.appendChild(k); v.appendChild(document.createTextNode(s.name)); leg.appendChild(v); });
    fig.appendChild(leg);
  }
  const area = htmlEl("div", {class: "plot", tabindex: "0", role: "img", "aria-label": cfg.description || ""}); fig.appendChild(area);
  const tip = htmlEl("div", {class: "tooltip", "aria-hidden": "true"}); fig.appendChild(tip);
  const HEIGHT = cfg.height || 220, M = {l: 46, r: 16, t: 16, b: 34}, n = cfg.labels.length;
  let g = null, width = 0, index = null;
  function draw() {
    const W = Math.max(260, area.clientWidth);
    if (W === width && g) return;
    width = W; area.textContent = "";
    const svg = svgEl("svg", {width: W, height: HEIGHT, viewBox: "0 0 " + W + " " + HEIGHT}, area);
    const all = [].concat(...cfg.series.map(s => s.values.filter(v => v != null)));
    let yMin = cfg.yMin != null ? cfg.yMin : Math.min(0, ...all);
    let yMax = cfg.yMax != null ? cfg.yMax : Math.max(1, ...all) * 1.1;
    const px = i => n === 1 ? (M.l + W - M.r) / 2 : M.l + 10 + i / (n - 1) * (W - M.l - M.r - 20);
    const py = v => HEIGHT - M.b - (v - yMin) / ((yMax - yMin) || 1) * (HEIGHT - M.t - M.b);
    const step = niceStep(yMax - yMin, 4);
    for (let v = Math.ceil(yMin / step) * step; v <= yMax + 1e-9; v += step) {
      svgEl("line", {x1: M.l, x2: W - M.r, y1: py(v), y2: py(v), class: "gridline"}, svg);
      svgEl("text", {x: M.l - 8, y: py(v) + 4, "text-anchor": "end"}, svg).textContent = cfg.formatY(v);
    }
    svgEl("line", {x1: M.l, x2: W - M.r, y1: HEIGHT - M.b, y2: HEIGHT - M.b, class: "axis"}, svg);
    const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((W - M.l - M.r) / 58))));
    for (let i = 0; i < n; i += every) svgEl("text", {x: px(i), y: HEIGHT - M.b + 18, "text-anchor": "middle"}, svg).textContent = cfg.labels[i];
    const cross = svgEl("line", {y1: M.t, y2: HEIGHT - M.b, class: "crosshair", visibility: "hidden"}, svg);
    cfg.series.forEach(s => {
      let d = "", on = false;
      s.values.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? "L" : "M") + px(i).toFixed(1) + " " + py(v).toFixed(1); on = true; });
      svgEl("path", {d: d, class: "line", stroke: s.colour}, svg);
    });
    cfg.series.forEach(s => s.values.forEach((v, i) => { if (v != null) svgEl("circle", {cx: px(i), cy: py(v), r: 4.5, fill: s.colour, class: "session-point"}, svg); }));
    g = {px: px, py: py, W: W, cross: cross};
  }
  function show(i) {
    if (!g || i == null) return;
    index = i;
    const x = g.px(i);
    g.cross.setAttribute("x1", x); g.cross.setAttribute("x2", x); g.cross.setAttribute("visibility", "visible");
    fillTip(tip, cfg.tooltip(i));
    placeTip(tip, fig, area, x, M.t + 4);
  }
  function nearest(ev) {
    const b = area.getBoundingClientRect(), x = ev.clientX - b.left;
    let best = 0, distance = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.abs(g.px(i) - x); if (d < distance) { distance = d; best = i; } }
    return best;
  }
  function hide() { tip.style.opacity = 0; if (g) g.cross.setAttribute("visibility", "hidden"); }
  area.addEventListener("pointermove", ev => { if (g) show(nearest(ev)); });
  area.addEventListener("pointerleave", hide);
  area.addEventListener("blur", hide);
  area.addEventListener("focus", () => show(index == null ? n - 1 : index));
  area.addEventListener("keydown", ev => {
    if (ev.key === "Enter" && index != null && cfg.click) { cfg.click(index); return; }
    if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
    ev.preventDefault();
    show(Math.max(0, Math.min(n - 1, (index == null ? n - 1 : index) + (ev.key === "ArrowRight" ? 1 : -1))));
  });
  if (cfg.click) area.addEventListener("click", ev => { if (g) cfg.click(nearest(ev)); });
  if (cfg.table) {
    const b = htmlEl("button", {type: "button", class: "show-table", "aria-expanded": "false"}, L.showNumbers);
    const c = htmlEl("div", {class: "table-box"}); c.hidden = true;
    b.addEventListener("click", () => { const opening = c.hidden; c.hidden = !opening; b.setAttribute("aria-expanded", String(opening));
      b.textContent = opening ? L.hideNumbers : L.showNumbers; if (opening && !c.firstChild) c.appendChild(table(cfg.table)); });
    fig.appendChild(b); fig.appendChild(c);
  }
  new ResizeObserver(() => draw()).observe(area);
  draw();
};

/** Table whose rows open a session. */
function sessionTable(container, t, folders) {
  const tb = table(t);
  tb.classList.add("clickable");
  [...tb.tBodies[0].rows].forEach((r, i) => { r.tabIndex = 0; r.addEventListener("click", () => openSession(folders[i]));
    r.addEventListener("keydown", ev => { if (ev.key === "Enter") openSession(folders[i]); }); });
  const s = htmlEl("div", {class: "scroll"}); s.appendChild(tb); container.appendChild(s);
}
`;
}

const STATE_NAMES = Object.fromEntries(Object.entries(STATES).map(([k, v]) => [k, { name: v.name, explain: v.explain }]));

function stateLegend(percentages, only = null) {
  const items = STATE_ORDER.filter((k) => !only || only.includes(k) || (percentages?.[k] ?? 0) > 0);
  return `<ul class='state-legend'>${items.map((k) => `<li><span class='chip ${k}'></span><span><b>${esc(STATES[k].name)}</b> ` +
    `<span class='expl'>${esc(STATES[k].explain)}</span></span>${percentages ? `<span class='amount'>${pct(percentages[k])}</span>` : ""}</li>`).join("")}</ul>`;
}

function stateRules(base, group) {
  const n = group.folders.length;
  const source = n > 1
    ? tr(`${n} meditations with the same signal and the same eyes (${number(base.windows)} moments of 10 s)`,
      `${n} meditazioni con lo stesso segnale e gli stessi occhi (${number(base.windows)} momenti da 10 s)`)
    : tr("only this meditation (it is the only one with this signal and these eyes): half of the time is necessarily above the usual",
      "solo questa meditazione (è l'unica con questo segnale e questi occhi): metà del tempo risulta per forza sopra il solito");
  const th = STATE_THRESHOLDS;
  return tr(`<details class='card details'><summary>How the states are calculated</summary>
<p class='explain'>Every 5 seconds the last 10 s of signal are looked at and the state is decided with these rules, in this order:</p>
<ul>
<li><b>Noisy signal</b>: in that minute the quality check was red.</li>
<li><b>Tense muscles</b>: muscle index (power 30-45 Hz / 1-30 Hz) of ${number(th.muscles, 2)} or more.</li>
<li><b>Drowsiness</b>: slow waves (theta + delta) compared with alpha at least ${number(th.drowsy, 1)} times your usual (${number(base.slow, 2)}).</li>
<li><b>Active mind</b>: beta at least ${number(th.active, 1)} times your usual (${number(100 * base.beta)}%).</li>
<li><b>Calm</b>: alpha equal to or above your usual (${number(100 * base.alpha)}%).</li>
<li><b>In between</b>: everything else.</li>
</ul>
<p class='explain'>"Your usual" is the median of ${source}. The percentages of calm, active mind and drowsiness in the tiles are
calculated on the readable moments with relaxed muscles. <b>They are estimates</b>: no EEG number directly measures
concentration. They are for comparing yourself with yourself, in the same conditions; they are not a diagnosis.</p>
</details>`, `<details class='card details'><summary>Come si calcolano gli stati</summary>
<p class='explain'>Ogni 5 secondi si guardano gli ultimi 10 s di segnale e si decide lo stato con queste regole, in quest'ordine:</p>
<ul>
<li><b>Segnale disturbato</b>: in quel minuto il controllo della qualità era rosso.</li>
<li><b>Muscoli tesi</b>: indice dei muscoli (potenza 30-45 Hz / 1-30 Hz) da ${number(th.muscles, 2)} in su.</li>
<li><b>Sonnolenza</b>: onde lente (theta + delta) rispetto all'alfa almeno ${number(th.drowsy, 1)} volte il tuo solito (${number(base.slow, 2)}).</li>
<li><b>Mente attiva</b>: beta almeno ${number(th.active, 1)} volte il tuo solito (${number(100 * base.beta)}%).</li>
<li><b>Calmo</b>: alfa pari o sopra il tuo solito (${number(100 * base.alpha)}%).</li>
<li><b>Intermedio</b>: tutto il resto.</li>
</ul>
<p class='explain'>Il "tuo solito" è la mediana di ${source}. Le percentuali di calma, mente attiva e sonnolenza nei riquadri sono
calcolate sui momenti leggibili con i muscoli rilassati. <b>Sono stime</b>: nessun numero dell'EEG misura direttamente la
concentrazione. Servono per confrontarti con te stesso, nelle stesse condizioni; non sono una diagnosi.</p>
</details>`);
}

const inShortHtml = (points) => `<section class='card'><h2>${tr("In short", "In breve")}</h2><ul class='in-short'>` +
  `${points.map(([k, h]) => bullet(k, h)).join("")}</ul></section>`;

// ------------------------------------------------------------------ inside a meditation

/**
 * The page of a meditation. row = {s, m, key} of analyseAll; group = {base, folders};
 * usual = othersUsual(...) or null; withReport = whether there is report.html.
 */
export function meditationPage(row, group, usual, withReport) {
  const { s, m } = row;
  const base = group.base;
  const sr = s.selfReport;
  const points = [];
  if (m.calm_pct !== null) {
    let t = tr(`You were <b>calm</b> for <b>${pct(m.calm_pct)}</b> of the readable time (alpha equal to or above your usual).`,
      `Sei stato <b>calmo</b> per il <b>${pct(m.calm_pct)}</b> del tempo leggibile (alfa pari o sopra il tuo solito).`);
    if (usual?.calm_pct !== null && usual?.calm_pct !== undefined) {
      const d = m.calm_pct - usual.calm_pct;
      if (Math.abs(d) < 5) {
        t += tr(` As usual (${pct(usual.calm_pct)} in the other ${usual.n}).`, ` Come al solito (${pct(usual.calm_pct)} nelle altre ${usual.n}).`);
      } else if (d > 0) {
        t += tr(` More than usual: usually ${pct(usual.calm_pct)} (median of the other ${usual.n}).`,
          ` Più del solito: di solito ${pct(usual.calm_pct)} (mediana delle altre ${usual.n}).`);
      } else {
        t += tr(` Less than usual: usually ${pct(usual.calm_pct)} (median of the other ${usual.n}).`,
          ` Meno del solito: di solito ${pct(usual.calm_pct)} (mediana delle altre ${usual.n}).`);
      }
    }
    points.push(["info", t]);
  }
  if (m.longest_calm_s > 0) {
    const from = mmss(m.longest_calm_start_min * 60 - 5);
    points.push(["info", tr(`The longest calm stretch lasted <b>${mmss(m.longest_calm_s)}</b>, from minute ${from}.`,
      `Il tratto calmo più lungo è durato <b>${mmss(m.longest_calm_s)}</b>, dal minuto ${from}.`)]);
  }
  if (m.settling_s === null) {
    points.push(["info", tr("There was no stretch of 20 seconds of calm in a row.", "Non c'è stato un tratto di 20 secondi di calma di fila.")]);
  } else if (m.settling_s < 5) {
    points.push(["good", tr("You settled in <b>straight away</b>: the first 20 seconds were already calm.",
      "Sei entrato <b>subito</b>: i primi 20 secondi erano già calmi.")]);
  } else {
    points.push(["good", tr(`It took you <b>${mmss(m.settling_s)}</b> to "settle in": the first stretch of 20 s of calm in a row.`,
      `Ci hai messo <b>${mmss(m.settling_s)}</b> a "entrare": il primo tratto di 20 s di calma di fila.`)]);
  }
  if (m.distractions) {
    const usualText = usual?.distractions_10min != null
      ? tr(`; usually ${number(usual.distractions_10min, 1)}`, `; di solito ${number(usual.distractions_10min, 1)}`) : "";
    points.push(["info", tr(`You reported <b>${distractionsText(m.distractions)}</b> (${number(m.distractions_10min, 1)} every 10 minutes)` +
      `${usualText}. Noticing them is the exercise.`,
    `Hai segnalato <b>${distractionsText(m.distractions)}</b> (${number(m.distractions_10min, 1)} ogni 10 minuti)` +
      `${usualText}. Accorgersene è l'esercizio.`)]);
  } else {
    points.push(["info", tr("No distraction reported.", "Nessuna distrazione segnalata.")]);
  }
  if ((m.active_pct ?? 0) >= 15) {
    points.push(["info", tr(`<b>Active mind</b> for ${pct(m.active_pct)} of the time: beta higher than usual with relaxed muscles.`,
      `<b>Mente attiva</b> per il ${pct(m.active_pct)} del tempo: beta più alto del solito con i muscoli rilassati.`)]);
  }
  if ((m.drowsy_pct ?? 0) >= 15) {
    points.push(["warning", tr(`<b>Drowsiness</b> for ${pct(m.drowsy_pct)} of the time: slow waves much stronger than usual.`,
      `<b>Sonnolenza</b> per il ${pct(m.drowsy_pct)} del tempo: onde lente molto più forti del solito.`)]);
  }
  if ((m.muscles_pct ?? 0) >= 10) {
    points.push(["warning", tr(`<b>Tense muscles</b> for ${pct(m.muscles_pct)} of the time: try relaxing jaw, forehead and neck.`,
      `<b>Muscoli tesi</b> per il ${pct(m.muscles_pct)} del tempo: prova a rilassare mascella, fronte e collo.`)]);
  }
  if (!m.reliable) {
    points.push(["warning", tr(`Only ${pct(m.valid_windows_pct)} of the time is readable (without noise and tense muscles): take these numbers with caution.`,
      `Solo il ${pct(m.valid_windows_pct)} del tempo è leggibile (senza disturbi e muscoli tesi): prendi questi numeri con cautela.`)]);
  }
  if (sr) {
    const coffee = sr.caffe_ultime_3_ore ? ` · ${tr("coffee", "caffè")} ${esc(coffeeWord(sr.caffe_ultime_3_ore))}` : "";
    const notes = sr.note ? ` · <i>${esc(sr.note)}</i>` : "";
    points.push(["info", `${tr("Your score", "Il tuo voto")}: <b>${sr.concentrazione_1_10}/10</b> · ${tr("sleep", "sonno")} ` +
      `${number(sr.ore_sonno, 1)} h${coffee}${notes}.`]);
  }
  if (group.folders.length < 2) {
    points.push(["info", tr("It is your only meditation with this signal: the states are calculated against itself. With more sessions the comparisons become meaningful.",
      "È la tua unica meditazione con questo segnale: gli stati sono calcolati rispetto a lei stessa. Con più sessioni i confronti diventano significativi.")]);
  }

  const duration = s.duration_s / 60;
  const D = {
    t: s.series.t, alpha: s.series.alpha.map((v) => 100 * v), theta: s.series.theta.map((v) => 100 * v),
    beta: s.series.beta.map((v) => 100 * v), muscles: s.series.muscles, states: m.states, distractions: s.distractions,
    stretches: stretches(s.series.t, m.states), end: Math.max(duration, s.series.t[s.series.t.length - 1] + 5 / 60),
    baseAlpha: 100 * base.alpha, names: STATE_NAMES, folder: s.folder,
    T: {
      alphaName: tr("Alpha (relaxation)", "Alfa (rilassamento)"), minutes: tr("minutes", "minuti"), usual: tr("your usual", "il tuo solito"),
      distraction: tr("Distraction no. ", "Distrazione n. "), noticed: tr("You noticed it at {t} from the start.", "Te ne sei accorto a {t} dall'inizio."),
      atMinute: tr("At minute ", "Al minuto "), alphaUsual: tr("alpha (your usual: {v}%)", "alfa (il tuo solito: {v}%)"),
      state: tr("State: ", "Stato: "),
      description: tr("Percentage of alpha during the meditation compared with your usual", "Percentuale di alfa durante la meditazione rispetto al tuo solito"),
      stripDescription: tr("Estimated states during the meditation, every 5 seconds", "Stati stimati durante la meditazione, ogni 5 secondi"),
      columns: [tr("Time", "Tempo"), tr("Alpha", "Alfa"), "Theta", "Beta", tr("Muscles", "Muscoli"), tr("State", "Stato")],
    },
  };
  const warnings = [];
  if (!s.completed) warnings.push(`<p class='warning-band'>⚠ ${tr("Session stopped before the end.", "Sessione fermata prima della fine.")}</p>`);
  if (s.recomputed) {
    warnings.push(`<p class='warning-band'>${tr("The waves of this session have just been recalculated from the raw data.",
      "Le onde di questa sessione sono state ricalcolate ora dai dati grezzi.")}</p>`);
  }
  const title = tr("Inside the meditation", "Dentro la meditazione");
  const calmNote = usual ? tr(`usually ${pct(usual.calm_pct)}`, `di solito ${pct(usual.calm_pct)}`) : tr("of the readable time", "sul tempo leggibile");
  const distractionNote = m.distractions ? tr(`${number(m.distractions_10min, 1)} every 10 min`, `${number(m.distractions_10min, 1)} ogni 10 min`) : "";

  const body = `${STYLE}
<h1>${title}</h1>
<p class='subtitle'>${esc(longDate(s.date))}, ${esc(time(s.date))} · ${number(duration, 1)} min · ${esc(eyesText(s.eyes))} · ${esc(s.signal)}</p>
${warnings.join("")}
${inShortHtml(points)}
<div class='tiles'>
${tile(tr("Calm time", "Tempo calmo"), pct(m.calm_pct), calmNote)}
${tile(tr("Longest calm", "Calma più lunga"), mmss(m.longest_calm_s), tr("in a row", "di fila"))}
${tile(tr("To settle in", "Per entrare"), m.settling_s === null ? "–" : mmss(m.settling_s), tr("20 s of calm in a row", "20 s di calma di fila"))}
${tile(tr("Distractions", "Distrazioni"), String(m.distractions), distractionNote)}
${tile(tr("Your score", "Il tuo voto"), sr ? `${sr.concentrazione_1_10}/10` : "–", sr ? tr("concentration", "concentrazione") : tr("not given", "non dato"))}
</div>
<section class='card'>
<h2>${tr("The states, moment by moment", "Gli stati, momento per momento")}</h2>
<p class='explain'>${tr("Every piece is a moment of 5 seconds, coloured with the state estimated from the waves. The triangles below are the " +
    "distractions you reported. Touch the strip to read the state and the explanation.",
  "Ogni pezzetto è un momento di 5 secondi, colorato con lo stato stimato dalle onde. I triangoli sotto sono le " +
    "distrazioni che hai segnalato. Tocca la striscia per leggere lo stato e la spiegazione.")}</p>
<div id='g-states'></div>
${stateLegend(m.percentages)}
</section>
<section class='card'>
<h2>${tr("Relaxation (alpha) compared with your usual", "Il rilassamento (alfa) rispetto al tuo solito")}</h2>
<p class='explain'>${tr("Above the dashed line alpha is equal to or higher than your usual: these are the \"calm\" moments, if there was no " +
    "drowsiness, active mind or tense muscles. Touch the chart for the values and the state at that moment.",
  "Sopra la linea tratteggiata l'alfa è pari o più alto del tuo solito: sono i momenti \"calmi\", se non c'erano " +
    "sonnolenza, mente attiva o muscoli tesi. Tocca il grafico per i valori e lo stato in quel momento.")}</p>
<div id='g-alpha'></div>
</section>
${stateRules(base, group)}
${withReport ? `<p><button type='button' class='link-button' id='report'>${tr("Open the full report of the session ›", "Apri il report completo della sessione ›")}</button></p>` : ""}`;

  const script = `${helpers()}
stateStrip(document.getElementById("g-states"), {
  rows: [{stretches: D.stretches, distractions: D.distractions}], end: D.end, states: D.names,
  description: D.T.stripDescription
});
lineChart(document.getElementById("g-alpha"), {
  x: D.t,
  series: [{id: "alpha", name: D.T.alphaName, values: D.alpha, colour: "var(--s1)"}],
  yMin: 0, formatY: v => fmt(v) + "%", formatX: v => fmt(v), titleX: D.T.minutes,
  threshold: {value: D.baseAlpha, label: D.T.usual},
  markers: D.distractions.map((m, k) => ({x: m, short: String(k + 1), title: D.T.distraction + (k + 1),
    text: D.T.noticed.replace("{t}", minSec(m))})),
  height: 240, description: D.T.description,
  tooltip: i => ({
    title: D.T.atMinute + minSec(D.t[i]),
    rows: [
      {colour: "var(--s1)", value: fmt(D.alpha[i]) + "%", name: D.T.alphaUsual.replace("{v}", fmt(D.baseAlpha))},
      {colour: "var(--s2)", value: fmt(D.theta[i]) + "%", name: "theta"},
      {colour: "var(--s3)", value: fmt(D.beta[i]) + "%", name: "beta"}
    ],
    notes: [{text: D.T.state + D.names[D.states[i]].name, type: D.states[i] === "calm" ? "good" : (D.states[i] === "muscles" || D.states[i] === "noisy" ? "warning" : "")}]
  }),
  table: {columns: D.T.columns,
    rows: D.t.map((m, i) => [minSec(m), fmt(D.alpha[i]) + "%", fmt(D.theta[i]) + "%", fmt(D.beta[i]) + "%", fmt(D.muscles[i], 2), D.names[D.states[i]].name])}
});
const reportButton = document.getElementById("report");
if (reportButton) reportButton.addEventListener("click", () => parent.postMessage({action: "report", folder: D.folder}, "*"));
`;
  return page(title, body, D, script);
}

// ------------------------------------------------------------------ trends

/** The page of the trends. analysis = analyseAll(...); assoc = associations(...). */
export function trendsPage(analysis, assoc, errors = []) {
  const { rows, groups } = analysis;
  const title = tr("Trends", "Andamento");
  if (!rows.length) {
    return page(title, `${STYLE}<h1>${title}</h1><p class='empty'>${tr("No saved meditation.<br>Do one from " +
      "<b>My EEG Lab › Meditation</b>: it will appear here.", "Nessuna meditazione salvata.<br>Fanne una da " +
      "<b>Il mio EEG Lab › Meditazione</b>: comparirà qui.")}</p>`, {}, "");
  }
  const M = rows.map((r) => r.m);
  const points = [];
  if (rows.length < 4) {
    points.push(["info", tr(`You have ${meditations(rows.length)}: with at least 4 you will see whether things change over time.`,
      `Hai ${meditations(rows.length)}: con almeno 4 vedrai se le cose cambiano nel tempo.`)]);
  } else {
    for (const field of ["calm_pct", "distractions_10min", "longest_calm_s", "muscles_pct", "score"]) {
      const t = trend(M, field);
      if (!t) continue;
      const c = FIELDS[field];
      const scale = field === "distractions_10min" ? 0.15 * Math.max(t.before, 1) : field === "longest_calm_s" ? 10 : field === "score" ? 0.5 : 5;
      const d = t.after - t.before;
      const stable = Math.abs(d) < scale;
      const direction = stable ? tr("stable", "stabile") : d > 0 ? tr("rising", "in salita") : tr("falling", "in discesa");
      const kind = stable || c.direction === 0 ? "info" : (d > 0) === (c.direction > 0) ? "good" : "warning";
      points.push([kind, tr(`<b>${esc(c.name)}</b> ${direction}: from ${fieldValue(field, t.before)} in the first half of the sessions to ` +
        `${fieldValue(field, t.after)} in the second.`, `<b>${esc(c.name)}</b> ${direction}: da ${fieldValue(field, t.before)} nella ` +
        `prima metà delle sessioni a ${fieldValue(field, t.after)} nella seconda.`)]);
    }
  }
  if (groups.size > 1) {
    points.push(["info", tr(`You used ${groups.size} different combinations of signal and eyes: the calm time is always calculated against the usual of the same combination.`,
      `Hai usato ${groups.size} combinazioni diverse di segnale e occhi: il tempo calmo è sempre calcolato rispetto al solito della stessa combinazione.`)]);
  }
  const few = rows.filter((r) => !r.m.reliable).length;
  if (few) {
    points.push(["warning", tr(`${few} sessions with little readable signal (marked with ⚠ in the table).`,
      `${few} sessioni con poco segnale leggibile (segnate con ⚠ nella tabella).`)]);
  }
  if (errors.length) {
    points.push(["warning", tr(`${errors.length} meditations could not be read (too short or incomplete).`,
      `${errors.length} meditazioni non si sono potute leggere (troppo brevi o incomplete).`)]);
  }

  const D = {
    folders: rows.map((r) => r.s.folder),
    labels: rows.map((r) => shortDate(r.s.date)),
    titles: rows.map((r) => `${mediumDate(r.s.date)}, ${time(r.s.date)}`),
    calm: M.map((m) => m.calm_pct), active: M.map((m) => m.active_pct), drowsy: M.map((m) => m.drowsy_pct),
    distractions: M.map((m) => m.distractions_10min), score: M.map((m) => m.score), duration: M.map((m) => m.duration_min),
    muscles: M.map((m) => m.muscles_pct), reliable: M.map((m) => m.reliable),
    sleep: M.map((m) => m.sleep), coffee: M.map((m) => (m.coffee ? coffeeWord(m.coffee) : null)),
    T: {
      tapAgain: tr("Tap again to open the session", "Tocca di nuovo per aprire la sessione"),
      calm: STATES.calm.name, active: STATES.active.name, drowsy: STATES.drowsy.name,
      statesDescription: tr("Percentage of calm time, with active mind and with drowsiness in every meditation",
        "Percentuale di tempo calmo, con la mente attiva e con sonnolenza in ogni meditazione"),
      littleSignal: tr("⚠ Little readable signal", "⚠ Poco segnale leggibile"),
      session: tr("Session", "Sessione"),
      distractions: tr("Distractions every 10 min", "Distrazioni ogni 10 min"),
      distractionsDescription: tr("Distractions every 10 minutes in every meditation", "Distrazioni ogni 10 minuti in ogni meditazione"),
      score: tr("Score", "Voto"), scoreDescription: tr("Your concentration score in every meditation", "Il tuo voto di concentrazione in ogni meditazione"),
      notGiven: tr("not given", "non dato"), concentration: tr("concentration", "concentrazione"), sleep: tr("sleep", "sonno"),
      coffee: tr("coffee", "caffè"),
      columns: [tr("Session", "Sessione"), tr("Duration", "Durata"), tr("Distractions / 10 min", "Distrazioni / 10 min"),
        STATES.calm.name, STATES.muscles.name, tr("Score", "Voto")],
    },
  };
  const withScore = D.score.some((v) => v !== null);

  // what goes together with the score, sleep and coffee
  const fieldName = (f) => esc(FIELDS[f]?.name ?? f);
  const correlationRows = (list) => list.map((x) => `<tr><td>${fieldName(x.field)}</td><td class='num'>${number(x.r, 2)}</td>` +
    `<td>${correlationStrength(x.r)}</td></tr>`).join("");
  const howMuch = tr("How much", "Quanto");
  let assocHtml;
  if (assoc.score.length) {
    assocHtml = `<p class='explain'>${tr(`Spearman correlation between your score (1-10) and the numbers of ${assoc.with_score} meditations: ` +
      "from -1 (one rises when the other falls) to +1 (they rise together). With few sessions even a high value can be chance.",
    `Correlazione di Spearman tra il tuo voto (1-10) e i numeri di ${assoc.with_score} meditazioni: ` +
      "da -1 (uno sale quando l'altro scende) a +1 (salgono insieme). Con poche sessioni anche un valore alto può essere un caso.")}</p>
      <div class='scroll'><table><thead><tr><th>${tr("With your score", "Con il tuo voto")}</th><th class='num'>r</th><th>${howMuch}</th></tr></thead><tbody>
      ${correlationRows(assoc.score)}
      </tbody></table></div>`;
  } else {
    assocHtml = `<p class='explain'>${tr("At the end of every meditation answer the three questions (score, sleep, coffee). With at least " +
      `<b>6 meditations with the score</b> (now ${assoc.with_score}) here you will see whether your score goes together with the waves: ` +
      "for example whether, when you feel more focused, there really is more calm time or fewer distractions.",
    "Alla fine di ogni meditazione rispondi alle tre domande (voto, sonno, caffè). Con almeno " +
      `<b>6 meditazioni con il voto</b> (ora ${assoc.with_score}) qui vedrai se il tuo voto va d'accordo con le onde: per esempio ` +
      "se quando ti senti più concentrato c'è davvero più tempo calmo o meno distrazioni.")}</p>`;
  }
  if (assoc.sleep.length) {
    assocHtml += `<div class='scroll'><table><thead><tr><th>${tr("With the hours of sleep", "Con le ore di sonno")}</th><th class='num'>r</th><th>${howMuch}</th></tr></thead><tbody>
      ${correlationRows(assoc.sleep)}
      </tbody></table></div>`;
  }
  const coffee = Object.entries(assoc.coffee);
  if (coffee.length) {
    assocHtml += `<div class='scroll'><table><thead><tr><th>${tr("Coffee in the 3 hours before", "Caffè nelle 3 ore prima")}</th>` +
      `<th class='num'>${tr("yes", "sì")} (${assoc.n_yes})</th><th class='num'>no (${assoc.n_no})</th></tr></thead><tbody>
      ${coffee.map(([c, x]) => `<tr><td>${fieldName(c)}</td><td class='num'>${fieldValue(c, x.yes)}</td><td class='num'>${fieldValue(c, x.no)}</td></tr>`).join("")}
      </tbody></table></div>`;
  } else if (assoc.n_yes + assoc.n_no > 0) {
    assocHtml += `<p class='more'>${tr(`Coffee: at least 3 meditations with and 3 without are needed (now ${assoc.n_yes} with and ${assoc.n_no} without).`,
      `Caffè: servono almeno 3 meditazioni con e 3 senza (ora ${assoc.n_yes} con e ${assoc.n_no} senza).`)}</p>`;
  }

  const first = esc(shortDate(rows[0].s.date));
  const last = esc(shortDate(rows[rows.length - 1].s.date));
  const scoreSection = withScore ? `<section class='card'><h2>${tr("Your score", "Il tuo voto")}</h2><p class='explain'>` +
    `${tr("How focused you felt, from 1 to 10.", "Quanto ti sentivi concentrato, da 1 a 10.")}</p><div id='g-score'></div></section>` : "";
  const body = `${STYLE}
<h1>${title}</h1>
<p class='subtitle'>${meditations(rows.length)} · ${tr(`from ${first} to ${last}`, `dal ${first} al ${last}`)}</p>
${inShortHtml(points)}
<section class='card'>
<h2>${tr("Calm, active mind and drowsiness", "Calma, mente attiva e sonnolenza")}</h2>
<p class='explain'>${tr("Percentage of the readable time in every state, one session per point. Tap a point for the details, tap " +
    "again to open the session.", "Percentuale del tempo leggibile in ogni stato, una sessione per punto. Tocca un punto per i " +
    "dettagli, tocca di nuovo per aprire la sessione.")}</p>
<div id='g-states'></div>
</section>
<section class='card'>
<h2>${tr("Distractions every 10 minutes", "Distrazioni ogni 10 minuti")}</h2>
<p class='explain'>${tr("How many times you noticed you had been distracted, scaled to 10 minutes to compare sessions of different length.",
    "Quante volte ti sei accorto di esserti distratto, riportato a 10 minuti per confrontare sessioni di durata diversa.")}</p>
<div id='g-distractions'></div>
</section>
${scoreSection}
<section class='card'>
<h2>${tr("What goes together with your score", "Cosa va d'accordo con il tuo voto")}</h2>
${assocHtml}
</section>
<section class='card'>
<h2>${tr("All the meditations", "Tutte le meditazioni")}</h2>
<p class='explain'>${tr("Tap a row to see the session from the inside.", "Tocca una riga per vedere la sessione da dentro.")}</p>
<div id='t-sessions'></div>
</section>`;

  const script = `${helpers()}
const pctOrDash = v => v == null ? "–" : fmt(v) + "%";
const tip = i => ({title: D.titles[i] + " · " + fmt(D.duration[i], 1) + " min", rows: [], notes: [{text: D.T.tapAgain}]});
let last = null;
const click = i => { if (last === i) openSession(D.folders[i]); last = i; };
sessionChart(document.getElementById("g-states"), {
  labels: D.labels,
  series: [{id: "calm", name: D.T.calm, values: D.calm, colour: "var(--st-calm)"},
           {id: "active", name: D.T.active, values: D.active, colour: "var(--st-active)"},
           {id: "drowsy", name: D.T.drowsy, values: D.drowsy, colour: "var(--st-drowsy)"}],
  yMin: 0, yMax: 100, formatY: v => fmt(v) + "%", description: D.T.statesDescription,
  tooltip: i => Object.assign(tip(i), {rows: [
    {colour: "var(--st-calm)", value: pctOrDash(D.calm[i]), name: D.T.calm.toLowerCase()},
    {colour: "var(--st-active)", value: pctOrDash(D.active[i]), name: D.T.active.toLowerCase()},
    {colour: "var(--st-drowsy)", value: pctOrDash(D.drowsy[i]), name: D.T.drowsy.toLowerCase()}],
    notes: (D.reliable[i] ? [] : [{type: "warning", text: D.T.littleSignal}]).concat([{text: D.T.tapAgain}])}),
  click: click,
  table: {columns: [D.T.session, D.T.calm, D.T.active, D.T.drowsy],
    rows: D.titles.map((t, i) => [t, pctOrDash(D.calm[i]), pctOrDash(D.active[i]), pctOrDash(D.drowsy[i])])}
});
sessionChart(document.getElementById("g-distractions"), {
  labels: D.labels, series: [{id: "distractions", name: D.T.distractions, values: D.distractions, colour: "var(--neutral)"}],
  yMin: 0, formatY: v => fmt(v, v % 1 ? 1 : 0), height: 190, description: D.T.distractionsDescription,
  tooltip: i => Object.assign(tip(i), {rows: [{colour: "var(--neutral)", value: D.distractions[i] == null ? "–" : fmt(D.distractions[i], 1), name: D.T.distractions.toLowerCase()}]}),
  click: click
});
const gs = document.getElementById("g-score");
if (gs) sessionChart(gs, {
  labels: D.labels, series: [{id: "score", name: D.T.score, values: D.score, colour: "var(--neutral)"}],
  yMin: 0, yMax: 10, formatY: v => fmt(v), height: 180, description: D.T.scoreDescription,
  tooltip: i => Object.assign(tip(i), {rows: [{colour: "var(--neutral)", value: D.score[i] == null ? D.T.notGiven : D.score[i] + "/10", name: D.T.concentration},
    {colour: "var(--text-2)", value: D.sleep[i] == null ? "–" : fmt(D.sleep[i], 1) + " h", name: D.T.sleep},
    {colour: "var(--text-2)", value: D.coffee[i] || "–", name: D.T.coffee}]}),
  click: click
});
sessionTable(document.getElementById("t-sessions"), {
  columns: D.T.columns,
  rows: D.titles.map((t, i) => [(D.reliable[i] ? "" : "⚠ ") + t, fmt(D.duration[i], 1) + " min", D.distractions[i] == null ? "–" : fmt(D.distractions[i], 1),
    pctOrDash(D.calm[i]), pctOrDash(D.muscles[i]), D.score[i] == null ? "–" : D.score[i] + "/10"]).reverse()
}, D.folders.slice().reverse());
`;
  return page(title, body, D, script);
}

// ------------------------------------------------------------------ distraction signature

function zWord(z) {
  const a = Math.abs(z);
  if (a < 0.2) return tr("as usual", "come al solito");
  if (z > 0) {
    if (a < 0.5) return tr("a little higher than usual", "un po' più alto del solito");
    if (a < 1) return tr("higher than usual", "più alto del solito");
    return tr("much higher than usual", "molto più alto del solito");
  }
  if (a < 0.5) return tr("a little lower than usual", "un po' più basso del solito");
  if (a < 1) return tr("lower than usual", "più basso del solito");
  return tr("much lower than usual", "molto più basso del solito");
}
const pText = (p) => (p === null ? "–" : p < 0.001 ? `< ${number(0.001, 3)}` : number(p, 3));
const ARTICLE = {
  alpha: tr("alpha", "l'alfa"), theta: tr("theta", "il theta"), beta: tr("beta", "il beta"),
  slow: tr("the slow waves / alpha ratio", "il rapporto onde lente / alfa"), muscles: tr("the muscle index", "l'indice dei muscoli"),
};

/** The page of the distraction signature. f = distractionSignature(...). */
export function signaturePage(f, nMeditations) {
  const title = tr("Distraction signature", "Firma della distrazione");
  if (!f.n_distractions) {
    const inN = nMeditations ? ` in ${meditations(nMeditations)}` : "";
    return page(title, `${STYLE}<h1>${title}</h1>
      <p class='empty'>${tr(`No usable distraction yet${inN}.<br>During the meditation tap the screen when you notice you have ` +
        "been distracted (after the first 25 seconds): here you will see what the waves do shortly before.",
      `Ancora nessuna distrazione utilizzabile${inN}.<br>Durante la meditazione tocca lo schermo quando ti accorgi di esserti ` +
        "distratto (dopo i primi 25 secondi): qui vedrai cosa fanno le onde poco prima.")}</p>`, {}, "");
  }
  const points = [];
  if (!f.enough) {
    const n = f.n_distractions;
    points.push(["warning", tr(`You have ${n} usable ${n === 1 ? "distraction" : "distractions"}: at least 10 are needed for the results to say something. For now they are only indicative.`,
      `Hai ${n} distrazion${n === 1 ? "e" : "i"} utilizzabil${n === 1 ? "e" : "i"}: ne servono almeno 10 perché i risultati dicano qualcosa. Per ora sono solo indicativi.`)]);
  }
  const clear = f.features.filter((c) => c.p !== null && c.p < 0.05 && Math.abs(c.d ?? 0) >= 0.3);
  for (const c of clear) {
    const p = c.p < 0.001 ? `< ${number(0.001, 3)}` : `= ${number(c.p, 3)}`;
    points.push(["good", tr(`In the 20 seconds before you noticed, ${ARTICLE[c.id]} was <b>${zWord(c.difference)}</b> ` +
      `(${number(c.difference, 2)} deviations, p ${p}).`, `Nei 20 secondi prima di accorgerti, ${ARTICLE[c.id]} era ` +
      `<b>${zWord(c.difference)}</b> (${number(c.difference, 2)} deviazioni, p ${p}).`)]);
  }
  if (!clear.length) {
    points.push(["info", tr("For now no wave changes clearly before the distractions. With more distractions reported the picture becomes more precise.",
      "Per ora nessuna onda cambia in modo chiaro prima delle distrazioni. Con più distrazioni segnalate il quadro diventa più preciso.")]);
  }
  points.push(["info", tr("A signal that always changes before you get distracted could become a real-time warning (an idea for the future).",
    "Un segnale che cambia sempre prima di distrarti potrebbe diventare un avviso in tempo reale (un'idea per il futuro).")]);

  const P = f.profile;
  const D = {
    seconds: P.seconds, alpha: P.alpha, theta: P.theta, beta: P.beta, muscles: P.muscles, n: P.n,
    T: {
      alpha: tr("Alpha", "Alfa"), muscles: tr("Muscles", "Muscoli"), seconds: tr("Seconds", "Secondi"), moments: tr("Moments", "Momenti"),
      titleX: tr("seconds from the tap", "secondi dal tocco"), usual: tr("your usual", "il tuo solito"),
      noticeTitle: tr("You notice it", "Te ne accorgi"), noticeText: tr("The moment you tapped the screen.", "Il momento in cui hai toccato lo schermo."),
      description: tr("Waves around the distractions, in deviations from the usual", "Onde attorno alle distrazioni, in deviazioni dal solito"),
      atTap: tr("At the tap", "Al tocco"), before: tr("{s} s before", "{s} s prima"), after: tr("{s} s after", "{s} s dopo"),
      averaged: tr("{n} moments averaged", "{n} momenti mediati"),
    },
  };
  const values = [...P.alpha, ...P.theta, ...P.beta, ...P.muscles].filter((v) => v !== null);
  D.yMin = Math.min(-1, Math.floor(Math.min(...values) * 2) / 2);
  D.yMax = Math.max(1, Math.ceil(Math.max(...values) * 2) / 2);

  const tableRows = f.features.map((c) => `<tr><td>${esc(c.name)}</td>
    <td class='num'>${c.before === null ? "–" : number(c.before, 2)}</td><td class='num'>${c.far === null ? "–" : number(c.far, 2)}</td>
    <td class='num'>${c.difference === null ? "–" : `${number(c.difference, 2)}<br><span class='more'>${zWord(c.difference)}</span>`}</td>
    <td class='num'>${pText(c.p)}</td></tr>`).join("");

  const body = `${STYLE}
<h1>${title}</h1>
<p class='subtitle'>${distractionsText(f.n_distractions)} in ${meditations(f.n_sessions)}</p>
${inShortHtml(points)}
<section class='card'>
<h2>${tr("Around a distraction", "Attorno a una distrazione")}</h2>
<p class='explain'>${tr("The mean of all the distractions, from half a minute before to half a minute after. Zero (dashed line) " +
    "is your usual in that session; +1 means \"one deviation above the usual\". Every point is a moment of 10 s, so " +
    "a change already shows up a few seconds before the tap.",
  "La media di tutte le distrazioni, dal mezzo minuto prima al mezzo minuto dopo. Lo zero (linea tratteggiata) " +
    "è il tuo solito in quella sessione; +1 vuol dire \"una deviazione sopra il solito\". Ogni punto è un momento di 10 s, quindi " +
    "una variazione si vede già qualche secondo prima del tocco.")}</p>
<div id='g-profile'></div>
</section>
<section class='card'>
<h2>${tr("Before the distraction and far from it", "Prima della distrazione e lontano")}</h2>
<p class='explain'>${tr("<b>Before</b>: from 20 to 5 seconds before you noticed. <b>Far</b>: the moments at least 30 seconds from every " +
    "distraction (and after the first 30 seconds). Values in deviations from your usual. Small <b>p</b> (below 0.05) = a difference " +
    "hard to explain by chance.",
  "<b>Prima</b>: da 20 a 5 secondi prima di accorgerti. <b>Lontano</b>: i momenti ad almeno 30 secondi da ogni " +
    "distrazione (e dopo i primi 30 secondi). Valori in deviazioni dal tuo solito. <b>p</b> piccolo (sotto 0,05) = differenza " +
    "difficile da spiegare con il caso.")}</p>
<div class='scroll'><table><thead><tr><th>${tr("Wave", "Onda")}</th><th class='num'>${tr("Before", "Prima")}</th><th class='num'>${tr("Far", "Lontano")}</th><th class='num'>${tr("Difference", "Differenza")}</th><th class='num'>p</th></tr></thead>
<tbody>${tableRows}</tbody></table></div>
</section>
<details class='card details'><summary>${tr("How it is calculated", "Come si calcola")}</summary>
<p class='explain'>${tr("In every meditation the waves (relative percentages, every 5 s over 10 s windows) are turned into " +
    "\"deviations from the usual of that session\" (median and MAD, robust to jumps). This way sessions with different contacts can " +
    `be added together. The distractions after the first ${SIGNATURE.minBefore} seconds are used; the moments with a noisy signal are ` +
    "excluded. Welch t test between \"before\" (one mean per distraction) and \"far\". It is not a diagnosis: it is a study of yourself.",
  "In ogni meditazione le onde (percentuali relative, ogni 5 s su finestre di 10 s) vengono trasformate in " +
    "\"deviazioni dal solito di quella sessione\" (mediana e MAD, robuste ai salti). Così sessioni con contatti diversi si possono " +
    `sommare. Si usano le distrazioni dopo i primi ${SIGNATURE.minBefore} secondi; i momenti con il segnale disturbato sono esclusi. ` +
    "Test t di Welch tra \"prima\" (una media per distrazione) e \"lontano\". Non è una diagnosi: è uno studio su di te.")}</p>
</details>`;

  const script = `
const signed = (v, d) => (v > 0 ? "+" : "") + fmt(v, d);
lineChart(document.getElementById("g-profile"), {
  x: D.seconds,
  series: [{id: "alpha", name: D.T.alpha, values: D.alpha, colour: "var(--s1)"},
           {id: "theta", name: "Theta", values: D.theta, colour: "var(--s2)"},
           {id: "beta", name: "Beta", values: D.beta, colour: "var(--s3)"},
           {id: "muscles", name: D.T.muscles, values: D.muscles, colour: "var(--neutral)"}],
  yMin: D.yMin, yMax: D.yMax, formatY: v => signed(v, v % 1 ? 1 : 0),
  formatX: v => signed(v) + " s", titleX: D.T.titleX,
  threshold: {value: 0, label: D.T.usual}, directLabels: true,
  markers: [{x: 0, short: "!", title: D.T.noticeTitle, text: D.T.noticeText}],
  height: 260, description: D.T.description,
  tooltip: (i, vis) => ({
    title: D.seconds[i] === 0 ? D.T.atTap : (D.seconds[i] < 0 ? D.T.before.replace("{s}", -D.seconds[i]) : D.T.after.replace("{s}", D.seconds[i])),
    rows: vis.map(s => ({colour: s.colour, value: s.values[i] == null ? "–" : signed(s.values[i], 2), name: s.name})),
    notes: [{text: D.T.averaged.replace("{n}", D.n[i])}]
  }),
  table: {columns: [D.T.seconds, D.T.alpha, "Theta", "Beta", D.T.muscles, D.T.moments],
    rows: D.seconds.map((s, i) => [s, D.alpha[i] == null ? "–" : fmt(D.alpha[i], 2), D.theta[i] == null ? "–" : fmt(D.theta[i], 2),
      D.beta[i] == null ? "–" : fmt(D.beta[i], 2), D.muscles[i] == null ? "–" : fmt(D.muscles[i], 2), D.n[i]])}
});
`;
  return page(title, body, D, script);
}

// ------------------------------------------------------------------ comparison

/** Comparison between two meditations: ra and rb = rows of analyseAll. */
export function comparisonPage(ra, rb) {
  const A = ra.s;
  const B = rb.s;
  const diff = differences(ra.m, rb.m);
  const nameA = `A · ${shortDate(A.date)} ${time(A.date)}`;
  const nameB = `B · ${shortDate(B.date)} ${time(B.date)}`;
  const warnings = [];
  if (ra.key !== rb.key) {
    warnings.push(`<p class='warning-band'>⚠ ${tr("The two sessions use a different signal or eyes: the waves are not fully comparable " +
      "(the distractions and the score are).", "Le due sessioni usano un segnale o occhi diversi: le onde non sono del tutto confrontabili " +
      "(le distrazioni e il voto sì).")}</p>`);
  }
  const n = Math.max(A.series.t.length, B.series.t.length);
  const longer = A.series.t.length >= B.series.t.length ? A.series.t : B.series.t;
  const pad = (v) => Array.from({ length: n }, (_, i) => (i < v.length ? 100 * v[i] : null));
  const D = {
    x: longer.slice(0, n), alphaA: pad(A.series.alpha), alphaB: pad(B.series.alpha), nameA, nameB,
    rows: [
      { name: nameA, stretches: stretches(A.series.t, ra.m.states), distractions: A.distractions },
      { name: nameB, stretches: stretches(B.series.t, rb.m.states), distractions: B.distractions },
    ],
    end: Math.max(A.duration_s, B.duration_s) / 60, names: STATE_NAMES, folders: [A.folder, B.folder],
    T: {
      stripDescription: tr("Estimated states of the two meditations over time", "Stati stimati delle due meditazioni nel tempo"),
      minutes: tr("minutes", "minuti"), description: tr("Alpha of the two meditations over time", "Alfa delle due meditazioni nel tempo"),
      atMinute: tr("At minute ", "Al minuto "),
    },
  };
  const tableRows = diff.map((d) => {
    let delta = "–";
    if (d.delta !== null) {
      // the difference of the values as they are shown (rounded), so the sums add up at a glance
      const isTime = d.field === "longest_calm_s" || d.field === "settling_s";
      const round = (v) => (isTime ? Math.round(v) : Number(v.toFixed(d.decimals)));
      const dv = round(d.b) - round(d.a);
      const sign = dv > 0 ? "+" : dv < 0 ? "−" : "";
      const pointsWord = Math.abs(dv) === 1 ? tr(" point", " punto") : tr(" points", " punti");
      delta = isTime ? `${sign}${mmss(Math.abs(dv))}` : `${sign}${number(Math.abs(dv), d.decimals)}${d.unit === "%" ? pointsWord : ""}`;
    }
    return `<tr><td>${esc(d.name)}</td><td class='num'>${fieldValue(d.field, d.a)}</td><td class='num'>${fieldValue(d.field, d.b)}</td><td class='num'>${delta}</td></tr>`;
  }).join("");
  const title = tr("Comparison", "Confronto");

  const body = `${STYLE}
<h1>${title}</h1>
<p class='subtitle'><b>A</b>: ${esc(mediumDate(A.date))}, ${esc(time(A.date))} (${number(A.duration_s / 60, 1)} min) ·
<b>B</b>: ${esc(mediumDate(B.date))}, ${esc(time(B.date))} (${number(B.duration_s / 60, 1)} min)</p>
${warnings.join("")}
<section class='card'>
<h2>${tr("The numbers", "I numeri")}</h2>
<p class='explain'>${tr("The difference is B minus A. There is no absolute \"better\": look at what changed and think about what was different " +
    "that day (sleep, coffee, time, mood).", "La differenza è B meno A. Non c'è un \"meglio\" assoluto: guarda cosa è cambiato e pensa a cosa era diverso " +
    "quel giorno (sonno, caffè, ora, umore).")}</p>
<div class='scroll'><table><thead><tr><th></th><th class='num'>A</th><th class='num'>B</th><th class='num'>B − A</th></tr></thead>
<tbody>${tableRows}</tbody></table></div>
</section>
<section class='card'>
<h2>${tr("The states, moment by moment", "Gli stati, momento per momento")}</h2>
<p class='explain'>${tr("The two sessions on the same minute scale. The triangles are the distractions.",
    "Le due sessioni sulla stessa scala dei minuti. I triangoli sono le distrazioni.")}</p>
<div id='g-states'></div>
${stateLegend(null, STATE_ORDER)}
</section>
<section class='card'>
<h2>${tr("Alpha over time", "Alfa nel tempo")}</h2>
<p class='explain'>${tr("Percentage of alpha of the two sessions, minute by minute.", "Percentuale di alfa delle due sessioni, minuto per minuto.")}</p>
<div id='g-alpha'></div>
</section>
<p><button type='button' class='link-button' data-k='0'>${tr("Open session A ›", "Apri la sessione A ›")}</button><br>
<button type='button' class='link-button' data-k='1'>${tr("Open session B ›", "Apri la sessione B ›")}</button></p>`;

  const script = `${helpers()}
stateStrip(document.getElementById("g-states"), {rows: D.rows, end: D.end, states: D.names, description: D.T.stripDescription});
lineChart(document.getElementById("g-alpha"), {
  x: D.x,
  series: [{id: "a", name: D.nameA, shortName: "A", values: D.alphaA, colour: "var(--s1)"},
           {id: "b", name: D.nameB, shortName: "B", values: D.alphaB, colour: "var(--s2)"}],
  yMin: 0, formatY: v => fmt(v) + "%", formatX: v => fmt(v), titleX: D.T.minutes, directLabels: true,
  height: 240, description: D.T.description,
  tooltip: (i, vis) => ({title: D.T.atMinute + minSec(D.x[i]),
    rows: vis.map(s => ({colour: s.colour, value: s.values[i] == null ? "–" : fmt(s.values[i]) + "%", name: s.name}))})
});
document.querySelectorAll("[data-k]").forEach(b => b.addEventListener("click", () => openSession(D.folders[+b.dataset.k])));
`;
  return page(title, body, D, script);
}
