import { FFmpeg } from '../ffmpeg/index.js';
import * as A from './analysis.js';
import { loadASR, preloadASR, transcribe, buildCues, decorateCues, renderLayers, drawFree, srcToPart } from './layers.js';
import { productSlide, contactSlide, groupSlides } from './products.js';
import { beatTrack, cutGrid } from './beats.js';
import { MODES, buildVisual, buildAudio } from './creator.js';
import { COLLAGE_STYLES, analyzeItem, lookOf, buildCollage } from './collage.js';
import * as MG from './musicgen.js';
import * as AI from './ai.js';
import * as PAL from './palette.js';
import { masksFor } from './segment.js';
import { KINDS, suggest, aiPrompt } from './textgen.js';
import { tr, setLang, LANG, initI18n } from './i18n.js';
initI18n();

// ---------------- utilidades ----------------
const $ = id => document.getElementById(id);
const fmt = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60), r = Math.floor(s % 60); return m + ':' + String(r).padStart(2, '0'); };
const fmt1 = s => { const m = Math.floor(s / 60), r = (s % 60).toFixed(1); return (m + ':' + r.padStart(4, '0')).replace(/\.0$/, ''); };
const parseT = v => { v = String(v).trim().replace(',', '.'); if (!v) return NaN; if (v.includes(':')) { const [m, s] = v.split(':'); return (+m) * 60 + (+s); } return +v; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const extOf = n => (/\.[a-z0-9]{1,5}$/i.exec(n || '') || ['.bin'])[0].toLowerCase();
const even = x => Math.max(2, Math.round(x / 2) * 2);
const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|opus|flac|amr)$/i;
const toast = (t, el = 'toast') => { $(el).textContent = t; clearTimeout(toast[el]); toast[el] = setTimeout(() => { $(el).textContent = ''; }, 6000); };

const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const WA = NATIVE ? window.capacitorExports.registerPlugin('WhatsAppStatus') : null;
const LN = NATIVE ? window.capacitorExports.registerPlugin('LocalNotifications') : null;
const fileSrc = p => window.Capacitor.convertFileSrc(p);
let waApp = store.get('waApp', '');

// ---------------- estado ----------------
const S = {
  src: null, music: null, cover: null,
  env: null, hasAudio: true, analyzed: false, vf: null, vfKey: '', vfBusy: false,
  words: new Map(), free: store.get('free', []), manual: null,
  start: 0, end: 0,
  limit: store.get('limit', 60),
  mode: store.get('mode', NATIVE ? 'exact' : 'fast'),
  plan: 'all', quality: store.get('quality', 'wa'), dest: store.get('dest', 'wa'),
  job: null, busy: false, analyzing: null
};
// Redes donde se publica: duraciones permitidas, textos y app para compartir.
const DESTS = {
  wa: { name: 'WhatsApp', lens: [15, 30, 60, 90], def: 60, one: 'estado', many: 'estados', post: 'Subir a mi estado', cont: 'Continúa en el siguiente estado ➡️', vertical: false,
        note: 'Los estados aceptan hasta 90 s, pero algunos WhatsApp todavía cortan en 60 s.' },
  ig: { name: 'Instagram', lens: [15, 30, 60], def: 60, one: 'historia', many: 'historias', post: 'Publicar en Instagram', cont: 'Continúa en la siguiente historia ➡️', vertical: true,
        pkg: 'com.instagram.android', note: 'Cada historia admite hasta 60 s. Formato vertical 9:16 recomendado.' },
  fb: { name: 'Facebook', lens: [15, 30, 60], def: 60, one: 'historia', many: 'historias', post: 'Publicar en Facebook', cont: 'Continúa en la siguiente historia ➡️', vertical: true,
        pkg: 'com.facebook.katana|com.facebook.lite', note: 'Las historias de Facebook admiten hasta 60 s. Formato vertical 9:16 recomendado.' },
  tt: { name: 'TikTok', lens: [60, 90, 180, 600], def: 180, one: 'parte', many: 'partes', post: 'Publicar en TikTok', cont: 'Parte siguiente en mi perfil ➡️', vertical: true,
        pkg: 'com.zhiliaoapp.musically|com.ss.android.ugc.trill', note: 'TikTok acepta videos largos; aquí se cortan en una serie «Parte 1, Parte 2…» para enganchar.' },
  yt: { name: 'YouTube', lens: [60, 90, 180], def: 180, one: 'short', many: 'shorts', post: 'Publicar en YouTube', cont: 'Parte siguiente en mi canal ➡️', vertical: true,
        pkg: 'com.google.android.youtube', note: 'Los Shorts pueden durar hasta 3 min (vertical o cuadrado). Con música con derechos, solo 60 s.' },
  tg: { name: 'Telegram', lens: [15, 30, 60], def: 60, one: 'historia', many: 'historias', post: 'Publicar en Telegram', cont: 'Continúa en la siguiente historia ➡️', vertical: true,
        pkg: 'org.telegram.messenger|org.telegram.messenger.web', note: 'Las historias de Telegram admiten hasta 60 s.' }
};
if (!DESTS[S.dest]) S.dest = 'wa';
function dest() { return DESTS[S.dest] || DESTS.wa; }
function jobDest() { return DESTS[(S.job && S.job.dest) || S.dest] || DESTS.wa; }
function fmtLimit(v) { return v >= 60 && v % 60 === 0 ? `${v / 60} min` : `${v} s`; }
{ const d = DESTS[S.dest]; const v = store.get('limit_' + S.dest, null) ?? (S.dest === 'wa' ? S.limit : d.def); S.limit = d.lens.includes(v) ? v : d.def; }
const SAFETY = 2;
const BITRATE = { data: 1100, wa: 2500, hd: 5000 };
const profile = () => store.get('perfil', {});

// ---------------- motor ffmpeg ----------------
let ff = null; const lastLog = []; let progressFn = null, logSink = null;
let ffLoading = null;
function getFF() { return ffLoading || (ffLoading = loadFF().catch(e => { ffLoading = null; ff = null; throw e; })); }
async function loadFF() {
  setStatus('Preparando el motor de video…', null);
  ff = new FFmpeg();
  ff.on('log', ({ message }) => {
    lastLog.push(message); if (lastLog.length > 300) lastLog.shift();
    if (logSink) logSink(message);
    const m = /time=(\d+):(\d+):([\d.]+)/.exec(message);
    if (m && progressFn) progressFn((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]));
  });
  const base = new URL('../core/', import.meta.url).href;
  await ff.load({ coreURL: base + 'ffmpeg-core.js', wasmURL: base + 'ffmpeg-core.wasm' });
  const rn = await (await fetch(new URL('../models/cb.rnnn', import.meta.url))).arrayBuffer();
  await ff.writeFile('cb.rnnn', new Uint8Array(rn));
  return ff;
}
async function ensureFile(o) {
  if (o.file) return o.file;
  const blob = await (await fetch(fileSrc(o.uri))).blob();
  o.file = new File([blob], o.name, { type: o.mime || blob.type });
  return o.file;
}
let mounted = false;
async function mountInputs(extra = []) {
  const f = await getFF();
  if (mounted) { try { await f.unmount('/in'); } catch {} mounted = false; }
  const files = [new File([await ensureFile(S.src)], 'src' + extOf(S.src.name))];
  const names = { src: '/in/' + files[0].name };
  if (S.src.kind === 'video' && $('useMusic').checked && S.music) { files.push(new File([await ensureFile(S.music)], 'music' + extOf(S.music.name))); names.music = '/in/' + files[files.length - 1].name; }
  for (const [k, file] of extra) { files.push(new File([file], k + extOf(file.name))); names[k] = '/in/' + files[files.length - 1].name; }
  await f.createDir('/in').catch(() => {});
  await f.mount('WORKERFS', { files }, '/in');
  mounted = true;
  return names;
}
async function run(args, dur, onP) {
  lastLog.length = 0;
  progressFn = dur && onP ? t => onP(Math.min(1, t / dur)) : null;
  const code = await ff.exec(args);
  progressFn = null;
  if (code !== 0) { console.warn('ffmpeg falló', args.join(' '), '\n' + lastLog.slice(-12).join('\n')); throw new Error(lastLog.filter(l => /error|invalid|failed|no such/i.test(l) && !/Conversion failed/.test(l)).slice(-1)[0] || 'ffmpeg ' + code); }
}
async function readPCM(path, sr, from, len) {
  const args = ['-hide_banner'];
  if (from != null) args.push('-ss', String(from), '-t', String(len));
  args.push('-i', path, '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', 'pcm.raw');
  lastLog.length = 0;
  const code = await ff.exec(args);
  if (code !== 0) return null;
  const raw = await ff.readFile('pcm.raw'); await ff.deleteFile('pcm.raw');
  return new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
}
async function takeFile(name) { const data = await ff.readFile(name); await ff.deleteFile(name); return data; }

// ---------------- progreso ----------------
function setBar(r) { $('barFill').style.width = Math.min(100, Math.max(0, r * 100)).toFixed(1) + '%'; }
function setStatus(t, r) { $('prog').hidden = false; $('status').textContent = t; if (r != null) setBar(r); }

// ---------------- elegir archivos ----------------
async function nativePick(types) {
  try { const r = await WA.pickFile({ types }); return r && r.uri ? { uri: r.uri, name: r.name, mime: r.mime, size: r.size } : null; }
  catch (e) { if (/cancel/i.test(e.message || '')) return null; throw e; }
}
function webPick(inputId) {
  return new Promise(res => { const inp = $(inputId); inp.value = ''; inp.onchange = () => { const fs = [...inp.files]; res(fs.length ? fs : null); }; inp.click(); });
}
async function pickOne(kind) {
  const types = kind === 'image' ? ['image/*'] : kind === 'audio' ? ['audio/*'] : ['video/*', 'audio/*'];
  if (NATIVE) { try { return await nativePick(types); } catch {} }
  const id = kind === 'image' ? 'cover' : kind === 'audio' ? 'musicFile' : 'file';
  const fs = await webPick(id); if (!fs) return null;
  return { file: fs[0], name: fs[0].name, mime: fs[0].type, size: fs[0].size };
}
const drop = $('drop');
const pickMain = async () => { const o = await pickOne('main'); if (o) loadSource(o); };
drop.onclick = pickMain;
drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickMain(); } };
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) loadSource({ file: f, name: f.name, mime: f.type, size: f.size }); };
$('reset').onclick = () => { if (S.busy) return; S.src = null; $('setup').hidden = true; $('pick').hidden = false; $('results').hidden = true; $('prog').hidden = true; window.scrollTo(0, 0); };

let media = null, analyzeToken = 0;
async function loadSource(o) {
  o.kind = ((o.mime || '').startsWith('audio') || AUDIO_RE.test(o.name)) ? 'audio' : 'video';
  Object.assign(S, { src: o, env: null, envF: null, beats: null, hasAudio: true, analyzed: false, vf: null, vfKey: '', kf: null, fps: 0 }); S.words.clear(); WC.clear(); wPre = null;
  for (const id of ['products', 'profile', 'pick', 'results']) $(id).hidden = true;
  $('setup').hidden = false; $('prog').hidden = true;
  $('fname').textContent = o.name;
  const isV = o.kind === 'video';
  $('imgGrp').hidden = $('musicOpts').hidden = !isV;
  $('audioOpts').hidden = isV;
  $('title').value = o.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const url = o.file ? URL.createObjectURL(o.file) : fileSrc(o.uri);
  media = document.createElement(isV ? 'video' : 'audio');
  media.controls = true; media.playsInline = true; media.preload = 'metadata'; media.src = url;
  $('preview').replaceChildren(media);
  media.ontimeupdate = drawHead;
  await new Promise(res => { media.onloadedmetadata = res; media.onerror = res; setTimeout(res, 8000); });
  o.duration = isFinite(media.duration) ? media.duration : 0;
  o.w = media.videoWidth || 0; o.h = media.videoHeight || 0;
  if (!o.duration) await analyze(true);
  S.start = 0; S.end = o.duration;
  $('fmeta').textContent = `Duración ${fmt(o.duration)}` + (o.size ? ` · ${(o.size / 1048576).toFixed(1)} MB` : '') + (o.w ? ` · ${o.w}×${o.h}` : '') + (isV ? '' : ' · se convertirá en video para el estado');
  syncInputs(); updateUI(); drawStrip();
  thumbImgs = []; if (isV) thumbs(url);
  S.analyzing = analyze(false);
}

// ---------------- análisis ----------------
async function analyze(onlyDuration) {
  const token = ++analyzeToken;
  try {
    const f = await getFF();
    const inp = await mountInputs();
    setStatus(onlyDuration ? 'Leyendo el archivo…' : 'Analizando el audio…', 0);
    lastLog.length = 0;
    const dur0 = S.src.duration || 0, SR = dur0 && dur0 <= 1500 ? 8000 : 2000;
    const code = await f.exec(['-hide_banner', '-i', inp.src, '-vn', '-ac', '1', '-ar', String(SR), '-f', 'f32le', 'env.raw']);
    const log = lastLog.join('\n');
    const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
    if (d && !S.src.duration) S.src.duration = (+d[1]) * 3600 + (+d[2]) * 60 + (+d[3]);
    if (onlyDuration) return;
    S.hasAudio = /Stream #\d+:\d+.*Audio:/.test(log);
    { const r = /Video:.*?, ([\d.]+) (?:fps|tbr),/.exec(log); if (r && +r[1] > 1 && +r[1] < 241) S.fps = +r[1]; }
    if (code === 0 && S.hasAudio) {
      const raw = await f.readFile('env.raw'); await f.deleteFile('env.raw');
      const pcm = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
      const env = A.envelope(pcm, SR);
      if (token === analyzeToken) {
        S.env = env; S.envF = fineEnv(pcm, SR, 100);
        try { S.beats = SR >= 8000 ? beatTrack(pcm, SR) : null; } catch { S.beats = null; }
      }
    }
    if (token !== analyzeToken) return;
    S.analyzed = true; if (!S.busy) $('prog').hidden = true; schedulePrefetch(800);
    drawStrip(); updatePlan();
  } catch (e) { console.warn('analyze', e); if (token === analyzeToken) { S.analyzed = true; updatePlan(); } if (!S.busy) $('prog').hidden = true; }
}

/** Rasgos de video (movimiento, escenas y centro de interés) en el tramo actual. */
async function videoFeatures() {
  const key = `${S.start.toFixed(1)}-${S.end.toFixed(1)}`;
  if (S.vf && S.vfKey === key) return S.vf;
  if (S.analyzing) await S.analyzing;
  const f = await getFF(); const inp = await mountInputs();
  const len = S.end - S.start, sparse = len > 300;
  const times = []; logSink = m => { const x = /pts_time:([\d.]+)/.exec(m); if (x) times.push(+x[1] + S.start); };
  const W = 64, H = 36;
  setStatus('Analizando el video…', 0);
  try {
    await run([...(sparse ? ['-skip_frame', 'nokey'] : []), '-ss', String(S.start), '-t', String(len), '-i', inp.src, '-an',
      '-vf', `${sparse ? '' : 'fps=3,'}scale=${W}:${H}:flags=area,showinfo`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'vf.raw'], len, setBar);
  } finally { logSink = null; }
  const raw = await takeFile('vf.raw');
  const n = Math.min(times.length, Math.floor(raw.length / (W * H * 3)));
  S.vf = A.videoFeatures(raw, W, H, times.slice(0, n)); S.vfKey = key;
  if (!S.busy) $('prog').hidden = true;
  return S.vf;
}

// ---------------- barra visual del tramo ----------------
const scrub = $('scrub'), strip = $('strip');
let thumbImgs = [];
function thumbs(url) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  const n = 10, out = []; let i = 0;
  const next = () => { if (i >= n || !S.src) { v.removeAttribute('src'); v.load(); return; } v.currentTime = Math.min(S.src.duration - 0.1, (i + 0.5) * S.src.duration / n); };
  v.onseeked = () => {
    const c = document.createElement('canvas'); c.height = 72; c.width = Math.round(72 * (v.videoWidth / v.videoHeight || 1));
    try { c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); out[i] = c; thumbImgs = out.slice(); drawStrip(); } catch {}
    i++; next();
  };
  v.onloadeddata = next;
}
function drawStrip() {
  if (!S.src) return;
  const W = scrub.clientWidth, H = scrub.clientHeight, dpr = devicePixelRatio || 1;
  strip.width = W * dpr; strip.height = H * dpr;
  const g = strip.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
  if (thumbImgs.length) {
    const n = 10, w = W / n;
    thumbImgs.forEach((c, i) => { if (!c) return; const sc = Math.max(w / c.width, H / c.height); const dw = c.width * sc, dh = c.height * sc; g.save(); g.beginPath(); g.rect(i * w, 0, w, H); g.clip(); g.drawImage(c, i * w + (w - dw) / 2, (H - dh) / 2, dw, dh); g.restore(); });
  }
  if (S.env) {
    const env = S.env, max = env.reduce((a, b) => Math.max(a, b), 1e-4), bars = Math.floor(W / 3);
    g.fillStyle = thumbImgs.length ? 'rgba(37,211,102,.55)' : '#25d366';
    for (let b = 0; b < bars; b++) {
      const a = Math.floor(b / bars * env.length), z = Math.max(a + 1, Math.floor((b + 1) / bars * env.length));
      let m = 0; for (let k = a; k < z; k++) m = Math.max(m, env[k]);
      const h = Math.max(2, Math.sqrt(m / max) * (thumbImgs.length ? H * 0.45 : H * 0.85));
      g.fillRect(b * 3, thumbImgs.length ? H - h : (H - h) / 2, 2, h);
    }
  } else if (!thumbImgs.length) { g.fillStyle = '#233138'; for (let x = 0; x < W; x += 3) g.fillRect(x, H / 2 - 1, 2, 2); }
  layoutScrub();
}
function layoutScrub() {
  const D = S.src.duration || 1, W = scrub.clientWidth;
  const xl = S.start / D * W, xr = S.end / D * W;
  $('hL').style.left = xl + 'px'; $('hR').style.left = xr + 'px';
  $('shL').style.cssText = `left:0;width:${xl}px`; $('shR').style.cssText = `left:${xr}px;right:0`;
  drawHead();
}
function drawHead() { if (!S.src || !media) return; $('head').style.left = (media.currentTime / (S.src.duration || 1) * scrub.clientWidth) + 'px'; }
function dragHandle(el, which) {
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
    const move = ev => {
      const r = scrub.getBoundingClientRect(), D = S.src.duration;
      const t = Math.max(0, Math.min(D, (ev.clientX - r.left) / r.width * D));
      if (which === 'L') S.start = Math.min(t, S.end - 1); else S.end = Math.max(t, S.start + 1);
      try { media.currentTime = which === 'L' ? S.start : S.end; } catch {}
      syncInputs(); layoutScrub(); schedulePlan();
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); updatePlan(); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  el.addEventListener('keydown', e => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault();
    if (which === 'L') S.start = Math.max(0, Math.min(S.end - 1, S.start + d)); else S.end = Math.min(S.src.duration, Math.max(S.start + 1, S.end + d));
    syncInputs(); layoutScrub(); updatePlan();
  });
}
dragHandle($('hL'), 'L'); dragHandle($('hR'), 'R');
scrub.addEventListener('pointerdown', e => { const r = scrub.getBoundingClientRect(); try { media.currentTime = (e.clientX - r.left) / r.width * S.src.duration; } catch {} drawHead(); });
new ResizeObserver(() => { if (S.src && !$('setup').hidden) { drawStrip(); updatePlan(); } }).observe(scrub);
function syncInputs() { $('start').value = fmt1(S.start); $('end').value = fmt1(S.end); }
['start', 'end'].forEach(id => $(id).addEventListener('change', () => {
  const D = S.src.duration; let s = parseT($('start').value), e = parseT($('end').value);
  if (!isFinite(s) || s < 0) s = 0; if (!isFinite(e) || e > D) e = D; if (e <= s) e = Math.min(D, s + 1);
  S.start = s; S.end = e; syncInputs(); layoutScrub(); updatePlan();
}));
$('fullBtn').onclick = () => { S.start = 0; S.end = S.src.duration; syncInputs(); layoutScrub(); updatePlan(); };

// ---------------- plan de cortes ----------------
function segLen() { return (S.src.kind === 'video' && S.mode === 'fast') ? (S.kf && S.kf.length > 1 ? S.limit - 0.15 : S.limit - SAFETY) : S.limit; }
/** Fotogramas clave del video (en modo rápido solo se puede cortar en ellos sin recomprimir). */
let kfPending = null;
function ensureKF(force) {
  if (kfPending) return kfPending;
  if (S.kf || (S.busy && !force) || !S.src || S.src.kind !== 'video') return null;
  return kfPending = (async () => {
    const f = await getFF(), inp = await mountInputs(), times = [], src = S.src;
    const prev = logSink; let fps = 0;
    logSink = m => { const k = /pts_time:\s*([\d.]+)/.exec(m); if (k && /n:\s*\d+/.test(m)) times.push(+k[1]); const r = /, ([\d.]+) fps,/.exec(m); if (r && !fps) fps = +r[1]; };
    try { await f.exec(['-hide_banner', '-skip_frame', 'nokey', '-i', inp.src, '-map', '0:v:0', '-an', '-vf', 'showinfo', '-f', 'null', '-']); }
    finally { logSink = prev; }
    if (S.src !== src) return;
    S.kf = [...new Set(times.map(t => Math.round(t * 1000) / 1000))].sort((a, b) => a - b); if (fps) S.fps = fps;
  })().catch(e => { console.warn('kf', e); if (S.src) S.kf = []; }).finally(() => { kfPending = null; if (!S.busy) updatePlan(); });
}
/** Ajusta un tiempo al borde de fotograma más cercano (evita medio fotograma repetido o perdido entre partes). */
function snapFrame(t) { const f = S.fps || (S.src && S.src.fps) || 0; return f > 1 ? Math.round(t * f) / f : Math.round(t * 1000) / 1000; }
/** Envolvente RMS fina (por defecto 100 valores por segundo) para decidir el punto exacto del corte. */
function fineEnv(pcm, sr, hz = 100) {
  const step = Math.max(1, Math.round(sr / hz)), n = Math.floor(pcm.length / step), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let e = 0; const o = i * step; for (let k = 0; k < step; k++) { const v = pcm[o + k]; e += v * v; } out[i] = Math.sqrt(e / step); }
  return out;
}
/** Palabras ya transcritas (si los subtítulos están activos), para no cortar a mitad de palabra. */
function knownWords() {
  if (!$('captions').checked) return null;
  const c = WC.get($('asrModel').value + '|' + $('asrLang').value);
  return c && c.words.length ? c.words : null;
}
/**
 * Corte natural, como lo haría un editor: entre lo y hi elige el momento donde el paso a la siguiente parte se note menos.
 * Puntúa: silencio real (y cuánto dura la pausa), hueco entre palabras (mejor si termina una frase), pulso de la música,
 * cambio de plano y, un poco, que la parte quede lo más larga posible. Nunca corta dentro de una palabra conocida.
 * Dentro de una pausa corta justo antes de que vuelva el sonido: así cada parte nueva arranca con la voz o la música.
 */
function naturalCut(lo, hi, only) {
  const E = S.envF, HZ = 100;
  if (!E || hi - lo < 0.2) return only && only.length ? only[only.length - 1] : hi;
  const i0 = Math.max(0, Math.floor(lo * HZ)), i1 = Math.min(E.length - 1, Math.ceil(hi * HZ));
  const win = Array.from(E.subarray(i0, i1 + 1)).sort((x, y) => x - y);
  const med = win[Math.floor(win.length / 2)] || 1e-6, floor = win[Math.floor(win.length * 0.05)] || 0;
  const quietTh = Math.max(floor * 1.6, med * 0.3);
  const at = t => { const i = Math.round(t * HZ); let m = Infinity; for (let k = i - 3; k <= i + 3; k++) if (k >= 0 && k < E.length) m = Math.min(m, E[k]); return m === Infinity ? med : m; };
  const words = knownWords(), beats = S.beats && S.beats.beats && S.beats.beats.length > 8 ? S.beats.beats : null;
  const scenes = S.vf && S.vf.cuts ? S.vf.cuts : null;
  const near = (arr, t) => { let d = Infinity; if (arr) for (const x of arr) { const v = Math.abs(x - t); if (v < d) d = v; if (x > t + 1) break; } return d; };
  const score = t => {
    const e = at(t);
    let sc = 1.2 * (1 - Math.min(1, e / (med + 1e-6)));
    // duración de la pausa alrededor de t
    let a = Math.round(t * HZ), b = a;
    if (E[a] !== undefined && E[a] < quietTh) {
      while (a > 0 && E[a - 1] < quietTh && t - (a - 1) / HZ < 1.5) a--;
      while (b < E.length - 1 && E[b + 1] < quietTh && (b + 1) / HZ - t < 1.5) b++;
      sc += 1.5 * Math.min(1, (b - a) / HZ / 0.4);
    }
    if (words) {
      let prev = null, next = null;
      for (const w of words) { if (w.e <= t + 0.02) prev = w; else { next = w; break; } }
      if (next && next.s < t - 0.02) sc -= 3; // dentro de una palabra
      else {
        const gap = (next ? next.s : t + 1) - (prev ? prev.e : t - 1);
        sc += 2 * Math.min(1, gap / 0.35);
        if (prev && /[.!?¿¡…]$/.test(prev.w.trim())) sc += 0.8; else if (prev && /[,;:]$/.test(prev.w.trim())) sc += 0.35;
      }
    }
    if (beats) sc += 0.5 * Math.max(0, 1 - near(beats, t) / 0.07);
    if (scenes) sc += 0.8 * Math.max(0, 1 - near(scenes, t) / 0.15);
    sc -= 0.6 * (hi - t) / Math.max(0.5, hi - lo);
    return sc;
  };
  let cands = only && only.length ? only : [];
  if (!cands.length) {
    for (let t = lo; t <= hi + 1e-6; t += 0.04) cands.push(t);
    if (beats) for (const x of beats) if (x >= lo && x <= hi) cands.push(x);
    if (scenes) for (const x of scenes) if (x >= lo && x <= hi) cands.push(x);
  }
  let best = cands[cands.length - 1], bs = -Infinity;
  for (const t of cands) { const v = score(t); if (v > bs) { bs = v; best = t; } }
  if (only && only.length) return best;
  // dentro de una pausa: cortar ~0,1 s antes de que vuelva el sonido (o de la siguiente palabra)
  let t = best;
  if (words) { const nx = words.find(w => w.s > best - 0.02); const pv = [...words].reverse().find(w => w.e <= best + 0.02); if (nx && nx.s <= hi + 0.3) { const g0 = pv ? pv.e : best - 0.5, gap = nx.s - g0; t = Math.max(g0 + gap * 0.4, nx.s - Math.min(0.25, Math.max(0.12, gap * 0.35))); } }
  else {
    let j = Math.round(best * HZ), k = j;
    if (E[j] < quietTh) {
      while (j + 1 < E.length && E[j + 1] < quietTh && (j + 1) / HZ <= hi + 0.5) j++;
      while (k > 0 && E[k - 1] < quietTh) k--;
      const plen = (j - k) / HZ, margin = Math.min(0.25, Math.max(0.12, plen * 0.35));
      t = Math.max(k / HZ + plen * 0.4, j / HZ - margin);
    }
  }
  return Math.min(hi, Math.max(lo, t));
}
function bestCut(a, b) { return naturalCut(a, b); }
function envAt(t) { const env = S.env; if (!env) return 0; const i = Math.round(t * A.ENV_HZ); let s = 0, n = 0; for (let k = i - 3; k <= i + 3; k++) if (k >= 0 && k < env.length) { s += env[k]; n++; } return n ? s / n : 0; }
function quietest(a, b) {
  const env = S.env; if (!env || !$('smart').checked) return b;
  const w = 3; let best = b, bestV = Infinity;
  for (let i = Math.ceil(a * A.ENV_HZ); i <= Math.floor(b * A.ENV_HZ) && i < env.length; i++) {
    let s = 0, c = 0; for (let k = i - w; k <= i + w; k++) if (k >= 0 && k < env.length) { s += env[k]; c++; }
    const v = s / c + (b - i / A.ENV_HZ) * 1e-4;
    if (v < bestV) { bestV = v; best = i / A.ENV_HZ; }
  }
  return best;
}
let planCache = null;
function planParts() {
  if (!S.src) return [];
  if (S.manual && S.manual.sig === planSig()) return S.manual.parts.map(p => ({ segs: p.segs.map(x => [...x]), dur: p.dur }));
  const s = S.start, e = S.end, L = segLen();
  if (S.plan === 'quotes') return S.quoteParts && S.quoteKey === quoteKey() ? S.quoteParts : [];
  if (S.plan === 'clip') return clipParts(s, e);
  if (S.plan === 'best') {
    if (S.src.kind === 'video' && !S.vf) { ensureVF(); return []; }
    if (!S.analyzed) return [];
    let score = A.interestPerSecond({ env: S.env, vf: S.src.kind === 'video' ? S.vf : null }, [s, e]);
    if ($('visAi').checked && S.vis && S.vis.key === S.src.name + S.src.size) score = blendVisual(score, s, S.vis);
    const wins = A.pickHighlights(score, [s, e], Math.min(L, e - s), +$('bestN').value, S.vf ? S.vf.cuts : []);
    return wins.map(([a, b]) => ({ segs: [[a, b]], dur: b - a }));
  }
  if ($('condense').checked && S.env) {
    const kept = A.keptIntervals(S.env, [s, e]);
    return A.packIntervals(kept, L, (a, b) => quietest(a, b));
  }
  const parts = [];
  const fastV = S.src.kind === 'video' && S.mode === 'fast';
  if (fastV && !S.kf && S.analyzed) ensureKF();
  const kf = fastV && S.kf && S.kf.length > 1 ? S.kf : null;
  let t = s;
  if (kf) { const k0 = kf.filter(x => x <= s + 0.001).pop(); if (k0 != null) t = k0; }
  else if (!fastV) t = snapFrame(s);
  while (e - t > L + 0.05) {
    let c = t + L;
    const win = S.env && $('smart').checked ? Math.min(L >= 60 ? 8 : 6, L * 0.3) : 0;
    if (kf) {
      // sin recomprimir solo se puede cortar en un fotograma clave: el último que quepa, o el más silencioso de la ventana
      const ks = kf.filter(x => x > t + 1 && x <= t + L);
      if (!ks.length) { c = t + S.limit - SAFETY; }
      else {
        const inWin = ks.filter(x => x >= t + L - Math.max(win, 0.01));
        c = inWin.length > 1 && win ? naturalCut(inWin[0], inWin[inWin.length - 1], inWin) : ks[ks.length - 1];
      }
    } else {
      if (win) c = bestCut(c - win, c);
      if (!fastV) { c = snapFrame(c); if (c - t > L) c -= 1 / (S.fps || 30); }
    }
    parts.push({ segs: [[t, c]], dur: c - t }); t = c;
  }
  if (e - t > 0.3) parts.push({ segs: [[t, e]], dur: e - t });
  else if (parts.length) { const lp = parts[parts.length - 1]; lp.segs[0][1] = e; lp.dur = e - lp.segs[0][0]; } // no dejar un trocito suelto
  return parts;
}
let vfPending = null;
function ensureVF() {
  if (vfPending || S.busy) return;
  vfPending = videoFeatures().catch(err => { console.warn(err); toast('No se pudo analizar el video: ' + err.message); }).finally(() => { vfPending = null; updatePlan(); });
}
let planTimer = 0;
function schedulePlan() { clearTimeout(planTimer); planTimer = setTimeout(updatePlan, 120); }
function updatePlan() {
  if (!S.src) return;
  if ((S.plan === 'best' || S.plan === 'clip') && S.vfKey && S.vfKey !== `${S.start.toFixed(1)}-${S.end.toFixed(1)}`) S.vf = null;
  const parts = planParts(); planCache = parts;
  const D = S.src.duration || 1, W = scrub.clientWidth, X = t => t / D * W;
  const colors = ['#25d366', '#00a884'];
  $('cuts').innerHTML = parts.map((p, i) => (i ? `<div class="cut" style="left:${X(p.segs[0][0])}px"></div>` : '') +
    p.segs.map(([a, b]) => `<div class="keep" style="left:${X(a)}px;width:${Math.max(2, X(b) - X(a))}px;background:${colors[i % 2]}"></div>`).join('')).join('');
  // huecos eliminados (silencios) dentro del tramo
  const segs = parts.flatMap(p => p.segs).sort((x, y) => x[0] - y[0]);
  let gaps = ''; if (S.plan === 'all' && $('condense').checked) { let t = S.start; for (const [a, b] of segs) { if (a - t > 0.2) gaps += `<div class="gap" style="left:${X(t)}px;width:${X(a) - X(t)}px"></div>`; t = b; } }
  $('gaps').innerHTML = gaps;
  $('partsStrip').innerHTML = parts.map((p, i) => `<span style="flex:${p.dur}">${parts.length <= 14 ? (i + 1) + (parts.length <= 6 ? ' · ' + Math.round(p.dur) + ' s' : '') : ''}</span>`).join('');
  const tot = S.end - S.start, used = parts.reduce((a, p) => a + p.dur, 0);
  let txt;
  if (!parts.length && S.plan === 'quotes') txt = tr('Toca «Cortar»: la app escuchará el tramo y elegirá las frases más potentes.');
  else if (!parts.length) txt = S.plan === 'best' || S.plan === 'clip' ? (vfPending || !S.analyzed ? 'Buscando los mejores momentos…' : 'El tramo es muy corto.') : 'El tramo elegido está vacío.';
  else {
    txt = `${parts.length} ${tr(parts.length === 1 ? dest().one : dest().many)} ${tr('de hasta')} ${fmtLimit(S.limit)}`;
    if (S.plan === 'best') txt += ` · los mejores momentos de ${fmt(S.start)}–${fmt(S.end)}`;
    if (S.plan === 'clip' && parts[0]) txt = `${tr('1 clip de')} ${Math.round(parts[0].dur)} s · ${tr('del')} ${fmt(parts[0].segs[0][0])} ${tr('al')} ${fmt(parts[0].segs[0][1])}`;
    else if (S.plan === 'quotes') txt += ' · frases clave con subtítulos';
    else txt += ` · tramo ${fmt(S.start)}–${fmt(S.end)} (${fmt(tot)})`;
    if (S.plan === 'all' && $('condense').checked && S.env && tot - used > 1) txt += ` · se quitan ${Math.round(tot - used)} s de silencios`;
    if ($('smart').checked && S.plan === 'all') txt += S.env ? ' · cortes en pausas' : !S.analyzed ? ' · analizando pausas…' : '';
  }
  $('plan').textContent = txt;
  $('go').disabled = (!parts.length && S.plan !== 'quotes') || S.busy;
}

// ---------------- controles ----------------
function segCtl(id, key, onChange, num) {
  const el = $(id);
  const paint = () => el.querySelectorAll('button').forEach(b => b.classList.toggle('on', String(S[key]) === b.dataset.v));
  el.onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; S[key] = num ? +b.dataset.v : b.dataset.v; if (key !== 'plan') store.set(key, S[key]); paint(); onChange && onChange(); };
  paint(); return paint;
}
segCtl('limitCtl', 'limit', () => { store.set('limit_' + S.dest, S.limit); paintDestNote(); updatePlan(); }, true);
const paintMode = segCtl('modeCtl', 'mode', () => { updateUI(); updatePlan(); });
segCtl('planCtl', 'plan', () => { updateUI(); updatePlan(); });
segCtl('qualCtl', 'quality', updateUI);
$('bestN').onchange = updatePlan;
function needsVideoEncode() {
  return $('frame').value !== 'none' || $('bgMode').value !== 'none' || $('useStickers').checked || ($('useFree').checked && S.free.length > 0) || $('enhanceImg').checked || $('stabilize').checked || !!$('hook').value || $('cont').checked || $('label').checked || $('captions').checked || $('useLogo').checked || $('useCta').checked || ($('condense').checked && S.plan === 'all');
}
function updateUI() {
  paintDestNote();
  $('bestBox').hidden = S.plan !== 'best'; $('clipBox').hidden = S.plan !== 'clip';
  $('quotesBox').hidden = S.plan !== 'quotes';
  if (S.plan === 'quotes' && !$('captions').checked) { $('captions').checked = true; }
  $('hookText').hidden = $('hook').value !== 'custom';
  $('capBox').hidden = !$('captions').checked;
  $('musicBox').hidden = !$('useMusic').checked;
  $('ctaBox').hidden = !$('useCta').checked;
  $('voiceBox').hidden = !$('useVoice').checked;
  $('stickerBox').hidden = !$('useStickers').checked;
  $('bgPhotoRow').hidden = $('bgMode').value !== 'photo';
  document.querySelectorAll('.vo-only,.native-only').forEach(el => { el.hidden = !NATIVE; });
  const p = profile();
  $('logoHint').textContent = p.logo ? 'Se usa el logo de «Mi negocio».' : 'Primero sube tu logo en «Mi negocio».';
  $('chorusBtn').hidden = !S.hasAudio;
  $('qualNote').textContent = S.quality === 'wa' ? 'Tamaño y nitidez equilibrados para que WhatsApp lo comprima poco.' : 'Más nitidez y archivos más pesados. En WhatsApp elige también la opción HD al publicar.';
  if (!S.src) return;
  const isV = S.src.kind === 'video', enc = needsVideoEncode();
  $('modeBox').hidden = !isV;
  if (isV && enc && S.mode === 'fast') { S.mode = 'exact'; paintMode(); }
  const fastBtn = $('modeCtl').querySelector('[data-v=fast]'); fastBtn.disabled = enc;
  $('modeNote').textContent = S.mode === 'fast'
    ? 'Rápido: no recomprime, termina en segundos. Cada parte queda ~2 s más corta para no pasarse.'
    : (NATIVE ? 'Exacto: usa el procesador de video del teléfono. Cada parte dura justo lo indicado.' : 'Exacto: recomprime; tarda más, pero cada parte dura justo lo indicado.')
    + (enc ? ' (Necesario para las opciones de imagen y texto elegidas.)' : '');
}
['frame', 'label', 'captions', 'useLogo', 'useCta', 'condense', 'useMusic', 'smart', 'useVoice', 'useStickers', 'bgMode', 'enhanceImg', 'stabilize', 'hook', 'cont'].forEach(id => $(id).addEventListener('change', () => { updateUI(); updatePlan(); }));
['label', 'fade', 'smart', 'viz', 'enhance', 'captions', 'useLogo', 'condense', 'useStickers', 'stQr', 'enhanceImg', 'stabilize', 'cont', 'styleAuto'].forEach(id => { const v = store.get('opt_' + id, null); if (v != null) $(id).checked = v; $(id).addEventListener('change', () => store.set('opt_' + id, $(id).checked)); });
['frame', 'asrModel', 'asrLang', 'ctaWhere', 'capStyle', 'capPos', 'transMode', 'transTo', 'bgMode', 'voiceRate', 'voiceWhere', 'stPrice', 'stCount', 'stBadge', 'hook', 'hookText', 'quotesN'].forEach(id => { const v = store.get('sel_' + id, null); if (v != null) $(id).value = v; $(id).addEventListener('change', () => store.set('sel_' + id, $(id).value)); });
$('useLogo').addEventListener('change', () => { if ($('useLogo').checked && !profile().logo) { $('useLogo').checked = false; openProfile(); toast('Sube tu logo y vuelve a activar la opción.'); } });
$('useCta').addEventListener('change', () => { if ($('useCta').checked && !profile().phone && !profile().cta) { openProfile(); toast('Escribe tu WhatsApp y mensaje en «Mi negocio».'); } });

// ---------------- coro ----------------
async function chorusOf(fileKey, path) {
  const f = await getFF();
  setStatus('Buscando el coro…', 0.2);
  const pcm = await readPCM(path, 11025);
  if (!pcm) throw new Error('no se pudo leer el audio');
  setBar(0.6);
  const res = A.findChorus(A.chromagram(pcm, 11025), Math.min(S.limit || 30, 30));
  if (!S.busy) $('prog').hidden = true;
  return res;
}
$('chorusBtn').onclick = async () => {
  if (S.busy) return;
  try {
    if (S.analyzing) await S.analyzing;
    const inp = await mountInputs();
    const r = await chorusOf('src', inp.src);
    if (!r) { toast('La canción es muy corta para buscar el coro.'); return; }
    S.plan = 'all'; document.querySelector('#planCtl [data-v=all]').click();
    S.start = r.start; S.end = Math.min(S.src.duration, r.start + S.limit);
    syncInputs(); layoutScrub(); updatePlan();
    try { media.currentTime = S.start; } catch {}
    toast(`Coro encontrado en ${fmt(r.start)}. Ajusta las asas si quieres más.`);
  } catch (e) { toast('No se pudo buscar el coro: ' + e.message); $('prog').hidden = true; }
};

// ---------------- canción para el video ----------------
$('pickMusic').onclick = async () => {
  const m = await pickOne('audio'); if (!m) return;
  S.music = m; $('musicName').textContent = m.name;
  const a = $('musicPrev'); a.hidden = false; a.src = m.file ? URL.createObjectURL(m.file) : fileSrc(m.uri);
  a.onloadedmetadata = () => { if (isFinite(a.duration)) m.duration = a.duration; };
};
$('musicPrev').addEventListener('pause', e => { if (e.target.currentTime > 0) $('musicStart').value = fmt(e.target.currentTime); });
$('musicChorus').onclick = async () => {
  if (!S.music) { toast('Primero elige la canción.'); return; }
  try {
    if (S.analyzing) await S.analyzing;
    const inp = await mountInputs(); if (!inp.music) return;
    const r = await chorusOf('music', inp.music);
    if (r) { $('musicStart').value = fmt(r.start); $('musicPrev').currentTime = r.start; toast(`La canción empezará en el coro (${fmt(r.start)}).`); }
  } catch (e) { toast('No se pudo buscar el coro: ' + e.message); }
};
$('pickCover').onclick = async () => {
  const c = await pickOne('image'); if (!c) return;
  S.cover = c.file || await ensureFile(c); $('pickCover').textContent = '✓ ' + c.name.slice(0, 24);
};

// ---------------- imágenes de canción ----------------
async function canvasPNG(c) { const b = await new Promise(r => c.toBlob(r, 'image/png')); return new Uint8Array(await b.arrayBuffer()); }
async function makeBackground(viz) {
  const W = 720, H = 1280, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await document.fonts.load('700 52px Rubik'); } catch {}
  if (S.cover) {
    const img = await createImageBitmap(S.cover);
    const sc = Math.max(W / img.width, H / img.height);
    g.filter = 'blur(40px) brightness(.5)'; g.drawImage(img, (W - img.width * sc) / 2, (H - img.height * sc) / 2, img.width * sc, img.height * sc); g.filter = 'none';
    const s2 = Math.min(600 / img.width, 600 / img.height), w = img.width * s2, h = img.height * s2;
    g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 40; g.drawImage(img, (W - w) / 2, 230 + (600 - h) / 2, w, h); g.restore();
  } else {
    const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#075e54'); gr.addColorStop(.55, '#128c7e'); gr.addColorStop(1, '#0b141a');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    if (!viz) { g.globalAlpha = .18; g.fillStyle = '#25d366'; for (let i = 0; i < 48; i++) { const h = 40 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * .6)) * 380; g.fillRect(24 + i * 14.4, 640 - h / 2, 8, h); } g.globalAlpha = 1; }
    g.fillStyle = '#e9edef'; g.font = '700 160px Rubik, sans-serif'; g.textAlign = 'center'; g.fillText('♪', W / 2, viz ? 420 : 700);
  }
  const t = $('title').value.trim();
  if (t && !$('captions').checked) {
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = '700 52px Rubik, sans-serif'; g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 12;
    const words = t.split(/\s+/), lines = []; let line = '';
    for (const w of words) { const test = line ? line + ' ' + w : w; if (g.measureText(test).width > W - 100 && line) { lines.push(line); line = w; } else line = test; }
    lines.push(line); lines.slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, 940 + i * 62));
  }
  return canvasPNG(c);
}

// ---------------- dimensiones, subtítulos, capas y encuadre ----------------
function outDims() {
  const fr = $('frame').value, w = S.src.w, h = S.src.h;
  if (S.src.kind === 'audio' || fr !== 'none' || !w || !h) return S.quality === 'data' ? [540, 960] : [720, 1280];
  const cap = S.quality === 'data' ? 540 : 720, short = Math.min(w, h), k = short > cap ? cap / short : 1;
  return [even(w * k), even(h * k)];
}
function mergeRanges(parts) {
  const r = parts.flatMap(p => p.segs).map(x => x.slice()).sort((a, b) => a[0] - b[0]), out = [];
  for (const [a, b] of r) { const l = out[out.length - 1]; if (l && a <= l[1] + 1) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}
// Subtítulos: en el teléfono se usa Whisper nativo (whisper.cpp, varios núcleos y detector de voz) — mucho más rápido.
// Si no está disponible, se usa la versión web (más lenta).
const WH = NATIVE ? window.capacitorExports.registerPlugin('Whisper') : null;
const WH_LANG = { spanish: 'es', english: 'en', portuguese: 'pt', auto: 'auto' };
let whBroken = false;
async function whStatus(model) { if (!WH || whBroken) return null; try { return await WH.status({ model }); } catch { return null; } }
async function whEnsureModel(model, quiet) {
  const st = await whStatus(model);
  if (!st || !st.native) return false;
  if (st.ready) return true;
  if (!quiet) setStatus('Descargando el modelo de subtítulos rápidos (una sola vez)…', 0);
  const sub = await WH.addListener('progress', e => { if (e.phase === 'download' && !quiet) setStatus(`Descargando el modelo de subtítulos rápidos… ${Math.round(e.progress * 100)}%`, e.progress); });
  try { await WH.prepare({ model }); return true; } finally { sub.remove(); }
}
/** Transcribe un tramo con Whisper nativo. Añade 0,6 s a cada lado para no cortar palabras y luego filtra. */
async function whRange(a, b, model, lang, quiet, label) {
  const pad = 0.6, from = Math.max(0, a - pad), to = Math.min(S.src.duration || b + pad, b + pad);
  const sub = quiet ? null : await WH.addListener('progress', e => {
    if (e.phase === 'asr') setStatus(`${label}${Math.round(e.progress * 100)}%`, e.progress);
    else if (e.phase === 'decode') setStatus(`${label}leyendo el audio…`, null);
  });
  try {
    const r = await WH.transcribe({ uri: S.src.uri, from, to, lang: WH_LANG[lang] || 'auto', model, vad: true });
    console.log('whisper nativo', r.variant, r.threads, 'audio', r.audioSec, 's en', r.asrMs, 'ms');
    return (r.words || []).filter(w => w.w && !/^\[.*\]$|^\(.*\)$/.test(w.w.trim()) && w.s >= a - 0.05 && w.s < b);
  } finally { sub && sub.remove(); }
}
// Caché de transcripción: por modelo e idioma, guarda qué tramos ya se escucharon y sus palabras.
const WC = new Map();
function wcOf(model, lang) { const k = model + '|' + lang; if (!WC.has(k)) WC.set(k, { ivs: [], words: [], fl: [] }); return WC.get(k); }
function wcGaps([a, b], ivs) {
  const out = []; let t = a;
  for (const [x, y] of ivs) { if (y <= t) continue; if (x >= b) break; if (x > t + 0.05) out.push([t, Math.min(x, b)]); t = Math.max(t, y); if (t >= b) break; }
  if (b - t > 0.05) out.push([t, b]);
  return out.filter(([x, y]) => y - x > 0.25);
}
function wcAdd(c, a, b, words) {
  for (const w of words) if (!c.words.some(v => v.w === w.w && Math.abs(v.s - w.s) < 0.35)) c.words.push(w);
  c.words.sort((x, y) => x.s - y.s);
  const ivs = [...c.ivs, [a, b]].sort((x, y) => x[0] - y[0]), m = [];
  for (const iv of ivs) { const l = m[m.length - 1]; if (l && iv[0] <= l[1] + 0.05) l[1] = Math.max(l[1], iv[1]); else m.push(iv.slice()); }
  c.ivs = m;
}
async function ensureWords(parts, inp, quiet) {
  const model = $('asrModel').value, lang = $('asrLang').value, c = wcOf(model, lang);
  const ranges = mergeRanges(parts);
  // si ya se está escuchando ese tramo en segundo plano, se espera en vez de repetirlo
  for (const r of ranges) for (const f of c.fl.slice()) if (f.a < r[1] && f.b > r[0]) { try { await f.p; } catch {} }
  const need = ranges.flatMap(r => wcGaps(r, c.ivs));
  if (need.length) {
    let done = false;
    if (WH && S.src.uri && !whBroken) {
      try {
        if (await whEnsureModel(model, quiet)) {
          let i = 0;
          for (const [a, b] of need) {
            const label = tr('Escuchando el audio para los subtítulos') + (need.length > 1 ? ` (${i + 1}/${need.length})` : '') + '… ';
            if (!quiet) setStatus(label, i / need.length);
            wcAdd(c, a, b, await whRange(a, b, model, lang, quiet, label)); i++;
          }
          done = true;
        }
      } catch (e) {
        console.warn('whisper nativo falló', e);
        if (quiet) throw e; // en segundo plano no se usa ffmpeg (está ocupado); se reintenta luego
        whBroken = true;
      }
    }
    if (!done) {
      if (!inp) inp = await mountInputs();
      setStatus('Preparando los subtítulos (la primera vez descarga el modelo)…', 0);
      const pipe = await loadASR(model, p => setStatus(`Descargando el modelo de subtítulos… ${Math.round(p * 100)}%`, p));
      let i = 0;
      for (const [a, b] of need) {
        setStatus(`Escuchando el audio para los subtítulos${need.length > 1 ? ` (${i + 1} de ${need.length})` : ''}…`, i / need.length);
        const pcm = await readPCM(inp.src, 16000, a, b - a);
        wcAdd(c, a, b, pcm ? await transcribe(pipe, pcm, a, lang) : []); i++;
      }
    }
  }
  return c.words.filter(w => ranges.some(([a, b]) => w.s >= a - 0.05 && w.s < b));
}
// Escucha el tramo en segundo plano apenas se activan los subtítulos (solo con Whisper nativo y el modelo ya descargado),
// así al tocar «Cortar» casi todo está listo.
let wPre = null;
async function prefetchCaptions() {
  wPre = null;
  if (!WH || whBroken || !S.src || !S.src.uri || S.busy || !$('captions').checked || !S.hasAudio || S.src.kind !== 'video' && S.src.kind !== 'audio') return;
  const model = $('asrModel').value, lang = $('asrLang').value, st = await whStatus(model);
  if (!st || !st.native || !st.ready) return;
  const token = {}, src = S.src, c = wcOf(model, lang); wPre = token;
  const from = S.plan === 'all' ? S.start : 0, to = S.plan === 'all' ? S.end : (S.src.duration || 0);
  for (let t = from; t < to - 0.3; t += 45) {
    for (const [a, b] of wcGaps([t, Math.min(to, t + 45)], c.ivs)) {
      if (wPre !== token || S.src !== src || S.busy) return;
      const f = { a, b, p: whRange(a, b, model, lang, true, '') }; c.fl.push(f);
      try { wcAdd(c, a, b, await f.p); if (!S.busy && $('smart').checked) updatePlan(); } catch (e) { console.warn('prefetch', e); return; } finally { c.fl.splice(c.fl.indexOf(f), 1); }
    }
  }
}
let wPreT = 0;
function schedulePrefetch(ms = 1200) { clearTimeout(wPreT); wPreT = setTimeout(prefetchCaptions, ms); }
function waLink() { const d = (profile().phone || '').replace(/\D/g, ''); return d ? 'https://wa.me/' + d : ''; }
function stickersOpt() {
  if (!$('useStickers').checked) return {};
  const qr = $('stQr').checked ? waLink() : '';
  return { price: $('stPrice').value.trim(), countdown: $('stCount').value.trim(), badge: $('stBadge').value, qr, qrLabel: 'Escríbeme' };
}
function hookTexts(part, i, n) {
  const out = [], h = $('hook').value === 'custom' ? $('hookText').value.trim() : $('hook').value;
  if (h && i === 1) out.push({ s: 0, e: Math.min(2.2, part.dur), text: tr(h), style: 'tag', y: 0.15 });
  if ($('cont').checked && i < n) out.push({ s: Math.max(0, part.dur - 2.2), e: part.dur, text: tr(dest().cont), style: 'tag', y: 0.9 });
  return out;
}
function ctaText() { const p = profile(); return [p.cta || 'Escríbeme para hacer tu pedido', p.phone || ''].filter(Boolean).join('\n'); }
async function layersFor(part, i, n, words, W, H) {
  const p = profile();
  const ctaOn = $('useCta').checked && ($('ctaWhere').value === 'all' || i === n);
  return renderLayers({
    W, H, dur: part.dur,
    logo: $('useLogo').checked ? p.logo : null, logoPos: p.logoPos || 'tl', accent: p.accent || '#25d366',
    label: $('label').checked && n > 1 ? `${i}/${n}` : null,
    cues: words ? decorateCues(buildCues(words, part.segs), { emoji: $('capEmoji').checked }) : null,
    cta: ctaOn ? ctaText() : null, ctaSecs: 3,
    captionY: S.src.kind === 'audio' ? 0.78 : 0.72,
    capStyle: $('capStyle').value, capPos: $('capPos').value, capKeys: $('capKeys').checked,
    cover: i === 1 && $('coverOn').checked && COVER.img && S.src.kind === 'video' ? { img: COVER.img, until: 0.6 } : null,
    transMode: $('transMode').value, translations: S.translations || {},
    stickers: stickersOpt(),
    texts: hookTexts(part, i, n), watermark: !isPro(),
    free: $('useFree').checked && S.free.length ? S.free : null
  });
}
/** Trayectoria del encuadre en tiempo de la parte: [[t, x0..1 del centro]] */
function reframePath(part) {
  if (!S.vf) return null;
  const path = A.smoothPath(S.vf.times, S.vf.cx, S.vf.cuts);
  const out = []; let off = 0;
  for (const [a, b] of part.segs) {
    for (const [t, c] of path) if (t >= a - 0.4 && t <= b) out.push([Math.max(0, off + (t - a)), c]);
    off += b - a;
  }
  if (!out.length) out.push([0, 0.5]);
  return out;
}

// ---------------- armado de comandos ffmpeg ----------------
const AENC = ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'];
const venc = (cap = true) => { const b = BITRATE[S.quality]; return ['-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', b + 'k', '-maxrate', Math.round(b * 1.5) + 'k', '-bufsize', b * 2 + 'k', '-pix_fmt', 'yuv420p', ...(cap ? ['-fpsmax', '30'] : [])]; };
/** Posición de la parte que se está procesando: los fundidos largos solo van al inicio de la primera y al final de la última;
 *  entre partes seguidas solo una rampa de 12 ms (inaudible) para que no haya chasquido ni bajón al pasar de un estado al otro. */
const FP = { i: 0, n: 1, chain: false };
function fadeEnds() { const first = !FP.chain || FP.i === 0, last = !FP.chain || FP.i === FP.n - 1; return { fin: $('fade').checked && first, fout: $('fade').checked && last }; }
function fadeF(d) {
  if (d >= 9999) return '';
  const { fin, fout } = fadeEnds(), x = 0.012;
  return `afade=t=in:d=${fin ? 0.4 : x},afade=t=out:st=${Math.max(0, d - (fout ? 1 : x)).toFixed(3)}:d=${fout ? 1 : x},`;
}
// Volumen parejo en TODAS las partes: la ganancia se mide una sola vez para todo el tramo (no parte por parte),
// así no hay saltos de volumen al pasar de una parte a la siguiente.
let GAIN = { src: null, db: 0 };
function gainDb(target) { return Math.max(-12, Math.min(18, (GAIN.db || 0) + (target - -16))); }
function ENHf(target = -16) { return `aformat=sample_fmts=fltp:channel_layouts=stereo,highpass=f=70,arnndn=m=cb.rnnn:mix=0.9,volume=${gainDb(target).toFixed(2)}dB,alimiter=limit=0.85:attack=5:release=60:level=false,`; }
async function measureGain(inp, parts) {
  const a = Math.min(...parts.map(p => p.segs[0][0])), b = Math.max(...parts.map(p => p.segs[p.segs.length - 1][1]));
  const key = `${S.src.name}|${a.toFixed(1)}-${b.toFixed(1)}`;
  if (GAIN.src === key) return;
  setStatus('Midiendo el volumen para que todas las partes suenen igual…', null);
  const f = await getFF(); lastLog.length = 0;
  await f.exec(['-hide_banner', '-ss', String(a), '-t', String(b - a), '-i', inp.src, '-vn', '-ac', '1', '-ar', '16000', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-']);
  const m = [...lastLog.join('\n').matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  const I = m ? +m[1] : NaN;
  GAIN = { src: key, db: isFinite(I) && I > -70 ? -16 - I : 0 };
}
function audioGraph(d, srcLabel, musicIdx, enhance) {
  const pre = enhance ? ENHf() : '';
  const m = musicIdx != null, mix = m && $('musicMode').value === 'mix' && S.hasAudio;
  if (m && !mix) return [`[${musicIdx}:a]${fadeF(d)}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[aout]`, '[aout]'];
  if (mix) return [`${srcLabel}${pre}volume=0.3[ao];[${musicIdx}:a]volume=1[am];[ao][am]amix=inputs=2:duration=first:normalize=0,${fadeF(d)}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[aout]`, '[aout]'];
  if (!S.hasAudio || !srcLabel) return null;
  return [`${srcLabel}${pre}${fadeF(d)}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[aout]`, '[aout]'];
}
function musicOffsetAt(cum) {
  const off = Math.max(0, (parseT($('musicStart').value) || 0) + cum), md = S.music && S.music.duration;
  return md > 2 ? off % md : off;
}
async function writeLayerInput(layers) {
  if (!layers || !layers.length) return null;
  let txt = 'ffconcat version 1.0\n';
  for (let k = 0; k < layers.length; k++) { const n = `l${String(k).padStart(3, '0')}.png`; await ff.writeFile(n, layers[k].png); txt += `file '${n}'\nduration ${(layers[k].e - layers[k].s).toFixed(3)}\n`; }
  txt += `file 'l${String(layers.length - 1).padStart(3, '0')}.png'\n`;
  await ff.writeFile('layers.txt', new TextEncoder().encode(txt));
  return ['-f', 'concat', '-safe', '0', '-i', 'layers.txt'];
}
async function cleanLayers(layers) { for (let k = 0; k < (layers || []).length; k++) await ff.deleteFile(`l${String(k).padStart(3, '0')}.png`).catch(() => {}); }

async function ffVideoPart(inp, part, cum, layers, rf, W, H, out, onP) {
  const s0 = part.segs[0][0], s1 = part.segs[part.segs.length - 1][1], d = part.dur;
  const args = ['-ss', String(s0), '-t', String(s1 - s0), '-i', inp.src];
  let idx = 1, mIdx = null, lIdx = null;
  if (inp.music) { args.push('-stream_loop', '-1', '-ss', String(musicOffsetAt(cum)), '-t', String(d), '-i', inp.music); mIdx = idx++; }
  const lin = await writeLayerInput(layers); if (lin) { args.push(...lin); lIdx = idx++; }
  const fs = []; let v = '[0:v]', a = S.hasAudio ? '[0:a]' : null;
  if (part.segs.length > 1) {
    const k = part.segs.length;
    fs.push(`[0:v]split=${k}${part.segs.map((_, j) => `[vs${j}]`).join('')}`);
    if (a) fs.push(`[0:a]asplit=${k}${part.segs.map((_, j) => `[as${j}]`).join('')}`);
    part.segs.forEach(([x, y], j) => {
      fs.push(`[vs${j}]trim=${(x - s0).toFixed(3)}:${(y - s0).toFixed(3)},setpts=PTS-STARTPTS[vt${j}]`);
      if (a) fs.push(`[as${j}]atrim=${(x - s0).toFixed(3)}:${(y - s0).toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.008,afade=t=out:st=${Math.max(0, y - x - 0.008).toFixed(3)}:d=0.008[at${j}]`);
    });
    fs.push(`${part.segs.map((_, j) => `[vt${j}]` + (a ? `[at${j}]` : '')).join('')}concat=n=${k}:v=1:a=${a ? 1 : 0}[vc]${a ? '[ac]' : ''}`);
    v = '[vc]'; if (a) a = '[ac]';
  }
  const fr = $('frame').value, sw = S.src.w, sh = S.src.h;
  const portrait = sw && sh && sw / sh <= 9 / 16 + 0.02;
  if (fr === 'reframe' && rf && !portrait) {
    const cw = even(sh * 9 / 16), maxX = sw - cw, xOf = c => Math.round(Math.min(maxX, Math.max(0, c * sw - cw / 2)));
    const cmd = rf.map(([t, c]) => `${t.toFixed(2)} crop@rf x ${xOf(c)};`).join('\n');
    await ff.writeFile('rf.cmd', new TextEncoder().encode(cmd + '\n'));
    fs.push(`${v}sendcmd=f=rf.cmd,crop@rf=w=${cw}:h=ih:x=${xOf(rf[0][1])}:y=0,scale=${W}:${H},setsar=1[vpre]`);
  } else if (fr !== 'none') {
    fs.push(`${v}split[b][f]`, `[b]scale=180:320:force_original_aspect_ratio=increase,crop=180:320,boxblur=10:2,scale=${W}:${H},setsar=1[bg]`,
      `[f]scale=${W}:${H}:force_original_aspect_ratio=decrease,setsar=1[fg]`, '[bg][fg]overlay=(W-w)/2:(H-h)/2[vpre]');
  } else fs.push(`${v}scale=${W}:${H},setsar=1[vpre]`);
  const img = [$('stabilize').checked ? 'deshake' : '', $('enhanceImg').checked ? 'hqdn3d=1.5:1.5:6:6,eq=brightness=0.03:contrast=1.08:saturation=1.12,unsharp=5:5:0.5' : ''].filter(Boolean).join(',');
  fs.push(`[vpre]${img || 'null'}[v0]`);
  fs.push(lIdx != null ? `[v0][${lIdx}:v]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[vout]` : '[v0]format=yuv420p[vout]');
  const ag = audioGraph(d, a, mIdx, $('enhance').checked); if (ag) fs.push(ag[0]);
  args.push('-filter_complex', fs.join(';'), '-map', '[vout]', ...(ag ? ['-map', ag[1]] : []), ...venc(), ...AENC, '-t', String(d), '-movflags', '+faststart', out);
  try { await run(args, d, onP); } finally { await cleanLayers(layers); }
}
async function ffAudioPart(inp, part, layers, out, onP) {
  const viz = $('viz').checked, fr = viz ? 15 : 2, d = part.dur, a0 = part.segs[0][0];
  const args = ['-loop', '1', '-framerate', String(fr), '-i', 'bg.png', '-ss', String(a0), '-t', String(d), '-i', inp.src];
  const lin = await writeLayerInput(layers); const lIdx = lin ? 2 : null; if (lin) args.push(...lin);
  const fs = [`[1:a]${$('enhance').checked ? `volume=${gainDb(-14).toFixed(2)}dB,alimiter=limit=0.85:attack=5:release=60:level=false,` : ''}${fadeF(d)}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo${viz ? ',asplit[aout][as]' : '[aout]'}`];
  let v = '[0:v]';
  if (viz) {
    const y = S.cover ? 1040 : 520, h = S.cover ? 200 : 300;
    fs.push(`[as]showfreqs=s=640x${h}:mode=bar:ascale=sqrt:fscale=log:colors=0x25d366:win_size=1024:rate=15,colorkey=0x000000:0.15[wv]`, `[0:v][wv]overlay=40:${y}:shortest=1[v1]`);
    v = '[v1]';
  }
  if (lIdx != null) { fs.push(`${v}[${lIdx}:v]overlay=0:0:eof_action=repeat[v2]`); v = '[v2]'; }
  fs.push(`${v}format=yuv420p[vout]`);
  args.push('-filter_complex', fs.join(';'), '-map', '[vout]', '-map', '[aout]', ...venc(false), '-tune', 'stillimage', '-r', String(viz ? 15 : 10), ...AENC, '-t', String(d), '-shortest', '-movflags', '+faststart', out);
  try { await run(args, d, onP); } finally { await cleanLayers(layers); }
}
async function probeDur(path) { lastLog.length = 0; await ff.exec(['-hide_banner', '-i', path]); const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(lastLog.join('\n')); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : 0; }
/** Segunda pasada solo de audio (copia el video): mejora, canción y fundidos. */
async function postAudio(name, inp, cum, outName, onP) {
  const d = await probeDur(name);
  const args = ['-i', name]; let mIdx = null;
  if (inp.music) { args.push('-stream_loop', '-1', '-ss', String(musicOffsetAt(cum)), '-t', String(d), '-i', inp.music); mIdx = 1; }
  const ag = audioGraph(d, '[0:a]', mIdx, $('enhance').checked);
  args.push(...(ag ? ['-filter_complex', ag[0], '-map', '0:v', '-map', ag[1]] : ['-map', '0:v']), '-c:v', 'copy', ...AENC, '-t', String(d), '-movflags', '+faststart', outName);
  await run(args, d, onP);
}

// ---------------- guardar partes (historial) ----------------
const IDB = (() => {
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('estados', 1); r.onupgradeneeded = () => r.result.createObjectStore('parts'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('parts', mode); const r = fn(t.objectStore('parts')); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); };
  return { put: (k, v) => tx('readwrite', s => s.put(v, k)), get: k => tx('readonly', s => s.get(k)), del: k => tx('readwrite', s => s.delete(k)) };
})();
function blobToB64(b) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(b); }); }
async function writeNative(blob, dir, name) {
  const CH = 3 * 1024 * 1024; let path = null;
  for (let off = 0; off < blob.size || off === 0; off += CH) {
    path = (await WA.writeChunk({ dir, name, data: await blobToB64(blob.slice(off, off + CH)), append: off > 0 })).path;
    if (blob.size === 0) break;
  }
  return path;
}
async function saveBytes(job, i, bytes) {
  const name = `${job.base} - parte ${i}.mp4`, blob = new Blob([bytes], { type: 'video/mp4' });
  if (NATIVE) { const path = await writeNative(blob, job.id, `parte-${i}.mp4`); return { name, path, url: fileSrc(path) + '?v=' + Date.now() }; }
  try { await IDB.put(job.id + '/' + i, blob); } catch {}
  return { name, url: URL.createObjectURL(blob), file: new File([blob], name, { type: 'video/mp4' }) };
}
function saveHistory(job) {
  const h = store.get('historial', []).filter(j => j.id !== job.id);
  h.unshift({ id: job.id, base: job.base, date: job.date, limit: job.limit, dest: job.dest, parts: job.parts.map(p => ({ name: p.name, path: p.path || null })) });
  h.splice(12).forEach(deleteJobFiles);
  store.set('historial', h); renderHistory();
}
async function deleteJobFiles(j) {
  if (NATIVE) { try { await WA.deletePath({ dir: j.id }); } catch {} }
  else for (let i = 1; i <= j.parts.length; i++) { try { await IDB.del(j.id + '/' + i); } catch {} }
}
function renderHistory() {
  const h = store.get('historial', []);
  $('histCard').hidden = !h.length;
  $('hist').innerHTML = h.map(j => `<li><div class="t"><b>${esc(j.base)}</b><span class="muted">${j.parts.length} ${j.parts.length === 1 ? 'parte' : 'partes'} · ${j.limit} s · ${new Date(j.date).toLocaleString(LANG, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
    <button class="small" data-open="${esc(j.id)}" type="button">Ver</button><button class="small" data-del="${esc(j.id)}" type="button">Borrar</button></li>`).join('');
}
async function openJob(id) {
  const j = store.get('historial', []).find(x => x.id === id); if (!j) return false;
  const parts = [];
  for (let i = 0; i < j.parts.length; i++) {
    const p = j.parts[i];
    if (NATIVE) parts.push({ name: p.name, path: p.path, url: fileSrc(p.path), sent: !!p.sent });
    else { const b = await IDB.get(j.id + '/' + (i + 1)).catch(() => null); if (b) parts.push({ name: p.name, url: URL.createObjectURL(b), file: new File([b], p.name, { type: 'video/mp4' }), sent: !!p.sent }); }
  }
  if (!parts.length) return false;
  S.job = { ...j, parts }; renderResults(); return true;
}
$('hist').onclick = async e => {
  const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
  if (d) { const h = store.get('historial', []); const j = h.find(x => x.id === d.dataset.del); if (j) await deleteJobFiles(j); store.set('historial', h.filter(x => x.id !== d.dataset.del)); renderHistory(); }
  if (o && !(await openJob(o.dataset.open))) toast('Los archivos de este corte ya no están disponibles.');
};

// ---------------- procesar ----------------
$('go').onclick = () => runCut();
async function runCut() {
  if (S.busy) return false;
  S.busy = true; $('go').disabled = true; $('reset').disabled = true;
  let ok = false;
  const t0 = performance.now();
  bg.start(tr('Cortando tus estados'));
  try {
    if (S.analyzing) { setStatus('Terminando el análisis del audio…', null); await S.analyzing; }
    if ((S.plan === 'best' || S.plan === 'clip') && S.src.kind === 'video' && !S.vf) await videoFeatures();
    if (S.src.kind === 'video' && S.mode === 'fast' && !S.kf) { setStatus('Buscando los puntos de corte exactos…', null); await ensureKF(true); }
    if ($('frame').value === 'reframe' && S.src.kind === 'video') await videoFeatures();
    if (S.plan === 'quotes' && !(S.quoteParts && S.quoteKey === quoteKey())) await findQuotes();
    const parts = planParts(); if (!parts.length) throw new Error('no hay nada que cortar en el tramo elegido');
    if ($('useMusic').checked && !S.music) { $('useMusic').checked = false; updateUI(); }
    const base = S.src.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 40) || 'estado';
    const job = { id: 'j' + Date.now().toString(36), base, date: Date.now(), limit: S.limit, dest: S.dest, parts: [] };
    const n = parts.length, kind = S.src.kind, [W, H] = outDims();
    const cums = parts.map((_, i) => parts.slice(0, i).reduce((a, p) => a + p.dur, 0));
    FP.n = n; FP.i = 0; FP.chain = n > 1 && parts.every((p, i) => i === 0 || Math.abs(p.segs[0][0] - parts[i - 1].segs[parts[i - 1].segs.length - 1][1]) < 0.05);
    await getFF();
    let inp = await mountInputs();
    const dubOn = $('useDub').checked && NATIVE && S.hasAudio;
    if ($('enhance').checked && S.hasAudio) { try { await measureGain(inp, parts); } catch (e) { console.warn('ganancia', e); GAIN = { src: null, db: 0 }; } }
    const capOn = $('captions').checked && S.hasAudio;
    // subtítulos «en cadena»: mientras el procesador de video codifica una parte, Whisper escucha la siguiente
    const capPipe = capOn && !!WH && !whBroken && !!S.src.uri && kind === 'video' && S.mode !== 'fast' && $('transMode').value === 'none' && !dubOn && S.plan !== 'quotes' && n > 1 && !!(await whStatus($('asrModel').value) || {}).native;
    if (capPipe) await whEnsureModel($('asrModel').value);
    const words = capOn && !capPipe ? await ensureWords(parts, inp) : null;
    let wNext = capPipe ? ensureWords([parts[0]], inp, true) : null;
    const wordsFor = async i => {
      if (!capPipe) return words;
      let w;
      if (i === 0) setStatus(tr('Escuchando el audio para los subtítulos') + '…', null);
      try { w = await wNext; } catch { w = await ensureWords([parts[i]], inp); }
      wNext = i + 1 < n ? ensureWords([parts[i + 1]], inp, true) : null;
      if (wNext) wNext.catch(() => {});
      return w;
    };
    const dubWords = dubOn ? (words || await ensureWords(parts, inp)) : null;
    const dub = dubOn ? await prepareDub(parts, dubWords) : null;
    if ($('captions').checked && !S.hasAudio) toast('Este video no tiene audio: no se pueden crear subtítulos.');
    const tick = (i, t) => setBar((i + t) / n);
    let usedNative = 0;
    S.translations = {};
    if (words && $('transMode').value !== 'none') await translateCues(parts, words);
    const bgOn = kind === 'video' && $('bgMode').value !== 'none';
    const voice = $('useVoice').checked && NATIVE && $('voiceText').value.trim() ? await makeVoice($('voiceText').value.trim(), $('voiceSel').value, +$('voiceRate').value) : null;
    const needsFinish = i => bgOn || (voice && ($('voiceWhere').value === 'all' || i === 0)) || (dub && dub.parts[i].length);
    // paso final: fondo detrás de la persona y voz en off
    const finish = async (i, part, srcName, nativeP, deferredLayers) => {
      if (!needsFinish(i)) { job.parts.push(nativeP || await saveBytes(job, i + 1, await takeFile(srcName))); return; }
      let cur = srcName;
      if (nativeP) { cur = 'fin.mp4'; await ff.writeFile(cur, new Uint8Array(await (await fetch(fileSrc(nativeP.path) + '?r=' + Date.now())).arrayBuffer())); }
      if (bgOn) { setStatus(`Cambiando el fondo de la parte ${i + 1} de ${n}…`); await bgPass(cur, deferredLayers, W, H, 'bg.mp4', t => tick(i, t)); await ff.deleteFile(cur).catch(() => {}); cur = 'bg.mp4'; }
      if (voice && ($('voiceWhere').value === 'all' || i === 0)) { setStatus(`Agregando la voz a la parte ${i + 1}…`); await voicePass(cur, voice, 'vo.mp4'); await ff.deleteFile(cur).catch(() => {}); cur = 'vo.mp4'; }
      if (dub && dub.parts[i].length) { setStatus(tr('Doblando la parte # de #…').replace('#', i + 1).replace('#', n)); await dubPass(cur, dub.parts[i], part.dur, 'dub.mp4'); await ff.deleteFile(cur).catch(() => {}); cur = 'dub.mp4'; }
      job.parts.push(await saveBytes(job, i + 1, await takeFile(cur)));
    };

    if (kind === 'audio') {
      setStatus('Preparando la imagen…', 0);
      await ff.writeFile('bg.png', await makeBackground($('viz').checked));
      for (let i = 0; i < n; i++) {
        setStatus(`Creando parte ${i + 1} de ${n}…`);
        const layers = await layersFor(parts[i], i + 1, n, words, W, H);
        FP.i = i; await ffAudioPart(inp, parts[i], layers, 'o.mp4', t => tick(i, t));
        await finish(i, parts[i], 'o.mp4', null, null);
      }
    } else if (S.mode === 'fast') {
      const contiguous = parts.every((p, i) => p.segs.length === 1 && (i === 0 || Math.abs(p.segs[0][0] - parts[i - 1].segs[0][1]) < 0.01));
      const names = [];
      setStatus('Cortando sin recomprimir…', 0.02);
      if (contiguous) {
        const times = parts.slice(1).map(p => (p.segs[0][0] - S.start).toFixed(3)).join(',');
        const s0 = parts[0].segs[0][0], s1 = parts[n - 1].segs[0][1];
        await run(['-ss', String(s0), '-t', String(s1 - s0), '-i', inp.src, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-avoid_negative_ts', 'make_zero',
          ...(times ? ['-f', 'segment', '-segment_times', parts.slice(1).map(p => Math.max(0.001, p.segs[0][0] - s0 - 0.004).toFixed(3)).join(','), '-reset_timestamps', '1', 'p%03d.mp4'] : ['p000.mp4'])], s1 - s0, t => setBar(t * 0.5));
        names.push(...(await ff.listDir('/')).filter(x => /^p\d{3}\.mp4$/.test(x.name)).map(x => x.name).sort());
      } else {
        for (let i = 0; i < n; i++) {
          const [a, b] = parts[i].segs[0], nm = `p${String(i).padStart(3, '0')}.mp4`;
          await run(['-ss', String(a), '-t', String(b - a), '-i', inp.src, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-avoid_negative_ts', 'make_zero', nm], b - a, t => setBar((i + t) / n * 0.5));
          names.push(nm);
        }
      }
      const post = S.hasAudio || !!inp.music; // siempre: fundidos solo en los extremos y rampa anti-chasquido entre partes
      for (let i = 0; i < names.length; i++) {
        let name = names[i]; FP.i = i; FP.n = names.length;
        if (post) {
          setStatus(`Ajustando el audio de la parte ${i + 1} de ${names.length}…`);
          await postAudio(name, inp, cums[i] || 0, 'q.mp4', t => setBar(0.5 + (i + t) / names.length * 0.5));
          await ff.deleteFile(name); name = 'q.mp4';
        }
        await finish(i, parts[i], name, null, null);
      }
    } else {
      // «Mejorar audio» en el teléfono: el audio de todo el tramo se mejora UNA vez y el procesador del teléfono lo usa
      // como pista de sonido en cada parte (antes era un paso extra por parte, y el quitarruido arrancaba de cero en cada una)
      let enhTrack = null;
      if ($('enhance').checked && S.hasAudio && NATIVE && S.src.uri && kind === 'video' && !$('stabilize').checked && !bgOn && !($('useMusic').checked && S.music) && !dubOn && parts.every(p => p.segs.length === 1)) {
        try {
          const a = Math.min(...parts.map(p => p.segs[0][0])), b = Math.max(...parts.map(p => p.segs[0][1]));
          setStatus('Mejorando el audio de todo el video (una sola vez)…', null);
          await run(['-ss', String(a), '-t', String(b - a), '-i', inp.src, '-vn', '-af', ENHf().replace(/,$/, ''), '-ar', '44100', '-c:a', 'aac', '-b:a', '160k', 'enh.m4a'], b - a, t => setBar(t * 0.12));
          const path = await writeNative(new Blob([await takeFile('enh.m4a')]), job.id, 'audio-mejorado.m4a');
          enhTrack = { uri: path.startsWith('/') ? 'file://' + path : path, a, dur: b - a };
        } catch (e) { console.warn('audio mejorado de una vez', e); enhTrack = null; }
      }
      for (let i = 0; i < n; i++) {
        const part = parts[i]; FP.i = i;
        const allLayers = await layersFor(part, i + 1, n, await wordsFor(i), W, H);
        const layers = bgOn ? null : allLayers; // con cambio de fondo, las capas van encima al final
        const rf = $('frame').value === 'reframe' ? reframePath(part) : null;
        let done = false;
        if (NATIVE && S.src.uri) {
          try {
            setStatus(`Procesando parte ${i + 1} de ${n} con el procesador del teléfono…`);
            const p = await nativePart(job, part, i, n, cums[i], layers, rf, W, H, t => tick(i, t * ($('enhance').checked && !enhTrack ? 0.8 : 1)), enhTrack);
            if ($('enhance').checked && S.hasAudio && !enhTrack) {
              setStatus(`Mejorando el audio de la parte ${i + 1} de ${n}…`);
              const blob = await (await fetch(fileSrc(p.path) + '?r=' + Date.now())).blob();
              inp = await mountInputs([['nat', new File([blob], 'nat.mp4')]]);
              const keepMusic = inp.music; inp.music = null; // la canción ya va mezclada
              const enh = audioGraph(9999, '[0:a]', null, true);
              await run(['-i', inp.nat, '-filter_complex', enh[0], '-map', '0:v', '-map', enh[1], '-c:v', 'copy', ...AENC, '-movflags', '+faststart', 'e.mp4'], part.dur, t => tick(i, 0.8 + t * 0.2));
              inp.music = keepMusic;
              p.path = await writeNative(new Blob([await takeFile('e.mp4')]), job.id, `parte-${i + 1}.mp4`); p.url = fileSrc(p.path) + '?v=' + Date.now();
            }
            usedNative++; done = true;
            await finish(i, part, null, p, allLayers);
          } catch (e) { console.warn('native failed', e); setStatus('El procesador del teléfono no pudo con esta parte; uso el modo alternativo…'); }
        }
        if (!done) {
          setStatus(`Procesando parte ${i + 1} de ${n}…`);
          await ffVideoPart(inp, part, cums[i], layers, rf, W, H, 'o.mp4', t => tick(i, t));
          await finish(i, part, 'o.mp4', null, allLayers);
        }
      }
    }
    const secs = Math.round((performance.now() - t0) / 1000);
    setStatus(`Listo: ${job.parts.length} ${job.parts.length === 1 ? 'parte' : 'partes'} en ${secs} s${usedNative ? ' (procesador del teléfono)' : ''}.`, 1);
    S.job = job; saveHistory(job); renderResults(); ok = true;
    if (!BATCH.running) bg.done(tr('¡Tus estados están listos!'), job.base);
  } catch (err) {
    console.error(err);
    setStatus('No se pudo procesar: ' + (err.message || err) + '. Prueba con un tramo más corto o menos opciones.', 0);
  }
  if (!BATCH.running) bg.stop();
  if (WH) WH.release().catch(() => {});
  S.busy = false; $('go').disabled = false; $('reset').disabled = false;
  return ok;
}

// ---------------- procesador del teléfono (Android) ----------------
async function nativePart(job, part, i, n, cum, layers, rf, W, H, onP, enhTrack) {
  const sub = await WA.addListener('progress', r => { if (r.index === i + 1) onP(r.progress); });
  try {
    const sw = S.src.w, sh = S.src.h, portrait = sw && sh && sw / sh <= 9 / 16 + 0.02;
    const fr = $('frame').value;
    if ($('stabilize').checked) throw new Error('estabilizar se hace con el modo alternativo');
    let reframe = null;
    if (fr === 'reframe' && rf && !portrait) {
      const half = (sh * 9 / 16) / sw; // mitad del ancho de recorte en coordenadas -1..1
      reframe = rf.map(([t, c]) => [Math.round(t * 1000), Math.max(-(1 - half), Math.min(1 - half, 2 * c - 1))]);
    }
    const ls = [];
    for (const l of layers || []) ls.push({ s: Math.round(l.s * 1000), e: Math.round(l.e * 1000), png: await blobToB64(new Blob([l.png])) });
    const r = await WA.transcode({
      input: S.src.uri, dir: job.id, name: `parte-${i + 1}.mp4`, index: i + 1,
      segs: part.segs.map(([a, b]) => [Math.round(a * 1000), Math.round(b * 1000)]),
      width: sw, height: sh, outW: W, outH: H, frame: reframe ? 'reframe' : (fr === 'none' ? 'none' : 'blur'), reframe,
      layers: ls, fade: $('fade').checked, fadeIn: fadeEnds().fin, fadeOut: fadeEnds().fout, hasAudio: S.hasAudio, bitrate: BITRATE[S.quality] * 1000, enhanceImage: $('enhanceImg').checked,
      music: enhTrack ? { uri: enhTrack.uri, startMs: Math.round((part.segs[0][0] - enhTrack.a) * 1000), durationMs: Math.round(enhTrack.dur * 1000), mix: false } : $('useMusic').checked && S.music && S.music.uri ? { uri: S.music.uri, startMs: Math.round(musicOffsetAt(cum) * 1000), durationMs: Math.round((S.music.duration || 0) * 1000), mix: $('musicMode').value === 'mix' } : null
    });
    return { name: `${job.base} - parte ${i + 1}.mp4`, path: r.path, url: fileSrc(r.path) + '?v=' + Date.now() };
  } finally { if (sub && sub.remove) sub.remove(); }
}

// ---------------- estado de productos ----------------
let prods = []; let prodMusic = null, prodMusicStart = 0;
$('openProducts').onclick = () => { $('products').hidden = false; $('pick').hidden = true; $('products').scrollIntoView({ behavior: 'smooth' }); };
$('prodClose').onclick = () => { $('products').hidden = true; $('pick').hidden = !!S.src && !$('setup').hidden; if (!S.src || $('setup').hidden) $('pick').hidden = false; };
$('addProd').onclick = async () => {
  let files = null;
  if (NATIVE) { const o = await pickOne('image'); if (o) files = [o.file || await ensureFile(o)]; }
  else files = await webPick('prodFiles');
  if (!files) return;
  files.forEach(f => { const free = prods.find(p => !p.photo); if (free) { free.photo = f; free.url = URL.createObjectURL(f); } else prods.push({ photo: f, url: URL.createObjectURL(f), name: '', price: '' }); });
  renderProds();
};
function renderProds() {
  $('prodList').innerHTML = prods.map((p, i) => `<div class="prod">${p.url ? `<img src="${p.url}" alt="">` : `<button type="button" class="small noimg" data-ph="${i}">+ ${tr('Elegir foto')}</button>`}<div class="f"><input data-i="${i}" data-k="name" placeholder="Nombre del producto" value="${esc(p.name)}"><input data-i="${i}" data-k="price" placeholder="Precio, ej. $45.000" value="${esc(p.price)}"></div><button type="button" class="small" data-rm="${i}" aria-label="Quitar">✕</button></div>`).join('') || '<p class="muted">Todavía no hay productos.</p>';
}
$('prodList').oninput = e => { const t = e.target; if (t.dataset.k) prods[+t.dataset.i][t.dataset.k] = t.value; };
$('prodList').onclick = e => { if (e.target.closest('[data-ph]')) { $('addProd').click(); return; } const b = e.target.closest('[data-rm]'); if (b) { prods.splice(+b.dataset.rm, 1); renderProds(); } };
$('prodMusicOn').onchange = () => { $('prodMusicBox').hidden = !$('prodMusicOn').checked; };
$('prodPickMusic').onclick = async () => { const m = await pickOne('audio'); if (!m) return; prodMusic = m; prodMusicStart = 0; $('prodMusicName').textContent = m.name; $('prodMusicAt').textContent = ''; };
$('prodMusicChorus').onclick = async () => {
  if (!prodMusic) { toast('Primero elige la canción.', 'prodStatus'); return; }
  const f = await getFF(); if (mounted) { try { await f.unmount('/in'); } catch {} mounted = false; }
  const file = new File([await ensureFile(prodMusic)], 'pm' + extOf(prodMusic.name));
  await f.createDir('/in').catch(() => {}); await f.mount('WORKERFS', { files: [file] }, '/in'); mounted = true;
  const pcm = await readPCM('/in/' + file.name, 11025);
  const r = pcm && A.findChorus(A.chromagram(pcm, 11025), 20);
  if (r) { prodMusicStart = r.start; $('prodMusicAt').textContent = `Empieza en ${fmt(r.start)}`; }
};
renderProds();
$('prodGo').onclick = async () => {
  if (!prods.length || prods.some(p => !p.photo)) { $('prodProg').hidden = false; $('prodStatus').textContent = 'Agrega al menos una foto.'; if (prods.length) toast(tr('Elegir foto') + ': ' + prods.filter(p => !p.photo).map(p => p.name).join(', '), 'prodStatus'); return; }
  if (S.busy) return; S.busy = true; $('prodGo').disabled = true;
  const pst = (t, r) => { $('prodProg').hidden = false; $('prodStatus').textContent = t; if (r != null) $('prodBar').style.width = (r * 100).toFixed(1) + '%'; };
  try {
    const f = await getFF(); const p = profile();
    if ($('prodEnhance').checked) for (let i = 0; i < prods.length; i++) {
      const pr = prods[i]; if (!pr.photo || pr.enhanced) continue;
      pst(tr('Mejorando la foto # de # con IA…').replace('#', i + 1).replace('#', prods.length), 0.02);
      try { const nf = await AI.enhancePhoto(pr.photo, { native: NATIVE ? f2 => nativeUpscale(f2, q => pst(tr('Mejorando la foto # de # con IA…').replace('#', i + 1).replace('#', prods.length) + ` ${Math.round(q * 100)}%`, 0.02)) : null }); if (nf !== pr.photo) { pr.photo = nf; pr.url = URL.createObjectURL(nf); } pr.enhanced = true; } catch (e) { console.warn(e); }
    }
    const secs = +$('prodSecs').value, limit = +$('prodLimit').value, withContact = $('prodContact').checked;
    const groups = $('prodEach').checked ? prods.map((_, i) => withContact && secs + 3 <= limit ? [i, 'contact'] : [i]) : groupSlides(prods.length, secs, limit, withContact);
    bg.start(tr('Creando tus estados de productos'));
    const job = { id: 'j' + Date.now().toString(36), base: (p.name || 'Productos').slice(0, 40), date: Date.now(), limit, parts: [] };
    let musicPath = null;
    if ($('prodMusicOn').checked && prodMusic) {
      if (mounted) { try { await f.unmount('/in'); } catch {} mounted = false; }
      const mf = new File([await ensureFile(prodMusic)], 'pm' + extOf(prodMusic.name));
      await f.createDir('/in').catch(() => {}); await f.mount('WORKERFS', { files: [mf] }, '/in'); mounted = true; musicPath = '/in/' + mf.name;
    }
    if ($('prodCutout').checked && NATIVE) {
      for (let k = 0; k < prods.length; k++) {
        if (prods[k].cutout !== undefined) continue;
        pst(`Recortando el fondo de la foto ${k + 1} de ${prods.length}…`, k / prods.length * 0.3);
        try { const path = await writeNative(prods[k].photo, '', `prod-${k}${extOf(prods[k].photo.name || 'x.jpg')}`); const r = await WA.removeBackground({ path }); prods[k].cutout = await (await fetch(fileSrc(r.path) + '?r=' + Date.now())).blob(); }
        catch (e) { prods[k].cutout = null; console.warn(e); }
      }
    }
    const narr = $('prodNarrate').checked && NATIVE;
    let cum = 0;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi]; pst(`Creando parte ${gi + 1} de ${groups.length}…`, gi / groups.length);
      const durs = g.map(x => x === 'contact' ? 3 : secs), total = durs.reduce((a, b) => a + b, 0), XF = 0.4;
      const args = [], fs = [];
      for (let k = 0; k < g.length; k++) {
        const item = g[k] === 'contact' ? null : { ...prods[g[k]], cutout: $('prodCutout').checked ? prods[g[k]].cutout : null };
        const png = g[k] === 'contact' ? await contactSlide(p, !isPro()) : await productSlide(item, p, !isPro());
        await ff.writeFile(`s${k}.png`, png);
        const d = durs[k] + (k < g.length - 1 ? XF : 0);
        args.push('-loop', '1', '-framerate', '25', '-t', String(d), '-i', `s${k}.png`);
        fs.push(`[${k}:v]scale=w='trunc(720*(1+0.07*t/${d.toFixed(2)})/2)*2':h=-2:eval=frame,crop=720:1280,setsar=1,format=yuv420p,fps=25[z${k}]`);
      }
      let last = '[z0]', off = 0;
      for (let k = 1; k < g.length; k++) { off += durs[k - 1]; fs.push(`${last}[z${k}]xfade=transition=fade:duration=${XF}:offset=${off.toFixed(2)}[x${k}]`); last = `[x${k}]`; }
      fs.push(`${last}null[vout]`);
      let amap = [];
      const F = 'aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo';
      const voices = [];
      if (narr) {
        let at = 0;
        for (let k = 0; k < g.length; k++) {
          const it = g[k] === 'contact' ? null : prods[g[k]];
          const text = it ? [it.name, it.price].filter(Boolean).join('. ') : [p.name, p.cta || 'Escríbeme para hacer tu pedido'].filter(Boolean).join('. ');
          if (text) { const v = await makeVoice(text, '', 1); const nm = `vz${k}.wav`; await ff.writeFile(nm, await ff.readFile('voz.wav')); voices.push({ nm, at: at + 0.3, dur: v.dur }); }
          at += durs[k];
        }
      }
      let ai = g.length; const mix = [];
      if (musicPath) {
        args.push('-stream_loop', '-1', '-ss', String(prodMusicStart + cum), '-t', String(total), '-i', musicPath);
        const duck = voices.length ? `,volume='if(${voices.map(v => `between(t,${v.at.toFixed(2)},${(v.at + v.dur).toFixed(2)})`).join('+')},0.28,1)':eval=frame` : '';
        fs.push(`[${ai++}:a]${F}${duck},afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[mb]`); mix.push('[mb]');
      }
      for (const v of voices) { args.push('-i', v.nm); fs.push(`[${ai}:a]${F},adelay=${Math.round(v.at * 1000)}|${Math.round(v.at * 1000)},apad[va${ai}]`); mix.push(`[va${ai}]`); ai++; }
      if (mix.length) {
        fs.push(mix.length > 1 ? `${mix.join('')}amix=inputs=${mix.length}:duration=longest:normalize=0,${F}[aout]` : `${mix[0]}anull[aout]`);
        amap = ['-map', '[aout]', ...AENC];
      }
      lastLog.length = 0; progressFn = t => pst(`Creando parte ${gi + 1} de ${groups.length}…`, (gi + Math.min(1, t / total)) / groups.length);
      const code = await ff.exec([...args, '-filter_complex', fs.join(';'), '-map', '[vout]', ...amap, '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', BITRATE.wa + 'k', '-pix_fmt', 'yuv420p', '-t', String(total), '-movflags', '+faststart', 'prod.mp4']);
      progressFn = null;
      for (let k = 0; k < g.length; k++) await ff.deleteFile(`s${k}.png`).catch(() => {});
      if (code !== 0) throw new Error(lastLog.filter(l => /error|invalid/i.test(l)).slice(-1)[0] || 'ffmpeg ' + code);
      job.parts.push(await saveBytes(job, gi + 1, await takeFile('prod.mp4')));
      cum += total;
    }
    pst(`Listo: ${job.parts.length} ${job.parts.length === 1 ? 'parte' : 'partes'}.`, 1);
    S.job = job; saveHistory(job); renderResults();
    if ($('prodAgenda').checked && NATIVE) await scheduleJobInAgenda(job, $('prodAgTime').value || '18:00');
    bg.done(tr('¡Tus estados de productos están listos!'), job.base);
  } catch (e) { console.error(e); pst('No se pudo crear el video: ' + e.message, 0); }
  bg.stop();
  S.busy = false; $('prodGo').disabled = false;
};

// ---------------- mi negocio ----------------
function openProfile() {
  const p = profile();
  $('pfName').value = p.name || ''; $('pfPhone').value = p.phone || ''; $('pfCta').value = p.cta || '';
  $('pfPos').value = p.logoPos || 'tl'; $('pfAccent').value = p.accent || '#25d366';
  $('logoPrev').hidden = !p.logo; $('delLogo').hidden = !p.logo; if (p.logo) $('logoPrev').src = p.logo;
  $('profile').hidden = false; $('profile').scrollIntoView({ behavior: 'smooth' });
}
$('openProfile').onclick = openProfile;
let pendingLogo;
$('pickLogo').onclick = async () => {
  const o = await pickOne('image'); if (!o) return;
  const img = await createImageBitmap(o.file || await ensureFile(o));
  const k = Math.min(1, 400 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  pendingLogo = c.toDataURL('image/png'); $('logoPrev').src = pendingLogo; $('logoPrev').hidden = false; $('delLogo').hidden = false;
};
$('delLogo').onclick = () => { pendingLogo = null; $('logoPrev').hidden = true; $('delLogo').hidden = true; };
$('pfSave').onclick = () => {
  const p = profile();
  const logo = pendingLogo === undefined ? p.logo : pendingLogo;
  store.set('perfil', { name: $('pfName').value.trim(), phone: $('pfPhone').value.trim(), cta: $('pfCta').value.trim(), logoPos: $('pfPos').value, accent: $('pfAccent').value, logo: logo || null });
  pendingLogo = undefined; $('profile').hidden = true; updateUI(); toast('Datos del negocio guardados.');
};
$('pfClose').onclick = () => { pendingLogo = undefined; $('profile').hidden = true; };

// ---------------- resultados y publicación ----------------
function renderResults() {
  const job = S.job, limit = job.limit;
  $('results').hidden = false;
  $('resTitle').textContent = job.base;
  $('resHelp').innerHTML = NATIVE
    ? 'Mira cada parte. <b>Publicar todas en orden</b> te lleva a WhatsApp una parte tras otra; también puedes programar recordatorios.'
    : 'Mira cada parte. Toca <b>Compartir</b> y elige <b>WhatsApp → Mi estado</b>, o usa <b>Publicar todas en orden</b>.';
  $('parts').innerHTML = job.parts.map((o, i) => `
    <div class="part${o.sent ? ' sent' : ''}" id="part${i}">
      <video src="${esc(o.url)}#t=0.1" controls playsinline preload="metadata" data-i="${i}"></video>
      <div class="info"><b>Parte ${i + 1}</b><span class="tag" id="d${i}">…</span></div>
      <div class="acts">${NATIVE
        ? `<button class="primary" data-status="${i}" type="button">${esc(tr(jobDest().post))}</button><button data-save="${i}" type="button">Guardar</button>`
        : `<button class="primary" data-share="${i}" type="button">Compartir</button><a href="${esc(o.url)}" download="${esc(o.name)}">Guardar</a>`}</div>
    </div>`).join('');
  $('parts').querySelectorAll('video').forEach(v => v.addEventListener('loadedmetadata', () => {
    const i = +v.dataset.i, d = v.duration, t = $('d' + i), over = d > limit + 0.3;
    t.textContent = fmt(Math.round(d)) + (over ? ' · excede' : ''); t.classList.toggle('warn', over);
  }));
  $('queueBtn').hidden = $('shareAll').hidden = job.parts.length < 2;
  $('results').scrollIntoView({ behavior: 'smooth' });
}
async function publishOne(i) {
  const o = S.job.parts[i];
  if (NATIVE) { const d = jobDest(); if (d.pkg) await WA.shareFiles({ paths: [o.path], pkg: d.pkg }); else await WA.shareToStatus({ path: o.path, app: waApp }); }
  else {
    const files = [o.file];
    if (!(navigator.canShare && navigator.canShare({ files }))) throw new Error('Este navegador no permite compartir archivos: usa «Guardar» y súbelo desde WhatsApp.');
    await navigator.share({ files });
  }
  const el = $('part' + i); if (el) el.classList.add('sent');
  o.sent = true; PUB.last = i; PUB.away = NATIVE; PUB.t = Date.now(); markSent(i);
}
$('parts').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.share != null || b.dataset.status != null) { await publishOne(+(b.dataset.share ?? b.dataset.status)); b.textContent = NATIVE ? tr('Abierto en #').replace('#', jobDest().name) + ' ✓' : tr('Compartido ✓'); }
    if (b.dataset.save != null) { const o = S.job.parts[+b.dataset.save]; await WA.saveToGallery({ path: o.path, name: o.name }); b.textContent = 'Guardado ✓'; b.disabled = true; }
  } catch (err) { if (err.name !== 'AbortError') toast(err.message || 'No se pudo completar'); }
};
$('shareAll').onclick = async () => {
  try { if (NATIVE) await WA.shareFiles({ paths: S.job.parts.map(o => o.path), app: waApp, ...(jobDest().pkg ? { pkg: jobDest().pkg } : {}) }); else await navigator.share({ files: S.job.parts.map(o => o.file) }); }
  catch (err) { if (err.name !== 'AbortError') toast(err.message || 'No se pudo compartir'); }
};

// cola: publicar todas en orden + recordatorios
let qi = 0;
function openSheet() {
  const n = S.job.parts.length;
  $('sheetTitle').textContent = qi < n ? `Parte ${qi + 1} de ${n}` : '¡Listo! Publicaste todas las partes';
  $('sheetDots').innerHTML = S.job.parts.map((_, i) => `<i class="${i < qi ? 'done' : ''}"></i>`).join('');
  $('sheetGo').hidden = qi >= n;
  $('sheetGo').textContent = `Publicar parte ${qi + 1}`;
  $('sheetStop').textContent = qi >= n ? 'Cerrar' : 'Terminar';
  $('schedRow').hidden = !NATIVE || qi >= n;
  const v = $('sheetVid'); if (qi < n) { v.src = S.job.parts[qi].url + '#t=0.1'; v.hidden = false; } else v.hidden = true;
  $('sheet').classList.add('open');
}
$('queueBtn').onclick = () => { qi = 0; $('schedMsg').textContent = ''; openSheet(); };
$('sheetStop').onclick = () => $('sheet').classList.remove('open');
$('sheetGo').onclick = async () => {
  $('sheetGo').disabled = true;
  try { await publishOne(qi); qi++; } catch (err) { if (err.name !== 'AbortError') toast(err.message || 'No se pudo publicar', 'schedMsg'); }
  $('sheetGo').disabled = false; openSheet();
};
$('schedBtn').onclick = async () => {
  try {
    const perm = await LN.requestPermissions();
    if (perm.display !== 'granted') { $('schedMsg').textContent = 'Activa las notificaciones de la app para usar recordatorios.'; return; }
    const every = +$('schedEvery').value, n = S.job.parts.length, now = Date.now(), list = [];
    let base = now + every * 60000;
    if ($('schedAt').value) { const [hh, mm] = $('schedAt').value.split(':').map(Number), d = new Date(); d.setHours(hh, mm, 0, 0); if (d.getTime() < now + 30000) d.setDate(d.getDate() + 1); base = d.getTime(); }
    for (let k = qi, j = 1; k < n; k++, j++) list.push({
      id: Math.floor(Math.random() * 1e9), title: 'Hora de publicar tu estado', body: `${S.job.base}: parte ${k + 1} de ${n}`,
      schedule: { at: new Date(base + (j - 1) * every * 60000), allowWhileIdle: true }, extra: { job: S.job.id, index: k }
    });
    await LN.schedule({ notifications: list });
    const hhmm = new Date(base).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    $('schedMsg').textContent = `${tr('Listo: te avisaré desde las')} ${hhmm}${list.length > 1 ? ', ' + $('schedEvery').selectedOptions[0].text : ''} (${list.length} ${tr(list.length === 1 ? 'parte' : 'partes')}).`;
  } catch (e) { $('schedMsg').textContent = 'No se pudieron programar: ' + e.message; }
};

// ---------------- arranque ----------------
renderHistory(); updateUI();
if (NATIVE) {
  $('dropHint').textContent = 'También puedes compartir un video desde tu galería hacia esta app';
  WA.info().then(r => {
    if (r.whatsapp && r.business) {
      const d = document.createElement('div'); d.className = 'grp';
      d.innerHTML = '<h3>PUBLICAR CON</h3><select id="waApp" style="margin-top:6px"><option value="">WhatsApp</option><option value="business">WhatsApp Business</option></select>';
      document.getElementById('qualGrp').appendChild(d);
      $('waApp').value = waApp; $('waApp').onchange = e => { waApp = e.target.value; store.set('waApp', waApp); };
    } else if (!r.whatsapp && r.business) waApp = 'business';
  }).catch(() => {});
  let lastShared = '';
  const openShared = r => {
    if (r && r.action) { runShortcut(r.action); return; }
    if (r && r.url) { openDownloader(r.url); return; }
    if (!r || !r.path || r.path + r.name === lastShared) return; lastShared = r.path + r.name;
    loadSource({ uri: 'file://' + r.path, name: r.name || 'compartido', mime: r.mime });
  };
  WA.addListener('sharedFile', r => { WA.getSharedFile(); openShared(r); });
  WA.getSharedFile().then(openShared).catch(() => {});
  LN.addListener('localNotificationActionPerformed', async a => {
    const x = a.notification && a.notification.extra; if (!x) return;
    if (await openJob(x.job)) { qi = x.index; openSheet(); }
  });
} else if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------------- ver y descargar estados de contactos (Android) ----------------
const ST = { app: store.get('stApp', ''), items: [], filter: 'all', saved: new Set(store.get('stSaved', [])), idx: 0 };
const stMsg = t => toast(t, 'stMsg');
async function openStatuses() {
  for (const id of ['pick', 'setup', 'products', 'profile', 'results', 'statsCard', 'creator', 'agenda', 'downloader']) $(id).hidden = true;
  $('statuses').hidden = false; window.scrollTo(0, 0);
  try {
    const a = await WA.statusAccess();
    const both = a.hasWhatsapp && a.hasBusiness;
    $('stAppBox').hidden = !both;
    if (!both) ST.app = a.hasBusiness && !a.hasWhatsapp ? 'business' : '';
    paintStApp();
    const ok = ST.app === 'business' ? a.business : a.whatsapp;
    $('stNeed').hidden = ok; $('stBody').hidden = !ok;
    if (ok) await loadStatuses();
  } catch (e) { stMsg('No se pudo abrir: ' + e.message); }
}
function paintStApp() { $('stAppBox').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === ST.app)); }
$('stAppBox').onclick = e => { const b = e.target.closest('button'); if (!b) return; ST.app = b.dataset.v; store.set('stApp', ST.app); openStatuses(); };
$('openStatuses').onclick = openStatuses;
$('stClose').onclick = () => { $('statuses').hidden = true; goHome(); };
$('stGrant').onclick = async () => {
  try { await WA.requestStatusAccess({ app: ST.app }); openStatuses(); }
  catch (e) { if (!/cancel/i.test(e.message || '')) stMsg(e.message); }
};
async function loadStatuses() {
  $('stGrid').innerHTML = '<p class="muted">Cargando estados…</p>'; $('stCount').textContent = '';
  try {
    const r = await WA.listStatuses({ app: ST.app });
    ST.items = r.items || []; renderStatuses();
    if ($('stAuto').checked) autoSave();
  } catch (e) {
    if (e.message === 'noaccess') { $('stNeed').hidden = false; $('stBody').hidden = true; }
    else $('stGrid').innerHTML = `<p class="muted">${esc(e.message)}</p>`;
  }
}
const stShownBase = () => ST.items.filter(x => ST.filter === 'all' || x.mime.startsWith(ST.filter));
const stShown = () => { const t0 = new Date(); t0.setHours(0, 0, 0, 0); const y0 = t0.getTime() - 864e5; return stShownBase().filter(x => !ST.when || ST.when === 'all' || (ST.when === 'today' ? x.modified >= t0.getTime() : x.modified >= y0 && x.modified < t0.getTime())); };
function renderStatuses() {
  const list = stShown();
  $('stCount').textContent = `${list.length} ${list.length === 1 ? 'estado' : 'estados'}`;
  $('stGrid').innerHTML = list.length ? list.map((x, i) => `<button type="button" class="st" data-i="${i}" aria-label="${x.mime.startsWith('video') ? 'Video' : 'Foto'} ${i + 1}">
      ${x.thumb ? `<img src="data:image/jpeg;base64,${x.thumb}" alt="">` : '<span class="ph">Sin vista previa</span>'}
      ${x.mime.startsWith('video') ? `<span class="d">▶ ${fmt(x.duration || 0)}</span>` : ''}
      ${ST.saved.has(x.name) ? '<span class="ok">✓</span>' : ''}</button>`).join('')
    : '<p class="muted">No hay estados todavía. Abre WhatsApp, mira los estados de tus contactos y vuelve aquí.</p>';
}
$('stFilter').onclick = e => { const b = e.target.closest('button'); if (!b) return; ST.filter = b.dataset.v; $('stFilter').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderStatuses(); };
$('stRefresh').onclick = loadStatuses;
$('stGrid').onclick = e => { const b = e.target.closest('.st'); if (b) openViewer(+b.dataset.i); };
async function saveStatus(x) {
  await WA.saveToGallery({ uri: x.uri, name: x.name, mime: x.mime, folder: 'Estados guardados' });
  ST.saved.add(x.name); store.set('stSaved', [...ST.saved].slice(-500));
}
$('stSaveAll').onclick = async () => {
  const list = stShown().filter(x => !ST.saved.has(x.name));
  if (!list.length) { stMsg('Ya guardaste todos los que se muestran.'); return; }
  $('stSaveAll').disabled = true; let n = 0;
  for (const x of list) { try { await saveStatus(x); n++; stMsg(`Guardando… ${n} de ${list.length}`); } catch (e) { stMsg(e.message); break; } }
  $('stSaveAll').disabled = false; renderStatuses();
  if (n) stMsg(`Listo: ${n} guardados en tu galería (carpeta «Estados guardados»).`);
};
// visor a pantalla completa
async function openViewer(i) {
  const list = stShown(); if (!list[i]) return;
  ST.idx = i; const x = list[i];
  $('viewer').hidden = false; $('vMedia').innerHTML = '<p class="muted">Abriendo…</p>';
  $('vPrev').hidden = i === 0; $('vNext').hidden = i >= list.length - 1;
  $('vUse').hidden = !x.mime.startsWith('video');
  $('vSave').textContent = ST.saved.has(x.name) ? 'Guardado ✓' : 'Guardar';
  try {
    const r = await WA.cacheMedia({ uri: x.uri, name: x.name });
    if (ST.idx !== i) return;
    x.path = r.path;
    const url = fileSrc(r.path);
    $('vMedia').innerHTML = x.mime.startsWith('video') ? `<video src="${esc(url)}" controls autoplay playsinline></video>` : `<img src="${esc(url)}" alt="">`;
  } catch (e) { $('vMedia').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}
const curSt = () => stShown()[ST.idx];
$('vPrev').onclick = () => openViewer(ST.idx - 1);
$('vNext').onclick = () => openViewer(ST.idx + 1);
$('vClose').onclick = () => { $('viewer').hidden = true; $('vMedia').innerHTML = ''; renderStatuses(); };
$('vSave').onclick = async () => { const x = curSt(); try { await saveStatus(x); $('vSave').textContent = 'Guardado ✓'; } catch (e) { stMsg(e.message); } };
$('vShare').onclick = async () => { const x = curSt(); if (!x.path) return; try { await WA.shareFiles({ paths: [x.path], mime: x.mime, chooser: true }); } catch (e) { stMsg(e.message); } };
$('vUse').onclick = () => {
  const x = curSt(); if (!x.path) return;
  $('viewer').hidden = true; $('vMedia').innerHTML = ''; $('statuses').hidden = true;
  loadSource({ uri: 'file://' + x.path, name: x.name, mime: x.mime });
};
let touchX = null;
$('vMedia').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
$('vMedia').addEventListener('touchend', e => {
  if (touchX == null) return; const dx = e.changedTouches[0].clientX - touchX; touchX = null;
  if (Math.abs(dx) > 60) openViewer(ST.idx + (dx < 0 ? 1 : -1));
});
if (NATIVE) $('openStatuses').hidden = false;

// ======================= Versión 4: funciones nuevas =======================
const LANG2 = { spanish: 'es', english: 'en', portuguese: 'pt', auto: 'es' };

// ---------- traducción de subtítulos ----------
async function translateCues(parts, words) {
  const texts = [...new Set(parts.flatMap(p => buildCues(words, p.segs).map(c => c.words.map(w => w.w).join(' '))))];
  if (!texts.length) return;
  if (!NATIVE) { toast('La traducción funciona en la app de Android.'); return; }
  setStatus('Traduciendo los subtítulos (la primera vez descarga el idioma)…', null);
  try {
    const r = await WA.translate({ texts, from: LANG2[$('asrLang').value] || 'es', to: $('transTo').value });
    S.translations = Object.fromEntries(texts.map((t, i) => [t, r.texts[i]]));
  } catch (e) { toast('No se pudo traducir: ' + e.message); }
}

// ---------- voz en off ----------
const voiceCache = new Map();
async function makeVoice(text, voice, rate) {
  const key = [text, voice, rate].join('|');
  if (!voiceCache.has(key)) {
    setStatus('Creando la voz en off…', null);
    if (String(voice || '').startsWith('gem:')) {
      try {
        const r = await AI.geminiSpeak(gemKey(), text, voice.slice(4));
        voiceCache.set(key, { bytes: r.wav, url: URL.createObjectURL(new Blob([r.wav], { type: 'audio/wav' })) });
      } catch (e) {
        if (e.code === 429 || e.code === 401 || e.code === 403) { toast(tr('Gemini: # Uso una voz natural del teléfono.').replace('#', e.message + '.')); return makeVoice(text, 'nat:' + (AI.NAT_VOICES[LANG] || AI.NAT_VOICES.es)[0][0], rate); }
        throw e;
      }
    } else if (String(voice || '').startsWith('nat:')) {
      const r = await AI.natSpeak(text, voice.slice(4), rate || 1, p => setStatus(tr('Descargando las voces naturales… #').replace('#', Math.round(p * 100) + '%'), p));
      voiceCache.set(key, { bytes: r.wav, url: URL.createObjectURL(new Blob([r.wav], { type: 'audio/wav' })) });
    } else {
      const r = await WA.ttsSpeak({ text, voice: voice || null, rate: rate || 1 });
      const bytes = new Uint8Array(await (await fetch(fileSrc(r.path) + '?r=' + Date.now())).arrayBuffer());
      voiceCache.set(key, { bytes, path: r.path });
    }
  }
  const v = voiceCache.get(key);
  const dv = new DataView(v.bytes.buffer, v.bytes.byteOffset), byteRate = dv.getUint32(28, true) || 32000;
  const dur = Math.max(0.5, (v.bytes.length - 44) / byteRate);
  await getFF(); await ff.writeFile('voz.wav', v.bytes.slice()); // copia: el motor se queda con el búfer que recibe
  return { path: 'voz.wav', dur, at: 0.3, nativePath: v.path, url: v.url };
}
async function voicePass(inName, voice, outName) {
  const d = await probeDur(inName), hasA = /Stream #\d+:\d+.*Audio:/.test(lastLog.join('\n'));
  const F = 'aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo', a = voice.at, b = a + voice.dur;
  const g = hasA
    ? `[0:a]${F},volume='if(between(t,${a.toFixed(2)},${b.toFixed(2)}),0.28,1)':eval=frame[bed];[1:a]${F},adelay=${Math.round(a * 1000)}|${Math.round(a * 1000)},apad[vv];[bed][vv]amix=inputs=2:duration=first:normalize=0,${F}[aout]`
    : `[1:a]${F},adelay=${Math.round(a * 1000)}|${Math.round(a * 1000)},apad[aout]`;
  await run(['-i', inName, '-i', voice.path, '-filter_complex', g, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', ...AENC, '-t', String(d), '-movflags', '+faststart', outName], d);
}
async function fillVoices() {
  if (!NATIVE) return;
  try {
    const r = await WA.ttsVoices({ lang: LANG });
    const natOpts = langs => langs.map(l => `<optgroup label="${esc(tr('Voces naturales (IA)'))} · ${l.toUpperCase()}">` + AI.NAT_VOICES[l].map(([id, n]) => `<option value="nat:${id}">✨ ${esc(n)}</option>`).join('') + '</optgroup>').join('');
    const gemOpts = gemKey() ? `<optgroup label="${esc(tr('Voces Gemini (gratis con tu clave)'))}">` + AI.GEM_VOICES.map(([id, n]) => `<option value="gem:${id}">🌟 ${esc(n)}</option>`).join('') + '</optgroup>' : '';
    const opts = '<option value="">Predeterminada</option>' + gemOpts + natOpts([LANG, ...['es', 'pt', 'en'].filter(x => x !== LANG)]) + (r.voices || []).sort((x, y) => y.quality - x.quality).map(v => `<option value="${esc(v.name)}">${esc(v.locale)} · ${esc(v.name.replace(/^[a-z]{2}-|-language$/g, '').slice(0, 26))}${v.network ? ' (internet)' : ''}</option>`).join('');
    document.querySelectorAll('.voiceSel').forEach(sel => { const keep = sel.value; sel.innerHTML = opts; sel.value = keep; });
  } catch {}
}
$('voiceTest').onclick = async () => {
  if (!NATIVE) return;
  try { const v = await makeVoice($('voiceText').value.trim() || 'Hola, así suena la voz.', $('voiceSel').value, +$('voiceRate').value); const a = $('voicePrev'); a.hidden = false; a.src = v.url || fileSrc(v.nativePath); a.play().catch(() => {}); if (!S.busy) $('prog').hidden = true; }
  catch (e) { toast(e.message); }
};

// ---------- fondo detrás de la persona ----------
let bgPhoto = null;
$('pickBgPhoto').onclick = async () => { const o = await pickOne('image'); if (!o) return; bgPhoto = o.file || await ensureFile(o); $('bgPhotoName').textContent = o.name; };
async function bgPass(inName, layers, W, H, outName, onP) {
  const d = await probeDur(inName), fps = 15, mw = even(W / 4), mh = even(H / 4), chunk = 4;
  const masks = [];
  for (let t = 0; t < d - 0.01; t += chunk) {
    const len = Math.min(chunk, d - t);
    await run(['-ss', String(t), '-t', String(len), '-i', inName, '-an', '-vf', `fps=${fps},scale=${mw}:${mh}`, '-pix_fmt', 'rgba', '-f', 'rawvideo', 'chunk.raw']);
    const raw = await takeFile('chunk.raw'), cnt = Math.floor(raw.length / (mw * mh * 4));
    masks.push(await masksFor(raw, mw, mh, cnt, t * 1000, fps));
    onP && onP(Math.min(0.6, (t + len) / d * 0.6));
  }
  const all = new Uint8Array(masks.reduce((a, m) => a + m.length, 0)); let o = 0; for (const m of masks) { all.set(m, o); o += m.length; }
  refineMasks(all, mw, mh);
  await ff.writeFile('mask.raw', all);
  const mode = $('bgMode').value, accent = (profile().accent || '#25d366').replace('#', '0x');
  const args = ['-i', inName, '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${mw}x${mh}`, '-r', String(fps), '-i', 'mask.raw'];
  const fs = [`[1:v]scale=${W}:${H},boxblur=4:1,format=gray[m]`, '[0:v]split[va][vb]', '[va]format=rgba[fa]', '[fa][m]alphamerge[fg]'];
  if (mode === 'photo' && bgPhoto) {
    await ff.writeFile('bgimg', new Uint8Array(await bgPhoto.arrayBuffer()));
    args.push('-loop', '1', '-t', String(d + 0.5), '-i', 'bgimg');
    fs.push(`[2:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1[bg]`, '[vb]nullsink');
  } else if (mode === 'color') {
    args.push('-f', 'lavfi', '-t', String(d + 0.5), '-i', `color=c=${accent}:s=${W}x${H}:r=30`);
    fs.push('[2:v]setsar=1[bg]', '[vb]nullsink');
  } else fs.push(`[vb]scale=${even(W / 4)}:${even(H / 4)},boxblur=10:2,scale=${W}:${H},setsar=1[bg]`);
  fs.push('[bg][fg]overlay=shortest=1[v1]');
  const lin = await writeLayerInput(layers);
  if (lin) { args.push(...lin); fs.push(`[v1][${args.filter(x => x === '-i').length - 1}:v]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[vout]`); }
  else fs.push('[v1]format=yuv420p[vout]');
  try { await run([...args, '-filter_complex', fs.join(';'), '-map', '[vout]', '-map', '0:a?', ...venc(), '-c:a', 'copy', '-t', String(d), '-movflags', '+faststart', outName], d, t => onP && onP(0.6 + t * 0.4)); }
  finally { await cleanLayers(layers); await ff.deleteFile('mask.raw').catch(() => {}); }
}

// ---------- editor de subtítulos ----------
let capDraft = null;
$('editCaps').onclick = async () => {
  if (S.busy || !S.src) return;
  if (!S.hasAudio) { toast('Este archivo no tiene audio.'); return; }
  S.busy = true;
  try {
    if (S.analyzing) await S.analyzing;
    const parts = planParts(); if (!parts.length) throw new Error('elige primero un tramo');
    await getFF(); const inp = await mountInputs();
    const words = await ensureWords(parts, inp);
    $('prog').hidden = true;
    const cues = buildCues(words, [[0, 1e9]]);
    capDraft = { cues, model: $('asrModel').value, lang: $('asrLang').value };
    $('capRows').innerHTML = cues.length ? cues.map((c, i) => `<div class="caprow"><span>${fmt1(c.s)}</span><button type="button" data-play="${i}" aria-label="Escuchar">▶</button><input data-i="${i}" value="${esc(c.words.map(w => w.w).join(' '))}"></div>`).join('')
      : '<p class="muted">No se encontró voz en el tramo elegido.</p>';
    $('capEditor').hidden = false;
  } catch (e) { toast('No se pudieron preparar los subtítulos: ' + e.message); $('prog').hidden = true; }
  S.busy = false;
};
$('capRows').onclick = e => { const b = e.target.closest('[data-play]'); if (!b || !media) return; const c = capDraft.cues[+b.dataset.play]; media.currentTime = c.s; media.play().catch(() => {}); setTimeout(() => media.pause(), Math.max(800, (c.e - c.s) * 1000)); };
$('capCancel').onclick = () => { $('capEditor').hidden = true; };
$('capSave').onclick = () => {
  const { cues, model, lang } = capDraft;
  const edited = [];
  $('capRows').querySelectorAll('input').forEach(inp => {
    const c = cues[+inp.dataset.i], text = inp.value.trim(), orig = c.words.map(w => w.w).join(' ');
    if (text === orig) { edited.push(...c.words); return; }
    if (!text) return;
    const toks = text.split(/\s+/), a = c.words[0].s, b = c.words[c.words.length - 1].e, total = toks.reduce((x, t) => x + t.length + 1, 0);
    let t = a; for (const w of toks) { const d = (b - a) * (w.length + 1) / total; edited.push({ w, s: t, e: t + d }); t += d; }
  });
  { const c = wcOf(model, lang), a = cues.length ? cues[0].words[0].s - 0.01 : 0, b = cues.length ? cues[cues.length - 1].words.slice(-1)[0].e + 0.01 : 0;
    c.words = [...c.words.filter(w => w.s < a || w.s > b), ...edited].sort((x, y) => x.s - y.s); }
  $('capEditor').hidden = true; toast('Subtítulos corregidos. Se usarán al cortar.');
};

// ---------- ideas de texto ----------
let ideaTarget = null;
$('idKind').innerHTML = Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
document.addEventListener('click', e => {
  const b = e.target.closest('.ideasBtn'); if (!b) return;
  ideaTarget = b.dataset.target;
  const crm = $('creator').hidden ? null : CR.mode;
  $('idKind').value = crm === 'birthday' ? 'cumple' : crm === 'offer' ? 'oferta' : crm === 'top3' ? 'top3' : 'novedad';
  $('idProduct').value = crm === 'birthday' ? $('crText').value : ''; $('idPrice').value = $('crPrice') ? $('crPrice').value : '';
  renderIdeas(); $('ideas').hidden = false;
});
function renderIdeas(extra = []) {
  const list = [...extra, ...suggest($('idKind').value, { product: $('idProduct').value, price: $('idPrice').value, business: profile().name })];
  $('idList').innerHTML = list.map(t => `<button type="button">${esc(t)}</button>`).join('');
}
['idKind', 'idProduct', 'idPrice'].forEach(id => $(id).addEventListener('input', () => renderIdeas()));
$('idList').onclick = e => { const b = e.target.closest('button'); if (!b || !ideaTarget) return; $(ideaTarget).value = b.textContent; $(ideaTarget).dispatchEvent(new Event('change')); $('ideas').hidden = true; };
$('idClose').onclick = () => { $('ideas').hidden = true; };
$('idAi').onclick = async () => {
  $('idAiMsg').textContent = 'Pensando…'; $('idAi').disabled = true;
  try {
    const pr = aiPrompt($('idKind').value, { product: $('idProduct').value, price: $('idPrice').value, business: profile().name });
    const r = gemKey() ? { text: await AI.geminiText(gemKey(), pr) } : await WA.aiGenerate({ prompt: pr });
    const lines = (r.text || '').split('\n').map(x => x.replace(/^[-*\d.)\s]+/, '').trim()).filter(x => x.length > 4).slice(0, 4);
    renderIdeas(lines.map(l => '✨ ' + l)); $('idAiMsg').textContent = '';
  } catch (e) { $('idAiMsg').textContent = gemKey() ? tr('Gemini: #').replace('#', e.message || e) : tr('La IA del teléfono no está disponible ahora.'); }
  $('idAi').disabled = false;
};

// ---------- montaje al ritmo y plantillas ----------
const CR = { mode: 'montage', items: [], song: null };
function openCreator(mode) {
  for (const id of ['pick', 'setup', 'products', 'profile', 'results', 'statuses', 'agenda']) $(id).hidden = true;
  CR.mode = mode; $('crModeBox').hidden = mode === 'montage';
  if (mode !== 'montage') $('crMode').value = mode;
  $('creator').hidden = false; crUI(); window.scrollTo(0, 0);
}
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => openCreator(b.dataset.tool === 'montage' ? 'montage' : $('crMode').value));
$('crMode').onchange = () => { CR.mode = $('crMode').value; crUI(); };
function crUI() {
  const m = MODES[CR.mode];
  $('crTitle').textContent = m.title; $('crHint').textContent = m.hint;
  const titled = { collage: 'Título (opcional)', top3: 'Título del top (opcional)', offer: 'Nombre del producto', birthday: 'Nombre de la persona', beforeafter: '', versus: 'Pregunta (opcional)' }[CR.mode];
  $('crTitleBox').hidden = !titled; $('crIdeasRow').hidden = !titled; $('crTextLabel').textContent = titled || '';
  $('crOfferBox').hidden = CR.mode !== 'offer';
  $('clBox').hidden = CR.mode !== 'collage'; if (CL) clPaint();
  $('crVoiceBox').hidden = !$('crUseVoice').checked;
  if (CR.mode === 'birthday') $('crCta').checked = false;
  crRender();
}
$('crUseVoice').onchange = crUI;
function crRender() {
  const m = MODES[CR.mode];
  $('crList').innerHTML = CR.items.map((it, i) => `<div class="crit">${it.kind === 'video' ? `<video src="${it.url}#t=0.5" muted playsinline preload="metadata"></video>` : `<img src="${it.url}" alt="">`}
    <span class="n">${i + 1}${it.kind === 'video' ? ' · ' + fmt(it.dur) : ''}${it.hero ? ' · ⭐' : ''}</span><button type="button" class="rm" data-rm="${i}" aria-label="Quitar">✕</button>
    ${CR.mode === 'top3' ? `<input data-t="${i}" placeholder="Título" value="${esc(it.title || '')}">` : ''}</div>`).join('') || `<p class="muted">Agrega de ${m.min} a ${m.max} fotos o videos.</p>`;
}
$('crList').onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { CR.items.splice(+b.dataset.rm, 1); if (CR.song && CR.song.auto) { CR.song = null; $('crSongName').textContent = tr('Sin canción'); } crRender(); } };
$('crList').oninput = e => { const t = e.target.dataset.t; if (t != null) CR.items[+t].title = e.target.value; };
$('crAdd').onclick = async () => {
  let files = [];
  if (NATIVE) { const o = await (async () => { try { return await nativePick(['image/*', 'video/*']); } catch { return null; } })(); if (o) files = [await ensureFile(o)]; }
  else files = (await webPick('crFiles')) || [];
  for (const f of files) {
    const kind = f.type.startsWith('video') ? 'video' : 'image', url = URL.createObjectURL(f);
    let dur = 0;
    if (kind === 'video') dur = await new Promise(r => { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => r(v.duration || 0); v.onerror = () => r(0); v.src = url; });
    CR.items.push({ file: f, kind, url, dur, title: '' });
  }
  crRender();
};
$('crPickSong').onclick = async () => { const m = await pickOne('audio'); if (!m) return; CR.song = { file: m.file || await ensureFile(m), name: m.name }; $('crSongName').textContent = m.name; };
$('crClose').onclick = () => { $('creator').hidden = true; $('pick').hidden = false; };
$('crGo').onclick = async () => {
  const m = MODES[CR.mode], cst = (t, r) => { $('crProg').hidden = false; $('crStatus').textContent = t; if (r != null) $('crBar').style.width = (r * 100).toFixed(1) + '%'; };
  if (CR.items.length < m.min) { cst(`Agrega al menos ${m.min} ${m.min === 1 ? 'foto o video' : 'fotos o videos'}.`, 0); return; }
  if (CR.items.length > m.max) { cst(`Esta plantilla admite hasta ${m.max}.`, 0); return; }
  if (S.busy) return; S.busy = true; $('crGo').disabled = true;
  const t0 = performance.now(); bg.start(tr('Creando tu video'));
  try {
    const f = await getFF(); const p = profile();
    let genBeats = null;
    if ($('crEnhance').checked) for (let i = 0; i < CR.items.length; i++) {
      const it = CR.items[i]; if (it.kind !== 'image' || it.enhanced) continue;
      cst(tr('Mejorando la foto # de # con IA…').replace('#', i + 1).replace('#', CR.items.length), 0.01);
      try { const nf = await AI.enhancePhoto(it.file, { native: NATIVE ? f2 => nativeUpscale(f2, q => cst(tr('Mejorando la foto # de # con IA…').replace('#', i + 1).replace('#', CR.items.length) + ` ${Math.round(q * 100)}%`, 0.01)) : null }); if (nf !== it.file) { it.file = nf; it.url = URL.createObjectURL(nf); it.meta = null; it.img = null; } it.enhanced = true; } catch (e) { console.warn(e); }
    }
    // la IA revisa las fotos (encuadre, mejor foto) y, si no hay canción, compone una a la medida
    if ((CR.mode === 'collage' && $('clSmart').checked) || (!CR.song && $('crAutoMusic').checked)) {
      cst(tr('La IA está revisando tus fotos…'), 0.02);
      for (let i = 0; i < CR.items.length; i++) { const it = CR.items[i]; if (!it.meta) { try { await analyzeItem(it); } catch (e) { console.warn(e); } } cst(tr('La IA está revisando tus fotos…'), 0.02 + 0.06 * (i + 1) / CR.items.length); }
      if (CR.mode === 'collage' && $('clSmart').checked) { const best = CR.items.reduce((b, x) => (x.meta?.score || 0) > (b.meta?.score || 0) ? x : b, CR.items[0]); CR.items.forEach(x => { x.hero = x === best; }); crRender(); }
    }
    if (!CR.song && $('crAutoMusic').checked) {
      const occasion = [$('crText').value, ($('seasons').querySelector('.on') || {}).textContent || '', CR.mode === 'birthday' ? 'cumpleaños' : CR.mode === 'offer' ? 'oferta' : ''].join(' ');
      const key = MG.styleFromLook(lookOf(CR.items), occasion);
      cst(tr('Componiendo música #…').replace('#', tr(MG.STYLES[key].name).toLowerCase()), 0.1);
      const r = await MG.generateTrack(key, +$('crDur').value + 0.5, Date.now());
      CR.song = { file: new File([r.blob], `musica-${key}.wav`, { type: 'audio/wav' }), name: `${tr('Música')} · ${tr(MG.STYLES[key].name)} (IA)`, auto: true };
      $('crSongName').textContent = CR.song.name; $('crChorus').checked = false; genBeats = r.beats;
    }
    if (mounted) { try { await f.unmount('/in'); } catch {} mounted = false; }
    const files = CR.items.map((it, i) => new File([it.file], `c${i}` + extOf(it.file.name || (it.kind === 'video' ? 'x.mp4' : 'x.jpg'))));
    if (CR.song) files.push(new File([CR.song.file], 'song' + extOf(CR.song.name)));
    await f.createDir('/in').catch(() => {}); await f.mount('WORKERFS', { files }, '/in'); mounted = true;
    const items = CR.items.map((it, i) => ({ ...it, path: '/in/' + files[i].name }));
    const songPath = CR.song ? '/in/' + files[files.length - 1].name : null;
    let dur = +$('crDur').value, songStart = 0, cuts = null;
    if (songPath) {
      cst('Escuchando la canción…', 0.05);
      const pcm = await readPCM(songPath, 11025);
      if (pcm) {
        if ($('crChorus').checked) { const ch = A.findChorus(A.chromagram(pcm, 11025), Math.min(dur, 30)); if (ch) songStart = ch.start; }
        if (CR.mode === 'montage' || CR.mode === 'collage') { const bt = genBeats ? { beats: genBeats } : beatTrack(pcm, 11025); if (CR.mode === 'montage') { const g = cutGrid(bt.beats, songStart, dur); songStart = g[0]; cuts = g.map(t => t - songStart); } else genBeats = bt.beats.filter(t => t >= songStart).map(t => t - songStart); }
        dur = Math.min(dur, pcm.length / 11025 - songStart - 0.1);
      }
    }
    if (CR.mode === 'montage' && !cuts) { cuts = []; for (let t = 0; t < dur - 0.6; t += 1.8) cuts.push(t); cuts.push(dur); }
    if (CR.mode !== 'montage' && !songPath) {
      const vids = items.filter(x => x.kind === 'video'); if (vids.length && CR.mode === 'collage') dur = Math.min(dur, Math.max(...vids.map(v => v.dur)));
    }
    let clFiles = [];
    const vis = CR.mode === 'collage'
      ? await (async () => { cst(tr('Armando el collage…'), 0.12); items.forEach((x, i) => { x.meta = CR.items[i].meta; x.img = CR.items[i].img; x.vframe = CR.items[i].vframe; });
          for (const x of items) if (!x.meta) await analyzeItem(x).catch(() => { x.meta = { w: 720, h: 1280, score: 0, focus: { x: .5, y: .45 } }; });
          const r = await buildCollage({ items, style: CL.style, total: dur, beats: genBeats, title: $('crText').value.trim(), accent: p.accent, smart: $('clSmart').checked },
            async (name, blob) => { await f.writeFile(name, new Uint8Array(await blob.arrayBuffer())); return name; });
          clFiles = r.files; return r; })()
      : buildVisual({ mode: CR.mode, items, dur, cuts, title: $('crText').value.trim() });
    const total = vis.total;
    let voice = null;
    if ($('crUseVoice').checked && NATIVE && $('crVoiceText').value.trim()) voice = await makeVoice($('crVoiceText').value.trim(), $('crVoiceSel').value, 1);
    const inCount = vis.args.filter(x => x === '-i').length;
    const au = buildAudio({ firstIndex: inCount, song: songPath ? { path: songPath, start: songStart } : null, voice, total });
    cst('Preparando textos y stickers…', 0.1);
    const stickers = CR.mode === 'offer' ? { price: $('crPrice').value.trim(), countdown: $('crCount').value.trim(), badge: $('crBadge').value, qr: waLink(), qrLabel: 'Escríbeme' } : {};
    const layers = await renderLayers({ W: 720, H: 1280, dur: total, texts: vis.texts, stickers, logo: $('crLogo').checked ? p.logo : null, logoPos: p.logoPos || 'tl', accent: p.accent,
      cta: $('crCta').checked ? ctaText() : null, ctaSecs: 3, confetti: CR.mode === 'birthday' ? [0, total] : null, watermark: !isPro() });
    const lin = await writeLayerInput(layers);
    const fs = [...vis.filters, ...au.filters];
    const args = [...vis.args, ...au.args];
    let vmap = '[vout]';
    if (lin) { args.push(...lin); fs.push(`[vout][${inCount + au.args.filter(x => x === '-i').length}:v]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[vfin]`); vmap = '[vfin]'; }
    cst('Creando el video…', 0.15);
    lastLog.length = 0; progressFn = t => cst('Creando el video…', 0.15 + 0.85 * Math.min(1, t / total));
    const code = await ff.exec([...args, '-filter_complex', fs.join(';'), '-map', vmap, ...(au.map ? ['-map', au.map, ...AENC] : []), ...venc(), '-t', String(total), '-movflags', '+faststart', 'cr.mp4']);
    progressFn = null; await cleanLayers(layers); for (const n of clFiles) { try { await f.deleteFile(n); } catch {} }
    if (code !== 0) { console.warn(lastLog.slice(-12).join('\n')); throw new Error(lastLog.filter(l => /error|invalid/i.test(l)).slice(-1)[0] || 'ffmpeg ' + code); }
    const job = { id: 'j' + Date.now().toString(36), base: (MODES[CR.mode].title + ($('crText').value.trim() ? ' - ' + $('crText').value.trim() : '')).slice(0, 40), date: Date.now(), limit: +$('crDur').value, parts: [] };
    job.parts.push(await saveBytes(job, 1, await takeFile('cr.mp4')));
    cst(`Listo en ${Math.round((performance.now() - t0) / 1000)} s.`, 1);
    S.job = job; saveHistory(job); renderResults();
    bg.done(tr('¡Tu video está listo!'), job.base);
  } catch (e) { console.error(e); cst('No se pudo crear el video: ' + e.message, 0); }
  bg.stop();
  S.busy = false; $('crGo').disabled = false;
};

// ---------- agenda ----------
const AG_KINDS = { novedad: 'Producto nuevo', oferta: 'Oferta', top3: 'Top 3', recordatorio: 'Últimas unidades', gracias: 'Agradecimiento', saludo: 'Saludo', cumple: 'Cumpleaños', envio: 'Envíos' };
const agStore = () => store.get('agenda', []);
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayName = iso => { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(y, m - 1, d), t = isoDay(new Date()), tm = isoDay(new Date(Date.now() + 864e5)); return iso === t ? tr('Hoy') : iso === tm ? tr('Mañana') : dt.toLocaleDateString(LANG, { weekday: 'long', day: 'numeric', month: 'short' }); };
let agHighlight = null;
function openAgenda(hl) {
  for (const id of ['pick', 'setup', 'products', 'profile', 'results', 'statuses', 'creator']) $(id).hidden = true;
  agHighlight = hl || null; $('agenda').hidden = false; renderAgenda(); window.scrollTo(0, 0);
}
$('openAgenda').onclick = () => openAgenda();
$('agClose').onclick = () => { $('agenda').hidden = true; $('pick').hidden = false; };
$('agKind').innerHTML = Object.entries(AG_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
function agDays() { const out = []; for (let i = 0; i < 14; i++) out.push(isoDay(new Date(Date.now() + i * 864e5))); return out; }
$('agAdd').onclick = () => { $('agDay').innerHTML = agDays().map(d => `<option value="${d}">${dayName(d)}</option>`).join(''); $('agTitle').value = ''; $('agForm').hidden = false; };
$('agCancel').onclick = () => { $('agForm').hidden = true; };
async function agNotify(it) {
  if (!NATIVE || !it.notify) return;
  try {
    const perm = await LN.requestPermissions(); if (perm.display !== 'granted') return;
    const [y, m, d] = it.date.split('-').map(Number), [hh, mm] = it.time.split(':').map(Number), at = new Date(y, m - 1, d, hh, mm);
    if (at.getTime() < Date.now()) return;
    it.nid = it.nid || Math.floor(Math.random() * 1e9);
    await LN.schedule({ notifications: [{ id: it.nid, title: tr('Hoy toca publicar: #').replace('#', tr(AG_KINDS[it.kind] || '')), body: it.title || tr('Abre la app para crear tu estado'), schedule: { at, allowWhileIdle: true }, extra: { agenda: it.id } }] });
  } catch (e) { console.warn(e); }
}
async function agCancelNotify(it) { if (NATIVE && it.nid) { try { await LN.cancel({ notifications: [{ id: it.nid }] }); } catch {} } }
$('agSave').onclick = async () => {
  const it = { id: 'a' + Date.now().toString(36), date: $('agDay').value, time: $('agTime').value || '12:00', kind: $('agKind').value, title: $('agTitle').value.trim(), notify: $('agNotify').checked };
  await agNotify(it);
  store.set('agenda', [...agStore(), it]); $('agForm').hidden = true; renderAgenda();
};
$('agPlan').onclick = async () => {
  const plan = [[1, 'novedad', '12:00'], [3, 'top3', '19:00'], [5, 'oferta', '18:00'], [6, 'gracias', '11:00'], [0, 'saludo', '08:30']];
  const items = agStore(), days = agDays();
  for (const [wd, kind, time] of plan) {
    const date = days.find(d => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).getDay() === wd; });
    if (!date || items.some(x => x.date === date && x.kind === kind)) continue;
    const it = { id: 'a' + Math.random().toString(36).slice(2, 9), date, time, kind, title: suggest(kind === 'top3' ? 'top3' : kind, { business: profile().name })[0], notify: NATIVE };
    await agNotify(it); items.push(it);
  }
  store.set('agenda', items); renderAgenda(); toast('Listo: plan de la semana con recordatorios.', 'agMsg');
};
function renderAgenda() {
  const today = isoDay(new Date()), items = agStore().filter(x => x.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  store.set('agenda', items);
  const byDay = {}; items.forEach(x => (byDay[x.date] = byDay[x.date] || []).push(x));
  $('agList').innerHTML = Object.keys(byDay).length ? Object.entries(byDay).map(([d, list]) => `<div class="agday"><h3>${esc(dayName(d))}</h3>${list.map(x => `
    <div class="agit${agHighlight === x.id ? ' hl' : ''}"><div class="t"><b>${esc(x.time)} · ${esc(AG_KINDS[x.kind] || x.kind)}</b><span>${esc(x.title || '')}${x.notify ? ' · 🔔' : ''}</span></div>
    <button type="button" class="small" data-go="${x.id}">${x.job ? 'Publicar' : 'Crear'}</button><button type="button" class="small" data-del="${x.id}" aria-label="Borrar">✕</button></div>`).join('')}</div>`).join('')
    : '<p class="muted">No hay nada planeado. Usa «Plan sugerido» o agrega una publicación.</p>';
}
$('agList').onclick = async e => {
  const g = e.target.closest('[data-go]'), d = e.target.closest('[data-del]');
  const items = agStore();
  if (d) { const it = items.find(x => x.id === d.dataset.del); if (it) await agCancelNotify(it); store.set('agenda', items.filter(x => x.id !== d.dataset.del)); renderAgenda(); }
  if (g) {
    const it = items.find(x => x.id === g.dataset.go); if (!it) return;
    if (it.job) { $('agenda').hidden = true; if (await openJob(it.job)) { qi = it.index || 0; openSheet(); } else toast(tr('Los archivos de este corte ya no están disponibles.')); return; }
    $('agenda').hidden = true;
    if (it.kind === 'oferta') openCreator('offer');
    else if (it.kind === 'top3') openCreator('top3');
    else if (it.kind === 'cumple') openCreator('birthday');
    else if (it.kind === 'novedad' || it.kind === 'recordatorio') { $('products').hidden = false; $('products').scrollIntoView({ behavior: 'smooth' }); }
    else { $('pick').hidden = false; ideaTarget = null; $('idKind').value = it.kind; renderIdeas(); $('ideas').hidden = false; $('idList').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; navigator.clipboard && navigator.clipboard.writeText(b.textContent).catch(() => {}); $('ideas').hidden = true; toast('Texto copiado: pégalo en tu estado de WhatsApp.'); }; }
  }
};

// ---------- visor de estados: filtros por día y guardado automático ----------
ST.when = 'all';
$('stAuto').checked = store.get('stAuto', false);
$('stAuto').onchange = () => { store.set('stAuto', $('stAuto').checked); if ($('stAuto').checked) autoSave(); };
$('stWhen').onclick = e => { const b = e.target.closest('button'); if (!b) return; ST.when = b.dataset.v; $('stWhen').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderStatuses(); };
async function autoSave() {
  const list = ST.items.filter(x => !ST.saved.has(x.name)); let n = 0;
  for (const x of list) { try { await saveStatus(x); n++; } catch { break; } }
  if (n) { stMsg(`Guardados automáticamente: ${n} ${n === 1 ? 'estado nuevo' : 'estados nuevos'}.`); renderStatuses(); }
}

// ---------- arranque v4 ----------
fillVoices();
if (NATIVE) {
  WA.aiStatus().then(r => { $('idAi').hidden = !(gemKey() || r.status === 'available' || r.status === 'downloadable' || r.status === 'downloading'); }).catch(() => { $('idAi').hidden = !gemKey(); });
  LN.addListener('localNotificationActionPerformed', async a => {
    const x = a.notification && a.notification.extra; if (!x || !x.agenda) return;
    const it = agStore().find(y => y.id === x.agenda);
    if (it && it.job && await openJob(it.job)) { qi = it.index || 0; openSheet(); } else openAgenda(x.agenda);
  });
}
updateUI();

// ======================= Versión 5 =======================

// ---------- versión Pro (prueba local; la compra se conecta con la Play Store) ----------
function isPro() { const p = store.get('pro', null); return !!p && (p.forever || p.until > Date.now()); }
function proText() {
  const p = store.get('pro', null);
  if (p && p.forever) return tr('Tienes la versión Pro.');
  if (p && p.until > Date.now()) return tr('Prueba Pro activa hasta el') + ' ' + new Date(p.until).toLocaleDateString(LANG, { day: 'numeric', month: 'long' }) + '.';
  if (p && p.until) return tr('Tu prueba terminó. Usas la versión gratis.');
  return tr('Usas la versión gratis.');
}
function paintPro() { $('proBtn').textContent = isPro() ? '⭐ Pro' : '⭐ ' + tr('Probar Pro'); }
function openPro() { $('proState').textContent = proText(); const p = store.get('pro', null); $('proTrial').hidden = !!(p && (p.until || p.forever)); $('proModal').hidden = false; }
$('proBtn').onclick = openPro;
$('proClose').onclick = () => { $('proModal').hidden = true; if (pendingProEl && !isPro()) { revertPro(pendingProEl); } pendingProEl = null; };
$('proTrial').onclick = () => { store.set('pro', { until: Date.now() + 7 * 864e5 }); $('proModal').hidden = true; pendingProEl = null; paintPro(); toast(tr('¡Listo! Tienes Pro gratis por 7 días.')); updateUI(); };
let pendingProEl = null;
function revertPro(el) { if (el.type === 'checkbox') el.checked = false; else if (el.tagName === 'SELECT') el.value = el.dataset.free || el.options[0].value; else if (el.dataset && el.dataset.v) document.querySelector('#planCtl [data-v=all]').click(); updateUI(); updatePlan(); }
const PRO_IDS = ['condense', 'captions', 'enhance', 'useLogo', 'useCta', 'useStickers', 'useVoice', 'enhanceImg', 'prodCutout', 'prodNarrate'];
PRO_IDS.forEach(id => $(id).addEventListener('change', e => { if (e.target.checked && !isPro()) { pendingProEl = e.target; openPro(); } }));
[['bgMode', 'none'], ['transMode', 'none']].forEach(([id, free]) => { $(id).dataset.free = free; $(id).addEventListener('change', e => { if (e.target.value !== free && !isPro()) { pendingProEl = e.target; openPro(); } }); });
$('planCtl').addEventListener('click', e => { const b = e.target.closest('[data-v=quotes]'); if (b && !isPro()) { pendingProEl = b; openPro(); } });

// ---------- trabajo en segundo plano ----------
const bg = {
  on: false, last: 0,
  start(title) { if (!NATIVE) return; const h = document.getElementById('bgHint'); if (h) h.hidden = false; this.on = true; this.title = title; WA.keepAwake({ on: true, title, text: tr('Puedes salir de la app; te avisaremos al terminar.'), progress: 0 }).catch(() => {}); },
  progress(r, text) { if (!this.on || Date.now() - this.last < 2000) return; this.last = Date.now(); WA.keepAwake({ on: true, title: this.title, text: text || '', progress: Math.round(r * 100) }).catch(() => {}); },
  stop() { const h = document.getElementById('bgHint'); if (h) h.hidden = true; if (!NATIVE || !this.on) return; this.on = false; WA.keepAwake({ on: false }).catch(() => {}); },
  done(title, text) { if (NATIVE && document.hidden) WA.notifyDone({ title, text: text || '' }).catch(() => {}); }
};
const _setBar = setBar;
setBar = r => { _setBar(r); bg.progress(r, $('status').textContent); };

// ---------- varios videos a la vez ----------
const BATCH = { running: false, stop: false };
$('batchBtn').onclick = async () => {
  if (!isPro()) { pendingProEl = { type: 'x' }; openPro(); return; }
  let list = [];
  if (NATIVE) { try { const r = await WA.pickFiles({ types: ['video/*', 'audio/*'] }); list = (r.files || []).map(f => ({ uri: f.uri, name: f.name, mime: f.mime, size: f.size })); } catch {} }
  else list = ((await webPick('batchFiles')) || []).map(f => ({ file: f, name: f.name, mime: f.type, size: f.size }));
  if (!list.length) return;
  BATCH.running = true; BATCH.stop = false; $('batchBox').hidden = false;
  bg.start(tr('Cortando varios videos'));
  let done = 0;
  for (let k = 0; k < list.length && !BATCH.stop; k++) {
    $('batchTitle').textContent = `${tr('Video')} ${k + 1} ${tr('de')} ${list.length}: ${list[k].name}`;
    $('batchBar').style.width = (k / list.length * 100) + '%';
    await loadSource(list[k]);
    if (S.analyzing) await S.analyzing;
    if (await runCut()) done++;
    $('batchMsg').textContent = `${done} ${tr('listos')}`;
  }
  $('batchBar').style.width = '100%';
  $('batchTitle').textContent = `${tr('Listo')}: ${done} ${tr('de')} ${list.length} ${tr('videos cortados. Los encuentras en el Historial.')}`;
  BATCH.running = false; bg.done(tr('¡Tus videos están listos!'), `${done} ${tr('videos cortados')}`); bg.stop();
};
$('batchStop').onclick = () => { BATCH.stop = true; $('batchMsg').textContent = tr('Se detendrá al terminar el video actual.'); };

// ---------- mi estilo ----------
const STYLE_IDS = ['smart', 'condense', 'frame', 'enhanceImg', 'stabilize', 'bgMode', 'captions', 'asrModel', 'asrLang', 'capStyle', 'capPos', 'capKeys', 'capEmoji', 'coverOn', 'transMode', 'transTo', 'label', 'hook', 'hookText', 'cont', 'useMusic', 'musicMode', 'useDub',
  'enhance', 'fade', 'useVoice', 'voiceText', 'voiceSel', 'voiceRate', 'voiceWhere', 'useLogo', 'useCta', 'ctaWhere', 'useStickers', 'stPrice', 'stCount', 'stBadge', 'stQr', 'viz'];
function snapshot() { const o = { limit: S.limit, mode: S.mode, quality: S.quality, dest: S.dest }; STYLE_IDS.forEach(id => { const el = $(id); o[id] = el.type === 'checkbox' ? el.checked : el.value; }); return o; }
function applyStyle(o) {
  if (!o) return;
  STYLE_IDS.forEach(id => { if (!(id in o)) return; const el = $(id); if (el.type === 'checkbox') el.checked = o[id]; else el.value = o[id]; });
  if (o.dest && DESTS[o.dest]) { S.dest = o.dest; store.set('dest', o.dest); }
  ['limit', 'mode', 'quality'].forEach(k => { if (o[k] != null) { S[k] = o[k]; store.set(k, o[k]); } });
  if (o.dest && o.limit) store.set('limit_' + o.dest, o.limit);
  try { paintDest(); } catch {}
  document.querySelectorAll('#limitCtl button').forEach(b => b.classList.toggle('on', +b.dataset.v === S.limit));
  document.querySelectorAll('#modeCtl button').forEach(b => b.classList.toggle('on', b.dataset.v === S.mode));
  document.querySelectorAll('#qualCtl button').forEach(b => b.classList.toggle('on', b.dataset.v === S.quality));
  updateUI(); if (S.src) updatePlan();
}
function paintStyles() { const st = store.get('estilos', {}); $('styleSel').innerHTML = `<option value="">${tr('— Elegir estilo guardado —')}</option>` + Object.keys(st).map(n => `<option>${esc(n)}</option>`).join(''); $('styleSel').value = store.get('estiloActivo', ''); }
$('styleSave').onclick = () => {
  const st = store.get('estilos', {}), def = store.get('estiloActivo', '') || tr('Mi estilo');
  const name = def;
  const n = Object.keys(st).length && !st[name] ? `${tr('Mi estilo')} ${Object.keys(st).length + 1}` : name;
  st[n] = snapshot(); store.set('estilos', st); store.set('estiloActivo', n); paintStyles(); toast(`${tr('Estilo guardado')}: ${n}`);
};
$('styleSel').onchange = () => { const st = store.get('estilos', {}), n = $('styleSel').value; store.set('estiloActivo', n); if (n) { applyStyle(st[n]); toast(`${tr('Estilo aplicado')}: ${n}`); } };
$('styleDel').onclick = () => { const st = store.get('estilos', {}), n = $('styleSel').value; if (!n) return; delete st[n]; store.set('estilos', st); store.set('estiloActivo', ''); paintStyles(); };
const _loadSource = loadSource;
loadSource = async o => { await _loadSource(o); if ($('styleAuto').checked) { const st = store.get('estilos', {}), n = store.get('estiloActivo', ''); if (n && st[n]) applyStyle(st[n]); } };

// ---------- asistente de inicio ----------
const USES = {
  cut: ['drop', 'batchBtn'], shop: ['openProducts', 'templates', 'openAgenda', 'openProfile'],
  creator: ['drop', 'montage', 'templates'], family: ['montage', 'templates', 'drop']
};
function applyUse(use) {
  store.set('uso', use);
  const tools = $('pick').querySelector('.tools'), order = USES[use] || [];
  const btns = [...tools.children];
  btns.sort((a, b) => { const ka = a.id || a.dataset.tool, kb = b.id || b.dataset.tool; return (order.indexOf(ka) + 1 || 99) - (order.indexOf(kb) + 1 || 99); }).forEach(b => tools.appendChild(b));
  if (use === 'shop') { $('drop').querySelector('strong').textContent = tr('Elige un video o una canción'); }
  if (use === 'creator') { S.plan = 'all'; }
}
$('obList').onclick = e => {
  const b = e.target.closest('[data-use]'); if (!b) return;
  setLang($('obLang').value); applyUse(b.dataset.use); $('onboard').hidden = true; store.set('onboarded', true);
  if (b.dataset.use === 'shop' && !profile().name) openProfile();
};
$('obLang').onchange = () => setLang($('obLang').value);

// ---------- música libre ----------
import('./musicgen.js').then(M => {
  let target = null, style = 'alegre', current = null;
  $('musStyles').innerHTML = Object.entries(M.STYLES).map(([k, v]) => `<button type="button" data-style="${k}">${v.ico || '🎵'} ${tr(v.name)}</button>`).join('');
  document.addEventListener('click', e => { const b = e.target.closest('.musicLib'); if (!b) return; target = b.dataset.for; $('musicModal').hidden = false; $('musMsg').textContent = ''; });
  let tempo = {};
  const make = async () => {
    $('musMsg').textContent = tr('Componiendo…'); $('musUse').disabled = true;
    const secs = target === 'cr' ? Math.max(15, +$('crDur').value + 0.5) : 75;
    const r = await M.generateTrack(style, secs, Date.now(), tempo);
    current = { file: new File([r.blob], `musica-${style}.wav`, { type: 'audio/wav' }), duration: r.duration, name: `${tr('Música')} ${tr(M.STYLES[style].name).toLowerCase()}` };
    const a = $('musPrev'); a.hidden = false; a.src = URL.createObjectURL(r.blob); a.play().catch(() => {});
    $('musMsg').textContent = ''; $('musUse').disabled = false; $('musAgain').hidden = false;
  };
  $('musStyles').onclick = e => { const b = e.target.closest('[data-style]'); if (!b) return; style = b.dataset.style; tempo = {}; $('musAiNote').textContent = ''; $('musStyles').querySelectorAll('button').forEach(x => x.style.borderColor = x === b ? 'var(--accent)' : ''); make(); };
  $('musAgain').onclick = make;
  $('musAi').onclick = async () => {
    const text = $('musPrompt').value.trim(); if (!text) { $('musPrompt').focus(); return; }
    let key = M.styleFromText(text);
    // si la IA del teléfono está disponible, ella interpreta la descripción
    if (!key && gemKey()) {
      try { const w = (await AI.geminiText(gemKey(), `Elige el estilo musical que mejor encaja. Responde solo con una de estas palabras: ${Object.keys(M.STYLES).join(', ')}.\nDescripción: ${text}`)).toLowerCase(); key = Object.keys(M.STYLES).find(k => w.includes(k)) || null; } catch {}
    }
    if (!key && NATIVE) {
      try {
        const st = await WA.aiStatus();
        if (st.status === 'available') {
          const r = await WA.aiGenerate({ prompt: `Elige el estilo musical que mejor encaja con esta descripción. Responde solo con una de estas palabras: ${Object.keys(M.STYLES).join(', ')}.\nDescripción: ${text}` });
          const w = String(r.text || '').toLowerCase(); key = Object.keys(M.STYLES).find(k => w.includes(k)) || null;
        }
      } catch {}
    }
    key = key || 'alegre'; tempo = M.tempoFromText(text); style = key;
    $('musStyles').querySelectorAll('button').forEach(x => x.style.borderColor = x.dataset.style === key ? 'var(--accent)' : '');
    $('musAiNote').textContent = tr('Estilo elegido: #').replace('#', tr(M.STYLES[key].name)) + (tempo.feel === 'slow' ? ' · ' + tr('lenta') : tempo.feel === 'fast' ? ' · ' + tr('rápida') : tempo.bpm ? ` · ${tempo.bpm} bpm` : '');
    make();
  };
  $('musClose').onclick = () => { $('musicModal').hidden = true; $('musPrev').pause(); };
  const genBusy = on => { $('musPhone').disabled = on; $('musGenStop').hidden = !on; $('musGenBar').hidden = !on; };
  const genBar = r => { $('musGenBar').firstElementChild.style.width = (r * 100).toFixed(1) + '%'; };
  const descEnglish = async () => {
    const t = $('musPrompt').value.trim(); if (!t) return '';
    if (LANG === 'en' || !NATIVE) return t;
    try { const r = await WA.translate({ texts: [t], from: LANG, to: 'en' }); return r.texts[0] || t; } catch { return t; }
  };
  const useGenerated = async (bytes, mime, label) => {
    const file = new File([bytes], `musica-ia.${/mpeg|mp3/.test(mime) ? 'mp3' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg|opus/.test(mime) ? 'ogg' : 'wav'}`, { type: mime });
    const dur = await new Promise(r => { const a = new Audio(); a.onloadedmetadata = () => r(a.duration || 0); a.onerror = () => r(0); a.src = URL.createObjectURL(file); });
    current = { file, duration: dur, name: label };
    const a = $('musPrev'); a.hidden = false; a.src = URL.createObjectURL(file); a.play().catch(() => {});
    $('musUse').disabled = false;
  };
  const secsFor = () => target === 'cr' ? Math.max(10, +$('crDur').value + 0.5) : 30;
  $('musPhone').onclick = async () => {
    if (!MAI) return;
    genBusy(true); genBar(0);
    let sub = null;
    try {
      const st = await MAI.status();
      if (!st.ready) {
        if (st.ramMB && st.ramMB < 3500) { $('musMsg').textContent = tr('Tu teléfono tiene poca memoria para este modelo. Usa la opción en la nube.'); return; }
        $('musMsg').textContent = tr('Descargando el modelo de música (~680 MB, solo la primera vez)…');
      }
      sub = await MAI.addListener('progress', e => {
        const ph = { download: tr('Descargando el modelo de música… #'), text: tr('Entendiendo la descripción…'), diffusion: tr('Componiendo con IA… #'), decode: tr('Creando el audio…') }[e.phase];
        if (ph) $('musMsg').textContent = ph.replace('#', Math.round(e.progress * 100) + '%');
        genBar(e.phase === 'download' ? e.progress * 0.4 : e.phase === 'diffusion' ? 0.45 + e.progress * 0.5 : e.phase === 'decode' ? 0.97 : 0.42);
      });
      bg.start(tr('Componiendo música con IA'));
      const prompt = AI.musicPrompt(style, await descEnglish(), tempo.bpm);
      const r = await AI.phoneMusic(MAI, { prompt, seconds: secsFor() });
      const bytes = new Uint8Array(await (await fetch(fileSrc(r.path) + '?r=' + Date.now())).arrayBuffer());
      await useGenerated(bytes, 'audio/wav', `${tr('Música IA')} · ${tr(M.STYLES[style].name)}`);
      $('musMsg').textContent = tr('¡Lista! Escúchala y toca «Usar esta».'); bg.done(tr('Tu música está lista'), '');
    } catch (e) { $('musMsg').textContent = tr('No se pudo crear la música: #').replace('#', e.message || e); }
    finally { if (sub) sub.remove(); genBusy(false); bg.stop(); }
  };
  $('musGemini').onclick = async () => {
    const prompt = AI.geminiSongPrompt(style, $('musPrompt').value.trim(), secsFor(), LANG);
    try { await navigator.clipboard.writeText(prompt); } catch {}
    $('musMsg').textContent = tr('Descripción copiada. En Gemini toca «Crear música» (o pide «crea una canción»), pega, descarga la canción y vuelve para tocar «Traer la canción».');
    if (NATIVE) WA.openUrl({ url: 'https://gemini.google.com/app', package: 'com.google.android.apps.bard' }).catch(() => {}); else window.open('https://gemini.google.com/app', '_blank');
  };
  $('musImport').onclick = () => $('musImportFile').click();
  $('musImportFile').onchange = async () => {
    const f = $('musImportFile').files[0]; $('musImportFile').value = ''; if (!f) return;
    await useGenerated(new Uint8Array(await f.arrayBuffer()), f.type || 'audio/mpeg', `${tr('Canción de Gemini')} · ${f.name.replace(/\.\w+$/, '').slice(0, 24)}`);
    $('musMsg').textContent = tr('¡Lista! Escúchala y toca «Usar esta».');
  };
  $('musGenStop').onclick = () => { if (MAI) MAI.cancel(); };
  $('musUse').onclick = () => {
    if (!current) return;
    if (target === 'cut') { S.music = { file: current.file, name: current.name, mime: 'audio/wav', duration: current.duration }; $('musicName').textContent = current.name; const a = $('musicPrev'); a.hidden = false; a.src = URL.createObjectURL(current.file); $('musicStart').value = '0:00'; }
    if (target === 'cr') { CR.song = { file: current.file, name: current.name }; $('crSongName').textContent = current.name; $('crChorus').checked = false; }
    if (target === 'prod') { prodMusic = { file: current.file, name: current.name, mime: 'audio/wav' }; prodMusicStart = 0; $('prodMusicName').textContent = current.name; $('prodMusicOn').checked = true; $('prodMusicBox').hidden = false; }
    $('musicModal').hidden = true; $('musPrev').pause();
  };
});

// ---------- clips de frases clave ----------
const QUOTE_WORDS = /\b(importante|secreto|nunca|siempre|clave|dios|amor|vida|éxito|exito|dinero|gracias|recuerda|aprende|mira|verdad|fe|familia|sueño|sueños|cambiar|cambia|puedes|nadie|todos|mejor|primero|hoy|ahora|consejo|error|problema|solución|solucion|imagina|escucha|never|always|secret|important|remember|love|life|money|truth|nobody|best|sempre|segredo|importante|lembre|dinheiro|ninguém|verdade)\b/i;
function quoteKey() { return `${S.start.toFixed(1)}-${S.end.toFixed(1)}-${S.limit}-${$('quotesN').value}`; }
async function findQuotes() {
  await getFF(); const inp = await mountInputs();
  const words = await ensureWords([{ segs: [[S.start, S.end]], dur: S.end - S.start }], inp);
  setStatus(tr('Buscando las frases más potentes…'), null);
  // dividir en oraciones
  const sents = []; let cur = [];
  words.forEach((w, i) => {
    cur.push(w); const next = words[i + 1];
    if (/[.!?…]$/.test(w.w) || !next || next.s - w.e > 0.7) { sents.push(cur); cur = []; }
  });
  const loud = (a, b) => { if (!S.env) return 0.5; let s = 0, c = 0; for (let k = Math.floor(a * A.ENV_HZ); k < b * A.ENV_HZ && k < S.env.length; k++) { s += S.env[k]; c++; } return c ? s / c : 0; };
  const maxL = Math.max(...sents.map(x => loud(x[0].s, x[x.length - 1].e)), 1e-6);
  const L = S.limit, items = sents.map((x, i) => {
    const text = x.map(w => w.w).join(' '), n = x.length, a = x[0].s, b = x[x.length - 1].e;
    let sc = n >= 6 && n <= 40 ? 1 : n < 6 ? n / 6 : 40 / n;
    if (/[!?¡¿]/.test(text)) sc += 0.35; if (QUOTE_WORDS.test(text)) sc += 0.4;
    sc += 0.5 * loud(a, b) / maxL; return { i, a, b, sc };
  });
  // ventana: la oración y las siguientes mientras quepan en el límite
  const wins = items.map(it => {
    let b = it.b, sc = it.sc, j = it.i + 1;
    while (j < items.length && items[j].b - it.a <= L && b - it.a < Math.min(L, 25)) { b = items[j].b; sc += items[j].sc * 0.5; j++; }
    return { a: Math.max(S.start, it.a - 0.2), b: Math.min(S.end, b + 0.4), sc: sc / Math.sqrt(j - it.i) };
  }).filter(w => w.b - w.a >= 4).sort((x, y) => y.sc - x.sc);
  const chosen = [];
  for (const w of wins) { if (chosen.length >= +$('quotesN').value) break; if (chosen.every(c => w.b <= c.a || w.a >= c.b)) chosen.push(w); }
  chosen.sort((x, y) => x.a - y.a);
  S.quoteParts = chosen.map(w => ({ segs: [[w.a, Math.min(w.b, w.a + L)]], dur: Math.min(w.b - w.a, L) })); S.quoteKey = quoteKey();
  updatePlan();
  if (!S.quoteParts.length) throw new Error(tr('no se encontraron frases en el tramo elegido'));
}
$('quotesN').addEventListener('change', updatePlan);

// ---------- lista de productos ----------
$('pasteList').onclick = () => { $('listModal').hidden = false; };
$('listClose').onclick = () => { $('listModal').hidden = true; };
$('listAdd').onclick = () => {
  const lines = $('listText').value.split('\n').map(l => l.trim()).filter(Boolean);
  for (const l of lines) {
    const m = /^(.*?)[,;|\t]\s*(.+)$/.exec(l), name = (m ? m[1] : l).trim(), price = m ? m[2].trim() : '';
    const free = prods.find(p => !p.name && !p.price);
    if (free) { free.name = name; free.price = price; } else prods.push({ photo: null, url: '', name, price });
  }
  $('listModal').hidden = true; $('listText').value = ''; renderProds();
};
$('prodAgenda').onchange = () => { $('prodAgendaBox').hidden = !$('prodAgenda').checked; };
async function scheduleJobInAgenda(job, time) {
  const items = agStore();
  for (let k = 0; k < job.parts.length; k++) {
    const d = new Date(Date.now() + (k + 1) * 864e5), it = { id: 'a' + Math.random().toString(36).slice(2, 9), date: isoDay(d), time, kind: 'novedad', title: `${job.base} · ${tr('parte')} ${k + 1}`, notify: true, job: job.id, index: k };
    await agNotify(it); items.push(it);
  }
  store.set('agenda', items); toast(tr('Programado en la agenda: uno por día.'), 'prodStatus');
}

// ---------- arranque v5 ----------
paintStyles(); paintPro();
if (!store.get('onboarded', false)) { $('obLang').value = LANG; $('onboard').hidden = false; } else applyUse(store.get('uso', 'cut'));

// ---------------- idioma ----------------
const ASR_BY_LANG = { es: 'spanish', en: 'english', pt: 'portuguese' };
function langUI() {
  $('uiLang').value = LANG; $('obLang').value = LANG;
  if (!store.get('estiloActivo', '')) $('asrLang').value = ASR_BY_LANG[LANG] || 'spanish';
  paintPro(); paintStyles(); renderProds();
  if (typeof renderHistory === 'function') try { renderHistory(); } catch (e) {}
}
$('uiLang').onchange = () => setLang($('uiLang').value);
window.addEventListener('langchange', langUI);
langUI();

// ---------------- descargar de un enlace (solo versión completa) ----------------
const DL = NATIVE ? window.capacitorExports.registerPlugin('Downloader') : null;
const DLS = { kind: 'video', file: null, id: '', busy: false };
const SITES = [[/youtu\.?be/, 'YouTube'], [/tiktok/, 'TikTok'], [/instagram/, 'Instagram'], [/facebook|fb\.watch|fb\.com/, 'Facebook'], [/twitter|x\.com/, 'X'], [/vimeo/, 'Vimeo'], [/pinterest|pin\.it/, 'Pinterest'], [/threads/, 'Threads'], [/snapchat/, 'Snapchat'], [/likee/, 'Likee'], [/kwai/, 'Kwai'], [/dailymotion/, 'Dailymotion'], [/twitch/, 'Twitch'], [/reddit/, 'Reddit'], [/soundcloud/, 'SoundCloud']];
const siteOf = u => { for (const [re, n] of SITES) if (re.test(u)) return n; try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const cleanUrl = t => { const m = /https?:\/\/\S+/.exec(t || ''); return m ? m[0].replace(/[)\].,»"']+$/, '') : ''; };
function dlSet(t, r) { $('dlProg').hidden = false; $('dlMsg').textContent = t; if (r != null) $('dlBar').style.width = (r * 100).toFixed(1) + '%'; }
function openDownloader(url) {
  if (!DL) return;
  ['pick', 'setup', 'products', 'creator', 'agenda', 'profile', 'statuses'].forEach(id => { const e = $(id); if (e) e.hidden = true; });
  $('downloader').hidden = false;
  if (url) { $('dlUrl').value = cleanUrl(url) || url; dlInfo(); }
  $('downloader').scrollIntoView({ behavior: 'smooth' });
}
if (DL) DL.available().then(r => { if (r.available) $('openDownloader').hidden = false; }).catch(() => {});
$('openDownloader').onclick = () => openDownloader();
$('dlClose').onclick = () => { $('downloader').hidden = true; $('pick').hidden = false; };
$('dlPaste').onclick = async () => {
  try { const t = await navigator.clipboard.readText(); const u = cleanUrl(t); if (u) { $('dlUrl').value = u; dlInfo(); } else dlSet(tr('No hay un enlace copiado.')); }
  catch { $('dlUrl').focus(); dlSet(tr('Mantén presionado el cuadro y elige «Pegar».')); }
};
$('dlKind').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; DLS.kind = b.dataset.v; $('dlKind').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); $('dlQBox').hidden = DLS.kind === 'audio'; };
$('dlUrl').onchange = () => dlInfo();
let dlInfoSeq = 0;
async function dlInfo() {
  const url = cleanUrl($('dlUrl').value); if (!url || !DL) return;
  const seq = ++dlInfoSeq; $('dlDone').hidden = true; DLS.file = null;
  $('dlInfo').hidden = false; $('dlThumb').removeAttribute('src'); $('dlTitle').textContent = tr('Buscando el video…'); $('dlMeta').textContent = siteOf(url);
  try {
    const r = await DL.info({ url }); if (seq !== dlInfoSeq) return;
    $('dlTitle').textContent = r.title || tr('Video');
    $('dlMeta').textContent = [r.site || siteOf(url), r.uploader, r.duration ? fmt(r.duration) : ''].filter(Boolean).join(' · ');
    if (r.thumbnail) $('dlThumb').src = r.thumbnail;
  } catch (e) { if (seq !== dlInfoSeq) return; $('dlTitle').textContent = tr('No se pudo leer el enlace'); $('dlMeta').textContent = dlError(e); }
}
function dlError(e) {
  const m = String(e && e.message || e || '');
  if (/private|login|log in|sign in|cookies|authentication/i.test(m)) return tr('El video es privado o pide iniciar sesión.');
  if (/unsupported url/i.test(m)) return tr('Este sitio no es compatible o el enlace no es de un video.');
  if (/unable to download|resolve|network|timed out|connection/i.test(m)) return tr('Revisa tu conexión a internet e inténtalo de nuevo.');
  if (/cancelado/.test(m)) return tr('Descarga cancelada.');
  return m.slice(0, 160);
}
$('dlGo').onclick = async () => {
  const url = cleanUrl($('dlUrl').value);
  if (!url) { dlSet(tr('Pega primero el enlace del video.')); return; }
  if (DLS.busy) return; DLS.busy = true; $('dlGo').disabled = true; $('dlCancel').hidden = false; $('dlDone').hidden = true;
  DLS.id = 'd' + Date.now().toString(36);
  dlSet(tr('Descargando…'), 0);
  bg.start(tr('Descargando el video'));
  const sub = await DL.addListener('progress', p => { if (p.id !== DLS.id || p.progress < 0) return; const r = Math.min(1, p.progress / 100); dlSet(`${tr('Descargando…')} ${Math.round(p.progress)}%` + (p.eta > 0 ? ` · ${fmt(p.eta)}` : ''), r); bg.progress(r, ''); });
  try {
    const r = await DL.download({ url, id: DLS.id, audio: DLS.kind === 'audio', maxHeight: +$('dlQuality').value });
    DLS.file = r; dlSet(`${tr('Descargado')}: ${r.name} (${(r.size / 1048576).toFixed(1)} MB)`, 1);
    $('dlDone').hidden = false; $('dlSave').disabled = false; $('dlSave').textContent = tr('💾 Guardar en el teléfono');
    bg.done(tr('Descarga lista'), r.name);
  } catch (e) { dlSet(dlError(e), 0); }
  sub.remove(); bg.stop();
  DLS.busy = false; $('dlGo').disabled = false; $('dlCancel').hidden = true;
};
$('dlCancel').onclick = () => { if (DLS.id) DL.cancel({ id: DLS.id }); };
$('dlCut').onclick = () => { const f = DLS.file; if (!f) return; $('downloader').hidden = true; loadSource({ uri: 'file://' + f.path, name: f.name, mime: f.mime }); };
$('dlSave').onclick = async () => {
  const f = DLS.file; if (!f) return;
  try { await WA.saveToGallery({ path: f.path, name: f.name, mime: f.mime, folder: 'Descargas' }); $('dlSave').textContent = tr('Guardado ✓'); $('dlSave').disabled = true; }
  catch (e) { dlSet(tr('No se pudo guardar') + ': ' + (e.message || e)); }
};

// ---------------- configuración y acerca de ----------------
const APP_VERSION = '6.4';
const ACCENT_NAMES = { aurora: 'Aurora', whatsapp: 'Verde WhatsApp', ocean: 'Océano', violet: 'Violeta', sunset: 'Atardecer', rose: 'Rosa', gold: 'Dorado' };
const UI_DEF = { mode: 'dark', accent: 'aurora', design: 'modern', size: 'md', motion: true, glass: 'mid', swipe: true };
let UI = { ...UI_DEF, ...store.get('ui', {}) };
const mqLight = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
function applyUI() {
  const h = document.documentElement;
  const mode = UI.mode === 'auto' ? (mqLight && mqLight.matches ? 'light' : 'dark') : UI.mode;
  h.dataset.mode = mode;
  if (UI.accent && UI.accent !== 'aurora') h.dataset.accent = UI.accent; else delete h.dataset.accent;
  if (UI.design && UI.design !== 'modern') h.dataset.design = UI.design; else delete h.dataset.design;
  if (UI.size === 'lg') h.dataset.size = 'lg'; else delete h.dataset.size;
  if (UI.motion === false) h.dataset.motion = 'off'; else delete h.dataset.motion;
  if (UI.glass && UI.glass !== 'mid') h.dataset.glass = UI.glass; else delete h.dataset.glass;
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = mode === 'light' ? '#f3f5fa' : '#07090d';
  paintSettings();
}
function saveUI(p) { UI = { ...UI, ...p }; store.set('ui', UI); applyUI(); }
function paintSettings() {
  $('setMode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === UI.mode));
  $('setAccent').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === UI.accent));
  $('setDesign').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.design === UI.design));
  $('setAccentName').textContent = tr(ACCENT_NAMES[UI.accent] || '');
  $('setBig').checked = UI.size === 'lg'; $('setMotion').checked = UI.motion !== false;
  $('setGlass').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === (UI.glass || 'mid')));
  $('setSwipe').checked = UI.swipe !== false;
  $('setLang').value = LANG;
}
if (mqLight && mqLight.addEventListener) mqLight.addEventListener('change', () => { if (UI.mode === 'auto') applyUI(); });
$('setBtn').onclick = () => { paintSettings(); $('setModal').hidden = false; };
$('setClose').onclick = () => { $('setModal').hidden = true; };
$('setModal').onclick = e => { if (e.target === $('setModal')) $('setModal').hidden = true; };
$('setMode').onclick = e => { const b = e.target.closest('[data-v]'); if (b) saveUI({ mode: b.dataset.v }); };
$('setAccent').onclick = e => { const b = e.target.closest('[data-v]'); if (b) saveUI({ accent: b.dataset.v }); };
$('setDesign').onclick = e => { const b = e.target.closest('[data-design]'); if (b) saveUI({ design: b.dataset.design }); };
$('setBig').onchange = () => saveUI({ size: $('setBig').checked ? 'lg' : 'md' });
$('setMotion').onchange = () => saveUI({ motion: $('setMotion').checked });
$('setGlass').onclick = e => { const b = e.target.closest('[data-v]'); if (b) saveUI({ glass: b.dataset.v }); };
$('setSwipe').onchange = () => { saveUI({ swipe: $('setSwipe').checked }); if (S.job) renderResults(); };
$('setLang').onchange = () => setLang($('setLang').value);
$('setPro').onclick = () => { $('setModal').hidden = true; openPro(); };
$('setWelcome').onclick = () => { $('setModal').hidden = true; $('obLang').value = LANG; $('onboard').hidden = false; };
$('setReset').onclick = () => saveUI({ ...UI_DEF });
$('setAbout').onclick = () => { $('setModal').hidden = true; $('aboutVer').textContent = `${tr('Versión')} ${APP_VERSION}` + (NATIVE ? '' : ' · web'); $('aboutModal').hidden = false; };
$('aboutClose').onclick = () => { $('aboutModal').hidden = true; };
$('aboutModal').onclick = e => { if (e.target === $('aboutModal')) $('aboutModal').hidden = true; };
$('aboutShare').onclick = async () => {
  const text = tr('Corta, mejora y publica tus videos y canciones en los estados. Todo se procesa en tu teléfono: tus archivos no se suben a ningún servidor.');
  try { if (navigator.share) await navigator.share({ title: tr('Cortador para Estados'), text }); else { await navigator.clipboard.writeText(text); toast(tr('Texto copiado.')); } } catch {}
};
window.addEventListener('langchange', paintSettings);
applyUI();

// =====================================================================
// v5.4: navegación inferior, editor de cortes, stickers libres, temporada,
// estadísticas, respaldo, modo un toque, accesos directos, ícono, privacidad
// =====================================================================

// ---------------- estadísticas (solo en este teléfono) ----------------
const STATS_KEY = 'stats';
function statAdd(k) {
  const st = store.get(STATS_KEY, { ev: [] });
  st.ev.push([Date.now(), k]); if (st.ev.length > 800) st.ev = st.ev.slice(-800);
  store.set(STATS_KEY, st);
}
const STAT_NAMES = { cut: 'Cortar', montage: 'Montaje al ritmo', collage: 'Collage animado', beforeafter: 'Antes y después', top3: 'Top 3', offer: 'Oferta del día', birthday: 'Cumpleaños', versus: '¿Este o este?', prod: 'Estado de productos', dl: 'Descargar de un enlace', quick: '⚡ Modo un toque' };
function dayKey(t) { const d = new Date(t); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
function renderStats() {
  const ev = store.get(STATS_KEY, { ev: [] }).ev, now = Date.now(), WK = 7 * 864e5;
  const pubs = ev.filter(e => e[1] === 'pub').map(e => e[0]);
  const made = ev.filter(e => e[1] !== 'pub');
  $('stWeek').textContent = pubs.filter(t => now - t < WK).length;
  $('stTotal').textContent = made.length;
  const days = new Set(pubs.map(dayKey)); let streak = 0, d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
  $('stStreak').textContent = streak;
  const weeks = [...Array(8)].map((_, i) => pubs.filter(t => now - t >= (7 - i) * WK && now - t < (8 - i) * WK).length);
  const mx = Math.max(1, ...weeks);
  $('stBars').innerHTML = weeks.map((n, i) => `<div><span>${n || ''}</span><i class="${n ? '' : 'zero'}" style="height:${Math.max(3, n / mx * 80)}%"></i><span>${i === 7 ? tr('Hoy') : '-' + (7 - i) + tr(' sem')}</span></div>`).join('');
  const cnt = {}; made.forEach(e => { cnt[e[1]] = (cnt[e[1]] || 0) + 1; });
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5), tm = top.length ? top[0][1] : 1;
  $('stTop').innerHTML = top.length ? top.map(([k, n]) => `<div class="topUse"><span>${esc(tr(STAT_NAMES[k] || k))}</span><i style="width:${Math.max(6, n / tm * 100)}%"></i><b>${n}</b></div>`).join('')
    : esc(tr('Todavía no hay datos. Crea y publica tus primeros estados.'));
}
{ // registrar uso
  const _pub = publishOne; publishOne = async (...a) => { const r = await _pub(...a); statAdd('pub'); return r; };
  const _run = runCut; runCut = async (...a) => { const ok = await _run(...a); if (ok) statAdd(S.quickRun ? 'quick' : 'cut'); return ok; };
  const watch = (id, key) => { const el = $(id); let last = ''; new MutationObserver(() => { const t = el.textContent; if (t !== last && /^(Listo|Pronto|Done)\b/.test(t)) statAdd(typeof key === 'function' ? key() : key); last = t; }).observe(el, { childList: true, characterData: true, subtree: true }); };
  watch('crStatus', () => CR.mode); watch('prodStatus', 'prod');
  watch('dlMsg', 'dl');
}
$('go').onclick = () => runCut();

// ---------------- barra inferior ----------------
const PANES = ['products', 'creator', 'agenda', 'profile', 'statuses', 'downloader', 'statsCard'];
let NAV_CUR = 'home';
function navMark(k) { NAV_CUR = k; document.querySelectorAll('#bnav [data-nav]').forEach(b => b.classList.toggle('on', b.dataset.nav === k)); }
function goHome() {
  PANES.forEach(id => { $(id).hidden = true; });
  $('setup').hidden = !S.src; $('pick').hidden = !!S.src;
  if (S.job && S.job.parts && S.job.parts.length) $('results').hidden = false;
  renderHistory(); window.scrollTo({ top: 0, behavior: 'smooth' }); navMark('home');
}
$('bnav').onclick = e => {
  const b = e.target.closest('[data-nav]'); if (!b) return;
  const k = b.dataset.nav;
  if (k === 'home') return goHome();
  if (k === 'create') { $('createModal').hidden = false; return; }
  if (k === 'settings') { $('setBtn').click(); return; }
  if (k === 'status') {
    if (!NATIVE) { toast(tr('Ver estados de tus contactos funciona en la app de Android.')); return; }
    navMark('status'); openStatuses(); return;
  }
  if (k === 'hist') {
    PANES.forEach(id => { $(id).hidden = true; });
    renderStats(); renderHistory(); $('statsCard').hidden = false; navMark('hist');
    $('statsCard').scrollIntoView({ behavior: 'smooth' });
  }
};
$('createClose').onclick = () => { $('createModal').hidden = true; };
$('createModal').onclick = e => { if (e.target === $('createModal')) $('createModal').hidden = true; };
$('createGrid').onclick = e => {
  const b = e.target.closest('[data-c]'); if (!b) return;
  $('createModal').hidden = true; navMark('home');
  const c = b.dataset.c;
  if (c === 'cut') { goHome(); if (S.src) $('reset').click(); $('drop').click(); }
  else if (c === 'montage') openCreator('montage');
  else if (c === 'templates') openCreator($('crMode').value === 'montage' ? 'collage' : $('crMode').value);
  else if (c === 'season') { openCreator('collage'); $('seasonBox').scrollIntoView({ behavior: 'smooth' }); }
  else if (c === 'products') $('openProducts').click();
  else if (c === 'download') openDownloader();
  else if (c === 'agenda') openAgenda();
  else if (c === 'ai') openAICenter();
};
if (DL) DL.available().then(r => { if (r.available) document.querySelectorAll('.nativeDl').forEach(x => { x.hidden = false; }); }).catch(() => {});
// ocultar la barra cuando el teclado está abierto
document.addEventListener('focusin', e => { if (e.target.matches('input[type=text],input:not([type]),input[type=url],input[type=tel],textarea')) document.body.classList.add('kbd'); });
document.addEventListener('focusout', () => document.body.classList.remove('kbd'));

// ---------------- editor de cortes ----------------
function planSig() { return [S.src && S.src.name, S.plan, S.start.toFixed(2), S.end.toFixed(2), S.limit, $('condense').checked, $('smart').checked, $('bestN').value].join('|'); }
const CE = { parts: [], playing: -1, media: null, words: null, raf: 0 };
function ceRender() {
  const L = segLen();
  $('ceList').innerHTML = CE.parts.map((p, i) => {
    const one = p.segs.length === 1, [a, b] = p.segs[0], last = p.segs[p.segs.length - 1][1];
    const over = p.dur > L + 0.05;
    return `<div class="ceRow${CE.playing === i ? ' play' : ''}" data-i="${i}">
      <div class="h"><button type="button" data-a="play" aria-label="${esc(tr('Reproducir'))}">${CE.playing === i ? '⏸' : '▶'}</button>${esc(tr('Parte #').replace('#', i + 1))}<span class="d${over ? ' warn' : ''}">${fmt1(p.dur)} s${over ? ' · ' + esc(tr('excede')) : ''}</span></div>
      ${one ? `<div class="t"><div><button type="button" data-a="s-">−</button><span>${fmt1(a)}<small>${esc(tr('Inicio'))}</small></span><button type="button" data-a="s+">+</button></div>
      <div><button type="button" data-a="e-">−</button><span>${fmt1(b)}<small>${esc(tr('Final'))}</small></span><button type="button" data-a="e+">+</button></div></div>`
      : `<p class="muted" style="margin:6px 0 0">${esc(tr('Esta parte junta varios tramos (sin silencios).'))} ${fmt1(a)}–${fmt1(last)}</p>`}
      <div class="a">${one ? `<button type="button" data-a="split">✂️ ${esc(tr('Dividir'))}</button>` : ''}${i < CE.parts.length - 1 ? `<button type="button" data-a="join">🔗 ${esc(tr('Unir con la siguiente'))}</button>` : ''}${CE.parts.length > 1 ? `<button type="button" data-a="del">🗑️ ${esc(tr('Quitar'))}</button>` : ''}</div>
    </div>`;
  }).join('');
}
function ceFix(i) { const p = CE.parts[i]; p.dur = p.segs.reduce((s, [a, b]) => s + b - a, 0); }
const CE_UNDO = [];
function cePush() { CE_UNDO.push(JSON.stringify(CE.parts)); if (CE_UNDO.length > 40) CE_UNDO.shift(); $('ceUndo').disabled = false; $('ceUndo').textContent = `↶ ${tr('Deshacer')} (${CE_UNDO.length})`; }
$('ceUndo').onclick = () => { if (!CE_UNDO.length) return; CE.parts = JSON.parse(CE_UNDO.pop()); ceStop(); ceRender(); $('ceUndo').disabled = !CE_UNDO.length; $('ceUndo').textContent = CE_UNDO.length ? `↶ ${tr('Deshacer')} (${CE_UNDO.length})` : `↶ ${tr('Deshacer')}`; };
$('ceList').onclick = e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const i = +b.closest('[data-i]').dataset.i, p = CE.parts[i], a = b.dataset.a, step = 0.5;
  if (a !== 'play') cePush();
  const prevEnd = i > 0 ? CE.parts[i - 1].segs[CE.parts[i - 1].segs.length - 1][1] : 0;
  const nextStart = i < CE.parts.length - 1 ? CE.parts[i + 1].segs[0][0] : S.src.duration;
  if (a === 'play') return cePlay(i);
  if (a === 's-') p.segs[0][0] = Math.max(prevEnd, p.segs[0][0] - step);
  if (a === 's+') p.segs[0][0] = Math.min(p.segs[0][1] - 1, p.segs[0][0] + step);
  if (a === 'e-') p.segs[0][1] = Math.max(p.segs[0][0] + 1, p.segs[0][1] - step);
  if (a === 'e+') p.segs[0][1] = Math.min(nextStart, p.segs[0][1] + step);
  if (a === 'split') { const [s0, e0] = p.segs[0], m = (s0 + e0) / 2; CE.parts.splice(i, 1, { segs: [[s0, m]], dur: 0 }, { segs: [[m, e0]], dur: 0 }); ceFix(i + 1); }
  if (a === 'join') { const q = CE.parts[i + 1]; const ls = p.segs[p.segs.length - 1]; if (q.segs[0][0] - ls[1] < 0.05) { ls[1] = q.segs[0][1]; p.segs.push(...q.segs.slice(1)); } else p.segs.push(...q.segs); CE.parts.splice(i + 1, 1); }
  if (a === 'del') CE.parts.splice(i, 1);
  if (CE.parts[i]) ceFix(i);
  ceStop(); ceRender();
};
function ceStop() { if (CE.media) CE.media.pause(); cancelAnimationFrame(CE.raf); CE.playing = -1; $('ceCap').textContent = ''; }
function cePlay(i) {
  if (CE.playing === i) { ceStop(); ceRender(); return; }
  ceStop(); CE.playing = i; ceRender();
  const m = CE.media, p = CE.parts[i]; let k = 0;
  m.currentTime = p.segs[0][0]; m.play().catch(() => {});
  const tick = () => {
    if (CE.playing !== i) return;
    const t = m.currentTime, seg = p.segs[k];
    if (t >= seg[1] - 0.03) { k++; if (k >= p.segs.length) { ceStop(); ceRender(); return; } m.currentTime = p.segs[k][0]; }
    if (CE.words) {
      const near = CE.words.filter(w => w.s >= t - 1.6 && w.s <= t + 0.25).slice(-7);
      $('ceCap').innerHTML = near.map(w => (t >= w.s && t < (w.e || w.s + 0.4)) ? `<em>${esc(w.w || w.text || '')}</em>` : esc(w.w || w.text || '')).join(' ');
    }
    CE.raf = requestAnimationFrame(tick);
  };
  CE.raf = requestAnimationFrame(tick);
}
$('cutEdBtn').onclick = () => {
  if (!S.src) return;
  if (S.plan === 'quotes' && !(S.quoteParts && S.quoteKey === quoteKey())) { toast(tr('Primero toca «Cortar» para que la app elija las frases; luego podrás ajustarlas.')); return; }
  const parts = planParts(); if (!parts.length) { toast(tr('El tramo elegido está vacío.')); return; }
  CE.parts = parts.map(p => ({ segs: p.segs.map(x => [...x]), dur: p.dur }));
  const src = $('preview').firstElementChild; CE.media = src ? src.cloneNode() : null;
  if (CE.media) { CE.media.removeAttribute('controls'); CE.media.muted = false; CE.media.playsInline = true; $('ceStage').replaceChildren(CE.media); }
  CE.words = null; $('ceWords').hidden = !$('captions').checked || !S.hasAudio; $('ceMsg').textContent = '';
  CE_UNDO.length = 0; $('ceUndo').disabled = true; $('ceUndo').textContent = `↶ ${tr('Deshacer')}`;
  ceRender(); $('cutEd').hidden = false;
};
$('ceWords').onclick = async () => {
  if (S.busy) return; $('ceWords').disabled = true;
  try {
    $('ceMsg').textContent = tr('Escuchando el audio…');
    await getFF(); const inp = await mountInputs();
    const all = await ensureWords([{ segs: [[S.start, S.end]], dur: S.end - S.start }], inp);
    CE.words = all.map(w => ({ s: w.s ?? w.start, e: w.e ?? w.end, w: (w.w ?? w.text ?? w.word ?? '').trim() }));
    $('ceMsg').textContent = tr('Listo: toca ▶ en una parte.'); $('prog').hidden = true;
  } catch (e) { $('ceMsg').textContent = String(e.message || e).slice(0, 120); }
  $('ceWords').disabled = false;
};
$('ceSave').onclick = () => { ceStop(); S.manual = { sig: planSig(), parts: CE.parts.map(p => ({ segs: p.segs.map(x => [...x]), dur: p.dur })) }; $('cutEd').hidden = true; updatePlan(); };
$('ceReset').onclick = () => { ceStop(); S.manual = null; $('cutEd').hidden = true; updatePlan(); };
$('ceClose').onclick = () => { ceStop(); $('cutEd').hidden = true; };
{ const _up = updatePlan; updatePlan = (...a) => { const r = _up(...a); $('cutEdNote').textContent = S.manual && S.manual.sig === planSig() ? tr('Cortes ajustados a mano') : ''; return r; }; }

// ---------------- stickers libres ----------------
const FREE_PACK = [['emo', '🔥'], ['emo', '❤️'], ['emo', '😍'], ['emo', '😂'], ['emo', '👉'], ['emo', '👇'], ['emo', '⭐'], ['emo', '✅'], ['emo', '🎉'], ['emo', '💯'], ['emo', '🛒'], ['emo', '📦'], ['emo', '🎁'], ['emo', '😱'],
  ['lbl', 'NUEVO'], ['lbl', 'OFERTA'], ['lbl', 'AGOTADO'], ['lbl', '-20%'], ['lbl', '2x1'], ['lbl', 'ENVÍO GRATIS'], ['lbl', 'Escríbeme'], ['lbl', 'Últimas unidades']];
const STK = { sel: -1, W: 0, H: 0 };
$('stkPack').innerHTML = FREE_PACK.map(([k, t], i) => `<button type="button" class="${k === 'lbl' ? 'lbl' : ''}" data-p="${i}">${esc(t)}</button>`).join('');
$('useFree').onchange = () => { $('freeBox').hidden = !$('useFree').checked; if ($('useFree').checked && !S.free.length) openStk(); updateUI(); updatePlan(); };
$('freeEdit').onclick = () => openStk();
function freeCount() { $('freeCount').textContent = S.free.length ? tr('# stickers').replace('#', S.free.length) : ''; }
function stkSizes() {
  const [W, H] = S.src ? outDims() : [720, 1280];
  const maxW = Math.min($('stkModal').querySelector('.mbox').clientWidth - 32, 420), maxH = window.innerHeight * 0.5;
  const sc = Math.min(maxW / W, maxH / H); STK.W = Math.round(W * sc); STK.H = Math.round(H * sc); STK.ow = W; STK.oh = H;
  const st = $('stkStage'); st.style.width = STK.W + 'px'; st.style.height = STK.H + 'px';
  const c = $('stkBg'); c.width = STK.W; c.height = STK.H; const g = c.getContext('2d');
  g.fillStyle = '#16181d'; g.fillRect(0, 0, STK.W, STK.H);
  const m = $('preview').firstElementChild;
  if (m && m.videoWidth) { const r = Math.min(STK.W / m.videoWidth, STK.H / m.videoHeight), w = m.videoWidth * r, h = m.videoHeight * r; try { g.drawImage(m, (STK.W - w) / 2, (STK.H - h) / 2, w, h); } catch {} }
  else if (S.cover) { /* portada de canción: se ve en el resultado */ }
}
function stkPaint() {
  $('stkLayer').innerHTML = '';
  S.free.forEach((f, i) => {
    const el = document.createElement('div'); el.className = 'stk' + (i === STK.sel ? ' sel' : ''); el.dataset.i = i;
    // se dibuja a tamaño real de salida (u = lado corto / 720) y se muestra reducido
    const k = STK.W / STK.ow, u = Math.min(STK.ow, STK.oh) / 720, sc = (f.s || 1) * u, c = document.createElement('canvas');
    let cw, ch;
    if (f.k === 'lbl') { const g0 = c.getContext('2d'); g0.font = `900 ${44 * sc}px Rubik, sans-serif`; cw = Math.ceil(g0.measureText(tr(f.t)).width + 90 * sc); ch = Math.ceil(120 * sc); }
    else { cw = ch = Math.ceil(150 * sc); }
    c.width = cw; c.height = ch;
    // drawFree usa u del lienzo: se compensa para conservar el tamaño real
    drawFree(c.getContext('2d'), cw, ch, { ...f, x: 0.5, y: 0.5, s: (f.s || 1) * u * 720 / Math.min(cw, ch) }, profile().accent);
    c.style.width = cw * k + 'px'; c.style.height = ch * k + 'px';
    el.appendChild(c); el.style.left = f.x * 100 + '%'; el.style.top = f.y * 100 + '%';
    $('stkLayer').appendChild(el);
  });
  $('stkSize').value = STK.sel >= 0 ? S.free[STK.sel].s : 1; $('stkDel').disabled = STK.sel < 0;
  freeCount();
}
function openStk() { $('stkModal').hidden = false; requestAnimationFrame(() => { stkSizes(); stkPaint(); }); }
$('stkPack').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const [k, t] = FREE_PACK[+b.dataset.p]; S.free.push({ k, t, x: 0.5, y: 0.35 + Math.random() * 0.2, s: k === 'lbl' ? 1 : 1.2 }); STK.sel = S.free.length - 1; stkPaint(); };
$('stkLayer').addEventListener('pointerdown', e => {
  const el = e.target.closest('.stk'); if (!el) { STK.sel = -1; stkPaint(); return; }
  const i = +el.dataset.i; STK.sel = i; const r = $('stkStage').getBoundingClientRect();
  el.setPointerCapture(e.pointerId); document.querySelectorAll('.stk').forEach(x => x.classList.toggle('sel', x === el)); $('stkSize').value = S.free[i].s; $('stkDel').disabled = false;
  const move = ev => { S.free[i].x = Math.min(0.98, Math.max(0.02, (ev.clientX - r.left) / r.width)); S.free[i].y = Math.min(0.98, Math.max(0.02, (ev.clientY - r.top) / r.height)); el.style.left = S.free[i].x * 100 + '%'; el.style.top = S.free[i].y * 100 + '%'; };
  const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); store.set('free', S.free); };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
});
$('stkSize').oninput = () => { if (STK.sel < 0) return; S.free[STK.sel].s = +$('stkSize').value; stkPaint(); };
$('stkDel').onclick = () => { if (STK.sel < 0) return; S.free.splice(STK.sel, 1); STK.sel = -1; stkPaint(); };
$('stkClear').onclick = () => { S.free = []; STK.sel = -1; stkPaint(); };
$('stkOk').onclick = () => { store.set('free', S.free); $('stkModal').hidden = true; if (!S.free.length) { $('useFree').checked = false; $('freeBox').hidden = true; } freeCount(); updateUI(); updatePlan(); };
freeCount();

// ---------------- plantillas de temporada ----------------
const SEASONS = [
  { id: 'navidad', ico: '🎄', name: 'Navidad', mode: 'collage', text: '¡Feliz Navidad!', music: 'navidena' },
  { id: 'anonuevo', ico: '🎆', name: 'Año Nuevo', mode: 'collage', text: '¡Feliz Año Nuevo!', music: 'electronica' },
  { id: 'blackfriday', ico: '🖤', name: 'Black Friday', mode: 'offer', text: 'BLACK FRIDAY', count: 'Solo este fin de semana', badge: '-20%', music: 'urbana' },
  { id: 'madre', ico: '💐', name: 'Día de la Madre', mode: 'collage', text: '¡Feliz Día, Mamá!', music: 'romantica' },
  { id: 'padre', ico: '👔', name: 'Día del Padre', mode: 'collage', text: '¡Feliz Día, Papá!', music: 'relajada' },
  { id: 'amor', ico: '💕', name: 'Amor y Amistad', mode: 'collage', text: 'Feliz Amor y Amistad', music: 'romantica' },
  { id: 'halloween', ico: '🎃', name: 'Halloween', mode: 'versus', text: '¿Truco o dulce?', music: 'electronica' },
  { id: 'regreso', ico: '🎒', name: 'Regreso a clases', mode: 'offer', text: 'Regreso a clases', count: 'Solo hoy', badge: 'NUEVO', music: 'alegre' }
];
$('seasons').innerHTML = SEASONS.map(x => `<button type="button" data-s="${x.id}">${x.ico} ${esc(x.name)}</button>`).join('');
$('seasons').onclick = async e => {
  const b = e.target.closest('[data-s]'); if (!b) return;
  const x = SEASONS.find(y => y.id === b.dataset.s);
  $('seasons').querySelectorAll('button').forEach(y => y.classList.toggle('on', y === b));
  CR.mode = x.mode; $('crMode').value = x.mode; $('crModeBox').hidden = false; crUI();
  $('crText').value = tr(x.text);
  if (x.count) $('crCount').value = tr(x.count);
  if (x.badge != null) $('crBadge').value = x.badge;
  try {
    $('crSongName').textContent = tr('Componiendo…');
    const M = await import('./musicgen.js');
    const r = await M.generateTrack(x.music, Math.max(20, +$('crDur').value + 5), Date.now());
    CR.song = { file: new File([r.blob], `musica-${x.id}.wav`, { type: 'audio/wav' }), name: `${tr('Música')} · ${tr(x.name)}` };
    $('crSongName').textContent = CR.song.name; $('crChorus').checked = false;
  } catch (err) { $('crSongName').textContent = ''; }
};

// ---------------- modo un toque ----------------
$('quickMode').checked = store.get('quick', false);
$('quickMode').onchange = () => store.set('quick', $('quickMode').checked);
{
  const _load = loadSource;
  loadSource = async (...a) => {
    const r = await _load(...a);
    if (!$('quickMode').checked || !S.src) return r;
    S.manual = null;
    if (S.src.kind === 'video') { if (S.hasAudio && isPro()) $('enhance').checked = true; $('smart').checked = true; }
    updateUI(); updatePlan();
    toast(tr('⚡ Modo un toque: preparando tus estados…'));
    S.quickRun = true;
    try { if (S.analyzing) await S.analyzing; const ok = await runCut(); if (ok && S.job && S.job.parts.length) setTimeout(() => $('queueBtn').hidden ? publishOne(0).catch(() => {}) : $('queueBtn').click(), 400); }
    finally { S.quickRun = false; }
    return r;
  };
}

// ---------------- copia de seguridad ----------------
$('bkExport').onclick = async () => {
  const data = { app: 'cortador-estados', v: APP_VERSION, date: new Date().toISOString(), data: {} };
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k === 'hist' || k.startsWith('hist')) continue; data.data[k] = localStorage.getItem(k); }
  const name = `cortador-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  try {
    if (NATIVE) {
      const path = await writeNative(blob, 'respaldo', name);
      await WA.shareFiles({ paths: [path], mime: 'application/json', chooser: true });
    } else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }
    $('bkMsg').textContent = tr('Copia creada: #').replace('#', name);
  } catch (e) { $('bkMsg').textContent = String(e.message || e); }
};
$('bkImport').onclick = () => $('bkFile').click();
$('bkFile').onchange = async () => {
  const f = $('bkFile').files[0]; $('bkFile').value = ''; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j || j.app !== 'cortador-estados' || !j.data) throw new Error(tr('Este archivo no es una copia de la app.'));
    for (const [k, v] of Object.entries(j.data)) if (typeof v === 'string') localStorage.setItem(k, v);
    $('bkMsg').textContent = tr('Copia restaurada. Reiniciando…'); setTimeout(() => location.reload(), 900);
  } catch (e) { $('bkMsg').textContent = String(e.message || e); }
};
$('setWipe').onclick = () => {
  $('setWipe').textContent = $('setWipe').dataset.sure ? tr('Borrando…') : tr('¿Seguro? Toca otra vez para borrar');
  if (!$('setWipe').dataset.sure) { $('setWipe').dataset.sure = '1'; setTimeout(() => { delete $('setWipe').dataset.sure; $('setWipe').textContent = tr('Borrar todos mis datos'); }, 4000); return; }
  try { localStorage.clear(); } catch {}
  if (NATIVE) WA.deletePath({ path: 'history' }).catch(() => {});
  location.reload();
};

// ---------------- privacidad, estadísticas y contraste en ajustes ----------------
$('setPriv').onclick = () => { $('setModal').hidden = true; $('privModal').hidden = false; };
$('privClose').onclick = () => { $('privModal').hidden = true; };
$('setStats').onclick = () => { $('setModal').hidden = true; document.querySelector('#bnav [data-nav=hist]').click(); };
$('setContrast').checked = !!UI.contrast;
$('setContrast').onchange = () => { saveUI({ contrast: $('setContrast').checked }); };
{ const _apply = applyUI; applyUI = () => { _apply(); if (UI.contrast) document.documentElement.dataset.contrast = 'high'; else delete document.documentElement.dataset.contrast; $('setContrast').checked = !!UI.contrast; }; applyUI(); }

// ---------------- ícono según el color ----------------
$('setIcon').onclick = async () => {
  try { await WA.setIcon({ name: UI.accent || 'aurora' }); toast(tr('Ícono cambiado.')); }
  catch (e) { toast(String(e.message || e)); }
};

// ---------------- accesos directos y widget ----------------
function runShortcut(a) {
  if (!a) return;
  $('createModal').hidden = true; $('setModal').hidden = true;
  if (a === 'cut') { goHome(); if (S.src) $('reset').click(); setTimeout(() => $('drop').click(), 300); }
  else if (a === 'download') openDownloader();
  else if (a === 'statuses') openStatuses();
  else if (a === 'products') $('openProducts').click();
  else if (a === 'create') $('createModal').hidden = false;
}

// ---------------- estilos de collage ----------------
var CL = { style: store.get('clStyle', 'mosaic') };
function clPaint() {
  $('clStyles').innerHTML = Object.entries(COLLAGE_STYLES).map(([k, v]) => `<button type="button" data-cl="${k}" class="${k === CL.style ? 'on' : ''}">${v.ico} ${esc(tr(v.name))}</button>`).join('');
  $('clHint').textContent = tr(COLLAGE_STYLES[CL.style].hint);
}
$('clStyles').onclick = e => { const b = e.target.closest('[data-cl]'); if (!b) return; CL.style = b.dataset.cl; store.set('clStyle', CL.style); clPaint(); };
$('crAutoMusic').checked = store.get('autoMusic', true);
$('crAutoMusic').onchange = () => store.set('autoMusic', $('crAutoMusic').checked);
clPaint();

{ const resetAuto = () => { if (CR.song && CR.song.auto) { CR.song = null; $('crSongName').textContent = tr('Sin canción'); } };
  $('crDur').addEventListener('change', resetAuto); $('crMode').addEventListener('change', resetAuto); $('crAdd').addEventListener('click', resetAuto); $('crText').addEventListener('change', resetAuto); }

// =====================================================================
// IA: plugins, doblaje, momentos por imagen, máscaras, ajustes de modelos
// =====================================================================
const MAI = NATIVE ? window.capacitorExports.registerPlugin('MusicAI') : null;
const HTTP = NATIVE ? window.capacitorExports.registerPlugin('CapacitorHttp') : null;

// ---------- momentos por imagen ----------
function blendVisual(score, s, vis) {
  const mx = Math.max(1e-6, ...score), out = score.map(x => x / mx);
  const vmn = Math.min(...vis.scores), vmx = Math.max(...vis.scores), span = Math.max(1e-6, vmx - vmn);
  for (let i = 0; i < out.length; i++) {
    const t = s + i + 0.5; let best = 0, bd = 1e9;
    vis.times.forEach((vt, k) => { const d = Math.abs(vt - t); if (d < bd) { bd = d; best = k; } });
    out[i] = 0.55 * out[i] + 0.45 * (vis.scores[best] - vmn) / span;
  }
  return out;
}
async function computeVisual() {
  if (!S.src || S.src.kind !== 'video') return;
  const media = $('preview').firstElementChild; if (!media) return;
  const key = S.src.name + S.src.size;
  if (S.vis && S.vis.key === key) return;
  $('visMsg').textContent = tr('La IA está mirando el video…');
  try {
    const r = await AI.visualScores(media.currentSrc || media.src, [0, S.src.duration], { maxFrames: 80, onProgress: (q, ph) => { $('visMsg').textContent = (ph === 'model' ? tr('Descargando el modelo de visión… #') : tr('La IA está mirando el video… #')).replace('#', Math.round(q * 100) + '%'); } });
    S.vis = { key, ...r }; $('visMsg').textContent = tr('Listo: la IA ya vio el video.'); updatePlan();
  } catch (e) { $('visMsg').textContent = tr('No se pudo analizar la imagen: #').replace('#', e.message || e); $('visAi').checked = false; }
}
$('visAi').onchange = () => { if ($('visAi').checked) computeVisual(); else { $('visMsg').textContent = ''; updatePlan(); } };
{ const _ui = updateUI; updateUI = (...a) => { const r = _ui(...a); $('visAiRow').hidden = !(S.src && S.src.kind === 'video' && (S.plan === 'best' || S.plan === 'clip')); return r; }; }
{ const _run = runCut; runCut = async (...a) => { if ($('visAi').checked && (S.plan === 'best' || S.plan === 'clip')) await computeVisual(); return _run(...a); }; }

// ---------- doblaje ----------
function dubSentences(words, segs) {
  const ws = []; for (const x of words) { const s = srcToPart(segs, x.s); if (s != null) ws.push({ w: x.w, s, e: srcToPart(segs, Math.min(x.e, x.s + 1.5)) ?? s + 0.3 }); }
  const out = []; let cur = [];
  const close = () => { if (cur.length) out.push({ s: cur[0].s, e: cur[cur.length - 1].e, text: cur.map(w => w.w).join(' ').replace(/\s+([,.!?;:])/g, '$1').trim() }); cur = []; };
  for (const w of ws) { const prev = cur[cur.length - 1]; if (cur.length && (w.s - prev.e > 0.7 || /[.!?…]$/.test(prev.w) || cur.length >= 16 || w.e - cur[0].s > 7)) close(); cur.push(w); }
  close(); return out.filter(x => x.text.length > 1);
}
async function prepareDub(parts, words) {
  const per = parts.map(p => dubSentences(words, p.segs));
  const texts = [...new Set(per.flat().map(x => x.text))];
  const from = LANG2[$('asrLang').value] || 'es', to = $('dubTo').value;
  let map = {};
  if (texts.length && from !== to) {
    setStatus(tr('Traduciendo para el doblaje…'), null);
    let out = null;
    if (gemKey()) { try { out = await AI.geminiTranslate(gemKey(), texts, from, to); } catch (e) { console.warn(e); } }
    if (!out) out = (await WA.translate({ texts, from, to })).texts;
    map = Object.fromEntries(texts.map((t, i) => [t, out[i]]));
  }
  return { parts: per.map(list => list.map(x => ({ ...x, tr: map[x.text] || x.text }))), voice: $('dubVoice').value };
}
async function speakSamples(text, voice) {
  if (voice.startsWith('gem:')) {
    try { const r = await AI.geminiSpeak(gemKey(), text, voice.slice(4)); return { data: r.samples, rate: r.rate }; }
    catch (e) { if (e.code !== 429) throw e; voice = 'nat:' + (AI.NAT_VOICES[$('dubTo').value] || AI.NAT_VOICES.en)[0][0]; toast(tr('Gemini: # Uso una voz natural del teléfono.').replace('#', e.message + '.')); }
  }
  if (voice.startsWith('nat:')) { const r = await AI.natSpeak(text, voice.slice(4), 1, q => setStatus(tr('Descargando las voces naturales… #').replace('#', Math.round(q * 100) + '%'), null)); return { data: r.samples, rate: r.rate }; }
  const r = await WA.ttsSpeak({ text, voice: voice || null, rate: 1 });
  const buf = await (await fetch(fileSrc(r.path) + '?r=' + Date.now())).arrayBuffer();
  const ab = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buf);
  return { data: ab.getChannelData(0), rate: ab.sampleRate };
}
async function dubPass(inName, list, dur, outName) {
  const SRd = 44100, ctx = new OfflineAudioContext(1, Math.ceil(SRd * (dur + 0.5)), SRd);
  const spans = [];
  for (let k = 0; k < list.length; k++) {
    const x = list[k], next = list[k + 1], slot = Math.max(0.6, (next ? next.s : dur) - x.s - 0.05);
    const v = await speakSamples(x.tr, ensureDubVoice());
    const b = ctx.createBuffer(1, v.data.length, v.rate); b.copyToChannel(v.data, 0);
    const src = ctx.createBufferSource(); src.buffer = b;
    const len = v.data.length / v.rate, rate = Math.min(1.3, Math.max(1, len / slot)); src.playbackRate.value = rate;
    src.connect(ctx.destination); src.start(Math.max(0, x.s));
    spans.push([Math.max(0, x.s), Math.min(dur, x.s + len / rate)]);
  }
  const out = await ctx.startRendering();
  await ff.writeFile('dub.wav', AI.wavMono(out.getChannelData(0), SRd));
  const inside = spans.map(([a, b]) => `between(t,${a.toFixed(2)},${(b + 0.15).toFixed(2)})`).join('+') || '0';
  const F = 'aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo';
  const d = await probeDur(inName), hasA = /Stream #\d+:\d+.*Audio:/.test(lastLog.join('\n'));
  const g = hasA ? `[0:a]${F},volume='0.55-0.4*gt(${inside},0)':eval=frame[bed];[1:a]${F},apad[vv];[bed][vv]amix=inputs=2:duration=first:normalize=0,${F}[aout]` : `[1:a]${F},apad[aout]`;
  try { await run(['-i', inName, '-i', 'dub.wav', '-filter_complex', g, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', ...AENC, '-t', String(d), '-movflags', '+faststart', outName], d); }
  finally { await ff.deleteFile('dub.wav').catch(() => {}); }
}
function ensureDubVoice() { return $('dubVoice').value || ''; }
function fillDubVoices() {
  const to = $('dubTo').value, keep = $('dubVoice').value;
  $('dubVoice').innerHTML = (gemKey() ? AI.GEM_VOICES.map(([id, n]) => `<option value="gem:${id}">🌟 Gemini · ${esc(n)}</option>`).join('') : '') + (AI.NAT_VOICES[to] || []).map(([id, n]) => `<option value="nat:${id}">✨ ${esc(n)}</option>`).join('') + `<option value="">${esc(tr('Voz del teléfono'))}</option>`;
  if ([...$('dubVoice').options].some(o => o.value === keep)) $('dubVoice').value = keep;
}
$('dubTo').onchange = fillDubVoices;
$('useDub').onchange = () => { $('dubBox').hidden = !$('useDub').checked; if ($('useDub').checked && !$('dubVoice').options.length) fillDubVoices(); };
$('dubTo').value = LANG === 'en' ? 'es' : 'en'; fillDubVoices();

// ---------- máscaras de persona más estables ----------
function refineMasks(all, w, h) {
  const px = w * h, n = Math.floor(all.length / px); if (!n) return;
  const prev = new Float32Array(px);
  for (let k = 0; k < n; k++) {
    const o = k * px;
    for (let i = 0; i < px; i++) {
      let m = all[o + i] / 255;
      m = k ? 0.65 * m + 0.35 * prev[i] : m;            // suavizado en el tiempo: menos parpadeo
      prev[i] = m;
      const c = Math.max(0, Math.min(1, (m - 0.3) / 0.4)); // bordes más definidos
      all[o + i] = Math.round(c * c * (3 - 2 * c) * 255);
    }
  }
}

// ---------- ajustes de IA ----------
function gemKey() { return store.get('gemKey', ''); }
$('gemKey').value = gemKey();
$('gemSave').onclick = () => { store.set('gemKey', $('gemKey').value.trim()); $('gemMsg').textContent = tr('Clave guardada.'); fillVoices(); fillDubVoices(); $('idAi').hidden = !$('gemKey').value.trim() && $('idAi').hidden; };
$('gemTest').onclick = async () => {
  const k = $('gemKey').value.trim(); if (!k) { $('gemKey').focus(); return; }
  store.set('gemKey', k); $('gemMsg').textContent = tr('Probando…');
  try {
    const r = await AI.geminiSpeak(k, tr('Hola, así suena la voz.'), 'Kore');
    const a = new Audio(URL.createObjectURL(new Blob([r.wav], { type: 'audio/wav' }))); a.play().catch(() => {});
    $('gemMsg').textContent = tr('¡Funciona! Ya puedes elegir las voces Gemini.'); fillVoices(); fillDubVoices();
  } catch (e) {
    if (e.code === 429) $('gemMsg').textContent = tr('La clave funciona, pero hoy ya se usó el límite gratuito de voces. Las ideas con IA sí siguen disponibles.');
    else $('gemMsg').textContent = tr('No funcionó: #').replace('#', e.message || e);
  }
};
async function paintModels() {
  const st = await aiStates();
  const ready = AIM.filter(m => !m.online && st[m.k]).length, total = AIM.filter(m => !m.online).length;
  $('aiModels').textContent = tr('# de # modelos descargados').replace('#', ready).replace('#', total);
}
$('setOpenAI').onclick = () => { $('setModal').hidden = true; openAICenter(); };
$('setBtn').addEventListener('click', paintModels);

async function nativeUpscale(file, onP) {
  const path = await writeNative(file, 'ia', `in_${Date.now()}.jpg`);
  const sub = await MAI.addListener('progress', e => { if (e.phase === 'upscale') onP && onP(e.progress); });
  try {
    const r = await MAI.upscale({ path, maxSide: 512, outMax: 1600 });
    const bytes = await (await fetch(fileSrc(r.path) + '?r=' + Date.now())).arrayBuffer();
    return new File([bytes], (file.name || 'foto').replace(/\.\w+$/, '') + '-ia.jpg', { type: 'image/jpeg' });
  } finally { sub.remove(); }
}

// ---------------- resultados: crear otro sin tener que bajar hasta el final ----------------
function resContext() { return !$('creator').hidden ? 'creator' : !$('products').hidden ? 'products' : 'cut'; }
function paintResActs() {
  const c = resContext();
  const nw = { cut: '✂️ Cortar otro archivo', creator: '➕ Crear otro video', products: '➕ Crear otro estado' }[c];
  const rd = { cut: '⚙️ Cambiar ajustes y volver a cortar', creator: '⚙️ Cambiar y volver a crear', products: '⚙️ Cambiar y volver a crear' }[c];
  ['resNew', 'resNew2'].forEach(id => { $(id).textContent = tr(nw); }); ['resRedo', 'resRedo2'].forEach(id => { $(id).textContent = tr(rd); });
}
function resNew() {
  const c = resContext(); $('results').hidden = true;
  if (c === 'cut') { S.busy = false; $('reset').click(); window.scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => $('drop').click(), 250); }
  else if (c === 'creator') { CR.items = []; if (CR.song && CR.song.auto) { CR.song = null; $('crSongName').textContent = tr('Sin canción'); } crRender(); $('crProg').hidden = true; $('creator').scrollIntoView({ behavior: 'smooth' }); }
  else { $('prodProg').hidden = true; $('products').scrollIntoView({ behavior: 'smooth' }); }
}
function resRedo() {
  const c = resContext();
  const el = c === 'cut' ? $('setup') : $(c);

  el.scrollIntoView({ behavior: 'smooth' });
}
['resNew', 'resNew2'].forEach(id => { $(id).onclick = resNew; });
['resRedo', 'resRedo2'].forEach(id => { $(id).onclick = resRedo; });
{ const _rr = renderResults; renderResults = (...a) => { const r = _rr(...a); paintResActs(); setTimeout(() => $('results').scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); return r; }; }
window.addEventListener('langchange', () => { if (!$('results').hidden) paintResActs(); });


// ======================= v5.9: gestos para deslizar =======================
// --- carrusel de partes: desliza para pasar de una parte a otra ---
const PC = { i: 0, chain: false };
function partsEls() { return [...$('parts').querySelectorAll('.part')]; }
function partsCarousel() { return $('parts').classList.contains('carousel'); }
function paintPartsBar() {
  const els = partsEls(), n = els.length;
  $('partsPos').textContent = `${PC.i + 1} / ${n}`;
  $('partsDots').innerHTML = n <= 24 ? els.map((_, k) => `<i class="${k === PC.i ? 'on' : ''}"></i>`).join('') : '';
  els.forEach((e, k) => e.classList.toggle('cur', k === PC.i && partsCarousel()));
  $('partsPos').hidden = $('partsDots').hidden = !partsCarousel();
  $('partsView').textContent = partsCarousel() ? '▦' : '⇆';
  $('partsView').setAttribute('aria-label', tr(partsCarousel() ? 'Ver en cuadrícula' : 'Ver una por una'));
}
function goPart(i, smooth = true) {
  const els = partsEls(); if (!els.length) return;
  i = Math.max(0, Math.min(els.length - 1, i));
  if (!partsCarousel()) { els[i].scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' }); PC.i = i; paintPartsBar(); return; }
  const box = $('parts'), el = els[i];
  box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.clientWidth) / 2, behavior: smooth && UI.motion !== false ? 'smooth' : 'auto' });
  PC.i = i; paintPartsBar();
}
function setupPartsCarousel() {
  const n = partsEls().length, box = $('parts');
  const on = n > 1 && UI.swipe !== false && !UI.partsGrid;
  box.classList.toggle('carousel', on);
  $('partsBar').hidden = n < 2;
  $('swipeHint').hidden = !(on && !store.get('swipeHintSeen', false));
  PC.i = 0; PC.chain = false; $('playChain').textContent = tr('▶ Ver seguidas');
  box.scrollLeft = 0; paintPartsBar();
  box.querySelectorAll('video').forEach(v => {
    v.addEventListener('play', () => { box.querySelectorAll('video').forEach(o => { if (o !== v) o.pause(); }); PC.i = +v.dataset.i; paintPartsBar(); });
    v.addEventListener('ended', () => {
      if (!PC.chain) return;
      const k = +v.dataset.i + 1, nx = box.querySelector(`video[data-i="${k}"]`);
      if (!nx) { PC.chain = false; $('playChain').textContent = tr('▶ Ver seguidas'); return; }
      goPart(k); try { nx.currentTime = 0; } catch {} nx.play().catch(() => {});
    });
  });
}
let pcT = 0;
$('parts').addEventListener('scroll', () => {
  if (!partsCarousel()) return;
  clearTimeout(pcT);
  pcT = setTimeout(() => {
    const box = $('parts'), mid = box.scrollLeft + box.clientWidth / 2, els = partsEls();
    let best = 0, bd = 1e9; els.forEach((e, k) => { const d = Math.abs(e.offsetLeft + e.clientWidth / 2 - mid); if (d < bd) { bd = d; best = k; } });
    if (best !== PC.i) {
      const old = box.querySelector(`video[data-i="${PC.i}"]`); if (old && !PC.chain) old.pause();
      PC.i = best; paintPartsBar();
      if (!$('swipeHint').hidden) { $('swipeHint').hidden = true; store.set('swipeHintSeen', true); }
    }
  }, 90);
}, { passive: true });
$('partsDots').onclick = e => { const d = e.target.closest('i'); if (d) goPart([...$('partsDots').children].indexOf(d)); };
$('partsView').onclick = () => { UI.partsGrid = partsCarousel(); store.set('ui', UI); setupPartsCarousel(); };
$('playChain').onclick = () => {
  const box = $('parts');
  if (PC.chain) { PC.chain = false; box.querySelectorAll('video').forEach(v => v.pause()); $('playChain').textContent = tr('▶ Ver seguidas'); return; }
  PC.chain = true; $('playChain').textContent = tr('⏸ Detener');
  const v = box.querySelector(`video[data-i="${PC.i}"]`); goPart(PC.i);
  if (v) { try { if (v.ended || v.currentTime > v.duration - 0.2) v.currentTime = 0; } catch {} v.play().catch(() => {}); }
};
document.addEventListener('keydown', e => {
  if ($('results').hidden || !partsCarousel() || /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) return;
  if (e.key === 'ArrowRight') goPart(PC.i + 1); else if (e.key === 'ArrowLeft') goPart(PC.i - 1);
});
{ const _rr2 = renderResults; renderResults = (...a) => { const r = _rr2(...a); setupPartsCarousel(); return r; }; }

// --- deslizar entre secciones (Inicio ⇄ Historial ⇄ Estados) ---
{
  const order = () => NATIVE ? ['home', 'hist', 'status'] : ['home', 'hist'];
  const edge = document.createElement('div'); edge.className = 'swipeEdge'; document.body.appendChild(edge);
  let st = null;
  const blocked = el => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.matches && e.matches('input,select,textarea,video,canvas,button.handle,[role=slider],.modal,.sheet,.viewer,.parts.carousel,.timeline,.stkLayer,.ceStage')) return true;
      const cs = e.nodeType === 1 ? getComputedStyle(e) : null;
      if (cs && /(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 4) return true;
    }
    return false;
  };
  const anyOpen = () => !!document.querySelector('.modal:not([hidden]), .viewer:not([hidden]), .sheet.open') || document.body.classList.contains('kbd');
  document.addEventListener('touchstart', e => {
    st = null;
    if (UI.swipe === false || e.touches.length !== 1 || anyOpen() || blocked(e.target)) return;
    const t = e.touches[0];
    if (t.clientX < 18 || t.clientX > innerWidth - 18) return; // bordes: gesto «atrás» del sistema
    st = { x: t.clientX, y: t.clientY, t: Date.now(), dir: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!st) return;
    const t = e.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
    if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx)) { st = null; edge.classList.remove('show'); return; }
    const list = order(), i = list.indexOf(NAV_CUR), j = i + (dx < 0 ? 1 : -1);
    const ok = Math.abs(dx) > 50 && i >= 0 && j >= 0 && j < list.length;
    edge.className = 'swipeEdge ' + (dx < 0 ? 'r' : 'l') + (ok ? ' show' : ''); edge.textContent = dx < 0 ? '›' : '‹';
  }, { passive: true });
  document.addEventListener('touchend', e => {
    edge.classList.remove('show'); if (!st) return;
    const t = e.changedTouches[0], dx = t.clientX - st.x, dy = t.clientY - st.y, dt = Date.now() - st.t; st = null;
    if (Math.abs(dx) < 80 || Math.abs(dy) > Math.abs(dx) * 0.55 || dt > 800) return;
    const list = order(), i = list.indexOf(NAV_CUR), j = i + (dx < 0 ? 1 : -1);
    if (i < 0 || j < 0 || j >= list.length) return;
    const b = document.querySelector(`#bnav [data-nav="${list[j]}"]`); if (!b) return;
    b.click();
    const m = document.querySelector('main'); if (m && UI.motion !== false) { m.classList.remove('swipeIn', 'swipeInL'); void m.offsetWidth; m.classList.add(dx < 0 ? 'swipeIn' : 'swipeInL'); setTimeout(() => m.classList.remove('swipeIn', 'swipeInL'), 320); }
    if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
  }, { passive: true });
}

// ======================= v6.0: centro de IA =======================
const AIM = [
  ...(WH ? [
  { k: 'whisper', ic: '💬', n: 'Subtítulos automáticos', d: 'Escribe palabra por palabra lo que se dice. Versión rápida para el procesador del teléfono (whisper.cpp).', sz: 60, rec: true,
    has: async () => { const r = await WH.status({ model: 'base' }); return r.native && r.ready; }, get: p => whDownload('base', p), del: () => WH.remove({ model: 'base' }), cancel: () => WH.cancel() },
  { k: 'whisperS', ic: '🎯', n: 'Subtítulos de máxima precisión', d: 'Acierta más con acentos y ruido de fondo, pero tarda unas 3 veces más.', sz: 190,
    has: async () => { const r = await WH.status({ model: 'small' }); return r.native && r.ready; }, get: p => whDownload('small', p), del: () => WH.remove({ model: 'small' }), cancel: () => WH.cancel() }
  ] : [
  { k: 'whisper', ic: '💬', n: 'Subtítulos automáticos', d: 'Escribe palabra por palabra lo que se dice en tus videos (Whisper).', sz: 80, rec: true,
    has: () => AI.tjsHas('whisper-base_timestamped', 'decoder_model_merged'), get: p => preloadASR('base', p), del: () => AI.tjsDel('whisper-base_timestamped') },
  { k: 'whisperS', ic: '🎯', n: 'Subtítulos de máxima precisión', d: 'Acierta más con acentos y ruido de fondo, pero tarda más.', sz: 250,
    has: () => AI.tjsHas('whisper-small_timestamped', 'decoder_model_merged'), get: p => preloadASR('small', p), del: () => AI.tjsDel('whisper-small_timestamped') }]),
  { k: 'voz', ic: '🗣️', n: 'Voces naturales', d: 'Narración en español, portugués e inglés sin internet (Kokoro).', sz: 295, rec: true,
    has: () => AI.isCached(AI.MODEL_URLS.kokoro), get: p => AI.preloadVoices(p), del: () => AI.uncache(AI.MODEL_URLS.kokoro) },
  { k: 'vision', ic: '👁️', n: 'IA que mira las imágenes', d: 'Encuentra los momentos más bonitos de tus videos (CLIP).', sz: 90,
    has: () => AI.tjsHas('clip-vit-base-patch32'), get: p => AI.preloadClip(p), del: () => AI.tjsDel('clip-vit-base-patch32') },
  { k: 'foto', ic: '🖼️', n: 'Mejora de fotos', d: 'Agranda y aclara fotos pequeñas de productos y collages (Real-ESRGAN).', sz: 5, rec: true, native: true,
    has: async () => (await MAI.srStatus()).ready, get: p => maiDownload(() => MAI.srPrepare(), p), del: () => MAI.srRemove() },
  { k: 'mus', ic: '🎼', n: 'Música IA en el teléfono', d: 'Crea música original sin internet (Stable Audio 3 Small). Mejor en teléfonos con 6 GB de RAM o más.', sz: 680, native: true,
    has: async () => (await MAI.status()).ready, get: p => maiDownload(() => MAI.prepare(), p), del: () => MAI.remove(), cancel: () => MAI.cancel() },
  { k: 'gem', ic: '✨', n: 'Voces e ideas Gemini', d: 'Gratis con tu clave de Google. Funciona en línea, no ocupa espacio.', online: true,
    has: async () => !!gemKey() }
].filter(m => !m.native || MAI);
async function whDownload(model, p) {
  const st = await WH.status({ model }); if (!st.native) throw new Error(tr('Este teléfono no puede usar los subtítulos rápidos'));
  const sub = await WH.addListener('progress', e => { if (e.phase === 'download') p && p(e.progress); });
  try { await WH.prepare({ model }); } finally { sub.remove(); }
}
async function maiDownload(fn, p) {
  const sub = await MAI.addListener('progress', e => { if (e.phase === 'download') p && p(e.progress); });
  try { await fn(); } finally { sub.remove(); }
}
const AIQ = { st: {}, busy: {}, prog: {}, err: {}, queue: [], running: null };
async function aiStates() {
  await Promise.all(AIM.map(async m => { try { AIQ.st[m.k] = !!(await m.has()); } catch { AIQ.st[m.k] = false; } }));
  return AIQ.st;
}
function aiEnqueue(k) {
  if (AIQ.busy[k] || AIQ.st[k]) return;
  AIQ.busy[k] = true; AIQ.prog[k] = 0; AIQ.err[k] = ''; AIQ.queue.push(k); paintAI(); aiRun();
}
async function aiRun() {
  if (AIQ.running) return;
  while (AIQ.queue.length) {
    const k = AIQ.running = AIQ.queue.shift(), m = AIM.find(x => x.k === k);
    let last = 0;
    try {
      await m.get(p => { AIQ.prog[k] = p; const now = Date.now(); if (now - last > 250 || p >= 1) { last = now; paintAIRow(k); } });
      AIQ.st[k] = true;
      toastAI(tr('✅ «#» listo para usar sin internet.').replace('#', tr(m.n)));
    } catch (e) {
      AIQ.err[k] = /cancel/i.test(e && e.message) ? tr('Descarga detenida.') : tr('No se pudo descargar: #').replace('#', (e && e.message) || e);
    }
    AIQ.busy[k] = false; AIQ.running = null; paintAI();
  }
  aiRefreshAll();
}
function toastAI(t) { const el = $('aiNet'); if (el && !$('aiModal').hidden) el.textContent = t; else if (typeof toast === 'function') toast(t); }
function aiRowHTML(m) {
  const ok = AIQ.st[m.k], busy = AIQ.busy[m.k], p = AIQ.prog[m.k] || 0, err = AIQ.err[m.k];
  const meta = m.online ? (ok ? tr('✅ Clave guardada') : tr('Falta tu clave gratuita')) : ok ? tr('✅ Lista · sin internet') : busy ? (AIQ.running === m.k ? `${tr('Descargando…')} ${Math.round(p * 100)}%` : tr('En espera…')) : `~${m.sz} MB · ${tr('No descargada')}`;
  const btn = m.online ? `<button type="button" class="small${ok ? '' : ' primary'}" data-key>${esc(tr(ok ? 'Cambiar clave' : 'Poner clave'))}</button>`
    : ok ? `<button type="button" class="small ghost" data-del>${esc(tr('Borrar'))}</button>`
    : busy ? (m.cancel && AIQ.running === m.k ? `<button type="button" class="small" data-cancel>${esc(tr('Detener'))}</button>` : `<span class="spin" aria-hidden="true"></span>`)
    : `<button type="button" class="small primary" data-get>⬇️ ${esc(tr('Descargar'))}</button>`;
  return `<div class="aiItem${ok ? ' ok' : ''}${busy ? ' busy' : ''}" data-k="${m.k}">
    <i class="aiIc">${m.ic}</i>
    <div class="aiTxt"><b>${esc(tr(m.n))}${m.rec ? ` <span class="aiTag">${esc(tr('Recomendada'))}</span>` : ''}</b><small>${esc(tr(m.d))}</small>
      <span class="aiMeta">${esc(meta)}</span>${busy ? `<div class="bar"><i style="width:${Math.round(p * 100)}%"></i></div>` : ''}${err ? `<span class="aiErr">${esc(err)}</span>` : ''}</div>
    <div class="aiBtns">${btn}</div></div>`;
}
function paintAIRow(k) { const el = document.querySelector(`#aiList [data-k="${k}"]`), m = AIM.find(x => x.k === k); if (el && m) el.outerHTML = aiRowHTML(m); paintAIChips(); }
async function paintAIHead() {
  const off = AIM.filter(m => !m.online), ready = off.filter(m => AIQ.st[m.k]).length;
  $('aiCount').textContent = `${ready} / ${off.length}`;
  let used = 0; try { used = (await navigator.storage.estimate()).usage || 0; } catch {}
  if (MAI) { try { used += (await MAI.status()).bytes || 0; used += (await MAI.srStatus()).bytes || 0; } catch {} }
  $('aiUsed').textContent = used > 1e9 ? `${(used / 1073741824).toFixed(1)} GB` : `${Math.round(used / 1048576)} MB`;
  const pend = off.filter(m => m.rec && !AIQ.st[m.k]);
  $('aiAllRec').hidden = !pend.length;
  $('aiAllRec').textContent = `⬇️ ${tr('Descargar las recomendadas')} (~${pend.reduce((a, m) => a + m.sz, 0)} MB)`;
  const c = navigator.connection || {};
  $('aiNet').textContent = navigator.onLine === false ? tr('📵 Sin internet: conéctate para descargar.') : (c.type === 'cellular' || c.saveData) ? tr('📶 Estás con datos móviles: es mejor descargar con Wi-Fi.') : '';
}
function paintAI() { if ($('aiModal').hidden) { paintAIChips(); paintAIBanner(); return; } $('aiList').innerHTML = AIM.map(aiRowHTML).join(''); paintAIHead(); paintAIChips(); paintAIBanner(); }
async function aiRefreshAll() { await aiStates(); paintAI(); }
async function openAICenter(focusKey) {
  $('aiModal').hidden = false; $('aiList').innerHTML = AIM.map(aiRowHTML).join('');
  await aiRefreshAll();
  if (focusKey) { const el = document.querySelector(`#aiList [data-k="${focusKey}"]`); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); } }
}
$('openAI').onclick = () => openAICenter();
$('aiBanner').onclick = () => openAICenter();
$('aiClose').onclick = () => { $('aiModal').hidden = true; };
$('aiModal').onclick = e => { if (e.target === $('aiModal')) $('aiModal').hidden = true; };
$('aiAllRec').onclick = () => AIM.filter(m => m.rec && !m.online && !AIQ.st[m.k]).forEach(m => aiEnqueue(m.k));
$('aiList').onclick = async e => {
  const row = e.target.closest('[data-k]'); if (!row) return;
  const k = row.dataset.k, m = AIM.find(x => x.k === k);
  if (e.target.closest('[data-get]')) aiEnqueue(k);
  else if (e.target.closest('[data-cancel]')) { try { await m.cancel(); } catch {} }
  else if (e.target.closest('[data-del]')) {
    const b = e.target.closest('[data-del]');
    if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = tr('¿Borrar? Toca otra vez'); setTimeout(() => { if (b.isConnected) { b.classList.remove('confirm'); b.textContent = tr('Borrar'); } }, 3000); return; }
    try { await m.del(); } catch {} AIQ.st[k] = false; paintAI();
  } else if (e.target.closest('[data-key]')) { $('aiModal').hidden = true; paintSettings(); $('setModal').hidden = false; setTimeout(() => { $('gemKey').scrollIntoView({ block: 'center' }); $('gemKey').focus(); }, 300); }
};
// botón «Descargar IA» junto a cada función que la necesita
const AI_CHIPS = [['capBox', () => $('asrModel').value === 'small' ? 'whisperS' : 'whisper'], ['voiceBox', () => 'voz'], ['visAiRow', () => 'vision', 'after'], ['musPhone', () => 'mus', 'after']];
function paintAIChips() {
  for (const [id, key, where] of AI_CHIPS) {
    const host = $(id); if (!host) continue;
    const k = key(), m = AIM.find(x => x.k === k); if (!m) continue;
    let chip = document.querySelector(`.aiChip[data-for="${id}"]`);
    if (!chip) { chip = document.createElement('button'); chip.type = 'button'; chip.className = 'aiChip'; chip.dataset.for = id; if (where === 'after') host.after(chip); else host.prepend(chip); chip.onclick = () => { const kk = chip.dataset.k; if (!AIQ.st[kk] && !AIQ.busy[kk]) aiEnqueue(kk); else openAICenter(kk); }; }
    chip.dataset.k = k;
    const hide = where === 'after' && (host.hidden || !!host.closest('[hidden]') || getComputedStyle(host).display === 'none'); if (chip.hidden !== hide) chip.hidden = hide;
    const ok = AIQ.st[k], busy = AIQ.busy[k];
    chip.classList.toggle('ok', !!ok);
    chip.textContent = ok ? tr('✅ IA descargada · funciona sin internet') : busy ? `⏳ ${tr('Descargando la IA…')} ${Math.round((AIQ.prog[k] || 0) * 100)}%` : `⬇️ ${tr('Descargar la IA ahora')} (~${m.sz} MB)`;
  }
}
function paintAIBanner() {
  const off = AIM.filter(m => !m.online), ready = off.filter(m => AIQ.st[m.k]).length, rec = off.filter(m => m.rec && !AIQ.st[m.k]);
  const anyBusy = off.some(m => AIQ.busy[m.k]);
  if ($('aiBanner').hidden) $('aiBanner').hidden = false;
  $('aiRing').style.setProperty('--p', `${Math.round(ready / Math.max(1, off.length) * 100)}%`);
  $('aiRing').textContent = ready;
  $('aiBannerT').textContent = tr('IA del teléfono · # de # listas').replace('#', ready).replace('#', off.length);
  $('aiBannerS').textContent = anyBusy ? tr('Descargando… puedes seguir usando la app.') : rec.length ? tr('Descarga las recomendadas para usarlas sin internet.') : tr('Todo lo recomendado está listo ✓');
  $('aiBanner').classList.toggle('done', !rec.length && !anyBusy);
}
$('asrModel').addEventListener('change', paintAIChips);
aiRefreshAll();

// ======================= v6.0: colores de la canción =======================
const DYN = { cache: new WeakMap(), key: null, cur: null };
function dynOn() { return UI.dyn !== false && UI.design !== 'minimal'; }
function energyOf(env) {
  if (!env || !env.length) return 0.5;
  let mx = 0, sm = 0; for (const v of env) { sm += v; if (v > mx) mx = v; }
  return mx ? Math.min(1, (sm / env.length) / mx / 0.75) : 0.5;
}
async function paletteOf(o, kind) {
  if (DYN.cache.has(o)) return DYN.cache.get(o);
  const pr = (async () => {
    const url = o.file ? URL.createObjectURL(o.file) : o.uri ? fileSrc(o.uri) : null;
    if (kind === 'audio') {
      let cover = null;
      if (!(o.size > 80e6)) cover = await PAL.coverOf(o.file || url);
      if (cover) {
        try { const bmp = await createImageBitmap(cover); const p = PAL.paletteFromSource(bmp); if (p) return { p, art: URL.createObjectURL(cover), cover: true }; } catch {}
      }
      const p = PAL.paletteFromSeed(o.name || '', o === S.src ? energyOf(S.env) : 0.5);
      return { p, art: PAL.generatedArt(p, o.name || ''), cover: false, seed: true };
    }
    if (!url) return null;
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
    await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 6000); });
    if (!v.videoWidth) return null;
    try { v.currentTime = Math.min(Math.max(1, (v.duration || 4) * 0.25), (v.duration || 2) - 0.1); } catch {}
    await new Promise(r => { v.onseeked = r; setTimeout(r, 2500); });
    const p = PAL.paletteFromSource(v); v.removeAttribute('src'); v.load();
    return p ? { p, art: null } : null;
  })().catch(() => null);
  DYN.cache.set(o, pr); return pr;
}
let dynT = 0;
function refreshTheme() { clearTimeout(dynT); dynT = setTimeout(refreshThemeNow, 60); }
async function refreshThemeNow() {
  let o = null, kind = 'audio';
  if (dynOn()) {
    if (!$('creator').hidden && CR.song) o = CR.song;
    else if (S.src && (!$('setup').hidden || !$('results').hidden)) {
      if (S.src.kind === 'video' && S.music) o = S.music;
      else { o = S.src; kind = S.src.kind; }
    }
  }
  if (o === DYN.key) return;
  DYN.key = o;
  if (!o) { DYN.cur = null; PAL.applyPalette(null); paintNP(null); return; }
  const r = await paletteOf(o, kind);
  if (DYN.key !== o) return;
  DYN.cur = r;
  PAL.applyPalette(r && r.p, document.documentElement.dataset.mode);
  paintNP(o === S.src && kind === 'audio' ? r : null);
}
// la paleta generada se ajusta a la energía de la canción cuando termina el análisis
setInterval(() => {
  if (!DYN.cur || !DYN.cur.seed || !S.src || DYN.key !== S.src || !S.env || DYN.cur.tuned) return;
  const p = PAL.paletteFromSeed(S.src.name || '', energyOf(S.env));
  DYN.cur = { p, art: PAL.generatedArt(p, S.src.name || ''), seed: true, tuned: true }; DYN.cache.set(S.src, Promise.resolve(DYN.cur));
  PAL.applyPalette(p, document.documentElement.dataset.mode); paintNP(DYN.cur);
}, 1500);
{ const _au = applyUI; applyUI = (...a) => { const r = _au(...a); if (DYN.cur) PAL.applyPalette(DYN.cur.p, document.documentElement.dataset.mode); DYN.key = undefined; refreshTheme(); return r; }; }
let chipT = 0;
new MutationObserver(() => { refreshTheme(); clearTimeout(chipT); chipT = setTimeout(paintAIChips, 120); }).observe(document.querySelector('main'), { subtree: true, attributes: true, attributeFilter: ['hidden'] });
for (const id of ['musicName', 'crSongName', 'fname']) new MutationObserver(refreshTheme).observe($(id), { childList: true, characterData: true, subtree: true });
$('setDyn').onchange = () => saveUI({ dyn: $('setDyn').checked });
{ const _ps = paintSettings; paintSettings = (...a) => { const r = _ps(...a); $('setDyn').checked = UI.dyn !== false; return r; }; }

// ---------- tarjeta «Sonando» para canciones ----------
function paintNP(r) {
  const show = !!(r && S.src && S.src.kind === 'audio');
  if ($('np').hidden !== !show) $('np').hidden = !show; if ($('preview').classList.contains('underNp') !== show) $('preview').classList.toggle('underNp', show);
  if (!show) return;
  $('npArt').src = r.art || '';
  $('npTitle').textContent = $('title').value || S.src.name;
  $('npSub').textContent = tr(r.cover ? 'Colores tomados de la portada' : 'Colores creados para esta canción');
  const sw = $('npSw').children; sw[0].style.background = 'var(--c1)'; sw[1].style.background = 'var(--c2)';
  npState();
}
function npState() { const m = media; const on = m && !m.paused; $('npPlay').textContent = on ? '❚❚' : '▶'; $('np').classList.toggle('playing', !!on); }
$('npPlay').onclick = () => { if (!media) return; if (media.paused) media.play().catch(() => {}); else media.pause(); };

// ---------- la interfaz se mueve con la música ----------
const AV = { ctx: null, nodes: new WeakMap(), cur: null, raf: 0, lv: 0 };
async function reactTo(el) {
  if (UI.motion === false || !el) return;
  const src = el.currentSrc || el.src || '';
  if (!(src.startsWith('blob:') || src.startsWith(location.origin))) return; // si no, el audio quedaría mudo
  try {
    if (!AV.ctx) AV.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (AV.ctx.state !== 'running') await AV.ctx.resume();
    if (AV.ctx.state !== 'running') return;
    let n = AV.nodes.get(el);
    if (!n) { const s = AV.ctx.createMediaElementSource(el), an = AV.ctx.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0.7; s.connect(an); an.connect(AV.ctx.destination); n = { an, d: new Uint8Array(an.frequencyBinCount) }; AV.nodes.set(el, n); }
    AV.cur = { el, ...n }; if (!AV.raf) AV.raf = requestAnimationFrame(avLoop);
  } catch {}
}
const eqBars = () => document.querySelectorAll('#np .eq i');
function avLoop() {
  const c = AV.cur, h = { style: { setProperty: (k, v) => { for (const el of AV.tg || (AV.tg = [document.querySelector('.aura'), $('np')])) if (el) el.style.setProperty(k, v); } } };
  if (!c || c.el.paused || c.el.ended) { AV.lv *= 0.85; h.style.setProperty('--beat', AV.lv.toFixed(3)); if (AV.lv > 0.01) { AV.raf = requestAnimationFrame(avLoop); } else { AV.raf = 0; h.style.setProperty('--beat', '0'); eqBars().forEach(b => { b.style.transform = ''; }); } return; }
  c.an.getByteFrequencyData(c.d);
  let bass = 0; for (let k = 1; k < 7; k++) bass += c.d[k]; bass /= 6 * 255;
  const v = Math.max(0, (bass - 0.35) / 0.6);
  AV.lv = v > AV.lv ? v : AV.lv * 0.9 + v * 0.1;
  h.style.setProperty('--beat', AV.lv.toFixed(3));
  const bars = eqBars(), N = bars.length;
  bars.forEach((b, i) => { const k = Math.floor(2 + (i / N) ** 1.6 * 60); b.style.transform = `scaleY(${(0.15 + c.d[k] / 255 * 0.85).toFixed(3)})`; });
  AV.raf = requestAnimationFrame(avLoop);
}
document.addEventListener('play', e => { if (e.target.matches && e.target.matches('#preview audio, #preview video, #musicPrev')) reactTo(e.target); if (e.target === media) npState(); }, true);
document.addEventListener('pause', e => { if (e.target === media) npState(); }, true);

// ---------- botón flotante para cortar ----------
{
  let goSeen = true;
  const fabUpd = () => {
    const show = !$('setup').hidden && !goSeen && !S.busy && $('results').hidden && !document.querySelector('.modal:not([hidden])') && !document.body.classList.contains('kbd');
    if ($('fab').hidden !== !show) $('fab').hidden = !show;
    const t = ($('go').textContent || tr('Cortar')).trim(); if (show && $('fabT').textContent !== t) $('fabT').textContent = t;
    if (show && $('fabDest').textContent !== dest().name) $('fabDest').textContent = dest().name;
    if (show) { const pl = planCache && planCache.length ? `${planCache.length} ${tr(planCache.length === 1 ? dest().one : dest().many)}` : ''; const est = estimateSecs(planCache); const sm = pl + (est ? ` · ⏱️ ${est < 60 ? Math.max(5, Math.round(est / 5) * 5) + ' s' : Math.round(est / 60) + ' min'}` : ''); if ($('fabSum').textContent !== sm) $('fabSum').textContent = sm; }
  };
  new IntersectionObserver(es => { goSeen = es[0].isIntersecting; fabUpd(); }, { rootMargin: '0px 0px -90px 0px' }).observe($('go'));
  $('fabGo').onclick = () => { $('fab').hidden = true; if (navigator.vibrate) try { navigator.vibrate(10); } catch {} $('go').click(); };
  let fq = 0; new MutationObserver(() => { if (!fq) fq = requestAnimationFrame(() => { fq = 0; fabUpd(); }); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
}

// ---------- saludo según la hora ----------
function paintHello() {
  const h = new Date().getHours();
  const t = h < 5 ? '🌙 ¡Buenas noches!' : h < 12 ? '☀️ ¡Buenos días!' : h < 19 ? '🌤️ ¡Buenas tardes!' : '🌙 ¡Buenas noches!';
  let name = ''; try { name = (profile() || {}).name || ''; } catch {}
  $('hello').textContent = tr(t) + (name ? ` · ${name}` : '');
}
paintHello(); setInterval(paintHello, 600000);

// ======================= v6.1: destinos y apartados =======================
function paintDest() {
  const d = dest();
  document.querySelectorAll('#destCtl button').forEach(b => b.classList.toggle('on', b.dataset.v === S.dest));
  $('limitCtl').innerHTML = d.lens.map(v => `<button type="button" data-v="${v}" class="${v === S.limit ? 'on' : ''}">${fmtLimit(v)}</button>`).join('');
  $('limitLbl').textContent = tr('Duración de cada #').replace('#', tr(d.one));
  paintDestNote();
}
function paintDestNote() {
  const d = dest(), el = $('destNote'); if (!el) return;
  let t = tr(d.note);
  if (d.vertical && S.src && S.src.kind === 'video' && S.src.w > S.src.h && $('frame').value === 'none') t += ' ' + tr('Tu video es horizontal: en «Imagen y formato» puedes pasarlo a vertical.');
  el.textContent = t;
  if ($('limitNote')) $('limitNote').hidden = true;
}
$('destCtl').onclick = e => {
  const b = e.target.closest('button[data-v]'); if (!b || S.busy) return;
  S.dest = b.dataset.v; store.set('dest', S.dest);
  const d = dest(), v = store.get('limit_' + S.dest, d.def);
  S.limit = d.lens.includes(v) ? v : d.def; store.set('limit', S.limit);
  // en redes verticales, un video horizontal pasa a 9:16 con fondo desenfocado (se puede cambiar)
  if (d.vertical && S.src && S.src.kind === 'video' && S.src.w > S.src.h && $('frame').value === 'none') { $('frame').value = 'blur'; $('frame').dispatchEvent(new Event('change')); toast(tr('Lo pasé a vertical 9:16 para #. Puedes cambiarlo en «Imagen y formato».').replace('#', d.name)); }
  paintDest(); updateUI(); updatePlan(); paintSecSums();
};
paintDest();

// ---------- resumen de cada apartado (qué está activado) ----------
function paintSecSums() {
  const on = id => $(id) && $(id).checked, val = id => $(id) ? $(id).value : '';
  const opt = id => { const el = $(id); return el && el.selectedOptions[0] ? el.selectedOptions[0].text : ''; };
  const isV = !S.src || S.src.kind === 'video';
  const L = {
    text: [on('captions') && tr('Subtítulos'), on('label') && '1/3', val('hook') && tr('Gancho'), on('cont') && tr('«Continúa…»')],
    audio: [on('enhance') && tr('Audio mejorado'), on('useMusic') && tr('Canción'), on('useVoice') && tr('Voz en off'), on('useDub') && tr('Doblaje'), on('fade') && tr('Inicio y final suaves')],
    image: isV ? [on('coverOn') && tr('Portada'), val('frame') !== 'none' && tr(val('frame') === 'reframe' ? 'Vertical que sigue a la persona' : 'Vertical 9:16'), on('enhanceImg') && tr('Imagen mejorada'), on('stabilize') && tr('Estabilizado'), val('bgMode') !== 'none' && tr('Fondo cambiado')]
               : [($('title').value || '').trim() && tr('Texto'), S.cover && tr('Foto de fondo'), on('viz') && tr('Barras animadas')],
    biz: [on('useLogo') && tr('Logo'), on('useCta') && tr('Mensaje final'), on('useFree') && tr('Stickers'), on('useStickers') && tr('Stickers de venta')],
    speed: [isV && (S.mode === 'fast' ? tr('Rápido sin recomprimir') : tr('Exacto')), on('smart') && tr('Cortes en pausas'), on('condense') && tr('Sin silencios')],
    quality: [{ data: tr('Ahorro de datos'), wa: tr('Equilibrada'), hd: tr('Alta calidad') }[S.quality]],
    style: [val('styleSel') && opt('styleSel'), on('styleAuto') && tr('Automático')]
  };
  for (const [k, arr] of Object.entries(L)) {
    const el = $('sum_' + k); if (!el) continue;
    const xs = arr.filter(Boolean);
    el.textContent = xs.length ? xs.join(' · ') : tr('Nada activado');
    el.closest('.sec').classList.toggle('active', xs.length > 0 && !['speed', 'quality'].includes(k));
  }
  const imgSec = document.querySelector('.sec[data-sec=image] .secT b');
  if (imgSec) imgSec.textContent = tr(isV ? 'Imagen y formato' : 'Imagen de la canción');
}
$('setup').addEventListener('change', paintSecSums);
$('setup').addEventListener('input', () => { clearTimeout(paintSecSums.t); paintSecSums.t = setTimeout(paintSecSums, 300); });
$('setup').addEventListener('click', e => { if (e.target.closest('.seg-ctl')) setTimeout(paintSecSums, 0); });
// al abrir un apartado, se cierra el que estaba abierto (menos desorden)
document.querySelectorAll('.secs').forEach(box => box.addEventListener('toggle', e => {
  const d = e.target; if (!d.open || !d.classList || !d.classList.contains('sec')) return;
  document.querySelectorAll('#setup details.sec[open]').forEach(o => { if (o !== d) o.open = false; });
  setTimeout(() => d.scrollIntoView({ behavior: UI.motion === false ? 'auto' : 'smooth', block: 'nearest' }), 60);
}, true));
new MutationObserver(() => { clearTimeout(paintSecSums.m); paintSecSums.m = setTimeout(paintSecSums, 150); }).observe($('fname'), { childList: true, characterData: true, subtree: true });
paintSecSums();

// tiempo estimado del corte
function estimateSecs(parts) {
  if (!S.src || !parts || !parts.length) return 0;
  const used = parts.reduce((a, p) => a + p.dur, 0), isV = S.src.kind === 'video';
  let t = 0;
  if (isV && S.mode === 'fast' && !needsVideoEncode()) t = 4 + used / 40;
  else if (NATIVE && S.src.uri) t = 3 + used / (S.quality === 'hd' ? 2 : 3) + ($('enhance').checked ? used / 12 : 0);
  else t = 5 + used * (S.quality === 'data' ? 0.6 : 1.2);
  if ($('captions').checked && S.hasAudio) {
    const nat = NATIVE && WH && !whBroken, small = $('asrModel').value === 'small';
    const asr = nat ? used / (small ? 4 : 10) : used * (small ? 2.5 : 1);
    t += nat && isV && S.mode !== 'fast' && parts.length > 1 ? Math.max(0, asr - t * 0.7) + asr / parts.length : asr;
  }
  if ($('bgMode').value !== 'none') t += used * 1.5;
  if ($('stabilize').checked) t += used * 0.8;
  return t;
}
{
  const _up = updatePlan;
  updatePlan = (...a) => {
    const r = _up(...a);
    try {
      const est = estimateSecs(planCache);
      if (est > 0 && planCache && planCache.length) $('plan').textContent += ` · ⏱️ ${tr('aprox.')} ${est < 60 ? Math.max(5, Math.round(est / 5) * 5) + ' s' : Math.round(est / 60) + ' min'}`;
    } catch {}
    return r;
  };
}
if (WH) { const o = $('asrModel').options; o[0].text = tr('Estándar · rápida (~60 MB)'); o[1].text = tr('Máxima · más lenta (~190 MB)'); }

// subtítulos en segundo plano: al activarlos, al cambiar el tramo, el modelo o el idioma
['captions', 'asrModel', 'asrLang'].forEach(id => $(id).addEventListener('change', () => schedulePrefetch(400)));
['start', 'end'].forEach(id => $(id).addEventListener('change', () => schedulePrefetch()));
document.addEventListener('pointerup', e => { if (e.target.closest && e.target.closest('#scrub')) schedulePrefetch(); });

// ======================= v6.2: ver como lo verán tus contactos =======================
const SV = { i: 0, n: 0, parts: [], vids: [$('svA'), $('svB')], cur: 0, raf: 0, paused: false, hold: 0, muted: false, open: false };
function svVid() { return SV.vids[SV.cur]; }
function svOther() { return SV.vids[1 - SV.cur]; }
function svLoad(v, i, warm) {
  const u = SV.parts[i] && SV.parts[i].url; if (!u) return;
  if (v.dataset.i !== String(i)) {
    v.dataset.i = i; v.dataset.warm = ''; v.src = u; v.load();
    // «calentar» el decodificador: reproducir en silencio un instante y volver al inicio, para que arranque sin espera
    if (warm) v.addEventListener('canplay', () => { if (v.dataset.i !== String(i) || v === svVid()) return; v.muted = true; v.play().then(() => { v.pause(); try { v.currentTime = 0; } catch {} v.dataset.warm = '1'; }).catch(() => {}); }, { once: true });
  }
}
function svBarsPaint(frac) {
  const bars = $('svBars').children;
  for (let k = 0; k < bars.length; k++) bars[k].firstChild.style.width = (k < SV.i ? 100 : k > SV.i ? 0 : Math.min(100, frac * 100)) + '%';
}
function svTick() {
  const v = svVid();
  svBarsPaint(v.duration ? v.currentTime / v.duration : 0);
  // sin hueco: la siguiente arranca unos milisegundos antes de que termine la actual (lo que tarda en empezar a sonar)
  if (!SV.paused && !SV.early && v.duration && !v.paused && v.duration - v.currentTime < 0.045 && SV.i + 1 < SV.n && svOther().dataset.i === String(SV.i + 1) && svOther().readyState >= 3) {
    SV.early = true; svShow(SV.i + 1);
  }
  SV.raf = SV.open ? requestAnimationFrame(svTick) : 0;
}
function svShow(i, autoplay = true) {
  if (i < 0) i = 0;
  if (i >= SV.n) return svFinish();
  $('svEnd').hidden = true;
  const next = svOther();
  // la parte pedida ya puede estar cargada en el video de reserva (paso sin pausa)
  if (next.dataset.i === String(i)) { const old = svVid(); if (!SV.early) old.pause(); else setTimeout(() => old.pause(), 150); old.classList.remove('cur'); SV.cur = 1 - SV.cur; }
  else { svLoad(svVid(), i); }
  SV.i = i;
  const v = svVid(); v.classList.add('cur'); svOther().classList.remove('cur');
  v.muted = SV.muted;
  try { v.currentTime = 0; } catch {}
  if (autoplay && !SV.paused) v.play().catch(() => { SV.paused = true; $('svPaused').hidden = false; });
  SV.early = false;
  if (i + 1 < SV.n) svLoad(svOther(), i + 1, true); // precarga la siguiente
  $('svPart').textContent = SV.n > 1 ? tr('Parte # de #').replace('#', i + 1).replace('#', SV.n) : '';
  svBarsPaint(0);
}
function svFinish() {
  svVid().pause(); svBarsPaint(1);
  const tot = SV.parts.reduce((a, p, k) => a + (p.dur || 0), 0);
  $('svEndSub').textContent = `${SV.n} ${tr(SV.n === 1 ? jobDest().one : jobDest().many)}` + (tot ? ` · ${fmt(Math.round(tot))}` : '');
  $('svPublish').textContent = NATIVE ? tr(SV.n > 1 ? 'Publicar todas en orden' : jobDest().post) : tr('Compartir');
  $('svEnd').hidden = false;
}
function openStoryView(start = 0) {
  if (!S.job || !S.job.parts.length) return;
  SV.parts = S.job.parts; SV.n = SV.parts.length; SV.cur = 0; SV.paused = false; SV.open = true;
  // duraciones (para el resumen final)
  document.querySelectorAll('#parts video').forEach(v => { const k = +v.dataset.i; if (SV.parts[k] && v.duration) SV.parts[k].dur = v.duration; });
  document.querySelectorAll('#parts video').forEach(v => v.pause());
  SV.vids.forEach(v => { v.removeAttribute('src'); v.dataset.i = ''; v.classList.remove('cur'); v.load(); });
  const d = jobDest(), p = profile();
  $('sv').dataset.dest = (S.job.dest || S.dest);
  $('svBars').innerHTML = SV.parts.map(() => '<i><b></b></i>').join('');
  $('svName').textContent = p.name || tr(d.one === 'estado' ? 'Mi estado' : 'Tu historia');
  const av = $('svAv'); av.style.backgroundImage = p.logo ? `url("${p.logo}")` : ''; av.textContent = p.logo ? '' : (p.name || 'Yo').trim().charAt(0).toUpperCase();
  $('svWhen').textContent = tr('Hace un momento') + ' · ' + d.name;
  $('svMute').textContent = SV.muted ? '🔇' : '🔊';
  $('svPaused').hidden = true; $('svHint').classList.remove('gone'); setTimeout(() => $('svHint').classList.add('gone'), 3500);
  $('sv').hidden = false; document.body.style.overflow = 'hidden';
  try { history.pushState({ sv: 1 }, ''); } catch {}
  svShow(start);
  cancelAnimationFrame(SV.raf); SV.raf = requestAnimationFrame(svTick);
}
function closeStoryView(fromPop) {
  if (!SV.open) return;
  SV.open = false; cancelAnimationFrame(SV.raf);
  SV.vids.forEach(v => { v.pause(); });
  $('sv').hidden = true; document.body.style.overflow = '';
  if (!fromPop) { try { if (history.state && history.state.sv) history.back(); } catch {} }
}
window.addEventListener('popstate', () => { if (SV.open) closeStoryView(true); });
SV.vids.forEach(v => v.addEventListener('ended', () => { if (SV.open && v === svVid() && !SV.early) svShow(SV.i + 1); }));
function svPause(on) {
  SV.paused = on; const v = svVid();
  if (on) v.pause(); else v.play().catch(() => {});
  $('svPaused').hidden = !on;
}
// tocar: izquierda vuelve, derecha avanza; mantener presionado pausa (como en los estados)
for (const [id, dir] of [['svPrev', -1], ['svNext', 1]]) {
  const el = $(id); let t0 = 0, held = false, timer = 0, y0 = 0;
  el.addEventListener('pointerdown', e => { t0 = Date.now(); y0 = e.clientY; held = false; timer = setTimeout(() => { held = true; $('sv').classList.add('hold'); svVid().pause(); }, 260); });
  const up = e => {
    clearTimeout(timer); $('sv').classList.remove('hold');
    if (e.type === 'pointercancel') { if (held && !SV.paused) svVid().play().catch(() => {}); return; }
    if (e.clientY - y0 > 90) { closeStoryView(); return; } // deslizar hacia abajo cierra
    if (held) { if (!SV.paused) svVid().play().catch(() => {}); return; }
    if (SV.paused) { svPause(false); return; }
    if (dir < 0 && svVid().currentTime > 1.2 && SV.i === 0) { svShow(0); return; }
    svShow(SV.i + dir);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
$('svClose').onclick = () => closeStoryView();
$('svDone').onclick = () => closeStoryView();
$('svAgain').onclick = () => { SV.paused = false; svShow(0); };
$('svPublish').onclick = () => { closeStoryView(); setTimeout(() => (SV.n > 1 ? $('queueBtn') : document.querySelector('#parts [data-status], #parts [data-share]')).click(), 250); };
$('svMute').onclick = () => { SV.muted = !SV.muted; SV.vids.forEach(v => { v.muted = SV.muted; }); $('svMute').textContent = SV.muted ? '🔇' : '🔊'; };
$('svOpen').onclick = () => openStoryView(0);
document.addEventListener('keydown', e => {
  if (!SV.open) return;
  if (e.key === 'Escape') closeStoryView();
  else if (e.key === 'ArrowRight') svShow(SV.i + 1);
  else if (e.key === 'ArrowLeft') svShow(SV.i - 1);
  else if (e.key === ' ') { e.preventDefault(); svPause(!SV.paused); }
});
{ const _rr3 = renderResults; renderResults = (...a) => { const r = _rr3(...a); const n = S.job ? S.job.parts.length : 0; $('svOpenSub').textContent = n > 1 ? tr('Las # partes seguidas, a pantalla completa').replace('#', n) : tr('A pantalla completa, como en los estados'); return r; }; }
// el saludo se vuelve a escribir al cambiar de idioma (no lo traduce el diccionario porque lleva el nombre del negocio)
['obLang', 'uiLang', 'setLang'].forEach(id => $(id) && $(id).addEventListener('change', () => setTimeout(paintHello, 50)));
// solo para pruebas automáticas (index.html?debug)
if (/[?&]debug\b/.test(location.search)) window.__dbg = { S, planParts, quietest, naturalCut, get planCache() { return planCache; } };

// ======================= v6.4 · bloque 2: portada, ganchos =======================
// ---------- portada: la imagen más nítida, colorida y bien expuesta del video ----------
const COVER = { cands: [], i: 0, key: '', img: null, busy: false };
function frameScore(g, w, h) {
  const d = g.getImageData(0, 0, w, h).data, n = w * h, gray = new Float32Array(n);
  let sl = 0, sl2 = 0, rgS = 0, rgS2 = 0, ybS = 0, ybS2 = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = d[p], gg = d[p + 1], b = d[p + 2], l = (0.299 * r + 0.587 * gg + 0.114 * b) / 255; gray[i] = l; sl += l; sl2 += l * l;
    const rg = r - gg, yb = 0.5 * (r + gg) - b; rgS += rg; rgS2 += rg * rg; ybS += yb; ybS2 += yb * yb;
  }
  const mean = sl / n, contrast = Math.sqrt(Math.max(0, sl2 / n - mean * mean));
  const sdRg = Math.sqrt(Math.max(0, rgS2 / n - (rgS / n) ** 2)), sdYb = Math.sqrt(Math.max(0, ybS2 / n - (ybS / n) ** 2));
  const color = (Math.sqrt(sdRg ** 2 + sdYb ** 2) + 0.3 * Math.hypot(rgS / n, ybS / n)) / 100;
  let lap = 0, lap2 = 0, m = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w]; lap += v; lap2 += v * v; m++; }
  const sharp = Math.sqrt(Math.max(0, lap2 / m - (lap / m) ** 2));
  if (mean < 0.08 || mean > 0.95) return -1; // negro o quemado
  return sharp * 6 + Math.min(1.2, color) * 0.8 + contrast * 1.5 - Math.abs(mean - 0.5) * 0.8;
}
async function findCovers() {
  if (!S.src || S.src.kind !== 'video' || !media || COVER.busy) return;
  const a = S.start || 0, b = S.end || S.src.duration || 0, key = `${S.src.name}|${a.toFixed(1)}|${b.toFixed(1)}`;
  if (COVER.key === key && COVER.cands.length) return paintCover();
  COVER.busy = true; COVER.key = key; COVER.cands = []; COVER.img = null; $('coverPick').hidden = false; $('coverInfo').textContent = tr('Buscando la mejor imagen…'); $('coverImg').removeAttribute('src');
  try {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = media.currentSrc || media.src;
    await new Promise(r => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 8000); });
    if (!v.videoWidth) return;
    const c = document.createElement('canvas'), w = 96, h = Math.max(32, Math.round(96 * v.videoHeight / v.videoWidth)); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), N = 16, sc = [];
    for (let k = 0; k < N; k++) {
      const t = a + (b - a) * (k + 0.5) / N;
      v.currentTime = t; await new Promise(r => { v.onseeked = r; setTimeout(r, 2500); });
      g.drawImage(v, 0, 0, w, h); sc.push({ t, s: frameScore(g, w, h) });
    }
    sc.sort((x, y) => y.s - x.s);
    // las 4 mejores, separadas al menos un 8 % del tramo entre sí
    const pick = []; for (const x of sc) { if (x.s < 0) continue; if (pick.every(p => Math.abs(p.t - x.t) > (b - a) * 0.08)) pick.push(x); if (pick.length === 4) break; }
    for (const p of pick) { v.currentTime = p.t; await new Promise(r => { v.onseeked = r; setTimeout(r, 2500); }); p.img = await createImageBitmap(v); }
    v.removeAttribute('src'); v.load();
    COVER.cands = pick; COVER.i = 0; paintCover();
  } catch (e) { console.warn('portada', e); $('coverInfo').textContent = tr('No pude elegir una portada.'); }
  finally { COVER.busy = false; }
}
function paintCover() {
  const c = COVER.cands[COVER.i]; if (!c) return;
  COVER.img = c.img;
  const cv = document.createElement('canvas'), k = 256 / c.img.height; cv.width = Math.round(c.img.width * k); cv.height = 256;
  cv.getContext('2d').drawImage(c.img, 0, 0, cv.width, cv.height);
  $('coverImg').src = cv.toDataURL('image/jpeg', 0.8);
  $('coverInfo').textContent = `${tr('Imagen del segundo')} ${fmt(Math.round(c.t))} · ${COVER.i + 1}/${COVER.cands.length}`;
}
$('coverNext').onclick = () => { if (!COVER.cands.length) return; COVER.i = (COVER.i + 1) % COVER.cands.length; paintCover(); };
$('coverOn').addEventListener('change', () => { $('coverPick').hidden = !$('coverOn').checked; if ($('coverOn').checked) findCovers(); });
['start', 'end'].forEach(id => $(id).addEventListener('change', () => { if ($('coverOn').checked) { COVER.key = ''; setTimeout(findCovers, 800); } }));
{ const _ls = loadSource; loadSource = async o => { COVER.key = ''; COVER.cands = []; COVER.img = null; const r = await _ls(o); $('coverPick').hidden = !$('coverOn').checked || !S.src || S.src.kind !== 'video'; if ($('coverOn').checked && S.src && S.src.kind === 'video') setTimeout(findCovers, 1500); return r; }; }
$('coverOn').checked = store.get('chk_coverOn', false); $('coverOn').addEventListener('change', () => store.set('chk_coverOn', $('coverOn').checked));
['capKeys', 'capEmoji'].forEach(id => { $(id).checked = store.get('chk_' + id, $(id).checked); $(id).addEventListener('change', () => store.set('chk_' + id, $(id).checked)); });

// ---------- ganchos con IA ----------
function uiLang() { return (document.documentElement.lang || 'es').slice(0, 2); }
function hookOffline(text) {
  const L = uiLang(), t = (text || '').toLowerCase();
  const price = (text || '').match(/\$\s?\d[\d.,]*|\d[\d.,]*\s?(mil|pesos|reales|dólares|usd)/i);
  const B = {
    es: { price: p => `¡Solo ${p}! 💰`, free: '¡Gratis! Mira cómo 🎁', ship: 'Envío a domicilio 🚚', today: 'Solo por hoy ⏰', new: 'Recién llegado ✨', q: '¿Sabías esto? 🤔', gen: ['Míralo hasta el final 👀', 'Esto te va a encantar 😍', 'Nadie te cuenta esto 🤫', 'Atento a lo que viene 🔥', 'No te lo pierdas 🙌'] },
    pt: { price: p => `Só ${p}! 💰`, free: 'Grátis! Veja como 🎁', ship: 'Entrega em casa 🚚', today: 'Só hoje ⏰', new: 'Acabou de chegar ✨', q: 'Você sabia? 🤔', gen: ['Veja até o final 👀', 'Você vai amar 😍', 'Ninguém te conta isso 🤫', 'Olha o que vem aí 🔥', 'Não perca 🙌'] },
    en: { price: p => `Only ${p}! 💰`, free: 'Free! See how 🎁', ship: 'Home delivery 🚚', today: 'Today only ⏰', new: 'Just arrived ✨', q: 'Did you know? 🤔', gen: ['Watch till the end 👀', "You'll love this 😍", 'Nobody tells you this 🤫', "Wait for what's next 🔥", "Don't miss it 🙌"] }
  }[L] || null;
  const b = B || { price: p => `¡Solo ${p}! 💰`, gen: ['Míralo hasta el final 👀'] };
  const out = [];
  if (price) out.push(b.price(price[0].trim()));
  if (/gratis|grátis|free/.test(t) && b.free) out.push(b.free);
  if (/envío|envio|domicilio|entrega|delivery/.test(t) && b.ship) out.push(b.ship);
  if (/hoy|hoje|today|promo|oferta/.test(t) && b.today) out.push(b.today);
  if (/nuev|novo|nova|new|lleg/.test(t) && b.new) out.push(b.new);
  if (/\?/.test(t) && b.q) out.push(b.q);
  const gen = [...b.gen].sort(() => Math.random() - 0.5);
  while (out.length < 3 && gen.length) out.push(gen.shift());
  return out.slice(0, 3);
}
async function transcriptForIdeas() {
  const w = knownWords() || (() => { for (const c of WC.values()) if (c.words.length) return c.words; return null; })();
  if (w) return w.map(x => x.w).join(' ');
  if (WH && S.src && S.src.uri && !whBroken) {
    const st = await whStatus($('asrModel').value);
    if (st && st.native && st.ready) {
      const a = S.start || 0, b = Math.min(S.end || S.src.duration || 40, a + 45);
      try { const ws = await whRange(a, b, $('asrModel').value, $('asrLang').value, true, ''); wcAdd(wcOf($('asrModel').value, $('asrLang').value), a, b, ws); return ws.map(x => x.w).join(' '); } catch {}
    }
  }
  return '';
}
$('hookAI').onclick = async () => {
  const btn = $('hookAI'); btn.disabled = true; const old = btn.textContent; btn.textContent = tr('Pensando ganchos…');
  let ideas = [];
  try {
    const text = await transcriptForIdeas(), key = gemKey(), L = uiLang();
    const name = (S.src && S.src.name || '').replace(/\.[^.]+$/, ''), biz = (profile().name || '');
    if (key) {
      const lang = { es: 'español', pt: 'portugués de Brasil', en: 'inglés' }[L] || 'español';
      const prompt = `Eres experto en marketing para ${dest().name} (${tr(dest().many)}). Escribe 3 ganchos MUY cortos (máximo 6 palabras cada uno), en ${lang}, para mostrar en los primeros 2 segundos del video y que la gente quiera verlo completo. Cada uno con un emoji al final. Solo las 3 líneas, sin numerar ni comillas.\nNegocio: ${biz || 'no indicado'}\nArchivo: ${name}\nLo que se dice en el video: ${text.slice(0, 1500) || '(sin voz)'}`;
      try { ideas = (await AI.geminiText(key, prompt)).split('\n').map(x => x.replace(/^[\s\-*\d.)"«]+|["»]+$/g, '').trim()).filter(x => x && x.length <= 60).slice(0, 3); } catch (e) { console.warn('gemini ganchos', e); }
    }
    if (ideas.length < 3) ideas = [...ideas, ...hookOffline(text)].slice(0, 3);
  } finally { btn.disabled = false; btn.textContent = old; }
  $('hookIdeas').innerHTML = ideas.map(x => `<button type="button">${esc(x)}</button>`).join('');
  $('hookIdeas').hidden = !ideas.length;
};
$('hookIdeas').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  $('hook').value = 'custom'; $('hookText').hidden = false; $('hookText').value = b.textContent;
  $('hook').dispatchEvent(new Event('change')); $('hookText').dispatchEvent(new Event('input'));
  $('hookIdeas').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
};

// ======================= v6.4 · bloque 3: publicación guiada y proyectos =======================
const PUB = { last: -1, away: false, t: 0 };
function markSent(i) {
  if (!S.job) return;
  const h = store.get('historial', []), j = h.find(x => x.id === S.job.id);
  if (j && j.parts[i]) { j.parts[i].sent = true; store.set('historial', h); }
}
// al volver de WhatsApp (u otra red), la app propone la parte siguiente
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !PUB.away || !S.job) return;
  PUB.away = false;
  if (Date.now() - PUB.t < 1500) return; // no se llegó a salir de verdad
  const n = S.job.parts.length, i = PUB.last, next = S.job.parts.findIndex((o, k) => k > i && !o.sent);
  if (navigator.vibrate) try { navigator.vibrate([12, 60, 12]); } catch {}
  if ($('sheet').classList.contains('open')) { $('sheetGo').classList.add('pulse'); setTimeout(() => $('sheetGo').classList.remove('pulse'), 2400); return; }
  if (next < 0) { toast(tr('¡Listo! Publicaste todas las partes 🎉')); return; }
  $('nextT').textContent = tr('✓ Parte # subida').replace('#', i + 1);
  $('nextS').textContent = tr('Sigue la parte # de #').replace('#', next + 1).replace('#', n);
  $('nextGo').textContent = tr('Subir parte #').replace('#', next + 1);
  $('nextGo').dataset.i = next; $('nextBar').hidden = false;
  clearTimeout(PUB.hideT); PUB.hideT = setTimeout(() => { $('nextBar').hidden = true; }, 20000);
});
$('nextGo').onclick = async () => { $('nextBar').hidden = true; try { await publishOne(+$('nextGo').dataset.i); } catch (err) { if (err.name !== 'AbortError') toast(err.message || 'No se pudo publicar'); } };
$('nextX').onclick = () => { $('nextBar').hidden = true; };

// ---------- proyectos: guardar y seguir después ----------
function projList() { return store.get('proyectos', []); }
function renderProjects() {
  const L = projList();
  $('projCard').hidden = !L.length;
  $('projList').innerHTML = L.map(p => `<div class="pj"><b>${esc(p.title || p.src.name)}<small>${esc(DESTS[p.style && p.style.dest] ? DESTS[p.style.dest].name : '')} · ${fmt(Math.round((p.end || 0) - (p.start || 0)))} · ${new Date(p.date).toLocaleString(LANG, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></b>
    <button type="button" class="small primary" data-po="${esc(p.id)}">${esc(tr('Abrir'))}</button><button type="button" class="small ghost" data-pd="${esc(p.id)}" aria-label="${esc(tr('Borrar'))}">🗑️</button></div>`).join('');
}
$('projSave').onclick = () => {
  if (!S.src) return;
  const id = S.projId || ('p' + Date.now().toString(36)), L = projList().filter(p => p.id !== id);
  const c = wcOf($('asrModel').value, $('asrLang').value);
  const p = {
    id, date: Date.now(), title: ($('title').value || S.src.name || '').replace(/\.[^.]+$/, '').slice(0, 60),
    src: { name: S.src.name, size: S.src.size || 0, kind: S.src.kind, uri: S.src.uri || null, mime: S.src.mime || '', duration: S.src.duration || 0 },
    start: S.start, end: S.end, plan: S.plan, manual: S.manual || null, style: snapshot(), free: S.free || [],
    words: c.words.length ? { model: $('asrModel').value, lang: $('asrLang').value, ivs: c.ivs, words: c.words } : null,
    titleText: $('title').value || ''
  };
  L.unshift(p); store.set('proyectos', L.slice(0, 20)); S.projId = id; renderProjects();
  $('projMsg').textContent = tr('Guardado ✓'); setTimeout(() => { $('projMsg').textContent = ''; }, 2500);
};
async function openProject(id) {
  const p = projList().find(x => x.id === id); if (!p) return;
  let o = null;
  if (NATIVE && p.src.uri) { try { if ((await WA.canRead({ uri: p.src.uri })).ok) o = { uri: p.src.uri, name: p.src.name, mime: p.src.mime, size: p.src.size }; } catch {} }
  if (!o) {
    toast(tr('Vuelve a elegir «#» para abrir el proyecto.').replace('#', p.src.name));
    o = await pickOne('video'); if (!o) return;
    if (o.name !== p.src.name && !confirm(tr('El archivo elegido tiene otro nombre. ¿Abrir el proyecto con este archivo?'))) return;
  }
  await loadSource(o);
  for (let k = 0; k < 80 && !S.analyzed; k++) await new Promise(r => setTimeout(r, 250));
  applyStyle(p.style);
  S.start = Math.max(0, Math.min(p.start, S.src.duration - 1)); S.end = Math.min(S.src.duration, p.end); syncInputs(); layoutScrub();
  if (p.plan) { S.plan = p.plan; document.querySelectorAll('#planCtl button').forEach(b => b.classList.toggle('on', b.dataset.v === S.plan)); }
  S.free = p.free || []; $('title').value = p.titleText || '';
  if (p.words) { const c = wcOf(p.words.model, p.words.lang); c.ivs = p.words.ivs; c.words = p.words.words; }
  S.projId = p.id; updateUI(); updatePlan();
  if (p.manual) { S.manual = { ...p.manual, sig: planSig() }; updatePlan(); }
  try { paintSecSums(); } catch {}
  toast(tr('Proyecto abierto: «#»').replace('#', p.title || p.src.name));
}
$('projList').onclick = async e => {
  const o = e.target.closest('[data-po]'), d = e.target.closest('[data-pd]');
  if (o) openProject(o.dataset.po);
  if (d) { store.set('proyectos', projList().filter(p => p.id !== d.dataset.pd)); renderProjects(); }
};
{ const _ls2 = loadSource; loadSource = async o => { S.projId = null; return _ls2(o); }; }
{ const _rh = renderHistory; renderHistory = (...a) => { const r = _rh(...a); renderProjects(); return r; }; }
renderProjects();

// ======================= v6.4 · bloque 5: mejor clip y copia de seguridad =======================
/** Un solo clip con el tramo más llamativo; empieza y termina en puntos naturales (pausa, frase, pulso o cambio de plano). */
function clipParts(s, e) {
  if (S.src.kind === 'video' && !S.vf) { ensureVF(); return []; }
  if (!S.analyzed) return [];
  const maxLen = Math.max(...dest().lens), len = Math.min(+$('clipLen').value || 30, maxLen, e - s);
  if (len < 3) return [];
  let score = A.interestPerSecond({ env: S.env, vf: S.src.kind === 'video' ? S.vf : null }, [s, e]);
  if ($('visAi').checked && S.vis && S.vis.key === S.src.name + S.src.size) score = blendVisual(score, s, S.vis);
  const words = knownWords();
  if (words) { // más peso a los segundos con voz
    const dens = new Float32Array(score.length); for (const w of words) { const i = Math.floor(w.s - s); if (i >= 0 && i < dens.length) dens[i]++; }
    const mx = Math.max(1, ...dens); score = score.map((v, i) => v * 0.75 + 0.25 * dens[i] / mx);
  }
  const w = A.pickHighlights(score, [s, e], len, 1, S.vf ? S.vf.cuts : [])[0];
  if (!w) return [];
  let [a, b] = w;
  if ($('smart').checked && S.envF) {
    a = naturalCut(Math.max(s, a - 1.2), Math.min(e - 3, a + 1.2));
    b = naturalCut(Math.max(a + 3, a + len - 3), Math.min(e, a + len));
  }
  a = snapFrame(a); b = Math.min(snapFrame(b), a + len);
  return [{ segs: [[a, b]], dur: b - a }];
}
$('clipLen').value = String(store.get('sel_clipLen', 30)); $('clipLen').addEventListener('change', () => { store.set('sel_clipLen', +$('clipLen').value); updatePlan(); });

// ---------- copia de seguridad ----------
const BK_KEYS = ['perfil', 'estilos', 'estiloActivo', 'proyectos', 'historial', 'ui', 'dest', 'limit', 'mode', 'quality', 'lang', 'waApp', 'sel_clipLen'];
function bkCollect() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (BK_KEYS.includes(k) || /^(sel_|chk_|limit_)/.test(k)) data[k] = localStorage.getItem(k);
  }
  return { app: 'cortador-estados', version: APP_VERSION, date: new Date().toISOString(), data };
}
$('bkExport').onclick = async () => {
  const name = `cortador-copia-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(bkCollect())], { type: 'application/json' });
  try {
    if (NATIVE) {
      const path = await writeNative(blob, 'copias', name);
      await WA.shareFiles({ paths: [path], pkg: 'com.google.android.apps.docs' });
      $('bkMsg').textContent = tr('Elige «Guardar en Drive» (o la carpeta que prefieras).');
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
      $('bkMsg').textContent = tr('Copia descargada.');
    }
  } catch (e) { $('bkMsg').textContent = String(e.message || e).slice(0, 120); }
};
async function bkRestore(text) {
  let j; try { j = JSON.parse(text); } catch { $('bkMsg').textContent = tr('Ese archivo no es una copia de la app.'); return; }
  if (!j || j.app !== 'cortador-estados' || !j.data) { $('bkMsg').textContent = tr('Ese archivo no es una copia de la app.'); return; }
  const n = Object.keys(j.data).length;
  if (!confirm(tr('¿Restaurar la copia del #? Se reemplazarán tus ajustes actuales.').replace('#', new Date(j.date).toLocaleDateString(LANG)))) return;
  for (const [k, v] of Object.entries(j.data)) localStorage.setItem(k, v);
  $('bkMsg').textContent = tr('Copia restaurada (# datos). Reiniciando…').replace('#', n);
  setTimeout(() => location.reload(), 900);
}
$('bkImport').onclick = async () => {
  if (NATIVE) {
    try { const o = await nativePick(['application/json', 'text/plain', 'application/octet-stream']); if (!o) return; const f = await ensureFile(o); await bkRestore(await f.text()); }
    catch (e) { $('bkMsg').textContent = String(e.message || e).slice(0, 120); }
  } else { $('bkFile').value = ''; $('bkFile').onchange = async () => { const f = $('bkFile').files[0]; if (f) await bkRestore(await f.text()); }; $('bkFile').click(); }
};
