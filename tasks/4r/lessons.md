# Lessons from task 4r

New lessons for this task go here as `## L4r.<n>. <title> (<status>)` (ORCHESTRATOR.md section 8).

L11 in the frozen archive `tasks/lessons.md` (merge-gate residual risks from PR #2). The archive isn't edited (a test
checks it), so the update is here:

- S14 and the S14 second variant (retarget to `main` and re-run an old green run) are fixed by 4ca and 4cb. The
  required `merge-gate` check is the GitHub App's check: App `automationtest-merge-gate`, app id 6043332, pinned in
  branch protection (4ca live AC28). Only `main`'s `.github/workflows/gate.yml` can use the App's token, and
  gate-check's B4 rule keeps it there. Since 4cb no workflow job is named `merge-gate` (the judge job is `gate-run`).
  A check named `merge-gate` from another source (for example GitHub Actions, app 15368) does not count. See
  `specs/4ca/` and `specs/4cb/`; the remaining risks are R1-R6 in the `scripts/gate-check.sh` header.
- The other L11 items were fixed earlier: S5, S15 and S16 by 4b (PR #17, `tasks/4b/TASK_BRIEF.md`); S19 by 4d
  (`tasks/4d/lessons.md`); S20/S21 by 4h (`tasks/4h/lessons.md`); S26 and S27 by 4e (`tasks/4e/lessons.md`).
- So every L11 item has a fix, and L11 is closed here.

Closes: L11
