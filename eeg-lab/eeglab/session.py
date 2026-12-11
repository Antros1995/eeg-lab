"""Saving a session: every experiment gets its own folder with all its data.

Folder contents (e.g. data/sessioni/2026-12-01_15-30-12_occhi). File names and fields are part of the
data format, see docs/data-format.md:
- dati_grezzi.csv   every sample received (time + 6 channels), written while recording
- eventi.csv        every event with its time (block starts, stimuli, key presses...)
- info.json         date, experiment, electrode positions, settings, signal quality
- risultati.json    the numbers computed by the analysis
- *.png             the charts
- report.html       the summary to read (opens in the browser)
Plus the index of all sessions: data/sessioni/indice.csv
"""
import csv
import json
import platform
import threading
import time
from datetime import datetime
from pathlib import Path

import numpy as np
import pylsl

from . import VERSION, config
from .lang import tr


def _for_json(obj):
    """Converts numpy types to plain types for JSON."""
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return None if not np.isfinite(obj) else float(obj)
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    return str(obj)


class Session:
    def __init__(self, kind, title, montage, channels_used, stream=None, parameters=None):
        """`kind` is the experiment type saved in the folder name and in info.json (e.g. "meditazione")."""
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        self.start_dt = datetime.now()
        base = f"{self.start_dt:%Y-%m-%d_%H-%M-%S}_{kind}"
        folder = config.DATA_DIR / base
        n = 2
        while folder.exists():
            folder = config.DATA_DIR / f"{base}_{n}"
            n += 1
        folder.mkdir(parents=True)
        self.folder = folder
        self.kind = kind
        self.title = title
        self.stream = stream
        self.t0 = None
        self._lock = threading.Lock()
        self._data_file = None
        self._events_file = None
        self._events_csv = None
        self._blocks_T = []
        self._blocks_X = []
        self._last_flush = 0.0
        self._closed = False
        self.events = []      # list of (lsl_time, name, details)
        self.info = {
            "esperimento": kind,
            "titolo": title,
            "inizio": self.start_dt.isoformat(timespec="seconds"),
            "fine": None,
            "durata_s": None,
            "completata": False,
            "montaggio": montage,
            "canali_usati": [c + 1 for c in channels_used],
            "unita": config.UNIT,
            "flusso": stream.info_dict() if stream is not None else None,
            "con_eeg": stream is not None,
            "parametri": parameters or {},
            "software": {"eeg_lab": VERSION, "python": platform.python_version()},
            "file": {
                "dati_grezzi.csv": tr("All samples: lsl_time (LSL clock, s), tempo_s (from the start of the "
                                      "recording), ch1..ch6 (ADC counts)",
                                      "Tutti i campioni: lsl_time (orologio LSL, s), tempo_s (da inizio "
                                      "registrazione), ch1..ch6 (conteggi ADC)"),
                "eventi.csv": tr("Events with their time (same clock as the data)",
                                 "Eventi con il loro tempo (stesso orologio dei dati)"),
                "info.json": tr("This file: description of the session", "Questo file: descrizione della sessione"),
                "risultati.json": tr("Numbers computed by the analysis", "Numeri calcolati dall'analisi"),
                "report.html": tr("Readable summary with charts (open it in the browser)",
                                  "Riassunto leggibile con grafici (aprilo con il browser)"),
            },
        }
        self.save_info()

    # ------------------------------------------------------------------ sessions already saved
    @classmethod
    def load(cls, folder, destination):
        """Reads back a saved session (to redo the analysis). New files go to `destination`,
        so the original ones are never touched."""
        folder = Path(folder)
        s = cls.__new__(cls)
        s.info = json.loads((folder / "info.json").read_text(encoding="utf-8"))
        s.kind = s.info["esperimento"]
        s.title = s.info["titolo"]
        s.start_dt = datetime.fromisoformat(s.info["inizio"])
        s.original_folder = folder
        s.folder = Path(destination)
        s.folder.mkdir(parents=True, exist_ok=True)
        s.stream = None
        s._lock = threading.Lock()
        s._data_file = s._events_file = s._events_csv = None
        s._closed = True
        with open(folder / "eventi.csv", encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
        s.events = [(float(r["lsl_time"]), r["evento"], r["dettagli"]) for r in rows]
        s.t0 = float(rows[0]["lsl_time"]) - float(rows[0]["tempo_s"])
        s._blocks_T, s._blocks_X = [], []
        if (folder / "dati_grezzi.csv").exists():
            d = np.loadtxt(folder / "dati_grezzi.csv", delimiter=",", skiprows=1, ndmin=2)
            s._blocks_T, s._blocks_X = [d[:, 0]], [d[:, 2:]]
        s.info["file"] = dict(s.info.get("file", {}))
        return s

    # ------------------------------------------------------------------ recording
    def start(self):
        """Opens the files and starts writing everything that arrives."""
        self.t0 = pylsl.local_clock()
        self._events_file = open(self.folder / "eventi.csv", "w", newline="", encoding="utf-8")
        self._events_csv = csv.writer(self._events_file)
        self._events_csv.writerow(["lsl_time", "tempo_s", "evento", "dettagli"])
        if self.stream is not None:
            n = self.stream.n_channels
            self._data_file = open(self.folder / "dati_grezzi.csv", "w", newline="", encoding="utf-8")
            self._data_file.write(",".join(["lsl_time", "tempo_s"] + [f"ch{i + 1}" for i in range(n)]) + "\n")
            self._fmt = ["%.5f", "%.4f"] + ["%.6g"] * n
            self.stream.add_listener(self._receive)
        else:
            self.info["file"].pop("dati_grezzi.csv", None)
        self.event("inizio_registrazione")

    def _receive(self, T, X):
        with self._lock:
            if self._data_file is None:
                return
            self._blocks_T.append(T)
            self._blocks_X.append(X)
            np.savetxt(self._data_file, np.column_stack([T, T - self.t0, X]), fmt=self._fmt, delimiter=",")
            now = time.monotonic()
            if now - self._last_flush > 1.0:   # on disk at least once a second
                self._data_file.flush()
                self._last_flush = now

    def event(self, name, details="", t=None):
        """Records an event (immediately on disk). Event names are part of the data format."""
        if t is None:
            t = pylsl.local_clock()
        with self._lock:
            self.events.append((t, name, details))
            if self._events_csv is not None:
                rel = t - self.t0 if self.t0 is not None else 0.0
                self._events_csv.writerow([f"{t:.5f}", f"{rel:.4f}", name, details])
                self._events_file.flush()
        return t

    def data(self):
        """All the data recorded so far: (times, matrix samples x channels)."""
        with self._lock:
            if not self._blocks_T:
                n = self.stream.n_channels if self.stream is not None else 1
                return np.zeros(0), np.zeros((0, n))
            T = np.concatenate(self._blocks_T)
            X = np.concatenate(self._blocks_X)
        return T, X

    def events_named(self, prefix):
        return [(t, n, d) for (t, n, d) in self.events if n.startswith(prefix)]

    # ------------------------------------------------------------------ other files
    def save_info(self):
        self.save_json("info.json", self.info)

    def save_json(self, name, data):
        with open(self.folder / name, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2, default=_for_json)

    def save_csv(self, name, header, rows, description=None):
        with open(self.folder / name, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(rows)
        if description:
            self.info["file"][name] = description

    def save_figure(self, figure, name, description=None):
        import matplotlib.pyplot as plt
        path = self.folder / name
        figure.savefig(path, dpi=110, bbox_inches="tight", facecolor="white")
        plt.close(figure)
        self.info["file"][name] = description or tr("Chart", "Grafico")
        return path

    # ------------------------------------------------------------------ closing
    def stop_recording(self):
        """Stops receiving data and closes dati_grezzi.csv (the events stay open)."""
        if self.stream is not None:
            self.stream.remove_listener(self._receive)
        with self._lock:
            if self._data_file is not None:
                self._data_file.close()
                self._data_file = None

    def close(self, completed, results=None, index_summary=""):
        """Closes the files, completes info.json and updates the index of the sessions."""
        if self._closed:
            return
        self._closed = True
        self.stop_recording()
        with self._lock:
            if self._events_file is not None:
                self._events_file.close()
                self._events_file = None
                self._events_csv = None
        end = datetime.now()
        T, _ = self.data()
        self.info["fine"] = end.isoformat(timespec="seconds")
        self.info["durata_s"] = round((end - self.start_dt).total_seconds(), 1)
        self.info["completata"] = bool(completed)
        self.info["campioni_registrati"] = int(len(T))
        if len(T) > 1 and self.stream is not None:
            self.info["freq_media_registrata"] = round(len(T) / max(T[-1] - T[0], 1e-9), 2)
        if results is not None:
            self.save_json("risultati.json", results)
        self.save_info()
        self._update_index(completed, index_summary)

    def _update_index(self, completed, index_summary):
        index = config.DATA_DIR / "indice.csv"
        new = not index.exists()
        with open(index, "a", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            if new:
                w.writerow(["data", "ora", "esperimento", "durata_min", "completata", "risultato", "cartella"])
            w.writerow([
                f"{self.start_dt:%Y-%m-%d}", f"{self.start_dt:%H:%M}", self.title,
                round((self.info["durata_s"] or 0) / 60, 1), "sì" if completed else "no",
                index_summary, self.folder.name,
            ])
