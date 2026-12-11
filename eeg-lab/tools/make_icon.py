"""Draws icon.ico (a white EEG wave on an indigo square) for the desktop shortcut."""
import math
from pathlib import Path

from PIL import Image, ImageDraw

SIDE = 1024                     # drawn large, then scaled down (cleaner edges)
DESTINATION = Path(__file__).resolve().parent.parent / "icon.ico"


def draw():
    img = Image.new("RGBA", (SIDE, SIDE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # rounded square with a slight vertical gradient (indigo, like the "My EEG Lab" tiles)
    top, bottom = (99, 102, 241), (67, 56, 202)
    mask = Image.new("L", (SIDE, SIDE), 0)
    ImageDraw.Draw(mask).rounded_rectangle([40, 40, SIDE - 40, SIDE - 40], radius=210, fill=255)
    background = Image.new("RGBA", (SIDE, SIDE))
    for y in range(SIDE):
        t = y / (SIDE - 1)
        colour = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,)
        ImageDraw.Draw(background).line([(0, y), (SIDE, y)], fill=colour)
    img.paste(background, (0, 0), mask)
    # EEG wave: small, then a large alpha wave, then small again
    # thick, smooth stroke: many filled circles very close together along the curve
    radius = 30
    for i in range(3000):
        t = i / 2999
        x = 170 + t * (SIDE - 340)
        envelope = 0.25 + 0.75 * math.exp(-((t - 0.5) ** 2) / 0.035)
        y = SIDE / 2 - 190 * envelope * math.sin(2 * math.pi * 3.5 * t)
        d.ellipse([x - radius, y - radius, x + radius, y + radius], fill=(255, 255, 255, 255))
    return img


if __name__ == "__main__":
    image = draw()
    image.save(DESTINATION, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    image.resize((256, 256), Image.LANCZOS).save(DESTINATION.with_suffix(".png"))
    print("Icon saved:", DESTINATION)
