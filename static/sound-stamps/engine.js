// Spectral score v1. Input and output are mono, 16 kHz.
// 01 | sample count (24-bit BE) | log2 tone hop | log2 noise hop
// Each center holds a count followed by that many 24-bit partials.
// Hops <= 2048 use 13 bits of Hz and 5 bits of phase. Longer hops use
// 14 bits of half-Hz and 4 bits of phase. Six bits store the log level.
// The tail holds two 4-bit noise envelopes per noise hop. No PCM is stored.
// This function also runs inside the stamp. Keep it closed over built-ins only.
export function render(data, bass = 1, mid = 1, high = 1) {
  let i = 0;
  const d = atob(data), b = () => d.charCodeAt(i++);
  if (b() !== 1) throw Error("Score version");
  const n = b() * 65536 + b() * 256 + b(), h = 2 ** b(), r = 2 ** b();
  if (!n || !h || !r || h < 512 || h > 16384 || r < 64 || r > 16384) throw Error("Score");
  const y = new Float32Array(n), w = new Float32Array(2*h), p = Math.PI;
  for (let j = 0; j < 2*h; j++) w[j] = .5 - .5*Math.cos(p*j/h);
  for (let t = -h; t < n; t += h) {
    for (let m = b(); m > 0; m--) {
      const v = b()*65536 + b()*256 + b(), f = h <= 2048 ? v >> 11 << 1 : v >> 10;
      const a = 2 ** (((v & 63) - 62)/6) * (f < 400 ? bass : f < 4000 ? mid : high);
      const z = f*p/16000, q = (h <= 2048 ? (v >> 6 & 31)/16 : (v >> 6 & 15)/8)*p - h*z;
      let l = a*Math.cos(q-z), s = a*Math.cos(q);
      const k = 2*Math.cos(z);
      for (let j = 0; j < 2*h && j+t < n; j++) {
        if (j+t >= 0) y[j+t] += w[j]*s;
        const u = k*s - l;
        l = s;
        s = u;
      }
    }
  }
  const g = u => u ? 2 ** ((u-15)/2) : 0;
  let e = 99, l = 0, m = 0, x = 0, z = 0, o = 0, a = 0, c = 0, peak = 1;
  for (let t = 0; t < n; t += r) {
    const v = b(), A = g(v >> 4)*mid, C = g(v & 15)*high;
    const k = Math.min(64,r), u = (A-a)/k, w = (C-c)/k;
    for (let j = 0; j < r && t+j < n; j++) {
      e = (Math.imul(1664525,e)+1013904223) | 0;
      const s = e/4294967296;
      l += .47*((e<<13)/4294967296-l);
      m += .47*(l-m);
      x += .16*(m-x);
      if (j < k) { a += u; c += w; }
      y[t+j] += a*(m-x) + c*(s-2*z+o);
      o = z;
      z = s;
      peak = Math.max(peak,Math.abs(y[t+j]));
    }
    a = A; c = C;
  }
  if (i !== d.length) throw Error("Score length");
  if (peak > 1) for (let j = 0; j < n; j++) y[j] /= peak;
  return y;
}

// Real signal, Hann-weighted at each frame center, with 2x zero padding.
// The FFT is wrapped around index zero so phase is relative to the center.
function analyzer(hop) {
  const n = hop * 4;
  const real = new Float64Array(n);
  const imag = new Float64Array(n);
  const sine = new Float64Array(n);
  const cosine = new Float64Array(n);
  const window = new Float64Array(2 * hop);
  const bits = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    sine[i] = Math.sin(i * Math.PI * 2 / n);
    cosine[i] = Math.cos(i * Math.PI * 2 / n);
    bits[i] = (bits[i >> 1] >> 1) + (i % 2) * n / 2;
    if (i < 2 * hop) window[i] = (1 - Math.cos(i * Math.PI / hop)) / hop;
  }
  const lo = Math.max(2, Math.ceil(24 * n / 16000));
  const hi = n / 2 - 2;
  const weight = new Float64Array(n / 2);
  for (let i = lo; i < hi; i++) {
    const hz = i * 16000 / n;
    // With few partials per frame, favor the strongest fundamentals.
    const emphasis = Math.min(2.6, 0.55 + hz / 400);
    weight[i] = hop === 1024 ? 1 + .2 * (emphasis - 1) : emphasis;
  }
  // Oversampled response of the Hann window. Removing the whole main lobe
  // prevents a single strong bass partial consuming several score slots.
  const kernel = new Float64Array(8 * 256 + 1);
  for (let i = 0; i < kernel.length; i++) {
    const x = i / 512;
    kernel[i] = x === 0 ? 1 : x === 1 ? .5 :
      Math.sin(Math.PI * x) / (Math.PI * x * (1 - x * x));
  }
  const power = (i) => real[i] * real[i] + imag[i] * imag[i];
  return (pcm, center, gain, limit) => {
    real.fill(0);
    imag.fill(0);
    for (let j = -hop; j < hop; j++) {
      if (center + j >= 0 && center + j < pcm.length) {
        real[bits[(j+n)%n]] = pcm[center + j] * gain * window[j + hop];
      }
    }
    for (let span = 1; span < n; span *= 2) {
      const step = n / (2 * span);
      for (let start = 0; start < n; start += 2 * span) {
        for (let j = 0; j < span; j++) {
          const i = start + j, k = i + span;
          const c = cosine[j * step], s = sine[j * step];
          const a = real[k] * c + imag[k] * s;
          const b = imag[k] * c - real[k] * s;
          real[k] = real[i] - a;
          imag[k] = imag[i] - b;
          real[i] += a;
          imag[i] += b;
        }
      }
    }
    const result = [];
    let strongest = 0;
    for (let j = 0; j < limit; j++) {
      let best = 0, score = 0;
      for (let i = lo; i < hi; i++) {
        const value = power(i) * weight[i];
        if (value > score) {
          score = value;
          best = i;
        }
      }
      if (score < Math.max(0.0000006, strongest * .00002)) break;
      if (j === 0) strongest = score;
      const left = Math.log(power(best - 1) + 1e-22);
      const right = Math.log(power(best + 1) + 1e-22);
      const top = Math.log(power(best));
      const denominator = 2 * (2 * top - left - right);
      const delta = denominator > 0
        ? Math.max(-.5, Math.min(.5, (right - left) / denominator)) : 0;
      const frequency = best + delta;
      const response = kernel[Math.round(Math.abs(delta) * 256)];
      const a = real[best] / response, b = imag[best] / response;
      const steps = hop <= 2048 ? 32 : 16;
      const phase = Math.round(Math.atan2(b, a) * steps / (2 * Math.PI)) & (steps - 1);
      const level = Math.round(62 + 3 * Math.log2(a*a + b*b));
      if (level < 0) break;
      const unit = hop <= 2048 ? 16000 : 32000;
      const code = Math.round(frequency * unit / n) * steps * 64 +
        phase * 64 + Math.min(63, level);
      // Keep at least the dominant voice in each audible frame when
      // capacity allows. The other peaks compete across the whole track.
      const rank = score / strongest ** (hop === 1024 ? .25 : .66) + (j === 0 ? 4 : 0);
      result.push({ code, rank });
      for (let i = Math.max(0, best-7); i <= best+7; i++) {
        const scale = kernel[Math.round(Math.abs(i - frequency) * 256)];
        real[i] -= a * scale;
        imag[i] -= b * scale;
      }
    }
    return result;
  };
}

function toText(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(text);
}

function envelopes(pcm, gain, tones, hop, levels, sparse) {
  const quantize = (v) => Math.min(15, Math.max(0, Math.round(15 + Math.log2(v))));
  let low = 0, slow = 0, last = 0, earlier = 0;
  for (let i = 0; i < levels.length; i++) {
    const start = i * hop;
    const end = Math.min(pcm.length, start + hop);
    let body = 0, air = 0, total = 0;
    for (let j = start; j < end; j++) {
      const sample = pcm[j] * gain;
      const x = sample - tones[j];
      low += .47 * (x - low);
      slow += .16 * (low - slow);
      body += (low - slow) ** 2;
      air += (x - 2 * last + earlier) ** 2;
      total += sample * sample;
      earlier = last;
      last = x;
    }
    body = Math.max(0, body - total * .00045) / (end - start);
    air = Math.max(0, air - total * .015) / (end - start);
    // A sparse tonal model leaves more pitched energy in the residual.
    // Scale back the shaped noise to avoid masking the recovered tones.
    levels[i] = quantize((sparse ? 20 : 30) * body) * 16 +
      quantize((sparse ? .15 : .19) * air);
  }
}

// Score budgets are ASCII bytes, including base64 expansion. Higher densities
// shorten the analysis hop for fast transients and add simultaneous voices.
export function encode(pcm, budget, progress = () => {}) {
  if (!(pcm instanceof Float32Array) || !pcm.length || pcm.length > 0xffffff) {
    throw new RangeError("Expected 1 to 16,777,215 mono samples at 16 kHz.");
  }
  if (!Number.isFinite(budget) || budget < 24) {
    throw new RangeError("Invalid score budget.");
  }
  progress(0);
  const n = pcm.length;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  if (!Number.isFinite(peak)) throw new RangeError("Invalid audio sample.");
  const gain = peak === 0 ? 1 : .9 / peak;
  const capacity = Math.floor(budget / 4) * 3;
  const density = capacity * 16000 / n;
  const h = density >= 420 ? 9 : density >= 135 ? 10 :
    density >= 58 ? 11 : density >= 25 ? 12 : density >= 11 ? 13 : 14;
  const r = Math.max(6, Math.min(14, Math.round(Math.log2(130000 / density))));
  const hop = 2 ** h, noiseHop = 2 ** r;
  const frames = Math.ceil(n / hop) + 1;
  const noiseCount = Math.ceil(n / noiseHop);
  const overhead = 6 + frames + noiseCount;
  const maxTones = Math.floor((capacity - overhead) / 3);
  if (maxTones < 1) throw new RangeError("Raise the score budget or shorten the clip.");
  const analysis = analyzer(hop);
  const limit = Math.min(255, Math.ceil(maxTones / frames * 1.8) + 4);
  const slots = [];
  const candidates = [];
  for (let i = 0; i < frames; i++) {
    const peaks = analysis(pcm, i * hop, gain, limit);
    slots.push(peaks);
    for (const p of peaks) candidates.push(p);
    if (i % Math.ceil(frames / 100) === 0) progress(.8 * i / frames);
  }
  // Prefer strong local harmonics, while allowing dense passages a larger
  // share of the score than isolated tones or silence.
  candidates.sort((a, b) => b.rank - a.rank);
  const count = Math.min(maxTones, candidates.length);
  for (let j = 0; j < count; j++) candidates[j].selected = true;
  const bytes = new Uint8Array(overhead + count * 3);
  bytes.set([1, n >>> 16, n >>> 8, n, h, r]);
  let cursor = 6;
  for (const peaks of slots) {
    const pos = cursor++;
    for (const p of peaks) {
      if (!p.selected) continue;
      bytes[pos]++;
      bytes[cursor++] = p.code >>> 16;
      bytes[cursor++] = p.code >>> 8;
      bytes[cursor++] = p.code;
    }
  }
  progress(.86);
  // Simulate the exact stored partials before measuring the residual.
  const tones = render(toText(bytes));
  progress(.94);
  envelopes(pcm, gain, tones, noiseHop, bytes.subarray(cursor), hop === 1024);
  progress(1);
  return toText(bytes);
}
