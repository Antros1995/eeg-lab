"""Where to put the electrodes for every experiment.

The single-channel experiments all use the same channel (CH1 = A0) and the same three cables:
yellow = A0P (measuring electrode), black = A0N (negative), purple = REF (reference).
Only the position of the yellow one changes.
"""
from .lang import tr

# Points on the head. x, y = position in the drawing "head seen from behind" (0-1).
POINTS = {
    "neck": {
        "name": tr("Centre of the back of the neck", "Centro della nuca"),
        "xy": (0.50, 0.80),
        "how": tr("On the midline of the back of the neck, just below the hairline. "
                  "Moving your finger up the neck, it is the point where the hair begins. "
                  "The higher you can place it (always on skin), the more alpha you will see.",
                  "Sulla linea centrale della nuca, appena sotto l'attaccatura dei capelli. "
                  "Se tocchi la nuca dal basso verso l'alto, è il punto dove iniziano i capelli. "
                  "Più in alto riesci a metterlo (sempre sulla pelle), più alfa vedrai."),
    },
    "mastoid_left": {
        "name": tr("Behind the left ear (mastoid)", "Dietro l'orecchio sinistro (mastoide)"),
        "xy": (0.235, 0.62),
        "how": tr("The hard, protruding bone behind the left ear, about 1-2 cm behind the earlobe. "
                  "Feel the bone with your finger: the electrode goes on it, where there is no hair.",
                  "L'osso duro e sporgente dietro l'orecchio sinistro, circa 1-2 cm dietro il lobo. "
                  "Senti l'osso con il dito: l'elettrodo va lì sopra, dove non ci sono capelli."),
    },
    "mastoid_right": {
        "name": tr("Behind the right ear (mastoid)", "Dietro l'orecchio destro (mastoide)"),
        "xy": (0.765, 0.62),
        "how": tr("The same point, behind the right ear.", "Lo stesso punto, ma dietro l'orecchio destro."),
    },
    "vertex": {
        "name": tr("Top of the head (Cz)", "Sommità della testa (Cz)"),
        "xy": (0.50, 0.07),
        "how": tr("The highest point of the head. To find it: one finger between the eyebrows (root of the "
                  "nose) and one on the protruding bone at the bottom of the back of the head: the point halfway, "
                  "on the midline. Check that it is also halfway between the two ears. Part the hair until you "
                  "see the skin, attach the electrode and hold it down with the headband worn like a hairband "
                  "(from one ear to the other, over the head).",
                  "Il punto più alto della testa. Per trovarlo: un dito tra le sopracciglia (radice del naso) e "
                  "uno sull'osso sporgente in fondo alla nuca: il punto a metà strada, sulla linea centrale. "
                  "Controlla che sia anche a metà tra le due orecchie. Separa bene i capelli fino a vedere la "
                  "pelle, attacca l'elettrodo e tienilo premuto con la fascia messa come un cerchietto "
                  "(da un orecchio all'altro, passando sopra la testa)."),
    },
}

CABLES = {
    "A0P": {"colour": tr("yellow", "giallo"), "hex": "#f5c400",
            "role": tr("measures the signal (channel 1, positive)", "misura il segnale (canale 1, positivo)")},
    "A0N": {"colour": tr("black", "nero"), "hex": "#151515", "role": tr("channel 1 negative", "negativo del canale 1")},
    "REF": {"colour": tr("purple", "viola"), "hex": "#8e44ad", "role": tr("common reference", "riferimento comune")},
}


def _montage(id_, name, yellow_point, description):
    electrodes = []
    for pin, point in (("A0P", yellow_point), ("A0N", "mastoid_left"), ("REF", "mastoid_right")):
        electrodes.append({
            "pin": pin,
            "colour": CABLES[pin]["colour"],
            "hex": CABLES[pin]["hex"],
            "role": CABLES[pin]["role"],
            "point": point,
            "where": POINTS[point]["name"],
            "how": POINTS[point]["how"],
        })
    return {"id": id_, "name": name, "description": description, "channel": 1, "electrodes": electrodes}


NECK = _montage(
    "neck", tr("Back of the neck (alpha waves)", "Nuca (onde alfa)"), "neck",
    tr("The back of the brain (visual area) is where alpha waves are strongest.",
       "La parte posteriore del cervello (zona visiva) è quella dove le onde alfa sono più forti."))

VERTEX = _montage(
    "vertex", tr("Top of the head (P300)", "Sommità della testa (P300)"), "vertex",
    tr("The brain's responses to important stimuli (such as the P300) are largest at the top of the head.",
       "Le risposte del cervello agli stimoli importanti (come la P300) sono più grandi sulla sommità della testa."))


# ---------------------------------------------------------------------- Brain BioAmp Band headband (6 channels)
# 8 snaps: 3 at the front (forehead), 3 at the back (neck), 2 on the sides above the ears (on the bone).
# No gel pads: the metal snaps of the cables touch the skin ("dry").
# Positions in the drawing seen FROM ABOVE (nose at the top): angle in degrees from the front, clockwise.
_HEADBAND_ANGLES = {
    "front_left": -30, "front_centre": 0, "front_right": 30,
    "side_left": -90, "side_right": 90,
    "back_left": -150, "back_centre": 180, "back_right": 150,
}
HEADBAND_NAMES = {
    "front_left": tr("Forehead left", "Fronte sinistra"),
    "front_centre": tr("Forehead centre", "Fronte centro"),
    "front_right": tr("Forehead right", "Fronte destra"),
    "side_left": tr("Above the left ear", "Sopra l'orecchio sinistro"),
    "side_right": tr("Above the right ear", "Sopra l'orecchio destro"),
    "back_left": tr("Neck left", "Nuca sinistra"),
    "back_centre": tr("Neck centre", "Nuca centro"),
    "back_right": tr("Neck right", "Nuca destra"),
}
# Fixed layout: snap -> board pin (the wire colours do not matter: write them down once)
HEADBAND_LAYOUT = [
    ("front_left", "A0P", "CH1"), ("front_centre", "A1P", "CH2"), ("front_right", "A2P", "CH3"),
    ("back_left", "A3P", "CH4"), ("back_centre", "A4P", "CH5"), ("back_right", "A5P", "CH6"),
    ("side_left", "CN", tr("common negative", "negativo comune")), ("side_right", "REF", tr("reference", "riferimento")),
]
HEADBAND_CHANNELS = [HEADBAND_NAMES[p] for p, pin, _ in HEADBAND_LAYOUT if pin.startswith("A")]   # names of CH1..CH6


def headband_xy(point, radius=0.38, centre=(0.5, 0.53)):
    import math
    a = math.radians(_HEADBAND_ANGLES[point])
    return centre[0] + radius * math.sin(a), centre[1] - radius * math.cos(a)


HEADBAND = {
    "id": "headband", "name": tr("Brain BioAmp Band headband (6 channels)", "Fascia Brain BioAmp Band (6 canali)"),
    "view": "top", "channel": "1-6",
    "description": tr("The elastic headband with 8 snaps: 3 on the forehead, 3 on the back of the head and 2 above "
                      "the ears. The metal snaps of the cables touch the skin directly: no adhesive pads.",
                      "La fascia elastica con 8 bottoncini: 3 sulla fronte, 3 sulla nuca e 2 sopra le orecchie. "
                      "I bottoncini metallici dei cavi toccano direttamente la pelle: nessuna piastrina adesiva."),
    "electrodes": [{"pin": pin, "colour": tr("your choice", "a tua scelta"), "hex": "#6c8cff", "point": p,
                    "where": HEADBAND_NAMES[p], "how": role} for p, pin, role in HEADBAND_LAYOUT],
}


def headband_table_html():
    rows = "".join(
        f"<tr><td style='padding:4px 14px 4px 0'><b>{HEADBAND_NAMES[p]}</b></td>"
        f"<td style='padding:4px 14px 4px 0'>pin <b>{pin}</b></td>"
        f"<td style='padding:4px 0; color:#b8c0d0'>{role}</td></tr>" for p, pin, role in HEADBAND_LAYOUT)
    return f"<table cellspacing='0' style='margin-top:4px'>{rows}</table>"


def for_json(montage):
    """Version saved in info.json (the keys are part of the data format)."""
    return {
        "nome": montage["name"],
        "canale_usato": montage["channel"],
        "elettrodi": [{"cavo": e["pin"], "colore": e["colour"], "posizione": e["where"]}
                      for e in montage["electrodes"]],
    }


def table_html(montage):
    rows = []
    for e in montage["electrodes"]:
        dot = e["hex"] if e["hex"] != "#151515" else "#cfcfcf"     # black is drawn light grey on the dark theme
        rows.append(
            f"<tr><td style='padding:6px 10px 6px 0; white-space:nowrap; vertical-align:top'>"
            f"<span style='color:{dot}; font-size:20px'>&#9679;</span> "
            f"<b>{e['colour'].capitalize()}</b> ({e['pin']})</td>"
            f"<td style='padding:6px 0; vertical-align:top'><b>{e['where']}</b><br>"
            f"<span style='color:#b8c0d0'>{e['how']}</span></td></tr>")
    return ("<table cellspacing='0' style='margin-top:4px'>" + "".join(rows) + "</table>")


BEFORE_YOU_START = tr("""
<ul>
<li><b>Laptop charger unplugged</b> (safety and less hum). Never wear electrodes while the board is connected by USB to a PC plugged into the mains.</li>
<li>Skin cleaned with a little alcohol and dry; new electrodes, pressed firmly for 10 seconds.</li>
<li>Cables twisted together and secured (e.g. with a clip on your clothes), so they do not pull.</li>
<li>Phone and extension leads away. Sit comfortably, with your head resting if you can.</li>
<li>In Chords the board must be connected (<i>Connect</i> button).</li>
</ul>
""", """
<ul>
<li><b>Caricatore del portatile staccato</b> (sicurezza e meno ronzio). Mai elettrodi addosso con la scheda collegata via USB a un PC attaccato alla presa.</li>
<li>Pelle pulita con un po' di alcol e asciutta; elettrodi nuovi, premuti bene per 10 secondi.</li>
<li>Cavi intrecciati tra loro e fermati (es. con una molletta sui vestiti), così non tirano.</li>
<li>Telefono e prolunghe lontani. Siediti comodo, con la testa appoggiata se puoi.</li>
<li>In Chords la scheda deve essere collegata (pulsante <i>Connect</i>).</li>
</ul>
""")
