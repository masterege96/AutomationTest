# Task 6a: framework home and per-customer workspace (phase 6a of the new model)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS |
| Owner role | devops-cicd (scripts, workspace skeleton and its README); qa-test (tests) |
| Branch | `feat/6a-workspace` (slice 6a-1, merged); `feat/6a2-cross-repo` (slice 6a-2) |
| Worktree | none |
| Depends on | PR 50 (plan) merged |

## Why

Today the agents write their notes (`tasks/**`, `specs/**`, decisions, lessons) into the same repo as the code, and
every framework script assumes that. In the new model (`tasks/decisions/2026-12-07-6-new-model.md`) the notes live in
a private workspace repo per customer and the customer's app repo holds only app code. This phase makes the framework
work across the two, and adds the check that keeps them apart.

## Acceptance criteria

- [ ] AC1: a workspace layout, written down in `templates/workspace/README.md` with a skeleton next to it: where
  briefs, specs, gate results, decisions, lessons and the project context live, and how a workspace names its app
  repo (one line, `app: <owner>/<repo>`).
- [ ] AC2: `scripts/new-workspace.sh <customer> <app-repo>` creates a local workspace from the skeleton (git init,
  first commit). It creates nothing on GitHub; the person makes the private repo.
- [ ] AC3: `board.sh`, `lessons.sh`, `gate-check.sh` and `verify.sh` take `--workspace <dir>` and `--app <dir>`.
  Without both they behave exactly as today, so this repo's own CI is unchanged; one flag without the other is an
  error, never a fall-back to single-repo mode. In workspace mode `verify.sh` runs its checks in the app repo,
  reads the brief and allowed paths from the workspace, and runs the leak check (AC5) on the app branch.
- [ ] AC4: in workspace mode, gate-check binds each gate to the exact code it gated, never by commit time (agents can
  set commit dates):
  - each gate file records the app repo, the PR number and the app head SHA it gated; gate-check FAILs unless they
    match the PR's repo, number and current head read from the GitHub API;
  - the workspace's `app:` line must name the PR's repo, so a PASS in customer A's workspace can't pass customer B's PR;
  - gate files are read from the workspace's `main`, and gate-check itself runs from the framework's `main` only;
  - the workflow checks that guard this repo today (merge-gate spoofing S14-A, B1-B4) apply to the app repo's
    workflows too.
- [ ] AC5: `scripts/leak-check.mjs <app-dir> <base>..<head> [--pr-text <file>]` FAILs when anything about to leave the person's side holds:
  - a **framework file**, by name: any path under `roles/`, `rules/`, `.claude-plugin/`, or `ORCHESTRATOR.md` at the
    app's root; by content, whatever its name: a file whose content hash (exact, or after CRLF and trailing-blank
    normalization) equals a framework file of this repo (`roles/`, `rules/`, `.claude*/`, `scripts/`, `templates/`,
    `ORCHESTRATOR.md`, `AGENTS.md`, `CLAUDE.md`), or that holds a framework-only phrase (our roles' `# Role: <name>`
    line, ...). So a customer's own `AGENTS.md`, `CLAUDE.md`, `.claude/`, `scripts/` (e.g. `scripts/verify.sh`) or
    `templates/` pass, and a copy of ours FAILs. At our own path under `scripts/`, `templates/`, `.claude/`, or as
    `AGENTS.md`/`CLAUDE.md`, an edited copy FAILs too: at least half (and at least 3) of our file's non-trivial lines
    (trimmed, 8+ characters, not only braces) are in it. Generic project files (`.nvmrc`, `tsconfig.json`, `package.json`,
    the `next dev` block in `AGENTS.md`) are not framework files (orchestrator decision, 2026-12-07, round 2);
  - a **workspace path**: our note names under `tasks/` or `specs/` at the app's root (`TASK_BRIEF.md`,
    `lessons.md`, `PLAN.md`, `security-gate.md`, `review.md`, `post-deploy.md`, `threat-model.md`, `schema.md`,
    `test-plan.md`, `live-checks.md`, `decisions.md`, `decisions/*.md`, `incidents/*.md`), any `.md` file in a task folder `tasks/<id>/` or `specs/<id>/`
    (`<id>` matches `^[0-9]+[a-z0-9]*$`), or any file there that matches by content or phrase as above; an app's own
    `tasks/queue.py`, `specs/test_api.py`, `specs/2fa/login.spec.ts` or `tasks/2024/cleanup.ts` passes (6a-2: `.md` only);
  - a **deny or hash value**: the `deny` and `hash` lines of `scripts/template/checks.txt`, `checks.local.txt` and the
    workspace's own deny list.
  It scans every commit in the range (a file added then deleted stays in history), commit messages, author and
  committer names and e-mails, the branch name and the PR title and body (from `--pr-text`), and PASSes on a clean app, including one with its own
  `scripts/seed.ts`. It runs before
  every push and again inside gate-check. The scanners move from `export-template.mjs` into a shared module that both
  use (the export script exits when loaded, so it can't be imported as it is). Known limit, written down in the
  workspace README: a content hash catches exact copies only.
- [ ] AC6: tests with a sample workspace and a sample app repo in temp dirs cover AC2-AC5, including a leak of each
  kind, a gate file for another head SHA, another repo or another workspace, one flag without the other, and
  `verify.sh` in workspace mode.
- [ ] AC7: every new tracked file is listed in `scripts/template/manifest.txt` as pilot-only (not exported), so the
  template export check stays green.

## Slices (one PR each)

- **6a-1:** AC1, AC2, AC5, AC7 and their tests (workspace skeleton, `new-workspace.sh`, `leak-check.mjs`, the shared
  scanner module `scripts/lib/scan.mjs`). Threat model rows W1 (leak-check and new-workspace), W3, W5 for leak-check.
- **6a-2:** AC3, AC4, AC6's cross-repo cases (board, lessons, gate-check, verify in workspace mode). Rows W1 (gate-check,
  verify), W2, W4, W5 for the four scripts.

## Inputs

- `tasks/6/PLAN.md` (phase 6a and the security design notes) and `tasks/decisions/2026-12-07-6-new-model.md`.
- `specs/6/security-gate.md` findings 1, 3, 4 and 9 (gate binding, workspace binding, leak-check range) are AC3-AC5.

## Security rows covered

The threat model for 6a is written by security before the build: gate files in another repo than the code (AC4),
leaks of framework files or customer values into an app repo (AC5), and the new scripts' handling of paths, commit
text and PR title and body from a customer repo as untrusted input, with an abuse test for each.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6a/{security-gate,review,post-deploy}.md` are
always allowed):

```
templates/workspace/**
specs/6a/threat-model.md      # written by security before the build
scripts/new-workspace.sh
scripts/leak-check.mjs
scripts/lib/**                # the shared scanner module (AC5)
scripts/board.sh
scripts/lessons.sh
scripts/gate-check.sh
scripts/verify.sh
scripts/export-template.mjs   # only to use the shared module
scripts/template/manifest.txt
tests/integration/**          # new test files and the tests of the scripts above
```

`scripts/**` and `templates/**` are protected paths: the PR needs the person's `framework-change-approved` label after its last
script push.

**Out of scope:** the GitHub App and onboarding (6b), the runner (6c), moving this repo's own pilot notes anywhere.

## Destructive change?

No. Every script keeps its current behaviour without the new flags. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

### devops-cicd + qa-test, 2026-12-07

Slice 6a-1, leak check: `scripts/leak-check.mjs` and `tests/integration/leak-check.test.ts` (27 tests). The existing
P lines in `scripts/template/manifest.txt` already cover both files (AC7). `export-template.test.ts` still passes (249).

**Contract.** `node scripts/leak-check.mjs <app-dir> <base>..<head> [--pr-text <file>] [--workspace-deny <file>]
[--branch <name>] [--pre-push <file>]`. Exit codes: 0 PASS, 1 leak, 2 usage, 3 can't scan. `checks.txt` is read from the
framework checkout's HEAD tree (only its `deny` and `hash` lines are used), `checks.local.txt` from that checkout's
working tree (hash lines only), and the workspace list from `--workspace-deny` (deny and hash lines only). The
framework paths and content hashes come from the same HEAD tree. `--branch` defaults to the app's checked-out branch,
and a detached HEAD is a usage error. `--pre-push` takes the pre-push hook's stdin lines saved to a file.

**Changes to `scripts/lib/scan.mjs`.** A deny value is also stored in its folded form. A new `textViews()` adds
UTF-16 LE and BE views when the bytes have a BOM or a NUL. `valueHits()` checks every view. `MARKERS` and
`markerHit()` hold the framework-only phrases.

**Rows covered, by test name** (each `it` starts with its row):
- AC5: "a framework file, a workspace path and a deny value each FAIL"
- W1.1: "a path with a forged 'leak-check: PASS' line and a bidi path: escaped, one FAIL line, exit 1"
- W1.2: "files named like options are data; ranges, app dirs and branches starting with '-' are usage errors"
- W1.4: "a 60 MiB blob is exit 3; a PNG and UTF-16LE text holding a deny value FAIL"
- W1.5: "hashed author e-mail, a message with $(...) and a forged PASS line, an ISO-8859-1 message: FAIL, nothing run"
- W1.6: "a branch holding a deny value FAILs (given or checked out); '-x' is usage; '..' is not a valid name"
- W1.7: "PR text with a value FAILs; $(...) is data; 2 MiB, /dev/zero, a FIFO and a symlink never PASS or hang"
- W1.9: "the app's git config (fsmonitor, hooksPath, filters, textconv, external diff) never runs"
- W1.10: "the script runs no shell and evaluates nothing from the repo"
- W3.1: "a framework file added then deleted, a leak only in a merge's second parent or an evil merge FAIL; a base
  that is not an ancestor is exit 2"
- W3.2: "a framework file moved to docs/ (git mv in range) FAILs on content"
- W3.3: "Roles/, Specs/, claude.md., a full-width ORCHESTRATOR.md and SCRIPTS/Gate-Check.sh FAIL"
- W3.4: "a CRLF copy of a role file and 20 pasted lines with its header FAIL; generic tsconfig.json/.nvmrc equal to
  ours PASS"
- W3.5: "symlinks to an absolute path or out of the tree FAIL, never followed; an in-tree symlink PASSes"
- W3.6: "a submodule (gitlink) FAILs; .gitmodules is scanned as text"
- W3.7: "a Git LFS pointer and an lfs filter in .gitattributes FAIL"
- W3.8: ".gitattributes export-ignore/-diff/binary and a blanking filter don't hide a framework file"
- W3.9: "a deny value in full-width letters, with combining accents, in UTF-16 or split by '-' FAILs"
- W3.10: "a hashed name as author, a deny value in the branch, a checks.local.txt value in the PR body FAIL; 'specs'
  in a message is fine"
- W3.11: "pre-push lines with a tag, a second branch or another sha FAIL; the one task branch at head PASSes"
- W3.12: "checks.txt missing, a malformed hash line, a missing or malformed workspace list, a bad checks.local.txt:
  exit 3" and "an empty workspace deny list is allowed and stated; no list given is stated too"
- W3.13: "a clean app with its own scripts/seed.ts, templates/, tsconfig.json and .nvmrc equal to ours PASSes"
- W3.14: "messages name commit, path or field and kind, never the value or its hash". Every test's `run()` also
  checks that no planted value or hash appears in the output. A path that holds a value is printed as
  "(a path holding a value)".
- W5 (leak-check): "git failing on cat-file mid-scan is exit 3 with no PASS" (this also runs with no git on PATH),
  "a scanner module that throws on import or on a scan is exit 3, no stack trace, no PASS", and "importing
  scripts/lib/scan.mjs runs nothing and prints nothing"

**Not in this slice:** W1.3 (the symlinked gate file) and W1.8 are for gate-check and new-workspace. The leak-check
side of W1.3 is W3.5. The "node missing from PATH" case in W5 is for the shell callers (6a-2).

**Limits and decisions:**
- The workspace deny list is optional here. When it isn't given, the output says so. gate-check and verify (6a-2)
  must pass `--workspace-deny <workspace>/deny.txt`. The threat model (W3.12) requires that list.
- Path rules apply at the app's root only (`roles/`, `rules/`, `.claude*/`, `tasks/`, `specs/` and the three root
  `.md` files), so `app/roles/` is fine. A root `AGENTS.md` or `CLAUDE.md`, which create-next-app now writes, FAILs
  as AC5 requires.
- Files below 32 bytes after normalization, and generic files by name (`package.json`, `tsconfig.json`, `.nvmrc`,
  `.gitignore`, ...), are left out of the content hashes.
- Per W3.10, metadata (the commit text, branch and PR text) gets the value and phrase checks but not the path
  rules.
- A branch name with bidi or control characters is not valid.
- Grafts are exit 3. A shallow clone is exit 3 only when a commit in the range lost its parents.
- W3.11 checks only what is in the `--pre-push` file. The runner (6c) must call it from the hook, and it computes the
  merge-base for a new branch.
- A content hash catches only exact or whitespace-normalized copies. The marker phrases catch some partial copies.
  Paraphrase, base64 and archives are not caught.
- `npx tsc --noEmit -p .` reports `app/layout.tsx` (LayoutProps, an existing error) and
  `tests/integration/new-workspace.test.ts` (env typing). It reports nothing in the leak-check files.

**Round 2 (after the security gate FAIL and the review), devops-cicd + qa-test, 2026-12-07.** `leak-check.test.ts`
now has 33 tests and `export-template.test.ts` has 253. eslint is clean.
- Security finding 1 (High): the content checks (framework hash, normalized hash, phrases, LFS pointer) now run on
  every blob, whatever its mode. A blob committed both as a symlink and as a file gets the same result. Test: "W3.2/
  W3.4/W3.7: the same framework blob as symlink `a` and as tools/lock.sh in one commit FAILs; so does an LFS
  pointer". The legacy `hawser.github.com` LFS prefix is in that test too (finding 6).
- Security finding 2: a path that isn't valid UTF-8 FAILs ("path not UTF-8") and isn't printed. Test: "W3.9/W3.10:
  a path that isn't valid UTF-8 (a latin1 name holding a hashed value) FAILs without being printed".
- Security finding 3: a commit `encoding` outside UTF-8, US-ASCII, ISO-8859-* and Windows-125x FAILs. Test: "W1.5: a
  commit whose encoding isn't ASCII-compatible (IBM037, UTF-16) FAILs; ISO-8859-1 and UTF-8 don't".
- Review 3: the role marker is now only our roles' header: `# Role: <name of a roles/*.md file>` alone on its line,
  or the front matter `name: <role>` followed by `description:`. `roleHeader()` in scan.mjs builds it from the
  framework's HEAD tree. Test: "W3.13: '# Role: web server' in Ansible YAML and '# Role: admin' in an RBAC doc PASS;
  our role header FAILs".
- Review 4 and 11 (orchestrator decision): framework files are found by content wherever the name is generic. AC5
  above is reworded to match. `roles/`, `rules/`, `.claude-plugin/` and `ORCHESTRATOR.md` stay name-based. Root
  `AGENTS.md`, `CLAUDE.md`, `.claude/**`, `scripts/` and `templates/` FAIL only on a content hash or a phrase. Under
  `tasks/` and `specs/`, only our note names FAIL by name. The framework's own `AGENTS.md` is only the `next dev`
  block, which every Next.js app has, so it is left out of the hashes. Tests: "content-based names: a customer's own
  CLAUDE.md, AGENTS.md (the next dev block), .claude/, scripts/verify.sh, templates/ and tasks/ folder PASS" and
  "content-based names: our CLAUDE.md/AGENTS.md/.claude/scripts/templates content and our tasks/specs note names
  FAIL". The AC5, W1.1, W3.1 and W3.3 tests now use our note names.
- Review 5: the export is stricter than in 4i, never looser. The comment above `valueHits()` in scan.mjs lists the
  changes: (a) folded deny values, (b) UTF-16 views and the folded file name, (c) a deny line with no letters or
  digits now fails, (d) "hashed value" comes before the file name's shape findings. Each is pinned by a test named
  "6a stricter scan (a)" to "(d)" in export-template.test.ts.
- Review 9 (nits): the grafts check is a single `lstatSync`. The `.gitattributes` lfs check reuses the first read.
  A symlink target longer than 4096 bytes FAILs. `--workspace-deny` stays optional; 6a-2 must pass it (W3.12).
- Earlier limits that no longer hold: the exact-path rule under `scripts/` and `templates/`, and the name-based FAIL
  on `AGENTS.md`/`CLAUDE.md`. The rest of the list above stands. A new limit: a customer note under `tasks/` or
  `specs/` with another name, and none of our content, passes.


### devops-cicd (new-workspace), 2026-12-07

- `scripts/new-workspace.sh` and `templates/workspace/**` (AC1, AC2; threat model W1.8, W1.9, W1.10).
  `tests/integration/new-workspace.test.ts`, 29 tests: happy path (one commit on main, `WORKSPACE` exact, no
  placeholder left, no remote), target dir, 20 refused inputs (customer and app names against GitHub's rules,
  `$(...)`, `#`, newline, `-x`, `.git` suffix, argument count) with nothing created, existing target, symlink as the
  parent and further up, inherited `GIT_DIR`/`GIT_WORK_TREE` (nothing committed elsewhere), a failure after the
  folder exists (nothing left), a skeleton with a symlink (refused), no git identity (exit 1, nothing left).
- Round 2 (security 4, review 2, 6, 7): GitHub name rules, symlink anywhere on the target path, `GIT_*` location
  variables cleared, the new repo's toplevel checked, identity checked outside any repo, no `sed -i`, global
  excludes ignored. Not done: `git archive` honours the framework's own `.gitattributes` (trusted, our repo).

**Round 3 (security gate at 9d86273, two Medium findings), devops-cicd + qa-test, 2026-12-07.**
`leak-check.test.ts` now has 35 tests. eslint is clean. AC5 is reworded to match.
- Workspace notes: `schema.md`, `test-plan.md` and `live-checks.md` are now note names. Any file in a task folder
  (`tasks/<id>/` or `specs/<id>/`, `<id>` matching `^[0-9]+[a-z0-9]*$`) FAILs. Test: "workspace notes:
  specs/6a/schema.md, test-plan.md, live-checks.md and tasks/6a/notes.md FAIL; task folders FAIL; an app's own tasks/
  and specs/ files PASS". That test also checks that `tasks/queue.py`, `specs/test_api.py`, `tasks/workers/` and
  `specs/v2/` pass.
- Edited copies at our own path: when an app path equals one of our files' paths (folded) under `scripts/`,
  `templates/` or `.claude/`, or `AGENTS.md`/`CLAUDE.md`, the file FAILs if at least half of our file's non-trivial
  lines are in it. Non-trivial means trimmed, 8+ characters, not only braces or punctuation. Test: "edited copies at
  our path: scripts/verify.sh and templates/TASK_BRIEF.md with one line changed FAIL; the app's own scripts/verify.sh
  PASSes".
- **Departure from the request:** the check also needs at least 3 shared lines, and framework files with fewer than
  3 non-trivial lines are skipped. Otherwise a one-line file of ours, or a common shebang plus `set -euo pipefail`,
  would FAIL a customer's own script.
- Review items for round 3: `tasks/decisions.md` and `tasks/incidents/*.md` FAIL too (the same "workspace notes"
  test). The role phrase is now only the `# Role: <name>` line. Front matter (`name: <role>` then `description:`) no
  longer counts, because customers' own Claude Code agent files use that shape. The W3.13 role test now also checks
  that a customer's `.claude/agents/code-reviewer.md` with that front matter PASSes, and that our real
  `roles/code-reviewer.md` copied there FAILs on both the content hash and the `# Role:` line.
- Limit: an edited copy at another path, and a moved file with heavier edits, are still caught only by the markers
  (W3.4 known limit). The `next dev` block in `AGENTS.md` and the generic file names are left out, as for the hashes.

### orchestrator, 2026-12-07

- 6a-1 gates: security PASS and review APPROVE at 4e6a63a (round 3); the next commit only adds security's own
  threat-model edit (W3.3, W3.13, W4.4).
- Follow-ups for 6a-2: limit the task-folder rule to `.md` files (review r3 should-fix 1: `specs/2fa/login.spec.ts`
  and `tasks/2024/cleanup.ts` FAIL today); gate-check and verify always pass `--workspace-deny <workspace>/deny.txt`
  and run leak-check with a timeout that counts as a FAIL; known limits in W3.13 (partial copies under 50% at our
  path, edited copies at another path).

### devops-cicd + qa-test (6a-2), 2026-12-07

Slice 6a-2: AC3, AC4, AC6's cross-repo cases, and the two orchestrator follow-ups. Files: `scripts/board.sh`,
`scripts/lessons.sh`, `scripts/gate-check.sh`, `scripts/verify.sh`, new `scripts/lib/workspace.sh` (pilot-only through
the existing `P scripts/lib/**` line; a second line for it would be "classified twice"), `scripts/leak-check.mjs`,
`templates/workspace/README.md`, `scripts/template/manifest.txt` (`P tests/integration/workspace-mode.test.ts`), new
`tests/integration/workspace-mode.test.ts`, `tests/integration/leak-check.test.ts`.

**Contract.**
- `board.sh | lessons.sh --workspace <dir> --app <dir>`; `verify.sh --workspace <dir> --app <dir> [--base <b>] [--no-db]`
  (`--brief` refused); `gate-check.sh --workspace <dir> --app <dir> --pr <n>` (`--base/--head/--branch` refused). Both
  flags or neither: one alone, twice, empty, or a value starting with `-` is exit 2 (W4.1). Without the flags nothing
  changes: the scripts never load the lib, and a test compares all four with their copies at `db2ec00`.
- `scripts/lib/workspace.sh` `ws_setup` (W4.2, exit 2): both dirs resolved, different, not nested, each the top of its
  own git repo, different git common dirs, neither inside, around or sharing a repo with the framework, nor holding
  `ORCHESTRATOR.md` + `roles/`. The workspace's `refs/heads/main` has `WORKSPACE` as a regular file with exactly one
  `customer:` and one `app:` line (W1.8 patterns), nothing else. The app has no `WORKSPACE` (worktree or HEAD).
  W4.3 (exit 1): `remote.origin.url` and, if set, `remote.origin.pushurl` are github.com https/ssh URLs naming the `app:`
  repo (case-insensitive); a local `url.*.insteadOf` FAILs.
- W1.9/W4.5: in workspace mode every git call goes to `-C <dir>` with `core.fsmonitor=false`, `core.hooksPath=/dev/null`,
  `core.attributesFile=/dev/null`, `diff.external=`, `core.untrackedCache=false`, `log.showSignature=false`,
  `--no-replace-objects`, `GIT_CONFIG_NOSYSTEM=1`; the same settings go to child processes through `GIT_CONFIG_COUNT`.
  Inherited `GIT_*` location variables are dropped. `GITHUB_*`, `FRAMEWORK_*` and `PR_*` are not read.
- board/lessons copy `tasks/lessons.md`, `tasks/*/TASK_BRIEF.md` or `tasks/*/lessons.md` from workspace main (cat-file)
  into a temp dir and run the old logic there; a symlink or unsafe path is reported (exit 1) and not read (W4.6, W1.3).
- gate-check (header of the script has the full rule list): framework checkout `HEAD` = its `origin/main`, nothing
  changed or untracked under `scripts/` except the git-ignored `checks.local.txt` (W2.6); `gh api
  repos/<app: line>/pulls/<n>`, parsed by node in the lib (W2.7: gh error, non-JSON, missing field, null, wrong number,
  not open, base repo not the `app:` repo, fork or gone head repo: FAIL); head and base must already be in the app
  clone (gate-check never fetches: a fetch would run the clone's credential helpers); task id from the API's head ref;
  gate files from workspace main; spoof checks on every app workflow, no exemption (W2.8); leak-check on
  `merge-base(base.sha, head.sha)..head.sha` with the API's ref, title and body and `deny.txt` from main (W2.9); a
  second API read at the end must give the same head (W2.2).
- verify: checks run in the app clone; brief `tasks/<id>/TASK_BRIEF.md` from workspace main, `<id>` from the app's own
  branch and `^[0-9]+[a-z0-9]*$`; `tasks/**` and the gate files are not always allowed (W4.4); gitleaks is required and
  runs on `merge-base..HEAD` with the framework's `scripts/template/gitleaks.toml` (the repo has no `.gitleaks.toml`),
  an empty `--gitleaks-ignore-path`, `--ignore-gitleaks-allow`, `GITLEAKS_CONFIG*` unset, and log options
  `--no-ext-diff --no-textconv --no-show-signature`; a `[leak check]` section runs leak-check with `deny.txt`.
- Follow-up (b): gate-check and verify always pass `--workspace-deny` (deny.txt from workspace main, written to a temp
  file; missing or a symlink FAILs) and run leak-check under a timeout: `LEAK_CHECK_TIMEOUT` seconds, 1-3600, default
  600; no result in time, or a malformed value, is a FAIL.
- Follow-up (a): leak-check's task-folder rule applies to `.md` files only (AC5 reworded above).

**Gate file header (workspace mode).** Line 1 `Result: PASS` / `Result: APPROVE` (or `**Result:** ...`, as today).
Lines 2.. until the first blank line: exactly `App-Repo: <owner>/<repo>`, `PR: <n>`, `Head: <40 hex>`,
`Workspace: <customer>`, any order, each once, `<Field>: <value>` with one space. Unknown, repeated or missing fields,
a header line of another shape, or one of the four names starting a line after the blank line: FAIL. Written down in
`templates/workspace/README.md` and the gate-check header.

**Rows covered, by test name** (`workspace-mode.test.ts`, 26 tests, all pass):
- W4.1: "W4.1: --workspace or --app alone, an empty or '-x' value, or a flag twice is exit 2 in all four scripts,
  never single-repo mode"; "W4.1: without the flags the four scripts print exactly what main's copies print (board,
  lessons, gate-check, verify)"
- W4.2: "W4.2: swapped flags, one dir twice, an app inside the workspace, the framework as either dir, ..."
- W4.3: "W4.3: an app clone whose origin is another repo, missing, not github.com, with a different push URL or
  rewritten by insteadOf: exit 1 in all four scripts"
- W4.4: "W4.4: an app branch adding tasks/1a/notes.md or specs/1a/security-gate.md FAILs ..."
- W4.5: "W4.5: run from inside the framework with GITHUB_HEAD_REF=feat/9-x set, verify.sh reads the app's own branch"
- W4.6 and W1.3 (board/lessons): "W4.6/W1.3: board.sh and lessons.sh read the workspace's main only ..."
- AC4: "AC4: gate files on the workspace's main bound to the app repo, PR number, head SHA and workspace PASS; ..."
- W2.1 to W2.9: "W2.1: a gate for HEAD~1, ...", "W2.2: the PR's head moves ...", "W2.3: a gate for another repo, workspace
  B's gate copied into A, ...", "W2.4: a gate with PR: 7 checked for PR 8, ...", "W2.5: a PASS only in the workspace's
  working tree or on a side branch, ...", "W2.6: gate-check run from a framework checkout with an extra commit, ...",
  "W2.7: gh exiting 1, non-JSON, {}, ...", "W2.8: app workflows with a merge-gate job, ...", "W2.9: leaks of each kind
  with PASS gate files FAIL the gate: ..."
- W1.3 (gate-check, verify): "W1.3: a gate file or deny.txt committed on the workspace's main as a symlink ...", "W1.3:
  a brief committed on the workspace's main as a symlink, or only on a side branch: FAIL, not followed"
- W1.7 (gate-check): "W1.7: a PR body with $(...) and backticks is data; a 2 MiB body FAILs (can't scan); nothing runs"
- W1.9: "W1.9: the app's fsmonitor, hooksPath, clean/smudge filters, textconv, external diff and gpg program never run
  in gate-check, verify, board or lessons" (it also proves the trap fires for a plain `git status`)
- W5: "W5: board.sh and lessons.sh with git missing from PATH, ...", "W2.9/W5: deny.txt missing on the workspace's main,
  a leak-check that never finishes (LEAK_CHECK_TIMEOUT) or a malformed timeout: FAIL", "W5: in workspace mode a missing
  gitleaks or node is a FAIL, never a skip; ...", and W2.7's gh/node/git-missing cases
- AC3/AC6: "AC3: end to end: brief from the workspace's main, scope, gitleaks with the framework's config, leak check
  with deny.txt, the project steps: PASS", "AC3: leaks of each kind on the app branch FAIL verify's leak check: ..."

Other test runs (one file at a time, through db-lock): leak-check 35, task-scripts 35, new-workspace 30, gate-check 87,
gate-spoof 299, verify-fixes 123, export-template 253, all pass. eslint clean on the changed TS/MJS files;
`tsc --noEmit` reports only the known `app/layout.tsx` error. shellcheck was not run: it isn't installed here and
running a downloaded copy was refused; CI's shellcheck step decides.

**Decisions and departures.**
- `gate-check.sh` gets a third flag, `--pr <n>`: the PR number can't come from anywhere else safely.
- AC32 of task 4c (gate-check.sh names no node/python/jq) still holds for the file: the node parts of workspace mode
  (the PR JSON reader, leak-check) live in `scripts/lib/workspace.sh`. Workspace mode does need node (W1.7, W2.9).
- W2.8: every app workflow gets S14-A and B1-B4, B3 included, so a customer CI file without `permissions:` FAILs. The
  threat model lists only reserved names, merge-gate text, the environment and checks/statuses write; I kept B3
  (fail closed). Security to confirm or relax.
- The PR's base branch is not checked (any base of the app repo); the gate binds repo, number and head only.
- verify in workspace mode lists committed changes and untracked files only: a worktree diff of tracked files would
  run the clone's clean filters (W1.9). The leak check and gate-check see every commit. The app's own package.json
  scripts still run, as in single-repo mode: that executes app code by design (A5 limit; the 6c runner's sandbox).
- `LEAK_CHECK_TIMEOUT` is an env knob (default 600 s); a smaller value only fails sooner, a bad one FAILs.
- Exported copies of the four scripts (F lines) have no workspace mode: without `scripts/lib/workspace.sh` they stop
  with exit 2. The export test still passes.
- W4.2 errors are exit 2, W4.3 errors exit 1 (a FAIL), in all four scripts.

**For security (threat model wording, not edited here).** W3.3/W3.13: the task-folder rule is `.md` files only. W2.6:
the git-ignored `scripts/template/checks.local.txt` is the one untracked file allowed under `scripts/`. W2.8: B3 and
the drift.yml/gate.yml exemptions (off in workspace mode). W4.3: push URL and `insteadOf` are checked too. W2.7: head
and base must be in the app clone (no fetch). W1.3: board/lessons report symlinked notes. Header format above (W2).

**Limits.** W2.6 is only as strong as the runner (a modified copy can drop the check). Uncommitted tracked edits are
not in verify's workspace-mode scope list. `gitleaks` scans the branch range only, not the app's whole history.

**Round 2 (review CHANGES_REQUESTED, security PASS with Low findings), devops-cicd + qa-test, 2026-12-07.**
`workspace-mode.test.ts` now has 27 tests. Other runs (one file each, via db-lock): task-scripts 35,
pilot-history-tasks 4, pilot-history-gate 29, db-lock 65, gate-check 87, gate-spoof 299, verify-fixes 123, export-template
253, new-workspace 30, leak-check 35; all pass.
- Review 1 (must-fix): every header field that is present is checked against its pattern (App-Repo `<owner>/<repo>`,
  PR digits, Head 40 hex, Workspace customer id) and then its binding; an empty value FAILs. Test: the W2.1 table gains
  the four empty-value cases, an all-empty header and a wrong-shape case (`acme-co/shop/x`, `07`, `Acme`).
- Security S1: the second API read must also give the same title and body (compared byte for byte with what
  leak-check scanned). Test: W2.2, a changed body and a changed title on the second read FAIL.
- Security S3: verify.sh reads `$CHANGED` one path per line (`while IFS= read -r`) in the scope check and the
  fallback secret scan, in both modes, so a path is never glob-expanded or split on spaces. Paths that hold a newline
  are quoted by git (core.quotePath), so a line loop is enough; I didn't use `-d ''`. Single-repo output is otherwise
  the same (the db2ec00 comparison test still passes). Test: "W4.4/S3: a committed path with a glob character
  (sr?/e.ts) deleted from the working tree is still checked ..., in workspace and single-repo mode".
- Security S4: `gh api` runs under `ws_timeout` (`GH_API_TIMEOUT`, 1-3600 s, default 60); no answer in time or a bad
  value FAILs. Test: W2.7, a fake gh that sleeps 60 s with `GH_API_TIMEOUT=1`.
- Review 2: `ws_timeout` starts the command in its own process group (job control on while it starts) and kills the
  whole group on a timeout. Test: W2.9/W5, the hanging leak-check starts a child `sleep`, which must be gone after the
  FAIL, and no "Terminated" line is printed.
- Review 3: `templates/workspace/README.md` says a customer workflow without `permissions:`, with a B2 write grant, a
  reserved merge-gate name or the text `merge-gate` fails the gate in workspace mode, by design.
- Review 4: board.sh and lessons.sh say "the workspace's main has no tasks/ directory" in workspace mode. Test: the
  W5 board/lessons test.
- Review 5: the verify.sh header says the test lock lives in the app clone's git dir in workspace mode.
- Security 2 (the PR's base branch is not checked) is left for 6b, as the orchestrator decided.
- CI, db-lock AC34 (verify.sh sources nothing): `scripts/lib/workspace.sh` can now also run as a command (`bash
  workspace.sh setup|blob|secs|leak-check|tasks ...`). verify.sh, board.sh and lessons.sh call it as a separate process
  and read its output as data (`setup` prints four values, then `unset GIT_x` / `export GIT_x=value` lines that
  verify.sh applies name by name, never evaluated). gate-check.sh still sources the lib: it uses about fifteen helpers
  and shares state (FAIL, HEAD_REF, the temp dir) with the spoof section, AC34 doesn't cover it, and W2.6 requires the
  lib to be the framework's clean origin/main. db-lock.test.ts: 65 pass.
- CI, pilot-history-gate AC13/AC19: gate-check.sh's single-repo lines are back to their exact text. All workspace code
  sits in one block from `# >>> 6a-2 workspace mode` to `# <<< 6a-2 workspace mode`, plus 9 single lines ending in
  `# 6a-2 workspace mode`: the original argument loop is restored after the block (the block consumes the arguments
  when a workspace flag is given), and workspace mode is switched on by added lines (`is_gate=0`, `changed=1`, the B2
  grant FAIL before the drift exception, a second trap, the re-read). The test's new `undo6a2` removes exactly the
  block and the marked lines (it checks there is one block and at most 12 marked lines) before the line-for-line
  comparison with 2ba244c. pilot-history-gate.test.ts: 29 pass. pilot-history-tasks, verify-fixes and task-scripts pin
  no script text that changed.

**Round 3 (review), devops-cicd + qa-test, 2026-12-07.** gate-check.sh reads `--workspace`, `--app` and `--pr` only
in flag positions (a copy of the arguments, read in pairs), so one of them as a flag's value (`--branch --pr`) stays
single-repo mode with every argument kept; workspace-mode.test.ts W4.1 checks this against db2ec00 (`--head` at the
passing commit still PASSes). pilot-history-gate.test.ts now pins the 9 marked lines by their text (one block rule
kept). pilot-history-gate 29, workspace-mode 27, gate-check 87, gate-spoof 299 pass.

### orchestrator, 2026-12-09 (6b live check, part 3)

- On the person's Windows PC, `new-workspace.sh gatetest <owner>/gate-test ~/ws-gatetest` printed only "failed;
  nothing left behind". Likely cause: the "repo is the new folder itself" check compared `git rev-parse
  --show-toplevel` (Git for Windows prints `C:/...`) with Git Bash's `pwd -P` (`/c/...`), so it never matched.
  Fix (branch `fix/6a-ws-windows`): the check asks git instead whether there is no way up to the top
  (`--show-cdup` empty) and the git dir is `./.git`, with no path comparison. The ERR trap now names the failing line
  so the next failure says where. Tests: "works where git prints a Windows path for the top folder" (fails on the old
  script) and the existing "a failure after the folder exists" now checks the line number.

## Blocked (fill in only when BLOCKED)
