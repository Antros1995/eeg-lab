"""Reads the EEG stream that Chords-Python publishes on LSL.

A separate thread keeps receiving the data and:
- keeps it in memory (last N seconds) for the real-time analyses;
- passes it to the "listeners" (e.g. the Session, which writes it to disk).
"""
import threading
import time
from collections import deque

import numpy as np
import pylsl

from . import config


class Stream:
    def __init__(self, buffer_seconds=120):
        self.inlet = None
        self.info = None
        self.fs = float(config.NOMINAL_RATE)
        self.n_channels = 0
        self._buffer_seconds = buffer_seconds
        self._lock = threading.Lock()
        self._listeners = []
        self._thread = None
        self._running = False
        self._written = 0
        self._T = None
        self._X = None
        self._arrivals = deque()        # (local_clock, total_samples) to measure the real rate
        self.last_arrival = None        # local_clock of the last block received
        self.total_samples = 0

    # ------------------------------------------------------------------ connection
    def connect(self, timeout=5.0):
        """Looks for the Chords EEG stream. Returns True if found."""
        if self.inlet is not None:
            return True
        # resolve_streams waits and collects ALL the streams (resolve_byprop stops at the first one)
        streams = []
        deadline = time.monotonic() + timeout
        while not streams and time.monotonic() < deadline:
            streams = [s for s in pylsl.resolve_streams(wait_time=1.5) if s.type() == config.STREAM_TYPE]
            if config.SOURCE:                # forced choice (e.g. the simulator in the tests)
                streams = [s for s in streams if s.source_id() == config.SOURCE]
        if not streams:
            return False
        streams.sort(key=lambda s: s.name() != config.STREAM_NAME)    # the ones named like Chords first
        # clocksync + dejitter: regular times even if Bluetooth delivers 10 samples at a time
        flags = pylsl.proc_clocksync | pylsl.proc_dejitter | pylsl.proc_monotonize
        inlet, info = self._choose(streams, flags)
        self.inlet = inlet
        self.info = info
        self.fs = float(info.nominal_srate() or config.NOMINAL_RATE)
        self.n_channels = info.channel_count()
        n = int(self._buffer_seconds * self.fs)
        self._T = np.zeros(n)
        self._X = np.zeros((n, self.n_channels))
        return True

    @staticmethod
    def _choose(streams, flags):
        """With several streams, takes the first one that really sends data.

        Chords keeps its stream visible even when the board disconnects: without this check
        the app could attach to an empty stream."""
        if len(streams) == 1:
            return pylsl.StreamInlet(streams[0], max_buflen=360, processing_flags=flags), streams[0]
        for info in streams:
            inlet = pylsl.StreamInlet(info, max_buflen=360, processing_flags=flags)
            _, times = inlet.pull_chunk(timeout=1.0, max_samples=1024)
            if times:
                return inlet, info
            inlet.close_stream()
        # none sends data: use the first one, and the signal check will say that no data arrives
        return pylsl.StreamInlet(streams[0], max_buflen=360, processing_flags=flags), streams[0]

    def info_dict(self):
        """Stream description saved in info.json (the keys are part of the data format)."""
        if self.info is None:
            return None
        return {
            "nome": self.info.name(),
            "tipo": self.info.type(),
            "canali": self.info.channel_count(),
            "freq_nominale": self.info.nominal_srate(),
            "id_sorgente": self.info.source_id(),
            "computer": self.info.hostname(),
        }

    # ------------------------------------------------------------------ reading thread
    def start(self):
        if self.inlet is None or self._running:
            return
        self._running = True
        self._thread = threading.Thread(target=self._loop, name="lsl-reader", daemon=True)
        self._thread.start()

    def stop(self):
        self._running = False
        if self._thread is not None:
            self._thread.join(timeout=2)
            self._thread = None

    def _loop(self):
        while self._running:
            try:
                data, times = self.inlet.pull_chunk(timeout=0.05, max_samples=4096)
            except Exception:
                time.sleep(0.1)
                continue
            if not times:
                continue
            T = np.asarray(times, dtype=float)
            X = np.asarray(data, dtype=float).reshape(len(T), -1)
            now = pylsl.local_clock()
            with self._lock:
                n = len(self._T)
                idx = (self._written + np.arange(len(T))) % n
                self._T[idx] = T
                self._X[idx] = X
                self._written += len(T)
                self.total_samples += len(T)
                self.last_arrival = now
                self._arrivals.append((now, self.total_samples))
                while self._arrivals and now - self._arrivals[0][0] > 10:
                    self._arrivals.popleft()
                listeners = list(self._listeners)
            for function in listeners:
                try:
                    function(T, X)
                except Exception as error:  # a broken listener must not stop the reading
                    print(f"[stream] error in a listener: {error}")

    # ------------------------------------------------------------------ listeners
    def add_listener(self, function):
        with self._lock:
            if function not in self._listeners:
                self._listeners.append(function)

    def remove_listener(self, function):
        with self._lock:
            if function in self._listeners:
                self._listeners.remove(function)

    # ------------------------------------------------------------------ recent data
    def latest(self, seconds):
        """Last `seconds` of data: (times, matrix samples x channels)."""
        with self._lock:
            if self._T is None or self._written == 0:
                return np.zeros(0), np.zeros((0, max(self.n_channels, 1)))
            n = len(self._T)
            k = int(min(seconds * self.fs, self._written, n))
            idx = (np.arange(self._written - k, self._written)) % n
            return self._T[idx].copy(), self._X[idx].copy()

    def measured_rate(self):
        """Samples per second really received in the last ~10 s (None if too early)."""
        with self._lock:
            if len(self._arrivals) < 2:
                return None
            (t0, c0), (t1, c1) = self._arrivals[0], self._arrivals[-1]
        if t1 - t0 < 1.0:
            return None
        return (c1 - c0) / (t1 - t0)

    def data_interrupted(self):
        if self.last_arrival is None:
            return True
        return pylsl.local_clock() - self.last_arrival > config.SECONDS_WITHOUT_DATA
