// Analysis › Journal: all the saved sessions, from the most recent, grouped by day.
// A meditation opens "from the inside" (states moment by moment); the other tests with their report.

import { LANG, num, tr } from "../lang.js";
import { Shell, el, kindIcon } from "./common.js";
import { listSessions } from "./data.js";
import { time } from "./pages.js";

const FILTERS = [["all", tr("All", "Tutte")], ["meditation", tr("Meditations", "Meditazioni")], ["other", tr("Other tests", "Altre prove")]];

function dayName(d) {
  const today = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(today) - day(d)) / 86400000);
  if (diff === 0) return tr("Today", "Oggi");
  if (diff === 1) return tr("Yesterday", "Ieri");
  const t = d.toLocaleDateString(LANG, { weekday: "long", day: "numeric", month: "long",
    ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export async function open(body, { showAlert }) {
  const shell = new Shell(body, { showAlert });
  const { content } = shell.page(tr("Journal", "Diario"));
  let filter = "all";
  let sessions = [];

  const head = el(content, "div", "an-head");
  const segmented = el(head, "div", "segmented");
  const buttons = FILTERS.map(([id, name]) => {
    const b = el(segmented, "button", id === filter ? "chosen" : "", name);
    b.type = "button";
    b.addEventListener("click", () => {
      filter = id;
      buttons.forEach((x) => x.classList.toggle("chosen", x === b));
      draw();
    });
    return b;
  });
  const list = el(content, "div", "an-list");

  function draw() {
    list.textContent = "";
    const chosen = sessions.filter((s) => filter === "all" || (filter === "meditation") === (s.kind === "meditazione"));
    if (!chosen.length) {
      shell.message(list, sessions.length ? tr("Nothing here", "Niente qui") : tr("No saved session", "Nessuna sessione salvata"),
        sessions.length ? tr("Try another filter.", "Prova un altro filtro.")
          : tr("The sessions of the My EEG Lab tiles and of the Go/NoGo and Oddball games appear here.",
            "Le sessioni dei riquadri di Il mio EEG Lab e dei giochi Go/NoGo e Oddball compaiono qui."));
      return;
    }
    let day = null;
    let card = null;
    for (const s of chosen) {
      const d = dayName(s.date);
      if (d !== day) {
        day = d;
        el(list, "div", "an-section", d);
        card = el(list, "div", "card list");
      }
      const row = el(card, "button", "app-row");
      row.type = "button";
      row.appendChild(kindIcon(s.kind));
      const texts = el(row, "span", "row-texts");
      el(texts, "span", "row-title", s.title).style.display = "block";
      const duration = s.duration_min ? ` · ${num(Math.round(s.duration_min * 10) / 10, s.duration_min % 1 ? 1 : 0)} min` : "";
      el(texts, "span", "row-text", `${time(s.date)}${duration}${s.result ? ` · ${s.result}` : ""}`);
      if (!s.completed) el(row, "span", "an-label", tr("stopped", "interrotta"));
      const f = el(row, "i", "fas fa-chevron-right chevron");
      f.setAttribute("aria-hidden", "true");
      row.addEventListener("click", () => shell.open(s.folder));
    }
    el(list, "p", "an-note", tr("Meditations open from the inside: states moment by moment, calm, distractions and your " +
      "score. The other tests open with their report.", "Le meditazioni si aprono da dentro: stati momento per momento, " +
      "calma, distrazioni e il tuo voto. Le altre prove si aprono con il loro report."));
  }

  shell.waiting(list);
  try {
    sessions = await listSessions();
    draw();
  } catch (e) {
    console.error(e);
    shell.message(list, tr("I cannot read the sessions", "Non riesco a leggere le sessioni"), e.message);
  }
  return { close: () => shell.close() };
}
