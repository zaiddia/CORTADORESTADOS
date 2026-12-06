// Kit para negocios: diapositivas de producto (foto + nombre + precio) y tarjeta final de contacto.

function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function fitText(g, text, maxW, size, weight) {
  let s = size; do { g.font = `${weight} ${s}px Rubik, sans-serif`; s -= 2; } while (g.measureText(text).width > maxW && s > 20);
}
async function bmp(src) { if (!src) return null; const b = src instanceof Blob ? src : await (await fetch(src)).blob(); return createImageBitmap(b); }
async function toPNG(c) { const b = await new Promise(r => c.toBlob(r, 'image/png')); return new Uint8Array(await b.arrayBuffer()); }

export async function productSlide(item, profile) {
  const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await document.fonts.load('900 60px Rubik'); } catch {}
  const img = await bmp(item.photo);
  const accent = profile.accent || '#25d366';
  if (img) {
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
  return toPNG(c);
}

export async function contactSlide(profile) {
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
  const cta = profile.cta || 'Escríbeme para hacer tu pedido';
  g.fillStyle = 'rgba(255,255,255,.9)'; fitText(g, cta, W - 100, 42, 500); g.fillText(cta, W / 2, y + 150);
  if (profile.phone) {
    fitText(g, profile.phone, 520, 56, 900); const tw = g.measureText(profile.phone).width;
    g.fillStyle = accent; rr(g, (W - tw) / 2 - 44, y + 230, tw + 88, 116, 58); g.fill();
    g.fillStyle = '#04210f'; g.fillText(profile.phone, W / 2, y + 290);
  }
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
