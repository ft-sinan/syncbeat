package app.syncbeat.speaker;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * SyncBeat speaker: a thin, offline WebView client for the LAN player.
 *
 * The music library and the sync clock live on the computer running
 * scripts/server.mjs. This app finds that machine with mDNS (or a typed
 * address), then loads the same player every browser gets — so the phone is a
 * speaker and a remote, exactly like SoundSeeder's speaker app.
 */
@SuppressWarnings("deprecation")
public class MainActivity extends Activity {

    private static final String PREFS = "syncbeat";
    private static final String KEY_URL = "server_url";
    private static final int DEFAULT_PORT = 4173;
    private static final String BACKGROUND = "#060708";

    private WebView web;
    private FrameLayout root;
    private LinearLayout setup;
    private EditText address;
    private TextView status;
    private SharedPreferences prefs;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private NsdManager nsd;
    private NsdManager.DiscoveryListener discovery;
    private boolean loaded = false;
    private long lastBack = 0L;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor(BACKGROUND));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(BACKGROUND));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " SyncBeatSpeaker/1.0");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                loaded = true;
                hideSetup();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    loaded = false;
                    showSetup("Could not reach " + request.getUrl().getHost()
                            + ". Check that the computer running SyncBeat is awake and on this network.");
                }
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        String saved = prefs.getString(KEY_URL, null);
        if (saved != null) {
            load(saved);
        } else {
            discover();
        }
    }

    /* ------------------------------------------------------------------ load */

    private void load(String url) {
        loaded = false;
        web.loadUrl(url);
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (!loaded) {
                    showSetup("Still connecting\u2026 make sure this phone is on the same Wi-Fi or hotspot "
                            + "as the computer running SyncBeat.");
                }
            }
        }, 12000);
    }

    /* --------------------------------------------------------------- mDNS */

    private void discover() {
        try {
            nsd = (NsdManager) getSystemService(Context.NSD_SERVICE);
            discovery = new NsdManager.DiscoveryListener() {
                @Override
                public void onDiscoveryStarted(String serviceType) {
                }

                @Override
                public void onServiceFound(NsdServiceInfo service) {
                    if (!service.getServiceType().contains("_syncbeat._tcp")) {
                        return;
                    }
                    try {
                        nsd.resolveService(service, new NsdManager.ResolveListener() {
                            @Override
                            public void onResolveFailed(NsdServiceInfo info, int errorCode) {
                            }

                            @Override
                            public void onServiceResolved(NsdServiceInfo info) {
                                if (info.getHost() == null) {
                                    return;
                                }
                                final String url = "http://" + info.getHost().getHostAddress()
                                        + ":" + info.getPort() + "/";
                                runOnUiThread(new Runnable() {
                                    @Override
                                    public void run() {
                                        if (!loaded) {
                                            save(url);
                                            load(url);
                                        }
                                    }
                                });
                            }
                        });
                    } catch (Throwable ignored) {
                        // resolution is best effort
                    }
                }

                @Override
                public void onServiceLost(NsdServiceInfo service) {
                }

                @Override
                public void onDiscoveryStopped(String serviceType) {
                }

                @Override
                public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                }

                @Override
                public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                }
            };
            nsd.discoverServices("_syncbeat._tcp", NsdManager.PROTOCOL_DNS_SD, discovery);
        } catch (Throwable ignored) {
            // fall through to manual entry
        }

        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (!loaded && prefs.getString(KEY_URL, null) == null) {
                    showSetup("No SyncBeat player found on this network yet. Type the address the "
                            + "computer printed when it started.");
                }
            }
        }, 4000);
    }

    private void stopDiscovery() {
        if (nsd != null && discovery != null) {
            try {
                nsd.stopServiceDiscovery(discovery);
            } catch (Throwable ignored) {
                // already stopped
            }
            discovery = null;
        }
    }

    /* -------------------------------------------------------------- setup */

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    private void showSetup(String message) {
        if (setup == null) {
            buildSetup();
        }
        status.setText(message);
        String saved = prefs.getString(KEY_URL, null);
        if (address.getText().length() == 0 && saved != null) {
            address.setText(saved);
        }
        setup.setVisibility(View.VISIBLE);
        setup.bringToFront();
    }

    private void buildSetup() {
        setup = new LinearLayout(this);
        setup.setOrientation(LinearLayout.VERTICAL);
        setup.setGravity(Gravity.CENTER_VERTICAL);
        setup.setPadding(dp(28), dp(28), dp(28), dp(28));
        setup.setBackgroundColor(Color.parseColor(BACKGROUND));

        TextView title = new TextView(this);
        title.setText("SyncBeat speaker");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        setup.addView(title);

        TextView help = new TextView(this);
        help.setText("Open SyncBeat on the computer that holds your music, then type the address it "
                + "printed on startup. Same Wi-Fi or mobile hotspot, no internet needed.");
        help.setTextColor(Color.parseColor("#9AA5A0"));
        help.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        help.setPadding(0, dp(10), 0, dp(18));
        setup.addView(help);

        address = new EditText(this);
        address.setSingleLine(true);
        address.setHint("http://192.168.1.20:4173/");
        address.setHintTextColor(Color.parseColor("#5D6663"));
        address.setTextColor(Color.WHITE);
        address.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        setup.addView(address, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        Button connect = new Button(this);
        connect.setText("Connect");
        connect.setAllCaps(false);
        connect.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                String url = normalize(address.getText().toString());
                if (url.isEmpty()) {
                    status.setText("Type an address first, for example 192.168.1.20:4173");
                    return;
                }
                address.setText(url);
                save(url);
                hideSetup();
                load(url);
            }
        });
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        buttonParams.topMargin = dp(8);
        setup.addView(connect, buttonParams);

        status = new TextView(this);
        status.setTextColor(Color.parseColor("#C6FF5C"));
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        status.setPadding(0, dp(16), 0, 0);
        setup.addView(status);

        root.addView(setup, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setup.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                // swallow taps so the page underneath does not receive them
            }
        });
    }

    private void hideSetup() {
        if (setup != null) {
            setup.setVisibility(View.GONE);
        }
        stopDiscovery();
    }

    private void save(String url) {
        prefs.edit().putString(KEY_URL, url).apply();
    }

    /** Accepts "192.168.1.20", "192.168.1.20:4173", "http://host/" and friends. */
    private String normalize(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            return "";
        }
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://" + value;
        }
        if (!value.endsWith("/")) {
            value = value + "/";
        }
        int schemeEnd = value.indexOf("://") + 3;
        int slash = value.indexOf('/', schemeEnd);
        String authority = value.substring(schemeEnd, slash);
        if (authority.indexOf(':') < 0) {
            value = value.substring(0, slash) + ":" + DEFAULT_PORT + value.substring(slash);
        }
        return value;
    }

    /* --------------------------------------------------------------- output */

    @Override
    public void onBackPressed() {
        if (setup != null && setup.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBack < 2000) {
            showSetup("Server settings. Current address is above.");
            return;
        }
        lastBack = now;
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        Toast.makeText(this, "Press back again for server settings", Toast.LENGTH_SHORT).show();
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (System.currentTimeMillis() - lastBack >= 2000) {
                    moveTaskToBack(true);
                }
            }
        }, 2100);
    }

    @Override
    protected void onDestroy() {
        stopDiscovery();
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
