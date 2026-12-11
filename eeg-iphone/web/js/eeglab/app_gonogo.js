// 5. Go/NoGo (eeg-lab/eeglab/apps/gonogo.py): attention, speed and impulse control.
// On the iPhone you respond by tapping the screen anywhere (in Chrome also with the space bar).
// The EEG is optional; with the headband the brain response is looked at on a channel of your choice (Forehead centre).

import { FS, filtered } from "./analysis.js";
import { ExperimentWindow, DURATION_SCALE, el, clock } from "./base.js";
import { previousSessions } from "./session.js";
import {
  Random, NOGO, MIN_RT_MS, CORRECT, CORRECT_INHIBITION, OMISSION, ANTICIPATED, COMMISSION,
  makeGoNogoSequence, validEpochs, epochMean, goNogoStatistics, judgeGoNogo,
} from "./measures.js";
import { ORANGE, BLUE, GRAY, RED, svgPlot, svgHistogram } from "./plots.js";
import { tr } from "../lang.js";

const STIMULUS_MS = 250;
const SOA_S = [1.1, 1.4]; // time between the start of one letter and the next

/** The stimulus in the centre: a big letter or the fixation cross. */
function makeStimulus() {
  const s = el(null, "div", "stimulus");
  s.letter = (text) => {
    s.textContent = text;
    s.classList.remove("cross");
  };
  s.cross = () => {
    s.textContent = "+";
    s.classList.add("cross");
  };
  s.clear = () => {
    s.textContent = "";
  };
  return s;
}

class GoNoGo extends ExperimentWindow {
  KIND = "go_nogo";
  TITLE = "Go/NoGo";
  SUBTITLE = tr("Attention and impulse control: tap for every letter, except the X.",
    "Attenzione e controllo degli impulsi: tocca per ogni lettera, tranne la X.");
  EEG_REQUIRED = false;
  DEFAULT_SOURCE = [1]; // Forehead centre: the response to the "brake" is stronger at the front

  instructionsHtml() {
    return tr(`
    <h3>What it is for</h3>
    <p>It measures three aspects of attention: <b>how fast you are</b>, <b>how consistent you are</b> (whether your
    times change a lot from one letter to the next) and <b>how well you can hold back</b> when you must not respond.
    These aspects are among the most studied in attention research. Here they are for comparing yourself with
    yourself on different days, <b>not for a diagnosis</b>.</p>
    <h3>What you will do (about 5 minutes)</h3>
    <ol>
    <li>Letters appear in the middle of the screen, one at a time, for a moment.</li>
    <li><b>Tap the screen</b> as fast as possible for <b>every letter</b>…</li>
    <li>…<b>except when the X appears</b>: then <b>do not tap</b>.</li>
    <li>First a <b>practice of 10 letters</b> with a comment after every answer. Then tap the screen for the real test:
    <b>160 letters</b>, without comments.</li>
    </ol>
    <h3>Tips</h3>
    <ul>
    <li>Speed and accuracy both count: do not wait too long, but do not tap at random.</li>
    <li>If you make a mistake, do not think about it and carry on.</li>
    <li>Put the iPhone on the table and keep a finger above the screen, always at the same spot.</li>
    </ul>
    <h3>What you get</h3>
    <p>Mean reaction time, variability of the times, missed letters (<i>omissions</i>), X tapped by mistake
    (<i>commissions</i>), comparison between the first and second half (drop in attention) and between your
    sessions. With the headband there is also an exploratory chart of the brain's response to the X.</p>`, `
    <h3>A cosa serve</h3>
    <p>Misura tre cose dell'attenzione: <b>quanto sei veloce</b>, <b>quanto sei costante</b> (se i tuoi tempi
    cambiano molto da una lettera all'altra) e <b>quanto riesci a trattenerti</b> quando non devi rispondere.
    Questi aspetti sono tra quelli più studiati nella ricerca sull'attenzione. Qui servono per confrontarti con te
    stesso in giorni diversi, <b>non per una diagnosi</b>.</p>
    <h3>Cosa farai (circa 5 minuti)</h3>
    <ol>
    <li>Al centro dello schermo compaiono delle lettere, una alla volta, per un attimo.</li>
    <li><b>Tocca lo schermo</b> il più velocemente possibile per <b>ogni lettera</b>…</li>
    <li>…<b>tranne quando compare la X</b>: allora <b>non toccare</b>.</li>
    <li>Prima una <b>prova di 10 lettere</b> con un commento dopo ogni risposta. Poi tocca lo schermo per il test vero:
    <b>160 lettere</b>, senza commenti.</li>
    </ol>
    <h3>Consigli</h3>
    <ul>
    <li>Velocità e precisione contano entrambe: non aspettare troppo, ma non toccare a caso.</li>
    <li>Se sbagli, non pensarci e continua.</li>
    <li>Appoggia l'iPhone sul tavolo e tieni un dito sopra lo schermo, sempre nello stesso punto.</li>
    </ul>
    <h3>Cosa ottieni</h3>
    <p>Tempo di reazione medio, variabilità dei tempi, lettere mancate (<i>omissioni</i>), X toccate per sbaglio
    (<i>commissioni</i>), confronto tra prima e seconda metà (calo dell'attenzione) e tra le tue sessioni.
    Con la fascia c'è anche un grafico esplorativo della risposta del cervello alle X.</p>`);
  }

  createOptions(panel) {
    this.createSourceChoice(panel, { label: tr("Channel for the brain response", "Canale per la risposta del cervello"), useAdvice: false });
    return true;
  }

  readOptions() {
    this.readSource();
    let nGo = 120;
    let nNogo = 40;
    if (DURATION_SCALE < 1) { // only in the tests
      nGo = Math.max(6, Math.trunc(nGo * DURATION_SCALE));
      nNogo = Math.max(3, Math.trunc(nNogo * DURATION_SCALE));
    }
    // keys saved in info.json: part of the data format
    this.parameters = { lettere_go: nGo, lettere_nogo: nNogo, lettera_nogo: NOGO, durata_lettera_ms: STIMULUS_MS,
      intervallo_s: SOA_S, risposta_minima_ms: MIN_RT_MS, prova_lettere: 10 };
  }

  // ------------------------------------------------------------------ running
  run() {
    this.rng = new Random();
    this.state = "intro";
    this.block = null;
    this.trials = [];
    this.i = -1;
    this.practiceResults = [];
    this.stimulus = makeStimulus();
    this.stimulus.cross();
    this.runPhases([{ name: "preparazione", duration: 6, text: tr("Practice", "Prova"),
      subtext: tr("Tap the screen for every letter, except the X", "Tocca lo schermo per ogni lettera, tranne la X"),
      centre: this.stimulus }], () => this._startBlock("prova"));
  }

  /** name = "prova" (practice) or "test": part of the event names (data format). */
  _startBlock(name) {
    this.block = name;
    this.state = "block";
    this.trials = name === "prova" ? makeGoNogoSequence(7, 3, this.rng)
      : makeGoNogoSequence(this.parameters.lettere_go, this.parameters.lettere_nogo, this.rng);
    this.i = -1;
    this.stimulus.clear();
    this.show("", "", this.stimulus);
    this.runCount.textContent = "";
    this.session.event(`inizio_blocco_${name}`, `${this.trials.length} lettere`);
    this._nextTimer = this.after(800, () => this._next());
  }

  _closeTrial() {
    if (this.i < 0 || this.i >= this.trials.length) return;
    const p = this.trials[this.i];
    p.outcome = judgeGoNogo(p);
    this.session.event("esito", `${this.block};${this.i + 1};${p.outcome}`);
    if (this.block === "prova") {
      const comments = {
        [CORRECT]: [tr("Well done!", "Bene!"), "var(--ios-green)"],
        [CORRECT_INHIBITION]: [tr("Well done, you did not tap on the X!", "Bene, non hai toccato sulla X!"), "var(--ios-green)"],
        [OMISSION]: [tr("Tap for every letter (except the X)", "Tocca per ogni lettera (tranne la X)"), "var(--ios-yellow)"],
        [ANTICIPATED]: [tr("Too early: wait until you see the letter", "Troppo presto: aspetta di vedere la lettera"), "var(--ios-yellow)"],
        [COMMISSION]: [tr("Do not tap on the X!", "Sulla X non devi toccare!"), "var(--ios-red)"],
      };
      const [text, color] = comments[p.outcome];
      this.runSubtext.innerHTML = `<span style="color:${color}">${text}</span>`;
      this.runSubtext.hidden = false;
    }
  }

  _next() {
    if (!this.running) return;
    this._closeTrial();
    this.i += 1;
    if (this.i >= this.trials.length) {
      this._endBlock();
      return;
    }
    const p = this.trials[this.i];
    this.stimulus.letter(p.letter);
    p.t = clock();
    this.session.event("lettera", `${this.block};${this.i + 1};${p.kind};${p.letter}`, p.t);
    if (this.block === "test") this.progress((this.i + 1) / this.trials.length);
    this.after(STIMULUS_MS, () => this.stimulus.cross());
    this._nextTimer = this.after(1000 * this.rng.uniform(...SOA_S), () => this._next());
  }

  _endBlock() {
    this.session.event(`fine_blocco_${this.block}`);
    if (this.block === "prova") {
      this.practiceResults = this.trials;
      this.state = "waiting_tap";
      this.stimulus.clear();
      this.show(tr("Practice over", "Prova finita"), tr("Now the real test: 160 letters, about 4 minutes, without " +
        "comments.<br><b>Tap the screen</b> when you are ready.", "Ora il test vero: 160 lettere, circa 4 minuti, " +
        "senza commenti.<br><b>Tocca lo schermo</b> quando sei pronto."), this.stimulus);
    } else {
      this.finish(true);
    }
  }

  /** A response (tap or space bar); t = time of the event. */
  _response(t) {
    if (this.state === "waiting_tap") {
      this.state = "intro";
      this.stimulus.cross();
      this.runPhases([{ name: "pronti", duration: 3, text: "Test",
        subtext: tr("Tap the screen for every letter, except the X", "Tocca lo schermo per ogni lettera, tranne la X"),
        centre: this.stimulus }], () => this._startBlock("test"));
      return;
    }
    if (this.state !== "block" || this.i < 0 || this.i >= this.trials.length) return;
    const p = this.trials[this.i];
    if (p.response_t === null) {
      p.response_t = t;
      p.rt_ms = (t - p.t) * 1000;
      this.session.event("risposta", `${this.block};${this.i + 1};${p.rt_ms.toFixed(0)}`, t);
    } else {
      this.session.event("risposta_extra", `${this.block};${this.i + 1}`, t);
    }
  }

  tap(e) {
    this._response(e?.timeStamp ? e.timeStamp / 1000 : clock());
  }

  key(e) {
    if (e.code !== "Space" && e.key !== " ") return false;
    this._response(e.timeStamp ? e.timeStamp / 1000 : clock());
    return true;
  }

  stopExperiment() {
    if (this.state === "block") this._closeTrial();
    this.state = "end";
  }

  // ------------------------------------------------------------------ results
  async analyse() {
    if (this.block !== "test") throw new Error(tr("The real test did not start (only the practice).", "Il test vero non è iniziato (solo la prova)."));
    const t0 = this.session.t0;
    const trials = this.trials.filter((p) => p.outcome !== null);
    this.session.saveCsv("prove.csv", ["numero", "tipo", "lettera", "tempo_s", "tempo_reazione_ms", "esito"],
      trials.map((p, k) => [k + 1, p.kind, p.letter, p.t ? Number((p.t - t0).toFixed(4)) : "",
        p.rt_ms === null ? "" : Number(p.rt_ms.toFixed(1)), p.outcome]),
      tr("Every letter of the real test: kind, reaction time and outcome", "Ogni lettera del test vero: tipo, tempo di reazione ed esito"));
    const s = goNogoStatistics(trials);
    const { rt } = s;
    const mean = s.rt_medio_ms;
    const dev = s.variabilita_ms;

    // ---- charts of the behaviour
    const figures = [];
    const goIndex = [];
    trials.forEach((p, k) => {
      if (p.kind === "go" && p.outcome === CORRECT) goIndex.push(k + 1);
    });
    const series = [{ type: "points", x: goIndex, y: rt, color: BLUE, radius: 2.6, name: tr("correct responses", "risposte corrette") }];
    if (rt.length >= 10) {
      const moving = [];
      for (let i = 9; i < rt.length; i++) moving.push(rt.slice(i - 9, i + 1).reduce((a, b) => a + b, 0) / 10);
      series.push({ x: goIndex.slice(9), y: moving, color: ORANGE, width: 2.2, name: tr("moving average (10)", "media mobile (10)") });
    }
    const errors = trials.map((p, k) => [k + 1, p]).filter(([, p]) => p.outcome === COMMISSION);
    if (errors.length) {
      series.push({ type: "points", symbol: "x", radius: 4, x: errors.map(([k]) => k), y: errors.map(([, p]) => p.rt_ms), color: RED,
        name: tr("X tapped (commission)", "X toccata (commissione)") });
    }
    const missed = trials.map((p, k) => [k + 1, p]).filter(([, p]) => p.outcome === OMISSION).map(([k]) => k);
    if (missed.length) {
      series.push({ type: "points", symbol: "v", radius: 4, x: missed, y: missed.map(() => Math.max(...rt) * 1.1), color: GRAY,
        name: tr("missed letter", "lettera mancata") });
    }
    figures.push([svgPlot({ title: tr("Reaction times during the test", "Tempi di reazione durante il test"),
      xLabel: tr("letter no.", "lettera n."), yLabel: tr("reaction time (ms)", "tempo di reazione (ms)"), series }),
    tr("The times letter by letter: if the orange line rises towards the end, attention dropped.",
      "I tempi lettera per lettera: se la linea arancione sale verso la fine, l'attenzione è calata.")]);
    figures.push([svgHistogram({ values: rt, n: 20, title: tr("Distribution of the times", "Distribuzione dei tempi"),
      xLabel: tr("reaction time (ms)", "tempo di reazione (ms)"), color: BLUE,
      line: { x: mean, color: ORANGE, text: tr(`mean ${mean.toFixed(0)} ms`, `media ${mean.toFixed(0)} ms`) } }),
    tr("How spread the times are: the narrower the hill, the more consistent the attention.",
      "Quanto sono sparsi i tempi: più stretta la montagnetta, più costante l'attenzione.")]);

    // ---- brain response (if the electrodes are on)
    let eegHtml = "";
    if (this.withEeg) {
      const [html, figure] = this._eegAnalysis(trials);
      eegHtml = html;
      if (figure) figures.push(figure);
    }

    // ---- comparison with the past sessions
    const f0 = (v) => (v === null || v === undefined ? "–" : v.toFixed(0));
    let historyRows = "";
    for (const ps of (await previousSessions(this.KIND, this.session.folderName)).slice(-10)) {
      const r = ps.results;
      historyRows += `<tr><td>${ps.start.replace("T", " ").slice(0, 16)}</td><td>${(r.rt_medio_ms || 0).toFixed(0)}</td>` +
        `<td>${(r.variabilita_ms || 0).toFixed(0)}</td><td>${(r.omissioni_pct || 0).toFixed(1)}%</td>` +
        `<td>${(r.commissioni_pct || 0).toFixed(1)}%</td></tr>`;
    }
    historyRows += `<tr style='font-weight:bold'><td>${tr("today", "oggi")}</td><td>${mean.toFixed(0)}</td><td>${dev.toFixed(0)}</td>` +
      `<td>${s.omissioni_pct.toFixed(1)}%</td><td>${s.commissioni_pct.toFixed(1)}%</td></tr>`;
    const h1 = s.prima_meta;
    const h2 = s.seconda_meta;
    const html = tr(`
      <h2>Go/NoGo: ${s.lettere} letters</h2>
      <table>
      <tr><td><b>Mean reaction time</b></td><td>${mean.toFixed(0)} ms (median ${s.rt_mediano_ms.toFixed(0)} ms)</td></tr>
      <tr><td><b>Variability of the times</b></td><td>${dev.toFixed(0)} ms (coefficient of variation ${s.coefficiente_variazione.toFixed(2)})</td></tr>
      <tr><td><b>Missed letters</b> (omissions)</td><td>${s.omissioni} of ${s.n_go} (${s.omissioni_pct.toFixed(1)}%)</td></tr>
      <tr><td><b>X tapped by mistake</b> (commissions)</td><td>${s.commissioni} of ${s.n_nogo} (${s.commissioni_pct.toFixed(1)}%)</td></tr>
      <tr><td><b>Anticipated responses</b> (&lt; ${MIN_RT_MS} ms)</td><td>${s.anticipate}</td></tr>
      </table>
      <h3>First half → second half</h3>
      <p>Mean time ${f0(h1.rt_medio_ms)} → ${f0(h2.rt_medio_ms)} ms ·
      variability ${f0(h1.variabilita_ms)} → ${f0(h2.variabilita_ms)} ms ·
      omissions ${h1.omissioni_pct.toFixed(1)}% → ${h2.omissioni_pct.toFixed(1)}% ·
      commissions ${h1.commissioni_pct.toFixed(1)}% → ${h2.commissioni_pct.toFixed(1)}%</p>
      <p style='color:#888'>How to read them: <b>variability</b> tells how consistent your attention is (lower = more
      consistent); <b>commissions</b> measure impulsivity; <b>omissions</b> distractions. If they get worse in the
      second half, attention dropped over time. The times include a small fixed delay of screen and touch, the same
      in every session (but different from the PC one: compare the sessions made with the same device).</p>
      ${eegHtml}
      <h3>Your sessions</h3>
      <table><tr><th>date</th><th>mean time (ms)</th><th>variability (ms)</th><th>omissions</th><th>commissions</th></tr>
      ${historyRows}</table>`, `
      <h2>Go/NoGo: ${s.lettere} lettere</h2>
      <table>
      <tr><td><b>Tempo di reazione medio</b></td><td>${mean.toFixed(0)} ms (mediana ${s.rt_mediano_ms.toFixed(0)} ms)</td></tr>
      <tr><td><b>Variabilità dei tempi</b></td><td>${dev.toFixed(0)} ms (coefficiente di variazione ${s.coefficiente_variazione.toFixed(2)})</td></tr>
      <tr><td><b>Lettere mancate</b> (omissioni)</td><td>${s.omissioni} su ${s.n_go} (${s.omissioni_pct.toFixed(1)}%)</td></tr>
      <tr><td><b>X toccate per sbaglio</b> (commissioni)</td><td>${s.commissioni} su ${s.n_nogo} (${s.commissioni_pct.toFixed(1)}%)</td></tr>
      <tr><td><b>Risposte anticipate</b> (&lt; ${MIN_RT_MS} ms)</td><td>${s.anticipate}</td></tr>
      </table>
      <h3>Prima metà → seconda metà</h3>
      <p>Tempo medio ${f0(h1.rt_medio_ms)} → ${f0(h2.rt_medio_ms)} ms ·
      variabilità ${f0(h1.variabilita_ms)} → ${f0(h2.variabilita_ms)} ms ·
      omissioni ${h1.omissioni_pct.toFixed(1)}% → ${h2.omissioni_pct.toFixed(1)}% ·
      commissioni ${h1.commissioni_pct.toFixed(1)}% → ${h2.commissioni_pct.toFixed(1)}%</p>
      <p style='color:#888'>Come leggerli: la <b>variabilità</b> dice quanto è costante la tua attenzione (più bassa = più
      costante); le <b>commissioni</b> misurano l'impulsività; le <b>omissioni</b> le distrazioni. Se nella seconda metà
      peggiorano, l'attenzione è calata con il tempo. I tempi includono un piccolo ritardo fisso di schermo e
      tocco, uguale in tutte le sessioni (ma diverso da quello del PC: confronta le sessioni fatte con lo stesso apparecchio).</p>
      ${eegHtml}
      <h3>Le tue sessioni</h3>
      <table><tr><th>data</th><th>tempo medio (ms)</th><th>variabilità (ms)</th><th>omissioni</th><th>commissioni</th></tr>
      ${historyRows}</table>`);
    const { rt: _rt, n_go: _ng, n_nogo: _nn, ...numbers } = s;
    // risultati.json: the keys are part of the data format
    const results = { ...numbers, prova_iniziale: this.practiceResults.map((p) => p.outcome),
      ...(this.withEeg ? { segnale_analizzato: this.source } : {}) };
    return { html, results, figures,
      summary: `RT ${mean.toFixed(0)} ms; var ${dev.toFixed(0)}; omiss ${s.omissioni_pct.toFixed(0)}%; commiss ${s.commissioni_pct.toFixed(0)}%` };
  }

  _eegAnalysis(trials) {
    const { T, x } = this.signal();
    const y = filtered(x, FS, 0.5, 20.0);
    const groups = {};
    let axis = null;
    for (const [kind, outcome] of [["go", CORRECT], ["nogo", CORRECT_INHIBITION]]) {
      const times = trials.filter((p) => p.kind === kind && p.outcome === outcome).map((p) => p.t);
      const r = validEpochs(T, y, times, FS);
      axis = r.axis;
      groups[kind] = r.valid;
    }
    if (groups.nogo.length < 10 || groups.go.length < 10) {
      return ["<p style='color:#888'>" + tr("Brain response: too few valid trials for a reliable chart.",
        "Risposta del cervello: troppe poche prove valide per un grafico affidabile.") + "</p>", null];
    }
    const ms = Array.from(axis, (a) => a * 1000);
    const series = [];
    for (const [kind, color, name] of [["go", BLUE, tr("letters (tapped)", "lettere (toccato)")], ["nogo", RED, tr("X (held back)", "X (trattenuto)")]]) {
      const { mean, error } = epochMean(groups[kind]);
      series.push({ type: "area", x: ms, y: mean.map((v, j) => v + error[j]), y2: mean.map((v, j) => v - error[j]), color, opacity: 0.15 });
      series.push({ x: ms, y: Array.from(mean), color, name: `${name}, ${groups[kind].length} ${tr("trials", "prove")}` });
    }
    const svg = svgPlot({ title: tr("Mean brain response (exploratory)", "Risposta media del cervello (esplorativa)"),
      xLabel: tr("ms from the letter onset", "ms dalla comparsa della lettera"),
      yLabel: tr("amplitude (ADC counts)", "ampiezza (conteggi ADC)"), series, vlines: [{ x: 0, color: "#888" }] });
    const where = this.source.nome;
    return [tr(`<h3>Brain response (exploratory)</h3><p>Mean of the signal of <b>${where}</b> after the letters (tapped) ` +
      "and after the X (held back). For the X a larger positive wave between 300 and 500 ms is expected (linked to the " +
      "\"brake\"). With a single channel and few trials this result must be taken with caution.</p>",
    `<h3>Risposta del cervello (esplorativa)</h3><p>Media del segnale di <b>${where}</b> dopo le lettere (toccato) e ` +
      "dopo le X (trattenuto). Nelle X ci si aspetta un'onda positiva più ampia tra 300 e 500 ms (legata al " +
      "\"freno\"). Con un solo canale e poche prove è un risultato da prendere con cautela.</p>"),
    [svg, tr("Blue: letters you responded to. Red: X you held back on. The bands are the uncertainty.",
      "Blu: lettere a cui hai risposto. Rosso: X a cui ti sei trattenuto. Le fasce sono l'incertezza.")]];
  }
}

export function open(body, context) {
  return new GoNoGo(body, context).open();
}
