package co.cortador.estados;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Versión de la Play Store: sin descargador de enlaces. */
@CapacitorPlugin(name = "Downloader")
public class DownloaderPlugin extends Plugin {
    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", false);
        call.resolve(r);
    }

    @PluginMethod
    public void info(PluginCall call) { call.reject("no disponible"); }

    @PluginMethod
    public void download(PluginCall call) { call.reject("no disponible"); }

    @PluginMethod
    public void cancel(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void update(PluginCall call) { call.reject("no disponible"); }
}
