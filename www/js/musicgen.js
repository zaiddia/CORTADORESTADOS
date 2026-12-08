// Compositor de música original en el teléfono (libre de derechos).
// Compone por estilo: armonía con conducción de voces, estructura (intro, estrofa, coro, final),
// melodía con motivo y variaciones, batería por estilo e instrumentos sintetizados (piano, guitarra,
// piano eléctrico, marimba, campanas, cuerdas, sintes), con reverb, compresión lateral y masterización.

export const STYLES = {
  alegre:      { name: 'Pop alegre',      ico: '☀️', bpm: [112, 124], mode: 'major', progs: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [3, 4, 0, 0]], sev: false, kit: 'pop', chords: 'piano8', bass: 'pluck8', lead: 'pluck', pad: 'none', extras: ['shaker'], swing: 0 },
  urbana:      { name: 'Reggaetón',       ico: '🔥', bpm: [88, 96], mode: 'minor', progs: [[0, 5, 2, 6], [0, 3, 5, 4], [5, 6, 0, 0]], sev: false, kit: 'dembow', chords: 'pluckDembow', bass: '808', lead: 'marimba', pad: 'saw', extras: ['risers'], swing: 0 },
  relajada:    { name: 'Lo-fi relajada',  ico: '☕', bpm: [72, 84], mode: 'major', progs: [[1, 4, 0, 5], [3, 2, 1, 4], [0, 5, 1, 4]], sev: true, kit: 'lofi', chords: 'epiano', bass: 'sub', lead: 'epiano', pad: 'none', extras: ['vinyl'], swing: 0.62 },
  romantica:   { name: 'Romántica',       ico: '💕', bpm: [66, 76], mode: 'major', progs: [[0, 4, 5, 2, 3, 0, 3, 4], [0, 5, 3, 4]], sev: false, kit: 'ballad', chords: 'guitarArp', bass: 'sub', lead: 'piano', pad: 'strings', extras: [], swing: 0 },
  electronica: { name: 'Electrónica',     ico: '⚡', bpm: [122, 126], mode: 'minor', progs: [[0, 5, 2, 6], [5, 3, 0, 4], [0, 6, 5, 6]], sev: false, kit: 'house', chords: 'sawStab', bass: 'offbeat', lead: 'saw', pad: 'saw', extras: ['risers'], swing: 0, side: 0.65 },
  tropical:    { name: 'Tropical',        ico: '🌴', bpm: [98, 106], mode: 'major', progs: [[5, 3, 0, 4], [0, 4, 5, 3]], sev: false, kit: 'tropical', chords: 'guitarOff', bass: 'sub', lead: 'marimba', pad: 'none', extras: ['shaker'], swing: 0, side: 0.4 },
  acustica:    { name: 'Acústica',        ico: '🎸', bpm: [92, 104], mode: 'major', progs: [[0, 4, 5, 3], [0, 3, 0, 4], [5, 3, 0, 4]], sev: false, kit: 'acoustic', chords: 'guitarStrum', bass: 'sub', lead: 'whistle', pad: 'none', extras: ['shaker'], swing: 0.55 },
  motivacional:{ name: 'Motivacional',    ico: '🚀', bpm: [110, 120], mode: 'major', progs: [[3, 4, 5, 0], [0, 4, 5, 3], [5, 3, 0, 4]], sev: false, kit: 'pop', chords: 'piano8', bass: 'pluck8', lead: 'pluck', pad: 'strings', extras: ['risers'], swing: 0 },
  cinematica:  { name: 'Épica',           ico: '🎬', bpm: [84, 92], mode: 'minor', progs: [[0, 5, 2, 6], [0, 3, 5, 4]], sev: false, kit: 'epic', chords: 'stringsOst', bass: 'sub', lead: 'brass', pad: 'strings', extras: ['risers'], swing: 0 },
  trap:        { name: 'Trap',            ico: '💎', bpm: [136, 146], mode: 'minor', progs: [[0, 0, 5, 6], [0, 5, 3, 4]], sev: false, kit: 'trap', chords: 'bellArp', bass: '808', lead: 'bell', pad: 'saw', extras: [], swing: 0 },
  navidena:    { name: 'Navideña',        ico: '🎄', bpm: [100, 112], mode: 'major', progs: [[0, 3, 4, 0], [0, 5, 1, 4]], sev: false, kit: 'xmas', chords: 'pizz', bass: 'pluck4', lead: 'bell', pad: 'strings', extras: ['sleigh'], swing: 0 }
};

// ---------- elección inteligente del estilo ----------
const KEYWORDS = {
  urbana: ['reggaet', 'urban', 'perreo', 'dembow', 'latino', 'fiesta', 'party', 'baile', 'dance', 'bailar', 'rumba'],
  trap: ['trap', 'drill', 'hip hop', 'hiphop', 'rap', 'oscuro', 'dark', 'calle', 'street'],
  electronica: ['electr', 'house', 'edm', 'techno', 'club', 'dj', 'energ', 'gym', 'gimnasio', 'deporte', 'sport', 'workout', 'treino', 'academia'],
  relajada: ['lofi', 'lo-fi', 'relaj', 'calma', 'tranquil', 'chill', 'café', 'cafe', 'estudi', 'study', 'lluvia', 'rain', 'relax', 'calm', 'noche', 'night'],
  romantica: ['amor', 'romant', 'love', 'pareja', 'novio', 'novia', 'boda', 'wedding', 'aniversario', 'anniversary', 'san valent', 'namorad', 'casamento'],
  tropical: ['tropical', 'playa', 'beach', 'verano', 'summer', 'vacacion', 'vacation', 'viaje', 'travel', 'sol', 'praia', 'férias', 'ferias', 'piscina'],
  acustica: ['acústic', 'acustic', 'acoustic', 'guitarra', 'guitar', 'violão', 'violao', 'natural', 'campo', 'familia', 'family', 'amigos', 'friends', 'familia'],
  motivacional: ['motiva', 'inspira', 'logro', 'éxito', 'exito', 'success', 'negocio', 'business', 'emprend', 'corporat', 'producto', 'product', 'oferta', 'sale', 'promo', 'tienda', 'shop', 'venta', 'loja'],
  cinematica: ['épic', 'epic', 'cine', 'movie', 'film', 'trailer', 'drama', 'aventura', 'adventure', 'grandioso', 'poder', 'power'],
  navidena: ['navidad', 'christmas', 'natal', 'xmas', 'diciembre', 'december', 'dezembro', 'año nuevo', 'new year', 'ano novo', 'santa', 'papá noel', 'papai noel', 'reyes'],
  alegre: ['alegre', 'feliz', 'happy', 'cumple', 'birthday', 'aniversário', 'celebr', 'divertid', 'fun', 'niños', 'kids', 'crianças', 'pop']
};
/** Sugiere un estilo a partir de una descripción libre (es/pt/en). Devuelve la clave o null. */
export function styleFromText(text) {
  const t = ' ' + String(text || '').toLowerCase() + ' ';
  let best = null, bestN = 0;
  for (const [k, words] of Object.entries(KEYWORDS)) {
    const n = words.reduce((s, w) => s + (t.includes(w) ? 1 : 0), 0);
    if (n > bestN) { best = k; bestN = n; }
  }
  return best;
}
/** Detecta tempo pedido en el texto: «lenta», «rápida», «120 bpm». */
export function tempoFromText(text) {
  const t = String(text || '').toLowerCase();
  const m = /(\d{2,3})\s*bpm/.exec(t); if (m) return { bpm: +m[1] };
  if (/lent|slow|suave|soft|tranquil|devagar/.test(t)) return { feel: 'slow' };
  if (/rápid|rapid|fast|enérg|energ|movid|intens/.test(t)) return { feel: 'fast' };
  return {};
}
/** Elige estilo según cómo se ven las fotos y la ocasión: {bright 0-1, sat 0-1, warm -1..1, motion 0-1}. */
export function styleFromLook(look = {}, occasion = '') {
  const o = styleFromText(occasion); if (o) return o;
  const { bright = 0.5, sat = 0.4, warm = 0, motion = 0.3 } = look;
  if (motion > 0.6) return sat > 0.4 ? 'urbana' : 'electronica';
  if (bright < 0.32) return sat > 0.35 ? 'trap' : 'cinematica';
  if (warm > 0.25 && sat > 0.45) return 'tropical';
  if (sat < 0.22) return bright > 0.6 ? 'acustica' : 'relajada';
  if (bright > 0.62 && sat > 0.4) return 'alegre';
  return warm > 0 ? 'acustica' : 'motivacional';
}

// ---------- utilidades ----------
function rnd(seed) { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const hz = m => 440 * Math.pow(2, (m - 69) / 12);
const SR = 44100;
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

// filtro biquad (RBJ) aplicado sobre un arreglo
function biq(x, type, f, q = 0.707) {
  const w = 2 * Math.PI * f / SR, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  else { b0 = a; b1 = 0; b2 = -a; }
  a0 = 1 + a; a1 = -2 * c; a2 = 1 - a;
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const xi = x[i], y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
const buf = secs => new Float32Array(Math.ceil(SR * secs));
function noiseArr(n, R) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = R() * 2 - 1; return a; }
function normalize(a, peak = 0.9) { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); if (m > 0) for (let i = 0; i < a.length; i++) a[i] *= peak / m; return a; }

// ---------- batería sintetizada (muestras generadas una vez) ----------
function makeKit(R, kind) {
  const k = {};
  const kick = (f0, f1, dec, drive, click) => {
    const a = buf(dec * 4); let ph = 0;
    for (let i = 0; i < a.length; i++) { const t = i / SR, f = f1 + (f0 - f1) * Math.exp(-t / 0.032); ph += 2 * Math.PI * f / SR; a[i] = Math.sin(ph) * Math.exp(-t / dec); }
    const n = biq(noiseArr(Math.ceil(SR * 0.01), R), 'hp', 2500); for (let i = 0; i < n.length; i++) a[i] += n[i] * click * Math.exp(-i / SR / 0.0018);
    for (let i = 0; i < a.length; i++) a[i] = Math.tanh(a[i] * drive) / Math.tanh(drive);
    return normalize(a, 0.95);
  };
  const snare = (tone, dec, bright) => {
    const a = buf(0.45), n = biq(biq(noiseArr(a.length, R), 'hp', 1200), 'lp', bright); let ph = 0;
    for (let i = 0; i < a.length; i++) { const t = i / SR; ph += 2 * Math.PI * tone * (1 + 0.4 * Math.exp(-t / 0.01)) / SR; a[i] = Math.sin(ph) * Math.exp(-t / 0.05) * 0.7 + n[i] * Math.exp(-t / dec); }
    return normalize(a.map(v => Math.tanh(v * 1.5)), 0.85);
  };
  const clap = () => {
    const a = buf(0.4), n = biq(noiseArr(a.length, R), 'bp', 1300, 1.2);
    for (let i = 0; i < a.length; i++) { const t = i / SR; let e = 0; for (const o of [0, 0.011, 0.022]) if (t >= o) e = Math.max(e, Math.exp(-(t - o) / 0.006)); if (t >= 0.03) e = Math.max(e, 0.8 * Math.exp(-(t - 0.03) / 0.09)); a[i] = n[i] * e; }
    return normalize(a, 0.8);
  };
  const metal = (dec) => {
    const a = buf(Math.min(dec * 3, 2.5)), fr = [205.3, 304.4, 369.6, 522.7, 540, 800].map(f => f * 1.7);
    for (let i = 0; i < a.length; i++) { const t = i / SR; let s = 0; for (const f of fr) s += Math.sign(Math.sin(2 * Math.PI * f * t)); a[i] = s / 6; }
    biq(a, 'bp', 10000, 0.9); biq(a, 'hp', 7000);
    const n = biq(noiseArr(a.length, R), 'hp', 8000);
    for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] = (a[i] * 0.6 + n[i] * 0.5) * Math.exp(-t / dec); }
    return normalize(a, 0.6);
  };
  const shaker = () => { const a = biq(noiseArr(Math.ceil(SR * 0.12), R), 'bp', 6500, 1.4); for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] *= Math.min(1, t / 0.012) * Math.exp(-t / 0.045); } return normalize(a, 0.5); };
  const rim = () => { const a = buf(0.12), n = biq(noiseArr(a.length, R), 'bp', 1800, 3); for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] = n[i] * Math.exp(-t / 0.018) + Math.sin(2 * Math.PI * 820 * t) * Math.exp(-t / 0.014) * 0.6; } return normalize(a, 0.75); };
  const crash = () => { const a = metal(1.4), n = biq(noiseArr(a.length, R), 'hp', 4500); for (let i = 0; i < a.length; i++) a[i] = a[i] * 0.6 + n[i] * 0.4 * Math.exp(-i / SR / 1.2); return normalize(a, 0.5); };
  const boom = () => { const a = buf(1.6); let ph = 0; const n = biq(noiseArr(a.length, R), 'lp', 400); for (let i = 0; i < a.length; i++) { const t = i / SR; ph += 2 * Math.PI * (48 + 40 * Math.exp(-t / 0.06)) / SR; a[i] = Math.sin(ph) * Math.exp(-t / 0.7) + n[i] * 0.4 * Math.exp(-t / 0.3); } return normalize(a.map(v => Math.tanh(v * 1.8)), 0.95); };
  const tom = f => { const a = buf(0.6); let ph = 0; for (let i = 0; i < a.length; i++) { const t = i / SR; ph += 2 * Math.PI * f * (1 + 0.5 * Math.exp(-t / 0.03)) / SR; a[i] = Math.sin(ph) * Math.exp(-t / 0.22); } return normalize(a, 0.85); };
  const sleigh = () => { const a = buf(0.25), n = biq(noiseArr(a.length, R), 'bp', 9000, 2); for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] = n[i] * (Math.exp(-t / 0.05) + 0.3 * Math.exp(-Math.abs(t - 0.04) / 0.01)) * (1 + 0.5 * Math.sin(2 * Math.PI * 38 * t)); } return normalize(a, 0.45); };
  const soft = kind === 'lofi' || kind === 'ballad' || kind === 'acoustic';
  k.kick = kind === 'trap' || kind === 'dembow' ? kick(150, 48, 0.16, 2.2, 0.5) : soft ? kick(120, 50, 0.13, 1.3, 0.15) : kick(165, 47, 0.18, 1.8, 0.4);
  k.snare = soft ? snare(190, 0.09, 5000) : snare(200, 0.14, 9000);
  k.clap = clap(); k.hat = metal(0.04); k.ohat = metal(0.28); k.shaker = shaker(); k.rim = rim(); k.crash = crash();
  k.boom = boom(); k.tomL = tom(90); k.tomH = tom(140); k.sleigh = sleigh();
  return k;
}

// ---------- instrumentos melódicos (muestras por nota, en caché) ----------
function makeInstr(R) {
  const cache = new Map();
  const get = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
  const ks = (midi, secs, bright, decay) => get(`ks${midi}|${bright}|${secs}`, () => {
    const f = hz(midi), N = Math.max(2, Math.round(SR / f)), a = buf(secs), line = biq(noiseArr(N, R), 'lp', 600 + bright * 7000);
    let p = 0; const d = decay ?? (0.996 - Math.max(0, (midi - 60)) * 0.0006);
    for (let i = 0; i < a.length; i++) { const nx = (p + 1) % N, v = line[p]; a[i] = v; line[p] = d * 0.5 * (v + line[nx]); p = nx; }
    for (let i = 0; i < a.length; i++) a[i] *= Math.min(1, i / 60);
    return normalize(biq(a, 'hp', 60), 0.8);
  });
  const piano = (midi, secs = 2.4) => get(`pn${midi}`, () => {
    const f = hz(midi), a = buf(secs), B = 0.0004;
    for (const det of [-0.7, 0.7]) for (let n = 1; n <= 7; n++) {
      const fn = n * f * Math.sqrt(1 + B * n * n) * Math.pow(2, det / 1200); if (fn > 16000) break;
      const amp = 1 / Math.pow(n, 1.25), dec = 2.6 / Math.pow(n, 0.7) * (midi > 72 ? 0.6 : 1), w = 2 * Math.PI * fn / SR;
      for (let i = 0; i < a.length; i++) a[i] += amp * Math.sin(w * i) * Math.exp(-i / SR / dec);
    }
    const h = biq(noiseArr(Math.ceil(SR * 0.02), R), 'bp', 2500, 1); for (let i = 0; i < h.length; i++) a[i] += h[i] * 0.15 * Math.exp(-i / SR / 0.004);
    for (let i = 0; i < 120; i++) a[i] *= i / 120;
    return normalize(a, 0.8);
  });
  const epiano = (midi, secs = 2.4) => get(`ep${midi}`, () => {
    const f = hz(midi), a = buf(secs);
    for (let i = 0; i < a.length; i++) { const t = i / SR, I = 1.6 * Math.exp(-t / 0.35) + 0.25; a[i] = Math.sin(2 * Math.PI * f * t + I * Math.sin(2 * Math.PI * f * t)) * Math.exp(-t / 1.9) + 0.08 * Math.sin(2 * Math.PI * f * 14 * t) * Math.exp(-t / 0.02); a[i] *= 1 + 0.12 * Math.sin(2 * Math.PI * 4.5 * t); }
    for (let i = 0; i < 80; i++) a[i] *= i / 80;
    return normalize(a, 0.75);
  });
  const marimba = midi => get(`mr${midi}`, () => {
    const f = hz(midi), a = buf(1.2);
    for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] = Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.38) + 0.35 * Math.sin(2 * Math.PI * f * 3.98 * t) * Math.exp(-t / 0.06) + 0.12 * Math.sin(2 * Math.PI * f * 9.9 * t) * Math.exp(-t / 0.02); }
    for (let i = 0; i < 60; i++) a[i] *= i / 60;
    return normalize(a, 0.8);
  });
  const bell = midi => get(`bl${midi}`, () => {
    const f = hz(midi), a = buf(2.6);
    for (let i = 0; i < a.length; i++) { const t = i / SR, I = 3.2 * Math.exp(-t / 0.22); a[i] = Math.sin(2 * Math.PI * f * t + I * Math.sin(2 * Math.PI * 3.5 * f * t)) * Math.exp(-t / 1.5) + 0.2 * Math.sin(2 * Math.PI * 2 * f * t) * Math.exp(-t / 0.7); }
    for (let i = 0; i < 40; i++) a[i] *= i / 40;
    return normalize(a, 0.7);
  });
  const b808 = midi => get(`808${midi}`, () => {
    const f = hz(midi), a = buf(1.4); let ph = 0;
    for (let i = 0; i < a.length; i++) { const t = i / SR; ph += 2 * Math.PI * f * (1 + 0.6 * Math.exp(-t / 0.018)) / SR; a[i] = Math.tanh(Math.sin(ph) * 2.2) * Math.exp(-t / 0.75); }
    for (let i = 0; i < 40; i++) a[i] *= i / 40;
    return normalize(a, 0.95);
  });
  return { ks, piano, epiano, marimba, bell, b808 };
}

function reverbIR(R, secs = 2.2, tone = 6000) {
  const n = Math.ceil(SR * secs), L = noiseArr(n, R), Rr = noiseArr(n, R);
  for (const a of [L, Rr]) { biq(a, 'lp', tone); for (let i = 0; i < n; i++) a[i] *= Math.pow(1 - i / n, 2.2) * (i < SR * 0.012 ? 0 : 1); }
  return [L, Rr];
}

// ---------- armonía ----------
function chordFrom(scale, root, deg, sev) {
  const pick = k => { const d = deg + k, o = Math.floor(d / 7); return root + scale[((d % 7) + 7) % 7] + 12 * o; };
  const n = [pick(0), pick(2), pick(4)]; if (sev) n.push(pick(6));
  return n;
}
function voice(notes, prev, lo = 55, hi = 76) {
  // la inversión más cercana a la anterior dentro del registro
  const pcs = notes.map(n => ((n % 12) + 12) % 12), cands = [];
  for (let base = lo; base <= hi - 6; base++) {
    const v = pcs.map(pc => { let m = base + ((pc - base) % 12 + 12) % 12; return m; }).sort((a, b) => a - b);
    if (v[v.length - 1] <= hi) cands.push(v);
  }
  if (!prev) return cands[Math.floor(cands.length / 2)] || notes;
  let best = cands[0], bd = 1e9;
  for (const c of cands) { const d = c.reduce((s, n, i) => s + Math.abs(n - (prev[i] ?? prev[prev.length - 1])), 0); if (d < bd) { bd = d; best = c; } }
  return best;
}

// patrones de batería (16 pasos por compás; el número es la intensidad 1-9)
const PAT = {
  pop:      { kick: '9...5...9.5.....', snare: '....9.......9...', hat: '7.5.7.5.7.5.7.5.', clap: '....6.......6...' },
  lofi:     { kick: '9......6..7.....', snare: '....8.......8...', hat: '6.4.6.4.6.4.6.4.' },
  dembow:   { kick: '9...9...9...9...', rim: '...8..8....8..8.', hat: '..5...5...5...5.', clap: '...........6....' },
  ballad:   { kick: '8.......6.5.....', snare: '....6.......6...', hat: '5...4...5...4...' },
  house:    { kick: '9...9...9...9...', clap: '....8.......8...', ohat: '..7...7...7...7.', hat: '5.5.5.5.5.5.5.5.' },
  tropical: { kick: '8...8...8...8...', rim: '...6..6...6..6..', shaker: '5454545454545454', ohat: '..5...5...5...5.' },
  acoustic: { kick: '8.......7.......', snare: '....6.......6...', shaker: '5.4.5.4.5.4.5.4.' },
  epic:     { boom: '9...............', tomL: '......7.7.......', tomH: '............8.8.', snare: '........9.......' },
  trap:     { kick: '9......7..8.....', snare: '........9.......', hat: '6.6.6.6.6666.6.6', ohat: '..............5.' },
  xmas:     { kick: '8.......7.......', snare: '....7.......7...', sleigh: '5555555555555555' }
};

/** Genera una pista. Devuelve {blob (WAV), duration, bpm, beats, bars, style}. */
export async function generateTrack(styleKey, seconds = 60, seed = Date.now(), opts = {}) {
  const st = STYLES[styleKey] || STYLES.alegre, R = rnd(seed);
  // tempo: dentro del rango del estilo, ajustado para terminar justo al final de un compás
  let bpm = opts.bpm || st.bpm[0] + R() * (st.bpm[1] - st.bpm[0]);
  if (opts.feel === 'slow') bpm = st.bpm[0] - 4; if (opts.feel === 'fast') bpm = st.bpm[1] + 4;
  let bars = Math.max(4, Math.round(seconds / (240 / bpm)));
  bpm = 240 * bars / seconds; if (bpm < st.bpm[0] - 10 || bpm > st.bpm[1] + 10) { bpm = (st.bpm[0] + st.bpm[1]) / 2; bars = Math.max(4, Math.ceil(seconds / (240 / bpm))); }
  const beat = 60 / bpm, bar = beat * 4, s16 = beat / 4, total = Math.max(seconds, bars * bar) + 0.05;
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * total), SR);

  // ---- mezcla: buses, reverb, delay, compresión lateral y master ----
  const master = ctx.createGain(); master.gain.value = 0.5;
  const lowS = ctx.createBiquadFilter(); lowS.type = 'lowshelf'; lowS.frequency.value = 90; lowS.gain.value = 2;
  const hiS = ctx.createBiquadFilter(); hiS.type = 'highshelf'; hiS.frequency.value = 9000; hiS.gain.value = 2.5;
  const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -20; glue.ratio.value = 2; glue.attack.value = 0.012; glue.release.value = 0.22; glue.knee.value = 8;
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -2; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08; lim.knee.value = 0;
  master.connect(lowS); lowS.connect(hiS); hiS.connect(glue); glue.connect(lim); lim.connect(ctx.destination);
  const drums = ctx.createGain(); drums.gain.value = 0.9; drums.connect(master);
  const side = ctx.createGain(); side.connect(master);                       // lo que «respira» con el bombo
  const music = ctx.createGain(); music.gain.value = 0.85; music.connect(side);
  const lead = ctx.createGain(); lead.gain.value = 0.8; lead.connect(master);
  const rev = ctx.createConvolver(); { const [L, Rr] = reverbIR(R, st.kit === 'epic' ? 3.2 : 2.2); const b = ctx.createBuffer(2, L.length, SR); b.copyToChannel(L, 0); b.copyToChannel(Rr, 1); rev.buffer = b; }
  const revG = ctx.createGain(); revG.gain.value = 0.32; rev.connect(revG); revG.connect(master);
  const dl = ctx.createDelay(2), dlF = ctx.createGain(), dlG = ctx.createGain(), dlLP = ctx.createBiquadFilter();
  dl.delayTime.value = beat * 0.75; dlF.gain.value = 0.32; dlG.gain.value = 0.22; dlLP.type = 'lowpass'; dlLP.frequency.value = 4000;
  dl.connect(dlLP); dlLP.connect(dlF); dlF.connect(dl); dlLP.connect(dlG); dlG.connect(master);
  // filtro de la intro (se abre al entrar la batería)
  const introF = ctx.createBiquadFilter(); introF.type = 'lowpass'; introF.frequency.value = 20000; introF.Q.value = 0.8;
  introF.connect(music);

  const mkBuf = arr => { const b = ctx.createBuffer(1, arr.length, SR); b.copyToChannel(arr, 0); return b; };
  const bufCache = new Map(); const B = arr => { if (!bufCache.has(arr)) bufCache.set(arr, mkBuf(arr)); return bufCache.get(arr); };
  const play = (arr, t, vel, dest, { pan = 0, rate = 1, dur = 0, rv = 0, dly = 0 } = {}) => {
    if (t < 0 || t > total) return;
    const s = ctx.createBufferSource(); s.buffer = B(arr); s.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = vel;
    if (dur) { g.gain.setValueAtTime(vel, t + dur); g.gain.setTargetAtTime(0, t + dur, 0.08); }
    let node = s; if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; s.connect(p); node = p; }
    node.connect(g); g.connect(dest);
    if (rv) { const r = ctx.createGain(); r.gain.value = rv; g.connect(r); r.connect(rev); }
    if (dly) { const r = ctx.createGain(); r.gain.value = dly; g.connect(r); r.connect(dl); }
    s.start(t); s.stop(Math.min(total, t + (dur ? dur + 0.6 : arr.length / SR / rate)));
  };
  const osc = (t, midi, dur, { type = 'sawtooth', vel = 0.1, cut = 2000, cutEnv = 0, att = 0.01, rel = 0.15, det = [0], dest = music, pan = 0, vib = 0, rv = 0.2, dly = 0, q = 0.7 } = {}) => {
    if (t > total) return;
    const g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q;
    f.frequency.setValueAtTime(cut + cutEnv, t); if (cutEnv) f.frequency.setTargetAtTime(cut, t + att, dur * 0.35 + 0.02);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel / Math.sqrt(det.length), t + att);
    g.gain.setValueAtTime(vel / Math.sqrt(det.length), t + Math.max(att, dur)); g.gain.setTargetAtTime(0.0001, t + Math.max(att, dur), rel / 3);
    let lfo = null; if (vib) { lfo = ctx.createOscillator(); lfo.frequency.value = 5.2; const lg = ctx.createGain(); lg.gain.value = vib; lfo.connect(lg); lfo.lfoGain = lg; lfo.start(t); lfo.stop(t + dur + rel + 0.1); }
    for (const d of det) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(midi); o.detune.value = d; if (lfo) lfo.lfoGain.connect(o.detune); o.connect(f); o.start(t); o.stop(t + dur + rel + 0.1); }
    let node = f; if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; f.connect(p); node = p; }
    node.connect(g); g.connect(dest);
    if (rv) { const r = ctx.createGain(); r.gain.value = rv; g.connect(r); r.connect(rev); }
    if (dly) { const r = ctx.createGain(); r.gain.value = dly; g.connect(r); r.connect(dl); }
  };
  const kit = makeKit(R, st.kit), ins = makeInstr(R);
  const hum = () => (R() - 0.5) * 0.008;                      // pequeñas imprecisiones humanas
  const swing = i => (st.swing && i % 2 === 1) ? s16 * (st.swing - 0.5) * 2 : 0;

  // ---- armonía y estructura ----
  const scale = SCALES[st.mode], keyRoot = 57 + Math.floor(R() * 7) - 3;   // tónica alrededor de La
  const prog = st.progs[Math.floor(R() * st.progs.length)];
  const chords = []; let prevV = null;
  for (let b = 0; b < bars; b++) {
    const deg = b === bars - 1 ? 0 : prog[b % prog.length];
    const notes = chordFrom(scale, keyRoot - 12, deg, st.sev);
    prevV = voice(notes, prevV, 55, 74);
    chords.push({ deg, notes, v: prevV, root: keyRoot - 24 + ((scale[deg % 7]) % 12) });
  }
  // secciones: intro, estrofa (A), coro (B), final
  const sec = []; const introB = bars >= 12 ? 2 : 1;
  for (let b = 0; b < bars; b++) {
    if (b < introB) sec.push('intro');
    else if (b === bars - 1) sec.push('end');
    else { const rel = b - introB, L = bars - 1 - introB; const aLen = L >= 12 ? 4 : L >= 6 ? 2 : 0; const cyc = aLen + Math.max(4, L >= 16 ? 8 : 4); const p = rel % cyc; sec.push(p < aLen ? 'A' : 'B'); }
  }
  // la intro empieza filtrada y se abre
  if (introB) { introF.frequency.setValueAtTime(st.kit === 'epic' ? 1200 : 700, 0); introF.frequency.exponentialRampToValueAtTime(20000, introB * bar); }

  // ---- melodía: un motivo de 2 compases con variaciones ----
  const motifRhythm = [];
  const dens = { piano: 0.45, epiano: 0.4, pluck: 0.6, marimba: 0.62, saw: 0.55, whistle: 0.45, bell: 0.5, brass: 0.35 }[st.lead] || 0.5;
  for (let s = 0; s < 32; s++) {
    const strong = s % 4 === 0, p = strong ? dens + 0.25 : (s % 2 === 0 ? dens * 0.7 : dens * 0.35);
    if (s === 0 || (R() < p && !(s >= 28))) motifRhythm.push(s);
  }
  if (!motifRhythm.includes(24)) motifRhythm.push(24);
  motifRhythm.sort((a, b) => a - b);
  const scaleNotes = []; for (let o = -1; o < 3; o++) for (const d of scale) scaleNotes.push(keyRoot + d + 12 * o);
  const nearestIdx = m => { let bi = 0, bd = 1e9; scaleNotes.forEach((n, i) => { const d = Math.abs(n - m); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const leadLo = st.lead === 'brass' ? 55 : 64, leadHi = st.lead === 'brass' ? 74 : 83;
  const makePhrase = (startBar, variant) => {
    const R = rnd((seed ^ 0x5bd1e995) >>> 0);
    const out = []; let idx = nearestIdx(chords[startBar].v[chords[startBar].v.length - 1] + (st.lead === 'brass' ? 0 : 7));
    motifRhythm.forEach((s, k) => {
      const b = startBar + Math.floor(s / 16); if (b >= bars) return;
      const ch = chords[b], strong = s % 8 === 0;
      if (strong || R() < 0.35) { // nota del acorde más cercana
        const cands = scaleNotes.map((n, i) => [n, i]).filter(([n]) => ch.notes.some(c => ((c - n) % 12 + 12) % 12 === 0));
        let best = cands[0]; for (const c of cands) if (Math.abs(c[1] - idx) < Math.abs(best[1] - idx)) best = c; idx = best[1];
      } else idx += R() < 0.5 ? 1 : -1;
      if (variant && k === motifRhythm.length - 1) { idx = nearestIdx(keyRoot + 12); }
      while (scaleNotes[idx] > leadHi) idx -= 7; while (scaleNotes[idx] < leadLo) idx += 7;
      const next = motifRhythm[k + 1] ?? 32, len = Math.min(8, next - s);
      out.push({ t: (startBar * 16 + (s % 32)) * s16, midi: scaleNotes[idx], dur: len * s16, acc: strong });
    });
    return out;
  };
  const hook = (bStart, variant) => makePhrase(bStart, variant);

  // ---- secuenciación ----
  const pat = PAT[st.kit];
  const sideDepth = st.side || (st.kit === 'dembow' || st.kit === 'trap' ? 0.3 : 0.15);
  const duck = t => { side.gain.setValueAtTime(1, Math.max(0, t - 0.002)); side.gain.linearRampToValueAtTime(1 - sideDepth, t + 0.01); side.gain.setTargetAtTime(1, t + 0.04, beat * 0.18); };
  let phraseStart = -9;
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar, s = sec[b], ch = chords[b], nextS = sec[b + 1];
    const full = s === 'B', drumsOn = s === 'A' || s === 'B';
    // batería
    if (drumsOn) for (const [inst, row] of Object.entries(pat)) {
      if (s === 'A' && (inst === 'ohat' || inst === 'clap' || inst === 'shaker' || inst === 'sleigh') && st.kit !== 'dembow' && st.kit !== 'tropical') continue;
      for (let i = 0; i < 16; i++) {
        const c = row[i]; if (c === '.' || !c) continue;
        if (nextS && nextS !== s && i >= 12 && (inst === 'hat' || inst === 'kick') && nextS === 'B') continue; // hueco antes del coro
        const v = (+c / 9) * (full ? 1 : 0.85) * (0.9 + R() * 0.15), t = t0 + i * s16 + swing(i) + hum();
        const map = { kick: [kit.kick, 0.95], snare: [kit.snare, 0.7], clap: [kit.clap, 0.6], hat: [kit.hat, 0.32], ohat: [kit.ohat, 0.28], shaker: [kit.shaker, 0.3], rim: [kit.rim, 0.5], boom: [kit.boom, 1], tomL: [kit.tomL, 0.7], tomH: [kit.tomH, 0.6], sleigh: [kit.sleigh, 0.35] }[inst];
        if (!map) continue;
        const pan = inst === 'hat' || inst === 'shaker' ? 0.25 : inst === 'ohat' ? -0.2 : inst === 'tomH' ? 0.3 : inst === 'tomL' ? -0.3 : 0;
        play(map[0], t, map[1] * v, drums, { pan, rv: inst === 'snare' || inst === 'clap' || inst === 'boom' ? 0.25 : inst === 'rim' ? 0.12 : 0.04 });
        if (inst === 'kick' || inst === 'boom') duck(t);
      }
      // trap: redobles de hi-hat
      if (st.kit === 'trap' && full && R() < 0.5) { const st0 = t0 + 14 * s16; for (let r = 0; r < 6; r++) play(kit.hat, st0 + r * s16 / 3, 0.22, drums, { pan: 0.25 }); }
      // redoble antes del cambio de sección
      if (nextS && nextS !== s && nextS === 'B') for (let r = 0; r < 4; r++) play(st.kit === 'epic' ? kit.tomH : kit.snare, t0 + (12 + r) * s16, 0.25 + r * 0.12, drums, { rv: 0.2 });
    }
    if ((s === 'B' && sec[b - 1] !== 'B') || s === 'end' || (s === 'A' && sec[b - 1] === 'intro')) { play(kit.crash, t0, s === 'end' ? 0.5 : 0.38, drums, { pan: -0.15, rv: 0.3 }); }
    if (s === 'end') { play(st.kit === 'epic' ? kit.boom : kit.kick, t0, 0.9, drums, { rv: 0.3 }); duck(t0); }
    // subida (riser) antes del coro
    if (st.extras.includes('risers') && nextS === 'B' && s !== 'B') {
      const n = ctx.createBufferSource(); n.buffer = mkBuf(noiseArr(Math.ceil(SR * bar), R)); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
      f.frequency.setValueAtTime(300, t0); f.frequency.exponentialRampToValueAtTime(9000, t0 + bar); const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + bar * 0.95); g.gain.linearRampToValueAtTime(0, t0 + bar);
      n.connect(f); f.connect(g); g.connect(master); n.start(t0); n.stop(t0 + bar);
    }
    // vinilo y ambiente lo-fi
    if (st.extras.includes('vinyl') && b === 0) { const v = buf(total); for (let i = 0; i < v.length; i++) v[i] = (R() < 0.0004 ? (R() - 0.5) * 0.8 : 0) + (R() - 0.5) * 0.012; biq(v, 'lp', 5000); play(v, 0, 0.5, master); }

    // ---- bajo ----
    const root = ch.root, end = s === 'end';
    if (s !== 'intro' || st.kit === 'epic') {
      const bassNote = (t, m, d, v = 1) => {
        if (st.bass === '808') play(ins.b808(m), t, 0.75 * v, music, { dur: d });
        else if (st.bass === 'sub') { osc(t, m, d, { type: 'sine', vel: 0.38 * v, cut: 800, att: 0.01, rel: 0.12, rv: 0, dest: music }); osc(t, m + 12, d, { type: 'triangle', vel: 0.08 * v, cut: 900, rv: 0 }); }
        else osc(t, m, d, { type: 'sawtooth', vel: 0.2 * v, cut: 380, cutEnv: 900, att: 0.005, rel: 0.08, rv: 0, q: 2 });
      };
      if (end) bassNote(t0, root, bar * 0.9);
      else if (st.bass === 'pluck8') for (let i = 0; i < 8; i++) bassNote(t0 + i * beat / 2 + hum(), root + (i === 7 ? 7 : 0), beat * 0.42, i % 2 ? 0.75 : 1);
      else if (st.bass === 'pluck4') for (let i = 0; i < 4; i++) bassNote(t0 + i * beat, i % 2 ? root + 7 : root, beat * 0.6);
      else if (st.bass === 'offbeat') for (let i = 0; i < 4; i++) bassNote(t0 + i * beat + beat / 2, root, beat * 0.4);
      else if (st.bass === '808') { [0, 6, 8, 11].forEach((st16, i) => { if (st.kit === 'trap' && i === 2) return; bassNote(t0 + st16 * s16, root + (i === 3 && R() < 0.4 ? 7 : 0), s16 * (i === 0 ? 5 : 2.5)); }); }
      else if (s === 'A' && st.kit === 'ballad') bassNote(t0, root, bar * 0.95, 0.8);
      else { bassNote(t0, root, beat * 1.9); bassNote(t0 + beat * 2, root, beat * 1.2, 0.85); bassNote(t0 + beat * 3.5, root + 7, beat * 0.45, 0.7); }
    }

    // ---- acordes ----
    const v = ch.v, cd = s === 'intro' ? introF : music, vel = s === 'B' ? 1 : 0.85;
    const strum = (t, notes, gap, fn) => notes.forEach((n, i) => fn(t + i * gap, n, i));
    switch (st.chords) {
      case 'piano8': if (end) strum(t0, v, 0.006, (t, n) => play(ins.piano(n), t, 0.3, cd, { dur: bar, rv: 0.35 }));
        else for (let i = 0; i < 8; i++) { const t = t0 + i * beat / 2 + hum(); strum(t, i % 2 ? v.slice(1) : v, 0.004, (tt, n) => play(ins.piano(n), tt, (i % 2 ? 0.16 : 0.24) * vel, cd, { dur: beat * 0.45, rv: 0.25, pan: (n - 64) / 40 })); } break;
      case 'epiano': { const hits = end ? [0] : [0, 2.5, 3.5]; hits.forEach((h, k) => strum(t0 + h * beat + swing(1) * (k ? 1 : 0), v, 0.012, (t, n) => play(ins.epiano(n), t, (k ? 0.18 : 0.26) * vel, cd, { dur: end ? bar : beat * (k ? 0.9 : 2.3), rv: 0.3, pan: (n - 64) / 30 }))); break; }
      case 'guitarArp': { const pat2 = [0, 1, 2, 1, 3 % v.length, 1, 2, 1]; if (end) strum(t0, v, 0.03, (t, n) => play(ins.ks(n, 3, 0.45), t, 0.32, cd, { rv: 0.3 }));
        else for (let i = 0; i < 8; i++) { const n = i === 0 ? ch.root + 12 : v[pat2[i] % v.length]; play(ins.ks(n, 2.5, 0.4), t0 + i * beat / 2 + hum(), 0.3 * vel, cd, { rv: 0.3, pan: i % 2 ? 0.2 : -0.2 }); } break; }
      case 'guitarStrum': { const ups = [0, 1.5, 2, 2.5, 3.5]; (end ? [0] : ups).forEach((h, k) => { const down = Number.isInteger(h); const notes = down ? [ch.root + 12, ...v] : [...v].reverse(); strum(t0 + h * beat + (Number.isInteger(h) ? 0 : swing(1)) + hum(), notes, down ? 0.014 : 0.01, (t, n) => play(ins.ks(n, 1.6, down ? 0.55 : 0.75), t, (down ? 0.22 : 0.15) * vel, cd, { dur: end ? bar : beat * 0.9, rv: 0.2, pan: down ? -0.25 : 0.25 })); }); break; }
      case 'guitarOff': (end ? [0] : [0.5, 1.5, 2.5, 3.5]).forEach(h => strum(t0 + h * beat, v, 0.008, (t, n) => play(ins.ks(n, 0.8, 0.8), t, 0.17 * vel, cd, { dur: end ? bar : beat * 0.35, rv: 0.15, pan: 0.3 }))); break;
      case 'pluckDembow': (end ? [0] : [0, 3, 6, 10, 12]).forEach(st16 => v.forEach(n => osc(t0 + st16 * s16, n, s16 * 1.4, { type: 'square', vel: 0.05 * vel, cut: 700, cutEnv: 2600, att: 0.003, rel: 0.12, dest: cd, rv: 0.2, dly: 0.12 }))); break;
      case 'sawStab': (end ? [0] : [2, 6, 10, 14]).forEach(st16 => v.forEach(n => osc(t0 + st16 * s16, n + 12, end ? bar * 0.8 : s16 * 1.6, { det: [-14, 0, 14], vel: 0.07 * vel, cut: 900, cutEnv: 3200, att: 0.004, rel: 0.1, dest: cd, rv: 0.25, dly: 0.15 }))); break;
      case 'stringsOst': if (end) v.forEach(n => osc(t0, n, bar * 0.9, { det: [-9, 0, 9], vel: 0.06, cut: 2200, att: 0.05, rel: 0.6, dest: cd, rv: 0.45 }));
        else for (let i = 0; i < 8; i++) { const n = [v[0], v[0] + 12, v[1], v[0] + 12][i % 4]; osc(t0 + i * beat / 2, n, beat * 0.42, { det: [-10, 0, 10], vel: 0.07 * vel, cut: 1800, cutEnv: 1200, att: 0.01, rel: 0.1, dest: cd, rv: 0.35, pan: -0.2 }); } break;
      case 'bellArp': for (let i = 0; i < (end ? 1 : 8); i++) play(ins.bell(v[i % v.length] + 12), t0 + i * beat / 2, 0.13 * vel, cd, { rv: 0.35, dly: 0.2, pan: i % 2 ? 0.3 : -0.3 }); break;
      case 'pizz': for (let i = 0; i < (end ? 1 : 4); i++) strum(t0 + i * beat, i % 2 ? v.slice(1) : [ch.root + 12, v[0]], 0.01, (t, n) => play(ins.ks(n, 0.7, 0.85, 0.985), t, 0.25 * vel, cd, { rv: 0.3 })); break;
    }
    // colchón (pad)
    if (st.pad === 'strings' && (s !== 'intro' || st.kit === 'epic' || st.kit === 'ballad')) v.forEach(n => osc(t0, n + (st.kit === 'epic' ? -12 : 0), bar, { det: [-8, 0, 8], vel: (s === 'B' ? 0.05 : 0.035), cut: 2000, att: 0.4, rel: 0.6, dest: cd, rv: 0.5, vib: 6, pan: (n - 64) / 30 }));
    if (st.pad === 'saw' && s !== 'A') v.forEach(n => osc(t0, n, bar, { det: [-18, -7, 0, 7, 18], vel: 0.035, cut: s === 'B' ? 2600 : 1200, att: 0.15, rel: 0.4, dest: cd, rv: 0.4 }));

    // ---- melodía principal (en el coro) / contramelodía (en la estrofa) ----
    if (s === 'B' && (sec[b - 1] !== 'B' || b - phraseStart >= 2)) {
      phraseStart = b;
      const notes = hook(b, sec[b + 2] !== 'B');
      for (const n of notes) {
        if (n.t >= total - 0.2) continue;
        const vv = n.acc ? 1 : 0.8;
        switch (st.lead) {
          case 'piano': play(ins.piano(n.midi + 12 > 88 ? n.midi : n.midi), n.t, 0.32 * vv, lead, { dur: n.dur * 1.2, rv: 0.35 }); break;
          case 'epiano': play(ins.epiano(n.midi), n.t, 0.28 * vv, lead, { dur: n.dur, rv: 0.3, dly: 0.15 }); break;
          case 'pluck': play(ins.ks(n.midi, 1.2, 0.95, 0.993), n.t, 0.3 * vv, lead, { rv: 0.2, dly: 0.25 }); osc(n.t, n.midi + 12, Math.min(n.dur, 0.2), { type: 'triangle', vel: 0.04, cut: 5000, dest: lead, rv: 0.1 }); break;
          case 'marimba': play(ins.marimba(n.midi), n.t, 0.42 * vv, lead, { rv: 0.18, dly: 0.2, pan: 0.1 }); break;
          case 'bell': play(ins.bell(n.midi), n.t, 0.26 * vv, lead, { rv: 0.4, dly: 0.2 }); break;
          case 'whistle': osc(n.t, n.midi + 12, n.dur * 0.92, { type: 'sine', vel: 0.1 * vv, cut: 6000, att: 0.04, rel: 0.12, dest: lead, vib: 14, rv: 0.35, dly: 0.15 }); break;
          case 'saw': osc(n.t, n.midi, n.dur * 0.9, { det: [-12, 0, 12], vel: 0.08 * vv, cut: 2200, cutEnv: 2500, att: 0.005, rel: 0.12, dest: lead, rv: 0.25, dly: 0.3 }); break;
          case 'brass': osc(n.t, n.midi, n.dur * 0.95, { det: [-6, 6], vel: 0.09 * vv, cut: 900, cutEnv: 1800, att: 0.05, rel: 0.2, dest: lead, rv: 0.4, vib: 5 }); break;
        }
      }
    } else if (s === 'A' && st.lead !== 'brass' && (b % 2 === 1)) {
      // contramelodía suave: arpegio del acorde en la segunda mitad del compás
      v.slice(0, 3).forEach((n, i) => {
        const t = t0 + (2 + i * 0.5) * beat;
        if (st.lead === 'marimba') play(ins.marimba(n + 12), t, 0.2, lead, { rv: 0.2 });
        else if (st.lead === 'bell') play(ins.bell(n + 12), t, 0.12, lead, { rv: 0.35 });
        else play(ins.ks(n + 12, 1, 0.8), t, 0.14, lead, { rv: 0.25, dly: 0.2 });
      });
    }
  }
  // final: el acorde suena y se apaga suave
  const fadeAt = Math.max(0, seconds - Math.min(2.2, bar * 0.8));
  master.gain.setValueAtTime(0.5, fadeAt); master.gain.linearRampToValueAtTime(0.0001, seconds);
  const out = await ctx.startRendering();
  // normalización final
  const L = out.getChannelData(0), Rr = out.getChannelData(1); let pk = 0;
  for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(Rr[i]));
  if (pk > 0) { const g = 0.93 / pk; for (let i = 0; i < L.length; i++) { L[i] *= g; Rr[i] *= g; } }
  const n = Math.min(out.length, Math.ceil(SR * seconds));
  const beats = []; for (let t = 0; t < seconds - 0.01; t += beat) beats.push(+t.toFixed(4));
  return { blob: toWav(L, Rr, n), duration: n / SR, bpm: Math.round(bpm * 10) / 10, beats, bars, bar, style: styleKey, key: keyRoot };
}

function toWav(L, Rr, n) {
  const ch = 2, sr = SR, out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
  out.setUint16(22, ch, true); out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) { out.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true); out.setInt16(o + 2, Math.max(-1, Math.min(1, Rr[i])) * 32767, true); o += 4; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
