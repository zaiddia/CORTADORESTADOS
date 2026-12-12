package co.cortador.estados;
import java.nio.*; import java.nio.file.*;
public class Main {
    public static void main(String[] a) throws Exception {
        System.load(Paths.get(a[0]).toAbsolutePath().toString());
        System.out.println(WhisperNative.info());
        byte[] raw = Files.readAllBytes(Paths.get(a[2]));
        FloatBuffer fb = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
        float[] pcm = new float[fb.remaining()]; fb.get(pcm);
        long t0 = System.currentTimeMillis();
        long h = WhisperNative.init(a[1]);
        long t1 = System.currentTimeMillis();
        String vad = a.length > 4 && !a[4].equals("-") ? a[4] : null;
        int[] last = {-1};
        byte[] js = WhisperNative.transcribe(h, pcm, a[3], 4, vad, p -> { if (p / 25 != last[0]) { last[0] = p / 25; System.err.println("progress " + p); } });
        long t2 = System.currentTimeMillis();
        System.out.println("audio_s=" + pcm.length / 16000.0 + " load_ms=" + (t1 - t0) + " asr_ms=" + (t2 - t1) + " vad=" + (vad != null));
        System.out.println(new String(js, "UTF-8"));
        WhisperNative.free(h);
    }
}
