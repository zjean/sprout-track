# Fork notes (zjean/sprout-track)

Personal fork of [Oak-and-Sprout/sprout-track](https://github.com/Oak-and-Sprout/sprout-track).
Goal: stay as close to upstream as possible, so syncing never conflicts.

## Rules

1. Fork-only changes go in **new files**. Never edit upstream files unless there is no other way.
2. Content fixes (translations, bug fixes, fork cherry-picks) also go **upstream as a PR**. The fork carries them only until upstream merges.
3. Every carried patch gets a row in the ledger below. Remove the row once upstream has it.
4. Sync with **merge**, never rebase or force-push `main`. Release tags must stay valid.
5. Upstream's `docker-image.yml` stays byte-identical and is disabled in this repo (`gh workflow disable docker-image.yml`).

## Flow

- `fork-sync.yml` runs every Monday and **fails** when upstream has a release not yet merged. That failure email is the trigger.
- In Claude Code, run `/sync-upstream`. It merges the release locally, checks migrations, translations and the ledger, builds, and pushes after your OK.
- Release: `gh release create <upstream>-zj.<n>` (e.g. `1.6.8-zj.1`) → `fork-image.yml` builds `ghcr.io/zjean/sprout-track:<tag>` and `:latest`.

## Fork-only files

| File | Purpose |
|---|---|
| `FORK.md` | This file |
| `.github/workflows/fork-image.yml` | Build and push image to GHCR on release |
| `.github/workflows/fork-sync.yml` | Weekly check for new upstream releases |
| `.claude/skills/sync-upstream/SKILL.md` | Claude Code skill that does the merge |

## Carried patches

Commits to upstream files that upstream does not have yet.

| Commit | Files | Why | Upstream PR | Status |
|---|---|---|---|---|
| `2297ddf6` | `src/localization/translations/nl.json` | 4 Dutch strings still in English | [#326](https://github.com/Oak-and-Sprout/sprout-track/pull/326) | carried |
