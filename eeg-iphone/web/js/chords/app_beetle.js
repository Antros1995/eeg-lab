// EEG Beetle Game (chordspy/beetle.py): 10 s of calibration ("Sit still and relax"), then the beetle goes up
// when the focus (beta+gamma over the total, channel 1) stays above the threshold for 2 s, and goes down if not.
// White 800×600 screen with the gray border, as on the PC (scaled down to fit the window).
import { BeetleLogic } from "./logic.js";
import { StreamWatch, timer } from "./plot.js";

const W = 800;
const H = 600;
const FONT = "bold 36px Arial, sans-serif";

export function open(body, { inlet, win }) {
  win.title("Beetle Game");
  body.style.cssText += "background:#fff;display:flex;align-items:center;justify-content:center;";
  body.innerHTML = `<canvas width="${W}" height="${H}" style="display:block;max-width:100%;max-height:100%;aspect-ratio:4/3"></canvas>`;
  const canvas = body.querySelector("canvas");
  const r = window.devicePixelRatio || 1;
  canvas.width = W * r;
  canvas.height = H * r;
  const ctx = canvas.getContext("2d");
  ctx.scale(r, r);
  const sprites = Array.from({ length: 10 }, (_, i) => Object.assign(new Image(), { src: `media/Beetle${i + 1}.png` }));

  const logic = new BeetleLogic();
  const seconds = () => performance.now() / 1000;
  const stream = new StreamWatch();
  let phase = "calibration";
  let phaseStart = seconds();
  let calibration = [];
  let message = null; // [text, until]
  let lastTick = 0;

  function messageBox(text, outlined) {
    ctx.font = FONT;
    const w = ctx.measureText(text).width;
    const h = 42;
    const x = W / 2 - w / 2 - 20;
    const y = H / 2 - h / 2 - 20;
    ctx.beginPath();
    ctx.roundRect(x, y, w + 40, h + 40, outlined ? 20 : 15);
    if (outlined) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#000";
      ctx.stroke();
    } else {
      ctx.fillStyle = "#000";
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(x + 5, y + 5, w + 30, h + 30, 10);
      ctx.fillStyle = "#fff";
      ctx.fill();
    }
    ctx.fillStyle = "#000";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, W / 2, H / 2);
  }

  function draw() {
    if (!win.visible()) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    if (message) {
      messageBox(message[0], false);
      return;
    }
    if (phase === "calibration") {
      const left = Math.max(0, logic.calibration - Math.trunc(seconds() - phaseStart));
      messageBox(`Sit still and relax for ${left} seconds`, true);
      return;
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgb(50,50,50)";
    ctx.strokeRect(10 + 2.5, 10 + 2.5, 780 - 5, 580 - 5);
    const img = sprites[logic.sprite];
    if (img.complete) ctx.drawImage(img, logic.x - 40, logic.y - 40, 140, 160);
  }

  function quit(text) {
    phase = "end";
    message = [text, seconds() + 2];
    setTimeout(() => win.close(), 2000);
  }

  const stop = timer(10, () => {
    const now = seconds();
    if (message && now < message[1]) {
      draw();
      return; // show_message: no data are read for that time
    }
    if (message && phase === "starting") {
      message = null;
      phase = "game";
      logic.start(now);
    }
    if (phase === "end") return;

    const samples = inlet.pullChunk(Infinity);
    if (samples.length) stream.data();
    else if (stream.stopped()) {
      quit("Connection lost! Exiting...");
      return;
    }

    if (phase === "calibration") {
      for (const c of samples) calibration.push(logic.filter(c[0]));
      if (now - phaseStart >= logic.calibration) {
        if (logic.calibrate(calibration) === null) {
          phaseStart = now; // calibrate() again: too few data
          calibration = [];
        } else {
          phase = "starting";
          message = ["Game Starting...", now + 1];
        }
      }
    } else if (phase === "game") {
      // one turn of the loop per sample; without data one turn every 0.1 s (pull_sample(timeout=0.1))
      for (const c of samples) logic.tick(c[0], now);
      if (!samples.length && now - lastTick >= 0.1) logic.tick(null, now);
      if (samples.length || now - lastTick >= 0.1) lastTick = now;
    }
    draw();
  });

  return {
    close() {
      stop();
    },
  };
}
