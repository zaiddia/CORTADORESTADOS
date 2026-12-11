package co.cortador.estados;

import androidx.media3.common.C;
import androidx.media3.common.audio.BaseAudioProcessor;
import java.nio.ByteBuffer;

/**
 * Aplica un volumen fijo y fundidos. El fundido de entrada (0,4 s) solo va en la primera parte y el de salida (1 s)
 * solo en la última, para que al pasar de un estado al siguiente el sonido continúe sin bajones.
 * En cada borde de tramo se aplica una rampa de 12 ms que evita chasquidos sin que se note.
 */
final class FadeGain extends BaseAudioProcessor {
    private static final double CLICK = 0.012;
    private final float gain;
    private final boolean fadeIn, fadeOut;
    private final long durationUs;
    private final long offsetUs;
    private final long segUs;
    private long frames;

    FadeGain(float gain, boolean fade, long durationUs) { this(gain, fade, fade, durationUs, 0, durationUs); }

    FadeGain(float gain, boolean fade, long durationUs, long offsetUs) { this(gain, fade, fade, durationUs, offsetUs, 0); }

    /** offsetUs: dónde empieza este tramo dentro de la parte; segUs: duración del tramo (0 = sin rampa al final). */
    FadeGain(float gain, boolean fadeIn, boolean fadeOut, long durationUs, long offsetUs, long segUs) {
        this.gain = gain; this.fadeIn = fadeIn; this.fadeOut = fadeOut;
        this.durationUs = durationUs; this.offsetUs = offsetUs; this.segUs = segUs;
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat in) throws UnhandledAudioFormatException {
        if (in.encoding != C.ENCODING_PCM_16BIT && in.encoding != C.ENCODING_PCM_FLOAT) {
            throw new UnhandledAudioFormatException(in);
        }
        return in;
    }

    private float gainAt(long frame) {
        float g = gain;
        double ts = frame / (double) inputAudioFormat.sampleRate, t = ts + offsetUs / 1e6, total = durationUs / 1e6;
        if (fadeIn && t < 0.4) g *= (float) (t / 0.4);
        if (fadeOut && total - t < 1.0) g *= (float) Math.max(0, total - t);
        if (ts < CLICK) g *= (float) (ts / CLICK);
        if (segUs > 0) { double toEnd = segUs / 1e6 - ts; if (toEnd < CLICK) g *= (float) Math.max(0, toEnd / CLICK); }
        return g;
    }

    @Override
    public void queueInput(ByteBuffer input) {
        int bpf = inputAudioFormat.bytesPerFrame;
        int remaining = input.remaining() - (input.remaining() % bpf);
        ByteBuffer out = replaceOutputBuffer(remaining);
        int ch = inputAudioFormat.channelCount;
        boolean f16 = inputAudioFormat.encoding == C.ENCODING_PCM_16BIT;
        int n = remaining / bpf;
        for (int i = 0; i < n; i++) {
            float g = gainAt(frames++);
            for (int c = 0; c < ch; c++) {
                if (f16) out.putShort((short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, input.getShort() * g)));
                else out.putFloat(input.getFloat() * g);
            }
        }
        out.flip();
    }

    @Override
    protected void onFlush(StreamMetadata streamMetadata) {
        frames = 0;
    }

    @Override
    protected void onReset() {
        frames = 0;
    }
}
