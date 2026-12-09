Result: APPROVE

## Fix review (eb2df8f, branch fix/6a-ws-windows)

Scope: `git diff origin/main..HEAD`, which covers scripts/new-workspace.sh (the repo-top check and the ERR trap message),
tests/integration/new-workspace.test.ts (one new test plus one new assertion) and tasks/6a/TASK_BRIEF.md (a note).

### Correctness

- The diagnosis holds. Git for Windows' `rev-parse --show-toplevel` prints `C:/Users/...` and Git Bash's `pwd -P` prints
  `/c/Users/...`, so the old line 71 could never match on Windows. On the person's machine it fails after `mkdir`, which
  fits the reported message (the ERR trap message, not a usage or die message from earlier).
- The new check (`--show-cdup` empty and `--git-dir` = `.git`, both run with `-C "$TARGET"`) is as strong as the old one.
  An empty cdup means the folder is the top of a work tree. A `.git` git dir means the repo is the folder's own `./.git`.
  If git found an enclosing repo, cdup is `../...`, and a git dir elsewhere is printed as an absolute path. Both answers
  are relative, so no path form is compared, and they come out the same on Git Bash, macOS and Linux. GIT_DIR,
  GIT_WORK_TREE and GIT_CEILING_DIRECTORIES are already unset by line 43. Git prints LF only, so `$(...)` has no `\r`.
- `$LINENO` in the ERR trap names the right line, and the `cleanup` call before it does not change that. Checked by
  making each step fail: tar gives 62, init 68, a faked `--show-cdup` of `../` gives 71, a faked `--git-dir` of
  `/x/.git` gives 71, commit gives 73, and the folder is removed each time. One exception: a sed failure is reported
  as line 66 (the `{{` guard), not 64. sed is on the left of `&&`, so it never triggers ERR itself, and the guard is
  what catches it. That is acceptable, and the message is still useful.

### Other lines on Windows Git Bash (reasoned; not run on Windows)

None of these should fail on a standard Git for Windows install:
- `dirname`, `pwd -P`, `mkdir --`, `rm -rf --`, `mv --`, `find -print0` and `grep -rq` are MSYS coreutils, findutils
  and GNU grep, and `/usr/bin` comes first in Git Bash's PATH.
- `tar -x -C /c/... --no-same-owner --no-same-permissions` is MSYS GNU tar with a POSIX path. A `host:` reading only
  applies to `-f`, not `-C`.
- sed is GNU sed, which accepts `--` after the script.
- git.exe receives `-C /c/...` converted to `C:/...` by MSYS. `HEAD:templates/workspace` does not start with `/`, so
  it is not converted. `core.hooksPath=/dev/null` and `core.excludesFile=/dev/null` become `nul` or stay as they are;
  either works.
- The symlink walk over `/c/Users/<name>`: `/c` is an MSYS mount, not a symlink. A junction on the way would be
  reported as a symlink, but that is a clear exit-2 refusal, not a silent failure.
- `GIT_CONFIG_NOSYSTEM=1` drops Git for Windows' system `core.autocrlf=true`. With `* text=auto eol=lf` in
  .gitattributes, the script itself checks out with LF.

### Findings

Must-fix: none.

Nits and follow-ups (none blocks this fix):
1. Pre-existing on macOS, not in this diff and not a Windows issue: line 64 `sed "s#...#g" -- "$f"`. BSD/macOS sed
   uses plain `getopt()`, which does not permute, so a `--` after the script is read as a file operand
   ("sed: --: No such file or directory", exit 1). The `&& mv` is then skipped, `{{` remain, and the run fails with
   "failed at line 66". GNU sed (Linux, Git Bash) is fine. This comes from reading BSD sed's argument handling, not
   from a run on a Mac. Suggested follow-up: drop the `--`. It is safe without it, because every path `find` prints
   starts with `$TARGET`, and line 23 refuses a leading `-`. Then add a run on macOS to the checklist.
2. The new test fakes only `--show-toplevel`, which the new script no longer calls. On the new code it is a regression
   guard against reintroducing a path comparison, not a model of Git Bash's path conversion. It does fail on the old
   script (checked). The real proof is the person running it again in Git Bash. If anything else fails, the line
   number will now say where.
3. `/failed at line \d+; nothing left behind/` doesn't pin the line, which is fine because pinning it would be brittle.
   A tar failure gives line 62 today.
4. Not Windows-specific, and only if someone hits it: a global `commit.gpgsign=true` with no working gpg would fail at
   line 73. A global `core.autocrlf=true` would make `git archive` write CRLF into the working files, though the
   commit is still LF. Neither is set by a default Git for Windows install, because the system config is skipped.
5. TASK_BRIEF note: accurate and appropriately hedged ("Likely cause"). It names the branch, the check and both tests.
   No change needed.

### What I ran

- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/new-workspace.test.ts`: 31 passed.
- The same test file against `origin/main`'s script (temporarily copied in, then restored, so the tree is clean):
  2 failed. They were the new Windows-path test (the old check rejects `C:/...`) and the new line-number assertion.
- `npx eslint tests/integration/new-workspace.test.ts`: clean. `bash -n scripts/new-workspace.sh`: OK.
- A manual harness (bash 5.2, Linux) with PATH wrappers failing tar, sed, git init, git commit, faking `--show-cdup`
  and `--git-dir`, and faking `--show-toplevel` as `C:/x`. The line numbers were as listed above, the folder was
  removed every time, and the fake Windows toplevel ran through to success.
- No Windows or macOS machine was available, so the Git Bash and BSD findings are reasoned, not run.

## Earlier reviews

Result: APPROVE

## Round 3a: head `39c80cd` (test comments only)

Commits since round 3 (`4e6a63a`): `3e52db2` (threat model: W3.3, W3.13 and W4.4 now describe the content-based
rule, which closes round 3 finding 2), `6e98025` (the gate files and the brief) and `39c80cd`. None of them changes
code under `scripts/` or `templates/`.

`git diff 6e98025 39c80cd` touches only `tests/integration/leak-check.test.ts`, 3 lines (around lines 902, 934 and
940). Each line gets the same trailing comment, `// a frozen archive name, as a leak case`. The test data, the
assertions and the code are unchanged. The comment satisfies the `/frozen|archive/i` filter in AC13 of
`task-scripts.test.ts` for the `tasks/lessons.md` and `tasks/decisions.md` leak cases. I haven't rerun the tests for
this comment-only change. The fix commit reports AC13 passing and leak-check.test.ts 35/35 locally. The round 3
verdict stands.

# Code review: task 6a, slice 6a-1 (PR 51, branch feat/6a-workspace), round 3

Head reviewed: `4e6a63a`. Round 2 reviewed `9d86273` (REQUEST_CHANGES) and round 1 reviewed `3249500`
(REQUEST_CHANGES). This round reviews `9d86273..4e6a63a`: 3 commits, 6 files. Reviewer: code-reviewer, 2026-12-07,
in a fresh context.

## Checks done

- I ran each test file through db-lock, one at a time:
  - `tests/integration/new-workspace.test.ts`: 30/30 passed.
  - `tests/integration/leak-check.test.ts`: 35/35 passed.
  - `tests/integration/export-template.test.ts`: 253/253 passed.
- `npx eslint` on `scripts/leak-check.mjs`, `scripts/lib/scan.mjs`, `scripts/export-template.mjs` and the three test
  files: clean. `bash -n scripts/new-workspace.sh`: OK.
- Scope: verify.sh's Allowed-paths parser over `origin/main...HEAD` finds nothing outside the allowed paths.
- Hand tests on a throwaway app repo at `4e6a63a`:

  | App path | Result |
  |----------|--------|
  | `specs/7/schema.md` | FAIL (workspace path) |
  | `tasks/incidents/x.md` | FAIL (workspace path) |
  | a customer's own `.claude/agents/code-reviewer.md` with front matter | PASS |
  | our `scripts/verify.sh` with a line added and the `framework-change-approved` lines removed | FAIL (edited copy at this path) |

## Round 2 findings: status

1. **Blocking 1 (missing note names): fixed.**
   - `WS_NAMES` now has `schema.md`, `test-plan.md`, `live-checks.md` and `decisions.md`.
   - `tasks/incidents/*.md` and `tasks/decisions/*.md` FAIL.
   - Any file in a `tasks/<id>/` or `specs/<id>/` folder FAILs, where `<id>` matches `^[0-9]+[a-z0-9]*$`.
   - There is a test, which also checks that an app's own `tasks/queue.py`, `specs/test_api.py`, `tasks/workers/` and
     `specs/v2/` pass.
2. **Should-fix 2 (front-matter marker): fixed.** `roleHeader()` matches only `# Role: <our role>` alone on its line.
   The W3.13 test covers both cases:
   - a customer's `.claude/agents/code-reviewer.md` passes;
   - our `roles/code-reviewer.md` copied to that path FAILs on both the hash and the phrase.
3. **Should-fix 3 (threat model wording): still open.** This is for security (see 2 below).
4. **Nit 4 (symlinks above the cwd): fixed.** The script now checks only the components of the target's parent path,
   and a test covers a symlinked folder above the current one. An absolute target through macOS `/tmp` is still
   refused. That is the expected behaviour, and the comment says so.
5. **Nit 5 (multibyte encodings): not changed.** It fails closed, so this is acceptable.

## Security's round 3 change: edited copies at our paths

The rule covers a file at one of our own paths: under `scripts/`, `templates/` or `.claude/`, or `AGENTS.md` or
`CLAUDE.md`. That file FAILs when at least half of our file's non-trivial lines are in it, and at least 3 of them.
Non-trivial means trimmed, 8+ characters and not only punctuation.

Reading of the code:
- The code is correct. It doesn't run when the exact-content check has already hit, and it skips symlinks.
- For bigger blobs it reads the blob again (`data` is cached only up to 4096 bytes). That is fine.
- The 3-line floor is a reasonable departure from the request, and the Handoff records it.

False FAIL risk is low:
- This repo has no `.claude/` and no `CLAUDE.md`, and its `AGENTS.md` is the `next dev` block, which is left out.
- What remains is our `scripts/` and `templates/` files. The script files are long. The small template files sit at
  paths no customer app has (`templates/template-repo/...`, `templates/workspace/...`).
- The test shows that a customer's own short `scripts/verify.sh` passes.

## Findings (none blocking)

1. **Should-fix: the task-folder rule also FAILs app files that aren't notes.** Any file under a root `specs/<id>/` or
   `tasks/<id>/` FAILs, where `<id>` starts with a digit. Checked by hand: `specs/2fa/login.spec.ts` and
   `tasks/2024/cleanup.ts` both FAIL ("workspace path"). Folders like `specs/2fa/`, `specs/3d/` and `tasks/2024/` are
   plausible in a test or job layout. Our notes are all Markdown. So limiting the task-folder rule to `.md` (and
   perhaps `.txt`) files would keep the protection and drop most of these false FAILs. If the orchestrator wants
   "anything", record it as a known false FAIL in the workspace README.
2. **Should-fix (security's file): the threat model text still differs from the code.**
   - W3.3 and W3.13 still describe exact paths under `scripts/` and `templates/`.
   - They don't describe the content-based generic names, the task-folder rule or the edited-copy rule.
   - They don't state the new limit: a customer note with another name, outside a task folder, with none of our
     content, passes.

   The security gate should bring `specs/6a/threat-model.md` in line, or record the difference in its report.
3. **Nit: one comment line in `leak-check.mjs` is long.** The header line listing the note names runs past the file's
   ~120-column style. Cosmetic.

## Summary

All blocking findings from rounds 1 and 2 are fixed and tested. The round 3 additions are correct, and their false
FAIL risk is small:
- the task folders and note names;
- the role marker, now only the `# Role:` line;
- the edited-copy rule;
- the narrower symlink walk in new-workspace.

AC1, AC2, AC5 (as reworded by the orchestrator's decision) and AC7 are met. Each W1, W3 and W5 row for this slice has
a named test. Approved. The task-folder false FAIL (finding 1) and the threat model text (finding 2) can follow in
this PR or in 6a-2.
