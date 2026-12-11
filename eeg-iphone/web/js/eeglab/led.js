// Common logic of the virtual LEDs (eeg-lab/eeglab/apps/led_alpha.py, LedWindow): calibration on two conditions,
// threshold halfway, switching on with hysteresis, continuous sound while it is on, free use. Plus the drawing of the
// LED (widgets.Led on the PC) in iOS style.

import { FS } from "./analysis.js";
import { ExperimentWindow, el, switchRow, choiceRow } from "./base.js";
import { calibrateLed, ledLevel, ledSummary } from "./measures.js";
import { ORANGE, BLUE, PURPLE, svgPlot } from "./plots.js";
import { tr } from "../lang.js";

/** The LED: a circle that lights up, with the bar of how close you are to the threshold (halfway). */
export function makeLed(cls = "") {
  const root = el(null, "div", `led ${cls}`);
  const light = el(root, "div", "led-light");
  const message = el(light, "div", "led-message");
  const bar = el(root, "div", "led-bar");
  const level = el(bar, "div", "led-level");
  el(bar, "div", "led-threshold");
  root.set = (lv = null, on = null, text = null) => {
    if (lv !== null) {
      const v = Math.max(0, Math.min(1, lv));
      level.style.width = `${v * 100}%`;
      const g = Math.round(60 + 90 * v);
      light.style.setProperty("--off", `rgb(${g}, ${g}, ${Math.round(g * 0.8)})`);
    }
    if (on !== null) root.classList.toggle("on", !!on);
    if (text !== null) message.textContent = text;
  };
  root.set(0, false, "");
  return root;
}

export class LedWindow extends ExperimentWindow {
  VALUE_NAME = "valore"; // column name in serie_led.csv (data format)
  LOW_PHASE = "basso"; // calibration phase where the value must be low (LED off)
  HIGH_PHASE = "alto"; // calibration phase where it must be high (LED on)
  SKIP_S = 3.0; // seconds discarded at the start of every calibration phase
  WINDOW_S = 2.0; // seconds of signal used for every computation
  PERIOD_MS = 250; // how often the LED updates
  MIN_SEPARATION = 0.1; // below this difference (log10) the calibration is not reliable
  DEFAULT_SOURCE = [4]; // Neck centre

  computeValue(x) {
    throw new Error("to be redefined");
  }

  calibrationPhases() {
    return [];
  }

  usePhase(minutes) {
    return null;
  }

  makeLed() {
    return makeLed();
  }

  resultExplanationHtml() {
    return "";
  }

  createOptions(panel) {
    this.durationChoice = choiceRow(panel, tr("Free use after the calibration", "Uso libero dopo la taratura"),
      [2, 5, 10].map((m) => [m, tr(`${m} minutes`, `${m} minuti`)]), 2);
    this.soundChoice = switchRow(panel, tr("Soft sound when the LED is on", "Suono leggero quando il LED è acceso"), true);
    this.createSourceChoice(panel);
    return true;
  }

  readOptions() {
    this.readSource();
    // keys saved in info.json: part of the data format
    this.parameters = { uso_minuti: Number(this.durationChoice.value), suono: this.soundChoice.checked,
      finestra_s: this.WINDOW_S, aggiornamento_ms: this.PERIOD_MS };
  }

  // ------------------------------------------------------------------ running
  run() {
    this.series = []; // [time, value, smooth value, level, on, phase]
    this.calibrated = false;
    this.on = false;
    this.smooth = null;
    this.calibration = null;
    this.led = this.makeLed();
    const phases = [...this.calibrationPhases(), this.usePhase(this.parameters.uso_minuti)];
    this._ledTimer = this.every(this.PERIOD_MS, () => this._updateLed());
    this.runPhases(phases, () => this.finish(true));
  }

  phaseStarted(phase) {
    if (phase.name === "uso" && !this.calibrated) this._calibrate();
  }

  _updateLed() {
    if (!this.running) return;
    const { T, X } = this.stream.last(this.WINDOW_S);
    if (T.length < 0.9 * this.WINDOW_S * FS) return;
    const value = this.computeValue(this.sourceValues(X));
    if (value === null || !Number.isFinite(value)) return;
    this.smooth = this.smooth === null ? value : 0.6 * this.smooth + 0.4 * value;
    const name = this.currentPhase()?.name ?? "";
    let level = null;
    if (this.calibrated) {
      const r = ledLevel(this.smooth, this.calibration, this.on);
      level = r.level;
      if (r.on !== this.on) {
        this.on = r.on;
        this.session.event(r.on ? "led_acceso" : "led_spento");
        if (this.parameters.suono) {
          if (r.on) this.sounds.startContinuous();
          else this.sounds.stopContinuous();
        }
      }
      this.led.set(level, this.on, "");
    } else {
      this.led.set(0, false, tr("calibrating…", "taratura…"));
    }
    this.series.push([T[T.length - 1], value, this.smooth, level, this.on, name]);
  }

  _calibrate() {
    const starts = {};
    for (const name of [this.LOW_PHASE, this.HIGH_PHASE]) starts[name] = this.phaseTimes(name).map(([a]) => a);
    const c = calibrateLed(this.series, this.LOW_PHASE, this.HIGH_PHASE, starts, this.SKIP_S);
    if (!c) {
      this.runSubtext.textContent = tr("Calibration failed: not enough data arrived. The LED will stay off.",
        "Taratura non riuscita: non sono arrivati abbastanza dati. Il LED resterà spento.");
      this.runSubtext.hidden = false;
      this.session.event("taratura_fallita");
      return;
    }
    this.calibration = c;
    this.calibrated = true;
    this.session.event("taratura", `basso=${c.mediana_basso.toFixed(3)};alto=${c.mediana_alto.toFixed(3)};` +
      `soglia=${c.soglia.toFixed(3)};accuratezza=${c.accuratezza_taratura.toFixed(2)}`);
    const sep = c.mediana_alto - c.mediana_basso;
    const ratio = c.rapporto.toFixed(2);
    if (sep <= 0) {
      this.runSubtext.innerHTML = "<span style='color:var(--ios-red)'>" + tr(`Careful: during the calibration the ` +
        `signal went the opposite way from expected (x${ratio}). The LED will not be reliable: check the headband and ` +
        "try again.",
      `Attenzione: in taratura il segnale è andato al contrario del previsto (x${ratio}). Il LED non sarà ` +
        "affidabile: controlla la fascia e riprova.") + "</span>";
      this.runSubtext.hidden = false;
    } else if (sep < this.MIN_SEPARATION) {
      this.runSubtext.innerHTML = "<span style='color:var(--ios-yellow)'>" + tr(`Careful: during the calibration the ` +
        `difference is small (x${ratio}). The LED may light up at random: check the headband.`,
      `Attenzione: in taratura la differenza è piccola (x${ratio}). Il LED potrebbe accendersi a caso: controlla ` +
        "la fascia.") + "</span>";
      this.runSubtext.hidden = false;
    }
  }

  stopExperiment() {
    if (this._ledTimer) clearInterval(this._ledTimer);
    this.sounds.stopContinuous();
  }

  // ------------------------------------------------------------------ results
  analyse() {
    if (!this.series?.length) throw new Error(tr("No data processed during the session.", "Nessun dato elaborato durante la sessione."));
    const t0 = this.session.t0;
    this.session.saveCsv("serie_led.csv",
      ["tempo_s", this.VALUE_NAME, `${this.VALUE_NAME}_liscio`, "livello_0_1", "acceso", "fase"],
      this.series.map(([t, v, s, lv, a, f]) => [Number((t - t0).toFixed(3)), Number(v.toFixed(4)), Number(s.toFixed(4)),
        lv === null ? "" : Number(lv.toFixed(3)), a ? 1 : 0, f]),
      tr(`Every ${this.PERIOD_MS} ms: measured value (${this.VALUE_NAME}, log10 scale), LED level and whether it was on`,
        `Ogni ${this.PERIOD_MS} ms: valore misurato (${this.VALUE_NAME}, scala log10), livello del LED e se era acceso`));
    const r = ledSummary(this.series, this.PERIOD_MS);
    const { percentuale_acceso: pct, accensioni: switchOns, durata_media_acceso_s: meanDuration,
      secondi_alla_prima_accensione: first } = r;

    const times = this.series.map(([t]) => t - t0);
    const smooth = this.series.map(([, , s]) => s);
    const high = Math.max(...smooth);
    const spans = [];
    for (const [name, color, text] of [[this.LOW_PHASE, BLUE, tr("calibration: LED off", "taratura: LED spento")],
      [this.HIGH_PHASE, ORANGE, tr("calibration: LED on", "taratura: LED acceso")]]) {
      this.phaseTimes(name).forEach(([a, b], k) => spans.push({ x0: a - t0, x1: (b ?? a) - t0, color, name: k ? "" : text }));
    }
    const onTimes = this.series.map(([t, , , , a]) => (a ? t - t0 : null)).filter((v) => v !== null);
    const figure = svgPlot({
      title: tr("Your signal and the LED threshold", "Il tuo segnale e la soglia del LED"),
      xLabel: tr("seconds from the start", "secondi dall'inizio"), yLabel: `${this.VALUE_NAME} (log10)`,
      series: [
        { x: times, y: smooth, color: PURPLE, name: tr(`${this.VALUE_NAME} (smoothed)`, `${this.VALUE_NAME} (lisciato)`) },
        ...(onTimes.length ? [{ type: "points", symbol: "|", radius: 6, x: onTimes, y: onTimes.map(() => high), color: "#e0a800",
          name: tr("LED on", "LED acceso") }] : []),
      ],
      spans: spans.map((f) => ({ ...f, name: f.name || undefined })),
      hlines: this.calibration ? [{ y: this.calibration.soglia, color: "#888", dash: "5 4", name: tr("threshold", "soglia") }] : [],
    });
    const figures = [[figure, tr("Above the dashed line the LED lights up. The colored bands are the calibration.",
      "Sopra la linea tratteggiata il LED si accende. Le fasce colorate sono la taratura.")]];
    let calibrationHtml;
    if (this.calibration) {
      const c = this.calibration;
      const quality = c.accuratezza_taratura >= 0.85 ? tr("good", "buona")
        : c.accuratezza_taratura >= 0.7 ? tr("fair", "discreta") : tr("poor", "scarsa");
      const ratio = c.rapporto.toFixed(2);
      const acc = (100 * c.accuratezza_taratura).toFixed(0);
      calibrationHtml = tr(`<p>Calibration: in the two conditions the signal differed by <b>${ratio} times</b>; with the ` +
        `chosen threshold the calibration was recognised correctly <b>${acc}%</b> of the time (${quality} quality).</p>`,
      `<p>Taratura: nelle due condizioni il segnale differiva di <b>${ratio} volte</b>; con la soglia scelta la ` +
        `taratura veniva riconosciuta giusta il <b>${acc}%</b> delle volte (qualità ${quality}).</p>`);
    } else {
      calibrationHtml = "<p style='color:#e74c3c'>" + tr("Calibration failed: the LED could not work.",
        "Taratura non riuscita: il LED non ha potuto funzionare.") + "</p>";
    }
    const firstText = first !== null ? tr(`First switch-on after ${first.toFixed(1)} s.`, `Prima accensione dopo ${first.toFixed(1)} s.`)
      : tr("The LED never lit up during the free use.", "Il LED non si è mai acceso nell'uso libero.");
    const html = tr(`
      <h2>LED on for ${pct.toFixed(0)}% of the free time</h2>
      <p style='font-size:17px'>Switch-ons: <b>${switchOns}</b>, mean duration <b>${meanDuration.toFixed(1)} s</b>.
      ${firstText}</p>`, `
      <h2>LED acceso per il ${pct.toFixed(0)}% del tempo libero</h2>
      <p style='font-size:17px'>Accensioni: <b>${switchOns}</b>, durata media <b>${meanDuration.toFixed(1)} s</b>.
      ${firstText}</p>`) + calibrationHtml + this.resultExplanationHtml();
    // risultati.json: the keys are part of the data format
    const results = { ...r, taratura: this.calibration, segnale_analizzato: this.source };
    const summary = this.calibration
      ? tr(`on ${pct.toFixed(0)}%; ${switchOns} switch-ons; calibration x${this.calibration.rapporto.toFixed(2)}`,
        `acceso ${pct.toFixed(0)}%; ${switchOns} accensioni; taratura x${this.calibration.rapporto.toFixed(2)}`)
      : tr(`on ${pct.toFixed(0)}%; calibration failed`, `acceso ${pct.toFixed(0)}%; taratura fallita`);
    return { html, results, figures, summary };
  }
}
