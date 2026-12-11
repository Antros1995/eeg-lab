// 9. Headband test (eeg-lab/eeglab/apps/headband_test.py): which snap (or pair of snaps) gives the
// best signal. With the common negative (CN) all 6 channels have the same reference, so from a single
// recording the 6 snaps and also all 15 pairs are judged (pair A-B = channel A minus channel B).
// In addition on the iPhone: the final advice is remembered and proposed by Meditation and the LEDs.

import { FS, GREEN, YELLOW, RED, THRESHOLDS } from "./analysis.js";
import { measurePosition } from "./measures.js";
import { ExperimentWindow, SHORT_NAMES, DURATION_SCALE, textRow, saveHeadbandAdvice } from "./base.js";
import { HEADBAND_NAMES, CHANNEL_POINTS, HEADBAND_LAYOUT, headbandSvg } from "./montages.js";
import { stateColor } from "./report.js";
import { ORANGE, BLUE, GRAY, svgHorizontalBars } from "./plots.js";
import { tr } from "../lang.js";

const BLINK_BEEPS_S = [1.5, 3.5, 5.5, 7.5, 9.5]; // times of the beeps in the "ciglia" (blink) phase
// kinds of derivation in posizioni.csv: part of the data format
const SINGLE = "singolo";
const PAIR = "coppia";

/** Color of the map: light blue (alpha ×1) → dark blue (alpha ×3). */
function blueRamp(alpha) {
  const t = Math.max(0, Math.min(1, (alpha - 1) / 2));
  const stops = [[0xcc, 0xe3, 0xfd], [0x25, 0x7d, 0xe0], [0x0e, 0x3d, 0x7e]];
  const [a, b, u] = t < 0.5 ? [stops[0], stops[1], t * 2] : [stops[1], stops[2], (t - 0.5) * 2];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(",")})`;
}

class HeadbandTest extends ExperimentWindow {
  KIND = "test_fascia";
  TITLE = tr("Headband test", "Test della fascia");
  SUBTITLE = tr("Find the snap (or the pair) with the best signal: 6 positions tried together in 3 minutes.",
    "Trova il bottoncino (o la coppia) con il segnale migliore: 6 posizioni provate insieme in 3 minuti.");

  instructionsHtml() {
    return tr(`
    <h3>What it is for</h3>
    <p>The headband has 8 snaps. This test tries them <b>all together</b> and tells you which position (or which
    pair of snaps) gives the best signal: good contact, clearly visible alpha waves, little interference from eyes
    and muscles. You can repeat it with the headband a little higher or lower, or with the skin slightly
    moistened, and compare.</p>
    <h3>What you will do (about 3 minutes, guided by beeps)</h3>
    <ol>
    <li><b>20 s still with eyes open</b>, looking at the cross: I measure the contact of every snap.</li>
    <li><b>5 blinks</b>, one at every beep: I see how much the eyes interfere in every position.</li>
    <li><b>Eyes closed / open</b>, 30 s at a time, twice (one beep = close, two beeps = open): I see where
    the alpha waves are most visible.</li>
    <li><b>Clench your teeth</b> for 5 s, then relax, twice: I see where the muscles interfere most.</li>
    </ol>
    <h3>What you get</h3>
    <p>A map of the head with the result of every snap, a ranking of the positions and of the pairs, and a
    final suggestion: <i>"to meditate use these snaps"</i>. The app remembers it and proposes it in Meditation and
    in the LEDs.</p>
    <p class="eb-muted">To start, the 6 channels do not all need to be green: 3 are enough (the test itself tells
    which ones work).</p>`, `
    <h3>A cosa serve</h3>
    <p>La fascia ha 8 bottoncini. Questo test li prova <b>tutti insieme</b> e ti dice quale posizione (o quale coppia
    di bottoncini) dà il segnale migliore: buon contatto, onde alfa ben visibili, pochi disturbi da occhi e muscoli.
    Puoi ripeterlo con la fascia un po' più alta o più bassa, o con la pelle appena inumidita, e confrontare.</p>
    <h3>Cosa farai (circa 3 minuti, ti guidano i beep)</h3>
    <ol>
    <li><b>20 s fermo a occhi aperti</b>, guardando la croce: misuro il contatto di ogni bottoncino.</li>
    <li><b>5 battiti di ciglia</b>, uno a ogni beep: vedo quanto disturbano gli occhi in ogni posizione.</li>
    <li><b>Occhi chiusi / aperti</b>, 30 s alla volta, due volte (un beep = chiudi, due beep = apri): vedo dove
    si vedono meglio le onde alfa.</li>
    <li><b>Stringi i denti</b> per 5 s, poi rilassa, due volte: vedo dove disturbano di più i muscoli.</li>
    </ol>
    <h3>Cosa ottieni</h3>
    <p>Una mappa della testa con il risultato di ogni bottoncino, una classifica delle posizioni e delle coppie, e un
    consiglio finale: <i>"per meditare usa questi bottoncini"</i>. L'app se lo ricorda e lo propone in Meditazione e
    nei LED.</p>
    <p class="eb-muted">Per partire non serve che i 6 canali siano tutti verdi: ne bastano 3 (è proprio il test a dire
    quali funzionano).</p>`);
  }

  createOptions(panel) {
    this.variant = textRow(panel, tr("How the headband is placed", "Com'è messa la fascia"),
      tr("e.g. one finger higher", "es. un dito più in alto"));
    return true;
  }

  readOptions() {
    // keys saved in info.json: part of the data format
    this.parameters = {
      variante: this.variant.value.trim() || tr("normal position", "posizione normale"),
      schema: Object.fromEntries(HEADBAND_LAYOUT.map(([p, pin]) => [HEADBAND_NAMES[p], pin])),
      interruttori: tr("6 switches A0N-A5N on common negative (CN)", "6 levette A0N-A5N su negativo comune (CN)"),
    };
  }

  /** For this test they do not all need to be green: the test itself will tell which ones work. */
  checkState(channels) {
    const states = channels.map((q) => q.stato);
    if (states.filter((s) => s === GREEN).length >= 3) return GREEN;
    if (states.filter((s) => s === GREEN || s === YELLOW).length >= 2) return YELLOW;
    return RED;
  }

  // ------------------------------------------------------------------ running
  run() {
    const phases = [
      { name: "preparazione", duration: 10, text: tr("Get ready", "Preparati"),
        subtext: tr("Sit comfortably, head resting, look at the cross", "Siediti comodo, testa appoggiata, guarda la croce") },
      { name: "riposo", duration: 20, text: tr("Still, eyes OPEN", "Fermo, occhi APERTI"),
        subtext: tr("Look at the cross, relaxed: I am measuring the contact", "Guarda la croce, rilassato: misuro il contatto"),
        sound: "double" },
      { name: "ciglia", duration: 12, text: tr("Blink at every beep", "Sbatti le palpebre a ogni beep"),
        subtext: tr("Only once at every beep, normally", "Una volta sola a ogni beep, in modo normale") },
    ];
    for (let k = 0; k < 2; k++) {
      phases.push({ name: "chiusi", duration: 30, text: tr("Eyes CLOSED", "Occhi CHIUSI"),
        subtext: tr("Relax… at the double beep open your eyes", "Rilassati… al doppio beep riapri gli occhi"),
        sound: "beep", centre: "empty", details: `ripetizione ${k + 1}` });
      phases.push({ name: "aperti", duration: 30, text: tr("Eyes OPEN", "Occhi APERTI"),
        subtext: tr("Look at the cross, relaxed", "Guarda la croce, rilassato"), sound: "double", details: `ripetizione ${k + 1}` });
    }
    for (let k = 0; k < 2; k++) {
      phases.push({ name: "denti", duration: 5, text: tr("Clench your TEETH", "Stringi i DENTI"),
        subtext: tr("Hard, for 5 seconds", "Forte, per 5 secondi"), sound: "beep", details: `ripetizione ${k + 1}` });
      phases.push({ name: "rilassa", duration: 8, text: tr("Relax your jaw", "Rilassa la mascella"),
        subtext: tr("Let go, breathe", "Lascia andare, respira"), sound: "double", details: `ripetizione ${k + 1}` });
    }
    this.runPhases(phases, () => this.finish(true));
  }

  phaseStarted(phase) {
    if (phase.name !== "ciglia") return;
    BLINK_BEEPS_S.forEach((delay, k) => this.after(1000 * delay * DURATION_SCALE, () => {
      if (!this.running) return;
      this.sounds.play("correct");
      this.session.event("beep_ciglia", String(k + 1));
    }));
  }

  // ------------------------------------------------------------------ analysis
  analyse() {
    const { T, X } = this.session.data();
    const fs = FS;
    if (X.length < 6 || T.length < 10 * fs) {
      throw new Error(tr("6 channels and at least a few tens of seconds of data are needed.",
        "Servono 6 canali e almeno qualche decina di secondi di dati."));
    }
    const phases = Object.fromEntries(["riposo", "chiusi", "aperti", "denti", "rilassa"].map((n) => [n, this.phaseTimes(n)]));
    const beeps = this.session.events.filter(([, n]) => n === "beep_ciglia").map(([t]) => t);
    const derivations = SHORT_NAMES.map((name, i) => [name, SINGLE, [i], X[i]]);
    for (let i = 0; i < 6; i++) {
      for (let j = i + 1; j < 6; j++) {
        const d = new Float64Array(T.length);
        for (let k = 0; k < d.length; k++) d[k] = X[i][k] - X[j][k];
        derivations.push([`${SHORT_NAMES[i]} – ${SHORT_NAMES[j]}`, PAIR, [i, j], d]);
      }
    }
    // keys of every result (posizioni.csv, risultati.json): part of the data format
    const results = derivations.map(([name, kind, idx, x]) => ({
      ...measurePosition(T, x, fs, phases, beeps), nome: name, tipo: kind, canali: idx.map((i) => i + 1),
    }));
    const singles = results.filter((r) => r.tipo === SINGLE);
    // ranking for meditation: contact not red, then the highest alpha, then muscles less sensitive
    const valid = results.filter((r) => r.stato !== RED && r.alfa);
    valid.sort((a, b) => b.alfa - a.alfa || (a.muscoli || 99) - (b.muscoli || 99));
    const best = valid.slice(0, 3);
    const columns = ["nome", "tipo", "canali", "stato", "motivo", "ronzio", "muscoli_riposo", "ampiezza", "alfa",
      "picco_hz", "ciglia", "muscoli"];
    this.session.saveCsv("posizioni.csv", columns,
      results.map((r) => columns.map((c) => (c === "canali" ? `[${r.canali.join(", ")}]` : r[c]))),
      tr("Every snap and every pair: contact, hum, alpha closed/open, alpha peak, blink and muscle interference",
        "Ogni bottoncino e ogni coppia: contatto, ronzio, alfa chiusi/aperti, picco alfa, disturbo delle ciglia e dei muscoli"));

    const variant = this.parameters.variante ?? "";
    // the advice is remembered for Meditation and the LEDs
    if (best.length && best[0].alfa >= 1.5) {
      const m = best[0];
      saveHeadbandAdvice({ name: m.nome, channels: m.canali.map((c) => c - 1), alpha: m.alfa, variant,
        when: this.session.info.inizio, session: this.session.folder });
    }
    const figures = [this._map(singles), this._bars(results)];
    const html = this._html(singles, results, best);
    const summary = best.length
      ? tr(`[${variant}] best: ${best[0].nome} alpha x${best[0].alfa.toFixed(1)}`,
        `[${variant}] migliore: ${best[0].nome} alfa x${best[0].alfa.toFixed(1)}`)
      : tr(`[${variant}] no valid position`, `[${variant}] nessuna posizione valida`);
    return { html, summary, figures,
      results: { variante: variant, posizioni: results, consigliate_meditazione: best.map((m) => m.nome) } };
  }

  // ------------------------------------------------------------------ charts
  _map(singles) {
    const colors = {};
    const labels = {};
    singles.forEach((r, i) => {
      const point = CHANNEL_POINTS[i];
      if (r.stato === RED || !r.alfa) {
        colors[point] = "#d93a3a";
        labels[point] = [r.nome, tr("bad contact", "contatto cattivo")];
      } else {
        colors[point] = blueRamp(r.alfa);
        labels[point] = [r.nome, tr(`alpha ×${r.alfa.toFixed(1)}`, `alfa ×${r.alfa.toFixed(1)}`)];
      }
    });
    return [headbandSvg({ colors, labels }),
      tr("View from above (nose at the top): alpha with eyes closed ÷ open. Darker = more visible alpha; red = bad " +
        "contact. Stronger alpha is expected at the back (neck).",
      "Vista dall'alto (naso in alto): alfa con occhi chiusi ÷ aperti. Più scuro = alfa più visibile; rosso = " +
        "contatto cattivo. Ci si aspetta un'alfa più forte dietro (nuca).")];
  }

  _bars(results) {
    const ranked = results.filter((r) => r.alfa).sort((a, b) => b.alfa - a.alfa).slice(0, 12);
    if (!ranked.length) {
      return [tr("<p>No position with enough data for the alpha.</p>", "<p>Nessuna posizione con abbastanza dati per l'alfa.</p>"), ""];
    }
    const svg = svgHorizontalBars({
      title: tr("The 12 positions with the most visible alpha (single snaps and pairs)",
        "Le 12 posizioni con l'alfa più visibile (bottoncini singoli e coppie)"),
      xLabel: tr("alpha with eyes closed ÷ eyes open", "alfa con occhi chiusi ÷ occhi aperti"),
      items: ranked.map((r) => ({ name: r.nome, value: r.alfa, color: r.stato === RED ? GRAY : BLUE,
        note: r.stato === RED ? tr("(bad contact)", "(contatto cattivo)") : "" })),
      format: (v) => `×${v.toFixed(1)}`,
      line: { x: 2.0, text: tr("at least ×2 expected", "atteso almeno ×2"), color: ORANGE },
    });
    return [svg, tr("The longer the bar, the more visible the alpha. In gray the positions with bad contact.",
      "Più lunga la barra, meglio si vede l'alfa. In grigio le posizioni con contatto cattivo.")];
  }

  // ------------------------------------------------------------------ text of the results
  _html(singles, results, best) {
    const num = (v, digits = 1) => (v === null || v === undefined ? "–" : v.toFixed(digits));
    const row = (r) => `<tr><td><b>${r.nome}</b></td>` +
      `<td><span style="color:${stateColor(r.stato)}">&#9679;</span> ${r.motivo}</td>` +
      `<td>${num(r.ronzio, 2)}</td><td>×${num(r.alfa)}</td><td>${num(r.picco_hz)} Hz</td>` +
      `<td>×${num(r.ciglia)}</td><td>×${num(r.muscoli)}</td></tr>`;
    const header = tr("<tr><th>position</th><th>contact</th><th>hum</th><th>alpha closed/open</th>" +
      "<th>alpha peak</th><th>blink interference</th><th>muscle interference</th></tr>",
    "<tr><th>posizione</th><th>contatto</th><th>ronzio</th><th>alfa chiusi/aperti</th>" +
      "<th>picco alfa</th><th>disturbo ciglia</th><th>disturbo muscoli</th></tr>");
    const goodFront = singles.slice(0, 3).filter((r) => r.stato !== RED).length;
    const goodBack = singles.slice(3).filter((r) => r.stato !== RED).length;
    let advice;
    if (goodFront + goodBack === 0) {
      advice = tr("<h2 style='color:#e74c3c'>No snap makes contact</h2><p>It is almost always the <b>6 switches</b> " +
        "under the board (they must all be on common negative) or the <b>CN and REF</b> snaps above the ears detached " +
        "or not touching the skin.</p>",
      "<h2 style='color:#e74c3c'>Nessun bottoncino fa contatto</h2><p>Quasi sempre è colpa delle <b>6 levette</b> " +
        "sotto la scheda (devono essere tutte su negativo comune) o dei bottoncini <b>CN e REF</b> sopra le orecchie " +
        "staccati o non a contatto con la pelle.</p>");
    } else if (best.length && best[0].alfa >= 1.5) {
      const m = best[0];
      const others = best.slice(1).map((x) => `${x.nome} (×${x.alfa.toFixed(1)})`).join(", ");
      advice = tr(`<h2 style='color:#2ecc71'>To meditate use: ${m.nome}</h2>` +
        `<p style='font-size:16px'>Here the alpha waves rise <b>${m.alfa.toFixed(1)} times</b> with eyes closed, the ` +
        `contact is: ${m.motivo.toLowerCase()}, and the muscles interfere ×${num(m.muscoli)}.` +
        (others ? ` Good alternatives: ${others}.` : "") + "</p>" +
        "<p>Meditation and the LEDs will use this signal (in their settings you can choose another one).</p>",
      `<h2 style='color:#2ecc71'>Per meditare usa: ${m.nome}</h2>` +
        `<p style='font-size:16px'>Qui le onde alfa aumentano di <b>${m.alfa.toFixed(1)} volte</b> a occhi chiusi, ` +
        `il contatto è ${m.motivo.toLowerCase()} e i muscoli disturbano ×${num(m.muscoli)}.` +
        (others ? ` Buone alternative: ${others}.` : "") + "</p>" +
        "<p>Meditazione e LED useranno questo segnale (nelle loro impostazioni puoi sceglierne un altro).</p>");
    } else {
      advice = tr("<h2 style='color:#f1c40f'>Alpha is not clearly visible in any position</h2>" +
        "<p>The contact is there, but closing the eyes did not make the alpha waves rise enough. Redo the test " +
        "relaxing well with eyes closed; if it happens again, try the headband one finger lower at the back, or " +
        "moisten the skin slightly.</p>",
      "<h2 style='color:#f1c40f'>L'alfa non si vede chiaramente in nessuna posizione</h2>" +
        "<p>Il contatto c'è, ma chiudendo gli occhi le onde alfa non sono aumentate abbastanza. Rifai il test " +
        "rilassandoti bene a occhi chiusi; se succede ancora, prova la fascia un dito più in basso dietro, o " +
        "inumidisci appena la pelle.</p>");
    }
    const blinksOk = singles.filter((r) => r.ciglia && r.stato !== RED).sort((a, b) => a.ciglia - b.ciglia);
    let blinkText = "";
    if (blinksOk.length >= 2) {
      const lo = blinksOk[0];
      const hi = blinksOk.at(-1);
      blinkText = tr(`<p>Blinks interfere least in <b>${lo.nome}</b> (×${lo.ciglia.toFixed(1)}) and most in ` +
        `<b>${hi.nome}</b> (×${hi.ciglia.toFixed(1)}): it matters for eyes-open tests.</p>`,
      `<p>Le ciglia disturbano meno in <b>${lo.nome}</b> (×${lo.ciglia.toFixed(1)}) e di più in ` +
        `<b>${hi.nome}</b> (×${hi.ciglia.toFixed(1)}): conta per i test a occhi aperti.</p>`);
    }
    const pairs = results.filter((r) => r.tipo === PAIR && r.alfa).sort((a, b) => b.alfa - a.alfa).slice(0, 8);
    const hair = goodBack < goodFront ? tr(" (at the back the hair makes dry contact difficult)",
      " (dietro i capelli rendono difficile il contatto a secco)") : "";
    const singleRows = results.filter((r) => r.tipo === SINGLE).map(row).join("");
    const pairRows = pairs.map(row).join("");
    const variant = this.parameters.variante ?? "";
    const hum = THRESHOLDS.HUM_YELLOW;
    return advice + tr(`
      <p>Contact: <b>${goodFront} of 3</b> snaps on the forehead and <b>${goodBack} of 3</b> on the neck${hair}.</p>
      ${blinkText}
      <h3>The 6 snaps</h3>
      <div class="eb-table"><table>${header}${singleRows}</table></div>
      <h3>The best pairs (signal = one snap minus the other)</h3>
      <div class="eb-table"><table>${header}${pairRows}</table></div>
      <p style='color:#888'>How to read it: <b>alpha closed/open</b> = how many times the alpha waves rise when you close
      your eyes (at least ×2 is expected, higher is better for meditation). <b>Blink interference</b> and <b>muscle
      interference</b> = how much the signal grows when you blink or clench your teeth (lower is better). Hum below
      ${hum} = good. Variant tried: <i>${variant}</i>.</p>`, `
      <p>Contatto: <b>${goodFront} su 3</b> bottoncini sulla fronte e <b>${goodBack} su 3</b> sulla nuca${hair}.</p>
      ${blinkText}
      <h3>I 6 bottoncini</h3>
      <div class="eb-table"><table>${header}${singleRows}</table></div>
      <h3>Le coppie migliori (segnale = un bottoncino meno l'altro)</h3>
      <div class="eb-table"><table>${header}${pairRows}</table></div>
      <p style='color:#888'>Come leggere: <b>alfa chiusi/aperti</b> = quante volte salgono le onde alfa chiudendo gli
      occhi (ci si aspetta almeno ×2, più alto è meglio per meditare). <b>Disturbo ciglia</b> e <b>disturbo muscoli</b> =
      quanto cresce il segnale quando sbatti le palpebre o stringi i denti (più basso è meglio). Ronzio sotto
      ${hum} = buono. Variante provata: <i>${variant}</i>.</p>`);
  }
}

export function open(body, context) {
  return new HeadbandTest(body, context).open();
}
