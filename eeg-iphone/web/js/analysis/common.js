// Analysis section: the parts shared by the windows (stack of pages with "Back", pages with the iframe,
// opening a session, loading the meditations).

import { APPS, COLORS } from "../chords/apps.js";
import { tr } from "../lang.js";
import { analyseAll, othersUsual } from "./calculations.js";
import { load, loadMeditations, listSessions, reportOf } from "./data.js";
import { meditationPage } from "./pages.js";

export function el(parent, tag, cls = "", text = null) {
  const x = document.createElement(tag);
  if (cls) x.className = cls;
  if (text !== null) x.textContent = text;
  if (parent) parent.appendChild(x);
  return x;
}

/** Session kind (folder suffix, data format) → script of the app that records it. */
const KIND_SCRIPT = {
  controllo_segnale: "eeglab_signal_check", test_fascia: "eeglab_headband_test", meditazione: "eeglab_meditation",
  led_alfa: "eeglab_led_alpha", led_ssvep: "eeglab_led_ssvep", go_nogo: "eeglab_gonogo", oddball_p300: "eeglab_oddball",
};

/** Round coloured icon of the kind of session (the same as the app that recorded it). */
export function kindIcon(kind) {
  const app = APPS.find((a) => a.script === KIND_SCRIPT[kind]);
  const [c1, c2] = COLORS[app?.color] ?? ["#8e8e93", "#636366"];
  const s = document.createElement("span");
  s.className = "app-icon";
  s.style.setProperty("--c1", c1);
  s.style.setProperty("--c2", c2);
  s.innerHTML = `<i class="fas ${app?.icon ?? "fa-file-lines"}"></i>`;
  return s;
}

/**
 * The window: a stack of pages. page(title) adds one (with "‹ back" if it is not the first).
 * open(folder) opens a session: a meditation "from the inside", the others with their report.
 */
export class Shell {
  constructor(body, { showAlert = (t) => alert(t) } = {}) {
    this.showAlert = showAlert;
    body.classList.add("an");
    this.stack = el(body, "div", "an-stack");
    this.pages = [];
    this._context = null;
    this._onMessage = (ev) => {
      const source = [...this.stack.querySelectorAll("iframe")].find((f) => f.contentWindow === ev.source);
      if (!source || !ev.data || typeof ev.data !== "object") return;
      if (ev.data.action === "open" && ev.data.folder) this.open(ev.data.folder);
      if (ev.data.action === "report" && ev.data.folder) this.openReport(ev.data.folder);
    };
    window.addEventListener("message", this._onMessage);
  }

  /** New page on top of the stack. → {page, content, right (room for a button in the bar)} */
  page(title, { scrolls = true } = {}) {
    const previous = this.pages[this.pages.length - 1];
    const p = el(this.stack, "section", "an-page");
    let right = null;
    if (previous) {
      const bar = el(p, "div", "an-bar");
      const back = el(bar, "button", "an-back");
      back.type = "button";
      back.innerHTML = `<i class="fas fa-chevron-left"></i><span></span>`;
      back.querySelector("span").textContent = previous.title;
      back.addEventListener("click", () => this.back());
      el(bar, "div", "an-bar-title", title);
      right = el(bar, "div", "an-bar-right");
      p.classList.add("entering");
      requestAnimationFrame(() => requestAnimationFrame(() => p.classList.remove("entering")));
      previous.page.classList.add("under");
    }
    const content = el(p, "div", scrolls ? "an-content scrollable" : "an-content");
    const entry = { page: p, content, title, right };
    this.pages.push(entry);
    return entry;
  }

  back() {
    if (this.pages.length < 2) return;
    const entry = this.pages.pop();
    entry.page.classList.add("leaving");
    setTimeout(() => entry.page.remove(), 320);
    this.pages[this.pages.length - 1].page.classList.remove("under");
  }

  /** A complete HTML page (pages.js) inside an iframe that fills the content. */
  frame(content, html) {
    content.textContent = "";
    content.classList.remove("scrollable");
    const f = el(content, "iframe", "an-frame");
    f.title = tr("Analysis", "Analisi");
    f.srcdoc = html;
    return f;
  }

  waiting(content, text = tr("Reading the sessions…", "Leggo le sessioni…")) {
    content.textContent = "";
    const a = el(content, "div", "an-waiting");
    el(a, "div", "spinner");
    el(a, "div", "", text);
  }

  message(content, title, text) {
    content.textContent = "";
    const m = el(content, "div", "an-empty");
    el(m, "div", "an-empty-title", title);
    el(m, "div", "an-empty-text", text);
  }

  /** All the meditations read and analysed (once per window). */
  async context(reload = false) {
    if (!this._context || reload) {
      this._context = (async () => {
        const list = await listSessions();
        const { sessions, errors } = await loadMeditations(list);
        return { list, sessions, errors, analysis: analyseAll(sessions) };
      })();
      this._context.catch(() => (this._context = null));
    }
    return this._context;
  }

  /** Opens a session from its folder. */
  async open(folder) {
    const kind = folder.slice(20);
    if (kind !== "meditazione") return this.openReport(folder);
    const entry = this.page(tr("Meditation", "Meditazione"));
    this.waiting(entry.content, tr("Preparing the session…", "Preparo la sessione…"));
    try {
      const ctx = await this.context();
      const row = ctx.analysis.rows.find((r) => r.s.folder === folder);
      if (!row) {
        await load(folder); // shows the real error, if there is one
        throw new Error(tr("meditation too short for the analysis", "meditazione troppo breve per l'analisi"));
      }
      const group = ctx.analysis.groups.get(row.key);
      const withReport = (await reportOf(folder)) !== null;
      this.frame(entry.content, meditationPage(row, group, othersUsual(ctx.analysis.rows, row), withReport));
    } catch (e) {
      console.error(e);
      this.message(entry.content, tr("I cannot read this meditation", "Non riesco a leggere questa meditazione"), e.message);
    }
  }

  async openReport(folder) {
    const entry = this.page("Report");
    this.waiting(entry.content, tr("Opening the report…", "Apro il report…"));
    const html = await reportOf(folder);
    if (html) this.frame(entry.content, html);
    else {
      this.message(entry.content, tr("Report not found", "Report non trovato"),
        tr("This session has no saved report (maybe it was stopped before the analysis).",
          "Questa sessione non ha un report salvato (forse è stata interrotta prima dell'analisi)."));
    }
  }

  close() {
    window.removeEventListener("message", this._onMessage);
  }
}
