#!/usr/bin/env bash
# Signs the Android app for release. Android only installs an update signed with the same key,
# so keep the key file and its password safe, and never add them to this repository.
#
#   scripts/sign-android.sh key               create the key (once)
#   scripts/sign-android.sh sign OUTPUT.apk [INPUT.apk]
set -euo pipefail

KEY="${DISKATLAS_KEY:-$HOME/DiskAtlas signing key/diskatlas.jks}"
ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
STUDIO_JAVA="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
if [ -z "${JAVA_HOME:-}" ] && [ -d "$STUDIO_JAVA" ]; then export JAVA_HOME="$STUDIO_JAVA"; fi
if [ -n "${JAVA_HOME:-}" ]; then PATH="$JAVA_HOME/bin:$PATH"; fi

case "${1:-}" in
  key)
    if [ -e "$KEY" ]; then echo "There is already a key at $KEY"; exit 1; fi
    mkdir -p "$(dirname "$KEY")"
    chmod 700 "$(dirname "$KEY")"
    echo "Choose a password of at least 6 characters. Nothing shows while you type."
    # The name is public in every signed app, so it holds no personal details.
    keytool -genkeypair -keystore "$KEY" -storetype PKCS12 -alias diskatlas \
      -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=DiskAtlas"
    chmod 600 "$KEY"
    echo "Created $KEY"
    echo "Keep a copy of this file and its password somewhere safe. They cannot be replaced."
    ;;
  sign)
    root="$(cd "$(dirname "$0")/.." && pwd)"
    out="${2:?Name the signed file to write}"
    in="${3:-$root/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk}"
    tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
    # apksigner asks for the password itself.
    "$tools/zipalign" -f -P 16 4 "$in" "$out"
    if ! "$tools/apksigner" sign --ks "$KEY" --ks-key-alias diskatlas "$out"; then rm -f "$out"; exit 1; fi
    "$tools/apksigner" verify --print-certs "$out" | grep "SHA-256"
    echo "Signed $out"
    ;;
  *)
    sed -n '2,7p' "$0"
    exit 1
    ;;
esac
