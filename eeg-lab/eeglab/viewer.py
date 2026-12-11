""""Live EEG" window: the signal of every channel and its waves (delta, theta, alpha, beta), updated continuously.

It is for checking calmly whether the electrodes or the headband snaps are placed well, before a test.
It records nothing: it only shows.

It opens with the "Watch the live EEG" button of every app, or on its own (with Chords already connected):
    python -m eeglab.viewer              6 channels
    python -m eeglab.viewer --headband   6 channels named after the headband snaps
"""
import sys
import time
from collections import deque

import numpy as np
import pyqtgraph as pg
from PyQt5.QtCore import QRectF, Qt, QTimer
from PyQt5.QtGui import QColor, QFont, QPainter, QPen
from PyQt5.QtWidgets import (QApplication, QCheckBox, QComboBox, QFrame, QHBoxLayout, QLabel, QMessageBox,
                             QPushButton, QTextBrowser, QVBoxLayout, QWidget)

from . import analysis, config, montages
from .analysis import GREEN, RED, YELLOW
from .lang import num, tr
from .stream import Stream
from .widgets import STYLE, state_colour

# The waves, with the same colours as the reports (delta in purple)
WAVES = [  # key, name, colour, in short, what it means
    ("delta", "Delta", "#9b7be8", tr("movement and blinks", "movimenti e ciglia"),
     tr("1-4 Hz. When awake it rises mostly with movement and eye blinks",
        "1-4 Hz. Da svegli sale soprattutto con movimenti e battiti di ciglia")),
    ("theta", "Theta", "#e76624", tr("drowsiness", "sonnolenza"),
     tr("4-8 Hz. Drowsiness, wandering mind", "4-8 Hz. Sonnolenza, mente che vaga")),
    ("alfa", tr("Alpha", "Alfa"), "#338ced", tr("relaxed with eyes closed", "relax a occhi chiusi"),
     tr("8-12 Hz. Relaxed with eyes closed: rises mostly at the back of the head",
        "8-12 Hz. Relax a occhi chiusi: sale soprattutto sulla nuca")),
    ("beta", "Beta", "#00a888", tr("attention, tense muscles", "attenzione, muscoli tesi"),
     tr("13-30 Hz. Attention and active thinking, but it also rises with tense muscles",
        "13-30 Hz. Attenzione e pensiero attivo, ma sale anche con i muscoli tesi")),
]
BAR_SCALE = 0.6            # a full bar = 60%; above that read the number on top
WAVE_SECONDS = 4.0         # the waves are computed on the last 4 seconds
MEMORY_SECONDS = 15.0      # white tick = highest value of the last 15 seconds
MIN_SCALE = 15.0           # the plot does not zoom in beyond ±15 counts: the board's noise (±1-3) stays flat


class WaveBars(QWidget):
    """Four bars (delta, theta, alpha, beta) in percent, with the tick of the recent maximum."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.values = None
        self.maxima = None
        self.reliable = True
        self.setMinimumSize(250, 74)
        self.setMaximumWidth(290)

    def set_values(self, values, maxima=None, reliable=True):
        """reliable=False (red channel): faded bars, because the percentages mean nothing."""
        self.values = values
        self.maxima = maxima
        self.reliable = reliable
        self.update()

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        col_w = w / len(WAVES)
        top, bottom = 18, 18
        area = h - top - bottom
        f = QFont()
        f.setPointSize(9)
        p.setFont(f)
        for i, (key, name, colour, _, _) in enumerate(WAVES):
            x0 = i * col_w + col_w * 0.2
            bw = col_w * 0.6
            p.setPen(Qt.NoPen)
            p.setBrush(QColor("#323a4d"))
            p.drawRoundedRect(QRectF(x0, top, bw, area), 3, 3)
            v = None if self.values is None else self.values.get(key)
            if v is not None:
                hh = area * min(v / BAR_SCALE, 1.0)
                fill = QColor(colour)
                if not self.reliable:
                    fill.setAlpha(60)
                p.setBrush(fill)
                p.drawRoundedRect(QRectF(x0, top + area - hh, bw, hh), 3, 3)
                p.setPen(QColor(config.COLOR_TEXT if self.reliable else config.COLOR_GREY))
                p.drawText(QRectF(i * col_w, 0, col_w, top), Qt.AlignCenter, f"{v * 100:.0f}%")
            m = None if self.maxima is None else self.maxima.get(key)
            if m is not None and self.reliable:
                y = top + area - area * min(m / BAR_SCALE, 1.0)
                p.setPen(QPen(QColor("#ffffff"), 2))
                p.drawLine(int(x0 - 3), int(y), int(x0 + bw + 3), int(y))
            p.setPen(QColor(colour))
            p.drawText(QRectF(i * col_w, h - bottom, col_w, bottom), Qt.AlignCenter, name)


class ChannelRow(QFrame):
    """One row: channel name and state, signal, wave bars."""

    def __init__(self, name, show_time_axis):
        super().__init__()
        self.setObjectName("panel")
        self.name = name
        self.scale = None
        h = QHBoxLayout(self)
        h.setContentsMargins(12, 6, 12, 6)
        h.setSpacing(12)
        self.label = QLabel()
        self.label.setTextFormat(Qt.RichText)
        self.label.setWordWrap(True)
        self.label.setFixedWidth(255)
        h.addWidget(self.label)
        self.plot = pg.PlotWidget(background=config.COLOR_PANEL)
        self.plot.setMouseEnabled(x=False, y=False)
        self.plot.setMenuEnabled(False)
        self.plot.hideButtons()
        self.plot.hideAxis("left")
        if show_time_axis:
            self.plot.setLabel("bottom", tr("seconds (0 = now)", "secondi (0 = adesso)"))
        else:
            self.plot.hideAxis("bottom")
        self.plot.setMinimumHeight(60)
        self.curve = self.plot.plot(pen=pg.mkPen(config.COLOR_ACCENT, width=1.2))
        self.scale_text = pg.TextItem(color=config.COLOR_TEXT_DIM, anchor=(0, 0))
        self.plot.addItem(self.scale_text)
        h.addWidget(self.plot, 1)
        self.bars = WaveBars()
        h.addWidget(self.bars)
        self.write(None)

    def write(self, q, alpha=None, peak=None):
        if q is None:
            self.label.setText(f"<span style='color:{config.COLOR_GREY}; font-size:18px'>&#9679;</span> "
                               f"<b>{self.name}</b><br><span style='color:{config.COLOR_TEXT_DIM}'>"
                               f"{tr('waiting for data…', 'in attesa dei dati…')}</span>")
            return
        details = []
        if peak is not None and q["stato"] != RED:
            details.append(tr("alpha peak", "picco alfa") + f" {num(peak)} Hz")
        if "rapporto_muscoli" in q:
            details.append(tr("muscles", "muscoli") + f" {num(q['rapporto_muscoli'], 2)}")
        if "ampiezza_eeg" in q:
            details.append(tr("amplitude", "ampiezza") + f" {num(q['ampiezza_eeg'])}")
        self.label.setText(
            f"<span style='color:{state_colour(q['stato'])}; font-size:18px'>&#9679;</span> <b>{self.name}</b><br>"
            f"{q['motivo']}<br><span style='color:{config.COLOR_TEXT_DIM}; font-size:12px'>"
            f"{' · '.join(details)}</span>")


class LiveEEGWindow(QWidget):
    INTERVAL_MS = 250

    def __init__(self, stream, channels, channel_name=None, parent=None):
        super().__init__(parent, Qt.Window)
        self.setWindowTitle(tr("EEG Lab – Live EEG", "EEG Lab – EEG dal vivo"))
        self.setStyleSheet(STYLE)
        screen = QApplication.primaryScreen().availableGeometry()
        self.resize(min(1300, int(screen.width() * 0.95)), min(880, int(screen.height() * 0.92)))
        self.stream = stream
        n = stream.n_channels or 6
        self.channels = [c for c in channels if c < n] or [0]
        self.channel_name = channel_name or (lambda i: f"CH{i + 1}")
        self._tick = 0
        self._history = {c: deque() for c in self.channels}     # (time, relative powers) for the white tick
        self._guide = None

        v = QVBoxLayout(self)
        v.setContentsMargins(22, 14, 22, 14)
        v.setSpacing(7)
        top = QHBoxLayout()
        title = QLabel(tr("Live EEG", "EEG dal vivo"))
        title.setObjectName("title")
        top.addWidget(title)
        top.addSpacing(16)
        sub = QLabel(tr("The signal of every channel and, on the right, its waves. It records nothing.",
                        "Il segnale di ogni canale e, a destra, le sue onde. Non registra niente."))
        sub.setObjectName("subtitle")
        top.addWidget(sub, 1, Qt.AlignBottom)
        guide = QPushButton(tr("How to read it and things to try", "Come si legge e prove da fare"))
        guide.setObjectName("primary")
        guide.setCursor(Qt.PointingHandCursor)
        guide.clicked.connect(self.show_guide)
        top.addWidget(guide)
        v.addLayout(top)

        controls = QHBoxLayout()
        controls.addWidget(QLabel(tr("Show the last", "Mostra gli ultimi")))
        self.c_seconds = QComboBox()
        for s in (4, 8, 15):
            self.c_seconds.addItem(f"{s} " + tr("seconds", "secondi"), s)
        self.c_seconds.setCurrentIndex(1)
        controls.addWidget(self.c_seconds)
        controls.addSpacing(16)
        self.c_same_scale = QCheckBox(tr("Same scale for every channel", "Stessa scala per tutti i canali"))
        controls.addWidget(self.c_same_scale)
        controls.addSpacing(16)
        self.c_raw = QCheckBox(tr("Raw signal (no filters)", "Segnale grezzo (senza filtri)"))
        self.c_raw.setToolTip(tr("Without filters you also see the 50 Hz hum and the slow drifts.",
                                 "Senza filtri si vedono anche il ronzio a 50 Hz e le derive lente."))
        controls.addWidget(self.c_raw)
        controls.addStretch(1)
        self.l_data = QLabel("")
        self.l_data.setTextFormat(Qt.RichText)
        controls.addWidget(self.l_data)
        v.addLayout(controls)

        legend = QLabel(" &nbsp; &nbsp; ".join(
            f"<span style='color:{colour}'>&#9632; <b>{name}</b></span> {short}" for _, name, colour, short, _ in WAVES)
            + f" &nbsp; &nbsp; <span style='color:{config.COLOR_TEXT_DIM}'>"
            + tr(f"white tick = maximum of the last {MEMORY_SECONDS:.0f} s",
                 f"lineetta bianca = massimo degli ultimi {MEMORY_SECONDS:.0f} s") + "</span>")
        legend.setTextFormat(Qt.RichText)
        v.addWidget(legend)

        self.rows = {}
        for k, c in enumerate(self.channels):
            row = ChannelRow(self.channel_name(c), show_time_axis=(k == len(self.channels) - 1))
            if k > 0:
                row.plot.setXLink(self.rows[self.channels[0]].plot)
            self.rows[c] = row
            v.addWidget(row, 1)

        self._timer = QTimer(self)
        self._timer.timeout.connect(self._update)
        self._timer.start(self.INTERVAL_MS)

    def show_guide(self):
        """Small window with the full explanation and the things to try."""
        if self._guide is None:
            threshold = num(config.MUSCLE_YELLOW, 2)
            weak = f"{config.WEAK_THRESHOLD:.0f}"
            waves = "".join(f"<li><b style='color:{colour}'>{name}</b>: {explain}.</li>"
                            for _, name, colour, _, explain in WAVES)
            text = QTextBrowser()
            text.setHtml(tr(f"""
            <h3>How to read it</h3>
            <p>Every row is a channel: on the left the name and the state (the coloured dot is the same traffic light
            as the signal check), in the middle the signal, on the right its waves.</p>
            <ul>{waves}</ul>
            <p>The <b>percentages</b> are each wave's share of the 1-30 Hz total, computed on the last
            {WAVE_SECONDS:.0f} seconds and updated every half second. The <b>white tick</b> is the highest value
            of the last {MEMORY_SECONDS:.0f} seconds: it helps when you open your eyes again, to see how high
            alpha went.</p>
            <p><b>Alpha peak</b>: the frequency where alpha is strongest (usually 8-12 Hz). <b>Muscles</b>: above
            {threshold} the neck or jaw is tense. <b>Amplitude</b>: how strong the signal is between 1 and 40 Hz
            (board counts, not microvolts). With well-placed electrodes real EEG is about 10-20; below {weak} the
            channel only sees the board's noise and turns <b>red</b> (too weak): the electrode is not connected to
            the body. <b>Scale</b> (written on the plot): how tall the plot is; it does not go below
            ±{MIN_SCALE:.0f}, so an unconnected channel looks almost flat. On red channels the wave bars are faded:
            there the percentages mean nothing.</p>
            <h3>Things to try (watch what changes)</h3>
            <ol>
            <li><b>Still, eyes open</b>: small, irregular waves, green dots.</li>
            <li><b>Close your eyes for 15 seconds</b>, then open them and look straight away: the blue <b>Alpha</b>
            bar should have risen (white tick), especially at the back of the head. With eyes closed regular waves
            appear in the signal, about 10 per second.</li>
            <li><b>Blink</b>: big, slow waves on the forehead channels.</li>
            <li><b>Clench your teeth</b>: the signal becomes «hairy» and «muscles» rises.</li>
            <li><b>Flat channel or one that jumps up and down</b>: a snap not touching the skin, a detached cable or
            a wrong switch (with the headband they must all be on CN).</li>
            </ol>
            <p><b>Raw signal</b>: removes the filters to show the 50 Hz hum and the slow drifts.
            <b>Same scale</b>: useful to compare how strong the signal is on the various channels.</p>
            """, f"""
            <h3>Come si legge</h3>
            <p>Ogni riga è un canale: a sinistra il nome e lo stato (il punto colorato è lo stesso semaforo del
            controllo del segnale), al centro il segnale, a destra le sue onde.</p>
            <ul>{waves}</ul>
            <p>Le <b>percentuali</b> sono la parte di ogni onda sul totale 1-30 Hz, calcolate sugli ultimi
            {WAVE_SECONDS:.0f} secondi e aggiornate ogni mezzo secondo. La <b>lineetta bianca</b> è il valore più alto
            degli ultimi {MEMORY_SECONDS:.0f} secondi: serve quando riapri gli occhi, per vedere quanto era salita
            l'alfa.</p>
            <p><b>Picco alfa</b>: la frequenza dove l'alfa è più forte (di solito 8-12 Hz). <b>Muscoli</b>: sopra
            {threshold} collo o mascella sono tesi. <b>Ampiezza</b>: quanto è forte il segnale tra 1 e 40 Hz (conteggi
            della scheda, non microvolt). Con gli elettrodi ben messi l'EEG vero fa circa 10-20; sotto
            {weak} il canale vede solo il rumore della scheda e diventa <b>rosso</b> (troppo debole): l'elettrodo
            non è collegato al corpo. <b>Scala</b> (scritta sul grafico): quanto è alto il grafico; non scende sotto
            ±{MIN_SCALE:.0f}, così un canale scollegato appare quasi piatto. Sui canali rossi le barre delle onde
            sono sbiadite: lì le percentuali non vogliono dire niente.</p>
            <h3>Prove da fare (guarda cosa cambia)</h3>
            <ol>
            <li><b>Fermo, occhi aperti</b>: onde piccole e irregolari, punti verdi.</li>
            <li><b>Chiudi gli occhi per 15 secondi</b>, poi riaprili e guarda subito: la barra blu <b>Alfa</b> dovrebbe
            essere salita (lineetta bianca), soprattutto sulla nuca. A occhi chiusi nel segnale compaiono onde
            regolari, circa 10 al secondo.</li>
            <li><b>Sbatti le ciglia</b>: onde grandi e lente sui canali della fronte.</li>
            <li><b>Stringi i denti</b>: il segnale diventa «peloso» e «muscoli» sale.</li>
            <li><b>Canale piatto o che sbatte su e giù</b>: bottoncino che non tocca la pelle, cavo staccato o levetta
            sbagliata (con la fascia devono essere tutte su CN).</li>
            </ol>
            <p><b>Segnale grezzo</b>: togli i filtri per vedere il ronzio a 50 Hz e le derive lente.
            <b>Stessa scala</b>: utile per confrontare quanto è forte il segnale nei vari canali.</p>
            """))
            self._guide = QWidget(self, Qt.Window)
            self._guide.setWindowTitle(tr("Live EEG – how to read it", "EEG dal vivo – come si legge"))
            self._guide.setStyleSheet(STYLE)
            QVBoxLayout(self._guide).addWidget(text)
            self._guide.resize(640, 700)
        self._guide.show()
        self._guide.raise_()
        self._guide.activateWindow()

    def closeEvent(self, event):
        self._timer.stop()
        super().closeEvent(event)

    # ------------------------------------------------------------------ update
    def _update(self):
        self._tick += 1
        fs = self.stream.fs
        seconds = float(self.c_seconds.currentData())
        rate = self.stream.measured_rate()
        if self.stream.data_interrupted():
            self.l_data.setText(f"<span style='color:{config.COLOR_RED}'>" + tr(
                "<b>No data arriving</b>: is the board on and connected in Chords?",
                "<b>Non arrivano dati</b>: scheda accesa e collegata in Chords?") + "</span>")
            return
        # 2 extra seconds: the filters need some signal before, so they do not distort the start
        _, X = self.stream.latest(max(seconds, WAVE_SECONDS) + 2.0)
        if len(X) < 1.5 * fs:
            self.l_data.setText(tr("Collecting data…", "Sto raccogliendo i dati…"))
            return
        n = min(len(X), int(seconds * fs))
        t = (np.arange(n) - n) / fs
        traces, limits = {}, {}
        for c in self.channels:
            x = X[:, c]
            y = x - np.median(x) if self.c_raw.isChecked() else analysis.filtered(x, fs, 1.0, 40.0)
            y = y[-n:]
            traces[c] = y
            limit = max(float(np.percentile(np.abs(y), 99.5)) * 1.15, MIN_SCALE)
            old = self.rows[c].scale
            if old is not None and limit < old:      # the scale comes down slowly, so the plot does not jump
                limit = max(limit, old * 0.9)
            limits[c] = limit
        if self.c_same_scale.isChecked():
            common = max(limits.values())
            limits = {c: common for c in limits}
        for c, y in traces.items():
            row = self.rows[c]
            row.scale = limits[c]
            row.curve.setData(t, y)
            row.plot.setXRange(-seconds, 0, padding=0)
            row.plot.setYRange(-limits[c], limits[c], padding=0)
            row.scale_text.setText(tr("scale", "scala") + f" ±{limits[c]:.0f}")
            row.scale_text.setPos(-seconds, limits[c])

        if self._tick % 2:          # waves and traffic light every half second
            return
        now = time.monotonic()
        k = int(WAVE_SECONDS * fs)
        count = {GREEN: 0, YELLOW: 0, RED: 0}
        for c in self.channels:
            x = X[-k:, c]
            q = analysis.quality(x, fs)
            if q["stato"] in count:
                count[q["stato"]] += 1
            f, P = analysis.psd(analysis.filtered(x, fs), fs, 2.0)
            row = self.rows[c]
            if f is None:
                row.write(q)
                continue
            _, rel = analysis.band_powers(f, P)
            history = self._history[c]
            history.append((now, rel))
            while history and now - history[0][0] > MEMORY_SECONDS:
                history.popleft()
            maxima = {key: max(r[key] for _, r in history) for key, *_ in WAVES}
            row.bars.set_values(rel, maxima, reliable=q["stato"] != RED)
            row.write(q, rel["alfa"], analysis.alpha_peak(f, P))
        parts = [f"<span style='color:{state_colour(s)}'>&#9679;</span> {count[s]}" for s in (GREEN, YELLOW, RED)]
        text = tr("Channels", "Canali") + ": " + " &nbsp;".join(parts)
        if rate:
            text += " &nbsp;·&nbsp; " + tr(f"data received: {rate:.0f} per second",
                                           f"dati ricevuti: {rate:.0f} al secondo")
        self.l_data.setText(text)


def main():
    headband = "--headband" in sys.argv
    QApplication.setAttribute(Qt.AA_EnableHighDpiScaling, True)
    app = QApplication.instance() or QApplication(sys.argv)
    stream = Stream()
    if not stream.connect(timeout=6.0):
        QMessageBox.warning(None, tr("Live EEG", "EEG dal vivo"), tr(
            "I cannot find the EEG stream.\n\nIn Chords the board must be connected: press Connect and wait "
            "for «LSL stream started».",
            "Non trovo il flusso EEG.\n\nIn Chords la scheda deve essere collegata: premi Connect e aspetta "
            "«LSL stream started»."))
        return
    stream.start()
    if headband:
        def name(i):
            return f"CH{i + 1} {montages.HEADBAND_CHANNELS[i]}"
    else:
        def name(i):
            return f"CH{i + 1}"
    window = LiveEEGWindow(stream, range(6), name)
    window.show()
    code = app.exec_()
    stream.stop()
    sys.exit(code)


if __name__ == "__main__":
    main()
