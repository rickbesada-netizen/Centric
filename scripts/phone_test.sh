#!/usr/bin/env bash
# Installs the app on a virtual phone, walks through the demo, and checks that it stays open.
# Small pictures of each screen go in the log, so the result can be looked at later.
set -euo pipefail
APK="$1"; PKG=app.centric.family; mkdir -p shots; pip install -q pillow 2>/dev/null || true
screen() { adb shell rm -f /sdcard/ui.xml; adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml 2>/dev/null | sed "s/&apos;/'/g; s/&#39;/'/g" || true; }
shot() {
  adb exec-out screencap -p > "shots/$1.png"
  python3 - "$1" <<'P' || true
import base64, io, sys
from PIL import Image
b = io.BytesIO(); i = Image.open(f"shots/{sys.argv[1]}.png").convert("RGB"); i.thumbnail((420, 900)); i.save(b, "JPEG", quality=60)
s = base64.b64encode(b.getvalue()).decode()
for k in range(0, len(s), 3000): print(f"PIC {sys.argv[1]} {s[k:k+3000]}")
P
}
fail() { echo "::error::$1"; shot failed; screen | grep -oE '(text|content-desc)="[^"]+"' | head -60 || true; adb logcat -d | grep -E "FATAL|AndroidRuntime: |ReactNativeJS" | tail -40 || true; exit 1; }
wait_for() { for _ in $(seq 25); do if screen | grep -qF "$1"; then return 0; fi; sleep 2; done; fail "Never saw: $1"; }
tap() {
  local line n; line=$(screen | tr '>' '\n' | grep -F "=\"$1\"" | tail -1 || true); [ -n "$line" ] || fail "Nothing to tap: $1"
  n=$(sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' <<<"$line"); read -r a b c d <<<"$n"
  adb shell input tap $(((a + c) / 2)) $(((b + d) / 2))
}
adb install -r "$APK"; adb logcat -c
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
wait_for "Try the demo"; tap "Try the demo"; wait_for "Demo family"; sleep 20; shot map
tap "Messages"; sleep 4; shot messages
tap "Trail"; sleep 10; tap "Day before"; sleep 10; shot trail
tap "You"; wait_for "Home-by timer"; shot you
tap "Map"; sleep 5
# Leave the countdown to run out: this checks that it sends by itself.
tap "SOS"; wait_for "SOS sent"; shot sos
tap "I'm safe now"; wait_for "Demo family"; shot after
adb shell pidof "$PKG" >/dev/null || fail "The app closed by itself"
echo "App opened and every screen worked"
