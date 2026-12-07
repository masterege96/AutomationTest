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

Copied from `tasks/4i/TASK_BRIEF.md` section G; that brief wins where they differ.

- [ ] **Pre-publish (AC-B5 (f)):** the person's hash lines (production Supabase ref, production host if any, real
  name, e-mail addresses) are in `scripts/template/checks.txt`, made by the person with
  `printf '%s' '<value>' | node scripts/export-template.mjs --hash`; the export of main still PASSes with them.
- [ ] **AC-G5:** the template repo is public; `main` and tag rulesets read back by git-release with
  `gh api repos/masterege96/agent-team-framework/rulesets` and `/rules/branches/main` (update restriction to the admin
  role, PR required, required checks `verify`, `db-check`, `secrets`, force push and deletion blocked; the Claude
  GitHub App is not a bypass actor); no tags, no other branch than `main` with the person's placeholder commit, no
  workflows yet, no Actions secrets or variables, no deploy keys, no webhooks (the person reads what the proxy
  refuses: environments, Actions secrets and variables). Recorded in `tasks/4id/live-checks.md` before the publish PR.
- [ ] **AC-G1:** the publish PR from `release/template-<version>` holds the exported tree of a named AutomationTest
  main commit (`TEMPLATE_VERSION`), its history has no AutomationTest commit, no `Claude-Session` or other session link
  in any commit message, and the deny list and shape scan find 0 hits over every commit's tree and message.
- [ ] **AC-G2:** `verify`, `db-check` and `secrets` are green on the publish PR in the template repo.
- [ ] **AC-G4:** the PR body records commit S, the tree id and the `git merge-base --is-ancestor S origin/main` output
  from a fresh clone of AutomationTest; the person re-runs the one-line check before merging.
- [ ] **After merge:** the person disables the `gate` and `drift` workflows in the template repo (Actions).
- [ ] **AC-G3 (a), public throwaway repo:** made from the template by the person; README checklist followed;
  `bootstrap-check.sh` ends PASS; a throwaway PR gets the App `merge-gate` check.
- [ ] **AC-G3 (b) = AC-E6, private throwaway repo:** a PR's `gate-run` log shows the PR-head fetch succeeding, no
  token, and `gate-check.sh` judging the PR. Until this passes, the template README's private-repo sentence is not
  claimed in the template `CHANGELOG.md`.
- [ ] Results of AC-G3 (a) and (b) in `tasks/4id/live-checks.md`.

## Changes from the umbrella plan (orchestrator, 2026-12-07)

- The template repo is empty, so `gate` and `drift` can't be disabled before it goes public; the person disables them
  right after the publish PR merges. The window is the time between merge and disabling: `gate` runs only on
  `pull_request_target`, `drift` on its schedule; neither has a secret or an environment in the template repo.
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

## Blocked (fill in only when BLOCKED)
