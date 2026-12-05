Result: APPROVE

# Code review: task 4ic (PR #41), gate.yml fetches the PR head in private repos

Reviewer: code-reviewer. Head reviewed: a997d14 (code), and 376b03a, which adds only `specs/4ic/security-gate.md`
(PASS). Base: main f315329. Inputs: `tasks/4ic/TASK_BRIEF.md` (AC-E1..E7, qa contract), `specs/4i/threat-model.md`
T8 (items 1-7) and T9, `specs/4ic/security-gate.md`, the PR diff.

No blockers. There are five nits. None of them blocks this PR.

## Re-check at 49be201 (main merged)

Scope: only the merge commit 49be201 (parents 2d1db9d and main 4fc2aa6, PR #40, slice 4ib-3; merge base f315329).
Verdict unchanged: **APPROVE**. No new findings.

- **Merge is clean.** `git diff 2d1db9d 49be201` touches exactly the 23 files main changed since f315329. For each
  file, the changed lines match main's own diff (f315329..4fc2aa6). In the other direction, the PR's diff against the
  new main (4fc2aa6..49be201) has the same changed lines as 4ic's own diff (f315329..2d1db9d), file by file. Nothing
  was dropped or added on either side. No conflict markers are left in the tree.
- **`tasks/4i/TASK_BRIEF.md` (the one conflict, Handoff).** Both entries are kept, once each: the two 4ib-3 devops
  entries ("main merged after PR #39", "template-export's first run; code review round 1"), then "slice 4ic: started".
  That is date and slice order, and the brief's last Handoff entry is 4ic's. `git show --remerge-diff` shows that the
  resolution only removes the markers and moves the 4ic entry below main's entries; it does not edit either text.
- **`tests/integration/gate-app.test.ts` (auto-merged).** Both changes are present in separate hunks: 4ib-3's
  workflow list with `template.yml` outside the template (`inTemplate`, line 1065-1066), and 4ic's `FETCH_TOKEN` line
  in the token list (line 1141).
- **`templates/template-repo/README.md` (auto-merged).** It has 4ic's step 1 text (personal account, "owner is an
  organization", line 24) and 4ic's new "Visibility" text (line 131), and 4ib-3's "Placeholder app" note with
  "no Content-Security-Policy" (line 139-141).
- **Scope.** `git diff --name-only 4fc2aa6 49be201` lists 14 paths. All are in `tasks/4ic/TASK_BRIEF.md`'s allowed
  paths (or `tasks/**`, `specs/4ic/**`). `scripts/template/manifest.txt` still has `F tests/integration/gate-fetch.test.ts`
  (line 68), and that line is still the PR's only manifest change; main's 4ib-3 manifest lines came in unchanged.
- **Tests at 49be201** (one file at a time, through `bash scripts/db-lock.sh run -- npx vitest run <file>`):
  `gate-app.test.ts` 281/281, `template-workflow.test.ts` 33/33, `bootstrap-check.test.ts` 187/187.
- **CI at 49be201** (when this was written): secrets, gate-open, gate-report success; verify, db-check and
  template-export still running; merge-gate / gate-run failure, which is expected while this file was stale for the
  head. CI must be green on the head with this file before merge.

## Findings

- **nit**: `.github/workflows/gate.yml:76`. The post-fetch check does not see credentials held in included config
  files. Owner: devops-cicd. This is the same as security finding L1. `git config --local --get-regexp` does not
  follow `include.path` / `includeIf.*.path`. From v6 on, `actions/checkout` persists credentials exactly that way:
  an `includeIf "gitdir:..."` entry that points to a file under `RUNNER_TEMP`. I checked this locally with git 2.43.
  An `http.<url>.extraheader` in a file pulled in by `includeIf.gitdir:<repo>/.git/.path` gives exit 1 (pass) with
  `--local`, **and also exit 1 with `--local --includes`**. Only the command with no file option gives exit 0.
  Adding `--includes`, as L1 suggests, is therefore not enough for the checkout form. In the later task, also fail on
  any `^include\.|^includeif\.` key in the local config. Today the static tests keep `persist-credentials: false`
  (gate-check AC23, gate-fetch AC-E2), so the risk is reduced and this does not block.
- **nit**: `scripts/bootstrap-check.sh:292` (with `:59`). This is the known issue. Suppose the owner answer is
  readable but holds an unexpected type, such as `Bot`, `user`, no owner or bad JSON. `gh_get` then succeeded and
  `GH_CODE` is empty, so `unreadable()` prints `(could not read: gh api failed)`, which is misleading. The script
  still fails closed, as the contract asks. A clearer text would be `(could not read: unexpected owner type)`. The
  test at `tests/integration/bootstrap-check.test.ts` (`OWNER_UNREAD_RE`, `[^)]+`) accepts either text. Owner:
  devops-cicd.
- **nit**: `tests/integration/gate-fetch.test.ts:531`. The label "the shape actions/checkout persists" is out of date
  for the pinned checkout v7.0.1, which persists through an included file (see the first finding). The test itself is
  still valid. Owner: qa-test.
- **nit**: `tests/integration/pilot-history-gate.test.ts:277,288`. `undo4ic`/`old` now drop empty lines on both
  sides before the line-for-line comparison. Before, comment-only lines became `""` and their positions were
  compared. The comparison is now slightly weaker: it no longer notices added or removed comment lines. It still
  compares every code line, and the change is needed because 4ic adds comment lines. The fetch-form mapping is exact
  (`FETCH_4IC.every`), so any other form fails. Acceptable. Owner: qa-test.
- **nit**: `templates/template-repo/README.md:131-133`. The README says the gate "works in public and private repos"
  before the live proof (AC-E1/E6) exists. This is fine because the template is exported only at 4id. The 4id
  release must not ship this text unless AC-E6 / AC-G3 (b) passed. The template `CHANGELOG.md` should record private
  repo support in that release. The old README pointed readers there, and `CHANGELOG.md` is not in this slice's
  allowed paths. Owner: git-release / devops-cicd at 4id.

## Checked, no finding

- **Fetch step (`gate.yml:56-72`).**
  - Quoting is correct. The outer shell expands only `$GITHUB_SERVER_URL`. `\"` and `\$` keep `"$1"` and
    `$FETCH_TOKEN` literal, so the token is only expanded by the helper's own shell and goes to git over the
    credential pipe.
  - The helper answers only `get` and exits 0 on `store`/`erase`.
  - `-c credential.helper=` comes first. Command-line config is read last, so it clears every inherited helper,
    URL-scoped ones included. The fixture's recording helpers prove this.
  - A URL-scoped helper matches the checkout's `https://github.com/<owner>/<repo>` remote.
  - The command has `--no-tags --no-recurse-submodules`, `GIT_TERMINAL_PROMPT: "0"` and no trace.
  - The `PR` regex runs before any use. A fetch failure gives one `::error::` and `exit 1` (fail closed). The
    head-SHA pin is unchanged.
  - The `--no-write-fetch-head` deviation is recorded and justified.
- **Post-fetch step (`gate.yml:73-82`).** The step has no `env:`. Any exit code other than 1 fails, so it fails
  closed on unreadable config. Output is discarded. Key names are canonical lowercase, so `extraheader$` matches
  `extraHeader`, and the fixture proves it. A URL containing `@` fails.
- **AC-E3.** No `private`/`visibility`/`github.event.repository` expression appears. The fixture runs the same block
  against a public remote and sends no Authorization header.
- **AC-E4.** Both `step P3` texts are replaced. README step 5 is the `merge-gate` environment with `GATE_APP_ID`.
- **AC-E7.** The owner line is the first line of `[settings]`. Only the top-level `owner.type` decides, read by node
  as JSON. It is read once and reused by the org-secrets check (c), with the same fail-closed outcomes as before.
  Offline mode and "not signed in" are unchanged. README step 1 matches the FAIL text.
- **Tests not weakened.**
  - `gate-app` TM29: one expected line was added.
  - `gate-check` AC23/AC24: the token count is now 3, the fetch step's token line is pinned exactly, and the read
    step is found by `GH_TOKEN`.
  - `gate-spoof` AC26: the token steps are exactly fetch and read.
  - `bootstrap-check`: the one changed expectation (an org-owned repo with readable org secrets) moves from PASS to
    the new FAIL, as AC-E7 requires. 27 new tests were added.
  - The new `gate-fetch.test.ts` attacks the design properly. It uses a real auth-requiring `git http-backend`. It
    checks argv, every file under `.git` and HOME, and base64 forms. It covers wrong and empty tokens, 9 bad `PR`
    values that send no request, and 6 planted credential shapes. It also covers a credential in the URL and an
    unreadable config.
- **Scope.** All 12 changed paths are in the brief's Allowed paths (plus `tasks/**`). `gate-check.sh` and
  `gate-report.sh` are untouched. No dependency changes.
- **Template export.** `scripts/template/manifest.txt` has `F tests/integration/gate-fetch.test.ts` in sorted order.
- **AC-E1/E6 honesty.** Both stay unchecked in the brief. They appear under "Needs the person" and in the PR body
  ("Still open ... at 4id"). The security gate lists them as residual R8. This is recorded honestly. Note that the
  `gate-run` check on this PR runs main's `gate.yml` (`pull_request_target`), so it does not exercise the new fetch.

## Tests re-run here (db-lock, one file at a time, worktree at a997d14)

| File | Result |
|---|---|
| gate-fetch | 38/38 |
| gate-check | 85/85 |
| gate-app | 281/281 |
| gate-spoof | 299/299 |
| pilot-history-gate | 29/29 |
| bootstrap-check | 187/187 |

## CI at review time

- On a997d14: `secrets` and `db-check` were green. `verify` was cancelled because it was superseded by 376b03a.
- On 376b03a: `verify` and `db-check` were running.
- `gate-run` / `merge-gate` FAIL. This is expected: the PR changes protected paths (`gate.yml`, `scripts/**`), which
  need the person's `framework-change-approved` label.
- This APPROVE stands only if `verify` is green on the final head. git-release must confirm that before merging.
