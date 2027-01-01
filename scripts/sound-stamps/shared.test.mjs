import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { convert } from "../../static/sound-stamps/convert.js";
import { measure } from "../../static/sound-stamps/recursive.js";
import {
  exportPlayer, localPreview, verifyPlayer, exportChild, verifyEvidence,
  collectEvidence, verifyChild, childReference, PLAYER_SHA256, PLAYER_INTEGRITY
} from "../../static/sound-stamps/shared.js";

const player=await exportPlayer();
const hash=b=>createHash("sha256").update(b).digest();
const double=b=>hash(hash(b));
const join=(...parts)=>Buffer.concat(parts);
const byte=n=>Buffer.from([n]);
const u32=n=>Buffer.alloc(4).fill(0).map((_,i)=>n>>>(8*i));
const display=raw=>double(raw).reverse().toString("hex");
const to64=b=>Buffer.from(b).toString("base64");
const ecx="https://ecx.stampchain.io";
const authority="https://explorer.ecash.com/api";
const tone=Float32Array.from({length:48000},(_,i)=>.3*Math.sin(2*Math.PI*440*i/16000));
function track(mode){
  const s={pcm:tone,mode,target:8192,ink:2,title:"<script>src=/s/preview & 🎵",repeat:false,mix:[.8,1,.4]};
  return {...s,data:convert(s).data};
}

// Deterministic transaction serialization, two inputs and a synthetic block
// with this record at index 1. These are local vectors, not network evidence.
function fixture({witness=true,sequence=0xfffffffd,lock=499999998}={}){
  const frame=Buffer.alloc(115*32);
  frame.writeUInt16BE(player.bytes);
  frame.write(player.js,2);
  const out=(n,body)=>join(u32(n),u32(0),byte(body.length),body);
  const input=i=>join(Buffer.alloc(32,i),u32(0),byte(0),u32(sequence));
  const rows=Array.from({length:115},(_,i)=>out(333,join(Buffer.from([0,32]),frame.subarray(32*i,32*i+32))));
  const body=join(byte(2),input(1),input(2),byte(118),out(0,Buffer.from("6a01ab","hex")),...rows,
      out(7500,Buffer.from("0014"+"ab".repeat(20),"hex")),out(1000,Buffer.from("0014"+"cd".repeat(20),"hex")));
  const base=join(u32(2),body,u32(lock));
  const txid=display(base);
  const full=witness?join(u32(2),Buffer.from([0,1]),body,Buffer.from([1,1,1,1,1,2]),u32(lock)):base;
  const sibling=Buffer.alloc(32,1);
  const merkle=double(join(sibling,double(base)));
  const block=join(Buffer.alloc(36),merkle,Buffer.alloc(12));
  const height=985432;
  return {txid,chain:"ecx",anchor:"0000000000000001441a6a4ae49d679d4a30581db3e3eaeeb2fba5da6dc146ed",
    hash:display(block),active:display(block),height,tip:height+1,confirmations:2,raw:to64(full),
    indexed:{tx_hash:txid,block_index:height,stamp_mimetype:"text/javascript"},
    mime:"text/javascript; charset=utf-8",script:to64(player.js),cors:"*",sha256:PLAYER_SHA256,
    header:block.toString("hex"),proof:{pos:1,block_height:height,merkle:[sibling.toString("hex")]}};
}
const e=fixture();
const route="/api/ecx/music-player/"+e.txid;
function mock(t,proof=e){
  const expected=new Map([
    [ecx+"/config",()=>Response.json({CHAIN:proof.chain})],
    [ecx+"/api/v2/stamps/"+proof.txid,()=>Response.json({data:{stamp:proof.indexed}})],
    [ecx+"/s/"+proof.txid,()=>new Response(Buffer.from(proof.script,"base64"),
      {headers:{"Content-Type":proof.mime,"Access-Control-Allow-Origin":proof.cors}})],
    [authority+"/block-height/973728",()=>new Response(proof.anchor)],
    [authority+"/tx/"+proof.txid+"/status",()=>Response.json({confirmed:true,block_height:proof.height,block_hash:proof.hash})],
    [authority+"/tx/"+proof.txid+"/raw",()=>new Response(Buffer.from(proof.raw,"base64"))],
    [authority+"/tx/"+proof.txid+"/merkle-proof",()=>Response.json(proof.proof)],
    [authority+"/block/"+proof.hash+"/header",()=>new Response(proof.header)],
    [authority+"/blocks/tip/height",()=>new Response(String(proof.tip))],
    [authority+"/block-height/"+proof.height,()=>new Response(proof.active)],
    [route,()=>Response.json(proof)]
  ]);
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.ok(expected.has(url),"Unexpected upstream");
    assert.equal(init.redirect,"error");
    assert.equal(init.credentials,"omit");
    assert.equal(init.method,"GET");
    assert.equal(init.body,undefined);
    if(url===ecx+"/s/"+proof.txid)assert.deepEqual(init.headers,{Origin:"null"});
    return expected.get(url)();
  });
}

test("the release pin and sandbox preview use identical UTF-8 player bytes",async()=>{
  assert.equal(player.bytes,3659);
  assert.equal(player.mime,"text/javascript");
  assert.equal(hash(player.js).toString("hex"),PLAYER_SHA256);
  assert.equal(PLAYER_INTEGRITY,"sha256-"+hash(player.js).toString("base64"));
  for(const mode of ["score","spectral"]){
    const src=await localPreview(track(mode));
    assert.ok(src.includes('<script src="data:text/javascript;base64,'+to64(player.js)+'"'));
    assert.equal(src.split("<script").length,2);
    assert.ok(src.includes('integrity="'+PLAYER_INTEGRITY+'" crossorigin'));
    assert.throws(()=>childReference(src));
  }
});
test("proof binds active ECX block, raw output bytes, index and delivered JS",async t=>{
  mock(t);
  assert.deepEqual(await collectEvidence(e.txid),e);
  for(const witness of [true,false]){
    const sample=fixture({witness});
    assert.equal((await verifyEvidence(sample.txid,sample)).txid,sample.txid);
  }
  for(const invalid of [fixture({sequence:0xffffffff}),fixture({lock:0})]){
    await assert.rejects(verifyEvidence(invalid.txid,invalid));
  }
  const raw=Buffer.from(e.raw,"base64");
  raw[253]^=1;
  const corrupt=Buffer.from(e.script,"base64");
  corrupt[0]^=1;
  for(const patch of [
    {chain:"bitcoin"},{anchor:"cd".repeat(32)},{active:"ab".repeat(32)},
    {tip:e.height-1},{height:973727},{confirmations:0},{proof:{...e.proof,pos:0}},
    {proof:{...e.proof,merkle:["a1".repeat(32)]}},{header:"00".repeat(80)},
    {raw:to64(raw)},{raw:to64(join(raw,byte(0)))},{script:to64(corrupt)},
    {indexed:{...e.indexed,tx_hash:"cd".repeat(32)}},{indexed:{...e.indexed,stamp_mimetype:"text/plain"}},
    {mime:"text/html"},{cors:"null"},{sha256:"ab".repeat(32)}
  ])await assert.rejects(verifyEvidence(e.txid,{...e,...patch}));
});
test("only a fresh online proof unlocks an exact compact child",async t=>{
  mock(t);
  const detached=await verifyEvidence(e.txid,e);
  await assert.rejects(exportChild(track("score"),detached));
  const handle=await verifyPlayer(e.txid);
  assert.ok(Object.isFrozen(handle));
  for(const mode of ["score","spectral"]){
    const spec=track(mode);
    const out=await exportChild(spec,handle);
    assert.equal(out.bytes,measure(spec).child);
    assert.equal(childReference(out.html),e.txid);
    assert.deepEqual(await verifyChild(out.html),handle);
    for(const bad of [out.html.replace(PLAYER_INTEGRITY,""),out.html.replace("src=/s/"+e.txid,"src=https://other/"+e.txid),
      out.html.replace(" crossorigin",""),out.html.replace("</button>","<img>"),out.html+"<script>x</script>"]){
      assert.throws(()=>childReference(bad));
    }
  }
  await assert.rejects(exportChild(track("spectral"),{...handle}));
  const later=Date.now()+121000;
  t.mock.method(Date,"now",()=>later);
  await assert.rejects(exportChild(track("score"),handle));
});
test("unknown references do not contact arbitrary origins",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected fetch");});
  for(const bad of ["",null,"00".repeat(32),e.txid+"?evil=1","https://bad/../",e.txid.toUpperCase()]){
    await assert.rejects(verifyPlayer(bad));
    await assert.rejects(collectEvidence(bad));
  }
  assert.equal(fetch.mock.callCount(),0);
});
test("the Worker rejects a script that cannot pass anonymous SRI",async t=>{
  mock(t,{...e,cors:"null"});
  await assert.rejects(collectEvidence(e.txid),/anonymous/);
});
