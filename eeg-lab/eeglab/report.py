"""Readable report of a session (report.html in the session folder)."""
import base64
import html as html_lib
from pathlib import Path

from PyQt5.QtCore import QUrl

from . import config
from .lang import LANG, tr
from .widgets import state_colour


def check_html(check):
    """Summary of the signal check done before the test (`check` is info.json's "controllo_iniziale")."""
    if not check:
        return tr("<p>Signal check not done (test without EEG).</p>",
                  "<p>Controllo del segnale non eseguito (test senza EEG).</p>")
    rows = []
    for c in check.get("canali", []):
        rows.append(
            f"<li><span style='color:{state_colour(c['stato'])}'>&#9679;</span> "
            f"{tr('Channel', 'Canale')} {c['canale']}: "
            f"<b>{html_lib.escape(c['motivo'])}</b> ({tr('50 Hz hum', 'ronzio 50 Hz')}: "
            f"{c.get('rapporto_50hz', '–')}, {tr('muscles', 'muscoli')}: {c.get('rapporto_muscoli', '–')})</li>")
    rate = check.get("freq_misurata")
    rate_text = (tr(f"{rate:.0f} samples per second (expected {config.NOMINAL_RATE})",
                    f"{rate:.0f} campioni al secondo (attesi {config.NOMINAL_RATE})")
                 if rate else tr("not measured", "non misurata"))
    return f"<ul>{''.join(rows)}<li>{tr('Data received', 'Dati ricevuti')}: {rate_text}</li></ul>"


def _images_html(images, embed):
    parts = []
    for path, caption in images:
        path = Path(path)
        if not path.exists():
            continue
        if embed:
            data = base64.b64encode(path.read_bytes()).decode("ascii")
            src = f"data:image/png;base64,{data}"
            parts.append(f"<figure><img src='{src}' style='max-width:100%'><figcaption>{caption}</figcaption></figure>")
        else:
            src = QUrl.fromLocalFile(str(path)).toString()
            parts.append(f"<p><img src='{src}' width='860'><br><i>{caption}</i></p>")
    return "".join(parts)


def qt_html(results_html, images):
    """Version shown in the results window."""
    return results_html + _images_html(images, embed=False)


def write(session, results_html, images):
    info = session.info
    minutes = (info.get("durata_s") or 0) / 60
    status = (tr("completed", "completata") if info.get("completata")
              else tr("<b>stopped before the end</b>", "<b>interrotta prima della fine</b>"))
    page = f"""<!doctype html>
<html lang="{LANG}"><head><meta charset="utf-8"><title>{html_lib.escape(info['titolo'])} – {info['inizio']}</title>
<style>
body {{ font-family: Segoe UI, Arial, sans-serif; max-width: 960px; margin: 24px auto; padding: 0 16px; color: #1d2330; line-height: 1.5; }}
h1 {{ margin-bottom: 0; }} .dim {{ color: #667; }}
.box {{ background: #f3f5f9; border-radius: 10px; padding: 12px 18px; margin: 14px 0; }}
table {{ border-collapse: collapse; }} td, th {{ padding: 4px 10px; border-bottom: 1px solid #dde; text-align: left; }}
figcaption {{ color: #556; font-style: italic; }} code {{ background: #eef; padding: 1px 4px; border-radius: 4px; }}
</style></head><body>
<h1>{html_lib.escape(info['titolo'])}</h1>
<p class="dim">{info['inizio'].replace('T', ' ')} · {tr('duration', 'durata')} {minutes:.1f} min · {status}</p>
<div class="box">{results_html}</div>
{_images_html(images, embed=True)}
{details_html(info)}
</body></html>"""
    (session.folder / "report.html").write_text(page, encoding="utf-8")


def details_html(info):
    """'How it was done' + list of files + note on the units (used by every report)."""
    electrodes = "".join(
        f"<li><b>{e['colore'].capitalize()}</b> ({e['cavo']}): {e['posizione']}</li>"
        for e in info["montaggio"]["elettrodi"]) if info.get("montaggio") else ""
    files = "".join(f"<li><code>{html_lib.escape(name)}</code>: {html_lib.escape(descr)}</li>"
                    for name, descr in info["file"].items())
    montage = info["montaggio"]["nome"] if info.get("montaggio") else tr("none", "nessuno")
    settings = html_lib.escape(str(info.get("parametri") or tr("none", "nessuna")))
    return tr(f"""<h2>How it was done</h2>
<p><b>Electrodes</b> ({montage}):</p><ul>{electrodes}</ul>
<p><b>Signal check</b>:</p>{check_html(info.get('controllo_iniziale'))}
<p><b>Settings</b>: {settings}</p>
<h2>Files in this folder</h2><ul>{files}</ul>
<p class="dim">EEG values in {config.UNIT}: they can be compared with each other and between sessions with the same
montage, not with the microvolt values of scientific studies. Personal experiment, not diagnostic.</p>""",
              f"""<h2>Come è stata fatta</h2>
<p><b>Elettrodi</b> ({montage}):</p><ul>{electrodes}</ul>
<p><b>Controllo del segnale</b>:</p>{check_html(info.get('controllo_iniziale'))}
<p><b>Impostazioni</b>: {settings}</p>
<h2>File in questa cartella</h2><ul>{files}</ul>
<p class="dim">Valori EEG in {config.UNIT}: si possono confrontare tra loro e tra sessioni con lo stesso montaggio,
non con i valori in microvolt degli studi scientifici. Esperimento personale, non diagnostico.</p>""")
