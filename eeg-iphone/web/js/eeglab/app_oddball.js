// 6. Auditory oddball (eeg-lab/eeglab/apps/oddball.py): the P300, the brain response to the rare sounds you pay
// attention to. On the PC the electrode goes on the top of the head; with the headband a channel of your choice is
// used (usually Neck centre).

import { FS } from "./analysis.js";
import { ExperimentWindow, DURATION_SCALE, button, el, clock, choiceRow } from "./base.js";
import { Random, P300_WINDOW, RARE_FRACTION, RARE, p300Analysis, makeOddballSequence } from "./measures.js";
import { ORANGE, BLUE, RED, svgPlot } from "./plots.js";
import { tr } from "../lang.js";

const SOA_S = [1.1, 1.4];

class Oddball extends ExperimentWindow {
  KIND = "oddball_p300";
  TITLE = "Oddball (P300)";
  SUBTITLE = tr("Count the high-pitched sounds: the brain responds to rare sounds with a wave called P300.",
    "Conta i suoni acuti: il cervello risponde ai suoni rari con un'onda chiamata P300.");
  DEFAULT_SOURCE = [4]; // Neck centre: the point of the headband closest to where the P300 is strongest

  instructionsHtml() {
    return tr(`
    <h3>What it is for</h3>
    <p>When something <b>rare and important</b> catches your attention, the brain produces a positive wave
    about 300 thousandths of a second later: the <b>P300</b>. It is the most studied attention signal in EEG
    research. It is tiny, so you need to <b>average many repetitions</b>: that is why the test lasts a few
    minutes.</p>
    <h3>What you will do (about 5 minutes)</h3>
    <ol>
    <li>Try the sounds with the button above and adjust the volume (headphones or speaker, comfortable volume).</li>
    <li>You will hear a series of beeps: almost all <b>low</b> (all the same), every now and then a <b>high</b> one.</li>
    <li><b>Silently count only the high sounds.</b> At the end I will ask you how many you counted.</li>
    <li>Keep your eyes open on the cross, keep still, jaw relaxed.</li>
    </ol>
    <h3>Tips</h3>
    <ul>
    <li>Blink as little as possible; if you must, do it right after a low sound.</li>
    <li>It is the most delicate test: the headband must make good contact at the back, on the neck. If the signal
    check is red, better fix it first.</li>
    <li>With Bluetooth headphones the sound arrives late: for this test the iPhone speaker or wired headphones are
    better.</li>
    </ul>
    <h3>What you get</h3>
    <p>The chart of the mean response to the rare and to the frequent sounds, their difference between 250 and 500 ms
    (the P300), how many trials were valid and whether the count was right. The value is in ADC counts: compare it
    between your sessions, not with the microvolts of the studies.</p>`, `
    <h3>A cosa serve</h3>
    <p>Quando qualcosa di <b>raro e importante</b> attira la tua attenzione, il cervello produce un'onda positiva
    circa 300 millesimi di secondo dopo: la <b>P300</b>. È il segnale dell'attenzione più studiato nella ricerca
    sull'EEG. È minuscola, quindi bisogna fare la <b>media di molte ripetizioni</b>: per questo il test dura qualche
    minuto.</p>
    <h3>Cosa farai (circa 5 minuti)</h3>
    <ol>
    <li>Prova i suoni con il pulsante qui sopra e regola il volume (cuffie o altoparlante, volume comodo).</li>
    <li>Sentirai una serie di beep: quasi tutti <b>gravi</b> (uguali tra loro), ogni tanto uno <b>acuto</b>.</li>
    <li><b>Conta a mente solo i suoni acuti.</b> Alla fine ti chiederò quanti ne hai contati.</li>
    <li>Tieni gli occhi aperti sulla croce, stai fermo, mascella rilassata.</li>
    </ol>
    <h3>Consigli</h3>
    <ul>
    <li>Sbatti le palpebre il meno possibile; se devi, fallo subito dopo un suono grave.</li>
    <li>È il test più delicato: la fascia deve fare un buon contatto dietro, sulla nuca. Se il controllo del
    segnale è rosso, meglio sistemarla prima.</li>
    <li>Con le cuffie Bluetooth il suono arriva in ritardo: per questo test sono meglio l'altoparlante dell'iPhone
    o cuffie con il filo.</li>
    </ul>
    <h3>Cosa ottieni</h3>
    <p>Il grafico della risposta media ai suoni rari e a quelli frequenti, la loro differenza tra 250 e 500 ms
    (la P300), quante prove erano valide e se il conteggio era giusto. Il valore è in conteggi ADC: si confronta
    tra le tue sessioni, non con i microvolt degli studi.</p>`);
  }

  createOptions(panel) {
    this.tonesChoice = choiceRow(panel, tr("Number of sounds", "Numero di suoni"),
      [[250, tr("250 (about 5 minutes, recommended)", "250 (circa 5 minuti, consigliato)")],
        [400, tr("400 (about 8 minutes, more precise)", "400 (circa 8 minuti, più preciso)")]], 250);
    this.createSourceChoice(panel, { useAdvice: false });
    const row = el(panel, "div", "eb-row eb-row-button");
    button(row, tr("Try the sounds", "Prova i suoni"), { cls: "eb-link", action: () => this._trySounds() });
    return true;
  }

  _trySounds() {
    this.sounds.unlock();
    this.sounds.play("low");
    setTimeout(() => this.sounds.play("low"), 700);
    setTimeout(() => this.sounds.play("high"), 1400);
  }

  readOptions() {
    this.readSource();
    let n = Number(this.tonesChoice.value);
    if (DURATION_SCALE < 1) n = Math.max(40, Math.trunc(n * DURATION_SCALE)); // only in the tests
    const ctx = this.sounds.ctx;
    // keys saved in info.json: part of the data format
    this.parameters = { suoni: n, frazione_rari: RARE_FRACTION, tono_frequente_hz: 1000, tono_raro_hz: 1500,
      durata_tono_ms: 70, intervallo_s: SOA_S, finestra_p300_s: P300_WINDOW,
      ritardo_audio_s: ctx ? Number(((ctx.baseLatency || 0) + (ctx.outputLatency || 0)).toFixed(4)) : null };
  }

  // ------------------------------------------------------------------ running
  run() {
    this.rng = new Random();
    this.sequence = makeOddballSequence(this.parameters.suoni, this.rng);
    this.tones = [];
    this.i = -1;
    this.count = null;
    if (!this.sounds.ctx) {
      this.show(tr("Audio not available", "Audio non disponibile"),
        tr("I cannot play sounds: the browser has no active audio.", "Non posso suonare: il browser non ha l'audio attivo."), "empty");
      return;
    }
    this.runPhases([{ name: "preparazione", duration: 10, text: tr("Count the HIGH sounds", "Conta i suoni ACUTI"),
      subtext: tr("Eyes on the cross, keep still. The sounds start soon.", "Occhi sulla croce, stai fermo. I suoni iniziano tra poco.") }],
    () => this._startTones());
  }

  _startTones() {
    this.show(tr("Count the high sounds", "Conta i suoni acuti"), "", "cross");
    this.session.event("inizio_toni", `${this.sequence.length} suoni`);
    this._next();
  }

  _next() {
    if (!this.running) return;
    this.i += 1;
    if (this.i >= this.sequence.length) {
      this.session.event("fine_toni");
      this.after(1500, () => this._askCount());
      return;
    }
    const kind = this.sequence[this.i];
    const t = clock();
    this.sounds.play(kind === RARE ? "high" : "low");
    this.tones.push([t, kind]);
    this.session.event("tono", `${this.i + 1};${kind}`, t);
    this.progress((this.i + 1) / this.sequence.length);
    this.after(1000 * this.rng.uniform(...SOA_S), () => this._next());
  }

  /** The count of the high sounds, asked on the page (on the iPhone there are no dialog windows). */
  _askCount() {
    if (!this.running) return;
    const form = el(null, "form", "eb-counter eb-no-tap");
    const field = el(form, "input", "eb-field eb-field-large");
    Object.assign(field, { type: "number", inputMode: "numeric", min: 0, max: 999, placeholder: "0" });
    const actions = el(form, "div", "eb-actions");
    const confirmButton = button(actions, tr("Confirm", "Conferma"), { primary: true });
    confirmButton.type = "submit";
    button(actions, tr("I did not count them", "Non li ho contati"), { action: () => this._endCount(null) });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = parseInt(field.value, 10);
      this._endCount(Number.isFinite(v) && v >= 0 ? v : null);
    });
    this.show(tr("How many HIGH sounds did you count?", "Quanti suoni ACUTI hai contato?"), "", form);
    this.runCount.textContent = "";
    setTimeout(() => field.focus(), 50);
  }

  _endCount(value) {
    if (!this.running) return;
    this.count = value;
    this.session.event("conteggio", String(this.count));
    document.activeElement?.blur?.();
    this.finish(true);
  }

  // ------------------------------------------------------------------ results
  analyse() {
    const { T, x } = this.signal();
    const t0 = this.session.t0;
    const r = p300Analysis({ T, x, tones: this.tones, fs: FS });
    this.session.saveCsv("prove.csv", ["tipo", "tempo_s", "valida", "ampiezza_250_500ms"],
      r.trials.map((p) => [p.kind, Number((p.time - t0).toFixed(4)), p.valid ? "True" : "False", Number(p.amplitude.toFixed(3))]),
      tr("Every sound: kind, time, whether it was kept (no artefacts) and mean amplitude 250-500 ms",
        "Ogni suono: tipo, tempo, se è stato tenuto (senza artefatti) e ampiezza media 250-500 ms"));
    if (r.error) throw new Error(r.error);
    const { axis, rare, frequent, difference, p300, latency_ms: latency, p } = r;
    let verdict;
    let color;
    if (p300 > 0 && p < 0.01) [verdict, color] = [tr("P300 visible ✓", "P300 visibile ✓"), "var(--ios-green)"];
    else if (p300 > 0 && p < 0.05) [verdict, color] = [tr("P300 likely", "P300 probabile"), "var(--ios-yellow)"];
    else [verdict, color] = [tr("P300 not clear", "P300 non chiara"), "var(--ios-red)"];
    this.session.saveCsv("medie.csv", ["ms", "media_rari", "media_frequenti", "differenza"],
      Array.from(axis, (a, j) => [Number((a * 1000).toFixed(1)), rare.mean[j], frequent.mean[j], difference[j]]),
      tr("Mean response to the rare and frequent sounds and their difference", "Risposta media ai suoni rari, frequenti e differenza"));

    const ms = Array.from(axis, (a) => a * 1000);
    const series = [];
    for (const [m, c, name, n] of [[rare, RED, tr("high sounds (rare)", "suoni acuti (rari)"), r.n_rare],
      [frequent, BLUE, tr("low sounds (frequent)", "suoni gravi (frequenti)"), r.n_frequent]]) {
      series.push({ type: "area", x: ms, y: Array.from(m.mean, (v, j) => v + m.error[j]), y2: Array.from(m.mean, (v, j) => v - m.error[j]),
        color: c, opacity: 0.15 });
      series.push({ x: ms, y: Array.from(m.mean), color: c, width: 1.8, name: `${name}, ${n} ${tr("trials", "prove")}` });
    }
    series.push({ x: ms, y: Array.from(difference), color: "#888", dash: "5 4", name: tr("difference", "differenza") });
    const figures = [[svgPlot({
      title: tr("Mean brain response to the sounds", "Risposta media del cervello ai suoni"),
      xLabel: tr("ms from the sound", "ms dal suono"), yLabel: tr("amplitude (ADC counts)", "ampiezza (conteggi ADC)"), series,
      spans: [{ x0: P300_WINDOW[0] * 1000, x1: P300_WINDOW[1] * 1000, color: ORANGE, name: tr("P300 window", "finestra P300") }],
      vlines: [{ x: 0, color: "#888" }], hlines: [{ y: 0, color: "#888" }],
    }), tr("If the P300 is there, the red curve (rare sounds) rises above the blue one in the orange band.",
      "Se c'è la P300, la curva rossa (suoni rari) sale sopra la blu nella fascia arancione.")]];

    const nTrueRare = this.tones.filter(([, k]) => k === RARE).length;
    let countText;
    if (this.count === null) countText = tr("Count not entered.", "Conteggio non inserito.");
    else {
      const err = this.count - nTrueRare;
      const diff = `${err > 0 ? "+" : ""}${err}`;
      countText = tr(`You counted <b>${this.count}</b> high sounds out of <b>${nTrueRare}</b> ` +
        (err === 0 ? "(perfect!)." : `(difference ${diff}).`) + " A count close to the true one means you stayed attentive.",
      `Hai contato <b>${this.count}</b> suoni acuti su <b>${nTrueRare}</b> ` +
        (err === 0 ? "(perfetto!)." : `(differenza ${diff}).`) + " Un conteggio vicino a quello vero indica che sei rimasto attento.");
    }
    const pText = String(Number(p.toPrecision(3)));
    const html = tr(`
      <h2 style='color:${color}'>${verdict}</h2>
      <p style='font-size:17px'>Difference rare − frequent between 250 and 500 ms: <b>${p300.toFixed(1)}</b> (ADC counts);
      peak of the response to the rare sounds at about <b>${latency.toFixed(0)} ms</b>.</p>
      <p>Valid trials: ${r.n_rare} rare and ${r.n_frequent} frequent (the others were discarded because of blinks or
      movements). Probability that the difference is only noise: p = ${pText} (below 0.01 is a good sign).</p>
      <p>${countText}</p>
      <p>Analysed signal: <b>${this.source.nome}</b>.</p>
      <p style='color:#888'>The exact time of the peak includes the Bluetooth and audio delay, so the comparison
      between your sessions counts more than the number itself.</p>`, `
      <h2 style='color:${color}'>${verdict}</h2>
      <p style='font-size:17px'>Differenza rari − frequenti tra 250 e 500 ms: <b>${p300.toFixed(1)}</b> (conteggi ADC);
      picco della risposta ai rari a circa <b>${latency.toFixed(0)} ms</b>.</p>
      <p>Prove valide: ${r.n_rare} rari e ${r.n_frequent} frequenti (le altre sono state scartate per battiti di ciglia o
      movimenti). Probabilità che la differenza sia solo rumore: p = ${pText.replace(".", ",")} (sotto 0,01 è un buon segno).</p>
      <p>${countText}</p>
      <p>Segnale analizzato: <b>${this.source.nome}</b>.</p>
      <p style='color:#888'>Il momento esatto del picco include il ritardo del Bluetooth e dell'audio, quindi conta
      il confronto tra le tue sessioni più del numero in sé.</p>`);
    // risultati.json: the keys are part of the data format
    const results = { giudizio: verdict, p300_differenza_250_500ms: p300, latenza_picco_rari_ms: latency, p_valore: p,
      prove_valide_rari: r.n_rare, prove_valide_frequenti: r.n_frequent, suoni_totali: this.tones.length,
      rari_veri: nTrueRare, conteggio_utente: this.count, segnale_analizzato: this.source };
    return { html, results, figures, summary: `${verdict}; diff ${p300.toFixed(1)}; p=${Number(p.toPrecision(2))}` };
  }
}

export function open(body, context) {
  return new Oddball(body, context).open();
}
