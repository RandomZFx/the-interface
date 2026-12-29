package home.theinterface.tablet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * The real youtube.com in a second WebView with a Home button, as the Pi opens it in a second
 * window. It sits over the wall; Home puts it behind the wall, where it stays drawn so a video
 * goes on playing. Everything here but {@link #state} and {@link #ask} runs on the main thread.
 */
final class YoutubeLayer implements LoopbackHelper.Player {
    private static final Pattern VIDEO_ID = Pattern.compile("^[A-Za-z0-9_-]{11}$");
    private static final long IDLE_CLOSE_MS = 15 * 60_000;
    private static final String SITE = "https://m.youtube.com/";

    private static final String VIDEO = "(document.querySelector('#movie_player video')||document.querySelector('video'))";
    private static final String PROBE = "(function(){var v=" + VIDEO + ";"
            + "if(!/(^|\\.)youtube\\.com$/.test(location.hostname)||location.pathname!=='/watch'||!v||!(v.duration>0))return null;"
            + "var ad=!!document.querySelector('.ad-showing');"
            + "var q=function(s){var e=document.querySelector(s);return e?e.textContent.trim():''};"
            + "return {id:new URLSearchParams(location.search).get('v')||'',"
            + "title:q('ytd-watch-metadata #title h1')||q('.slim-video-information-title')||document.title.replace(/^\\(\\d+\\) /,'').replace(/ - YouTube$/,''),"
            + "channel:q('ytd-watch-metadata ytd-channel-name a')||q('.slim-owner-channel-name'),"
            + "playing:!v.paused&&!v.ended,ended:v.ended&&!ad,ad:ad,"
            + "position:ad?0:Math.round(v.currentTime),duration:!ad&&isFinite(v.duration)?Math.round(v.duration):0}})()";

    private final Activity activity;
    private final FrameLayout root;
    private final View wall;
    private final Handler main = new Handler(Looper.getMainLooper());

    private FrameLayout layer;
    private WebView web;
    private Button home;
    private View film;
    private WebChromeClient.CustomViewCallback filmDone;
    private boolean loading;
    private boolean shown;
    private boolean inFront = true;
    private JSONObject now;
    private long activeAt;
    private long touchedAt;
    private volatile String snapshot = "{\"open\":false,\"opening\":false,\"shown\":false,\"now\":null}";

    YoutubeLayer(Activity activity, FrameLayout root, View wall) {
        this.activity = activity;
        this.root = root;
        this.wall = wall;
    }

    @Override
    public String state() {
        return snapshot;
    }

    @Override
    public String ask(String what, String body) {
        String[] problem = {"YouTube did not answer. Try again."};
        CountDownLatch done = new CountDownLatch(1);
        main.post(() -> {
            try {
                if (!activity.isDestroyed()) problem[0] = obey(what, new JSONObject(body.isEmpty() ? "{}" : body));
            } catch (JSONException e) {
                problem[0] = "That was not understood.";
            } finally {
                done.countDown();
            }
        });
        try {
            done.await(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return problem[0];
    }

    private String obey(String what, JSONObject body) {
        if (what.equals("open")) {
            String video = body.optString("video", null);
            if (video != null && !VIDEO_ID.matcher(video).matches()) return "That is not a YouTube video.";
            open(video);
            return "";
        }
        if (what.equals("close")) {
            close();
            return "";
        }
        String act = body.optString("do");
        if (!act.matches("play|pause|next|hide")) return "YouTube has no such button.";
        if (web == null) return "YouTube is not open.";
        switch (act) {
            case "play": run(VIDEO + "?.play()?.catch(()=>{})"); break;
            case "pause": run(VIDEO + "?.pause()"); break;
            case "next": run("document.querySelector('.ytp-next-button,[aria-label=\"Next video\"]')?.click()"); break;
            default:
                run(VIDEO + "?.pause()");
                behind();
        }
        return "";
    }

    private void open(String video) {
        String url = video == null ? null : SITE + "watch?v=" + video;
        if (web == null) {
            build();
            load(url == null ? SITE : url);
        } else if (url != null) {
            load(url);
        }
        activeAt = SystemClock.elapsedRealtime();
        shown = true;
        layer.bringToFront();
        web.requestFocus();
        publish();
    }

    private void load(String url) {
        loading = true;
        now = null;
        web.loadUrl(url);
    }

    boolean isShown() {
        return shown;
    }

    /** The Back button while YouTube is up. */
    void back() {
        if (film != null) leaveFilm();
        else if (web.canGoBack()) web.goBack();
        else goHome();
    }

    private void goHome() {
        if (now != null && !now.optBoolean("ended")) behind();
        else close();
    }

    private void behind() {
        leaveFilm();
        shown = false;
        wall.bringToFront();
        wall.requestFocus();
        publish();
    }

    void close() {
        if (web == null) return;
        main.removeCallbacks(tick);
        leaveFilm();
        root.removeView(layer);
        layer.removeView(web);
        web.destroy();
        web = null;
        layer = null;
        shown = false;
        loading = false;
        now = null;
        wall.requestFocus();
        publish();
    }

    /** The app has left the screen, or come back. */
    void appShowing(boolean showing) {
        inFront = showing;
        if (!showing) run(VIDEO + "?.pause()");
        publish();
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void build() {
        layer = new FrameLayout(activity);
        layer.setBackgroundColor(Color.BLACK);
        web = new WebView(activity);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        web.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_DOWN) touched();
            return false;
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Stay here: links that would jump to another app (intent:, vnd.youtube:) do nothing.
                String scheme = request.getUrl().getScheme();
                return !"https".equals(scheme) && !"http".equals(scheme);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                loading = false;
                publish();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                main.post(() -> activity.recreate());
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (film != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                film = view;
                filmDone = callback;
                film.setBackgroundColor(Color.BLACK);
                layer.addView(film, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                placeHome();
            }

            @Override
            public void onHideCustomView() {
                leaveFilm();
            }
        });
        layer.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        home = new Button(activity);
        home.setText("⌂  Home");
        home.setContentDescription("Home: back to the dashboard");
        home.setAllCaps(false);
        home.setTextSize(22);
        home.setTextColor(Color.WHITE);
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(Color.rgb(0x25, 0x63, 0xEB));
        pill.setCornerRadius(dp(34));
        pill.setStroke(dp(2), Color.argb(90, 255, 255, 255));
        home.setBackground(pill);
        home.setPadding(dp(22), 0, dp(26), 0);
        home.setElevation(dp(12));
        home.setOnClickListener(v -> goHome());
        layer.addView(home);
        placeHome();

        root.addView(layer, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        main.postDelayed(tick, 1000);
    }

    /** Bottom left, higher over a full-screen video so it is clear of the player's own bar. */
    private void placeHome() {
        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(68), Gravity.BOTTOM | Gravity.START);
        at.setMargins(dp(20), 0, 0, dp(film != null ? 96 : 72));
        home.setLayoutParams(at);
        home.setAlpha(1f);
        home.bringToFront();
    }

    private void leaveFilm() {
        if (film == null) return;
        layer.removeView(film);
        film = null;
        WebChromeClient.CustomViewCallback done = filmDone;
        filmDone = null;
        if (done != null) done.onCustomViewHidden();
        placeHome();
    }

    /** A finger on YouTube: it is in use, and the Home button comes back. */
    void touched() {
        touchedAt = activeAt = SystemClock.elapsedRealtime();
        if (home != null) home.setAlpha(1f);
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            WebView asked = web;
            if (asked == null) return;
            asked.evaluateJavascript(PROBE, answer -> {
                if (asked != web) return;
                try {
                    now = answer == null || answer.equals("null") ? null : new JSONObject(answer);
                } catch (JSONException e) {
                    now = null;
                }
                long time = SystemClock.elapsedRealtime();
                boolean playing = now != null && now.optBoolean("playing");
                if (playing) activeAt = time;
                // Over a full-screen video the button fades until the screen is touched.
                home.setAlpha(playing && film != null && time - touchedAt > 4000 ? 0.25f : 1f);
                if (time - activeAt > IDLE_CLOSE_MS) close();
                else publish();
            });
            main.postDelayed(this, 1000);
        }
    };

    private void publish() {
        boolean open = web != null;
        snapshot = "{\"open\":" + open + ",\"opening\":" + (open && loading) + ",\"shown\":" + (open && shown && inFront)
                + ",\"now\":" + (now == null ? "null" : now.toString()) + "}";
    }

    private void run(String script) {
        if (web != null) web.evaluateJavascript(script, null);
    }

    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }
}
