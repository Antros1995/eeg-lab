// The common window of the "My EEG Lab" tiles (eeg-lab/eeglab/base.py, ExperimentWindow):
// instructions → live signal check (traffic light; green and steady for 4 s = it starts by itself) →
// experiment in phases → results, with the data saved in a session folder as on the PC.
// On the iPhone all the tiles use the 6-channel headband (montages.HEADBAND) and always record all the channels;
// the apps that analyse a single signal let you choose it (one channel or the difference of two: the "source").
//
// Phase names, event names and the keys of the saved files are part of the data format: they stay as on the PC.

import { Stream, clock } from "./stream.js";
import { Session } from "./session.js";
import {
  HEADBAND, BEFORE_STARTING, CHANNEL_POINTS, HEADBAND_CHANNELS, headbandMontageHtml, channelName, forJson, headbandSvg,
} from "./montages.js";
import { FS, GREEN, RED, THRESHOLDS, filtered, worst, quality } from "./analysis.js";
import { reportPage } from "./report.js";
import { Sounds } from "./sounds.js";
import { Plot } from "../chords/plot.js";
import * as files from "../chords/files.js";
import { tr } from "../lang.js";

/** For the tests: ?scale=0.1 shortens all the durations (like EEGLAB_DURATION_SCALE on the PC). */
export const DURATION_SCALE = (() => {
  const v = Number(new URLSearchParams(location.search).get("scale"));
  return v > 0 && v <= 1 ? v : 1;
})();

/** widgets.format_duration */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Creates an element with class and text/HTML. */
export function el(parent, tag, cls = "", html = null) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== null) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

export function button(parent, text, { primary = false, action = null, cls = "" } = {}) {
  const b = el(parent, "button", `eb-button${primary ? " primary" : ""}${cls ? ` ${cls}` : ""}`);
  b.type = "button";
  b.textContent = text;
  if (action) b.addEventListener("click", action);
  return b;
}

/** Traffic light color in the interface (theme variables, light or dark). */
export const uiColor = (state) => ({ verde: "var(--ios-green)", giallo: "var(--ios-yellow)", rosso: "var(--ios-red)" })[state]
  ?? "var(--ios-gray)";

/** Real colors (for the canvas plots) read from the active theme. */
export function themeColors(element = document.documentElement) {
  const s = getComputedStyle(element);
  const v = (name, otherwise) => s.getPropertyValue(name).trim() || otherwise;
  return { card: v("--ios-card", "#fff"), text: v("--ios-muted-solid", "#8e8e93"), accent: v("--ios-accent", "#007aff"),
    yellow: v("--ios-orange", "#ff9500"), green: v("--ios-green", "#34c759"), red: v("--ios-red", "#ff3b30") };
}

// ---------------------------------------------------------------------- option rows (iOS style)

/** Row with a label and a drop-down menu. options = [[value, text], ...] */
export function choiceRow(panel, label, options, initial = null) {
  const row = el(panel, "label", "eb-row");
  el(row, "span", "eb-row-label", label);
  const s = el(row, "select", "eb-select");
  for (const [value, text] of options) {
    const o = el(s, "option", "", text);
    o.value = String(value);
  }
  if (initial !== null) s.value = String(initial);
  return s;
}

/** Row with a switch (iOS-style checkbox). */
export function switchRow(panel, label, on = false) {
  const row = el(panel, "label", "eb-row");
  el(row, "span", "eb-row-label", label);
  const c = el(row, "input", "eb-switch");
  c.type = "checkbox";
  c.checked = on;
  return c;
}

/** Row with a text field. */
export function textRow(panel, label, placeholder = "") {
  const row = el(panel, "label", "eb-row eb-row-text");
  el(row, "span", "eb-row-label", label);
  const c = el(row, "input", "eb-field");
  c.type = "text";
  c.placeholder = placeholder;
  c.autocomplete = "off";
  return c;
}

// ---------------------------------------------------------------------- signal source

const ADVICE_KEY = "eeglab.headband_advice";
const OLD_ADVICE_KEY = "eeglab.consiglio_fascia"; // name used by the first versions of the app

/** The signal advised by the last Headband test: {name, channels: [i] or [i, j], alpha, when} */
export function headbandAdvice() {
  try {
    const a = JSON.parse(localStorage.getItem(ADVICE_KEY) || "null");
    if (a && Array.isArray(a.channels)) return a;
    const old = JSON.parse(localStorage.getItem(OLD_ADVICE_KEY) || "null");
    if (old && Array.isArray(old.canali)) return { name: old.nome, channels: old.canali, alpha: old.alfa, when: old.quando };
  } catch {
    // unreadable advice: as if there were none
  }
  return null;
}

export function saveHeadbandAdvice(advice) {
  localStorage.setItem(ADVICE_KEY, JSON.stringify(advice));
}

export const SHORT_NAMES = [tr("Forehead L", "Fronte sx"), tr("Forehead centre", "Fronte centro"), tr("Forehead R", "Fronte dx"),
  tr("Neck L", "Nuca sx"), tr("Neck centre", "Nuca centro"), tr("Neck R", "Nuca dx")];

/** Name of a source: one channel ("Neck centre") or a pair ("Neck L – Neck R", as in the Headband test). */
export const sourceName = (channels) => channels.map((c) => SHORT_NAMES[c] ?? `CH${c + 1}`).join(" – ");

export class ExperimentWindow {
  // to be redefined in every app
  KIND = "esperimento"; // folder suffix and "esperimento" in info.json: part of the data format
  TITLE = tr("Experiment", "Esperimento");
  SUBTITLE = "";
  MONTAGE = HEADBAND;
  CHANNELS = [0, 1, 2, 3, 4, 5];
  EEG_REQUIRED = true;
  INITIAL_CHECK = true; // false only for the Signal check
  DEFAULT_SOURCE = null; // e.g. [4] = Neck centre: the app analyses a single signal, chosen in the options

  static WINDOW_SECONDS = 4.0; // the traffic light judges the last 4 seconds
  static WARMUP_SECONDS = 2.5; // first judgement after 2.5 seconds
  static GREEN_SECONDS_TO_START = 4.0; // green and steady for 4 seconds = it starts by itself

  /**
   * @param {HTMLElement} body  where to draw (the full-screen window)
   * @param {object} context   {hub, inlet, win, showAlert}
   */
  constructor(body, { hub, inlet, win, showAlert }) {
    this.root = body;
    this.hub = hub;
    this.win = win;
    this.showAlert = showAlert ?? ((t) => alert(t));
    if (inlet) hub.closeInlet(inlet); // the tiles read the blocks with their times (Stream), not the Inlet
    this.stream = new Stream(hub);
    this.sounds = new Sounds();
    this.session = null;
    this.parameters = {};
    this.source = null;
    this.running = false;
    this.finished = false;
    this.withEeg = false;
    this.check = null;
    this._dataInterrupted = false;
    this._timers = [];
    this._phases = [];
    this._phaseIndex = -1;
    this._lastTap = 0;
  }

  // ================================================================== to be redefined
  instructionsHtml() {
    return "";
  }

  /** Fills the options panel; true if there are options to show. */
  createOptions(panel) {
    return false;
  }

  /** Whether the Start button is enabled (e.g. confirmation about photosensitivity). */
  canStart() {
    return true;
  }

  readOptions() {}

  run() {}

  stopExperiment() {}

  /** Key pressed during the experiment; true if used. */
  key(event) {
    return false;
  }

  /** Tap on the screen during the experiment. */
  tap() {}

  /** Called when a phase starts. */
  phaseStarted(phase) {}

  /** → {html, results, figures: [[svg, caption]], summary, makeReport?: (info) => html of the report} */
  analyse(completed) {
    return { html: "", results: {}, figures: [], summary: "" };
  }

  channelName(c) {
    return channelName(c);
  }

  /** Overall state of the initial check: usually the worst of the channels used. */
  checkState(channels) {
    return worst(channels.map((q) => q.stato));
  }

  // ================================================================== building
  open() {
    this.root.classList.add("eeglab");
    this.root.innerHTML = "";
    this._buildInstructionsPage();
    this._buildCheckPage();
    this._buildRunPage();
    this._buildResultsPage();
    this._showPage(this.pInstructions);
    this.every(500, () => this._updateDataStatus());
    this._onKey = (e) => this._keyPressed(e);
    document.addEventListener("keydown", this._onKey);
    return this;
  }

  /** setInterval that stops by itself when the window closes. */
  every(ms, fn) {
    const id = setInterval(fn, ms);
    this._timers.push(id);
    return id;
  }

  /** setTimeout that stops by itself when the window closes. */
  after(ms, fn) {
    const id = setTimeout(fn, ms);
    this._timers.push(id);
    return id;
  }

  _showPage(p) {
    for (const other of [this.pInstructions, this.pCheck, this.pRun, this.pResults]) other.hidden = other !== p;
    this.root.classList.toggle("eb-dark", p === this.pRun);
    this.win?.dark?.(p === this.pRun);
    this.root.scrollTop = 0;
    this.win?.title?.(p === this.pCheck ? tr("Signal check", "Controllo del segnale")
      : p === this.pResults ? tr("Results", "Risultati") : this.TITLE);
  }

  _buildInstructionsPage() {
    const p = el(this.root, "section", "eb-page");
    const heading = el(p, "header", "eb-heading");
    el(heading, "h1", "eb-title", this.TITLE);
    if (this.SUBTITLE) el(heading, "p", "eb-subtitle", this.SUBTITLE);

    const options = el(null, "div", "eb-group");
    if (this.createOptions(options)) {
      el(p, "h2", "eb-header", tr("Settings", "Impostazioni"));
      p.appendChild(options);
    }
    el(p, "h2", "eb-header", tr("How it works", "Come funziona"));
    el(p, "div", "eb-group eb-text", this.instructionsHtml());
    el(p, "h2", "eb-header", `${tr("Electrodes", "Elettrodi")}: ${this.MONTAGE.name}` +
      `${this.EEG_REQUIRED ? "" : tr(" (optional)", " (facoltativi)")}`);
    const electrodes = el(p, "div", "eb-group eb-text eb-electrodes");
    el(electrodes, "div", "", headbandSvg());
    el(electrodes, "div", "", headbandMontageHtml());
    el(p, "h2", "eb-header", tr("Before you start", "Prima di iniziare"));
    el(p, "div", "eb-group eb-text", BEFORE_STARTING);
    el(p, "h2", "eb-header", tr("Your data", "I tuoi dati"));
    el(p, "div", "eb-group eb-text", this._dataHtml());

    const actions = el(p, "div", "eb-actions");
    this.startButton = button(actions, tr("Start", "Inizia"), { primary: true, action: () => this._start() });
    this.refreshStartButton();
    this.pInstructions = p;
  }

  refreshStartButton() {
    if (this.startButton) this.startButton.disabled = !this.canStart();
  }

  _dataHtml() {
    const where = files.inApp()
      ? tr("in the <b>Files app › On My iPhone › EEG Lab › sessioni</b>", "nell'app <b>File › Sul mio iPhone › EEG Lab › sessioni</b>")
      : tr("in the browser storage (at the end you can download the files)", "nella memoria del browser (alla fine puoi scaricare i file)");
    return tr(`<p>Everything is saved ${where}, in a folder with date, time and name of the test: raw data of all the
      channels, events with their times, settings, results and a report to open in the browser. They are the same
      files as on the PC: you can copy them into the PC's <b>data\\sessioni</b> folder. If you stop halfway, what was
      recorded until then stays saved.</p>`,
    `<p>Tutto viene salvato ${where}, in una cartella con data, ora e nome del test: dati grezzi di tutti i
      canali, eventi con i tempi, impostazioni, risultati e un report da aprire con il browser. Sono gli stessi
      file del PC: puoi copiarli nella cartella <b>data\\sessioni</b> del PC. Se interrompi a metà, quello
      registrato fino a quel momento resta salvato.</p>`);
  }

  /** "Signal to analyse" menu (6 channels + the advice of the Headband test). */
  createSourceChoice(panel, { label = tr("Signal to analyse", "Segnale da analizzare"), useAdvice = true } = {}) {
    const options = [];
    const advice = headbandAdvice();
    if (advice) {
      options.push([`c:${advice.channels.join(",")}`,
        `${advice.name} ${tr("(advised by the Headband test)", "(consigliato dal Test della fascia)")}`]);
    }
    HEADBAND_CHANNELS.forEach((name, c) => options.push([`c:${c}`, `CH${c + 1} ${name}`]));
    const initial = advice && useAdvice ? `c:${advice.channels.join(",")}`
      : `c:${(this.DEFAULT_SOURCE ?? [4]).join(",")}`;
    this.sourceChoice = choiceRow(panel, label, options, initial);
    return this.sourceChoice;
  }

  /** Reads the choice: this.source = {nome, canali} (saved in info.json); the channels checked at the start are those. */
  readSource() {
    const channels = (this.sourceChoice?.value ?? `c:${(this.DEFAULT_SOURCE ?? [4]).join(",")}`)
      .slice(2).split(",").map(Number);
    this.source = { nome: sourceName(channels), canali: channels };
    this.CHANNELS = [...channels];
    return this.source;
  }

  /** The signal of the source from a matrix of channels (one channel or the difference of two). */
  sourceValues(X, source = this.source) {
    const [a, b] = source.canali;
    if (b === undefined) return X[a];
    const y = new Float64Array(X[a].length);
    for (let i = 0; i < y.length; i++) y[i] = X[a][i] - X[b][i];
    return y;
  }

  /** Recorded data of the source (or of one channel): {T, x}. */
  signal(channel = null) {
    const { T, X } = this.session.data();
    if (channel !== null) return { T, x: X[channel] ?? new Float64Array(T.length) };
    if (!this.source) return { T, x: X[this.CHANNELS[0]] ?? new Float64Array(T.length) };
    return { T, x: this.sourceValues(X) };
  }

  // ------------------------------------------------------------------ live check page
  _buildCheckPage() {
    const p = el(this.root, "section", "eb-page");
    const heading = el(p, "header", "eb-heading");
    el(heading, "h1", "eb-title", tr("Signal check", "Controllo del segnale"));
    this.checkStatus = el(heading, "p", "eb-subtitle", "");
    const bar = el(p, "div", "eb-progress");
    this.checkBar = el(bar, "div", "eb-progress-fill");
    this.checkList = el(p, "div", "eb-group eb-list");
    this.checkDrawing = el(p, "div", "eb-group eb-check-drawing");
    this.checkPlotTitle = el(p, "h2", "eb-header", tr("Live signal", "Segnale dal vivo"));
    this.checkPlot = el(p, "div", "eb-group eb-plot");
    this.checkInfo = el(p, "p", "eb-note", "");
    el(p, "p", "eb-note", tr("The traffic light updates by itself every half second: adjust the headband calmly. After " +
      "touching an electrode or a cable wait 5-10 seconds, because the signal takes a while to settle. A good signal " +
      "is an irregular, calm wave, without big jumps and without flat stretches. Tap a channel to see its plot.",
    "Il semaforo si aggiorna da solo ogni mezzo secondo: sistema la fascia con calma. Dopo aver toccato un " +
      "elettrodo o un cavo aspetta 5-10 secondi, perché il segnale ci mette un po' a calmarsi. Un buon segnale è " +
      "un'onda irregolare e tranquilla, senza grandi salti e senza tratti piatti. Tocca un canale per vederne il grafico."));
    const actions = el(p, "div", "eb-actions");
    this.continueButton = button(actions, tr("Continue", "Continua"), { primary: true, action: () => this._afterCheck(false) });
    this.retryButton = button(actions, tr("Retry", "Riprova"), { action: () => this._startCheck() });
    this.noEegButton = button(actions, tr("Continue without EEG", "Continua senza EEG"), { action: () => this._afterCheck(true) });
    button(actions, tr("Back", "Indietro"), { cls: "plain", action: () => this._backToInstructions() });
    this.pCheck = p;
  }

  _backToInstructions() {
    this._stopCheck();
    this.startButton.disabled = !this.canStart();
    this._showPage(this.pInstructions);
  }

  _stopCheck() {
    if (this._checkTimer) clearInterval(this._checkTimer);
    this._checkTimer = null;
    this._plot?.destroy();
    this._plot = null;
  }

  _startCheck() {
    this._stopCheck();
    this.check = null;
    this._greenSince = null;
    this.continueButton.disabled = true;
    this.continueButton.textContent = tr("Continue", "Continua");
    this.retryButton.hidden = true;
    this.noEegButton.hidden = this.EEG_REQUIRED;
    this.checkBar.style.width = "0%";
    this.checkInfo.textContent = "";
    if (!this.hub.active) {
      this.checkStatus.innerHTML = tr(`<span style="color:var(--ios-red)">The board is not connected.</span> Go back to ` +
        "the home page, connect it with Bluetooth and press Retry.",
      `<span style="color:var(--ios-red)">La scheda non è collegata.</span> Torna alla pagina iniziale, collegala ` +
        "con Bluetooth e premi Riprova.") +
        (this.EEG_REQUIRED ? "" : tr(" Or continue without EEG.", " Oppure continua senza EEG."));
      this.checkList.innerHTML = "";
      this.checkDrawing.hidden = true;
      this.checkPlot.hidden = this.checkPlotTitle.hidden = true;
      this.retryButton.hidden = false;
      return;
    }
    this.stream.start();
    this.checkStatus.textContent = tr("Keep still and relaxed: I am measuring the signal…",
      "Stai fermo e rilassato: sto misurando il segnale…");
    // one row per channel
    this.checkList.innerHTML = "";
    this._rows = new Map();
    for (const c of this.CHANNELS) {
      const row = el(this.checkList, "div", "eb-item");
      const dot = el(row, "span", "eb-dot");
      const texts = el(row, "div", "eb-item-texts");
      el(texts, "div", "eb-item-title", this.channelName(c));
      const sub = el(texts, "div", "eb-item-sub", tr("Waiting for data…", "In attesa dei dati…"));
      row.addEventListener("click", () => this._choosePlotChannel(c));
      this._rows.set(c, { row, dot, sub });
    }
    this.checkDrawing.hidden = this.CHANNELS.length <= 2;
    this.checkPlot.hidden = this.checkPlotTitle.hidden = false;
    const theme = themeColors(this.root);
    this._plot = new Plot(this.checkPlot, {
      background: theme.card, foreground: theme.text, grid: 0.12, bottom: tr("seconds", "secondi"), zoomY: true,
      visible: () => this.win?.visible?.() ?? true,
    });
    this._curve = this._plot.line({ color: theme.accent, width: 1.4 });
    this._choosePlotChannel(this.CHANNELS[0]);
    this._checkStart = clock();
    if (!this.INITIAL_CHECK) {
      this._afterCheck(false);
      return;
    }
    this._checkTimer = setInterval(() => this._updateCheck(), 500);
  }

  _choosePlotChannel(c) {
    this._plotChannel = c;
    for (const [k, r] of this._rows ?? []) r.row.classList.toggle("chosen", k === c);
    this.checkPlotTitle.textContent = tr(`Live signal · ${this.channelName(c)} (last 4 s, 1-40 Hz)`,
      `Segnale dal vivo · ${this.channelName(c)} (ultimi 4 s, 1-40 Hz)`);
    this._drawCheckPlot();
  }

  _drawCheckPlot() {
    if (!this._curve) return;
    const { X } = this.stream.last(ExperimentWindow.WINDOW_SECONDS);
    const x = X[this._plotChannel];
    if (!x || x.length <= 3 * FS) return;
    const y = filtered(x, FS);
    this._curve.data(Float64Array.from(y, (_, i) => i / FS - y.length / FS), y);
  }

  _updateCheck() {
    const now = clock();
    const elapsed = now - this._checkStart;
    if (elapsed < ExperimentWindow.WARMUP_SECONDS) {
      this.checkBar.style.width = `${(100 * elapsed) / ExperimentWindow.WARMUP_SECONDS}%`;
      return;
    }
    if (this.stream.dataInterrupted() || this.stream.lastArrival === null) {
      this._greenSince = null;
      this.check = null;
      this.checkStatus.innerHTML = tr(`<span style="color:var(--ios-red)">No data is arriving:</span> check that the ` +
        "board is on and connected.",
      `<span style="color:var(--ios-red)">Non arrivano dati:</span> controlla che la scheda sia accesa e collegata.`);
      this.continueButton.disabled = true;
      return;
    }
    const { X } = this.stream.last(ExperimentWindow.WINDOW_SECONDS);
    const channels = [];
    const colors = {};
    for (const c of this.CHANNELS) {
      const q = { ...quality(X[c] ?? new Float64Array(0), FS), canale: c + 1 };
      channels.push(q);
      colors[CHANNEL_POINTS[c]] = uiColor(q.stato);
      const r = this._rows.get(c);
      r.dot.style.background = uiColor(q.stato);
      const numbers = "rapporto_50hz" in q
        ? `<span class="eb-muted"> · ${tr("hum", "ronzio")} ${q.rapporto_50hz} · ${tr("muscles", "muscoli")} ${q.rapporto_muscoli}</span>` : "";
      const advice = q.consiglio && r.row.classList.contains("chosen")
        ? `<div class="eb-item-advice">${q.consiglio}</div>` : "";
      r.sub.innerHTML = `${q.motivo}${numbers}${advice}`;
    }
    if (!this.checkDrawing.hidden) this.checkDrawing.innerHTML = headbandSvg({ colors });
    const state = this.checkState(channels);
    const rate = this.stream.measuredRate();
    // keys saved in info.json ("controllo_iniziale"): part of the data format
    this.check = { stato: state, canali: channels, freq_misurata: rate, secondi_misurati: ExperimentWindow.WINDOW_SECONDS,
      secondi_di_controllo: Math.round(elapsed * 10) / 10 };
    if (rate) {
      const loss = Math.max(0, 1 - rate / FS) * 100;
      this.checkInfo.textContent = tr(`Data received: ${rate.toFixed(0)} per second (expected ${FS}, about ${loss.toFixed(1)}% lost)`,
        `Dati ricevuti: ${rate.toFixed(0)} al secondo (attesi ${FS}, persi circa ${loss.toFixed(1)}%)`);
    }
    this._drawCheckPlot();
    this.continueButton.disabled = false;
    if (state === GREEN) {
      if (this._greenSince === null) this._greenSince = now;
      const left = ExperimentWindow.GREEN_SECONDS_TO_START - (now - this._greenSince);
      if (left <= 0) {
        this.checkStatus.textContent = tr("Good, steady signal: starting!", "Segnale buono e stabile: si parte!");
        this._afterCheck(false);
        return;
      }
      this.checkBar.style.width = `${100 * (1 - left / ExperimentWindow.GREEN_SECONDS_TO_START)}%`;
      const n = Math.ceil(left);
      this.checkStatus.innerHTML = tr(`<span style="color:var(--ios-green)">Good signal!</span> If it stays green it ` +
        `starts by itself in ${n} ${n === 1 ? "second" : "seconds"}.`,
      `<span style="color:var(--ios-green)">Segnale buono!</span> Se resta verde si parte da solo tra ${n} ` +
        `${n === 1 ? "secondo" : "secondi"}.`);
      this.continueButton.textContent = tr("Continue", "Continua");
    } else {
      this._greenSince = null;
      this.checkBar.style.width = "0%";
      if (state === RED) {
        this.checkStatus.innerHTML = tr(`<span style="color:var(--ios-red)">Signal not good:</span> adjust the headband ` +
          "following the advice of the channel. The traffic light updates by itself.",
        `<span style="color:var(--ios-red)">Segnale non buono:</span> sistema la fascia seguendo il consiglio del ` +
          "canale. Il semaforo si aggiorna da solo.");
        this.continueButton.textContent = tr("Continue anyway", "Continua comunque");
      } else {
        this.checkStatus.innerHTML = tr(`<span style="color:var(--ios-yellow-text)">The signal is usable:</span> press ` +
          "Continue, or try to improve it (if it turns green and stays green, it starts by itself).",
        `<span style="color:var(--ios-yellow-text)">Il segnale si può usare:</span> premi Continua, oppure prova a ` +
          "migliorarlo (se diventa verde e resta verde, si parte da solo).");
        this.continueButton.textContent = tr("Continue", "Continua");
      }
    }
  }

  // ------------------------------------------------------------------ experiment page
  _buildRunPage() {
    const p = el(this.root, "section", "eb-page eb-run");
    const top = el(p, "div", "eb-high");
    this.runData = el(top, "span", "eb-data");
    el(top, "span", "eb-spacer");
    this.stopButton = button(top, tr("Stop", "Interrompi"), { cls: "eb-stop", action: () => this.askStop() });
    this.runText = el(p, "div", "eb-large");
    this.runSubtext = el(p, "div", "eb-medium");
    this.runCentre = el(p, "div", "eb-center");
    this.runCount = el(p, "div", "eb-count");
    const bottom = el(p, "div", "eb-low");
    const bar = el(bottom, "div", "eb-progress");
    this.runBar = el(bar, "div", "eb-progress-fill");
    p.addEventListener("pointerdown", (e) => {
      if (!this.running || e.target.closest("button, input, select, a, .eb-no-tap")) return;
      const now = performance.now();
      if (now - this._lastTap < 200) return;
      this._lastTap = now;
      this.tap(e);
    });
    this.pRun = p;
  }

  /** Progress of the bar at the bottom (0-1). */
  progress(fraction) {
    this.runBar.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
  }

  _keyPressed(e) {
    if (!this.running || this.pRun.hidden || e.repeat) return;
    if (e.target.closest?.("input, select, textarea")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      this.askStop();
      return;
    }
    if (this.key(e)) e.preventDefault();
  }

  /** Big text, subtext and content in the centre: "cross", "empty" or an element. */
  show(text, subtext = "", centre = null) {
    this.runText.innerHTML = text;
    this.runSubtext.innerHTML = subtext;
    this.runText.hidden = !text;
    this.runSubtext.hidden = !subtext;
    if (centre === "cross") {
      this.runCentre.innerHTML = `<div class="eb-cross">+</div>`;
    } else if (centre === "empty") {
      this.runCentre.innerHTML = "";
    } else if (centre) {
      if (centre.parentElement !== this.runCentre || this.runCentre.children.length !== 1) {
        this.runCentre.innerHTML = "";
        this.runCentre.appendChild(centre);
      }
    }
  }

  // ------------------------------------------------------------------ timed phases
  /**
   * Phase: {name (part of the data format), duration (s), text, subtext, sound, centre ("cross" | "empty" | element),
   * details}
   */
  runPhases(phases, onEnd) {
    this._phases = phases.map((f) => ({ subtext: "", sound: null, centre: "cross", details: "", ...f }));
    this._phaseIndex = -1;
    this._onPhasesEnd = onEnd;
    this._totalDuration = this._phases.reduce((s, f) => s + f.duration, 0) * DURATION_SCALE;
    this._phasesStart = clock();
    this._nextPhase();
    if (this._phaseTimer) clearInterval(this._phaseTimer);
    this._phaseTimer = this.every(50, () => this._updatePhases());
  }

  currentPhase() {
    return this._phaseIndex >= 0 && this._phaseIndex < this._phases.length ? this._phases[this._phaseIndex] : null;
  }

  _nextPhase() {
    this._phaseIndex += 1;
    if (this._phaseIndex >= this._phases.length) {
      clearInterval(this._phaseTimer);
      this._phaseTimer = null;
      this.runCount.textContent = "";
      this.progress(1);
      this._onPhasesEnd?.();
      return;
    }
    const phase = this._phases[this._phaseIndex];
    this._phaseStart = clock();
    this.show(phase.text, phase.subtext, phase.centre);
    if (phase.sound) this.sounds.play(phase.sound);
    this.session.event(`inizio_${phase.name}`, phase.details);
    this.phaseStarted(phase);
  }

  _updatePhases() {
    const phase = this.currentPhase();
    if (!phase || !this.running) return;
    const now = clock();
    const elapsed = now - this._phaseStart;
    const duration = phase.duration * DURATION_SCALE;
    this.runCount.textContent = formatDuration(duration - elapsed);
    if (this._totalDuration > 0) this.progress((now - this._phasesStart) / this._totalDuration);
    if (elapsed >= duration) {
      this.session.event(`fine_${phase.name}`);
      this._nextPhase();
    }
  }

  /** Start and end (session clock) of every phase with that name: [[start, end | null], ...] */
  phaseTimes(name) {
    const starts = this.session.events.filter(([, n]) => n === `inizio_${name}`).map(([t]) => t);
    const ends = this.session.events.filter(([, n]) => n === `fine_${name}`).map(([t]) => t);
    return starts.map((t0) => [t0, ends.find((t) => t > t0) ?? null]);
  }

  // ================================================================== start
  async _start() {
    this.sounds.unlock();
    if (!this.canStart()) return;
    this.readOptions();
    this.startButton.disabled = true;
    if (!this.INITIAL_CHECK) {
      if (!this.hub.active) {
        this.showAlert(tr("The board is not connected: go back to the home page, connect it and try again.",
          "La scheda non è collegata: torna alla pagina iniziale, collegala e riprova."));
        this.startButton.disabled = false;
        return;
      }
      this.stream.start();
      await this._afterCheck(false);
      return;
    }
    this._showPage(this.pCheck);
    this._startCheck();
  }

  async _afterCheck(withoutEeg) {
    if (this.session) return; // already started
    this._stopCheck();
    this.withEeg = !withoutEeg && this.hub.active;
    if (!this.withEeg) this.stream.stop();
    this.session = new Session({
      kind: this.KIND, title: this.TITLE, montage: forJson(this.MONTAGE), channels: this.CHANNELS,
      stream: this.withEeg ? this.stream : null,
      parameters: { ...this.parameters, ...(this.source ? { segnale_analizzato: this.source } : {}) },
    });
    this.session.info.controllo_iniziale = this.withEeg ? this.check : null;
    this.session.info.con_eeg = this.withEeg;
    await this.session.start();
    this.running = true;
    this.runBar.style.width = "0%";
    this._showPage(this.pRun);
    this._updateDataStatus();
    this.run();
  }

  _updateDataStatus() {
    if (!this.running) return;
    if (!this.withEeg) {
      this.runData.innerHTML = `<span class="eb-muted">${tr("without EEG", "senza EEG")}</span>`;
      return;
    }
    if (this.stream.lastArrival === null) {
      this.runData.innerHTML = `<span class="eb-muted">${tr("waiting for data…", "in attesa dei dati…")}</span>`;
      return;
    }
    if (this.stream.dataInterrupted()) {
      this.runData.innerHTML = `<span style="color:var(--ios-red)">● ${tr("Data interrupted! Check the board", "Dati interrotti! Controlla la scheda")}</span>`;
      if (!this._dataInterrupted) {
        this._dataInterrupted = true;
        this.session.event("dati_interrotti");
      }
    } else {
      this.runData.innerHTML = `<span class="eb-rec">●</span> <span class="eb-muted">${tr("recording", "registrazione")}</span>`;
      if (this._dataInterrupted) {
        this._dataInterrupted = false;
        this.session.event("dati_ripresi");
      }
    }
  }

  // ================================================================== end
  async askStop() {
    if (!this.running) return;
    if (confirm(tr("Do you want to stop the experiment?\nThe data recorded so far stays saved.",
      "Vuoi interrompere l'esperimento?\nI dati registrati fino a ora restano salvati."))) await this.finish(false);
  }

  async finish(completed = true) {
    if (this.finished || !this.session) return;
    this.finished = true;
    this.running = false;
    if (this._phaseTimer) clearInterval(this._phaseTimer);
    try {
      this.stopExperiment();
    } catch (e) {
      console.error(e);
    }
    this.sounds.stopContinuous();
    this.session.event(completed ? "fine_sessione" : "sessione_interrotta");
    if (completed && !this.bellAlreadyPlayed) this.sounds.play("bell");
    this.show(tr("Analysing…", "Analisi in corso…"), tr("Saving the data and preparing the results", "Salvo i dati e preparo i risultati"), "empty");
    this.runCount.textContent = "";
    this.stopButton.disabled = true;
    await this.session.stopRecording();
    let outcome = { html: "", results: {}, figures: [], summary: "" };
    try {
      outcome = { ...outcome, ...((await this.analyse(completed)) || {}) };
    } catch (e) {
      console.error(e);
      outcome.html = tr("<h2>The analysis failed</h2><p>The raw data and the events are saved anyway. This is the reason:</p>",
        "<h2>L'analisi non è riuscita</h2><p>I dati grezzi e gli eventi sono comunque salvati. Questo è il motivo:</p>") +
        `<pre>${String(e.message || e)}</pre>`;
      outcome.summary = tr("analysis failed", "analisi non riuscita");
    }
    if (!completed) {
      outcome.html = `<p class="eb-warning">${tr("<b>Session stopped before the end:</b> the results are partial.",
        "<b>Sessione interrotta prima della fine:</b> i risultati sono parziali.")}</p>${outcome.html}`;
    }
    await this.session.close(completed, outcome.results, outcome.summary);
    // interactive report of the app (makeReport(info), like make_report on the PC) or simple report
    this.report = null;
    if (outcome.makeReport) {
      try {
        this.report = outcome.makeReport(this.session.info);
      } catch (e) {
        console.error(e);
      }
    }
    this.report ??= reportPage(this.session.info, outcome.html, outcome.figures);
    await this.session.saveText("report.html", this.report);
    this.stream.stop();
    this.resultsText.innerHTML = outcome.html;
    this.resultsFigures.innerHTML = outcome.figures.map(([svg, d]) => `<figure class="eb-group">${svg}<figcaption>${d}</figcaption></figure>`).join("");
    this.resultsFolder.textContent = `${tr("Data saved in", "Dati salvati in")}: ${this.session.where()}`;
    this._showPage(this.pResults);
  }

  _buildResultsPage() {
    const p = el(this.root, "section", "eb-page");
    const heading = el(p, "header", "eb-heading");
    el(heading, "h1", "eb-title", tr("Results", "Risultati"));
    el(heading, "p", "eb-subtitle", this.TITLE);
    this.resultsText = el(p, "div", "eb-group eb-text eb-results");
    this.resultsFigures = el(p, "div", "eb-figure");
    this.resultsFolder = el(p, "p", "eb-note");
    const actions = el(p, "div", "eb-actions");
    this.reportButton = button(actions, tr("Open the report", "Apri il report"), { primary: true, action: () => this._openReport() });
    this.downloadButton = button(actions, tr("Download the files", "Scarica i file"), { action: () => this._downloadFiles() });
    this.downloadButton.hidden = files.inApp();
    button(actions, tr("Done", "Fine"), { cls: "plain", action: () => this.win.close() });
    this.pResults = p;
  }

  _openReport() {
    if (!this.report) return;
    const over = el(this.root.parentElement, "div", "eb-top");
    const bar = el(over, "div", "eb-top-bar");
    el(bar, "span", "eb-top-title", "Report");
    button(bar, tr("Done", "Fine"), { cls: "plain", action: () => over.remove() });
    const frame = el(over, "iframe", "eb-frame");
    frame.srcdoc = this.report;
  }

  _downloadFiles() {
    for (const name of Object.keys(this.session.info.file)) files.downloadFromMemory(this.session.path(name));
  }

  /** Called by the X of the window: if the experiment is running it asks for confirmation and saves. */
  async canClose() {
    if (!this.running) return true;
    if (!confirm(tr("The experiment is running. Do you want to stop it and close?\nThe data recorded so far stays saved.",
      "L'esperimento è in corso. Vuoi fermarlo e chiudere?\nI dati registrati fino a ora restano salvati."))) return false;
    await this.finish(false);
    return true;
  }

  close() {
    for (const id of this._timers) {
      clearInterval(id);
      clearTimeout(id);
    }
    this._timers = [];
    this._stopCheck();
    document.removeEventListener("keydown", this._onKey);
    if (this.running) {
      // closing without confirmation (e.g. the page changes): save what there is
      this.finish(false);
    }
    try {
      this.stopExperiment();
    } catch (e) {
      console.error(e);
    }
    this.stream.stop();
    setTimeout(() => this.sounds.close(), 3500); // let the bell finish
  }
}

export { clock, THRESHOLDS };
