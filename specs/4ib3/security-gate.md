Result: PASS

# Security gate: task 4ib, slice 4ib-3 (template CI job, placeholder app, template configs), PR #40

**Who and when.** Gate by security on 2026-12-04, with fresh context.

**What was judged.** Branch `feat/4ib3-template-ci` at head `74bc086`, checked out in a separate worktree. `main`
was at `f315329` (4ib-2 merged), so `origin/main...HEAD` shows only 4ib-3.

**Read:**
- `tasks/4ib3/TASK_BRIEF.md`
- the devops-cicd and qa-test 4ib-3 Handoff entries in `tasks/4i/TASK_BRIEF.md`, including the entry on the port move
- `specs/4i/threat-model.md`: section 2 (row 11 note), T5, T6, F5, F6, F17

**Reviewed:**
- `.github/workflows/template.yml`
- `templates/template-repo/{app/layout.tsx, app/page.tsx, next.config.ts, playwright.config.ts, tests/e2e/home-spec.ts}`
- the template `auth.json` changes
- the `scripts/template/manifest.txt` diff
- the `supabase/config.toml` diff
- the test changes: `prod-auth.test.ts`, `gate-app.test.ts`, `csp.test.ts`, `security-headers.test.ts`,
  `lib/server/csp.test.ts`, and the new `template-workflow.test.ts`

No production access, no secret read, no setting changed.

## Applicable rows and controls

### F6, T6: the new workflow (`.github/workflows/template.yml`)

**What it does:** it runs the PR's own code, exactly as `verify` does. It must therefore get no more than `verify`.

**Controls in the file:**
- **Trigger:** `on: pull_request` only (`:9-11`). It never uses `pull_request_target`, `workflow_run` or `push`.
- **Token:** workflow `permissions: contents: read` (`:13-14`), and the job declares no permissions of its own. The
  token is therefore read-only (fork PRs get a read-only token anyway). There is no `id-token`, so no OIDC token can
  be requested.
- **Checkout:** one `actions/checkout` of `github.event.pull_request.head.sha` with `persist-credentials: false`
  (`:29-32`). The token is used for the checkout only and never lands in `.git/config`. No later step gets a token.
- **Secrets:** no `environment:`, no `secrets.`, and no `GATE_APP_*`, so the merge-gate App key is unreachable.
- **Outputs:** no artifact upload and no cache (`setup-node` has no `cache:`).
- **Job name:** job id and name are both `template-export`, which is not one of the reserved names (gate-check S14-A).
- **Action pinning:** both actions are pinned to 40-hex SHAs with version comments, the same SHAs as `ci.yml`.
  gitleaks is installed by `scripts/ci/install-gitleaks.sh`: a pinned version with its checksum verified.
- **Expressions:** no `${{ }}` inside any `run:`. `runner.temp` is used only in `working-directory`, and
  `github.ref` only in `concurrency`.
- **Where it writes:**
  - The export trees go to `$RUNNER_TEMP/template` and `$RUNNER_TEMP/template-again`, plus the export's own gitleaks
    temp dir, which is removed. Every later step runs in `${{ runner.temp }}/template`.
  - Writes outside `$RUNNER_TEMP` are only the usual tool installs on the throwaway runner, the same as `ci.yml`:
    the global npm install, Playwright's system dependencies, and the Supabase Docker images.
- **Values masked:** the local stack's API URL and anon key are masked and written only to `$GITHUB_ENV`. Both are
  local-only demo values.
- **Nothing published:** the tree is evidence only. The workflow is P (never exported), and nothing from this job
  is a publish input (T5, F5).

**Abuse test:** `template-workflow.test.ts` checks one rule function against the real file (no problem reported) and
against 21 one-rule mutations, each of which must be reported. The mutations cover: the trigger, permissions, the
reserved job names, environment, secrets and tokens, artifact and cache actions, SHA pinning against `ci.yml`,
checkout and `persist-credentials`, `${{ }}` inside `run:`, push / `gh` / curl, writes outside `$RUNNER_TEMP`, the two
exports and their `diff`, step order, `continue-on-error`, and `if:`. `gate-app.test.ts` TM1 now lists the workflow
files exactly: 4 here, 3 in the template.

**Result: pass.** 33/33 and 281/281.

### Row 3 and F17: client-bundle scan in the template

- **Control:** `verify.sh` is unchanged and runs in the template with `CI=true`, on a task branch with a brief. The
  placeholder app makes `next build` write a client bundle, so the bundle scan runs. No switch turns the scan off
  (Q4 default (a) is kept).
- **Proof:** AC-B11, the CI job itself. Per ORCHESTRATOR 3b it is not run locally.
- **Result:** pass by review; CI is the proof.

### Row 11: security headers and the missing CSP

- **Headers:** the template `next.config.ts` sends the baseline headers with the same values as AutomationTest's:
  `X-Frame-Options DENY`, `nosniff`, referrer policy, `Permissions-Policy` and HSTS.
- **Removed:** only the pilot's comments and `cacheComponents: false`, which existed only for the pilot's nonce CSP.
- **Smoke test:** `tests/e2e/home.spec.ts` checks four of the headers.
- **Abuse test:** `template-workflow.test.ts` ("5 headers, equal values, no other").
- **Result:** pass. The CSP decision is below.

### Row 9 and F16: the template `auth.json` and its tests

- **Changes:** the template `auth.json` only drops `https://` from its doc sources and adds a
  `checklist: "README: Production auth settings"` to each `not_managed` entry. Targets are unchanged.
- **Template test branch:** `prod-auth.test.ts` takes it when the tree holds `TEMPLATE_VERSION`. AC2 still pins
  every target, unit and CLI path to AutomationTest's, and pins `expected` to the documented defaults.
- **Negative control (my own run in the exported tree):** I lowered the `password_min_length` target to 6. AC2,
  AC5, AC6 and further tests failed. A weakened target therefore can't pass in the template.
- **Result:** pass. `prod-auth.test.ts` gave 246/246 here and 246/246 in the exported tree.

### Supply chain: the manifest

- **New template-only (T) files:** the placeholder app, the template `next.config.ts` and `playwright.config.ts`,
  and the smoke spec (exported under its `.spec.ts` name, so this repo's Vitest doesn't collect it).
- **Now pilot-only (P):** AutomationTest's own `next.config.ts` and `playwright.config.ts`, `template.yml`, and
  `template-workflow.test.ts`.
- **Protection:** every T source sits under the protected `templates/` path.
- **Export of `74bc086`** with real gitleaks 8.30.1 (full rules): PASS.
- **Result:** pass. `export-template.test.ts` gave 227/227.

### Local Supabase ports (55420-55429 → 25420-25429)

- **Local only: confirmed.** The changes are the `[api]`, `[db]` (with its shadow port), `[db.pooler]`, `[studio]`,
  `[local_smtp]` and `[analytics]` ports in `supabase/config.toml`, plus the same numbers in three test files.
- **Production untouched:** `site_url` and the auth settings are unchanged. Production auth is managed only by
  `prod-auth.mjs` through the Management API, which reads no port. No script runs `supabase config push`.
- **What it fixes:** the move only takes the local ports below Linux's ephemeral port range.
- **Unchanged behaviour:** Docker still binds them to 0.0.0.0 as before.
- **Result:** pass.

### The playwright config in the template

- **Lock guard:** byte-identical to AutomationTest's (test-pinned).
- **No required env vars.** The web server is the same: a fresh production build on 127.0.0.1:3000, with
  `reuseExistingServer: false`.
- **Recording off:** no traces, videos, screenshots or HTML report, so no cookies or headers are recorded (row 13).
- **Result:** pass.

## The CSP decision: 0.1.0 does not need to ship one

**Context.** qa-test noted that baseline row 11 lists a Content-Security-Policy, that the pilot's CSP lives in
`proxy.ts` (P, not exported), and that the template therefore sends none.

**Decision: accepted for template 0.1.0, not blocking.** Reasons:
- **The threat model already decided this.** `specs/4i/threat-model.md` section 2 says "Row 11's CSP stays the
  project's job (the template keeps the baseline headers in `next.config.ts`)".
- **The placeholder has nothing to protect.** It renders two fixed strings: no user input, no data, no forms, no
  scripts or URLs of its own. There is nothing a CSP would defend today.
- **A static CSP would be harmful.** Without a per-request nonce, Next.js App Router needs `'unsafe-inline'` for
  scripts. Projects would copy that weak policy.
- **The pilot's nonce CSP is too app-specific to ship.** It needs `proxy.ts` and makes every page dynamic. Its exact
  sources (Supabase origin, connect-src) belong to each app.
- **The template points every project at its own CSP:**
  - The template `next.config.ts` comment says security designs the CSP in the first threat model, with a nonce set
    per request.
  - Baseline row 11 (shipped in `rules/`) makes the CSP and its abuse test required.
  - `PROJECT_CONTEXT.md` has a `CSP_E2E_TESTS` row ("none yet").
  - `roles/security.md` makes security own the CSP content.
  - So a project's first user-facing task fails its security gate without a CSP.

**Recommended later (template 0.2.0 or the README, owner devops-cicd with security):** one README sentence under
"Your copy" or Phase 0 step 10: "The placeholder sends no Content-Security-Policy; your first threat model adds the
nonce CSP (baseline row 11) before any page shows user data." Optionally, ship a commented `proxy.ts` example.

## Automated results

**Export:** `74bc086` exported with real gitleaks 8.30.1: PASS, tree `bfb68f7517e9e998e6e57d342b367ef986d58964`.

**Tests** (each run alone through `bash scripts/db-lock.sh run -- npx vitest run <file>`), here:

| File | Passed |
|------|--------|
| `template-workflow.test.ts` | 33/33 |
| `prod-auth.test.ts` | 246/246 |
| `gate-app.test.ts` | 281/281 |
| `export-template.test.ts` | 227/227 |

In the exported tree (a git repo made from it): `prod-auth.test.ts` 246/246 and `gate-app.test.ts` 281/281.

**Not re-run:** `csp.test.ts`, `security-headers.test.ts` and `lib/server/csp.test.ts`. Their diff only changes the
port number 55421 → 25421 in constants and comments; devops-cicd ran them 17/17, 17/17 and 16/16.

**CI only:** the `template-export` job, `home.spec.ts` and `verify.sh` (ORCHESTRATOR 3b).

**Not applicable:**
- `npm audit`: `package.json` and the lockfile are unchanged.
- Supabase advisors and RLS: no migration.
- Baseline rows 1, 2, 4-8 and 10 stay N/A.

## Findings

None blocking.

**Info:**
1. **CSP:** see the decision above. A README line is recommended in a later version.
2. **Who takes the template test branch:** `prod-auth.test.ts` and `gate-app.test.ts` take their template branch
   whenever `TEMPLATE_VERSION` exists.
   - **In AutomationTest:** a PR that commits that file would switch them to the template branch. It would also make
     the export fail on a duplicate output, so the `template-export` job turns red: fail closed.
   - **In a customer repo:** the template pins of AC2 (`expected` = the new-project defaults) will need updating in
     the same PR as the decision file that changes `expected`. That is correct and reviewed, not a weakening.
3. **Required check:** making `template-export` a required check on `main` is the person's setting after its first
   green run (Q10). Until then a red run doesn't block merging, but security and code review read CI.
4. **Comparison of the two exports:** the job compares them with `diff -r` only, not modes or tree ids (qa-test note
   2). AC-B10 doesn't require B7, and `export-template.test.ts` covers B7.

## Re-gate at 1f53452

**Result: PASS.** Security re-gated on 2026-12-04 with fresh context, in a separate worktree at `1f53452`.

**Diff reviewed:** `22153c2..1f53452` (commit `1f53452`). Files:
- `.github/workflows/template.yml`
- `templates/template-repo/README.md`
- `tests/integration/db-lock.test.ts`
- the Handoff and sub-brief lines

### `template.yml`

- **Change:** the export step now starts with `set -o pipefail`. A failed second export now fails the step at its
  pipe instead of only at the `diff -r`.
- **This is stricter, and nothing else changed:** trigger, permissions, checkout, pinning and paths are unchanged.
- **Test:** `template-workflow.test.ts` passed 33/33.

### README

- **Change:** "Your copy" now says the placeholder sends the baseline headers but **no Content-Security-Policy**, and
  that the project's first threat model must design one and add it before the first real page ships.
- **Assessment:** this is the recommendation of round 1. The export's deny list, shape scan and gitleaks pass over
  it.

### `db-lock.test.ts`: template branch for the Playwright guard

**Why it changed:** the template's `playwright.config.ts` has the same lock guard as the pilot's but no env-var
check. The two tests that used the pilot's env-var message as the "past the guard" marker therefore failed in the
first `template-export` run.

**What the template branch does** (taken when `TEMPLATE_VERSION` exists):
- The fixture repo gets a trivial spec. Being past the guard now means `playwright test --list` exits 0 and lists
  `Total: 1 test in 1 file`.
- **Without the lock** the assertions are unchanged: lock message present, past-the-guard marker absent, non-zero
  exit.
- **Static check:** the guard must come before `defineConfig(` and before every other `process.env` read. This is
  new and applies in both repos, so it is stricter than before. The pilot keeps its `REQUIRED` order assert.

**Assessment:** nothing about the guard is relaxed, and the new static check adds coverage.

**Negative control (my own run in the exported tree):** I commented out the guard line
(`if (!localTestLockHeld()) throw ...`) in the template's `playwright.config.ts`. `db-lock.test.ts` then failed
AC22/AC23, AC32, AC34 and AC40. A template without the guard can't pass.

### Tests (each run alone through `bash scripts/db-lock.sh run -- npx vitest run <file>`)

| File | Where | Passed |
|------|-------|--------|
| `db-lock.test.ts` | here | 65/65 |
| `db-lock.test.ts` | an export of `1f53452` made a git repo | 65/65 |
| `template-workflow.test.ts` | here | 33/33 |

Export of `1f53452` with real gitleaks 8.30.1: PASS, tree `a747b809c055b383bac894350b4ad4131012eca3`.

### `template-export` on 1f53452 (GitHub Actions, check run 145409262106): **success**

- **Export:** both exports print tree `a747b809c055b383bac894350b4ad4131012eca3`, the same as my local export, and
  `diff -r` found the two trees identical.
- **verify.sh** in the template on `chore/tmplchk-verify`: **PASS 20/20, 0 skipped.** This includes:
  - gitleaks
  - RLS (static check, and all migrations applied to an empty database)
  - `supabase test db`
  - `npm run test` (framework tests, AC-B9)
  - `npm run test:e2e` (the placeholder smoke test with its header checks)
  - `npm run build`
  - "client bundle has no server secrets" (row 3, AC-B11)

### Other checks on `1f53452` at the time of writing

| Check | State |
|-------|-------|
| `secrets` | success |
| `db-check` | success |
| `verify` | still running |
| `merge-gate` | failure |

The `merge-gate` failure is expected: it waits for this gate file and the review file after the last code change,
and for the person's `framework-change-approved` label (`.github/` and `templates/` are protected paths).

**Open items: none.** Info items 2-4 above still stand.
