package home.theinterface.tablet;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.net.HttpURLConnection;
import java.net.URL;

/** The first run, and the settings afterwards: where the server is, and two switches. */
public final class SetupActivity extends Activity {
    private EditText address;
    private CheckBox onBoot;
    private CheckBox keepOn;
    private TextView note;
    private Button connect;
    /** The address that did not answer; pressing again saves it anyway. */
    private String unanswered;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(32);
        form.setPadding(pad, pad, pad, pad);

        form.addView(text("The Interface", 30));
        form.addView(text("Where is your server? For example 192.168.1.20 or http://192.168.1.20:7780", 18));
        address = new EditText(this);
        address.setSingleLine();
        address.setHint("Server address");
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        String now = Prefs.server(this);
        if (now != null) address.setText(now);
        address.setOnEditorActionListener((v, action, event) -> {
            if (action == EditorInfo.IME_ACTION_GO) connect();
            return action == EditorInfo.IME_ACTION_GO;
        });
        form.addView(address);
        keepOn = box(form, "Keep the screen on", Prefs.keepOn(this));
        onBoot = box(form, "Open after the tablet restarts", Prefs.onBoot(this));
        onBoot.setOnCheckedChangeListener((v, on) -> {
            if (on && !Settings.canDrawOverlays(this)) askToOpenOnBoot();
        });
        connect = new Button(this);
        connect.setText("Connect");
        connect.setOnClickListener(v -> connect());
        form.addView(connect);
        note = text("Later, the Back button or gesture opens this screen again.", 16);
        form.addView(note);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(form, new ScrollView.LayoutParams(dp(640), ScrollView.LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL));
        scroll.setFitsSystemWindows(true);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (onBoot.isChecked() && !Settings.canDrawOverlays(this)) {
            note.setText("Not allowed yet, so it will not open after a restart. Untick and tick the box to try again.");
        }
    }

    private void askToOpenOnBoot() {
        note.setText("To open after a restart, allow \"Display over other apps\" for The Interface on the next screen, then come back.");
        startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
    }

    private void connect() {
        String origin = ServerAddress.origin(address.getText().toString());
        if (origin == null) {
            note.setText("That is not a server address.");
            return;
        }
        if (origin.equals(unanswered)) {
            save(origin);
            return;
        }
        connect.setEnabled(false);
        note.setText("Looking for " + origin + " …");
        new Thread(() -> {
            boolean found = answers(origin);
            runOnUiThread(() -> {
                connect.setEnabled(true);
                if (isFinishing()) return;
                if (found) {
                    save(origin);
                } else {
                    unanswered = origin;
                    note.setText("Nothing answered at " + origin + ". Check the address and the Wi-Fi, or press Connect again to save it anyway.");
                }
            });
        }).start();
    }

    /** Does a server answer /panel there? */
    static boolean answers(String origin) {
        HttpURLConnection http = null;
        try {
            http = (HttpURLConnection) new URL(origin + "/panel").openConnection();
            http.setConnectTimeout(5000);
            http.setReadTimeout(5000);
            return http.getResponseCode() < 500;
        } catch (Exception e) {
            return false;
        } finally {
            if (http != null) http.disconnect();
        }
    }

    private void save(String origin) {
        Prefs.of(this).edit().putString("server", origin)
                .putBoolean("on_boot", onBoot.isChecked()).putBoolean("keep_on", keepOn.isChecked()).apply();
        finish();
    }

    private TextView text(String words, int size) {
        TextView view = new TextView(this);
        view.setText(words);
        view.setTextSize(size);
        view.setPadding(0, dp(8), 0, dp(8));
        return view;
    }

    private CheckBox box(LinearLayout form, String words, boolean on) {
        CheckBox box = new CheckBox(this);
        box.setText(words);
        box.setTextSize(18);
        box.setMinHeight(dp(56));
        box.setChecked(on);
        form.addView(box);
        return box;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
