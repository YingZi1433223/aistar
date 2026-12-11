# APK 壳 0.3 · 升级完成说明

> 一段话版（可以直接转给下一个人）：
>
> 壳已经从 0.2 升到 0.3，包还是 `com.lan.chat`、还是同一个 `release.jks` 签的，装过 0.2 的机器可以直接覆盖升级。
> 改的是六件事：接上了 `WebChromeClient.onShowFileChooser`（选文件终于会弹系统选择器）、入口换成 `https://<your-server>:80/` 并把自签证书打进包里（`res/raw/aistar.pem` + `res/xml/network_security_config.xml`，明文流量全关）、冷启动不再闪白（自定义 `AppTheme` 把 windowBackground 和 Android 12 启动页底色都设成 `#070a12`，WebView 首次绘制前也涂同色）、返回键按你说的只留 `canGoBack → goBack` 和 `moveTaskToBack`、状态栏/导航栏 `#070a12`、图标换成和网页入场一致的行星、versionCode 3。
> 重新打包：`cd "05-工具" && bash build-apk.sh 0.3`（第二个参数可显式指定 versionCode，例如 `bash build-apk.sh 0.4 4`；不填就从版本名推导，0.4 → 4）。
> **服务器换 IP 时**：必须重签证书（SAN 写死了 IP）→ 换掉 `res/raw/aistar.pem` → 改 `MainActivity` 里的 `BASE` → 重新打包，否则打开就是白屏。
> **每次发布 versionCode 必须 +1**，否则盖不上已装的包。

---

## 一、改了哪些文件

| 文件 | 改动 |
| --- | --- |
| `04-安卓/java/com/lan/chat/MainActivity.java` | 整个替换（https、文件选择器、返回键、状态栏、离线页），并补了三处任务书里没有的修正，见第二节 |
| `04-安卓/AndroidManifest.xml` | `usesCleartextTraffic=false`、挂 `@xml/network_security_config`、图标改 `@mipmap/ic_launcher`、主题改 `@style/AppTheme`；`aistar://` 深链原样保留 |
| `04-安卓/res/raw/aistar.pem` | 新增，服务器上的自签证书（CN=aistar，SAN=IP <your-server>，有效期到 2036-11-19） |
| `04-安卓/res/xml/network_security_config.xml` | 新增，明文全禁 + 只信任系统 CA 与包内证书 |
| `04-安卓/res/values/styles.xml`、`res/values-v31/styles.xml` | 新增，`AppTheme`（深色 windowBackground；v31 再加启动页底色与图标） |
| `04-安卓/res/values/colors.xml` | 新增，`#070a12` |
| `04-安卓/res/mipmap-*dpi/ic_launcher.png`、`ic_launcher_fg.png`、`res/mipmap-anydpi-v26/ic_launcher.xml` | 新图标（旧的 `res/drawable/ic_launcher.xml` 已删） |
| `06-设计稿/icon-1024.svg`、`icon-foreground-108.svg`、`icon-1024.png` | 图标源文件（1024 主图 + 108 自适应前景） |
| `05-工具/build-apk.sh` | `--version-code` 不再写死 1，改为从第二个参数或版本名推导；aapt2 link 的 `-R` 改成位置参数（`-R` 是 overlay 模式，新增 values 资源会报 `does not override an existing resource`） |

产物：`07-分发/AI星球-0.3.apk`（296,372 字节，2026-11-23 构建）。

## 二、任务书之外不得不补的三处

1. **状态栏颜色原本不会生效。** 清单里的 `@android:style/Theme.NoTitleBar` 是 Material 之前的老主题，不带 `FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS`，系统会直接忽略 `setStatusBarColor`，状态栏永远是纯黑 `(0,0,0)`。已在 `onCreate` 里补 `w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)`，实测变成 `#070a12`。
2. **冷启动会闪一下白。** 老主题的 `windowBackground` 是白的，Android 12+ 的系统启动页会拿它当底色，第一帧就是白底 + 图标。已加 `AppTheme` 把 `windowBackground` / `windowSplashScreenBackground` 都设成 `#070a12`，并把 `windowSplashScreenAnimatedIcon` 设成新图标，视觉上从系统启动页直接接网页入场动画。
3. **`onNewIntent` 每次都 `loadUrl` 会污染 WebView 历史。** 从后台点图标切回时也会走这里，历史里多压一条，导致"回到列表页按返回"只是刷新页面、不退到后台。已改成：深链（`aistar://` 或 `http(s)://`）才 `loadUrl`，普通切回用 `reload()` —— 数据照样重新拉 `/api/state`（前端没有轮询，不刷就看不到新消息），但不新增历史，返回键行为正常。

另外：`setWebContentsDebuggingEnabled` 在发布包里设成了 `false`（任务书注释里写的"发布前改 false"）。要在真机上用 `chrome://inspect` 调试，临时改 `true` 再打一个包。

## 三、图标

照网页入场那颗行星做的：深蓝底 `#070a12`、行星渐变 `#8fbaff → #5b8cff → #9a6bff`、光环 −16°，带柔光和压在前面的下半段光环。
- 1024 主图：`06-设计稿/icon-1024.png`（源文件 `icon-1024.svg`，用无头 Chrome 渲染后缩各密度）
- 自适应图标：前景独立一层（`ic_launcher_fg.png`，108×108 视图，内容控制在中间 66% 安全区内），底色走 `@color/ic_launcher_bg`
- 旧的笑脸图标 `res/drawable/ic_launcher.xml` 已删除

## 四、怎么重新打包

```bash
cd "C:/Users/LBH/Documents/deepseek AI/AI星球/05-工具"
bash build-apk.sh 0.3          # 版本名 0.3 → versionCode 3
bash build-apk.sh 0.4 4        # 也可以显式给 versionCode
```

产物在 `04-安卓/out/AI星球-<版本>.apk`，脚本末尾会自动 `apksigner verify` 并打印签名指纹（应为
`2d761767aa87132aa630f7f8711efd1ce182815afc917358261b1b91b7c8320f`）。

**换服务器 IP 时的清单**（漏一条就白屏）：
1. 在服务器上重签证书（SAN 必须是新 IP）→ 覆盖 `04-安卓/res/raw/aistar.pem`
2. 改 `MainActivity.java` 里的 `BASE`（端口必须写 `:80`）
3. `versionCode` +1，重新打包
4. 装到机子上确认能打开（不能靠"关掉证书校验"绕过去）

## 五、真机验收结果

逐条记录和截图在 `08-截图/0.3-验收/验收记录.md`（15 条 + 证据文件名）。
模拟器上 13 条通过；第 5、8 条受限于"adb 打不出中文 / 合成触摸会被系统文字选择吞掉"，需要在真机上用手指补确认。

三条不可接受的失败（白屏、要重新登录、选文件无反应）——本轮全部不成立。

## 六、顺带发现的（不在这份任务书范围内）

1. **@ 选择器在手机上会把聊天页顶回列表页。** 在群聊点 `@` → 选一个人/AI，名字确实插进输入框了，但聊天页会滑回列表。根因在前端 `app.js`：`hideSheet()` 里 `history.back()` 触发的 `popstate` 走到了 `$('#app').classList.remove('chatting')`，把刚打开的聊天页也一起关掉了（桌面端看不出来，因为那一层只是移动端才用的滑动样式）。前端这轮按任务书要求没动，等要改前端时一并处理。
2. **`05-工具/aistar.bat` 是坏的**（指向不存在的 `AIStar-0.1.apk`，且用 http 链接拉起）。已同步更新到 0.3 与 `aistar://open?invite=...`。
3. **背景切换的"立刻变"很不明显**：五个预设本身很接近，页面又被 `.aurora` 渐变盖住，`--bg` 的变化几乎看不出来。设置本身是存住了（重开 App 仍是选中项）。
