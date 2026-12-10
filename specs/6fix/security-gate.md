Result: PASS

# Task 6fix: security gate

Spec: tasks/decisions/2026-12-10-6fix-customer-in-charge.md (the owner's decision; roles/security.md rule 4a) and
specs/6fix/threat-model.md. Seven rounds, each by a fresh reviewer on `git diff origin/main..HEAD`.

## Rounds

- Round 1 (8653c9d): FAIL. The App bypass check couldn't read bypass lists; force push not required; findings in the
  build prompt not fenced; limits counted per run only; no threat model. Fixed in a684b55.
- Round 2 (a684b55): FAIL. The destructive-SQL check was line by line and stripped `--` naively (DELETE and FROM on two
  lines, `'--'` in a string, `/**/`, a .sql symlink); a ruleset naming the default branch by a pattern escaped the
  bypass check. Fixed in 9975c79 (Postgres-aware lexer scripts/lib/destructive-sql.awk, whole-file scan; every active
  branch ruleset counts).
- Round 3 (9975c79): FAIL. Upserts, MERGE, a quoted name touching TYPE. Fixed in 1bd5041.
- Round 4 (1bd5041): FAIL. The foreign-key filter could hide an UPDATE in a function body; `"a""b"` and `U&"c"` names;
  a retargeted non-.sql symlink. Fixed in 32c2f4b.
- Round 5 (32c2f4b): FAIL. Escaped strings run by DO or a function body. Fixed in 2a25547: any backslash or U& escape in
  a .sql file needs the label.
- Round 6 (2a25547): FAIL. `.gitattributes` (working-tree-encoding=UTF-7) made the checkout differ from the scanned
  blob. Fixed in 55daa17: a changed .gitattributes file needs the label, and changed .sql files are checked with
  `git check-attr --source=<head>`.
- Round 7 (55daa17): PASS. Lows: check-attr should ignore case (done in b72fb11); the PASS line text (done).

After round 7, b72fb11 and c1687c8 only add cases that need the label (COPY ... PROGRAM, COPY ... TO anything but
STDOUT, case-insensitive attributes). Each is stricter, has a test in workspace-mode.test.ts, and was checked by the
code review.

## Rule 4a

Approval labels on a customer repo count only from the customer (a User, never a bot, never the operator unless the
operator owns the repo). The customer or, if they chose it, the App merges; the App merges only after merge-gate
success and only when no branch ruleset lets it bypass. Onboarding reads only. Nothing of the framework goes into a
customer repo.

## Accepted residuals (Low)

- The merge choice is typed by the operator until the apps exist (6g).
- A label removed in the seconds before an automatic merge does not stop it.
- The destructive check is a heuristic over .sql files: SQL built from pieces at run time, SQL outside .sql files,
  later effects of triggers or functions, and a rename of a non-.sql file to a near copy are not flagged. The security
  and code review steps read the whole diff.
