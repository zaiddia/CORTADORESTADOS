// Prueba del flujo de música IA (igual al de Java) con onnxruntime-node.
import * as ort from 'onnxruntime-node';
import { GemmaTokenizer } from '@huggingface/transformers';
import fs from 'node:fs';
const BASE = 'https://huggingface.co/lsb/stable-audio-3-small-music-onnx/resolve/main/';
const D = 'sa3'; fs.mkdirSync(D, { recursive: true });
const get = async (p, out) => { if (fs.existsSync(out)) return; const r = await fetch(BASE + p); if (!r.ok) throw new Error(p + ' ' + r.status); fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); };
const t0 = Date.now();
for (const g of ['text_encoder_q4', 'number_conditioner', 'dit_q4', 'decoder_q4']) {
  await get(`onnx/${g}.onnx`, `${D}/${g}.onnx`);
  try { await get(`onnx/${g}_chunks.json`, `${D}/${g}_chunks.json`); const m = JSON.parse(fs.readFileSync(`${D}/${g}_chunks.json`)); for (const it of (m.chunks || m.files || [])) await get(`onnx/${it.name || it.path}`, `${D}/${it.name || it.path}`); console.log(g, 'chunks', JSON.stringify(m).slice(0, 300)); } catch (e) { console.log(g, 'sin chunks', e.message); }
}
await get('tokenizer/tokenizer.json', `${D}/tokenizer.json`); await get('tokenizer/tokenizer_config.json', `${D}/tokenizer_config.json`);
console.log('descarga', (Date.now() - t0) / 1000, 's', fs.readdirSync(D));
const tok = new GemmaTokenizer(JSON.parse(fs.readFileSync(`${D}/tokenizer.json`)), JSON.parse(fs.readFileSync(`${D}/tokenizer_config.json`)));
const prompt = process.argv[2] || 'latin reggaeton, dembow rhythm, 808 bass, marimba lead, party, 94 BPM, instrumental, no vocals, high quality, stereo';
const seconds = +(process.argv[3] || 12), steps = 8, seed = 1234;
const enc = await tok(prompt, { padding: 'max_length', truncation: true, max_length: 256 });
const opt = { intraOpNumThreads: 4, graphOptimizationLevel: 'all' };
const open = async g => { const s = await ort.InferenceSession.create(`${D}/${g}.onnx`, opt); console.log(g, 'in', s.inputNames, 'out', s.outputNames); return s; };
let t1 = Date.now();
const te = await open('text_encoder_q4');
const ids = BigInt64Array.from(enc.input_ids.data, BigInt), mask = BigInt64Array.from(enc.attention_mask.data, BigInt);
const maskName = te.inputNames.find(n => /mask/i.test(n)), idName = te.inputNames.find(n => n !== maskName);
const text = (await te.run({ [idName]: new ort.Tensor('int64', ids, [1, 256]), ...(maskName ? { [maskName]: new ort.Tensor('int64', mask, [1, 256]) } : {}) }))[te.outputNames[0]];
console.log('texto', text.dims, (Date.now() - t1) / 1000, 's'); await te.release();
const nc = await open('number_conditioner');
const dur = (await nc.run({ [nc.inputNames[0]]: new ort.Tensor('float32', Float32Array.of(seconds), [1]) }))[nc.outputNames[0]];
console.log('dur', dur.dims);
const cross = new Float32Array(257 * 768); cross.set(text.data.subarray(0, 256 * 768)); cross.set(dur.data.subarray(0, 768), 256 * 768);
const L = Math.ceil((seconds + 6) * 44100 / 8192) * 2;
let st = seed >>> 0; const rnd = () => (st = (1664525 * st + 1013904223) >>> 0, (st + 1) / 4294967297);
const randn = n => { const o = new Float32Array(n); for (let i = 0; i < n; i += 2) { const r = Math.sqrt(-2 * Math.log(rnd())), a = 2 * Math.PI * rnd(); o[i] = r * Math.cos(a); if (i + 1 < n) o[i + 1] = r * Math.sin(a); } return o; };
let x = randn(256 * L);
const sched = Array.from({ length: steps + 1 }, (_, i) => i === 0 ? 1 : i === steps ? 0 : 1 / (1 + Math.exp(2 - (1 - i / steps) * 8.2)));
const dit = await open('dit_q4');
for (let k = 0; k < steps; k++) {
  t1 = Date.now();
  const cur = sched[k], next = sched[k + 1];
  const r = await dit.run({ x: new ort.Tensor('float32', x, [1, 256, L]), t: new ort.Tensor('float32', Float32Array.of(cur), [1]), cross_attn_cond: new ort.Tensor('float32', cross, [1, 257, 768]),
    global_embed: new ort.Tensor('float32', dur.data.slice(0, 768), [1, 768]), local_add_cond: new ort.Tensor('float32', new Float32Array(257 * L), [1, 257, L]), padding_mask: new ort.Tensor('bool', new Uint8Array(L).fill(1), [1, L]) });
  const v = r[dit.outputNames[0]].data, noise = next > 0 ? randn(x.length) : null;
  for (let i = 0; i < x.length; i++) { const d = x[i] - cur * v[i]; x[i] = next > 0 ? (1 - next) * d + next * noise[i] : d; }
  console.log('paso', k, (Date.now() - t1) / 1000, 's');
}
await dit.release();
const dec = await open('decoder_q4');
const out = (await dec.run({ [dec.inputNames[0]]: new ort.Tensor('float32', x, [1, 256, L]) }))[dec.outputNames[0]];
console.log('audio', out.dims);
const frames = out.dims.at(-1), n = Math.min(frames, seconds * 44100), b = Buffer.alloc(44 + n * 4);
b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(176400, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { const s = Math.max(-1, Math.min(1, out.data[c * frames + i])); b.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), 44 + (i * 2 + c) * 2); }
fs.mkdirSync('out', { recursive: true }); fs.writeFileSync(`out/sa3_${process.argv[4] || 'demo'}.wav`, b);
console.log('total', (Date.now() - t0) / 1000, 's');
