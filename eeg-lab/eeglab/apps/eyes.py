"""2. Eyes open / closed: checks the alpha waves."""
import numpy as np
from PyQt5.QtWidgets import QComboBox, QLabel

from .. import analysis, montages, plots
from ..analysis import state_name
from ..base import ExperimentWindow, Phase, run_app
from ..lang import tr


def condition_name(condition):
    return {"aperti": tr("open", "aperti"), "chiusi": tr("closed", "chiusi")}.get(condition, condition)


def eyes_open_closed_analysis(window, skip=3.0, prefix=""):
    """Shared analysis (also used by the rest test).

    Compares alpha power (8-12 Hz) between the eyes-open and the eyes-closed blocks.
    Phase names "aperti"/"chiusi" and the result keys are part of the data format.
    """
    session = window.session
    T, x = window.signal()
    fs = window.stream.fs
    t0 = session.t0
    blocks, segments = [], {"aperti": [], "chiusi": []}
    for name in ("aperti", "chiusi"):
        for a, b in window.phase_times(name):
            if b is None:
                b = T[-1] if len(T) else a
            seg = analysis.segment(T, x, a + skip, b)
            if len(seg) < 5 * fs:
                continue
            f, P = analysis.psd(seg, fs, 2.0)
            _, rel = analysis.band_powers(f, P)
            segments[name].append(seg)
            blocks.append({
                "condizione": name, "inizio_s": round(a - t0, 1), "fine_s": round(b - t0, 1),
                "potenza_alfa": analysis.band_power(f, P, 8, 12), "alfa_relativa": rel["alfa"],
                "picco_alfa_hz": analysis.alpha_peak(f, P), "qualita": analysis.quality(seg, fs)["stato"],
            })
    if not segments["aperti"] or not segments["chiusi"]:
        raise ValueError(tr("At least one complete eyes-open block and one eyes-closed block are needed.",
                            "Servono almeno un blocco a occhi aperti e uno a occhi chiusi completi."))

    f_o, P_o = analysis.mean_psd(segments["aperti"], fs)
    f_c, P_c = analysis.mean_psd(segments["chiusi"], fs)
    alpha_open = float(np.mean([b["potenza_alfa"] for b in blocks if b["condizione"] == "aperti"]))
    alpha_closed = float(np.mean([b["potenza_alfa"] for b in blocks if b["condizione"] == "chiusi"]))
    ratio = alpha_closed / max(alpha_open, 1e-12)
    peak = analysis.alpha_peak(f_c, P_c)
    abs_o, rel_o = analysis.band_powers(f_o, P_o)
    abs_c, rel_c = analysis.band_powers(f_c, P_c)

    if ratio >= 2:
        verdict, colour = tr("Alpha clearly visible ✓", "Alfa chiaramente visibile ✓"), "#2ecc71"
        explanation = tr("Closing your eyes makes the alpha waves rise a lot: the system really sees your brain.",
                         "Chiudendo gli occhi le onde alfa aumentano molto: il sistema vede davvero il tuo cervello.")
    elif ratio >= 1.3:
        verdict, colour = tr("Alpha visible, but weak", "Alfa visibile, ma debole"), "#f1c40f"
        explanation = tr("The increase is there but small. Try improving the contact (green Signal check), relaxing "
                         "more with your eyes closed or moving the yellow electrode a little higher on the neck.",
                         "L'aumento c'è ma è piccolo. Prova a migliorare il contatto (Controllo segnale verde), "
                         "a rilassarti di più a occhi chiusi o a spostare il giallo un po' più in alto sulla nuca.")
    else:
        verdict, colour = tr("Alpha not visible", "Alfa non visibile"), "#e74c3c"
        explanation = tr("There is no difference between eyes open and closed. Usually it is a contact or hum "
                         "problem: redo the Signal check and try again.",
                         "Non si vede differenza tra occhi aperti e chiusi. Di solito è un problema di contatto o di "
                         "ronzio: rifai il Controllo segnale e riprova.")

    # ---- charts
    images = []
    fig, axes = plots.figure(1, 1, height=3.6)
    ax = axes[0][0]
    m = (f_o >= 1) & (f_o <= 40)
    ax.semilogy(f_o[m], P_o[m], color=plots.BLUE, label=tr("eyes open", "occhi aperti"))
    ax.semilogy(f_c[m], P_c[m], color=plots.ORANGE, label=tr("eyes closed", "occhi chiusi"))
    ax.axvspan(8, 12, color=plots.ORANGE, alpha=0.12, label=tr("alpha band (8-12 Hz)", "banda alfa (8-12 Hz)"))
    if peak:
        ax.axvline(peak, color=plots.ORANGE, ls="--", lw=1)
    ax.set_xlabel(tr("frequency (Hz)", "frequenza (Hz)"))
    ax.set_ylabel(tr("power (log scale)", "potenza (scala logaritmica)"))
    ax.set_title(tr("Spectrum: eyes open versus eyes closed", "Spettro: occhi aperti contro occhi chiusi"))
    ax.legend()
    fig.tight_layout()
    images.append((session.save_figure(fig, f"{prefix}spettro.png",
                                       tr("Eyes open/closed spectrum", "Spettro occhi aperti/chiusi")),
                   tr("If alpha works, the orange curve (eyes closed) has a 'hump' in the 8-12 Hz band.",
                      "Se l'alfa funziona, la curva arancione (occhi chiusi) ha una 'gobba' nella fascia 8-12 Hz.")))

    times, alpha_series = analysis.power_series(T, x, fs, 8, 12, window_s=2.0, step_s=0.5)
    if len(times):
        fig, axes = plots.figure(1, 1, height=3.0)
        ax = axes[0][0]
        plots.shade(ax, window.phase_times("chiusi"), t0, plots.ORANGE, tr("eyes closed", "occhi chiusi"), alpha=0.18)
        ax.plot(times - t0, alpha_series, color=plots.PURPLE, lw=1.2)
        ax.set_yscale("log")
        ax.set_xlabel(tr("seconds from the start", "secondi dall'inizio"))
        ax.set_ylabel(tr("alpha power", "potenza alfa"))
        ax.set_title(tr("Alpha waves over time (the orange bands are the eyes-closed blocks)",
                        "Onde alfa nel tempo (le fasce arancioni sono i blocchi a occhi chiusi)"))
        ax.legend(loc="upper left")
        fig.tight_layout()
        images.append((session.save_figure(fig, f"{prefix}alfa_nel_tempo.png", tr("Alpha over time", "Alfa nel tempo")),
                       tr("Alpha should rise in every orange band and fall when you open your eyes again.",
                          "L'alfa dovrebbe salire in ogni fascia arancione e scendere quando riapri gli occhi.")))
        session.save_csv(f"{prefix}serie_alfa.csv", ["tempo_s", "potenza_alfa"],
                         [[round(t - t0, 3), v] for t, v in zip(times, alpha_series)],
                         tr("Alpha power (8-12 Hz) every half second, on 2 s windows",
                            "Potenza alfa (8-12 Hz) ogni mezzo secondo, su finestre di 2 s"))
    session.save_csv(f"{prefix}blocchi.csv", list(blocks[0].keys()), [list(b.values()) for b in blocks],
                     tr("Results of every eyes-open/closed block", "Risultati di ogni blocco a occhi aperti/chiusi"))

    table = "".join(
        f"<tr><td>{condition_name(b['condizione'])}</td><td>{b['inizio_s']:.0f}-{b['fine_s']:.0f} s</td>"
        f"<td>{b['potenza_alfa']:.1f}</td><td>{100 * b['alfa_relativa']:.0f}%</td><td>{state_name(b['qualita'])}</td></tr>"
        for b in blocks)
    html = tr(f"""
    <h2 style='color:{colour}'>{verdict}</h2>
    <p style='font-size:17px'>With eyes closed alpha is <b>{ratio:.1f} times</b> that with eyes open
    (at least 2 times is expected). {explanation}</p>
    <p>Your <b>individual alpha frequency</b> (the eyes-closed peak) is about <b>{peak:.1f} Hz</b>
    (usually between 8 and 12 Hz).</p>
    <p>Relative alpha (as in Chords Web): {100 * rel_o['alfa']:.0f}% with eyes open, {100 * rel_c['alfa']:.0f}% with eyes closed.</p>
    <table><tr><th>block</th><th>time</th><th>alpha power</th><th>relative alpha</th><th>quality</th></tr>{table}</table>
    """, f"""
    <h2 style='color:{colour}'>{verdict}</h2>
    <p style='font-size:17px'>A occhi chiusi l'alfa è <b>{ratio:.1f} volte</b> quella a occhi aperti
    (ci si aspetta almeno 2 volte). {explanation}</p>
    <p>La tua <b>frequenza alfa personale</b> (il picco a occhi chiusi) è circa <b>{peak:.1f} Hz</b>
    (di solito tra 8 e 12 Hz).</p>
    <p>Alfa relativa (come in Chords Web): {100 * rel_o['alfa']:.0f}% a occhi aperti, {100 * rel_c['alfa']:.0f}% a occhi chiusi.</p>
    <table><tr><th>blocco</th><th>tempo</th><th>potenza alfa</th><th>alfa relativa</th><th>qualità</th></tr>{table}</table>
    """)
    results = {
        "rapporto_alfa_chiusi_aperti": ratio, "alfa_aperti": alpha_open, "alfa_chiusi": alpha_closed,
        "frequenza_alfa_personale_hz": peak, "giudizio": verdict,
        "potenze_aperti": {"assolute": abs_o, "relative": rel_o},
        "potenze_chiusi": {"assolute": abs_c, "relative": rel_c},
        "blocchi": blocks,
    }
    return {"html": html, "results": results, "images": images,
            "summary": tr(f"alpha x{ratio:.1f}; peak {peak:.1f} Hz", f"alfa x{ratio:.1f}; picco {peak:.1f} Hz")}


class EyesOpenClosed(ExperimentWindow):
    KIND = "occhi_aperti_chiusi"
    TITLE = tr("Eyes open / closed", "Occhi aperti / chiusi")
    SUBTITLE = tr("The most classic EEG test: checks that the system really sees your brain.",
                  "Il test più classico dell'EEG: verifica che il sistema veda davvero il tuo cervello.")
    MONTAGE = montages.NECK

    def instructions_html(self):
        return tr("""
        <h3>What it is for</h3>
        <p>When you close your eyes, the back of the brain (the part that processes vision) "goes to rest"
        and produces stronger <b>alpha waves</b>: regular oscillations between 8 and 12 times per second. If the test
        sees them rise, you know that electrodes, board and program work well. It also measures your <b>individual
        alpha frequency</b>.</p>
        <h3>What you will do (2 or 3 minutes)</h3>
        <ol>
        <li>10 seconds to get ready: sit comfortably, head resting, look at the cross in the middle of the screen.</li>
        <li>Blocks of <b>30 seconds</b>, alternating: eyes open, eyes closed, eyes open, eyes closed…</li>
        <li><b>One beep</b> = close your eyes. <b>Two beeps</b> = open them (or keep them open). A bell = end.</li>
        </ol>
        <h3>During the test</h3>
        <ul>
        <li>With eyes open look at the cross and try not to blink too much.</li>
        <li>With eyes closed relax, without falling asleep and without thinking about demanding things.</li>
        <li>Do not talk, do not move, jaw and shoulders relaxed. Do not touch the PC.</li>
        </ul>
        <h3>What you get</h3>
        <p>How many times alpha rises with eyes closed (<b>at least 2 times</b> is expected), your alpha frequency,
        the open/closed spectrum and the course of alpha over time.</p>
        """, """
        <h3>A cosa serve</h3>
        <p>Quando chiudi gli occhi, la parte posteriore del cervello (quella che elabora la vista) "si mette a riposo"
        e produce <b>onde alfa</b> più forti: oscillazioni regolari tra 8 e 12 volte al secondo. Se il test le vede
        aumentare, sai che elettrodi, scheda e programma funzionano bene. Misura anche la tua <b>frequenza alfa
        personale</b>.</p>
        <h3>Cosa farai (2 o 3 minuti)</h3>
        <ol>
        <li>10 secondi di preparazione: siediti comodo, testa appoggiata, guarda la croce al centro dello schermo.</li>
        <li>Blocchi di <b>30 secondi</b>, alternati: occhi aperti, occhi chiusi, occhi aperti, occhi chiusi…</li>
        <li><b>Un beep</b> = chiudi gli occhi. <b>Due beep</b> = aprili (o tienili aperti). Una campana = fine.</li>
        </ol>
        <h3>Durante il test</h3>
        <ul>
        <li>A occhi aperti guarda la croce e cerca di non sbattere troppo le palpebre.</li>
        <li>A occhi chiusi rilassati, senza addormentarti e senza pensare a cose impegnative.</li>
        <li>Non parlare, non muoverti, mascella e spalle rilassate. Non toccare il PC.</li>
        </ul>
        <h3>Cosa ottieni</h3>
        <p>Quante volte l'alfa aumenta a occhi chiusi (ci si aspetta <b>almeno 2 volte</b>), la tua frequenza alfa,
        lo spettro aperti/chiusi e l'andamento dell'alfa nel tempo.</p>
        """)

    def build_options(self, layout):
        layout.addWidget(QLabel(tr("Repetitions (open + closed):", "Ripetizioni (aperti + chiusi):")))
        self.reps_choice = QComboBox()
        self.reps_choice.addItem(tr("2 times (2 minutes)", "2 volte (2 minuti)"), 2)
        self.reps_choice.addItem(tr("3 times (3 minutes, more precise)", "3 volte (3 minuti, più preciso)"), 3)
        layout.addWidget(self.reps_choice)
        layout.addStretch(1)
        return True

    def read_options(self):
        self.parameters = {"ripetizioni": self.reps_choice.currentData(), "secondi_per_blocco": 30,
                           "secondi_scartati_dopo_ogni_cambio": 3}

    def run(self):
        phases = [Phase("preparazione", 10, tr("Get ready", "Preparati"),
                        tr("Look at the cross. One beep = close your eyes · two beeps = open them",
                           "Guarda la croce. Un beep = chiudi gli occhi · due beep = aprili"))]
        for i in range(self.parameters["ripetizioni"]):
            phases.append(Phase("aperti", 30, tr("Eyes OPEN", "Occhi APERTI"),
                                tr("Look at the cross, relaxed", "Guarda la croce, rilassato"),
                                sound="double", details=f"ripetizione {i + 1}"))
            phases.append(Phase("chiusi", 30, tr("Eyes CLOSED", "Occhi CHIUSI"),
                                tr("Relax… at the double beep open your eyes",
                                   "Rilassati… al doppio beep riapri gli occhi"),
                                sound="beep", centre="blank", details=f"ripetizione {i + 1}"))
        self.run_phases(phases, lambda: self.finish(True))

    def analyse(self, completed):
        return eyes_open_closed_analysis(self)


def main():
    run_app(EyesOpenClosed)


if __name__ == "__main__":
    main()
