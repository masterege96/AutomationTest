# Task 6d threat model: install and test steps (slice 6d-1)

Author: security (Design), 2026-12-10. Base: detached at `fd042bb` (brief only, no 6d code). Nothing run.
Inputs read: `tasks/6d/TASK_BRIEF.md` (decisions, AC1-AC6), `specs/6c/threat-model.md` (rows I, C, P, S, U, G, M, E;
this file adds to them and changes none), `scripts/lib/runner.mjs` (container argv, `checkMounts`, `inspectProblem`,
`walkWork`, `redact`, `passOn`), `scripts/lib/scan.mjs` (`esc`), `scripts/lib/engine/` (Dockerfile, entrypoint,
managed settings, `egress/` tinyproxy with the one-line filter `^api\.anthropic\.com$`).

**What changes.** Until now the only third-party code in a container was Claude Code itself, pinned in the image. 6d-1
brings in code **chosen by the agent** (a dependency name it writes into `package.json`) and **written by strangers**
(every package in the tree), then runs it twice on the person's PC: in the build container (AC2, the agent runs tests)
and in the runner's test container (AC3). Assume the agent is prompt-injected (6c P1) and picks a malicious package,
and that a well-known package can turn malicious overnight (account takeover, worm). Ratings as 6c: **High** = token,
key or login reached, or a push/merge around the gate; **Medium** = needs a second mistake; **Low** = fails closed only.

## 0. Decisions for the person (security's recommendation in bold)

| # | Question | Options | Recommendation |
|---|----------|---------|----------------|
| Z1 | AC2 lets the agent run tests **in the build container**, which holds the Claude token (6c C2: the entrypoint puts it in `claude`'s env, and every child, i.e. `npm test` and so dependency code, inherits it; `/proc/<pid>/environ` is readable by the same uid). A malicious package then holds the token, and `api.anthropic.com` is reachable: a request with the attacker's own API key (Files API, a message) carries the token out to the attacker's account. The proxy can't tell accounts apart (CONNECT only). | (a) Keep AC2, accept the residual (token theft = spend on the person's plan until revoked, 6c C4). (b) Drop AC2: `node_modules` is not mounted into the build container; the agent runs no dependency code; only the runner's token-less test step (AC3) runs tests, and 6d-2 feeds its output back. (c) Keep AC2 later, once a TLS-terminating proxy pins the `x-api-key`/`authorization` to the runner's token (6e). | **(b) for 6d-1**: the token-less test step plus the 6d-2 loop gives the agent test results without dependency code next to the token. If the person picks (a), rows N1-N9 still apply and C4 (revoke procedure) must be tested once live. |
| Z2 | New **direct** dependencies | (a) any, listed in the PR (D rows); (b) only names in a brief line `\| Dependencies \| vitest, @testing-library/dom \|`, others FAIL; (c) (b) plus the person's label on every dependency-changing PR. | **(b) + (c)**: the brief is written by the orchestrator from the person's plan, not by the build agent; a dependency change is already a risky change, so 6b L1's label applies. |
| Z3 | Fresh versions (published < N days ago) | flag only / refuse | **Refuse versions younger than 7 days** (`npm install --before`, plus a check in D1); the person can lower it per brief. Most hijacked releases are pulled within days. |

## 1. Assets (adds to 6c section 1)

| Asset | Who may access it |
|-------|-------------------|
| A9. Install inputs: copies of `package.json` and `package-lock.json` | Runner copies them in; install container (rw copy) |
| A10. Installed tree `node_modules` (run dir, host) | Written by the install container only; read-only to the test container (and build container only under Z1 (a)) |
| A11. Test output log (run dir) | Runner only; last lines to the person's terminal; never to PR, metrics, gate files, workspace |
| A12. Registry egress proxy and its network | Install containers only; never joined by an engine or test container |

## 2. N. Supply chain (AC1; High)

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| N1 | Install scripts run package code during install (`preinstall`, `install`, `postinstall`, the root's own `prepare`, `node-gyp` builds) | `npm ci --ignore-scripts --no-audit --no-fund` (or `npm install` with the same flags when there is no lockfile yet), **and** `NPM_CONFIG_IGNORE_SCRIPTS=true` in the container env, **and** a runner-written `--userconfig` / `--globalconfig` file with `ignore-scripts=true`. Install image has no `git`, no compiler, no Python. npm version pinned in the image. | Fixture package (local fake registry in the test, served on the install network) with a `postinstall` that writes `/out/PWNED`: after install no marker. Lockfile with `hasInstallScript: true` -> install passes, D1 shows `install script: skipped`. |
| N2 | Non-registry sources bypass `--ignore-scripts` or the registry (git deps run `prepare` in some npm versions; tarball URLs; `file:`/`link:` reach host-side paths) | Before any container starts, node in the runner validates `package.json`: every spec in `dependencies`, `devDependencies`, `optionalDependencies`, `peerDependencies`, `overrides` is a plain semver range or exact version; refuse `git+`, `git:`, `github:`, `user/repo`, `http(s):`, `file:`, `link:`, `workspace:`, `npm:` aliases (they hide the real name from D1), dist-tags; refuse `workspaces`, `bundleDependencies`, `publishConfig`. Validate `package-lock.json`: `lockfileVersion` 3, every `packages` key except `""` starts with `node_modules/` and has no `..`, `resolved` starts with `https://registry.npmjs.org/` and ends `.tgz`, `integrity` is `sha512-`, no `link: true`. Any miss -> FAIL `install: <name>: not a registry package`. | One fixture per form (`"x": "github:a/b"`, `"file:../../.gate-app"`, `"npm:evil@1"`, lockfile `resolved: https://evil.test/x.tgz`, `resolved: git+ssh://...`, key `../x`, `link: true`, missing integrity) -> FAIL, fake `docker` never called for install. |
| N3 | The project's `.npmrc` (or env) redirects npm: `registry=`, `@scope:registry=` (dependency confusion), `git=`/`script-shell=`/`node-options=` (runs a program), `ignore-scripts=false`, `//host/:_authToken` | Install container gets **only** copies of the two files, never the app tree, so a project `.npmrc`, `.yarnrc`, `.pnpmfile.cjs` is never seen. Env allowlist: `HOME`, `PATH`, `NPM_CONFIG_*` set by the runner, the proxy vars; nothing from the host. Import (U1) FAILs on a changed `.npmrc` anywhere in the diff unless the brief lists it. | App repo with `.npmrc` `registry=https://evil.test` and `script-shell=/tmp/x` -> install argv/mounts carry no `.npmrc`; the npm config the container sees (`npm config ls` in a live check) shows the runner's values. |
| N4 | Registry egress is wider than npm needs, or the engine/test containers can reach the registry (`npm publish` with an attacker's token is an exfil path) | A **second** proxy `gate-runner-npm-egress` on its own `--internal` network `gate-runner-npm-net`, filter exactly `^registry\.npmjs\.org$`, port 443 CONNECT only. `npm ci` with a valid lockfile needs only that host (metadata and tarballs); `--no-audit --no-fund` removes the audit call; `npm` update notifier off (`update-notifier=false`). The engine proxy's filter stays `^api\.anthropic\.com$`; tinyproxy's filter is global, so the two proxies are never merged. Preflight (AC5) checks both networks are internal, both proxies run, and each filter file's hash matches the repo. | Argv: install container joins `gate-runner-npm-net` only; build and test containers never do. Filter files compared to fixed text. **Live:** in the install container `curl https://github.com` and `https://api.anthropic.com` fail, `npm ci` works; in the build container `curl https://registry.npmjs.org` fails. |
| N5 | Typosquat / malicious package picked by an injected agent | Z2: new direct names must be in the brief's Dependencies line, matched exactly (case-sensitive, scope included). D1 shows every added name with registry facts. Z3 age rule. The PR is a dependency change -> risky label (6b L1). | Brief allows `vitest`; agent adds `vitset` -> FAIL `install: vitset is not in the brief's Dependencies`. Added transitive package published 2 days ago -> FAIL (or flag, per Z3). |
| N6 | Fresh malicious version of a trusted package arrives through a range (`^1.2.0`) | When the runner (not the agent) resolves a lockfile, it runs `npm install --package-lock-only --before <now - Z3 days>`; versions already in the base lockfile stay pinned (`npm ci` never resolves). | Fake registry serves `1.2.1` dated today and `1.2.0` dated last month -> lockfile holds `1.2.0`. |
| N7 | Lockfile the tests ran against differs from the one committed (TOCTOU), or the agent hand-edits it | The committed `package-lock.json` is exactly the validated one (N2) whose `sha256` is recorded; the test step mounts the `node_modules` installed from that hash; any change between install and commit -> re-install or FAIL. Hash in metrics (numbers/hex only, M1). | Swap the lockfile after install, before commit -> FAIL. |
| N8 | `npm` itself or the base image is the attack (image tag moved) | Install image built by `setup` from a Dockerfile in `scripts/lib/engine/install/` (protected), base pinned by digest like the engine image, used by image id (6c E2). | Image recorded by tag only -> exit 2. |
| N9 | Bin links shadow system tools (`node_modules/.bin/node`, `sh`, `npm`, `git`) so `npm test` runs package code as "node" | D1 lists every new bin name; a bin named like a tool in the test image's `PATH` (`node`, `npm`, `npx`, `sh`, `bash`, `env`) -> FAIL. Residual: any dependency's code runs in the test step anyway; the container (X rows) is the boundary. | Fixture package with `"bin": {"node": "x.js"}` -> FAIL. |

## 3. Q. The install container's reach (AC1, AC5; High)

| # | Threat | Required control | Abuse test |
|---|--------|------------------|------------|
| Q1 | Install container sees the token, key, workspace or app tree | Fixed mount list: one bind `<run>/install` (rw) -> `/install` holding the two copied files, and the run's node_modules volume at `/install/node_modules` (Q6; `npm install --package-lock-only` gets the bind only); npm cache on tmpfs. `checkMounts` gets a second fixed list for this step: no `/run/secrets/claude`, no `/in`, no `/work`; same realpath rules (inside this run's dir). `inspectProblem` re-checked. Same flags as 6c I2 (`--user 10001`, `--cap-drop ALL`, `no-new-privileges`, `--read-only`, `--pids-limit`, `--memory`, `--cpus`, timeout). Entrypoint is `npm` (not `gate-engine`, which would look for a token). | Fake `docker` argv: exactly one mount, no `secrets`; marker token absent from argv, env, `inspect`. Extra mount in fake `inspect` -> killed, FAIL. |
| Q2 | Install output is too big or fills the host disk | Cap: tmpfs cache size, and after install the runner walks node_modules with `lstat` (no following; since Q6 in a sealed walk container on the volume): total size <= 1 GB, files <= 200 000 (6c import caps), else FAIL. | Fake registry tarball of 2 GB -> FAIL, folder removed. |
| Q3 | `node_modules` carries a channel out of its mount: symlinks to `/run/secrets/claude`, `/work/...`, host paths; hard links; FIFOs, devices, setuid files | The walk (Q2) FAILs on: a symlink whose target is absolute or resolves outside `node_modules` (npm's own `.bin` links are relative and inside), any non-regular non-directory non-symlink, `nlink > 1`, mode bits `04000`/`02000`. The runner never follows a symlink in this tree on the host. Mounted into other containers with `readonly` (bind) on a path where nothing secret lies below a relative escape. | Tarball fixture with `link -> /run/secrets/claude`, `link -> ../../../../`, a hard link, a FIFO, a setuid file -> FAIL each. |
| Q4 | The agent changes what was installed (AC2) | `node_modules` (the run's volume, Q6) mounted `readonly` at `/work/node_modules` (nested over the rw `/work`); import already skips `node_modules` (`walkWork`); the test step uses the install dir, never anything from the agent's copy. | Fake build engine writes `/work/node_modules/x/index.js` -> EROFS; test step sees the installed file. |
| Q5 | Second install (after build) trusts the agent's files | Same N2 validation, Z2/Z3 rules, fresh container and fresh `install` dir; the first install's tree is discarded, never reused. | Agent adds a `file:` dep during build -> FAIL at the second install. |
| Q6 | `node_modules` on the host: Docker Desktop can't make npm's `.bin` symlinks in a folder shared from a Windows drive (AC6 live run, 2026-12-10: `npm ci` EPERM at `.bin/esbuild`), and a host-side walk can misread WSL reparse points | `node_modules` lives in a Docker volume of the run (`gate-run-<runId>-nm<n>`, labelled with the runner's PID), never a host folder: mounted rw only in the install container (the image's empty mode-0777 `/install/node_modules` is copied into the new volume so any container user can write it), read-only with `volume-nocopy` in the walk and test containers. The Q2/Q3 walk is the same `walkModules`, run in a `--network none`, token-less container from the install image (deps.mjs copied into the run's scratch, mounted read-only); its one answer is a JSON last line, anything else FAILs. `checkMounts` takes a volume only at the node_modules mount point of install, walk and test, only one this run made; `inspectProblem` checks Docker reports that volume by name (type volume, rw or ro as asked). The host install folder must hold only the empty mount point. The volume must carry this create's random nonce label (Docker applies no labels when the name already exists, so a volume made beforehand, say a bind to a host folder, is refused and left alone). The volume root is mode 0777 for the run; that relies on Docker's data root not being reachable by other local users (true for a default Docker Desktop or rootful Engine; not assumed for rootless Docker). Each volume is removed when its install is replaced, when the run ends (pass, fail or signal), and a stopped run's volumes at the next preflight. Setup records the install Dockerfile's hash; an older setup (no hash) or a changed Dockerfile stops preflight with "run setup". | `run-task-deps`: mounts and names per container, volumes removed after pass and fail, `volume-fail`, `volume-exists` (nonce), `walk-garbage`, `walk-exit`, `volume-as-bind`, `volume-other`, `volume-rw`, `volume-type`, a dead-PID volume with another name kept, leftover volume of a dead PID removed and a live one kept, setup hash missing or changed; checkMounts unit cases. Real Docker (29.9, real npm 10.9.9, real registry through a CONNECT proxy on the internal network, real vitest 3): task 1c end to end, 101 packages, walk in the container, tests PASS with no network, no volume left. |

## 4. X. The test step runs agent and dependency code on the person's PC (AC3; High)

| # | Threat | Required control | Abuse test |
|---|--------|------------------|------------|
| X1 | Test code reaches the network (exfil, download a second stage) | `--network none`. No proxy vars. | Argv has `--network none`; **live:** test `fetch('https://example.com')` fails. |
| X2 | Test code reads a secret | Mounts: a fresh copy of the **imported** files (built by the runner from its own clone's tree, so only checked files, never the agent's folder) -> `/work`, and the install's `node_modules` -> `/work/node_modules` ro. No token, no `/in`, no workspace, no gate files. Env: `HOME=/home/agent`, `PATH`, `CI=true`, `NODE_ENV=test` only. Image: the install image (no Claude CLI, no token logic). | Marker token in the host env and token file: absent from argv, `inspect` env, mounts; a test that greps `/` for the marker finds nothing. |
| X3 | Fork bomb, memory or CPU exhaustion freezes the PC | `--pids-limit 256`, `--memory 2g --memory-swap 2g`, `--cpus 2`, `--ulimit nofile=4096`, `--ulimit nproc` as a second layer; wall-clock limit (setting, default 10 min) then `docker kill`, FAIL `test: timed out`. On Windows these bound Docker Desktop's VM share, not the host directly (6c I7). | Test with `:(){ :\|:& };:` via `child_process` -> container killed or pids capped, runner reports FAIL, the next step does not run. Infinite loop -> timeout FAIL. |
| X4 | Files written outside scratch, or the disk filled | Root `--read-only`; writable: `/tmp` and `/home/agent` tmpfs (size-capped) and the `/work` copy. The `/work` copy lives in this run's dir; a watchdog checks its size during the run and kills past a cap (default 1 GB); after the run the copy is deleted, **never imported or committed** (snapshot updates, coverage, lockfile rewrites by tests do not reach the PR). | Test writes 5 GB to `/work/big` -> killed, FAIL, host free space unchanged beyond the cap; test writes `/etc/x`, `/run/x` -> EROFS. Test edits `src/a.js` -> committed `src/a.js` unchanged. |
| X5 | Tests run on a tree other than the committed one | The tested tree is the runner's index tree that becomes the commit (same tree hash, recorded); after the test the runner commits exactly that tree. | Change the clone between test and commit -> FAIL. |
| X6 | Same step on the 6e Linux server runs with more power | Same argv; on Linux rootless Docker or userns-remap (6c I7). | argv identical for `--os posix` and `windows` except path forms. |

## 5. O. Test output as a leak or injection path (AC3; Medium-High)

| # | Threat | Required control | Abuse test |
|---|--------|------------------|------------|
| O1 | Output carries a secret into PR, metrics, logs | The test container holds none (X2); the risk is a value the agent planted in the repo. The runner's C3 scan (token, `sk-ant-`, PEM, `ghs_`) runs on the imported diff **before** the test step. Output goes to `<run>/test.log` (0600, capped 5 MB, then truncated with a marker), never to the PR body, gate files, workspace or metrics (metrics: `pass`/`fail`, duration, exit code only). Printed lines go through `redact`; add the token's base64 and hex forms to `HIDE` (an agent printing an encoded token is the cheap bypass). | Test prints the marker token plain, base64, hex -> terminal shows `<hidden>`; `runs/*.json` and the PR body hold none of it; `test.log` keeps the raw text (owner-only, in scratch, S4 cleanup). |
| O2 | Terminal escape injection when the last lines are printed (OSC 52 clipboard write, OSC 8 links, title, `\r` overwrite to fake `run-task: ... DONE`, bidi reordering) | Only through `passOn` -> `esc` (`scan.mjs`: C0, DEL, C1, LRM/RLM, LS/PS, bidi controls escaped); each line cut at 300 chars; last 30 lines; prefix `   | ` so it can't pass for a runner line. Decode as UTF-8 with replacement; never `process.stdout.write(raw)`. | Test prints `\x1b]52;c;...\x07`, `\x1b[2J`, `\r` + `run-task: DONE`, U+202E, an invalid UTF-8 byte, a 1 MB line -> printed escaped, prefixed, cut; exit code still FAIL. |
| O3 | Output steers the runner (fake `PASS`, JSON) | Pass/fail is the container's exit code only; output is never parsed. | Test prints `Tests: 10 passed` and exits 1 -> FAIL. |

## 6. V. The test command (AC3; High)

| # | Threat | Required control | Abuse test |
|---|--------|------------------|------------|
| V1 | The brief's `\| Test \|` value becomes shell | Fixed allow-list, matched whole: `npm test`, `npm run <script>` with `<script>` `^[a-z][a-z0-9:_-]{0,40}$`, `npx vitest run`, `npx jest --ci`, `node --test`; turned into a fixed argv (no `sh -c` by the runner, `docker run ... npm test`), anything else FAIL `test: command not allowed`. | `npm test; curl x`, `npm run x && y`, `$(id)`, `npm run ../x`, `npx evil` -> exit 2, no container. |
| V2 | `npm test` runs whatever the agent wrote in `package.json` `scripts.test` (free shell by the back door), or `npx` downloads a tool | Accepted: it runs inside X1-X4, which is the boundary; the allow-list only keeps the runner's own argv clean. `npx` gets `--no-install` (`NPM_CONFIG_YES=false`, offline) so only installed bins run. D1 lists changed `scripts` entries as a dependency-like change. | `scripts.test` = `cat /run/secrets/claude; curl ...` -> no such file, no network, FAIL; D1 shows the script change. |
| V3 | Brief has no Test line but `package.json` exists | Default `npm test`; no `package.json` -> step skipped with a line `test: SKIPPED (no package.json)`, never silently. | Both cases print the right line. |

## 7. D. What "dependency change listed" must show (AC4; Medium)

| # | Threat | Required control | Abuse test |
|---|--------|------------------|------------|
| D1 | The person can't judge the change from the list | Computed by the runner from base vs new lockfile (not from the agent's words), in the step line and the PR checks section: for each **added/removed/changed** package `name@old -> new`, direct or transitive (with the direct parent), and for added/changed: publish date of that version, package creation date, `hasInstallScript`, new `bin` names, license, `deprecated`; changed `scripts`, `overrides`, `engines` in `package.json`; counts (direct n, transitive n). Registry facts fetched by the runner (person's side, HTTPS to `registry.npmjs.org`, response size-capped, fields validated). Names/versions shown through `esc`, versions matched to semver, names to npm's name rule, else FAIL. | Lockfile adding a typosquat with install script and 1-day-old version -> listed with all flags; a name holding `\x1b[` or `<script>` -> FAIL N2 first. |
| D2 | The list leaks into metrics as free text | Metrics get counts only (`deps_added`, `deps_removed`, `deps_changed`, `install_script_pkgs`), no names (M1 schema). | Metrics validate against the schema. |
| D3 | A huge transitive list drowns the one bad name | Direct changes first, then transitive grouped under their parent, list capped (e.g. 100 lines) with "N more in `<run>/deps.txt`"; any flag (age, install script, new bin) always shown above the cap. | 500 transitive adds with one flagged -> flagged one visible. |

## 8. Notes for 6d-2 (fix loop)

- F1. Findings and test output fed back to the build agent are **data**: passed as a file in `/in`, wrapped and labeled
  as untrusted (6c P1, P3); the agent's next round is judged by the same deterministic checks, never by its claim.
- F2. Feed back the **redacted, escaped, capped** text (O1, O2) from the runner's log, not raw output; never host paths,
  gate-file headers, workspace notes (6c U5) or deny-list values. Security/review findings carry only the gate body.
- F3. Each round re-runs the full install validation (N2-N7, Q5) and the C3 scan; a dependency added in round 2 is
  checked like one in round 1. Bounded rounds and the cost cap (6c E3) bound a loop the injected agent drives.
- F4. Gate engines never see test output as instructions; the fix loop must not let a build agent edit gate files or
  brief lines (Dependencies, Test) to make the next round pass (G1, P4).

## 9. Fail closed

Every new step (`install`, `test`) prints one line `run-task: <step>: <why>` on failure, leaves the scratch folder (S4),
and never commits. Missing install image, proxy, or network -> preflight FAIL (AC5), never a fallback to the engine
network or the host's `npm`. Abuse test: `npm` missing in the image, the npm proxy stopped, the registry answering 500
-> one line each, no commit, no marker anywhere in output.

## 10. Out of scope

Ecosystems other than npm; a private registry or mirror (6e may add one: then N4's host list changes and N2's
`resolved` prefix with it); SBOM signing and `npm audit signatures` (worth adding when the registry call is cheap);
TLS-terminating proxy (Z1 (c), 6e).

## 11. Handoff

Z1-Z3: recommended options taken as orchestrator defaults (2026-12-10), see the brief. devops-cicd: rows N, Q, X, O, V, D; `checkMounts` grows one fixed list per step.
qa-test: each row names one abuse test, with a local fake registry on the install network; the 6d gate FAILs for any
missing. AC6 (live) records N4, X1, X3 on the real PC.
