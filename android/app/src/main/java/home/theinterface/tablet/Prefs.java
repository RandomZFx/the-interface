package home.theinterface.tablet;

import android.content.Context;
import android.content.SharedPreferences;

final class Prefs {
    static SharedPreferences of(Context context) {
        return context.getSharedPreferences("tablet", Context.MODE_PRIVATE);
    }

    /** The server's origin, or null before the first run is done. */
    static String server(Context context) {
        return of(context).getString("server", null);
    }

    static boolean onBoot(Context context) {
        return of(context).getBoolean("on_boot", false);
    }

    static boolean keepOn(Context context) {
        return of(context).getBoolean("keep_on", true);
    }
}
