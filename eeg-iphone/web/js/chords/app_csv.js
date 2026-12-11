// CSV Plotter (chordspy/csvplotter.py): "Load CSV", choice of the channel, "Plot Data" → Plotly plot
// (plotly_white theme, x = row number, title "Channel: …"). On the PC the plot opens in the browser;
// here below the buttons. In the app the files are the saved recordings (Files app › EEG Lab), or
// "Other file…" to choose any file.
import { readCsv } from "./logic.js";
import { element } from "./plot.js";
import { tr } from "../lang.js";

const MAX_POINTS = 200000; // beyond this, the plot is reduced to minimum/maximum per group (too much for the phone)

let plotlyReady = null;
function loadPlotly() {
  if (window.Plotly) return Promise.resolve();
  plotlyReady ??= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "vendor/plotly-basic.min.js";
    s.onload = () => ok();
    s.onerror = () => fail(new Error(tr("Plotly does not load", "Plotly non si carica")));
    document.head.appendChild(s);
  });
  return plotlyReady;
}

// the Python "plotly_white" theme (plotly.js has no themes: the values are written out)
const WHITE = {
  paper_bgcolor: "white", plot_bgcolor: "white", font: { color: "#2a3f5f" },
  colorway: ["#636efa", "#EF553B", "#00cc96", "#ab63fa", "#FFA15A", "#19d3f3", "#FF6692", "#B6E880", "#FF97FF", "#FECB52"],
  hovermode: "closest", title: { x: 0.05 },
};
const AXIS = { gridcolor: "#EBF0F8", linecolor: "#EBF0F8", ticks: "", zerolinecolor: "#EBF0F8", zerolinewidth: 2,
  automargin: true };

function reduce(y) {
  if (y.length <= MAX_POINTS) return { x: y.map((_, i) => i), y, reduced: false };
  const group = Math.ceil(y.length / (MAX_POINTS / 2));
  const xs = [];
  const ys = [];
  for (let i = 0; i < y.length; i += group) {
    let iMin = i;
    let iMax = i;
    for (let k = i; k < Math.min(y.length, i + group); k++) {
      if (y[k] < y[iMin]) iMin = k;
      if (y[k] > y[iMax]) iMax = k;
    }
    for (const k of iMin < iMax ? [iMin, iMax] : [iMax, iMin]) {
      xs.push(k);
      ys.push(y[k]);
    }
  }
  return { x: xs, y: ys, reduced: true };
}

export async function open(body, { win, files, showAlert }) {
  win.title("CSV Plotter GUI");
  body.classList.add("scrollable");
  body.style.cssText += "background:#f0f0f0;color:#000;font:12pt Arial,sans-serif;";
  body.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center;padding:20px 10px 10px">
      <button type="button" data-load style="background:#4CAF50;color:#fff;padding:8px 14px;border:1px solid #2e7d32;min-height:40px">Load CSV</button>
      <span data-name>No file selected</span>
      <input type="file" accept=".csv,text/csv,text/plain" hidden>
    </div>
    <div data-list hidden style="max-width:560px;margin:0 auto 10px;background:#fff;border:1px solid #aaa;border-radius:4px"></div>
    <div style="display:flex;gap:6px;align-items:center;justify-content:center;padding:10px">
      <label for="csv-channel">Select Channel to Plot:</label>
      <select id="csv-channel" style="min-width:160px;min-height:34px;font:inherit;border:1px solid #999;background:#fff"></select>
    </div>
    <div style="text-align:center;padding:0 10px 10px">
      <button type="button" data-plot style="background:#2196F3;color:#fff;padding:8px 14px;border:1px solid #1565c0;min-height:40px">Plot Data</button>
    </div>
    <div data-figure style="height:min(70vh,560px);margin:0 8px 12px;background:#fff"></div>`;

  const $ = (s) => body.querySelector(s);
  const picker = $("input[type=file]");
  const list = $("[data-list]");
  const menu = $("#csv-channel");
  const figure = $("[data-figure]");
  let data = null;

  function load(name, text) {
    try {
      data = readCsv(text);
    } catch (e) {
      showAlert(`Error: ${e.message.startsWith("CSV file") ? e.message : `Could not load CSV file: ${e.message}`}`);
      return;
    }
    menu.innerHTML = data.columns.map((c) => `<option>${c}</option>`).join("");
    $("[data-name]").textContent = `File: ${name}`;
    list.hidden = true;
  }

  function fromDevice() {
    picker.value = "";
    picker.click();
  }
  picker.addEventListener("change", async () => {
    const f = picker.files[0];
    if (f) load(f.name, await f.text());
  });

  $("[data-load]").addEventListener("click", async () => {
    if (!files.inApp()) {
      fromDevice();
      return;
    }
    // in the app: first the saved recordings, then "Other file…"
    let entries = [];
    try {
      entries = await files.list();
    } catch (e) {
      console.error(e);
    }
    list.innerHTML = "";
    element(list, "div", "padding:8px 12px;font-weight:bold;border-bottom:1px solid #ddd",
      entries.length ? tr("Saved recordings", "Registrazioni salvate") : tr("No saved recordings", "Nessuna registrazione salvata"));
    for (const v of entries) {
      const row = element(list, "button", "display:flex;width:100%;justify-content:space-between;gap:10px;" +
        "padding:10px 12px;border-bottom:1px solid #eee;text-align:left;background:#fff");
      element(row, "span", "overflow-wrap:anywhere", v.name);
      element(row, "span", "color:#666;white-space:nowrap", `${(v.bytes / 1024).toFixed(0)} KB`);
      row.addEventListener("click", async () => {
        try {
          load(v.name, await files.read(v.name));
        } catch (e) {
          showAlert(`Error: Could not load CSV file: ${e.message}`);
        }
      });
    }
    const other = element(list, "button", "width:100%;padding:10px 12px;text-align:left;color:#1565c0;background:#fff",
      tr("Other file…", "Altro file…"));
    other.addEventListener("click", fromDevice);
    list.hidden = false;
  });

  $("[data-plot]").addEventListener("click", async () => {
    const channel = menu.value;
    if (!data || !channel) {
      showAlert("Error: No channel selected for plotting");
      return;
    }
    await loadPlotly();
    const { x, y, reduced } = reduce(data.values[channel]);
    const title = `Channel: ${channel}${reduced ? tr(" (reduced: minimum and maximum per group)",
      " (ridotto: minimo e massimo a gruppi)") : ""}`;
    window.Plotly.newPlot(figure, [{ type: "scatter", mode: "lines", name: channel, x, y }], {
      ...WHITE, title: { ...WHITE.title, text: title }, margin: { l: 60, r: 20, t: 50, b: 50 },
      xaxis: { ...AXIS, title: { text: "Index" } }, yaxis: { ...AXIS, title: { text: "Value" } },
    }, { responsive: true, displaylogo: false });
  });

  return {
    close() {
      if (window.Plotly) window.Plotly.purge(figure);
    },
  };
}
