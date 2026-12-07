# Task 5a: one-command Phase 0 setup in the framework source (slice 5a of step 5)

| Field | Value |
|-------|-------|
| State | DONE (PR 49 merged; AC6 not done: no template 0.2.0 for now, proposed in `tasks/decisions/2026-12-07-6-new-model.md`) |
| Owner role | devops-cicd (script, manifest, README); qa-test (tests) |
| Branch | `feat/5a-setup-repo` |
| Worktree | none |
| Depends on | 4ie (template 0.1.1) |

## Why

The step 5 thread built `scripts/setup-repo.sh` while setting up erp-test, and it was merged straight into the
template repo (agent-team-framework PR 4, `d642f43`). The template must be an export of this repo
(`tasks/4id/TASK_BRIEF.md` AC-G4), so the next release would have deleted it, and it skipped this repo's gates. This
slice ports it here, gates it, and publishes it as template 0.2.0 (a feature: minor version). From now on the step 4
thread owns both repos; other threads send framework changes there (the person, 2026-12-07 16:23 UTC).

## Acceptance criteria

- [ ] AC1: `scripts/setup-repo.sh` (F), `tests/integration/setup-repo.test.ts` and `setup-repo-stubs.ts` (F) are in
  this repo, identical to `d642f43` except the test owner `halit` -> the placeholder `owner` (the shape scan allows
  only reviewed owners) and the round 2 security and review fixes listed in the Handoff; template README "Fast path" and CHANGELOG `[0.2.0]` match `d642f43`'s text.
- [ ] AC2: `bootstrap-new-project.sh`: Enter at the production URL question means "not decided"; the interactive test
  is folded into the pilot test (`bootstrap-new-project.test.ts`, P), since the copy's test file of the same name
  can't run in this repo (unfilled `package.json` and context exist only in an export).
- [ ] AC3: `scripts/template/checks.txt` allows the GitHub paths `apps` and `settings` as owners (the script opens
  `github.com/settings/apps/new` and `github.com/apps/<slug>/installations/new`).
- [ ] AC4: version 0.2.0 in the manifest and `plugin.json`; the export of the merge commit PASSes.
- [ ] AC5: the step 5 lessons (`tasks/project/lessons.md` in the template) live in `tasks/5/lessons.md`; the template
  copy of `tasks/project/**` is removed by the 0.2.0 release (the template ships only the tasks skeleton, AC-B6).
- [ ] AC6: template 0.2.0 published by the 4id procedure (tree = export, provenance in the PR, metadata scan).

## Scope

**Allowed paths** (`tasks/**` and `specs/5a/**` always allowed):

```
.claude-plugin/plugin.json
scripts/setup-repo.sh
scripts/bootstrap-new-project.sh
scripts/template/manifest.txt
scripts/template/checks.txt
templates/template-repo/README.md
templates/template-repo/CHANGELOG.md
tests/integration/setup-repo.test.ts
tests/integration/setup-repo-stubs.ts
tests/integration/bootstrap-new-project.test.ts
```

**Out of scope:** the open lessons L5.4-13 (each its own later task); `bootstrap-check.sh`.

## Destructive change?

No. Rollback: revert the PR; the template keeps 0.1.1 + `d642f43` until 0.2.0.

## Handoff (each role appends; never delete earlier entries)

### devops-cicd, 2026-12-07

- Ported from `d642f43`. Tests (one file at a time): setup-repo 16, bootstrap-new-project 437, plugin 29,
  export-template 249. Export of the branch head: PASS. Not live-tested here: setup-repo.sh's first live run was on
  erp-test (`bootstrap-check: PASS 43/43`, lessons L5.1-2).

- Round 2 (security FAIL 1-2, review should-fix 1, 2, 4): GitHub's App answer and key are piped, never passed
  through a here-string; the new App must belong to the signed-in account before its key is stored; Windows opens
  URLs with rundll32 (cmd.exe cut them at `&`); the local server answers only Host `127.0.0.1:<port>`; the origin
  URL is never printed whole; gh's error text survives `$(...)`; `REPO` takes GitHub's spelling. setup-repo tests 19.
- Left for a follow-up: review should-fix 3 (a re-run after a failed bootstrap commit or push says "already
  bootstrapped"), review nits 5-10, security notes (test hooks `SETUP_ANSWER`/`SETUP_GITHUB_API`, `bash -x`).

## Blocked (fill in only when BLOCKED)
