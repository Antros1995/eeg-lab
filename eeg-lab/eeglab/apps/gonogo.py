"""5. Go/NoGo: attention, speed and impulse control."""
import random

import numpy as np
import pylsl
from PyQt5.QtCore import Qt, QTimer

from .. import analysis, config, montages, plots
from ..base import ExperimentWindow, Phase, run_app
from ..lang import tr
from .rest import previous_sessions

GO_LETTERS = list("ABCDEFHKLMNPRSTUVZ")
NOGO = "X"
STIMULUS_MS = 250
SOA_S = (1.1, 1.4)          # time between the start of one letter and the next
MIN_RT_MS = 150             # faster responses = anticipated (pressed before seeing)

# Trial outcomes. The values are part of the data format (prove.csv, eventi.csv).
CORRECT, OMISSION, ANTICIPATED = "corretta", "omissione", "anticipata"
COMMISSION, CORRECT_INHIBITION = "commissione", "inibizione_corretta"


def make_sequence(n_go, n_nogo, rng):
    """Random order, but with the first 3 letters 'go' and never more than 2 X in a row."""
    while True:
        kinds = ["go"] * n_go + ["nogo"] * n_nogo
        rng.shuffle(kinds)
        if "nogo" in kinds[:3]:
            continue
        if any(kinds[i] == kinds[i + 1] == kinds[i + 2] == "nogo" for i in range(len(kinds) - 2)):
            continue
        break
    trials, previous = [], None
    for k in kinds:
        if k == "nogo":
            letter = NOGO
        else:
            letter = rng.choice([c for c in GO_LETTERS if c != previous])
        previous = letter
        trials.append({"kind": k, "letter": letter, "t": None, "response_t": None, "rt_ms": None, "outcome": None})
    return trials


def judge(trial):
    if trial["kind"] == "go":
        if trial["rt_ms"] is None:
            return OMISSION
        return ANTICIPATED if trial["rt_ms"] < MIN_RT_MS else CORRECT
    return COMMISSION if trial["rt_ms"] is not None else CORRECT_INHIBITION


class GoNoGo(ExperimentWindow):
    KIND = "go_nogo"
    TITLE = "Go/NoGo"
    SUBTITLE = tr("Attention and impulse control: press for every letter, except the X.",
                  "Attenzione e controllo degli impulsi: premi per ogni lettera, tranne la X.")
    MONTAGE = montages.VERTEX
    EEG_REQUIRED = False

    def instructions_html(self):
        return tr("""
        <h3>What it is for</h3>
        <p>It measures three aspects of attention: <b>how fast you are</b>, <b>how consistent you are</b> (whether your
        times change a lot from one letter to the next) and <b>how well you can hold back</b> when you must not respond.
        These aspects are among the most studied in attention research. Here they are for comparing yourself with
        yourself on different days, <b>not for a diagnosis</b>.</p>
        <h3>What you will do (about 5 minutes)</h3>
        <ol>
        <li>Letters appear in the middle of the screen, one at a time, for a moment.</li>
        <li>Press <b>SPACE</b> as fast as possible for <b>every letter</b>…</li>
        <li>…<b>except when the X appears</b>: then <b>do not press</b>.</li>
        <li>First a <b>practice of 10 letters</b> with a comment after every answer. Then press SPACE for the real test:
        <b>160 letters</b>, without comments.</li>
        </ol>
        <h3>Tips</h3>
        <ul>
        <li>Speed and accuracy both count: do not wait too long, but do not press at random.</li>
        <li>If you make a mistake, do not think about it and carry on.</li>
        <li>With the electrodes on, use an external keyboard if you can: touching the laptop increases the hum.</li>
        </ul>
        <h3>What you get</h3>
        <p>Mean reaction time, variability of the times, missed letters (<i>omissions</i>), X pressed by mistake
        (<i>commissions</i>), comparison between the first and second half (drop in attention) and between your
        sessions. With the electrodes there is also an exploratory chart of the brain's response to the X.</p>
        """, """
        <h3>A cosa serve</h3>
        <p>Misura tre cose dell'attenzione: <b>quanto sei veloce</b>, <b>quanto sei costante</b> (se i tuoi tempi
        cambiano molto da una lettera all'altra) e <b>quanto riesci a trattenerti</b> quando non devi rispondere.
        Questi aspetti sono tra quelli più studiati nella ricerca sull'attenzione. Qui servono per confrontarti con te
        stesso in giorni diversi, <b>non per una diagnosi</b>.</p>
        <h3>Cosa farai (circa 5 minuti)</h3>
        <ol>
        <li>Al centro dello schermo compaiono delle lettere, una alla volta, per un attimo.</li>
        <li>Premi <b>SPAZIO</b> il più velocemente possibile per <b>ogni lettera</b>…</li>
        <li>…<b>tranne quando compare la X</b>: allora <b>non premere</b>.</li>
        <li>Prima una <b>prova di 10 lettere</b> con un commento dopo ogni risposta. Poi premi SPAZIO per il test vero:
        <b>160 lettere</b>, senza commenti.</li>
        </ol>
        <h3>Consigli</h3>
        <ul>
        <li>Velocità e precisione contano entrambe: non aspettare troppo, ma non premere a caso.</li>
        <li>Se sbagli, non pensarci e continua.</li>
        <li>Con gli elettrodi addosso usa se puoi una tastiera esterna: toccare il portatile aumenta il ronzio.</li>
        </ul>
        <h3>Cosa ottieni</h3>
        <p>Tempo di reazione medio, variabilità dei tempi, lettere mancate (<i>omissioni</i>), X premute per sbaglio
        (<i>commissioni</i>), confronto tra prima e seconda metà (calo dell'attenzione) e tra le tue sessioni.
        Con gli elettrodi c'è anche un grafico esplorativo della risposta del cervello alle X.</p>
        """)

    def read_options(self):
        n_go, n_nogo = 120, 40
        if config.DURATION_SCALE < 1:      # automated tests only
            n_go, n_nogo = max(6, int(n_go * config.DURATION_SCALE)), max(3, int(n_nogo * config.DURATION_SCALE))
        self.parameters = {"lettere_go": n_go, "lettere_nogo": n_nogo, "lettera_nogo": NOGO,
                           "durata_lettera_ms": STIMULUS_MS, "intervallo_s": list(SOA_S),
                           "risposta_minima_ms": MIN_RT_MS, "prova_lettere": 10}

    # ------------------------------------------------------------------ running
    def run(self):
        self.rng = random.Random()
        self.state = "intro"
        self.block = None
        self.trials = []
        self.i = -1
        self._t_hide = QTimer(self)
        self._t_hide.setSingleShot(True)
        self._t_hide.setTimerType(Qt.PreciseTimer)
        self._t_hide.timeout.connect(self._hide)
        self._t_next = QTimer(self)
        self._t_next.setSingleShot(True)
        self._t_next.setTimerType(Qt.PreciseTimer)
        self._t_next.timeout.connect(self._next)
        self.practice_results = []
        self.run_phases([Phase("preparazione", 6, tr("Practice", "Prova"),
                               tr("Press SPACE for every letter, except the X",
                                  "Premi SPAZIO per ogni lettera, tranne la X"))],
                        lambda: self._start_block("prova"))

    def _start_block(self, name):
        """name: "prova" (practice) or "test"; it ends up in the events."""
        self.block = name
        self.state = "block"
        if name == "prova":
            self.trials = make_sequence(7, 3, self.rng)
        else:
            self.trials = make_sequence(self.parameters["lettere_go"], self.parameters["lettere_nogo"], self.rng)
        self.i = -1
        self.display("", "", "blank")
        self.session.event(f"inizio_blocco_{name}", f"{len(self.trials)} lettere")
        self._t_next.start(800)

    def _close_trial(self):
        if 0 <= self.i < len(self.trials):
            p = self.trials[self.i]
            p["outcome"] = judge(p)
            self.session.event("esito", f"{self.block};{self.i + 1};{p['outcome']}")
            if self.block == "prova":
                comments = {
                    CORRECT: (tr("Good!", "Bene!"), config.COLOR_GREEN),
                    CORRECT_INHIBITION: (tr("Good, you did not press on the X!", "Bene, non hai premuto sulla X!"),
                                         config.COLOR_GREEN),
                    OMISSION: (tr("Press for every letter (except the X)", "Premi per ogni lettera (tranne la X)"),
                               config.COLOR_YELLOW),
                    ANTICIPATED: (tr("Too early: wait until you see the letter",
                                     "Troppo presto: aspetta di vedere la lettera"), config.COLOR_YELLOW),
                    COMMISSION: (tr("Do not press on the X!", "Sulla X non devi premere!"), config.COLOR_RED),
                }
                text, colour = comments[p["outcome"]]
                self.r_subtext.setText(f"<span style='color:{colour}'>{text}</span>")

    def _next(self):
        self._close_trial()
        self.i += 1
        if self.i >= len(self.trials):
            self._end_block()
            return
        p = self.trials[self.i]
        self.stimulus.show_text(p["letter"], config.COLOR_TEXT, 150)
        p["t"] = pylsl.local_clock()
        self.session.event("lettera", f"{self.block};{self.i + 1};{p['kind']};{p['letter']}", p["t"])
        if self.block == "test":
            self.r_bar.setValue(int(100 * (self.i + 1) / len(self.trials)))
        self._t_hide.start(STIMULUS_MS)
        self._t_next.start(int(1000 * self.rng.uniform(*SOA_S)))

    def _hide(self):
        self.stimulus.cross()

    def _end_block(self):
        self.session.event(f"fine_blocco_{self.block}")
        if self.block == "prova":
            self.practice_results = self.trials
            self.state = "waiting_space"
            self.display(tr("Practice over", "Prova finita"),
                         tr("Now the real test: 160 letters, about 4 minutes, without comments.<br>"
                            "Press <b>SPACE</b> when you are ready.",
                            "Ora il test vero: 160 lettere, circa 4 minuti, senza commenti.<br>"
                            "Premi <b>SPAZIO</b> quando sei pronto."), "blank")
        else:
            self.finish(True)

    def key(self, event):
        if event.key() != Qt.Key_Space:
            return False
        t = pylsl.local_clock()
        if self.state == "waiting_space":
            self.state = "intro"
            self.run_phases([Phase("pronti", 3, "Test", tr("Press SPACE for every letter, except the X",
                                                           "Premi SPAZIO per ogni lettera, tranne la X"))],
                            lambda: self._start_block("test"))
            return True
        if self.state != "block" or not (0 <= self.i < len(self.trials)):
            return True
        p = self.trials[self.i]
        if p["response_t"] is None:
            p["response_t"] = t
            p["rt_ms"] = (t - p["t"]) * 1000
            self.session.event("risposta", f"{self.block};{self.i + 1};{p['rt_ms']:.0f}", t)
        else:
            self.session.event("risposta_extra", f"{self.block};{self.i + 1}", t)
        return True

    def stop_experiment(self):
        for timer in ("_t_hide", "_t_next"):
            if hasattr(self, timer):
                getattr(self, timer).stop()
        if getattr(self, "state", None) == "block":
            self._close_trial()

    # ------------------------------------------------------------------ results
    def analyse(self, completed):
        if self.block != "test":
            raise ValueError(tr("The real test did not start (only the practice).",
                                "Il test vero non è iniziato (solo la prova)."))
        trials = [p for p in self.trials if p["outcome"] is not None]
        rows = [[k + 1, p["kind"], p["letter"], round(p["t"] - self.session.t0, 4) if p["t"] else "",
                 "" if p["rt_ms"] is None else round(p["rt_ms"], 1), p["outcome"]] for k, p in enumerate(trials)]
        self.session.save_csv("prove.csv", ["numero", "tipo", "lettera", "tempo_s", "tempo_reazione_ms", "esito"],
                              rows, tr("Every letter of the real test: kind, reaction time and outcome",
                                       "Ogni lettera del test vero: tipo, tempo di reazione ed esito"))
        go = [p for p in trials if p["kind"] == "go"]
        nogo = [p for p in trials if p["kind"] == "nogo"]
        rt = np.array([p["rt_ms"] for p in go if p["outcome"] == CORRECT])
        if len(rt) < 3:
            raise ValueError(tr("Too few correct responses to compute the times.",
                                "Troppo poche risposte corrette per calcolare i tempi."))
        omissions = sum(p["outcome"] == OMISSION for p in go)
        anticipated = sum(p["outcome"] == ANTICIPATED for p in go)
        commissions = sum(p["outcome"] == COMMISSION for p in nogo)
        mean, median, dev = float(rt.mean()), float(np.median(rt)), float(rt.std(ddof=1))
        cv = dev / mean

        def half(trial_list):
            r = np.array([p["rt_ms"] for p in trial_list if p["kind"] == "go" and p["outcome"] == CORRECT])
            n_go = sum(p["kind"] == "go" for p in trial_list) or 1
            n_nogo = sum(p["kind"] == "nogo" for p in trial_list) or 1
            return {"rt_medio_ms": float(r.mean()) if len(r) else None,
                    "variabilita_ms": float(r.std(ddof=1)) if len(r) > 1 else None,
                    "omissioni_pct": 100 * sum(p["outcome"] == OMISSION for p in trial_list) / n_go,
                    "commissioni_pct": 100 * sum(p["outcome"] == COMMISSION for p in trial_list) / n_nogo}
        half1, half2 = half(trials[:len(trials) // 2]), half(trials[len(trials) // 2:])

        # ---- behaviour charts
        images = []
        fig, axes = plots.figure(1, 2, height=3.4)
        ax = axes[0][0]
        idx_go = [k + 1 for k, p in enumerate(trials) if p["kind"] == "go" and p["outcome"] == CORRECT]
        ax.plot(idx_go, rt, "o", ms=3, color=plots.BLUE, label=tr("correct responses", "risposte corrette"))
        if len(rt) >= 10:
            moving = np.convolve(rt, np.ones(10) / 10, mode="valid")
            ax.plot(idx_go[9:], moving, color=plots.ORANGE, lw=2, label=tr("moving average (10)", "media mobile (10)"))
        err = [(k + 1, p["rt_ms"]) for k, p in enumerate(trials) if p["outcome"] == COMMISSION]
        if err:
            ax.plot(*zip(*err), "x", color=plots.RED, ms=8, mew=2,
                    label=tr("X pressed (commission)", "X premuta (commissione)"))
        om = [k + 1 for k, p in enumerate(trials) if p["outcome"] == OMISSION]
        if om:
            ax.plot(om, [max(rt) * 1.1] * len(om), "v", color=plots.GREY, label=tr("missed letter", "lettera mancata"))
        ax.set_xlabel(tr("letter no.", "lettera n."))
        ax.set_ylabel(tr("reaction time (ms)", "tempo di reazione (ms)"))
        ax.set_title(tr("Reaction times during the test", "Tempi di reazione durante il test"))
        ax.legend(fontsize=8)
        ax = axes[0][1]
        ax.hist(rt, bins=20, color=plots.BLUE, alpha=0.8)
        ax.axvline(mean, color=plots.ORANGE, lw=2, label=tr(f"mean {mean:.0f} ms", f"media {mean:.0f} ms"))
        ax.set_xlabel(tr("reaction time (ms)", "tempo di reazione (ms)"))
        ax.set_title(tr("Distribution of the times", "Distribuzione dei tempi"))
        ax.legend()
        fig.tight_layout()
        images.append((self.session.save_figure(fig, "tempi_reazione.png", tr("Reaction times", "Tempi di reazione")),
                       tr("Left: the times letter by letter (if the orange line rises towards the end, attention "
                          "dropped); right: how spread out they are.",
                          "A sinistra i tempi lettera per lettera (se la linea arancione sale verso la fine, "
                          "l'attenzione è calata); a destra quanto sono sparsi.")))

        # ---- brain response (if the electrodes are on)
        eeg_html = ""
        if self.with_eeg:
            eeg_html, image = self._eeg_analysis(trials)
            if image:
                images.append(image)

        # ---- comparison with the past sessions
        history_rows = ""
        for s in previous_sessions(self.KIND, excluded=self.session.folder)[-10:]:
            r = s["results"]
            history_rows += (f"<tr><td>{s['start'].replace('T', ' ')[:16]}</td><td>{(r.get('rt_medio_ms') or 0):.0f}</td>"
                             f"<td>{(r.get('variabilita_ms') or 0):.0f}</td><td>{(r.get('omissioni_pct') or 0):.1f}%</td>"
                             f"<td>{(r.get('commissioni_pct') or 0):.1f}%</td></tr>")
        om_pct = 100 * omissions / max(len(go), 1)
        co_pct = 100 * commissions / max(len(nogo), 1)
        history_rows += (f"<tr style='font-weight:bold'><td>{tr('today', 'oggi')}</td><td>{mean:.0f}</td>"
                         f"<td>{dev:.0f}</td><td>{om_pct:.1f}%</td><td>{co_pct:.1f}%</td></tr>")

        def f(v, fmt="{:.0f}"):
            return "–" if v is None else fmt.format(v)
        html = tr(f"""
        <h2>Go/NoGo: {len(trials)} letters</h2>
        <table>
        <tr><td><b>Mean reaction time</b></td><td>{mean:.0f} ms (median {median:.0f} ms)</td></tr>
        <tr><td><b>Variability of the times</b></td><td>{dev:.0f} ms (coefficient of variation {cv:.2f})</td></tr>
        <tr><td><b>Missed letters</b> (omissions)</td><td>{omissions} of {len(go)} ({om_pct:.1f}%)</td></tr>
        <tr><td><b>X pressed by mistake</b> (commissions)</td><td>{commissions} of {len(nogo)} ({co_pct:.1f}%)</td></tr>
        <tr><td><b>Anticipated responses</b> (&lt; {MIN_RT_MS} ms)</td><td>{anticipated}</td></tr>
        </table>
        <h3>First half → second half</h3>
        <p>Mean time {f(half1['rt_medio_ms'])} → {f(half2['rt_medio_ms'])} ms ·
        variability {f(half1['variabilita_ms'])} → {f(half2['variabilita_ms'])} ms ·
        omissions {half1['omissioni_pct']:.1f}% → {half2['omissioni_pct']:.1f}% ·
        commissions {half1['commissioni_pct']:.1f}% → {half2['commissioni_pct']:.1f}%</p>
        <p style='color:#888'>How to read them: <b>variability</b> tells how consistent your attention is (lower = more
        consistent); <b>commissions</b> measure impulsivity; <b>omissions</b> distractions. If they get worse in the
        second half, attention dropped over time. The times include a small fixed delay of screen and keyboard,
        the same in every session.</p>
        {eeg_html}
        <h3>Your sessions</h3>
        <table><tr><th>date</th><th>mean time (ms)</th><th>variability (ms)</th><th>omissions</th><th>commissions</th></tr>
        {history_rows}</table>
        """, f"""
        <h2>Go/NoGo: {len(trials)} lettere</h2>
        <table>
        <tr><td><b>Tempo di reazione medio</b></td><td>{mean:.0f} ms (mediana {median:.0f} ms)</td></tr>
        <tr><td><b>Variabilità dei tempi</b></td><td>{dev:.0f} ms (coefficiente di variazione {cv:.2f})</td></tr>
        <tr><td><b>Lettere mancate</b> (omissioni)</td><td>{omissions} su {len(go)} ({om_pct:.1f}%)</td></tr>
        <tr><td><b>X premute per sbaglio</b> (commissioni)</td><td>{commissions} su {len(nogo)} ({co_pct:.1f}%)</td></tr>
        <tr><td><b>Risposte anticipate</b> (&lt; {MIN_RT_MS} ms)</td><td>{anticipated}</td></tr>
        </table>
        <h3>Prima metà → seconda metà</h3>
        <p>Tempo medio {f(half1['rt_medio_ms'])} → {f(half2['rt_medio_ms'])} ms ·
        variabilità {f(half1['variabilita_ms'])} → {f(half2['variabilita_ms'])} ms ·
        omissioni {half1['omissioni_pct']:.1f}% → {half2['omissioni_pct']:.1f}% ·
        commissioni {half1['commissioni_pct']:.1f}% → {half2['commissioni_pct']:.1f}%</p>
        <p style='color:#888'>Come leggerli: la <b>variabilità</b> dice quanto è costante la tua attenzione (più bassa = più
        costante); le <b>commissioni</b> misurano l'impulsività; le <b>omissioni</b> le distrazioni. Se nella seconda metà
        peggiorano, l'attenzione è calata con il tempo. I tempi includono un piccolo ritardo fisso di schermo e
        tastiera, uguale in tutte le sessioni.</p>
        {eeg_html}
        <h3>Le tue sessioni</h3>
        <table><tr><th>data</th><th>tempo medio (ms)</th><th>variabilità (ms)</th><th>omissioni</th><th>commissioni</th></tr>
        {history_rows}</table>
        """)
        results = {"lettere": len(trials), "rt_medio_ms": mean, "rt_mediano_ms": median, "variabilita_ms": dev,
                   "coefficiente_variazione": cv, "omissioni": omissions, "omissioni_pct": om_pct,
                   "commissioni": commissions, "commissioni_pct": co_pct, "anticipate": anticipated,
                   "prima_meta": half1, "seconda_meta": half2,
                   "prova_iniziale": [p["outcome"] for p in self.practice_results]}
        return {"html": html, "results": results, "images": images,
                "summary": tr(f"RT {mean:.0f} ms; var {dev:.0f}; omiss {om_pct:.0f}%; commiss {co_pct:.0f}%",
                              f"RT {mean:.0f} ms; var {dev:.0f}; omiss {om_pct:.0f}%; commiss {co_pct:.0f}%")}

    def _eeg_analysis(self, trials):
        T, x = self.signal()
        fs = self.stream.fs
        y = analysis.filtered(x, fs, 0.5, 20.0)
        groups = {}
        for kind, outcome in (("go", CORRECT), ("nogo", CORRECT_INHIBITION)):
            times = [p["t"] for p in trials if p["kind"] == kind and p["outcome"] == outcome]
            axis, ep, _ = analysis.epochs(T, y, times, fs, 0.2, 0.8)
            keep = analysis.reject_artifacts(ep)
            groups[kind] = ep[keep]
        if len(groups["nogo"]) < 10 or len(groups["go"]) < 10:
            return ("<p style='color:#888'>" + tr("Brain response: too few valid trials for a reliable chart.",
                                                  "Risposta del cervello: troppe poche prove valide per un grafico "
                                                  "affidabile.") + "</p>", None)
        fig, axes = plots.figure(1, 1, height=3.2)
        ax = axes[0][0]
        for kind, colour, name in (("go", plots.BLUE, tr("letters (pressed)", "lettere (premuto)")),
                                   ("nogo", plots.RED, tr("X (held back)", "X (trattenuto)"))):
            mean = groups[kind].mean(axis=0)
            error = groups[kind].std(axis=0, ddof=1) / np.sqrt(len(groups[kind]))
            ax.plot(axis * 1000, mean, color=colour, label=f"{name}, {len(groups[kind])} " + tr("trials", "prove"))
            ax.fill_between(axis * 1000, mean - error, mean + error, color=colour, alpha=0.15)
        ax.axvline(0, color="k", lw=0.8)
        ax.set_xlabel(tr("ms from the letter onset", "ms dalla comparsa della lettera"))
        ax.set_ylabel(tr("amplitude (ADC counts)", "ampiezza (conteggi ADC)"))
        ax.set_title(tr("Mean brain response (exploratory)", "Risposta media del cervello (esplorativa)"))
        ax.legend()
        fig.tight_layout()
        path = self.session.save_figure(fig, "risposta_cervello.png",
                                        tr("Mean Go/NoGo brain response", "Risposta media del cervello Go/NoGo"))
        return (tr("<h3>Brain response (exploratory)</h3><p>Mean of the signal after the letters (pressed) and after "
                   "the X (held back). For the X a larger positive wave between 300 and 500 ms is expected (linked "
                   "to the \"brake\"). With a single electrode and few trials this result must be taken with "
                   "caution.</p>",
                   "<h3>Risposta del cervello (esplorativa)</h3><p>Media del segnale dopo le lettere (premuto) e "
                   "dopo le X (trattenuto). Nelle X ci si aspetta un'onda positiva più ampia tra 300 e 500 ms (legata "
                   "al \"freno\"). Con un solo elettrodo e poche prove è un risultato da prendere con cautela.</p>"),
                (path, tr("Blue: letters you responded to. Red: X you held back on. The bands are the uncertainty.",
                          "Blu: lettere a cui hai risposto. Rosso: X a cui ti sei trattenuto. Le fasce sono "
                          "l'incertezza.")))


def main():
    run_app(GoNoGo)


if __name__ == "__main__":
    main()
