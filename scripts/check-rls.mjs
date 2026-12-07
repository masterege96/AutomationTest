#!/usr/bin/env node
// check-rls.mjs: db-architect's and db-builder's RLS self-check (task 4ie, AC-F3). Static: reads migration files only.
//   node scripts/check-rls.mjs                      checks supabase/migrations/*.sql (file-name order)
//   node scripts/check-rls.mjs <file|dir> ...       checks those files (a dir: its *.sql), in the order given
//   --schemas <a,b>                                 exposed schemas; default: [api] schemas in supabase/config.toml,
//                                                   else public,graphql_public
// For every table that exists in an exposed schema after the last migration, it needs: row level security enabled
// (and not disabled again later), at least one policy, and at least one explicit GRANT or REVOKE naming the table (or
// "all tables in schema" while the table existed). Renames, SET SCHEMA, DROP TABLE and DROP POLICY are followed.
// Comments and string literals are ignored; identifiers are folded as Postgres folds them ("Notes" is not notes).
// It fails closed on what it can't follow: a string, DO block or function body whose text creates, alters or drops a
// table or changes RLS (comments and escapes in it removed first), CREATE SCHEMA with schema elements, EXPLAIN, WITH or
// other SELECT forms that create a table, a U&"..." name or UESCAPE, and an unqualified name while search_path points
// somewhere it can't tell: a schema not known to exist, or after search_path or set_config appears anywhere but a plain
// SET/RESET or a function's own SET clause (changes carry into the next file unless reset).
// No network, no child process, no file written: it only reads the files and config.toml.
// Exit: 0 PASS, 1 a table fails or a file can't be parsed, 2 usage or unreadable input. Output names tables, never
// file contents. What it can't catch: README "What the checks can't catch".
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const out = (s) => console.log(`check-rls: ${String(s).replace(/[\x00-\x1f\x7f]/g, "?")}`);
const usage = (why) => { out(why); out("usage: node scripts/check-rls.mjs [--schemas a,b] [<file|dir> ...]"); process.exit(2); };

// ---- arguments ----
const args = process.argv.slice(2);
let schemas = null;
const inputs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--schemas") {
    const v = args[++i];
    if (!v || !/^[a-z_][a-z0-9_]*(,[a-z_][a-z0-9_]*)*$/.test(v)) usage("--schemas needs a comma-separated list of names");
    schemas = v.split(",");
  } else if (args[i].startsWith("-")) usage(`unknown option: ${args[i]}`);
  else inputs.push(args[i]);
}
if (!schemas) {
  schemas = ["public", "graphql_public"];
  const cfg = "supabase/config.toml";
  if (existsSync(cfg)) {
    // [api] table header (spaces and a comment allowed), up to the next table header. A schemas key there must be
    // read in full (one or more lines, "..." or '...' items), or the check stops: it never falls back silently.
    const toml = readFileSync(cfg, "utf8");
    const api = /^[ \t]*\[[ \t]*(["']?)api\1[ \t]*\][ \t]*(?:#.*)?$([\s\S]*?)(?=^[ \t]*\[|(?![\s\S]))/m.exec(toml)?.[2];
    const key = api === undefined ? null : /^[ \t]*(["']?)schemas\1[ \t]*=([\s\S]*)/m.exec(api)?.slice(1);
    // A dotted key (api.schemas = ..., "api"."schemas" = ...) is valid TOML this reader doesn't follow: stop.
    if (/^[ \t]*["']?api["']?[ \t]*\.[ \t]*["']?schemas["']?[ \t]*=/m.test(toml)) usage(`can't read [api] schemas in ${cfg}; pass --schemas`);
    if (key) {
      const arr = /^[ \t]*\[((?:[ \t\r\n]|#[^\n]*|"[a-z_][a-z0-9_]*"|'[a-z_][a-z0-9_]*'|,)*)\]/i.exec(key[1]);
      const names = arr ? [...arr[1].replace(/#[^\n]*/g, "").matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => (m[1] ?? m[2]).toLowerCase()) : [];
      if (!names.length) usage(`can't read [api] schemas in ${cfg}; pass --schemas`);
      schemas = names;
    }
  }
}
const files = [];
for (const p of inputs.length ? inputs : ["supabase/migrations"]) {
  let st;
  try { st = statSync(p); } catch { usage(`not found: ${p}`); }
  if (st.isDirectory()) files.push(...readdirSync(p).filter((f) => f.endsWith(".sql")).sort().map((f) => join(p, f)));
  else files.push(p);
}

// ---- lexer ----
// Comments become a space; strings and dollar-quoted bodies become '' (one whose text creates, alters or drops a table
// or touches row level security also leaves the marker \x03: the check can't follow it and fails). A "quoted" identifier
// becomes a \x02<n>\x02 token with spaces around it and keeps its exact text; only ASCII letters are lower-cased, as
// Postgres does for UTF-8.
const BODY_RISK = /\b(create|alter|drop)\s+(?:(?:global|local)\s+)?(?:temp\w*\s+|unlogged\s+|foreign\s+)?table\b|\brow\s+level\s+security\b/i;
// The text a string or body would run, decoded: E'' and U&'' escapes. It is tested both as written and with comments
// removed (innermost first), quotes and dollar tags dropped, so "create/**/table" or E'cre\x61te table' reads as
// "create table" and a '--' inside a string can't hide what follows. A statement's strings are also tested joined
// together, so adjacent literals ('create ta' newline 'ble') or 'cre' || 'ate table' are seen too.
const PATH_RISK = /search_path|set_config/i;
function decode(body, esc, uni) {
  let t = body;
  if (esc) t = t.replace(/\\(x[0-9a-f]{1,2}|[0-7]{1,3}|u[0-9a-f]{4}|U[0-9a-f]{8}|.)/gi, (_, e) =>
    /^x/i.test(e) ? String.fromCodePoint(parseInt(e.slice(1), 16)) : /^[0-7]/.test(e) ? String.fromCodePoint(parseInt(e, 8))
      : /^u/i.test(e) && e.length > 1 ? String.fromCodePoint(parseInt(e.slice(1), 16)) : e);
  if (uni) t = t.replace(/\\(\+[0-9a-f]{6}|[0-9a-f]{4})/gi, (_, e) => String.fromCodePoint(parseInt(e.replace("+", ""), 16)));
  return t;
}
function risky(t) {
  const plain = (x) => x.replace(/["']+/g, " ").replace(/\$[^$\s]*\$/g, " ");
  let u = t.replace(/--[^\n]*/g, " ");
  for (let prev; prev !== u;) { prev = u; u = u.replace(/\/\*(?:(?!\/\*|\*\/)[\s\S])*\*\//g, " "); }
  return BODY_RISK.test(plain(t)) || BODY_RISK.test(plain(u));
}
// Markers left in the output: \x03 a string or body creates, alters or drops a table or touches RLS; \x04 a name or
// string the check can't decode (U&"...", UESCAPE); \x05 a string or body mentions search_path or set_config.
function lex(text, quoted) {
  let o = "", i = 0, depth = 0, strs = "";
  const n = text.length;
  const lit = (t) => { strs += t; o += risky(t) ? " '' \x03 " : " '' "; if (PATH_RISK.test(t)) o += " \x05 "; };
  const endStmt = () => { if (risky(strs)) o += " \x03 "; if (PATH_RISK.test(strs)) o += " \x05 "; strs = ""; };
  while (i < n) {
    const c = text[i], nx = text[i + 1];
    if (c === "-" && nx === "-") { while (i < n && text[i] !== "\n") i++; o += " "; continue; }
    if (c === "/" && nx === "*") {
      depth = 1; i += 2;
      while (i < n && depth) {
        if (text[i] === "/" && text[i + 1] === "*") { depth++; i += 2; }
        else if (text[i] === "*" && text[i + 1] === "/") { depth--; i += 2; }
        else i++;
      }
      if (depth) return null;
      o += " "; continue;
    }
    if (c === ";") { endStmt(); o += ";"; i++; continue; }
    const prefixOk = !/[A-Za-z0-9_$\u0080-￿]/.test(text[i - 1] ?? "");
    const uni = prefixOk && /^u&'/i.test(text.slice(i, i + 3));
    if (c === "'" || uni || ((c === "e" || c === "E") && nx === "'" && prefixOk)) {
      const esc = c === "e" || c === "E"; i += uni ? 3 : esc ? 2 : 1;
      const start = i;
      for (;;) {
        if (i >= n) return null;
        if (esc && text[i] === "\\") { i += 2; continue; }
        if (text[i] === "'") { if (text[i + 1] === "'") { i += 2; continue; } i++; break; }
        i++;
      }
      lit(decode(text.slice(start, i - 1), esc, uni)); continue;
    }
    if (c === '"') {
      let j = i + 1, id = "";
      for (;;) {
        if (j >= n) return null;
        if (text[j] === '"') { if (text[j + 1] === '"') { id += '"'; j += 2; continue; } break; }
        id += text[j++];
      }
      quoted.push(id);
      // U&"..." spells the name with escapes: not decoded here, so the statement fails closed.
      const uniId = /u&$/i.test(text.slice(Math.max(0, i - 2), i)) && !/[A-Za-z0-9_$\u0080-￿]/.test(text[i - 3] ?? "");
      o += ` \x02${quoted.length - 1}\x02 ${uniId ? "\x04 " : ""}`; i = j + 1; continue;
    }
    if (c === "$" && prefixOk) {
      const m = /^\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/.exec(text.slice(i));
      if (m) {
        const end = text.indexOf(m[0], i + m[0].length);
        if (end < 0) return null;
        lit(text.slice(i + m[0].length, end));
        i = end + m[0].length; continue;
      }
    }
    o += c >= "A" && c <= "Z" ? c.toLowerCase() : c; i++;
  }
  endStmt();
  return o;
}

// ---- statements ----
const PLAIN = String.raw`[a-z_\u0080-\uffff][a-z0-9_$\u0080-\uffff]*`; // an identifier that needs no quotes
const ID = String.raw`(?:${PLAIN}|\x02\d+\x02)`;
const NAME = String.raw`(?:${ID} ?\. ?)?${ID}`;
const tables = new Map(); // "schema\x01table" -> { rls, policies:Set, grants }
const show = (k) => k.split("\x01").join(".");
let problems = 0;
const created = new Set(["public"]); // schemas known to exist (public, or created by a migration so far)
let laterUnknown = false; // ALTER ROLE/DATABASE ... search_path: later sessions' default is unknown
let carried = "public"; // where the previous file leaves unqualified names: public, or null (unknown)

for (const f of files) {
  let text;
  try { text = readFileSync(f, "utf8"); } catch { usage(`unreadable: ${f}`); }
  const quoted = [];
  const lexed = lex(text, quoted);
  if (lexed === null) { out(`FAIL ${f}: ends inside a comment, string or quoted identifier`); problems++; continue; }
  // Identifiers as Postgres folds them: unquoted text is already lower case; a quoted one keeps its exact text.
  const canon = (tok) => {
    const q = /^\x02(\d+)\x02$/.exec(tok);
    if (!q) return tok;
    const id = quoted[Number(q[1])];
    return new RegExp(`^${PLAIN}$`).test(id) ? id : `"${id}"`;
  };
  // A runner may use one session for all files, so a search_path a file leaves changed carries into the next one.
  let defaultSchema = carried;
  let fileFailed = false;
  const failFile = (why) => { if (!fileFailed) { out(`FAIL ${f}: ${why}`); problems++; fileFailed = true; } };
  // "schema.table" -> key; an unqualified name takes the first search_path schema, or stops the check if unknown.
  const key = (name) => {
    if (fileFailed) return null;
    const parts = name.split(/ ?\. ?/).map((x) => canon(x.trim()));
    if (parts.length === 2) return `${parts[0]}\x01${parts[1]}`;
    if (defaultSchema === null) { failFile(`can't tell which schema ${show(parts[0])} is in (search_path was changed)`); return null; }
    return `${defaultSchema}\x01${parts[0]}`;
  };
  const list = (txt) => txt.split(",").map((x) => x.trim()).filter((x) => new RegExp(`^${NAME}$`).test(x)).map(key).filter(Boolean);
  for (const raw of lexed.split(";")) {
    const s = raw.replace(/\s+/g, " ").trim();
    if (s.includes("\x03")) { failFile("a string, DO block or function body creates, alters or drops a table or changes row level security; the check can't follow it"); continue; }
    if (s.includes("\x04") || /(?:^| )uescape(?: |$)/.test(s)) { failFile('a U&"..." name or UESCAPE; the check can\'t read it'); continue; }
    // search_path or set_config anywhere but a plain top-level SET/RESET (or a function's own SET clause, which
    // lasts only for its calls) may change where unqualified names go: from here on they are unknown.
    const plainSet = /^(?:set (?:session |local )?search_path (?:to|=) .*|reset search_path)$/.test(s);
    const fnClause = /^create (?:or replace )?(?:function|procedure) /.test(s) && !s.includes("\x05") &&
      !/search_path|set_config/.test(s.replace(/ set search_path (?:to|=|from current)/g, " "));
    if (!plainSet && !fnClause && (s.includes("\x05") || /search_path|set_config/.test(s))) {
      if (/^alter (?:role|user|database) /.test(s)) laterUnknown = true;
      defaultSchema = null;
    }
    let m;
    if (/^(?:reset all|discard all)$/.test(s)) { defaultSchema = "public"; continue; }
    if (/^(?:commit|end|rollback|abort)\b/.test(s)) {
      // A rolled-back SET or an ended SET LOCAL goes back to what it was before: unknown unless it was public.
      if (defaultSchema !== "public") defaultSchema = null;
      continue;
    }
    if (/^alter (?:role|user|database) .*\bsearch_path\b/.test(s)) { laterUnknown = true; continue; }
    if ((m = /^(?:set (session |local )?search_path (?:to|=) (.*)|reset search_path)$/.exec(s))) {
      if (m[2] === undefined || m[2] === "default") { defaultSchema = "public"; continue; }
      if (m[1] === "local ") { defaultSchema = null; continue; } // lasts until the transaction ends
      // Postgres creates in the first listed schema that exists: trust it only if it is known to exist.
      const items = m[2].split(",").map((x) => x.trim()).filter((x) => x !== "" && canon(x) !== '"$user"');
      const first = items.length && new RegExp(`^${ID}$`).test(items[0]) ? canon(items[0]) : null;
      defaultSchema = first !== null && created.has(first) ? first : null;
    } else if ((m = new RegExp(`^create schema (?:if not exists )?(${ID})(?: |$)`).exec(s)) && !/ create (?:table|view|index|sequence|trigger) /.test(s)) {
      created.add(canon(m[1]));
    } else if ((m = /^drop schema (?:if exists )?(.+?)(?: cascade| restrict)?$/.exec(s))) {
      for (const x of m[1].split(",")) created.delete(canon(x.trim()));
      if (defaultSchema !== "public") defaultSchema = null;
    } else if ((m = new RegExp(`^create schema .* create (?:table|view|index|sequence|trigger) `).exec(s))) {
      failFile("CREATE SCHEMA with schema elements; the check can't follow it");
    } else if ((m = new RegExp(`^create (?:(?:global|local) )?(temp |temporary |unlogged )?table (?:if not exists )?(${NAME})`).exec(s))) {
      if (m[1] && m[1].startsWith("temp")) continue;
      const t = key(m[2]);
      if (t && !tables.has(t)) tables.set(t, { rls: false, policies: new Set(), grants: false });
    } else if (/^(?:select|with|explain|table|values|\()/.test(s) && /(?<!insert |merge )\binto\b|\bcreate\b.*\btable\b/.test(s)) {
      // A top-level SELECT ... INTO creates a table; other forms (WITH, EXPLAIN, parentheses) fail closed.
      m = new RegExp(`^select (?:(?! from ).)* into (temp |temporary |unlogged )?(?:table )?(${NAME})(?: |$)`).exec(s);
      if (!m || /\bcreate\b.*\btable\b/.test(s)) { failFile("a WITH, EXPLAIN or SELECT statement creates a table in a form the check can't follow"); continue; }
      if (m[1] && m[1].startsWith("temp")) continue;
      const t = key(m[2]);
      if (t && !tables.has(t)) tables.set(t, { rls: false, policies: new Set(), grants: false });
    } else if ((m = /^drop table (?:if exists )?(.+?)(?: cascade| restrict)?$/.exec(s))) {
      for (const t of list(m[1])) tables.delete(t);
    } else if ((m = new RegExp(`^alter table (?:if exists )?(?:only )?(${NAME}) (.*)$`).exec(s))) {
      const t = key(m[1]), rest = m[2], e = t && tables.get(t);
      if (!e) continue;
      let r;
      if ((r = new RegExp(`^rename to (${ID})$`).exec(rest))) { tables.delete(t); tables.set(`${t.split("\x01")[0]}\x01${canon(r[1])}`, e); continue; }
      if ((r = new RegExp(`^set schema (${ID})$`).exec(rest))) { tables.delete(t); tables.set(`${canon(r[1])}\x01${t.split("\x01")[1]}`, e); continue; }
      for (const action of rest.split(",")) {
        if (/(^| )enable row level security$/.test(action.trim())) e.rls = true;
        if (/(^| )disable row level security$/.test(action.trim())) e.rls = false;
      }
    } else if ((m = new RegExp(`^create policy (${ID}) on (${NAME})(?: |$)`).exec(s))) {
      const t = key(m[2]);
      if (t) tables.get(t)?.policies.add(canon(m[1]));
    } else if ((m = new RegExp(`^drop policy (?:if exists )?(${ID}) on (${NAME})(?: |$)`).exec(s))) {
      const t = key(m[2]);
      if (t) tables.get(t)?.policies.delete(canon(m[1]));
    } else if ((m = /^(?:grant|revoke) .+? on (all tables in schema |table )?(.+?) (?:to|from) /.exec(s))) {
      if (m[1] === "all tables in schema ") {
        const sch = m[2].split(",").map((x) => canon(x.trim()));
        for (const [t, e] of tables) if (sch.includes(t.split("\x01")[0])) e.grants = true;
      } else if (!m[1] && /^(function|procedure|routine|sequence|schema|database|type|domain|language|foreign data wrapper|foreign server|large object|tablespace|parameter|all (functions|procedures|routines|sequences) in schema) /.test(m[2])) {
        continue;
      } else for (const t of list(m[2])) { const e = tables.get(t); if (e) e.grants = true; }
    }
  }
  // The next file runs either in a new session (public) or in this one: unless both agree, its schema is unknown.
  carried = defaultSchema === "public" && !laterUnknown ? "public" : null;
}

let checked = 0;
for (const [t, e] of [...tables].sort()) {
  if (!schemas.includes(t.split("\x01")[0])) continue;
  checked++;
  const why = [];
  if (!e.rls) why.push("row level security not enabled");
  if (!e.policies.size) why.push("no policy");
  if (!e.grants) why.push("no explicit grant or revoke");
  if (why.length) { out(`FAIL ${show(t)}: ${why.join("; ")}`); problems++; }
}
if (problems) { out(`FAIL (${problems} problem${problems === 1 ? "" : "s"})`); process.exit(1); }
out(`PASS ${checked} table${checked === 1 ? "" : "s"} in exposed schemas (${schemas.join(", ")}), ${files.length} file${files.length === 1 ? "" : "s"}`);
