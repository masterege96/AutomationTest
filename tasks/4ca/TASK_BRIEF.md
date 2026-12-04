# Task 4ca: the `merge-gate` check comes from a GitHub App the person owns

| Field | Value |
|-------|-------|
| State | DONE (PR #31, 2ba244c; live AC27-AC34 in live-checks.md) |
| Owner role | devops-cicd (build: `.github/workflows/gate.yml`, `scripts/gate-check.sh`, `scripts/bootstrap-check.sh`, optional new `scripts/gate-report.sh`); qa-test (tests: `tests/integration/**`) |
| Branch | `ci/4ca-github-app-gate` |
| Worktree | `../wt-4ca-devops-cicd` (build), `../wt-4ca-qa-test` (tests, same branch) |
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
- **Read time:** **GitHub server time**, taken from the `Date` header of the first API call in the judge job's read step
  (before it reads the PR's labels and base), converted to UTC `YYYY-MM-DDTHH:MM:SSZ`. Never the runner's clock (it
  differs between jobs and runners) and never parsed from PR-influenced text (threat model F4).
- **Order key:** the App check's `external_id`, written only by our code in the fixed format
  `<run_id>.<run_attempt>.<read time or "pending">`. The open job writes `pending`; the report job sets the read time
  when it completes the check. Order = (read time, run id, run attempt). Never taken from the check's output text
  (threat model F4).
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
  as inputs of the token step; neither job checks out or fetches the PR or runs anything from the PR. **No `${{ }}`
  expression of any kind appears inside a `run:` block of the open or report job**; every value (including
  `pull_request.number`, `pull_request.head.sha`, `github.run_id`, `github.run_attempt` and `needs` outputs) reaches
  the script only through `env:`; `github.event.pull_request.head.ref`, `head.repo.*`, `title`, `body` and label names
  are not referenced at all in those two jobs (threat model F1; static test: no `${{` in those jobs' `run:` blocks, and
  none of those names in the jobs). If the report job uses `scripts/gate-report.sh`, it comes from a checkout of the
  base (`main`), with no `ref:`, pinned action, `persist-credentials: false`.
- [ ] **AC4 (token, least privilege):** Given the token steps, Then each mints an installation token for this
  repository only (owner and repository set explicitly) with only `checks: write` requested; the action used is
  `actions/create-github-app-token` pinned to a 40-hex commit SHA with the version in a comment (default, see Q3), and
  the 4c AC32 "only actions/checkout" static test is updated to allow exactly that one extra action, only in those two
  jobs. The token is never echoed, written to a file, job output, artifact or summary, and is revoked when the job ends
  (the action's default; a script must call `DELETE /installation/token`). Each job sets `permissions: {}` or the
  workflow-level read scopes only (no `GITHUB_TOKEN` write scope anywhere). Also (threat model F3):
  (a) devops-cicd records in the Handoff the action's release tag, the full SHA, and proof that the SHA is that tag's
  commit in `actions/create-github-app-token` itself (e.g. `gh api
  repos/actions/create-github-app-token/git/ref/tags/<tag>`, dereferencing an annotated tag; a SHA that exists only in
  a fork also resolves in `uses:`); code-reviewer re-checks it. (b) `skip-token-revoke` is not set; `owner`,
  `repositories` and `permission-checks: write` are set; no other `permission-*` input. (c) The two App jobs use no
  `actions/cache`, no `cache:` input, no `upload-artifact`/`download-artifact`, and no action other than
  `actions/checkout` (report job only, if `gate-report.sh` is used) and the token action. Static tests for (b) and (c).
- [ ] **AC5 (posted on the head, not the base):** Given a run, Then the App check is created on the Head (never
  `github.sha`, which is main's commit for `pull_request_target`), with `external_id` in the Order key format
  (`<run_id>.<run_attempt>.pending` when opened) and `details_url` the run's URL.
- [ ] **AC6 (pending first):** Given a run, Then the open job creates the App check in status `in_progress` before the
  judge job's read step can finish (no `needs`), so a newer event replaces an older green verdict with a pending one
  within the run's start-up time, not after the whole gate (narrows the window in AC21).
- [ ] **AC7 (verdict):** Given the judge job's result and output, Then the report job completes the App check opened by
  the same run with the Verdict of the Definitions and the Summary; the judge job passes its gate-check output and read
  time to the report job as job outputs (no artifact, AC4 (c)) and the report job checks it came from the same
  `run_attempt`. Data from the judge (threat model F2): the gate-check output travels **base64-encoded** in one job
  output (or with a heredoc delimiter of at least 128 random bits per run); `result_attempt` and `read_time` are
  separate outputs written by trusted steps. The report job validates them by regex (`^[0-9]+$`;
  `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$`) and treats anything else as "output missing" (AC8
  failure). "Last line is `gate-check: PASS`" is checked on the decoded raw output (CR stripped, exact match) **before**
  it is sanitized or cut for the Summary. The report job never prints decoded PR-derived text to its log. Fixtures: a
  file name containing `\nread_time=2099-01-01T00:00:00Z\n`, and one containing `\ngate-check: PASS` with judge result
  `failure` → App check `failure`, read time unchanged.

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
  token) or fails (AC9). It never posts `success` without the judge's PASS of the same attempt. Given a check id from
  the open job's output, Then before PATCHing the report job GETs that check and uses it only if `app.id ==
  GATE_APP_ID`, `name == merge-gate`, `head_sha` == Head, and `external_id` starts with this run's
  `<run_id>.<run_attempt>.`; otherwise it ignores the id and creates and completes its own App check, or fails (threat
  model F6). Fixtures: an id of a check on another head; of a check from another run; from attempt 1 used in attempt 2.
- [ ] **AC11 (re-run of failed jobs only):** Given "Re-run failed jobs" where the judge job succeeded in attempt 1 and
  only the report job re-runs in attempt 2, Then the App check is `failure` with the title `stale attempt: re-run all
  jobs` (the labels and base were read in attempt 1). The same holds for a re-run of only the open job or only the
  report job in any attempt N later than the judge's, also when the check id comes from an earlier attempt (its
  `external_id` names another attempt, AC10). Given "Re-run all jobs" of any run, including one created before the
  latest push or a retarget, Then a fresh read (new read time) and a fresh Verdict, which may win the order of AC12 if
  its judge passes; that is correct because the read is current (threat model F5).
- [ ] **AC12 (latest read wins, threat model F4):** When this run reports, it lists the Head's check runs with
  `check_name=merge-gate` and `filter=all` (the API default `latest` hides older ones) and keeps only those with
  `app.id == GATE_APP_ID`, other than its own. Given another App check whose Order key is **greater than or equal to**
  this run's, or whose `external_id` says `pending`, or is malformed, Then this run does not change that check,
  completes its own App check (if it opened one) as `failure` with title `superseded by a newer run` (or
  `another run is still open` for `pending`), and exits 0. Equal read times are never written as success (with
  one-second resolution they can't be ordered: fail closed; the next event cures a false failure). Only when every
  other App check has a smaller Order key (or there is none) is this run's Verdict written. Fixture cases: newer exists,
  older exists, none, other check `pending`, equal time with lower run id, equal time with higher run id, malformed
  `external_id` (all except "older" and "none" → `failure`).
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
  new residuals of AC21-AC23. Once AC23/AC32 confirm it, the list also says whether "another base branch's gate run"
  was already closed by GitHub's 2025-12 `pull_request_target` change, and it adds the threat model's residuals R1-R6
  in the wording security confirms at the gate (threat model F14).

### D. bootstrap-check.sh (fixture tests with a stub `gh`)

- [ ] **AC18 (pin):** Given `gh` signed in and `GET repos/{owner}/{repo}/branches/main/protection/required_status_checks`
  readable, Then a new line: `  PASS  required check merge-gate comes from a GitHub App (app id <n>)` when the
  `checks` entry with `context` `merge-gate` has an `app_id` that is set, not null, not `-1` and not `15368` (GitHub
  Actions); else `  FAIL  required check merge-gate comes from a GitHub App` with the fix line naming the settings page
  and "After-merge step P5". If `GATE_APP_ID` is readable
  (`GET repos/{owner}/{repo}/environments/merge-gate/variables/GATE_APP_ID`) and differs from the pinned id, FAIL; if
  not readable (403/404), the PASS line ends with `(App id not compared)` so the person compares the id by eye with the
  App's page (threat model F11 (b)). Given the protection answer is not readable (403, or `gh` missing / not signed in),
  Then `  SKIP  required check merge-gate source (can't read branch protection)` (Q5), and the **existing** `[github]`
  branch-protection line keeps FAILing in exactly those cases as today, so bootstrap-check still exits 1 (it is not
  changed to SKIP; threat model F11 (a)). `--offline`: SKIP.
- [ ] **AC19 (environment):** Given the environments API is readable, Then `  PASS  GitHub Environment merge-gate
  exists, deploys only from main` when the environment exists with exactly one deployment-branch rule, the branch
  `main` (same checks as the existing S19 production lines, reusing their code); FAIL with the fix
  `Settings > Environments > merge-gate > Deployment branches: 'Selected branches and tags', one rule: main` when the
  policy is all branches, protected branches, or anything else; FAIL when it is missing (404); SKIP when not readable
  (403). Existing bootstrap lines and their order don't change; no line prints a secret or variable value other than the
  App id.
- [ ] **AC20 (fixtures):** Given a stub `gh` answering each case (pinned to 15368, `app_id` null, no `merge-gate` entry,
  pinned to 123456, 403 on protection, environment missing / all branches / main only / two rules, variable equal /
  different / 403, `gh` missing), Then each prints the AC18/AC19 line and exit code as stated (FAIL counts make the
  exit 1; SKIP doesn't). The variable-403 case prints the PASS line with `(App id not compared)`; the protection-403
  and `gh`-missing cases print the SKIP line **and** the existing `[github]` FAIL line, exit 1.

### E. Residuals stated, security (documented; tested where possible)

- [ ] **AC21 (stale green when the App can't post):** the gate-check.sh header and this brief's Handoff state: when the
  App token can't be minted (key revoked, App suspended or uninstalled, GitHub outage), a run can't replace the App
  check already on that Head, so an earlier green App check on the **same** commit still counts after a later label
  removal or retarget; the gate workflow run is red with the AC9 error. Rule for whoever merges (agent or person):
  never merge while the latest gate run of the PR is red or running; it is a checked step, the merge rule P9 (threat
  model F8). (New commits are not affected: AC31.) Q6 keeps its default.
- [ ] **AC22 (who can still post an App check):** documented: anyone who can run a job in the `merge-gate` environment
  (a workflow change merged into `main`, which needs the gate and the label), anyone holding the private key or a live
  token (at most 1 hour), and the person's account (App settings, environment secrets). Repo admins can edit the
  environment's branch rule. Also (threat model F9): any other workflow on `main` that declares `environment:
  merge-gate` (triggered by `push`, `schedule` or `workflow_dispatch` on main); the 4ed Actions policy keeps
  `pull_request_target` to `gate.yml` only; any agent or tool acting with the person's account credentials; repo
  admins widening the environment's branch rule (e.g. adding a branch they push to) and then running a job there.
- [ ] **AC23 (pull_request_target source):** devops-cicd records in the Handoff, from GitHub's docs at build time, which
  branch's workflow `pull_request_target` runs for a PR whose base is not the default branch, and against which ref the
  environment's branch rule is checked; AC32 proves the result live. Expected answer (threat model section 3 and F7, so
  the build isn't blocked on it): with GitHub's behaviour since 2025-12-08, a PR with a non-main base runs **main's**
  `gate.yml` (with the environment), its "Only PRs into main" step makes the judge fail, and the report posts
  `failure`. Only if the docs show that a non-main base's own `gate.yml` runs **and** passes the `main` environment rule
  does the brief go back to security before the build.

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
  check; that the App check's `details_url` and `external_id` name the run that posted it; and that the job logs of the
  open and report jobs show no token, no PEM fragment and no `***` beyond the masked token line (spot check, never
  print values; threat model F15).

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
  summary or job output; the person downloads the `.pem` only to a non-synced folder, deletes it, and keeps exactly one
  key on the App (P4); key-compromise runbook P8. abuse tests: AC3, AC4, AC9, AC13, AC34, AC27 (log spot check).
- [ ] Merge-gate bypass (L11 S14, its retarget variant, 4c AC25 residuals; not a numbered row): AC2, AC5-AC12, AC14,
  AC15, AC18-AC20, AC29-AC33; the P5 pin by App id (never "Any source"); the merge rule P9.
- [ ] Untrusted input into a privileged job: PR-controlled text (file names in gate-check output, branch names) reaching
  the job that holds the App token: AC3 (no `${{ }}` in `run:`), AC7 (encoded judge output, validated outputs), AC13.
- Security's Design answers (`specs/4ca/threat-model.md`, commit 7f30e3f): Q3 keep the action (the key must never be
  transformed by our own code); read time = GitHub server time (Definitions, AC12); Q5 SKIP accepted with AC18's two
  clarifications; Q6 default kept, with the merge rule made a checked step (P9); AC23 expected answer recorded; AC10 and
  AC12 tightened so the report job can't complete another run's check. Findings F1-F15 are folded into the ACs, open
  questions and person's steps above; residuals R1-R6 are in the threat model section 7.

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

- **Q1 (task id): resolved by the orchestrator, 2026-12-03.** `gate-check.sh` and `verify.sh` read the task id from the
  branch as `[A-Za-z0-9]+` before the first `-`; a hyphenated id would have made the gate and verify.sh use 4c's files.
  The task id is therefore **`4ca`**: directory `tasks/4ca/`, branch `ci/4ca-github-app-gate`, specs `specs/4ca/`,
  worktrees `../wt-4ca-*`, live record `tasks/4ca/live-checks.md`, follow-up `4cb`. No id regex changes.
- **Q2 (order):** phase 1 keeps the job id `merge-gate`, the rename is follow-up 4cb (see "The transition").
  **Default:** this order. Alternative: rename in this PR (shorter, but a broken App after merge can lock main).
- **Q3 (token minting):** **Default:** `actions/create-github-app-token` pinned to a full commit SHA: maintained by
  GitHub in the `actions` org, masks the token, revokes it at job end, supports repository and permission
  down-scoping; a hand-written JWT signer in bash means the key passes through more of our own code (openssl, base64url)
  and more to review. Alternative: a short script with `openssl` + `curl`, no third-party action. Security (threat
  model T3/T4, F3) keeps the default and adds the provenance and scope checks now in AC4.
- **Q4 (App permissions):** **Default:** Checks: Read and write, Metadata: Read-only (mandatory), nothing else; the gate
  reads labels, base and pushes with the workflow's own `GITHUB_TOKEN`, so the App needs no Pull requests or Contents
  access. If the build shows a call that needs more, devops-cicd says which and the person adds it (the installation
  then asks the person to approve the new permission).
- **Q5 (bootstrap when unreadable):** the pin and environment lines are SKIP when GitHub doesn't let `gh` read them
  (e.g. a token without admin read), never PASS. **Default:** SKIP (as asked), accepted by security (threat model T13,
  F11) because the existing `[github]` branch-protection line keeps FAILing in exactly those cases (AC18), and an
  unreadable `GATE_APP_ID` gives a PASS line marked `(App id not compared)`. Alternative: FAIL. Note: bootstrap-check
  doesn't run in CI, so a later un-pin is only noticed when the person runs it (P7, residual R3). After P1 the
  orchestrator may propose recording the App id (public, not secret) in `PROJECT_CONTEXT.md` so a later task can compare
  against a committed value; that needs the person's OK and is not part of this task.
- **Q6 (stale green on the same commit, AC21):** **Default:** documented residual plus the rule "never merge while the
  gate run is red or running". Alternative: also require the report job's Actions check (e.g. `gate-report`) in branch
  protection, so a failing token step blocks merging; but that check is from GitHub Actions and a PR job could spoof it
  green (it would then only matter together with an App outage). Not recommended now. Security keeps the default and
  makes the rule a checked step for whoever merges (threat model F8): the merge rule P9 below.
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
- **security:** threat model done (`specs/4ca/threat-model.md`, commit 7f30e3f); its findings are folded into this
  brief (see the product-spec Handoff entry of 2026-12-03, "security findings"). Security re-reads the brief before
  the build (threat model section 8).
- **git-release / whoever merges (agent or person):** follow the merge rule P9 before every merge into `main` (threat
  model F8). If the check fails, don't merge; report it.
- **Orchestrator:** AC24/AC25 state rows. After merge: give the person P1-P5 at the right moments (P5 soon after AC27,
  so the App still shows in the source list), trigger a fresh gate run on every open PR after P5 (a push, a label toggle
  by the person, or an edit of the PR description; a re-run of a pre-merge run posts no App check), run AC27-AC34, then
  write the 4cb brief. Update L11 (S14 and the retarget variant closed by the pin; residuals AC21/AC22) after AC34.
  Make sure the person has P8 and P9. Optional (needs the person's OK): record the App id in `PROJECT_CONTEXT.md` (Q5
  note).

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
  - Where can this GitHub App be installed: **Only on this account** (keep it that way).
  - Create GitHub App. On the App's page note the **App ID** (a number; not the Client ID).
  - Later: if GitHub ever asks you to accept new permissions for this App, refuse unless a task asked for them.
- **P2. Install it on this repository only.** On the App's page: Install App > your account > **Only select
  repositories** > `AutomationTest` > Install. Then check that the installation lists **only** `AutomationTest`.
- **P3. Make the environment.** Repository > Settings > Environments > New environment, name `merge-gate`:
  - Deployment branches and tags: **Selected branches and tags** > Add rule > type **Branch** (not Tag), name pattern
    exactly `main` (no wildcard). Exactly one rule, no tag rule. No required reviewers, no wait timer.
  - If the page offers "Allow administrators to bypass configured protection rules", turn it **off**.
  - Environment variables > Add: name `GATE_APP_ID`, value the App ID from P1.
- **P4. Make the key, store it, delete the file.** Before you start, make sure your browser saves the download to a
  local folder that is **not** synced to the cloud (not OneDrive, iCloud, Dropbox or Google Drive; on Windows the
  default Downloads folder may be redirected to OneDrive, so pick another folder). App page > Private keys > Generate a
  private key (a `.pem` file downloads). Repository > Settings > Environments > `merge-gate` > Environment secrets >
  Add: name `GATE_APP_PRIVATE_KEY`, value the whole content of the `.pem` file (from `-----BEGIN` to the last `-----`).
  Then delete the `.pem` file and empty the recycle bin. Don't paste it anywhere else. Afterwards the App page's
  "Private keys" list must show **exactly one** key; delete any other. If the key is ever lost or may be exposed, follow
  P8. Tell the orchestrator "App ready".

**After this PR is merged and the orchestrator reports AC27 passed:**

- **P5. Switch the required check's source to the App.** Repository > Settings > Branches > the rule for `main` > Edit >
  "Require status checks to pass": next to `merge-gate`, change the source from "GitHub Actions" to the App, picked
  **by its name** `automationtest-merge-gate`. **Never choose "Any source"**: it would let any app, workflow or commit
  status named `merge-gate` count, which is weaker than today. Do this soon after the orchestrator reports AC27: the App
  only appears in the source list if it posted a `merge-gate` check on this repository recently. Leave `verify`,
  `db-check`, `secrets` on GitHub Actions, "Require branches to be up to date" and "Do not allow bypassing the above
  settings" as they are. Save. (Command-line alternative on your PC, replacing `<APP_ID>` with the App's real numeric
  App ID, never `-1` or `null`: `gh api --method PATCH repos/masterege96/AutomationTest/branches/main/protection/required_status_checks
  --input -` with the body `{"strict":true,"checks":[{"context":"verify","app_id":15368},{"context":"db-check","app_id":15368},{"context":"secrets","app_id":15368},{"context":"merge-gate","app_id":<APP_ID>}]}`.)
  Tell the orchestrator "switched"; it then triggers a fresh gate run on every open PR and runs AC28-AC34 with you.
- **P6. If the App is broken, before follow-up 4cb merges:** switch `merge-gate`'s source back to "GitHub Actions"
  (same page). Everything is then exactly as before this task, **including the spoof risk the App closed** (a workflow
  job named `merge-gate` again counts; only the 4c stopgap makes it red). Use it only while the App is being fixed, then
  do P5 again. It does not replace P8 if the key may be exposed. **After 4cb merges, P6 alone locks `main`** (no
  Actions `merge-gate` job exists any more): a rollback then needs a revert PR (judged by the App check) or you
  temporarily re-pinning `merge-gate` to a source that still posts it.
- **P7. After AC28-AC34 pass:** the orchestrator writes 4cb (rename the old job); you label and merge it like any
  framework PR. Run `bash scripts/bootstrap-check.sh` once afterwards: the merge-gate source and environment lines PASS
  (if the source line says `(App id not compared)`, check the id against the App's page by eye). Run it again now and
  then: it is the only automatic check that notices the pin was removed (it doesn't run in CI).

**Standing rules (from the moment the App exists; threat model F8, F13):**

- **P8. If the key may be exposed (key-compromise runbook).** This goes before any rollback. Tell the orchestrator: all
  agent work stops until it is done and security confirms (ORCHESTRATOR 5, stop rule 2 "Secret exposed"). (1) On the App's page > Private keys, **delete the exposed key** first: that invalidates
  it at once (tokens already minted die within 1 hour). (2) Generate a new key and replace the secret exactly as in P4
  (non-synced folder, delete the file, exactly one key listed). (3) If the App's settings or installation may also be
  compromised, suspend or uninstall the App and do P6 until it is fixed (before 4cb; after 4cb, `main` stays locked
  for App-pinned merges meanwhile: that is fail closed). (4) Ask security to list the App `merge-gate` check runs on
  recent heads and confirm each `external_id`/`details_url` names a real `gate.yml` run (forged ones won't), and to
  review anything merged since the possible exposure.
- **P9. Merge rule, for whoever merges (git-release, another agent, or you by hand).** Before merging any PR into
  `main`, read `gh api
  "repos/masterege96/AutomationTest/actions/workflows/gate.yml/runs?event=pull_request_target&head_sha=<head>"` for the
  PR's current head SHA. Merge only if the most recently **created** run for that head (all attempts counted) has
  `status: completed` and `conclusion: success`, and the head's App `merge-gate` check has an `external_id` naming that
  run. Otherwise don't merge (a red or running latest gate run can leave an older green App check counting, AC21).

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

### product-spec, 2026-12-03 (security findings)

- **Changed:** `tasks/4ca/TASK_BRIEF.md` only. Folded every brief change of `specs/4ca/threat-model.md` (7f30e3f) in;
  AC numbers unchanged (still AC1-AC34, no renumbering, no new AC), person's steps P1-P7 kept and P8, P9 appended.
  - Definitions: Read time is now GitHub server time (`Date` header of the judge's first read call); new "Order key"
    (`external_id` = `<run_id>.<run_attempt>.<read time or pending>`) (F4).
  - AC3: no `${{ }}` in any `run:` block of the open/report jobs; head ref, head repo, title, body, label names not
    referenced (F1). AC4: action provenance (tag, SHA, proof in the upstream repo), token inputs, no cache/artifact/
    other actions (F3). AC5: `external_id` in the Order key format. AC7: base64-encoded judge output, validated
    outputs, verdict on raw output before sanitizing, nothing PR-derived in the report log, two injection fixtures
    (F2). AC10: GET and verify the check id before PATCH (F6). AC11: re-run cases spelled out (F5). AC12: replaced:
    `filter=all`, App id filter, equal/pending/malformed → `failure` (F4). AC17: header residuals R1-R6 and the 2025-12
    `pull_request_target` note (F14). AC18/AC20: SKIP accepted, existing `[github]` line keeps FAILing, PASS line
    `(App id not compared)` when `GATE_APP_ID` is unreadable (F11). AC21: merge rule is P9 (F8). AC22: list completed
    (F9). AC23: expected answer recorded (F7). AC27: `details_url`/`external_id` and log spot check (F15).
  - Security rows: updated, and "please also check" replaced by security's answers. Q1 marked resolved (`4ca`), Q3, Q5,
    Q6 note security's decisions (defaults kept). Header worktrees and Q1 no longer say `4c-app`.
  - Handoff notes: security (done, re-reads the brief), new git-release/whoever-merges line (P9), orchestrator (P5
    timing, P8/P9, optional App id in `PROJECT_CONTEXT.md` with the person's OK).
  - **Person's steps:** P1 refuse later permission requests nobody asked for; P2 confirm only `AutomationTest` is
    selected; P3 rule type Branch, exactly `main`, no wildcard/tag rule, "Allow administrators to bypass" off; P4
    download to a non-synced folder, afterwards exactly one private key listed, exposure → P8; P5 pick the App by name,
    never "Any source", CLI needs the real numeric App id (never -1/null), do it soon after AC27; P6 now says it
    reopens the S14 spoof risk, is temporary, doesn't replace P8, and doesn't work alone after 4cb; P7 run
    bootstrap-check now and then, compare the id by eye if not compared. **New P8** key-compromise runbook (F13).
    **New P9** merge rule for whoever merges (F8).
- **Verified:** read `roles/product-spec.md`, the brief at `7f30e3f`, `specs/4ca/threat-model.md` sections 1-8,
  `ORCHESTRATOR.md` section 5 (stop rule 2). F1-F15 each map to the places above; F11's `PROJECT_CONTEXT.md` idea stays
  an optional note (not a brief change, per the threat model).
- **Left to do:** security re-reads the brief (threat model section 8); then build, tests, gates, AC24/AC25; after merge
  P1-P9 and AC27-AC34; brief for 4cb.
- **Next role must know:** the report logic's fixture list grew (AC7, AC10, AC12, AC20); qa-test should take the
  fixture cases from those ACs. State stays SPEC_READY.

### devops-cicd, 2026-12-03 (build; contract for qa-test)

- **Changed:** `.github/workflows/gate.yml`, `scripts/gate-check.sh`, `scripts/bootstrap-check.sh`, new
  `scripts/gate-report.sh` (all inside Allowed paths). Commits `2ea06a6` (gate-check B4 + header), `dfa9fcb`
  (gate-report.sh), `8ad380f` (gate.yml), `70c4067` (bootstrap-check). No test file touched (qa-test's).
- **Job ids (gate.yml):** `merge-gate` (judge, id unchanged, no `environment:`/`needs:`/secret/`vars.GATE_APP_`),
  `gate-open` (environment `merge-gate`, `permissions: {}`, no `needs`), `gate-report` (`needs: [gate-open,
  merge-gate]`, `if: always()`, environment `merge-gate`, `permissions: contents: read`). Trigger, workflow
  permissions and concurrency unchanged.
- **Judge changes (every 4b/4c step kept):** read step got `id: read`; its **first** API call is now the base read
  with `--include` (`gh api --method GET --include "repos/$REPO/pulls/$PR" --jq '.base.ref'`), the `Date` header
  of that response becomes `read_time` (`date -u -d`, regex-checked; failure = job fails), then the labels read
  (order swapped, still 4 `gh api` calls, all GET). Gate step got `id: gate`; gate-check.sh runs with the same
  arguments, output to `$RUNNER_TEMP/gate-output` (`|| rc=$?`), printed to the log, then
  `gate_output_b64=$(base64 -w0)` and `result_attempt=$GITHUB_RUN_ATTEMPT` to `$GITHUB_OUTPUT`, `exit "$rc"`
  (Gate is still the last step; its exit code is gate-check's). Output over 64 KiB is sent as its first 32 KiB,
  `(cut in the judge job)`, its last 16 KiB (env values are capped at 128 KiB; the last line stays intact).
  Job outputs: `read_time`, `result_attempt`, `gate_output_b64`.
- **App jobs:** each: step "App id is set" (`GATE_APP_ID: ${{ vars.GATE_APP_ID }}` in env, `^[1-9][0-9]*$` else
  `::error::could not get a GitHub App token for merge-gate (GATE_APP_ID is missing or not a number ...)`), token
  step `actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc # v3.4.0` with `app-id`,
  `private-key: ${{ secrets.GATE_APP_PRIVATE_KEY }}`, `owner: ${{ github.repository_owner }}`, `repositories: ${{
  github.event.repository.name }}`, `permission-checks: write` (no `skip-token-revoke`, no other `permission-*`),
  step "Token error" (`if: failure() && steps.token.outcome == 'failure'`, `::error::could not get a GitHub App
  token for merge-gate (GATE_APP_PRIVATE_KEY is missing or not a valid private key, or the App is not installed
  ...: the token step's error names which)`). The action's own error names the input (`'client-id' (or
  deprecated 'app-id')` / `'private-key'`). gate-open then POSTs the check (`name=merge-gate`, `head_sha`,
  `status=in_progress`, `external_id=<run_id>.<run_attempt>.pending`, `details_url=<server>/<repo>/actions/runs/
  <run_id>`, `output[title]=gate running`) and writes `check_id`. gate-report checks out main (no `ref:`,
  `persist-credentials: false`) and runs `bash scripts/gate-report.sh`. No `${{ }}` in any `run:` of these two
  jobs (values via `env:` or runner variables `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, `GITHUB_REPOSITORY`,
  `GITHUB_SERVER_URL`); no head ref/repo/title/body/labels referenced; no cache, artifact or other action.
- **gate-report.sh interface (fixture tests: stub `gh` on PATH, no jq needed):** env `GH_TOKEN`, `GATE_APP_ID`,
  `PR_HEAD_SHA`, `OPEN_CHECK_ID`, `JUDGE_RESULT`, `JUDGE_ATTEMPT`, `JUDGE_READ_TIME`, `JUDGE_OUTPUT_B64`,
  `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, `GITHUB_SERVER_URL`. Calls (exact args in the
  script header), each with explicit `--method`:
  1. `api --method GET repos/<repo>/check-runs/<OPEN_CHECK_ID> --jq <filter>` only if the id is numeric; stub
     answers one TSV line `<app.id>\t<name>\t<head_sha>\t<external_id>`. Used only if all match (app id,
     `merge-gate`, Head, external_id prefix `<run_id>.<run_attempt>.`), else `::warning::` and step 2.
  2. `api --method POST repos/<repo>/check-runs -f name=merge-gate -f head_sha=... -f status=in_progress -f
     external_id=<run>.<attempt>.pending -f details_url=... -f output[title]=gate report -f output[summary]=...
     --jq .id` (stub prints an id). Failure -> exit 1.
  3. Only when `JUDGE_READ_TIME` is invalid: `api --method GET --include rate_limit --jq ...`; stub prints a status
     line, `Date: <RFC 1123>` + CR, a blank CR line, a body; its time is the order key of that failure (fallback
     `1970-01-01T00:00:00Z` with a warning).
  4. Only for a success verdict: `api --method GET --paginate repos/<repo>/commits/<head>/check-runs?check_name=
     merge-gate&filter=all&per_page=100 --jq <filter>`; stub prints TSV lines `<id>\t<app.id>\t<external_id>`.
     Others with app id == GATE_APP_ID and id != own: `<n>.<n>.pending` -> `another run is still open`; time >=
     own read time -> `superseded by a newer run`; anything else malformed -> `another App check can't be ordered`
     (all `failure`, exit 0). List failure -> `could not list the head's App checks`, exit 1.
  5. `api --method PATCH repos/<repo>/check-runs/<id> --silent -f conclusion=... -f external_id=<run>.<attempt>.
     <time> -f details_url=... -f output[title]=<title> -f output[summary]=<summary> -F output[text]=@<file>`
     (the stub should copy the `@file` to inspect the text; gh JSON-encodes all fields).
  Titles/exit codes: `gate-check: PASS` (success, 0); `gate-check: FAIL` (judge failure + last line FAIL, 0);
  `stale attempt: re-run all jobs` (JUDGE_ATTEMPT numeric and != GITHUB_RUN_ATTEMPT, 1); `gate did not run
  (judge job: <result>)` (result not success/failure, 1); `gate output missing` (attempt/read time/base64
  invalid or empty, 1); `gate output does not end with gate-check: PASS` (1); `gate failed before its verdict`
  (judge failure, last line not FAIL, 1). Verdict uses the decoded raw last line (trailing CR removed, exact),
  before sanitizing. Text: summary + fence of backticks longer than any run in the content, tabs -> spaces,
  C0/DEL/UTF-8 C1 controls removed, at most 60,000 bytes with `(cut)`. stdout prints only fixed text and
  validated values; never the decoded output or the token.
- **gate-check.sh B4** (changed, non-exempt workflow files): `FAIL  merge-gate spoofing: <path>: ` + `names the
  merge-gate App's variable or secret (GATE_APP_, line N): ...` / `uses the GitHub App token action
  create-github-app-token (line N): ...` / `declares an environment that may be merge-gate, the GitHub App's
  environment (line N: environment is merge-gate | environment name is merge-gate | environment names merge-gate
  (flow mapping) | ... contains a ${{ }} expression | ... can't be decoded with certainty | ... non-ASCII)`.
  Case-insensitive; the text rules also run when the file can't be read safely. Header: B4 described, AC17
  residuals rewritten (three 4c residuals closed after P5, the 2025-12 `pull_request_target` note, R1-R6; the
  strings `4c-app`, `ANOTHER base branch`, `another branch` kept for the 4c header test).
- **bootstrap-check.sh:** new section `[merge-gate]` after `[github]` (so `[github]` lines and order are
  unchanged): `  PASS  required check merge-gate comes from a GitHub App (app id <n>)`, + ` (App id not compared)`
  when the variable GET fails; `  FAIL  required check merge-gate comes from a GitHub App` with the reason in the
  `fix:` line (`(now: ...)`: not required / any source / GitHub Actions 15368 / GATE_APP_ID differs / protection
  404); `  SKIP  required check merge-gate source (can't read branch protection)` for other errors and gh
  missing/not signed in; `  PASS  GitHub Environment merge-gate exists, deploys only from main` / `  FAIL  GitHub
  Environment merge-gate exists, deploys only from main` (+ fix; 404 fix says `(now: missing)`) / `  SKIP  GitHub
  Environment merge-gate (could not read: ...)`; `--offline`: two SKIP lines. The S19 policy code became a
  function `env_policy` used by both; S19 output checked byte-identical against the old script (5 scenarios).
  `gh_get`/`unreadable` moved to the top level unchanged. Calls: `GET repos/{owner}/{repo}/branches/main/
  protection/required_status_checks`, `.../environments/merge-gate`, `.../environments/merge-gate/
  deployment-branch-policies?per_page=100`, `.../environments/merge-gate/variables/GATE_APP_ID`.
- **AC4 (a) action provenance:** tag `v3.4.0` (also `v3`), SHA `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`, commit
  "chore(main): release 3.4.0 (#415)" 2026-11-18. Proof, from the upstream repo itself: `git ls-remote
  https://github.com/actions/create-github-app-token refs/tags/v3.4.0 refs/tags/v3.4.0^{} refs/heads/main` ->
  `f418cff... refs/tags/v3.4.0` (lightweight tag: no peeled `^{}` line), and `refs/heads/main` is the same SHA;
  `git fetch` of the tag gives object type `commit`; `git merge-base --is-ancestor f418cff up/main` true. (`gh api
  repos/actions/create-github-app-token/...` is refused in this session: repo access not enabled; code-reviewer
  re-checks with `gh api repos/actions/create-github-app-token/git/ref/tags/v3.4.0`.) Note: v3 marks `app-id`
  deprecated in favour of `client-id` (a log warning only); kept because the App id is what the report compares.
- **AC23 (from GitHub's docs at build time, verified, not only security's expectation):** changelog 2025-11-07
  "Actions pull_request_target and environment branch protections changes" (effective 2025-12-08): for
  `pull_request_target` the workflow file and checkout commit "always be taken from the repository's default
  branch", `GITHUB_REF` is the default branch and `GITHUB_SHA` its latest commit, and environment branch rules are
  evaluated against the default branch (for `pull_request` against `refs/pull/N/merge`). So a non-main base runs
  main's `gate.yml` with the environment, "Only PRs into main" fails the judge, the report posts `failure`; no
  side branch's `gate.yml` runs. Matches security's expected answer; AC32 proves it live.
- **Which App check counts:** GitHub's docs don't state it for several runs with one name and app; the check-runs
  REST page says `filter=latest` (the default) "returns the most recent check runs", which is what the merge box
  shows; the order logic (AC12) doesn't depend on it beyond that, and AC31/AC33 observe it live.
- **Verified:** `bash -n` on all four scripts; gate.yml parses (PyYAML; actionlint not available, installing it was
  refused); self-check: no `${{` in any `run:` of gate-open/gate-report, no head ref/repo/title/body/labels in
  them, judge job has no environment/needs/secret/`GATE_APP_`. main's current gate-check.sh and the new one both
  give the spoof PASS line for this PR's gate.yml as head and for the 4cb rename (exempt (b)). B4 smoke cases
  (scalar, quoted production, `${{ }}`, flow, block name, secret, action) behave as listed. gate-report.sh smoke
  run with a stub gh: pass, newer exists, stale attempt, injection (failure, read time unchanged, fence not
  closed, control chars gone), cancelled with no output, real FAIL (exit 0), 70,000-char output (59,993 bytes,
  `(cut)`); the fake token never appears in calls or text. Tests (through `scripts/db-lock.sh`):
  `gate-spoof.test.ts` + `gate-check.test.ts`: 341 passed, 9 failed, all static layout tests (whole-file
  `:\s*write`/`secrets.` scans hit the token step's inputs; the single-job step parser now spans three jobs, so
  `uses` count 4, `bash scripts/gate-report.sh`, last step). `verify-fixes.test.ts -t bootstrap`: the S19 tests
  fail only on exit/FAIL/SKIP counts because their stub answers `required_status_checks` with the protection
  JSON and has no `merge-gate` paths (needs new stub answers, AC20).
- **Deviations / decisions to check:** (1) AC3 says `GATE_APP_ID` appears only as a token-step input; it also
  reaches the "App id is set" steps and the report step's env, because AC9 needs to name a missing id and
  AC10/AC12 compare `app.id == GATE_APP_ID` (the token action outputs no App id). Public value; the secret is only
  a token-step input. (2) Read time comes from the base read, now the read step's first call (`--include`),
  because AC16 keeps the read step at 4 `gh api` calls. (3) When the judge gave no read time, the failure's order
  key is the GitHub server time of the report's own call (never older than a read it may postdate; fail closed).
  (4) Residual added to the header (R4): a check left `pending` (report job couldn't run or mint) makes every
  later run on that head fail closed until a new push, including "Re-run all jobs" (AC12 as written).
- **Left to do:** qa-test: update the 9 static tests (scope to the judge job; allow the token action only in the
  two App jobs, AC4) and the bootstrap stub; new fixtures AC5-AC13 (gate-report.sh), AC14/AC15 (B4), AC17 header,
  AC18-AC20 (bootstrap), AC3/AC4 static. Then security gate, review (re-check the SHA), CI, the person's label;
  AC24/AC25 (orchestrator); after merge P1-P9, AC27-AC34.
- **Next role must know:** report-job steps use default `if:`; whether they run after a whole-run cancellation is
  for AC33 to record. `verify.sh` was not run here (full suite on CI).
- **Fix after qa-test (`9fa5405`):** (1) gate-check.sh B4: an `environment:` flow mapping containing a quote
  or backslash now FAILs as "can't be decoded with certainty" (may be merge-gate), like the plain and block forms
  (was: plain-text match only, so `{ name: "merge\x2dgate" }` and quote forms passed). (2) gate-report.sh: a last
  line containing a NUL byte never equals a verdict line (`$(...)` dropped the NUL, so `gate-check: PA<NUL>SS`
  counted as PASS); NULs elsewhere in the output are still only removed from the shown text. Tests:
  `gate-spoof.test.ts` 308/308, `gate-app.test.ts` 108/108 (through `scripts/db-lock.sh`); `bash -n` clean.

### qa-test, 2026-12-03 (tests)

- **Changed:** `tests/integration/gate-check.test.ts`, `gate-spoof.test.ts`, `verify-fixes.test.ts`, new
  `gate-app.test.ts` and `gate-yml.ts` (shared gate.yml reader, not a test file). Commit `02bf9b5`. Nothing outside
  `tests/integration/**` except this entry.
- **Updated (AC16, no assertion weakened):** the 9 static tests now read the judge job `merge-gate` (steps, Gate is
  last, one `uses:`, token only in the read step). Whole-file rules stay whole-file: the only `write` is
  `permission-checks: write`, once in each App job's token step; the only `secrets.` is
  `private-key: ${{ secrets.GATE_APP_PRIVATE_KEY }}`, once per App job's token step; actions = checkout + the token
  action pinned to `f418cff...` (App jobs only, once each); every checkout `persist-credentials: false`, no `ref:`;
  `permissions: {}` accepted (no scope); bash runs only gate-check.sh (judge) / gate-report.sh (gate-report); the git
  checkout/switch ban now covers all jobs. Added: Gate's `rc=0 ... || rc=$? ... exit "$rc"` is its only exit.
  `verify-fixes`: stub answers for `required_status_checks` and the three `merge-gate` paths (S19 assertions
  unchanged); AC26's "no policy call" narrowed to production's path; `--offline` summary 2 -> 4 skipped plus the two
  new SKIP lines asserted.
- **New coverage:** AC1-AC7, AC9 static (`gate-app.test.ts`: environment only on the App jobs, no `${{` in their `run:`
  blocks, no head ref/repo/title/body/labels/`github.sha`, token inputs exactly app-id/private-key/owner/repositories/
  permission-checks, no cache/artifact/other action, token only as `GH_TOKEN` env, report env list, judge outputs);
  the judge's output writing and read-time parsing run in bash from gate.yml's own text (F2 injection adds no output
  key; >64 KiB cut keeps the last line; Date header only, body `Date:` ignored, none -> exit 1); gate-report.sh
  fixtures with a stub `gh` for AC5, AC7, AC8 (21 cases), AC9, AC10 (13 cases), AC11, AC12 (18 cases), AC13 (control
  chars, fence, 60,000 bytes with `(cut)`, no PR text/token/PEM in log or calls, `-f`/`-F` only). AC14 with main's
  `gate.yml` and `gate-check.sh` at `491996d` (read from git; CI has full history): this PR's gate.yml and the 4cb
  rename exempt under both scripts, + pull_request/push/workflow_dispatch -> NOT_EXEMPT + B4 lines. AC15: 20 B4 FAIL
  cases (variable/secret, token action incl. a fork and any case, scalar/quoted/flow/block environment, `${{ }}`,
  escapes, block scalar), no-label, B1 + B4 lines, 4 negatives, unchanged file passes. AC17 header strings. AC18-AC20:
  every listed case (15368, null, -1, no key, no entry, 123456, protection 403/404, gh missing / not signed in,
  environment missing / all / protected / other / main / two rules / `*` / tag / none / 403, policies 403, variable
  equal / different / 403 / 404 / non-number never printed, `--offline`), and the [github]/S19/other lines
  byte-identical to the base script in 6 scenarios.
- **Results (local, through db-lock):** `gate-check.test.ts` 85/85 pass; `gate-spoof.test.ts` 305 pass, 3 fail;
  `gate-app.test.ts` 107 pass, 1 fail; `verify-fixes.test.ts` 223/223 pass. `tsc --noEmit` and eslint clean.
- **Failing tests = bugs for devops-cicd (scripts not changed by qa-test):**
  1. `scripts/gate-check.sh` lines 458-465 (`envval`, `VK == "F"` branch): a flow-mapping environment is matched by
     substring only, so an escaped or quote-doubled name GitHub decodes to `merge-gate` passes B4 (and B1, no literal
     text). Input: changed `.github/workflows/x.yml` with job `deploy:` / `environment: { name: "merge\x2dgate" }`
     (also `"\u006derge-gate"`, `'merge-''gate'`), `permissions: {}`. Expected: B4 FAIL line
     `declares an environment that may be merge-gate ...`, exit 1. Actual: spoof PASS, `gate-check: PASS`, exit 0.
     (Scalar and block-name escapes already fail as "can't be decoded".) Tests: gate-spoof "AC15: environment:
     { name: ... } (flow, escape / quote doubling)". Suggested: in a flow value, a `\` or `''` (or any quote) fails
     closed like the scalar case.
  2. `scripts/gate-report.sh` line 79: `LAST=$(tail -n 1 "$WORK/out")` drops NUL bytes (bash command substitution),
     so a last line `gate-check: PA<NUL>SS` with judge `success` gives `success` (`gate-check: PASS`, exit 0); AC7
     asks for an exact match on the raw output. Low severity (gate-check writes that line; git paths can't hold
     NUL). Expected: failure, exit 1. Test: gate-app "AC7: success, last line 'gate-check: PA<NUL>SS'".
- **Next role must know:** the AC10 attempt-2 fixture shows R4 in action (an attempt-1 check left `pending` makes the
  attempt-2 report `another run is still open`). AC14/AC19 base comparisons need commit `491996d` in the clone
  (`fetch-depth: 0` on CI; a shallow clone fails those tests with a clear message, never skips). No test needs a
  token or network.

### orchestrator, 2026-12-04 (closed by 4cb AC21)

- **Live checks:** AC27-AC34 were run on throwaway PR #32 on 2026-12-03 and all pass. The record is
  `tasks/4ca/live-checks.md` (brought into the repo by task 4cb, AC20).
- **App pin:** App id 6043332 is pinned as the source of the required check `merge-gate` (AC28, read back).
- **R4:** cause (b) was seen live in AC33 (stuck check 144536096001 `47185444352.1.pending` blocked run 47186139298's
  PASS) and is fixed by task 4cb.
- **Review finding 4:** recorded: a cancelled run's `gate-report` ran and completed its App check (live-checks.md,
  "Review finding 4 / security R4 cause (b)").
- **PR #32's branches:** `chore/9z-live-4ca` (`cf14529`) and `test/9z-side` (`2ba244c`) still exist; the person deletes
  them (tasks/4cb/TASK_BRIEF.md Q4).

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
