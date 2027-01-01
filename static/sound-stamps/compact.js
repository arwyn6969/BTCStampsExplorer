// Playback-only format. The editor keeps its human-readable v1 document.
// The HTML contains this fixed function and one positional JSON literal.
// Validation is paid for at export time. Nothing from the score is code.
const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
const voices = ["kick", "snare", "hat", "bass", "keys", "lead", "air"];

function requireValid(ok) {
  if (!ok) throw Error("Invalid score for playback.");
}

// Each row is [voice family, gain, patterns, order, root?, second?, third?].
// The compact order uses ASCII 63..126, one or two digits per pattern.
// Keep arithmetic and the noise generator in sync with playScore. Avoid
// reordering even muted percussion, since it advances the noise state.
const synth = ([n,d,o,...T],a=1,b=1,c=1)=>{
  let y=new Float32Array(n),r=1,{sin:S,exp:E,min:M,round:G}=Math;
  d=24e4/d;
  for(let [v,g,B,L,p,h,j]of T){
    let t=0,l=0,i=0,I=()=>L.charCodeAt(i++)-63;
    g*=(v==2?c:v%3?b:a)/9;
    while(i<L.length){
      let H=B[B.length>64?I()*64+I():I()];
      for(let k=0;k<H.length;t++){
        let C=H[k++];
        if(C<'0')continue;
        let A=g*(p?H[k++]:C),w=p?Math.PI*.055*2**((p+parseInt(C,36)-69)/12):0,x=G(o+t*d),q=1;
        while(H[k]=='-'){k++;q++}
        let N=p?G(q*d):v?v==1?3e3:1500:4e3;
        for(let u=Math.max(0,-x);u<N&&u+x<n;u++){
          let f=w*u,z;
          if(p)z=(S(f)+.01*(h*S(f*2)+j*S(f*3)))*M(1,u/58,(N-u)/160);
          else if(!v)z=S(.0204*u+14*(1-E(-u/240)))*E(-u/1250);
          else{
            let m=(r=r*16807%2147483647)/1073741824-1;
            z=v==1?(.67*m+.5*S(.074*u))*E(-u/770):(m-l)*.68*E(-u/355);
            l=m;
          }
          y[x+u]+=A*z*M(1,(N-u)/54);
        }
        t+=q-1;
      }
    }
  }
  for(let i=0;i<n;i++)y[i]/=Math.sqrt(1+y[i]*y[i]);
  return y;
};

// Strip indentation from the fixed renderer only. Serialized scores are
// never interpolated into its source, even for edited score documents.
const source = synth.toString().replace(/\n */g,"");

export function compactScore(data) {
  // The size estimator requests just the renderer before analysis.
  if (data === "{}") return {source,value:"[]"};
  const {v,samples:n,bpm,offset,steps,tracks} = typeof data === "string" ? JSON.parse(data) : data;
  requireValid(v===1 && steps===4 && Number.isInteger(n) && n>0 && n<=5760000 &&
    Number.isFinite(bpm) && bpm>=40 && bpm<=240 && Number.isInteger(offset) && Math.abs(offset)<=6000 &&
    Array.isArray(tracks) && tracks.length<=8);
  const compact = [n,bpm,offset];
  for (const {voice,gain,root,tone,bars,order} of tracks) {
    const family = Math.min(4,voices.indexOf(voice));
    requireValid(family>=0 && Number.isFinite(gain) && gain>=0 && gain<=20 &&
      Array.isArray(bars) && bars.length>0 && bars.length<=361 &&
      typeof order==="string" && order.length>0);
    const pitched = family>=3;
    if (pitched) {
      requireValid(Number.isInteger(root) && root>=1 && root<=91 && Array.isArray(tone) &&
        tone.length===2 && tone.every(x=>Number.isFinite(x) && x>=0 && x<=100));
    } else requireValid(root===0);
    const pattern = pitched ? /^(?:[a-z0-9][1-9]|[.-]){16}$/ : /^[1-9.]{16}$/;
    for (const bar of bars) requireValid(typeof bar==="string" && bar.length<=32 && pattern.test(bar));
    const width = bars.length>64 ? 2 : 1;
    requireValid(order.length%width===0 && order.length<=361*width);
    const bank = [], ids = [], dictionary = new Map();
    for(let i=0;i<order.length;i+=width) {
      const a=alphabet.indexOf(order[i]), b=width===2?alphabet.indexOf(order[i+1]):0;
      const index=width===2?a*64+b:a;
      requireValid(a>=0 && b>=0 && index<bars.length);
      const bar=bars[index];
      if (!dictionary.has(bar)) {
        dictionary.set(bar,bank.length);
        bank.push(bar);
      }
      ids.push(dictionary.get(bar));
    }
    // Assign the rarest index to the one digit that requires a JSON escape.
    if (bank.length>29) {
      const freq=bank.map(()=>0);
      for(const id of ids)freq[id]++;
      const least=freq.indexOf(Math.min(...freq));
      [bank[least],bank[29]]=[bank[29],bank[least]];
      for(let k=0;k<ids.length;k++) ids[k]=ids[k]===least?29:ids[k]===29?least:ids[k];
    }
    const digit = x=>String.fromCharCode(x+63);
    const seq=ids.map(i=>(bank.length>64?digit(i>>6):"")+digit(i%64)).join("");
    const row=[family,gain,bank,seq];
    if (pitched) row.push(root,tone[0],tone[1]);
    compact.push(row);
  }
  return {source,value:JSON.stringify(compact).replaceAll("<","\\u003c")};
}
