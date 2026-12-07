Result: APPROVE

# Code review: task 6 (PR 50, branch plan/6-new-model-v2), round 2

Head reviewed: `83fbceb`. Round 1 reviewed `a5807bd` (REQUEST_CHANGES). This round reviews `a5807bd..6e48983`
(the findings fold-in) and `6e48983..83fbceb` (old step 9 kept).
Reviewer: code-reviewer, 2026-12-07. The PR still changes only `tasks/**`, so it needs no label. `tasks/decisions/**`
counts as code, so both `specs/6/security-gate.md` and this file are needed on the branch. `specs/6/` isn't on
`83fbceb` yet.

## Checks done

- `bash scripts/board.sh`: 5a `DONE (...)` and 6a `BACKLOG` both parse. The 6a owner is now devops-cicd and
  qa-test.
- `bash scripts/lessons.sh`: "18 open". L5.12 still counts as open; see nit 3.
- I ran the 6a Allowed paths block through `verify.sh`'s own `awk | sed` (lines 111-112). It gives 11 clean globs:
  `templates/workspace/**`, `scripts/new-workspace.sh`, `scripts/leak-check.sh`, `scripts/lib/**`, the four scripts,
  `scripts/export-template.mjs`, `scripts/template/manifest.txt` and `tests/integration/**`. No note text is left in
  them.
- I checked the decision record against the step 4 thread again. Item 7 matches the person's 17:05 message ("Yes
  stop adding it, then we will do a fresh start"). The 17:25 choice is real: the person picked option 0, "Build
  Phase 1 after PR 50". The "Proposed by the orchestrator" section matches what happened: the 0.2.0 point got no
  reply, and the AutomationTest-private question had no date.

## Round 1 findings: status

1. Blocker: the decision record overstated what the person decided. **Fixed.** The person's decisions (1-7) are
   now separate from the orchestrator's proposals. "Replaces" says only that steps 5 and 10 are replaced. The plan
   maps steps 6-9 and labels the mapping a proposal. Step 9 is now settled; see the next section.
2. Blocker: the allowed paths. **Fixed.** The notes are now `#` comments, and the parse is clean. `scripts/lib/**`
   (the shared module) and `scripts/template/manifest.txt` are added, with AC7 for the manifest. AC5 explains why
   the scanners have to move.
3. Protected paths not stated. **Fixed** (under the allowed paths).
4. AC4 used commit dates. **Fixed.** Each gate file records the repo, the PR and the head SHA, and gate-check matches
   them against the GitHub API. It also binds the `app:` line across workspaces, and reads gate files from the
   workspace's `main`. AC6 tests a gate file for another SHA, repo or workspace.
5. AC5 wasn't testable. **Mostly fixed.** Framework files, workspace paths and deny/hash values are defined, and
   generic project files are excluded. One part remains, as should-fix 1 below.
6. AC3 didn't say what verify does. **Fixed.** In workspace mode `verify.sh` runs its checks in the app, reads the
   brief from the workspace and runs leak-check. Giving one flag without the other is an error. AC6 covers it.
7. Owner roles. **Fixed.** devops-cicd owns the skeleton and its README.
8. The gate-file wording. **Fixed.**
9. The plan's "private" wording and GitHub Pro. **Fixed.** Both the plan table and "Open" name GitHub Pro.
10-14. Nits. Inputs and Security sections were added, L5.12 was relabelled (see nit 3), "Task 6" is distinguished
    from old step 6, and Depends on is updated. Round 1 nit 12 (5a row) was not addressed; see nit 4.

## 6e48983..83fbceb (old step 9)

- Decision point 8 ("Old step 9 ... stays, as a task for testing the new model", 17:27 UTC) matches the person's
  17:27:56 message: "keep that a task for testing the new model". The plan's step-9 row and its heading ("only step
  9 confirmed by the person") agree with it, and the "Open" item is removed. Nits 8 and 9 below come from this
  commit.

## New findings

1. **should-fix: AC5's path rule contradicts its own carve-out.** (`tasks/6a/TASK_BRIEF.md`, AC5, first bullet.
   Owner: product-spec / devops-cicd.)
   - The rule flags "any path under `roles/`, `rules/`, `templates/`, `scripts/`". Ordinary customer apps often have
     a `scripts/` directory (seed or migration helpers) or a `templates/` directory (e-mail templates), so
     leak-check would FAIL clean apps.
   - The bullet's own note ("generic project files ... are not framework files") shows the intent is the
     framework's own files.
   - Suggested rule:
     - match whole directories only where they can't be app code: `roles/`, `rules/`, `.claude-plugin/`,
       `ORCHESTRATOR.md`, `AGENTS.md`;
     - for `scripts/` and `templates/`, match this repo's tracked file paths exactly, plus the content hash.
   - Add a "clean app with its own `scripts/seed.ts`" PASS case to AC6.
   - The brief is BACKLOG, so this can be fixed before 6a moves to SPEC_READY. It doesn't need to block this
     docs PR.

## Nits

2. **AC5 says leak-check scans "the PR title and body", but its usage line takes only `<app-dir> <base>..<head>`.**
   Before a push no PR exists yet. Either say the PR text is scanned only in the gate-check run, or give the script
   a flag for it.
3. **`tasks/5/lessons.md:79`: `lessons.sh` doesn't recognise the new status.** L5.12 is now `(decided: the new
   model, task 6)`, but `lessons.sh` closes a lesson only when the status starts with `fixed`, `closed` or `info`
   (`scripts/lessons.sh:9-10`). So L5.12 still counts as open ("18 open"). Use `(closed: decided, the new model,
   task 6)` if it should drop off the list.
4. **`tasks/5a/TASK_BRIEF.md:5` gives the decision record as the source for "no template 0.2.0".** The record now
   lists that point under "Proposed by the orchestrator, not answered by the person". Say "proposal in" instead of
   "decision", or name the section.
5. **AC4's last bullet ("S14-A, B1-B4 apply to the app repo's workflows too") is vague.** In the new model, how
   merge-gate is posted is 6b/6c work. Either name the checks 6a really runs on an app repo, or move the bullet to
   6b.
6. **AC7 doesn't say how the new files are classed (F or P).** Since the template is retired, P (never exported)
   is the simpler choice. Say which one.
7. **`tasks/6/PLAN.md` "Open": a blank line splits the list in two.** The two "now" items render as a separate
   list from the per-phase items.
8. **`tasks/6/PLAN.md`, the old-steps table, row 9, credits the 6d placement to the person.** The row reads "kept
   as a test task for the new model, in 6d (the person, 17:27 UTC)". The person said to keep it as a test task but
   didn't name a phase; 6d was the orchestrator's choice (17:28). Decision point 8 has it right. Suggested row:
   "kept as a test task (the person, 17:27 UTC); placed in 6d (orchestrator)".
9. **The 6d row in the phases table doesn't mention the to-do release.** It still says "build a new test app ...
   (replaces the ERP project)". The to-do pilot's code lives in this framework repo today, so a 6d test of the new
   model means first moving it into its own app repo and workspace. That needs saying when 6d is briefed. Add a
   clause to the 6d row, or an "Open" item.
