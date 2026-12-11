// Files of the app (CSV recordings and sessions).
// - In the iPhone app Swift writes them in the app's Documents folder, which shows up in the Files app
//   ("On My iPhone" > "EEG Lab"): they can be opened, shared and sent to the PC.
//   Bridge: window.webkit.messageHandlers.files.postMessage({op, name, text}) → Promise with the answer.
// - In the PC browser (Chrome) the file is kept in memory and downloaded at the end.

import { tr } from "../lang.js";

const bridge = () => (typeof window !== "undefined" ? window.webkit?.messageHandlers?.files : null);

export const inApp = () => !!bridge();

const BROWSER_MEMORY = tr("browser memory", "memoria del browser");
const openFiles = new Map(); // open files (browser)
const saved = new Map(); // session files already closed (browser): path → text

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Creates (or empties) the file `name` and writes `text` in it. */
export async function create(name, text = "") {
  if (inApp()) return bridge().postMessage({ op: "create", name, text });
  openFiles.set(name, [text]);
  return null;
}

/** Adds `text` at the end of the file. */
export async function append(name, text) {
  if (inApp()) return bridge().postMessage({ op: "append", name, text });
  openFiles.get(name)?.push(text);
  return null;
}

/** Writing finished: in the browser the download starts. Returns where it was saved. */
export async function close(name) {
  if (inApp()) return bridge().postMessage({ op: "close", name });
  const chunks = openFiles.get(name);
  openFiles.delete(name);
  if (name.includes("/")) {
    if (chunks) saved.set(name, chunks.join(""));
    return BROWSER_MEMORY;
  }
  if (chunks) download(name, chunks.join(""));
  return "Download";
}

/** Writes the whole file at once. In the browser the files with subfolders (sessions) stay in memory. */
export async function write(name, text) {
  if (inApp()) return bridge().postMessage({ op: "write", name, text });
  if (name.includes("/")) saved.set(name, text);
  else download(name, text);
  return name.includes("/") ? BROWSER_MEMORY : "Download";
}

/** Adds at the end of a file even if it is not open; if it does not exist it creates it with `header`. */
export async function appendTo(name, text, header = "") {
  if (inApp()) return bridge().postMessage({ op: "appendTo", name, text, header });
  saved.set(name, (saved.get(name) ?? header) + text);
  return null;
}

/** In the browser: downloads a session file kept in memory. */
export function downloadFromMemory(name) {
  if (saved.has(name)) download(name.split("/").pop(), saved.get(name));
}

/** The recordings saved in the app (most recent first): [{name, bytes, date}]. */
export async function list() {
  if (inApp()) return bridge().postMessage({ op: "list" });
  return [];
}

/** The served file: in the app from the Swift shell (eeglab://app/recordings/), on the PC from tools/web_server.py
 * (recordings/sessioni/ = <root>/data/sessioni, the sessions of the PC tiles). */
async function readServed(name) {
  const response = await fetch(`recordings/${name.split("/").map(encodeURIComponent).join("/")}`, { cache: "no-store" });
  if (!response.ok) throw new Error(tr(`file not found (${response.status})`, `file non trovato (${response.status})`));
  return response.text();
}

/** The text of a saved recording (in the browser: first the one in memory, then the one served by the PC). */
export async function read(name) {
  if (!inApp() && saved.has(name)) return saved.get(name);
  try {
    return await readServed(name);
  } catch (e) {
    if (!inApp()) throw new Error(tr("In the browser choose the file from the computer.", "Nel browser scegli il file dal computer."));
    throw e;
  }
}

/** All the versions of a file: the served one and, in the browser, the one in memory (to merge the indices). */
export async function readAll(name) {
  const texts = [];
  try {
    texts.push(await readServed(name));
  } catch {
    // not there
  }
  if (!inApp() && saved.has(name)) texts.push(saved.get(name));
  return texts;
}
