import { tr } from './i18n.js';
// Kit para negocios: diapositivas de producto (foto + nombre + precio) y tarjeta final de contacto.

function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function fitText(g, text, maxW, size, weight) {
  let s = size; do { g.font = `${weight} ${s}px Rubik, sans-serif`; s -= 2; } while (g.measureText(text).width > maxW && s > 20);
}
async function bmp(src) { if (!src) return null; const b = src instanceof Blob ? src : await (await fetch(src)).blob(); return createImageBitmap(b); }
/** Recorta los bordes transparentes de una imagen con fondo quitado. */
function trimAlpha(img) {
  if (!img) return null;
  const k = Math.min(1, 400 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return img;
  const out = document.createElement('canvas'), sx = img.width / w, sy = img.height / h;
  out.width = Math.round((x1 - x0 + 1) * sx); out.height = Math.round((y1 - y0 + 1) * sy);
  out.getContext('2d').drawImage(img, x0 * sx, y0 * sy, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
async function toPNG(c) { const b = await new Promise(r => c.toBlob(r, 'image/png')); return new Uint8Array(await b.arrayBuffer()); }

export async function productSlide(item, profile, watermark) {
  const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await document.fonts.load('900 60px Rubik'); } catch {}
  const img = await bmp(item.photo);
  const accent = profile.accent || '#25d366';
  const cut = item.cutout ? trimAlpha(await bmp(item.cutout)) : null;
  if (cut) {
    // producto recortado sobre el color de la marca, con luz y sombra
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, accent); gr.addColorStop(1, '#0b141a');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    const rg = g.createRadialGradient(W / 2, 520, 40, W / 2, 520, 460); rg.addColorStop(0, 'rgba(255,255,255,.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
    const s2 = Math.min(620 / cut.width, 700 / cut.height), w = cut.width * s2, h = cut.height * s2, x = (W - w) / 2, y = 170 + (700 - h);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(W / 2, y + h - 6, w * 0.42, 26, 0, 0, Math.PI * 2); g.fill();
    g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 30; g.shadowOffsetY = 14; g.drawImage(cut, x, y, w, h); g.restore();
  } else if (img) {
    const sc = Math.max(W / img.width, H / img.height);
    g.filter = 'blur(36px) brightness(.45)'; g.drawImage(img, (W - img.width * sc) / 2, (H - img.height * sc) / 2, img.width * sc, img.height * sc); g.filter = 'none';
    const s2 = Math.min(640 / img.width, 760 / img.height), w = img.width * s2, h = img.height * s2;
    g.save(); g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 50; rr(g, (W - w) / 2, 150 + (760 - h) / 2, w, h, 28); g.clip();
    g.drawImage(img, (W - w) / 2, 150 + (760 - h) / 2, w, h); g.restore();
  } else { g.fillStyle = '#111b21'; g.fillRect(0, 0, W, H); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (item.name) { g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 14; fitText(g, item.name, W - 80, 60, 900); g.fillText(item.name, W / 2, 990); g.shadowBlur = 0; }
  if (item.price) {
    fitText(g, item.price, 480, 64, 900); const tw = g.measureText(item.price).width;
    g.fillStyle = accent; rr(g, (W - tw) / 2 - 36, 1050, tw + 72, 100, 50); g.fill();
    g.fillStyle = '#04210f'; g.fillText(item.price, W / 2, 1102);
  }
  if (item.note) { g.fillStyle = 'rgba(255,255,255,.85)'; fitText(g, item.note, W - 100, 36, 500); g.fillText(item.note, W / 2, 1195); }
  const logo = await bmp(profile.logo);
  if (logo) { const lw = 150, lh = lw * logo.height / logo.width; g.globalAlpha = .95; g.drawImage(logo, 36, 50, lw, Math.min(lh, 110)); g.globalAlpha = 1; }
  else if (profile.name) { g.fillStyle = '#fff'; g.textAlign = 'left'; fitText(g, profile.name, 420, 34, 700); g.fillText(profile.name, 40, 92); }
  if (watermark) { g.font = '500 20px Rubik, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillStyle = 'rgba(255,255,255,.75)'; g.fillText(typeof watermark === 'string' ? watermark : tr('Hecho con Cortador Estados'), W - 18, H - 14); }
  return toPNG(c);
}

export async function contactSlide(profile, watermark) {
  const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await document.fonts.load('900 60px Rubik'); } catch {}
  const accent = profile.accent || '#25d366';
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0b141a'); gr.addColorStop(1, '#123a33');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const logo = await bmp(profile.logo);
  let y = 420;
  if (logo) { const lw = Math.min(360, logo.width), lh = lw * logo.height / logo.width; g.drawImage(logo, (W - lw) / 2, 380 - Math.min(lh, 300), lw, Math.min(lh, 300)); y = 470; }
  if (profile.name) { g.fillStyle = '#fff'; fitText(g, profile.name, W - 80, 64, 900); g.fillText(profile.name, W / 2, y + 40); }
  const cta = profile.cta || tr('Escríbeme para hacer tu pedido');
  g.fillStyle = 'rgba(255,255,255,.9)'; fitText(g, cta, W - 100, 42, 500); g.fillText(cta, W / 2, y + 150);
  if (profile.phone) {
    fitText(g, profile.phone, 520, 56, 900); const tw = g.measureText(profile.phone).width;
    g.fillStyle = accent; rr(g, (W - tw) / 2 - 44, y + 230, tw + 88, 116, 58); g.fill();
    g.fillStyle = '#04210f'; g.fillText(profile.phone, W / 2, y + 290);
  }
  if (watermark) { g.font = '500 20px Rubik, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillStyle = 'rgba(255,255,255,.75)'; g.fillText(typeof watermark === 'string' ? watermark : tr('Hecho con Cortador Estados'), W - 18, H - 14); }
  return toPNG(c);
}

/** Reparte diapositivas en partes que no superen `limit` segundos. */
export function groupSlides(count, secs, limit, withContact, contactSecs = 3) {
  const parts = []; let cur = [], dur = 0;
  for (let i = 0; i < count; i++) {
    if (cur.length && dur + secs > limit + 0.01) { parts.push(cur); cur = []; dur = 0; }
    cur.push(i); dur += secs;
  }
  if (cur.length) parts.push(cur);
  if (withContact) {
    const last = parts[parts.length - 1];
    if (last && last.length * secs + contactSecs <= limit + 0.01) last.push('contact'); else parts.push(['contact']);
  }
  return parts;
}
