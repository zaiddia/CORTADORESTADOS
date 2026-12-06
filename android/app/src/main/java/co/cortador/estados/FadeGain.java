package co.cortador.estados;

import androidx.media3.common.C;
import androidx.media3.common.audio.BaseAudioProcessor;
import java.nio.ByteBuffer;

/** Aplica un volumen fijo y, opcionalmente, fundido de entrada (0,4 s) y de salida (1 s). */
final class FadeGain extends BaseAudioProcessor {
    private final float gain;
    private final boolean fade;
    private final long durationUs;
    private final long offsetUs;
    private long frames;

    FadeGain(float gain, boolean fade, long durationUs) {
        this(gain, fade, durationUs, 0);
    }

    /** offsetUs: dónde empieza este tramo dentro de la parte (para fundidos que abarcan varios tramos). */
    FadeGain(float gain, boolean fade, long durationUs, long offsetUs) {
        this.gain = gain;
        this.fade = fade;
        this.durationUs = durationUs;
        this.offsetUs = offsetUs;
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
        if (!fade) return g;
        double t = frame / (double) inputAudioFormat.sampleRate + offsetUs / 1e6;
        double total = durationUs / 1e6;
        if (t < 0.4) g *= (float) (t / 0.4);
        double toEnd = total - t;
        if (toEnd < 1.0) g *= (float) Math.max(0, toEnd);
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
