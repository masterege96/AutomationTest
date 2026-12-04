# Task 4cb: rename the Actions judge job to `gate-run`, and clear stuck `pending` App checks (R4)

| Field | Value |
|-------|-------|
| State | DONE (PR #33, 0554ada; live AC23-AC26 in live-checks.md) |
| Owner role | devops-cicd (build: `.github/workflows/gate.yml`, `scripts/gate-report.sh`, `scripts/gate-check.sh`, `scripts/bootstrap-check.sh`); qa-test (tests: `tests/integration/**`); security (Design note, gate); orchestrator (bookkeeping in `tasks/**`, live checks) |
| Branch | `ci/4cb-gate-run-rename` |
| Worktree | `../wt-4cb-devops-cicd` (build), `../wt-4cb-qa-test` (tests, same branch) |
| Depends on | 4ca (PR #31, merged as `2ba244c`; live AC27-AC34 passed, see `/mnt/project-files/4ca/live-checks.md`); base `origin/main` at `2ba244c` |

## Request

Phase 3 of `tasks/4ca/TASK_BRIEF.md` ("The transition", "Follow-up 4cb", person's step P7): after AC27-AC34 pass and the
person has switched the required check's source to the App, rename the old Actions judge job `merge-gate` to
`gate-run`, so no workflow job reports a `merge-gate` check at all. Branch protection on `main` already requires
`merge-gate` from the App `automationtest-merge-gate`, **App id 6043332** (4ca live AC28, 2026-12-03 16:11Z), so the
Actions job no longer needs that name.

Added by the orchestrator, 2026-12-04, from the 4ca gate reports and live checks:

- **Residual R4, seen live** (`specs/4ca/security-gate.md` G3 and section 8; `specs/4ca/review.md` finding 3). In run
  47185444352, `gate-open` was cancelled (concurrency) after it created App check 144536096001
  (`external_id` `47185444352.1.pending`) but before it passed the check's id on. Its `gate-report` created a second
  check and 144536096001 stayed `in_progress` with no run left to finish it. A later real PASS (run 47186139298, judge
  output `gate-check: PASS`) was then reported as failure `another run is still open` (check 144538584496). Today the
  only cure is a new push. Both candidate fixes go in, with **all** of security's conditions from security-gate.md
  section 8.
- **Review nits 5, 6, 7, 9** (`specs/4ca/review.md`, accepted as 4cb candidates in its re-review).
- **4ca bookkeeping:** the live record into the repo, 4ca's State row to DONE.

## Goal

After this task, no workflow job posts a check named `merge-gate`; the only `merge-gate` check is the App's, still
posted by main's `gate.yml`. A run's own leftover or a cancelled run's leftover `pending` App check no longer blocks a
later correct PASS on the same head when that run attempt's verdict is also on the Head (R4 causes (b) and (c)), without
any App check ever being set to `success` other than by the run that judged it. A `pending` check whose run attempt
never completed any App check (cause (a)) still blocks (fail closed; cure: a new push). 4ca is closed with its live
record in the repo.

## Definitions (as in 4ca, plus)

The 4ca Definitions apply unchanged (App, environment, App check, Actions check, Head, Verdict, Read time, Order key
`<run_id>.<run_attempt>.<read time or "pending">`, Summary). Added:

- **Judge job:** the job that runs `gate-check.sh`, job id **`gate-run`** after this task (was `merge-gate`).
- **Own prefix:** `<GITHUB_RUN_ID>.<GITHUB_RUN_ATTEMPT>.` of the run that is reporting.
- **Leftover own check:** an App check on the Head whose `external_id` is exactly `<own prefix>pending` (full-string
  compare, threat model F4) and whose id is not the check this run completes (cause (c) of R4: the report's GET of its
  open check failed, so it created a second one).
- **Pending candidate** (threat model F2): an App check of **another** prefix whose `external_id` matches
  `^([1-9][0-9]{0,19})\.([1-9][0-9]{0,8})\.pending$` (run id, attempt). Any other key ending in `.pending` (attempt `0`,
  a leading zero, too many digits) is **malformed** (`another App check can't be ordered`), and no lookup is made for it.
- **Sibling** (threat model F1): for a pending candidate `<run_id>.<attempt>.pending`, an App check in the **same
  listing** of the Head with `app.id == GATE_APP_ID`, name `merge-gate`, `head_sha` equal to the Head, `status`
  `completed` and `external_id` exactly
  `<run_id>.<attempt>.<YYYY-MM-DDTHH:MM:SSZ>` (same run id, same attempt, a valid time key): the reported verdict of
  that run attempt. A check of another attempt, another App, not `completed` or with a malformed time (a time part
  that doesn't match `gate-report.sh`'s `TIME_RE`) is not a sibling. A shape-valid time is compared as a string, as in
  4ca.
- **Finished run** (security-gate.md section 8, condition 2, tightened by threat model F1/F2): for a pending candidate
  `<run_id>.<attempt>.pending`, **both** hold:
  1. the same listing of the Head shows a Sibling for it (this applies to a superseded attempt too); and
  2. the run `<run_id>` looked up in this repository with `GET repos/<repo>/actions/runs/<run_id>` answers with `.id`
     equal to the requested run id, workflow `path` exactly `.github/workflows/gate.yml`, `event` exactly
     `pull_request_target`, `status` one of `requested`, `queued`, `in_progress`, `waiting`, `pending`, `completed`
     (any other value, including an empty or `null` one, is not finished), `run_attempt` matching
     `^[1-9][0-9]{0,8}$`, and `run_attempt` >= `<attempt>` in every case (a lower `run_attempt` is not finished), and
     either `status == completed`, or `run_attempt` greater than `<attempt>` (base-10 compare on validated values
     only).
  Anything else (no Sibling, lookup error of any kind, 404, 403, empty output, a missing, `null` or malformed field, a
  wrong field count, a tab or newline inside a field, another `.id`, path or event, `status` not `completed` with
  `run_attempt <= <attempt>`, a `run_attempt` lower than `<attempt>`, no lookup made because of AC13's limits) is **not** finished: the check is treated as
  `pending`, as today.
- **Ignored check:** a pending candidate of a finished run. The report skips it in the order decision and never
  changes it (no PATCH of any kind). Its Sibling is **not** skipped: it is ordered by the normal 4ca rules (a newer or
  equal key gives `superseded by a newer run`).

## Acceptance criteria

Static checks read `.github/workflows/gate.yml` (qa-test, as in 4ca). Fixture tests run scripts with a stub `gh` on
`PATH` in the OS temp dir, no network, no token. Live ACs run after merge on throwaway PRs that are never merged,
recorded in `tasks/4cb/live-checks.md`.

### A. Rename the judge job (static and fixtures)

- [ ] **AC1 (renamed):** Given the new `gate.yml`, Then the job that runs `gate-check.sh` has the id `gate-run` and no
  `name:` key; no job id and no job `name:` in `gate.yml` is `merge-gate` or `gate` (case-insensitive);
  `gate-report` has `needs: [gate-open, gate-run]` and reads `needs.gate-run.result` and `needs.gate-run.outputs.*`;
  the text `needs.merge-gate` appears nowhere. Every step of the judge job is otherwise unchanged except the read-time
  parsing of AC17 (all 4b/4c/4ca static tests of the judge job pass against `gate-run`). "Otherwise unchanged" includes
  (static test, as 4ca AC2; threat model F8): `gate-run` has no `environment:`, no job-level `permissions:` (it inherits
  the workflow's `contents: read`, `pull-requests: read`), no `secrets.*` and no `vars.GATE_APP_*`. `gate-run` is not
  added to S14-A's reserved names, and nothing 4cb adds describes the `gate-run` check as approval.
- [ ] **AC2 (App side unchanged):** Given the new `gate.yml` and `scripts/gate-report.sh`, Then the App check is still
  created and completed with the name exactly `merge-gate`; the environment is still `merge-gate`; `GATE_APP_ID`,
  `GATE_APP_PRIVATE_KEY`, the token action and its pinned SHA `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc` are unchanged;
  the trigger (`pull_request_target`, six types), workflow-level `permissions` (`contents: read`,
  `pull-requests: read`) and the concurrency group (`merge-gate-<PR number>`, `cancel-in-progress: true`) are unchanged.
- [ ] **AC3 (no workflow job is `merge-gate`):** Given every file under `.github/workflows/`, Then no job id or job
  `name:` is `merge-gate` (static test over all workflow files). `ci.yml` and `drift.yml` are byte-identical to `2ba244c`
  (`ci.yml`'s line-3 comment stays: changing ci.yml would trip B1 for this PR).
- [ ] **AC4 (judged and exempt):** Given main = `gate.yml` and `gate-check.sh` at `2ba244c` and a head whose
  `gate.yml` is this PR's version, Then no `  FAIL  merge-gate spoofing: .github/workflows/gate.yml` line (4c exempt
  case (b)), and the same with this PR's `gate-check.sh`. Given this PR's `gate.yml` with a `pull_request`, `push` or
  `workflow_dispatch` trigger added, Then the 4c AC15 FAIL line under both scripts. Given another workflow file with a
  job id `merge-gate` or `gate`, Then the S14-A FAIL line as before (the 4c/4ca fixtures pass unchanged). The 4ca
  fixture `GATE_4CB` (a rename made by the test) is replaced by this PR's real `gate.yml`.
- [ ] **AC5 (tests follow the rename, nothing weakened):** Given `tests/integration/**`, Then the judge-job constant and
  every test that named the judge job `merge-gate` use `gate-run`; every other assertion of `gate-app`, `gate-check`,
  `gate-spoof`, `verify-fixes` and `drift-workflow` tests is unchanged or stricter (code-reviewer compares the diff).
- [ ] **AC6 (bootstrap-check after the rename):** Given a stub `gh` whose required check `merge-gate` has `app_id`
  15368, Then the existing FAIL line `  FAIL  required check merge-gate comes from a GitHub App` is printed and its
  `fix:` line also says that since task 4cb no workflow job posts a `merge-gate` check, so with this source no PR can
  merge (step P5 of `tasks/4ca/TASK_BRIEF.md`). Every other bootstrap line, its order and its exit code are
  byte-identical to `2ba244c` (fixture comparison in the 6 scenarios of 4ca AC20).
- [ ] **AC7 (rollback wording):** Given `scripts/gate-check.sh`'s header, Then the residuals text no longer says a
  rollback to GitHub Actions (P6) restores the 4c state; it says that since 4cb no Actions job posts `merge-gate`, so
  re-pinning to GitHub Actions locks `main`, and points to step P6b of `tasks/4cb/TASK_BRIEF.md`. Comments in
  `gate.yml` that call the judge job `merge-gate` or say it "still produces the GitHub Actions merge-gate check" are
  updated. (Static header test; the strings the 4c/4ca header tests require are kept.)

### B. R4: a leftover `pending` App check no longer blocks a correct PASS (fixtures on `gate-report.sh`)

- [ ] **AC8 (own prefix skipped, cause (c)):** Given the report's GET of the open job's check fails (or the id is
  missing), so the report creates and completes a new check, and the Head's list shows this run's open check with
  `external_id` `<own prefix>pending`, When the verdict is PASS and no other App check blocks, Then the new check is
  completed `success` (`gate-check: PASS`). A check is skipped as own only if its `external_id` is exactly
  `<GITHUB_RUN_ID>.<GITHUB_RUN_ATTEMPT>.pending` (full-string compare, not a prefix strip; threat model F4); every other
  key, own prefix or not (e.g. own prefix `123.1.`: `123.10.pending`, `1123.1.pending`, `123.1.pendingx`, `123.1.`,
  or `123.1.<time>` that is not this run's check), keeps the 4ca AC12 rules (`pending`, newer or equal key, malformed →
  `failure`). Fixture: the same list plus one other-prefix `pending` check of a run that is not finished → `failure`,
  `another run is still open`.
- [ ] **AC9 (own leftover marked failure):** Given a leftover own check (AC8 situation), Then the report PATCHes it to
  `conclusion: failure`, title `replaced by check <id of the check this run completes>`, `external_id`
  `<own prefix><order key time>` (so later runs never read it as `pending`), whatever this run's verdict. It is
  PATCHed only if its id comes from the Head's listing, is numeric and is not the id of the check this run completes,
  and the list shows `app.id == GATE_APP_ID`, name `merge-gate`, the Head as `head_sha` and `external_id` exactly
  `<own prefix>pending`; at most 5 such PATCHes per run. The PATCH body sets only `conclusion=failure`, `external_id`,
  `output[title]` and `output[summary]` (no `status`, `name`, `head_sha` or `details_url`). The leftover PATCH runs
  **after** this run's own check is completed, and its errors never change this run's exit code. The listing that feeds
  AC9 runs for every verdict: on a non-success verdict a listing error is only a `::warning::` (the own check is still
  completed with its verdict); on a success verdict it stays the 4ca failure `could not list the head's App checks`
  (fail closed). A leftover PATCH error prints a `::warning::` and changes nothing else. Never `success` (threat model
  F4). The Head's listing keeps its URL (`check_name=merge-gate&filter=all&per_page=100`) and `--paginate`; its `--jq`
  becomes `.check_runs[] | [(.id|tostring), ((.app.id // "")|tostring), (.name // ""), (.head_sha // ""),
  (.status // ""), (.external_id // "")] | @tsv`. A non-empty line without exactly 6 fields counts as malformed (on a
  success verdict `another App check can't be ordered`; never a Sibling, never a leftover). devops-cicd's contract for
  qa-test names this format (threat model G1).
- [ ] **AC10 (pending check of a finished run ignored, causes (b) and (c)):** Given a pending candidate
  `<run_id>.<attempt>.pending` (Definitions, strict regex), Then the report looks the run up as in "Finished run" and
  treats it as an Ignored check only when every condition holds, its Sibling included; then it doesn't count as
  `pending`, newer or malformed, and the Sibling is ordered normally. Fixture reproducing the live case: list = stuck
  check 144536096001 `47185444352.1.pending` + the same run's completed failure check 144536399386
  (`external_id` `47185444352.1.2026-12-03T19:29:26Z`, the Sibling) + 144536667417
  (`47185471156.1.2026-12-03T19:29:43Z`, completed, failure) + 144538584496 (`47186139298.1.<a 19:3x time>`, completed,
  failure); runs lookup for 47185444352 = `id 47185444352`, `path .github/workflows/gate.yml`,
  `event pull_request_target`, `status completed`, `conclusion cancelled`, `run_attempt 1`; this run's verdict PASS with
  a read time later than all of them (e.g. `2026-12-05T10:00:00Z`) → own check `success`, `gate-check: PASS`, no call of
  any kind on 144536096001, and the lookup carried the workflow token (AC13).
- [ ] **AC11 (lookup fails closed):** Given each of these runs-lookup answers, Then the check stays `pending` and the
  verdict is `failure`, title `another run is still open`, exit 0: 404; 403; 500 / network error (stub exits non-zero);
  empty or non-JSON body; `path` `.github/workflows/gate2.yml`; `path` missing; `event` `pull_request`; `event`
  `workflow_dispatch`; `status` `in_progress` with `run_attempt` equal to the key's attempt; `status` `queued`;
  `run_attempt` non-numeric or missing with `status` not `completed`; a run id in `external_id` that is not
  `^[1-9][0-9]{0,19}$` (malformed rule instead: `another App check can't be ordered`). Given `status in_progress`
  and `run_attempt` 2 for a key of attempt 1 **and** a Sibling `<id>.1.<time>`, Then ignored (superseded attempt).
  Given an ignored check plus another App check with a newer or equal key, Then still `superseded by a newer run`.
  In every lookup-answer case above a Sibling is present, so only the lookup decides. Added by threat model F1/F2:
  - [ ] **AC11a (Sibling required):** each of these → `another run is still open`, exit 0, whatever the lookup says:
    run `completed` but no same-prefix time-keyed check on the Head (cause (a)); superseded attempt (`in_progress`,
    `run_attempt` 2, key attempt 1) without a `<id>.1.<time>` Sibling; a check `<id>.2.<time>` for a `<id>.1.pending`
    (wrong attempt); a matching key but another `app.id` (wrong App); a matching key but `status` not `completed`; a
    matching key with a time part that doesn't match `gate-report.sh`'s `TIME_RE` (fixture: `<id>.1.2026-12-03T19:29Z`).
    Given a Sibling whose time is newer than or equal to this run's read time, Then
    `superseded by a newer run` (the Sibling is ordered normally).
  - [ ] **AC11b (strict key and answer validation):** keys `0.1.pending`, `01.1.pending`, a 21-digit run id,
    `5.0.pending`, `5.01.pending`, `5.1234567890.pending` → `another App check can't be ordered`, no lookup made. The
    lookup's `--jq` outputs `[(.id|tostring), .path, .event, .status, (.run_attempt|tostring)] | @tsv`; each of these →
    `another run is still open`, exit 0: answer `.id` different from the requested run id; `path` or `event` `null`;
    `status` `waiting`; `run_attempt` `0`, `010` or 10 digits with `status` not `completed`; a wrong field count; a tab
    or newline inside a field; empty output; `status` `foo` with `run_attempt` 2 for a key of attempt 1 (Sibling
    present; G2); `status` `completed`, `run_attempt` 1 for a key of attempt 2 (Sibling `<id>.2.<time>` present; G4).
    Attempts are compared base-10 (`10#`) on validated values only; the run id
    is used only as a URL path segment, never in arithmetic.
  - [ ] **AC11c (several candidates):** two ignorable checks of different runs, both with Siblings and finished →
    `success`; one finished and one not → `another run is still open`.
- [ ] **AC12 (ignored checks are never written):** Given any fixture of AC10/AC11, Then the stub records no PATCH,
  POST or other non-GET call on any check id other than this run's own check(s) (AC9). No path in `gate-report.sh`
  sets a check other than the run's own to `success` (code-reviewer reads every PATCH). Static test (threat model F5, scope
  per G3), over the non-comment lines of `gate-report.sh` with backslash continuations joined: exactly two `gh api`
  calls with `--method PATCH` (own check, AC9 leftover) and exactly one with `--method POST` (own check creation,
  unchanged); every `gh api` call whose path contains `actions/` is `--method GET` on
  `repos/$REPO/actions/runs/<validated id>`; no `gh api` call's path contains `rerun`, `cancel`, `approve`,
  `pending_deployments` or `dispatches`; every `gh api` call has an explicit `--method`.
- [ ] **AC13 (token and scope for the lookup):** Given the new `gate.yml`, Then only the `gate-report` job gets
  `actions: read` (its `permissions:` = `contents: read`, `actions: read`, nothing else); `gate-run` and `gate-open`
  get no `actions` scope; the workflow-level permissions are unchanged (AC2). The runs lookup uses only the report
  job's `GITHUB_TOKEN`, passed to the script through `env:` (no `${{ }}` in any `run:`, 4ca AC3), only as an explicit
  `GET` on `repos/<repo>/actions/runs/<numeric id>`; the App token is never used for it and the `GITHUB_TOKEN` is never
  used for a check-runs call (fixture: the stub records which token each call carried). The App token request is
  unchanged (`permission-checks: write` only). The lookup exists only in `gate.yml` (`pull_request_target`); no other
  workflow gains `actions: read` for it. `gate-check.sh` B2 is unchanged (it bans `actions: write`, not read).
  Added by threat model F3:
  - [ ] **AC13a (token handling):** the workflow token reaches the step as `RUNS_READ_TOKEN` (an env name `gh` doesn't
    read by itself; never `GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN` or `GITHUB_ENTERPRISE_TOKEN`), and the script
    uses it only as a per-call prefix `GH_TOKEN="$RUNS_READ_TOKEN" gh api --method GET "repos/$REPO/actions/runs/$id"
    --jq ...`, never `export`ed. Given `RUNS_READ_TOKEN` empty, Then no lookup is made, every candidate stays `pending`
    and the script doesn't exit 1 for that reason.
  - [ ] **AC13b (limits):** lookups happen only when the verdict is `success` (on a `failure` verdict the workflow token
    is never used); at most one lookup per run id; at most 10 distinct run ids per report (more candidates: the rest
    stay `pending` → `another run is still open`); no `--paginate` and no retries on the runs lookup (the Head's listing keeps `--paginate`, G5).
  - [ ] **AC13c (nothing raw logged):** neither token is printed, written to a file or put in a URL; a lookup is logged
    only as validated run id, attempt and a fixed word (`finished` / `not finished: <fixed reason>`), never the raw
    `path`, body or `gh`'s stderr re-echoed with `::` prefixes (fixture: the log contains neither fake token value nor
    the raw `path` of a rejected answer).
  - [ ] **AC13d (static):** the report job's `permissions:` has exactly two keys (`contents: read`, `actions: read`);
    `gate-open` keeps `permissions: {}`; no job in `gate.yml` has `actions: write` or `write-all`.
- [ ] **AC14 (security's note and fixtures):** Given `specs/4cb/threat-model.md` (security, Design, before the build),
  Then it covers the own-prefix skip, the own leftover PATCH, the runs lookup (token, scope, fail-closed cases), what
  stays residual, and lists the fixtures it requires; qa-test's fixtures cover every one of them (AC8-AC13), and the
  4ca `gate-app` fixtures (AC5-AC13 of 4ca) pass unchanged except where this brief changes a title (AC18).
- [ ] **AC15 (R4 text, review nit 5):** Given `scripts/gate-check.sh`'s header, Then R4 is replaced by security's
  widened wording (security-gate.md section 8, causes (a)-(c)), adds cause (d) "an older run cancelled before its read
  whose report job starts late gets a failure key later than a newer run's read, so the newer PASS reports `superseded
  by a newer run`", and says what 4cb cures (causes (b) and (c): the run attempt's verdict is on the Head as a
  Sibling; for (c) the other run's report also completed a second check) and what is still residual (cause (a): a
  `pending` check whose run attempt never completed any App check; a `pending` check whose run is still running or
  can't be looked up; cause (d); cure for all: the next event, or a new push, an empty commit needing no re-label). `gate-report.sh`'s header lists the new GET and the
  PATCH of AC9 among its API calls.

### C. Review nits (fixtures and static)

- [ ] **AC16 (header parsing reads all its input, nit 6, `gate.yml` read step):** Given the read step's shell taken from
  `gate.yml`'s own text, run under `bash -e -o pipefail` with a stub `gh` whose response headers are 64 KiB (a
  `Date:` line after 60 KiB of other headers), Then the step writes the correct `read_time` and exits 0. Given no
  `Date` header or an unparsable one, Then it prints the existing `::error::could not read the PR's current base branch
  or GitHub's server time ...` line and exits 1. Given any failure of the header pipeline itself, Then an `::error::`
  line is printed before the step exits (never a silent exit).
- [ ] **AC17 (same in `gate-report.sh`):** Given the fallback server-time read (`rate_limit --include`) with 64 KiB of
  headers, Then the order key is that `Date`; no `Date` → the existing warning and the 1970 fallback, unchanged (4ca
  G2).
- [ ] **AC18 (title hint, nit 7):** Given the judge result `failure` (or any non-success) with no valid output (e.g.
  it failed at "Only PRs into main can pass"), Then the App check title is `gate output missing (judge job:
  <result>, see the gate-run log)` and the Summary says the reason is in the `gate-run` job's log of the linked run.
  The other titles of 4ca are unchanged (fixture per title).
- [ ] **AC19 (reusable workflows, nit 9, documentation):** Given `scripts/gate-check.sh`'s header, Then R2 also says
  that B4 reads only files under `.github/workflows/` of this repository, so a job that calls a reusable workflow from
  another repository (`uses: owner/repo/.github/workflows/x.yml@ref`) declaring `environment: merge-gate` is not seen
  by B4; the control is the environment's main-only branch rule (4ca AC34, live) plus the gate and label for any change
  on `main`. No B4 code change (Q3).

### D. 4ca bookkeeping (orchestrator, `tasks/**`)

- [ ] **AC20 (live record in the repo):** Given this PR, Then `tasks/4ca/live-checks.md` is the text of
  `/mnt/project-files/4ca/live-checks.md` (the 2026-12-03 record) **verbatim**, except: (1) obvious typos fixed; (2) in
  "AC33", the aside "(Same for the unplanned 18:34 pair? no: there gate-open had finished.)" is replaced by the
  sentence "This did not happen in the unplanned 18:34 pair (AC30): there `gate-open` had finished before the run was
  cancelled."; (3) the last line "PR #32 closed without merging; branches `chore/9z-live-4ca` and `test/9z-side`
  deleted." is corrected to the facts: PR #32 closed without merging; the two branches still existed on 2026-12-04
  (`git ls-remote`: `chore/9z-live-4ca` at `cf14529`, `test/9z-side` at `2ba244c`); the person deletes them (Q4 says
  when). Any other difference fails the AC (code-reviewer diffs the two files).
- [ ] **AC21 (4ca closed):** Given this PR, Then the State row of `tasks/4ca/TASK_BRIEF.md` reads
  `DONE (PR #31, 2ba244c; live AC27-AC34 in live-checks.md)`, `bash scripts/board.sh` shows 4ca as DONE, and 4ca's
  Handoff has a new `### orchestrator, <date> (closed by 4cb AC21)` entry: AC27-AC34 run on throwaway PR #32 on
  2026-12-03, all pass, record `tasks/4ca/live-checks.md`; App id 6043332 pinned (AC28); R4 cause (b) seen live in AC33
  and fixed by 4cb; review finding 4 recorded (a cancelled run's `gate-report` ran and completed its check); PR #32's
  branches still exist and the person deletes them. Nothing else in 4ca's brief changes.

### E. Gates

- [ ] **AC22 (gates):** security gate PASS and review APPROVE, each in its own commit after the last code change; CI
  (`verify`, `db-check`, `secrets`) green; the App `merge-gate` check green; the person's `framework-change-approved`
  label applied after the last push that changed `.github/**` or `scripts/**`. No new npm dependency; `bash -n` on
  changed scripts; the merge follows the merge rule P9 of 4ca. Tests run on the PC only for touched files, one at a
  time through `bash scripts/db-lock.sh run -- ...`; the full suite on CI.

### F. Live, after merge (orchestrator with the person; throwaway PRs `chore/9z-...`, never merged)

Throwaway PRs (AC23, AC24) and the reopened PR #32 (AC25) are **drafts** for as long as they can show a green
`merge-gate` (opened as draft, or converted to draft right after reopening and before labeling), and each is closed
right after its record is written (threat model F7; `gate.yml` has no draft filter, so the ACs are unaffected).

- [ ] **AC23 (no Actions `merge-gate` any more):** Given a throwaway draft PR opened after the merge, with valid fake gate
  files for task `9z`, Then `gh api repos/{o}/{r}/commits/<head>/check-runs?filter=all` lists a check `gate-run` from
  app 15368, an App check `merge-gate` from app 6043332 (`gate-check: PASS` with the label where needed), and **no**
  check named `merge-gate` from app 15368; `required_status_checks` still pins `merge-gate` to 6043332 (read back).
  After deleting one fake gate file (new push), the App check is `failure` and `mergeable_state` is `blocked`. Then
  close the PR.
- [ ] **AC24 (the cancel race, repeated):** On a throwaway draft PR that changes a protected path, the person labels and
  unlabels within about 5 seconds (as 4ca AC33). Record the runs, which one was cancelled, and every App check on the
  Head with `filter=all` (id, status, conclusion, `external_id`). If a check was left `pending` by a cancelled run, record
  whether it has a Sibling, and the person relabels: with a Sibling, the new run's App check is `success`,
  `gate-check: PASS`; without one (cause (a)), the expected result is `another run is still open` (fail closed, threat
  model F9), not a failure of this AC; in both cases the leftover check is unchanged (still `in_progress`, same
  `external_id`). Up to 5 tries; if no leftover `pending` check appears in 5 tries, record that and AC25 is the proof.
  Close the PR right after the record is written.
- [ ] **AC25 (the live 4ca case, if the branch still exists, Q4):** Reopen PR #32 (head `cf14529`, which still carries
  the stuck check 144536096001 `47185444352.1.pending` and its Sibling 144536399386) and convert it to draft before
  labeling; with the label on, the new run's App check on `cf14529` is
  `success`, `gate-check: PASS` (where 4ca's run 47186139298 got `another run is still open`), and 144536096001 is
  unchanged. Then close PR #32 again right away. If the judge doesn't say PASS for another reason (e.g. stale fake gates), record
  the reason; the AC then needs AC24's proof.
- [ ] **AC26 (bootstrap after merge):** the person runs `bash scripts/bootstrap-check.sh` on the PC: the AC18/AC19
  PASS lines of 4ca (`required check merge-gate comes from a GitHub App (app id 6043332)`, environment) and no new FAIL.

## Security rows that apply

From `rules/security-baseline.md` (security confirms in Design). This changes the merge-approval control itself
(ORCHESTRATOR 3a): a wrong "ignore" decision could let an older or concurrent read's verdict count.

- [ ] Merge-gate bypass (L11 S14, 4ca T5/T6, not a numbered row): AC1-AC4, AC8-AC13, AC23-AC25. The fix may only turn
  a false `failure` into the correct verdict of the run that judged; it must never let a check of another run be set
  to `success`, and an unknown run state stays `pending` (fail closed).
- [ ] Token scope in a privileged job: the new `actions: read` on the report job's `GITHUB_TOKEN` (AC13); the App
  token's scope unchanged.
- [ ] Untrusted input into a privileged job: the runs lookup takes the run id from `external_id` (written only by our
  code, read from the API, regex-checked, AC11); nothing PR-derived is added to the report's log or requests.
- [ ] Row 13 (secrets): unchanged from 4ca; no new secret, the key is not touched. Abuse tests of 4ca (AC3, AC4, AC9,
  AC13) still pass.
- Security writes `specs/4cb/threat-model.md` (AC14) before the build: confirm or tighten the "Finished run"
  definition, the AC9 PATCH, and the R4 wording of AC15. Done 2026-12-04; findings F1-F8 are folded into this brief
  (Goal, Definitions, AC1, AC8-AC13, AC15, AC23-AC25, Q4, P6b; F9 in AC24; F10 is a note on GitHub's "latest check
  counts" rule, residual R7). Security re-reads the brief before the build.

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed (AC20, AC21,
`tasks/4cb/live-checks.md`).

```
# devops-cicd (build)
.github/workflows/gate.yml
scripts/gate-report.sh
scripts/gate-check.sh
scripts/bootstrap-check.sh
# qa-test (fixture tests, static checks)
tests/integration/**
# security (Design)
specs/4cb/threat-model.md
```

**Protected-path note:** `.github/**` and `scripts/**` are protected: the person's `framework-change-approved` label after
the last push that changes them (agents never add it). This PR is judged by main's gate at `2ba244c` (App check), so its
changed `gate.yml` must stay `pull_request_target`-only (exempt case (b)) and must grant no write scope (B2; `actions:
read` is allowed). If this PR's own head gets a stuck `pending` App check before merge (main's code doesn't have the
fix yet), the cure is an empty commit (no re-label needed).

**Out of scope:**

- Changing the App, the key, the environment, the variable, branch protection, labels or the Actions policy (the
  person's, AGENT_RULES 18a). Agents make no settings or label changes.
- `ci.yml` (its comment naming `merge-gate` stays, AC3) and `drift.yml`.
- Completing or deleting ignored checks of other runs (they stay as they are, AC12), and any change to the order key,
  the 4ca titles other than AC18, or the 1970 fallback (G2).
- A B4 rule for remote reusable workflows (Q3 default: documentation only, AC19).
- Dropping gate.yml's S14-A exemption now that it has no reserved job (possible later; not needed).
- `ORCHESTRATOR.md` 3a and `tasks/lessons.md` L11 wording (Q5).
- Deleting the PR #32 branches (the person's, Q4).

## Inputs

- `.github/workflows/gate.yml`, `scripts/gate-report.sh` (sections 2 and 4: own check, order loop),
  `scripts/gate-check.sh` (header residuals R1-R6, B2, exempt gate file), `scripts/bootstrap-check.sh` (`[merge-gate]`)
  on main `2ba244c`.
- `tasks/4ca/TASK_BRIEF.md` (Definitions, AC10-AC12, AC14, "Follow-up 4cb", P6, P7, P9, devops-cicd contract for the
  report's interface and stub format), `specs/4ca/threat-model.md` (T5, T6, R4), `specs/4ca/security-gate.md` (G3,
  section 8: the R4 wording and the conditions for both fixes), `specs/4ca/review.md` (findings 3, 5, 6, 7, 9),
  `/mnt/project-files/4ca/live-checks.md` (AC33: runs 47185444352, 47185471156, 47186139298; checks 144536096001,
  144538584496).
- Tests: `tests/integration/gate-app.test.ts`, `gate-spoof.test.ts` (`GATE_4CB`, `BASE_4CA`), `gate-check.test.ts`,
  `gate-yml.ts` (`JUDGE_JOB`), `verify-fixes.test.ts`, `drift-workflow.test.ts`.
- GitHub docs (devops-cicd, at build time): `GET /repos/{owner}/{repo}/actions/runs/{run_id}` (fields `path`, `event`,
  `status`, `run_attempt`; the `actions: read` permission it needs for `GITHUB_TOKEN`).

## Destructive change?

- [x] No (a workflow job rename, two scripts' logic and headers, tests, `tasks/**`; no data, no production, no setting).
  Note: after this merges, re-pinning `merge-gate` to GitHub Actions locks `main` (P6b).
- [ ] Yes

## Open questions (defaults apply unless the person says otherwise)

- **Q1 (both R4 fixes in this task):** **Default:** yes, both, with all of security's conditions (AC8-AC14).
  Alternative: only the own-prefix fix (AC8/AC9; no new token scope); then a cancelled `gate-open` (the live case)
  still blocks the head until a new push.
- **Q2 (rollback after the rename, P6b):** after 4cb there is no one-setting rollback. **Default:** accept P6b below
  (fix the App first; as a last resort the person temporarily removes `merge-gate` from the required checks to merge a
  revert of 4cb, then pins it to GitHub Actions). Alternative: keep phase 2 (don't merge the rename part) longer.
- **Q3 (remote reusable workflows, nit 9):** **Default:** documentation in R2 only (AC19). Alternative: B4 also FAILs a
  changed workflow whose job `uses:` a reusable workflow from another repository (small code change, more fixtures).
- **Q4 (PR #32 branches):** `chore/9z-live-4ca` (`cf14529`) and `test/9z-side` (`2ba244c`) still exist although the
  4ca record says deleted. **Default:** the person deletes `test/9z-side` now and keeps `chore/9z-live-4ca` until AC25
  has run (it is the only head with the real stuck check), then deletes it. PR #32 is a draft whenever it is open (F7).
  Alternative: delete both now; AC24 alone is the live proof.
- **Q5 (ORCHESTRATOR 3a, L11):** 3a still describes `merge-gate` as the check "from `.github/workflows/gate.yml`",
  which stays true (the App check is posted by gate.yml) but doesn't mention the App pin. **Default:** not in this PR;
  the orchestrator proposes the 3a/L11 wording to the person after AC23 (ORCHESTRATOR.md is a protected framework file).

## Handoff notes for others

- **security:** write `specs/4cb/threat-model.md` before the build (AC14); re-read this brief and say if the "Finished
  run" definition or AC9 needs tightening.
- **devops-cicd:** write a "contract for qa-test" Handoff entry before the build: the env name of the report's
  `GITHUB_TOKEN`, the exact runs-lookup call and its `--jq` output format for the stub, the PATCH of AC9, the new titles.
  Keep every 4ca behaviour not named here. `gh api` with explicit `--method`.
- **qa-test:** fixtures with a stub `gh` that records each call and which token it carried (AC13); the live case of
  AC10 verbatim; every AC11 case; update `GATE_4CB`/`JUDGE_JOB` (AC4, AC5) without weakening anything.
- **code-reviewer:** diff `tasks/4ca/live-checks.md` against the project file (AC20); read every PATCH in
  `gate-report.sh` (AC12).
- **orchestrator:** AC20/AC21 on this branch (`tasks/**`), then the live ACs after merge with the person, recorded in
  `tasks/4cb/live-checks.md`. The L11 update planned in 4ca ("after AC34") is still open (Q5).
- **git-release / whoever merges:** merge rule P9 of 4ca, unchanged (it reads `gate.yml` runs, not the job name).

### The person's steps (plain words)

- **Before the build:** answer Q1-Q5 if you want something other than the defaults. Delete the branch `test/9z-side`
  when you like; keep `chore/9z-live-4ca` until the orchestrator says AC25 is done (Q4).
- **The 4cb PR:** add the `framework-change-approved` label after the last push that changes `.github/**` or
  `scripts/**` (the orchestrator tells you when); re-label after any later such push. If the PR's App check says
  `another run is still open` while the gate run is green, tell the orchestrator: an empty commit clears it (this PR is
  still judged by the old code). Merge only by the merge rule P9.
- **After merge:** keep every throwaway PR and the reopened PR #32 as a draft while it can be green, and close it
  right after its record (F7). Label/unlabel on the throwaway PR when the orchestrator asks (AC24, about 5 seconds apart, up to 5
  times); reopen-and-label PR #32 or let the orchestrator do it (AC25); then delete `chore/9z-live-4ca`. Run
  `bash scripts/bootstrap-check.sh` once (AC26).
- **P6b (replaces 4ca's P6 once 4cb is merged).** Switching `merge-gate`'s source back to "GitHub Actions" now **locks
  `main`**: no workflow job posts an Actions `merge-gate` check any more. If the App is broken: (1) fix it first: App
  installed on `AutomationTest`, `GATE_APP_ID` and the key secret in the `merge-gate` environment (P3/P4; P8 if the key
  may be exposed; if the key may be exposed, delete it first, 4ca F13, before anything else); (2) only if it can't be
  fixed and a change must land: tell the orchestrator; it prepares a revert PR of 4cb. Before you remove `merge-gate`
  from the required checks, make sure no open PR has auto-merge enabled. Then temporarily remove `merge-gate` from the
  required checks (Settings > Branches > `main`) and merge **only** that revert PR, once `verify`, `db-check` and
  `secrets` are green and its gate result is green by the P9 lookup of 4ca (`gate.yml` runs with
  `event=pull_request_target`, latest run for the revert PR's head `completed`/`success`). Never judge it by a check
  named `gate-run`: any PR workflow can post one. Right after that one merge, add `merge-gate` back with the source
  "GitHub Actions" (never "Any source"), then run `bash scripts/bootstrap-check.sh` (its App-pin line FAILs in that
  state, which is expected) and tell the orchestrator, so P5 is redone once the App is fixed. That is 4ca's phase-2
  rollback state (the S14 spoof risk is open again until P5 is redone). Never leave `merge-gate` off the required
  checks longer than that one merge (threat model F6, residual R8).

---

## Handoff (each role appends; never delete earlier entries)

### product-spec, 2026-12-04

- **Changed:** `tasks/4cb/TASK_BRIEF.md` (new).
- **Verified:** read `roles/product-spec.md`, `ORCHESTRATOR.md`, `templates/TASK_BRIEF.md`, `tasks/4ca/TASK_BRIEF.md`
  (transition, AC10-AC12, AC14, Follow-up 4cb, P6, P7, P9, Handoffs), `specs/4ca/threat-model.md`,
  `specs/4ca/security-gate.md` (G3, section 8), `specs/4ca/review.md` (findings 3-9, re-review),
  `/mnt/project-files/4ca/live-checks.md`, `gate.yml`, `gate-report.sh`, the `gate-check.sh` header, the
  `bootstrap-check.sh` `[merge-gate]` block and the tests that name the judge job, all at `2ba244c`. Read-only
  `git ls-remote`: `chore/9z-live-4ca` at `cf14529` and `test/9z-side` at `2ba244c` still exist (the record says
  deleted; AC20 corrects it).
- **Left to do:** the person's answers to Q1-Q5 (defaults otherwise); security Design note (AC14); build; tests;
  AC20/AC21; gates; after merge AC23-AC26.
- **Next role must know:** 26 ACs (AC1-AC22 in the PR, AC23-AC26 live). The ignore rule must fail closed on every
  lookup problem (AC11) and never write an ignored check (AC12). The 4cb PR is judged by `2ba244c`'s gate, which still
  has R4, so a stuck `pending` on this PR's own head needs an empty commit.

### product-spec, 2026-12-04 (security findings folded in)

- **Changed:** `tasks/4cb/TASK_BRIEF.md`: threat model F1-F8 folded in. Goal (causes (b), (c) cured, (a) residual);
  Definitions (Leftover own check exact key; new Pending candidate and Sibling; Finished run needs a Sibling and a
  fully validated answer; Ignored check's Sibling ordered normally); AC1 (F8 static); AC8, AC9 (F4); AC10 (live
  fixture with Sibling 144536399386); AC11 (+AC11a-c, F1/F2); AC12 (F5 static); AC13 (+AC13a-d, F3); AC15 (F1);
  AC23-AC25 and Q4 (drafts, F7; F9 in AC24); P6b (F6). AC numbering unchanged; new items are sub-items.
- **Verified:** read `specs/4cb/threat-model.md` in full (sections 1-9, F1-F10, fixtures 1-38).
- **Left to do:** security re-reads the brief before the build (threat model section 8); devops-cicd's contract for
  qa-test names `RUNS_READ_TOKEN` and the lookup `--jq` of AC11b.
- **Next role must know:** an other-run `pending` check is ignored only with a completed same-run, same-attempt
  Sibling on the Head **and** a finished lookup; cause (a) stays `another run is still open`.

### product-spec, 2026-12-04 (security re-read G1-G6 folded in)

- **Changed:** `tasks/4cb/TASK_BRIEF.md`, wording from `specs/4cb/threat-model.md` section 10: G1 (Sibling `head_sha`;
  AC9 listing `--jq` with 6 fields, other counts malformed), G2 (six allowed `status` values; AC11b `foo` fixture), G3
  (AC12 static test over non-comment `gh api` calls), G4 (`run_attempt` >= key attempt; AC11b fixture), G5 (AC13b
  `--paginate` only on the runs lookup), G6 (Sibling and AC11a malformed time via `TIME_RE`). AC numbering unchanged.
- **Next role must know:** security re-checks only these lines; the build waits for `Brief re-read: OK`.

### devops-cicd, 2026-12-04 (build; contract for qa-test)

- **Changed:** `.github/workflows/gate.yml`, `scripts/gate-report.sh` (`69f7a01`); `scripts/gate-check.sh` (header
  only, no code), `scripts/bootstrap-check.sh` (`72186a4`); existing tests made to follow the rename and the new
  listing format (`f3d0c76`, below); AC20/AC21 in `tasks/4ca/**` (`d303007`). `ci.yml`, `drift.yml` untouched.
- **gate.yml:** judge job id `gate-run` (no `name:`, steps unchanged except the read step's header parsing, AC16);
  `gate-report`: `needs: [gate-open, gate-run]`, `permissions:` exactly `contents: read`, `actions: read`; its report
  step env gains `RUNS_READ_TOKEN: ${{ github.token }}` (last entry) and reads `needs.gate-run.*`. `github.token`
  now appears twice in the file: the judge's read step (`GH_TOKEN`) and this `RUNS_READ_TOKEN`. AC16: the read step's
  `sed '/^$/q'` pipelines are replaced by `awk` filters that read all input; a failure of either pipeline, no `Date`,
  or a `Date` that `date -d` can't parse all end in the existing `::error::could not read the PR's current base branch
  or GitHub's server time ...` line, exit 1 (the old step exited silently under `-e` on an unparsable `Date`). The
  `BASE_READ` snippet anchors of gate-app.test.ts (`if ! base=$(gh api --method GET --include` ... `echo
  "read_time=$read_time" >> "$GITHUB_OUTPUT"`) are unchanged.
- **Env names for the gate-report.sh fixtures:** `GH_TOKEN` = App token (every check-runs call); `RUNS_READ_TOKEN` =
  workflow token (runs lookup only). The script copies `RUNS_READ_TOKEN` into a shell variable and `unset`s it, so no
  child process (gh included) ever has `RUNS_READ_TOKEN` in its environment; the lookup alone runs as
  `GH_TOKEN="$RUNS_TOKEN" gh api ...`. Stub: record `GH_TOKEN` at call time and compare it with the two fake values
  (generate both at run time, split literals, as `FAKE_TOKEN` today). Unset or empty `RUNS_READ_TOKEN`: no lookup,
  every candidate stays pending (`not finished: no workflow token`), no exit 1 for that reason. The existing
  `report()` env filter keeps `RUNS_READ_TOKEN` out unless a fixture sets it, so all 4ca fixtures run with no lookup.
  Other inputs unchanged (`GATE_APP_ID`, `PR_HEAD_SHA`, `OPEN_CHECK_ID`, `JUDGE_*`, `GITHUB_*`).
- **Calls, in order** (all `gh api` with explicit `--method`; `<repo>` from `GITHUB_REPOSITORY`):
  1. `GET repos/<repo>/check-runs/<OPEN_CHECK_ID>` (unchanged, 4ca). 2. `POST repos/<repo>/check-runs` (unchanged).
  3. `GET --include rate_limit` (unchanged; only without a valid judge read time; AC17 parsing by `awk`).
  4. **Listing, every verdict:** `api --method GET --paginate
     repos/<repo>/commits/<head>/check-runs?check_name=merge-gate&filter=all&per_page=100 --jq '.check_runs[] |
     [(.id|tostring), ((.app.id // "")|tostring), (.name // ""), (.head_sha // ""), (.status // ""),
     (.external_id // "")] | @tsv'`. Stub prints one line per check:
     `<id>\t<app.id>\t<name>\t<head_sha>\t<status>\t<external_id>\n` (empty fields allowed, e.g. `9100\t\tmerge-gate\t...`).
     A non-empty line without exactly 6 tab-separated fields is malformed (success verdict: `another App check can't be
     ordered`; never a Sibling or leftover). Listing error: success verdict -> `could not list the head's App checks`,
     exit 1 (4ca); other verdicts -> `::warning::gate-report: could not list the head's App checks; leftover checks of
     this run attempt are not marked`, own check still completed with its verdict and exit code.
  5. **Runs lookup** (success verdict only; only for a pending candidate that has a Sibling in the listing; at most once
     per run id; at most 10 run ids; listing order; no `--paginate`, no retry): `api --method GET
     repos/<repo>/actions/runs/<run id> --jq '[(.id|tostring), .path, .event, .status, (.run_attempt|tostring)] |
     @tsv'`, with `GH_TOKEN` = the `RUNS_READ_TOKEN` value. Stub prints one line
     `<id>\t<path>\t<event>\t<status>\t<run_attempt>`; a non-zero stub exit (404, 403, 500, network) is "lookup
     failed"; gh's stderr is discarded (`2>/dev/null`), never re-echoed. Accepted only if: output non-empty, one line,
     exactly 5 fields, field 1 == the asked id, path == `.github/workflows/gate.yml`, event == `pull_request_target`,
     status in {`requested`, `queued`, `in_progress`, `waiting`, `pending`, `completed`}, run_attempt
     `^[1-9][0-9]{0,8}$`; then finished iff `10#run_attempt >= 10#attempt` and (`completed` or `10#run_attempt >
     10#attempt`). Note: the current STUB in gate-app.test.ts has no route for `/actions/runs/` (it exits 98, which the
     script reads as "lookup failed"); add one before the `/check-runs/` route.
  6. `PATCH repos/<repo>/check-runs/<MY_ID>` (own check, unchanged fields).
  7. **Leftover PATCH (AC9)**, after 6, at most 5, listing order: `api --method PATCH repos/<repo>/check-runs/<id>
     --silent -f conclusion=failure -f external_id=<own prefix><key time> -f output[title]=replaced by check <MY_ID>
     -f "output[summary]=This run attempt's verdict is on App check <MY_ID>. Run: <run URL>"` (no `status`, `name`,
     `head_sha`, `details_url`, `output[text]`). Only for a listed row with numeric id != MY_ID, app.id ==
     GATE_APP_ID, name `merge-gate`, head_sha == the head, external_id exactly `<run>.<attempt>.pending`. Error ->
     `::warning::gate-report: could not mark the leftover App check <id> of this run attempt as failure`, exit code
     unchanged. Log on success: `gate-report: leftover App check <id> of this run attempt marked failure (replaced by
     check <MY_ID>)`.
- **Order decision (success verdict only), per listed row:** another app -> skip; id == MY_ID -> skip; external_id
  exactly `<own prefix>pending` -> skip (only app.id is checked for the skip; name/head are also required for the
  PATCH); `^([1-9][0-9]{0,19})\.([1-9][0-9]{0,8})\.pending$` -> candidate: no Sibling -> pending (no lookup made);
  Sibling + finished -> ignored; else pending; any other key ending in `.pending` -> malformed; time keys as in 4ca
  (Siblings included, so a Sibling newer than or equal to our read gives `superseded by a newer run`); anything else
  malformed. Title priority unchanged: pending > newer > malformed. Sibling = row with app.id == GATE_APP_ID, name
  `merge-gate`, head_sha == the head, status `completed`, external_id `<run>.<attempt>.` + a `TIME_RE` time.
- **Log lines for candidates (AC13c; fixed words, validated numbers only):** `gate-report: pending App check of run
  <id> attempt <a>: finished (ignored, never changed)` or `...: not finished: <reason>`, reason one of `no completed
  check of that run attempt on the head`, `no workflow token`, `lookup limit reached`, `lookup failed`, `answer
  malformed`, `answer is about another run`, `another workflow`, `another event`, `status unknown`, `run_attempt
  malformed`, `run_attempt lower than the key's`, `run still open`. The raw `path`/body is never printed.
- **Titles (AC18):** a non-success judge result with no valid output (any of attempt, read time, output invalid) ->
  `gate output missing (judge job: <result>, see the gate-run log)` (so `cancelled`/`skipped`/`failure` without output
  get it; `cancelled` with a valid output keeps `gate did not run (judge job: cancelled)`); its Summary gains the line
  `The judge job gave no valid output: the reason is in the gate-run job's log of the linked run.` Success without
  output keeps `gate output missing`. All other 4ca titles unchanged; new leftover title `replaced by check <id>`.
- **Static (AC12):** non-comment `gh api` calls in gate-report.sh, continuations joined: 7 (GET open, POST, GET
  rate_limit, GET listing, GET runs, PATCH own, PATCH leftover); the only `actions/` call path is
  `"repos/$REPO/actions/runs/$id"` with `--method GET`; `$id` comes only from the strict candidate regex.
- **Existing tests I changed (qa-test please review, AC5):** `gate-yml.ts` `JUDGE_JOB = "gate-run"`;
  `gate-app.test.ts`: needs/env list/permissions (+`actions: read`, +`RUNS_READ_TOKEN`), `listOf` emits 6 fields
  (name `merge-gate`, the head, status `in_progress` for `.pending` keys else `completed`), the failure-verdict
  "no listing" asserts became "no `actions/` call" (AC9 lists on every verdict), AC18 titles in 4 rows, `gh api`
  count 5 -> 7, and the "open job's id not a number/empty/missing" case now asserts the AC9 leftover PATCH;
  `gate-check.test.ts` AC24: `github.token` count 2, the second only as `RUNS_READ_TOKEN` in the report step;
  `gate-spoof.test.ts`: `GATE_4CB` is the real `WF_GATE` (throws unless it has `gate-run` and no `merge-gate` job), copies
  of this gate.yml and non-exempt gate.yml variants now FAIL through B1 + B4 (the copy of `491996d`'s gate.yml still
  FAILs as reserved job id `merge-gate`), AC17 header test follows AC7 (old "after a rollback ... (P6), they stay open"
  must be absent). Local runs: gate-app 108/108, gate-check 85/85, gate-spoof 308/308, verify-fixes 223/223.
- **Left to qa-test:** every section-6 fixture (1-35) of `specs/4cb/threat-model.md`, the runs route and token recording
  in the stub, and the AC4/AC6 comparisons against `2ba244c` (the existing ones use `491996d`).
- **Next role must know:** `bash -n` clean on the three scripts; no new dependency. If this PR's own head gets a stuck
  `pending` App check (main's 2ba244c code still has R4), the cure is an empty commit.

### qa-test, 2026-12-04 (tests for AC1-AC19; threat model section 6 fixtures 1-35, section 10 G1-G6)

- **Changed:** `tests/integration/gate-app.test.ts` (+179 tests: section D), `tests/integration/gate-spoof.test.ts`
  (+8, AC4 against `2ba244c`), `tests/integration/verify-fixes.test.ts` (+8, AC6 against `2ba244c`). No script, workflow
  or other file changed.
- **Stub:** `GET repos/<repo>/actions/runs/<id>` is a real route (answers `runs-<id>.out/.err[/.rc]`; none -> exit 97,
  a failed lookup); per-id answers (`patch-<id>.err` fails one PATCH); every call records the token it carried (`GH_TOKEN`
  at call time, mapped to the fake App or workflow token, both random at run time) and whether `RUNS_READ_TOKEN` was in
  gh's environment. `report()` drops an inherited `RUNS_*` variable. `expect4cb` runs on every 4cb fixture: AC12/F5 (no
  POST but creation, no PATCH except own and AC9 leftover, never `success` on a leftover), AC13/F3 (workflow token only
  on `GET actions/runs/<id>` with the AC11b `--jq` and no `--paginate`, App token on every other call), AC13b (one
  lookup per run id, at most 10), AC13c/TM31 (fixed log words, no raw answer value, no token).
- **Fixture map** (test names in `gate-app.test.ts` start with `TM<n>` unless noted):
  1 `TM1` x4 (AC1/AC3 ids and names in all workflow files, needs, F8 judge job, S14-A set) + "AC1 (F8): nothing 4cb adds
  ... approval"; 2 `TM2` x3 (workflow head, gate-open, gate-run and gate-report line by line against `2ba244c`);
  3 `TM3`; 4 `gate-spoof.test.ts` describe "gate-check.sh judging this PR's gate.yml against main at 2ba244c (task 4cb
  AC4)" (6 tests, each under this PR's and `2ba244c`'s gate-check.sh: exempt, 3 triggers, `actions: write`, `write-all`,
  S14-A `merge-gate`/`gate`/`Gate`, `gate-run` not reserved); 5 `verify-fixes.test.ts` describe "bootstrap-check
  [merge-gate] after the rename (task 4cb AC6)" (15368 fix text; other fix lines as at `2ba244c`; the 6 scenarios: every
  line, order and exit code identical except that one fix line); 6 `TM6` x4 + "AC13/AC19: gate-check.sh's code ... is
  unchanged from 2ba244c"; 7-28 `TM7`-`TM28` (TM21: 49 lookup answers incl. G2 `foo`, plus the G4 case; TM18: 12
  non-Siblings incl. G6 malformed time and G1 other head; TM22: 6 malformed keys + 2 boundary keys); 29 `TM29` x2;
  30 `TM30` x2 + "AC13a/AC13b (static)" (G5) + "AC9 (G1): the listing ... 6-field @tsv"; 31 `TM31` + `expect4cb` in
  every fixture; 32 `TM32` (64 KiB headers, no/bad Date, `awk`/`tr` failing, all under `bash -e -o pipefail`);
  33 `TM33` x2; 34 `TM34` x9; 35 the four existing suites pass. Not covered here: 36-38 (live, after merge).
- **Verified (local, one file at a time via `scripts/db-lock.sh`):** gate-app 287/287, gate-spoof 316/316,
  verify-fixes 231/231; `tsc --noEmit` and eslint clean on the three files. Mutation check (each reverted, script
  unchanged in git): dropping the Sibling rule fails 16 tests, the answer `.id` check 3, the AC9 app/name/head check 5,
  the lower-`run_attempt` rule (G4) 2.
- **Bugs found:** none; every section-6 fixture passes against the build at `f5d3014`.
- **Notes for code-reviewer:** (1) AC13a's text has `GH_TOKEN="$RUNS_READ_TOKEN" gh api ...`; the script copies the
  value into `RUNS_TOKEN`, unsets `RUNS_READ_TOKEN` and calls `GH_TOKEN="$RUNS_TOKEN" gh api ...`. Same per-call use,
  never exported, and gh never sees `RUNS_READ_TOKEN` (fixture-checked); the static test accepts a copy assigned only from
  `RUNS_READ_TOKEN`. (2) devops-cicd's changes to existing tests (`f3d0c76`) read as forced by the brief: the
  failure-verdict "no listing" asserts became "no runs lookup" (AC9 lists on every verdict), the AC18 titles, and the
  gate.yml-copy fixtures now FAIL through B1 + B4 (a copy of 4c's gate.yml still FAILs as reserved job id).
- **Left to do:** security gate, review, CI; live AC23-AC26 after merge.

### orchestrator, 2026-12-04 (DONE)

- **Merged:** PR #33 as 0554ada (security gate PASS, review APPROVE, App `merge-gate` green from a gate.yml
  `pull_request_target` run on the final head, checked before the person merged).
- **Live checks:** AC23-AC26 all pass; the record is `tasks/4cb/live-checks.md`.
  - AC23: draft PR #34; only `gate-run` from app 15368, the App check from 6043332; removing a gate file gave failure
    and `blocked`.
  - AC25: PR #32 reopened as draft; the new run gave `success`, `gate-check: PASS` on cf14529 where 4ca got `another run
    is still open`; stuck check 144536096001 unchanged.
  - AC24: 1 try on draft PR #35, no leftover `pending` check (the cancelled run completed its own check); stopped after
    1 try because AC25 already proved the fix live (deviation from "up to 5 tries").
  - AC26: bootstrap-check on the PC, PASS 36/36.
- **Throwaway PRs #34 and #35** and PR #32 are closed, never merged. Their branches `chore/9z-live-4cb`,
  `chore/9z-race-4cb`, `chore/9z-live-4ca` and `test/9z-side` can be deleted by the person (the proxy refuses branch
  deletes from the agent machine).

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
