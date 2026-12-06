// Análisis de audio y video: envolvente, coro, mejores momentos, silencios y encuadre.

export const ENV_HZ = 20;

/** Envolvente RMS a ENV_HZ valores por segundo a partir de PCM mono. */
export function envelope(pcm, sr) {
  const step = Math.round(sr / ENV_HZ), n = Math.floor(pcm.length / step), env = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < step; j++) { const v = pcm[i * step + j]; s += v * v; } env[i] = Math.sqrt(s / step); }
  return env;
}

// ---------- FFT (radix-2, en el lugar) ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/** Croma (12 notas) cada `hop` segundos. Devuelve {chroma: Float32Array[n*12], energy, hop}. */
export function chromagram(pcm, sr, hop = 0.25) {
  const N = 4096, H = Math.round(sr * hop), frames = Math.max(0, Math.floor((pcm.length - N) / H) + 1);
  const chroma = new Float32Array(frames * 12), energy = new Float32Array(frames);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  const pc = new Int8Array(N / 2).fill(-1);
  for (let k = 1; k < N / 2; k++) { const f = k * sr / N; if (f >= 65 && f <= 2100) pc[k] = ((Math.round(12 * Math.log2(f / 440)) % 12) + 12 + 9) % 12; }
  const re = new Float32Array(N), im = new Float32Array(N);
  for (let fI = 0; fI < frames; fI++) {
    const o = fI * H; let e = 0;
    for (let i = 0; i < N; i++) { const v = pcm[o + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
    energy[fI] = Math.sqrt(e / N);
    fft(re, im);
    const c = chroma.subarray(fI * 12, fI * 12 + 12);
    for (let k = 1; k < N / 2; k++) if (pc[k] >= 0) c[pc[k]] += Math.log1p(100 * Math.hypot(re[k], im[k]));
    let norm = 0; for (let j = 0; j < 12; j++) norm += c[j] * c[j]; norm = Math.sqrt(norm) || 1;
    for (let j = 0; j < 12; j++) c[j] /= norm;
  }
  return { chroma, energy, hop, frames };
}

/**
 * Busca el coro: el tramo de `winSec` segundos que más se repite en la canción (similitud de croma
 * con otro momento de la canción), favoreciendo las partes con más energía.
 */
export function findChorus({ chroma, energy, hop, frames }, winSec) {
  const W = Math.max(4, Math.round(winSec / hop)), minLag = Math.round(Math.max(6, winSec * 0.8) / hop);
  if (frames < W + minLag + 2) return null;
  const best = new Float32Array(frames).fill(0);
  const sim = new Float32Array(frames), pre = new Float64Array(frames + 1);
  for (let lag = minLag; lag < frames - W; lag++) {
    const n = frames - lag;
    for (let i = 0; i < n; i++) { let s = 0; const a = i * 12, b = (i + lag) * 12; for (let j = 0; j < 12; j++) s += chroma[a + j] * chroma[b + j]; sim[i] = s; }
    pre[0] = 0; for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + sim[i];
    for (let i = 0; i + W <= n; i++) {
      const m = (pre[i + W] - pre[i]) / W;
      if (m > best[i]) best[i] = m;            // este tramo se repite más adelante
      if (m > best[i + lag]) best[i + lag] = m; // y el de más adelante se repite antes
    }
  }
  let emax = 0; for (let i = 0; i < frames; i++) emax = Math.max(emax, energy[i]);
  const epre = new Float64Array(frames + 1); for (let i = 0; i < frames; i++) epre[i + 1] = epre[i] + energy[i];
  let bi = 0, bs = -1;
  for (let i = 0; i + W <= frames; i++) {
    const loud = (epre[i + W] - epre[i]) / W / (emax || 1);
    const score = best[i] * (0.55 + 0.45 * loud);
    if (score > bs) { bs = score; bi = i; }
  }
  // empezar en un golpe: el mayor aumento de energía dentro de ±1 s
  const r = Math.round(1 / hop); let si = bi, rise = -Infinity;
  for (let i = Math.max(1, bi - r); i <= Math.min(frames - W, bi + r); i++) { const d = energy[i] - energy[i - 1]; if (d > rise) { rise = d; si = i; } }
  return { start: si * hop, score: bs };
}

/** Rasgos de video a partir de cuadros RGB pequeños: movimiento, cortes de escena y centro de interés. */
export function videoFeatures(rgb, w, h, times) {
  const n = times.length, px = w * h;
  const motion = new Float32Array(n), cx = new Float32Array(n), cuts = [];
  let prev = null;
  const col = new Float32Array(w);
  for (let f = 0; f < n; f++) {
    const o = f * px * 3, gray = new Float32Array(px);
    col.fill(0);
    for (let p = 0; p < px; p++) {
      const r = rgb[o + p * 3], g = rgb[o + p * 3 + 1], b = rgb[o + p * 3 + 2];
      gray[p] = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const skin = r > 95 && g > 40 && b > 20 && mx - mn > 15 && Math.abs(r - g) > 15 && r > g && r > b ? 1 : 0;
      col[p % w] += skin * 3;
    }
    let m = 0;
    if (prev) {
      for (let p = 0; p < px; p++) { const d = Math.abs(gray[p] - prev[p]); m += d; col[p % w] += d / 40; }
      m /= px;
    }
    // bordes (detalle) por columna
    for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) col[x] += Math.abs(gray[y * w + x] - gray[y * w + x - 1]) / 120;
    motion[f] = m;
    if (prev && m > 38) cuts.push(times[f]);
    let s = 0, sw = 0;
    for (let x = 0; x < w; x++) { const wgt = col[x] * (1 - 0.35 * Math.abs(x / (w - 1) - 0.5)); s += wgt * (x + 0.5) / w; sw += wgt; }
    cx[f] = sw > 0 ? s / sw : 0.5;
    prev = gray;
  }
  return { motion, cx, cuts, times };
}

/** Suaviza la trayectoria del encuadre: mantiene la cámara quieta salvo que el sujeto se aleje. */
export function smoothPath(times, cx, cuts) {
  const out = []; let cur = cx[0] ?? 0.5, vel = 0;
  const cutSet = cuts.map(t => t);
  for (let i = 0; i < times.length; i++) {
    const t = times[i], target = cx[i];
    if (cutSet.some(c => Math.abs(c - t) < 0.01)) { cur = target; vel = 0; }
    else if (Math.abs(target - cur) > 0.05) { vel = 0.5 * vel + 0.5 * (target - cur) * 0.6; cur += vel; }
    else vel *= 0.5;
    out.push([t, Math.min(1, Math.max(0, cur))]);
  }
  return out;
}

function normalize(a) { let mx = 0; for (const v of a) mx = Math.max(mx, v); return a.map(v => mx ? v / mx : 0); }

/** Puntaje por segundo combinando sonido, movimiento y cambios de escena. */
export function interestPerSecond({ env, vf }, range) {
  const [s, e] = range, n = Math.ceil(e - s);
  const loud = new Float32Array(n), exc = new Float32Array(n), mot = new Float32Array(n), cut = new Float32Array(n);
  if (env) for (let i = 0; i < n; i++) {
    let m = 0, v = 0, c = 0;
    for (let k = Math.floor((s + i) * ENV_HZ); k < Math.floor((s + i + 1) * ENV_HZ) && k < env.length; k++) { m += env[k]; v += Math.abs(env[k] - (env[k - 1] || 0)); c++; }
    loud[i] = c ? m / c : 0; exc[i] = c ? v / c : 0;
  }
  if (vf) {
    const cnt = new Float32Array(n);
    vf.times.forEach((t, f) => { const i = Math.floor(t - s); if (i >= 0 && i < n) { mot[i] += vf.motion[f]; cnt[i]++; } });
    for (let i = 0; i < n; i++) if (cnt[i]) mot[i] /= cnt[i]; else if (i) mot[i] = mot[i - 1];
    vf.cuts.forEach(t => { const i = Math.floor(t - s); if (i >= 0 && i < n) cut[i] = 1; });
  }
  const L = normalize(Array.from(loud)), X = normalize(Array.from(exc)), M = normalize(Array.from(mot));
  return L.map((_, i) => 0.4 * L[i] + 0.25 * X[i] + (vf ? 0.3 * M[i] + 0.05 * cut[i] : 0.35 * L[i]));
}

/** Elige `count` ventanas de `len` segundos que no se cruzan, con el mayor puntaje. */
export function pickHighlights(score, range, len, count, cuts = []) {
  const [s, e] = range, n = score.length, W = Math.min(n, Math.round(len));
  if (W <= 0) return [];
  const pre = [0]; for (let i = 0; i < n; i++) pre.push(pre[i] + score[i]);
  const cand = [];
  for (let i = 0; i + W <= n; i++) cand.push([i, (pre[i + W] - pre[i]) / W]);
  cand.sort((a, b) => b[1] - a[1]);
  const chosen = [];
  for (const [i] of cand) {
    if (chosen.length >= count) break;
    if (chosen.every(j => i + W <= j || j + W <= i)) chosen.push(i);
  }
  chosen.sort((a, b) => a - b);
  return chosen.map(i => {
    let a = s + i;
    const near = cuts.find(c => c >= a - 1.5 && c <= a + 1.5); // empezar en un cambio de escena si hay uno cerca
    if (near != null) a = near;
    a = Math.max(s, Math.min(a, e - len));
    return [a, Math.min(e, a + len)];
  });
}

/** Tramos con sonido (quita silencios de más de `minGap` s dejando un margen). */
export function keptIntervals(env, range, minGap = 0.6, pad = 0.15) {
  const [s, e] = range, a = Math.floor(s * ENV_HZ), b = Math.min(env.length, Math.ceil(e * ENV_HZ));
  const vals = Array.from(env.slice(a, b)).sort((x, y) => x - y);
  if (!vals.length) return [[s, e]];
  const ref = vals[Math.floor(vals.length * 0.95)] || 1e-4;
  const thr = Math.max(ref * 0.06, 0.004);
  const out = []; let i = a, silentStart = null;
  const flush = (from, to) => { if (to - from > 0.05) out.push([from, to]); };
  let segStart = s;
  for (; i <= b; i++) {
    const silent = i < b && env[i] < thr;
    if (silent && silentStart == null) silentStart = i;
    if ((!silent || i === b) && silentStart != null) {
      const g0 = silentStart / ENV_HZ, g1 = i / ENV_HZ;
      if (g1 - g0 >= minGap && g0 > s + 0.01 && i < b) { flush(segStart, Math.min(e, g0 + pad)); segStart = Math.max(s, g1 - pad); }
      else if (g1 - g0 >= minGap && g0 <= s + 0.01) segStart = Math.max(s, g1 - pad);
      else if (g1 - g0 >= minGap && i === b) { flush(segStart, Math.min(e, g0 + pad)); segStart = null; }
      silentStart = null;
    }
  }
  if (segStart != null) flush(segStart, e);
  return out.length ? out : [[s, e]];
}

/** Reparte tramos en partes de hasta L segundos. `cutFn(a,b)` elige dónde partir un tramo largo. */
export function packIntervals(intervals, L, cutFn) {
  const parts = []; let cur = [], curDur = 0;
  const push = () => { if (cur.length) parts.push({ segs: cur, dur: curDur }); cur = []; curDur = 0; };
  const queue = intervals.map(x => x.slice());
  while (queue.length) {
    const [a, b] = queue.shift(), d = b - a;
    if (curDur + d <= L + 0.02) { cur.push([a, b]); curDur += d; continue; }
    const room = L - curDur;
    if (room >= 3 || !cur.length) {
      // partir este tramo para llenar la parte actual
      const target = a + (cur.length ? room : L);
      const c = cutFn ? cutFn(Math.max(a + 0.5, target - Math.min(4, (target - a) * 0.3)), target) : target;
      cur.push([a, c]); curDur += c - a; push(); queue.unshift([c, b]);
    } else { push(); queue.unshift([a, b]); }
  }
  push();
  return parts;
}
