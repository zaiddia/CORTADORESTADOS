package co.cortador.estados;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.media3.common.Effect;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.effect.BitmapOverlay;
import androidx.media3.effect.GaussianBlurWithFrameOverlaid;
import androidx.media3.effect.OverlayEffect;
import androidx.media3.effect.Presentation;
import androidx.media3.effect.StaticOverlaySettings;
import androidx.media3.effect.TextureOverlay;
import androidx.media3.transformer.Composition;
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
        i.setType(mimes.size() == 1 ? mimes.get(0) : "*/*");
        if (mimes.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        startActivityForResult(call, i, "filePicked");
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

    private void startTranscode(PluginCall call) {
        String input = call.getString("input");
        long startMs = call.getLong("startMs", 0L);
        long durMs = call.getLong("durMs", 0L);
        int w = call.getInt("width", 0), h = call.getInt("height", 0);
        boolean vertical = Boolean.TRUE.equals(call.getBoolean("vertical", false));
        boolean fade = Boolean.TRUE.equals(call.getBoolean("fade", false));
        boolean hasAudio = !Boolean.FALSE.equals(call.getBoolean("hasAudio", true));
        String label = call.getString("label");
        JSObject music = call.getObject("music", null);
        int index = call.getInt("index", 1);
        long durUs = durMs * 1000;
        File out = new File(jobDir(call.getString("dir")), safeName(call.getString("name", "parte.mp4")));
        out.delete();

        MediaItem item = new MediaItem.Builder()
            .setUri(toUri(input))
            .setClippingConfiguration(new MediaItem.ClippingConfiguration.Builder()
                .setStartPositionMs(startMs).setEndPositionMs(startMs + durMs).build())
            .build();

        // efectos de video
        List<Effect> vfx = new ArrayList<>();
        if (vertical) {
            if (w > 0 && h > 0) {
                float aspect = (float) w / h, target = 9f / 16f;
                if (Math.abs(aspect - target) > 0.02f) {
                    float sx = aspect > target ? 1f : aspect / target;
                    float sy = aspect > target ? target / aspect : 1f;
                    float sigma = Math.max(12f, Math.min(w, h) / 24f);
                    vfx.add(new GaussianBlurWithFrameOverlaid(sigma, sx, sy));
                }
            }
            vfx.add(Presentation.createForWidthAndHeight(720, 1280, Presentation.LAYOUT_SCALE_TO_FIT));
        } else if (Math.min(w, h) > 720) {
            vfx.add(Presentation.createForShortSide(720));
        }
        if (label != null && !label.isEmpty()) {
            byte[] png = Base64.decode(label, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(png, 0, png.length);
            StaticOverlaySettings os = new StaticOverlaySettings.Builder()
                .setBackgroundFrameAnchor(0.92f, 0.93f)
                .setOverlayFrameAnchor(1f, 1f)
                .build();
            List<TextureOverlay> ov = new ArrayList<>();
            ov.add(BitmapOverlay.createStaticBitmapOverlay(bmp, os));
            vfx.add(new OverlayEffect(ov));
        }

        // audio
        boolean useMusic = music != null && music.getString("uri") != null;
        boolean mix = useMusic && music.optBoolean("mix", false) && hasAudio;
        boolean removeOriginal = (useMusic && !mix) || !hasAudio;
        List<AudioProcessor> apx = new ArrayList<>();
        if (!removeOriginal && (mix || fade)) apx.add(new FadeGain(mix ? 0.3f : 1f, fade, durUs));

        EditedMediaItem mainItem = new EditedMediaItem.Builder(item)
            .setRemoveAudio(removeOriginal)
            .setEffects(new Effects(apx, vfx))
            .build();
        List<EditedMediaItemSequence> seqs = new ArrayList<>();
        seqs.add(removeOriginal
            ? EditedMediaItemSequence.withVideoFrom(Collections.singletonList(mainItem))
            : EditedMediaItemSequence.withAudioAndVideoFrom(Collections.singletonList(mainItem)));
        if (useMusic) {
            // la canción continúa desde startMs; si se acaba antes que la parte, vuelve a empezar
            long ms = music.optLong("startMs", 0L);
            long total = music.optLong("durationMs", 0L);
            List<EditedMediaItem> pieces = new ArrayList<>();
            long left = durMs, pos = ms;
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
                if (fade && len >= durMs - 50) mpx.add(new FadeGain(1f, true, durUs));
                pieces.add(new EditedMediaItem.Builder(mi)
                    .setRemoveVideo(true)
                    .setEffects(new Effects(mpx, Collections.emptyList()))
                    .build());
                left -= len;
                pos = 0;
            }
            seqs.add(EditedMediaItemSequence.withAudioFrom(pieces));
        }
        Composition comp = new Composition.Builder(seqs).build();

        final Transformer[] holder = new Transformer[1];
        final boolean[] done = { false };
        Transformer t = new Transformer.Builder(getContext())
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
        String want = call.getString("app", "");
        if ("business".equals(want) && installed(WA_BIZ)) return WA_BIZ;
        if (installed(WA)) return WA;
        if (installed(WA_BIZ)) return WA_BIZ;
        return null;
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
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
        sendTo(call, pickPackage(call), uris);
    }

    private void sendTo(PluginCall call, String pkg, ArrayList<Uri> uris) {
        Intent i;
        if (uris.size() == 1) {
            i = new Intent(Intent.ACTION_SEND);
            i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        } else {
            i = new Intent(Intent.ACTION_SEND_MULTIPLE);
            i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        }
        i.setType("video/mp4");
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
        File f = fileFromPath(call.getString("path"));
        if (f == null) {
            call.reject("Archivo no encontrado");
            return;
        }
        String name = safeName(call.getString("name", f.getName()));
        try (InputStream in = new FileInputStream(f)) {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.Video.Media.DISPLAY_NAME, name);
                v.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Estados");
                Uri dest = cr.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
                if (dest == null) throw new Exception("MediaStore");
                try (OutputStream os = cr.openOutputStream(dest)) { copy(in, os); }
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "Estados");
                dir.mkdirs();
                File out = new File(dir, name);
                try (OutputStream os = new FileOutputStream(out)) { copy(in, os); }
                android.media.MediaScannerConnection.scanFile(getContext(), new String[] { out.getAbsolutePath() }, null, null);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo guardar: " + e.getMessage());
        }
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
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) return;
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
