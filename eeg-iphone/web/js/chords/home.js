// Home page: does what chordspy/static/script.js (MIT, Upside Down Labs) does, with the same
// messages and the same button states, but without the Python server: connection and
// recording are done by the Hub in here, and tapping an app opens its window (app_*.js).
//
// The look is iOS style (style_home.css): the board, the recording and the groups of apps; tapping a group
// opens its list (go back with "Back" or by swiping from the left edge).
//
// Intended differences from the PC:
//   - no WiFi and Serial (the iPhone has only Bluetooth);
//   - the board is chosen by the iPhone (the first NPG found) or by the Chrome window, without the Chords list;
//   - the apps open full screen; "minimize" leaves them running in the background ("open" in the list);
//   - there is a "Simulator" button to try the apps without the board.

import { APPS, COLORS } from "./apps.js";
import { Hub, timestamp } from "./hub.js";
import * as files from "./files.js";
import { availableConnection } from "../connection.js";
import { Simulator } from "../simulator.js";
import { tr, translatePage } from "../lang.js";

const CHORDS_VERSION = "0.2.2"; // chordspy installed on the PC (Chords-Python/pyproject.toml)

translatePage();

const $ = (id) => document.getElementById(id);
const hub = new Hub();
const open = new Map(); // script → { win, instance, inlet }

// ------------------------------------------------------------------ theme: follows the iPhone (light or dark)

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => document.documentElement.classList.toggle("dark", systemDark.matches);
systemDark.addEventListener("change", applyTheme);
applyTheme();

// ------------------------------------------------------------------ messages

let statusTimer = null;
let leaveTimer = null;
const ICON_COLORS = { "fa-check-circle": "var(--ios-green)", "fa-times-circle": "var(--ios-red)",
  "fa-stop-circle": "var(--ios-red)", "fa-record-vinyl": "var(--ios-red)", "fa-info-circle": "var(--ios-accent)" };

/** Short notice at the top (lasts 3 seconds), like the one at the bottom right in Chords. */
function showStatus(text, icon) {
  const toast = $("connection-status");
  $("status-text").textContent = text;
  $("status-icon").innerHTML = `<i class="fas ${icon}" style="color:${ICON_COLORS[icon] ?? "var(--ios-accent)"}"></i>`;
  clearTimeout(statusTimer);
  clearTimeout(leaveTimer);
  toast.classList.remove("leaving");
  toast.hidden = false;
  statusTimer = setTimeout(() => {
    toast.classList.add("leaving");
    leaveTimer = setTimeout(() => (toast.hidden = true), 300);
  }, 3000);
}

function showAlert(message) {
  alert(message);
}

// ------------------------------------------------------------------ connection

const connectionBtns = document.querySelectorAll(".connection-btn");
const connectBtn = $("connect-btn");
const connectingBtn = $("connecting-btn");
const disconnectBtn = $("disconnect-btn");
const disconnectingBtn = $("disconnecting-btn");
const recordBtn = $("record-btn");
const filenameInput = $("filename");
const recordingStatus = $("recording-status");
const RECORDING_NOTE = recordingStatus.innerHTML;

let selectedProtocol = null;
let isConnected = false;
let isRecording = false;

const PROTOCOL_NAMES = { ble: "Bluetooth", sim: tr("Simulator", "Simulatore") };

/** The dot and the text under the name of the board. */
function boardStatus(text, cls = "") {
  $("board-status").textContent = text;
  $("board-dot").className = `dot ${cls}`;
}

function chooseProtocol(protocol) {
  selectedProtocol = protocol;
  connectionBtns.forEach((b) => {
    const chosen = b.dataset.protocol === protocol;
    b.classList.toggle("chosen", chosen);
    b.setAttribute("aria-checked", String(chosen));
  });
  connectBtn.disabled = !protocol;
}

connectionBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!btn.disabled) chooseProtocol(btn.dataset.protocol);
  });
});

connectBtn.addEventListener("click", async () => {
  if (!selectedProtocol) {
    showAlert(tr("Choose Bluetooth or Simulator before connecting.", "Scegli Bluetooth o Simulatore prima di collegare."));
    return;
  }
  let connection;
  if (selectedProtocol === "sim") connection = new Simulator();
  else {
    connection = availableConnection();
    if (!connection) {
      showAlert(tr("This browser has no Bluetooth: use the iPhone app, or Chrome or Edge on the PC.",
        "Questo browser non ha il Bluetooth: usa l'app sull'iPhone, oppure Chrome o Edge sul PC."));
      return;
    }
  }

  connectBtn.hidden = true;
  connectingBtn.hidden = false;
  connectionBtns.forEach((btn) => (btn.disabled = true));
  boardStatus(selectedProtocol === "sim" ? tr("Starting the simulator…", "Avvio del simulatore…")
    : tr("Looking for the board…", "Ricerca della scheda…"), "waiting");
  try {
    await hub.connect(connection);
    handleConnectionSuccess();
  } catch (error) {
    const text = error.name === "NotFoundError" ? tr("no board chosen", "nessuna scheda scelta") : error.message;
    showStatus(tr(`Connection failed: ${text}`, `Collegamento non riuscito: ${text}`), "fa-times-circle");
    connectingBtn.hidden = true;
    connectBtn.hidden = false;
    connectionBtns.forEach((btn) => (btn.disabled = false));
    boardStatus(tr("Not connected", "Non collegata"));
  }
});

function handleConnectionSuccess() {
  isConnected = true;
  connectingBtn.hidden = true;
  disconnectBtn.hidden = false;
  connectionBtns.forEach((btn) => (btn.disabled = true));
  recordBtn.disabled = false;
  const name = PROTOCOL_NAMES[selectedProtocol];
  boardStatus(tr(`Connected · ${name}`, `Collegata · ${name}`), "connected");
  showStatus(tr(`Connected with ${name}`, `Collegata con ${name}`), "fa-check-circle");
  updateOpenMarks();
}

function backToDisconnected() {
  isConnected = false;
  connectionBtns.forEach((btn) => (btn.disabled = false));
  disconnectBtn.hidden = true;
  disconnectingBtn.hidden = true;
  connectingBtn.hidden = true;
  connectBtn.hidden = false;
  recordBtn.disabled = true;
  boardStatus(tr("Not connected", "Non collegata"));
  chooseProtocol(selectedProtocol);
}

disconnectBtn.addEventListener("click", async () => {
  disconnectBtn.hidden = true;
  disconnectingBtn.hidden = false;
  try {
    const saved = isRecording ? await stopRecording() : null;
    isConnected = false; // so onDisconnected does not treat it as a drop
    await hub.disconnect();
    backToDisconnected();
    showStatus(saved ? tr(`Disconnected. ${saved}`, `Scollegata. ${saved}`) : tr("Disconnected", "Scollegata"),
      "fa-times-circle");
  } catch (error) {
    disconnectingBtn.hidden = true;
    disconnectBtn.hidden = false;
    showStatus(tr(`Disconnection failed: ${error.message}`, `Scollegamento non riuscito: ${error.message}`),
      "fa-times-circle");
  }
});

// The board disconnected by itself (switched off, flat battery, too far) or the simulator was stopped
hub.onDisconnected = (reason, recordingInterrupted) => {
  if (!isConnected) return;
  backToDisconnected();
  if (recordingInterrupted) {
    recordingStopped();
    showStatus(tr("Recording stopped: the board disconnected", "Registrazione fermata: la scheda si è scollegata"),
      "fa-stop-circle");
  } else {
    showStatus(reason ? tr(`Board disconnected: ${reason}`, `Scheda scollegata: ${reason}`)
      : tr("Board disconnected", "Scheda scollegata"), "fa-times-circle");
  }
};

// ------------------------------------------------------------------ CSV recording

function sanitizeFilename(filename) {
  return filename.trim().replace(/[^A-Za-z0-9_-]/g, "_");
}

function updateFilenameTimestamp() {
  if (isRecording) return;
  const defaultName = `ChordsPy_${timestamp()}`;
  filenameInput.placeholder = defaultName;
  if (document.activeElement === filenameInput) return;
  if (!filenameInput.value || filenameInput.value.startsWith("ChordsPy_")) filenameInput.value = defaultName;
}

filenameInput.addEventListener("input", function () {
  const cursorPos = this.selectionStart;
  this.value = sanitizeFilename(this.value);
  this.setSelectionRange(cursorPos, cursorPos);
});
filenameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") filenameInput.blur();
});

let recordingStart = 0;
let durationTimer = null;

function showDuration() {
  const s = Math.floor((Date.now() - recordingStart) / 1000);
  const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  recordingStatus.innerHTML = `<span class="rec-dot"></span>${tr("Recording", "In registrazione")} · ${time}`;
}

function recordingStopped() {
  isRecording = false;
  clearInterval(durationTimer);
  recordBtn.classList.remove("active");
  recordBtn.setAttribute("aria-label", tr("Start recording", "Avvia la registrazione"));
  recordingStatus.classList.remove("running");
  recordingStatus.innerHTML = RECORDING_NOTE;
  filenameInput.disabled = false;
  updateFilenameTimestamp();
}

async function stopRecording() {
  const done = await hub.stopRecording();
  recordingStopped();
  if (!done) return null;
  return files.inApp() ? tr(`Saved: ${done.name} (Files app › EEG Lab)`, `Salvata: ${done.name} (app File › EEG Lab)`)
    : tr(`Saved: ${done.name}`, `Salvata: ${done.name}`);
}

async function toggleRecording() {
  if (!isConnected) {
    showAlert(tr("Connect the board first.", "Collega prima la scheda."));
    return;
  }
  if (isRecording) {
    try {
      const saved = await stopRecording();
      showStatus(saved ?? tr("Recording stopped", "Registrazione fermata"), "fa-stop-circle");
    } catch (error) {
      showAlert(tr("Error while saving the recording: ", "Errore nel salvare la registrazione: ") + error.message);
    }
    return;
  }
  const filename = filenameInput.value.trim() || null;
  try {
    if (!(await hub.startRecording(filename))) return;
  } catch (error) {
    showAlert(tr("Cannot start the recording: ", "Non riesco a iniziare la registrazione: ") + error.message);
    return;
  }
  isRecording = true;
  recordBtn.classList.add("active");
  recordBtn.setAttribute("aria-label", tr("Stop recording", "Ferma la registrazione"));
  recordingStart = Date.now();
  recordingStatus.classList.add("running");
  showDuration();
  durationTimer = setInterval(showDuration, 1000);
  filenameInput.disabled = true;
  showStatus(tr("Recording started", "Registrazione iniziata"), "fa-record-vinyl");
}
recordBtn.addEventListener("click", toggleRecording);

// ------------------------------------------------------------------ groups and apps

const GROUPS = [
  { id: "udl", title: "Upside Down Labs", icon: "fa-wave-square", c1: "#32ade6", c2: "#007aff",
    text: tr("The original Chords apps: ECG, EMG, EOG, EEG with FFT and tools.",
      "Le app originali di Chords: ECG, EMG, EOG, EEG con FFT e strumenti.") },
  { id: "eeglab", title: tr("My EEG Lab", "Il mio EEG Lab"), icon: "fa-brain", c1: "#bf5af2", c2: "#5856d6",
    text: tr("Personal, non-diagnostic experiments with the 6-channel headband.",
      "Esperimenti personali, non diagnostici, con la fascia a 6 canali.") },
  { id: "games", title: tr("Games", "Giochi"), icon: "fa-gamepad", c1: "#ff9f0a", c2: "#ff375f",
    text: tr("Games controlled with brain waves, and attention games.",
      "Giochi comandati con le onde del cervello e giochi di attenzione.") },
  { id: "analysis", title: tr("Analysis", "Analisi"), icon: "fa-chart-line", c1: "#34c759", c2: "#00a2a8",
    text: tr("Study your meditations: journal, trends, distractions and comparisons. No board needed.",
      "Studia le tue meditazioni: diario, andamento, distrazioni e confronti. Senza scheda.") },
];

/** The group of an app: "udl" (the original apps), "eeglab", "games" or "analysis". */
const groupOf = (app) => app.section || "udl";

/** App icon: iOS system colors with a gradient from the top. */
const appIcon = (icon, [c1, c2], cls = "", family = "fas") =>
  `<span class="app-icon ${cls}" style="--c1:${c1};--c2:${c2}"><i class="${family} ${icon}"></i></span>`;

/** The tiles of the home screen. */
function renderGroups() {
  const container = $("groups");
  container.innerHTML = "";
  for (const g of GROUPS) {
    const apps = APPS.filter((a) => groupOf(a) === g.id);
    const tile = document.createElement("button");
    tile.className = "group-tile";
    tile.id = `group-${g.id}`;
    tile.style.setProperty("--c1", g.c1);
    tile.innerHTML = `${appIcon(g.icon, [g.c1, g.c2], "huge")}
      <span class="tile-texts">
        <span class="tile-title" style="display:block">${g.title}</span>
        <span class="tile-text">${g.text}</span>
        <span class="tile-count" style="display:block">${apps.length} app<span class="open-count"></span></span>
      </span>
      <i class="fas fa-chevron-right chevron"></i>`;
    tile.addEventListener("click", () => openGroup(g.id));
    container.appendChild(tile);
  }
}

/** The list of the apps of a group (like the iPhone Settings): tapping a row opens the app. */
function renderApps(groupId) {
  const list = $("app-grid");
  list.innerHTML = "";
  for (const app of APPS.filter((a) => groupOf(a) === groupId)) {
    const row = document.createElement("button");
    row.className = "app-row";
    row.id = `card-${app.script}`;
    row.dataset.script = app.script;
    row.innerHTML = `${appIcon(app.icon, COLORS[app.color] ?? ["#8e8e93", "#636366"], "", app.family || "fas")}
      <span class="row-texts">
        <span class="row-title" style="display:block">${app.title}</span>
        <span class="row-text">${app.short ?? app.description}</span>
      </span>
      <span id="status-${app.script}" class="row-status" hidden>${tr("open", "aperta")}</span>
      <i class="fas fa-chevron-right chevron"></i>`;
    row.addEventListener("click", () => launchApp(app));
    list.appendChild(row);
  }
  updateOpenMarks();
}

/** "open" next to the apps in the background and the count on the group tiles. */
function updateOpenMarks() {
  for (const app of APPS) {
    const status = $(`status-${app.script}`);
    if (status) status.hidden = !open.has(app.script);
  }
  for (const g of GROUPS) {
    const n = APPS.filter((a) => groupOf(a) === g.id && open.has(a.script)).length;
    const count = document.querySelector(`#group-${g.id} .open-count`);
    if (count) count.textContent = n ? ` · ${n} ${n > 1 ? tr("open", "aperte") : tr("open", "aperta")}` : "";
  }
}

// ------------------------------------------------------------------ navigation (home screen ⇄ group)

const homeView = $("home-view");
const groupView = $("group-view");
let openGroupId = null;

function openGroup(id, { history: push = true } = {}) {
  const g = GROUPS.find((x) => x.id === id);
  if (!g) return;
  openGroupId = id;
  $("group-title").textContent = g.title;
  $("group-title-small").textContent = g.title;
  $("group-text").textContent = g.text;
  renderApps(id);
  groupView.scrollTop = 0;
  groupView.classList.remove("scrolled");
  groupView.classList.add("moving");
  groupView.setAttribute("aria-hidden", "false");
  homeView.setAttribute("aria-hidden", "true");
  requestAnimationFrame(() => {
    groupView.classList.remove("right");
    homeView.classList.add("left");
  });
  if (push) history.pushState({ group: id }, "", `#${id}`);
}

function closeGroup({ history: pop = true } = {}) {
  if (!openGroupId) return;
  openGroupId = null;
  groupView.classList.add("right");
  homeView.classList.remove("left");
  groupView.setAttribute("aria-hidden", "true");
  homeView.setAttribute("aria-hidden", "false");
  setTimeout(() => { if (!openGroupId) groupView.classList.remove("moving"); }, 450);
  if (pop && history.state?.group) history.back();
}

$("back").addEventListener("click", () => closeGroup());
window.addEventListener("popstate", (e) => {
  if (e.state?.group) openGroup(e.state.group, { history: false });
  else closeGroup({ history: false });
});

// swiping from the left edge goes back, as in the iPhone apps
(() => {
  let x0 = null;
  let y0 = 0;
  let dx = 0;
  groupView.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (t.clientX > 24 || e.touches.length > 1) return;
    x0 = t.clientX;
    y0 = t.clientY;
    dx = 0;
  }, { passive: true });
  groupView.addEventListener("touchmove", (e) => {
    if (x0 === null) return;
    const t = e.touches[0];
    dx = Math.max(0, t.clientX - x0);
    if (dx < 8 && Math.abs(t.clientY - y0) > 12) { x0 = null; return; }
    groupView.classList.add("dragging");
    homeView.classList.add("dragging");
    groupView.style.transform = `translateX(${dx}px)`;
    homeView.style.transform = `translateX(${-28 + (28 * dx) / window.innerWidth}%)`;
  }, { passive: true });
  groupView.addEventListener("touchend", () => {
    if (x0 === null) return;
    x0 = null;
    groupView.classList.remove("dragging");
    homeView.classList.remove("dragging");
    groupView.style.transform = "";
    homeView.style.transform = "";
    if (dx > window.innerWidth * 0.3) closeGroup();
  });
})();

// the large title scrolls away and the small one appears in the translucent bar
for (const view of [homeView, groupView]) {
  view.addEventListener("scroll", () => view.classList.toggle("scrolled", view.scrollTop > 38), { passive: true });
}

// ------------------------------------------------------------------ app windows

async function launchApp(app) {
  if (app.page) {
    if (isConnected && !confirm(tr("To open this page the board is disconnected. Continue?",
      "Per aprire questa pagina la scheda viene scollegata. Continuo?"))) return;
    if (isRecording) await stopRecording();
    if (isConnected) await hub.disconnect();
    location.href = app.page;
    return;
  }
  const already = open.get(app.script);
  if (already) {
    already.win.show();
    return;
  }
  if (!app.noBoard && !hub.active) {
    showAlert(tr("Connect the board (or the simulator) from the home screen first.",
      "Prima collega la scheda (o il simulatore) dalla schermata iniziale."));
    return;
  }
  let module;
  try {
    module = await import(app.module.startsWith("../") ? app.module : `./${app.module}`);
  } catch (error) {
    showAlert(tr(`Cannot open the app: ${error.message}`, `Non riesco ad aprire l'app: ${error.message}`));
    return;
  }
  const win = makeWindow(app);
  const inlet = app.noBoard ? null : hub.newInlet();
  const entry = { win, inlet, instance: null };
  open.set(app.script, entry);
  updateOpenMarks();
  try {
    entry.instance = await module.open(win.body, { hub, inlet, win, files, showAlert });
  } catch (error) {
    console.error(error);
    closeApp(app.script);
    showAlert(tr(`Cannot open ${app.title}: ${error.message}`, `Non riesco ad aprire ${app.title}: ${error.message}`));
  }
}

function closeApp(script) {
  const entry = open.get(script);
  if (!entry) return;
  open.delete(script);
  try {
    entry.instance?.close?.();
  } catch (e) {
    console.error(e);
  }
  if (entry.inlet) hub.closeInlet(entry.inlet);
  entry.win.element.remove();
  updateOpenMarks();
}

/**
 * The "window" of an app: full screen, with "Close", title and "minimize" (down arrow).
 * win.body = where the app draws; win.visible() = whether it is visible (the apps skip drawing if not);
 * win.title(text) changes the title; win.dark(true) makes the bar dark too (experiments running);
 * win.close() closes it from the app (like Quit/Exit).
 */
function makeWindow(app) {
  const el = document.createElement("div");
  el.className = "window";
  el.innerHTML = `
    <div class="window-bar">
      <button class="window-button" data-action="close">${tr("Close", "Chiudi")}</button>
      <span class="window-title"></span>
      <button class="window-button" data-action="minimize" aria-label="${tr("Minimize (the app stays open)",
        "Riduci (l'app resta aperta)")}"><i class="fas fa-chevron-down"></i></button>
    </div>
    <div class="window-body"></div>`;
  el.querySelector(".window-title").textContent = app.windowTitle || app.title;
  $("windows").appendChild(el);
  document.body.classList.add("with-window");
  const win = {
    element: el,
    body: el.querySelector(".window-body"),
    visible: () => !el.classList.contains("minimized"),
    title: (t) => (el.querySelector(".window-title").textContent = t),
    dark: (yes) => {
      el.classList.toggle("darkened", !!yes);
      el.classList.toggle("eb-dark", !!yes);
    },
    show: () => {
      for (const other of document.querySelectorAll(".window")) other.classList.toggle("minimized", other !== el);
      document.body.classList.add("with-window");
      window.dispatchEvent(new Event("resize"));
    },
    minimize: () => {
      el.classList.add("minimized");
      if (!document.querySelector(".window:not(.minimized)")) document.body.classList.remove("with-window");
      updateOpenMarks();
    },
    close: () => {
      closeApp(app.script);
      if (!document.querySelector(".window:not(.minimized)")) document.body.classList.remove("with-window");
    },
  };
  el.querySelector('[data-action="minimize"]').addEventListener("click", win.minimize);
  el.querySelector('[data-action="close"]').addEventListener("click", async () => {
    // the "My EEG Lab" tiles ask for confirmation if the experiment is running
    const instance = open.get(app.script)?.instance;
    if (instance?.canClose && !(await instance.canClose())) return;
    win.close();
  });
  win.show();
  return win;
}

// ------------------------------------------------------------------ start

$("info-btn").addEventListener("click", () => {
  alert(tr(
    "EEG Lab\n\nThe Chords apps (Upside Down Labs, version " + CHORDS_VERSION + ") and my experiments, " +
    "rewritten for the iPhone with the same computations as the PC (checked against the original code).\n\n" +
    "Personal experiments, not diagnostic.",
    "EEG Lab\n\nLe app di Chords (Upside Down Labs, versione " + CHORDS_VERSION + ") e i miei esperimenti, " +
    "rifatti per l'iPhone con gli stessi calcoli del PC (verificati con il codice originale).\n\n" +
    "Esperimenti personali, non diagnostici."));
});

chooseProtocol("ble");
recordBtn.disabled = true;
filenameInput.value = filenameInput.placeholder = `ChordsPy_${timestamp()}`;
setInterval(updateFilenameTimestamp, 1000);
renderGroups();
if (location.hash && GROUPS.some((g) => `#${g.id}` === location.hash)) {
  const id = location.hash.slice(1);
  history.replaceState(null, "", location.pathname + location.search); // "Back" comes back here, not out of the app
  openGroup(id);
}

// for testing (browser console or automated tests)
window.chords = {
  hub, open, openGroup, closeGroup,
  launchApp: (script) => launchApp(APPS.find((a) => a.script === script)),
};
