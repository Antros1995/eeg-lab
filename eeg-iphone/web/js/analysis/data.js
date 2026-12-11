// Analysis section: reading the saved sessions (sessioni/indice.csv and the session folders).
//
// In the app the files are in the app folder (Files app › EEG Lab › sessioni). In the PC browser,
// with tools/web_server.py, the sessions of the PC tiles are visible too (the PC data folder).
// The meditations become a "normalised session" (see load()) used by calculations.js.
// File names, CSV columns and JSON keys are Italian: they are the data format shared with the PC.

import * as files from "../chords/files.js";
import { analyseMeditation } from "../eeglab/measures.js";
import { tr } from "../lang.js";

/** A CSV row with quotes (like csvRow of session.js). */
export function splitCsv(row) {
  const out = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (quoted) {
      if (c === '"' && row[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(field);
      field = "";
    } else field += c;
  }
  out.push(field);
  return out;
}

/** CSV text → {columns, rows} (rows = arrays of strings). Removes BOM and \r. */
export function readCsv(text) {
  const rows = text.replace(/^﻿/, "").split(/\r?\n/).filter((r) => r.trim() !== "");
  if (!rows.length) return { columns: [], rows: [] };
  return { columns: splitCsv(rows[0]).map((c) => c.trim()), rows: rows.slice(1).map(splitCsv) };
}

/** The name of every kind of session in the interface language (the index keeps the name in the language of
 * the moment of the recording; this way the journal always speaks the current language). */
const KIND_TITLES = {
  controllo_segnale: tr("Signal check", "Controllo segnale"),
  test_fascia: tr("Headband test", "Test della fascia"),
  meditazione: tr("Meditation", "Meditazione"),
  led_alfa: tr("Virtual LED (alpha)", "LED virtuale (alfa)"),
  led_ssvep: tr("Virtual LED (flashing light)", "LED virtuale (luce lampeggiante)"),
  go_nogo: "Go/NoGo",
  oddball_p300: "Oddball (P300)",
  occhi_aperti_chiusi: tr("Eyes open / closed", "Occhi aperti / chiusi"),
  riposo: tr("Rest 5 minutes", "Riposo 5 minuti"),
};

/** The kind from the folder "YYYY-MM-DD_HH-MM-SS_kind". */
export const kindOf = (folder) => folder.slice(20);

/** The date from the folder (local time). */
export function dateOf(folder) {
  const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})/.exec(folder);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

/**
 * All the sessions of the index, most recent first: [{folder, kind, date, title, duration_min, completed, result}].
 * In the browser it merges the index served by the PC and the one of the sessions made in this page.
 */
export async function listSessions() {
  const texts = await files.readAll("sessioni/indice.csv");
  const seen = new Map();
  for (const text of texts) {
    const { columns, rows } = readCsv(text);
    const ic = columns.indexOf("cartella");
    for (const r of rows) {
      const folder = (ic >= 0 ? r[ic] : r[r.length - 1])?.trim();
      if (!folder || !dateOf(folder)) continue;
      const v = Object.fromEntries(columns.map((c, i) => [c, r[i]]));
      seen.set(folder, {
        folder,
        kind: kindOf(folder),
        date: dateOf(folder),
        title: KIND_TITLES[kindOf(folder)] || v.esperimento || kindOf(folder),
        duration_min: Number(String(v.durata_min ?? "").replace(",", ".")) || null,
        completed: v.completata === "sì",
        result: v.risultato ?? "",
      });
    }
  }
  return [...seen.values()].sort((a, b) => b.date - a.date);
}

const cache = new Map();

async function readJson(folder, name) {
  try {
    return JSON.parse(await files.read(`sessioni/${folder}/${name}`));
  } catch {
    return null;
  }
}

async function readTable(folder, name) {
  try {
    return readCsv(await files.read(`sessioni/${folder}/${name}`));
  } catch {
    return null;
  }
}

const column = (table, name) => {
  const i = table.columns.indexOf(name);
  return i < 0 ? null : table.rows.map((r) => Number(r[i]));
};

/** The analysed signal, with a readable name and a key that does not depend on the language. */
function signalOf(info, results) {
  const s = results?.segnale_analizzato;
  if (s?.nome) {
    const channels = s.canali ?? null;
    return { name: s.nome, channels, origin: "iPhone", key: channels ? `iPhone:${channels.join("-")}` : `iPhone:${s.nome}` };
  }
  const m = info?.montaggio;
  const channel = m?.canale_usato ?? info?.canali_usati?.[0] ?? 1;
  return { name: tr(`${m?.nome ?? "Channel"} (PC, channel ${channel})`, `${m?.nome ?? "Canale"} (PC, canale ${channel})`),
    channels: [channel - 1], origin: "PC", key: `PC:${m?.id ?? m?.nome ?? ""}:${channel}` };
}

/** If the band series or the muscle index are missing (old PC sessions) the analysis is redone from the raw data. */
async function recompute(folder, channels, start, end, distractions) {
  const text = await files.read(`sessioni/${folder}/dati_grezzi.csv`);
  const rows = text.replace(/^﻿/, "").split(/\r?\n/);
  const titles = rows[0].split(",");
  const it = titles.indexOf("tempo_s");
  const ia = titles.indexOf(`ch${channels[0] + 1}`);
  const ib = channels.length > 1 ? titles.indexOf(`ch${channels[1] + 1}`) : -1;
  const T = new Float64Array(rows.length);
  const x = new Float64Array(rows.length);
  let n = 0;
  for (let k = 1; k < rows.length; k++) {
    const r = rows[k];
    if (!r) continue;
    const c = r.split(",");
    T[n] = +c[it];
    x[n] = ib >= 0 ? c[ia] - c[ib] : +c[ia];
    n++;
  }
  return analyseMeditation({ T: T.subarray(0, n), x: x.subarray(0, n), start, end, distractions });
}

/** Band series with the data-format column names → series with English keys. */
const englishSeries = (t, get) => ({ t, delta: get("delta"), theta: get("theta"), alpha: get("alfa"), beta: get("beta"),
  muscles: get("muscoli") });

/**
 * A meditation, normalised for the calculations:
 * {folder, date, origin, signal, signalKey, channels, eyes ("chiusi" | "aperti"), chosen_duration_min, completed,
 *  duration_s, series: {t (minutes from the start of the meditation), delta, theta, alpha, beta, muscles},
 *  quality (per window: verde/giallo/rosso), distractions (minutes), selfReport, peak_hz, recomputed}
 */
export async function load(folder) {
  if (cache.has(folder)) return cache.get(folder);
  const [info, results, events] = await Promise.all([
    readJson(folder, "info.json"), readJson(folder, "risultati.json"), readTable(folder, "eventi.csv"),
  ]);
  if (!info || !events) throw new Error(tr("Incomplete session: info.json or eventi.csv is missing.", "Sessione incompleta: mancano info.json o eventi.csv."));
  const ie = events.columns.indexOf("evento");
  const itE = events.columns.indexOf("tempo_s");
  const ev = events.rows.map((r) => ({ name: r[ie], t: Number(r[itE]), details: r[ie + 1] ?? "" }));
  const start = ev.find((e) => e.name === "inizio_meditazione")?.t;
  if (start === undefined) throw new Error(tr("The meditation did not start.", "La meditazione non è iniziata."));
  const endEvent = ev.find((e) => e.t > start && ["fine_meditazione", "sessione_interrotta", "dati_interrotti"].includes(e.name));
  const distractionsS = ev.filter((e) => e.name === "distrazione" && e.t >= start).map((e) => e.t);
  const sig = signalOf(info, results);

  let series = null;
  let minuteQuality = null;
  let peak = results?.ritmo_dominante_hz ?? null;
  let duration = results?.durata_s ?? null;
  let recomputed = false;
  const table = await readTable(folder, "serie_bande.csv");
  if (table && column(table, "muscoli")) {
    const t = column(table, "tempo_s").map((v) => (v - start) / 60);
    series = englishSeries(t, (name) => column(table, name));
    const min = await readTable(folder, "minuti.csv");
    if (min) {
      const im = min.columns.indexOf("minuto");
      const iq = min.columns.indexOf("qualita");
      if (im >= 0 && iq >= 0) minuteQuality = new Map(min.rows.map((r) => [Number(r[im]), r[iq]]));
    }
  } else {
    const end = endEvent?.t ?? start + (duration ?? 0);
    const d = await recompute(folder, sig.channels ?? [0], start, end, distractionsS);
    series = englishSeries(d.series_minutes, (name) => d.series[name]);
    minuteQuality = new Map(d.minutes.map((r) => [r.minuto, r.qualita]));
    peak ??= d.peak_hz;
    duration ??= d.duration_s;
    recomputed = true;
  }
  if (!duration) duration = endEvent ? endEvent.t - start : (series.t[series.t.length - 1] ?? 0) * 60 + 5;
  const quality = series.t.map((m) => minuteQuality?.get(Math.floor(m) + 1) ?? null);
  const s = {
    folder,
    date: dateOf(folder),
    origin: sig.origin,
    signal: sig.name,
    signalKey: sig.key,
    channels: sig.channels,
    eyes: info.parametri?.occhi ?? "chiusi",
    chosen_duration_min: info.parametri?.durata_min ?? null,
    completed: !!info.completata,
    duration_s: duration,
    series,
    quality,
    distractions: distractionsS.map((t) => (t - start) / 60),
    selfReport: info.autovalutazione ?? results?.autovalutazione ?? null,
    peak_hz: peak,
    recomputed,
  };
  cache.set(folder, s);
  return s;
}

/** All the readable meditations, from the oldest. Those that cannot be read end up in `errors`. */
export async function loadMeditations(list = null) {
  const all = (list ?? (await listSessions())).filter((r) => r.kind === "meditazione");
  const sessions = [];
  const errors = [];
  for (const r of all) {
    try {
      const s = await load(r.folder);
      if (s.series.t.length >= 3) sessions.push(s);
      else errors.push({ folder: r.folder, reason: tr("meditation too short", "meditazione troppo breve") });
    } catch (e) {
      errors.push({ folder: r.folder, reason: e.message });
    }
  }
  sessions.sort((a, b) => a.date - b.date);
  return { sessions, errors };
}

/** The report already saved of a session (report.html), or null. */
export async function reportOf(folder) {
  try {
    return await files.read(`sessioni/${folder}/report.html`);
  } catch {
    return null;
  }
}
