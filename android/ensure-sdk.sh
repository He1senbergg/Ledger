#!/usr/bin/env bash
# The Ubuntu runner provides ANDROID_HOME but may omit sdkmanager from PATH.
set -euo pipefail
missing=()
for package in "$@"; do
  case "$package" in
    'platforms;android-35')
      [[ -s "$ANDROID_HOME/platforms/android-35/android.jar" ]] || missing+=("$package")
      ;;
    'build-tools;36.0.0')
      [[ -x "$BUILD_TOOLS/aapt2" && -x "$BUILD_TOOLS/apksigner" && -x "$BUILD_TOOLS/zipalign" ]] || missing+=("$package")
      ;;
    *) echo "Unexpected Android SDK package: $package" >&2; exit 1 ;;
  esac
done
if (( ${#missing[@]} )); then
  manager="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
  if [[ ! -x "$manager" ]]; then
    manager=$(command -v sdkmanager) || { echo "Android command-line tools unavailable" >&2; exit 1; }
  fi
  "$manager" --sdk_root="$ANDROID_HOME" "${missing[@]}"
fi
