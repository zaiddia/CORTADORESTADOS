package co.cortador.estados;

import java.io.BufferedReader;
import java.io.FileReader;

/** Enlace con whisper.cpp. Elige la librería más rápida que el procesador del teléfono soporta. */
final class WhisperNative {
    interface Progress { void onProgress(int percent); }

    private static Boolean loaded = null;
    static String variant = "";

    static synchronized boolean load() {
        if (loaded != null) return loaded;
        loaded = false;
        if (android.os.Build.SUPPORTED_64_BIT_ABIS.length > 0 && cpuHas("asimddp") && cpuHas("asimdhp")) {
            try { System.loadLibrary("whisperjni_v82"); variant = "armv8.2"; loaded = true; return true; } catch (Throwable ignored) { }
        }
        try { System.loadLibrary("whisperjni"); variant = "genérica"; loaded = true; } catch (Throwable ignored) { }
        return loaded;
    }

    /** true si TODOS los núcleos anuncian la función (en procesadores mixtos, un núcleo sin ella haría fallar la app). */
    private static boolean cpuHas(String feat) {
        int lines = 0, with = 0;
        try (BufferedReader r = new BufferedReader(new FileReader("/proc/cpuinfo"))) {
            String l;
            while ((l = r.readLine()) != null) {
                if (!l.startsWith("Features")) continue;
                lines++;
                for (String f : l.substring(l.indexOf(':') + 1).trim().split("\\s+")) if (f.equals(feat)) { with++; break; }
            }
        } catch (Exception e) { return false; }
        return lines > 0 && with == lines;
    }

    static native long init(String modelPath);
    static native void free(long handle);
    static native void abort(boolean on);
    static native String info();
    static native byte[] transcribe(long handle, float[] pcm16k, String lang, int threads, String vadModel, Progress cb);
}
