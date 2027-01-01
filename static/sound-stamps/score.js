// Score v1. Each bar is 16 steps. A dot rests, a dash holds the previous
// note, and a 2-character attack describes pitch above root (base 36) and
// velocity (1..9). Drums omit the pitch. "order" indexes the bar bank,
// using two characters per index for banks with more than 64 entries.
const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_';
const sr = 16000;
const tau = 2 * Math.PI;
const clamp = (a, lo, hi) => Math.min(hi, Math.max(lo, a));

function percentile(array, q) {
  const sorted = Float32Array.from(array).sort();
  return sorted[Math.floor((sorted.length - 1) * q)] || 0;
}

// 10 ms envelope followers. Local positive differences are more useful than
// raw amplitude for aligning the grid in music with a loud, sustained bass.
function rhythm(pcm, requested) {
  const n = Math.ceil(pcm.length / 160);
  const low = new Float32Array(n), mid = new Float32Array(n);
  const high = new Float32Array(n), flux = new Float32Array(n);
  let a = 0, b = 0, c = 0, d = 0, e = 0, prev = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[i], k = i / 160 | 0;
    if (!Number.isFinite(s)) throw Error('Invalid PCM sample');
    a += .052 * (s - a); b += .052 * (a - b);
    c += .13 * (s - c); d += .13 * (c - d);
    e += .57 * (s - e);
    low[k] += b * b;
    mid[k] += (e - d) ** 2;
    high[k] += (s - prev) ** 2 / 4;
    prev = s;
  }
  const refs = [];
  for (const band of [low, mid, high]) {
    for (let i = 0; i < n; i++) band[i] = Math.sqrt(band[i] / 160);
    const ref = percentile(band, .96) || percentile(band, 1) || 1;
    refs.push(ref);
    let floor = 0;
    for (let i = 0; i < n; i++) {
      const x = band[i] / ref;
      flux[i] += Math.min(2, Math.max(0, x - floor)) * (band === low ? 1.3 : 1);
      floor = Math.max(x, floor * .8);
    }
  }
  let bpm = requested;
  // Find the groove using overlap-normalised autocorrelation, then refine
  // the fractional tempo by accumulating onset phases over the whole clip.
  if (!bpm) {
    const smooth = flux.map((x, i) => x + .55 * ((flux[i-1] || 0) + (flux[i+1] || 0)));
    function correlation(lag) {
      let dot = 0, l = 0, r = 0;
      for (let i = 0; i + lag < n; i++) {
        const x = smooth[i], y = smooth[i + lag];
        dot += x * y; l += x * x; r += y * y;
      }
      return dot / (Math.sqrt(l * r) + 1e-8);
    }
    let best = -1, period = 50;
    for (let lag = 32; lag <= Math.min(85, n / 2); lag++) {
      const prior = 1 - .35 * Math.abs(Math.log2(lag / 49));
      const score = prior * (correlation(lag) + .48 * correlation(lag * 2)
          + .3 * correlation(lag * 4) + .18 * correlation(Math.round(lag / 2)));
      if (score > best) { best = score; period = lag; }
    }
    bpm = best > .04 ? 6000 / period : 120;
    let strength = 0, refined = bpm;
    const span = Math.ceil(6000 / period ** 2 * 1.3 * 20);
    const active = [];
    for (let i = 0; i < n; i++) if (flux[i] > .14) active.push(i);
    for (let j = -span; j <= span; j++) {
      const candidate = Math.round(bpm * 20) / 20 + j / 20;
      let x=0, y=0, u=0, v=0;
      const omega = tau * candidate / 6000;
      for (const i of active) {
        const f = flux[i], p = Math.cos(i * omega), q = Math.sin(i * omega);
        x += p * f; y += q * f;
        u += (p*p-q*q)*f; v += 2*p*q*f;
      }
      const score = (Math.hypot(x, y) + .55 * Math.hypot(u, v)) *
        (1 - .04 * (j / span) ** 2 + (Number.isInteger(candidate) ? .008 : 0));
      if (score > strength) { strength = score; refined = candidate; }
    }
    bpm = active.length<4 ? 120 : Number(refined.toFixed(2));
  }
  const tick = 240000 / bpm;
  let x=0, y=0, sum=0;
  for (let i = 0; i < n; i++) {
    const angle = tau * i * 160 / tick;
    x += Math.cos(angle) * flux[i]; y += Math.sin(angle) * flux[i]; sum += flux[i];
  }
  let offset = Math.hypot(x,y) < .1 * sum ? 0 : Math.round(tick * Math.atan2(y,x) / tau);
  if (Math.abs(offset) < 100 || offset >= pcm.length / 2) offset = 0;
  return {bpm, tick, offset, low, mid, high, refs};
}

// Hann-windowed spectrum. Zero padding and log-parabolic interpolation
// resolve pitches between frequency bins without tuning against a song.
function analyser(pcm, tick) {
  const n = 4096, width = Math.min(n, Math.round(tick * 1.31));
  const re = new Float64Array(n), im = new Float64Array(n);
  const rev = new Uint16Array(n), mag = new Float64Array(n/2);
  const cs = new Float64Array(n/2), sn = new Float64Array(n/2);
  const win = new Float64Array(width);
  for (let i=1; i<n; i++) rev[i] = (rev[i>>1]>>1) | ((i&1) * n/2);
  for (let i=0; i<n/2; i++) {
    cs[i] = Math.cos(tau*i/n); sn[i] = -Math.sin(tau*i/n);
  }
  for (let i=0; i<width; i++) win[i] = (1 - Math.cos(tau*i/width)) * 2/width;
  return function spectrum(start) {
    const left = Math.round(start + (tick - width) / 2);
    im.fill(0); re.fill(0);
    for (let i=Math.max(0,-left); i<Math.min(width, pcm.length-left); i++)
      re[rev[i]] = pcm[left+i] * win[i];
    for (let half=1; half<n; half*=2) {
      const stride = n/(half*2);
      for (let base=0; base<n; base+=2*half) {
        for (let i=base, k=0; i<base+half; i++,k+=stride) {
          const j=i+half, c=cs[k], s=sn[k];
          const x=re[j]*c-im[j]*s, y=re[j]*s+im[j]*c;
          re[j]=re[i]-x; im[j]=im[i]-y; re[i]+=x; im[i]+=y;
        }
      }
    }
    for (let i=0; i<n/2; i++) mag[i] = Math.sqrt(re[i]**2 + im[i]**2);
    return mag;
  };
}

function peaks(mag, floor) {
  const list = [];
  for (let i=7; i<1110; i++) {
    const m = mag[i];
    if (m < floor || m <= mag[i-1] || m < mag[i+1]) continue;
    const a = Math.log((mag[i-1]+1e-15)/m), b = Math.log((mag[i+1]+1e-15)/m);
    const bin = i + .5 * (a-b)/(a+b || 1);
    const hz = bin * sr / 4096, midi = 69 + 12 * Math.log2(hz / 440);
    if (midi<19.5 || midi>107.49) continue;
    let noise = 0;
    for (const k of [-7, -5, 5, 7]) noise += mag[i+k] * .25;
    if (noise > .55*m) continue;
    const h2 = Math.max(0, (mag[Math.round(2*bin)] || 0) - noise);
    const h3 = Math.max(0, (mag[Math.round(3*bin)] || 0) - noise);
    const level = m - noise;
    list.push({pitch:Math.round(midi), hz, level, h2, h3,
      weight:(level + .45*Math.min(level,h2+h3)) * (hz>1900 ? .65 : 1)});
  }
  return list.sort((a,b) => b.weight-a.weight);
}

function drums(env, start, duration, ref) {
  const k = Math.round(start/160);
  let before=0, peak=0, after=0;
  for (let i=k-5; i<k-1; i++) before += (env[i] || 0)*.25;
  for (let i=k-1; i<=k+Math.min(duration*.5,6); i++) peak=Math.max(peak, env[i] || 0);
  for (let i=k+Math.floor(duration*.68); i<k+Math.floor(duration*.68)+3; i++)
    after += (env[i] || 0)/3;
  return Math.max(0, Math.min(peak - 1.08*before, peak - .63*after) - .095*ref);
}

function extract(pcm, beat, progress) {
  const {tick,offset,low,mid,high,refs} = beat;
  const spec = analyser(pcm, tick);
  const count = Math.max(1, Math.ceil((pcm.length-offset)/tick - .05));
  const roles = [['kick',0],['snare',0],['hat',0],['bass',20],
    ['keys',44],['lead',54],['air',72]];
  const tracks = roles.map(([voice,root]) => ({
    voice, root, events: Array(count).fill(null), h2:0,h3:0,weight:0,
  }));
  const noiseFloor = Math.max(1e-7, Math.min(.035, Math.max(...refs)*.038));
  for (let t=0; t<count; t++) {
    if (!(t%32)) progress(.05 + .75*t/count);
    const start = t*tick+offset, mag = spec(start);
    const list = peaks(mag, noiseFloor);
    const hit = drums(low, start, tick/160, refs[0]);
    const snap = drums(mid, start, tick/160, refs[1]);
    const fizz = drums(high, start, tick/160, refs[2]);
    // Spectral flatness proxy. A clean sinusoid has a few tall peaks and a
    // very low band mean. Keep this energy in the pitched voices.
    function spread(lo,hi) {
      let sum=0, max=1e-10;
      for (let i=lo;i<hi;i++) { sum+=mag[i]; max=Math.max(max,mag[i]); }
      return sum/((hi-lo)*max);
    }
    function power(lo,hi) {
      let sum=0;
      for (let i=lo;i<hi;i++) sum+=mag[i]**2;
      return Math.sqrt(sum/3);
    }
    const sub=power(7,39), body=power(180,780), hiss=power(1000,1950);
    const bassTone = list.find(p=>p.hz < 145);
    const lowSpread = spread(7,39);
    const falling = low[Math.round(start/160)+3] > 1.13*low[Math.round((start+tick)/160)];
    const kick = hit > .14*refs[0] && sub > .44*hit && sub > .25*(body+hiss) &&
      (lowSpread>.185 || !bassTone || (bassTone.hz<90 && falling && lowSpread>.137));
    if (kick) tracks[0].events[t] = {level: Math.min(hit*4.45, sub*2.4, 1)};
    if (snap > .1*refs[1] && spread(180,780)>.09 && snap>fizz*.47 && body>.07*snap && body>.2*fizz)
      tracks[1].events[t] = {level:Math.min(snap*2.3,body*7)};
    if (fizz>.07*refs[2] && spread(1000,1950)>.1 && hiss>.057*fizz)
      tracks[2].events[t] = {level:Math.min(fizz*2.1,hiss*14)};
    const taken = [];
    for (const p of list) {
      if (taken.length===4 || p.weight < .1 * list[0].weight) break;
      if (p.level < .11*(body+hiss)) continue;
      if (kick && p.hz<108) {
        if (lowSpread>.185) continue;
        // Tonal bass underneath the downbeat.
        p.level*=.42;
      }
      if (p.hz < 85 && tracks[0].events[t-1]?.level > p.level*5) continue;
      if (taken.some(q => {
        const ratio=p.hz/q.hz;
        return q.pitch===p.pitch || (ratio>1.5 && ratio<8.5 &&
          Math.abs(ratio-Math.round(ratio)) < .034 && p.level<q.level*.83);
      })) continue;
      let choice = -1, best = -Infinity;
      for (let j=3;j<tracks.length;j++) {
        const role = tracks[j], delta=p.pitch-role.root;
        if (role.events[t] || delta<0 || delta>35) continue;
        const prev = role.events[t-1]?.pitch;
        const score = (prev===p.pitch ? 25 : 0) - Math.abs(p.pitch - [0,0,0,40,59,73,90][j]);
        if (score > best) {choice=j;best=score;}
      }
      if (choice<0) continue;
      const tr=tracks[choice];
      tr.events[t]=p; tr.h2+=Math.min(p.level,p.h2); tr.h3+=Math.min(p.level,p.h3);
      tr.weight+=p.level; taken.push(p);
    }
  }
  return tracks;
}

// Deduplicate exact repetitions first. When the score is still too large,
// spend remaining bytes on the most audible changes in each part. Distances
// compare velocity and pitch, so a quiet fill is cheaper to omit than a riff.
function arrange(parts, head, budget) {
  const bank = [];
  for (const part of parts) {
    const {voice,root,events} = part;
    const levels = events.filter(Boolean).map(e=>e.level);
    if (!levels.length) continue;
    const gain = Math.max(percentile(levels,.98),percentile(levels,1)*.55);
    if (gain<1e-6) continue;
    const bars = [], order = [], counts = [], lookup = new Map(), vectors=[];
    for (let t=0; t<events.length; t+=16) {
      let bar='', prev=null;
      const vec = [];
      for (let i=t; i<t+16; i++) {
        const e = events[i], v = e ? Math.min(9, Math.round(9*e.level/gain)) : 0;
        if (!v) {bar+='.';prev=null;vec.push(0);continue;}
        if (!root) bar+=v;
        else if (prev && prev.pitch===e.pitch && v>prev.v*.57 && v<=prev.v*1.55) bar+='-';
        else {
          bar+=(e.pitch-root).toString(36)+v;
          prev={pitch:e.pitch,v};
        }
        vec.push((e.pitch||1)*10 + (prev?.v||v));
      }
      if (!lookup.has(bar)) {
        lookup.set(bar,bars.length); bars.push(bar); counts.push(0); vectors.push(vec);
      }
      const id=lookup.get(bar);
      order.push(id); counts[id]++;
    }
    const base = {voice,root,gain:+gain.toPrecision(4)};
    if (root) base.tone = [part.h2,part.h3].map(x=>Math.round(x/part.weight*100));
    bank.push({base,bars,order,counts,vectors});
  }
  function pack(entry, ids, sequence) {
    const bars = ids.map(i=>entry.bars[i]);
    const width = bars.length > 64;
    const order = sequence.map(i=>(width?alphabet[i>>6]:'')+alphabet[i%64]).join('');
    return {...entry.base,bars,order};
  }
  const write = tracks => JSON.stringify({...head,tracks});
  const full = write(bank.map(b=>pack(b,b.bars.map((_,i)=>i),b.order)));
  if (full.length <= budget) return full;
  function distance(a,b) {
    let d=0;
    for (let i=0;i<16;i++) {
      const x=a[i],y=b[i],vx=x%10,vy=y%10;
      d += Math.floor(x/10)===Math.floor(y/10) ? (vx-vy)**2 : vx*vx+vy*vy;
    }
    return d;
  }
  for (const b of bank) {
    const silent = '.'.repeat(16);
    if (!b.bars.includes(silent)) {
      b.bars.push(silent); b.vectors.push(Array(16).fill(0)); b.counts.push(0);
    }
    b.ids=[b.bars.indexOf(silent)];
    b.nearest=b.bars.map(()=>0);
    b.dist=b.vectors.map(v=>b.vectors.map(w=>distance(v,w)));
    b.errors=b.dist[b.ids[0]].slice();
    b.scale=Math.pow(b.base.gain,.72);

  }
  const snapshot = () => write(bank.map(b=>pack(b,b.ids,b.order.map(x=>b.nearest[x]))));
  let result=snapshot();
  // Only very long, fast pieces in a tiny budget can run out of space
  // for the index itself. Drop the quietest parts before losing the pulse.
  while (result.length+240>budget && bank.length>1) {
    const energy=b=>b.scale*b.errors.reduce((s,e,i)=>s+e*b.counts[i],0);
    bank.sort((a,b)=>energy(b)-energy(a));
    bank.pop();
    result=snapshot();
  }
  // Each candidate is an observed bar. Reuse it if doing so lowers the
  // weighted error, accounting for the second index byte after 64 bars.
  const blocked = new Set();
  while (true) {
    let best=0, pick, id;
    for (const b of bank) {
      if (blocked.has(b)) continue;
      if (!b.next) {
        let reduction=0;
        for (let i=0; i<b.bars.length; i++) {
          if (b.errors[i]===0) continue;
          const cost=b.bars[i].length+3+(b.ids.length===64?b.order.length:0);
          let delta=0;
          for (let j=0;j<b.errors.length;j++)
            delta+=Math.max(0,b.errors[j]-b.dist[i][j])*b.counts[j];
          const worth=delta*b.scale/cost;
          if (worth>reduction) {reduction=worth;b.next={i,worth};}
        }
      }
      if (b.next?.worth>best) {best=b.next.worth;pick=b;id=b.next.i;}
    }
    if (!pick) break;
    const p=pick;
    const cost=p.bars[id].length+3+(p.ids.length===64?p.order.length:0);
    if (result.length+cost>budget) {blocked.add(p);continue;}
    p.next=null; p.ids.push(id);
    for (let j=0;j<p.errors.length;j++) {
      if (p.dist[id][j]<p.errors[j]) {p.errors[j]=p.dist[id][j];p.nearest[j]=p.ids.length-1;}
    }
    result=snapshot();
  }
  return result;
}

export function encodeScore(pcm,budget=8192,progress=()=>{},bpm=0) {
  if (!(pcm instanceof Float32Array) || !pcm.length || pcm.length>sr*360)
    throw Error('Expected up to six minutes of mono Float32 at 16 kHz');
  if (!Number.isSafeInteger(budget) || budget<2200) throw Error('Score needs at least 2200 bytes');
  if (!Number.isFinite(bpm) || (bpm!==0 && (bpm<40 || bpm>240)))
    throw Error('Choose auto tempo or 40–240 BPM');
  progress(0);
  const beat = rhythm(pcm, bpm);
  const parts = extract(pcm,beat,progress);
  progress(.83);
  const head={v:1,samples:pcm.length,bpm:beat.bpm,offset:beat.offset,steps:4};
  const data=arrange(parts,head,budget);
  if (data.length>budget) throw Error('Score exceeds byte limit');
  progress(1);
  return data;
}

// Standalone player. Keep stringifiable and independent of the analyser.
// Gains control kick + bass, melodic parts + snare, and hats respectively.
export function playScore(data,bass=1,mid=1,high=1){
  let {v:V,samples:n,bpm,offset:o,tracks:T,steps:D}=typeof data=='string'?JSON.parse(data):data;
  let bad=()=>{throw Error('Bad score')};
  if(!(V===1&&D===4&&Number.isInteger(n)&&n>0&&n<=5760000&&bpm>=40&&bpm<=240&&Number.isInteger(o)&&Math.abs(o)<6001&&Array.isArray(T)&&T.length<=8))bad();
  let y=new Float32Array(n),d=240000/bpm,A='0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_',r=1,
    {sin:S,exp:E,min:M,PI}=Math;
  for(let {voice:v,root:p,gain:g,tone:h,bars:B,order:L} of T){
    let k=v=='kick',s=v=='snare',z=B.length>64?2:1,t=0,l=0;
    if(typeof L!='string'||L.length>722||L.length%z||!Array.isArray(B)||!(g>=0&&g<=20&&Number.isInteger(p)&&p>=0&&p<100)||p&&!(h?.[0]>=0&&h[0]<=100&&h[1]>=0&&h[1]<=100))bad();
    g*= (k||v=='bass'?bass:v=='hat'?high:mid)/9;
    for(let i=0;i<L.length;i+=z){
      let b=B[z==1?A.indexOf(L[i]):A.indexOf(L[i])*64+A.indexOf(L[i+1])];
      if(typeof b!='string'||b.length>32||b.length<16)bad();
      for(let j=0;j<b.length;t++){
        let c=b[j++];
        if(c=='.'||c=='-')continue;
        let a=g*(p?+b[j++]:+c),w=p?PI*.055*2**((p+parseInt(c,36)-69)/12):0,
          x=Math.round(o+t*d),q=1;
        if(!Number.isFinite(w+a))bad();
        while(b[j]=='-'){j++;q++}
        let N=p?Math.round(q*d):k?4000:s?3000:1500;
        for(let u=Math.max(0,-x);u<N&&u+x<n;u++){
          let f=w*u,b0;
          if(p)b0=(S(f)+.01*(h[0]*S(f*2)+h[1]*S(f*3)))*M(1,u/58,(N-u)/160);
          else if(k)b0=S(.0204*u+14*(1-E(-u/240)))*E(-u/1250);
          else{
            r=(r*16807)%2147483647;
            let m=r/1073741824-1;
            b0=s?(.67*m+.5*S(.074*u))*E(-u/770):(m-l)*.68*E(-u/355);
            l=m;
          }
          y[x+u]+=a*b0*M(1,(N-u)/54);
        }
        t+=q-1;
      }
      if(t!==16*(i/z+1))bad();
    }
  }
  for(let i=0;i<n;i++)y[i]/=Math.sqrt(1+y[i]*y[i]);
  return y;
}

// Portable Strudel sketch. Built-in drum sounds replace our procedural
// percussion. The first grid line becomes the cycle start in the REPL.
export function strudel(data) {
  const {bpm,tracks}=typeof data==='string'?JSON.parse(data):data;
  if (!(Number.isFinite(bpm)&&bpm>=40&&bpm<=240)) throw Error('Bad tempo');
  const lines=[];
  for (const {voice,root,gain,tone,bars,order} of tracks) {
    const drum={kick:'bd',snare:'sd',hat:'hh'}[voice];
    const width=bars.length>64?2:1;
    const patterns=[],volumes=[];
    for (let i=0;i<order.length;i+=width) {
      const id = width===1 ? alphabet.indexOf(order[i])
        : alphabet.indexOf(order[i])*64+alphabet.indexOf(order[i+1]);
      const bar=bars[id], notes=[], gains=[];
      for (let j=0;j<bar.length;) {
        const c=bar[j++];
        if (c==='.'||c==='-') {notes.push('~');gains.push('0');continue;}
        const pitch=root?Number(root)+parseInt(c,36):drum;
        const v=root?Number(bar[j++]):Number(c);
        let duration=1;
        while (bar[j]==='-') {j++;duration++;}
        const hold=duration===1?'':'@'+duration;
        notes.push(pitch+hold);
        gains.push(Number((gain*v/9).toFixed(3))+hold);
      }
      patterns.push('['+notes.join(' ')+']');
      volumes.push('['+gains.join(' ')+']');
    }
    const wave=root?'.s("'+(tone[0]+tone[1]>28?'triangle':'sine')+'")':'';
    lines.push('  '+(root?'note':'s')+'("<'+patterns.join(' ')+'>")'+wave+
      '\n    .gain("<'+volumes.join(' ')+'>")');
  }
  return 'setcps('+(bpm/240)+')\nstack(\n'+(lines.join(',\n')||'  s("~")')+'\n)\n';
}
