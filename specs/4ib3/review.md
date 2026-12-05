Result: APPROVE

# Code review: task 4ib3 (slice 4ib-3: template CI job, placeholder app, template configs), PR #40

## Round 2 (head 1f53452; daf172e adds only `specs/4ib3/security-gate.md`)

- Reviewer: code-reviewer, fresh context.
- Range reviewed: `22153c2..1f53452`, one devops-cicd commit.
- Changed files: `tests/integration/db-lock.test.ts`, `.github/workflows/template.yml`,
  `templates/template-repo/README.md`, `tasks/4i/TASK_BRIEF.md` and `tasks/4ib3/TASK_BRIEF.md`. All are in the
  allowed paths. `db-lock.test.ts` is now listed in the sub-brief.

### What I ran

- **CI on `1f53452`:** `template-export` (job 145409262106), `verify`, `db-check` and `secrets` all succeeded.
  `merge-gate` fails until this file is committed.
- **`template-export` log:**
  - Both exports give the same tree id `a747b809...`, then `export: PASS`.
  - The skeleton and bootstrap steps pass.
  - In the exported tree, `verify.sh` ends **`PASS 20/20 (0 skipped)`**. That includes:
    - `npm run test` (the exported `tests/integration/**`, AC-B9)
    - `database tests (supabase test db)`
    - `npm run test:e2e`, `npm run build`, and "client bundle has no server secrets" (AC-B11)
- **Local test:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts` gives 65/65 here,
  on the pilot side.

### Round 1 findings

| # | Status | How |
|---|--------|-----|
| 1 (blocker) db-lock.test.ts in the template | fixed | `IN_TEMPLATE` keys on `TEMPLATE_VERSION`, as `prod-auth.test.ts` and `gate-app.test.ts` do. In the template, the fixture adds a trivial `tests/e2e/qa-guard.spec.ts`. Without the lock, Playwright refuses with the lock message and never lists the spec. With the lock, there is no lock message, exit 0, and `Total: 1 test in 1 file`. The static check now holds in both repos: the guard exists, comes before `export default defineConfig(`, and comes before every other `process.env` read. The template must have no `REQUIRED` block, and the pilot keeps its `REQUIRED` order assertion. The pilot's assertions are unchanged, so the template branch adds checks and weakens none. CI proves it: `template-export` is green. |
| 2 (nit) F16 decision item 2 | fixed | A Handoff note in `tasks/4i/TASK_BRIEF.md` says item 2 no longer applies. The decision file itself is not edited. |
| 3 (nit) pipefail | fixed | The export step starts with `set -o pipefail`. |
| 4 (note) no CSP in the template | addressed | The template README ("Your copy", Placeholder app) says it sends no Content-Security-Policy and that the first threat model must add one before the first real page. |

### New findings (round 2)

None.

All ACs are met: B9 and B11 by the green `template-export` run, B10 by the workflow and its mutation tests, and the
dependency set unchanged. No blocker or should-fix is open.

---

## Round 1 (head 74bc086, commit 22153c2): Result was CHANGES_REQUESTED


- Reviewer: code-reviewer, fresh context (ORCHESTRATOR.md 3a). Round 1.
- Head reviewed: `74bc086` on `feat/4ib3-template-ci`. `a0809e6` (security gate) adds only
  `specs/4ib3/security-gate.md`.
- Diff: `git diff origin/main...origin/feat/4ib3-template-ci`, with main `f315329` merged in at `9b06a98`. 19 files,
  +866/-64.
- Judged against: `tasks/4ib3/TASK_BRIEF.md` (AC-B9, B10, B11, dependency set), and the devops-cicd 4ib-3 contract,
  the qa-test 4ib-3 entry and the devops-cicd merge/ports entry in `tasks/4i/TASK_BRIEF.md`.

### What I ran

- **CI on `74bc086`:** `template-export` and `verify` were cancelled (concurrency) by the security push.
- **CI on `a0809e6`** (same code):
  - `verify`, `db-check` and `secrets` succeeded. Both jobs started Supabase on the new 25420-25429 ports.
  - **`template-export` FAILED** (job 145403257353). The root cause is finding 1.
  - `merge-gate` fails until this file is committed.
- **What `template-export` showed:**
  - Every step before `verify.sh` passed: two exports with the same tree id `ce4733f8...`, the tasks skeleton,
    the bootstrap dry run, `npm ci`, Chromium, `supabase start` and the masked env.
  - In `verify.sh`, every line passed except `npm run test`:
    - typecheck, lint, the DB tests and SQL lint
    - `test:e2e` (the placeholder smoke spec)
    - `npm run build`
    - "client bundle has no server secrets"
  - `npm run test` had 1 failed file of 10 and 2 failed tests of 1442.
- **Local tests,** one file at a time through `db-lock.sh run`:
  - Here: `template-workflow` 33/33, `gate-app` 281/281, `prod-auth` 246/246, `csp` 17/17, `security-headers`
    17/17, `lib/server/csp` 16/16.
  - In a scratch export of the head: `prod-auth` 246/246 and `gate-app` 281/281. So the template branches pass where
    they are meant to.
- **Port move:**
  - `git grep 5542[0-9]` outside `tasks/` and `specs/` finds nothing.
  - 2542x appears only in `config.toml` and the three CSP and header tests.
  - The pinned CLI 3.2.0 has no other host-port default that this config leaves unset (I checked its strings). The
    edge inspector stays at 8083, which is below the ephemeral range.
  - The move is complete, and CI's `supabase start` passed on these ports in three jobs.

### AC status

| AC | Status | Evidence |
|----|--------|----------|
| B9 | **not met** | In CI, the exported `tests/integration/db-lock.test.ts` fails 2 tests (finding 1). |
| B10 | met | `template.yml`: `pull_request` only, `contents: read`, no `environment:` or secret, no artifact, the tree under `$RUNNER_TEMP`, job id and name `template-export`. It runs the export (B2, B5), B6, a bootstrap dry run and `verify.sh`. It is red when they fail, as this run proves. 21 mutation tests in `template-workflow.test.ts`. |
| B11 | blocked by B9 | The build writes a bundle and the bundle scan passes in CI, but `verify.sh` ends `FAIL 1/20` because of B9. |
| Dependency set | met | `package.json` and the lockfile are unchanged and G. The list and the reason are in the Handoff. |

### Findings

1. **blocker:** the template's `verify.sh` fails because the exported `db-lock.test.ts` still pins the pilot's
   Playwright env-var check (AC-B9, AC-B11).
   - Where: `tests/integration/db-lock.test.ts` (F, exported) at :1672 and :2211, against
     `templates/template-repo/playwright.config.ts`.
   - What is wrong: the template's `playwright.config.ts` drops the pilot's `REQUIRED` block (on purpose: the
     placeholder e2e needs no stack). But `db-lock.test.ts` still asserts it in two places:
     - AC22/AC23 (:1652-1680): past the lock guard, Playwright must print
       `PW_ENV_MSG = "Playwright: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, MAILPIT_URL not set"`.
       In the template it lists 0 tests instead, so the CI error is "expected 'Listing tests:\nTotal: 0 tests…' to
       contain 'Playwright: NEXT_PUBLIC_SUPABASE_URL,…'".
     - AC40/AC34 (:2211): `PW_SRC.indexOf("if (!localTestLockHeld()) throw")` must be less than
       `PW_SRC.indexOf("const REQUIRED =")`. That is -1 in the template, so CI reports "expected 3365 to be less than
       -1".
   - Why it wasn't caught: the local checks ran only selected files in an export (prod-auth, gate-app) and not the
     exported `tests/integration/**` as a whole. AC-B9 asks for the whole set, and `template-export` is the first
     place it ran.
   - Fix (qa-test owns the test; the brief must add `tests/integration/db-lock.test.ts` to the allowed paths): give
     both tests a template branch, keyed on `TEMPLATE_VERSION` as `prod-auth.test.ts` and `gate-app.test.ts` already
     are. In the template:
     - Past the guard, assert that the lock message is absent and that Playwright got as far as listing tests.
     - Assert that the guard comes before `defineConfig(` and before any other `process.env` read.
     - Keep the pilot's assertions unchanged here.
   - Alternative (devops-cicd): keep an env-var check in the template config. But it would need the pilot's exact
     names (including `MAILPIT_URL`), which the placeholder doesn't use, so the test branch is the better fix.
   - Then the next `template-export` run must be green. Before pushing, run the whole exported `tests/integration/**`
     once through `db-lock.sh run` in a scratch export, one job.

2. **nit:** the F16 decision file no longer matches the template `auth.json`.
   - Where: `tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md` item 2.
   - What changed: this branch's `mailer_autoconfirm` now cites `supabase.com/docs/guides/auth/passwords ... (read
     2026-12-04)`, but the decision still describes it as the docs page "without a 'read <date>' note". The change is
     an improvement: a dated doc citation is what AC-F16 asks for.
   - Fix: decision files are not edited after merge, so add one line in the 4i Handoff (or a follow-up decision)
     saying that item 2 no longer applies. Item 1's 10 "not yet read" keys are unchanged.
   - Owner: devops-cicd / orchestrator.

3. **nit:** the second export's output is piped into `grep`.
   - Where: `.github/workflows/template.yml:44`.
   - What is wrong: the line pipes the export into `grep '^export: tree '` without `pipefail`. As qa-test noted, a
     failed second export still fails the step, because there is no tree line and the `diff -r` fails. A plain
     `set -o pipefail` (or comparing the two tree lines) would make the intent explicit.
   - Owner: devops-cicd.

4. **note, for security (already in qa-test's notes):** the template ships no Content-Security-Policy header. The
   pilot's is in `proxy.ts`, which is P. `next.config.ts` says the project's first threat model designs the CSP.
   Security's gate decides whether the placeholder needs one. Not a code-review blocker.

### Merge resolutions (from main `f315329` at `9b06a98`)

- **Template `auth.json`:** `git diff origin/main HEAD` on the file shows only this branch's intended edits:
  - doc links without `https://` (prod-auth AC1 forbids URLs in the file)
  - a generic `checklist` on each `not_managed` entry
  - the `mailer_autoconfirm` doc citation

  Nothing of main's 4ib-2 version is lost. `validateAuthFile` and `prod-auth.test.ts` pass in an export.
- **`bootstrap-new-project.test.ts`:** against main, only the 5-line source regex change. Main's round-2 content (the
  terminal tests, SIGTERM, `afterEach`) is intact.
- **The other merged files** come from main unchanged.

### Template-only test branches (still asserting)

- **`prod-auth.test.ts`:** in the template, AC2 runs `expectTemplateAuth(FILE)` (16 keys, targets, units, CLI paths,
  `TEMPLATE_EXPECTED`, sources, and `checklist` = the README pointer). Only AC6's pilot checklist pins are skipped.
  AC39/40 hash the committed file. The "F16" test returns early only in the template, where AC2 covers the exported
  file. qa-test showed that removing `TEMPLATE_VERSION` makes 45 tests fail.
- **`gate-app.test.ts` TM1:** an exact workflow list on each side.

### Scope

Every changed path is in the brief's allowed paths or under `tasks/**`. This repo's app, `next.config.ts`,
`playwright.config.ts` and `package.json` are unchanged; the first two become P. No new dependency.

### Next

qa-test (with the brief's allowed paths extended) fixes finding 1. Then `template-export` must be green on the new
head, and security and code-reviewer run again (round 2 of max 2).
