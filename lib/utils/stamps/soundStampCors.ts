// Reviewed, byte-exact release of the unbundled Sound eSTAMP renderer.
// Keep these invariants independent of browser and bundler serialization.
const PLAYER_BYTES = 3659;
const PLAYER_DIGEST =
  "580e828d753667a9f8b58e9b9b6c54d49588c30201ee7fe7d73727ef1e83a1ee";

// An allow-scripts iframe has an opaque origin. Its SRI script needs an
// anonymous CORS response. Only the public player can opt in, without
// changing the sandbox, enabling credentials or trusting user-controlled JS.
export async function reviewedEcxPlayer(
  chain: "ecx" | "bitcoin",
  url: URL,
  response: Response,
): Promise<string | null> {
  if (
    chain !== "ecx" || url.search ||
    !/^\/s\/(?!0{64}$)[a-f0-9]{64}$/.test(url.pathname) ||
    response.status !== 200 || response.redirected ||
    !/^(?:application|text)\/javascript(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/i
      .test(response.headers.get("content-type") ?? "")
  ) return null;

  // getStampFile returns a bounded, in-memory stamp. Leave its original
  // body available if it turns out to be another JavaScript stamp.
  const bytes = await response.clone().arrayBuffer();
  if (bytes.byteLength !== PLAYER_BYTES) return null;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const fingerprint = Array.from(digest, (b) => b.toString(16).padStart(2, "0"))
    .join("");
  return fingerprint === PLAYER_DIGEST ? new TextDecoder().decode(bytes) : null;
}
