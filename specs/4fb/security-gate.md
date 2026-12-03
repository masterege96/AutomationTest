Result: PASS

# Task 4fb: security gate (cross-spawn 7.0.6 -> 7.1.2)

Reviewed: `git diff origin/main...HEAD` on `fix/4fb-cross-spawn` (HEAD 7bd7213, base origin/main 2fe2656), 2026-12-03.
Fresh security context; no package code was run (registry metadata and lockfile-only audit only).

## Applicable row: dependency hygiene (supply chain)

| Check | Evidence | Result |
|-------|----------|--------|
| Only the cross-spawn entry changes | Diff of `package-lock.json`: 3 lines removed, 3 added, all inside `node_modules/cross-spawn` (lines 3193-3195: `version`, `resolved`, `integrity`). Other changed file: `tasks/4fb/TASK_BRIEF.md` (always allowed). | OK |
| `package.json` unchanged | `git diff --quiet origin/main...HEAD -- package.json` exits 0. | OK |
| Integrity matches the registry | `npm view cross-spawn@7.1.2 dist.integrity` = `sha512-8BPK2r+sKWC8sDinRwLwrFMq2lXTBBwzYYEB9LiCznfMurOi4FOvQflq3XOLGG+HPdMSVpe+k/s96+AtDEOgPg==`, identical to the lock. `dist.tarball` = `https://registry.npmjs.org/cross-spawn/-/cross-spawn-7.1.2.tgz`, identical to `resolved`. | OK |
| Dependencies and engines unchanged | Registry 7.1.2: `dependencies` {path-key ^3.1.0, shebang-command ^2.0.0, which ^2.0.1}, `engines` {node >= 8}; lock entry has the same (unchanged lines). No new packages enter the tree. | OK |
| No install scripts | Registry `scripts`: lint, test, prepare, release, prerelease, postrelease. No `preinstall`/`install`/`postinstall`; `prepare` does not run for registry tarball installs. Lock entry has no `hasInstallScript`. | OK |
| Publisher | 7.1.2 published 2026-11-29T03:57Z by `satazor`, the package's sole long-standing maintainer. | OK |
| Semver range satisfied | Dependent (eslint) requires `cross-spawn ^7.0.6`; 7.1.2 satisfies it. Dev-only (`"dev": true`). | OK |

## Automated results

- `npm audit --package-lock-only` on main 2fe2656: 1 critical (cross-spawn, GHSA-ghv9-86vm-4v8m).
- `npm audit --package-lock-only` on this branch: 0 vulnerabilities (info/low/moderate/high/critical all 0); `--audit-level=high` exits 0.
- Secret scan: the diff contains only a version, a public registry URL and a public hash; no secrets. CI `secrets` job remains authoritative.
- Supabase advisors / RLS check: not applicable (no DB, app or config change).

## Manual review of the diff

No routes, client code, SQL, `dangerouslySetInnerHTML`, env vars, LLM use or uploads changed. Not a `next` version change, so no CSP/header re-check is required.

## Notes

- `package-lock.json` is a protected path: the merge still needs the person's `framework-change-approved` label (ORCHESTRATOR.md 3a), applied after the last push.
- AC3's `npm ci` success is to be shown by CI `verify`; not run here.
