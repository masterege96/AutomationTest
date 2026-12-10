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

### devops-cicd + qa-test (builder), 2026-12-10

- **Built (slice 6d-1, AC1-AC5):** the new module `scripts/lib/deps.mjs` holds the node-side checks: N2 package.json and
  lockfile validation, N9 tool-named bins, Z2 new direct names, the D1 list, the V1 test-command allow-list and the
  Q2/Q3 `node_modules` walk. In `runner.mjs`:
  - **install step** before build when the app has a `package.json`. A fresh folder holds only the two files and a
    runner-written npmrc. npm runs in the install image with no token, one `/install` mount and `--ignore-scripts`
    plus `NPM_CONFIG_IGNORE_SCRIPTS=true` plus `ignore-scripts=true` in the npmrc. It runs on the internal
    `gate-runner-npm-net`, whose proxy `gate-runner-npm-egress` passes only `^registry\.npmjs\.org$`. Limits are the
    engine's. A missing lockfile is resolved with `--package-lock-only --before <now-7d>`. N7 (lock and package.json
    unchanged by the install, nothing else written) and Q2/Q3 are checked after the install.
  - **install again after import** when the agent changed `package.json`. Z2 is checked first. The lockfile is always
    the runner's (an agent edit to `package-lock.json` FAILs at import). The first install is discarded (Q5). The
    runner's lockfile joins the commit and must be in Allowed paths. A `.npmrc`/`.yarnrc*`/`.pnpmfile.cjs`/shrinkwrap
    change needs an exact Allowed paths line (N3).
  - **test step** (new step between import and commit). It runs on the exact tree that is committed (X5: tree written
    first, `commit-tree` of that tree, package files re-checked against the install). The test command maps to a fixed
    argv, default `npm test`. The container has `--network none` and no token, `/work` (an exported copy) rw and the
    install's `node_modules` ro. Limits: pids 256, 2g memory and swap, ulimits, `RUNNER_TEST_TIMEOUT`, and a size
    watchdog on the copy. Output goes to `test.log` (0600, cut at 5 MB with a marker). On failure the last 30 lines are
    printed, redacted, escaped, cut at 300 chars and prefixed. Pass is decided by the exit code only. The copy is
    deleted after the run. With no `package.json` the step prints `test: SKIPPED (no package.json)`.
  - **D1/D2:** the added, removed and changed list (flagged first, then direct, then transitive with parent; license,
    install script, new bins, deprecated; scripts/overrides/engines changes) appears in the step output and in
    `deps.txt`. The PR body gets a `## Checks` section. The DONE line and the report summary name the risky-approved
    label. Metrics schema 3 adds `tests`, `test_exit`, `deps_added/removed/changed`, `install_script_pkgs` and
    `lockfile_sha256`, and never names a package.
  - **O1:** the token's base64 and hex forms are added to the redaction list.
  - **Brief rows:** `| Dependencies | a, @s/b |` and `| Test | ... |`, both strict. A bad Test row exits 2.
  - **AC5:** `setup` builds `scripts/lib/engine/install/` (same pinned node base, no Claude CLI, no yarn, scripts off)
    and `npm-egress/`, creates the second internal network and proxy, and records `installImage`, `npmNetwork`,
    `npmProxy` and the sha256 of both proxy filter files in `engine.json`. Preflight checks the install image id, that
    the npm network is internal, that the npm proxy is running, and that both filters match the framework. An old
    `engine.json` gets "run setup".
  - New settings, also allowed by `run-task.sh`: `RUNNER_INSTALL_TIMEOUT`, `RUNNER_TEST_TIMEOUT`,
    `RUNNER_DEP_MIN_AGE_DAYS`, `RUNNER_MODULES_MAX_MB`, `RUNNER_TEST_MAX_MB`.
  - The workspace README documents all of the above.
- **Tests:**
  - New `tests/integration/run-task-deps.test.ts` with 27 tests: 18 end to end and 9 pure, covering rows N1, N2 (each
    spec form and each lockfile form), N3, N5, N6, N7, N9, Q1, Q2, Q3 (each case), Q4, Q5, X1-X5, O1-O3, V1, V3, D1-D3,
    Z1, Z2, AC5 and section 9.
  - The fixture gained a fake npm against a JSON fake registry (resolve with `--before` and pins; `ci` with symlinks,
    FIFOs, hard links, setuid and size; scripts "run" unless all three switches are on) and a fake test runner. The fake
    docker now routes `/install` and `/work/node_modules` containers to them and makes per-name networks.
  - Results, each file run alone: run-task-deps 27/27, run-task 33/33, run-task-isolation 37/37. Lint is clean.
- **Deviations:**
  - D1's registry facts (publish date, package creation date, fetched by the runner from the registry) are **not
    built**. Z3 is enforced only at resolution (`--before`); the age is not re-checked in D1.
  - The merge-gate side of Z2 (c) is **not built**. Workspace-mode gate-check reads no labels, and report runs before
    the person can label, so it needs a re-report or a label-triggered check. That is a follow-up (6d-2 or its own
    slice). For now the runner prints the requirement in the PR's Checks, the step line, the DONE line and the report
    summary.
  - Z3's per-brief override is a setting (`RUNNER_DEP_MIN_AGE_DAYS`), not a brief row.
  - The `npx` forms use `--no` (npm 7+) plus `NPM_CONFIG_YES=false` and `NPM_CONFIG_OFFLINE=true`.
  - X6 (identical argv for `--os windows` and `posix`) has no test.
  - A lockfile that is not v3 FAILs (npm 9+ writes v3).
- **Live-only checks (AC6, the person, on runner-test):**
  - After `setup`, `docker network inspect gate-runner-npm-net` shows Internal true.
  - In an install container `curl https://github.com` and `https://api.anthropic.com` fail and `npm ci` works. In the
    build container `curl https://registry.npmjs.org` fails (N4).
  - The real npm honours `--userconfig`/`--globalconfig` and the proxy from the npmrc, and `npm config ls` shows the
    runner's values (N3).
  - In a test, `fetch('https://example.com')` fails (X1) and a fork bomb is capped and the run FAILs (X3).
  - On Windows (Docker Desktop) the nested read-only bind `/work/node_modules` works and npm's `.bin` symlinks written
    through the bind mount read back as relative links in the host-side walk. If they don't, Q3 FAILs closed and the
    walk needs a Windows rule.
  - A real task that adds a dev dependency and a test passes end to end (AC6).
