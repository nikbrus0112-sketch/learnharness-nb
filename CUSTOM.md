# Fork customizations

This fork (`nikbrus0112-sketch/learnharness-nb`) tracks
[`amosblomqvist/learnharness`](https://github.com/amosblomqvist/learnharness) `main`
and adds the changes below. The **Upstream sync** workflow
(`.github/workflows/upstream-sync.yml`) merges upstream into `main` every day at
06:00 UTC. It never rebases, so these commits stay as they are. If a merge
conflicts or the tests fail, `main` is left alone and a pull request labelled
`upstream-sync` explains what needs attention.

Keep `scripts/fork/custom-files.txt` in step with this table: it lists every
file the fork changes, and the sync PR uses it to flag conflicts in our files.

| Change | Commit | Files touched | Guarded by |
|---|---|---|---|
| 3D knowledge-graph view with a 2D/3D toggle | `e55da31` (#1) | `components/graph-canvas-3d.ts`, `components/graph-view.tsx`, `src/core/layout-3d.ts`, `src/core/layout.ts`, `src/core/graph-deletion.ts`, `src/core/contracts/graph.ts`, `src/core/index.ts`, `src/core/ports.ts`, `src/server/commit-positions-3d.ts`, `src/server/index.ts`, `src/store/graph.ts`, `app/api/graph/positions-3d/route.ts`, `config.ts`, `package.json`, `package-lock.json` | `tests/graph-canvas-3d.test.ts`, `tests/layout-3d.test.ts`, `tests/positions-3d.test.ts`, `tests/render-graph-chrome.test.tsx` |
| New teach sessions get their own cluster in the graph (2D + 3D), plus a "Re-arrange layout" button | this PR | `src/core/layout.ts`, `src/core/layout-3d.ts`, `src/core/layout-settle.ts`, `src/server/commit-positions.ts`, `app/api/graph/positions/relayout/route.ts`, `components/graph-view.tsx` | `tests/session-cluster-placement.test.ts` |
| Claude Code CLI keeps thinking signatures, so the narration guard works | `ad2664f` (#3) | `src/agent/claude-code/cli-events.ts`, `src/agent/claude-code/stream.ts`, `docs/claude-code.md` | `tests/claude-code-thinking-signature.test.ts` |
| "Check for Updates…" rebuilds from this fork (self-built app only) | this PR | `electron/fork-update.cjs`, `electron/main.cjs` (6 lines), `scripts/fork/update-local.sh` | manual (Phase 5.3) |
| Color 3D graph nodes by top-level folder (palette toggle + legend, 3D only) | this PR | `src/core/folder-colors.ts`, `src/core/index.ts` (1 line), `components/graph-canvas-3d.ts`, `components/graph-view.tsx` | `tests/folder-colors.test.ts` |
| Theme follows the system's light/dark setting (Ivory / Default), with a "Match system" switch | this PR | `src/core/themes.ts`, `src/core/settings.ts`, `src/core/settings-resolution.ts`, `src/server/settings-body.ts`, `src/server/theme-boot.ts`, `src/server/index.ts` (1 line), `app/layout.tsx`, `components/settings/appearance.tsx`, `components/settings/appearance-section.tsx`, `components/settings/theme-cards.tsx`, `components/sidebar.tsx` (1 line), `electron/appearance-chrome.cjs`, `electron/main.cjs`, `electron/preload.cjs`, `docs/themes.md` | `tests/match-system-theme.test.tsx` |
| Upstream auto-sync tooling | `57df4fb` (#2) and later | `.github/workflows/upstream-sync.yml`, `scripts/fork/*`, `CUSTOM.md` | the workflow's own runs |

## Workflows turned off in this fork

`Desktop release`, `Discord public progress` and `Notify website of public
desktop release` are upstream's own automation and need Amos's secrets. They are
disabled in the Actions settings, not deleted, so the files stay identical to
upstream and never conflict.

## How Nik runs the app

A self-built desktop app in `/Applications/LearnHarness.app`, built from a
checkout at `~/Projects/learnharness-nb`. It has no link to upstream's release
feed, so upstream releases never replace it. To pick up synced changes, run:

```sh
scripts/fork/update-local.sh
```

It pulls `main`, rebuilds, and swaps the new app into `/Applications`, keeping the
previous one in `~/.learnharness-backup/`. It also writes
`~/Library/Application Support/LearnHarness/fork-update.json`, after which the
app's own **LearnHarness → Check for Updates…** (and Settings → Check for
updates) does the same thing from inside the app: it checks both the fork's
`main` and Amos's upstream `main`, shows what's new, and on "Update and
Restart" rebuilds in the background, then restarts. Log:
`~/Library/Logs/LearnHarness/fork-update.log`.

Upstream changes the daily sync hasn't merged yet are merged locally, on a
branch `fork-local-build` that is recreated from `main` on every update (so
`main` always matches GitHub). If they conflict with the fork's changes, the
dialog lists the files and the update builds without them; they arrive once
the "Upstream sync" PR on GitHub is resolved. `update-local.sh --fork-only`
skips the local upstream merge.
