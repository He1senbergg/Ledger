#!/usr/bin/env bash
# Pinned to Robolectric 4.14.1 and the API levels in HomeControlsTest.
# Resolve before starting the JVM so a transient mirror error doesn't fail every test.
set -euo pipefail
export LEDGER_ROBOLECTRIC_DIR
LEDGER_ROBOLECTRIC_DIR=$(mktemp -d "$RUNNER_TEMP/ledger-robo.XXXXXXXX")

fetch_sdk() {
  local version=$1 digest=$2 repo jar path
  jar="android-all-instrumented-$version.jar"
  path="org/robolectric/android-all-instrumented/$version/$jar"
  for repo in https://repo.maven.apache.org/maven2 https://maven-central.storage-download.googleapis.com/maven2; do
    if curl --fail --silent --show-error --location --proto '=https' --retry 1 --retry-max-time 60 \
        --connect-timeout 10 --max-time 120 "$repo/$path" -o "$LEDGER_ROBOLECTRIC_DIR/$jar" &&
        echo "$digest  $LEDGER_ROBOLECTRIC_DIR/$jar" | sha256sum --check; then
      return 0
    fi
  done
  echo "No verified copy of $jar" >&2
  return 1
}

fetch_sdk 10-robolectric-5803371-i7 700fb3bb88ff346969b955241b86d2f55d395488bf5df1e8eddfbd003980c78a
fetch_sdk 15-robolectric-12650502-i7 33c2d7cc4186d4605269d5d411fa1818972c5b30a9f70bfbbd3d430b076af52f
android/gradlew -p android "-PledgerVariant=$1" :app:testReleaseUnitTest
