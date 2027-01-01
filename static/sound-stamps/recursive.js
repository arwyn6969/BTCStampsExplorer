// Offline spike only. This module makes no requests and cannot mint.
// The caller must verify the parent's tip, tx and response with an ECX node.
import { bytes, inks, prefix } from "./player.js";
import { compactScore } from "./compact.js";
import { render } from "./engine.js";
import { pack, unpack } from "./pack.js";


const modes = ["score","spectral","both"];
const trim = fn => fn.toString().replace(/\n */g,"");
const spectral = trim(render).replace(/ *([=,;*|?:{}()<>&/]) */g,"$1").replace(/ ([+-]) /g,"$1");
const score = compactScore("{}").source;

// The child has no inline executable code. It supplies positional JSON only.
// Script integrity covers the exact file bytes. Keep this document disabled
// until the library has been fetched successfully.
export function library(profile="both") {
  if (!modes.includes(profile)) throw Error("Unknown player");
  const tonal = "(" + score + ")(x,...m)";
  const partials = "(" + spectral + ")(k==2?(" + trim(unpack) + ")(x):x,...m)";
  const sound = profile==="score" ? tonal : profile==="spectral" ? partials : "k?"+partials+":"+tonal;
  return `(()=>{let [k,x,c,r,...m]=JSON.parse(document.currentScript.dataset.m),p=document.querySelector('button'),a,b;
p.style.cssText='position:fixed;inset:0;border:0;background:#'+['f58af8','acf770','ffa65e','89c6ff','e7e5da'][c]+';color:#111;font:900 10vmin/1 Arial;overflow-wrap:anywhere;cursor:pointer';
let i=document.createElement('b');i.style.fontSize='26vmin';i.textContent='▶';p.prepend(i,document.createElement('br'));p.disabled=0;
p.onclick=async()=>{p.disabled=1;try{a??=new AudioContext;if(b&&a.state=='running'){await a.suspend();i.textContent='▶'}else{await a.resume();if(!b){let y=${sound},s=a.createBufferSource();s.buffer=a.createBuffer(1,y.length,16e3);s.buffer.copyToChannel(y,0);s.loop=!!r;s.connect(a.destination);s.onended=()=>{b=0;i.textContent='▶'};s.start();b=1}i.textContent='Ⅱ'}}finally{p.disabled=0}}})()`.replaceAll("\n","");
}

// Measure the proposed format without reading a wallet or inventing an issuance.
// The reference and integrity digest occupy fixed byte lengths.
export function measure(spec) {
  const sizing=template(spec," ".repeat(64)," ".repeat(51));
  return {child:bytes(sizing),parent:bytes(library())};
}

export function template({mode,data,mix,title,ink,repeat},txid,integrity){
  if(!["score","spectral"].includes(mode))throw Error("Wrong player");
  if (!Number.isInteger(ink)||!inks[ink]||typeof title!=="string"||typeof repeat!=="boolean"||
      !Array.isArray(mix)||mix.length!==3||!mix.every(x=>Number.isFinite(x)&&x>=0&&x<=1.5)) throw Error("Invalid metadata");
  let kind=0, value;
  if (mode==="score") {
    value=JSON.parse(compactScore(data).value);
    if(!value.length)throw Error("Empty score");
  } else {
    const packed=pack(data);
    kind=packed.length<data.length ? 2 : 1;
    value=kind===2 ? packed : data;
  }
  const array=[kind,value,ink,+repeat];
  if(mix.some(x=>x!==1))array.push(...mix);
  const m=JSON.stringify(array).replaceAll("&","\\u0026").replaceAll("'","\\u0027").replaceAll("<","\\u003c");
  const t=(title.trim()||"Untitled").slice(0,64).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,"")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const html=`${prefix}<meta charset=utf-8><button disabled>${t}</button><script src=/s/${txid} integrity="${integrity}" crossorigin data-m='${m}'></script>`;
  return html;
}
