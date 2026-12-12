// Funciones de IA: voces naturales, música generativa (teléfono y nube), visión (momentos clave) y mejora de fotos.
// Los modelos se descargan una sola vez y quedan guardados en el teléfono.

const TJS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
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
// ---------- Gemini (gratis con clave de Google AI Studio) ----------
const GAPI = 'https://generativelanguage.googleapis.com/v1beta';
export const GEM_VOICES = [['Kore', 'Kore (firme)'], ['Aoede', 'Aoede (ligera)'], ['Leda', 'Leda (juvenil)'], ['Sulafat', 'Sulafat (cálida)'], ['Achernar', 'Achernar (suave)'],
  ['Puck', 'Puck (alegre)'], ['Charon', 'Charon (informativa)'], ['Fenrir', 'Fenrir (entusiasta)'], ['Orus', 'Orus (firme)'], ['Gacrux', 'Gacrux (madura)']];
const TTS_MODELS = ['gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-tts-preview'];
const TEXT_MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
class GemError extends Error { constructor(msg, code) { super(msg); this.code = code; } }
async function gemPost(url, key, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
  if (!r.ok) {
    const m = (j && j.error && j.error.message) || txt.slice(0, 160);
    if (r.status === 429) throw new GemError('límite gratuito de hoy alcanzado', 429);
    if (r.status === 400 && /API key/i.test(m)) throw new GemError('clave no válida', 401);
    if (r.status === 403) throw new GemError('clave no válida o sin permiso', 403);
    throw new GemError(m, r.status);
  }
  return j;
}
function pcmToWav(b64, rate = 24000) {
  const bin = atob(b64), n = bin.length >> 1, s = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; s[i] = v / 32768; }
  return { samples: s, rate };
}
/** Voz con Gemini TTS. Devuelve {wav, dur, samples, rate}. Lanza GemError(429) si se acabó la cuota gratuita. */
export async function geminiSpeak(key, text, voice = 'Kore', style = '') {
  let lastErr = null;
  for (const model of TTS_MODELS) {
    try {
      const j = await gemPost(`${GAPI}/models/${model}:generateContent`, key, {
        contents: [{ parts: [{ text: style ? `${style}: ${text}` : text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
      });
      const part = j.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
      if (!part) throw new GemError('respuesta sin audio', 500);
      const rate = +(/rate=(\d+)/.exec(part.inlineData.mimeType || '') || [0, 24000])[1];
      const { samples } = pcmToWav(part.inlineData.data, rate);
      return { wav: wavMono(samples, rate), dur: samples.length / rate, samples, rate };
    } catch (e) { lastErr = e; if (e.code === 401 || e.code === 403) throw e; }
  }
  throw lastErr;
}
/** Texto con Gemini (gratis). */
export async function geminiText(key, prompt) {
  let lastErr = null;
  for (const model of TEXT_MODELS) {
    try {
      const j = await gemPost(`${GAPI}/models/${model}:generateContent`, key, { contents: [{ parts: [{ text: prompt }] }] });
      const t = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
      if (t) return t;
    } catch (e) { lastErr = e; if (e.code === 401 || e.code === 403 || e.code === 429) throw e; }
  }
  throw lastErr || new GemError('sin respuesta', 500);
}
/** Traduce una lista de frases con Gemini, conservando el orden. */
export async function geminiTranslate(key, texts, from, to) {
  const names = { es: 'español', pt: 'portugués de Brasil', en: 'inglés', fr: 'francés', it: 'italiano', de: 'alemán' };
  const out = await geminiText(key, `Traduce cada línea del ${names[from] || from} al ${names[to] || to}, de forma natural y breve para narrar en un video. Devuelve SOLO un arreglo JSON de cadenas, en el mismo orden y con la misma cantidad de elementos.\n${JSON.stringify(texts)}`);
  const m = /\[[\s\S]*\]/.exec(out); const arr = m ? JSON.parse(m[0]) : null;
  if (!Array.isArray(arr) || arr.length !== texts.length) throw new GemError('traducción incompleta', 500);
  return arr.map(String);
}
/** Prompt listo para pegar en la app Gemini y crear una canción. */
export function geminiSongPrompt(style, desc, seconds, lang = 'es') {
  const s = STYLE_EN[style] || '';
  const L = { es: 'Crea una canción', pt: 'Crie uma música', en: 'Create a song' }[lang] || 'Crea una canción';
  return `${L}: ${desc || s}. ${s ? 'Style: ' + s + '. ' : ''}${seconds ? `~${Math.round(seconds)} s. ` : ''}${lang === 'en' ? 'Lyrics in English.' : lang === 'pt' ? 'Letra em português.' : 'Letra en español.'}`;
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

// ---------- mejora de fotos ----------
// En el teléfono: Real-ESRGAN (IA, x4) con ONNX Runtime nativo. En el navegador: ampliación y enfoque clásicos.
/** Si la foto es pequeña (lado mayor < 900 px), la amplía. opts.native(file) hace la versión con IA. Devuelve un File nuevo o el mismo. */
export async function enhancePhoto(file, opts = {}) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const W = img.naturalWidth, H = img.naturalHeight;
  if (Math.max(W, H) >= 900) { URL.revokeObjectURL(url); return file; }
  if (opts.native) { URL.revokeObjectURL(url); return opts.native(file); }
  // respaldo sin IA: ampliar x2 con suavizado y aplicar una máscara de enfoque
  const w = W * 2, h = H * 2, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), a = d.data, b = new Uint8ClampedArray(a), amt = 0.6;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let ch = 0; ch < 3; ch++) {
    const i = (y * w + x) * 4 + ch, blur = (b[i - 4] + b[i + 4] + b[i - w * 4] + b[i + w * 4] + 4 * b[i]) / 8;
    a[i] = b[i] + amt * (b[i] - blur);
  }
  g.putImageData(d, 0, 0); URL.revokeObjectURL(url);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93));
  return new File([blob], (file.name || 'foto').replace(/\.\w+$/, '') + '-mejor.jpg', { type: 'image/jpeg' });
}

// ---------- centro de IA: qué hay descargado ----------
export async function tjsKeys() { try { return (await (await caches.open('transformers-cache')).keys()).map(r => r.url); } catch { return []; } }
export async function tjsHas(part, must = 'onnx') { return (await tjsKeys()).some(u => u.includes(part) && u.includes(must)); }
export async function tjsDel(part) { try { const c = await caches.open('transformers-cache'); for (const r of await c.keys()) if (r.url.includes(part)) await c.delete(r); } catch {} }
export async function preloadClip(onProgress) {
  if (clipP) { onProgress && onProgress(1); return; }
  const T = await import(TJS);
  const p = await T.pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32', { dtype: 'q8', progress_callback: e => { if (e.status === 'progress' && e.total) onProgress && onProgress(e.loaded / e.total); } });
  try { await p.dispose(); } catch {}
}
export async function preloadVoices(onProgress) { await cachedBytes(KOKORO, onProgress); }
