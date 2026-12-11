#!/bin/bash
# 打包脚本（手写流水线，不用 Gradle）
# 用法：bash build-apk.sh [版本名] [versionCode]
#   例：bash build-apk.sh 0.3        -> versionName 0.3, versionCode 3（由版本名推出）
#       bash build-apk.sh 0.4 4      -> 显式指定 versionCode，必须比上一版大，否则不能覆盖安装
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../04-安卓" && pwd)"
VER="${1:-0.3}"
VCODE="${2:-}"
if [ -z "$VCODE" ]; then
  VCODE="$(printf '%s' "$VER" | tr -cd '0-9')"
  VCODE="${VCODE#0}"
  [ -z "$VCODE" ] && VCODE=1
fi
SDK=/c/Users/LBH/tools/android/sdk
BT=$SDK/build-tools/34.0.0
PLATFORM=$SDK/platforms/android-34/android.jar
JDK=/c/Users/LBH/tools/android/jdk-17
export PATH=$JDK/bin:$PATH
cd "$ROOT"
rm -rf build
mkdir -p build/gen build/classes build/dex out

echo "== aapt2 compile =="
"$BT/aapt2.exe" compile --dir res -o build/res.zip

echo "== 版本：$VER (versionCode $VCODE) =="

echo "== aapt2 link =="
"$BT/aapt2.exe" link -o build/base.apk -I "$PLATFORM" --manifest AndroidManifest.xml build/res.zip --java build/gen --min-sdk-version 24 --target-sdk-version 34 --version-code "$VCODE" --version-name "$VER"

echo "== javac =="
javac -encoding UTF-8 -source 17 -target 17 -classpath "$PLATFORM" -d build/classes $(find build/gen -name '*.java') $(find java -name '*.java') 2>&1 | grep -v "bootstrap class path" | grep -v "^Note:" || true

echo "== d8 =="
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --lib "$PLATFORM" --min-api 24 --output build/dex $(find build/classes -name '*.class')

echo "== package =="
cp build/base.apk build/app.apk
jar uf build/app.apk -C build/dex classes.dex
"$BT/zipalign.exe" -f 4 build/app.apk build/app-aligned.apk

echo "== sign =="
KS="$ROOT/release.jks"
OUT="$ROOT/out/AI星球-$VER.apk"
java -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-pass pass:aistar2026 --key-pass pass:aistar2026 --out "$OUT" build/app-aligned.apk
java -jar "$BT/lib/apksigner.jar" verify --print-certs "$OUT" | head -2
ls -l "$OUT" | awk '{print $5, $9}'
echo "BUILD_DONE -> $OUT"
