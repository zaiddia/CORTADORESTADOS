package co.cortador.estados;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import kotlin.Unit;
import org.json.JSONObject;

/** Descarga videos y audio desde enlaces (YouTube, TikTok, Instagram, Facebook y más de mil sitios) con yt-dlp. */
@CapacitorPlugin(name = "Downloader")
public class DownloaderPlugin extends Plugin {
    private static final Object LOCK = new Object();
    private static volatile boolean ready = false;
    private static final long UPDATE_EVERY = 3L * 24 * 3600 * 1000;
    private final ExecutorService ex = Executors.newCachedThreadPool();

    private void ensure() throws Exception {
        synchronized (LOCK) {
            if (ready) return;
            Context c = getContext().getApplicationContext();
            YoutubeDL.getInstance().init(c);
            FFmpeg.getInstance().init(c);
            ready = true;
        }
        autoUpdate(false);
    }

    /** Los sitios cambian a menudo: el motor se actualiza solo cada pocos días. */
    private String autoUpdate(boolean force) {
        SharedPreferences sp = getContext().getSharedPreferences("downloader", Context.MODE_PRIVATE);
        long last = sp.getLong("updated", 0);
        if (!force && System.currentTimeMillis() - last < UPDATE_EVERY) return "skip";
        try {
            YoutubeDL.UpdateStatus st = YoutubeDL.getInstance().updateYoutubeDL(getContext().getApplicationContext(), YoutubeDL.UpdateChannel._STABLE);
            sp.edit().putLong("updated", System.currentTimeMillis()).apply();
            return st == null ? "done" : st.name();
        } catch (Exception e) {
            return "error: " + e.getMessage();
        }
    }

    private static String clean(String err) {
        if (err == null) return "error";
        String[] lines = err.trim().split("\n");
        for (int i = lines.length - 1; i >= 0; i--) if (lines[i].contains("ERROR")) return lines[i].replaceAll(".*ERROR:\\s*", "");
        return lines.length > 0 ? lines[lines.length - 1] : "error";
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", true);
        call.resolve(r);
    }

    @PluginMethod
    public void info(PluginCall call) {
        String url = call.getString("url", "");
        ex.execute(() -> {
            try {
                ensure();
                YoutubeDLRequest q = new YoutubeDLRequest(url);
                q.addOption("--dump-single-json");
                q.addOption("--no-playlist");
                q.addOption("--no-warnings");
                YoutubeDLResponse resp = YoutubeDL.getInstance().execute(q, null, false, null);
                JSONObject j = new JSONObject(resp.getOut());
                JSObject r = new JSObject();
                r.put("title", j.optString("title", j.optString("id", "video")));
                r.put("duration", j.optDouble("duration", 0));
                r.put("thumbnail", j.optString("thumbnail", ""));
                r.put("site", j.optString("extractor_key", j.optString("extractor", "")));
                r.put("uploader", j.optString("uploader", ""));
                call.resolve(r);
            } catch (Throwable e) {
                call.reject(clean(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        String id = call.getString("id", "dl");
        boolean audio = Boolean.TRUE.equals(call.getBoolean("audio", false));
        int maxH = call.getInt("maxHeight", 1080);
        ex.execute(() -> {
            try {
                ensure();
                File dir = new File(getContext().getCacheDir(), "descargas/" + id);
                deleteDir(dir);
                dir.mkdirs();
                YoutubeDLRequest q = new YoutubeDLRequest(url);
                q.addOption("--no-playlist");
                q.addOption("--no-mtime");
                q.addOption("--no-part");
                q.addOption("--restrict-filenames");
                q.addOption("-o", dir.getAbsolutePath() + "/%(title).60B.%(ext)s");
                if (audio) {
                    q.addOption("-f", "ba[ext=m4a]/ba/b");
                    q.addOption("-x");
                    q.addOption("--audio-format", "m4a");
                } else {
                    q.addOption("-f", "bv*[height<=" + maxH + "][ext=mp4]+ba[ext=m4a]/bv*[height<=" + maxH + "]+ba/b[height<=" + maxH + "]/b");
                    q.addOption("--merge-output-format", "mp4");
                    q.addOption("-S", "vcodec:h264,res,acodec:m4a");
                }
                YoutubeDL.getInstance().execute(q, id, false, (Float p, Long eta, String line) -> {
                    JSObject ev = new JSObject();
                    ev.put("id", id);
                    ev.put("progress", p);
                    ev.put("eta", eta);
                    notifyListeners("progress", ev);
                    return Unit.INSTANCE;
                });
                File best = null;
                File[] fs = dir.listFiles();
                if (fs != null) for (File f : fs) if (f.isFile() && (best == null || f.length() > best.length())) best = f;
                if (best == null) throw new Exception("No se encontró el archivo descargado");
                String n = best.getName().toLowerCase();
                String mime = n.endsWith(".m4a") || n.endsWith(".mp3") || n.endsWith(".opus") ? "audio/mp4" : n.endsWith(".webm") ? "video/webm" : "video/mp4";
                JSObject r = new JSObject();
                r.put("path", best.getAbsolutePath());
                r.put("name", best.getName());
                r.put("mime", mime);
                r.put("size", best.length());
                call.resolve(r);
            } catch (YoutubeDL.CanceledException e) {
                call.reject("cancelado");
            } catch (Throwable e) {
                call.reject(clean(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        try { YoutubeDL.getInstance().destroyProcessById(call.getString("id", "dl")); } catch (Throwable ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void update(PluginCall call) {
        ex.execute(() -> {
            try {
                ensure();
                JSObject r = new JSObject();
                r.put("status", autoUpdate(true));
                r.put("version", YoutubeDL.getInstance().versionName(getContext()));
                call.resolve(r);
            } catch (Throwable e) {
                call.reject(e.getMessage());
            }
        });
    }

    private static void deleteDir(File d) {
        File[] fs = d.listFiles();
        if (fs != null) for (File f : fs) { if (f.isDirectory()) deleteDir(f); f.delete(); }
    }
}
