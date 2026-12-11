"""4. Rest 5 minutes: the same measurement repeated on different days and in different conditions."""
import json

from PyQt5.QtWidgets import QComboBox, QDoubleSpinBox, QGridLayout, QLabel, QLineEdit, QSpinBox, QWidget

from .. import config, montages, plots
from ..base import ExperimentWindow, Phase, run_app
from ..lang import tr
from .eyes import eyes_open_closed_analysis


def previous_sessions(kind, excluded=None):
    """Reads the results and conditions of past sessions of the same kind."""
    sessions = []
    for folder in sorted(config.DATA_DIR.glob(f"*_{kind}*")):
        if excluded is not None and folder == excluded:
            continue
        try:
            info = json.loads((folder / "info.json").read_text(encoding="utf-8"))
            results = json.loads((folder / "risultati.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not info.get("completata"):
            continue
        sessions.append({"folder": folder.name, "start": info.get("inizio", ""), "info": info, "results": results})
    return sessions


class Rest(ExperimentWindow):
    KIND = "riposo"
    TITLE = tr("Rest 5 minutes", "Riposo 5 minuti")
    SUBTITLE = tr("A 'snapshot' of the brain at rest, to repeat on different days to compare yourself with yourself.",
                  "Una 'fotografia' del cervello a riposo, da ripetere in giorni diversi per confrontarti con te "
                  "stesso.")
    MONTAGE = montages.NECK

    def instructions_html(self):
        return tr("""
        <h3>What it is for</h3>
        <p>It is the simplest measurement: you keep still and do nothing. On its own it says little, but it becomes
        interesting when you <b>always repeat it the same way</b> in different conditions (morning or evening, after
        sleeping well or badly, before or after coffee, on days when you feel focused or distracted) and compare the
        results.</p>
        <h3>What you will do (5 minutes)</h3>
        <ol>
        <li>Answer the questions below (they are used for the comparisons).</li>
        <li>10 seconds to get ready.</li>
        <li><b>2 and a half minutes with eyes open</b>, looking at the cross.</li>
        <li><b>One beep</b>: close your eyes for another <b>2 and a half minutes</b>.</li>
        <li>A bell marks the end.</li>
        </ol>
        <h3>During the test</h3>
        <ul>
        <li>Keep still, relaxed, without falling asleep. Do not talk and do not touch the PC.</li>
        <li>With eyes open try not to blink too much.</li>
        <li>For valid comparisons: same position, same electrodes (better with the headband), same room.</li>
        </ul>
        <h3>What you get</h3>
        <p>Alpha waves with eyes open and closed, individual alpha frequency, band powers and a
        <b>table with all the previous rest sessions</b> and their conditions.</p>
        """, """
        <h3>A cosa serve</h3>
        <p>È la misura più semplice: stai fermo e non fai niente. Da sola dice poco, ma diventa interessante quando la
        <b>ripeti sempre nello stesso modo</b> in condizioni diverse (mattina o sera, dopo aver dormito bene o male,
        prima o dopo il caffè, in giornate in cui ti senti concentrato o distratto) e confronti i risultati.</p>
        <h3>Cosa farai (5 minuti)</h3>
        <ol>
        <li>Rispondi alle domande qui sotto (servono per i confronti).</li>
        <li>10 secondi di preparazione.</li>
        <li><b>2 minuti e mezzo a occhi aperti</b>, guardando la croce.</li>
        <li><b>Un beep</b>: chiudi gli occhi per altri <b>2 minuti e mezzo</b>.</li>
        <li>Una campana segna la fine.</li>
        </ol>
        <h3>Durante il test</h3>
        <ul>
        <li>Stai fermo, rilassato, senza addormentarti. Non parlare e non toccare il PC.</li>
        <li>A occhi aperti cerca di non sbattere troppo le palpebre.</li>
        <li>Per confronti validi: stessa posizione, stessi elettrodi (meglio con la fascia), stessa stanza.</li>
        </ul>
        <h3>Cosa ottieni</h3>
        <p>Onde alfa a occhi aperti e chiusi, frequenza alfa personale, potenza delle bande e una
        <b>tabella con tutte le sessioni di riposo precedenti</b> e le loro condizioni.</p>
        """)

    def build_options(self, layout):
        container = QWidget()
        container.setObjectName("container")
        g = QGridLayout(container)
        g.setContentsMargins(0, 0, 0, 0)
        self.c_sleep = QDoubleSpinBox()
        self.c_sleep.setRange(0, 14)
        self.c_sleep.setSingleStep(0.5)
        self.c_sleep.setValue(7)
        self.c_sleep.setSuffix(tr(" hours", " ore"))
        self.c_coffee = QComboBox()
        self.c_coffee.addItem(tr("no", "no"), "no")       # saved values are part of the data format
        self.c_coffee.addItem(tr("yes", "sì"), "sì")
        self.c_energy = QSpinBox()
        self.c_energy.setRange(1, 5)
        self.c_energy.setValue(3)
        self.c_focus = QSpinBox()
        self.c_focus.setRange(1, 5)
        self.c_focus.setValue(3)
        self.c_notes = QLineEdit()
        self.c_notes.setPlaceholderText(tr("e.g. after lunch, stressful day…", "es. dopo pranzo, giornata stressante…"))
        g.addWidget(QLabel(tr("Hours of sleep last night:", "Ore di sonno stanotte:")), 0, 0)
        g.addWidget(self.c_sleep, 0, 1)
        g.addWidget(QLabel(tr("Coffee in the last 3 hours:", "Caffè nelle ultime 3 ore:")), 0, 2)
        g.addWidget(self.c_coffee, 0, 3)
        g.addWidget(QLabel(tr("Energy (1-5):", "Energia (1-5):")), 1, 0)
        g.addWidget(self.c_energy, 1, 1)
        g.addWidget(QLabel(tr("Focus (1-5):", "Concentrazione (1-5):")), 1, 2)
        g.addWidget(self.c_focus, 1, 3)
        g.addWidget(QLabel(tr("Notes:", "Note:")), 2, 0)
        g.addWidget(self.c_notes, 2, 1, 1, 3)
        layout.addWidget(container)
        layout.addStretch(1)
        return True

    def read_options(self):
        self.parameters = {
            "condizioni": {
                "ore_sonno": self.c_sleep.value(),
                "caffe_ultime_3_ore": self.c_coffee.currentData(),
                "energia_1_5": self.c_energy.value(),
                "concentrazione_1_5": self.c_focus.value(),
                "note": self.c_notes.text().strip(),
            },
            "secondi_aperti": 150, "secondi_chiusi": 150,
        }

    def run(self):
        phases = [
            Phase("preparazione", 10, tr("Get ready", "Preparati"),
                  tr("Coming up: 2 and a half minutes with eyes open, looking at the cross",
                     "Tra poco: 2 minuti e mezzo a occhi aperti, guardando la croce")),
            Phase("aperti", 150, tr("Eyes OPEN", "Occhi APERTI"),
                  tr("Look at the cross, relaxed. At the beep close your eyes.",
                     "Guarda la croce, rilassato. Al beep chiudi gli occhi."), sound="double"),
            Phase("chiusi", 150, tr("Eyes CLOSED", "Occhi CHIUSI"),
                  tr("Relax without falling asleep. The bell marks the end.",
                     "Rilassati senza addormentarti. La campana segna la fine."),
                  sound="beep", centre="blank"),
        ]
        self.run_phases(phases, lambda: self.finish(True))

    def analyse(self, completed):
        outcome = eyes_open_closed_analysis(self, skip=5.0)
        r = outcome["results"]
        rel_c = r["potenze_chiusi"]["relative"]
        rel_o = r["potenze_aperti"]["relative"]
        theta_beta = rel_o["theta"] / max(rel_o["beta"], 1e-12)
        r["theta_beta_occhi_aperti"] = theta_beta
        r["condizioni"] = self.parameters["condizioni"]

        # ---- comparison with the past sessions
        past = previous_sessions(self.KIND, excluded=getattr(self.session, "original_folder", self.session.folder))
        rows = []
        history = []
        today = tr(" (today)", " (oggi)")
        for s in past + [{"start": self.session.info["inizio"], "results": r,
                          "info": {"parametri": self.parameters}, "current": True}]:
            res, cond = s["results"], s["info"].get("parametri", {}).get("condizioni", {})
            history.append((s["start"], res.get("alfa_chiusi"), res.get("rapporto_alfa_chiusi_aperti"),
                            res.get("frequenza_alfa_personale_hz")))
            style = " style='font-weight:bold'" if s.get("current") else ""
            coffee = cond.get("caffe_ultime_3_ore", "–")
            coffee = {"sì": tr("yes", "sì"), "no": "no"}.get(coffee, coffee)
            rows.append(
                f"<tr{style}><td>{s['start'].replace('T', ' ')[:16]}{today if s.get('current') else ''}</td>"
                f"<td>{cond.get('ore_sonno', '–')}</td><td>{coffee}</td>"
                f"<td>{cond.get('energia_1_5', '–')}</td><td>{cond.get('concentrazione_1_5', '–')}</td>"
                f"<td>{(res.get('rapporto_alfa_chiusi_aperti') or 0):.1f}x</td>"
                f"<td>{(res.get('frequenza_alfa_personale_hz') or 0):.1f} Hz</td>"
                f"<td>{100 * res.get('potenze_chiusi', {}).get('relative', {}).get('alfa', 0):.0f}%</td></tr>")
        if len(history) >= 2:
            fig, axes = plots.figure(1, 2, height=3.0)
            n = list(range(1, len(history) + 1))
            axes[0][0].plot(n, [s[2] for s in history], "o-", color=plots.ORANGE)
            axes[0][0].set_title(tr("Alpha ratio closed/open", "Rapporto alfa chiusi/aperti"))
            axes[0][0].set_xlabel(tr("session", "sessione"))
            axes[0][1].plot(n, [s[3] for s in history], "o-", color=plots.PURPLE)
            axes[0][1].set_title(tr("Individual alpha frequency (Hz)", "Frequenza alfa personale (Hz)"))
            axes[0][1].set_xlabel(tr("session", "sessione"))
            fig.tight_layout()
            outcome["images"].append((self.session.save_figure(fig, "confronto_sessioni.png",
                                                               tr("Comparison between sessions",
                                                                  "Confronto tra sessioni")),
                                      tr("Your rest sessions in date order (the last one is today's).",
                                         "Le tue sessioni di riposo in ordine di data (l'ultima è quella di oggi).")))

        def bands(rel):
            return (f"delta {100 * rel['delta']:.0f}%, theta {100 * rel['theta']:.0f}%, "
                    f"{tr('alpha', 'alfa')} {100 * rel['alfa']:.0f}%, beta {100 * rel['beta']:.0f}%")
        outcome["html"] += tr(f"""
        <h3>Band power (relative)</h3>
        <p>Eyes open: {bands(rel_o)}.<br>Eyes closed: {bands(rel_c)}.</p>
        <p style='color:#888'>Theta/beta ratio with eyes open: {theta_beta:.2f}. Careful: this number is <b>not</b>
        a reliable diagnostic marker for attention disorders (research has not confirmed it); here it is only a value
        to compare between your sessions.</p>
        <h3>Your rest sessions</h3>
        <table><tr><th>date</th><th>sleep (h)</th><th>coffee</th><th>energy</th><th>focus</th>
        <th>alpha closed/open</th><th>alpha peak</th><th>rel. alpha closed</th></tr>{''.join(rows)}</table>
        <p style='color:#888'>The ratio and the alpha peak are the most reliable values for comparisons between days:
        the absolute power depends a lot on how the electrodes are placed.</p>
        """, f"""
        <h3>Potenza delle bande (relativa)</h3>
        <p>Occhi aperti: {bands(rel_o)}.<br>Occhi chiusi: {bands(rel_c)}.</p>
        <p style='color:#888'>Rapporto theta/beta a occhi aperti: {theta_beta:.2f}. Attenzione: questo numero <b>non</b>
        è un marcatore diagnostico affidabile per i disturbi dell'attenzione (gli studi non lo hanno confermato); qui è
        solo un valore da confrontare tra le tue sessioni.</p>
        <h3>Le tue sessioni di riposo</h3>
        <table><tr><th>data</th><th>sonno (h)</th><th>caffè</th><th>energia</th><th>concentr.</th>
        <th>alfa chiusi/aperti</th><th>picco alfa</th><th>alfa rel. chiusi</th></tr>{''.join(rows)}</table>
        <p style='color:#888'>Il rapporto e il picco alfa sono i valori più affidabili per i confronti tra giorni:
        la potenza assoluta dipende molto da come sono messi gli elettrodi.</p>
        """)
        return outcome


def main():
    run_app(Rest)


if __name__ == "__main__":
    main()
