"""Resizes the Chords beetles (chordspy/media/Beetle1..10.png, about 1 MB each) for the app:
the game draws them at 140x160 (pygame.transform.smoothscale in beetle.py), here they are saved at 280x320
(double, for the iPhone screens).

Usage: python tools/prepare_media.py   (set CHORDS_PYTHON if Chords-Python is not next to this repository)
"""
import os
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path(os.environ.get("CHORDS_PYTHON", ROOT.parent / "Chords-Python")) / "chordspy" / "media"
DESTINATION = ROOT / "web" / "media"

if __name__ == "__main__":
    DESTINATION.mkdir(parents=True, exist_ok=True)
    for i in range(1, 11):
        img = Image.open(SOURCE / f"Beetle{i}.png").convert("RGBA").resize((280, 320), Image.LANCZOS)
        img.save(DESTINATION / f"Beetle{i}.png", optimize=True)
    print("Beetles ready in", DESTINATION)
