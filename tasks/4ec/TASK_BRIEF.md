# Task 4ec: task 4e post-deploy record (drift_reader live checks AC31-AC33)

| Field | Value |
|-------|-------|
| State | DONE |
| Owner role | git-release |
| Branch | `chore/4ec-post-deploy` |
| Worktree | none (cloud checkout) |
| Depends on | 4e (PR #23, merged `f8aada3`) |

## Request

Orchestrator, 2026-12-03, after the person finished the 4e "After merge" steps 1-3 and the first manual drift run
went green: write `specs/4e/post-deploy.md` with the run ids of AC31-AC33 (4e brief, git-release handoff note), move
4e to `VERIFYING`, and record how the password was set given `log_statement = ddl`.

## Goal

The repo shows the drift check's production state truthfully: what is proven live, what is still open, and what the
person still has to do.

## Acceptance criteria

- [ ] AC1: `specs/4e/post-deploy.md` has the merge commit, the person's steps 1-3 with their outcome (including the
  password route used because `log_statement` is `ddl`), and AC31-AC33 each judged on the run log's content, with run
  ids; AC32 is shown as open, not as passed.
- [ ] AC2: 4e is `VERIFYING` in its brief; nothing claims AC32 or the old-secret cleanup is done.
- [ ] AC3: no secret, password, verifier, connection URL, pooler host or project ref value in any changed file.
- [ ] AC4: security gate PASS; review APPROVE; CI green.

## Security rows that apply

- Row 13: no secret or key value in any file.

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
specs/4e/post-deploy.md
```

## Inputs

- `tasks/4e/TASK_BRIEF.md` (H, "After merge", handoff notes), `tasks/decisions/2026-11-27-4e-drift-reader-created-by-hand-once.md`,
  drift runs 46009599264, 46012129129, 46019061273, 46019722169, 46141233092 and later scheduled runs.

## Destructive change?

- [x] No (documentation only)
- [ ] Yes

---

## Handoff (each role appends; never delete earlier entries)

### git-release (orchestrator), 2026-12-03

- **Changed:** `specs/4e/post-deploy.md` (new), `tasks/4e/TASK_BRIEF.md` (state, AC31/AC33 ticked, handoff), this brief.
- **Verified (read-only, GitHub API):** PR #23 merged 2026-11-27 13:43:06 UTC as `f8aada3`; Supabase Preview success
  13:43:39 UTC; run logs of 46019722169 (AC31) and 46141233092 (AC33) show the three green lines; the AC31 log has 0
  matches for `SUPABASE_ACCESS_TOKEN`, `pooler.supabase` and a `drift_reader.<20 letters>` user.
- **verify.sh:** not run locally (documentation only; the person's rule: the full suite runs on GitHub CI). CI's
  `verify` job runs it on this PR.

- **Gate round 1:** security PASS (3dfff06; I1-I3 informational), review CHANGES_REQUESTED (f71c27e): the password
  route was described as "allowed" though it was an equivalent of `psql \password`, not that command, and Q2 item 1's
  `log_statement` value was never recorded in a decision file. Fixed in 622e227 (wording, who wrote/tested the script,
  AC32 skipped-run evidence 47070208950, L4e.3 note for the script) and the new decision
  `tasks/decisions/2026-12-03-4e-drift-password-client-side-hash.md` (the person's card answer, 08:57 UTC).

### orchestrator, 2026-12-03

- DONE: merged as `c9bdf8f` (PR #25). Recorded by task 4ed.

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
