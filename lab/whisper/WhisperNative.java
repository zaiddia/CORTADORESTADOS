package co.cortador.estados;
final class WhisperNative {
    interface Progress { void onProgress(int percent); }
    static native long init(String modelPath);
    static native void free(long handle);
    static native void abort(boolean on);
    static native String info();
    static native byte[] transcribe(long handle, float[] pcm16k, String lang, int threads, String vadModel, Progress cb);
}
