// The data "hub": it does the job of chordspy/connection.py.
// It receives the packets from the board (Bluetooth or simulator), decodes them with the Receiver and sends
// every sample to all the open apps (each has its own Inlet, like the LSL stream on the PC) and,
// while recording, to the CSV file (same format as "Start Recording").

import { Receiver, channelsFromName } from "../board.js";
import { Inlet, CsvRecorder } from "./logic.js";
import * as files from "./files.js";

const WRITE_EVERY_MS = 1000;

export class Hub {
  constructor() {
    this.connection = null;
    this.receiver = null;
    this.active = false; // data arriving (= "stream_active" in Chords)
    this.nChannels = 6;
    this.inlets = new Set();
    this.listeners = new Set(); // "My EEG Lab" tiles: they receive whole blocks (with the indices)
    this.recording = null; // { name, recorder, timer }
    this.onDisconnected = () => {}; // (reason, recordingInterrupted)
    this.onStatus = () => {};
  }

  async connect(connection) {
    this.connection = connection;
    this.receiver = new Receiver();
    this.receiver.onBlock = (b) => this._block(b);
    connection.onPacket = (bytes, time) => this.receiver.packet(bytes, time);
    connection.onStatus = (text) => this.onStatus(text);
    connection.onDisconnected = (reason) => this._end(reason);
    try {
      await connection.connect();
    } catch (e) {
      this.connection = null;
      this.receiver = null;
      throw e;
    }
    const n = channelsFromName(connection.name);
    if (n) {
      this.nChannels = n;
      this.receiver.initialChannels = this.receiver.nChannels = n;
    }
    this.active = true;
  }

  async disconnect() {
    if (!this.connection) return;
    const c = this.connection;
    await this.stopRecording();
    await c.disconnect();
    this._end(null);
  }

  _end(reason) {
    if (!this.connection) return;
    this.connection = null;
    this.active = false;
    const interrupted = !!this.recording;
    if (interrupted) this.stopRecording();
    this.onDisconnected(reason, interrupted);
  }

  _block(block) {
    const { values } = block;
    this.nChannels = values.length;
    for (const listen of this.listeners) {
      try {
        listen(block);
      } catch (e) {
        console.error(e);
      }
    }
    const n = values[0].length;
    for (let i = 0; i < n; i++) {
      const sample = new Array(values.length);
      for (let c = 0; c < values.length; c++) sample[c] = values[c][i];
      for (const inlet of this.inlets) inlet.push(sample);
      this.recording?.recorder.sample(sample);
    }
  }

  /** A new Inlet for an app (like pylsl.StreamInlet): it receives the samples from now on. */
  newInlet() {
    const inlet = new Inlet();
    this.inlets.add(inlet);
    return inlet;
  }

  closeInlet(inlet) {
    this.inlets.delete(inlet);
  }

  /** For the "My EEG Lab" tiles: fn({indices, values, time, lost}) at every block of the board. */
  addListener(fn) {
    this.listeners.add(fn);
  }

  removeListener(fn) {
    this.listeners.delete(fn);
  }

  // ---------- CSV recording (connection.py: start_csv_recording / log_to_csv / stop_csv_recording)

  async startRecording(name) {
    if (this.recording) return false;
    if (!name) name = `ChordsPy_${timestamp()}`;
    if (!name.endsWith(".csv")) name += ".csv";
    const recorder = new CsvRecorder(this.nChannels);
    await files.create(name, recorder.drain()); // the header row
    const rec = { name, recorder, writing: Promise.resolve() };
    rec.timer = setInterval(() => this._write(rec), WRITE_EVERY_MS);
    this.recording = rec;
    return true;
  }

  _write(rec) {
    const chunk = rec.recorder.drain();
    if (chunk) rec.writing = rec.writing.then(() => files.append(rec.name, chunk));
    return rec.writing;
  }

  /** Stops the recording and returns {name, where, rows} (null if nothing was being recorded). */
  async stopRecording() {
    const rec = this.recording;
    if (!rec) return null;
    this.recording = null;
    clearInterval(rec.timer);
    await this._write(rec);
    const where = await files.close(rec.name);
    return { name: rec.name, where, rows: rec.recorder.counter };
  }
}

/** Like getTimestamp() in script.js: YYYYMMDD_hhmmss. */
export function timestamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
