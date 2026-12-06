// Subtítulos automáticos (Whisper en el teléfono) y capas gráficas: logo, «1/3», subtítulos y mensaje final.

const TJS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.web.min.js';
export const ASR_MODELS = {
  base: { id: 'onnx-community/whisper-base_timestamped', label: 'Estándar (~80 MB)' },
  small: { id: 'onnx-community/whisper-small_timestamped', label: 'Máxima precisión (~250 MB)' }
};
let asrCache = {};

/** Carga el modelo de voz (se descarga una vez y queda guardado). */
export async function loadASR(which, onProgress) {
  if (asrCache[which]) return asrCache[which];
  const T = await import(TJS);
  T.env.allowLocalModels = false;
  const files = {};
  const device = (navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null)) ? 'webgpu' : 'wasm';
  const opts = {
    device,
    dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : { encoder_model: 'q8', decoder_model_merged: 'q8' },
    progress_callback: p => {
      if (p.status === 'progress' && p.total) { files[p.file] = [p.loaded, p.total]; const v = Object.values(files); onProgress && onProgress(v.reduce((a, x) => a + x[0], 0) / v.reduce((a, x) => a + x[1], 0)); }
    }
  };
  let pipe;
  try { pipe = await T.pipeline('automatic-speech-recognition', ASR_MODELS[which].id, opts); }
  catch (e) {
    if (device !== 'webgpu') throw e;
    pipe = await T.pipeline('automatic-speech-recognition', ASR_MODELS[which].id, { ...opts, device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } });
  }
  asrCache[which] = pipe;
  return pipe;
}

/** Transcribe audio mono a 16 kHz. Devuelve palabras [{w, s, e}] en segundos (sumando `offset`). */
export async function transcribe(pipe, pcm16k, offset, lang) {
  const out = await pipe(pcm16k, { language: lang === 'auto' ? null : lang, task: 'transcribe', return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 });
  const words = [];
  for (const c of out.chunks || []) {
    const w = (c.text || '').trim(); if (!w) continue;
    let [s, e] = c.timestamp || [];
    if (s == null) continue; if (e == null || e < s) e = s + 0.3;
    words.push({ w, s: s + offset, e: Math.max(e, s + 0.12) + offset });
  }
  return words;
}

/** Convierte tiempo de origen al tiempo de la parte (las partes pueden tener varios tramos). */
export function srcToPart(segs, t) {
  let off = 0;
  for (const [a, b] of segs) { if (t >= a && t <= b) return off + (t - a); off += b - a; }
  return null;
}

/** Agrupa palabras en frases cortas para pantalla (en tiempo de la parte). */
export function buildCues(words, segs) {
  const ws = [];
  for (const x of words) { const s = srcToPart(segs, x.s), e = srcToPart(segs, Math.min(x.e, x.s + 1.5)); if (s != null) ws.push({ w: x.w, s, e: e ?? s + 0.3 }); }
  const cues = []; let cur = [];
  const close = () => { if (cur.length) cues.push({ words: cur, s: cur[0].s, e: cur[cur.length - 1].e }); cur = []; };
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], prev = cur[cur.length - 1];
    const len = cur.reduce((a, x) => a + x.w.length + 1, 0);
    if (cur.length && (cur.length >= 4 || len + w.w.length > 24 || w.s - prev.e > 0.6 || /[.!?…]$/.test(prev.w) || w.e - cur[0].s > 3)) close();
    cur.push(w);
  }
  close();
  // cada frase se mantiene hasta que empieza la siguiente (máx. 0,8 s extra)
  cues.forEach((c, i) => { const next = cues[i + 1]; c.e = Math.min(next ? next.s : c.e + 0.8, c.e + 0.8); });
  return cues;
}

// ---------- dibujo de capas ----------
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
let logoBitmap = null, logoKey = '';
async function getLogo(dataUrl) {
  if (!dataUrl) return null;
  if (logoKey === dataUrl && logoBitmap) return logoBitmap;
  const blob = await (await fetch(dataUrl)).blob(); logoBitmap = await createImageBitmap(blob); logoKey = dataUrl; return logoBitmap;
}

function corner(pos, W, H, w, h, m) {
  const left = pos.endsWith('l'), top = pos.startsWith('t');
  return [left ? m : W - w - m, top ? m + H * 0.03 : H - h - m - H * 0.03];
}

function drawState(g, W, H, st, o) {
  g.clearRect(0, 0, W, H);
  const u = Math.min(W, H) / 720; // unidad relativa
  // logo
  if (o.logo) {
    const lw = Math.min(W * 0.22, 180 * u), lh = lw * o.logo.height / o.logo.width;
    const [x, y] = corner(o.logoPos, W, H, lw, lh, 28 * u);
    g.globalAlpha = 0.92; g.drawImage(o.logo, x, y, lw, lh); g.globalAlpha = 1;
  }
  // etiqueta 1/3
  if (o.label) {
    const pos = o.logo && o.logoPos === 'tr' ? 'tl' : 'tr';
    g.font = `700 ${40 * u}px Rubik, sans-serif`;
    const tw = g.measureText(o.label).width, bw = tw + 56 * u, bh = 76 * u;
    const [x, y] = corner(pos, W, H, bw, bh, 28 * u);
    g.fillStyle = 'rgba(0,0,0,.55)'; rr(g, x, y, bw, bh, bh / 2); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.label, x + bw / 2, y + bh / 2 + 2 * u);
  }
  // subtítulos
  if (st.cue) {
    const fs = 54 * u, words = st.cue.words;
    g.font = `900 ${fs}px Rubik, sans-serif`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const space = g.measureText(' ').width, maxW = W * 0.86;
    const lines = [[]]; let lw = 0;
    words.forEach((w, i) => { const ww = g.measureText(w.w).width; if (lw && lw + space + ww > maxW) { lines.push([]); lw = 0; } lines[lines.length - 1].push({ ...w, i, ww }); lw += (lw ? space : 0) + ww; });
    const lh = fs * 1.18, baseY = H * (o.captionY || 0.72) - (lines.length - 1) * lh / 2;
    lines.forEach((ln, li) => {
      const total = ln.reduce((a, w) => a + w.ww, 0) + space * (ln.length - 1);
      let x = (W - total) / 2; const y = baseY + li * lh;
      for (const w of ln) {
        const on = w.i === st.word;
        g.lineJoin = 'round'; g.lineWidth = 12 * u; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(w.w, x, y);
        g.fillStyle = on ? (o.accent || '#25d366') : '#ffffff'; g.fillText(w.w, x, y);
        x += w.ww + space;
      }
    });
  }
  // mensaje final
  if (st.cta && o.cta) {
    const fs = 40 * u; g.font = `700 ${fs}px Rubik, sans-serif`;
    const lines = o.cta.split('\n').slice(0, 2);
    const tw = Math.max(...lines.map(l => g.measureText(l).width)), bw = Math.min(W * 0.92, tw + 64 * u), bh = (lines.length * fs * 1.25) + 40 * u;
    const x = (W - bw) / 2, y = H * 0.86 - bh;
    g.fillStyle = o.accent || '#25d366'; rr(g, x, y, bw, bh, 28 * u); g.fill();
    g.fillStyle = '#04210f'; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, W / 2, y + 20 * u + fs * 0.62 + i * fs * 1.25, bw - 40 * u));
  }
}

/**
 * Crea la línea de tiempo de capas para una parte: [{s, e, png}] de W×H (transparente).
 * opts: {W, H, dur, logo (dataURL), logoPos, label, cues, cta (texto), ctaSecs, accent}
 */
export async function renderLayers(opts) {
  const { W, H, dur } = opts;
  const logo = await getLogo(opts.logo);
  if (!logo && !opts.label && !(opts.cues && opts.cues.length) && !opts.cta) return [];
  try { await document.fonts.load(`900 54px Rubik`); await document.fonts.load(`700 40px Rubik`); } catch {}
  const ctaStart = opts.cta ? Math.max(0, dur - (opts.ctaSecs || 3)) : Infinity;
  // fronteras donde cambia algo
  const b = new Set([0, dur]);
  if (ctaStart < dur) b.add(ctaStart);
  for (const c of opts.cues || []) { b.add(c.s); b.add(Math.min(dur, c.e)); c.words.forEach(w => b.add(Math.max(c.s, Math.min(w.s, dur)))); }
  const pts = [...b].filter(t => t >= 0 && t <= dur).sort((x, y) => x - y);
  const stateAt = t => {
    const cue = (opts.cues || []).find(c => t >= c.s - 1e-3 && t < c.e - 1e-3) || null;
    let word = -1; if (cue) cue.words.forEach((w, i) => { if (t >= w.s - 1e-3) word = i; });
    return { cue, word, cta: t >= ctaStart - 1e-3 };
  };
  const spans = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i], e = pts[i + 1]; if (e - s < 0.02) continue;
    const st = stateAt((s + e) / 2), key = (st.cue ? st.cue.s : -1) + ':' + st.word + ':' + st.cta;
    const last = spans[spans.length - 1];
    if (last && last.key === key) last.e = e; else spans.push({ s, e, key, st });
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const o = { logo, logoPos: opts.logoPos || 'tl', label: opts.label, cta: opts.cta, accent: opts.accent, captionY: opts.captionY };
  const out = [];
  for (const sp of spans) {
    drawState(g, W, H, sp.st, o);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    out.push({ s: sp.s, e: sp.e, png: new Uint8Array(await blob.arrayBuffer()) });
  }
  return out;
}
