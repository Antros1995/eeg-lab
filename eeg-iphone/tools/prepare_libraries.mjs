// Prepares in web/vendor and web/media the files the page uses without internet (the iPhone app is offline):
//   - the Chords style (Tailwind 3, the same classes as chordspy/templates/index.html) → vendor/chords.css
//   - the Font Awesome 6.0.0 icons (the version Chords loads from the internet) → vendor/fontawesome/
//   - Plotly (line and bar charts only, for the CSV Plotter) → vendor/plotly-basic.min.js
//   - the files of chordspy/media (victory sound) → media/  (the beetles are resized by prepare_media.py)
// Usage: cd eeg-iphone; npm install; npm run prepare-libraries
// Set CHORDS_PYTHON to the Chords-Python folder if it is not next to this repository.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const web = join(root, "web");
const modules = join(root, "node_modules");
const media = join(process.env.CHORDS_PYTHON || join(root, "..", "Chords-Python"), "chordspy", "media");

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

// 1. Tailwind
execFileSync(process.execPath, [
  join(modules, "tailwindcss", "lib", "cli.js"),
  "-c", join(root, "tools", "tailwind.config.cjs"),
  "-i", join(root, "tools", "tailwind_input.css"),
  "-o", join(web, "vendor", "chords.css"),
  "--minify",
], { stdio: "inherit", cwd: root });

// 2. Font Awesome
const fa = join(modules, "@fortawesome", "fontawesome-free");
copy(join(fa, "css", "all.min.css"), join(web, "vendor", "fontawesome", "css", "all.min.css"));
copy(join(fa, "LICENSE.txt"), join(web, "vendor", "fontawesome", "LICENSE.txt"));
for (const f of readdirSync(join(fa, "webfonts"))) {
  if (f.endsWith(".woff2")) copy(join(fa, "webfonts", f), join(web, "vendor", "fontawesome", "webfonts", f));
}

// 3. Plotly
copy(join(modules, "plotly.js-basic-dist-min", "plotly-basic.min.js"), join(web, "vendor", "plotly-basic.min.js"));

// 4. Chords media: victory sound (the beetles are resized by prepare_media.py)
copy(join(media, "brass-fanfare-with-timpani-and-winchimes-reverberated-146260.wav"), join(web, "media", "victory.wav"));
console.log("Libraries ready in", join(web, "vendor"));
