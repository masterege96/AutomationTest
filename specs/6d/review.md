Result: APPROVE

## Round 3 (bfe8a10): manifest one-liner

`git diff bfe8a10^..bfe8a10`: the only change is one added line, `P tests/integration/run-task-deps.test.ts`, in scripts/template/manifest.txt. No code, test or config changed. `P` (pilot-only, never exported) is correct: the file tests the pilot runner, and the lines around it (scripts/run-task.sh, run-task-fixture.ts, run-task.test.ts, run-task-isolation.test.ts) are all `P`. The file exists. This fixes CI's "unlisted" template-export failure and exports nothing new. Ran `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts`: 1 file, 253/253 passed. Round-2 verdict stands.

## Review round 2 (14dcaeb, branch feat/6d-install, slice 6d-1)

Date: 2026-12-10. Scope: `git diff 6d24805..14dcaeb` (6 files, +439/-163) in full, read against the round-1 review
below and the builder's Handoff "review round 1" in `tasks/6d/TASK_BRIEF.md`. I then skimmed
`git diff origin/main..HEAD` against `specs/6d/threat-model.md`. The blocking finding is fixed and checked against
real npm. Each fix has a test that fails without it, and the refactor is faithful.

### Round-1 items

- **M-1: fixed.** The globalconfig is now a second, empty, runner-written `/install/global.npmrc` (flag and env). It
  is written by `fresh()` and is in `INSTALL_FILES`. The userconfig stays `runner.npmrc`. The fake npm now refuses a
  shared path with npm's message, and the test asserts both paths in the flags and the env.
  - My own real-npm check (npm 10.9.9, the runner's `envs`, `flags` and `NPMRC` read from the head's `runner.mjs`,
    env limited to them): `install --package-lock-only --before`, `ci` and `config ls` all exit 0.
  - `config ls` shows `runner.npmrc` as the user config (registry, proxy, https-proxy), `global.npmrc` as the
    globalconfig and `ignore-scripts = true`.
  - Afterwards the folder holds exactly `INSTALL_FILES`. `lockProblem`, `binProblem` and `walkModules` accept the
    result.
  - Mutations (shared flag; no `global.npmrc` written) are caught.
- **M-2: done.** `npm config ls` with the real argv and env is now the first step of AC6.
- **S-1: fixed.** There is a new X5 end-to-end test with a fake git mode:
  - `drop-pkg`: the test step FAILs and no test container starts.
  - `commit-other-tree`: the commit step FAILs with "the commit's tree is not the tested tree".
  - Both mutations (each check disabled) are now caught. The round-1 mutation that survived no longer does.
- **S-2: done.** The Windows plan B (a per-run volume, with the walk in a no-network container) is under Open items.
- **S-3: done.** Z2 (c) is named follow-up slice 6d-1b, to be built and gated before 6d-3's first task (with the D1
  registry facts).
- **Nits from round 1:**
  - Legacy names are accepted in `package.json`, overrides and lockfile keys. A new direct dependency still has to be
    lower case, with its own message.
  - The early Allowed-paths check for the runner-made lockfile now runs before any container. Test asserts no
    container is created.
  - The `--before` miss maps to one line.
  - The missing-script check runs before the test container.
  - base64 is hidden at all three offsets (`hideToken`).
  - `installAfterImport` and `testStep` are extracted. I diffed them against the old inline block: identical except
    `ctx.step = "install"` before one stop and the V3/L5/L6 additions.
  - Only the `run-task.sh` width nit is left (cosmetic, declared).

### New must-fix

None.

### Nits (non-blocking)

- **The fake npm's config precedence is inverted.** The fixture comment and the handoff say "a flag wins over its
  NPM_CONFIG_ variable, as in npm". For globalconfig, real npm 10.9.9 does the opposite:
  - `NPM_CONFIG_GLOBALCONFIG` equal to the userconfig fails even when `--globalconfig` differs.
  - A shared path in the flags alone, with a distinct env value, passes.

  No impact today: the runner sets both consistently, and the test asserts the env values exactly. Still, make the
  fake refuse when either source collides (or model the env winning), and correct the comment.
  `tests/integration/run-task-fixture.ts:157-160`.
- **Case-colliding lockfile keys (security gate L9).** With capitals now allowed, `node_modules/JSONStream` and
  `node_modules/jsonstream` can sit side by side. `lockProblem` accepts that; on a case-insensitive host folder npm
  extracts both into one directory. A one-line refusal (keys equal when lower-cased, at the same nesting) would close
  it. Before 6d-3, or together with plan B.
- `run-task.sh` usage-text width (carried over, cosmetic).

### What I ran

- `bash scripts/db-lock.sh run -- npx vitest run` on each file alone: run-task-deps 30/30, run-task 33/33,
  run-task-isolation 37/37.
- `npx eslint` on `deps.mjs`, `runner.mjs`, the fixture and the three test files: clean.
- 15 mutations against run-task-deps, each reverted with `git checkout`. All 15 were caught:
  - the shared globalconfig
  - no `global.npmrc`
  - the N7 check in the test step
  - the commit-tree check
  - the one-hop link resolve
  - no `.bin` tool-name check
  - no `hasShrinkwrap` check
  - no partial-line drop
  - redact after the cut
  - base64 at offset 0 only
  - no file cap
  - no early lockfile check
  - strict names in lockfile keys
  - no missing-script check
  - no ETARGET mapping
- Real npm 10.9.9 / node 22.23.5 in `/tmp/r2npm` (outside the repo), as above, plus the env-vs-flag precedence
  probes.
- Old inline block vs the extracted functions (`diff -w`).

No commit, push or remote change. The working tree is clean apart from the two gate files.

## Round 1

Result: REQUEST_CHANGES
## Review (6d24805, branch feat/6d-install, slice 6d-1)

Date: 2026-12-10. Scope: `git diff origin/main..HEAD` (14 files, +1661/-76), read against `tasks/6d/TASK_BRIEF.md`
(AC1-AC5, the builder's Handoff) and `specs/6d/threat-model.md`. Most of the design is sound and well tested: the fixed
mount lists per container, `inspectProblem` per kind, the N2 validators, the tree that is tested is the tree that is
committed, exit-code-only pass/fail, redacted and escaped output, and metrics that hold counts only. There is **one
blocking finding**: real npm (the same npm 10.9.9 / node 22.23.5 as the pinned base) refuses the runner's install
command every time, but the fake npm accepts it. The install step would FAIL on every real run, so AC6 can't pass.

### Must fix

- **M-1. Real npm refuses one file as both `--userconfig` and `--globalconfig`.**
  `scripts/lib/runner.mjs:636` (env `NPM_CONFIG_USERCONFIG` and `NPM_CONFIG_GLOBALCONFIG`) and `:639` (`flags`) point
  both configs at `/install/runner.npmrc`. npm 10 exits 1 before it reads any config:
  `double-loading config "/install/runner.npmrc" as "global", previously loaded as "user"`. I reproduced this with
  real `npm ci` and with `npm install --package-lock-only` (see What I ran). Every install, and so every run of an app
  with a `package.json`, fails at `install`.
  - Fix: keep `runner.npmrc` as the userconfig. Point globalconfig at a second, empty runner-written file (for example
    `/install/global.npmrc`, then add it to the allow-list at `:687` and the `fresh()` writes at `:645`), or at
    `/dev/null`. I checked that `/dev/null` works: `npm ci` passes and `npm config ls` shows `ignore-scripts = true`
    and the runner's registry.
  - Make the fake mirror npm, so this can't come back: `tests/integration/run-task-fixture.ts:156` FAKE_NPM should
    exit 1 with the double-loading message when the userconfig and globalconfig paths (flag or env) are the same.
  - Update the assertion at `tests/integration/run-task-deps.test.ts:57`, which currently asserts the bug.
- **M-2. Add a live check for the corrected argv to AC6.** Before merge (or as the first AC6 step), run
  `npm config ls` in an install container with the runner's real argv and env. The handoff's N3 live check already
  says this. M-1 shows the fakes can't stand in for it.

### Should fix (this slice or tracked in the brief before merge)

- **S-1. The X5 abuse test is missing, and a mutation survives.** Disabling the N7/X5 tree re-check in the test step
  (`runner.mjs`, test step, `if (!tp || !tp.equals(finalPkg) || ... ) stop(...)`) leaves all 27 deps tests passing.
  The threat model's X5 abuse test ("change the clone between test and commit -> FAIL") isn't there either.
  `runner.mjs:1387` (`the commit's tree is not the tested tree`) isn't exercised. The handoff lists X5 as covered,
  but only the happy path is (`run-task-deps.test.ts:92`). Threat model section 11 says the gate FAILs for a missing
  abuse test. Add one, for example with an `exec` plan step or a fake git that moves the clone between test and
  commit.
- **S-2. Windows: npm's `.bin` symlinks written through a Docker Desktop bind mount.** The handoff already names this
  as live-only, and I agree it's the biggest open question for the person's PC. There are two likely outcomes:
  - npm can't create the links on the Windows-backed bind. Then `npm ci` fails and nothing installs on Windows.
  - The links appear on the host as WSL reparse points. libuv may `lstat` those as regular files, so the Q3 walk
    passes them as files (fail-open on the host-side check). The test container is still the boundary, so the impact
    is low.

  If AC6 shows either, the fallback is to keep `node_modules` in a per-run Docker volume. The Q2/Q3 walk would then
  run inside a no-network container from the install image, against the volume mounted read-only, and the host
  would never see the tree. Write this down in the brief as the plan B. Large trees on a Windows bind mount will also
  be slow (vitest start-up, the walk), which a volume fixes as well.
- **S-3. Z2 (c) is advisory only.** The merge-gate doesn't check `risky-approved` (a deviation the builder
  disclosed). The brief's Decisions say a dependency-changing PR "needs" the label. Until a follow-up slice adds it,
  record it in the brief's open items as a named follow-up (6d-2 or its own slice), so it isn't lost.

### Nits

- `deps.mjs:17` `NAME_RE` is the rule for new names (lower case). Legacy registry packages with capitals
  (`JSONStream` is a common transitive one) make `lockProblem` FAIL with "not a node_modules/<name> path", which
  reads like tampering. Accept the legacy rule (capitals allowed) for lockfile entries and keep the strict rule for
  the brief's Dependencies and new direct names. Or at least say "a legacy package name" in the message.
- An app with a `package.json` but no lockfile, and a brief without `package-lock.json` in Allowed paths, FAILs only
  after the build (`runner.mjs:1277`), so the engine cost is spent first. Check `pathProblem("package-lock.json")` in
  the first install step when `!ctx.baseLock`.
- `--before` misses (every matching version is younger than 7 days) surface as
  `npm install --package-lock-only failed (exit 1)` plus npm's own ETARGET lines. A one-line mapping would be
  clearer: "no version of <name> matching <range> is older than N days (RUNNER_DEP_MIN_AGE_DAYS)".
- A `package.json` without a `test` script makes the default `npm test` fail with npm's "Missing script" text. That
  is correct (V3), but a dedicated line ("package.json has no test script; add one or a | Test | row") would save a
  confused rerun.
- O1 (`runner.mjs:284`): base64 of the token only matches when the token starts on a 3-byte boundary.
  `base64("x" + token)` passes. That is a known limitation of string redaction; worth one line in the threat model's
  residuals.
- `runner.mjs` grew from 1468 to 1832 lines. `run()` now holds the second install (about 50 lines) and the test step
  (about 75 lines) inline. Before 6d-2 adds a loop around build, import, install and test, move them into named
  functions, for example `installAfterImport(ctx, changed)` and `testStep(ctx, finalPkg)`, ideally in their own
  module next to `deps.mjs`. The fix loop will need to call them again.
- `run-task.sh:8-9,14-15`: the usage text lines now run past the file's usual width. Cosmetic.

### Checked and fine

- **AC1:** install before build when the app has a `package.json`, and again after import when `package.json`
  changed. The container gets a single `/install` rw mount, no token (the `checkMounts` kind lists plus the token
  realpath check), the registry-only internal network, scripts off three ways, a non-root user and engine-like
  limits. The lockfile is always the runner's (an agent edit FAILs at import). N3 config files need an exact Allowed
  paths line. Q5 discards the first tree.
- **AC2 (Z1):** the build container mounts exactly `/work`, `/in` and `/run/secrets/claude`, and never joins the npm
  network. The prompt tells the agent there is no registry.
- **AC3:** the tests run on the exact tree that is committed, with `--network none`, no token, and `node_modules`
  read-only. Pass is the exit code only. `test.log` is 0600 and capped at 5 MB. The last 30 lines are printed
  redacted, escaped, prefixed and cut. The copy is deleted after the run.
- **AC4:** the D1 list is in the step output, `deps.txt` and the PR's Checks section, with flagged entries first.
  Metrics hold counts and the hash only, with no names (verified by `metricsProblem`).
- **AC5:** `setup` builds the install image and the npm proxy, makes the second internal network and records the
  filter hashes. Preflight checks all of them, and an old `engine.json` gets "run setup".
- **Real npm vs the fakes, otherwise matching.** I tested with npm 10.9.9 against the real registry (using separate
  config files to get past M-1):
  - `npm install --package-lock-only --before=<now-7d>` with the runner's flags writes a v3 lockfile, and nothing else
    in the folder.
  - `lockProblem` and `binProblem` accept real lockfiles for `vitest@^3.2` (101 entries, including the optional
    `@esbuild/*` and `@rollup/*` platform packages) and `jest@^29.7` (268 entries). The registry now serves sha512
    integrity even for old packages (`wrappy`, `fs.realpath`, `inherits@2.0.1`), so the sha512-only rule is safe.
  - `npm ci --ignore-scripts` leaves `package.json` and `package-lock.json` byte-identical (N7) and writes only
    `node_modules`.
  - `walkModules` passes the real trees (908 and 5038 files). npm's `.bin` links are relative and inside the tree.
  - With `node_modules` bind-mounted read-only, `npm test` (vitest 3.2.7 and jest 29) and `npx --no vitest run` /
    `npx --no jest --ci` with `NPM_CONFIG_OFFLINE=true NPM_CONFIG_YES=false` pass, and a failing test exits 1.
  - `npx --no` for a tool that isn't installed fails offline without fetching.
- **README** (`templates/workspace/README.md`): the rows, the allow-list, the 7-day rule, the Allowed paths advice
  for the lockfile, the test container, the Checks section and "the runner's merge-gate doesn't check that label
  yet" all match the code. Once M-1 is fixed, nothing in the README needs changing.

### What I ran

- `npx vitest run` on each file alone, through `bash scripts/db-lock.sh run --`: run-task-deps 27/27, run-task
  33/33, run-task-isolation 37/37.
- `npx eslint` on `deps.mjs`, `runner.mjs`, the fixture and the three test files: clean.
- 12 mutations, each run against run-task-deps and reverted with `git checkout`. Eleven were caught:
  - no `--ignore-scripts` flag
  - test container on the npm network
  - no `nlink` check
  - the agent's lockfile edit allowed
  - Z2 check removed
  - test exit code ignored
  - N7 after-ci hash check removed
  - test `node_modules` mounted rw
  - no `--before`
  - no hex redaction
  - no `.npmrc` guard

  Survived: the test-step tree re-check disabled (S-1).
- Real npm 10.9.9 / node 22.23.5 in `/tmp/rv` (outside the repo):
  - the runner's exact config argv and env, which fails (M-1)
  - the same with a separate globalconfig, and with `/dev/null`, which passes
  - `lockProblem`, `binProblem` and `walkModules` on the real results
  - vitest and jest run with a read-only bind mount over `node_modules`

No commit, push or remote change. The working tree is clean apart from this file.
