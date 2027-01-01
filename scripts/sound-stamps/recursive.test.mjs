import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { convert } from "../../static/sound-stamps/convert.js";
import { cost, bytes, prefix } from "../../static/sound-stamps/player.js";
import { library, measure } from "../../static/sound-stamps/recursive.js";
import { song } from "./recursive.mjs";

// Local fixture only. No eSTAMP transaction is looked up or broadcast.
function fixture(profile) {
  return {chain:"ecx",block:973728,txid:"ab".repeat(32),mime:"text/javascript",body:library(profile)};
}
const file = process.env.PCM;
const pcm = file ? new Float32Array(readFileSync(file).buffer) :
  Float32Array.from({length:128000},(_,i)=>Math.sin(.05*i)*.43+.13*Math.sin(.41*i)*Math.exp(-(i%8000)/1300));
const opts={pcm,repeat:true,mix:[1,1,1],title:"Midnight Dub",ink:0};

async function audition(html,js,expected,loop) {
  assert.ok(html.startsWith(prefix));
  const shared=Boolean(js);
  let raw;
  if(shared){
    const [all,txid,sri,m]=html.match(/<script src=\/s\/([0-9a-f]{64}) integrity="(sha256-[^"]+)" crossorigin data-m='([^']+)'><\/script>/);
    assert.equal(txid,fixture().txid);
    assert.equal(sri,"sha256-"+createHash("sha256").update(js).digest("base64"));
    assert.equal(html.indexOf(all),html.lastIndexOf("<script"));
    raw=m;
  } else js=html.match(/<script>([\s\S]+)<\/script>$/)[1];
  assert.ok(!/eval\(|fetch\(|https?:/.test(js));
  const button={disabled:shared,style:{},prepend(){}};
  const document={currentScript:{dataset:{m:raw}},querySelector:()=>button,createElement:()=>({style:{}})};
  let played,started=false;
  class AudioContext {
    resume(){this.state="running";}
    suspend(){this.state="suspended";}
    createBuffer(c,n,rate){
      assert.deepEqual([c,n,rate],[1,expected.length,16000]);
      return {copyToChannel:samples=>{played=Float32Array.from(samples);}};
    }
    createBufferSource(){
      return {connect(){},start(){assert.equal(!!this.loop,loop);started=true;}};
    }
  }
  vm.runInNewContext(js,{document,AudioContext,atob,btoa,p:button,i:{}},{timeout:1000});
  assert.equal(started,false);
  assert.equal(!!button.disabled,false);
  await button.onclick();
  assert.equal(started,true);
  assert.deepEqual(played,expected);
  await button.onclick();
  await button.onclick();
}

test("ECX fixture: both player types reproduce every sample of the standalone export",async()=>{
  for(const mode of ["score","spectral"])for(const target of [4096,8192,16384]){
    const spec={...opts,mode,target};
    const {data,html:original,audio}=convert(spec);
    await audition(original,null,audio,true);
    for(const profile of [mode,"both"]){
      const {html,js,child,player}=await song({...spec,data},fixture(profile),profile);
      if(profile==="both")assert.deepEqual(measure({...spec,data}),{child:child.bytes,parent:player.bytes});
      await audition(html,js,audio,true);
      const single={bytes:bytes(original),...cost(bytes(original))};
      const savings=single.subtotal-child.subtotal;
      const breakEven=Math.ceil(player.subtotal/savings);
      assert.ok(savings>0);
      if(file)console.log(JSON.stringify({profile,mode,target,single,child,player,savings,breakEven}));
    }
  }
});

test("ECX fixture: reject missing, inherited, cross-chain, modified and unpinned library references",async()=>{
  const parent=fixture();
  const spec={...opts,mode:"score",target:8192};
  const {data}=convert(spec);
  await assert.rejects(song({...spec,data}));
  for (const patch of [{chain:"bitcoin"},{block:973727},{block:null},{txid:"/s/A123"},{txid:"0".repeat(64)},{txid:"https://stampchain.io"},{mime:"text/html"},{body:parent.body+"x"}]){
    await assert.rejects(song({...spec,data},{...parent,...patch}));
  }
  await assert.rejects(song({...spec,data},fixture("spectral"),"spectral"));
});
test("ECX fixture: mixed gains, Unicode title escaping and one-shot playback",async()=>{
  for(const mode of ["score","spectral"]){
    const spec={...opts,mode,target:8192,title:"<script>alert(1)</script> 🎵",mix:[.76,.5,1.1],ink:3,repeat:false};
    const {data,audio,html:original}=convert(spec);
    await audition(original,null,audio,false);
    const {html,js}=await song({...spec,data},fixture());
    assert.ok(!html.includes("<script>alert"));
    await audition(html,js,audio,false);
  }
});
