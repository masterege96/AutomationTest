Result: PASS

# Security gate: task 4ec (task 4e post-deploy record, drift_reader live checks AC31-AC33)

- **Role:** security (Gate), 2026-12-03, fresh context. Judged from the repo and read-only GitHub REST data only.
- **Branch:** `chore/4ec-post-deploy`, HEAD `a744a17`, base `origin/main` (`f8aada3`). One commit: `a744a17`.
- **Diff (`git diff --name-only origin/main...HEAD`):** `specs/4e/post-deploy.md` (new), `tasks/4e/TASK_BRIEF.md`,
  `tasks/4ec/TASK_BRIEF.md` (new). Documentation only.
- No production access by this role: no SQL, no Supabase tools, no dashboard. `verify.sh` not run locally (CI's
  `verify` job runs it on the PR). Run logs were downloaded to a scratch folder and searched with counts only; no log
  line holding a secret was printed.

## Applicable baseline rows

The brief lists row 13 only. No route, client-trusted value, raw SQL from strings, `dangerouslySetInnerHTML`, env var
read by code, dependency, LLM use or upload is in the diff; no abuse test is required.

| Row | Control | Evidence | Result |
|-----|---------|----------|--------|
| #13 | No secret, password, SCRAM verifier, connection URL, pooler host or project ref value in changed lines | Scan of all 143 added lines for JWTs (`eyJ`), `sb_secret_`/`sb_publishable_`, `*.supabase.co/.com`, `postgres(ql)://`, `password=`/`token=`, `sk_live`/`sk_test`, `ghp_`/`gho_`/`github_pat_`, `AKIA`, PEM blocks, `SCRAM-SHA-256$<iter>:<salt>` with a real salt, `user@host:port`, `pooler`, any 20-letter lowercase word, any 20+ character token, any URL. Hits: only the public GitHub PR/run URLs (`specs/4e/post-deploy.md:8,42,44`), secret **names** (`SUPABASE_DRIFT_DB_URL`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`), the search term `pooler.supabase` and the placeholders `drift_reader.<ref>` / `<project ref>` / `<20 letters>`. The verifier is shown only as `'SCRAM-SHA-256$4096:...'` (`specs/4e/post-deploy.md:25`), the scheme and default iteration count with no salt, key or password. `sha256 e3b0c44298fc` is the empty-input hash prefix the drift log prints. | PASS |
| #13 | No `.env` tracked | `git ls-files` matches only `.env.example` | PASS |

## Scope

Allowed: `specs/4e/post-deploy.md` plus `tasks/**`. Every changed path is in that set. No app code, migration, test,
workflow, script, rulebook, role file or `supabase/production/**` file changed.

## Production claims vs read-only GitHub data

| Claim in `specs/4e/post-deploy.md` | GitHub REST | Result |
|------------------------------------|-------------|--------|
| PR #23 squash-merged as `f8aada3` at 2026-11-27 13:43:06 UTC | `pulls/23`: merged, `merged_at 2026-11-27T13:43:06Z`, `merge_commit_sha f8aada3a...` | Matches |
| Supabase Preview on `f8aada3` success 13:43:39 UTC | `commits/f8aada3/check-runs`: `Supabase Preview` (app `supabase`) success, completed 13:43:39Z | Matches |
| Run 46009599264: `check_run`, `f8aada3`, 13:43:44, failed with "Drift check not configured. Missing GitHub Secret: SUPABASE_DRIFT_DB_URL (production environment)" | `check_run`, main, `f8aada3`, failure, started 13:43:44Z; job log has that `##[error]` line | Matches |
| Runs 46012129129 and 46019061273 failed only on the URL check, before any DB connection, no URL part printed | Both `workflow_dispatch`, failure; logs end at step `drift-url-check.sh --add-masks` with "drift check broken: SUPABASE_DRIFT_DB_URL user is not in the expected format (drift_reader.<project ref>)" and exit 1; no `db diff` step ran; 0 matches for `pooler.supabase`, `drift_reader.<20 letters>`, `postgres://` | Matches |
| AC31: run 46019722169, `workflow_dispatch`, `main` at `f8aada3`, 14:51 UTC, success, three green lines, no token/host/user in log | `workflow_dispatch`, main, `f8aada3`, success, started 14:51:49Z; log has `URL check: session pooler URL for drift_reader (format OK)`, `diff: 0 non-comment lines, sha256 e3b0c44298fc`, `No drift.`; 0 matches for `SUPABASE_ACCESS_TOKEN`, `pooler.supabase`, `drift_reader.<20 letters>`, `postgres://`, `SCRAM-SHA` | Matches |
| No issue opened; newest issue/PR still #24 | `issues?state=all`: newest #24 (2026-11-27 11:53Z), no `drift` label after the run | Matches |
| AC32 open: no merge to `main` since AC31 | `branches/main`: head `f8aada3` (2026-11-27 13:43:06Z) | Matches |
| AC33: run 46141233092, `schedule`, `f8aada3`, started 2026-11-28 11:43 UTC, success, same three lines | `schedule`, `f8aada3`, success, started 11:43:39Z; same three lines in log | Matches |
| Later scheduled runs 46259650502, 46430432224, 46744378193, 47018080506, to 2026-12-03 02:14 UTC, all success | All `schedule`, `f8aada3`, success, started 11-29 11:55, 11-30 13:38, 12-01 21:02, 12-03 02:14; each log has the three green lines (0 leak matches) | Matches |
| Scheduled runs started between 02:14 and 21:02 UTC; none on 2026-12-02 | Drift run list: no run with a 2026-12-02 start | Matches |

Claims about what the person did in Supabase and GitHub settings (role created, `show log_statement` = `ddl`, verifier
set, local PostgreSQL 16 test, secret added as an environment secret, Deployment branches `main` only) cannot be read by
these tools. They are written as the person's reports ("as reported in the project thread", "The person confirmed",
"this rests on the person's check"), with the statement that no agent ran SQL or saw the password
(`specs/4e/post-deploy.md:3-4,19,26,29-30`). Acceptable.

## Production safety and open items

- No line instructs an agent to change production. Open work is assigned to the person (delete the three old
  repository secrets, revoke the access token) or is a repo-only record (git-release adds the AC32 run id; orchestrator
  records the closing decision, `Closes: L12, L13`, moves 4e to `DONE`).
- AC32 is **Open** in `specs/4e/post-deploy.md:43`, "Still open" (`:52-56`) and Result (`:63`); unticked in
  `tasks/4e/TASK_BRIEF.md` H. 4e state is `VERIFYING (AC32: next merge to main; then the person deletes the old
  SUPABASE_* secrets)`. Nothing claims AC32 or the secret cleanup is done. The old secrets stay covered by
  `tasks/decisions/2026-11-25-4d-supabase-secrets-accepted-until-step4.md` until then.

## Password route (G1) vs brief step 2

- Brief step 2 (`tasks/4e/TASK_BRIEF.md:390-396`): if `log_statement` is not `none`, don't put the password through
  the SQL editor; the alternative is `psql` `\password` (client-side hashing), named in
  `supabase/production/drift-role.sql:28` and gate 4e Q2/G1 (`specs/4e/security-gate.md:120-128,177`).
- Record: `ddl` found; the password was hashed client-side to a SCRAM-SHA-256 verifier by a local script doing what
  `\password` does; only the verifier went through the SQL editor. With `ddl` (and on any statement error) the log
  holds the verifier, not the password. A SCRAM verifier only allows an offline guess; a 40-character random
  letters-and-digits password (about 238 bits) makes that infeasible. Consistent with step 2 and G1; G1's risk
  (plain-text password in the log, `pg_stat_statements`, query history) is avoided.

## Findings (none blocking)

| # | Severity | Where | Finding | Owner | Blocks? |
|---|----------|-------|---------|-------|---------|
| I1 | Info | `specs/4e/post-deploy.md:21-27` | Step 2 for `ddl` says "tell the orchestrator first"; the record names the route but not that the orchestrator was told before it was used. The route itself is the one step 2 names, so no risk follows. | git-release (optional wording) | No |
| I2 | Info | drift run 47070208950 | A `check_run` drift run on `f8aada3` was **skipped** on 2026-12-03 08:50 UTC (not a merge; AC22/AC32 skip path). Not mentioned in the record; doesn't change AC32 being open. | - | No |
| I3 | Info | `specs/4e/post-deploy.md:22` | The hashing script is not in the repo; fine (one-off, person's machine), but a future rotation needs the same route. Worth a line in L4e.3 follow-ups if rotation is planned. | orchestrator (optional) | No |

## Result

**PASS.** Row 13 holds, scope is within allowed paths, every GitHub-checkable claim matches, the person's Supabase
steps are stated as their reports, AC32 and the old-secret cleanup are open, and the password route matches step 2 and
G1.
