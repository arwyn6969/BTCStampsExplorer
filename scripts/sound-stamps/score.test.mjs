import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeScore, playScore, strudel } from '../../static/sound-stamps/score.js';

// Test signals only. No samples or song excerpts.
function fixture(bpm=120, seconds=8, mixed=false) {
  const pcm = new Float32Array(Math.round(seconds * 16000));
  let seed=1;
  const period=960000/bpm;
  for (let i=0;i<pcm.length;i++) {
    const pulse=Math.floor(i/period), t=i-pulse*period;
    pcm[i]=.6*Math.sin(.0213*t+13*(1-Math.exp(-t/180)))*Math.exp(-t/1060);
    if (mixed) {
      seed=seed*16807%2147483647;
      const noise=seed/1073741824-1;
      pcm[i]+=.2*Math.sin(440*i*Math.PI/8000)+.22*Math.sin(110*i*Math.PI/8000)*Math.min(1,t/3000)
           +.35*noise*Math.exp(-(t%(period/2))/270)+(pulse%2?.4*noise*Math.exp(-t/670):0);
    }
  }
  return pcm;
}

test('chirp trains find their grid, and identical bars share storage',()=>{
  for (const tempo of [92,120,125,128,140,154]) {
    const pcm=fixture(tempo,16*60/tempo);
    const score=JSON.parse(encodeScore(pcm,3000));
    assert.equal(score.bpm,tempo);
    const kick=score.tracks.find(t=>t.voice==='kick');
    assert.ok(kick);
    if (tempo===120) {
      assert.deepEqual(kick.bars,['9...9...9...9...']);
      assert.equal(kick.order,'0000');
    }
  }
});

test('isolated A4 produces MIDI 69 and a sustained synthesised tone',()=>{
  const pcm=Float32Array.from({length:32000},(_,i)=>.2*Math.sin(440*i*Math.PI/8000));
  const data=encodeScore(pcm,3000,()=>{},120);
  const {tracks}=JSON.parse(data);
  assert.equal(tracks.length,1);
  const track=tracks[0];
  assert.equal(track.root+parseInt(track.bars[0][0],36),69);
  assert.match(strudel(data), /note\("<\[69@16\]>"\)/);
  const out=playScore(data);
  let up=0;
  for (let i=1;i<out.length;i++) if (out[i-1]<=0 && out[i]>0) up++;
  assert.ok(Math.abs(up-880)<=1);
  assert.ok(playScore(data,1,0,1).every(x=>x===0));
});

test('deterministic mixed reconstruction, rhythm, Strudel and progress',()=>{
  const pcm=fixture(120,8,true);
  const pct=[];
  const data=encodeScore(pcm,3000,x=>pct.push(x));
  assert.equal(encodeScore(pcm,3000),data);
  assert.equal(JSON.parse(data).bpm,120);
  assert.ok(pct.every((x,i)=>i===0?x===0:x>=pct[i-1])&&pct.at(-1)===1);
  const out=playScore(data);
  assert.deepEqual(playScore(JSON.parse(data)),out);
  assert.equal(out.length,pcm.length);
  assert.ok(out.some(x=>x>.1)&&out.every(x=>Math.abs(x)<=1));
  assert.ok(playScore(data,0,0,0).every(x=>x===0));
  const text=strudel(data);
  assert.match(text,/setcps\(0\.5\)/);
  for (const token of ['bd','sd','hh','note(']) assert.ok(text.includes(token));
  assert.ok(!/NaN|undefined/.test(text));
  assert.ok(Buffer.byteLength(playScore.toString())<2500);
});

test('six-minute mixed input stays in the 3000 byte payload',()=>{
  const input=fixture(128,360,true);
  const data=encodeScore(input,3000);
  assert.ok(Buffer.byteLength(data)<=3000);
  assert.equal(data.length,Buffer.byteLength(data));
  assert.equal(JSON.parse(data).bpm,128);
  const out=playScore(data);
  assert.equal(out.length,5760000);
  assert.ok(out.every(Number.isFinite));
  assert.ok(out.subarray(-16000).some(x=>x>.05));
});

test('240 BPM hard limit, long banks and order indices',()=>{
  const input=fixture(240,95,true);
  const data=encodeScore(input,64000,()=>{},240);
  const score=JSON.parse(data);
  assert.ok(score.tracks.some(t=>t.bars.length>64&&t.order.length===190));
  assert.equal(playScore(data).length,input.length);
  assert.ok(!/NaN|undefined/.test(strudel(data)));
});

test('silence, source checks and malformed playback data',()=>{
  const pcm=new Float32Array(32123);
  assert.deepEqual(playScore(encodeScore(pcm,3000)),pcm);
  assert.throws(()=>encodeScore(pcm,500));
  assert.throws(()=>encodeScore(pcm,3000,()=>{},-100));
  assert.throws(()=>encodeScore(Float32Array.of(NaN),3000));
  assert.throws(()=>playScore({v:1,steps:4,bpm:120,samples:5760001,offset:0,tracks:[]}));
  const score=JSON.parse(encodeScore(fixture(),3000));
  score.tracks[0].bars=['.'];
  assert.throws(()=>playScore(score));
});
