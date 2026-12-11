"""Charts saved as PNG images (matplotlib without windows)."""
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

plt.rcParams.update({
    "figure.dpi": 100,
    "font.size": 10,
    "axes.grid": True,
    "grid.alpha": 0.3,
    "axes.spines.top": False,
    "axes.spines.right": False,
})

BLUE = "#3b6fd8"
ORANGE = "#e67e22"
GREEN = "#27ae60"
RED = "#c0392b"
GREY = "#7f8c8d"
PURPLE = "#8e44ad"


def figure(rows=1, cols=1, height=3.2, width=10):
    fig, axes = plt.subplots(rows, cols, figsize=(width, height * rows), squeeze=False)
    return fig, axes


def shade(ax, pairs, t0, colour, label=None, alpha=0.15):
    """Colours stretches of time in the background (e.g. the eyes-closed blocks)."""
    first = True
    for start, end in pairs:
        if end is None:
            continue
        ax.axvspan(start - t0, end - t0, color=colour, alpha=alpha, lw=0,
                   label=label if first else None)
        first = False
