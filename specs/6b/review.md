Result: APPROVE

## Round 2 (3611ac4)

Diff `bc8d482..3611ac4`. Rerun once each: gate-app-create 15, gate-app-token 23, gate-app-report 17,
onboard-customer 19, approval-label 5, workspace-mode 27, pilot-history-gate 29, gate-check 87; all pass. A mutation
back to a 12-character head compare fails 2 report tests (restored).

Earlier items: should-fix 1 (`app.json` is written before the ACL check, and a rerun re-grants and re-checks), 2 (plan
refused only on `free`, and a 403 on the protection PUT gives the Pro hint) and 3 (AC6 revised: public repo, `ME` from
`gh api user`, one window, `PR` parsed from `gh pr create`, each block starts with `cd`) are resolved. Nits 4-7 are
done too.

The new Windows path is correct for Git Bash. whoami, icacls and taskkill are started by node from
`%SystemRoot%\System32` by full path, so there is no MSYS path conversion and no shadowing. The CSV SID regex takes
the last field. The `/save` file is read as UTF-16LE, a protected DACL is required, and each allow ACE must be the
SID, SY or BA (6 fields, anything else fails closed). The temp folder comes from the kept TEMP/TMP, and paths with
spaces are passed as argv. The env allow-list keeps everything gh, git and node need on Windows (APPDATA,
USERPROFILE, SYSTEMROOT, PATH, matched case-insensitively). The full-head line in gate-check.sh is inside the
workspace block only; the brief's scope was extended for it.

New:

8. **nit**, `scripts/lib/gate-app.mjs`, the `mySid` hint and `aclHint` fallback (devops-cicd). They say
   `MSYS_NO_PATHCONV=1 whoami /user ...`, but in Git Bash `whoami` (even `whoami.exe`) is Git's coreutils
   `/usr/bin/whoami`, which rejects `/user`. Use `/c/Windows/System32/whoami.exe /user /fo csv /nh`. This only matters
   when the check has already failed.

Open question unchanged: whether an App token sees `protection...checks[].app_id` on the branch read. It fails
closed, and AC6 checks it.

## Round 1 (bc8d482)

Task 6b code review (code-reviewer), diff `f659d6a..bc8d482` (PR 53). Inputs: `tasks/6b/TASK_BRIEF.md` (AC1-AC7,
builder handoff, departures 1-9, AC6 steps), `specs/6b/threat-model.md`.

Re-run here, one file at a time under `scripts/db-lock.sh`: approval-label 5/5, gate-app-create 15/15, gate-app-token
22/22, gate-app-report 16/16, onboard-customer 18/18, task-scripts 35/35, pilot-history-tasks 4/4, pilot-history-gate
29/29, pilot-history-bootstrap 15/15, export-template 253/253, plugin 29/29. Mutation spot checks (each restored with
`git checkout`): dropping the `app_id` pin in `protectionPins`, dropping `repository_ids` from `mint`, and letting
`--dry-run` PUT the Actions setting each make tests fail.

API shapes match GitHub: manifest conversion, `GET /app`, `GET /repos/{r}/installation`, access_tokens with
`repository_ids` and `permissions`, `DELETE /installation/token`, check-runs POST and list, protection PUT
(`checks [{context, app_id}]`, `strict`), the tag ruleset, and `/installation/repositories`. All paths are within the
brief's scope. The AC7 manifest lines are right: `P` lines, and `scripts/lib/**` is already `P`.

## Findings

1. **should-fix**, `scripts/lib/gate-app.mjs:465-472` (devops-cicd). `create` writes the key, then runs icacls and
   `keyFile`, and only then writes `app.json`. If the ACL step or check fails (non-English Windows, departure 7, or an
   unexpected ACE), the run stops with the App made on GitHub and the key on disk but no `app.json`. Every rerun then
   hits line 442 ("key exists but no App record ... put the matching app.json back"), a record the person never had.
   Fix: write `app.json` straight after the key, so a rerun takes the verify path (M6) once the ACL is fixed.
2. **should-fix**, `scripts/lib/gate-app.mjs:719` (devops-cicd). A private repo is refused when `plan` is missing,
   not only when it is `free`. `setup-repo.sh:105-106` refuses only on `free`. Uncertain: `GET /user` may leave out
   private fields such as `plan` without the `user` scope, and gh's default scopes don't include it. A Pro user could
   then be told "your plan is Free". Fix: refuse only on `plan.name === "free"`.
3. **should-fix**, `tasks/6b/TASK_BRIEF.md:177-219` (devops-cicd), the AC6 steps for a non-expert:
   - (a) The steps ask for a private `gate-test` repo, but on a Free plan onboarding stops. Say "public if your plan
     is Free".
   - (b) `YOU` must match the login's exact capitals. `full_name` is compared exactly, and a mismatch reads as
     "renamed or moved".
   - (c) `$TOKEN` and `$SHA` only exist in the same Git Bash window, which the steps don't say.
   - (d) `--pr 1` and `PR: 1` assume the first PR. Say to use the number `gh pr create` prints.
4. **nit**, `gate-app.mjs:670-674`. The protection PUT silently resets `require_last_push_approval`,
   `dismissal_restrictions`, `lock_branch` and `block_creations`, beyond what departure 6 lists.
5. **nit**, `gate-app.mjs:96`. A 301 (renamed repo) on the token path reports "no answer from GitHub".
6. **nit**, `gate-app.mjs:574`. An empty summary file gets a 422 from GitHub only after gate-check has run. Refuse
   it up front.
7. **nit**, `gate-app.mjs:532`. On Windows the timeout kills only bash, not gate-check's children.

**Open question:** `report` depends on whether an installation token reads
`protection.required_status_checks.checks[].app_id` from `GET /repos/{r}/branches/{b}` (line 614). It fails closed,
and AC6 checks it (departure 3).

## Orchestrator note, 2026-12-07

The branch was rewritten with the person's OK to drop a made-up test token from history (gitleaks). Commit af3934f has exactly the tree of the reviewed fd73011 (3611ac4 plus two changes: the planted token in gate-app-token.test.ts is built at run time, and two failure hints name /c/Windows/System32/whoami.exe, review round 2 nit). Security Low 6 (exported bash functions reach node) is left for the 6c runner, which starts these commands with a clean environment.
