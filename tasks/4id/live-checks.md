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
