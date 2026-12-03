# Task 4fa: 4f live check record (AC29-AC31) and stale task states

| Field | Value |
|-------|-------|
| State | DONE (PR #28, `1ad8e0a`) |
| Owner role | git-release |
| Branch | `chore/4fa-close-4f` |
| Worktree | none (cloud checkout) |
| Depends on | 4f (PR #27, merged `2fe2656`) |

## Request

Orchestrator, 2026-12-03, after PR #27 merged and the person ran the first check-mode run of `scripts/prod-auth.mjs`
against production (11:53:08 UTC): record the result block in a decision file (4f AC29-AC31), close L24, move 4f to
`DONE`, and fix State rows on main that still say `IN_REVIEW` for tasks that merged long ago.

## Goal

The repo shows truthfully that production's 16 managed auth settings match `supabase/production/auth.json`, that the
token used for the check is revoked, and which tasks are really finished.

## Acceptance criteria

- [ ] AC1: `tasks/decisions/2026-12-03-4f-prod-auth-first-check.md` holds the person's result block word for word,
  states who ran it and when, and that the block's two sha256 prefixes match `auth.json` and `prod-auth.mjs` at
  `2fe2656`.
- [ ] AC2: the decision says the token was revoked only as the person's report (agents can't see the token list).
- [ ] AC3: 4f is `DONE` with AC29-AC31 ticked and AC32 still open (no apply has been due); `tasks/4f/lessons.md` has
  `Closes: L24`; L24's open question about docs-only post-deploy records is carried into an open lesson.
- [ ] AC4: 4a, 4b, 4d, 4h, 4ed are `DONE` with their merge commits; 4c is `VERIFYING`, because its live AC29-AC31 are
  not recorded in its brief (`bash scripts/board.sh`).
- [ ] AC5: no token, project ref, host or URL value in any changed file; security gate PASS; review APPROVE; CI green.

## Security rows that apply

- Row 13: no secret or key value in any file.

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
tasks/decisions/2026-12-03-4f-prod-auth-first-check.md
specs/4fa/security-gate.md
specs/4fa/review.md
```

## Inputs

- The person's result block in the project thread (2026-12-03 11:53:26 UTC), `tasks/4f/TASK_BRIEF.md` (H, "After
  merge"), `tasks/lessons.md` L24, PR merge commits #16-#26.

## Destructive change?

- [x] No (documentation only; the check run changed nothing in production)
- [ ] Yes

---

## Handoff (each role appends; never delete earlier entries)

### git-release (orchestrator), 2026-12-03

- **Changed:** `tasks/decisions/2026-12-03-4f-prod-auth-first-check.md` (new), `tasks/4f/TASK_BRIEF.md` (State,
  AC29-AC31 ticked), `tasks/4f/lessons.md` (L4f.2 `Closes: L24`, L4f.3), State rows of 4a, 4b, 4c, 4d, 4h, 4ed, this
  brief.
- **Verified:** `sha256sum` of `supabase/production/auth.json` and `scripts/prod-auth.mjs` at `2fe2656` start with the
  block's `440448351866` and `78dc7ddf071e`. The block holds no token, ref, host or URL. Remote Control on the person's
  PC was stopped before the token was made (C3).
- **Token revoked (AC31):** the person wrote "revoked" in the project thread at 12:04:13 UTC (their report).
- **4c:** left at `VERIFYING`. Its after-merge AC29-AC31 (throwaway PRs) are not recorded in its brief.
- **`bash scripts/board.sh` / `lessons.sh`:** as in AC4; 7 open lessons, L24 gone, L4f.3 open.
- **verify.sh:** not run locally (documentation only; the full suite runs on GitHub CI).
- **Review round 1:** CHANGES_REQUESTED (`bfa8f96`): the Allowed paths section had no fenced block, so verify.sh
  fails before checking files. Fixed by listing the decision file and the two gate files.

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
