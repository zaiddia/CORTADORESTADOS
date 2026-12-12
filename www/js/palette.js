// Colores dinámicos: la interfaz toma los colores de la canción (su portada) o del video que se está usando.
// Si la canción no trae portada, se crea una paleta propia a partir del nombre y de la energía del audio.

// ---------- portada incrustada en el archivo de audio ----------
const td = new TextDecoder('latin1');
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const syncsafe = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
function sniffMime(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp';
  return '';
}
function imgFrom(b) { const m = sniffMime(b); return m && b.length > 200 ? new Blob([b], { type: m }) : null; }

function id3Cover(b) {
  if (td.decode(b.subarray(0, 3)) !== 'ID3') return null;
  const ver = b[3], size = syncsafe(b, 6) + 10; let o = 10;
  if (b[5] & 0x40) o += ver === 4 ? syncsafe(b, 10) : u32(b, 10) + 4; // cabecera extendida
  while (o + 10 < Math.min(size, b.length)) {
    if (ver === 2) {
      const id = td.decode(b.subarray(o, o + 3)), fs = (b[o + 3] << 16) | (b[o + 4] << 8) | b[o + 5];
      if (!fs || !/^[A-Z0-9]{3}$/.test(id)) break;
      if (id === 'PIC') { const d = b.subarray(o + 6, o + 6 + fs); let k = 5; const enc = d[0]; k = skipStr(d, k, enc); const r = imgFrom(d.subarray(k)); if (r) return r; }
      o += 6 + fs; continue;
    }
    const id = td.decode(b.subarray(o, o + 4)), fs = ver === 4 ? syncsafe(b, o + 4) : u32(b, o + 4);
    if (!fs || !/^[A-Z0-9]{4}$/.test(id)) break;
    if (id === 'APIC') {
      const d = b.subarray(o + 10, o + 10 + fs), enc = d[0]; let k = 1;
      while (k < d.length && d[k]) k++; k++; // tipo MIME
      k++; // tipo de imagen
      k = skipStr(d, k, enc);
      const r = imgFrom(d.subarray(k)); if (r) return r;
    }
    o += 10 + fs;
  }
  return null;
}
function skipStr(d, k, enc) {
  if (enc === 1 || enc === 2) { while (k + 1 < d.length && (d[k] || d[k + 1])) k += 2; return k + 2; }
  while (k < d.length && d[k]) k++; return k + 1;
}
function flacCover(b) {
  if (td.decode(b.subarray(0, 4)) !== 'fLaC') return null;
  let o = 4;
  for (let n = 0; n < 64 && o + 4 < b.length; n++) {
    const last = b[o] & 0x80, type = b[o] & 0x7f, len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
    if (type === 6) {
      const d = b.subarray(o + 4, o + 4 + len); let k = 4; const ml = u32(d, k); k += 4 + ml; const dl = u32(d, k); k += 4 + dl + 16; const il = u32(d, k); k += 4;
      return imgFrom(d.subarray(k, k + il));
    }
    o += 4 + len; if (last) break;
  }
  return null;
}
function mp4Cover(b) {
  // busca el átomo «covr» y su «data»
  for (let i = 4; i < b.length - 24; i++) {
    if (b[i] === 0x63 && b[i + 1] === 0x6f && b[i + 2] === 0x76 && b[i + 3] === 0x72 && b[i + 8] === 0x64 && b[i + 9] === 0x61 && b[i + 10] === 0x74 && b[i + 11] === 0x61) {
      const sz = u32(b, i + 4); const d = b.subarray(i + 20, i + 4 + sz);
      return imgFrom(d);
    }
  }
  return null;
}
/** Lee la portada de un MP3/M4A/FLAC. src: File/Blob o URL. Devuelve Blob de imagen o null. */
export async function coverOf(src) {
  try {
    let blob = src;
    if (typeof src === 'string') { const r = await fetch(src); if (!r.ok) return null; blob = await r.blob(); }
    if (!blob || !blob.size) return null;
    const head = new Uint8Array(await blob.slice(0, Math.min(blob.size, 4 << 20)).arrayBuffer());
    let c = id3Cover(head) || flacCover(head);
    if (c) return c;
    if (/^(....)?ftyp/.test(td.decode(head.subarray(0, 12))) || td.decode(head.subarray(4, 8)) === 'ftyp') {
      c = mp4Cover(head);
      if (!c && blob.size > head.length) c = mp4Cover(new Uint8Array(await blob.slice(Math.max(0, blob.size - (6 << 20))).arrayBuffer()));
    }
    return c;
  } catch { return null; }
}

// ---------- color ----------
export function rgb2hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h * 360, s, l];
}
export function hsl2rgb([h, s, l]) {
  h = ((h % 360) + 360) % 360 / 360; if (!s) return [l, l, l].map(v => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(v * 255));
}
const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('');
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/** Colores principales de una imagen o cuadro de video. Devuelve [[h,s,l] más vivo, segundo distinto, tono medio]. */
export function paletteFromSource(el) {
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(el, 0, 0, 48, 48);
  const d = g.getImageData(0, 0, 48, 48).data, bins = new Map();
  let avg = [0, 0, 0], n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const hsl = rgb2hsl([d[i], d[i + 1], d[i + 2]]); avg[0] += d[i]; avg[1] += d[i + 1]; avg[2] += d[i + 2]; n++;
    if (hsl[2] < 0.08 || hsl[2] > 0.95) continue;
    const k = Math.round(hsl[0] / 15) % 24, b = bins.get(k) || { n: 0, x: 0, y: 0, s: 0, l: 0, w: 0 };
    const w = 0.25 + hsl[1] * hsl[1] * 2 * (1 - Math.abs(hsl[2] - 0.5)), r = hsl[0] * Math.PI / 180;
    b.n++; b.w += w; b.x += Math.cos(r); b.y += Math.sin(r); b.s += hsl[1]; b.l += hsl[2]; bins.set(k, b);
  }
  const list = [...bins.values()].map(b => ({ h: (Math.atan2(b.y, b.x) * 180 / Math.PI + 360) % 360, s: b.s / b.n, l: b.l / b.n, w: b.w })).sort((a, b) => b.w - a.w);
  const base = n ? rgb2hsl(avg.map(v => v / n)) : [220, 0.2, 0.3];
  if (!list.length || list[0].s < 0.12) return null; // casi gris: mejor no cambiar la interfaz
  const a = list[0], cand = list.filter(x => hueDist(x.h, a.h) > 25 && x.w > a.w * 0.04 && x.s > 0.15);
  const b = cand.sort((x, y) => y.w * Math.min(90, hueDist(y.h, a.h)) - x.w * Math.min(90, hueDist(x.h, a.h)))[0] || { h: a.h - 35, s: a.s, l: a.l };
  return [[a.h, a.s, a.l], [b.h, b.s, b.l], base];
}
/** Paleta generada (sin portada): tono por el nombre, cálida si la música es enérgica, fría si es tranquila. */
export function paletteFromSeed(name = '', energy = 0.5) {
  let hsh = 0; for (const ch of name) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
  const warm = [330, 350, 10, 25, 40, 285], cool = [190, 205, 220, 245, 265, 165];
  const pool = energy > 0.55 ? warm : energy < 0.4 ? cool : [...warm, ...cool];
  const h = pool[hsh % pool.length] + ((hsh >> 8) % 14) - 7;
  return [[h, 0.82, 0.58], [h + (energy > 0.55 ? -45 : 50), 0.78, 0.55], [h, 0.3, 0.2]];
}

/** Aplica la paleta a la interfaz (con transparencias suaves en el fondo). mode: 'dark' | 'light'. */
export function applyPalette(p, mode = 'dark') {
  const root = document.documentElement.style;
  if (!p) { for (const v of ['--c1', '--c2', '--accent', '--accent2', '--on-accent', '--glowc', '--blobA', '--blobB', '--blobC', '--dyn1', '--dyn2']) root.removeProperty(v); document.documentElement.removeAttribute('data-dyn'); return; }
  const tune = ([h, s, l], dl) => {
    s = Math.max(0.55, Math.min(0.95, s * 1.15));
    l = mode === 'light' ? Math.max(0.32, Math.min(0.46, l)) : Math.max(0.55, Math.min(0.7, l + (dl || 0)));
    return hsl2rgb([h, s, l]);
  };
  const c1 = tune(p[0]), c2 = tune(p[1], -0.04);
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const L = (lum(c1) + lum(c2)) / 2;
  const third = hsl2rgb([p[0][0] + 160, 0.6, 0.5]);
  const al = mode === 'light' ? [0.16, 0.13, 0.10] : [0.30, 0.22, 0.14];
  root.setProperty('--c1', hex(c1)); root.setProperty('--c2', hex(c2));
  root.setProperty('--accent', hex(c1)); root.setProperty('--accent2', hex(c2));
  root.setProperty('--on-accent', L > 0.32 ? '#0a0d12' : '#ffffff');
  root.setProperty('--glowc', c1.join(','));
  root.setProperty('--blobA', `rgba(${c1.join(',')},${al[0]})`);
  root.setProperty('--blobB', `rgba(${c2.join(',')},${al[1]})`);
  root.setProperty('--blobC', `rgba(${third.join(',')},${al[2]})`);
  root.setProperty('--dyn1', hex(c1)); root.setProperty('--dyn2', hex(c2));
  document.documentElement.setAttribute('data-dyn', '1');
  return { c1: hex(c1), c2: hex(c2) };
}

/** Portada generada para canciones sin imagen: degradado con ondas, en los colores de la paleta. */
export function generatedArt(p, title = '') {
  const c = document.createElement('canvas'); c.width = c.height = 360; const g = c.getContext('2d');
  const a = hex(hsl2rgb([p[0][0], 0.8, 0.55])), b = hex(hsl2rgb([p[1][0], 0.75, 0.42])), d = hex(hsl2rgb([p[0][0] + 20, 0.6, 0.12]));
  const gr = g.createLinearGradient(0, 0, 360, 360); gr.addColorStop(0, a); gr.addColorStop(0.55, b); gr.addColorStop(1, d);
  g.fillStyle = gr; g.fillRect(0, 0, 360, 360);
  let hsh = 0; for (const ch of title) hsh = (hsh * 33 + ch.charCodeAt(0)) >>> 0;
  g.globalCompositeOperation = 'overlay';
  for (let k = 0; k < 7; k++) {
    g.beginPath(); g.lineWidth = 2 + k; g.strokeStyle = `rgba(255,255,255,${0.10 + k * 0.03})`;
    for (let x = 0; x <= 360; x += 6) { const y = 180 + Math.sin(x / (28 + k * 7) + (hsh % 97) / 9 + k) * (40 + k * 9) + (k - 3) * 22; x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
  const rg = g.createRadialGradient(270, 80, 10, 270, 80, 200); rg.addColorStop(0, 'rgba(255,255,255,.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 360, 360);
  return c.toDataURL('image/jpeg', 0.85);
}
