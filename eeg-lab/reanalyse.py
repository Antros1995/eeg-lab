"""Redoes the analysis of a session already recorded, with the current version of the program.

Useful after improving an analysis (or the thresholds), to look at old sessions again.
The original files are NOT touched: the new results go to a "rianalisi_<date_time>" subfolder
inside the session.

Usage (with the venv active):
    python reanalyse.py <path to a session folder>
    python reanalyse.py latest meditazione      # the latest session of that kind
Supported experiments: eyes open/closed, meditation, rest, headband test.
"""
import os
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")      # no sound during the reanalysis

from PyQt5.QtWidgets import QApplication  # noqa: E402

from eeglab import config  # noqa: E402
from eeglab.apps.eyes import EyesOpenClosed  # noqa: E402
from eeglab.apps.headband_test import HeadbandTest  # noqa: E402
from eeglab.apps.meditation import Meditation  # noqa: E402
from eeglab.apps.rest import Rest  # noqa: E402
from eeglab.base import write_report  # noqa: E402
from eeglab.lang import tr  # noqa: E402
from eeglab.session import Session  # noqa: E402

SUPPORTED = {c.KIND: c for c in (EyesOpenClosed, Meditation, Rest, HeadbandTest)}


def find_folder(args):
    if len(args) == 2 and args[0] == "latest":
        candidates = sorted(p for p in config.DATA_DIR.glob(f"*_{args[1]}*") if p.is_dir())
        if not candidates:
            raise SystemExit(tr(f"No '{args[1]}' session in {config.DATA_DIR}",
                                f"Nessuna sessione '{args[1]}' in {config.DATA_DIR}"))
        return candidates[-1]
    if len(args) == 1:
        return Path(args[0])
    raise SystemExit(__doc__)


def main():
    folder = find_folder(sys.argv[1:])
    if not (folder / "info.json").exists():
        raise SystemExit(tr(f"{folder} does not look like a session (info.json is missing)",
                            f"{folder} non sembra una sessione (manca info.json)"))
    destination = folder / f"rianalisi_{datetime.now():%Y-%m-%d_%H-%M-%S}"
    session = Session.load(folder, destination)
    cls = SUPPORTED.get(session.kind)
    if cls is None:
        raise SystemExit(tr(f"Reanalysis not yet available for '{session.kind}'. Supported: {', '.join(SUPPORTED)}",
                            f"Rianalisi non ancora disponibile per '{session.kind}'. "
                            f"Supportati: {', '.join(SUPPORTED)}"))

    app = QApplication.instance() or QApplication(sys.argv)   # only needed to build the window (it is not shown)
    window = cls()
    window.session = session
    window.parameters = session.info.get("parametri", {})
    window.with_eeg = True
    rate = (session.info.get("flusso") or {}).get("freq_nominale") or config.NOMINAL_RATE
    window.stream.fs = float(rate)

    completed = bool(session.info.get("completata"))
    outcome = window.analyse(completed)
    if not completed:
        outcome["html"] = ("<p style='color:#e67e22'>" + tr(
            "<b>Session stopped before the end:</b> the results are partial.",
            "<b>Sessione interrotta prima della fine:</b> i risultati sono parziali.") + "</p>") + outcome["html"]
    outcome["html"] = ("<p style='color:#888'>" + tr(
        f"Reanalysis of {datetime.now():%Y-%m-%d %H:%M} with the current version of the program. "
        f"Original data: {folder.name}",
        f"Rianalisi del {datetime.now():%Y-%m-%d %H:%M} con la versione attuale del programma. "
        f"Dati originali: {folder.name}") + "</p>") + outcome["html"]
    session.info["rianalisi_di"] = str(folder)
    session.info["file"] = {k: v for k, v in session.info["file"].items()
                            if k not in ("dati_grezzi.csv", "eventi.csv")}
    session.info["file"]["(dati)"] = tr("The raw data and the events are in the parent folder",
                                        "I dati grezzi e gli eventi sono nella cartella superiore")
    session.save_json("risultati.json", outcome["results"])
    session.save_info()
    write_report(session, outcome)
    window.running = False
    window.close()
    print(tr("Done", "Fatto") + f": {destination}")
    print(tr("Result", "Risultato") + f": {outcome['summary']}")
    print(tr("Open the report", "Apri il report") + f": {destination / 'report.html'}")


if __name__ == "__main__":
    main()
