# Task 6c: the runner on the person's PC (phase 6c of the new model)

| Field | Value |
|-------|-------|
| State | DONE |
| Owner role | devops-cicd (runner); qa-test (tests); security (threat model first) |
| Branch | `feat/6c-runner` |
| Worktree | `/home/claude/wt-6b` (agent machine) |
| Depends on | 6a, 6b merged (PR 51-57); 6b live check passed 2026-12-09 |

## Why

6a and 6b give the pieces: a workspace per customer, a leak check, one GitHub App, push tokens for agents and a
`merge-gate` report only the person's side can post. Today the person runs each piece by hand (the 6b live check took
about a dozen commands). 6c is the program that runs one customer task from brief to merged-ready PR, so the person
only writes the brief and approves the merge. Done when (`tasks/6/PLAN.md`): one task goes from brief to merged PR
on a test repo with nothing of the framework in it.

## Decisions (orchestrator defaults; the person can change them)

- **Engine: Claude Code CLI behind an adapter** (the person, decision card 2026-12-09). The runner calls
  one engine command per agent step through `scripts/lib/engine/<name>`; the first adapter runs `claude -p` with the
  person's own Claude login. Ollama, Gemini or GPT adapters come in 6f and need no runner change.
- **Agents get no GitHub token and no App key.** The agent step only edits files in a scratch copy of the app repo.
  The runner (the person's side) checks the result, commits under a neutral identity, mints the push token, pushes,
  opens the PR and runs `gate-app.sh report`. This is stricter than 6b's plan (agents pushing with the push token):
  an agent that can't reach GitHub can't push around the gate, and the 6b live check showed the commit identity must
  be the runner's choice, not the agent's.
- **The agent runs isolated from the person's files: Docker container** (the person, decision card 2026-12-09): the App key
  (`~/.gate-app`), `gh` login, SSH keys and the framework checkout must be out of the agent's reach. Default: a Docker
  container that sees only the scratch app copy and the task's brief; the framework's roles and skills are passed in
  as the prompt, not mounted. Without isolation, a prompt-injected agent on the person's PC could read the App key.
- **One task at a time** on the PC (a lock per customer); queues and parallel customers are 6e.
- **Metrics** (old step 7): each run writes `runs/<task>/<time>.json` in the workspace: start and end time, steps,
  fix loops, gate results, and engine cost when the engine reports it.

## Acceptance criteria (slice 6c-1; agents' quality is 6d)

- [x] AC1: `scripts/run-task.sh --workspace <ws> --task <id>` reads `tasks/<id>/TASK_BRIEF.md` from the workspace,
  clones the workspace's app repo into a fresh scratch folder, and creates branch `<type>/<id>-<name>` from the
  default branch.
- [x] AC2: the build step calls the engine adapter with the brief, the framework's role prompts and the scratch
  folder, isolated as above; the adapter returns a result code and cost only. A fake engine (writes a file) is used
  in tests.
- [x] AC3: after the build step the runner refuses (no push) any change outside the brief's Allowed paths, any
  `.github/workflows/**` change, any symlink or submodule, and runs the 6a leak check on the new commits.
- [x] AC4: the runner commits under the neutral identity, mints a push token (`gate-app.sh token push`), pushes the
  branch with it (token never in argv, files or logs), and opens the PR with a body made from the brief.
- [x] AC5: security and review steps run as engine calls that write `specs/<id>/security-gate.md` and `review.md` in
  the workspace, bound to the PR head (6a format); the runner commits them in the workspace.
- [x] AC6: the runner calls `gate-app.sh report ... pass` and prints the PR link and the merge-gate result. It never
  merges; the person merges.
- [x] AC7: every failure stops with one line saying which step and why, leaves the PR (if any) open, and leaves the
  scratch folder for inspection; a rerun of the same task resumes from the branch on GitHub.
- [x] AC8: metrics file written for every run, pass or fail; it holds no token, key or customer secret.
- [x] AC9 (live, the person): on a fresh public test repo, one brief (a small change) goes to a PR with a green
  merge-gate, and the person merges it.

## Security rows covered

Security writes `specs/6c/threat-model.md` before the build: agent isolation from the person's keys and logins,
prompt injection from the app repo and the brief, the push path (token handling, what is pushed), gate files written
by engine calls the agent can't influence, the metrics file as a leak path, and the scratch folders on disk.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6c/{security-gate,review,post-deploy}.md` are
always allowed):

```
specs/6c/threat-model.md
scripts/run-task.sh
scripts/lib/**
scripts/template/manifest.txt
templates/workspace/**        # runs/ folder and README section
tests/integration/**
```

`scripts/**` and `templates/**` are protected: the PR needs the person's `framework-change-approved` label.

**Out of scope:** the server, queues, several customers at once (6e); other engines (6f); UI (6g).

## Destructive change?

No. New scripts only. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-09

- Brief drafted after the 6b live check passed. The person chose the Claude Code CLI engine (swappable) and Docker
  isolation (decision cards, 2026-12-09). Threat model: `specs/6c/threat-model.md`. Next: the build (State
  IN_PROGRESS).

### devops-cicd + qa-test (builder), 2026-12-09

- **Built:** `scripts/run-task.sh` (thin wrapper as `gate-app.sh`: xtrace refused, task id checked, allow-listed
  environment, so `GH_TOKEN`, `GITHUB_TOKEN`, `SSH_AUTH_SOCK`, `GIT_ASKPASS` and `GIT_*` never reach the runner) and
  `scripts/lib/runner.mjs`: `--workspace <ws> --task <id>`, `setup`, `--list-scratch`. Steps, each named in the one
  failure line `run-task: <step>: <why>`: preflight, workspace, clone, build, import, commit, checks, push, pr, security,
  review, gate-files, report. The engine adapter `scripts/lib/engine/claude.mjs` (contract in its header: `isolated`,
  `env`, `args`, `parse` -> code, cost, text) with `Dockerfile` (node 22.23.5-bookworm-slim pinned by digest, Claude
  Code 2.1.337, user 10001, managed settings: no hooks, no project MCP, `/run/secrets/**` denied), `entrypoint.sh`
  (token file -> the engine's own environment, prompt from `/in/prompt.md`) and `egress/` (tinyproxy on alpine 3.22.8
  pinned, CONNECT to `api.anthropic.com:443` only). `setup` checks Docker and the token file (limits it: chmod 600 /
  icacls by SID), builds both images, creates the `--internal` network `gate-runner-net`, starts the proxy on it and
  records the image id in `~/.gate-runner/engine.json`; runs use the image by id only (E2).
- **How the threat model's rows are met:** every engine step is `docker create` from a fixed argv (three `--mount`s:
  the run's scratch copy at `/work`, rw for build and ro for the gates, its prompt folder at `/in` ro, the token file at
  `/run/secrets/claude` ro; `--cap-drop ALL`, `no-new-privileges`, `--read-only`, tmpfs `/tmp` and `/home/agent`,
  pids/memory/cpu limits, `--rm`, the internal network), then `docker container inspect` is checked (mounts, env,
  privileges, network) before `start -a`; a wall-clock timeout kills it. The agent copy has no `.git`; the import takes
  regular files only (symlink, FIFO, device, hard link refused; any `.git` skipped) and writes them into the runner's
  own `--no-checkout` clone with plumbing (`hash-object --no-filters`, `update-index --index-info`, `commit-tree`), so
  no checkout, hook, filter or attribute ever runs on the person's side. Then every commit of merge-base..head is checked
  (Allowed paths from the brief's ``` block, `.github/**`, `.gitmodules`, modes 120000/160000, merges), the 6a
  `leak-check.mjs` runs with the PR text and the workspace's `deny.txt`, and gitleaks with the framework's config.
  Only then `gate-app.sh token push`; git gets the token from a credential helper reading one process's environment
  (the person's helpers reset first), the pre-push hook re-runs the leak check on exactly the pushed ref, no force; the
  PR is opened (or found on a rerun) through the API and the token revoked. Security and review run on a read-only
  copy of the PR head; their first line must be exactly `Result: PASS|FAIL` / `Result: APPROVE|CHANGES` (else counted
  as FAIL/CHANGES); the runner writes `specs/<id>/security-gate.md` and `review.md` with its own header (body lines
  that look like header fields are quoted), commits and pushes them to the workspace origin's `main`, and runs
  `gate-app.sh report` from its fresh clones (pass only when both passed). Metrics: `<ws>/runs/<id>/<UTC>.json`,
  fixed schema (`metricsProblem()`), exclusive create, refused through a symlink. A failed run keeps its scratch
  folder, leaves the PR open, posts `merge-gate` failure once a PR exists, and a rerun resumes from the branch.
- **Tests (all passing, run one file at a time):** `run-task.test.ts` 21 (AC1-AC8, U1-U5, G1-G4, M1-M2, section 10),
  `run-task-isolation.test.ts` 28 (I1-I6, C1-C4, E1-E4, P1-P4, S1-S4, pure helpers, image files). End to end with a fake
  `docker` (records argv, runs a fake engine with the mount sources), the 6b fake GitHub API (now also opens and lists
  PRs, reading heads from a bare repo), and the **real** `gate-check.sh` workspace mode and `leak-check.mjs`, so the
  runner's gate files pass the real 6a parser. Also re-run after the fixture, template and manifest changes:
  gate-app-report 19, onboard-customer 20, new-workspace 31, export-template 253. Lint clean.
- **Deviations (for review):** (1) no host-mode engine at all, not even for tests (stricter than I4): tests fake
  `docker` instead. (2) `--max-turns` is not in this CLI's `--help`; the cap is `--max-budget-usd` (what is left of
  `RUNNER_MAX_COST`) plus the runner's own total check and the step timeout (E3). (3) The container user is the
  person's own uid:gid on Linux/macOS (a bind mount is otherwise not writable, nor the 600 token file readable);
  10001:10001 on Windows (Docker Desktop maps the mount). Root is warned about, not refused. (4) Gate steps get no
  writable file: the verdict comes from the engine's JSON `result` (G1 is stricter). (5) The runner works on its own
  fresh clones of the workspace and the app; the person's workspace checkout is only read (origin, WORKSPACE) and gets
  the untracked `runs/` files; the gate files go straight to the workspace origin's `main` with the person's git login.
  (6) `node_modules/` folders in the scratch copy are skipped; other `.gitignore` rules are not applied (an ignored
  build output outside Allowed paths fails the run). (7) Commit identity `Task Runner <runner@noreply.invalid>`.
- **Left / live only (AC9, the person):** the real image builds (this sandbox's network blocked Docker Hub and apk; the
  Dockerfiles are unbuilt here), the egress allowlist (Claude Code may need a host besides `api.anthropic.com`: add it
  to `egress/filter` if the live call fails), I1 live (`ls /mnt /host /run/desktop`, `find / -name key.pem` in a
  container), I5 live (`curl https://example.com` fails inside), I7 (Docker Desktop settings, tcp 2375 off), C2 on the
  PC, and the Windows paths: `cygpath` conversion, `--mount source=C:/...` and what Docker Desktop reports in
  `inspect` (`sameHost()` accepts `C:\`, `/run/desktop/mnt/host/c/`, `/host_mnt/c/`; if a live run stops with "the
  container's mount /work differs", that comparison needs the form it printed), and the token ACL by SID. Not in 6c-1:
  a token-less install step on the registry allowlist (I5 second half), sha256-object repos, updating a branch whose
  default branch moved, a fix loop (metrics `fix_loops` is always 0), PR text paths (U5: leak-check checks values, not
  paths, in PR text).
- **Question for the person:** the PR body is the brief's `## Why` (or `## Summary`) section. Customer briefs may say
  things meant for you only there; if so, add a `## Summary` section written for the customer, and the runner uses it.

### devops-cicd + qa-test (builder), 2026-12-09, review round 1

- **Fixed (review `REQUEST_CHANGES` and security gate findings):**
  - Must 1: network git calls (both clones, `ls-remote`, the workspace fetch and push, the app push, the report fetch)
    no longer set `GIT_CONFIG_NOSYSTEM`, so Git for Windows' `credential.helper=manager` and TLS settings apply; local
    calls keep it. The agent's folder is never a git repo to the runner, so no agent-written file reaches git config.
  - Must 2 / M-2 / U5: the PR body is the brief's `## Summary`, else the title only; `## Why` is never sent. New
    `prTextProblem()` stops the run at `workspace` (before any app clone or token) when the title or Summary names a
    workspace path (`specs/<id>/`, `tasks/<id>/`, `runs/<id>/`, `TASK_BRIEF.md`, `deny.txt`), the workspace's folder on
    this PC or its repo name (`ws-<customer>`). Workspace README updated.
  - Should 3: tests for the inspect read-back of `/work` from another source at the same count, and `checkMounts()`
    (exported) with a source outside this run's folder.
  - Should 4: `setup` and `--list-scratch` failures are labelled `run-task: setup:` / `run-task: list-scratch:`.
  - Should 5 / AC7: SIGINT/SIGTERM handler removes the running container, revokes the push token, writes the metrics
    file (failed step = the current step) and releases the lock (exit 130/143). Every container carries
    `--label gate-runner.pid=<pid>`; preflight removes `gate-run` containers and a customer lock whose PID is gone
    (another live run's are kept). README failed-run bullet says so.
  - Should 6 / U2: `author.*` and `committer.*` are set with `-c` on both commits (`IDENTITY`).
  - Should 7: `gate-app.sh report` gets `fwd()` paths.
  - M-1: `setup` and preflight refuse Docker Engine < 26.0.0 (25.0.4+ [25.0.5+ since the follow-up, M-1b], 23.0.11+ on those lines) and Docker Desktop
    < 4.28 (`dockerVersionProblem()`, from `docker version` server version and platform name).
  - L-1: the inspect read-back also checks `Config.User`, `Image` (= the recorded id), `no-new-privileges`, and refuses
    `host`/`container:` pid, ipc and userns modes.
  - L-3 / U3: the push is `<checked sha>:refs/heads/<branch>` to the exact `https://github.com/<app>.git`, with
    identity `url.<url>.insteadOf` / `pushInsteadOf` rewrites (the longest match wins over any prefix rule of the
    person's). The runner's pre-push hook writes the branch name in place of that one SHA before leak-check (which
    still requires the one task branch at the scanned head). Residual: a person's rule for the exact full URL ties
    and the person's own rule wins (the test fixture relies on this).
  - L-4: `unsafeName()` refuses CON, PRN, AUX, NUL, COM1-9, LPT1-9 (any extension) on Windows.
  - Token file: a UTF-8 BOM, a CR or spaces around the token are refused by a run with a clear line; `setup` rewrites
    the file as the token and one LF (same file, so its mode/ACL stays).
  - Nits taken: `mintPushToken()` (one copy), the `&&` at the PR text scan and the no-op try/catch removed. Not taken:
    the module split of `runner.mjs`, L-2 (container gone before import), L-5 (filter/LFS checks on resumed commits).
- **Tests (each file run alone, all passing):** `run-task.test.ts` 26 (was 21: SIGTERM during build, SIGTERM with a
  live push token, network/local `NOSYSTEM` split, L-3 rewrite unit, U5 workspace names; U2, U3, U5 and AC4 updated),
  `run-task-isolation.test.ts` 34 (was 28: L-1/I1 inspect cases incl. swapped mount source, `checkMounts` unit, M-1,
  token BOM/CRLF, setup/list-scratch labels, killed-run containers, L-4; S3 stale lock and parseBrief updated). Each
  new check was mutated away once and its test failed. Lint clean; `tsc` clean for these files.
- **AC9 live list, additions:** (1) an https clone of a private workspace and of a private app, and the gate-files push
  to the workspace, all with Git Credential Manager on the PC (must 1); (2) inside a build container,
  `nslookup <random>.example.com` fails (M-1) and record the Docker Engine/Desktop version; (3) the internal network's
  gateway IP and `host.docker.internal` refuse connections on common ports (M-3); (4) Ctrl+C in Git Bash during a
  build: check the container is gone, the lock released (or removed by the next run's preflight); (5) the inspect
  read-back on Docker Desktop: `Config.User`, `Image`, `SecurityOpt` and the mount `Source` forms match.

### orchestrator, 2026-12-09 (gates round 2)

- Security PASS, review APPROVE at 39290cc. Carried to the round after the AC9 live check (it will bring its own
  fixes): M-1b (Docker Engine floor 25.0.4 -> 25.0.5; Docker Desktop, which the person uses, is not affected), S-1
  (Ctrl+C can exit while a push-token revoke is in flight; the token expires within the hour), L-6/N-3 (stale-lock
  race), L-7/N-4 (SIGHUP, second Ctrl+C), L-8 (backslash paths in prTextProblem), N-1/N-2 (prTextProblem false
  positives), L-2, L-5, N-5.

### orchestrator, 2026-12-10 (live check passed)

- AC9 passed on the person's PC: Windows, Docker Desktop 4.101.0 (Engine 29.10.1), Claude Code 2.1.337.
  `bash scripts/run-task.sh setup` was OK.
- Isolation probes from the engine image on `gate-runner-net`: DNS lookup blocked; `host.docker.internal:80`, the
  network's gateway `172.19.0.1:80` and `:2375`, and `1.1.1.1:443` all blocked; only `gate-runner-egress:8888`
  reachable (I5, M-1, M-3).
- Task 1a on the public test repo `masterege96/runner-test` went preflight to report in one run with merge-gate
  success. Engine cost: build 0.0416 USD, security 0.0392, review 0.0300 (about 0.11 USD in all). The person merged
  PR 1.
- The person found about 0.11 USD too much for a tiny task and asked for a dispatcher that picks the model per step.
  That and the round-2 carried items are the follow-up below (branch `fix/6c-followup`). State DONE.

### devops-cicd + qa-test (builder), 2026-12-10, follow-up (model per step, round-2 carried items)

- **Model per step (dispatcher rules, no AI):** `modelFor()` in `scripts/lib/runner.mjs` picks a tier per engine step
  (small, default, strong). Build: default; small for a brief with a `Size` row of `small`; strong for `large`.
  Security and review: default; small when the PR's diff is small (`SMALL_DIFF`: at most 3 files and 60 changed
  lines by `git diff --numstat`, no binary file). A brief `Model` row overrides: one value for every engine step, or
  `build=opus, review=haiku` pairs. Each value must be a tier or one of the adapter's names (the allow-list);
  anything else, and a bad `Size` value, a second row, an unknown or repeated step, stops the run at `workspace`,
  before any clone. The adapter contract gains `models` (tier -> name; the runner refuses an adapter without a
  complete, plain map). `claude.mjs` maps small/default/strong to the CLI aliases `haiku`/`sonnet`/`opus` (never
  dated ids), passes `--model <alias>` and throws on any other value. 6f adapters map the same tiers to their own
  models. The container line prints the model and why (`model haiku: small diff: 1 file(s), 1 line(s)`). Each step
  line prints model and cost to 4 decimals. Metrics schema 2: each step has `model` (null for non-engine steps),
  and costs keep full precision (the total is no longer rounded).
- **Carried items:**
  - M-1b: the 25.x floor is now 25.0.5, and `26.0.0-rc*`/beta/alpha are refused. Test and README updated.
  - S-1: `revokeAll` chains on any revoke already in flight (`ctx.revoking`), so the signal handler waits for it
    before it exits.
  - N-5: after a signal the `pr` step opens no new PR (a `ctx.stopping` guard before the POST).
  - L-6/N-3: a stale lock is renamed aside and removed only if it still holds what was read. A fresh lock moved
    by mistake is linked back, never over a newer one. The lock is released only while it holds this run's line.
  - L-7/N-4: SIGHUP is handled like SIGINT (exit 129). `ACTIVE` stays set until the final revoke is done, so a
    signal during `finally` is handled. A second signal exits at once and still releases the lock.
  - L-8: `prTextProblem` turns `\` into `/` first.
  - N-1: a workspace path counts only at the start of the text or after a space, quote or bracket (optionally
    `./`), and needs a `/` after the id. So `/api/tasks/42`, URLs, `runs/2 page`, `deny.txt-like` pass.
  - N-2: the name check uses `ws-<customer>` only.
  - Not taken: L-2, L-5 (not trivial).
- **Tests (each file run alone, all passing):** `run-task.test.ts` 33 (was 26). New tests: dispatcher end to end
  (`--model` per step, step lines, full-precision metrics), Size/Model briefs incl. a big diff, refused Model/Size
  rows, S-1 group SIGINT with a slow DELETE, L-7 second Ctrl+C, SIGHUP, N-2 local origin. The SIGTERM push-token
  test now has a slow DELETE and asserts no PR POST and no gate container (N-5). L-8/N-1 cases were added to the U5
  test. `run-task-isolation.test.ts` 37 (was 34). New tests: parseBrief Size/Model, modelFor/diffSize rules, L-6
  `removeIfSame`. M-1b cases, adapter `models` contract and alias checks were added to existing tests.
  `gate-app-token` 25 and `gate-app-report` 19 were re-run after the fake API change. Fixtures:
  `gate-app-fixture.ts` gained `state.delays` (a request handled late, dropped if the client left);
  `run-task-fixture.ts` `killWhen` gained `group` and `again`. Mutations, each restored: revoke not chained (S-1
  and L-7 fail), `ctx.stopping = true` removed (N-5 and L-7 fail), no lock release on the second signal (L-7
  fails). Lint clean.
- **Live, next run on the PC:** the step lines should show `model sonnet` for build and `model haiku` for small
  gates; compare the cost with AC9's 0.11 USD.

### orchestrator, 2026-12-10 (follow-up gates)

- Security PASS, review APPROVE at 1ac3abb. Carried (Low): L-1 the small-diff tier counts lines, not bytes (cap the
  patch size too); L-2 the N-1 loosening lets `/deny.txt`, `file:specs/...`, `path=tasks/...` through
  prTextProblem (file names only, never values; add `:` and `=` as start characters). Next: the 6f dispatcher role.
