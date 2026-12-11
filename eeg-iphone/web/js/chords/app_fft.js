// EEG with FFT (chordspy/ffteeg.py): on the left the filtered channels (50 Hz notch + 0.5-45 Hz) of the
// last 4 s, on the right the FFT (Hann window over 512 samples, average of the last 10) and the relative
// powers of the 5 bands of one channel. "Settings" chooses the channels and the band channel.
// Timer 20 ms, at most 50 samples. On a phone held upright the two halves are one above the other.
import { DISPLAY_DURATION, FftLogic } from "./logic.js";
import { linspace } from "./dsp.js";
import { StreamWatch, element, Plot, timer } from "./plot.js";

const COLORS = ["#FF0054", "#00FF8C", "#AA42FF", "#00FF47", "#FF8C19", "#FF00FF", "#00FFFF", "#FFFF00"];
const GRAY = "#969696"; // default pyqtgraph foreground

export function open(body, { inlet, hub, win }) {
  win.title("Real-Time EEG Monitor with FFT and Brainwave Power");
  const n = hub.nChannels;
  const logic = new FftLogic(n);
  body.style.cssText += "background:#000;color:#fff;";
  body.innerHTML = `
    <style>
      .fft-all { position:absolute; inset:0; display:flex; gap:8px; padding:8px; flex-direction:row; }
      .fft-half { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; gap:8px; }
      .fft-channels { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; border:1px solid #333; }
      .fft-channel { flex:1 0 70px; min-height:70px; }
      .fft-settings { align-self:flex-end; background:rgba(50,50,50,0.6); border:1px solid #888; border-radius:5px; padding:5px; }
      .fft-settings button { background:#2c3e50; color:#ecf0f1; border:1px solid #34495e; border-radius:4px;
        padding:6px 14px; font-weight:bold; min-height:36px; }
      .fft-settings button:active { background:#34495e; }
      @media (max-aspect-ratio: 1/1) { .fft-all { flex-direction:column; } }
      .fft-dialog { position:absolute; inset:0; background:rgba(0,0,0,0.5); display:flex; align-items:center;
        justify-content:center; z-index:2; }
      .fft-dialog > div { background:#f0f0f0; color:#000; border-radius:6px; padding:14px 18px; min-width:260px;
        max-height:90%; overflow:auto; }
      .fft-dialog h4 { margin:0 0 8px; font-weight:600; }
      .fft-dialog label { display:flex; align-items:center; gap:8px; min-height:32px; }
      .fft-dialog select { width:100%; min-height:34px; margin:4px 0 12px; border:1px solid #aaa; border-radius:4px; }
    </style>
    <div class="fft-all">
      <div class="fft-half">
        <div class="fft-channels"></div>
        <div class="fft-settings"><button type="button">⚙️ Settings</button></div>
      </div>
      <div class="fft-half">
        <div style="flex:1;min-height:0" data-fft></div>
        <div style="flex:1;min-height:0" data-bands></div>
      </div>
    </div>`;

  const channels = body.querySelector(".fft-channels");
  const times = linspace(0, DISPLAY_DURATION, logic.eeg[0].length);
  const plots = [];
  const channelBoxes = [];
  const eegCurves = [];
  for (let ch = 0; ch < n; ch++) {
    const box = element(channels, "div");
    box.className = "fft-channel";
    const p = new Plot(box, { background: "#000", foreground: GRAY, axisTextColor: "#fff", grid: 0.3,
      left: `Ch ${ch + 1}`, leftColor: "#fff", x: [0, DISPLAY_DURATION], paddingX: 0,
      y: [-5000, 5000], paddingY: 0, zoomY: true, visible: () => win.visible() && !box.hidden });
    plots.push(p);
    channelBoxes.push(box);
    eegCurves.push(p.line({ color: COLORS[ch % COLORS.length], width: 2 }));
  }
  const pFft = new Plot(body.querySelector("[data-fft]"), { background: "#000", foreground: GRAY, grid: 0.3,
    bottom: "Frequency (Hz)", x: [0, 50], paddingX: 0, y: [0, 10000], zoomY: { anchor: 0 }, visible: win.visible });
  const fftCurves = Array.from({ length: n }, (_, ch) => pFft.line({ color: COLORS[ch % COLORS.length], width: 2 }));
  const pBands = new Plot(body.querySelector("[data-bands]"), { background: "#000", foreground: GRAY, grid: 0.3,
    bottom: "Brainpower Bands", left: "Relative Power", x: [-0.5, 4.5], y: [0, 1],
    ticksX: [[0, "Delta"], [1, "Theta"], [2, "Alpha"], [3, "Beta"], [4, "Gamma"]], visible: win.visible });
  const bars = pBands.bars({ width: 0.5, colors: COLORS.slice(0, 5) });
  bars.data([0, 1, 2, 3, 4], [0, 0, 0, 0, 0]);
  plots.push(pFft, pBands);

  function visibility() {
    for (let ch = 0; ch < n; ch++) {
      const yes = logic.eegChannels.includes(ch);
      channelBoxes[ch].hidden = !yes;
      fftCurves[ch].show(yes);
      if (yes) plots[ch].update();
    }
  }
  visibility();

  // "Channel Selection Settings" window (SettingBox)
  body.querySelector(".fft-settings button").addEventListener("click", () => {
    const d = element(body, "div");
    d.className = "fft-dialog";
    d.innerHTML = `<div role="dialog" aria-label="Channel Selection Settings">
      <h4>Channel Selection Settings</h4>
      <div>Select EEG Channels to Display:</div>
      ${Array.from({ length: n }, (_, i) =>
        `<label><input type="checkbox" value="${i}" ${logic.eegChannels.includes(i) ? "checked" : ""}> Channel ${i + 1}</label>`).join("")}
      <div style="margin-top:10px">Select Brainpower Channel:</div>
      <select>${Array.from({ length: n }, (_, i) =>
        `<option value="${i}" ${i === logic.bandChannel ? "selected" : ""}>Channel ${i + 1}</option>`).join("")}</select>
      <button type="button" class="qt-button" style="width:100%">OK</button>
    </div>`;
    d.querySelector("button").addEventListener("click", () => {
      const chosen = [...d.querySelectorAll("input:checked")].map((c) => Number(c.value));
      logic.eegChannels = chosen.length ? chosen : [0]; // at least one channel, like validate_and_accept
      logic.bandChannel = Number(d.querySelector("select").value);
      d.remove();
      visibility();
    });
  });

  const stream = new StreamWatch();
  const stop = timer(20, () => {
    const samples = inlet.pullChunk(50);
    if (samples.length) {
      stream.data();
      const { fft, bands } = logic.update(samples);
      for (const ch of logic.eegChannels) {
        eegCurves[ch].data(times, logic.displayData(ch));
        if (fft[ch]) fftCurves[ch].data(logic.freqs, fft[ch]);
      }
      if (bands) bars.data([0, 1, 2, 3, 4], bands);
    } else if (stream.stopped()) {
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
