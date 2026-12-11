// ECG with Heart Rate (chordspy/heartbeat_ecg.py): channel 1 filtered (20 Hz low-pass, filtfilt),
// R peaks in red (neurokit2), beats per minute below. Timer 10 ms, at most 30 samples.
import { EcgLogic } from "./logic.js";
import { StreamWatch, element, Plot, timer } from "./plot.js";

export function open(body, { inlet, win }) {
  win.title("Real-Time ECG Monitor");
  const logic = new EcgLogic();
  body.style.cssText += "background:#fff;color:#000;display:flex;flex-direction:column;padding:6px;";
  const box = element(body, "div", "flex:1;min-height:0");
  const p = new Plot(box, { background: "#fff", foreground: "#000", grid: 0.3,
    x: [0, 10], paddingX: 0, y: [0, 2 ** 14], paddingY: 0, visible: win.visible });
  const line = p.line({ color: "#000", width: 1 });
  const peaks = p.points({ fill: "#ff0000", size: 10 });
  line.data(logic.times, logic.data);
  const label = element(body, "div", "font-size:20px;font-weight:bold;color:black;text-align:center;" +
    "padding:6px;flex:none;min-height:36px");

  const stream = new StreamWatch();
  const stop = timer(10, () => {
    const samples = inlet.pullChunk(30);
    if (samples.length) {
      stream.data();
      logic.update(samples);
      line.data(logic.times, logic.filtered);
      label.textContent = logic.label;
      peaks.data(logic.peaks.map((i) => logic.times[i]), logic.peaks.map((i) => logic.filtered[i]));
    } else if (stream.stopped()) {
      stop();
      win.close();
    }
  });

  return {
    close() {
      stop();
      p.destroy();
    },
  };
}
