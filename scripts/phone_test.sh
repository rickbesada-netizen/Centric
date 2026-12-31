#!/usr/bin/env bash
# Installs the app on a virtual phone, opens the demo, and checks that it stays open.
set -euo pipefail
APK="$1"; PKG=app.centric.family; mkdir -p shots
adb install -r "$APK"; adb logcat -c
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
screen() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml 2>/dev/null || true; }
wait_for() { for _ in $(seq 40); do if screen | grep -q "$1"; then return 0; fi; sleep 3; done; echo "::error::Never saw: $1"; adb exec-out screencap -p > shots/failed.png; adb logcat -d -t 400 | grep -E "AndroidRuntime|ReactNative|FATAL" || true; exit 1; }
tap() { local b; b=$(screen | tr '>' '\n' | grep "$1" | head -1 | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/'); set -- $b; adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); }
wait_for "Try the demo"; adb exec-out screencap -p > shots/1.png
tap 'content-desc="Try the demo"'; wait_for "Demo family"; sleep 20; adb exec-out screencap -p > shots/2-map.png
tap 'content-desc="SOS"'; wait_for "Sending an SOS"; tap 'content-desc="Cancel"'; sleep 2
adb shell pidof "$PKG" >/dev/null || { echo "::error::The app closed by itself"; exit 1; }
echo "App opened and the demo worked"
