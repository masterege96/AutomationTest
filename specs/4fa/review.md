Result: APPROVE

# Code review: task 4fa, round 2 (PR #28, branch `chore/4fa-close-4f`, base `origin/main` `2fe2656`)

## Round 2 (head `96de7c5`)

- **Finding 1 (blocker): resolved.** `96de7c5` adds a fenced block under "Allowed paths" in
  `tasks/4fa/TASK_BRIEF.md` (the decision file, `specs/4fa/security-gate.md`, `specs/4fa/review.md`) and a handoff
  note. Re-run locally: `bash scripts/verify.sh --no-db` prints `PASS  all changed files are inside the allowed paths`.
  The coordinator reports the only local FAIL is `npm run test:e2e`, which needs the local stack and browsers; CI must
  show `verify` green before merge (AC5).
- Since round 1 (`5ee9662`), the only changes are the two gate files and `tasks/4fa/TASK_BRIEF.md`, all non-code under
  ORCHESTRATOR 3a, so the security gate (`1028859`) is not stale. `board.sh` and `lessons.sh` still exit 0 (7 open,
  L4f.3 listed, L24 gone).
- **Finding 2 (nit):** unchanged, accepted; it is tracked as L4f.3.
- No new findings.

## Round 1 (head `5ee9662`), kept for the record

## Findings

### 1. blocker (resolved in round 2): `verify` will fail its scope check (AC5 "CI green" not met)

- **Where:** `tasks/4fa/TASK_BRIEF.md:40-41` (Scope, "Allowed paths").
- **What:** the brief has no fenced block under "Allowed paths". `scripts/verify.sh:76-79` reads the first fenced
  block after "Allowed paths" and fails when it is empty, before it looks at the changed files. Reproduced locally:
  `bash scripts/verify.sh --no-db` prints `[scope]` ... `FAIL  allowed paths listed in the brief` /
  `add globs under 'Allowed paths' in tasks/4fa/TASK_BRIEF.md`. The changed paths themselves are fine (all under
  `tasks/**`, plus this task's gate files, which verify.sh always allows), but the required `verify` check will be red.
  The earlier docs-only briefs (4ec, 4ed, 2d) all have a non-empty fenced block.
- **Fix (owner: git-release / orchestrator):** add a fenced block with at least one non-comment line after line 41, for
  example:

  ```
  tasks/decisions/2026-12-03-4f-prod-auth-first-check.md
  specs/4fa/security-gate.md
  specs/4fa/review.md
  ```

  (A block with only `#` comments is stripped to empty and still fails.) This is a `tasks/**` change, so per
  ORCHESTRATOR 3a it is not a net code change and does not make the gate files stale; a fresh review is still needed to
  flip this file to APPROVE.

### 2. nit: DONE without `post-deploy.md`

- **Where:** State rows of `tasks/4a`, `4b`, `4d`, `4h`, `4ed`, `4f` `TASK_BRIEF.md:5`.
- **What:** ORCHESTRATOR section 3 lists `post-deploy.md` as the requirement for `DONE`. None of these tasks has one.
  This matches existing practice (4ea, 4ec, 2d are `DONE` without one) and the question is carried as the open lesson
  L4f.3, so it does not block. No change needed in this PR. Owner: the person (L4f.3).

## Checks that passed

- **AC1:** the decision file's result block is byte-identical to the block in the person's 11:53:26 UTC message (the
  text between the two `<!-- ... -->` markers, quotes and `>` decoded; diffed with `diff`). The line before the block
  ("Revoke the token now ...") is the script's `revokePrompt` outside the markers, correctly left out. Who/when are
  stated. `sha256sum` of `supabase/production/auth.json` and `scripts/prod-auth.mjs` at `2fe2656` start with
  `440448351866` and `78dc7ddf071e`, as the block says. The block's values equal `expected`/`target` in `auth.json`.
- **AC2:** decision item 4 says the revocation is the person's report ("revoked", 12:04:13 UTC, matches the thread)
  and that agents can't see the token list.
- **AC3:** 4f State `DONE (PR #27, 2fe2656; AC32 open until the first apply)`, AC29-AC31 ticked, AC32 unticked.
  `tasks/4f/lessons.md:21` `Closes: L24` follows the L4e.4 format (blank line after the heading, then
  `Closes: <id>`). L24's second open question is carried into L4f.3 (open, the person); its first is answered by rule 4
  (PR #27).
- **AC4:** State rows match the merge commits on `origin/main`: 4a #16 `fcf8ec2`, 4b #17 `26119bc`, 4d #19 `1bccd4c`,
  4h #20 `3b3eda3`, 4ed #26 `5e60e33`, 4f #27 `2fe2656`; 4c #21 `34fcc34`. 4c `VERIFYING` is correct:
  `tasks/4c/TASK_BRIEF.md:178-186` has AC29-AC31 (after-merge, throwaway PRs) unticked, and nothing in the brief records
  them. `bash scripts/board.sh` exits 0 and shows the new states; `bash scripts/lessons.sh` exits 0, 7 open, L24 gone,
  L4f.3 listed.
- **AC5 (secrets):** no token, project ref, host or URL in any changed file (grep for `sbp_`, `https?://`,
  `supabase.co`, entities); the command line uses the placeholder `<ref>`.
- **Scope:** every changed path is under `tasks/**`; no protected path changed, so no label is needed.
