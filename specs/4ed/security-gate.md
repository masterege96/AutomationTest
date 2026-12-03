Result: PASS

# Security gate: task 4ed (close 4e, old secrets removed, gate.yml Actions policy recorded)

- **Role:** security (Gate), 2026-12-03, fresh context. Judged from the repo and read-only GitHub REST (`gh api`) only.
- **Branch:** `chore/4ed-close-4e`, HEAD `14e3cfc`, base `origin/main` (`c9bdf8f`). One commit: `14e3cfc`.
- **Diff (`git diff --name-only origin/main...HEAD`):** `PROJECT_CONTEXT.md`, `specs/4e/post-deploy.md`,
  `tasks/4e/TASK_BRIEF.md`, `tasks/4e/lessons.md`, `tasks/4ea/TASK_BRIEF.md`, `tasks/4ec/TASK_BRIEF.md`,
  `tasks/4ed/TASK_BRIEF.md` (new), `tasks/4ed/lessons.md` (new),
  `tasks/decisions/2026-12-03-4e-old-supabase-secrets-removed.md` (new),
  `tasks/decisions/2026-12-03-4ed-gate-pull-request-target-policy.md` (new). Documentation only.
- No production access by this role: no SQL, no Supabase tools, no settings read or changed. Repository secrets and
  Actions policies are not readable from this cloud session (the proxy blocks those endpoints), so claims about them
  are judged on how they are attributed, not re-read. The drift job log was downloaded to a scratch folder and
  searched with counts only. `verify.sh` not run locally (CI's `verify` job runs it on the PR).

## Applicable baseline rows

The brief lists row 13 only. No route, client-trusted value, raw SQL from strings, `dangerouslySetInnerHTML`, env var
read by code, dependency, LLM use or upload is in the diff; no abuse test is required.

| Row | Control | Evidence | Result |
|-----|---------|----------|--------|
| #13 | No secret, password, token, connection URL, pooler host or project ref value in changed lines | All 188 added lines of `git diff origin/main...HEAD` searched for JWTs (`eyJ`), `sb_secret_`/`sb_publishable_`/`sbp_`, `*.supabase.co/.com`, `postgres(ql)://`, `password=`/`token=`/`secret=`, `sk_live`/`sk_test`, `ghp_`/`gho_`/`github_pat_`, `AKIA`, PEM blocks, `SCRAM-SHA-256$`, `user@host:port`, `pooler`, any 20-letter lowercase word, any 32+ character token, any URL: 0 hits except the public run URL `.../actions/runs/47078477860` (`specs/4e/post-deploy.md`) and decision-file names. Secrets appear by **name** only (`SUPABASE_DRIFT_DB_URL`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`). | PASS |
| #13 | No `.env` tracked | `git ls-files`: only `.env.example` | PASS |

## Scope

Allowed: `specs/4e/post-deploy.md`, `PROJECT_CONTEXT.md`, plus `tasks/**`. Every changed path is in that set. No app
code, migration, test, workflow, script, rulebook or role file changed. `PROJECT_CONTEXT.md`: only the env table, three
old drift rows replaced by one `SUPABASE_DRIFT_DB_URL` row (CI only, `production` environment secret, main only); no
other line changed (AC5).

## Closing decision (`tasks/decisions/2026-12-03-4e-old-supabase-secrets-removed.md`)

| Check | Evidence | Result |
|-------|----------|--------|
| Exact close line | Line 12 is exactly `Closes decision: 2026-11-25-4d-supabase-secrets-accepted-until-step4.md`; no CR in the file; `grep -rlxF` over `tasks/decisions/` finds only this file. | OK |
| bootstrap-check S19 reads it as closed | `s19_risk_open` (`scripts/bootstrap-check.sh:33-40`) sourced and run: at HEAD returns **closed**; on an `origin/main` export returns **open**. So from merge on, a repository-level `SUPABASE_*` secret or a non-main `production` policy is FAIL, not RISK, as decision item 3 says. | OK |
| Who did what | The person deleted the three repository secrets and revoked the access token, and wrote "deleted" (10:00:22 UTC). The orchestrator only asked. | OK |
| What was read back vs reported | Source: secret **names** (no values) were read with `gh` on the person's signed-in PC at about 09:59 UTC: no repository-level `SUPABASE_*` secret, only the `production` environment secret `SUPABASE_DRIFT_DB_URL`. Nothing is claimed as read by an agent in the cloud. The main-only branch policy (item 2) is attributed to the person's 2026-11-27 check. | OK |
| Conditions of the 4d decision | Condition 1 (no workflow step reads a `SUPABASE_*` secret outside drift.yml): no workflow references `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID` or `supabase link` (grep of `.github/workflows/`). Condition 3 (closed before 4i by a new file, old file not edited): met; the 4d file is unchanged. | OK |

## Actions policy decision (`tasks/decisions/2026-12-03-4ed-gate-pull-request-target-policy.md`)

**Consistent with gate.yml's design.** `.github/workflows/gate.yml` (unchanged on this branch) runs from the base
branch on `pull_request_target`; `actions/checkout` checks out the base with `persist-credentials: false`; the PR head
is only `git fetch`ed to `refs/pr/head` and pinned to the event SHA, never checked out, installed or run;
`scripts/gate-check.sh` is the base's copy and reads the PR with git only; the token is used only for read-only
`gh api` GETs and is not passed to the Gate step; permissions are `contents: read`, `pull-requests: read`. That is the
pattern GitHub's new default guards against being broken, so allowing the event for this one file re-opens nothing the
4b/4c gates did not already judge. The policy is narrow: one target path, one allowed event; no other workflow uses
`pull_request_target` (grep). Closing S19 in the same task also shrinks what a `pull_request_target` run could reach:
no repository-level production secret is left, and environment secrets are main-only.

Run timing matches the record: gate runs on PR #25 `startup_failure` before the policy, success right after the
person's "done" (09:32:51 UTC):

| Run | GitHub REST (`actions/runs/{id}`, `/jobs`) | Record | Result |
|-----|---------------------------------------------|--------|--------|
| 47071633644 | `gate`, `pull_request_target`, `chore/4ec-post-deploy` `a5ff9ed`, 08:59:40Z, **startup_failure**, 0 jobs | startup_failure, no job | Matches |
| 47072436098 | `gate`, `pull_request_target`, `a5ff9ed`, 09:04:35Z, **startup_failure**, 0 jobs | startup_failure, no job | Matches |
| 47077127430 | `gate`, `pull_request_target`, `a5ff9ed`, 09:33:02Z, **success**, 1 job `merge-gate` success | next gate run started and passed | Matches |

Residual risks (none blocking):

1. **A future edit of gate.yml** that runs PR code would turn the allowed event into a pwn-request path. Controls:
   gate.yml is a protected path (`scripts/gate-check.sh:13`, the person's `framework-change-approved` label), a PR
   cannot change the gate that judges it (base copy runs), the file's header comment forbids such steps, and decision
   item 3 restates it. Not in L4ed.1, but it is an existing control, not new work.
2. **Base-branch variant:** `pull_request_target` runs the *base* branch's gate.yml; a collaborator with push access
   can push a branch with a different gate.yml (same path, so the policy allows it) and open a PR against it. Already
   tracked as S14's second variant in L11 (`tasks/lessons.md`, accepted for the pilot); needs write access, fork PRs
   cannot create base branches.
3. **The policy is invisible to agents and bootstrap-check;** if it is removed or narrowed, the gate goes to
   `startup_failure` and PRs cannot merge (fails closed). Template projects (4i) would hit the same block on day one.
   Tracked by **L4ed.1** (devops-cicd, before 4i: Phase 0 checklist step, a bootstrap-check line if the policy API is
   readable, or a gate off `pull_request_target`), and decision item 4 names the redesign as later work.
4. **Widening the policy** to more workflows or events: decision item 3 makes that the person's change only.
   Not machine-checked (see 3).

## Lessons closed (AC4)

`bash scripts/lessons.sh` on `origin/main`: 8 open, including L12, L13, L4d.1. At HEAD: **6 open**, L12, L13, L4d.1
gone, `L4ed.1 ... (open, devops-cicd)` listed. Closed by `Closes: L12, L13, L4d.1` in `tasks/4e/lessons.md` L4e.4.

| Lesson | Really fixed? | Evidence |
|--------|---------------|----------|
| L12 (`supabase link` failed on `SUPABASE_PROJECT_ID`) | Yes | No workflow runs `supabase link` or reads `SUPABASE_PROJECT_ID`; drift connects with `SUPABASE_DRIFT_DB_URL` and a format check (L12's framework fix); AC31-AC33 green. Secret deleted. |
| L13 (token lacked scopes; production history empty) | Yes | The access token is no longer used anywhere and is revoked (person's report). The "history empty" half is overtaken: the drift check against production shows `diff: 0 non-comment lines` on `c9bdf8f` (run 47078477860), so production's schema matches the migrations. |
| L4d.1 (repo-level production secrets, `production` deploys from any branch) | Yes, by a different route | The fix text said "move the three secrets into the Environment"; instead they were replaced by one environment secret and deleted, which removes the risk outright. Main-only policy per the person's 2026-11-27 check. Rotating the database password that sat in `SUPABASE_DB_PASSWORD` stays the person's call, as L4d.1 says and L4e.4 repeats (see F2). |

## AC32 (run 47078477860)

| Claim | GitHub REST | Result |
|-------|-------------|--------|
| PR #25 merged as `c9bdf8f` at 09:40:24 UTC | `pulls/25`: `merged_at 2026-12-03T09:40:24Z`, `merge_commit_sha c9bdf8f...` | Matches |
| Started after `Supabase Preview` on `c9bdf8f` | `commits/c9bdf8f/check-runs`: `Supabase Preview` (app `supabase`) success 09:41:08Z; run started 09:41:13Z | Matches |
| `check_run`, success, three green lines | run: `drift`, `check_run`, `main` `c9bdf8f`, success, 1 job `drift` success. Job log (277 lines): `URL check: session pooler URL for drift_reader (format OK)` 1, `diff: 0 non-comment lines, sha256 e3b0c44298fc` 1, `No drift.` 1. Leak search: `SUPABASE_ACCESS_TOKEN` 0, `pooler.supabase` 0, `postgres(ql)://` 0, `drift_reader.<20 letters>` 0, `SCRAM-SHA` 0. | Matches |

A second `drift` check run on `c9bdf8f` is `skipped` (10:01:58Z), the AC22 skip path for a later `check_run`; it doesn't
change AC32.

## Findings (none blocking)

| # | Severity | Where | Finding | Owner | Blocks? |
|---|----------|-------|---------|-------|---------|
| F1 | Info | `tasks/decisions/2026-12-03-4e-old-supabase-secrets-removed.md` Decision item 1 | "the access token ... is revoked" is stated as fact; only the secret names were read back, the revocation rests on the person's "deleted". The Who line attributes it correctly, so no overclaim, but item 1 could say "(the person's report)". Decision files are never edited after merge; only worth changing before merge. | git-release (optional) | No |
| F2 | Low | L4d.1 / L4e.4 | The production database password that sat in the repository secret `SUPABASE_DB_PASSWORD` (readable by any branch's workflow while S19 was open) is not rotated. Accepted as the person's call in L4d.1; security recommends rotating it when convenient. | the person | No |
| F3 | Info | L4d.1 fix text | "Re-run bootstrap-check (full) to confirm" was done by an equivalent `gh` read-back of secret names, not by the script. A full `bash scripts/bootstrap-check.sh` on the person's PC would now show S19 as PASS/FAIL with no RISK; worth running once. | the person (optional) | No |
| F4 | Info | gate.yml policy | Residual risks 1-4 above; 3 is tracked by L4ed.1, 2 by L11 (S14), 1 and 4 by existing controls and decision item 3. | devops-cicd (L4ed.1) | No |

## Result

**PASS.** Row 13 holds on the whole branch, scope is within allowed paths, the closing decision has the exact
`Closes decision:` line and bootstrap-check now treats S19 as closed, nothing the person did or read back is claimed
as agent-verified, the gate.yml Actions policy matches gate.yml's read-only base-branch design with its residual risks
tracked, L12/L13/L4d.1 are genuinely fixed, and every checked run matches GitHub.

## Round 2

Result: PASS

- **Role:** security (Gate), 2026-12-03. HEAD `4d3dff6` on `chore/4ed-close-4e`, base `origin/main`. Renewed because a
  decision file changed. Delta judged: `git diff e33481a HEAD` (one commit, `4d3dff6`): the closing decision,
  `specs/4e/post-deploy.md`, `tasks/4ea/TASK_BRIEF.md`, `tasks/4ed/TASK_BRIEF.md`. Repo and read-only `gh api` REST
  only; no production, Supabase or settings access.

| Check | Evidence | Result |
|-------|----------|--------|
| Row 13 on the whole branch | All 376 added lines of `git diff origin/main...HEAD` searched with the round 1 patterns (JWT, `sb_secret_`/`sb_publishable_`/`sbp_`, `*.supabase.co`, `postgres(ql)://`, `password=`/`token=`/`secret=`, `sk_live`/`sk_test`, `ghp_`/`gho_`/`github_pat_`, `AKIA`, PEM, `SCRAM-SHA`, `user@host:port`, `pooler`, 20-letter lowercase words, 32+ character tokens, URLs). Hits only in `specs/4ed/review.md` and this file, where the patterns are named as search terms; every other file 0. Only URL: the public run URL `.../actions/runs/47078477860`. `git ls-files`: only `.env.example`. Secrets appear by name only. | PASS |
| Decision edit (delta) | Item 1 now says the revocation is "the person's report; agents can't see the token list" (closes round 1 F1). Source line now orders the 09:59 UTC name read-back after the deletion. No value, no new claim of agent verification. | OK |
| `Closes decision:` line | Now line 13 (moved by the Source edit), still exactly `Closes decision: 2026-11-25-4d-supabase-secrets-accepted-until-step4.md`, no CR; `grep -rlxF` over `tasks/decisions/` finds only this file, so `s19_risk_open` (`scripts/bootstrap-check.sh:33-40`) still reads S19 as closed. The 4d decision file is unchanged on the branch. | OK |
| 4ea claim (`tasks/4ea/TASK_BRIEF.md:237`) | `actions/runs/46006097124`: `gate`, event `pull_request_target`, `head_sha` `5266897…` (branch `ci/4e-drift-readonly`), conclusion **success**, started 2026-11-27T13:19:19Z, done 13:19:36Z; job `merge-gate` success. `pulls/24`: merged 12:36:47Z as `fd13c77`. `pulls/23` head = `5266897`. `git show 5266897:.github/workflows/drift.yml`: `permissions: contents: read, issues: write` (line 35-37), and drift.yml differs from `fd13c77`'s, so it is a changed file under B2 and the base's gate-check (with the exception, `scripts/gate-check.sh:573` at `fd13c77`) judged it. Claim holds. | OK |
| post-deploy.md edit | Cites the person's card answer for the env-table change by question text and time; no value. | OK |
| 4ed brief: bootstrap-check result | Recorded as run with `gh` on the person's PC at `14e3cfc`: S19 lines PASS (production environment exists, main-only policy, no repository-level `SUPABASE_*` secrets), `PASS 33/33`, exit 0. Attributed to the person's PC, not to an agent here; quoted lines carry names only. Closes round 1 F3. Not re-run from this session (repository secrets not readable here). | OK |
| Scope | Delta touches only allowed paths (`specs/4e/post-deploy.md`, `tasks/**`); branch-wide set adds only `specs/4ed/review.md` and this file. | OK |

Findings (none blocking):

| # | Severity | Finding | Owner |
|---|----------|---------|-------|
| R2-1 | Info | `tasks/4ea/TASK_BRIEF.md:237` says the run "succeeded at 13:19:19 UTC"; that is the start time, it completed 13:19:36Z. Order vs the 12:36:47Z merge is unaffected. | orchestrator (optional) |
| R2-2 | Low | Round 1 F2 (rotate the production DB password that sat in `SUPABASE_DB_PASSWORD`) stays the person's call. | the person |

**PASS for HEAD `4d3dff6`.** Row 13 holds on the whole branch, the closing line is still exact and S19 still reads
closed, the decision now attributes the revocation to the person, and the 4ea live-proof claim matches GitHub.
