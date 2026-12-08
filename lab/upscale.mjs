// Prueba de Real-ESRGAN general x4v3 con ONNX (mismo flujo por mosaicos que en Java).
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import fs from 'node:fs';
const URL = 'https://huggingface.co/jonathanst29/tinier-upscale-models/resolve/main/realesr-general-x4v3.onnx';
if (!fs.existsSync('sr.onnx')) { const r = await fetch(URL); if (!r.ok) throw new Error('modelo ' + r.status); fs.writeFileSync('sr.onnx', Buffer.from(await r.arrayBuffer())); }
const s = await ort.InferenceSession.create('sr.onnx', { intraOpNumThreads: 4 });
console.log('in', s.inputNames, 'out', s.outputNames, fs.statSync('sr.onnx').size);
const f = process.argv[2], { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, S = 4, T = 128, P = 8, OW = W * S, OH = H * S, out = Buffer.alloc(OW * OH * 3);
const t0 = Date.now();
for (let ty = 0; ty < H; ty += T) for (let tx = 0; tx < W; tx += T) {
  const x0 = Math.max(0, tx - P), y0 = Math.max(0, ty - P), x1 = Math.min(W, tx + T + P), y1 = Math.min(H, ty + T + P), tw = x1 - x0, th = y1 - y0;
  const buf = new Float32Array(3 * tw * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const i = y * tw + x, j = ((y0 + y) * W + x0 + x) * 3; buf[i] = data[j] / 255; buf[tw * th + i] = data[j + 1] / 255; buf[2 * tw * th + i] = data[j + 2] / 255; }
  const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, th, tw]) }), a = r[s.outputNames[0]].data;
  const ow = tw * S, oh = th * S, plane = ow * oh, cx0 = (tx - x0) * S, cy0 = (ty - y0) * S, cw = Math.min(T, W - tx) * S, ch = Math.min(T, H - ty) * S;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = (cy0 + y) * ow + cx0 + x, o = ((ty * S + y) * OW + tx * S + x) * 3; out[o] = Math.max(0, Math.min(255, Math.round(a[i] * 255))); out[o + 1] = Math.max(0, Math.min(255, Math.round(a[plane + i] * 255))); out[o + 2] = Math.max(0, Math.min(255, Math.round(a[2 * plane + i] * 255))); }
}
console.log(f, W + 'x' + H, '->', OW + 'x' + OH, (Date.now() - t0) / 1000, 's');
fs.mkdirSync('out', { recursive: true });
await sharp(out, { raw: { width: OW, height: OH, channels: 3 } }).jpeg({ quality: 92 }).toFile('out/ia_' + f);
await sharp(f).resize(OW, OH, { kernel: 'cubic' }).jpeg({ quality: 92 }).toFile('out/bicubic_' + f);
