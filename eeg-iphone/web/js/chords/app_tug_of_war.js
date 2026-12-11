// EEG Tug of War (chordspy/game.py): player A = channel 1, B = channel 2. For every sample it computes
// beta/alpha (Welch) of the last second; after 5 s it takes the maximum as baseline; the ball moves
// towards whoever exceeds their baseline more. Black 1920×1080 screen as on the PC (scaled down to fit the
// window: so the ball has to travel the same way), 60 frames per second, sound on victory.
import { TugOfWarLogic } from "./logic.js";
import { timer } from "./plot.js";
import { tr } from "../lang.js";

const W = 1920;
const H = 1080;
const WHITE = "#fff";
const BLACK = "#000";
const RED = "#f00";
const BLUE = "#00f";
const GREEN = "#0f0";
const YELLOW = "#ff0";
const FONT = "bold 36px Arial, sans-serif"; // pygame.font.Font(None, 50)

export function open(body, { inlet, win }) {
  win.title("EEG Tug of War Game");
  body.style.cssText += "background:#000;display:flex;align-items:center;justify-content:center;";
  body.innerHTML = `
    <canvas style="display:block;max-width:100%;max-height:100%;aspect-ratio:16/9;touch-action:manipulation"></canvas>
    <div data-rotate style="position:absolute;left:0;right:0;bottom:12px;text-align:center;color:#aaa;font-size:14px">
      ${tr("Turn the phone sideways to see better.", "Ruota il telefono in orizzontale per vedere meglio.")}</div>`;
  const canvas = body.querySelector("canvas");
  const rotateNote = body.querySelector("[data-rotate]");
  const ctx = canvas.getContext("2d");
  const sound = new Audio("media/victory.wav");

  const game = new TugOfWarLogic(W, H);
  let paused = false;
  let started = false;
  let firstTime = true;
  let victoryText = null;
  let victoryHandled = false;
  let stillUntil = 0; // time.sleep(1) after Start/Restart
  const start = performance.now();

  // reset_game(): ball in the middle, powers and queue emptied (the data thread goes on with its baseline)
  function restart() {
    game.ball = [Math.floor(W / 2), Math.floor(H / 2)];
    game.power1.length = 0;
    game.power2.length = 0;
    game.queue = [];
    game.winner = null;
    paused = false;
    started = true;
    victoryText = null;
    victoryHandled = false;
  }

  // the data thread (eeg_data_thread): still while the game is paused
  const stopData = timer(10, () => {
    if (paused) return;
    for (const c of inlet.pullChunk(Infinity)) game.sample(c, (performance.now() - start) / 1000);
  });

  // the game loop at 60 frames per second
  const stopGame = timer(1000 / 60, () => {
    if (performance.now() < stillUntil) return;
    if (started && !paused) game.frame();
    if (started) {
      const p = game.ball[0];
      victoryText = p <= game.radius ? "PLAYER B WINS!" : p >= W - game.radius ? "PLAYER A WINS!" : null;
      if (victoryText && !victoryHandled) {
        sound.currentTime = 0;
        sound.play().catch(() => {});
        paused = true;
        victoryHandled = true;
      }
    }
    if (win.visible()) draw();
  });

  function draw() {
    if (canvas.width !== W) {
      canvas.width = W;
      canvas.height = H;
    }
    rotateNote.hidden = body.clientWidth > body.clientHeight;
    ctx.fillStyle = BLACK;
    ctx.fillRect(0, 0, W, H);
    ctx.font = FONT;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = WHITE;
    ctx.fillText("EEG Tug of War Game", W / 2, 50);
    ctx.beginPath();
    ctx.arc(Math.trunc(game.ball[0]), Math.trunc(game.ball[1]), game.radius, 0, 2 * Math.PI);
    ctx.fill();
    // players
    const ph = 100;
    const pw = 10;
    const y = H / 2 - ph / 2;
    ctx.fillStyle = BLUE;
    ctx.fillRect(50, y, pw, ph);
    ctx.fillStyle = RED;
    ctx.fillRect(W - 50 - pw, y, pw, ph);
    ctx.fillStyle = WHITE;
    ctx.textAlign = "left";
    ctx.fillText("A", 20, H / 2);
    ctx.fillText("B", W - 50 + 10, H / 2);
    // buttons
    const bw = 140;
    const bh = 50;
    const buttons = [
      [W / 4, GREEN, firstTime ? "Start" : "Restart"],
      [W / 2, YELLOW, paused ? "Resume" : "Pause"],
      [(3 * W) / 4, RED, "Exit"],
    ];
    ctx.textAlign = "center";
    for (const [cx, color, text] of buttons) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(cx - bw / 2, H - 80, bw, bh, 15);
      ctx.fill();
      ctx.fillStyle = BLACK;
      ctx.fillText(text, cx, H - 80 + bh / 2);
    }
    if (victoryText) {
      ctx.fillStyle = WHITE;
      ctx.fillText(victoryText, W / 2, H / 2);
    }
  }

  // taps: the same areas as game.py (120×40, a bit smaller than the drawn buttons)
  canvas.addEventListener("pointerdown", (e) => {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    const inside = (cx) => x >= cx - 60 && x < cx + 60 && y >= H - 80 && y < H - 40;
    if (inside(W / 4)) {
      restart();
      stillUntil = performance.now() + 1000;
      firstTime = false;
    } else if (inside(W / 2)) paused = !paused;
    else if (inside((3 * W) / 4)) win.close();
  });

  draw();
  return {
    close() {
      stopData();
      stopGame();
      sound.pause();
    },
  };
}
