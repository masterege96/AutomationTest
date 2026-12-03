Result: PASS

# Task 4ca security gate: the `merge-gate` check posted by the person's GitHub App

Author: security (Gate), 2026-12-03, fresh context. Branch `ci/4ca-github-app-gate` at `5ac03c3`, judged against
`origin/main` (`git diff origin/main...HEAD`: `.github/workflows/gate.yml`, `scripts/gate-check.sh`,
`scripts/gate-report.sh`, `scripts/bootstrap-check.sh`, `tests/integration/gate-*.ts`, `verify-fixes.test.ts`, the
brief and threat model). No code or test edited, no settings read or changed, no GitHub write call, no secret seen.

Inputs: `roles/security.md`, `ORCHESTRATOR.md` 3a, `rules/security-baseline.md`, `PROJECT_CONTEXT.md`,
`tasks/4ca/TASK_BRIEF.md` (ACs, devops-cicd and qa-test Handoff entries), `specs/4ca/threat-model.md` (T1-T15,
F1-F15, R1-R6).

No finding blocks the merge. Four Low/Info findings below (G1-G4); none needs a code change before merge.

## 1. Automated results

| Check | Result |
|-------|--------|
| `gate-app.test.ts` (via `scripts/db-lock.sh`) | 108/108 pass |
| `gate-spoof.test.ts` | 308/308 pass |
| `gate-check.test.ts` | 85/85 pass |
| `verify-fixes.test.ts` | 223/223 pass |
| `npm audit --audit-level=high` | 0 vulnerabilities (no `package.json`/lock change) |
| Secret scan | gitleaks not installed locally; grep of the diff for PEM headers and `ghs_`/`ghp_`/`github_pat_` tokens: none. The CI `secrets` job (gitleaks, full history) remains the required check. |
| Supabase advisors / RLS check | N/A: no DB, migration or app change |
| Token action pin | `git ls-remote https://github.com/actions/create-github-app-token`: `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc refs/tags/v3.4.0` (lightweight tag, no peeled `^{}`; also `refs/tags/v3` and `refs/heads/main`). The SHA is the upstream v3.4.0 commit, not a fork-only SHA. `action.yml` at that SHA: `skip-token-revoke` default `"false"`, inputs `app-id` (deprecated, see G4), `owner`, `repositories`, `permission-checks` exist. checkout `3d3c42e5...` = upstream `refs/tags/v7.0.1`. |

## 2. Baseline rows

| Row | Applies | Control (file:line) | Abuse test | Result |
|-----|---------|---------------------|------------|--------|
| 1, 2, 4-12 | N/A (threat model 2: no route, UI, data, payment, upload, AI) | - | - | - |
| 3 | N/A as written (no client bundle) | - | - | - |
| 13 Secrets | Yes | Key only as `secrets.GATE_APP_PRIVATE_KEY`, only as the `private-key:` input of the pinned token step in the two App jobs (`gate.yml:177`, `:228`); token only as `GH_TOKEN` env of one step per job (`gate.yml:188`, `:238`); never echoed/written (`gate-report.sh` stdout only fixed text and validated values, lines 103, 115-121, 209); `skip-token-revoke` not set; B4 FAILs any other changed workflow naming `GATE_APP_`, the token action or an environment that may be `merge-gate` (`gate-check.sh:451-469`, `597-607`, `646-652`) | gate-app "AC3 (F1)…", "AC4 (c)…", AC9, AC13 (token/PEM never in calls or log); gate-spoof AC15 (20 B4 cases incl. escapes/quotes in flow mappings) | pass |
| 14 / gate integrity | Yes (main subject) | Verdict needs judge `result == success` (from GitHub, not output), same attempt, valid read time and output, decoded raw last line exactly `gate-check: PASS`, NUL-safe (`gate-report.sh:72-102`); F6 check-id validation (`:107-130`); latest-read order, equal/pending/malformed fail closed (`:146-171`); judge unchanged apart from outputs (`gate.yml:26-153`); bootstrap pin check FAILs on not-required / null / -1 / 15368 / id mismatch (`bootstrap-check.sh:192-247`) | gate-app AC5-AC12 (AC8 21 cases, AC10 13, AC12 18), AC18-AC20 in verify-fixes; gate-check/gate-spoof AC14, AC16, AC17 | pass |
| Untrusted input into a privileged job | Yes | No `${{ }}` in any `run:` of `gate-open`/`gate-report` (`gate.yml:165-199`, `216-246`, checked by eye and by test); no head ref/repo/title/body/labels in those jobs; gate-check output crosses jobs only as one base64 line (`gate.yml:151`), `read_time` regex-checked before writing (`gate.yml:85-89`), `result_attempt` from the runner (`:152`); report validates every `JUDGE_*` value by regex (`gate-report.sh:72-85`); summary sanitized after the verdict, unclosable fence, `-f`/`-F @file` JSON bodies (`:173-206`) | gate-app "AC7 (F2)…" (judge output writing run from gate.yml's own text; report fixtures), AC13 | pass |

## 3. Adversarial checks (what I tried)

1. **PR data to the key or token (T2, T3, T15).** All three jobs run main's `gate.yml` (`pull_request_target`); the
   App jobs never check out or fetch the PR; `gate-report` checks out the base without `ref:` and runs main's
   `scripts/gate-report.sh`. The only PR-influenced values entering the App jobs are `pull_request.head.sha` (40-hex
   checked, `gate.yml:191`, `gate-report.sh:61`) and the judge outputs (validated, decoded to a temp file, never
   evaluated or printed). No cache, artifact, `GITHUB_ENV`/`GITHUB_PATH` write or third action in those jobs.
   `owner`/`repositories` come from `github.repository_owner` / `github.event.repository.name` (base repo). Nothing
   found.
2. **Success without a real PASS (T5-T7).** Success requires `needs.merge-gate.result == success`, which only
   gate-check's exit 0 produces (Gate step `exit "$rc"`, last step). Output text can't change that. Forged last lines
   (`\ngate-check: PASS` file name, `PA<NUL>SS`, CR) fail; tests cover them. A carried-over attempt-1 judge in a
   "re-run failed jobs" attempt is `stale attempt` (`gate-report.sh:88`). A check id from another head, run or attempt
   is not reused (F6). An older success can't overtake a newer, pending, equal or malformed App check. Nothing found.
3. **`$GITHUB_OUTPUT` / workflow-command injection (T7, T8).** Every write to `$GITHUB_OUTPUT` in `gate.yml` is a
   validated value or base64 (`:89`, `:151`, `:152`, `:198`). The judge still prints gate-check's output to its own
   log (`gate.yml:143`, as in 4b/4c); git quotes control characters in the paths it prints (`core.quotePath`, and
   `ls-tree` with `core.quotePath=true`), and branch names can't contain control characters or `:`, so a PR can't put
   a `::command::` line there; even so, the job outputs that matter are written after it through `$GITHUB_OUTPUT`, and
   the verdict needs GitHub's job result. `gate-report` prints no decoded PR text. Nothing found.
4. **Non-App source after P5 (T1, T12).** With the required check pinned to the App id, GitHub Actions jobs,
   `GITHUB_TOKEN` check runs and user/PAT commit statuses named `merge-gate` don't count; only key or token holders can
   post as the App, and the key is reachable only from main workflows declaring the environment (B4 keeps new ones out
   unless they pass the gate and the label). bootstrap-check FAILs on "any source" (`null`/`-1`), 15368, a missing entry
   and a pinned id different from `GATE_APP_ID`. Until P5 the App check is informational (R5).
5. **Token action pin (T4, F3).** Verified upstream (section 1).

## 4. Threat model coverage

- F1 (no `${{ }}` in App `run:` blocks): present, static test. F2 (encoded output, regex validation, raw verdict
  before sanitizing, no PR text in report log): present, fixtures. F3 (provenance, scope, no cache/other action):
  present, re-verified by me. F4 (server-time order key in `external_id`, `filter=all`, app-id filter, equal ->
  failure): present, fixtures. F5/F6: present, fixtures (AC10/AC11). F7/AC23: devops-cicd recorded the 2025-12-08
  `pull_request_target` change from the docs; AC32 proves it live. F8-F13: in the brief (P5/P6/P9, AC22, key runbook);
  person-run. F14: `gate-check.sh` header carries R1-R6 (`:131-149`) and the 2025-12 note; wording confirmed (with G1).
  F15: for AC27.
- T1-T15: controls as in the threat model; none weakened. T9/T12 stay residuals R1/R2 (accepted).

## 5. Rulings on the devops-cicd deviations

1. **`GATE_APP_ID` used outside the token step** (`gate.yml:167`, `:218`, `:239`). **Accepted.** It is a public,
   non-secret value (threat model section 1). It is needed to name a missing id (AC9) and to filter
   `app.id == GATE_APP_ID` (AC10/AC12); the token action doesn't output the App id. It only ever reaches `env:` and is
   regex-checked before use. AC3's "only as token-step input" stays strict for the secret `GATE_APP_PRIVATE_KEY`, which
   appears exactly once per App job.
2. **Read time from the `Date` header of the base read** (`gate.yml:79-89`). **Accepted.** It is GitHub server time
   (F4), parsed only from the header block (stops at the first blank line; the body can't supply a `Date:`; tested),
   lower/upper case handled, regex-checked, and a missing/invalid time fails the judge (fail closed). The base read is
   the step's first call, before the labels read, so the read time is never later than the label read it stands for;
   equal times fail closed.
3. **Fallback order key when the judge gave no read time** (`gate-report.sh:132-144`). **Accepted.** Using GitHub
   server time of the report's own call makes such a failure rank no older than any read it may postdate, which is
   stricter than the threat model asked. The final `1970-01-01T00:00:00Z` fallback (both the judge's read and
   `rate_limit` failed) applies only to a failure check; see G2.
4. **R4 extended: a check left `pending` blocks the head until a new push.** **Accepted as a fail-closed residual**,
   wording in `gate-check.sh:143-146` confirmed. It can only block merging, never allow it. See G3 for a likely
   trigger and the cure.

## 6. Findings

- **G1 (Info, `scripts/gate-check.sh:131-149`).** Residual wording R1-R6 confirmed as written. Add nothing.
- **G2 (Low, `scripts/gate-report.sh:140-143`).** When neither the judge's read time nor GitHub's `Date` header is
  available, a failure check gets order key 1970, so an older run's success reported afterwards is not blocked by it
  (it is still blocked by any `pending` or newer key). Needs two API failures plus a race inside one concurrency group
  (`cancel-in-progress` normally cancels the older run). Mitigated by the merge rule P9/F8 (that newer run is red).
  Accepted residual; no change required.
- **G3 (Low, availability, `gate.yml:157-199`, `204-246`).** A `pending` App check is left behind whenever a run's
  report never completes its check: e.g. `cancel-in-progress` cancels a run after `gate-open` POSTed but before
  `gate-report` PATCHes (if the report job's default-`if:` steps are skipped on a cancelled run, or the open job is
  killed before writing `check_id`). Every later run on that head then reports `another run is still open`. This is
  fail closed. Cure: push a new commit (an empty commit changes no net code, so the gate files stay valid and no
  re-label is needed). AC33 must record whether report steps run after a whole-run cancellation; if pending checks
  turn out to be routine, a follow-up task (4cb) may let the report job complete only checks whose `external_id` names a
  run of `gate.yml` that GitHub shows as completed. Not a merge blocker.
- **G4 (Info, `gate.yml:176`, `:227`).** v3.4.0 marks `app-id` deprecated in favour of `client-id` (log warning only;
  the pinned SHA can't change under us). Revisit when the pin is next bumped; the report still needs `GATE_APP_ID` for
  the app-id filter.

## 7. For the merge and after

- Before P5 nothing in this task protects `main` (R5); the App check is informational until P5 and AC28/AC29 pass.
- P5 must pin the App by name/numeric id, never "Any source"; run `scripts/bootstrap-check.sh` after P5 (R3).
- Whoever merges follows P9/F8 (latest gate run for the head completed and green).
- code-reviewer re-checks the action SHA (AC4 (a)); my check in section 1 agrees.

## 8. Re-gate 2026-12-03 (after the test rename, head `af32df3`)

Result stays **PASS**.

**Diff `8dfd405..af32df3`** (three commits: `f9ab186` review, `a6b1e08` rename, `af32df3` state rows):
- `tests/integration/gate-yml.ts:15` and its three importers (`gate-app.test.ts`, `gate-check.test.ts`,
  `gate-spoof.test.ts`): the constant `TOKEN_SHA` is now `PINNED_ACTION_COMMIT`. Only the identifier changed; the
  value is still `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc` (the upstream v3.4.0 commit, section 1), and every
  assertion that uses it (pin in `uses:`, once per App job) is unchanged. No `TOKEN_SHA` is left in `tests/`. The
  value is a public commit id, not a secret: the gitleaks hit was a false positive on the identifier name, and
  renaming it (instead of an allowlist entry in `.gitleaks.toml`) keeps the scanner's rules as they are.
- `tasks/4c/TASK_BRIEF.md`, `tasks/4g/TASK_BRIEF.md`, `tasks/4ca/TASK_BRIEF.md`: state rows and a Handoff entry
  (AC24/AC25). `specs/4ca/review.md`: the review. No change to `.github/**`, `scripts/**`, `rules/**`, `roles/**` or
  any other code since `8dfd405`.
- Re-run locally through `scripts/db-lock.sh`, one file at a time: `gate-app` 108/108, `gate-spoof` 308/308,
  `gate-check` 85/85. CI's `secrets` job is the proof that gitleaks is now clean.

**Ruling on code-reviewer finding 3** (`specs/4ca/review.md`, `scripts/gate-report.sh:118-130, 158, 166`):
**accepted in writing, as an extension of R4.** The accepted wording is:

> R4 (widened): an App `merge-gate` check left `pending` that no run will ever complete makes every later run on
> that head report "another run is still open" (failure) until a new push gives a new head; a label toggle or
> "Re-run all jobs" does not clear it. Causes: (a) the report job can't mint a token or PATCH after the open job
> posted; (b) the open job is cancelled after its POST but before it writes `check_id` (or the cancelled run's report
> steps don't run); (c) the report job's GET of its own open check fails transiently, so it creates a second check and
> leaves its own open check pending. Cure: push a new commit (an empty commit changes no net code, so the gate files
> stay valid and no re-label is needed).

Reasoning: every cause can only turn a result into failure, never into success, so it is an availability residual,
not a security one (fail closed, threat model rating Low). It is the same issue as my G3 above, plus cause (c), which
I had not listed. It is not a merge blocker. The `gate-check.sh` header R4 text (lines 143-146) already says this in
short; updating it to the wording above is optional (code change, so it would need a re-gate) and fits 4cb.

The two 4cb candidates are acceptable to security under these conditions:
1. **Skip this run's own prefix in the AC12 loop** (checks whose `external_id` starts with `<run_id>.<run_attempt>.`):
   safe. Only App-token holders create App checks and only our code writes `external_id`, so such a check is from
   this same run attempt and represents no other read. Keep the `pending`/newer/malformed rules for every other prefix.
   It fixes (c) for this run only; the leftover check still blocks later runs, so the report should also complete
   that own-prefix check as `failure` ("replaced by check <id>") when it can.
2. **Ignore a `pending` check whose run has finished**: acceptable only if (i) the run id from `external_id` is
   looked up in this repository (`GET repos/<repo>/actions/runs/<id>`, with `actions: read` added only to the
   report job's `GITHUB_TOKEN`, never to the App token); (ii) that run's workflow `path` is
   `.github/workflows/gate.yml` and its event is `pull_request_target`; (iii) it counts as finished only if
   `status == completed`, or its current `run_attempt` is greater than the attempt in the key; (iv) any lookup error,
   a 404 or a mismatch keeps treating the check as `pending` (fail closed); (v) the ignored check is never PATCHed to
   `success`. Needs its own threat-model note and fixtures in 4cb.

Reviewer finding 4 (record live in AC27/AC33 that a cancelled run's `gate-report` ran and completed its check) is
agreed and goes into the live checks; if it didn't run, the person should not do P5 until 4cb fixes cause (b).
