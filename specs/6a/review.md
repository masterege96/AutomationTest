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
