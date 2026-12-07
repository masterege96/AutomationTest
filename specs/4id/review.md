Result: APPROVE

## Round 5 (PR 44, head d7c0583)

Reviewer: code-reviewer, 2026-12-07. Reviewed what is new since round 4: the `tasks/` changes in a637247 and
`git diff a637247 d7c0583`. The README and its export are unchanged since d0120d2 (round 4: `export: PASS`).

### Round 4 findings

| # | Status | Note |
|---|--------|------|
| 19 | Resolved (accepted by the person) | `tasks/4id/live-checks.md:53-64` records each trace accurately without writing the values: the release message naming the source repo, the merge message naming the owner, and the name and account e-mail on the placeholder and merge commits. It also records the person's decision (2026-12-07 10:09 UTC, no rewrite of `main`; the reason holds, since `refs/pull/1` and `refs/pull/2` keep the commits anyway) and the four 0.1.1 rules. The wrong "no match" sentence is corrected and says why. The brief's Handoff now says "AC-G1 met for the trees, with the commit-metadata traces accepted". That matches the record. |
| 20 | Left as is | The README order is correct as written ("before that PR"). I don't insist. |
| 21 | Resolved | Rewrapped. |
| 22 | Resolved | Branch and Worktree rows updated. |
| 23 | Moved to 4ie | This is not security note C (note C is the stale Q5 comment in the bootstrap script). Carry it in 4ie as its own item: whether the pilot repo needs the `allow-gate` policy. |

### New findings (round 5)

24. **nit: `tasks/4id/TASK_BRIEF.md:149` (owner: git-release).** The new Handoff line is 156 characters, over 120. It
    is the line "live-checks.md: clean release-commit message, ..."; rewrap it. The Branch row (`:7`) is also long,
    but table rows were already over 120 before this PR.

### Verdict

**APPROVE.** The blocker is resolved by the person's written decision, and the record is now accurate. The README
change and the other records were correct in round 4. Nit 24 doesn't block.

## Round 4 (PR 44, head d0120d2)

Reviewer: code-reviewer, 2026-12-07, fresh context. Reviewed `git diff origin/main HEAD` on
`chore/4id-dryrun-record` (d0120d2: `templates/template-repo/README.md`, `tasks/4id/live-checks.md`,
`tasks/4id/TASK_BRIEF.md`) against `roles/code-reviewer.md`, `tasks/4id/TASK_BRIEF.md` and section G, Q3 "Fresh
history" and D3 of `tasks/4i/TASK_BRIEF.md`. Work done in a detached scratch worktree, removed afterwards. This is the
task's fourth review round (rule 2: a third bounce goes to the person).

### Checks run

- `node scripts/export-template.mjs HEAD <scratch>`, gitleaks on PATH: 83 files, source d0120d2, tree
  `55911c29ce420f3cea9bf23d854cdbb782000157`, `export: PASS`. The README change passes the deny list and shapes.
- `gh api repos/<template>/branches/main`: head `cb6576a`, tree `14501ad8d8911fb835eaffef3b0ff36bb0b2f67f` (matches
  the record and the export of 0d4aaa5), parents `e746418` and `be7928b`. `/branches`: only `main`.
- `gh api repos/<template>/actions/workflows`: `gate` and `drift` `disabled_manually`, `ci` active. As recorded.
- `gh api repos/<template>/commits`: three commits, as recorded. `be7928b`: author and committer the login and the
  noreply address, no session link. `/environments` and `/actions/runs` are refused by this machine's proxy (403), so
  "no environment" and "only two `ci` runs" rest on the person's read.
- Scope: all three paths are allowed (`tasks/**`, and the README line added to the brief's list in this PR).
- AC-A2: the README addition names no pilot task id, repo or owner; no line over 120 characters.

### Findings

19. **blocker: `tasks/4id/TASK_BRIEF.md:143` and `tasks/4id/live-checks.md:43-54` (owner: git-release; the person
    decides).** "AC-G1 ... met" is not true as AC-G1 is written, and the record does not show it.
    - AC-G1 asks for "deny list and shape scan 0 hits over every commit's tree and message in the template repo". The
      release commit's message is "Template 0.1.0 (from AutomationTest 0d4aaa55...)": `AutomationTest` is a deny-list
      value. Q3 rule 3 says the version file names the source sha with "no repo or owner name"; D3 accepted the sha,
      not the repo name. The merge commit's message ("Merge pull request #2 from <owner>/release/...") holds the
      deny-list value `masterege96`. That one is the template repo's own owner and can't be avoided with GitHub's
      merge button, but AC-G1 doesn't except it.
    - The placeholder `e746418` and the merge commit `cb6576a` carry the person's full name and the account's
      non-noreply e-mail as author. Both values are among the hashed deny entries in `scripts/template/checks.txt`.
      Hashing them locally with `--hash` gives the 2nd and 3rd `hash` lines. So live-checks.md:54 ("Every author,
      committer and message line of the template's history, hashed: no match") is wrong. It may have meant only the
      second e-mail's hash. D3's identity is "login / noreply address", and AC-G1 asks for that identity.
    - The README is not affected. History on `main` can't change without a force-push past the ruleset. Fix in this
      PR: record exactly what each commit's message and identity hold, and how they compare with AC-G1 and D3. Mark
      AC-G1 as met with these exceptions, or not met. Put the decision to the person: accept in writing, or rewrite
      `main` with the admin bypass before anyone copies it. Ask security for a second look, since this is about the
      person's identity in a public repo. For 4ie: a release-commit message without the repo name (the sha alone, as
      in `TEMPLATE_VERSION`); a merge method or message without the owner; "Keep my email addresses private" on, so
      web merges use the noreply address; and a scan step over `git log --format='%an%n%ae%n%cn%n%ce%n%B'` of the
      release PR, run against the deny list and hashes before the merge.
20. **nit: `templates/template-repo/README.md:70` (owner: git-release / devops-cicd).** The wording is accurate. It
    matches the finding (Startup failure, no `merge-gate` check), says the policy covers `gate.yml` only and gives the
    reason (`gate.yml` runs from the base and only reads the PR, lines 1-9). Order is right: "before that PR". It
    would read more simply if the policy sentence came before "open one throwaway PR first", so the steps run in the
    order they are written. I can't check the menu path "Settings > Actions > Policies" from here. It matches the
    person's record.
21. **nit: `tasks/4id/live-checks.md:77` (owner: git-release).** 121 characters; the other new lines are within 120.
22. **nit: `tasks/4id/TASK_BRIEF.md:6-7` (owner: git-release).** The Branch and Worktree rows still name
    `chore/4id-template-publish` and `/home/claude/wt-4id`; this PR is `chore/4id-dryrun-record`. The State row
    (IN_REVIEW) and the new Handoff entry agree with each other and are under "## Handoff" (nit 18 resolved). The
    acceptance criteria are still `- [ ]`.
23. **nit: `tasks/4id/live-checks.md:76-77` (owner: orchestrator, 4ie).** The pilot repo is public too. Its gate is
    "not affected so far", which suggests existing repos are exempt for now. If GitHub extends the block, the pilot's
    gate goes red the same way. Consider the same `allow-gate` policy there before that happens.

AC-G2, AC-G4 (tree id, ancestor and export re-run by the person), AC-G5 and AC-G3 (a)/(b) are recorded consistently
with the ACs. The AC-G3 evidence is the person's pasted logs and steps.

### Verdict

**CHANGES_REQUESTED** for blocker 19, a fix to the record only plus the person's decision. The README change and the
other records are correct. Findings 20-23 are nits.


## Round 3 (PR 43, head b07a961)

Reviewer: code-reviewer, 2026-12-07, fresh context. Reviewed `git diff origin/main HEAD` on
`chore/4id-template-brief` (1c77ee9, 7249c02, c97a45c, a339635, b07a961) against `roles/code-reviewer.md`,
`tasks/4id/TASK_BRIEF.md` (git-release entry of 2026-12-07) and Q5 in `tasks/4i/TASK_BRIEF.md`. Work done in a
detached scratch worktree, removed afterwards.

### Checks run

- `node scripts/export-template.mjs HEAD <scratch>`, gitleaks on PATH: 83 files (82 + the brief), source b07a961,
  tree `855cf8f6dc75e81bc85a6c788659140159a259b2`, `export: PASS`.
- **Scope check simulated with the exported `verify.sh`'s own lines** (helpers, base/CHANGED block, `[scope]` block,
  `IN_CI=1`): a repo whose `main` is one `README.md` = `placeholder`, then a release commit made as the brief says
  (`GIT_INDEX_FILE=<tmp> git --work-tree=<export> add -A .` + `GIT_INDEX_FILE=<tmp> git write-tree`, which printed
  the export's tree id `855cf8f6…`, then `commit-tree -p origin/main`). On `release/template-0.1.0` and on
  `release/template-0.1.0-r2`: "(brief from branch name: tasks/template/TASK_BRIEF.md)", `PASS all changed files are
  inside the allowed paths`, 83 changed files. Negative control: an untracked `LICENSE.txt` gives `FAIL files changed
  outside the allowed paths` naming it, so the list is not vacuous. The exported top-level entries match the 27
  allowed globs one for one.
- `bash scripts/board.sh` and `bash scripts/lessons.sh` in that repo: exit 0; board row `template | template
  maintenance (the template repository's own brief) | IN_PROGRESS (ongoing: …) | git-release with the person`.
- Bootstrap dry run on the export with `template.yml`'s exact flags, then its exact status test: matches
  (` D tasks/template/TASK_BRIEF.md  M PROJECT_CONTEXT.md …`). `bootstrap-new-project.sh` removes the brief with
  `rm -f` (unstaged ` D`), and in `LC_ALL=C` order ` D` (0x44) sorts before ` M` (0x4D); the skeleton line's
  `find tasks -type f` order is right too.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts`: 228 passed.
  `… tests/integration/bootstrap-new-project.test.ts`: 436 passed.
- AC-A2: the brief names no pilot task id, repo, owner or person; no line over 120 characters. The export's deny
  list PASSes.
- CI on b07a961 at review time: `secrets`, `db-check` green; `verify` and `template-export` still running;
  `merge-gate`/`gate-run` red as expected until this review and the person's label exist.

### Correctness notes

- The JS translation in the new Q5 test is faithful for the globs the brief uses: `*`/`**` -> `.*` matches `case`,
  where `*` crosses `/`; `?` -> `.`; regex metacharacters are escaped; `#` comments, blank lines and `!` lines are
  handled as `verify.sh` does (the test asserts there are none). It escapes `[`, so a bracket class would be literal
  where `case` treats it as a class; no pattern uses one (nit 16). The `tasks/` skip matches `verify.sh`.
- The brief is read from the PR head, so a later release that adds a new top-level path ships its own updated list;
  the new test pins that every exported path is covered, which is the right guard.

### Round 2 nits

| # | Status | Note |
|---|--------|------|
| 11 | Resolved in the sub-brief (`tasks/4id/TASK_BRIEF.md:55`) | The umbrella's verbatim AC-G5 (`tasks/4i/TASK_BRIEF.md:442`) still says "an empty default"; see nit 17. |
| 12 | Resolved | Noreply address named; temporary-index step and tree-id comparison added. See nit 15 for one wording gap. |
| 13 | Resolved | `:106-107`. |
| 14 | Resolved (message) | `:71` gives the real message but still calls it "GitHub's default"; it isn't (GitHub's defaults are "Create README.md" / "Update README.md"). Drop the words "GitHub's default". |

### New findings (round 3)

15. **nit: `tasks/4id/TASK_BRIEF.md:68` (owner: git-release / orchestrator).** "`GIT_INDEX_FILE=<tmp> git
    --work-tree=<export dir> add -A .` then `git write-tree`": the `write-tree` must use the same `GIT_INDEX_FILE`,
    or it writes the clone's normal index (the placeholder tree). The tree-id comparison right after would catch it,
    so it is a nit; write `GIT_INDEX_FILE=<tmp> git write-tree`.
16. **nit: `tests/integration/export-template.test.ts:1600-1605` (owner: qa-test).** The glob translation treats
    `[` literally (see above), and the branch-name assertion re-implements `verify.sh`'s `sed` in a JS regex rather
    than reading it, so it would not notice a change in `verify.sh`. Neither matters today; a comment or a check that
    the brief has no `[` would close the first.
17. **nit: `tasks/4id/TASK_BRIEF.md:55` vs `tasks/4i/TASK_BRIEF.md:442` (owner: orchestrator).** AC-G5 is no longer
    byte-identical to the umbrella, which "wins where they differ". The intent is the same; update the umbrella in
    4ie as nit 11 said.
18. **nit: `tasks/4id/TASK_BRIEF.md:121-137` (owner: git-release).** The git-release entry of 2026-12-07 sits under
    "## Blocked (fill in only when BLOCKED)" while the State row says IN_PROGRESS; it belongs under "## Handoff".
    The State row (`:5`, "waiting for the person: hash lines, template repo settings, license answer") is stale: those
    are done; it now waits on this fix's merge and the re-publish.

The person's step, not a finding: the PR changes `scripts/template/manifest.txt`, `.github/workflows/template.yml`
and `templates/**`, so it needs the `framework-change-approved` label.

### Verdict

**APPROVE**, on condition that `verify` and `template-export` finish green on b07a961 (they were running; the other
required checks are green). The brief's allowed list makes a release PR's full diff against the placeholder pass
`verify.sh`'s scope check (shown with the exported script's own code, both branch names), board.sh and lessons.sh
accept it, bootstrap removes it and the `template.yml` lines match. Findings 15-18 are nits.

---

# Code review: task 4id, PR #42 (`chore/4id-template-publish`), round 2

Reviewer: code-reviewer, 2026-12-07, fresh context. Reviewed head **6e58de9** (`git diff bba962d 6e58de9`: 0bf852c
review fixes, c558367 decision record, 0a503e9 AC-G5 read-back and required-check source step, 6e58de9 the
person's settings read, plus security's
4c7085c and 83d6f63 re-gates), against round 1 below, `roles/code-reviewer.md`,
`tasks/4id/TASK_BRIEF.md` and `tasks/4i/TASK_BRIEF.md`. Work done in a detached scratch worktree, removed afterwards.
No hash value was reversed or asked for.

## Checks run

- `node scripts/export-template.mjs HEAD <scratch>`, gitleaks on PATH: at c558367 82 files, tree
  `b9beb78abdef15695a40269cd33d1e73d2b8ab66`, `export: PASS`; at 0a503e9 82 files, tree
  `74e79f126ed544429295dddb63da09d33c68094b`, `export: PASS` (only the version file's source sha differs).
- `scripts/template/checks.txt`: 3 lines `^hash [0-9a-f]{64}$`, unchanged from b8922bb; no line over 115 characters.
- Section G copy: the five AC-G items in `tasks/4id/TASK_BRIEF.md` are byte-identical to `tasks/4i/TASK_BRIEF.md`
  section G (diff of the two blocks: no difference).
- CI on 6e58de9: `verify`, `db-check`, `template-export` and `secrets` all green. `merge-gate`/`gate-run` red is
  expected until this review and the person's label exist. (Runs on c558367, 83d6f63 and 0a503e9 were cancelled by
  the next push; `template-export`, `db-check` and `secrets` were green on 83d6f63.)
- Scope: since round 1, only `scripts/template/checks.txt` (comment only), `specs/4id/security-gate.md` (security's),
  `tasks/4i/TASK_BRIEF.md`, `tasks/4id/TASK_BRIEF.md` and the new `tasks/4id/live-checks.md`. All allowed. The `framework-change-approved` label is still
  the person's step.

## Round 1 findings

| # | Severity | Status | Where it is fixed |
|---|----------|--------|-------------------|
| 1 | blocker | Resolved | Umbrella Q5 (`tasks/4i/TASK_BRIEF.md:580-584`) and "The person's steps" 1-2 (`:649-660`) now carry the new order: placeholder `main`, Actions settings, no environments, public, fork-approval setting, rulesets; disable `gate`/`drift` and re-check environments in the same sitting as the merge. The sub-brief's "Changes" section points to the umbrella, so there is no conflict left. No other text in the umbrella still says "disable before public". |
| 2a | blocker | Resolved | Sub-brief "How the first release commit is made": `git commit-tree <export tree> -p origin/main`, so the release branch shares history with the placeholder `main` and the PR can be opened. |
| 2b | blocker | Resolved | "How the template is produced" 1 (`tasks/4i/TASK_BRIEF.md:160-162`) records the placeholder as the one allowed exception, with its content and author. |
| 2c | blocker | Resolved | Placeholder content is fixed (one `README.md` = `placeholder`, message "Create README.md"), so AC-G1's scans have nothing to find in it. |
| 3 | should-fix | Resolved | AC-G4 copied verbatim (tree equality, ancestor check, fresh clone with main's export script, nothing from CI). |
| 4 | should-fix | Resolved | AC-G1 copied verbatim, including D3 and "`git log` of the template shows only template commits". |
| 5 | should-fix | Resolved | AC-G5 copied verbatim, including "Anything else found stops 4id and goes to security (G3)". |
| 6 | should-fix | Resolved | The window text now names `environment: merge-gate` / `environment: production` and 03:17 UTC; "same sitting" plus the Environments re-check and the `live-checks.md` record are in the umbrella's steps, Q5 and a new slice AC. |
| 7 | nit | Resolved | `checks.txt` and the sub-brief say AC-B5 (c). `security-gate.md`'s title still says (f); security is changing it in parallel (not reviewed here). |
| 8 | nit | Resolved | Comment wrapped, longest line 115. |
| 9 | nit | Resolved | The pre-publish AC lists ref, full name and GitHub e-mail, says the second e-mail moved to 4ie, and claims the PASS on the PR head only. |
| 10 | nit | Resolved | AC-G3 copied verbatim, including "(PASS or FAIL)" and the (b) exclusions. |

The person's decision to keep the second e-mail's hash out of the repo is recorded in the sub-brief's Handoff and in
4ie follow-up 6. Security's Note A is answered by that decision.

## New findings (round 2)

11. **nit: AC-G5 wording against the placeholder, `tasks/4id/TASK_BRIEF.md` AC-G5 (verbatim from
    `tasks/4i/TASK_BRIEF.md:442`) (owner: orchestrator / product-spec).** AC-G5 says "no branch other than an empty
    default (or none)". With the placeholder, the default branch is not empty: it holds one commit. The "Changes"
    section and "How produced" 1 make the intent clear, so git-release can read it right. When 4ie next touches the
    umbrella, write "no branch other than `main` holding only the person's placeholder commit (or none)".

12. **nit: release commit identity and tree, `tasks/4id/TASK_BRIEF.md` "How the first release commit is made" (owner:
    orchestrator / git-release).** (a) D3 (`tasks/4i/TASK_BRIEF.md:609`) names "login / noreply address", and 4ie
    follow-up 6 says new commits use the noreply address; the section says only "the person's GitHub identity". Set
    `GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_EMAIL` to the noreply address. (b) `<export tree>` must be the id the export
    printed: after adding the export dir to the template clone's index (for example
    `git --work-tree=<dir> add -A && git write-tree`), compare it with the printed id before `commit-tree`. AC-G4
    catches a mismatch at the end anyway, so this is a nit.

13. **nit: "Needs the person" 4, `tasks/4id/TASK_BRIEF.md:98`.** It lists disabling `gate` and `drift` but not the
    Environments re-check that the new slice AC asks for. Add it so the person's to-do list is complete.

14. **nit: placeholder commit message, `tasks/4id/TASK_BRIEF.md` "How the first release commit is made" second
    bullet (owner: orchestrator).** It says the placeholder's message "is GitHub's default 'Create README.md'". The
    real commit (`tasks/4id/live-checks.md`, `e746418`) says "Add placeholder text to README.md". That message is
    neutral, so AC-G1 is not at risk, but the brief should state what is there. Its author e-mail is the person's
    account address, which the round 1 hash line already treats as public: fine under D3.

The 0a503e9 additions are sound. The required-check source gap is real: with "Any source", a commit status named
`verify`, `db-check` or `secrets` from any app with write access (the Claude GitHub App included) would satisfy the
ruleset. Pinning each to GitHub Actions (`integration_id` 15368) before the merge closes it, and the new slice AC makes
it a recorded step. The `live-checks.md` read-back matches AC-G5 for what `gh api` can read; the person's part is
filled in by 6e58de9 (no webhooks, deploy keys, secrets, variables or environments; Actions settings as the
person's steps ask). AC-G5 is met apart from the required-check source, which stays open until before the merge.

## Verdict

**APPROVE.** Every round 1 blocker and should-fix is resolved, the export PASSes, and the four required checks are
green on 6e58de9. Findings 11-14 are nits and don't block; they can be done in 4ie or with git-release's 4id live
work. Still the person's: the `framework-change-approved` label (the PR changes `scripts/template/checks.txt`).

---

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
