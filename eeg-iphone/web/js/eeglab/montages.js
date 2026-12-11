// The 6-channel Brain BioAmp Band headband (eeg-lab/eeglab/montages.py, HEADBAND): on the iPhone all the
// tiles use the 6 channels of the headband. Fixed layout: snap → board pin.
import { tr } from "../lang.js";

export const HEADBAND_NAMES = {
  front_left: tr("Forehead left", "Fronte sinistra"), front_centre: tr("Forehead centre", "Fronte centro"),
  front_right: tr("Forehead right", "Fronte destra"),
  side_left: tr("Above the left ear", "Sopra l'orecchio sinistro"),
  side_right: tr("Above the right ear", "Sopra l'orecchio destro"),
  back_left: tr("Neck left", "Nuca sinistra"), back_centre: tr("Neck centre", "Nuca centro"),
  back_right: tr("Neck right", "Nuca destra"),
};

export const HEADBAND_LAYOUT = [
  ["front_left", "A0P", "CH1"], ["front_centre", "A1P", "CH2"], ["front_right", "A2P", "CH3"],
  ["back_left", "A3P", "CH4"], ["back_centre", "A4P", "CH5"], ["back_right", "A5P", "CH6"],
  ["side_left", "CN", tr("common negative", "negativo comune")], ["side_right", "REF", tr("reference", "riferimento")],
];

/** Headband point of every channel (index 0 = CH1). */
export const CHANNEL_POINTS = HEADBAND_LAYOUT.filter(([, pin]) => pin.startsWith("A")).map(([p]) => p);
/** Names of CH1..CH6. */
export const HEADBAND_CHANNELS = CHANNEL_POINTS.map((p) => HEADBAND_NAMES[p]);

const ANGLES = {
  front_left: -30, front_centre: 0, front_right: 30, side_left: -90, side_right: 90,
  back_left: -150, back_centre: 180, back_right: 150,
};

export const HEADBAND = {
  id: "headband",
  name: tr("Brain BioAmp Band headband (6 channels)", "Fascia Brain BioAmp Band (6 canali)"),
  channel: "1-6",
  description: tr("The elastic headband with 8 snaps: 3 on the forehead, 3 on the back of the head and 2 above the " +
    "ears. The metal snaps of the cables touch the skin directly: no adhesive pads.",
  "La fascia elastica con 8 bottoncini: 3 sulla fronte, 3 sulla nuca e 2 sopra le orecchie. " +
    "I bottoncini metallici dei cavi toccano direttamente la pelle: nessuna piastrina adesiva."),
  electrodes: HEADBAND_LAYOUT.map(([p, pin, role]) => ({ pin, color: tr("your choice", "a tua scelta"), point: p,
    where: HEADBAND_NAMES[p], how: role })),
};

/** montages.for_json: the version saved in info.json (the keys are part of the data format). */
export function forJson(m = HEADBAND) {
  return {
    nome: m.name,
    canale_usato: m.channel,
    elettrodi: m.electrodes.map((e) => ({ cavo: e.pin, colore: e.color, posizione: e.where })),
  };
}

export const channelName = (c) => (c < HEADBAND_CHANNELS.length ? `CH${c + 1} ${HEADBAND_CHANNELS[c]}`
  : tr(`Channel ${c + 1}`, `Canale ${c + 1}`));

export function headbandTableHtml() {
  const rows = HEADBAND_LAYOUT.map(([p, pin, role]) =>
    `<tr><td>${HEADBAND_NAMES[p]}</td><td>pin <b>${pin}</b></td><td class="muted">${role}</td></tr>`).join("");
  return `<table class="layout-table">${rows}</table>`;
}

/** How to put on the headband (headband_test.py, montage_html), adapted to the iPhone. */
export function headbandMontageHtml() {
  return tr(`
  <p>${HEADBAND.description}</p>
  <ol>
  <li>Put on the headband with the <b>3 snaps in front on the forehead</b> (the middle one in the centre, above the
  nose), the <b>3 at the back on the neck</b> and the <b>2 side ones above the ears</b>, resting on the bone.</li>
  <li>From the outside attach the cables following this <b>fixed layout</b> (the wire colors do not matter):</li>
  </ol>
  ${headbandTableHtml()}
  <p><b>Board switches:</b> under the VibZ+, next to the words "FLIP THE SWITCH FOR COMMON NEGATIVE",
  there are <b>6 switches</b>, one per channel (A0N = CH1 … A5N = CH6). Move <b>all 6</b> to the
  <b>common negative (CN)</b>: it is only a switch, no wire to connect. If one channel stays red while
  the others work, try moving its switch.</p>
  <p class="muted">Skin: clean forehead with a little alcohol; at the back move the hair from under the snaps as much
  as possible. If the contact is weak, moisten the skin very slightly with a little water (no gel). If <b>all</b>
  the channels stay red, it is almost always the switches or the CN/REF snaps detached.</p>`, `
  <p>${HEADBAND.description}</p>
  <ol>
  <li>Indossa la fascia con i <b>3 bottoncini davanti sulla fronte</b> (quello centrale in mezzo, sopra il naso),
  i <b>3 dietro sulla nuca</b> e i <b>2 laterali sopra le orecchie</b>, appoggiati sull'osso.</li>
  <li>Dall'esterno aggancia i cavi seguendo questo <b>schema fisso</b> (i colori dei fili non contano):</li>
  </ol>
  ${headbandTableHtml()}
  <p><b>Levette della scheda:</b> sotto la VibZ+, accanto alla scritta "FLIP THE SWITCH FOR COMMON NEGATIVE",
  ci sono <b>6 levette</b>, una per canale (A0N = CH1 … A5N = CH6). Spostale <b>tutte e 6</b> sul
  <b>negativo comune (CN)</b>: è solo un interruttore, nessun filo da collegare. Se un canale resta rosso mentre
  gli altri vanno, prova a spostare la sua levetta.</p>
  <p class="muted">Pelle: fronte pulita con un po' d'alcol; dietro sposta i capelli da sotto i bottoncini il più
  possibile. Se il contatto è debole, inumidisci appena la pelle con un po' d'acqua (niente gel). Se <b>tutti</b>
  i canali restano rossi, quasi sempre è colpa delle levette o dei bottoncini CN/REF staccati.</p>`);
}

export const BEFORE_STARTING = tr(`
<ul>
<li><b>Board on battery, without USB cable</b>: never wear electrodes with the board connected by cable to a PC
plugged into the mains or to a charger.</li>
<li>Chargers, sockets and extension leads far away (less 50 Hz hum).</li>
<li>Cables twisted together and fixed (e.g. with a clip on your clothes), so they do not pull.</li>
<li>Sit comfortably, with your head resting if you can.</li>
<li>On the home page the board must be connected (<i>Connect</i> button).</li>
</ul>`, `
<ul>
<li><b>Scheda a batteria, senza cavo USB</b>: mai elettrodi addosso con la scheda collegata con il cavo a un PC
attaccato alla presa o a un caricatore.</li>
<li>Caricatori, prese e prolunghe lontani (meno ronzio a 50 Hz).</li>
<li>Cavi intrecciati tra loro e fermati (es. con una molletta sui vestiti), così non tirano.</li>
<li>Siediti comodo, con la testa appoggiata se puoi.</li>
<li>Nella pagina iniziale la scheda deve essere collegata (pulsante <i>Connect</i>).</li>
</ul>`);

/**
 * Drawing of the headband seen from above (HeadbandDrawing on the PC): nose at the top, ears on the sides.
 * @param {object} o  colors: {point: color} to color the snaps (e.g. with the traffic light);
 *   labels: {point: [line1, line2]} instead of the channel name (e.g. the map of the Headband test)
 * The colors of head and band come from the theme (classes svg-head, svg-band) with the written values as fallback.
 */
export function headbandSvg({ colors = {}, labels = {} } = {}) {
  const L = 300;
  const cx = 150;
  const cy = 160;
  const r = 110;
  const pos = (p, radius = r) => {
    const a = (ANGLES[p] * Math.PI) / 180;
    return [cx + radius * Math.sin(a), cy - radius * Math.cos(a)];
  };
  const snaps = HEADBAND_LAYOUT.map(([p, pin, role]) => {
    const [x, y] = pos(p);
    const color = colors[p] ?? (pin.startsWith("A") ? "#007aff" : "#8e8e93");
    let [tx, ty] = pos(p, r + 30);
    if (p === "front_centre") [tx, ty] = [x + 24, y - 14]; // next to the nose
    const anchor = p === "front_centre" ? "start" : tx < cx - 20 ? "end" : tx > cx + 20 ? "start" : "middle";
    const lines = labels[p] ?? [pin.startsWith("A") ? role : pin];
    const dy = lines.length > 1 ? -6 : 4;
    const text = lines.map((t, k) => `<tspan x="${tx.toFixed(1)}" dy="${k ? 15 : 0}"${k ? ' class="svg-muted"' : ""}>${t}</tspan>`).join("");
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" style="fill:${color}" class="svg-snap" stroke="#fff" stroke-width="2.5"/>
      <text x="${tx.toFixed(1)}" y="${(ty + dy).toFixed(1)}" text-anchor="${anchor}" class="svg-label">${text}</text>`;
  }).join("");
  return `<svg viewBox="-60 0 ${L + 120} ${L + 30}" class="headband-drawing" role="img"
    aria-label="${tr("Headband seen from above: 3 snaps on the forehead, 3 on the back of the head, CN above the left ear, REF above the right one",
      "Fascia vista dall'alto: 3 bottoncini sulla fronte, 3 sulla nuca, CN sopra l'orecchio sinistro, REF sopra il destro")}">
    <path d="M ${cx - 16} ${cy - r - 4} L ${cx} ${cy - r - 30} L ${cx + 16} ${cy - r - 4}" class="svg-head" fill="#ececf1" stroke="#b4b4bb" stroke-width="1.5"/>
    <ellipse cx="${cx - r - 6}" cy="${cy}" rx="10" ry="24" class="svg-head" fill="#ececf1" stroke="#b4b4bb" stroke-width="1.5"/>
    <ellipse cx="${cx + r + 6}" cy="${cy}" rx="10" ry="24" class="svg-head" fill="#ececf1" stroke="#b4b4bb" stroke-width="1.5"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" class="svg-head" fill="#ececf1" stroke="#b4b4bb" stroke-width="1.5"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" class="svg-band" stroke="#007aff" stroke-opacity="0.22" stroke-width="12"/>
    <text x="${cx}" y="${cy - 14}" text-anchor="middle" class="svg-muted">${tr("nose ↑", "naso ↑")}</text>
    <text x="${cx}" y="${cy + 6}" text-anchor="middle" class="svg-muted">${tr("seen from above", "vista dall'alto")}</text>
    <text x="${cx}" y="${cy + 26}" text-anchor="middle" class="svg-muted">${tr("neck ↓", "nuca ↓")}</text>
    <text x="${cx - r + 22}" y="${cy + 54}" text-anchor="middle" class="svg-muted">${tr("L", "sx")}</text>
    <text x="${cx + r - 22}" y="${cy + 54}" text-anchor="middle" class="svg-muted">${tr("R", "dx")}</text>
    ${snaps}
  </svg>`;
}
