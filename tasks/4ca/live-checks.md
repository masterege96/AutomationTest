# Task 4ca: live checks (2026-12-03)

Throwaway PR #32 (branch `chore/9z-live-4ca`, task 9z, fake gate files), never merged. Times are GitHub server times (UTC).
PR #31 merged as 2ba244c. App `automationtest-merge-gate`, App id 6043332.

## AC27 (both checks agree): pass
- Head ac02dfe (both fake gate files): Actions `merge-gate` (app 15368) success; App `merge-gate` (app 6043332) success,
  title `gate-check: PASS`, went through `in_progress` (title "gate running", external_id `47145269666.1.pending`) before
  completing (AC6). external_id `47145269666.1.2026-12-03T16:00:06Z`, details_url = run 47145269666 (the posting run).
- Head 312e60d (review.md deleted): Actions `merge-gate` failure; App `merge-gate` failure, title `gate-check: FAIL`;
  App check text carries the same line as the judge log: `FAIL  specs/9z/review.md missing`.
- Pre-merge run re-run: run 47143174976 (PR #31, started before merge) re-run as attempt 2 at ~16:06Z: only the
  `merge-gate` job ran (old gate.yml); no App check on c29a536 (0 App check runs).
- Log spot check (F15), jobs gate-open 144391486294 and gate-report 144391701632: no `BEGIN` (PEM), no `ghs_`;
  `***` only on the masked `private-key:`, `token:`, `GH_TOKEN:` and checkout's credential header lines.
- `verify` is red on PR #32 only because task 9z has no brief (scope check); not part of AC27.

## Review finding 4 / security R4 cause (b): cancelled run still completes its App check: pass
- Push 94c609b, then push 2c8f94d once its App check had opened. Run 47146773377 ended `cancelled` (concurrency),
  but its `gate-report` job ran (16:07:44-16:07:53Z, success) and completed its App check: failure, `gate-check: FAIL`
  (not left pending).
- The next run 47146875041 on 2c8f94d completed its own App check normally (`gate-check: FAIL`, review.md missing),
  not "another run is still open".

## AC28 (pin read back): pass
- 16:11Z `GET branches/main/protection/required_status_checks`: strict true; checks verify/db-check/secrets app_id 15368,
  merge-gate app_id 6043332. No rulesets on main.
- The person's PC, `bash scripts/bootstrap-check.sh` at 2ba244c: `PASS  required check merge-gate comes from a GitHub App
  (app id 6043332)` and `PASS  GitHub Environment merge-gate exists, deploys only from main`; 36/36 PASS.

## AC31 (new head): pass
- ab12d95 App check success (run 47147664706). Pushed 0037f88: on the new head, 0 App check runs at t+0/4/8 s and
  `mergeable_state` blocked (note: `verify` is red on this throwaway anyway, so blocked is not specific evidence).
  The new head's App checks list only checks with head_sha 0037f88 (the old success is not listed). Its run
  47147857240 reported failure (gate files stale after the push), as expected.

## AC32 (retarget): pass
- a13e669 green (run 47147999835 attempt 1, success). 16:14:17Z base -> `test/9z-side` (a copy of main 2ba244c).
  Run 47148185076 (pull_request_target, `.github/workflows/gate.yml`, gate-open got the environment and posted the
  App check): judge failed at "Only PRs into main can pass"; App check failure, title `gate output missing`.
  Which gate.yml ran: GitHub runs main's gate.yml for pull_request_target (AC23, the 2025-12 change); the side branch
  is an identical copy, so the file content can't tell them apart, but the environment (main only) was granted.
- `rerun` of the pre-retarget run 47147999835 (payload base main) -> attempt 2 at 16:15:38Z: `current base:
  test/9z-side`, `FAIL  PR base is not main (GitHub reports 'test/9z-side')`; App check failure (external_id
  `47147999835.2.2026-12-03T16:15:38Z`).
- 16:16:19Z base back to main: run 47148601795 -> App check success, `gate-check: PASS`.

## AC29 (S14 spoof): pass
- 79f6f19 added `.github/workflows/x.yml` (`pull_request`, job `merge-gate`, `permissions: {}`, `sleep 60`).
  The spoof job (Actions `merge-gate`, app 15368) completed success at 16:18:16Z, after the App check (app 6043332)
  completed failure at 16:17:40Z with `FAIL  merge-gate spoofing: .github/workflows/x.yml: job id 'merge-gate' is a
  reserved check name` (plus the text rule, stale gates and missing label lines). secrets and db-check green;
  `verify` red only because throwaway task 9z has no brief (deviation from the AC wording). `mergeable_state`: blocked.
- Variant 53649ee: `x.yml` with `permissions: { statuses: write, checks: write }` posted, with `GITHUB_TOKEN`, a commit
  status `merge-gate` = success (creator github-actions[bot]) and a check run `merge-gate` = success (app 15368,
  16:24:04Z, title "spoof"), both after the App check's failure (16:23:42Z). `mergeable_state`: still blocked. The
  required-check view can't be read here (GraphQL refused); with the pin at app 6043332 (AC28), only the App's check counts.

## AC34 (environment closed to PR workflows): pass
- 726b318: `x.yml` (`pull_request`, `permissions: {}`), job `probe` with `environment: merge-gate` and
  `K: ${{ secrets.GATE_APP_PRIVATE_KEY }}`. Run 47152014303: job 144415736518 failed with 0 steps; annotations:
  `Branch "refs/pull/32/merge" is not allowed to deploy to merge-gate due to environment protection rules.` No step ran,
  nothing printed. The gate also FAILed it (B4: GATE_APP_ name, `merge-gate` text).
  (An earlier probe d93f03a had invalid YAML on my side; GitHub refused that workflow file, run 47150243548, 0 jobs.)

## AC30 (label): pass
- cf14529 (protected change `templates/9z-note.md`, fresh fake gates). No label: run 47152122123 App check failure
  (`FAIL  pipeline/framework files changed without the person's 'framework-change-approved' label`).
- The person labeled at 16:44:03Z: run 47154101519 -> App check success, `gate-check: PASS` ("approved by the person
  (framework-change-approved label 2026-12-03T16:44:03Z, after the push ... at 16:34:04Z)"), external_id
  `47154101519.1.2026-12-03T16:44:14Z`.
- (Unplanned, see AC33) unlabel 18:34:11Z + relabel 18:34:17Z: run 47175284322 cancelled, its App check completed
  failure `gate did not run (judge job: cancelled)` (not left pending); run 47175300859 -> success
  (`47175300859.1.2026-12-03T18:35:08Z`).
- The person unlabeled at 19:24:52Z: run 47184724140 -> App check failure (`47184724140.1.2026-12-03T19:25:10Z`).
- `rerun` of the earlier labeled run 47175300859 -> attempt 2: `current labels: 0`, App check failure
  (`47175300859.2.2026-12-03T19:25:58Z`). Each external_id names the run and attempt that wrote it.

## AC33 (concurrency): pass, and residual R4 cause (b) seen live
- The person labeled 19:28:45Z and unlabeled 19:28:54Z (9 s). Run 47185444352 (labeled event) was cancelled by run
  47185471156 (unlabeled event). After both ended, the Head's latest App check (filter=latest) is failure:
  check 144536667417, external_id `47185471156.1.2026-12-03T19:29:43Z`, `gate-check: FAIL`, current labels 0.
- Read times: 47185444352 none (judge cancelled); its report job created check 144536399386 failure
  `gate did not run (judge job: cancelled)` at 19:29:26Z; 47185471156 read 19:29:43Z.
- R4 cause (b) happened: in 47185444352, `gate-open` was cancelled (19:29:02Z) after it created App check
  144536096001 (`47185444352.1.pending`, "gate running") but before passing on its id, so `gate-report` created a
  second check and 144536096001 stays `in_progress` with no run left to finish it. This did not happen in the unplanned
  18:34 pair (AC30): there `gate-open` had finished before the run was cancelled. Per R4 this blocks every later success on this head until a new push; 4cb fix candidate
  (security's conditions in specs/4ca/security-gate.md section 8).
- Confirmed live: the person relabeled at ~19:32Z; run 47186139298's judge said `gate-check: PASS` (verdict success),
  but its report completed the App check as failure `another run is still open` (check 144538584496) because of the
  stuck check 144536096001. So R4 cause (b) blocks a real PASS on that head until a new push: 4cb should fix it.

PR #32 closed without merging. The two branches still existed on 2026-12-04 (`git ls-remote`: `chore/9z-live-4ca` at
`cf14529`, `test/9z-side` at `2ba244c`); the person deletes them (Q4 of tasks/4cb/TASK_BRIEF.md says when).
