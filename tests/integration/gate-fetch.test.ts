// Task 4ic (threat model T8, findings F8): the judge's fetch of the PR head in public and private repositories.
// Brief: tasks/4ic/TASK_BRIEF.md ("Contract for qa-test"; AC-E2, AC-E3, AC-E5).
//
// 1. Static checks on .github/workflows/gate.yml, job gate-run (reader in ./gate-yml): only the fetch step gets the
//    job token (besides the existing read step), through a URL-scoped credential helper given with -c after
//    "credential.helper=", the token text only inside that helper; no tags, no submodules, no prompt, no trace; one
//    code path for public and private repos; the PR number checked before the fetch; the post-fetch credential check
//    right after it, with no token.
// 2. Fixture: the fetch step's and the post-fetch step's run: blocks, taken from gate.yml as they are, run in bash
//    (with the runner's default flags) against a local HTTP git remote: `git http-backend` behind a small node server.
//    Under /private/ the server answers 401 unless the request carries Basic auth x-access-token:<token>; under
//    /public/ it needs none. The remote holds main and refs/pull/1/head. FETCH_TOKEN is a random value made at run
//    time. The global git config is a temp file holding a credential helper that only records it was called (it must
//    never be), the system config is off, HOME is a temp dir; a `git` wrapper first on PATH records every argv.
//    No network beyond 127.0.0.1, no real token.
// On Windows, Git Bash is called explicitly (%ProgramFiles%\Git\bin\bash.exe); elsewhere `bash`. git must be on PATH.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASH, git, PATH_KEY, posix, tempDir, writeExecutable } from "./bootstrap-fixture";
import { JUDGE_JOB, jobHead, jobsOf, type Step, stepsOf, stripComment } from "./gate-yml";

const ROOT = process.cwd();
const TIMEOUT = 120_000;
const GATE_YML = readFileSync(join(ROOT, ".github", "workflows", "gate.yml"), "utf8").replace(/\r\n/g, "\n");
const JOBS = jobsOf(GATE_YML);
const JUDGE = JOBS[JUDGE_JOB] ?? [];
const STEPS: Step[] = stepsOf(JUDGE);
const FETCH_NAME = "Fetch PR head (read only) and pin it to the reported SHA";
const CHECK_NAME = "No credential in the git config (after the fetch)";
const READ_NAME_RE = /^Read label time and push times/;
const stepIndex = (name: string) => STEPS.findIndex((s) => s.name === name);
const FETCH = STEPS[stepIndex(FETCH_NAME)];
const CHECK = STEPS[stepIndex(CHECK_NAME)];
const code = (text: string) => text.split("\n").map(stripComment).join("\n");

/** The step's env: map (key -> raw value), or null when the step has no env: key. */
function envOf(step: Step): Record<string, string> | null {
  const lines = step.text.split("\n");
  const i = lines.findIndex((l) => /^ {8}env:\s*$/.test(l));
  if (i < 0) return null;
  const out: Record<string, string> = {};
  for (const l of lines.slice(i + 1)) {
    if (!/^ {10}\S/.test(l)) break;
    const m = stripComment(l).match(/^ {10}([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** The step's `run: |` block scalar, dedented (the script bash runs). */
function runBody(step: Step): string {
  const lines = step.text.split("\n");
  const i = lines.findIndex((l) => /^ {8}run:\s*\|\s*$/.test(l));
  if (i < 0) throw new Error(`step '${step.name}': no run: | block`);
  const body: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (l.trim() !== "" && !/^ {10}/.test(l)) break;
    body.push(l.slice(10));
  }
  return body.join("\n").replace(/\n+$/, "") + "\n";
}

const ERR_PR = "::error::PR number is not a positive integer";
const errFetch = (pr: string) => `::error::could not fetch the PR head (refs/pull/${pr}/head); the gate fails closed, re-run the job`;
const ERR_MOVED = "::error::PR head moved since this run started; the newer push gets its own run";
const ERR_CONFIG =
  "::error::the repository's git config holds a credential helper, an extraheader or an include after the fetch, or can't be read; the gate fails closed";
const ERR_URL = "::error::the origin remote URL holds a user name or token; the gate fails closed";

// ---------- 1. static checks ----------

describe("gate.yml fetch step and post-fetch check, static (task 4ic AC-E2, AC-E3, AC-E5)", () => {
  it("both steps exist in gate-run, the check comes right after the fetch, the read step and Gate after them", () => {
    const f = stepIndex(FETCH_NAME);
    expect(f, "fetch step").toBeGreaterThan(0);
    expect(stepIndex(CHECK_NAME), "post-fetch step right after the fetch step").toBe(f + 1);
    expect(STEPS.findIndex((s) => READ_NAME_RE.test(s.name))).toBeGreaterThan(f + 1);
    expect(stepIndex("Gate")).toBeGreaterThan(f + 1);
    // checkout (base, no credentials) is before the fetch
    const co = STEPS.findIndex((s) => /uses:\s*actions\/checkout@/.test(s.text));
    expect(co).toBeGreaterThanOrEqual(0);
    expect(co).toBeLessThan(f);
  });

  it("AC-E2: the fetch step's env: is exactly PR, HEAD_SHA, FETCH_TOKEN: ${{ github.token }}, GIT_TERMINAL_PROMPT: \"0\"", () => {
    expect(envOf(FETCH)).toEqual({
      PR: "${{ github.event.pull_request.number }}",
      HEAD_SHA: "${{ github.event.pull_request.head.sha }}",
      FETCH_TOKEN: "${{ github.token }}",
      GIT_TERMINAL_PROMPT: '"0"',
    });
  });

  it("AC-E2/AC-E5: in gate-run only the fetch step and the read step have a token in env:, no secrets.* at all; Gate and the check have no env token", () => {
    const withToken = STEPS.filter((s) => /\bgithub\.token\b|\bsecrets\./.test(code(s.text))).map((s) => s.name);
    expect(withToken).toHaveLength(2);
    expect(withToken[0]).toBe(FETCH_NAME);
    expect(withToken[1]).toMatch(READ_NAME_RE);
    expect(code(JUDGE.join("\n"))).not.toMatch(/\bsecrets\./);
    // exactly two github.token uses in the job: FETCH_TOKEN and GH_TOKEN, each in its step's env:
    const uses = JUDGE.map(stripComment).filter((l) => /github\.token/.test(l)).map((l) => l.trim());
    expect(uses).toEqual(["FETCH_TOKEN: ${{ github.token }}", "GH_TOKEN: ${{ github.token }}"]);
    const read = STEPS.find((s) => READ_NAME_RE.test(s.name));
    expect(envOf(read as Step)?.GH_TOKEN).toBe("${{ github.token }}");
    for (const name of ["Gate", CHECK_NAME]) {
      const s = STEPS[stepIndex(name)];
      expect(code(s.text), name).not.toMatch(/github\.token|secrets\.|FETCH_TOKEN|GH_TOKEN|GITHUB_TOKEN/);
    }
    expect(envOf(CHECK), "the post-fetch step has no env:").toBeNull();
    // the job itself passes no token to every step
    expect(jobHead(JUDGE)).not.toMatch(/^\s*env:/m);
    expect(jobHead(JUDGE)).not.toMatch(/token|secrets/i);
  });

  it("AC-E2: FETCH_TOKEN appears nowhere in gate.yml outside the fetch step", () => {
    const rest = STEPS.filter((s) => s !== FETCH).map((s) => code(s.text));
    for (const t of rest) expect(t).not.toContain("FETCH_TOKEN");
    const other = Object.entries(JOBS).filter(([j]) => j !== JUDGE_JOB).map(([, l]) => l.join("\n"));
    for (const t of other) expect(t).not.toContain("FETCH_TOKEN");
    // outside comments: the env line and the helper's one use, nothing else
    expect(code(GATE_YML).split("FETCH_TOKEN").length - 1).toBe(2);
  });

  it("AC-E2: one git command in the fetch step: -c credential.helper= first, then the server-scoped helper, fetch --no-tags --no-recurse-submodules of refs/pull/${PR}/head", () => {
    const body = runBody(FETCH);
    const joined = body.replace(/[ \t]*\\\n\s*/g, " ");
    const gitCmds = joined.split("\n").filter((l) => /(^|[\s;|&({])git\s/.test(l));
    // one fetch; the pin uses git rev-parse (read only)
    const fetches = gitCmds.filter((l) => /\bfetch\b/.test(l));
    expect(fetches).toHaveLength(1);
    expect(gitCmds.filter((l) => !/\bfetch\b/.test(l)).every((l) => /git rev-parse refs\/pr\/head/.test(l))).toBe(true);
    const cmd = fetches[0].trim();
    const helper =
      '"credential.$GITHUB_SERVER_URL.helper=!f() { test \\"\\$1\\" = get || exit 0; echo username=x-access-token; echo \\"password=\\$FETCH_TOKEN\\"; }; f"';
    expect(cmd.startsWith(`git -c credential.helper= -c ${helper} fetch --no-tags --no-recurse-submodules origin "+refs/pull/\${PR}/head:refs/pr/head" || {`)).toBe(true);
    expect(cmd).toContain(`|| { echo "${errFetch("$PR")}"; exit 1; }`);
    // no other -c, no other option that could weaken it
    expect(cmd.match(/ -c /g)).toHaveLength(2);
    expect(cmd).not.toMatch(/--recurse-submodules(?!\S)|--tags\b|--upload-pack|--config|-c\s+(?!"?credential\.)|core\.|protocol\./);
  });

  it("AC-E2: $FETCH_TOKEN occurs once in the run block, escaped (\\$) inside the helper string, so the outer shell never expands it into an argument", () => {
    const body = code(runBody(FETCH));
    const at = [...body.matchAll(/FETCH_TOKEN/g)].map((m) => m.index ?? -1);
    expect(at).toHaveLength(1);
    expect(body.slice(at[0] - 2, at[0])).toBe("\\$");
    const line = body.split("\n").find((l) => l.includes("FETCH_TOKEN")) ?? "";
    expect(line.trim().startsWith('-c "credential.$GITHUB_SERVER_URL.helper=!f()')).toBe(true);
    // ${FETCH_TOKEN} / unescaped $FETCH_TOKEN / printenv / env dump: none
    expect(body).not.toMatch(/(^|[^\\])\$\{?FETCH_TOKEN/);
    expect(body).not.toMatch(/\b(printenv|env\s*$|declare\s+-p|set\s*$)/m);
  });

  it("AC-E2: the fetch step has no trace, no extraheader, no base64, no git config write, no shell override, no if:, no continue-on-error", () => {
    const t = code(FETCH.text);
    expect(t).not.toMatch(/GIT_TRACE|GIT_CURL_VERBOSE|set\s+-[a-z]*x|set\s+-o\s+xtrace|xtrace|extraheader|base64|git\s+config|credential\.helper\s*=\s*\S*store|--global|\.git-credentials/i);
    expect(t).not.toMatch(/^ {8}(shell|if|continue-on-error|working-directory):/m);
  });

  it("AC-E2: in the whole judge job no GIT_TRACE*, GIT_CURL_VERBOSE or set -x; no persist-credentials: true in the file; checkout keeps persist-credentials: false", () => {
    const j = code(JUDGE.join("\n"));
    expect(j).not.toMatch(/GIT_TRACE|GIT_CURL_VERBOSE|set\s+-[a-z]*x\b|set\s+-o\s+xtrace|ACTIONS_STEP_DEBUG/);
    expect(code(GATE_YML)).not.toMatch(/persist-credentials:\s*["']?true/i);
    const co = STEPS.find((s) => /uses:\s*actions\/checkout@/.test(s.text));
    expect(co?.text).toMatch(/^ {10}persist-credentials:\s*false\s*$/m);
  });

  it("AC-E3: one code path: no repository.private, visibility or github.event.repository expression in gate-run; none of private/visibility in the file", () => {
    const j = code(JUDGE.join("\n"));
    expect(j).not.toMatch(/github\.event\.repository\b|repository\.private|\bvisibility\b|\bprivate\b/i);
    expect(code(GATE_YML)).not.toMatch(/repository\.private|\bvisibility\b/i);
    // no step-level if: on the fetch or the check (no branch around either)
    for (const s of [FETCH, CHECK]) expect(s.text).not.toMatch(/^ {8}if:/m);
  });

  it("AC-E5: the PR number is matched against ^[1-9][0-9]*$ (error, exit 1) before anything else in the fetch step", () => {
    const lines = runBody(FETCH).split("\n").filter((l) => l.trim() !== "");
    expect(lines[0]).toBe(`if ! [[ "$PR" =~ ^[1-9][0-9]*$ ]]; then echo "${ERR_PR}"; exit 1; fi`);
    const firstUse = lines.findIndex((l) => /\$\{?PR\b/.test(l.replace(/\[\[ "\$PR" =~/, "")));
    expect(firstUse).toBeGreaterThan(0);
  });

  it("AC-E5: the post-fetch step reads the local config for credential.* / *extraheader / include.* / includeIf.* (output discarded, exit 1 only passes) and the origin URL for @", () => {
    const body = runBody(CHECK);
    const t = code(body);
    expect(t).toContain("git config --local --get-regexp '^credential\\.|extraheader$|^include\\.|^includeif\\.' >/dev/null 2>&1 || rc=$?");
    expect(t).toMatch(/if \[ "\$rc" != 1 \]; then\s*\n\s*echo "[^"]*"; exit 1/);
    expect(t).toContain(ERR_CONFIG);
    expect(t).toContain('case "$(git config --get remote.origin.url)" in');
    expect(t).toMatch(/\*@\*\) echo "[^"]*"; exit 1 ;;/);
    expect(t).toContain(ERR_URL);
    expect(code(CHECK.text)).not.toMatch(/^ {8}(shell|if|continue-on-error|env):/m);
    expect(t).not.toMatch(/GIT_TRACE|set\s+-[a-z]*x\b|cat\s+\.git\/config|--list|-l\b/);
  });
});

// ---------- 2. fixture: an HTTP git remote that needs auth ----------

const TOKEN = `ghs_${randomBytes(18).toString("hex")}`;
const tokenForms = (tok: string) => [
  tok,
  Buffer.from(tok).toString("base64"),
  Buffer.from(`x-access-token:${tok}`).toString("base64"),
  Buffer.from(`x-access-token:${tok}`).toString("base64").replace(/=+$/, ""),
];

interface Seen {
  path: string;
  auth: string | undefined;
  status: number;
}
let server: Server;
let base = ""; // http://127.0.0.1:<port>
let seen: Seen[] = [];
let bare = "";
let prSha = "";
let mainSha = "";
let wrapDir = "";
let argvLog = "";
let globalCfg = "";
let home = "";
let marker = "";

const realGit = (() => {
  const r = spawnSync(BASH, ["-c", "command -v git"], { encoding: "utf8" });
  return r.stdout.trim();
})();
const httpBackend = (() => {
  const execPath = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim();
  const exe = join(execPath, process.platform === "win32" ? "git-http-backend.exe" : "git-http-backend");
  return exe;
})();

function startServer(projectRoot: string): Promise<void> {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const priv = url.pathname.startsWith("/private/");
    const pub = url.pathname.startsWith("/public/");
    const auth = req.headers.authorization;
    const record = (status: number) => seen.push({ path: url.pathname, auth, status });
    if (!priv && !pub) {
      record(404);
      res.writeHead(404).end();
      return;
    }
    if (priv && auth !== `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`) {
      record(401);
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="qa-4ic"' }).end("auth required\n");
      return;
    }
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: process.env.NODE_ENV,
      PATH: process.env[PATH_KEY] ?? "",
      GIT_PROJECT_ROOT: projectRoot,
      GIT_HTTP_EXPORT_ALL: "1",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: join(home, "server.gitconfig"),
      PATH_INFO: url.pathname.replace(/^\/(private|public)/, ""),
      QUERY_STRING: url.search.replace(/^\?/, ""),
      REQUEST_METHOD: req.method ?? "GET",
      CONTENT_TYPE: req.headers["content-type"] ?? "",
      REMOTE_USER: priv ? "x-access-token" : "",
      REMOTE_ADDR: "127.0.0.1",
      SERVER_PROTOCOL: "HTTP/1.1",
      GATEWAY_INTERFACE: "CGI/1.1",
    };
    if (req.headers["content-length"]) env.CONTENT_LENGTH = String(req.headers["content-length"]);
    if (req.headers["content-encoding"]) env.HTTP_CONTENT_ENCODING = String(req.headers["content-encoding"]);
    if (req.headers["git-protocol"]) env.GIT_PROTOCOL = String(req.headers["git-protocol"]);
    const cgi = spawn(httpBackend, [], { env });
    const chunks: Buffer[] = [];
    cgi.stdout.on("data", (d: Buffer) => chunks.push(d));
    cgi.stderr.resume();
    req.pipe(cgi.stdin);
    cgi.on("close", () => {
      const out = Buffer.concat(chunks);
      const sep = out.indexOf("\r\n\r\n");
      const headEnd = sep >= 0 ? sep : out.indexOf("\n\n");
      const skip = sep >= 0 ? 4 : 2;
      const head = out.subarray(0, Math.max(headEnd, 0)).toString("latin1");
      const headers: Record<string, string> = {};
      let status = 200;
      for (const l of head.split(/\r?\n/)) {
        const m = l.match(/^([^:]+):\s*(.*)$/);
        if (!m) continue;
        if (m[1].toLowerCase() === "status") status = Number(m[2].split(" ")[0]);
        else headers[m[1]] = m[2];
      }
      record(status);
      res.writeHead(status, headers).end(headEnd >= 0 ? out.subarray(headEnd + skip) : out);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

beforeAll(async () => {
  const root = tempDir("qa4ic-remote-");
  home = tempDir("qa4ic-home-");
  marker = posix(join(home, "helper-called"));
  globalCfg = join(home, "global.gitconfig");
  writeFileSync(join(home, "server.gitconfig"), "");
  // Source repo: main, then a PR commit pushed to refs/pull/1/head of the bare remote.
  const src = tempDir("qa4ic-src-");
  writeFileSync(join(src, "README.md"), "base\n");
  git(src, "init", "-q", "-b", "main");
  git(src, "add", "-A");
  git(src, "commit", "-q", "-m", "base");
  mainSha = git(src, "rev-parse", "HEAD").trim();
  git(src, "checkout", "-q", "-b", "pr");
  writeFileSync(join(src, "feature.txt"), "pr change\n");
  git(src, "add", "-A");
  git(src, "commit", "-q", "-m", "pr");
  prSha = git(src, "rev-parse", "HEAD").trim();
  bare = join(root, "remote.git");
  git(root, "init", "-q", "--bare", "-b", "main", bare);
  git(src, "push", "-q", bare, "main:refs/heads/main", "pr:refs/pull/1/head");
  git(bare, "config", "http.receivepack", "false");
  await startServer(root);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // A global config whose credential helpers (generic and scoped to this server) only record that they ran.
  const rec = (tag: string) => `"!f() { echo ${tag} \\"$1\\" >> '${marker}'; }; f"`;
  writeFileSync(globalCfg, `[credential]\n\thelper = ${rec("global")}\n[credential "${base}"]\n\thelper = ${rec("global-url")}\n`);
  // git wrapper: records each argv (NUL-separated), then runs the real git.
  wrapDir = tempDir("qa4ic-bin-");
  argvLog = posix(join(home, "argv.log"));
  writeExecutable(join(wrapDir, "git"), `#!/usr/bin/env bash\nprintf '%s\\0' "$@" >> '${argvLog}'\nprintf '\\n' >> '${argvLog}'\nexec '${posix(realGit)}' "$@"\n`);
}, TIMEOUT);

afterAll(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
});

/** A base checkout as actions/checkout leaves it (persist-credentials: false): main only, origin = the server URL. */
function checkout(kind: "private" | "public"): string {
  const dir = tempDir("qa4ic-co-");
  git(dir, "clone", "-q", bare, "repo");
  const repo = join(dir, "repo");
  git(repo, "remote", "set-url", "origin", `${base}/${kind}/remote.git`);
  return repo;
}

/** Environment like a runner step: no inherited git/proxy/askpass variables, isolated global config and HOME. */
function stepEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV };
  for (const [k, v] of Object.entries(process.env)) {
    const u = k.toUpperCase();
    if (u.startsWith("GIT_") || u.endsWith("_PROXY") || u === "SSH_ASKPASS" || u.startsWith("DB_LOCK_") || u.startsWith("GH_") || u === "GITHUB_TOKEN") continue;
    env[k] = v;
  }
  env[PATH_KEY] = wrapDir + delimiter + (process.env[PATH_KEY] ?? "");
  env.HOME = home;
  env.XDG_CONFIG_HOME = join(home, ".config");
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = globalCfg;
  env.NO_PROXY = "127.0.0.1,localhost";
  env.GITHUB_SERVER_URL = base;
  return { ...env, ...extra };
}

type Run = { code: number | null; out: string };
/** A run: block as GitHub's default shell runs it (bash --noprofile --norc -eo pipefail <file>). */
function runStep(body: string, cwd: string, env: NodeJS.ProcessEnv): Promise<Run> {
  const file = join(tempDir("qa4ic-step-"), "step.sh");
  writeFileSync(file, body);
  return new Promise((resolve, reject) => {
    const child = spawn(BASH, ["--noprofile", "--norc", "-eo", "pipefail", posix(file)], { cwd, env });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (out += d));
    const timer = setTimeout(() => child.kill(), TIMEOUT - 10_000);
    child.on("error", reject);
    child.on("close", (c) => {
      clearTimeout(timer);
      resolve({ code: c, out: out.replace(/\r\n/g, "\n") });
    });
  });
}

const FETCH_BODY = FETCH ? runBody(FETCH) : "";
const CHECK_BODY = CHECK ? runBody(CHECK) : "";
const GIT_TERMINAL_PROMPT = (FETCH ? envOf(FETCH) ?? {} : {}).GIT_TERMINAL_PROMPT?.replace(/^"|"$/g, "") ?? "";
const fetchEnv = (token: string, pr = "1", head = prSha) =>
  stepEnv({ PR: pr, HEAD_SHA: head, FETCH_TOKEN: token, GIT_TERMINAL_PROMPT });

/** Every file under dir, as bytes (the .git dir: config, FETCH_HEAD, logs, packed refs, objects). */
function filesUnder(dir: string): [string, Buffer][] {
  const out: [string, Buffer][] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const st = lstatSync(p);
    if (st.isDirectory()) out.push(...filesUnder(p));
    else if (st.isFile()) out.push([p, readFileSync(p)]);
  }
  return out;
}
function expectNoToken(where: string, text: string | Buffer, tok = TOKEN) {
  const s = typeof text === "string" ? text : text.toString("latin1");
  for (const f of tokenForms(tok)) expect(s.includes(f), `${where} holds the token or its base64`).toBe(false);
}
const hasRef = (repo: string) => spawnSync("git", ["rev-parse", "-q", "--verify", "refs/pr/head"], { cwd: repo, encoding: "utf8" }).status === 0;
const argvSince = (n: number) => (existsSync(argvLog) ? readFileSync(argvLog, "latin1").slice(n) : "");
const argvSize = () => (existsSync(argvLog) ? readFileSync(argvLog, "latin1").length : 0);
const markerText = () => (existsSync(marker) ? readFileSync(marker, "utf8") : "");

describe("fetch step against a local HTTP remote that needs auth (task 4ic AC-E5, AC-E3, AC-E2)", { timeout: TIMEOUT }, () => {
  it("fixture check: the private remote refuses a plain fetch without credentials (401, no prompt)", async () => {
    const repo = checkout("private");
    seen = [];
    const r = await runStep('git fetch --no-tags origin "+refs/pull/1/head:refs/pr/head"\n', repo, stepEnv({ GIT_TERMINAL_PROMPT: "0" }));
    expect(r.code).not.toBe(0);
    expect(seen.some((s) => s.status === 401)).toBe(true);
    expect(seen.some((s) => s.status === 200)).toBe(false);
    expect(hasRef(repo)).toBe(false);
  });

  it("AC-E5: private remote, the job token -> the fetch step succeeds, refs/pr/head is the PR head; token nowhere in output, argv, .git or HOME; no inherited helper ran", async () => {
    const repo = checkout("private");
    const cfgBefore = readFileSync(join(repo, ".git", "config"));
    seen = [];
    const a0 = argvSize();
    const m0 = markerText();
    const r = await runStep(FETCH_BODY, repo, fetchEnv(TOKEN));
    expect(r.code, r.out).toBe(0);
    expect(git(repo, "rev-parse", "refs/pr/head").trim()).toBe(prSha);
    // the remote asked for auth and then got exactly the job token as x-access-token
    expect(seen.some((s) => s.status === 401)).toBe(true);
    expect(seen.some((s) => s.status === 200 && s.auth !== undefined)).toBe(true);
    expectNoToken("step output", r.out);
    expect(r.out).not.toMatch(/::error::/);
    const argv = argvSince(a0);
    expect(argv).toContain("fetch");
    expectNoToken("git argv", argv);
    expect(argv).toContain("$FETCH_TOKEN"); // the literal text only
    expect(readFileSync(join(repo, ".git", "config")).equals(cfgBefore), ".git/config unchanged").toBe(true);
    for (const [p, b] of filesUnder(join(repo, ".git"))) expectNoToken(p, b);
    for (const [p, b] of filesUnder(home)) expectNoToken(p, b);
    expect(existsSync(join(home, ".git-credentials"))).toBe(false);
    expect(markerText(), "an inherited credential helper ran").toBe(m0);
    // no tags came along
    expect(git(repo, "tag", "-l").trim()).toBe("");
  });

  for (const [label, tok] of [
    ["a wrong token", `ghs_${randomBytes(18).toString("hex")}`],
    ["an empty token", ""],
  ] as const) {
    it(`AC-E5: private remote, ${label} -> the ::error:: fetch line, exit 1, no ref; neither token in output or .git`, async () => {
      const repo = checkout("private");
      seen = [];
      const m0 = markerText();
      const r = await runStep(FETCH_BODY, repo, fetchEnv(tok));
      expect(r.code, r.out).toBe(1);
      expect(r.out.split("\n")).toContain(errFetch("1"));
      expect(r.out).not.toContain(ERR_MOVED);
      expect(hasRef(repo)).toBe(false);
      expect(seen.some((s) => s.status === 200)).toBe(false);
      expectNoToken("step output", r.out);
      if (tok) expectNoToken("step output (wrong token)", r.out, tok);
      for (const [p, b] of filesUnder(join(repo, ".git"))) {
        expectNoToken(p, b);
        if (tok) expectNoToken(p, b, tok);
      }
      expect(existsSync(join(home, ".git-credentials"))).toBe(false);
      expect(markerText()).toBe(m0);
    });
  }

  it("AC-E3: public remote (no auth) -> the same run block, unchanged, fetches and pins; no Authorization header is ever sent", async () => {
    const repo = checkout("public");
    seen = [];
    const r = await runStep(FETCH_BODY, repo, fetchEnv(TOKEN));
    expect(r.code, r.out).toBe(0);
    expect(git(repo, "rev-parse", "refs/pr/head").trim()).toBe(prSha);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.path.startsWith("/public/") && s.auth === undefined && s.status === 200)).toBe(true);
    expectNoToken("step output", r.out);
  });

  for (const pr of ["0", "01", "", "-1", "1;id", "1 2", "1\n2", "$(id)", "１"]) {
    it(`AC-E5: PR=${JSON.stringify(pr)} -> "${ERR_PR}", exit 1, no request reaches the remote`, async () => {
      const repo = checkout("private");
      seen = [];
      const a0 = argvSize();
      const r = await runStep(FETCH_BODY, repo, fetchEnv(TOKEN, pr));
      expect(r.code).toBe(1);
      expect(r.out.trim()).toBe(ERR_PR);
      expect(seen).toEqual([]);
      expect(argvSince(a0)).toBe("");
      expect(hasRef(repo)).toBe(false);
    });
  }

  it("the head-SHA pin still holds: a HEAD_SHA other than the fetched head -> the 'PR head moved' error, exit 1", async () => {
    const repo = checkout("private");
    const r = await runStep(FETCH_BODY, repo, fetchEnv(TOKEN, "1", mainSha));
    expect(r.code).toBe(1);
    expect(r.out.split("\n")).toContain(ERR_MOVED);
    expectNoToken("step output", r.out);
  });
});

describe("post-fetch credential check against the fetched checkout (task 4ic AC-E5)", { timeout: TIMEOUT }, () => {
  async function fetched(kind: "private" | "public" = "private"): Promise<string> {
    const repo = checkout(kind);
    const r = await runStep(FETCH_BODY, repo, fetchEnv(TOKEN));
    if (r.code !== 0) throw new Error(`fixture fetch failed: ${r.out}`);
    return repo;
  }
  // The check step has no env:: only the runner's own variables, never FETCH_TOKEN.
  const checkEnv = () => stepEnv({});

  for (const kind of ["private", "public"] as const) {
    it(`after the fetch step (${kind} remote) the check passes silently`, async () => {
      const repo = await fetched(kind);
      const r = await runStep(CHECK_BODY, repo, checkEnv());
      expect(r.code, r.out).toBe(0);
      expect(r.out).toBe("");
    });
  }

  const B64 = Buffer.from(`x-access-token:${TOKEN}`).toString("base64");
  const PLANTED: [string, string[]][] = [
    ["credential.helper store", ["credential.helper", "store"]],
    ["credential.<url>.username", [`credential.https://example.invalid.username`, "x-access-token"]],
    ["credential.<server>.helper (the fetch's own helper, persisted)", [`credential.https://example.invalid.helper`, `!f() { echo password=${TOKEN}; }; f`]],
    ["http.<url>.extraheader (the per-URL shape)", ["http.https://example.invalid/.extraheader", `AUTHORIZATION: basic ${B64}`]],
    ["http.extraheader (no URL)", ["http.extraheader", `AUTHORIZATION: basic ${B64}`]],
    ["http.<url>.extraHeader (mixed case)", ["http.https://example.invalid/.extraHeader", `Authorization: bearer ${TOKEN}`]],
    // Task 4ie (4ic follow-up 1): --local doesn't read included files, so the include keys themselves fail.
    ["include.path (where actions/checkout v6+ keeps credentials)", ["include.path", "/tmp/qa-included-credentials.gitconfig"]],
    ["includeIf.gitdir:<dir>.path", ["includeIf.gitdir:/home/runner/work/.path", "/tmp/qa-included-credentials.gitconfig"]],
    ["includeIf.onbranch:<b>.path (mixed-case section)", ["IncludeIf.onbranch:main.path", "/tmp/qa-included-credentials.gitconfig"]],
  ];
  for (const [label, [key, value]] of PLANTED) {
    it(`a planted ${label} -> the config ::error::, exit 1, the value never printed`, async () => {
      const repo = await fetched();
      git(repo, "config", "--local", "--add", key, value);
      const r = await runStep(CHECK_BODY, repo, checkEnv());
      expect(r.code).toBe(1);
      expect(r.out.trim()).toBe(ERR_CONFIG);
      expectNoToken("check output", r.out);
      expect(r.out).not.toContain(value);
    });
  }

  for (const url of [`https://x-access-token:${TOKEN}@example.invalid/qa/fixture.git`, "https://qa-user@example.invalid/qa/fixture.git"]) {
    it(`origin URL with a user part (${url.includes(TOKEN) ? "token" : "user name"}) -> the URL ::error::, exit 1, URL not printed`, async () => {
      const repo = await fetched();
      git(repo, "remote", "set-url", "origin", url);
      const r = await runStep(CHECK_BODY, repo, checkEnv());
      expect(r.code).toBe(1);
      expect(r.out.trim()).toBe(ERR_URL);
      expectNoToken("check output", r.out);
      expect(r.out).not.toContain("qa-user");
    });
  }

  it("an unreadable .git/config -> the config ::error:: (fail closed), exit 1", async () => {
    const repo = await fetched();
    writeFileSync(join(repo, ".git", "config"), readFileSync(join(repo, ".git", "config"), "utf8") + "\n[broken\n");
    const r = await runStep(CHECK_BODY, repo, checkEnv());
    expect(r.code).toBe(1);
    expect(r.out.trim()).toBe(ERR_CONFIG);
  });

  it("other http.* settings are not credentials -> pass (http.postBuffer, http.<url>.sslVerify)", async () => {
    const repo = await fetched();
    git(repo, "config", "--local", "http.postBuffer", "524288000");
    git(repo, "config", "--local", "http.https://example.invalid/.sslVerify", "true");
    const r = await runStep(CHECK_BODY, repo, checkEnv());
    expect(r.code, r.out).toBe(0);
  });
});
