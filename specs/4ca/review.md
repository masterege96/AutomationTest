Result: APPROVE

# Task 4ca code review (code-reviewer, fresh context)

Reviewed: `git diff origin/main...HEAD` at `5ac03c3` (base `491996d`), against `tasks/4ca/TASK_BRIEF.md` (AC1-AC34, the
devops-cicd and qa-test Handoffs), `specs/4ca/threat-model.md`, `ORCHESTRATOR.md` 3a, `roles/code-reviewer.md`,
`PROJECT_CONTEXT.md`.

No blockers. The should-fix items below are bookkeeping in `tasks/**` (they don't make the gate files stale,
ORCHESTRATOR 3a) and items for security to accept in writing at its gate or for the live ACs. All of them must be
resolved or accepted before merge.

## Checks run

- Scope: the diff touches only `.github/workflows/gate.yml`, `scripts/gate-check.sh`, `scripts/bootstrap-check.sh`,
  `scripts/gate-report.sh` (new), `specs/4ca/threat-model.md`, `tasks/4ca/TASK_BRIEF.md` and `tests/integration/**`.
  All are in the Allowed paths. `ci.yml`, `drift.yml`, `package.json` and the lockfile are unchanged, and no
  dependency was added.
- Tests, one file at a time through `scripts/db-lock.sh`:
  - `gate-app.test.ts`: 108/108
  - `gate-spoof.test.ts`: 308/308
  - `gate-check.test.ts`: 85/85
  - `verify-fixes.test.ts`: 223/223
  - `npx tsc --noEmit`: clean
  - eslint on the five touched test files: clean
  - `bash -n` on the three changed scripts: clean
- Token action pin (AC4 (a)):
  - `git ls-remote https://github.com/actions/create-github-app-token` shows `refs/tags/v3.4.0` and `refs/tags/v3`
    both at `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`. There is no peeled `^{}` line, so it is a lightweight tag.
  - `git fetch` of the tag from the upstream repo gives object type `commit`, "chore(main): release 3.4.0 (#415)",
    2026-11-18. The SHA comes from `actions/create-github-app-token` itself, not from a fork.
  - That commit's `action.yml` has the inputs `app-id` (deprecated, warning only), `private-key` (required),
    `owner`, `repositories`, `skip-token-revoke` (default off) and `permission-checks`. Confirmed.
- `gh api --include ... --jq` was checked against the real gh 2.89.0. It prints the status line, the headers, a blank
  line, then the jq result, which is what the read step and `gate-report.sh` parse.

## AC by AC

| AC | Verdict | Where |
|----|---------|-------|
| AC1 | ok: trigger, six types, workflow permissions and concurrency unchanged | gate.yml:13-24; gate-app.test.ts:49 |
| AC2 | ok: the `merge-gate` job keeps every 4b/4c step; it has no environment, needs, secret or `GATE_APP_`. Gate still ends with gate-check's exit code (`rc` captured, `exit "$rc"`) | gate.yml:26-153; gate-check.test.ts (Gate-last and rc tests) |
| AC3 | ok, with deviation (1) accepted (below). No `${{` in any `run:` of gate-open/gate-report; no head ref/repo/title/body/labels/`github.sha` in them; gate-report checks out main (no `ref:`, pinned, no credentials) | gate.yml:157-246; gate-app.test.ts:69-150 |
| AC4 | ok: pinned SHA re-checked (above); `owner`, `repositories` and `permission-checks: write` only; no `skip-token-revoke`, cache or artifact; `permissions: {}` / `contents: read`; token only as `GH_TOKEN` env | gate.yml:172-180, 223-231; gate-app.test.ts:152-204 |
| AC5/AC6 | ok: the check is created on `pull_request.head.sha` (40-hex checked), `in_progress`, `<run>.<attempt>.pending`, run URL; gate-open has no `needs` | gate.yml:185-199 |
| AC7 | ok: base64 single-line output; `result_attempt`/`read_time` as separate outputs from trusted steps; regex-validated; verdict on the raw decoded last line (CR stripped, NUL-exact since 9fa5405); nothing decoded is printed | gate.yml:144-153; gate-report.sh:71-103 |
| AC8 | ok: every title and exit code as in the contract | gate-report.sh:87-102; gate-app.test.ts (21 cases) |
| AC9 | ok: the id check and the "Token error" step give the fixed `::error::` text without values; the action's own error names the input | gate.yml:165-184, 216-235 |
| AC10 | ok: GET plus app id/name/head/prefix check before reuse; otherwise it creates its own check | gate-report.sh:105-130 |
| AC11 | ok: an attempt mismatch gives `stale attempt: re-run all jobs` | gate-report.sh:88-89 |
| AC12 | ok: `filter=all`, `check_name`, paginated, App id filter, own id skipped; `>=`, pending and malformed all fail closed, exit 0; every fixture case listed in the AC is present | gate-report.sh:146-171; gate-app.test.ts:832-866 |
| AC13 | ok: tabs to spaces; C0, DEL and C1 controls removed; a fence longer than any backtick run; the 60,000-byte budget includes the header; `-f`/`-F` only | gate-report.sh:173-206 |
| AC14 | ok: tested with main's `gate.yml`/`gate-check.sh` read from `491996d` | gate-spoof.test.ts:938ff |
| AC15 | ok: B4 environment (scalar, flow, block `name:`, `${{`, escapes, non-ASCII) plus the text rules; flow-mapping quotes and escapes fail closed since 9fa5405 | gate-check.sh:449-468, 600-607, 646-652 |
| AC16 | ok: the read step still makes 4 `gh api` calls. Updated static tests are no weaker: whole-file rules stay whole-file, with exact allow-lists (`permission-checks: write` ×2, `private-key: ${{ secrets.GATE_APP_PRIVATE_KEY }}` ×2, token action only in the App jobs). The git checkout/switch ban was widened to all jobs | gate-check.test.ts:795-1004; gate-spoof.test.ts |
| AC17 | ok: three 4c residuals closed after P5; the 2025-12-08 `pull_request_target` note; R1-R6. Security confirms the wording, see finding 3 | gate-check.sh:100-149 |
| AC18-AC20 | ok: `[merge-gate]` section after `[github]`; 15368, null and -1 FAIL; variable 403 gives `(App id not compared)`; protection 403 or gh missing gives SKIP while the existing `[github]` line still FAILs; S19 output byte-identical (6 scenarios) | bootstrap-check.sh:187-247; verify-fixes.test.ts:1744ff |
| AC21-AC23 | ok: documented in the header and Handoff. The AC23 answer is from GitHub's 2025-11-07 changelog and matches security's expectation | gate-check.sh:131-149; brief Handoff |
| AC24 | **missing**, finding 1 | tasks/4g/TASK_BRIEF.md:5 |
| AC25 | **missing**, finding 2 | tasks/4c/TASK_BRIEF.md:5 |
| AC26 | pending: security gate, this review, CI and the person's label. Scope, dependencies, `bash -n` and the unchanged ci.yml/drift.yml check out | - |
| AC27-AC34 | executable as written with the shipped job ids, check name, `external_id` format and bootstrap lines. AC33 needs one addition, finding 4 | - |

## Rulings on the devops-cicd deviations

1. **`GATE_APP_ID` outside the token step** (the "App id is set" steps and the report step's env): **accepted**. It
   is a public value. AC9 needs a check that names a missing id, and AC10/AC12 need the id to compare `app.id` (the
   action outputs none). The secret appears only as the token step's `private-key` input, and the tests pin that
   exactly.
2. **Read time from the base read, now the first call with `--include`**: **accepted**. The call count stays at 4
   (AC16). The read time is now taken before the labels are read, so a run's labels are never older than its order
   key, which is the property AC12 needs.
3. **Order key from the report's own server time when the judge gave no read time**: **accepted**. Without it, a
   newer run that read nothing (judge cancelled or failed early) would rank at the lowest key. A slow, older PASS
   could then overtake it. The cost is a possible false "superseded" (finding 5), which fails closed.
4. **R4 widened: a leftover `pending` check fails every later run on that head until a new push**: **accepted
   conditionally**. Security must accept this wording at its gate, because it goes beyond threat model R4 ("the next
   event fixes it"). See findings 3 and 4.

## Findings

1. **should-fix**, `tasks/4g/TASK_BRIEF.md:5` (owner: orchestrator / git-release). AC24 is not done: the State row
   still reads `IN_REVIEW`. It must read `DONE (PR #30, 491996d)`, and `bash scripts/board.sh` must show 4g as DONE.
   This is a `tasks/**` edit, so it doesn't make the gate files stale. Land it before the merge.
2. **should-fix**, `tasks/4c/TASK_BRIEF.md:5` and its Handoff (owner: orchestrator). AC25 is not done:
   - The State row still reads `VERIFYING (PR #21, 34fcc34; live AC29-AC31 not recorded in this brief)`. It must
     read `DONE (PR #21, 34fcc34; live AC29-AC31 in live-checks.md)`.
   - There is no orchestrator Handoff entry pointing to `tasks/4c/live-checks.md` (AC29-AC31 on PR #22,
     2026-11-27, all pass; AC30 notes both checks came from app 15368).
3. **should-fix (security to accept in writing at the gate; fix optional now, else 4cb)**,
   `scripts/gate-report.sh:118-130, 158, 166`. A `pending` App check that no run will ever complete blocks every
   later run on that head ("another run is still open") until a new push. A label toggle or "Re-run all jobs" does
   not clear it. Ways it can arise:
   - (a) The report job can't mint a token or PATCH after the open job posted.
   - (b) The open job is cancelled after its POST but before it writes `check_id`.
   - (c) This run's own GET of the open check fails transiently. The report then creates a second check and its own
     open check (same `<run>.<attempt>.` prefix) is left `pending`, so the run blocks itself and every later run.

   Suggested narrow fix for (c): in the AC12 loop, also skip checks whose `external_id` starts with this run's
   `$PREFIX`. They come from this run attempt, not from another read.

   For (a) and (b), a 4cb candidate: ignore a `pending` check whose run (the run id in `external_id`) has
   `status: completed`. This needs `actions: read` for the report job's `GITHUB_TOKEN`.
4. **should-fix (owner: orchestrator, live ACs)**, `.github/workflows/gate.yml:22-24, 204-206`. The design assumes
   that when `cancel-in-progress` cancels a run, that run's `gate-report` (`if: always()`, waiting on `needs`) still
   runs and completes its check. The devops Handoff leaves this to AC33.
   - Add to AC27 or AC33: record explicitly, from the cancelled run's jobs list and the head's check runs with
     `filter=all`, that the cancelled run's `gate-report` ran and its App check is `completed`.
   - If it did not run, every push followed quickly by a label (or the reverse) leaves a stuck `pending` check
     (finding 3). P5 must then wait for a fix.
5. **nit**, `scripts/gate-report.sh:133-144`. Following from deviation 3: when an older run was cancelled before
   its read and its report job starts late (runner queue), its failure key can be later than a newer run's read time.
   The newer PASS then reports "superseded by a newer run". This fails closed and the next event cures it, but the R4
   header text could name this case.
6. **nit**, `.github/workflows/gate.yml:82` (same pattern at `scripts/gate-report.sh:137`). The pipeline
   `printf | tr -d '\r' | sed '/^$/q' | ...` runs under the Actions default shell `bash -e -o pipefail`. If the
   response headers ever exceed tr's buffer (about 8 KiB; today about 2 KiB), `sed ... q` exiting early can SIGPIPE
   `tr`. The step would then fail with no `::error::` line. That fails closed but is confusing. A filter that reads
   all its input (e.g. `awk 'h==0 && /^$/ {h=1} h==0 && tolower($0) ~ /^date:/ {...}'`) avoids it.
7. **nit**, `scripts/gate-report.sh:90-93`. A judge that failed before Gate (retarget to a non-main base,
   API read failure, head moved) gives the title `gate output missing`. The summary has no hint that the judge job's
   log holds the reason. AC32 only needs `failure`, but a title such as `gate output missing (judge job: failure,
   see the run)` would help whoever reads the merge box.
8. **nit**, `tasks/4ca/TASK_BRIEF.md:5` (owner: builder / orchestrator). The State row still says `SPEC_READY`
   while the build is in review. ORCHESTRATOR 3 has the builder move it to `IN_REVIEW`.
9. **nit (defense in depth only)**, `scripts/gate-check.sh:643-652`. B4 reads only files under
   `.github/workflows/`. A job that calls a reusable workflow from another repository
   (`uses: o/r/.github/workflows/x.yml@sha`) which declares `environment: merge-gate` isn't seen. The real control
   is the environment's main-only branch rule (AC34). Mention it in R2, or FAIL a changed workflow whose `uses:`
   calls a remote reusable workflow. No change needed for this PR.

## Notes (no action)

- `gate-report.sh` uses `set -uo pipefail` without `-e`, like `gate-check.sh` and `bootstrap-check.sh`. Every API
  call and decision is checked explicitly, and line 184 (`grep -ao ... | awk`) relies on not having `-e`. Accepted.
- Shell portability on `ubuntu-24.04` is fine: GNU `date -d`, `base64 -w0`, GNU sed `\xHH` in brackets, bash `[[ =~ ]]`.
  The test fixtures exercise these paths.
- The judge's job outputs on a failed judge are relied on for the `gate-check: FAIL` title. If GitHub drops them, the
  check is still `failure` but titled `gate output missing` and the report exits 1. AC27's "same FAIL line in the App
  summary" will show which.
- Test quality: the new tests run the shell taken from `gate.yml`'s own text (outputs, read time) and run
  `gate-report.sh` against a stub `gh` that records every call. The abuse cases (output injection, NUL, token or PEM
  in the environment, a check from another head, run or attempt) really attack. No test was skipped or weakened.

## Re-review, 2026-12-03 (after the test rename, head `af32df3`)

Scope: `git diff f9ab186..HEAD`, two commits. Result unchanged: **APPROVE**.

- `a6b1e08` (test): `TOKEN_SHA` becomes `PINNED_ACTION_COMMIT` in `tests/integration/gate-yml.ts:15` and its three
  users (`gate-app.test.ts`, `gate-check.test.ts`, `gate-spoof.test.ts`). It is a pure rename for gitleaks.
  - The value is still `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`, the v3.4.0 commit checked above.
  - Every assertion is unchanged.
  - No `TOKEN_SHA` is left in `tests/`, `scripts/` or `.github/`.
  - Re-run through `scripts/db-lock.sh`: `gate-app` 108/108, `gate-check` 85/85, `gate-spoof` 308/308.
  - `tsc --noEmit` and eslint on the four files are clean.
  - Because this is a test (code) change after the first review, this re-review and security's re-gate are required
    (ORCHESTRATOR 3a).
- `af32df3` (tasks only):
  - **Finding 1 resolved:** `tasks/4g/TASK_BRIEF.md:5` reads `DONE (PR #30, 491996d)`.
  - **Finding 2 resolved:** `tasks/4c/TASK_BRIEF.md:5` reads `DONE (PR #21, 34fcc34; live AC29-AC31 in
    live-checks.md)`, and the new orchestrator Handoff entry names PR #22, 2026-11-27, all pass, and app 15368 for
    AC30.
  - **Finding 8 resolved:** `tasks/4ca/TASK_BRIEF.md:5` reads `IN_REVIEW`.
  - `bash scripts/board.sh` shows 4c and 4g as DONE and 4ca as IN_REVIEW.
- **Finding 3:** this approval stays conditional on security accepting the widened R4 (leftover `pending` App check)
  in writing in `specs/4ca/security-gate.md`. The fixes are accepted as 4cb candidates (coordinator, 2026-12-03).
- **Finding 4:** accepted as an addition to the live checks (AC27/AC33). P5 waits for it.
- **Findings 5, 6, 7 and 9:** accepted as 4cb candidates; nits only.
