import test from "node:test";
import assert from "node:assert/strict";
import {compactScore} from "../../static/sound-stamps/compact.js";
import {encodeScore,playScore} from "../../static/sound-stamps/score.js";

// Load the same fixed renderer string that an offline player receives.
// Only this test module imports code. User data goes through JSON.parse.
const {source} = compactScore("{}");
const {default:render} = await import("data:text/javascript," +
  encodeURIComponent("export default " + source));
const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";

function same(data,mix=[]) {
  const encoded = compactScore(data);
  assert.equal(encoded.source,source);
  assert.ok(!encoded.value.includes("<"));
  assert.deepEqual(render(JSON.parse(encoded.value),...mix),playScore(data,...mix));
}

function fixture() {
  const pcm = Float32Array.from({length:128000},(_,i)=>{
    const t=i%8000;
    return .3*Math.sin(.023*t+15*(1-Math.exp(-t/200)))*Math.exp(-t/1190)
      +.16*Math.sin(i*.1728);
  });
  return JSON.parse(encodeScore(pcm,3000,undefined,120));
}

test("compact literal reduces playback bytes and preserves every sample",()=>{
  const data=JSON.stringify(fixture());
  const {source,value}=compactScore(data);
  assert.ok(!/<\/script|\beval\b|new Function/i.test(source));
  assert.ok(source.length+value.length<playScore.toString().length+data.length-400);
  same(data);
  same(data,[1.5,0,.03]);
});

test("fractional edits, negative offset and muted snare keep sample and noise order",()=>{
  const data=fixture();
  data.bpm=123.456;
  data.offset=-701;
  data.tracks=[
    {voice:"kick",root:0,gain:.33,bars:["7..6............"],order:"0000"},
    {voice:"snare",root:0,gain:0,bars:[".2.9...3........"],order:"0000"},
    {voice:"hat",root:0,gain:.42,bars:[".3.7....9......."],order:"0000"},
    ...["bass","lead","keys","air"].map((voice,i)=>({
      voice,root:[1,38,61,91][i],gain:.25+i*.07,tone:[12.71,43.5],
      bars:["-f8---.a9--.......", ".z9--------------"],order:"1010"
    }))
  ];
  same(data,[.9,1.15,.8]);
  data.offset=630;
  data.tracks[1].gain=1;
  same(data,[1,.4,1.2]);
});

test("both index widths survive deduplication and JSON escaping",()=>{
  for (const count of [30,64,65,99]) {
    const data=fixture();
    data.bpm=240;data.samples=count*16000;
    const bars=Array.from({length:count},(_,i)=>(i+100).toString().replaceAll("0",".")+".".repeat(13));
    const order=bars.map((_,i)=>(count>64?alphabet[i>>6]:"")+alphabet[i%64]).join("");
    data.tracks=[{voice:"kick",root:0,gain:.4,bars,order}];
    same(data);
    bars.fill(bars[0],1);
    same(data);
  }
});

test("only supported numbers, patterns and voices can enter a stamp",()=>{
  const base=fixture();
  for(const patch of [
    {voice:"</script>"},{gain:Infinity},{gain:"0"},{root:NaN},
    {order:"?"},{order:"z"},{bars:["</script>".padEnd(16,".")]},{bars:["..............."]}
  ]) {
    const data=structuredClone(base);
    Object.assign(data.tracks[0],patch);
    assert.throws(()=>compactScore(data));
  }
  const extra={...base,extra:"</script>"};
  assert.deepEqual(compactScore(extra),compactScore(base));
  assert.throws(()=>compactScore({...base,samples:5760001}));
});
