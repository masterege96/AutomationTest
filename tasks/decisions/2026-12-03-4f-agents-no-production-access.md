# Decision: agents get no production access, read-only included

- **Date:** 2026-12-03 (11:03 UTC)
- **Task:** 4f (`tasks/4f/TASK_BRIEF.md`, AC27)
- **Who:** the person, on the decision card, option "Yes: agents get no production access", whose card text said:
  "rule 4 changes to: agents never access production, read-only included; only CI with its own narrow role (like
  drift_reader) and you do."
- **Source:** the decision card in the project thread, relayed by the coordinator; security's recommendation in
  `specs/4f/threat-model.md` section 4

## Decision

`rules/database-and-deploy.md` rule 4: the sentence "Agents get read-only database access to production" is replaced,
in 4f's AC27 edit, with: agents never access production, read-only included (no database connection, no Management API
token, no dashboard, no production tools); only CI jobs with their own narrow credential (like the drift check's
read-only `drift_reader` role) and the person do. The person (never an agent) runs read-only verification `SELECT`s
and `scripts/prod-auth.mjs` check mode.

Still to align in a later framework PR (security, threat model section 4): `rules/AGENT_RULES.md` 13 ("Database tools
you're given for production are read-only") and `rules/security-baseline.md` row 14.
