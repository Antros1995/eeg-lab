// report.html of a session (eeg-lab/eeglab/report.py, simple report): one self-contained file, with the
// charts in SVG inside the page (on the PC they are PNG images). Plus the small SVG charts also used
// in the results page.

import { UNIT } from "./session.js";
import { LANG, tr } from "../lang.js";

export const STATE_COLORS = { verde: "#2ecc71", giallo: "#f1c40f", rosso: "#e74c3c", attesa: "#7f8c8d" };
export const stateColor = (s) => STATE_COLORS[s] ?? STATE_COLORS.attesa;

export const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function ticks(min, max, count = 5) {
  const rawStep = (max - min) / count || 1;
  const p10 = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 5, 10].map((m) => m * p10).find((p) => p >= rawStep) ?? 10 * p10;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toPrecision(10)));
  return { values: out, step };
}

/**
 * Line chart in SVG (for the report and the results).
 * @param {object} o  x, y (arrays), title, xLabel, logY (logarithmic axis), band: [x0, x1, text]
 *   (red zone), color, width, height
 */
export function svgLine({ x, y, title = "", xLabel = "", logY = false, band = null, color = "#257de0",
  width = 440, height = 200 }) {
  const ml = 54;
  const mr = 10;
  const mt = title ? 24 : 8;
  const mb = 34;
  const w = width - ml - mr;
  const h = height - mt - mb;
  const yy = Array.from(y, (v) => (logY ? Math.log10(Math.max(v, 1e-6)) : v));
  let y0 = Math.min(...yy);
  let y1 = Math.max(...yy);
  if (!(y1 > y0)) {
    y0 -= 1;
    y1 += 1;
  }
  const pad = (y1 - y0) * 0.05;
  y0 -= pad;
  y1 += pad;
  const x0 = x[0];
  const x1 = x[x.length - 1] > x0 ? x[x.length - 1] : x0 + 1;
  const px = (v) => ml + ((v - x0) / (x1 - x0)) * w;
  const py = (v) => mt + h - ((v - y0) / (y1 - y0)) * h;
  // at most 2 points per pixel column (minimum and maximum)
  let points = "";
  const columns = new Map();
  for (let i = 0; i < x.length; i++) {
    const c = Math.round(px(x[i]));
    const v = columns.get(c);
    if (!v) columns.set(c, [yy[i], yy[i], i]);
    else {
      v[0] = Math.min(v[0], yy[i]);
      v[1] = Math.max(v[1], yy[i]);
    }
  }
  for (const [c, [mn, mx]] of columns) points += mn === mx ? `${c},${py(mn).toFixed(1)} ` : `${c},${py(mn).toFixed(1)} ${c},${py(mx).toFixed(1)} `;
  const ty = ticks(y0, y1, 4);
  const tx = ticks(x0, x1, 6);
  const yText = (v) => (logY ? `1e${v}` : Math.abs(v) >= 1000 ? v.toFixed(0) : String(Number(v.toPrecision(3))));
  const grid = ty.values.map((v) => `<line x1="${ml}" x2="${ml + w}" y1="${py(v).toFixed(1)}" y2="${py(v).toFixed(1)}" class="svg-grid"/>
    <text x="${ml - 4}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end" class="svg-axis">${yText(v)}</text>`).join("") +
    tx.values.map((v) => `<text x="${px(v).toFixed(1)}" y="${mt + h + 14}" text-anchor="middle" class="svg-axis">${Number(v.toPrecision(4))}</text>`).join("");
  const zone = band
    ? `<rect x="${px(band[0]).toFixed(1)}" y="${mt}" width="${(px(band[1]) - px(band[0])).toFixed(1)}" height="${h}" fill="#e74c3c" fill-opacity="0.18"/>
       <text x="${(px(band[0]) - 3).toFixed(1)}" y="${mt + 12}" text-anchor="end" class="svg-axis" style="fill:#c0392b">${esc(band[2] ?? "")}</text>`
    : "";
  return `<svg viewBox="0 0 ${width} ${height}" class="svg-plot" role="img" aria-label="${esc(title)}">
    ${title ? `<text x="${ml}" y="15" class="svg-title">${esc(title)}</text>` : ""}
    ${grid}${zone}
    <rect x="${ml}" y="${mt}" width="${w}" height="${h}" fill="none" class="svg-border"/>
    <polyline points="${points}" fill="none" stroke="${color}" stroke-width="1.2" stroke-linejoin="round"/>
    <text x="${ml + w / 2}" y="${height - 4}" text-anchor="middle" class="svg-axis">${esc(xLabel)}</text>
  </svg>`;
}

const SVG_STYLE = `
.svg-plot { width: 100%; max-width: 560px; height: auto; display: block; }
.svg-title { font-size: 13px; font-weight: 600; fill: currentColor; }
.svg-axis { font-size: 11px; fill: #667; }
.svg-grid { stroke: #dde; stroke-width: 1; }
.svg-border { stroke: #99a; stroke-width: 1; }`;

/** report.check_html: summary of the signal check done before the test. */
export function checkHtml(check) {
  if (!check) return tr("<p>Signal check not done (test without EEG).</p>", "<p>Controllo del segnale non eseguito (test senza EEG).</p>");
  const rows = (check.canali ?? []).map((c) =>
    `<li><span style="color:${stateColor(c.stato)}">&#9679;</span> ${esc(c.nome ?? `${tr("Channel", "Canale")} ${c.canale}`)}: ` +
    `<b>${esc(c.motivo)}</b> (${tr("50 Hz hum", "ronzio 50 Hz")}: ${c.rapporto_50hz ?? "–"}, ` +
    `${tr("muscles", "muscoli")}: ${c.rapporto_muscoli ?? "–"})</li>`).join("");
  const f = check.freq_misurata;
  const rateText = f ? tr(`${f.toFixed(0)} samples per second (expected 500)`, `${f.toFixed(0)} campioni al secondo (attesi 500)`)
    : tr("not measured", "non misurata");
  return `<ul>${rows}<li>${tr("Data received", "Dati ricevuti")}: ${rateText}</li></ul>`;
}

/** report.details_html: "How it was done" + list of files + note on the units. */
export function detailsHtml(info) {
  const m = info.montaggio;
  const electrodes = m ? m.elettrodi.map((e) => `<li><b>${esc(e.posizione)}</b>: pin ${esc(e.cavo)}</li>`).join("") : "";
  const fileList = Object.entries(info.file).map(([n, d]) => `<li><code>${esc(n)}</code>: ${esc(d)}</li>`).join("");
  const montage = m ? esc(m.nome) : tr("none", "nessuno");
  const settings = esc(JSON.stringify(info.parametri ?? {}));
  const version = esc(info.software?.eeg_lab);
  return tr(`<h2>How it was done</h2>
<p><b>Electrodes</b> (${montage}):</p><ul>${electrodes}</ul>
<p><b>Signal check</b>:</p>${checkHtml(info.controllo_iniziale)}
<p><b>Settings</b>: <code>${settings}</code></p>
<p><b>Recorded with</b>: EEG Lab app for iPhone (${version}), direct Bluetooth to the board.</p>
<h2>Files in this folder</h2><ul>${fileList}</ul>
<p class="muted">EEG values in ${UNIT}: they can be compared with each other and between sessions with the same
montage, not with the microvolt values of scientific studies. Personal experiment, not diagnostic.</p>`,
  `<h2>Come è stata fatta</h2>
<p><b>Elettrodi</b> (${montage}):</p><ul>${electrodes}</ul>
<p><b>Controllo del segnale</b>:</p>${checkHtml(info.controllo_iniziale)}
<p><b>Impostazioni</b>: <code>${settings}</code></p>
<p><b>Registrata con</b>: app EEG Lab per iPhone (${version}), Bluetooth diretto alla scheda.</p>
<h2>File in questa cartella</h2><ul>${fileList}</ul>
<p class="muted">Valori EEG in ${UNIT}: si possono confrontare tra loro e tra sessioni con lo stesso montaggio,
non con i valori in microvolt degli studi scientifici. Esperimento personale, non diagnostico.</p>`);
}

/** report.write: the complete page. figures = [[svg, caption], ...] */
export function reportPage(info, resultsHtml, figures = []) {
  const durationMin = (info.durata_s || 0) / 60;
  const fig = figures.map(([svg, caption]) => `<figure>${svg}<figcaption>${esc(caption)}</figcaption></figure>`).join("");
  const status = info.completata ? tr("completed", "completata") : tr("<b>stopped before the end</b>", "<b>interrotta prima della fine</b>");
  return `<!doctype html>
<html lang="${LANG}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(info.titolo)} – ${esc(info.inizio)}</title>
<style>
body { font-family: -apple-system, "Segoe UI", Arial, sans-serif; max-width: 960px; margin: 24px auto; padding: 0 16px; color: #1d2330; line-height: 1.5; }
h1 { margin-bottom: 0; } .muted { color: #667; }
.box { background: #f3f5f9; border-radius: 10px; padding: 12px 18px; margin: 14px 0; }
table { border-collapse: collapse; } td, th { padding: 4px 10px; border-bottom: 1px solid #dde; text-align: left; }
figure { margin: 14px 0; } figcaption { color: #556; font-style: italic; } code { background: #eef; padding: 1px 4px; border-radius: 4px; }
.figure-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 8px 16px; }
${SVG_STYLE}
</style></head><body>
<h1>${esc(info.titolo)}</h1>
<p class="muted">${esc(info.inizio.replace("T", " "))} · ${tr("duration", "durata")} ${durationMin.toFixed(1)} min · ${status}</p>
<div class="box">${resultsHtml}</div>
${fig}
${detailsHtml(info)}
</body></html>`;
}
