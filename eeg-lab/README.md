# EEG Lab – PC program

Personal, **non-diagnostic** EEG experiments with the Upside Down Labs **NPG Lite** board. The apps appear as
tiles on the **Chords-Python** page, in a separate section called **"My EEG Lab"**.

The interface follows the language of the PC: **English** or **Italian**. To force one, set the environment variable
`EEGLAB_LANG=en` or `EEGLAB_LANG=it` before starting.

> ⚠️ Safety: never wear electrodes while the board is connected by USB to a computer plugged into the mains.
> Use Bluetooth, and unplug the laptop charger while recording (it also reduces the 50 Hz hum). See
> [../docs/safety.md](../docs/safety.md).

## Installation

Windows 11 and Python **3.12** were used (the Chords dependencies did not work with Python 3.14).
The folder layout expected by the scripts:

```
<root>\
├── Chords-Python\     git clone --depth 1 https://github.com/upsidedownlabs/Chords-Python
├── eegenv\            Python 3.12 virtual environment
├── data\sessioni\     created automatically: all the recorded sessions
└── eeg-lab\           this folder
```

```powershell
cd <root>
py -3.12 -m venv eegenv
eegenv\Scripts\activate
pip install -r Chords-Python\requirements.txt
cd eeg-lab
python install_tiles.py
```

`install_tiles.py` adds the "My EEG Lab" tiles to Chords (see [Updating Chords](#updating-chords-without-losing-the-tiles)).
The data folder can be moved with the environment variable `EEGLAB_DATA`.

## How to use it

1. Run `start_eeg_lab.py` (or a desktop shortcut to it, with `icon.ico`): it starts Chords and opens its page in the
   browser (if Chords is already running, it only opens the page). A console window stays open: leave it open while
   you do the experiments; **closing it stops Chords**.
   ```powershell
   <root>\eegenv\Scripts\python.exe <root>\eeg-lab\start_eeg_lab.py
   ```
   For a shortcut: target `<root>\eegenv\Scripts\python.exe "<root>\eeg-lab\start_eeg_lab.py"`, start in
   `<root>\Chords-Python`, run minimised.
2. On the page: **Bluetooth** → choose the board → **Connect Device**.
3. Scroll down to **My EEG Lab** and press **Launch** on the tile you want.
4. Every app explains what to do and shows a drawing of the head with the place for every electrode.
   The **Watch the live EEG** button (at the bottom, both in the instructions and in the check) opens a window with
   the signal of every channel and, next to it, the bars of the delta/theta/alpha/beta waves: it helps to check calmly
   that everything is placed well (close your eyes, blink, clench your teeth and see what changes). It records
   nothing; while it is open the test does not start by itself. On its own: `python -m eeglab.viewer --headband`
   (from the `eeg-lab` folder, with Chords connected).
   Then comes the **live signal check**: traffic light and signal plot update every half second while you adjust
   the electrodes. If it stays green for 4 seconds it starts by itself; if it is yellow press **Continue**.
   Finally the experiment and the results.

**The "Signal check" is required** every time you put the electrodes on. The others are independent tests:
you can do them in any order.

## The apps and where the electrodes go

The same three cables of channel 1 are always used: **yellow = A0P**, **black = A0N**, **purple = REF**
(the colours are the ones of the author's cables: what matters is the pin). Black always goes behind the left ear
(mastoid), purple behind the right one. Only the **yellow** one moves:

| App | What it does | Duration | Yellow (A0P) |
|---|---|---|---|
| Signal check | Electrode contact and 50 Hz hum, with traffic lights | 1-3 min | where the next test needs it |
| Headband test | Tries the 6 snaps of the headband together and finds the best position | 3 min | headband: see below |
| Eyes open / closed | Alpha wave check guided by beeps | 2-3 min | centre of the back of the neck |
| Meditation | Records the meditation; SPACE when you get distracted; muscle tension curve | 5-30 min | centre of the neck |
| 5-minute rest | The same measurement on different days, with questions about sleep and coffee | 5 min | centre of the neck |
| Go/NoGo | Press for every letter except X: speed, consistency, impulsivity | 5 min | top of the head (optional) |
| Oddball (P300) | Count the high tones: the brain's response to attention | 5-8 min | top of the head |
| Virtual LED (alpha) | The LED lights up when you relax (neurofeedback) | 3-11 min | centre of the neck |
| Virtual LED (flashing light) | The LED lights up when you look at a flashing square (SSVEP) | 3-11 min | centre of the neck |

- **Centre of the back of the neck**: on the midline, just below the hairline.
- **Top of the head (Cz)**: halfway between the root of the nose and the bump at the back of the head, and halfway
  between the ears. Part the hair and hold the electrode down with the headband worn like a hairband.
- **Mastoid**: the hard bone behind the ear, 1-2 cm behind the lobe.

The flashing-light LED **must not be used by photosensitive people** (epilepsy): the app asks for a confirmation.

## The headband (Brain BioAmp Band, 6 channels)

8 snaps: 3 on the forehead, 3 on the back of the head, 2 above the ears (on the bone). The metal snaps of the cables
touch the skin directly: **no gel pads**. Fixed layout (the wire colours do not matter):

| Snap | Pin | Channel |
|---|---|---|
| Forehead left / centre / right | A0P / A1P / A2P | CH1 / CH2 / CH3 |
| Back left / centre / right | A3P / A4P / A5P | CH4 / CH5 / CH6 |
| Above the left ear | CN | common negative |
| Above the right ear | REF | reference |

For the headband the **6 switches** under the VibZ+ board ("FLIP THE SWITCH FOR COMMON NEGATIVE", one per channel:
A0N … A5N) all go to **common negative**: you move them with a fingernail, no wire to connect. If in the live check
only one channel stays red, try moving its switch. Afterwards, put the A0N switch back as before for the apps with
gel pads. The **Headband test** tells you which snap or which pair to use: you can repeat it with the headband
higher/lower or with the skin slightly moistened and compare ("How the headband is placed" box).

## Where the data go

Everything in `<root>\data\sessioni\`, one folder per session (e.g. `2026-12-01_15-30-12_occhi_aperti_chiusi`).
File names, JSON keys and CSV columns are in Italian (the format of the first recordings): they are listed in
[../docs/data-format.md](../docs/data-format.md).

| File | Content |
|---|---|
| `dati_grezzi.csv` | all the samples of the 6 channels with their time, written while you record |
| `eventi.csv` | every event with its time (blocks, stimuli, key presses, LED on…) |
| `info.json` | date, experiment, electrodes, settings, signal quality |
| `risultati.json` | the computed numbers |
| `*.png`, other `.csv` | charts and tables of the analysis |
| `report.html` | the summary to read: open it with a double click. For **meditation** it is interactive: hovering over the charts shows the values explained, the numbered dots are the distractions, "Show the numbers" opens the table |

In addition `<root>\data\sessioni\indice.csv` lists all the sessions with their main result.
If you stop a test halfway, the data recorded up to that moment stay saved.

The EEG values are **raw ADC counts**, not microvolts: compare them between your own sessions, not with studies.

## Redoing the analysis of an old session

When an analysis is improved, the sessions already recorded can be analysed again with the new version. The original
files are not touched: the new results go to a `rianalisi_<date_time>` subfolder.
```powershell
cd <root>\eeg-lab
python reanalyse.py latest meditazione
```
Or with the path of a specific session: `python reanalyse.py <root>\data\sessioni\<folder>`.
For now it works with: eyes open/closed, meditation, rest, headband test.

## If the traffic light says "saturated signal"

The signal hits the limits of the board (0 or about 3270): an electrode lost contact, a cable is pulling or you
moved. Replace the pad with a new one (they are single-use), put it on skin only, check black and purple and the
snaps, secure the cables with a clip, then **do not touch anything for 10-20 seconds**.

## Trying it without the board

With the venv active:
```powershell
cd <root>\eeg-lab
python simulator.py
```
It publishes a fake signal identical to the Chords one (with alpha waves going up and down every 30 s; `--headband`
for 6 connected channels). In another terminal you can open an app directly, for example
`python -m eeglab.apps.eyes`. Do not use it while Chords is connected.

## Updating Chords without losing the tiles

The tiles add only a few lines and 9 small "bridge" files to Chords; the real code is here.

```powershell
cd <root>\eeg-lab
python install_tiles.py --remove
cd ..\Chords-Python
git pull
cd ..\eeg-lab
python install_tiles.py
```
Then reload the Chords page with **Ctrl+F5**. Before every change the script saves a copy of the Chords files
in `chords_backup\`. `--remove` puts the Chords files back byte for byte.

## Structure

```
eeg-lab\
├── start_eeg_lab.py       start with a double click
├── icon.ico               shortcut icon (redrawn by tools\make_icon.py)
├── install_tiles.py       adds/removes the tiles in Chords
├── reanalyse.py           redoes the analysis of a saved session with the current version
├── simulator.py           fake EEG stream for testing
└── eeglab\
    ├── lang.py            English / Italian
    ├── config.py          folders, traffic-light thresholds, frequency bands
    ├── stream.py          reading the Chords LSL stream
    ├── session.py         saving all the files of a session
    ├── analysis.py        spectrum, bands, quality, evoked responses
    ├── montages.py        electrode positions and texts
    ├── base.py            common window: instructions → check → experiment → results
    ├── viewer.py          «Live EEG» window (signal and waves of every channel, records nothing)
    ├── report_web.py      interactive HTML reports (one offline file, no libraries)
    └── apps\              the 9 apps
```
