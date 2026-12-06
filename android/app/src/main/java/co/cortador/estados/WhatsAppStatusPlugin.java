package co.cortador.estados;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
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

    private File fileFromPath(String path) {
        if (path == null) return null;
        if (path.startsWith("file://")) path = Uri.parse(path).getPath();
        File f = new File(path);
        // solo se permiten archivos dentro de la caché de la app
        try {
            if (!f.getCanonicalPath().startsWith(getContext().getCacheDir().getCanonicalPath())) return null;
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
        File f = new File(outDir(), name);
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
