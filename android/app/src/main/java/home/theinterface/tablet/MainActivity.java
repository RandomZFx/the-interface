package home.theinterface.tablet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.IOException;

/** The wall, full screen; YouTube over it when the wall asks; a plain notice when the server is away. */
public final class MainActivity extends Activity {
    private static final long CHECK_MS = 10_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView wall;
    private LinearLayout away;
    private TextView awayWords;
    private TextView banner;
    private YoutubeLayer youtube;
    private LoopbackHelper helper;
    private volatile String server;
    /** The wall's page did not load; it is tried again until it does. */
    private boolean failed;
    private int missed;
    private boolean checking;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        wall = new WebView(this);
        WebSettings settings = wall.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        // The wall is a fixed 1920x1080 stage: the tablet's font size setting must not reflow it.
        settings.setTextZoom(100);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        wall.setOverScrollMode(View.OVER_SCROLL_NEVER);
        wall.setVerticalScrollBarEnabled(false);
        wall.setHorizontalScrollBarEnabled(false);
        wall.setBackgroundColor(Color.BLACK);
        wall.setWebViewClient(new WallClient());
        root.addView(wall, fill());

        youtube = new YoutubeLayer(this, root, wall);

        banner = words(18);
        banner.setBackgroundColor(Color.rgb(0x7F, 0x1D, 0x1D));
        banner.setPadding(dp(20), dp(8), dp(20), dp(8));
        banner.setText("The server is not answering. What you see may be out of date.");
        banner.setVisibility(View.GONE);
        root.addView(banner, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.CENTER_HORIZONTAL));

        away = new LinearLayout(this);
        away.setOrientation(LinearLayout.VERTICAL);
        away.setGravity(Gravity.CENTER);
        away.setBackgroundColor(Color.rgb(0x14, 0x17, 0x1F));
        away.setClickable(true);
        away.addView(words(34));
        ((TextView) away.getChildAt(0)).setText("Can't reach The Interface");
        awayWords = words(20);
        awayWords.setPadding(dp(40), dp(12), dp(40), dp(24));
        away.addView(awayWords);
        away.addView(button("Try again", v -> reload()));
        away.addView(button("Settings", v -> openSettings()));
        away.setVisibility(View.GONE);
        root.addView(away, fill());

        setContentView(root);
        try {
            helper = new LoopbackHelper(LoopbackHelper.PORT, () -> server, youtube);
        } catch (IOException e) {
            // Something else holds the port. The wall still works; YouTube opens inside it instead.
            Log.w("Interface", "The YouTube helper could not start", e);
        }
        if (Prefs.server(this) == null) openSettings();
    }

    @Override
    protected void onStart() {
        super.onStart();
        youtube.appShowing(true);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (Prefs.keepOn(this)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideBars();
        String saved = Prefs.server(this);
        if (saved != null && !saved.equals(server)) {
            server = saved;
            youtube.close();
            reload();
        }
        main.removeCallbacks(check);
        main.post(check);
    }

    @Override
    protected void onPause() {
        main.removeCallbacks(check);
        super.onPause();
    }

    @Override
    protected void onStop() {
        youtube.appShowing(false);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        if (helper != null) helper.close();
        youtube.close();
        root.removeView(wall);
        wall.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) hideBars();
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        // Also covers a full-screen video, whose view takes its own touches.
        if (event.getAction() == MotionEvent.ACTION_DOWN && youtube.isShown()) youtube.touched();
        return super.dispatchTouchEvent(event);
    }

    @SuppressWarnings("deprecation") // targetSdk 35: still how Back arrives, on every version back to 8.
    @Override
    public void onBackPressed() {
        if (youtube.isShown()) {
            youtube.back();
            return;
        }
        // The wall reads the helper every 2 s; a WebView that blocks it would show here.
        boolean linked = helper != null && helper.heardAt() > 0 && System.nanoTime() / 1_000_000 - helper.heardAt() < 90_000;
        new AlertDialog.Builder(this)
                .setTitle(linked ? "The Interface — YouTube helper connected" : "The Interface — YouTube helper not connected")
                .setItems(new String[]{"Reload", "Settings", "Leave the app"}, (dialog, which) -> {
                    if (which == 0) reload();
                    else if (which == 1) openSettings();
                    else moveTaskToBack(true);
                })
                .setOnDismissListener(dialog -> hideBars())
                .show();
    }

    private void openSettings() {
        startActivity(new Intent(this, SetupActivity.class));
    }

    private void reload() {
        if (server == null) return;
        failed = false;
        missed = 0;
        banner.setVisibility(View.GONE);
        wall.loadUrl(server + "/panel");
    }

    private void showAway(String why) {
        failed = true;
        awayWords.setText(server + " — " + why + "\nTrying again every few seconds.");
        away.setVisibility(View.VISIBLE);
        away.bringToFront();
        banner.setVisibility(View.GONE);
    }

    /** Is the server still there? A failed page is loaded again once it is. */
    private final Runnable check = new Runnable() {
        @Override
        public void run() {
            main.postDelayed(this, CHECK_MS);
            String at = server;
            if (at == null || checking) return;
            checking = true;
            new Thread(() -> {
                boolean found = SetupActivity.answers(at);
                main.post(() -> {
                    checking = false;
                    if (isDestroyed() || !at.equals(server)) return;
                    missed = found ? 0 : missed + 1;
                    if (failed) {
                        if (found) reload();
                    } else if (missed >= 2) {
                        banner.setVisibility(View.VISIBLE);
                        banner.bringToFront();
                    } else if (found) {
                        banner.setVisibility(View.GONE);
                    }
                });
            }).start();
        }
    };

    private final class WallClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // Only the house's own pages open in the wall.
            String url = request.getUrl().toString();
            return request.isForMainFrame() && !(url.equals(server) || url.startsWith(server + "/"));
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showAway(String.valueOf(error.getDescription()));
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame()) showAway("it answered with error " + response.getStatusCode());
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (!failed) away.setVisibility(View.GONE);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            main.post(MainActivity.this::recreate);
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        Window window = getWindow();
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController bars = window.getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsets.Type.systemBars());
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    private TextView words(int size) {
        TextView view = new TextView(this);
        view.setTextSize(size);
        view.setTextColor(Color.WHITE);
        view.setGravity(Gravity.CENTER);
        return view;
    }

    private Button button(String words, View.OnClickListener press) {
        Button button = new Button(this);
        button.setText(words);
        button.setTextSize(20);
        button.setOnClickListener(press);
        button.setLayoutParams(new LinearLayout.LayoutParams(dp(260), dp(72)));
        return button;
    }

    private static FrameLayout.LayoutParams fill() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
