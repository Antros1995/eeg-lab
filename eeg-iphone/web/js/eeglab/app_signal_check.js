// 1. Signal check (eeg-lab/eeglab/apps/signal_check.py) with the 6-channel headband: contact of the
// snaps and hum, channel by channel, with the same traffic lights as the PC (analysis.quality, checked with
// test/test_eeglab.js). On the PC usually only CH1 is checked; here all 6 (they can be removed).

import { Plot } from "../chords/plot.js";
import { FS, GREEN, YELLOW, RED, WAITING, filtered, worst, psd, quality } from "./analysis.js";
import { ExperimentWindow, button, uiColor, themeColors, el, formatDuration, switchRow } from "./base.js";
import { headbandSvg, CHANNEL_POINTS } from "./montages.js";
import { stateColor, svgLine } from "./report.js";
import { tr } from "../lang.js";

const UI_GREEN = "var(--ios-green)";
const UI_YELLOW = "var(--ios-yellow)";
const UI_RED = "var(--ios-red)";

class SignalCheck extends ExperimentWindow {
  KIND = "controllo_segnale";
  TITLE = tr("Signal check", "Controllo segnale");
  SUBTITLE = tr("Required: do it every time you put on the headband, before any test.",
    "Obbligatorio: da fare ogni volta che metti la fascia, prima di qualunque test.");
  INITIAL_CHECK = false; // this is the check

  instructionsHtml() {
    return tr(`
    <h3>What it is for</h3>
    <p>It checks that the snaps of the headband touch the skin well and that the <b>mains hum</b> (50 Hz)
    is low. If the signal is bad, any experiment gives wrong results: this check saves you from
    recording useless data.</p>
    <h3>What you will do (1-3 minutes)</h3>
    <ol>
    <li>Put on the headband and attach the cables as in the drawing.</li>
    <li>Choose below which channels to check (usually all 6).</li>
    <li>Press <b>Start</b>, sit comfortably, keep still and relax your face, jaw and neck.</li>
    <li>Watch the traffic lights. Right after putting on the headband it is normal for them to be yellow or red:
    the contact improves by itself in 1-2 minutes. If they stay red, follow the advice written next to them.</li>
    <li>When they are green (or at least yellow) press <b>Done: save the check</b>.</li>
    </ol>
    <h3>How to read the traffic lights</h3>
    <ul>
    <li><span style="color:${UI_GREEN}">&#9679;</span> <b>Green</b>: good signal, you can do the tests.</li>
    <li><span style="color:${UI_YELLOW}">&#9679;</span> <b>Yellow</b>: usable, but a bit disturbed (hum or tense muscles).</li>
    <li><span style="color:${UI_RED}">&#9679;</span> <b>Red</b>: snap detached, saturated, too weak or too much hum. Fix it before the tests.</li>
    </ul>
    <p>You will also see the live signal and its spectrum: a good EEG signal is an irregular, "quiet"
    wave; in the spectrum the 50 Hz peak must be small. Unconnected channels are always red.</p>
    <p class="eb-muted">The color thresholds are provisional (the same as the PC): they are to be tuned on real
    recordings.</p>`, `
    <h3>A cosa serve</h3>
    <p>Verifica che i bottoncini della fascia tocchino bene la pelle e che il <b>ronzio della corrente
    elettrica</b> (50 Hz) sia basso. Se il segnale è cattivo, qualunque esperimento dà risultati sbagliati:
    questo controllo ti evita di registrare dati inutili.</p>
    <h3>Cosa farai (1-3 minuti)</h3>
    <ol>
    <li>Metti la fascia e aggancia i cavi come nel disegno.</li>
    <li>Scegli qui sotto quali canali controllare (di solito tutti e 6).</li>
    <li>Premi <b>Inizia</b>, siediti comodo, stai fermo e rilassa viso, mascella e collo.</li>
    <li>Guarda i semafori. Appena messa la fascia è normale che siano gialli o rossi: il contatto migliora
    da solo in 1-2 minuti. Se restano rossi, segui il consiglio scritto accanto.</li>
    <li>Quando sono verdi (o almeno gialli) premi <b>Fatto: salva il controllo</b>.</li>
    </ol>
    <h3>Come leggere i semafori</h3>
    <ul>
    <li><span style="color:${UI_GREEN}">&#9679;</span> <b>Verde</b>: segnale buono, puoi fare i test.</li>
    <li><span style="color:${UI_YELLOW}">&#9679;</span> <b>Giallo</b>: usabile, ma un po' disturbato (ronzio o muscoli tesi).</li>
    <li><span style="color:${UI_RED}">&#9679;</span> <b>Rosso</b>: bottoncino staccato, saturo, troppo debole o troppo ronzio. Sistemalo prima dei test.</li>
    </ul>
    <p>Vedrai anche il segnale in tempo reale e il suo spettro: un buon segnale EEG è un'onda irregolare e
    "tranquilla"; nello spettro il picco a 50 Hz deve essere piccolo. I canali non collegati sono sempre rossi.</p>
    <p class="eb-muted">Le soglie dei colori sono provvisorie (le stesse del PC): vanno tarate sulle registrazioni
    vere.</p>`);
  }

  createOptions(panel) {
    this.choices = this.CHANNELS.map((c) => switchRow(panel, this.channelName(c), true));
    return true;
  }

  readOptions() {
    const chosen = this.choices.map((cb, i) => (cb.checked ? i : -1)).filter((i) => i >= 0);
    this.CHANNELS = chosen.length ? chosen : [0];
    this.parameters = { canali_controllati: this.CHANNELS.map((c) => c + 1) };
  }

  // ------------------------------------------------------------------ live monitor
  run() {
    const monitor = el(null, "div", "sc-monitor eb-no-tap");
    const left = el(monitor, "div", "sc-left");
    el(left, "h2", "eb-header", tr("Adjust the headband until the traffic lights turn green",
      "Sistema la fascia finché i semafori diventano verdi"));
    const body = el(left, "div", "eb-group eb-list");
    this.rows = new Map();
    for (const c of this.CHANNELS) {
      const row = el(body, "div", "eb-item");
      const light = el(row, "span", "eb-dot");
      const texts = el(row, "div", "eb-item-texts");
      el(texts, "div", "eb-item-title", this.channelName(c));
      const text = el(texts, "div", "eb-item-sub", "…");
      row.addEventListener("click", () => this._choosePlot(c));
      this.rows.set(c, { row, light, text });
    }
    el(left, "p", "eb-note", tr("Tap a channel to see its plot and the advice.", "Tocca un canale per vederne il grafico e il consiglio."));
    this.drawing = el(left, "div", "eb-group eb-check-drawing");
    this.infoLine = el(left, "p", "eb-note");
    const actions = el(left, "div", "eb-actions sc-actions");
    button(actions, tr("Done: save the check", "Fatto: salva il controllo"), { primary: true, action: () => this.finish(true) });

    const right = el(monitor, "div", "sc-right");
    this.timeTitle = el(right, "h2", "eb-header", "");
    const theme = themeColors(this.root);
    const options = { background: theme.card, foreground: theme.text, grid: 0.12, visible: () => this.win.visible() };
    this.timePlot = new Plot(el(right, "div", "eb-group eb-plot"), { ...options, bottom: tr("seconds", "secondi"), zoomY: true });
    this.timeCurve = this.timePlot.line({ color: theme.accent, width: 1.4 });
    el(right, "h2", "eb-header", tr("Spectrum (the 50 Hz peak must be small)", "Spettro (il picco a 50 Hz deve essere piccolo)"));
    this.spectrumPlot = new Plot(el(right, "div", "eb-group eb-plot"), {
      ...options, bottom: tr("frequency (Hz)", "frequenza (Hz)"), formatY: (v, step) => (step >= 1 ? `1e${Math.round(v)}` : ""),
    });
    this.spectrumCurve = this.spectrumPlot.line({ color: theme.yellow, width: 1.4 });

    this.show("", "", monitor);
    this.runCount.hidden = true;
    this.plotChannel = this.CHANNELS[0];
    this.timeTitle.textContent = this._plotTitle(this.plotChannel);
    this.rows.get(this.CHANNELS[0]).row.classList.add("chosen");
    this.history = [];
    this.startTime = performance.now() / 1000;
    this._lastHistory = -10;
    this.firstGreen = null;
    this._update();
    this.timer = this.every(500, () => this._update());
  }

  _plotTitle(c) {
    return tr(`${this.channelName(c)} · last 4 s, filtered 1-40 Hz`, `${this.channelName(c)} · ultimi 4 s, filtrato 1-40 Hz`);
  }

  _choosePlot(c) {
    this.plotChannel = c;
    this.timeTitle.textContent = this._plotTitle(c);
    for (const [k, r] of this.rows) r.row.classList.toggle("chosen", k === c);
    this._update(true);
    // on the phone the plots are below: you get there by scrolling
  }

  _update(plotOnly = false) {
    if (!this.running) return;
    const fs = FS;
    const { X } = this.stream.last(4.0);
    const elapsed = performance.now() / 1000 - this.startTime;
    if (!plotOnly) {
      const save = elapsed - this._lastHistory >= 2.0;
      const states = [];
      const colors = {};
      for (const [c, { light, text }] of this.rows) {
        const q = X[c]?.length ? quality(X[c], fs) : { stato: WAITING, motivo: tr("Waiting for data…", "In attesa dei dati…") };
        states.push(q.stato);
        light.style.background = uiColor(q.stato);
        colors[CHANNEL_POINTS[c]] = uiColor(q.stato);
        const details = "rapporto_50hz" in q
          ? `<div class="eb-muted">${tr("50 Hz hum", "ronzio 50 Hz")} ${q.rapporto_50hz} · ${tr("muscles", "muscoli")} ` +
            `${q.rapporto_muscoli} · ${tr("amplitude", "ampiezza")} ${q.ampiezza_eeg}</div>`
          : "";
        const advice = q.consiglio ? `<div class="eb-item-advice sc-advice">${q.consiglio}</div>` : "";
        text.innerHTML = `${q.motivo}${advice}${details}`;
        if (save && "rapporto_50hz" in q) {
          this.history.push([Math.round(elapsed * 10) / 10, c + 1, q.stato, q.rapporto_50hz, q.rapporto_muscoli, q.ampiezza_eeg]);
        }
      }
      if (save) this._lastHistory = elapsed;
      if (states.length && states.every((s) => s === GREEN) && this.firstGreen === null) {
        this.firstGreen = elapsed;
        this.session.event("tutti_verdi");
      }
      this.drawing.innerHTML = headbandSvg({ colors });
      const f = this.stream.measuredRate();
      const time = `${tr("time", "tempo")}: ${formatDuration(elapsed)}`;
      this.infoLine.textContent = f
        ? `${tr(`Data received: ${f.toFixed(0)} per second (expected 500)`, `Dati ricevuti: ${f.toFixed(0)} al secondo (attesi 500)`)} · ${time}`
        : time;
    }
    const c = this.plotChannel;
    if (X[c] && X[c].length > 3 * fs) {
      const y = filtered(X[c], fs);
      const t = Float64Array.from(y, (_, i) => i / fs - y.length / fs);
      this.timeCurve.data(t, y);
      const s = psd(X[c], fs, 2.0, 70);
      if (s) {
        const fx = [];
        const py = [];
        for (let k = 0; k < s.f.length; k++) {
          if (s.f[k] >= 0.5) {
            fx.push(s.f[k]);
            py.push(Math.log10(Math.max(s.P[k], 1e-6)));
          }
        }
        this.spectrumCurve.data(fx, py);
      }
    }
  }

  stopExperiment() {
    this.timePlot?.destroy();
    this.spectrumPlot?.destroy();
    this.timePlot = this.spectrumPlot = null;
  }

  // ------------------------------------------------------------------ results
  analyse() {
    const { X } = this.session.data();
    const fs = FS;
    const n = 5 * fs;
    const final = [];
    for (const c of this.CHANNELS) {
      const x = X[c] ?? new Float64Array(0);
      const q = x.length >= fs ? quality(x.subarray(Math.max(0, x.length - n)), fs)
        : { stato: WAITING, motivo: tr("Not enough data", "Dati insufficienti") };
      q.canale = c + 1;
      q.nome = this.channelName(c);
      final.push(q);
    }
    const state = worst(final.map((q) => q.stato));
    const rate = this.stream.measuredRate();
    this.session.info.canali_usati = this.CHANNELS.map((c) => c + 1);
    this.session.info.controllo_iniziale = { stato: state, canali: final, freq_misurata: rate };
    this.session.saveCsv("qualita_nel_tempo.csv",
      ["secondi", "canale", "stato", "rapporto_50hz", "rapporto_muscoli", "ampiezza_eeg"],
      this.history, tr("State of every channel every 2 seconds during the check",
        "Stato di ogni canale ogni 2 secondi durante il controllo"));
    const greens = this.history.filter((r) => r[2] === GREEN).length;
    const greenPct = this.history.length ? (100 * greens) / this.history.length : 0;

    const figures = [];
    for (const c of this.CHANNELS) {
      const x = X[c];
      if (!x || x.length <= 3 * fs) continue;
      const last = x.subarray(x.length - n);
      const y = filtered(last, fs);
      const name = this.channelName(c);
      const time = svgLine({ x: Array.from(y, (_, i) => i / fs), y, title: tr(`${name}: last 5 s (filtered 1-40 Hz)`,
        `${name}: ultimi 5 s (filtrato 1-40 Hz)`), xLabel: tr("seconds", "secondi"), color: "#257de0" });
      const s = psd(x.subarray(Math.max(0, x.length - 10 * fs)), fs, 2.0, 70);
      const fx = [];
      const py = [];
      for (let k = 0; s && k < s.f.length; k++) {
        if (s.f[k] >= 0.5) {
          fx.push(s.f[k]);
          py.push(s.P[k]);
        }
      }
      const spectrum = fx.length ? svgLine({ x: fx, y: py, logY: true, title: tr(`${name}: spectrum`, `${name}: spettro`),
        xLabel: "Hz", band: [48, 52, tr("50 Hz (hum)", "50 Hz (ronzio)")], color: "#e76624" }) : "";
      figures.push([`<div class="figure-grid">${time}${spectrum}</div>`,
        tr(`${name}: on the left the signal at the end of the check, on the right the spectrum (the red band is the 50 Hz hum).`,
          `${name}: a sinistra il segnale alla fine del controllo, a destra lo spettro (la fascia rossa è il ronzio a 50 Hz).`)]);
    }

    const rows = final.map((q) =>
      `<li><span style="color:${stateColor(q.stato)}; font-size:18px">&#9679;</span> <b>${q.nome}: ${q.motivo}</b>` +
      (q.consiglio ? ` — ${q.consiglio}` : "") +
      ("rapporto_50hz" in q ? `<br><small>${tr("50 Hz hum", "ronzio 50 Hz")} ${q.rapporto_50hz} · ${tr("muscles", "muscoli")} ` +
        `${q.rapporto_muscoli} · ${tr("amplitude", "ampiezza")} ${q.ampiezza_eeg}</small>` : "") +
      "</li>").join("");
    const verdict = {
      [GREEN]: tr("Ready for the experiments.", "Pronto per gli esperimenti."),
      [YELLOW]: tr("You can do an experiment, but the signal can be improved.", "Si può fare un esperimento, ma il segnale si può migliorare."),
      [RED]: tr("Better fix the headband before doing an experiment.", "Meglio sistemare la fascia prima di fare un esperimento."),
    }[state] ?? tr("There is not enough data to judge.", "Non ci sono abbastanza dati per giudicare.");
    const greenTime = this.firstGreen !== null
      ? tr(`All the channels turned green after <b>${formatDuration(this.firstGreen)}</b>.`,
        `Tutti i canali sono diventati verdi dopo <b>${formatDuration(this.firstGreen)}</b>.`)
      : tr("The channels were never all green at the same time.", "I canali non sono mai stati tutti verdi insieme.");
    const good = final.filter((q) => q.stato === GREEN).length;
    const usable = final.filter((q) => q.stato === GREEN || q.stato === YELLOW).length;
    const rateText = rate ? tr(`${rate.toFixed(0)} per second`, `${rate.toFixed(0)} al secondo`) : tr("not measured", "non misurati");
    const html = `
      <h2 style="color:${stateColor(state)}">${verdict}</h2>
      <p>${tr("Green channels", "Canali verdi")}: <b>${good}</b> ${tr("of", "su")} ${final.length}; ` +
      `${tr("usable (green or yellow)", "usabili (verdi o gialli)")}: <b>${usable}</b>.</p>
      <ul>${rows}</ul>
      <p>${greenTime} ${tr(`Green for ${greenPct.toFixed(0)}% of the measurements.`, `Verde per il ${greenPct.toFixed(0)}% delle misure.`)}</p>
      <p>${tr("Data received", "Dati ricevuti")}: ${rateText} (${tr("expected 500", "attesi 500")}).</p>`;
    // risultati.json: the keys are part of the data format
    const results = {
      stato_finale: state, canali: final, secondi_al_verde: this.firstGreen,
      percentuale_misure_verdi: Math.round(greenPct * 10) / 10, freq_misurata: rate,
    };
    return { html, results, figures, summary: tr(`${state}; green ${good}/${final.length}`, `${state}; verdi ${good}/${final.length}`) };
  }
}

export function open(body, context) {
  return new SignalCheck(body, context).open();
}
