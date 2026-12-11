# Bluetooth protocol of the NPG Lite (Chords BLE firmware)

The same protocol used by Chords-Python (`chordspy/chords_ble.py`). It is implemented in
`eeg-iphone/web/js/board.js` (decoding, used both by Web Bluetooth in Chrome and by the iPhone app) and in
`eeg-iphone/ios/Sources/EEGLab/Board.swift` (connection on the iPhone; the packets are passed to the page as they
arrive).

| Item | Value |
|---|---|
| Device name | starts with `NPG`; `NPG-Lite-6CH:…` = 6 channels, otherwise 3 |
| Service | `4fafc201-1fb5-459e-8fcc-c5c9c331914b` |
| Data characteristic (notify) | `beb5483e-36e1-4688-b7f5-ea07361b26a8` |
| Command characteristic (write) | `0000ff01-0000-1000-8000-00805f9b34fb`: write `START` to start streaming (`STOP` to stop) |
| Sample rate | 500 samples per second per channel (fixed in the firmware) |
| Packet | 10 samples; each sample = 1 counter byte (0-255) + 2 bytes per channel, **big-endian signed** |
| Packet size | 6 channels: 10 × (1 + 12) = **130 bytes**; 3 channels: 10 × (1 + 6) = 70 bytes |
| Packets per second | 50 |

## Decoding

```
for each sample i in 0..9:
    base    = i * (1 + 2 * channels)
    counter = bytes[base]
    value_c = int16_big_endian(bytes[base + 1 + 2c], bytes[base + 2 + 2c])
```

## Lost samples

The counter goes 0 → 255 and starts again. `Receiver` in `board.js` "unrolls" it into a continuous index:

- a jump in the counter = lost samples (one lost packet = 10 lost samples), reported as a gap;
- after a long pause the arrival time tells how many times the counter wrapped around;
- a repeated counter is a duplicate and is discarded; a packet with a wrong length is counted as odd.

Note: the CSV written by Chords-Python's "Start Recording" has no time column and discards the board counter, so
lost samples cannot be seen there. The PC apps therefore record from the LSL stream, and the web/iPhone apps from the
packets with the unrolled counter.

## Sample times

Bluetooth delivers packets with a variable delay and the board clock is not exactly 500 Hz (for example 501 Hz).
`eeg-iphone/web/js/eeglab/stream.js` assigns each sample a time from its index and locks it to the phone clock with
a slow tracking of the drift, so that stimulus times and EEG stay aligned over long sessions (needed for the P300).
`test/test_stream.js` checks it with a simulated board at 499.5, 500 and 501 samples per second.
