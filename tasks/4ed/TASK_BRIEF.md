# Task 4ed: close 4e (AC32, old secrets removed) and record the gate.yml Actions policy

| Field | Value |
|-------|-------|
| State | DONE (PR #26, `5e60e33`) |
| Owner role | git-release |
| Branch | `chore/4ed-close-4e` |
| Worktree | none (cloud checkout) |
| Depends on | 4ec (PR #25, merged `c9bdf8f`) |

## Request

Orchestrator, 2026-12-03, after PR #25 merged: AC32 went green (run 47078477860), the person deleted the old
repository secrets and revoked the access token (4e brief step 6), and earlier today the person added a repository
Actions policy so `merge-gate` can start again. Record all of it, close the 4d accepted-risk decision, close L12, L13,
L4d.1 and S26/S27, update the `PROJECT_CONTEXT.md` env table (the person's OK), and move 4e, 4ea and 4ec to `DONE`.

## Goal

The repo shows truthfully that the drift check runs only as `drift_reader`, that no old production credential is
left, and why `merge-gate` depends on a repository Actions policy.

## Acceptance criteria

- [ ] AC1: `specs/4e/post-deploy.md` shows AC32 PASS with run 47078477860 judged on its log, and the result DONE.
- [ ] AC2: `tasks/decisions/2026-12-03-4e-old-supabase-secrets-removed.md` has the exact line
  `Closes decision: 2026-11-25-4d-supabase-secrets-accepted-until-step4.md`, states who did what, and claims nothing
  agents couldn't see as agent-verified.
- [ ] AC3: `tasks/decisions/2026-12-03-4ed-gate-pull-request-target-policy.md` records the person's choice, the
  policy's scope (gate.yml only, `pull_request_target` only), why it was needed, and that a gate redesign is later work.
- [ ] AC4: `bash scripts/lessons.sh` no longer lists L12, L13, L4d.1; it lists L4ed.1 as open.
- [ ] AC5: `PROJECT_CONTEXT.md` env table lists `SUPABASE_DRIFT_DB_URL` and none of the three deleted secrets;
  nothing else in it changes.
- [ ] AC6: 4e, 4ea and 4ec are `DONE` (`bash scripts/board.sh`).
- [ ] AC7: no secret, URL, project ref or token value in any changed file; security gate PASS; review APPROVE; CI green.

## Security rows that apply

- Row 13: no secret or key value in any file.

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
specs/4e/post-deploy.md
PROJECT_CONTEXT.md
```

## Inputs

- `tasks/4e/TASK_BRIEF.md` (H, step 6, handoff notes), `tasks/decisions/2026-11-25-4d-supabase-secrets-accepted-until-step4.md`,
  `scripts/bootstrap-check.sh` (S19 close line), `tasks/4d/lessons.md` L4d.1, runs 47071633644, 47072436098,
  47077127430, 47078477860.

## Destructive change?

- [x] No (documentation only; the person's deletions were done by the person in GitHub and Supabase)
- [ ] Yes

---

## Handoff (each role appends; never delete earlier entries)

### git-release (orchestrator), 2026-12-03

- **Changed:** the two decision files, `specs/4e/post-deploy.md`, `PROJECT_CONTEXT.md`, `tasks/4e/lessons.md` (L4e.4),
  `tasks/4ed/lessons.md` (L4ed.1), State rows of 4e, 4ea, 4ec, this brief.
- **Verified (read-only):** run 47078477860 log (three green lines) on `c9bdf8f`; gate runs 47071633644 and
  47072436098 `startup_failure` with 0 jobs, 47077127430 success; secret names and the Actions policy read back with
  `gh` on the person's signed-in PC (names and settings only, no values). `lessons.sh`: 6 open, L12/L13/L4d.1 gone.
- **verify.sh:** not run locally (documentation only; the full suite runs on GitHub CI).

- **Gate round 1:** security PASS (468b0b8; F1-F4 informational), review CHANGES_REQUESTED (e33481a): S1, the 4ea DONE
  note claimed no live check though merge-gate run 46006097124 proves B2 live; N2 revocation stated as fact; N3
  env-table OK not cited; N1 bootstrap-check (full) not re-run. Fixed in the next commit (4ea note with the run, the
  decision marks the revocation as the person's report and orders the read-back after deletion, post-deploy cites the
  card answer).
- **bootstrap-check (full), N1 / L4d.1:** run with `gh` on the person's PC on this branch at `14e3cfc`, 2026-12-03:
  `PASS  GitHub Environment production exists`, `PASS  production deploys only from main (deployment branch policy)`,
  `PASS  no repository-level SUPABASE_* secrets`, `bootstrap-check: PASS 33/33 (0 skipped)`, exit 0.

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
