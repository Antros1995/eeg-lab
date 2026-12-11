// Tests of the protocol, the filters and the simulator: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { decode, Receiver, channelsFromName, channelsFromLength } from "../web/js/board.js";
import { makePacket } from "../web/js/simulator.js";
import { EEGFilter } from "../web/js/filters.js";

// 130-byte packet generated in Python and decoded with the same formula as
// Chords-Python (chords_ble.process_sample): counters 250…255, 0…3.
const PYTHON_PACKET =
  "fa025cfcd304a20cd4f98bfa51fb0925fb0303b30aa6f9db083cfcfffff933fac005e00561fa3cfdffb3fae709a2" +
  "0595f9e40a18fefbf6ff240c2e0c130aa7f9faff0a770abc04b1f996ff13f97d0009d0fc4201440569fc9d094d01" +
  "fbc40a4401df09ed0dd2fdc802fb4c0a9c0a470c71fe0303ea03fb1e09870ec9fa020a0ff9e8";
const PYTHON_EXPECTED = [
  [604, -813, 1186, 3284, -1653, -1455], [2341, -1277, 947, 2726, -1573, 2108],
  [-1, -1741, -1344, 1504, 1377, -1476], [-77, -1305, 2466, 1429, -1564, 2584],
  [-1034, -220, 3118, 3091, 2727, -1542], [2679, 2748, 1201, -1642, -237, -1667],
  [2512, -958, 324, 1385, -867, 2381], [-1084, 2628, 479, 2541, 3538, -568],
  [-1204, 2716, 2631, 3185, -509, 1002], [-1250, 2439, 3785, -1534, 2575, -1560],
];

const fromHex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));

/** Packet of 10 samples with simple values (channel c of sample i = 1000 + 10*i + c). */
function testPacket(counter, nChannels = 6) {
  const samples = Array.from({ length: 10 }, (_, i) =>
    Array.from({ length: nChannels }, (_, c) => 1000 + 10 * i + c)
  );
  return makePacket(counter, samples);
}

test("decode equal to Chords-Python", () => {
  const bytes = fromHex(PYTHON_PACKET);
  assert.equal(bytes.length, 130);
  const d = decode(bytes, 6);
  assert.deepEqual([...d.counters], [250, 251, 252, 253, 254, 255, 0, 1, 2, 3]);
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(d.values.map((channel) => channel[i]), PYTHON_EXPECTED[i], `sample ${i}`);
  }
});

test("wrong lengths rejected", () => {
  assert.equal(decode(new Uint8Array(20), 6), null);
  assert.equal(decode(new Uint8Array(0), 6), null);
});

test("number of channels from the name and from the length", () => {
  assert.equal(channelsFromName("NPG-Lite-6CH:AB:CD"), 6);
  assert.equal(channelsFromName("npg-lite-3ch:00"), 3);
  assert.equal(channelsFromName("NPG-Lite"), null);
  assert.equal(channelsFromLength(130), 6);
  assert.equal(channelsFromLength(70), 3);
  assert.equal(channelsFromLength(13), 6);
  assert.equal(channelsFromLength(20), null);
});

test("makePacket and decode understand each other (negative values too)", () => {
  const samples = Array.from({ length: 10 }, (_, i) => [i * 400 - 2000, 0, 4095, -1, 1300, 32767]);
  const d = decode(makePacket(254, samples), 6);
  assert.deepEqual([...d.counters], [254, 255, 0, 1, 2, 3, 4, 5, 6, 7]);
  samples.forEach((row, i) => assert.deepEqual(d.values.map((c) => c[i]), row));
});

test("counter that starts again from 0: no sample lost", () => {
  const r = new Receiver();
  let t = 0;
  for (let k = 0; k < 60; k++) r.packet(testPacket((k * 10) % 256), (t += 20));
  assert.equal(r.samples, 600);
  assert.equal(r.lost, 0);
  assert.equal(r.nChannels, 6);
});

test("continuous indices after the counter wraps around", () => {
  const r = new Receiver();
  const blocks = [];
  r.onBlock = (b) => blocks.push(b);
  r.packet(testPacket(246), 0); // 246…255
  r.packet(testPacket(0), 20); // 0…9
  assert.deepEqual(blocks[1].indices, [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal(blocks[1].values[2][0], 1002);
});

test("one lost packet = 10 lost samples, reported as a gap", () => {
  const r = new Receiver();
  const gaps = [];
  r.onGap = (b) => gaps.push(b);
  r.packet(testPacket(0), 0);
  r.packet(testPacket(20), 40); // 10…19 missing
  assert.equal(r.lost, 10);
  assert.deepEqual(gaps.map((b) => [b.lost, b.index]), [[10, 10]]);
  assert.ok(Math.abs(r.status(40).lostPercent - 33.33) < 0.01);
});

test("long pause: the time tells how many rounds the counter made", () => {
  const r = new Receiver();
  r.packet(testPacket(0), 0);
  // 1.2 s later: the board produced about 600 samples; the next packet starts from 600
  r.packet(testPacket(600 % 256), 1200 + 20);
  assert.equal(r.lost, 590);
});

test("duplicate sample discarded, odd packet counted", () => {
  const r = new Receiver();
  r.packet(testPacket(0), 0);
  r.packet(makePacket(9, [[1, 2, 3, 4, 5, 6]]), 2); // same counter as the last one
  r.packet(new Uint8Array(20), 4);
  assert.equal(r.duplicates, 1);
  assert.equal(r.odd, 1);
  assert.equal(r.samples, 10);
});

test("measured rate about 500 samples/s", () => {
  const r = new Receiver();
  for (let k = 0; k < 400; k++) r.packet(testPacket((k * 10) % 256), k * 20 + (k % 3)); // a little variable delay
  assert.ok(Math.abs(r.measuredRate() - 500) < 2, `measured ${r.measuredRate()}`);
});

test("1-40 Hz filter: keeps the 10 Hz alpha, removes the DC part and the 50 Hz", () => {
  const fs = 500;
  const f = new EEGFilter(fs);
  const output = [];
  for (let i = 0; i < fs * 10; i++) {
    const t = i / fs;
    output.push(f.step(1300 + 10 * Math.sin(2 * Math.PI * 10 * t) + 100 * Math.sin(2 * Math.PI * 50 * t)));
  }
  const tail = output.slice(fs * 4); // after 4 s the filter has settled
  const rms = Math.sqrt(tail.reduce((s, v) => s + v * v, 0) / tail.length);
  const mean = tail.reduce((s, v) => s + v, 0) / tail.length;
  // sine of amplitude 10 → RMS 7.07; the 50 Hz (amplitude 100) must disappear
  assert.ok(Math.abs(rms - 7.07) < 0.5, `rms ${rms}`);
  assert.ok(Math.abs(mean) < 0.5, `mean ${mean}`);
});
