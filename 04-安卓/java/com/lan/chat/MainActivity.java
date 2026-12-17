package com.lan.chat;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

public class MainActivity extends Activity {
  public static volatile boolean visible = false;
  private String pushToken = "";
  private final Handler pump = new Handler(Looper.getMainLooper());
  private final Runnable pumpTask = new Runnable() { @Override public void run() { syncPush(); if (visible) pump.postDelayed(this, 5000); } };
  // 首屏 20 秒还没加载完就切到「连不上服务器」，不让 WebView 一直停在黑屏
  private boolean pageLoaded = false;
  private final Handler watchDog = new Handler(Looper.getMainLooper());
  private final Runnable loadTimeout = new Runnable() {
    @Override public void run() { if (!pageLoaded) showOffline(); }
  };
  // 必须带 :80。<your-server> 要换成真实地址（仓库不放真实 IP），并重签证书。
  private static final String BASE = "https://<your-server>:80/";
  private static final int REQ_FILE = 1001;

  private WebView wv;
  private ValueCallback<Uri[]> fileCb;
  // 网页要摄像头/麦克风时先停下来等系统权限对话框，拿到结果再决定 grant 还是 deny
  private PermissionRequest pendingPerm;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    Window w = getWindow();
    // Theme.NoTitleBar 是 Material 之前的老主题，不带这个 flag 时 setStatusBarColor 会被系统忽略（状态栏永远是黑的）
    w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
    w.setStatusBarColor(Color.parseColor("#070a12"));
    w.setNavigationBarColor(Color.parseColor("#070a12"));
    if (Build.VERSION.SDK_INT >= 23) w.getDecorView().setSystemUiVisibility(0);

    FrameLayout root = new FrameLayout(this);
    root.setBackgroundColor(Color.parseColor("#070a12"));
    wv = new WebView(this);
    wv.setBackgroundColor(Color.parseColor("#070a12")); // 首次绘制前 WebView 的底色，防止黑/白闪一下

    WebSettings s = wv.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    android.webkit.CookieManager.getInstance().setAcceptCookie(true);
    android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setSupportZoom(false);
    s.setBuiltInZoomControls(false);
    s.setMediaPlaybackRequiresUserGesture(false);

    // 发布包关闭远程调试；想在真机上用 chrome://inspect 调试时临时改 true 再打包。
    if (Build.VERSION.SDK_INT >= 19) WebView.setWebContentsDebuggingEnabled(false);

    wv.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
        if (fileCb != null) fileCb.onReceiveValue(null);
        fileCb = cb;
        try {
          startActivityForResult(params.createIntent(), REQ_FILE);
          return true;
        } catch (Exception e) {
          fileCb = null;
          return false;
        }
      }
      // 视频通话用：页面调 getUserMedia 时把权限透传给 WebView
      @Override public void onPermissionRequest(final PermissionRequest request) {
        runOnUiThread(new Runnable() { @Override public void run() {
          boolean wantCam = false, wantMic = false;
          for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantCam = true;
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantMic = true;
          }
          java.util.ArrayList<String> ask = new java.util.ArrayList<String>();
          if (wantCam && checkSelfPermission("android.permission.CAMERA") != PackageManager.PERMISSION_GRANTED) ask.add("android.permission.CAMERA");
          if (wantMic && checkSelfPermission("android.permission.RECORD_AUDIO") != PackageManager.PERMISSION_GRANTED) ask.add("android.permission.RECORD_AUDIO");
          if (ask.isEmpty()) { try { request.grant(request.getResources()); } catch (Exception e) {} return; }
          if (pendingPerm != null) { try { pendingPerm.deny(); } catch (Exception e) {} }
          pendingPerm = request;
          requestPermissions(ask.toArray(new String[0]), 2002);
        } });
      }
    });

    wv.setWebViewClient(new WebViewClient() {
      @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap favicon) {
        pageLoaded = false;
        watchDog.removeCallbacks(loadTimeout);
        watchDog.postDelayed(loadTimeout, 20000);
      }
      @Override public void onPageFinished(WebView v, String url) {
        pageLoaded = true;
        watchDog.removeCallbacks(loadTimeout);
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
        if (req != null && req.isForMainFrame()) showOffline();
      }
      @Override public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
        if (failingUrl == null || failingUrl.equals(v.getUrl())) showOffline();
      }
    });

    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0) {
      requestPermissions(new String[]{ "android.permission.POST_NOTIFICATIONS" }, 2001);
    }

    root.addView(wv, new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);
    // 登录态双保险：页面写 localStorage 之外，还让原生把它存进 SharedPreferences。
    // WebView 的 localStorage 在进程被杀时偶尔没落盘（实测重启后 token 变空），这份拷贝让「一个月内不用重登」真的成立。
    wv.addJavascriptInterface(new AuthBridge(), "AIStarNative");
    wv.loadUrl(startUrl(getIntent()));
  }

  @Override protected void onResume() {
    super.onResume();
    visible = true;
    pump.removeCallbacks(pumpTask);
    pump.post(pumpTask);
  }

  @Override protected void onPause() {
    visible = false;
    pump.removeCallbacks(pumpTask);
    super.onPause();
  }

  private android.content.SharedPreferences authPrefs() {
    return getSharedPreferences("aistar_auth", MODE_PRIVATE);
  }

  // 页面通过 window.AIStarNative.* 调进来；只有这几个方法对外暴露。
  public class AuthBridge {
    @android.webkit.JavascriptInterface public String getToken() { return authPrefs().getString("token", ""); }
    @android.webkit.JavascriptInterface public String getName() { return authPrefs().getString("name", ""); }
    @android.webkit.JavascriptInterface public void saveAuth(String token, String name) {
      authPrefs().edit().putString("token", token == null ? "" : token).putString("name", name == null ? "" : name).apply();
    }
    @android.webkit.JavascriptInterface public void clearAuth() { authPrefs().edit().remove("token").remove("name").apply(); }
  }

  // 把页面里的 token 同步给前台服务：有 token 就确保服务在跑，没 token（退出登录）就停掉
  private void syncPush() {
    if (wv == null) return;
    wv.evaluateJavascript("(function(){try{return localStorage.getItem('aistar_token')||localStorage.getItem('aistar.tok')||''}catch(e){return ''}})()", new ValueCallback<String>() {
      @Override public void onReceiveValue(String v) {
        String tok = v == null ? "" : v.replace("\"", "").trim();
        if (tok.equals("null")) tok = "";
        if (tok.isEmpty()) tok = authPrefs().getString("token", "");
        if (tok.isEmpty()) {
          if (!pushToken.isEmpty()) { stopService(new Intent(MainActivity.this, PushService.class)); pushToken = ""; }
          return;
        }
        if (tok.equals(pushToken)) return;
        pushToken = tok;
        Intent it = new Intent(MainActivity.this, PushService.class);
        it.putExtra("token", tok);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(it); else startService(it);
      }
    });
  }

  @Override protected void onNewIntent(Intent it) {
    super.onNewIntent(it);
    setIntent(it);
    if (wv == null) return;
    Uri u = it == null ? null : it.getData();
    String scheme = (u == null || u.getScheme() == null) ? "" : u.getScheme();
    if (scheme.equals("aistar") || scheme.startsWith("http")) {
      // 深链（aistar:// 一键登录 / 外部 http 链接）才换页面
      wv.loadUrl(startUrl(it));
    } else {
      // 从后台点图标切回：reload 会重新拉一次 /api/state（消息不会停在旧画面），
      // 但不往 WebView 历史里多压一条，列表页按返回仍然直接退到后台。
      wv.reload();
    }
  }

  @Override protected void onActivityResult(int req, int res, Intent data) {
    if (req != REQ_FILE) { super.onActivityResult(req, res, data); return; }
    if (fileCb == null) return;
    Uri[] out = null;
    if (res == RESULT_OK && data != null) {
      if (data.getClipData() != null) {
        int n = data.getClipData().getItemCount();
        out = new Uri[n];
        for (int i = 0; i < n; i++) out[i] = data.getClipData().getItemAt(i).getUri();
      } else if (data.getData() != null) {
        out = new Uri[]{ data.getData() };
      }
    }
    fileCb.onReceiveValue(out);
    fileCb = null;
  }

  @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
    super.onRequestPermissionsResult(code, perms, res);
    if (code != 2002 || pendingPerm == null) return;
    boolean all = true;
    for (int x : res) if (x != PackageManager.PERMISSION_GRANTED) all = false;
    try { if (all) pendingPerm.grant(pendingPerm.getResources()); else pendingPerm.deny(); } catch (Exception e) {}
    pendingPerm = null;
  }

  @Override public void onBackPressed() {
    if (wv != null && wv.canGoBack()) { wv.goBack(); return; }
    moveTaskToBack(true);
  }

  private void showOffline() {
    pageLoaded = true;
    watchDog.removeCallbacks(loadTimeout);
    String html = "<html><body style='background:#070a12;color:#8b98ab;font:15px sans-serif;"
        + "display:flex;align-items:center;justify-content:center;height:100%;margin:0;text-align:center'>"
        + "<div>连不上服务器<br><br><a href='" + BASE + "' style='color:#5b8cff'>重试</a></div></body></html>";
    wv.loadDataWithBaseURL(BASE, html, "text/html", "utf-8", null);
  }

  private String startUrl(Intent it) {
    if (it != null && it.getData() != null) {
      Uri u = it.getData();
      String scheme = u.getScheme() == null ? "" : u.getScheme();
      if (scheme.equals("aistar")) {
        String q = u.getEncodedQuery();
        return (q == null || q.isEmpty()) ? BASE : BASE + "?" + q;
      }
      if (scheme.startsWith("http")) return u.toString();
    }
    return BASE;
  }
}
