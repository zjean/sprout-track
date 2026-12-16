---
name: sync-upstream
description: Merge the latest Oak-and-Sprout/sprout-track release into this fork (zjean/sprout-track) following FORK.md. Use when the weekly "Fork upstream check" workflow failed, or the user says sync upstream, update fork, pull upstream, or /sync-upstream.
---

# Sync upstream

Bring the newest upstream release into `main` with a merge, check it, and push only after the user says OK. Read `FORK.md` first: its rules win over anything here.

## Steps

1. **Prepare.** The working tree must be clean and on `main`. Add the remote if missing: `git remote add upstream https://github.com/Oak-and-Sprout/sprout-track.git`. Then run `git fetch upstream --tags` and `git pull --ff-only origin main`.
2. **Find the target.** `TAG=$(gh release view -R Oak-and-Sprout/sprout-track --json tagName -q .tagName)`. If `git merge-base --is-ancestor $TAG HEAD`, report "up to date" and stop.
3. **Summarize.** List the upstream releases between the last merged tag (`git describe --tags --abbrev=0 --match '[0-9]*' HEAD`, ignoring `-zj.` tags) and `$TAG` with `gh release view`, in 5 to 10 bullets.
4. **Merge.** Run `git merge --no-edit $TAG` on local `main`. Nothing leaves the machine until step 9. If the user later declines, `git reset --hard ORIG_HEAD` undoes it. On conflicts, use the `jump-ai:resolving-merge-conflicts` skill. Never resolve a conflict in an upstream file by blindly taking ours.
5. **Check migrations.** Run `git diff <old>..$TAG --stat -- prisma/`. New SQLite migrations live in `prisma/migrations/`, and Postgres uses `prisma db push`. Flag any migration SQL that is SQLite-only or Postgres-only, and any data migration script in `scripts/` the release notes tell self-hosters to run.
6. **Translations.** Run `node scripts/check-missing-translations.js`. For every empty value in `src/localization/translations/nl.json`, write Dutch. If you add any, add a ledger row in `FORK.md` and offer to open an upstream PR with them.
7. **Ledger.** For each row under "Carried patches" in `FORK.md`, check whether upstream now has it (`git cherry -v upstream/main main`, or the linked PR is merged). If it does, remove the row. If `git cherry` shows a fork-only commit outside the "Fork-only files" table that has no row, stop and ask the user.
8. **Verify.** Run `npm ci && npm test && npm run build`. Report failures with their output; do not push a red build.
9. **Hand back.** Show the summary, migration notes, ledger changes and test result, and ask: push `main`, and cut release `$TAG-zj.1`? Only after a yes: `git push origin main`, then `gh release create $TAG-zj.1 -R zjean/sprout-track --generate-notes`. That triggers `fork-image.yml`. Since the user creates it with their own credentials, the build does fire.
