import { tr } from './i18n.js';
// Subtítulos automáticos (Whisper en el teléfono) y capas gráficas: logo, «1/3», subtítulos y mensaje final.

const TJS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
export const ASR_MODELS = {
  base: { id: 'onnx-community/whisper-base_timestamped', label: 'Estándar (descarga ~80 MB)' },
  small: { id: 'onnx-community/whisper-small_timestamped', label: 'Máxima (descarga ~250 MB)' }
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

// ---------- palabras clave y emojis en los subtítulos ----------
const KEY_RX = /(\$|€|\d|gratis|grátis|free|hoy|hoje|today|ahora|agora|now|oferta|ofertas|promo|descuento|desconto|discount|sale|nuevo|nueva|novo|nova|new|envío|envio|shipping|último|última|últimos|solo|sólo|só|only|ya\b|precio|preço|price|regalo|presente|gift|2x1|%)/i;
export function isKeyword(w) { return KEY_RX.test(String(w || '')); }
const EMOJI = [
  [/precio|preço|price|\$|pesos|dólar|dolar|reales|plata|dinero|dinheiro|money/i, '💰'], [/gratis|grátis|free|regalo|presente|gift/i, '🎁'],
  [/envío|envio|domicilio|entrega|delivery|shipping/i, '🚚'], [/hoy|hoje|today|ahora|agora|now|ya$|rápido|rapido|quick/i, '⏰'],
  [/oferta|promo|descuento|desconto|discount|sale|2x1|%/i, '🏷️'], [/nuev[oa]|nov[oa]|new|lanzamiento/i, '✨'],
  [/amor|love|corazón|coração|heart|quiero|quero/i, '❤️'], [/fuego|fogo|fire|caliente|hot|brutal/i, '🔥'],
  [/gracias|obrigad[oa]|thanks|thank/i, '🙏'], [/escríb|escreva|whatsapp|mensaje|mensagem|message|pedido|order/i, '💬'],
  [/comida|food|hamburguesa|pizza|almuerzo|cena|delicios/i, '🍔'], [/zapato|tenis|sapato|shoe|sneaker/i, '👟'],
  [/ropa|vestido|roupa|dress|camisa|blusa/i, '👗'], [/música|musica|music|canción|canção|song/i, '🎵'],
  [/increíble|incrível|amazing|wow|mira|olha|look/i, '😱'], [/jaja|haha|kkk|risa|chiste/i, '😂'],
  [/casa|hogar|home/i, '🏠'], [/carro|auto|moto|car/i, '🚗'], [/feliz|happy|alegr/i, '😄'], [/éxito|sucesso|success|ganar|ganhar|win/i, '🏆']
];
/** Añade como mucho un emoji por frase, detrás de la palabra que lo motiva. */
export function decorateCues(cues, { emoji } = {}) {
  if (!emoji || !cues) return cues;
  let last = -9;
  return cues.map((c, ci) => {
    if (ci - last < 2) return c; // no en todas las frases seguidas
    for (let k = 0; k < c.words.length; k++) {
      const hit = EMOJI.find(([rx]) => rx.test(c.words[k].w));
      if (hit) { last = ci; const w = c.words[k]; const words = [...c.words.slice(0, k + 1), { w: hit[1], s: w.s, e: w.e, emoji: true }, ...c.words.slice(k + 1)]; return { ...c, words }; }
    }
    return c;
  });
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

import qrcode from './qrcode.mjs';

let qrCache = { key: '', canvas: null };
function qrCanvas(text) {
  if (qrCache.key === text) return qrCache.canvas;
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), cell = 6, c = document.createElement('canvas'); c.width = c.height = (n + 4) * cell;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + 2) * cell, (r + 2) * cell, cell, cell);
  qrCache = { key: text, canvas: c }; return c;
}

function wrapWords(g, words, maxW, space) {
  const lines = [[]]; let lw = 0;
  words.forEach((w, i) => { const ww = g.measureText(w.w).width; if (lw && lw + space + ww > maxW) { lines.push([]); lw = 0; } lines[lines.length - 1].push({ ...w, i, ww }); lw += (lw ? space : 0) + ww; });
  return lines;
}
function wrapText(g, text, maxW) {
  const out = []; let line = '';
  for (const w of String(text).split(/\s+/)) { const t = line ? line + ' ' + w : w; if (line && g.measureText(t).width > maxW) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}

/** Subtítulos con estilo: classic | box | pop | neon */
function drawCaption(g, W, H, st, o, u) {
  const style = o.capStyle || 'classic', accent = o.accent || '#25d366';
  const sk = o.stickers || {}, low = sk.price || sk.qr;
  const yFrac = o.capPos === 'top' ? 0.2 : o.capPos === 'middle' ? 0.5 : (low ? 0.52 : (o.captionY || 0.72));
  const mode = o.transMode || 'none', tr = o.translations || {};
  const cueText = st.cue.words.map(w => w.w).join(' ');
  const translated = tr[cueText];
  let words = st.cue.words, hi = st.word;
  if (mode === 'translated' && translated) { words = translated.split(/\s+/).map(w => ({ w })); hi = -1; }
  if (style === 'pop') { // una palabra a la vez, grande
    const w = (hi >= 0 ? words[hi] : words[0]); if (!w) return;
    const fs = 92 * u; g.font = `900 ${fs}px Rubik, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const t = w.w.toUpperCase(), y = H * yFrac;
    g.lineJoin = 'round'; g.lineWidth = 16 * u; g.strokeStyle = '#000'; g.strokeText(t, W / 2, y);
    g.fillStyle = (st.word % 2) ? '#ffe14d' : '#ffffff'; g.fillText(t, W / 2, y);
  } else {
    const fs = (style === 'box' ? 46 : style === 'bold' ? 62 : style === 'clean' ? 50 : style === 'bubble' ? 44 : 54) * u;
    if (style === 'bold') words = words.map(w => w.emoji ? w : { ...w, w: w.w.toUpperCase() });
    g.font = `${style === 'clean' ? 700 : 900} ${fs}px Rubik, sans-serif`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const space = g.measureText(' ').width * (style === 'bold' ? 1.6 : 1) + (style === 'bubble' ? 26 * u : 0), maxW = W * 0.84;
    const lines = wrapWords(g, words, maxW, space);
    const lh = fs * 1.22, baseY = H * yFrac - (lines.length - 1) * lh / 2;
    lines.forEach((ln, li) => {
      const total = ln.reduce((a, w) => a + w.ww, 0) + space * (ln.length - 1);
      let x = (W - total) / 2; const y = baseY + li * lh;
      if (style === 'box') { g.fillStyle = 'rgba(0,0,0,.62)'; rr(g, x - 18 * u, y - fs * 0.92, total + 36 * u, fs * 1.24, 14 * u); g.fill(); }
      for (const w of ln) {
        const on = w.i === hi, key = o.capKeys !== false && !w.emoji && isKeyword(w.w);
        if (style === 'box') {
          if (on) { g.fillStyle = accent; rr(g, x - 6 * u, y - fs * 0.86, w.ww + 12 * u, fs * 1.1, 10 * u); g.fill(); }
          g.fillStyle = on ? '#04210f' : key ? '#ffe14d' : '#fff'; g.fillText(w.w, x, y);
        } else if (style === 'neon') {
          g.save(); g.shadowColor = on ? accent : key ? '#ffd23a' : '#ff4fd8'; g.shadowBlur = 24 * u; g.fillStyle = on ? '#eafff3' : key ? '#fff3b0' : '#ffe6fb';
          g.fillText(w.w, x, y); g.fillText(w.w, x, y); g.restore();
        } else if (style === 'bubble') {
          g.fillStyle = on ? accent : '#ffffff'; rr(g, x - 10 * u, y - fs * 0.9, w.ww + 20 * u, fs * 1.18, fs * 0.5); g.fill();
          g.fillStyle = on ? '#04210f' : key ? '#d81b60' : '#111'; g.fillText(w.w, x, y);
        } else if (style === 'clean') {
          g.save(); g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 10 * u; g.shadowOffsetY = 2 * u;
          g.fillStyle = on ? '#ffffff' : key ? '#ffe14d' : 'rgba(255,255,255,.88)'; g.fillText(w.w, x, y); g.restore();
        } else {
          const up = style === 'bold' && on ? 1.08 : 1;
          if (up !== 1) { g.save(); g.translate(x + w.ww / 2, y - fs * 0.35); g.scale(up, up); g.translate(-(x + w.ww / 2), -(y - fs * 0.35)); }
          g.lineJoin = 'round'; g.lineWidth = (style === 'bold' ? 16 : 12) * u; g.strokeStyle = 'rgba(0,0,0,.9)'; g.strokeText(w.w, x, y);
          g.fillStyle = on ? (style === 'bold' ? '#ffe14d' : accent) : key ? (style === 'bold' ? accent : '#ffe14d') : '#ffffff'; g.fillText(w.w, x, y);
          if (up !== 1) g.restore();
        }
        x += w.ww + space;
      }
    });
    if (mode === 'both' && translated) {
      const fs2 = 36 * u; g.font = `700 ${fs2}px Rubik, sans-serif`; g.textAlign = 'center';
      const tl = wrapText(g, translated, maxW).slice(0, 2), y0 = baseY + (lines.length - 1) * lh + fs2 * 1.5;
      tl.forEach((l, i) => { g.lineWidth = 8 * u; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(l, W / 2, y0 + i * fs2 * 1.2); g.fillStyle = '#ffe14d'; g.fillText(l, W / 2, y0 + i * fs2 * 1.2); });
    }
  }
}

/** Stickers de negocio: precio, cuenta regresiva, insignia, QR. */
function drawStickers(g, W, H, st, o, u) {
  const k = st.pulse ? 1.07 : 1, accent = o.accent || '#25d366', sk = o.stickers || {};
  if (sk.badge) {
    g.save(); g.translate(W - 120 * u, 250 * u); g.rotate(-0.12); g.scale(k, k);
    g.font = `900 ${34 * u}px Rubik, sans-serif`; const tw = g.measureText(tr(sk.badge)).width;
    g.fillStyle = sk.badge === 'AGOTADO' ? '#e53935' : '#ffb02e'; rr(g, -tw / 2 - 22 * u, -32 * u, tw + 44 * u, 64 * u, 12 * u); g.fill();
    g.fillStyle = sk.badge === 'AGOTADO' ? '#fff' : '#2a1a00'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tr(sk.badge), 0, 2 * u); g.restore();
  }
  if (sk.countdown) {
    g.save(); g.translate(W / 2, 170 * u); g.scale(k, k);
    g.font = `700 ${34 * u}px Rubik, sans-serif`; const t = '⏰ ' + tr(sk.countdown), tw = g.measureText(t).width;
    g.fillStyle = 'rgba(229,57,53,.92)'; rr(g, -tw / 2 - 26 * u, -34 * u, tw + 52 * u, 68 * u, 34 * u); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 0, 2 * u); g.restore();
  }
  if (sk.price) {
    g.save(); g.translate(40 * u, H - 400 * u); g.scale(k, k);
    g.font = `900 ${58 * u}px Rubik, sans-serif`; const tw = g.measureText(sk.price).width;
    g.fillStyle = accent; rr(g, 0, -50 * u, tw + 56 * u, 100 * u, 50 * u); g.fill();
    g.fillStyle = '#04210f'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(sk.price, 28 * u, 3 * u); g.restore();
  }
  if (sk.qr) {
    const c = qrCanvas(sk.qr), size = 150 * u, x = W - size - 34 * u, y = H - 490 * u;
    g.fillStyle = '#fff'; rr(g, x - 10 * u, y - 44 * u, size + 20 * u, size + 54 * u, 16 * u); g.fill();
    g.drawImage(c, x, y, size, size);
    g.fillStyle = '#111'; g.font = `700 ${22 * u}px Rubik, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(sk.qrLabel || tr('Escríbeme'), x + size / 2, y - 22 * u);
  }
}

/** Textos de plantilla con tiempo: title | number | tag | big */
function drawTexts(g, W, H, t, o, u) {
  for (const x0 of (o.texts || [])) {
    const x = { ...x0, text: tr(x0.text) };
    if (t < x.s - 1e-3 || t >= x.e - 1e-3) continue;
    const accent = x.color || o.accent || '#25d366';
    g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
    if (x.style === 'number') {
      const r = 92 * u, cx = x.x != null ? x.x * W : 130 * u, cy = x.y != null ? x.y * H : 200 * u;
      g.fillStyle = accent; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#04210f'; g.font = `900 ${104 * u}px Rubik, sans-serif`; g.fillText(x.text, cx, cy + 6 * u);
    } else if (x.style === 'tag') {
      let fz = 44 * u; g.font = `900 ${fz}px Rubik, sans-serif`; let tw = g.measureText(x.text).width;
      if (tw > W * 0.86) { fz *= W * 0.86 / tw; g.font = `900 ${fz}px Rubik, sans-serif`; tw = g.measureText(x.text).width; }
      const cx = (x.x ?? 0.5) * W, cy = (x.y ?? 0.08) * H;
      g.fillStyle = 'rgba(0,0,0,.6)'; rr(g, cx - tw / 2 - 28 * u, cy - fz * 0.91, tw + 56 * u, fz * 1.82, fz * 0.91); g.fill();
      g.fillStyle = '#fff'; g.fillText(x.text, cx, cy + 3 * u);
    } else {
      const fs = (x.style === 'big' ? 88 : 60) * u; g.font = `900 ${fs}px Rubik, sans-serif`;
      const lines = wrapText(g, x.text, W * 0.86).slice(0, 3), cy = (x.y ?? 0.5) * H - (lines.length - 1) * fs * 0.6;
      lines.forEach((l, i) => { g.lineJoin = 'round'; g.lineWidth = 14 * u; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(l, W / 2, cy + i * fs * 1.15); g.fillStyle = i === 0 && x.style === 'big' ? accent : '#fff'; g.fillText(l, W / 2, cy + i * fs * 1.15); });
    }
    g.restore();
  }
}

const CONF_COLORS = ['#25d366', '#ffb02e', '#ff4fd8', '#4fc3ff', '#ffffff', '#e53935'];
function drawConfetti(g, W, H, t, u) {
  for (let i = 0; i < 90; i++) {
    const sx = ((i * 73) % 100) / 100, speed = 0.25 + ((i * 37) % 50) / 100, ph = ((i * 53) % 100) / 100;
    const y = ((ph + t * speed * 0.5) % 1.1) * H - 30 * u, x = sx * W + Math.sin(t * 3 + i) * 20 * u;
    g.save(); g.translate(x, y); g.rotate(t * 4 + i); g.fillStyle = CONF_COLORS[i % CONF_COLORS.length];
    g.fillRect(-7 * u, -3 * u, 14 * u, 6 * u); g.restore();
  }
}

function drawState(g, W, H, st, o) {
  g.clearRect(0, 0, W, H);
  const u = Math.min(W, H) / 720;
  if (st.cover && o.cover && o.cover.img) { // portada: la mejor imagen del video, a pantalla completa
    const im = o.cover.img, k = Math.max(W / im.width, H / im.height), iw = im.width * k, ih = im.height * k;
    g.drawImage(im, (W - iw) / 2, (H - ih) / 2, iw, ih);
    const gr = g.createLinearGradient(0, H * 0.55, 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.45)'); g.fillStyle = gr; g.fillRect(0, H * 0.55, W, H * 0.45);
  }
  if (st.conf != null) drawConfetti(g, W, H, st.conf, u);
  if (o.logo) {
    const lw = Math.min(W * 0.22, 180 * u), lh = lw * o.logo.height / o.logo.width;
    const [x, y] = corner(o.logoPos, W, H, lw, lh, 28 * u);
    g.globalAlpha = 0.92; g.drawImage(o.logo, x, y, lw, lh); g.globalAlpha = 1;
  }
  if (o.label) {
    const pos = o.logo && o.logoPos === 'tr' ? 'tl' : 'tr';
    g.font = `700 ${40 * u}px Rubik, sans-serif`;
    const tw = g.measureText(o.label).width, bw = tw + 56 * u, bh = 76 * u;
    const [x, y] = corner(pos, W, H, bw, bh, 28 * u);
    g.fillStyle = 'rgba(0,0,0,.55)'; rr(g, x, y, bw, bh, bh / 2); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.label, x + bw / 2, y + bh / 2 + 2 * u);
  }
  if (o.free) for (const f of o.free) drawFree(g, W, H, f, o.accent);
  drawStickers(g, W, H, st, o, u);
  drawTexts(g, W, H, st.t, o, u);
  if (st.cue) drawCaption(g, W, H, st, o, u);
  if (o.watermark) { g.save(); g.font = `500 ${20 * u}px Rubik, sans-serif`; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillStyle = 'rgba(255,255,255,.75)'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6 * u; g.fillText(o.watermark === true ? tr('Hecho con Cortador Estados') : o.watermark, W - 18 * u, H - 14 * u); g.restore(); }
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
 * opts: {W, H, dur, logo, logoPos, label, cues, cta, ctaSecs, accent, capStyle, capPos, transMode, translations,
 *        stickers:{price,countdown,badge,qr,qrLabel}, texts:[{s,e,text,style,x,y}], confetti:[s,e]}
 */
export async function renderLayers(opts) {
  const { W, H, dur } = opts;
  const logo = await getLogo(opts.logo);
  const sk = opts.stickers || {}, hasSk = !!(sk.price || sk.countdown || sk.badge || sk.qr);
  const pulse = !!(sk.price || sk.countdown || sk.badge);
  if (!logo && !opts.label && !(opts.cues && opts.cues.length) && !opts.cta && !hasSk && !(opts.texts && opts.texts.length) && !opts.confetti && !opts.watermark && !(opts.free && opts.free.length) && !opts.cover) return [];
  const coverEnd = opts.cover ? Math.min(dur, opts.cover.until || 0.6) : 0;
  try { await document.fonts.load(`900 54px Rubik`); await document.fonts.load(`700 40px Rubik`); } catch {}
  const ctaStart = opts.cta ? Math.max(0, dur - (opts.ctaSecs || 3)) : Infinity;
  const b = new Set([0, dur]);
  if (ctaStart < dur) b.add(ctaStart);
  if (coverEnd) b.add(coverEnd);
  for (const c of opts.cues || []) { b.add(c.s); b.add(Math.min(dur, c.e)); c.words.forEach(w => b.add(Math.max(c.s, Math.min(w.s, dur)))); }
  for (const x of opts.texts || []) { b.add(Math.max(0, x.s)); b.add(Math.min(dur, x.e)); }
  if (pulse) for (let t = 0.5; t < dur; t += 0.5) b.add(t);
  const conf = opts.confetti;
  if (conf) for (let t = conf[0]; t < Math.min(dur, conf[1]); t += 0.125) b.add(t);
  const pts = [...b].filter(t => t >= 0 && t <= dur).sort((x, y) => x - y);
  const stateAt = t => {
    const cue = (opts.cues || []).find(c => t >= c.s - 1e-3 && t < c.e - 1e-3) || null;
    let word = -1; if (cue) cue.words.forEach((w, i) => { if (!w.emoji && t >= w.s - 1e-3) word = i; });
    const texts = (opts.texts || []).map((x, i) => (t >= x.s - 1e-3 && t < x.e - 1e-3) ? i : '').join(',');
    const cf = conf && t >= conf[0] && t < conf[1] ? Math.floor(t * 8) / 8 : null;
    return { cue, word, cta: t >= ctaStart - 1e-3, pulse: pulse ? Math.floor(t * 2) % 2 : 0, t, texts, conf: cf, cover: t < coverEnd };
  };
  const spans = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i], e = pts[i + 1]; if (e - s < 0.02) continue;
    const st = stateAt((s + e) / 2), key = [st.cue ? st.cue.s : -1, st.word, st.cta, st.pulse, st.texts, st.conf, st.cover].join(':');
    const last = spans[spans.length - 1];
    if (last && last.key === key) last.e = e; else spans.push({ s, e, key, st });
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const o = { logo, logoPos: opts.logoPos || 'tl', label: opts.label, cta: opts.cta, accent: opts.accent, captionY: opts.captionY,
    capStyle: opts.capStyle, capPos: opts.capPos, capKeys: opts.capKeys, transMode: opts.transMode, translations: opts.translations, stickers: sk, texts: opts.texts, watermark: opts.watermark, free: opts.free, cover: opts.cover };
  const out = [];
  for (const sp of spans) {
    drawState(g, W, H, sp.st, o);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    out.push({ s: sp.s, e: sp.e, png: new Uint8Array(await blob.arrayBuffer()) });
  }
  return out;
}

/** Sticker libre: emoji o etiqueta, en posición relativa (x, y de 0 a 1) y escala s. */
export function drawFree(g, W, H, f, accent) {
  const u = Math.min(W, H) / 720, sc = (f.s || 1) * u;
  const x = f.x * W, y = f.y * H;
  g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
  if (f.k === 'lbl') {
    const txt = tr(f.t);
    g.font = `900 ${44 * sc}px Rubik, sans-serif`;
    const tw = g.measureText(txt).width, bw = tw + 50 * sc, bh = 78 * sc;
    g.translate(x, y); g.rotate(-0.06);
    g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 14 * sc; g.shadowOffsetY = 4 * sc;
    g.fillStyle = f.c || accent || '#25d366'; rr(g, -bw / 2, -bh / 2, bw, bh, 18 * sc); g.fill();
    g.shadowColor = 'transparent'; g.fillStyle = '#fff'; g.fillText(txt, 0, 3 * sc);
  } else {
    g.font = `${110 * sc}px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif`;
    g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 12 * sc;
    g.fillText(f.t, x, y);
  }
  g.restore();
}

/** Descarga el modelo de subtítulos sin dejarlo cargado en memoria (para el centro de IA). */
export async function preloadASR(which, onProgress) {
  if (asrCache[which]) { onProgress && onProgress(1); return; }
  const p = await loadASR(which, onProgress);
  try { await p.dispose(); } catch {}
  delete asrCache[which];
}
