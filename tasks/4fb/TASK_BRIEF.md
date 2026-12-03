# Task 4fb: update cross-spawn to 7.1.2 (critical npm audit advisory)

| Field | Value |
|-------|-------|
| State | DONE (PR #29, `5e78b8a`) |
| Owner role | devops-cicd |
| Branch | `fix/4fb-cross-spawn` |
| Worktree | none (cloud checkout) |
| Depends on | none (base main `2fe2656`) |

## Request

Orchestrator, 2026-12-03: the person's `npm ci` on their PC reported "1 critical severity vulnerability". `npm audit`
names `cross-spawn` 7.0.0-7.0.6, GHSA-ghv9-86vm-4v8m (command injection on Windows when spawning batch files). It is a
dev-only dependency (via `eslint`). The person was told not to run `npm audit fix` locally; this PR does the fix.

## Goal

`npm audit` reports 0 vulnerabilities with the smallest possible lockfile change.

## Acceptance criteria

- [ ] AC1: `package-lock.json` changes only the `node_modules/cross-spawn` entry: version `7.1.2`, its `resolved` URL
  and `integrity`. Its dependencies and engines stay the same. `package.json` does not change.
- [ ] AC2: the `integrity` equals the registry's for `cross-spawn@7.1.2` (`npm pack cross-spawn@7.1.2 --json`).
- [ ] AC3: `npm audit` reports 0 vulnerabilities; `npm ci` succeeds in CI.
- [ ] AC4: security gate PASS; review APPROVE; CI green; the person's `framework-change-approved` label (protected
  path).

## Security rows that apply

- Dependency hygiene (supply chain): only a minor update (7.0.6 to 7.1.2, inside eslint's `^7.0.6` range) of an existing transitive dev dependency.

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
package-lock.json
```

## Inputs

- The person's `npm ci` output (2026-12-03 11:50 UTC); `npm audit` on main `2fe2656`.

## Destructive change?

- [x] No
- [ ] Yes

---

## Handoff (each role appends; never delete earlier entries)

### devops-cicd (orchestrator), 2026-12-03

- **Changed:** `package-lock.json` (cross-spawn entry only, 3 lines), this brief.
- **Why by hand:** `npm audit fix` and `npm update cross-spawn --package-lock-only` with the container's npm also
  re-normalised unrelated entries (added optional `@emnapi/*` packages, dropped `peer` flags), so only the
  cross-spawn lines were taken over. `npm audit` on the edited lock: 0 vulnerabilities. Integrity matches
  `npm pack cross-spawn@7.1.2 --json`.
- **verify.sh:** not run locally (the full suite runs on GitHub CI).

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
