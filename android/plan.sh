#!/usr/bin/env bash
set -euo pipefail
test "$(gh api "repos/$GITHUB_REPOSITORY" --jq '"\(.private) \(.default_branch)"')" = 'false main'
test "$(gh api "repos/$GITHUB_REPOSITORY/branches/main" --jq .commit.sha)" = "$GITHUB_SHA"
export JAVA_HOME="$JAVA_HOME_17_X64" BUILD_TOOLS="$ANDROID_HOME/build-tools/36.0.0"
echo "JAVA_HOME=$JAVA_HOME" >> "$GITHUB_ENV"
echo "BUILD_TOOLS=$BUILD_TOOLS" >> "$GITHUB_ENV"
echo "$JAVA_HOME/bin" >> "$GITHUB_PATH"
export PATH="$JAVA_HOME/bin:$PATH"
tag=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
gh release download "$tag" -p "Ledger-${tag#v}.apk" -O "$RUNNER_TEMP/previous.apk"
unset GH_TOKEN
if [[ ! -x "$BUILD_TOOLS/aapt2" ]]; then sdkmanager "build-tools;36.0.0"; fi
python android/weekly.py plan "$RUNNER_TEMP/previous.apk" "$tag" | tee -a "$GITHUB_STEP_SUMMARY"
