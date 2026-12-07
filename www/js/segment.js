// Segmentación de personas en video (MediaPipe, en el teléfono) para cambiar el fondo.

let segmenter = null;
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar ' + src)); document.head.appendChild(s); });
}
export async function getSegmenter() {
  if (segmenter) return segmenter;
  if (!window.Vision) await loadScript(new URL('../mp/vision_bundle.js', import.meta.url).href);
  const { FilesetResolver, ImageSegmenter } = window.Vision;
  const fileset = await FilesetResolver.forVisionTasks(new URL('../mp/wasm', import.meta.url).href);
  segmenter = await ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: new URL('../models/selfie_segmenter.tflite', import.meta.url).href, delegate: 'CPU' },
    runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false
  });
  return segmenter;
}

/** Convierte cuadros RGBA (w×h) en máscaras de persona en escala de grises (0-255). */
export async function masksFor(rgba, w, h, count, startTs, fps) {
  const seg = await getSegmenter();
  const out = new Uint8Array(w * h * count), px = w * h;
  for (let k = 0; k < count; k++) {
    const img = new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset + k * px * 4, px * 4), w, h);
    seg.segmentForVideo(img, Math.round(startTs + k * 1000 / fps), res => {
      const masks = res.confidenceMasks || [];
      const m = (masks.length > 1 ? masks[1] : masks[0]).getAsFloat32Array();
      const o = k * px;
      for (let i = 0; i < px; i++) out[o + i] = Math.max(0, Math.min(255, Math.round(m[i] * 255)));
    });
  }
  return out;
}
