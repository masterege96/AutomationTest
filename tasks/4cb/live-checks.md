# Task 4cb live checks (after PR #33 merged as 0554ada, 2026-12-04)

Times are GitHub server times (UTC).

## AC23: no Actions `merge-gate` any more (PASS)

Throwaway draft PR #34 (branch `chore/9z-live-4cb`, task 9z, fake gate files, unprotected change `docs/9z-note.md`), never merged.

- Head 570ee6b (both fake gate files), `check-runs?filter=all`:
  - `gate-run` app 15368: success (144996019487).
  - App `merge-gate` app 6043332: success, `gate-check: PASS`, external_id `47319789838.1.2026-12-04T10:51:25Z` (144996088136).
  - No check named `merge-gate` from app 15368.
- 10:51:46Z `GET branches/main/protection/required_status_checks`: strict true; verify/db-check/secrets app 15368, merge-gate app 6043332.
- Head 10eec9b (removed `specs/9z/review.md`): App `merge-gate` failure, `gate-check: FAIL`, external_id `47319897938.1.2026-12-04T10:52:05Z` (144996464075); `gate-run` failure. `mergeable_state`: blocked.
- 10:52:28Z PR #34 closed, not merged.

## AC25: the live 4ca case on PR #32 (PASS)

PR #32 (branch `chore/9z-live-4ca`, head cf14529, protected change `templates/9z-note.md`), never merged.

- 11:15Z the person removed the label while the PR was closed. 11:17:00Z the orchestrator reopened PR #32 and converted it to draft at once (11:17:01Z); the person then added `framework-change-approved`.
- Runs on cf14529 after reopening (App checks, app 6043332):
  - 145009075908 failure, `gate-check: FAIL` (reopen run, no label), external_id `47323607114.1.2026-12-04T11:15:56Z`.
  - 145009767179 failure, `gate did not run (judge job: cancelled)`, external_id `47323794201.1.2026-12-04T11:17:14Z` (superseded by the label run; it completed its own check, no leftover).
  - **145010018176 success, `gate-check: PASS`, external_id `47323836749.1.2026-12-04T11:17:39Z`** (run 47323836749, `gate-run` 145009950161 success).
- The stuck check from 4ca is unchanged: 144536096001 `in_progress`, external_id `47185444352.1.pending`. Its Sibling 144536399386 `47185444352.1.2026-12-03T19:29:26Z` (completed failure) is on the head. 4ca's run 47186139298 got `another run is still open` (144538584496) on the same head; 4cb's code now gives PASS.
- 11:18:16Z PR #32 closed again, not merged.

## AC24: the cancel race, repeated (1 try, no leftover; AC25 is the proof)

Throwaway draft PR #35 (branch `chore/9z-race-4cb`, head cc9e953, protected change `templates/9z-note.md`, fresh fake gates), never merged.

- The person labeled at 11:28:14Z and unlabeled at 11:28:23Z (9 s).
- Runs (gate.yml, `pull_request_target`): 47325511972 (label, created 11:28:16Z) run conclusion cancelled (jobs: `gate-open` cancelled, `gate-run` success, `gate-report` success); 47325533690 (unlabel, 11:28:26Z) failure.
- Every App check on the head (`filter=all`):
  - 145010535050 completed failure `47324027389.1.2026-12-04T11:18:38Z` `gate-check: FAIL` (open, no label).
  - 145015721308 completed success `47325511972.1.2026-12-04T11:28:22Z` `gate-check: PASS` (read before the unlabel at 11:28:23Z).
  - 145015865963 completed failure `47325533690.1.2026-12-04T11:28:54Z` `gate-check: FAIL` (latest; label off).
- No check was left `pending`, so there was nothing to relabel for. `mergeable_state` blocked with the label off.
- Deviation: stopped after 1 try instead of up to 5. The brief says AC25 is the proof when no leftover appears, and AC25 passed live on the real 4ca leftover.
- 11:29:34Z PR #35 closed, not merged.

## AC26: bootstrap after merge (PASS)

- 11:46Z the person ran `bash scripts/bootstrap-check.sh` on the PC at main 0554ada: `bootstrap-check: PASS 36/36 (0 skipped)`, including
  `PASS  required check merge-gate comes from a GitHub App (app id 6043332)` and
  `PASS  GitHub Environment merge-gate exists, deploys only from main`. No FAIL.
