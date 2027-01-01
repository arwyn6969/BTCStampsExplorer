import { encode, render } from "./engine.js";
import { encodeScore, playScore } from "./score.js";
import { bytes, player, limit } from "./player.js";

export function convert(spec, progress = () => {}) {
  const { mode, pcm, target, bpm, mix, cached } = spec;
  const musical = mode === "score";
  if (!(pcm instanceof Float32Array) || pcm.length < 4000 || pcm.length > 5760000) {
    throw Error("Select between 0.25 seconds and six minutes.");
  }
  if (!Number.isSafeInteger(target) || target > limit+1 || target < 4096) {
    throw Error("Choose a stamp size from 4 to 64 KB.");
  }
  // Preserve the original 8/16/32/64 KB encoder budgets. Smaller wrappers
  // translate to cheaper stamps, not silent increases in detail.
  const room = target < 8192
    ? (musical ? 2200 : 1680)
    : target - (musical ? 4972 : 4870);
  const data = cached || (musical
    ? encodeScore(pcm, room, progress, bpm)
    : encode(pcm, room, progress));
  const audio = (musical ? playScore : render)(data,...mix);
  if (audio.length !== pcm.length) throw Error("Incomplete render. Try a different size.");
  let peak = 0;
  for (const x of audio) peak=Math.max(peak,Math.abs(x));
  if (!Number.isFinite(peak) || peak < 1e-5) {
    throw Error("No audible output. Check the mix or try a different section.");
  }
  const html = player({...spec,data});
  if (bytes(html)>Math.min(target,limit)) throw Error("The player is too large. Choose a larger size.");
  return {data,audio,html};
}
