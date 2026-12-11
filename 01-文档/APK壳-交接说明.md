# APK 壳 · 交接说明（给接手的 AI / 开发者）

> 任务：**升级已有的安卓壳，从 0.2 到 0.3。** 不是从零做，不要引入 Gradle / Capacitor / React Native。
> 现有的壳只有 1 个 Java 文件 + 1 个 manifest + 1 个图标，用手写流水线（aapt2 + javac + d8 + zipalign + apksigner）打包，产物 12 KB。
> 版本：2026-11-22 · 需求方不是 Android 开发者，所以每一步都写成了可直接执行的形式。

---

## 一、已经存在的东西（不要重造）

| 项 | 值 |
| --- | --- |
| 壳工程目录 | C:/Users/LBH/Documents/deepseek AI/AI星球/04-安卓/ |
| 源码 | java/com/lan/chat/MainActivity.java（2008 字节，唯一一个 Java 文件） |
| 清单 | 04-安卓/AndroidManifest.xml |
| 图标 | 04-安卓/res/drawable/ic_launcher.xml |
| 签名 | 04-安卓/release.jks（口令 aistar2026，alias aistar） |
| 打包脚本 | 05-工具/build-apk.sh（用法：bash build-apk.sh 0.2） |
| 现有产物 | 07-分发/AI星球-0.2.apk（12,765 字节，2026-11-17 构建，已装过机） |
| 包名 | com.lan.chat（**0.2 已经发出去过，不要改包名**，改了就无法覆盖升级） |
| minSdk / targetSdk | 24 / 34 |
| 构建工具链 | JDK 17 在 /c/Users/LBH/tools/android/jdk-17；SDK 在 /c/Users/LBH/tools/android/sdk（build-tools 34.0.0） |

壳的工作方式：一个全屏 WebView，加载 http://<your-server>/ ，所有界面都来自服务端。**前端改了，App 不需要重新打包**（除了下面列的这些原生能力）。

---

## 二、这次要修的六件事（按严重度排序）

### 2.1 【致命】选文件功能是坏的

现在 MainActivity 用的是裸 WebView，**没有设置 WebChromeClient**，所以网页里点「选择文件」（记忆迁移要用）**没有任何反应**。Android 必须由原生侧实现 onShowFileChooser 才会弹系统文件选择器。

### 2.2 【严重】连的是 http，不是 https

现在 BASE 是 http://<your-server>/ ，manifest 里 usesCleartextTraffic="true"，MixedContent 也设成了 ALWAYS_ALLOW。后果：

- 用户粘贴的 API Key（加密后的密文）、登录 token、聊天内容**全部明文过公网**
- navigator.clipboard 在非安全上下文不可用 → 「长按复制」会失败

服务端已经支持 https（同端口分流），用 https://<your-server>:80 即可（**端口必须写 :80**，这台机器只放行了 22 和 80）。但证书是自签名的，Android 7 起 App 默认不信用户装的 CA，所以必须把证书打进包里。

### 2.3 【严重】证书信任要配好（否则改成 https 就是白屏）

三步，缺一不可：

1) 下载证书 http://<your-server>/aistar-cert.pem ，落到 04-安卓/res/raw/aistar.pem
2) 新建 04-安卓/res/xml/network_security_config.xml：

    <?xml version="1.0" encoding="utf-8"?>
    <network-security-config>
        <base-config cleartextTrafficPermitted="false">
            <trust-anchors>
                <certificates src="system"/>
                <certificates src="@raw/aistar"/>
            </trust-anchors>
        </base-config>
    </network-security-config>

3) AndroidManifest.xml 的 application 标签改成：

    <application
        android:label="AI星球"
        android:icon="@drawable/ic_launcher"
        android:usesCleartextTraffic="false"
        android:networkSecurityConfig="@xml/network_security_config"
        android:allowBackup="false"
        android:theme="@android:style/Theme.NoTitleBar">

**绝对不要**为了省事在 WebViewClient 里重写 onReceivedSslError 然后 handler.proceed()，也不要 checkServerTrusted 空实现。那等于把钥匙和 token 送到公网上，比现在的 http 更糟（因为它看起来是安全的）。

**约束**：证书的 SAN 写死了 IP <your-server>。**服务器换 IP，证书失效，必须重签 + 重新打包。** 请把这条写进 README。

### 2.4 【中】冷启动白屏 + 状态栏

现在是 new WebView(this) 直接铺满，冷启动会先闪一下白底，状态栏也是系统默认（浅色底黑字，和深色 App 打架）。两处小改：

- 容器 FrameLayout 设深色底 #070a12（消除白闪）
- onCreate 里设状态栏 / 导航栏颜色 #070a12，并让图标保持浅色

### 2.5 【中】返回键逻辑已经过时

现在的 onBackPressed 用 evaluateJavascript 去读 #app 元素的 chatting class。前端 2026-11-21 之后已经改成 pushState + popstate（openConv 里 pushState，#back 走 history.back()），所以正确写法是：

    if (wv.canGoBack()) { wv.goBack(); return; }
    moveTaskToBack(true);

canGoBack 返回 true 时 goBack 会触发 popstate，前端自己会把聊天页退回列表页、把弹层关掉。原来那段 evaluateJavascript 是重复处理，会偶发「点一次退两层」，删掉。

### 2.6 【小】图标 + 版本号

- 图标：需求方明确说过「图标不好看」。新图风格照网页版入场动画来（深蓝底 #070a12，行星 + 光环，主色 #5b8cff 到 #9a6bff 渐变）。打开 https://<your-server>:80/ 就能看到那个行星（入场 1.5 秒内出现）。做 1024x1024 PNG，自适应图标前景留 66% 安全区。
- 版本号：build-apk.sh 里 --version-code 1 是写死的。这次改成 3（0.3 对应 code 3），**以后每发一次 +1**，否则不能覆盖安装。

---

## 三、MainActivity.java 完整替换版

把 04-安卓/java/com/lan/chat/MainActivity.java 整个换成下面这份（已包含：https、文件选择器、返回键简化、状态栏、调试开关、离线提示）：

    package com.lan.chat;

    import android.app.Activity;
    import android.content.Intent;
    import android.graphics.Color;
    import android.net.Uri;
    import android.os.Build;
    import android.os.Bundle;
    import android.view.Window;
    import android.webkit.ValueCallback;
    import android.webkit.WebChromeClient;
    import android.webkit.WebResourceError;
    import android.webkit.WebResourceRequest;
    import android.webkit.WebSettings;
    import android.webkit.WebView;
    import android.webkit.WebViewClient;
    import android.widget.FrameLayout;

    public class MainActivity extends Activity {
      // 必须带 :80。换服务器 IP 时要同步改这里，并重签证书。
      private static final String BASE = "https://<your-server>:80/";
      private static final int REQ_FILE = 1001;

      private WebView wv;
      private ValueCallback<Uri[]> fileCb;

      @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor("#070a12"));
        w.setNavigationBarColor(Color.parseColor("#070a12"));
        if (Build.VERSION.SDK_INT >= 23) w.getDecorView().setSystemUiVisibility(0);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#070a12"));
        wv = new WebView(this);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);

        if (Build.VERSION.SDK_INT >= 19) WebView.setWebContentsDebuggingEnabled(true); // 发布前改 false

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
        });

        wv.setWebViewClient(new WebViewClient() {
          @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
            if (req != null && req.isForMainFrame()) showOffline();
          }
          @Override public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
            if (failingUrl == null || failingUrl.equals(v.getUrl())) showOffline();
          }
        });

        root.addView(wv, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        wv.loadUrl(startUrl(getIntent()));
      }

      @Override protected void onNewIntent(Intent it) {
        super.onNewIntent(it);
        setIntent(it);
        if (wv != null) wv.loadUrl(startUrl(it));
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

      @Override public void onBackPressed() {
        if (wv != null && wv.canGoBack()) { wv.goBack(); return; }
        moveTaskToBack(true);
      }

      private void showOffline() {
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

若 aapt2 报缺目录，直接新建 res/raw 与 res/xml 即可。

---

## 四、打包

    cd "C:/Users/LBH/Documents/deepseek AI/AI星球/05-工具"
    bash build-apk.sh 0.3

脚本依次跑 aapt2 compile → aapt2 link → javac → d8 → jar uf → zipalign → apksigner sign → verify，产物在 04-安卓/out/AI星球-0.3.apk。

**脚本要改一处**：--version-code 1 改成 --version-code 3。建议顺手改成从第二个参数取。

---

## 五、验收清单（真机，逐条勾）

1. 点图标打开，**不闪白屏**，1.5 秒内看到网页版的行星入场动画
2. 登录页正常显示；手机号 + 任意 6 位 + 邀请码 lan-2026 能进
3. 关掉 App 再打开，**不用重新登录**
4. 一对一发消息，AI 能回（配了 Key 回真话，没配回演示话术）
5. 群聊里发「@AI名字 你是谁」，AI 能回
6. 齿轮 → 设置面板能打开，改名字能保存
7. **点「选择文件」能弹出系统文件选择器**；选一个 .json 后出现「读到 N 段对话 · M 条你的发言」
8. 长按消息 → 「复制这段」→ 提示复制成功（换成 https 之后这一条才会好）
9. 切换外观背景，背景立刻变，重开 App 后保持
10. 聊天页按硬件返回 → 回到列表页（**不退出 App**）
11. 列表页按硬件返回 → App 退到后台（不是崩）
12. 输入框获得焦点、输入法弹出时，输入框不被遮住
13. 飞行模式打开 App → 出现「连不上服务器 / 重试」（不是纯白屏）
14. 状态栏是深色底浅色图标，和 App 一致
15. 图标是新的行星图标（不是原来那个笑脸）

**三条不可接受的失败**：白屏 / 需要重新登录 / 选文件无反应。出现任何一条，包不能发出去。

---

## 六、明确不要做的事

- 不要引入 Gradle、Capacitor、Cordova、React Native、Flutter（现有 12KB 手写流水线够用，换框架等于重开工程）
- 不要改包名 com.lan.chat（0.2 已装过机，改了不能覆盖升级）
- 不要重写网页前端（前端在 03-服务端/public/，由服务端下发，改前端不需要重新打包 APK）
- 不要关闭证书校验（见 2.3）
- 不要把 BASE 改回 http 来「先跑通」
- 不要申请存储权限（选文件走 SAF，不需要）
- 不要从 Telegram / 微信安装包里扒图标和文案（本项目要备案和收费，著作权问题会变成实质障碍）
- 不要上架应用商店（企业主体、软著、APP 备案都还没办）

---

## 七、交接物

1. AI星球-0.3.apk（签好名，能直接装）
2. 改过的三样：MainActivity.java、AndroidManifest.xml、res/（raw/aistar.pem、xml/network_security_config.xml、新图标）
3. README 一段话：怎么重新打包；**服务器换 IP 时必须重签证书并改 BASE 后重新打包**；versionCode 每次 +1
4. 第五节 15 条的实测结果（每条一行记录或截图）

## 八、背景（为什么这些限制存在，避免好心改坏）

- 服务端在腾讯云轻量服务器上，只放行了 22 和 80 两个端口，443 被云防火墙挡着，所以 https 挂在 :80 上，是同端口按首字节分流实现的。
- 没有买域名，所以用自签名证书 + IP。这是有意的：域名一解析就会触发 ICP 备案与公安备案的计时，而现在还没有公司主体（个人主体备案基本过不了社交类站点）。等有了公司再买域名换真证书，这个坑会一起消失。
- 前端是 PWA（有 manifest、有 sw.js），但从 APK 里访问时不需要 Service Worker，不要为了「离线可用」去注册它——消息都在服务端。
