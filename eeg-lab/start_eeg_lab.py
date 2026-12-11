"""Start with a double click (an "EEG Lab" shortcut on the desktop).

- If Chords is already running: it only opens its page in the browser.
- Otherwise it starts Chords, which opens the page by itself.
The console window stays open (minimised to the taskbar) while Chords is running:
closing it stops Chords.

Expects Chords-Python next to this folder (../Chords-Python).
Dry run, does nothing:  python start_eeg_lab.py --dry-run
"""
import json
import os
import sys
import traceback
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
CHORDS = HERE.parent / "Chords-Python"
ADDRESS = "http://localhost:5000"

from eeglab.lang import tr  # noqa: E402


def chords_running():
    """True if Chords itself (and not another program) answers on port 5000."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:5000/version", timeout=1.5) as response:
            return "version" in json.loads(response.read().decode("utf-8"))
    except Exception:
        return False


def main():
    dry_run = "--dry-run" in sys.argv
    if chords_running():
        print(tr("Chords is already running: opening the page in the browser.",
                 "Chords è già acceso: apro la pagina nel browser."))
        if not dry_run:
            webbrowser.open(ADDRESS)
        return
    if dry_run:
        print(tr("Chords is off: I would start it and the page would open.",
                 "Chords è spento: lo accenderei e si aprirebbe la pagina."))
        return
    os.system("title " + tr("EEG Lab - Chords running (close this window to stop it)",
                            "EEG Lab - Chords acceso (chiudi questa finestra per spegnerlo)"))
    print("=" * 64)
    print(tr("  EEG Lab: starting Chords...", "  EEG Lab: sto accendendo Chords..."))
    print(tr("  The page opens in the browser in a few seconds.", "  Tra qualche secondo si apre la pagina nel browser."))
    print()
    print(tr("  Leave this window open while you do the experiments.",
             "  Lascia aperta questa finestra mentre fai gli esperimenti."))
    print(tr("  To stop everything: close this window.", "  Per spegnere tutto: chiudi questa finestra."))
    print("=" * 64)
    os.chdir(CHORDS)
    sys.path.insert(0, str(CHORDS))
    from chordspy.app import main as start_chords
    start_chords()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except Exception:
        traceback.print_exc()
        print("\n" + tr("Something went wrong: the message above says what.",
                        "Qualcosa non ha funzionato: il messaggio qui sopra dice cosa."))
        input(tr("Press Enter to close...", "Premi Invio per chiudere..."))
