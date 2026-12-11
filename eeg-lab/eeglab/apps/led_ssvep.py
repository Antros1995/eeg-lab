"""8. Virtual LED (flashing light, SSVEP): look at the flashing square and the LED lights up."""
import time

import numpy as np
from PyQt5.QtCore import QPointF, QRectF, Qt, QTimer
from PyQt5.QtGui import QBrush, QColor, QFont, QPainter, QPen, QRadialGradient
from PyQt5.QtWidgets import QApplication, QCheckBox, QHBoxLayout, QVBoxLayout, QWidget

from .. import analysis, config, montages
from ..base import Phase, run_app
from ..lang import tr
from .led_alpha import LedWindow

TARGET_FREQ = 15.0     # Hz: outside the alpha band (8-12) so it is not confused with relaxation


def choose_frequency(refresh):
    """Flash frequency the screen can produce regularly (refresh / even number of frames)."""
    candidates = [refresh / (2 * n) for n in range(1, 13)]
    valid = [f for f in candidates if 13.5 <= f <= 20.5]
    if not valid:
        return TARGET_FREQ
    return min(valid, key=lambda f: abs(f - TARGET_FREQ))


class Flasher(QWidget):
    """Cross on the left, flashing square on the right, LED at the top in the middle."""

    def __init__(self, frequency, parent=None):
        super().__init__(parent)
        self.frequency = frequency
        self.active = False
        self.white = False
        self.level = 0.0
        self.on = False
        self.message = ""
        self.setMinimumHeight(320)
        self._t0 = 0.0
        self._timer = QTimer(self)
        self._timer.setTimerType(Qt.PreciseTimer)
        self._timer.timeout.connect(self._step)

    def start(self):
        if not self.active:
            self.active = True
            self._t0 = time.perf_counter()
            self._timer.start(2)

    def stop(self):
        self.active = False
        self._timer.stop()
        self.white = False
        self.update()

    def _step(self):
        white = int((time.perf_counter() - self._t0) * 2 * self.frequency) % 2 == 0
        if white != self.white:
            self.white = white
            self.update()

    def set(self, level=None, on=None, message=None):
        if level is not None:
            self.level = max(0.0, min(1.0, float(level)))
        if on is not None:
            self.on = bool(on)
        if message is not None:
            self.message = message
        self.update()

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        # cross on the left
        f = QFont()
        f.setPixelSize(70)
        f.setBold(True)
        p.setFont(f)
        p.setPen(QColor(config.COLOR_TEXT))
        p.drawText(QRectF(w * 0.08, h * 0.35, w * 0.16, h * 0.5), Qt.AlignCenter, "+")
        # square on the right
        side = min(h * 0.55, w * 0.2)
        square = QRectF(w * 0.80 - side / 2, h * 0.60 - side / 2, side, side)
        if self.active:
            p.setPen(Qt.NoPen)
            p.setBrush(QColor("white") if self.white else QColor("black"))
        else:
            p.setPen(QPen(QColor(config.COLOR_TEXT_DIM), 2))
            p.setBrush(QColor("#2a3040"))
        p.drawRect(square)
        # LED at the top in the middle
        r = min(w, h) * 0.12
        c = QPointF(w / 2, r + 14)
        if self.on:
            halo = QRadialGradient(c, r * 1.7)
            halo.setColorAt(0, QColor(255, 214, 80, 200))
            halo.setColorAt(1, QColor(255, 214, 80, 0))
            p.setPen(Qt.NoPen)
            p.setBrush(QBrush(halo))
            p.drawEllipse(c, r * 1.7, r * 1.7)
            colour = QColor(255, 220, 90)
        else:
            v = int(60 + 90 * self.level)
            colour = QColor(v, v, int(v * 0.8))
        p.setPen(QPen(QColor("#11141b"), 3))
        p.setBrush(colour)
        p.drawEllipse(c, r, r)
        bar = QRectF(w / 2 - r, c.y() + r + 10, 2 * r, 8)
        p.setPen(Qt.NoPen)
        p.setBrush(QColor(config.COLOR_PANEL))
        p.drawRoundedRect(bar, 4, 4)
        p.setBrush(QColor(config.COLOR_YELLOW if self.on else config.COLOR_ACCENT))
        p.drawRoundedRect(QRectF(bar.x(), bar.y(), bar.width() * self.level, 8), 4, 4)
        if self.message:
            f.setPixelSize(15)
            f.setBold(False)
            p.setFont(f)
            p.setPen(QColor(config.COLOR_TEXT))
            p.drawText(QRectF(0, bar.y() + 12, w, 22), Qt.AlignCenter, self.message)
        p.end()


class LedSsvep(LedWindow):
    KIND = "led_ssvep"
    TITLE = tr("Virtual LED (flashing light)", "LED virtuale (luce lampeggiante)")
    SUBTITLE = tr("Look at the flashing square: the brain responds at the same frequency and the LED lights up.",
                  "Fissa il quadrato che lampeggia: il cervello risponde alla stessa frequenza e il LED si accende.")
    MONTAGE = montages.NECK
    VALUE_NAME = "risposta_ssvep"
    LOW_PHASE = "cal_croce"
    HIGH_PHASE = "cal_quadrato"
    SKIP_S = 2.0

    def _prepare_frequency(self):
        if getattr(self, "frequency", None) is None:
            screen = QApplication.primaryScreen()
            self.refresh = float(screen.refreshRate()) if screen else 60.0
            self.frequency = choose_frequency(self.refresh)

    def instructions_html(self):
        self._prepare_frequency()
        return tr(f"""
        <div style='background:#4a1f1f; border-radius:8px; padding:10px 14px; margin-bottom:10px'>
        <b style='color:#ff8a80; font-size:17px'>⚠ Warning: flashing lights</b><br>
        Flashing lights can trigger seizures in people with <b>photosensitive epilepsy</b>.
        <b>Do not do this test</b> if you or anyone in your family have had epileptic seizures, fainting or discomfort
        with flashing lights, video games or clubs. If during the test you get a headache, nausea, strange vision,
        twitching or feel unwell: <b>press Esc and stop immediately</b>, and look away from the screen.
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
        <li>Sit at your usual distance from the screen, with medium brightness. Room not too dark.</li>
        <li>Fix your gaze on the centre of the square, without straining your eyes. The LED reacts with a 1-2 second delay.</li>
        </ul>
        <p style='color:#b8c0d0'>Your screen refreshes {self.refresh:.0f} times per second, so the square
        will flash <b>{self.frequency:.2f} times per second</b> (outside the alpha band, so it is not confused with
        relaxation).</p>
        """, f"""
        <div style='background:#4a1f1f; border-radius:8px; padding:10px 14px; margin-bottom:10px'>
        <b style='color:#ff8a80; font-size:17px'>⚠ Avvertenza: luci lampeggianti</b><br>
        Le luci che lampeggiano possono provocare crisi in chi soffre di <b>epilessia fotosensibile</b>.
        <b>Non fare questo test</b> se tu o qualcuno in famiglia avete avuto crisi epilettiche, svenimenti o malesseri
        con luci lampeggianti, videogiochi o discoteche. Se durante il test hai mal di testa, nausea, vista strana,
        contrazioni o ti senti male: <b>premi Esc e smetti subito</b>, e guarda lontano dallo schermo.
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
        <li>Siediti alla solita distanza dallo schermo, con la luminosità media. Stanza non troppo buia.</li>
        <li>Fissa il centro del quadrato, senza sforzare la vista. Il LED reagisce con 1-2 secondi di ritardo.</li>
        </ul>
        <p style='color:#b8c0d0'>Il tuo schermo aggiorna {self.refresh:.0f} volte al secondo, quindi il quadrato
        lampeggerà <b>{self.frequency:.2f} volte al secondo</b> (fuori dalla banda alfa, per non confondersi con il
        rilassamento).</p>
        """)

    def build_options(self, layout):
        container = QWidget()
        container.setObjectName("container")
        column = QVBoxLayout(container)
        column.setContentsMargins(0, 0, 0, 0)
        self.confirm = QCheckBox(tr("I confirm: neither I nor my family have ever had epileptic seizures or discomfort "
                                    "with flashing lights",
                                    "Confermo: né io né la mia famiglia abbiamo mai avuto crisi epilettiche o "
                                    "malesseri con luci lampeggianti"))
        self.confirm.stateChanged.connect(lambda _: self.update_start_button())
        column.addWidget(self.confirm)
        row = QHBoxLayout()
        super().build_options(row)
        column.addLayout(row)
        layout.addWidget(container, 1)
        return True

    def can_start(self):
        return hasattr(self, "confirm") and self.confirm.isChecked()

    def read_options(self):
        super().read_options()
        self.parameters.update({"frequenza_lampeggio_hz": round(self.frequency, 3),
                                "refresh_schermo_hz": self.refresh, "conferma_fotosensibilita": True})

    def make_led(self):
        return Flasher(self.frequency)

    def calibration_phases(self):
        phases = [Phase("preparazione", 10, tr("The square will flash soon", "Tra poco il quadrato lampeggia"),
                        tr("One beep = look at the SQUARE · two beeps = look at the CROSS · Esc to stop",
                           "Un beep = guarda il QUADRATO · due beep = guarda la CROCE · Esc per fermare"),
                        centre=self.led)]
        for k in range(2):
            phases.append(Phase("cal_quadrato", 15, tr("Look at the SQUARE", "Guarda il QUADRATO"),
                                tr("Fix the centre of the square on the right", "Fissa il centro del quadrato a destra"),
                                sound="beep", centre=self.led, details=f"ripetizione {k + 1}"))
            phases.append(Phase("cal_croce", 15, tr("Look at the CROSS", "Guarda la CROCE"),
                                tr("Fix the cross on the left", "Fissa la croce a sinistra"), sound="double",
                                centre=self.led, details=f"ripetizione {k + 1}"))
        return phases

    def use_phase(self, minutes):
        return Phase("uso", minutes * 60, tr("Light up the LED", "Accendi il LED"),
                     tr("Look at the square to switch it on, at the cross to switch it off",
                        "Guarda il quadrato per accenderlo, la croce per spegnerlo"),
                     sound="beep", centre=self.led)

    def phase_started(self, phase):
        if phase.name.startswith("cal_") or phase.name == "uso":
            if not self.led.active:
                self.led.start()
                self.session.event("inizio_lampeggio", f"{self.frequency:.3f} Hz")
        super().phase_started(phase)

    def stop_experiment(self):
        if hasattr(self, "led"):
            self.led.stop()
            self.session.event("fine_lampeggio")
        super().stop_experiment()

    def compute_value(self, x, fs):
        f, P = analysis.psd(x, fs, window_s=2.0)
        if f is None:
            return None
        snr1 = analysis.frequency_snr(f, P, self.frequency)
        snr2 = analysis.frequency_snr(f, P, 2 * self.frequency) if 2 * self.frequency < 45 else 1.0
        return float(np.log10(max(snr1, 1e-6)) + 0.5 * np.log10(max(snr2, 1e-6)))

    def result_explanation_html(self):
        return "<p style='color:#888'>" + tr(
            f"The LED follows how much the flash frequency ({self.frequency:.2f} Hz) and its double stand out in the "
            f"spectrum at the back of the neck compared with the nearby frequencies, over the last 2 seconds. If the "
            f"calibration is poor: move closer to the screen, increase the brightness and check the yellow electrode.",
            f"Il LED segue quanto la frequenza del lampeggio ({self.frequency:.2f} Hz) e la sua doppia sporgono nello "
            f"spettro della nuca rispetto alle frequenze vicine, negli ultimi 2 secondi. Se la taratura è scarsa: "
            f"avvicinati allo schermo, aumenta la luminosità e controlla l'elettrodo giallo.") + "</p>"


def main():
    run_app(LedSsvep)


if __name__ == "__main__":
    main()
