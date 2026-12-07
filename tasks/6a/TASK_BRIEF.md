# Task 6a: framework home and per-customer workspace (phase 6a of the new model)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS |
| Owner role | devops-cicd (scripts, workspace skeleton and its README); qa-test (tests) |
| Branch | `feat/6a-workspace` (slice 6a-1); 6a-2 on its own branch after 6a-1 merges |
| Worktree | none |
| Depends on | PR 50 (plan) merged |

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
  Without both they behave exactly as today, so this repo's own CI is unchanged; one flag without the other is an
  error, never a fall-back to single-repo mode. In workspace mode `verify.sh` runs its checks in the app repo,
  reads the brief and allowed paths from the workspace, and runs the leak check (AC5) on the app branch.
- [ ] AC4: in workspace mode, gate-check binds each gate to the exact code it gated, never by commit time (agents can
  set commit dates):
  - each gate file records the app repo, the PR number and the app head SHA it gated; gate-check FAILs unless they
    match the PR's repo, number and current head read from the GitHub API;
  - the workspace's `app:` line must name the PR's repo, so a PASS in customer A's workspace can't pass customer B's PR;
  - gate files are read from the workspace's `main`, and gate-check itself runs from the framework's `main` only;
  - the workflow checks that guard this repo today (merge-gate spoofing S14-A, B1-B4) apply to the app repo's
    workflows too.
- [ ] AC5: `scripts/leak-check.mjs <app-dir> <base>..<head> [--pr-text <file>]` FAILs when anything about to leave the person's side holds:
  - a **framework file**: any path under `roles/`, `rules/`, `.claude-plugin/`, `.claude/`, or `ORCHESTRATOR.md`,
    `AGENTS.md`, `CLAUDE.md`; this repo's exact file paths under `scripts/` and `templates/` (customer apps may have
    their own `scripts/` or `templates/` folders); or a file whose content hash equals a framework file of this repo
    (generic project files such as `.nvmrc`, `tsconfig.json` or `package.json` are not framework files);
  - a **workspace path**: `tasks/`, `specs/`;
  - a **deny or hash value**: the `deny` and `hash` lines of `scripts/template/checks.txt`, `checks.local.txt` and the
    workspace's own deny list.
  It scans every commit in the range (a file added then deleted stays in history), commit messages, author and
  committer names and e-mails, the branch name and the PR title and body (from `--pr-text`), and PASSes on a clean app, including one with its own
  `scripts/seed.ts`. It runs before
  every push and again inside gate-check. The scanners move from `export-template.mjs` into a shared module that both
  use (the export script exits when loaded, so it can't be imported as it is). Known limit, written down in the
  workspace README: a content hash catches exact copies only.
- [ ] AC6: tests with a sample workspace and a sample app repo in temp dirs cover AC2-AC5, including a leak of each
  kind, a gate file for another head SHA, another repo or another workspace, one flag without the other, and
  `verify.sh` in workspace mode.
- [ ] AC7: every new tracked file is listed in `scripts/template/manifest.txt` as pilot-only (not exported), so the
  template export check stays green.

## Slices (one PR each)

- **6a-1:** AC1, AC2, AC5, AC7 and their tests (workspace skeleton, `new-workspace.sh`, `leak-check.mjs`, the shared
  scanner module `scripts/lib/scan.mjs`). Threat model rows W1 (leak-check and new-workspace), W3, W5 for leak-check.
- **6a-2:** AC3, AC4, AC6's cross-repo cases (board, lessons, gate-check, verify in workspace mode). Rows W1 (gate-check,
  verify), W2, W4, W5 for the four scripts.

## Inputs

- `tasks/6/PLAN.md` (phase 6a and the security design notes) and `tasks/decisions/2026-12-07-6-new-model.md`.
- `specs/6/security-gate.md` findings 1, 3, 4 and 9 (gate binding, workspace binding, leak-check range) are AC3-AC5.

## Security rows covered

The threat model for 6a is written by security before the build: gate files in another repo than the code (AC4),
leaks of framework files or customer values into an app repo (AC5), and the new scripts' handling of paths, commit
text and PR title and body from a customer repo as untrusted input, with an abuse test for each.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6a/{security-gate,review,post-deploy}.md` are
always allowed):

```
templates/workspace/**
scripts/new-workspace.sh
scripts/leak-check.mjs
scripts/lib/**                # the shared scanner module (AC5)
scripts/board.sh
scripts/lessons.sh
scripts/gate-check.sh
scripts/verify.sh
scripts/export-template.mjs   # only to use the shared module
scripts/template/manifest.txt
tests/integration/**          # new test files and the tests of the scripts above
```

`scripts/**` and `templates/**` are protected paths: the PR needs the person's `framework-change-approved` label after its last
script push.

**Out of scope:** the GitHub App and onboarding (6b), the runner (6c), moving this repo's own pilot notes anywhere.

## Destructive change?

No. Every script keeps its current behaviour without the new flags. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

## Blocked (fill in only when BLOCKED)
