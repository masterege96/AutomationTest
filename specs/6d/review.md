Result: APPROVE

## Round 8 (30e70e6): Round 7 lows

Scope: `git diff a66f9dd..30e70e6`.

- `labelLine` is a small exported pure function, used by `report()` with `fails.every(labelLine)`; behaviour is the same as the inline regex apart from the wider name class. Unit-tested.
- `ws_risky`: the new case patterns are correct and cover the new names; each has a W2.10 case that would fail without the change.
- threat-model R1 and TASK_BRIEF updated to match.
- Tests run: workspace-mode.test.ts 29/29, run-task-deps.test.ts `-t labelLine` 1/1.
- Nits (optional): add a `.pnp.loader.mjs` case; a `.yarn` symlink entry is not counted.

APPROVE.

## Round 7 (a66f9dd): Round 6 fixes

Scope: `git diff ac3d7bf..a66f9dd` (gate-check.sh `ws_risky`, runner.mjs registry reads, `--report` and `report()`,
threat model R1/R4/R5, TASK_BRIEF, tests), plus `ws_risky` as a whole and `report()`. Test run here: workspace-mode
(29 pass). The new name loop was also tried by hand on a scratch repo with the same `git diff -z` and `LC_ALL=C`.
No High or Medium finding is open.

### Round 6 findings
1. Medium, quoted folders: **fixed.** `git -c core.quotePath=false diff -z` plus `read -r -d ''` sees every name as it
   is. Tried: a name with a newline (`p<NL>q/PACKAGE.JSON`) is found; a name with a leading dash is only compared,
   never passed to a command; git always ends the `-z` list with a NUL, so the last name is not lost. The script has
   no `set -e`, and `read` failing at the end of the list just ends the loop. If git fails, the `if !` gives a FAIL.
2. Medium, upper case: **fixed.** `${b,,}` under the script's `LC_ALL=C` (gate-check.sh:211) lower-cases ASCII only,
   which is what Windows (NTFS) and Linux need. Because of `LC_ALL=C`, a Turkish locale can't turn `I` into a
   dotless `ı`. `${x,,}` needs bash 4; the file already used it (line 966), and gate-app.sh requires bash 4.3.
   Note, not a finding: a Kelvin sign (U+212A) in `pac<K>age.json` is not folded. Only macOS would treat that name as
   `package.json`, and the README supports only Windows and Linux.
3. Low, other package managers and node_modules: **mostly fixed.** yarn, pnpm and bun files and anything under
   `node_modules/` now count. Still missed (Low, carried): yarn's `.yarn/` folder (releases, plugins, cache),
   `.pnp.cjs`, and bun's `bunfig.toml`. They matter only if the app uses yarn 2+ or bun.
4. Low, WAITING for the wrong failure: **fixed for the cases named.** An approval.mjs exit other than 1 now gets its
   own FAIL line, and WAITING also needs gate-app's `(gate-check exited 1)`. Left over (messaging only): gate-app
   shows the first reason only (gate-app.mjs:678, `g.why || fwBad || r3`), so a broken branch protection or a dirty
   framework checkout behind a gate-check exit 1 can still read as WAITING.
5. Low, registry memory: **fixed.** Four reads at a time (runner.mjs:1187-1192), so at most about 256 MB is held. The
   64 MB cap is still untested (as the threat model says).
6. Low, second `--report` lost counts: **fixed.** The six fields are copied from a run record that `metricsProblem`
   already checked (runner.mjs:1489). The test checks the counts after two `--report` runs.
7. Low (live check, carry): **carried**, as TASK_BRIEF says. Both fail closed.

### New findings
1. **Low (messaging): a `node_modules` dependency change is never WAITING.** runner.mjs:1889 matches the label line
   with `\([a-z.-]+ and maybe more\)`, but gate-check now prints `(node_modules and maybe more)`, and `_` is not in
   that class (checked with node: no match). A PR whose first dependency name in git's sorted order is under
   `node_modules` ends as a failure at report, and the person is not told to add the label. Merge-gate is red either
   way. Fix: `[a-z._-]+`, and add a runner test for the node_modules line.
2. **Low: a `node_modules` symlink or file at the end of a path is not counted.** gate-check.sh:390 matches
   `*/node_modules/*` only, so a PR that adds `node_modules` as a symlink to `vendor/nm/` (with `vendor/nm/express/...`)
   prints `dependency change: none` (tried by hand). On a Linux checkout, node then loads those packages in place of
   the real ones, with no package.json or lockfile change. On Windows, git makes symlinks plain files by default, and
   the runner refuses symlinks on import, so this needs a push outside the runner and a Linux PC. The added files are
   in the PR's diff in plain sight. Fix: `*/node_modules|*/node_modules/*)`, and a test case.

## Round 6 (ac3d7bf): 6d-1b label check and registry facts

Scope: `git diff db78cac..ac3d7bf -- . ':!tasks/**'`, against threat model section 12 (R1-R6) and the 6d-1b entry
in tasks/6d/TASK_BRIEF.md. Tests run: approval-label (7 pass), workspace-mode (29 pass), run-task-deps (35 pass).
The design is sound and well tested: GitHub's own push time, the head check, the strict time compare, fail-closed gh
reads, the WAITING end with exit 0, and `--report` with no build and no push. Two detection gaps (findings 1 and 2)
must be fixed before merge; details and reproduction are in security-gate.md Round 6.

1. **Must fix (security Medium 1): quoted paths are missed.** gate-check.sh:377-380. A dependency file under a folder
   whose name git quotes (non-ASCII or control characters), e.g. `pkgs/é/package.json`, gives
   `PASS  dependency change: none`. Use `-c core.quotePath=false` with `-z` and `grep -z`, or FAIL on any path that
   starts with `"`. Add a test case.

2. **Must fix (security Medium 2): case variants are missed.** gate-check.sh:380. `.NPMRC` or `packages/x/Package.json`
   pass as "none", but npm on the person's Windows or macOS checkout reads them. Use `grep -Ei`. Add test cases.

3. **Low: other package-manager files.** gate-check.sh:380. `.yarnrc`, `.yarnrc.yml`, `.pnpmfile.cjs` (already in the
   runner's N3 list at runner.mjs:1550), `pnpm-workspace.yaml`, `bun.lock(b)` and files under `node_modules/` are not
   counted. Suggest adding them and updating threat model R1.

4. **Low: WAITING for a failure the label won't fix.** runner.mjs:1881-1882. A gate-app failure outside gate-check
   (branch protection, framework not clean) or approval.mjs exit 2 (unreadable GitHub data) still prints WAITING.
   Require gate-app's reason `gate-check exited 1`, and give approval rc 2 its own line in ws_risky. A test should
   cover one of these.

5. **Low: a second `--report` drops the dependency line from the check summary.** runner.mjs:1482. A `--report` run
   writes its own `runs/<id>/` record with `deps_added: null` (it never copies `m.deps_*` into `ctx.metrics`). The
   next `--report` picks that newer record at the same head, so `depsRisky` is false and the summary loses
   "dependency change: yes". Fix: copy `deps_added`, `deps_removed`, `deps_changed` and `install_script_pkgs` from
   `m` into `ctx.metrics` in report mode, and add a test with two `--report` runs.

6. **Low: registry reads run 50 at a time with a 64 MB cap each.** runner.mjs:192, 201, 1187. Limit concurrency,
   lower the cap and cancel the body on overflow (security-gate.md Round 6, finding 5).

7. **Low (carry): live checks.** The real activity endpoint (pushes by the App token listed with the right `after`)
   and the real `gh --jq` line format are only faked in tests. Both fail closed. Check once live before 6d-3.

## Round 5 (db78cac): Round 4 lows fixed

Scope: `git diff 30b9a34..db78cac`. Every Round 4 finding is fixed or carried over as Low. Details, mutations and the real-Docker check are in security-gate.md Round 5.

1. Docs out of date: **fixed.** Q1-Q3 and the runner header now describe the volume and the walk container.
2. Walk timeout message: **fixed** (runner.mjs:657), but no test covers it (Low; mutation E1 is not caught).
3. Error path: **fixed.** npmInstall removes `install-<n>` when newVolume stops, and the `volume-fail`/`volume-exists` cases assert it (mutation D1 caught). The volume name goes into `ctx.volumes` before the create, but no test covers the create-then-fail path (Low; mutation N4 is not caught. Fix: a fake create that makes the volume and then exits 1).
4. `<< 20` overflow: **fixed** (`* 1048576`), but no test covers it (Low).
5. Test quality: `volume-rw`, `volume-type`, `walk-exit`, the non-gate dead-PID volume and `volume-exists` each catch their mutation. M14 (empty mount point), M17 (onSignal) and M18 (Q5 drop) are still untested. Other checks back each of them up. Low, carried over.
6. Windows: the TASK_BRIEF now says "AC6 re-run on the person's PC pending". The new nonce check needs only the pid and nonce labels on a fresh volume. Real Docker confirms that, and Docker Desktop runs the same engine. Still open until AC6 is re-run.

Tests: run-task-deps 31/31, run-task 33/33, run-task-isolation 37/37. eslint is clean.

## Round 4 (30b9a34): node_modules in a Docker volume (Q6)

Scope: `git diff 30b9a34^..30b9a34`. The design is right for the AC6 EPERM: npm's `.bin` links now live in a Linux volume, never on a Windows-drive share. The walk moved into a sealed container with the same `walkModules`, and the volume follows the container lifecycle (create, rw in install, ro in walk and test, removed everywhere). The code is careful and the main paths are tested. Everything below is Low. None of it blocks.

### Findings
1. **Low (docs out of date)**: specs/6d/threat-model.md:51-53. Q1 still says "**one** bind ... `node_modules` written there", Q2 says "the runner walks `<run>/install/node_modules`", and Q3 says "The host-side walk" and "`readonly` (bind)". scripts/lib/runner.mjs:19 (header) still says "the installed node_modules is walked on this side". **Fix:** Q1 becomes "two mounts: `<run>/install` bind and the run's node_modules volume (Q6)", Q2/Q3 become "the walk (in the walk container, Q6)" and "read-only volume", and the header becomes "walked in a sealed container from the install image (Q6)".
2. **Low (wrong message)**: runner.mjs:656. A walk that times out says "npm ran longer than N s". **Fix:** use `kind === "test" ? "the tests" : kind === "walk" ? "the check of node_modules" : "npm"`.
3. **Low (error path)**: runner.mjs:764. When `newVolume` stops (`volume-fail`), the `install-<n>` folder just made by `fresh` is not removed. Every other early stop in npmInstall removes it, and the Q2/Q3 test asserts that for them. Also runner.mjs:679: a create that succeeds with an unexpected echo leaves the volume out of `ctx.volumes`, so only the next preflight removes it. **Fix:** make the volume before `fresh(...)`, or wrap it in `try { newVolume } catch { rm dir; throw }`. Add the name to `ctx.volumes` before checking the echo. Add `install-` to the `volume-fail` assertions.
4. **Low (pre-existing, now passed through argv)**: runner.mjs:701. `ctx.maxModulesMb << 20` overflows 32 bits. RUNNER_MODULES_MAX_MB is allowed up to 16384, so 2048 gives -2147483648 and 4096 gives 0, and every install then FAILs "larger than". **Fix:** `ctx.maxModulesMb * 1048576`, or cap the setting at 2047.
5. **Low (test quality)**: mutation testing (see security-gate.md Round 4) left these with no failing test: the Docker-reported volume RW and Type checks (runner.mjs:514), walk output accepted only on exit 0 (runner.mjs:704), the sweep's VOL_RE filter (runner.mjs:392), the empty-mount-point check (runner.mjs:779), the volume drop on a signal (runner.mjs:1760), and the Q5 drop before re-install (runner.mjs:1143). The Dockerfile `chmod 0777` copy-up is checked only by the real-Docker run, which can't be in CI. **Fix:** add fixture modes `volume-rw` and `volume-type`, a host-mount-point-written npm mode, a non-gate labelled volume in the sweep test, and `volsLeft` checks in a SIGTERM-during-install case and mid-run after the second install. Note in Q6 that the copy-up is verified only on real Docker.
6. **Low (Windows, unverified)**: nothing here has run on Docker Desktop for Windows yet. That covers the nested volume under a Windows-drive bind at /install, `fs.readdirSync(nm)` on the host mount point, and `--user 10001` with the 0777 copy-up. The Linux real-Docker run passes. **Fix:** re-run AC6 on the person's PC before closing 6d. The TASK_BRIEF "DONE (Q6)" line should say "built; AC6 re-run pending" until then.

### Checked and fine
- The `lock` kind split (the `npm install --package-lock-only` container has no volume and is on the registry network) is consistent in MOUNT_LISTS, toolStep and inspectProblem.
- `volume-nocopy` is set on walk and test only. The install container must copy the 0777 mount point, and real Docker confirms that.
- Run end calls `dropVolumes` before `releaseLock`, and onSignal does it after removing the running container. The preflight sweep runs after the container sweep.
- The test-work `node_modules` is rm'd and recreated as a real folder before the nested volume mount, so an agent-committed `node_modules` symlink can't redirect the mount.
- The fixture's fake walk runs the runner's real WALKER and deps.mjs on the host, so the Q2/Q3 cases still exercise the real walker.
- Docs: the workspace README line is accurate, and so is the Q6 row (except as noted in finding 1).
- Tests: run-task-deps 31/31, run-task 33/33, run-task-isolation 37/37, export-template 253/253, real-Docker task 1c 1/1 (copy deleted). eslint is clean.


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
