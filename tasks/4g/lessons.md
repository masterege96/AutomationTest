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
