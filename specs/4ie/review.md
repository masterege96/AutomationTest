Result: APPROVE

## Round 3 (PR 47, head a688218, slice 4ie-3)

Reviewer: code-reviewer, 2026-12-07. Reviewed `git diff 214c4cd a688218` (620ab4a, 87a7978, a688218; 4 files:
`scripts/check-rls.mjs`, its test, the template README, the brief) in a detached scratch worktree, against Round 2
below and the brief's Handoff entries "Security round 2 at 214c4cd" and "Review round 2 at 214c4cd".

What I ran:

- One file at a time through `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`: `check-rls` 71
  passed, `plugin` 29, `template-workflow` 33, `export-template` 249. `tsc --noEmit`: no error from the changed files.
- `node scripts/check-rls.mjs` on this repo: `PASS 1 table`, exit 0. Export of a688218: PASS, tree d10a227f...; in
  the `git init`-ed export through its own `db-lock.sh`: `check-rls` 71 passed, `plugin` 27 passed, 2 skipped;
  check-rls PASS 0 tables. No source repo or owner name in the exported check-rls files, README or CHANGELOG.
- My round-2 probe migrations plus new ones (search_path reset/carry/role, string and dollar bodies, UESCAPE,
  WITH/SELECT INTO, TOML spellings) against the final script: every round-2 case now exits 1 or 2.
- CI on a688218: `verify`, `template-export`, `db-check`, `secrets` green; `merge-gate` / `gate-run` red only until
  the label and gate files are in. Changed paths unchanged since round 1, all inside the brief's Allowed paths.

| # | Severity | Status | How |
|---|----------|--------|-----|
| 10 | blocker | resolved | `default`/`reset all`/`discard all` -> public; `set local`, non-public at commit: unknown |
| 11 | should-fix | resolved | every string and dollar body (decoded, with and without comments, joined) is tested |
| 12 | nit | resolved | quoted `"schemas"` key and `["api"]` header read; a dotted key stops with exit 2 |

New findings (all nits, non-blocking):

13. **nit**, `templates/template-repo/README.md:175`, owner: devops-cicd. The RLS entry has a 194-character line
    ("A statement's strings are also checked joined together ..."); rewrap at 120 like the rest of the section.
14. **nit**, `scripts/check-rls.mjs:110, 132, 136`, owner: devops-cicd. The character ranges now end in a literal,
    invisible U+FFFF instead of the `￿` escape that `:151` still uses. It works, but write the escape so the
    range is readable and greppable.
15. **nit**, `scripts/check-rls.mjs:42-46`, owner: devops-cicd. One TOML spelling is still read as "no setting": an
    inline table, `api = { schemas = ["public", "api"] }`, falls back to the defaults without a word. Refuse it like
    the dotted key, or name it in the comment at `:40-41`.
16. **nit**, `scripts/check-rls.mjs:193-197`, owner: devops-cicd. Two `search_path` corners can still put a name in
    the wrong schema, both contrived and both needing `public` to be unexposed to pass a table wrongly: a session
    `set search_path to api` followed by `begin; set search_path to public; rollback;` (the check keeps `public`,
    Postgres goes back to `api`), and `alter schema a rename to b` (not followed, so `a` stays "known to exist").
    Tracking the value at `begin` and dropping a renamed schema from `created` would close them; a README line would
    also do.

The deliberate false FAILs (any string or body that mentions `row level security`, `search_path` or `set_config`,
temp tables created in function bodies) are named in the README entry and the script header; accepted as the price
of failing closed.

## Round 2 (PR 47, head 214c4cd, slice 4ie-3)

Reviewer: code-reviewer, 2026-12-07. Reviewed `git diff 64f7071 214c4cd` (66e55e8, 214c4cd; 5 files) in a detached
scratch worktree, against Round 1 below and the brief's Handoff "Gates round 1 at 64f7071".

What I ran:

- One file at a time through `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`: `check-rls` 37
  passed, `plugin` 29, `template-workflow` 33, `export-template` 249. `tsc --noEmit`: the check-rls test error is gone.
- `node scripts/check-rls.mjs` on this repo: `PASS 1 table`, exit 0. Export of 214c4cd: PASS; in the `git init`-ed
  export through its own `db-lock.sh`: `check-rls` 37 passed, `plugin` 27 passed, 2 skipped; check-rls PASS 0 tables.
  No source repo or owner name in the exported check-rls files or README.
- Ad hoc migrations and `config.toml` variants against the rewritten lexer and statement loop (findings 10-12).
- CI on 214c4cd: `template-export`, `db-check`, `secrets` green; `verify` cancelled (superseded by the push of
  620ab4a); `merge-gate` / `gate-run` red until the label and gate files are in.

| # | Severity | Status | How |
|---|----------|--------|-----|
| 1 | blocker | resolved | test env cast fixed (66e55e8, `NODE_ENV: "test"`); `template-export` green on 214c4cd |
| 2 | blocker | resolved | `[api]` header spaces/comment, single quotes, multi-line arrays; unreadable -> exit 2 |
| 3 | should-fix | resolved | README describes `verify.sh`'s static RLS line separately and as weaker |
| 4 | should-fix | resolved | keywords need a trailing space; `types` / `schema_v` test |
| 5 | should-fix | resolved | README names the exact destructive words and what passes |
| 6 | nit | resolved | spoof entry names the head-only residual and the App pin |
| 7 | nit | resolved | `globalThis`, `getBuiltinModule`, `WebSocket`, `dlopen` refused; Handoff notes it |
| 8 | nit | resolved | `search_path` and `create schema ... create table` followed or failed closed; README lists them |
| 9 | nit | resolved | `ORCHESTRATOR.md:104-106` reflowed |

New findings (on 214c4cd):

10. **blocker**, `scripts/check-rls.mjs:148-151`, owner: devops-cicd (tests: qa-test). The new `search_path` follower
    fails open, which the round-1 code (always `public`) did not. `set search_path to private; ...; set search_path
    to default; create table b (id int);` takes `default` as a schema name, so `public.b` (no RLS, no policy, no
    grant) is never checked: `PASS 0 tables`, exit 0. Same with `reset all` (not matched, `private` stays) and with
    `begin; set local search_path to private; commit; create table b ...` (`set local` ends at commit, the check
    keeps it). This breaks AC-F3. Treat `default`, `reset all` and `discard all` as a reset to `public`, and make
    `set local` leave the schema unknown (fail closed) rather than set it; one test per form.
11. **should-fix**, `scripts/check-rls.mjs:62, 79-87` and README `:169-171`, owner: devops-cicd. Only `$$` bodies are
    tested against `BODY_RISK`. `do 'begin alter table public.n disable row level security; end';` (a DO body in a
    plain string, valid Postgres) leaves a complete table PASSing with RLS turned off, and `create function ... as
    'create table public.z (id int)'` plus `select f();` creates an unchecked table. The README says a DO block or
    function body that does this fails. Test string literals of `do` / `create function|procedure` statements too,
    or say in the README that only dollar-quoted bodies are read.
12. **nit**, `scripts/check-rls.mjs:40-41`, owner: devops-cicd. Two valid TOML spellings still fall back to the
    defaults without a word: a quoted key (`"schemas" = [...]` under `[api]`) and a dotted key outside the section
    (`api.schemas = [...]`). An `api` table is then not checked. Rare; refuse them (exit 2) or name them in the
    comment at `:38-39`, which says it "never falls back silently". Non-blocking.

Note on the newer head: the branch has moved on to 620ab4a ("check-rls reads string bodies and fails closed on more
forms"), which I did not review. Re-running findings 10-12's probe migrations against its `check-rls.mjs`: 10 (all
three forms) and 11 (both forms) now exit 1; 12 still passes silently. The next round should review
`git diff 214c4cd 620ab4a` (or later) and confirm with tests.

## Round 1 (PR 47, head 64f7071, slice 4ie-3)

Reviewer: code-reviewer, 2026-12-07. Reviewed `git diff origin/main 64f7071` (base 56de6b0; one commit, 10 files)
against `tasks/4ie/TASK_BRIEF.md` AC-F3, AC-F4, AC-F5 (self-check part) and its 4ie-3 Handoff, and
`tasks/4i/TASK_BRIEF.md` section F. Ran `check-rls` 18, `plugin` 29, `export-template` 249, `template-workflow` 33,
`task-scripts` 35 (all green, one file at a time through `db-lock.sh`); export PASS and its own tests green; CI
`template-export` FAIL (finding 1). Result: CHANGES_REQUESTED.

1. **blocker**, `tests/integration/check-rls.test.ts:28`, owner: qa-test. `env: { PATH }` is not a `ProcessEnv`
   (TS2769): typecheck, build, e2e and the client-bundle scan fail in CI `template-export`.
2. **blocker**, `scripts/check-rls.mjs:36-38`, owner: devops-cicd. `config.toml` reader failed open on valid TOML:
   single-quoted `schemas` gave an empty list and `PASS 0 tables ... ()`; `[api] # comment` and `[ api ]` fell back to
   the defaults.
3. **should-fix**, README:165-168, owner: devops-cicd. "They prove RLS, a policy and a grant exist" was true of
   `check-rls.mjs` only, not of `verify.sh`'s static RLS line.
4. **should-fix**, `scripts/check-rls.mjs:133`, owner: devops-cicd. Non-table keywords had no word boundary (`types`,
   `schema_v` lost their grant).
5. **should-fix**, README:160-162, owner: devops-cicd. Destructive scan entry overstated the matched words.
6. **nit**, README:169-172, owner: devops-cicd. Spoof entry named a gate-file limit, not a spoof-rule limit.
7. **nit**, `tests/integration/check-rls.test.ts:148`, owner: qa-test. `globalThis.fetch(` / `process.dlopen(` passed
   the static scan; static-instead-of-stub departure not recorded.
8. **nit**, `scripts/check-rls.mjs:97`, README, owner: devops-cicd. `search_path` ignored and `create schema ... create
   table` not followed; unlisted limits.
9. **nit**, `ORCHESTRATOR.md:104-105`, owner: devops-cicd. Orphan line after the 4ie-2 nit 10 fix.

Earlier reviews of this task (slices 4ie-1, 4ie-2): see git history of this file.
