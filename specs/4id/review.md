Result: CHANGES_REQUESTED

# Code review: task 4id, PR #42 (`chore/4id-template-publish`), round 1

Reviewer: code-reviewer, 2026-12-07, fresh context. Reviewed head **b8922bb** (`git diff origin/main...b8922bb`, main
at 6e36623), including f18fb73 (hash lines), 8ec5290 (security gate PASS) and b8922bb (one hash line dropped, 4ie
follow-ups 6-7). Read against `roles/code-reviewer.md`, `tasks/4id/TASK_BRIEF.md`, and `tasks/4i/TASK_BRIEF.md`
section G, Q5, "How the template is produced" and "The person's steps". Work done in a detached scratch worktree.
No hash value was reversed or asked for.

## Checks run

- `node scripts/export-template.mjs HEAD <scratch>` at b8922bb with gitleaks on PATH: 82 files, source b8922bb,
  tree `a5640d315b9069667ed25f36c21381396fef6404`, `export: PASS`. (At f18fb73: tree `72023349...`, PASS.)
- Hash lines at b8922bb: 3 lines, each `hash` + 64 lowercase hex, no duplicates, parsed by the checks stage as kind
  `hash`. Format is correct.
- CI: at f18fb73, `secrets` and `db-check` green; `verify` and `template-export` were cancelled by the next push. At
  b8922bb, `secrets` green; `verify`, `db-check` and `template-export` still running when this review was written. `merge-gate`/`gate-run` red
  is expected until this review and the person's label exist. **Approval of a later round needs `verify`,
  `template-export`, `secrets` and `db-check` green on the reviewed head.**
- Scope: changed paths are `scripts/template/checks.txt`, `specs/4id/security-gate.md` and `tasks/**`, all allowed by
  the sub-brief. `checks.txt` is under `scripts/**` (protected): the PR needs the person's `framework-change-approved`
  label (none at review time; the person's step, not a finding).

## Findings

1. **blocker: `tasks/4id/TASK_BRIEF.md:19` and `:44-49` against `tasks/4i/TASK_BRIEF.md:645-652` and `:578-580`
   (owner: orchestrator / product-spec).** The order change is written only in the sub-brief's "Changes from the
   umbrella plan" and in a 4i Handoff entry. The umbrella's "The person's steps" 1 still says "first, while it is
   still private: Actions > disable the `gate` and `drift` workflows", and Q5 still says the disabling "is done before
   the repo goes public". The sub-brief says on line 19 that the umbrella "wins where they differ". So by the sub-brief's
   own rule the change has no effect, and the person has two conflicting instructions for a step that can't be
   undone (going public). Fix: edit "The person's steps" 1 and the Q5 sentence in the umbrella to the new order:
   placeholder `main`, Actions settings, no environments, public, rulesets, publish PR, merge, disable `gate`/`drift`.
   Then keep line 19's rule, or make the "Changes" section an explicit exception to it.

2. **blocker: the placeholder `main` commit is incomplete as a plan. See `tasks/4id/TASK_BRIEF.md:49` and
   `tasks/4i/TASK_BRIEF.md:1372-1374` (owner: orchestrator / git-release).**
   (a) GitHub won't open a PR between branches with no common history. The REST API answers 422 and the web UI
   says "entirely different commit histories". "How produced" 4 ("fresh history") reads as a root commit for the
   export. The brief must say the release commit is made with the placeholder as its parent, for example
   `git commit-tree <export tree> -p origin/main`. Otherwise the first publish PR can't be opened once the
   rulesets require a PR.
   (b) "How produced" 1 (`tasks/4i/TASK_BRIEF.md:157-160`) says any commit on the template's `main` whose tree
   doesn't match an export "is an incident". The placeholder is such a commit. Record it as the one allowed
   exception: the root commit, made by the person before the first publish. The note that "AC-G4 compares the head
   tree only" covers AC-G4 but not this rule.
   (c) AC-G1 runs the deny list and shape scan over **every** commit's tree and message, so the placeholder is
   scanned too. Say what it may hold, for example GitHub's "Add a README" with only the repo name, or an empty
   file, and a neutral message. It must not hold the owner name, a repo URL or other pilot values.

3. **should-fix: AC-G4 copy, `tasks/4id/TASK_BRIEF.md:34-35` (owner: orchestrator / product-spec).** The copy keeps
   only the bookkeeping, not the check itself. Section G requires four things that the copy drops: (1) the PR head
   tree id **equals** the tree id the export of S printed; (2) S is an ancestor of `origin/main`; (3) the export ran
   in a fresh clone **with main's export script**; (4) "Nothing used for publishing is downloaded from a CI run."
   Copy them in: they are the provenance control (F5).

4. **should-fix: AC-G1 copy, `tasks/4id/TASK_BRIEF.md:30-32`.** It drops "the author/committer identity is the
   publisher's GitHub identity (D3)". It also says "its history has no AutomationTest commit", which is about the
   PR. Section G says that about the template's `main` after the publish: "`git log` of the template shows only
   template commits". Copy both.

5. **should-fix: AC-G5 copy, `tasks/4id/TASK_BRIEF.md:24-29`.** It drops "Anything else found stops 4id and goes to
   security (G3)". That is the action when the repo isn't as the person left it. Copy it.

6. **should-fix: the merge-to-disable window, `tasks/4id/TASK_BRIEF.md:46-48` and the 4i Handoff entry (owner:
   orchestrator).** "neither has a secret or an environment in the template repo" is true only before they run. In
   the exported workflows, `gate` jobs declare `environment: merge-gate` (`gate.yml` lines 191 and 244) and `drift`
   declares `environment: production`. On a first run, GitHub creates those environments with no protection. This
   is exactly what Q5's "disable before public" was meant to prevent. After the merge, any outsider PR runs `gate`
   (`pull_request_target`), and `drift` runs nightly at 03:17 UTC. Add these to the person's steps: (a) merge and
   disable in one sitting, not across 03:17 UTC; (b) then re-check Settings > Environments, delete any found, and
   record the result in `tasks/4id/live-checks.md`. The new order itself is sound. The workflows can't be disabled
   before they exist on `main`. On the publish PR, `pull_request_target` uses the base (placeholder) workflows, so
   `gate` doesn't run there.

7. **nit: wrong AC label, `tasks/4id/TASK_BRIEF.md:21` and `scripts/template/checks.txt:34` (owners:
   orchestrator; devops-cicd for `checks.txt`).** "AC-B5 (f)" is the lockfile check (`tasks/4i/TASK_BRIEF.md:256`).
   Hashed deny entries are **AC-B5 (c)**, and so is `security-gate.md`'s title. The 4i Handoff line 680 ("F4 AC-B5 (f)")
   is an older numbering.

8. **nit: line length, `scripts/template/checks.txt:36` (owner: devops-cicd).** The comment line is 208 characters
   after b8922bb. Before this PR the file's longest line was 115. Wrap it.

9. **nit: wording of the pre-publish AC, `tasks/4id/TASK_BRIEF.md:21-23`.** It says "the export of main still
   PASSes with them". The checks file is read from the exported commit, so this can only be shown on the PR head
   (done above) or on main after the merge. Also, after b8922bb the list is ref, name and one e-mail. The second e-mail
   moved to 4ie (follow-up 6), and the AC's list should say so.

10. **nit: AC-G3 (b) copy, `tasks/4id/TASK_BRIEF.md:39-41`.** It drops "(PASS or FAIL)" and "`gate-open`/`gate-report`
    and bootstrap-check are not part of (b)". Copy them so a FAIL verdict isn't read as a failed AC.

## Agreed

- The hash lines are well formed, the export PASSes with them, and the comment names categories only. Security's
  residual R-4id-1 and its notes are tracked as 4ie follow-ups 6-7. The removed line is still visible in f18fb73
  on GitHub, as follow-up 6 says.
- Follow-ups 1-5 match the 4ic review and security notes.
- The State changes in `tasks/4ib3` and `tasks/4ic` match the merges (4fc2aa6, 6e36623).

Blockers 1-2 and should-fixes 3-6 are text changes under `tasks/**`. Nits 7-8 touch `checks.txt` only if
devops-cicd chooses to fix them now; they can also go to 4ie.
