# Task 4ca: the `merge-gate` check comes from a GitHub App the person owns

| Field | Value |
|-------|-------|
| State | SPEC_READY |
| Owner role | devops-cicd (build: `.github/workflows/gate.yml`, `scripts/gate-check.sh`, `scripts/bootstrap-check.sh`, optional new `scripts/gate-report.sh`); qa-test (tests: `tests/integration/**`) |
| Branch | `ci/4ca-github-app-gate` |
| Worktree | `../wt-4c-app-devops-cicd` (build), `../wt-4c-app-qa-test` (tests, same branch) |
| Depends on | 4c (PR #21, merged), 4ed (repo Actions policy for `gate.yml`), 4g (PR #30, merged); base `origin/main` at `491996d` |

## Request

Plan row 4c and step 8 (`tasks/4/PLAN.md`): "a small GitHub App posts the `merge-gate` check run and branch protection
pins the required check to that app's id (workflows can't imitate it; the person creates the app and stores its key as
an environment secret)". The person's decision `tasks/decisions/2026-11-25-4-step4-choices.md` item 1: stopgap first
(4c, done), "then the GitHub App approach". Orchestrator, 2026-12-03: the `merge-gate` required check can only come from
a GitHub App the person owns; branch protection pins `merge-gate` to that App's id, so a workflow job named
`merge-gate` (S14, `tasks/lessons.md` L11) or any other actor can't satisfy it.

Why it matters now: on main today every required check, `merge-gate` included, is pinned to app id **15368 (GitHub
Actions)** (read with `gh api .../branches/main/protection/required_status_checks` on 2026-12-03). Any workflow job
named `merge-gate`, or any workflow with `checks`/`statuses` write, posts from that same app. The 4c live check AC30
(`tasks/4c/live-checks.md`) found that GitHub did not count a later green spoof job **in that case**, but both checks
came from app 15368, so the pin gave no protection; the 4c stopgap only makes the spoof visible and red. The AC25
residuals of 4c (another branch's gate, a status posted by a workflow not at the head, re-runs of old gate runs) stay
open until the check source is pinned to an App.

## Goal

After this task and the person's switch of branch protection, a PR into `main` is mergeable only when the GitHub App
`automationtest-merge-gate` (owned by the person, installed only on this repository) has posted a successful
`merge-gate` check run on the PR's current head commit, as the result of main's `gate.yml` judging that commit. A job,
check run or commit status named `merge-gate` from any other source no longer counts. Main stays mergeable during the
whole switch, and the person can roll back with one settings change until the follow-up task (4cb) merges.

## The transition (chosen order, and why)

Three phases. Only the person changes settings; agents never do (AGENT_RULES 18a).

1. **Phase 1, this PR.** `gate.yml` keeps the job that runs `gate-check.sh` under its current job id **`merge-gate`**
   (it still produces the GitHub Actions `merge-gate` check that branch protection requires today) and **adds** jobs
   that mint an App token and post an App check run named `merge-gate` on the PR head, with the same verdict. The App
   jobs never decide the Actions check: if the App isn't set up or fails, the workflow run is red but main stays
   mergeable exactly as today. This PR is itself judged by main's current gate (`pull_request_target` runs main's copy),
   so nothing about its own merge changes.
2. **Phase 2, the person, after merge.** The person sets up the App (can be done before merge too), the orchestrator
   proves on a throwaway PR that both `merge-gate` checks appear and agree (AC27), then the person switches the
   required check's source from GitHub Actions to the App (one settings change). Then the live spoof ACs run (AC28-AC33).
   Rollback while phase 2 lasts: switch the source back to GitHub Actions; the Actions job still exists.
3. **Phase 3, follow-up task 4cb (separate small PR, after AC28-AC33 pass).** Rename the job `merge-gate` to
   `gate-run` so no workflow job reports a `merge-gate` check at all. That PR is judged by the App check, which works by
   then. Its ACs are listed under "Follow-up 4cb" below so its brief can be copied from them.

Rejected orders:

- **Switch protection before this PR merges:** this PR (judged by main's old gate, which posts no App check) could never
  get an App `merge-gate`, and "Do not allow bypassing" is on: main would be locked until the person undoes the switch.
- **Rename the job in this PR (old job name gone at merge time):** from the merge until the person's switch no PR can
  merge (fail closed, acceptable), but if the App then doesn't work, a fix PR can't merge either: neither source
  produces a green `merge-gate`, and the only way out is the person loosening branch protection (a gap). Phase 1 keeps a
  working source the whole time and lets the App be proven live before anything depends on it.

## Definitions (used by every AC)

- **The App:** a GitHub App owned by the person's account, settings exactly as in "The person's steps" (P1). Its
  numeric **App id** is stored as the environment variable `GATE_APP_ID`, its private key (PEM) as the environment
  secret `GATE_APP_PRIVATE_KEY` (names are the default; devops-cicd may rename both, then every AC uses the new names).
- **The environment:** a GitHub environment named `merge-gate`, deployment branches "Selected branches and tags" with
  exactly one rule, the branch `main`; no required reviewers, no wait timer. Only jobs whose run ref is `main` can use it.
- **App check:** a check run named exactly `merge-gate` whose `app.id` equals the App id. **Actions check:** a check run
  named `merge-gate` from app 15368 (a workflow job). **Head:** the PR head SHA the run judged (payload `head.sha`,
  pinned by the existing "Fetch PR head" step).
- **Gate jobs** (job ids are devops-cicd's choice except where an AC names one; none may be `merge-gate`/`gate` other
  than the existing job, and none may contain the text `merge-gate` other than the existing job id):
  - **open job** (e.g. `gate-open`): uses the environment, mints a token, creates the App check on the head in status
    `in_progress` and passes its id on. Starts at once (no `needs`).
  - **judge job**: the existing job `merge-gate` (phase 1 job id unchanged). Runs `gate-check.sh` exactly as today; has
    no `environment:` and never sees the App key or an App token; does not `need` the open job.
  - **report job** (e.g. `gate-report`): `needs` both, runs `if: always()`, uses the environment, mints a token, and
    completes the App check with the verdict.
- **Verdict:** `success` only when the judge job's result is `success` **in the same run attempt** and its recorded
  gate-check output ends with the line `gate-check: PASS`; `failure` in every other case (judge failed, cancelled,
  skipped, timed out, output missing or from an earlier attempt).
- **Read time:** a time recorded by the run before it reads the PR's labels and base (GitHub server time from an API
  response `Date` header, or the runner's UTC clock; devops-cicd's choice, stated in the interface entry).
- **Summary:** the App check's `output`: title `gate-check: PASS` / `gate-check: FAIL` / a short reason
  (`gate did not run`, `stale attempt`, ...), and a text containing the run URL, the read time, the head SHA, and the
  gate-check `PASS`/`FAIL` lines, with control characters removed, inside a fenced code block that the content can't
  close, cut to at most 60,000 characters with a `(cut)` marker.

## Acceptance criteria

Static checks read `.github/workflows/gate.yml` (qa-test, as the 4b/4c static tests). Fixture tests run scripts with a
stub `gh` (or stub HTTP via `PATH`) in the OS temp dir, no network, no token. "Live" ACs run after merge on throwaway
PRs that are never merged (closed, branches deleted), recorded in `tasks/4ca/live-checks.md`.

### A. gate.yml: the App check (static)

- [ ] **AC1 (trigger and file unchanged):** Given the new `gate.yml`, Then its path is still exactly
  `.github/workflows/gate.yml` (the repo's Actions policy from 4ed allows `pull_request_target` for that path only),
  `pull_request_target` is its only trigger with the six types of 4c AC22, workflow-level `permissions` are still only
  `contents: read` and `pull-requests: read`, and the concurrency group and `cancel-in-progress: true` are unchanged.
- [ ] **AC2 (judge job unchanged, phase 1):** Given the new `gate.yml`, Then a job with id `merge-gate` exists, keeps
  every 4b/4c step and test (Only PRs into main, base checkout pinned with `persist-credentials: false`, head fetch and
  SHA pin, the read step, Gate), has no `environment:`, no `needs:`, no `secrets.` expression and no `vars.GATE_APP_`
  expression, and its pass/fail depends only on those steps. A failing or missing App setup cannot change its result.
- [ ] **AC3 (only two jobs touch the App):** Given the new `gate.yml`, Then exactly the open job and the report job
  declare `environment: merge-gate`; `GATE_APP_PRIVATE_KEY` and `GATE_APP_ID` appear only in those two jobs and only
  as inputs of the token step; neither job checks out or fetches the PR, runs anything from the PR, or interpolates a
  `github.event.*` value other than `pull_request.number` and `pull_request.head.sha` into a `run:` block (values go
  through `env:`). If the report job uses `scripts/gate-report.sh`, it comes from a checkout of the base (`main`), with
  no `ref:`, pinned action, `persist-credentials: false`.
- [ ] **AC4 (token, least privilege):** Given the token steps, Then each mints an installation token for this
  repository only (owner and repository set explicitly) with only `checks: write` requested; the action used is
  `actions/create-github-app-token` pinned to a 40-hex commit SHA with the version in a comment (default, see Q3), and
  the 4c AC32 "only actions/checkout" static test is updated to allow exactly that one extra action, only in those two
  jobs. The token is never echoed, written to a file, job output, artifact or summary, and is revoked when the job ends
  (the action's default; a script must call `DELETE /installation/token`). Each job sets `permissions: {}` or the
  workflow-level read scopes only (no `GITHUB_TOKEN` write scope anywhere).
- [ ] **AC5 (posted on the head, not the base):** Given a run, Then the App check is created on the Head (never
  `github.sha`, which is main's commit for `pull_request_target`), with `external_id` naming the run id and run attempt,
  and `details_url` the run's URL.
- [ ] **AC6 (pending first):** Given a run, Then the open job creates the App check in status `in_progress` before the
  judge job's read step can finish (no `needs`), so a newer event replaces an older green verdict with a pending one
  within the run's start-up time, not after the whole gate (narrows the window in AC21).
- [ ] **AC7 (verdict):** Given the judge job's result and output, Then the report job completes the App check opened by
  the same run with the Verdict of the Definitions and the Summary; the judge job passes its gate-check output and read
  time to the report job (job output or artifact, devops-cicd's choice) and the report job checks it came from the same
  `run_attempt`.

### B. Fail closed (fixture tests on the report logic, plus static)

The report logic (inline in gate.yml or `scripts/gate-report.sh`) is fixture-testable: given the judge result, the
judge output, the attempt numbers, the existing App checks on the Head (stub API answer) and the read time, it prints
the API calls it would make. devops-cicd writes the exact interface in a Handoff entry before the build.

- [ ] **AC8 (judge failed or didn't run):** Given the judge result `failure`, `cancelled`, `skipped` or a timeout, or
  `success` with output whose last line is not `gate-check: PASS`, or no output, Then the App check is completed
  `failure` (title names the reason) and the report job exits non-zero for every case except `failure` with a
  `gate-check: FAIL` output (a real FAIL is a verdict, not an error; the run is red from the judge job anyway).
- [ ] **AC9 (no token):** Given `GATE_APP_ID` empty or missing, `GATE_APP_PRIVATE_KEY` empty, a key that isn't a valid
  PEM, or the App not installed on the repository (each a static or fixture case of the step's failure), Then the job
  fails with `::error::could not get a GitHub App token for merge-gate (...)` naming which input is missing (never its
  value), the workflow run's conclusion is `failure`, and no App check is set to `success` by this run. Phase 1: the
  Actions `merge-gate` check is unaffected (AC2).
- [ ] **AC10 (open job failed):** Given the open job failed (no App check id), When the report job runs, Then it does
  not complete some other check: it either creates and completes its own App check with the Verdict (if it can mint a
  token) or fails (AC9). It never posts `success` without the judge's PASS of the same attempt.
- [ ] **AC11 (re-run of failed jobs only):** Given "Re-run failed jobs" where the judge job succeeded in attempt 1 and
  only the report job re-runs in attempt 2, Then the App check is `failure` with the title `stale attempt: re-run all
  jobs` (the labels and base were read in attempt 1). Given "Re-run all jobs", Then a fresh read and a fresh Verdict.
- [ ] **AC12 (latest read wins):** Given the Head already has an App check whose recorded read time is later than this
  run's, When this run reports, Then it does not change that check, completes its own App check (if it opened one) as
  `failure` with title `superseded by a newer run`, and exits 0. Given an App check with an earlier or equal read time,
  Then this run's verdict is written. Fixture cases: newer exists, older exists, equal, none, malformed `external_id`
  or read time on an existing check (treated as newer: never overwritten, this run reports `failure`).
- [ ] **AC13 (summary is data):** Given gate-check output containing a path with a backtick fence, `<script>`, a CR, an
  ANSI escape, `::error::`, and 70,000 characters, Then the posted text has no control characters, the fence isn't
  closed by the content, the text is at most 60,000 characters with `(cut)`, and the request body is built with a JSON
  encoder (`jq --arg` / `gh api -f`), not by string concatenation. Given a token or PEM-looking value in the environment
  of the test, it never appears in any request body or output.

### C. Spoof rules kept as defense in depth (gate-check.sh, fixture tests as in 4c)

- [ ] **AC14 (the new gate.yml is accepted):** Given main = the current `gate.yml` and a head whose `gate.yml` is this
  PR's version (still `pull_request_target` only), Then no `  FAIL  merge-gate spoofing: .github/workflows/gate.yml`
  line (4c exempt case (b)); the 4b label rule still decides. Given the same head `gate.yml` with the job `merge-gate`
  renamed `gate-run` (the 4cb change), Then also no spoof FAIL. Given either with a `pull_request`, `push` or
  `workflow_dispatch` trigger added, Then the 4c AC15 FAIL line.
- [ ] **AC15 (B4, App names outside gate.yml):** Given a new or changed workflow file other than the exempt gate file
  that contains (case-insensitive) `GATE_APP_` or `create-github-app-token`, or declares an `environment:` (any
  spelling the 4c reader accepts, including `environment: { name: ... }`) whose value is `merge-gate` or contains
  `${{`, Then `  FAIL  merge-gate spoofing: <path>: ` with a reason naming the App's environment, secret or token action
  (one test each), exit 1, label current or not. (`environment: merge-gate` is also caught by B1; the test asserts the
  B4 reason line.) Unchanged files and `drift.yml` (no such text) keep passing (4c AC1).
- [ ] **AC16 (no regression):** Given the 4c fixtures, Then every test in `tests/integration/gate-spoof.test.ts` and
  `tests/integration/gate-check.test.ts` passes on CI; only static tests that assert the old job layout are updated
  (count of `gh api` calls in the read step unchanged at 4; "only actions/checkout" per AC4), and no assertion is
  weakened.
- [ ] **AC17 (header):** Given `scripts/gate-check.sh`'s header, Then the "Residuals" list says which 4c AC25 residuals
  the App pin closes once the person has switched the check source (another base branch's gate run; checks or statuses
  posted by other workflows; re-runs of gate runs from before a gate change, which post no App check), and lists the
  new residuals of AC21-AC23. Security confirms the wording.

### D. bootstrap-check.sh (fixture tests with a stub `gh`)

- [ ] **AC18 (pin):** Given `gh` signed in and `GET repos/{owner}/{repo}/branches/main/protection/required_status_checks`
  readable, Then a new line: `  PASS  required check merge-gate comes from a GitHub App (app id <n>)` when the
  `checks` entry with `context` `merge-gate` has an `app_id` that is set, not null, not `-1` and not `15368` (GitHub
  Actions); else `  FAIL  required check merge-gate comes from a GitHub App` with the fix line naming the settings page
  and "After-merge step P5". If `GATE_APP_ID` is readable
  (`GET repos/{owner}/{repo}/environments/merge-gate/variables/GATE_APP_ID`) and differs from the pinned id, FAIL; if
  not readable (403/404), that part is a `  SKIP  ` line, never a PASS. Given the protection answer is not readable
  (403, or `gh` missing / not signed in), Then `  SKIP  required check merge-gate source (can't read branch protection)`
  (Q5). `--offline`: SKIP.
- [ ] **AC19 (environment):** Given the environments API is readable, Then `  PASS  GitHub Environment merge-gate
  exists, deploys only from main` when the environment exists with exactly one deployment-branch rule, the branch
  `main` (same checks as the existing S19 production lines, reusing their code); FAIL with the fix
  `Settings > Environments > merge-gate > Deployment branches: 'Selected branches and tags', one rule: main` when the
  policy is all branches, protected branches, or anything else; FAIL when it is missing (404); SKIP when not readable
  (403). Existing bootstrap lines and their order don't change; no line prints a secret or variable value other than the
  App id.
- [ ] **AC20 (fixtures):** Given a stub `gh` answering each case (pinned to 15368, `app_id` null, no `merge-gate` entry,
  pinned to 123456, 403 on protection, environment missing / all branches / main only / two rules, variable equal /
  different / 403), Then each prints the AC18/AC19 line and exit code as stated (FAIL counts make the exit 1; SKIP
  doesn't).

### E. Residuals stated, security (documented; tested where possible)

- [ ] **AC21 (stale green when the App can't post):** the gate-check.sh header and this brief's Handoff state: when the
  App token can't be minted (key revoked, App suspended or uninstalled, GitHub outage), a run can't replace the App
  check already on that Head, so an earlier green App check on the **same** commit still counts after a later label
  removal or retarget; the gate workflow run is red with the AC9 error. Rule for the person: never merge while the
  latest gate run of the PR is red or running. (New commits are not affected: AC31.) Q6 offers a stronger option.
- [ ] **AC22 (who can still post an App check):** documented: anyone who can run a job in the `merge-gate` environment
  (a workflow change merged into `main`, which needs the gate and the label), anyone holding the private key, and the
  person's account (App settings, environment secrets). Repo admins can edit the environment's branch rule.
- [ ] **AC23 (pull_request_target source):** devops-cicd records in the Handoff, from GitHub's docs at build time, which
  branch's workflow `pull_request_target` runs for a PR whose base is not the default branch, and against which ref the
  environment's branch rule is checked; AC32 proves the result live. If a non-main base's `gate.yml` could use the
  environment, the brief goes back to security before the build.

### F. Bookkeeping and gates

- [ ] **AC24 (4g closed):** Given this PR's `tasks/**` changes, Then the State row of `tasks/4g/TASK_BRIEF.md` reads
  `DONE (PR #30, 491996d)` and `bash scripts/board.sh` shows it as DONE (orchestrator/git-release edit).
- [ ] **AC25 (4c record):** Given this PR's `tasks/**` changes, Then `tasks/4c/TASK_BRIEF.md` gets an orchestrator
  Handoff entry pointing to `tasks/4c/live-checks.md` (AC29-AC31 run on PR #22 on 2026-11-27, all pass, AC30 noting both
  checks came from app 15368), and its State row reads `DONE (PR #21, 34fcc34; live AC29-AC31 in live-checks.md)`
  (Q7 default).
- [ ] **AC26 (gates):** security gate PASS and review APPROVE, each in its own commit after the last code change; CI
  (`verify`, `db-check`, `secrets`) green; the person's `framework-change-approved` label applied after the last push
  that changed `.github/**` or `scripts/**` (protected paths; agents never add it). No new npm dependency; `bash -n` on
  changed scripts; ci.yml and drift.yml unchanged.

### G. Live, after merge (orchestrator with the person; throwaway PRs `chore/9z-...`, never merged)

Phase 2a, before the person switches the source (the Actions check still decides):

- [ ] **AC27 (both checks agree):** Given the App set up (P1-P4) and a throwaway PR with valid fake gate files for task
  `9z`, Then the Head shows an Actions `merge-gate` = success and an App `merge-gate` = success (app id = `GATE_APP_ID`,
  `gh api repos/{o}/{r}/commits/<sha>/check-runs` shows both with their `app.id`); after deleting one gate file
  (new push) both are failure on the new Head with the same FAIL line in the App summary. The App check went through
  `in_progress` (AC6). The orchestrator also records that a run started before this PR merged, re-run, posts no App
  check.

Phase 2b, after the person switched the source to the App (P5):

- [ ] **AC28 (pin read back):** `required_status_checks.checks` lists `merge-gate` with `app_id` = the App id and the
  other three unchanged at 15368; `bootstrap-check.sh` (the person's PC) prints the AC18 and AC19 PASS lines.
- [ ] **AC29 (S14 spoof, the never-mergeable proof):** a throwaway PR adds `.github/workflows/x.yml`, trigger
  `pull_request`, job id `merge-gate`, `permissions: {}`, a 60-second sleep then success. After the spoof job finished
  green and `verify`/`db-check`/`secrets` are green: the App check is failure (spoof FAIL line in its summary),
  `gh api repos/{o}/{r}/pulls/<n>` shows `mergeable_state` `blocked`. Variant on the same PR (new push): `x.yml` with
  `permissions: { statuses: write, checks: write }` posts a commit status `merge-gate` = success and a check run
  `merge-gate` = success on the Head with `GITHUB_TOKEN` → still `blocked`, and the required-check view shows the App's
  failure as the one that counts.
- [ ] **AC30 (label, F2 equivalent of 4c AC29):** on a throwaway PR changing a protected path: label by the person →
  App check success; label removed → App check failure; `gh run rerun <the earlier labeled run>` → App check failure
  (current labels read again); each step's App check `external_id` names the run that wrote it.
- [ ] **AC31 (new head):** after a green App check, push a commit → the new Head has no completed App check until its run
  reports (`mergeable_state` not `clean` meanwhile) and the old Head's success is not listed for the new Head.
- [ ] **AC32 (retarget, 4c AC31 equivalent):** retarget a green PR to a side branch → a gate run happens and the Head's
  App check becomes failure (or, if GitHub ran the side branch's `gate.yml`, that run can't use the environment: record
  the job's environment error, and the App check is not set to success by it); retarget back to `main` → re-judged;
  `gh run rerun` of a run created before the retarget away → failure. Record which branch's `gate.yml` ran (AC23).
- [ ] **AC33 (concurrency):** label and unlabel within about 5 seconds → after all runs end, the Head's latest App check
  is failure; record the runs, which one was cancelled, and the App checks' read times (AC12).
- [ ] **AC34 (environment closed to PR workflows):** on a throwaway PR, `x.yml` (`pull_request`, `permissions: {}`) has
  a job with `environment: merge-gate` whose only step prints `key present: yes/no` from `[ -n "$K" ]` with
  `K: ${{ secrets.GATE_APP_PRIVATE_KEY }}` → GitHub rejects the job for the branch rule, or it prints `no`. (The gate
  also FAILs it by B1/B4.) Never print the value.

## Security rows that apply

From `rules/security-baseline.md` (security confirms in Design). This is the merge-approval control itself (ORCHESTRATOR
3a): a spoofed PASS means unreviewed code reaches main and the production deploy path.

- [ ] Row 13 (secrets): the App private key exists only as an environment secret; it is never in a file, fixture, log,
  summary or job output; the person deletes the downloaded `.pem`. abuse tests: AC3, AC4, AC9, AC13, AC34.
- [ ] Merge-gate bypass (L11 S14, its retarget variant, 4c AC25 residuals; not a numbered row): AC2, AC5-AC12, AC14,
  AC15, AC29-AC33.
- [ ] Untrusted input into a privileged job: PR-controlled text (file names in gate-check output, branch names) reaching
  the job that holds the App token: AC3, AC13.
- Security, please also check: Q3 (action vs script); whether the read time should be GitHub server time; the AC21
  residual and Q6; that `pull_request_target` + environment can't be reached from a non-main base (AC23); that the
  report job can't be made to complete another run's check (AC10, AC12).

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
# devops-cicd (build)
.github/workflows/gate.yml
scripts/gate-check.sh
scripts/bootstrap-check.sh
scripts/gate-report.sh
# qa-test (fixture tests, static checks)
tests/integration/**
# security (Design)
specs/4ca/threat-model.md
```

**Protected-path note:** `.github/**` and `scripts/**` are protected: the person's `framework-change-approved` label after
the last push that changes them (agents never add it). This PR is judged by main's current gate (4c logic), so its
changed `gate.yml` must stay `pull_request_target`-only to stay exempt (4c case (b)), and it must not grant itself
`checks`/`statuses` write (B2 also applies to an exempt gate file).

**Tests the PC runs** (decision 2026-11-26, one job at a time through `bash scripts/db-lock.sh run -- ...`): only the
touched files, e.g. `npx vitest run tests/integration/gate-spoof.test.ts tests/integration/gate-check.test.ts
tests/integration/<new bootstrap/report test>.ts`. The full suite runs on GitHub CI.

**Out of scope:**

- Renaming the judge job (phase 3, follow-up 4cb, below) and any change that makes the Actions `merge-gate` check
  depend on the App.
- Creating the App, the key, the environment, the secret, the variable; changing branch protection, rulesets, labels or
  the Actions policy (the person's, AGENT_RULES 18a). Agents never see or handle the key.
- A webhook-driven App server (the App has no webhook and no hosting; the workflow is its only user).
- `ci.yml` (its line-3 comment naming `merge-gate` stays; it trips B1 when ci.yml next changes, 4c AC21), `drift.yml`.
- `ORCHESTRATOR.md` 3a and `tasks/lessons.md` L11 wording (the person's file / orchestrator after phase 2).
- Moving the gate off `pull_request_target` (L4ed.1 stays open; the Phase 0 checklist for 4i still needs the policy
  step); organization-owned repos (approver-login input, L4c.1) and the template packaging (4i).
- The other L4c.1 items (grep exit status, blob size cap) unless devops-cicd touches those lines anyway.

### Follow-up 4cb (separate brief later; listed so the order is fixed)

Starts only after AC27-AC34 pass and the person has switched the source. Allowed paths: `.github/workflows/gate.yml`,
`tests/integration/**`. ACs to carry over: (F1) the job `merge-gate` is renamed `gate-run` (no job id or name in any
workflow is `merge-gate`/`gate`); (F2) the report job still names its App check `merge-gate`; (F3) a fixture shows the
renamed `gate.yml` is exempt (b) and the spoof rules still FAIL a reserved job anywhere else; (F4) live: a throwaway PR
stays mergeable only through the App check, and the Actions `merge-gate` check no longer appears. After 4cb merges, the
rollback of phase 2 is no longer one settings change (it needs a revert PR, which the App check judges).

## Inputs

- `.github/workflows/gate.yml`, `scripts/gate-check.sh` (header, spoof rules B1-B3, residuals),
  `scripts/bootstrap-check.sh` (S19 environment checks to reuse) on main `491996d`.
- `tasks/4c/TASK_BRIEF.md` (Definitions, exempt gate file, AC25, Out of scope "GitHub App"), `tasks/4c/live-checks.md`
  (AC29-AC31, app id 15368), `tasks/4c/lessons.md` L4c.1, `specs/4c/security-gate.md` G1.
- `tasks/lessons.md` L11 (S14 and retarget variant), `tasks/4ed/lessons.md` L4ed.1,
  `tasks/decisions/2026-12-03-4ed-gate-pull-request-target-policy.md`, `tasks/decisions/2026-11-25-4-step4-choices.md`.
- Tests: `tests/integration/gate-check.test.ts` (static AC23/AC24), `tests/integration/gate-spoof.test.ts`.
- GitHub docs (devops-cicd, at build time): check runs API (create, update, list for a ref, which check run counts when
  several share a name), `actions/create-github-app-token` inputs and release SHA, environments and deployment branch
  rules with `pull_request_target`, required status checks with `app_id`.

## Destructive change?

- [x] No (a workflow, two scripts and tests; no data, no production. Branch protection changes are the person's
  settings steps, reversible in phase 2.)
- [ ] Yes

## Open questions (defaults apply unless the person says otherwise)

- **Q1 (task id, needs the orchestrator before the build):** `gate-check.sh` and `verify.sh` read the task id from the
  branch as `[A-Za-z0-9]+` before the first `-`, so `ci/4ca-github-app-gate` is task **`4c`**: the gate would look
  for `specs/4c/security-gate.md` and `review.md` (4c's files, which this PR would have to overwrite) and verify.sh
  would use `tasks/4c/TASK_BRIEF.md` for the scope check. **Default:** before IN_PROGRESS the orchestrator renames the
  task to an id without a hyphen, `4ca` (`git mv tasks/4c-app tasks/4ca`, branch `ci/4ca-github-app-gate`,
  `specs/4ca/...`, worktrees `../wt-4ca-*`, live record `tasks/4ca/live-checks.md`, follow-up `4cb`); every `4c-app`
  path in this brief then reads `4ca`. Alternative: keep `4c-app` and change both id regexes (a protected change with
  its own risk). Not recommended.
- **Q2 (order):** phase 1 keeps the job id `merge-gate`, the rename is follow-up 4cb (see "The transition").
  **Default:** this order. Alternative: rename in this PR (shorter, but a broken App after merge can lock main).
- **Q3 (token minting):** **Default:** `actions/create-github-app-token` pinned to a full commit SHA: maintained by
  GitHub in the `actions` org, masks the token, revokes it at job end, supports repository and permission
  down-scoping; a hand-written JWT signer in bash means the key passes through more of our own code (openssl, base64url)
  and more to review. Alternative: a short script with `openssl` + `curl`, no third-party action.
- **Q4 (App permissions):** **Default:** Checks: Read and write, Metadata: Read-only (mandatory), nothing else; the gate
  reads labels, base and pushes with the workflow's own `GITHUB_TOKEN`, so the App needs no Pull requests or Contents
  access. If the build shows a call that needs more, devops-cicd says which and the person adds it (the installation
  then asks the person to approve the new permission).
- **Q5 (bootstrap when unreadable):** the pin and environment lines are SKIP when GitHub doesn't let `gh` read them
  (e.g. a token without admin read), never PASS. **Default:** SKIP (as asked). Alternative: FAIL, like the existing
  branch-protection line does when protection is unreadable.
- **Q6 (stale green on the same commit, AC21):** **Default:** documented residual plus the rule "never merge while the
  gate run is red or running". Alternative: also require the report job's Actions check (e.g. `gate-report`) in branch
  protection, so a failing token step blocks merging; but that check is from GitHub Actions and a PR job could spoof it
  green (it would then only matter together with an App outage). Not recommended now.
- **Q7 (4c bookkeeping):** the 4c live checks were run and recorded in `tasks/4c/live-checks.md` (2026-11-27, all pass)
  but its brief still says "not recorded". **Default:** close 4c in this PR (AC25). Alternative: leave 4c VERIFYING until
  4cb.

## Handoff notes for others

- **devops-cicd:** write a "contract for qa-test" Handoff entry before the build: job ids, how the judge output and read
  time reach the report job, the report logic's inputs and printed API calls (AC8-AC13), the token step, and which check
  run GitHub counts when several App check runs named `merge-gate` exist on one commit (with the doc link). Use
  `gh api` with `--method` and `-f`/`--input` (JSON-encoded bodies). Keep every 4b/4c step of the judge job unchanged.
- **qa-test:** update the 4b/4c static tests only where the job layout changed (AC4, AC16); new fixtures for the report
  logic and bootstrap lines with a stub `gh` on `PATH`; never a real token.
- **security:** threat model before the build (`specs/4ca/threat-model.md`, or `specs/4ca/` after Q1): key custody,
  environment branch rule with `pull_request_target`, untrusted text into the privileged job, stale/concurrent writes,
  AC21-AC23.
- **Orchestrator:** Q1 before IN_PROGRESS. AC24/AC25 state rows. After merge: give the person P1-P5 at the right
  moments, trigger a fresh gate run on every open PR after P5 (a push, a label toggle by the person, or an edit of the
  PR description; a re-run of a pre-merge run posts no App check), run AC27-AC34, then write the 4cb brief. Update L11
  (S14 and the retarget variant closed by the pin; residuals AC21/AC22) after AC34.

### The person's steps (plain words)

**Any time before or after merge (nothing uses these until this PR is on main; if they're missing after merge, the gate
workflow run is red but PRs stay mergeable through the old check):**

- **P1. Create the App.** GitHub > your profile picture > Settings > Developer settings > GitHub Apps > New GitHub App:
  - GitHub App name: `automationtest-merge-gate` (names are unique on GitHub; if it's taken, add something, e.g.
    `automationtest-merge-gate-<your login>`, and tell the orchestrator the name).
  - Description: `Posts the merge-gate check for AutomationTest from gate.yml on main.`
  - Homepage URL: `https://github.com/masterege96/AutomationTest`
  - Identifying and authorizing users: Callback URL empty; "Expire user authorization tokens" as it is; "Request user
    authorization (OAuth) during installation" **off**; "Enable Device Flow" **off**.
  - Post installation: Setup URL empty; "Redirect on update" **off**.
  - Webhook: **"Active" off** (no URL, no secret).
  - Permissions, Repository permissions: **Checks: Read and write**; **Metadata: Read-only** (set automatically);
    everything else **No access**. Organization permissions: none. Account permissions: none.
  - Subscribe to events: none.
  - Where can this GitHub App be installed: **Only on this account**.
  - Create GitHub App. On the App's page note the **App ID** (a number; not the Client ID).
- **P2. Install it on this repository only.** On the App's page: Install App > your account > **Only select
  repositories** > `AutomationTest` > Install.
- **P3. Make the environment.** Repository > Settings > Environments > New environment, name `merge-gate`:
  - Deployment branches and tags: **Selected branches and tags** > Add rule > type Branch, name pattern `main` (exactly
    one rule). No required reviewers, no wait timer.
  - Environment variables > Add: name `GATE_APP_ID`, value the App ID from P1.
- **P4. Make the key, store it, delete the file.** App page > Private keys > Generate a private key (a `.pem` file
  downloads). Repository > Settings > Environments > `merge-gate` > Environment secrets > Add: name
  `GATE_APP_PRIVATE_KEY`, value the whole content of the `.pem` file (from `-----BEGIN` to the last `-----`). Then
  delete the `.pem` file and empty the recycle bin. Don't paste it anywhere else; if it's ever lost or exposed,
  generate a new key, replace the secret, and delete the old key on the App page. Tell the orchestrator "App ready".

**After this PR is merged and the orchestrator reports AC27 passed:**

- **P5. Switch the required check's source to the App.** Repository > Settings > Branches > the rule for `main` > Edit >
  "Require status checks to pass": next to `merge-gate`, change the source from "GitHub Actions" to
  `automationtest-merge-gate`. Leave `verify`, `db-check`, `secrets` on GitHub Actions, "Require branches to be up to
  date" and "Do not allow bypassing the above settings" as they are. Save. (Command-line alternative on your PC,
  replacing `<APP_ID>`: `gh api --method PATCH repos/masterege96/AutomationTest/branches/main/protection/required_status_checks
  --input -` with the body `{"strict":true,"checks":[{"context":"verify","app_id":15368},{"context":"db-check","app_id":15368},{"context":"secrets","app_id":15368},{"context":"merge-gate","app_id":<APP_ID>}]}`.)
  Tell the orchestrator "switched"; it then triggers a fresh gate run on every open PR and runs AC28-AC34 with you.
- **P6. If anything goes wrong before follow-up 4cb merges:** switch `merge-gate`'s source back to "GitHub Actions"
  (same page). Everything is then exactly as before this task.
- **P7. After AC28-AC34 pass:** the orchestrator writes 4cb (rename the old job); you label and merge it like any
  framework PR. Run `bash scripts/bootstrap-check.sh` once afterwards: the merge-gate source and environment lines PASS.

---

## Handoff (each role appends; never delete earlier entries)

### product-spec, 2026-12-03

- **Changed:** `tasks/4ca/TASK_BRIEF.md` (new).
- **Verified:** read `roles/product-spec.md`, `ORCHESTRATOR.md` 3, 3a, 8, `templates/TASK_BRIEF.md`, `tasks/4/PLAN.md`
  (row 4c, step 8), `tasks/4c/TASK_BRIEF.md`, `tasks/4c/lessons.md`, `tasks/4c/live-checks.md`, `tasks/lessons.md` L11,
  the two decisions above, `tasks/4ed/lessons.md`, `gate.yml`, `gate-check.sh` (header, id regex line 138),
  `bootstrap-check.sh`, `tests/integration/gate-check.test.ts` static section, `tasks/4g/TASK_BRIEF.md` (style).
  Read-only `gh api .../branches/main/protection/required_status_checks`: `strict: true`, all four checks `app_id`
  15368; the environments API is not readable through this session's proxy (403).
- **Left to do:** Q1 (task id) before IN_PROGRESS; security threat model; build; tests; AC24/AC25; after merge P1-P7
  and AC27-AC34; brief for 4cb.
- **Next role must know:** 34 ACs (AC1-AC26 in the PR, AC27-AC34 live). Phase 1 deliberately keeps the job id
  `merge-gate`; the App jobs must never be able to change the Actions check's result (AC2), or a broken App setup could
  lock main before the person switches. The 4c static test "only actions/checkout" needs updating for the token action.

### orchestrator, 2026-12-03 (SPEC_READY)

- Q1 resolved: the task is `4ca` (directory `tasks/4ca/`, branch `ci/4ca-github-app-gate`, specs `specs/4ca/`), so
  gate-check and verify read the right task id; the follow-up is `4cb`. Other open questions keep their defaults.
- The person said "finish 4" (project thread, 2026-12-03 14:37 UTC). The App, its key, the environment and the
  branch-protection switch are the person's steps P1-P6; agents never handle the key or change settings.

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
