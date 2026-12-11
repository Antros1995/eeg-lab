// 3. Meditation (eeg-lab/eeglab/apps/meditation.py): records the session and the moments of distraction.
// On the iPhone a distraction is marked by tapping the screen anywhere (or with the space bar in
// Chrome); the analysed signal is chosen among the 6 channels of the headband (usually the one advised by the
// Headband test). All the channels are recorded anyway.
// At the end (even if you stop after at least 30 s) it asks how focused you were (1-10), the hours of sleep and
// coffee: they end up in info.json and risultati.json ("autovalutazione") and are used by the Analysis section.

import { FS } from "./analysis.js";
import { ExperimentWindow, button, el, clock, choiceRow } from "./base.js";
import { analyseMeditation } from "./measures.js";
import { makeReport as makeMeditationReport, simpleInShortHtml } from "./report_meditation.js";
import { ORANGE, BLUE, RED, GREEN, PURPLE, svgPlot } from "./plots.js";
import { num, tr } from "../lang.js";

const SLEEP_KEY = "eeglab.last_sleep"; // today's hours of sleep, so they are not asked at every session

class Meditation extends ExperimentWindow {
  KIND = "meditazione";
  TITLE = tr("Meditation", "Meditazione");
  SUBTITLE = tr("Record your meditation and mark the moments you get distracted.",
    "Registra la tua meditazione e segna i momenti in cui ti distrai.");
  DEFAULT_SOURCE = [4]; // Neck centre

  instructionsHtml() {
    return tr(`
    <h3>What it is for</h3>
    <p>Seeing how brain activity changes while you meditate and <b>how often you get distracted</b>.
    By comparing different sessions you can see, for example, whether distractions decrease with practice
    or whether alpha and theta waves change.</p>
    <h3>What you will do</h3>
    <ol>
    <li>Choose above the duration and whether to keep your eyes closed (recommended) or open.</li>
    <li>15 seconds to get ready: sit comfortably, back straight, head still (better if resting).</li>
    <li>A <b>bell</b> marks the start: meditate as you usually do (for example attention on the breath).</li>
    <li>Every time you <b>notice you have been distracted</b> (thoughts, planning, memories…) <b>tap the
    screen</b> anywhere, then go back to the breath. You hear a small confirmation "tick".</li>
    <li>Another bell marks the end.</li>
    </ol>
    <h3>Tips</h3>
    <ul>
    <li>Put the iPhone next to you with the screen on and keep a hand close, so you do not have to open your eyes
    to tap it. During the test the screen is dark and does not switch off by itself.</li>
    <li>There is no "right" way to do it: getting distracted is normal, what counts is noticing.</li>
    </ul>
    <h3>What you get</h3>
    <p>The course of alpha (relaxation), theta (deep states, drowsiness) and beta (mental activity) waves
    minute by minute, when you got distracted and a comparison between the start and the end of the session. Plus
    a curve of the <b>tension of the neck and jaw muscles</b>: if it rises, beta rises too, but because of the
    muscles and not the brain. To keep it low: head resting, teeth apart, soft tongue.</p>`, `
    <h3>A cosa serve</h3>
    <p>Vedere come cambia l'attività del cervello mentre mediti e <b>quanto spesso ti distrai</b>.
    Confrontando sessioni diverse puoi capire, per esempio, se con la pratica le distrazioni diminuiscono
    o se le onde alfa e theta cambiano.</p>
    <h3>Cosa farai</h3>
    <ol>
    <li>Scegli qui sopra la durata e se tenere gli occhi chiusi (consigliato) o aperti.</li>
    <li>15 secondi di preparazione: mettiti comodo, schiena dritta, testa ferma (meglio appoggiata).</li>
    <li>Una <b>campana</b> segna l'inizio: medita come fai di solito (per esempio attenzione al respiro).</li>
    <li>Ogni volta che <b>ti accorgi di esserti distratto</b> (pensieri, pianificazione, ricordi…) <b>tocca lo
    schermo</b> in un punto qualsiasi, poi torna al respiro. Senti un piccolo "tic" di conferma.</li>
    <li>Un'altra campana segna la fine.</li>
    </ol>
    <h3>Consigli</h3>
    <ul>
    <li>Appoggia l'iPhone accanto a te con lo schermo acceso e tieni una mano vicina, così non devi aprire gli occhi
    per toccarlo. Durante il test lo schermo è scuro e non si spegne da solo.</li>
    <li>Non c'è un modo "giusto" di andare: distrarsi è normale, conta accorgersene.</li>
    </ul>
    <h3>Cosa ottieni</h3>
    <p>L'andamento delle onde alfa (rilassamento), theta (stati profondi, sonnolenza) e beta (attività mentale)
    minuto per minuto, quando ti sei distratto e un confronto tra inizio e fine della sessione. In più una curva
    della <b>tensione dei muscoli</b> di collo e mascella: se sale, anche il beta sale, ma per colpa dei muscoli e
    non del cervello. Per tenerla bassa: testa appoggiata, denti non serrati, lingua morbida.</p>`);
  }

  createOptions(panel) {
    this.durationChoice = choiceRow(panel, tr("Duration", "Durata"),
      [5, 10, 15, 20, 30].map((m) => [m, tr(`${m} minutes`, `${m} minuti`)]), 10);
    // the values "chiusi"/"aperti" are saved in info.json (data format)
    this.eyesChoice = choiceRow(panel, tr("Eyes", "Occhi"), [["chiusi", tr("closed (recommended)", "chiusi (consigliato)")],
      ["aperti", tr("open, on a fixed point", "aperti, su un punto fisso")]], "chiusi");
    this.createSourceChoice(panel);
    return true;
  }

  readOptions() {
    this.readSource();
    this.parameters = { durata_min: Number(this.durationChoice.value), occhi: this.eyesChoice.value };
  }

  run() {
    this.distractions = 0;
    const minutes = this.parameters.durata_min;
    const closed = this.parameters.occhi === "chiusi";
    const eyes = closed ? tr("Close your eyes.", "Chiudi gli occhi.") : tr("Keep your gaze on the cross.", "Tieni lo sguardo sulla croce.");
    this.runPhases([
      { name: "preparazione", duration: 15, text: tr("Get comfortable", "Mettiti comodo"),
        subtext: tr(`At the bell start meditating. ${eyes} When you get distracted tap the screen, anywhere.`,
          `Alla campana inizia a meditare. ${eyes} Quando ti distrai tocca lo schermo, in un punto qualsiasi.`) },
      { name: "meditazione", duration: minutes * 60, text: tr("Meditate", "Medita"),
        subtext: tr("When you notice you have been distracted tap the screen and go back to the breath.",
          "Quando ti accorgi di esserti distratto tocca lo schermo e torna al respiro."),
        sound: "bell", centre: closed ? "empty" : "cross" },
    ], () => this._endMeditation(true));
  }

  /** End of the meditation (or stop after at least 30 s): the questions, then the analysis. */
  async _endMeditation(completed) {
    if (this._inQuestions) return;
    this._inQuestions = true;
    if (this._phaseTimer) {
      clearInterval(this._phaseTimer);
      this._phaseTimer = null;
    }
    if (this.currentPhase()?.name === "meditazione") this.session.event("fine_meditazione"); // stopped halfway
    this._phaseIndex = this._phases.length; // no phase running: the taps are no longer distractions
    if (completed) {
      this.sounds.play("bell");
      this.bellAlreadyPlayed = true;
    }
    this.stopButton.hidden = true;
    this.selfReport = await this._askSelfReport();
    if (this.selfReport) {
      this.session.info.autovalutazione = this.selfReport;
      this.session.event("autovalutazione", `concentrazione=${this.selfReport.concentrazione_1_10 ?? ""}`);
    }
    await this.finish(completed);
  }

  async askStop() {
    if (!this.running || this._inQuestions) return;
    const phase = this.currentPhase();
    const enough = phase?.name === "meditazione" && clock() - this._phaseStart >= 30;
    if (!confirm(tr("Do you want to stop the meditation?\nThe data recorded so far stays saved.",
      "Vuoi interrompere la meditazione?\nI dati registrati fino a ora restano salvati."))) return;
    if (enough) await this._endMeditation(false);
    else await this.finish(false);
  }

  /** The end-of-session questions on the dark page. Resolves with the answers, or null with "Skip". */
  _askSelfReport() {
    return new Promise((resolve) => {
      const today = new Date().toISOString().slice(0, 10);
      let savedSleep = null;
      try {
        const s = JSON.parse(localStorage.getItem(SLEEP_KEY) || "null");
        if (s?.date === today) savedSleep = s.hours;
      } catch {
        // nothing saved
      }
      // keys and values saved in info.json and risultati.json ("autovalutazione"): part of the data format
      const r = { concentrazione_1_10: null, ore_sonno: savedSleep ?? 7, caffe_ultime_3_ore: null, note: "" };
      const form = el(null, "form", "eb-questions eb-no-tap");

      const g1 = el(form, "div", "q-group");
      el(g1, "div", "q-label", tr("How focused were you?", "Quanto eri concentrato?"));
      const scores = el(g1, "div", "q-scores");
      const scoreButtons = [];
      for (let v = 1; v <= 10; v++) {
        const b = el(scores, "button", "q-score", String(v));
        b.type = "button";
        b.addEventListener("click", () => {
          r.concentrazione_1_10 = v;
          scoreButtons.forEach((x, k) => x.classList.toggle("chosen", k + 1 === v));
          save.disabled = false;
        });
        scoreButtons.push(b);
      }
      const ends = el(g1, "div", "q-ends");
      el(ends, "span", "", tr("not at all", "per niente"));
      el(ends, "span", "", tr("completely", "del tutto"));

      const g2 = el(form, "div", "q-group q-row");
      el(g2, "span", "q-label", tr("Hours of sleep last night", "Ore di sonno stanotte"));
      const steps = el(g2, "div", "q-steps");
      const minus = el(steps, "button", "", "−");
      const value = el(steps, "output", "", "");
      const plus = el(steps, "button", "", "+");
      const showSleep = () => (value.textContent = num(r.ore_sonno, r.ore_sonno % 1 ? 1 : 0));
      for (const [b, d] of [[minus, -0.5], [plus, 0.5]]) {
        b.type = "button";
        b.addEventListener("click", () => {
          r.ore_sonno = Math.min(14, Math.max(0, r.ore_sonno + d));
          showSleep();
        });
      }
      showSleep();

      const g3 = el(form, "div", "q-group q-row");
      el(g3, "span", "q-label", tr("Coffee in the last 3 hours", "Caffè nelle ultime 3 ore"));
      const segments = el(g3, "div", "q-segments");
      const choices = [["no", tr("No", "No")], ["sì", tr("Yes", "Sì")]].map(([v, label]) => {
        const b = el(segments, "button", "", label);
        b.type = "button";
        b.addEventListener("click", () => {
          r.caffe_ultime_3_ore = v;
          choices.forEach((x) => x.classList.toggle("chosen", x === b));
        });
        return b;
      });

      const notes = el(form, "input", "eb-field q-notes");
      Object.assign(notes, { type: "text", placeholder: tr("Notes (optional): after lunch, tired…", "Note (facoltative): dopo pranzo, stanco…"),
        enterKeyHint: "done" });

      const actions = el(form, "div", "eb-actions");
      const save = button(actions, tr("Save", "Salva"), { primary: true });
      save.type = "submit";
      save.disabled = true;
      button(actions, tr("Skip", "Salta"), { cls: "plain", action: () => resolve(null) });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (r.concentrazione_1_10 === null) return;
        r.note = notes.value.trim();
        localStorage.setItem(SLEEP_KEY, JSON.stringify({ date: today, hours: r.ore_sonno }));
        document.activeElement?.blur?.();
        resolve(r);
      });
      this.show(tr("How did it go?", "Com'è andata?"), tr("Three quick answers: the Analysis section uses them to see " +
        "what goes together with your waves.", "Tre risposte veloci: servono alla sezione Analisi per capire cosa va " +
        "d'accordo con le tue onde."), form);
      this.runCount.textContent = "";
      this.progress(1);
    });
  }

  _distraction() {
    if (this._inQuestions || this.currentPhase()?.name !== "meditazione") return;
    this.distractions += 1;
    this.session.event("distrazione", String(this.distractions));
    this.sounds.play("tick");
    // a barely visible flash as confirmation (with eyes open too)
    this.runCentre.classList.remove("eb-flash");
    void this.runCentre.offsetWidth;
    this.runCentre.classList.add("eb-flash");
  }

  key(e) {
    if (e.code === "Space" || e.key === " ") {
      this._distraction();
      return true;
    }
    return false;
  }

  tap() {
    this._distraction();
  }

  analyse() {
    const { T, x } = this.signal();
    const t0 = this.session.t0;
    const pairs = this.phaseTimes("meditazione");
    if (!pairs.length) throw new Error(tr("The meditation did not start.", "La meditazione non è iniziata."));
    let [start, end] = pairs[0];
    if (end === null) end = T[T.length - 1];
    const distractions = this.session.events.filter(([, n]) => n === "distrazione").map(([t]) => t);
    const d = analyseMeditation({ T, x, start, end, distractions, fs: FS });
    const { minutes, series, times } = d;
    this.session.saveCsv("minuti.csv", Object.keys(minutes[0]), minutes.map((r) => Object.values(r)),
      tr("Relative band powers, muscle index, distractions and quality for every minute",
        "Potenze relative delle bande, indice dei muscoli, distrazioni e qualità per ogni minuto"));
    this.session.saveCsv("serie_bande.csv", ["tempo_s", ...Object.keys(series)],
      times.map((t, i) => [Number((t - t0).toFixed(2)), ...Object.keys(series).map((k) => series[k][i])]),
      tr("Every 5 s (10 s windows): relative band powers and muscle index (power 30-45 Hz / 1-30 Hz)",
        "Ogni 5 s (finestre di 10 s): potenze relative delle bande e indice dei muscoli (potenza 30-45 Hz / 1-30 Hz)"));

    const figures = [];
    const vlines = d.distractions_min.map((m) => ({ x: m, color: RED }));
    figures.push([svgPlot({
      title: tr("Brain waves during the meditation (red lines = distractions)", "Onde cerebrali durante la meditazione (linee rosse = distrazioni)"),
      xLabel: tr("minutes", "minuti"), yLabel: tr("relative power (%)", "potenza relativa (%)"),
      series: [
        { x: d.series_minutes, y: series.alfa.map((v) => 100 * v), color: ORANGE, name: tr("alpha", "alfa") },
        { x: d.series_minutes, y: series.theta.map((v) => 100 * v), color: GREEN, name: "theta" },
        { x: d.series_minutes, y: series.beta.map((v) => 100 * v), color: BLUE, name: "beta" },
      ],
      vlines,
    }), tr("Alpha usually rises with relaxation; theta in deeper states or with drowsiness; beta with mental activity.",
      "Alfa di solito sale con il rilassamento; theta negli stati più profondi o con la sonnolenza; beta con l'attività mentale.")]);
    figures.push([svgPlot({
      title: tr("Tension of the neck and jaw muscles", "Tensione dei muscoli di collo e mascella"),
      xLabel: tr("minutes", "minuti"), yLabel: tr("muscles", "muscoli"), yMin: 0,
      series: [
        { type: "area", x: d.series_minutes, y: series.muscoli.map((v) => Math.max(v, d.threshold)),
          y2: series.muscoli.map(() => d.threshold), color: PURPLE, opacity: 0.2 },
        { x: d.series_minutes, y: series.muscoli, color: PURPLE, name: tr("muscle index", "indice dei muscoli") },
      ],
      hlines: [{ y: d.threshold, color: "#888", dash: "5 4", name: tr("above the line: tense muscles", "oltre la linea: muscoli tesi") }],
      vlines,
    }), tr("When the purple curve goes above the dashed line, beta is 'polluted' by the muscles.",
      "Quando la curva viola supera la linea tratteggiata, il beta è 'sporcato' dai muscoli.")]);

    const a = this.selfReport;
    let scoreHtml = "";
    if (a) {
      const coffee = a.caffe_ultime_3_ore ? ` · ${tr("coffee", "caffè")} ${a.caffe_ultime_3_ore === "sì" ? tr("yes", "sì") : "no"}` : "";
      const notes = a.note ? ` · <i>${a.note.replace(/[<>&]/g, "")}</i>` : "";
      scoreHtml = `<p>${tr("Your score", "Il tuo voto")}: <b>${a.concentrazione_1_10}/10</b> · ${tr("sleep", "sonno")} ` +
        `${num(a.ore_sonno, a.ore_sonno % 1 ? 1 : 0)} h${coffee}${notes}</p>`;
    }
    const html = `${simpleInShortHtml(d)}
      ${scoreHtml}
      <p>${tr("Analysed signal", "Segnale analizzato")}: <b>${this.source.nome}</b>.</p>
      <p>👉 ${tr("Tap <b>Open the report</b>: there you find the interactive charts (touching them shows the values " +
        "explained), the minute-by-minute table and the meaning of every wave.",
      "Tocca <b>Apri il report</b>: lì trovi i grafici interattivi (toccando vedi i valori spiegati), la tabella " +
        "minuto per minuto e il significato di ogni onda.")}</p>`;
    // risultati.json: the keys are part of the data format (the same as the PC, plus the iPhone ones at the end)
    const results = {
      durata_s: d.duration_s, distrazioni: distractions.length,
      tempi_distrazioni_s: distractions.map((t) => Number((t - start).toFixed(1))),
      primo_terzo: d.first, ultimo_terzo: d.last, minuti: minutes, attorno_distrazioni: d.before_after,
      minuti_con_muscoli_tesi: d.tense_minutes, somiglianza_beta_muscoli: d.correlation, ritmo_dominante_hz: d.peak_hz,
      segnale_analizzato: this.source, autovalutazione: this.selfReport ?? null,
    };
    const a0 = (100 * d.first.alfa).toFixed(0);
    const a1 = (100 * d.last.alfa).toFixed(0);
    return {
      html, results, figures,
      summary: tr(`${distractions.length} distractions; alpha ${a0}%→${a1}%`, `${distractions.length} distrazioni; alfa ${a0}%→${a1}%`),
      makeReport: (info) => makeMeditationReport(info, d),
    };
  }
}

export function open(body, context) {
  return new Meditation(body, context).open();
}
