# Hardware

## What was used

| Part | Notes |
|---|---|
| **Neuro PlayGround Lite (NPG Lite)** by Upside Down Labs | ESP32-C6 (Wi-Fi 6, BLE 5, USB-C), 12-bit ADC, 400 mAh LiPo battery in a 3D-printed case. |
| **VibZ+ Playmate** add-on | Brings the board to **6 channels**; also has a vibration motor and a buzzer. |
| Firmware **Chords BLE** | Flashed with the web flasher: https://upsidedownlabs.github.io/NPG-Lite-Flasher-Web/ (Chrome: *Connect Device* → *Chords BLE* → *Flash Firmware*). With this firmware the board sends 6 channels at 500 samples per second. |
| **Brain BioAmp Band – 6 channel** | Washable elastic headband with 8 metal snaps: 3 on the forehead, 3 on the back of the head, 2 above the ears. Used dry (no gel). |
| Snap cables and pre-gelled electrodes | For montages placed by hand (back of the neck, top of the head, mastoids). The pads are single use. |

After changing firmware, if Bluetooth disconnects immediately: switch the board off and on and reload the page
(Ctrl+F5).

The Bluetooth of the board accepts **one connection at a time**: disconnect Chords Web, Chords-Python or the web app
before connecting another one.

## Electrode connector of the VibZ+ ("Connect 2.54mm BioAmp Cable")

| Row | Pins |
|---|---|
| Upper (positive inputs) | REF, CN, A0P, A1P, A2P, A3P, A4P, A5P |
| Lower (negative inputs) | REF, CN, A0N, A1N, A2N, A3N, A4N, A5N |

- A0 = CH1 … A5 = CH6. **REF** = common reference. **CN** = common negative.
- Under the VibZ+ there are **6 switches** ("FLIP THE SWITCH FOR COMMON NEGATIVE"), one per channel (A0N … A5N).
  Each one chooses whether that channel uses its own negative input (AxN) or the common negative CN. They are moved
  with a fingernail; no wiring is needed. The labelling does not say which side is "common": check it with the live
  signal check (a channel that stays red usually means its switch is on the wrong side).

## Montages

### Single channel, placed by hand (PC apps)

Always the same three cables of channel 1:

| Pin | Where |
|---|---|
| A0N | left mastoid (the bone behind the left ear) |
| REF | right mastoid |
| A0P | **back of the neck**, on the midline just below the hairline (alpha waves, meditation, LED) — or **top of the head (Cz)**, halfway between the root of the nose and the bump at the back of the head and halfway between the ears (P300, Go/NoGo) |

### 6-channel headband (iPhone app and the PC "Headband test")

All 6 switches on **common negative**. Fixed layout:

| Snap | Pin | Channel |
|---|---|---|
| Forehead left / centre / right | A0P / A1P / A2P | CH1 / CH2 / CH3 |
| Back left / centre / right | A3P / A4P / A5P | CH4 / CH5 / CH6 |
| Above the left ear | CN | common negative |
| Above the right ear | REF | reference |

No adhesive pad is needed. The back snaps have to get through the hair: move the hair from under the snaps and press
the headband gently. The **Headband test** app tries all 6 snaps and the 15 pairs (one snap minus another) in about
3 minutes and tells you which one to use for meditation.

## What a channel that touches nothing looks like

A channel that is not touching the body is **not flat**: it shows the noise of the board (an amplitude of about
0.4-3 ADC counts) with an electronic interference at **16.5 Hz** (and 33 Hz, 66 Hz). In a naive spectrum this ends
up in the "beta" band and looks like muscle tension. The signal check therefore marks a channel red as
"signal too weak" below 4 counts (a real EEG with pre-gelled electrodes was 11-18 counts) and detects the 16.5 Hz
peak explicitly.

## Units

The values are **raw ADC counts** of the 12-bit converter (observed range 0 to about 3270), not microvolts: the
conversion factor of the front end is not applied anywhere. Compare sessions with each other, not with the
microvolt values of the literature.
