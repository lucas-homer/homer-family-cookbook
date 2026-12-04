#!/usr/bin/env bash
# Drives the cookbook app on Android emulators for agents and E2E tests.
# The Android twin of e2e/sim.sh: same Metro, same flows, same test user.
#
#   e2e/emu.sh setup                # create the two HFC emulators (AVDs) if missing
#   e2e/emu.sh boot [pixel|tablet|all]
#   e2e/emu.sh stop                 # shut down every running emulator
#   e2e/emu.sh build                # local dev build (expo run:android, no EAS) and install on both
#   e2e/emu.sh run [expo run:android args]   # expo run:android with JDK 17 and the SDK set up
#   e2e/emu.sh dev [local|live]     # boot both, start Metro, and open the app on both (one tab)
#   e2e/emu.sh metro [local|live]   # start Metro (default local = http://127.0.0.1:5173)
#   e2e/emu.sh open [pixel|tablet|all]       # open the dev build on the running Metro
#   e2e/emu.sh shot [pixel|tablet] [file.png]
#   e2e/emu.sh links [pixel|tablet|all]      # let https invite/recipe links open the app (no assetlinks fingerprint yet)
#   e2e/emu.sh link [pixel|tablet] <url>     # open a link (https or familycookbook://) on the emulator
#   e2e/emu.sh test [pixel|tablet|all] [flow.yaml ...]   # Maestro, signed in as the test user
#
# Metro takes the first free port from 8091 (other checkouts may hold 8091)
# and remembers it, so open/link/test find it. Override with HFC_METRO_PORT,
# HFC_SITE_PORT for another site port, and HFC_TARGET=live to sign in with the
# live test account.
set -euo pipefail
cd "$(dirname "$0")/.."

# Gradle for Expo SDK 58 needs JDK 17 (the default Homebrew openjdk is too new).
export JAVA_HOME="${HFC_JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"

listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t >/dev/null 2>&1; }
PORT_FILE="${TMPDIR:-/tmp}/hfc-emu-metro-port"
free_port() { local p=8091; while listening "$p"; do p=$((p + 1)); done; echo "$p"; }
if [[ -n "${HFC_METRO_PORT:-}" ]]; then
  PORT="$HFC_METRO_PORT"
elif [[ "${1:-}" == metro || "${1:-}" == dev ]]; then
  PORT=$(free_port)
elif [[ -f "$PORT_FILE" ]] && listening "$(cat "$PORT_FILE")"; then
  PORT=$(cat "$PORT_FILE")
else
  PORT=8091
fi
SITE_PORT="${HFC_SITE_PORT:-5173}"
IMAGE="system-images;android-37.0;google_apis_playstore;arm64-v8a"
APP_ID="com.homerfamilycookbook.app"
EMAIL="claude-e2e@homerfamilycookbook.test"
TARGET="${HFC_TARGET:-local}"

# AVD name, hardware profile, display name, console port (fixes the adb serial).
avd() {
  case "$1" in
    pixel) echo "HFC_Pixel pixel_9 HFC.Pixel 5560" ;;
    tablet) echo "HFC_Pixel_Tablet pixel_tablet HFC.Pixel.Tablet 5562" ;;
    *) echo "unknown device $1" >&2; exit 2 ;;
  esac
}
names() { case "${1:-all}" in all) echo pixel tablet ;; *) echo "$1" ;; esac; }
serial() { set -- $(avd "$1"); echo "emulator-$4"; }

create() {
  set -- $(avd "$1")
  emulator -list-avds | grep -qx "$1" && return
  [[ -d "$ANDROID_HOME/${IMAGE//;//}" ]] || { echo "Missing $IMAGE; run: sdkmanager \"$IMAGE\"" >&2; exit 1; }
  echo no | avdmanager -s create avd -n "$1" -k "$IMAGE" -d "$2" >/dev/null
  local ini="$HOME/.android/avd/$1.avd/config.ini"
  # Real keyboard, a name with spaces in the emulator window, and room for the app.
  {
    echo "avd.ini.displayname=${3//./ }"
    echo "hw.keyboard=yes"
    echo "disk.dataPartition.size=8G"
  } >>"$ini"
  echo "Created $1"
}

boot() {
  local name="$1" s; s=$(serial "$name")
  set -- $(avd "$name")
  if ! adb devices | grep -q "^$s\s"; then
    create "$name"
    nohup emulator -avd "$1" -port "$4" -no-boot-anim -no-snapshot-save >"${TMPDIR:-/tmp}/hfc-$1.log" 2>&1 &
  fi
  adb -s "$s" wait-for-device
  until [[ "$(adb -s "$s" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; do sleep 2; done
  # The emulator reaches Metro and the local site on the Mac's own 127.0.0.1.
  adb -s "$s" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null
  adb -s "$s" reverse "tcp:$SITE_PORT" "tcp:$SITE_PORT" >/dev/null
}

# The __expo_ flags keep the dev menu from opening by itself (at launch, and
# again whenever Android recreates the activity) and hide its floating button.
dev_url() { echo "familycookbook://expo-development-client/?url=$(/usr/bin/python3 -c "import urllib.parse; print(urllib.parse.quote('http://127.0.0.1:$PORT', safe=''))")&__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1"; }

cmd="${1:-}"; shift || true
case "$cmd" in
  setup)
    for n in pixel tablet; do create "$n"; done ;;
  boot)
    for n in $(names "${1:-all}"); do boot "$n"; done ;;
  run)
    exec pnpm expo run:android "$@" ;;
  build)
    for n in pixel tablet; do boot "$n"; done
    CI=1 pnpm expo run:android --device "$(avd pixel | cut -d' ' -f1)" --no-bundler
    APK=android/app/build/outputs/apk/debug/app-debug.apk
    adb -s "$(serial tablet)" install -r "$APK" >/dev/null
    # expo run:android points the emulator at Metro's default :8081, which may be
    # another checkout's Metro. Drop that, so only this script's ports reach the Mac.
    for n in pixel tablet; do adb -s "$(serial "$n")" reverse --remove tcp:8081 2>/dev/null || true; done
    echo "Installed $APK on both emulators" ;;
  stop)
    for s in $(adb devices | awk '/^emulator-/{print $1}'); do adb -s "$s" emu kill >/dev/null; done
    echo "Emulators shut down" ;;
  dev)
    for n in pixel tablet; do boot "$n"; done
    # Open the app on both once Metro answers; Metro stays in the foreground.
    ( until curl -sf "http://127.0.0.1:$PORT/status" >/dev/null; do sleep 1; done
      HFC_METRO_PORT="$PORT" "$0" open all ) &
    HFC_METRO_PORT="$PORT" exec "$0" metro "$@" ;;
  metro)
    echo "$PORT" >"$PORT_FILE"
    echo "Metro on :$PORT"
    for s in $(adb devices | awk '/^emulator-/{print $1}'); do
      adb -s "$s" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null
      adb -s "$s" reverse "tcp:$SITE_PORT" "tcp:$SITE_PORT" >/dev/null
    done
    api="http://127.0.0.1:$SITE_PORT"; [[ "${1:-local}" == live ]] && api=https://homerfamilycookbook.com
    EXPO_PUBLIC_API_URL="$api" exec pnpm expo start --dev-client --port "$PORT" --localhost ;;
  open)
    for n in $(names "${1:-all}"); do
      boot "$n"
      maestro --device "$(serial "$n")" test -e APP_ID="$APP_ID" -e DEV_URL="$(dev_url)" e2e/subflows/open.yaml >/dev/null
    done ;;
  shot)
    n="${1:-pixel}"; out="${2:-/tmp/hfc-$n.png}"; adb -s "$(serial "$n")" exec-out screencap -p >"$out"; echo "$out" ;;
  links)
    for n in $(names "${1:-all}"); do
      adb -s "$(serial "$n")" shell pm set-app-links-user-selection --user cur --package "$APP_ID" true homerfamilycookbook.com
    done ;;
  link)
    adb -s "$(serial "${1:-pixel}")" shell am start -W -a android.intent.action.VIEW -d "'$2'" >/dev/null ;;
  test)
    which="${1:-all}"; shift || true
    flows=("$@"); [[ ${#flows[@]} -gt 0 ]] || flows=(e2e/flows)
    PASSWORD=$(security find-generic-password -s "hfc-e2e-$TARGET" -a "$EMAIL" -w) || { echo "No $TARGET test user; run node scripts/e2e/test-user.mjs create $TARGET from the repo root" >&2; exit 1; }
    for n in $(names "$which"); do
      boot "$n"
      # https invite links open the app only once Android trusts the domain
      # (assetlinks.json has no fingerprint yet), so approve it by hand.
      adb -s "$(serial "$n")" shell pm set-app-links-user-selection --user cur --package "$APP_ID" true homerfamilycookbook.com
      maestro --device "$(serial "$n")" test -e APP_ID="$APP_ID" -e DEV_URL="$(dev_url)" -e E2E_EMAIL="$EMAIL" -e E2E_PASSWORD="$PASSWORD" "${flows[@]}" || rc=1
    done
    exit "${rc:-0}" ;;
  *) sed -n '2,21p' "$0"; exit 2 ;;
esac
