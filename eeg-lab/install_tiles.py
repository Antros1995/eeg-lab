"""Adds (or removes) the "My EEG Lab" tiles on the Chords-Python page.

The real code stays in this folder (eeg-lab). In Chords only these are added:
  1. the tile entries in chordspy/config/apps.yaml (between two recognisable comment lines);
  2. a small "bridge" file per tile: chordspy/eeglab_*.py;
  3. a few lines in chordspy/static/script.js that draw the separator bars.
Before every change a copy of the files is saved in eeg-lab/chords_backup/.

Usage (with the venv active):
    python install_tiles.py              adds or updates the tiles
    python install_tiles.py --remove     removes them and puts Chords back as it was

To update Chords: first --remove, then "git pull" in Chords-Python, then this script again.
The tile texts are written in the language of the PC (English or Italian; EEGLAB_LANG=en|it forces it).
"""
import argparse
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from eeglab import config  # noqa: E402
from eeglab.lang import tr  # noqa: E402

DEFAULT_CHORDSPY = HERE.parent / "Chords-Python" / "chordspy"

START = ">>> My EEG Lab"
END = "<<< My EEG Lab"
BRIDGE_HEADER = "# Bridge to My EEG Lab"

TILES = [
    {"script": "eeglab_signal_check", "module": "eeglab.apps.signal_check",
     "title": tr("Signal check", "Controllo segnale"), "icon": "fa-signal", "color": "emerald", "category": "Tools",
     "description": tr("REQUIRED before every test: electrode contact and hum, channel by channel.",
                       "OBBLIGATORIO prima di ogni test: contatto degli elettrodi e ronzio, canale per canale.")},
    {"script": "eeglab_headband_test", "module": "eeglab.apps.headband_test",
     "title": tr("Headband test", "Test della fascia"), "icon": "fa-crosshairs", "color": "emerald",
     "category": "Tools",
     "description": tr("Tries the 6 snaps of the headband together (3 minutes) and finds the best position. "
                       "Board switches on common negative.",
                       "Prova insieme i 6 bottoncini della fascia (3 minuti) e trova la posizione migliore. "
                       "Interruttori della scheda su negativo comune.")},
    {"script": "eeglab_eyes", "module": "eeglab.apps.eyes",
     "title": tr("Eyes open / closed", "Occhi aperti / chiusi"), "icon": "fa-eye", "color": "indigo",
     "category": "EEG",
     "description": tr("Alpha wave check guided by beeps (2-3 minutes). Yellow electrode on the back of the neck.",
                       "Verifica delle onde alfa guidata dai beep (2-3 minuti). Elettrodo giallo sulla nuca.")},
    {"script": "eeglab_meditation", "module": "eeglab.apps.meditation",
     "title": tr("Meditation", "Meditazione"), "icon": "fa-spa", "color": "indigo", "category": "EEG",
     "description": tr("Records the meditation and the moments when you get distracted (5-30 minutes). "
                       "Yellow on the neck.",
                       "Registra la meditazione e i momenti in cui ti distrai (5-30 minuti). Giallo sulla nuca.")},
    {"script": "eeglab_rest", "module": "eeglab.apps.rest",
     "title": tr("5-minute rest", "Riposo 5 minuti"), "icon": "fa-bed", "color": "indigo", "category": "EEG",
     "description": tr("Snapshot of the brain at rest, to compare between days and conditions. Yellow on the neck.",
                       "Fotografia del cervello a riposo, da confrontare tra giorni e condizioni diverse. "
                       "Giallo sulla nuca.")},
    {"script": "eeglab_gonogo", "module": "eeglab.apps.gonogo",
     "title": "Go/NoGo", "icon": "fa-hand", "color": "violet", "category": "EEG",
     "description": tr("Attention and impulsivity: press for every letter except X (5 minutes). Electrodes optional.",
                       "Attenzione e impulsività: premi per ogni lettera tranne la X (5 minuti). "
                       "Elettrodi facoltativi.")},
    {"script": "eeglab_oddball", "module": "eeglab.apps.oddball",
     "title": "Oddball (P300)", "icon": "fa-bell", "color": "violet", "category": "EEG",
     "description": tr("Count the high tones: measures the attention P300 (5 minutes). Yellow on top of the head.",
                       "Conta i suoni acuti: misura la P300 dell'attenzione (5 minuti). "
                       "Giallo sulla sommità della testa.")},
    {"script": "eeglab_led_alpha", "module": "eeglab.apps.led_alpha",
     "title": tr("Virtual LED (alpha)", "LED virtuale (alfa)"), "icon": "fa-lightbulb", "color": "amber",
     "category": "EEG",
     "description": tr("Training: the LED lights up when you relax and the alpha waves rise. Yellow on the neck.",
                       "Allenamento: il LED si accende quando ti rilassi e le onde alfa salgono. Giallo sulla nuca.")},
    {"script": "eeglab_led_ssvep", "module": "eeglab.apps.led_ssvep",
     "title": tr("Virtual LED (flashing light)", "LED virtuale (luce lampeggiante)"), "icon": "fa-sun",
     "color": "amber", "category": "EEG",
     "description": tr("Look at the flashing square to light the LED. NOT suitable for photosensitive people.",
                       "Fissa il quadrato che lampeggia per accendere il LED. NON adatto a chi è fotosensibile.")},
]

# Anchor in the Chords code: where the drawing of the tiles starts (renderApps function)
JS_ANCHOR = re.compile(r"^(?P<indent>[ \t]*)apps\.forEach\(app => \{\r?\n(?P<inner>[ \t]*)const card = "
                       r"document\.createElement\('div'\);", re.MULTILINE)


def read(f):
    """Text with '\\n' line endings, plus the original line ending (to write it back identical)."""
    with open(f, encoding="utf-8", newline="") as h:
        text = h.read()
    newline = "\r\n" if "\r\n" in text else "\n"
    return text.replace("\r\n", "\n"), newline


def write(f, text, newline):
    with open(f, "w", encoding="utf-8", newline="") as h:
        h.write(text.replace("\n", newline))


def js_text(text):
    """Text inside a JS template literal."""
    return text.replace("\\", "\\\\").replace("`", "\\`").replace("${", "\\${")


def js_before(indent):
    r = indent
    return "\n".join([
        f"{r}// {START}: separator bars (added by eeg-lab/install_tiles.py) >>>",
        f"{r}const eeglabOurs = apps.some(a => a.section === 'eeglab');",
        f"{r}const eeglabOthers = apps.some(a => a.section !== 'eeglab');",
        f"{r}let eeglabHeaderShown = false;",
        f"{r}const eeglabHeader = (title, text, icon, colour) => {{",
        f"{r}    const h = document.createElement('div');",
        f"{r}    h.className = 'col-span-full pt-4';",
        f"{r}    h.innerHTML = `<div class=\"flex items-center gap-3\"><i class=\"fas ${{icon}} text-${{colour}}-500 text-xl\"></i>"
        f"<h2 class=\"text-xl font-bold text-gray-800 dark:text-gray-100 whitespace-nowrap\">${{title}}</h2>"
        f"<div class=\"flex-1 h-px bg-gray-300 dark:bg-gray-600\"></div></div>"
        f"<p class=\"text-sm text-gray-600 dark:text-gray-400 mt-1\">${{text}}</p>`;",
        f"{r}    appGrid.appendChild(h);",
        f"{r}}};",
        f"{r}if (eeglabOurs && eeglabOthers) {{",
        f"{r}    eeglabHeader(`{js_text(tr('Upside Down Labs apps', 'App di Upside Down Labs'))}`, "
        f"`{js_text(tr('The original Chords apps.', 'Le app originali di Chords.'))}`, 'fa-cubes', 'cyan');",
        f"{r}}}",
        f"{r}// {END} <<<",
        "",
    ])


def js_inside(indent):
    r = indent
    data = str(config.DATA_DIR)
    text = tr(f"My personal experiments (not diagnostic). Before every test do the <b>Signal check</b>. "
              f"All the data are saved in {data}.",
              f"I miei esperimenti personali (non diagnostici). Prima di ogni test fai il <b>Controllo segnale</b>. "
              f"Tutti i dati vengono salvati in {data}.")
    return "\n".join([
        f"{r}// {START} >>>",
        f"{r}if (app.section === 'eeglab' && !eeglabHeaderShown) {{",
        f"{r}    eeglabHeaderShown = true;",
        f"{r}    eeglabHeader(`{js_text(tr('My EEG Lab', 'Il mio EEG Lab'))}`, `{js_text(text)}`, 'fa-flask', 'indigo');",
        f"{r}}}",
        f"{r}// {END} <<<",
        "",
    ])


NEWLINE_ADDED = "[newline added]"


def remove_blocks(text):
    """Removes all the lines between the START and END markers (included)."""
    lines, inside, out = text.splitlines(keepends=True), False, []
    drop_newline = False
    for line in lines:
        if START in line:
            inside = True
            drop_newline = drop_newline or NEWLINE_ADDED in line
            continue
        if inside and END in line:
            inside = False
            continue
        if not inside:
            out.append(line)
    result = "".join(out)
    if drop_newline and result.endswith("\n"):   # the original file ended without a newline
        result = result[:-1]
    return result


def ascii_only(text):
    """Chords reads apps.yaml without stating the encoding (on Windows accented letters break):
    they are written as \\uXXXX sequences, which YAML understands with any encoding."""
    text = text.replace("\\", "\\\\").replace('"', '\\"')
    return "".join(c if ord(c) < 128 else f"\\u{ord(c):04x}" for c in text)


def yaml_block(newline_added):
    note = f" {NEWLINE_ADDED}" if newline_added else ""
    lines = [f"  # {START} (added by eeg-lab/install_tiles.py: do not edit by hand){note} >>>"]
    for t in TILES:
        lines.append(f'  - title: "{ascii_only(t["title"])}"')
        for key in ("icon", "color", "script", "description", "category"):
            lines.append(f'    {key}: "{ascii_only(t[key])}"')
        lines.append('    section: "eeglab"')
    lines.append(f"  # {END} <<<")
    return "\n".join(lines) + "\n"


def bridge_text(module):
    return (f"{BRIDGE_HEADER}: created by {HERE / 'install_tiles.py'}. Do not edit.\n"
            f"# The real code is in {HERE} (a folder separate from Chords).\n"
            "import sys\n\n"
            f"sys.path.insert(0, r\"{HERE}\")\n\n"
            f"from {module} import main  # noqa: E402\n\n"
            "main()\n")


def backup(files):
    now = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    folder = HERE / "chords_backup" / now
    folder.mkdir(parents=True, exist_ok=True)
    originals = HERE / "chords_backup" / "originals"
    for f in files:
        if f.exists():
            shutil.copy2(f, folder / f.name)
            text = f.read_text(encoding="utf-8")
            if START not in text and not (originals / f.name).exists():
                originals.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, originals / f.name)
    return folder


def main():
    parser = argparse.ArgumentParser(description="'My EEG Lab' tiles on the Chords page")
    parser.add_argument("--remove", action="store_true", help="removes the tiles and puts Chords back as it was")
    parser.add_argument("--chords", default=str(DEFAULT_CHORDSPY), help="chordspy folder of Chords-Python")
    args = parser.parse_args()

    chordspy = Path(args.chords)
    f_yaml = chordspy / "config" / "apps.yaml"
    f_js = chordspy / "static" / "script.js"
    if not f_yaml.exists() or not f_js.exists():
        print(tr(f"ERROR: Chords not found in {chordspy} (config/apps.yaml and static/script.js are needed).",
                 f"ERRORE: non trovo Chords in {chordspy} (servono config/apps.yaml e static/script.js)."))
        return 1

    copy = backup([f_yaml, f_js])
    print(tr("Backup copy of the Chords files", "Copia di sicurezza dei file di Chords") + f": {copy}")

    # --- always remove the previous version first (so the installation can be repeated)
    yaml_text, yaml_newline = read(f_yaml)
    js, js_newline = read(f_js)
    yaml_text, js = remove_blocks(yaml_text), remove_blocks(js)
    removed = 0
    for bridge in chordspy.glob("eeglab_*.py"):
        if bridge.read_text(encoding="utf-8").startswith(BRIDGE_HEADER):
            bridge.unlink()
            removed += 1

    if args.remove:
        write(f_yaml, yaml_text, yaml_newline)
        write(f_js, js, js_newline)
        print(tr(f"Tiles removed ({removed} bridge files deleted). Chords is back as it was.",
                 f"Riquadri tolti ({removed} file ponte cancellati). Chords è tornato com'era."))
        print(tr("Reload the Chords page with Ctrl+F5.", "Ricarica la pagina di Chords con Ctrl+F5."))
        return 0

    # --- 1. tiles in apps.yaml
    newline_added = not yaml_text.endswith("\n")
    if newline_added:
        yaml_text += "\n"
    new_yaml = yaml_text + yaml_block(newline_added)
    try:
        apps_read = yaml.safe_load(new_yaml)["apps"]
        ours = [a for a in apps_read if a.get("section") == "eeglab"]
        assert len(ours) == len(TILES)
    except Exception as e:
        print(tr(f"ERROR: apps.yaml would not be valid ({e}). Nothing was changed.",
                 f"ERRORE: apps.yaml non sarebbe valido ({e}). Non ho modificato niente."))
        return 1
    write(f_yaml, new_yaml, yaml_newline)
    print(tr(f"1. Added {len(TILES)} tiles in {f_yaml}", f"1. Aggiunti {len(TILES)} riquadri in {f_yaml}"))

    # --- 2. bridge files
    for t in TILES:
        (chordspy / f"{t['script']}.py").write_text(bridge_text(t["module"]), encoding="utf-8")
    print(tr(f"2. Created {len(TILES)} bridge files in {chordspy} (eeglab_*.py)",
             f"2. Creati {len(TILES)} file ponte in {chordspy} (eeglab_*.py)"))

    # --- 3. separator bars in script.js
    found = JS_ANCHOR.search(js)
    if not found:
        write(f_js, js, js_newline)
        print(tr("3. WARNING: the place where the separator bars are drawn was not found in script.js "
                 "(Chords has probably changed). The tiles work anyway, but without bars.",
                 "3. ATTENZIONE: non trovo in script.js il punto dove disegnare le barre di separazione "
                 "(probabilmente Chords è cambiato). I riquadri funzionano lo stesso, ma senza barre."))
    else:
        line_start = found.start()
        first_line_end = js.index("\n", line_start) + 1
        new_js = (js[:line_start] + js_before(found.group("indent"))
                  + js[line_start:first_line_end] + js_inside(found.group("inner"))
                  + js[first_line_end:])
        write(f_js, new_js, js_newline)
        print(tr(f"3. Added the separator bars in {f_js}", f"3. Aggiunte le barre di separazione in {f_js}"))

    print("\n" + tr("Done. If Chords is already open, reload the page with Ctrl+F5.",
                    "Fatto. Se Chords è già aperto, ricarica la pagina con Ctrl+F5."))
    return 0


if __name__ == "__main__":
    sys.exit(main())
