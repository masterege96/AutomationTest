Result: PASS
# Task 6c security gate: follow-up fix/6c-followup (head 1ac3abb)

Date: 2026-12-10. Scope: `git diff origin/main..HEAD` (model per step / dispatcher rules, cost output, round-2
carried items M-1b, S-1, L-6, L-7, L-8, N-1, N-2, N-5). No Critical, High or Medium finding.

## Questions asked

- **Brief rows into argv:** no injection path. Three layers: `parseBrief` accepts only `^[a-z0-9][a-z0-9.-]{0,40}$`
  values (or `build|security|review=<same>` pairs, each step once; a second row is refused); `modelRowProblem`
  then allows only the tiers or the adapter's own names (`haiku`, `sonnet`, `opus`) and stops at `workspace`
  before any clone; `claude.args` throws on any value not in `models`. argv goes to `docker` as an array (no
  shell). The adapter's own map is checked by `modelsProblem` (plain names, all three tiers) at preflight.
- **Weaker model on the gates:** "small" is computed on the same range the gates see and the runner pushes
  (`ctx.mb..ctx.head`, `--numstat --no-renames --no-ext-diff --no-textconv`): a rename counts as delete + add
  (full line counts), a binary file forces the default tier. A brief can force `strong` per step. The gate steps
  still run in full, and the deterministic checks (Allowed paths, leak-check, gitleaks, pre-push leak-check) and
  the person's own merge are unchanged, so a cheaper reviewer is a weaker second opinion, not a bypass. Accepted,
  with L-1 below.
- **N-1 and PR text:** leak-check still runs on the PR text with the deny list (`--pr-text`, both in `checks` and
  in the pre-push hook) and `scanSecret` still runs on it. The loosening lets a few workspace *names* through
  (L-2), no values.
- **Lock and signals:** race-free enough; see N-1/N-2 below.
- **Metrics schema 2:** adds only `model` per step (null or `MODEL_NAME_RE`, checked by `metricsProblem`) and
  unrounded costs. Nothing new leaks.

## Findings

### Low

- **L-1 (small diff is line-based, not byte-based).** `diffSize` counts numstat lines, so one file with a single
  300 KB minified line is "1 file(s), 1 line(s)" and both gates run on `haiku` (checked:
  `modelFor("security", ..., diffSize("1\t0\tsrc/huge.min.js\n"))` -> small). The build engine (which reads
  untrusted app content) can shape this. Not a bypass (see above), but it defeats the intent "small = easy to
  review". Suggest also requiring the patch to be small in bytes (e.g. `diff.length <= 8000` before the
  400 000 cut) for the small tier. Follow-up, not blocking.
- **L-2 (N-1 loosens more than routes and URLs).** Now passing, and the last two were caught on main:
  `file:specs/6c/x.md`, `path=tasks/6c/notes`, `see specs/6c` (no trailing `/`), `/deny.txt`,
  `C:\ws\deny.txt`. Only workspace file names, never values; the person writes the Summary and leak-check still
  runs. Suggest adding `:` and `=` to the start set, and dropping `/` from the deny.txt exclusion (or
  accepting it only after an app-looking folder). Follow-up, not blocking.

### Notes

- **N-1 (removeIfSame window).** Between the rename aside and the link back, a third run can create the lock, so
  the live run whose lock was moved aside keeps running without one (link back then fails, by design). Needs a dead
  PID plus three runs within microseconds for one customer; `releaseLock` compares content, so no run deletes
  another's lock. Accepted.
- **N-2 (name check is ws-<customer> only).** A workspace repo renamed away from `ws-<customer>` is no longer
  matched by its real name; the folder-path check and leak-check remain. Accepted (new-workspace.sh fixes the name).
- **N-3.** A signal after merge-gate success exits 130 while the metrics keep `result: pass` (failed_step stays
  null). Correct as data; the exit code says it was stopped.
- S-1 (revoke chained on `ctx.revoking`), L-7 (SIGHUP 129; second signal releases the lock and exits; `ACTIVE`
  cleared only after the final revoke, then synchronous to exit), N-5 (`ctx.stopping` guard before the PR POST),
  L-8 (backslashes normalised first) and M-1b (25.0.5 floor, 26.0.0 pre-releases refused) are correct as written.

## What I ran

- `git diff origin/main..HEAD` read in full (runner.mjs, claude.mjs, READMEs, brief, tests, fixtures).
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task-isolation.test.ts`: 37 passed.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task.test.ts`: 33 passed.
- `npx eslint scripts/lib/runner.mjs scripts/lib/engine/claude.mjs tests/integration/run-task*.ts tests/integration/gate-app-fixture.ts`: clean.
- Probes with node on `prTextProblem`, `diffSize` and `modelFor` (results above).
- Mutations, each restored (tree clean after): `removeIfSame` without the link back, `modelRowProblem` allowing
  anything: each failed its test (L-6 test, parseBrief Size/Model test).

## Earlier gates

Result: PASS
# Task 6c security gate: slice 6c-1 (head 39290cc), round 2

Reviewer: security, 2026-12-09. Repo detached at `39290cc` (branch `feat/6c-runner`). I reviewed the round-1 diff
(`git diff f07e1c7..39290cc`) closely and re-checked the whole `git diff origin/main..HEAD` against
`specs/6c/threat-model.md`. Nothing was pushed or committed.

No Critical or High findings. One Medium: the M-1 Docker version floor is one patch release too low on the 25.x
line. Rows I, C, P, S, U, G, M and E of the threat model still hold at this head.

## Findings

### Critical / High

None.

### Medium

- **M-1b (round-1 M-1 not fully fixed): the Docker Engine 25.x floor is 25.0.4, but the CVE-2024-29018 fix is in
  25.0.5.** `scripts/lib/runner.mjs:328` (comment), `:339` (`atLeast(v, [25, 0, 4])`), `:340` (message). The GHSA-mq39-4gv4-mvpx /
  GitLab advisory lists 25.0.0 to 25.0.4 as affected and 23.0.11, 25.0.5 and 26.0.0-rc3 as fixed. So an engine at
  25.0.4 passes setup and preflight but can still send DNS queries out of the `--internal` network (DNS exfiltration
  from the build container, I5). `26.0.0-rc1` and `rc2` also pass (pre-release, negligible). Fix: change the floor to
  `[25, 0, 5]`, change the message, update `tests/integration/run-task-isolation.test.ts:131,135` (move `25.0.4` to the
  refused list), `templates/workspace/README.md:97` and the Handoff line at `tasks/6c/TASK_BRIEF.md:175`. Optionally
  refuse a `-rc` suffix below 26.0.0. The Docker Desktop branch (4.28+) is fine, because the advisory says Desktop is
  not affected. The AC9 live check (`nslookup` from the build container) covers this on the person's PC in the
  meantime.

### Low

- **L-6 (new): two runs can race on a stale lock.** `scripts/lib/runner.mjs:792-809`. Run A and run B both read a
  dead PID. A removes the lock and creates its own. B then removes A's new lock (`rmSync`, `:804`) and creates its
  own, so two runs for one customer go ahead (S3). Each run has its own `mkdtemp` folder and containers, so nothing
  crosses between them, but S3's "one run per customer" is broken for that moment. Fix: remove the lock only if its
  content still equals what was read (read, compare, rename to a unique name, then unlink), or take the lock by
  renaming a temp file into place.
- **L-7 (new): small gaps in the signal path.** `scripts/lib/runner.mjs:1145-1147` and `:1171-1188`.
  - The lock can be left behind. Once the main path is in `finally`, `ACTIVE` is already `null`, so a signal there
    exits at once without removing the lock. A second Ctrl+C while the handler's `revokeAll` waits does the same.
  - The token can outlive the run. A signal that interrupts a `GET`/`POST` to `/pulls` in flight revokes the token
    while that request may still finish.
  - SIGHUP (a closed window) is not handled.

  All of these fail closed. The next preflight removes the dead lock and container, and the token expires within an
  hour. I checked that the handler can't run between the `ctx.stopping` check and `mintPushToken()`: the mint is
  synchronous and comes right after that check in `step()` (`:721`) and in the `pr` step, so no new token is minted
  after the handler starts.
- **L-8 (new): `prTextProblem` misses Windows-style workspace paths.** `scripts/lib/runner.mjs:564`. `specs\6c\x.md`
  passes; only the folder-path check turns `\` into `/`. The brief is the person's own text and leak-check still checks
  deny values, so this is defence in depth only. Fix: run the same backslash-to-slash replacement before the first
  regex.
- **L-3 residual (accepted, documented by the builder).** Suppose the person's own config has an insteadOf rule for the
  exact full `https://github.com/<app>.git`. It ties with the runner's identity rule, and the person's rule wins. The
  runner's credential helper (`:62`) gives the token for any host. So such a rule could send the App token to another
  host. Only the person can write that rule, not an agent.
- **L-2, L-5 (round 1, not taken):** still open, still Low (see the table below).

### Verified (round-1 diff, as asked)

- **System git config on network calls** (`runner.mjs:128-137`, the `net: true` calls at `:826, :863, :998, :1016,
  :1028, :1110, :1113, :1199`):
  - **Agent files can't reach git.** Network git runs only in the runner's own clones (`ctx.ws`, `ctx.repo`) or with
    no directory (`clone`). It never runs in the agent's `ctx.work` (`:876-894`). `ctx.work` gets regular files from
    `exportTree` with no `.git` in it (`isDotGit`).
  - **Only the person's config is added.** The system gitconfig is under Program Files or `/etc`, outside anything an
    agent or the scratch root can write. The global config already applied to every call in round 1.
  - **Risky keys are still overridden.** `SAFE_GIT`'s `-c` values (hooksPath, fsmonitor, attributesFile, `ext::`)
    are read last and win. On the app push, a person's push hook can't run, because the push sets the runner's own
    `core.hooksPath` after `SAFE_GIT`.
  - **The person's login can't take over the push.** I tested this (git 2.43): `-c credential.helper=` also clears
    URL-scoped helpers from the person's config, such as `credential.https://github.com.helper` (written by
    `gh auth setup-git`). Only the runner's helper is asked.
- **Exact SHA push and identity URL rewrite** (`:144, :1016-1019`):
  - **A prefix rule can't reroute the push.** I tested this: with the person's
    `url."git@github.com:".insteadOf=https://github.com/` and `pushInsteadOf=ssh://evil/`, the push URL stays
    `https://github.com/o/r.git`.
  - **The push is the checked commit.** The refspec is the 40-hex `ctx.head`, and pushing to a URL means
    `remote.origin.*` is never read.
- **Pre-push SHA-to-branch swap** (`:1007-1013`):
  - **What git gives the hook.** I tested this: git gives the hook `<sha> <sha> refs/heads/<b> <old>` as the push's
    source.
  - **The `sed` pattern is safe.** It is anchored, and `RUNNER_HEAD` is 40 hex. The branch matches
    `^[a-z]{2,12}/<id>-[a-z0-9-]+$` (`:529`), so it holds no `sed` metacharacters.
  - **leak-check covers the rest.** It still requires exactly one line, local and remote ref both the task branch,
    and the local SHA equal to the scanned head (`scripts/leak-check.mjs:386-390`). A tag or a second ref still fails.
- **Signal handling** (`:1171-1188`, `:721`, `:463`, `:1132`, `:1145`):
  - **The container is removed.** It is removed by ID, and every container carries the runner PID label for leftover
    cleanup (`:322-341`, `removeLeftovers` filters on the label and skips live PIDs).
  - **Tokens are revoked.** They are popped and the API call has a timeout.
  - **Metrics are written and the lock is released.** Nothing new starts once `stopping` is set: `step()` and
    `engineStep()` park, and the main `catch`/`finally` park too, so no `report` and no second revoke race.
- **prTextProblem / U5** (`:549-570`, `:851-853`):
  - **When it runs.** In the `workspace` step, before the app clone or any token.
  - **What the PR body is.** `## Summary` or the title only; `## Why` is gone.
  - **What it catches.** I probed it: `specs/6c/…`, `tasks/6c`, `runs/42`, `TASK_BRIEF.md`, `deny.txt`, the workspace
    repo name and the workspace folder are each caught. The PR text still goes to leak-check (`--pr-text`) and gitleaks.
- **Other round-1 changes:**
  - **Token file rewrite** (`:249-268`): the rewrite runs only in `setup`, after `lstat` refuses anything that isn't
    a regular file, and writes the same file, so its ACL or mode stays.
  - **L-1 inspect read-back** (`:417-423`): now checks User, Image, no-new-privileges and the pid/ipc/userns modes.
  - **L-4 Windows names** (`:589-591`): I probed CON, `con.txt`, `nul.tar.gz`, COM0/COM1, `conin$`, `LPT¹` and
    `aux ` (trailing space): all refused; `console.txt` is allowed.
  - **`IDENTITY`** (`:139-140`): used on both commits.

## Round-1 findings: status

| # | Status at 39290cc |
|---|-------------------|
| M-1 Docker minimum version | **Partly fixed**: there is a check now, but the 25.x floor is wrong (M-1b above); Desktop 4.28+ ok |
| M-2 PR body from `## Why` (U5) | **Fixed** (`## Summary` or title only, plus `prTextProblem`) |
| M-3 host gateway reachable | **Open, live only** (AC9 item 3) |
| L-1 inspect read-back incomplete | **Fixed** |
| L-2 container gone before import | **Open (not taken)**, Low |
| L-3 insteadOf could reroute the push | **Fixed** for prefix rules; exact-URL tie is an accepted residual |
| L-4 Windows reserved names | **Fixed** |
| L-5 filter/LFS on resumed commits | **Open (not taken)**, Low |
| `GIT_CONFIG_NOSYSTEM` on network calls broke GCM | **Fixed**, with no new way for agent files to reach git config (verified above) |

## Threat model re-check (`origin/main..HEAD`)

- **I1-I4, I6** still hold. Fixed mount list plus `checkMounts`; fuller inspect read-back; caps, read-only root and
  limits; allowlisted env; no host fallback.
- **I5** depends on M-1b and live M-3.
- **I7** is live only.
- **C1-C3** hold. Token-file ACL/mode, `lstat`, read-only secret mount, `HIDE` redaction, `sk-ant-` scan.
- **P1-P4** hold. Fixed verdict pattern; strict branch regex; brief read as data.
- **S1, S2, S4** hold.
- **S3** has the L-6 race.
- **U1-U5** hold. U3 is now strictly the exact SHA to the exact URL. U4: the helper reset clears URL-scoped helpers.
- **G1-G4** hold.
- **M1-M2** hold.
- **E1-E4** hold.

No merge call exists in the code (G4).

## Live-only checks for AC9 (the person, on the real PC)

1. HTTPS clone of a private workspace and of a private app, and the gate-files push to the workspace, with Git
   Credential Manager.
2. Record the Docker Engine/Desktop version. In a build container, `nslookup <random>.example.com` must fail
   (M-1/M-1b, I5).
3. From a build container, the internal network's gateway IP and `host.docker.internal` must refuse connections on
   common ports (M-3).
4. Ctrl+C in Git Bash (mintty) during a build. Check that the container is gone and the lock is released (or removed
   by the next preflight). Check the push token is revoked when Ctrl+C lands during the `push` or `pr` step.
5. Inspect read-back on Docker Desktop: the `Config.User`, `Image` and `SecurityOpt` values and the forms of the mount
   `Source` match what the runner expects.
6. Carried over from the threat model:
   - **I1:** `ls /mnt /host /run/desktop` and `find / -name key.pem` in the container find nothing of the host.
   - **I5:** `curl https://example.com` fails and the Claude call works.
   - **I7:** Docker Desktop settings recorded (no tcp://2375).
   - **C2:** the token is absent from `docker inspect`.

## What I ran

- `git diff f07e1c7..39290cc` and `git diff origin/main..HEAD` (`scripts/lib/runner.mjs`, the tests, the README, the
  Handoff in `tasks/6c/TASK_BRIEF.md`), read against `specs/6c/threat-model.md`.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task.test.ts`: 26 passed.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task-isolation.test.ts`: 34 passed.
- Probes with git 2.43 in a temp HOME:
  - `git credential fill` with a URL-scoped helper in the person's config, plus the runner's `-c` reset: only the
    runner's helper was called.
  - `ls-remote --get-url` and `push --dry-run` with the person's prefix insteadOf/pushInsteadOf, with and without
    `noRewrite`: no rewrite with it.
  - A pre-push hook's stdin for a SHA refspec push to a local bare repo: the full SHA as the local ref.
- A node probe of the exported `prTextProblem`, `dockerVersionProblem` and `unsafeName`.
- Advisory check: GitLab advisory for CVE-2024-29018 (fixed in 23.0.11, 25.0.5, 26.0.0-rc3).
