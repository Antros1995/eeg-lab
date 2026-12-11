// Tailwind 3 as Chords uses it (cdn.tailwindcss.com with darkMode: 'class'), but compiled once,
// because the iPhone app is offline. The tile colours are written in the code as `bg-${color}-100`:
// the safelist keeps them all.
const colors = "cyan|red|purple|green|yellow|pink|blue|orange|teal|rose|emerald|indigo|violet|amber|gray|sky|lime";

module.exports = {
  darkMode: "class",
  content: ["web/index.html", "web/js/chords/**/*.js"], // relative to the eeg-iphone folder (where npm runs)
  // only the combinations used by the tiles (renderApps in js/chords/home.js)
  safelist: [
    { pattern: new RegExp(`^bg-(${colors})-(100|500)$`), variants: ["hover"] },
    { pattern: new RegExp(`^bg-(${colors})-(600|900)$`), variants: ["hover", "dark"] },
    { pattern: new RegExp(`^text-(${colors})-(300|500|600)$`), variants: ["dark"] },
  ],
  theme: { extend: {} },
};
