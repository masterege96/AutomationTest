# destructive-sql.awk (task 6fix, gate round 2): does a .sql file delete or rewrite data? Prints "yes" or "no".
# Used by gate-check.sh workspace mode (ws_risky) on each .sql file a customer PR adds or changes; "yes" means the PR
# needs the customer's destructive-approved label. It is a heuristic over the file's text, made to fail closed:
#   - the file is read as Postgres reads it: -- and nested /* */ comments become a space; '...' strings ('' inside),
#     E'...' strings (backslash escapes), "..." identifiers and $tag$...$tag$ dollar quotes are kept, and a comment
#     marker or ; inside them doesn't count. String and function-body text is still scanned (EXECUTE 'DROP ...').
#   - the whole file is one text (statements split across lines match), lower case, every run of white space one
#     space, then split into statements at ; outside strings;
#   - a file Postgres could read two ways (an odd run of backslashes before a quote in a plain '...' string) or that
#     ends inside a string, identifier or comment is "yes" without a scan.
# A statement is destructive when it has the word DROP or TRUNCATE; DELETE FROM; UPDATE and later SET (ON UPDATE SET
# NULL/DEFAULT of a foreign key doesn't count); ALTER and later RENAME; or ALTER [COLUMN] x [SET DATA] TYPE. GRANT,
# REVOKE and ALTER DEFAULT PRIVILEGES statements with no ' and no $ are skipped (a privilege named TRUNCATE).
# Not seen: SQL built from pieces at run time (EXECUTE 'DR' || 'OP ...'), SQL outside .sql files. The security and
# code review steps read the whole diff. POSIX awk (gawk, mawk), byte-wise: run with LC_ALL=C.
function word_start(ch) { return ch ~ /^[A-Za-z_]$/ || ch > "~" }
function word_cont(ch)  { return word_start(ch) || ch ~ /^[0-9$]$/ }
function tag_cont(ch)   { return word_start(ch) || ch ~ /^[0-9]$/ }
function semi(ch)       { return ch == ";" ? " " : ch }
function destructive(t,   B, E) {
  B = "(^|[^a-z0-9_$])"; E = "([^a-z0-9_$]|$)"
  if (index(t, "\047") == 0 && index(t, "$") == 0 && t ~ /^ ?(grant|revoke|alter default privileges)([^a-z0-9_$]|$)/) return 0
  if (t ~ (B "(drop|truncate)" E)) return 1
  if (t ~ (B "delete from" E)) return 1
  gsub(/(^|[^a-z0-9_$])on update set (null|default)([^a-z0-9_$]|$)/, " fk ", t)
  if (t ~ (B "update" E ".*" B "set" E)) return 1
  if (t ~ (B "alter" E ".*" B "rename" E)) return 1
  if (t ~ (B "alter (column )?(\"[^\"]*\"|[^ ]+) (set data )?type" E)) return 1
  return 0
}
{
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
      if (c == "\"") q = ""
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
    if (c == "\047" || c == "\"") { q = c; inword = 0; out = out c; i++; continue }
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
  if (unsure || q != "" || depth > 0) { print "yes"; exit }
  text = tolower(text)
  gsub(/[[:space:]]+/, " ", text)
  ns = split(text, st, ";")
  for (s = 1; s <= ns; s++) if (destructive(st[s])) { print "yes"; exit }
  print "no"
}
