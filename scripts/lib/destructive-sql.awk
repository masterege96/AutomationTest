# destructive-sql.awk (task 6fix, gate round 2): does a .sql file delete or rewrite data? Prints "yes" or "no".
# Used by gate-check.sh workspace mode (ws_risky) on each .sql file a customer PR adds or changes; "yes" means the PR
# needs the customer's destructive-approved label. It is a heuristic over the file's text, made to fail closed:
#   - the file is read as Postgres reads it: -- and nested /* */ comments become a space; '...' strings ('' inside),
#     E'...' strings (backslash escapes), "..." identifiers and $tag$...$tag$ dollar quotes are kept, and a comment
#     marker or ; inside them doesn't count. String and function-body text is still scanned (EXECUTE 'DROP ...').
#   - the whole file is one text (statements split across lines match), lower case, every run of white space one
#     space, then split into statements at ; outside strings;
#   - a file Postgres could read two ways (an odd run of backslashes before a quote in a plain '...' string) or that
#     ends inside a string, identifier or comment is "yes" without a scan (kept as a second line of defence: any
#     backslash makes the file "yes" anyway, below).
# A statement is destructive when it has: DROP or TRUNCATE; DELETE FROM; MERGE INTO; UPDATE and later SET (INSERT ...
# ON CONFLICT DO UPDATE SET too; a foreign key's ON UPDATE/ON DELETE action in a plain CREATE or ALTER TABLE doesn't
# count); ALTER and later RENAME; ALTER and later TYPE (not the name of an ALTER TYPE statement); SET SCHEMA; DETACH
# PARTITION; CREATE RULE; COPY ... TO or FROM PROGRAM; COPY ... TO a server file; LO_UNLINK, LO_TRUNCATE, LO_PUT,
# LOWRITE, LO_EXPORT; PG_FILE_WRITE/UNLINK/RENAME; PG_DROP_REPLICATION_SLOT. A "..." identifier counts as a word of
# its own ("c"type). GRANT, REVOKE and ALTER DEFAULT PRIVILEGES statements with no ' and no $ are skipped (a privilege
# named TRUNCATE). A file with a backslash, or a U& string or name, anywhere is "yes" without a scan: escapes can
# spell any word in a string that DO, a function body or EXECUTE runs, or in a name. This fails closed on some
# ordinary migrations (a regex CHECK with \d, a column named type added by ALTER): the customer adds the label.
# Not seen: SQL built from pieces at run time (EXECUTE 'DR' || 'OP ...'), SQL outside .sql files. The security and
# code review steps read the whole diff. POSIX awk (gawk, mawk), byte-wise: run with LC_ALL=C.
function word_start(ch) { return ch ~ /^[A-Za-z_]$/ || ch > "~" }
function word_cont(ch)  { return word_start(ch) || ch ~ /^[0-9$]$/ }
function tag_cont(ch)   { return word_start(ch) || ch ~ /^[0-9]$/ }
function semi(ch)       { return ch == ";" ? " " : ch }
function destructive(t,   B, E, S, u) {
  B = "(^|[^a-z0-9_$])"; E = "([^a-z0-9_$]|$)"; S = "[^a-z0-9_$](.*[^a-z0-9_$])?"
  if (index(t, "\047") == 0 && index(t, "$") == 0 && t ~ /^ ?(grant|revoke|alter default privileges)([^a-z0-9_$]|$)/) return 0
  if (t ~ (B "(drop|truncate|lo_unlink|lo_truncate|lo_truncate64|lo_put|lowrite|lo_export|pg_file_write|pg_file_unlink|pg_file_rename|pg_drop_replication_slot)" E)) return 1
  if (t ~ (B "(set schema|detach partition|create( or replace)? rule|(to|from) program)" E)) return 1
  # COPY ... TO anything but STDOUT writes a server file, whatever quote the name has
  if (t ~ (B "copy" S "to" E)) { u = t; gsub(/(^|[^a-z0-9_$])to stdout([^a-z0-9_$]|$)/, " ", u); if (u ~ (B "copy" S "to" E)) return 1 }
  if (t ~ (B "delete from" E)) return 1
  if (t ~ (B "merge into" E)) return 1
  # a foreign key's ON UPDATE / ON DELETE action is not a data change, but only in a plain CREATE TABLE or ALTER TABLE
  # statement with no string or dollar quote (a function body could hide "... on" + "update cascade set ...")
  if (t ~ /^ ?(create|alter) table / && index(t, "\047") == 0 && index(t, "$") == 0)
    while (gsub(/(^|[^a-z0-9_$])on (update|delete) (cascade|restrict|no action|set null|set default)([^a-z0-9_$]|$)/, " fk ", t)) ;
  if (t ~ (B "update" S "set" E)) return 1
  if (t ~ (B "alter" S "rename" E)) return 1
  # a type change: ALTER [COLUMN|ATTRIBUTE] ... TYPE, whatever the name looks like (U&"...", "a""b", UESCAPE); an
  # ALTER TYPE statement's own name doesn't count
  sub(/^ ?alter type /, " ", t)
  if (t ~ (B "alter" S "type" E)) return 1
  return 0
}
{
  # any backslash, or a U&'...' / U&"..." string or name, anywhere in the file: escapes can spell a word that DO, a
  # function body or EXECUTE then runs, or a function's name
  if (index($0, "\\") || tolower($0) ~ /u&["\047]/) esc = 1
  line = $0; n = length(line); i = 1; inword = 0; out = ""
  while (i <= n) {
    c = substr(line, i, 1); nx = substr(line, i + 1, 1)
    if (depth > 0) {
      if (c == "/" && nx == "*") { depth++; i += 2; continue }
      if (c == "*" && nx == "/") { depth--; out = out (depth == 0 ? " " : ""); i += 2; continue }
      i++; continue
    }
    if (q == "$") {
      if (substr(line, i, length(tag)) == tag) { out = out tag; i += length(tag); q = ""; continue }
      out = out semi(c); i++; continue
    }
    if (q == "e") {
      if (c == "\\") { out = out c semi(nx); i += 2; continue }
      if (c == "\047" && nx == "\047") { out = out c nx; i += 2; continue }
      if (c == "\047") { q = ""; cont = 1 }
      out = out semi(c); i++; continue
    }
    if (q == "\047") {
      if (c == "\\") {
        j = i; while (substr(line, j, 1) == "\\") j++
        if ((j - i) % 2 == 1 && substr(line, j, 1) == "\047") unsure = 1
        out = out substr(line, i, j - i); i = j; continue
      }
      if (c == "\047") q = ""
      out = out semi(c); i++; continue
    }
    if (q == "\"") {
      if (c == "\"" && nx == "\"") { out = out c nx; i += 2; continue }   # "" inside a name
      if (c == "\"") { q = ""; out = out c " "; i++; continue }
      out = out semi(c); i++; continue
    }
    if (c == "-" && nx == "-") {          # line comment: ends at the newline (or a CR, as in Postgres)
      k = index(substr(line, i), "\r")
      out = out " "
      if (k == 0) break
      i += k - 1; continue
    }
    if (cont) {
      if (c == "\r") cont = 2
      if (c == "\047" && cont == 2) { q = "e"; cont = 0; out = out c; i++; continue }
      if (!(c == " " || c == "\t" || c == "\f" || c == "\r" || (c == "\v" && cont == 2))) cont = 0
    }
    if (c == "/" && nx == "*") { depth = 1; cont = 0; inword = 0; i += 2; continue }
    if (c == "\"") { q = c; inword = 0; out = out " " c; i++; continue }
    if (c == "\047") { q = c; inword = 0; out = out c; i++; continue }
    if (!inword && (c == "e" || c == "E") && nx == "\047") { q = "e"; out = out c nx; i += 2; continue }
    if (c == "$" && !inword) {
      j = i + 1
      if (word_start(substr(line, j, 1))) { j++; while (tag_cont(substr(line, j, 1))) j++ }
      if (substr(line, j, 1) == "$") { tag = substr(line, i, j - i + 1); q = "$"; out = out tag; i = j + 1; continue }
      out = out c; i++; continue           # a parameter such as $1, not a quote
    }
    inword = (inword ? word_cont(c) : word_start(c))
    out = out c; i++
  }
  if (cont == 1) cont = 2
  text = text out " "
}
END {
  if (unsure || esc || q != "" || depth > 0) { print "yes"; exit }
  text = tolower(text)
  gsub(/[[:space:]]+/, " ", text)
  ns = split(text, st, ";")
  for (s = 1; s <= ns; s++) if (destructive(st[s])) { print "yes"; exit }
  print "no"
}
