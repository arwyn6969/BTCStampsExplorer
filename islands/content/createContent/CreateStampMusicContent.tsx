import { useEffect, useRef, useState } from "preact/hooks";
import { address, Psbt, Transaction } from "bitcoinjs-lib";
import { useStampMint } from "$lib/hooks/useStampMint.ts";
import {
  MAX_STAMP_FILE_BYTES,
  type StampMintRequest,
  textToBase64,
  utf8ByteLength,
} from "$lib/utils/stamps/mintHelpers.ts";
import { verifySoundStamp } from "$lib/utils/stamps/soundStampReview.ts";
import { parseServiceFeeSats } from "$lib/utils/performance/fees/fee-estimation-utils.ts";
import type { NormalizedMintResponse } from "$types/api.d.ts";
import {
  CreateStampLayout,
  StampCpidToggleRow,
  StampMintPanel,
} from "$islands/content/createContent/CreateStampBase.tsx";

function confirmSpend(
  response: NormalizedMintResponse,
  request: StampMintRequest,
) {
  if (!request.sourceWallet || !request.service_fee_address) return false;
  const psbt = Psbt.fromHex(response.hex);
  const inputs = psbt.data.inputs.map((input, i) => {
    if (input.witnessUtxo) return input.witnessUtxo;
    if (input.nonWitnessUtxo) {
      const tx = Transaction.fromBuffer(input.nonWitnessUtxo);
      return tx.outs[psbt.txInputs[i].index];
    }
    throw new Error("Could not verify funding inputs.");
  });
  const bill = verifySoundStamp(
    response,
    request,
    inputs,
    psbt.txOutputs,
    address.toOutputScript(request.sourceWallet),
    address.toOutputScript(request.service_fee_address),
  );
  return globalThis.confirm([
    "Publish this Sound Stamp permanently on Bitcoin?",
    `Editions ${request.qty} · ${request.locked ? "Locked" : "Unlocked"}`,
    `Data outputs ${bill.dust} sats`,
    `Mining fee ${bill.miner} sats`,
    `Stampchain fee ${bill.fee} sats to ${request.service_fee_address}`,
    `Total spend ${bill.total.toLocaleString("en-US")} sats`,
    "Your wallet will ask you to sign and broadcast.",
  ].join("\n"));
}

interface ReviewProps {
  html: string;
  onEdit: () => void;
  onSuccess: () => void;
}

// Mount only after the user authorises sending the HTML for fee estimation.
function Review({ html, onEdit, onSuccess }: ReviewProps) {
  const size = utf8ByteLength(html);
  const mint = useStampMint({
    variant: "classic",
    payload: {
      file: textToBase64(html),
      filename: "sound-stamp.html",
      fileSize: size,
    },
    reviewTransaction: confirmSpend,
    onSuccess,
  });
  const fee = parseServiceFeeSats(mint.config?.MINTING_SERVICE_FEE);
  const ready = fee > 0 && !!mint.config?.MINTING_SERVICE_FEE_ADDRESS;
  return (
    <div class="w-full">
      <button
        type="button"
        disabled={mint.isSubmitting}
        class="mt-4 text-color-primary-400"
        onClick={onEdit}
      >
        Back to editor
      </button>
      <CreateStampLayout
        title="SOUND STAMP"
        sidebar={ready
          ? (
            <StampMintPanel
              mint={mint}
              cpidRow={<StampCpidToggleRow mint={mint} />}
              fileType="text/html"
              fileSize={size}
            />
          )
          : (
            <p role="status">
              {mint.isConfigLoading
                ? "Checking service fee…"
                : "Paid minting is unavailable. You can still export HTML."}
            </p>
          )}
      >
        <div class="flex flex-col items-center justify-center h-full gap-3 p-5">
          <iframe
            class="w-full aspect-square max-w-[420px] min-h-0"
            sandbox="allow-scripts"
            title="Sound Stamp to be published"
            srcDoc={html}
          />
          <p>
            {size.toLocaleString("en-US")} bytes · Bitcoin
            {ready && ` · ${fee.toLocaleString("en-US")} sats service fee`}
          </p>
        </div>
      </CreateStampLayout>
    </div>
  );
}

export function CreateStampMusicContent() {
  const container = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const parent = container.current;
    if (!parent) return;
    // Keep the renderer's source intact for the self-contained export.
    // Loading as a static module avoids Fresh bundler transforms.
    const studio = document.createElement("sound-studio");
    studio.setAttribute("native", "");
    const script = document.createElement("script");
    script.type = "module";
    script.src = "/sound-stamps/studio.js";
    script.onerror = () => setMessage("Could not load the studio. Refresh.");
    const onQuote = (event: Event) => {
      const value: unknown = (event as CustomEvent).detail;
      if (
        typeof value !== "string" ||
        !value.startsWith("<!doctype html><!--SoundStamp:1-->") ||
        utf8ByteLength(value) > Math.min(MAX_STAMP_FILE_BYTES, 65535)
      ) {
        setMessage("Invalid player. Try encoding again.");
        return;
      }
      setMessage("");
      setHtml(value);
      parent.scrollIntoView({ block: "start" });
    };
    studio.addEventListener("soundstampquote", onQuote);
    parent.append(studio, script);
    return () => {
      studio.removeEventListener("soundstampquote", onQuote);
      studio.remove();
      script.remove();
    };
  }, []);

  return (
    <div class="w-full pt-5">
      {message && <p role="status">{message}</p>}
      <div ref={container} hidden={!!html} />
      {html && (
        <Review
          html={html}
          onEdit={() => setHtml("")}
          onSuccess={() => {
            setHtml("");
            setMessage("Submitted. Check wallet history before minting again.");
          }}
        />
      )}
    </div>
  );
}
