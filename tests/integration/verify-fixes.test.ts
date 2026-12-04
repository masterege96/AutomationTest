// Task 4d: tests for scripts/verify.sh (client-bundle scan L27, destructive scan L15, --passWithNoTests L5), AC1-AC24
// of tasks/4d/TASK_BRIEF.md, and the static part of AC34. The scripts/bootstrap-check.sh tests (AC25-AC31, AC35-AC37,
// task 4ca AC18-AC20) moved to bootstrap-check.test.ts in task 4ia; their history-pinned parts to the pilot-only
// pilot-history-bootstrap.test.ts.
//
// Every run happens in a temporary git repo outside the worktree ("fixture repo"): a stub package.json whose
// typecheck/lint/test/build scripts are small node scripts, `--no-db`, a fake `supabase` on PATH for `status -o env`,
// and a fake `gh` on PATH with canned JSON for bootstrap-check. No real network, Docker or GitHub call.
//
// Secrets: every token-shaped value (JWTs, sb_secret_ keys, status values, shell-exported keys) is generated at run
// time from random bytes and never committed. Literal prefixes are split where a scanner could read them as a key.
//
// Windows: Git Bash is called explicitly (a plain `bash` may be WSL). Since task 4g, verify.sh writes its logs to a new
// per-run dir under ${TMPDIR:-/tmp} (`  (local test lock: taken; logs: <dir>)`); each fixture run gets its own TMPDIR,
// so AC6 searches that run's log dir (and build marker) under it. verify.sh also takes the fixture repo's own local test
// lock (tasks/4g); the spawned env drops DB_LOCK_* (the test process may hold the real repo's lock) and GITHUB_ACTIONS.
// Speed: a fake `npm` on PATH runs `npm run <script>` straight from package.json (real npm costs ~1-2 s per call on
// Windows); verify.sh itself is unchanged and still decides which scripts exist via node.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { afterAll, describe, type ExpectStatic, it } from "vitest";

const ROOT = process.cwd();
const BASH =
  process.platform === "win32" ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash";
const posix = (p: string) => p.split("\\").join("/");
const VERIFY = posix(join(ROOT, "scripts", "verify.sh"));
const RUN_TIMEOUT = 170_000;
/** A path verify.sh printed (Git Bash form on Windows) as a native path. */
const nativePath = (p: string) =>
  process.platform === "win32" ? spawnSync(BASH, ["-c", 'cygpath -w "$1"', "_", p], { encoding: "utf8" }).stdout.trim() : p;
const TEST_TIMEOUT = 180_000;

// ---------- temp dirs ----------
const temps: string[] = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}
function writeFiles(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
}
function writeExecutable(path: string, content: string) {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

// ---------- env ----------
const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
const SHELL_SECRET_VARS = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "STRIPE_SECRET_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "DATABASE_URL",
] as const;

/** process.env without anything that changes verify.sh's behaviour, plus a per-run TEMP and an optional PATH. */
function cleanEnv(tmp: string, path: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) {
    const u = k.toUpperCase();
    if (["CI", "GITHUB_HEAD_REF", "GITHUB_ACTIONS", "DESTRUCTIVE_APPROVED", ...SHELL_SECRET_VARS].includes(u)) delete env[k];
    if (u.startsWith("DB_LOCK_")) delete env[k]; // tasks/4g: never the caller's lock token; fixtures take their own lock
    if (u === "TEMP" || u === "TMP" || u === "TMPDIR") delete env[k];
  }
  env[PATH_KEY] = path;
  env.TEMP = tmp;
  env.TMP = tmp;
  env.TMPDIR = posix(tmp);
  return { ...env, ...extra };
}

type Run = { code: number | null; stdout: string; stderr: string };

function runBash(script: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(BASH, [script, ...args], { cwd, env });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    const timer = setTimeout(() => child.kill(), RUN_TIMEOUT);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: stdout.replace(/\r\n/g, "\n"), stderr: stderr.replace(/\r\n/g, "\n") });
    });
  });
}

function git(cwd: string, ...args: string[]) {
  const r = spawnSync(
    "git",
    ["-c", "user.name=qa-test", "-c", "user.email=qa-test@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}

/** A git repo with `committed` on main, then a task branch, then `files` written uncommitted. */
function makeRepo(committed: Record<string, string>, files: Record<string, string> = {}): string {
  const dir = tempDir("qa4d-repo-");
  writeFiles(dir, committed);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", "test/qa4d-fixture");
  writeFiles(dir, files);
  return dir;
}

// ---------- output helpers ----------
const outLines = (s: string) => s.split("\n");
const RESULT_RE = /^ {2}(PASS|FAIL|SKIP|RISK) {2}/;
const resultLines = (s: string) => outLines(s).filter((l) => RESULT_RE.test(l));
const summary = (s: string) => outLines(s).filter((l) => l.trim() !== "").pop() ?? "";
/** Indented detail lines printed under a result line (8 spaces), without the indent. */
function detailOf(s: string, line: string): string[] {
  const ls = outLines(s);
  const i = ls.indexOf(line);
  if (i < 0) return [];
  const out: string[] = [];
  for (let k = i + 1; k < ls.length && ls[k].startsWith("        "); k++) out.push(ls[k].slice(8));
  return out;
}
/** The summary's failed list, as text (names may themselves contain ", "). */
function failedList(s: string): string {
  const m = /^verify\.sh: FAIL \d+\/\d+ failed: (.*) \(\d+ skipped\)$/.exec(summary(s));
  return m ? `, ${m[1]}, ` : "";
}
/** Result lines of one `[section]`. */
function section(s: string, name: string): string[] {
  const ls = outLines(s);
  const i = ls.indexOf(`[${name}]`);
  if (i < 0) return [];
  const out: string[] = [];
  for (let k = i + 1; k < ls.length && !/^\[.*\]$/.test(ls[k]) && ls[k] !== ""; k++) out.push(ls[k]);
  return out;
}

// ---------- fake values (generated at run time, never committed) ----------
const rnd = (bytes: number) => randomBytes(bytes).toString("base64url");
const hex = (bytes: number) => randomBytes(bytes).toString("hex");
const b64url = (s: string) => Buffer.from(s).toString("base64url");
const SB_SECRET = "sb_" + "secret_";
const SB_PUBLISHABLE = "sb_" + "publishable_";

/** JWT-shaped token: header.payload.signature, payload with the given role, random signature (any key). */
function fakeJwt(role: string, payloadJson?: string): string {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(payloadJson ?? JSON.stringify({ iss: "supabase-demo", role, exp: 1983812996 }));
  return `${header}.${payload}.${rnd(32)}`;
}
const fakeSecretKey = (bodyLen = 31) => SB_SECRET + rnd(48).replace(/[^A-Za-z0-9_-]/g, "").slice(0, bodyLen);

type Status = Record<string, string>;
function fakeStatus(): Status {
  return {
    ANON_KEY: fakeJwt("anon"),
    API_URL: "http://127.0.0.1:54321",
    // Assembled from parts so the source never holds a URL with a user and password before the host (verify.sh fallback scan, gitleaks).
    DB_URL: ["postgresql:", "", `postgres:${hex(12)}@127.0.0.1:54322`, "postgres"].join("/"),
    FUNCTIONS_URL: "http://127.0.0.1:54321/functions/v1",
    GRAPHQL_URL: "http://127.0.0.1:54321/graphql/v1",
    JWT_SECRET: rnd(30),
    MAILPIT_URL: "http://127.0.0.1:54324",
    MCP_URL: "http://127.0.0.1:54321/mcp",
    PUBLISHABLE_KEY: SB_PUBLISHABLE + rnd(22),
    REST_URL: "http://127.0.0.1:54321/rest/v1",
    S3_PROTOCOL_ACCESS_KEY_ID: hex(16),
    S3_PROTOCOL_ACCESS_KEY_SECRET: hex(32),
    S3_PROTOCOL_REGION: "local",
    SECRET_KEY: fakeSecretKey(31),
    SERVICE_ROLE_KEY: fakeJwt("service_role"),
    STORAGE_S3_URL: "http://127.0.0.1:54321/storage/v1/s3",
    STUDIO_URL: "http://127.0.0.1:54323",
  };
}
const statusText = (s: Status, eol = "\n") =>
  Object.entries(s)
    .map(([k, v]) => `${k}="${v}"`)
    .join(eol) + eol;
const SERVER_NAMES = ["SERVICE_ROLE_KEY", "SECRET_KEY", "JWT_SECRET", "DB_URL", "S3_PROTOCOL_ACCESS_KEY_SECRET"] as const;

/** Client code holding only public values, as a real Next.js chunk does. */
const publicJs = (s: Status) =>
  `self.__cfg={url:"${s.API_URL}",anon:"${s.ANON_KEY}",pk:"${s.PUBLISHABLE_KEY}"};\n`;

const APP = ".next/static/chunks/app.js";

// ---------- verify.sh fixture ----------
type BuildMode = "write" | "write-old-mtime" | "none" | "empty" | "fail" | "missing";
interface VerifyOpts {
  /** Files the build writes (repo-relative path -> content). The content lives outside the repo until the build. */
  bundle?: Record<string, string>;
  build?: BuildMode;
  /** Files present before the run (gitignored), e.g. a stale .next/static from an earlier build. */
  stale?: Record<string, string>;
  /** Fake `supabase status -o env` output: an object, raw text, or null (status exits 1: stack not running). */
  status?: Status | string | null;
  env?: Record<string, string>;
  ci?: boolean;
  /** package.json scripts.test; null removes it. Default `node noop.js`. */
  testScript?: string | null;
  /** No package.json at all (migration-only runs). */
  noPackageJson?: boolean;
  committed?: Record<string, string>;
  /** Uncommitted files on the task branch (new migrations, test files). */
  files?: Record<string, string>;
}
interface VerifyRun extends Run {
  repo: string;
  tmp: string;
  stubCalls: () => string[];
}

const BRIEF = "# Task qa\n\n## Scope\n\n**Allowed paths**\n\n```\n*\n```\n";

async function verify(o: VerifyOpts = {}): Promise<VerifyRun> {
  const outside = tempDir("qa4d-out-");
  const stub = join(outside, "bin");
  mkdirSync(stub);
  writeExecutable(
    join(stub, "supabase"),
    [
      "#!/usr/bin/env bash",
      'D="$(cd "$(dirname "$0")" && pwd)"',
      'printf \'%s\\n\' "$*" >> "$D/calls.log"',
      'if [ "$*" = "status -o env" ] && [ -f "$D/status.env" ]; then cat "$D/status.env"; exit 0; fi',
      "exit 1",
      "",
    ].join("\n"),
  );
  writeExecutable(
    join(stub, "npm"),
    [
      "#!/usr/bin/env bash",
      '[ "$1" = run ] || { echo "npm stub: only npm run" >&2; exit 97; }',
      `cmd=$(node -e "process.stdout.write(require('./package.json').scripts?.[process.argv[1]] || '')" "$2")`,
      '[ -n "$cmd" ] || { echo "npm stub: missing script $2" >&2; exit 1; }',
      'exec sh -c "$cmd"',
      "",
    ].join("\n"),
  );
  if (o.status !== null && o.status !== undefined) {
    writeFileSync(join(stub, "status.env"), typeof o.status === "string" ? o.status : statusText(o.status));
  }
  const bundleJson = join(outside, "bundle.json");
  writeFileSync(bundleJson, JSON.stringify(o.bundle ?? {}));

  const mode = o.build ?? "write";
  const buildJs = [
    'const fs = require("fs"), path = require("path");',
    `const mode = ${JSON.stringify(mode)};`,
    'if (mode === "fail") { console.log("build failed on purpose"); process.exit(1); }',
    'if (mode === "none") process.exit(0);',
    'if (mode === "empty") { for (const d of [".next/static", "dist", "build"]) fs.mkdirSync(d, { recursive: true }); process.exit(0); }',
    `const files = JSON.parse(fs.readFileSync(${JSON.stringify(bundleJson)}, "utf8"));`,
    "for (const [rel, content] of Object.entries(files)) {",
    "  fs.mkdirSync(path.dirname(rel), { recursive: true });",
    "  fs.writeFileSync(rel, content);",
    '  if (mode === "write-old-mtime") { const t = new Date("2020-01-01T00:00:00Z"); fs.utimesSync(rel, t, t); }',
    "}",
    "",
  ].join("\n");

  const scripts: Record<string, string> = { typecheck: "node noop.js", lint: "node noop.js", test: "node noop.js" };
  if (o.testScript === null) delete scripts.test;
  else if (o.testScript !== undefined) scripts.test = o.testScript;
  if (mode !== "missing") scripts.build = "node build.js";

  const committed: Record<string, string> = {
    ".gitignore": ".next/\ndist/\nbuild/\nnode_modules/\n",
    "qa-brief.md": BRIEF,
    ...(o.noPackageJson
      ? {}
      : {
          "package.json": JSON.stringify({ name: "qa4d-fixture", private: true, scripts }, null, 2) + "\n",
          "noop.js": "\n",
          "build.js": buildJs,
        }),
    ...(o.committed ?? {}),
  };
  const repo = makeRepo(committed, o.files ?? {});
  if (o.stale) {
    // A real stale bundle comes from an earlier build: an hour old, well before verify.sh's (2 s backdated) build marker.
    writeFiles(repo, o.stale);
    const old = Date.now() / 1000 - 3600;
    for (const rel of Object.keys(o.stale)) utimesSync(join(repo, rel), old, old);
  }

  const tmp = tempDir("qa4d-tmp-");
  const env = cleanEnv(tmp, stub + delimiter + (process.env[PATH_KEY] ?? ""), {
    CI: o.ci ? "true" : "false",
    ...(o.env ?? {}),
  });
  const r = await runBash(VERIFY, ["--no-db", "--brief", "qa-brief.md"], repo, env);
  const calls = join(stub, "calls.log");
  return {
    ...r,
    repo,
    tmp,
    stubCalls: () => (existsSync(calls) ? readFileSync(calls, "utf8").split(/\r?\n/).filter(Boolean) : []),
  };
}

const BUNDLE_PASS = "  PASS  client bundle has no server secrets";
const NO_BUNDLE = "  FAIL  client bundle scan (no client bundle from this build)";
const INFO_NO_STACK = "  (local stack not running: client bundle checked for secret patterns only)";
const AC13_LINE = "  FAIL  client bundle has no server secrets (local stack values unavailable, required in CI)";
const leakLine = (names: string) => `  FAIL  server secrets in client bundle: ${names}`;
const bundleResultLines = (s: string) => resultLines(s).filter((l) => /client bundle/.test(l));

type Expect = ExpectStatic;

function expectVerifyPass(expect: Expect, r: Run) {
  expect(r.code, r.stdout).toBe(0);
  expect(summary(r.stdout)).toMatch(/^verify\.sh: PASS (\d+)\/\1 \(\d+ skipped\)$/);
}
/** "verify.sh FAILs": the line is printed, its name is in the summary's failed list, exit 1. */
function expectVerifyFail(expect: Expect, r: Run, line: string) {
  expect(outLines(r.stdout), r.stdout).toContain(line);
  expect(failedList(r.stdout)).toContain(`, ${line.replace(/^ {2}FAIL {2}/, "")}, `);
  expect(r.code).toBe(1);
}

/** All files under dir (relative, forward slashes), skipping the given top-level paths. */
function walk(dir: string, skip: string[] = []): string[] {
  const out: string[] = [];
  const rec = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const rel = posix(relative(dir, p));
      if (skip.some((s) => rel === s || rel.startsWith(s + "/"))) continue;
      if (statSync(p).isDirectory()) rec(p);
      else out.push(p);
    }
  };
  if (existsSync(dir)) rec(dir);
  return out;
}

/** The per-run log dir verify.sh printed (tasks/4g AC14), as a native path; "" if none was printed. */
function logDirOf(stdout: string): string {
  const m = /^ {2}\(local test lock: (?:taken|held by the calling job); logs: (.+)\)$/m.exec(stdout);
  return m ? nativePath(m[1]) : "";
}

/** AC6: no value in stdout/stderr, in the run's log dir and temp files (verify-*.log) or in the repo working tree. */
function expectNoValues(expect: Expect, r: VerifyRun, values: string[]) {
  const sources: [string, string][] = [
    ["stdout", r.stdout],
    ["stderr", r.stderr],
  ];
  // the run's own TMPDIR holds its log dir (verify-<script>.log, verify-db.log) and the build marker
  const logDir = logDirOf(r.stdout);
  expect(logDir, r.stdout).not.toBe("");
  expect(posix(relative(r.tmp, logDir)).startsWith(".."), logDir).toBe(false);
  for (const f of walk(r.tmp)) sources.push([f, readFileSync(f, "latin1")]);
  // The fixture's own build wrote the bundle (that is the leak under test); everything else must be clean.
  for (const f of walk(r.repo, [".git", ".next/static", "dist", "build"])) sources.push([f, readFileSync(f, "latin1")]);
  for (const v of values) {
    expect(v.length).toBeGreaterThanOrEqual(8);
    for (const [where, text] of sources) expect(text.includes(v), `value found in ${where}`).toBe(false);
  }
}

// =====================================================================================================
// A. Client-bundle secret scan (L27)
// =====================================================================================================
describe.concurrent("verify.sh client-bundle scan (AC1-AC13)", { timeout: TEST_TIMEOUT }, () => {
  it("AC1: bundle line moved from [secrets] to [project], exactly once, right after the build line", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { [APP]: publicJs(s) } });
    expect(section(r.stdout, "secrets").some((l) => /client bundle/.test(l))).toBe(false);
    expect(section(r.stdout, "secrets").filter((l) => RESULT_RE.test(l))).toContain(
      "  PASS  no service-role key referenced in client components",
    );
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
    expect(section(r.stdout, "project")).toEqual([
      "  PASS  npm run typecheck",
      "  PASS  npm run lint",
      "  PASS  test script has no --passWithNoTests",
      "  PASS  npm run test",
      "  SKIP  test:e2e (no script)",
      "  PASS  npm run build",
      BUNDLE_PASS,
    ]);
    // sections keep their order; the bundle line is the last result before the summary
    expect(outLines(r.stdout).filter((l) => /^\[.*\]$/.test(l))).toEqual(["[scope]", "[secrets]", "[code safety]", "[project]"]);
    expect(resultLines(r.stdout).pop()).toBe(BUNDLE_PASS);
    expectVerifyPass(expect, r);
  });

  it("AC2: clean tree, build writes .next/static with public values only, stack running -> PASS, exit 0", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { [APP]: publicJs(s), ".next/static/css/app.css": "body{}\n" } });
    expect(existsSync(join(r.repo, ".next"))).toBe(true);
    expect(outLines(r.stdout)).toContain(BUNDLE_PASS);
    expect(r.stdout).not.toContain(INFO_NO_STACK);
    expectVerifyPass(expect, r);
    // status is read once, by verify.sh itself, after the build
    expect(r.stubCalls()).toEqual(["status -o env"]);
  });

  it("AC3: build exits 0 but writes no bundle -> FAIL no client bundle, exit 1, no PASS/SKIP bundle line", async ({ expect }) => {
    const r = await verify({ status: fakeStatus(), build: "none" });
    expect(bundleResultLines(r.stdout)).toEqual([NO_BUNDLE]);
    expectVerifyFail(expect, r, NO_BUNDLE);
  });

  it("AC3: build writes only empty .next/static, dist and build dirs -> FAIL no client bundle", async ({ expect }) => {
    const r = await verify({ status: fakeStatus(), build: "empty" });
    expect(bundleResultLines(r.stdout)).toEqual([NO_BUNDLE]);
    expectVerifyFail(expect, r, NO_BUNDLE);
  });

  it("AC3: a stale bundle from an earlier run and a build that writes nothing -> FAIL (stale files don't count)", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, build: "none", stale: { [APP]: publicJs(s) } });
    expect(bundleResultLines(r.stdout)).toEqual([NO_BUNDLE]);
    expectVerifyFail(expect, r, NO_BUNDLE);
  });

  it("AC4: build exits non-zero on a clean tree -> FAIL npm run build and FAIL no client bundle", async ({ expect }) => {
    const r = await verify({ status: fakeStatus(), build: "fail" });
    expectVerifyFail(expect, r, "  FAIL  npm run build");
    expect(bundleResultLines(r.stdout)).toEqual([NO_BUNDLE]);
    expectVerifyFail(expect, r, NO_BUNDLE);
  });

  it("AC4: build fails with a stale .next/static holding a leak -> the stale bundle is not scanned or passed", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, build: "fail", stale: { [APP]: publicJs(s) + `x="${fakeSecretKey()}";\n` } });
    expectVerifyFail(expect, r, "  FAIL  npm run build");
    expect(bundleResultLines(r.stdout)).toEqual([NO_BUNDLE]);
    expect(r.stdout).not.toContain("server secrets in client bundle");
    expect(r.stubCalls()).toEqual([]); // no status read: nothing is scanned
    expectVerifyFail(expect, r, NO_BUNDLE);
  });

  it("AC4: build script missing -> existing 'script build missing' FAIL, then FAIL no client bundle", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, build: "missing", stale: { [APP]: publicJs(s) } });
    const rl = resultLines(r.stdout);
    const i = rl.indexOf("  FAIL  script 'build' missing from package.json");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(rl[i + 1]).toBe(NO_BUNDLE);
    expect(bundleResultLines(r.stdout)).toEqual([NO_BUNDLE]);
    expectVerifyFail(expect, r, NO_BUNDLE);
  });

  it("L4d.2: clean tree, build writes files with an old mtime (like a copy) -> counts as this build's bundle", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, build: "write-old-mtime", bundle: { [APP]: publicJs(s) } });
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
    expectVerifyPass(expect, r);
  });

  it("L4d.2: stale bundle, build rewrites the same files (new mtime) -> scanned, PASS", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, stale: { [APP]: "old\n" }, bundle: { [APP]: publicJs(s) } });
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
    expectVerifyPass(expect, r);
  });

  it("L4d.2: stale bundle, build adds a new file with an old mtime (file list changed) -> scanned", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({
      status: s,
      build: "write-old-mtime",
      stale: { [APP]: publicJs(s) },
      bundle: { ".next/static/chunks/new.js": `k="${s.SECRET_KEY}";\n` },
    });
    expectVerifyFail(expect, r, leakLine("SECRET_KEY"));
  });

  for (const name of SERVER_NAMES) {
    it(`AC5: bundle holds the local ${name} value -> FAIL server secrets in client bundle: ${name}`, async ({ expect }) => {
      const s = fakeStatus();
      const r = await verify({ status: s, bundle: { [APP]: publicJs(s) + `var leak="${s[name]}";\n` } });
      expect(bundleResultLines(r.stdout)).toEqual([leakLine(name)]);
      expectVerifyFail(expect, r, leakLine(name));
      expect(detailOf(r.stdout, leakLine(name))).toEqual([`${name}: ${APP}`, "Only NEXT_PUBLIC_* values may reach the client."]);
      expectNoValues(expect, r, SERVER_NAMES.map((n) => s[n]));
    });
  }

  it("AC5: several leaks -> names in contract order, one detail line per name with its file(s)", async ({ expect }) => {
    const s = fakeStatus();
    const openai = rnd(24);
    const r = await verify({
      status: s,
      env: { OPENAI_API_KEY: openai },
      bundle: {
        [APP]: publicJs(s) + `a="${s.DB_URL}";b="${s.JWT_SECRET}";\n`,
        ".next/static/chunks/b.js": `c="${openai}";d="${"sk_" + "live_" + rnd(12)}";\n`,
        ".next/static/chunks/c.js": `e="${fakeSecretKey()}";f="${fakeJwt("service_role")}";\n`,
      },
    });
    const line = leakLine(
      "OPENAI_API_KEY JWT_SECRET DB_URL stripe-secret-pattern sb-secret-key-pattern service-role-jwt-pattern",
    );
    expectVerifyFail(expect, r, line);
    expect(detailOf(r.stdout, line)).toEqual([
      "OPENAI_API_KEY: .next/static/chunks/b.js",
      `JWT_SECRET: ${APP}`,
      `DB_URL: ${APP}`,
      "stripe-secret-pattern: .next/static/chunks/b.js",
      "sb-secret-key-pattern: .next/static/chunks/c.js",
      "service-role-jwt-pattern: .next/static/chunks/c.js",
      "Only NEXT_PUBLIC_* values may reach the client.",
    ]);
    expectNoValues(expect, r, [...SERVER_NAMES.map((n) => s[n]), openai]);
  });

  it("AC5: status output with CRLF line endings still yields the values", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: statusText(s, "\r\n"), bundle: { [APP]: publicJs(s) + `x="${s.JWT_SECRET}";\n` } });
    expectVerifyFail(expect, r, leakLine("JWT_SECRET"));
  });

  it("AC5: status output without quotes around values still yields the values", async ({ expect }) => {
    const s = fakeStatus();
    const raw = Object.entries(s).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
    const r = await verify({ status: raw, bundle: { [APP]: publicJs(s) + `x="${s.S3_PROTOCOL_ACCESS_KEY_SECRET}";\n` } });
    expectVerifyFail(expect, r, leakLine("S3_PROTOCOL_ACCESS_KEY_SECRET"));
  });

  it("decision: status values shorter than 8 characters are not compared; 8 characters are", async ({ expect }) => {
    const s7 = { ...fakeStatus(), JWT_SECRET: hex(4).slice(0, 7) };
    const r7 = await verify({ status: s7, bundle: { [APP]: publicJs(s7) + `x="${s7.JWT_SECRET}";\n` } });
    expect(bundleResultLines(r7.stdout)).toEqual([BUNDLE_PASS]);
    const s8 = { ...fakeStatus(), JWT_SECRET: hex(4) };
    const r8 = await verify({ status: s8, bundle: { [APP]: publicJs(s8) + `x="${s8.JWT_SECRET}";\n` } });
    expectVerifyFail(expect, r8, leakLine("JWT_SECRET"));
  });

  it("AC6: failing run with all five server values in the bundle -> no value in output, logs or working tree", async ({ expect }) => {
    const s = fakeStatus();
    const leak = SERVER_NAMES.map((n, i) => `v${i}="${s[n]}";`).join("") + "\n";
    const r = await verify({ status: s, bundle: { [APP]: publicJs(s) + leak } });
    expectVerifyFail(expect, r, leakLine(SERVER_NAMES.join(" ")));
    // the logs AC6 searches are where verify.sh writes: this run's log dir, inside its TMPDIR
    expect(existsSync(join(logDirOf(r.stdout), "verify-build.log"))).toBe(true);
    expect(walk(r.tmp).filter((f) => /verify-build\.log$/.test(f))).toEqual([join(logDirOf(r.stdout), "verify-build.log")]);
    expectNoValues(expect, r, SERVER_NAMES.map((n) => s[n]));
    // no build marker left behind
    expect(walk(r.tmp).filter((f) => /verify-build-mark/.test(f))).toEqual([]);
  });

  it("AC6: passing run -> no server value in output, logs or working tree", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { [APP]: publicJs(s) } });
    expectVerifyPass(expect, r);
    expectNoValues(expect, r, SERVER_NAMES.map((n) => s[n]));
  });

  it("AC7: ANON_KEY, PUBLISHABLE_KEY, API_URL and the other URLs in the bundle are public -> PASS", async ({ expect }) => {
    const s = fakeStatus();
    const pub = ["ANON_KEY", "PUBLISHABLE_KEY", "API_URL", "FUNCTIONS_URL", "GRAPHQL_URL", "REST_URL", "STORAGE_S3_URL", "STUDIO_URL", "MAILPIT_URL", "MCP_URL", "S3_PROTOCOL_REGION"];
    const r = await verify({ status: s, bundle: { [APP]: pub.map((n, i) => `p${i}="${s[n]}";`).join("") + "\n" } });
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
    expectVerifyPass(expect, r);
  });

  it("AC8: stack not running, bundle holds sb_secret_ + 20 chars -> FAIL sb-secret-key-pattern", async ({ expect }) => {
    const r = await verify({ status: null, bundle: { [APP]: `k="${fakeSecretKey(20)}";\n` } });
    expectVerifyFail(expect, r, leakLine("sb-secret-key-pattern"));
    expect(detailOf(r.stdout, leakLine("sb-secret-key-pattern"))[0]).toBe(`sb-secret-key-pattern: ${APP}`);
  });

  it("AC8: stack running, an sb_secret_ key that matches no local value -> FAIL sb-secret-key-pattern", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { [APP]: publicJs(s) + `k="${fakeSecretKey(40)}";\n` } });
    expectVerifyFail(expect, r, leakLine("sb-secret-key-pattern"));
  });

  it("AC9: service-role JWT signed with another key, stack running -> FAIL service-role-jwt-pattern", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { [APP]: publicJs(s) + `t="${fakeJwt("service_role")}";\n` } });
    expectVerifyFail(expect, r, leakLine("service-role-jwt-pattern"));
  });

  it("AC9: service-role JWT, stack not running -> FAIL service-role-jwt-pattern", async ({ expect }) => {
    const r = await verify({ status: null, bundle: { [APP]: `t="${fakeJwt("service_role")}";\n` } });
    expectVerifyFail(expect, r, leakLine("service-role-jwt-pattern"));
  });

  it("AC9: payload with whitespace (\"role\": \"service_role\") is still found", async ({ expect }) => {
    const tok = fakeJwt("", '{"iss":"supabase-demo", "role": "service_role", "exp":1983812996}');
    const r = await verify({ status: null, bundle: { [APP]: `t="${tok}";\n` } });
    expectVerifyFail(expect, r, leakLine("service-role-jwt-pattern"));
  });

  it("AC10: bare sb_secret_ prefix (library code), anon JWTs and the word service_role -> PASS", async ({ expect }) => {
    const s = fakeStatus();
    const js =
      publicJs(s) +
      "function f(e){return e.startsWith(`" + SB_SECRET + "`)}\n" +
      `var hint="${SB_SECRET}\u2026";\n` +
      `var short="${fakeSecretKey(19)}";\n` + // 19 chars: below the pattern's minimum
      `var otherAnon="${fakeJwt("anon")}";\n` +
      'var r="service_role";if(x.role==="service_role"){}\n';
    const r = await verify({ status: s, bundle: { [APP]: js } });
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
    expectVerifyPass(expect, r);
  });

  it("AC10: the same false positives with the stack not running -> info line and PASS", async ({ expect }) => {
    const js =
      "function f(e){return e.startsWith(`" + SB_SECRET + "`)}\n" +
      `var anon="${fakeJwt("anon")}";var r="service_role";\n`;
    const r = await verify({ status: null, bundle: { [APP]: js } });
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
    expectVerifyPass(expect, r);
  });

  it("N3: bundle file with a NUL byte and an sb_secret_ key -> FAIL sb-secret-key-pattern", async ({ expect }) => {
    const r = await verify({ status: null, bundle: { [APP]: `\u0000bin\u0000;k="${fakeSecretKey()}";\n` } });
    expectVerifyFail(expect, r, leakLine("sb-secret-key-pattern"));
    expect(detailOf(r.stdout, leakLine("sb-secret-key-pattern"))[0]).toBe(`sb-secret-key-pattern: ${APP}`);
  });

  it("N3: bundle file with a NUL byte and a service-role JWT -> FAIL service-role-jwt-pattern", async ({ expect }) => {
    const r = await verify({ status: null, bundle: { [APP]: `\u0000bin\u0000;t="${fakeJwt("service_role")}";\n` } });
    expectVerifyFail(expect, r, leakLine("service-role-jwt-pattern"));
    expect(detailOf(r.stdout, leakLine("service-role-jwt-pattern"))[0]).toBe(`service-role-jwt-pattern: ${APP}`);
  });

  it("N3: bundle file with a NUL byte and the local SERVICE_ROLE_KEY value -> FAIL SERVICE_ROLE_KEY, value never shown", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { [APP]: `\u0000bin\u0000;v="${s.SERVICE_ROLE_KEY}";\n` } });
    expectVerifyFail(expect, r, leakLine("SERVICE_ROLE_KEY"));
    expectNoValues(expect, r, SERVER_NAMES.map((n) => s[n]));
  });

  for (const name of SHELL_SECRET_VARS) {
    it(`AC11: shell-exported ${name} (16+ chars) in the bundle -> FAIL ${name}`, async ({ expect }) => {
      const s = fakeStatus();
      const val = rnd(18);
      const r = await verify({ status: s, env: { [name]: val }, bundle: { [APP]: publicJs(s) + `x="${val}";\n` } });
      expectVerifyFail(expect, r, leakLine(name));
      expectNoValues(expect, r, [val]);
    });
  }

  it("AC11: shell-exported value shorter than 16 chars is not compared (today's minimum)", async ({ expect }) => {
    const s = fakeStatus();
    const val = hex(8).slice(0, 15);
    const r = await verify({ status: s, env: { STRIPE_SECRET_KEY: val }, bundle: { [APP]: publicJs(s) + `x="${val}";\n` } });
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
  });

  for (const prefix of ["live", "test"]) {
    it(`AC11: sk_${prefix}_ in the bundle -> FAIL stripe-secret-pattern`, async ({ expect }) => {
      const s = fakeStatus();
      const r = await verify({ status: s, bundle: { [APP]: publicJs(s) + `x="${"sk_" + prefix + "_" + rnd(12)}";\n` } });
      expectVerifyFail(expect, r, leakLine("stripe-secret-pattern"));
    });
  }

  it("AC11: dist/ is scanned alongside .next/static", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { [APP]: publicJs(s), "dist/assets/index.js": `x="${s.SECRET_KEY}";\n` } });
    expectVerifyFail(expect, r, leakLine("SECRET_KEY"));
    expect(detailOf(r.stdout, leakLine("SECRET_KEY"))[0]).toBe("SECRET_KEY: dist/assets/index.js");
  });

  it("AC11: build/ alone is a client bundle and is scanned", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: s, bundle: { "build/static/js/main.js": `x="${s.SERVICE_ROLE_KEY}";\n` } });
    expectVerifyFail(expect, r, leakLine("SERVICE_ROLE_KEY"));
    expect(detailOf(r.stdout, leakLine("SERVICE_ROLE_KEY"))[0]).toBe("SERVICE_ROLE_KEY: build/static/js/main.js");
  });

  it("AC12: stack not running, CI not true, clean bundle -> info line (not counted) then PASS", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ status: null, bundle: { [APP]: publicJs(s) } });
    const ls = outLines(r.stdout);
    const i = ls.indexOf(INFO_NO_STACK);
    expect(i, r.stdout).toBeGreaterThanOrEqual(0);
    expect(ls[i + 1]).toBe(BUNDLE_PASS);
    expect(ls[i - 1]).toBe("  PASS  npm run build");
    expectVerifyPass(expect, r);
    expect(r.stubCalls()).toEqual(["status -o env"]);
  });

  it("AC13: CI=true and status fails -> FAIL (local stack values unavailable, required in CI), exit 1", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ ci: true, status: null, bundle: { [APP]: publicJs(s) } });
    expect(bundleResultLines(r.stdout)).toEqual([AC13_LINE]);
    expect(r.stdout).not.toContain(INFO_NO_STACK);
    expectVerifyFail(expect, r, AC13_LINE);
  });

  it("AC13: CI=true and status reports no SERVICE_ROLE_KEY -> same FAIL", async ({ expect }) => {
    const s = fakeStatus();
    const noSrk: Status = { ...s };
    delete noSrk.SERVICE_ROLE_KEY;
    const r = await verify({ ci: true, status: noSrk, bundle: { [APP]: publicJs(s) } });
    expect(bundleResultLines(r.stdout)).toEqual([AC13_LINE]);
    expectVerifyFail(expect, r, AC13_LINE);
  });

  it("AC13: CI=true, no local values and a pattern leak -> one leak FAIL with the 'required in CI' detail", async ({ expect }) => {
    const r = await verify({ ci: true, status: null, bundle: { [APP]: `k="${fakeSecretKey()}";\n` } });
    expect(bundleResultLines(r.stdout)).toEqual([leakLine("sb-secret-key-pattern")]);
    expect(detailOf(r.stdout, leakLine("sb-secret-key-pattern"))[0]).toBe("local stack values unavailable (required in CI)");
    expectVerifyFail(expect, r, leakLine("sb-secret-key-pattern"));
  });

  it("AC13: CI=true with the stack running and a clean bundle -> PASS bundle line, no info line", async ({ expect }) => {
    const s = fakeStatus();
    const r = await verify({ ci: true, status: s, bundle: { [APP]: publicJs(s) } });
    expect(bundleResultLines(r.stdout)).toEqual([BUNDLE_PASS]);
    expect(r.stdout).not.toContain(INFO_NO_STACK);
  });
});

// =====================================================================================================
// B. Destructive-statement scan (L15)
// =====================================================================================================
const MIG = "supabase/migrations/20261125000001_qa_change.sql";
const BASE_MIG = {
  "supabase/migrations/20261125000000_base.sql":
    "create table public.t (id int);\nalter table public.t enable row level security;\n",
};
const DESTR_PASS = "  PASS  no destructive statements in new migrations";
const DESTR_FAIL = "  FAIL  destructive statements need approval";
const DESTR_APPROVED = "  PASS  destructive statements approved (destructive-approved label)";

function migrationRun(sql: string, env: Record<string, string> = {}, extra: Record<string, string> = {}) {
  return verify({ noPackageJson: true, committed: BASE_MIG, files: { [MIG]: sql, ...extra }, env });
}
/** The "<n>:<line>" hit lines under the FAIL, for the qa migration. */
function hits(s: string): string[] {
  return detailOf(s, DESTR_FAIL).filter((l) => /^\d+:/.test(l));
}

describe.concurrent("verify.sh destructive scan (AC14-AC19)", { timeout: TEST_TIMEOUT }, () => {
  it("AC14: REVOKE/GRANT privilege lists with TRUNCATE (lower and upper case, multi-line REVOKE ALL) -> PASS", async ({ expect }) => {
    const sql = [
      "revoke truncate on table public.t from anon;",
      "grant select, insert, update, delete, truncate, references, trigger on public.t to authenticated;",
      "REVOKE TRUNCATE ON TABLE public.t FROM anon;",
      "GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.t TO authenticated;",
      "REVOKE ALL",
      "  ON ALL TABLES IN SCHEMA public",
      "  FROM anon, authenticated;",
      "revoke all",
      "  on all tables in schema public",
      "  from anon, authenticated;",
      "",
    ].join("\n");
    const r = await migrationRun(sql);
    expect(section(r.stdout, "migrations")).toContain(DESTR_PASS);
    expectVerifyPass(expect, r);
  });

  it("decision: ALTER DEFAULT PRIVILEGES ... GRANT/REVOKE ... TRUNCATE is a privilege statement -> PASS", async ({ expect }) => {
    const sql = [
      'ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "anon";',
      'alter default privileges in schema public revoke truncate on tables from authenticated;',
      "ALTER DEFAULT PRIVILEGES IN SCHEMA public",
      "  REVOKE MAINTAIN, TRUNCATE ON TABLES FROM anon;",
      "",
    ].join("\n");
    const r = await migrationRun(sql);
    expect(section(r.stdout, "migrations")).toContain(DESTR_PASS);
    expectVerifyPass(expect, r);
  });

  it("L15 regression: this repo's default-privileges migration, as a new migration -> PASS", async ({ expect }) => {
    const real = readFileSync(join(ROOT, "supabase/migrations/20261125135502_default_privileges_baseline.sql"), "utf8");
    const r = await migrationRun(real);
    expect(section(r.stdout, "migrations")).toContain(DESTR_PASS);
  });

  it("AC15: destructive words only in -- and /* */ comments (incl. a multi-line block) -> PASS", async ({ expect }) => {
    const sql = [
      "-- drop table x",
      "create table t (id int); -- truncate later",
      "alter table t enable row level security;",
      "/* delete from t;",
      "   rename to u */",
      "/* outer /* nested drop table t; */ still a comment: truncate t; */",
      "-- comment before a privilege statement",
      "GRANT TRUNCATE ON t TO authenticated; -- drop table later",
      "",
    ].join("\n");
    const r = await migrationRun(sql);
    expect(section(r.stdout, "migrations")).toContain(DESTR_PASS);
    expectVerifyPass(expect, r);
  });

  const AC16 = [
    "drop table public.t;",
    "DROP TABLE IF EXISTS t;",
    "alter table public.t drop column c;",
    "drop function f();",
    "drop view v;",
    "drop schema s;",
    "drop type ty;",
    "drop policy p on t;",
    "drop trigger tr on t;",
    "truncate public.t;",
    "TRUNCATE TABLE t;",
    "delete from public.t;",
    "alter table t rename to u;",
    "alter table t rename column a to b;",
  ];
  for (const stmt of AC16) {
    it(`AC16: "${stmt}" -> FAIL destructive statements need approval, with file, line number and text`, async ({ expect }) => {
      const r = await migrationRun(`select 1;\n${stmt}\n`);
      expectVerifyFail(expect, r, DESTR_FAIL);
      const d = detailOf(r.stdout, DESTR_FAIL);
      expect(d[0]).toBe(`${MIG}:`);
      expect(hits(r.stdout)).toEqual([`2:${stmt}`]);
    });
  }

  const AC17: [string, string[]][] = [
    ["grant select on t to anon; truncate t;\n", ["1:grant select on t to anon; truncate t;"]],
    ["select 1; -- note\ntruncate t;\n", ["2:truncate t;"]],
    ["select '--'; drop table t;\n", ["1:select '--'; drop table t;"]],
    ["select '/*'; delete from t;\n", ["1:select '/*'; delete from t;"]],
    ["revoke all\n  on t from anon; drop table t;\n", ["2:  on t from anon; drop table t;"]],
    ["/* c */ drop table t;\n", ["1:/* c */ drop table t;"]],
  ];
  for (const [sql, expected] of AC17) {
    it(`AC17: statement after a comment/privilege/string: ${JSON.stringify(sql)} -> FAIL on the right line`, async ({ expect }) => {
      const r = await migrationRun(sql);
      expectVerifyFail(expect, r, DESTR_FAIL);
      expect(hits(r.stdout)).toEqual(expected);
    });
  }

  it("AC18: AC16 migration with DESTRUCTIVE_APPROVED=1 -> PASS approved", async ({ expect }) => {
    const r = await migrationRun("select 1;\ndrop table public.t;\n", { DESTRUCTIVE_APPROVED: "1" });
    expect(section(r.stdout, "migrations")).toContain(DESTR_APPROVED);
    expect(r.stdout).not.toContain(DESTR_FAIL);
    expectVerifyPass(expect, r);
  });

  it("AC19: delete inside a function body is still a hit", async ({ expect }) => {
    const sql = "create function f() returns void language sql as $$ delete from public.t; $$;\n";
    const r = await migrationRun(sql);
    expectVerifyFail(expect, r, DESTR_FAIL);
    expect(hits(r.stdout)).toEqual([`1:${sql.trimEnd()}`]);
  });

  it("AC19: a GRANT inside a function body doesn't exempt the delete after it", async ({ expect }) => {
    const sql = "create function g() returns void language sql as $$\n  grant select on t to anon;\n  delete from t;\n$$;\n";
    const r = await migrationRun(sql);
    expectVerifyFail(expect, r, DESTR_FAIL);
    expect(hits(r.stdout)).toEqual(["3:  delete from t;"]);
  });

  // Gate round 1 (F1 / review 1): the lexer follows Postgres quoting. SQL as JS strings: "\\" is one backslash in the file.
  const F1_FAIL: [string, string, number][] = [
    ["$$ string holding a quote", "comment on table t is $$Users' data$$;\nselect 'x' || '--'; delete from t;\n", 2],
    ["E-string with an escaped quote, then --", "select E'it\\'s -- '; drop table missed;\n", 1],
    ["$q$ tag holding ; grant and '", "select $q$ ; grant all on t to x ' $q$; truncate t; select $$'$$;\n", 1],
    ["E-string escapes around a grant", "select E'\\'; grant all on t to x '; drop table t; select E'\\'';\n", 1],
    ["quoted identifier with ;", 'grant select on "x;y" to anon; drop view v;\n', 1],
    ["tag right after a tag", "select $a$x$a$$b$ -- $b$; drop table t;\n", 1],
    ["E-string continuation", "select E'a'\n  -- c\n'\\' -- '; drop table t;\n", 3],
    ["standard_conforming_strings off (ambiguous: raw scan)", "set standard_conforming_strings = off;\nselect 'it\\'s -- '; drop table missed;\n", 2],
    ["unterminated string (raw scan)", "select 'abc;\n/* x */ drop table t;\n", 2],
    ["$ in a GRANT is not exempt", "grant truncate on table a$b to anon;\n", 1],
    ["' in a GRANT is not exempt", "grant truncate on \"it's\" to anon;\n", 1],
    ["inner tag inside an outer one", "do $a$ begin perform $b$ $a$ $b$; end $a$;\nselect '--'; truncate t;\n", 2],
    ["$1 is not a quote", "prepare p as select $1; delete from t;\n", 1],
    ["$$ inside a word", "select a$$b, 'x'; delete from t; -- $$\n", 1],
  ];
  for (const [label, sql, line] of F1_FAIL) {
    it(`F1: ${label}: ${JSON.stringify(sql)} -> FAIL with hit ${line}:`, async ({ expect }) => {
      const r = await migrationRun(sql);
      expectVerifyFail(expect, r, DESTR_FAIL);
      expect(detailOf(r.stdout, DESTR_FAIL)[0]).toBe(`${MIG}:`);
      expect(hits(r.stdout)).toEqual([`${line}:${sql.split("\n")[line - 1]}`]);
    });
  }

  const F1_PASS: string[] = [
    "select E'it\\'s fine'; -- drop table x\n",
    "create function f() returns int language sql as $fn$ select 1 $fn$; -- drop table x\n",
    "grant truncate on t to anon; -- it's ok, $$ here\n",
  ];
  for (const sql of F1_PASS) {
    it(`F1: exemption kept: ${JSON.stringify(sql)} -> PASS`, async ({ expect }) => {
      const r = await migrationRun(sql);
      expect(section(r.stdout, "migrations")).toContain(DESTR_PASS);
      expect(r.stdout).not.toContain(DESTR_FAIL);
      expectVerifyPass(expect, r);
    });
  }

  it("AC16: only new migrations are scanned (a committed destructive migration is not reported)", async ({ expect }) => {
    const r = await verify({
      noPackageJson: true,
      committed: { ...BASE_MIG, "supabase/migrations/20261125000002_old.sql": "drop view v;\n" },
      files: { [MIG]: "select 1;\n" },
    });
    expect(section(r.stdout, "migrations")).toContain(DESTR_PASS);
  });
});

// =====================================================================================================
// C. Empty test suite (L5)
// =====================================================================================================
const L5_FAIL = "  FAIL  test script has --passWithNoTests while test files exist";
const L5_PASS = "  PASS  test script has no --passWithNoTests";
const L5_PASS_NONE = "  PASS  test script may use --passWithNoTests (no test files yet)";
// Task 4ia (AC-A2): the hints no longer cite the task-history archive (not part of the template).
const L5_HINT = "Remove --passWithNoTests from package.json#scripts.test: an empty suite must not pass once tests exist (roles/qa-test.md).";
const WITH_FLAG = "node noop.js --passWithNoTests";

function l5Run(testScript: string | null | undefined, files: Record<string, string>) {
  const s = fakeStatus();
  return verify({ status: s, bundle: { [APP]: publicJs(s) }, testScript, files });
}
/** The [project] result line right before `npm run test`, and the one before that. */
function aroundTest(s: string): [string | undefined, string | undefined] {
  const rl = resultLines(s);
  const i = rl.indexOf("  PASS  npm run test");
  return [rl[i - 2], rl[i - 1]];
}

describe.concurrent("verify.sh --passWithNoTests check (AC20-AC24)", { timeout: TEST_TIMEOUT }, () => {
  it("AC20: flag + a test file -> FAIL right before npm run test, file and hint as detail, exit 1", async ({ expect }) => {
    const r = await l5Run(WITH_FLAG, {
      "lib/foo.test.ts": "\n",
      "node_modules/pkg/x.test.ts": "\n",
      ".next/cache/y.test.js": "\n",
      "tests/e2e/z.spec.ts": "\n",
      "sub/node_modules/q.spec.js": "\n",
    });
    expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_FAIL]);
    expect(detailOf(r.stdout, L5_FAIL)).toEqual(["lib/foo.test.ts", L5_HINT]);
    expectVerifyFail(expect, r, L5_FAIL);
  });

  for (const [i, ext] of ["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts"].entries()) {
    const kind = i % 2 === 0 ? "test" : "spec";
    it(`AC20: a *.${kind}.${ext} file counts as a test file`, async ({ expect }) => {
      const f = `src/a.${kind}.${ext}`;
      const r = await l5Run(WITH_FLAG, { [f]: "\n" });
      expect(detailOf(r.stdout, L5_FAIL)).toEqual([f, L5_HINT]);
      expectVerifyFail(expect, r, L5_FAIL);
    });
  }

  it("AC20: many test files -> detail lists at most 5 paths", async ({ expect }) => {
    const files: Record<string, string> = {};
    for (let k = 1; k <= 7; k++) files[`lib/t${k}.test.ts`] = "\n";
    const r = await l5Run(WITH_FLAG, files);
    const d = detailOf(r.stdout, L5_FAIL);
    expect(d.length).toBe(6);
    expect(d.slice(0, 5).every((p) => /^lib\/t\d\.test\.ts$/.test(p))).toBe(true);
    expect(d[5]).toBe(L5_HINT);
    expectVerifyFail(expect, r, L5_FAIL);
  });

  it("AC21: no flag (vitest run style) -> PASS in the same position", async ({ expect }) => {
    const r = await l5Run(undefined, { "lib/foo.test.ts": "\n" });
    expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_PASS]);
    expectVerifyPass(expect, r);
  });

  it("AC21: this repo's package.json test script has no --passWithNoTests", ({ expect }) => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts.test).toBeTruthy();
    expect(pkg.scripts.test).not.toContain("--passWithNoTests");
  });

  it("AC22: flag and no test files at all -> PASS may use --passWithNoTests", async ({ expect }) => {
    const r = await l5Run(WITH_FLAG, { "lib/foo.ts": "\n", "lib/contest.ts": "\n", "docs/a.test.md": "\n" });
    expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_PASS_NONE]);
    expectVerifyPass(expect, r);
  });

  it("AC22: flag and only tests/e2e/*.spec.ts (and node_modules / .next test files) -> PASS", async ({ expect }) => {
    const r = await l5Run(WITH_FLAG, {
      "tests/e2e/home.spec.ts": "\n",
      "node_modules/pkg/x.test.ts": "\n",
      ".next/server/y.test.js": "\n",
    });
    expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_PASS_NONE]);
    expectVerifyPass(expect, r);
  });

  // N9 (gate round 1): the kebab-case CLI flag and passWithNoTests: true in a root vitest.config.* count too.
  const KEBAB_HINT = "Remove --pass-with-no-tests from package.json#scripts.test: an empty suite must not pass once tests exist (roles/qa-test.md).";
  const cfgHint = (f: string) => `Remove passWithNoTests: true from ${f}: an empty suite must not pass once tests exist (roles/qa-test.md).`;
  const cfg = (line: string) =>
    `import { defineConfig } from "vitest/config";\nexport default defineConfig({\n  test: {\n    ${line}\n  },\n});\n`;

  it("N9: scripts.test with --pass-with-no-tests + a test file -> FAIL, path and the kebab fix line", async ({ expect }) => {
    const r = await l5Run("node noop.js --pass-with-no-tests", { "lib/foo.test.ts": "\n" });
    expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_FAIL]);
    expect(detailOf(r.stdout, L5_FAIL)).toEqual(["lib/foo.test.ts", KEBAB_HINT]);
    expectVerifyFail(expect, r, L5_FAIL);
  });

  it("N9: camelCase flag -> detail unchanged (AC20)", async ({ expect }) => {
    const r = await l5Run(WITH_FLAG, { "lib/foo.test.ts": "\n" });
    expect(detailOf(r.stdout, L5_FAIL)).toEqual(["lib/foo.test.ts", L5_HINT]);
    expectVerifyFail(expect, r, L5_FAIL);
  });

  for (const [label, line] of [
    ["passWithNoTests: true", "passWithNoTests: true,"],
    ['"passWithNoTests" : true', '"passWithNoTests" : true,'],
    ["'passWithNoTests':true", "'passWithNoTests':true,"],
  ] as const) {
    it(`N9: vitest.config.ts with ${label}, scripts.test without the flag + a test file -> FAIL with the config fix line`, async ({ expect }) => {
      const r = await l5Run(undefined, { "lib/foo.test.ts": "\n", "vitest.config.ts": cfg(line) });
      expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_FAIL]);
      expect(detailOf(r.stdout, L5_FAIL)).toEqual(["lib/foo.test.ts", cfgHint("vitest.config.ts")]);
      expectVerifyFail(expect, r, L5_FAIL);
    });
  }

  it("N9: vitest.config.mts with passWithNoTests: true -> the fix line names that file", async ({ expect }) => {
    const r = await l5Run(undefined, { "lib/foo.test.ts": "\n", "vitest.config.mts": cfg("passWithNoTests: true,") });
    expect(detailOf(r.stdout, L5_FAIL)).toEqual(["lib/foo.test.ts", cfgHint("vitest.config.mts")]);
    expectVerifyFail(expect, r, L5_FAIL);
  });

  it("N9: flag in scripts.test and in the config -> one fix line per place", async ({ expect }) => {
    const r = await l5Run(WITH_FLAG, { "lib/foo.test.ts": "\n", "vitest.config.ts": cfg("passWithNoTests: true,") });
    expect(detailOf(r.stdout, L5_FAIL)).toEqual(["lib/foo.test.ts", L5_HINT, cfgHint("vitest.config.ts")]);
    expectVerifyFail(expect, r, L5_FAIL);
  });

  for (const [label, line] of [
    ["// passWithNoTests: true", "// passWithNoTests: true,"],
    ["/* passWithNoTests: true */", "/* passWithNoTests: true */"],
    ["passWithNoTests: false", "passWithNoTests: false,"],
  ] as const) {
    it(`N9: vitest.config.ts with ${label} -> PASS test script has no --passWithNoTests`, async ({ expect }) => {
      const r = await l5Run(undefined, { "lib/foo.test.ts": "\n", "vitest.config.ts": cfg(line) });
      expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_PASS]);
      expectVerifyPass(expect, r);
    });
  }

  it("N9: config with passWithNoTests: true and no test files -> PASS may use --passWithNoTests", async ({ expect }) => {
    const r = await l5Run(undefined, { "lib/foo.ts": "\n", "vitest.config.ts": cfg("passWithNoTests: true,") });
    expect(aroundTest(r.stdout)).toEqual(["  PASS  npm run lint", L5_PASS_NONE]);
    expectVerifyPass(expect, r);
  });

  it("N9: this repo's vitest.config.* sets no passWithNoTests: true", ({ expect }) => {
    for (const n of readdirSync(ROOT).filter((n) => /^vitest\.config\./.test(n))) {
      const live = readFileSync(join(ROOT, n), "utf8")
        .split(/\r?\n/)
        .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l));
      expect(live.some((l) => /passWithNoTests["']?\s*:\s*true/.test(l)), n).toBe(false);
    }
  });

  it("AC23: no test script -> no L5 line, existing 'script test missing' FAIL unchanged", async ({ expect }) => {
    const r = await l5Run(null, { "lib/foo.test.ts": "\n" });
    expect(r.stdout).not.toMatch(/passWithNoTests/);
    expectVerifyFail(expect, r, "  FAIL  script 'test' missing from package.json");
    expect(detailOf(r.stdout, "  FAIL  script 'test' missing from package.json")).toEqual([
      "Add it. verify.sh needs a deterministic test command.",
    ]);
  });

  it("AC24: roles/qa-test.md 'Done when (gate)' has the L5 bullet right after the verify.sh bullet, nothing else", ({ expect }) => {
    const md = readFileSync(join(ROOT, "roles", "qa-test.md"), "utf8").replace(/\r\n/g, "\n");
    const m = /## Done when \(gate\)\n([\s\S]*?)\n## /.exec(md);
    expect(m).not.toBeNull();
    const bullets = m![1].split("\n").filter((l) => l.trim() !== "");
    expect(bullets).toEqual([
      "- Every line in `test-plan.md` has a test, and all pass on the branch.",
      "- Every row marked applicable in the threat model has an abuse test.",
      "- `verify.sh` passes (including `test:e2e`).",
      "- `package.json`'s `test` script has no `--passWithNoTests` once any test file exists (verify.sh FAILs otherwise; L5).",
    ]);
  });
});

// =====================================================================================================
// E. AC34 (static part): nothing secret-shaped is committed with these tests
// =====================================================================================================
describe("AC34: test sources hold no secret-shaped strings (gitleaks scans history)", () => {
  const files = () => [
    join(ROOT, "tests", "integration", "verify-fixes.test.ts"),
    // Task 4ia: the bootstrap-check tests moved to these files.
    join(ROOT, "tests", "integration", "bootstrap-fixture.ts"),
    join(ROOT, "tests", "integration", "bootstrap-check.test.ts"),
    // The pilot-only file is not in a template copy (AC-A5): checked only where it exists.
    ...[join(ROOT, "tests", "integration", "pilot-history-bootstrap.test.ts")].filter((p) => existsSync(p)),
    ...walk(join(ROOT, "tests", "integration", "fixtures", "4d")),
  ];
  /** verify.sh's own fallback secret-scan pattern (used when gitleaks isn't installed), read from the script. */
  const verifyPatterns = () => {
    const m = /^\s*PATTERNS='([^']+)'/m.exec(readFileSync(join(ROOT, "scripts", "verify.sh"), "utf8"));
    if (!m) throw new Error("PATTERNS not found in scripts/verify.sh");
    return m[1];
  };

  it("this file and tests/integration/fixtures/4d/ hold no JWT, sb_secret_ key, Stripe key or password URL literal", ({ expect }) => {
    const shapes = [
      /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\./,
      new RegExp("sb_" + "secret_" + "[A-Za-z0-9_-]{20,}"),
      new RegExp("sk_" + "(live|test)_" + "[A-Za-z0-9]{8,}"),
      // any URL with user and password before the host, template placeholders included (a `${...}` password matches)
      /[a-z][a-z0-9+.-]*:\/\/[^:@/\s"'`]+:[^@/\s"'`]+@/i,
      // verify.sh's fallback pattern, POSIX classes translated
      new RegExp(verifyPatterns().split("[:space:]").join("\\s")),
    ];
    for (const f of files()) {
      const text = readFileSync(f, "utf8");
      for (const re of shapes) expect(re.test(text), `${re} in ${f}`).toBe(false);
    }
  });

  it("verify.sh's fallback scan (grep -IqE with its PATTERNS, run in Git Bash) finds nothing in these files", ({ expect }) => {
    for (const f of files()) {
      const r = spawnSync(BASH, ["-c", 'grep -IqE "$1" "$2"', "grep", verifyPatterns(), posix(f)], { encoding: "utf8" });
      expect(r.status, `verify.sh fallback pattern matches ${f}`).toBe(1);
    }
  });
});
