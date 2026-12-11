"""6. Auditory oddball: the P300, the brain's response to the rare sounds you pay attention to."""
import random

import numpy as np
import pylsl
from PyQt5.QtCore import Qt, QTimer
from PyQt5.QtWidgets import QComboBox, QInputDialog, QLabel
from scipy import stats

from .. import analysis, config, montages, plots
from ..base import ExperimentWindow, Phase, button, run_app
from ..lang import tr

SOA_S = (1.1, 1.4)
RARE_FRACTION = 0.2
P300_WINDOW = (0.25, 0.50)    # seconds after the sound
RARE, FREQUENT = "raro", "frequente"     # tone kinds, part of the data format


def make_sequence(n, rng):
    """Frequent and rare tones: the first 5 frequent, and at least 2 frequent between two rare ones."""
    n_rare = int(round(n * RARE_FRACTION))
    n_freq = n - n_rare
    extra = n_freq - (5 + 2 * n_rare)
    if extra < 0:
        n_rare = max(1, (n_freq - 5) // 2)
        extra = n_freq - (5 + 2 * n_rare)
    gaps = np.bincount(rng.choices(range(n_rare + 1), k=extra), minlength=n_rare + 1) if extra > 0 else [0] * (n_rare + 1)
    sequence = [FREQUENT] * (5 + int(gaps[0]))
    for k in range(n_rare):
        sequence += [RARE] + [FREQUENT] * (2 + int(gaps[k + 1]))
    return sequence


class Oddball(ExperimentWindow):
    KIND = "oddball_p300"
    TITLE = "Oddball (P300)"
    SUBTITLE = tr("Count the high-pitched sounds: the brain responds to rare sounds with a wave called P300.",
                  "Conta i suoni acuti: il cervello risponde ai suoni rari con un'onda chiamata P300.")
    MONTAGE = montages.VERTEX

    def instructions_html(self):
        return tr("""
        <h3>What it is for</h3>
        <p>When something <b>rare and important</b> catches your attention, the brain produces a positive wave
        about 300 thousandths of a second later: the <b>P300</b>. It is the most studied attention signal in EEG
        research. It is tiny, so you need to <b>average many repetitions</b>: that is why the test lasts a few
        minutes.</p>
        <h3>What you will do (about 5 minutes)</h3>
        <ol>
        <li>Try the sounds with the button below and adjust the volume (headphones or speakers, comfortable volume).</li>
        <li>You will hear a series of beeps: almost all <b>low</b> (all the same), every now and then a <b>high</b> one.</li>
        <li><b>Silently count only the high sounds.</b> At the end I will ask you how many you counted.</li>
        <li>Keep your eyes open on the cross, keep still, jaw relaxed.</li>
        </ol>
        <h3>Tips</h3>
        <ul>
        <li>Blink as little as possible; if you must, do it right after a low sound.</li>
        <li>It is the most delicate test: the yellow electrode must be well attached to the skin on the top of the head
        (see the drawing). If the Signal check is red, better fix it first.</li>
        </ul>
        <h3>What you get</h3>
        <p>The chart of the mean response to the rare and frequent sounds, their difference between 250 and 500 ms
        (the P300), how many trials were valid and whether the count was right. The value is in ADC counts: compare it
        between your sessions, not with the microvolts of the studies.</p>
        """, """
        <h3>A cosa serve</h3>
        <p>Quando qualcosa di <b>raro e importante</b> attira la tua attenzione, il cervello produce un'onda positiva
        circa 300 millesimi di secondo dopo: la <b>P300</b>. È il segnale dell'attenzione più studiato nella ricerca
        sull'EEG. È minuscola, quindi bisogna fare la <b>media di molte ripetizioni</b>: per questo il test dura
        qualche minuto.</p>
        <h3>Cosa farai (circa 5 minuti)</h3>
        <ol>
        <li>Prova i suoni con il pulsante qui sotto e regola il volume (cuffie o casse, volume comodo).</li>
        <li>Sentirai una serie di beep: quasi tutti <b>gravi</b> (uguali tra loro), ogni tanto uno <b>acuto</b>.</li>
        <li><b>Conta a mente solo i suoni acuti.</b> Alla fine ti chiederò quanti ne hai contati.</li>
        <li>Tieni gli occhi aperti sulla croce, stai fermo, mascella rilassata.</li>
        </ol>
        <h3>Consigli</h3>
        <ul>
        <li>Sbatti le palpebre il meno possibile; se devi, fallo subito dopo un suono grave.</li>
        <li>È il test più delicato: l'elettrodo giallo deve essere ben attaccato alla pelle sulla sommità della testa
        (vedi il disegno). Se il Controllo segnale è rosso, meglio sistemarlo prima.</li>
        </ul>
        <h3>Cosa ottieni</h3>
        <p>Il grafico della risposta media ai suoni rari e a quelli frequenti, la loro differenza tra 250 e 500 ms
        (la P300), quante prove erano valide e se il conteggio era giusto. Il valore è in conteggi ADC: si confronta
        tra le tue sessioni, non con i microvolt degli studi.</p>
        """)

    def build_options(self, layout):
        layout.addWidget(QLabel(tr("Number of sounds:", "Numero di suoni:")))
        self.tones_choice = QComboBox()
        self.tones_choice.addItem(tr("250 (about 5 minutes, recommended)", "250 (circa 5 minuti, consigliato)"), 250)
        self.tones_choice.addItem(tr("400 (about 8 minutes, more precise)", "400 (circa 8 minuti, più preciso)"), 400)
        layout.addWidget(self.tones_choice)
        layout.addSpacing(20)
        layout.addWidget(button(tr("Try the sounds 🔊", "Prova i suoni 🔊"), action=self._try_sounds))
        layout.addStretch(1)
        return True

    def _try_sounds(self):
        self.sounds.play("low")
        QTimer.singleShot(700, lambda: self.sounds.play("low"))
        QTimer.singleShot(1400, lambda: self.sounds.play("high"))

    def read_options(self):
        n = self.tones_choice.currentData()
        if config.DURATION_SCALE < 1:     # automated tests only
            n = max(40, int(n * config.DURATION_SCALE))
        self.parameters = {"suoni": n, "frazione_rari": RARE_FRACTION, "tono_frequente_hz": 1000,
                           "tono_raro_hz": 1500, "durata_tono_ms": 70, "intervallo_s": list(SOA_S),
                           "finestra_p300_s": list(P300_WINDOW)}

    def run(self):
        self.rng = random.Random()
        self.sequence = make_sequence(self.parameters["suoni"], self.rng)
        self.tones = []
        self.i = -1
        self.count = None
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.setTimerType(Qt.PreciseTimer)
        self._timer.timeout.connect(self._next)
        if not self.sounds.active:
            self.display(tr("Audio not available", "Audio non disponibile"),
                         tr("I cannot play sounds:", "Non posso suonare:") + f" {self.sounds.error}", "blank")
            return
        self.run_phases([Phase("preparazione", 10, tr("Count the HIGH sounds", "Conta i suoni ACUTI"),
                               tr("Eyes on the cross, keep still. The sounds start soon.",
                                  "Occhi sulla croce, stai fermo. I suoni iniziano tra poco."))], self._start_tones)

    def _start_tones(self):
        self.display(tr("Count the high sounds", "Conta i suoni acuti"), "", "cross")
        self.session.event("inizio_toni", f"{len(self.sequence)} suoni")
        self._next()

    def _next(self):
        self.i += 1
        if self.i >= len(self.sequence):
            self.session.event("fine_toni")
            QTimer.singleShot(1500, self._ask_count)
            return
        kind = self.sequence[self.i]
        t = pylsl.local_clock()
        self.sounds.play("high" if kind == RARE else "low")
        self.tones.append((t, kind))
        self.session.event("tono", f"{self.i + 1};{kind}", t)
        self.r_bar.setValue(int(100 * (self.i + 1) / len(self.sequence)))
        self._timer.start(int(1000 * self.rng.uniform(*SOA_S)))

    def _ask_count(self):
        if not self.running:
            return
        value, ok = QInputDialog.getInt(self, tr("Count", "Conteggio"),
                                        tr("How many HIGH sounds did you count?", "Quanti suoni ACUTI hai contato?"),
                                        0, 0, 999)
        self.count = value if ok else None
        self.session.event("conteggio", str(self.count))
        self.finish(True)

    def stop_experiment(self):
        if hasattr(self, "_timer"):
            self._timer.stop()

    def analyse(self, completed):
        T, x = self.signal()
        fs = self.stream.fs
        y = analysis.filtered(x, fs, 0.5, 20.0)
        groups, amplitudes = {}, {}
        trial_rows = []
        for kind in (RARE, FREQUENT):
            times = [t for t, k in self.tones if k == kind]
            axis, ep, kept = analysis.epochs(T, y, times, fs, 0.2, 0.8)
            ok = analysis.reject_artifacts(ep)
            groups[kind] = ep[ok]
            m = (axis >= P300_WINDOW[0]) & (axis <= P300_WINDOW[1])
            amplitudes[kind] = groups[kind][:, m].mean(axis=1) if len(groups[kind]) else np.zeros(0)
            for j, k in enumerate(kept):
                trial_rows.append([kind, round(times[k] - self.session.t0, 4), bool(ok[j]),
                                   round(float(ep[j][m].mean()), 3)])
        self.session.save_csv("prove.csv", ["tipo", "tempo_s", "valida", "ampiezza_250_500ms"], trial_rows,
                              tr("Every sound: kind, time, whether it was kept (no artefacts) and mean amplitude "
                                 "250-500 ms",
                                 "Ogni suono: tipo, tempo, se è stato tenuto (senza artefatti) e ampiezza media "
                                 "250-500 ms"))
        n_r, n_f = len(groups[RARE]), len(groups[FREQUENT])
        if n_r < 10 or n_f < 20:
            raise ValueError(tr(f"Too few valid trials (rare {n_r}, frequent {n_f}): redo the test with a better "
                                f"signal.",
                                f"Troppe poche prove valide (rari {n_r}, frequenti {n_f}): rifai il test con un "
                                f"segnale migliore."))
        mean_r, mean_f = groups[RARE].mean(axis=0), groups[FREQUENT].mean(axis=0)
        difference = mean_r - mean_f
        m = (axis >= P300_WINDOW[0]) & (axis <= P300_WINDOW[1])
        p300 = float(difference[m].mean())
        search = (axis >= 0.25) & (axis <= 0.60)
        latency = float(axis[search][np.argmax(mean_r[search])] * 1000)
        test = stats.ttest_ind(amplitudes[RARE], amplitudes[FREQUENT], equal_var=False)
        p = float(test.pvalue)
        if p300 > 0 and p < 0.01:
            verdict, colour = tr("P300 visible ✓", "P300 visibile ✓"), "#2ecc71"
        elif p300 > 0 and p < 0.05:
            verdict, colour = tr("P300 likely", "P300 probabile"), "#f1c40f"
        else:
            verdict, colour = tr("P300 not clear", "P300 non chiara"), "#e74c3c"
        self.session.save_csv("medie.csv", ["ms", "media_rari", "media_frequenti", "differenza"],
                              [[round(a * 1000, 1), r, f, d] for a, r, f, d in zip(axis, mean_r, mean_f, difference)],
                              tr("Mean response to the rare and frequent sounds and their difference",
                                 "Risposta media ai suoni rari, frequenti e differenza"))

        fig, axes = plots.figure(1, 1, height=3.8)
        ax = axes[0][0]
        for group, mean, colour, name in ((RARE, mean_r, plots.RED, tr("high sounds (rare)", "suoni acuti (rari)")),
                                          (FREQUENT, mean_f, plots.BLUE,
                                           tr("low sounds (frequent)", "suoni gravi (frequenti)"))):
            error = groups[group].std(axis=0, ddof=1) / np.sqrt(len(groups[group]))
            ax.plot(axis * 1000, mean, color=colour, lw=1.8, label=f"{name}, {len(groups[group])} " + tr("trials", "prove"))
            ax.fill_between(axis * 1000, mean - error, mean + error, color=colour, alpha=0.15)
        ax.plot(axis * 1000, difference, color="k", lw=1, ls="--", label=tr("difference", "differenza"))
        ax.axvspan(P300_WINDOW[0] * 1000, P300_WINDOW[1] * 1000, color=plots.ORANGE, alpha=0.12,
                   label=tr("P300 window", "finestra P300"))
        ax.axvline(0, color="k", lw=0.8)
        ax.axhline(0, color="k", lw=0.5)
        ax.set_xlabel(tr("ms from the sound", "ms dal suono"))
        ax.set_ylabel(tr("amplitude (ADC counts)", "ampiezza (conteggi ADC)"))
        ax.set_title(tr("Mean brain response to the sounds", "Risposta media del cervello ai suoni"))
        ax.legend(fontsize=8)
        fig.tight_layout()
        images = [(self.session.save_figure(fig, "p300.png", tr("Mean response to the sounds",
                                                                "Risposta media ai suoni")),
                   tr("If the P300 is there, the red curve (rare sounds) rises above the blue one in the orange band.",
                      "Se c'è la P300, la curva rossa (suoni rari) sale sopra la blu nella fascia arancione."))]

        n_true_rare = sum(1 for _, k in self.tones if k == RARE)
        if self.count is None:
            count_text = tr("Count not entered.", "Conteggio non inserito.")
        else:
            count_error = self.count - n_true_rare
            exact = count_error == 0
            count_text = tr(
                f"You counted <b>{self.count}</b> high sounds out of <b>{n_true_rare}</b> "
                + ("(perfect!)." if exact else f"(difference {count_error:+d}).")
                + " A count close to the true one means you stayed attentive.",
                f"Hai contato <b>{self.count}</b> suoni acuti su <b>{n_true_rare}</b> "
                + ("(perfetto!)." if exact else f"(differenza {count_error:+d}).")
                + " Un conteggio vicino a quello vero indica che sei rimasto attento.")
        html = tr(f"""
        <h2 style='color:{colour}'>{verdict}</h2>
        <p style='font-size:17px'>Difference rare − frequent between 250 and 500 ms: <b>{p300:.1f}</b> (ADC counts);
        peak of the response to the rare sounds at about <b>{latency:.0f} ms</b>.</p>
        <p>Valid trials: {n_r} rare and {n_f} frequent (the others were discarded because of blinks or movements).
        Probability that the difference is only noise: p = {p:.3g} (below 0.01 is a good sign).</p>
        <p>{count_text}</p>
        <p style='color:#888'>The exact time of the peak includes the Bluetooth and audio delay, so the comparison
        between your sessions counts more than the number itself.</p>
        """, f"""
        <h2 style='color:{colour}'>{verdict}</h2>
        <p style='font-size:17px'>Differenza rari − frequenti tra 250 e 500 ms: <b>{p300:.1f}</b> (conteggi ADC);
        picco della risposta ai rari a circa <b>{latency:.0f} ms</b>.</p>
        <p>Prove valide: {n_r} rari e {n_f} frequenti (le altre sono state scartate per battiti di ciglia o movimenti).
        Probabilità che la differenza sia solo rumore: p = {p:.3g} (sotto 0,01 è un buon segno).</p>
        <p>{count_text}</p>
        <p style='color:#888'>Il momento esatto del picco include il ritardo del Bluetooth e dell'audio, quindi conta
        il confronto tra le tue sessioni più del numero in sé.</p>
        """)
        results = {"giudizio": verdict, "p300_differenza_250_500ms": p300, "latenza_picco_rari_ms": latency,
                   "p_valore": p, "prove_valide_rari": n_r, "prove_valide_frequenti": n_f,
                   "suoni_totali": len(self.tones), "rari_veri": n_true_rare, "conteggio_utente": self.count}
        return {"html": html, "results": results, "images": images,
                "summary": f"{verdict}; diff {p300:.1f}; p={p:.2g}"}


def main():
    run_app(Oddball)


if __name__ == "__main__":
    main()
