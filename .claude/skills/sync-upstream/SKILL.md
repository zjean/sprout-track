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
4. **Merge.** Run `git merge --no-edit $TAG` on local `main`. Nothing leaves the machine until step 9. If the user later declines, `git reset --hard ORIG_HEAD` undoes it. On conflicts, use the `jump-ai:resolving-merge-conflicts` skill. Never resolve a conflict in an upstream file by blindly taking ours. Exception: if the conflict is in files of a carried PR that upstream has since squash-merged, take upstream's side (`git checkout --theirs`), because the released version wins.
5. **Check migrations.** Run `git diff <old>..$TAG --stat -- prisma/`. New SQLite migrations live in `prisma/migrations/`, and Postgres uses `prisma db push`. Flag any migration SQL that is SQLite-only or Postgres-only, and any data migration script in `scripts/` the release notes tell self-hosters to run.
6. **Translations.** Run `node scripts/fork-check-t-keys.js`; add any key it lists to `en.json` with the English text as value. Then run `node scripts/check-missing-translations.js`, and fill every blank value in **all** language files (CLAUDE.md asks for all of them), matching each file's existing terms and form of address. If you add any, add a ledger row in `FORK.md` and offer to open an upstream PR with them. Cut that branch from upstream's current release-candidate branch and target the PR there (FORK.md rule 6), never `main`.
7. **Ledger.** For each row under "Carried patches" in `FORK.md`, check whether `$TAG` now has it: `git merge-base --is-ancestor <commit> $TAG`, or `gh pr view <n> -R Oak-and-Sprout/sprout-track --json state,mergedAt` shows it merged and the release contains it. If it does, remove the row. If a carried PR is still open but has new commits, offer to re-merge `pull/<n>/head`. If it was closed without merging, ask the user whether to keep or revert it. If `git cherry` shows a fork-only commit outside the "Fork-only files" table that has no row, stop and ask the user.
8. **Verify.** Run `npm ci && npm run prisma:generate && npm run prisma:generate:log && npm test && npm run build`. Report failures with their output; do not push a red build.
9. **Hand back.** Show the summary, migration notes, ledger changes and test result, and ask: push `main`, and cut release `$TAG-zj.1`? Only after a yes: `git push origin main`, then `gh release create $TAG-zj.1 -R zjean/sprout-track --generate-notes`. That triggers `fork-image.yml`. Since the user creates it with their own credentials, the build does fire.
