#!/usr/bin/env node
// check-rls.mjs: db-architect's and db-builder's RLS self-check (task 4ie, AC-F3). Static: reads migration files only.
//   node scripts/check-rls.mjs                      checks supabase/migrations/*.sql (file-name order)
//   node scripts/check-rls.mjs <file|dir> ...       checks those files (a dir: its *.sql), in the order given
//   --schemas <a,b>                                 exposed schemas; default: [api] schemas in supabase/config.toml,
//                                                   else public,graphql_public
// For every table that exists in an exposed schema after the last migration, it needs: row level security enabled
// (and not disabled again later), at least one policy, and at least one explicit GRANT or REVOKE naming the table (or
// "all tables in schema" while the table existed). Renames, SET SCHEMA, DROP TABLE and DROP POLICY are followed.
// Comments, string literals and dollar-quoted bodies are ignored; identifiers are compared in lower case.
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
    const api = /^\[api\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(readFileSync(cfg, "utf8"))?.[1] ?? "";
    const list = /^\s*schemas\s*=\s*\[([^\]]*)\]/m.exec(api)?.[1];
    if (list !== undefined) schemas = [...list.matchAll(/"([^"]*)"/g)].map((m) => m[1].toLowerCase());
  }
}
const files = [];
for (const p of inputs.length ? inputs : ["supabase/migrations"]) {
  let st;
  try { st = statSync(p); } catch { usage(`not found: ${p}`); }
  if (st.isDirectory()) files.push(...readdirSync(p).filter((f) => f.endsWith(".sql")).sort().map((f) => join(p, f)));
  else files.push(p);
}

// ---- lexer: comments, strings and dollar bodies become spaces; "quoted" identifiers keep their text ----
function lex(text) {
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
      o += " ''"; continue;
    }
    if (c === '"') {
      const end = text.indexOf('"', i + 1);
      if (end < 0) return null;
      o += text.slice(i + 1, end).replace(/[^A-Za-z0-9_$]/g, "_"); i = end + 1; continue;
    }
    if (c === "$" && !/[A-Za-z0-9_$]/.test(text[i - 1] ?? "")) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i));
      if (m) {
        const end = text.indexOf(m[0], i + m[0].length);
        if (end < 0) return null;
        o += " ''"; i = end + m[0].length; continue;
      }
    }
    o += c; i++;
  }
  return o;
}

// ---- statements ----
const ID = String.raw`[a-z_][a-z0-9_$]*`;
const NAME = String.raw`(?:${ID}\.)?${ID}`;
const qual = (n) => (n.includes(".") ? n : `public.${n}`);
const tables = new Map(); // "schema.table" -> { rls, policies:Set, grants }
let problems = 0;

for (const f of files) {
  let text;
  try { text = readFileSync(f, "utf8"); } catch { usage(`unreadable: ${f}`); }
  const lexed = lex(text);
  if (lexed === null) { out(`FAIL ${f}: ends inside a comment, string or quoted identifier`); problems++; continue; }
  for (const raw of lexed.toLowerCase().split(";")) {
    const s = raw.replace(/\s+/g, " ").trim();
    let m;
    if ((m = new RegExp(`^create (?:(?:global|local) )?(temp|temporary|unlogged )?\\s*table (?:if not exists )?(${NAME})`).exec(s))) {
      if (m[1] && m[1].startsWith("temp")) continue;
      const t = qual(m[2]);
      if (!tables.has(t)) tables.set(t, { rls: false, policies: new Set(), grants: false });
    } else if ((m = new RegExp(`^drop table (?:if exists )?(.+?)(?: cascade| restrict)?$`).exec(s))) {
      for (const n of m[1].split(",")) tables.delete(qual(n.trim()));
    } else if ((m = new RegExp(`^alter table (?:if exists )?(?:only )?(${NAME}) (.*)$`).exec(s))) {
      const t = qual(m[1]), rest = m[2], e = tables.get(t);
      if (!e) continue;
      let r;
      if ((r = new RegExp(`^rename to (${ID})$`).exec(rest))) { tables.delete(t); tables.set(`${t.split(".")[0]}.${r[1]}`, e); continue; }
      if ((r = new RegExp(`^set schema (${ID})$`).exec(rest))) { tables.delete(t); tables.set(`${r[1]}.${t.split(".")[1]}`, e); continue; }
      for (const action of rest.split(",")) {
        if (/(^| )enable row level security$/.test(action.trim())) e.rls = true;
        if (/(^| )disable row level security$/.test(action.trim())) e.rls = false;
      }
    } else if ((m = new RegExp(`^create policy (${ID}) on (${NAME})(?: |$)`).exec(s))) {
      tables.get(qual(m[2]))?.policies.add(m[1]);
    } else if ((m = new RegExp(`^drop policy (?:if exists )?(${ID}) on (${NAME})(?: |$)`).exec(s))) {
      tables.get(qual(m[2]))?.policies.delete(m[1]);
    } else if ((m = /^(?:grant|revoke) .+? on (all tables in schema |table )?(.+?) (?:to|from) /.exec(s))) {
      const targets = m[2].split(",").map((x) => x.trim());
      if (m[1] === "all tables in schema ") {
        for (const sc of targets) for (const [t, e] of tables) if (t.startsWith(`${sc}.`)) e.grants = true;
      } else if (!m[1] && /^(function|procedure|routine|sequence|schema|database|type|domain|language|foreign|large|tablespace|all )/.test(m[2])) {
        continue;
      } else for (const n of targets) { const e = tables.get(qual(n)); if (e) e.grants = true; }
    }
  }
}

let checked = 0;
for (const [t, e] of [...tables].sort()) {
  if (!schemas.includes(t.split(".")[0])) continue;
  checked++;
  const why = [];
  if (!e.rls) why.push("row level security not enabled");
  if (!e.policies.size) why.push("no policy");
  if (!e.grants) why.push("no explicit grant or revoke");
  if (why.length) { out(`FAIL ${t}: ${why.join("; ")}`); problems++; }
}
if (problems) { out(`FAIL (${problems} problem${problems === 1 ? "" : "s"})`); process.exit(1); }
out(`PASS ${checked} table${checked === 1 ? "" : "s"} in exposed schemas (${schemas.join(", ")}), ${files.length} file${files.length === 1 ? "" : "s"}`);
