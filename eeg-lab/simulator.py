"""Board simulator: publishes a fake LSL stream, identical to the one from Chords.

It is for trying the apps without electrodes (and without Chords). Do NOT use it while Chords is connected,
otherwise the apps might read the wrong stream.

Usage:
    python simulator.py                 # alpha going up and down every 30 s
    python simulator.py --period 20     # changes every 20 s
    python simulator.py --hum 40        # a lot of 50 Hz hum (to see the red traffic light)
    python simulator.py --headband      # 6 connected channels, like the headband
Ctrl+C to stop.
"""
import argparse
import time

import numpy as np
from pylsl import StreamInfo, StreamOutlet

FS = 500
CHANNELS = 6
BLOCK = 10          # like Bluetooth: 10 samples at a time, every 20 ms


def main():
    parser = argparse.ArgumentParser(description="Fake EEG stream for trying the apps")
    parser.add_argument("--period", type=float, default=30.0, help="seconds between high and low alpha")
    parser.add_argument("--hum", type=float, default=3.0, help="amplitude of the 50 Hz hum on channel 1")
    parser.add_argument("--ssvep", type=float, default=0.0, help="frequency of a fake SSVEP response (0 = none)")
    parser.add_argument("--seconds", type=float, default=0.0, help="stop after N seconds (0 = never)")
    parser.add_argument("--headband", action="store_true",
                        help="6 channels all connected as with the headband: strong alpha at the back (CH4-6), "
                             "weak at the front")
    args = parser.parse_args()

    info = StreamInfo("BioAmpDataStream", "EXG", CHANNELS, FS, "float32", "UDL-SIMULATORE")
    outlet = StreamOutlet(info)
    print(f"Simulator running: {CHANNELS} channels at {FS} Hz. High/low alpha every {args.period:.0f} s. "
          f"Ctrl+C to stop.")
    rng = np.random.default_rng()
    brown = np.zeros(CHANNELS)
    n = 0
    start = time.perf_counter()
    try:
        while True:
            t = (n + np.arange(BLOCK)) / FS
            high = (t // args.period) % 2 == 1
            alpha = np.where(high, 30.0, 8.0) * np.sin(2 * np.pi * 10.0 * t)
            block = np.empty((BLOCK, CHANNELS))
            for k in range(BLOCK):
                brown = 0.985 * brown + rng.normal(0, 3.0, CHANNELS)
                block[k] = brown + rng.normal(0, 4.0, CHANNELS)
            if args.headband:
                # all the channels share the same negative (CN): part of the signal is common to all of them
                common = rng.normal(0, 3.0, BLOCK)[:, None]
                alpha_weight = np.array([0.35, 0.3, 0.35, 1.0, 1.1, 0.9])      # weak forehead, strong neck
                phase = np.array([0.0, 0.2, 0.4, 0.0, 0.3, 0.6])
                wave = np.where(high, 30.0, 8.0)[:, None] * np.sin(2 * np.pi * 10.0 * t[:, None] + phase)
                block += common + wave * alpha_weight + args.hum * np.sin(2 * np.pi * 50 * t)[:, None]
            else:
                block[:, 0] += alpha + args.hum * np.sin(2 * np.pi * 50 * t)
                block[:, 1:] += 60.0 * np.sin(2 * np.pi * 50 * t)[:, None]   # unconnected channels: only hum
            if args.ssvep:
                block[:, 0] += np.where(high, 6.0, 0.0) * np.sin(2 * np.pi * args.ssvep * t)
            block += 2048
            outlet.push_chunk(np.round(block).tolist())
            n += BLOCK
            if args.seconds and n / FS >= args.seconds:
                break
            wait = start + n / FS - time.perf_counter()
            if wait > 0:
                time.sleep(wait)
    except KeyboardInterrupt:
        pass
    print("Simulator stopped.")


if __name__ == "__main__":
    main()
