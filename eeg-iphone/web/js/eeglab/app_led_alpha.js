// 7. Virtual LED (alpha) (eeg-lab/eeglab/apps/led_alpha.py): it lights up when the alpha waves rise (relaxation).

import { ledAlphaValue } from "./measures.js";
import { LedWindow } from "./led.js";
import { tr } from "../lang.js";

class LedAlpha extends LedWindow {
  KIND = "led_alfa";
  TITLE = tr("Virtual LED (alpha)", "LED virtuale (alfa)");
  SUBTITLE = tr("Training: the LED lights up when you relax and the alpha waves rise.",
    "Allenamento: il LED si accende quando ti rilassi e le onde alfa salgono.");
  VALUE_NAME = "potenza_alfa";
  LOW_PHASE = "cal_aperti";
  HIGH_PHASE = "cal_chiusi";

  instructionsHtml() {
    return tr(`
    <h3>What it is for</h3>
    <p>It is a <b>neurofeedback</b> exercise: you see in real time what your brain is doing. The LED on the screen
    lights up when the <b>alpha waves</b> rise, that is when you are relaxed or close your eyes. With practice
    you learn to recognise that state and reach it on purpose. It also checks that the whole chain
    works, and it is the basis for controlling a real LED in the future.</p>
    <h3>What you will do</h3>
    <ol>
    <li><b>Calibration (about 50 seconds)</b>: 20 s with eyes open looking at the LED, then a beep and 20 s with eyes
    closed, relaxed. This way the program learns <i>your</i> values and puts the threshold halfway.</li>
    <li>Two beeps: open your eyes. The <b>free use</b> starts (duration of your choice): try to light the LED
    by relaxing, even with eyes open. The bar under the LED shows how close you are to the threshold.</li>
    <li>If you keep the sound on, when the LED is on you hear a soft tone: so it works with eyes closed too.</li>
    </ol>
    <h3>Tips</h3>
    <ul>
    <li>The LED reacts with a 1-2 second delay: that is normal, it measures on 2-second windows.</li>
    <li>With eyes open try to "unfocus" your gaze, relax your forehead and breathe slowly.</li>
    <li>Keep still: movements can switch the LED on or off by mistake.</li>
    </ul>`, `
    <h3>A cosa serve</h3>
    <p>È un esercizio di <b>neurofeedback</b>: vedi in tempo reale cosa fa il tuo cervello. Il LED sullo schermo
    si accende quando le <b>onde alfa</b> salgono, cioè quando sei rilassato o chiudi gli occhi. Con la pratica
    impari a riconoscere quello stato e a raggiungerlo apposta. Serve anche a verificare che tutta la catena
    funzioni, ed è la base per controllare in futuro un LED vero.</p>
    <h3>Cosa farai</h3>
    <ol>
    <li><b>Taratura (circa 50 secondi)</b>: 20 s a occhi aperti guardando il LED, poi un beep e 20 s a occhi
    chiusi, rilassato. Così il programma impara i <i>tuoi</i> valori e mette la soglia a metà.</li>
    <li>Due beep: riapri gli occhi. Inizia l'<b>uso libero</b> (durata a scelta): prova ad accendere il LED
    rilassandoti, anche a occhi aperti. La barra sotto il LED mostra quanto sei vicino alla soglia.</li>
    <li>Se tieni il suono attivo, quando il LED è acceso senti un tono leggero: così funziona anche a occhi chiusi.</li>
    </ol>
    <h3>Consigli</h3>
    <ul>
    <li>Il LED reagisce con 1-2 secondi di ritardo: è normale, misura su finestre di 2 secondi.</li>
    <li>A occhi aperti prova a "sfocare" lo sguardo, rilassare la fronte e respirare lentamente.</li>
    <li>Stai fermo: i movimenti possono accendere o spegnere il LED per sbaglio.</li>
    </ul>`);
  }

  computeValue(x) {
    return ledAlphaValue(x);
  }

  calibrationPhases() {
    return [
      { name: "preparazione", duration: 8, text: tr("Look at the LED", "Guarda il LED"),
        subtext: tr("Calibration: 20 s with eyes open, then a beep and 20 s with eyes closed",
          "Taratura: 20 s a occhi aperti, poi un beep e 20 s a occhi chiusi"), centre: this.led },
      { name: "cal_aperti", duration: 20, text: tr("Eyes OPEN", "Occhi APERTI"),
        subtext: tr("Look at the LED, relaxed", "Guarda il LED, rilassato"), sound: "double", centre: this.led },
      { name: "cal_chiusi", duration: 20, text: tr("Eyes CLOSED", "Occhi CHIUSI"),
        subtext: tr("Relax… at the double beep open your eyes", "Rilassati… al doppio beep riapri gli occhi"),
        sound: "beep", centre: this.led },
    ];
  }

  usePhase(minutes) {
    return { name: "uso", duration: minutes * 60, text: tr("Light up the LED", "Accendi il LED"),
      subtext: tr("Relax to make it light up (with eyes closed too: you will hear a sound)",
        "Rilassati per farlo accendere (anche a occhi chiusi: sentirai un suono)"), sound: "double", centre: this.led };
  }

  resultExplanationHtml() {
    const where = this.source.nome;
    return "<p style='color:#888'>" + tr(`The LED follows the alpha power (8-12 Hz) measured on <b>${where}</b> over the ` +
      "last 2 seconds. If in the calibration the difference between eyes open and closed is small (less than 1.3 " +
      "times), fix the headband with the Signal check and try again.",
    `Il LED segue la potenza alfa (8-12 Hz) misurata su <b>${where}</b> negli ultimi 2 secondi. Se nella taratura ` +
      "la differenza tra occhi aperti e chiusi è piccola (meno di 1,3 volte), sistema la fascia con il Controllo " +
      "segnale e riprova.") + "</p>";
  }
}

export function open(body, context) {
  return new LedAlpha(body, context).open();
}
