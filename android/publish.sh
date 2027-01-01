#!/usr/bin/env bash
set -euo pipefail
tag="v$VERSION"
check_target() {
  # Only this workflow's manifest-only commit may advance Ledger after verification.
  test "${REVISION%%:*}" = "$GITHUB_SHA"
  env -u GH_TOKEN python android/weekly.py head "$1:${REVISION#*:}"
  test "$(gh api "repos/$GITHUB_REPOSITORY" --jq '.private')" = false
  test "$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)" = "$BASE"
  test "$(gh api "repos/$GITHUB_REPOSITORY/branches/main" --jq .commit.sha)" = "$1"
}
check_target "$GITHUB_SHA"
git add -- android/working/AndroidManifest.xml
if ! git diff --cached --quiet; then
  git config user.name 'github-actions[bot]'
  git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
  git commit -m "Refresh bundled Ledger pages for $tag" -m 'Co-authored-by: Codex <codex@openai.com>'
  git log -1 --format='%H %s%n%b'
  test "$(git log -1 --format=%B | tail -n +2 | grep '^Co-authored-by:')" = 'Co-authored-by: Codex <codex@openai.com>'
  test "$(git diff --name-only "$GITHUB_SHA" HEAD)" = android/working/AndroidManifest.xml
  git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin HEAD:refs/heads/main
fi
head=$(git rev-parse HEAD)
check_target "$head"
printf '\n[构建源码](https://github.com/%s/commit/%s) · SHA-256 `%s`\n' "$GITHUB_REPOSITORY" "$head" "$(cut -d' ' -f1 "$APK.sha256")" >> "$RUNNER_TEMP/notes.md"
gh release create "$tag" --draft --target "$head" --title "Ledger Android $VERSION" \
  --notes-file "$RUNNER_TEMP/notes.md" "$APK" "$APK.sha256"
check_target "$head"
gh release edit "$tag" --draft=false --latest
