Result: PASS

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
