"""7. Virtual LED (alpha): it lights up when the alpha waves rise (relaxation)."""
import numpy as np
from PyQt5.QtCore import QTimer
from PyQt5.QtWidgets import QCheckBox, QComboBox, QLabel

from .. import analysis, montages, plots
from ..base import ExperimentWindow, Phase, run_app
from ..lang import tr
from ..widgets import Led


class LedWindow(ExperimentWindow):
    """Logic shared by the LEDs: calibration on two conditions, threshold halfway, switching with hysteresis."""
    VALUE_NAME = "valore"         # column name in serie_led.csv (data format)
    LOW_PHASE = "basso"           # calibration phase where the value must be low (LED off)
    HIGH_PHASE = "alto"           # calibration phase where it must be high (LED on)
    SKIP_S = 3.0                  # seconds discarded at the start of every calibration phase
    WINDOW_S = 2.0                # seconds of signal used for every computation
    PERIOD_MS = 250               # how often the LED updates
    MIN_SEPARATION = 0.1          # below this difference (log10) the calibration is not reliable

    def compute_value(self, x, fs):
        raise NotImplementedError

    def calibration_phases(self):
        raise NotImplementedError

    def use_phase(self, minutes):
        raise NotImplementedError

    def make_led(self):
        return Led()

    def build_options(self, layout):
        layout.addWidget(QLabel(tr("Free use after the calibration:", "Uso libero dopo la taratura:")))
        self.duration_choice = QComboBox()
        for minutes in (2, 5, 10):
            self.duration_choice.addItem(f"{minutes} " + tr("minutes", "minuti"), minutes)
        layout.addWidget(self.duration_choice)
        layout.addSpacing(20)
        self.sound_choice = QCheckBox(tr("Soft sound when the LED is on (useful with eyes closed)",
                                         "Suono leggero quando il LED è acceso (utile a occhi chiusi)"))
        self.sound_choice.setChecked(True)
        layout.addWidget(self.sound_choice)
        layout.addStretch(1)
        return True

    def read_options(self):
        self.parameters = {"uso_minuti": self.duration_choice.currentData(), "suono": self.sound_choice.isChecked(),
                           "finestra_s": self.WINDOW_S, "aggiornamento_ms": self.PERIOD_MS}

    # ------------------------------------------------------------------ running
    def run(self):
        self.series = []          # (time, value, smoothed value, level, on, phase)
        self.calibrated = False
        self.on = False
        self.smooth = None
        self.calibration = None
        self.led = self.make_led()
        self.add_centre(self.led)
        phases = self.calibration_phases() + [self.use_phase(self.parameters["uso_minuti"])]
        self._led_timer = QTimer(self)
        self._led_timer.timeout.connect(self._update_led)
        self._led_timer.start(self.PERIOD_MS)
        self.run_phases(phases, lambda: self.finish(True))

    def phase_started(self, phase):
        if phase.name == "uso" and not self.calibrated:
            self._calibrate()

    def _update_led(self):
        fs = self.stream.fs
        T, X = self.stream.latest(self.WINDOW_S)
        if len(T) < 0.9 * self.WINDOW_S * fs:
            return
        value = self.compute_value(X[:, self.CHANNELS[0]], fs)
        if value is None or not np.isfinite(value):
            return
        self.smooth = value if self.smooth is None else 0.6 * self.smooth + 0.4 * value
        phase = self.current_phase()
        name = phase.name if phase else ""
        level = None
        if self.calibrated:
            level = float(np.clip(0.5 + (self.smooth - self.calibration["soglia"]) / self.calibration["scala"], 0, 1))
            new = level > 0.55 if not self.on else level > 0.45      # hysteresis: no flicker
            if new != self.on:
                self.on = new
                self.session.event("led_acceso" if new else "led_spento")
                if self.parameters["suono"]:
                    (self.sounds.start_loop if new else self.sounds.stop_loop)()
            self.led.set(level, self.on, "")
        else:
            self.led.set(0, False, tr("calibrating…", "taratura…"))
        self.series.append((float(T[-1]), float(value), float(self.smooth), level, self.on, name))

    def _calibrate(self):
        values = {}
        for name in (self.LOW_PHASE, self.HIGH_PHASE):
            starts = [a for a, _ in self.phase_times(name)]
            values[name] = [v for (t, v, _, _, _, f) in self.series
                            if f == name and any(t >= a + self.SKIP_S for a in starts)]
        low, high = values[self.LOW_PHASE], values[self.HIGH_PHASE]
        if len(low) < 3 or len(high) < 3:
            self.r_subtext.setText(tr("Calibration failed: not enough data arrived. The LED will stay off.",
                                      "Taratura non riuscita: non sono arrivati abbastanza dati. Il LED resterà "
                                      "spento."))
            self.session.event("taratura_fallita")
            return
        m_l, m_h = float(np.median(low)), float(np.median(high))
        threshold = (m_l + m_h) / 2
        accuracy = (sum(v < threshold for v in low) + sum(v > threshold for v in high)) / (len(low) + len(high))
        # saved in risultati.json as "taratura" (keys are part of the data format)
        self.calibration = {"mediana_basso": m_l, "mediana_alto": m_h, "soglia": threshold,
                            "scala": max(m_h - m_l, 0.15), "separazione_log10": m_h - m_l,
                            "rapporto": 10 ** (m_h - m_l), "accuratezza_taratura": accuracy,
                            "misure_basso": len(low), "misure_alto": len(high)}
        self.calibrated = True
        self.session.event("taratura", f"basso={m_l:.3f};alto={m_h:.3f};soglia={threshold:.3f};"
                                       f"accuratezza={accuracy:.2f}")
        ratio = 10 ** (m_h - m_l)
        if m_h <= m_l:
            self.r_subtext.setText("<span style='color:#e74c3c'>" + tr(
                f"Careful: during the calibration the signal went the opposite way from expected (x{ratio:.2f}). "
                f"The LED will not be reliable: check the electrodes and try again.",
                f"Attenzione: in taratura il segnale è andato al contrario del previsto (x{ratio:.2f}). Il LED non "
                f"sarà affidabile: controlla gli elettrodi e riprova.") + "</span>")
        elif m_h - m_l < self.MIN_SEPARATION:
            self.r_subtext.setText("<span style='color:#f1c40f'>" + tr(
                f"Careful: during the calibration the difference is small (x{ratio:.2f}). The LED might light up at "
                f"random: check the electrodes.",
                f"Attenzione: in taratura la differenza è piccola (x{ratio:.2f}). Il LED potrebbe accendersi a caso: "
                f"controlla gli elettrodi.") + "</span>")

    def stop_experiment(self):
        if hasattr(self, "_led_timer"):
            self._led_timer.stop()
        self.sounds.stop_loop()

    # ------------------------------------------------------------------ results
    def analyse(self, completed):
        if not self.series:
            raise ValueError(tr("No data processed during the session.", "Nessun dato elaborato durante la sessione."))
        t0 = self.session.t0
        self.session.save_csv(
            "serie_led.csv", ["tempo_s", self.VALUE_NAME, f"{self.VALUE_NAME}_liscio", "livello_0_1", "acceso", "fase"],
            [[round(t - t0, 3), round(v, 4), round(s, 4), "" if lv is None else round(lv, 3), int(a), f]
             for t, v, s, lv, a, f in self.series],
            tr(f"Every {self.PERIOD_MS} ms: measured value ({self.VALUE_NAME}, log10 scale), LED level and whether it "
               f"was on",
               f"Ogni {self.PERIOD_MS} ms: valore misurato ({self.VALUE_NAME}, scala log10), livello del LED e se era "
               f"acceso"))
        use = [s for s in self.series if s[5] == "uso"]
        on_flags = [s[4] for s in use]
        pct = 100 * float(np.mean(on_flags)) if on_flags else 0.0
        switch_ons = sum(1 for a, b in zip(on_flags, on_flags[1:]) if b and not a) + (1 if on_flags and on_flags[0] else 0)
        time_on = sum(self.PERIOD_MS / 1000 for a in on_flags if a)
        mean_duration = time_on / switch_ons if switch_ons else 0.0
        first = next(((s[0] - use[0][0]) for s in use if s[4]), None) if use else None

        fig, axes = plots.figure(1, 1, height=3.6)
        ax = axes[0][0]
        times = np.array([s[0] for s in self.series]) - t0
        ax.plot(times, [s[2] for s in self.series], color=plots.PURPLE, lw=1.4,
                label=f"{self.VALUE_NAME} ({tr('smoothed', 'lisciato')})")
        plots.shade(ax, self.phase_times(self.LOW_PHASE), t0, plots.BLUE, tr("calibration: LED off", "taratura: LED spento"))
        plots.shade(ax, self.phase_times(self.HIGH_PHASE), t0, plots.ORANGE, tr("calibration: LED on", "taratura: LED acceso"))
        if self.calibration:
            ax.axhline(self.calibration["soglia"], color="k", ls="--", lw=1, label=tr("threshold", "soglia"))
        on_times = [times[k] for k, s in enumerate(self.series) if s[4]]
        if on_times:
            ax.plot(on_times, [ax.get_ylim()[1]] * len(on_times), "|", color="#f1c40f", ms=12, mew=3,
                    label=tr("LED on", "LED acceso"))
        ax.set_xlabel(tr("seconds from the start", "secondi dall'inizio"))
        ax.set_ylabel(f"{self.VALUE_NAME} (log10)")
        ax.set_title(tr("Your signal and the LED threshold", "Il tuo segnale e la soglia del LED"))
        ax.legend(fontsize=8, loc="lower right")
        fig.tight_layout()
        images = [(self.session.save_figure(fig, "led_nel_tempo.png", tr("LED value and threshold over time",
                                                                         "Valore e soglia del LED nel tempo")),
                   tr("Above the dashed line the LED lights up. The coloured bands are the calibration.",
                      "Sopra la linea tratteggiata il LED si accende. Le fasce colorate sono la taratura."))]
        if self.calibration:
            c = self.calibration
            quality = (tr("good", "buona") if c["accuratezza_taratura"] >= 0.85 else
                       tr("fair", "discreta") if c["accuratezza_taratura"] >= 0.7 else tr("poor", "scarsa"))
            calibration_html = tr(
                f"<p>Calibration: in the two conditions the signal differed by <b>{c['rapporto']:.2f} times</b>; "
                f"with the chosen threshold the calibration was recognised correctly "
                f"<b>{100 * c['accuratezza_taratura']:.0f}%</b> of the time ({quality} quality).</p>",
                f"<p>Taratura: nelle due condizioni il segnale differiva di <b>{c['rapporto']:.2f} volte</b>; "
                f"con la soglia scelta la taratura veniva riconosciuta giusta il "
                f"<b>{100 * c['accuratezza_taratura']:.0f}%</b> delle volte (qualità {quality}).</p>")
        else:
            calibration_html = "<p style='color:#e74c3c'>" + tr(
                "Calibration failed: the LED could not work.",
                "Taratura non riuscita: il LED non ha potuto funzionare.") + "</p>"
        first_text = (tr(f"First switch-on after {first:.1f} s.", f"Prima accensione dopo {first:.1f} s.")
                      if first is not None else tr("The LED never lit up during the free use.",
                                                   "Il LED non si è mai acceso nell'uso libero."))
        html = tr(f"""
        <h2>LED on for {pct:.0f}% of the free time</h2>
        <p style='font-size:17px'>Switch-ons: <b>{switch_ons}</b>, mean duration <b>{mean_duration:.1f} s</b>.
        {first_text}</p>
        {calibration_html}
        {self.result_explanation_html()}
        """, f"""
        <h2>LED acceso per il {pct:.0f}% del tempo libero</h2>
        <p style='font-size:17px'>Accensioni: <b>{switch_ons}</b>, durata media <b>{mean_duration:.1f} s</b>.
        {first_text}</p>
        {calibration_html}
        {self.result_explanation_html()}
        """)
        results = {"percentuale_acceso": pct, "accensioni": switch_ons, "durata_media_acceso_s": mean_duration,
                   "secondi_alla_prima_accensione": first, "taratura": self.calibration}
        if self.calibration:
            summary = tr(f"on {pct:.0f}%; {switch_ons} switch-ons; calibration x{self.calibration['rapporto']:.2f}",
                         f"acceso {pct:.0f}%; {switch_ons} accensioni; taratura x{self.calibration['rapporto']:.2f}")
        else:
            summary = tr(f"on {pct:.0f}%; calibration failed", f"acceso {pct:.0f}%; taratura fallita")
        return {"html": html, "results": results, "images": images, "summary": summary}

    def result_explanation_html(self):
        return ""


class LedAlpha(LedWindow):
    KIND = "led_alfa"
    TITLE = tr("Virtual LED (alpha)", "LED virtuale (alfa)")
    SUBTITLE = tr("Training: the LED lights up when you relax and the alpha waves rise.",
                  "Allenamento: il LED si accende quando ti rilassi e le onde alfa salgono.")
    MONTAGE = montages.NECK
    VALUE_NAME = "potenza_alfa"
    LOW_PHASE = "cal_aperti"
    HIGH_PHASE = "cal_chiusi"

    def instructions_html(self):
        return tr("""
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
        </ul>
        """, """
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
        </ul>
        """)

    def compute_value(self, x, fs):
        f, P = analysis.psd(x, fs, window_s=1.0)
        if f is None:
            return None
        return float(np.log10(max(analysis.band_power(f, P, 8, 12), 1e-9)))

    def calibration_phases(self):
        return [
            Phase("preparazione", 8, tr("Look at the LED", "Guarda il LED"),
                  tr("Calibration: 20 s with eyes open, then a beep and 20 s with eyes closed",
                     "Taratura: 20 s a occhi aperti, poi un beep e 20 s a occhi chiusi"), centre=self.led),
            Phase("cal_aperti", 20, tr("Eyes OPEN", "Occhi APERTI"), tr("Look at the LED, relaxed",
                                                                        "Guarda il LED, rilassato"),
                  sound="double", centre=self.led),
            Phase("cal_chiusi", 20, tr("Eyes CLOSED", "Occhi CHIUSI"),
                  tr("Relax… at the double beep open your eyes", "Rilassati… al doppio beep riapri gli occhi"),
                  sound="beep", centre=self.led),
        ]

    def use_phase(self, minutes):
        return Phase("uso", minutes * 60, tr("Light up the LED", "Accendi il LED"),
                     tr("Relax to make it light up (with eyes closed too: you will hear a sound)",
                        "Rilassati per farlo accendere (anche a occhi chiusi: sentirai un suono)"),
                     sound="double", centre=self.led)

    def result_explanation_html(self):
        return "<p style='color:#888'>" + tr(
            "The LED follows the alpha power (8-12 Hz) measured at the back of the neck over the last 2 seconds. "
            "If in the calibration the difference between eyes open and closed is small (less than 1.3 times), fix "
            "the electrodes with the Signal check and try again.",
            "Il LED segue la potenza alfa (8-12 Hz) misurata sulla nuca negli ultimi 2 secondi. Se nella taratura la "
            "differenza tra occhi aperti e chiusi è piccola (meno di 1,3 volte), sistema gli elettrodi con il "
            "Controllo segnale e riprova.") + "</p>"


def main():
    run_app(LedAlpha)


if __name__ == "__main__":
    main()
