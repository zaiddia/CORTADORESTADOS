package co.cortador.estados;

import android.graphics.Matrix;
import androidx.media3.effect.MatrixTransformation;

/** Desplaza el cuadro para que el sujeto quede en el centro antes del recorte vertical. */
final class ReframeMatrix implements MatrixTransformation {
    private final long[] tUs;
    private final float[] center; // centro deseado en coordenadas -1..1
    private final long offsetUs;
    private long firstUs = Long.MIN_VALUE;

    ReframeMatrix(long[] tUs, float[] center, long offsetUs) {
        this.tUs = tUs;
        this.center = center;
        this.offsetUs = offsetUs;
    }

    @Override
    public Matrix getMatrix(long presentationTimeUs) {
        if (firstUs == Long.MIN_VALUE) firstUs = presentationTimeUs;
        long t = presentationTimeUs - firstUs + offsetUs;
        float c = center.length > 0 ? center[0] : 0f;
        for (int i = 0; i < tUs.length; i++) {
            if (t < tUs[i]) {
                if (i == 0) { c = center[0]; break; }
                float k = (float) (t - tUs[i - 1]) / Math.max(1, tUs[i] - tUs[i - 1]);
                c = center[i - 1] + (center[i] - center[i - 1]) * k;
                break;
            }
            c = center[i];
        }
        Matrix m = new Matrix();
        m.setTranslate(-c, 0f);
        return m;
    }
}
