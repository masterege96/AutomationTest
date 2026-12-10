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
- [x] AC6 (live, the person; passed 2026-12-10 after the Q6 fix, see the 6d-1b entry): a task that adds a dev dependency and a test passes end to end on runner-test. First
  step (review M-2): in an install container from the install image, with the runner's real argv and env (the
  `NPM_CONFIG_*` variables, `--userconfig /install/runner.npmrc --globalconfig /install/global.npmrc`), run
  `npm config ls` and check it exits 0 and shows `ignore-scripts = true`, the runner's registry and proxy and both
  config paths. The fakes can't stand in for this (M-1 was a real-npm refusal the fake accepted).

## Open items (must not be lost)

- **DONE in 6d-1b (2026-12-10), see the last entry.** Z2 (c) merge-gate enforcement of `risky-approved` (security gate M1, review S-3): a named follow-up, slice
  "6d-1b: risky-approved label check", built and gated before 6d-3 runs its first task.** The merge-gate must not
  post success on a dependency-changing PR until the person's own `labeled` event (after the last push) adds
  `risky-approved`, using the L1 reader in `scripts/lib/approval.mjs`. Until then the label is advisory: printed in
  the PR's Checks, the step line, the DONE line and the report summary. Build D1's registry facts (L4: publish date,
  package creation date) in the same slice.
- **DONE (Q6, 2026-12-10): plan B is built; AC6 passed on the person's PC after it.** The AC6 live run on the person's PC failed exactly here (`npm ci` EPERM at
  `node_modules/.bin/esbuild` through the bind mount), so node_modules now lives in a per-run Docker volume. Lesson:
  when a known Windows risk has a safe design, build the safe design first, and run real Docker before the person does.
- **Q6 gate carried test gaps (Low, Round 5):** no fixture mode for a volume create that makes the volume then exits 1;
  no test for the walk-timeout message or the modules cap at 4096 MB; M14 (empty mount point), M17 (volumes dropped on
  a signal), M18 (first volume dropped on re-install) have backups but no test of their own.
- **Plan B for Windows `.bin` symlinks on a bind mount (review S-2).** If AC6 on the person's PC shows that npm can't
  create its `.bin` links through the Docker Desktop bind mount (`npm ci` fails), or that they read back on the host
  as something other than relative symlinks (WSL reparse points that `lstat` reports as regular files, so the Q3 walk
  passes them unchecked), switch to: `node_modules` in a per-run Docker volume (never a host folder), the Q2/Q3 walk
  run inside a `--network none`, token-less container from the install image with the volume mounted read-only (the
  same `walkModules` code), and the test container mounting the same volume read-only at `/work/node_modules`. The
  host never sees the tree, and large trees stop being slow on a Windows bind mount. The volume is removed with the
  run's containers.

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

### devops-cicd + qa-test (builder), 2026-12-10, review round 1

Fixes for `specs/6d/review.md` (REQUEST_CHANGES) and the Lows of `specs/6d/security-gate.md`. Each fix has a test that
fails without it (checked by mutation: each fix reverted alone makes a test fail).

- **M-1 (must):** the install container's globalconfig is now a second, empty runner-written file
  `/install/global.npmrc` (flag and `NPM_CONFIG_GLOBALCONFIG`), added to the files written by `fresh()` and to the
  allowed-files check after `npm ci`. The userconfig stays `/install/runner.npmrc`. The fake npm now refuses one path
  for both, with npm 10's "double-loading config" message (flag wins over env, as in npm). The assertion at
  `run-task-deps.test.ts:57` checks the two paths and the env. **Real npm check (npm 10.9.9, node 22.23.5, outside the
  repo in `/tmp/b6d`):** the runner's flags and env read from `runner.mjs` and run against a temp folder standing in
  for `/install`, through this machine's proxy. Results:
  - The old shared path exits 1 with `double-loading config ... as "global", previously loaded as "user"`.
  - With the fix, `npm install --package-lock-only --before=<now-7d>`, then `npm ci`, then `npm config ls` all exit
    0. `config ls` shows `ignore-scripts = true`, the runner's registry, proxy and https-proxy, the cache, and both
    config paths. The folder then holds only the two package files, the two npmrc files and `node_modules`.
  - Also checked with real npm: a `--before` miss prints `notarget No matching version found for <name>@<range> with
    a date before ...` (mapped below), and `npm test` with no test script prints `Missing script: "test"`.
- **M-2:** `npm config ls` with the runner's real argv and env is now the first step of AC6 (Acceptance criteria).
- **S-1 (X5):** new end-to-end test with a fake git mode (`GATE_TEST_GIT`):
  - `drop-pkg` removes package.json from the runner's index before `write-tree`. The test step then FAILs with "the
    tree to commit doesn't hold the package.json and package-lock.json that were installed", and no test container
    starts.
  - `commit-other-tree` makes `commit-tree` commit the parent's tree. The commit step then FAILs with "the commit's
    tree is not the tested tree" (the former `runner.mjs:1387`).
  - Both checks now have a test that fails without them.
- **S-2, S-3:** recorded under Open items: the Windows plan B (a per-run volume, with the walk inside a container)
  and the named follow-up slice for the Z2 (c) label check, which must be built before 6d-3's first task.
- **Security Lows:**
  - L1: `deps.mjs` `linkEnd` resolves the whole symlink chain on paper. Each link resolves against its own folder,
    and every hop must stay inside `node_modules`. More than 40 hops counts as a loop and is refused. The pure test
    has the gate's chain case (the kernel reads `/etc/passwd` through it, and the walk refuses it), an inside chain
    that passes, and a loop.
  - L2: the walk refuses any `.bin` entry, at any depth, named like a tool of the test image (`TOOL_BINS`, any case,
    `.cmd`/`.ps1`/`.bat`/`.exe` too).
  - L3: `lockProblem` refuses `hasShrinkwrap: true`.
  - L5: the failing-test tail is redacted before the 300-character cut. When the output was longer than the kept
    64 KB tail, the tail's first (partial) line is dropped.
  - L6: the test-copy watchdog also caps entries: `RUNNER_TEST_MAX_FILES`, default 100000, allowed by
    `run-task.sh`.
  - L7 and L8 were skipped (hardening only).
- **Nits:**
  - Legacy registry names with capitals (`JSONStream`) are accepted in `package.json`, overrides and lockfile keys.
    The brief's Dependencies row and new direct names keep the lower-case rule, and a new legacy name gets its own
    message.
  - An app with a `package.json`, no lockfile and no `package-lock.json` in Allowed paths now FAILs at the first
    install step, before any container.
  - A `--before` miss reads: "no version of <name> matching <range> is older than N days (RUNNER_DEP_MIN_AGE_DAYS)".
  - `npm test` or `npm run <s>` with no such script FAILs at test, before the container, with "package.json has no
    <s> script: add one, or a | Test | row ...".
  - The token's base64 is hidden at all 3 byte offsets (`hideToken`; plain and URL-safe base64).
  - The second install and the test step moved out of `run()` into `installAfterImport(ctx, changed, wsDir)` and
    `testStep(ctx, changed, finalPkg)`. They are still in `runner.mjs`, because they use many of its internals; 6d-2
    can move them to a module when it adds the loop.
- **Tests:** run-task-deps 30/30 (was 27; 3 new end-to-end tests; new cases in existing ones), run-task
  33/33, run-task-isolation 37/37, each file run alone. Lint is clean.
- **Not done:** L7, L8; D1 registry facts (L4) and the Z2 (c) label check (Open items); `run-task.sh` usage width
  (cosmetic).

### orchestrator, 2026-12-10 (gates round 2)

- Security PASS, review APPROVE at 14dcaeb. Carried: M1/L4 as slice 6d-1b (before 6d-3); L7, L8 (hardening); L9
  lockfile keys equal when lower-cased (case-insensitive hosts); fixture nit: refuse a globalconfig collision from
  either the flag or the env (real npm 10.9.9 lets the env win for globalconfig).

### devops-cicd + qa-test (builder), 2026-12-10, slice 6d-1b

- **AC6 live result (the person's PC, Windows, Docker Desktop, after PR 61):** setup OK; task 1c installed 101
  packages in the per-run volume, the walk ran in its container, vitest passed in 4 s with no network, security
  PASS, review APPROVE, merge-gate success, cost about 0.22 USD. The person labelled and merged runner-test PR 3.
- **Z2 (c) built (threat model section 12, R1-R4):** workspace-mode gate-check (W2.10) FAILs a PR that changes an
  npm manifest, lockfile or `.npmrc` until the app repo's owner adds `risky-approved` after GitHub's last push time
  (`approval.mjs` gh mode, `lastPush`). The runner then ends `WAITING` (exit 0) with the one command to run after the
  label: `bash scripts/run-task.sh --workspace <ws> --task <id> --report`, which re-posts merge-gate for the branch's
  current head and builds or pushes nothing. Logins are compared without case.
- **D1 / L4 built (R5):** each added or changed direct package's line ends with its publish date and the package's
  creation date from the npm registry, or `NEW PACKAGE: first published N day(s) ago` under 90 days, or
  `registry facts: unreadable`.
- **Tests:** run-task-deps 35/35, workspace-mode 29/29, approval-label 7/7, run-task 33/33, run-task-isolation 37/37,
  gate-app 281/281, export-template 253/253, each file run alone. Lint clean. Mutation: 17 of 18 caught; the
  survivor is the registry 64 MB cap (no test sends 64 MB).
- **Known limit (R6):** an org-owned app repo's owner is the org, so the label never counts there; 6e must name the
  approver in the workspace config before the company server uses org repos.
- **Not done:** L7, L8, L9, the Q6 carried test gaps; the live check of WAITING then `--report` (the next task with a
  dependency change shows it).
- **Gate round 6 fixes:** dependency files are now found in folders git would quote (non-ASCII, tabs: `git diff -z`),
  in any case (`Package.json`, `.NPMRC`), for yarn, pnpm and bun too, and anywhere under `node_modules`. An
  unreadable GitHub answer gets its own FAIL line, so it never reads as "waiting for the label"; WAITING also needs
  gate-app's reason to be "gate-check exited 1". Registry reads run four at a time. A second `--report` keeps the
  dependency counts. Round 6 Low 7 (live check of the activity list and `gh --jq` output) is carried: both fail closed.
- **Gate round 7 Lows fixed:** a `node_modules` entry itself (a symlink to a committed folder) and yarn's `.yarn/`,
  `.pnp.cjs`, `.pnp.loader.mjs` and `bunfig.toml` count too; the WAITING match takes `node_modules` and `.yarn`
  (`labelLine`, unit-tested). Carried (messages only): gate-app reports only its first failure reason, so a broken
  branch protection together with a missing label can still read WAITING; merge-gate stays red either way.

