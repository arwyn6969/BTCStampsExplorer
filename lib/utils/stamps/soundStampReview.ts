import { TX_CONSTANTS } from "$lib/utils/bitcoin/minting/constants.ts";
import {
  arraysEqual,
  base64ToBytes,
} from "$lib/utils/data/binary/baseUtils.ts";
import type { NormalizedMintResponse } from "$types/api.d.ts";
import type { StampMintRequest } from "$lib/utils/stamps/mintHelpers.ts";
import type { SignPSBTResult } from "$types/src20.d.ts";
import {
  type ChainId,
  ECX_REPLAY_LOCKTIME,
  isReplayProtected,
  SEQUENCE_FINAL,
} from "$server/services/chain/chainProfile.ts";

/** The header, wallet routing attribute and this origin's /config must agree. */
export function soundStampNetworkMatches(
  chain: ChainId,
  page: ChainId,
  config: object | null | undefined,
): boolean {
  if (!config || chain !== page) return false;
  // Bitcoin's existing /config response omits CHAIN.
  return ("CHAIN" in config ? config.CHAIN : "bitcoin") === chain;
}

/** Check the unsigned PSBT on both sides before offering it to a wallet. */
export function soundStampPsbtMatches(
  chain: ChainId,
  psbt: {
    locktime: number;
    txInputs: readonly { sequence?: number | undefined }[];
  },
): boolean {
  if (chain === "bitcoin") return psbt.locktime !== ECX_REPLAY_LOCKTIME;
  return isReplayProtected({
    locktime: psbt.locktime,
    ins: psbt.txInputs.map(({ sequence }) => ({
      sequence: sequence ?? SEQUENCE_FINAL,
    })),
  });
}

/** The wallet can sign successfully even when the ECX node rejects the handoff. */
export function verifyEcxSoundStampBroadcast(result: SignPSBTResult): void {
  if (result.error) throw new Error(result.error);
  if (!result.signed || !result.txid || !/^[0-9a-f]{64}$/i.test(result.txid)) {
    throw new Error(
      "ECX broadcast unconfirmed. Check your wallet history before retrying.",
    );
  }
}

export interface StampOutput {
  value: bigint;
  script: Uint8Array;
}

/** Independently compare every output to the approved player and quote. */
export function verifySoundStamp(
  response: NormalizedMintResponse,
  request: StampMintRequest,
  inputs: StampOutput[],
  outputs: StampOutput[],
  owner: Uint8Array,
  recipient: Uint8Array,
) {
  const file = base64ToBytes(request.file);
  const fee = Number(request.service_fee);
  const change = response.change_value;
  const miner = response.est_miner_fee;
  const chunks = Math.ceil((file.length + 2) / 32);
  const dust = TX_CONSTANTS.DUST_SIZE * chunks;
  const total = dust + fee + miner;
  const count = chunks + 2 + (change > 0 ? 1 : 0);
  const bad = new Error("Transaction differs from this Sound Stamp.");
  if (
    response.is_estimate || !file.length || file.length > 65535 ||
    ![fee, change, miner, total].every(Number.isSafeInteger) ||
    fee <= 0 || change < 0 || miner <= 0 ||
    response.total_dust_value !== dust ||
    response.input_value !== total + change ||
    response.total_output_value !== dust + fee + change ||
    !inputs.length || inputs.length !== response.txDetails.length ||
    outputs.length !== count ||
    outputs[0].value !== 0n || outputs[0].script[0] !== 0x6a
  ) throw bad;

  let value = 0n;
  for (const [i, input] of inputs.entries()) {
    if (
      !arraysEqual(input.script, owner) ||
      response.txDetails[i].signingIndex !== i
    ) throw bad;
    value += input.value;
  }
  if (value !== BigInt(response.input_value)) throw bad;

  // All supported studio limits fit the two-byte OLGA length field.
  const expected = new Uint8Array(chunks * 32);
  new DataView(expected.buffer).setUint16(0, file.length);
  expected.set(file, 2);
  for (let i = 0; i < chunks; i++) {
    const out = outputs[i + 1];
    if (
      out.value !== BigInt(TX_CONSTANTS.DUST_SIZE) ||
      out.script[0] !== 0 || out.script[1] !== 32 ||
      !arraysEqual(
        out.script.subarray(2),
        expected.subarray(i * 32, (i + 1) * 32),
      )
    ) throw bad;
  }
  const payment = outputs[chunks + 1];
  if (
    payment.value !== BigInt(fee) ||
    !arraysEqual(payment.script, recipient)
  ) throw bad;
  if (change > 0) {
    const back = outputs[count - 1];
    if (back.value !== BigInt(change) || !arraysEqual(back.script, owner)) {
      throw bad;
    }
  }
  return { dust, miner, fee, total };
}
