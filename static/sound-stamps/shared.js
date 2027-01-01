// Shared ECX player v1. The release digest pins the unbundled source. A Worker
// must never derive this digest from Function.toString() after bundling.
import { bytes, limit, prefix } from "./player.js";
import { library, template } from "./recursive.js";

export const PLAYER_SHA256="580e828d753667a9f8b58e9b9b6c54d49588c30201ee7fe7d73727ef1e83a1ee";
export const PLAYER_BYTES=3659;
const FORK_HEIGHT=973728;
const FORK_HASH="0000000000000001441a6a4ae49d679d4a30581db3e3eaeeb2fba5da6dc146ed";
const ECX="https://ecx.stampchain.io";
const explorers=["https://explorer.ecash.com/api","https://esplora.ecash.ninja"];
const verified=new WeakMap();
const activeMs=120000;
const encoder=new TextEncoder();
const decoder=new TextDecoder("utf-8",{fatal:true});
const isId=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const check=(ok,msg="Invalid ECX player evidence.")=>{if(!ok)throw Error(msg);};
const unhex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const hex=a=>Array.from(a,b=>b.toString(16).padStart(2,"0")).join("");
const sha=async a=>new Uint8Array(await crypto.subtle.digest("SHA-256",a));
const double=async a=>sha(await sha(a));
const isJs=m=>typeof m==="string"&&/^(?:application|text)\/javascript(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/i.test(m.trim());
function encode(a){
  let s="";
  for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));
  return btoa(s);
}
function decode(s,max){
  check(typeof s==="string"&&s.length<=4*Math.ceil(max/3));
  let raw;
  try{raw=atob(s);}catch{throw Error("Unreadable ECX evidence.");}
  check(raw.length<=max&&btoa(raw)===s);
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
export const PLAYER_INTEGRITY="sha256-"+encode(unhex(PLAYER_SHA256));

// Only the editor calls these functions. The local test is a self-contained
// srcdoc in an allow-scripts sandbox. No invented txid can become a child.
export async function exportPlayer(){
  const js=library(),src=encoder.encode(js);
  check(src.length===PLAYER_BYTES&&hex(await sha(src))===PLAYER_SHA256,
    "Player source changed. Reload the studio before exporting.");
  return Object.freeze({js,bytes:src.length,sha256:PLAYER_SHA256,
    integrity:PLAYER_INTEGRITY,filename:"sound-player-v1.js",mime:"text/javascript"});
}
export async function localPreview(spec){
  const {js}=await exportPlayer();
  const html=template(spec,"preview",PLAYER_INTEGRITY);
  return html.replace("<script src=/s/preview",'<script src="data:text/javascript;base64,'+encode(encoder.encode(js))+'"');
}

// Parse a bounded native ECX OLGA issuance. Rebuild its witness-free txid
// serialization independently and compare each output to the served file.
function playerTransaction(raw,script){
  const view=new DataView(raw.buffer,raw.byteOffset,raw.length);
  let i=0,nonfinal=false;
  function take(n){
    check(n<=raw.length-i,"Truncated ECX transaction.");
    i+=n;
    return raw.subarray(i-n,i);
  }
  function u32(){take(4);return view.getUint32(i-4,true);}
  function size(){
    const n=take(1)[0];
    if(n<253)return n;
    check(n===253);
    take(2);
    const value=view.getUint16(i-2,true);
    check(value>=253);
    return value;
  }
  check(u32()===2);
  const witness=raw[i]===0;
  if(witness)check(take(2)[1]===1);
  const start=i,n=size();
  check(n>0&&n<=1000);
  for(let j=0;j<n;j++){
    take(36);take(size());
    if(u32()!==0xffffffff)nonfinal=true;
  }
  const chunks=Math.ceil((script.length+2)/32),count=size();
  check(count>=chunks+1&&count<=chunks+3);
  const framed=new Uint8Array(32*chunks);
  new DataView(framed.buffer).setUint16(0,script.length);
  framed.set(script,2);
  for(let j=0;j<count;j++){
    take(8);
    const amount=view.getBigUint64(i-8,true);
    const out=take(size());
    if(!j)check(amount===0n&&out[0]===0x6a);
    else if(j<=chunks){
      check(amount===333n&&out.length===34&&out[0]===0&&out[1]===32&&
        out.subarray(2).every((b,k)=>b===framed[32*(j-1)+k]),"Stored ECX player bytes differ.");
    }else check(out[0]!==0x6a);
  }
  const end=i;
  if(witness){
    let any=false;
    for(let j=0;j<n;j++){
      const items=size();
      check(items<=100);
      if(items)any=true;
      for(let k=0;k<items;k++)take(size());
    }
    check(any);
  }
  check(nonfinal&&u32()===499999998&&i===raw.length,"Expected a replay-protected ECX issue.");
  if(!witness)return raw;
  const base=new Uint8Array(end-start+8);
  base.set(raw.subarray(0,4));
  base.set(raw.subarray(start,end),4);
  base.set(raw.subarray(-4),base.length-4);
  return base;
}

// Explorer-supplied active block hashes are trusted observations. The hash,
// Merkle branch, raw transaction, content pin and index are checked separately.
export async function verifyEvidence(txid,e){
  check(isId(txid)&&e?.txid===txid&&e.chain==="ecx"&&e.anchor===FORK_HASH);
  check(Number.isSafeInteger(e.height)&&e.height>=FORK_HEIGHT&&
    Number.isSafeInteger(e.tip)&&e.tip>=e.height&&e.confirmations===e.tip-e.height+1&&
    isId(e.hash)&&e.active===e.hash&&e.indexed?.tx_hash===txid&&
    e.indexed.block_index===e.height,"Player is not confirmed and indexed on ECX.");
  check(isJs(e.mime)&&isJs(e.indexed.stamp_mimetype)&&e.cors==="*",
    "The ECX content host must allow anonymous reads of the JavaScript player.");
  const script=decode(e.script,PLAYER_BYTES);
  check(script.length===PLAYER_BYTES&&e.sha256===PLAYER_SHA256&&hex(await sha(script))===PLAYER_SHA256,
    "The player does not match the reviewed release.");
  const raw=decode(e.raw,100000);
  let leaf=await double(playerTransaction(raw,script));
  check(hex(leaf.slice().reverse())===txid,"Player transaction ID mismatch.");
  check(typeof e.header==="string"&&/^[0-9a-f]{160}$/.test(e.header));
  const header=unhex(e.header);
  check(hex((await double(header)).reverse())===e.hash,"ECX block header mismatch.");
  const proof=e.proof;
  check(proof?.block_height===e.height&&Number.isSafeInteger(proof.pos)&&proof.pos>0&&
    Array.isArray(proof.merkle)&&proof.merkle.length>0&&proof.merkle.length<=32);
  let pos=proof.pos;
  for(const sibling of proof.merkle){
    check(isId(sibling));
    const other=unhex(sibling).reverse(),pair=new Uint8Array(64);
    pair.set(leaf,pos%2?32:0);
    pair.set(other,pos%2?0:32);
    leaf=await double(pair);
    pos=Math.floor(pos/2);
  }
  check(!pos&&leaf.every((x,i)=>x===header[36+i]),"Player inclusion proof failed.");
  return Object.freeze({txid,height:e.height,confirmations:e.confirmations,sha256:PLAYER_SHA256});
}

async function read(url,max,signal,origin=false){
  const r=await fetch(url,{method:"GET",signal,redirect:"error",credentials:"omit",
    headers:origin?{Origin:"null"}:{}});
  if(url.startsWith("/api/ecx/music-player/")&&r.status!==200){
    const err=await r.json().catch(()=>null);
    throw Error(typeof err?.error==="string"?err.error.slice(0,200):"ECX evidence is unavailable.");
  }
  check(r.status===200&&!r.redirected&&r.body,"ECX evidence is unavailable.");
  const reader=r.body.getReader(),buf=new Uint8Array(max);
  let n=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)return {data:buf.subarray(0,n),headers:r.headers};
    if(n+value.length>max){await reader.cancel();throw Error("ECX evidence exceeds the size limit.");}
    buf.set(value,n);
    n+=value.length;
  }
}

async function fromExplorer(base,txid,signal){
  const get=async(path,max=128)=>decoder.decode((await read(base+path,max,signal)).data).trim();
  const block=h=>get("/block-height/"+h);
  const tx="/tx/"+txid;
  const [anchor,status]=await Promise.all([block(FORK_HEIGHT),get(tx+"/status",2048).then(JSON.parse)]);
  const {block_height:height,block_hash:hash}=status;
  check(anchor===FORK_HASH&&status.confirmed===true&&Number.isSafeInteger(height)&&height>=FORK_HEIGHT&&isId(hash));
  const [raw,proof,header,tip,active]=await Promise.all([
    read(base+tx+"/raw",100000,signal),get(tx+"/merkle-proof",8192).then(JSON.parse),
    get("/block/"+hash+"/header",164),get("/blocks/tip/height").then(Number),block(height)
  ]);
  return {anchor,height,hash,tip,active,confirmations:tip-height+1,raw:encode(raw.data),proof,header};
}

// Worker only. Never pass user URLs, cookies, redirects or response text through.
export async function collectEvidence(txid){
  check(isId(txid),"Enter a 64-character ECX transaction ID.");
  let stamp,served,chain;
  try{
    const signal=AbortSignal.timeout(8000);
    const json=async(path,max)=>JSON.parse(decoder.decode((await read(ECX+path,max,signal)).data));
    const [config,record,response]=await Promise.all([
      json("/config",32000),json("/api/v2/stamps/"+txid,256000),
      read(ECX+"/s/"+txid,PLAYER_BYTES,signal,true)
    ]);
    chain=config.CHAIN;
    stamp=Array.isArray(record.data)?record.data[0]:
      typeof record.data?.stamp==="object"?record.data.stamp:record.data;
    served=response;
  }catch{throw Error("ECX could not return this indexed JavaScript player.");}
  const indexed={tx_hash:stamp?.tx_hash,block_index:Number(stamp?.block_index),stamp_mimetype:stamp?.stamp_mimetype};
  check(chain==="ecx"&&indexed.tx_hash===txid&&indexed.block_index>=FORK_HEIGHT&&isJs(indexed.stamp_mimetype),
    "The player must be indexed as native ECX JavaScript.");
  const mime=served.headers.get("content-type"),cors=served.headers.get("access-control-allow-origin");
  check(isJs(mime)&&cors==="*","ECX has not enabled anonymous reads for this player.");
  const sha256=hex(await sha(served.data));
  check(sha256===PLAYER_SHA256,"Player fingerprint does not match the reviewed version.");
  for(const base of explorers){
    try{
      const chainData=await fromExplorer(base,txid,AbortSignal.timeout(8000));
      const evidence={txid,chain,indexed,mime,cors,sha256,script:encode(served.data),...chainData};
      await verifyEvidence(txid,evidence);
      return evidence;
    }catch{ /* Never mix an anchor and a transaction from different explorers. */ }
  }
  throw Error("ECX confirmation or player proof unavailable. Check again later.");
}

export async function verifyPlayer(txid){
  check(isId(txid),"Enter a 64-character ECX transaction ID.");
  const {data}=await read("/api/ecx/music-player/"+txid,180000,AbortSignal.timeout(27000));
  const handle=await verifyEvidence(txid,JSON.parse(decoder.decode(data)));
  verified.set(handle,Date.now());
  return handle;
}

export async function exportChild(spec,handle){
  const age=Date.now()-verified.get(handle);
  check(age>=0&&age<activeMs,"Verify the ECX player again before export.");
  await exportPlayer();
  const html=template(spec,handle.txid,PLAYER_INTEGRITY);
  check(bytes(html)<=limit,"Shared song exceeds the eSTAMP file limit.");
  return Object.freeze({html,bytes:bytes(html),filename:"sound-stamp.html",mime:"text/html"});
}

// Check the exact child envelope before a direct ECX wallet request. No inline
// script, arbitrary URL, additional elements or unpinned dependency is accepted.
export function childReference(html){
  const invalid="Unsupported recursive Sound eSTAMP.";
  check(typeof html==="string"&&bytes(html)<=limit&&html.startsWith(prefix),invalid);
  const m=/^<meta charset=utf-8><button disabled>[^<>]*<\/button><script src=\/s\/([a-f0-9]{64}) integrity="([^"]+)" crossorigin data-m='([^'&<>]+)'><\/script>$/.exec(html.slice(prefix.length));
  check(m&&isId(m[1])&&m[2]===PLAYER_INTEGRITY,invalid);
  let a;
  try{a=JSON.parse(m[3]);}catch{throw Error(invalid);}
  check(Array.isArray(a)&&[4,7].includes(a.length)&&[0,1,2].includes(a[0])&&
    [0,1,2,3,4].includes(a[2])&&[0,1].includes(a[3])&&
    a.slice(4).every(x=>Number.isFinite(x)&&x>=0&&x<=1.5),invalid);
  if(a[0]===0){
    check(Array.isArray(a[1])&&a[1].length>=3&&a[1].length<=11&&
      Number.isInteger(a[1][0])&&a[1][0]>0&&a[1][0]<=5760000,invalid);
  }else{
    const data=decode(a[1],limit);
    const n=data[1]*65536+data[2]*256+data[3];
    check(data.length>=9&&data[0]===1&&n>0&&n<=5760000&&data[4]>=9&&
      data[4]<=14&&data[5]>=6&&data[5]<=14,invalid);
  }
  return m[1];
}

export async function verifyChild(html){
  const txid=childReference(html);
  const e=await collectEvidence(txid);
  return Object.freeze({txid,height:e.height,confirmations:e.confirmations,sha256:e.sha256});
}
