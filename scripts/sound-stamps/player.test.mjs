import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { convert } from "../../static/sound-stamps/convert.js";
import { buildPlayer, bytes, prefix, cost } from "../../static/sound-stamps/player.js";
import { editScore } from "../../static/sound-stamps/edit.js";

const settings = {
  title: "🎵 </title><script>bad()</script>",
  mix: [.75,1,.95], ink: 3, repeat: false, bpm: 120,
  pcm: Float32Array.from({length:32000},(_,i)=>.72*Math.sin(i*Math.PI*440/8000))
};

test("standalone script plays the exact preview buffer in each budget",async()=>{
  for(const mode of ["score","spectral"])for(const target of [4096,8192,16384,32768,65536])for(const vinyl of [false,true]){
    if(vinyl&&target===4096)continue;
    const spec={...settings,mode,target,vinyl,repeat:target===8192};
    const {html,audio,data}=convert(spec);
    const info=buildPlayer({...spec,data});
    assert.equal(info.total,info.music+info.synth+info.player);
    assert.equal(info.total,bytes(html));
    if(!vinyl)assert.ok(info.player<860);
    assert.ok(html.startsWith(prefix));
    assert.ok(bytes(html)<=target && bytes(html)<65536);
    assert.ok(!html.includes("<script>bad()"));
    assert.ok(!/https?:|fetch\(|eval\(|<audio|data:audio/i.test(html));
    const scripts=[...html.matchAll(/<script>([\s\S]+?)<\/script>/g)];
    assert.equal(scripts.length,1);
    let played, started=false;
    const el={style:{}};
    class Context {
      currentTime=0;
      resume(){this.state="running";}
      suspend(){this.state="suspended";}
      createBuffer(c,n,hz){
        assert.deepEqual([c,n,hz],[1,audio.length,16000]);
        return {copyToChannel(a){played=Float32Array.from(a);}};
      }
      createBufferSource(){return {connect(){},start(){started=true;},stop(){}};}
    }
    vm.runInNewContext(scripts[0][1],{
      document:{querySelector:()=>el},AudioContext:Context,atob,btoa,p:el,i:el,
      requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{}
    },{timeout:1000});
    assert.equal(started,false);
    await el.onclick();
    assert.ok(started);
    assert.deepEqual(played,audio);
    await el.onclick();
    if(!vinyl){
      assert.equal(el.textContent,"▶");
      await el.onclick();
      assert.equal(el.textContent,"Ⅱ");
    }
  }
});
test("edits round-trip as data and cannot supply executable content",()=>{
  const spec={...settings,mode:"score",target:16384};
  const original=convert(spec);
  const draft=JSON.parse(original.data);
  draft.tracks[0].root+=1;
  const updated=editScore(original.data,JSON.stringify(draft));
  assert.notDeepEqual(convert({...spec,cached:updated}).audio,original.audio);
  draft.tracks[0].bars[0]="</script>";
  assert.throws(()=>editScore(original.data,JSON.stringify(draft)));
  assert.throws(()=>convert({...spec,mix:[0,0,0]}));
});
test("OLGA framing and rate arithmetic",()=>{
  assert.equal(cost(30).outputs,1);
  assert.equal(cost(31).outputs,2);
  assert.deepEqual(cost(5395),{outputs:169,miner:7459,dust:56277,subtotal:63736});
  assert.equal(cost(15950).subtotal,187816);
});

test("compact and vinyl players share packed music and trigger the same fee policy",()=>{
  for (const mode of ["score","spectral"]){
    const spec={...settings,mode,target:8192,title:"é & 🎵",repeat:true};
    const {data}=convert(spec);
    const a=buildPlayer({...spec,data}), b=buildPlayer({...spec,data,vinyl:true});
    assert.equal(a.music,b.music);
    assert.equal(a.synth,b.synth);
    assert.ok(b.total-a.total>1800);
    assert.ok(a.html.startsWith(prefix)&&b.html.startsWith(prefix));
    assert.equal(a.total,Buffer.byteLength(a.html));
    assert.ok(!a.html.includes("<style>"));
    assert.ok(!a.html.includes("<img"));
    assert.ok(cost(b.total).subtotal>cost(a.total).subtotal);
  }
});
test("packed Spectral HTML restores a dense score exactly",async()=>{
  let r=9;
  const pcm=Float32Array.from({length:128000},(_,i)=>{
    r=r*16807%2147483647;
    return Math.sin(i*.022)+.1*Math.sin(i*.161)+r/2**33;
  });
  const spec={...settings,mode:"spectral",target:16384,pcm};
  const {html,audio,data}=convert(spec);
  assert.ok(html.includes("function unpack("));
  assert.ok(bytes(html)<data.length+1800);
  const p={},i={};
  let played;
  class Context {
    resume(){}
    createBuffer(){return {copyToChannel(x){played=Float32Array.from(x);}};}
    createBufferSource(){return {connect(){},start(){}};}
  }
  vm.runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1],{p,i,atob,btoa,AudioContext:Context});
  await p.onclick();
  assert.deepEqual(played,audio);
});
