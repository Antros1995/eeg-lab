"""1. Signal check (required): electrode contact and hum, channel by channel."""
import time

import numpy as np
import pyqtgraph as pg
from PyQt5.QtCore import QTimer
from PyQt5.QtWidgets import QCheckBox, QComboBox, QGridLayout, QHBoxLayout, QLabel, QVBoxLayout, QWidget

from .. import analysis, config, montages, plots
from ..analysis import GREEN, RED, WAITING, YELLOW, state_name
from ..base import ExperimentWindow, button, run_app
from ..lang import tr
from ..widgets import TrafficLight, format_duration, state_colour


class SignalCheck(ExperimentWindow):
    KIND = "controllo_segnale"
    TITLE = tr("Signal check", "Controllo segnale")
    SUBTITLE = tr("Required: do it every time you put on the electrodes, before any test.",
                  "Obbligatorio: da fare ogni volta che metti gli elettrodi, prima di qualunque test.")
    MONTAGE = montages.NECK
    INITIAL_CHECK = False

    def instructions_html(self):
        g, y, r = config.COLOR_GREEN, config.COLOR_YELLOW, config.COLOR_RED
        return tr(f"""
        <h3>What it is for</h3>
        <p>It checks that the electrodes touch the skin well and that the <b>mains hum</b> (50 Hz)
        is low. If the signal is bad, any experiment gives wrong results: this check saves you from
        recording useless data.</p>
        <h3>What you will do (1-3 minutes)</h3>
        <ol>
        <li>Put on the electrodes as in the drawing (or as the test you will do next requires: for the P300 the yellow one goes on the top of the head).</li>
        <li>Choose below which channels to check (usually only CH1).</li>
        <li>Press <b>Start</b>, sit comfortably, keep still and relax your face, jaw and neck.</li>
        <li>Watch the traffic lights. Right after putting on the electrodes it is normal for them to be yellow or red:
        the contact improves by itself in 1-2 minutes. If they stay red, follow the advice written next to them.</li>
        <li>When they are green (or at least yellow) press <b>Done: save the check</b>.</li>
        </ol>
        <h3>How to read the traffic lights</h3>
        <ul>
        <li><span style='color:{g}'>&#9679;</span> <b>Green</b>: good signal, you can do the tests.</li>
        <li><span style='color:{y}'>&#9679;</span> <b>Yellow</b>: usable, but a bit disturbed (hum or tense muscles).</li>
        <li><span style='color:{r}'>&#9679;</span> <b>Red</b>: electrode detached, saturated or too much hum. Fix it before the tests.</li>
        </ul>
        <p>You will also see the live signal and its spectrum: a good EEG signal is an irregular, "quiet"
        wave; in the spectrum the 50 Hz peak must be small. Unconnected channels are always red:
        that is normal, only check the ones you use.</p>
        <p style='color:#b8c0d0'>The colour thresholds are provisional: they are to be tuned on real recordings.</p>
        """, f"""
        <h3>A cosa serve</h3>
        <p>Verifica che gli elettrodi tocchino bene la pelle e che il <b>ronzio della corrente elettrica</b> (50 Hz)
        sia basso. Se il segnale è cattivo, qualunque esperimento dà risultati sbagliati: questo controllo ti
        evita di registrare dati inutili.</p>
        <h3>Cosa farai (1-3 minuti)</h3>
        <ol>
        <li>Metti gli elettrodi come nel disegno (o come chiede il test che farai dopo: per la P300 il giallo va sulla sommità).</li>
        <li>Scegli qui sotto quali canali controllare (di solito solo CH1).</li>
        <li>Premi <b>Inizia</b>, siediti comodo, stai fermo e rilassa viso, mascella e collo.</li>
        <li>Guarda i semafori. Appena messi gli elettrodi è normale che siano gialli o rossi: il contatto migliora
        da solo in 1-2 minuti. Se restano rossi, segui il consiglio scritto accanto.</li>
        <li>Quando sono verdi (o almeno gialli) premi <b>Fatto: salva il controllo</b>.</li>
        </ol>
        <h3>Come leggere i semafori</h3>
        <ul>
        <li><span style='color:{g}'>&#9679;</span> <b>Verde</b>: segnale buono, puoi fare i test.</li>
        <li><span style='color:{y}'>&#9679;</span> <b>Giallo</b>: usabile, ma un po' disturbato (ronzio o muscoli tesi).</li>
        <li><span style='color:{r}'>&#9679;</span> <b>Rosso</b>: elettrodo staccato, saturo o troppo ronzio. Sistemalo prima dei test.</li>
        </ul>
        <p>Vedrai anche il segnale in tempo reale e il suo spettro: un buon segnale EEG è un'onda irregolare e
        "tranquilla"; nello spettro il picco a 50 Hz deve essere piccolo. I canali non collegati sono sempre rossi:
        è normale, controlla solo quelli che usi.</p>
        <p style='color:#b8c0d0'>Le soglie dei colori sono provvisorie: vanno tarate sulle registrazioni vere.</p>
        """)

    def build_options(self, layout):
        layout.addWidget(QLabel(tr("Channels to check:", "Canali da controllare:")))
        self.choices = []
        for i in range(6):
            cb = QCheckBox(f"CH{i + 1} (A{i})")
            cb.setChecked(i == 0)
            layout.addWidget(cb)
            self.choices.append(cb)
        layout.addStretch(1)
        return True

    def read_options(self):
        self.CHANNELS = [i for i, cb in enumerate(self.choices) if cb.isChecked()] or [0]
        self.parameters = {"canali_controllati": [c + 1 for c in self.CHANNELS]}

    # ------------------------------------------------------------------ live monitor
    def run(self):
        self.monitor = QWidget()
        h = QHBoxLayout(self.monitor)
        left = QVBoxLayout()
        title = QLabel(tr("Adjust the electrodes until the traffic lights turn green",
                          "Sistema gli elettrodi finché i semafori diventano verdi"))
        title.setStyleSheet("font-size: 21px; font-weight: 600;")
        title.setWordWrap(True)
        left.addWidget(title)
        grid = QGridLayout()
        grid.setVerticalSpacing(14)
        self.rows = {}
        for row, c in enumerate(self.CHANNELS):
            light = TrafficLight(30)
            name = QLabel(f"<b>{tr('Channel', 'Canale')} {c + 1}</b> (A{c})")
            text = QLabel("…")
            text.setWordWrap(True)
            grid.addWidget(light, row, 0)
            grid.addWidget(name, row, 1)
            grid.addWidget(text, row, 2)
            self.rows[c] = (light, text)
        grid.setColumnStretch(2, 1)
        left.addLayout(grid)
        self.l_info = QLabel("")
        self.l_info.setObjectName("subtitle")
        left.addWidget(self.l_info)
        left.addStretch(1)
        left.addWidget(button(tr("Done: save the check", "Fatto: salva il controllo"), primary=True,
                              action=lambda: self.finish(True)))
        right = QVBoxLayout()
        self.plot_choice = QComboBox()
        for c in self.CHANNELS:
            self.plot_choice.addItem(tr(f"Plot of channel {c + 1}", f"Grafico del canale {c + 1}"), c)
        right.addWidget(self.plot_choice)
        pg.setConfigOptions(antialias=True)
        self.p_time = pg.PlotWidget(title=tr("Signal (last 4 s, filtered 1-40 Hz)",
                                             "Segnale (ultimi 4 s, filtrato 1-40 Hz)"))
        self.p_time.setLabel("bottom", tr("seconds", "secondi"))
        self.c_time = self.p_time.plot(pen=pg.mkPen("#6c8cff", width=1.5))
        self.p_spectrum = pg.PlotWidget(title=tr("Spectrum (the 50 Hz peak must be small)",
                                                 "Spettro (il picco a 50 Hz deve essere piccolo)"))
        self.p_spectrum.setLogMode(y=True)
        self.p_spectrum.setLabel("bottom", tr("frequency (Hz)", "frequenza (Hz)"))
        self.c_spectrum = self.p_spectrum.plot(pen=pg.mkPen("#f1c40f", width=1.5))
        right.addWidget(self.p_time, 1)
        right.addWidget(self.p_spectrum, 1)
        h.addLayout(left, 1)
        h.addLayout(right, 1)
        self.add_centre(self.monitor)
        self.display("", "", self.monitor)
        self.r_text.hide()
        self.r_subtext.hide()
        self.history = []
        self.t_start = time.monotonic()
        self._last_history = -10.0
        self.first_green = None
        self.timer = QTimer(self)
        self.timer.timeout.connect(self._update)
        self.timer.start(500)

    def _update(self):
        fs = self.stream.fs
        _, X = self.stream.latest(4.0)
        elapsed = time.monotonic() - self.t_start
        save = elapsed - self._last_history >= 2.0
        states = []
        for c, (light, text) in self.rows.items():
            q = (analysis.quality(X[:, c], fs) if len(X)
                 else {"stato": WAITING, "motivo": tr("Waiting for data…", "In attesa dei dati…")})
            states.append(q["stato"])
            light.set_state(q["stato"])
            details = ""
            if "rapporto_50hz" in q:
                details = (f"<br><span style='color:{config.COLOR_TEXT_DIM}'>{tr('50 Hz hum', 'ronzio 50 Hz')} "
                           f"{q['rapporto_50hz']} · {tr('muscles', 'muscoli')} {q['rapporto_muscoli']} · "
                           f"{tr('amplitude', 'ampiezza')} {q['ampiezza_eeg']}</span>")
            advice = f"<br>{q['consiglio']}" if q.get("consiglio") else ""
            text.setText(f"<b style='color:{state_colour(q['stato'])}'>{q['motivo']}</b>{advice}{details}")
            if save and "rapporto_50hz" in q:
                self.history.append([round(elapsed, 1), c + 1, q["stato"], q["rapporto_50hz"],
                                     q["rapporto_muscoli"], q["ampiezza_eeg"]])
        if save:
            self._last_history = elapsed
        if states and all(s == GREEN for s in states) and self.first_green is None:
            self.first_green = elapsed
            self.session.event("tutti_verdi")
        rate = self.stream.measured_rate()
        time_text = tr("time", "tempo") + f": {format_duration(elapsed)}"
        self.l_info.setText(tr(f"Data received: {rate:.0f} per second (expected {config.NOMINAL_RATE}) · ",
                               f"Dati ricevuti: {rate:.0f} al secondo (attesi {config.NOMINAL_RATE}) · ")
                            + time_text if rate else time_text)
        c = self.plot_choice.currentData()
        if c is not None and len(X) > 3 * fs:
            y = analysis.filtered(X[:, c], fs, 1.0, 40.0)
            self.c_time.setData(np.arange(len(y)) / fs - len(y) / fs, y)
            f, P = analysis.psd(X[:, c], fs, 2.0)
            if f is not None:
                m = (f >= 0.5) & (f <= 70)
                self.c_spectrum.setData(f[m], np.maximum(P[m], 1e-6))

    def stop_experiment(self):
        if hasattr(self, "timer"):
            self.timer.stop()

    # ------------------------------------------------------------------ results
    def analyse(self, completed):
        T, X = self.session.data()
        fs = self.stream.fs
        n = int(5 * fs)
        final = []
        for c in self.CHANNELS:
            q = (analysis.quality(X[-n:, c], fs) if len(X) >= fs
                 else {"stato": WAITING, "motivo": tr("Not enough data", "Dati insufficienti")})
            q["canale"] = c + 1
            final.append(q)
        state = analysis.worst([q["stato"] for q in final])
        rate = self.stream.measured_rate()
        self.session.info["canali_usati"] = [c + 1 for c in self.CHANNELS]
        self.session.info["controllo_iniziale"] = {"stato": state, "canali": final, "freq_misurata": rate}
        self.session.save_csv("qualita_nel_tempo.csv",
                              ["secondi", "canale", "stato", "rapporto_50hz", "rapporto_muscoli", "ampiezza_eeg"],
                              self.history, tr("State of every channel every 2 seconds during the check",
                                               "Stato di ogni canale ogni 2 secondi durante il controllo"))
        greens = [r for r in self.history if r[2] == GREEN]
        pct_green = 100 * len(greens) / len(self.history) if self.history else 0

        images = []
        if len(X) > 3 * fs:
            fig, axes = plots.figure(len(self.CHANNELS), 2, height=2.6)
            for row, c in enumerate(self.CHANNELS):
                ch = tr("Channel", "Canale") + f" {c + 1}"
                y = analysis.filtered(X[-n:, c], fs, 1.0, 40.0)
                axes[row][0].plot(np.arange(len(y)) / fs, y, color=plots.BLUE, lw=0.8)
                axes[row][0].set_title(ch + tr(": last 5 s (filtered 1-40 Hz)", ": ultimi 5 s (filtrato 1-40 Hz)"))
                axes[row][0].set_xlabel(tr("seconds", "secondi"))
                f, P = analysis.psd(X[-int(10 * fs):, c], fs, 2.0)
                if f is not None:
                    m = (f >= 0.5) & (f <= 70)
                    axes[row][1].semilogy(f[m], P[m], color=plots.ORANGE)
                    axes[row][1].axvspan(48, 52, color=plots.RED, alpha=0.15, label=tr("50 Hz (hum)", "50 Hz (ronzio)"))
                    axes[row][1].set_title(ch + tr(": spectrum", ": spettro"))
                    axes[row][1].set_xlabel("Hz")
                    axes[row][1].legend(loc="upper right")
            fig.tight_layout()
            images.append((self.session.save_figure(fig, "segnale_finale.png",
                                                    tr("Signal and spectrum at the end of the check",
                                                       "Segnale e spettro alla fine del controllo")),
                           tr("Left: the signal at the end of the check; right: the spectrum. The red band is the "
                              "50 Hz hum.",
                              "A sinistra il segnale alla fine del controllo, a destra lo spettro: la fascia rossa è "
                              "il ronzio a 50 Hz.")))

        rows = "".join(
            f"<li><span style='color:{state_colour(q['stato'])}; font-size:18px'>&#9679;</span> "
            f"<b>{tr('Channel', 'Canale')} {q['canale']}: {q['motivo']}</b>"
            + (f" — {q['consiglio']}" if q.get("consiglio") else "")
            + (f"<br><small>{tr('50 Hz hum', 'ronzio 50 Hz')} {q['rapporto_50hz']} · {tr('muscles', 'muscoli')} "
               f"{q['rapporto_muscoli']} · {tr('amplitude', 'ampiezza')} {q['ampiezza_eeg']}</small>"
               if "rapporto_50hz" in q else "") + "</li>"
            for q in final)
        verdict = {
            GREEN: tr("Ready for the experiments.", "Pronto per gli esperimenti."),
            YELLOW: tr("You can do an experiment, but the signal can be improved.",
                       "Si può fare un esperimento, ma il segnale si può migliorare."),
            RED: tr("Better fix the electrodes before doing an experiment.",
                    "Meglio sistemare gli elettrodi prima di fare un esperimento."),
        }.get(state, tr("There is not enough data to judge.", "Non ci sono abbastanza dati per giudicare."))
        green_time = (tr(f"All channels turned green after <b>{format_duration(self.first_green)}</b>.",
                         f"Tutti i canali sono diventati verdi dopo <b>{format_duration(self.first_green)}</b>.")
                      if self.first_green is not None
                      else tr("The channels were never all green together.",
                              "I canali non sono mai stati tutti verdi insieme."))
        rate_text = (tr(f"{rate:.0f} per second", f"{rate:.0f} al secondo") if rate
                     else tr("not measured", "non misurati"))
        html = f"""
        <h2 style='color:{state_colour(state)}'>{verdict}</h2>
        <ul>{rows}</ul>
        <p>{green_time} {tr(f'Green for {pct_green:.0f}% of the measurements.',
                            f'Verde per il {pct_green:.0f}% delle misure.')}</p>
        <p>{tr('Data received', 'Dati ricevuti')}: {rate_text} ({tr('expected', 'attesi')} {config.NOMINAL_RATE}).</p>
        """
        results = {"stato_finale": state, "canali": final, "secondi_al_verde": self.first_green,
                   "percentuale_misure_verdi": round(pct_green, 1), "freq_misurata": rate}
        r50 = final[0].get("rapporto_50hz", "–")
        return {"html": html, "results": results, "images": images,
                "summary": f"{state_name(state)}; {tr('hum', 'ronzio')} CH{final[0]['canale']} {r50}"}


def main():
    run_app(SignalCheck)


if __name__ == "__main__":
    main()
