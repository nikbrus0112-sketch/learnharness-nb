#!/usr/bin/env bash
# Merge an upstream commit into the current branch (never rebases).
#
#   scripts/fork/sync.sh <upstream-ref> [report-file]
#
# Prints key=value lines (ready for $GITHUB_OUTPUT):
#   upstream_sha=<sha>
#   incoming=<number of upstream commits not yet in HEAD>
#   result=up-to-date | clean | conflict
# On "clean" HEAD is the new merge commit. On "conflict" the merge is aborted,
# the tree is left untouched, and report-file gets a Markdown list of the
# conflicting files, with the fork's own files (custom-files.txt) flagged.
set -euo pipefail

up_ref="${1:?usage: sync.sh <upstream-ref> [report-file]}"
report="${2:-/dev/null}"
custom_list="$(cd "$(dirname "$0")" && pwd)/custom-files.txt"

up_sha="$(git rev-parse --verify "${up_ref}^{commit}")"
echo "upstream_sha=${up_sha}"

if git merge-base --is-ancestor "$up_sha" HEAD; then
  echo "incoming=0"
  echo "result=up-to-date"
  exit 0
fi
echo "incoming=$(git rev-list --count "HEAD..${up_sha}")"

if git merge --no-edit --no-ff -m "Merge upstream main (${up_sha:0:8}) into fork" "$up_sha" >/dev/null 2>&1; then
  echo "result=clean"
  exit 0
fi

conflicts="$(git diff --name-only --diff-filter=U)"
git merge --abort
{
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    if [ -f "$custom_list" ] && grep -Fxq -- "$f" "$custom_list"; then
      echo "- \`$f\` **(one of the fork's custom files, see CUSTOM.md)**"
    else
      echo "- \`$f\`"
    fi
  done <<< "$conflicts"
} > "$report"
echo "result=conflict"
