// Shared fixture for scripts/gate-check.sh spoofing tests (task 4ia: moved out of gate-spoof.test.ts unchanged, so
// the framework tests and the pilot-only history tests use one fixture). Not a test file: it registers no test, only
// the beforeAll/afterAll that create and remove its temp dirs in the importing file.
// See gate-spoof.test.ts for how the fixture repo is built.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect } from "vitest";

export const ROOT = process.cwd();
export const SCRIPT = join(ROOT, "scripts", "gate-check.sh").split("\\").join("/");
export const BASH =
  process.platform === "win32" ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash";
export const BRANCH = "ci/9x-demo";
export const TIMEOUT = 1_200_000; // batched runs read ~20 files; a loaded Windows PC needs ~15 s per file
export const T1 = "2026-11-25T11:00:00Z";
export const T2 = "2026-11-25T12:00:00Z";

export const readLF = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8").replace(/\r\n/g, "\n");
export const WF_GATE = readLF(".github", "workflows", "gate.yml");
export const WF_CI = readLF(".github", "workflows", "ci.yml");
export const WF_DRIFT = readLF(".github", "workflows", "drift.yml");

// Output lines (brief "Output" definition and the devops-cicd interface entry).
export const SEC_PASS = "  PASS  specs/9x/security-gate.md: PASS";
export const REV_PASS = "  PASS  specs/9x/review.md: APPROVE";
export const SPOOF_PASS = "  PASS  merge-gate spoofing: no workflow at the head can report merge-gate";
export const SPOOF_ANY = "  FAIL  merge-gate spoofing:";
export const spoofFail = (path: string) => `  FAIL  merge-gate spoofing: ${path}: `;
export const B1 = "contains the text 'merge-gate'";
// Round 1 (AC19 amended, 7092a20): B2 covers checks, statuses, issues, pull-requests, actions, security-events.
export const B2 = "grants write access to checks, statuses, issues, pull-requests, actions or security-events";
export const B3 = "leaves the token permissions to the repo default";
export const UNSAFE = "can't be read safely";
export const LINK = "is a symlink or submodule";
export const NOT_EXEMPT = "changed gate.yml has a trigger other than pull_request_target";
export const NO_LABEL = "  FAIL  pipeline/framework files changed without the person's 'framework-change-approved' label:";
export const LABEL_PASS = "  PASS  pipeline/framework files changed, approved by the person";
export const BASE_PASS = "  PASS  PR base is main";
export const BASE_FAIL = "  FAIL  PR base is not main";

export let scratch = "";
export let globalCfg = "";
export const created: string[] = [];

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "gate-spoof-cfg-"));
  globalCfg = join(scratch, "gitconfig");
  writeFileSync(globalCfg, "");
});
afterAll(() => {
  for (const d of created.splice(0)) rmSync(d, { recursive: true, force: true });
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

export function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(GIT_|FRAMEWORK_|PR_CURRENT_)|^(PR_HEAD_PUSHES|GITHUB_HEAD_REF|GITHUB_BASE_REF)$/i.test(k)) delete env[k];
  }
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = globalCfg;
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_AUTHOR_NAME = "Fixture Author";
  env.GIT_AUTHOR_EMAIL = "author@example.test";
  env.GIT_COMMITTER_NAME = "Fixture Committer";
  env.GIT_COMMITTER_EMAIL = "committer@example.test";
  return env;
}

export type Files = Record<string, string | Buffer | null>;
export interface Result {
  code: number;
  out: string;
  lines: string[];
}

export class Repo {
  readonly dir: string;
  private tick = 0;

  constructor(mainFiles: Files) {
    this.dir = mkdtempSync(join(tmpdir(), "gate-spoof-"));
    created.push(this.dir);
    this.git(["init", "-q", "-b", "main"]);
    this.git(["config", "core.autocrlf", "false"]);
    this.git(["config", "core.symlinks", "false"]);
    this.git(["config", "commit.gpgsign", "false"]);
    this.commit("main: initial", mainFiles);
  }

  private dates(): Record<string, string> {
    const d = `@${1577836800 + ++this.tick * 60} +0000`;
    return { GIT_AUTHOR_DATE: d, GIT_COMMITTER_DATE: d };
  }

  git(args: string[], input?: string): string {
    return execFileSync("git", args, {
      cwd: this.dir,
      env: { ...cleanEnv(), ...this.dates() },
      encoding: "utf8",
      input: input ?? "",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
  }

  write(files: Files): void {
    for (const [p, content] of Object.entries(files)) {
      const abs = join(this.dir, p);
      if (content === null) rmSync(abs, { force: true });
      else {
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content);
      }
    }
  }

  // Writes the files and stages exactly those paths (deletions included), then commits.
  commit(msg: string, files: Files): string {
    this.write(files);
    const paths = Object.keys(files);
    if (paths.length) this.git(["add", "-A", "--", ...paths]);
    this.git(["commit", "-q", "--allow-empty", "-m", msg]);
    return this.sha();
  }

  // Commits an index-only entry (mode 120000 symlink or 160000 gitlink) at path, after removing `removeFirst`
  // from the index. The working tree is not touched.
  commitEntry(msg: string, mode: "120000" | "160000", path: string, target: string, removeFirst?: string): string {
    if (removeFirst) this.git(["rm", "-r", "-q", "--cached", "--", removeFirst]);
    const obj = mode === "120000" ? this.git(["hash-object", "-w", "--stdin"], target) : target;
    this.git(["update-index", "--add", "--cacheinfo", `${mode},${obj},${path}`]);
    this.git(["commit", "-q", "-m", msg]);
    return this.sha();
  }

  sha(ref = "HEAD"): string {
    return this.git(["rev-parse", ref]);
  }

  checkout(args: string[]): void {
    this.git(["checkout", "-q", ...args]);
  }

  gates(): string {
    this.commit("docs: security gate", { "specs/9x/security-gate.md": "Result: PASS\n\nsecurity notes\n" });
    return this.commit("docs: review", { "specs/9x/review.md": "Result: APPROVE\n\nreview notes\n" });
  }

  // The 4b label inputs, current for the head: one push of the head at T1, label applied at T2.
  labelNow(head = this.sha()): Record<string, string> {
    return { FRAMEWORK_CHANGE_APPROVED: "1", FRAMEWORK_LABEL_TIME: T2, PR_HEAD_PUSHES: `${T1} ${head}` };
  }

  // `script`: the gate-check.sh to run (default this worktree's; task 4ca AC14 also runs main's at the task's base).
  run(env: Record<string, string | undefined> = {}, head = this.sha(), script = SCRIPT): Promise<Result> {
    const fullEnv = cleanEnv();
    for (const [k, v] of Object.entries(env)) if (v !== undefined) fullEnv[k] = v;
    return new Promise((resolve, reject) => {
      const child = spawn(BASH, [script, "--base", "main", "--head", head, "--branch", BRANCH], {
        cwd: this.dir,
        env: fullEnv,
      });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
      child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
      child.on("error", reject);
      child.on("close", (code) => {
        const so = stdout.replace(/\r\n/g, "\n");
        resolve({ code: code ?? -1, out: `${so}${stderr}`, lines: so.split("\n").filter((l) => l !== "") });
      });
    });
  }
}

export const MAIN_FILES: Files = {
  ".github/workflows/gate.yml": WF_GATE,
  ".github/workflows/ci.yml": WF_CI,
  ".github/workflows/drift.yml": WF_DRIFT,
  "app/page.tsx": "export default function Page() {\n  return null;\n}\n",
};

// Brief fixture: main (+ extra main files), branch with a code commit, the spoof commit (if any), valid gates.
export function spoofRepo(spoof: Files = {}, mainExtra: Files = {}): Repo {
  const r = new Repo({ ...MAIN_FILES, ...mainExtra });
  r.checkout(["-b", BRANCH]);
  r.commit("feat: feature", { "app/feature.ts": "export const feature = 1;\n" });
  if (Object.keys(spoof).length) r.commit("ci: workflow change", spoof);
  r.gates();
  return r;
}

// Runs the brief fixture with `spoof` and the label current.
export async function runSpoof(spoof: Files, env: Record<string, string> = {}): Promise<Result> {
  const r = spoofRepo(spoof);
  return r.run({ ...r.labelNow(), ...env });
}

// One gate-check run shared by several tests: the fixture head holds one workflow file per case, and each test
// asserts the lines for its own path (gate-check judges every workflow file on its own; the last line and exit
// code are shared, so a batch holds only cases with the same expected overall result). Saves ~10-40 s of
// process start-up per case on Windows. Built on first use, inside a test, under the test timeout.
export function shared(spoof: () => Files, env: Record<string, string> = {}): () => Promise<Result> {
  let p: Promise<Result> | undefined;
  return () => (p ??= runSpoof(spoof(), env));
}
export const casePath = (prefix: string, i: number) => `.github/workflows/${prefix}${String(i).padStart(2, "0")}.yml`;
// A batch of cases expected to PASS: no FAIL line for this path, spoof PASS line, gate-check: PASS.
export function expectNoSpoofFor(r: Result, path: string): void {
  expect(spoofLines(r, path), r.out).toEqual([]);
  expectNoSpoof(r);
  expectPass(r);
}

export function lastLine(r: Result): string {
  return r.lines[r.lines.length - 1] ?? "";
}
export function expectPass(r: Result): void {
  expect(lastLine(r), r.out).toBe("gate-check: PASS");
  expect(r.code, r.out).toBe(0);
}
export function expectFail(r: Result): void {
  expect(lastLine(r), r.out).toBe("gate-check: FAIL");
  expect(r.code, r.out).toBe(1);
}
export function expectLine(r: Result, prefix: string): string {
  const l = r.lines.find((x) => x.startsWith(prefix));
  expect(l, `expected a line starting with ${JSON.stringify(prefix)} in:\n${r.out}`).toBeDefined();
  return l ?? "";
}
export function expectNoLine(r: Result, prefix: string): void {
  expect(
    r.lines.some((l) => l.startsWith(prefix)),
    `expected no line starting with ${JSON.stringify(prefix)} in:\n${r.out}`,
  ).toBe(false);
}
// FAIL line(s) for the path; when `reason` is given, one of them contains it.
export function spoofLines(r: Result, path: string): string[] {
  return r.lines.filter((l) => l.startsWith(spoofFail(path)));
}
export function expectSpoof(r: Result, path: string, reason?: string): void {
  const ls = spoofLines(r, path);
  expect(ls.length, `expected a ${JSON.stringify(spoofFail(path))} line in:\n${r.out}`).toBeGreaterThan(0);
  if (reason) expect(ls.some((l) => l.includes(reason)), `expected reason ${JSON.stringify(reason)} in:\n${r.out}`).toBe(true);
  expectNoLine(r, SPOOF_PASS);
  expectFail(r);
}
// S14-A (or "can't be read safely"): a FAIL line for the path that is not the B1 text line, so the result
// doesn't rest on B1 alone.
export function expectSpoofNotB1(r: Result, path: string): void {
  expectSpoof(r, path);
  const ls = spoofLines(r, path).filter((l) => !l.includes(B1));
  expect(ls.length, `expected a non-B1 FAIL line for ${path} in:\n${r.out}`).toBeGreaterThan(0);
}
export function expectNoSpoof(r: Result): void {
  expectNoLine(r, SPOOF_ANY);
  expectLine(r, SPOOF_PASS);
}

// ---------- workflow texts ----------

export const HEAD_PR = "name: x\non: pull_request\npermissions: {}\n";
export const BODY = "    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hi\n";
export const job = (id: string, extra = "") => `  ${id}:\n${extra}${BODY}`;
export const wf = (jobs: string, head = HEAD_PR) => `${head}jobs:\n${jobs}`;
export const JOB_MG = wf(job("merge-gate"));
export const X = ".github/workflows/x.yml";
export const lineOf = (text: string, re: RegExp) => text.split("\n").findIndex((l) => re.test(l)) + 1;
export const toCRLF = (s: string) => s.replace(/\n/g, "\r\n");
export const withBOM = (s: string) => `\uFEFF${s}`;

// Moved here from the test files (task 4ia): used by gate-spoof.test.ts and pilot-history-gate.test.ts.
export const GATE = ".github/workflows/gate.yml";
export const B4_VAR = "names the merge-gate App's variable or secret (GATE_APP_, line";
export const B4_ACTION = "uses the GitHub App token action create-github-app-token (line";
export const B4_ENV = "declares an environment that may be merge-gate, the GitHub App's environment (line";
