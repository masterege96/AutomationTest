// Task 4ib2 (slice 4ib-2 of task 4i): scripts/bootstrap-new-project.sh, run in a copy of the exported template tree.
// Brief: tasks/4ib2/TASK_BRIEF.md (AC-C1 to AC-C8, AC-F16); source of truth tasks/4i/TASK_BRIEF.md section C and the
// devops-cicd "slice 4ib-2 ... contract for qa-test" Handoff entry; threat model specs/4i/threat-model.md F10, F16.
//
// The template tree: `node scripts/export-template.mjs HEAD <dir>` from this worktree, once (beforeAll). It runs the
// real gitleaks when one is on PATH (CI's verify job installs 8.30.1); otherwise a stub gitleaks that reports no leak
// (the export's own deny list and shape scan still run). The tree is made a git repo with one commit, and every test
// works on its own copy, so `git status` shows exactly what the script changed.
// The script runs with a clean env, LC_ALL=C.UTF-8 (unless a test says otherwise), and a PATH whose first directory
// holds recording stubs for gh, curl, wget, npm, npx, node, supabase, ssh, scp, nc, docker, psql (each logs and exits 1)
// and a git wrapper that logs its argv and runs the real git. Fault injection (mv, mktemp) is done with wrappers in
// the same directory. Planted secret shapes are assembled at run time, so this file holds none whole. POSIX only.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as ProdAuth from "../../scripts/prod-auth.mjs";

const ROOT = process.cwd();
const TIMEOUT = 120_000;
const SCRIPT_REL = "scripts/bootstrap-new-project.sh";
const TARGETS = ["PROJECT_CONTEXT.md", "package-lock.json", "package.json", "supabase/config.toml"];
const MARKER = "{{PROJECT_SLUG}}";
const NOTICE =
  "This script never asks for a key, token, password, connection string, project ref, App id or private key. Don't type one.";
const NEXT_LINE = 'Next: README.md, "Phase 0 checklist" (from step 3: review, commit, push main)';
const THEN_LINE = "Then run: bash scripts/bootstrap-check.sh";
const ALREADY = "bootstrap-new-project: already bootstrapped (PROJECT_CONTEXT.md has no placeholder left). Nothing changed.";
const WARN_CRED = "warning: your git remote URL holds a credential: remove it";
const STUBS = ["gh", "curl", "wget", "npm", "npx", "node", "supabase", "ssh", "scp", "nc", "docker", "psql"];
const TODO = "not decided yet (fill in by hand before the first task)";

type Validate = (t: string) => { file?: { managed: { key: string }[] }; error?: string };
const validateAuthFile = (ProdAuth as unknown as { validateAuthFile: Validate }).validateAuthFile;
const ALLOWED_KEYS = (ProdAuth as unknown as { ALLOWED_KEYS: Record<string, unknown> }).ALLOWED_KEYS;

let scratch = "";
let tpl = ""; // exported tree + .git with one commit
let realBrief = ""; // the exported tasks/template/TASK_BRIEF.md
let stubBin = "";
let realGit = "";
let realMv = "";
let realMktemp = "";
let tplFiles: Map<string, string>;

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

function writeExe(p: string, text: string) {
  writeFileSync(p, text);
  chmodSync(p, 0o755);
}

const gitEnv = (): Record<string, string> => ({
  PATH: process.env.PATH ?? "",
  HOME: join(scratch, "home"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"),
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
  GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
});
const git = (cwd: string, ...args: string[]) =>
  execFileSync(realGit, args, { cwd, env: gitEnv() as NodeJS.ProcessEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "bootstrap-np-"));
  mkdirSync(join(scratch, "home"));
  writeFileSync(join(scratch, "gitconfig"), "");
  realGit = findOnPath("git");
  realMv = findOnPath("mv");
  realMktemp = findOnPath("mktemp");
  if (!realGit || !realMv || !realMktemp) throw new Error("git, mv or mktemp not on PATH");

  // the export (real gitleaks if on PATH; else a stub that finds nothing)
  const exportPath = [process.env.PATH ?? ""];
  if (!findOnPath("gitleaks")) {
    if (process.env.CI === "true") throw new Error("gitleaks must be on PATH in CI");
    const glBin = join(scratch, "gl-bin");
    mkdirSync(glBin);
    writeExe(
      join(glBin, "gitleaks"),
      '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = --report-path ] && printf "[]" > "$2"; shift; done\nexit 0\n',
    );
    exportPath.unshift(glBin);
  }
  tpl = join(scratch, "tpl");
  const ex = spawnSync(process.execPath, [join(ROOT, "scripts", "export-template.mjs"), "HEAD", tpl], {
    cwd: ROOT,
    env: { ...process.env, PATH: exportPath.join(delimiter) },
    encoding: "utf8",
  });
  if (ex.status !== 0) throw new Error(`export failed (${ex.status}):\n${ex.stdout}\n${ex.stderr}`);
  // The export ships the template repo's own maintenance brief (Q5). The shared fixture leaves it out, so every test's
  // "exactly the four targets" holds; the Q5 test below puts the real file back and checks its removal.
  realBrief = readFileSync(join(tpl, "tasks", "template", "TASK_BRIEF.md"), "utf8");
  rmSync(join(tpl, "tasks", "template"), { recursive: true });
  git(tpl, "init", "-q", "-b", "main");
  git(tpl, "add", "-A");
  git(tpl, "commit", "-q", "-m", "template");
  tplFiles = snapshot(tpl);

  // recording stubs
  stubBin = join(scratch, "stub-bin");
  mkdirSync(stubBin);
  for (const s of STUBS) writeExe(join(stubBin, s), `#!/bin/sh\nprintf '%s\\n' "${s} $*" >> "$BOOT_STUB_LOG"\nexit 1\n`);
  writeExe(
    join(stubBin, "git"),
    `#!/bin/sh\n{ printf 'git'; for a in "$@"; do printf ' [%s]' "$a"; done; printf '\\n'; } >> "$BOOT_GIT_LOG"\nexec "${realGit}" "$@"\n`,
  );
  // fault injection: FAIL_MV_ON / FAIL_MKTEMP_ON = the call number (1-based) that fails; TERM_ON_MV = the mv call
  // (1-based) during which the script gets SIGTERM (the mv itself still runs)
  for (const [name, real, v] of [
    ["mv", realMv, "FAIL_MV_ON"],
    ["mktemp", realMktemp, "FAIL_MKTEMP_ON"],
  ]) {
    writeExe(
      join(stubBin, name),
      `#!/bin/sh\nif [ -n "\${${v}:-}" ]; then n=$(( $(cat "$BOOT_FAULT_COUNT.${name}" 2>/dev/null || echo 0) + 1 )); echo $n > "$BOOT_FAULT_COUNT.${name}"; [ "$n" = "\${${v}}" ] && exit 1; fi\n` +
        (name === "mv"
          ? `if [ -n "\${TERM_ON_MV:-}" ]; then n=$(( $(cat "$BOOT_FAULT_COUNT.term" 2>/dev/null || echo 0) + 1 )); echo $n > "$BOOT_FAULT_COUNT.term"; [ "$n" = "$TERM_ON_MV" ] && kill -TERM $PPID; fi\n`
          : "") +
        `exec "${real}" "$@"\n`,
    );
  }
}, TIMEOUT);

afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}, TIMEOUT); // the scratch tree holds many exported copies; removing it can take over 10 s on a loaded CI runner

// ---------- helpers ----------
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** Every entry under dir (except .git): type, mode and content hash. */
function snapshot(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  const walk = (rel: string) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (r === ".git") continue;
      const p = join(dir, r);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) m.set(r, `link:${readlinkSync(p)}`);
      else if (st.isDirectory()) {
        m.set(r, "dir");
        walk(r);
      } else m.set(r, `file:${(st.mode & 0o777).toString(8)}:${sha(readFileSync(p))}`);
    }
  };
  walk("");
  return m;
}
function changed(a: Map<string, string>, b: Map<string, string>): string[] {
  const keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].filter((k) => a.get(k) !== b.get(k)).sort();
}

let n = 0;
const copies: string[] = [];
/** A fresh copy of the template repo (with .git), removed after the test. */
function work(): string {
  const d = join(scratch, `w${++n}`);
  cpSync(tpl, d, { recursive: true, verbatimSymlinks: true });
  copies.push(d);
  return d;
}
afterEach(() => {
  for (const d of copies.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Run = { status: number | null; out: string; err: string; all: string; stubCalls: string[]; gitCalls: string[] };
type Opts = { env?: Record<string, string>; input?: string | Buffer; cwd?: string; lcAll?: string; pty?: string };

function run(dir: string, args: string[], o: Opts = {}): Run {
  const log = join(scratch, `log${++n}`);
  const env: Record<string, string> = {
    PATH: [stubBin, "/usr/local/sbin", "/usr/local/bin", "/usr/sbin", "/usr/bin", "/sbin", "/bin"].join(delimiter),
    HOME: join(scratch, "home"),
    LC_ALL: o.lcAll ?? "C.UTF-8",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"),
    GIT_CEILING_DIRECTORIES: scratch,
    BOOT_STUB_LOG: `${log}.stub`,
    BOOT_GIT_LOG: `${log}.git`,
    BOOT_FAULT_COUNT: `${log}.fault`,
    ...o.env,
  };
  // pty: run under util-linux `script` (path given), so stdin is a real terminal with line editing
  const cmd: [string, string[]] = o.pty
    ? [o.pty, ["-qec", ["/bin/bash", join(dir, SCRIPT_REL), ...args].join(" "), "/dev/null"]]
    : ["/bin/bash", [join(dir, SCRIPT_REL), ...args]];
  const r = spawnSync(cmd[0], cmd[1], {
    cwd: o.cwd ?? dir,
    env: env as NodeJS.ProcessEnv,
    input: o.input ?? "",
    encoding: "utf8",
    timeout: 60_000,
  });
  const lines = (p: string) => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean) : []);
  return {
    status: r.status,
    out: r.stdout,
    err: r.stderr,
    all: r.stdout + r.stderr,
    stubCalls: lines(`${log}.stub`),
    gitCalls: lines(`${log}.git`),
  };
}

// a complete, valid answer set as flags
const GOOD: Record<string, string> = {
  name: "My Shop",
  description: "Sells hats. Ships them too.",
  repo: "acme/my-shop",
  hosting: "supabase-hosted",
  "production-url": "https://shop.example.com",
  "deploy-path": "github-integration",
};
const flags = (a: Record<string, string>) => Object.entries(a).flatMap(([k, v]) => [`--${k}`, v]);
const envOf = (a: Record<string, string>) =>
  Object.fromEntries(Object.entries(a).map(([k, v]) => [`BOOTSTRAP_${k.toUpperCase().replace(/-/g, "_")}`, v]));
const NI = ["--non-interactive"];
const without = (a: Record<string, string>, k: string) => Object.fromEntries(Object.entries(a).filter(([x]) => x !== k));

const read = (d: string, f: string) => readFileSync(join(d, f), "utf8");
const lastLines = (s: string, k: number) => s.replace(/\n+$/, "").split("\n").slice(-k);

function expectUnchanged(d: string) {
  expect(changed(tplFiles, snapshot(d))).toEqual([]);
  expect(git(d, "status", "--porcelain", "--untracked-files=all", "--ignored")).toBe("");
}
function expectNoTools(r: Run) {
  expect(r.stubCalls).toEqual([]);
  for (const c of r.gitCalls) expect(c).toMatch(/^git \[(rev-parse|remote|status|diff)\]/);
  for (const c of r.gitCalls) expect(c).not.toMatch(/\[(push|fetch|pull|clone|ls-remote|commit|add|config)\]/);
}
/** Success: exactly the four targets changed, slug in place, free text only in PROJECT_CONTEXT.md. */
function expectWritten(d: string, r: Run, slug: string) {
  expect(r.status, r.all).toBe(0);
  expect(changed(tplFiles, snapshot(d))).toEqual(TARGETS);
  expect(git(d, "status", "--porcelain", "--untracked-files=all").split("\n").filter(Boolean).sort()).toEqual(
    TARGETS.map((t) => ` M ${t}`).sort(),
  );
  expect(slug).toMatch(/^[a-z][a-z0-9-]{0,38}[a-z0-9]$/);
  for (const f of ["package.json", "package-lock.json", "supabase/config.toml"]) {
    const src = read(tpl, f);
    expect(read(d, f)).toBe(src.split(MARKER).join(slug));
  }
  const pkg = JSON.parse(read(d, "package.json"));
  const lock = JSON.parse(read(d, "package-lock.json"));
  expect(pkg.name).toBe(slug);
  expect(lock.name).toBe(slug);
  expect(lock.packages[""].name).toBe(slug);
  expect(read(d, "supabase/config.toml")).toMatch(new RegExp(`^project_id = "${slug}"$`, "m"));
  expect(read(d, "supabase/config.toml")).toContain("{{ .Code }}");
  expect(read(d, "PROJECT_CONTEXT.md")).not.toContain("{{");
  expect(lastLines(r.out, 2)).toEqual([NEXT_LINE, THEN_LINE]);
  expect(readdirSync(d).some((f) => f.startsWith(".bootstrap."))).toBe(false);
  expect(readdirSync(join(d, "supabase")).some((f) => f.startsWith(".bootstrap."))).toBe(false);
  expectNoTools(r);
}
const ctxLine = (d: string, label: string) =>
  read(d, "PROJECT_CONTEXT.md")
    .split("\n")
    .find((l) => l.startsWith(`- **${label}:**`)) ?? "";

// ---------- planted values (assembled; none whole in this file) ----------
const SECRETS: [string, string, string][] = [
  // [label, value, kind]
  ["private key", "-----" + "BEGIN RSA PRIVATE KEY-----", "a private key"],
  ["ghp_", "gh" + "p_" + "abc123", "a GitHub token"],
  ["gho_", "gh" + "o_" + "abc123", "a GitHub token"],
  ["ghs_", "gh" + "s_" + "abc123", "a GitHub token"],
  ["ghu_", "gh" + "u_" + "abc123", "a GitHub token"],
  ["github_pat_", "github" + "_pat_" + "11AB", "a GitHub token"],
  ["sb_secret_", "sb" + "_secret_" + "x1", "a Supabase key or token"],
  ["sbp_", "sb" + "p_" + "0a1b", "a Supabase key or token"],
  ["sk-ant-", "sk" + "-ant-" + "api03", "an API key"],
  ["sk_live_", "sk" + "_live_" + "0123456789ab", "an API key"],
  ["sk_test_", "sk" + "_test_" + "0123456789ab", "an API key"],
  ["sk-", "sk" + "-proj1", "an API key"],
  ["AKIA", "AK" + "IA" + "QYLPMN5H", "an API key"],
  ["AIza", "AI" + "za" + "SyAbc", "an API key"],
  ["xoxb-", "xo" + "xb-" + "123", "an API key"],
  ["xoxa-", "xo" + "xa-" + "123", "an API key"],
  ["xoxp-", "xo" + "xp-" + "123", "an API key"],
  ["xoxr-", "xo" + "xr-" + "123", "an API key"],
  ["JWT", "ey" + "J" + "hbGciOiJIUzI1NiJ9.e30", "a JWT"],
  ["URL with user:pass", "https://" + "bob:pw" + "@example.com", "a URL with a user name or password"],
  ["URL with user only", "ftp://" + "bob" + "@example.com", "a URL with a user name or password"],
  ["postgres://", "postgres" + "://db.example.com/x", "a database connection string"],
  ["postgresql://", "Postgresql" + "://db.example.com/x", "a database connection string"],
  ["project ref", "qwertyuiop" + "asdfghjklz", "a word of 20 lowercase letters, the shape of a Supabase project ref (reword it)"],
  ["32-char run", "Ab0+/=_-".repeat(4), "a long key-shaped string"],
];

// ======================================================================================================
describe("AC-C3 / AC-C6: non-interactive run with every answer fills the template", () => {
  it(
    "flags: exactly the four targets change, every placeholder filled, slug in the four places, valid JSON",
    () => {
      const d = work();
      const r = run(d, [...NI, ...flags({ ...GOOD, "supabase-name": "Shop prod", "supabase-region": "eu-central-1" })]);
      expectWritten(d, r, "my-shop");
      expect(ctxLine(d, "Name")).toBe("- **Name:** My Shop");
      expect(ctxLine(d, "What it does (2 sentences)")).toBe("- **What it does (2 sentences):** Sells hats. Ships them too.");
      expect(ctxLine(d, "Repo URL")).toBe("- **Repo URL:** https://github.com/acme/my-shop");
      expect(ctxLine(d, "Production URL")).toBe("- **Production URL:** https://shop.example.com");
      expect(ctxLine(d, "Supabase project")).toMatch(/^- \*\*Supabase project:\*\* Shop prod, region eu-central-1\. /);
      const ctx = read(d, "PROJECT_CONTEXT.md");
      expect(ctx).toContain("Supabase-hosted");
      expect(ctx).toContain("Supabase GitHub integration");
      expect(ctx).toContain(TODO);
      // versions from the tree's own files
      expect(ctx).toContain(read(d, ".nvmrc").trim());
      const pkg = JSON.parse(read(d, "package.json"));
      for (const dep of ["next", "react", "typescript", "vitest", "supabase"]) {
        const v = pkg.devDependencies?.[dep] ?? pkg.dependencies?.[dep];
        if (/^[0-9]/.test(v ?? "")) expect(ctx).toContain(v);
      }
      // the rest of PROJECT_CONTEXT.md is the template's text
      const before = read(tpl, "PROJECT_CONTEXT.md").split("\n");
      const after = ctx.split("\n");
      expect(after).toHaveLength(before.length);
      for (const [i, l] of before.entries()) if (!l.includes("{{")) expect(after[i]).toBe(l);
      expect(ctx.endsWith("\n")).toBe(read(tpl, "PROJECT_CONTEXT.md").endsWith("\n"));
      expect(r.out).toContain("wrote: PROJECT_CONTEXT.md package.json package-lock.json supabase/config.toml (slug: my-shop)");
    },
    TIMEOUT,
  );

  it("env vars only, no TTY, no mode flag: same result (non-interactive by default without a terminal)", () => {
    const d = work();
    const r = run(d, [], { env: envOf(GOOD) });
    expectWritten(d, r, "my-shop");
    expect(r.out).not.toContain(NOTICE); // no prompts
  });

  it("flag answers and env answers mix", () => {
    const d = work();
    const { name, ...rest } = GOOD;
    const r = run(d, [...NI, "--name", name], { env: envOf(rest) });
    expectWritten(d, r, "my-shop");
  });

  it("--x=value form", () => {
    const d = work();
    const r = run(d, [...NI, ...Object.entries(GOOD).map(([k, v]) => `--${k}=${v}`)]);
    expectWritten(d, r, "my-shop");
  });

  it.each([
    ["name"],
    ["description"],
    ["repo"],
    ["hosting"],
    ["production-url"],
    ["deploy-path"],
    ["supabase-name"],
    ["supabase-region"],
  ])("flag wins over env for --%s", (k) => {
    const d = work();
    const base = { ...GOOD, "supabase-name": "Flag name", "supabase-region": "eu-west-2" };
    const envSide: Record<string, string> = { ...envOf(base) };
    const flagVal: Record<string, string> = {
      name: "Flag Project",
      description: "From the flag.",
      repo: "flagowner/flagrepo",
      hosting: "postgres",
      "production-url": "https://flag.example.org/app",
      "deploy-path": "ci-job",
      "supabase-name": "Flag sb",
      "supabase-region": "us-east-1",
    };
    // env holds a different valid value AND would be refused if used: a secret shape would exit 1
    envSide[`BOOTSTRAP_${k.toUpperCase().replace(/-/g, "_")}`] = "sk" + "_live_" + "0123456789ab";
    const r = run(d, [...NI, `--${k}`, flagVal[k]], { env: envSide });
    const slug = k === "name" ? "flag-project" : "my-shop";
    expectWritten(d, r, slug);
    const ctx = read(d, "PROJECT_CONTEXT.md");
    const shown: Record<string, string> = {
      name: "Flag Project",
      description: "From the flag.",
      repo: "https://github.com/flagowner/flagrepo",
      hosting: "plain Postgres",
      "production-url": "https://flag.example.org/app",
      "deploy-path": "CI job (supabase db push)",
      "supabase-name": "Flag sb, region eu-west-2",
      "supabase-region": "Flag name, region us-east-1",
    };
    expect(ctx).toContain(shown[k]);
  });

  it.each([
    ["1", "Supabase-hosted"],
    ["2", "self-hosted Supabase"],
    ["3", "plain Postgres"],
    ["supabase-hosted", "Supabase-hosted"],
    ["self-hosted", "self-hosted Supabase"],
    ["postgres", "plain Postgres"],
  ])("hosting %s -> %s", (v, text) => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, hosting: v })]);
    expectWritten(d, r, "my-shop");
    expect(read(d, "PROJECT_CONTEXT.md")).toContain(text);
  });

  it.each([
    ["1", "Supabase GitHub integration"],
    ["2", "CI job (supabase db push)"],
    ["github-integration", "Supabase GitHub integration"],
    ["ci-job", "CI job (supabase db push)"],
  ])("deploy path %s -> %s", (v, text) => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, "deploy-path": v })]);
    expectWritten(d, r, "my-shop");
    expect(read(d, "PROJECT_CONTEXT.md")).toContain(text);
  });

  it.each([
    ["not-decided", "not decided yet"],
    ["not decided", "not decided yet"],
    ["Not Decided", "not decided yet"],
    ["https://example.com", "https://example.com"],
    ["https://app.example.co.uk/path/to-x_y~z%20", "https://app.example.co.uk/path/to-x_y~z%20"],
    ["https://example.com:8443/x", "https://example.com:8443/x"],
  ])("production URL %s accepted", (v, shown) => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, "production-url": v })]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "Production URL")).toBe(`- **Production URL:** ${shown}`);
  });

  it("optional answers left out: Supabase project 'not created yet'", () => {
    const d = work();
    const r = run(d, [...NI, ...flags(GOOD)]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "Supabase project")).toMatch(/^- \*\*Supabase project:\*\* not created yet\. /);
  });

  it("only a region: 'not created yet, region <r>'", () => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, "supabase-region": "ap-southeast-2" })]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "Supabase project")).toContain("not created yet, region ap-southeast-2.");
  });

  it.each([
    ["My Shop", "my-shop"],
    ["  ACME   Widgets!!  ", "acme-widgets"],
    ["a1", "a1"],
    ["Über Café 2", "ber-caf-2"],
    ["abcdefghi ".repeat(4) + "xy", ("abcdefghi-".repeat(4)).slice(0, 39)],
    ["Project " + "bbbbbbbbb ".repeat(6), ("project-" + "bbbbbbbbb-".repeat(6)).slice(0, 40)],
  ])("slug of %j is %s", (name, slug) => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, name })]);
    expectWritten(d, r, slug);
    expect(ctxLine(d, "Name")).toBe(`- **Name:** ${name}`);
  });

  it("runs from a subdirectory (goes to the repo top)", () => {
    const d = work();
    const r = run(d, [...NI, ...flags(GOOD)], { cwd: join(d, "supabase", "migrations") });
    expectWritten(d, r, "my-shop");
  });

  it("removes tasks/template/TASK_BRIEF.md when present (Q5) and nothing else", () => {
    const d = work();
    mkdirSync(join(d, "tasks", "template"));
    expect(realBrief).toMatch(/^# Task template: /);
    writeFileSync(join(d, "tasks", "template", "TASK_BRIEF.md"), realBrief);
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "brief");
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status, r.all).toBe(0);
    expect(existsSync(join(d, "tasks", "template"))).toBe(false);
    expect(git(d, "status", "--porcelain").split("\n").filter(Boolean).sort()).toEqual(
      [...TARGETS.map((t) => ` M ${t}`), " D tasks/template/TASK_BRIEF.md"].sort(),
    );
    expect(r.out).toContain("removed tasks/template/TASK_BRIEF.md");
  });

  it("writes no .env file and leaves .env.example as it is", () => {
    const d = work();
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(0);
    expect(readdirSync(d).filter((f) => f.startsWith(".env"))).toEqual([".env.example"]);
    expect(read(d, ".env.example")).toBe(read(tpl, ".env.example"));
  });

  it("keeps file modes (0644) of the rewritten targets", () => {
    const d = work();
    run(d, [...NI, ...flags(GOOD)]);
    for (const t of TARGETS) expect((statSync(join(d, t)).mode & 0o777).toString(8)).toBe("644");
  });
});

// ======================================================================================================
describe("AC-C8: the last two lines on success", () => {
  it("are the Phase 0 pointer and the next command; the README has that heading", () => {
    const d = work();
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(0);
    expect(lastLines(r.out, 2)).toEqual([NEXT_LINE, THEN_LINE]);
    expect(read(d, "README.md")).toMatch(/^## Phase 0 checklist$/m);
    expect(existsSync(join(d, "scripts", "bootstrap-check.sh"))).toBe(true);
  });
  it("are not printed on a refusal", () => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, name: "" })]);
    expect(r.status).toBe(1);
    expect(r.all).not.toContain(NEXT_LINE);
    expect(r.all).not.toContain(THEN_LINE);
  });
});

// ======================================================================================================
describe("AC-C4: no network, no tools, git read-only, no eval/source", () => {
  it("a full run calls no stub; git only rev-parse, remote get-url, status", () => {
    const d = work();
    git(d, "remote", "add", "origin", "https://github.com/acme/my-shop.git");
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(0);
    expectNoTools(r);
    expect(r.gitCalls.length).toBeGreaterThan(0);
    expect(r.gitCalls).toEqual(
      expect.arrayContaining(["git [rev-parse] [--show-toplevel]", "git [remote] [get-url] [origin]"]),
    );
    for (const c of r.gitCalls) {
      if (c.startsWith("git [remote]")) expect(c).toBe("git [remote] [get-url] [origin]");
    }
  });
  it("a refused run and an interactive run call no stub either", () => {
    const d = work();
    expectNoTools(run(d, [...NI, ...flags({ ...GOOD, repo: "bad" })]));
    const d2 = work();
    const r = run(d2, ["--interactive"], { input: "P1\nd\nacme/p1\n1\nnot decided\n1\n\n\n" });
    expect(r.status, r.all).toBe(0);
    expectNoTools(r);
  });
  it("the script text holds no eval, source, '.' include, network tool or .env name", () => {
    const text = read(tpl, SCRIPT_REL);
    const code = text
      .split("\n")
      .filter((l) => !/^\s*#/.test(l))
      .join("\n");
    expect(code).not.toMatch(/\beval\b/);
    expect(code).not.toMatch(/(^|[;&|(]|\bthen|\bdo|\belse)\s*(source|\.)\s+\S/m);
    expect(code).not.toMatch(/\bbash\s+-c\b|\bsh\s+-c\b/);
    expect(code).not.toMatch(/(^|[;&|]|\bthen|\bdo|\belse|\$\()\s*(curl|wget|gh|npm|npx|node|supabase|ssh|scp|nc)\s/m);
    expect(code).not.toMatch(/\.env/);
    expect(code).not.toMatch(/git\s+(push|fetch|pull|clone|ls-remote|commit|add)\b/);
  });
  it("the exported script equals this worktree's script (F file)", () => {
    expect(read(tpl, SCRIPT_REL)).toBe(read(ROOT, SCRIPT_REL));
  });
});

// ======================================================================================================
describe("AC-C2: secret-shaped answers are refused by kind, never echoed, nothing written", () => {
  const fields = ["name", "description", "supabase-name"] as const;
  for (const [label, value, kind] of SECRETS) {
    for (const f of fields) {
      it(`${label} in --${f} (inside text) -> "${kind}", exit 1`, () => {
        const d = work();
        const v = f === "name" ? `Proj ${value}` : `Uses ${value} here`;
        const r = run(d, [...NI, ...flags({ ...GOOD, [f]: v })]);
        expect(r.status, r.all).toBe(1);
        const what = { name: "project name", description: "description", "supabase-name": "Supabase project name" }[f];
        expect(r.out).toContain(`refused: ${what}: ${kind}. Nothing was written.`);
        expect(r.all).not.toContain(value);
        expectUnchanged(d);
        expectNoTools(r);
      });
    }
  }
  it.each(SECRETS)("%s as an env var answer (production URL) is refused and not echoed", (_l, value, kind) => {
    const d = work();
    const rest = without(GOOD, "production-url");
    const r = run(d, NI, { env: envOf({ ...rest, "production-url": value }) });
    expect(r.status).toBe(1);
    expect(r.out).toContain(`refused: production URL: ${kind}. Nothing was written.`);
    expect(r.all).not.toContain(value);
    expectUnchanged(d);
  });
  it.each(SECRETS)("%s as the repo answer is refused as a secret (checked before the format)", (_l, value, kind) => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, repo: value })]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`refused: repo: ${kind}. Nothing was written.`);
    expect(r.all).not.toContain(value);
    expectUnchanged(d);
  });
  it("verify.sh's basic-scan shapes in full are refused", () => {
    const vals = [
      "sk" + "_live_" + "a1B2c3D4e5F6",
      "sk" + "-ant-" + "a".repeat(10) + "_" + "b".repeat(10),
      "sk" + "-" + "Ab1".repeat(11),
      "AK" + "IA" + "ABCDEFGHIJKLMNOP",
      "-----" + "BEGIN OPENSSH PRIVATE KEY-----",
      "postgres" + "ql://u" + ":p@h/db",
    ];
    for (const v of vals) {
      const d = work();
      const r = run(d, [...NI, ...flags({ ...GOOD, description: v })]);
      expect(r.status, v.slice(0, 4)).toBe(1);
      expect(r.out).toMatch(/^refused: description: (a|an) [^.]+\. Nothing was written\.$/m);
      expect(r.all).not.toContain(v);
      expectUnchanged(d);
    }
  });
  it("20 lowercase letters only when bounded: a 21-letter word and a 19-letter word pass", () => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, description: "abcdefghijklmnopqrstu and abcdefghijklmnopqrs." })]);
    expect(r.status, r.all).toBe(0);
  });
  it("31 key characters pass, 32 are refused", () => {
    const ok = run(work(), [...NI, ...flags({ ...GOOD, description: "A".repeat(31) })]);
    expect(ok.status, ok.all).toBe(0);
    const d = work();
    const bad = run(d, [...NI, ...flags({ ...GOOD, description: "A".repeat(32) })]);
    expect(bad.status).toBe(1);
    expect(bad.out).toContain("refused: description: a long key-shaped string. Nothing was written.");
    expectUnchanged(d);
  });
});

// ======================================================================================================
describe("AC-C7: bad input refused as in AC-C2 (value never echoed, nothing written)", () => {
  const CTRL = "a control character (newline, CR, tab, NUL ...)";
  // U+2028, U+2029 and U+061C are also [[:cntrl:]] in glibc's UTF-8 locales, so the control kind (checked first) may
  // name them: either kind is a correct refusal.
  const SEP = "a line or paragraph separator or a bidi control character";
  const cases: [string, string, string, string][] = [
    // [label, field, value, kind]
    ["empty name", "name", "", "empty"],
    ["empty description", "description", "", "empty"],
    ["empty repo", "repo", "", "empty"],
    ["name with newline", "name", "Line1\nLine2", CTRL],
    ["name with CR", "name", "Name\rX", CTRL],
    ["description with trailing CR", "description", "Text.\r", CTRL],
    ["name with tab", "name", "A\tB", CTRL],
    ["name with ESC", "name", "A\x1b[31mB", CTRL],
    ["name with byte 1", "name", "A\x01B", CTRL],
    ["name with DEL", "name", "A\x7fB", CTRL],
    ["name with NEL U+0085", "name", "A\u0085B", CTRL],
    ["description with U+2028", "description", "One\u2028Two", SEP],
    ["description with U+2029", "description", "One\u2029Two", SEP],
    ["name with U+202E", "name", "Abc\u202Edef", SEP],
    ["name with U+202A", "name", "Abc\u202Adef", SEP],
    ["name with U+202B", "name", "Abc\u202Bdef", SEP],
    ["name with U+202C", "name", "Abc\u202Cdef", SEP],
    ["name with U+202D", "name", "Abc\u202Ddef", SEP],
    ["name with U+200E", "name", "Abc\u200Edef", SEP],
    ["name with U+200F", "name", "Abc\u200Fdef", SEP],
    ["name with U+2066", "name", "Abc\u2066def", SEP],
    ["name with U+2067", "name", "Abc\u2067def", SEP],
    ["name with U+2068", "name", "Abc\u2068def", SEP],
    ["name with U+2069", "name", "Abc\u2069def", SEP],
    ["name with U+061C", "name", "Abc\u061Cdef", SEP],
    ["supabase name with U+202E", "supabase-name", "sb\u202Ex", SEP],
    ["description of 201 characters", "description", "ab ".repeat(67), "over 200 characters"],
    ["name of 201 characters", "name", "Ab ".repeat(67), "over 200 characters"],
    ["the marker itself as name", "name", MARKER, "placeholder syntax ({{ or }})"],
    ["the marker in a description", "description", `Hi ${MARKER} there`, "placeholder syntax ({{ or }})"],
    ["another placeholder", "description", "{{PROJECT_NAME}}", "placeholder syntax ({{ or }})"],
    ["an opening {{ only", "description", "a {{ b", "placeholder syntax ({{ or }})"],
    ["a closing }} only", "supabase-name", "a }} b", "placeholder syntax ({{ or }})"],
    ["name without a letter", "name", "123", "gives no usable slug (must start with a letter)"],
    ["name of one letter", "name", "X", "gives no usable slug (must start with a letter)"],
    ["name of only symbols", "name", "!!!", "gives no usable slug (must start with a letter)"],
    ["repo without slash", "repo", "acme", "not GitHub's owner/name format"],
    ["repo with two slashes", "repo", "a/b/c", "not GitHub's owner/name format"],
    ["repo owner starting with -", "repo", "-acme/x", "not GitHub's owner/name format"],
    ["repo owner with --", "repo", "ac--me/x", "not GitHub's owner/name format"],
    // any 40-character owner + "/x" is also a 32+ run of key characters, which is checked first
    ["repo owner of 40 characters", "repo", "a".repeat(40) + "/x", "a long key-shaped string"],
    ["repo owner with _", "repo", "ac_me/x", "not GitHub's owner/name format"],
    ["repo name '.'", "repo", "acme/.", "not GitHub's owner/name format"],
    ["repo name '..'", "repo", "acme/..", "not GitHub's owner/name format"],
    ["repo name with space", "repo", "acme/my shop", "not GitHub's owner/name format"],
    ["repo as a URL", "repo", "https://github.com/acme/x", "not GitHub's owner/name format"],
    ["repo with ; command", "repo", "acme/x;id", "not GitHub's owner/name format"],
    ["hosting 4", "hosting", "4", "not one of the choices"],
    ["hosting word in caps", "hosting", "Supabase-hosted", "not one of the choices"],
    ["deploy path 3", "deploy-path", "3", "not one of the choices"],
    ["deploy path free text", "deploy-path", "manual", "not one of the choices"],
    ["URL http", "production-url", "http://example.com", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL with query", "production-url", "https://example.com/?a=1", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL with fragment", "production-url", "https://example.com/#x", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL without host", "production-url", "https://", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL host starting with -", "production-url", "https://-x.com", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL javascript:", "production-url", "javascript:alert(1)", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL with space", "production-url", "https://ex ample.com", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL with quote", "production-url", 'https://example.com/"x', "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL bare host", "production-url", "example.com", "not https://<host>[/<path>] without user name, query or fragment"],
    ["URL 'undecided'", "production-url", "undecided", "not https://<host>[/<path>] without user name, query or fragment"],
    ["region in caps", "supabase-region", "EU-central-1", "not a region like eu-central-1"],
    ["region two digits", "supabase-region", "eu-central-12", "not a region like eu-central-1"],
    ["region free text", "supabase-region", "frankfurt", "not a region like eu-central-1"],
    ["region with space", "supabase-region", "eu central 1", "not a region like eu-central-1"],
  ];
  const WHAT: Record<string, string> = {
    name: "project name",
    description: "description",
    repo: "repo",
    hosting: "hosting",
    "production-url": "production URL",
    "deploy-path": "deploy path",
    "supabase-name": "Supabase project name",
    "supabase-region": "Supabase region",
  };
  const expectRefusal = (out: string, what: string, kind: string) => {
    const kinds = kind === SEP ? [SEP, CTRL] : [kind];
    expect(kinds.map((k) => `refused: ${what}: ${k}. Nothing was written.`).some((l) => out.includes(l)), out).toBe(true);
  };
  it.each(cases)("%s -> refused, exit 1", (_label, field, value, kind) => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, [field]: value })]);
    expect(r.status, r.all).toBe(1);
    expectRefusal(r.out, WHAT[field], kind);
    if (value.length >= 3 && !kind.includes(value)) expect(r.all).not.toContain(value);
    expectUnchanged(d);
    expectNoTools(r);
  });
  it.each(cases.filter(([, , v]) => v !== ""))(
    "%s given as an env var -> refused the same way",
    (_label, field, value, kind) => {
      const d = work();
      const r = run(d, NI, { env: envOf({ ...GOOD, [field]: value }) });
      expect(r.status, r.all).toBe(1);
      expectRefusal(r.out, WHAT[field], kind);
      expectUnchanged(d);
    },
  );
  it("200 characters are accepted (boundary)", () => {
    const d = work();
    const desc = "ab ".repeat(66) + "ab";
    expect(desc).toHaveLength(200);
    const r = run(d, [...NI, ...flags({ ...GOOD, description: desc })]);
    expectWritten(d, r, "my-shop");
    expect(read(d, "PROJECT_CONTEXT.md")).toContain(desc);
  });
  it("200 non-ASCII characters are accepted in a UTF-8 locale (characters, not bytes)", () => {
    const d = work();
    const desc = "éé ".repeat(66) + "éé";
    const r = run(d, [...NI, ...flags({ ...GOOD, description: desc })]);
    expectWritten(d, r, "my-shop");
    expect(read(d, "PROJECT_CONTEXT.md")).toContain(desc);
  });
  it("an empty env var answer is refused as empty (not treated as missing)", () => {
    const d = work();
    const r = run(d, NI, { env: { ...envOf(GOOD), BOOTSTRAP_DESCRIPTION: "" } });
    expect(r.status).toBe(1);
    expect(r.out).toContain("refused: description: empty. Nothing was written.");
    expectUnchanged(d);
  });
  it("--name= (empty, = form) is refused as empty", () => {
    const d = work();
    const rest = without(GOOD, "name");
    const r = run(d, [...NI, "--name=", ...flags(rest)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("refused: project name: empty. Nothing was written.");
    expectUnchanged(d);
  });
  it.each([["U+0085 NEL", "A\u0085B"], ["U+009B CSI", "A\u009B31mB"]])(
    "a C1 control (%s) is refused in the C locale too",
    (_l, v) => {
      const d = work();
      const r = run(d, [...NI, ...flags({ ...GOOD, name: v })], { lcAll: "C" });
      expect(r.status, r.all).toBe(1);
      expect(r.out).toContain("refused: project name: a control character (newline, CR, tab, NUL ...). Nothing was written.");
      expectUnchanged(d);
    },
  );
  it.each([["U+202E", "Abc\u202Edef"], ["U+2028", "One\u2028Two"]])(
    "a separator or bidi character (%s) is refused in the C locale too",
    (_l, v) => {
      const d = work();
      const r = run(d, [...NI, ...flags({ ...GOOD, description: v })], { lcAll: "C" });
      expect(r.status).toBe(1);
      expect(r.out).toContain(
        "refused: description: a line or paragraph separator or a bidi control character. Nothing was written.",
      );
      expectUnchanged(d);
    },
  );
  it("a refused answer never reaches stdout or stderr even with a recognisable tail", () => {
    const d = work();
    const v = "Plain name \u202E TAILMARK-7731";
    const r = run(d, [...NI, ...flags({ ...GOOD, name: v })]);
    expect(r.status).toBe(1);
    expect(r.all).not.toContain("TAILMARK-7731");
  });
});

// ======================================================================================================
describe("AC-C7: injection attempts are written verbatim and create nothing", () => {
  const INJ = [
    "$(touch pwned1)",
    "`touch pwned2`",
    "${HOME} $HOME $0 $1 $@",
    "a/b&c",
    "back\\slash \\1 \\n \\\\ \\x41",
    "quotes \" ' \\\" '\"",
    "sed s/x/y/g; s|a|b| & \\0",
    'json "}, "evil": 1, "x": "',
    'toml " = 1 # [x]\n'.replace("\n", ""),
    "glob * ? [a-z] ~ ** !(x)",
    "percent %s %d %n %%",
    "pipe | tee pwned3 > pwned4 < /dev/null; rm -rf pwned5 && true",
    "md <script>alert(1)</script> [x](javascript:alert(1)) | col |",
    "unicode é ß 日本 🎩",
  ];
  it.each(INJ)("description %j", (v) => {
    const d = work();
    const before = new Set(readdirSync(d));
    const r = run(d, [...NI, ...flags({ ...GOOD, description: v })]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "What it does (2 sentences)")).toBe(`- **What it does (2 sentences):** ${v}`);
    expect(readdirSync(d).filter((f) => !before.has(f))).toEqual([]);
    for (const p of ["pwned1", "pwned2", "pwned3", "pwned4"]) {
      expect(existsSync(join(d, p))).toBe(false);
      expect(existsSync(join(d, "supabase", p))).toBe(false);
    }
  });
  it.each(INJ)(
    "project name %j: verbatim in PROJECT_CONTEXT.md, only the slug in JSON/TOML",
    (v) => {
      const d = work();
      const before = new Set(readdirSync(d));
      const r = run(d, [...NI, ...flags({ ...GOOD, name: v })]);
      const slug = v
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40)
        .replace(/-+$/, "");
      if (!/^[a-z][a-z0-9-]{0,38}[a-z0-9]$/.test(slug)) {
        expect(r.status).toBe(1);
        expectUnchanged(d);
        return;
      }
      expectWritten(d, r, slug);
      expect(ctxLine(d, "Name")).toBe(`- **Name:** ${v}`);
      expect(readdirSync(d).filter((f) => !before.has(f))).toEqual([]);
    },
  );
  it("supabase name with JSON/TOML metacharacters goes only into PROJECT_CONTEXT.md", () => {
    const d = work();
    const v = 'prod "x" = [1] {a} \\ & $(id)';
    const r = run(d, [...NI, ...flags({ ...GOOD, "supabase-name": v })]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "Supabase project")).toContain(`${v}. `);
  });
  it("a value naming another placeholder without braces is literal (single pass)", () => {
    const d = work();
    const r = run(d, [...NI, ...flags({ ...GOOD, description: "PROJECT_NAME REPO_URL $V[NAME]" })]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "What it does (2 sentences)")).toBe("- **What it does (2 sentences):** PROJECT_NAME REPO_URL $V[NAME]");
  });
});

// ======================================================================================================
describe("AC-C6: usage and exit code 2", () => {
  const USAGE_HEAD = "usage: bash scripts/bootstrap-new-project.sh";
  it.each(Object.keys(GOOD).filter((k) => k !== "repo"))("missing --%s (no TTY) -> exit 2, missing + usage", (k) => {
    const d = work();
    const rest = without(GOOD, k);
    const r = run(d, [...NI, ...flags(rest)]);
    expect(r.status).toBe(2);
    const what: Record<string, string> = {
      name: "project name",
      description: "description",
      hosting: "hosting",
      "production-url": "production URL",
      "deploy-path": "deploy path",
    };
    expect(r.err).toContain(`missing: ${what[k]}`);
    expect(r.err).toContain(USAGE_HEAD);
    expectUnchanged(d);
  });
  it("missing repo and no origin remote -> exit 2, missing: repo", () => {
    const d = work();
    const rest = without(GOOD, "repo");
    const r = run(d, [...NI, ...flags(rest)]);
    expect(r.status).toBe(2);
    expect(r.err).toContain("missing: repo");
    expectUnchanged(d);
  });
  it("no answers at all, no TTY -> exit 2", () => {
    const d = work();
    const r = run(d, []);
    expect(r.status).toBe(2);
    expect(r.err).toContain(USAGE_HEAD);
    expectUnchanged(d);
  });
  it.each([
    [["--help"]],
    [["-h"]],
    [["--bogus", "x"]],
    [["--bogus=x"]],
    [["positional"]],
    [["--name"]],
    [["--target", "/tmp"]],
    [["--NAME", "x"]],
    [["--name_x", "x"]],
  ])("%j -> exit 2 with usage, nothing changed", (args) => {
    const d = work();
    const r = run(d, [...args, ...flags(GOOD)]);
    expect(r.status).toBe(2);
    expect(r.err).toContain(USAGE_HEAD);
    expectUnchanged(d);
  });
  it("an unknown flag holding a secret shape is not echoed", () => {
    const d = work();
    const v = "gh" + "p_" + "UNKNOWNFLAGVALUE1";
    const r = run(d, [`--${v}`, "x", ...flags(GOOD)]);
    expect(r.status).toBe(2);
    expect(r.all).not.toContain(v);
  });
  it("the usage text says never to pass a secret", () => {
    const r = run(work(), ["--help"]);
    expect(r.err).toContain(
      "Never pass a key, token, password, connection string, project ref, App id or private key.",
    );
  });
});

// ======================================================================================================
describe("AC-C5: already bootstrapped -> exit 1, nothing changed", () => {
  it("a second run after success", () => {
    const d = work();
    expect(run(d, [...NI, ...flags(GOOD)]).status).toBe(0);
    const after1 = snapshot(d);
    const r = run(d, [...NI, ...flags({ ...GOOD, name: "Other" })]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(ALREADY);
    expect(changed(after1, snapshot(d))).toEqual([]);
    expectNoTools(r);
  });
  it("PROJECT_CONTEXT.md without {{ (other targets still hold the marker)", () => {
    const d = work();
    writeFileSync(join(d, "PROJECT_CONTEXT.md"), "# Filled by hand\n");
    const s = snapshot(d);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(ALREADY);
    expect(changed(s, snapshot(d))).toEqual([]);
  });
  it("PROJECT_CONTEXT.md missing is refused as a missing target, not as already bootstrapped", () => {
    const d = work();
    rmSync(join(d, "PROJECT_CONTEXT.md"));
    const s = snapshot(d);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("refused: PROJECT_CONTEXT.md is not a regular file inside this repo. Nothing was written.");
    expect(r.out).not.toContain(ALREADY);
    expect(changed(s, snapshot(d))).toEqual([]);
  });
  it("in interactive mode too, before any prompt", () => {
    const d = work();
    run(d, [...NI, ...flags(GOOD)]);
    const s = snapshot(d);
    const r = run(d, ["--interactive"], { input: "X\n" });
    expect(r.status).toBe(1);
    expect(r.out).toContain(ALREADY);
    expect(r.out).not.toContain("Project name: ");
    expect(changed(s, snapshot(d))).toEqual([]);
  });
});

// ======================================================================================================
describe("AC-C3 (F10): unsafe targets stop the script, nothing written anywhere", () => {
  const REFUSE = (f: string) => `refused: ${f} is not a regular file inside this repo. Nothing was written.`;
  const outside = () => {
    const o = join(scratch, `outside${++n}`);
    mkdirSync(o);
    return o;
  };
  it.each(TARGETS.filter((t) => t !== "PROJECT_CONTEXT.md"))("%s missing", (t) => {
    const d = work();
    rmSync(join(d, t));
    const s = snapshot(d);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(REFUSE(t));
    expect(changed(s, snapshot(d))).toEqual([]);
  });
  it.each(TARGETS)("%s is a symlink to a file inside the repo", (t) => {
    const d = work();
    const copy = join(d, `${t.replace(/\//g, "_")}.real`);
    writeFileSync(copy, read(d, t));
    rmSync(join(d, t));
    symlinkSync(copy, join(d, t));
    const s = snapshot(d);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(REFUSE(t));
    expect(changed(s, snapshot(d))).toEqual([]);
  });
  it.each(TARGETS)("%s is a symlink to a file outside the repo; the outside file is untouched", (t) => {
    const d = work();
    const o = outside();
    const ext = join(o, "target");
    writeFileSync(ext, read(d, t));
    rmSync(join(d, t));
    symlinkSync(ext, join(d, t));
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(REFUSE(t));
    expect(readFileSync(ext, "utf8")).toBe(read(tpl, t));
    expect(readdirSync(o)).toEqual(["target"]);
  });
  it("a dangling PROJECT_CONTEXT.md symlink", () => {
    const d = work();
    rmSync(join(d, "PROJECT_CONTEXT.md"));
    symlinkSync(join(scratch, "nowhere"), join(d, "PROJECT_CONTEXT.md"));
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(REFUSE("PROJECT_CONTEXT.md"));
  });
  it("PROJECT_CONTEXT.md is a directory", () => {
    const d = work();
    rmSync(join(d, "PROJECT_CONTEXT.md"));
    mkdirSync(join(d, "PROJECT_CONTEXT.md"));
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(REFUSE("PROJECT_CONTEXT.md"));
  });
  it("supabase/ is a symlink to a directory outside the repo; nothing there changes", () => {
    const d = work();
    const o = outside();
    cpSync(join(d, "supabase"), join(o, "supabase"), { recursive: true });
    rmSync(join(d, "supabase"), { recursive: true });
    symlinkSync(join(o, "supabase"), join(d, "supabase"));
    const s = snapshot(o);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(REFUSE("supabase/config.toml"));
    expect(changed(s, snapshot(o))).toEqual([]);
    expect(read(d, "PROJECT_CONTEXT.md")).toBe(read(tpl, "PROJECT_CONTEXT.md"));
  });
  it("a hard link to an outside file: the rename replaces the repo entry, the outside file is untouched", () => {
    const d = work();
    const o = outside();
    const ext = join(o, "package.json");
    writeFileSync(ext, read(d, "package.json"));
    rmSync(join(d, "package.json"));
    linkSync(ext, join(d, "package.json"));
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status, r.all).toBe(0);
    expect(readFileSync(ext, "utf8")).toBe(read(tpl, "package.json"));
    expect(JSON.parse(read(d, "package.json")).name).toBe("my-shop");
  });
  it("F10: tasks/template symlinked to an outside directory: the outside TASK_BRIEF.md is not deleted", () => {
    const d = work();
    const o = outside();
    writeFileSync(join(o, "TASK_BRIEF.md"), "someone else's brief\n");
    symlinkSync(o, join(d, "tasks", "template"));
    run(d, [...NI, ...flags(GOOD)]);
    expect(existsSync(join(o, "TASK_BRIEF.md"))).toBe(true);
    expect(readFileSync(join(o, "TASK_BRIEF.md"), "utf8")).toBe("someone else's brief\n");
  });
  it("F10: tasks symlinked to an outside directory: the outside template/TASK_BRIEF.md is not deleted", () => {
    const d = work();
    const o = outside();
    mkdirSync(join(o, "template"));
    writeFileSync(join(o, "template", "TASK_BRIEF.md"), "someone else's brief\n");
    rmSync(join(d, "tasks"), { recursive: true, force: true });
    symlinkSync(o, join(d, "tasks"));
    run(d, [...NI, ...flags(GOOD)]);
    expect(readFileSync(join(o, "template", "TASK_BRIEF.md"), "utf8")).toBe("someone else's brief\n");
  });
  it("tasks/template/TASK_BRIEF.md as a symlink to an outside file is not followed", () => {
    const d = work();
    const o = outside();
    writeFileSync(join(o, "x.md"), "keep\n");
    mkdirSync(join(d, "tasks", "template"));
    symlinkSync(join(o, "x.md"), join(d, "tasks", "template", "TASK_BRIEF.md"));
    run(d, [...NI, ...flags(GOOD)]);
    expect(readFileSync(join(o, "x.md"), "utf8")).toBe("keep\n");
  });
  it("not inside a git repository -> exit 1, nothing written", () => {
    const d = work();
    rmSync(join(d, ".git"), { recursive: true });
    const s = snapshot(d);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.all).toContain("not inside a git repository");
    expect(changed(s, snapshot(d))).toEqual([]);
  });
});

// ======================================================================================================
describe("AC-C3: all-or-nothing writes", () => {
  it.each([1, 2, 3, 4])("mktemp fails on call %i -> exit 1, every file unchanged, no temp left", (k) => {
    const d = work();
    const r = run(d, [...NI, ...flags(GOOD)], { env: { FAIL_MKTEMP_ON: String(k) } });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/Nothing was written\.$/m);
    expectUnchanged(d);
  });
  it.each([1, 2, 3, 4])("SIGTERM during rename %i -> every file put back, no temp or backup left", (k) => {
    const d = work();
    const r = run(d, [...NI, ...flags(GOOD)], { env: { TERM_ON_MV: String(k) } });
    expect(r.status, r.all).toBe(1);
    expect(r.out).toContain("bootstrap-new-project: interrupted. Nothing was written.");
    expectUnchanged(d);
  });
  it.each([1, 2, 3, 4])("a rename (mv) fails on call %i -> every file unchanged, no temp left", (k) => {
    const d = work();
    const r = run(d, [...NI, ...flags(GOOD)], { env: { FAIL_MV_ON: String(k) } });
    expect(r.status).toBe(1);
    expectUnchanged(d);
  });
  it("PROJECT_CONTEXT.md with an unknown placeholder -> exit 1, nothing written", () => {
    const d = work();
    writeFileSync(join(d, "PROJECT_CONTEXT.md"), read(d, "PROJECT_CONTEXT.md") + "\n{{UNKNOWN_THING}}\n");
    const s = snapshot(d);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("PROJECT_CONTEXT.md holds an unknown placeholder");
    expect(changed(s, snapshot(d))).toEqual([]);
  });
  it("PROJECT_CONTEXT.md with an unclosed {{ -> exit 1, nothing written", () => {
    const d = work();
    writeFileSync(join(d, "PROJECT_CONTEXT.md"), read(d, "PROJECT_CONTEXT.md") + "\n{{PROJECT_NAME\n");
    const s = snapshot(d);
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(1);
    expect(changed(s, snapshot(d))).toEqual([]);
  });
  it.each(["package.json", "package-lock.json", "supabase/config.toml"])(
    "%s without the marker -> exit 1, nothing written",
    (t) => {
      const d = work();
      writeFileSync(join(d, t), read(d, t).split(MARKER).join("already-named"));
      const s = snapshot(d);
      const r = run(d, [...NI, ...flags(GOOD)]);
      expect(r.status).toBe(1);
      expect(r.out).toContain(`${t} holds no ${MARKER}`);
      expect(changed(s, snapshot(d))).toEqual([]);
    },
  );
  it("trailing newlines of every target are kept", () => {
    const d = work();
    for (const t of TARGETS) writeFileSync(join(d, t), read(d, t) + "\n\n");
    git(d, "commit", "-qam", "nl");
    const r = run(d, [...NI, ...flags(GOOD)]);
    expect(r.status).toBe(0);
    for (const t of TARGETS) expect(read(d, t).endsWith("\n\n\n")).toBe(read(tpl, t).endsWith("\n"));
  });
});

// ======================================================================================================
describe("AC-C1: the origin remote gives the repo default; userinfo never printed or written", () => {
  it.each([
    ["https://github.com/acme/from-remote.git", "acme/from-remote"],
    ["https://github.com/acme/from-remote", "acme/from-remote"],
    ["git@github.com:acme/from-remote.git", "acme/from-remote"],
    ["ssh://git@github.com/acme/from-remote.git", "acme/from-remote"],
  ])("remote %s -> repo %s (non-interactive)", (url, repo) => {
    const d = work();
    git(d, "remote", "add", "origin", url);
    const rest = without(GOOD, "repo");
    const r = run(d, [...NI, ...flags(rest)]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "Repo URL")).toBe(`- **Repo URL:** https://github.com/${repo}`);
    expect(r.out).not.toContain("warning:");
  });
  it.each([
    ["user:token", "https://" + "alice:" + "gh" + "p_" + "REMOTECRED123" + "@github.com/acme/cred.git"],
    ["token only", "https://" + "gh" + "o_" + "REMOTECRED456" + "@github.com/acme/cred.git"],
    ["http", "http://" + "x-access-token:" + "SECRETVAL789" + "@github.com/acme/cred"],
    ["ssh user:password", "ssh://" + "alice:" + "SSHPASSVAL321" + "@github.com/acme/cred.git"],
    ["ssh user other than git", "ssh://" + "SSHUSERVAL654" + "@github.com/acme/cred.git"],
    ["scp form, user other than git", "SCPUSERVAL987" + "@github.com:acme/cred.git"],
  ])("remote with a credential (%s): warning without the value; repo default stripped", (_l, url) => {
    const d = work();
    git(d, "remote", "add", "origin", url);
    const rest = without(GOOD, "repo");
    const r = run(d, [...NI, ...flags(rest)]);
    expect(r.out).toContain(WARN_CRED);
    expect(r.status, r.all).toBe(0);
    expect(ctxLine(d, "Repo URL")).toBe("- **Repo URL:** https://github.com/acme/cred");
    const userinfo = url.slice(url.indexOf("//") + 2, url.indexOf("@"));
    for (const part of userinfo.split(":")) {
      expect(r.all).not.toContain(part);
      for (const t of TARGETS) expect(read(d, t)).not.toContain(part);
    }
    expect(git(d, "remote", "get-url", "origin").trim()).toBe(url); // the script does not change the remote
  });
  it("credential remote in interactive mode: the warning and the default prompt hold no value", () => {
    const d = work();
    const cred = "gh" + "p_" + "INTERACTIVECRED42";
    git(d, "remote", "add", "origin", `https://${cred}@github.com/acme/cred.git`);
    const r = run(d, ["--interactive"], { input: "P1\nd\n\n1\nnot decided\n1\n\n\n" });
    expect(r.status, r.all).toBe(0);
    expect(r.out).toContain(WARN_CRED);
    expect(r.out).toContain("GitHub repo owner/name [acme/cred]: ");
    expect(r.all).not.toContain(cred);
  });
  it("interactive: Enter at the production URL means not decided; a URL is still taken as given", () => {
    const d = work();
    const r = run(d, ["--interactive"], { input: "P1\nd\nacme/p1\n1\n\n1\n\n\n" });
    expect(r.status, r.all).toBe(0);
    expect(r.all).not.toContain("refused");
    expect(ctxLine(d, "Production URL")).toBe("- **Production URL:** not decided yet");
    const d2 = work();
    const r2 = run(d2, ["--interactive"], { input: "P1\nd\nacme/p1\n1\nhttps://p1.example.com\n1\n\n\n" });
    expect(r2.status, r2.all).toBe(0);
    expect(ctxLine(d2, "Production URL")).toBe("- **Production URL:** https://p1.example.com");
  });
  it("a flag repo wins over the remote default", () => {
    const d = work();
    git(d, "remote", "add", "origin", "https://github.com/acme/from-remote.git");
    const r = run(d, [...NI, ...flags(GOOD)]);
    expectWritten(d, r, "my-shop");
    expect(ctxLine(d, "Repo URL")).toBe("- **Repo URL:** https://github.com/acme/my-shop");
  });
  it.each(["https://gitlab.com/acme/x.git", "https://github.com.evil.example/acme/x", "/srv/git/x.git"])(
    "a non-GitHub remote %s gives no default (missing repo -> exit 2)",
    (url) => {
      const d = work();
      git(d, "remote", "add", "origin", url);
      const rest = without(GOOD, "repo");
      const r = run(d, [...NI, ...flags(rest)]);
      expect(r.status).toBe(2);
      expect(r.err).toContain("missing: repo");
      expectUnchanged(d);
    },
  );
});

// ======================================================================================================
describe("AC-C1 / AC-C2: interactive mode", () => {
  const PROMPTS = [
    "Project name: ",
    "What it does (2 sentences): ",
    "GitHub repo owner/name: ",
    "Hosting (1 Supabase-hosted, 2 self-hosted Supabase, 3 plain Postgres): ",
    "Production URL (https://...), or Enter if not decided yet: ",
    "Deploy path (1 Supabase GitHub integration, 2 CI job): ",
    "Supabase project display name (optional, Enter to skip): ",
    "Supabase region, e.g. eu-central-1 (optional, Enter to skip): ",
  ];
  it("asks exactly the eight questions after the never-a-secret notice; answers written", () => {
    const d = work();
    const r = run(d, ["--interactive"], {
      input: "Inter Active\nDoes things.\nacme/inter\n2\nhttps://inter.example.com\n2\nInter DB\neu-west-1\n",
    });
    expectWritten(d, r, "inter-active");
    expect(r.out.split("\n")[0]).toBe(NOTICE);
    let at = 0;
    for (const p of PROMPTS) {
      const i = r.out.indexOf(p, at);
      expect(i, p).toBeGreaterThan(at - 1);
      at = i + p.length;
    }
    for (const p of PROMPTS) expect(p).not.toMatch(/key|token|password|secret|ref\b|connection/i);
    const ctx = read(d, "PROJECT_CONTEXT.md");
    expect(ctx).toContain("self-hosted Supabase");
    expect(ctx).toContain("CI job (supabase db push)");
    expect(ctxLine(d, "Supabase project")).toContain("Inter DB, region eu-west-1.");
  });
  it("a refused answer is asked again (value not echoed) and the next one is taken", () => {
    const d = work();
    const bad = "gh" + "p_" + "TYPEDBYMISTAKE1";
    const r = run(d, ["--interactive"], {
      input: `${bad}\nGood Name\nd\nnot-a-repo\nacme/x\n9\n1\nhttp://x.com\nnot decided\n7\n1\nqwertyuiop${"asdfghjklz"}\n\n\n`,
    });
    expectWritten(d, r, "good-name");
    expect(r.out).toContain("refused: project name: a GitHub token. Nothing was written.");
    expect(r.out).toContain("refused: repo: not GitHub's owner/name format. Nothing was written.");
    expect(r.out).toContain("refused: hosting: not one of the choices. Nothing was written.");
    expect(r.out).toContain("refused: deploy path: not one of the choices. Nothing was written.");
    expect(r.out).toContain("refused: Supabase project name: a word of 20 lowercase letters, the shape of a Supabase project ref (reword it). Nothing was written.");
    expect(r.all).not.toContain(bad);
    expect(r.all).not.toContain("qwertyuiop" + "asdfghjklz");
    expect(r.out.split("Project name: ").length - 1).toBe(2);
  });
  it("Enter takes the remote default; the prompt shows it", () => {
    const d = work();
    git(d, "remote", "add", "origin", "git@github.com:acme/remote-default.git");
    const r = run(d, ["--interactive"], { input: "P1\nd\n\n1\nnot decided\n1\n\n\n" });
    expectWritten(d, r, "p1");
    expect(r.out).toContain("GitHub repo owner/name [acme/remote-default]: ");
    expect(ctxLine(d, "Repo URL")).toBe("- **Repo URL:** https://github.com/acme/remote-default");
  });
  it("answers given as flags or env vars are not asked again", () => {
    const d = work();
    const r = run(d, ["--interactive", "--name", "Flagged", "--hosting", "3"], {
      env: { BOOTSTRAP_DESCRIPTION: "From env." },
      input: "acme/x\nnot decided\n1\n\n\n",
    });
    expectWritten(d, r, "flagged");
    expect(r.out).not.toContain("Project name: ");
    expect(r.out).not.toContain("What it does (2 sentences): ");
    expect(r.out).not.toContain("Hosting (");
    expect(ctxLine(d, "What it does (2 sentences)")).toBe("- **What it does (2 sentences):** From env.");
  });
  it("a refused flag answer is reported, then asked", () => {
    const d = work();
    const r = run(d, ["--interactive", "--repo", "bad"], { input: "N1\nd\nacme/ok\n1\nnot decided\n1\n\n\n" });
    expectWritten(d, r, "n1");
    expect(r.out).toContain("refused: repo: not GitHub's owner/name format. Nothing was written.");
    expect(ctxLine(d, "Repo URL")).toBe("- **Repo URL:** https://github.com/acme/ok");
  });
  it("a NUL byte in an answer is refused as a control character", () => {
    const d = work();
    const input = Buffer.concat([
      Buffer.from("Zq9Nul"),
      Buffer.from([0]),
      Buffer.from("Name\nClean Name\nd\nacme/x\n1\nnot decided\n1\n\n\n"),
    ]);
    const r = run(d, ["--interactive"], { input });
    expectWritten(d, r, "clean-name");
    expect(r.out).toContain("refused: project name: a control character (newline, CR, tab, NUL ...). Nothing was written.");
    expect(read(d, "PROJECT_CONTEXT.md")).not.toContain("Zq9Nul");
  });
  it("a NUL byte as the whole answer at the end of input is refused, exit 1, nothing written", () => {
    const d = work();
    const r = run(d, ["--interactive"], { input: Buffer.from([0x41, 0, 0x42]) });
    expect(r.status).toBe(1);
    expectUnchanged(d);
  });
  it("a CRLF answer (Windows line end) is refused as a control character", () => {
    const d = work();
    const r = run(d, ["--interactive"], { input: "Crlf Name\r\nClean\nd\nacme/x\n1\nnot decided\n1\n\n\n" });
    expectWritten(d, r, "clean");
    expect(r.out).toContain("refused: project name: a control character (newline, CR, tab, NUL ...). Nothing was written.");
  });
  it.each(["\u202E", "\u2028", "\u061C"])("a bidi or separator answer (%j) is refused interactively", (ch) => {
    const d = work();
    const r = run(d, ["--interactive"], { input: `Bad${ch}Name\nGood\nd\nacme/x\n1\nnot decided\n1\n\n\n` });
    expectWritten(d, r, "good");
    expect(r.out).toMatch(
      /refused: project name: (a line or paragraph separator or a bidi control character|a control character \(newline, CR, tab, NUL \.\.\.\))\. Nothing was written\./,
    );
  });
  it("end of input before a required answer -> exit 1, nothing written", () => {
    const d = work();
    const r = run(d, ["--interactive"], { input: "Only Name\n" });
    expect(r.status).toBe(1);
    expectUnchanged(d);
  });
  it("end of input after a refused answer -> exit 1, nothing written", () => {
    const d = work();
    const r = run(d, ["--interactive"], { input: "Name\nd\nnot-a-repo\n" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("refused: repo: not GitHub's owner/name format. Nothing was written.");
    expectUnchanged(d);
  });
  it("Enter on optional answers skips them", () => {
    const d = work();
    const r = run(d, ["--interactive"], { input: "Opt\nd\nacme/x\n1\nnot decided\n1\n\n\n" });
    expectWritten(d, r, "opt");
    expect(ctxLine(d, "Supabase project")).toMatch(/not created yet\. /);
  });
  it("--non-interactive wins over --interactive (missing answer -> exit 2, stdin not read)", () => {
    const d = work();
    const r = run(d, ["--interactive", "--non-interactive"], { input: "A\nb\nacme/x\n1\nnot decided\n1\n\n\n" });
    expect(r.status).toBe(2);
    expect(r.out).not.toContain("Project name: ");
    expectUnchanged(d);
  });
  it("without a terminal and without --interactive, stdin is not read", () => {
    const d = work();
    const r = run(d, [], { input: "A\nb\nacme/x\n1\nnot decided\n1\n\n\n" });
    expect(r.status).toBe(2);
    expect(r.out).not.toContain(NOTICE);
    expectUnchanged(d);
  });
});

// ======================================================================================================
describe("AC-F16: the template's supabase/production/auth.json", () => {
  const TEMPLATE_AUTH = join(ROOT, "templates", "template-repo", "supabase", "production", "auth.json");
  const PILOT_AUTH = join(ROOT, "supabase", "production", "auth.json");
  type E = Record<string, unknown> & { key: string; source?: string };
  const tText = () => readFileSync(TEMPLATE_AUTH, "utf8");
  const tJson = () => JSON.parse(tText()) as { managed: E[]; not_managed?: Record<string, unknown>[]; cli_version: string };

  it("passes prod-auth's validateAuthFile", () => {
    const res = validateAuthFile(tText());
    expect(res.error).toBeUndefined();
    expect(res.file?.managed.length).toBe(tJson().managed.length);
  });
  it("is the exported supabase/production/auth.json", () => {
    expect(read(tpl, "supabase/production/auth.json")).toBe(tText());
  });
  it("holds no URL scheme anywhere except https Supabase docs links in `source`", () => {
    const j = tJson();
    const { managed, ...top } = j;
    expect(JSON.stringify(top)).not.toMatch(/[A-Za-z][A-Za-z0-9+.-]*:\/\//);
    for (const m of managed) {
      const { source, ...rest } = m;
      expect(JSON.stringify(rest), m.key).not.toMatch(/[A-Za-z][A-Za-z0-9+.-]*:\/\//);
      for (const u of String(source ?? "").match(/[A-Za-z][A-Za-z0-9+.-]*:\/\/\S+/g) ?? [])
        expect(u, m.key).toMatch(/^https:\/\/supabase\.com\/docs\//);
    }
    for (const m of managed) {
      for (const v of [m.expected, m.target]) expect(String(v)).not.toMatch(/:\/\/|@|\.(com|org|io|co)\b/);
    }
  });
  it("targets, units, CLI paths, descriptions and key order equal AutomationTest's own auth.json", () => {
    const t = tJson();
    const p = JSON.parse(readFileSync(PILOT_AUTH, "utf8")) as typeof t;
    expect(t.cli_version).toBe(p.cli_version);
    expect(t.managed.map((m) => m.key)).toEqual(p.managed.map((m) => m.key));
    for (const [i, m] of t.managed.entries()) {
      const q = p.managed[i];
      for (const f of ["target", "unit", "cli_config_path", "cli_description"]) expect(m[f], `${m.key}.${f}`).toEqual(q[f]);
      expect(Object.keys(m).sort(), m.key).toEqual(Object.keys(q).sort());
    }
  });
  it("every managed key is in ALLOWED_KEYS and every source is a doc link or a new-project note, no pilot run", () => {
    for (const m of tJson().managed) {
      expect(Object.prototype.hasOwnProperty.call(ALLOWED_KEYS, m.key), m.key).toBe(true);
      const s = String(m.source ?? "");
      // 4ib-3 writes the doc links without https:// (prod-auth AC1 allows no URL in the file).
      expect(s, m.key).toMatch(/(?<![\w.-])supabase\.com\/docs\/\S+.*read \d{4}-\d{2}-\d{2}|new hosted project/);
      // qa-test 4ib-3: no URL scheme at all (prod-auth AC1), and only supabase.com itself, not a look-alike host.
      expect(s, m.key).not.toMatch(/:\/\/|[\w-]supabase\.com|supabase\.com\.[a-z]/i);
      expect(s, m.key).not.toMatch(/pilot|AutomationTest|automationtest|task 4|PR #|\b4[a-z]\b/i);
    }
    expect(tText()).not.toMatch(/pilot|AutomationTest/i);
  });
});

// ======================================================================================================
// A real terminal (code review 4ib-2, finding 2): the answer is read as a whole line, so Backspace edits it.
const SCRIPT_BIN = ["/usr/bin/script", "/bin/script"].find((p) => existsSync(p)) ?? "";
describe("interactive at a real terminal (pty via util-linux script)", () => {
  it("a typo corrected with Backspace is accepted", (ctx) => {
    if (!SCRIPT_BIN) {
      if (process.env.CI === "true") throw new Error("util-linux script not found in CI");
      ctx.skip("util-linux `script` is not installed: no pseudo-terminal to drive");
    }
    const d = work();
    const input = "Widgex\x7ft\nSells hats.\nacme/widget\n1\nnot decided\n1\n\n\n";
    const r = run(d, [], { pty: SCRIPT_BIN, input });
    expect(r.status, r.all).toBe(0);
    expect(r.all).not.toContain("refused:");
    expect(ctxLine(d, "Name")).toBe("- **Name:** Widget");
    expect(JSON.parse(read(d, "package.json")).name).toBe("widget");
  });
});
