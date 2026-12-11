"""Experiment sounds (beep, bell, P300 tones) generated on the fly with pygame."""
import os

import numpy as np

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")

AUDIO_RATE = 44100


def _wave(freq, duration, volume=0.4, ramp=0.005, decay=None, harmonics=((1, 1.0),)):
    n = int(AUDIO_RATE * duration)
    t = np.arange(n) / AUDIO_RATE
    y = np.zeros(n)
    for multiplier, weight in harmonics:
        y += weight * np.sin(2 * np.pi * freq * multiplier * t)
    y /= max(sum(w for _, w in harmonics), 1e-9)
    if decay:
        y *= np.exp(-t / decay)
    k = max(1, int(ramp * AUDIO_RATE))
    envelope = np.ones(n)
    envelope[:k] = np.linspace(0, 1, k)
    envelope[-k:] = np.linspace(1, 0, k)
    return y * envelope * volume


def _silence(duration):
    return np.zeros(int(AUDIO_RATE * duration))


class Sounds:
    def __init__(self):
        self.active = False
        self.error = None
        self._sounds = {}
        self._loop = None
        try:
            import pygame
            pygame.mixer.pre_init(AUDIO_RATE, -16, 2, 512)   # small buffer = low latency
            pygame.mixer.init()
            self._pygame = pygame
            self.active = True
            self._prepare()
        except Exception as e:  # the apps also work without a sound card
            self.error = str(e)

    def _make(self, y):
        y = np.clip(y, -1, 1)
        stereo = np.column_stack([y, y])
        return self._pygame.sndarray.make_sound(np.ascontiguousarray((stereo * 32767).astype(np.int16)))

    def _prepare(self):
        beep = _wave(880, 0.15)
        self._sounds["beep"] = self._make(beep)                                      # close your eyes
        self._sounds["double"] = self._make(np.concatenate([beep, _silence(0.12), beep]))   # open your eyes
        self._sounds["bell"] = self._make(_wave(528, 3.0, volume=0.5, ramp=0.003, decay=0.9,
                                                harmonics=((1, 1.0), (2.0, 0.5), (3.0, 0.25), (4.2, 0.12))))
        self._sounds["tick"] = self._make(_wave(1200, 0.04, volume=0.15))
        self._sounds["low"] = self._make(_wave(1000, 0.07, volume=0.35))          # P300: frequent tone
        self._sounds["high"] = self._make(_wave(1500, 0.07, volume=0.35))         # P300: rare tone
        self._sounds["error"] = self._make(_wave(220, 0.2, volume=0.3))
        self._sounds["correct"] = self._make(_wave(1320, 0.08, volume=0.2))
        # continuous tone for the LED (exactly 1 s = 220 whole cycles: it loops without clicks)
        t = np.arange(AUDIO_RATE) / AUDIO_RATE
        self._sounds["led"] = self._make(0.08 * np.sin(2 * np.pi * 220 * t))

    def play(self, name):
        if not self.active or name not in self._sounds:
            return
        try:
            self._sounds[name].play()
        except Exception:
            pass

    def start_loop(self, name="led"):
        if not self.active or self._loop is not None:
            return
        try:
            self._loop = self._sounds[name].play(loops=-1, fade_ms=150)
        except Exception:
            self._loop = None

    def stop_loop(self):
        if self._loop is not None:
            try:
                self._loop.fadeout(200)
            except Exception:
                pass
            self._loop = None

    def close(self):
        self.stop_loop()
        if self.active:
            try:
                self._pygame.mixer.quit()
            except Exception:
                pass
