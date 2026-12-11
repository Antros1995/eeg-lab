"""9. Headband test: which snap (or pair of snaps) gives the best signal.

With the common negative (CN) all 6 channels share the same reference, so a single recording is enough
to rate the 6 snaps and also all 15 pairs (pair A-B is simply channel A minus channel B).
"""
from itertools import combinations

import numpy as np
from PyQt5.QtCore import QTimer
from PyQt5.QtWidgets import QLabel, QLineEdit

from .. import analysis, config, montages, plots
from ..analysis import GREEN, RED, WAITING, YELLOW
from ..base import ExperimentWindow, Phase, run_app
from ..lang import tr
from ..montages import HEADBAND_CHANNELS, HEADBAND_LAYOUT, HEADBAND_NAMES, headband_xy
from ..widgets import state_colour

BLINK_BEEPS_S = [1.5, 3.5, 5.5, 7.5, 9.5]     # times of the beeps in the "blink" phase
SHORT_NAMES = [tr("Forehead L", "Fronte sx"), tr("Forehead centre", "Fronte centro"), tr("Forehead R", "Fronte dx"),
               tr("Neck L", "Nuca sx"), tr("Neck centre", "Nuca centro"), tr("Neck R", "Nuca dx")]
SINGLE, PAIR = "singolo", "coppia"     # values saved in posizioni.csv (data format)


def _p2p(x):
    return float(x.max() - x.min()) if len(x) else None


def _mean(values):
    values = [v for v in values if v is not None and np.isfinite(v)]
    return float(np.mean(values)) if values else None


class HeadbandTest(ExperimentWindow):
    KIND = "test_fascia"
    TITLE = tr("Headband test", "Test della fascia")
    SUBTITLE = tr("Find the snap (or the pair) with the best signal: 6 positions tried together in 3 minutes.",
                  "Trova il bottoncino (o la coppia) con il segnale migliore: 6 posizioni provate insieme in 3 minuti.")
    MONTAGE = montages.HEADBAND
    CHANNELS = [0, 1, 2, 3, 4, 5]

    # ------------------------------------------------------------------ texts
    def instructions_html(self):
        return tr("""
        <h3>What it is for</h3>
        <p>The headband has 8 snaps. This test tries them <b>all together</b> and tells you which position (or which
        pair of snaps) gives the best signal: good contact, clearly visible alpha waves, little interference from eyes
        and muscles. You can repeat it with the headband a little higher or lower, or with the skin slightly
        moistened, and compare.</p>
        <h3>What you will do (about 3 minutes, guided by beeps)</h3>
        <ol>
        <li><b>20 s still with eyes open</b>, looking at the cross: I measure the contact of every snap.</li>
        <li><b>5 blinks</b>, one at every beep: I see how much the eyes interfere in every position.</li>
        <li><b>Eyes closed / open</b>, 30 s at a time, twice (one beep = close, two beeps = open): I see where
        the alpha waves are most visible.</li>
        <li><b>Clench your teeth</b> for 5 s, then relax, twice: I see where the muscles interfere most.</li>
        </ol>
        <h3>What you get</h3>
        <p>A map of the head with the result of every snap, a ranking of the positions and of the pairs, and a
        final suggestion: <i>"to meditate use these snaps"</i>.</p>
        """, """
        <h3>A cosa serve</h3>
        <p>La fascia ha 8 bottoncini. Questo test li prova <b>tutti insieme</b> e ti dice quale posizione (o quale coppia
        di bottoncini) dà il segnale migliore: buon contatto, onde alfa ben visibili, pochi disturbi da occhi e muscoli.
        Puoi ripeterlo con la fascia un po' più alta o più bassa, o con la pelle appena inumidita, e confrontare.</p>
        <h3>Cosa farai (circa 3 minuti, ti guidano i beep)</h3>
        <ol>
        <li><b>20 s fermo a occhi aperti</b>, guardando la croce: misuro il contatto di ogni bottoncino.</li>
        <li><b>5 battiti di ciglia</b>, uno a ogni beep: vedo quanto disturbano gli occhi in ogni posizione.</li>
        <li><b>Occhi chiusi / aperti</b>, 30 s alla volta, due volte (un beep = chiudi, due beep = apri): vedo dove
        si vedono meglio le onde alfa.</li>
        <li><b>Stringi i denti</b> per 5 s, poi rilassa, due volte: vedo dove disturbano di più i muscoli.</li>
        </ol>
        <h3>Cosa ottieni</h3>
        <p>Una mappa della testa con il risultato di ogni bottoncino, una classifica delle posizioni e delle coppie, e un
        consiglio finale: <i>"per meditare usa questi bottoncini"</i>.</p>
        """)

    def montage_html(self):
        return tr(f"""
        <p>{self.MONTAGE['description']}</p>
        <ol>
        <li>Wear the headband with the <b>3 snaps at the front on the forehead</b> (the middle one centred, above the
        nose), the <b>3 at the back on the neck</b> and the <b>2 side ones above the ears</b>, resting on the bone.</li>
        <li>From the outside attach the cables following this <b>fixed layout</b> (the wire colours do not matter: if you
        want, write them down once next to the pins):</li>
        </ol>
        {montages.headband_table_html()}
        <p><b>Board switches:</b> under the VibZ+, next to the words "FLIP THE SWITCH FOR COMMON NEGATIVE",
        there are <b>6 switches</b>, one per channel (A0N = CH1 … A5N = CH6). Move <b>all 6</b> to the
        <b>common negative (CN)</b>: it is just a switch, no wire to connect. If in the live check a
        channel stays red while the others work, try moving its switch. <b>After the test put the A0N switch back
        as before</b>, because the other apps use the A0N cable on the mastoid.</p>
        <p style='color:#b8c0d0'>Skin: forehead cleaned with a little alcohol; at the back move the hair from under the
        snaps as much as possible. If the contact is weak, moisten the skin slightly with a little water (no gel).
        If <b>all</b> the channels stay red, it is almost always the switches or the CN/REF snaps detached.</p>
        """, f"""
        <p>{self.MONTAGE['description']}</p>
        <ol>
        <li>Indossa la fascia con i <b>3 bottoncini davanti sulla fronte</b> (quello centrale in mezzo, sopra il naso),
        i <b>3 dietro sulla nuca</b> e i <b>2 laterali sopra le orecchie</b>, appoggiati sull'osso.</li>
        <li>Dall'esterno aggancia i cavi seguendo questo <b>schema fisso</b> (i colori dei fili non contano: se vuoi,
        annotali una volta qui accanto ai pin):</li>
        </ol>
        {montages.headband_table_html()}
        <p><b>Levette della scheda:</b> sotto la VibZ+, accanto alla scritta "FLIP THE SWITCH FOR COMMON NEGATIVE",
        ci sono <b>6 levette</b>, una per canale (A0N = CH1 … A5N = CH6). Spostale <b>tutte e 6</b> sul
        <b>negativo comune (CN)</b>: è solo un interruttore, nessun filo da collegare. Se nel controllo dal vivo un
        canale resta rosso mentre gli altri vanno, prova a spostare la sua levetta. <b>Dopo il test rimetti la levetta
        A0N come prima</b>, perché le altre app usano il cavo A0N sulla mastoide.</p>
        <p style='color:#b8c0d0'>Pelle: fronte pulita con un po' d'alcol; dietro sposta i capelli da sotto i bottoncini
        il più possibile. Se il contatto è debole, inumidisci appena la pelle con un po' d'acqua (niente gel).
        Se <b>tutti</b> i canali restano rossi, quasi sempre è colpa degli interruttori o dei bottoncini CN/REF staccati.</p>
        """)

    def build_options(self, layout):
        layout.addWidget(QLabel(tr("How the headband is placed (to compare the tries):",
                                   "Com'è messa la fascia (per confrontare le prove):")))
        self.variant = QLineEdit()
        self.variant.setPlaceholderText(tr("e.g. normal position / one finger higher / moistened skin",
                                           "es. posizione normale / un dito più in alto / pelle inumidita"))
        layout.addWidget(self.variant, 1)
        return True

    def read_options(self):
        self.parameters = {"variante": self.variant.text().strip() or tr("normal position", "posizione normale"),
                           "schema": {HEADBAND_NAMES[p]: pin for p, pin, _ in HEADBAND_LAYOUT},
                           "interruttori": tr("6 switches A0N-A5N on common negative (CN)",
                                              "6 levette A0N-A5N su negativo comune (CN)")}

    def channel_name(self, index):
        if index < len(HEADBAND_CHANNELS):
            return f"CH{index + 1} {HEADBAND_CHANNELS[index]}"
        return super().channel_name(index)

    def check_state(self, channels):
        """For this test they do not all need to be green: the test itself will tell which ones work."""
        states = [q["stato"] for q in channels]
        if sum(s == GREEN for s in states) >= 3:
            return GREEN
        if sum(s in (GREEN, YELLOW) for s in states) >= 2:
            return YELLOW
        return RED

    # ------------------------------------------------------------------ running
    def run(self):
        self._beep_timers = []
        phases = [
            Phase("preparazione", 10, tr("Get ready", "Preparati"),
                  tr("Sit comfortably, head resting, look at the cross",
                     "Siediti comodo, testa appoggiata, guarda la croce")),
            Phase("riposo", 20, tr("Still, eyes OPEN", "Fermo, occhi APERTI"),
                  tr("Look at the cross, relaxed: I am measuring the contact",
                     "Guarda la croce, rilassato: misuro il contatto"), sound="double"),
            Phase("ciglia", 12, tr("Blink at every beep", "Sbatti le palpebre a ogni beep"),
                  tr("Only once at every beep, normally", "Una volta sola a ogni beep, in modo normale")),
        ]
        for k in range(2):
            phases.append(Phase("chiusi", 30, tr("Eyes CLOSED", "Occhi CHIUSI"),
                                tr("Relax… at the double beep open your eyes",
                                   "Rilassati… al doppio beep riapri gli occhi"), sound="beep",
                                centre="blank", details=f"ripetizione {k + 1}"))
            phases.append(Phase("aperti", 30, tr("Eyes OPEN", "Occhi APERTI"),
                                tr("Look at the cross, relaxed", "Guarda la croce, rilassato"), sound="double",
                                details=f"ripetizione {k + 1}"))
        for k in range(2):
            phases.append(Phase("denti", 5, tr("Clench your TEETH", "Stringi i DENTI"),
                                tr("Hard, for 5 seconds", "Forte, per 5 secondi"), sound="beep",
                                details=f"ripetizione {k + 1}"))
            phases.append(Phase("rilassa", 8, tr("Relax your jaw", "Rilassa la mascella"),
                                tr("Let go, breathe", "Lascia andare, respira"), sound="double",
                                details=f"ripetizione {k + 1}"))
        self.run_phases(phases, lambda: self.finish(True))

    def phase_started(self, phase):
        if phase.name == "ciglia":
            for k, delay in enumerate(BLINK_BEEPS_S):
                timer = QTimer(self)
                timer.setSingleShot(True)
                timer.timeout.connect(lambda k=k: self._blink_beep(k))
                timer.start(int(1000 * delay * config.DURATION_SCALE))
                self._beep_timers.append(timer)

    def _blink_beep(self, k):
        if self.running:
            self.sounds.play("correct")
            self.session.event("beep_ciglia", str(k + 1))

    def stop_experiment(self):
        for timer in getattr(self, "_beep_timers", []):
            timer.stop()

    # ------------------------------------------------------------------ analysis
    def _measure(self, T, x, fs, phases, beeps):
        """All the measurements of one position (or one pair). Keys = columns of posizioni.csv."""
        r = {}
        rest = [(a, b) for a, b in phases["riposo"] if b]
        if rest:
            seg = analysis.segment(T, x, *rest[0])
            q = analysis.quality(seg, fs)
            r.update(stato=q["stato"], motivo=q["motivo"], ronzio=q.get("rapporto_50hz"),
                     muscoli_riposo=q.get("rapporto_muscoli"), ampiezza=q.get("ampiezza_eeg"))
        else:
            r.update(stato=WAITING, motivo=tr("the rest phase is missing", "manca la fase di riposo"), ronzio=None,
                     muscoli_riposo=None, ampiezza=None)
        # alpha: eyes closed versus open (the first 3 s of every block are discarded)
        powers = {"chiusi": [], "aperti": []}
        closed_segments = []
        for name in powers:
            for a, b in phases[name]:
                if b is None:
                    continue
                seg = analysis.segment(T, x, a + 3, b)
                if len(seg) < 5 * fs:
                    continue
                f, P = analysis.psd(seg, fs, 2.0)
                powers[name].append(analysis.band_power(f, P, 8, 12))
                if name == "chiusi":
                    closed_segments.append(seg)
        po, pc = _mean(powers["aperti"]), _mean(powers["chiusi"])
        r["alfa"] = pc / po if po and pc else None
        if closed_segments:
            f, P = analysis.mean_psd(closed_segments, fs)
            r["picco_hz"] = analysis.alpha_peak(f, P)
        else:
            r["picco_hz"] = None
        # blinks: range after every beep compared with the range at rest
        r["ciglia"] = None
        if beeps and rest:
            y = analysis.filtered(x, fs, 0.5, 10.0)
            after = [_p2p(analysis.segment(T, y, t + 0.05, t + 1.0)) for t in beeps]
            a, b = rest[0]
            base = [_p2p(analysis.segment(T, y, s, s + 0.95)) for s in np.arange(a + 1, b - 1, 1.0)]
            after, base = [v for v in after if v], [v for v in base if v]
            if after and base:
                r["ciglia"] = float(np.median(after) / max(np.median(base), 1e-9))
        # muscles: index with clenched teeth divided by the index with a relaxed jaw
        indices = {"denti": [], "rilassa": []}
        for name in indices:
            for a, b in phases[name]:
                if b is None:
                    continue
                seg = analysis.segment(T, x, a + 1, b)
                if len(seg) < 1.5 * fs:
                    continue
                f, P = analysis.psd(seg, fs, 1.0)
                indices[name].append(analysis.muscle_index(f, P))
        d, rl = _mean(indices["denti"]), _mean(indices["rilassa"])
        r["muscoli"] = d / rl if d and rl else None
        return r

    def analyse(self, completed):
        T, X = self.session.data()
        fs = self.stream.fs
        if X.ndim != 2 or X.shape[1] < 6 or len(T) < 10 * fs:
            raise ValueError(tr("6 channels and at least a few tens of seconds of data are needed.",
                                "Servono 6 canali e almeno qualche decina di secondi di dati."))
        phases = {name: self.phase_times(name) for name in ("riposo", "chiusi", "aperti", "denti", "rilassa")}
        beeps = [t for t, n, _ in self.session.events if n == "beep_ciglia"]

        derivations = [(SHORT_NAMES[i], SINGLE, (i,), X[:, i]) for i in range(6)]
        derivations += [(f"{SHORT_NAMES[i]} – {SHORT_NAMES[j]}", PAIR, (i, j), X[:, i] - X[:, j])
                        for i, j in combinations(range(6), 2)]
        results = []
        for name, kind, idx, x in derivations:
            r = self._measure(T, x, fs, phases, beeps)
            r.update(nome=name, tipo=kind, canali=[i + 1 for i in idx])
            results.append(r)
        singles = [r for r in results if r["tipo"] == SINGLE]

        # ---- ranking for meditation: contact not red, then highest alpha, then least sensitive to muscles
        valid = [r for r in results if r["stato"] != RED and r["alfa"]]
        valid.sort(key=lambda r: (-r["alfa"], r["muscoli"] or 99))
        best = valid[:3]

        columns = ["nome", "tipo", "canali", "stato", "motivo", "ronzio", "muscoli_riposo", "ampiezza", "alfa",
                   "picco_hz", "ciglia", "muscoli"]
        self.session.save_csv("posizioni.csv", columns, [[r.get(c) for c in columns] for r in results],
                              tr("Every snap and every pair: contact, hum, alpha closed/open, alpha peak, "
                                 "blink and muscle interference",
                                 "Ogni bottoncino e ogni coppia: contatto, ronzio, alfa chiusi/aperti, picco alfa, "
                                 "disturbo delle ciglia e dei muscoli"))

        images = [self._map(singles), self._bars(results)]
        html = self._html(singles, results, best)
        variant = self.parameters.get("variante", "")
        summary = (tr(f"[{variant}] best: {best[0]['nome']} alpha x{best[0]['alfa']:.1f}",
                      f"[{variant}] migliore: {best[0]['nome']} alfa x{best[0]['alfa']:.1f}") if best
                   else tr(f"[{variant}] no valid position", f"[{variant}] nessuna posizione valida"))
        return {"html": html, "summary": summary, "images": images,
                "results": {"variante": variant, "posizioni": results,
                            "consigliate_meditazione": [m["nome"] for m in best]}}

    # ------------------------------------------------------------------ charts
    def _map(self, singles):
        import matplotlib.colors as mcolors
        from matplotlib.patches import Circle, Ellipse, Polygon
        fig, axes = plots.figure(1, 1, height=5.2, width=6.2)
        ax = axes[0][0]
        ax.set_aspect("equal")
        ax.axis("off")
        ax.add_patch(Ellipse((0.115, 0.535), 0.07, 0.17, color="#e3b79c", ec="#555"))
        ax.add_patch(Ellipse((0.885, 0.535), 0.07, 0.17, color="#e3b79c", ec="#555"))
        ax.add_patch(Polygon([(0.45, 0.13), (0.5, 0.05), (0.55, 0.13)], color="#e3b79c", ec="#555"))
        ax.add_patch(Circle((0.5, 0.53), 0.42, color="#f1ece7", ec="#555", lw=1.5))
        ax.add_patch(Circle((0.5, 0.53), 0.38, fill=False, ec="#333", lw=5, alpha=0.8))
        ramp = mcolors.LinearSegmentedColormap.from_list("blue", ["#cce3fd", "#257de0", "#0e3d7e"])
        norm = mcolors.Normalize(vmin=1.0, vmax=3.0)
        for (point, pin, _), r in zip([s for s in HEADBAND_LAYOUT if s[1].startswith("A")], singles):
            x, y = headband_xy(point)
            if r["stato"] == RED or not r["alfa"]:
                ax.add_patch(Circle((x, y), 0.045, color="white", ec="#c0392b", lw=2.5))
                text = tr("bad\ncontact", "contatto\ncattivo")
            else:
                ax.add_patch(Circle((x, y), 0.045, color=ramp(norm(r["alfa"])), ec="white", lw=2))
                text = tr(f"alpha ×{r['alfa']:.1f}", f"alfa ×{r['alfa']:.1f}")
            dy = -0.115 if y < 0.53 else 0.115
            ax.text(x, y + dy, f"{r['nome']}\n{text}", ha="center", va="center", fontsize=8.5)
        for point in ("side_left", "side_right"):
            x, y = headband_xy(point)
            ax.add_patch(Circle((x, y), 0.03, color="#9aa3b5", ec="white", lw=2))
            ax.text(x, y + 0.075, "CN" if point == "side_left" else "REF", ha="center", fontsize=8)
        ax.set_xlim(-0.02, 1.02)
        ax.set_ylim(1.06, -0.04)
        ax.set_title(tr("View from above (nose at the top): alpha with eyes closed ÷ open\n"
                        "darker = more visible alpha · red circle = bad contact",
                        "Vista dall'alto (naso in alto): alfa con occhi chiusi ÷ aperti\n"
                        "più scuro = alfa più visibile · cerchio rosso = contatto cattivo"), fontsize=10)
        return (self.session.save_figure(fig, "mappa_fascia.png", tr("Map of the snaps", "Mappa dei bottoncini")),
                tr("Every snap of the headband with its result. Stronger alpha is expected at the back (neck).",
                   "Ogni bottoncino della fascia con il suo risultato. Ci si aspetta un'alfa più forte dietro (nuca)."))

    def _bars(self, results):
        ranked = sorted([r for r in results if r["alfa"]], key=lambda r: -r["alfa"])[:12][::-1]
        fig, axes = plots.figure(1, 1, height=4.6, width=9)
        ax = axes[0][0]
        colours = [plots.GREY if r["stato"] == RED else plots.BLUE for r in ranked]
        y = np.arange(len(ranked))
        ax.barh(y, [r["alfa"] for r in ranked], height=0.55, color=colours)
        bad = tr("  (bad contact)", "  (contatto cattivo)")
        for k, r in enumerate(ranked):
            ax.text(r["alfa"] + 0.03, k, f"×{r['alfa']:.1f}" + (bad if r["stato"] == RED else ""),
                    va="center", fontsize=8.5)
        ax.set_yticks(y, [r["nome"] for r in ranked], fontsize=8.5)
        ax.axvline(2.0, color=plots.ORANGE, lw=1.2, ls="--")
        ax.text(2.02, len(ranked) - 0.5, tr("at least ×2 expected", "atteso almeno ×2"), color=plots.ORANGE, fontsize=8)
        ax.set_xlabel(tr("alpha with eyes closed ÷ eyes open", "alfa con occhi chiusi ÷ occhi aperti"))
        ax.set_title(tr("The 12 positions with the most visible alpha (single snaps and pairs)",
                        "Le 12 posizioni con l'alfa più visibile (bottoncini singoli e coppie)"))
        ax.grid(axis="y", visible=False)
        fig.tight_layout()
        return (self.session.save_figure(fig, "classifica_alfa.png", tr("Ranking of the positions",
                                                                         "Classifica delle posizioni")),
                tr("The longer the bar, the more visible the alpha. In grey the positions with bad contact.",
                   "Più lunga la barra, meglio si vede l'alfa. In grigio le posizioni con contatto cattivo."))

    # ------------------------------------------------------------------ results text
    def _html(self, singles, results, best):
        def num(v, fmt="{:.1f}"):
            return "–" if v is None else fmt.format(v)

        def row(r):
            return (f"<tr><td><b>{r['nome']}</b></td>"
                    f"<td><span style='color:{state_colour(r['stato'])}'>&#9679;</span> {r['motivo']}</td>"
                    f"<td>{num(r['ronzio'], '{:.2f}')}</td><td>×{num(r['alfa'])}</td><td>{num(r['picco_hz'])} Hz</td>"
                    f"<td>×{num(r['ciglia'])}</td><td>×{num(r['muscoli'])}</td></tr>")
        header = tr("<tr><th>position</th><th>contact</th><th>hum</th><th>alpha closed/open</th>"
                    "<th>alpha peak</th><th>blink interference</th><th>muscle interference</th></tr>",
                    "<tr><th>posizione</th><th>contatto</th><th>ronzio</th><th>alfa chiusi/aperti</th>"
                    "<th>picco alfa</th><th>disturbo ciglia</th><th>disturbo muscoli</th></tr>")
        good_front = sum(r["stato"] != RED for r in singles[:3])
        good_back = sum(r["stato"] != RED for r in singles[3:])
        if good_front + good_back == 0:
            advice = tr("<h2 style='color:#e74c3c'>No snap makes contact</h2><p>It is almost always the "
                        "<b>6 switches</b> under the board (they must all be on common negative) or the <b>CN and REF</b> "
                        "snaps above the ears detached or not touching the skin.</p>",
                        "<h2 style='color:#e74c3c'>Nessun bottoncino fa contatto</h2><p>Quasi sempre è colpa delle "
                        "<b>6 levette</b> sotto la scheda (devono essere tutte su negativo comune) o dei bottoncini "
                        "<b>CN e REF</b> sopra le orecchie staccati o non a contatto con la pelle.</p>")
        elif best and best[0]["alfa"] >= 1.5:
            m = best[0]
            others = ", ".join(f"{x['nome']} (×{x['alfa']:.1f})" for x in best[1:])
            advice = tr(f"<h2 style='color:#2ecc71'>To meditate use: {m['nome']}</h2>"
                        f"<p style='font-size:16px'>Here the alpha waves rise <b>{m['alfa']:.1f} times</b> with eyes "
                        f"closed, the contact is: {m['motivo'].lower()}, and the muscles interfere ×{num(m['muscoli'])}."
                        + (f" Good alternatives: {others}." if others else "") + "</p>",
                        f"<h2 style='color:#2ecc71'>Per meditare usa: {m['nome']}</h2>"
                        f"<p style='font-size:16px'>Qui le onde alfa aumentano di <b>{m['alfa']:.1f} volte</b> a occhi "
                        f"chiusi, il contatto è {m['motivo'].lower()} e i muscoli disturbano ×{num(m['muscoli'])}."
                        + (f" Buone alternative: {others}." if others else "") + "</p>")
        else:
            advice = tr("<h2 style='color:#f1c40f'>Alpha is not clearly visible in any position</h2>"
                        "<p>The contact is there, but closing the eyes did not make the alpha waves rise enough. "
                        "Redo the test relaxing well with eyes closed; if it happens again, try the headband one finger "
                        "lower at the back, or moisten the skin slightly.</p>",
                        "<h2 style='color:#f1c40f'>L'alfa non si vede chiaramente in nessuna posizione</h2>"
                        "<p>Il contatto c'è, ma chiudendo gli occhi le onde alfa non sono aumentate abbastanza. "
                        "Rifai il test rilassandoti bene a occhi chiusi; se succede ancora, prova la fascia un dito più "
                        "in basso dietro, o inumidisci appena la pelle.</p>")
        blinks_ok = sorted([r for r in singles if r["ciglia"] and r["stato"] != RED], key=lambda r: r["ciglia"])
        if len(blinks_ok) >= 2:
            lo, hi = blinks_ok[0], blinks_ok[-1]
            blink_text = tr(f"<p>Blinks interfere least in <b>{lo['nome']}</b> (×{lo['ciglia']:.1f}) and most in "
                            f"<b>{hi['nome']}</b> (×{hi['ciglia']:.1f}): it matters for eyes-open tests.</p>",
                            f"<p>Le ciglia disturbano meno in <b>{lo['nome']}</b> (×{lo['ciglia']:.1f}) e di più in "
                            f"<b>{hi['nome']}</b> (×{hi['ciglia']:.1f}): conta per i test a occhi aperti.</p>")
        else:
            blink_text = ""
        pairs = sorted([r for r in results if r["tipo"] == PAIR and r["alfa"]], key=lambda r: -r["alfa"])[:8]
        hair = (tr(" (at the back the hair makes dry contact difficult)",
                   " (dietro i capelli rendono difficile il contatto a secco)") if good_back < good_front else "")
        singles_rows = "".join(row(r) for r in results if r["tipo"] == SINGLE)
        pair_rows = "".join(row(r) for r in pairs)
        variant = self.parameters.get("variante", "")
        return tr(f"""
        {advice}
        <p>Contact: <b>{good_front} of 3</b> snaps on the forehead and <b>{good_back} of 3</b> on the neck{hair}.</p>
        {blink_text}
        <h3>The 6 snaps</h3>
        <table>{header}{singles_rows}</table>
        <h3>The best pairs (signal = one snap minus the other)</h3>
        <table>{header}{pair_rows}</table>
        <p style='color:#888'>How to read it: <b>alpha closed/open</b> = how many times the alpha waves rise when you close
        your eyes (at least ×2 is expected, higher is better for meditation). <b>Blink interference</b> and <b>muscle
        interference</b> = how much the signal grows when you blink or clench your teeth (lower is better). Hum below
        {config.HUM_YELLOW} = good. Variant tried: <i>{variant}</i>.</p>
        """, f"""
        {advice}
        <p>Contatto: <b>{good_front} su 3</b> bottoncini sulla fronte e <b>{good_back} su 3</b> sulla nuca{hair}.</p>
        {blink_text}
        <h3>I 6 bottoncini</h3>
        <table>{header}{singles_rows}</table>
        <h3>Le coppie migliori (segnale = un bottoncino meno l'altro)</h3>
        <table>{header}{pair_rows}</table>
        <p style='color:#888'>Come leggere: <b>alfa chiusi/aperti</b> = quante volte salgono le onde alfa chiudendo gli
        occhi (ci si aspetta almeno ×2, più alto è meglio per meditare). <b>Disturbo ciglia</b> e <b>disturbo muscoli</b> =
        quanto cresce il segnale quando sbatti le palpebre o stringi i denti (più basso è meglio). Ronzio sotto
        {config.HUM_YELLOW} = buono. Variante provata: <i>{variant}</i>.</p>
        """)


def main():
    run_app(HeadbandTest)


if __name__ == "__main__":
    main()
