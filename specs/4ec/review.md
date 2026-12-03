Result: APPROVE

# Code review: task 4ec (task 4e post-deploy record, AC31-AC33), round 1

- **Role:** code-reviewer, 2026-12-03, fresh context, judged from the repo and read-only GitHub REST data only.
- **Branch:** `chore/4ec-post-deploy`, base `origin/main` (`f8aada3`). Commit reviewed: `a744a17`.
- **Inputs read:** `rules/AGENT_RULES.md`, `roles/code-reviewer.md`, `ORCHESTRATOR.md` section 3, `tasks/4ec/TASK_BRIEF.md`,
  `tasks/4e/TASK_BRIEF.md` (H, Q2, handoff notes, "After merge" steps 1-6), `specs/4e/security-gate.md` (Q2, G1, G2),
  `tasks/decisions/2026-11-27-4e-drift-reader-created-by-hand-once.md`, `tasks/lessons.md` L12, `.github/workflows/drift.yml`,
  `git diff origin/main...HEAD`. GitHub (REST only): `pulls/23`, `commits/f8aada3/check-runs`,
  `commits/a744a17/check-runs`, `actions/workflows/drift.yml/runs`, `actions/runs/<id>` and `/jobs` and the job logs of
  all nine post-merge drift runs, `issues?state=all`. No production access used. Log lines below are quoted only where
  they contain no secret; leak searches were run as counts only.

## What was checked

| Check | Result | Evidence |
|-------|--------|----------|
| Scope | OK | Diff: `specs/4e/post-deploy.md` (allowed), `tasks/4e/TASK_BRIEF.md`, `tasks/4ec/TASK_BRIEF.md` (`tasks/**`). Docs only. `PROJECT_CONTEXT.md` correctly not touched (waits for the person's OK, `post-deploy.md:55-56`). |
| PR #23 merge (AC1) | OK | `pulls/23`: `merged_at` 2026-11-27T13:43:06Z, `merge_commit_sha` `f8aada3a287e…` = `origin/main`. `git show --stat f8aada3`: no `supabase/migrations` file ("4e has no migration" is true). |
| Supabase Preview (AC1) | OK | `commits/f8aada3/check-runs`: "Supabase Preview" success, completed 13:43:39Z (`post-deploy.md:9`). |
| Run 46009599264 | OK | `check_run`, `main`, `f8aada3`, started 13:43:44Z, failure. Log: `Drift check not configured. Missing GitHub Secret: SUPABASE_DRIFT_DB_URL (production environment)`, as quoted. |
| Runs 46012129129, 46019061273 | OK | Both `workflow_dispatch`, `f8aada3`, failure (14:01:15Z, 14:47:23Z). Log: `drift check broken: SUPABASE_DRIFT_DB_URL user is not in the expected format (drift_reader.<project ref>)`, as quoted. Neither log has a pooler host, a `drift_reader.<20 letters>` user or a `postgres://...@` URL (counts 0). |
| AC31 (run 46019722169) | PASS, honest | `workflow_dispatch`, `main`, `f8aada3`, started 14:51:49Z, success. Log has the three lines `URL check: session pooler URL for drift_reader (format OK)`, `diff: 0 non-comment lines, sha256 e3b0c44298fc`, `No drift.`. Counts: `SUPABASE_ACCESS_TOKEN` 0, `pooler.supabase` 0, `drift_reader.[a-z]{20}` 0. `issues?state=all`: newest number is #24 (a PR, 2026-11-27 11:53Z), so no drift issue opened. Judged on content, matches `post-deploy.md:42`. |
| AC33 (run 46141233092 + 4 later) | PASS, honest | 46141233092: `schedule`, `f8aada3`, started 11:43:39Z on 2026-11-28, success, same three lines. 46259650502, 46430432224, 46744378193, 47018080506: `schedule`, `f8aada3`, success, each log has the same three lines; the last started 2026-12-03 02:14:19Z. Same leak counts 0. |
| Schedule observation | OK | Start times 11:43, 11:55, 13:38, 21:02, 02:14 UTC; none on 2026-12-02 (UTC). `post-deploy.md:46-48` is accurate. |
| AC32 open, not passed (AC1, AC2) | OK | No merge to `main` since AC31 (`origin/main` = `f8aada3`). Shown as **Open** in the table (`:43`), under "Still open" (`:52`), unticked in the 4e brief H, and the 4e State note names it. Nothing claims AC32 or the old-secret cleanup is done. On `drift.yml:45-49` a docs-only merge still triggers: the check fires on any conclusion (34fcc34 on main had a skipped Preview), so "this record's PR" is a valid next AC32 attempt. |
| 4e state (AC2) | OK | `tasks/4e/TASK_BRIEF.md:5` `VERIFYING (...)`: word first plus a note (ORCHESTRATOR 3). VERIFYING = "Merged, waiting for production proof"; PR #23 merged with its gate; DONE needs the drift check green after deploy (AC32), so not DONE. Correct. |
| No secrets (AC3, row 13) | OK | Changed files: verifier shown only as `SCRAM-SHA-256$4096:...`, password as `<password>`, ref as `<project ref>`; no 20-letter ref, pooler host, URL or token value. The `e3b0c44298fc` prefix is the SHA-256 of empty input, not a secret. |
| The person's steps vs agent proof | Mostly OK | Step 1 "as reported in the project thread" and step 3 "rests on the person's check" are attributed clearly. Step 2 is not; see should-fix 1 and nit 1. |
| AC4 | Pending | Security gate and CI on the 4ec PR still to come. verify.sh not run locally (decision `2026-11-26-4h-full-suite-on-ci-only.md`). |

## Findings

- **specs/4e/post-deploy.md:21-27 (and tasks/4e/TASK_BRIEF.md:523-525), should-fix, owner: orchestrator.** The password
  route is recorded as "As the brief's step 2 allows (the `psql \password` route)", but what was used is a different
  route: a custom Node script that generated the password and the SCRAM verifier, not `psql`. Security gate Q2 item 3
  (`specs/4e/security-gate.md:136-138`) allows exactly two routes when `log_statement` is `ddl`: `psql`'s
  `\password drift_reader`, or the person accepting in the decision file that the password may be logged. Q2 item 1
  (`:132-133`) also asks that the `log_statement` value be recorded in the Q1 decision file; the decision file is
  unchanged and the value (`ddl`) is only in this record. The outcome looks sound (client-side hashing, only the
  verifier reached the server), but the record should not say the brief allowed it. Change: (a) reword to "an
  equivalent of the `psql \password` route (client-side SCRAM hashing with a Node script instead of `psql`, which
  isn't installed)"; (b) add a new decision file (AGENT_RULES intro and ORCHESTRATOR section 7, e.g.
  `tasks/decisions/2026-11-27-4e-drift-reader-password-route.md`) with `log_statement = ddl` and the person's OK for
  this route in their own words, and link it from step 2. If security wants to confirm the deviation from G1, ask in
  the 4ec gate.
- **specs/4e/post-deploy.md:26-27, nit, owner: orchestrator.** "The script was tested against a local PostgreSQL 16
  first (login with the printed password worked)" is passive: a reader can't tell who tested it or whether an agent
  checked it. Say who ran the test and where it was reported (e.g. "the person reported in the project thread"), like
  steps 1 and 3. Also say who wrote the script, so nobody later reads "no agent saw it" as covering the script itself.
- **specs/4e/post-deploy.md:43, nit, owner: git-release.** AC32 has two parts; the second ("a `Supabase Preview`
  completion on a PR commit shows only a skipped drift run") is not addressed. Run 47070208950 (`check_run`, 2026-12-03
  08:50:30Z, skipped) is the drift run that the skipped "Supabase Preview" on this branch's commit `a744a17` (08:50:23Z)
  triggered: evidence for that part on a branch commit (the 4ec PR's own commits will give the PR-commit case). Add it
  to the AC32 row when its run id is added after merge.

One should-fix, so CHANGES_REQUESTED. Every fact checked against GitHub (merge time and commit, Preview time, all run
ids, events, head shas, start times, conclusions and quoted log lines) matches the record.

## Round 2

- **Role:** code-reviewer, 2026-12-03, judged `git diff f71c27e HEAD` (`622e227`, `46bebf2`), HEAD `46bebf2`, base
  `origin/main` (`f8aada3`). Inputs: `roles/code-reviewer.md`, `specs/4e/security-gate.md` Q2, `tasks/4ec/TASK_BRIEF.md`,
  the four changed files, the other `tasks/decisions/` files (format), GitHub REST `actions/runs/47070208950` and
  `commits/a744a17/check-runs`. The project thread can't be read here, so quoted words are judged for internal
  consistency only. The first line above (`Result: APPROVE`) is for HEAD `46bebf2`; round 1's result was for `a744a17`.

### Round-1 items

| Item | Severity | Status | Evidence |
|------|----------|--------|----------|
| Password route called "allowed" by the brief; `log_statement` value not in a decision file | should-fix | **Resolved** | `post-deploy.md:21-32` now names both Q2 item 3 routes, says the orchestrator "used an equivalent of the `\password` route" instead of having the person install `psql`, and links the new decision. `tasks/decisions/2026-12-03-4e-drift-password-client-side-hash.md` records `ddl` (value only, Q2 item 1), the client-side SCRAM route as the person's approved equivalent (Q2 item 3), that the plain-text-logged option is not used, and the rule for later rotations. A separate decision file instead of the Q1 file is what round 1 asked for. Residual: see nit N1. |
| Who wrote / tested the script | nit | **Resolved** | `post-deploy.md:25-26`: "written by the orchestrator and tested by it against a local PostgreSQL 16 in the cloud container". "No agent saw it" (`:31-32`) now clearly covers the password only; the script's absence from the repo is tracked as `tasks/4e/lessons.md` L4e.3 (4ec gate I3, owner devops-cicd). |
| AC32 skipped-run half | nit | **Resolved** | `post-deploy.md:48`. REST: run 47070208950 is `drift`, `check_run`, created/started 2026-12-03T08:50:30Z, completed, `skipped`; `commits/a744a17/check-runs` has "Supabase Preview" `skipped`, completed 08:50:23Z (7 s earlier). The run's own `head_branch`/`head_sha` are `main`/`f8aada3`, as expected for a `check_run` event (it always runs from the default branch); the link to `a744a17` is by timing, which the record states fairly ("seen once"). Still Open overall, correctly. |

### Decision file

- **Format:** same shape as the other 4e/4ea/4h files: `# Decision: ...` title, Date (with UTC time), Task, Who, Source,
  `## Decision` with numbered items. Name follows `YYYY-MM-DD-<task>-<slug>.md`. OK.
- **Quoted words framed honestly:** two different things are kept apart. The 2026-11-27 13:47:04 UTC thread message
  ("it says log_statement ddl") is given as the person's words. The 2026-12-03 08:57:03 UTC answer is described as a
  card tap ("picked "Yes, record it" on the orchestrator's decision card"), with the card title and the option's
  text quoted as the card's text, not as the person's own words, and the file does not say "in their own words" for
  it (unlike the typed approvals in the 4e/4h files). That matches how the 4ea file records a tap. Internally
  consistent: the tap (08:57:03) precedes the commit `46bebf2` (08:57:17); the decision's Date "2026-12-03 (08:57
  UTC), recording steps done on 2026-11-27" matches; `post-deploy.md:21` cites the same 13:47 UTC report; 13:47 is
  after the merge (13:43:06) and the "success" at 13:56 UTC is before the first format-failing run (14:01:15) and
  AC31 (14:51:49). The option text ("you approve the hash-on-your-PC route you used") supports decision item 2's
  "The person approves this route as equivalent to `psql \password`".
- **No secrets:** the verifier appears only as `'<verifier>'` / `SCRAM-SHA-256$4096:...`; no password, URL, pooler
  host, ref or token in the diff (pattern search: the only hit is the unchanged AC31 row naming `pooler.supabase` as
  a search term).

### Scope

`specs/4e/post-deploy.md` (allowed) and `tasks/**` only (`tasks/4e/lessons.md`, `tasks/4ec/TASK_BRIEF.md`, the new
decision). No code, workflow or protected file. The 4ec brief's handoff appends a round-1 note without deleting
earlier entries.

### Findings (round 2)

- **N1, tasks/4e/TASK_BRIEF.md:523-525, nit, owner: orchestrator.** The 4e handoff note still says the verifier was
  hashed "(the `psql \password` route of step 2)". Softer than the old "as the brief allows", but the same imprecision
  round 1 named. Handoff entries are append-only, so don't rewrite it; if the 4e brief is touched again (AC32 run id),
  append "route: client-side SCRAM equivalent of `psql \password`, see decision
  `2026-12-03-4e-drift-password-client-side-hash.md`". The authoritative record (`post-deploy.md`) and the decision
  are correct, so this doesn't block.
- **N2, tasks/decisions/2026-12-03-4e-drift-password-client-side-hash.md:19, nit, owner: orchestrator.** "The person
  did not accept the password being logged in plain text" is true but can read as a refusal; the card did not offer
  that option. "That option was not offered or chosen" would be more exact. Optional.

No blocker or should-fix open; every round-1 item is resolved. **APPROVE** for HEAD `46bebf2` (AC4 still needs the
security gate for this head and green CI on the 4ec PR).
