# Task 4id: first publish of the template and the live dry run (slice 4id of task 4i)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS (waiting for the person: hash lines, template repo settings, license answer) |
| Owner role | git-release with the person; devops-cicd for the hash lines in `scripts/template/checks.txt` |
| Branch | `chore/4id-template-publish` in AutomationTest (from main at 6e36623); `release/template-<version>` in `agent-team-framework` |
| Worktree | `/home/claude/wt-4id` (agent machine) |
| Depends on | 4ia, 4ib-1, 4ib-2, 4ib-3, 4ic (all merged) |

## Goal

Publish the first export of AutomationTest's framework into `masterege96/agent-team-framework` through a PR the
person merges, prove it with the provenance check, and run the two live dry runs. The source of truth is
`tasks/4i/TASK_BRIEF.md` section G (AC-G1 to AC-G5) and "The person's steps".

## Acceptance criteria

Section G of `tasks/4i/TASK_BRIEF.md`, copied verbatim below; that brief wins where they differ. Two additions for this
slice come first.

- [ ] **Pre-publish (AC-B5 (c), hashed entries):** the person's hash lines are in `scripts/template/checks.txt`, made
  by the person with `printf '%s' '<value>' | node scripts/export-template.mjs --hash`: the production Supabase ref,
  the person's full name and the GitHub account e-mail. No production web host exists yet. The second e-mail moved
  to 4ie (follow-up 6 in the 4i Handoff). The export of this PR's head PASSes with them.
- [ ] **Before the publish merge:** after the publish PR's CI has run once, the person sets the source of each required
  check in ruleset `main` to GitHub Actions (it can't be picked before Actions has run; the Claude GitHub App is
  among the other sources); git-release reads it back into `tasks/4id/live-checks.md`.
- [ ] **After the publish merge, same sitting:** the person disables the `gate` and `drift` workflows in the template
  repo, then checks Settings > Environments and deletes any environment that appeared; git-release records both in
  `tasks/4id/live-checks.md`.

- [ ] **AC-G1:** Given the rulesets of AC-G5, When the first export is published, Then the template repo's `main`
  holds the exported tree of a named AutomationTest commit (version file), with a history that contains no
  AutomationTest commit (`git log` of the template shows only template commits); deny list and shape scan 0 hits over
  every commit's tree and message in the template repo; commit messages carry no `Claude-Session` or other session
  link; the author/committer identity is the publisher's GitHub identity (D3) (F7).
- [ ] **AC-G2:** Given the template repo, Then its CI (`verify`, `db-check`, `secrets`) is green on the publish PR.
- [ ] **AC-G3:** (a) Given a **public** throwaway repo made from the template by the person, When the README checklist
  is followed, Then `bootstrap-check.sh` ends `PASS` and a throwaway PR gets the App `merge-gate` check. (b) Given a
  **private** throwaway repo made from the template (a free plan is enough), When a PR is opened, Then the `gate-run`
  job's log shows the PR-head fetch succeeding, contains no token, and shows `gate-check.sh` judging the PR (PASS or
  FAIL); `gate-open`/`gate-report` and bootstrap-check are not part of (b). Results recorded in
  `tasks/4id/live-checks.md`.
- [ ] **AC-G4 (provenance; F5):** Given a release PR in the template repo, Then its head commit's tree id
  (`git rev-parse HEAD^{tree}`) equals the tree id printed by the export of the AutomationTest commit S named in the
  version file, where S passes `git merge-base --is-ancestor S origin/main` in a fresh clone of AutomationTest and the
  export ran from that clone with main's export script. Nothing used for publishing is downloaded from a CI run.
  git-release records S, the tree id and the ancestor check output in the PR body; the person re-runs the documented
  one-line check before merging.
- [ ] **AC-G5 (template repo rulesets; F13):** Given the template repo, Then `gh api repos/<template>/rules/branches/main`
  (read by git-release) shows the update restriction and required checks, and the Claude GitHub App is not a bypass
  actor; the tag ruleset is read back the same way. Recorded in `tasks/4id/live-checks.md` before the first publish
  PR is opened. Before the first publish PR, the repo is shown to be as the person left it: public, no branch other
  than an empty default (or none), no tags, no environments, no Actions secrets or variables, no deploy keys, no
  webhooks (`gh api` reads of `repos/<template>`, `/branches`, `/tags`, `/environments`, `/actions/secrets`,
  `/actions/variables`, `/keys`, `/hooks`; the person reads those git-release can't). Anything else found stops 4id and
  goes to security (G3).

## How the first release commit is made (git-release)

- The template's `main` holds only the person's placeholder commit (the allowed exception in "How the template is
  produced" 1). GitHub can't open a PR between branches with no common history, so the release commit is made with
  the placeholder as its parent: export the AutomationTest commit S from a fresh clone, then
  `git commit-tree <export tree> -p origin/main` in a clone of the template, with the person's GitHub identity as
  author and committer (D3) and a message without any session link; push it as `release/template-<version>`.
- AC-G1's scans cover the placeholder commit too: its tree is one `README.md` with `placeholder`, its message is
  GitHub's default "Create README.md".

## Changes from the umbrella plan (orchestrator, 2026-12-07)

- The template repo is empty, so `gate` and `drift` can't be disabled before it goes public; the person disables them
  right after the publish PR merges, in the same sitting. In the window between merge and disabling, an outsider PR
  (`gate`, `pull_request_target`, `environment: merge-gate`) or the nightly `drift` run (03:17 UTC,
  `environment: production`) would make GitHub create those environments unprotected; neither holds a secret in the
  template repo. The person re-checks Settings > Environments afterwards and deletes any. The umbrella brief's
  Q5 and "The person's steps" carry the same order.
- The person creates `main` with one placeholder commit before setting the rulesets, so the publish PR has a base.

## Scope

**Allowed paths** (`tasks/**` is always allowed):

```
scripts/template/checks.txt   # hash lines only
specs/4id/**
```

`scripts/**` is protected: the PR needs the person's `framework-change-approved` label.

## Needs the person

1. The hash lines (pasted in the project thread; values never leave the person's machine).
2. The template repo steps (main placeholder, Actions settings, no environments, public, both rulesets), then
   "public, rulesets set".
3. Q3 license: **decided 2026-12-07 07:12 UTC (the person, decision card): no license for now**; no LICENSE file is
   published. The person picks one before any sale.
4. The provenance re-check and the merge of the publish PR; then disabling `gate` and `drift` there.
5. The two throwaway repos for AC-G3.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-07

- Sub-brief written. Q2 confirmed from the API answer (see the 4i Handoff entry of the same date).
- 4ie follow-ups from the 4ic gates are listed in the 4i Handoff entry of 2026-12-07.
- Q3 decided: no license for now (decision card, 2026-12-07 07:12 UTC).
- Hash lines: the person chose (decision cards, 2026-12-07 07:44 and 08:00 UTC) to keep the second e-mail's hash out
  of this public repo, even though security found that address already public on PR #23's commits; 4ie adds a
  private check for it (4i Handoff follow-up 6).

## Blocked (fill in only when BLOCKED)
