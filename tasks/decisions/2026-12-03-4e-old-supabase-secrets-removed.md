# Decision: the old repository-level SUPABASE_* secrets are deleted and the access token revoked

- **Date:** 2026-12-03 (10:00 UTC)
- **Task:** 4e (brief "After merge" step 6; recorded by task 4ed)
- **Who:** the person. They deleted the three repository secrets in GitHub, then revoked the Supabase access token
  that the old drift check used and wrote in the project thread (10:00:22 UTC): "deleted". The orchestrator had asked
  them to do both after all three 4e live checks were green (AC31-AC33, `specs/4e/post-deploy.md`).
- **Source:** the project thread; the GitHub secret names (never values) were read back with `gh` on the person's
  signed-in PC at about 09:59 UTC, after the person had deleted the secrets (their "deleted" at 10:00:22 UTC answered the
  token step that followed): no repository-level `SUPABASE_*` secret is left, and the only drift secret is the
  `production`-environment secret `SUPABASE_DRIFT_DB_URL`.

Closes decision: 2026-11-25-4d-supabase-secrets-accepted-until-step4.md

## Decision

1. `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_ID` no longer exist as repository secrets,
   and the access token behind `SUPABASE_ACCESS_TOKEN` is revoked in the person's Supabase account (the person's
   report; agents can't see the token list). Nothing in the
   repo reads them (drift.yml uses `SUPABASE_DRIFT_DB_URL` since 4e).
2. The `production` environment has a deployment-branch policy with `main` as its only rule (the person's check,
   2026-11-27, `specs/4e/post-deploy.md` step 3).
3. The accepted risk of `2026-11-25-4d-supabase-secrets-accepted-until-step4.md` (S19) is closed. From now on
   `scripts/bootstrap-check.sh` reports a repository-level `SUPABASE_*` secret or a non-main policy as FAIL, not RISK.
