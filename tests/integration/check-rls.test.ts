// Task 4ie (slice 4ie-3, AC-F3 and AC-F5): scripts/check-rls.mjs, the static RLS self-check.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const SCRIPT = join(ROOT, "scripts", "check-rls.mjs");
const SRC = readFileSync(SCRIPT, "utf8");

const GOOD = (t: string) => `create table ${t} (id int);
alter table ${t} enable row level security;
create policy ${t.replace(/\W/g, "_")}_read on ${t} for select to authenticated using (true);
revoke all on table ${t} from anon, authenticated;
grant select on table ${t} to authenticated;
`;

function project(files: Record<string, string>, config?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "check-rls-"));
  mkdirSync(join(dir, "supabase", "migrations"), { recursive: true });
  if (config !== undefined) writeFileSync(join(dir, "supabase", "config.toml"), config);
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, "supabase", "migrations", name), sql);
  return dir;
}

function run(cwd: string, args: string[] = []) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: "utf8", env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" } });
  return { code: r.status, out: `${r.stdout}${r.stderr}`, lines: `${r.stdout}`.trim().split("\n") };
}

const one = (sql: string, args: string[] = [], config?: string) => run(project({ "20260101000000_a.sql": sql }, config), args);

describe("check-rls: the framework's own migrations (AC-F3)", () => {
  it("exits 0 on supabase/migrations of this repo", () => {
    const r = run(ROOT);
    expect(r.code, r.out).toBe(0);
    expect(r.lines.at(-1)).toMatch(/^check-rls: PASS \d+ tables? in exposed schemas \(public, graphql_public\), \d+ files?$/);
  });
});

describe("check-rls: a table in an exposed schema (AC-F3)", () => {
  it("a complete table passes", () => {
    const r = one(GOOD("public.notes"));
    expect(r.code, r.out).toBe(0);
  });

  it.each([
    ["without RLS", "create table public.notes (id int);\ncreate policy p on public.notes using (true);\ngrant select on public.notes to authenticated;\n", "row level security not enabled"],
    ["without explicit grants", "create table notes (id int);\nalter table notes enable row level security;\ncreate policy p on notes using (true);\n", "no explicit grant or revoke"],
    ["without a policy", "create table public.notes (id int);\nalter table only public.notes enable row level security;\nrevoke all on public.notes from anon;\n", "no policy"],
  ])("%s -> exit 1, names the table and the reason", (_n, sql, why) => {
    const r = one(sql);
    expect(r.code, r.out).toBe(1);
    expect(r.lines).toContain(`check-rls: FAIL public.notes: ${why}`);
    expect(r.lines.at(-1)).toBe("check-rls: FAIL (1 problem)");
  });

  it("names every failing table, sorted, one line each", () => {
    const r = one("create table public.b (id int);\ncreate table public.a (id int);\n");
    expect(r.code).toBe(1);
    expect(r.lines.slice(0, 2)).toEqual([
      "check-rls: FAIL public.a: row level security not enabled; no policy; no explicit grant or revoke",
      "check-rls: FAIL public.b: row level security not enabled; no policy; no explicit grant or revoke",
    ]);
  });

  it("RLS disabled in a later migration -> FAIL", () => {
    const r = run(project({ "1_a.sql": GOOD("public.notes"), "2_b.sql": "alter table public.notes disable row level security;\n" }));
    expect(r.lines).toContain("check-rls: FAIL public.notes: row level security not enabled");
  });

  it("the only policy dropped later -> FAIL; a dropped table is not checked", () => {
    const r = run(project({ "1_a.sql": GOOD("public.notes") + GOOD("public.old"), "2_b.sql": "drop policy if exists public_notes_read on public.notes;\ndrop table public.old;\n" }));
    expect(r.code).toBe(1);
    expect(r.out).toContain("check-rls: FAIL public.notes: no policy");
    expect(r.out).not.toContain("public.old");
  });

  it("renames and SET SCHEMA are followed: moved to a non-exposed schema it is not checked; renamed it keeps its state", () => {
    const moved = run(project({ "1.sql": "create table public.raw (id int);\nalter table public.raw set schema private;\n" }));
    expect(moved.code, moved.out).toBe(0);
    const renamed = run(project({ "1.sql": GOOD("public.notes") + "alter table public.notes rename to memos;\n" }));
    expect(renamed.code, renamed.out).toBe(0);
    const bad = run(project({ "1.sql": "create table public.notes (id int);\nalter table public.notes rename to memos;\n" }));
    expect(bad.out).toContain("check-rls: FAIL public.memos:");
  });

  it("grant/revoke on all tables in schema counts only for tables that existed then", () => {
    const sql = "create table public.a (id int);\nrevoke all on all tables in schema public from anon;\ncreate table public.b (id int);\n" +
      "alter table public.a enable row level security;\nalter table public.b enable row level security;\n" +
      "create policy pa on public.a using (true);\ncreate policy pb on public.b using (true);\n";
    const r = one(sql);
    expect(r.lines).toContain("check-rls: FAIL public.b: no explicit grant or revoke");
    expect(r.out).not.toContain("public.a:");
  });

  it("a table whose name starts like a keyword (types, schema_v) counts its grant", () => {
    const r = one(GOOD("public.types").replace("on table public.types", "on public.types") + GOOD("public.schema_v"));
    expect(r.code, r.out).toBe(0);
  });

  it("a grant on a function or schema is not a table grant", () => {
    const r = one("create table public.f (id int);\nalter table public.f enable row level security;\ncreate policy p on public.f using (true);\n" +
      "grant usage on schema public to anon;\nrevoke execute on function public.f() from anon;\n");
    expect(r.lines).toContain("check-rls: FAIL public.f: no explicit grant or revoke");
  });

  it("comments, strings and dollar-quoted bodies don't count as statements", () => {
    const sql = "create table public.c (id int);\n-- alter table public.c enable row level security;\n" +
      "/* create policy p on public.c using (true); */\n" +
      "select 'grant select on public.c to anon; alter table public.c enable row level security';\n" +
      "do $x$ begin execute 'x'; create policy q on public.c using (true); end $x$;\n";
    const r = one(sql);
    expect(r.lines).toContain("check-rls: FAIL public.c: row level security not enabled; no policy; no explicit grant or revoke");
  });

  it("temporary tables and tables in non-exposed schemas are not checked", () => {
    const r = one("create temp table t (id int);\ncreate table private.secret (id int);\n");
    expect(r.code, r.out).toBe(0);
    expect(r.lines.at(-1)).toMatch(/^check-rls: PASS 0 tables/);
  });

  it("exposed schemas come from [api] schemas in supabase/config.toml, or --schemas", () => {
    const sql = "create table api.items (id int);\n";
    expect(one(sql).code).toBe(0);
    const cfg = '[api]\nenabled = true\nschemas = ["public", "api"]\n\n[db]\nport = 1\n';
    const viaCfg = one(sql, [], cfg);
    expect(viaCfg.lines).toContain("check-rls: FAIL api.items: row level security not enabled; no policy; no explicit grant or revoke");
    expect(one(sql, ["--schemas", "api"]).code).toBe(1);
  });

  // Review 4ie-3 finding 2: valid TOML spellings are read, and an unreadable schemas key stops the check (exit 2).
  it.each([
    ["single quotes", "[api]\nschemas = ['public', 'api']\n"],
    ["a comment after the header", "[api] # API settings\nschemas = [\"public\", \"api\"]\n"],
    ["spaces in the header", "[ api ]\nschemas = [\"api\"]\n"],
    ["a multi-line array with a comment", "[api]\nschemas = [\n  \"public\", # default\n  'api',\n]\n"],
  ])("config.toml with %s: the api schema is checked", (_n, cfg) => {
    const r = one("create table api.items (id int);\n", [], cfg);
    expect(r.lines).toContain("check-rls: FAIL api.items: row level security not enabled; no policy; no explicit grant or revoke");
  });

  it.each([
    ["a quoted key", '[api]\n"schemas" = ["api"]\n'],
    ["a quoted table name", "['api']\nschemas = ['api']\n"],
  ])("config.toml with %s: the api schema is checked", (_n, cfg) => {
    expect(one("create table api.items (id int);\n", [], cfg).lines).toContain("check-rls: FAIL api.items: row level security not enabled; no policy; no explicit grant or revoke");
  });

  it.each([
    ["an empty list", "[api]\nschemas = []\n"],
    ["a dotted key", "api.schemas = [\"public\"]\n"],
    ["a quoted dotted key", '"api"."schemas" = ["public"]\n'],
    ["an unquoted name", "[api]\nschemas = [public]\n"],
    ["an unclosed array", "[api]\nschemas = [\"public\"\n[db]\nport = 1\n"],
  ])("config.toml with %s in [api] schemas -> exit 2, never a silent pass", (_n, cfg) => {
    const r = one("create table public.open (id int);\n", [], cfg);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("can't read [api] schemas");
  });

  // Security gate 4ie-3 finding 1: quoted identifiers are names, folded as Postgres folds them.
  it.each([
    ["no space before a quoted name", 'create table"notes"(id int);\n', "public.notes"],
    ["a quoted mixed-case name", 'create table public."Notes" (id int);\n', 'public."Notes"'],
  ])("%s is tracked -> FAIL", (_n, sql, name) => {
    const r = one(sql);
    expect(r.code, r.out).toBe(1);
    expect(r.lines).toContain(`check-rls: FAIL ${name}: row level security not enabled; no policy; no explicit grant or revoke`);
  });

  it('"Notes" and notes are different tables; a quoted all-lowercase name is the plain one', () => {
    const drop = one('create table public.notes (id int);\ncreate table public."Notes" (id int);\ndrop table public."Notes";\n');
    expect(drop.lines).toContain("check-rls: FAIL public.notes: row level security not enabled; no policy; no explicit grant or revoke");
    const rls = one(GOOD("public.notes").replace("enable row level security", "disable row level security") +
      'alter table public."Notes" enable row level security;\n');
    expect(rls.lines).toContain("check-rls: FAIL public.notes: row level security not enabled");
    const same = one(GOOD('public."notes"'));
    expect(same.code, same.out).toBe(0);
    const renamed = one('create table public.a (id int);\nalter table public.a rename to "Notes";\ncreate table public."notes" (id int);\n');
    expect(renamed.lines).toContain('check-rls: FAIL public."Notes": row level security not enabled; no policy; no explicit grant or revoke');
    expect(renamed.lines).toContain("check-rls: FAIL public.notes: row level security not enabled; no policy; no explicit grant or revoke");
  });

  // Security gate 4ie-3 finding 2: statements the check can't follow fail closed.
  it.each([
    ["a DO block that creates a table", "do $$ begin create table public.x (id int); end $$;\n"],
    ["a DO block that disables RLS", GOOD("public.n") + "do $$ begin execute 'x'; alter table public.n disable row level security; end $$;\n"],
    ["CREATE SCHEMA with a table element", "create schema api create table items (id int);\n"],
    ["an unqualified name after SET search_path to an unknown list", "set search_path = $1;\ncreate table x (id int);\n"],
    ["an unqualified name after set_config", "select set_config('search_path', 'api', false);\ncreate table x (id int);\n"],
  ])("%s -> exit 1", (_n, sql) => {
    const r = one(sql);
    expect(r.code, r.out).toBe(1);
    expect(r.lines.at(-1)).toMatch(/^check-rls: FAIL \(\d+ problems?\)$/);
  });

  it("SET search_path to a known schema resolves unqualified names; RESET goes back to public", () => {
    const r = one("create schema api;\nset search_path to api, public;\ncreate table items (id int);\nreset search_path;\ncreate table notes (id int);\n", ["--schemas", "public,api"]);
    expect(r.lines).toContain("check-rls: FAIL api.items: row level security not enabled; no policy; no explicit grant or revoke");
    expect(r.lines).toContain("check-rls: FAIL public.notes: row level security not enabled; no policy; no explicit grant or revoke");
  });

  // Security gate 4ie-3 round 2 finding 1: more forms the check can't follow fail closed.
  it.each([
    ["a DO body in a plain string", "do 'begin create table public.notes(id int); end';\n"],
    ["a DO body in an E string with an escape", "create table public.n (id int);\ndo E'begin alter table public.n dis\\x61ble row level security; end';\n"],
    ["a U& string with an escape", "do U&'begin cre\\0061te table public.notes(id int); end';\n"],
    ["a SQL function with a quoted body", "create function public.mk() returns void language sql as 'create table public.notes(id int)';\nselect public.mk();\n"],
    ["a comment between keywords in a $$ body", "do $$ begin create/**/table public.notes(id int); end $$;\n"],
    ["a nested comment in a $$ body", "do $$ begin create/* a /* b */ c */table public.notes(id int); end $$;\n"],
    ["search_path to a schema not known to exist", "set search_path = nonexistent, public;\ncreate table notes (id int);\n"],
    ["search_path after its schema was dropped", "create schema api;\nset search_path to api;\ndrop schema api;\ncreate table notes (id int);\n"],
    ["EXPLAIN ANALYZE CREATE TABLE AS", "explain analyze create table public.notes as select 1 as id;\n"],
    ["WITH ... SELECT INTO", "with x as (select 1 as id) select * into public.notes from x;\n"],
    ["a U&\"...\" identifier", 'create table U&"\\006eotes" (id int);\n'],
  ])("%s -> exit 1", (_n, sql) => {
    const r = one(sql);
    expect(r.code, r.out).toBe(1);
  });

  // Review 4ie-3 round 2 finding 10: session-level search_path events.
  it.each([
    ["RESET ALL", "create schema api;\nset search_path to api;\nreset all;\ncreate table b (id int);\n"],
    ["DISCARD ALL", "create schema api;\nset search_path to api;\ndiscard all;\ncreate table b (id int);\n"],
  ])("%s goes back to public", (_n, sql) => {
    expect(one(sql).lines).toContain("check-rls: FAIL public.b: row level security not enabled; no policy; no explicit grant or revoke");
  });

  it.each([
    ["SET LOCAL then COMMIT", "create schema api;\nbegin;\nset local search_path to api;\ncommit;\ncreate table b (id int);\n"],
    ["SET inside a rolled-back transaction", "create schema api;\nbegin;\nset search_path to api;\nrollback;\ncreate table b (id int);\n"],
    ["ALTER ROLE ... SET search_path, next file", "create schema api;\nalter role postgres set search_path = api;\n-- next\n"],
  ])("%s -> unqualified names are unknown -> exit 1", (_n, sql) => {
    const r = _n.includes("next file") ? run(project({ "1.sql": sql, "2.sql": "create table b (id int);\n" })) : one(sql);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("can't tell which schema b is in");
  });

  // Security gate 4ie-3 round 3: hidden search_path changes make unqualified names unknown; more lexer forms.
  it.each([
    ["set_config in a WITH", "with x as (select set_config('search_path','private',false)) select * from x;\n"],
    ["set_config in VALUES", "values (set_config('search_path','private',false));\n"],
    ["set_config in a DO body", "do $$ begin perform set_config('search_path','private',false); end $$;\n"],
    ["SET search_path in a DO body", "do $$ begin set search_path = private; end $$;\n"],
    ["SET search_path in a string body", "do 'begin execute ''set search_path = private''; end';\n"],
  ])("%s, then an unqualified drop -> exit 1", (_n, sql) => {
    const r = one("create table public.notes (id int);\n" + sql + "drop table if exists notes;\n");
    expect(r.code, r.out).toBe(1);
  });

  it.each([
    ["adjacent string literals", "do 'begin create ta'\n'ble public.notes(id int); end';\n"],
    ["U& with UESCAPE", "do U&'begin cre!0061te table public.notes(id int); end' uescape '!';\n"],
    ["'--' inside a string in a $$ body", "do $$ begin raise notice '--'; create table public.notes(id int); end $$;\n"],
    ["a non-ASCII dollar tag", "do $é$ begin create table public.notes(id int); end $é$;\n"],
  ])("%s -> exit 1", (_n, sql) => {
    const r = one(sql);
    expect(r.code, r.out).toBe(1);
  });

  it("a function's own SET search_path clause is not a change", () => {
    const r = one("create function public.f() returns int language sql set search_path = '' as $$ select 1 $$;\n" +
      GOOD("notes"));
    expect(r.code, r.out).toBe(0);
  });

  it("set search_path to default goes back to public", () => {
    const r = one("set search_path to api;\nset search_path to default;\ncreate table notes (id int);\n");
    expect(r.lines).toContain("check-rls: FAIL public.notes: row level security not enabled; no policy; no explicit grant or revoke");
  });

  it("a search_path left changed carries into the next file", () => {
    const r = run(project({ "1.sql": "create schema api;\nset search_path = api;\n", "2.sql": "create table notes (id int);\n" }));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("can't tell which schema notes is in");
  });

  it("a name starting with a non-ASCII letter is tracked; only ASCII is folded", () => {
    const r = one("create table ñotes (id int);\ncreate table Ärende (id int);\n");
    expect(r.lines).toContain("check-rls: FAIL public.ñotes: row level security not enabled; no policy; no explicit grant or revoke");
    expect(r.lines).toContain("check-rls: FAIL public.Ärende: row level security not enabled; no policy; no explicit grant or revoke");
    const same = one(GOOD("public.Ärende").replace("alter table public.Ärende", 'alter table public."Ärende"'));
    expect(same.code, same.out).toBe(0);
  });

  it("a harmless string, WITH ... INSERT INTO and a DO block without table changes pass", () => {
    const r = one(GOOD("public.n") + "comment on table public.n is 'notes';\nwith x as (select 1 as id) insert into public.n select id from x;\n" +
      "do 'begin raise notice ''hi''; end';\n");
    expect(r.code, r.out).toBe(0);
  });

  it("SELECT ... INTO a table is tracked", () => {
    const r = one("select 1 as id into public.copy;\n");
    expect(r.lines).toContain("check-rls: FAIL public.copy: row level security not enabled; no policy; no explicit grant or revoke");
  });

  it("a DO block that touches no table passes", () => {
    const r = one(GOOD("public.n") + "do $$ begin raise notice 'hi'; end $$;\n");
    expect(r.code, r.out).toBe(0);
  });

  it("a file that ends inside a comment or string fails closed (exit 1)", () => {
    const r = one("create table public.x (id int); /* never closed\n");
    expect(r.code).toBe(1);
    expect(r.out).toContain("ends inside a comment, string or quoted identifier");
  });

  it("usage errors exit 2", () => {
    const dir = project({});
    expect(run(dir, ["--nope"]).code).toBe(2);
    expect(run(dir, ["--schemas", "a;b"]).code).toBe(2);
    expect(run(dir, ["missing.sql"]).code).toBe(2);
  });
});

describe("check-rls: no network, no writes (AC-F5)", () => {
  it("imports only node:fs (read functions) and node:path; no fetch, child process, socket or write call", () => {
    const imports = [...SRC.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(imports.sort()).toEqual(["node:fs", "node:path"]);
    expect(/^import \{ ([^}]+) \} from "node:fs";$/m.exec(SRC)?.[1].split(", ").sort()).toEqual(["existsSync", "readFileSync", "readdirSync", "statSync"]);
    // ".exec(" is RegExp.prototype.exec; a bare exec(...) or spawn(...) would be a child process.
    expect(SRC).not.toMatch(/(?<![.\w])(fetch|require|spawn|spawnSync|exec|execSync|execFile)\s*\(/);
    expect(SRC).not.toMatch(/globalThis|getBuiltinModule|WebSocket|process\.dlopen|import\(|process\.binding|writeFile|appendFile|createWriteStream|child_process|node:(net|http|https|dgram|dns)/);
  });

  it("a run leaves its directory unchanged", () => {
    const dir = project({ "1.sql": GOOD("public.n") }, "[api]\nschemas = [\"public\"]\n");
    const snap = (d: string): string[] =>
      readdirSync(d, { recursive: true, encoding: "utf8" }).sort().map((p) => `${p}:${statSync(join(d, p)).mtimeMs}`);
    const before = snap(dir);
    expect(run(dir).code).toBe(0);
    expect(snap(dir)).toEqual(before);
  });
});
