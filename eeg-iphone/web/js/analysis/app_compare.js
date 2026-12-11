// Analysis › Compare two sessions: two meditations side by side (numbers, states over time, alpha).
// They are chosen at the top; at the start the last two.

import { num, tr } from "../lang.js";
import { Shell, el } from "./common.js";
import { mediumDate, time, comparisonPage } from "./pages.js";

export async function open(body, { showAlert }) {
  const shell = new Shell(body, { showAlert });
  const { content } = shell.page(tr("Compare", "Confronta"), { scrolls: false });
  shell.waiting(content);
  try {
    const ctx = await shell.context();
    const rows = ctx.analysis.rows;
    if (rows.length < 2) {
      shell.message(content, tr("Two meditations are needed", "Servono due meditazioni"),
        rows.length ? tr("For now you have only one: do another one from My EEG Lab › Meditation.",
          "Per ora ne hai una sola: fanne un'altra da Il mio EEG Lab › Meditazione.")
          : tr("Do the meditations from My EEG Lab › Meditation: here you can compare two of them.",
            "Fai le meditazioni da Il mio EEG Lab › Meditazione: qui potrai metterne due a confronto."));
      return { close: () => shell.close() };
    }
    content.textContent = "";
    const choices = el(content, "div", "an-choices");
    const name = (r) => {
      const score = r.m.score !== null ? ` · ${tr("score", "voto")} ${r.m.score}` : "";
      return `${mediumDate(r.s.date)} ${time(r.s.date)} · ${num(Math.round(r.m.duration_min * 10) / 10, 1)} min${score}`;
    };
    const menus = ["A", "B"].map((letter, k) => {
      const row = el(choices, "label", "an-choice");
      el(row, "span", `an-letter ${letter.toLowerCase()}`, letter);
      const s = el(row, "select", "an-select");
      rows.slice().reverse().forEach((r) => {
        const o = el(s, "option", "", name(r));
        o.value = r.s.folder;
      });
      s.value = rows[rows.length - 2 + k].s.folder; // A = second to last, B = last
      s.addEventListener("change", update);
      return s;
    });
    const zone = el(content, "div", "an-zone");
    function update() {
      const [a, b] = menus.map((s) => rows.find((r) => r.s.folder === s.value));
      if (a === b) {
        shell.message(zone, tr("Same session", "Stessa sessione"), tr("Choose two different meditations.", "Scegli due meditazioni diverse."));
        return;
      }
      shell.frame(zone, comparisonPage(a, b));
    }
    update();
  } catch (e) {
    console.error(e);
    shell.message(content, tr("I cannot read the meditations", "Non riesco a leggere le meditazioni"), e.message);
  }
  return { close: () => shell.close() };
}
