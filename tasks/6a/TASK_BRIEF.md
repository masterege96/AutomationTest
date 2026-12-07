# Task 6a: framework home and per-customer workspace (phase 6a of the new model)

| Field | Value |
|-------|-------|
| State | PLANNED |
| Owner role | devops-cicd (scripts); qa-test (tests); product-spec (workspace layout) |
| Branch | — |
| Worktree | none |
| Depends on | PR 49 (5a) merged |

## Why

Today the agents write their notes (`tasks/**`, `specs/**`, decisions, lessons) into the same repo as the code, and
every framework script assumes that. In the new model (`tasks/decisions/2026-12-07-6-new-model.md`) the notes live in
a private workspace repo per customer and the customer's app repo holds only app code. This phase makes the framework
work across the two, and adds the check that keeps them apart.

## Acceptance criteria

- [ ] AC1: a workspace layout, written down in `templates/workspace/README.md` with a skeleton next to it: where
  briefs, specs, gate results, decisions, lessons and the project context live, and how a workspace names its app
  repo (one line, `app: <owner>/<repo>`).
- [ ] AC2: `scripts/new-workspace.sh <customer> <app-repo>` creates a local workspace from the skeleton (git init,
  first commit). It creates nothing on GitHub; the person makes the private repo.
- [ ] AC3: `board.sh`, `lessons.sh`, `gate-check.sh` and `verify.sh` take `--workspace <dir>` and `--app <dir>`.
  Without them they behave exactly as today, so this repo's own CI is unchanged.
- [ ] AC4: in workspace mode, gate-check reads the gate files from the workspace and the last code change from the app
  repo's branch; gate files must be newer than the app branch's last commit.
- [ ] AC5: `scripts/leak-check.sh <app-dir>` FAILs when the app tree holds any framework file (by path and by content
  hash against this repo's framework files), any workspace path (`tasks/`, `specs/`, roles, rules, skills), or a
  value from `scripts/template/checks.txt` / `checks.local.txt`; PASSes on a clean app. It reuses the export-template
  scanners rather than copying them.
- [ ] AC6: tests with a sample workspace and a sample app repo in temp dirs cover AC2-AC5, including a leak of each
  kind.

## Scope

**Allowed paths** (`tasks/**` and `specs/6a/**` always allowed):

```
templates/workspace/**
scripts/new-workspace.sh
scripts/leak-check.sh
scripts/board.sh
scripts/lessons.sh
scripts/gate-check.sh
scripts/verify.sh
scripts/export-template.mjs   (only to share its scanners)
tests/integration/**          (new test files and the tests of the scripts above)
```

**Out of scope:** the GitHub App and onboarding (6b), the runner (6c), moving this repo's own pilot notes anywhere.

## Destructive change?

No. Every script keeps its current behaviour without the new flags. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

## Blocked (fill in only when BLOCKED)
