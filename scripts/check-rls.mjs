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
// It fails closed on what it can't follow: a DO block or function body that creates, alters or drops a table or
// changes RLS, CREATE SCHEMA with schema elements, and an unqualified name after search_path was changed.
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
    const api = /^[ \t]*\[[ \t]*api[ \t]*\][ \t]*(?:#.*)?$([\s\S]*?)(?=^[ \t]*\[|(?![\s\S]))/m.exec(readFileSync(cfg, "utf8"))?.[1];
    const key = api === undefined ? null : /^[ \t]*schemas[ \t]*=([\s\S]*)/m.exec(api);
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
// Comments become a space; strings and dollar-quoted bodies become '' (a body that creates, alters or drops a table or
// touches row level security also leaves the marker \x03: the check can't follow it and fails). A "quoted" identifier
// becomes a \x02<n>\x02 token with spaces around it and keeps its exact text; everything else is lower-cased.
const BODY_RISK = /\b(create|alter|drop)\s+(?:(?:global|local)\s+)?(?:temp\w*\s+|unlogged\s+|foreign\s+)?table\b|\brow\s+level\s+security\b/i;
function lex(text, quoted) {
  let o = "", i = 0, depth = 0;
  const n = text.length;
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
    if (c === "'" || ((c === "e" || c === "E") && nx === "'" && !/[A-Za-z0-9_$]/.test(text[i - 1] ?? ""))) {
      const esc = c !== "'"; i += esc ? 2 : 1;
      for (;;) {
        if (i >= n) return null;
        if (esc && text[i] === "\\") { i += 2; continue; }
        if (text[i] === "'") { if (text[i + 1] === "'") { i += 2; continue; } i++; break; }
        i++;
      }
      o += " '' "; continue;
    }
    if (c === '"') {
      let j = i + 1, id = "";
      for (;;) {
        if (j >= n) return null;
        if (text[j] === '"') { if (text[j + 1] === '"') { id += '"'; j += 2; continue; } break; }
        id += text[j++];
      }
      quoted.push(id);
      o += ` \x02${quoted.length - 1}\x02 `; i = j + 1; continue;
    }
    if (c === "$" && !/[A-Za-z0-9_$]/.test(text[i - 1] ?? "")) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i));
      if (m) {
        const end = text.indexOf(m[0], i + m[0].length);
        if (end < 0) return null;
        o += BODY_RISK.test(text.slice(i + m[0].length, end)) ? " '' \x03 " : " '' ";
        i = end + m[0].length; continue;
      }
    }
    o += c.toLowerCase(); i++;
  }
  return o;
}

// ---- statements ----
const ID = String.raw`(?:[a-z_][a-z0-9_$]*|\x02\d+\x02)`;
const NAME = String.raw`(?:${ID} ?\. ?)?${ID}`;
const tables = new Map(); // "schema\x01table" -> { rls, policies:Set, grants }
const show = (k) => k.split("\x01").join(".");
let problems = 0;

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
    return /^[a-z_][a-z0-9_$]*$/.test(id) ? id : `"${id}"`;
  };
  let defaultSchema = "public"; // each migration file runs in its own session
  let fileFailed = false;
  const failFile = (why) => { if (!fileFailed) { out(`FAIL ${f}: ${why}`); problems++; fileFailed = true; } };
  // "schema.table" -> key; an unqualified name takes the first search_path schema, or stops the check if unknown.
  const key = (name) => {
    const parts = name.split(/ ?\. ?/).map((x) => canon(x.trim()));
    if (parts.length === 2) return `${parts[0]}\x01${parts[1]}`;
    if (defaultSchema === null) { failFile(`can't tell which schema ${parts[0]} is in (search_path was changed)`); return null; }
    return `${defaultSchema}\x01${parts[0]}`;
  };
  const list = (txt) => txt.split(",").map((x) => x.trim()).filter((x) => new RegExp(`^${NAME}$`).test(x)).map(key).filter(Boolean);
  for (const raw of lexed.split(";")) {
    const s = raw.replace(/\s+/g, " ").trim();
    if (s.includes("\x03")) { failFile("a DO block or function body creates, alters or drops a table or changes row level security; the check can't follow it"); continue; }
    let m;
    if ((m = /^(?:set (?:session |local )?search_path (?:to|=) (.*)|reset search_path)$/.exec(s))) {
      if (m[1] === undefined) { defaultSchema = "public"; continue; }
      const items = m[1].split(",").map((x) => x.trim()).filter((x) => x !== "" && canon(x) !== '"$user"');
      defaultSchema = items.length && new RegExp(`^${ID}$`).test(items[0]) ? canon(items[0]) : null;
    } else if (/^select .*\bset_config ?\(/.test(s)) {
      defaultSchema = null; // set_config's arguments are strings, which are not read
    } else if ((m = new RegExp(`^create schema .* create (?:table|view|index|sequence|trigger) `).exec(s))) {
      failFile("CREATE SCHEMA with schema elements; the check can't follow it");
    } else if ((m = new RegExp(`^create (?:(?:global|local) )?(temp |temporary |unlogged )?table (?:if not exists )?(${NAME})`).exec(s))) {
      if (m[1] && m[1].startsWith("temp")) continue;
      const t = key(m[2]);
      if (t && !tables.has(t)) tables.set(t, { rls: false, policies: new Set(), grants: false });
    } else if ((m = new RegExp(`^select (?:(?! from ).)* into (temp |temporary |unlogged )?(?:table )?(${NAME})(?: |$)`).exec(s))) {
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
