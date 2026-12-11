// Morse Decoder (chordspy/morse_decoder.py): channel 1 = blinks (2 = send the letter, 3 = backspace),
// channel 2 = look to the left (dot) or to the right (dash). Same window: 0-260 bars with the orange
// threshold that moves when tapped (from 40 to 260), buffer and decoded message.
import { MorseLogic } from "./logic.js";
import { StreamWatch, timer } from "./plot.js";

export function open(body, { inlet, win }) {
  win.title("EOG Morse Code Decoder");
  body.classList.add("scrollable");
  body.style.cssText += "background:#fff;color:#2c3e50;font-family:Arial,sans-serif;";
  const bar = (title, valueBackground, valueColor, key) => `
    <div style="padding:10px 20px">
      <div style="font-weight:bold;font-size:12pt;margin-bottom:5px">${title}</div>
      <div style="display:flex;gap:10px;align-items:flex-start">
        <div data-value-${key} style="width:76px;flex:none;text-align:center;font-weight:bold;font-size:11pt;padding:8px 5px;
          background:${valueBackground};color:${valueColor};border:2px outset #ddd">0.0</div>
        <canvas data-bar-${key} style="flex:1;min-width:0;height:65px;cursor:pointer;touch-action:none"></canvas>
      </div>
    </div>`;
  body.innerHTML = `
    <div style="text-align:center;font-size:20pt;font-weight:bold;padding-top:10px">EOG Morse Code Decoder</div>
    <div style="text-align:center;font-size:10pt;color:#7f8c8d;padding:5px 10px">Left Eye = DOT (.)&nbsp; | &nbsp;Right Eye = DASH (-)&nbsp; | &nbsp;2x Blink = SEND&nbsp; | &nbsp;3x Blink = BACKSPACE<br>Click on the orange threshold marker to adjust detection sensitivity</div>
    <div data-status style="text-align:center;font-size:14pt;color:#27ae60;padding:10px">Initializing...</div>
    <div style="padding:10px 20px">
      <div style="font-weight:bold;font-size:12pt;color:#34495e;margin-bottom:5px">Buffer:</div>
      <div style="display:flex;gap:10px">
        <div style="width:76px;flex:none;text-align:center;font-weight:bold;font-size:12pt;background:#fef5e7;color:#f39c12;border:2px outset #ddd;padding:2px">Input:</div>
        <div data-buffer style="flex:1;font:bold 14pt Courier,monospace;background:#ecf0f1;color:#2980b9;border:2px groove #ddd;padding:2px 15px">(empty)</div>
      </div>
    </div>
    ${bar("Blink Detection (click orange marker to adjust threshold)", "#d5f4e6", "#27ae60", "blink")}
    <div style="height:1px;background:#bdc3c7;margin:15px 30px"></div>
    ${bar("Eye Movement Detection (click orange marker to adjust threshold)", "#dfe6f5", "#3498db", "eyes")}
    <div style="height:2px;background:#bdc3c7;margin:15px 30px"></div>
    <div style="padding:10px 20px 20px">
      <div style="font-weight:bold;font-size:12pt;color:#34495e">Decoded Message:</div>
      <div data-word style="min-height:110px;font:bold 36pt Arial,sans-serif;border:2px groove #ddd;padding:20px;word-break:break-all"></div>
    </div>`;

  const $ = (s) => body.querySelector(s);
  const logic = new MorseLogic((kind, text) => {
    if (kind === "status") $("[data-status]").textContent = text;
    else if (kind === "word") $("[data-word]").textContent = text;
    else if (kind === "buffer") $("[data-buffer]").textContent = text || "(empty)";
  });

  function drawBar(canvas, value, threshold, color) {
    const r = window.devicePixelRatio || 1;
    const W = canvas.clientWidth;
    const H = 65;
    if (canvas.width !== Math.round(W * r)) {
      canvas.width = Math.round(W * r);
      canvas.height = Math.round(H * r);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#ecf0f1";
    ctx.strokeStyle = "#bdc3c7";
    ctx.fillRect(0, 0, W, 40);
    ctx.strokeRect(0.5, 0.5, W - 1, 39);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, (value / 260) * W, 40);
    ctx.font = "8pt Arial";
    ctx.fillStyle = "#34495e";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = "#7f8c8d";
    for (let i = 0; i <= 260; i += 20) {
      const x = (i / 260) * W;
      ctx.beginPath();
      ctx.moveTo(x, 35);
      ctx.lineTo(x, 40);
      ctx.stroke();
      ctx.fillText(String(i), i === 0 ? x + 8 : i === 260 ? x - 10 : x, 52);
    }
    const xs = Math.max(20, Math.min(W - 20, (threshold / 260) * W));
    ctx.fillStyle = "#e67e22";
    ctx.strokeStyle = "#d35400";
    ctx.lineWidth = 2;
    ctx.fillRect(xs - 15, 0, 30, 40);
    ctx.strokeRect(xs - 15, 1, 30, 38);
    ctx.lineWidth = 1;
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10pt Arial";
    ctx.fillText(String(Math.trunc(threshold)), xs, 20);
  }

  const canvases = { blink: $("[data-bar-blink]"), eyes: $("[data-bar-eyes]") };

  function updateBars() {
    if (!win.visible()) return;
    const v = Math.min(logic.currentEnvelope, 260);
    drawBar(canvases.blink, v, logic.BLINK_THRESHOLD, v < logic.BLINK_THRESHOLD ? "#27ae60" : "#e74c3c");
    $("[data-value-blink]").textContent = v.toFixed(1);
    const dev = logic.deviation();
    const a = Math.min(Math.abs(dev), 260);
    const color = a < logic.EYE_MOVEMENT_THRESHOLD ? "#3498db" : dev < 0 ? "#9b59b6" : "#e74c3c";
    drawBar(canvases.eyes, a, logic.EYE_MOVEMENT_THRESHOLD, color);
    $("[data-value-eyes]").textContent = a.toFixed(1);
  }

  // on_blink_canvas_click / on_eye_canvas_click (dragging too)
  for (const [name, key] of [["blink", "BLINK_THRESHOLD"], ["eyes", "EYE_MOVEMENT_THRESHOLD"]]) {
    const c = canvases[name];
    const set = (e) => {
      const x = e.clientX - c.getBoundingClientRect().left;
      logic[key] = Math.max(40, Math.min(260, (x / c.clientWidth) * 260));
      updateBars();
    };
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      set(e);
    });
    c.addEventListener("pointermove", (e) => {
      if (c.hasPointerCapture(e.pointerId)) set(e);
    });
  }
  const redraw = () => updateBars();
  window.addEventListener("resize", redraw);
  requestAnimationFrame(redraw);

  const stream = new StreamWatch();
  let stopped = false;
  const stop = timer(10, () => {
    let samples = inlet.pullChunk(10);
    if (!samples.length) {
      if (!stopped && stream.stopped()) {
        stopped = true; // on the PC the window stays open with the message
        logic.notify("status", "Stream disconnected!");
      }
      return;
    }
    while (samples.length) {
      stream.data();
      stopped = false;
      logic.packet(samples, Date.now());
      samples = inlet.pullChunk(10);
    }
    updateBars();
  });

  return {
    close() {
      stop();
      window.removeEventListener("resize", redraw);
    },
  };
}
