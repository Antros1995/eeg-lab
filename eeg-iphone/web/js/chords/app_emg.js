// EMG with Envelope (chordspy/emgenvelope.py): channel 1 filtered (70 Hz high-pass, filtfilt) in blue
// and RMS envelope (0.1 s window) in red. Timer 15 ms, at most 30 samples.
import { EmgLogic } from "./logic.js";
import { StreamWatch, element, Plot, timer } from "./plot.js";

export function open(body, { inlet, win }) {
  win.title("Real-Time EMG Monitor with EMG Envelope");
  const logic = new EmgLogic();
  body.style.cssText += "background:#fff;color:#000;display:flex;flex-direction:column;padding:6px;gap:6px;";
  const common = { background: "#fff", foreground: "#000", grid: 0.3, x: [0, 10], paddingX: 0, paddingY: 0,
    visible: win.visible };
  const p1 = new Plot(element(body, "div", "flex:1;min-height:0"),
    { ...common, title: "Filtered EMG Signal (High Pass:70 Hz)", y: [-(2 ** 14) / 2, 2 ** 14 / 2] });
  const p2 = new Plot(element(body, "div", "flex:1;min-height:0"),
    { ...common, title: "EMG Envelope (Samples Average:10%)", y: [0, 2 ** 14 / 2] });
  const emg = p1.line({ color: "#0000ff", width: 1 });
  const envelope = p2.line({ color: "#ff0000", width: 2 });
  emg.data(logic.times, logic.data);
  envelope.data(logic.times, logic.data);

  const stream = new StreamWatch();
  const stop = timer(15, () => {
    const samples = inlet.pullChunk(30);
    if (samples.length) {
      stream.data();
      logic.update(samples);
      emg.data(logic.times, logic.filtered);
      envelope.data(logic.times, logic.envelope);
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
