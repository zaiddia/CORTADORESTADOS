// Detección de pulso (beats) para cortar al ritmo de la música.

/** Envolvente de inicios de nota (spectral flux simplificado) a ~43 valores por segundo. */
export function onsetEnvelope(pcm, sr) {
  const N = 1024, H = 256, frames = Math.max(0, Math.floor((pcm.length - N) / H));
  const bands = 8, prev = new Float32Array(bands), env = new Float32Array(frames);
  const edges = [0, 2, 4, 8, 16, 32, 64, 128, 256];  // en muestras del filtro de diferencias (bandas aproximadas por energía local)
  for (let f = 0; f < frames; f++) {
    const o = f * H;
    // energía en bandas usando diferencias de distinta escala (pasa-altos crecientes)
    let flux = 0;
    for (let b = 0; b < bands; b++) {
      const lag = edges[b + 1];
      let e = 0;
      for (let i = lag; i < N; i += 2) { const d = pcm[o + i] - pcm[o + i - lag]; e += d * d; }
      const le = Math.log1p(1000 * e / N);
      const diff = le - prev[b]; if (diff > 0) flux += diff;
      prev[b] = le;
    }
    env[f] = flux;
  }
  // quitar tendencia (media local) y normalizar
  const w = 16, out = new Float32Array(frames);
  let s = 0; const q = [];
  for (let f = 0; f < frames; f++) {
    q.push(env[f]); s += env[f]; if (q.length > w) s -= q.shift();
    out[f] = Math.max(0, env[f] - s / q.length);
  }
  let mx = 0; for (const v of out) mx = Math.max(mx, v);
  if (mx > 0) for (let f = 0; f < frames; f++) out[f] /= mx;
  return { env: out, fps: sr / H };
}

/** Estima el tempo (BPM) y devuelve los tiempos de los pulsos. */
export function beatTrack(pcm, sr) {
  const { env, fps } = onsetEnvelope(pcm, sr);
  const n = env.length, delay = 0.7 * 1024 / sr; // el inicio cae dentro de la ventana de análisis
  if (n < fps * 4) return { bpm: 0, beats: [] };
  // búsqueda conjunta de periodo (fraccionario) y fase sobre la rejilla
  let best = -1, bestP = 0, bestPh = 0;
  for (let bpm = 70; bpm <= 180; bpm += 0.25) {
    const P = 60 * fps / bpm;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 110) / 0.9, 2));
    for (let ph = 0; ph < P; ph += 1) {
      let s = 0, c = 0;
      for (let x = ph; x < n; x += P) { const i = Math.round(x); s += env[i] + 0.5 * ((env[i - 1] || 0) + (env[i + 1] || 0)); c++; }
      const score = (s / c) * prior;
      if (score > best) { best = score; bestP = P; bestPh = ph; }
    }
  }
  const tol = Math.max(1, Math.round(bestP * 0.08)), beats = [];
  for (let x = bestPh; x < n; x += bestP) {
    const i = Math.round(x); let bi = i, bv = env[i] || 0;
    for (let k = Math.max(0, i - tol); k <= Math.min(n - 1, i + tol); k++) if (env[k] > bv * 1.15) { bv = env[k]; bi = k; }
    beats.push(Math.max(0, bi / fps + delay));
  }
  return { bpm: 60 * fps / bestP, beats };
}

/** Elige cada cuántos pulsos cortar para que cada toma dure entre ~1,2 y 2,6 s. */
export function cutGrid(beats, start, dur, target = 1.8) {
  const inRange = beats.filter(t => t >= start - 0.05 && t <= start + dur + 0.05);
  if (inRange.length < 3) { const out = []; for (let t = start; t < start + dur - 0.5; t += target) out.push(t); return out.concat(start + dur); }
  const period = (inRange[inRange.length - 1] - inRange[0]) / (inRange.length - 1);
  const k = Math.max(1, Math.round(target / period));
  const cuts = [];
  for (let i = 0; i < inRange.length; i += k) cuts.push(inRange[i]);
  if (start + dur - cuts[cuts.length - 1] > 0.4) cuts.push(start + dur); else cuts[cuts.length - 1] = start + dur;
  if (cuts[0] - start > 0.05) cuts.unshift(start);
  if (cuts.length > 2 && cuts[1] - cuts[0] < 0.6) cuts.splice(1, 1);
  return cuts;
}
