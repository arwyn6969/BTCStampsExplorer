import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkEcx } from "./check-ecx.mjs";

const origin = "https://ecx.stampchain.io";
const page =
  '<html data-chain="ecx" data-pathname="/create/music"><head><title>Create a Sound Stamp | Stampchain</title></head></html>';
const map = ["classic", "music"].map((p) =>
  "<loc>" + origin + "/create/" + p + "</loc>"
).join("");
const config = {
  CHAIN: "ecx",
  MINTING_SERVICE_FEE: "7500",
  MINTING_SERVICE_FEE_ADDRESS: "fixture",
};
function fixture(change = {}) {
  let posts = 0;
  async function request(url, init) {
    assert.equal(new URL(url).origin, origin);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    const path = new URL(url).pathname;
    const serve = (body, type) =>
      new Response(body, { headers: { "Content-Type": type } });
    if (init.method === "POST") {
      posts++;
      assert.equal(path, "/api/v2/olga/mint");
      const body = JSON.parse(init.body);
      assert.equal(body.dryRun, true);
      assert.equal(body.sourceWallet, undefined);
      assert.equal(body.service_fee, 7500);
      assert.equal(body.service_fee_address, "fixture");
      const file = Buffer.from(body.file, "base64");
      assert.match(file.toString(), /^<!doctype html><!--SoundStamp:1-->/);
      const dust = 333 * Math.ceil((file.length + 2) / 32);
      return Response.json({
        is_estimate: true,
        hex: "",
        total_dust_value: dust,
        total_output_value: dust + 7500,
        est_miner_fee: 2404,
        ...change.quote,
      });
    }
    assert.equal(init.method, "GET");
    if (path === "/create/music") {
      return change.status
        ? new Response("", { status: change.status })
        : serve(change.page ?? page, "text/html");
    }
    if (path === "/config") {
      return Response.json({ ...config, ...change.config });
    }
    if (path === "/sitemap.xml") {
      return serve(change.map ?? map, "application/xml");
    }
    assert.match(path, /^\/sound-stamps\/[a-z]+\.(js|css)$/);
    const data = await readFile(
      new URL("../../static" + path, import.meta.url),
    );
    return serve(
      change.badFile === path ? "stale" : data,
      path.endsWith(".css") ? "text/css" : "text/javascript; charset=utf-8",
    );
  }
  return { request, posts: () => posts };
}

test("ECX release reads the exact static modules and requests only a wallet-free estimate", async () => {
  const f = fixture();
  const report = await checkEcx(origin, f.request);
  assert.equal(f.posts(), 1);
  assert.equal(report.outputs, 49);
  assert.equal(report.totalSzats, 26221);
});
test("ECX release refuses a missing route, stale CDN files or incorrect network before POST", async () => {
  for (
    const [patch, failure] of [
      [{ status: 404 }, /HTTP 404/],
      [{ page: page.replace("ecx", "bitcoin") }, /Music page/],
      [{ config: { CHAIN: "bitcoin" } }, /configuration/],
      [{ config: { MINTING_SERVICE_FEE: 0 } }, /fee settings/],
      [{ map: map.replace("music", "posh") }, /sitemap/],
      [{ badFile: "/sound-stamps/player.js" }, /Release mismatch/],
    ]
  ) {
    const f = fixture(patch);
    await assert.rejects(checkEcx(origin, f.request), failure);
    assert.equal(f.posts(), 0);
  }
});
test("ECX release rejects a transaction or a wrong fee in the estimate response", async () => {
  for (
    const quote of [{ hex: "deadbeef" }, { is_estimate: false }, {
      total_output_value: 1,
    }]
  ) {
    const f = fixture({ quote });
    await assert.rejects(checkEcx(origin, f.request), /estimate differs/);
    assert.equal(f.posts(), 1);
  }
});
