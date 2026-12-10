Result: PASS

## Round 5 (db78cac): Round 4 lows fixed

Scope: `git diff 30b9a34..db78cac` (runner.mjs newVolume, toolStep message, walk byte cap, npmInstall; threat-model Q1-Q3/Q6; TASK_BRIEF; run-task-deps test and fixture). No High or Medium.

### Round 4 findings
1. Squat: **fixed.** newVolume (runner.mjs:676-697) labels the create with a 12-byte random nonce, then `docker volume inspect` must show the same Name, `gate-runner.pid` and `gate-runner.nonce`. Extra labels are allowed. Real Docker 29.9.3, by hand (volumes removed): a fresh `volume create --label pid --label nonce` gives Labels exactly {nonce, pid}, Driver local, Options null, so it passes. A pre-made `-o type=none,o=bind,device=/tmp/x` volume of that name: the second create exits 0 and echoes the name, and inspect gives Labels `null` and the bind Options, so it is refused. Docker Desktop for Windows runs the same Linux engine, and the check needs only the two labels, so a real fresh volume there passes too. A squatter can't add the nonce ahead of time because it is random for each create. A refused volume is taken out of `ctx.volumes`, so the run never removes someone else's volume. The Round 4 idea to check the nonce again just before the test was not done. That's fine: only a Docker user could swap the volume in between, and that is outside the threat model.
2. Volume RW/Type untested: **fixed** with `volume-rw` and `volume-type`.
3. Volume root 0777: **documented** in Q6 (the run assumes Docker's data root is unreachable; rootless Docker is not assumed). Accepted.
4. Leftover on an echo mismatch: **fixed.** The name goes into `ctx.volumes` before the create.
5. Test gaps: VOL_RE sweep (dead-PID `someone-elses-volume` kept) and walk exit code (`walk-exit`) are now covered. The empty-mount-point check, onSignal drop and Q5 drop (M14, M17, M18) still have no test. Other checks back each of them up. Carried over, Low.

### Mutations (all restored with `git checkout`; `-t "Q6: the volume can"` unless noted)
| id | mutation | caught? |
|---|---|---|
| N1 | drop the nonce comparison | yes (`volume-exists`) |
| N2 | refused volume not deleted from `ctx.volumes` (removed at run end) | yes (`volume-exists` expects it kept) |
| N3 | drop the pid-label comparison | no: redundant with the nonce, fine |
| N4 | add to `ctx.volumes` only after the checks (`?.delete` kept so it doesn't throw) | no (finding 2 below) |
| D1 | no `rm dir` when newVolume stops | yes (`install-` assertion) |
| G1 | inspectProblem: drop volume RW check (Round 4 M5) | yes (`volume-rw`) |
| G2 | inspectProblem: drop volume Type check (M4) | yes (`volume-type`) |
| H1 | read walk output on non-zero exit (M7b) | yes (`walk-exit`) |
| I1 | sweep ignores VOL_RE (M13) | yes |
| E1 | walk timeout says "npm" again (whole file) | no (finding 3 below) |
| F1 | `<< 20` back for the byte cap (whole file) | no (finding 3 below) |

### New findings
1. None above Low. The fix introduces no new problem I could find.
2. **Low (test gap)**: runner.mjs:682. No fixture mode makes `volume create` exit non-zero or echo another name *after* it made the volume, so moving the `ctx.volumes.add` back below the checks (N4) passes every test. **Fix:** add a fake mode where create makes the volume and then exits 1, and assert `volsLeft` is empty.
3. **Low (test gap)**: runner.mjs:657 (walk timeout message) and runner.mjs:716 (`* 1048576`) have no test. Both changes are correct by reading: 2048 MB gives 2147483648. **Fix (optional):** a walk-timeout fake mode, and a unit case or a `RUNNER_MODULES_MAX_MB=4096` run that checks the walk argv's byte count.
4. **Info**: runner.mjs:682-684. If a create fails (non-zero exit or wrong echo) on a name that already exists, the name stays in `ctx.volumes`, and run end runs `volume rm -f` on a volume this run didn't make. Only a Docker user could have made that volume. `rm` of a local bind volume leaves the host folder alone. No action needed.

### Other checks
- Docs: Q1-Q3, the runner header and the TASK_BRIEF "AC6 re-run pending" line now match the code.
- Fixture: `volume inspect` returns the create's labels. `volume-exists` overwrites the nonce, the same way Docker keeps an existing volume's labels. `volsLeft` ignores `.labels`.
- Tests on db78cac: run-task-deps 31/31, run-task 33/33, run-task-isolation 37/37. eslint is clean on the three changed JS/TS files. No `gate-run` volume is left on the daemon.

## Round 4 (30b9a34): node_modules in a Docker volume (Q6)

Scope: `git diff 30b9a34^..30b9a34` (runner.mjs, install Dockerfile, threat-model Q4/Q6, TASK_BRIEF, workspace README, run-task-deps.test.ts, run-task-fixture.ts). Rows checked: Q1-Q6, X2, X4, N7, I1-I3 (checkMounts, inspectProblem).

Verdict: no High or Medium. Every protection the change adds is enforced in code. The walk can't be skipped or faked by package content (proved on real Docker below). The gaps are defense in depth and tests.

### What holds
- No path around the walk. The volume is mounted rw only in the `npm ci` container. That container is removed in toolStep's `finally` before the walk starts. The engine/build container never gets the volume (fixed list `engine`). The test container uses `ctx.inst.vol`, and npmInstall walked that volume. A second install makes a new volume (nm2) and walks it. Nothing can write the volume between walk and test, so there is no TOCTOU.
- The walker's answer can't be forged by package content. It only lstat/readdir/readlinks, imports only `node:fs`/`node:path`, sets no NODE_OPTIONS or NODE_PATH, runs with `--network none` and no token, and mounts /walker and /nm read-only. Its result is `JSON.stringify` of a fixed shape, so a file name with a newline stays inside one JSON line (tried on real Docker, below). A walker crash (lstat throws) gives a non-zero exit, which FAILs. WALKER's escaping is correct: `"\\n"` in the template literal writes `"\n"` to walk.mjs.
- Mounts. checkMounts accepts a volume only at VOLUME_DST[kind], only a name matching `gate-run-<thisRunId>-` and VOL_RE, and only one in `ctx.volumes` (made by newVolume). It refuses a host folder at that destination and a volume anywhere else. inspectProblem re-reads Type `volume`, Name and RW from Docker.
- Cleanup. Each volume is removed: by `fail()`, by the catch around toolStep and walk, when the install is replaced (Q5), at run end (`finally`, before releaseLock), and on a signal. The preflight sweep removes only VOL_RE names whose label PID is dead (EPERM counts as alive) and never this process's own, and runs after the container sweep.
- Setup hash. A setup with no `filters.install` stops with "run setup" (exit 1). A changed Dockerfile stops preflight.

### Findings
1. **Low**: an existing volume can be squatted (Q6 "only one this run made"). scripts/lib/runner.mjs:675-682 `newVolume` trusts that `docker volume create <name>` echoes the name. On real Docker 29.9.3, `docker volume create` on a name that already exists returns success and leaves the volume as it was: labels are not applied, and a volume made earlier with `-o type=none,o=bind,device=/host/dir` is reused. `docker container inspect` then reports `Type: volume`, the same `Name`, `Driver: local`, so checkMounts and inspectProblem (runner.mjs:514) both pass, and node_modules is a host folder. Exploiting this needs Docker access to pre-create `gate-run-<runId>-nm<n>` (runId = time + 3 random bytes). That is outside the threat model: the agent and packages have no Docker, and a Docker user already equals the runner's user or root. **Fix:** create with a random nonce label (`--label gate-runner.nonce=<hex>`), then `docker volume inspect` and require Driver `local`, empty Options, and Labels exactly {pid, nonce}; refuse otherwise. Re-check the nonce before the test container uses the volume. This also catches the case where another run's sweep removed the volume and Docker auto-created an empty, unlabelled one on the next `docker create`.
2. **Low**: there is no test for the read-only flag that Docker reports on the volume (X2/Q4). runner.mjs:514 checks `g[0].RW !== !m.ro`, but no fixture mode flips RW on the volume mount (mutation M5 not caught). The `Type !== "volume"` term is also untested on its own: `volume-as-bind` also deletes Name (M4 not caught). **Fix:** add fixture modes `volume-rw` (test container's /work/node_modules RW:true) and `volume-type` (Type "bind", Name kept).
3. **Low**: the volume root is mode 0777 for the life of the run (Dockerfile chmod). Docker-root is 0710 root, so other host users can't reach it on a default Linux install. On rootless Docker or a relaxed data-root, any local user could write into node_modules after the walk. **Fix (optional):** document it, or have the walk also refuse a volume root that is world-writable after a `chmod 0755` done by the install container's user. The root dir is root-owned, so that needs `npm ci` to run under a wrapper that can chmod it; simpler is to note the assumption in Q6.
4. **Low**: a leftover is possible if the create echo doesn't match. runner.mjs:679: when `volume create` succeeds but stdout doesn't match, the name is never added to `ctx.volumes`, so run end doesn't remove it. Only the next preflight does. **Fix:** add the name to `ctx.volumes` before the check, or `volume rm -f` it on mismatch.
5. **Low (test gaps, each backed by another check)**: the sweep's VOL_RE filter (runner.mjs:392, M13), the empty-mount-point check (runner.mjs:779, M14), the onSignal volume removal (runner.mjs:1760, M17), the Q5 drop of the first volume (runner.mjs:1143, M18), and walk output accepted only on exit 0 (runner.mjs:704, M7b) have no test that fails without them. **Fix:** add a labelled non-gate volume of a dead PID to the sweep test (must be kept); a fake npm mode that writes into the host `node_modules` mount point; `volsLeft` assertions in a SIGTERM-during-install case and after the second install.

### Mutations (each restored with `git checkout`; tests run with `-t` on the named case)
| id | mutation | caught? |
|---|---|---|
| M1 | checkMounts: drop `ctx.volumes.has` | yes (checkMounts unit) |
| M2 | checkMounts: drop `startsWith(gate-run-<runId>-)` | no: redundant with `ctx.volumes.has` |
| M2b | checkMounts: drop `VOLUME_DST[kind] !== m.dst` | yes |
| M2c | checkMounts: only check when `m.vol` is set (host folder allowed at node_modules) | yes |
| M3 | inspectProblem: drop volume Name check | yes (`volume-other`) |
| M4 | inspectProblem: drop volume Type check | no (finding 2) |
| M5 | inspectProblem: drop volume RW check | no (finding 2) |
| M6 | walkInVolume: accept no JSON | yes (`walk-garbage`) |
| M7 | walkInVolume: ignore `j.err` | yes (Q2/Q3 setuid etc.) |
| M7b | walkInVolume: read output on non-zero exit | no (finding 5) |
| M8 | walk container on the registry network | yes (AC1 argv) |
| M9 | drop `volume-nocopy` on walk and test | yes |
| M9b | drop `volume-nocopy` on walk only | yes |
| M10 | no `dropVolumes` at run end | yes (AC1, Q2/Q3, Q6) |
| M11 | `fail()` doesn't drop the volume | no: run-end `dropVolumes` covers it |
| M12 | sweep ignores whether the PID is alive | yes (live volume kept) |
| M13 | sweep ignores VOL_RE | no (finding 5) |
| M14 | no empty-mount-point check | no (finding 5) |
| M15 | engine.json with no `filters.install` accepted | yes (AC5) |
| M16 | Dockerfile not in FILTERS | yes (AC5) |
| M17 | onSignal doesn't drop volumes | no (finding 5; the preflight sweep is the tested backstop) |
| M18 | Q5: first volume not dropped at re-install | no (finding 5; the run-end drop covers it) |
| D1 | Dockerfile without `chmod 0777` (real Docker, by hand) | user 10001 gets EACCES in the volume; the fakes can't see this, only the real-Docker run |

### Real Docker (29.9.3, gate-runner-install:local / :test-ca)
- Copy-up with the volume nested under the /install bind: the new volume's root is `777 0:0`. User 1000 and user 10001 can write it. npm's relative `.bin` symlink is created, and the host mount point stays empty. Without the copy (`volume-nocopy`, or the 0755 `/work/node_modules` as source) the root is `755 0:0` and user 10001 gets Permission denied, so the Dockerfile's 0777 is load-bearing.
- The walker run exactly as the runner runs it (read-only /walker bind, read-only `volume-nocopy` /nm, `--network none`, cap-drop ALL, no-new-privileges, `--read-only`, user 1000) against a volume planted as root: an absolute symlink to /run/secrets/claude, a `../../../../etc` escape, a FIFO, a setuid file, a hard link and a mode-000 dir each give one JSON `err` line. A file named `n\nm` whose content is a fake `{"files":1,"bytes":1}` is counted, not echoed, and the JSON stays on one line.
- Test-style mount (`readonly,volume-nocopy` at /work/node_modules): a write gives EROFS.
- Squat (finding 1): a pre-made bind-backed local volume is reused by `docker volume create` with exit 0 and no labels. `container inspect` shows Type volume, Name equal, Driver local.
- /tmp/zz-real-docker.test.ts, copied in, run and deleted: task 1c end to end as root, so the 10001 chown path. Real `npm ci` into the volume, walk container, vitest with no network: 1/1 passed, no `gate-runner.pid` volume left.
- Baselines on 30b9a34: run-task-deps 31/31, run-task 33/33, run-task-isolation 37/37, export-template 253/253. eslint is clean on the three changed JS/TS files. All test volumes and dirs I made were removed.


## Round 3 (bfe8a10): manifest one-liner

`git diff bfe8a10^..bfe8a10`: the only change is one added line, `P tests/integration/run-task-deps.test.ts`, in scripts/template/manifest.txt. No code, test or config changed. `P` (pilot-only, never exported) is correct: the file tests the pilot runner, and the lines around it (scripts/run-task.sh, run-task-fixture.ts, run-task.test.ts, run-task-isolation.test.ts) are all `P`. The file exists. This fixes CI's "unlisted" template-export failure and exports nothing new. Ran `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts`: 1 file, 253/253 passed. Round-2 verdict stands.

# Task 6d security gate: slice 6d-1 (head 14dcaeb), round 2

Date: 2026-12-10. Scope: `git diff 6d24805..14dcaeb` (the round-1 fixes) in full, then `git diff origin/main..HEAD`
(14 files, +1938/-77) skimmed against `specs/6d/threat-model.md`. The install image, the npm proxy, its filter and the
container argv did not change since round 1. No blocking finding. M1 stays open, as before, but it is now a named
follow-up slice (6d-1b) in the brief's Open items, which must be built and gated before 6d-3 runs its first task.

## Round-1 findings

| # | Round 1 | Now |
|---|---------|-----|
| M1 | `risky-approved` is advisory only (Z2 (c)) | **Open, tracked.** Recorded under "Open items (must not be lost)" as slice 6d-1b. The label check must be built and gated before 6d-3's first task. Until then the label is printed in the PR's Checks, the step line and the DONE line. Not a blocker for 6d-1. |
| L1 | Symlink chains resolved one hop only | **Fixed.** `linkEnd` resolves the whole chain on paper: each hop is resolved from its own folder, every component must stay inside `node_modules`, and more than 40 hops counts as a loop. The pure test's chain case reads `/etc/passwd` through the kernel and the walk refuses it. Mutation (back to the one-hop resolve) is caught. |
| L2 | `.bin` names not checked on disk | **Fixed.** Any `.bin` entry at any depth named like a `TOOL_BINS` tool is refused, in any case and with `.cmd/.ps1/.bat/.exe`. Mutation caught. |
| L3 | `hasShrinkwrap` accepted | **Fixed.** `lockProblem` refuses `hasShrinkwrap: true`. Mutation caught. |
| L4 | D1 has no registry facts (dates) | **Open, tracked.** In the same 6d-1b Open item. `--before` still enforces Z3 at resolve time. |
| L5 | Redaction after the 300-character cut | **Fixed.** Lines are redacted before the cut. When the output was longer than the 64 KB tail, the tail's partial first line is dropped. Both have end-to-end tests, and both mutations are caught. |
| L6 | No file-count cap on the test copy | **Fixed.** `RUNNER_TEST_MAX_FILES` (default 100000) is passed through by `run-task.sh`. Test added, mutation caught. |
| L7 | Install container ulimits | Open (hardening, accepted). The test container has `nofile`/`nproc`. |
| L8 | Proxy filter compare | Open (hardening, accepted). |
| O1 note | base64 only at offset 0 | **Fixed.** `hideToken` hides plain and URL-safe base64 at all three byte offsets, plus hex. The pure test covers prefixes of 0 to 4 bytes and suffixes. Mutation (offset 0 only) is caught. |

The review's M-1 (shared user/global config) is also a security-relevant fix: with it, N1/N3 now hold on real npm, not
only on the fake. See below.

## Real npm re-check (M-1)

npm 10.9.9 / node 22.23.5, outside the repo in `/tmp/r2npm`. A script read `envs`, `flags`, `NPMRC` and `TOOL_PATH`
from the head's `runner.mjs` and ran them with `env` containing exactly the runner's variables. `/install` and
`/home/agent` were mapped to temp folders and the proxy to this machine's egress proxy. The app was
`vitest@^3.2.0` (dev) plus `JSONStream@^1.3.5`.
- `npm install --package-lock-only ... --before=<now-7d>`: exit 0. `npm ci ...`: exit 0 (54 packages).
- `npm config ls ...`: exit 0. The user section is `runner.npmrc` (registry `https://registry.npmjs.org/`, proxy,
  https-proxy). `globalconfig = .../global.npmrc`, `ignore-scripts = true` from the cli, and the cache is under HOME.
- The folder afterwards holds exactly `global.npmrc node_modules package-lock.json package.json runner.npmrc`, which
  is the runner's `INSTALL_FILES`.
- `lockProblem` (104 entries, `node_modules/JSONStream` included), `binProblem` and `walkModules` (982 files, the new
  chain and `.bin` rules) all accept the real result.
- The old shared path still exits 1 with `double-loading config`.
- Side observation: for globalconfig, npm 10.9.9 lets `NPM_CONFIG_GLOBALCONFIG` win over `--globalconfig`. A shared
  path in the env alone fails, and a shared path in the flags alone passes. The fake models the opposite ("flag wins").
  The runner sets both to the same values, so this has no effect today. It is a review nit, not a security finding.

## New findings

High / Medium: none.

- **L9 (Low). Lockfile names that differ only in case.** The legacy-name rule (capitals now allowed) lets a lockfile
  hold both `node_modules/JSONStream` and `node_modules/jsonstream`. I confirmed that `lockProblem` accepts it. On a
  case-insensitive host folder (the Windows Docker Desktop bind, and macOS), `npm ci` extracts both into one directory.
  The installed tree is then a mix that matches neither entry the D1 list shows. Both must still be registry tarballs
  with sha512 integrity, and the test container is the boundary, so the impact is low. Fix: in `lockProblem`, refuse
  two keys (at the same nesting) whose lower-case forms are equal. Before 6d-3, or together with plan B.
- **Info. `linkEnd` has no wall-clock bound.** The cost is at most 40 hops per link, times components, times up to
  200000 entries. npm (pacote) drops link entries from package tarballs as far as I know, so only npm's own `.bin`
  links reach the walk. No action needed.

## Live-only (AC6, the person's PC)

- M-2 / N3: `npm config ls` in an install container from the install image, with the runner's argv and env (now the
  first AC6 step in the brief).
- N4: in the install container, `github.com` and `api.anthropic.com` fail and the registry works; the build container
  can't reach the registry.
- X1: the test container has no network. X3: the pids, memory and fork-bomb limits.
- S-2 / Q3: npm's `.bin` symlinks through the Docker Desktop bind mount read back as relative links in the host walk.
  If they don't, the plan B in the brief's Open items applies (L9 is moot under plan B, because the volume lives on
  Linux).

## What I ran

- `bash scripts/db-lock.sh run -- npx vitest run` on each file alone: run-task-deps 30/30, run-task 33/33,
  run-task-isolation 37/37.
- `npx eslint` on `deps.mjs`, `runner.mjs`, the fixture and the three test files: clean.
- 15 mutations on run-task-deps, each reverted with `git checkout`. All 15 were caught:
  1. the shared globalconfig flag
  2. no `global.npmrc` written
  3. the N7 tree check in the test step disabled
  4. the commit-tree == tested-tree check disabled
  5. the one-hop symlink resolve
  6. no L2 `.bin` check
  7. no `hasShrinkwrap` check
  8. no partial-first-line drop
  9. redact after the cut
  10. base64 at offset 0 only
  11. no file-count cap
  12. no early lockfile Allowed-paths check
  13. strict names in lockfile keys
  14. no missing-script check
  15. no ETARGET mapping
- Real npm 10.9.9 as above (install --package-lock-only --before, ci, config ls, the env-vs-flag precedence), plus
  `lockProblem` on a lockfile with case-colliding keys (L9).
- Diffed the old inline install/test block against `installAfterImport`/`testStep`. The move is faithful: the only
  changes are `ctx.step` set before one stop, and the V3, L5 and L6 additions.

No commit, push or remote change. The working tree is clean apart from the two gate files.
