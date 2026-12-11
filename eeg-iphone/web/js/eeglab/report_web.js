// Interactive reports to open in the browser (eeg-lab/eeglab/report_web.py): one HTML file that works without
// internet, with the chart engine of the PC (CSS and JavaScript copied into report_web_texts.js).

import { CSS, JS, LABELS_EN, LABELS_IT } from "./report_web_texts.js";
import { ITALIAN, LANG, tr } from "../lang.js";

/** Text made safe inside HTML (Python's html.escape). */
export const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" })[c]);

/** Number in the interface language (thousands separator and decimal point). */
export function number(v, decimals = 0) {
  if (v === null || v === undefined) return "–";
  const [whole, dec] = Math.abs(v).toFixed(decimals).split(".");
  const sign = v < 0 && Number(Math.abs(v).toFixed(decimals)) !== 0 ? "-" : "";
  const [thousands, point] = ITALIAN ? [".", ","] : [",", "."];
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands) + (dec ? `${point}${dec}` : "");
}

export function tile(label, value, note = "") {
  return `<div class='tile'><div class='label'>${esc(label)}</div>` +
    `<div class='value'>${esc(value)}</div><div class='note'>${esc(note)}</div></div>`;
}

/** A row of the "In short" box. kind: good, warning, info. */
export function bullet(kind, textHtml) {
  const icons = { good: "✓", warning: "⚠", info: "●" };
  const names = { good: tr("good", "bene"), warning: tr("warning", "attenzione"), info: tr("information", "informazione") };
  return `<li><span class='icon ${kind}' role='img' aria-label='${names[kind]}'>${icons[kind]}</span>` +
    `<span>${textHtml}</span></li>`;
}

/** Complete page. `data` ends up as JSON inside the page; `script` uses it for the charts. */
export function page(title, bodyHtml, data, script) {
  const dataJson = JSON.stringify(data).replace(/<\//g, "<\\/");
  const labelsJson = JSON.stringify(ITALIAN ? LABELS_IT : LABELS_EN);
  return `<!doctype html>
<html lang="${LANG}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${CSS}</style></head>
<body><main>
${bodyHtml}
</main>
<script type="application/json" id="data">${dataJson}</script>
<script>const L = ${labelsJson};</script>
<script>${JS}</script>
<script>
"use strict";
const D = JSON.parse(document.getElementById("data").textContent);
${script}
</script>
</body></html>`;
}
