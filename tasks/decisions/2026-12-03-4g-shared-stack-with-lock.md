# Decision: local test jobs share one Supabase stack behind a lock (not one stack per worktree)

- **Date:** 2026-12-03 (13:22 UTC)
- **Task:** 4g (Q1)
- **Who:** the person. They picked "One shared stack with a lock" on the orchestrator's decision card "Pick how test
  jobs share the local database" (13:22:10 UTC). The other option was "One stack per worktree".
- **Source:** the project thread

## Decision

1. One local Supabase stack per computer stays. `scripts/db-lock.sh` and `scripts/verify.sh` let only one test job use
   it at a time; a second job waits up to `DB_LOCK_WAIT_SECONDS`, then stops with "database busy".
2. One stack per worktree (about 2 GB RAM per stack, per-worktree ports and `site_url`) is not built now. It can be
   revisited if step 6 runs many builders on one machine and step 7's time measurements show the waiting matters.
