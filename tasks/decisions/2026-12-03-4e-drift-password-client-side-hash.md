# Decision: drift_reader's password was set as a client-side SCRAM hash (log_statement = ddl)

- **Date:** 2026-12-03 (08:57 UTC), recording steps done on 2026-11-27
- **Task:** 4e (security gate Q2 / G1; recorded by task 4ec)
- **Who:** the person. On 2026-11-27 13:47:04 UTC, in the project thread, they reported the result of
  `show log_statement;`: "it says log_statement ddl". On 2026-12-03 08:57:03 UTC they picked "Yes, record it" on the
  orchestrator's decision card "Approve recording how the drift_reader password was set?", whose option said: "I add
  a decision file saying log_statement was ddl and you approve the hash-on-your-PC route you used".
- **Source:** the project thread

## Decision

1. Production `log_statement` was `ddl` when the password was set (security gate Q2 item 1: the value only).
2. The password was not sent to the server in plain text. A Node script supplied by the orchestrator made the password
   and its SCRAM-SHA-256 verifier on the person's own computer, the same client-side hashing `psql \password` does
   (Q2 item 3). The person ran only `alter role drift_reader with password '<verifier>'` in the SQL editor, so the
   production log can hold the verifier but never the password. The person approves this route as equivalent to
   `psql \password`.
3. The person did not accept the password being logged in plain text, so Q2 item 3's second option is not used.
4. Any later password change uses `psql \password drift_reader` or a reviewed script in the repo (L4e.3), never a plain
   `alter role ... password` while `log_statement` is not `none`.
