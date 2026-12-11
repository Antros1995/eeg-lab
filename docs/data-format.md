# Data format of the sessions

The PC program (`eeg-lab`) and the web/iPhone app (`eeg-iphone`) save sessions in the **same format**, so a session
recorded on the iPhone can be copied into the PC data folder and analysed again with `eeg-lab/reanalyse.py`, and the
Analysis section of the web app can read the sessions of the PC.

**The format keeps Italian names.** Folder names, file names, JSON keys, CSV columns, event names and a few values
(for example `verde`/`giallo`/`rosso`) are in Italian, because they are the format of the first recordings. They are
identifiers, not interface text: the interface itself is in English or Italian. This page translates them.

## Where

| Where | Folder |
|---|---|
| PC | `<root>/data/sessioni/` (change it with the environment variable `EEGLAB_DATA`) |
| iPhone | Files app › On My iPhone › EEG Lab › `sessioni/` |
| Web app in a browser | in memory; every file can be downloaded at the end of the session |

Inside, one folder per session, named `YYYY-MM-DD_HH-MM-SS_<kind>` (local time), plus `indice.csv`.

## Kinds of session (`<kind>`, also `esperimento` in `info.json`)

| Value | App |
|---|---|
| `controllo_segnale` | Signal check |
| `test_fascia` | Headband test |
| `occhi_aperti_chiusi` | Eyes open / closed (PC) |
| `meditazione` | Meditation |
| `riposo` | 5-minute rest (PC) |
| `go_nogo` | Go/NoGo |
| `oddball_p300` | Oddball (P300) |
| `led_alfa` | Virtual LED (alpha) |
| `led_ssvep` | Virtual LED (flashing light) |

## Files of a session

| File | Content |
|---|---|
| `dati_grezzi.csv` | every sample, written while recording. Columns: `lsl_time` (seconds on the clock of the stream: LSL on the PC, the phone clock on the iPhone), `tempo_s` (seconds from the start of the recording), `ch1` … `ch6` (raw ADC counts). |
| `eventi.csv` | every event with its time. Columns: `lsl_time`, `tempo_s` (same clocks as the data), `evento` (name, see below), `dettagli` (free text). |
| `info.json` | description of the session (keys below). |
| `risultati.json` | the numbers computed by the analysis (keys depend on the app). |
| `report.html` | the readable summary, one self-contained offline file. |
| `*.png` | charts (PC). |
| other `.csv` | tables of the analysis (below). |

### `info.json`

| Key | Meaning |
|---|---|
| `esperimento` | kind of session (table above) |
| `titolo` | name of the app, in the language of the moment of the recording |
| `inizio`, `fine` | local date and time, ISO 8601 |
| `durata_s` | duration in seconds |
| `completata` | `true` if the experiment reached the end, `false` if it was stopped |
| `montaggio` | electrode placement: name, description, positions |
| `canali_usati` | channels used by the analysis (1-6) |
| `unita` | unit of the values (raw ADC counts) |
| `flusso` | information about the data stream (name, channels, nominal and measured rate, lost samples) |
| `con_eeg` | `false` if the session was done without the board (Go/NoGo can be done without EEG) |
| `parametri` | settings chosen in the app (duration, number of tones, headband variant…) |
| `controllo_iniziale` | result of the live signal check before the experiment: `stato`, `canali` (per channel), `freq_misurata` |
| `software` | program and version |
| `file` | a short description of every file |
| `campioni_registrati`, `freq_media_registrata` | added when the session is closed |
| `autovalutazione` | meditation on the iPhone: the answers at the end (below) |

### `indice.csv`

One row per session, UTF-8 with BOM. Columns: `data`, `ora`, `esperimento` (the title), `durata_min`,
`completata` (`sì`/`no`), `risultato` (a one-line summary), `cartella` (the folder name).

## Events (`evento` in `eventi.csv`)

| Event | When |
|---|---|
| `inizio_registrazione` | the recording starts |
| `inizio_<phase>`, `fine_<phase>` | start and end of every phase of the experiment |
| `fine_sessione`, `sessione_interrotta` | the session is closed at the end / stopped halfway |
| `dati_interrotti`, `dati_ripresi` | no data arrived for 2 s / data arrived again |
| `tutti_verdi` | signal check: every channel green |
| `beep_ciglia` | headband test: beep asking for a blink |
| `distrazione` | meditation: you noticed a distraction (key or tap); details = progressive number |
| `fine_meditazione` | meditation: the meditation part ends |
| `autovalutazione` | meditation (iPhone): the answers at the end were saved |
| `inizio_blocco_prova`, `inizio_blocco_test`, `fine_blocco_<block>` | Go/NoGo: practice and test blocks |
| `lettera`, `risposta`, `risposta_extra`, `esito` | Go/NoGo: letter shown, response, extra response, outcome of the trial |
| `inizio_toni`, `tono`, `fine_toni`, `conteggio` | Oddball: tones (details = `raro`/`frequente`) and the count you typed |
| `taratura`, `taratura_fallita` | LED: calibration values, or not enough data |
| `led_acceso`, `led_spento` | LED switched on / off |
| `inizio_lampeggio`, `fine_lampeggio` | SSVEP LED: the square starts/stops flashing |

### Phase names

`preparazione` (getting ready), `riposo` (rest), `ciglia` (blinks), `aperti` / `chiusi` (eyes open / closed),
`denti` (clench your teeth), `rilassa` (relax), `meditazione` (meditation), `cal_aperti` / `cal_chiusi` (LED alpha
calibration), `cal_quadrato` / `cal_croce` (SSVEP calibration: look at the square / at the cross), `uso` (free use of
the LED).

## Tables of the analysis

| File | App | Columns |
|---|---|---|
| `qualita_nel_tempo.csv` | Signal check | `secondi`, `canale`, `stato`, `rapporto_50hz`, `rapporto_muscoli`, `ampiezza_eeg` |
| `posizioni.csv` | Headband test | `nome` (snap or pair), `tipo` (`singolo`/`coppia`), `canali`, `stato`, `motivo`, `ronzio` (hum ratio), `muscoli_riposo`, `ampiezza`, `alfa` (alpha closed/open ratio), `picco_hz` (alpha peak), `ciglia` (blink interference), `muscoli` (muscle interference) |
| `minuti.csv` | Meditation | `minuto`, relative band powers `alfa`, `theta`, `beta`, `delta`, `muscoli` (muscle index), `distrazioni`, `qualita`, `motivo` |
| `serie_bande.csv` | Meditation | `tempo_s` and the band series `delta`, `theta`, `alfa`, `beta`, `muscoli` (10 s windows every 5 s) |
| `serie_led.csv` | LED | `tempo_s`, measured value (`potenza_alfa` or the SSVEP score) and its smoothed version, `livello_0_1`, `acceso`, `fase` |
| `prove.csv` | Go/NoGo | `numero`, `tipo` (`go`/`nogo`), `lettera`, `tempo_s`, `tempo_reazione_ms`, `esito` |
| `prove.csv` | Oddball | `tipo` (`raro`/`frequente`), `tempo_s`, `valida` (not rejected), `ampiezza_250_500ms` |
| `medie.csv` | Oddball | `ms`, `media_rari`, `media_frequenti`, `differenza` (averaged responses) |
| `blocchi.csv`, `serie_alfa.csv` | Eyes open / closed (PC) | alpha power per block and over time |

## Values

| Value | Meaning |
|---|---|
| `verde`, `giallo`, `rosso`, `attesa` | traffic light: green, yellow, red, waiting for data |
| `corretta`, `omissione`, `anticipata`, `commissione`, `inibizione_corretta` | Go/NoGo outcomes: correct, missed, anticipated (< 150 ms), pressed on X, correctly withheld |
| `raro`, `frequente` | Oddball tones: rare (high), frequent (low) |
| `sì`, `no` | yes, no |

The quality of a stretch of signal (`analysis.quality()` on the PC, `quality()` in `web/js/eeglab/analysis.js`) is a
dict with `stato`, `motivo` (reason, interface text), `consiglio` (advice, interface text) and the numbers
`deviazione`, `frazione_estremi`, `ampiezza_eeg`, `ampiezza_50hz`, `rapporto_50hz`, `rapporto_muscoli`.

## Self-report after a meditation (`autovalutazione`, iPhone)

| Key | Meaning |
|---|---|
| `concentrazione_1_10` | your rating of the concentration, 1-10 |
| `ore_sonno` | hours slept the night before |
| `caffe_ultime_3_ore` | coffee in the last 3 hours: `sì` / `no` |
| `note` | free notes |

## Main keys of `risultati.json` for a meditation

`durata_s`, `distrazioni`, `primo_terzo` / `ultimo_terzo` (relative bands and muscle index in the first and last third), `minuti`
(the rows of `minuti.csv`), `minuti_con_muscoli_tesi`, `somiglianza_beta_muscoli` (correlation between beta and
the muscle index: when it is high, "beta" is mostly muscle tension), `attorno_distrazioni` (`alfa_prima`,
`alfa_dopo`), `ritmo_dominante_hz`.
