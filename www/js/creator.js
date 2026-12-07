import { tr } from './i18n.js';
// Montaje automático al ritmo y plantillas (collage, antes/después, top 3, oferta, cumpleaños).

export const MODES = {
  montage: { title: 'Montaje al ritmo', min: 2, max: 20, hint: 'Elige varias fotos y videos, y una canción. La app corta al compás de la música.' },
  collage: { title: 'Collage animado', min: 2, max: 6, hint: 'De 2 a 6 fotos o videos en una sola pantalla.' },
  beforeafter: { title: 'Antes y después', min: 2, max: 2, hint: 'Dos fotos o videos: primero el «antes» y luego el «después».' },
  top3: { title: 'Top 3', min: 3, max: 5, hint: 'Tus productos o momentos favoritos en cuenta regresiva. Escribe un título para cada uno.' },
  offer: { title: 'Oferta del día', min: 1, max: 3, hint: 'Una o varias fotos del producto con precio, cuenta regresiva y tu contacto.' },
  birthday: { title: 'Cumpleaños', min: 1, max: 4, hint: 'Fotos o videos de la persona, con su nombre y confeti.' },
  versus: { title: '¿Este o este?', min: 2, max: 2, hint: 'Dos opciones una sobre otra. Tus contactos responden A o B y te escriben.' }
};

const W = 720, H = 1280, FPS = 30;
const fill = (i, d, kind) => `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS},format=yuv420p${kind === 'image' ? `,zoompan=z='min(1+0.0016*on,1.12)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${W}x${H}:fps=${FPS}` : ''},trim=duration=${d.toFixed(3)},setpts=PTS-STARTPTS`;
function inputFor(it, ss, d) {
  return it.kind === 'image'
    ? ['-loop', '1', '-framerate', String(FPS), '-t', String(d + 0.2), '-i', it.path]
    : ['-stream_loop', '-1', '-ss', String(Math.max(0, ss)), '-t', String(d + 0.2), '-i', it.path];
}

/**
 * Arma los argumentos de ffmpeg y las capas de texto para una plantilla.
 * spec: {mode, items:[{path, kind, dur, title}], dur, cuts (montaje), texts..., stickers...}
 * Devuelve {args, filters, vout, total, layerOpts}
 */
export function buildVisual(spec) {
  const { mode, items } = spec, args = [], fs = [];
  let total = spec.dur, vout;
  const texts = [];
  if (mode === 'montage') {
    const cuts = spec.cuts; total = cuts[cuts.length - 1] - cuts[0];
    const cursor = items.map(it => it.kind === 'video' ? Math.min(it.dur * 0.15, Math.max(0, it.dur - 3)) : 0);
    for (let k = 0; k < cuts.length - 1; k++) {
      const d = cuts[k + 1] - cuts[k], i = k % items.length, it = items[i];
      if (it.kind === 'video' && cursor[i] + d > it.dur) cursor[i] = 0;
      args.push(...inputFor(it, cursor[i], d)); fs.push(fill(k, d, it.kind) + `[c${k}]`);
      if (it.kind === 'video') cursor[i] += d + 0.5;
    }
    const n = cuts.length - 1;
    fs.push(`${Array.from({ length: n }, (_, k) => `[c${k}]`).join('')}concat=n=${n}:v=1:a=0[vout]`);
  } else if (mode === 'collage' || mode === 'versus') {
    const n = items.length, layouts = {
      2: [[0, 0, 1, .5], [0, .5, 1, .5]],
      3: [[0, 0, 1, .5], [0, .5, .5, .5], [.5, .5, .5, .5]],
      4: [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]],
      5: [[0, 0, 1, .4], [0, .4, .5, .3], [.5, .4, .5, .3], [0, .7, .5, .3], [.5, .7, .5, .3]],
      6: [[0, 0, .5, 1 / 3], [.5, 0, .5, 1 / 3], [0, 1 / 3, .5, 1 / 3], [.5, 1 / 3, .5, 1 / 3], [0, 2 / 3, .5, 1 / 3], [.5, 2 / 3, .5, 1 / 3]]
    }[n];
    const gap = 8;
    args.push('-f', 'lavfi', '-t', String(total + 0.2), '-i', `color=c=0x0b141a:s=${W}x${H}:r=${FPS}`);
    let last = '[0:v]';
    items.forEach((it, k) => {
      const [x, y, w, h] = layouts[k], cw = Math.round(w * W) - gap * 2, ch = Math.round(h * H) - gap * 2;
      args.push(...inputFor(it, Math.min(it.dur * 0.1 || 0, 2), total));
      const ev = it.kind === 'image' ? `,zoompan=z='min(1+0.0012*on,1.1)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${cw & ~1}x${ch & ~1}:fps=${FPS}` : '';
      fs.push(`[${k + 1}:v]scale=${cw & ~1}:${ch & ~1}:force_original_aspect_ratio=increase,crop=${cw & ~1}:${ch & ~1},setsar=1,fps=${FPS}${ev},trim=duration=${total.toFixed(3)},setpts=PTS-STARTPTS[g${k}]`);
      fs.push(`${last}[g${k}]overlay=${Math.round(x * W) + gap}:${Math.round(y * H) + gap}:shortest=0:eof_action=repeat[o${k}]`);
      last = `[o${k}]`;
    });
    fs.push(`${last}trim=duration=${total.toFixed(3)},format=yuv420p[vout]`);
    if (mode === 'versus') {
      texts.push({ s: 0, e: total, text: 'A', style: 'number', x: 0.13, y: 0.08 }, { s: 0, e: total, text: 'B', style: 'number', x: 0.13, y: 0.58 });
      texts.push({ s: 0, e: total, text: spec.title || tr('¿Cuál prefieres? Responde A o B'), style: 'tag', y: 0.5 });
    }
  } else {
    // secuencias con fundido: antes/después, top 3, oferta, cumpleaños
    const order = mode === 'top3' ? items.map((_, i) => i).reverse() : items.map((_, i) => i);
    const XF = mode === 'beforeafter' ? 0.7 : 0.45, n = order.length;
    const each = (total + XF * (n - 1)) / n;
    order.forEach((i, k) => { const it = items[i]; args.push(...inputFor(it, Math.min(it.dur * 0.1 || 0, 1), each)); fs.push(fill(k, each, it.kind) + `[s${k}]`); });
    let last = '[s0]';
    for (let k = 1; k < n; k++) {
      const off = k * (each - XF);
      fs.push(`${last}[s${k}]xfade=transition=${mode === 'beforeafter' ? 'wipeleft' : 'fade'}:duration=${XF}:offset=${off.toFixed(3)}[x${k}]`);
      last = `[x${k}]`;
    }
    fs.push(`${last}trim=duration=${total.toFixed(3)},format=yuv420p[vout]`);
    const seg = k => [Math.max(0, k * (each - XF) + (k ? XF / 2 : 0)), Math.min(total, (k + 1) * (each - XF) + XF / 2)];
    if (mode === 'beforeafter') {
      texts.push({ ...rng(seg(0)), text: spec.labels?.[0] || tr('ANTES'), style: 'tag', y: 0.08 });
      texts.push({ ...rng(seg(1)), text: spec.labels?.[1] || tr('DESPUÉS'), style: 'tag', y: 0.08 });
    } else if (mode === 'top3') {
      order.forEach((i, k) => {
        const [a, b] = seg(k);
        texts.push({ s: a, e: b, text: '#' + (n - k), style: 'number', x: 0.2, y: 0.14 });
        if (items[i].title) texts.push({ s: a + 0.2, e: b, text: items[i].title, style: 'title', y: 0.66 });
      });
      if (spec.title) texts.push({ s: 0, e: Math.min(2.5, total), text: spec.title, style: 'tag', y: 0.06 });
    } else if (mode === 'offer') {
      if (spec.title) texts.push({ s: 0, e: total, text: spec.title, style: 'title', y: 0.54 });
    } else if (mode === 'birthday') {
      texts.push({ s: 0.3, e: total, text: spec.title || tr('¡Feliz cumpleaños!'), style: 'big', y: 0.13 });
    }
    vout = '[vout]';
  }
  return { args, filters: fs, total, texts };
}
const rng = ([s, e]) => ({ s, e });

/** Audio: canción (desde un punto) + voz en off opcional, con fundidos y atenuación bajo la voz. */
export function buildAudio({ firstIndex, song, voice, total }) {
  const args = [], fs = []; let idx = firstIndex, map = null;
  let songL = null, voiceL = null;
  if (song) { args.push('-stream_loop', '-1', '-ss', String(song.start || 0), '-t', String(total + 0.5), '-i', song.path); songL = `[${idx++}:a]`; }
  if (voice) { args.push('-i', voice.path); voiceL = `[${idx++}:a]`; }
  const fmt = 'aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo';
  if (songL && voiceL) {
    const a = (voice.at || 0.3), b = a + (voice.dur || 5);
    fs.push(`${songL}${fmt},volume='if(between(t,${a.toFixed(2)},${b.toFixed(2)}),0.28,1)':eval=frame,afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[sb]`,
      `${voiceL}${fmt},adelay=${Math.round(a * 1000)}|${Math.round(a * 1000)},apad[vv]`, `[sb][vv]amix=inputs=2:duration=first:normalize=0,${fmt}[aout]`);
    map = '[aout]';
  } else if (songL) {
    fs.push(`${songL}${fmt},afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[aout]`); map = '[aout]';
  } else if (voiceL) {
    const a = voice.at || 0.3;
    fs.push(`${voiceL}${fmt},adelay=${Math.round(a * 1000)}|${Math.round(a * 1000)},apad[aout]`); map = '[aout]';
  }
  return { args, filters: fs, map };
}
