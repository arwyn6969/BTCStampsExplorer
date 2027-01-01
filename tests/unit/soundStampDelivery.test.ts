import { assert, assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { Buffer } from "node:buffer";
import { handler } from "$routes/s/[...id].tsx";
import { setChainEnvForTesting } from "$server/services/chain/chainProfile.ts";
import { StampService } from "$server/services/stampService.ts";
import { library, template } from "$/static/sound-stamps/recursive.js";
import { convert } from "$/static/sound-stamps/convert.js";

const id = "ab".repeat(32);
const player = library();
const url = new URL("/s/" + id, "https://ecx.stampchain.io");

// Substitute only the indexed record. Exercise real base64/UTF-8 decoding,
// script rewriting, the stamp response helper and the public /s/ handler.
async function serve(chain: "ecx" | "bitcoin", body: string, mime: string) {
  const restore = setChainEnvForTesting({
    get: (key) => key === "CHAIN" ? chain : undefined,
  });
  const file = stub(StampService, "getStampFile", (identifier: string) => {
    assertEquals(identifier, id);
    return Promise.resolve({
      status: 200,
      body: Buffer.from(body).toString("base64"),
      tx_hash: id,
      stamp_url: url.href,
      headers: { "Content-Type": mime },
    });
  });
  try {
    return await handler.GET!(new Request(url), {
      params: { id },
      url,
      state: { baseUrl: url.origin },
    } as never);
  } finally {
    file.restore();
    restore();
  }
}

Deno.test("ECX /s/ preserves the pinned JS bytes and allows only anonymous script reads", async () => {
  for (const mime of ["text/javascript", "application/javascript"]) {
    const res = await serve("ecx", player, mime);
    assertEquals(res.status, 200);
    assertEquals(
      res.headers.get("content-type"),
      "text/javascript; charset=utf-8",
    );
    assertEquals(res.headers.get("access-control-allow-origin"), "*");
    assertEquals(res.headers.get("access-control-allow-credentials"), null);
    assertEquals(res.headers.get("set-cookie"), null);
    assertEquals(
      res.headers.get("cross-origin-resource-policy"),
      "cross-origin",
    );
    assertEquals(res.headers.get("x-content-type-options"), "nosniff");
    assert(res.headers.get("cache-control")?.includes("no-transform"));
    assertEquals(
      new Uint8Array(await res.arrayBuffer()),
      new TextEncoder().encode(player),
    );
  }
  for (
    const [chain, body] of [["bitcoin", player], ["ecx", player + " "]] as const
  ) {
    const res = await serve(chain, body, "text/javascript");
    assertEquals(res.headers.get("access-control-allow-origin"), null);
    assertEquals(await res.text(), body);
  }
});

Deno.test("ECX /s/ keeps both playable HTML formats and the recursive integrity pin", async () => {
  const spec = {
    pcm: Float32Array.from(
      { length: 16000 },
      (_, i) => .2 * Math.sin(2 * Math.PI * 440 * i / 16000),
    ),
    title: "Audio · Å 🎵",
    mode: "score",
    target: 4096,
    repeat: false,
    ink: 1,
    mix: [1, 1, 1],
  };
  const { data, html } = convert(spec);
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(player),
  );
  const integrity = "sha256-" + Buffer.from(hash).toString("base64");
  const child = template({ ...spec, data }, id, integrity);
  for (const original of [html, child]) {
    const res = await serve("ecx", original, "text/html");
    assertEquals(res.status, 200);
    assertEquals(res.headers.get("content-type"), "text/html; charset=utf-8");
    assertEquals(res.headers.get("access-control-allow-origin"), null);
    assertEquals(res.headers.get("x-frame-options"), "SAMEORIGIN");
    const rendered = await res.text();
    assert(rendered.includes(spec.title));
    assertEquals(rendered.replace(' data-cfasync="false"', ""), original);
    if (original === child) {
      assert(rendered.includes("src=/s/" + id));
      assert(rendered.includes('integrity="' + integrity + '" crossorigin'));
    }
  }
});
