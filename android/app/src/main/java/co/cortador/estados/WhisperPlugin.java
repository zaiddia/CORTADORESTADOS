package co.cortador.estados;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Subtítulos automáticos con Whisper ejecutado en el procesador del teléfono (whisper.cpp, varios núcleos).
 * Mucho más rápido que la versión web: decodifica el audio con el decodificador del teléfono y omite los silencios y la música
 * sin voz (detector de voz Silero).
 */
@CapacitorPlugin(name = "Whisper")
public class WhisperPlugin extends Plugin {
    private static final String HF = "https://huggingface.co/";
    private static final String[][] MODELS = {
        { "base", HF + "ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin", "59707625" },
        { "small", HF + "ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin", "190085487" },
    };
    private static final String VAD_URL = HF + "ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin";
    private static final long VAD_SIZE = 885098;

    private final ExecutorService ex = Executors.newSingleThreadExecutor();
    private final ExecutorService dl = Executors.newSingleThreadExecutor();
    private volatile boolean cancelDl = false;
    private long ctx = 0;
    private String ctxModel = "";

    private File dir() { File d = new File(getContext().getFilesDir(), "whisper"); d.mkdirs(); return d; }
    private String[] model(String k) { for (String[] m : MODELS) if (m[0].equals(k)) return m; return MODELS[0]; }
    private File modelFile(String k) { return new File(dir(), "ggml-" + model(k)[0] + "-q5_1.bin"); }
    private File vadFile() { return new File(dir(), "silero-v6.2.0.bin"); }
    private boolean ready(String k) { File f = modelFile(k); return f.exists() && f.length() == Long.parseLong(model(k)[2]); }

    private void progress(String phase, double p) {
        JSObject ev = new JSObject(); ev.put("phase", phase); ev.put("progress", p); notifyListeners("progress", ev);
    }

    @PluginMethod
    public void status(PluginCall call) {
        String k = call.getString("model", "base");
        JSObject r = new JSObject();
        r.put("native", WhisperNative.load());
        r.put("variant", WhisperNative.variant);
        r.put("ready", ready(k));
        r.put("bytes", modelFile(k).exists() ? modelFile(k).length() : 0);
        r.put("cores", Runtime.getRuntime().availableProcessors());
        call.resolve(r);
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        String k = call.getString("model", "base");
        cancelDl = false;
        dl.execute(() -> {
            try {
                if (!WhisperNative.load()) { call.reject("Este teléfono no puede usar los subtítulos rápidos"); return; }
                long total = Long.parseLong(model(k)[2]) + (vadFile().exists() ? 0 : VAD_SIZE);
                long[] done = { 0 };
                if (!vadFile().exists() || vadFile().length() != VAD_SIZE) fetch(VAD_URL, vadFile(), done, total);
                if (!ready(k)) fetch(model(k)[1], modelFile(k), done, total);
                if (!ready(k)) throw new Exception("la descarga quedó incompleta, inténtalo de nuevo");
                progress("download", 1);
                call.resolve();
            } catch (Throwable e) { call.reject(e.getMessage() == null ? "error" : e.getMessage()); }
        });
    }

    private void fetch(String url, File out, long[] done, long total) throws Exception {
        File part = new File(out.getAbsolutePath() + ".part");
        long have = part.exists() ? part.length() : 0;
        done[0] += have;
        for (int attempt = 0; ; attempt++) {
            if (cancelDl) throw new Exception("cancelado");
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(true); c.setConnectTimeout(30000); c.setReadTimeout(60000);
            if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
            try {
                int code = c.getResponseCode();
                if (code == 416) break;
                boolean append = code == 206;
                if (!append) { done[0] -= have; have = 0; }
                try (InputStream in = new BufferedInputStream(c.getInputStream()); FileOutputStream fo = new FileOutputStream(part, append)) {
                    byte[] b = new byte[1 << 16]; int n; long last = 0;
                    while ((n = in.read(b)) > 0) {
                        if (cancelDl) throw new Exception("cancelado");
                        fo.write(b, 0, n); have += n; done[0] += n;
                        if (done[0] - last > (1 << 20)) { last = done[0]; progress("download", Math.min(0.999, done[0] / (double) total)); }
                    }
                }
                break;
            } catch (Exception e) {
                if (attempt >= 3 || "cancelado".equals(e.getMessage())) throw e;
                Thread.sleep(1500);
            } finally { c.disconnect(); }
        }
        if (!part.renameTo(out)) throw new Exception("no se pudo guardar el modelo");
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelDl = true;
        if (WhisperNative.load()) WhisperNative.abort(true);
        call.resolve();
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String k = call.getString("model", "base");
        ex.execute(() -> {
            if (ctx != 0 && ctxModel.equals(k)) { WhisperNative.free(ctx); ctx = 0; ctxModel = ""; }
            modelFile(k).delete(); new File(modelFile(k).getAbsolutePath() + ".part").delete();
            call.resolve();
        });
    }

    /** Libera la memoria del modelo (lo vuelve a cargar la próxima vez). */
    @PluginMethod
    public void release(PluginCall call) {
        ex.execute(() -> { if (ctx != 0) { WhisperNative.free(ctx); ctx = 0; ctxModel = ""; } call.resolve(); });
    }

    @PluginMethod
    public void transcribe(PluginCall call) {
        String uri = call.getString("uri"), lang = call.getString("lang", "auto"), k = call.getString("model", "base");
        double from = call.getDouble("from", 0.0), to = call.getDouble("to", -1.0);
        boolean vad = Boolean.TRUE.equals(call.getBoolean("vad", true));
        ex.execute(() -> {
            try {
                if (!WhisperNative.load()) throw new Exception("sin soporte nativo");
                if (!ready(k)) throw new Exception("falta descargar el modelo");
                long t0 = System.currentTimeMillis();
                progress("decode", 0);
                float[] pcm = decode16k(getContext(), uri, from, to);
                long t1 = System.currentTimeMillis();
                if (pcm.length < 1600) { JSObject r = new JSObject(); r.put("words", new JSArray()); call.resolve(r); return; }
                if (ctx == 0 || !ctxModel.equals(k)) {
                    if (ctx != 0) WhisperNative.free(ctx);
                    progress("load", 0);
                    ctx = WhisperNative.init(modelFile(k).getAbsolutePath()); ctxModel = k;
                    if (ctx == 0) throw new Exception("no se pudo abrir el modelo");
                }
                int cores = Runtime.getRuntime().availableProcessors();
                int threads = Math.max(2, Math.min(4, cores - (cores >= 8 ? 4 : 2) + 2));
                String vadPath = vad && vadFile().exists() ? vadFile().getAbsolutePath() : null;
                byte[] js = WhisperNative.transcribe(ctx, pcm, lang, threads, vadPath, p -> progress("asr", p / 100.0));
                if (js == null) throw new Exception("cancelado");
                JSONObject o = new JSONObject(new String(js, StandardCharsets.UTF_8));
                JSONArray ws = o.getJSONArray("words");
                JSArray out = new JSArray();
                double off = Math.max(0, from);
                for (int i = 0; i < ws.length(); i++) {
                    JSONObject w = ws.getJSONObject(i);
                    JSObject x = new JSObject();
                    x.put("w", w.getString("w")); x.put("s", w.getDouble("s") + off); x.put("e", w.getDouble("e") + off);
                    out.put(x);
                }
                long t2 = System.currentTimeMillis();
                JSObject r = new JSObject();
                r.put("words", out); r.put("lang", o.optString("lang"));
                r.put("decodeMs", t1 - t0); r.put("asrMs", t2 - t1); r.put("audioSec", pcm.length / 16000.0);
                r.put("threads", threads); r.put("variant", WhisperNative.variant);
                call.resolve(r);
            } catch (Throwable e) {
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        });
    }

    /** Decodifica el audio del tramo [from, to] a mono 16 kHz (filtro de promedio antes de reducir la frecuencia). */
    static float[] decode16k(Context c, String uri, double from, double to) throws Exception {
        MediaExtractor mx = new MediaExtractor();
        if (uri.startsWith("/")) mx.setDataSource(uri);
        else mx.setDataSource(c, Uri.parse(uri), null);
        int track = -1; MediaFormat fmt = null;
        for (int i = 0; i < mx.getTrackCount(); i++) {
            MediaFormat f = mx.getTrackFormat(i); String m = f.getString(MediaFormat.KEY_MIME);
            if (m != null && m.startsWith("audio/")) { track = i; fmt = f; break; }
        }
        if (track < 0) { mx.release(); return new float[0]; }
        mx.selectTrack(track);
        long fromUs = (long) (Math.max(0, from) * 1e6), toUs = to > 0 ? (long) (to * 1e6) : Long.MAX_VALUE;
        if (fromUs > 0) mx.seekTo(fromUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
        MediaCodec dec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME));
        dec.configure(fmt, null, null, 0); dec.start();
        int sr = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE), ch = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
        int enc = AudioFormat.ENCODING_PCM_16BIT;
        long expect = to > 0 ? (long) ((to - Math.max(0, from)) * 16000) + 16000 : 16000 * 600;
        float[] out = new float[(int) Math.min(Math.max(expect, 16000), 16000L * 60 * 60)];
        int on = 0;
        double ratio = sr / 16000.0, acc = 0; int accN = 0; long inIdx = 0; long curOut = 0;
        MediaCodec.BufferInfo bi = new MediaCodec.BufferInfo();
        boolean inEos = false, outEos = false;
        try {
            while (!outEos) {
                if (!inEos) {
                    int ii = dec.dequeueInputBuffer(10000);
                    if (ii >= 0) {
                        ByteBuffer b = dec.getInputBuffer(ii);
                        int n = mx.readSampleData(b, 0);
                        long t = mx.getSampleTime();
                        if (n < 0 || t > toUs + 200000) { dec.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inEos = true; }
                        else { dec.queueInputBuffer(ii, 0, n, t, 0); mx.advance(); }
                    }
                }
                int oi = dec.dequeueOutputBuffer(bi, 10000);
                if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = dec.getOutputFormat();
                    sr = of.getInteger(MediaFormat.KEY_SAMPLE_RATE); ch = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT); ratio = sr / 16000.0;
                    if (of.containsKey(MediaFormat.KEY_PCM_ENCODING)) enc = of.getInteger(MediaFormat.KEY_PCM_ENCODING);
                } else if (oi >= 0) {
                    if ((bi.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outEos = true;
                    ByteBuffer b = dec.getOutputBuffer(oi);
                    if (b != null && bi.size > 0) {
                        b.position(bi.offset); b.limit(bi.offset + bi.size); b.order(ByteOrder.nativeOrder());
                        boolean flt = enc == AudioFormat.ENCODING_PCM_FLOAT;
                        int frames = bi.size / ((flt ? 4 : 2) * ch);
                        long pts = bi.presentationTimeUs;
                        for (int f = 0; f < frames; f++) {
                            float m = 0;
                            for (int k = 0; k < ch; k++) m += flt ? b.getFloat() : b.getShort() / 32768f;
                            long tUs = pts + (long) (f * 1e6 / sr);
                            if (tUs < fromUs) continue;
                            if (tUs >= toUs) { outEos = true; break; }
                            m /= ch;
                            long j = (long) (inIdx / ratio);
                            if (j != curOut && accN > 0) {
                                if (on >= out.length) { float[] nb = new float[out.length * 2]; System.arraycopy(out, 0, nb, 0, on); out = nb; }
                                out[on++] = (float) (acc / accN); acc = 0; accN = 0; curOut = j;
                            }
                            acc += m; accN++; inIdx++;
                        }
                    }
                    dec.releaseOutputBuffer(oi, false);
                }
            }
            if (accN > 0 && on < out.length) out[on++] = (float) (acc / accN);
        } finally {
            try { dec.stop(); } catch (Exception ignored) { }
            dec.release(); mx.release();
        }
        float[] r = new float[on]; System.arraycopy(out, 0, r, 0, on);
        return r;
    }
}
