package co.cortador.estados;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.media3.common.Effect;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.effect.FrameDropEffect;
import androidx.media3.effect.GaussianBlurWithFrameOverlaid;
import androidx.media3.effect.OverlayEffect;
import androidx.media3.effect.Presentation;
import androidx.media3.effect.TextureOverlay;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.VideoEncoderSettings;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.EditedMediaItemSequence;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Puente entre la interfaz web y Android:
 * - guarda las partes cortadas en la caché de la app
 * - abre la pantalla "Compartir en estado" oficial de WhatsApp (deep link https://wa.me/status)
 * - comparte varias partes a WhatsApp, guarda en la galería
 * - recibe videos/canciones que el usuario comparte desde la galería hacia esta app
 */
@CapacitorPlugin(
    name = "WhatsAppStatus",
    permissions = { @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class WhatsAppStatusPlugin extends Plugin {

    private static final String WA = "com.whatsapp";
    private static final String WA_BIZ = "com.whatsapp.w4b";
    private JSObject pendingShared = null;

    @Override
    public void load() {
        handleIncoming(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIncoming(intent);
    }

    /** Abre un enlace en la app que corresponda (por ejemplo, Gemini) o en el navegador. */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        String pkg = call.getString("package");
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (pkg != null) {
                Intent p = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
                if (p != null) { p.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(p); call.resolve(); return; }
            }
            getContext().startActivity(i); call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    private static final String[] ICONS = {"aurora", "whatsapp", "ocean", "violet", "sunset", "rose", "gold"};

    /** Cambia el ícono de la app activando el alias del color elegido. */
    @PluginMethod
    public void setIcon(PluginCall call) {
        String name = call.getString("name", "aurora");
        boolean ok = false;
        for (String n : ICONS) if (n.equals(name)) ok = true;
        if (!ok) { call.reject("color desconocido"); return; }
        android.content.pm.PackageManager pm = getContext().getPackageManager();
        String pkg = getContext().getPackageName();
        try {
            pm.setComponentEnabledSetting(new android.content.ComponentName(pkg, pkg + ".Icon_" + name),
                android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED, android.content.pm.PackageManager.DONT_KILL_APP);
            for (String n : ICONS) if (!n.equals(name))
                pm.setComponentEnabledSetting(new android.content.ComponentName(pkg, pkg + ".Icon_" + n),
                    android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED, android.content.pm.PackageManager.DONT_KILL_APP);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    // ---------- archivos de salida ----------

    private File outDir() {
        File d = new File(getContext().getCacheDir(), "out");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** Carpeta persistente de un corte (historial). */
    private File jobDir(String dir) {
        if (dir == null || dir.isEmpty()) return outDir();
        File d = new File(new File(getContext().getFilesDir(), "history"), safeName(dir));
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private File fileFromPath(String path) {
        if (path == null) return null;
        if (path.startsWith("file://")) path = Uri.parse(path).getPath();
        File f = new File(path);
        // solo se permiten archivos dentro de la caché de la app
        try {
            String cp = f.getCanonicalPath();
            if (!cp.startsWith(getContext().getCacheDir().getCanonicalPath()) && !cp.startsWith(getContext().getFilesDir().getCanonicalPath())) return null;
        } catch (Exception e) {
            return null;
        }
        return f.exists() ? f : null;
    }

    private static String safeName(String n) {
        if (n == null || n.isEmpty()) n = "archivo";
        n = n.replaceAll("[\\\\/:*?\"<>|]", "_");
        return n.length() > 80 ? n.substring(n.length() - 80) : n;
    }

    @PluginMethod
    public void writeChunk(PluginCall call) {
        String name = safeName(call.getString("name"));
        String data = call.getString("data", "");
        boolean append = Boolean.TRUE.equals(call.getBoolean("append", false));
        File f = new File(jobDir(call.getString("dir")), name);
        try (OutputStream os = new FileOutputStream(f, append)) {
            os.write(Base64.decode(data, Base64.DEFAULT));
            JSObject r = new JSObject();
            r.put("path", f.getAbsolutePath());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("No se pudo escribir el archivo: " + e.getMessage());
        }
    }

    @PluginMethod
    public void deletePath(PluginCall call) {
        File d = jobDir(call.getString("dir"));
        File[] fs = d.listFiles();
        if (fs != null) for (File f : fs) f.delete();
        d.delete();
        call.resolve();
    }

    // ---------- elegir archivos ----------

    @PluginMethod
    public void pickFile(PluginCall call) {
        JSArray types = call.getArray("types");
        ArrayList<String> mimes = new ArrayList<>();
        try { if (types != null) for (int k = 0; k < types.length(); k++) mimes.add(types.getString(k)); } catch (Exception ignored) {}
        if (mimes.isEmpty()) mimes.add("*/*");
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        i.setType(mimes.size() == 1 ? mimes.get(0) : "*/*");
        if (mimes.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        startActivityForResult(call, i, "filePicked");
    }

    @PluginMethod
    public void pickFiles(PluginCall call) {
        JSArray types = call.getArray("types");
        ArrayList<String> mimes = new ArrayList<>();
        try { if (types != null) for (int k = 0; k < types.length(); k++) mimes.add(types.getString(k)); } catch (Exception ignored) {}
        if (mimes.isEmpty()) mimes.add("*/*");
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        i.setType(mimes.size() == 1 ? mimes.get(0) : "*/*");
        if (mimes.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        startActivityForResult(call, i, "filesPicked");
    }

    /** Conserva el permiso de lectura para poder reabrir el archivo desde un proyecto guardado. */
    private void keep(Uri uri) {
        try { getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) { }
    }

    /** ¿Se puede seguir leyendo este archivo? (para proyectos guardados) */
    @PluginMethod
    public void canRead(PluginCall call) {
        JSObject r = new JSObject();
        try (java.io.InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(call.getString("uri")))) { r.put("ok", in != null); }
        catch (Exception e) { r.put("ok", false); }
        call.resolve(r);
    }

    private JSObject describe(Uri uri) {
        JSObject r = new JSObject();
        r.put("uri", uri.toString());
        r.put("mime", getContext().getContentResolver().getType(uri));
        String name = "archivo";
        long size = 0;
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) { name = c.getString(0); size = c.isNull(1) ? 0 : c.getLong(1); }
        } catch (Exception ignored) {}
        r.put("name", name);
        r.put("size", size);
        return r;
    }

    @ActivityCallback
    private void filesPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || data == null) { call.reject("cancelled"); return; }
        JSArray arr = new JSArray();
        if (data.getClipData() != null) {
            for (int k = 0; k < data.getClipData().getItemCount(); k++) arr.put(describe(data.getClipData().getItemAt(k).getUri()));
        } else if (data.getData() != null) arr.put(describe(data.getData()));
        JSObject r = new JSObject();
        r.put("files", arr);
        call.resolve(r);
    }

    @ActivityCallback
    private void filePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled");
            return;
        }
        Uri uri = data.getData();
        keep(uri);
        JSObject r = new JSObject();
        r.put("uri", uri.toString());
        r.put("mime", getContext().getContentResolver().getType(uri));
        String name = "archivo";
        long size = 0;
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) { name = c.getString(0); size = c.isNull(1) ? 0 : c.getLong(1); }
        } catch (Exception ignored) {}
        r.put("name", name);
        r.put("size", size);
        call.resolve(r);
    }

    // ---------- procesar con el codificador del teléfono (Media3) ----------

    private final Handler main = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void transcode(PluginCall call) {
        main.post(() -> {
            try {
                startTranscode(call);
            } catch (Throwable e) {
                call.reject("No se pudo iniciar: " + e.getMessage());
            }
        });
    }

    private Uri toUri(String s) {
        if (s.startsWith("/")) return Uri.fromFile(new File(s));
        return Uri.parse(s);
    }

    private void startTranscode(PluginCall call) throws Exception {
        String input = call.getString("input");
        int w = call.getInt("width", 0), h = call.getInt("height", 0);
        int outW = call.getInt("outW", 0), outH = call.getInt("outH", 0);
        String frame = call.getString("frame", "none");
        boolean fade = Boolean.TRUE.equals(call.getBoolean("fade", false));
        boolean fadeIn = Boolean.TRUE.equals(call.getBoolean("fadeIn", fade)), fadeOut = Boolean.TRUE.equals(call.getBoolean("fadeOut", fade));
        boolean hasAudio = !Boolean.FALSE.equals(call.getBoolean("hasAudio", true));
        int bitrate = call.getInt("bitrate", 0);
        JSObject music = call.getObject("music", null);
        int index = call.getInt("index", 1);
        File out = new File(jobDir(call.getString("dir")), safeName(call.getString("name", "parte.mp4")));
        out.delete();

        // tramos de la parte (varios si se quitaron silencios)
        JSArray segsArr = call.getArray("segs");
        List<long[]> segs = new ArrayList<>();
        if (segsArr != null && segsArr.length() > 0) {
            for (int k = 0; k < segsArr.length(); k++) {
                org.json.JSONArray x = segsArr.getJSONArray(k);
                segs.add(new long[] { x.getLong(0), x.getLong(1) });
            }
        } else {
            long a = call.getLong("startMs", 0L);
            segs.add(new long[] { a, a + call.getLong("durMs", 0L) });
        }
        long durMs = 0;
        for (long[] sg : segs) durMs += sg[1] - sg[0];
        long durUs = durMs * 1000;

        // capas gráficas con tiempos
        JSArray layersArr = call.getArray("layers");
        int nl = layersArr == null ? 0 : layersArr.length();
        long[] ls = new long[nl], le = new long[nl];
        byte[][] lpng = new byte[nl][];
        for (int k = 0; k < nl; k++) {
            org.json.JSONObject o = layersArr.getJSONObject(k);
            ls[k] = o.getLong("s") * 1000; le[k] = o.getLong("e") * 1000;
            lpng[k] = Base64.decode(o.getString("png"), Base64.DEFAULT);
        }
        // trayectoria del encuadre inteligente
        JSArray rfArr = call.getArray("reframe");
        int nr = rfArr == null ? 0 : rfArr.length();
        long[] rt = new long[nr]; float[] rc = new float[nr];
        for (int k = 0; k < nr; k++) {
            org.json.JSONArray x = rfArr.getJSONArray(k);
            rt[k] = x.getLong(0) * 1000; rc[k] = (float) x.getDouble(1);
        }

        boolean useMusic = music != null && music.getString("uri") != null;
        boolean mix = useMusic && music.optBoolean("mix", false) && hasAudio;
        boolean removeOriginal = (useMusic && !mix) || !hasAudio;

        List<EditedMediaItem> items = new ArrayList<>();
        long offUs = 0;
        for (long[] sg : segs) {
            MediaItem item = new MediaItem.Builder()
                .setUri(toUri(input))
                .setClippingConfiguration(new MediaItem.ClippingConfiguration.Builder()
                    .setStartPositionMs(sg[0]).setEndPositionMs(sg[1]).build())
                .build();
            List<Effect> vfx = new ArrayList<>();
            vfx.add(FrameDropEffect.createDefaultFrameDropEffect(30f));
            if (Boolean.TRUE.equals(call.getBoolean("enhanceImage", false))) {
                vfx.add(new androidx.media3.effect.Brightness(0.04f));
                vfx.add(new androidx.media3.effect.Contrast(0.08f));
                vfx.add(new androidx.media3.effect.HslAdjustment.Builder().adjustSaturation(12f).build());
            }
            if ("reframe".equals(frame) && nr > 0) {
                vfx.add(new ReframeMatrix(rt, rc, offUs));
                vfx.add(Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP));
            } else if ("blur".equals(frame)) {
                if (w > 0 && h > 0) {
                    float aspect = (float) w / h, target = (float) outW / outH;
                    if (Math.abs(aspect - target) > 0.02f) {
                        float sx = aspect > target ? 1f : aspect / target;
                        float sy = aspect > target ? target / aspect : 1f;
                        vfx.add(new GaussianBlurWithFrameOverlaid(Math.max(12f, Math.min(w, h) / 24f), sx, sy));
                    }
                }
                vfx.add(Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT));
            } else if (outW > 0 && outH > 0) {
                vfx.add(Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT));
            }
            if (nl > 0) {
                List<TextureOverlay> ov = new ArrayList<>();
                ov.add(new TimedOverlay(ls, le, lpng, offUs, outW, outH));
                vfx.add(new OverlayEffect(ov));
            }
            List<AudioProcessor> apx = new ArrayList<>();
            if (!removeOriginal) apx.add(new FadeGain(mix ? 0.3f : 1f, fadeIn && !useMusic, fadeOut && !useMusic, durUs, offUs, (sg[1] - sg[0]) * 1000));
            items.add(new EditedMediaItem.Builder(item)
                .setRemoveAudio(removeOriginal)
                .setEffects(new Effects(apx, vfx))
                .build());
            offUs += (sg[1] - sg[0]) * 1000;
        }
        List<EditedMediaItemSequence> seqs = new ArrayList<>();
        seqs.add(removeOriginal ? EditedMediaItemSequence.withVideoFrom(items) : EditedMediaItemSequence.withAudioAndVideoFrom(items));
        if (useMusic) {
            // la canción continúa desde startMs; si se acaba antes que la parte, vuelve a empezar
            long ms = music.optLong("startMs", 0L);
            long total = music.optLong("durationMs", 0L);
            List<EditedMediaItem> pieces = new ArrayList<>();
            long left = durMs, pos = ms, pieceOff = 0;
            while (left > 50 && pieces.size() < 20) {
                long end = (total > 2000) ? Math.min(total, pos + left) : pos + left;
                long len = end - pos;
                if (len <= 50) { pos = 0; continue; }
                MediaItem mi = new MediaItem.Builder()
                    .setUri(toUri(music.getString("uri")))
                    .setClippingConfiguration(new MediaItem.ClippingConfiguration.Builder()
                        .setStartPositionMs(pos).setEndPositionMs(end).build())
                    .build();
                List<AudioProcessor> mpx = new ArrayList<>();
                // rampa anti-chasquido de 12 ms en cada borde del tramo (y fundidos largos solo si se pidieron)
                mpx.add(new FadeGain(1f, fadeIn, fadeOut, durUs, pieceOff * 1000, len * 1000));
                pieces.add(new EditedMediaItem.Builder(mi)
                    .setRemoveVideo(true)
                    .setEffects(new Effects(mpx, Collections.emptyList()))
                    .build());
                left -= len;
                pieceOff += len;
                pos = 0;
            }
            seqs.add(EditedMediaItemSequence.withAudioFrom(pieces));
        }
        Composition comp = new Composition.Builder(seqs).build();

        final Transformer[] holder = new Transformer[1];
        final boolean[] done = { false };
        Transformer.Builder tb = new Transformer.Builder(getContext());
        if (bitrate > 0) {
            tb.setEncoderFactory(new DefaultEncoderFactory.Builder(getContext())
                .setRequestedVideoEncoderSettings(new VideoEncoderSettings.Builder().setBitrate(bitrate).build())
                .build());
        }
        Transformer t = tb
            .setVideoMimeType(MimeTypes.VIDEO_H264)
            .setAudioMimeType(MimeTypes.AUDIO_AAC)
            .addListener(new Transformer.Listener() {
                @Override
                public void onCompleted(Composition composition, ExportResult result) {
                    done[0] = true;
                    JSObject r = new JSObject();
                    r.put("path", out.getAbsolutePath());
                    call.resolve(r);
                }

                @Override
                public void onError(Composition composition, ExportResult result, ExportException e) {
                    done[0] = true;
                    out.delete();
                    call.reject("Procesador del teléfono: " + e.getMessage() + " (" + e.getErrorCodeName() + ")");
                }
            })
            .build();
        holder[0] = t;
        t.start(comp, out.getAbsolutePath());

        ProgressHolder ph = new ProgressHolder();
        Runnable poll = new Runnable() {
            @Override
            public void run() {
                if (done[0]) return;
                if (holder[0].getProgress(ph) == Transformer.PROGRESS_STATE_AVAILABLE) {
                    JSObject p = new JSObject();
                    p.put("index", index);
                    p.put("progress", ph.progress / 100.0);
                    notifyListeners("progress", p);
                }
                main.postDelayed(this, 300);
            }
        };
        main.postDelayed(poll, 300);
    }

    @PluginMethod
    public void clearOutputs(PluginCall call) {
        File[] fs = outDir().listFiles();
        if (fs != null) for (File f : fs) f.delete();
        call.resolve();
    }

    private Uri uriFor(File f) {
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
    }

    private boolean installed(String pkg) {
        try {
            getContext().getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private String pickPackage(PluginCall call) {
        // otra red social: lista de paquetes posibles separados por «|» (el primero instalado)
        String pkgs = call.getString("pkg", "");
        if (pkgs != null && !pkgs.isEmpty()) {
            for (String p : pkgs.split("\\|")) if (installed(p)) return p;
            return null;
        }
        String want = call.getString("app", "");
        if ("business".equals(want) && installed(WA_BIZ)) return WA_BIZ;
        if (installed(WA)) return WA;
        if (installed(WA_BIZ)) return WA_BIZ;
        return null;
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        JSArray pk = call.getArray("pkgs");
        if (pk != null) {
            JSObject inst = new JSObject();
            try { for (int k = 0; k < pk.length(); k++) inst.put(pk.getString(k), installed(pk.getString(k))); } catch (Exception ignored) { }
            r.put("installed", inst);
        }
        r.put("whatsapp", installed(WA));
        r.put("business", installed(WA_BIZ));
        call.resolve(r);
    }

    // ---------- publicar en estado ----------

    @PluginMethod
    public void shareToStatus(PluginCall call) {
        File f = fileFromPath(call.getString("path"));
        if (f == null) {
            call.reject("Archivo no encontrado");
            return;
        }
        String pkg = pickPackage(call);
        if (pkg == null) {
            call.reject("WhatsApp no está instalado");
            return;
        }
        Uri uri = uriFor(f);
        getContext().grantUriPermission(pkg, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/status"));
        i.setPackage(pkg);
        i.putExtra(Intent.EXTRA_STREAM, uri);
        i.setClipData(ClipData.newRawUri("", uri));
        i.putExtra("share_type", "SHARE_TO_STATUS");
        i.putExtra("source_app_package_name", getContext().getPackageName());
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(call, i, "statusDone");
        } catch (ActivityNotFoundException e) {
            // WhatsApp antiguo sin el enlace de estado: se usa el envío normal (allí aparece "Mi estado")
            sendTo(call, pkg, new ArrayList<Uri>() {{ add(uri); }});
        }
    }

    @ActivityCallback
    private void statusDone(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        r.put("resultCode", result.getResultCode());
        call.resolve(r);
    }

    @PluginMethod
    public void shareFiles(PluginCall call) {
        JSArray arr = call.getArray("paths");
        ArrayList<Uri> uris = new ArrayList<>();
        try {
            for (int k = 0; k < arr.length(); k++) {
                File f = fileFromPath(arr.getString(k));
                if (f != null) uris.add(uriFor(f));
            }
        } catch (Exception e) {
            call.reject("Lista de archivos inválida");
            return;
        }
        if (uris.isEmpty()) {
            call.reject("No hay archivos para compartir");
            return;
        }
        boolean chooser = Boolean.TRUE.equals(call.getBoolean("chooser", false));
        sendTo(call, chooser ? null : pickPackage(call), uris, call.getString("mime", "video/mp4"));
    }

    private void sendTo(PluginCall call, String pkg, ArrayList<Uri> uris) {
        sendTo(call, pkg, uris, "video/mp4");
    }

    private void sendTo(PluginCall call, String pkg, ArrayList<Uri> uris, String mime) {
        Intent i;
        if (uris.size() == 1) {
            i = new Intent(Intent.ACTION_SEND);
            i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        } else {
            i = new Intent(Intent.ACTION_SEND_MULTIPLE);
            i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        }
        i.setType(mime);
        ClipData cd = ClipData.newRawUri("", uris.get(0));
        for (int k = 1; k < uris.size(); k++) cd.addItem(new ClipData.Item(uris.get(k)));
        i.setClipData(cd);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent launch = i;
        if (pkg != null) {
            for (Uri u : uris) getContext().grantUriPermission(pkg, u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setPackage(pkg);
        } else {
            launch = Intent.createChooser(i, "Compartir");
        }
        try {
            getActivity().startActivity(launch);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            getActivity().startActivity(Intent.createChooser(i.setPackage(null), "Compartir"));
            call.resolve();
        }
    }

    // ---------- guardar en galería ----------

    @PluginMethod
    public void saveToGallery(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29 && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "storageGranted");
            return;
        }
        doSave(call);
    }

    @PermissionCallback
    private void storageGranted(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) doSave(call);
        else call.reject("Sin permiso para guardar");
    }

    private void doSave(PluginCall call) {
        String uriStr = call.getString("uri");
        String mime = call.getString("mime", "video/mp4");
        String folder = safeName(call.getString("folder", "Estados"));
        String name;
        InputStream in;
        try {
            if (uriStr != null) {
                Uri u = Uri.parse(uriStr);
                if (!EXT_DOCS.equals(u.getAuthority())) { call.reject("Origen no permitido"); return; }
                in = getContext().getContentResolver().openInputStream(u);
                name = safeName(call.getString("name", "estado"));
            } else {
                File f = fileFromPath(call.getString("path"));
                if (f == null) { call.reject("Archivo no encontrado"); return; }
                in = new FileInputStream(f);
                name = safeName(call.getString("name", f.getName()));
            }
        } catch (Exception e) {
            call.reject("No se pudo abrir el archivo: " + e.getMessage());
            return;
        }
        boolean image = mime != null && mime.startsWith("image");
        boolean audio = mime != null && mime.startsWith("audio");
        String pubDir = image ? Environment.DIRECTORY_PICTURES : audio ? Environment.DIRECTORY_MUSIC : Environment.DIRECTORY_MOVIES;
        try (InputStream src = in) {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, pubDir + "/" + folder);
                Uri dest = cr.insert(image ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : audio ? MediaStore.Audio.Media.EXTERNAL_CONTENT_URI : MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
                if (dest == null) throw new Exception("MediaStore");
                try (OutputStream os = cr.openOutputStream(dest)) { copy(src, os); }
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(pubDir), folder);
                dir.mkdirs();
                File out = new File(dir, name);
                try (OutputStream os = new FileOutputStream(out)) { copy(src, os); }
                android.media.MediaScannerConnection.scanFile(getContext(), new String[] { out.getAbsolutePath() }, null, null);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo guardar: " + e.getMessage());
        }
    }

    // ---------- ver y descargar estados de WhatsApp ----------

    private static final String EXT_DOCS = "com.android.externalstorage.documents";

    private static String statusDocId(String app) {
        boolean biz = "business".equals(app);
        String pkg = biz ? WA_BIZ : WA, folder = biz ? "WhatsApp Business" : "WhatsApp";
        return Build.VERSION.SDK_INT >= 30
            ? "primary:Android/media/" + pkg + "/" + folder + "/Media/.Statuses"
            : "primary:" + folder + "/Media/.Statuses";
    }

    private Uri grantedTree(String app) {
        String want = statusDocId(app);
        for (android.content.UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (!p.isReadPermission()) continue;
            try {
                if (want.equals(DocumentsContract.getTreeDocumentId(p.getUri()))) return p.getUri();
            } catch (Exception ignored) {}
        }
        return null;
    }

    @PluginMethod
    public void statusAccess(PluginCall call) {
        JSObject r = new JSObject();
        Uri wa = grantedTree(""), biz = grantedTree("business");
        r.put("whatsapp", wa != null);
        r.put("business", biz != null);
        r.put("hasWhatsapp", installed(WA));
        r.put("hasBusiness", installed(WA_BIZ));
        call.resolve(r);
    }

    @PluginMethod
    public void requestStatusAccess(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(EXT_DOCS, statusDocId(call.getString("app", ""))));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, i, "treePicked");
    }

    @ActivityCallback
    private void treePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled");
            return;
        }
        Uri tree = data.getData();
        String doc = DocumentsContract.getTreeDocumentId(tree);
        if (!doc.endsWith("/.Statuses")) {
            call.reject("Esa no es la carpeta de estados. Toca «Usar esta carpeta» sin cambiar de carpeta.");
            return;
        }
        getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        JSObject r = new JSObject();
        r.put("granted", true);
        call.resolve(r);
    }

    @PluginMethod
    public void listStatuses(PluginCall call) {
        Uri tree = grantedTree(call.getString("app", ""));
        if (tree == null) {
            call.reject("noaccess");
            return;
        }
        new Thread(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                JSArray items = new JSArray();
                String[] cols = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED };
                List<JSObject> list = new ArrayList<>();
                try (Cursor c = cr.query(kids, cols, null, null, null)) {
                    while (c != null && c.moveToNext()) {
                        String name = c.getString(1), mime = c.getString(2);
                        if (name == null || name.startsWith(".") || mime == null || !(mime.startsWith("image/") || mime.startsWith("video/"))) continue;
                        Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0));
                        JSObject o = new JSObject();
                        o.put("uri", doc.toString());
                        o.put("name", name);
                        o.put("mime", mime);
                        o.put("size", c.getLong(3));
                        o.put("modified", c.getLong(4));
                        list.add(o);
                    }
                }
                Collections.sort(list, (a, b) -> Long.compare(b.optLong("modified"), a.optLong("modified")));
                for (JSObject o : list) {
                    o.put("thumb", thumbnail(Uri.parse(o.getString("uri")), o.getString("mime"), o));
                    items.put(o);
                }
                JSObject r = new JSObject();
                r.put("items", items);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("No se pudieron leer los estados: " + e.getMessage());
            }
        }).start();
    }

    /** Miniatura JPEG en base64 (y duración en videos). */
    private String thumbnail(Uri uri, String mime, JSObject o) {
        android.graphics.Bitmap bmp = null;
        try {
            if (mime.startsWith("image/")) {
                android.graphics.BitmapFactory.Options opt = new android.graphics.BitmapFactory.Options();
                opt.inJustDecodeBounds = true;
                try (InputStream in = getContext().getContentResolver().openInputStream(uri)) { android.graphics.BitmapFactory.decodeStream(in, null, opt); }
                int sample = 1;
                while (opt.outWidth / (sample * 2) >= 240 && opt.outHeight / (sample * 2) >= 240) sample *= 2;
                opt = new android.graphics.BitmapFactory.Options();
                opt.inSampleSize = sample;
                try (InputStream in = getContext().getContentResolver().openInputStream(uri)) { bmp = android.graphics.BitmapFactory.decodeStream(in, null, opt); }
            } else {
                android.media.MediaMetadataRetriever mmr = new android.media.MediaMetadataRetriever();
                try {
                    mmr.setDataSource(getContext(), uri);
                    String d = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION);
                    if (d != null) o.put("duration", Long.parseLong(d) / 1000.0);
                    bmp = Build.VERSION.SDK_INT >= 27
                        ? mmr.getScaledFrameAtTime(500000, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 360, 640)
                        : mmr.getFrameAtTime(500000);
                } finally {
                    try { mmr.release(); } catch (Exception ignored) {}
                }
            }
            if (bmp == null) return null;
            float k = Math.min(1f, 360f / Math.max(bmp.getWidth(), bmp.getHeight()));
            if (k < 1f) bmp = android.graphics.Bitmap.createScaledBitmap(bmp, Math.round(bmp.getWidth() * k), Math.round(bmp.getHeight() * k), true);
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 72, bos);
            return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    // ---------- trabajo en segundo plano ----------

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        Intent i = new Intent(getContext(), ProcessingService.class);
        try {
            // mientras trabaja, el motor de la página sigue con prioridad aunque se apague la pantalla o se salga de la app
            final boolean keep = on;
            getActivity().runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 26 && getBridge() != null && getBridge().getWebView() != null)
                        getBridge().getWebView().setRendererPriorityPolicy(android.webkit.WebView.RENDERER_PRIORITY_IMPORTANT, !keep);
                } catch (Exception ignored) { }
            });
            if (on) {
                i.putExtra("title", call.getString("title", "Procesando tus estados"));
                i.putExtra("text", call.getString("text", ""));
                i.putExtra("progress", call.getInt("progress", -1));
                if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i); else getContext().startService(i);
            } else {
                getContext().stopService(i);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo mantener activo: " + e.getMessage());
        }
    }

    @PluginMethod
    public void notifyDone(PluginCall call) {
        try {
            ProcessingService.ensureChannel(getContext());
            android.app.NotificationManager nm = (android.app.NotificationManager) getContext().getSystemService(android.content.Context.NOTIFICATION_SERVICE);
            nm.notify(4402, ProcessingService.build(getContext(), call.getString("title", "¡Listo!"), call.getString("text", ""), 100, false, "listo"));
        } catch (Exception ignored) {}
        call.resolve();
    }

    // ---------- voz en off (texto a voz del teléfono, sin internet) ----------

    private android.speech.tts.TextToSpeech tts;
    private volatile int ttsState = 0; // 0 iniciando, 1 listo, -1 error

    private void ensureTts() {
        if (tts != null) return;
        tts = new android.speech.tts.TextToSpeech(getContext(), status -> ttsState = status == android.speech.tts.TextToSpeech.SUCCESS ? 1 : -1);
    }

    private boolean waitTts() {
        ensureTts();
        for (int i = 0; i < 100 && ttsState == 0; i++) { try { Thread.sleep(100); } catch (InterruptedException ignored) {} }
        return ttsState == 1;
    }

    @PluginMethod
    public void ttsVoices(PluginCall call) {
        String lang = call.getString("lang", "es");
        new Thread(() -> {
            if (!waitTts()) { call.reject("El teléfono no tiene un motor de voz disponible"); return; }
            JSArray arr = new JSArray();
            try {
                for (android.speech.tts.Voice v : tts.getVoices()) {
                    if (!v.getLocale().getLanguage().equals(lang)) continue;
                    if (v.getFeatures() != null && v.getFeatures().contains(android.speech.tts.TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    JSObject o = new JSObject();
                    o.put("name", v.getName());
                    o.put("locale", v.getLocale().toLanguageTag());
                    o.put("quality", v.getQuality());
                    o.put("network", v.isNetworkConnectionRequired());
                    arr.put(o);
                }
            } catch (Exception ignored) {}
            JSObject r = new JSObject();
            r.put("voices", arr);
            call.resolve(r);
        }).start();
    }

    @PluginMethod
    public void ttsSpeak(PluginCall call) {
        String text = call.getString("text", "");
        String voice = call.getString("voice", null);
        float rate = call.getFloat("rate", 1f), pitch = call.getFloat("pitch", 1f);
        new Thread(() -> {
            if (!waitTts()) { call.reject("El teléfono no tiene un motor de voz disponible"); return; }
            try {
                if (voice != null) for (android.speech.tts.Voice v : tts.getVoices()) if (v.getName().equals(voice)) { tts.setVoice(v); break; }
                if (voice == null) tts.setLanguage(new java.util.Locale("es"));
                tts.setSpeechRate(rate);
                tts.setPitch(pitch);
                File dir = new File(getContext().getCacheDir(), "voz");
                dir.mkdirs();
                String id = "v" + System.currentTimeMillis();
                File out = new File(dir, id + ".wav");
                final Object lock = new Object();
                final boolean[] done = { false, false };
                tts.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener() {
                    @Override public void onStart(String u) {}
                    @Override public void onDone(String u) { if (id.equals(u)) synchronized (lock) { done[0] = true; done[1] = true; lock.notifyAll(); } }
                    @Override public void onError(String u) { if (id.equals(u)) synchronized (lock) { done[0] = true; lock.notifyAll(); } }
                });
                int res = tts.synthesizeToFile(text, new android.os.Bundle(), out, id);
                if (res != android.speech.tts.TextToSpeech.SUCCESS) { call.reject("No se pudo generar la voz"); return; }
                synchronized (lock) { long t0 = System.currentTimeMillis(); while (!done[0] && System.currentTimeMillis() - t0 < 60000) lock.wait(1000); }
                if (!done[1] || !out.exists()) { call.reject("No se pudo generar la voz"); return; }
                JSObject r = new JSObject();
                r.put("path", out.getAbsolutePath());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Voz: " + e.getMessage());
            }
        }).start();
    }

    // ---------- traducción de subtítulos (ML Kit, en el teléfono) ----------

    @PluginMethod
    public void translate(PluginCall call) {
        JSArray texts = call.getArray("texts");
        String from = com.google.mlkit.nl.translate.TranslateLanguage.fromLanguageTag(call.getString("from", "es"));
        String to = com.google.mlkit.nl.translate.TranslateLanguage.fromLanguageTag(call.getString("to", "en"));
        if (from == null || to == null) { call.reject("Idioma no disponible para traducir"); return; }
        new Thread(() -> {
            com.google.mlkit.nl.translate.Translator tr = com.google.mlkit.nl.translate.Translation.getClient(
                new com.google.mlkit.nl.translate.TranslatorOptions.Builder().setSourceLanguage(from).setTargetLanguage(to).build());
            try {
                com.google.android.gms.tasks.Tasks.await(tr.downloadModelIfNeeded(new com.google.mlkit.common.model.DownloadConditions.Builder().build()));
                JSArray out = new JSArray();
                for (int k = 0; k < texts.length(); k++) out.put(com.google.android.gms.tasks.Tasks.await(tr.translate(texts.getString(k))));
                JSObject r = new JSObject();
                r.put("texts", out);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Traducción: " + e.getMessage());
            } finally {
                tr.close();
            }
        }).start();
    }

    // ---------- quitar fondo de fotos (ML Kit Subject Segmentation) ----------

    @PluginMethod
    public void removeBackground(PluginCall call) {
        File f = fileFromPath(call.getString("path"));
        if (f == null) { call.reject("Archivo no encontrado"); return; }
        new Thread(() -> {
            try {
                android.graphics.BitmapFactory.Options opt = new android.graphics.BitmapFactory.Options();
                opt.inJustDecodeBounds = true;
                android.graphics.BitmapFactory.decodeFile(f.getAbsolutePath(), opt);
                int sample = 1;
                while (Math.max(opt.outWidth, opt.outHeight) / (sample * 2) >= 1400) sample *= 2;
                opt = new android.graphics.BitmapFactory.Options();
                opt.inSampleSize = sample;
                android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeFile(f.getAbsolutePath(), opt);
                if (bmp == null) { call.reject("No se pudo leer la foto"); return; }
                com.google.mlkit.vision.segmentation.subject.SubjectSegmenter seg = com.google.mlkit.vision.segmentation.subject.SubjectSegmentation.getClient(
                    new com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions.Builder().enableForegroundBitmap().build());
                com.google.mlkit.vision.segmentation.subject.SubjectSegmentationResult res =
                    com.google.android.gms.tasks.Tasks.await(seg.process(com.google.mlkit.vision.common.InputImage.fromBitmap(bmp, 0)));
                android.graphics.Bitmap fg = res.getForegroundBitmap();
                seg.close();
                if (fg == null) { call.reject("No encontré un objeto principal en la foto"); return; }
                File out = new File(outDir(), "recorte-" + System.currentTimeMillis() + ".png");
                try (OutputStream os = new FileOutputStream(out)) { fg.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, os); }
                JSObject r = new JSObject();
                r.put("path", out.getAbsolutePath());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Quitar fondo: " + e.getMessage());
            }
        }).start();
    }

    // ---------- textos con la IA del teléfono (Gemini Nano, solo en equipos compatibles) ----------

    private com.google.mlkit.genai.prompt.java.GenerativeModelFutures ai;

    private com.google.mlkit.genai.prompt.java.GenerativeModelFutures ai() {
        if (ai == null) ai = com.google.mlkit.genai.prompt.java.GenerativeModelFutures.from(com.google.mlkit.genai.prompt.Generation.INSTANCE.getClient());
        return ai;
    }

    @PluginMethod
    public void aiStatus(PluginCall call) {
        new Thread(() -> {
            JSObject r = new JSObject();
            try {
                int st = ai().checkStatus().get();
                r.put("status", st == com.google.mlkit.genai.common.FeatureStatus.AVAILABLE ? "available"
                    : st == com.google.mlkit.genai.common.FeatureStatus.DOWNLOADABLE ? "downloadable"
                    : st == com.google.mlkit.genai.common.FeatureStatus.DOWNLOADING ? "downloading" : "unavailable");
            } catch (Throwable e) {
                r.put("status", "unavailable");
            }
            call.resolve(r);
        }).start();
    }

    @PluginMethod
    public void aiGenerate(PluginCall call) {
        String prompt = call.getString("prompt", "");
        new Thread(() -> {
            try {
                int st = ai().checkStatus().get();
                if (st == com.google.mlkit.genai.common.FeatureStatus.DOWNLOADABLE) {
                    ai().download(new com.google.mlkit.genai.common.DownloadCallback() {
                        @Override public void onDownloadStarted(long bytesToDownload) {}
                        @Override public void onDownloadProgress(long totalBytesDownloaded) {}
                        @Override public void onDownloadCompleted() {}
                        @Override public void onDownloadFailed(com.google.mlkit.genai.common.GenAiException e) {}
                    }).get();
                } else if (st != com.google.mlkit.genai.common.FeatureStatus.AVAILABLE && st != com.google.mlkit.genai.common.FeatureStatus.DOWNLOADING) {
                    call.reject("unavailable");
                    return;
                }
                com.google.mlkit.genai.prompt.GenerateContentResponse resp = ai().generateContent(
                    new com.google.mlkit.genai.prompt.GenerateContentRequest.Builder(new com.google.mlkit.genai.prompt.TextPart(prompt)).build()).get();
                StringBuilder sb = new StringBuilder();
                for (com.google.mlkit.genai.prompt.Candidate c : resp.getCandidates()) { if (c.getText() != null) { sb.append(c.getText()); break; } }
                JSObject r = new JSObject();
                r.put("text", sb.toString());
                call.resolve(r);
            } catch (Throwable e) {
                call.reject("IA: " + e.getMessage());
            }
        }).start();
    }

    /** Copia un estado a la caché de la app para verlo o editarlo. */
    @PluginMethod
    public void cacheMedia(PluginCall call) {
        Uri u = Uri.parse(call.getString("uri", ""));
        if (!EXT_DOCS.equals(u.getAuthority())) { call.reject("Origen no permitido"); return; }
        new Thread(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "statuses");
                dir.mkdirs();
                File dest = new File(dir, safeName(call.getString("name", "estado")));
                if (!dest.exists() || dest.length() == 0) {
                    try (InputStream in = getContext().getContentResolver().openInputStream(u); OutputStream os = new FileOutputStream(dest)) { copy(in, os); }
                }
                JSObject r = new JSObject();
                r.put("path", dest.getAbsolutePath());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("No se pudo abrir el estado: " + e.getMessage());
            }
        }).start();
    }

    private static void copy(InputStream in, OutputStream os) throws java.io.IOException {
        byte[] b = new byte[1 << 16];
        int n;
        while ((n = in.read(b)) > 0) os.write(b, 0, n);
    }

    // ---------- recibir archivos compartidos desde otras apps ----------

    @PluginMethod
    public void getSharedFile(PluginCall call) {
        JSObject r = pendingShared != null ? pendingShared : new JSObject();
        pendingShared = null;
        call.resolve(r);
    }

    private void handleIncoming(Intent intent) {
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null && "cortador".equals(intent.getData().getScheme())) {
            JSObject r = new JSObject();
            r.put("action", intent.getData().getHost());
            r.put("ts", System.currentTimeMillis());
            intent.setAction(null);
            pendingShared = r;
            notifyListeners("sharedFile", r, true);
            return;
        }
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) {
            // enlace compartido (YouTube, TikTok, Instagram…): se abre en el descargador
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text == null) return;
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("https?://\\S+").matcher(text);
            if (!m.find()) return;
            intent.setAction(null);
            JSObject r = new JSObject();
            r.put("url", m.group());
            pendingShared = r;
            notifyListeners("sharedFile", r, true);
            return;
        }
        String mime = intent.getType();
        intent.setAction(null); // no procesarlo dos veces
        new Thread(() -> {
            try {
                String name = "compartido";
                try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                } catch (Exception ignored) {}
                File dir = new File(getContext().getCacheDir(), "shared");
                File[] old = dir.listFiles();
                if (old != null) for (File o : old) o.delete();
                dir.mkdirs();
                File dest = new File(dir, safeName(name));
                try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream os = new FileOutputStream(dest)) {
                    copy(in, os);
                }
                JSObject r = new JSObject();
                r.put("path", dest.getAbsolutePath());
                r.put("name", dest.getName());
                r.put("mime", mime);
                pendingShared = r;
                notifyListeners("sharedFile", r, true);
            } catch (Exception e) {
                JSObject r = new JSObject();
                r.put("error", e.getMessage());
                notifyListeners("sharedFile", r, true);
            }
        }).start();
    }
}
