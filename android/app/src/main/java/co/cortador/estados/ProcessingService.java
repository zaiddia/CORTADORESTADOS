package co.cortador.estados;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Mantiene la app trabajando con la pantalla apagada mientras procesa videos, con una notificación de progreso. */
public class ProcessingService extends Service {
    static final String CHANNEL = "proceso";
    static final int ID = 4401;
    private PowerManager.WakeLock wake;

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Procesando videos", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            if (nm.getNotificationChannel("listo") == null) {
                nm.createNotificationChannel(new NotificationChannel("listo", "Videos listos", NotificationManager.IMPORTANCE_DEFAULT));
            }
        }
    }

    static Notification build(Context c, String title, String text, int progress, boolean ongoing, String channel) {
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channel) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_notify).setContentTitle(title).setContentText(text).setContentIntent(pi).setOngoing(ongoing).setAutoCancel(!ongoing);
        if (ongoing) b.setProgress(100, Math.max(0, Math.min(100, progress)), progress < 0);
        return b.build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureChannel(this);
        String title = intent != null ? intent.getStringExtra("title") : null;
        String text = intent != null ? intent.getStringExtra("text") : null;
        int progress = intent != null ? intent.getIntExtra("progress", -1) : -1;
        Notification n = build(this, title != null ? title : "Procesando tus estados", text != null ? text : "", progress, true, CHANNEL);
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(ID, n);
        if (wake == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cortador:proceso");
            wake.acquire(3 * 60 * 60 * 1000L);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (wake != null && wake.isHeld()) wake.release();
        wake = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
