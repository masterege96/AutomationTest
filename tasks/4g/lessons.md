# Lessons from task 4g

New lessons for this task go here as `## L4g.<n>. <title> (<status>)` (ORCHESTRATOR.md section 8).

## L4g.1. A static "no such text in the file" AC collided with a docs AC for the same file (open)

- **Seen:** 2026-12-03, devops-cicd, build. AC24 asks `db-lock.sh`'s header to list "a plain `npx supabase db reset` /
  `start` / `stop` typed outside the script" as something the lock can't catch; AC39's static test says `db-lock.sh`
  contains no `db reset` at all. Taken literally, the two can't both pass (the same holds for flags such as
  `--no-backup` mentioned in comments).
- **Done here:** the header says "a raw supabase CLI call typed outside this script (`npx supabase` with start, stop
  or a database reset)", so the file never contains the forbidden text.
- **Fix (product-spec / security):** when an AC forbids text in a file, say whether comments count, and check the
  other ACs on that file for wording that would have to name it. Suggested line for `roles/product-spec.md` and
  `roles/security.md` checklists: "A static grep AC names the exact pattern and whether comments are included; no
  other AC on that file asks for that text."

## L4g.2. Follow-ups from the 4g gates, security 5897ab2 and review dee40bf (open, devops-cicd)

- Security F1 (Low): SIGKILL of `db-lock.sh` alone leaves its command running; the next job removes the lock as stale.
  Fix: record the command's PID too and treat the lock as live while either PID runs.
- Security F2 (Low): masking misses URL passwords with `/ ? #`, scheme-less `user:pw@host`, short-flag values
  (`-p secret`) and a bearer token as a separate word.
- Security R2-1 (Info): two releases in a row while a job waits make it exit 1 instead of retrying (fails closed).
- Security R2-2 (Info, orchestrator): AC38's Git Bash junction/symlink case was not recorded in AC26; check it on the
  next Git Bash run.
- Review N4: a run already holding the lock can pass `--log-dir /tmp` as root. N5: verify.sh's `|| pwd` fallback is
  dead now that it needs a git repo. N6 (orchestrator, framework PR): `PROJECT_CONTEXT.md` still lists plain
  `npm test` / `npm run test:e2e`, which the guards now refuse.
