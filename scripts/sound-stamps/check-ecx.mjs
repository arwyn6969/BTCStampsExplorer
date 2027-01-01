// Check the public ECX surface against this checkout. The only POST is an
// estimate without a wallet. There is no signing, registration or relay path.
import { Buffer } from "node:buffer";
import { readdir, readFile } from "node:fs/promises";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { convert } from "../../static/sound-stamps/convert.js";
import { cost } from "../../static/sound-stamps/player.js";
import { exportPlayer } from "../../static/sound-stamps/shared.js";

const production = "https://ecx.stampchain.io";
const source = new URL("../../static/sound-stamps/", import.meta.url);
function check(ok, message) {
  if (!ok) throw new Error(message);
}

export async function checkEcx(host = production, request = fetch) {
  const origin = new URL(host);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname);
  check(
    origin.href === origin.origin + "/" &&
      (origin.protocol === "https:" || (local && origin.protocol === "http:")),
    "Use a plain HTTPS origin or a local HTTP origin.",
  );

  async function read(path, type, payload) {
    const res = await request(origin.origin + path, {
      method: payload ? "POST" : "GET",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      ...(payload && {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
      }),
    });
    check(
      res.status === 200 && !res.redirected,
      path + " returned HTTP " + res.status,
    );
    const mime = res.headers.get("content-type")?.split(";")[0].trim()
      .toLowerCase();
    check(type.includes(mime), path + " has an unexpected content type.");
    const chain = res.headers.get("x-chain");
    check(
      !chain || chain.toLowerCase() === "ecx",
      path + " identifies another chain.",
    );
    return res;
  }

  const page = await (await read("/create/music", ["text/html"])).text();
  const root = page.match(/<html\b[^>]*>/i)?.[0] || "";
  check(
    /\bdata-chain=["']ecx["']/.test(root) &&
      /\bdata-pathname=["']\/create\/music["']/.test(root) &&
      /<title[^>]*>[^<]*Sound Stamp/i.test(page),
    "Expected the ECX Music page.",
  );
  const json = ["application/json"];
  const config = await (await read("/config", json)).json();
  check(config.CHAIN === "ecx", "ECX configuration is missing.");
  const fee = Number(config.MINTING_SERVICE_FEE);
  const recipient = config.MINTING_SERVICE_FEE_ADDRESS;
  check(
    Number.isSafeInteger(fee) && fee > 0 && fee <= 100000000 &&
      typeof recipient === "string" && recipient.length > 0,
    "Check ECX service fee settings.",
  );
  const map =
    await (await read("/sitemap.xml", ["text/xml", "application/xml"])).text();
  const paths = Array.from(
    map.matchAll(/<loc>([^<]+)<\/loc>/g),
    (m) => new URL(m[1]),
  );
  const has = (path) => paths.some((u) => u.pathname === path);
  check(
    has("/create/music") && has("/create/classic") &&
      !has("/create/recursive") && !has("/create/posh") &&
      (origin.origin !== production ||
        paths.every((u) => u.origin === production)),
    "Check ECX sitemap routes, domain or cache.",
  );

  // Renderer serialization depends on the exact source text. An older file
  // in the CDN or a JS rewrite changes the bytes even with an HTTP 200.
  const files = (await readdir(source)).filter((f) => /\.(js|css)$/.test(f));
  for (const file of files) {
    const mime = file.endsWith(".css")
      ? ["text/css"]
      : ["text/javascript", "application/javascript"];
    const response = await read("/sound-stamps/" + file, mime);
    const expected = await readFile(new URL(file, source));
    check(
      expected.equals(Buffer.from(await response.arrayBuffer())),
      "Release mismatch in " + file,
    );
  }
  await exportPlayer();
  const { html } = convert({
    pcm: Float32Array.from(
      { length: 32000 },
      (_, i) => .3 * Math.sin(2 * Math.PI * 440 * i / 16000),
    ),
    title: "ECX playback test",
    mode: "score",
    mix: [1, 1, 1],
    ink: 1,
    target: 4096,
    repeat: false,
  });
  const file = Buffer.from(html);
  const { dust, outputs } = cost(file.length, 1);
  const estimate = await (await read("/api/v2/olga/mint", json, {
    dryRun: true,
    filename: "sound-stamp.html",
    file: file.toString("base64"),
    qty: "1",
    locked: true,
    divisible: false,
    satsPerVB: 1,
    service_fee: fee,
    service_fee_address: recipient,
  })).json();
  check(
    estimate.is_estimate === true && estimate.hex === "" &&
      estimate.total_dust_value === dust &&
      estimate.total_output_value === dust + fee &&
      Number.isSafeInteger(estimate.est_miner_fee) &&
      estimate.est_miner_fee > 0,
    "ECX estimate differs from the test file or configured fee.",
  );
  return {
    origin: origin.origin,
    files: files.length,
    bytes: file.length,
    outputs,
    dust,
    service: fee,
    miner: estimate.est_miner_fee,
    totalSzats: fee + dust + estimate.est_miner_fee,
  };
}

if (
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(await checkEcx(process.argv[2]));
    console.log(
      "ECX page, public files and dry run passed. Signing, relay and indexing remain untested.",
    );
  } catch (error) {
    console.error("ECX release check failed.", error.message);
    process.exitCode = 1;
  }
}
