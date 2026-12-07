Result: APPROVE

## Round 2 (PR 45, head f70e8c1)

Reviewer: code-reviewer, 2026-12-07. Reviewed `git diff cfcfb42 f70e8c1` (one commit, 11 files) in a detached scratch
worktree, removed afterwards. The delta fixes round-1 findings 1-4 and 6 and the security gate's round-1 FAIL.

### Checks run

- One file at a time through `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`:
  `gate-fetch.test.ts` 41/41, `bootstrap-check.test.ts` 187/187, `bootstrap-new-project.test.ts` 436/436,
  `export-template.test.ts` 249/249 passed.
- `node scripts/export-template.mjs HEAD <scratch>`, gitleaks on PATH: source f70e8c1, tree
  `1b62f0bd86046cb685d6845a5b6994c4dccf55ce`, `export: PASS`. The exported `.gitignore` no longer names the local
  file, and no exported file mentions `scripts/template`.
- `git check-ignore -v --no-index scripts/template/checks.local.txt` matches `scripts/template/.gitignore:2`; the new
  file is classified by `P scripts/template/**`, so it is never exported.
- Security fix: a non-hash line in the local file now fails as `local checks line N: not a hash line` with no text,
  and a test plants a raw address as a line and as a malformed hash line and checks it is never printed. A symlinked
  `scripts/` or `scripts/template/` fails (`export-template.mjs:126-127`, tested with a symlinked
  `scripts/template`). The committed `checks.txt` still names the kind on a bad line, which is fine (reviewed file).

### Round 1 findings

| # | Status | Note |
|---|--------|------|
| 1 | Resolved | Root `.gitignore` lines removed; the rule is in `scripts/template/.gitignore` (never exported); test label updated. |
| 2 | Resolved | `bootstrap-new-project.sh:292-293` names no source-repo file or task id. |
| 3 | Resolved | The readable-but-odd case has its own fix line ("node must be installed, and the repository must be under your personal account"), tested exactly; the `:283-284` comment now matches. |
| 4 | Resolved | Label is `include.path`. |
| 5 | Carried to 4ie-4 | Recorded in `tasks/4ie/TASK_BRIEF.md` Handoff (the person's export must print `local checks read`). |
| 6 | Partly resolved | README `:76-78` rewrapped. `tasks/4i/TASK_BRIEF.md` was rewrapped, but the overflow moved to `:443` (157 characters): see 7. |

### New findings (round 2)

7. **nit: `tasks/4i/TASK_BRIEF.md:443` (owner: orchestrator).** Still over 120 characters after the rewrap (157);
   break it after "no webhooks (`gh api` reads of `repos/<template>`,".
8. **nit: `tasks/4ie/TASK_BRIEF.md:124` (owner: devops-cicd).** The AC-X7 Handoff line still says the Q5 comment
   "says the brief is exported by its T line"; the comment now says every template copy ships it. Update the line.

### Verdict

**APPROVE.** Findings 1-4 are resolved, 5 is carried to 4ie-4 in writing, and the security fix is correct and tested.
Nits 7 and 8 don't block.


## Round 1 (PR 45, head cfcfb42)

Reviewer: code-reviewer, 2026-12-07, fresh context. Reviewed `git diff origin/main cfcfb42` (base cb72074, 13 files)
on `fix/4ie-1-followups` against `roles/code-reviewer.md`, `tasks/4ie/TASK_BRIEF.md` AC-X1 to AC-X8 and its Handoff
entry "devops-cicd, 2026-12-07", `tasks/4i/TASK_BRIEF.md` Handoff "orchestrator, 2026-12-07" items 1-7,
`specs/4id/review.md` nits 16, 17, 23 and `specs/4id/security-gate.md` notes B and C. Work done in a detached scratch
worktree, removed afterwards. No personal value was printed, seen or asked for.

### Checks run

- One file at a time through `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`:
  `gate-fetch.test.ts` 41/41, `bootstrap-check.test.ts` 187/187, `export-template.test.ts` 248/248 passed.
- Mutation: with `|^include\.|^includeif\.` taken out of `gate.yml`'s post-fetch regex, 4 `gate-fetch` tests fail
  (the static AC-E5 test and the 3 planted include keys), so the new fixtures really exercise the regex. Restored.
- `node scripts/export-template.mjs HEAD <scratch>`, gitleaks on PATH: 83 files, source cfcfb42, tree
  `8c1842275df8e40302ac1eec2cb92d81c96df280`, `export: PASS`. No `scripts/template/` file in the exported tree.
- Scope: every changed path is in the brief's allowed list (`.github/workflows/gate.yml`, `.gitignore`, `scripts/**`,
  `templates/**`, `tests/integration/**`, `tasks/**`). No dependency change.
- The PR commit's author and committer addresses are GitHub noreply addresses (4i follow-up 6); its message names
  neither the source repo nor its owner.

### Acceptance criteria

| AC | Result | Evidence |
|----|--------|----------|
| X1 | Met | `gate.yml:77` regex adds `^include\.|^includeif\.`; git lowercases the section, so `IncludeIf` is caught (planted mixed-case fixture). `--local` doesn't follow includes, so the comment at `:72-73` is right. |
| X2 | Met | `bootstrap-check.sh:285-296`: `OWNER_READ` splits a failed read (`unreadable`, tests for 403/404/500/no code kept) from a readable odd answer (14 cases assert the exact line). See nit 3. |
| X3 | Met | Label is now "the per-URL shape". See nit 4 for the new include label. |
| X4 | Met | `CHANGELOG.md` has `[0.1.0] - 2026-12-07` with private-repo support and `[Unreleased]` for 0.1.1. The README step 7 entry is correctly unreleased: it landed in cb72074, after the 0.1.0 source 0d4aaa5. |
| X5 | Met | `export-template.mjs:121-126, 199-214, 307`: git-ignored, read only if a regular file, hash lines only, committed = FAIL, never exported, tree id unchanged; all tested. See findings 1 and 5. |
| X6 | Met | Hash lines must match `^[0-9a-f]{64}$` (one word) in either file; 7 committed and 1 local malformed shapes tested with the line number. |
| X7 | Met | `bootstrap-new-project.sh:292-293` now says the brief is exported and removed. See nit 2. |
| X8 | Met | Q5 test runs the exported `verify.sh`'s own `sed` expression and refuses `[` (nit 16); umbrella AC-G5 names the placeholder commit (nit 17); README step 7 says to ask the org owner (note B); nit 23 answered in the Handoff (public, `gate` ran on PRs 42-44 without a policy). |

### Findings

1. **minor: `.gitignore:39-41` (owner: devops-cicd).** `.gitignore` is an `F` file, so every new project gets
   "# the export's local checks: hash lines kept off a public repo" and `scripts/template/checks.local.txt`, a path
   and an export step that don't exist in the template (confirmed in the exported tree). It names no owner or repo,
   but it is source-repo machinery shipped to customers and it isn't in the `[Unreleased]` changelog. Put the ignore
   rule in a new `scripts/template/.gitignore` instead (covered by `P scripts/template/**`, so never exported) and
   drop the root lines; the `git check-ignore --no-index` test at `export-template.test.ts` works unchanged.
2. **nit: `scripts/bootstrap-new-project.sh:292` (owner: devops-cicd).** This exported comment now points at
   `scripts/template/manifest.txt` and "task 4id", neither of which exists in a template copy. Say "shipped by the
   template export" without the path. (Task ids in exported comments are an older pattern, e.g. `gate.yml`, so not a
   new leak class; just don't add a dangling path.)
3. **nit: `scripts/bootstrap-check.sh:294` and `:283` (owner: devops-cicd; test: qa-test).** "unexpected owner type"
   now also covers not-JSON, an empty answer and a missing `node`, which are not owner types, and the fix line still
   says "gh needs read access to this repository" although the read worked. AC-X2 is met as written; consider
   "(could not read: no User or Organization owner in the answer)" and a fix line that doesn't blame gh access, and
   update the `:283` comment ("no node, bad JSON or any other value is can't read") to match.
4. **nit: `tests/integration/gate-fetch.test.ts:535` (owner: qa-test).** The new label "include.path (where
   actions/checkout v6+ keeps credentials)" again states a claim about `actions/checkout` instead of naming what is
   planted, which is what AC-X3 just removed from the extraheader label (the 4i follow-up 1 text points at
   `includeIf` for checkout). Label it "include.path" only.
5. **nit: release procedure, 4ie-4 (owner: git-release).** The local hash lines are enforced only where the file
   exists: the `template.yml` CI export and any export on the agent machine don't check the second e-mail. For
   AC-R1, record in `tasks/4id/live-checks.md` (or the 4ie-4 record) that the person's AC-G4 export run printed
   `export: local checks read: scripts/template/checks.local.txt`, so the check is proven to have run for 0.1.1.
6. **nit: `templates/template-repo/README.md:76` and `tasks/4i/TASK_BRIEF.md:442` (owners: devops-cicd;
   orchestrator).** Prose lines of 140 and 159 characters, over 120; rewrap.

### Verdict

**APPROVE.** All eight ACs are met and tested; the touched test files pass and the new include fixtures fail when
the regex is reverted. No blocker or major. Finding 1 (minor) and the nits can be fixed in this PR or carried to
4ie-2/4ie-3; finding 5 belongs to 4ie-4.
