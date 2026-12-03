# Task 4ca threat model: the `merge-gate` check comes from a GitHub App the person owns

Author: security (Design), 2026-12-03. Fresh context. No code written, no settings read or changed, no GitHub write
API called, no secret seen.

Inputs read: `roles/security.md`, `rules/security-baseline.md`, `ORCHESTRATOR.md` (3, 3a, 5, 6), `PROJECT_CONTEXT.md`,
`tasks/4ca/TASK_BRIEF.md` (all 34 ACs, Q1-Q7, P1-P7, at `be8f87b`), `.github/workflows/gate.yml` and
`scripts/gate-check.sh` (header, spoof rules, residuals) and `scripts/bootstrap-check.sh` (`[github]` and S19 blocks)
on the same commit, `tasks/lessons.md` L11, `tasks/decisions/2026-12-03-4ed-gate-pull-request-target-policy.md`,
`specs/4g/threat-model.md` (format).

**What this task protects.** `merge-gate` is the merge approval for `main` (ORCHESTRATOR 3a: 0 human reviews).
Every merge to `main` deploys migrations to production through the Supabase integration. A forged green
`merge-gate` therefore means unreviewed code, including migrations, reaches production. Today the required check is
pinned to app 15368 (GitHub Actions), which any workflow job named `merge-gate` (or any workflow with
`checks`/`statuses` write) can satisfy (L11 S14; the 4c stopgap only makes that red and visible). This task moves the
trust from "a job of that name" to "a check run posted with a key only main's `gate.yml` can use".

Ratings: **High** = plausible and gives a green `merge-gate` that shouldn't be green, or exposes the key;
**Medium** = needs a race, an odd input or a second failure; **Low** = fail-closed (only blocks merging) or needs the
person's own account.

---

## 1. Assets

| Asset | Who may access it |
|-------|-------------------|
| App private key (PEM), secret `GATE_APP_PRIVATE_KEY` in environment `merge-gate` | Written once by the person (P4). Readable only by jobs that declare `environment: merge-gate` **and** pass the environment's branch rule (`main`), i.e. only workflow files on `main`. In this repo: only the open job and the report job of `gate.yml` (AC3). Never by agents, never in a file, log, fixture, output, artifact or summary. GitHub stores it encrypted; nobody can read the value back through the UI or API. |
| App installation token (minted per job) | Only the step that uses it, in the open/report job. Lifetime <= 1 h, revoked at job end, masked in logs (AC4). Scope: this repository, `checks: write` (+ metadata read). |
| `GATE_APP_ID` (environment variable) | Not secret (App ids are public). Readable by the same jobs and by repo admins. |
| The App itself (settings, keys, installation) | Only the person's GitHub account (App owner). |
| Branch protection on `main` (required check `merge-gate` pinned to an `app_id`) | Only the person (admin). Agents never change it (AGENT_RULES 18a). |
| Environment `merge-gate` (branch rule, secret, variable) | Only the person (admin). |
| The App `merge-gate` check run on a PR head | Created/updated only by holders of an App token (= the open/report jobs). Its conclusion is what merges. |
| The verdict path: judge job result + gate-check output + read time | Produced by the judge job (main's code reading PR data with git, never executing it). Consumed by the report job. |
| PR-controlled data reaching privileged jobs | File names in gate-check output, branch name, labels, PR number, head SHA. Untrusted. |

No user data, route, UI, role model, payment, upload or AI.

## 2. Baseline rows

| # | Applies? | Control | Owner | Abuse test (qa-test / live) |
|---|----------|---------|-------|------------------------------|
| 1, 2, 4-12 | N/A (confirmed) | No route, UI, data model, prices, payments, single-use items, user roles, AI, HTML rendering of user input or uploads. (Row 8's idea, "who may approve can't be self-granted", is covered by the gate-integrity row below.) | - | - |
| 3 Key in the browser | N/A as written (no client bundle change); its spirit is row 13 here: the key stays in the one place that needs it. | - | - | - |
| 13 Secrets | **Yes** | Key only as environment secret of a main-only environment; only two jobs reference it, only as input of the pinned token action (AC3, AC4); token masked, never echoed/written, revoked at job end (AC4); error messages name the missing input, never a value (AC9); request bodies JSON-encoded, never contain token/PEM (AC13); B4 spoof rule FAILs any other workflow naming the secret/env/action (AC15); the person downloads the `.pem` only to a non-synced folder and deletes it (P4, F12). Gitleaks (CI, full history) keeps its default private-key rule. | devops-cicd, the person (P4) | AC3, AC4, AC9, AC13, AC15, AC34; F2, F3 fixtures |
| 14 Query your database / no agent production write | **Yes, indirectly** | `merge-gate` guards the only path from a branch to production (merge -> Supabase integration deploy). A forged pass is an agent production write. Controls: everything in the gate-integrity row. | devops-cicd, the person | as below |
| Gate integrity (L11 S14 and retarget variant, 4c AC25 residuals; not a numbered row) | **Yes, main subject** | Pin `merge-gate` to the App id (P5); App check posted only by main's `gate.yml`; verdict = judge `success` in the same attempt AND `gate-check: PASS` (AC7, AC8); fail closed on every error (AC8-AC11); latest read wins with a defined order (AC12, F4); judge job untouched (AC2); spoof rules kept (AC14-AC16); bootstrap pin check (AC18-AC20). | devops-cicd, qa-test, the person (P5) | AC2, AC5-AC12, AC14-AC16, AC18-AC20, AC27-AC34; F1-F7 fixtures |
| Untrusted input into a privileged job | **Yes** | No `${{ }}` inside `run:` in the App jobs (F1); judge output passed encoded (F2); verdict computed on raw output, summary sanitized only for display (F2); read time never parsed from PR-influenced text (F4); summary in an unclosable fence, JSON-encoded body (AC13). | devops-cicd | AC3, AC13; F1, F2 static/fixture tests |

## 3. Trust boundaries

```
 PR author (any GitHub user, forks included)            the person (owner/admin)
   | pushes commits, edits PR, opens/retargets            | App settings + key (P1, P2, P4)
   v                                                      | environment merge-gate (P3)
 [B1] PR head tree, branch name, file names  ---------    | branch protection pin (P5/P6)
   | read with git only (never checked out/executed)  |   v
   v                                                  |  GitHub (stores secret, enforces env branch rule,
 judge job "merge-gate" (main's code, GITHUB_TOKEN    |  decides which check counts)
 read-only, no environment, no App secret)            |
   | job outputs: result (from GitHub), encoded       |
   | gate-check output, read time, attempt  [B2]      |
   v                                                  |
 open job / report job (main's code, environment merge-gate, App key -> token)  [B3]
   | POST/PATCH check-runs on head SHA only
   v
 App check "merge-gate" on the PR head  --[B4: branch protection counts only app_id = App]-->  merge into main
                                                                                               -> production deploy
```

- **B1 (PR data -> trusted code):** unchanged from 4b/4c. `pull_request_target` runs main's `gate.yml`; the PR commit
  is only read. Nothing from the PR is executed in any job of `gate.yml`.
- **B2 (judge -> report):** the judge job holds no secret but processes PR-controlled text. Its outputs are data to the
  report job: validated, decoded, never evaluated.
- **B3 (key holders):** only jobs whose workflow file is on `main` and that declare the environment. `pull_request`,
  `push` on other branches, `workflow_dispatch` on other branches and fork workflows can't reach the key (environment
  branch rule; fork `pull_request` runs get no secrets at all).
- **B4 (what merges):** after P5, only a check run named `merge-gate` from the App's id. Before P5 (phases 1 and 2a),
  B4 is still "any GitHub Actions job named `merge-gate`": this task adds **no** protection until P5.

### pull_request vs pull_request_target vs workflow_run

- **`pull_request`** runs the PR's own workflow files on the merge ref with a read-only token and, for forks, no
  secrets. It must never hold the App key or token: a PR controls that code. Guaranteed by the environment's branch rule
  (the run's ref is `refs/pull/N/merge` or the head branch, never `main`) and, as defense in depth, by B4 of
  `gate-check.sh` (AC15) and AC34 live.
- **`pull_request_target`** runs main's `gate.yml` with main's ref. That is why the key can be used there at all, and
  why **nothing from the PR may run in those jobs**: a `pull_request_target` job that checks out and runs PR code with a
  secret is the classic "pwn request". Controls: AC3 (no checkout/fetch of the PR in the App jobs, base checkout without
  `ref:`), the judge job keeps its "read with git only" rule, and the 4ed Actions policy allows `pull_request_target`
  only for `.github/workflows/gate.yml`.
- **Environment rule with `pull_request_target` (AC23).** Security's reading of GitHub's change announced on
  2025-11-07 (effective 2025-12-08, "Actions pull_request_target and environment branch protections changes"):
  `pull_request_target` always takes the workflow file and `GITHUB_REF`/`GITHUB_SHA` from the **default branch**, whatever
  the PR's base, and environment branch rules are checked against that ref. Consequences, to be confirmed by devops-cicd
  from the docs at build time (AC23) and live (AC32):
  1. Every PR event (any base, forks included) runs **main's** `gate.yml`, and its open/report jobs **do** get the key.
     That is intended: the code is main's. It means the key is used on every PR event from anyone, so the "no PR code"
     rule above is the control that matters, not the branch rule.
  2. A side branch's `gate.yml` should never run for `pull_request_target`, which would also close the 4c residual
     "another base branch's gate run" independently of the pin. If the docs say otherwise (base branch's workflow runs),
     then the environment rule is checked against that base ref, which is not `main`, so the side branch's copy can't
     get the key. Either way no non-main copy can post an App check; AC32 records which case is live.
  3. Older behaviour (before that change) evaluated environment rules for `pull_request` against the **head branch
     name**, so a fork branch named `main` could pass a `main` rule. Fork `pull_request` runs get no secrets anyway;
     AC34 covers a same-repo branch. Residual R6.
- **`workflow_run`** is not used by this task. If the gate is later moved off `pull_request_target` (L4ed.1), the
  `workflow_run` job is privileged too: it must not trust artifacts or outputs of the PR-triggered run (artifact
  poisoning), must take the head SHA from the event and re-check it against the PR, and must never run PR code. Recorded
  here as a condition for that future task, not as a requirement now.

## 4. Threats and controls

| # | Threat | Rating | Controls |
|---|--------|--------|----------|
| T1 | Transition spoof: an Actions job named `merge-gate` satisfies protection until P5; a wrong P5 (source "Any source") or a P6 rollback keeps/reopens it | **High** until P5, then closed | P5 pins by `app_id` (F10), AC28, AC29, bootstrap AC18 |
| T2 | PR code runs with the key or token (pwn request) | **High** | AC2, AC3, AC34, 4ed policy, F1 |
| T3 | Key exfiltration (log, output, summary, file, synced download folder, second key) | **High** | AC3, AC4, AC9, AC13, P4 + F12 |
| T4 | Token over-scoped, long-lived or logged; action not what its SHA claims | **Medium** | AC4 + F3 |
| T5 | Stale or reordered verdict wins (concurrency, re-run, equal read times, in-progress checks) | **Medium** | AC6, AC11, AC12 + F4, F5 |
| T6 | Report job completes another run's / another head's check | **Medium** | AC5, AC10 + F6 |
| T7 | Output injection judge -> report (newline in a file name fakes an output key or the PASS line) | **Medium** | F2 |
| T8 | Summary text abuse (markdown, fence break, workflow commands, size) | **Low** | AC13, F2 |
| T9 | Stale green on the same commit when the App can't post (AC21) | **Medium** (residual) | AC21 rule + F8 |
| T10 | Label freshness weakened by the new jobs | **Low** if F5 holds | judge unchanged (AC2), AC11, AC30 |
| T11 | Forks | **Low** | judge fork rule unchanged; no PR code; F1 |
| T12 | Who else can post an App check (environment/branch-rule edits, admin, key holder) | **Medium** (residual) | AC22 + F9 |
| T13 | Bootstrap pin check silently SKIPs (Q5) | **Low** | AC18/AC19 + F11 |
| T14 | Rollback P6 and key-compromise response | **Medium** | F10, F13 |
| T15 | Cache poisoning / extra actions in the privileged jobs | **Low** | AC4 (only checkout + token action) + F3 |

### T1. Transition spoof (High until P5)

Phase 1 and 2a: branch protection still counts any GitHub Actions check named `merge-gate`. A PR adding
`x.yml` with a `merge-gate` job is still only caught by the 4c stopgap (red Actions check from the real gate, plus
GitHub's 4c AC30 behaviour, which gave no guarantee). The App check posted in phase 1 is **informational only**; nobody
may treat its presence as protection until P5 is done and AC28/AC29 pass.

Why P5 must pin the **source to the App id**, not just keep the name: the required check is matched by name **and**
`app_id`. With `app_id` 15368 any workflow job wins; with "Any source" (`app_id: -1` / null in the API) **any** app,
workflow token or commit status named `merge-gate` wins, which is weaker than today. Only `app_id = <the App id>`
closes S14, the retarget variant and the "status posted by another workflow" residual: GitHub Actions can't post a check
as another App, and only key holders can post as the App.

During phase 2 the judge job is still named `merge-gate`, so two `merge-gate` checks show on every head (Actions and
App). That's harmless after P5 (only the App one is required) but confusing: the person must read the required one
(it shows "Required" in the checks list). 4cb removes the Actions one.

### T2. PR code with the key (High)

Controls already in the brief: AC2 (judge has no environment, no secret, no `vars.GATE_APP_`), AC3 (only open/report
jobs use the environment; neither checks out or fetches the PR; base checkout without `ref:` and with
`persist-credentials: false`), AC34 (a PR workflow can't get the secret), 4ed policy (no other workflow can use
`pull_request_target`). Gap: AC3's wording about interpolation, see F1.

### T3. Key exfiltration (High)

The key only ever exists in: the person's download folder (minutes), the environment secret, the token action's memory.
Controls: AC3/AC4/AC9/AC13; no `set -x`/`ACTIONS_STEP_DEBUG` dependence (secrets stay masked in debug logs, but a
derived value, e.g. a base64 of the key, would not be: the key must never be transformed by our own code, which is a
reason to keep Q3's default). P4 gaps: F12.

### T4. Token scope (Medium)

Requested: `owner` and `repositories` set explicitly to this repository, `permission-checks: write` only (the token then
has metadata read implicitly). The App itself has only Checks R/W + Metadata R (P1, Q4), so even an unscoped token can't
do more; the request-side down-scoping is defense in depth if the person later adds permissions or repositories.
`actions/create-github-app-token` masks the token and revokes it in its post step unless `skip-token-revoke` is set.
Installation tokens expire after 1 hour regardless. Pinning by SHA only helps if the SHA is the upstream release: see
F3.

### T5. Stale or reordered verdict (Medium)

Several runs can exist for one head (label, unlabel, edit, re-run). Which App check counts is GitHub's rule for several
check runs with one name and app on one commit (the most recently created one; devops-cicd confirms with the doc link
per the brief's Handoff note). Dangers: an older read (label still on) posting `success` on a check created **after**
the newer read's check; equal read times; a newer run whose check is still `in_progress` (no read time yet). Controls:
cancel-in-progress (older run's judge is cancelled -> failure), AC6 (pending first), AC11 (stale attempt), AC12 (latest
read wins). AC12 as written leaves the order key, the source of the other check's read time and the equal case open:
F4.

### T6. Wrong check completed (Medium)

The App token can PATCH **any** check run the App created on any commit in the repo. A report job that trusts a check
id from a job output without checking it could complete another run's or another head's check. Control: F6.

### T7. Output injection judge -> report (Medium)

gate-check prints PR-controlled file names. Writing that output to `$GITHUB_OUTPUT` with a fixed heredoc delimiter lets
a file name containing a newline plus the delimiter end the value early and add lines such as `read_time=2099-...` or
`attempt=2`, which the report job would then trust. A file name can also put the text `gate-check: PASS` on a line of
its own. Control: F2. (The verdict also requires the judge job's `result` from GitHub, which output can't fake, so the
worst case without F2 is a wrong order decision in T5, not a PASS from nothing.)

### T8. Summary text abuse (Low)

Covered by AC13 (control characters removed, unclosable fence, JSON-encoded body, 60,000-character cut). Two additions
in F2: compute the verdict before sanitizing/cutting, and never print PR-derived text to the report job's log (a printed
`::stop-commands::` or `::add-mask::` line is interpreted by the runner).

### T9. Stale green when the App can't post (Medium, residual)

AC21 as written. A newer event whose open job can't mint a token leaves the older green App check on the same head. The
"never merge while the latest gate run is red or running" rule depends on whoever merges looking. F8 makes it a checked
step for agents.

### T10. Label freshness (Low)

The `framework-change-approved` label rule lives in the judge job and `gate-check.sh`, both unchanged (AC2, AC16). The
App check only republishes the judge's verdict of the same attempt, so it inherits: label applied by the owner as a
`User` after the last protected push, label currently on (read at run start, not from the payload), base currently
`main`. What could weaken it: a report job reusing a judge result from an earlier attempt (AC11 closes), or an older
run's success winning over a newer unlabel run (T5/F4). AC30 and AC33 prove it live. No other change needed.

### T11. Forks (Low)

Fork PRs trigger `pull_request_target` without approval, so the open/report jobs mint tokens on fork events. That is
safe because no fork code runs (T2) and the token is only used to post on the fork's head SHA. The judge job already
refuses protected changes from forks (no push activity). A fork PR with only non-protected changes and valid gate files
can pass, as today (it still needs someone with write access to merge). F1 keeps fork-controlled values (head ref,
head repo name, title) out of `run:` blocks.

### T12. Who else can post an App check (Medium, residual)

AC22 lists them. Complete list after P5: (a) any workflow file on `main` that declares `environment: merge-gate` and is
triggered with a `main` ref (`pull_request_target` limited to `gate.yml` by the 4ed policy; `push` to main, `schedule`,
`workflow_dispatch` on main for any other workflow), all of which need a merged PR, i.e. the gate and the label; (b)
anyone holding the private key or a live token (<= 1 h); (c) the person's account: App settings (new key), environment
secret/variable/branch rule, and an agent using that account's credentials (same residual as gate-check's last bullet);
(d) GitHub itself. Repo admins can also widen the environment's branch rule (e.g. add a branch they push to) and then
run a job there. F9 adds (a) and (c) to AC22.

### T13. Bootstrap SKIP (Q5) (Low)

When protection is unreadable the new pin line SKIPs. Residual risk is small because the **existing** `[github]` line
already FAILs in exactly those cases (gh missing/not signed in, or the protection GET failing), so bootstrap-check still
exits 1. The real residual is that bootstrap-check doesn't run in CI (no workflow calls it, and `GITHUB_TOKEN` can't
read protection): a later un-pin (P6 or a mistake) is only noticed when the person runs it. F11.

### T14. Rollback and compromise (Medium)

P6 (source back to GitHub Actions) restores exactly today's state, including S14 and the 4c residuals: it's a safe
rollback for a **broken** App, not for a **compromised** one (it's actually right then too, because it stops counting
the App, but the key must still be revoked). After 4cb merges there is no Actions `merge-gate` job, so P6 would lock
main. F10, F13.

### T15. Extra code in the privileged jobs (Low)

`pull_request_target` jobs share the cache scope of `main`; a cache restored into a job holding the key is a code path
the PR may have influenced elsewhere. AC4 allows only `actions/checkout` and the token action; F3 makes "no cache" and
"no other action" explicit for the two App jobs.

## 5. Findings (numbered; each is a required change to the brief unless marked "note")

- **F1 (AC3, ambiguous wording).** AC3 says the App jobs don't interpolate a `github.event.*` value "other than
  `pull_request.number` and `pull_request.head.sha` into a `run:` block (values go through `env:`)". Required wording:
  "no `${{ }}` expression of any kind appears inside a `run:` block of the open or report job; every value (including
  `pull_request.number`, `pull_request.head.sha`, `github.run_id`, `github.run_attempt`, needs outputs) reaches the
  script only through `env:`; `github.event.pull_request.head.ref`, `head.repo.*`, `title`, `body` and label names are
  not referenced at all in those jobs." Static test: grep the two jobs' `run:` blocks for `${{`.
- **F2 (AC7/AC13, judge -> report data).** Add to AC7: the judge passes its gate-check output **base64-encoded** in one
  job output (or with a delimiter of >= 128 random bits per run), and passes `result_attempt` and `read_time` as separate
  outputs written by trusted steps; the report job validates them by regex (`^[0-9]+$`;
  `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$`) and treats anything else as "output missing" (AC8 failure).
  The verdict's "last line is `gate-check: PASS`" is evaluated on the decoded raw output (CR stripped, exact match),
  **before** sanitizing/cutting for the summary. The report job never prints decoded PR-derived text to its log.
  Fixture: a file name containing `\nread_time=2099-01-01T00:00:00Z\n` and one containing `\ngate-check: PASS` (with
  judge result `failure`) -> failure, read time unchanged.
- **F3 (AC4, action provenance and scope).** Add: (a) devops-cicd records in the Handoff the release tag, the full SHA,
  and proof that the SHA is the tag's commit in `actions/create-github-app-token` itself (e.g. `gh api
  repos/actions/create-github-app-token/git/ref/tags/<tag>`, dereferencing an annotated tag) because a SHA that exists
  only in a fork of the action's repo also resolves in `uses:`; code-reviewer re-checks it. (b) `skip-token-revoke` is
  not set; `owner`, `repositories` and `permission-checks: write` are set; no other `permission-*` input. (c) The two
  App jobs use no `actions/cache`, no `cache:` input, no `upload-artifact`/`download-artifact`, and no action other than
  `actions/checkout` (report job only, if `gate-report.sh` is used) and the token action. Static tests for (b) and (c).
- **F4 (AC12, order key, answers "server time?").** Replace AC12's comparison with: the read time is **GitHub server
  time** (the `Date` header of the first read call in the judge's read step, converted to UTC
  `YYYY-MM-DDTHH:MM:SSZ`; runner clocks differ between jobs and runners). Each App check carries its order key only in
  `external_id`, written by our code in a fixed format, e.g. `<run_id>.<run_attempt>.<read_time or "pending">`; the
  open job writes `pending`, the report job sets the read time when it completes. The read time is never parsed from
  the check's output text (it contains PR-derived lines). Order = (read time, run id, attempt). When listing the head's
  App checks use `check_name=merge-gate`, `filter=all` (the API default `latest` hides older ones) and keep only
  `app.id == GATE_APP_ID`. The report job writes `success` only if no other App check on the head has a **greater or
  equal** order key, a `pending` key, or a malformed `external_id`; otherwise it completes its own check `failure`
  ("superseded by a newer run" / "another run is still open"). AC12's "equal -> write" becomes "equal -> failure"
  (with second resolution, equal reads can't be ordered: fail closed). A rare false failure is cured by the next event.
  Fixture cases to add: other check `pending`; equal time with lower run id; equal time with higher run id.
- **F5 (AC11, re-run of an old run).** State explicitly: "Re-run all jobs" of any run (including one created before the
  latest push or a retarget) gets a fresh read time and so may win the order of F4 if its judge passes; that's correct
  because the read is current. A re-run of only the report or open job (attempt N > judge's attempt) is always "stale
  attempt" failure, also when the open job's check id comes from an earlier attempt (its `external_id` names a
  different attempt, see F6).
- **F6 (AC10, check id from a job output).** Before PATCHing, the report job GETs the check id it received and proceeds
  only if `app.id == GATE_APP_ID`, `name == merge-gate`, `head_sha == Head`, and `external_id` starts with this run's
  `<run_id>.<run_attempt>.`; otherwise it ignores the id and either creates its own check (then completes it) or fails.
  Fixture: id of a check on another head; id of a check from another run; id from attempt 1 in attempt 2.
- **F7 (AC23, expected result).** Add the expected answer from section 3 so the build isn't blocked on it: with the
  2025-12 GitHub behaviour, a non-main base runs main's `gate.yml` (with the environment), and the "Only PRs into main"
  step makes the judge fail, so the report posts failure. Only if the docs show a non-main base's own `gate.yml` runs
  **and** passes the `main` environment rule does the brief come back to security. AC32 records which case is live.
- **F8 (AC21/Q6, make the merge rule checked).** Keep Q6's default (no extra required Actions check). Add to the
  Handoff for git-release / whoever merges: before merging, `gh api
  "repos/{o}/{r}/actions/workflows/gate.yml/runs?event=pull_request_target&head_sha=<head>"` and require that the most
  recently **created** run for the head (all attempts) has `status: completed`, `conclusion: success`, and that the
  App check's `external_id` names that run. If not, don't merge. The person follows the same rule when merging by hand.
- **F9 (AC22, list incomplete).** Add: "any other workflow on `main` that declares `environment: merge-gate` (push,
  schedule, workflow_dispatch on main); the 4ed Actions policy keeps `pull_request_target` to `gate.yml` only; any
  agent or tool acting with the person's account credentials; repo admins widening the environment's branch rule."
- **F10 (P5/P6 wording, the person).** P5: "pick `automationtest-merge-gate` by name; never 'Any source'" and, if using
  the command line, the body must carry the numeric App id (never `-1`/null). The App only appears in the source list
  if it posted a `merge-gate` check on this repo recently, which AC27 ensures; do P5 soon after AC27. P6: say what
  rollback reopens: "this brings back the S14 spoof risk the App closed (4c stopgap only); use it only while you fix the
  App, then do P5 again; it does not replace F13 if the key may be exposed." Add the 4cb note to P6: after 4cb, P6
  alone locks `main`; the rollback then needs a revert PR (judged by the App check) or the person temporarily
  re-pinning to a source that still posts.
- **F11 (AC18/Q5, accept SKIP with two clarifications).** Keep Q5's default SKIP, and add to AC18: (a) the existing
  `[github]` protection line keeps FAILing when gh is missing/not signed in or protection is unreadable (don't
  "harmonize" it to SKIP); (b) when `GATE_APP_ID` is unreadable the PASS line says `(App id not compared)` so the person
  compares by eye with the App page. Note (not a brief change): after P1 the orchestrator may propose recording the App id
  (public, not secret) in `PROJECT_CONTEXT.md` (the person's OK needed) so a later task can compare against a committed
  value.
- **F12 (P1-P4, the person).** P4: "Download the `.pem` to a local folder that is **not** synced (not OneDrive,
  iCloud, Dropbox, Google Drive; on Windows the default Downloads folder may be redirected to OneDrive), paste it into
  the secret, then delete it (and empty the bin). Afterwards the App's 'Private keys' list shows **exactly one** key;
  delete any other." P1: keep "Where can this App be installed: Only on this account" and permissions exactly as listed;
  if GitHub asks to accept new permissions later, refuse unless a task asked for them. P2: confirm "Only select
  repositories" lists only `AutomationTest`. P3: if the environment page offers "Allow administrators to bypass
  configured protection rules", turn it off (costs nothing here); the branch rule type is **Branch**, name `main`, no
  wildcard, no tag rule.
- **F13 (new: key compromise, the person).** Add a short runbook next to P6 (stop rule 2 applies): (1) on the App page
  delete the exposed key (that invalidates it at once; existing tokens die within 1 h), (2) generate a new key and
  replace the secret (P4), (3) if the App's settings or installation may be compromised, suspend/uninstall the App and do
  P6 until fixed (main is locked for App-pinned merges meanwhile: fail closed), (4) security lists App `merge-gate`
  check runs on recent heads and confirms each `external_id`/`details_url` names a real `gate.yml` run (forged ones
  won't), and reviews anything merged since the possible exposure.
- **F14 (AC17/gate-check header, note).** The header's residuals list should also say, once confirmed by AC23/AC32,
  whether "another base branch's gate run" was already closed by GitHub's `pull_request_target` change, and add the
  new residuals R1-R6 below in the wording security confirms at the gate.
- **F15 (AC27, note).** Before P5, also record on the throwaway PR that the App check's `details_url`/`external_id`
  name the run that posted it, and that the job log of the open/report jobs shows no token, PEM fragment or `***`
  beyond the masked token line (spot check, never print values).

## 6. What the person must do differently from P1-P6

1. P1: as written, plus F12 (installable only on this account; refuse later permission requests nobody asked for).
2. P2: as written; confirm only `AutomationTest` is selected.
3. P3: as written, plus turn off "Allow administrators to bypass" if shown; exactly one **branch** rule `main`.
4. P4: download the `.pem` to a non-synced folder; afterwards check the App lists exactly one private key.
5. P5: choose the App **by name**, never "Any source"; with the CLI, the real numeric App id. Do it soon after AC27.
6. P6: understand it reopens S14 (temporary only); after 4cb it no longer works alone. If the key may be exposed,
   follow F13 (delete the key first), not just P6.
7. New: whoever merges (agent or person) follows F8 (latest gate run for the head completed and green) before merging.

## 7. Residuals (accepted unless the person decides otherwise)

- **R1 (AC21):** stale green on the same head while the App can't post; mitigated by F8.
- **R2 (AC22/T12):** the person's account, admins, a future main workflow declaring the environment, or the key holder
  can post an App check. Same trust as the label today.
- **R3:** bootstrap-check (not run in CI) is the only automated detector of an un-pin; the person runs it (P7 and
  periodically).
- **R4:** F4's fail-closed order can make a correct PASS show `failure` after a race; the next event fixes it.
- **R5:** before P5, nothing from this task protects `main` (T1).
- **R6:** a fork PR from a branch named `main` and older GitHub environment-rule behaviour (section 3, point 3); fork
  `pull_request` runs get no secrets, so no key exposure.

## 8. Done when (design)

Every applicable row in section 2 has a control, an owner and a test; F1-F6 are added to AC3, AC4, AC7, AC10, AC11,
AC12 as fixture/static tests by qa-test; F7-F13 are reflected in the brief's AC23, AC22, Q5/AC18, P1-P6 and the merge
handoff before the build starts (product-spec/orchestrator edit the brief; security re-reads it).
