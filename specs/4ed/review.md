Result: APPROVE

# Code review: task 4ed (close 4e, old secrets removed, gate.yml Actions policy), round 1

- **Role:** code-reviewer, 2026-12-03, fresh context, judged from the repo and read-only GitHub REST data only
  (GraphQL is blocked here).
- **Branch:** `chore/4ed-close-4e`, base `origin/main` (`c9bdf8f`). Commit reviewed: `14e3cfc`.
- **Inputs read:** `roles/code-reviewer.md`, `ORCHESTRATOR.md` sections 3 and 8, `tasks/4ed/TASK_BRIEF.md`,
  `tasks/4e/TASK_BRIEF.md` (H, "After merge" step 6, orchestrator and git-release handoff notes), `tasks/4d/lessons.md`
  L4d.1, `tasks/lessons.md` L11-L13, `tasks/decisions/*` (format), `scripts/bootstrap-check.sh` (S19),
  `tests/integration/verify-fixes.test.ts` (S19 fixtures), `specs/4ec/review.md` (format), `git diff origin/main...HEAD`.
  GitHub (REST only): `actions/runs/{47071633644,47072436098,47077127430,47078477860}` and their `/jobs`, the job log
  of 47078477860, `pulls/25`, `pulls/24`, `pulls/23`, `commits/c9bdf8f/check-runs`, `commits/5266897/check-runs`,
  `actions/workflows/gate.yml/runs`. Secret names, environment settings and Actions policies are not readable through
  this proxy (HTTP 403), so those claims are judged on attribution only. The project thread can't be read here; the
  person's words are judged for consistency only. Leak searches on the log were run as counts only.

## What was checked

| Check | Result | Evidence |
|-------|--------|----------|
| Scope | OK | Diff: `PROJECT_CONTEXT.md`, `specs/4e/post-deploy.md` (both allowed) and `tasks/**` only. Docs only; no code, workflow, script or test. |
| AC1: AC32 PASS on its log, result DONE | OK | `pulls/25`: `merged_at` 2026-12-03T09:40:24Z, `merge_commit_sha` `c9bdf8f9…` = `origin/main`. `commits/c9bdf8f/check-runs`: "Supabase Preview" (app `supabase`) success, completed 09:41:08Z; "drift" success 09:41:18Z-09:42:52Z. Run 47078477860: `drift`, `check_run`, `main`, `c9bdf8f`, created 09:41:13Z (5 s after the Preview), success, 1 job. Log has each of `URL check: session pooler URL for drift_reader (format OK)`, `diff: 0 non-comment lines, sha256 e3b0c44298fc`, `No drift.` once; counts of `SUPABASE_ACCESS_TOKEN`, `pooler.supabase`, `drift_reader.<20 letters>`, `postgres://` are all 0. Matches `post-deploy.md:48`. Result line `:64` says DONE. |
| AC2: closing decision | OK | `tasks/decisions/2026-12-03-4e-old-supabase-secrets-removed.md:12` is exactly `Closes decision: 2026-11-25-4d-supabase-secrets-accepted-until-step4.md`, no CR, on its own line; `s19_risk_open` (`bootstrap-check.sh:33-40`) greps every file in `tasks/decisions/` with `grep -qxF` on `"Closes decision: ${S19_DECISION##*/}"`, so it matches and S19 returns to FAIL (decision item 3 is accurate). The S19 tests copy only the 4d decision into their fixture (`verify-fixes.test.ts:1398-1406`), so they don't depend on the real directory. Who did what is clear: the person deleted the secrets and revoked the token; agents saw only names, read back on the person's PC. The token revocation and the branch policy are attributed to the person (item 2 cites the 2026-11-27 check, as `post-deploy.md:33-36` does). See nit N2. |
| AC3: gate policy decision | OK | Records the person's card choice, quoting the card title and option text as the card's text (not as the person's own words), plus the typed "done"; scope (gate.yml only, `pull_request_target` only, enforcement Active); why (runs 47071633644 and 47072436098: `gate`, `pull_request_target`, head `a5ff9ed` = PR #25 head, `startup_failure`, 0 jobs, 08:59:40Z and 09:04:35Z); and the redesign as later work (item 4, L4ed.1). Consistent: card tap 09:30:08, "done" 09:32:51, next gate run 47077127430 created 09:33:02Z, success, 1 job. |
| AC4: lessons | OK | `bash scripts/lessons.sh`: 6 open (L11, L24, L4c.1, L4d.3, L4e.3, L4ed.1); L12, L13, L4d.1 gone. L4e.4's status starts with `fixed` and it has `Closes: L12, L13, L4d.1` (ORCHESTRATOR 8). L11 stays open for its other items, as the 4e brief's orchestrator note asks. |
| AC5: PROJECT_CONTEXT.md | OK | Only the env table: three old drift rows removed, one `SUPABASE_DRIFT_DB_URL` row added (the text the 4e git-release note gives). No other line changed. See nit N3 on the OK's source. |
| AC6: board | OK | `bash scripts/board.sh`: 4e, 4ea, 4ec `DONE`; 4ed `IN_REVIEW`. |
| AC7: no secret values | OK | Diff search for 20-letter refs, URLs, pooler hosts, `sbp_`, `eyJ`, `ghp_`: the only hit is the unchanged AC31 row naming `pooler.supabase` as a search term. Security gate, CI: pending (no PR yet; `commits/14e3cfc/check-runs` has only a skipped Preview). |
| DONE for 4e (ORCHESTRATOR 3) | OK | No migration; drift check green after deploy (AC32), manual (AC31) and nightly (AC33); the feature is the drift check itself, proven live. Step 6 done. L4e.3 stays open, which doesn't block DONE. |
| DONE for 4ec | OK | Docs-only record task, merged as `c9bdf8f` (PR #25), same as 2d/2e/3c which are `DONE` after merge. |
| DONE for 4ea | OK, but the record is wrong | See S1. |
| Closing L4d.1 | Justified | Its two findings: repository secrets (gone, names read back with `gh` on the person's PC; the remaining drift secret is an environment secret) and `production` deploying from any branch (main-only, the person's 2026-11-27 check, already accepted in the 4e gate G2 and the 4ec review). Its "add the three as environment secrets" step is superseded by `SUPABASE_DRIFT_DB_URL`; rotating the old DB password is the person's call, as L4e.4 says. See nit N1 for the confirmation step L4d.1 names. |

## Findings

- **S1, tasks/4ea/TASK_BRIEF.md:237, should-fix, owner: orchestrator.** The DONE note says 4ea has "no live check of its
  own", which reads as DONE without production proof (ORCHESTRATOR 3: `DONE` = "Proven in production"). The proof
  exists: after `fd13c77` merged (PR #24, 2026-11-27T12:36:47Z), `merge-gate` run 46006097124 on PR #23's head `5266897`
  (whose `drift.yml` has `issues: write`) succeeded at 13:19:19Z, i.e. the B2 exception let drift.yml through in the
  real gate; PR #23 then merged. Replace "no live check of its own (...)" in this new (same-PR, not yet merged) entry
  with that evidence, keeping the remark that the issue-opening path itself only runs on real drift.

- **N1, tasks/4e/lessons.md:63-65, nit, owner: orchestrator.** L4d.1's fix ends "Re-run bootstrap-check (full) to
  confirm." Now that the S19 decision is closed, a non-main policy or a leftover secret makes bootstrap-check FAIL, and
  the branch policy rests on a week-old report. If the person's PC is used again, run `bash scripts/bootstrap-check.sh`
  (full, read-only) there and append the S19 lines to the 4ed handoff. Not blocking: the attribution is honest.
- **N2, tasks/decisions/2026-12-03-4e-old-supabase-secrets-removed.md:16-17, nit, owner: orchestrator.** Item 1 states
  the token "is revoked" as plain fact; only the "Who" line shows it rests on the person's word. Add "(the person's
  report; agents can't see Supabase tokens)" so item 1 can't be read as agent-verified. Also, the read-back (about
  09:59) precedes the person's "deleted" (10:00:22); fine, since the secrets were deleted first, but saying "after the
  person deleted the secrets" would avoid the apparent time inversion.
- **N3, specs/4e/post-deploy.md:59, nit, owner: orchestrator.** "the person's OK, 2026-12-03 10:00 UTC" doesn't say which
  message gave the OK for the env table change (the 4e git-release note requires it). If it is the "deleted" message,
  say so; if it was a separate message or card, give its time and words.

One should-fix, so CHANGES_REQUESTED. Every checked fact (merge time and commit of PR #25, Preview and drift times on
`c9bdf8f`, all four run ids with event, head, conclusion, job count and times, the three log lines) matches the record.

## Round 2

- **Role:** code-reviewer, 2026-12-03. Commit reviewed: `4d3dff6` (judged as `git diff e33481a HEAD`: 4 files, 16+/4-,
  docs only: `specs/4e/post-deploy.md`, `tasks/4ea/TASK_BRIEF.md`, `tasks/4ed/TASK_BRIEF.md`, the 4e decision).
- **GitHub (REST only):** `actions/runs/46006097124` and its `/jobs`, `pulls/24`, `pulls/23`,
  `contents/.github/workflows/drift.yml?ref=5266897`.

| Round-1 item | Status | Evidence |
|--------------|--------|----------|
| S1 4ea DONE note lacked live proof | Fixed | `tasks/4ea/TASK_BRIEF.md:237` now cites run 46006097124. REST: workflow `gate` (`.github/workflows/gate.yml`), `pull_request_target`, branch `ci/4e-drift-readonly`, head `5266897…` (= `pulls/23` head), created 2026-11-27T13:19:19Z, success; one job `merge-gate`, success, completed 13:19:35Z. `pulls/24`: `merged_at` 2026-11-27T12:36:47Z, `merge_commit_sha` `fd13c77…`, so the run is after the merge. `drift.yml` at `5266897` has `issues: write` (line 37). PR #23 merged 13:43:06Z. The remark that the issue path runs only on real drift is kept. See nit R2-N1. |
| N1 bootstrap-check (full) not re-run | Recorded | `tasks/4ed/TASK_BRIEF.md` handoff quotes a full run on the person's PC: commit `14e3cfc`, date, the three S19 lines and the summary `bootstrap-check: PASS 33/33 (0 skipped)`, exit 0. The quoted check names match `scripts/bootstrap-check.sh:102-104` verbatim, and the summary format matches `:273` with no accepted-risk note, which is what a closed S19 decision gives. `scripts/` is unchanged from `14e3cfc` to HEAD, so the run applies to HEAD. Not re-runnable here (secrets API 403); judged on the record. |
| N2 revocation as fact; read-back ordering | Fixed | Decision item 1 adds "(the person's report; agents can't see the token list)"; the Source line now says the read-back came after the deletion, with "deleted" (10:00:22) answering the token step. |
| N3 env-table OK not cited | Fixed | `specs/4e/post-deploy.md:59-60` names the card ("Update the project's environment table to show only the new drift secret?"), the option "Yes, update it" and the time 10:00:54 UTC. |

**Re-run checks:** `bash scripts/lessons.sh`: 6 open (L11, L24, L4c.1, L4d.3, L4e.3, L4ed.1), unchanged.
`bash scripts/board.sh`: 4e, 4ea, 4ec `DONE`; 4ed `IN_REVIEW`. Diff search for `sbp_`, `eyJ`, `ghp_`, `postgres://`
and 20-letter refs: no hits. Scope still docs only.

**New finding**

- **R2-N1, tasks/4ea/TASK_BRIEF.md:237, nit, owner: orchestrator.** "succeeded at 2026-11-27 13:19:19 UTC" is the run's
  start time; the `merge-gate` job completed at 13:19:35Z. Optional: say "started 13:19:19, succeeded 13:19:35". The
  ordering argument (after the 12:36:47 merge) holds either way. Also, the run is the `gate` workflow's `merge-gate` job;
  "merge-gate run" is understandable.

All round-1 items are fixed or properly recorded; the one new item is a nit. APPROVE for `4d3dff6`.
