# Decision: the template repository `agent-team-framework` becomes public

- **Date:** 2026-12-04 (12:29 UTC)
- **Task:** 4i (`tasks/4i/TASK_BRIEF.md`, Q1 and D6; `specs/4i/threat-model.md` section 6, D6)
- **Who:** the person, on the decision card "How should agent-team-framework get branch protection on main?", answer
  "Make it public". The other options were GitHub Pro, or decide later.
- **Source:** the decision card in the project thread, relayed by the coordinator

## Decision

1. `masterege96/agent-team-framework` will be public, so its `main` gets branch protection and rulesets without a paid
   GitHub plan. This answers Q1 (public or private) and D6 (plan for the template repo) of the 4i brief; D1 (what a
   private template hides) becomes moot.
2. The person switches the repo to public at the 4id step, together with setting up the `main` ruleset and the tag
   ruleset (brief Q5, AC-G5). Agents push nothing to the template repo until those rulesets exist.
3. The template's README still tells customers that a **private** copy needs a paid GitHub plan for branch protection
   and environments (brief Q2).

Still open before any sale: the license (Q3), the distribution channel (D4) and how customers hear about security
fixes (D5).
