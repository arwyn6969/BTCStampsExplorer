// Reversible, adaptive byte-renormalized binary rANS. First six bytes are
// the original score header. Contexts encode per-frame counts, first and
// later frequency prefixes, level deltas and per-hop noise envelopes.
export function pack(data) {
  const raw = atob(data), ops = [], zero = [], total = [];
  let i = 6;
  if (raw.charCodeAt(0) !== 1 || raw.length < 9 ||
    raw.charCodeAt(4) < 9 || raw.charCodeAt(4) > 14 ||
    raw.charCodeAt(5) < 6 || raw.charCodeAt(5) > 14) {
    throw Error("Invalid spectral score");
  }
  function put(c, n, v) {
    let k = c;
    for (let j = n - 1; j >= 0; j--) {
      const bit = (v >>> j) & 1;
      const z = (zero[k] || 0) + 1, t = (total[k] || 0) + 2;
      const p = c ? 1 + Math.floor(z * 4094 / t) : 2048;
      ops.push(p * 2 + bit);
      if (c) {
        zero[k] = z - bit;
        total[k] = t - 1;
        k = 2 * k + bit;
      }
    }
  }
  const b = () => raw.charCodeAt(i++);
  const length = raw.charCodeAt(1)*65536 + raw.charCodeAt(2)*256 + raw.charCodeAt(3);
  const hop = 2 ** raw.charCodeAt(4);
  for (let t = -hop; t < length; t += hop) {
    const count = b();
    if (i + count * 3 > raw.length) throw Error("Truncated spectral score");
    put(8,8,count);
    let a = 0;
    for (let j = 0; j < count; j++) {
      const v = b()*65536 + b()*256 + b();
      put(j ? 10 : 9,8,v>>16);
      put(0,10,v>>6);
      put(j ? 12 : 11,6,v-a);
      a = v & 63;
    }
  }
  if (raw.length - i !== Math.ceil(length / 2 ** raw.charCodeAt(5))) {
    throw Error("Invalid spectral tail");
  }
  while (i < raw.length) put(13,8,b());
  let state = 8388608;
  const bytes = [];
  while (ops.length) {
    const op = ops.pop(), p = op >> 1;
    const start = op & 1 ? p : 0, f = op & 1 ? 4096-p : p;
    while (state >= f * 524288) {
      bytes.push(state & 255);
      state >>>= 8;
    }
    state = Math.floor(state/f) * 4096 + (state % f) + start;
  }
  for (let i = 0; i < 4; i++) {
    bytes.push(state & 255);
    state >>>= 8;
  }
  let packed = raw.slice(0,6);
  bytes.reverse();
  for (let j = 0; j < bytes.length; j += 8192) {
    packed += String.fromCharCode(...bytes.slice(j, j + 8192));
  }
  return btoa(packed);
}

export function unpack(data) {
  let d=atob(data),i=1,b=()=>d.charCodeAt(i++),n=b()*65536+b()*256+b(),h=2**b(),r=2**b(),x=b()*16777216+b()*65536+b()*256+b(),s=d.slice(0,6),a=[],t=[],w=String.fromCharCode;
  if(d[0]!=="\x01"||!n||h<512||h>16384||r<64||r>16384)throw Error("Score");
  function g(c,l){
    let k=c,v=0;
    while(l--){
      let z=(a[k]||0)+1,u=(t[k]||0)+2,p=c?1+(z*4094/u|0):2048,m=x&4095,q=+(m>=p);
      x=(x>>>12)*(q?4096-p:p)+m-q*p;
      while(x<8388608)x=x*256+b();
      if(c){a[k]=z-q;t[k]=u-1;k=k*2+q}
      v=v*2+q;
    }
    return v;
  }
  for(let j=-h;j<n;j+=h){
    let m=g(8,8),p=0;
    s+=w(m);
    for(let o=0;o<m;o++){
      let f=g(o?10:9,8),v=g(0,10);
      p=p+g(o?12:11,6)&63;
      s+=w(f,v>>2,(v&3)*64+p);
    }
  }
  for(let j=0;j<n;j+=r)s+=w(g(13,8));
  if(i!==d.length||x!==8388608)throw Error("Score");
  return btoa(s);
}
