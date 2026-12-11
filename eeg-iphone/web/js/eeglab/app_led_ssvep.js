// 8. Virtual LED (flashing light, SSVEP) (eeg-lab/eeglab/apps/led_ssvep.py): look at the flashing square and the
// LED lights up. The flashing frequency depends on how many times per second the screen refreshes (measured when
// the app opens): refresh / (2N), close to 15 Hz, outside the alpha band.

import { el, switchRow } from "./base.js";
import { makeLed, LedWindow } from "./led.js";
import { chooseFrequency, ledSsvepValue } from "./measures.js";
import { tr } from "../lang.js";

const TYPICAL_REFRESH = [50, 60, 75, 90, 100, 120, 144];

/** How many times per second the screen refreshes (median of the intervals between frames). */
function measureRefresh(frames = 50) {
  return new Promise((resolve) => {
    const times = [];
    const step = (ts) => {
      times.push(ts);
      if (times.length < frames) requestAnimationFrame(step);
      else {
        const d = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
        const raw = 1000 / d[d.length >> 1];
        resolve(TYPICAL_REFRESH.reduce((m, r) => (Math.abs(r - raw) < Math.abs(m - raw) ? r : m)));
      }
    };
    requestAnimationFrame(step);
  });
}

/** Cross on the left, flashing square on the right, LED at the top in the centre (Flasher on the PC). */
function makeFlasher(frequency, refresh) {
  const root = el(null, "div", "ssvep");
  const led = makeLed("led-small");
  root.appendChild(led);
  const row = el(root, "div", "ssvep-row");
  el(row, "div", "ssvep-cross", "+");
  const square = el(row, "div", "ssvep-square");
  const framesPerHalfPeriod = Math.max(1, Math.round(refresh / (2 * frequency)));
  const frameDuration = 1000 / refresh;
  let raf = null;
  let t0 = 0;
  let white = null;
  root.active = false;
  root.set = led.set;
  root.start = () => {
    if (root.active) return;
    root.active = true;
    root.classList.add("active");
    t0 = performance.now();
    const step = (ts) => {
      if (!root.active) return;
      // frame number (from the time, so a lost frame does not shift the frequency)
      const n = Math.round((ts - t0) / frameDuration);
      const w = Math.floor(n / framesPerHalfPeriod) % 2 === 0;
      if (w !== white) {
        white = w;
        square.style.background = w ? "#fff" : "#000";
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  root.stop = () => {
    root.active = false;
    root.classList.remove("active");
    if (raf) cancelAnimationFrame(raf);
    white = null;
    square.style.background = "";
  };
  return root;
}

class LedSsvep extends LedWindow {
  KIND = "led_ssvep";
  TITLE = tr("Virtual LED (flashing light)", "LED virtuale (luce lampeggiante)");
  SUBTITLE = tr("Look at the flashing square: the brain responds at the same frequency and the LED lights up.",
    "Fissa il quadrato che lampeggia: il cervello risponde alla stessa frequenza e il LED si accende.");
  VALUE_NAME = "risposta_ssvep";
  LOW_PHASE = "cal_croce";
  HIGH_PHASE = "cal_quadrato";
  SKIP_S = 2.0;

  open() {
    this.refresh = 60;
    this.frequency = chooseFrequency(this.refresh);
    super.open();
    measureRefresh().then((r) => {
      this.refresh = r;
      this.frequency = chooseFrequency(r);
      const note = this.root.querySelector(".ssvep-frequency");
      if (note) note.innerHTML = this._frequencyText();
    });
    return this;
  }

  _frequencyText() {
    const r = this.refresh.toFixed(0);
    const f = this.frequency.toFixed(2);
    return tr(`Your screen refreshes ${r} times per second, so the square will flash <b>${f} times per second</b> ` +
      "(outside the alpha band, so it is not confused with relaxation).",
    `Il tuo schermo si aggiorna ${r} volte al secondo, quindi il quadrato lampeggerà <b>${f} volte al secondo</b> ` +
      "(fuori dalla banda alfa, per non confondersi con il rilassamento).");
  }

  instructionsHtml() {
    return tr(`
    <div class="eb-danger">
    <b>⚠ Warning: flashing lights</b><br>
    Flashing lights can trigger seizures in people with <b>photosensitive epilepsy</b>.
    <b>Do not do this test</b> if you or anyone in your family have had epileptic seizures, fainting or discomfort
    with flashing lights, video games or clubs. If during the test you get a headache, nausea, strange vision,
    twitching or feel unwell: <b>tap Stop and stop immediately</b>, and look away from the screen.
    </div>
    <h3>What it is for</h3>
    <p>When you look at a light that flashes at a fixed rhythm, the back of the brain "vibrates" at the
    same frequency (it is called <b>SSVEP</b>). Looking for that frequency in the signal is enough to know whether
    you are looking at the square: it is the most reliable way to control something with EEG, without moving
    anything.</p>
    <h3>What you will do</h3>
    <ol>
    <li>On the screen: a <b>cross on the left</b>, a <b>square on the right</b> and the <b>LED at the top</b>.</li>
    <li><b>Calibration (about 1 minute)</b>: the square starts flashing. One beep = <b>look at the square</b>;
    two beeps = <b>look at the cross</b>. Twice each, 15 seconds at a time.</li>
    <li><b>Free use</b>: look at the square to switch the LED on, at the cross to switch it off.</li>
    </ol>
    <h3>Tips</h3>
    <ul>
    <li>Hold the iPhone in landscape, resting, 30-40 cm from your eyes, with medium brightness. Room not too dark.</li>
    <li>Fix your gaze on the centre of the square, without straining your eyes. The LED reacts with a 1-2 second delay.</li>
    <li>The best signal is at the back (neck): the response to light starts in the back of the brain.</li>
    </ul>
    <p class="eb-muted ssvep-frequency">${this._frequencyText()}</p>`, `
    <div class="eb-danger">
    <b>⚠ Avvertenza: luci lampeggianti</b><br>
    Le luci che lampeggiano possono provocare crisi in chi soffre di <b>epilessia fotosensibile</b>.
    <b>Non fare questo test</b> se tu o qualcuno in famiglia avete avuto crisi epilettiche, svenimenti o malesseri
    con luci lampeggianti, videogiochi o discoteche. Se durante il test hai mal di testa, nausea, vista strana,
    contrazioni o ti senti male: <b>tocca Interrompi e smetti subito</b>, e guarda lontano dallo schermo.
    </div>
    <h3>A cosa serve</h3>
    <p>Quando guardi una luce che lampeggia a un ritmo fisso, la parte posteriore del cervello "vibra" alla
    stessa frequenza (si chiama <b>SSVEP</b>). Basta cercare quella frequenza nel segnale per sapere se stai
    guardando il quadrato: è il modo più affidabile di controllare qualcosa con l'EEG, senza muovere niente.</p>
    <h3>Cosa farai</h3>
    <ol>
    <li>Sullo schermo: una <b>croce a sinistra</b>, un <b>quadrato a destra</b> e il <b>LED in alto</b>.</li>
    <li><b>Taratura (circa 1 minuto)</b>: il quadrato inizia a lampeggiare. Un beep = <b>guarda il quadrato</b>;
    due beep = <b>guarda la croce</b>. Due volte ciascuno, 15 secondi alla volta.</li>
    <li><b>Uso libero</b>: guarda il quadrato per accendere il LED, la croce per spegnerlo.</li>
    </ol>
    <h3>Consigli</h3>
    <ul>
    <li>Tieni l'iPhone in orizzontale, appoggiato, a 30-40 cm dagli occhi, con la luminosità media. Stanza non troppo buia.</li>
    <li>Fissa il centro del quadrato, senza sforzare la vista. Il LED reagisce con 1-2 secondi di ritardo.</li>
    <li>Il segnale migliore è dietro (nuca): la risposta alla luce nasce nella parte posteriore del cervello.</li>
    </ul>
    <p class="eb-muted ssvep-frequency">${this._frequencyText()}</p>`);
  }

  createOptions(panel) {
    this.confirm = switchRow(panel, tr("I confirm: neither I nor my family have ever had epileptic seizures or discomfort " +
      "with flashing lights",
    "Confermo: né io né la mia famiglia abbiamo mai avuto crisi epilettiche o malesseri con luci lampeggianti"), false);
    this.confirm.addEventListener("change", () => this.refreshStartButton());
    return super.createOptions(panel);
  }

  canStart() {
    return !!this.confirm?.checked;
  }

  readOptions() {
    super.readOptions();
    Object.assign(this.parameters, { frequenza_lampeggio_hz: Number(this.frequency.toFixed(3)),
      refresh_schermo_hz: this.refresh, conferma_fotosensibilita: true });
  }

  makeLed() {
    return makeFlasher(this.frequency, this.refresh);
  }

  calibrationPhases() {
    const phases = [{ name: "preparazione", duration: 10, text: tr("The square will flash soon", "Tra poco il quadrato lampeggia"),
      subtext: tr("One beep = look at the SQUARE · two beeps = look at the CROSS",
        "Un beep = guarda il QUADRATO · due beep = guarda la CROCE"), centre: this.led }];
    for (let k = 0; k < 2; k++) {
      phases.push({ name: "cal_quadrato", duration: 15, text: tr("Look at the SQUARE", "Guarda il QUADRATO"),
        subtext: tr("Fix the centre of the square on the right", "Fissa il centro del quadrato a destra"),
        sound: "beep", centre: this.led, details: `ripetizione ${k + 1}` });
      phases.push({ name: "cal_croce", duration: 15, text: tr("Look at the CROSS", "Guarda la CROCE"),
        subtext: tr("Fix the cross on the left", "Fissa la croce a sinistra"),
        sound: "double", centre: this.led, details: `ripetizione ${k + 1}` });
    }
    return phases;
  }

  usePhase(minutes) {
    return { name: "uso", duration: minutes * 60, text: tr("Light up the LED", "Accendi il LED"),
      subtext: tr("Look at the square to switch it on, at the cross to switch it off",
        "Guarda il quadrato per accenderlo, la croce per spegnerlo"), sound: "beep", centre: this.led };
  }

  phaseStarted(phase) {
    if ((phase.name.startsWith("cal_") || phase.name === "uso") && !this.led.active) {
      this.led.start();
      this.session.event("inizio_lampeggio", `${this.frequency.toFixed(3)} Hz`);
    }
    super.phaseStarted(phase);
  }

  stopExperiment() {
    if (this.led?.active) {
      this.led.stop();
      this.session?.event("fine_lampeggio");
    }
    super.stopExperiment();
  }

  computeValue(x) {
    return ledSsvepValue(x, this.frequency);
  }

  resultExplanationHtml() {
    const f = this.frequency.toFixed(2);
    const where = this.source.nome;
    return "<p style='color:#888'>" + tr(`The LED follows how much the flash frequency (${f} Hz) and its double stand ` +
      `out in the spectrum of <b>${where}</b> compared with the nearby frequencies, over the last 2 seconds. If the ` +
      "calibration is poor: move closer to the screen, increase the brightness and check the headband at the back.",
    `Il LED segue quanto la frequenza del lampeggio (${f} Hz) e la sua doppia sporgono nello spettro di ` +
      `<b>${where}</b> rispetto alle frequenze vicine, negli ultimi 2 secondi. Se la taratura è scarsa: avvicinati ` +
      "allo schermo, aumenta la luminosità e controlla la fascia dietro.") + "</p>";
  }
}

export function open(body, context) {
  return new LedSsvep(body, context).open();
}
