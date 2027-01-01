// All bytes needed for playback, including the synthesizer, live in the HTML.
// Only our two fixed renderers are included. Uploaded text never becomes code.
import { render } from "./engine.js";
import { compactScore } from "./compact.js";
import { pack, unpack } from "./pack.js";

export const prefix = "<!doctype html><!--SoundStamp:1-->";
export const bytes = text => new TextEncoder().encode(text).length;
export const inks = ["#f58af8", "#acf770", "#ffa65e", "#89c6ff", "#e7e5da"];
export const limit = 65535;
export function cost(size, rate = 1) {
  // One native SegWit input and change. The wallet supplies the final quote.
  const outputs = Math.ceil((size + 2) / 32);
  const dust = outputs * 333;
  const miner = Math.ceil((192 + 43 * outputs) * rate);
  return { outputs, dust, miner, subtotal: dust + miner };
}

// Shrink only these known, fixed functions. No user input is ever JS source.
const decode = unpack.toString().replace(/\n */g,"");
const spectral = render.toString()
  .replace(/\n */g,"").replace(/ *([=,;*|?:{}()<>&/]) */g,"$1")
  .replace(/ ([+-]) /g,"$1");
const dec = "(" + decode + ")(";
let lastData, lastMusic;
function musicFor(mode,data) {
  if (mode==="score") {
    const {source,value}=compactScore(data);
    return {source,value,music:bytes(value)};
  }
  // Avoid re-running the packer when only the title, ink or artwork changes.
  if (lastMusic && lastData===data) return lastMusic;
  if (!/^[a-zA-Z0-9+/]*={0,2}$/.test(data)) throw Error("Invalid audio data.");
  let value=JSON.stringify(data),music=value.length;
  if (data.length>=3072) {
    const packed=JSON.stringify(pack(data));
    if (packed.length+dec.length+1<value.length) {
      value=dec+packed+")";
      music=packed.length;
    }
  }
  lastData=data;
  return lastMusic={source:spectral,value,music};
}

// Exports contain no images, samples, external URLs or separate downloads.
// Return exact byte counts, including UTF-8 text and optional decoder code.
export function buildPlayer({mode, data, mix, title, ink, repeat, vinyl=false}) {
  const {source,value,music}=musicFor(mode,data);
  const name = (title.trim() || "Untitled").slice(0,64)
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,"")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const color = inks[ink] || inks[0];
  const levels = mix.map(n => Number.isFinite(n) ? Math.max(0, Math.min(1.5,n)) : 1);
  if(levels.length !== 3 || /<\/script/i.test(source)) throw Error("Invalid synth");
  const tally=html=>{
    const total=bytes(html), synth=bytes(source)+bytes(value)-music;
    return {html,total,music,synth,player:total-music-synth};
  };
  // A single native button and Web Audio. The label doubles as the cover.
  // Suspend the one context to pause without an on-chain timeline or timer.
  if(!vinyl) return tally(`${prefix}<meta charset=utf-8><button id=p style="position:fixed;inset:0;border:0;background:${color};color:#111;font:900 10vmin/1 Arial;overflow-wrap:anywhere;cursor:pointer"><b id=i style="font-size:26vmin">▶</b><br>${name}</button><script>let a,b;p.onclick=async()=>{p.disabled=1;try{a??=new AudioContext;if(b&&a.state=='running'){await a.suspend();i.textContent='▶'}else{await a.resume();if(!b){let y=(${source})(${value}${levels.every(x=>x===1)?"":","+levels}),s=a.createBufferSource();s.buffer=a.createBuffer(1,y.length,16e3);s.buffer.copyToChannel(y,0);${repeat?"s.loop=1;":""}s.connect(a.destination);${repeat?"":"s.onended=()=>{b=0;i.textContent='▶'};"}s.start();b=1}i.textContent='Ⅱ'}}finally{p.disabled=0}}</script>`);
  let serial = 0;
  for (let i=0;i<data.length;i++) serial=(serial*31+data.charCodeAt(i))>>>0;
  const number = serial.toString(16).padStart(8,"0").toUpperCase();
  return tally(`${prefix}<html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${name}</title>
<style>
body{margin:0;display:grid;place-items:center;height:100dvh;background:#101012}
button{height:100vmin;aspect-ratio:1;border:0;cursor:pointer;background:${color};color:#101012;padding:6vmin;display:grid;grid-template-rows:7% 68% 16% 2% 7%;font:bold 3.4vmin monospace;text-align:left;mask:radial-gradient(circle,#0000 1.4vmin,#000 1.6vmin) 0 50vmin/5vmin 100vmin,radial-gradient(circle,#0000 1.4vmin,#000 1.6vmin) 50vmin 0/100vmin 5vmin;mask-composite:intersect;background-image:repeating-linear-gradient(105deg,#0000 0 3px,#fff1 4px)}
span{display:flex;justify-content:space-between}i{place-self:center;width:56vmin;aspect-ratio:1;box-shadow:0 1vmin 2vmin #0007,inset 0 0 0 1vmin #111;border-radius:50%;background:radial-gradient(circle,${color} 2%,#222 2.5% 4%,${color} 4.5% 25%,#141214 26% 29%,transparent 30%),repeating-radial-gradient(#0009 0 .16vmin,transparent .3vmin .73vmin),repeating-conic-gradient(#121015,#444148 12deg,#16151b 41deg,#19171c 55deg,#89838a 76deg,#101013 92deg,#323037 120deg,#111015 180deg);animation:r 3s linear infinite paused}
@keyframes r{to{transform:rotate(360deg)}}strong{font:900 7vmin/1.5 Arial;letter-spacing:-.35vmin;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0;width:88vmin}div{background:#1114}b{display:block;background:#111;height:100%;width:0}small{font:inherit;align-self:end}
</style></head><body><button><span>SOUND STAMP<em>${number}</em></span><i></i><strong>${name}</strong><div><b></b></div><small>▶ PLAY</small></button>
<script>
const score=${value};
const synth=${source};
const q=s=>document.querySelector(s),p=q('button'),d=q('small'),v=q('i');
let a,b,t,o=0,n=0,raf;
function stop(){cancelAnimationFrame(raf);if(b){b.onended=null;b.stop();b=null}v.style.animationPlayState='paused';d.textContent='▶ PLAY'}
function frame(){if(!b)return;o=(a.currentTime-t)%n;q('b').style.width=o/n*100+'%';d.textContent='Ⅱ '+Math.floor(o/60)+':'+String(o%60|0).padStart(2,0);raf=requestAnimationFrame(frame)}
p.onclick=async()=>{if(b)return stop();p.disabled=true;try{a??=new AudioContext;await a.resume();if(!n){let x=synth(score,${levels});n=x.length/16000;v.buffer=a.createBuffer(1,x.length,16000);v.buffer.copyToChannel(x,0)}b=a.createBufferSource();b.buffer=v.buffer;b.loop=${!!repeat};b.connect(a.destination);b.onended=()=>{stop();o=0;q('b').style.width='0'};t=a.currentTime-o;b.start(0,o);v.style.animationPlayState='running';frame()}catch{d.textContent='RETRY PLAYBACK'}p.disabled=false}
</script></body></html>`);
}

export function player(spec) {
  return buildPlayer(spec).html;
}
