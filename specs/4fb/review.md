Result: APPROVE

# Task 4fb: code review (cross-spawn 7.0.6 -> 7.1.2)

Reviewed: `git diff origin/main...7bd7213` (base `2fe2656`): `package-lock.json` (3 lines), `tasks/4fb/TASK_BRIEF.md` (new).
Inputs read: `roles/code-reviewer.md`, `ORCHESTRATOR.md` §3a, `tasks/4fb/TASK_BRIEF.md`, `specs/4fb/security-gate.md` (Result: PASS),
`scripts/verify.sh` scope logic. No schema, threat model or test plan applies (lockfile-only dependency fix).

## Acceptance criteria

- **AC1: met.** The only lockfile hunk is `node_modules/cross-spawn` (package-lock.json:3193-3195): `version`, `resolved`,
  `integrity`. `dev`, `license`, `dependencies` (`path-key ^3.1.0`, `shebang-command ^2.0.0`, `which ^2.0.1`) and
  `engines` (`node >= 8`) are unchanged and match the registry metadata for 7.1.2 (`npm view cross-spawn@7.1.2`), which is
  identical to 7.0.6's. `package.json` is unchanged.
- **AC2: met.** The lockfile integrity `sha512-8BPK2r+s...DEOgPg==` equals both `npm view cross-spawn@7.1.2 dist.integrity`
  and `npm pack cross-spawn@7.1.2 --json --dry-run`. The `resolved` URL is the canonical registry tarball.
- **AC3: met.** `npm audit --package-lock-only` on the branch: `found 0 vulnerabilities`. `npm ci` succeeds in CI: on
  7bd7213 the steps `Install (lockfile only)` in `verify` and `db-check` both succeeded (npm 11.6.1, the pinned
  `packageManager`). The remaining `verify`/`db-check` steps were still running when this review was written.
- **AC4: partly pending, outside this role.** Security gate is PASS; this review is APPROVE. CI green and the
  person's `framework-change-approved` label (`package-lock.json` is a protected path, ORCHESTRATOR §3a) are still
  needed before merge.

## Scope

The brief's Allowed paths block is `package-lock.json`. verify.sh takes the task id `4fb` from branch
`fix/4fb-cross-spawn`, always allows `tasks/*` and `specs/4fb/{security-gate,review}.md`, and matches the rest against
the block. Every changed non-tasks path (`package-lock.json`) is covered. No drive-by changes, and no new dependencies.

## Compatibility

`npm ls cross-spawn --all --package-lock-only`: one copy, `eslint@9.39.5 -> cross-spawn@7.1.2`. eslint's lock entry
requires `"cross-spawn": "^7.0.6"` (package-lock.json:3658), and 7.1.2 satisfies it. No other package depends on
cross-spawn, so no tree layout or dedupe changes are needed. The `8.0.0` major was correctly avoided.

## Findings

1. `tasks/4fb/TASK_BRIEF.md` (Security rows, "only a patch-level update"): nit. 7.0.6 -> 7.1.2 is a semver-**minor**
   bump. It is still inside eslint's `^7.0.6` range, and the deps and engines are unchanged, so nothing is at risk;
   only the wording is wrong. Owner: devops-cicd.
2. Environment note, no action: the container's npm 10.9.9 rejects `npm ci --dry-run` with "Missing: @emnapi/runtime,
   @emnapi/core from lock file". The same error happens on main `2fe2656`'s lockfile, so this branch did not cause it.
   It comes from the npm version (CI uses the pinned npm 11.6.1, where `npm ci` succeeds). It agrees with the handoff
   note that the container's npm re-normalises optional `@emnapi/*` entries, and it supports taking over only the
   cross-spawn lines by hand.
