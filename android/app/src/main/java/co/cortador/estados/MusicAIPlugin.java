package co.cortador.estados;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Música con IA en el teléfono: Stable Audio 3 Small Music (ONNX, int4) con ONNX Runtime.
 * Texto (T5Gemma) → condicionante de duración → transformador de difusión (8 pasos «pingpong») → decodificador → WAV 44,1 kHz estéreo.
 * Licencia de los pesos: Stability AI Community License (y Gemma Terms of Use para el codificador de texto).
 */
@CapacitorPlugin(name = "MusicAI")
public class MusicAIPlugin extends Plugin {
    private static final String BASE = "https://huggingface.co/lsb/stable-audio-3-small-music-onnx/resolve/main/";
    private static final String[] GRAPHS = {"text_encoder_q4", "number_conditioner", "dit_q4", "decoder_q4"};
    private static final int SR = 44100;
    private final ExecutorService ex = Executors.newSingleThreadExecutor();
    private volatile boolean cancel = false;

    private File dir() { File d = new File(getContext().getFilesDir(), "ia/sa3"); d.mkdirs(); return d; }
    private File readyMark() { return new File(dir(), ".listo"); }

    private void progress(String phase, double p) {
        JSObject ev = new JSObject(); ev.put("phase", phase); ev.put("progress", p); notifyListeners("progress", ev);
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ready", readyMark().exists());
        long size = 0; File[] fs = dir().listFiles(); if (fs != null) for (File f : fs) size += f.length();
        r.put("bytes", size);
        r.put("cores", Runtime.getRuntime().availableProcessors());
        android.app.ActivityManager am = (android.app.ActivityManager) getContext().getSystemService(android.content.Context.ACTIVITY_SERVICE);
        android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo(); am.getMemoryInfo(mi);
        r.put("ramMB", mi.totalMem / 1048576);
        call.resolve(r);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        File[] fs = dir().listFiles(); if (fs != null) for (File f : fs) f.delete();
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) { cancel = true; call.resolve(); }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(); c.setInstanceFollowRedirects(true); c.setConnectTimeout(30000); c.setReadTimeout(60000);
        try (InputStream in = c.getInputStream()) { java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0) bo.write(b, 0, n); return bo.toString("UTF-8"); }
    }

    /** Descarga con reanudación. */
    private void download(String url, File out, long[] done, long total) throws Exception {
        long have = out.exists() ? out.length() : 0;
        for (int attempt = 0; attempt < 4; attempt++) {
            if (cancel) throw new Exception("cancelado");
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(); c.setInstanceFollowRedirects(true); c.setConnectTimeout(30000); c.setReadTimeout(60000);
            if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
            int code = c.getResponseCode();
            if (code == 416) return; // ya completo
            boolean append = code == 206;
            if (!append) have = 0;
            try (InputStream in = new BufferedInputStream(c.getInputStream()); FileOutputStream fo = new FileOutputStream(out, append)) {
                byte[] b = new byte[1 << 16]; int n; long last = 0;
                while ((n = in.read(b)) > 0) {
                    if (cancel) throw new Exception("cancelado");
                    fo.write(b, 0, n); have += n; done[0] += n;
                    if (done[0] - last > (1 << 21)) { last = done[0]; progress("download", total > 0 ? Math.min(1.0, done[0] / (double) total) : 0); }
                }
                return;
            } catch (Exception e) {
                if (attempt == 3 || "cancelado".equals(e.getMessage())) throw e;
                Thread.sleep(1500);
            }
        }
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        cancel = false;
        ex.execute(() -> {
            try {
                if (readyMark().exists()) { call.resolve(); return; }
                File d = dir();
                List<String[]> files = new ArrayList<>(); long total = 0;
                for (String g : GRAPHS) {
                    files.add(new String[]{"onnx/" + g + ".onnx", g + ".onnx", "0"});
                    try {
                        JSONObject man = new JSONObject(get(BASE + "onnx/" + g + "_chunks.json"));
                        JSONArray arr = man.has("chunks") ? man.getJSONArray("chunks") : man.optJSONArray("files");
                        if (arr != null) for (int i = 0; i < arr.length(); i++) {
                            JSONObject it = arr.getJSONObject(i); String name = it.has("name") ? it.getString("name") : it.getString("path");
                            long sz = it.optLong("size", 0); total += sz;
                            files.add(new String[]{"onnx/" + name, name, String.valueOf(sz)});
                        }
                    } catch (Exception e) { /* gráfico sin pesos externos */ }
                }
                files.add(new String[]{"tokenizer/tokenizer.json", "tokenizer.json", "34362428"}); total += 34362428L;
                files.add(new String[]{"tokenizer/tokenizer_config.json", "tokenizer_config.json", "469"});
                long[] done = {0};
                for (String[] f : files) {
                    File out = new File(d, f[1]); long expect = Long.parseLong(f[2]);
                    if (expect > 0 && out.exists() && out.length() == expect) { done[0] += expect; continue; }
                    download(BASE + f[0], out, done, total);
                }
                new FileOutputStream(readyMark()).close();
                progress("download", 1);
                call.resolve();
            } catch (Throwable e) { call.reject(e.getMessage() == null ? "error" : e.getMessage()); }
        });
    }

    @PluginMethod
    public void tokenizerPath(PluginCall call) {
        JSObject r = new JSObject(); r.put("json", new File(dir(), "tokenizer.json").getAbsolutePath()); r.put("config", new File(dir(), "tokenizer_config.json").getAbsolutePath()); call.resolve(r);
    }

    private OrtSession open(OrtEnvironment env, String graph) throws Exception {
        OrtSession.SessionOptions o = new OrtSession.SessionOptions();
        o.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 1)));
        o.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
        return env.createSession(new File(dir(), graph + ".onnx").getAbsolutePath(), o);
    }

    // ---------- mejora de fotos con IA (Real-ESRGAN general x4v3, BSD-3) ----------
    private static final String SR_URL = "https://huggingface.co/jonathanst29/tinier-upscale-models/resolve/main/realesr-general-x4v3.onnx";
    private OrtSession srSession = null;

    private File srModel() { return new File(dir().getParentFile(), "realesr-general-x4v3.onnx"); }

    /** Estado del modelo de mejora de fotos (para el centro de IA). */
    @PluginMethod
    public void srStatus(PluginCall call) {
        File m = srModel(); JSObject r = new JSObject();
        r.put("ready", m.exists() && m.length() > 1000000); r.put("bytes", m.exists() ? m.length() : 0); call.resolve(r);
    }

    @PluginMethod
    public void srPrepare(PluginCall call) {
        cancel = false;
        ex.execute(() -> {
            try {
                File model = srModel();
                if (!model.exists() || model.length() < 1000000) { File tmp = new File(model.getAbsolutePath() + ".part"); download(SR_URL, tmp, new long[]{0}, 4900000); tmp.renameTo(model); }
                progress("download", 1); call.resolve();
            } catch (Throwable e) { call.reject(e.getMessage() == null ? "error" : e.getMessage()); }
        });
    }

    @PluginMethod
    public void srRemove(PluginCall call) {
        srSession = null; File m = srModel(); m.delete(); new File(m.getAbsolutePath() + ".part").delete(); call.resolve();
    }

    @PluginMethod
    public void upscale(PluginCall call) {
        String path = call.getString("path");
        int maxIn = call.getInt("maxSide", 512), outMax = call.getInt("outMax", 1600);
        ex.execute(() -> {
            try {
                File model = srModel();
                if (!model.exists() || model.length() < 1000000) { File tmp = new File(model.getAbsolutePath() + ".part"); download(SR_URL, tmp, new long[]{0}, 4900000); tmp.renameTo(model); }
                OrtEnvironment env = OrtEnvironment.getEnvironment();
                if (srSession == null) {
                    OrtSession.SessionOptions o = new OrtSession.SessionOptions();
                    o.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 1)));
                    srSession = env.createSession(model.getAbsolutePath(), o);
                }
                android.graphics.Bitmap src = android.graphics.BitmapFactory.decodeFile(path);
                if (src == null) throw new Exception("imagen no válida");
                float k = Math.min(1f, maxIn / (float) Math.max(src.getWidth(), src.getHeight()));
                int W = Math.max(8, Math.round(src.getWidth() * k)), H = Math.max(8, Math.round(src.getHeight() * k));
                android.graphics.Bitmap in = k < 1f ? android.graphics.Bitmap.createScaledBitmap(src, W, H, true) : src;
                int[] px = new int[W * H]; in.getPixels(px, 0, W, 0, 0, W, H);
                int S = 4, T = 128, P = 8, OW = W * S, OH = H * S;
                int[] out = new int[OW * OH];
                String inName = srSession.getInputNames().iterator().next();
                int tiles = ((W + T - 1) / T) * ((H + T - 1) / T), done = 0;
                for (int ty = 0; ty < H; ty += T) for (int tx = 0; tx < W; tx += T) {
                    int x0 = Math.max(0, tx - P), y0 = Math.max(0, ty - P), x1 = Math.min(W, tx + T + P), y1 = Math.min(H, ty + T + P), tw = x1 - x0, th = y1 - y0;
                    float[] buf = new float[3 * tw * th];
                    for (int y = 0; y < th; y++) for (int x = 0; x < tw; x++) {
                        int c = px[(y0 + y) * W + x0 + x], i = y * tw + x;
                        buf[i] = ((c >> 16) & 255) / 255f; buf[tw * th + i] = ((c >> 8) & 255) / 255f; buf[2 * tw * th + i] = (c & 255) / 255f;
                    }
                    try (OnnxTensor t = OnnxTensor.createTensor(env, FloatBuffer.wrap(buf), new long[]{1, 3, th, tw}); OrtSession.Result r = srSession.run(Collections.singletonMap(inName, t))) {
                        FloatBuffer o = ((OnnxTensor) r.get(0)).getFloatBuffer(); float[] a = new float[o.remaining()]; o.get(a);
                        int ow = tw * S, oh = th * S, plane = ow * oh;
                        int cx0 = (tx - x0) * S, cy0 = (ty - y0) * S, cw = Math.min(T, W - tx) * S, ch = Math.min(T, H - ty) * S;
                        for (int y = 0; y < ch; y++) for (int x = 0; x < cw; x++) {
                            int i = (cy0 + y) * ow + cx0 + x;
                            int R = clamp(a[i]), G = clamp(a[plane + i]), B = clamp(a[2 * plane + i]);
                            out[(ty * S + y) * OW + tx * S + x] = 0xff000000 | (R << 16) | (G << 8) | B;
                        }
                    }
                    done++; progress("upscale", done / (double) tiles);
                }
                android.graphics.Bitmap big = android.graphics.Bitmap.createBitmap(out, OW, OH, android.graphics.Bitmap.Config.ARGB_8888);
                float k2 = Math.min(1f, outMax / (float) Math.max(OW, OH));
                if (k2 < 1f) big = android.graphics.Bitmap.createScaledBitmap(big, Math.round(OW * k2), Math.round(OH * k2), true);
                File f = new File(getContext().getCacheDir(), "foto_ia_" + System.currentTimeMillis() + ".jpg");
                try (FileOutputStream fo = new FileOutputStream(f)) { big.compress(android.graphics.Bitmap.CompressFormat.JPEG, 93, fo); }
                JSObject r = new JSObject(); r.put("path", f.getAbsolutePath()); r.put("width", big.getWidth()); r.put("height", big.getHeight()); call.resolve(r);
            } catch (Throwable e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage()); }
        });
    }
    private static int clamp(float v) { int x = Math.round(v * 255f); return x < 0 ? 0 : (x > 255 ? 255 : x); }

    private static float[] randn(int n, long seed) {
        Random r = new Random(seed); float[] a = new float[n];
        for (int i = 0; i < n; i++) a[i] = (float) r.nextGaussian();
        return a;
    }

    @PluginMethod
    public void generate(PluginCall call) {
        cancel = false;
        JSArray idsJ = call.getArray("ids"), maskJ = call.getArray("mask");
        double seconds = call.getDouble("seconds", 20.0);
        int steps = call.getInt("steps", 8);
        long seed = (long) (double) call.getDouble("seed", (double) (System.currentTimeMillis() % 100000000L));
        ex.execute(() -> {
            OrtEnvironment env = OrtEnvironment.getEnvironment();
            try {
                if (!readyMark().exists()) throw new Exception("modelo no descargado");
                long[] ids = new long[256], mask = new long[256];
                for (int i = 0; i < 256; i++) { ids[i] = idsJ.getLong(i); mask[i] = maskJ.getLong(i); }
                // 1) texto
                progress("text", 0.02);
                float[] text;
                try (OrtSession s = open(env, "text_encoder_q4")) {
                    List<String> in = new ArrayList<>(s.getInputNames());
                    String maskName = null, idName = null;
                    for (String n : in) { if (n.toLowerCase().contains("mask")) maskName = n; else if (idName == null) idName = n; }
                    Map<String, OnnxTensor> m = new HashMap<>();
                    m.put(idName, OnnxTensor.createTensor(env, LongBuffer.wrap(ids), new long[]{1, 256}));
                    if (maskName != null) m.put(maskName, OnnxTensor.createTensor(env, LongBuffer.wrap(mask), new long[]{1, 256}));
                    try (OrtSession.Result r = s.run(m)) { text = flat(r.get(0)); }
                    for (OnnxTensor t : m.values()) t.close();
                }
                // 2) duración
                float[] dur;
                try (OrtSession s = open(env, "number_conditioner")) {
                    String name = s.getInputNames().iterator().next();
                    try (OnnxTensor t = OnnxTensor.createTensor(env, FloatBuffer.wrap(new float[]{(float) seconds}), new long[]{1}); OrtSession.Result r = s.run(Collections.singletonMap(name, t))) { dur = flat(r.get(0)); }
                }
                float[] cross = new float[257 * 768];
                System.arraycopy(text, 0, cross, 0, Math.min(text.length, 256 * 768));
                System.arraycopy(dur, 0, cross, 256 * 768, 768);
                float[] global = new float[768]; System.arraycopy(dur, 0, global, 0, 768);
                int L = (int) Math.ceil((seconds + 6) * SR / 8192.0) * 2;
                float[] x = randn(256 * L, seed);
                double[] sched = new double[steps + 1];
                for (int i = 0; i <= steps; i++) {
                    if (i == 0) sched[i] = 1; else if (i == steps) sched[i] = 0;
                    else { double t = 1 - i / (double) steps, ls = 2 - t * 8.2; sched[i] = 1 / (1 + Math.exp(ls)); }
                }
                // 3) difusión
                try (OrtSession s = open(env, "dit_q4")) {
                    boolean[][] pm = new boolean[1][L]; for (int i = 0; i < L; i++) pm[0][i] = true;
                    try (OnnxTensor tc = OnnxTensor.createTensor(env, FloatBuffer.wrap(cross), new long[]{1, 257, 768});
                         OnnxTensor tg = OnnxTensor.createTensor(env, FloatBuffer.wrap(global), new long[]{1, 768});
                         OnnxTensor tl = OnnxTensor.createTensor(env, FloatBuffer.wrap(new float[257 * L]), new long[]{1, 257, L});
                         OnnxTensor tp = OnnxTensor.createTensor(env, pm)) {
                        for (int st = 0; st < steps; st++) {
                            if (cancel) throw new Exception("cancelado");
                            progress("diffusion", st / (double) steps);
                            double cur = sched[st], next = sched[st + 1];
                            Map<String, OnnxTensor> m = new HashMap<>();
                            OnnxTensor tx = OnnxTensor.createTensor(env, FloatBuffer.wrap(x), new long[]{1, 256, L});
                            OnnxTensor tt = OnnxTensor.createTensor(env, FloatBuffer.wrap(new float[]{(float) cur}), new long[]{1});
                            m.put("x", tx); m.put("t", tt); m.put("cross_attn_cond", tc); m.put("global_embed", tg); m.put("local_add_cond", tl); m.put("padding_mask", tp);
                            float[] v;
                            try (OrtSession.Result r = s.run(m)) { v = flat(r.get(0)); }
                            tx.close(); tt.close();
                            float[] noise = next > 0 ? randn(x.length, seed + st + 1) : null;
                            for (int i = 0; i < x.length; i++) {
                                float den = (float) (x[i] - cur * v[i]);
                                x[i] = next > 0 ? (float) ((1 - next) * den + next * noise[i]) : den;
                            }
                        }
                    }
                }
                // 4) audio
                progress("decode", 0.97);
                float[] audio; int frames;
                try (OrtSession s = open(env, "decoder_q4")) {
                    String name = s.getInputNames().iterator().next();
                    try (OnnxTensor t = OnnxTensor.createTensor(env, FloatBuffer.wrap(x), new long[]{1, 256, L}); OrtSession.Result r = s.run(Collections.singletonMap(name, t))) {
                        OnnxTensor o = (OnnxTensor) r.get(0); long[] sh = o.getInfo().getShape(); frames = (int) sh[sh.length - 1];
                        FloatBuffer fb = o.getFloatBuffer(); audio = new float[fb.remaining()]; fb.get(audio);
                    }
                }
                int n = Math.min(frames, (int) (seconds * SR));
                File out = new File(getContext().getCacheDir(), "musica_ia_" + System.currentTimeMillis() + ".wav");
                writeWav(out, audio, frames, n);
                progress("done", 1);
                JSObject r = new JSObject(); r.put("path", out.getAbsolutePath()); r.put("seconds", n / (double) SR); call.resolve(r);
            } catch (Throwable e) {
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        });
    }

    private static float[] flat(ai.onnxruntime.OnnxValue v) {
        FloatBuffer fb = ((OnnxTensor) v).getFloatBuffer(); float[] a = new float[fb.remaining()]; fb.get(a); return a;
    }

    private static void writeWav(File f, float[] a, int frames, int n) throws Exception {
        ByteBuffer b = ByteBuffer.allocate(44 + n * 4).order(ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes()); b.putInt(36 + n * 4); b.put("WAVE".getBytes()); b.put("fmt ".getBytes()); b.putInt(16); b.putShort((short) 1); b.putShort((short) 2);
        b.putInt(SR); b.putInt(SR * 4); b.putShort((short) 4); b.putShort((short) 16); b.put("data".getBytes()); b.putInt(n * 4);
        // fundido de salida de 1 s para que no termine de golpe
        int fade = Math.min(n, SR);
        for (int i = 0; i < n; i++) {
            float g = i > n - fade ? (n - i) / (float) fade : 1f;
            for (int c = 0; c < 2; c++) {
                float s = Math.max(-1f, Math.min(1f, a[c * frames + i] * g * 0.92f));
                b.putShort((short) (s < 0 ? s * 32768 : s * 32767));
            }
        }
        try (FileOutputStream fo = new FileOutputStream(f)) { fo.write(b.array()); }
    }
}
