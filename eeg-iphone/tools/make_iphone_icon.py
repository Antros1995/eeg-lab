"""Draws ios/Icon.png (1024x1024) for the iPhone app: the same white EEG wave on indigo as the PC icon
(eeg-lab/tools/make_icon.py), but on the whole square and without transparency: iOS rounds the corners.

Usage: python tools/make_iphone_icon.py
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

SIDE = 1024
DESTINATION = Path(__file__).resolve().parent.parent / "ios" / "Icon.png"


def draw():
    top, bottom = (99, 102, 241), (67, 56, 202)
    img = Image.new("RGB", (SIDE, SIDE))
    d = ImageDraw.Draw(img)
    for y in range(SIDE):
        t = y / (SIDE - 1)
        d.line([(0, y), (SIDE, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    # EEG wave: small, then a wide alpha wave, then small again (stroke made of close circles)
    radius = 30
    for i in range(3000):
        t = i / 2999
        x = 190 + t * (SIDE - 380)
        envelope = 0.25 + 0.75 * math.exp(-((t - 0.5) ** 2) / 0.035)
        y = SIDE / 2 - 180 * envelope * math.sin(2 * math.pi * 3.5 * t)
        d.ellipse([x - radius, y - radius, x + radius, y + radius], fill=(255, 255, 255))
    return img


if __name__ == "__main__":
    DESTINATION.parent.mkdir(parents=True, exist_ok=True)
    draw().save(DESTINATION)
    print("Icon saved:", DESTINATION)
