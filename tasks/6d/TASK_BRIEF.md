# Task 6d: the first app end to end (phase 6d of the new model)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS |
| Owner role | devops-cicd (runner steps); qa-test (tests); security (threat model first); orchestrator (app plan) |
| Branch | `feat/6d-install` (slice 6d-1) |
| Worktree | `/home/claude/wt-6b` (agent machine) |
| Depends on | 6c DONE (PR 58, PR 59) |

## Why

6c proved one small task goes from brief to merged PR. 6d builds a whole app that way. The person chose (decision card
2026-12-10) to **rebuild the to-do app**: a new empty customer repo, built task by task by the runner, with today's
to-do app in this repo as the spec, then released from there (old step 9). Done when (`tasks/6/PLAN.md`): a small real
app is built and merged without hand-holding; every rough spot is a lesson with a fix.

## Slices

- **6d-1 (this branch): install and test steps.** Today the engine container reaches only the Claude API, so an agent
  can't install dependencies or run the app's tests, and the runner never runs them itself.
- **6d-2: fix loop.** When security or review asks for changes, or the tests fail, the runner sends the findings back
  to the build step (bounded number of rounds) instead of stopping.
- **6d-3: the app.** Plan in the workspace (`ws-todo`), one brief per task, run through the runner; lessons recorded.

## Decisions (orchestrator defaults; the person can change them)

- **Install runs in its own container, never with the Claude token**, on a network that reaches only the package
  registry (npm, through an allow-list proxy like the engine's). Lifecycle scripts are off (`npm ci --ignore-scripts`);
  a lockfile is required once the app has one. The resulting `node_modules` is mounted into the engine container
  read-only, into the runner's test container only (threat model Z1).
- **The runner runs the app's tests itself** after import, in a fresh container with no network and no token, before
  it commits. A failing test stops the run (6d-1) or goes to the fix loop (6d-2). The test command comes from the
  brief (`| Test | npm test |`) with an allow-list of forms, never free shell.
- **Threat model Z1-Z3, recommended options taken (orchestrator default, 2026-12-10; the person can change them):**
  Z1 (b) no `node_modules` in the build container; Z2 (b)+(c) new direct dependencies only if named in a brief
  `| Dependencies |` row, and a dependency-changing PR needs the person's `risky-approved` label; Z3 refuse versions
  published less than 7 days ago.
- **A dependency change is a risky change:** a diff that touches `package.json` or the lockfile prints the added and
  changed packages in the PR body's checks section and in the step line.

## Acceptance criteria (slice 6d-1)

- [ ] AC1: a brief may add `package.json` / `package-lock.json` to Allowed paths; when the app has a `package.json`,
  the runner runs an install step before build (and again after build if the agent changed them), in an install
  container: no token mount, registry-only egress, `--ignore-scripts`, non-root, same limits as the engine.
- [ ] AC2 (changed by threat model Z1): the build container does **not** get `node_modules`; the agent runs no
  dependency code next to the Claude token. Test results reach the agent through the 6d-2 fix loop.
- [ ] AC3: after import the runner runs the brief's test command in a no-network, no-token container; pass is
  required before commit; output is kept in the scratch folder and its last lines are printed on failure.
- [ ] AC4: dependency changes are listed (added/removed/changed, name@version) in the step output and the metrics.
- [ ] AC5: `setup` builds the install image and the registry proxy; preflight checks them.
- [ ] AC6 (live, the person): a task that adds a dev dependency and a test passes end to end on runner-test.

## Security rows covered

Security adds rows to `specs/6c/threat-model.md` (or `specs/6d/threat-model.md`) before the build: supply chain
(typosquats, install scripts, a package that reads the scratch folder), the install container's reach, the test run
executing agent-written code on the person's PC, and the test output as a leak or injection path.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6d/{security-gate,review,post-deploy}.md` are
always allowed):

```
specs/6d/threat-model.md
scripts/run-task.sh
scripts/lib/**
scripts/template/manifest.txt
templates/workspace/**
tests/integration/**
```

`scripts/**` and `templates/**` are protected: the PR needs the person's `framework-change-approved` label.

**Out of scope:** fix loop (6d-2), the app itself (6d-3), other ecosystems than npm.

## Destructive change?

No. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-10

- The person chose to rebuild the to-do app (decision card). The runner can't install dependencies or run tests yet,
  so slice 6d-1 adds those steps first. Threat model `specs/6d/threat-model.md` written; Z1-Z3 recommended options
  taken as defaults. Next: the build.
