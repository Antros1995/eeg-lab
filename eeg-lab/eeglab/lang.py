"""Interface language: English or Italian, following the Windows display language.

Every user-facing text is written in both languages next to each other: tr("Close", "Chiudi").
Set EEGLAB_LANG=en or EEGLAB_LANG=it to force a language (used by the tests).
"""
import ctypes
import locale
import os


def _detect():
    forced = os.environ.get("EEGLAB_LANG", "").strip().lower()
    if forced in ("en", "it"):
        return forced
    try:  # Windows: language of the user interface (primary language id 0x10 = Italian)
        if ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF == 0x10:
            return "it"
        return "en"
    except (AttributeError, OSError):
        pass
    name = (locale.getlocale()[0] or os.environ.get("LANG", "")).lower()
    return "it" if name.startswith(("it", "italian")) else "en"


LANG = _detect()
ITALIAN = LANG == "it"


def tr(en, it):
    """The text in the interface language."""
    return it if ITALIAN else en


def num(value, digits=1):
    """A number with the decimal separator of the interface language (8.5 / 8,5)."""
    text = f"{value:.{digits}f}"
    return text.replace(".", ",") if ITALIAN else text
