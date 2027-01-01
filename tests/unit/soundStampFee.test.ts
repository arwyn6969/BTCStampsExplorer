import { assert, assertEquals } from "@std/assert";
import {
  hasSoundStampPayment,
  isSoundStamp,
  matchesSoundStampQuote,
  soundStampFee,
} from "$server/services/validation/soundStampFee.ts";

const recipient = "bc1qfixture";
const config = {
  MINTING_SERVICE_FEE: "1000",
  MINTING_SERVICE_FEE_ADDRESS: recipient,
};
const witness = new Uint8Array(22);
witness[1] = 20;

// Pure policy tests inject a script resolver in place of bitcoinjs.
function resolveScript(address: string) {
  if (address === recipient) return witness;
  if (address === "1fixture") return new Uint8Array(25);
  if (address === "bc1qmultisig") return new Uint8Array(34);
  throw new Error("Invalid mainnet checksum");
}

Deno.test("Sound Stamp detection preserves ordinary mints", () => {
  const bytes = new TextEncoder();
  const prefix = "<!doctype html><!--SoundStamp:1-->";
  assert(isSoundStamp("sound-stamp.html", bytes.encode("example")));
  assert(isSoundStamp("renamed.html", bytes.encode(prefix + "<html>")));
  assert(!isSoundStamp("recursive.html", bytes.encode("<!doctype html>")));
  assert(!isSoundStamp("other.html", bytes.encode("abc" + prefix)));
  assert(!isSoundStamp("image.png", new Uint8Array([137, 80, 78, 71])));
});

Deno.test("Sound Stamp fees fail closed on bad operator settings", () => {
  assertEquals(soundStampFee({}, resolveScript), null);
  for (
    const value of [
      "",
      "0",
      "-1",
      "293",
      "0.00001",
      "10.25",
      "1e3",
      "1500sat",
      "100000001",
    ]
  ) {
    const bad = { ...config, MINTING_SERVICE_FEE: value };
    assertEquals(soundStampFee(bad, resolveScript), null);
  }
  for (const address of ["", "bad-checksum", "bc1qmultisig"]) {
    const bad = { ...config, MINTING_SERVICE_FEE_ADDRESS: address };
    assertEquals(soundStampFee(bad, resolveScript), null);
  }
  const legacy = { ...config, MINTING_SERVICE_FEE_ADDRESS: "1fixture" };
  const amount = (sats: string) =>
    soundStampFee({ ...legacy, MINTING_SERVICE_FEE: sats }, resolveScript);
  assertEquals(amount("545"), null);
  assertEquals(amount("546")?.sats, 546);
  assertEquals(
    soundStampFee({ ...config, MINTING_SERVICE_FEE: "294" }, resolveScript)
      ?.sats,
    294,
  );
});

Deno.test("Sound Stamp estimates inherit fees, overrides must match", () => {
  const fee = soundStampFee(config, resolveScript);
  assert(fee);
  const quote = { service_fee: "1000", service_fee_address: recipient };
  assert(matchesSoundStampQuote({}, fee));
  assert(matchesSoundStampQuote(quote, fee));
  assert(matchesSoundStampQuote({ ...quote, service_fee: 1000 }, fee));
  for (const changed of [null, 0, "999", 1001, "1e3", 1000.1, ["1000"]]) {
    assert(!matchesSoundStampQuote({ ...quote, service_fee: changed }, fee));
  }
  assert(!matchesSoundStampQuote({ service_fee: 1000 }, fee));
  assert(!matchesSoundStampQuote({ service_fee_address: recipient }, fee));
  assert(
    !matchesSoundStampQuote({ ...quote, service_fee_address: "other" }, fee),
  );
});

Deno.test("Sound Stamp PSBT must contain the expected payment once", () => {
  const fee = soundStampFee(config, resolveScript);
  assert(fee);
  const data = { script: new Uint8Array(34), value: 333n };
  const payment = { script: witness.slice(), value: 1000n };
  const change = { script: new Uint8Array(22).fill(1), value: 2000n };
  assert(hasSoundStampPayment([data, payment], fee, false));
  assert(hasSoundStampPayment([data, payment, change], fee, true));
  assert(!hasSoundStampPayment([data, change], fee, true));
  assert(!hasSoundStampPayment([data, payment, payment], fee, false));
  assert(!hasSoundStampPayment([data, payment], fee, true));
  assert(!hasSoundStampPayment([], fee, false));
  const under = { ...payment, value: 999n };
  const redirected = { ...payment, script: change.script };
  assert(!hasSoundStampPayment([data, under, change], fee, true));
  assert(!hasSoundStampPayment([data, redirected], fee, false));
});
