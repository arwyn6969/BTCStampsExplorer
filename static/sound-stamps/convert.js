import { encode, render } from "./engine.js";
import { encodeScore, playScore } from "./score.js";
import { bytes, player, limit } from "./player.js";

export function convert(spec, progress = () => {}) {
  const { mode, pcm, target, bpm, mix, cached } = spec;
  const musical = mode === "score";
  if (!(pcm instanceof Float32Array) || pcm.length < 4000 || pcm.length > 5760000) {
    throw Error("Select between 0.25 seconds and six minutes.");
  }
  const empty = musical ? "{}" : "";
  // Reserve the complete player and room to change the title and mix.
  const room = target - bytes(player({...spec,title:"",data:empty})) - 440;
  if (!Number.isSafeInteger(target) || target > limit || room < 3072) {
    throw Error("Choose a larger file size.");
  }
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
  if (bytes(html)>target) throw Error("The player is too large. Choose a larger size.");
  return {data,audio,html};
}
