"""Copies into the iPhone project the texts of the interactive report engine of the PC
(eeg-lab/eeglab/report_web.py: CSS and JavaScript of the charts) and those of the meditation report
(report_meditation.py: SCRIPT, GLOSSARY and SCRIPT_TEXTS), so the report.html made on the iPhone is identical
to the PC one. The texts that depend on the language are written twice (_EN and _IT).

Usage (from the repository folder):  python eeg-iphone/tools/make_report_texts.py
"""
import importlib
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "eeg-lab"))
DESTINATION = ROOT / "eeg-iphone" / "web" / "js" / "eeglab" / "report_web_texts.js"


def load(lang):
    """The PC modules imported again with the given interface language."""
    os.environ["EEGLAB_LANG"] = lang
    from eeglab import lang as lang_module, report, report_meditation, report_web
    for module in (lang_module, report, report_web, report_meditation):
        importlib.reload(module)
    return report_web, report_meditation


web_en, meditation_en = load("en")
texts = {"CSS": web_en.CSS, "JS": web_en.JS, "SCRIPT_MEDITATION": meditation_en.SCRIPT,
         "LABELS_EN": web_en.LABELS, "GLOSSARY_MEDITATION_EN": meditation_en.GLOSSARY,
         "SCRIPT_TEXTS_MEDITATION_EN": meditation_en.SCRIPT_TEXTS}
web_it, meditation_it = load("it")
assert web_it.CSS == web_en.CSS and web_it.JS == web_en.JS and meditation_it.SCRIPT == meditation_en.SCRIPT
texts.update({"LABELS_IT": web_it.LABELS, "GLOSSARY_MEDITATION_IT": meditation_it.GLOSSARY,
              "SCRIPT_TEXTS_MEDITATION_IT": meditation_it.SCRIPT_TEXTS})

lines = ["// GENERATED FILE from tools/make_report_texts.py: do not edit by hand.",
         "// Texts copied from eeg-lab/eeglab/report_web.py and report_meditation.py.", ""]
for name, text in texts.items():
    lines.append(f"export const {name} = {json.dumps(text, ensure_ascii=False)};")
DESTINATION.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("Written:", DESTINATION, f"({DESTINATION.stat().st_size // 1024} KB)")
