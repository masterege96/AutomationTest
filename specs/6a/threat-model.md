# Task 6a threat model: framework home, per-customer workspace and leak check

Author: security (Design), 2026-12-07. Base: `main` at `607ef24`. Nothing run against GitHub, nothing committed.
Updated by security at the 6a-2 gate (head `58383b2`), 2026-12-07: W1.3, W2.2, W2.4, W2.6, W2.7, W2.8, W3.3, W4.3
and section 7 (marked "6a-2 gate").
Inputs read: `roles/security.md`, `tasks/6a/TASK_BRIEF.md`, `tasks/6/PLAN.md` (security design notes),
`tasks/decisions/2026-12-07-6-new-model.md`, `specs/6/security-gate.md` (findings 1, 3, 4, 9 and note 2),
`specs/4i/threat-model.md` (style, F1-F5), `scripts/gate-check.sh` (header, S14-A/B1-B4, label rule),
`scripts/verify.sh` (args, scope check, gitleaks), `scripts/export-template.mjs` (git-objects-only reading, `esc`,
`fold`, `checks.txt` parsing, deny/hash/binary scanners), `scripts/board.sh`, `scripts/lessons.sh` (headers).

Slices: **6a-1** = `templates/workspace/**`, `scripts/new-workspace.sh`, `scripts/leak-check.sh`, `scripts/lib/**`
(the shared scanner moved out of `export-template.mjs`), manifest lines. **6a-2** = `--workspace`/`--app` for
`board.sh`, `lessons.sh`, `gate-check.sh`, `verify.sh`, gates bound to app repo + PR number + head SHA.

**What this task protects.** After 6a, two things stand between an agent and the customer: (1) the leak check, the
only control that keeps framework files, workspace notes and the person's values out of a repo the customer owns
(once pushed, treat it as disclosed for good), and (2) gate-check in workspace mode, which decides whether a gate
result in one repo approves code in another. Every byte the scripts read from an app repo (paths, blobs, commit
objects, branch names, PR text) is written by an agent or the customer: **untrusted**. Ratings: **High** = a leak
reaches the app repo, or a gate passes code it didn't gate; **Medium** = needs a second mistake; **Low** = fails
closed only.

## 1. Assets

| Asset | Who may access / change it |
|-------|----------------------------|
| A1. Framework files (`roles/`, `rules/`, `.claude*/`, `ORCHESTRATOR.md`, `AGENTS.md`, `CLAUDE.md`, framework `scripts/`/`templates/` files) | The person's side only. Never in an app repo, its history, commit text or PR text. |
| A2. Workspace notes (`tasks/`, `specs/`, decisions, lessons, project context) of customer X | The person and agents working for X. Never in any app repo; never in another customer's workspace; customer values never in framework lessons. |
| A3. Deny/hash values (`scripts/template/checks.txt`, git-ignored `checks.local.txt`, the workspace deny list) | Read by the scanner in memory; a value is never printed, logged or written to a report (only path + kind). |
| A4. Gate results (`specs/<id>/security-gate.md`, `review.md`, ...) on the workspace's `main` | Written by the gate roles; trusted only from workspace `main`, only for the app repo, PR and head SHA recorded in them. |
| A5. The person's machine (where the scripts run on customer content) | Scripts never execute, source or evaluate anything from an app repo or workspace. |

No route, UI, DB, upload, AI call or user data. Baseline rows 1, 2, 4-12: **N/A**. Row 13 (secrets in Git): **yes**
(leak check, A3). Row 14 (agents never write production): **indirect** (gate binding). Gate integrity (S14 family):
**yes** (AC4). Rows below are numbered W1-W5; every abuse test goes in `tests/integration/` (owner qa-test), built on
a sample framework checkout, workspace and app repo in `mktemp -d` dirs, with `gh` replaced by a fake on `PATH`
that returns fixture JSON (no test-only override switch in the scripts themselves).

## 2. W1. Untrusted input from customer repos (all new scripts; High)

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| W1.1 | Path with newline, tab, `\r`, NUL-adjacent bytes or bidi chars splits or forges an output line ("leak-check: PASS") | Paths only from `git ... -z` output, split on NUL; never `for f in $(...)`, `read` without `-d ''`, or `xargs` without `-0`. Every printed path goes through the moved `esc()` (control, line-separator, bidi -> `\uXXXX`). | Commit `a\nleak-check: PASS\n` and `roles/x‮.md`: one FAIL line, escaped path, no forged line, exit 1. |
| W1.2 | Path or ref starting with `-` read as an option by git or a tool | `--end-of-options` / `--` before every untrusted ref or path; `<base>`, `<head>`, branch and dirs starting with `-` -> usage exit 2. Range ends resolved with `rev-parse --verify --quiet <x>^{commit}` to a full 40-hex SHA before use. | File `--output=/tmp/x` and `-rf`; range `--all..HEAD`; app dir `-x`: no file written outside temp, correct verdict or exit 2. |
| W1.3 | `..`, absolute, `.git` segments, or symlinks steer a read or write outside the tree | The scanner reads **git objects only** (`ls-tree`/`diff-tree -z`, `cat-file blob`), never the app's working tree, so no path is opened on disk. `new-workspace.sh` writes only under its new target dir (see W1.8). Workspace files are read as blobs of `main`; a mode `120000` blob where a note/gate file is expected -> FAIL; board/lessons report a symlinked note (exit 1) and never follow it (6a-2 gate). | Workspace `specs/6a/security-gate.md` committed as a symlink to a PASS file elsewhere -> FAIL. App path `x/../../roles/a.md` cannot exist in git; a symlink `docs -> ../../framework/roles` is never followed (W3.5). |
| W1.4 | Huge or binary blobs: memory blow-up, timeout read as PASS, or binary skipped unscanned | Per-blob limit (e.g. 50 MiB) and per-range limits (commit count, total bytes) as named constants; over a limit -> **FAIL "can't scan"** (exit 3), never skip. Binary and non-UTF-8 blobs are scanned as bytes (latin1 view, as export does today) plus UTF-16 when a BOM is present. No `maxBuffer` truncation treated as success. | 60 MiB blob -> exit 3. A PNG whose bytes hold a deny value -> FAIL. UTF-16LE text holding a deny value -> FAIL. |
| W1.5 | Commit message, author/committer name or e-mail carry a value, a forged line, or shell syntax | Read each commit with `git cat-file commit <sha>` (raw object: headers, `encoding`, trailers, message) and scan all of it; never interpolated into a shell command, `sed` pattern or `printf` format. | Author e-mail = a hashed value; message with `$(touch /tmp/pwn)` and a fake `leak-check: PASS` line; `encoding ISO-8859-1` header with a latin1 deny value -> FAIL, no file created. |
| W1.6 | Branch name carries a value or breaks parsing | Branch passed as data; `git check-ref-format --branch` must accept it, else FAIL; scanned for deny/hash values and workspace paths like the PR text. | Branch `feat/<deny value>`, branch `-x`, branch with `..` -> FAIL / exit 2. |
| W1.7 | PR title/body (`--pr-text <file>`) carry a value or inject | File read as bytes, size-limited (e.g. 1 MiB, larger -> FAIL), scanned like a blob; `--pr-text` must be a regular file (not a symlink, FIFO or device). In gate-check the PR text comes from the API JSON, parsed by `jq`/node, never from env set by agents. | Body with a deny value, with `$(...)`, with a 2 MiB payload, `--pr-text /dev/zero`, a FIFO -> FAIL, never hangs. |
| W1.8 | `new-workspace.sh <customer> <app-repo>` args escape the target or inject | `<customer>` matches `^[a-z0-9][a-z0-9-]{0,38}$`; `<app-repo>` matches `^[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$` and is not `.`/`..`; target dir must not exist (no `-f`), parent must not be a symlink; skeleton copied from the framework's git objects (no symlinks, no hooks, no `.git/` content); no network, nothing created on GitHub. | `../x`, `-rf`, `a b`, `a\nb`, existing dir, symlinked parent, `owner/../repo` -> exit 2, nothing created; happy path -> one commit, `app:` line exact. |
| W1.9 | Customer repo config runs code: `core.fsmonitor`, `core.hooksPath`, `diff.external`, textconv/filters via `.gitattributes`, `includeIf` | Every git call on an app or workspace dir uses `-c core.fsmonitor= -c core.hooksPath=/dev/null --no-replace-objects` (env `GIT_CONFIG_NOSYSTEM=1`), avoids porcelain that consults the worktree (`status`, `diff` without `--no-ext-diff --no-textconv`), and reads blobs without `--filters`/`--textconv`. | App `.git/config` with `core.fsmonitor = touch /tmp/pwn` and a `filter.x.smudge`: run every new mode; marker file never created. |
| W1.10 | Scripts evaluate repo text | No `eval`, `source`, `bash -c "$var"` or unquoted expansion of repo-derived values in any changed script; `board.sh`/`lessons.sh` keep "text parsing only". | Brief/lesson with `$(touch /tmp/pwn)` and backticks in title and state; `shellcheck` clean on changed scripts (CI). |

## 3. W2. Gate binding across repos (AC4; High)

Gate file header in workspace mode (after the `Result:` first line, exact lines, each once):
`App-Repo: <owner>/<repo>`, `PR: <number>`, `Head: <40 lowercase hex>`, `Workspace: <customer>`. As built in 6a-2: any
order, `<Field>: <value>` with one space, ended by a blank line; one of the four names starting a line after it FAILs
(`templates/workspace/README.md`, gate-check header). Each field present is checked for shape first (empty or malformed FAILs), then for its binding (6a-2 round 2).

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| W2.1 | PASS for an older or different head reused | `Head:` must equal `head.sha` of `GET repos/<app>/pulls/<n>`, full 40 hex, case-insensitive compare after lowercasing; abbreviations, missing or duplicate fields -> FAIL. Commit dates never read in workspace mode. | Gate file for `HEAD~1`; abbreviated SHA; two `Head:` lines; commits with `GIT_COMMITTER_DATE` in the future -> FAIL. |
| W2.2 | Head moves between check and verdict (TOCTOU) | gate-check scans exactly `head.sha` (fetched by SHA), runs leak-check on `<merge-base>..<head.sha>`, then re-reads the PR; a changed head -> FAIL. The re-read's title and body must equal the first read's, else FAIL (6a-2 round 2, done). | Fake `gh` returns head A, then B on the second call -> FAIL. |
| W2.3 | PASS from customer A's workspace used for customer B's PR | Workspace `main` must have exactly one `app:` line matching W1.8's regex, equal (case-insensitive) to the PR's `base.repo.full_name`, and to `App-Repo:`; `Workspace:` equals the workspace's own customer id from its skeleton file. PR whose `head.repo.full_name` differs from base (a fork) -> FAIL. | Gate for another repo; workspace B's gate file copied into A; two `app:` lines; `app:` with trailing text; fork PR -> FAIL. |
| W2.4 | Wrong PR number or PR from another repo with the same number | `PR:` equals the number gate-check was asked about and the API's `number`; the API call uses the repo from the workspace's `app:` line, never from the gate file or env. Base branch (6a-2 gate decision): not checked in 6a; 6b binds it (`base.ref` = `base.repo.default_branch` of the same API answer, or the branch the merge-gate check protects), finding 2. | Gate with `PR: 7` checked for PR 8; same number on another repo -> FAIL. |
| W2.5 | Gate file read from an agent branch or the working tree | Gate files and `app:` read with `cat-file` from the workspace's `refs/heads/main` commit only; uncommitted, untracked or branch-only files are ignored. | PASS only in the working tree or on a side branch, FAIL on `main` -> FAIL. |
| W2.6 | Modified gate-check run from a branch | Workspace mode FAILs unless the framework checkout's `HEAD` equals its `origin/main` and `git diff --quiet HEAD -- scripts/` is clean with no untracked files under `scripts/` except the git-ignored `scripts/template/checks.local.txt` (6a-2 gate). `origin/main` is the local ref (never fetched). Honest limit: a modified copy can delete this check; the real guarantee is the 6c runner executing a clean `main` checkout. | Run from a branch with an extra commit, or with a dirty `scripts/lib/` file -> FAIL. |
| W2.7 | GitHub API error read as "no problem" | Any `gh` non-zero exit, non-JSON, missing field, `null`, rate limit or `state` other than `open` -> FAIL. Token never printed; only `gh`'s own credential store is used. Head and base commits must already be in the app clone; gate-check never fetches (a fetch would run the clone's credential helper, `core.sshCommand` or `url.*.insteadOf`) (6a-2 gate). `gh` runs under `GH_API_TIMEOUT` (1-3600 s, default 60); no answer in time is a FAIL, and the timed-out process group is killed (6a-2 round 2, done). | Fake `gh` exiting 1, returning `{}`, `head.sha: null`, a closed PR -> FAIL. |
| W2.8 | App repo workflows spoof merge-gate (S14-A, B1-B4) | Same checks over every `.github/workflows/*` blob of the app head tree; in app mode there is **no exempt gate file**: any reserved job id/name, the text `merge-gate`, `environment: merge-gate`, or `checks`/`statuses` write -> FAIL. 6a-2 gate decision: all of S14-A and B1-B4 apply to every app workflow, B3 included (a customer workflow without `permissions:` FAILs) and the full B2 scope list; the `gate.yml` and `drift.yml` exemptions are off. Confirmed fail closed for 6a; 6b reviews B2/B3 once branch protection requires the merge-gate check from the App's own source. | App workflow with job `merge-gate`, with `checks: write`, with `environment: merge-gate` -> FAIL; plain build-and-test CI -> PASS. |
| W2.9 | Leak check skipped by gate-check | gate-check runs leak-check itself on the PR range and the API's title/body; a non-zero leak-check exit of any kind is a gate FAIL. | Leak in a middle commit of a PR whose gate files are all PASS -> gate FAIL. |

## 4. W3. Leak-check bypasses (AC5; High)

| # | Bypass | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| W3.1 | History: file added then deleted, or only in a middle commit | Scan every commit of `git rev-list <base>..<head>` (merges included); for each, every added or modified blob from `git diff-tree -r -z -m --root --no-renames`. `<base>` must be an ancestor of `<head>` (else exit 2); gate-check computes base as merge-base of the API base SHA and head, never trusting a caller's base. | Add `roles/security.md`, delete next commit -> FAIL. Leak only in the second parent of a merge -> FAIL. Base not an ancestor -> exit 2. |
| W3.2 | Rename or move: `roles/x.md` -> `docs/x.md` | `--no-renames` (a move is an add); framework-file detection by content hash, independent of path; path checks on the new path. | `git mv` of a framework file to `docs/notes.md` -> FAIL. |
| W3.3 | Path spelling tricks: `Roles/`, `ROLES/`, NFD, `CLAUDE.MD`, trailing dot/space; a generic name holding our file | Path rules compared on a folded path (NFC + lowercase; trailing dots/spaces stripped per segment). **By name** (round 3, orchestrator decision 2026-12-07, signed off by security): only names no app uses for its own files, i.e. `roles/`, `rules/`, `.claude-plugin/`, root `ORCHESTRATOR.md`; under `tasks/`, `specs/`: our note names (`TASK_BRIEF.md`, `lessons.md`, `PLAN.md`, `schema.md`, `test-plan.md`, `live-checks.md`, the gate files, `threat-model.md`, `decisions.md`, `decisions/*.md`, `incidents/*.md`) and any `.md` file in a task folder `tasks/<id>/`, `specs/<id>/` (`<id>` folded, `^[0-9]+[a-z0-9]*$`; `.md` only since 6a-2, orchestrator follow-up (a), signed off at the 6a-2 gate: a note saved as `.txt`/`.json` in a task folder is caught only by content, known limit). **By content** for generic names (`AGENTS.md`, `CLAUDE.md`, `.claude/**`, `scripts/**`, `templates/**`): exact or normalized hash, a framework phrase, or, at one of our own exact (folded) paths, an edited copy holding at least 50% (and at least 3) of our file's non-trivial lines. | `Roles/security.md`, `Specs/6a/x.md`, `Specs/7B/Anything.MD`, `tasks/decisions.md`, NFD `ORCHESTRATOR.md` look-alike, our `scripts/verify.sh` with a line changed (also as `Scripts/Verify.sh` with CRLF), our `CLAUDE.md` content -> FAIL; `specs/2fa/login.spec.ts`, `tasks/42/data.json` -> PASS (6a-2). |
| W3.4 | Partial or edited copy (exact hash misses) | (a) hash of the exact blob and of a normalized form (CRLF->LF, trailing whitespace and final newline stripped) against every framework file of framework `main` (git objects); (b) a short `marker` list in `scripts/lib` of framework-only phrases (role header `# Role: `, `framework-change-approved`, `ORCHESTRATOR.md section`) matched in content. Known limit kept in the workspace README: heavier edits, paraphrase, base64, archives (zip/tar/gz) are not caught; review is the backstop. | CRLF copy of `roles/security.md`; 20 lines pasted from a role file with its header; generic `tsconfig.json` and `package.json` equal to ours -> PASS (excluded). |
| W3.5 | Symlinks out of the tree | Mode `120000` blobs: target text scanned for values; absolute targets or targets escaping the repo root -> FAIL. Nothing is ever followed. | Symlink `docs -> /home/<user>/framework/roles`, `x -> ../../ws/specs` -> FAIL; in-tree `a -> b` -> PASS. |
| W3.6 | Submodules | Any gitlink (mode `160000`) added or changed in range -> FAIL (its content can't be scanned; it could point at the framework or workspace repo); `.gitmodules` scanned as text. | Submodule pointing at a local framework clone -> FAIL. |
| W3.7 | Git LFS pointers (real content goes to LFS storage on push, unscanned) | Any blob that parses as an LFS pointer (`version https://git-lfs.github.com/spec/v1`) -> FAIL; `.gitattributes` with `filter=lfs` added -> FAIL. Pushes run with hooks off (W1.9), so `git-lfs`'s pre-push upload never runs. | LFS pointer for a framework file; `.gitattributes` `*.md filter=lfs` -> FAIL. |
| W3.8 | `.gitattributes` tricks: `export-ignore`, `-diff`, `binary`, `filter`, `ident`, `eol`, `linguist-*` | Irrelevant by design: scanning reads raw blobs with no attributes, filters or archive; `.gitattributes` itself is scanned like any file. | `.gitattributes` `roles/** export-ignore -diff binary` plus a configured filter that blanks content, with a framework file present -> FAIL. |
| W3.9 | Encodings hide a value | Values and text go through the shared `fold()` (NFKD, case fold, marks dropped); bytes also viewed as latin1 and, with BOM, UTF-16; deny matching on the flattened `[a-z0-9]` form as export does. Base64/hex/compression: known limit. | Value in full-width letters, with combining accents, in UTF-16, split by `-` -> FAIL. |
| W3.10 | Value in metadata, not files | Raw commit objects, branch name and PR text are scanned with the same deny/hash/marker rules. The framework and workspace **path** rules apply to tree entries only (a task id or the word `specs` in a message is not a leak). | Hashed name as author, deny value in branch, `checks.local.txt` value in PR body -> FAIL. |
| W3.11 | Other refs pushed alongside (tags, notes, a second branch) | The push wrapper/pre-push reads every `<local ref> <sha> <remote ref> <sha>` line; anything but the one task branch (tags, notes, other branches) -> FAIL; a new branch's base is the merge-base with the fetched remote default branch. | Pre-push input with a tag ref and a second branch -> FAIL. |
| W3.12 | A deny source missing or broken, so nothing is checked | `checks.txt` from framework `main` and the workspace deny list are required (missing, unreadable, or a malformed `hash` line -> exit 3); `checks.local.txt` stays optional and hash-only as today. An empty workspace deny list is allowed but stated in the output. | Delete the workspace deny list; malformed hash line -> exit 3. |
| W3.13 | False FAIL on a normal app | Generic names are framework files by content only (W3.3); generic project files (`.nvmrc`, `tsconfig.json`, `package.json`, ..., the `next dev` block of `AGENTS.md`) excluded from hash and line matching by a listed set; the role phrase is only our roles' `# Role: <name>` line. Known limit: a partial copy below the 50% line share, or an edited copy at another path, is not caught (W3.4). | Clean app with `scripts/seed.ts`, its own `scripts/verify.sh`, `CLAUDE.md`, `AGENTS.md` (`next dev` block), `.claude/` agent files, `templates/email.html`, `tasks/queue.py`, `specs/api.yaml`, `tsconfig.json`, `.nvmrc` -> PASS. |
| W3.14 | Output leaks the value it caught | Messages name commit (short SHA), escaped path or field (`author`, `branch`, `pr-text`) and kind; never the value, the matched line, or a hash. | Grep test output for each planted value and its hash: absent. |

Shared module: `scripts/lib/` exports pure functions (no work or `process.exit` on import); `export-template.mjs`
keeps its behaviour. Regression: the existing export tests pass unchanged, and a test imports the module and checks
nothing runs and nothing is printed on import.

## 5. W4. Workspace and app mix-ups (AC3; Medium-High)

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| W4.1 | One flag without the other silently falls back to single-repo mode | Exactly both or neither; one alone, either given twice, an empty value or a value starting with `-` -> exit 2 in all four scripts. Without both: byte-identical behaviour to today. | Each script with `--workspace` only, `--app` only, `--app ""`, duplicate flag -> exit 2; no flags -> same output as on `main`. |
| W4.2 | Flags swapped, or both point at the same repo, or one is the framework repo | Resolve both with `realpath`; must differ and not contain each other; `git rev-parse --git-common-dir` must differ; workspace must hold the skeleton marker file and the `app:` line; the app must hold neither; neither may be the framework repo (marker: `ORCHESTRATOR.md` + `roles/` at its root). | Swapped flags; same dir twice; app nested in workspace; framework repo as `--app` -> exit 2. |
| W4.3 | Workspace names app X but `--app` is a clone of Y | `git -C <app> remote get-url origin` parsed (https or ssh GitHub form) must equal the `app:` line; missing or other remote -> FAIL. Also `remote.origin.pushurl` (if set) must name the same repo, each key set at most once, and any local `url.*.insteadOf` FAILs (6a-2 gate). | App clone with origin `.../other` or no origin -> FAIL. |
| W4.4 | `verify.sh` lets notes into the app because `tasks/*` and gate reports are "always allowed" | In workspace mode those exceptions apply to the **workspace**, never to the app diff: any `tasks/` or `specs/` path in the app diff outside the brief's allowed paths -> FAIL in the scope check; the leak check FAILs our note names and task folders there (W3.3). Brief and allowed paths read from workspace `main`; task id from the app branch must match `^[0-9]+[a-z0-9]*$` before it is used in a path. | App branch adding `tasks/6a/notes.md` or `specs/6a/security-gate.md` -> FAIL; branch `feat/../../x-y` -> FAIL. |
| W4.5 | cwd or CI env picks the wrong repo | In workspace mode every git call uses `git -C <dir>`; `GITHUB_HEAD_REF` and other `GITHUB_*` values are ignored; branch read from the app repo. | Run from inside the framework repo with `GITHUB_HEAD_REF=feat/9-x` set -> uses the app branch. |
| W4.6 | Customer values flow into framework lessons or the board | `lessons.sh`/`board.sh` in workspace mode read the workspace only and write nothing anywhere. | Run both; `git status` of framework and app clean afterwards. |

## 6. W5. Fail closed (all scripts)

- `set -uo pipefail`; every git, node and `gh` call's exit code checked; a crash or exception in the node scanner
  exits non-zero (an uncaught error must not exit 0); any non-zero leak-check exit (1 leak, 2 usage, 3 can't scan)
  is a FAIL for its callers.
- In workspace mode a missing tool (`node`, `git`, `gh`, `gitleaks`) is a FAIL, never "skipped" as `verify.sh`
  allows locally today; gitleaks runs on the app range with the framework's fixed config, not one found in the app.
- Unknown or duplicate gate header fields, a `Result:` line not first, or an unreadable workspace `main` -> FAIL.
- Abuse tests: fake `git` that fails on `cat-file` mid-scan -> exit 3; scanner module throwing -> non-zero; `node`
  missing from `PATH` -> FAIL; timeouts/limits (W1.4) -> exit 3; every one of these prints no PASS line.

## 7. Out of scope (6b, 6c and later)

- The GitHub App, its permissions, keys, the merge-gate check on customer repos, branch protection (6b).
- The runner: cloning, the two-token split (agents' push token vs merge-gate token), installing the pre-push hook on
  the person's machine, running from a clean framework `main` checkout (6c). W2.6 and W3.11 only specify what the
  scripts check; the runner makes them binding.
- Who may write workspace `main` (today the gate roles are agents; same trust as this repo's gates), gitleaks on
  workspace repos, the person's recorded approval for risky merges (PLAN security notes), customer AI keys (6f).
- History of the app repo before `<base>` (the customer's own), git notes and tags already on the remote.
- Detecting paraphrased, encoded (base64) or archived copies of framework text (W3.4 known limit).
- (6a-2 gate) `verify.sh --workspace` runs the app's own code: `package.json` scripts, `npx --no-install` binaries
  from the app's `node_modules`, the app's Supabase config and migrations, as single-repo mode does. That is customer
  (or agent) code on the person's machine, with the person's `gh` login and other customers' workspaces in reach.
  Decision: in scope for **6c** (the runner runs it in a per-customer sandbox without the `gh` token or other
  workspaces), not 6a-2. Until 6c, workspace mode is pilot-only, on apps the person trusts. gate-check, the binding
  decision, runs no app code (checked at the gate), and nothing in verify's output is read by gate-check.
- (6a-2 gate) gate-check reads the workspace's local `refs/heads/main` and the framework's local `origin/main`. Any
  process with a shell on the machine can move them. 6c: the runner gates from a fresh fetch of the workspace's and
  framework's GitHub `main` (branch-protected), in a clean checkout.

## 8. Handoff to qa-test

Each W row above names one abuse test; the gate (`specs/6a/security-gate.md`) FAILs for any row whose test is
missing. Slice 6a-1 must cover W1.1-W1.10 (leak-check and new-workspace parts), W3.*, W5 for leak-check; slice 6a-2
covers W1.3/W1.7/W1.9 for gate-check and verify, W2.*, W4.*, W5 for the four scripts.
