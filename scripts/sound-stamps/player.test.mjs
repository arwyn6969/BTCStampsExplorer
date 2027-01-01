import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { convert } from "../../static/sound-stamps/convert.js";
import { bytes, prefix, cost } from "../../static/sound-stamps/player.js";
import { editScore } from "../../static/sound-stamps/edit.js";

const settings = {
  title: "🎵 </title><script>bad()</script>",
  mix: [.75,1,.95], ink: 3, repeat: false, bpm: 120,
  pcm: Float32Array.from({length:32000},(_,i)=>.72*Math.sin(i*Math.PI*440/8000))
};

test("standalone script plays the exact preview buffer in each budget",async()=>{
  for(const mode of ["score","spectral"])for(const target of [8192,16384,32768,65536]){
    const {html,audio}=convert({...settings,mode,target});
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
      resume(){}
      createBuffer(c,n,hz){
        assert.deepEqual([c,n,hz],[1,audio.length,16000]);
        return {copyToChannel(a){played=Float32Array.from(a);}};
      }
      createBufferSource(){return {connect(){},start(){started=true;},stop(){}};}
    }
    vm.runInNewContext(scripts[0][1],{
      document:{querySelector:()=>el},AudioContext:Context,atob,
      requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{}
    },{timeout:1000});
    assert.equal(started,false);
    await el.onclick();
    assert.ok(started);
    assert.deepEqual(played,audio);
    await el.onclick();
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
  assert.deepEqual(cost(5395),{outputs:169,miner:7498,dust:56277,subtotal:63775});
  assert.equal(cost(15950).subtotal,187855);
});
