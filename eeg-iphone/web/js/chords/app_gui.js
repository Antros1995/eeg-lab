// GUI Visualization (chordspy/gui.py): one plot per channel with the last 2000 samples,
// automatic scale, white background. Timer 10 ms, at most 10 samples per turn.
import { GuiLogic } from "./logic.js";
import { StreamWatch, element, Plot, timer } from "./plot.js";

const COLORS = ["#D10054", "#007A8C", "#0A6847", "#674188", "#E65C19", "#2E073F"];

export function open(body, { inlet, hub, win }) {
  win.title("Real-Time Arduino Data");
  const n = hub.nChannels;
  const logic = new GuiLogic(n, 2000);
  body.style.cssText += "background:#fff;color:#000;display:flex;flex-direction:column;padding:6px;";
  const plots = [];
  const lines = [];
  for (let i = 0; i < n; i++) {
    const box = element(body, "div", "flex:1;min-height:0");
    const p = new Plot(box, { background: "#fff", foreground: "#000", title: `Channel ${i + 1}`,
      visible: win.visible });
    plots.push(p);
    lines.push(p.line({ color: COLORS[i % COLORS.length] }));
  }
  const label = element(body, "div", "padding:4px 2px;flex:none",
    `LSL Status: Connected (${n} channels detected)`);

  const stream = new StreamWatch(performance.now());
  const stop = timer(10, () => {
    const samples = inlet.pullChunk(10);
    if (samples.length) {
      stream.data();
      logic.update(samples);
      for (let i = 0; i < n; i++) lines[i].data(null, logic.data(i));
    } else if (stream.stopped()) {
      label.textContent = "LSL Status: Stream disconnected";
      stop();
      win.close();
    }
  });

  return {
    close() {
      stop();
      plots.forEach((p) => p.destroy());
    },
  };
}
