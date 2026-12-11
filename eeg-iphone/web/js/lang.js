// Language of the interface: English or Italian, like the phone (or the browser).
//
// Where the choice comes from, in this order:
//   1. ?lang=en or ?lang=it in the address (it is remembered in localStorage "eeglab.lang");
//   2. localStorage "eeglab.lang";
//   3. window.eeglabLanguage, set by the iPhone app from the system language (ios/Sources/EEGLab/WebView.swift);
//   4. navigator.languages (the browser);
//   5. in Node (tests): the EEGLAB_LANG environment variable, otherwise English.
//
// In code: tr("English text", "Testo italiano"). In HTML: English text in the element and the Italian one in
// data-it (also data-it-placeholder, data-it-aria-label, data-it-title for those attributes); translatePage()
// applies them.

const KEY = "eeglab.lang";

function pick(value) {
  const v = String(value || "").toLowerCase();
  if (v.startsWith("it")) return "it";
  if (v.startsWith("en")) return "en";
  return null;
}

function detect() {
  if (typeof window === "undefined") {
    return pick(globalThis.process?.env?.EEGLAB_LANG) || "en";
  }
  try {
    const fromAddress = pick(new URLSearchParams(window.location.search).get("lang"));
    if (fromAddress) {
      window.localStorage?.setItem(KEY, fromAddress);
      return fromAddress;
    }
    const saved = pick(window.localStorage?.getItem(KEY));
    if (saved) return saved;
  } catch {
    // localStorage can be unavailable (private mode): the system language is enough
  }
  const fromApp = pick(window.eeglabLanguage);
  if (fromApp) return fromApp;
  for (const l of window.navigator?.languages || [window.navigator?.language]) {
    const p = pick(l);
    if (p) return p;
  }
  return "en";
}

export const LANG = detect();
export const ITALIAN = LANG === "it";

/** The text in the language of the interface. */
export const tr = (en, it) => (ITALIAN ? it : en);

/** Number with `digits` decimals: decimal comma in Italian ("1,5"), point in English ("1.5"). */
export function num(value, digits = 1) {
  if (value == null || !Number.isFinite(Number(value))) return "–";
  const s = Number(value).toFixed(digits);
  return ITALIAN ? s.replace(".", ",") : s;
}

/** Writes the Italian texts of the page (data-it attributes) when the interface is in Italian. */
export function translatePage(root = typeof document === "undefined" ? null : document) {
  if (!root) return;
  if (root.documentElement) root.documentElement.lang = LANG;
  if (!ITALIAN) return;
  for (const el of root.querySelectorAll("[data-it]")) el.innerHTML = el.dataset.it;
  for (const attr of ["placeholder", "aria-label", "title"]) {
    for (const el of root.querySelectorAll(`[data-it-${attr}]`)) el.setAttribute(attr, el.getAttribute(`data-it-${attr}`));
  }
}
