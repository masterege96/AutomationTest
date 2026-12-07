// Task 4ib-1 (task 4i section B): fixture and abuse tests for scripts/export-template.mjs, AC-B1 to AC-B7 and the
// devops-cicd "contract for qa-test (4ib-1)" Handoff entry in tasks/4i/TASK_BRIEF.md; threat model specs/4i (F1-F5).
//
// Fixture tests build a throwaway git repo in the OS temp dir (deleted after each test) with git plumbing
// (hash-object, mktree, commit-tree), so tree entries git would refuse to check out (symlinks to /etc, "..", ".git",
// gitlinks, control characters) can be committed. The script runs from this worktree
// (`node <worktree>/scripts/export-template.mjs`) with the fixture repo as cwd; it finds its repo with
// `git rev-parse --show-toplevel`, so it exports the fixture, never this repo. The fixture's checks list and gitleaks
// config are this worktree's own scripts/template/checks.txt and gitleaks.toml (so the real deny list is what is
// proven), plus test-only lines where a test says so.
// The "real tree" tests export this worktree's HEAD (AC-B2, B3, B4, B6, B7 on the actual classification).
//
// gitleaks: a stub on PATH (a Node script) that behaves like gitleaks 8 `dir` for one rule (aws-access-token): it reads
// --config, else GITLEAKS_CONFIG, else <dir>/.gitleaks.toml (a config holding "allowlist" mutes it), honours
// `gitleaks:allow` unless --ignore-gitleaks-allow, reads .gitleaksignore from --gitleaks-ignore-path (default cwd), and
// writes a JSON report. It logs its argv, cwd, GITLEAKS_* env names and the config text it was given, so the tests
// prove the export's call. When a real gitleaks is on PATH (CI's verify job installs 8.30.1), the "real gitleaks"
// tests also run it; in CI (CI=true) a missing gitleaks fails them.
// Planted secrets and values are built at run time from pieces, so this file itself trips no scanner.
// Deterministic: fixed author/committer and dates; system and global git config ignored. Offline. POSIX only (the stub
// gitleaks is an executable script found through PATH).
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir, userInfo } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "scripts", "export-template.mjs");
const NODE = process.execPath;
const TIMEOUT = 120_000;
const REAL_CHECKS = readFileSync(join(ROOT, "scripts", "template", "checks.txt"), "utf8");
const REAL_GITLEAKS_CFG = readFileSync(join(ROOT, "scripts", "template", "gitleaks.toml"), "utf8");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// Planted values, assembled so this source holds none of them whole.
const FAKE_KEY = "AKIA" + "QYLPMN5H" + "HHFPZAM2"; // AWS access key id shape; gitleaks aws-access-token
const GMAIL = "x" + "@" + "gmail.com";
const REF = "qwertyuiop" + "asdfghjklz"; // 20 lowercase letters: a Supabase project ref's shape
const SESSION = "https://claude.ai/code/" + "session_01AbCdEf";

let scratch = "";
let globalCfg = "";
let stubBin = "";
let gitOnlyBin = "";
let realGitleaks = "";
const created: string[] = [];

const STUB = `#!${NODE}
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2);
const opt = (n) => { const i = a.indexOf(n); return i < 0 ? undefined : a[i + 1]; };
const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const mode = process.env.STUB_GL_MODE || "scan";
const cfg = opt("--config");
if (process.env.STUB_GL_LOG) fs.writeFileSync(process.env.STUB_GL_LOG, JSON.stringify({
  argv: a, cwd: process.cwd(), gitleaksEnv: Object.keys(process.env).filter((k) => k.startsWith("GITLEAKS_")),
  config: cfg === undefined ? null : read(cfg),
}));
if (mode === "error") process.exit(2);
if (mode === "kill") process.kill(process.pid, "SIGKILL");
if (a[0] !== "dir") process.exit(126);
const target = a[1];
const cfgText = cfg !== undefined ? read(cfg) : process.env.GITLEAKS_CONFIG ? read(process.env.GITLEAKS_CONFIG) : read(path.join(target, ".gitleaks.toml"));
const muted = /^\\s*\\[\\[?allowlists?\\]\\]?/m.test(cfgText || "");
const ip = opt("--gitleaks-ignore-path") ?? ".";
let ignoreFile = ip;
try { if (fs.statSync(ip).isDirectory()) ignoreFile = path.join(ip, ".gitleaksignore"); } catch {}
const ignored = new Set((read(ignoreFile) || "").split("\\n").map((s) => s.trim()).filter(Boolean));
const redact = a.includes("--redact"), allowOff = a.includes("--ignore-gitleaks-allow");
const found = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  const p = path.join(d, e.name);
  if (e.isDirectory()) { if (e.name !== ".git") walk(p); continue; }
  (read(p) || "").split("\\n").forEach((l, i) => { for (const m of l.matchAll(/AKIA[A-Z2-7]{16}/g)) {
    if (muted || (l.includes("gitleaks:allow") && !allowOff)) continue;
    const fp = p + ":aws-access-token:" + (i + 1);
    if (ignored.has(fp)) continue;
    found.push({ RuleID: "aws-access-token", StartLine: i + 1, File: p, Match: redact ? "REDACTED" : m[0], Secret: redact ? "REDACTED" : m[0], Fingerprint: fp });
    if (mode === "noisy") { console.log("leak " + m[0]); console.error("leak " + m[0]); }
  } });
} };
walk(target);
if (mode !== "noreport") fs.writeFileSync(opt("--report-path"), JSON.stringify(found));
process.exit(found.length ? Number(opt("--exit-code") ?? 1) : 0);
`;

function findOnPath(name: string): string {
  for (const d of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(d, name);
    try {
      if (statSync(p).isFile()) return p;
    } catch {
      /* not here */
    }
  }
  return "";
}

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "export-cfg-"));
  globalCfg = join(scratch, "gitconfig");
  writeFileSync(globalCfg, "");
  stubBin = join(scratch, "stub-bin");
  mkdirSync(stubBin);
  writeFileSync(join(stubBin, "gitleaks"), STUB);
  chmodSync(join(stubBin, "gitleaks"), 0o755);
  gitOnlyBin = join(scratch, "git-only-bin");
  mkdirSync(gitOnlyBin);
  const git = findOnPath("git");
  if (!git) throw new Error("git not on PATH");
  symlinkSync(git, join(gitOnlyBin, "git"));
  realGitleaks = findOnPath("gitleaks");
});
afterEach(() => {
  for (const d of created.splice(0)) rmSync(d, { recursive: true, force: true });
});
afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(GIT_|GITLEAKS_|STUB_GL_)/i.test(k)) delete env[k];
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = globalCfg;
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_AUTHOR_NAME = "Fixture Author";
  env.GIT_AUTHOR_EMAIL = "author@example.test";
  env.GIT_COMMITTER_NAME = "Fixture Committer";
  env.GIT_COMMITTER_EMAIL = "committer@example.test";
  env.GIT_AUTHOR_DATE = "@1577836800 +0000";
  env.GIT_COMMITTER_DATE = "@1577836800 +0000";
  return env;
}

function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  created.push(d);
  return d;
}

// ---------- fixture repo ----------

type Content = string | Buffer;
interface FileSpec {
  data: Content;
  mode?: "100644" | "100755";
}
type Files = Record<string, Content | FileSpec | null>;
// A raw tree entry: path segments as given (no splitting, so a segment may be "..", ".git" or hold a newline).
interface RawEntry {
  segs: string[];
  mode: string;
  data?: Content;
  oid?: string;
}

interface TreeNode {
  dirs: Map<string, TreeNode>;
  leaves: Map<string, { mode: string; oid: string; type: string }>;
}

class Fx {
  readonly dir: string;
  private files = new Map<string, FileSpec>();
  private tick = 0;

  constructor() {
    this.dir = tempDir("export-fx-");
    this.git(["init", "-q", "-b", "main"]);
    this.git(["config", "core.autocrlf", "false"]);
    this.git(["config", "commit.gpgsign", "false"]);
  }

  git(args: string[], input?: Content, extraEnv: Record<string, string> = {}): string {
    const d = `@${1577836800 + ++this.tick * 60} +0000`;
    return execFileSync("git", args, {
      cwd: this.dir,
      env: { ...cleanEnv(), GIT_AUTHOR_DATE: d, GIT_COMMITTER_DATE: d, ...extraEnv },
      input: input ?? "",
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 1 << 28,
    })
      .toString("utf8")
      .trim();
  }

  blob(data: Content): string {
    return this.git(["hash-object", "-w", "--stdin"], data);
  }

  private mktree(node: TreeNode): string {
    const lines: string[] = [];
    for (const [name, sub] of node.dirs) lines.push(`040000 tree ${this.mktree(sub)}\t${name}`);
    for (const [name, l] of node.leaves) lines.push(`${l.mode} ${l.type} ${l.oid}\t${name}`);
    return this.git(["mktree", "-z", "--missing"], lines.map((l) => `${l}\0`).join(""));
  }

  /** Commits the current file set (after applying `changes`) plus raw entries; returns the commit sha. */
  commit(changes: Files = {}, raw: RawEntry[] = []): string {
    for (const [p, c] of Object.entries(changes)) {
      if (c === null) this.files.delete(p);
      else this.files.set(p, typeof c === "string" || Buffer.isBuffer(c) ? { data: c } : c);
    }
    const root: TreeNode = { dirs: new Map(), leaves: new Map() };
    const put = (segs: string[], mode: string, oid: string) => {
      let n = root;
      for (const s of segs.slice(0, -1)) {
        if (!n.dirs.has(s)) n.dirs.set(s, { dirs: new Map(), leaves: new Map() });
        n = n.dirs.get(s)!;
      }
      n.leaves.set(segs[segs.length - 1], { mode, oid, type: mode === "160000" ? "commit" : "blob" });
    };
    for (const [p, f] of this.files) put(p.split("/"), f.mode ?? "100644", this.blob(f.data));
    for (const r of raw) put(r.segs, r.mode, r.oid ?? this.blob(r.data ?? ""));
    const tree = this.mktree(root);
    let parent: string[] = [];
    try {
      parent = ["-p", this.git(["rev-parse", "--verify", "-q", "HEAD"])];
    } catch {
      parent = [];
    }
    const sha = this.git(["commit-tree", tree, ...parent, "-m", "fixture"]);
    this.git(["update-ref", "refs/heads/main", sha]);
    return sha;
  }

  /** Makes the checkout match HEAD (for the working-tree tests). */
  checkout(): void {
    this.git(["reset", "-q", "--hard", "HEAD"]);
  }

  oidOf(path: string, rev = "HEAD"): string {
    return this.git(["rev-parse", `${rev}:${path}`]);
  }
}

// Base fixture: F (incl. one 100755 file and a T source), G (the three substitutions of the real manifest), T, P.
const LOCK = (extra: Record<string, unknown> = {}) =>
  `${JSON.stringify(
    {
      name: "automation-test",
      version: "0.1.0",
      lockfileVersion: 3,
      requires: true,
      packages: {
        "": { name: "automation-test", version: "0.1.0" },
        "node_modules/left-pad": {
          version: "1.3.0",
          resolved: "https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz",
          integrity: "sha512-AAAA",
        },
        ...extra,
      },
    },
    null,
    2,
  )}\n`;

const MANIFEST_HEAD = `# fixture classification
version 1.2.3
F README.md
F scripts/run.sh
F templates/PROJECT_CONTEXT.md
G package.json
S package.json 1 "name": "automation-test", => "name": "{{PROJECT_SLUG}}",
G package-lock.json
S package-lock.json 2 "name": "automation-test", => "name": "{{PROJECT_SLUG}}",
G supabase/config.toml
S supabase/config.toml 1 project_id = "AutomationTest" => project_id = "{{PROJECT_SLUG}}"
T templates/PROJECT_CONTEXT.md PROJECT_CONTEXT.md
T templates/template-repo/tasks/README.md tasks/README.md
P tasks/**
P specs/**
P app/**
P PROJECT_CONTEXT.md
P scripts/export-template.mjs
P scripts/template/**
`;

function baseFiles(manifestExtra = "", checksExtra = ""): Files {
  return {
    "README.md": "# Demo\n\nWrite to dev@example.com. Built with https://github.com/vitejs/vite.\n",
    "scripts/run.sh": { data: "#!/usr/bin/env bash\necho run\n", mode: "100755" },
    "templates/PROJECT_CONTEXT.md": "# {{PROJECT_NAME}}\n\nProject context template.\n",
    "templates/template-repo/tasks/README.md": "# Tasks\n\nOne folder per task.\n",
    "package.json": '{\n  "name": "automation-test",\n  "version": "0.1.0"\n}\n',
    "package-lock.json": LOCK(),
    "supabase/config.toml": 'project_id = "AutomationTest"\n\n[api]\nport = 54321\n',
    "tasks/4x/TASK_BRIEF.md": "# Task 4x: pilot work for AutomationTest by masterege96\n",
    "specs/4x/spec.md": `pilot spec ${REF}\n`,
    "app/page.tsx": "export default function Page() {\n  return null;\n}\n",
    "PROJECT_CONTEXT.md": "# AutomationTest\n\npilot values\n",
    "scripts/export-template.mjs": "// stand-in: the fixture runs the worktree's script\n",
    "scripts/template/manifest.txt": MANIFEST_HEAD + manifestExtra,
    "scripts/template/checks.txt": REAL_CHECKS + checksExtra,
    "scripts/template/gitleaks.toml": REAL_GITLEAKS_CFG,
  };
}
// Line number of the first manifest line a test appends.
const EXTRA = MANIFEST_HEAD.split("\n").length;
const BASE_OUTPUTS = [
  "PROJECT_CONTEXT.md",
  "README.md",
  "TEMPLATE_VERSION",
  "package-lock.json",
  "package.json",
  "scripts/run.sh",
  "supabase/config.toml",
  "tasks/README.md",
  "templates/PROJECT_CONTEXT.md",
];

function fixture(manifestExtra = "", checksExtra = "", extra: Files = {}, raw: RawEntry[] = []): Fx {
  const fx = new Fx();
  fx.commit({ ...baseFiles(manifestExtra, checksExtra), ...extra }, raw);
  return fx;
}

// ---------- running the export ----------

interface Result {
  code: number;
  out: string;
  lines: string[];
  log: { argv: string[]; cwd: string; gitleaksEnv: string[]; config: string | null } | null;
  tmp: string;
}

interface RunOpts {
  path?: string;
  env?: Record<string, string>;
  input?: string;
}

function run(cwd: string, args: string[], opts: RunOpts = {}): Result {
  const work = tempDir("export-run-");
  const tmp = join(work, "tmp");
  mkdirSync(tmp);
  const logFile = join(work, "gitleaks-log.json");
  const env = {
    ...cleanEnv(),
    PATH: opts.path ?? `${stubBin}${delimiter}${process.env.PATH ?? ""}`,
    TMPDIR: tmp,
    STUB_GL_LOG: logFile,
    ...opts.env,
  };
  const r = spawnSync(NODE, [SCRIPT, ...args], { cwd, env, input: opts.input ?? "", encoding: "utf8" });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  return {
    code: r.status ?? -1,
    out,
    lines: out.split("\n").filter((l) => l !== ""),
    log: existsSync(logFile) ? JSON.parse(readFileSync(logFile, "utf8")) : null,
    tmp,
  };
}

/** A fresh, not yet existing out dir path. */
function outPath(): string {
  return join(tempDir("export-out-"), "tree");
}

function exportFx(fx: Fx, commit = "HEAD", opts: RunOpts & { out?: string } = {}): Result & { outDir: string } {
  const outDir = opts.out ?? outPath();
  return { ...run(fx.dir, [commit, outDir], opts), outDir };
}

function listTree(dir: string, base = ""): string[] {
  const res: string[] = [];
  for (const e of readdirSync(join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) res.push(...listTree(dir, rel));
    else res.push(rel);
  }
  return res.sort();
}

function expectPass(r: Result & { outDir: string }): void {
  expect(r.code, r.out).toBe(0);
  expect(r.lines[r.lines.length - 1], r.out).toBe("export: PASS");
  expect(r.out).not.toContain("FAIL");
}

/** Exit 1 with exactly these FAIL lines (order free) and the stage's summary line; the out dir does not exist. */
function expectFail(r: Result & { outDir: string }, fails: string[], stage: "classify" | "checks", code = 1): void {
  expect(r.code, r.out).toBe(code);
  const failLines = r.lines.filter((l) => l.startsWith("export: FAIL ") && !/^export: FAIL \(\d+ problems?\)/.test(l));
  for (const f of fails) expect(failLines, r.out).toContain(`export: FAIL ${f}`);
  const summary =
    stage === "classify"
      ? `export: FAIL (${failLines.length} problems); nothing written`
      : `export: FAIL (${failLines.length} problems); ${r.outDir} removed`;
  expect(r.lines[r.lines.length - 1], r.out).toBe(summary);
  expect(r.out).not.toContain("export: PASS");
  expect(lstatSync(r.outDir, { throwIfNoEntry: false }), `out dir must not exist:\n${r.out}`).toBeUndefined();
}

function expectFailOnly(r: Result & { outDir: string }, fails: string[], stage: "classify" | "checks", code = 1): void {
  expectFail(r, fails, stage, code);
  const failLines = r.lines.filter((l) => l.startsWith("export: FAIL ") && !/^export: FAIL \(\d+ problems?\)/.test(l));
  expect(failLines.sort(), r.out).toEqual(fails.map((f) => `export: FAIL ${f}`).sort());
}

/** The output never holds any of these values (case-insensitive): messages name a path, never a value (F2). */
function expectNoLeak(r: Result, values: string[]): void {
  const low = r.out.toLowerCase();
  for (const v of values) expect(low.includes(v.toLowerCase()), `output leaks ${JSON.stringify(v)}:\n${r.out}`).toBe(false);
}

function snapshot(dir: string): Record<string, string> {
  const s: Record<string, string> = {};
  for (const p of listTree(dir)) s[p] = readFileSync(join(dir, p), "latin1");
  return s;
}

// =====================================================================================================
describe("export-template: happy path (AC-B2, AC-B4, AC-B7 on a fixture)", () => {
  it(
    "exports exactly F + G + T + TEMPLATE_VERSION, no P file, no .git; prints count, source commit, tree id, PASS",
    () => {
      const fx = fixture();
      const sha = fx.git(["rev-parse", "HEAD"]);
      const r = exportFx(fx);
      expectPass(r);
      expect(listTree(r.outDir)).toEqual(BASE_OUTPUTS);
      expect(existsSync(join(r.outDir, ".git"))).toBe(false);
      expect(r.lines).toContain(`export: ${BASE_OUTPUTS.length} files written to ${r.outDir}`);
      expect(r.lines).toContain(`export: source commit ${sha}`);
      expect(r.lines.some((l) => /^export: tree [0-9a-f]{40}$/.test(l)), r.out).toBe(true);
      // F files byte-identical; the T output equals its source; modes from the tree.
      for (const p of ["README.md", "scripts/run.sh", "templates/PROJECT_CONTEXT.md"])
        expect(readFileSync(join(r.outDir, p))).toEqual(Buffer.from(fx.git(["cat-file", "blob", `HEAD:${p}`]) + "\n"));
      expect(readFileSync(join(r.outDir, "PROJECT_CONTEXT.md"), "utf8")).toBe(
        "# {{PROJECT_NAME}}\n\nProject context template.\n",
      );
      expect(readFileSync(join(r.outDir, "tasks/README.md"), "utf8")).toBe("# Tasks\n\nOne folder per task.\n");
      expect(statSync(join(r.outDir, "scripts/run.sh")).mode & 0o777).toBe(0o755);
      expect(statSync(join(r.outDir, "README.md")).mode & 0o777).toBe(0o644);
    },
    TIMEOUT,
  );

  it(
    "AC-B4: substitutions give the placeholders, and nothing else in a G file changes",
    () => {
      const fx = fixture();
      const r = exportFx(fx);
      expectPass(r);
      expect(readFileSync(join(r.outDir, "package.json"), "utf8")).toBe(
        '{\n  "name": "{{PROJECT_SLUG}}",\n  "version": "0.1.0"\n}\n',
      );
      expect(readFileSync(join(r.outDir, "package-lock.json"), "utf8")).toBe(
        LOCK().split('"name": "automation-test",').join('"name": "{{PROJECT_SLUG}}",'),
      );
      expect(readFileSync(join(r.outDir, "supabase/config.toml"), "utf8")).toBe(
        'project_id = "{{PROJECT_SLUG}}"\n\n[api]\nport = 54321\n',
      );
    },
    TIMEOUT,
  );

  it(
    "AC-B7: TEMPLATE_VERSION holds exactly the version and the source sha; no host, user or path in the tree",
    () => {
      const fx = fixture();
      const sha = fx.git(["rev-parse", "HEAD"]);
      const r = exportFx(fx);
      expectPass(r);
      expect(readFileSync(join(r.outDir, "TEMPLATE_VERSION"), "utf8")).toBe(
        `template-version 1.2.3\nsource-commit ${sha}\n`,
      );
      const all = Object.values(snapshot(r.outDir)).join("\n");
      for (const v of [r.outDir, fx.dir, tmpdir(), hostname(), "Fixture Author", "author@example.test"])
        expect(all.includes(v), `tree holds ${v}`).toBe(false);
      if (userInfo().username.length >= 4) expect(all.includes(userInfo().username)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "AC-B7 (F5): two runs into two dirs are byte-identical with the same tree id, equal to git write-tree",
    () => {
      const fx = fixture("", "", { "bin/tool": { data: "#!/bin/sh\n", mode: "100755" } });
      fx.commit({ "scripts/template/manifest.txt": MANIFEST_HEAD + "F bin/tool\n" });
      const a = exportFx(fx);
      const b = exportFx(fx);
      expectPass(a);
      expectPass(b);
      expect(snapshot(a.outDir)).toEqual(snapshot(b.outDir));
      for (const p of listTree(a.outDir))
        expect(statSync(join(a.outDir, p)).mode).toBe(statSync(join(b.outDir, p)).mode);
      const ta = a.lines.find((l) => l.startsWith("export: tree "));
      const tb = b.lines.find((l) => l.startsWith("export: tree "));
      expect(ta).toBeDefined();
      expect(ta).toBe(tb);
      expect(ta).toBe(`export: tree ${writeTree(a.outDir)}`);
    },
    TIMEOUT,
  );

  it(
    "an existing empty out dir is accepted; a missing parent is created",
    () => {
      const fx = fixture();
      const empty = tempDir("export-empty-");
      expectPass(exportFx(fx, "HEAD", { out: empty }));
      expect(listTree(empty)).toEqual(BASE_OUTPUTS);
      const deep = join(tempDir("export-deep-"), "a", "b", "c");
      expectPass(exportFx(fx, "HEAD", { out: deep }));
    },
    TIMEOUT,
  );

  it(
    "the commit can be any rev that names a commit (branch, short sha, HEAD~1) and is read from that commit",
    () => {
      const fx = fixture();
      const first = fx.git(["rev-parse", "HEAD"]);
      fx.commit({ "lib/new.ts": "export {};\n" }); // unlisted in HEAD
      expectFail(exportFx(fx), ["unlisted: lib/new.ts"], "classify");
      for (const rev of ["HEAD~1", first.slice(0, 10), first]) {
        const r = exportFx(fx, rev);
        expectPass(r);
        expect(r.lines).toContain(`export: source commit ${first}`);
      }
    },
    TIMEOUT,
  );
});

function writeTree(dir: string): string {
  const g = tempDir("export-wt-");
  execFileSync("git", ["init", "-q", g], { env: cleanEnv() });
  const env = { ...cleanEnv(), GIT_DIR: join(g, ".git"), GIT_WORK_TREE: dir };
  execFileSync("git", ["add", "-A", "-f", "."], { cwd: dir, env });
  return execFileSync("git", ["write-tree"], { cwd: dir, env, encoding: "utf8" }).trim();
}

// =====================================================================================================
describe("export-template: usage and the out dir (contract: exit 2, out dir untouched)", () => {
  const usage = (r: Result) => {
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("usage: node scripts/export-template.mjs <commit> <out-dir>");
    expect(r.out).not.toContain("export: PASS");
  };

  it(
    "wrong argument count exits 2 and writes nothing",
    () => {
      const fx = fixture();
      const out = outPath();
      for (const args of [[], ["HEAD"], ["HEAD", out, "extra"]]) {
        usage(run(fx.dir, args));
        expect(existsSync(out)).toBe(false);
      }
    },
    TIMEOUT,
  );

  it.each([["-h"], ["--hash"], ["--upload-pack=touch /tmp/pwned-export"], ["-"], ["--output=x"]])(
    "a commit argument starting with '-' (%s) is refused with exit 2, out dir untouched",
    (arg) => {
      const fx = fixture();
      const out = outPath();
      const r = run(fx.dir, [arg, out]);
      usage(r);
      expect(r.out).toContain("a commit can't start with '-'");
      expect(existsSync(out)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "not a commit (unknown name, a tree id, a blob id, path syntax) exits 2 and leaves an existing empty dir as it was",
    () => {
      const fx = fixture();
      const empty = tempDir("export-empty-");
      for (const rev of ["no-such-branch", fx.git(["rev-parse", "HEAD^{tree}"]), fx.oidOf("README.md"), "HEAD:README.md"]) {
        const r = run(fx.dir, [rev, empty]);
        usage(r);
        expect(r.out).toContain("not a commit:");
        expect(existsSync(empty) && readdirSync(empty).length === 0).toBe(true);
      }
    },
    TIMEOUT,
  );

  it(
    "not inside a git repository exits 2",
    () => {
      const notRepo = tempDir("export-norepo-");
      const out = outPath();
      const r = run(notRepo, ["HEAD", out]);
      usage(r);
      expect(r.out).toContain("not inside a git repository");
      expect(existsSync(out)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "a non-empty out dir exits 2 and its content is untouched",
    () => {
      const fx = fixture();
      const out = tempDir("export-full-");
      writeFileSync(join(out, "keep.txt"), "mine\n");
      mkdirSync(join(out, "sub"));
      writeFileSync(join(out, "sub", "README.md"), "also mine\n");
      const before = snapshot(out);
      const r = run(fx.dir, ["HEAD", out]);
      usage(r);
      expect(r.out).toContain("output dir is not an empty directory");
      expect(snapshot(out)).toEqual(before);
    },
    TIMEOUT,
  );

  it(
    "an out dir holding only a dotfile counts as non-empty (exit 2, untouched)",
    () => {
      const fx = fixture();
      const out = tempDir("export-dot-");
      writeFileSync(join(out, ".keep"), "");
      usage(run(fx.dir, ["HEAD", out]));
      expect(readdirSync(out)).toEqual([".keep"]);
    },
    TIMEOUT,
  );

  it(
    "an out path that is a file exits 2 and the file is untouched",
    () => {
      const fx = fixture();
      const out = join(tempDir("export-file-"), "tree");
      writeFileSync(out, "a file\n");
      usage(run(fx.dir, ["HEAD", out]));
      expect(readFileSync(out, "utf8")).toBe("a file\n");
    },
    TIMEOUT,
  );

  it(
    "an out path that is a symlink (to an empty dir, or dangling) exits 2; the link and its target are untouched",
    () => {
      const fx = fixture();
      const base = tempDir("export-link-");
      const target = join(base, "target");
      mkdirSync(target);
      const link = join(base, "tree");
      symlinkSync(target, link);
      usage(run(fx.dir, ["HEAD", link]));
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(readdirSync(target)).toEqual([]);
      const dangling = join(base, "dangling");
      symlinkSync(join(base, "nowhere"), dangling);
      usage(run(fx.dir, ["HEAD", dangling]));
      expect(lstatSync(dangling).isSymbolicLink()).toBe(true);
      expect(existsSync(join(base, "nowhere"))).toBe(false);
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B1 fail closed on classification (F2)", () => {
  it(
    "one unlisted tracked file: exit 1, the file is named, nothing written",
    () => {
      const fx = fixture("", "", { "lib/new.ts": "export const x = 1;\n" });
      const r = exportFx(fx);
      expectFailOnly(r, ["unlisted: lib/new.ts"], "classify");
    },
    TIMEOUT,
  );

  it(
    "every unlisted file is named (all problems, not the first)",
    () => {
      const fx = fixture("", "", { "lib/a.ts": "a\n", "lib/b.ts": "b\n", ".env.example": "X=\n", "docs/space name.md": "d\n" });
      expectFailOnly(
        exportFx(fx),
        ["unlisted: lib/a.ts", "unlisted: lib/b.ts", "unlisted: .env.example", "unlisted: docs/space name.md"],
        "classify",
      );
    },
    TIMEOUT,
  );

  it(
    "a classification failure with an existing empty out dir removes it (on exit 1 <out-dir> does not exist)",
    () => {
      const fx = fixture("", "", { "lib/new.ts": "x\n" });
      const out = tempDir("export-empty-");
      const r = exportFx(fx, "HEAD", { out });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("export: FAIL unlisted: lib/new.ts");
      expect(existsSync(out), "contract: on 1 and 3 <out-dir> does not exist afterwards").toBe(false);
    },
    TIMEOUT,
  );

  it.each([
    ["F and P", "F app/page.tsx\n", "app/page.tsx"],
    ["F and G", "F package.json\n", "package.json"],
    ["G and P", "P supabase/*.toml\n", "supabase/config.toml"],
    ["F and a P glob with **", "P scripts/**\n", "scripts/run.sh"],
  ])("a file classified twice (%s) fails and is named", (_n, extra, path) => {
    const r = exportFx(fixture(extra));
    expectFail(r, [`classified twice: ${path}`], "classify");
  }, TIMEOUT);

  it.each([
    ["F", "F docs/gone.md\n", "listed but missing: docs/gone.md"],
    ["T source", "T templates/none.md NONE.md\n", "listed but missing: templates/none.md"],
  ])("a listed path missing from the commit (%s) fails", (_n, extra, msg) => {
    expectFail(exportFx(fixture(extra)), [msg], "classify");
  }, TIMEOUT);

  it(
    "a G file without an S line, and an S line for a non-G file, both fail",
    () => {
      const fx = fixture("F docs/a.md\nS docs/a.md 1 x => y\nG docs/b.md\n", "", { "docs/a.md": "x\n", "docs/b.md": "b\n" });
      expectFail(
        exportFx(fx),
        ["substitution: docs/a.md (not a G file)", "substitution: docs/b.md (G file without an S line)"],
        "classify",
      );
    },
    TIMEOUT,
  );

  it(
    "a missing manifest fails closed (every file unlisted, version missing)",
    () => {
      const fx = fixture();
      fx.commit({ "scripts/template/manifest.txt": null });
      const r = exportFx(fx);
      expectFail(r, ["listed but missing: scripts/template/manifest.txt", "manifest line 0: version missing", "unlisted: README.md"], "classify");
    },
    TIMEOUT,
  );

  it.each([
    ["checks.txt", "scripts/template/checks.txt"],
    ["gitleaks.toml", "scripts/template/gitleaks.toml"],
  ])("a missing %s fails closed", (_n, path) => {
    const fx = fixture();
    fx.commit({ [path]: null });
    expectFail(exportFx(fx), [`listed but missing: ${path}`], "classify");
  }, TIMEOUT);

  it.each([
    ["unknown kind", "X foo\n", `manifest line ${EXTRA}: X`],
    ["T with one path", "T templates/PROJECT_CONTEXT.md\n", `manifest line ${EXTRA}: T`],
    ["T with three paths", "T a b c\n", `manifest line ${EXTRA}: T`],
    ["S without =>", "S package.json 1 foo\n", `manifest line ${EXTRA}: S`],
    ["second bad version", "version 1.2\n", `manifest line ${EXTRA}: version`],
  ])("a malformed manifest line (%s) fails with its line number", (_n, extra, msg) => {
    expectFail(exportFx(fixture(extra)), [msg], "classify");
  }, TIMEOUT);

  it(
    "a manifest without a valid version line fails",
    () => {
      const fx = fixture();
      fx.commit({ "scripts/template/manifest.txt": MANIFEST_HEAD.replace("version 1.2.3", "version v1") });
      expectFail(exportFx(fx), ["manifest line 2: version", "manifest line 0: version missing"], "classify");
    },
    TIMEOUT,
  );

  it.each([
    ["F absolute", "F /etc/passwd\n", "unsafe path: /etc/passwd"],
    ["F ..", "F ../outside.txt\n", "unsafe path: ../outside.txt"],
    ["F inner ..", "F docs/../README.md\n", "unsafe path: docs/../README.md"],
    ["F .", "F ./README.md\n", "unsafe path: ./README.md"],
    ["F empty segment", "F docs//a.md\n", "unsafe path: docs//a.md"],
    ["F .git segment", "F .git/config\n", "unsafe path: .git/config"],
    ["F .GIT segment (case)", "F sub/.GIT/hooks/pre-commit\n", "unsafe path: sub/.GIT/hooks/pre-commit"],
    ["F backslash", "F ..\\outside.txt\n", "unsafe path: ..\\outside.txt"],
    ["G ..", "G ../package.json\n", "unsafe path: ../package.json"],
    ["T source ..", "T ../../etc/passwd passwd\n", "unsafe path: ../../etc/passwd passwd"],
    ["T output ..", "T README.md ../escape.md\n", "unsafe path: README.md ../escape.md"],
    ["T output absolute", "T README.md /tmp/escape.md\n", "unsafe path: README.md /tmp/escape.md"],
    ["T output .git", "T README.md .git/hooks/post-checkout\n", "unsafe path: README.md .git/hooks/post-checkout"],
  ])("a manifest entry with an unsafe path (%s) fails and writes nothing", (_n, extra, msg) => {
    const r = exportFx(fixture(extra));
    expectFail(r, [msg], "classify");
    expect(existsSync(join(dirname(r.outDir), "escape.md"))).toBe(false);
    expect(existsSync("/tmp/escape.md")).toBe(false);
  }, TIMEOUT);

  it(
    "a P glob with .. is refused as a malformed line (never silently ignored)",
    () => {
      expectFail(exportFx(fixture("P ../**\n")), [`manifest line ${EXTRA}: P`], "classify");
    },
    TIMEOUT,
  );

  it.each([
    ["a T output equal to an F path", "T templates/PROJECT_CONTEXT.md README.md\n", "duplicate output: README.md"],
    [
      "two T entries to one output",
      "T templates/PROJECT_CONTEXT.md OTHER.md\nT templates/template-repo/tasks/README.md OTHER.md\n",
      "duplicate output: OTHER.md",
    ],
    ["a T output equal to a G path", "T templates/PROJECT_CONTEXT.md package.json\n", "duplicate output: package.json"],
    ["a T output overwriting TEMPLATE_VERSION", "T README.md TEMPLATE_VERSION\n", "duplicate output: TEMPLATE_VERSION"],
    ["a T output under an F file", "T templates/PROJECT_CONTEXT.md README.md/x.md\n", "duplicate output: README.md (also a directory)"],
  ])("%s fails as a duplicate output", (_n, extra, msg) => {
    expectFail(exportFx(fixture(extra)), [msg], "classify");
  }, TIMEOUT);

  it(
    "a committed TEMPLATE_VERSION (claiming another source) can't replace the export's own",
    () => {
      const fx = fixture("F TEMPLATE_VERSION\n", "", { TEMPLATE_VERSION: "template-version 9.9.9\nsource-commit 0000\n" });
      expectFail(exportFx(fx), ["duplicate output: TEMPLATE_VERSION"], "classify");
    },
    TIMEOUT,
  );

  it.each([
    ["F under specs/ (with its P glob removed)", "specs/4x/spec.md", "F specs/4x/spec.md\n", {}],
    ["T output under specs/", null, "T README.md specs/README.md\n", {}],
    ["F .gitleaksignore", null, "F .gitleaksignore\n", { ".gitleaksignore": "x\n" }],
    ["T output .GitleaksIgnore in a subdir", null, "T README.md sub/.GitleaksIgnore\n", {}],
  ])("an output that is never allowed (%s) fails", (_n, unP, extra, files) => {
    const fx = new Fx();
    const base = baseFiles(extra);
    if (unP) base["scripts/template/manifest.txt"] = (MANIFEST_HEAD + extra).replace("P specs/**\n", "");
    fx.commit({ ...base, ...(files as Files) });
    const out = /^[FT] (?:\S+ )?(\S+)\n$/.exec(extra)![1];
    expectFailOnly(exportFx(fx), [`output not allowed: ${out}`], "classify");
  }, TIMEOUT);

  it(
    "an F file under tasks/ that no P glob covers is not allowed as an output",
    () => {
      const fx = new Fx();
      const files = baseFiles();
      files["scripts/template/manifest.txt"] = MANIFEST_HEAD.replace("P tasks/**\n", "F tasks/4x/TASK_BRIEF.md\n");
      fx.commit(files);
      expectFail(exportFx(fx), ["output not allowed: tasks/4x/TASK_BRIEF.md"], "classify");
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B1 unusual tree entries (T3: symlinks, gitlinks, traversal names)", () => {
  it.each([
    ["absolute target", "/etc/passwd"],
    ["relative escape", "../../../../etc/shadow"],
  ])("a symlink in the tree (%s) fails with its mode, even when listed as F", (_n, target) => {
    const fx = fixture("F link\n", "", {}, [{ segs: ["link"], mode: "120000", data: target }]);
    const r = exportFx(fx);
    expectFail(r, ["mode 120000: link"], "classify"); // also "listed but missing: link" (the entry is dropped)
    expectNoLeak(r, [target]);
  }, TIMEOUT);

  it(
    "an unlisted symlink in a subdirectory fails too",
    () => {
      const fx = fixture("", "", {}, [{ segs: ["docs", "passwd"], mode: "120000", data: "/etc/passwd" }]);
      expectFailOnly(exportFx(fx), ["mode 120000: docs/passwd"], "classify");
    },
    TIMEOUT,
  );

  it(
    "a submodule (gitlink, mode 160000) fails",
    () => {
      const fx = fixture("F vendor/lib\n", "", {}, [
        { segs: ["vendor", "lib"], mode: "160000", oid: "1234567890abcdef1234567890abcdef12345678" },
      ]);
      expectFail(exportFx(fx), ["mode 160000: vendor/lib"], "classify");
    },
    TIMEOUT,
  );

  it.each([
    ["a '..' file name", ["sub", ".."], "unsafe path: sub/.."],
    ["a '.' file name", ["sub", "."], "unsafe path: sub/."],
    ["a .git directory", [".git", "config"], "unsafe path: .git/config"],
    ["a .Git directory deeper", ["a", ".Git", "hooks", "post-checkout"], "unsafe path: a/.Git/hooks/post-checkout"],
    ["a backslash name", ["..\\..\\evil.txt"], "unsafe path: ..\\..\\evil.txt"],
    ["a newline in the name", ["evil\nexport: PASS"], "unsafe path: evil"],
    ["a terminal escape in the name", ["evil\x1b[2Kname"], "unsafe path: evil"],
  ])("a tree entry with %s fails as unsafe and writes nothing", (_n, segs, msgStart) => {
    const fx = fixture("", "", {}, [{ segs, mode: "100644", data: "payload\n" }]);
    const r = exportFx(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.lines.some((l) => l.startsWith(`export: FAIL ${msgStart}`)), r.out).toBe(true);
    expect(r.out).toContain("problems); nothing written");
    expect(existsSync(r.outDir)).toBe(false);
    expect(existsSync(join(dirname(r.outDir), "evil.txt"))).toBe(false);
  }, TIMEOUT);
  it(
    "a file name can't forge output lines: a failed run prints no 'export: PASS' line and no raw control character",
    () => {
      const fx = fixture("", "", {}, [
        { segs: ["evil\nexport: PASS"], mode: "100644", data: "x\n" },
        { segs: ["esc\x1b[2Kname"], mode: "100644", data: "x\n" },
      ]);
      const r = exportFx(fx);
      expect(r.code, r.out).toBe(1);
      expect(r.lines, r.out).not.toContain("export: PASS");
      expect(/[\x00-\x08\x0b-\x1f\x7f]/.test(r.out), JSON.stringify(r.out)).toBe(false);
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B2 only git objects of the commit (F1, T1, T2)", () => {
  it(
    "untracked .env.local, supabase/.temp/, a staged file and an uncommitted edit are all absent from the tree",
    () => {
      const fx = fixture("", "", { ".gitignore": ".env.local\nsupabase/.temp/\n" });
      fx.commit({ "scripts/template/manifest.txt": MANIFEST_HEAD + "F .gitignore\n" });
      fx.checkout();
      const secret = "SECRET_" + "VALUE_123";
      writeFileSync(join(fx.dir, ".env.local"), `SUPABASE_SERVICE_ROLE_KEY=${secret}\n`);
      mkdirSync(join(fx.dir, "supabase", ".temp"), { recursive: true });
      writeFileSync(join(fx.dir, "supabase", ".temp", "project-ref"), `${REF}\n`);
      writeFileSync(join(fx.dir, "README.md"), "# Edited in the checkout, not committed\n");
      writeFileSync(join(fx.dir, "staged.txt"), "staged only\n");
      fx.git(["add", "staged.txt"]);
      // a checkout manifest that would hide an unlisted file is ignored too
      writeFileSync(join(fx.dir, "scripts/template/manifest.txt"), "garbage\n");
      const r = exportFx(fx);
      expectPass(r);
      const files = listTree(r.outDir);
      expect(files).not.toContain(".env.local");
      expect(files.some((f) => f.startsWith("supabase/.temp"))).toBe(false);
      expect(files).not.toContain("staged.txt");
      expect(readFileSync(join(r.outDir, "README.md"), "utf8")).toBe(
        "# Demo\n\nWrite to dev@example.com. Built with https://github.com/vitejs/vite.\n",
      );
      expectNoLeak(r, [secret]);
    },
    TIMEOUT,
  );

  it(
    "the checkout's manifest can't classify a file the commit leaves unlisted",
    () => {
      const fx = fixture("", "", { "lib/new.ts": "x\n" });
      fx.checkout();
      writeFileSync(join(fx.dir, "scripts/template/manifest.txt"), MANIFEST_HEAD + "P lib/**\n");
      expectFail(exportFx(fx), ["unlisted: lib/new.ts"], "classify");
    },
    TIMEOUT,
  );

  it(
    "$Format:%an$ is exported verbatim; attributes (export-subst, eol, filter) and a configured filter don't apply",
    () => {
      const fmt = "version: $Format:%an <%ae>$ $Format:%H$\n";
      const fx = fixture("F .gitattributes\nF docs/version.md\n", "", {
        ".gitattributes": "* export-subst\n*.md text eol=crlf filter=evil\n",
        "docs/version.md": fmt,
      });
      fx.checkout();
      const marker = join(fx.dir, "..", `pwned-${Date.now()}`);
      fx.git(["config", "filter.evil.smudge", `touch '${marker}'; cat`]);
      fx.git(["config", "filter.evil.clean", `touch '${marker}'; cat`]);
      fx.git(["config", "filter.evil.required", "true"]);
      writeFileSync(join(fx.dir, ".git", "info", "attributes"), "* -text\n");
      const r = exportFx(fx);
      expectPass(r);
      expect(readFileSync(join(r.outDir, "docs/version.md"), "utf8")).toBe(fmt);
      expect(readFileSync(join(r.outDir, "README.md"), "utf8")).not.toContain("\r\n");
      expect(existsSync(marker)).toBe(false);
      expectNoLeak(r, ["Fixture Author"]);
    },
    TIMEOUT,
  );

  it(
    "git replace objects are not followed (--no-replace-objects): the commit's own blob is exported",
    () => {
      const fx = fixture();
      const orig = fx.oidOf("README.md");
      const evil = fx.blob("# replaced via refs/replace\n");
      fx.git(["replace", orig, evil]);
      const r = exportFx(fx);
      expectPass(r);
      expect(readFileSync(join(r.outDir, "README.md"), "utf8")).toContain("# Demo");
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B4 substitutions (exact counts)", () => {
  it.each([
    ["found 2 for 1", { "package.json": '{\n  "name": "automation-test",\n  "x": { "name": "automation-test", }\n}\n' }, "substitution: package.json expected 1, found 2"],
    ["found 0 for 1", { "package.json": '{\n  "name": "renamed",\n  "version": "0.1.0"\n}\n' }, "substitution: package.json expected 1, found 0"],
    ["found 1 for 2", { "package-lock.json": LOCK().replace('"name": "automation-test",', '"name": "other",') }, "substitution: package-lock.json expected 2, found 1"],
    ["case differs", { "supabase/config.toml": 'project_id = "automationtest"\n' }, "substitution: supabase/config.toml expected 1, found 0"],
  ])("a substitution with the wrong count (%s) fails, the out dir is removed", (_n, files, msg) => {
    const fx = fixture("", "", files as Files);
    const out = tempDir("export-empty-");
    const r = exportFx(fx, "HEAD", { out });
    expectFail(r, [msg], "checks");
    expectNoLeak(r, ['"name": "automation-test"']);
  }, TIMEOUT);

  it(
    "several S lines on one file apply in order, each with its own count",
    () => {
      const fx = fixture(
        "G docs/two.md\nS docs/two.md 2 alpha => beta\nS docs/two.md 3 beta => gamma\n",
        "",
        { "docs/two.md": "alpha alpha beta\n" },
      );
      const r = exportFx(fx);
      expectPass(r);
      expect(readFileSync(join(r.outDir, "docs/two.md"), "utf8")).toBe("gamma gamma gamma\n");
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B5 (a) deny list (real checks.txt), contents and file names", () => {
  const plant = (name: string, data: Content, extra = ""): Fx =>
    fixture(`F ${name}\n${extra}`, "", { [name]: data });

  it.each([
    ["in a comment", "// built for AutomationTest\n"],
    ["lower case", "automationtest\n"],
    ["spaced", "Automation Test\n"],
    ["snake case", "AUTOMATION_TEST\n"],
    ["dotted", "a.u.t.o.m.a.t.i.o.n.t.e.s.t\n"],
    ["split over two lines", "automation\n   test\n"],
    ["split into string pieces", 'const n = "auto" + "mation" + "Test";\n'],
    ["owner in mixed case with a space", "by Master Ege96\n"],
    ["owner split by punctuation", "m-a-s-t-e-r_e.g.e/96\n"],
    ["zero-width space inside", "Automation​Test\n"],
    ["UTF-16 encoded", Buffer.from("x AutomationTest x", "utf16le")],
    ["app id with separators", "app 60-43-332\n"],
  ])("a deny value %s fails, naming the file, never the value", (_n, data) => {
    const r = exportFx(plant("docs/notes.md", data));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("export: FAIL deny-list: docs/notes.md");
    expect(existsSync(r.outDir)).toBe(false);
    expectNoLeak(r, ["automationtest", "automation test", "masterege96", "master ege96", "6043332", "60-43-332"]);
  }, TIMEOUT);

  it(
    "a deny value inside an allowlisted binary still fails (binaries included)",
    () => {
      const data = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]), Buffer.from("tEXtmasterege96"), Buffer.from([0, 1, 2])]);
      const fx = new Fx();
      const oid = fx.blob(data);
      fx.commit({ ...baseFiles("F img/logo.png\n", `binary ${oid} img/logo.png\n`), "img/logo.png": data });
      const r = exportFx(fx);
      expectFailOnly(r, ["deny-list: img/logo.png"], "checks");
    },
    TIMEOUT,
  );

  it.each([
    ["Master Ege96 in mixed case", "docs/Master Ege96.md"],
    ["split across directories", "master/EGE96/notes.md"],
    ["AutomationTest in a dir name", "Automation-Test/readme.md"],
  ])("a deny value in a file name (%s) fails", (_n, name) => {
    const r = exportFx(plant(name, "clean\n"));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(`export: FAIL deny-list in file name: ${name}`);
    expect(existsSync(r.outDir)).toBe(false);
  }, TIMEOUT);

  it(
    "a deny value via a T output name fails too",
    () => {
      const r = exportFx(fixture("T templates/PROJECT_CONTEXT.md docs/AutomationTest.md\n"));
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("export: FAIL deny-list in file name: docs/AutomationTest.md");
    },
    TIMEOUT,
  );

  it(
    "a deny value at the end of a 4 MB file is found",
    () => {
      const big = `${"lorem ipsum dolor sit amet\n".repeat(160_000)}masterege96\n`;
      const r = exportFx(plant("docs/big.md", big));
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("export: FAIL deny-list: docs/big.md");
    },
    TIMEOUT,
  );

  it(
    "P files may hold deny values (they are never exported); the base fixture's pilot files prove it",
    () => {
      expectPass(exportFx(fixture()));
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B5 (b) shape scan", () => {
  const plantLine = (line: string, extraChecks = ""): Fx =>
    fixture("F docs/shape.md\n", extraChecks, { "docs/shape.md": `first line\n${line}\n` });

  it.each([
    ["ref", `ref = "${REF}"`, REF],
    ["ref", `https://${REF}.supabase.co`, REF],
    ["supabase host", "https://abcd1234.supabase.co/rest/v1", "abcd1234.supabase.co"],
    ["supabase host", "postgres://db.prodhost.SUPABASE.COM:5432", "prodhost"],
    ["vercel host", "https://my-app-git-main.vercel.app", "my-app-git-main"],
    ["e-mail", `contact ${GMAIL}`, GMAIL],
    ["e-mail", "mail someone@anthropic.com", "someone@anthropic.com"],
    ["e-mail", "x@sub.example.com.evil.io", "evil.io"],
    ["github owner", "https://github.com/someowner/repo", "someowner"],
    ["github owner", "git@github.com:SomeOwner/repo.git", "someowner"],
    ["session link", `see ${SESSION}`, "session_01AbCdEf"],
  ])("a planted %s (%s) fails with path and line, never the value", (kind, line, secret) => {
    const r = exportFx(plantLine(line));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(`export: FAIL shape ${kind}: docs/shape.md:2`);
    expect(existsSync(r.outDir)).toBe(false);
    expectNoLeak(r, [secret]);
  }, TIMEOUT);

  it.each([
    ["an allowlisted word", "new FinalizationRegistry() // finalizationregistry"],
    ["21 letters", `${REF}x`],
    ["19 letters", REF.slice(1)],
    ["upper case 20", REF.toUpperCase()],
    ["api.supabase.com", "https://api.supabase.com/v1/projects"],
    ["the <ref> placeholder", "https://<ref>.supabase.co"],
    ["an allowlisted pooler host", "aws-0-eu-west-1.pooler.supabase.com"],
    ["example e-mails", "a@example.com b@example.test c@example.invalid d@test.local e@email.com"],
    ["the Claude co-author e-mail", "Co-Authored-By: Claude <noreply@anthropic.com>"],
    ["allowlisted github owners", "https://github.com/vitejs/vite and github.com/gitleaks/gitleaks"],
  ])("no hit for %s", (_n, line) => {
    expectPass(exportFx(plantLine(line)));
  }, TIMEOUT);

  it(
    "all shape hits are reported at once, each with its line",
    () => {
      const fx = fixture("F docs/many.md\n", "", {
        "docs/many.md": `ok\n${REF}\nok\n${GMAIL}\nhttps://x.vercel.app\n`,
      });
      const r = exportFx(fx);
      expectFail(r, ["shape ref: docs/many.md:2", "shape e-mail: docs/many.md:4", "shape vercel host: docs/many.md:5"], "checks");
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B5 (c) hashed deny entries and --hash", () => {
  it(
    "--hash prints the sha256 of the trimmed, lowercased value and never echoes it",
    () => {
      const r = run(ROOT, ["--hash"], { input: "  Jane.Doe@Corp.IO \n" });
      expect(r.code, r.out).toBe(0);
      expect(r.out).toBe(`hash ${sha256("jane.doe@corp.io")}\n`);
      expectNoLeak(r, ["jane"]);
    },
    TIMEOUT,
  );

  it(
    "--hash with an empty value exits 2",
    () => {
      const r = run(ROOT, ["--hash"], { input: "  \n" });
      expect(r.code, r.out).toBe(2);
      expect(r.out).not.toContain("hash ");
    },
    TIMEOUT,
  );

  it.each([
    ["a word", "secretref", "docs/h.md", "the ref SecretRef is here\n"],
    ["a host name", "prod.secret-host.io", "docs/h.md", "url https://Prod.Secret-Host.io/x\n"],
    ["an e-mail", "jane.doe@corp.io", "docs/h.md", "mail Jane.Doe@corp.io today\n"],
    ["a word in a file name", "secretref", "docs/secretref-notes.md", "clean\n"],
    ["a word inside an allowlisted binary", "secretref", "img/b.bin", Buffer.from([0, 1, 0x73, 0x65, 0x63, 0x72, 0x65, 0x74, 0x72, 0x65, 0x66, 0, 2])],
  ])("a hashed %s in the tree fails without printing the value", (_n, value, path, data) => {
    const hashLine = run(ROOT, ["--hash"], { input: value }).out; // the line --hash prints, as the person would paste it
    const fx = new Fx();
    const isBin = Buffer.isBuffer(data);
    const oid = fx.blob(data);
    fx.commit({ ...baseFiles(`F ${path}\n`, hashLine + (isBin ? `binary ${oid} ${path}\n` : "")), [path]: data });
    const r = exportFx(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(`export: FAIL hashed value: ${path}`);
    expect(existsSync(r.outDir)).toBe(false);
    if (!path.includes("secretref")) expectNoLeak(r, [value]);
  }, TIMEOUT);

  it(
    "a hashed two-word value (a person's real name, as the handoff plans) is found in the tree",
    () => {
      const hashLine = run(ROOT, ["--hash"], { input: "Jane Doe" }).out;
      expect(hashLine).toBe(`hash ${sha256("jane doe")}\n`);
      const fx = fixture("F docs/authors.md\n", hashLine, { "docs/authors.md": "Written by Jane Doe.\n" });
      const r = exportFx(fx);
      expect(r.code, `a hashed real name with a space never matches any token:\n${r.out}`).toBe(1);
      expect(r.out).toContain("export: FAIL hashed value: docs/authors.md");
    },
    TIMEOUT,
  );

  it(
    "a hashed value that is absent gives no hit",
    () => {
      const hashLine = run(ROOT, ["--hash"], { input: "notpresentanywhere" }).out;
      expectPass(exportFx(fixture("", hashLine)));
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B5 (d) gitleaks with the export's own config (stub)", () => {
  const leaky = (extraManifest = "", extra: Files = {}, line = `aws_key = "${FAKE_KEY}"`): Fx =>
    fixture(`F docs/creds.md\n${extraManifest}`, "", { "docs/creds.md": `config\n${line}\n`, ...extra });

  it(
    "a planted fake key fails as gitleaks: <path>:<line> <rule>, out dir removed, key never printed",
    () => {
      const out = tempDir("export-empty-");
      const r = exportFx(leaky(), "HEAD", { out, env: { STUB_GL_MODE: "noisy" } });
      expectFailOnly(r, ["gitleaks: docs/creds.md:2 aws-access-token"], "checks");
      expectNoLeak(r, [FAKE_KEY]);
    },
    TIMEOUT,
  );

  it(
    "the call: gitleaks dir <out> with the commit's config, --redact, --ignore-gitleaks-allow, an empty ignore path, " +
      "a temp cwd, no GITLEAKS_* env; the temp dir is removed afterwards",
    () => {
      const fx = fixture();
      fx.checkout();
      // the checkout's config (would mute everything) is not what gitleaks gets
      writeFileSync(join(fx.dir, "scripts/template/gitleaks.toml"), "[allowlist]\npaths = ['.*']\n");
      const r = exportFx(fx, "HEAD", { env: { GITLEAKS_CONFIG: "/nonexistent.toml", GITLEAKS_ENABLE_X: "1" } });
      expectPass(r);
      const log = r.log!;
      expect(log, "the stub gitleaks was not called").not.toBeNull();
      expect(log.argv[0]).toBe("dir");
      expect(log.argv[1]).toBe(r.outDir);
      expect(log.config).toBe(REAL_GITLEAKS_CFG);
      expect(log.argv).toContain("--redact");
      expect(log.argv).toContain("--ignore-gitleaks-allow");
      const ip = log.argv[log.argv.indexOf("--gitleaks-ignore-path") + 1];
      expect(ip).toBeTruthy();
      expect(log.gitleaksEnv).toEqual([]);
      expect(log.cwd.startsWith(r.outDir)).toBe(false);
      expect(log.cwd.startsWith(fx.dir)).toBe(false);
      expect(readdirSync(r.tmp)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "a gitleaks:allow comment on the key's line doesn't mute it",
    () => {
      const r = exportFx(leaky("", {}, `aws_key = "${FAKE_KEY}" # gitleaks:allow`));
      expectFail(r, ["gitleaks: docs/creds.md:2 aws-access-token"], "checks");
    },
    TIMEOUT,
  );

  it(
    "a .gitleaks.toml in the tree with an allowlist doesn't mute it",
    () => {
      const fx = leaky("F .gitleaks.toml\n", { ".gitleaks.toml": "[extend]\nuseDefault = true\n[allowlist]\npaths = ['''.*''']\n" });
      expectFail(exportFx(fx), ["gitleaks: docs/creds.md:2 aws-access-token"], "checks");
    },
    TIMEOUT,
  );

  it(
    "GITLEAKS_CONFIG pointing at a muting config doesn't mute it",
    () => {
      const muting = join(tempDir("export-mute-"), "mute.toml");
      writeFileSync(muting, "[allowlist]\npaths = ['''.*''']\n");
      const r = exportFx(leaky(), "HEAD", { env: { GITLEAKS_CONFIG: muting, GITLEAKS_CONFIG_TOML: "[allowlist]" } });
      expectFail(r, ["gitleaks: docs/creds.md:2 aws-access-token"], "checks");
    },
    TIMEOUT,
  );

  it(
    "a .gitleaksignore in the cwd of the export doesn't mute it",
    () => {
      const fx = leaky();
      fx.checkout();
      writeFileSync(join(fx.dir, ".gitleaksignore"), "docs/creds.md:aws-access-token:2\n");
      expectFail(exportFx(fx), ["gitleaks: docs/creds.md:2 aws-access-token"], "checks");
    },
    TIMEOUT,
  );

  it(
    "exit 3 when gitleaks is not on PATH; the out dir is removed (also an existing empty one)",
    () => {
      const out = tempDir("export-empty-");
      const r = exportFx(fixture(), "HEAD", { out, path: gitOnlyBin });
      expectFailOnly(r, ["gitleaks: not found on PATH"], "checks", 3);
    },
    TIMEOUT,
  );

  it.each([
    ["exits 2 (error)", "error"],
    ["is killed", "kill"],
  ])("exit 3 when gitleaks %s; the out dir is removed", (_n, mode) => {
    const r = exportFx(fixture(), "HEAD", { env: { STUB_GL_MODE: mode } });
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain("export: FAIL gitleaks: failed to run");
    expect(r.lines[r.lines.length - 1]).toBe(`export: FAIL (${r.lines.length - 1} problems); ${r.outDir} removed`);
    expect(existsSync(r.outDir)).toBe(false);
  }, TIMEOUT);

  it(
    "gitleaks exit 1 without a readable report still fails (exit 1)",
    () => {
      const r = exportFx(leaky(), "HEAD", { env: { STUB_GL_MODE: "noreport" } });
      expectFailOnly(r, ["gitleaks: findings (report unreadable)"], "checks");
    },
    TIMEOUT,
  );

  it(
    "with all other checks clean, a fake key is the only problem, and other checks' problems are listed with it",
    () => {
      const fx = leaky("", {}, `aws_key = "${FAKE_KEY}" ${GMAIL}`);
      expectFailOnly(exportFx(fx), ["gitleaks: docs/creds.md:2 aws-access-token", "shape e-mail: docs/creds.md:2"], "checks");
    },
    TIMEOUT,
  );
});

// Real gitleaks (CI's verify job installs 8.30.1): the fake key and the muting .gitleaks.toml, end to end.
describe("export-template: AC-B5 (d) with the real gitleaks", () => {
  const need = () => {
    if (!realGitleaks && process.env.CI === "true") throw new Error("gitleaks not on PATH in CI");
    return Boolean(realGitleaks);
  };
  const realPath = () => `${dirname(realGitleaks)}${delimiter}${process.env.PATH ?? ""}`;

  it(
    "a planted fake key fails, also with gitleaks:allow and a muting .gitleaks.toml in the tree; a clean tree passes",
    () => {
      if (!need()) return;
      const fx = fixture("F docs/creds.md\nF .gitleaks.toml\n", "", {
        "docs/creds.md": `config\naws_key = "${FAKE_KEY}" # gitleaks:allow\n`,
        ".gitleaks.toml": "[extend]\nuseDefault = true\n[allowlist]\npaths = ['''.*''']\n",
      });
      const r = exportFx(fx, "HEAD", { path: realPath() });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toMatch(/export: FAIL gitleaks: docs\/creds\.md:2 aws-access-token/);
      expectNoLeak(r, [FAKE_KEY]);
      expect(existsSync(r.outDir)).toBe(false);
      expectPass(exportFx(fixture(), "HEAD", { path: realPath() }));
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B5 (e) binaries", () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);

  it(
    "an unlisted binary fails",
    () => {
      const r = exportFx(fixture("F img/logo.png\n", "", { "img/logo.png": PNG }));
      expectFailOnly(r, ["binary not allowlisted: img/logo.png"], "checks");
    },
    TIMEOUT,
  );

  it(
    "invalid UTF-8 without a NUL byte counts as binary",
    () => {
      const r = exportFx(fixture("F docs/latin.txt\n", "", { "docs/latin.txt": Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]) }));
      expectFailOnly(r, ["binary not allowlisted: docs/latin.txt"], "checks");
    },
    TIMEOUT,
  );

  it(
    "an allowlisted binary (blob id and path) passes; a wrong blob id or another path fails",
    () => {
      const fx = new Fx();
      const oid = fx.blob(PNG);
      fx.commit({ ...baseFiles("F img/logo.png\n", `binary ${oid} img/logo.png\n`), "img/logo.png": PNG });
      expectPass(exportFx(fx));
      const other = Buffer.concat([PNG, Buffer.from([1])]);
      fx.commit({ "img/logo.png": other });
      expectFailOnly(exportFx(fx), ["binary not allowlisted: img/logo.png"], "checks");
      const fx2 = new Fx();
      fx2.commit({ ...baseFiles("F img/other.png\n", `binary ${oid} img/logo.png\n`), "img/other.png": PNG });
      expectFailOnly(exportFx(fx2), ["binary not allowlisted: img/other.png"], "checks");
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: AC-B5 (f) lockfile (F4)", () => {
  it.each([
    ["http resolved", { resolved: "http://registry.npmjs.org/evil/-/evil-1.0.0.tgz", integrity: "sha512-B" }],
    ["another registry", { resolved: "https://registry.npmjs.org.evil.example/evil/-/evil-1.0.0.tgz", integrity: "sha512-B" }],
    ["a git url", { resolved: "git+ssh://git@example.com/evil.git#abc", integrity: "sha512-B" }],
    ["a tarball url", { resolved: "https://example.com/evil-1.0.0.tgz", integrity: "sha512-B" }],
    ["no integrity", { resolved: "https://registry.npmjs.org/evil/-/evil-1.0.0.tgz" }],
    ["no resolved", { version: "1.0.0", integrity: "sha512-B" }],
    ["a link", { resolved: "../evil", link: true }],
  ])("a package with %s fails as lockfile: <key>", (_n, entry) => {
    const r = exportFx(fixture("", "", { "package-lock.json": LOCK({ "node_modules/evil": entry }) }));
    expectFailOnly(r, ["lockfile: node_modules/evil"], "checks");
  }, TIMEOUT);

  it(
    "an inBundle entry is skipped",
    () => {
      expectPass(exportFx(fixture("", "", { "package-lock.json": LOCK({ "node_modules/a/node_modules/b": { version: "1.0.0", inBundle: true } }) })));
    },
    TIMEOUT,
  );

  it(
    "a lockfile that isn't JSON fails",
    () => {
      const notJson = '{ "name": "automation-test", "packages": { "": { "name": "automation-test", } \n';
      expectFailOnly(exportFx(fixture("", "", { "package-lock.json": notJson })), ["lockfile: not JSON"], "checks");
    },
    TIMEOUT,
  );
});

// =====================================================================================================
describe("export-template: checks.txt itself", () => {
  it(
    "a malformed checks line fails closed with its line number",
    () => {
      const lines = REAL_CHECKS.split("\n").length;
      const r = exportFx(fixture("", "deny\nfoo bar\n"));
      expectFail(r, [`checks line ${lines}: deny`, `checks line ${lines + 1}: foo`], "checks");
    },
    TIMEOUT,
  );

  // Task 4ie (4ic follow-up 7): a hash line that can never match fails instead of checking nothing.
  it.each([
    ["63 hex characters", `hash ${"a".repeat(63)}`],
    ["65 hex characters", `hash ${"a".repeat(65)}`],
    ["upper-case hex", `hash ${sha256("x").toUpperCase()}`],
    ["a non-hex character", `hash ${"g".repeat(64)}`],
    ["a second word", `hash ${sha256("x")} extra`],
    ["no value", "hash"],
    ["the raw value instead of its hash", "hash jane.doe@corp.io"],
  ])(
    "a malformed hash line (%s) fails closed with its line number, value not printed",
    (_n, bad) => {
      const lines = REAL_CHECKS.split("\n").length;
      const r = exportFx(fixture("", `${bad}\n`));
      expectFailOnly(r, [`checks line ${lines}: hash (not 64 lowercase hex characters)`], "checks");
      expectNoLeak(r, ["jane.doe"]);
    },
    TIMEOUT,
  );
});

// =====================================================================================================
// Task 4ie (4ic follow-up 6): scripts/template/checks.local.txt, git-ignored, adds hash lines kept off the public repo.
describe("export-template: the local checks file", () => {
  const LOCAL = "scripts/template/checks.local.txt";
  const withLocal = (fx: Fx, text: string): Fx => {
    mkdirSync(join(fx.dir, "scripts", "template"), { recursive: true });
    writeFileSync(join(fx.dir, LOCAL), text);
    return fx;
  };
  const planted = () => fixture("F docs/h.md\n", "", { "docs/h.md": "Mail second.person@example.com for access.\n" });

  it(
    "no local file: the planted value passes (the committed checks don't name it) and no local line is printed",
    () => {
      const r = exportFx(planted());
      expectPass(r);
      expect(r.out).not.toContain("local checks");
    },
    TIMEOUT,
  );

  it(
    "a local hash line catches the value; the FAIL names the path only, never the value",
    () => {
      const line = run(ROOT, ["--hash"], { input: "second.person@example.com" }).out;
      const r = exportFx(withLocal(planted(), `# my second e-mail\n\n${line}`));
      expectFailOnly(r, ["hashed value: docs/h.md"], "checks");
      expectNoLeak(r, ["second.person"]);
    },
    TIMEOUT,
  );

  it(
    "a local file without a hit: PASS, and the output says the local file was read",
    () => {
      const line = run(ROOT, ["--hash"], { input: "absent.person@example.com" }).out;
      const r = exportFx(withLocal(planted(), line));
      expectPass(r);
      expect(r.lines).toContain(`export: local checks read: ${LOCAL}`);
    },
    TIMEOUT,
  );

  it(
    "the local file is never exported and the tree id doesn't depend on it",
    () => {
      const fx = planted();
      const a = exportFx(fx);
      expectPass(a);
      const line = run(ROOT, ["--hash"], { input: "absent.person@example.com" }).out;
      const b = exportFx(withLocal(fx, line));
      expectPass(b);
      expect(listTree(b.outDir)).not.toContain(LOCAL);
      expect(b.lines.find((l) => l.startsWith("export: tree "))).toBe(a.lines.find((l) => l.startsWith("export: tree ")));
    },
    TIMEOUT,
  );

  it.each([
    ["a deny line (it could only be read from the working tree)", "deny somebody"],
    ["an owner line (it would relax the shape scan)", "owner somebody"],
    ["a host line (it would relax the shape scan)", "host x.supabase.co"],
    ["a word line", "word abcdefghijabcdefghij"],
    ["a binary line", "binary 0123 docs/x.bin"],
  ])(
    "%s -> FAIL naming the local line; only hash lines are allowed there",
    (_n, text) => {
      const r = exportFx(withLocal(planted(), `# note\n${text}\n`));
      expectFailOnly(r, ["local checks line 2: not a hash line"], "checks");
    },
    TIMEOUT,
  );

  it(
    "a raw value written instead of its hash line is never printed (security gate 4ie-1, finding 1)",
    () => {
      const r = exportFx(withLocal(planted(), "someone.probe@example.org\nhash someone.probe@example.org\n"));
      expectFailOnly(r, ["local checks line 1: not a hash line", "local checks line 2: hash (not 64 lowercase hex characters)"], "checks");
      expectNoLeak(r, ["someone.probe"]);
    },
    TIMEOUT,
  );

  it(
    "a malformed local hash line fails closed with its line number",
    () => {
      const r = exportFx(withLocal(planted(), `hash ${"A".repeat(64)}\n`));
      expectFailOnly(r, ["local checks line 1: hash (not 64 lowercase hex characters)"], "checks");
    },
    TIMEOUT,
  );

  it(
    "the local file committed -> FAIL before anything is written",
    () => {
      const line = run(ROOT, ["--hash"], { input: "absent.person@example.com" }).out;
      const r = exportFx(fixture("", "", { [LOCAL]: line }));
      expectFailOnly(r, [`committed: ${LOCAL} (keep it on your machine; it is git-ignored)`], "classify");
    },
    TIMEOUT,
  );

  it(
    "the local path is a symlink or a directory -> FAIL before anything is written (never followed)",
    () => {
      const fx = planted();
      mkdirSync(join(fx.dir, "scripts", "template"), { recursive: true });
      const target = join(tempDir("export-local-target-"), "elsewhere.txt");
      writeFileSync(target, "hash " + sha256("x") + "\n");
      symlinkSync(target, join(fx.dir, LOCAL));
      expectFailOnly(exportFx(fx), [`not a regular file: ${LOCAL}`], "classify");
      const fx2 = planted();
      mkdirSync(join(fx2.dir, LOCAL), { recursive: true });
      expectFailOnly(exportFx(fx2), [`not a regular file: ${LOCAL}`], "classify");
      // a symlinked folder above it is not followed either
      const fx3 = planted();
      const elsewhere = tempDir("export-local-dir-");
      writeFileSync(join(elsewhere, "checks.local.txt"), "hash " + sha256("x") + "\n");
      mkdirSync(join(fx3.dir, "scripts"), { recursive: true });
      symlinkSync(elsewhere, join(fx3.dir, "scripts", "template"));
      expectFailOnly(exportFx(fx3), [`not a regular file: ${LOCAL}`], "classify");
    },
    TIMEOUT,
  );

  it("the repo ignores the local file (scripts/template/.gitignore, never exported), so it can't be added by accident", () => {
    const r = spawnSync("git", ["check-ignore", "-q", "--no-index", LOCAL], { cwd: ROOT });
    expect(r.status).toBe(0);
  });
});

// =====================================================================================================
// The real classification, on this worktree's HEAD.
describe("export-template: the real tree (AC-B2, B3, B4, B6, B7)", () => {
  let base = "";
  let outA = "";
  let outB = "";
  let resA: Result | null = null;
  let resB: Result | null = null;
  const show = (p: string) => execFileSync("git", ["show", `HEAD:${p}`], { cwd: ROOT, env: cleanEnv(), maxBuffer: 1 << 28 });
  const manifest = () =>
    show("scripts/template/manifest.txt")
      .toString("utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));

  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), "export-real-"));
    outA = join(base, "a");
    outB = join(base, "b");
    resA = run(ROOT, ["HEAD", outA]);
    resB = run(ROOT, ["HEAD", outB]);
  }, TIMEOUT);
  afterAll(() => {
    if (base) rmSync(base, { recursive: true, force: true });
  });

  it("exports HEAD with PASS", () => {
    expect(resA!.code, resA!.out).toBe(0);
    expect(resA!.lines[resA!.lines.length - 1]).toBe("export: PASS");
  });

  it("AC-B2: the file list equals F + G + T outputs + TEMPLATE_VERSION, with no .git", () => {
    const want = new Set<string>(["TEMPLATE_VERSION"]);
    for (const l of manifest()) {
      const [kind, ...rest] = l.split(/\s+/);
      if (kind === "F" || kind === "G") want.add(l.slice(kind.length).trim());
      if (kind === "T") want.add(rest[1]);
    }
    expect(listTree(outA)).toEqual([...want].sort());
    expect(listTree(outA).some((p) => p.split("/").includes(".git"))).toBe(false);
  });

  it("AC-B2/B4: F files are the commit's blobs; G files differ only by their S lines; PROJECT_CONTEXT.md is the template", () => {
    const subs = new Map<string, { n: number; from: string; to: string }[]>();
    const lines = manifest();
    for (const l of lines) {
      const m = /^S\s+(\S+)\s+(\d+)\s+(.+?) => (.*)$/.exec(l);
      if (m) subs.set(m[1], [...(subs.get(m[1]) ?? []), { n: Number(m[2]), from: m[3], to: m[4] }]);
    }
    for (const l of lines) {
      const [kind] = l.split(/\s+/);
      const p = l.slice(kind.length).trim();
      if (kind === "F") expect(readFileSync(join(outA, p)), p).toEqual(show(p));
      if (kind === "G") {
        let text = show(p).toString("utf8");
        for (const s of subs.get(p) ?? []) {
          expect(text.split(s.from).length - 1, `${p}: ${s.from}`).toBe(s.n);
          text = text.split(s.from).join(s.to);
        }
        expect(readFileSync(join(outA, p), "utf8"), p).toBe(text);
      }
    }
    expect(readFileSync(join(outA, "PROJECT_CONTEXT.md"))).toEqual(show("templates/PROJECT_CONTEXT.md"));
    expect(JSON.parse(readFileSync(join(outA, "package.json"), "utf8")).name).toBe("{{PROJECT_SLUG}}");
    const lock = JSON.parse(readFileSync(join(outA, "package-lock.json"), "utf8"));
    expect(lock.name).toBe("{{PROJECT_SLUG}}");
    expect(lock.packages[""].name).toBe("{{PROJECT_SLUG}}");
    expect(readFileSync(join(outA, "supabase/config.toml"), "utf8")).toMatch(/^project_id = "\{\{PROJECT_SLUG\}\}"$/m);
  });

  it("AC-B3: the export script, its lists and every T source sit under protected paths and are never exported", () => {
    const gate = readFileSync(join(ROOT, "scripts", "gate-check.sh"), "utf8");
    const m = /^PROTECTED_SPEC=\(([^)]*)\)/m.exec(gate);
    expect(m).not.toBeNull();
    const spec = m![1].split(/\s+/).filter(Boolean);
    const isProtected = (p: string) => spec.some((s) => p === s || p.startsWith(`${s}/`));
    const sources = [
      "scripts/export-template.mjs",
      ...execFileSync("git", ["ls-tree", "-r", "--name-only", "HEAD", "scripts/template"], { cwd: ROOT, env: cleanEnv(), encoding: "utf8" })
        .split("\n")
        .filter(Boolean),
      ...manifest()
        .filter((l) => l.startsWith("T "))
        .map((l) => l.split(/\s+/)[1]),
    ];
    for (const f of ["scripts/template/manifest.txt", "scripts/template/checks.txt", "scripts/template/gitleaks.toml"])
      expect(sources).toContain(f);
    for (const s of sources) expect(isProtected(s), `${s} is not under PROTECTED_SPEC`).toBe(true);
    const exported = listTree(outA);
    expect(exported).not.toContain("scripts/export-template.mjs");
    expect(exported.some((p) => p.startsWith("scripts/template/") || p.startsWith("templates/template-repo/"))).toBe(false);
    expect(exported).not.toContain("tests/integration/export-template.test.ts");
  });

  it("AC-B6: tasks/ holds only the skeleton, no specs/; board.sh and lessons.sh exit 0 there", () => {
    const exported = listTree(outA);
    const tasks = exported.filter((p) => p.startsWith("tasks/"));
    const tSkeleton = manifest()
      .filter((l) => l.startsWith("T "))
      .map((l) => l.split(/\s+/)[2])
      .filter((p) => p.startsWith("tasks/"));
    expect(tasks).toEqual(tSkeleton.sort());
    expect(tasks).toContain("tasks/README.md");
    expect(tasks.some((p) => p.startsWith("tasks/decisions/"))).toBe(true);
    // The one brief in the export is the template repo's own maintenance brief (Q5), which bootstrap removes.
    expect(tasks.filter((p) => /TASK_BRIEF\.md$|lessons\.md$/.test(p))).toEqual(["tasks/template/TASK_BRIEF.md"]);
    expect(exported.some((p) => p.startsWith("specs/"))).toBe(false);
    for (const s of ["scripts/board.sh", "scripts/lessons.sh"]) {
      const r = spawnSync("bash", [s], { cwd: outA, env: cleanEnv(), encoding: "utf8" });
      expect(r.status, `${s}: ${r.stdout}${r.stderr}`).toBe(0);
    }
  });

  it("Q5: the maintenance brief's allowed paths cover every exported file, so a release PR passes the scope check", () => {
    const brief = readFileSync(join(outA, "tasks/template/TASK_BRIEF.md"), "utf8");
    const block = brief.split("**Allowed paths**")[1].split("```")[1];
    const globs = block
      .split("\n")
      .map((l) => l.replace(/#.*$/, "").trim())
      .filter(Boolean);
    expect(globs.some((g) => g.startsWith("!"))).toBe(false);
    // toRe below treats "[" literally, while a shell `case` pattern doesn't: keep the brief free of it (review nit 16).
    expect(globs.some((g) => g.includes("["))).toBe(false);
    // verify.sh matches with a shell `case` pattern, where `*` also matches `/`.
    const toRe = (g: string) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\?/g, ".")}$`);
    const res = globs.map(toRe);
    const uncovered = listTree(outA).filter((p) => !p.startsWith("tasks/") && !res.some((r) => r.test(p)));
    expect(uncovered).toEqual([]);
    // The branch name verify.sh reads the brief from: release/template-<version> -> tasks/template/TASK_BRIEF.md.
    // Runs the exported verify.sh's own sed expression, so a change there shows up here (review nit 16).
    const idLine = readFileSync(join(outA, "scripts/verify.sh"), "utf8").split("\n").find((l) => /^\s*TASK_ID=/.test(l));
    const sedExpr = /sed -nE '([^']+)'/.exec(idLine ?? "")?.[1];
    expect(sedExpr, `TASK_ID line in verify.sh: ${idLine}`).toBeTruthy();
    const id = spawnSync("sed", ["-nE", sedExpr!], { input: "release/template-0.1.1", encoding: "utf8" });
    expect(id.stdout).toBe("template");
  });

  it("AC-B7: a second run is byte-identical, same tree id (= git write-tree), TEMPLATE_VERSION names version and sha only", () => {
    expect(resB!.code, resB!.out).toBe(0);
    expect(snapshot(outA)).toEqual(snapshot(outB));
    for (const p of listTree(outA)) expect(statSync(join(outA, p)).mode).toBe(statSync(join(outB, p)).mode);
    const ta = resA!.lines.find((l) => l.startsWith("export: tree "));
    expect(ta).toMatch(/^export: tree [0-9a-f]{40}$/);
    expect(resB!.lines.find((l) => l.startsWith("export: tree "))).toBe(ta);
    expect(ta).toBe(`export: tree ${writeTree(outA)}`);
    const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, env: cleanEnv(), encoding: "utf8" }).trim();
    expect(readFileSync(join(outA, "TEMPLATE_VERSION"), "utf8")).toMatch(
      new RegExp(`^template-version \\d+\\.\\d+\\.\\d+\\nsource-commit ${sha}\\n$`),
    );
  });
});

// =====================================================================================================
describe("export-template: the export's own files are never exported (devops-cicd, after qa-test's 4ib-1 note)", () => {
  it.each([
    ["F scripts/export-template.mjs", "scripts/export-template.mjs"],
    ["G scripts/export-template.mjs\nS scripts/export-template.mjs 1 stand-in => x", "scripts/export-template.mjs"],
    ["F scripts/template/gitleaks.toml", "scripts/template/gitleaks.toml"],
    ["T scripts/template/checks.txt docs/checks.txt", "scripts/template/checks.txt"],
    ["F templates/template-repo/tasks/README.md", "templates/template-repo/tasks/README.md"],
  ])("%j is refused by the script itself, not only by the manifest's P lines", (line, path) => {
    const r = exportFx(fixture(`${line}\n`));
    expectFail(r, [`not exportable: ${path}`], "classify");
  }, TIMEOUT);
});

// =====================================================================================================
// devops-cicd, after the 4ib-1 security gate and code review (round 1).
describe("export-template: the gitleaks config is the full default rule set, with no global allowlist", () => {
  it("has no [extend], no top-level [allowlist] or [[allowlists]], and only [[rules]] and [[rules.allowlists]] tables", () => {
    const tables = REAL_GITLEAKS_CFG.split("\n").filter((l) => /^\s*\[/.test(l)).map((l) => l.trim());
    expect(tables.filter((t) => t !== "[[rules]]" && t !== "[[rules.allowlists]]")).toEqual([]);
    expect(REAL_GITLEAKS_CFG).not.toMatch(/^\s*(?:\[extend\]|\[allowlist\]|\[\[allowlists\]\]|useDefault)/m);
    expect(tables.filter((t) => t === "[[rules]]").length).toBeGreaterThanOrEqual(200);
    expect(REAL_GITLEAKS_CFG).toContain('id = "aws-access-token"');
  });
});

describe("export-template: real gitleaks scans the paths gitleaks' default allowlist skips", () => {
  const realPath = () => `${dirname(realGitleaks)}${delimiter}${process.env.PATH ?? ""}`;
  const need = () => {
    if (!realGitleaks && process.env.CI === "true") throw new Error("gitleaks not on PATH in CI");
    return Boolean(realGitleaks);
  };
  const KEYLINE = `aws_key = "${FAKE_KEY}"\n`;

  it.each([
    ["package-lock.json (in a license field the lockfile check accepts)", "package-lock.json", "",
      LOCK({ "node_modules/kp": { version: "1.0.0", resolved: "https://registry.npmjs.org/kp/-/kp-1.0.0.tgz", integrity: "sha512-AAAA", license: `aws_key ${FAKE_KEY}` } })],
    ["a text .svg", "img/logo.svg", "F img/logo.svg\n", `<svg xmlns="http://www.w3.org/2000/svg"><!-- ${KEYLINE} --></svg>\n`],
    ["a file named gitleaks.toml", "docs/gitleaks.toml", "F docs/gitleaks.toml\n", KEYLINE],
    ["vendor/", "vendor/github.com/acme/kp/kp.go", "F vendor/github.com/acme/kp/kp.go\n", `package kp\n// ${KEYLINE}`],
    ["node_modules/", "node_modules/kp/index.js", "F node_modules/kp/index.js\n", `// ${KEYLINE}`],
  ])("a fake key in %s fails (exit 1)", (_n, path, manifestLine, data) => {
    if (!need()) return;
    const r = exportFx(fixture(manifestLine, "", { [path]: data }), "HEAD", { path: realPath() });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toMatch(new RegExp(`export: FAIL gitleaks: ${path.replace(/[.]/g, "\\.")}:\\d+ aws-access-token`));
    expectNoLeak(r, [FAKE_KEY]);
    expect(existsSync(r.outDir)).toBe(false);
  }, TIMEOUT);

  it(
    "a gitleaks fatal error (a broken config in the commit) exits 3, not 1, and removes the out dir",
    () => {
      if (!need()) return;
      const fx = fixture();
      fx.commit({ "scripts/template/gitleaks.toml": "[[[ not a config\n" });
      const r = exportFx(fx, "HEAD", { path: realPath() });
      expect(r.code, r.out).toBe(3);
      expect(r.out).toContain("export: FAIL gitleaks: failed to run");
      expect(existsSync(r.outDir)).toBe(false);
    },
    TIMEOUT,
  );
});

describe("export-template: --hash forms and round trips", () => {
  const roundTrip = (value: string, text: string) => {
    const hashLine = run(ROOT, ["--hash"], { input: value }).out; // the line the person adds to checks.txt
    expect(hashLine).toMatch(/^hash [0-9a-f]{64}\n$/);
    return exportFx(fixture("F docs/h.md\n", hashLine, { "docs/h.md": text }));
  };

  it.each([
    ["a hyphenated name", "Jean-Luc", "jean luc", "by Jean-Luc today\n"],
    ["a name without spaces", "Jane-Doe", "jane doe", "by Jane-Doe today\n"],
    ["a three-word name", "Jean-Luc Picard", "jean luc picard", "by jean luc PICARD\n"],
    ["a dotted capital I", "İlker", "ilker", "by ilker today\n"],
    ["a lower-case value against a dotted capital I", "ilker", "ilker", "by İLKER today\n"],
    ["an NFD value", "José", "jose", "by José today\n"],
    ["an NFC value against NFD text", "José", "jose", "by José today\n"],
    ["a sharp s (full case folding)", "Straße", "strasse", "at STRASSE 1\n"],
    ["a host, found as a subdomain", "myproj.example.org", "myproj.example.org", "url https://db.myproj.example.org/x\n"],
    ["an e-mail", "Jane.Doe@Example.COM", "jane.doe@example.com", "mail JANE.DOE@example.com\n"],
  ])("%s: --hash hashes the folded form and the planted value fails", (_n, value, form, text) => {
    expect(run(ROOT, ["--hash"], { input: value }).out).toBe(`hash ${sha256(form)}\n`);
    const r = roundTrip(value, text);
    expectFailOnly(r, ["hashed value: docs/h.md"], "checks");
    expectNoLeak(r, [form]);
  }, TIMEOUT);

  it.each([
    ["a sibling host", "myproj.example.org", "url https://notmyproj.example.org/\n"],
    ["the parent domain only", "myproj.example.org", "url https://example.org/\n"],
    ["one word of a hashed name", "Jean-Luc Picard", "by Picard\n"],
  ])("no hit for %s", (_n, value, text) => {
    expectPass(roundTrip(value, text));
  }, TIMEOUT);

  it.each([
    ["a URL", "https://myproj.example.org/x", "hash its host name"],
    ["a path", "docs/secret", "hash its host name"],
    ["more than 3 words", "Jean Luc Picard Smith", "at most 3 words"],
    ["a broken e-mail", "jane@doe", "hash the whole address"],
    ["only punctuation", "--- ...", "no letters or digits"],
  ])("--hash refuses %s with exit 2 and a hint, printing no hash line", (_n, value, hint) => {
    const r = run(ROOT, ["--hash"], { input: value });
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain(hint);
    expect(r.out).not.toMatch(/^hash [0-9a-f]{64}$/m);
  }, TIMEOUT);
});

describe("export-template: an unexpected error removes the out dir", () => {
  it(
    "a missing blob in the commit: exit 1, one 'internal error' line, no stack trace, out dir removed",
    () => {
      const fx = fixture("F docs/gone.md\n", "", {}, [{ segs: ["docs", "gone.md"], mode: "100644", oid: `${"0".repeat(39)}1` }]);
      const r = exportFx(fx);
      expectFailOnly(r, ["internal error"], "checks");
      expect(r.out).not.toMatch(/\n\s+at |Error:|node:/);
    },
    TIMEOUT,
  );
});

describe("export-template: shapes in file names", () => {
  it.each([
    ["ref", `docs/${REF}.md`],
    ["supabase host", "docs/abcd1234.supabase.co.md"],
    ["vercel host", "docs/my-app.vercel.app.md"],
    ["e-mail", `docs/${GMAIL}.md`],
    ["github owner", "docs/github.com/someowner/x.md"],
    ["session link", "docs/claude.ai/code/session_x.md"],
  ])("a %s in a file name fails as <path>:0", (kind, path) => {
    const r = exportFx(fixture(`F ${path}\n`, "", { [path]: "clean\n" }));
    expectFailOnly(r, [`shape ${kind}: ${path}:0`], "checks");
  }, TIMEOUT);
});

describe("export-template: code review round 1 nits", () => {
  it.each([["Specs/x.md"], ["TASKS/x.md"], ["specs/x.md"]])("%s is not an allowed output in any case", (path) => {
    expectFail(exportFx(fixture(`F ${path}\n`, "", { [path]: "x\n" })), [`output not allowed: ${path}`], "classify");
  }, TIMEOUT);

  it(
    "the github owner on an api.github.com/repos/ URL is the real owner",
    () => {
      const fx = fixture("F docs/api.md\n", "", { "docs/api.md": "ok\ncurl https://api.github.com/repos/someowner/repo\n" });
      expectFailOnly(exportFx(fx), ["shape github owner: docs/api.md:2"], "checks");
      expectPass(exportFx(fixture("F docs/api.md\n", "", { "docs/api.md": "curl https://api.github.com/repos/vitejs/vite\n" })));
    },
    TIMEOUT,
  );

  it(
    "a second valid version line fails with its line number",
    () => {
      expectFailOnly(exportFx(fixture("version 1.2.4\n")), [`manifest line ${EXTRA}: version`], "classify");
    },
    TIMEOUT,
  );

  it(
    "a P glob a/**/b matches a/b and a/x/y/b, but not a/xb",
    () => {
      const fx = fixture("P docs/**/keep.md\n", "", { "docs/keep.md": "x\n", "docs/x/y/keep.md": "x\n" });
      expectPass(exportFx(fx));
      const fx2 = fixture("P docs/**/keep.md\n", "", { "docs/xkeep.md": "x\n" });
      expectFailOnly(exportFx(fx2), ["unlisted: docs/xkeep.md"], "classify");
    },
    TIMEOUT,
  );
});

// =====================================================================================================
// qa-test review of the round-1 fixes: controls that fail if a fix is reverted (or the fold is weakened).
describe("export-template: qa-test controls for the round-1 fixes", () => {
  const roundTrip = (value: string, path: string, text: Content) => {
    const hashLine = run(ROOT, ["--hash"], { input: value }).out;
    expect(hashLine).toMatch(/^hash [0-9a-f]{64}\n$/);
    return exportFx(fixture(`F ${path}\n`, hashLine, { [path]: text }));
  };

  it.each([
    ["a mixed-case e-mail against other mixed case", "Jane.DOE@Corp-Secret.IO", "docs/h.md", "mail jANE.doe@CORP-SECRET.io\n"],
    ["an e-mail with an accent planted in NFD", "José.Doe@corp.io", "docs/h.md", "mail JOSÉ.DOE@corp.io\n"],
    ["an accented two-word name planted in NFD", "Zoë Ångström", "docs/h.md", "by Zoë Ångström\n"],
    ["an accented name in NFD in a file name", "José", "docs/José-notes.md", "clean\n"],
    ["fullwidth text (NFKD, not only NFD)", "Jane", "docs/h.md", "by Ｊａｎｅ today\n"],
    ["a hashed host as the domain of an e-mail", "corp-secret.io", "docs/h.md", "mail ops@corp-secret.io\n"],
    ["a hashed host as a deep subdomain with a port", "myproj.example.org", "docs/h.md", "db.eu.MYPROJ.example.org:5432\n"],
    ["a hashed host in a directory name", "myproj.example.org", "docs/db.myproj.example.org/x.md", "clean\n"],
  ])("hashed: %s fails without printing the value", (_n, value, path, text) => {
    const r = roundTrip(value, path, text);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(`export: FAIL hashed value: `);
    expect(existsSync(r.outDir)).toBe(false);
    if (path === "docs/h.md") expectNoLeak(r, [value.toLowerCase(), "corp-secret", "myproj"]);
  }, TIMEOUT);

  it.each([
    ["a host ending in the same letters", "myproj.example.org", "url https://xmyproj.example.org/\n"],
    ["a host with a hyphenated prefix label", "myproj.example.org", "url https://db-myproj.example.org/\n"],
    ["another TLD", "myproj.example.org", "url https://myproj.example.net/\n"],
    ["a different accented name", "José", "by Josef\n"],
  ])("hashed: no hit for %s", (_n, value, text) => {
    expectPass(roundTrip(value, "docs/h.md", text));
  }, TIMEOUT);

  it.each([
    ["ref", `${REF}/notes.md`],
    ["ref", `docs/${REF}/deep/notes.md`],
    ["supabase host", "cfg/abcd1234.supabase.co/x.md"],
    ["vercel host", "deploy/my-app.vercel.app/x.md"],
    ["e-mail", `people/${GMAIL}/x.md`],
  ])("a %s in a directory name fails as <path>:0", (kind, path) => {
    const r = exportFx(fixture(`F ${path}\n`, "", { [path]: "clean\n" }));
    expectFailOnly(r, [`shape ${kind}: ${path}:0`], "checks");
  }, TIMEOUT);

  it(
    "a shape in a T output path and in an allowlisted binary's path fails too",
    () => {
      const r = exportFx(fixture(`T templates/PROJECT_CONTEXT.md docs/${REF}.md\n`));
      expectFailOnly(r, [`shape ref: docs/${REF}.md:0`], "checks");
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
      const path = `img/${REF}.png`;
      const fx = new Fx();
      const oid = fx.blob(png);
      fx.commit({ ...baseFiles(`F ${path}\n`, `binary ${oid} ${path}\n`), [path]: png });
      expectFailOnly(exportFx(fx), [`shape ref: ${path}:0`], "checks");
    },
    TIMEOUT,
  );

  it(
    "gitleaks' own fatal exit 1 (no leaks) is exit 3, not a leak, and removes the out dir",
    () => {
      const fx = fixture();
      fx.checkout();
      // stub: exit 1 regardless of findings, as gitleaks does on a fatal error
      const bin = tempDir("export-gl1-");
      writeFileSync(join(bin, "gitleaks"), `#!${NODE}\nprocess.exit(1);\n`);
      chmodSync(join(bin, "gitleaks"), 0o755);
      const out = tempDir("export-empty-");
      const r = exportFx(fx, "HEAD", { out, path: `${bin}${delimiter}${process.env.PATH ?? ""}` });
      expectFailOnly(r, ["gitleaks: failed to run (exit 1)"], "checks", 3);
    },
    TIMEOUT,
  );

  it(
    "a leak is still exit 1 when gitleaks reports it with the export's --exit-code",
    () => {
      const r = exportFx(fixture("F docs/creds.md\n", "", { "docs/creds.md": `k\naws_key = "${FAKE_KEY}"\n` }));
      expect(r.log?.argv).toContain("--exit-code");
      expectFailOnly(r, ["gitleaks: docs/creds.md:2 aws-access-token"], "checks", 1);
    },
    TIMEOUT,
  );
});

// =====================================================================================================
// Task 6a moved the value checks to scripts/lib/scan.mjs and made them stricter (never looser); see the comment above
// valueHits() there. Each change is pinned here.
describe("export-template: 6a stricter scan (shared scan.mjs)", () => {
  const ACCENTED = "Zürich" + "bankhaus"; // a deny value with an accent; folded "zurichbankhaus"
  const failLines = (r: Result) => r.lines.filter((l) => l.startsWith("export: FAIL ") && !/^export: FAIL \(\d+ problems?\)/.test(l));

  it(
    "6a stricter scan (a): a deny value is also kept folded, so an accented deny line matches the plain spelling",
    () => {
      const r = exportFx(fixture("F docs/bank.md\n", `deny ${ACCENTED}\n`, { "docs/bank.md": "Our bank: zurichbankhaus.\n" }));
      expectFailOnly(r, ["deny-list: docs/bank.md"], "checks");
      expectNoLeak(r, ["zurichbankhaus", ACCENTED]);
    },
    TIMEOUT,
  );

  it(
    "6a stricter scan (b): a hashed value in UTF-16 text and a full-width deny value in a file name fail",
    () => {
      const value = "Quillon" + "dorf";
      const data = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`made by ${value}\n`, "utf16le")]);
      const fx = new Fx();
      const oid = fx.blob(data);
      fx.commit({ ...baseFiles("F docs/u16.txt\n", `hash ${sha256("quillondorf")}\nbinary ${oid} docs/u16.txt\n`), "docs/u16.txt": data });
      const r = exportFx(fx);
      expectFailOnly(r, ["hashed value: docs/u16.txt"], "checks");
      expectNoLeak(r, [value]);

      const wide = [..."zorblaxcorp"].map((c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join("");
      const r2 = exportFx(fixture(`F docs/${wide}.md\n`, "deny zorblaxcorp\n", { [`docs/${wide}.md`]: "clean\n" }));
      expect(r2.code, r2.out).toBe(1);
      expect(failLines(r2)).toContain(`export: FAIL deny-list in file name: docs/${wide}.md`);
    },
    TIMEOUT,
  );

  it(
    "6a stricter scan (c): a deny line with no letters or digits fails the checks list (it no longer matches every file)",
    () => {
      const r = exportFx(fixture("", "deny ---\n"));
      expect(r.code, r.out).toBe(1);
      expect(failLines(r).some((l) => /^export: FAIL checks line \d+: deny \(no letters or digits\)$/.test(l)), r.out).toBe(true);
      expect(failLines(r).some((l) => l.startsWith("export: FAIL deny-list")), r.out).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "6a stricter scan (d): for one file, 'hashed value' comes before the file name's shape finding",
    () => {
      const name = `docs/x${GMAIL}.md`;
      const r = exportFx(fixture(`F ${name}\n`, `hash ${sha256("quillondorf")}\n`, { [name]: `by Quillon${"dorf"}\n` }));
      const lines = failLines(r);
      const h = lines.indexOf(`export: FAIL hashed value: ${name}`);
      const s = lines.indexOf(`export: FAIL shape e-mail: ${name}:0`);
      expect(h, r.out).toBeGreaterThanOrEqual(0);
      expect(s, r.out).toBeGreaterThan(h);
    },
    TIMEOUT,
  );
});
