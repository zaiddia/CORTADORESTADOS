// Collage inteligente: la IA del teléfono puntúa cada foto (nitidez, luz, color, personas),
// elige la principal, encuadra a la persona o al motivo, y arma animaciones al ritmo de la música.
import { getSegmenter } from './segment.js';

export const COLLAGE_STYLES = {
  mosaic: { name: 'Mosaico', ico: '🧱', hint: 'Las fotos entran una a una al ritmo y forman un mosaico.' },
  polaroid: { name: 'Polaroid', ico: '📸', hint: 'Fotos instantáneas que caen y se apilan sobre un fondo desenfocado.' },
  carousel: { name: 'Carrusel', ico: '🎞️', hint: 'Las fotos pasan de abajo hacia arriba, como un rollo de película.' },
  grid: { name: 'Cuadrícula', ico: '🔲', hint: 'Todas las fotos a la vez, con bordes redondeados. Es el más rápido.' }
};

const W = 720, H = 1280, FPS = 30;
let segTs = 0;

// ---------- análisis de cada foto o video ----------
function loadImg(url) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('img')); i.src = url; }); }
function videoFrame(url, at) {
  return new Promise((res, rej) => {
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
    v.onloadedmetadata = () => { v.currentTime = Math.min(v.duration * 0.1 || 0, Math.max(0, (v.duration || 1) - 0.1), at ?? 1); };
    v.onseeked = () => res(v); v.onerror = () => rej(new Error('video'));
    setTimeout(() => rej(new Error('timeout')), 8000);
  });
}
function lumaStats(d, w, h) {
  const n = w * h, g = new Float32Array(n); let sum = 0, sat = 0, warm = 0, colorful = 0;
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    g[i] = (0.299 * r + 0.587 * gg + 0.114 * b) / 255; sum += g[i]; sat += mx ? (mx - mn) / mx : 0; warm += (r - b) / 255;
    colorful += Math.abs(r - gg) + Math.abs(0.5 * (r + gg) - b);
  }
  const mean = sum / n; let v = 0; for (let i = 0; i < n; i++) v += (g[i] - mean) ** 2;
  // nitidez: varianza del laplaciano
  let lap = 0, lm = 0, cnt = 0; const lv = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, L = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; lv[i] = Math.abs(L); lm += L; lap += L * L; cnt++; }
  const sharp = lap / cnt - (lm / cnt) ** 2;
  // motivo: energía de bordes con preferencia por el centro
  let ex = 0, ey = 0, et = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, cb = 1 - 0.6 * Math.hypot(x / w - 0.5, y / h - 0.45), e = lv[i] * lv[i] * cb; ex += e * x; ey += e * y; et += e; }
  return { bright: mean, contrast: Math.sqrt(v / n), sat: sat / n, warm: warm / n, colorful: colorful / n / 255, sharp, focus: et ? { x: ex / et / w, y: ey / et / h } : { x: 0.5, y: 0.45 } };
}
async function personFocus(cv) {
  try {
    const seg = await getSegmenter(), w = cv.width, h = cv.height;
    let out = null;
    seg.segmentForVideo(cv, (segTs += 40), res => {
      const m = (res.confidenceMasks.length > 1 ? res.confidenceMasks[1] : res.confidenceMasks[0]).getAsFloat32Array();
      let sx = 0, sy = 0, st = 0, top = h;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = m[y * w + x]; if (p > 0.5) { sx += x; sy += y; st++; if (y < top) top = y; } }
      out = st / (w * h) > 0.02 ? { frac: st / (w * h), x: sx / st / w, y: Math.min(sy / st, top + (sy / st - top) * 0.55) / h } : { frac: st / (w * h) };
    });
    return out;
  } catch { return null; }
}
/** Analiza un elemento {file,url,kind}. Devuelve {w,h,score,focus,bright,sat,warm,person,motion}. */
export async function analyzeItem(it) {
  let src, w, h, motion = 0;
  if (it.kind === 'video') {
    const v = await videoFrame(it.url, null); src = v; w = v.videoWidth; h = v.videoHeight;
    try { // movimiento: diferencia entre dos cuadros
      const c1 = document.createElement('canvas'); c1.width = 64; c1.height = 36; const g1 = c1.getContext('2d', { willReadFrequently: true }); g1.drawImage(v, 0, 0, 64, 36); const a = g1.getImageData(0, 0, 64, 36).data;
      v.currentTime = Math.min(v.duration - 0.05, v.currentTime + 0.5); await new Promise(r => { v.onseeked = r; setTimeout(r, 1500); });
      g1.drawImage(v, 0, 0, 64, 36); const b = g1.getImageData(0, 0, 64, 36).data; let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]); motion = Math.min(1, d / (64 * 36) / 40);
    } catch {}
  } else { src = await loadImg(it.url); w = src.naturalWidth; h = src.naturalHeight; it.img = src; }
  if (it.kind === 'video') { const k = Math.min(1, 720 / Math.max(w, h)), fc = document.createElement('canvas'); fc.width = Math.round(w * k); fc.height = Math.round(h * k); fc.getContext('2d').drawImage(src, 0, 0, fc.width, fc.height); it.vframe = fc; }
  const S = 256, sc = S / Math.max(w, h), cw = Math.max(16, Math.round(w * sc)), ch = Math.max(16, Math.round(h * sc));
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, cw, ch);
  const st = lumaStats(g.getImageData(0, 0, cw, ch).data, cw, ch);
  const per = await personFocus(cv);
  const focus = per && per.x != null ? { x: per.x, y: per.y } : st.focus;
  const sharpN = Math.min(1, Math.sqrt(st.sharp) / 0.12), expo = 1 - Math.min(1, Math.abs(st.bright - 0.52) / 0.45);
  const score = 0.38 * sharpN + 0.22 * expo + 0.15 * Math.min(1, st.contrast / 0.25) + 0.1 * Math.min(1, st.colorful * 3) + 0.15 * Math.min(1, (per?.frac || 0) * 5) + (it.kind === 'video' ? 0.05 : 0);
  it.meta = { w, h, score, focus, bright: st.bright, sat: st.sat, warm: st.warm, person: per?.frac || 0, motion, thumb: cv };
  return it.meta;
}
/** Promedio del aspecto general para que la IA elija la música. */
export function lookOf(items) {
  const m = items.map(i => i.meta).filter(Boolean); if (!m.length) return {};
  const avg = k => m.reduce((s, x) => s + (x[k] || 0), 0) / m.length;
  return { bright: avg('bright'), sat: avg('sat'), warm: avg('warm'), motion: avg('motion') };
}

// ---------- dibujo de tarjetas ----------
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function coverRect(sw, sh, dw, dh, focus) {
  const s = Math.max(dw / sw, dh / sh), w = sw * s, h = sh * s;
  const x = Math.min(0, Math.max(dw - w, dw / 2 - focus.x * w)), y = Math.min(0, Math.max(dh - h, dh / 2 - focus.y * h));
  return { x, y, w, h, s };
}
const toBlob = c => new Promise(r => c.toBlob(r, 'image/png'));
/** Tarjeta: foto (o hueco para video) con esquinas, marco, sombra y giro. */
async function card({ src, sw, sh, focus, cw, ch, radius, frame, rot, shadow, caption, accent }) {
  const pad = frame === 'polaroid' ? Math.round(cw * 0.05) : 0, bottom = frame === 'polaroid' ? Math.round(cw * 0.16) : 0;
  const bw = cw + pad * 2;
  const cardH = frame === 'polaroid' ? ch + pad + bottom : ch, cardW = bw;
  const diag = Math.ceil(Math.hypot(cardW, cardH)), sp = shadow ? 46 : 4;
  const S = rot ? diag + sp * 2 : Math.max(cardW, cardH) + sp * 2;
  const CW = rot ? S : cardW + sp * 2, CH = rot ? S : cardH + sp * 2;
  const c = document.createElement('canvas'); c.width = CW; c.height = CH; const g = c.getContext('2d');
  g.translate(CW / 2, CH / 2); if (rot) g.rotate(rot); g.translate(-cardW / 2, -cardH / 2);
  if (shadow) { g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 34; g.shadowOffsetY = 14; g.fillStyle = frame === 'polaroid' ? '#fbfaf6' : '#000'; rr(g, 0, 0, cardW, cardH, frame === 'polaroid' ? 6 : radius); g.fill(); g.restore(); }
  if (frame === 'polaroid') { g.fillStyle = '#fbfaf6'; rr(g, 0, 0, cardW, cardH, 6); g.fill(); }
  g.save(); rr(g, pad, pad, cw, ch, frame === 'polaroid' ? 2 : radius); g.clip();
  if (src) { const r = coverRect(sw, sh, cw, ch, focus); g.drawImage(src, pad + r.x, pad + r.y, r.w, r.h); }
  else { g.globalCompositeOperation = 'destination-out'; g.fillRect(pad, pad, cw, ch); }
  g.restore();
  if (frame === 'border') { g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 5; rr(g, 2.5, 2.5, cw - 5, ch - 5, radius); g.stroke(); }
  if (frame === 'polaroid' && caption) { g.fillStyle = '#2a2a2a'; g.font = `700 ${Math.round(bottom * 0.36)}px Rubik, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(caption.slice(0, 24), cardW / 2, ch + pad + bottom / 2); }
  // posición del hueco del video dentro del PNG (sin giro)
  return { blob: await toBlob(c), w: CW, h: CH, hole: { x: (CW - cardW) / 2 + pad, y: (CH - cardH) / 2 + pad } };
}
function roundMask(cw, ch, radius) { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch); g.fillStyle = '#fff'; rr(g, 0, 0, cw, ch, radius); g.fill(); return toBlob(c); }
async function background(hero, accent, style) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const src = hero && (hero.img || hero.vframe);
  if (src) {
    const r = coverRect(hero.meta.w, hero.meta.h, W, H, hero.meta.focus);
    g.filter = `blur(${style === 'carousel' ? 34 : 46}px) saturate(1.35) brightness(${style === 'polaroid' ? 0.72 : 0.55})`;
    g.drawImage(src, r.x - 60, r.y - 60, r.w + 120, r.h + 120); g.filter = 'none';
  } else { g.fillStyle = '#0d1117'; g.fillRect(0, 0, W, H); }
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,.35)'); gr.addColorStop(0.5, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.45)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  if (accent) { const a = g.createRadialGradient(W * 0.85, H * 0.1, 10, W * 0.85, H * 0.1, W); a.addColorStop(0, accent + '55'); a.addColorStop(1, accent + '00'); g.fillStyle = a; g.fillRect(0, 0, W, H); }
  return toBlob(c);
}

// ---------- diseños ----------
const MOSAIC = {
  2: [[0, 0, 1, .56], [0, .56, 1, .44]],
  3: [[0, 0, 1, .55], [0, .55, .5, .45], [.5, .55, .5, .45]],
  4: [[0, 0, 1, .46], [0, .46, .5, .27], [.5, .46, .5, .27], [0, .73, 1, .27]],
  5: [[0, 0, 1, .4], [0, .4, .5, .3], [.5, .4, .5, .3], [0, .7, .5, .3], [.5, .7, .5, .3]],
  6: [[0, 0, 1, .36], [0, .36, .5, .32], [.5, .36, .5, .32], [0, .68, .333, .32], [.333, .68, .334, .32], [.667, .68, .333, .32]]
};
const GRID = {
  2: [[0, 0, 1, .5], [0, .5, 1, .5]], 3: [[0, 0, 1, .5], [0, .5, .5, .5], [.5, .5, .5, .5]],
  4: [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]], 5: MOSAIC[5],
  6: [[0, 0, .5, 1 / 3], [.5, 0, .5, 1 / 3], [0, 1 / 3, .5, 1 / 3], [.5, 1 / 3, .5, 1 / 3], [0, 2 / 3, .5, 1 / 3], [.5, 2 / 3, .5, 1 / 3]]
};

/** Momentos de entrada de cada foto, al ritmo si hay pulsos. */
function entryTimes(n, total, beats, every) {
  const lastAt = Math.max(0.6, total * 0.55);
  if (beats && beats.length > n) {
    const sp = Math.max(1, Math.round(every / Math.max(0.2, beats[1] - beats[0])));
    const out = []; let i = beats.findIndex(b => b >= 0.2); if (i < 0) i = 0;
    for (let k = 0; k < n; k++) { out.push(beats[Math.min(beats.length - 1, i)]); i += sp; }
    if (out[n - 1] <= lastAt) return out;
  }
  const step = Math.min(every, (lastAt - 0.25) / Math.max(1, n - 1));
  return Array.from({ length: n }, (_, k) => 0.25 + k * step);
}

/**
 * Prepara el collage. items: [{kind, url, path, dur, title, meta, img|vframe}]
 * write(name, blob) escribe un archivo en el sistema de archivos de ffmpeg y devuelve su ruta.
 * Devuelve {args, filters, total, texts, files}.
 */
export async function buildCollage({ items, style = 'mosaic', total, beats, title, accent, smart = true }, write) {
  const n = items.length, files = [];
  // orden: la mejor foto como principal
  let order = items.map((_, i) => i);
  if (smart) order.sort((a, b) => (items[b].meta?.score || 0) - (items[a].meta?.score || 0));
  const its = order.map(i => items[i]);
  const put = async (name, blob) => { const p = await write(name, blob); files.push(name); return p; };
  const args = [], fs = [], texts = [];
  const bg = await put('cl_bg.png', await background(its[0], accent, style));
  args.push('-loop', '1', '-framerate', String(FPS), '-t', String(total + 0.2), '-i', bg);
  let inIdx = 1, last = '[0:v]';
  const top = title ? 150 : 40, bottomM = 40, gap = 14, m = 24;
  const ease = (T, d) => `pow(max(0,1-(t-${T.toFixed(3)})/${d}),3)`;
  const addInput = (path, kind, it, d) => {
    if (kind === 'image') args.push('-loop', '1', '-framerate', String(FPS), '-t', String(d + 0.2), '-i', path);
    else args.push('-stream_loop', '-1', '-ss', String(Math.min((it.dur || 0) * 0.1, 2)), '-t', String(d + 0.2), '-i', path);
    return inIdx++;
  };
  // capa de un elemento: devuelve la etiqueta de la tarjeta lista (con transparencia)
  const layer = async (it, k, cw, ch, opt) => {
    cw = cw & ~1; ch = ch & ~1;
    if (it.kind !== 'video') {
      const cd = await card({ src: it.img, sw: it.meta.w, sh: it.meta.h, focus: it.meta.focus, cw, ch, ...opt });
      const ci = addInput(await put(`cl_c${k}.png`, cd.blob), 'image', it, total);
      fs.push(`[${ci}:v]format=rgba[k${k}]`); return { label: `[k${k}]`, w: cd.w, h: cd.h };
    }
    // video: escalar, encuadrar y redondear; ponerlo en el hueco de una tarjeta recta y girar el conjunto
    const flat = await card({ src: null, sw: it.meta.w, sh: it.meta.h, focus: it.meta.focus, cw, ch, ...opt, rot: 0 });
    const fi = addInput(await put(`cl_c${k}.png`, flat.blob), 'image', it, total);
    const vi = addInput(it.path, 'video', it, total);
    const r = coverRect(it.meta.w, it.meta.h, cw, ch, it.meta.focus), sw = Math.max(cw, Math.ceil(r.w) & ~1), sh = Math.max(ch, Math.ceil(r.h) & ~1);
    const cx = Math.max(0, Math.min(sw - cw, Math.round(-r.x))), cy = Math.max(0, Math.min(sh - ch, Math.round(-r.y)));
    const mi = addInput(await put(`cl_m${k}.png`, await roundMask(cw, ch, opt.frame === 'polaroid' ? 2 : opt.radius)), 'image', it, total);
    fs.push(`[${vi}:v]scale=${sw}:${sh},crop=${cw}:${ch}:${cx}:${cy},setsar=1,fps=${FPS},format=rgba[vv${k}]`, `[${mi}:v]format=gray,scale=${cw}:${ch}[mm${k}]`, `[vv${k}][mm${k}]alphamerge[va${k}]`);
    let w = flat.w, h = flat.h, rot = '';
    if (opt.rot) {
      const c = Math.abs(Math.cos(opt.rot)), sn = Math.abs(Math.sin(opt.rot));
      w = Math.ceil(flat.w * c + flat.h * sn) + 2 & ~1; h = Math.ceil(flat.w * sn + flat.h * c) + 2 & ~1;
      rot = `,format=rgba,rotate=${opt.rot.toFixed(4)}:c=none:ow=${w}:oh=${h}`;
    }
    fs.push(`[${fi}:v]format=rgba[ff${k}]`, `[ff${k}][va${k}]overlay=${Math.round(flat.hole.x)}:${Math.round(flat.hole.y)}:format=auto${rot},format=rgba[k${k}]`);
    return { label: `[k${k}]`, w, h };
  };
  const over = (lab, x, y, T, k, kind) => {
    const fade = T > 0 ? `fade=t=in:st=${T.toFixed(3)}:d=${kind === 'grid' ? 0.4 : 0.3}:alpha=1` : 'null';
    fs.push(`${lab}${fade}[e${k}]`);
    fs.push(`${last}[e${k}]overlay=x='${x}':y='${y}':eval=frame:shortest=0:eof_action=repeat:format=auto[o${k}]`);
    last = `[o${k}]`;
  };

  if (style === 'mosaic' || style === 'grid') {
    const L = (style === 'mosaic' ? MOSAIC : GRID)[n], aw = W - 2 * m, ah = H - top - bottomM;
    const Ts = style === 'mosaic' ? entryTimes(n, total, beats, 0.55) : its.map(() => 0.15);
    for (let k = 0; k < n; k++) {
      const [x, y, w, h] = L[k], cw = Math.round(w * aw - gap), ch = Math.round(h * ah - gap);
      const lay = await layer(its[k], k, cw, ch, { radius: 26, frame: 'none', shadow: true, rot: 0 });
      const X = Math.round(m + x * aw + gap / 2 - (lay.w - cw) / 2), Y = Math.round(top + y * ah + gap / 2 - (lay.h - ch) / 2);
      if (style === 'mosaic') over(lay.label, `${X}`, `${Y}+90*${ease(Ts[k], 0.45)}`, Ts[k], k);
      else over(lay.label, `${X}`, `${Y}`, Ts[k], k, 'grid');
    }
  } else if (style === 'polaroid') {
    const cw = Math.round(W * (n <= 3 ? 0.62 : 0.54)), ch = Math.round(cw * 1.08);
    const Ts = entryTimes(n, total, beats, 0.9);
    const drop = [...its].reverse(); // la mejor cae al final y queda arriba
    for (let k = 0; k < n; k++) {
      const it = drop[k], rot = ((k % 2 ? 1 : -1) * (4 + (k * 37 % 6))) * Math.PI / 180;
      const lay = await layer(it, k, cw, ch, { radius: 4, frame: 'polaroid', shadow: true, rot, caption: it.title || '' });
      const cx = W * (n === 1 ? 0.5 : (k % 2 ? 0.6 : 0.4)) + ((k * 53) % 30 - 15), cy = top + (H - top - bottomM) * (n === 1 ? 0.5 : 0.17 + 0.56 * (k / Math.max(1, n - 1)));
      const X = Math.round(cx - lay.w / 2), Y = Math.round(Math.min(H - lay.h * 0.55, Math.max(top - lay.h * 0.2, cy - lay.h / 2)));
      over(lay.label, `${X}`, `${Y}-300*${ease(Ts[k], 0.5)}`, Ts[k], k);
    }
  } else if (style === 'carousel') {
    const cw = Math.round(W * 0.78), ch = Math.round(cw * 1.2), step = ch + 46, D = n * step;
    const v = D / Math.max(total, n * 1.8), Y0 = Math.round(top + 40);
    for (let k = 0; k < n; k++) {
      const lay = await layer(its[k], k, cw, ch, { radius: 30, frame: 'border', shadow: true, rot: 0 });
      const X = Math.round((W - lay.w) / 2), yk = Y0 + k * step - (lay.h - ch) / 2;
      fs.push(`${lay.label}split[s${k}a][s${k}b]`);
      fs.push(`${last}[s${k}a]overlay=x=${X}:y='${yk.toFixed(1)}-${v.toFixed(3)}*t':eval=frame:shortest=0:eof_action=repeat:format=auto[o${k}a]`);
      fs.push(`[o${k}a][s${k}b]overlay=x=${X}:y='${(yk + D).toFixed(1)}-${v.toFixed(3)}*t':eval=frame:shortest=0:eof_action=repeat:format=auto[o${k}]`);
      last = `[o${k}]`;
    }
  }
  if (style === 'carousel' && title) {
    // franja oscura arriba para que el título se lea sobre las fotos que pasan
    const c = document.createElement('canvas'); c.width = W; c.height = 220; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 220); gr.addColorStop(0, 'rgba(0,0,0,.78)'); gr.addColorStop(0.55, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, 220);
    const ti = inIdx++; args.push('-loop', '1', '-framerate', String(FPS), '-t', String(total + 0.2), '-i', await put('cl_top.png', await toBlob(c)));
    fs.push(`[${ti}:v]format=rgba[tb]`, `${last}[tb]overlay=0:0:format=auto[otb]`); last = '[otb]';
  }
  fs.push(`${last}trim=duration=${total.toFixed(3)},format=yuv420p[vout]`);
  if (title) texts.push({ s: 0.1, e: total, text: title, style: 'title', y: 0.055 });
  return { args, filters: fs, total, texts, files };
}
