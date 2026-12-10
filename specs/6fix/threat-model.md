# Task 6fix: threat model changes (customer in charge)

Spec: `tasks/decisions/2026-12-10-6fix-customer-in-charge.md`. These rows replace the named rows of
`specs/6b/threat-model.md` and `specs/6d/threat-model.md` where they differ; everything else there still applies.

| Row | Was (6b / 6d) | Now (6fix) | Control | Test |
|-----|---------------|------------|---------|------|
| P1, B6 | onboarding with the operator's gh login, repo owned by the operator's account | any customer account or organization; onboarding reads only, through App tokens (list, read, scan), no gh | gate-app.mjs onboard | onboard-customer.test.ts (account, organization, no gh, P1 cases) |
| P3-P6, B7 | onboarding PUT protection, Actions settings, labels, tag ruleset | the customer sets them up from the printed checklist; REQUIRED: merge-gate pin (protection or ruleset), no PR-rule bypass list, no App bypass on any active branch ruleset, whatever its include list (`current_user_can_bypass` = never), force-push block without classic protection, both labels; nothing recorded until done | onboard checklist | onboard-customer.test.ts (fresh repo, ruleset pin, bypass, labels) |
| P7 | dry run sends only GETs, mints no token | dry run records nothing; it mints and revokes read-only tokens | onboard --dry-run | onboard-customer.test.ts P7 |
| L1 | a label counts only from the operator | from a person of the customer's (User, not Bot), never the operator unless they own the repo | approval.mjs, gate-check GATE_OPERATOR | approval-label.test.ts, workspace-mode.test.ts |
| Z2 (c) | dependency change needs the operator's risky-approved | the customer's risky-approved; a deleted, emptied or retyped file, a renamed .sql file, an added or changed symlink, submodule or .gitattributes file, a .sql file git converts on checkout, a .sql path in the repo that is not a regular file, or a .sql statement that deletes or rewrites data (DROP, TRUNCATE, DELETE FROM, MERGE, UPDATE ... SET incl. upserts, ALTER ... RENAME or TYPE, SET SCHEMA, DETACH PARTITION, CREATE RULE, COPY ... PROGRAM or to a server file, large-object and server-file writes (the awk header lists them); any file with a backslash or U& escape; read as Postgres reads strings and comments, the whole file at once, unclear files count) needs the customer's destructive-approved | gate-check ws_risky, scripts/lib/destructive-sql.awk | workspace-mode.test.ts (6fix answer 4, incl. the forms found in gate rounds 2-4) |
| R7 (new) | the runner never merges | automatic merge only when the customer chose it, only after merge-gate success, pinned to the checked head, own token revoked in finally, skipped when a ruleset lets the App bypass; a refusal leaves the PR open | gate-app.mjs report | gate-app-report.test.ts (auto-merge cases) |
| T9 (new) | the operator's git login clones the customer repo | a one-repo App read token through a credential helper, value only in git's environment, revoked right after | runner withReadToken | run-task.test.ts (6fix R2-3: clone with the helper and the token in env, read token minted, all revoked) |
| F1 (new) | no fix loop | reviewer findings go into the next build prompt between fixed markers, header-like lines quoted; the round's output passes every check again; rounds and spend bounded, also across reruns | runner fix rounds | run-task.test.ts (6fix rounds, spend cap, history) |

Residual (Low, accepted): the merge choice is typed by the operator until the apps exist; a label removed in the
seconds before an automatic merge does not stop it. The destructive check is a heuristic over .sql files: SQL built
from pieces at run time (`EXECUTE 'DR' || 'OP ...'`), data changes in JS or TS migrations, seed scripts or app code,
and a rename of a non-.sql file to a near copy (git's 50% rename detection) are not flagged; the security and code
review steps read the whole diff. Failing closed has a cost that was accepted: any .sql file with a backslash (a regex
CHECK with `\d`) or a column named type added by ALTER needs the label too.
