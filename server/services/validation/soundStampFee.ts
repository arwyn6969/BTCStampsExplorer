import { MAX_SERVICE_FEE_SATS } from "$server/services/validation/serviceFeeInput.ts";

const marker = new TextEncoder().encode("<!doctype html><!--SoundStamp:1-->");

/** Recognise our exports even if the user renamed the download. */
export function isSoundStamp(name: unknown, bytes: Uint8Array): boolean {
  return name === "sound-stamp.html" ||
    marker.every((byte, index) => bytes[index] === byte);
}

interface SoundStampFee {
  sats: number;
  address: string;
  script: Uint8Array;
}

function wholeSats(value: unknown): number {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^\d+$/.test(value))
  ) return 0;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_SERVICE_FEE_SATS ? n : 0;
}

/**
 * The public /config values are the quote users see. Never substitute
 * MINTING_SERVICE_FEE_FIXED_SATS or trust a client-supplied recipient here.
 * Pass bitcoin.address.toOutputScript for mainnet checksum validation.
 */
export function soundStampFee(
  config: {
    MINTING_SERVICE_FEE?: string | undefined;
    MINTING_SERVICE_FEE_ADDRESS?: string | undefined;
  },
  toScript: (address: string) => Uint8Array,
): SoundStampFee | null {
  const sats = wholeSats(config.MINTING_SERVICE_FEE);
  const address = config.MINTING_SERVICE_FEE_ADDRESS;
  if (!sats || !address) return null;
  try {
    const script = toScript(address);
    // Match supported mint recipients and Bitcoin Core's default
    // GetDustThreshold for P2PKH and P2WPKH respectively.
    const legacy = address.startsWith("1") && script.length === 25;
    const witness = address.startsWith("bc1q") && script.length === 22;
    if ((!legacy && !witness) || sats < (legacy ? 546 : 294)) return null;
    return { sats, address, script };
  } catch {
    return null;
  }
}

/** The estimate adapter omits both fields, even for exact PSBT estimates. */
export function matchesSoundStampQuote(
  body: { service_fee?: unknown; service_fee_address?: unknown },
  fee: SoundStampFee,
): boolean {
  if (
    body.service_fee === undefined && body.service_fee_address === undefined
  ) {
    return true;
  }
  return wholeSats(body.service_fee) === fee.sats &&
    body.service_fee_address === fee.address;
}

/** Check the builder's fee output after OLGA data and before any change. */
export function hasSoundStampPayment(
  outputs: readonly { value: bigint; script: Uint8Array }[],
  fee: SoundStampFee,
  hasChange: boolean,
): boolean {
  const position = outputs.length - (hasChange ? 2 : 1);
  const payment = outputs[position];
  if (!payment || payment.value !== BigInt(fee.sats)) return false;
  const matches = (script: Uint8Array) =>
    script.length === fee.script.length &&
    fee.script.every((byte, index) => script[index] === byte);
  return matches(payment.script) &&
    !outputs.some(({ script }, i) => i < position && matches(script));
}
