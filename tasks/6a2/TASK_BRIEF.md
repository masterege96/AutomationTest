# Task 6a2: workspace mode for board, lessons, gate-check and verify (slice 6a-2 of task 6a)

| Field | Value |
|-------|-------|
| State | IN_REVIEW (gates PASS and APPROVE at 709bdef) |
| Owner role | devops-cicd (scripts); qa-test (tests) |
| Branch | `feat/6a2-cross-repo` (PR 52) |
| Worktree | `/home/claude/wt-6a2` (agent machine) |
| Depends on | 6a-1 merged (PR 51, db2ec00) |

## Goal and acceptance criteria

`tasks/6a/TASK_BRIEF.md` is the source of truth: this slice is its AC3, AC4 and AC6's cross-repo cases, plus the
6a-1 follow-ups listed in that brief's orchestrator handoff. The threat model is `specs/6a/threat-model.md`
(rows W1.3, W1.7, W1.9 for gate-check and verify, W2.*, W4.*, W5). This brief exists because CI takes the task id
from the branch name (`6a2`); the gate files for this slice are `specs/6a2/security-gate.md` and
`specs/6a2/review.md`. Handoffs go in `tasks/6a/TASK_BRIEF.md`.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6a2/{security-gate,review,post-deploy}.md` are
always allowed):

```
specs/6a/threat-model.md      # owned by security
templates/workspace/**
scripts/new-workspace.sh
scripts/leak-check.mjs
scripts/lib/**
scripts/board.sh
scripts/lessons.sh
scripts/gate-check.sh
scripts/verify.sh
scripts/template/manifest.txt
tests/integration/**
```

`scripts/**` and `templates/**` are protected: the PR needs the person's `framework-change-approved` label after
its last script push.

## Destructive change?

No. The new behaviour only runs with `--workspace` and `--app`. Rollback: revert the PR.
