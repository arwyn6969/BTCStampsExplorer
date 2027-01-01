// Accept musical data only. Each edit keeps the original grid and track list.
export function editScore(source, raw) {
  if (raw.length > 300000) throw Error("Too much text for one stamp.");
  const out = JSON.parse(source);
  const candidate = JSON.parse(raw);
  const original = out.tracks;
  if (!Array.isArray(candidate?.tracks) || candidate.tracks.length !== original.length) {
    throw Error("Keep the original tracks. Set a track's gain to 0 to mute it.");
  }
  for (const k of ["v","samples","steps","offset","bpm"]) {
    if (candidate[k] !== out[k]) throw Error("Keep the timing fields unchanged. Set tempo in the editor.");
  }
  for (const [i, part] of original.entries()) {
    const next=candidate.tracks[i];
    if (next?.voice!==part.voice) throw Error("Keep voice names and track order unchanged.");
    if (!Number.isFinite(next.gain)||next.gain<0||next.gain>20) throw Error("Gain must be between 0 and 20.");
    part.gain=next.gain;
    if(part.root){
      if(!Number.isInteger(next.root)||next.root<1||next.root>91) throw Error("Use a MIDI root between 1 and 91.");
      if(!Array.isArray(next.tone)||next.tone.length!==2||!next.tone.every(x=>Number.isFinite(x)&&x>=0&&x<=100))
        throw Error("Tone must be two numbers between 0 and 100.");
      part.root=next.root; part.tone=next.tone;
    }
    const bars=next.bars;
    if(!Array.isArray(bars)||bars.length!==part.bars.length) throw Error("Keep the same number of patterns.");
    for (const bar of bars){
      if(typeof bar!=="string"||bar.length>32) throw Error("Invalid pattern.");
      const steps=bar.match(part.root?/[a-z0-9][1-9]|[.-]/g:/[.1-9]/g);
      if(steps?.length!==16||steps.join("")!==bar) throw Error("Each "+part.voice+" pattern must have exactly 16 steps.");
    }
    if(typeof next.order!=="string"||part.order.length!==next.order.length) throw Error("Keep the same arrangement length.");
    const width=bars.length>64?2:1;
    const alphabet="0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
    for(let j=0;j<next.order.length;j+=width){
      const a=alphabet.indexOf(next.order[j]), b=width===1?0:alphabet.indexOf(next.order[j+1]);
      if(a<0||b<0||(width===1?a:a*64+b)>=bars.length) throw Error("Unknown pattern in "+part.voice+".");
    }
    part.order=next.order;part.bars=bars;
  }
  if (!out.tracks.some(t=>t.gain>0)) throw Error("At least one track must be audible.");
  return JSON.stringify(out);
}
