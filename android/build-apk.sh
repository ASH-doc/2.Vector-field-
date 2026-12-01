#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
if [[ -z "$sdk" ]]; then
    for candidate in "$HOME/Library/Android/sdk" "$HOME/.local/android-sdk"; do
        if [[ -d "$candidate" ]]; then
            sdk="$candidate"
            break
        fi
    done
fi
platform="$sdk/platforms/android-35/android.jar"
build_tools="$sdk/build-tools/35.0.0"
if [[ ! -f "$platform" || ! -x "$build_tools/aapt2" ]]; then
    printf '%s\n' 'Install Android SDK Platform 35 and Build Tools 35.0.0, then set ANDROID_HOME.' >&2
    exit 1
fi

if [[ -n "${JAVA_HOME:-}" ]]; then
    export PATH="$JAVA_HOME/bin:$PATH"
fi

output="${1:-$project/FieldLab.apk}"
signing="${FIELD_LAB_SIGNING_DIRECTORY:-$HOME/.android/field-lab-signing}"
work="$(mktemp -d "${TMPDIR:-/tmp}/field-lab-apk.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{classes,generated,dex}

"$build_tools/aapt2" compile --dir "$project/android/res" -o "$work/resources.zip"
"$build_tools/aapt2" link -I "$platform" \
    --manifest "$project/android/AndroidManifest.xml" \
    --java "$work/generated" -A "$project/dist" \
    -o "$work/unaligned.apk" "$work/resources.zip"

javac -encoding UTF-8 --release 8 -classpath "$platform" -d "$work/classes" \
    "$project"/android/src/com/ashdoc/fieldlab/*.java "$work/generated/com/ashdoc/fieldlab/R.java"
jar cf "$work/classes.jar" -C "$work/classes" .
"$build_tools/d8" --min-api 26 --lib "$platform" --output "$work/dex" "$work/classes.jar"
zip -q -j "$work/unaligned.apk" "$work/dex/classes.dex"
"$build_tools/zipalign" -f 4 "$work/unaligned.apk" "$work/aligned.apk"

# Keep the original signing identity for subsequent updates to an installed APK.
if [[ ! -e "$signing" ]]; then
    umask 077
    openssl rand -hex 32 > "$work/password"
    keytool -genkeypair -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 10000 \
        -alias field-lab -dname 'CN=Field Lab' -keystore "$work/field-lab.p12" \
        -storepass:file "$work/password"
    mkdir -p "$(dirname "$signing")"
    mkdir "$signing"
    install -m 600 "$work/field-lab.p12" "$work/password" "$signing/"
fi

"$build_tools/apksigner" sign --ks "$signing/field-lab.p12" --ks-key-alias field-lab \
    --ks-pass "file:$signing/password" --out "$work/signed.apk" "$work/aligned.apk"
"$build_tools/apksigner" verify "$work/signed.apk"
install -m 644 "$work/signed.apk" "$output"
printf '%s\n' "$output"
