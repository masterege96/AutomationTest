# Task 6fix: the customer is in charge of their own repo, approvals and merges

| Field | Value |
|-------|-------|
| State | IN_REVIEW |
| Owner role | devops-cicd (scripts); qa-test (tests); security (gate); orchestrator (plan and decision) |
| Branch | `fix/6fix-customer-in-charge` |
| Depends on | 6d-1b (PR 62, closed unmerged: its good parts are in this branch) |

## Why

An audit of PRs 1-62 (2026-12-10) found that PRs 50, 53, 58 and 62 built a single-owner product: onboarding accepted
only repos owned by the operator's own account and changed their settings with the operator's login, approval labels
counted only from the operator, and the runner told the operator to read and merge every PR. Halit's product is the
opposite: customers own their repos, approve and merge their own work, and the operator never does. Halit answered 15
questions one by one; his answers are recorded in `tasks/decisions/2026-12-10-6fix-customer-in-charge.md`, which is the
spec for this task. He asked for ONE PR that fixes everything, at the lowest cost.

## Acceptance criteria

- [x] AC1 (answers 1, 2, 8): onboarding accepts a repo of the customer's own account or organization, reads it only
  through short-lived App tokens (no operator login, no admin rights, nothing changed in the customer's repo), verifies
  the required safety rules (merge-gate from this App by branch protection or a ruleset, no PR-rule bypass, both
  approval labels) and prints what is missing as the customer's checklist; the repo is recorded only when the
  required items are there.
- [x] AC2 (answers 3, 4): the customer's merge choice (`--merge manual|auto`) is recorded per repo; with `auto`, report
  merges the PR into the customer's repo at the checked head after merge-gate success, if the customer's own rules
  allow it; a refusal leaves the PR open. A merge-gate failure (a missing risky-approved label included) never merges.
- [x] AC3 (answers 4, 11, 13): the risky-approved label counts only from a person of the customer's (a User), after
  the last push, never from a bot and never from the operator (unless the operator owns the app repo, their own test
  repo). gate-check gets the operator's login from report (`GATE_OPERATOR`) and FAILs without it. PR 62's dependency
  risk list and package dates are kept, with the customer as the approver.
- [x] AC3b (answer 4, review rounds 1 and 2): a PR that deletes, empties or retypes a file, renames a .sql file (or
  renames a file to a .sql name), adds or changes a symlink, submodule or .gitattributes file, changes a .sql file git converts on checkout, has a .sql path anywhere that is not a regular file, or adds or changes a .sql file with a
  statement that deletes or rewrites data (DROP, TRUNCATE, DELETE FROM, MERGE, UPDATE ... SET incl. upserts, ALTER ...
  RENAME or TYPE, SET SCHEMA, DETACH PARTITION, CREATE RULE, COPY ... PROGRAM or to a server file, large-object and server-file writes (the awk header lists them); any file with a backslash or U& escape; scripts/lib/destructive-sql.awk reads strings and comments as Postgres does, the whole file at once,
  and counts a file it can't read one way) needs the customer's `destructive-approved` label, with the same rules as
  risky-approved; merge-gate stays red without it and an automatic merge never happens.
- [x] AC4: the runner clones, fetches and reads the customer's repo with a read token of the App (`gate-app.sh token
  read`), so a private customer repo needs no login of the operator's; gate-check reads the PR with an App read token.
- [x] AC5 (answer 9): a security FAIL or review CHANGES goes back to the build step with the findings, as a new round on
  the task branch, up to the brief's `Fix rounds` (0-10, default 2) while the task's total cost stays under its
  `Spend cap` (default and upper bound RUNNER_MAX_COST). Earlier runs of the same task count (their metrics since the
  task's last pass), so running it again can't go past either limit; an engine that crashed is not a rejection.
- [x] AC5b (security round 1): onboarding requires that no active default-branch ruleset lets the App bypass it
  (GitHub's `current_user_can_bypass` must be `never`; missing counts as a problem) and, without a branch protection
  rule, that the ruleset blocks force pushes; report re-reads the bypass answer right before an automatic merge.
- [x] AC6 (answer 10): the PR body ends with a plain "What happens next" note for the customer; every runner line,
  PR text and report summary names the customer, not the operator, as the one who approves and merges.
- [x] AC7: Halit's answers are recorded as his decision; `tasks/6/PLAN.md` and the 2026-12-07 decision are corrected;
  `roles/security.md` and `roles/code-reviewer.md` check framework changes against the owner's recorded decisions.
- [x] AC8: the full local suite passes (verify.sh's steps, template export, gate-check, lint, typecheck, every test).

## Live checks (Halit, after merge; the fakes can't prove these)

- A real GitHub App installation token can read `GET /repos/{r}/activity`, issue events and labels (gate-check's
  approval read), `GET /repos/{r}/rules/branches/{b}`, rulesets and labels (onboarding), and `PUT .../merge` works with
  contents and pull requests write (automatic merge).
- Onboarding of a repo in a real organization the App is installed on.
- GitHub returns `current_user_can_bypass` on `GET /repos/{r}/rulesets/{id}` to the App's read token (if it doesn't,
  onboarding fails closed and lists every default-branch ruleset as REQUIRED: then the check needs another source).

## Known limits (accepted, Low)

- Until the apps exist (6g), the customer's merge choice (`--merge`) is typed by the operator on the customer's word;
  the apps take it from the customer directly.
- The customer can remove an approval label in the seconds between gate-check and an automatic merge; the merge still
  happens. Closing that window needs a label read with the merge token right before the merge (6g).
- The destructive check is a heuristic over .sql files: SQL built from pieces at run time, data changes in JS or TS
  migrations, seed scripts or app code, and a rename of a non-.sql file to a near copy are not flagged. The security
  and code review steps read the whole diff.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files are always allowed):

```
specs/6fix/threat-model.md
scripts/gate-app.sh
scripts/gate-check.sh
scripts/onboard-customer.sh
scripts/run-task.sh
scripts/lib/**
roles/security.md
roles/code-reviewer.md
templates/workspace/**
tests/integration/**
```

`scripts/**`, `roles/**` and `templates/**` are protected: the PR needs Halit's `framework-change-approved` label.

**Out of scope (planned only, answer 14):** the desktop and web apps and customer intake (6g), the paid "App sets my
repo's rules" option, the customer's own AI key (6f), data deletion when a customer leaves (6h).

## Destructive change?

No. Rollback: revert the PR. Repos onboarded under the old model stay in `repos.json` (a missing merge value means
manual); run onboarding again to verify them under the new checklist.

## Handoff

### orchestrator + devops-cicd + qa-test, 2026-12-10

- Built AC1-AC7 as above in `scripts/lib/gate-app.mjs` (onboard, report, token read), `scripts/lib/approval.mjs`,
  `scripts/gate-check.sh` (ws_risky), `scripts/lib/runner.mjs` (read-token clone, fix rounds, spend cap, PR note,
  texts), `scripts/onboard-customer.sh`, `scripts/gate-app.sh`, the roles and the docs.
- Tests rewritten or added: onboard-customer (customer account and organization, checklist, ruleset pin, merge choice,
  no gh), approval-label (operator never counts), gate-app-report (GH_TOKEN and GATE_OPERATOR, auto-merge and its
  fallbacks), gate-app-token (token read), run-task (fix rounds, spend cap), workspace-mode (operator label, no
  GATE_OPERATOR), gate-spoof AC32 (only the framework's approval reader and gh's --jq allowed).
