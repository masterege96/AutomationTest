// Task 4g: tests for scripts/db-lock.sh (the local test lock), the lock / per-run log dir / stack-origin parts of
// scripts/verify.sh, and the runner guards in vitest.config.ts and playwright.config.ts. ACs AC1-AC25 and AC30-AC43 of
// tasks/4g/TASK_BRIEF.md, against devops-cicd's "contract for qa-test" (brief Handoff, 2026-12-03 build).
//
// Every run happens in a temporary git repository outside the worktree (fs.mkdtemp, `git worktree add` for a second
// worktree), with a stub `supabase` first on PATH that records each call and whether the lock dir existed at that
// moment. No Docker, no real stack, no network, no production. Fake holder records (dead PID, other host, malformed)
// are written by the test as the contract describes; mtimes are set explicitly (utimesSync).
//
// Environment: this file itself runs under the real repository's lock (`bash scripts/db-lock.sh run -- npx vitest
// run ...`; in CI under verify.sh), so the test process has a DB_LOCK_TOKEN for the real repository. Every spawned run
// gets an env without CI, GITHUB_ACTIONS, GIT_DIR & co. and DB_LOCK_* unless the test sets them, and every test that
// needs a free lock uses its own temp repository.
//
// Timing: no fixed sleeps; tests wait for files or exits (waitFor). Bounds are generous for slow CI runners; the ACs
// that name a time (AC2: >= 2 s and < 10 s; AC41: SIGKILL after 10 s) run in a sequential block.
//
// Windows (AC26, by hand): Git Bash is called explicitly. Signal, file-mode and symlink tests run on Linux only.
// PIDs: the script records and checks MSYS PIDs (`$$`, `kill -0`) on Git Bash, which differ from node's Windows PIDs
// (child.pid, process.pid). So every PID the tests write into a record or compare with one comes from bash itself:
// the live fake holder is a bash process that printed its own `$$` (LIVE_PID), and hold() reads the script's PID as
// its <cmd>'s `$PPID`. Liveness is checked with bash's `kill -0` on Windows.
// Wrappers for commands that live in /usr/bin (mkdir, mktemp) are exported bash functions (BASH_FUNC_<name>%%), not
// PATH stubs: Git for Windows' bash.exe puts /usr/bin first on PATH, so a PATH stub for those would be skipped.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const WIN = process.platform === "win32";
const LINUX = process.platform === "linux";
const BASH = WIN ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash";
const posix = (p: string) => p.split("\\").join("/");
const LOCK_SH = posix(join(ROOT, "scripts", "db-lock.sh"));
const VERIFY_SH = posix(join(ROOT, "scripts", "verify.sh"));
const TEST_TIMEOUT = 120_000;
const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";

// ---------- this host, as the script sees it ----------
const sh = (script: string, ...args: string[]) =>
  spawnSync(BASH, ["-c", script, "_", ...args], { encoding: "utf8" }).stdout.replace(/\r?\n$/, "");
const HOST = sh("uname -n");
const OS = sh("uname -s");
const KERNEL = sh("uname -r");
/** The path as the script prints it (`pwd -P` in bash: physical; /c/... on Git Bash). */
const bashPath = (p: string) => sh('cd -P -- "$1" && pwd -P', posix(p));

// ---------- temp dirs, child processes ----------
const temps: string[] = [];
const children = new Set<ChildProcess>();
const gates: string[] = [];
const running = (c: ChildProcess) => c.exitCode === null && c.signalCode === null;
afterAll(async () => {
  // 1. open every gate: waiting <cmd>s (and the live fake holder) end by themselves
  for (const g of gates) {
    try {
      writeFileSync(g, "");
    } catch {
      /* dir already gone */
    }
  }
  // 2. give them time to exit, then kill what is left, as a process tree (Windows: taskkill /T; the bash wait loops
  //    also end once their gate's dir is removed in step 3)
  const end = Date.now() + 15_000;
  while ([...children].some(running) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  for (const c of children) {
    if (!running(c)) continue;
    if (WIN) spawnSync("taskkill", ["/T", "/F", "/PID", String(c.pid)], { stdio: "ignore" });
    else c.kill("SIGKILL");
  }
  // 3. remove the temp dirs; Windows may briefly keep a handle open (EPERM/EBUSY): retry, then report, not fail
  for (const d of temps) {
    try {
      rmSync(d, { recursive: true, force: true, maxRetries: WIN ? 10 : 0, retryDelay: 200 });
    } catch (e) {
      if (!WIN) throw e;
      console.warn(`could not remove temp dir ${d}: ${(e as Error).message}`);
    }
  }
}, 60_000);
function tempDir(prefix: string): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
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
const rnd = (n = 6) => randomBytes(n).toString("hex");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const isoNow = (offsetS = 0) => new Date(Date.now() + offsetS * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");

async function waitFor(what: string, pred: () => boolean, timeoutMs = 60_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!pred()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
/** Is a PID (as bash sees it: MSYS PIDs on Git Bash) running? */
function alive(pid: number | string): boolean {
  if (WIN) return spawnSync(BASH, ["-c", 'kill -0 "$1" 2>/dev/null', "_", String(pid)]).status === 0;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}
/** A PID that no process uses right now, as bash sees it (checked, not assumed). */
function deadPid(): number {
  const p = sh('for p in $(seq 999999 -1 999000); do kill -0 "$p" 2>/dev/null || { echo "$p"; break; }; done');
  if (!/^\d+$/.test(p)) throw new Error("no free pid found");
  return Number(p);
}
/** Wait loop for a gate file "$N" in bash: ends when the gate exists or its dir was removed (cleanup). */
const gateLoop = (n: number) => `while [ ! -e "$${n}" ] && [ -d "\${${n}%/*}" ]; do sleep 0.05; done`;

// ---------- git repos ----------
function git(cwd: string, ...args: string[]): string {
  const r = spawnSync(
    "git",
    ["-c", "user.name=qa-test", "-c", "user.email=qa-test@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8", env: gitEnv() },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}
function gitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[k];
  return env;
}

const BRIEF = "# Task qa\n\n## Scope\n\n**Allowed paths**\n\n```\n*\n```\n";
const CONFIG_TOML =
  'project_id = "qa4g"\n\n[auth.email.template.magic_link]\nsubject = "Code"\n' +
  'content_path = "./supabase/templates/magic_link.html"\n';

interface RepoOpts {
  /** add supabase/config.toml with a content_path template (default false) */
  supabase?: boolean;
  /** package.json mode: none (default), pass (scripts that pass, build writes a bundle), or custom scripts */
  pkg?: "none" | "pass" | Record<string, string>;
  files?: Record<string, string>;
  /** directory name inside the temp dir (default "repo") */
  name?: string;
}
/** A git repository (main + task branch test/qa4g-fixture) in a fresh temp dir. Returns its physical path. */
function makeRepo(o: RepoOpts = {}): string {
  const parent = tempDir("qa4g-");
  const dir = join(parent, o.name ?? "repo");
  mkdirSync(dir);
  const files: Record<string, string> = {
    ".gitignore": ".next/\nnode_modules\n",
    "qa-brief.md": BRIEF,
    ...(o.files ?? {}),
  };
  if (o.supabase) {
    files["supabase/config.toml"] = CONFIG_TOML;
    files["supabase/templates/magic_link.html"] = "<p>{{ .Token }}</p>\n";
  }
  if (o.pkg && o.pkg !== "none") {
    const scripts =
      o.pkg === "pass"
        ? { typecheck: "node noop.js", lint: "node noop.js", test: "node noop.js", build: "node build.js" }
        : o.pkg;
    files["package.json"] = JSON.stringify({ name: "qa4g-fixture", private: true, scripts }, null, 2) + "\n";
    files["noop.js"] = "\n";
    files["build.js"] =
      'const fs = require("fs");\nfs.mkdirSync(".next/static", { recursive: true });\n' +
      'fs.writeFileSync(".next/static/app.js", "self.x=1;\\n");\n';
  }
  writeFiles(dir, files);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", "test/qa4g-fixture");
  return realpathSync(dir);
}
const commonDir = (repo: string) => realpathSync(join(repo, ".git"));
const lockDir = (repo: string) => join(commonDir(repo), "local-test-lock");
const holderPath = (repo: string) => join(lockDir(repo), "holder");
const originPath = (repo: string) => join(commonDir(repo), "local-stack-origin");
const breakerPath = (repo: string) => join(commonDir(repo), "local-test-lock.breaker");
const lockExists = (repo: string) => existsSync(lockDir(repo));

// ---------- stubs and env ----------
interface Ctx {
  bin: string;
  state: string;
  tmp: string;
  calls: () => string[];
  npmCalls: () => string[];
  mkdirAttempts: () => number;
}
/**
 * Stub dir: `supabase` (records "<args> lock=yes|no" using $QA_LOCK; `status` exits 0 only while the state file
 * `running` exists; `start` prints a stack key line and creates `running`, or with `start-fails` prints 30 lines and
 * exits 1; `status -o env` prints sentinel stack keys) and `npm` (runs package.json scripts directly, logs calls).
 * mkdir/mktemp wrappers: see wrapMkdir() / wrapMktemp().
 */
function makeCtx(o: { running?: boolean; startFails?: boolean } = {}): Ctx {
  const d = tempDir("qa4g-ctx-");
  const bin = join(d, "bin");
  const state = join(d, "state");
  const tmp = join(d, "tmp");
  mkdirSync(bin);
  mkdirSync(state);
  mkdirSync(tmp);
  writeExecutable(
    join(bin, "supabase"),
    [
      "#!/usr/bin/env bash",
      `S=${JSON.stringify(posix(state))}`,
      'if [ -n "${QA_LOCK:-}" ] && [ -d "$QA_LOCK" ]; then L=yes; else L=no; fi',
      'printf \'%s lock=%s\\n\' "$*" "$L" >> "$S/calls.log"',
      'case "$*" in',
      '  "status -o env") [ -f "$S/running" ] || exit 1',
      '    printf \'API_URL="http://127.0.0.1:54321"\\nSERVICE_ROLE_KEY="SENTINEL_SR"\\nJWT_SECRET="SENTINEL_JWT"\\n\'; exit 0 ;;',
      '  status) [ -f "$S/running" ] && exit 0; exit 1 ;;',
      '  start) if [ -f "$S/start-fails" ]; then for i in $(seq -w 1 30); do echo "start-fail-line-$i"; done; exit 1; fi',
      '    echo "service_role key: SENTINEL_START"; : > "$S/running"; exit 0 ;;',
      '  stop) rm -f "$S/running"; echo "Stopped supabase local development setup."; exit 0 ;;',
      '  --version) echo "2.0.0"; exit 0 ;;',
      "  *) echo \"ok: $*\"; exit 0 ;;",
      "esac",
      "",
    ].join("\n"),
  );
  writeExecutable(
    join(bin, "npm"),
    [
      "#!/usr/bin/env bash",
      `printf '%s\\n' "$*" >> ${JSON.stringify(posix(join(state, "npm.log")))}`,
      '[ "$1" = run ] || { echo "npm stub: only npm run" >&2; exit 97; }',
      `cmd=$(node -e "process.stdout.write(require('./package.json').scripts?.[process.argv[1]] || '')" "$2")`,
      '[ -n "$cmd" ] || { echo "npm stub: missing script $2" >&2; exit 1; }',
      'exec sh -c "$cmd"',
      "",
    ].join("\n"),
  );
  if (o.running) writeFileSync(join(state, "running"), "");
  if (o.startFails) writeFileSync(join(state, "start-fails"), "");
  const readLines = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean) : []);
  return {
    bin,
    state,
    tmp,
    calls: () => readLines(join(state, "calls.log")),
    npmCalls: () => readLines(join(state, "npm.log")),
    mkdirAttempts: () => readLines(join(state, "mkdir.log")).length,
  };
}

/**
 * Env for one job whose `mkdir` is wrapped (an exported bash function, so it wins over /usr/bin on Git Bash too):
 * - log: append "attempt" to `log` for every mkdir of the lock path (AC3, AC42);
 * - breakerGate: before the breaker mkdir, create "<gate>.waiting" and wait for <gate> (AC33 re-read);
 * - vanishGate (S1): on the first failing mkdir of the lock path, create <gate>, wait until the lock path is gone
 *   (the holder released), then return the failure, so the script sees "mkdir failed, nothing there".
 */
function wrapMkdir(o: { log?: string; breakerGate?: string; vanishGate?: string }): Record<string, string> {
  const e: Record<string, string> = {
    "BASH_FUNC_mkdir%%": [
      "() { local last; for last in \"$@\"; do :; done",
      'if [ -n "${QA_MKDIR_LOG:-}" ]; then case "$last" in */local-test-lock) echo attempt >> "$QA_MKDIR_LOG" ;; esac; fi',
      'if [ -n "${QA_BREAKER_GATE:-}" ]; then case "$last" in *.breaker) : > "$QA_BREAKER_GATE.waiting"; while [ ! -e "$QA_BREAKER_GATE" ] && [ -d "${QA_BREAKER_GATE%/*}" ]; do sleep 0.05; done ;; esac; fi',
      'if [ -n "${QA_VANISH_GATE:-}" ]; then case "$last" in */local-test-lock) command mkdir "$@" && return 0',
      '  if [ ! -e "$QA_VANISH_GATE" ]; then : > "$QA_VANISH_GATE"; while [ -e "$last" ] && [ -d "${QA_VANISH_GATE%/*}" ]; do sleep 0.1; done; fi',
      "  return 1 ;; esac; fi",
      'command mkdir "$@"; }',
    ].join("\n"),
  };
  if (o.log) e.QA_MKDIR_LOG = posix(o.log);
  if (o.breakerGate) e.QA_BREAKER_GATE = posix(o.breakerGate);
  if (o.vanishGate) e.QA_VANISH_GATE = posix(o.vanishGate);
  return e;
}
/** N1: `mktemp` of the holder temp file creates <gate> and waits for <gate>.go (job held between mkdir and record). */
function wrapMktemp(gate: string): Record<string, string> {
  return {
    "BASH_FUNC_mktemp%%": [
      '() { case "$*" in *holder.tmp.*) : > "$QA_MKTEMP_GATE"',
      '  while [ ! -e "$QA_MKTEMP_GATE.go" ] && [ -d "${QA_MKTEMP_GATE%/*}" ]; do sleep 0.05; done ;; esac',
      'command mktemp "$@"; }',
    ].join("\n"),
    QA_MKTEMP_GATE: posix(gate),
  };
}

// ---------- a live process for fake holder records (its PID as bash sees it) ----------
let LIVE_PID = "";
beforeAll(async () => {
  const d = tempDir("qa4g-live-");
  const pidFile = join(d, "pid");
  const gate = join(d, "gate");
  gates.push(gate);
  const c = spawn(BASH, ["-c", `echo $$ > "$1"; ${gateLoop(2)}`, "_", posix(pidFile), posix(gate)], { stdio: "ignore" });
  children.add(c);
  await waitFor("the live fake holder", () => existsSync(pidFile) && /^\d+\n$/.test(readFileSync(pidFile, "utf8")), 30_000);
  LIVE_PID = readFileSync(pidFile, "utf8").trim();
  expect(alive(LIVE_PID)).toBe(true);
}, 60_000);

/**
 * process.env without CI, GITHUB_*, GIT_DIR & co., DB_LOCK_* and secret vars; TMPDIR = the ctx's tmp; stubs first on
 * PATH; QA_LOCK = the repo's lock dir (for the supabase stub). `extra` values of undefined delete the key.
 */
function env(ctx: Ctx, repo: string | null, extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(e)) {
    const u = k.toUpperCase();
    if (
      u === "CI" ||
      u.startsWith("GITHUB_") ||
      u.startsWith("DB_LOCK_") ||
      ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "DESTRUCTIVE_APPROVED"].includes(u) ||
      ["TEMP", "TMP", "TMPDIR"].includes(u) ||
      /SERVICE_ROLE|SECRET|API_KEY|DATABASE_URL|SUPABASE_ACCESS_TOKEN/.test(u) ||
      u.startsWith("NEXT_PUBLIC_") ||
      u === "MAILPIT_URL"
    )
      delete e[k];
  }
  e[PATH_KEY] = ctx.bin + delimiter + (process.env[PATH_KEY] ?? "");
  e.TEMP = ctx.tmp;
  e.TMP = ctx.tmp;
  e.TMPDIR = posix(ctx.tmp);
  if (repo) e.QA_LOCK = posix(lockDir(repo));
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete e[k];
    else e[k] = v;
  }
  return e;
}

// ---------- running the scripts ----------
type Run = { code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string; ms: number };
interface Started {
  child: ChildProcess;
  pid: number;
  done: Promise<Run>;
}
function start(args: string[], cwd: string, e: NodeJS.ProcessEnv, program = LOCK_SH): Started {
  const t0 = Date.now();
  const child = spawn(BASH, [program, ...args], { cwd, env: e });
  children.add(child);
  let stdout = "";
  let stderr = "";
  child.stdout!.setEncoding("utf8").on("data", (d: string) => (stdout += d));
  child.stderr!.setEncoding("utf8").on("data", (d: string) => (stderr += d));
  const done = new Promise<Run>((resolve, reject) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 110_000);
    child.on("error", reject);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout: stdout.replace(/\r\n/g, "\n"), stderr: stderr.replace(/\r\n/g, "\n"), ms: Date.now() - t0 });
    });
  });
  return { child, pid: child.pid!, done };
}
const lockSh = (args: string[], cwd: string, e: NodeJS.ProcessEnv) => start(args, cwd, e).done;
const verifySh = (args: string[], cwd: string, e: NodeJS.ProcessEnv) => start(args, cwd, e, VERIFY_SH).done;
const VERIFY_ARGS = ["--brief", "qa-brief.md"];

/**
 * A real holder: `db-lock.sh run -- bash -c <wait for gate>` in `repo`. Resolves once <cmd> runs; release() lets
 * <cmd> exit with `code` and returns the run.
 */
async function hold(repo: string, ctx: Ctx, extra: Record<string, string | undefined> = {}, code = 0) {
  const d = tempDir("qa4g-hold-");
  const started = join(d, "started");
  const gate = join(d, "gate");
  gates.push(gate);
  const s = start(
    // <cmd> writes its token and its parent's PID (db-lock.sh's own `$$`, the PID in the record) on two lines
    ["run", "--", "bash", "-c", `printf '%s\\n%s\\n' "$DB_LOCK_TOKEN" "$PPID" > "$1.tmp"; mv "$1.tmp" "$1"; ${gateLoop(2)}; exit "$3"`, "_", posix(started), posix(gate), String(code)],
    repo,
    env(ctx, repo, extra),
  );
  let exited = false;
  void s.done.then(() => (exited = true));
  await waitFor("the holder's command to start", () => existsSync(started) || exited);
  if (exited) throw new Error(`holder exited early: ${JSON.stringify(await s.done)}`);
  const [token, lockPid] = readFileSync(started, "utf8").split("\n");
  return {
    ...s,
    token,
    /** the PID db-lock.sh records (`$$`; on Git Bash an MSYS PID, not child.pid) */
    lockPid,
    release: async () => {
      writeFileSync(gate, "");
      return s.done;
    },
  };
}

/** A command (argv) that writes "<marker>" when it runs and exits with `code`. */
const touchCmd = (marker: string, code = 0) => ["bash", "-c", 'echo ran > "$1"; exit "$2"', "_", posix(marker), String(code)];

// ---------- holder records written by the test (contract: fields, order, formats) ----------
interface Rec {
  token_sha256: string;
  pid: string;
  host: string;
  os: string;
  kernel: string;
  worktree: string;
  started: string;
  command: string;
  log_dir: string;
}
const REC_KEYS: (keyof Rec)[] = ["token_sha256", "pid", "host", "os", "kernel", "worktree", "started", "command", "log_dir"];
/** Writes the lock dir and a holder record (default: a live holder = this test process, on this host). */
function fakeLock(repo: string, over: Partial<Rec> = {}, raw?: string): { token: string; text: string } {
  const token = rnd(32);
  const rec: Rec = {
    token_sha256: sha256(token),
    pid: LIVE_PID,
    host: HOST,
    os: OS,
    kernel: KERNEL,
    worktree: bashPath(repo),
    started: isoNow(-5),
    command: "npx vitest run fake",
    log_dir: "",
    ...over,
  };
  const text = raw ?? REC_KEYS.map((k) => `${k}=${rec[k]}`).join("\n") + "\n";
  mkdirSync(lockDir(repo), { mode: 0o700 });
  writeFileSync(holderPath(repo), text, { mode: 0o600 });
  return { token, text };
}
function fakeEmptyLock(repo: string, mtimeOffsetS: number) {
  mkdirSync(lockDir(repo), { mode: 0o700 });
  const t = Date.now() / 1000 + mtimeOffsetS;
  utimesSync(lockDir(repo), t, t);
}
function writeOrigin(repo: string, worktree: string) {
  writeFileSync(originPath(repo), `worktree=${worktree}\nrecorded=${isoNow(-60)}\n`, { mode: 0o600 });
}
const readOrigin = (repo: string) => readFileSync(originPath(repo), "utf8");

// ---------- output ----------
const lines = (s: string) => s.split("\n");
const lastLine = (s: string) => lines(s).filter((l) => l.trim() !== "").pop() ?? "";
const RESULT_RE = /^ {2}(PASS|FAIL|SKIP) {2}/;
const resultLines = (s: string) => lines(s).filter((l) => RESULT_RE.test(l));
const BUSY_RE =
  /^database busy: the local test lock is held by pid (\d+) on (.+) since (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ) \((.*): (.*)\); held for (\d+ s|\d+ min)$/;
const busyLines = (s: string) => lines(s).filter((l) => l.startsWith("database busy:"));
const WAIT_USAGE = "usage error: DB_LOCK_WAIT_SECONDS must be a whole number of seconds from 0 to 3600";
const logDirOf = (stdout: string) => /^ {2}\(local test lock: (?:taken|held by the calling job); logs: (.+)\)$/m.exec(stdout)?.[1] ?? "";
const nativeOf = (p: string) => (WIN ? sh('cygpath -w "$1"', p) : p);
/** Every file under dir (recursive), skipping nothing; symlinks are not followed. */
function walk(dir: string): string[] {
  const out: string[] = [];
  const rec = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const st = lstatSync(p);
      if (st.isDirectory()) rec(p);
      else if (st.isFile()) out.push(p);
    }
  };
  if (existsSync(dir)) rec(dir);
  return out;
}
/** Files under the git common dir that the lock code writes (lock dir, breaker, origin record and temp files). */
function lockFiles(repo: string): string[] {
  const c = commonDir(repo);
  return readdirSync(c)
    .filter((n) => n.startsWith("local-test-lock") || n.startsWith("local-stack-origin"))
    .flatMap((n) => (lstatSync(join(c, n)).isDirectory() ? walk(join(c, n)) : [join(c, n)]));
}
const ESC = "\u001b";
const CR = "\r";

// =====================================================================================================
// A. The lock (AC1-AC12)
// =====================================================================================================
describe.concurrent("A. the lock: run, status, busy, stale, nesting (AC1-AC12)", { timeout: TEST_TIMEOUT }, () => {
  it("AC1: free lock -> <cmd> runs with DB_LOCK_TOKEN, status shows the holder (no hash), exit code passed, lock gone", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const out = tempDir("qa4g-out-");
    const before = await lockSh(["status"], repo, env(ctx, repo));
    expect(lines(before.stdout)[0]).toBe("local test lock: free");
    for (const code of [0, 5]) {
      const status = join(out, `status-${code}.txt`);
      const tok = join(out, `token-${code}.txt`);
      const holder = join(out, `holder-${code}.txt`);
      const r = await lockSh(
        [
          "run",
          "--",
          "bash",
          "-c",
          'printf %s "$DB_LOCK_TOKEN" > "$2"; cp "$4" "$5"; bash "$1" status > "$3"; exit "$6"',
          "_",
          LOCK_SH,
          posix(tok),
          posix(status),
          posix(holderPath(repo)),
          posix(holder),
          String(code),
        ],
        repo,
        env(ctx, repo),
      );
      expect(r.code, r.stderr).toBe(code);
      const token = readFileSync(tok, "utf8");
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      const st = readFileSync(status, "utf8");
      const sl = lines(st);
      const m = /^local test lock: held by pid (\d+) on (.+) since (\S+) \(held for \d+ s\)$/.exec(sl[0]);
      expect(m, st).not.toBeNull();
      expect(m![2]).toBe(HOST);
      expect(m![3]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
      expect(sl).toContain(`  host:      ${HOST} (${OS} ${KERNEL})`);
      expect(sl).toContain(`  worktree:  ${bashPath(repo)}`);
      expect(sl.some((l) => l.startsWith("  command:   bash -c "))).toBe(true);
      expect(sl).toContain("  log dir:   none");
      expect(sl).toContain(`  lock path: ${bashPath(commonDir(repo))}/local-test-lock`);
      // AC30: the hash and the token are not printed
      const rec = readFileSync(holder, "utf8");
      const hash = /^token_sha256=([0-9a-f]{64})$/m.exec(rec)![1];
      expect(hash).toBe(sha256(token));
      expect(st).not.toContain(hash);
      expect(st).not.toContain(token);
      expect(st).not.toMatch(/[0-9a-f]{32,}/);
      expect(lockExists(repo)).toBe(false);
    }
    const after = await lockSh(["status"], repo, env(ctx, repo));
    expect(lines(after.stdout)[0]).toBe("local test lock: free");
    expect(after.code).toBe(0);
  });

  it("AC3: holder releases within the wait bound -> the waiting job takes the lock and runs <cmd> (exit code passed)", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const h = await hold(repo, ctx);
    const marker = join(ctx.tmp, "second-ran");
    const mlog = join(ctx.state, "mkdir.log");
    const second = start(["run", "--", ...touchCmd(marker, 7)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "60", ...wrapMkdir({ log: mlog }) }));
    // the second job has tried at least once (and found the lock held) before the holder releases
    await waitFor("the second job's first attempt", () => ctx.mkdirAttempts() >= 1);
    expect(existsSync(marker)).toBe(false);
    expect((await h.release()).code).toBe(0);
    const r = await second.done;
    expect(r.code, r.stderr).toBe(7);
    expect(readFileSync(marker, "utf8")).toBe("ran\n");
    expect(busyLines(r.stderr)).toEqual([]);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC4: DB_LOCK_WAIT_SECONDS=0 and a held lock -> exit 75 at once", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    fakeLock(repo);
    const marker = join(ctx.tmp, "m");
    const r = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r.code).toBe(75);
    expect(r.ms).toBeLessThan(8_000);
    expect(existsSync(marker)).toBe(false);
    expect(busyLines(r.stderr)).toHaveLength(1);
  });

  it("AC4/AC34: bad DB_LOCK_WAIT_SECONDS values -> usage error, nothing runs, exit 2, no injected marker", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const marker = join(ctx.tmp, "m");
    const m3 = join(ctx.tmp, "m3");
    for (const v of ["-1", "3601", "abc", " 5 ", "1.5", "5s", `a[$(touch ${posix(m3)})]`]) {
      const r = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: v }));
      expect(r.code, v).toBe(2);
      expect(lines(r.stderr), v).toContain(WAIT_USAGE);
      expect(existsSync(marker), v).toBe(false);
      expect(lockExists(repo), v).toBe(false);
      // verify.sh: same line, exit 2, no check
      const vr = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: v }));
      expect(vr.code, v).toBe(2);
      expect(vr.stdout + vr.stderr, v).toContain(WAIT_USAGE);
      expect(vr.stdout, v).not.toContain("[scope]");
    }
    expect(existsSync(m3)).toBe(false);
    // negative control: accepted values run the command
    for (const v of ["0", "0005", "3600", ""]) {
      rmSync(marker, { force: true });
      const r = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: v }));
      expect(r.code, `${v}: ${r.stderr}`).toBe(0);
      expect(existsSync(marker), v).toBe(true);
    }
  });

  it("AC5: five jobs started at once with DB_LOCK_WAIT_SECONDS=0 -> exactly one runs, four exit 75", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const d = tempDir("qa4g-ac5-");
    const gate = join(d, "gate");
    gates.push(gate);
    const jobs = [0, 1, 2, 3, 4].map((i) =>
      start(
        ["run", "--", "bash", "-c", `echo ran > "$1"; ${gateLoop(2)}`, "_", posix(join(d, `ran-${i}`)), posix(gate)],
        repo,
        env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }),
      ),
    );
    const results: (Run | null)[] = [null, null, null, null, null];
    jobs.forEach((j, i) => void j.done.then((r) => (results[i] = r)));
    const ranCount = () => readdirSync(d).filter((n) => n.startsWith("ran-")).length;
    // the winner may still be starting <cmd> when the four others have exited: wait for both
    await waitFor("four jobs to exit and one to run", () => {
      const exited = results.filter(Boolean).length;
      return exited === 5 || (exited >= 4 && ranCount() >= 1);
    });
    const ran = readdirSync(d).filter((n) => n.startsWith("ran-"));
    expect(ran).toHaveLength(1);
    expect(results.filter((r) => r?.code === 75)).toHaveLength(4);
    writeFileSync(gate, "");
    const all = await Promise.all(jobs.map((j) => j.done));
    expect(all.filter((r) => r.code === 0)).toHaveLength(1);
    expect(all.filter((r) => r.code === 75)).toHaveLength(4);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC6: <cmd> fails -> the lock is released (exit code kept)", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const r = await lockSh(["run", "--", "sh", "-c", "exit 1"], repo, env(ctx, repo));
    expect(r.code).toBe(1);
    expect(lockExists(repo)).toBe(false);
    const r2 = await lockSh(["run", "--", "no-such-command-qa4g"], repo, env(ctx, repo));
    expect(r2.code).toBe(127);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC7: the record's token was replaced while <cmd> ran -> the script leaves that lock in place", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const other = sha256(rnd(32));
    const r = await lockSh(
      ["run", "--", "bash", "-c", 'sed "s/^token_sha256=.*/token_sha256=$2/" "$1" > "$1.x" && mv "$1.x" "$1"', "_", posix(holderPath(repo)), other],
      repo,
      env(ctx, repo),
    );
    expect(r.code).toBe(0);
    expect(lockExists(repo)).toBe(true);
    expect(readFileSync(holderPath(repo), "utf8")).toContain(`token_sha256=${other}\n`);
    expect(lines(r.stderr)).toContain(
      `the local test lock was replaced by another job while this one ran; left it in place: ${bashPath(commonDir(repo))}/local-test-lock`,
    );
  });

  it("AC8: stale lock (this host, dead PID) -> removed with the stale line, the lock is taken and <cmd> runs", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const pid = deadPid();
    const started = isoNow(-300);
    fakeLock(repo, { pid: String(pid), started, worktree: "/somewhere/else" });
    const marker = join(ctx.tmp, "m");
    const r = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r.code, r.stderr).toBe(0);
    expect(lines(r.stderr)).toContain(`removed a stale local test lock (pid ${pid} on ${HOST}, /somewhere/else, since ${started})`);
    expect(existsSync(marker)).toBe(true);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC8: a lock without a record is stale only when older than 60 s (mtime set explicitly)", async () => {
    const ctx = makeCtx();
    // old: removed
    const old = makeRepo();
    fakeEmptyLock(old, -120);
    const m1 = join(ctx.tmp, "m1");
    const r1 = await lockSh(["run", "--", ...touchCmd(m1)], old, env(ctx, old, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r1.code, r1.stderr).toBe(0);
    expect(lines(r1.stderr)).toContain("removed a stale local test lock (no holder record, older than 60 seconds)");
    expect(existsSync(m1)).toBe(true);
    // young (10 s) and future (AC32): held
    for (const off of [-10, 3600]) {
      const repo = makeRepo();
      fakeEmptyLock(repo, off);
      const m = join(ctx.tmp, `m${off}`);
      const r = await lockSh(["run", "--", ...touchCmd(m)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
      expect(r.code, String(off)).toBe(75);
      expect(busyLines(r.stderr)).toEqual(["database busy: the local test lock is held (no holder record yet)"]);
      expect(existsSync(m)).toBe(false);
      expect(lockExists(repo)).toBe(true);
      const st = await lockSh(["status"], repo, env(ctx, repo));
      expect(lines(st.stdout)[0]).toMatch(/^local test lock: held \(no holder record yet; taken -?\d+ s ago\)$/);
    }
  });

  it("AC9/AC32: a lock from another host (other host name, or same name with another kernel or OS) is held and never removed", async () => {
    const ctx = makeCtx();
    for (const over of [{ host: "qa-other-host" }, { kernel: KERNEL + "-microsoft-standard-WSL2" }, { os: "MINGW64_NT-10.0" }]) {
      const repo = makeRepo();
      const { text } = fakeLock(repo, { ...over, pid: String(deadPid()) });
      const marker = join(ctx.tmp, `m-${rnd()}`);
      const r = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "1" }));
      expect(r.code, JSON.stringify(over)).toBe(75);
      expect(busyLines(r.stderr)).toHaveLength(1);
      expect(busyLines(r.stderr)[0]).toMatch(BUSY_RE);
      expect(r.stderr).not.toContain("removed a stale");
      expect(existsSync(marker)).toBe(false);
      expect(readFileSync(holderPath(repo), "utf8")).toBe(text);
      const st = await lockSh(["status"], repo, env(ctx, repo));
      expect(st.stdout).toContain("  the holder is on another host");
    }
  });

  it("AC10: held from worktree 1 -> busy in worktree 2 of the same repository; another repository is not affected", async () => {
    const repo = makeRepo();
    const wt2 = join(dirname(repo), "wt2");
    git(repo, "worktree", "add", "-q", wt2, "-b", "test/qa4g-wt2");
    const ctx = makeCtx();
    const h = await hold(repo, ctx);
    const m2 = join(ctx.tmp, "m2");
    const r2 = await lockSh(["run", "--", ...touchCmd(m2)], wt2, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r2.code).toBe(75);
    expect(busyLines(r2.stderr)[0]).toMatch(BUSY_RE);
    expect(BUSY_RE.exec(busyLines(r2.stderr)[0])![1]).toBe(h.lockPid);
    expect(existsSync(m2)).toBe(false);
    const st = await lockSh(["status"], wt2, env(ctx, repo));
    expect(lines(st.stdout)[0]).toMatch(new RegExp(`^local test lock: held by pid ${h.lockPid} `));
    // a different repository
    const other = makeRepo();
    const m3 = join(ctx.tmp, "m3");
    const r3 = await lockSh(["run", "--", ...touchCmd(m3)], other, env(ctx, other, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r3.code, r3.stderr).toBe(0);
    expect(existsSync(m3)).toBe(true);
    expect((await h.release()).code).toBe(0);
    // negative control: once released, worktree 2 runs
    const r4 = await lockSh(["run", "--", ...touchCmd(m2)], wt2, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r4.code, r4.stderr).toBe(0);
  });

  it("AC11: a nested run with the inherited token proceeds at once, keeps the record and does not release", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const out = tempDir("qa4g-nest-");
    const p = (n: string) => posix(join(out, n));
    const script = [
      'cp "$H" "$O/rec-before"',
      'bash "$S" run -- bash -c \'echo inner > "$1"; printf %s "$DB_LOCK_TOKEN" > "$2"\' _ "$O/inner" "$O/inner-token"; echo $? > "$O/inner-rc"',
      'cp "$H" "$O/rec-after"',
      '[ -d "$L" ] && echo yes > "$O/lock-after-inner"',
      'printf %s "$DB_LOCK_TOKEN" > "$O/outer-token"',
    ].join("; ");
    const r = await lockSh(
      ["run", "--", "bash", "-c", script],
      repo,
      env(ctx, repo, { H: posix(holderPath(repo)), O: posix(out), S: LOCK_SH, L: posix(lockDir(repo)), DB_LOCK_WAIT_SECONDS: "0" }),
    );
    expect(r.code, r.stderr).toBe(0);
    expect(readFileSync(p("inner"), "utf8")).toBe("inner\n");
    expect(readFileSync(p("inner-rc"), "utf8").trim()).toBe("0");
    expect(readFileSync(p("rec-after"), "utf8")).toBe(readFileSync(p("rec-before"), "utf8"));
    expect(readFileSync(p("lock-after-inner"), "utf8")).toBe("yes\n");
    expect(readFileSync(p("inner-token"), "utf8")).toBe(readFileSync(p("outer-token"), "utf8"));
    expect(r.stderr).not.toContain("database busy");
    expect(lockExists(repo)).toBe(false);
  });

  it("AC11: verify.sh called by the holder proceeds at once, says so, and does not release the lock", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const out = tempDir("qa4g-nestv-");
    const r = await lockSh(
      ["run", "--", "bash", "-c", 'bash "$V" --brief qa-brief.md > "$O/v.out"; echo $? > "$O/v.rc"; [ -d "$L" ] && echo yes > "$O/lock"'],
      repo,
      env(ctx, repo, { V: VERIFY_SH, O: posix(out), L: posix(lockDir(repo)), DB_LOCK_WAIT_SECONDS: "0" }),
    );
    expect(r.code, r.stderr).toBe(0);
    const v = readFileSync(join(out, "v.out"), "utf8");
    expect(v).toMatch(/^ {2}\(local test lock: held by the calling job; logs: .+\)$/m);
    expect(v).toContain("[scope]");
    expect(lastLine(v)).toMatch(/^verify\.sh: PASS /);
    expect(readFileSync(join(out, "v.rc"), "utf8").trim()).toBe("0");
    expect(readFileSync(join(out, "lock"), "utf8")).toBe("yes\n");
  });

  it("AC11/AC30: forged or left-over tokens are not holding (busy); a free lock gives <cmd> its own new token", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const { token, text } = fakeLock(repo);
    const hash = sha256(token);
    const marker = join(ctx.tmp, "m");
    for (const forged of [hash, "", "*", `${token}\n`, rnd(32), "0".repeat(64), token.toUpperCase(), token.slice(0, 31)]) {
      const r = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_TOKEN: forged, DB_LOCK_WAIT_SECONDS: "0" }));
      expect(r.code, JSON.stringify(forged)).toBe(75);
      expect(existsSync(marker)).toBe(false);
    }
    expect(readFileSync(holderPath(repo), "utf8")).toBe(text);
    // negative control: the real token nests
    const ok = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_TOKEN: token, DB_LOCK_WAIT_SECONDS: "0" }));
    expect(ok.code, ok.stderr).toBe(0);
    expect(readFileSync(holderPath(repo), "utf8")).toBe(text);
    // a non-holding inherited token on a free lock: <cmd> gets a new token, recorded by hash
    const free = makeRepo();
    const left = rnd(32);
    const out = join(ctx.tmp, "tok");
    const rec = join(ctx.tmp, "rec");
    const r = await lockSh(
      ["run", "--", "bash", "-c", 'printf %s "$DB_LOCK_TOKEN" > "$1"; cp "$2" "$3"', "_", posix(out), posix(holderPath(free)), posix(rec)],
      free,
      env(ctx, free, { DB_LOCK_TOKEN: left }),
    );
    expect(r.code, r.stderr).toBe(0);
    const got = readFileSync(out, "utf8");
    expect(got).toMatch(/^[0-9a-f]{64}$/);
    expect(got).not.toBe(left);
    expect(readFileSync(rec, "utf8")).toContain(`token_sha256=${sha256(got)}\n`);
  });

  it("AC12: lock held, DB_LOCK_WAIT_SECONDS=0 -> verify.sh is busy with CI=true, --no-db, both, and --log-dir", async () => {
    const repo = makeRepo({ supabase: true, pkg: "pass" });
    const ctx = makeCtx({ running: true });
    const { text } = fakeLock(repo);
    const someDir = tempDir("qa4g-ld-");
    const cases: [string[], Record<string, string>][] = [
      [VERIFY_ARGS, { CI: "true" }],
      [[...VERIFY_ARGS, "--no-db"], {}],
      [[...VERIFY_ARGS, "--no-db"], { CI: "true" }],
      [[...VERIFY_ARGS, "--log-dir", posix(someDir)], {}],
      [VERIFY_ARGS, { CI: "true", GITHUB_ACTIONS: "true" }],
    ];
    for (const [args, extra] of cases) {
      const r = await verifySh(args, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0", ...extra }));
      const label = `${args.join(" ")} ${JSON.stringify(extra)}`;
      expect(r.code, label).toBe(1);
      expect(busyLines(r.stdout), label).toHaveLength(1);
      expect(lastLine(r.stdout), label).toMatch(/^verify\.sh: FAIL database busy \(held by pid \d+ since \S+, worktree repo\)$/);
      expect(r.stdout, label).not.toContain("[scope]");
    }
    expect(ctx.calls()).toEqual([]);
    expect(ctx.npmCalls()).toEqual([]);
    expect(readFileSync(holderPath(repo), "utf8")).toBe(text);
    // `run --verify` is not a way around the lock either
    const m = join(ctx.tmp, "m");
    const rv = await lockSh(["run", "--verify", "--", ...touchCmd(m)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(rv.code).toBe(1);
    expect(existsSync(m)).toBe(false);
  });
});

// =====================================================================================================
// Timing and signals (sequential: these bounds must not compete with the concurrent block for CPU)
// =====================================================================================================
describe("timing and signals (AC2, AC6, AC13, AC33, AC40-AC42)", { timeout: TEST_TIMEOUT }, () => {
  it("AC2/AC42: held by a live process, DB_LOCK_WAIT_SECONDS=2 -> busy line once, <cmd> never runs, exit 75 after 2-10 s, holder unchanged", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const h = await hold(repo, ctx);
    const rec = readFileSync(holderPath(repo), "utf8");
    const marker = join(ctx.tmp, "m");
    const mlog = join(ctx.state, "mkdir.log");
    const r = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "2", ...wrapMkdir({ log: mlog }) }));
    expect(r.code).toBe(75);
    expect(r.ms).toBeGreaterThanOrEqual(2_000);
    expect(r.ms).toBeLessThan(10_000);
    expect(existsSync(marker)).toBe(false);
    const busy = busyLines(r.stderr);
    expect(busy).toHaveLength(1);
    const m = BUSY_RE.exec(busy[0]);
    expect(m, busy[0]).not.toBeNull();
    expect(m![1]).toBe(h.lockPid);
    if (!WIN) expect(h.lockPid).toBe(String(h.pid));
    expect(m![2]).toBe(HOST);
    expect(m![4]).toBe(bashPath(repo));
    expect(m![5]).toMatch(/^bash -c /);
    expect(r.stdout).toBe("");
    // AC42: no spin: about one attempt per second (3 in 2 s; a busy loop would make hundreds)
    expect(ctx.mkdirAttempts()).toBeGreaterThanOrEqual(2);
    expect(ctx.mkdirAttempts()).toBeLessThanOrEqual(5);
    expect(readFileSync(holderPath(repo), "utf8")).toBe(rec);
    expect(alive(h.lockPid)).toBe(true);
    expect((await h.release()).code).toBe(0);
  });

  it.runIf(LINUX)("AC6/AC40: SIGINT -> exit 130, SIGTERM -> exit 143, lock released, <cmd> gone", async () => {
    for (const [sig, code] of [
      ["SIGINT", 130],
      ["SIGTERM", 143],
    ] as const) {
      const repo = makeRepo();
      const ctx = makeCtx();
      const started = join(ctx.tmp, "started");
      const pidf = join(ctx.tmp, "pid");
      const s = start(["run", "--", "bash", "-c", 'echo $$ > "$2"; touch "$1"; exec sleep 60', "_", posix(started), posix(pidf)], repo, env(ctx, repo));
      await waitFor("cmd start", () => existsSync(started));
      expect(lockExists(repo)).toBe(true);
      s.child.kill(sig);
      const r = await s.done;
      expect(r.code, sig).toBe(code);
      expect(r.ms).toBeLessThan(15_000);
      expect(lockExists(repo), sig).toBe(false);
      expect(alive(Number(readFileSync(pidf, "utf8")))).toBe(false);
    }
  });

  it.runIf(LINUX)("AC41: SIGTERM is forwarded; the lock stays until <cmd>'s trap wrote its marker; <cmd> is gone when the lock is", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const d = posix(ctx.tmp);
    const script = [
      'echo $$ > "$D/pid"',
      'trap \'a=n; [ -d "$L" ] && a=y; sleep 1; b=n; [ -d "$L" ] && b=y; echo "$a $b" > "$D/ev"; touch "$D/marker"; exit 0\' TERM',
      'touch "$D/started"',
      "while :; do sleep 0.1; done",
    ].join("; ");
    const s = start(["run", "--", "bash", "-c", script], repo, env(ctx, repo, { D: d, L: posix(lockDir(repo)) }));
    await waitFor("cmd start", () => existsSync(join(ctx.tmp, "started")));
    s.child.kill("SIGTERM");
    const r = await s.done;
    expect(r.code).toBe(143);
    expect(readFileSync(join(ctx.tmp, "ev"), "utf8")).toBe("y y\n");
    expect(existsSync(join(ctx.tmp, "marker"))).toBe(true);
    expect(alive(Number(readFileSync(join(ctx.tmp, "pid"), "utf8")))).toBe(false);
    expect(lockExists(repo)).toBe(false);
  });

  it.runIf(LINUX)("AC41: a <cmd> that ignores SIGTERM gets SIGKILL after 10 s, then the lock is released", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const d = posix(ctx.tmp);
    const s = start(
      ["run", "--", "bash", "-c", 'trap "" TERM INT; echo $$ > "$D/pid"; touch "$D/started"; while :; do sleep 0.1; done'],
      repo,
      env(ctx, repo, { D: d }),
    );
    await waitFor("cmd start", () => existsSync(join(ctx.tmp, "started")));
    const cmdPid = Number(readFileSync(join(ctx.tmp, "pid"), "utf8"));
    const t0 = Date.now();
    s.child.kill("SIGTERM");
    // watch until the script exits: the lock never disappears while <cmd> is still alive
    let exited = false;
    let goneWhileAlive = false;
    let aliveAt3s = false;
    void s.done.then(() => (exited = true));
    await waitFor("the script to exit", () => {
      if (!lockExists(repo) && alive(cmdPid)) goneWhileAlive = true;
      if (Date.now() - t0 > 3_000 && !exited && alive(cmdPid) && lockExists(repo)) aliveAt3s = true;
      return exited;
    });
    expect(goneWhileAlive).toBe(false);
    expect(aliveAt3s).toBe(true); // still held, <cmd> still alive, well into the 10 s grace period
    const r = await s.done;
    const ms = Date.now() - t0;
    expect(r.code).toBe(143);
    expect(ms).toBeGreaterThanOrEqual(9_500);
    expect(ms).toBeLessThan(60_000);
    expect(alive(cmdPid)).toBe(false);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC33: stale lock + five jobs at once, DB_LOCK_WAIT_SECONDS=20 -> all five run, no two intervals overlap", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    fakeLock(repo, { pid: String(deadPid()) });
    const d = tempDir("qa4g-ac33-");
    const script = [
      'if mkdir "$D/inside" 2>/dev/null; then :; else echo overlap >> "$D/overlap"; fi',
      'echo "start $1 $(date +%s%N)" >> "$D/times"',
      "sleep 0.3",
      'echo "end $1 $(date +%s%N)" >> "$D/times"',
      'rmdir "$D/inside"',
    ].join("; ");
    const jobs = [0, 1, 2, 3, 4].map((i) =>
      start(["run", "--", "bash", "-c", script, "_", String(i)], repo, env(ctx, repo, { D: posix(d), DB_LOCK_WAIT_SECONDS: "20" })),
    );
    const rs = await Promise.all(jobs.map((j) => j.done));
    expect(rs.map((r) => r.code)).toEqual([0, 0, 0, 0, 0]);
    expect(existsSync(join(d, "overlap"))).toBe(false);
    const ev = readFileSync(join(d, "times"), "utf8").trim().split("\n").map((l) => l.split(" "));
    const iv = [0, 1, 2, 3, 4].map((i) => {
      const s = ev.find((e) => e[0] === "start" && e[1] === String(i))!;
      const e = ev.find((x) => x[0] === "end" && x[1] === String(i))!;
      return [BigInt(s[2]), BigInt(e[2])] as const;
    });
    iv.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    for (let k = 1; k < iv.length; k++) expect(iv[k][0] >= iv[k - 1][1]).toBe(true);
    // exactly one job removed the stale lock
    expect(rs.filter((r) => r.stderr.includes("removed a stale local test lock"))).toHaveLength(1);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC33: stale lock + five jobs at once, DB_LOCK_WAIT_SECONDS=0 -> exactly one runs, four exit 75", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    fakeLock(repo, { pid: String(deadPid()) });
    const d = tempDir("qa4g-ac33b-");
    const gate = join(d, "gate");
    gates.push(gate);
    const jobs = [0, 1, 2, 3, 4].map((i) =>
      start(
        ["run", "--", "bash", "-c", `echo ran > "$1"; ${gateLoop(2)}`, "_", posix(join(d, `ran-${i}`)), posix(gate)],
        repo,
        env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }),
      ),
    );
    const results: (Run | null)[] = [null, null, null, null, null];
    jobs.forEach((j, i) => void j.done.then((r) => (results[i] = r)));
    const ranCount = () => readdirSync(d).filter((n) => n.startsWith("ran-")).length;
    // the winner may still be starting <cmd> when the four others have exited: wait for both
    await waitFor("four jobs to exit and one to run", () => {
      const exited = results.filter(Boolean).length;
      return exited === 5 || (exited >= 4 && ranCount() >= 1);
    });
    expect(readdirSync(d).filter((n) => n.startsWith("ran-"))).toHaveLength(1);
    writeFileSync(gate, "");
    const all = await Promise.all(jobs.map((j) => j.done));
    expect(all.filter((r) => r.code === 0)).toHaveLength(1);
    expect(all.filter((r) => r.code === 75)).toHaveLength(4);
  });

  it("AC33: a job that judged a lock stale removes it only if the record re-read under the breaker is byte-identical", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    fakeLock(repo, { pid: String(deadPid()) });
    const g = join(ctx.tmp, "breaker-gate");
    gates.push(g);
    // B judges the lock stale, then is held just before it takes the breaker
    const bRan = join(ctx.tmp, "b-ran");
    const b = start(["run", "--", ...touchCmd(bRan)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0", ...wrapMkdir({ breakerGate: g }) }));
    await waitFor("B to reach the breaker", () => existsSync(`${g}.waiting`));
    // meanwhile A removes the stale lock and takes it (a live holder now)
    const a = await hold(repo, ctx, { DB_LOCK_WAIT_SECONDS: "0" });
    const aRec = readFileSync(holderPath(repo), "utf8");
    expect(aRec).toContain(`pid=${a.lockPid}\n`);
    // B now gets the breaker: the record differs from the one it judged, so A's live lock stays
    writeFileSync(g, "");
    const rb = await b.done;
    expect(rb.code, rb.stderr).toBe(75);
    expect(existsSync(bRan)).toBe(false);
    expect(rb.stderr).not.toContain("removed a stale");
    expect(readFileSync(holderPath(repo), "utf8")).toBe(aRec);
    expect(existsSync(breakerPath(repo))).toBe(false);
    expect((await a.release()).code).toBe(0);
  });

  it("review S1: the lock vanishes between a failed mkdir and the check (holder released) -> the waiting job retries and runs", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const h = await hold(repo, ctx);
    const gate = join(ctx.tmp, "vanish-gate");
    const marker = join(ctx.tmp, "b-ran");
    // B's first failing mkdir of the lock path waits until the holder has released, then reports the failure
    const b = start(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "10", ...wrapMkdir({ vanishGate: gate }) }));
    await waitFor("B's mkdir to fail on the held lock", () => existsSync(gate));
    expect((await h.release()).code).toBe(0);
    const r = await b.done;
    expect(existsSync(gate)).toBe(true); // the race window was hit
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(readFileSync(marker, "utf8")).toBe("ran\n");
    expect(r.stderr + r.stdout).not.toContain("could not create the local test lock");
    expect(lockExists(repo)).toBe(false);
  });

  it.runIf(LINUX)("review N1: a signal between mkdir and the record -> exit 143, the record-less lock dir is removed, no 'replaced' line", async () => {
    const repo = makeRepo();
    const ctx = makeCtx();
    const gate = join(ctx.tmp, "mktemp-gate");
    gates.push(`${gate}.go`);
    const marker = join(ctx.tmp, "m");
    const s = start(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, wrapMktemp(gate)));
    await waitFor("the job to be between its mkdir and its record", () => existsSync(gate));
    expect(lockExists(repo)).toBe(true);
    expect(existsSync(holderPath(repo))).toBe(false);
    s.child.kill("SIGTERM");
    writeFileSync(`${gate}.go`, ""); // let mktemp return: bash runs the TERM trap after it
    const r = await s.done;
    expect(r.code).toBe(143);
    expect(lockExists(repo)).toBe(false);
    expect(existsSync(marker)).toBe(false);
    expect(r.stderr).not.toContain("replaced by another job");
    // the next run takes the lock at once (no 60 s stale wait)
    const next = await lockSh(["run", "--", ...touchCmd(marker)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(next.code, next.stderr).toBe(0);
    expect(next.stderr).not.toContain("removed a stale");
    expect(existsSync(marker)).toBe(true);
  });

  it.runIf(LINUX)("AC13/AC40: verify.sh releases the lock on SIGTERM (exit 143) with no orphaned check left running", async () => {
    const ctx = makeCtx();
    const d = posix(ctx.tmp);
    const repo = makeRepo({
      pkg: {
        typecheck: "node noop.js",
        lint: "node noop.js",
        test: `bash -c 'echo $$ > ${d}/pid; touch ${d}/started; while :; do sleep 0.1; done'`,
        build: "node build.js",
      },
    });
    const s = start(VERIFY_ARGS, repo, env(ctx, repo), VERIFY_SH);
    await waitFor("npm run test to start", () => existsSync(join(ctx.tmp, "started")));
    expect(lockExists(repo)).toBe(true);
    s.child.kill("SIGTERM");
    const r = await s.done;
    expect(r.code).toBe(143);
    expect(lockExists(repo)).toBe(false);
    expect(alive(Number(readFileSync(join(ctx.tmp, "pid"), "utf8")))).toBe(false);
  });
});

// =====================================================================================================
// B. verify.sh: lock first, per-run log dir, CI unchanged (AC13-AC15, AC37, AC43)
// =====================================================================================================
describe.concurrent("B. verify.sh and the lock (AC13-AC15, AC37, AC43)", { timeout: TEST_TIMEOUT }, () => {
  it("AC13: free lock -> lock line before the first check, held during the checks with the log dir in the record, released after PASS and FAIL", async () => {
    const ctx = makeCtx();
    const d = posix(ctx.tmp);
    const repo = makeRepo({
      pkg: {
        typecheck: "node noop.js",
        lint: "node noop.js",
        // npm run test copies the holder record while verify.sh runs it
        test: `bash -c 'cp "$(git rev-parse --git-common-dir)/local-test-lock/holder" ${d}/holder-during; [ -n "$DB_LOCK_TOKEN" ] && echo set > ${d}/token-set'`,
        build: "node build.js",
      },
    });
    const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
    expect(r.code, r.stdout).toBe(0);
    const ls = lines(r.stdout);
    expect(ls[0]).toMatch(/^verify\.sh \(base: .+\)$/);
    expect(ls[1]).toMatch(/^ {2}\(local test lock: taken; logs: .+\)$/);
    expect(ls.indexOf("[scope]")).toBeGreaterThan(1);
    const logDir = logDirOf(r.stdout);
    const rec = readFileSync(join(ctx.tmp, "holder-during"), "utf8");
    expect(rec).toContain(`log_dir=${logDir}\n`);
    expect(rec).toContain(`worktree=${bashPath(repo)}\n`);
    expect(readFileSync(join(ctx.tmp, "token-set"), "utf8")).toBe("set\n");
    expect(lastLine(r.stdout)).toMatch(/^verify\.sh: PASS \d+\/\d+ \(\d+ skipped\)$/);
    expect(lockExists(repo)).toBe(false);
    // FAIL path: exit 1, released
    const bad = await verifySh(["--brief", "no-such-brief.md"], repo, env(ctx, repo));
    expect(bad.code).toBe(1);
    expect(lastLine(bad.stdout)).toMatch(/^verify\.sh: FAIL /);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC13/AC43: busy past the wait bound -> no check, no npm or supabase call, last line without host or absolute path, exit 1 (with and without CI)", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true, pkg: "pass" });
    fakeLock(repo, { host: "qa-secret-hostname", worktree: "/home/qa-person/projects/wt-other", started: "2026-12-03T10:00:00Z" });
    for (const ci of [undefined, "true"]) {
      const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0", CI: ci }));
      expect(r.code).toBe(1);
      const ls = lines(r.stdout).filter((l) => l !== "");
      expect(ls.filter((l) => /^\[.*\]$/.test(l))).toEqual([]);
      expect(resultLines(r.stdout)).toEqual([]);
      expect(busyLines(r.stdout)).toHaveLength(1);
      expect(busyLines(r.stdout)[0]).toContain("qa-secret-hostname");
      const last = lastLine(r.stdout);
      expect(last).toBe(`verify.sh: FAIL database busy (held by pid ${LIVE_PID} since 2026-12-03T10:00:00Z, worktree wt-other)`);
      expect(last).not.toContain("qa-secret-hostname");
      expect(last).not.toContain("/");
      // the busy line is right above an empty line and the summary
      const all = lines(r.stdout.replace(/\n+$/, ""));
      expect(all[all.length - 2]).toBe("");
      expect(all[all.length - 3]).toMatch(/^database busy: /);
    }
    expect(ctx.calls()).toEqual([]);
    expect(ctx.npmCalls()).toEqual([]);
    // malformed and no-record variants of the summary
    const mal = makeRepo();
    fakeLock(mal, {}, "pid=abc\n");
    const rm = await verifySh(VERIFY_ARGS, mal, env(ctx, mal, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(lastLine(rm.stdout)).toBe("verify.sh: FAIL database busy (held by an unknown job: malformed holder record)");
    const none = makeRepo();
    fakeEmptyLock(none, -5);
    const rn = await verifySh(VERIFY_ARGS, none, env(ctx, none, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(lastLine(rn.stdout)).toBe("verify.sh: FAIL database busy (held by an unknown job)");
  });

  it("AC14/AC37/AC43: two runs -> each its own new private log dir under TMPDIR; logs and FAIL tails from that dir; no fixed path written", async () => {
    const marker = `qa4g-tail-${rnd()}`;
    const repo = makeRepo({
      supabase: true,
      pkg: { typecheck: "node noop.js", lint: "node noop.js", test: `echo ${marker}; exit 1`, build: "node build.js" },
    });
    const ctxDb = makeCtx();
    const dirs: string[] = [];
    for (let i = 0; i < 2; i++) {
      const r = await verifySh(VERIFY_ARGS, repo, env(ctxDb, repo));
      expect(r.code).toBe(1);
      const dir = logDirOf(r.stdout);
      // under this run's TMPDIR (compared as bash sees both: Git Bash prints /c/... or /tmp forms of TEMP)
      expect(bashPath(dir.slice(0, dir.lastIndexOf("/")))).toBe(bashPath(ctxDb.tmp));
      if (!WIN) expect(dir.startsWith(posix(ctxDb.tmp) + "/verify.")).toBe(true);
      expect(dir.slice(dir.lastIndexOf("/") + 1)).toMatch(/^verify\.[A-Za-z0-9]{10,}$/);
      const nd = nativeOf(dir);
      expect(existsSync(nd)).toBe(true); // never deleted
      if (LINUX) expect(statSync(nd).mode & 0o777).toBe(0o700);
      const files = readdirSync(nd).sort();
      expect(files).toEqual(["verify-build.log", "verify-db.log", "verify-lint.log", "verify-test.log", "verify-typecheck.log"]);
      if (LINUX) for (const f of files) expect(statSync(join(nd, f)).mode & 0o777, f).toBe(0o600);
      expect(lines(r.stdout)).toContain(`  (database log: ${dir}/verify-db.log)`);
      // the FAIL tail is this run's own file
      const failIdx = lines(r.stdout).indexOf("  FAIL  npm run test");
      expect(failIdx).toBeGreaterThan(0);
      expect(lines(r.stdout)[failIdx + 1]).toBe(`        ${marker}`);
      expect(readFileSync(join(nd, "verify-test.log"), "utf8")).toContain(marker);
      // AC43: no PASS/FAIL last line holds the log dir
      expect(lastLine(r.stdout)).not.toContain(dir);
      dirs.push(dir);
    }
    expect(dirs[0]).not.toBe(dirs[1]);
    // nothing at the old fixed paths in TMPDIR; /tmp/verify-<script>.log (if any, from older runs) is not from these runs
    for (const n of ["verify-db.log", "verify-test.log", "verify-build.log"]) expect(existsSync(join(ctxDb.tmp, n)), n).toBe(false);
    if (!WIN)
      for (const n of ["verify-test.log", "verify-db.log"]) {
        const p = join("/tmp", n);
        if (existsSync(p)) expect(readFileSync(p, "latin1")).not.toContain(marker);
      }
  });

  it.runIf(LINUX)("AC37: symlinks at the old fixed log paths are not followed (sentinel unchanged)", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true, pkg: "pass" });
    writeOrigin(repo, bashPath(repo));
    const sentinel = join(tempDir("qa4g-sent-"), "sentinel");
    writeFileSync(sentinel, "SENTINEL\n");
    for (const n of ["verify-db.log", "verify-test.log", "verify-build.log"]) symlinkSync(sentinel, join(ctx.tmp, n));
    // /tmp/verify-test.log too, when this machine has none (CI); never replace a file that exists
    const fixed = "/tmp/verify-test.log";
    let made = false;
    try {
      lstatSync(fixed);
    } catch {
      symlinkSync(sentinel, fixed);
      made = true;
    }
    try {
      const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
      expect(r.code, r.stdout).toBe(0);
      expect(readFileSync(sentinel, "utf8")).toBe("SENTINEL\n");
    } finally {
      if (made) unlinkSync(fixed);
    }
  });

  it("AC37: TMPDIR names a directory that doesn't exist -> no check, last line 'could not create a log dir', exit 1", async () => {
    const ctx = makeCtx();
    const repo = makeRepo({ pkg: "pass" });
    const missing = posix(join(ctx.tmp, "no", "such", "dir"));
    const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { TMPDIR: missing }));
    expect(r.code).toBe(1);
    expect(lastLine(r.stdout)).toBe("verify.sh: FAIL could not create a log dir");
    expect(r.stdout).not.toContain("[scope]");
    expect(resultLines(r.stdout)).toEqual([]);
    expect(ctx.npmCalls()).toEqual([]);
    expect(readdirSync(ctx.tmp)).toEqual([]);
    expect(lockExists(repo)).toBe(false);
  });

  it("review N3: a busy run or a bad DB_LOCK_WAIT_SECONDS leaves no empty log dir in TMPDIR", async () => {
    const ctx = makeCtx();
    const repo = makeRepo({ pkg: "pass" });
    fakeLock(repo);
    const busy = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(busy.code).toBe(1);
    expect(lastLine(busy.stdout)).toMatch(/^verify\.sh: FAIL database busy /);
    expect(readdirSync(ctx.tmp)).toEqual([]);
    const bad = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "abc" }));
    expect(bad.code).toBe(2);
    expect(readdirSync(ctx.tmp)).toEqual([]);
    // control: a run that starts keeps its log dir (Q5)
    rmSync(lockDir(repo), { recursive: true });
    const ok = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
    expect(ok.code, ok.stdout).toBe(0);
    expect(readdirSync(ctx.tmp).filter((n) => n.startsWith("verify."))).toHaveLength(1);
  });

  it("AC15: CI=true and a free lock -> the same check lines and counts as without the lock; required skips still fail", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true, pkg: "pass" });
    // no --brief: the branch names no brief, so the scope check is a required skip; --no-db is a required skip
    const r = await verifySh(["--no-db"], repo, env(ctx, repo, { CI: "true" }));
    expect(r.code).toBe(1);
    const got = resultLines(r.stdout).filter((l) => !/gitleaks/.test(l));
    expect(got).toEqual([
      "  FAIL  scope check (no --brief given) (skipped, but required in CI)",
      "  PASS  migration file names (<14-digit timestamp>_<snake_case>.sql)",
      "  PASS  no deployed migration edited, deleted or renamed",
      "  PASS  no CR (Windows) line endings in migrations",
      "  PASS  no destructive statements in new migrations",
      "  PASS  RLS enabled on every public table (static check)",
      "  PASS  no .env files tracked",
      "  PASS  no service-role key referenced in client components",
      "  PASS  no unsanitized dangerouslySetInnerHTML",
      "  FAIL  database build from scratch (--no-db) (skipped, but required in CI)",
      "  PASS  npm run typecheck",
      "  PASS  npm run lint",
      "  PASS  test script has no --passWithNoTests",
      "  PASS  npm run test",
      "  SKIP  test:e2e (no script)",
      "  PASS  npm run build",
      "  PASS  client bundle has no server secrets",
    ]);
    // the gitleaks line depends on whether gitleaks is installed (CI: yes)
    const gl = resultLines(r.stdout).filter((l) => /gitleaks/.test(l));
    expect(gl).toHaveLength(1);
    expect(["  PASS  gitleaks: no secrets in repo history", "  FAIL  secret scan (gitleaks not installed in CI)"]).toContain(gl[0]);
    // counts: the lock line is not a check
    const all = resultLines(r.stdout);
    const pass = all.filter((l) => l.startsWith("  PASS")).length;
    const fail = all.filter((l) => l.startsWith("  FAIL")).length;
    const skip = all.filter((l) => l.startsWith("  SKIP")).length;
    expect(lastLine(r.stdout)).toMatch(new RegExp(`^verify\\.sh: FAIL ${fail}/${pass + fail} failed: .* \\(${skip} skipped\\)$`));
    expect(lines(r.stdout)[1]).toMatch(/^ {2}\(local test lock: taken; logs: .+\)$/);
    expect(r.stdout).not.toContain("WARN");
    expect(lockExists(repo)).toBe(false);
  });
});

// =====================================================================================================
// C. Where the stack was started (AC16-AC21, AC36, AC39)
// =====================================================================================================
const DB_CALLS = ["db reset lock=yes", "test db lock=yes", "db lint --level error --fail-on error lock=yes"];
const DB_PASS = [
  "  PASS  all migrations apply to an empty database",
  "  PASS  database tests (supabase test db)",
  "  PASS  SQL lint (no errors)",
];
describe.concurrent("C. stack origin (AC16-AC21, AC36, AC39)", { timeout: TEST_TIMEOUT }, () => {
  it("AC16/AC39: stack not running -> verify.sh starts it under the lock and records this worktree", async () => {
    const ctx = makeCtx({ running: false });
    const repo = makeRepo({ supabase: true });
    const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
    expect(r.code, r.stdout).toBe(0);
    expect(ctx.calls()).toEqual(["status lock=yes", "start lock=yes", ...DB_CALLS]);
    expect(readOrigin(repo)).toMatch(new RegExp(`^worktree=${escapeRe(bashPath(repo))}\\nrecorded=\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ\\n$`));
    if (LINUX) expect(statSync(originPath(repo)).mode & 0o777).toBe(0o600);
    for (const l of DB_PASS) expect(lines(r.stdout)).toContain(l);
  });

  it("AC17: running stack with an acceptable origin (this worktree, or the main checkout from a worktree) -> no stop/start, origin line", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    writeOrigin(repo, bashPath(repo));
    const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
    expect(r.code, r.stdout).toBe(0);
    expect(lines(r.stdout)).toContain(`  (local stack started from ${bashPath(repo)})`);
    expect(ctx.calls()).toEqual(["status lock=yes", ...DB_CALLS]);
    // from a linked worktree, the main checkout is acceptable
    const wt = join(dirname(repo), "wt-b");
    git(repo, "worktree", "add", "-q", wt, "-b", "test/qa4g-b");
    const ctx2 = makeCtx({ running: true });
    const r2 = await verifySh(VERIFY_ARGS, wt, env(ctx2, repo));
    expect(r2.code, r2.stdout).toBe(0);
    expect(lines(r2.stdout)).toContain(`  (local stack started from ${bashPath(repo)})`);
    expect(ctx2.calls()).toEqual(["status lock=yes", ...DB_CALLS]);
  });

  it("AC18/AC39: unacceptable origin (other worktree, gone path, missing template, no record) -> stop, start, record, message, db reset", async () => {
    const cases: [string, (repo: string) => string][] = [
      [
        "another worktree",
        (repo) => {
          const wt = join(dirname(repo), "wt-other");
          git(repo, "worktree", "add", "-q", wt, "-b", "test/qa4g-other");
          writeOrigin(repo, bashPath(wt));
          return bashPath(wt);
        },
      ],
      [
        "a path that no longer exists",
        (repo) => {
          const gone = posix(join(dirname(repo), "deleted-worktree"));
          writeOrigin(repo, gone);
          return gone;
        },
      ],
      [
        "a missing content_path template",
        (repo) => {
          rmSync(join(repo, "supabase", "templates", "magic_link.html"));
          writeOrigin(repo, bashPath(repo));
          return bashPath(repo);
        },
      ],
      ["no record", () => "an unknown place"],
    ];
    for (const [label, setup] of cases) {
      const ctx = makeCtx({ running: true });
      const repo = makeRepo({ supabase: true });
      const was = setup(repo);
      const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
      expect(r.code, `${label}: ${r.stdout}`).toBe(0);
      expect(ctx.calls(), label).toEqual(["status lock=yes", "stop lock=yes", "start lock=yes", ...DB_CALLS]);
      expect(lines(r.stdout), label).toContain(`  (restarted the local stack: it was started from ${was})`);
      expect(readOrigin(repo), label).toMatch(new RegExp(`^worktree=${escapeRe(bashPath(repo))}\\n`));
      // the restart message comes before the db reset result
      const ls = lines(r.stdout);
      expect(ls.findIndex((l) => l.startsWith("  (restarted"))).toBeLessThan(ls.indexOf(DB_PASS[0]));
    }
  });

  it("AC18: a failed start -> the existing FAIL 'local database could not start' with the log tail", async () => {
    const ctx = makeCtx({ running: true, startFails: true });
    const repo = makeRepo({ supabase: true });
    const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
    expect(r.code).toBe(1);
    const ls = lines(r.stdout);
    const i = ls.indexOf("  FAIL  local database could not start");
    expect(i, r.stdout).toBeGreaterThan(0);
    expect(ls.slice(i + 1, i + 21).join("\n")).toContain("start-fail-line-30");
    expect(ls).toContain("  SKIP  migrations, database tests and SQL lint (local database not running)");
    expect(ctx.calls()).toEqual(["status lock=yes", "stop lock=yes", "start lock=yes"]);
    expect(r.stdout).not.toContain("(restarted the local stack");
    expect(existsSync(originPath(repo))).toBe(false);
  });

  it("AC19: --no-db with an unacceptable origin -> one uncounted WARN line under [database], nothing stopped or started", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    writeOrigin(repo, "/gone/worktree");
    const r = await verifySh([...VERIFY_ARGS, "--no-db"], repo, env(ctx, repo));
    expect(r.code, r.stdout).toBe(0);
    const warn = "WARN local stack was started from /gone/worktree; restart it with: bash scripts/db-lock.sh restart-stack";
    const ls = lines(r.stdout);
    expect(ls.filter((l) => l.includes("WARN"))).toEqual([warn]);
    expect(ls.indexOf(warn)).toBe(ls.indexOf("  SKIP  database build from scratch (--no-db)") + 1);
    expect(ctx.calls()).toEqual(["status lock=yes"]);
    const all = resultLines(r.stdout);
    const n = (k: string) => all.filter((l) => l.startsWith(`  ${k}`)).length;
    expect(lastLine(r.stdout)).toBe(`verify.sh: PASS ${n("PASS")}/${n("PASS") + n("FAIL")} (${n("SKIP")} skipped)`);
    // no record -> "an unknown place"
    const ctx2 = makeCtx({ running: true });
    const repo2 = makeRepo({ supabase: true });
    const r2 = await verifySh([...VERIFY_ARGS, "--no-db"], repo2, env(ctx2, repo2));
    expect(lines(r2.stdout)).toContain(
      "WARN local stack was started from an unknown place; restart it with: bash scripts/db-lock.sh restart-stack",
    );
  });

  it("AC19: run with an unacceptable origin -> WARN on stderr before <cmd>, nothing stopped or started; nested run prints nothing", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    writeOrigin(repo, "/gone/worktree");
    const out = join(ctx.tmp, "nested.err");
    const r = await lockSh(
      ["run", "--", "bash", "-c", 'echo cmd-ran >&2; bash "$S" run -- true 2> "$1"', "_", posix(out)],
      repo,
      env(ctx, repo, { S: LOCK_SH }),
    );
    expect(r.code, r.stderr).toBe(0);
    const warn = "WARN local stack was started from /gone/worktree; restart it with: bash scripts/db-lock.sh restart-stack";
    expect(lines(r.stderr).filter((l) => l.startsWith("WARN"))).toEqual([warn]);
    expect(lines(r.stderr).indexOf(warn)).toBeLessThan(lines(r.stderr).indexOf("cmd-ran"));
    expect(r.stdout).toBe("");
    expect(readFileSync(out, "utf8")).toBe("");
    expect(ctx.calls()).toEqual(["status lock=yes"]);
  });

  it("AC19: no WARN when the origin is acceptable, when the stack is not running, or in CI with no record", async () => {
    const ok = makeRepo({ supabase: true });
    writeOrigin(ok, bashPath(ok));
    const c1 = makeCtx({ running: true });
    const r1 = await lockSh(["run", "--", "true"], ok, env(c1, ok));
    expect(r1.stderr).toBe("");
    expect(c1.calls()).toEqual([]); // the origin is acceptable: no status call at all
    const down = makeRepo({ supabase: true });
    const c2 = makeCtx({ running: false });
    const r2 = await lockSh(["run", "--", "true"], down, env(c2, down));
    expect(r2.stderr).toBe("");
    const ci = makeRepo({ supabase: true });
    const c3 = makeCtx({ running: true });
    const r3 = await verifySh([...VERIFY_ARGS, "--no-db"], ci, env(c3, ci, { CI: "true" }));
    expect(r3.stdout).not.toContain("WARN");
  });

  it("AC20/AC39: restart-stack -> under the lock: stop then start from this worktree, origin recorded, released, exit 0", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    writeOrigin(repo, "/gone/worktree");
    const r = await lockSh(["restart-stack"], repo, env(ctx, repo));
    expect(r.code, r.stdout + r.stderr).toBe(0);
    expect(lines(r.stdout)).toContain(`restarted the local stack from ${bashPath(repo)}`);
    expect(ctx.calls()).toEqual(["stop lock=yes", "start lock=yes"]);
    expect(readOrigin(repo)).toMatch(new RegExp(`^worktree=${escapeRe(bashPath(repo))}\\n`));
    expect(lockExists(repo)).toBe(false);
  });

  it("AC20: restart-stack with a failed start -> exit 1 with the last 20 lines of the CLI output", async () => {
    const ctx = makeCtx({ running: true, startFails: true });
    const repo = makeRepo({ supabase: true });
    const r = await lockSh(["restart-stack"], repo, env(ctx, repo));
    expect(r.code).toBe(1);
    const ls = lines(r.stdout);
    const i = ls.findIndex((l) => l.startsWith("restart-stack: the local stack could not start; last 20 lines of the CLI output ("));
    expect(i, r.stdout).toBeGreaterThanOrEqual(0);
    const tail = ls.slice(i + 1).filter((l) => l !== "");
    expect(tail).toHaveLength(20);
    expect(tail[0]).toBe("start-fail-line-11");
    expect(tail[19]).toBe("start-fail-line-30");
    expect(existsSync(originPath(repo))).toBe(false);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC20: restart-stack on a busy lock -> exit 75 without calling supabase; nested in a holder -> runs and keeps the lock", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    fakeLock(repo);
    const r = await lockSh(["restart-stack"], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r.code).toBe(75);
    expect(busyLines(r.stdout)).toHaveLength(1);
    expect(ctx.calls()).toEqual([]);
    rmSync(lockDir(repo), { recursive: true });
    // nested (AC11)
    const out = join(ctx.tmp, "after");
    const n = await lockSh(
      ["run", "--", "bash", "-c", 'bash "$S" restart-stack; echo "rc=$? lock=$([ -d "$L" ] && echo yes)" > "$1"', "_", posix(out)],
      repo,
      env(ctx, repo, { S: LOCK_SH, L: posix(lockDir(repo)), DB_LOCK_WAIT_SECONDS: "0" }),
    );
    expect(n.code, n.stderr).toBe(0);
    expect(readFileSync(out, "utf8")).toBe("rc=0 lock=yes\n");
    expect(ctx.calls().filter((c) => c.startsWith("stop") || c.startsWith("start"))).toEqual(["stop lock=yes", "start lock=yes"]);
  });

  it("AC21: CI=true, stack running, no origin record -> no restart, CI line; a record naming another path still restarts", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { CI: "true" }));
    expect(lines(r.stdout)).toContain("  (local stack started by the CI workflow in this checkout)");
    expect(ctx.calls()).toEqual(["status lock=yes", ...DB_CALLS]);
    const ctx2 = makeCtx({ running: true });
    const repo2 = makeRepo({ supabase: true });
    writeOrigin(repo2, "/elsewhere/checkout");
    const r2 = await verifySh(VERIFY_ARGS, repo2, env(ctx2, repo2, { CI: "true" }));
    expect(lines(r2.stdout)).toContain("  (restarted the local stack: it was started from /elsewhere/checkout)");
    expect(ctx2.calls()).toEqual(["status lock=yes", "stop lock=yes", "start lock=yes", ...DB_CALLS]);
  });

  it("AC36: stack keys from `status -o env` and `start` never reach output, the lock dir or the origin record", async () => {
    const runs: { out: string; files: string[]; repo: string }[] = [];
    // verify.sh, acceptable origin (with the bundle scan reading status -o env after the build)
    {
      const ctx = makeCtx({ running: true });
      const repo = makeRepo({ supabase: true, pkg: "pass" });
      writeOrigin(repo, bashPath(repo));
      const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
      expect(r.code, r.stdout).toBe(0);
      expect(ctx.calls().filter((c) => c.startsWith("status -o env"))).toHaveLength(1); // only the bundle scan
      runs.push({ out: r.stdout + r.stderr, files: walk(ctx.tmp), repo });
    }
    // verify.sh, AC18 restart (no package.json: no bundle scan, so no `status -o env` call at all)
    {
      const ctx = makeCtx({ running: true });
      const repo = makeRepo({ supabase: true });
      const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
      expect(r.code, r.stdout).toBe(0);
      expect(ctx.calls().some((c) => c.startsWith("status -o env"))).toBe(false);
      const dbLog = join(nativeOf(logDirOf(r.stdout)), "verify-db.log");
      expect(readFileSync(dbLog, "utf8")).toContain("SENTINEL_START"); // only in the run's own log
      runs.push({ out: r.stdout + r.stderr, files: walk(ctx.tmp), repo });
    }
    // restart-stack and run
    {
      const ctx = makeCtx({ running: true });
      const repo = makeRepo({ supabase: true });
      const r = await lockSh(["restart-stack"], repo, env(ctx, repo));
      expect(r.code).toBe(0);
      writeOrigin(repo, "/gone"); // make run's origin check call `status`
      const r2 = await lockSh(["run", "--", "true"], repo, env(ctx, repo));
      expect(r2.code).toBe(0);
      expect(ctx.calls().some((c) => c.startsWith("status -o env"))).toBe(false);
      runs.push({ out: r.stdout + r.stderr + r2.stdout + r2.stderr, files: walk(ctx.tmp), repo });
    }
    for (const run of runs) {
      expect(run.out).not.toContain("SENTINEL_SR");
      expect(run.out).not.toContain("SENTINEL_JWT");
      expect(run.out).not.toContain("SENTINEL_START");
      for (const f of [...run.files, ...lockFiles(run.repo)]) {
        const t = readFileSync(f, "latin1");
        expect(t.includes("SENTINEL_SR"), f).toBe(false);
        expect(t.includes("SENTINEL_JWT"), f).toBe(false);
      }
      for (const f of lockFiles(run.repo)) expect(readFileSync(f, "latin1").includes("SENTINEL_START"), f).toBe(false);
    }
  });
});

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// =====================================================================================================
// D. Runner guards (AC22, AC23, AC31, AC34)
// =====================================================================================================
const VITEST_CLI = join(ROOT, "node_modules", "vitest", "vitest.mjs");
const PW_CLI = join(ROOT, "node_modules", "@playwright", "test", "cli.js");
const VITEST_MSG = "local test lock not held: run it as  bash scripts/db-lock.sh run -- npx vitest run <files>";
const PW_MSG = "local test lock not held: run it as  bash scripts/db-lock.sh run -- npx playwright test <files>";
const PW_ENV_MSG = "Playwright: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, MAILPIT_URL not set";
// The template (an exported tree holds TEMPLATE_VERSION; task 4i, slice 4ib-3) ships a playwright.config.ts with the
// same lock guard but no env-var check: past the guard, `playwright test --list` lists a trivial spec instead of
// stopping at the pilot's env-var check. Both mark "past the guard"; the guard asserts are the same in both.
const IN_TEMPLATE = existsSync(join(ROOT, "TEMPLATE_VERSION"));
const PW_SPEC = "qa-guard.spec.ts";
const PW_PAST = IN_TEMPLATE ? PW_SPEC : PW_ENV_MSG;
/** Puts this repo's two runner configs (the files under test), node_modules and a trivial test into `repo`. */
function guardRepo(repo: string) {
  copyFileSync(join(ROOT, "vitest.config.ts"), join(repo, "vitest.config.ts"));
  copyFileSync(join(ROOT, "playwright.config.ts"), join(repo, "playwright.config.ts"));
  symlinkSync(join(ROOT, "node_modules"), join(repo, "node_modules"), WIN ? "junction" : "dir");
  writeFiles(repo, { "tests/qa.test.ts": 'import { it, expect } from "vitest";\nit("runs", () => expect(1).toBe(1));\n' });
  if (IN_TEMPLATE)
    writeFiles(repo, { [`tests/e2e/${PW_SPEC}`]: 'import { test } from "@playwright/test";\ntest("lists", () => {});\n' });
}
const NODE = process.execPath;
const vitestArgs = ["run", "tests/qa.test.ts"];
const pwArgs = ["test", "--list"];

describe.concurrent("D. runner guards (AC22, AC23, AC31)", { timeout: TEST_TIMEOUT }, () => {
  it("AC23/AC22: in this repository, without DB_LOCK_TOKEN, both runners refuse before anything else", async () => {
    const ctx = makeCtx();
    const e = env(ctx, null);
    // Task 4ia (AC-A5): a framework test file, not the pilot's cookie-options.test.ts (the guard refuses before any file).
    const v = spawnSync(NODE, [VITEST_CLI, "run", "tests/integration/auth-config.test.ts"], { cwd: ROOT, env: e, encoding: "utf8" });
    expect(v.status).not.toBe(0);
    expect(v.stdout + v.stderr).toContain(VITEST_MSG);
    const p = spawnSync(NODE, [PW_CLI, ...pwArgs], { cwd: ROOT, env: e, encoding: "utf8" });
    expect(p.status).not.toBe(0);
    expect(p.stdout + p.stderr).toContain(PW_MSG);
    // checked before the existing env-var check: the env-var message is not reached
    expect(p.stdout + p.stderr).not.toContain("not set. Start the local stack");
    expect(p.stdout + p.stderr).not.toContain(PW_PAST);
  });

  it("AC22/AC23: unset or non-matching token -> refused; with the lock held via `run`, both load as today", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    guardRepo(repo);
    const { token } = fakeLock(repo);
    for (const bad of [undefined, "", sha256(token), rnd(32), `${token} `]) {
      const e = env(ctx, repo, { DB_LOCK_TOKEN: bad });
      const v = spawnSync(NODE, [VITEST_CLI, ...vitestArgs], { cwd: repo, env: e, encoding: "utf8" });
      expect(v.status, String(bad)).not.toBe(0);
      expect(v.stdout + v.stderr).toContain(VITEST_MSG);
      const p = spawnSync(NODE, [PW_CLI, ...pwArgs], { cwd: repo, env: e, encoding: "utf8" });
      expect(p.status).not.toBe(0);
      expect(p.stdout + p.stderr).toContain(PW_MSG);
      expect(p.stdout + p.stderr).not.toContain(PW_PAST);
    }
    // negative control: the matching token passes both guards
    const e = env(ctx, repo, { DB_LOCK_TOKEN: token });
    const v = spawnSync(NODE, [VITEST_CLI, ...vitestArgs], { cwd: repo, env: e, encoding: "utf8" });
    expect(v.status, v.stdout + v.stderr).toBe(0);
    const p = spawnSync(NODE, [PW_CLI, ...pwArgs], { cwd: repo, env: e, encoding: "utf8" });
    expect(p.stdout + p.stderr).toContain(PW_PAST); // past the guard: the pilot's env-var check, or the template's spec list
    if (IN_TEMPLATE) {
      expect(p.status, p.stdout + p.stderr).toBe(0); // Playwright got as far as listing the tests
      expect(p.stdout).toMatch(/Total: 1 test in 1 file/);
    }
    expect(p.stdout + p.stderr).not.toContain(PW_MSG);
    rmSync(lockDir(repo), { recursive: true });
    // the real way: db-lock.sh run -- <runner>
    const rv = await lockSh(["run", "--", NODE, posix(VITEST_CLI), ...vitestArgs], repo, env(ctx, repo));
    expect(rv.code, rv.stdout + rv.stderr).toBe(0);
    const rp = await lockSh(["run", "--", NODE, posix(PW_CLI), ...pwArgs], repo, env(ctx, repo));
    expect(rp.stdout + rp.stderr).toContain(PW_PAST);
    expect(rp.stdout + rp.stderr).not.toContain(PW_MSG);
    // from a linked worktree (gitdir: file + commondir), the main checkout's lock counts
    const wt = join(dirname(repo), "wt-g");
    git(repo, "worktree", "add", "-q", wt, "-b", "test/qa4g-g");
    guardRepo(wt);
    const rw = await lockSh(["run", "--", NODE, posix(VITEST_CLI), ...vitestArgs], wt, env(ctx, repo));
    expect(rw.code, rw.stdout + rw.stderr).toBe(0);
  });

  it("AC22/AC23/AC32: a malformed record or a symlinked lock dir never counts as held, even with the matching hash", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    guardRepo(repo);
    const token = rnd(32);
    const good = REC_KEYS.map((k) => `${k}=${k === "token_sha256" ? sha256(token) : k === "pid" ? process.pid : k === "started" ? isoNow() : "x"}`);
    for (const text of [
      [...good, "pid=1"].join("\n") + "\n", // duplicate field
      good.filter((l) => !l.startsWith("host=")).join("\n") + "\n", // missing field
      good.map((l) => (l.startsWith("pid=") ? "pid=0" : l)).join("\n") + "\n", // bad pid
      [...good, "extra=1"].join("\n") + "\n", // unknown key
    ]) {
      fakeLock(repo, {}, text);
      const v = spawnSync(NODE, [VITEST_CLI, ...vitestArgs], { cwd: repo, env: env(ctx, repo, { DB_LOCK_TOKEN: token }), encoding: "utf8" });
      expect(v.stdout + v.stderr, text).toContain(VITEST_MSG);
      rmSync(lockDir(repo), { recursive: true });
    }
    // control: the well-formed version of the same record passes
    fakeLock(repo, {}, good.join("\n") + "\n");
    const ok = spawnSync(NODE, [VITEST_CLI, ...vitestArgs], { cwd: repo, env: env(ctx, repo, { DB_LOCK_TOKEN: token }), encoding: "utf8" });
    expect(ok.status, ok.stdout + ok.stderr).toBe(0);
    rmSync(lockDir(repo), { recursive: true });
    if (!WIN) {
      const elsewhere = join(tempDir("qa4g-sl-"), "lock");
      mkdirSync(elsewhere);
      writeFileSync(join(elsewhere, "holder"), good.join("\n") + "\n");
      symlinkSync(elsewhere, lockDir(repo));
      const v = spawnSync(NODE, [VITEST_CLI, ...vitestArgs], { cwd: repo, env: env(ctx, repo, { DB_LOCK_TOKEN: token }), encoding: "utf8" });
      expect(v.stdout + v.stderr).toContain(VITEST_MSG);
      const p = spawnSync(NODE, [PW_CLI, ...pwArgs], { cwd: repo, env: env(ctx, repo, { DB_LOCK_TOKEN: token }), encoding: "utf8" });
      expect(p.stdout + p.stderr).toContain(PW_MSG);
      unlinkSync(lockDir(repo));
    }
  });

  it("AC31: GIT_DIR / GIT_COMMON_DIR pointing elsewhere don't move the lock (script, status, restart-stack, verify.sh, guards)", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    guardRepo(repo);
    const other = makeRepo();
    const empty = tempDir("qa4g-empty-");
    const { token: otherToken } = fakeLock(other); // a lock in the other repo, held with a token we know
    const { text } = fakeLock(repo);
    const lockPath = `${bashPath(commonDir(repo))}/local-test-lock`;
    for (const [name, value] of [
      ["GIT_DIR", posix(commonDir(other))],
      ["GIT_COMMON_DIR", posix(commonDir(other))],
      ["GIT_DIR", posix(empty)],
      ["GIT_COMMON_DIR", posix(empty)],
    ]) {
      const label = `${name}=${value}`;
      const e = env(ctx, repo, { [name]: value, DB_LOCK_WAIT_SECONDS: "0" });
      const m = join(ctx.tmp, "m");
      const r = await lockSh(["run", "--", ...touchCmd(m)], repo, e);
      expect(r.code, label).toBe(75);
      expect(existsSync(m), label).toBe(false);
      const st = await lockSh(["status"], repo, e);
      expect(lines(st.stdout)[0], label).toMatch(new RegExp(`^local test lock: held by pid ${LIVE_PID} `));
      expect(lines(st.stdout), label).toContain(`  lock path: ${lockPath}`);
      const rs = await lockSh(["restart-stack"], repo, e);
      expect(rs.code, label).toBe(75);
      const v = await verifySh(VERIFY_ARGS, repo, e);
      expect(v.code, label).toBe(1);
      expect(lastLine(v.stdout), label).toMatch(/^verify\.sh: FAIL database busy /);
      // the guard: the other repo's token doesn't count here
      const g = spawnSync(NODE, [VITEST_CLI, ...vitestArgs], {
        cwd: repo,
        env: env(ctx, repo, { [name]: value, DB_LOCK_TOKEN: otherToken }),
        encoding: "utf8",
      });
      expect(g.stdout + g.stderr, label).toContain(VITEST_MSG);
    }
    expect(ctx.calls()).toEqual([]);
    expect(readFileSync(holderPath(repo), "utf8")).toBe(text);
    // status prints the physical path, also from a symlinked checkout path
    if (!WIN) {
      const link = join(tempDir("qa4g-link-"), "via-link");
      symlinkSync(repo, link);
      const st = await lockSh(["status"], link, env(ctx, repo));
      expect(lines(st.stdout)).toContain(`  lock path: ${lockPath}`);
    }
  });
});

// =====================================================================================================
// G. Security: token, malformed records, injection, masking, symlinks (AC30, AC32, AC34, AC35, AC38)
// =====================================================================================================
describe.concurrent("G. security (AC30, AC32, AC34, AC35, AC38)", { timeout: TEST_TIMEOUT }, () => {
  it("AC30: the token is never stored or printed (status, busy line, verify.sh); two runs get different tokens", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    const h = await hold(repo, ctx);
    const rec = readFileSync(holderPath(repo), "utf8");
    const hash = /^token_sha256=([0-9a-f]{64})$/m.exec(rec)![1];
    expect(h.token).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256(h.token)).toBe(hash);
    const st = await lockSh(["status"], repo, env(ctx, repo));
    const busy = await lockSh(["run", "--", "true"], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    const v = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    for (const out of [st.stdout + st.stderr, busy.stdout + busy.stderr, v.stdout + v.stderr]) {
      expect(out).not.toContain(h.token);
      expect(out).not.toContain(hash);
    }
    for (const f of lockFiles(repo)) expect(readFileSync(f, "latin1"), f).not.toContain(h.token);
    await h.release();
    const h2 = await hold(repo, ctx);
    expect(h2.token).toMatch(/^[0-9a-f]{64}$/);
    expect(h2.token).not.toBe(h.token);
    await h2.release();
  });

  it("AC32: malformed records are held, never removed, and status says so", async () => {
    const ctx = makeCtx();
    const base = (over: Partial<Rec>) => {
      const rec: Rec = {
        token_sha256: sha256(rnd(32)),
        pid: String(deadPid()),
        host: HOST,
        os: OS,
        kernel: KERNEL,
        worktree: "/x",
        started: isoNow(-500),
        command: "c",
        log_dir: "",
        ...over,
      };
      return REC_KEYS.map((k) => `${k}=${rec[k]}`);
    };
    const texts = [
      base({ pid: "abc" }).join("\n") + "\n",
      base({ pid: "0" }).join("\n") + "\n",
      base({ pid: "01" }).join("\n") + "\n",
      base({ pid: "12345678901" }).join("\n") + "\n",
      base({ pid: "-5" }).join("\n") + "\n",
      base({}).filter((l) => !l.startsWith("kernel=")).join("\n") + "\n",
      [...base({}), `pid=${deadPid()}`].join("\n") + "\n",
      [...base({}), "junk line"].join("\n") + "\n",
      base({ token_sha256: "abc" }).join("\n") + "\n",
      base({ started: "yesterday" }).join("\n") + "\n",
    ];
    for (const text of texts) {
      const repo = makeRepo();
      fakeLock(repo, {}, text);
      const old = Date.now() / 1000 - 3600;
      utimesSync(lockDir(repo), old, old);
      const m = join(ctx.tmp, `m-${rnd()}`);
      const r = await lockSh(["run", "--", ...touchCmd(m)], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
      expect(r.code, text).toBe(75);
      expect(existsSync(m)).toBe(false);
      expect(busyLines(r.stderr), text).toEqual([
        `database busy: the local test lock is held (malformed holder record; remove ${bashPath(commonDir(repo))}/local-test-lock by hand if no job is running)`,
      ]);
      expect(readFileSync(holderPath(repo), "utf8")).toBe(text);
      const st = await lockSh(["status"], repo, env(ctx, repo));
      expect(lines(st.stdout).slice(0, 2), text).toEqual([
        "local test lock: held",
        `  malformed holder record; remove ${bashPath(commonDir(repo))}/local-test-lock by hand if no job is running`,
      ]);
    }
    // control: the same record, well-formed, is stale and removed
    const repo = makeRepo();
    fakeLock(repo, {}, base({}).join("\n") + "\n");
    const r = await lockSh(["run", "--", "true"], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r.code, r.stderr).toBe(0);
  });

  it.runIf(LINUX)("AC32: the record can't be written (file size limit 0) -> <cmd> never runs, the lock is released, exit 1", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    const m = join(ctx.tmp, "m");
    const r = spawnSync(
      BASH,
      ["-c", 'ulimit -f 0; trap "" XFSZ; exec bash "$0" run -- bash -c \'echo ran > "$1"\' _ "$1"', LOCK_SH, posix(m)],
      { cwd: repo, env: env(ctx, repo), encoding: "utf8" },
    );
    expect(r.status).toBe(1);
    expect(lines(r.stderr)).toContain(
      `could not write the local test lock record in ${bashPath(commonDir(repo))}/local-test-lock; nothing was run`,
    );
    expect(existsSync(m)).toBe(false);
    expect(lockExists(repo)).toBe(false);
  });

  it("AC32/AC35: the record is one key=value line per field, in order, mode 0600 (Linux), written via a temp file", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    const h = await hold(repo, ctx);
    const rec = readFileSync(holderPath(repo), "utf8");
    expect(rec.split("\n").slice(0, -1).map((l) => l.slice(0, l.indexOf("=")))).toEqual(REC_KEYS);
    expect(rec).toMatch(new RegExp(`^token_sha256=[0-9a-f]{64}\\npid=${h.lockPid}\\nhost=${escapeRe(HOST)}\\nos=${escapeRe(OS)}\\nkernel=${escapeRe(KERNEL)}\\nworktree=${escapeRe(bashPath(repo))}\\nstarted=\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ\\ncommand=bash -c .*\\nlog_dir=\\n$`));
    if (LINUX) {
      expect(statSync(holderPath(repo)).mode & 0o777).toBe(0o600);
      expect(statSync(lockDir(repo)).mode & 0o777).toBe(0o700);
    }
    expect(readdirSync(lockDir(repo))).toEqual(["holder"]); // no temp file left behind
    await h.release();
    const src = readFileSync(join(ROOT, "scripts", "db-lock.sh"), "utf8");
    expect(src).toMatch(/mktemp "\$LOCK\/holder\.tmp\.XXXXXXXXXX"/);
    expect(src).toMatch(/mv -f -- "\$tmp" "\$HOLDER"/);
  });

  it("AC34: injection in command words and the worktree path -> one line per field, control chars as ?, real holder kept, no marker, no raw ESC/CR", async () => {
    const ctx = makeCtx();
    const mk = tempDir("qa4g-mk-");
    const m1 = posix(join(mk, "m1"));
    const m1b = posix(join(mk, "m1b"));
    const repo = makeRepo({ name: "wt 'q$(touch qa4g-m2)" });
    guardRepo(repo);
    const d = tempDir("qa4g-inj-");
    const started = join(d, "started");
    const gate = join(d, "gate");
    gates.push(gate);
    // The control-character words are built inside bash ($'...'): node -> Git's bash.exe argv conversion (MSYS)
    // drops or mangles newlines and CRs, so passing them as argv from node would not test the script on Windows.
    // The wrapper execs db-lock.sh (same PID). The words come first in the recorded command, well inside its
    // 300-character cut, whatever the temp path length; the two paths come last.
    const wrapper = join(d, "wrapper.sh");
    writeFileSync(
      wrapper,
      `exec bash "$1" run -- bash -c "$2" _ $'x\\npid=1\\nhost=qa-forged-host' $'a\\rb' $'\\e]0;x\\a' "$3" "$4" "$5" "$6"\n`,
    );
    const inner = `echo "$PPID" > "$6.tmp"; mv "$6.tmp" "$6"; ${gateLoop(7)}`;
    const holder = start(
      [LOCK_SH, inner, `$(touch ${m1})`, `\`touch ${m1b}\``, posix(started), posix(gate)],
      repo,
      env(ctx, repo),
      posix(wrapper),
    );
    await waitFor("holder start", () => existsSync(started));
    const holderPid = readFileSync(started, "utf8").trim(); // db-lock.sh's `$$`, as recorded
    const rec = readFileSync(holderPath(repo), "utf8");
    const recLines = rec.split("\n").slice(0, -1);
    expect(recLines.map((l) => l.slice(0, l.indexOf("=")))).toEqual(REC_KEYS);
    expect(rec).toContain(`pid=${holderPid}\n`);
    if (!WIN) expect(holderPid).toBe(String(holder.pid));
    expect(rec).toContain(`host=${HOST}\n`);
    expect(rec).not.toContain(ESC);
    expect(rec).not.toContain(CR);
    // the forged lines are inside the one command line, control characters as "?"
    const cmd = /^command=(.*)$/m.exec(rec)![1];
    const words = ` _ x?pid=*** a?b ?]0;x? $(touch ${m1}) `;
    expect(cmd.startsWith("bash -c ")).toBe(true);
    expect(cmd).toContain(" _ x?pid=*** a?b ?]0;x? ");
    expect(cmd.indexOf(" _ x?pid=***")).toBeLessThan(200); // checked text well inside the 300-character cut
    if (cmd.length < 300) expect(cmd).toContain(words);
    expect(rec).toContain(`worktree=${bashPath(repo)}\n`);
    // a second job sees the real holder
    const busy = await lockSh(["run", "--", "true"], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(busy.code).toBe(75);
    const bm = BUSY_RE.exec(busyLines(busy.stderr)[0]);
    expect(bm, busy.stderr).not.toBeNull();
    expect(bm![1]).toBe(holderPid);
    expect(bm![2]).toBe(HOST);
    const st = await lockSh(["status"], repo, env(ctx, repo));
    const v = await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    const g = spawnSync(NODE, [VITEST_CLI, ...vitestArgs], { cwd: repo, env: env(ctx, repo, { DB_LOCK_TOKEN: rnd(32) }), encoding: "utf8" });
    const p = spawnSync(NODE, [PW_CLI, ...pwArgs], { cwd: repo, env: env(ctx, repo, { DB_LOCK_TOKEN: rnd(32) }), encoding: "utf8" });
    expect(g.stdout + g.stderr).toContain(VITEST_MSG);
    expect(p.stdout + p.stderr).toContain(PW_MSG);
    for (const out of [busy.stderr, busy.stdout, st.stdout, v.stdout, v.stderr]) {
      expect(out).not.toContain(ESC);
      expect(out).not.toContain(CR);
    }
    // stale removal uses the real PID: kill the holder script (no cleanup), its PID is dead -> stale
    if (!WIN) {
      holder.child.kill("SIGKILL");
      writeFileSync(gate, ""); // <cmd> (orphaned, holding the output pipes) ends too
      await holder.done;
      const r = await lockSh(["run", "--", "true"], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
      expect(r.code, r.stderr).toBe(0);
      expect(r.stderr).toContain(`removed a stale local test lock (pid ${holderPid} on ${HOST}, `);
    } else {
      writeFileSync(gate, "");
      await holder.done;
    }
    for (const f of [m1, m1b]) expect(existsSync(f), f).toBe(false);
    for (const dir of [repo, dirname(repo), ROOT, ctx.tmp]) expect(existsSync(join(dir, "qa4g-m2")), dir).toBe(false);
  });

  it("AC34: a record with pid=a[$(touch <marker>)] is malformed and runs nothing", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    const m4 = posix(join(tempDir("qa4g-m4-"), "m4"));
    fakeLock(repo, { pid: `a[$(touch ${m4})]`, host: `h$(touch ${m4})`, worktree: `/w\`touch ${m4}\`` });
    const r = await lockSh(["run", "--", "true"], repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r.code).toBe(75);
    await lockSh(["status"], repo, env(ctx, repo));
    await verifySh(VERIFY_ARGS, repo, env(ctx, repo, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(existsSync(m4)).toBe(false);
    // a well-formed record with such text in other fields: shown as text, never run
    const repo2 = makeRepo();
    fakeLock(repo2, { host: `h$(touch ${m4})`, worktree: `/w\`touch ${m4}\``, command: `$(touch ${m4})` });
    const r2 = await lockSh(["run", "--", "true"], repo2, env(ctx, repo2, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(r2.code).toBe(75);
    expect(r2.stderr).toContain(`$(touch ${m4})`);
    await lockSh(["status"], repo2, env(ctx, repo2));
    await verifySh(VERIFY_ARGS, repo2, env(ctx, repo2, { DB_LOCK_WAIT_SECONDS: "0" }));
    expect(existsSync(m4)).toBe(false);
  });

  it("AC35/row 13: secrets on the command line are masked in the record and status; none appears anywhere", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    const out = tempDir("qa4g-mask-");
    // `tool` copies the record and status while the lock is held
    writeExecutable(
      join(ctx.bin, "tool"),
      `#!/usr/bin/env bash\ncp "${posix(holderPath(repo))}" "${posix(out)}/rec"\nbash "${LOCK_SH}" status > "${posix(out)}/status"\n`,
    );
    const dbUrl = ["postgres:", "", "u:pw9@h", "db"].join("/");
    const r = await lockSh(
      ["run", "--", "env", "SECRET_X=abc123", "tool", "--password", "p4ss", "--token=t0k3n", "--db-url", dbUrl, "Authorization: Bearer b3arer", "true"],
      repo,
      env(ctx, repo),
    );
    expect(r.code, r.stderr).toBe(0);
    const expected = "env SECRET_X=*** tool --password *** --token=*** --db-url postgres://***@h/db *** true";
    expect(readFileSync(join(out, "rec"), "utf8")).toContain(`command=${expected}\n`);
    const st = readFileSync(join(out, "status"), "utf8");
    expect(lines(st)).toContain(`  command:   ${expected}`);
    const secrets = ["abc123", "p4ss", "t0k3n", "pw9", "b3arer"];
    for (const s of secrets) {
      expect(st, s).not.toContain(s);
      expect(r.stdout + r.stderr, s).not.toContain(s);
      expect(readFileSync(join(out, "rec"), "utf8"), s).not.toContain(s);
      for (const f of lockFiles(repo)) expect(readFileSync(f, "latin1"), s).not.toContain(s);
    }
    // more flag names, any case; cut at 300 characters
    const r2 = await lockSh(
      ["run", "--", "tool", "--API-KEY", "k1x", "-Secret", "s1x", "--Credential", "c1x", "--auth-header", "a1x", "--name", "visible", ..."w".repeat(400).match(/.{1,40}/g)!],
      repo,
      env(ctx, repo),
    );
    expect(r2.code).toBe(0);
    const cmd = /^command=(.*)$/m.exec(readFileSync(join(out, "rec"), "utf8"))![1];
    expect(cmd.startsWith("tool --API-KEY *** -Secret *** --Credential *** --auth-header *** --name visible ")).toBe(true);
    expect(cmd.length).toBe(300);
  });

  it.runIf(LINUX)("AC38: a symlink at the lock or breaker path -> not read, written or deleted; exit 1 with the message (run, status, restart-stack, verify.sh)", async () => {
    for (const which of ["lock", "breaker"] as const) {
      const ctx = makeCtx({ running: true });
      const repo = makeRepo({ supabase: true });
      const target = join(tempDir("qa4g-sym-"), "target");
      mkdirSync(target);
      const token = rnd(32);
      const rec = REC_KEYS.map((k) => `${k}=${k === "token_sha256" ? sha256(token) : k === "pid" ? process.pid : k === "started" ? isoNow() : "SENTINEL"}`).join("\n") + "\n";
      writeFileSync(join(target, "holder"), rec);
      const path = which === "lock" ? lockDir(repo) : breakerPath(repo);
      symlinkSync(target, path);
      const msg = `the local test lock path is a symlink: ${bashPath(commonDir(repo))}/${which === "lock" ? "local-test-lock" : "local-test-lock.breaker"}; remove it by hand`;
      const m = join(ctx.tmp, "m");
      const r = await lockSh(["run", "--", ...touchCmd(m)], repo, env(ctx, repo, { DB_LOCK_TOKEN: token }));
      expect(r.code, which).toBe(1);
      expect(lines(r.stderr)).toContain(msg);
      expect(existsSync(m)).toBe(false);
      const st = await lockSh(["status"], repo, env(ctx, repo));
      expect(st.code).toBe(1);
      expect(lines(st.stdout)).toContain(msg);
      expect(st.stdout).not.toContain("SENTINEL");
      const rs = await lockSh(["restart-stack"], repo, env(ctx, repo));
      expect(rs.code).toBe(1);
      expect(lines(rs.stdout)).toContain(msg);
      const v = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
      expect(v.code).toBe(1);
      expect(lines(v.stdout)).toContain(msg);
      expect(lastLine(v.stdout)).toBe("verify.sh: FAIL the local test lock path is a symlink");
      expect(v.stdout).not.toContain("[scope]");
      expect(ctx.calls()).toEqual([]);
      expect(lstatSync(path).isSymbolicLink()).toBe(true);
      expect(readdirSync(target)).toEqual(["holder"]);
      expect(readFileSync(join(target, "holder"), "utf8")).toBe(rec);
    }
  });

  it.runIf(LINUX)("AC38: a symlink at the origin record path is replaced (temp file + mv); the sentinel is unchanged and never read as a record", async () => {
    const ctx = makeCtx({ running: true });
    const repo = makeRepo({ supabase: true });
    const sentinel = join(tempDir("qa4g-osym-"), "sentinel");
    // the sentinel looks like an acceptable origin record: following the link would skip the restart
    writeFileSync(sentinel, `worktree=${bashPath(repo)}\nrecorded=${isoNow()}\n`);
    const before = readFileSync(sentinel, "utf8");
    symlinkSync(sentinel, originPath(repo));
    const r = await verifySh(VERIFY_ARGS, repo, env(ctx, repo));
    expect(r.code, r.stdout).toBe(0);
    expect(lines(r.stdout)).toContain("  (restarted the local stack: it was started from an unknown place)");
    expect(lstatSync(originPath(repo)).isSymbolicLink()).toBe(false);
    expect(readOrigin(repo)).toMatch(new RegExp(`^worktree=${escapeRe(bashPath(repo))}\\n`));
    expect(readFileSync(sentinel, "utf8")).toBe(before);
    // restart-stack too
    rmSync(originPath(repo));
    symlinkSync(sentinel, originPath(repo));
    const rs = await lockSh(["restart-stack"], repo, env(ctx, repo));
    expect(rs.code).toBe(0);
    expect(lstatSync(originPath(repo)).isSymbolicLink()).toBe(false);
    expect(readFileSync(sentinel, "utf8")).toBe(before);
  });
});

// =====================================================================================================
// E/F. Static checks: docs, portability, no off switch, no destructive or production calls (AC12, AC24, AC25,
// AC34, AC38-AC40, AC42, brief row 14)
// =====================================================================================================
describe("static checks (AC12, AC24, AC25, AC34, AC38-AC40, AC42, row 14)", () => {
  const LOCK_SRC = readFileSync(join(ROOT, "scripts", "db-lock.sh"), "utf8");
  const VERIFY_SRC = readFileSync(join(ROOT, "scripts", "verify.sh"), "utf8");
  const VITEST_SRC = readFileSync(join(ROOT, "vitest.config.ts"), "utf8");
  const PW_SRC = readFileSync(join(ROOT, "playwright.config.ts"), "utf8");
  /** verify.sh's lock code: section 0 and the [database] restart code. */
  const VERIFY_LOCK_CODE = VERIFY_SRC.slice(VERIFY_SRC.indexOf("# ---------- 0. Local test lock"), VERIFY_SRC.indexOf("PASS=0; FAIL=0"));
  const guardBlock = (src: string) => {
    const a = src.indexOf("// ---------- local test lock guard");
    const b = src.indexOf("if (!localTestLockHeld()) throw new Error(LOCK_NOT_HELD);");
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThan(a);
    return src.slice(a, b + 60);
  };
  const code = (src: string) =>
    src
      .split("\n")
      .filter((l) => !/^\s*#/.test(l))
      .join("\n");

  it("AC24/AC42: header and usage (no or unknown arguments, exit 2) document subcommands, env, exit codes, location, stale rules, limits", async () => {
    const ctx = makeCtx();
    const repo = makeRepo();
    for (const args of [[], ["bogus"], ["run"], ["run", "--"], ["status", "extra"]]) {
      const r = await lockSh(args, repo, env(ctx, repo));
      expect(r.code, args.join(" ")).toBe(2);
      const u = r.stderr;
      for (const s of [
        "run -- <command...>",
        "status",
        "restart-stack",
        "DB_LOCK_WAIT_SECONDS",
        "default 600",
        "0-3600",
        "75 = database busy",
        "2 = usage error",
        "git common dir",
        "local-test-lock",
        "Stale lock",
        "PID is not running",
        "older than",
        "60 seconds",
        "another host",
        "What this can't catch",
        "a second clone of the repository",
        "`--config` / `-c`",
        "PID reuse",
        "start, stop or a database reset",
      ])
        expect(u, `${args.join(" ")}: ${s}`).toContain(s);
    }
    // the same text is the script's header comment
    expect(LOCK_SRC).toContain("# What this can't catch:");
  });

  it("AC25: no flock, setsid or /proc; GNU-only stat/date calls have a BSD fallback; bash -n passes", () => {
    for (const [name, src] of [
      ["db-lock.sh", LOCK_SRC],
      ["verify.sh", VERIFY_SRC],
    ]) {
      const c = code(src);
      expect(c, name).not.toMatch(/\bflock\b/);
      expect(c, name).not.toMatch(/\bsetsid\b/);
      expect(c, name).not.toMatch(/\/proc\//);
      const n = spawnSync(BASH, ["-n", posix(join(ROOT, "scripts", name))], { encoding: "utf8" });
      expect(n.status, n.stderr).toBe(0);
    }
    const c = code(LOCK_SRC);
    for (const l of c.split("\n").filter((x) => /\bstat -c\b/.test(x))) expect(l).toContain("stat -f");
    for (const l of c.split("\n").filter((x) => /\bdate -u -d\b/.test(x))) expect(l).toContain("date -u -j");
  });

  it("AC12/AC40: no off switch: the only DB_LOCK_ names are DB_LOCK_TOKEN and DB_LOCK_WAIT_SECONDS; option lists are fixed", () => {
    for (const [name, src] of [
      ["db-lock.sh", LOCK_SRC],
      ["verify.sh", VERIFY_SRC],
      ["vitest.config.ts", VITEST_SRC],
      ["playwright.config.ts", PW_SRC],
    ]) {
      const names = new Set(src.match(/DB_LOCK_[A-Z_]*/g) ?? []);
      for (const n of names) expect(["DB_LOCK_TOKEN", "DB_LOCK_WAIT_SECONDS"], `${name}: ${n}`).toContain(n);
      expect(src, name).not.toMatch(/SKIP_LOCK|NO_LOCK|LOCK_DISABLE|DISABLE_LOCK|--no-lock|--skip-lock|--force/i);
    }
    // verify.sh options: exactly these
    const vopts = [...VERIFY_SRC.slice(0, VERIFY_SRC.indexOf("SCRIPT_DIR=")).matchAll(/^\s+(--[a-z-]+)\)/gm)].map((m) => m[1]);
    expect(vopts).toEqual(["--base", "--brief", "--no-db", "--log-dir"]);
    // db-lock.sh run options: exactly these; subcommands: exactly these
    const runFn = LOCK_SRC.slice(LOCK_SRC.indexOf("cmd_run() {"), LOCK_SRC.indexOf("validate_wait\n  resolve_paths", LOCK_SRC.indexOf("cmd_run() {")));
    expect([...runFn.matchAll(/^\s+(--[a-z-]*)\)/gm)].map((m) => m[1])).toEqual(["--", "--verify", "--log-dir"]);
    const dispatch = LOCK_SRC.slice(LOCK_SRC.lastIndexOf('case $sub in'));
    expect([...dispatch.matchAll(/^ {2}([a-z-]+)\)/gm)].map((m) => m[1])).toEqual([
      "run",
      "status",
      "restart-stack",
      "held",
      "stack-origin",
      "record-origin",
      "origin-warn",
    ]);
    // verify.sh treats the run as holding only when db-lock.sh says so (DB_LOCK_TOKEN), never via an env var of its own
    expect(VERIFY_LOCK_CODE).toMatch(/if "\$BASH" "\$LOCK_SCRIPT" held/);
    expect(code(VERIFY_SRC)).not.toMatch(/\$\{?CI\b[^}]*\}?.*LOCK_SCRIPT|LOCK_SCRIPT.*\$\{?CI\b/);
  });

  it("AC40/AC34: the guard blocks read no env var but DB_LOCK_TOKEN and never run a shell or git command", () => {
    for (const [name, src] of [
      ["vitest.config.ts", VITEST_SRC],
      ["playwright.config.ts", PW_SRC],
    ]) {
      const g = guardBlock(src);
      const envReads = [...g.matchAll(/process\.env(?:\.([A-Za-z_]+)|\[)/g)].map((m) => m[1] ?? "[dynamic]");
      expect(envReads, name).toEqual(["DB_LOCK_TOKEN"]);
      expect(g.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"), name).not.toMatch(/\bCI\b/);
      // no child_process except execFileSync/spawnSync with an argument array (the guards use none)
      expect(src, name).not.toMatch(/(?<![.\w])(execSync|exec)\s*\(|shell:\s*true/); // RegExp#exec is fine
      const cp = /from "node:child_process"/.test(src) ? /import \{([^}]*)\} from "node:child_process"/.exec(src)![1] : "";
      for (const fn of cp.split(",").map((s) => s.trim()).filter(Boolean)) expect(["execFileSync", "spawnSync"], name).toContain(fn);
    }
    // AC22: the guard runs before the Playwright env-var check (the template has none) and before the config;
    // the message is the Playwright one
    const guardAt = PW_SRC.indexOf("if (!localTestLockHeld()) throw");
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(PW_SRC.indexOf("export default defineConfig("));
    // every other env read comes after the guard
    for (const m of PW_SRC.matchAll(/process\.env(?:\.([A-Za-z_]+)|\[)/g))
      if (m[1] !== "DB_LOCK_TOKEN") expect(m.index, `process.env.${m[1] ?? "[dynamic]"}`).toBeGreaterThan(guardAt);
    if (IN_TEMPLATE) expect(PW_SRC).not.toMatch(/^const REQUIRED =/m); // the template has no env-var check
    else expect(guardAt).toBeLessThan(PW_SRC.indexOf("const REQUIRED ="));
    expect(PW_SRC).toContain(`"${PW_MSG}"`);
    expect(VITEST_SRC).toContain(`"${VITEST_MSG}"`);
  });

  it("AC34: no eval, source or `.` of a record in db-lock.sh or verify.sh", () => {
    for (const [name, src] of [
      ["db-lock.sh", LOCK_SRC],
      ["verify.sh", VERIFY_SRC],
    ]) {
      const c = code(src);
      expect(c, name).not.toMatch(/(^|[;&|(\s])eval\s/m);
      expect(c, name).not.toMatch(/(^|[;&|(\s])source\s/m);
      expect(c, name).not.toMatch(/(^|[;&|(]\s*|^\s*)\.\s+["$/]/m);
    }
  });

  it("AC38: every `rm -r` in db-lock.sh and in verify.sh's lock code uses a ${VAR:?} path", () => {
    for (const [name, src] of [
      ["db-lock.sh", LOCK_SRC],
      ["verify.sh lock code", VERIFY_LOCK_CODE],
    ]) {
      const rms = code(src)
        .split("\n")
        .filter((l) => /\brm\s+-[a-z]*r/.test(l));
      for (const l of rms) expect(l, name).toMatch(/\brm\s+-[a-z]*r[a-z]*\s+--\s+"\$\{[A-Za-z_]+:\?\}"/);
      if (name === "db-lock.sh") expect(rms.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("AC39/row 14: no data-destroying or production options; db-lock.sh has no db reset and no production access", () => {
    for (const [name, src] of [
      ["db-lock.sh", LOCK_SRC],
      ["verify.sh", VERIFY_SRC],
    ])
      for (const bad of ["--no-backup", "--all", "--project-id", "docker volume", "docker rm"]) expect(src.includes(bad), `${name}: ${bad}`).toBe(false);
    for (const bad of ["db reset", "supabase.co", "--linked", "--db-url", "SUPABASE_ACCESS_TOKEN"])
      expect(LOCK_SRC.includes(bad), `db-lock.sh: ${bad}`).toBe(false);
  });

  it("AC42: the wait loop sleeps at least 1 second between attempts", () => {
    const acquire = LOCK_SRC.slice(LOCK_SRC.indexOf("acquire() {"), LOCK_SRC.indexOf("release() {"));
    expect(acquire).toMatch(/\n\s+sleep 1\n/);
    expect(acquire).not.toMatch(/sleep 0\./);
  });
});
