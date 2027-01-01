import assert from "node:assert/strict";
import { test } from "node:test";
import { pack, unpack } from "../../static/sound-stamps/pack.js";
import { encode, render } from "../../static/sound-stamps/engine.js";

test("isolated unpacker restores every score byte and output sample", async () => {
  const js = "export " + unpack.toString();
  const isolated = await import("data:text/javascript," + encodeURIComponent(js));
  let seed = 17;
  const input = Float32Array.from({ length: 128231 }, (_, i) => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return Math.sin(i * .03265) + Math.sin(i * .0847) * .5 + seed / 2 ** 34;
  });
  for (const size of [240, 3072, 8192, 16384, 32768, 65536, 74237]) {
    const score = encode(input, size);
    const compact = pack(score);
    const restored = isolated.unpack(compact);
    assert.equal(restored, score);
    assert.deepEqual(render(restored), render(score));
    assert.throws(() => unpack(compact.slice(0, -4)));
    if (size >= 8192) assert.ok(compact.length + js.length < score.length);
  }
});

test("empty and truncated spectral data fail closed", () => {
  for (const bad of ["", "AAAA", "AQACAAoK", btoa("data")]) {
    assert.throws(() => pack(bad));
    assert.throws(() => unpack(bad));
  }
});
