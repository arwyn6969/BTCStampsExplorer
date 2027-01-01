// Offline fixtures only. No indexer or wallet is contacted here.
import { bytes, cost, limit } from "../../static/sound-stamps/player.js";
import { library, template } from "../../static/sound-stamps/recursive.js";
const text = new TextEncoder();

async function sri(source) {
  const digest = await crypto.subtle.digest("SHA-256",text.encode(source));
  return "sha256-"+btoa(String.fromCharCode(...new Uint8Array(digest)));
}

// Evidence from outside this spike is mandatory. No default transaction ID.
export async function song(spec, parent, profile="both", rate=1) {
  const {mode}=spec;
  if (!["score","spectral"].includes(mode) || profile!=="both" && mode!==profile) throw Error("Wrong player");
  const js=library(profile);
  if (parent?.chain!=="ecx" || !Number.isSafeInteger(parent.block) || parent.block<973728 ||
      typeof parent.txid!=="string" || !/^[\da-f]{64}$/.test(parent.txid) || /^0+$/.test(parent.txid) ||
      !["text/javascript","application/javascript"].includes(parent.mime) || parent.body!==js) {
    throw Error("Expected an indexed native ECX player with matching bytes and JS MIME");
  }
  const html=template(spec,parent.txid,await sri(js));
  if(bytes(html)>limit)throw Error("Song too large");
  return {html,js,child:{bytes:bytes(html),...cost(bytes(html),rate)},player:{bytes:bytes(js),...cost(bytes(js),rate)}};
}
