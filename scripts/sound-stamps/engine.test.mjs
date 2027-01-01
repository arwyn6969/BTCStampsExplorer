import assert from "node:assert/strict";
import { test } from "node:test";
import { encode, render } from "../../static/sound-stamps/engine.js";

function tone(hz, i) {
  return Math.sin(2 * Math.PI * i * hz / 16000);
}

function check(pcm, budget) {
  const updates = [];
  const data = encode(pcm, budget, (n) => updates.push(n));
  assert.match(data, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.ok(data.length <= budget);
  assert.equal(updates[0], 0);
  assert.equal(updates.at(-1), 1);
  assert.ok(updates.every((n, i) => i === 0 || n >= updates[i - 1]));
  const output = render(data);
  assert.equal(output.length, pcm.length);
  assert.ok(output.every((n) => Math.abs(n) <= 1));
  return { data, output };
}

function signalToError(source, output) {
  let peak = 0;
  for (const n of source) peak = Math.max(peak, Math.abs(n));
  let signal = 0, noise = 0;
  for (let i = 0; i < source.length; i++) {
    const v = source[i] * .9 / peak;
    signal += v * v;
    noise += (v - output[i]) ** 2;
  }
  return 10 * Math.log10(signal / noise);
}

test("the stamp's isolated synth reproduces deterministic bounded output", async () => {
  const pcm = Float32Array.from({ length: 32123 }, (_, i) =>
    tone(74, i) + .7 * tone(517, i) + .4 * tone(3148, i));
  const { data, output } = check(pcm, 4093);
  assert.equal(encode(pcm, 4093), data);
  assert.ok(signalToError(pcm, output) > 19);
  const js = "export " + render.toString();
  assert.ok(js.length < 2500);
  const isolated = await import("data:text/javascript," + encodeURIComponent(js));
  assert.deepEqual(output, isolated.render(data));
  assert.ok(render(data, 0, 0, 0).every((n) => n === 0));
  for (let j = 0; j < 3; j++) {
    const gains = [0, 0, 0];
    gains[j] = 1;
    const band = render(data, ...gains);
    const target = [74, 517, 3148][j];
    let dot = 0;
    for (let i = 0; i < band.length; i++) dot += band[i] * tone(target, i);
    assert.ok(dot / band.length > .06);
  }
});

test("noise bursts keep their timing and leave silence between them", () => {
  let seed = 42;
  const pcm = Float32Array.from({ length: 48000 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return i >= 12000 && i < 22000 ? seed / 2147483648 : 0;
  });
  for (const bytes of [3072, 8193, 16387, 65536]) {
    const { output } = check(pcm, bytes);
    assert.ok(output.slice(0, 8000).every((v) => v === 0));
    assert.ok(output.slice(13000, 21000).some((v) => Math.abs(v) > .1));
    assert.ok(output.slice(28000).every((v) => v === 0));
  }
});

test("six minutes fit even at the smallest supported data budget", () => {
  const pcm = Float32Array.from({ length: 360 * 16000 }, (_, i) => tone(351, i));
  const { output } = check(pcm, 3072);
  assert.ok(signalToError(pcm, output) > 15);
});

test("silence, tiny tails and invalid inputs", () => {
  for (const n of [1, 511, 512, 513, 16004]) {
    const pcm = new Float32Array(n);
    const { data, output } = check(pcm, 3072);
    assert.deepEqual(output, pcm);
    assert.throws(() => render(data.slice(0, -4)));
    assert.throws(() => render(data + "AAAA"));
  }
  assert.throws(() => encode(new Float32Array(), 3072));
  assert.throws(() => encode(Float32Array.of(NaN), 3072));
  assert.throws(() => encode(Float32Array.of(1), 1));
  assert.throws(() => render("AAAA"));
});
