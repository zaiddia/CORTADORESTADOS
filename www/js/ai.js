// Funciones de IA: voces naturales, música generativa (teléfono y nube), visión (momentos clave) y mejora de fotos.
// Los modelos se descargan una sola vez y quedan guardados en el teléfono.

const TJS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.web.min.js';
const MPA = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@1.3.0';
const KOKORO = 'https://huggingface.co/litert-community/Kokoro-82M/resolve/main/kokoro_int8_gpu_fp16.litertlm';
const CACHE = 'cortador-modelos-v1';

// ---------- descargas con caché ----------
export async function cachedBytes(url, onProgress) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); onProgress && onProgress(1); return b; } } catch {}
  const res = await fetch(url); if (!res.ok) throw new Error(`descarga ${res.status}`);
  const total = +res.headers.get('content-length') || 0, reader = res.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress && total && onProgress(got / total); }
  const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  try { if (cache) await cache.put(url, new Response(out)); } catch {}
  return out;
}
export async function isCached(url) { try { return !!(await (await caches.open(CACHE)).match(url)); } catch { return false; } }
export async function uncache(url) { try { await (await caches.open(CACHE)).delete(url); } catch {} }
export const MODEL_URLS = { kokoro: KOKORO };

// ---------- voces naturales (Kokoro-82M con MediaPipe) ----------
export const NAT_VOICES = {
  es: [['ef_dora', 'Dora (mujer)'], ['em_alex', 'Álex (hombre)'], ['em_santa', 'Santa (hombre)']],
  pt: [['pf_dora', 'Dora (mulher)'], ['pm_alex', 'Alex (homem)'], ['pm_santa', 'Santa (homem)']],
  en: [['af_heart', 'Heart (woman)'], ['af_bella', 'Bella (woman)'], ['am_michael', 'Michael (man)'], ['bf_emma', 'Emma (UK woman)'], ['bm_george', 'George (UK man)']]
};
export const NAT_LOCALE = { es: 'es', pt: 'pt-BR', en: 'en-US' };
export const voiceLang = id => (id || '')[0] === 'e' ? 'es' : (id || '')[0] === 'p' ? 'pt' : 'en';
let ttsP = null;
export function loadNatural(onProgress) {
  if (!ttsP) ttsP = (async () => {
    const M = await import(`${MPA}/audio_bundle.mjs`);
    const fileset = await M.FilesetResolver.forAudioTasks(`${MPA}/wasm`);
    const bytes = await cachedBytes(KOKORO, onProgress);
    try { return await M.TextToSpeech.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' }, defaultVoiceId: 'ef_dora' }); }
    catch (e) { return await M.TextToSpeech.createFromModelBuffer(fileset, bytes); }
  })().catch(e => { ttsP = null; throw e; });
  return ttsP;
}
/** Sintetiza con voz natural. Devuelve {wav: Uint8Array, dur, samples, rate}. */
export async function natSpeak(text, voiceId = 'ef_dora', rate = 1, onProgress) {
  const tts = await loadNatural(onProgress);
  const r = await tts.synthesize(text, { voiceId, locale: NAT_LOCALE[voiceLang(voiceId)] });
  let s = r.samples, sr = r.sampleRateHz || 24000;
  if (rate && Math.abs(rate - 1) > 0.02) { const n = Math.floor(s.length / rate), o = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * rate, k = Math.floor(x), f = x - k; o[i] = (s[k] || 0) * (1 - f) + (s[k + 1] || 0) * f; } s = o; }
  return { wav: wavMono(s, sr), dur: s.length / sr, samples: s, rate: sr };
}
export function wavMono(s, sr) {
  const b = new DataView(new ArrayBuffer(44 + s.length * 2)), w = (o, t) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); b.setUint32(4, 36 + s.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, sr, true); b.setUint32(28, sr * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, s.length * 2, true);
  let pk = 0; for (let i = 0; i < s.length; i++) pk = Math.max(pk, Math.abs(s[i])); const g = pk > 0.98 ? 0.98 / pk : 1;
  for (let i = 0; i < s.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s[i] * g)) * 32767, true);
  return new Uint8Array(b.buffer);
}

// ---------- música generativa ----------
const STYLE_EN = {
  alegre: 'upbeat happy pop, bright piano, plucked guitar, claps, catchy melody', urbana: 'latin reggaeton, dembow rhythm, 808 bass, marimba lead, party',
  relajada: 'chill lofi hip hop, warm rhodes piano, vinyl crackle, soft drums, relaxing', romantica: 'romantic ballad, nylon guitar arpeggios, soft piano, strings, emotional',
  electronica: 'energetic house music, four on the floor, supersaw chords, driving bass', tropical: 'tropical house, marimba, steel drums, shaker, summer vibe',
  acustica: 'acoustic folk pop, strummed acoustic guitar, whistle melody, warm', motivacional: 'uplifting corporate pop, piano, strings, inspiring build',
  cinematica: 'epic cinematic orchestral, big drums, brass, strings, heroic', trap: 'dark trap beat, 808 bass, hi-hat rolls, bells melody', navidena: 'christmas music, sleigh bells, glockenspiel, festive orchestra'
};
export function musicPrompt(style, descEn, bpm) {
  return [descEn, STYLE_EN[style] || '', bpm ? `${Math.round(bpm)} BPM` : '', 'instrumental, no vocals, high quality, stereo'].filter(Boolean).join(', ');
}
/** Música en el teléfono (Stable Audio 3 Small). plugin = MusicAI. Devuelve ruta del WAV. */
export async function phoneMusic(plugin, { prompt, seconds = 20, seed, onProgress }) {
  const st = await plugin.status();
  if (!st.ready) await plugin.prepare();
  const tp = await plugin.tokenizerPath();
  const T = await import(TJS);
  const fileSrc = p => window.Capacitor.convertFileSrc('file://' + p);
  const tj = await (await fetch(fileSrc(tp.json))).json(), tc = await (await fetch(fileSrc(tp.config))).json();
  const tok = new T.GemmaTokenizer(tj, tc);
  const enc = await tok(prompt, { padding: 'max_length', truncation: true, max_length: 256 });
  const ids = Array.from(enc.input_ids.data, Number), mask = Array.from(enc.attention_mask.data, Number);
  return plugin.generate({ ids, mask, seconds: Math.max(5, Math.min(47, seconds)), steps: 8, seed: seed ?? Math.floor(Math.random() * 1e8) });
}
/** Música en la nube con ACE-Step 1.5 (fal.ai). Devuelve Uint8Array del audio. */
export async function cloudMusic({ key, prompt, lyrics, seconds = 30, bpm, http }) {
  const body = { prompt: prompt.slice(0, 500), lyrics: (lyrics && lyrics.trim()) || '[Instrumental]', duration: Math.max(10, Math.min(240, Math.round(seconds))), thinking: false };
  if (bpm) body.bpm = Math.round(bpm);
  const headers = { Authorization: `Key ${key}`, 'Content-Type': 'application/json' };
  let data;
  if (http) { const r = await http.request({ method: 'POST', url: 'https://fal.run/fal-ai/ace-step-1.5', headers, data: body, connectTimeout: 30000, readTimeout: 300000 }); if (r.status >= 400) throw new Error(cloudErr(r.status, r.data)); data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; }
  else { const r = await fetch('https://fal.run/fal-ai/ace-step-1.5', { method: 'POST', headers, body: JSON.stringify(body) }); if (!r.ok) throw new Error(cloudErr(r.status, await r.text())); data = await r.json(); }
  const url = (data.audio && data.audio.url) || (data.audios && data.audios[0] && data.audios[0].url);
  if (!url) throw new Error('respuesta sin audio');
  if (http) { const r = await http.request({ method: 'GET', url, responseType: 'blob', readTimeout: 120000 }); const bin = atob(r.data); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return { bytes: out, url, bpm: data.bpm }; }
  return { bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()), url, bpm: data.bpm };
}
function cloudErr(status, d) {
  if (status === 401 || status === 403) return 'clave no válida';
  if (status === 402) return 'sin saldo en la cuenta de fal.ai';
  return `error ${status}: ${String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 120)}`;
}

// ---------- visión: qué tan «buena» se ve cada escena (CLIP) ----------
let clipP = null;
const POS = ['a beautiful photo', 'people smiling and having fun', 'an exciting action moment', 'a delicious food close up', 'a product beautifully displayed', 'a stunning landscape'];
const NEG = ['a blurry photo', 'a dark underexposed photo', 'a boring empty scene', 'a black screen', 'a photo of a wall'];
export function loadClip(onProgress) {
  if (!clipP) clipP = (async () => {
    const T = await import(TJS);
    return T.pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32', { dtype: 'q8', progress_callback: p => { if (p.status === 'progress' && p.total) onProgress && onProgress(p.loaded / p.total); } });
  })().catch(e => { clipP = null; throw e; });
  return clipP;
}
/** Puntúa cuadros de un video (0..1 por muestra). Devuelve {times, scores}. */
export async function visualScores(url, [s, e], { maxFrames = 60, onProgress } = {}) {
  const clf = await loadClip(p => onProgress && onProgress(p * 0.3, 'model'));
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video')); });
  const n = Math.max(4, Math.min(maxFrames, Math.ceil((e - s) / 1.5))), step = (e - s) / n;
  const c = document.createElement('canvas'); c.width = 224; c.height = 224; const g = c.getContext('2d');
  const T = await import(TJS), times = [], scores = [];
  for (let k = 0; k < n; k++) {
    const t = s + step * (k + 0.5); v.currentTime = t; await new Promise(r => { v.onseeked = r; setTimeout(r, 2000); });
    const sc = Math.max(224 / v.videoWidth, 224 / v.videoHeight), w = v.videoWidth * sc, h = v.videoHeight * sc; g.drawImage(v, (224 - w) / 2, (224 - h) / 2, w, h);
    const img = new T.RawImage(new Uint8ClampedArray(g.getImageData(0, 0, 224, 224).data), 224, 224, 4);
    const out = await clf(img, [...POS, ...NEG]);
    const pos = out.filter(o => POS.includes(o.label)).reduce((a, o) => a + o.score, 0);
    times.push(t); scores.push(pos); onProgress && onProgress(0.3 + 0.7 * (k + 1) / n, 'frames');
  }
  return { times, scores };
}

// ---------- mejora de fotos (superresolución x2) ----------
let srP = null;
export function loadUpscaler(onProgress) {
  if (!srP) srP = (async () => { const T = await import(TJS); return T.pipeline('image-to-image', 'Xenova/swin2SR-classical-sr-x2-64', { dtype: 'q8', progress_callback: p => { if (p.status === 'progress' && p.total) onProgress && onProgress(p.loaded / p.total); } }); })().catch(e => { srP = null; throw e; });
  return srP;
}
/** Si la foto es pequeña (lado mayor < 900 px), la duplica con IA y la afina un poco. Devuelve un File nuevo o el mismo. */
export async function enhancePhoto(file, onProgress) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const W = img.naturalWidth, H = img.naturalHeight;
  if (Math.max(W, H) >= 900) { URL.revokeObjectURL(url); return file; }
  const T = await import(TJS), up = await loadUpscaler(onProgress);
  const lim = 480, k = Math.min(1, lim / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
  const raw = new T.RawImage(new Uint8ClampedArray(c.getContext('2d').getImageData(0, 0, w, h).data), w, h, 4).rgb();
  const out = await up(raw);
  const res = Array.isArray(out) ? out[0] : out;
  const oc = document.createElement('canvas'); oc.width = res.width; oc.height = res.height;
  const rgba = res.channels === 4 ? res.data : (() => { const a = new Uint8ClampedArray(res.width * res.height * 4); for (let i = 0, j = 0; i < a.length; i += 4, j += 3) { a[i] = res.data[j]; a[i + 1] = res.data[j + 1]; a[i + 2] = res.data[j + 2]; a[i + 3] = 255; } return a; })();
  oc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), res.width, res.height), 0, 0);
  URL.revokeObjectURL(url);
  const blob = await new Promise(r => oc.toBlob(r, 'image/jpeg', 0.93));
  return new File([blob], (file.name || 'foto').replace(/\.\w+$/, '') + '-ia.jpg', { type: 'image/jpeg' });
}
