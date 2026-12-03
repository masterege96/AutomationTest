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

## Round 2

- **Role:** security (Gate), 2026-12-03, fresh context. HEAD `46bebf2` (commits `622e227`, `46bebf2` on top of the
  review's `f71c27e`). Judged: `git diff f71c27e HEAD` (delta) and `git diff origin/main...HEAD` (secrets, scope).
  Read-only only: repo, GitHub REST (`gh api`), the project thread, and the hashing script the person was given
  (project files, not the repo). No SQL, no Supabase tools, no production access. No secret was printed.
- **Delta:** `specs/4e/post-deploy.md` (step 2 rewritten, AC32 row), `tasks/4e/lessons.md` (L4e.3 note),
  `tasks/4ec/TASK_BRIEF.md` (handoff), new `tasks/decisions/2026-12-03-4e-drift-password-client-side-hash.md`.
  All in allowed paths (`specs/4e/post-deploy.md`, `tasks/**`). Docs only; no code, workflow, script or rulebook.

### Row 13 (secrets), whole branch

| Check | Evidence | Result |
|-------|----------|--------|
| No secret, password, verifier, URL, pooler host or project ref value | All 319 added lines of `git diff origin/main...HEAD` searched (same patterns as round 1). Outside this file (which lists search terms): 0 hits for JWT, `sb_secret_`, `*.supabase.co/.com`, `password=`/`token=`, `ghp_`/`gho_`, `AKIA`, PEM, `SCRAM-SHA-256$<iter>:<salt>` with a salt, `user@host:port`, 20-letter lowercase words. The only URLs are the public GitHub run/PR links; `pooler` appears only as the search term `pooler.supabase` and in prose; `postgres://...@` is a search-term mention in `review.md`. 32+ character tokens are decision-file names only. The decision file shows the verifier only as `'<verifier>'`, post-deploy as `'SCRAM-SHA-256$4096:...'` (scheme and iteration count, no salt or key). | PASS |
| No `.env` tracked | `git ls-files`: only `.env.example` | PASS |

### Decision file (`tasks/decisions/2026-12-03-4e-drift-password-client-side-hash.md`)

| Required | Evidence | Result |
|----------|----------|--------|
| `log_statement` value only (Q2 item 1) | Decision item 1: "`ddl`" and nothing else from production. Recorded in a new decision file rather than the Q1 file; the review asked for that and post-deploy step 2 links it. Acceptable. | OK |
| The route | Item 2: password and SCRAM-SHA-256 verifier made on the person's computer by a script from the orchestrator; only `alter role drift_reader with password '<verifier>'` sent. | OK |
| Plain-text logging NOT accepted | Item 3: "The person did not accept the password being logged in plain text, so Q2 item 3's second option is not used." True: the card offered no such option, and the person never wrote such an acceptance in the thread. | OK |
| OK attributed honestly to the card | Project thread checked: the person reported "it says log_statement ddl" at 2026-11-27 13:47:04 UTC and "success" after the hash line at 13:56:10 UTC; the card "Approve recording how the drift_reader password was set?" (08:53:26 UTC) was answered with option 0 "Yes, record it" by the person at 2026-12-03 08:57:03 UTC; the option text is quoted verbatim in the decision. | OK |
| Future rotations | Item 4: `psql \password drift_reader` or a reviewed in-repo script, never a plain `alter role ... password` while `log_statement` is not `none`. | OK |

**Security view of the route vs Q2/G1.** Q2 item 3 named two routes; the one used is neither literally, but it is the
security equivalent of the first: hashing on the client, only the verifier reaching the server. I read the script the
person was given (`make-drift-password.mjs`, in the project files): `crypto.randomInt` over 62 letters and digits x 40
(about 238 bits), 16-byte `randomBytes` salt, 4096-iteration PBKDF2-SHA256, StoredKey/ServerKey per RFC 5802/7677
(the same verifier format PostgreSQL makes; ASCII-only, so SASLprep is a no-op), no network call, nothing written to
disk. G1's risk (plain-text password in the log, `pg_stat_statements` or query history) is avoided; the logged verifier
only permits an offline guess that is infeasible at that entropy. As the role that wrote Q2, I accept this route as
meeting Q2 item 3; the person's card answer covers it.

### `specs/4e/post-deploy.md` consistency

- Step 2 now says what was done: Q2 item 3 lists two routes; the orchestrator used "an equivalent of the `\password`
  route", says who wrote and tested the script (orchestrator, local PostgreSQL 16 in the cloud container), that the
  person ran it and only the verifier line, and links the decision. Matches the decision file and the thread (13:47:47
  UTC message: "I tested it on a real Postgres database"). Round-1 I1 (orchestrator told first) is resolved: the
  orchestrator supplied the route. I3 is now tracked as L4e.3 in `tasks/4e/lessons.md` (owner devops-cicd).
- AC32 stays **Open**; the new sentence only adds evidence for its second half.

### Run 47070208950 (GitHub REST)

`actions/runs/47070208950`: workflow `drift` (`.github/workflows/drift.yml`), event `check_run`, completed, conclusion
**skipped**, created 2026-12-03 08:50:30Z. Its `head_sha`/`head_branch` are `f8aada3`/`main`, as for every
`check_run`-triggered run (default branch). `/jobs`: one job `drift`, skipped, no steps (never entered `production`).
`commits/a744a17/check-runs`: `Supabase Preview` (app `supabase`) skipped, completed 08:50:23Z, seven seconds before
the run; `drift.yml:45-50` skips it because the check suite's branch is not `main`. The record's claim ("`check_run`
from the Preview on this branch's commit `a744a17`, 2026-12-03 08:50 UTC, skipped") matches.

### Findings (none blocking)

| # | Severity | Where | Finding | Owner | Blocks? |
|---|----------|-------|---------|-------|---------|
| R2-1 | Low | `tasks/4e/TASK_BRIEF.md:523-525` | The 4e handoff entry still says "(the `psql \password` route of step 2)", the wording the review flagged; not changed in this round. Handoff entries are append-only, so a short correcting entry pointing at the decision file is the fix. Wording only; no security effect. | orchestrator | No |
| R2-2 | Info | decision item 2 | "approves this route as equivalent to `psql \password`" slightly extends the card text ("approve the hash-on-your-PC route you used"); the card's stated reason ("keeps the password out of the logs the same way") supports it. Acceptable. | - | No |
| R2-3 | Info | person's machine (not the repo) | The thread shows the password was first kept in a Notepad file; the person was asked to move it to the password manager and delete the file, with no confirmation in the thread. The record's "kept by the person only" is true. Worth a line in the person's remaining steps. | orchestrator (optional) | No |

### Result

**PASS** at `46bebf2`. Row 13 holds on the whole branch, scope is within allowed paths, the decision file records
only the value `ddl`, names the route, says plain-text logging was not accepted, and quotes the person's card answer
accurately; post-deploy step 2 matches it and Q2; run 47070208950's claims match GitHub.
