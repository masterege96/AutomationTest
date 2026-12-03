# Task 4f lessons

New lessons for this task go here as `## L4f.<n>. <title> (<status>)` (ORCHESTRATOR.md section 8).

## L4f.1. Follow-ups from the 4f gates, security af3ed2f and review b3ea103 (open)

- Review R2: a write that times out or hits a network error, followed by a successful re-read, is reported as definite
  before -> after values instead of "production state unknown" (`scripts/prod-auth.mjs` write path); the write could
  still land later. AC38 is met (exit 1), but threat model T7 implies the "unknown" handling. Owner: devops-cicd.
- Review R3: no tests for backspace and Ctrl+D at the hidden prompt, for dropping the rest of the token's input chunk,
  and for Ctrl+C after the change was sent. Owner: qa-test.
- Security finding 1: the AC33 guard does not refuse `NODE_DEBUG_NATIVE`. Owner: devops-cicd.
- Security finding 2: `unit` text from `auth.json` reaches the result block with only `|` escaped; refuse control
  characters in `validateAuthFile`. Owner: devops-cicd.
- Security findings 3-5: align `rules/AGENT_RULES.md` rules 12-13 and `rules/security-baseline.md` row 14 with the new
  rule 4; make `supabase/production/**` a protected path; add an `sbp_` token rule to `.gitleaks.toml`. Owner: the
  person (framework PR) and security.

## L4f.2. Production auth settings are code, checked live (fixed in 4f)

Closes: L24

- L24 (rate-limit units assumed, not checked): `scripts/prod-auth.mjs` and `supabase/production/auth.json` (PR #27)
  take each key's unit from the pinned CLI, refuse when production differs from `expected`, and show `current -> new`
  before a typed `yes`. Proven live by the first check run: all 16 keys at target
  (`tasks/decisions/2026-12-03-4f-prod-auth-first-check.md`).
- L24's first open question (may the person's read-only verification SELECTs be written into the rules?) is answered
  by rule 4 in `rules/database-and-deploy.md` (PR #27). Its second question moves to L4f.3.

## L4f.3. Does a docs-only task need its own post-deploy record? (open, the person)

- Carried from L24 (2026-11-25): tasks like 2d, 4ec, 4ed and 4fa change only documentation and have no deploy of
  their own. Today they are closed by the next record task or by their merge alone. Decide whether the framework
  requires a post-deploy record for them, and write the answer into ORCHESTRATOR.md.
