// EOG Keystroke Emulator (chordspy/keystroke.py): at every blink (channel 1, 10 Hz low-pass,
// threshold mean + 1.7 standard deviations over the last second, 0.2 s pause) it "presses the space bar".
// Same small window: eye, Connect → Start → Stop, Quit.
// On the iPhone an app cannot press keys in other apps: the space goes into the test box below
// (and is counted), so you see what it would do on the PC.
import { KeystrokeLogic } from "./logic.js";
import { StreamWatch, timer } from "./plot.js";
import { tr } from "../lang.js";

export function open(body, { inlet, win }) {
  win.title("EOG Keystroke Emulator");
  body.classList.add("scrollable");
  body.style.cssText += "background:#f0f0f0;color:#000;display:flex;flex-direction:column;align-items:center;" +
    "padding:24px 12px;gap:18px;";
  body.innerHTML = `
    <div style="width:300px;max-width:100%;background:#f0f0f0;border:1px solid #9aa;box-shadow:0 2px 10px rgba(0,0,0,.25)">
      <div style="background:#6082B6;color:#fff;font:10pt Arial,sans-serif;padding:3px 5px 3px 26px">EOG Keystroke Emulator</div>
      <div style="display:flex;justify-content:center;gap:16px;padding:18px 8px">
        <button type="button" data-eye aria-label="${tr("Blink", "Battito")}" style="width:76px;height:44px;background:#fff;border:1px solid #888;display:flex;align-items:center;justify-content:center">
          <i class="fas fa-eye" style="font-size:26px;color:#333" aria-hidden="true"></i>
        </button>
        <button type="button" data-connect style="width:70px;height:44px;background:#CBC3E3;border:1px solid #888">Connect</button>
        <button type="button" data-quit style="width:70px;height:44px;background:#71797E;color:#fff;border:1px solid #888">Quit</button>
      </div>
    </div>
    <div style="width:100%;max-width:520px">
      <label style="display:block;font-weight:600;margin-bottom:4px" for="space-test">${tr("Test box", "Casella di prova")}</label>
      <p style="margin:0 0 8px;color:#444">${tr(
        "On the PC every blink presses the <b>space bar</b> in the program in front of you. " +
        "On the iPhone that is not possible: the space arrives here. Type something and blink.",
        "Sul PC ogni battito preme la <b>barra spaziatrice</b> nel programma che hai davanti. " +
        "Sull'iPhone non si può: lo spazio arriva qui. Scrivi qualcosa e sbatti le palpebre.")}</p>
      <textarea id="space-test" rows="4" style="width:100%;font:16px/1.4 Menlo,Consolas,monospace;padding:8px;border:1px solid #999;border-radius:4px;background:#fff"></textarea>
      <div style="margin-top:6px">${tr("Space bar pressed:", "Barra spaziatrice premuta:")} <b data-count>0</b> ${tr("times", "volte")}</div>
    </div>`;

  const eye = body.querySelector("[data-eye]");
  const button = body.querySelector("[data-connect]");
  const box = body.querySelector("#space-test");
  const count = body.querySelector("[data-count]");
  let pressed = 0;

  // keystroke_action + update_button_color
  const logic = new KeystrokeLogic(() => {
    pressed++;
    count.textContent = pressed;
    const atEnd = box.selectionStart === box.value.length || document.activeElement !== box;
    if (atEnd) box.value += " ";
    else box.setRangeText(" ", box.selectionStart, box.selectionEnd, "end");
    eye.style.background = "#ADD8E6";
    setTimeout(() => (eye.style.background = "#fff"), 150);
  });

  let connected = false;
  let running = false;
  let stopDetection = null;
  const stream = new StreamWatch();

  function start() {
    running = true;
    button.textContent = "Stop";
    button.style.background = "#FF6961";
    inlet.pullChunk(Infinity); // like a new inlet: start from the samples that arrive from now on
    stopDetection = timer(10, () => {
      const samples = inlet.pullChunk(Infinity);
      if (samples.length) {
        stream.data();
        const now = performance.now() / 1000;
        for (const c of samples) {
          logic.clock(now);
          logic.sample(c, now);
        }
      } else if (stream.stopped()) {
        stop();
        win.close();
      }
    });
  }

  function stop() {
    running = false;
    stopDetection?.();
    stopDetection = null;
    button.textContent = "Start";
    button.style.background = "#90EE90";
  }

  button.addEventListener("click", () => {
    if (!connected) {
      connected = true; // initialize_stream: the stream is already there
      button.textContent = "Start";
      button.style.background = "#90EE90";
    } else if (!running) start();
    else stop();
  });
  body.querySelector("[data-quit]").addEventListener("click", () => win.close());

  return {
    close() {
      stopDetection?.();
    },
  };
}
