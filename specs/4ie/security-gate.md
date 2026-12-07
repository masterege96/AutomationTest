Result: PASS

## Gate at a688218 (slice 4ie-3, PR 47, round 4)

Author: security (Gate), 2026-12-07, detached scratch worktree. Gated head: **a688218** (final head of PR 47 when
gated; 6 commits over origin/main 56de6b0). Scope of this round: `git diff 87a7978 a688218` (1 commit:
`scripts/check-rls.mjs`, `tests/integration/check-rls.test.ts`, template README RLS entry, brief), plus a re-run of
every adversarial case from rounds 1-3. No value of the person's was printed, seen or asked for. No setting, label or
merge touched; no production access; nothing pushed. Result: **PASS**. Round-3 findings 1-3 are fixed. The remaining
gaps are deliberate constructions that an agent is unlikely to write by accident, and the CI catalog test backstops
`public`. They are recorded as notes 1-3 (non-blocking, per the convergence rule set in round 3).

| Check | Result | Evidence |
|-------|--------|----------|
| AC-F3: check-rls fails a table without RLS, policy or grant | PASS | All 68 adversarial cases from rounds 1-3 re-run at a688218. Every case that leaves a table open now exits 1: quoted and case-folded names, no-op quoted drops, DO and function bodies (dollar, `'...'`, `E'...'`, `U&'...'`, `uescape`, non-ASCII tags, comment-split keywords, `'--'` / `'/*'` inside a body string, adjacent literals), `select ... into`, `with` / `explain` forms, `create schema` elements, every `search_path` / `set_config` route (`with`, `values`, `do ... perform`, `do ... set`, `do '... execute ...'`, `alter role`, `default`, missing first schema, `set local`, rollback), non-ASCII names. The 6 cases that exit 0 are correct passes: the table really is protected or really dropped. A function with its own `set search_path = ''` clause keeps a complete table PASS (no false FAIL on that common form). |
| check-rls on this repo | PASS | `node scripts/check-rls.mjs`: `PASS 1 table in exposed schemas (public, graphql_public), 4 files`, exit 0. |
| AC-F5: no network, no writes; output | PASS | Imports still only `existsSync`, `readFileSync`, `readdirSync`, `statSync` (`node:fs`) and `join` (`node:path`). The denylist test refuses `fetch`, `require`, child processes, `globalThis`, `getBuiltinModule`, `WebSocket`, `dlopen`, dynamic import and write calls. A run leaves its directory unchanged (test). Output names tables, files and reasons only, with control characters replaced. |
| AC-F4: README "What the checks can't catch" | PASS, note 4 | Each gate entry matches its script: secret scan and client-bundle scan (`verify.sh` l. 290-314, 438-520), destructive scan (exact pattern list, l. 177-179), SQL lint, the RLS self-check (fail-closed forms and residuals now match the code), `verify.sh`'s weaker static line (l. 276-287), gate-check (header residual R2), App check (`gate.yml` environment `merge-gate`), drift (`DRIFT_SCHEMAS: public`) and bootstrap-check. |
| No leak in exported files | PASS | The export run's deny, owner, host and hash lines (`scripts/template/checks.txt`) pass. New exported files (`check-rls.mjs`, its test, README, CHANGELOG, `plugin.json` 0.1.1) name no repo, owner or person. |
| Export of the head | PASS | node v24.11.0, gitleaks 8.30.1: `node scripts/export-template.mjs HEAD <scratch>`: tree `d10a227f296e3312cd9a59aae2050f7c2300de30`, `export: PASS`. |
| Secret scan | PASS | `gitleaks git --no-banner --redact --log-opts=origin/main..HEAD`: 6 commits, no leaks. |
| Tests (one file at a time, `db-lock.sh`) | PASS | `check-rls.test.ts` 71/71, `plugin.test.ts` 29/29, `export-template.test.ts` 249/249. |
| Other files in the PR | PASS | `.claude-plugin/plugin.json` version only; manifest `version 0.1.1` and 2 F lines; `ORCHESTRATOR.md` rewrap; `roles/db-architect.md` and `roles/db-builder.md` gain one "Done when" line each, with no `` !` `` in any role file; CHANGELOG `[0.1.1]`. |
| npm audit, Supabase advisors | not applicable | No dependency, migration or app code in the diff. |
| Live backstop for row 14 (context) | unchanged | `supabase/tests/00_bootstrap_test.sql` (CI `supabase test db`) fails if any `public` table lacks RLS, read from the catalog. |

Notes (not blocking; owner devops-cicd, as a follow-up or README limits):

1. Low. A quoted name hides a `search_path` change. `set "search_path" to private;` is valid Postgres, but the GUC name
   is a quoted identifier, so neither the lexed text nor a string marker mentions `search_path`. The same goes for
   `select "set_config"(concat('search', chr(95), 'path'), 'private', false);`. Followed by
   `drop table if exists notes;`, each exits 0 with an unprotected `public.notes`. One-line fix: run `PATH_RISK` on
   each quoted identifier's text as well (emit `\x05`).
2. Low. `alter system set search_path = ...` sets the default for new sessions but doesn't set `laterUnknown`
   (`^alter (role|user|database)` only). A `reset search_path` later in the same file brings the next file back to
   `public`. Fix: add `system` to that pattern.
3. Accepted residual, already in the README: SQL built at run time from pieces, e.g.
   `execute 'set ' || 'search' || '_path = private'` or `format(...)`. Views, functions, materialized views and foreign
   tables are not checked either.
4. Cosmetic. Template README line 175 is 194 characters; the rest of the file wraps at 120.

## Earlier rounds of this slice (PR 47)

- Round 3 at 87a7978: FAIL. Hidden `search_path` changes (`with` / `values` / DO `set_config`, DO `set`, DO
  `execute`) and lexer gaps (adjacent literals, `uescape`, `'--'` in a body string, non-ASCII dollar tags). All fixed
  at a688218.
- Round 2 at 214c4cd: FAIL. String-quoted and comment-split bodies, `search_path to default` and a missing first
  schema, non-ASCII names, `explain` / `with` forms. Fixed at 620ab4a / 87a7978.
- Round 1 at 64f7071: FAIL. Quoted identifiers were not delimited or case-preserved. The README overstated the RLS
  checks and drift scope. Fixed at 214c4cd.

Earlier gates of this task (slices 4ie-1, 4ie-2): see git history of this file.
