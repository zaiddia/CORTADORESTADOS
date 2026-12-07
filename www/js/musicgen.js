// Música original generada en el teléfono (libre de derechos): batería, bajo, acordes y melodía por estilo.

export const STYLES = {
  alegre: { name: 'Alegre', bpm: 118, prog: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], minor: false, drums: 'pop', lead: 'arp', wave: 'triangle' },
  relajada: { name: 'Relajada', bpm: 82, prog: [[2, 5, 9, 12], [7, 11, 14, 17], [0, 4, 7, 11], [9, 12, 16, 19]], minor: false, drums: 'lofi', lead: 'keys', wave: 'sine' },
  urbana: { name: 'Urbana', bpm: 95, prog: [[9, 12, 16], [5, 9, 12], [0, 4, 7], [7, 11, 14]], minor: true, drums: 'dembow', lead: 'pluck', wave: 'square' },
  romantica: { name: 'Romántica', bpm: 72, prog: [[0, 4, 7], [9, 12, 16], [5, 9, 12], [7, 11, 14]], minor: false, drums: 'soft', lead: 'piano', wave: 'triangle' },
  electronica: { name: 'Electrónica', bpm: 124, prog: [[9, 12, 16], [5, 9, 12], [0, 4, 7], [7, 11, 14]], minor: true, drums: 'house', lead: 'stab', wave: 'sawtooth' },
  navidena: { name: 'Navideña', bpm: 110, prog: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]], minor: false, drums: 'bells', lead: 'bell', wave: 'sine' }
};

function rnd(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

/** Genera una pista. Devuelve {blob (WAV), duration}. */
export async function generateTrack(styleKey, seconds = 60, seed = Date.now()) {
  const st = STYLES[styleKey] || STYLES.alegre, R = rnd(seed), sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
  const master = ctx.createGain(); master.gain.value = 0.8;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp); comp.connect(ctx.destination);
  const noise = ctx.createBuffer(1, sr, sr); { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const key = 48 + Math.floor(R() * 7) - 3, beat = 60 / st.bpm, bar = beat * 4;
  const bars = Math.floor(seconds / bar);

  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const kick = (t, v = 1) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); env(g, t, 0.003, 0.9 * v, 0.32); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.4); };
  const noiseHit = (t, f, q, peak, d, type = 'bandpass') => { const s = ctx.createBufferSource(); s.buffer = noise; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); env(g, t, 0.002, peak, d); s.connect(fl); fl.connect(g); g.connect(master); s.start(t, R() * 0.5); s.stop(t + d + 0.05); };
  const snare = (t, v = 1) => { noiseHit(t, 1900, 0.8, 0.45 * v, 0.18); const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = 185; env(g, t, 0.002, 0.25 * v, 0.1); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.15); };
  const clap = t => { for (let k = 0; k < 3; k++) noiseHit(t + k * 0.012, 1400, 1.2, 0.3, 0.08); noiseHit(t + 0.036, 1400, 1.2, 0.25, 0.2); };
  const hat = (t, open = false, v = 1) => noiseHit(t, 8000, 0.6, 0.12 * v, open ? 0.22 : 0.04, 'highpass');
  const tone = (t, midi, dur, type, peak, cutoff = 2500, attack = 0.01) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = hz(midi); fl.type = 'lowpass'; fl.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack); g.gain.setTargetAtTime(0.0001, t + Math.max(attack, dur * 0.6), dur * 0.35);
    o.connect(fl); fl.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.6);
  };
  const pad = (t, notes, dur) => notes.forEach(n => [-6, 6].forEach(cents => {
    const o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
    o.type = st.drums === 'lofi' ? 'triangle' : 'sawtooth'; o.frequency.value = hz(n); o.detune.value = cents; fl.type = 'lowpass'; fl.frequency.value = 1300;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.035, t + 0.25); g.gain.setValueAtTime(0.035, t + dur - 0.2); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(fl); fl.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }));
  const bell = (t, midi, peak = 0.12) => { [1, 2.76, 5.4].forEach((m, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz(midi) * m; env(g, t, 0.002, peak / (i + 1), 1.2 / (i + 1)); o.connect(g); g.connect(master); o.start(t); o.stop(t + 1.5); }); };

  for (let b = 0; b < bars; b++) {
    const t0 = b * bar, chord = st.prog[b % st.prog.length].map(n => n + key + (st.minor ? -3 + 3 : 0));
    const section = b < 2 ? 'intro' : (Math.floor((b - 2) / 8) % 2 ? 'B' : 'A'), last = b >= bars - 1;
    pad(t0, chord.map(n => n + 12), bar);
    // bajo
    if (section !== 'intro') {
      const root = chord[0] - 12;
      if (st.drums === 'house') for (let k = 0; k < 4; k++) tone(t0 + k * beat + beat / 2, root, beat * 0.4, 'sawtooth', 0.18, 500);
      else if (st.drums === 'dembow') [0, 1.5, 2, 3.5].forEach(x => tone(t0 + x * beat, root, beat * 0.45, 'sine', 0.35, 400));
      else [0, 2, 2.5].forEach((x, i) => tone(t0 + x * beat, root + (i === 2 ? 7 : 0), beat * (i ? 0.45 : 1.6), 'triangle', 0.3, 600));
    }
    // batería
    if (section !== 'intro' && !last) for (let k = 0; k < 4; k++) {
      const t = t0 + k * beat;
      switch (st.drums) {
        case 'pop': if (k % 2 === 0) kick(t); else snare(t); hat(t); hat(t + beat / 2, false, 0.7); break;
        case 'lofi': { const sw = beat * 0.58; if (k === 0 || k === 2.5) kick(t); if (k === 2) kick(t + beat / 2, 0.7); if (k % 2) snare(t, 0.7); hat(t, false, 0.6); hat(t + sw, false, 0.45); break; }
        case 'dembow': kick(t); if (k % 2 === 0) snare(t + beat * 0.75, 0.8); else { snare(t + beat * 0.5, 0.8); } hat(t + beat / 2, false, 0.6); break;
        case 'soft': if (k === 0) kick(t, 0.6); if (k === 2) snare(t, 0.4); hat(t, false, 0.35); break;
        case 'house': kick(t); if (k % 2) clap(t); hat(t + beat / 2, true, 0.8); break;
        case 'bells': if (k % 2 === 0) kick(t, 0.6); else snare(t, 0.5); for (let j = 0; j < 4; j++) noiseHit(t + j * beat / 4, 9000, 1, 0.06, 0.05, 'highpass'); break;
      }
    }
    // melodía / arpegio
    if (section === 'B' || (section === 'A' && st.lead === 'arp') || st.drums === 'bells') {
      const notes = chord.concat(chord.map(n => n + 12));
      const steps = st.lead === 'keys' || st.lead === 'piano' ? 4 : 8;
      for (let k = 0; k < steps; k++) {
        const t = t0 + k * bar / steps, n = notes[(k + Math.floor(R() * 2)) % notes.length] + 12;
        if (st.lead === 'bell') bell(t, n);
        else if (st.lead === 'stab') { if (k % 2) chord.forEach(c => tone(t, c + 12, 0.12, 'sawtooth', 0.05, 2200)); }
        else tone(t, n, (bar / steps) * (st.lead === 'piano' ? 1.6 : 0.8), st.wave, st.lead === 'pluck' ? 0.09 : 0.11, st.lead === 'pluck' ? 1800 : 3200);
      }
    }
  }
  // final suave
  master.gain.setValueAtTime(0.8, Math.max(0, seconds - 2.5)); master.gain.linearRampToValueAtTime(0.0001, seconds);
  const buf = await ctx.startRendering();
  return { blob: toWav(buf), duration: buf.duration };
}

function toWav(buf) {
  const ch = 2, sr = buf.sampleRate, n = buf.length, out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
  out.setUint16(22, ch, true); out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const L = buf.getChannelData(0), Rr = buf.getChannelData(1); let o = 44;
  for (let i = 0; i < n; i++) { out.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true); out.setInt16(o + 2, Math.max(-1, Math.min(1, Rr[i])) * 32767, true); o += 4; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
