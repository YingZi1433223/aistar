#!/usr/bin/env python3
"""从 06-设计稿 的两张主图生成 04-安卓/res/mipmap-* 图标资源。

用法：python 05-工具/gen-icons.py

主图（改图标时先改 SVG 源，再重新导出这两张 PNG）：
  06-设计稿/icon-1024.png            -> ic_launcher.png      (48/72/96/144/192)
  06-设计稿/icon-foreground-108.png  -> ic_launcher_fg.png   (108/162/216/324/432)

icon-foreground-108.png 由 icon-foreground-108.svg 用无头 Chrome 渲染：
  chrome --headless=new --disable-gpu --hide-scrollbars \
    --force-device-scale-factor=4 --window-size=108,108 \
    --default-background-color=00000000 \
    --screenshot=<输出.png> file:///<svg 路径>

需要 Pillow。备份旧资源后再运行本脚本。
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "06-设计稿"
RES = ROOT / "04-安卓" / "res"

# 密度 -> (ic_launcher 边长, ic_launcher_fg 边长)
DENSITIES = {
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}


def main():
    launcher = Image.open(DESIGN / "icon-1024.png").convert("RGBA")
    fg = Image.open(DESIGN / "icon-foreground-108.png").convert("RGBA")
    if launcher.size != (1024, 1024):
        raise SystemExit("icon-1024.png 必须是 1024x1024")
    if fg.size != (432, 432):
        raise SystemExit("icon-foreground-108.png 必须是 432x432（108dp x4）")

    for density, (icon_size, fg_size) in DENSITIES.items():
        out = RES / ("mipmap-" + density)
        out.mkdir(parents=True, exist_ok=True)
        launcher.resize((icon_size, icon_size), Image.LANCZOS).save(out / "ic_launcher.png")
        fg.resize((fg_size, fg_size), Image.LANCZOS).save(out / "ic_launcher_fg.png")
        print("mipmap-%-8s ic_launcher %3d  ic_launcher_fg %3d" % (density, icon_size, fg_size))

    print("ICON_GEN_DONE")


if __name__ == "__main__":
    main()
