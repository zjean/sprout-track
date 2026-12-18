# Fork notes (zjean/sprout-track)

Personal fork of [Oak-and-Sprout/sprout-track](https://github.com/Oak-and-Sprout/sprout-track).
Goal: stay as close to upstream as possible, so syncing never conflicts.

## Rules

1. Fork-only changes go in **new files**. Never edit upstream files unless there is no other way.
2. Content fixes (translations, bug fixes, fork cherry-picks) also go **upstream as a PR**. The fork carries them only until upstream merges.
3. Every carried patch gets a row in the ledger below. Remove the row once upstream has it.
4. Sync with **merge**, never rebase or force-push `main`. Release tags must stay valid.
5. Upstream's `docker-image.yml` stays byte-identical and is disabled in this repo (`gh workflow disable docker-image.yml`).
6. Upstream takes contributions on its current **release-candidate branch** (e.g. `oct-2026-rc2`), not `main`. Branch from it and open upstream PRs against it. Find it with `gh api repos/Oak-and-Sprout/sprout-track/branches -q '.[].name' | grep -- '-rc'`.
7. Open upstream PRs from other forks can be carried before upstream merges them: `git fetch upstream pull/<n>/head:pr-<n>` and merge. One ledger row per PR.

## Flow

- `fork-sync.yml` runs every Monday and **fails** when upstream has a release not yet merged. That failure email is the trigger.
- In Claude Code, run `/sync-upstream`. It merges the release locally, checks migrations, translations and the ledger, builds, and pushes after your OK.
- Release: `gh release create <upstream>-zj.<n>` (e.g. `1.6.8-zj.1`) → `fork-image.yml` builds `ghcr.io/zjean/sprout-track:<upstream>` (e.g. `:1.6.8`, moves with each `-zj.<n>`) and `:latest`.

## Fork-only files

| File | Purpose |
|---|---|
| `FORK.md` | This file |
| `.github/workflows/fork-image.yml` | Build and push image to GHCR on release |
| `.github/workflows/fork-sync.yml` | Weekly check for new upstream releases |
| `.claude/skills/sync-upstream/SKILL.md` | Claude Code skill that does the merge |
| `scripts/fork-check-t-keys.js` | Lists `t('...')` keys used in code but missing from `en.json` |
| `app/api/device-keys/route.ts` | Any caretaker mints a read+write API key for their device widget |

## One-way doors

- **Hashed PINs** (Simkimdm security merge): every PIN is re-hashed (`pbkdf2$...`) on its next login. The upstream image compares plaintext, so rolling back to it locks those users out. Back up `/db` before an upgrade, and restore that backup to roll back.
- **ENC_SALT**: values encrypted after the upgrade (admin password, email secrets) can't be decrypted by the upstream image.

## Carried patches

Commits to upstream files that upstream does not have yet.

| Commit | Files | Why | Upstream PR | Status |
|---|---|---|---|---|
| `2297ddf6` | `src/localization/translations/nl.json` | 4 Dutch strings still in English | [#326](https://github.com/Oak-and-Sprout/sprout-track/pull/326) | carried |
| `40b6a726` | see PR | fix(deploy): install dependencies with npm ci in setup.sh and update.sh | [#318](https://github.com/Oak-and-Sprout/sprout-track/pull/318) | carried |
| `c8e81780` | see PR | feat(deploy): optional retention for backup.sh's project backups | [#319](https://github.com/Oak-and-Sprout/sprout-track/pull/319) | carried |
| `4ed89135` | see PR | fix(notifications): stop logging every idle cron run | [#320](https://github.com/Oak-and-Sprout/sprout-track/pull/320) | carried |
| `3ef7d10f` | see PR | fix(auth): don't log expired access tokens as errors | [#321](https://github.com/Oak-and-Sprout/sprout-track/pull/321) | carried |
| `c92dcda2` | see PR | feat(notifications): add a pump timer notification | [#322](https://github.com/Oak-and-Sprout/sprout-track/pull/322) | carried |
| `e94fadaf` | see PR | feat(baby): add a per-baby Toddler Mode that hides infant tiles | [#323](https://github.com/Oak-and-Sprout/sprout-track/pull/323) | carried |
| `97b4aaa1` | see PR | feat(potty): add a potty log for potty training and EC | [#324](https://github.com/Oak-and-Sprout/sprout-track/pull/324) | carried |
| `b08291f8` | see PR | feat(feeds): link a bottle top-up to its nursing session | [#325](https://github.com/Oak-and-Sprout/sprout-track/pull/325) | carried |
| `c71cd8c3` | see PR | feat(hooks): potty log in the webhook API (stacked on #324) | [#327](https://github.com/Oak-and-Sprout/sprout-track/pull/327) | carried |
| `06a4cfd5` | see branch | Unreleased upstream `oct-2026-rc2` (week-start setting), base of the PRs above | in `oct-2026-rc2` | carried |
| `913cd023` (merge) | Dockerfile, docker-startup.sh, app/api/auth + utils, prisma (2 migrations), st-guardian | Simkimdm image size (#282), rootless (#175) and security hardening, reviewed and fixed. Not upstreamed. | none yet | carried |
| `5f9e36ca` | `src/localization/translations/*.json` | 45 strings used in code but missing from en.json, all 13 languages | none yet | carried |
| `9e7674b5` | `package-lock.json` | npm audit fix: 2 critical + 9 high in production deps | none (upstream lockfile) | carried, drop on conflict and re-run `npm audit fix` |
| `8d8a89bc` | `package.json`, `package-lock.json` | nodemailer 9→10 (high, 12 advisories), eslint 10.17, @shadcn/ui removed (unused, vulnerable zod). `--force` no longer needed after the lint commit below | none yet | carried, on conflict re-apply the three package.json changes |
| `455da0b0` | `eslint.config.mjs`, `package.json`, `package-lock.json` | lint on the Next 16 baseline (`eslint-config-next` core-web-vitals + typescript); `typescript` aliased to `@typescript/typescript6` (TS 6 API for typescript-eslint and `next build`), `@typescript/native` = TS 7 for `tsc` | none yet | carried, drop the aliases once typescript-eslint supports TS 7.1 |
| `9602d9ce` | app/home/page.tsx, ActivityTileGroup, eslint --fix across ~20 files, eslint.config.mjs | rules-of-hooks fixes (`home` → `Home`, ActivityTileGroup early return below hooks), lint passes with pre-existing debt as warnings | none yet | carried, on conflict take upstream and re-run `npx eslint . --fix --report-unused-disable-directives-severity off` |
| `d8c1318f`, `e66fd0ad`, native-sso | app/api/auth/route.ts, app/api/caretaker/route.ts, LoginSecurity, CaretakerForm, FamilyPeopleTab, prisma (1 migration), translations, `package.json` (`jose`), app mode on the oidc start/callback/exchange routes (native shell, `sprouttrack://sso`) + new files | OIDC single sign-on for caretakers ([#150](https://github.com/Oak-and-Sprout/sprout-track/issues/150)), off unless `OIDC_ISSUER` is set. See `documentation/Admin-Documentation/oidc-sso.md` | none yet | carried |
| `a8a6d59a` | `app/api/hooks/v1/dose-min-time.ts`, hooks status route, ActiveDosesTab, webhook-api.md | `nextDoses` (next allowed dose per medicine) on the hooks status endpoint ([#298](https://github.com/Oak-and-Sprout/sprout-track/issues/298)) | [#328](https://github.com/Oak-and-Sprout/sprout-track/pull/328) | carried |
| `0f123084` | TimelineV2, log-entry page, NurseryModeContainer, useSleepActions, useFeedActions + new `useLiveRefresh` | live refresh while visible, so hooks-API writes show up without reload ([#297](https://github.com/Oak-and-Sprout/sprout-track/issues/297)) | [#329](https://github.com/Oak-and-Sprout/sprout-track/pull/329) | carried |
| `eaf874b6` | ActiveFeedBanner + new `KeepScreenAwake`, `breastfeedWakeLock` | keep the screen awake while a breastfeeding timer runs ([#311](https://github.com/Oak-and-Sprout/sprout-track/issues/311)); browser only, the native shell ignores it outside nursery mode | none yet | carried |
| `f8c4e545` | FeedForm, PumpForm, GiveMedicineForm + new `lastEntryPrefill` | prefill new bottle, pump and medicine entries from the last one ([#294](https://github.com/Oak-and-Sprout/sprout-track/issues/294)) | none yet | carried |
| `7154c1a4`, `f6d66353` | FeedingStatsSection, ui/calendar, translations + new `bottleMilkSplit` | bottled breast milk vs formula totals in Reports, single-day range ([#302](https://github.com/Oak-and-Sprout/sprout-track/issues/302) parts 1–2; custom day start not done) | none yet | carried |
| `50fb5a8b` | feed-log route, types, FeedForm, BottleFeedForm, Timeline, translations, prisma (1 migration) + new `formulaBrand` | formula brand on bottle feeds with suggestions ([#300](https://github.com/Oak-and-Sprout/sprout-track/issues/300)) | none yet | carried |
| `ce71bba1` | Reports StatsTab, FeedingChartModal, monthly report route, `feedStatsUtils` | count food logs as solids in Reports and the monthly report ([#295](https://github.com/Oak-and-Sprout/sprout-track/issues/295)) | [#330](https://github.com/Oak-and-Sprout/sprout-track/pull/330) | carried |
| `35601ab7` | FullLogFilter, translations | 6 months and 1 year quick ranges on the full log page | none (fork only) | carried |
| `605477b4` | BabyQuickInfo, BabyQuickStats, BabySelector, Reports, translations | baby name in a {name} template instead of concatenated in front of a fragment key | none yet | carried |
| `069966cc` | nl translations | Dutch in sentence case, u instead of je | none (fork only) | carried |
| see branch | `app/api/hooks/v1/babies/[babyId]/activities/route.ts` (+ new `idempotency.ts`) | `Idempotency-Key` on the hooks activity POST so widget retries do not double-log | to open | carried |
| see branch | `app/api/hooks/v1/babies/[babyId]/status/route.ts`, `app/api/hooks/v1/babies/[babyId]/measurements/latest/route.ts`, webhook-api.md | `lastActivities.feed.side` on the hooks status endpoint (next breast side) and `time` (full ISO) on `measurements/latest` (hour of last temperature) | to open | carried |
