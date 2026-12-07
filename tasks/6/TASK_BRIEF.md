# Task 6: the new model (plan, decision and the first phase brief)

| Field | Value |
|-------|-------|
| State | IN_REVIEW |
| Owner role | orchestrator (plan, decision record, 6a brief) |
| Branch | `plan/6-new-model-v2` |
| Worktree | none |
| Depends on | 5a (PR 49) merged |

## Why

The person decided the framework must stay out of customer repos (`tasks/decisions/2026-12-07-6-new-model.md`).
This task writes the plan for that (`tasks/6/PLAN.md`, phases 6a-6g) and the first phase brief
(`tasks/6a/TASK_BRIEF.md`). It builds nothing.

## Acceptance criteria

- [ ] AC1: the decision record states only what the person decided; the orchestrator's proposals are listed apart.
- [ ] AC2: the plan maps old steps 5-10 of `tasks/4/PLAN.md` and carries the security design notes of
  `specs/6/security-gate.md`.
- [ ] AC3: the 6a brief passes `board.sh` and its allowed paths parse in `verify.sh`.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files are always allowed):

```
tasks/decisions/2026-12-07-6-new-model.md   # counts as code for gate-check (S5)
```

## Destructive change?

No. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-07

- Security gate PASS and review APPROVE at 83fbceb (round 2); later commits touch `tasks/**` only.

## Blocked (fill in only when BLOCKED)
