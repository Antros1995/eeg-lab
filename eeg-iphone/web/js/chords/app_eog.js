// EOG with Blinks (chordspy/eog.py): channel 1 filtered (10 Hz low-pass) with the blinks
// marked in red, and the "Blink Detection" plot below. Timer 15 ms, at most 30 samples.
import { EogLogic } from "./logic.js";
import { StreamWatch, element, Plot, timer } from "./plot.js";

export function open(body, { inlet, win }) {
  win.title("Real-Time EOG Monitor - Eye Blink Detection");
  const now = () => performance.now() / 1000;
  body.style.cssText += "background:#fff;color:#000;display:flex;flex-direction:column;padding:6px;gap:6px;";
  const common = { background: "#fff", foreground: "#000", grid: 0.3, visible: win.visible };
  const p1 = new Plot(element(body, "div", "flex:1;min-height:0"), { ...common,
    title: "Filtered EOG Signal (Low Pass: 10 Hz)", x: [0, 5], paddingX: 0, y: [0, 2 ** 14], paddingY: 0 });
  const p2 = new Plot(element(body, "div", "flex:1;min-height:0"), { ...common,
    title: "Blink Detection", y: [0, 1], paddingY: 0 });
  const eog = p1.line({ color: "#0000ff", width: 1 });
  const marks = p1.points({ border: "#ff0000", size: 6 });
  const blinks = p2.line({ color: "#ff0000", width: 2 });
  const logic = new EogLogic(now());
  eog.data(logic.times, logic.data);
  blinks.data(logic.times, logic.blinks);

  const stream = new StreamWatch();
  const stop = timer(15, () => {
    const samples = inlet.pullChunk(30);
    if (samples.length) {
      stream.data();
      logic.update(samples, now());
      eog.data(logic.times, logic.filtered);
      const indices = logic.peaks.map(([i]) => i);
      marks.data(indices.map((i) => logic.times[i]), indices.map((i) => logic.filtered[i]));
      blinks.data(logic.times, logic.blinks.slice());
    } else if (stream.stopped()) {
      stop();
      win.close();
    }
  });

  return {
    close() {
      stop();
      p1.destroy();
      p2.destroy();
    },
  };
}
