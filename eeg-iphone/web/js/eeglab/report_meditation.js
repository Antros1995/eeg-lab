// Interactive meditation report (eeg-lab/eeglab/report_meditation.py): report.html to open in the
// browser, with the "In short" sentences computed from the numbers, the interactive charts and the minute table.
// The only differences from the PC: on the iPhone a distraction is a tap on the screen (not SPACE), and the
// charts are touched (not only hovered with the mouse).

import { detailsHtml } from "./report.js";
import { bullet, esc, number, page, tile } from "./report_web.js";
import {
  GLOSSARY_MEDITATION_EN, GLOSSARY_MEDITATION_IT, SCRIPT_MEDITATION, SCRIPT_TEXTS_MEDITATION_EN, SCRIPT_TEXTS_MEDITATION_IT,
} from "./report_web_texts.js";
import { ITALIAN, tr } from "../lang.js";

const MONTHS_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre",
  "ottobre", "novembre", "dicembre"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
  "October", "November", "December"];

export function minSec(minutes) {
  const s = Math.max(0, Math.round(minutes * 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const pct = (v) => `${number(100 * v)}%`;

/** The main sentences, computed from the numbers: [[kind, textHtml], ...] (d = analyseMeditation in measures.js) */
export function inShort(d) {
  const points = [];
  const n = d.distractions_min.length;
  if (n === 0) {
    points.push(["info", tr("You did not report any distraction. If you got distracted without noticing, that is " +
      "normal: the exercise is precisely to notice.",
    "Non hai segnalato distrazioni. Se ti sei distratto senza accorgertene è normale: l'esercizio è proprio " +
      "accorgersene.")]);
  } else {
    const interval = number(d.duration_s / 60 / n, 1);
    points.push(["info", tr(`You noticed <b>${n} ${n === 1 ? "distraction" : "distractions"}</b>: on average one ` +
      `every <b>${interval} minutes</b>. Noticing is the exercise itself: every time you tap the screen you are ` +
      "training your attention.",
    `Ti sei accorto di <b>${n} ${n === 1 ? "distrazione" : "distrazioni"}</b>: in media una ogni ` +
      `<b>${interval} minuti</b>. Accorgersene è proprio l'esercizio: ogni volta che tocchi lo schermo stai ` +
      "allenando l'attenzione.")]);
  }
  const { first, last } = d;
  const tense = d.tense_minutes;
  const musclesToBlame = last.beta - first.beta > 0.05 && last.muscoli > first.muscoli * 1.2 &&
    (d.correlation || 0) >= 0.5;
  if (musclesToBlame) {
    const since = tense.length ? tr(`From minute ${tense[0]} `, `Dal minuto ${tense[0]} `)
      : tr("Towards the end ", "Verso la fine ");
    const corr = number(d.correlation, 2);
    points.push(["warning", since + tr(`your neck or jaw tensed up. That is why <b>beta seems to rise</b> ` +
      `(${pct(first.beta)} → ${pct(last.beta)}): it is not mental activity, it is muscle tension (the two curves ` +
      `are alike: ${corr} out of 1). Next time: head resting, teeth apart, soft tongue.`,
    `collo o mascella si sono tesi. Per questo il <b>beta sembra salire</b> (${pct(first.beta)} → ` +
      `${pct(last.beta)}): non è attività mentale, è tensione muscolare (le due curve si somigliano: ${corr} su 1). ` +
      "La prossima volta: testa appoggiata, denti non serrati, lingua morbida.")]);
  } else if (tense.length) {
    const listed = tense.join(", ");
    points.push(["warning", tr(`Tense muscles in minutes ${listed}: in those minutes beta is not reliable.`,
      `Muscoli tesi nei minuti ${listed}: in quei minuti il beta è poco affidabile.`)]);
  } else {
    points.push(["good", tr("Relaxed muscles for the whole session: the measured waves are reliable.",
      "Muscoli rilassati per tutta la sessione: le onde misurate sono affidabili.")]);
  }
  const delta = 100 * (last.alfa - first.alfa);
  const skewed = musclesToBlame ? tr(" The percentages are partly skewed by the muscle tension.",
    " Le percentuali sono in parte falsate dalla tensione dei muscoli.") : "";
  const a0 = pct(first.alfa);
  const a1 = pct(last.alfa);
  if (Math.abs(delta) < 3) {
    points.push(["info", tr(`<b>Relaxation</b> (alpha waves) stayed <b>stable</b>: ${a0} at the start, ${a1} at ` +
      `the end.${skewed}`,
    `Il <b>rilassamento</b> (onde alfa) è rimasto <b>stabile</b>: ${a0} all'inizio, ${a1} alla fine.${skewed}`)]);
  } else if (delta > 0) {
    points.push(["good", tr(`<b>Relaxation</b> (alpha waves) <b>rose</b>: from ${a0} to ${a1}. A sign that you ` +
      `relaxed more and more.${skewed}`,
    `Il <b>rilassamento</b> (onde alfa) è <b>salito</b>: da ${a0} a ${a1}. Segno che ti sei rilassato sempre di ` +
      `più.${skewed}`)]);
  } else {
    points.push(["info", tr(`<b>Relaxation</b> (alpha waves) <b>fell</b>: from ${a0} to ${a1}. It can happen if ` +
      `the mind becomes active or if you doze off.${skewed}`,
    `Il <b>rilassamento</b> (onde alfa) è <b>sceso</b>: da ${a0} a ${a1}. Può succedere se la mente si attiva o se ` +
      `ci si assopisce.${skewed}`)]);
  }
  const deltaTheta = 100 * (last.theta - first.theta);
  if (deltaTheta > 5) {
    points.push(["info", tr("<b>Theta</b> waves rose towards the end: it can be deep relaxation or a little drowsiness.",
      "Le onde <b>theta</b> sono salite verso la fine: può essere un rilassamento profondo oppure un po' di sonnolenza.")]);
  } else if (deltaTheta < -5) {
    points.push(["info", tr(`<b>Theta</b> waves fell towards the end (${pct(first.theta)} → ${pct(last.theta)}).`,
      `Le onde <b>theta</b> sono scese verso la fine (${pct(first.theta)} → ${pct(last.theta)}).`)]);
  }
  const peak = d.peak_hz;
  if (peak) {
    let why;
    if (peak < 8) {
      why = tr("It is just below the alpha band: this happens in very deep relaxation or when dozing off.",
        "È appena sotto la fascia alfa: succede in un rilassamento molto profondo o quando ci si assopisce.");
    } else if (peak <= 12) {
      why = tr("It is in the alpha band (8-12 Hz), typical of relaxation with eyes closed.",
        "È nella fascia alfa (8-12 Hz), tipica del rilassamento a occhi chiusi.");
    } else {
      why = tr("It is above the alpha band: it usually means an active mind.",
        "È sopra la fascia alfa: di solito indica una mente attiva.");
    }
    points.push(["info", tr(`The strongest rhythm in the signal was around <b>${number(peak, 1)} Hz</b>. ${why}`,
      `Il ritmo più forte nel segnale era intorno a <b>${number(peak, 1)} Hz</b>. ${why}`)]);
  }
  const red = d.minutes.filter((r) => r.qualita === "rosso").map((r) => r.minuto);
  if (red.length) {
    const listed = red.join(", ");
    points.push(["warning", tr(`In minutes ${listed} the signal was disturbed (movement or contact): those minutes ` +
      "are not reliable.",
    `Nei minuti ${listed} il segnale era disturbato (movimento o contatto): quei minuti sono poco affidabili.`)]);
  } else {
    points.push(["good", tr("Clean signal: no detached electrode and little mains hum.",
      "Segnale pulito: nessun elettrodo staccato e poco ronzio della corrente.")]);
  }
  return points;
}

/** Version for the results page of the app. */
export function simpleInShortHtml(d) {
  const symbols = { good: ["✓", "var(--ios-green, #2ecc71)"], warning: ["⚠", "var(--ios-orange, #f1c40f)"],
    info: ["●", "var(--ios-gray, #9aa3b5)"] };
  const rows = inShort(d).map(([k, text]) =>
    `<p><span style='color:${symbols[k][1]}; font-weight:700'>${symbols[k][0]}</span>&nbsp; ${text}</p>`).join("");
  return `<h2>${tr("In short", "In breve")}</h2>${rows}`;
}

function header(info, d) {
  const start = new Date(info.inizio);
  const two = (n) => String(n).padStart(2, "0");
  const time = `${two(start.getHours())}:${two(start.getMinutes())}`;
  const date = ITALIAN
    ? `${start.getDate()} ${MONTHS_IT[start.getMonth()]} ${start.getFullYear()} alle ${time}`
    : `${start.getDate()} ${MONTHS_EN[start.getMonth()]} ${start.getFullYear()} at ${time}`;
  const eyes = (info.parametri?.occhi ?? "chiusi") === "chiusi" ? tr("eyes closed", "occhi chiusi") : tr("eyes open", "occhi aperti");
  const rows = [`<h1>${tr("Meditation", "Meditazione")}</h1><p class='subtitle'>${esc(date)} · ${eyes} · ` +
    `${minSec(d.duration_s / 60)} ${tr("of meditation", "di meditazione")}</p>`];
  if (!info.completata) {
    rows.push("<p class='warning-band'>⚠ " + tr("Session stopped before the end: the results cover the recorded part.",
      "Sessione fermata prima della fine: i risultati riguardano la parte registrata.") + "</p>");
  }
  return rows.join("");
}

function tiles(info, d) {
  const chosen = info.parametri?.durata_min;
  const durationNote = info.completata ? tr("complete", "completa")
    : chosen ? tr(`of ${chosen} minutes chosen`, `su ${chosen} minuti scelti`) : "";
  const n = d.distractions_min.length;
  const every = n ? number(d.duration_s / 60 / n, 1) : "";
  const distractionNote = n ? tr(`about one every ${every} min`, `circa una ogni ${every} min`)
    : tr("none reported", "nessuna segnalata");
  const meanAlpha = d.minutes.reduce((s, r) => s + r.alfa, 0) / Math.max(d.minutes.length, 1);
  const tense = d.tense_minutes.length;
  return "<div class='tiles'>" +
    tile(tr("Duration", "Durata"), minSec(d.duration_s / 60), durationNote) +
    tile(tr("Distractions reported", "Distrazioni segnalate"), String(n), distractionNote) +
    tile(tr("Relaxation (mean alpha)", "Rilassamento (alfa medio)"), pct(meanAlpha),
      tr(`start ${pct(d.first.alfa)} → end ${pct(d.last.alfa)}`, `inizio ${pct(d.first.alfa)} → fine ${pct(d.last.alfa)}`)) +
    tile(tr("Minutes with tense muscles", "Minuti con muscoli tesi"),
      tr(`${tense} of ${d.minutes.length}`, `${tense} su ${d.minutes.length}`),
      tense ? tr("⚠ beta is skewed there", "⚠ il beta lì è falsato") : tr("✓ relaxed muscles", "✓ muscoli rilassati")) +
    "</div>";
}

function minutesTable(d) {
  const qualityNames = { verde: tr("✓ good", "✓ buona"), giallo: tr("● fair", "● discreta"), rosso: tr("⚠ disturbed", "⚠ disturbata") };
  const rows = d.minutes.map((r) => {
    const tense = r.muscoli >= d.threshold;
    const quality = qualityNames[r.qualita] ?? r.qualita;
    return `<tr><td>${r.minuto}${ITALIAN ? "°" : ""}</td><td>${pct(r.alfa)}</td><td>${pct(r.theta)}</td><td>${pct(r.beta)}</td>` +
      `<td class='${tense ? "warning" : ""}'>${number(r.muscoli, 2)}${tense ? " ⚠" : ""}</td>` +
      `<td>${r.distrazioni || ""}</td><td>${quality}</td></tr>`;
  });
  const head = tr("<th>Minute</th><th>Alpha</th><th>Theta</th><th>Beta</th><th>Muscles</th><th>Distractions</th><th>Signal</th>",
    "<th>Minuto</th><th>Alfa</th><th>Theta</th><th>Beta</th><th>Muscoli</th><th>Distrazioni</th><th>Segnale</th>");
  return `<div class='scroll'><table><thead><tr>${head}</tr></thead><tbody>` + rows.join("") + "</tbody></table></div>";
}

function distractions(d) {
  const times = d.distractions_min;
  if (!times.length) return "";
  const items = times.map((m, k) => tr(`<li><b>no. ${k + 1}</b> at ${minSec(m)}</li>`, `<li><b>n. ${k + 1}</b> a ${minSec(m)}</li>`)).join("");
  let curiosity = "";
  const ba = d.before_after;
  if (ba) {
    curiosity = "<p class='explain'>" + tr(`Curiosity: in the 20 seconds before you noticed a distraction alpha was ` +
      `${pct(ba.alfa_prima)} on average, in the 20 seconds after ${pct(ba.alfa_dopo)}. With few sessions it is only ` +
      "a trend, not a solid result.",
    `Curiosità: nei 20 secondi prima di accorgerti di una distrazione l'alfa era in media ${pct(ba.alfa_prima)}, ` +
      `nei 20 secondi dopo ${pct(ba.alfa_dopo)}. Con poche sessioni è solo una tendenza, non un risultato solido.`) + "</p>";
  }
  return "<section class='card'><h2>" + tr("Your distractions", "Le tue distrazioni") + "</h2><p class='explain'>" +
    tr("The moments you tapped the screen, counted from the start of the meditation. In the charts they are the " +
      "numbered dots at the top: touch them (or hover over them with the mouse).",
    "I momenti in cui hai toccato lo schermo, contati dall'inizio della meditazione. Nei grafici sono i pallini " +
      "numerati in alto: toccali (o passaci sopra con il mouse).") +
    `</p><ul>${items}</ul>${curiosity}</section>`;
}

/** Complete HTML of the interactive report. */
export function makeReport(info, d) {
  const short = inShort(d).map(([k, text]) => bullet(k, text)).join("");
  const signal = info.parametri?.segnale_analizzato?.nome;
  const signalNote = signal ? tr(` Analysed signal: <b>${esc(signal)}</b>.`, ` Segnale analizzato: <b>${esc(signal)}</b>.`) : "";
  const glossary = ITALIAN
    ? GLOSSARY_MEDITATION_IT.replace("hai premuto SPAZIO", "hai toccato lo schermo")
    : GLOSSARY_MEDITATION_EN.replace("pressed SPACE", "tapped the screen");
  const body = tr(`
${header(info, d)}
<section class='card'><h2>In short</h2><ul class='in-short'>${short}</ul></section>
${tiles(info, d)}
<section class='card'>
<h2>The waves over time</h2>
<p class='explain'>Touch the chart or hover over it with the mouse (or use the keyboard arrows after clicking on it): you
see the values at that moment, explained. The numbered dots at the top are the distractions you reported. Touch the
names below to hide or show a curve.${signalNote}</p>
<div id='c-waves'></div>
</section>
<section class='card'>
<h2>Muscle tension</h2>
<p class='explain'>When the curve goes above the yellow line, the neck or jaw is tense and the beta of the chart above
is "inflated" by the muscles. The two charts are linked: moving over one shows the same moment in the other.</p>
<div id='c-muscles'></div>
</section>
<section class='card'><h2>Minute by minute</h2>
<p class='explain'>Wave percentages, muscle index (⚠ = tense), distractions and signal quality for every minute.</p>
${minutesTable(d)}</section>
${distractions(d)}
${glossary}
<details class='card details'><summary>How it was done and files saved</summary>
${detailsHtml(info)}
</details>
`, `
${header(info, d)}
<section class='card'><h2>In breve</h2><ul class='in-short'>${short}</ul></section>
${tiles(info, d)}
<section class='card'>
<h2>Le onde nel tempo</h2>
<p class='explain'>Tocca il grafico o passaci sopra con il mouse (o usa le frecce della tastiera dopo averci cliccato): vedi
i valori in quel momento, spiegati. I pallini numerati in alto sono le distrazioni che hai segnalato. Tocca i nomi qui
sotto per nascondere o mostrare una curva.${signalNote}</p>
<div id='c-waves'></div>
</section>
<section class='card'>
<h2>Tensione dei muscoli</h2>
<p class='explain'>Quando la curva supera la linea gialla, collo o mascella sono tesi e il beta del grafico sopra è
"gonfiato" dai muscoli. I due grafici sono collegati: muovendoti su uno, vedi lo stesso momento anche
nell'altro.</p>
<div id='c-muscles'></div>
</section>
<section class='card'><h2>Minuto per minuto</h2>
<p class='explain'>Percentuali delle onde, indice dei muscoli (⚠ = tesi), distrazioni e qualità del segnale per ogni
minuto.</p>
${minutesTable(d)}</section>
${distractions(d)}
${glossary}
<details class='card details'><summary>Come è stata fatta e file salvati</summary>
${detailsHtml(info)}
</details>
`);
  const r = (v, digits) => Number(v.toFixed(digits));
  const data = {
    minutes: d.series_minutes.map((v) => r(v, 4)),
    alpha: d.series.alfa.map((v) => r(100 * v, 1)),
    theta: d.series.theta.map((v) => r(100 * v, 1)),
    beta: d.series.beta.map((v) => r(100 * v, 1)),
    muscles: d.series.muscoli.map((v) => r(v, 3)),
    threshold: d.threshold,
    distractions: d.distractions_min.map((v) => r(v, 4)),
    texts: ITALIAN ? SCRIPT_TEXTS_MEDITATION_IT : SCRIPT_TEXTS_MEDITATION_EN,
  };
  return page(`${tr("Meditation", "Meditazione")} – ${info.inizio.slice(0, 16).replace("T", " ")}`, body, data, SCRIPT_MEDITATION);
}
