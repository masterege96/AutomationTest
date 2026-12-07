# Task 4id: live checks

## AC-G5: template repo state before the first publish PR (read by the orchestrator/git-release, 2026-12-07 08:09 UTC)

Read with `gh api` REST on `repos/masterege96/agent-team-framework` after the person said "public, rulesets set".

| Check | Result |
|-------|--------|
| Visibility | `public` (`private: false`), owner type `User`, `is_template: true`, default branch `main` |
| Branches | `main` only, at `e746418` |
| `main` history | one commit `e746418`, no parent, message "Add placeholder text to README.md", author login the person; author e-mail is the person's GitHub account address (already public), committer GitHub's noreply web-flow address |
| `main` tree | one blob `README.md`, content `placeholder` (the allowed exception, "How the template is produced" 1) |
| Tags | none |
| Workflows | none (`actions/workflows` total 0) |
| Ruleset `main` (id 28917721) | branch, active, target `~DEFAULT_BRANCH`; rules `deletion`, `non_fast_forward`, `update`, `pull_request` (0 approvals), `required_status_checks` `verify`, `db-check`, `secrets` (any source, not strict); bypass actors: only RepositoryRole id 5 (Repository admin), mode always; the Claude GitHub App is not a bypass actor |
| Ruleset `release-tags` (id 28917759) | tag, active, target `~ALL`; rules `deletion`, `non_fast_forward`, `creation`, `update`; bypass actors: only RepositoryRole id 5 (Repository admin) |
| `rules/branches/main` | `deletion`, `non_fast_forward`, `update`, `pull_request`, `required_status_checks` |
| Webhooks, deploy keys, Actions secrets and variables, environments, Actions permissions | refused by the agent proxy (HTTP 403); read by the person (below) |

**Open, before the person merges the publish PR:** the required checks' source is "Any source" because GitHub Actions
can't be picked until Actions has run in the repo once; the Claude GitHub App is a possible source. After the publish
PR's CI has run, the person edits ruleset `main` and sets each of `verify`, `db-check`, `secrets` to GitHub Actions;
git-release reads it back here (`integration_id` 15368) before the merge.

### Read by the person (2026-12-07 08:10 UTC, in the project thread, with screenshots of Actions > General)

- Webhooks: none. Deploy keys: none. Secrets and variables > Actions: no secrets, no variables. Environments: none.
- Actions > General: "Allow all actions and reusable workflows"; fork PR workflows "Require approval for all external
  contributors"; Workflow permissions "Read repository contents and packages permissions"; "Allow GitHub Actions to
  create and approve pull requests" unticked.

AC-G5 is met, apart from the required-check source (open item above, before the merge).

## Required-check source (2026-12-07 08:42 UTC, git-release)

The person set the source of each required check in ruleset `main` to GitHub Actions after PR 1's CI had run.
`gh api repos/masterege96/agent-team-framework/rulesets/28917721` reads back
`[{"context":"verify","integration_id":15368},{"context":"db-check","integration_id":15368},{"context":"secrets","integration_id":15368}]`;
`rules/branches/main` lists `deletion`, `non_fast_forward`, `update`, `pull_request`, `required_status_checks`. The
open item above is closed; AC-G5 is met in full.

## First publish (2026-12-07, git-release with the person)

- agent-team-framework PR 1 (`release/template-0.1.0`, export of 237c7ea) failed `verify`: no maintenance brief in
  the export. Closed unmerged; fixed in AutomationTest PR 43.
- PR 2 (`release/template-0.1.0-r2`): export of S = `0d4aaa55be85121931658936f572d5e76f87ad01` (merge of PR 43),
  83 files, tree `14501ad8d8911fb835eaffef3b0ff36bb0b2f67f`, PASS; release commit `be7928b` (parent the placeholder
  `e746418`, login and noreply identity, no session link); gitleaks over both commits: no leaks. CI `verify`,
  `db-check`, `secrets` green. AC-G4: the person re-ran the ancestor check (`ANCESTOR-OK`) and the export on their
  own machine, which printed `export: tree 14501ad8d8911fb835eaffef3b0ff36bb0b2f67f`, `export: PASS`. The person merged
  with the admin bypass (ruleset `main` restricts updates to admins) at 09:23 UTC as merge commit `cb6576a`, whose tree
  is `14501ad8…`. History of `main`: placeholder, release commit, merge commit; no AutomationTest commit (AC-G1).
  The trees are clean, but the commit metadata is not (code review round 4, finding 19): the release commit's
  message names the source repo ("Template 0.1.0 (from AutomationTest <sha>)", git-release's mistake); GitHub's merge
  commit message names the owner ("Merge pull request #2 from <owner>/..."); the placeholder and merge commits carry
  the person's full name and account e-mail as author (both hashed deny entries). **Decided 2026-12-07 10:09 UTC (the
  person, decision card): accept these in the template's first commits, no rewrite of `main`** (a rewrite can't
  remove them from the PR 1 and PR 2 refs, and copies made with "Use this template" start with fresh history).
  From 0.1.1 on (4ie): a release-commit message without repo or owner name, a squash merge with an edited message,
  GitHub's "keep my email addresses private" setting on, and a scan of the release PR's commit metadata before merge.
- Hash check outside the public repo (4ie follow-up 6, done once by hand): the second e-mail's hash added to
  `checks.txt` in an unpushed local commit; the export of that commit PASSed. Every author, committer and message line
  of the template's history, hashed: no match for that second e-mail. (The same lines do match the full-name and
  GitHub e-mail hashes; git-release first reported "no match" without checking them; corrected above.)
- Right after the merge, same sitting: the person disabled `gate` and `drift` (read back: `disabled_manually`), and
  deleted both release branches; no run of `gate` or `drift` happened, so no environment could have been created
  (Actions runs list: only two `ci` runs). Only `main` is left.

## AC-G3 dry runs (2026-12-07, the person's throwaway repos)

- **(b) private** `atf-dryrun-private`, PR 1 from `chore/dryrun-test` (head `23f2f4b`). The person pasted the
  `gate-run` raw log: the PR-head fetch succeeded (`* [new ref] refs/pull/1/head -> refs/pr/head`); the post-fetch
  credential check passed; every token shows only as `***`; `gate-check for task dryrun` ended `gate-check: FAIL`
  (`specs/dryrun/security-gate.md missing`, `specs/dryrun/review.md missing`), the expected verdict. The other jobs
  fail because a free private repo has no environments (README "Your copy"). **(b) PASS.**
- **(a) public** `atf-dryrun-public`, the README checklist followed by the person: bootstrap (exactly the 4 targets
  changed, `tasks/template/TASK_BRIEF.md` removed), own App `atf-dryrun-merge-gate` (Checks read/write only,
  installed on this repo only), environments `merge-gate` (main only, `GATE_APP_ID` variable, key as secret) and
  `production` (main only), labels, Actions settings, classic branch protection on `main` with `verify`, `db-check`,
  `secrets` from GitHub Actions and `merge-gate` pinned to the App. The throwaway PR got the App's `merge-gate` check
  (FAIL, no gate files: expected). `bash scripts/bootstrap-check.sh`: `bootstrap-check: PASS 44/44 (0 skipped)`.
  **(a) PASS**, after one finding:
- **Finding:** the first `gate` run ended in "Startup failure": "GitHub restricts `pull_request_target` on public
  repositories by default. To allow the event trigger, configure an Actions policy." (GitHub changelog 2026-11-02:
  blocked by default from 2026-12-02 unless an Actions event policy allows it.) The person added a repo Actions policy
  `allow-gate`: Active, target "Include by pattern" `.github/workflows/gate.yml`, Restrict events =
  `pull_request_target` only; the next push ran `gate` normally. AutomationTest is not affected so far (its gate
  ran green on PR 42/43 after that date). Fixed in the template README's step 7 in this PR; the template needs a
  0.1.1 release to carry it (4ie).
