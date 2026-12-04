# Task 4cb threat model: judge job renamed to `gate-run`; leftover `pending` App checks no longer block a PASS (R4)

Author: security (Design), 2026-12-04. Fresh context. No code written, no settings, labels or secrets read or changed,
no GitHub write API called.

Inputs read (branch `ci/4cb-gate-run-rename` at `857fe35`): `roles/security.md`, `ORCHESTRATOR.md` (1, 3, 3a, 5, 6),
`rules/security-baseline.md`, `tasks/4cb/TASK_BRIEF.md` (all, AC1-AC26, Q1-Q5 with their defaults, P6b),
`specs/4ca/threat-model.md` (T1-T15, F1-F15, R1-R6), `specs/4ca/security-gate.md` (G3, section 8),
`.github/workflows/gate.yml`, `scripts/gate-report.sh`, `scripts/gate-check.sh` (header, B2, S14-A, exempt gate
file), the `[merge-gate]` block of `scripts/bootstrap-check.sh`, `tasks/4ca/TASK_BRIEF.md` P9,
`/mnt/project-files/4ca/live-checks.md` (AC33).

**What this task touches.** `merge-gate` is the merge approval for `main`, and every merge deploys to production
(4ca threat model, "What this task protects"). Since 4ca P5 (live AC28, 2026-12-03) branch protection counts only the
check `merge-gate` from App id 6043332, and that check is written only by `gate-open` / `gate-report` of main's
`gate.yml`. 4cb changes (1) the name of the Actions judge job, which no longer matters to branch protection, and
(2) the **order decision** in `gate-report.sh`, which is the only place where an older read's verdict is kept from
counting. Part (2) is the security-relevant change: every new rule there can only turn a `failure` into a `success`,
so a wrong rule means an approval that shouldn't exist.

Ratings as in 4ca: **High** = plausible, gives a green `merge-gate` that shouldn't be green or exposes a secret;
**Medium** = needs a race or a second failure; **Low** = fail closed (only blocks merging) or needs the person's own
account.

---

## 1. Assets

| Asset | Who may access it |
|-------|-------------------|
| App `merge-gate` check runs on a PR head (their conclusion and `external_id`) | Written only by App-token holders: `gate-open` and `gate-report` of main's `gate.yml` (4ca R2 lists the rest). After 4cb `gate-report` writes **only** this run attempt's own checks (its completed check and, AC9, its own leftover). It never writes another run's check. |
| `external_id` order key `<run_id>.<run_attempt>.<read time or "pending">` | Written only by our code with the App token. It is data that drives the order decision. PR authors can't write it. |
| App private key, App installation token | Unchanged from 4ca (row 13 below). 4cb adds no secret and doesn't touch the key. |
| `GITHUB_TOKEN` of the `gate-report` job (**new use**) | Minted by GitHub per job. After 4cb: `contents: read`, `actions: read`, nothing else. Used for exactly one kind of call: `GET repos/<repo>/actions/runs/<numeric id>`. Never for check runs. Lives at most for the job, masked in logs. |
| Workflow-run metadata of this repository (`path`, `event`, `status`, `run_attempt`, `id`) | Readable by `actions: read` (and anonymously, the repo is public). Written by GitHub only. Trusted as GitHub's statement, validated field by field. |
| Branch protection pin (`merge-gate` from App 6043332), environment `merge-gate` | Only the person. Unchanged. 4cb's rollback (P6b) is the person's. |
| Actions check `gate-run` (new name of the judge job's check) | Any workflow job named `gate-run` can post one. **Nothing may treat it as approval** (section 4, T1). |

No user data, route, UI, role model, payment, upload or AI.

## 2. Baseline rows

| # | Applies? | Control | Owner | Abuse test (qa-test / live) |
|---|----------|---------|-------|------------------------------|
| 1, 2, 4-12 | N/A (confirmed, as in 4ca) | No route, UI, data model, prices, payments, single-use items, user roles, AI, HTML rendering of user input or uploads. | - | - |
| 3 Key in the browser | N/A as written (no client change); spirit covered by row 13. | - | - | - |
| 13 Secrets | **Yes, unchanged** | No new secret. The App key and token stay as in 4ca (AC2: token action, SHA, inputs, `permission-checks: write` only). The new `GITHUB_TOKEN` use is not a stored secret but is handled like one: passed only through `env:`, under a name `gh` doesn't read by itself, only into the one GET (F3). | devops-cicd | 4ca AC3, AC4, AC9, AC13 fixtures unchanged; AC13 (4cb) token-per-call fixture; F3 static tests |
| 14 Query your database / no agent production write | **Yes, indirectly** | A forged or stale green `merge-gate` is a production write. Controls: the gate-integrity row. | devops-cicd, the person | as below |
| Gate integrity (L11 S14, 4ca T5/T6; not a numbered row) | **Yes, main subject** | The order decision keeps 4ca's rules for every other run's check; a `pending` check of another run is skipped only under the tightened "Finished run" rule (F1, F2); no check of another run is ever written (AC12, F5); the own leftover is only ever set to `failure` (AC9, F4); the judge job is renamed but otherwise unchanged and never gets the environment or a secret (AC1, F8); P6b verifies the revert by workflow path and event, never by a check name (F6). | devops-cicd, qa-test, the person (P6b) | AC1-AC5, AC8-AC13, AC23-AC25; fixtures in section 6 |
| Token scope in a privileged job | **Yes (new)** | Only `gate-report` gets `actions: read`; its job `permissions:` is exactly `contents: read` + `actions: read`; no workflow-level change; no `actions: write` anywhere (gate-check B2 FAILs it); App token request unchanged (AC13, F3). | devops-cicd | AC13 static + token-recording fixture; AC4 B2 fixtures |
| Untrusted input into a privileged job | **Yes** | The run id and attempt for the lookup come from `external_id` (our own data read back from the API), are regex-checked before use and go only into a numeric URL path segment (F2). API answers are validated before any use and are never printed raw. Nothing PR-derived is added to the report's requests or log. 4ca F1/F2 (no `${{ }}` in `run:`, base64 judge output) unchanged. | devops-cicd | AC11 malformed fixtures, F2 fixtures, 4ca AC3/AC13 |

## 3. Trust boundaries

```
 PR author (anyone, forks included)                      the person (owner/admin)
   | pushes, labels? (no: only the owner's User label counts)| branch protection pin (P5), P6b rollback
   v                                                        |
 [B1] PR head tree, file names, branch name                 |
   | read with git only by the judge job "gate-run"         |
   v                                                        v
 gate-run (main's code; workflow token: contents read, pull-requests read; no environment, no secret)
   | outputs: read_time, result_attempt, gate_output_b64   [B2, unchanged]
   v
 gate-report (main's code; environment merge-gate)
   |-- App token (checks: write) ---------> GET/POST/PATCH check-runs: own checks only           [B3]
   |-- GITHUB_TOKEN (contents, actions: read) -> GET actions/runs/<id> only (NEW)                 [B5]
   |        answer = GitHub's statement about a run of this repo: validated, never trusted blindly
   v
 App check "merge-gate" on the PR head --[B4: protection counts app_id 6043332 only]--> merge -> production
```

- **B1, B2, B3, B4:** unchanged from 4ca section 3. The judge job keeps every 4ca property under its new id
  (AC1: no environment, no secret, no `vars.GATE_APP_`, read with git only).
- **B5 (new): report job -> Actions API with `GITHUB_TOKEN`.**
  - *Direction of trust:* the report job trusts GitHub's answer about a run's `path`, `event`, `status`,
    `run_attempt`, `id` of **this** repository (the URL is repo-scoped; another repo's run id gives 404). It does
    **not** trust that the answer exists, is well formed, or is about the run it asked for: each field is checked
    (F2). Any doubt keeps the check `pending` (fail closed).
  - *What the token can do:* read Actions data (runs, jobs, logs, artifacts) and contents of this public repository,
    nothing else. It can't write checks, statuses, labels, environments or re-run anything. A leak gives an attacker
    nothing the public repo doesn't already give, for at most the job's lifetime. If the repo ever goes private,
    it would expose run logs/artifacts for that time; they contain no secret (4ca row 13).
  - *Fork PRs:* `pull_request_target` gives the base repo's token with the declared permissions also for fork
    events. That is safe because no PR code runs in the job (4ca T2), and the token is only used for the GET.
  - *Who chooses the run id:* only our code (written into `external_id` with the App token). A PR author can't
    create an App check. The only ways to plant an arbitrary `external_id` are the App key, a live App token, or a
    workflow on `main` with the environment (4ca R2): at that point the attacker can post `success` directly, so the
    lookup adds no new path. Still, every check is defense in depth (F1, F2), because a bug in our own code could
    write a wrong key.

### What the old name was relied on for (rename, AC1-AC7)

| Place | Relies on | After 4cb |
|-------|-----------|-----------|
| Branch protection | check `merge-gate` from App 6043332 | unchanged, never on a job name |
| `gate.yml` `gate-report` | `needs.merge-gate.*` | `needs.gate-run.*` (AC1; a leftover `needs.merge-gate` would evaluate to empty, i.e. "gate output missing": fail closed, but AC1 forbids it) |
| Merge rule P9 (4ca) | `actions/workflows/gate.yml/runs?event=pull_request_target&head_sha=` and the App check's `external_id` | unchanged: by workflow **file** and **event**, never by job or check name. A PR's own copy of `gate.yml` with a `pull_request` trigger runs as event `pull_request` and is filtered out (and gate-check FAILs it, 4c AC15). |
| `bootstrap-check.sh` | required context `merge-gate` and its `app_id` | unchanged; only the fix text (AC6) |
| `gate-check.sh` S14-A reserved names | `merge-gate`, `gate` | unchanged; `gate-run` is **not** reserved (F8) |
| 4ca P6 rollback | the Actions job named `merge-gate` | gone: P6b (T5, F6) |
| Tests (`JUDGE_JOB`, `GATE_4CB`) | the job id | follow the rename, nothing weakened (AC4, AC5) |

## 4. Threats and controls

| # | Threat | Rating | Controls |
|---|--------|--------|----------|
| T1 | A PR workflow job named `gate-run` (or `merge-gate`) spoofs the gate | **Low** | Protection counts only App 6043332 (B4); P9 reads runs by file and event; S14-A keeps `merge-gate`/`gate` reserved; F6 (P6b), F8 |
| T2 | Ignoring a `pending` check whose run's newer read never got reported (cause (a)): an older PASS wins over a newer FAIL | **Medium** without F1, **Low** with it | F1 (same-prefix completed sibling required), F2 |
| T3 | Forged or wrong `external_id` points the lookup at an unrelated completed run | **Low** (needs the App key or our own bug) | F1 (sibling on the Head required), F2 (`id` echo, path, event, regex) |
| T4 | Run id from another workflow / event / repo; malformed numbers; attempt arithmetic | **Low** | F2; AC11 fixtures |
| T5 | Rollback after the rename (P6b) | **Medium** (process) | F6 |
| T6 | Own-prefix skip hides another run's read | **Low** | exact own-prefix match (F4); only `pending` own keys are skipped |
| T7 | Own leftover PATCH writes the wrong check or a `success` | **Medium** if loose, **Low** with F4 | F4; AC9, AC12 |
| T8 | Token mix-up: `GITHUB_TOKEN` used for checks, or App token for the lookup; token leaks into log | **Low** | AC13, F3 |
| T9 | TOCTOU between listing, lookup and the final PATCH | **Low** (same as 4ca T5) | F1 makes the decision depend on immutable facts; residual R4' |
| T10 | Lookup API errors, rate limits, slow responses | **Low** (fail closed) | AC11, F3 (cap, dedupe, no retries that loop) |
| T11 | Throwaway PRs (AC23-AC25, reopened PR #32) become mergeable while green | **Low** | F7 |
| T12 | Header-parsing failure in the read step or report (AC16/AC17) | **Low** (fail closed) | AC16, AC17 as written |

### T1. Spoofing by name after the rename (Low)

After 4cb, the only `merge-gate` check that counts is the App's. A PR adding a workflow with a job `gate-run`
(any trigger) posts an Actions check `gate-run`. It can't affect `merge-gate`, P9 (reads gate.yml runs with event
`pull_request_target`, which only main's `gate.yml` can produce: 4ed Actions policy plus GitHub running the default
branch's file), or bootstrap-check. The risk is a **human or agent reading "gate-run is green" as approval**. That
happens in exactly one documented place: P6b step (2) ("its gate run's `gate-run` job are green"), see F6. A job named
`merge-gate` in a PR workflow is still FAILed by S14-A (AC4) and can no longer satisfy protection (pinned).

### T2. Ignoring a pending check whose verdict was never posted (Medium without F1)

The brief's "Finished run" (status `completed`, or a higher `run_attempt`) proves the run will never touch its
`pending` check again. It does **not** prove the run's read is represented by some other check on the Head. The
`pending` rule exists precisely for "a read whose verdict isn't visible yet". Concrete sequence:

1. Run R (label on) reads at tR, its judge says PASS. Run Y (label removed) starts; concurrency cancels R, but R's
   `gate-report` still runs (`if: always()`, seen live in 4ca AC33) and waits for a runner.
2. Y's `gate-open` posts X = `Y.1.pending`; Y's judge reads at tY > tR: FAIL. Y's `gate-report` can't mint a token or
   its final PATCH fails (cause (a)). Y ends `completed` / `failure`. X stays `in_progress`, and nothing on the Head
   carries Y's read.
3. R's report lists the Head: X is `pending` of a **finished** run, so under the brief it is ignored. No other key is
   newer. R completes its check `success` with key tR.
4. Whether R's `success` counts depends on GitHub picking the latest-created check of that name and App. If R's own
   check was created after X (R's `gate-open` was cancelled before its output and the report created the check, which
   is the exact live AC33 shape, or R hit cause (c)), **R's stale PASS is the counting check: `main` is mergeable with
   the label removed.** P9 would catch it only if whoever merges follows it.

Cause (a) is not exotic: an App outage, a key/secret problem, a rate limit or one transient 5xx on the final PATCH.

**Control (F1):** a `pending` check `Y.a.pending` may be ignored only if, in the same listing, the Head also carries a
**completed** App check whose `external_id` is exactly `Y.a.<TIME>` (same run id and attempt, a valid time key). Our
report writes a time key only in the PATCH that completes a check, and with the judge's read time (or, when the judge
gave none, a later server time / the 1970 fallback, which both mean "no read"). So that sibling is Y attempt a's verdict
and read, and the normal order rules (newer/equal key -> `superseded by a newer run`) apply to it. The pending
duplicate then adds no information and can be skipped safely. Cause (b) (live AC33: sibling 144536399386 exists) and
cause (c) (the other run's report created a second check) both leave such a sibling, so the live case is still cured.
Cause (a) leaves none and stays `pending` (residual, as today; cure: the next push).

The runs lookup stays (the brief's conditions and section 8 of the 4ca gate): it is the second, independent condition
(the run has really ended, it was main's `gate.yml` on `pull_request_target`).

### T3. Forged `external_id` pointing at an unrelated completed run (Low)

Only App-token holders write `external_id`. With F1, pointing the lookup at any old completed `gate.yml` run is not
enough: the Head must also carry a completed App check of that exact prefix, which again only an App-token holder can
create, and that check is then ordered normally. So even our own bug (a wrong id written into a key) can only produce
"not finished" (false failure) or a correctly ordered sibling. A pointer to a run of another workflow, another event,
another repository (404) or a non-existent run is "not finished" (F2).

### T4. Wrong run, wrong numbers (Low)

- **Another workflow / event:** `path` must be exactly `.github/workflows/gate.yml` and `event` exactly
  `pull_request_target`. Since the 4ed policy, only `gate.yml` may use `pull_request_target`, and GitHub runs the
  default branch's copy, so this pins the lookup to runs of main's gate. A PR's `gate.yml` copy with a `pull_request`
  trigger has the same `path` but event `pull_request`: rejected.
- **Another repository:** the URL is `repos/<GITHUB_REPOSITORY>/actions/runs/<id>`; `<repo>` comes from the runner,
  not from the key. A foreign run id is a 404. F2 also requires the answer's `.id` to equal the id asked for.
- **Attempt arithmetic:** the current pending regex `^[0-9]+\.[0-9]+\.pending$` accepts `0`, leading zeros and
  arbitrarily long numbers. In bash, `(( 010 > 9 ))` is octal (8) and `08` is an error, and 20+ digits overflow. F2:
  key attempt and API `run_attempt` must both match `^[1-9][0-9]{0,8}$` and are compared as base-10 (`10#`);
  anything else is malformed / not finished.
- **Run id:** `^[1-9][0-9]{0,19}$` (AC11), used only as a URL path segment, never in arithmetic.
- **Superseded attempt** (`run_attempt > a` while `status` is not `completed`): accepted only together with F1's
  sibling. A re-run can only start after attempt a completed, so a's report either posted its sibling or (cause (a))
  didn't; without the sibling a's read is unknown.

### T5. Rollback after the rename (P6b) (Medium, process)

After 4cb, re-pinning `merge-gate` to GitHub Actions locks `main` (nothing posts it). P6b's last resort removes
`merge-gate` from the required checks for one merge. Risks in that window: (1) **any** PR that is otherwise green can be
merged by anyone with write access, or by auto-merge if it is enabled on some PR; (2) the person decides "green" by
looking at a check named `gate-run`, which any PR workflow can post (T1); (3) the window stays open longer than
planned. After the revert, the Actions `merge-gate` check is back and S14 reopens until P5 is redone (stated in the
brief). F6 tightens the steps.

### T6. Own-prefix skip (AC8) (Low)

Safe as ruled in 4ca section 8, condition 1: only App-token holders create App checks and only our code writes
`external_id`, so a check of this run attempt's prefix is this attempt's own and represents no other read. Pitfalls:
prefix matching by string strip must include the trailing dot (`123.1.` must not match `123.10.pending` or
`1123.1.pending`), and only own **pending** keys need skipping. An own check with a time key or a malformed own key
can't be produced by one attempt (its report completes once) and must keep the normal rules (fail closed). F4.

### T7. Own leftover PATCH (AC9) (Low with F4)

The App token can PATCH any App check in the repo (4ca T6). The leftover PATCH is a second write path, so it gets the
same tightness as 4ca F6: id from the Head's listing (not from any job output), numeric, not `MY_ID`, `app.id` ==
`GATE_APP_ID`, name `merge-gate`, head == Head, `external_id` exactly `<own prefix>pending`. The body sets only
`conclusion=failure`, `external_id=<own prefix><KEY_TIME>`, `output[title]`, `output[summary]` (fixed text and
validated numbers). Giving the leftover this run's key (instead of leaving it `pending`) is safe: it is an exact copy
of this attempt's real order key, so later runs order it correctly; it is never the latest-created own check (the
report-created check always comes after the open job's), so its `failure` never hides this run's verdict. F4.

### T8. Token mix-up and leaks (Low)

The report step will hold two tokens. `gh` reads `GH_TOKEN`, then `GITHUB_TOKEN`, then `GH_ENTERPRISE_TOKEN` /
`GITHUB_ENTERPRISE_TOKEN` from the environment by itself. If the workflow token arrives as `GITHUB_TOKEN`, a later
change that unsets or empties `GH_TOKEN` would silently send check-run calls with the workflow token (they'd fail:
no checks scope, so fail closed, but the AC13 separation would be lost). F3 names the variable something `gh` ignores
and passes it per call. Both tokens are masked by the runner; neither may be echoed, written to a file or put in a
URL.

### T9. TOCTOU (Low)

Order of operations: one listing of the Head, then the lookups, then the decision, then the PATCH of the own check,
then the leftover PATCH. Changes between the listing and the final PATCH:
- A new run starts after the listing: same as 4ca T5 (its check is created later and its verdict wins as the latest;
  concurrency cancels us if we are still running). No new risk.
- The looked-up run is re-run after the lookup: a new attempt gets a new prefix and a new `pending` check after our
  listing: same as above.
- The run is still `in_progress` at lookup time: not finished (fail closed, false failure).
- The sibling (F1) and a completed status are both final states: they can't be undone later, so a decision based
  on them doesn't go stale.
Don't re-list or re-look-up after deciding (no "retry until success" loop).

### T10. API errors (Low)

Every lookup problem keeps the check `pending` (AC11). Additional: dedupe lookups per run id, cap them (F3), no
`--paginate`, no retry loop. The order loop and the lookups run only when the verdict is `success` (a failure can't
get worse, so no lookup is needed and the workflow token isn't used at all).

### T11. Throwaway PRs (Low)

AC23-AC25 deliberately make throwaway PRs (fake gate files for task `9z`, protected-path changes with the person's
label) show a green App `merge-gate`. A green throwaway PR is mergeable by anyone with write access (today only the
person, or an agent using the person's account). Reopening PR #32 (AC25) does the same. F7.

## 5. Findings (numbered; each is a required change to the brief unless marked "note")

- **F1 (Medium: the gap gives a stale green after one failure in a newer run; Definitions "Finished run" / "Ignored check", AC10, AC11, AC15, Goal: require the run's verdict on the
  Head).** Add a condition to "Finished run" for an App check `<run_id>.<attempt>.pending`: **and the same listing of
  the Head shows a completed App check (`app.id == GATE_APP_ID`, name `merge-gate`) whose `external_id` is exactly
  `<run_id>.<attempt>.<YYYY-MM-DDTHH:MM:SSZ>`** (the run attempt's reported verdict). The listing's `--jq` gains the
  check's `status` (and `name`, `head_sha`, also needed for AC9). Without such a sibling the check is not ignored
  (stays `pending`), whatever the lookup says. Changes that follow:
  - AC10: the live fixture's "older completed failure check" must be the **same run's** check 144536399386 with
    `external_id` `47185444352.1.2026-12-03T19:29:26Z`, conclusion `failure`; also list 144536667417
    (`47185471156.1.2026-12-03T19:29:43Z`, failure) and 144538584496 (`47186139298.1.<a 19:3x time>`, failure); this
    run's read time is later than all of them (e.g. `2026-12-05T10:00:00Z`).
  - AC11: new fixtures: (i) run `completed` but no same-prefix time-keyed check on the Head (cause (a)) -> `another run
    is still open`; (ii) superseded attempt (`in_progress`, `run_attempt` 2, key attempt 1) without a `<id>.1.<time>`
    sibling -> `another run is still open`; with it -> ignored (the existing AC11 case gains the sibling); (iii)
    sibling present but of another attempt (`<id>.2.<time>` for a `<id>.1.pending`) -> not a sibling, `pending`;
    (iv) sibling present but its `app.id` differs -> not a sibling; (v) sibling present but `status` not `completed`
    -> not a sibling; (vi) sibling present with a newer or equal time than ours -> `superseded by a newer run` (the
    sibling is ordered normally).
  - AC15 and Goal: 4cb cures causes **(b) and (c)** (for (c): the other run's report also completed a second check);
    cause **(a)** (a run whose report never completed any check) stays residual; cure: a new push. Remove "(a) once
    the run has completed".
- **F2 (Medium, AC11, exact validation of the key and the answer).** Write into AC10/AC11 and devops-cicd's
  contract: (a) a pending key is a candidate only if it matches `^([1-9][0-9]{0,19})\.([1-9][0-9]{0,8})\.pending$`;
  any other `.pending` key (attempt `0`, leading zero, too long) is **malformed** (`another App check can't be
  ordered`); (b) the lookup's `--jq` outputs `[(.id|tostring), .path, .event, .status, (.run_attempt|tostring)] |
  @tsv` and every field is checked exactly: `.id` equals the asked id, `path` == `.github/workflows/gate.yml`,
  `event` == `pull_request_target`, `status` in the documented set, `run_attempt` matches `^[1-9][0-9]{0,8}$`;
  (c) integer comparison is base-10 (`10#$x`) on validated values only; (d) wrong field count, a tab or newline inside
  a field, `null`, empty output -> not finished. Fixtures in section 6 (AC11-x).
- **F3 (Medium, AC13, token handling).** Add to AC13: (a) the workflow token reaches the step as an env var whose
  name `gh` does not read by itself (e.g. `RUNS_READ_TOKEN`; **not** `GH_TOKEN`, `GITHUB_TOKEN`,
  `GH_ENTERPRISE_TOKEN`, `GITHUB_ENTERPRISE_TOKEN`), and the script uses it only as `GH_TOKEN="$RUNS_READ_TOKEN" gh api
  --method GET "repos/$REPO/actions/runs/$id" --jq ...` (per-call prefix, never `export`); (b) if that variable is
  empty, every candidate is "not finished" (no call is made, no error exit); (c) lookups happen only when the verdict
  is `success`, at most once per run id, and at most 10 distinct run ids per report (more candidates -> the rest stay
  `pending`); no `--paginate`, no retries; (d) neither token is printed; lookup results are logged only as validated
  run id, attempt and a fixed word (`finished` / `not finished: <fixed reason>`), never the raw `path`/body or `gh`'s
  stderr re-echoed with `::` prefixes; (e) static test: the report job's `permissions:` has exactly two keys, and no
  job in `gate.yml` has `actions: write` or `write-all`.
- **F4 (Medium, AC8 and AC9, exact matching and PATCH body).** AC8: an own check is skipped only if its
  `external_id` is exactly `<GITHUB_RUN_ID>.<GITHUB_RUN_ATTEMPT>.pending` (full-string compare, not a prefix strip);
  any other key, own prefix or not, follows the normal rules. AC9: the leftover is every listed check with that exact
  key whose id is numeric and not `MY_ID` and whose `app.id`, name and head_sha match; at most 5 PATCHes; the PATCH
  body sets only `conclusion=failure`, `external_id`, `output[title]`, `output[summary]` (no `status`, `name`,
  `head_sha`, `details_url` of another run); it runs **after** this run's own check is completed and its errors never
  change this run's exit code. The listing that feeds AC9 runs for every verdict; on a non-success verdict a listing
  error is only a `::warning::`; on a success verdict it stays `could not list the head's App checks` (4ca, fail
  closed).
- **F5 (Low, AC12, static check of write paths).** Add: `gate-report.sh` contains exactly two `--method PATCH` call
  sites (own check, leftover), one `--method POST` (own check creation, unchanged), and no call to any `actions/`
  endpoint other than `--method GET .../actions/runs/<id>`; the words `rerun`, `cancel`, `approve`,
  `pending_deployments`, `dispatches` don't appear. qa-test: a static test plus the stub's call log (method, path,
  token) asserting no non-GET call on any id but `MY_ID` and the AC9 leftover.
- **F6 (Medium, P6b, the person).** Rewrite P6b step (2) as: before removing `merge-gate` from the required checks,
  make sure no open PR has auto-merge enabled; the revert PR's "green" means the P9 lookup (`gate.yml` runs,
  `event=pull_request_target`, latest run for the revert PR's head `completed`/`success`), **not** a check named
  `gate-run` (any PR workflow can post one, T1); merge only that PR; re-add `merge-gate` right after (source GitHub
  Actions, never "Any source"), then run `bash scripts/bootstrap-check.sh` (it will FAIL the App-pin line, which is
  expected in that state) and tell the orchestrator so P5 is redone after the App is fixed. Also: in P6b step (1),
  if the App key may be exposed, F13 of 4ca (delete the key first) comes before anything else.
- **F7 (Low, AC23-AC25 and Q4, throwaway PRs).** Throwaway PRs and the reopened PR #32 are **drafts** while they
  can show a green `merge-gate` (open as draft, or convert to draft right after reopening, before labeling); close
  each right after its record is written. gate.yml runs on drafts (no draft filter), so the ACs are unaffected.
- **F8 (note, AC1, rename).** Keep `gate-run` **out** of S14-A's reserved names (nothing should rely on it, and
  reserving it would suggest it means something). AC1's "every step otherwise unchanged" must include: `gate-run` has
  no `environment:`, no job-level `permissions:` (inherits workflow `contents: read`, `pull-requests: read`), no
  `secrets.*` and no `vars.GATE_APP_*` (static test, as 4ca AC2). No document or script added by 4cb may describe the
  `gate-run` check as approval.
- **F9 (note, AC24 expected result).** With F1, AC24's expectation still holds for cause (b) (the cancelled run's
  report creates and completes its own sibling, as live in 4ca). If AC24 produces a leftover with **no** sibling (the
  cancelled run's report didn't complete any check), the relabel run must report `another run is still open`: record
  that as the expected fail-closed result (cause (a)), not as a failure of the AC.
- **F10 (note, assumption).** The design still relies on GitHub counting the most recently created check run of a
  name and App on a commit (4ca T5). The order rule is what makes an older read's `success` harmless when it is not
  the latest; F1 is what keeps it harmless when it is.

## 6. Fixtures the build and the tests must cover

Stub `gh` on `PATH` in the OS temp dir; no network, no token; the stub records method, path and **which token** each
call carried (value of `GH_TOKEN` at call time, compared with the two fake token values). Every fixture also asserts
the stub log has no non-GET call on any check id except `MY_ID` and the AC9 leftover (AC12/F5).

**Rename (static and gate-check fixtures)**
1. `gate.yml`: job `gate-run` exists, no `name:`; no job id / job `name:` `merge-gate` or `gate` in any workflow file
   (case-insensitive); `needs: [gate-open, gate-run]`; no `needs.merge-gate`; `gate-run` has no `environment:`,
   `secrets.`, `vars.GATE_APP_`, job-level `permissions:` (AC1, AC3, F8).
2. App side unchanged: check name `merge-gate`, environment, token action SHA and inputs, trigger types, workflow
   permissions, concurrency group (AC2).
3. `ci.yml`, `drift.yml` byte-identical to `2ba244c` (AC3).
4. Under main's `2ba244c` `gate-check.sh` **and** under this PR's: this PR's `gate.yml` -> no `FAIL  merge-gate
   spoofing: .github/workflows/gate.yml` line; with a `pull_request`, `push` or `workflow_dispatch` trigger added ->
   the 4c AC15 FAIL; with `actions: write` on the report job -> B2 FAIL; with `actions: read` -> no FAIL; another
   workflow with job id `merge-gate` or `gate` -> S14-A FAIL; another workflow with job `gate-run` -> no FAIL (F8)
   (AC4).
5. bootstrap-check: `app_id` 15368 -> FAIL line with the 4cb fix text; the 6 scenarios of 4ca AC20 otherwise
   byte-identical (AC6).
6. Headers: `gate-check.sh` R4 wording per AC15 **as changed by F1**, R2 reusable-workflow text (AC19), P6b
   pointer (AC7); `gate-report.sh` lists the runs GET and the AC9 PATCH (AC15).

**Own prefix and leftover (AC8, AC9, F4)**
7. Open-check GET fails; own `<p>pending` listed; verdict PASS; nothing else -> new check `success`, leftover PATCHed
   `failure`, title `replaced by check <MY_ID>`, `external_id` `<p><read time>`.
8. Same plus one other-prefix `pending` of a run that is not finished -> own check `failure`, `another run is still
   open`; leftover still PATCHed `failure`.
9. Missing `OPEN_CHECK_ID` (instead of a failing GET) -> same as 7.
10. Verdict `failure` (e.g. `gate-check: FAIL`) with an own leftover -> own check `failure`, leftover PATCHed
    `failure` (listing happens on the failure path too); no runs lookup is made.
11. Leftover listing fails -> `::warning::`, own check still completed with its verdict on the failure path; on the
    success path `could not list the head's App checks` (unchanged).
12. Leftover PATCH fails -> `::warning::`, own check result and exit code unchanged.
13. Prefix edge cases (own prefix `123.1.`): `123.10.pending`, `1123.1.pending`, `123.1.pendingx`, `123.1.` ->
    none treated as own (each follows the normal rules: pending/malformed -> failure); none PATCHed.
14. Own-prefix candidate with wrong `app.id` -> not PATCHed and (other app) not counted, as 4ca.
15. Own prefix with a time key (`123.1.<time>`, not `MY_ID`) -> not skipped, ordered normally, not PATCHed.

**Ignored checks (AC10, AC11, F1, F2)**
16. Live case per F1: 144536096001 `47185444352.1.pending` + sibling 144536399386 `47185444352.1.2026-12-03T19:29:26Z`
    (completed, failure) + 144536667417 + 144538584496; lookup 47185444352 = gate.yml, `pull_request_target`,
    `completed`, `cancelled`, attempt 1; verdict PASS, read later than all -> `success`, `gate-check: PASS`, zero
    calls on 144536096001; the lookup carried the workflow token.
17. Same, but no sibling (cause (a)) -> `another run is still open`.
18. Sibling of another attempt / another app / not completed / malformed time (F1 iii-v) -> `another run is still
    open`.
19. Sibling newer than or equal to our read -> `superseded by a newer run`.
20. Superseded attempt: `in_progress`, `run_attempt` 2, key attempt 1, sibling `<id>.1.<time>` -> ignored; without
    sibling -> `pending`.
21. Every AC11 lookup answer: 404; 403; 500 / stub exit non-zero; empty body; non-JSON; `path` `gate2.yml`, missing,
    `null`; `event` `pull_request`, `workflow_dispatch`, missing; `status` `in_progress` with equal attempt;
    `queued`; `waiting`; `run_attempt` non-numeric / missing / `0` / `010` / 10 digits, with status not `completed`;
    answer `.id` different from the asked id (F2); a field containing a tab or newline -> each `another run is still
    open`, exit 0, sibling present in every case (so only the lookup decides).
22. Key validation: `0.1.pending`, `01.1.pending`, a 21-digit run id, `5.0.pending`, `5.01.pending`,
    `5.1234567890.pending` -> `another App check can't be ordered`, no lookup made.
23. Ignored check plus another App check with a newer or equal key -> `superseded by a newer run`.
24. Two ignorable checks of different runs, both with siblings and finished -> `success`; one finished and one not ->
    `another run is still open`.
25. Same run id in two pending checks (two attempts) -> one lookup only (dedupe); 11 distinct candidate run ids ->
    at most 10 lookups, the rest `pending` -> `another run is still open` (F3).
26. Verdict `failure` with an other-prefix pending check -> no runs lookup at all, workflow token never used (F3).

**Tokens (AC13, F3)**
27. Every check-runs call (GET/POST/PATCH) carried the App token; every `actions/runs` call carried the workflow
    token and `--method GET`; no other endpoint was called with the workflow token.
28. Workflow-token variable empty -> no lookup, candidates `pending`, script does not exit 1 for that reason.
29. Static: report job `permissions:` exactly `contents: read` + `actions: read`; `gate-open` `permissions: {}`;
    `gate-run` none at job level; workflow level unchanged; no `actions: write` / `write-all` anywhere in `gate.yml`;
    the workflow token is passed in `env:` under a name not in {`GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN`,
    `GITHUB_ENTERPRISE_TOKEN`}; no `${{` inside any `run:` of `gate-open`/`gate-report`; App token request unchanged.
30. Static (F5): `gate-report.sh` has exactly two `--method PATCH` sites, one `--method POST`, `actions/runs` only
    with `--method GET`, and none of `rerun`, `cancel`, `approve`, `pending_deployments`, `dispatches`.
31. Log check: the run's stdout/stderr in fixtures 16-28 contains neither fake token value, nor the raw `path` value
    of a rejected answer.

**Nits (AC16-AC18), fail-closed shape**
32. Read step from `gate.yml` text under `bash -e -o pipefail`: 64 KiB headers with `Date` after 60 KiB -> correct
    `read_time`, exit 0; no / bad `Date` -> the existing `::error::`, exit 1; header pipeline failure -> an `::error::`
    line before exit (AC16).
33. `gate-report.sh` fallback time with 64 KiB headers -> that `Date`; none -> warning + 1970 (AC17).
34. Judge result `failure`/`cancelled`/`skipped` without valid output -> title `gate output missing (judge job:
    <result>, see the gate-run log)`; all other 4ca titles unchanged (AC18).

**Regression**
35. All 4ca `gate-app` fixtures (4ca AC5-AC13) pass unchanged except the AC18 title, and all 4b/4c/4ca judge-job static
    tests pass against `gate-run` (AC1, AC5, AC14).

**Live (after merge; F7: throwaway PRs as drafts)**
36. AC23 as written, plus: the Actions check list on the head shows no `merge-gate` from app 15368.
37. AC24: record for each leftover whether a same-prefix completed sibling exists; expected `success` with sibling,
    `another run is still open` without (F9).
38. AC25 on PR #32 (sibling 144536399386 exists) -> `success`, 144536096001 unchanged; PR converted to draft before
    labeling, closed right after.

## 7. Residuals (accepted unless the person decides otherwise)

- **R4' (replaces 4ca R4):** a `pending` App check still blocks a correct PASS on that head when its run is still
  running or can't be looked up, or when its run attempt never completed any App check (cause (a)); cause (d) (an older
  cancelled run's late failure key outranks a newer read) gives `superseded by a newer run`. All fail closed; cure: the
  next event, or a new push (an empty commit needs no re-label).
- **R7 (new):** the order decision depends on GitHub counting the most recently created check of a name and App
  (F10). If GitHub's rule differs, 4ca's order rules plus F1 still never let an older read's `success` overtake a known
  newer read; an unknown newer read stays `pending`.
- **R8 (new, P6b):** during the one-merge window of P6b, `main` has no merge approval at all; only the person's
  discipline (F6) bounds it.
- 4ca R1-R3, R5 (closed by P5), R6 unchanged. The 4cb PR itself is judged by `2ba244c`, which still has 4ca's R4: a
  stuck `pending` on its own head needs an empty commit (brief, Protected-path note).

## 8. What the person must do differently

1. Before the build: nothing beyond Q1-Q5 defaults; product-spec/orchestrator fold F1-F7 into the brief (Definitions,
   AC9-AC13, AC15, Goal, AC23-AC25, P6b) and security re-reads it before the build starts.
2. AC23-AC25: keep throwaway PRs and the reopened PR #32 as drafts while they are green; close them right after (F7).
3. P6b: verify the revert PR by the P9 lookup, not by a `gate-run` check; check that no PR has auto-merge on before
   removing `merge-gate` from the required checks; re-add it immediately after the one merge and run bootstrap-check
   (F6).

## 9. Done when (design)

Every applicable row in section 2 has a control, an owner and a test; F1-F5 are in the brief's Definitions and
AC8-AC13/AC15 and in devops-cicd's contract for qa-test; F6/F7 are in P6b and AC23-AC25; qa-test's fixtures cover
section 6 items 1-35; the live records cover 36-38.

## 10. Brief re-read (2026-12-04)

security, fresh context. Read `tasks/4cb/TASK_BRIEF.md` at `c42f37b` (product-spec's fold-in `f51ece3`) against
sections 5-7 above, and the code the build changes: `scripts/gate-report.sh`, `.github/workflows/gate.yml`,
`scripts/gate-check.sh` (header R2/R4, B2, S14-A) at `c42f37b` (= `2ba244c` for these files).

**Brief re-read: CHANGES NEEDED** (wording only; no design change, no new finding above Low).

Present and correct: F1 (Definitions "Sibling", "Finished run" 1, "Ignored check"; Goal; AC10 live fixture; AC11a;
AC15), F2 (Definitions "Pending candidate", "Finished run" 2; AC11b), F3 (AC13a-d), F4 (AC8, AC9), F5 (AC12, but see
G3), F6 (P6b), F7 (section F, AC23-AC25, Q4, the person's steps), F8 (AC1), F9 (AC24), F10 (security rows, R7).
Residuals R4', R7, R8 are stated (Goal, AC15, P6b). The fold-in opens no new path to a `success`: every added rule
can only keep a check `pending` or order a Sibling normally, and no new write is allowed beyond AC9.

Gaps (exact wording for the brief):

- **G1 (F1/F4, the listing's fields; needed for build and stub).** Today's listing `--jq` outputs only id, `app.id`,
  `external_id`; the Sibling needs `status`, and AC9 needs `name` and `head_sha`. Nothing in the brief says the
  listing changes. Add to "Sibling" (after "name `merge-gate`"): "`head_sha` equal to the Head," and add to AC9:
  "The Head's listing keeps its URL (`check_name=merge-gate&filter=all&per_page=100`) and `--paginate`; its `--jq`
  becomes `.check_runs[] | [(.id|tostring), ((.app.id // \"\")|tostring), (.name // \"\"), (.head_sha // \"\"),
  (.status // \"\"), (.external_id // \"\")] | @tsv`. A non-empty line without exactly 6 fields counts as malformed
  (on a success verdict `another App check can't be ordered`; never a Sibling, never a leftover). devops-cicd's
  contract for qa-test names this format."
- **G2 (F2, `status` set; needed for build and tests).** "in GitHub's documented set" is not testable. Replace in
  "Finished run" 2 with: "`status` one of `requested`, `queued`, `in_progress`, `waiting`, `pending`, `completed`
  (any other value, including an empty or `null` one, is not finished)". Add to AC11b's list: "`status` `foo` with
  `run_attempt` 2 for a key of attempt 1 (Sibling present)".
- **G3 (F5, AC12 static test scope; the wording as written fails on today's code).** `gate-report.sh` line 11 has
  `cancelled` (contains `cancel`) and line 65 builds `RUN_URL` with `actions/runs/` outside any API call; AC15 also
  makes the header list the new calls. Replace AC12's static sentence with: "Static test (threat model F5), over the
  non-comment lines of `gate-report.sh` with backslash continuations joined: exactly two `gh api` calls with
  `--method PATCH` (own check, AC9 leftover) and exactly one with `--method POST` (own check creation, unchanged);
  every `gh api` call whose path contains `actions/` is `--method GET` on `repos/$REPO/actions/runs/<validated id>`;
  no `gh api` call's path contains `rerun`, `cancel`, `approve`, `pending_deployments` or `dispatches`; every
  `gh api` call has an explicit `--method`."
- **G4 (Low, new, defense in depth for F2).** "Finished run" 2 accepts `status == completed` even when the API's
  `run_attempt` is lower than the key's attempt (a key that can't belong to that run). Add after "either": "and
  `run_attempt` >= `<attempt>` in every case (a lower `run_attempt` is not finished);" and to AC11b: "`status`
  `completed`, `run_attempt` 1 for a key of attempt 2 (Sibling `<id>.2.<time>` present) → `another run is still open`".
- **G5 (nit, AC13b).** "no `--paginate`" could be read as covering the Head's listing, which needs it. Write: "no
  `--paginate` and no retries on the runs lookup (the Head's listing keeps `--paginate`)".
- **G6 (nit, AC11a "malformed time").** Say which value: "a time part that doesn't match `gate-report.sh`'s
  `TIME_RE` (fixture: `<id>.1.2026-12-03T19:29Z`)". A shape-valid time is compared as a string, as in 4ca.

When G1-G4 are in the brief (G5, G6 recommended), the verdict becomes `Brief re-read: OK`; security re-checks only
those lines, no new design pass. Nothing here blocks product-spec from editing now; the build should wait for it.

### Re-check of G1-G6 (2026-12-04, brief at `fe013fa`)

Checked only the lines `fe013fa` changed in `tasks/4cb/TASK_BRIEF.md`, against G1-G6 above:
- G1: present. The Sibling definition has `head_sha` equal to the Head. AC9 has the listing URL, `--paginate`, the
  6-field `--jq`, and the "not exactly 6 fields is malformed" rule.
- G2: present. "Finished run" 2 names the six `status` values, and AC11b has the `foo` fixture.
- G3: present. The AC12 static test covers only the non-comment `gh api` calls, with continuation lines joined.
- G4: present. "Finished run" 2 requires `run_attempt` >= `<attempt>` in every case, the "Anything else" list names
  a lower attempt, and AC11b has the fixture.
- G5: present (AC13b).
- G6: present (the Sibling definition, and AC11a with its fixture).

All six match the wording asked for. The changed lines open nothing new: each one only narrows when a check is
ignored or makes a test more exact.

**Brief re-read: OK**. No gaps remain, and the build may start.
