/**
 * The network boundaries (asset availability and Counterparty composition
 * with selected UTXOs) are fixtures. The OLGA encoder, fee policy, PSBT
 * builder, bitcoinjs serialization and API responses run unmodified.
 */
import { assert, assertEquals, assertThrows } from "@std/assert";
import { stub } from "@std/testing/mock";
import * as bitcoin from "bitcoinjs-lib";
import { Buffer } from "node:buffer";
import { FileToAddressUtils } from "$lib/utils/bitcoin/encoding/fileToAddressUtils.ts";
import { arc4 } from "$lib/utils/bitcoin/minting/transactionUtils.ts";
import {
  soundStampNetworkMatches,
  soundStampPsbtMatches,
  verifyEcxSoundStampBroadcast,
  verifySoundStamp,
} from "$lib/utils/stamps/soundStampReview.ts";
import {
  ECX_REPLAY_LOCKTIME,
  SEQUENCE_FINAL,
} from "$server/services/chain/chainProfile.ts";
import { handler as config } from "$routes/config.ts";
import { handler as mint } from "$routes/api/v2/olga/mint.ts";
import { convert } from "$/static/sound-stamps/convert.js";
import {
  StampCreationService,
  StampValidationService,
} from "$server/services/stamp/index.ts";

const source = "bc1q20d2cdvy2x83h3ssrz5lgryy4c9wqxsgc749ej";
const recipient = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
// One second of a 440 Hz calibration tone through the actual studio encoder.
const { html } = convert({
  mode: "spectral",
  pcm: Float32Array.from(
    { length: 16000 },
    (_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / 16000),
  ),
  target: 16384,
  bpm: 120,
  mix: [1, 1, 1],
  title: "Sound Stamp · 🎵",
  ink: 0,
  repeat: false,
});
const requestBody = {
  sourceWallet: source,
  filename: "sound-stamp.html",
  file: Buffer.from(html).toString("base64"),
  qty: "1",
  locked: true,
  divisible: false,
  isPoshStamp: false,
  satsPerVB: 2,
  dryRun: false,
};

function issuanceFixture() {
  const tx = new bitcoin.Transaction();
  const hash = Buffer.alloc(32, 0xab);
  tx.addInput(hash, 0);
  // The builder verifies the Counterparty prefix against the pinned input.
  // This is a synthetic envelope, never submitted to a node or wallet.
  const message = arc4(hash, Buffer.from("CNTRPRTY"));
  tx.addOutput(
    bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, message]),
    0n,
  );
  const input = {
    txid: hash.toString("hex"),
    vout: 0,
    script: Buffer.from(bitcoin.address.toOutputScript(source)).toString("hex"),
    value: 500_000,
    scriptType: "P2WPKH" as const,
  };
  return { tx_hex: tx.toHex(), orderedInputs: [input] };
}

async function post(fields: Record<string, unknown> = {}) {
  const req = new Request("http://localhost/api/v2/olga/mint", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...requestBody, ...fields }),
  });
  return await mint.POST!(req, {} as never);
}

Deno.test("Sound Stamp review requires agreement with the wallet network and /config", () => {
  const ecx = { CHAIN: "ecx" };
  assert(soundStampNetworkMatches("bitcoin", "bitcoin", {}));
  assert(soundStampNetworkMatches("ecx", "ecx", ecx));
  assert(!soundStampNetworkMatches("bitcoin", "bitcoin", ecx));
  assert(!soundStampNetworkMatches("ecx", "bitcoin", ecx));
  assert(!soundStampNetworkMatches("bitcoin", "ecx", {}));
  assert(!soundStampNetworkMatches("ecx", "ecx", {}));
  assert(!soundStampNetworkMatches("ecx", "ecx", null));
  assert(!soundStampNetworkMatches("ecx", "ecx", { CHAIN: "other" }));
});

Deno.test("ECX Sound eSTAMP requires a node transaction ID after signing", () => {
  const txid = "ab".repeat(32);
  verifyEcxSoundStampBroadcast({ signed: true, txid });
  assertThrows(() => verifyEcxSoundStampBroadcast({ signed: true }));
  assertThrows(() =>
    verifyEcxSoundStampBroadcast({ signed: true, txid: "bad" })
  );
  assertThrows(() =>
    verifyEcxSoundStampBroadcast({
      signed: true,
      error: "ECX node unavailable",
    })
  );
});

Deno.test("Sound Stamp quote, unsigned PSBT and payment guard", async () => {
  const settings: Record<string, string> = {
    CHAIN: "bitcoin",
    MINTING_SERVICE_FEE: "1000",
    MINTING_SERVICE_FEE_ADDRESS: recipient,
    MINTING_SERVICE_FEE_FIXED_SATS: "800",
  };
  const originalGet = Deno.env.get.bind(Deno.env);
  const env = stub(
    Deno.env,
    "get",
    (key) => settings[key] ?? originalGet(key),
  );
  const name = stub(
    StampValidationService,
    "validateAndPrepareAssetName",
    () => Promise.resolve("A1234567890123456789"),
  );
  const compose = stub(
    StampCreationService,
    "createIssuanceTransaction",
    () => Promise.resolve(issuanceFixture()),
  );
  try {
    const response = await config.GET!(
      new Request("http://localhost/config"),
      {} as never,
    );
    const values = await response.json();
    const quote = {
      service_fee: values.MINTING_SERVICE_FEE,
      service_fee_address: values.MINTING_SERVICE_FEE_ADDRESS,
    };
    assertEquals(quote, {
      service_fee: "1000",
      service_fee_address: recipient,
    });

    // The estimator sends neither field, including for exact quotes.
    const estimate = await (await post({ dryRun: true })).json();
    assertEquals(estimate.hex, "");
    assertEquals(estimate.total_output_value, estimate.total_dust_value + 1000);

    for (const request of [{}, quote]) {
      const res = await post(request);
      const body = await res.json();
      assertEquals(res.status, 200, JSON.stringify(body));
      assertEquals(body.is_estimate, false);
      const psbt = bitcoin.Psbt.fromHex(body.hex);
      assert(soundStampPsbtMatches("bitcoin", psbt));
      assert(!soundStampPsbtMatches("ecx", psbt));
      assertEquals(psbt.inputCount, 1);
      assertEquals(body.txDetails[0].signingIndex, 0);
      const outputs = psbt.txOutputs;
      assertEquals(outputs[0].script[0], bitcoin.opcodes.OP_RETURN);
      const chunks = outputs.slice(1, -2);
      assert(chunks.length > 0);
      assert(chunks.every((out) => out.value === 333n));
      const decoded = FileToAddressUtils.addressesToHex(
        chunks.map((out) => bitcoin.address.fromOutputScript(out.script)),
      );
      assertEquals(Buffer.from(decoded, "hex").toString("utf8"), html);
      assertEquals(outputs.at(-2)?.address, recipient);
      assertEquals(outputs.at(-2)?.value, 1000n);
      assertEquals(outputs.at(-1)?.address, source);
      assertEquals(
        body.input_value - body.change_value,
        chunks.length * 333 + body.est_miner_fee + 1000,
      );
      const review = () =>
        verifySoundStamp(
          body,
          { ...requestBody, ...quote },
          psbt.data.inputs.map((input) => input.witnessUtxo!),
          outputs,
          bitcoin.address.toOutputScript(source),
          bitcoin.address.toOutputScript(recipient),
        );
      assertEquals(review().total, body.input_value - body.change_value);
      // An altered chunk with identical size and total must still fail.
      outputs[1].script[5] ^= 1;
      assertThrows(review);
    }

    const attempts = compose.calls.length;
    for (
      const bad of [
        { ...quote, service_fee: 0 },
        { ...quote, service_fee_address: source },
        { filename: "renamed.html", service_fee: 800 },
      ]
    ) {
      assertEquals((await post(bad)).status, 400);
    }
    settings.MINTING_SERVICE_FEE = "";
    assertEquals((await post()).status, 503);
    assertEquals(compose.calls.length, attempts);

    // General OLGA mints are unaffected even when music sales are disabled.
    const plain = await post({
      filename: "plain.html",
      file: btoa("<html><body>Other</body></html>"),
      service_fee: 0,
      dryRun: true,
    });
    assertEquals(plain.status, 200);

    // Simulate a regression where the builder pays the wrong amount.
    settings.MINTING_SERVICE_FEE = "1000";
    const build = StampCreationService.createStampIssuance.bind(
      StampCreationService,
    );
    const broken = stub(
      StampCreationService,
      "createStampIssuance",
      (params) => build({ ...params, service_fee: 999 }),
    );
    try {
      const refused = await post(quote);
      assertEquals(refused.status, 503);
      assert(!("hex" in await refused.json()));
    } finally {
      broken.restore();
    }
  } finally {
    compose.restore();
    name.restore();
    env.restore();
  }
});

Deno.test("ECX Sound eSTAMP uses its own quote and requires a replay-protected PSBT", async () => {
  const ecxRecipient = bitcoin.payments.p2wpkh({
    hash: new Uint8Array(20).fill(5),
  }).address!;
  const settings: Record<string, string> = {
    CHAIN: "ecx",
    ECX_BROADCAST_ENABLED: "false",
    MINTING_SERVICE_FEE: "2500",
    MINTING_SERVICE_FEE_ADDRESS: ecxRecipient,
    MINTING_SERVICE_FEE_FIXED_SATS: "800",
  };
  const originalGet = Deno.env.get.bind(Deno.env);
  const env = stub(Deno.env, "get", (key) => settings[key] ?? originalGet(key));
  const name = stub(
    StampValidationService,
    "validateAndPrepareAssetName",
    () => Promise.resolve("A1234567890123456789"),
  );
  const compose = stub(
    StampCreationService,
    "createIssuanceTransaction",
    () => Promise.resolve(issuanceFixture()),
  );
  try {
    const response = await config.GET!(
      new Request("http://localhost/config"),
      {} as never,
    );
    const values = await response.json();
    assert(soundStampNetworkMatches("ecx", "ecx", values));
    const quote = {
      service_fee: values.MINTING_SERVICE_FEE,
      service_fee_address: values.MINTING_SERVICE_FEE_ADDRESS,
    };
    assertEquals(quote, {
      service_fee: "2500",
      service_fee_address: ecxRecipient,
    });

    // The flag is a local fixture. No wallet, node or broadcast is involved.
    const estimate = await (await post({ dryRun: true })).json();
    assertEquals(estimate.hex, "");
    assertEquals(estimate.total_output_value, estimate.total_dust_value + 2500);
    const attempts = compose.calls.length;
    assertEquals((await post(quote)).status, 503);
    settings.ECX_BROADCAST_ENABLED = "true";
    assertEquals(
      (await post({ ...quote, service_fee_address: recipient })).status,
      400,
    );
    settings.MINTING_SERVICE_FEE_ADDRESS = "";
    assertEquals((await post()).status, 503);
    assertEquals(compose.calls.length, attempts);
    settings.MINTING_SERVICE_FEE_ADDRESS = ecxRecipient;

    const res = await post(quote);
    const body = await res.json();
    assertEquals(res.status, 200, JSON.stringify(body));
    const psbt = bitcoin.Psbt.fromHex(body.hex);
    assertEquals(psbt.locktime, ECX_REPLAY_LOCKTIME);
    assert(soundStampPsbtMatches("ecx", psbt));
    assert(!soundStampPsbtMatches("bitcoin", psbt));
    assertEquals(psbt.txOutputs.at(-2)?.address, ecxRecipient);
    assertEquals(psbt.txOutputs.at(-2)?.value, 2500n);
    assertEquals(psbt.txOutputs.at(-1)?.address, source);
    const bill = verifySoundStamp(
      body,
      { ...requestBody, ...quote },
      psbt.data.inputs.map((input) => input.witnessUtxo!),
      psbt.txOutputs,
      bitcoin.address.toOutputScript(source),
      bitcoin.address.toOutputScript(ecxRecipient),
    );
    assertEquals(bill.total, body.input_value - body.change_value);
    psbt.setInputSequence(0, SEQUENCE_FINAL);
    assert(!soundStampPsbtMatches("ecx", psbt));

    // Simulate the builder losing its marker. Do not return a signable PSBT.
    const build = StampCreationService.createStampIssuance.bind(
      StampCreationService,
    );
    const broken = stub(
      StampCreationService,
      "createStampIssuance",
      async (params) => {
        const result = await build(params);
        const unsafe = bitcoin.Psbt.fromHex(result.hex!);
        unsafe.setLocktime(0);
        return { ...result, hex: unsafe.toHex() };
      },
    );
    try {
      const refused = await post(quote);
      assertEquals(refused.status, 503);
      assert(!("hex" in await refused.json()));
    } finally {
      broken.restore();
    }
  } finally {
    compose.restore();
    name.restore();
    env.restore();
  }
});
