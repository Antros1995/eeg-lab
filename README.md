# EEG Lab

A personal, open-source EEG lab built around the **[Neuro PlayGround Lite](https://docs.upsidedownlabs.tech/)**
(NPG Lite) board by Upside Down Labs: guided experiments, signal-quality checks, meditation tracking and simple
neurofeedback, on a **Windows PC** and on an **iPhone** (no PC needed during the recording).

> ⚠️ **Not a medical device.** Everything here is for personal, non-diagnostic experiments: compare yourself with
> yourself under different conditions. Read [docs/safety.md](docs/safety.md) before putting electrodes on.

The interface speaks **English or Italian**, following the language of the phone or the PC.

## What is inside

| Folder | What it is |
|---|---|
| [`eeg-lab/`](eeg-lab/README.md) | **PC program** (Python). Nine apps that appear as tiles on the [Chords-Python](https://github.com/upsidedownlabs/Chords-Python) page: signal check, headband test, eyes open/closed, meditation, 5-minute rest, Go/NoGo, Oddball (P300), virtual LED with alpha waves, virtual LED with a flashing light (SSVEP). |
| [`eeg-iphone/`](eeg-iphone/README.md) | **iPhone app** and **web app**. One HTML/JavaScript interface (`web/`) that runs in Chrome on the PC (Web Bluetooth) and inside a small Swift shell on the iPhone (CoreBluetooth). It contains the Chords apps rewritten in JavaScript, the "My EEG Lab" experiments for the 6-channel headband, and an Analysis section to study your meditations over time. |
| [`docs/`](docs) | Hardware and wiring, Bluetooth protocol of the board, data format of the sessions, iPhone build, safety. |

```
NPG Lite ──BLE──► Chords-Python ──LSL──► eeg-lab (PC, Python)
NPG Lite ──BLE──► eeg-iphone/web (Chrome on the PC, or the iPhone app)
```

Both sides save sessions in the **same format** (one folder per session with raw data, events, settings, results
and an HTML report), so a session recorded on the iPhone can be analysed again on the PC.

## Highlights

- **Live signal check before every experiment**: a traffic light per channel (flat, saturated, too weak to be
  touching the skin, board interference at 16.5 Hz, mains hum, muscle tension), with advice on what to fix.
- **Dry 6-channel headband**: a 3-minute test finds which snap, or which pair of snaps, gives usable alpha waves.
- **Meditation**: band powers over time, a separate muscle-tension curve (so jaw tension is not mistaken for
  "beta" activity), distractions marked with a key or a tap, an interactive offline report.
- **Analysis section** (web/iPhone): estimated states moment by moment relative to *your* usual values, trends
  across sessions, what the waves do in the seconds before you notice a distraction, side-by-side comparisons.
- **Attention tasks**: Go/NoGo and an auditory oddball with P300 averaging and artefact rejection, with sample times
  locked to the phone clock (the board clock drift is corrected).
- **Verified against the originals**: the JavaScript versions of the Chords apps and of the PC analyses are
  checked against the original Python code on the same signals (`cd eeg-iphone; npm test`, 43 tests).

## Quick start

**PC program** (Windows, Python 3.12): see [eeg-lab/README.md](eeg-lab/README.md).

**Web app in Chrome** (no installation besides Python):

```powershell
python eeg-iphone\tools\web_server.py
```

It opens http://127.0.0.1:5057. Choose **Simulator** to try everything without a board, or **Bluetooth** to connect
the NPG Lite (Chrome or Edge; close Chords first, the board accepts one connection at a time).

**iPhone app**: built on Windows with [xtool](https://github.com/xtool-org/xtool) in WSL, see
[docs/iphone-build.md](docs/iphone-build.md).

## Hardware used

- Upside Down Labs **NPG Lite** (ESP32-C6) with the **VibZ+ Playmate** add-on (6 channels), firmware **Chords BLE**.
- Upside Down Labs **Brain BioAmp Band – 6 channel** (dry fabric headband), or single-use pre-gelled electrodes.

Details and wiring in [docs/hardware.md](docs/hardware.md). Values are raw ADC counts, not microvolts.

## A note on science

- The theta/beta ratio is **not** a reliable diagnostic marker for attention disorders; nothing here tries to
  diagnose anything.
- The P300 in attention tasks is one of the more robust measures in the literature, but a single consumer channel
  is noisy: treat every number as an experiment on yourself.

## Credits and licence

- The Chords apps in `eeg-iphone/web/js/chords/` are JavaScript ports of
  [Chords-Python](https://github.com/upsidedownlabs/Chords-Python) by Upside Down Labs (MIT). The PC program reuses
  Chords-Python as it is and does not modify its code beyond adding the tiles (removable byte for byte).
- Third-party components and media: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Everything else: [MIT licence](LICENSE).

This is an independent personal project, not affiliated with or endorsed by Upside Down Labs.
