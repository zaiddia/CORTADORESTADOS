package co.cortador.estados;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** Widget de la pantalla de inicio con accesos a Cortar, Descargar y Estados. */
public class ShortcutsWidget extends AppWidgetProvider {
    private static PendingIntent open(Context c, String action, int code) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("cortador://" + action), c, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_shortcuts);
            v.setOnClickPendingIntent(R.id.w_cut, open(c, "cut", 1));
            v.setOnClickPendingIntent(R.id.w_dl, open(c, "download", 2));
            v.setOnClickPendingIntent(R.id.w_st, open(c, "statuses", 3));
            m.updateAppWidget(id, v);
        }
    }
}
