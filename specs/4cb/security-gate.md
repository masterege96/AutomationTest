Result: PASS

# Security gate: task 4cb (judge job renamed to `gate-run`; leftover/finished-run `pending` App checks, R4)

Author: security (Gate), 2026-12-04, fresh context (not the builder's, not code-reviewer's; `specs/4cb/review.md`
not read). Reviewed: `git diff 2ba244c..5419ec5` (main's base to the last code/test commit) against
`tasks/4cb/TASK_BRIEF.md`, `specs/4cb/threat-model.md` (F1-F10, G1-G6, section 6 fixtures 1-35) and
`rules/security-baseline.md`. No code, test, setting, label or secret touched; no GitHub write except this push.

Changed paths (all inside the brief's allowed paths): `.github/workflows/gate.yml`, `scripts/gate-report.sh`,
`scripts/gate-check.sh` (header comments only), `scripts/bootstrap-check.sh` (one fix text), `tests/integration/**`,
`specs/4cb/threat-model.md`, `tasks/**`. `ci.yml`, `drift.yml`, `package.json`, `package-lock.json` unchanged.
Protected paths changed (`.github/**`, `scripts/**`): the person's `framework-change-approved` label is still needed
after the last push that changed them (AC22; not checked here, the merge-gate reads it).

## 1. Applicable rows: control, abuse test, result

| Row | Control (file:line at 5419ec5) | Abuse test (name) | Result |
|-----|--------------------------------|-------------------|--------|
| Gate integrity: rename (AC1-AC5, F8) | `gate.yml:29` job `gate-run`, no `name:`, no environment/secret/job permissions; `gate.yml:218` `needs: [gate-open, gate-run]`, `:256-259` `needs.gate-run.*`; no `merge-gate` job in any workflow; S14-A reserved names unchanged (`gate-check.sh` code identical to `2ba244c`) | `TM1` x4, `AC1 (F8): nothing 4cb adds ... approval`, `TM2` x3, `TM3`; gate-spoof "gate-check.sh judging this PR's gate.yml against main at 2ba244c (task 4cb AC4)" (exempt under both scripts; `pull_request`/`push`/`workflow_dispatch` FAIL; `actions: write`/`write-all` FAIL; `merge-gate`/`gate` reserved; `gate-run` not reserved) | pass |
| Gate integrity: own leftover (AC8, AC9, F4) | `gate-report.sh:218-226` leftover only for exact `<own prefix>pending`, numeric id != `MY_ID`, app/name/head match, max 5; `:279` own skip is a full-string compare; `:351-361` PATCH after the own PATCH, body `conclusion=failure`, `external_id`, title, summary only; errors are warnings | `TM7`-`TM15` (incl. prefix edge cases `123.10.pending`, `1123.1.pending`, `123.1.pendingx`, `123.1.`; wrong app; own time key) | pass |
| Gate integrity: ignored pending check (AC10-AC12, F1, F2, G1-G6) | `gate-report.sh:227-239` `has_sibling` (app, name, head, `completed`, exact `<run>.<attempt>.` + `TIME_RE`); `:280` strict candidate regex, other `*.pending` malformed `:297`; `:240-268` lookup validates field count, `.id` echo, path, event, six statuses, `run_attempt` regex; `:288-293` `10#` compare, lower attempt rejected, `completed` or later attempt required; ignored checks never written | `TM16` (live case verbatim: success, zero calls on 144536096001, lookup with workflow token), `TM17` (cause (a) -> pending), `TM18` (12 non-Siblings), `TM19`, `TM20` x2, `TM21` (49 lookup answers + G4), `TM22`, `TM23`, `TM24`, base-10 attempt test; `expect4cb` in every 4cb fixture (no POST but creation, no PATCH but own + leftover, never `success` on a leftover) | pass |
| Token scope in a privileged job (AC13, AC13d, F3) | `gate.yml:223-225` report job `permissions:` exactly `contents: read`, `actions: read`; `gate-open` `permissions: {}`; `gate-run` none; workflow level unchanged; App token request unchanged (`permission-checks: write`) | `TM29` x2, `AC4 (4cb AC13)` static, `TM27` x2 (token per call recorded by the stub) | pass |
| Token handling (AC13a-c, F3) | `gate.yml:260` `RUNS_READ_TOKEN: ${{ github.token }}` (a name `gh` ignores); `gate-report.sh:94-95` copied into a non-exported shell variable and `unset`; `:253` used only as per-call `GH_TOKEN=` prefix on `GET repos/$REPO/actions/runs/$id`, stderr discarded, no `--paginate`, no retry; lookups only on a success verdict, once per run id, max 10; empty token -> no lookup; log has fixed words and validated numbers only | `TM25` x4, `TM26`, `TM28`, `TM31`, `AC13a/AC13b (static)`, gate-check `AC24` (`github.token` count 2, second only as `RUNS_READ_TOKEN`) | pass |
| Untrusted input into a privileged job | Run id/attempt only from our own `external_id`, regex-checked, run id only as URL path segment; API answers validated before use and never printed; nothing PR-derived added to requests or log; no `${{ }}` in `run:` (4ca AC3 unchanged) | `TM21`, `TM22`, `TM30` x2, `TM31`, 4ca AC3/AC13 tests | pass |
| Write paths (AC12 static, F5, G3) | `gate-report.sh`: 7 `gh api` calls, each with `--method`; 2 PATCH (own, leftover), 1 POST (own creation); the only `actions/` call is `GET repos/$REPO/actions/runs/<id>`; no `rerun`, `cancel`, `approve`, `pending_deployments`, `dispatches` | `TM30 AC12 (F5/G3)` | pass |
| Fail-closed parsing (AC16, AC17) | `gate.yml:85-96` read step: `awk` reads all input, any pipeline failure / no Date / bad Date -> the `::error::` line, exit 1; `gate-report.sh:183` same parsing, 1970 fallback unchanged | `TM32` (64 KiB headers, no/bad Date, `awk`/`tr` failing, under `bash -e -o pipefail`), `TM33` x2 | pass |
| Rollback / spoof by name (T1, T5, F6) | Branch protection pins `merge-gate` to App 6043332 (4ca live AC28); `gate-check.sh` header R2/R4/P6b wording (AC7, AC15, AC19); bootstrap fix text (AC6) says re-pinning to Actions locks `main` | `TM6` x4, `AC17 (4cb AC7)` header test, verify-fixes "bootstrap-check [merge-gate] after the rename (task 4cb AC6)" (6 scenarios byte-identical but the one fix line) | pass |
| 13 Secrets | No new secret; App key/token action SHA and inputs unchanged; no token printed, written or in a URL | `TM2 AC2/AC13`, `TM31`, 4ca AC3/AC4/AC9/AC13 tests (pass unchanged) | pass |
| 1, 2, 4-12, 3 | N/A as in the threat model section 2 (no route, UI, data model, payment, upload, AI, client change) | - | - |
| 14 | Indirectly (a forged green `merge-gate` is a production write): covered by the gate-integrity rows above; no DB change | - | - |

## 2. Automated results

- **Tests (local, one file at a time via `scripts/db-lock.sh`, at 5419ec5):** `gate-app.test.ts` 287/287,
  `gate-spoof.test.ts` 316/316, `gate-check.test.ts` 85/85, `verify-fixes.test.ts` 231/231.
- **Mutation check (security's own, in a scratch clone, each mutation of `gate-report.sh` alone, `gate-app.test.ts`
  re-run):** every one of these was caught (failing tests in brackets): lookup `event` check dropped (4), `path` check
  dropped (7), answer `.id` echo dropped (3), status set dropped (2), lower-`run_attempt` rule dropped (2), "completed
  or later attempt" dropped (8), Sibling `status` check dropped (3), Sibling `head_sha` dropped (1), Sibling `app.id`
  dropped (2), Sibling name dropped (1), Sibling `TIME_RE` dropped (2), Sibling of any attempt accepted (2), loose
  candidate regex `^[0-9]+\.[0-9]+\.pending$` (7), own skip as prefix match (6), leftover PATCH `success` (15),
  leftover app/name/head check dropped (5), leftover cap dropped (1), lookup cap dropped (1), malformed listing rows
  accepted (3), `RUNS_READ_TOKEN` exported instead of unset (144), lookup sent with the App token (79), lookups on a
  failure verdict (7). One mutation survived and is equivalent (not a gap): dropping the "more than one line" test on
  the lookup answer, because a second line always breaks the 5-field split or the `run_attempt` regex, and `@tsv`
  escapes tabs/newlines inside fields.
- **CI at 5419ec5** (`gh api .../commits/5419ec5.../check-runs`): `verify` success, `db-check` success, `secrets`
  (gitleaks) success. The App `merge-gate` check is `failure` (`gate-check: FAIL`) because the gate files were not yet
  on the branch; expected, and it is judged by main's `2ba244c` code.
- **`npm audit --audit-level=high`:** 0 vulnerabilities (no dependency change).
- **Secret scan:** CI `secrets` green; a pattern grep of the diff (GitHub tokens, PATs, private key blocks, AWS keys)
  found nothing. Test tokens are generated at run time.
- **Supabase security advisors / RLS check:** N/A for this diff (no migration, no DB change); `verify` (which
  includes the RLS check) is green.
- `bash -n` clean on `gate-report.sh`, `gate-check.sh`, `bootstrap-check.sh`.

## 3. Manual review of the diff

- **Server-side authorization / new routes, client-trusted values, raw SQL, `dangerouslySetInnerHTML`, new client env
  vars, LLM output, uploads:** none in this diff.
- **Can any new rule produce a `success` that should not exist?** No. The only new paths that change the outcome are
  (1) skipping this run attempt's own exact `<prefix>pending` key and (2) ignoring another run's pending key only with
  a completed same-run, same-attempt time-keyed Sibling on the Head and a fully validated finished lookup; the Sibling
  itself is still ordered by the 4ca rules. Cause (a) (no Sibling) stays `another run is still open`. Every lookup
  problem keeps the check pending. Verified by reading `gate-report.sh:271-309` and by the mutation results above.
- **Can the report write a check of another run?** No. The leftover list (`:218-226`) admits only the exact own
  `pending` key, a numeric listed id other than `MY_ID`, with app/name/head matched; the PATCH body is
  `conclusion=failure` only. Ignored checks get no call at all (TM16 asserts zero calls on 144536096001).
- **Leftover ordering:** the leftover PATCH runs only after the own PATCH succeeded (`die` before it otherwise), and
  the leftover was always created before `MY_ID`, so its `failure` can't become the latest-created check and hide
  this run's verdict (threat model T7).
- **Token isolation:** the workflow token never enters `gh`'s environment except as the per-call `GH_TOKEN` of the
  one GET; `GITHUB_TOKEN` is not set in the report step; check-runs calls keep the App token (fixture-checked per
  call). The checkout step in the report job already used the job token (`persist-credentials: false`); `actions:
  read` adds read of this public repo's Actions data only.
- **Tests not weakened (AC5):** the changes to existing tests in `f3d0c76` follow the rename and the brief (listing
  on every verdict; AC18 titles; a copy of this `gate.yml` now FAILs through B1 + B4, and a copy of the 4c `gate.yml`
  still FAILs as reserved job id `merge-gate`; `github.token` count 2 with the second pinned to `RUNS_READ_TOKEN`).

## 4. Findings

No blocking finding. Notes (no change required for this gate):

- **N1 (residual, as designed):** R4' (cause (a), a still-running or un-lookup-able run, cause (d)), R7 (GitHub's
  "latest created check counts" assumption) and R8 (the P6b one-merge window) stay open as accepted in the threat
  model section 7. All are fail closed except R8, which is bounded by the person's steps in P6b.
- **N2 (live proof still owed):** AC23-AC26 (threat model fixtures 36-38) run after merge on draft throwaway PRs and
  the reopened PR #32 (F7). The task is not DONE until they are recorded in `tasks/4cb/live-checks.md`.
- **N3 (this PR's own head):** it is judged by `2ba244c`'s gate, which still has R4: a stuck `pending` App check on
  this head needs an empty commit (no re-label), as the brief says.
- **N4 (label):** the person's `framework-change-approved` label must be applied after the last push that changed
  `.github/**` or `scripts/**` (AC22). This file and `specs/4cb/review.md` are not code, so they don't require a
  re-label.
