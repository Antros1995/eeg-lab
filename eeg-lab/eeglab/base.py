"""Window shared by every experiment.

Same path for all of them:
  1. Instructions (what you will do, where the electrodes go, before you start)
  2. Signal check (live: a traffic light that updates while you adjust the electrodes)
  3. Experiment (everything is recorded)
  4. Results (saved in the session folder)
"""
import math
import os
import sys
import time
import traceback

import numpy as np
import pyqtgraph as pg
from PyQt5.QtCore import QEvent, Qt, QTimer
from PyQt5.QtWidgets import (QApplication, QFrame, QHBoxLayout, QLabel, QMainWindow, QMessageBox,
                             QProgressBar, QPushButton, QStackedWidget, QTextBrowser, QVBoxLayout, QWidget)

from . import analysis, config, montages, report
from .analysis import GREEN, RED, WAITING
from .lang import tr
from .session import Session
from .sounds import Sounds
from .stream import Stream
from .viewer import LiveEEGWindow
from .widgets import STYLE, HeadbandDrawing, HeadDrawing, Stimulus, TrafficLight, format_duration, state_colour


class Phase:
    """A timed step of the experiment (e.g. '30 s with eyes closed').

    `name` ends up in the events ("inizio_<name>", "fine_<name>"), so it is part of the data format.
    """

    def __init__(self, name, duration, text, subtext="", sound=None, centre="cross", details=""):
        self.name = name
        self.duration = duration
        self.text = text
        self.subtext = subtext
        self.sound = sound
        self.centre = centre      # "cross", "blank" or a widget
        self.details = details


def button(text, primary=False, action=None):
    b = QPushButton(text)
    if primary:
        b.setObjectName("primary")
    if action is not None:
        b.clicked.connect(action)
    b.setCursor(Qt.PointingHandCursor)
    return b


class ExperimentWindow(QMainWindow):
    # To be redefined in every app
    KIND = "esperimento"         # experiment type in the data (folder name, info.json)
    TITLE = tr("Experiment", "Esperimento")
    SUBTITLE = ""
    MONTAGE = montages.NECK
    CHANNELS = [0]               # indices of the channels used (0 = CH1 = A0)
    EEG_REQUIRED = True
    INITIAL_CHECK = True         # False only for the "Signal check" app

    def __init__(self):
        super().__init__()
        self.setWindowTitle(f"EEG Lab – {self.TITLE}")
        self.resize(1180, 800)
        self.setStyleSheet(STYLE)
        self.stream = Stream()
        self.with_eeg = False
        self.sounds = Sounds()
        self.session = None
        self.check = None
        self.parameters = {}
        self.running = False
        self.finished = False
        self._phases = []
        self._phase_index = -1
        self._t_phase = 0.0
        self._t_phases_start = 0.0
        self._total_duration = 0.0
        self._on_phases_end = None
        self._data_interrupted = False
        self._last_click = 0.0
        self._green_since = None
        self._viewer = None          # "Live EEG" window, if open

        self.pages = QStackedWidget()
        self.setCentralWidget(self.pages)
        self._build_instructions_page()
        self._build_check_page()
        self._build_run_page()
        self._build_results_page()
        self.pages.setCurrentWidget(self.p_instructions)

        self._phase_timer = QTimer(self)
        self._phase_timer.setTimerType(Qt.PreciseTimer)
        self._phase_timer.timeout.connect(self._update_phases)
        self._status_timer = QTimer(self)
        self._status_timer.timeout.connect(self._update_data_status)
        self._status_timer.start(500)
        self._check_timer = QTimer(self)
        self._check_timer.timeout.connect(self._update_check)
        QApplication.instance().installEventFilter(self)

    # ================================================================== to be redefined
    def instructions_html(self):
        """Explanation of the experiment (HTML)."""
        return ""

    def build_options(self, layout):
        """Adds the choices (duration, etc.) below the instructions. Returns True if it adds any."""
        return False

    def read_options(self):
        """Reads the choices and puts them in self.parameters."""

    def can_start(self):
        return True

    def run(self):
        """Starts the actual experiment (the recording is already running)."""

    def stop_experiment(self):
        """Stops the app's own timers and stimuli."""

    def key(self, event):
        """Key pressed during the experiment. Returns True if used."""
        return False

    def click(self):
        """Mouse click during the experiment."""

    def analyse(self, completed):
        """Returns a dict: html, results (dict), images [(path, caption)], summary (for the index),
        and optionally make_report(session) -> HTML of an interactive report."""
        return {"html": tr("<p>Data saved.</p>", "<p>Dati salvati.</p>"), "results": {}, "images": [], "summary": ""}

    # ================================================================== page 1: instructions
    def _build_instructions_page(self):
        p = QWidget()
        v = QVBoxLayout(p)
        v.setContentsMargins(28, 22, 28, 22)
        title = QLabel(self.TITLE)
        title.setObjectName("title")
        v.addWidget(title)
        if self.SUBTITLE:
            sub = QLabel(self.SUBTITLE)
            sub.setObjectName("subtitle")
            sub.setWordWrap(True)
            v.addWidget(sub)
        body = QHBoxLayout()
        self.instructions_text = QTextBrowser()
        self.instructions_text.setOpenExternalLinks(True)
        self.instructions_text.setHtml(self._full_instructions_html())
        body.addWidget(self.instructions_text, 3)
        column = QVBoxLayout()
        label = QLabel(tr("Electrodes", "Elettrodi") + f": {self.MONTAGE['name']}"
                       + ("" if self.EEG_REQUIRED else tr(" (optional)", " (facoltativi)")))
        label.setAlignment(Qt.AlignCenter)
        label.setObjectName("medium")
        column.addWidget(label)
        drawing = HeadbandDrawing() if self.MONTAGE.get("view") == "top" else HeadDrawing(self.MONTAGE)
        column.addWidget(drawing, 1)
        body.addLayout(column, 2)
        v.addLayout(body, 1)

        self.options_panel = QFrame()
        self.options_panel.setObjectName("panel")
        lo = QHBoxLayout(self.options_panel)
        lo.setContentsMargins(14, 10, 14, 10)
        if not self.build_options(lo):
            self.options_panel.hide()
        v.addWidget(self.options_panel)

        row = QHBoxLayout()
        row.addWidget(button(tr("Close", "Chiudi"), action=self.close))
        row.addStretch(1)
        row.addWidget(button(tr("Watch the live EEG", "Guarda l'EEG dal vivo"), action=self.open_live_eeg))
        self.b_start = button(tr("Start  ▶", "Inizia  ▶"), primary=True, action=self._start)
        row.addWidget(self.b_start)
        v.addLayout(row)
        self.pages.addWidget(p)
        self.p_instructions = p
        self.update_start_button()

    def update_start_button(self):
        self.b_start.setEnabled(bool(self.can_start()))

    def _full_instructions_html(self):
        m = self.MONTAGE
        optional = "" if self.EEG_REQUIRED else tr(
            "<p><i>The electrodes are optional: without them, the test only measures your times and errors.</i></p>",
            "<p><i>Gli elettrodi sono facoltativi: senza, il test misura solo i tuoi tempi e gli errori.</i></p>")
        return tr(f"""
        {self.instructions_html()}
        <h3>Where the electrodes go – {m['name']}</h3>
        {optional}
        {self.montage_html()}
        <h3>Before you start</h3>
        {montages.BEFORE_YOU_START}
        <p><b>Want to check calmly?</b> The <b>Watch the live EEG</b> button below shows the signal of every
        channel and its waves (delta, theta, alpha, beta) while you move, close your eyes or blink.
        It records nothing: when you are happy, close that window and press <b>Start</b>.</p>
        <h3>Your data</h3>
        <p>Everything is saved in <b>{config.DATA_DIR}</b>, in a folder with the date, time and test name:
        raw data of every channel, events with their times, settings, results, charts and a report to open in the browser.
        If you stop halfway, what was recorded until then stays saved.</p>
        """, f"""
        {self.instructions_html()}
        <h3>Dove mettere gli elettrodi – {m['name']}</h3>
        {optional}
        {self.montage_html()}
        <h3>Prima di iniziare</h3>
        {montages.BEFORE_YOU_START}
        <p><b>Vuoi controllare con calma?</b> Il pulsante <b>Guarda l'EEG dal vivo</b> qui sotto mostra il segnale
        di ogni canale e le sue onde (delta, theta, alfa, beta) mentre ti muovi, chiudi gli occhi o sbatti le ciglia.
        Non registra niente: quando sei soddisfatto chiudi quella finestra e premi <b>Inizia</b>.</p>
        <h3>I tuoi dati</h3>
        <p>Tutto viene salvato in <b>{config.DATA_DIR}</b>, in una cartella con data, ora e nome del test:
        dati grezzi di tutti i canali, eventi con i tempi, impostazioni, risultati, grafici e un report da aprire con il browser.
        Se interrompi a metà, quello registrato fino a quel momento resta salvato.</p>
        """)

    def montage_html(self):
        """Explanation of where the electrodes go (apps with special montages redefine it)."""
        m = self.MONTAGE
        return tr(f"""
        <p>{m['description']} Always use the same three cables of channel 1:</p>
        {montages.table_html(m)}
        <p style='color:#b8c0d0'>Board switches: leave them as in the first alpha test (the black A0N cable is the negative).</p>
        """, f"""
        <p>{m['description']} Usa sempre gli stessi tre cavi del canale 1:</p>
        {montages.table_html(m)}
        <p style='color:#b8c0d0'>Interruttori della scheda: lasciali come nel primo test alfa (il cavo nero A0N fa da negativo).</p>
        """)

    def channel_name(self, index):
        """Name of a channel in the messages (index 0 = CH1)."""
        return tr("Channel", "Canale") + f" {index + 1}"

    def check_state(self, channels):
        """Overall state of the initial check: usually the worst of the channels used."""
        return analysis.worst([q["stato"] for q in channels])

    def open_live_eeg(self):
        """Opens the "Live EEG" window (every channel of the app, signal and waves). Records nothing."""
        if self._viewer_open():
            self._viewer.raise_()
            self._viewer.activateWindow()
            return
        QApplication.setOverrideCursor(Qt.WaitCursor)
        try:
            found = self.stream.connect(timeout=4.0)
        finally:
            QApplication.restoreOverrideCursor()
        if not found:
            QMessageBox.warning(self, tr("Live EEG", "EEG dal vivo"), tr(
                "I cannot find the EEG stream.\n\nIn Chords the board must be connected: press "
                "Connect, choose the board and wait for «LSL stream started». Then try again.",
                "Non trovo il flusso EEG.\n\nIn Chords la scheda deve essere collegata: premi "
                "Connect, scegli la scheda e aspetta che compaia «LSL stream started». Poi riprova."))
            return
        self.stream.start()
        self._viewer = LiveEEGWindow(self.stream, self.CHANNELS, self.channel_name, parent=self)
        self._viewer.show()

    def _viewer_open(self):
        return self._viewer is not None and self._viewer.isVisible()

    def _close_viewer(self):
        if self._viewer is not None:
            self._viewer.close()
            self._viewer = None

    def _start(self):
        self.read_options()
        self.pages.setCurrentWidget(self.p_check)
        self._start_check()

    # ================================================================== page 2: check (live)
    WINDOW_SECONDS = 4.0              # the traffic light rates the last 4 seconds of signal
    WARMUP_SECONDS = 2.5              # first rating after 2.5 seconds
    GREEN_SECONDS_TO_START = 4.0      # steady green for 4 seconds = it starts by itself

    def _build_check_page(self):
        p = QWidget()
        v = QVBoxLayout(p)
        v.setContentsMargins(40, 24, 40, 24)
        t = QLabel(tr("Signal check (live)", "Controllo del segnale (dal vivo)"))
        t.setObjectName("title")
        v.addWidget(t)
        self.c_status = QLabel("")
        self.c_status.setObjectName("medium")
        self.c_status.setWordWrap(True)
        v.addWidget(self.c_status)
        self.c_bar = QProgressBar()
        self.c_bar.setTextVisible(False)
        v.addWidget(self.c_bar)
        box = QFrame()
        box.setObjectName("panel")
        h = QHBoxLayout(box)
        h.setContentsMargins(20, 14, 20, 14)
        self.c_light = TrafficLight(56)
        h.addWidget(self.c_light)
        self.c_details = QLabel("")
        self.c_details.setWordWrap(True)
        self.c_details.setTextFormat(Qt.RichText)
        h.addWidget(self.c_details, 1)
        v.addWidget(box)
        pg.setConfigOptions(antialias=True)
        self.c_plot = pg.PlotWidget(background=config.COLOR_PANEL,
                                    title=tr("Your live signal (last 4 seconds, filtered 1-40 Hz)",
                                             "Il tuo segnale dal vivo (ultimi 4 secondi, filtrato 1-40 Hz)"))
        self.c_plot.setLabel("bottom", tr("seconds", "secondi"))
        self.c_plot.setMouseEnabled(x=False, y=False)
        self.c_plot.setMinimumHeight(170)
        self.c_curve = self.c_plot.plot(pen=pg.mkPen(config.COLOR_ACCENT, width=1.3))
        v.addWidget(self.c_plot, 1)
        tips = QLabel(tr(
            "The traffic light updates by itself every half second: adjust the electrodes calmly. After touching an "
            "electrode or a cable wait 5-10 seconds, because the signal takes a while to settle. A good signal is "
            "an irregular, quiet wave, without big jumps and without flat stretches.",
            "Il semaforo si aggiorna da solo ogni mezzo secondo: sistema gli elettrodi con calma. Dopo aver toccato un "
            "elettrodo o un cavo aspetta 5-10 secondi, perché il segnale ci mette un po' a calmarsi. Un buon segnale è "
            "un'onda irregolare e tranquilla, senza grandi salti e senza tratti piatti."))
        tips.setObjectName("subtitle")
        tips.setWordWrap(True)
        v.addWidget(tips)
        row = QHBoxLayout()
        row.addWidget(button(tr("◀ Back", "◀ Indietro"), action=self._back_to_instructions))
        row.addWidget(button(tr("Watch the live EEG", "Guarda l'EEG dal vivo"), action=self.open_live_eeg))
        row.addStretch(1)
        self.c_without_eeg = button(tr("Continue without EEG", "Continua senza EEG"),
                                    action=lambda: self._after_check(without_eeg=True))
        row.addWidget(self.c_without_eeg)
        self.c_retry = button(tr("Retry", "Riprova"), action=self._start_check)
        row.addWidget(self.c_retry)
        self.c_continue = button(tr("Continue ▶", "Continua ▶"), primary=True,
                                 action=lambda: self._after_check(without_eeg=False))
        row.addWidget(self.c_continue)
        v.addLayout(row)
        self.pages.addWidget(p)
        self.p_check = p

    def _back_to_instructions(self):
        self._check_timer.stop()
        self.pages.setCurrentWidget(self.p_instructions)

    def _start_check(self):
        self._check_timer.stop()
        self.check = None
        self._green_since = None
        self.c_continue.setEnabled(False)
        self.c_continue.setText(tr("Continue ▶", "Continua ▶"))
        self.c_retry.hide()
        self.c_without_eeg.setVisible(not self.EEG_REQUIRED)
        self.c_light.set_state(WAITING)
        self.c_details.setText("")
        self.c_bar.setValue(0)
        self.c_curve.setData([], [])
        self.c_status.setText(tr("Looking for the Chords EEG stream…", "Cerco il flusso EEG di Chords…"))
        QTimer.singleShot(60, self._connect_and_measure)

    def _connect_and_measure(self):
        if not self.stream.connect(timeout=4.0):
            self.c_light.set_state(RED)
            self.c_status.setText(tr("I cannot find the EEG stream.", "Non trovo il flusso EEG."))
            self.c_details.setText(tr(
                "In Chords the board must be connected: press <b>Connect</b>, choose the board and wait for "
                "<i>LSL stream started</i>. Then press <b>Retry</b>.",
                "In Chords la scheda deve essere collegata: premi <b>Connect</b>, scegli la scheda e aspetta che "
                "compaia <i>LSL stream started</i>. Poi premi <b>Riprova</b>."))
            self.c_retry.show()
            return
        self.stream.start()
        if not self.INITIAL_CHECK:
            self._after_check(without_eeg=False)
            return
        self._t_check = time.monotonic()
        self.c_status.setText(tr("Keep still and relaxed: I am measuring the signal…",
                                 "Stai fermo e rilassato: sto misurando il segnale…"))
        self._check_timer.start(500)

    def _update_check(self):
        now = time.monotonic()
        elapsed = now - self._t_check
        if elapsed < self.WARMUP_SECONDS:
            self.c_bar.setValue(int(100 * elapsed / self.WARMUP_SECONDS))
            return
        if self.stream.data_interrupted():
            self._green_since = None
            self.check = None
            self.c_light.set_state(RED)
            self.c_status.setText(tr("The stream is there, but no data arrives: check that the board is on and "
                                     "connected in Chords.",
                                     "Il flusso c'è, ma non arrivano dati: controlla che la scheda sia accesa e "
                                     "collegata in Chords."))
            self.c_details.setText("")
            self.c_continue.setEnabled(False)
            return
        fs = self.stream.fs
        _, X = self.stream.latest(self.WINDOW_SECONDS)
        channels = []
        for c in self.CHANNELS:
            q = analysis.quality(X[:, c], fs)
            q["canale"] = c + 1
            channels.append(q)
        state = self.check_state(channels)
        rate = self.stream.measured_rate()
        # saved in info.json as "controllo_iniziale" (keys are part of the data format)
        self.check = {"stato": state, "canali": channels, "freq_misurata": rate,
                      "secondi_misurati": self.WINDOW_SECONDS, "secondi_di_controllo": round(elapsed, 1)}
        self.c_light.set_state(state)
        rows = []
        compact = len(channels) > 2          # with many channels: one line each
        dim = config.COLOR_TEXT_DIM
        for q in channels:
            name = self.channel_name(q["canale"] - 1)
            if compact:
                rows.append(
                    f"<p style='margin:2px 0'><span style='color:{state_colour(q['stato'])}; font-size:17px'>&#9679;</span> "
                    f"<b>{name}</b>: {q['motivo']} <span style='color:{dim}'>· {tr('hum', 'ronzio')} "
                    f"{q.get('rapporto_50hz', '–')} · {tr('muscles', 'muscoli')} {q.get('rapporto_muscoli', '–')}</span></p>")
                continue
            rows.append(
                f"<p style='font-size:18px'><span style='color:{state_colour(q['stato'])}'>&#9679;</span> "
                f"<b>{name}: {q['motivo']}</b></p>"
                + (f"<p>{q['consiglio']}</p>" if q.get("consiglio") else "")
                + f"<p style='color:{dim}'>{tr('50 Hz hum', 'Ronzio 50 Hz')}: {q.get('rapporto_50hz', '–')} "
                  f"({tr('good below', 'bene sotto')} {config.HUM_YELLOW}) · {tr('Muscles', 'Muscoli')}: "
                  f"{q.get('rapporto_muscoli', '–')} ({tr('good below', 'bene sotto')} {config.MUSCLE_YELLOW}) · "
                  f"{tr('EEG amplitude', 'Ampiezza EEG')}: {q.get('ampiezza_eeg', '–')}</p>")
        if rate:
            loss = max(0.0, 1 - rate / config.NOMINAL_RATE) * 100
            rows.append(f"<p style='color:{dim}'>" + tr(
                f"Data received: {rate:.0f} per second (expected {config.NOMINAL_RATE}, about {loss:.1f}% lost)",
                f"Dati ricevuti: {rate:.0f} al secondo (attesi {config.NOMINAL_RATE}, persi circa {loss:.1f}%)")
                + "</p>")
        self.c_details.setText("".join(rows))
        c = self.CHANNELS[0]
        if len(X) > 3 * fs:
            y = analysis.filtered(X[:, c], fs, 1.0, 40.0)
            self.c_curve.setData(np.arange(len(y)) / fs - len(y) / fs, y)
        self.c_continue.setEnabled(True)
        if state == GREEN and self._viewer_open():
            # while you watch the live EEG it does not start by itself: you decide when
            self._green_since = None
            self.c_bar.setValue(0)
            self.c_status.setText(tr("Good signal. While the «Live EEG» window is open I do not start by myself: "
                                     "press Continue when you are ready.",
                                     "Segnale buono. Finché la finestra «EEG dal vivo» è aperta non parto da solo: "
                                     "premi Continua quando sei pronto."))
            self.c_continue.setText(tr("Continue ▶", "Continua ▶"))
        elif state == GREEN:
            if self._green_since is None:
                self._green_since = now
            left = self.GREEN_SECONDS_TO_START - (now - self._green_since)
            if left <= 0:
                self.c_status.setText(tr("Good, steady signal: starting!", "Segnale buono e stabile: si parte!"))
                self._after_check(without_eeg=False)
                return
            self.c_bar.setValue(int(100 * (1 - left / self.GREEN_SECONDS_TO_START)))
            n = math.ceil(left)
            self.c_status.setText(tr(
                f"Good signal! If it stays green it starts by itself in {n} {'second' if n == 1 else 'seconds'}.",
                f"Segnale buono! Se resta verde si parte da solo tra {n} {'secondo' if n == 1 else 'secondi'}."))
            self.c_continue.setText(tr("Continue ▶", "Continua ▶"))
        else:
            self._green_since = None
            self.c_bar.setValue(0)
            if state == RED:
                self.c_status.setText(tr("Signal not good: adjust the electrodes following the advice below. "
                                         "The traffic light updates by itself.",
                                         "Segnale non buono: sistema gli elettrodi seguendo il consiglio qui sotto. "
                                         "Il semaforo si aggiorna da solo."))
                self.c_continue.setText(tr("Continue anyway ▶", "Continua comunque ▶"))
            else:
                self.c_status.setText(tr("The signal is usable: press Continue, or try to improve it "
                                         "(if it turns green and stays green, it starts by itself).",
                                         "Il segnale si può usare: premi Continua, oppure prova a migliorarlo "
                                         "(se diventa verde e resta verde, si parte da solo)."))
                self.c_continue.setText(tr("Continue ▶", "Continua ▶"))

    def _after_check(self, without_eeg=False):
        self._check_timer.stop()
        self._close_viewer()
        self.with_eeg = not without_eeg and self.stream.inlet is not None
        self.session = Session(self.KIND, self.TITLE, montages.for_json(self.MONTAGE), self.CHANNELS,
                               stream=self.stream if self.with_eeg else None, parameters=self.parameters)
        self.session.info["controllo_iniziale"] = self.check if self.with_eeg else None
        self.session.save_info()
        self.session.start()
        self.running = True
        self.pages.setCurrentWidget(self.p_run)
        self.r_title.setText(self.TITLE)
        self.run()

    # ================================================================== page 3: running
    def _build_run_page(self):
        p = QWidget()
        v = QVBoxLayout(p)
        v.setContentsMargins(24, 16, 24, 16)
        top = QHBoxLayout()
        self.r_title = QLabel("")
        self.r_title.setObjectName("subtitle")
        top.addWidget(self.r_title)
        top.addStretch(1)
        self.r_data = QLabel("")
        self.r_data.setTextFormat(Qt.RichText)
        top.addWidget(self.r_data)
        v.addLayout(top)
        v.addStretch(1)
        self.r_text = QLabel("")
        self.r_text.setObjectName("big")
        self.r_text.setAlignment(Qt.AlignCenter)
        self.r_text.setWordWrap(True)
        v.addWidget(self.r_text)
        self.r_subtext = QLabel("")
        self.r_subtext.setObjectName("medium")
        self.r_subtext.setAlignment(Qt.AlignCenter)
        self.r_subtext.setWordWrap(True)
        v.addWidget(self.r_subtext)
        self.r_centre = QStackedWidget()
        self.stimulus = Stimulus()
        self.r_centre.addWidget(self.stimulus)
        v.addWidget(self.r_centre, 3)
        self.r_countdown = QLabel("")
        self.r_countdown.setObjectName("count")
        self.r_countdown.setAlignment(Qt.AlignCenter)
        v.addWidget(self.r_countdown)
        v.addStretch(1)
        bottom = QHBoxLayout()
        self.r_bar = QProgressBar()
        self.r_bar.setTextVisible(False)
        bottom.addWidget(self.r_bar, 1)
        self.r_stop = button(tr("Stop (Esc)", "Interrompi (Esc)"), action=self.ask_stop)
        self.r_stop.setFocusPolicy(Qt.NoFocus)
        bottom.addWidget(self.r_stop)
        v.addLayout(bottom)
        self.pages.addWidget(p)
        self.p_run = p

    def add_centre(self, widget):
        self.r_centre.addWidget(widget)

    def display(self, text, subtext="", centre="cross"):
        self.r_text.setText(text)
        self.r_subtext.setText(subtext)
        if centre == "cross":
            self.r_centre.setCurrentWidget(self.stimulus)
            self.stimulus.cross()
        elif centre == "blank" or centre is None:
            self.r_centre.setCurrentWidget(self.stimulus)
            self.stimulus.blank()
        else:
            self.r_centre.setCurrentWidget(centre)

    def _update_data_status(self):
        dim = config.COLOR_TEXT_DIM
        if not self.running or not self.with_eeg:
            self.r_data.setText("" if self.with_eeg or not self.running else
                                f"<span style='color:{dim}'>{tr('without EEG', 'senza EEG')}</span>")
            return
        if self.stream.last_arrival is None:     # just started: the first data has not arrived yet
            self.r_data.setText(f"<span style='color:{dim}'>{tr('waiting for data…', 'in attesa dei dati…')}</span>")
            return
        if self.stream.data_interrupted():
            self.r_data.setText(f"<span style='color:{config.COLOR_RED}; font-size:17px'>&#9679; " + tr(
                "Data interrupted! Check the board and Chords", "Dati interrotti! Controlla la scheda e Chords")
                + "</span>")
            if not self._data_interrupted:
                self._data_interrupted = True
                self.session.event("dati_interrotti")
        else:
            rate = self.stream.measured_rate()
            text = f" ({rate:.0f}/s)" if rate else ""
            self.r_data.setText(f"<span style='color:{config.COLOR_GREEN}'>&#9679;</span> "
                                f"<span style='color:{dim}'>{tr('recording', 'registrazione in corso')}{text}</span>")
            if self._data_interrupted:
                self._data_interrupted = False
                self.session.event("dati_ripresi")

    # ------------------------------------------------------------------ timed phases
    def run_phases(self, phases, on_end):
        self._phases = phases
        self._phase_index = -1
        self._on_phases_end = on_end
        self._total_duration = sum(f.duration for f in phases) * config.DURATION_SCALE
        self._t_phases_start = time.monotonic()
        self._next_phase()
        self._phase_timer.start(50)

    def current_phase(self):
        if 0 <= self._phase_index < len(self._phases):
            return self._phases[self._phase_index]
        return None

    def _next_phase(self):
        self._phase_index += 1
        if self._phase_index >= len(self._phases):
            self._phase_timer.stop()
            self.r_countdown.setText("")
            self.r_bar.setValue(100)
            if self._on_phases_end:
                self._on_phases_end()
            return
        phase = self._phases[self._phase_index]
        self._t_phase = time.monotonic()
        self.display(phase.text, phase.subtext, phase.centre)
        if phase.sound:
            self.sounds.play(phase.sound)
        self.session.event(f"inizio_{phase.name}", phase.details)
        self.phase_started(phase)

    def phase_started(self, phase):
        """Called when a phase starts (apps can use it)."""

    def _update_phases(self):
        phase = self.current_phase()
        if phase is None:
            return
        elapsed = time.monotonic() - self._t_phase
        duration = phase.duration * config.DURATION_SCALE
        self.r_countdown.setText(format_duration(duration - elapsed))
        if self._total_duration > 0:
            self.r_bar.setValue(int(100 * min(1.0, (time.monotonic() - self._t_phases_start) / self._total_duration)))
        if elapsed >= duration:
            self.session.event(f"fine_{phase.name}")
            self._next_phase()

    # ------------------------------------------------------------------ keys and mouse
    def eventFilter(self, obj, event):
        if (getattr(self, "running", False) and self.pages.currentWidget() is self.p_run
                and QApplication.activeModalWidget() is None):
            if event.type() == QEvent.KeyPress and not event.isAutoRepeat():
                if event.key() == Qt.Key_Escape:
                    self.ask_stop()
                    return True
                if self.key(event):
                    return True
            elif event.type() == QEvent.MouseButtonPress and not isinstance(obj, QPushButton):
                now = time.monotonic()
                if now - self._last_click > 0.2:     # the same click reaches several widgets: count it once
                    self._last_click = now
                    self.click()
        return super().eventFilter(obj, event)

    # ================================================================== end and results
    def ask_stop(self):
        if not self.running:
            return
        answer = QMessageBox.question(
            self, tr("Stop?", "Interrompere?"),
            tr("Do you want to stop the experiment?\nThe data recorded so far stays saved.",
               "Vuoi interrompere l'esperimento?\nI dati registrati fino a ora restano salvati."),
            QMessageBox.Yes | QMessageBox.No, QMessageBox.No)
        if answer == QMessageBox.Yes and self.running:
            self.finish(completed=False)

    def finish(self, completed=True):
        if self.finished or self.session is None:
            return
        self.finished = True
        self.running = False
        self._phase_timer.stop()
        try:
            self.stop_experiment()
        except Exception:
            traceback.print_exc()
        self.sounds.stop_loop()
        self.session.event("fine_sessione" if completed else "sessione_interrotta")
        if completed:
            self.sounds.play("bell")
        self.display(tr("Analysing…", "Analisi in corso…"),
                     tr("Saving the data and preparing the results", "Salvo i dati e preparo i risultati"), "blank")
        self.r_countdown.setText("")
        QApplication.processEvents()
        self.session.stop_recording()     # the data for the analysis ends here
        outcome = {"html": "", "results": {}, "images": [], "summary": ""}
        try:
            outcome.update(self.analyse(completed) or {})
        except Exception:
            detail = traceback.format_exc()
            print(detail)
            outcome["html"] = tr(
                "<h2>The analysis failed</h2><p>The raw data and the events are saved anyway. "
                "This is the error (useful to fix it):</p>",
                "<h2>L'analisi non è riuscita</h2><p>I dati grezzi e gli eventi sono comunque salvati. "
                "Questo è l'errore (utile per correggerlo):</p>") + f"<pre style='font-size:12px'>{detail}</pre>"
            outcome["summary"] = tr("analysis failed", "analisi non riuscita")
        if not completed:
            outcome["html"] = tr("<p style='color:#f1c40f'><b>Session stopped before the end:</b> "
                                 "the results are partial.</p>",
                                 "<p style='color:#f1c40f'><b>Sessione interrotta prima della fine:</b> "
                                 "i risultati sono parziali.</p>") + outcome["html"]
        self.session.close(completed, outcome["results"], outcome["summary"])
        write_report(self.session, outcome)
        self.stream.stop()
        self.res_text.setHtml(report.qt_html(outcome["html"], outcome["images"]))
        self.res_folder.setText(tr("Data saved in", "Dati salvati in") + f": {self.session.folder}")
        self.pages.setCurrentWidget(self.p_results)

    def _build_results_page(self):
        p = QWidget()
        v = QVBoxLayout(p)
        v.setContentsMargins(28, 22, 28, 22)
        t = QLabel(tr("Results", "Risultati"))
        t.setObjectName("title")
        v.addWidget(t)
        self.res_text = QTextBrowser()
        v.addWidget(self.res_text, 1)
        self.res_folder = QLabel("")
        self.res_folder.setObjectName("subtitle")
        self.res_folder.setTextInteractionFlags(Qt.TextSelectableByMouse)
        v.addWidget(self.res_folder)
        row = QHBoxLayout()
        row.addWidget(button(tr("Open the report in the browser", "Apri il report nel browser"), primary=True,
                             action=self._open_report))
        row.addWidget(button(tr("Open the data folder", "Apri la cartella dei dati"), action=self._open_folder))
        row.addStretch(1)
        row.addWidget(button(tr("Close", "Chiudi"), action=self.close))
        v.addLayout(row)
        self.pages.addWidget(p)
        self.p_results = p

    def _open_report(self):
        if self.session:
            _open(self.session.folder / "report.html")

    def _open_folder(self):
        if self.session:
            _open(self.session.folder)

    def closeEvent(self, event):
        if self.running:
            answer = QMessageBox.question(
                self, tr("Close?", "Chiudere?"),
                tr("The experiment is running. Do you want to stop it and close?\n"
                   "The data recorded so far stays saved.",
                   "L'esperimento è in corso. Vuoi fermarlo e chiudere?\n"
                   "I dati registrati fino a ora restano salvati."),
                QMessageBox.Yes | QMessageBox.No, QMessageBox.No)
            if answer != QMessageBox.Yes:
                event.ignore()
                return
            self.finish(completed=False)
        self._status_timer.stop()
        self._phase_timer.stop()
        self._close_viewer()
        self.stream.stop()
        self.sounds.close()
        QApplication.instance().removeEventFilter(self)
        event.accept()

    # ================================================================== helpers for the apps
    def signal(self, channel=None):
        """Recorded data of the main channel: (times, values)."""
        T, X = self.session.data()
        c = self.CHANNELS[0] if channel is None else channel
        if X.ndim != 2 or X.shape[1] <= c:
            return T, np.zeros(len(T))
        return T, X[:, c]

    def phase_times(self, name):
        """Start and end (LSL time) of every phase with that name."""
        starts = [t for t, n, _ in self.session.events if n == f"inizio_{name}"]
        ends = [t for t, n, _ in self.session.events if n == f"fine_{name}"]
        pairs = []
        for t0 in starts:
            later = [t for t in ends if t > t0]
            pairs.append((t0, later[0] if later else None))
        return pairs


def write_report(session, outcome):
    """report.html: interactive if the app provides one ('make_report'), otherwise the simple one."""
    make = outcome.get("make_report")
    if make is not None:
        try:
            (session.folder / "report.html").write_text(make(session), encoding="utf-8")
            return True
        except Exception:
            traceback.print_exc()      # if something goes wrong, fall back to the simple report
    report.write(session, outcome["html"], outcome["images"])
    return False


def _open(path):
    try:
        os.startfile(str(path))   # Windows
    except AttributeError:
        import subprocess
        subprocess.Popen(["xdg-open", str(path)])


def run_app(cls):
    """Entry point of every app."""
    QApplication.setAttribute(Qt.AA_EnableHighDpiScaling, True)
    QApplication.setAttribute(Qt.AA_UseHighDpiPixmaps, True)
    app = QApplication.instance() or QApplication(sys.argv)
    window = cls()
    window.show()
    window.raise_()
    window.activateWindow()
    sys.exit(app.exec_())
