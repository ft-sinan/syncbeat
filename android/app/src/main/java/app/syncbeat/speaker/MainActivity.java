package app.syncbeat.speaker;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;

/**
 * SyncBeat on Android, with no computer involved.
 *
 * One phone hosts: it runs {@link SyncServer} (bundled web app + music library +
 * room API) and advertises itself with NSD. Every other phone finds the group by
 * name and loads the same player in its WebView — so the whole product is
 * "open the app, press Host", no IP addresses anywhere.
 */
@SuppressWarnings("deprecation")
public class MainActivity extends Activity {

    private static final int REQUEST_FILES = 1001;
    private static final String BACKGROUND = "#060708";

    private WebView web;
    private FrameLayout root;
    private LinearLayout panel;
    private TextView statusView;
    private Button hostButton;
    private Button lookButton;
    private Button leaveButton;
    private Button backButton;

    private SyncServer server;
    private Nsd nsd;
    private ValueCallback<Uri[]> fileCallback;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private boolean hosting;
    private boolean joined;
    private boolean autoJoin = true;
    private long lastBack;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor(BACKGROUND));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(BACKGROUND));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setUserAgentString(settings.getUserAgentString() + " SyncBeatSpeaker/2.0");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showPanel(hosting
                            ? "The local player stopped answering. Press Host from this phone to restart it."
                            : "Lost contact with the group. Press Look again to find it.");
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("audio/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(intent, "Add music"), REQUEST_FILES);
                    return true;
                } catch (Exception error) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        buildPanel();

        nsd = new Nsd(this);
        nsd.discover(new Nsd.PeerListener() {
            @Override
            public void onPeers(List<Nsd.Peer> peers) {
                if (peers.isEmpty()) {
                    return;
                }
                if (autoJoin && !hosting && !joined) {
                    join(peers.get(0));
                } else if (panel.getVisibility() == View.VISIBLE && !hosting && !joined) {
                    statusView.setText("Found " + peers.get(0).name + ". Tap it below to join.");
                    lookButton.setText("Join " + peers.get(0).name);
                }
            }
        });

        showPanel("Looking for phones running SyncBeat nearby\u2026");
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                autoJoin = false;
                if (!joined && !hosting) {
                    lookAgain();
                }
            }
        }, 2600);
    }

    /* ------------------------------------------------------------------ panel */

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    private void buildPanel() {
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_VERTICAL);
        panel.setPadding(dp(28), dp(28), dp(28), dp(28));
        panel.setBackgroundColor(Color.parseColor(BACKGROUND));
        panel.setClickable(true);

        TextView title = new TextView(this);
        title.setText("SyncBeat");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        panel.addView(title);

        TextView intro = new TextView(this);
        intro.setText("Your music on every phone, tablet or speaker in the room \u2014 in sync. "
                + "One phone hosts, the others find it automatically.");
        intro.setTextColor(Color.parseColor("#9AA5A0"));
        intro.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        intro.setPadding(0, dp(10), 0, dp(22));
        panel.addView(intro);

        hostButton = new Button(this);
        hostButton.setText("Host from this phone");
        hostButton.setAllCaps(false);
        hostButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                host();
            }
        });
        panel.addView(hostButton, buttonParams());

        lookButton = new Button(this);
        lookButton.setText("Look again");
        lookButton.setAllCaps(false);
        lookButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                lookAgain();
            }
        });
        panel.addView(lookButton, buttonParams());

        backButton = new Button(this);
        backButton.setText("Back to the player");
        backButton.setAllCaps(false);
        backButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                hidePanel();
            }
        });
        panel.addView(backButton, buttonParams());

        leaveButton = new Button(this);
        leaveButton.setText("Leave the group");
        leaveButton.setAllCaps(false);
        leaveButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                leave();
            }
        });
        panel.addView(leaveButton, buttonParams());

        statusView = new TextView(this);
        statusView.setTextColor(Color.parseColor("#C6FF5C"));
        statusView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        statusView.setPadding(0, dp(18), 0, 0);
        panel.addView(statusView);

        TextView footnote = new TextView(this);
        footnote.setText("Phones find each other over Wi-Fi or a mobile hotspot. "
                + "No internet, no accounts, no addresses to type.");
        footnote.setTextColor(Color.parseColor("#5D6663"));
        footnote.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        footnote.setPadding(0, dp(14), 0, 0);
        panel.addView(footnote);

        updateButtons();
        root.addView(panel, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private LinearLayout.LayoutParams buttonParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(6);
        return params;
    }

    private void updateButtons() {
        if (hostButton == null) {
            return;
        }
        hostButton.setVisibility(hosting ? View.GONE : View.VISIBLE);
        lookButton.setVisibility(hosting || joined ? View.GONE : View.VISIBLE);
        backButton.setVisibility(hosting || joined ? View.VISIBLE : View.GONE);
        leaveButton.setVisibility(hosting || joined ? View.VISIBLE : View.GONE);
    }

    private void showPanel(String message) {
        if (statusView != null) {
            statusView.setText(message);
        }
        updateButtons();
        panel.setVisibility(View.VISIBLE);
        panel.bringToFront();
    }

    private void hidePanel() {
        panel.setVisibility(View.GONE);
    }

    /* ---------------------------------------------------------------- actions */

    private void host() {
        try {
            if (server == null) {
                server = new SyncServer(this);
            }
            int port = server.start();
            nsd.register("SyncBeat \u00b7 " + Build.MODEL, port);
            hosting = true;
            joined = true;
            autoJoin = false;
            hidePanel();
            web.loadUrl("http://127.0.0.1:" + port + "/");
            Toast.makeText(this, "Hosting this phone\u2019s music", Toast.LENGTH_SHORT).show();
        } catch (Exception error) {
            showPanel("Could not start the player on this phone: " + error.getMessage());
        }
    }

    private void join(Nsd.Peer peer) {
        joined = true;
        autoJoin = false;
        nsd.stopDiscovery();
        hidePanel();
        web.loadUrl("http://" + peer.host + ":" + peer.port + "/");
        Toast.makeText(this, "Joined " + peer.name, Toast.LENGTH_SHORT).show();
    }

    private void lookAgain() {
        List<Nsd.Peer> peers = nsd.peers();
        if (!peers.isEmpty()) {
            join(peers.get(0));
            return;
        }
        statusView.setText("No group found yet. Put both phones on the same Wi-Fi or hotspot, "
                + "or host from this phone.");
        nsd.stopDiscovery();
        nsd.discover(new Nsd.PeerListener() {
            @Override
            public void onPeers(List<Nsd.Peer> found) {
                if (!found.isEmpty() && !hosting && !joined) {
                    join(found.get(0));
                }
            }
        });
    }

    private void leave() {
        if (server != null) {
            server.stop();
        }
        nsd.stopDiscovery();
        nsd.unregister();
        hosting = false;
        joined = false;
        web.loadUrl("about:blank");
        showPanel("Left the group. Host from this phone, or look for another one.");
    }

    /* --------------------------------------------------------------- webview */

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != REQUEST_FILES) {
            super.onActivityResult(request, result, data);
            return;
        }
        if (fileCallback == null) {
            return;
        }

        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                uris = new Uri[count];
                for (int i = 0; i < count; i += 1) {
                    uris[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                uris = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(uris);
        fileCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (panel.getVisibility() == View.VISIBLE) {
            if (hosting || joined) {
                hidePanel();
            } else {
                finish();
            }
            return;
        }

        long now = System.currentTimeMillis();
        if (now - lastBack < 2000) {
            showPanel(hosting ? "Hosting. Other phones join automatically." : "Connected to a group.");
            lastBack = 0;
            return;
        }
        lastBack = now;

        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }

        Toast.makeText(this, "Press back again for SyncBeat settings", Toast.LENGTH_SHORT).show();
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
        if (nsd != null) {
            nsd.release();
        }
        if (server != null && isFinishing()) {
            server.stop();
            server = null;
        }
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
