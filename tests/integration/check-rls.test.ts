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
    expect(SRC).not.toMatch(/import\(|process\.binding|writeFile|appendFile|createWriteStream|child_process|node:(net|http|https|dgram|dns)/);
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
