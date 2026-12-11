"""3. Meditation: records the session and the moments of distraction."""
import numpy as np
from PyQt5.QtCore import Qt
from PyQt5.QtWidgets import QComboBox, QLabel

from .. import analysis, config, montages, plots, report_meditation
from ..base import ExperimentWindow, Phase, run_app
from ..lang import tr


class Meditation(ExperimentWindow):
    KIND = "meditazione"
    TITLE = tr("Meditation", "Meditazione")
    SUBTITLE = tr("Record your meditation and mark the moments when you get distracted.",
                  "Registra la tua meditazione e segna i momenti in cui ti distrai.")
    MONTAGE = montages.NECK

    def instructions_html(self):
        return tr("""
        <h3>What it is for</h3>
        <p>Seeing how brain activity changes while you meditate and <b>how often you get distracted</b>.
        By comparing different sessions you can see, for example, whether distractions decrease with practice
        or whether alpha and theta waves change.</p>
        <h3>What you will do</h3>
        <ol>
        <li>Choose the duration below and whether to keep your eyes closed (recommended) or open.</li>
        <li>15 seconds to get ready: sit comfortably, back straight, head still (better if resting).</li>
        <li>A <b>bell</b> marks the start: meditate as you usually do (for example attention on the breath).</li>
        <li>Every time you <b>notice you have been distracted</b> (thoughts, planning, memories…) press
        <b>SPACE</b> or <b>click</b> the mouse, then go back to the breath. You hear a small confirmation "tick".</li>
        <li>Another bell marks the end.</li>
        </ol>
        <h3>Tips</h3>
        <ul>
        <li>Before starting keep a finger ready on the space bar, so you do not have to open your eyes.</li>
        <li>Touching the laptop increases the hum: if you have an external mouse or keyboard (better wireless), use them.</li>
        <li>There is no "right" way to do it: getting distracted is normal, what counts is noticing.</li>
        </ul>
        <h3>What you get</h3>
        <p>The course of alpha (relaxation), theta (deep states, drowsiness) and beta (mental activity) waves
        minute by minute, when you got distracted and a comparison between the start and the end of the session. Plus
        a curve of the <b>tension of the neck and jaw muscles</b>: if it rises, beta rises too, but because of the
        muscles and not the brain. To keep it low: head resting, teeth apart, soft tongue.</p>
        """, """
        <h3>A cosa serve</h3>
        <p>Vedere come cambia l'attività del cervello mentre mediti e <b>quanto spesso ti distrai</b>.
        Confrontando sessioni diverse puoi capire, per esempio, se con la pratica le distrazioni diminuiscono
        o se le onde alfa e theta cambiano.</p>
        <h3>Cosa farai</h3>
        <ol>
        <li>Scegli qui sotto la durata e se tenere gli occhi chiusi (consigliato) o aperti.</li>
        <li>15 secondi di preparazione: mettiti comodo, schiena dritta, testa ferma (meglio appoggiata).</li>
        <li>Una <b>campana</b> segna l'inizio: medita come fai di solito (per esempio attenzione al respiro).</li>
        <li>Ogni volta che <b>ti accorgi di esserti distratto</b> (pensieri, pianificazione, ricordi…) premi
        <b>SPAZIO</b> oppure fai un <b>clic</b> con il mouse, poi torna al respiro. Senti un piccolo "tic" di conferma.</li>
        <li>Un'altra campana segna la fine.</li>
        </ol>
        <h3>Consigli</h3>
        <ul>
        <li>Prima di iniziare tieni un dito pronto sulla barra spaziatrice, così non devi aprire gli occhi.</li>
        <li>Toccare il portatile aumenta il ronzio: se hai un mouse o una tastiera esterni (meglio senza fili), usali.</li>
        <li>Non c'è un modo "giusto" di andare: distrarsi è normale, conta accorgersene.</li>
        </ul>
        <h3>Cosa ottieni</h3>
        <p>L'andamento delle onde alfa (rilassamento), theta (stati profondi, sonnolenza) e beta (attività mentale)
        minuto per minuto, quando ti sei distratto e un confronto tra inizio e fine della sessione. In più una curva
        della <b>tensione dei muscoli</b> di collo e mascella: se sale, anche il beta sale, ma per colpa dei muscoli e
        non del cervello. Per tenerla bassa: testa appoggiata, denti non serrati, lingua morbida.</p>
        """)

    def build_options(self, layout):
        layout.addWidget(QLabel(tr("Duration:", "Durata:")))
        self.duration_choice = QComboBox()
        for minutes in (5, 10, 15, 20, 30):
            self.duration_choice.addItem(f"{minutes} " + tr("minutes", "minuti"), minutes)
        self.duration_choice.setCurrentIndex(1)
        layout.addWidget(self.duration_choice)
        layout.addSpacing(20)
        layout.addWidget(QLabel(tr("Eyes:", "Occhi:")))
        self.eyes_choice = QComboBox()
        self.eyes_choice.addItem(tr("closed (recommended)", "chiusi (consigliato)"), "chiusi")
        self.eyes_choice.addItem(tr("open, looking at a fixed point", "aperti, sguardo su un punto fisso"), "aperti")
        layout.addWidget(self.eyes_choice)
        layout.addStretch(1)
        return True

    def read_options(self):
        # parameter names and values are part of the data format
        self.parameters = {"durata_min": self.duration_choice.currentData(), "occhi": self.eyes_choice.currentData()}

    def run(self):
        self.distractions = 0
        minutes = self.parameters["durata_min"]
        eyes_open = self.parameters["occhi"] == "aperti"
        eyes = (tr("Keep your gaze on the cross.", "Tieni lo sguardo sulla croce.") if eyes_open
                else tr("Close your eyes.", "Chiudi gli occhi."))
        phases = [
            Phase("preparazione", 15, tr("Get comfortable", "Mettiti comodo"),
                  tr(f"At the bell start meditating. {eyes} Keep a finger on the space bar.",
                     f"Alla campana inizia a meditare. {eyes} Tieni un dito sulla barra spaziatrice.")),
            Phase("meditazione", minutes * 60, tr("Meditate", "Medita"),
                  tr("When you notice you have been distracted press SPACE (or click) and go back to the breath.",
                     "Quando ti accorgi di esserti distratto premi SPAZIO (o clicca) e torna al respiro."),
                  sound="bell", centre="cross" if eyes_open else "blank"),
        ]
        self.run_phases(phases, lambda: self.finish(True))

    def _distraction(self):
        phase = self.current_phase()
        if phase is None or phase.name != "meditazione":
            return
        self.distractions += 1
        self.session.event("distrazione", str(self.distractions))
        self.sounds.play("tick")

    def key(self, event):
        if event.key() == Qt.Key_Space:
            self._distraction()
            return True
        return False

    def click(self):
        self._distraction()

    def analyse(self, completed):
        T, x = self.signal()
        fs = self.stream.fs
        t0 = self.session.t0
        pairs = self.phase_times("meditazione")
        if not pairs:
            raise ValueError(tr("The meditation did not start.", "La meditazione non è iniziata."))
        start, end = pairs[0]
        if end is None:
            end = T[-1]
        m = (T >= start) & (T < end)
        Tm, xm = T[m], x[m]
        if len(xm) < 30 * fs:
            raise ValueError(tr("Meditation too short for the analysis (at least 30 seconds are needed).",
                                "Meditazione troppo breve per l'analisi (servono almeno 30 secondi)."))
        distr = [t for t, n, _ in self.session.events if n == "distrazione"]
        times, series = analysis.band_series(Tm, xm, fs, window_s=10.0, step_s=5.0)
        duration = end - start

        # ---- minute-by-minute table (keys = columns of minuti.csv, part of the data format)
        minutes = []
        for k in range(int(np.ceil(duration / 60))):
            a, b = start + 60 * k, min(start + 60 * (k + 1), end)
            seg = analysis.segment(Tm, xm, a, b)
            if len(seg) < 10 * fs:
                continue
            f, P = analysis.psd(seg, fs, 2.0)
            _, rel = analysis.band_powers(f, P)
            q = analysis.quality(seg, fs)
            minutes.append({"minuto": k + 1, "alfa": rel["alfa"], "theta": rel["theta"], "beta": rel["beta"],
                            "delta": rel["delta"], "muscoli": analysis.muscle_index(f, P),
                            "distrazioni": sum(a <= t < b for t in distr),
                            "qualita": q["stato"], "motivo": q["motivo"]})
        self.session.save_csv("minuti.csv", list(minutes[0].keys()), [list(r.values()) for r in minutes],
                              tr("Relative band powers, muscle index, distractions and quality for every minute",
                                 "Potenze relative delle bande, indice dei muscoli, distrazioni e qualità per ogni "
                                 "minuto"))
        self.session.save_csv("serie_bande.csv", ["tempo_s"] + list(series.keys()),
                              [[round(t - t0, 2)] + [series[k][i] for k in series] for i, t in enumerate(times)],
                              tr("Every 5 s (10 s windows): relative band powers and muscle index "
                                 "(power 30-45 Hz / 1-30 Hz)",
                                 "Ogni 5 s (finestre di 10 s): potenze relative delle bande e indice dei muscoli "
                                 "(potenza 30-45 Hz / 1-30 Hz)"))

        # ---- start versus end
        third = duration / 3

        def stretch_mean(a, b):
            seg = analysis.segment(Tm, xm, a, b)
            f, P = analysis.psd(seg, fs, 2.0)
            values = dict(analysis.band_powers(f, P)[1])
            values["muscoli"] = analysis.muscle_index(f, P)
            return values
        first = stretch_mean(start, start + third)
        last = stretch_mean(end - third, end)

        # ---- muscles: is the rising beta the brain or tension?
        threshold = config.MUSCLE_YELLOW
        tense_minutes = [r["minuto"] for r in minutes if r["muscoli"] >= threshold]
        correlation = None
        if len(times) >= 6 and np.std(series["beta"]) > 0 and np.std(series["muscoli"]) > 0:
            correlation = float(np.corrcoef(series["beta"], series["muscoli"])[0, 1])

        # ---- chart
        images = []
        fig, axes = plots.figure(2, 1, height=2.9)
        ax = axes[0][0]
        minutes_axis = (times - start) / 60
        colours = {"alfa": plots.ORANGE, "theta": plots.GREEN, "beta": plots.BLUE}
        names = {"alfa": tr("alpha", "alfa"), "theta": "theta", "beta": "beta"}
        for name, colour in colours.items():
            ax.plot(minutes_axis, 100 * series[name], color=colour, lw=1.6, label=names[name])
        for axis in (axes[0][0], axes[1][0]):
            for k, t in enumerate(distr):
                axis.axvline((t - start) / 60, color=plots.RED, lw=1, alpha=0.6,
                             label=tr("distraction", "distrazione") if k == 0 and axis is ax else None)
        ax.set_ylabel(tr("relative power (%)", "potenza relativa (%)"))
        ax.set_title(tr("Brain waves during the meditation (red lines = you noticed a distraction)",
                        "Onde cerebrali durante la meditazione (linee rosse = ti sei accorto di una distrazione)"))
        ax.legend(loc="upper right", ncol=4)
        ax2 = axes[1][0]
        ax2.plot(minutes_axis, series["muscoli"], color=plots.PURPLE, lw=1.6,
                 label=tr("muscle index", "indice dei muscoli"))
        ax2.axhline(threshold, color="k", ls="--", lw=1,
                    label=tr("above the line: tense muscles", "oltre la linea: muscoli tesi"))
        ax2.fill_between(minutes_axis, threshold, series["muscoli"], where=series["muscoli"] >= threshold,
                         color=plots.PURPLE, alpha=0.2)
        ax2.set_ylim(bottom=0)
        ax2.set_xlabel(tr("minutes from the start of the meditation", "minuti dall'inizio della meditazione"))
        ax2.set_ylabel(tr("muscles (30-45 / 1-30 Hz)", "muscoli (30-45 / 1-30 Hz)"))
        ax2.set_title(tr("Tension of the neck and jaw muscles (if it rises, beta rises too because of the muscles)",
                         "Tensione dei muscoli di collo e mascella (se sale, anche il beta sale per colpa dei muscoli)"))
        ax2.legend(loc="upper left")
        ax2.set_xlim(ax.get_xlim())
        fig.tight_layout()
        images.append((self.session.save_figure(fig, "bande_nel_tempo.png",
                                                tr("Bands and muscles over time", "Bande e muscoli nel tempo")),
                       tr("Top: alpha (orange) usually rises with relaxation; theta (green) in deeper states or with "
                          "drowsiness; beta (blue) with mental activity. Bottom: muscle tension. When the purple curve "
                          "goes above the dashed line, beta is 'polluted' by the muscles.",
                          "Sopra: alfa (arancione) di solito sale con il rilassamento; theta (verde) negli stati più "
                          "profondi o con la sonnolenza; beta (blu) con l'attività mentale. Sotto: la tensione dei "
                          "muscoli. Quando la curva viola supera la linea tratteggiata, il beta è 'sporcato' dai "
                          "muscoli.")))

        # ---- around the distractions (curiosity)
        before_after = None
        if len(distr) >= 3 and len(times):
            def mean_if_any(mask):
                values = series["alfa"][mask]
                return float(values.mean()) if len(values) else None
            before = [mean_if_any((times >= t - 20) & (times < t - 5)) for t in distr]
            after = [mean_if_any((times > t + 5) & (times <= t + 20)) for t in distr]
            before = [v for v in before if v is not None]
            after = [v for v in after if v is not None]
            if before and after:
                before_after = {"alfa_prima": float(np.mean(before)), "alfa_dopo": float(np.mean(after))}

        # ---- dominant rhythm (peak between 7 and 13 Hz over the whole meditation)
        f_all, P_all = analysis.psd(xm, fs, window_s=4.0)
        peak = analysis.alpha_peak(f_all, P_all) if f_all is not None else None

        # ---- data for the interactive report (report.html) and for the results window
        d = {"duration_s": duration, "distractions_min": [(t - start) / 60 for t in distr], "first": first,
             "last": last, "threshold": threshold, "tense_minutes": tense_minutes, "correlation": correlation,
             "minutes": minutes, "peak_hz": peak, "before_after": before_after,
             "series_minutes": list(minutes_axis), "series": {k: list(v) for k, v in series.items()}}
        html = report_meditation.simple_in_short_html(d) + "<p style='font-size:16px'>👉 " + tr(
            "Press <b>Open the report in the browser</b>: there you find the interactive charts (hovering with the "
            "mouse shows the values explained), the minute-by-minute table and the meaning of every wave.",
            "Premi <b>Apri il report nel browser</b>: lì trovi i grafici interattivi (passando il mouse vedi i valori "
            "spiegati), la tabella minuto per minuto e il significato di ogni onda.") + "</p>"
        # risultati.json (keys are part of the data format)
        results = {"durata_s": duration, "distrazioni": len(distr),
                   "tempi_distrazioni_s": [round(t - start, 1) for t in distr],
                   "primo_terzo": first, "ultimo_terzo": last, "minuti": minutes, "attorno_distrazioni": before_after,
                   "minuti_con_muscoli_tesi": tense_minutes, "somiglianza_beta_muscoli": correlation,
                   "ritmo_dominante_hz": peak}
        summary = tr(f"{len(distr)} distractions; alpha {100 * first['alfa']:.0f}%→{100 * last['alfa']:.0f}%",
                     f"{len(distr)} distrazioni; alfa {100 * first['alfa']:.0f}%→{100 * last['alfa']:.0f}%")
        return {"html": html, "results": results, "images": images, "summary": summary,
                "make_report": lambda session: report_meditation.make(session, d)}


def main():
    run_app(Meditation)


if __name__ == "__main__":
    main()
