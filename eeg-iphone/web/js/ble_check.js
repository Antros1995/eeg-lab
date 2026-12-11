// "Bluetooth test" page: connects the board (or the simulator), counts the lost samples,
// measures the samples per second and draws the live signal. It records nothing.

import { Receiver, channelsFromName, SAMPLE_RATE } from "./board.js";
import { EEGFilter } from "./filters.js";
import { Simulator } from "./simulator.js";
import { availableConnection, IPhoneConnection } from "./connection.js";
import { LANG, tr, translatePage } from "./lang.js";

const PLOT_SECONDS = 4;
const LENGTH = PLOT_SECONDS * SAMPLE_RATE;
const ROW_HEIGHT = 64;
const MIN_SCALE = 15; // like the PC live EEG window: it does not zoom in below ±15
const SECONDS_FOR_VERDICT = 20;
const INTERRUPTED_MS = 2000;
const MAX_EVENTS = 50;
const LOCALE = LANG === "it" ? "it-IT" : "en-GB";

const $ = (id) => document.getElementById(id);
const fmt = (n, digits = 0) =>
  n.toLocaleString(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const duration = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const PLOT_TEXT = {
  filtered: tr("Last 4 seconds, filtered 1-40 Hz and without the 50 Hz hum. Every row has its own scale (± counts on the left).",
    "Ultimi 4 secondi, filtrati 1-40 Hz e senza il ronzio a 50 Hz. Ogni riga ha la sua scala (± conteggi a sinistra)."),
  raw: tr("Last 4 seconds without filters, centred on the mean of every channel. Every row has its own scale (± counts on the left).",
    "Ultimi 4 secondi senza filtri, centrati sulla media di ogni canale. Ogni riga ha la sua scala (± conteggi a sinistra)."),
};
const WAIT_TEXT = tr("Connect the board: the verdict comes after 20 seconds.",
  "Collega la scheda: il giudizio arriva dopo 20 secondi.");

let connection = null;
let receiver = null;
let traces = null;
let numbersTimer = null;
let screenLock = null;
let interrupted = false;
let lastGap = null;
let connectionStart = 0;

// ---------- events ----------

function addEvent(text) {
  const list = $("events");
  list.querySelector(".empty")?.remove();
  const li = document.createElement("li");
  const time = document.createElement("span");
  time.className = "time";
  time.textContent = new Date().toLocaleTimeString(LOCALE);
  const t = document.createElement("span");
  t.textContent = text;
  li.append(time, t);
  list.prepend(li);
  while (list.children.length > MAX_EVENTS) list.lastChild.remove();
  return t;
}

function markGap({ lost, time }) {
  // Nearby gaps (within 2 s) go on the same row, so the list does not fill up.
  if (lastGap && time - lastGap.time < 2000) {
    lastGap.lost += lost;
    lastGap.gaps += 1;
    lastGap.time = time;
  } else {
    lastGap = { lost, gaps: 1, time, element: addEvent("") };
  }
  const g = lastGap;
  const ms = fmt((g.lost / SAMPLE_RATE) * 1000);
  g.element.textContent = g.gaps === 1
    ? tr(`Lost ${fmt(g.lost)} samples (${ms} ms)`, `Persi ${fmt(g.lost)} campioni (${ms} ms)`)
    : tr(`Lost ${fmt(g.lost)} samples in ${g.gaps} gaps (${ms} ms)`,
      `Persi ${fmt(g.lost)} campioni in ${g.gaps} buchi (${ms} ms)`);
}

// ---------- status and buttons ----------

function writeStatus(text, kind = "") {
  const el = $("status");
  el.textContent = text;
  el.className = `status ${kind}`;
}

function showButtons(connected) {
  $("connect").hidden = connected;
  $("simulator").hidden = connected;
  $("disconnect").hidden = !connected;
}

function enableStart(yes) {
  $("connect").disabled = !yes || !availableConnection();
  $("simulator").disabled = !yes;
}

// ---------- plot traces ----------

function makeTraces(n) {
  const full = () => new Float32Array(LENGTH).fill(NaN);
  return {
    n,
    filtered: Array.from({ length: n }, full),
    raw: Array.from({ length: n }, full),
    filters: Array.from({ length: n }, () => new EEGFilter(SAMPLE_RATE)),
    pos: 0,
    lastIndex: null,
  };
}

function addToTraces(block) {
  const n = block.values.length;
  if (!traces || traces.n !== n) traces = makeTraces(n);
  for (let i = 0; i < block.indices.length; i++) {
    const index = block.indices[i];
    if (traces.lastIndex !== null) {
      // lost samples: a gap in the line, so the time stays right
      const gap = Math.min(index - traces.lastIndex - 1, LENGTH);
      for (let k = 0; k < gap; k++) {
        for (let c = 0; c < n; c++) traces.raw[c][traces.pos] = traces.filtered[c][traces.pos] = NaN;
        traces.pos = (traces.pos + 1) % LENGTH;
      }
    }
    for (let c = 0; c < n; c++) {
      const v = block.values[c][i];
      traces.raw[c][traces.pos] = v;
      traces.filtered[c][traces.pos] = traces.filters[c].step(v);
    }
    traces.pos = (traces.pos + 1) % LENGTH;
    traces.lastIndex = index;
  }
}

function draw() {
  if (connection) requestAnimationFrame(draw);
  if (!traces) return;
  const canvas = $("plot");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = ROW_HEIGHT * traces.n;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = `${h}px`;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const raw = $("raw").checked;
  const left = 56; // room for the labels
  const width = w - left - 2;
  ctx.font = "12px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textBaseline = "middle";

  for (let c = 0; c < traces.n; c++) {
    const data = raw ? traces.raw[c] : traces.filtered[c];
    const y0 = c * ROW_HEIGHT;
    const centre = y0 + ROW_HEIGHT / 2;

    let sum = 0;
    let count = 0;
    for (const v of data) if (!Number.isNaN(v)) { sum += v; count++; }
    const mean = raw && count ? sum / count : 0;
    let max = 0;
    for (const v of data) if (!Number.isNaN(v)) max = Math.max(max, Math.abs(v - mean));
    const scale = Math.max(MIN_SCALE, max * 1.1);
    const k = (ROW_HEIGHT / 2 - 4) / scale;

    if (c < traces.n - 1) {
      ctx.strokeStyle = color("--grid");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y0 + ROW_HEIGHT - 0.5);
      ctx.lineTo(w, y0 + ROW_HEIGHT - 0.5);
      ctx.stroke();
    }
    ctx.fillStyle = color("--text");
    ctx.fillText(`CH${c + 1}`, 0, centre - 9);
    ctx.fillStyle = color("--text-2");
    ctx.fillText(`±${fmt(scale)}`, 0, centre + 9);

    ctx.strokeStyle = color("--s1");
    ctx.lineWidth = 1.25;
    ctx.lineJoin = "round";
    ctx.beginPath();
    let pen = false;
    for (let j = 0; j < LENGTH; j++) {
      const v = data[(traces.pos + j) % LENGTH];
      if (Number.isNaN(v)) { pen = false; continue; }
      const x = left + (j / (LENGTH - 1)) * width;
      const y = centre - (v - mean) * k;
      if (pen) ctx.lineTo(x, y);
      else { ctx.moveTo(x, y); pen = true; }
    }
    ctx.stroke();
  }
}

// ---------- numbers and verdict ----------

function writeVerdict(kind, text) {
  const icons = { good: "✓", warning: "!", critical: "✕", waiting: "…" };
  $("outcome").className = `outcome ${kind}`;
  $("outcome").querySelector(".icon").textContent = icons[kind];
  $("outcome-text").textContent = text;
}

function judge(s) {
  if (interrupted) {
    writeVerdict(
      "critical",
      s.samples
        ? tr("The data stopped: check that the board is on and close, then connect it again.",
          "I dati si sono fermati: controlla che la scheda sia accesa e vicina, poi ricollegala.")
        : tr("No data arrives: switch the board off and on again, then connect it again (it happens after a firmware change).",
          "Non arriva nessun dato: spegni e riaccendi la scheda, poi ricollegala (succede dopo un cambio di firmware).")
    );
    return;
  }
  if (s.seconds < SECONDS_FOR_VERDICT) {
    const left = Math.ceil(SECONDS_FOR_VERDICT - s.seconds);
    writeVerdict("waiting", tr(`Verdict in ${left} seconds…`, `Giudizio tra ${left} secondi…`));
    return;
  }
  const f = s.rate ?? 0;
  const p = s.lostPercent;
  const rate = tr(`${fmt(f)} samples/s`, `${fmt(f)} campioni/s`);
  if (p >= 1) {
    writeVerdict("critical", tr(
      `Unstable connection: ${fmt(p, 1)}% of the samples lost. Move the device closer to the board and remove the obstacles (the body too).`,
      `Collegamento instabile: perso il ${fmt(p, 1)}% dei campioni. Avvicina il dispositivo alla scheda e togli gli ostacoli (anche il corpo).`));
  } else if (s.odd > 0) {
    writeVerdict("warning", tr(
      `Packets with an odd length are arriving (${fmt(s.odd)}): maybe the board does not have the Chords BLE firmware.`,
      `Arrivano pacchetti di lunghezza strana (${fmt(s.odd)}): forse la scheda non ha il firmware Chords BLE.`));
  } else if (f < 490 || f > 510) {
    writeVerdict("warning", tr(`${rate} are arriving instead of about 500.`, `Arrivano ${rate} invece di circa 500.`));
  } else if (p >= 0.1) {
    writeVerdict("warning", tr(
      `Some losses: ${fmt(s.lost)} samples (${fmt(p, 2)}%), at ${rate}. Fine for watching, less so for precise measurements.`,
      `Qualche perdita: ${fmt(s.lost)} campioni (${fmt(p, 2)}%), a ${rate}. Va bene per guardare, meno per misure precise.`));
  } else if (s.lost > 0) {
    writeVerdict("good", tr(`Bluetooth fine: ${rate} and only ${fmt(s.lost)} samples lost (${fmt(p, 2)}%).`,
      `Bluetooth a posto: ${rate} e solo ${fmt(s.lost)} campioni persi (${fmt(p, 2)}%).`));
  } else {
    writeVerdict("good", tr(`Bluetooth fine: ${rate} and no sample lost.`, `Bluetooth a posto: ${rate} e nessun campione perso.`));
  }
}

function updateNumbers() {
  if (!receiver) return;
  const now = performance.now();
  const s = receiver.status(now);
  const stopped = s.msSinceLast === null ? now - connectionStart > 5000 : s.msSinceLast > INTERRUPTED_MS;

  if (stopped && !interrupted) {
    interrupted = true;
    addEvent(s.samples
      ? tr("Data interrupted: nothing has arrived for more than 2 seconds",
        "Dati interrotti: non arriva niente da più di 2 secondi")
      : tr("Connected, but no data arrives from the board", "Collegato, ma dalla scheda non arriva nessun dato"));
  } else if (!stopped && interrupted) {
    interrupted = false;
    addEvent(tr("The data started again", "I dati sono ripartiti"));
  }

  $("v-rate").textContent = interrupted ? "0" : s.rate == null ? "…" : fmt(s.rate);
  $("v-lost").textContent = s.samples ? fmt(s.lost) : "–";
  $("n-lost").textContent = s.samples
    ? tr(`${fmt(s.lostPercent, 2)}% of the total`, `${fmt(s.lostPercent, 2)}% del totale`)
    : tr("from the counter jumps", "dai salti del contatore");
  $("v-time").textContent = s.samples ? duration(s.seconds) : "–";
  $("n-time").textContent = s.samples
    ? tr(`${fmt(s.packets)} packets`, `${fmt(s.packets)} pacchetti`)
      + (s.odd ? tr(`, ${fmt(s.odd)} odd`, `, ${fmt(s.odd)} strani`) : "")
    : " ";
  const n = s.nChannels ?? channelsFromName(connection?.name);
  $("n-board").textContent = n ? tr(`${n} channels`, `${n} canali`) : " ";

  if (interrupted) {
    writeStatus(`${connection.name}: ` + (s.samples ? tr("data interrupted", "dati interrotti") : tr("no data", "nessun dato")),
      "critical");
  } else if (s.samples) {
    writeStatus(tr(`Connected to ${connection.name}: data arriving`, `Collegato a ${connection.name}: dati in arrivo`), "good");
  }
  if (s.samples || interrupted) judge(s);
}

// ---------- connection ----------

async function start(newConnection) {
  connection = newConnection;
  receiver = new Receiver();
  traces = null;
  interrupted = false;
  lastGap = null;
  enableStart(false);
  writeVerdict("waiting", tr("Waiting for the first data…", "Aspetto i primi dati…"));

  receiver.onBlock = addToTraces;
  receiver.onGap = markGap;
  newConnection.onPacket = (bytes, time) => receiver.packet(bytes, time);
  newConnection.onStatus = (text) => writeStatus(text);
  newConnection.onDisconnected = (reason) => end(reason);

  try {
    await newConnection.connect();
  } catch (e) {
    connection = null;
    receiver = null;
    enableStart(true);
    if (e.name === "NotFoundError") writeStatus(tr("No board chosen.", "Nessuna scheda scelta."));
    else {
      const text = tr(`Connection failed: ${e.message}`, `Collegamento non riuscito: ${e.message}`);
      writeStatus(text, "critical");
      addEvent(text);
    }
    writeVerdict("waiting", WAIT_TEXT);
    return;
  }

  $("v-board").textContent = newConnection.name;
  addEvent(tr(`Connected to ${newConnection.name}`, `Collegato a ${newConnection.name}`));
  connectionStart = performance.now();
  showButtons(true);
  numbersTimer = setInterval(updateNumbers, 500);
  requestAnimationFrame(draw);
  try {
    screenLock = await navigator.wakeLock?.request("screen");
  } catch {
    screenLock = null; // not available: never mind
  }
}

function end(reason) {
  if (!connection) return;
  updateNumbers();
  clearInterval(numbersTimer);
  screenLock?.release().catch(() => {});
  screenLock = null;
  connection = null;
  showButtons(false);
  enableStart(true);
  if (reason) {
    writeStatus(reason, "critical");
    addEvent(reason);
  } else {
    writeStatus(tr("Disconnected.", "Scollegato."));
    addEvent(tr("Disconnected", "Scollegato"));
  }
}

// ---------- page start ----------

function preparePage() {
  translatePage();
  $("plot-explain").textContent = PLOT_TEXT.filtered;
  const note = $("bluetooth-note");
  const inApp = IPhoneConnection.available(); // in the iPhone app Bluetooth is handled by Swift
  if (!inApp && !window.isSecureContext) {
    note.textContent = tr("Bluetooth works only if the page is opened from http://127.0.0.1 or from an https address.",
      "Il Bluetooth funziona solo se la pagina è aperta da http://127.0.0.1 o da un indirizzo https.");
    note.hidden = false;
  } else if (!availableConnection()) {
    note.textContent = tr("This browser has no Bluetooth: use Chrome or Edge on the PC (or the iPhone app). The simulator works anyway.",
      "Questo browser non ha il Bluetooth: usa Chrome o Edge sul PC (o l'app iPhone). Il simulatore funziona lo stesso.");
    note.hidden = false;
  }
  enableStart(true);

  $("connect").addEventListener("click", () => {
    const c = availableConnection();
    if (c) start(c);
  });
  // ?losses=0.02 → the simulator loses 2% of the packets (to test the count of the lost ones)
  const losses = Number(new URLSearchParams(location.search).get("losses")) || 0;
  $("simulator").addEventListener("click", () => start(new Simulator({ losses })));
  $("disconnect").addEventListener("click", () => connection?.disconnect());
  $("raw").addEventListener("change", () => {
    $("plot-explain").textContent = $("raw").checked ? PLOT_TEXT.raw : PLOT_TEXT.filtered;
  });
  window.addEventListener("pagehide", () => connection?.disconnect());
}

preparePage();
