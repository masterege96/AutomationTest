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
