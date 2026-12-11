# AI星球 · 0.4（图标加「AI」）

一句话：只换了图标，代码零改动。

---

## 版本信息

| 项 | 值 |
| --- | --- |
| versionName | `0.4` |
| versionCode | `4` |
| 包名 | `com.lan.chat`（未变） |
| 签名 | `04-安卓/release.jks`，SHA-256 `2d:76:17:67…c8:32:0f`（与 0.2 / 0.3 同一把） |
| 大小 | 325,043 字节（0.3 是 296,372，多出来的是图标 PNG 变大） |
| 安装 | 可直接覆盖 0.3 / 0.2，不用卸载 |

分发包：`07-分发/AI星球-0.4.apk`，md5 `3985223dc0ffc122e54e7db539abb363`，与 `04-安卓/out/` 产物一致。

---

## 改了什么

星球正中间加了白色「AI」：

- 字是做出来的路径，不是 `<text>`，不依赖系统里有没有某个字体，换机器渲染不会跑版。
- A = 梯形外形挖三角孔 + 横杠；I = 同宽竖条。字高 179、宽 228（1024 画布），占球直径约 49%，包围盒中心 (512, 508)，左右留白 118 / 119。
- 填充是白 → `#e4eeff` 的单条竖向渐变（整组共用 `userSpaceOnUse` 坐标系），外加一层很轻的深蓝投影（dy 8 / 模糊 18 / 42%）。
- 字底离穿过球面的光环 50px 以上，不打架；48 / 96 / 192px 三档都试过，最小档仍能认出两个字母。

两套源文件：

| 文件 | 用途 |
| --- | --- |
| `06-设计稿/icon-1024.svg` | 主图标（圆角底 + 星球 + 光环 + 字标），导出 `icon-1024.png` |
| `06-设计稿/icon-foreground-108.svg` | 自适应图标前景层，按 18/232 同比例带字标，导出 `icon-foreground-108.png`（432×432） |

原版留底在 `06-设计稿/备份/icon-1024-无字.{svg,png}`，前后对比图 `06-设计稿/icon-对比-加字前后.png`。

---

## 图标资源怎么生成

`res/mipmap-*` 那 10 张 PNG 不是手放的，跑脚本生成：

```bash
python 05-工具/gen-icons.py
```

脚本从两张主图按 5 档密度缩放：

| 密度 | ic_launcher.png | ic_launcher_fg.png |
| --- | --- | --- |
| mdpi | 48 | 108 |
| hdpi | 72 | 162 |
| xhdpi | 96 | 216 |
| xxhdpi | 144 | 324 |
| xxxhdpi | 192 | 432 |

`icon-foreground-108.png` 本身由 SVG 用无头 Chrome 渲染（这台机器没有 inkscape / rsvg / imagemagick）：

```bash
chrome --headless=new --disable-gpu --hide-scrollbars \
  --force-device-scale-factor=4 --window-size=108,108 \
  --default-background-color=00000000 \
  --screenshot=06-设计稿/icon-foreground-108.png \
  "file:///<绝对路径>/06-设计稿/icon-foreground-108.svg"
```

以后改图标：改 SVG 源 → 重导两张主图 → 跑 `gen-icons.py` → `bash 05-工具/build-apk.sh <版本> <versionCode>`。

旧资源（0.3 那套无字图标）备份在 `04-安卓/图标备份-0.3/`。

---

## 验证结果

| 项 | 结果 |
| --- | --- |
| versionName / versionCode | `0.4` / `4` ✓ |
| 签名指纹与 0.3 一致（可覆盖安装） | `2d761767…c8320f` ✓ |
| APK 内图标 PNG | 10 张，解包后 192 / 432 / 48 三档目视均有「AI」✓ |
| 自适应前景层 | 透明底，只含星球 + 光环 + 字标，未带入深色方块 ✓ |
| 分发包与构建产物 md5 | 一致 `3985223d…` ✓ |
| 代码改动 | 无（`java/`、`AndroidManifest.xml`、`res/xml`、`res/values` 均未动） |

---

## 回滚

- 只回图标：`cp -r 04-安卓/图标备份-0.3/mipmap-* 04-安卓/res/`，再重新打包。
- 退回旧版：直接发 `07-分发/AI星球-0.3.apk`（versionCode 3），但已装 0.4 的机器需要先卸载才能降到 0.3。
