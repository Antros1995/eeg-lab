"""Interface pieces reused by every app."""
import math

from PyQt5.QtCore import QPointF, QRectF, Qt
from PyQt5.QtGui import QColor, QFont, QPainter, QPen, QRadialGradient, QBrush
from PyQt5.QtWidgets import QWidget

from . import config
from .analysis import GREEN, RED, WAITING, YELLOW
from .lang import tr
from .montages import POINTS

STYLE = f"""
QWidget {{ background: {config.COLOR_BACKGROUND}; color: {config.COLOR_TEXT}; font-size: 15px; }}
QFrame#panel QLabel, QFrame#panel QCheckBox, QFrame#panel QWidget#container {{ background: transparent; }}
QLabel#title {{ font-size: 28px; font-weight: 600; }}
QLabel#subtitle {{ font-size: 16px; color: {config.COLOR_TEXT_DIM}; }}
QLabel#big {{ font-size: 40px; font-weight: 600; }}
QLabel#medium {{ font-size: 20px; color: {config.COLOR_TEXT_DIM}; }}
QLabel#count {{ font-size: 22px; color: {config.COLOR_TEXT_DIM}; }}
QTextBrowser {{ background: {config.COLOR_PANEL}; border: none; border-radius: 10px; padding: 12px; font-size: 15px; }}
QPushButton {{ background: {config.COLOR_PANEL}; border: 1px solid #3a4256; border-radius: 8px; padding: 10px 18px; font-size: 15px; }}
QPushButton:hover {{ background: #2f3647; }}
QPushButton:disabled {{ color: #5d6578; border-color: #2c3242; }}
QPushButton#primary {{ background: {config.COLOR_ACCENT}; border: none; color: white; font-weight: 600; }}
QPushButton#primary:hover {{ background: #5a7af0; }}
QPushButton#primary:disabled {{ background: #3a4466; color: #8f98b0; }}
QProgressBar {{ background: {config.COLOR_PANEL}; border: none; border-radius: 6px; height: 12px; text-align: center; }}
QProgressBar::chunk {{ background: {config.COLOR_ACCENT}; border-radius: 6px; }}
QComboBox, QSpinBox, QDoubleSpinBox, QLineEdit {{ background: {config.COLOR_PANEL}; border: 1px solid #3a4256; border-radius: 6px; padding: 5px 8px; }}
QCheckBox {{ spacing: 8px; }}
QFrame#panel {{ background: {config.COLOR_PANEL}; border-radius: 10px; }}
"""

STATE_COLOURS = {
    GREEN: config.COLOR_GREEN,
    YELLOW: config.COLOR_YELLOW,
    RED: config.COLOR_RED,
    WAITING: config.COLOR_GREY,
}


class HeadDrawing(QWidget):
    """Head seen from behind, with the points where the electrodes go."""

    def __init__(self, montage, parent=None):
        super().__init__(parent)
        self.montage = montage
        self.setMinimumSize(340, 400)

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        s = min(w * 0.60, (h - 70) * 0.95)
        ox, oy = (w - s) / 2, 34

        def P(x, y):
            return QPointF(ox + x * s, oy + y * s)

        p.setPen(QColor(config.COLOR_TEXT_DIM))
        f = QFont()
        f.setPointSize(10)
        p.setFont(f)
        p.drawText(QRectF(0, 4, w, 24), Qt.AlignHCenter, tr("Head seen from BEHIND", "Testa vista da DIETRO"))

        skin, hair, outline = QColor("#e3b79c"), QColor("#4b3628"), QPen(QColor("#20242e"), 2)
        p.setPen(outline)
        p.setBrush(skin)
        p.drawRect(QRectF(P(0.37, 0.60), P(0.63, 1.0)))          # neck
        p.drawEllipse(QRectF(P(0.155, 0.40), P(0.245, 0.60)))     # left ear
        p.drawEllipse(QRectF(P(0.755, 0.40), P(0.845, 0.60)))     # right ear
        p.setBrush(hair)
        p.drawEllipse(QRectF(P(0.20, 0.02), P(0.80, 0.78)))       # head (hair)

        p.setPen(QColor(config.COLOR_TEXT_DIM))
        p.drawText(QRectF(ox - 40, oy + s * 1.0, s * 0.5, 24), Qt.AlignLeft, tr("◀ LEFT", "◀ SINISTRA"))
        p.drawText(QRectF(ox + s * 0.5 + 40, oy + s * 1.0, s * 0.5, 24), Qt.AlignRight, tr("RIGHT ▶", "DESTRA ▶"))

        f.setPointSize(11)
        f.setBold(True)
        p.setFont(f)
        for e in self.montage["electrodes"]:
            x, y = POINTS[e["point"]]["xy"]
            centre = P(x, y)
            # label
            if e["point"] == "mastoid_left":
                text_rect, align = QRectF(centre.x() - 160, centre.y() - 14, 140, 64), Qt.AlignRight
            elif e["point"] == "mastoid_right":
                text_rect, align = QRectF(centre.x() + 20, centre.y() - 14, 140, 64), Qt.AlignLeft
            elif e["point"] == "vertex":
                text_rect, align = QRectF(centre.x() + 18, centre.y() - 14, 150, 64), Qt.AlignLeft
            else:
                text_rect, align = QRectF(centre.x() + 18, centre.y() - 10, 150, 64), Qt.AlignLeft
            p.setPen(QColor(config.COLOR_TEXT))
            p.drawText(text_rect, align, f"{e['colour'].capitalize()}\n{e['pin']}")
            p.setPen(QPen(QColor("white"), 3))
            p.setBrush(QColor(e["hex"]))
            p.drawEllipse(centre, 10, 10)
        p.end()


class HeadbandDrawing(QWidget):
    """Head seen from above with the headband and its 8 snaps (name + board pin)."""

    def __init__(self, montage=None, parent=None):
        super().__init__(parent)
        self.setMinimumSize(360, 420)

    def paintEvent(self, event):
        from .montages import HEADBAND_LAYOUT, headband_xy
        short = {"front_left": tr("Forehead L", "Fronte sx"), "front_centre": tr("Forehead", "Fronte"),
                 "front_right": tr("Forehead R", "Fronte dx"),
                 "side_left": tr("Left ear", "Orecchio sx"), "side_right": tr("Right ear", "Orecchio dx"),
                 "back_left": tr("Neck L", "Nuca sx"), "back_centre": tr("Neck", "Nuca"),
                 "back_right": tr("Neck R", "Nuca dx")}
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        oy = 58                                       # room for the title and the "Forehead" label
        s = max(120.0, min(w * 0.5, (h - oy - 90) / 0.92))
        ox = (w - s) / 2

        def P(x, y):
            return QPointF(ox + x * s, oy + y * s)

        f = QFont()
        f.setPointSize(10)
        p.setFont(f)
        p.setPen(QColor(config.COLOR_TEXT_DIM))
        p.drawText(QRectF(0, 4, w, 24), Qt.AlignHCenter,
                   tr("Head seen FROM ABOVE (nose at the top)", "Testa vista DALL'ALTO (naso in alto)"))
        skin, outline = QColor("#e3b79c"), QPen(QColor("#20242e"), 2)
        p.setPen(outline)
        p.setBrush(skin)
        p.drawEllipse(QRectF(P(0.08, 0.45), P(0.15, 0.62)))       # left ear
        p.drawEllipse(QRectF(P(0.85, 0.45), P(0.92, 0.62)))       # right ear
        nose = [P(0.45, 0.13), P(0.5, 0.05), P(0.55, 0.13)]
        p.drawPolygon(*nose)
        p.setBrush(QColor("#4b3628"))
        p.drawEllipse(QRectF(P(0.12, 0.11), P(0.88, 0.95)))       # head (hair)
        # the headband
        p.setBrush(Qt.NoBrush)
        p.setPen(QPen(QColor("#2b2b2b"), max(6, s * 0.035)))
        c = P(0.5, 0.53)
        p.drawEllipse(c, 0.38 * s, 0.38 * s)
        p.setPen(QColor(config.COLOR_TEXT_DIM))
        bottom = oy + s * 0.92 + 58
        p.drawText(QRectF(0, bottom, w / 2 - 50, 22), Qt.AlignRight, tr("◀ LEFT", "◀ SINISTRA"))
        p.drawText(QRectF(w / 2 + 50, bottom, w / 2 - 50, 22), Qt.AlignLeft, tr("RIGHT ▶", "DESTRA ▶"))
        f.setPointSize(9)
        f.setBold(True)
        p.setFont(f)
        for point, pin, _ in HEADBAND_LAYOUT:
            x, y = headband_xy(point)
            centre = P(x, y)
            text = f"{short[point]}\n{pin}"
            if point == "front_centre":
                rect, align = QRectF(centre.x() - 60, centre.y() - 52, 120, 38), Qt.AlignHCenter | Qt.AlignBottom
            elif point == "back_centre":
                rect, align = QRectF(centre.x() - 60, centre.y() + 13, 120, 38), Qt.AlignHCenter | Qt.AlignTop
            elif point in ("side_left", "side_right"):
                text = pin
                rect, align = QRectF(centre.x() - 40, centre.y() + 13, 80, 20), Qt.AlignHCenter | Qt.AlignTop
            elif x < 0.5:
                rect, align = QRectF(centre.x() - 116, centre.y() - 19, 100, 38), Qt.AlignRight | Qt.AlignVCenter
            else:
                rect, align = QRectF(centre.x() + 16, centre.y() - 19, 100, 38), Qt.AlignLeft | Qt.AlignVCenter
            p.setPen(QColor(config.COLOR_TEXT))
            p.drawText(rect, align, text)
            side = pin in ("CN", "REF")
            p.setPen(QPen(QColor("white"), 3))
            p.setBrush(QColor("#9aa3b5") if side else QColor(config.COLOR_ACCENT))
            p.drawEllipse(centre, 10, 10)
        p.end()


class TrafficLight(QWidget):
    def __init__(self, diameter=34, parent=None):
        super().__init__(parent)
        self.state = WAITING
        self.setFixedSize(diameter + 4, diameter + 4)

    def set_state(self, state):
        self.state = state
        self.update()

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        p.setPen(Qt.NoPen)
        p.setBrush(QColor(STATE_COLOURS.get(self.state, config.COLOR_GREY)))
        d = min(self.width(), self.height()) - 4
        p.drawEllipse(2, 2, d, d)
        p.end()


class Stimulus(QWidget):
    """Central area: fixation cross, a letter or nothing."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.text = ""
        self.colour = QColor(config.COLOR_TEXT)
        self.size = 120
        self.setMinimumHeight(220)

    def show_text(self, text, colour=None, size=120):
        self.text = text
        self.colour = QColor(colour or config.COLOR_TEXT)
        self.size = size
        self.repaint()   # draw immediately (needed for stimulus timing)

    def cross(self):
        self.show_text("+", config.COLOR_TEXT_DIM, 80)

    def blank(self):
        self.show_text("")

    def paintEvent(self, event):
        if not self.text:
            return
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        f = QFont()
        f.setPixelSize(self.size)
        f.setBold(True)
        p.setFont(f)
        p.setPen(self.colour)
        p.drawText(self.rect(), Qt.AlignCenter, self.text)
        p.end()


class Led(QWidget):
    """Virtual LED: a circle that lights up."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.level = 0.0      # 0-1: how close you are to the threshold
        self.on = False
        self.message = ""
        self.setMinimumSize(260, 260)

    def set(self, level=None, on=None, message=None):
        if level is not None:
            self.level = max(0.0, min(1.0, float(level)))
        if on is not None:
            self.on = bool(on)
        if message is not None:
            self.message = message
        self.update()

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        r = min(w, h) * 0.36
        c = QPointF(w / 2, h / 2 - 10)
        if self.on:
            halo = QRadialGradient(c, r * 1.6)
            halo.setColorAt(0, QColor(255, 214, 80, 200))
            halo.setColorAt(1, QColor(255, 214, 80, 0))
            p.setPen(Qt.NoPen)
            p.setBrush(QBrush(halo))
            p.drawEllipse(c, r * 1.6, r * 1.6)
            colour = QColor(255, 220, 90)
        else:
            v = int(60 + 90 * self.level)
            colour = QColor(v, v, int(v * 0.8))
        p.setPen(QPen(QColor("#11141b"), 4))
        p.setBrush(colour)
        p.drawEllipse(c, r, r)
        # level bar
        p.setPen(Qt.NoPen)
        p.setBrush(QColor(config.COLOR_PANEL))
        bar = QRectF(w / 2 - r, h - 26, 2 * r, 12)
        p.drawRoundedRect(bar, 6, 6)
        p.setBrush(QColor(config.COLOR_YELLOW if self.on else config.COLOR_ACCENT))
        p.drawRoundedRect(QRectF(bar.x(), bar.y(), bar.width() * self.level, 12), 6, 6)
        p.setPen(QColor("white"))
        p.drawLine(QPointF(w / 2, h - 30), QPointF(w / 2, h - 10))   # threshold in the middle
        if self.message:
            f = QFont()
            f.setPixelSize(16)
            p.setFont(f)
            p.setPen(QColor(config.COLOR_TEXT))
            p.drawText(QRectF(0, c.y() - 12, w, 24), Qt.AlignCenter, self.message)
        p.end()


def state_colour(state):
    return STATE_COLOURS.get(state, config.COLOR_GREY)


def format_duration(seconds):
    seconds = max(0, int(math.ceil(seconds)))
    return f"{seconds // 60}:{seconds % 60:02d}"
