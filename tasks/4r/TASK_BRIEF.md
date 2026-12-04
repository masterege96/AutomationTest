# Task 4r: rules and plan (tests on CI only, local tests through db-lock.sh, 3a and the App check, plan steps 5 and 10)

| Field | Value |
|-------|-------|
| State | DONE (PR #36, df7e6f1) |
| Owner role | orchestrator (drafts the text in `ORCHESTRATOR.md` and `roles/*.md`, the person's files; the person approves the exact text with the `framework-change-approved` label, AGENT_RULES 18a) |
| Branch | `docs/4r-rules-and-plan` |
| Worktree | `../wt-rules` |
| Depends on | 4g (PR #30, `scripts/db-lock.sh`), 4ca (PR #31), 4cb (PR #33, main `0554ada`) |

## Request

1. The person, 2026-11-26 (`tasks/decisions/2026-11-26-4h-full-suite-on-ci-only.md`): "full suite runs on github, pc
   only runs tests a change touches, one test job at a time, and githubs run must pass before any merge". The decision's
   Follow-up, `tasks/4/PLAN.md` "Process change" and `tasks/4g/TASK_BRIEF.md` (Out of scope) leave the wording in
   `ORCHESTRATOR.md` and the role contracts to a later framework PR. This is that PR.
2. `specs/4g/review.md` finding N6: `PROJECT_CONTEXT.md` still lists plain `npm test` / `npm run test:e2e`, which the
   guards in `vitest.config.ts` and `playwright.config.ts` refuse outside `db-lock.sh run`.
3. Q5 of `tasks/4cb/TASK_BRIEF.md`: `ORCHESTRATOR.md` section 3a doesn't say that the required `merge-gate` check is the
   GitHub App's check, and the L11 update planned in 4ca is still open.
4. The person, 2026-12-03: `tasks/4/PLAN.md` step 5 names the second app (an ERP-style dashboard: Dev status,
   Customers, Subscriptions) and step 10 gets its shape (a downloadable desktop app around the Claude Agent SDK). Already
   committed on this branch (`d48fa81`).

## Goal

Every role and the orchestrator read the same test rule: the full suite runs only on GitHub CI, and the PC or agent
machine runs only the touched tests, one job at a time, through `scripts/db-lock.sh`. Section 3a names the App check
as the only `merge-gate` that counts.

## Acceptance criteria

Each one is checked by reading the files on the branch.

- [ ] AC1: `ORCHESTRATOR.md` has a section 3b that says: the full suite runs only on GitHub CI; on the PC or agent
  machine only the tests a change touches run, one test job at a time, each through
  `bash scripts/db-lock.sh run -- <command>`; never `npm audit fix` locally; GitHub's run must pass before any merge.
  It cites the 2026-11-26 decision file.
- [ ] AC2: The command forms in 3b are ones `scripts/db-lock.sh` and the guards accept today:
  `bash scripts/db-lock.sh run -- npx vitest run <files>`, `bash scripts/db-lock.sh run -- npx playwright test <files>`,
  `bash scripts/db-lock.sh run -- npx supabase test db <files>`, `bash scripts/db-lock.sh status`,
  `bash scripts/db-lock.sh restart-stack`.
- [ ] AC3: The `IN_REVIEW` row of section 3 asks for the touched tests locally and CI green on the draft PR, not a
  local `verify.sh` run.
- [ ] AC4: Each role that runs tests (qa-test, devops-cicd, backend-dev, frontend-dev, db-builder, code-reviewer,
  security) has a rule that points to section 3b, gives its `db-lock.sh run` command, and forbids a local
  `scripts/verify.sh` and `npm audit fix`. Where its "Done when" asked for `verify.sh`, it now asks for CI's run.
  Exception: qa-test keeps its "Done when" text (pinned by `tests/integration/verify-fixes.test.ts` AC24); its new
  rule says the bullets mean CI's run.
- [ ] AC5: `PROJECT_CONTEXT.md` "Commands" lists the tests in the `db-lock.sh run` form (no plain `npm test` or
  `npm run test:e2e`) and says the full suite is CI's (N6).
- [ ] AC6: Section 3a says: the required `merge-gate` check is the check of the GitHub App `automationtest-merge-gate`
  (app id 6043332, pinned in branch protection), posted by `.github/workflows/gate.yml` from `main`; the judge job is
  `gate-run` since 4cb; a check named `merge-gate` from any other source (for example GitHub Actions, app 15368) does
  not count. It points to R1-R6 in the `scripts/gate-check.sh` header.
- [ ] AC7: `tasks/4r/lessons.md` marks L11 S14 and the S14 second variant as fixed by 4ca/4cb (App check, pinned app
  id, B4 rule) with pointers to `specs/4ca/` and `specs/4cb/`, and names where every other L11 item was fixed.
  `tasks/lessons.md` stays unchanged (frozen archive, task 4a AC10).
- [ ] AC8: `tasks/4/PLAN.md` steps 5 and 10 carry the person's 2026-12-03 words (commit `d48fa81`).
- [ ] AC9: No file outside the allowed paths changes.

## Security rows that apply

None. Documentation only. The 3a text describes the merge gate; it changes no gate behaviour.

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
ORCHESTRATOR.md
roles/**
PROJECT_CONTEXT.md
tasks/**
```

**Out of scope:**

- `rules/AGENT_RULES.md` rule 20 ("ready for review only when `scripts/verify.sh` passes on your branch"). Section 3b
  reads it as CI's `verify` run; changing the rulebook is the person's call (ORCHESTRATOR.md section 6).
- Code, workflows, scripts, tests, `package.json`.
- `roles/git-release.md` rule 3 (its CONFLICTING-PR text is still true).

## Inputs

- `tasks/decisions/2026-11-26-4h-full-suite-on-ci-only.md`, `tasks/4/PLAN.md` "Process change", `tasks/4g/TASK_BRIEF.md`.
- `scripts/db-lock.sh` (usage header), `vitest.config.ts` and `playwright.config.ts` (guard messages), `package.json`
  scripts.
- `specs/4g/review.md` N6; `tasks/4cb/TASK_BRIEF.md` Q5; `tasks/4ca/TASK_BRIEF.md`; `scripts/gate-check.sh` header
  (B4, R1-R6); `.github/workflows/gate.yml`.

## Destructive change?

- [x] No
- [ ] Yes: step 1 (stop using it) is task ___; step 2 (drop) is this task. Backup step: ___. Person approved on: ___

---

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-04

- **Changed:** `ORCHESTRATOR.md` (3 IN_REVIEW row, 3a, new 3b, 4 bounce row), `roles/{qa-test,devops-cicd,backend-dev,
  frontend-dev,db-builder,code-reviewer,security}.md`, `PROJECT_CONTEXT.md`, `tasks/4r/lessons.md`, this brief.
  `tasks/4/PLAN.md` (`d48fa81`). Merged `origin/main` (`0554ada`) into the branch.
- **Verified:** one at a time, each through `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`:
  `task-scripts.test.ts` 39/39 pass (AC10 frozen archive, AC13 archive citations), `verify-fixes.test.ts` 231/231
  pass (AC24 qa-test "Done when"), `drift-workflow.test.ts` 127/127 pass (AC27 roles/devops-cicd.md). `verify.sh` not
  run locally (it is the full suite; CI runs it, section 3b).
- **Left to do:** draft PR, CI green, security gate and review, the person's `framework-change-approved` label.
- **Next role must know:** `rules/AGENT_RULES.md` rule 20 still says "verify.sh passes on your branch" (out of scope).

### orchestrator, 2026-12-04 (DONE)

- PR #36 is merged into `main` as `df7e6f1` (branch protection requires `verify`, `db-check`, `secrets` and the App
  `merge-gate` check, which needs the person's `framework-change-approved` label for these protected files).
  Documentation only: no migration and nothing to deploy, so there is no production proof to record. State set to
  `DONE (PR #36, df7e6f1)`.
- Still open, out of scope here: `rules/AGENT_RULES.md` rule 20 wording (the person's call).

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
