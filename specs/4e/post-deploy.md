# Task 4e post-deploy verification: drift check as the read-only role `drift_reader`

Author: orchestrator (git-release duty), 2026-12-03. Read-only evidence only (GitHub API, run logs). No agent ran SQL
against production or changed a production setting; every production step below was the person's.

## Deploy

- PR #23 (https://github.com/masterege96/AutomationTest/pull/23) squash-merged as `f8aada3` at 2026-11-27 13:43:06 UTC.
- "Supabase Preview" on `f8aada3`: success, 13:43:39 UTC. 4e has no migration; the deploy only matters as the trigger
  of the after-deploy drift run.
- The first after-deploy run fired as designed but before the secret existed: run 46009599264 (`check_run`, `f8aada3`,
  13:43:44 UTC) failed with "Drift check not configured. Missing GitHub Secret: SUPABASE_DRIFT_DB_URL (production
  environment)". Expected at that point (the person's steps came after merge); it shows the `check_run` trigger
  reaches main's head, not that it is green (AC32 below).

## The person's steps (brief "After merge", 1-3)

1. **Role created:** the person ran the part of `supabase/production/drift-role.sql` above the rollback section once
   in the Dashboard SQL editor (decision `tasks/decisions/2026-11-27-4e-drift-reader-created-by-hand-once.md`).
   Result: success, as reported in the project thread.
2. **Password (G1):** the person ran `show log_statement;` and reported `ddl` (project thread, 2026-11-27 13:47 UTC),
   so a plain `alter role ... password '<password>'` would be written to the production log. Security gate Q2 item 3
   allows two routes for that case: `psql`'s `\password drift_reader` (the password is hashed on the client), or the
   person accepting that the password may be logged. Instead of having the person install `psql`, the orchestrator
   used an equivalent of the `\password` route: a small Node script, written by the orchestrator and tested by it
   against a local PostgreSQL 16 in the cloud container (logging in with the printed password worked), makes a
   40-character letters-and-digits password and its SCRAM-SHA-256 verifier on the person's own computer, as
   `psql \password` does. The person ran it and then ran only
   `alter role drift_reader with password 'SCRAM-SHA-256$4096:...'` in the SQL editor (reported "success", 13:56 UTC),
   so the log holds the verifier, never the password. The value and the route are recorded in
   `tasks/decisions/2026-12-03-4e-drift-password-client-side-hash.md`. The password is kept by the person only; no
   agent saw it. The script is not in the repo (see L4e.3: a later rotation needs the same route).
3. **Secret and main-only (G2):** `SUPABASE_DRIFT_DB_URL` is a `production`-environment secret (not a repository
   secret). The person confirmed on 2026-11-27 that the environment's Deployment branches is "Selected branches and
   tags" with `main` as the only rule. (Agents can't read environment settings here; this rests on the person's
   check.)

Two first manual runs failed only on the URL check, before any database connection, with "drift check broken:
SUPABASE_DRIFT_DB_URL user is not in the expected format (drift_reader.<project ref>)" (runs 46012129129 and
46019061273). The person fixed the user part of the secret; no part of the URL was printed in either log (L12 working
as designed).

## Acceptance criteria H (live)

| AC | Result | Evidence |
|----|--------|----------|
| AC31 first manual run green | **PASS** | Run 46019722169 (https://github.com/masterege96/AutomationTest/actions/runs/46019722169; `workflow_dispatch`, `main` at `f8aada3`, 2026-11-27 14:51 UTC): success; log `URL check: session pooler URL for drift_reader (format OK)`, `diff: 0 non-comment lines, sha256 e3b0c44298fc`, `No drift.`. No issue opened (the repo's newest issue/PR number is still #24). The log contains no `SUPABASE_ACCESS_TOKEN` and no `pooler.supabase` host or `drift_reader.<ref>` user (searched). Confirms brief assumptions A1 (no token needed) and that Supavisor accepts the custom role. |
| AC32 after-deploy run green | **Open** | No merge to `main` since AC31. The trigger itself fired on `f8aada3` (run 46009599264 above, before the secret existed). The next merge (this record's PR) should show a green `check_run` drift run; git-release adds its run id here. Second half (a Preview on a non-main commit gives only a skipped drift run): seen once, run 47070208950 (`check_run` from the Preview on this branch's commit `a744a17`, 2026-12-03 08:50 UTC, skipped). |
| AC33 nightly green | **PASS** | Run 46141233092 (https://github.com/masterege96/AutomationTest/actions/runs/46141233092; `schedule`, `f8aada3`, started 2026-11-28 11:43 UTC): success, same three log lines as AC31. Later scheduled runs 46259650502, 46430432224, 46744378193, 47018080506 (to 2026-12-03 02:14 UTC): all success. |

Observation (not a failure): the cron is 03:17 UTC, but GitHub started the scheduled runs between 02:14 and 21:02 UTC,
and no run started on 2026-12-02 (UTC). GitHub delays and sometimes drops scheduled runs on busy runners; the nightly
check is "at most about a day apart", not "every night at 03:17".

## Still open

- AC32 (above).
- After AC32 is green: the person deletes the old repository secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`,
  `SUPABASE_PROJECT_ID` and revokes the access token in their Supabase account (brief step 6); the orchestrator then
  records the decision that closes `2026-11-25-4d-supabase-secrets-accepted-until-step4.md`, adds `Closes: L12, L13`
  to `tasks/4e/lessons.md` and moves 4e to `DONE`. At the latest before 4i.
- `PROJECT_CONTEXT.md` env table (three old drift rows to `SUPABASE_DRIFT_DB_URL`): waits for the person's OK, per the
  brief's git-release note.
- L4e.3 follow-ups stay open (devops-cicd).

## Result

**VERIFYING.** AC31 and AC33 green in production; AC32 waits for the next merge to `main`.
