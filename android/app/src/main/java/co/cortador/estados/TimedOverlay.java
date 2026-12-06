package co.cortador.estados;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import androidx.media3.effect.BitmapOverlay;

/** Capa a pantalla completa que cambia con el tiempo (logo, «1/3», subtítulos, mensaje final). */
final class TimedOverlay extends BitmapOverlay {
    private final long[] startUs, endUs;
    private final byte[][] png;
    private final long offsetUs;
    private final Bitmap empty;
    private long firstUs = Long.MIN_VALUE;
    private int current = -2;
    private Bitmap bitmap;

    TimedOverlay(long[] startUs, long[] endUs, byte[][] png, long offsetUs, int w, int h) {
        this.startUs = startUs;
        this.endUs = endUs;
        this.png = png;
        this.offsetUs = offsetUs;
        this.empty = Bitmap.createBitmap(Math.max(2, w), Math.max(2, h), Bitmap.Config.ARGB_8888);
    }

    @Override
    public Bitmap getBitmap(long presentationTimeUs) {
        if (firstUs == Long.MIN_VALUE) firstUs = presentationTimeUs;
        long t = presentationTimeUs - firstUs + offsetUs;
        int idx = -1;
        for (int i = 0; i < startUs.length; i++) if (t >= startUs[i] && t < endUs[i]) { idx = i; break; }
        if (idx < 0 && startUs.length > 0 && t >= endUs[endUs.length - 1]) idx = endUs.length - 1;
        if (idx != current) {
            current = idx;
            bitmap = idx < 0 ? empty : BitmapFactory.decodeByteArray(png[idx], 0, png[idx].length);
            if (bitmap == null) bitmap = empty;
        }
        return bitmap;
    }
}
