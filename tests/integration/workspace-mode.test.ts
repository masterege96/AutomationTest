// Task 6a (slice 6a-2): workspace mode of scripts/board.sh, lessons.sh, gate-check.sh and verify.sh (AC3, AC4, AC6's
// cross-repo cases) and the abuse tests of threat model specs/6a rows W1.3, W1.7, W1.9 (gate-check, verify), W2.1-W2.9,
// W4.1-W4.6 and W5 (the four scripts). Each `it` starts with its row.
//
// Fixtures, all in the OS temp dir and deleted afterwards:
//   - a sample framework checkout: this worktree's framework files (scripts/, roles/, rules/, templates/, .claude*,
//     ORCHESTRATOR.md, AGENTS.md; working-tree content) committed as main, with refs/remotes/origin/main at it, so
//     gate-check's "clean framework main" check (W2.6) holds. The scripts under test run from there.
//   - a sample workspace made by the framework's scripts/new-workspace.sh, plus a brief, a deny.txt value and gates;
//   - a sample app repo whose origin is https://github.com/acme-co/shop.git (never contacted) and a task branch.
//   - a fake `gh` on PATH that answers `gh api repos/<app>/pulls/<n>` from fixture JSON (FAKE_GH_DIR: resp-<call>.json,
//     else resp.json; an `exit` file makes it fail), and a fake `gitleaks` that records its arguments and runs the
//     `git log -p` gitleaks itself would run, with the given --log-opts (so a missing --no-textconv would show).
// The planted deny value is built at run time; every run asserts that it never appears in the output (W3.14 style).
// Deterministic: fixed identities (test@example.com) and dates, system and global git config ignored. Offline. POSIX.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const TIMEOUT = 600_000;
const MAIN_BEFORE = "db2ec004804a26f0e1bd1d5ab2d890a294be23d6"; // main before 6a-2: the no-flag behaviour to keep
const APP_REPO = "acme-co/shop";
const BRANCH = "feat/1a-cart";
const DENY = "Zq" + "Vandel" + "Corp"; // the workspace's deny.txt value
const PLANTED = [DENY, DENY.toLowerCase()];
const FW_PATHS = ["scripts", "roles", "rules", "templates", ".claude", ".claude-plugin", "ORCHESTRATOR.md", "AGENTS.md", "CLAUDE.md"];
const PLAIN_CI = "name: ci\non: [pull_request]\npermissions:\n  contents: read\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n";
const BRIEF = "# Task 1a: Cart\n\n| Field | Value |\n|-------|-------|\n| State | IN_PROGRESS |\n| Owner role | backend-dev |\n\n" +
  "**Allowed paths**\n\n```\nsrc/**\n.github/**\npackage.json\nbuild.js\nnoop.js\n.gitignore\n```\n";

let scratch = "";
let globalCfg = "";
let FW = ""; // the sample framework checkout
let STUB = ""; // fake gh and gitleaks
const created: string[] = [];
const tmp = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  created.push(d);
  return d;
};

function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(GIT_|GITHUB_|GH_|FRAMEWORK_|PR_CURRENT_|DB_LOCK_|GITLEAKS_)|^(CI|PR_HEAD_PUSHES|LEAK_CHECK_TIMEOUT|FAKE_GH_DIR|TMPDIR)$/i.test(k)) delete env[k];
  }
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: globalCfg,
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
    PATH: `${STUB}${delimiter}${process.env.PATH ?? ""}`,
  });
  return { ...env, ...extra };
}

let tick = 0;
function git(cwd: string, args: string[], extra: Record<string, string> = {}): string {
  const d = `@${1767225600 + ++tick * 60} +0000`;
  return execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], {
    cwd,
    env: cleanEnv({ GIT_AUTHOR_DATE: d, GIT_COMMITTER_DATE: d, ...extra }),
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 1 << 26,
  }).trim();
}
function writeFiles(dir: string, files: Record<string, string | null>) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    rmSync(p, { force: true, recursive: true }); // never write through a symlink left by an earlier step
    if (content !== null) {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
    }
  }
}
function commit(dir: string, files: Record<string, string | null>, msg = "change", extra: Record<string, string> = {}): string {
  writeFiles(dir, files);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "--allow-empty", "-m", msg], extra);
  return git(dir, ["rev-parse", "HEAD"]);
}
const exe = (p: string, text: string) => {
  writeFileSync(p, text);
  chmodSync(p, 0o755);
};
const fwFile = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ---------- the sample framework ----------
function makeFramework(): string {
  const dir = tmp("ws-fw-");
  const list = execFileSync("git", ["-C", ROOT, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...FW_PATHS], { encoding: "utf8" })
    .split("\0")
    .filter((p) => p && existsSync(join(ROOT, p)));
  for (const p of list) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    cpSync(join(ROOT, p), join(dir, p), { verbatimSymlinks: true });
  }
  git(dir, ["init", "-q", "-b", "main"]);
  commit(dir, {}, "framework");
  git(dir, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  return dir;
}
/** A clone of the sample framework (its origin/main is the sample's main), for W2.6 and a hanging leak-check. */
function cloneFramework(): string {
  const dir = join(tmp("ws-fw2-"), "fw");
  git(dirname(dir), ["clone", "-q", FW, dir]);
  return dir;
}

beforeAll(() => {
  scratch = tmp("ws-cfg-");
  globalCfg = join(scratch, "gitconfig");
  writeFileSync(globalCfg, "");
  STUB = join(scratch, "bin");
  mkdirSync(STUB);
  exe(
    join(STUB, "gh"),
    [
      "#!/usr/bin/env bash",
      'd="${FAKE_GH_DIR:?}"',
      'printf \'%s\\n\' "$*" >> "$d/calls"',
      'n=$(wc -l < "$d/calls" | tr -d " ")',
      '[ -f "$d/sleep" ] && sleep "$(cat "$d/sleep")"',
      '[ -f "$d/exit" ] && exit "$(cat "$d/exit")"',
      '[ -f "$d/sleep-$n" ] && sleep "$(cat "$d/sleep-$n")"',
      '[ -f "$d/exit-$n" ] && exit "$(cat "$d/exit-$n")"',
      'f="$d/resp-$n.json"; [ -f "$f" ] || f="$d/resp.json"',
      'cat "$f"',
      "",
    ].join("\n"),
  );
  // gitleaks runs `git -C <source> log -p -U0 <log-opts>`; so does this stub (the real scan is not the point here).
  exe(
    join(STUB, "gitleaks"),
    [
      "#!/usr/bin/env bash",
      'log="${FAKE_GL_LOG:-/dev/null}"',
      'printf \'%s\\n\' "$@" >> "$log"',
      'src=.; opts=""',
      'while [ $# -gt 0 ]; do case "$1" in --source) src=$2; shift 2 ;; --log-opts) opts=$2; shift 2 ;; *) shift ;; esac; done',
      "# shellcheck disable=SC2086",
      'git -C "$src" log -p -U0 $opts > /dev/null 2>&1 || exit 1',
      'exit "${FAKE_GL_EXIT:-0}"',
      "",
    ].join("\n"),
  );
  FW = makeFramework();
}, TIMEOUT);
afterAll(() => {
  for (const d of created.splice(0)) rmSync(d, { recursive: true, force: true });
});

// ---------- workspace and app ----------
function makeWorkspace(customer = "acme", app = APP_REPO, fw = FW): string {
  const dir = join(tmp("ws-ws-"), `ws-${customer}`);
  const r = spawnSync("bash", [join(fw, "scripts", "new-workspace.sh"), customer, app, dir], { env: cleanEnv(), encoding: "utf8" });
  if (r.status !== 0) throw new Error(`new-workspace failed: ${r.stdout}${r.stderr}`);
  const deny = readFileSync(join(dir, "deny.txt"), "utf8") + `deny ${DENY}\n`;
  commit(dir, { "tasks/1a/TASK_BRIEF.md": BRIEF, "deny.txt": deny }, "brief");
  return dir;
}
interface App {
  dir: string;
  base: string;
}
function makeApp(repo = APP_REPO, branch = BRANCH): App {
  const dir = join(tmp("ws-app-"), "shop");
  mkdirSync(dir);
  git(dir, ["init", "-q", "-b", "main"]);
  const base = commit(dir, { "README.md": "# Shop\n", ".github/workflows/ci.yml": PLAIN_CI }, "init");
  git(dir, ["remote", "add", "origin", `https://github.com/${repo}.git`]);
  git(dir, ["checkout", "-q", "-b", branch]);
  commit(dir, { "src/cart.ts": "export const cart: string[] = [];\n" }, "cart");
  return { dir, base };
}
const head = (a: App) => git(a.dir, ["rev-parse", "HEAD"]);

interface GateOpts {
  result?: string;
  app?: string;
  pr?: string;
  head?: string;
  ws?: string;
  lines?: string[]; // replaces the header lines
  tail?: string;
}
function gateText(want: string, o: GateOpts, h: string): string {
  const lines = o.lines ?? [`App-Repo: ${o.app ?? APP_REPO}`, `PR: ${o.pr ?? "7"}`, `Head: ${o.head ?? h}`, `Workspace: ${o.ws ?? "acme"}`];
  return [`Result: ${o.result ?? want}`, ...lines, "", o.tail ?? "Checked.", ""].join("\n");
}
/** Commits both gate files to the workspace's main (or `branch`), bound to the app's current head. */
function gates(ws: string, a: App, o: GateOpts = {}, rev: GateOpts = {}, extra: Record<string, string> = {}) {
  const h = head(a);
  commit(ws, { "specs/1a/security-gate.md": gateText("PASS", o, h), "specs/1a/review.md": gateText("APPROVE", { ...o, ...rev }, h) }, "gates", extra);
}
interface Pr {
  number?: unknown;
  state?: unknown;
  title?: unknown;
  body?: unknown;
  headSha?: unknown;
  ref?: unknown;
  headRepo?: unknown;
  baseRepo?: unknown;
  baseSha?: unknown;
}
function prJson(a: App, p: Pr = {}): string {
  const headRepo = p.headRepo === null ? null : { full_name: p.headRepo ?? APP_REPO };
  return JSON.stringify({
    number: p.number ?? 7,
    state: p.state ?? "open",
    title: p.title ?? "Cart",
    body: p.body === undefined ? "Adds the cart." : p.body,
    head: { sha: "headSha" in p ? p.headSha : head(a), ref: p.ref ?? BRANCH, repo: headRepo },
    base: { sha: p.baseSha ?? a.base, ref: "main", repo: { full_name: p.baseRepo ?? APP_REPO } },
  });
}
/** A fake-gh dir answering with `answers` (one per call; the last one repeats). */
function ghDir(...answers: string[]): string {
  const d = tmp("ws-gh-");
  answers.forEach((a, i) => writeFileSync(join(d, i === answers.length - 1 ? "resp.json" : `resp-${i + 1}.json`), a));
  return d;
}

// ---------- running ----------
type Script = "board.sh" | "lessons.sh" | "gate-check.sh" | "verify.sh";
interface Run {
  code: number | null;
  out: string;
}
interface RunOpts {
  cwd?: string;
  env?: Record<string, string>;
  fw?: string;
  path?: string;
  scriptPath?: string;
}
function run(script: Script, args: string[], o: RunOpts = {}): Run {
  const t = tmp("ws-run-");
  const env = cleanEnv({ TMPDIR: t, CI: "false", ...(o.env ?? {}) });
  if (o.path !== undefined) env.PATH = o.path;
  const r = spawnSync("bash", [o.scriptPath ?? join(o.fw ?? FW, "scripts", script), ...args], {
    cwd: o.cwd ?? scratch,
    env,
    encoding: "utf8",
    timeout: 240_000,
  });
  if (r.error) throw r.error;
  const out = `${r.stdout}${r.stderr}`;
  for (const v of PLANTED) expect(out.includes(v), `planted value printed by ${script}:\n${out}`).toBe(false);
  return { code: r.status, out };
}
const OPERATOR = "halit-op";
function gate(ws: string, a: App, gh: string, o: RunOpts & { pr?: string } = {}): Run {
  // GATE_OPERATOR: the operator's login, as gate-app.sh report sets it (task 6fix); not the app repo's owner here
  return run("gate-check.sh", ["--workspace", ws, "--app", a.dir, "--pr", o.pr ?? "7"], { ...o, env: { FAKE_GH_DIR: gh, GATE_OPERATOR: OPERATOR, ...(o.env ?? {}) } });
}
function verify(ws: string, a: App, o: RunOpts = {}): Run {
  return run("verify.sh", ["--workspace", ws, "--app", a.dir, "--no-db"], o);
}
const passLines = (r: Run) => r.out.split("\n").filter((l) => l.startsWith("  PASS  "));
const failLines = (r: Run) => r.out.split("\n").filter((l) => l.startsWith("  FAIL  "));
function expectGatePass(r: Run) {
  expect(r.code, r.out).toBe(0);
  expect(r.out.trimEnd().split("\n").at(-1), r.out).toBe("gate-check: PASS");
  expect(failLines(r), r.out).toEqual([]);
}
function expectGateFail(r: Run, ...parts: string[]) {
  expect(r.code, r.out).not.toBe(0);
  expect(r.out, r.out).not.toContain("gate-check: PASS");
  expect(r.out.trimEnd().split("\n").at(-1), r.out).toMatch(/^gate-check: FAIL/);
  for (const p of parts) expect(r.out, `expected "${p}" in:\n${r.out}`).toContain(p);
}
function expectVerifyFail(r: Run, ...parts: string[]) {
  expect(r.code, r.out).toBe(1);
  expect(r.out.trimEnd().split("\n").at(-1), r.out).toMatch(/^verify\.sh: FAIL /);
  for (const p of parts) expect(r.out, `expected "${p}" in:\n${r.out}`).toContain(p);
}
/** The current PATH (and the stubs) with `names` taken out (W5: a missing tool): a dir holding one of them is replaced
 * by a copy of links to its other commands. */
function pathWithout(...names: string[]): string {
  const out: string[] = [];
  for (const dir of [STUB, ...(process.env.PATH ?? "").split(delimiter)]) {
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    if (!entries.some((e) => names.includes(e))) {
      out.push(dir);
      continue;
    }
    const shadow = join(tmp("ws-path-"), "bin");
    mkdirSync(shadow);
    for (const e of entries) if (!names.includes(e)) symlinkSync(join(dir, e), join(shadow, e));
    out.push(shadow);
  }
  return out.join(delimiter);
}

describe("AC3 / W4: --workspace and --app", () => {
  it(
    "W4.1: --workspace or --app alone, an empty or '-x' value, or a flag twice is exit 2 in all four scripts, never single-repo mode",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      const gh = ghDir(prJson(a));
      const cases: string[][] = [
        ["--workspace", ws],
        ["--app", a.dir],
        ["--workspace", ws, "--app", ""],
        ["--workspace", "", "--app", a.dir],
        ["--workspace", ws, "--app", "-x"],
        ["--workspace", "-x", "--app", a.dir],
        ["--workspace", ws, "--workspace", ws, "--app", a.dir],
        ["--workspace", ws, "--app", a.dir, "--app", a.dir],
        ["--workspace", ws, "--app"],
      ];
      for (const s of ["board.sh", "lessons.sh", "verify.sh", "gate-check.sh"] as Script[]) {
        for (const c of cases) {
          const args = s === "gate-check.sh" ? [...c, "--pr", "7"] : c;
          const r = run(s, args, { cwd: ws, env: { FAKE_GH_DIR: gh } });
          expect(r.code, `${s} ${JSON.stringify(c)}:\n${r.out}`).toBe(2);
          expect(r.out).not.toMatch(/PASS/);
          expect(r.out).not.toContain("| Id |");
        }
      }
      // gate-check: --pr belongs to workspace mode, --base/--head/--branch to single-repo mode.
      for (const args of [
        ["--workspace", ws, "--app", a.dir],
        ["--pr", "7"],
        ["--workspace", ws, "--app", a.dir, "--pr", "x7"],
        ["--workspace", ws, "--app", a.dir, "--pr", "7", "--head", "HEAD"],
        ["--workspace", ws, "--app", a.dir, "--pr", "7", "--pr", "7"],
      ]) {
        const r = run("gate-check.sh", args, { cwd: ws, env: { FAKE_GH_DIR: gh } });
        expect(r.code, `${JSON.stringify(args)}:\n${r.out}`).toBe(2);
      }
      // verify.sh: the brief comes from the workspace, never --brief.
      expect(run("verify.sh", ["--workspace", ws, "--app", a.dir, "--brief", "x.md"]).code).toBe(2);
      expect(existsSync(join(gh, "calls"))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "W4.1: without the flags the four scripts print exactly what main's copies print (board, lessons, gate-check, verify)",
    () => {
      const old = tmp("ws-old-");
      mkdirSync(join(old, "scripts"));
      for (const s of ["board.sh", "lessons.sh", "gate-check.sh", "verify.sh", "db-lock.sh"]) {
        writeFileSync(join(old, "scripts", s), execFileSync("git", ["-C", ROOT, "show", `${MAIN_BEFORE}:scripts/${s}`]));
      }
      const both = (s: Script, args: string[], cwd: string, norm = (x: string) => x) => {
        const n = run(s, args, { cwd, scriptPath: join(ROOT, "scripts", s) });
        const o = run(s, args, { cwd, scriptPath: join(old, "scripts", s) });
        expect(norm(n.out)).toBe(norm(o.out));
        expect(n.code).toBe(o.code);
        return n;
      };
      // board.sh and lessons.sh on a tasks/ tree, and with a bad argument.
      const t = tmp("ws-tasks-");
      writeFiles(t, {
        "tasks/1/TASK_BRIEF.md": "# Task 1: One\n\n| State | DONE |\n| Owner role | x |\n",
        "tasks/2b/TASK_BRIEF.md": "# Task 2b: Two\n\n| State | NOPE |\n",
        "tasks/lessons.md": "## L1. A (open)\n## L2. B (fixed)\n", // the frozen archive
        "tasks/2b/lessons.md": "## L2b.1. C (open)\n## L2b.x. bad\n",
      });
      for (const s of ["board.sh", "lessons.sh"] as Script[]) {
        expect(both(s, [], t).out).toMatch(/\S/);
        both(s, ["x"], t);
        both(s, ["--help"], t);
      }
      // gate-check.sh on a single repo: a PASS and a FAIL.
      const r = join(tmp("ws-single-"), "r");
      mkdirSync(r);
      git(r, ["init", "-q", "-b", "main"]);
      commit(r, { "app/page.tsx": "export default 1;\n", "tasks/0/TASK_BRIEF.md": "# Task 0\n" }, "init");
      git(r, ["checkout", "-q", "-b", "ci/9x-demo"]);
      commit(r, { "app/page.tsx": "export default 2;\n" }, "code");
      commit(r, { "specs/9x/security-gate.md": "Result: PASS\n" }, "sec");
      expect(both("gate-check.sh", ["--base", "main"], r).out).toContain("specs/9x/review.md missing");
      const pass = commit(r, { "specs/9x/review.md": "Result: APPROVE\n" }, "rev");
      expect(both("gate-check.sh", ["--base", "main"], r).out).toContain("gate-check: PASS");
      commit(r, { "app/page.tsx": "export default 3;\n" }, "late code");
      expect(both("gate-check.sh", ["--base", "main"], r).out).toContain("gate-check: FAIL");
      // Round 3: --workspace, --app or --pr as the VALUE of a flag is single-repo mode with every argument kept
      // (here --head at the passing commit wins over the failing HEAD; a later flag repeats the earlier one).
      for (const args of [
        ["--branch", "--pr", "--branch", "ci/9x-demo", "--base", "main", "--head", pass],
        ["--base", "--workspace", "--base", "main", "--head", pass, "--branch", "ci/9x-demo"],
        ["--head", "--app", "--head", pass, "--base", "main"],
      ]) {
        const g = both("gate-check.sh", args, r);
        expect(g.out, JSON.stringify(args)).toContain("gate-check for task 9x (ci/9x-demo)");
        expect(g.out).toContain("gate-check: PASS");
      }
      const g = both("gate-check.sh", ["--base", "main", "--head", "HEAD", "--branch", "--pr"], r);
      expect(g.out).toContain("branch '--pr' doesn't match");
      expect(g.code).toBe(1);
      both("gate-check.sh", ["--bogus", "1"], r);
      // verify.sh on a single repo (no package.json, a migration, --no-db): only the log dir differs.
      const v = join(tmp("ws-single-"), "v");
      mkdirSync(v);
      git(v, ["init", "-q", "-b", "main"]);
      commit(v, { "qa-brief.md": "**Allowed paths**\n\n```\nsupabase/**\n```\n", "supabase/migrations/20260101000000_init.sql": "create table t (id int);\n" }, "init");
      git(v, ["checkout", "-q", "-b", "test/1-x"]);
      writeFiles(v, { "supabase/migrations/20260102000000_drop.sql": "drop table t;\n", "notes.txt": "x\n" });
      const norm = (x: string) => x.replace(/logs: \S+/g, "logs: <dir>");
      expect(both("verify.sh", ["--no-db", "--brief", "qa-brief.md"], v, norm).out).toMatch(/verify\.sh: FAIL/);
    },
    TIMEOUT,
  );

  it(
    "W4.2: swapped flags, one dir twice, an app inside the workspace, the framework as either dir, a workspace without WORKSPACE on main or with two app: lines: exit 2 in all four scripts",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      const gh = ghDir(prJson(a));
      const nested = join(ws, "app");
      mkdirSync(nested);
      git(nested, ["init", "-q", "-b", "main"]);
      git(nested, ["remote", "add", "origin", `https://github.com/${APP_REPO}.git`]);
      const plain = join(tmp("ws-plain-"), "p"); // a git repo without WORKSPACE
      mkdirSync(plain);
      git(plain, ["init", "-q", "-b", "main"]);
      commit(plain, { "README.md": "x\n" }, "init");
      const two = makeWorkspace("beta");
      commit(two, { WORKSPACE: `customer: beta\napp: ${APP_REPO}\napp: other/shop\n` }, "two app lines");
      const trailing = makeWorkspace("gamma");
      commit(trailing, { WORKSPACE: `customer: gamma\napp: ${APP_REPO} extra\n` }, "trailing text");
      const onlyWorktree = makeWorkspace("delta"); // WORKSPACE removed on main, still in the working tree
      git(onlyWorktree, ["rm", "-q", "--cached", "WORKSPACE"]);
      git(onlyWorktree, ["commit", "-q", "-m", "drop marker"]);
      const appWithMarker = makeApp();
      commit(appWithMarker.dir, { WORKSPACE: `customer: acme\napp: ${APP_REPO}\n` }, "marker");
      const cases: [string, string][] = [
        [a.dir, ws],
        [ws, ws],
        [ws, nested],
        [ws, FW],
        [FW, a.dir],
        [join(FW, "scripts"), a.dir],
        [plain, a.dir],
        [two, a.dir],
        [trailing, a.dir],
        [onlyWorktree, a.dir],
        [ws, appWithMarker.dir],
        [ws, join(a.dir, "src")],
      ];
      for (const s of ["board.sh", "lessons.sh", "verify.sh", "gate-check.sh"] as Script[]) {
        for (const [w, p] of cases) {
          const args = ["--workspace", w, "--app", p, ...(s === "gate-check.sh" ? ["--pr", "7"] : [])];
          const r = run(s, args, { env: { FAKE_GH_DIR: gh } });
          expect(r.code, `${s} ${w} ${p}:\n${r.out}`).toBe(2);
          expect(r.out).not.toMatch(/PASS/);
        }
      }
      expect(existsSync(join(gh, "calls"))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "W4.3: an app clone whose origin is another repo, missing, not github.com, with a different push URL or rewritten by insteadOf: exit 1 in all four scripts",
    () => {
      const ws = makeWorkspace();
      const variants: ((d: string) => void)[] = [
        (d) => git(d, ["remote", "set-url", "origin", "https://github.com/acme-co/other.git"]),
        (d) => git(d, ["remote", "remove", "origin"]),
        (d) => git(d, ["remote", "set-url", "origin", "https://gitlab.com/acme-co/shop.git"]),
        (d) => git(d, ["remote", "set-url", "--push", "origin", "git@github.com:evil/shop.git"]),
        (d) => git(d, ["config", "url.https://github.com/evil/.insteadOf", "https://github.com/acme-co/"]),
      ];
      for (const change of variants) {
        const a = makeApp();
        change(a.dir);
        const gh = ghDir(prJson(a));
        for (const s of ["board.sh", "lessons.sh", "verify.sh", "gate-check.sh"] as Script[]) {
          const args = ["--workspace", ws, "--app", a.dir, ...(s === "gate-check.sh" ? ["--pr", "7"] : [])];
          const r = run(s, args, { env: { FAKE_GH_DIR: gh } });
          expect(r.code, `${s}:\n${r.out}`).toBe(1);
          expect(r.out).not.toMatch(/PASS/);
        }
        expect(existsSync(join(gh, "calls"))).toBe(false);
      }
      // The accepted forms: https with or without .git, ssh, ssh://, any case.
      for (const url of [`https://github.com/${APP_REPO}`, `git@github.com:${APP_REPO}.git`, `ssh://git@github.com/ACME-co/Shop.git`]) {
        const a = makeApp();
        git(a.dir, ["remote", "set-url", "origin", url]);
        expect(run("board.sh", ["--workspace", ws, "--app", a.dir]).code, url).toBe(0);
      }
    },
    TIMEOUT,
  );

  it(
    "W4.6/W1.3: board.sh and lessons.sh read the workspace's main only (working-tree and side-branch notes unseen, a symlinked brief reported, not followed) and change nothing anywhere",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      commit(ws, {
        "tasks/2/TASK_BRIEF.md": "# Task 2: $(touch pwned) `id`\n\n| State | BACKLOG |\n| Owner role | x |\n",
        "tasks/2/lessons.md": "## L2.1. Main lesson (open)\n",
      }, "main notes");
      const outside = join(tmp("ws-out-"), "SECRET.md");
      writeFileSync(outside, "# Task 9: outside the workspace\n\n| State | DONE |\n");
      symlinkSync(outside, join(ws, "tasks", "9"));
      mkdirSync(join(ws, "tasks", "8"));
      symlinkSync(outside, join(ws, "tasks", "8", "TASK_BRIEF.md"));
      git(ws, ["add", "-A"]);
      git(ws, ["commit", "-q", "-m", "symlinks"]);
      git(ws, ["checkout", "-q", "-b", "side"]);
      commit(ws, { "tasks/3/TASK_BRIEF.md": "# Task 3: Side only\n\n| State | DONE |\n", "tasks/3/lessons.md": "## L3.1. Side lesson (open)\n" }, "side");
      git(ws, ["checkout", "-q", "main"]);
      writeFiles(ws, { "tasks/4/TASK_BRIEF.md": "# Task 4: Worktree only\n\n| State | DONE |\n", "tasks/4/lessons.md": "## L4.1. Worktree lesson (open)\n" });
      const status = () => [FW, ws, a.dir].map((d) => git(d, ["status", "--porcelain", "--ignored"]));
      const before = status();
      const b = run("board.sh", ["--workspace", ws, "--app", a.dir], { cwd: FW });
      expect(b.code, b.out).toBe(1);
      expect(b.out).toContain("| 1a | Cart | IN_PROGRESS | backend-dev |");
      expect(b.out).toContain("| 2 | $(touch pwned) `id` | BACKLOG | x |");
      expect(b.out).toContain("board.sh: tasks/8/TASK_BRIEF.md: is a symlink or not a regular file on workspace main, not read");
      for (const unseen of ["Side only", "Worktree only", "outside the workspace"]) expect(b.out).not.toContain(unseen);
      const l = run("lessons.sh", ["--workspace", ws, "--app", a.dir], { cwd: FW });
      expect(l.code, l.out).toBe(0);
      expect(l.out).toContain("L2.1 tasks/2/lessons.md: Main lesson (open)");
      for (const unseen of ["Side lesson", "Worktree lesson"]) expect(l.out).not.toContain(unseen);
      expect(status()).toEqual(before);
      for (const d of [FW, ws, a.dir, scratch]) expect(existsSync(join(d, "pwned"))).toBe(false);
    },
    TIMEOUT,
  );
  it(
    "W5: board.sh and lessons.sh with git missing from PATH, without the framework's scripts/lib/workspace.sh, or with a workspace main whose tasks/ can't be read: no table, non-zero",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      for (const s of ["board.sh", "lessons.sh"] as Script[]) {
        const r = run(s, ["--workspace", ws, "--app", a.dir], { path: pathWithout("git") });
        expect(r.code, r.out).toBe(1);
        expect(r.out).not.toMatch(/\| Id \||open \(/);
      }
      // An exported copy (no scripts/lib/workspace.sh) has no workspace mode: a usage error, never single-repo mode.
      const bare = join(tmp("ws-bare-"), "scripts");
      mkdirSync(bare);
      for (const s of ["board.sh", "lessons.sh"] as Script[]) {
        cpSync(join(FW, "scripts", s), join(bare, s));
        const r = run(s, ["--workspace", ws, "--app", a.dir], { scriptPath: join(bare, s), cwd: ROOT });
        expect(r.code, r.out).toBe(2);
        expect(r.out).toContain("workspace mode needs the framework's scripts/lib/workspace.sh");
      }
      // tasks/ on main is a file, not a folder: nothing to list, and that is said.
      commit(ws, { "tasks/README.md": null, "tasks/decisions/README.md": null, "tasks/1a/TASK_BRIEF.md": null }, "no tasks dir");
      commit(ws, { tasks: "not a folder\n" }, "tasks as a file");
      const r = run("board.sh", ["--workspace", ws, "--app", a.dir]);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("board.sh: the workspace's main has no tasks/ directory");
    },
    TIMEOUT,
  );
});

describe("AC4: gate-check in workspace mode", () => {
  it(
    "AC4: gate files on the workspace's main bound to the app repo, PR number, head SHA and workspace PASS; the API is asked about the app: repo",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      gates(ws, a, {}, { lines: [`Workspace: acme`, `Head: ${head(a).toUpperCase()}`, `PR: 7`, `App-Repo: ACME-co/shop`] });
      const gh = ghDir(prJson(a));
      const r = gate(ws, a, gh);
      expectGatePass(r);
      expect(passLines(r)).toEqual([
        "  PASS  the framework checkout is a clean origin/main",
        `  PASS  PR read from GitHub: open, in the workspace's app repo, not from a fork, head ${head(a)}`,
        "  PASS  specs/1a/security-gate.md: PASS (bound to this app repo, PR, head commit and workspace)",
        "  PASS  specs/1a/review.md: APPROVE (bound to this app repo, PR, head commit and workspace)",
        "  PASS  leak check: the PR's commits, branch, title and body hold nothing of the person's side",
        "  PASS  dependency change: none (no npm, yarn, pnpm or bun manifest, lockfile or config file, nothing under node_modules)",
        "  PASS  destructive change: none (no file deleted, emptied or retyped, no symlink or submodule changed; no DROP, TRUNCATE, DELETE, MERGE, UPDATE, upsert or ALTER ... RENAME/TYPE in a changed .sql file)",
        "  PASS  merge-gate spoofing: no workflow at the head can report merge-gate",
        "  PASS  the PR's head, title and body are unchanged since the check started",
      ]);
      expect(readFileSync(join(gh, "calls"), "utf8")).toBe(`api repos/${APP_REPO}/pulls/7\napi repos/${APP_REPO}/pulls/7\n`);
    },
    TIMEOUT,
  );

  it(
    "W2.10, Z2 (c) (6d-1b, 6fix): a PR that changes an npm manifest, lockfile or .npmrc anywhere needs the customer's risky-approved label (never the operator's) added after GitHub's last push time; the API is asked for pushes, label events and labels",
    () => {
      const owner = APP_REPO.split("/")[0];
      const lab = (login: string, at: string, type = "User") => JSON.stringify({ event: "labeled", label: { name: "risky-approved" }, actor: { login, type }, created_at: at });
      const pushes = (h: string, at = "2026-12-07T10:00:00Z") => JSON.stringify([{ after: h, timestamp: at }]);
      const cases: [Record<string, string>, string, string, string, string][] = [
        [{ "package.json": "{}\n" }, lab(owner, "2026-12-07T10:05:00Z"), "risky-approved\n", "", "PASS  dependency change (package.json and maybe more): risky-approved by the customer after the last push"],
        [{ "web/.npmrc": "x=1\n" }, lab(owner, "2026-12-07T10:05:00Z"), "risky-approved\n", "", "PASS  dependency change (.npmrc and maybe more)"],
        [{ "a/b/pnpm-lock.yaml": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (pnpm-lock.yaml and maybe more) needs the customer's risky-approved label, added after the last push: risky-approved is not on the PR now"],
        [{ "package-lock.json": "{}\n" }, lab("dev1", "2026-12-07T10:05:00Z"), "risky-approved\n", "", "PASS  dependency change (package-lock.json and maybe more): risky-approved by the customer"], // a person of the customer's team
        [{ "package-lock.json": "{}\n" }, lab(OPERATOR, "2026-12-07T10:05:00Z"), "risky-approved\n", "", "risky-approved was added by the operator, which never counts: only the customer approves their own work"],
        [{ "package-lock.json": "{}\n" }, lab(owner, "2026-12-07T10:05:00Z", "Bot"), "risky-approved\n", "", "risky-approved was not added by the customer"],
        [{ "npm-shrinkwrap.json": "{}\n" }, lab(owner, "2026-12-07T09:00:00Z"), "risky-approved\n", "", "risky-approved was added before the last push, or removed afterwards: the customer adds it again"],
        [{ "yarn.lock": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "risky-approved\n", "other", "the newest push to the PR's branch is not the PR's head"],
        // round 6: a folder git would quote (non-ASCII, a tab), any case, the other package managers' files, node_modules
        [{ "pkgs/\u00e9/package.json": "{}\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (package.json and maybe more) needs the customer's"],
        [{ "a\tb/x/package-lock.json": "{}\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (package-lock.json and maybe more)"],
        [{ "packages/x/Package.json": "{}\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (package.json and maybe more)"],
        [{ ".NPMRC": "x=1\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (.npmrc and maybe more)"],
        [{ ".yarnrc.yml": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (.yarnrc.yml and maybe more)"],
        [{ ".yarnrc": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (.yarnrc and maybe more)"],
        [{ ".pnpmfile.cjs": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (.pnpmfile.cjs and maybe more)"],
        [{ "pnpm-workspace.yaml": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (pnpm-workspace.yaml and maybe more)"],
        [{ "bun.lock": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (bun.lock and maybe more)"],
        [{ "BUN.LOCKB": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (bun.lockb and maybe more)"],
        [{ "src/Node_Modules/evil/index.js": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "risky-approved\n", "", "PASS  dependency change (node_modules and maybe more)"],
        [{ "node_modules": "../vendor\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (node_modules and maybe more)"],
        [{ ".yarn/plugins/x.cjs": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (.yarn and maybe more)"],
        [{ ".pnp.cjs": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (.pnp.cjs and maybe more)"],
        [{ "bunfig.toml": "x\n" }, lab(owner, "2026-12-07T10:05:00Z"), "", "", "FAIL  dependency change (bunfig.toml and maybe more)"],
        [{ "yarn.lock": "x\n" }, "{not json", "risky-approved\n", "", "FAIL  dependency change: GitHub's pushes, label events or labels can't be read (approval exit 2)"],
      ];
      for (const [files, events, labels, other, want] of cases) {
        const ws = makeWorkspace();
        const a = makeApp();
        commit(a.dir, files, "deps");
        gates(ws, a);
        const h = head(a);
        const gh = ghDir(prJson(a), pushes(other ? "f".repeat(40) : h), events + "\n", labels, prJson(a));
        const r = gate(ws, a, gh);
        expect(r.out).toContain(want);
        if (want.startsWith("PASS")) expectGatePass(r);
        else expect(r.code, r.out).toBe(1);
        expect(readFileSync(join(gh, "calls"), "utf8")).toBe([
          `api repos/${APP_REPO}/pulls/7`,
          `api repos/${APP_REPO}/activity?ref=refs/heads/${BRANCH}&per_page=100`,
          `api --paginate repos/${APP_REPO}/issues/7/events?per_page=100 --jq .[]`,
          `api --paginate repos/${APP_REPO}/issues/7/labels?per_page=100 --jq .[].name`,
          `api repos/${APP_REPO}/pulls/7`, "",
        ].join("\n"));
      }
    },
    TIMEOUT,
  );

  it(
    "6fix (answer 4): a PR that deletes a file or adds destructive SQL needs the customer's destructive-approved label (never the operator's); a rename, safe SQL or a DROP in a comment don't",
    () => {
      const owner = APP_REPO.split("/")[0];
      const lab = (login: string, at: string, name = "destructive-approved") => JSON.stringify({ event: "labeled", label: { name }, actor: { login, type: "User" }, created_at: at });
      const pushes = (h: string) => JSON.stringify([{ after: h, timestamp: "2026-12-07T10:00:00Z" }]);
      const NONE = "  PASS  destructive change: none (no file deleted, emptied or retyped, no symlink or submodule changed; no DROP, TRUNCATE, DELETE, MERGE, UPDATE, upsert or ALTER ... RENAME/TYPE in a changed .sql file)";
      const cases: [Record<string, string | null>, string, string, string][] = [
        [{ "README.md": null }, lab("acme-dev", "2026-12-07T10:05:00Z"), "destructive-approved\n", "PASS  destructive change (a deleted file): destructive-approved by the customer after the last push"],
        [{ "README.md": null }, lab(OPERATOR, "2026-12-07T10:05:00Z"), "destructive-approved\n", "FAIL  destructive change (a deleted file) needs the customer's destructive-approved label, added after the last push: destructive-approved was added by the operator, which never counts"],
        [{ "README.md": null }, lab(owner, "2026-12-07T10:05:00Z", "risky-approved"), "risky-approved\n", "FAIL  destructive change (a deleted file) needs the customer's destructive-approved label, added after the last push: destructive-approved is not on the PR now"],
        [{ "db/m1.sql": "alter table todos drop column title;\n" }, lab(owner, "2026-12-07T09:00:00Z"), "destructive-approved\n", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label, added after the last push: destructive-approved was added before the last push"],
        [{ "db/M2.SQL": "Delete  From todos;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's"],
        [{ "db/m3.sql": "TRUNCATE todos;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs"],
        // gate round 2 (security M1, review R2-1): forms a line-by-line scan missed
        [{ "db/m4.sql": "DELETE\nFROM todos;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m5.sql": "DELETE/**/FROM todos;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m6.sql": "select '--'; delete from todos;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m7.sql": "insert into t values ('--'); drop table users;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m8.sql": "ALTER TABLE todos\nRENAME TO old_todos;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m9.sql": "UPDATE users SET email = NULL;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m10.sql": "alter table t alter column c type int;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m11.sql": "select '/*'; delete /* x */ from users; -- */\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        // gate round 3: upserts, MERGE, a quoted name touching a keyword, ALTER ATTRIBUTE ... TYPE, escapes before EXECUTE
        [{ "db/m12.sql": "insert into t values (1) on conflict (id) do update set v = 1;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m13.sql": "merge into t using s on t.id = s.id when matched then delete;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m14.sql": "alter table t alter column\"c\"type text using null;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m15.sql": "alter type ty alter attribute a type text cascade;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m16.sql": "do $$ begin execute E'\\x64rop table t'; end $$;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        // gate round 4: a name ending in "on" before UPDATE in a function body, "" and U& names, lo_unlink
        [{ "db/m17.sql": "create view cascade as select * from users;\ndo $$ begin set local enable_seqscan = on; update cascade set email = null; end $$;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m18.sql": "alter table t alter column \"a\"\"b\" type text;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m19.sql": "alter table t alter column U&\"c\" type text;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m20.sql": "select lo_unlink(oid) from pg_largeobject_metadata;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        // gate round 5: escapes in a DO body or a function body, other large-object writes
        [{ "db/m21.sql": "do E'begin \\x64elete from cascade; end';\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m22.sql": "do U&'begin \\0064elete from cascade; end';\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m23.sql": "create function f() returns void language sql as E'\\x64elete from cascade';\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m24.sql": "select lo_truncate(lo_open(1, 131072), 0);\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m25.sql": "copy t from program 'sh /tmp/x';\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m26.sql": "copy (select 'x') to '/var/lib/postgresql/data/PG_VERSION';\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m27.sql": "copy t to $$/tmp/x$$;\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m28.sql": "copy t to e'/tmp/x';\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "db/m29.sql": "copy t to'/tmp/x';\n" }, "", "", "FAIL  destructive change (a .sql statement that deletes or rewrites data) needs the customer's destructive-approved label"],
        [{ "README.md": "" }, "", "", "FAIL  destructive change (an emptied file) needs the customer's destructive-approved label"],
      ];
      for (const [files, events, labels, want] of cases) {
        const ws = makeWorkspace();
        const a = makeApp();
        commit(a.dir, files, "change");
        gates(ws, a);
        const h = head(a);
        const r = gate(ws, a, ghDir(prJson(a), pushes(h), events + "\n", labels, prJson(a)));
        expect(r.out).toContain(want);
        if (want.startsWith("PASS")) expectGatePass(r);
        else expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("PASS  dependency change: none");
      }
      for (const files of [{ "README.md": null, "docs/README.md": "# Shop\n" }, { "db/ok.sql": "create table t (id int); -- drop it later\ninsert into t values (1);\n" }, { "src/dropdown.ts": "export const dropdown = 1;\n" },
        { "db/fk.sql": "/* drop table x */ create table t (a int references u(id) on update set null on delete cascade, b int references u(id) on update cascade on delete set null, c int references u(id) on delete cascade on update set null);\ngrant select, update, delete on t to authenticated;\ncreate policy p on t for update using (true);\n" }] as Record<string, string | null>[]) {
        const ws = makeWorkspace();
        const a = makeApp();
        commit(a.dir, files, "safe");
        gates(ws, a);
        const r = gate(ws, a, ghDir(prJson(a), prJson(a)));
        expectGatePass(r);
        expect(passLines(r)).toContain(NONE);
      }
      // a .sql path that is a symlink (git follows nothing: its blob is the link's target path), a renamed .sql file,
      // and a file turned into a symlink (type change) need the label too
      const odd: [(d: string) => void, string, boolean?][] = [
        [(d) => { writeFileSync(join(d, "notes.txt"), "drop table users;\n"); symlinkSync("../notes.txt", join(d, "db", "005.sql")); }, "a changed symlink or submodule"],
        [(d) => { git(d, ["mv", "db/base.sql", "db/base.sql.bak"]); }, "a renamed .sql file"],
        [(d) => { rmSync(join(d, "src", "cart.ts")); symlinkSync("../README.md", join(d, "src", "cart.ts")); }, "a file whose type changed"],
        // gate round 3: the .sql symlink was already on the base; the PR changes only the file it points to
        [(d) => { writeFileSync(join(d, "db", "target.txt"), "drop table users;\n"); }, "a .sql path in the repo that is not a regular file"],
        // gate round 6: git attributes that change the checkout (UTF-7), added by the PR or already on the base
        [(d) => { writeFileSync(join(d, ".gitattributes"), "*.sql working-tree-encoding=UTF-7\n"); }, "a changed .gitattributes file"],
        [(d) => { writeFileSync(join(d, "db", "base.sql"), "create table t (id int);\ncreate table u (id int);\n"); }, "a .sql file that git converts on checkout", true],
        // gate round 4: a symlink that is not .sql (a migrations folder) pointed elsewhere
        [(d) => { unlinkSync(join(d, "migrations")); symlinkSync("src", join(d, "migrations")); }, "a changed symlink or submodule"],
      ];
      for (const [change, why, attrOnBase] of odd) {
        const ws = makeWorkspace();
        const a = makeApp();
        if (attrOnBase) writeFileSync(join(a.dir, ".gitattributes"), "*.sql ident\n");
        commit(a.dir, { "db/base.sql": "create table t (id int);\n", "db/target.txt": "select 1;\n" }, "base sql");
        symlinkSync("target.txt", join(a.dir, "db", "006.sql"));
        symlinkSync("db", join(a.dir, "migrations"));
        commit(a.dir, {}, "a .sql symlink");
        a.base = head(a);
        change(a.dir);
        commit(a.dir, {}, "odd");
        gates(ws, a);
        const r = gate(ws, a, ghDir(prJson(a), pushes(head(a)), "\n", "", prJson(a)));
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain(`FAIL  destructive change (${why}) needs the customer's destructive-approved label`);
      }
    },
    TIMEOUT,
  );

  it(
    "W2.10 (6d-1b): a dependency change with a PR branch name that can't go in a query, or gh failing or silent on the label reads: FAIL, never PASS",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      commit(a.dir, { "package.json": "{}\n" }, "deps");
      gates(ws, a);
      const odd = gate(ws, a, ghDir(prJson(a, { ref: "feat/1a-cart&x=1" }), prJson(a, { ref: "feat/1a-cart&x=1" })));
      expect(odd.code, odd.out).toBe(1);
      expect(failLines(odd)).toContain("  FAIL  dependency change: the PR's branch name can't be used in a query");
      const dead = gate(ws, a, ghDir(prJson(a), "[]", "", "", prJson(a)), { env: { GH_API_TIMEOUT: "0" } });
      expect(dead.code, dead.out).toBe(1);
      expect(dead.out).toContain("GH_API_TIMEOUT is not a number of seconds from 1 to 3600");
      const noOp = gate(ws, a, ghDir(prJson(a), "[]", "", "", prJson(a)), { env: { GATE_OPERATOR: "" } });
      expect(noOp.code, noOp.out).toBe(1);
      expect(failLines(noOp)).toContain("  FAIL  dependency change: GATE_OPERATOR (the operator's GitHub login) is not set, so the customer's approval can't be told apart (run it through gate-app.sh report)");
      const none = gate(ws, a, ghDir(prJson(a), "[]", "", "", prJson(a)));
      expect(none.code, none.out).toBe(1);
      expect(none.out).toContain("GitHub lists no push to the PR's branch");
      for (const n of [2, 3, 4]) {
        const g = ghDir(prJson(a), "[]", "", "", prJson(a));
        writeFileSync(join(g, `exit-${n}`), "4");
        const r = gate(ws, a, g);
        expect(r.code, r.out).toBe(1);
        expect(failLines(r)).toContain("  FAIL  dependency change: could not read the PR's labels, label events or pushes from GitHub (gh exit 4)");
      }
      const s = ghDir(prJson(a), "[]", "", "", prJson(a));
      writeFileSync(join(s, "sleep-3"), "5");
      const late = gate(ws, a, s, { env: { GH_API_TIMEOUT: "1" } });
      expect(late.code, late.out).toBe(1);
      expect(failLines(late)).toContain("  FAIL  dependency change: no answer from GitHub within 1 s");
    },
    TIMEOUT,
  );

  it(
    "W2.1: a gate for HEAD~1, an abbreviated Head, two Head: lines, a missing, unknown or late field, Result: not first, or a gate commit dated in the future: FAIL",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      const older = head(a);
      commit(a.dir, { "src/cart.ts": "export const cart: string[] = ['x'];\n" }, "more");
      const h = head(a);
      const gh = ghDir(prJson(a));
      const variants: [GateOpts, string][] = [
        [{ head: older }, "Head is not the PR's current head"],
        [{ head: h.slice(0, 12) }, "Head is not a full 40-hex commit id"],
        [{ lines: [`App-Repo: ${APP_REPO}`, "PR: 7", `Head: ${h}`, `Head: ${older}`, "Workspace: acme"] }, "header field Head given twice"],
        [{ lines: [`App-Repo: ${APP_REPO}`, "PR: 7", "Workspace: acme"] }, "header field Head missing"],
        [{ lines: [`App-Repo: ${APP_REPO}`, "PR: 7", `Head: ${h}`, "Workspace: acme", "Reviewer: x"] }, "unknown header field on line 6"],
        [{ lines: [`App-Repo: ${APP_REPO}`, "PR: 7", `Head: ${h}`, "Workspace: acme", "head: x"] }, "unknown header field on line 6"],
        [{ lines: [`App-Repo: ${APP_REPO}`, "PR: 7", `Head: ${h}`, "Workspace: acme"], tail: `Later:\nHead: ${older}` }, "a header field outside the header"],
        [{ lines: [`App-Repo:${APP_REPO}`, "PR: 7", `Head: ${h}`, "Workspace: acme"] }, "header line 2 is not '<Field>: <value>'"],
        // Round 2 (review 1): an empty value or one of the wrong shape FAILs; its binding is never skipped.
        [{ app: "" }, "App-Repo is not '<owner>/<repo>'"],
        [{ pr: "" }, "PR is not a PR number"],
        [{ head: "" }, "Head is not a full 40-hex commit id"],
        [{ ws: "" }, "Workspace is not a customer id"],
        [{ lines: ["App-Repo: ", "PR: ", "Head: ", "Workspace: "] }, "App-Repo is not '<owner>/<repo>'; PR is not a PR number; Head is not a full 40-hex commit id; Workspace is not a customer id"],
        [{ app: `${APP_REPO}/x`, pr: "07", ws: "Acme" }, "App-Repo is not '<owner>/<repo>'; PR is not a PR number; Workspace is not a customer id"],
      ];
      for (const [o, msg] of variants) {
        gates(ws, a, o);
        expectGateFail(gate(ws, a, gh), `  FAIL  specs/1a/security-gate.md: `, msg);
      }
      // Result: not on line 1.
      commit(ws, { "specs/1a/security-gate.md": `\n${gateText("PASS", {}, h)}` }, "blank first");
      expectGateFail(gate(ws, a, gh), "first line is not 'Result: PASS'");
      // A gate for the older head, committed with dates in the future, is still for the older head.
      gates(ws, a, { head: older }, {}, { GIT_AUTHOR_DATE: "@4102444800 +0000", GIT_COMMITTER_DATE: "@4102444800 +0000" });
      expectGateFail(gate(ws, a, gh), "Head is not the PR's current head");
      gates(ws, a);
      expectGatePass(gate(ws, a, gh));
    },
    TIMEOUT,
  );

  it(
    "W2.2: the PR's head moves between the first API read and the re-read after the checks: FAIL",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      gates(ws, a);
      const first = prJson(a);
      const moved = prJson(a, { headSha: "0123456789abcdef0123456789abcdef01234567" });
      const r = gate(ws, a, ghDir(first, moved));
      expectGateFail(r, "  FAIL  the PR's head moved while it was checked: run the gate again");
      expect(r.out).toContain("  PASS  specs/1a/security-gate.md: PASS");
      // Round 2 (security S1): the title or body changes after leak-check scanned them.
      for (const change of [{ body: `Now with ${DENY}.` }, { title: "Cart (edited)" }]) {
        const later = gate(ws, a, ghDir(first, prJson(a, change)));
        expectGateFail(later, "  FAIL  the PR's title or body changed while it was checked: run the gate again");
        expect(later.out).toContain("  PASS  leak check: the PR's commits, branch, title and body hold nothing of the person's side");
      }
    },
    TIMEOUT,
  );

  it(
    "W2.3: a gate for another repo, workspace B's gate copied into A, a PR in another repo, a fork PR or one whose head repo is gone: FAIL",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      const gh = ghDir(prJson(a));
      gates(ws, a, { app: "acme-co/other" });
      expectGateFail(gate(ws, a, gh), "App-Repo is not the workspace's app repo");
      // Workspace beta gated the same app; its gate file, copied into acme's workspace, names beta.
      const beta = makeWorkspace("beta");
      gates(beta, a, { ws: "beta" });
      commit(ws, { "specs/1a/security-gate.md": readFileSync(join(beta, "specs/1a/security-gate.md"), "utf8") }, "copied");
      expectGateFail(gate(ws, a, gh), "Workspace is not this workspace");
      gates(ws, a);
      expectGatePass(gate(ws, a, gh));
      expectGateFail(gate(ws, a, ghDir(prJson(a, { baseRepo: "acme-co/other", headRepo: "acme-co/other" }))), "the PR is not in the app repo the workspace names");
      expectGateFail(gate(ws, a, ghDir(prJson(a, { headRepo: "mallory/shop" }))), "the PR comes from a fork");
      expectGateFail(gate(ws, a, ghDir(prJson(a, { headRepo: null }))), "the PR comes from a fork (or its head repo is gone)");
    },
    TIMEOUT,
  );

  it(
    "W2.4: a gate with PR: 7 checked for PR 8, and an answer for another number: FAIL; the API path comes from the workspace's app: line, never the gate file",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      gates(ws, a, { app: "evil/elsewhere" });
      const gh8 = ghDir(prJson(a, { number: 8 }));
      const r = gate(ws, a, gh8, { pr: "8" });
      expectGateFail(r, "PR is not this PR's number", "App-Repo is not the workspace's app repo");
      expect(readFileSync(join(gh8, "calls"), "utf8").split("\n")[0]).toBe(`api repos/${APP_REPO}/pulls/8`);
      gates(ws, a);
      expectGateFail(gate(ws, a, ghDir(prJson(a, { number: 9 }))), "GitHub answered for another PR number");
    },
    TIMEOUT,
  );

  it(
    "W2.5: a PASS only in the workspace's working tree or on a side branch, with a FAIL or nothing on main: FAIL",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      const gh = ghDir(prJson(a));
      expectGateFail(gate(ws, a, gh), "  FAIL  specs/1a/security-gate.md on the workspace's main: missing");
      git(ws, ["checkout", "-q", "-b", "gates"]);
      gates(ws, a);
      git(ws, ["checkout", "-q", "main"]);
      expectGateFail(gate(ws, a, gh), "specs/1a/review.md on the workspace's main: missing");
      gates(ws, a, { result: "FAIL" });
      writeFiles(ws, { "specs/1a/security-gate.md": gateText("PASS", {}, head(a)) }); // uncommitted PASS
      expectGateFail(gate(ws, a, gh), "specs/1a/security-gate.md: first line is not 'Result: PASS'");
    },
    TIMEOUT,
  );

  it(
    "W1.3: a gate file or deny.txt committed on the workspace's main as a symlink to a PASS file: FAIL, never followed",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      const gh = ghDir(prJson(a));
      gates(ws, a);
      const outside = join(tmp("ws-out-"), "pass.md");
      writeFileSync(outside, gateText("PASS", {}, head(a)));
      rmSync(join(ws, "specs/1a/security-gate.md"));
      symlinkSync(outside, join(ws, "specs/1a/security-gate.md"));
      commit(ws, {}, "symlinked gate");
      expectGateFail(gate(ws, a, gh), "  FAIL  specs/1a/security-gate.md on the workspace's main: is a symlink, not read");
      gates(ws, a);
      rmSync(join(ws, "deny.txt"));
      symlinkSync("/dev/null", join(ws, "deny.txt"));
      commit(ws, {}, "symlinked deny list");
      expectGateFail(gate(ws, a, gh), "leak check: deny.txt on the workspace's main: is a symlink, not read");
    },
    TIMEOUT,
  );

  it(
    "W2.6: gate-check run from a framework checkout with an extra commit, a changed scripts/lib file or an untracked file under scripts/: FAIL",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      gates(ws, a);
      const gh = ghDir(prJson(a));
      const extra = cloneFramework();
      commit(extra, { "notes.txt": "x\n" }, "extra");
      expectGateFail(gate(ws, a, gh, { fw: extra }), "the framework checkout is not at origin/main");
      const dirty = cloneFramework();
      writeFileSync(join(dirty, "scripts/lib/scan.mjs"), readFileSync(join(dirty, "scripts/lib/scan.mjs"), "utf8") + "\n// changed\n");
      expectGateFail(gate(ws, a, gh, { fw: dirty }), "the framework checkout has changes under scripts/");
      const untracked = cloneFramework();
      writeFileSync(join(untracked, "scripts/lib/extra.mjs"), "export {};\n");
      expectGateFail(gate(ws, a, gh, { fw: untracked }), "the framework checkout has untracked files under scripts/");
      // The person's git-ignored checks.local.txt is allowed.
      const local = cloneFramework();
      writeFileSync(join(local, "scripts/template/checks.local.txt"), "# none\n");
      expectGatePass(gate(ws, a, gh, { fw: local }));
    },
    TIMEOUT,
  );

  it(
    "W2.7: gh exiting 1, non-JSON, {}, head.sha null, a closed PR, or gh, node or git missing from PATH: FAIL, no PASS line",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      gates(ws, a);
      const failing = ghDir(prJson(a));
      writeFileSync(join(failing, "exit"), "1");
      expectGateFail(gate(ws, a, failing), "  FAIL  could not read the PR from GitHub (gh exit 1)");
      expectGateFail(gate(ws, a, ghDir("<html>rate limited</html>")), "the answer is not JSON");
      expectGateFail(gate(ws, a, ghDir("{}")), "number is missing or malformed");
      expectGateFail(gate(ws, a, ghDir(prJson(a, { headSha: null }))), "head.sha is missing or malformed");
      expectGateFail(gate(ws, a, ghDir(prJson(a, { state: "closed" }))), "the PR is not open");
      // Round 2 (security S4): a gh that never answers is stopped after GH_API_TIMEOUT seconds; a bad value FAILs.
      const slow = ghDir(prJson(a));
      writeFileSync(join(slow, "sleep"), "60");
      const t0 = Date.now();
      expectGateFail(gate(ws, a, slow, { env: { GH_API_TIMEOUT: "1" } }), "  FAIL  no answer from GitHub within 1 s");
      expect(Date.now() - t0).toBeLessThan(30_000);
      expectGateFail(gate(ws, a, ghDir(prJson(a)), { env: { GH_API_TIMEOUT: "x" } }), "GH_API_TIMEOUT is not a number of seconds");
      const gh = ghDir(prJson(a));
      for (const tool of ["gh", "node"]) {
        const r = gate(ws, a, gh, { path: pathWithout(tool) });
        expectGateFail(r, `${tool} not found on PATH (required in workspace mode)`);
        expect(passLines(r)).toEqual([]);
      }
      const r = gate(ws, a, gh, { path: pathWithout("git") });
      expect(r.code).not.toBe(0);
      expect(r.out).not.toMatch(/PASS/);
      expect(existsSync(join(gh, "calls"))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "W2.8: app workflows with a merge-gate job, checks: write, environment: merge-gate, our gate.yml unchanged since the base, or our drift.yml: FAIL; plain CI with permissions PASSes",
    () => {
      const bad: Record<string, string>[] = [
        { ".github/workflows/x.yml": "on: [push]\npermissions: {}\njobs:\n  merge-gate:\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n" },
        { ".github/workflows/x.yml": "on: [push]\npermissions:\n  checks: write\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n" },
        { ".github/workflows/x.yml": "on: [push]\npermissions: {}\njobs:\n  build:\n    runs-on: ubuntu-latest\n    environment: merge-gate\n    steps:\n      - run: true\n" },
        { ".github/workflows/drift.yml": fwFile(".github/workflows/drift.yml") },
      ];
      const expected = ["is a reserved check name", "grants write access to checks", "declares an environment that may be merge-gate", "grants write access to checks"];
      for (let i = 0; i < bad.length; i++) {
        const ws = makeWorkspace();
        const a = makeApp();
        commit(a.dir, bad[i], "workflow");
        gates(ws, a);
        expectGateFail(gate(ws, a, ghDir(prJson(a))), "  FAIL  merge-gate spoofing: .github/workflows/", expected[i]);
      }
      // Our gate.yml, already in the app's base (not changed by the PR): no exemption in an app repo.
      const ws = makeWorkspace();
      const a = makeApp();
      git(a.dir, ["checkout", "-q", "main"]);
      a.base = commit(a.dir, { ".github/workflows/gate.yml": fwFile(".github/workflows/gate.yml") }, "gate on main");
      git(a.dir, ["checkout", "-q", BRANCH]);
      git(a.dir, ["merge", "-q", "--no-edit", "main"]);
      gates(ws, a);
      expectGateFail(gate(ws, a, ghDir(prJson(a))), "  FAIL  merge-gate spoofing: .github/workflows/gate.yml: ");
    },
    TIMEOUT,
  );

  it(
    "W2.9: leaks of each kind with PASS gate files FAIL the gate: a framework file in a middle commit, a workspace note, a deny value in a file, in the branch and in the PR body",
    () => {
      const cases: [(a: App) => void, Pr, string][] = [
        [
          (a) => {
            commit(a.dir, { "roles/security.md": fwFile("roles/security.md") }, "copy");
            commit(a.dir, { "roles/security.md": null }, "remove");
          },
          {},
          "roles/security.md: framework path",
        ],
        [(a) => commit(a.dir, { "tasks/1a/notes.md": "notes\n" }, "notes"), {}, "tasks/1a/notes.md: workspace path"],
        [(a) => commit(a.dir, { "src/name.ts": `export const n = "${DENY}";\n` }, "value"), {}, "src/name.ts: "],
        [() => undefined, { ref: `feat/1a-${DENY.toLowerCase()}` }, "branch: name: "],
        [() => undefined, { body: `Thanks to ${DENY}.` }, "pr-text: title or body: "],
      ];
      for (const [change, pr, msg] of cases) {
        const ws = makeWorkspace();
        const a = makeApp();
        change(a);
        gates(ws, a);
        const r = gate(ws, a, ghDir(prJson(a, pr)));
        expectGateFail(r, "  FAIL  leak check failed (exit 1):", msg);
        expect(r.out).toContain("  PASS  specs/1a/security-gate.md: PASS");
      }
    },
    TIMEOUT,
  );

  it(
    "W1.7: a PR body with $(...) and backticks is data; a 2 MiB body FAILs (can't scan); nothing runs",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      gates(ws, a);
      const marker = join(tmp("ws-mark-"), "pwned");
      expectGatePass(gate(ws, a, ghDir(prJson(a, { title: `$(touch ${marker})`, body: `\`touch ${marker}\`\n$(touch ${marker})` }))));
      expect(existsSync(marker)).toBe(false);
      expectGateFail(gate(ws, a, ghDir(prJson(a, { body: "x".repeat(2 << 20) }))), "  FAIL  leak check failed (exit 3):", "pr-text: larger than");
    },
    TIMEOUT,
  );

  it(
    "W2.9/W5: deny.txt missing on the workspace's main, a leak-check that never finishes (LEAK_CHECK_TIMEOUT) or a malformed timeout: FAIL",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      gates(ws, a);
      const gh = ghDir(prJson(a));
      expectGateFail(gate(ws, a, gh, { env: { LEAK_CHECK_TIMEOUT: "0" } }), "LEAK_CHECK_TIMEOUT is not a number of seconds");
      expectGateFail(gate(ws, a, gh, { env: { LEAK_CHECK_TIMEOUT: "1e3" } }), "LEAK_CHECK_TIMEOUT is not a number of seconds");
      // A framework main whose leak-check hangs.
      const hang = cloneFramework();
      // It starts a child (as leak-check starts git); round 2 (review 2): the timeout stops the child too.
      commit(hang, {
        "scripts/leak-check.mjs": 'import { spawn } from "node:child_process";\nimport { writeFileSync } from "node:fs";\n' +
          'const c = spawn("sleep", ["600"], { stdio: "ignore" });\nwriteFileSync(process.env.HANG_PID_FILE, String(c.pid));\n' +
          "setTimeout(() => {}, 600000);\n",
      }, "hang");
      git(hang, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
      const pidFile = join(tmp("ws-pid-"), "pid");
      const t0 = Date.now();
      const r = gate(ws, a, gh, { fw: hang, env: { LEAK_CHECK_TIMEOUT: "2", HANG_PID_FILE: pidFile } });
      expectGateFail(r, "  FAIL  leak check: no result within 2 s");
      expect(r.out).not.toMatch(/Terminated|Killed/);
      expect(Date.now() - t0).toBeLessThan(60_000);
      const pid = Number(readFileSync(pidFile, "utf8"));
      const alive = () => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      const until = Date.now() + 10_000;
      while (alive() && Date.now() < until) spawnSync("sleep", ["0.2"]);
      expect(alive(), "leak-check's child process survived the timeout").toBe(false);
      commit(ws, { "deny.txt": null }, "no deny list");
      expectGateFail(gate(ws, a, gh), "  FAIL  leak check: deny.txt on the workspace's main: missing");
    },
    TIMEOUT,
  );
});

describe("AC3: verify.sh in workspace mode", () => {
  /** An app branch with stub package.json scripts (as verify-fixes.test.ts does) and a fake npm. */
  function projectApp(): App {
    const a = makeApp();
    commit(a.dir, {
      ".gitignore": ".next/\nnode_modules/\n",
      "noop.js": "\n",
      "build.js": 'const fs = require("fs");\nfs.mkdirSync(".next/static", { recursive: true });\nfs.writeFileSync(".next/static/app.js", "self.x=1;\\n");\n',
      "package.json": JSON.stringify({ name: "shop", private: true, scripts: { typecheck: "node noop.js", lint: "node noop.js", test: "node noop.js", build: "node build.js" } }, null, 2) + "\n",
    }, "project");
    return a;
  }
  let npmStub = "";
  beforeAll(() => {
    npmStub = join(tmp("ws-npm-"), "bin");
    mkdirSync(npmStub);
    exe(join(npmStub, "npm"), [
      "#!/usr/bin/env bash",
      '[ "$1" = run ] || exit 97',
      `cmd=$(node -e "process.stdout.write(require('./package.json').scripts?.[process.argv[1]] || '')" "$2")`,
      'exec sh -c "$cmd"',
      "",
    ].join("\n"));
    exe(join(npmStub, "supabase"), "#!/usr/bin/env bash\nexit 1\n"); // no local stack
  });
  const withNpm = () => `${npmStub}${delimiter}${STUB}${delimiter}${process.env.PATH ?? ""}`;

  it(
    "AC3: end to end: brief from the workspace's main, scope, gitleaks with the framework's config, leak check with deny.txt, the project steps: PASS",
    () => {
      const ws = makeWorkspace();
      const a = projectApp();
      const gl = join(tmp("ws-gl-"), "args");
      const r = verify(ws, a, { path: withNpm(), env: { FAKE_GL_LOG: gl } });
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain("verify.sh (workspace mode, app clone; base: main)");
      expect(r.out).toContain("  (brief from the workspace's main: tasks/1a/TASK_BRIEF.md)");
      for (const l of [
        "  PASS  all changed files are inside the allowed paths",
        "  PASS  gitleaks: no secrets on the app branch (framework config)",
        "  PASS  leak check: nothing of the person's side on the app branch",
        "  PASS  npm run typecheck",
        "  PASS  npm run build",
        "  PASS  client bundle has no server secrets",
      ]) expect(r.out).toContain(l);
      expect(r.out).toMatch(/verify\.sh: PASS \d+\/\d+ \(\d+ skipped\)\n$/);
      const args = readFileSync(gl, "utf8").split("\n");
      const cfg = args[args.indexOf("--config") + 1];
      expect(readFileSync(cfg, "utf8")).toBe(readFileSync(join(FW, "scripts/template/gitleaks.toml"), "utf8"));
      expect(args).toContain("--ignore-gitleaks-allow");
      expect(args[args.indexOf("--log-opts") + 1]).toBe(`--no-ext-diff --no-textconv --no-show-signature ${a.base}..${head(a)}`);
      expect(args.indexOf("--gitleaks-ignore-path")).toBeGreaterThan(-1);
    },
    TIMEOUT,
  );

  it(
    "W4.4: an app branch adding tasks/1a/notes.md or specs/1a/security-gate.md FAILs the scope check and the leak check; a branch whose id isn't a task id FAILs",
    () => {
      for (const p of ["tasks/1a/notes.md", "specs/1a/security-gate.md"]) {
        const ws = makeWorkspace();
        const a = makeApp();
        commit(a.dir, { [p]: "Result: PASS\n" }, "note");
        const r = verify(ws, a);
        expectVerifyFail(r, "  FAIL  files changed outside the allowed paths", `        ${p}`, "  FAIL  leak check (exit 1)", `${p}: workspace path`);
      }
      const ws = makeWorkspace();
      commit(ws, { "tasks/1A/TASK_BRIEF.md": BRIEF }, "upper-case id");
      const a = makeApp(APP_REPO, "feat/1A-cart");
      expectVerifyFail(verify(ws, a), "  FAIL  task brief found", "the app's branch doesn't name a task");
    },
    TIMEOUT,
  );

  it(
    "W4.4/S3: a committed path with a glob character (sr?/e.ts) deleted from the working tree is still checked by verify's scope check, in workspace and single-repo mode",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      commit(a.dir, { "sr?/e.ts": "export {};\n", "src/e.ts": "export {};\n" }, "glob path");
      rmSync(join(a.dir, "sr?"), { recursive: true });
      expectVerifyFail(verify(ws, a), "  FAIL  files changed outside the allowed paths", "        sr?/e.ts");
      // Single-repo mode, same rule.
      const v = join(tmp("ws-single-"), "v");
      mkdirSync(v);
      git(v, ["init", "-q", "-b", "main"]);
      commit(v, { "qa-brief.md": "**Allowed paths**\n\n```\nsrc/**\n```\n" }, "init");
      git(v, ["checkout", "-q", "-b", "test/1-x"]);
      commit(v, { "sr?/e.ts": "export {};\n", "src/e.ts": "export {};\n" }, "glob path");
      rmSync(join(v, "sr?"), { recursive: true });
      const r = run("verify.sh", ["--no-db", "--brief", "qa-brief.md"], { cwd: v, scriptPath: join(ROOT, "scripts", "verify.sh") });
      expectVerifyFail(r, "  FAIL  files changed outside the allowed paths", "        sr?/e.ts");
    },
    TIMEOUT,
  );

  it(
    "W4.5: run from inside the framework with GITHUB_HEAD_REF=feat/9-x set, verify.sh reads the app's own branch",
    () => {
      const ws = makeWorkspace();
      commit(ws, { "tasks/9/TASK_BRIEF.md": "**Allowed paths**\n\n```\nnothing/**\n```\n" }, "task 9");
      const a = makeApp();
      const r = verify(ws, a, { cwd: join(FW, "scripts"), env: { GITHUB_HEAD_REF: "feat/9-x", GITHUB_ACTIONS: "true" } });
      expect(r.out).toContain("(brief from the workspace's main: tasks/1a/TASK_BRIEF.md)");
      expect(r.out).toContain("  PASS  all changed files are inside the allowed paths");
      expect(r.code, r.out).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "W1.3: a brief committed on the workspace's main as a symlink, or only on a side branch: FAIL, not followed",
    () => {
      const ws = makeWorkspace();
      const outside = join(tmp("ws-out-"), "brief.md");
      writeFileSync(outside, BRIEF);
      rmSync(join(ws, "tasks/1a/TASK_BRIEF.md"));
      symlinkSync(outside, join(ws, "tasks/1a/TASK_BRIEF.md"));
      commit(ws, {}, "symlinked brief");
      const a = makeApp();
      expectVerifyFail(verify(ws, a), "  FAIL  task brief found", "tasks/1a/TASK_BRIEF.md on the workspace's main: is a symlink, not read");
      const ws2 = makeWorkspace();
      commit(ws2, { "tasks/1a/TASK_BRIEF.md": null }, "no brief on main");
      git(ws2, ["checkout", "-q", "-b", "side"]);
      commit(ws2, { "tasks/1a/TASK_BRIEF.md": BRIEF }, "brief on a side branch");
      expectVerifyFail(verify(ws2, a), "tasks/1a/TASK_BRIEF.md on the workspace's main: missing");
    },
    TIMEOUT,
  );

  it(
    "AC3: leaks of each kind on the app branch FAIL verify's leak check: a framework file, a framework file added then deleted, a workspace note, a deny value",
    () => {
      const cases: [Record<string, string | null>[], string][] = [
        [[{ "src/roles.md": fwFile("roles/qa-test.md") }], "src/roles.md: framework file content"],
        [[{ "rules/AGENT_RULES.md": fwFile("rules/AGENT_RULES.md") }, { "rules/AGENT_RULES.md": null }], "rules/AGENT_RULES.md: framework path"],
        [[{ "specs/1a/review.md": "x\n" }], "specs/1a/review.md: workspace path"],
        [[{ "src/n.ts": `// ${DENY.toUpperCase()}\n` }], "src/n.ts: "],
      ];
      for (const [commits, msg] of cases) {
        const ws = makeWorkspace();
        commit(ws, { "tasks/1a/TASK_BRIEF.md": BRIEF.replace("src/**\n", "src/**\nrules/**\nspecs/**\n") }, "wide brief");
        const a = makeApp();
        for (const c of commits) commit(a.dir, c, "change");
        expectVerifyFail(verify(ws, a), "  FAIL  leak check (exit 1)", msg);
      }
    },
    TIMEOUT,
  );

  it(
    "W5: in workspace mode a missing gitleaks or node is a FAIL, never a skip; gitleaks finding a secret or failing is a FAIL; deny.txt missing FAILs",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      const noGl = verify(ws, a, { path: pathWithout("gitleaks") });
      expectVerifyFail(noGl, "  FAIL  gitleaks not installed (required in workspace mode)");
      expect(noGl.out).not.toContain("basic secret pattern scan");
      expectVerifyFail(verify(ws, a, { path: pathWithout("node") }), "  FAIL  leak check (node not found on PATH)");
      expectVerifyFail(verify(ws, a, { env: { FAKE_GL_EXIT: "99" } }), "  FAIL  gitleaks found secrets");
      expectVerifyFail(verify(ws, a, { env: { FAKE_GL_EXIT: "2" } }), "  FAIL  gitleaks could not run (exit 2)");
      expectVerifyFail(verify(ws, a, { env: { LEAK_CHECK_TIMEOUT: "x" } }), "LEAK_CHECK_TIMEOUT is not a number of seconds");
      commit(ws, { "deny.txt": null }, "no deny list");
      expectVerifyFail(verify(ws, a), "  FAIL  leak check (deny.txt on the workspace's main: missing)");
      expect(run("verify.sh", ["--workspace", ws, "--app", a.dir], { path: pathWithout("git") }).code).not.toBe(0);
    },
    TIMEOUT,
  );
});

describe("W1.9: the customer's git config never runs", () => {
  it(
    "W1.9: the app's fsmonitor, hooksPath, clean/smudge filters, textconv, external diff and gpg program never run in gate-check, verify, board or lessons",
    () => {
      const ws = makeWorkspace();
      const a = makeApp();
      // the attributes are already on the base (a PR that adds or changes .gitattributes needs the customer's
      // destructive-approved label, task 6fix)
      commit(a.dir, { ".gitattributes": "* filter=pwn diff=pwn\n" }, "attributes");
      a.base = head(a);
      commit(a.dir, { "src/b.ts": "export const b = 1;\n" }, "b");
      gates(ws, a);
      const mark = join(tmp("ws-mark-"), "pwned");
      const hooks = join(tmp("ws-hooks-"), "hooks");
      mkdirSync(hooks);
      for (const h of ["pre-commit", "post-checkout", "post-index-change", "reference-transaction", "fsmonitor-watchman"]) exe(join(hooks, h), `#!/bin/sh\ntouch '${mark}'\n`);
      const cmd = `sh -c 'touch "${mark}"' --`;
      for (const [k, v] of [
        ["core.fsmonitor", cmd],
        ["core.hooksPath", hooks],
        ["filter.pwn.clean", cmd],
        ["filter.pwn.smudge", cmd],
        ["filter.pwn.process", cmd],
        ["diff.pwn.textconv", cmd],
        ["diff.pwn.command", cmd],
        ["diff.external", cmd],
        ["log.showSignature", "true"],
        ["gpg.program", cmd],
        ["core.pager", cmd],
      ]) git(a.dir, ["config", k, v]);
      // Uncommitted edits and an untracked file, so a worktree diff would have to run the filters.
      writeFiles(a.dir, { "src/cart.ts": "export const cart = [1];\n", "src/new.ts": "export {};\n" });
      expectGatePass(gate(ws, a, ghDir(prJson(a))));
      const v = verify(ws, a);
      expect(v.out).toContain("  PASS  gitleaks: no secrets on the app branch (framework config)");
      expect(v.out).toContain("  PASS  leak check: nothing of the person's side on the app branch");
      expect(run("board.sh", ["--workspace", ws, "--app", a.dir]).code).toBe(0);
      expect(run("lessons.sh", ["--workspace", ws, "--app", a.dir]).code).toBe(0);
      expect(existsSync(mark)).toBe(false);
      // The trap is live: a plain git command in the app does run it.
      spawnSync("git", ["-C", a.dir, "status"], { env: cleanEnv(), encoding: "utf8" });
      expect(existsSync(mark)).toBe(true);
    },
    TIMEOUT,
  );
});
