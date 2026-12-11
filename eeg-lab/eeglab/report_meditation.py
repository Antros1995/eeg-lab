"""Interactive meditation report (report.html to open in the browser)."""
from datetime import datetime

from . import report
from .analysis import RED
from .lang import ITALIAN, tr
from .report_web import bullet, esc, number, page, tile

MONTHS_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre",
             "ottobre", "novembre", "dicembre"]
MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
             "October", "November", "December"]


def min_sec(minutes):
    s = max(0, int(round(minutes * 60)))
    return f"{s // 60}:{s % 60:02d}"


def pct(v):
    return f"{number(100 * v)}%"


def in_short(d):
    """The main sentences, computed from the numbers. Returns [(kind, text_html)].

    `d` is the dict built by apps/meditation.py (see `report_data` there).
    """
    points = []
    n = len(d["distractions_min"])
    if n == 0:
        points.append(("info", tr("You did not report any distraction. If you got distracted without noticing, that "
                                  "is normal: the exercise is precisely to notice.",
                                  "Non hai segnalato distrazioni. Se ti sei distratto senza accorgertene è normale: "
                                  "l'esercizio è proprio accorgersene.")))
    else:
        interval = number(d["duration_s"] / 60 / n, 1)
        points.append(("info", tr(
            f"You noticed <b>{n} {'distraction' if n == 1 else 'distractions'}</b>: on average one every "
            f"<b>{interval} minutes</b>. Noticing is the exercise itself: every time you press SPACE you are "
            f"training your attention.",
            f"Ti sei accorto di <b>{n} {'distrazione' if n == 1 else 'distrazioni'}</b>: in media una ogni "
            f"<b>{interval} minuti</b>. Accorgersene è proprio l'esercizio: ogni volta che premi SPAZIO stai "
            f"allenando l'attenzione.")))

    first, last = d["first"], d["last"]
    tense = d["tense_minutes"]
    muscles_to_blame = (last["beta"] - first["beta"] > 0.05 and last["muscoli"] > first["muscoli"] * 1.2
                        and (d["correlation"] or 0) >= 0.5)
    if muscles_to_blame:
        since = (tr(f"From minute {tense[0]} ", f"Dal minuto {tense[0]} ") if tense
                 else tr("Towards the end ", "Verso la fine "))
        corr = number(d["correlation"], 2)
        points.append(("warning", since + tr(
            f"your neck or jaw tensed up. That is why <b>beta seems to rise</b> ({pct(first['beta'])} → "
            f"{pct(last['beta'])}): it is not mental activity, it is muscle tension (the two curves are alike: "
            f"{corr} out of 1). Next time: head resting, teeth apart, soft tongue.",
            f"collo o mascella si sono tesi. Per questo il <b>beta sembra salire</b> ({pct(first['beta'])} → "
            f"{pct(last['beta'])}): non è attività mentale, è tensione muscolare (le due curve si somigliano: "
            f"{corr} su 1). La prossima volta: testa appoggiata, denti non serrati, lingua morbida.")))
    elif tense:
        listed = ", ".join(map(str, tense))
        points.append(("warning", tr(f"Tense muscles in minutes {listed}: in those minutes beta is not reliable.",
                                     f"Muscoli tesi nei minuti {listed}: in quei minuti il beta è poco affidabile.")))
    else:
        points.append(("good", tr("Relaxed muscles for the whole session: the measured waves are reliable.",
                                  "Muscoli rilassati per tutta la sessione: le onde misurate sono affidabili.")))

    delta = 100 * (last["alfa"] - first["alfa"])
    skewed = (tr(" The percentages are partly skewed by the muscle tension.",
                 " Le percentuali sono in parte falsate dalla tensione dei muscoli.") if muscles_to_blame else "")
    a0, a1 = pct(first["alfa"]), pct(last["alfa"])
    if abs(delta) < 3:
        points.append(("info", tr(f"<b>Relaxation</b> (alpha waves) stayed <b>stable</b>: {a0} at the start, "
                                  f"{a1} at the end.{skewed}",
                                  f"Il <b>rilassamento</b> (onde alfa) è rimasto <b>stabile</b>: {a0} all'inizio, "
                                  f"{a1} alla fine.{skewed}")))
    elif delta > 0:
        points.append(("good", tr(f"<b>Relaxation</b> (alpha waves) <b>rose</b>: from {a0} to {a1}. A sign that you "
                                  f"relaxed more and more.{skewed}",
                                  f"Il <b>rilassamento</b> (onde alfa) è <b>salito</b>: da {a0} a {a1}. Segno che ti "
                                  f"sei rilassato sempre di più.{skewed}")))
    else:
        points.append(("info", tr(f"<b>Relaxation</b> (alpha waves) <b>fell</b>: from {a0} to {a1}. It can happen if "
                                  f"the mind becomes active or if you doze off.{skewed}",
                                  f"Il <b>rilassamento</b> (onde alfa) è <b>sceso</b>: da {a0} a {a1}. Può succedere "
                                  f"se la mente si attiva o se ci si assopisce.{skewed}")))

    delta_theta = 100 * (last["theta"] - first["theta"])
    if delta_theta > 5:
        points.append(("info", tr("<b>Theta</b> waves rose towards the end: it can be deep relaxation or a little "
                                  "drowsiness.",
                                  "Le onde <b>theta</b> sono salite verso la fine: può essere un rilassamento "
                                  "profondo oppure un po' di sonnolenza.")))
    elif delta_theta < -5:
        points.append(("info", tr(f"<b>Theta</b> waves fell towards the end ({pct(first['theta'])} → "
                                  f"{pct(last['theta'])}).",
                                  f"Le onde <b>theta</b> sono scese verso la fine ({pct(first['theta'])} → "
                                  f"{pct(last['theta'])}).")))

    peak = d.get("peak_hz")
    if peak:
        if peak < 8:
            why = tr("It is just below the alpha band: this happens in very deep relaxation or when dozing off.",
                     "È appena sotto la fascia alfa: succede in un rilassamento molto profondo o quando ci si assopisce.")
        elif peak <= 12:
            why = tr("It is in the alpha band (8-12 Hz), typical of relaxation with eyes closed.",
                     "È nella fascia alfa (8-12 Hz), tipica del rilassamento a occhi chiusi.")
        else:
            why = tr("It is above the alpha band: it usually means an active mind.",
                     "È sopra la fascia alfa: di solito indica una mente attiva.")
        points.append(("info", tr(f"The strongest rhythm in the signal was around <b>{number(peak, 1)} Hz</b>. {why}",
                                  f"Il ritmo più forte nel segnale era intorno a <b>{number(peak, 1)} Hz</b>. {why}")))

    red = [r["minuto"] for r in d["minutes"] if r["qualita"] == RED]
    if red:
        listed = ", ".join(map(str, red))
        points.append(("warning", tr(f"In minutes {listed} the signal was disturbed (movement or contact): those "
                                     f"minutes are not reliable.",
                                     f"Nei minuti {listed} il segnale era disturbato (movimento o contatto): quei "
                                     f"minuti sono poco affidabili.")))
    else:
        points.append(("good", tr("Clean signal: no detached electrode and little mains hum.",
                                  "Segnale pulito: nessun elettrodo staccato e poco ronzio della corrente.")))
    return points


def simple_in_short_html(d):
    """Version for the app window (no advanced CSS)."""
    symbols = {"good": ("✓", "#2ecc71"), "warning": ("⚠", "#f1c40f"), "info": ("●", "#9aa3b5")}
    rows = "".join(f"<p><span style='color:{symbols[k][1]}; font-weight:700'>{symbols[k][0]}</span>&nbsp; {text}</p>"
                   for k, text in in_short(d))
    return f"<h2>{tr('In short', 'In breve')}</h2>{rows}"


def _header(info, d):
    start = datetime.fromisoformat(info["inizio"])
    if ITALIAN:
        date = f"{start.day} {MONTHS_IT[start.month - 1]} {start.year} alle {start:%H:%M}"
    else:
        date = f"{start.day} {MONTHS_EN[start.month - 1]} {start.year} at {start:%H:%M}"
    eyes_closed = (info.get("parametri") or {}).get("occhi", "chiusi") == "chiusi"
    eyes = tr("eyes closed", "occhi chiusi") if eyes_closed else tr("eyes open", "occhi aperti")
    rows = [f"<h1>{tr('Meditation', 'Meditazione')}</h1><p class='subtitle'>{esc(date)} · {eyes} · "
            f"{min_sec(d['duration_s'] / 60)} {tr('of meditation', 'di meditazione')}</p>"]
    if info.get("rianalisi_di"):
        rows.append(f"<p class='dim'>" + tr("Reanalysis with the current version of the program. Original data:",
                                            "Rianalisi con la versione attuale del programma. Dati originali:")
                    + f" <code>{esc(info['rianalisi_di'])}</code></p>")
    if not info.get("completata"):
        rows.append("<p class='warning-band'>⚠ " + tr(
            "Session stopped before the end: the results cover the recorded part.",
            "Sessione fermata prima della fine: i risultati riguardano la parte registrata.") + "</p>")
    return "".join(rows)


def _tiles(info, d):
    chosen = (info.get("parametri") or {}).get("durata_min")
    duration_note = (tr("complete", "completa") if info.get("completata")
                     else (tr(f"of {chosen} minutes chosen", f"su {chosen} minuti scelti") if chosen else ""))
    n = len(d["distractions_min"])
    every = number(d["duration_s"] / 60 / n, 1) if n else ""
    distraction_note = (tr(f"about one every {every} min", f"circa una ogni {every} min") if n
                        else tr("none reported", "nessuna segnalata"))
    mean_alpha = sum(r["alfa"] for r in d["minutes"]) / max(len(d["minutes"]), 1)
    tense = len(d["tense_minutes"])
    return ("<div class='tiles'>"
            + tile(tr("Duration", "Durata"), min_sec(d["duration_s"] / 60), duration_note)
            + tile(tr("Distractions reported", "Distrazioni segnalate"), str(n), distraction_note)
            + tile(tr("Relaxation (mean alpha)", "Rilassamento (alfa medio)"), pct(mean_alpha),
                   tr(f"start {pct(d['first']['alfa'])} → end {pct(d['last']['alfa'])}",
                      f"inizio {pct(d['first']['alfa'])} → fine {pct(d['last']['alfa'])}"))
            + tile(tr("Minutes with tense muscles", "Minuti con muscoli tesi"),
                   tr(f"{tense} of {len(d['minutes'])}", f"{tense} su {len(d['minutes'])}"),
                   tr("⚠ beta is skewed there", "⚠ il beta lì è falsato") if tense
                   else tr("✓ relaxed muscles", "✓ muscoli rilassati"))
            + "</div>")


def _minutes_table(d):
    rows = []
    quality_names = {"verde": tr("✓ good", "✓ buona"), "giallo": tr("● fair", "● discreta"),
                     "rosso": tr("⚠ disturbed", "⚠ disturbata")}
    for r in d["minutes"]:
        tense = r["muscoli"] >= d["threshold"]
        quality = quality_names.get(r["qualita"], r["qualita"])
        rows.append(
            f"<tr><td>{r['minuto']}{'°' if ITALIAN else ''}</td><td>{pct(r['alfa'])}</td><td>{pct(r['theta'])}</td>"
            f"<td>{pct(r['beta'])}</td>"
            f"<td class='{'warning' if tense else ''}'>{number(r['muscoli'], 2)}{' ⚠' if tense else ''}</td>"
            f"<td>{r['distrazioni'] or ''}</td><td>{quality}</td></tr>")
    head = tr("<th>Minute</th><th>Alpha</th><th>Theta</th><th>Beta</th><th>Muscles</th><th>Distractions</th>"
              "<th>Signal</th>",
              "<th>Minuto</th><th>Alfa</th><th>Theta</th><th>Beta</th><th>Muscoli</th><th>Distrazioni</th>"
              "<th>Segnale</th>")
    return f"<div class='scroll'><table><thead><tr>{head}</tr></thead><tbody>" + "".join(rows) + "</tbody></table></div>"


def _distractions(d):
    times = d["distractions_min"]
    if not times:
        return ""
    items = "".join(tr(f"<li><b>no. {k + 1}</b> at {min_sec(m)}</li>", f"<li><b>n. {k + 1}</b> a {min_sec(m)}</li>")
                    for k, m in enumerate(times))
    curiosity = ""
    ba = d.get("before_after")
    if ba:
        curiosity = "<p class='explain'>" + tr(
            f"Curiosity: in the 20 seconds before you noticed a distraction alpha was {pct(ba['alfa_prima'])} on "
            f"average, in the 20 seconds after {pct(ba['alfa_dopo'])}. With few sessions it is only a trend, not a "
            f"solid result.",
            f"Curiosità: nei 20 secondi prima di accorgerti di una distrazione l'alfa era in media "
            f"{pct(ba['alfa_prima'])}, nei 20 secondi dopo {pct(ba['alfa_dopo'])}. Con poche sessioni è solo una "
            f"tendenza, non un risultato solido.") + "</p>"
    return ("<section class='card'><h2>" + tr("Your distractions", "Le tue distrazioni") + "</h2><p class='explain'>"
            + tr("The moments you pressed SPACE, counted from the start of the meditation. In the charts they are the "
                 "numbered dots at the top: hover over them with the mouse.",
                 "I momenti in cui hai premuto SPAZIO, contati dall'inizio della meditazione. Nei grafici sono i "
                 "pallini numerati in alto: passaci sopra con il mouse.")
            + f"</p><ul>{items}</ul>{curiosity}</section>")


GLOSSARY = tr("""
<section class='card'><h2>What it means</h2>
<dl class='glossary'>
<dt>Alpha waves (8-12 Hz)</dt><dd>The rhythm of relaxation with eyes closed. They rise when you are calm and awake, and fall when the mind becomes active or you open your eyes.</dd>
<dt>Theta waves (4-8 Hz)</dt><dd>They appear in states of deep relaxation, in advanced meditation, but also with drowsiness.</dd>
<dt>Beta waves (13-30 Hz)</dt><dd>Linked to mental activity (thinking, planning). Careful: tense muscles make them rise too.</dd>
<dt>Percentage</dt><dd>How much of the total activity (between 1 and 30 Hz) belongs to that band. Alpha 25% means a quarter of the activity is alpha.</dd>
<dt>Muscle index</dt><dd>How much the neck and jaw muscles "pollute" the signal (power between 30 and 45 Hz divided by the power between 1 and 30 Hz). Above 0.35 the muscles are tense and beta is not reliable.</dd>
<dt>Distraction</dt><dd>The moment you noticed you had been distracted and pressed SPACE.</dd>
</dl>
<p class='explain'>Personal experiment, not diagnostic: it is for comparing yourself with yourself from one session to the next.</p>
</section>
""", """
<section class='card'><h2>Cosa vuol dire</h2>
<dl class='glossary'>
<dt>Onde alfa (8-12 Hz)</dt><dd>Il ritmo del rilassamento a occhi chiusi. Salgono quando sei calmo e sveglio, scendono quando la mente si attiva o apri gli occhi.</dd>
<dt>Onde theta (4-8 Hz)</dt><dd>Compaiono negli stati di rilassamento profondo, nella meditazione avanzata, ma anche con la sonnolenza.</dd>
<dt>Onde beta (13-30 Hz)</dt><dd>Legate all'attività mentale (pensare, pianificare). Attenzione: anche i muscoli tesi le fanno salire.</dd>
<dt>Percentuale</dt><dd>Quanta parte dell'attività totale (tra 1 e 30 Hz) appartiene a quella banda. Alfa 25% vuol dire che un quarto dell'attività è alfa.</dd>
<dt>Indice dei muscoli</dt><dd>Quanto i muscoli di collo e mascella "sporcano" il segnale (potenza tra 30 e 45 Hz divisa per quella tra 1 e 30 Hz). Sopra 0,35 i muscoli sono tesi e il beta non è affidabile.</dd>
<dt>Distrazione</dt><dd>Il momento in cui ti sei accorto di esserti distratto e hai premuto SPAZIO.</dd>
</dl>
<p class='explain'>Esperimento personale, non diagnostico: serve a confrontarti con te stesso tra una sessione e l'altra.</p>
</section>
""")

# Texts used by the charts' script
SCRIPT_TEXTS = {
    "names": {"alfa": tr("alpha · relaxation", "alfa · rilassamento"),
              "theta": tr("theta · deep states", "theta · stati profondi"),
              "beta": tr("beta · mental activity", "beta · attività mentale")},
    "distraction": tr("Distraction no. ", "Distrazione n. "),
    "noticedAt": tr("You noticed it at ", "Te ne sei accorto a "),
    "fromStart": tr(" from the start of the meditation.", " dall'inizio della meditazione."),
    "tenseNote": tr("⚠ Tense muscles: here beta is inflated by neck or jaw tension",
                    "⚠ Muscoli tesi: qui il beta è gonfiato dalla tensione di collo o mascella"),
    "nearDistraction": tr("● Close to here you reported distraction no. ", "● Qui vicino hai segnalato la distrazione n. "),
    "alpha": tr("Alpha (relaxation)", "Alfa (rilassamento)"), "alphaShort": tr("Alpha", "Alfa"),
    "theta": tr("Theta (deep states)", "Theta (stati profondi)"),
    "beta": tr("Beta (mental activity)", "Beta (attività mentale)"),
    "minutes": tr("minutes", "minuti"),
    "wavesDescription": tr("Alpha, theta and beta waves during the meditation, in percent, minute by minute",
                           "Onde alfa, theta e beta durante la meditazione, in percentuale, minuto per minuto"),
    "atMinute": tr("At minute ", "Al minuto "),
    "time": tr("Time", "Tempo"),
    "muscleIndex": tr("Muscle index", "Indice dei muscoli"), "muscleIndexLower": tr("muscle index", "indice dei muscoli"),
    "thresholdLabel": tr("above this line: tense muscles", "oltre questa linea: muscoli tesi"),
    "musclesDescription": tr("Index of the tension of the neck and jaw muscles during the meditation",
                             "Indice della tensione dei muscoli di collo e mascella durante la meditazione"),
    "tenseAbove": tr("⚠ Tense (above ", "⚠ Tesi (sopra "), "relaxNeck": tr("): relax your neck and jaw",
                                                                           "): rilassa collo e mascella"),
    "relaxedBelow": tr("✓ Relaxed (below ", "✓ Rilassati (sotto "),
    "state": tr("State", "Stato"), "tense": tr("⚠ tense", "⚠ tesi"), "relaxed": tr("relaxed", "rilassati"),
}

SCRIPT = r"""
const T = D.texts;
const markers = D.distractions.map((m, k) => ({
  x: m, short: String(k + 1), title: T.distraction + (k + 1),
  text: T.noticedAt + minSec(m) + T.fromStart
}));
function notesAt(i) {
  const notes = [];
  if (D.muscles[i] >= D.threshold) notes.push({type: "warning", text: T.tenseNote});
  const k = D.distractions.findIndex(m => Math.abs(m - D.minutes[i]) <= 10 / 60);
  if (k >= 0) notes.push({text: T.nearDistraction + (k + 1)});
  return notes;
}
lineChart(document.getElementById("c-waves"), {
  x: D.minutes,
  series: [
    {id: "alfa", name: T.alpha, shortName: T.alphaShort, values: D.alpha, colour: "var(--s1)"},
    {id: "theta", name: T.theta, shortName: "Theta", values: D.theta, colour: "var(--s2)"},
    {id: "beta", name: T.beta, shortName: "Beta", values: D.beta, colour: "var(--s3)"}
  ],
  yMin: 0, formatY: v => fmt(v) + "%", formatX: v => fmt(v), titleX: T.minutes,
  group: "time", directLabels: true, markers: markers, height: 270,
  description: T.wavesDescription,
  tooltip: (i, vis) => ({
    title: T.atMinute + minSec(D.minutes[i]),
    rows: vis.map(s => ({colour: s.colour, value: fmt(s.values[i]) + "%", name: T.names[s.id]})),
    notes: notesAt(i)
  }),
  table: {columns: [T.time, T.alphaShort, "Theta", "Beta"],
          rows: D.minutes.map((m, i) => [minSec(m), fmt(D.alpha[i]) + "%", fmt(D.theta[i]) + "%", fmt(D.beta[i]) + "%"])}
});
lineChart(document.getElementById("c-muscles"), {
  x: D.minutes,
  series: [{id: "muscles", name: T.muscleIndex, values: D.muscles, colour: "var(--neutral)"}],
  yMin: 0, formatY: v => fmt(v, 1), formatX: v => fmt(v), titleX: T.minutes,
  threshold: {value: D.threshold, label: T.thresholdLabel}, shadeAbove: true,
  group: "time", markers: markers, height: 210,
  description: T.musclesDescription,
  tooltip: i => ({
    title: T.atMinute + minSec(D.minutes[i]),
    rows: [{colour: "var(--neutral)", value: fmt(D.muscles[i], 2), name: T.muscleIndexLower}],
    notes: [D.muscles[i] >= D.threshold
      ? {type: "warning", text: T.tenseAbove + fmt(D.threshold, 2) + T.relaxNeck}
      : {type: "good", text: T.relaxedBelow + fmt(D.threshold, 2) + ")"}]
  }),
  table: {columns: [T.time, T.muscleIndex, T.state],
          rows: D.minutes.map((m, i) => [minSec(m), fmt(D.muscles[i], 2),
            D.muscles[i] >= D.threshold ? {text: T.tense, cls: "warning"} : T.relaxed])}
});
"""


def make(session, d):
    """Complete HTML of the interactive report."""
    info = session.info
    short = "".join(bullet(k, text) for k, text in in_short(d))
    body = tr(f"""
{_header(info, d)}
<section class='card'><h2>In short</h2><ul class='in-short'>{short}</ul></section>
{_tiles(info, d)}
<section class='card'>
<h2>The waves over time</h2>
<p class='explain'>Move the mouse over the chart (or use the keyboard arrows after clicking on it): you see the values at
that moment, explained. The numbered dots at the top are the distractions you reported. Click the names below to hide
or show a curve.</p>
<div id='c-waves'></div>
</section>
<section class='card'>
<h2>Muscle tension</h2>
<p class='explain'>When the curve goes above the yellow line, the neck or jaw is tense and the beta of the chart above
is "inflated" by the muscles. The two charts are linked: moving the mouse over one shows the same moment in the
other.</p>
<div id='c-muscles'></div>
</section>
<section class='card'><h2>Minute by minute</h2>
<p class='explain'>Wave percentages, muscle index (⚠ = tense), distractions and signal quality for every minute.</p>
{_minutes_table(d)}</section>
{_distractions(d)}
{GLOSSARY}
<details class='card details'><summary>How it was done and files saved</summary>
{report.details_html(info)}
</details>
""", f"""
{_header(info, d)}
<section class='card'><h2>In breve</h2><ul class='in-short'>{short}</ul></section>
{_tiles(info, d)}
<section class='card'>
<h2>Le onde nel tempo</h2>
<p class='explain'>Passa il mouse sul grafico (o usa le frecce della tastiera dopo averci cliccato): vedi i valori in quel
momento, spiegati. I pallini numerati in alto sono le distrazioni che hai segnalato. Clicca sui nomi qui sotto per
nascondere o mostrare una curva.</p>
<div id='c-waves'></div>
</section>
<section class='card'>
<h2>Tensione dei muscoli</h2>
<p class='explain'>Quando la curva supera la linea gialla, collo o mascella sono tesi e il beta del grafico sopra è
"gonfiato" dai muscoli. I due grafici sono collegati: muovendo il mouse su uno, vedi lo stesso momento anche
nell'altro.</p>
<div id='c-muscles'></div>
</section>
<section class='card'><h2>Minuto per minuto</h2>
<p class='explain'>Percentuali delle onde, indice dei muscoli (⚠ = tesi), distrazioni e qualità del segnale per ogni
minuto.</p>
{_minutes_table(d)}</section>
{_distractions(d)}
{GLOSSARY}
<details class='card details'><summary>Come è stata fatta e file salvati</summary>
{report.details_html(info)}
</details>
""")
    data = {
        "minutes": [round(v, 4) for v in d["series_minutes"]],
        "alpha": [round(100 * v, 1) for v in d["series"]["alfa"]],
        "theta": [round(100 * v, 1) for v in d["series"]["theta"]],
        "beta": [round(100 * v, 1) for v in d["series"]["beta"]],
        "muscles": [round(v, 3) for v in d["series"]["muscoli"]],
        "threshold": d["threshold"],
        "distractions": [round(v, 4) for v in d["distractions_min"]],
        "texts": SCRIPT_TEXTS,
    }
    return page(f"{tr('Meditation', 'Meditazione')} – {info['inizio'][:16].replace('T', ' ')}", body, data, SCRIPT)
