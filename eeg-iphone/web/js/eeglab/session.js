// The part of eeg-lab/eeglab/session.py: every experiment has its own folder with all the data, with
// the same files and the same format as the PC, so the iPhone sessions can be copied to the PC
// (in data/sessioni) and analysed again with reanalyse.py.
//   sessioni/<date_time_kind>/dati_grezzi.csv  lsl_time, tempo_s, ch1..ch6 (written while recording)
//                            /eventi.csv        lsl_time, tempo_s, evento, dettagli
//                            /info.json, risultati.json, report.html, other CSV files
//   sessioni/indice.csv                         one row per session
// The file and folder names, the JSON keys and the CSV columns are part of the data format (see
// docs/data-format.md): they stay as on the PC.
// In the iPhone app the folder is the Documents one (Files app › On My iPhone › EEG Lab › sessioni).

import * as files from "../chords/files.js";
import { clock } from "./stream.js";
import { tr } from "../lang.js";

export const VERSION = "iphone-0.1";
export const UNIT = tr("raw ADC counts (not microvolts)", "conteggi ADC grezzi (non microvolt)");
const WRITE_EVERY_MS = 1000;
const LINE_END = "\r\n"; // Python's csv.writer

/** A CSV cell like Python's csv.writer (quotes only when needed). */
export function cell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvRow = (values) => values.map(cell).join(",") + LINE_END;

/** numpy's %.6g for the counts (integers or nearly). */
function g6(v) {
  if (Number.isInteger(v) && Math.abs(v) < 1e6) return String(v);
  return String(Number(v.toPrecision(6)));
}

const two = (n) => String(n).padStart(2, "0");
const localIso = (d) =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;

export class Session {
  /**
   * @param {object} o  kind, title, montage (forJson), channels (indices 0-5), stream (or null), parameters
   */
  constructor({ kind, title, montage, channels, stream = null, parameters = {} }) {
    this.startDate = new Date();
    const d = this.startDate;
    this.folderName = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_` +
      `${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}_${kind}`;
    this.folder = `sessioni/${this.folderName}`;
    this.kind = kind;
    this.title = title;
    this.stream = stream;
    this.t0 = null;
    this.events = []; // [time, name, details]
    this._T = [];
    this._X = [];
    this._dataText = "";
    this._eventsText = "";
    this._writing = Promise.resolve();
    this._timer = null;
    this._recording = false;
    this._closed = false;
    this._receive = (T, X) => this.receive(T, X);
    this.info = {
      esperimento: kind,
      titolo: title,
      inizio: localIso(d),
      fine: null,
      durata_s: null,
      completata: false,
      montaggio: montage,
      canali_usati: channels.map((c) => c + 1),
      unita: UNIT,
      flusso: stream ? stream.infoDict() : null,
      con_eeg: !!stream,
      parametri: parameters,
      software: { eeg_lab: VERSION, browser: typeof navigator !== "undefined" ? navigator.userAgent : "" },
      file: {
        "dati_grezzi.csv": tr("All samples: lsl_time (phone clock, s), tempo_s (from the start of the recording), ch1..ch6 (ADC counts)",
          "Tutti i campioni: lsl_time (orologio del telefono, s), tempo_s (da inizio registrazione), ch1..ch6 (conteggi ADC)"),
        "eventi.csv": tr("Events with their time (same clock as the data)", "Eventi con il loro tempo (stesso orologio dei dati)"),
        "info.json": tr("This file: description of the session", "Questo file: descrizione della sessione"),
        "risultati.json": tr("Numbers computed by the analysis", "Numeri calcolati dall'analisi"),
        "report.html": tr("Readable summary with charts (open it in the browser)", "Riassunto leggibile con grafici (aprilo con il browser)"),
      },
    };
  }

  path(name) {
    return `${this.folder}/${name}`;
  }

  /** Where the files are, in words. */
  where() {
    return files.inApp()
      ? tr(`Files app › On My iPhone › EEG Lab › sessioni › ${this.folderName}`,
        `app File › Sul mio iPhone › EEG Lab › sessioni › ${this.folderName}`)
      : tr(`browser storage (sessioni/${this.folderName})`, `memoria del browser (sessioni/${this.folderName})`);
  }

  _queue(job) {
    this._writing = this._writing.then(job).catch((e) => console.error("Saving:", e));
    return this._writing;
  }

  // ------------------------------------------------------------------ recording

  /** Opens the files and starts writing everything that arrives. */
  async start() {
    this.t0 = clock();
    await this.saveInfo();
    await files.create(this.path("eventi.csv"), csvRow(["lsl_time", "tempo_s", "evento", "dettagli"]));
    if (this.stream) {
      const n = this.stream.nChannels;
      const titles = ["lsl_time", "tempo_s", ...Array.from({ length: n }, (_, i) => `ch${i + 1}`)];
      await files.create(this.path("dati_grezzi.csv"), titles.join(",") + "\n");
      this._recording = true;
      this.stream.addListener(this._receive);
    } else {
      delete this.info.file["dati_grezzi.csv"];
    }
    this._timer = setInterval(() => this._flush(), WRITE_EVERY_MS);
    this.event("inizio_registrazione");
  }

  receive(T, X) {
    if (!this._recording) return;
    this._T.push(T);
    this._X.push(X);
    let text = "";
    for (let i = 0; i < T.length; i++) {
      text += `${T[i].toFixed(5)},${(T[i] - this.t0).toFixed(4)}`;
      for (let c = 0; c < X.length; c++) text += "," + g6(X[c][i]);
      text += "\n";
    }
    this._dataText += text;
  }

  _flush() {
    const data = this._dataText;
    const events = this._eventsText;
    this._dataText = "";
    this._eventsText = "";
    return this._queue(async () => {
      if (data) await files.append(this.path("dati_grezzi.csv"), data);
      if (events) await files.append(this.path("eventi.csv"), events);
    });
  }

  /** Records an event (on disk within a second). The event names are part of the data format. */
  event(name, details = "", t = null) {
    if (t === null) t = clock();
    this.events.push([t, name, details]);
    if (this.t0 !== null && !this._closed) {
      this._eventsText += csvRow([t.toFixed(5), (t - this.t0).toFixed(4), name, details]);
    }
    return t;
  }

  eventsNamed(prefix) {
    return this.events.filter(([, n]) => n.startsWith(prefix));
  }

  /** All the recorded data: {T: Float64Array, X: [channel] → Float64Array}. */
  data() {
    const total = this._T.reduce((s, a) => s + a.length, 0);
    const nChannels = this.stream ? this.stream.nChannels : 1;
    const T = new Float64Array(total);
    const X = Array.from({ length: nChannels }, () => new Float64Array(total));
    let k = 0;
    for (let b = 0; b < this._T.length; b++) {
      T.set(this._T[b], k);
      for (let c = 0; c < nChannels; c++) X[c].set(this._X[b][c], k);
      k += this._T[b].length;
    }
    return { T, X };
  }

  // ------------------------------------------------------------------ other files

  saveInfo() {
    return this.saveJson("info.json", this.info);
  }

  saveJson(name, data) {
    const text = JSON.stringify(data, (k, v) => (typeof v === "number" && !Number.isFinite(v) ? null : v), 2);
    return this._queue(() => files.write(this.path(name), text));
  }

  saveCsv(name, header, rows, description = null) {
    const text = csvRow(header) + rows.map(csvRow).join("");
    if (description) this.info.file[name] = description;
    return this._queue(() => files.write(this.path(name), text));
  }

  saveText(name, text, description = null) {
    if (description) this.info.file[name] = description;
    return this._queue(() => files.write(this.path(name), text));
  }

  // ------------------------------------------------------------------ closing

  /** Stops receiving data and closes dati_grezzi.csv (the events stay open). */
  async stopRecording() {
    if (!this._recording) return;
    this._recording = false;
    this.stream?.removeListener(this._receive);
    await this._flush();
    await this._queue(() => files.close(this.path("dati_grezzi.csv")));
  }

  /** Closes the files, completes info.json and updates the index of the sessions. */
  async close(completed, results = null, indexSummary = "") {
    if (this._closed) return;
    await this.stopRecording();
    clearInterval(this._timer);
    await this._flush();
    this._closed = true;
    await this._queue(() => files.close(this.path("eventi.csv")));
    const end = new Date();
    const { T } = this.data();
    this.info.fine = localIso(end);
    this.info.durata_s = Math.round((end - this.startDate) / 100) / 10;
    this.info.completata = !!completed;
    this.info.campioni_registrati = T.length;
    if (T.length > 1 && this.stream) {
      this.info.freq_media_registrata = Math.round((T.length / Math.max(T[T.length - 1] - T[0], 1e-9)) * 100) / 100;
    }
    if (results !== null) this.saveJson("risultati.json", results);
    this.saveInfo();
    const d = this.startDate;
    // the index columns and the "sì"/"no" values are part of the data format (indice.csv on the PC)
    const row = csvRow([
      `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, `${two(d.getHours())}:${two(d.getMinutes())}`,
      this.title, Math.round((this.info.durata_s || 0) / 6) / 10, completed ? "sì" : "no", indexSummary, this.folderName,
    ]);
    const header = "﻿" + csvRow(["data", "ora", "esperimento", "durata_min", "completata", "risultato", "cartella"]);
    await this._queue(() => files.appendTo("sessioni/indice.csv", row, header));
  }
}

/**
 * rest.previous_sessions: results of the completed sessions of the same kind, read from the index
 * (sessioni/indice.csv) and from their info.json and risultati.json. Sorted from the oldest.
 */
export async function previousSessions(kind, excluded = null) {
  let text;
  try {
    text = await files.read("sessioni/indice.csv");
  } catch {
    return [];
  }
  const folders = [...new Set(text.replace(/^﻿/, "").split(/\r?\n/).slice(1)
    .map((row) => row.split(",").at(-1)?.trim())
    .filter((c) => c && c.endsWith(`_${kind}`) && c !== excluded))].sort();
  const result = [];
  for (const c of folders) {
    try {
      const info = JSON.parse(await files.read(`sessioni/${c}/info.json`));
      const results = JSON.parse(await files.read(`sessioni/${c}/risultati.json`));
      if (info.completata) result.push({ folder: c, start: info.inizio ?? "", info, results });
    } catch {
      // session without results: skipped
    }
  }
  return result;
}
