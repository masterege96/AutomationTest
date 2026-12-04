Result: APPROVE

# Review: task 4cb (rename the judge job to `gate-run`; R4 leftover/ignored pending App checks)

- **Reviewer:** code-reviewer, fresh context, round 1.
- **Diff reviewed:** `git diff 2ba244c..5419ec5` (13 files), against `tasks/4cb/TASK_BRIEF.md` (AC1-AC22, all Handoff
  entries including the notes for code-reviewer from devops-cicd and qa-test) and `specs/4cb/threat-model.md`
  (F1-F10, G1-G6, section 6 fixtures 1-35).
- **Not reviewed here:** `specs/4cb/security-gate.md` did not exist on the branch when this review was written (the
  security gate runs in parallel). This APPROVE does not replace it; AC22 still needs `Result: PASS` in its own commit.

## Checks I ran

- Local, one file at a time through `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`:
  `gate-app` 287/287, `gate-spoof` 316/316, `gate-check` 85/85, `verify-fixes` 231/231.
- `bash -n` on `gate-report.sh`, `gate-check.sh`, `bootstrap-check.sh`: clean.
- Scope: every changed path is in the brief's allowed list (`.github/workflows/gate.yml`, the three scripts,
  `tests/integration/**`, `specs/4cb/threat-model.md`, `tasks/**`). `ci.yml`, `drift.yml` unchanged. No dependency
  change (`package.json` / lockfile untouched).
- AC20: `diff /mnt/project-files/4ca/live-checks.md tasks/4ca/live-checks.md` shows exactly two hunks: the AC33 aside
  replaced by the brief's sentence, and the last line corrected to the facts (see finding 1). No other difference.
- AC21: `bash scripts/board.sh` shows 4ca as `DONE (PR #31, 2ba244c; live AC27-AC34 in live-checks.md)`; the 4ca
  brief gains only the State row and the `### orchestrator, 2026-12-04 (closed by 4cb AC21)` entry with every point
  AC21 lists.
- Real-data sanity check of the lookup contract (read-only REST): `GET actions/runs/47185444352` with the AC11b `--jq`
  answers `47185444352 / .github/workflows/gate.yml / pull_request_target / completed / 1` (so the exact `path`
  compare matches GitHub's real format, no `@ref` suffix), and the Head `cf14529`'s App checks list exactly one
  `.pending` key (`47185444352.1.pending`) with its Sibling `47185444352.1.2026-12-03T19:29:26Z` completed. With this
  build, AC25 should give `success` as planned.

## Every PATCH and POST in `gate-report.sh` (AC12, brief's note for code-reviewer)

1. `POST repos/$REPO/check-runs` (section 2): unchanged from 4ca; creates this run's own check `<prefix>pending`.
2. `PATCH repos/$REPO/check-runs/$MY_ID` (section 6): unchanged from 4ca; `MY_ID` is either the open job's check
   verified by app/name/head/own prefix, or the check this run just POSTed. The only place a `success` can be written,
   and only when the judge's PASS of this run attempt survived the order decision.
3. `PATCH repos/$REPO/check-runs/$lid` (section 7, new): `lid` comes only from `LEFTOVERS`, built from listing rows
   with `external_id` exactly `${PREFIX}pending` (full-string compare, F4), numeric id != `MY_ID`, `app.id ==
   GATE_APP_ID`, name `merge-gate`, `head_sha == PR_HEAD_SHA`, at most 5. Body is fixed: `conclusion=failure`,
   `external_id=$PREFIX$KEY_TIME`, title `replaced by check $MY_ID`, summary; no `status`/`name`/`head_sha`/
   `details_url`. Runs after the own PATCH; a failure is a `::warning::` and `RC` is unchanged. It can never be
   `success` and never another run's check (another run's prefix can't equal `${PREFIX}pending`).

No path writes an ignored check: the ignore branch only logs a fixed line and leaves `PENDING` unset.

## Acceptance criteria

| AC | Where | Verdict |
|----|-------|---------|
| AC1 | `gate.yml` job `gate-run` (no `name:`), `needs: [gate-open, gate-run]`, `needs.gate-run.*`; judge job identical to `2ba244c` except the read step (TM1, TM2) | met |
| AC2 | App check name, environment, token action SHA, trigger, workflow permissions, concurrency unchanged (TM2) | met |
| AC3 | no `merge-gate` job id/name in any workflow; `ci.yml`/`drift.yml` byte-identical (TM1, TM3) | met |
| AC4 | `gate-spoof.test.ts` judges this PR's `gate.yml` under both `gate-check.sh` versions; `GATE_4CB` is the real file | met |
| AC5 | existing test changes reviewed below | met |
| AC6 | `bootstrap-check.sh` 15368 fix line; the 6 scenarios compared with `2ba244c`'s script line by line | met |
| AC7 | `gate-check.sh` residuals header (P6b, locks main); `gate.yml` header comment | met |
| AC8/AC9 | own-prefix skip (exact compare), leftover PATCH, 6-field listing for every verdict, warning vs. 4ca failure on listing errors | met |
| AC10/AC11/AC11a-c | candidate regex, `has_sibling`, `lookup_run`, finished rule (incl. G2 status set, G4 lower attempt, `10#` compares) | met |
| AC12 | static TM30 + `expect4cb` on every 4cb fixture; my read of every PATCH/POST above | met |
| AC13/AC13a-d | `actions: read` only on `gate-report`; `RUNS_READ_TOKEN` copied and `unset`, per-call `GH_TOKEN=` prefix; success-only, once per id, max 10, no `--paginate`, stderr dropped, fixed log words | met (note 2) |
| AC14 | threat model present; qa-test's fixture map covers section 6 items 1-35 | met |
| AC15 | R4 wording (a)-(d), cured/residual split; `gate-report.sh` header lists the GET and the leftover PATCH | met |
| AC16/AC17 | `awk` replaces `sed '/^$/q'` in both places; every failure in the read step ends in the existing `::error::`; TM32/TM33 run the step text from `gate.yml` under `bash -e -o pipefail` | met |
| AC18 | new title branch for non-success + no output, Summary line; other titles unchanged | met |
| AC19 | R2 text in `gate-check.sh` header; no code change (test compares non-comment lines with `2ba244c`) | met |
| AC20/AC21 | see "Checks I ran" | met (finding 1, nit) |
| AC22 | security gate and CI pending at the time of writing; label is the person's | open (not this role's) |

## Changed existing tests (AC5; qa-test's note 2)

All changes in `f3d0c76` are forced by the brief or stricter:

- `JUDGE_JOB = "gate-run"`, `needs`/env list (+`RUNS_READ_TOKEN`), `actions: read` in the report permissions: the
  rename and AC13. The permissions regex is exact (two keys), so stricter, not looser.
- 4ca AC7/AC8 "no listing on a failure verdict" became "no `actions/` call": forced by AC9 (the listing now runs on
  every verdict); the replacement still asserts the security-relevant part (no workflow-token lookup on a failure,
  AC13b). Not a weakening of anything the brief keeps.
- Four AC8 title rows: AC18 changes exactly those titles (`cancelled`/`skipped`/`failure` without output);
  `cancelled` with a valid output still expects `gate did not run (judge job: cancelled)`.
- 4ca AC10 "open job id not a number": now asserts the exact PATCH sequence and the leftover body (stricter).
- `gh api` count 5 -> 7, `github.token` count 1 -> 2 with the second pinned to the exact `RUNS_READ_TOKEN` line of
  the report step (stricter than a bare count).
- `gate-spoof`: copies of this `gate.yml` now FAIL through B1 + B4 instead of the reserved job id (it has no
  `merge-gate` job any more); the test adds a copy of the `2ba244c` file to keep the reserved-id FAIL covered, and
  checks that no FAIL line names `gate-run` (F8). Header test: the old P6 sentence must now be absent (AC7).

The test helper `listOf` now fills `name`/`head`/`status` for 4ca rows, which keeps every 4ca order fixture's meaning.

## Findings

1. **`tasks/4ca/live-checks.md:94-95`, nit, orchestrator.** AC20 correction (3) says "the person deletes them (Q4
   says when)"; the file says "(Q4 of tasks/4cb/TASK_BRIEF.md says when)". Same fact with a clearer pointer, and the
   brief asks for a correction "to the facts", not a fixed sentence, so I accept it. Also line 88 is longer than the
   file's other lines after the AC33 replacement (no reflow); cosmetic only.
2. **`scripts/gate-report.sh:285`, nit, devops-cicd (no change needed now).** Once `PENDING=1` is set by one
   candidate, the loop still looks up later candidates (up to the cap of 10). The verdict can't change by then, so
   these are needless workflow-token calls. Within AC13b's limits and harmless; a `PENDING` short-circuit would be a
   small later cleanup.
3. **`scripts/gate-report.sh` own-prefix skip vs. leftover PATCH, info.** The order decision skips an own
   `<prefix>pending` row on `app.id` alone, while the PATCH also needs name and head. This is exactly devops-cicd's
   contract and safe: the listing is already filtered to `check_name=merge-gate` on this head, and a skipped own row
   can only be this run attempt's own check.
4. **qa-test's note 1 (AC13a, `RUNS_TOKEN` copy), info.** Accepted: the value is copied into a shell variable and
   `RUNS_READ_TOKEN` is `unset` before any command runs, so `gh` never sees it in its environment; the per-call
   `GH_TOKEN="$RUNS_TOKEN"` prefix is the only use, never exported or printed (fixture `runsVarInEnv` and static test).
   This is stricter than the brief's literal text.

No blocker, no should-fix.

## Test runs

- `gate-app.test.ts`: 287 passed (287).
- `gate-spoof.test.ts`: 316 passed (316).
- `gate-check.test.ts`: 85 passed (85).
- `verify-fixes.test.ts`: 231 passed (231).
- CI on `5419ec5` (REST `commits/<sha>/check-runs`): `verify` success, `db-check` success, `secrets` success,
  `gate-open` / `gate-report` success. The App `merge-gate` (6043332) is `failure` with `gate-check: FAIL`, as expected
  while `specs/4cb/security-gate.md` and this file were missing; the Actions `merge-gate` check (15368) on that head
  comes from main's `2ba244c` `gate.yml`, which still has the old job id. After merge only `gate-run` should be posted
  by Actions (AC23, live).
