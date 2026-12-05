// Task 4f: production auth settings as code (L24). Brief: tasks/4f/TASK_BRIEF.md (definitions, AC1-AC28, AC33-AC41,
// devops-cicd "contract for qa-test" in the 2026-12-03 build Handoff entry); threat model: specs/4f/threat-model.md.
//
// Behaviour ACs import scripts/prod-auth.mjs and call main(deps) with an injected mocked fetch, a fake terminal
// (PassThrough with isTTY/setRawMode) and a clean env. The global fetch is replaced by a stub that fails the test, so
// no request can leave the process. The CLI entry (refusals, crash handlers, working directory) is spawned with
// `node`, a clean env (no CI/agent/Node vars) and a fresh fs.mkdtemp working directory; the crash and end-to-end runs
// go through a small wrapper that replaces globalThis.fetch before importing the script. Static ACs read auth.json,
// config.toml, the script text, rules/database-and-deploy.md and the pinned CLI binary (as bytes, never executed).
//
// Fake values only: every token (`sbp_` + 40 hex) and ref (20 random lowercase letters) is generated at run time
// (gitleaks scans history). AC29-AC32 are live checks by the person, not tested here.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import * as fs from "node:fs";
import { hostname, homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as Raw from "../../scripts/prod-auth.mjs";

// Spy on readFileSync for the script too (AC23, AC40: which files it reads); everything else is the real node:fs.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});

// ---------- the script's exports (contract entry), typed for this file ----------
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Entry = { key: string; expected: Json; target: Json; unit: string; [k: string]: Json };
type Bound = { type?: string; min?: number; max?: number; oneOf?: readonly Json[] };
type FetchInit = { method: string; headers: Record<string, string>; body?: string; redirect?: string; signal?: AbortSignal };
type FakeResponse = { status: number; text: () => Promise<string> };
type FetchLike = (url: string, init: FetchInit) => Promise<FakeResponse>;
type Writer = { write: (s: string) => boolean };
interface ProdAuth {
  main(deps: Record<string, unknown>): Promise<number>;
  validateAuthFile(text: string): { file?: { cliVersion: string; managed: Entry[] }; error?: string };
  apiRequest(
    f: FetchLike,
    o: { ref: string; token: string; method: string; body?: Json; timeoutMs?: number },
  ): Promise<{ ok: boolean; kind?: string; status?: number; json?: Json }>;
  ALLOWED_KEYS: Record<string, Bound>;
  PASSWORD_SETS: Record<string, string>;
}
const P = Raw as unknown as ProdAuth;

// ---------- paths and fixed texts ----------
const ROOT = process.cwd();
const SCRIPT = join(ROOT, "scripts", "prod-auth.mjs");
const AUTH_JSON = join(ROOT, "supabase", "production", "auth.json");
const CLI_PKG = join(ROOT, "node_modules", "supabase", "package.json");
const TIMEOUT = 120_000;
const realRead = (p: string) => fs.readFileSync(p, "utf8") as string;
const readLF = (p: string) => realRead(p).replace(/\r\n/g, "\n");
// The template (an exported tree holds TEMPLATE_VERSION; task 4i F16) ships auth.json at a new hosted project's
// defaults, so expected != target there. FILE_* is the file as committed (static ACs); AUTH_TEXT, which the behaviour
// ACs inject, is that file with every expected set to its target, as in a project after its first --apply. In this
// repo every expected already equals its target, so AUTH_TEXT is the file itself.
const IN_TEMPLATE = fs.existsSync(join(ROOT, "TEMPLATE_VERSION"));
const FILE_TEXT = realRead(AUTH_JSON);
const FILE = JSON.parse(FILE_TEXT) as { cli_version: string; managed: Entry[]; not_managed: Record<string, Json>[] };
const AUTH_TEXT = IN_TEMPLATE
  ? `${JSON.stringify({ ...FILE, managed: FILE.managed.map((e) => ({ ...e, expected: e.target })) }, null, 2)}\n`
  : FILE_TEXT;
const AUTH = JSON.parse(AUTH_TEXT) as { cli_version: string; managed: Entry[]; not_managed: Record<string, Json>[] };
const SCRIPT_TEXT = readLF(SCRIPT);

const T = {
  agent: "REFUSED: prod-auth.mjs is run by the person on their own computer, not in CI or by an agent",
  usageRef: "usage error: --project-ref must be the 20-letter project ref (Project Settings > General)",
  noTerminal: "REFUSED: no terminal for a hidden prompt; run it in PowerShell or cmd, or set SUPABASE_ACCESS_TOKEN",
  applyTerminal: "REFUSED: --apply needs a terminal to confirm",
  tokenShape: "REFUSED: the token is empty or has spaces or line breaks",
  tokenFormat: "REFUSED: that is not a Supabase access token (sbp_...)",
  fromEnv: "token: from SUPABASE_ACCESS_TOKEN",
  prompt: "Supabase access token (input hidden):",
  aborted: "Aborted. Nothing was changed.",
  noChange: "No change sent (check mode).",
  nothing: "Nothing to change.",
  changed: "REFUSED: production changed while waiting for yes; nothing was changed",
  unknown: "production state unknown: run the check mode again before anything else",
  revokeEnv:
    "The token is still set in this window: close it, or run Remove-Item Env:SUPABASE_ACCESS_TOKEN (PowerShell) / set SUPABASE_ACCESS_TOKEN= (cmd). Revoke the token now.",
  revokePrompt: "Revoke the token now (Dashboard > Access Tokens).",
  blockStart: "<!-- prod-auth.mjs result -->",
  blockEnd: "<!-- end prod-auth.mjs result -->",
  unexpected: (n: number) =>
    `REFUSED: production holds values nobody expected (${n} keys). Nothing was changed. Tell the orchestrator; don't edit auth.json to match.`,
  fileBad: (r: string) => `REFUSED: auth.json is not valid: ${r}`,
  cli: (installed: string) =>
    `REFUSED: Supabase CLI ${installed} is installed, auth.json units were checked against 3.2.0; re-check the units first`,
  node: (names: string) => `REFUSED: Node settings that can expose the token are set (${names}); run it in a fresh window without them`,
  confirm: (n: number) => `Type yes to change these ${n} keys in production:`,
  pending: (n: number) => `${n} change(s) pending; run with --apply to apply them.`,
  failedKeys: (n: number) => `FAILED: ${n} keys not at target`,
  others: (n: number) => `other settings changed during the run: ${n}`,
  refused: (code: number, verb: string) =>
    `FAILED: the token was refused (HTTP ${code}): check that it is valid, not expired, and allowed to ${verb} auth settings`,
};

// ---------- fake values (generated at run time, never committed) ----------
const LOWER = "abcdefghijklmnopqrstuvwxyz";
function randomFrom(alphabet: string, n: number): string {
  const b = randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += alphabet[b[i] % alphabet.length];
  return s;
}
/** A ref that is no substring of the password character sets or any fixed text (devops-cicd tip 10). */
function newRef(): string {
  for (;;) {
    const r = randomFrom(LOWER, 20);
    if (!Object.values(P.PASSWORD_SETS).some((s) => s.includes(r)) && !SCRIPT_TEXT.includes(r) && !AUTH_TEXT.includes(r)) return r;
  }
}
const newToken = () => "sbp_" + randomBytes(20).toString("hex");
const REF = newRef();
const ENDPOINT = `https://api.supabase.com/v1/projects/${REF}/config/auth`;
const SECRET_FIELDS: Record<string, string> = {
  smtp_pass: randomFrom(LOWER + "0123456789", 24),
  smtp_host: `smtp-${randomFrom(LOWER, 10)}.example.org`,
  external_google_secret: `GOCSPX-${randomFrom(LOWER + "0123456789", 24)}`,
  hook_custom_access_token_secrets: `v1,whsec_${randomBytes(18).toString("base64")}`,
  site_url: `https://${randomFrom(LOWER, 12)}.example.org`,
  security_captcha_secret: `0x${randomBytes(16).toString("hex")}`,
  rate_limit_email_sent: "2",
};
const atTarget = (managed: Entry[] = AUTH.managed) => Object.fromEntries(managed.map((e) => [e.key, e.target]));
/** A GET body: every managed key at target plus non-managed secret-looking fields (AC18), with overrides. */
function prodConfig(over: Record<string, Json | undefined> = {}, managed: Entry[] = AUTH.managed): Record<string, Json> {
  const c: Record<string, Json | undefined> = { ...SECRET_FIELDS, rate_limit_email_sent: 2, ...atTarget(managed), ...over };
  for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k];
  return c as Record<string, Json>;
}
/** auth.json text with a mutation applied to a deep copy. */
function authWith(mut: (a: { cli_version: Json; managed: Entry[]; not_managed: Record<string, Json>[] }) => void): string {
  const a = JSON.parse(AUTH_TEXT);
  mut(a);
  return JSON.stringify(a, null, 2);
}
const entry = (managed: Entry[], key: string) => managed.find((e) => e.key === key)!;
/** auth.json where `key` is pending: expected = the current target, target = `to`. */
function pendingAuth(changes: Record<string, Json>): { text: string; managed: Entry[] } {
  const text = authWith((a) => {
    for (const [k, v] of Object.entries(changes)) entry(a.managed, k).target = v;
  });
  return { text, managed: JSON.parse(text).managed };
}

// ---------- leak checks (AC14, AC18, AC24) ----------
/** Every place where a secret, or any 8-character slice of the token, occurs in `out`. */
function leakProblems(out: string, token: string, extra: string[] = []): string[] {
  const p: string[] = [];
  if (out.includes(`Bearer ${token}`)) p.push("Authorization header value");
  for (let i = 0; i + 8 <= token.length; i++) if (out.includes(token.slice(i, i + 8))) p.push(`token slice at ${i}`);
  for (const s of extra) if (s && out.includes(s)) p.push(`secret: ${s.slice(0, 3)}...`);
  return p;
}
const SECRET_STRINGS = [...Object.keys(SECRET_FIELDS).filter((k) => k !== "rate_limit_email_sent"), "rate_limit_email_sent",
  ...Object.values(SECRET_FIELDS).filter((v) => v.length > 3)];

// ---------- in-process runs of main(deps) ----------
const EOF = Symbol("EOF");
type Input = string | typeof EOF;
type Resp = { status?: number; body?: Json; raw?: string; throws?: unknown; hang?: boolean; textThrows?: unknown };
type Call = { url: string; method: string; init: FetchInit; body?: Record<string, Json> };
type RunOpts = {
  args?: string[];
  apply?: boolean;
  check?: boolean;
  env?: Record<string, string | undefined>;
  envToken?: string;
  token?: string; // the fixture token used for leak checks; typed at the prompt unless tokenInput is given
  tokenInput?: Input;
  confirm?: Input;
  responses?: Resp[];
  tty?: boolean;
  rawMode?: boolean;
  execArgv?: string[];
  authJsonText?: string;
  cliPackageJsonText?: string;
  scriptBytes?: Uint8Array;
  timeoutMs?: number;
  now?: () => Date;
  inject?: boolean; // false: let the script read its own files (AC23, AC40)
};
type Run = {
  code: number;
  out: string;
  lines: string[];
  calls: Call[];
  raw: ReturnType<typeof vi.fn>;
  violations: string[];
  token: string;
};
const NOW = new Date("2026-12-03T10:11:12.345Z");
const CLI_OK = JSON.stringify({ name: "supabase", version: "3.2.0" });

/** The mocked fetch: records every call; a URL, method or header outside AC15/AC35 is a violation. */
function mockFetch(token: string, responses: Resp[], calls: Call[], violations: string[]): FetchLike {
  return async (url, init) => {
    let body: Record<string, Json> | undefined;
    if (init?.body !== undefined) body = JSON.parse(init.body);
    calls.push({ url, method: init?.method, init, body });
    if (url !== ENDPOINT) violations.push(`AC15: URL is not the endpoint (${url.length} chars)`);
    if (init?.method !== "GET" && init?.method !== "PATCH") violations.push(`AC15: method ${init?.method}`);
    if (init?.headers?.Authorization !== `Bearer ${token}`) violations.push("AC15: Authorization is not `Bearer <token>`");
    for (const [h, v] of Object.entries(init?.headers ?? {}))
      if (h !== "Authorization" && String(v).includes(token)) violations.push(`AC15: token in header ${h}`);
    if (url.includes(token) || (init?.body ?? "").includes(token)) violations.push("AC15: token outside the header");
    if (init?.redirect !== "error") violations.push("AC35: redirect is not 'error'");
    if (!(init?.signal instanceof AbortSignal)) violations.push("AC35: no timeout signal");
    const r = responses.shift();
    if (!r) {
      violations.push("unmocked call");
      throw new Error("unmocked call");
    }
    if (r.throws !== undefined) throw r.throws;
    if (r.hang)
      return new Promise<FakeResponse>((_, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason)));
    const text = r.raw ?? JSON.stringify(r.body ?? prodConfig());
    return {
      status: r.status ?? 200,
      text: async () => {
        if (r.textThrows !== undefined) throw r.textThrows;
        return text;
      },
    };
  };
}

async function run(o: RunOpts = {}): Promise<Run> {
  const token = o.token ?? (o.envToken !== undefined ? o.envToken.replace(/\r?\n$/, "") : newToken());
  const calls: Call[] = [];
  const violations: string[] = [];
  const responses = [...(o.responses ?? [])];
  const stdin = new PassThrough() as PassThrough & { isTTY?: boolean; setRawMode?: ReturnType<typeof vi.fn> };
  const raw = vi.fn();
  if (o.tty !== false) stdin.isTTY = true;
  if (o.tty !== false && o.rawMode !== false) stdin.setRawMode = raw;
  const chunks: string[] = [];
  const feed = (x: Input | undefined) =>
    setImmediate(() => (x === EOF || x === undefined ? stdin.end() : stdin.write(x)));
  const stdout: Writer = {
    write(s: string) {
      chunks.push(s);
      if (s.includes("Supabase access token (input hidden): ")) feed(o.tokenInput ?? `${token}\r`);
      if (s.startsWith("Type yes to change these ")) feed(o.confirm);
      return true;
    },
  };
  const env = { ...(o.env ?? {}) };
  if (o.envToken !== undefined) env.SUPABASE_ACCESS_TOKEN = o.envToken;
  const args = o.args ?? ["--project-ref", REF, ...(o.apply ? ["--apply"] : []), ...(o.check ? ["--check"] : [])];
  const deps: Record<string, unknown> = {
    argv: args,
    env,
    execArgv: o.execArgv ?? [],
    fetch: mockFetch(token, responses, calls, violations),
    stdin,
    stdout,
    now: o.now ?? (() => NOW),
  };
  if (o.inject !== false) {
    deps.authJsonText = o.authJsonText ?? AUTH_TEXT;
    deps.cliPackageJsonText = o.cliPackageJsonText ?? CLI_OK;
    if (o.scriptBytes) deps.scriptBytes = o.scriptBytes;
  }
  if (o.timeoutMs !== undefined) deps.timeoutMs = o.timeoutMs;
  const code = await P.main(deps);
  const out = chunks.join("");
  // AC14 + AC10 + AC15/AC35 on every run of this file.
  expect(leakProblems(out, token), "AC14: token in output").toEqual([]);
  expect(out.includes(REF), "AC10: ref in output").toBe(false);
  expect(violations).toEqual([]);
  // A real terminal echoes the Enter typed after the confirm prompt; split there too.
  const lines = out.replace(/(Type yes to change these \d+ keys in production: )/g, "$1\n").split("\n");
  return { code, out, lines, calls, raw, violations, token };
}
const methods = (r: Run) => r.calls.map((c) => c.method);
/** The decision block's lines, asserting it is the last thing printed. */
function blockOf(r: Run): string[] {
  const lines = r.out.replace(/\n$/, "").split("\n");
  const i = lines.indexOf(T.blockStart);
  expect(i, "decision block present").toBeGreaterThanOrEqual(0);
  expect(lines.at(-1)).toBe(T.blockEnd);
  return lines.slice(i);
}
const lastLine = (r: Run) => r.out.replace(/\n$/, "").split("\n").at(-1);

// ---------- spawned runs of the CLI entry ----------
const temps: string[] = [];
afterAll(() => {
  for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
});
function tempDir(prefix: string): string {
  const d = fs.mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}
function listFiles(dir: string): string[] {
  return (fs.readdirSync(dir, { recursive: true }) as string[]).map(String).sort();
}
/** Only what Node needs to start; no CI, agent, Node or Supabase vars (brief handoff note for qa-test). */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: Record<string, string | undefined> = {};
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "HOME", "USERPROFILE", "TEMP", "TMP", "TMPDIR", "LANG"])
    if (process.env[k] !== undefined) e[k] = process.env[k];
  return { ...e, ...extra } as NodeJS.ProcessEnv;
}
type Spawned = { code: number | null; out: string; filesBefore: string[]; filesAfter: string[] };
function spawnNode(args: string[], env: NodeJS.ProcessEnv, cwd?: string): Spawned {
  const dir = cwd ?? tempDir("qa4f-cwd-");
  const filesBefore = listFiles(dir);
  const r = spawnSync(process.execPath, args, { cwd: dir, env, input: "", encoding: "utf8", timeout: TIMEOUT });
  const out = ((r.stdout ?? "") + (r.stderr ?? "")).replace(/\r\n/g, "\n");
  return { code: r.status, out, filesBefore, filesAfter: listFiles(dir) };
}
const spawnScript = (args: string[], extraEnv: Record<string, string> = {}, cwd?: string) =>
  spawnNode([SCRIPT, ...args], cleanEnv(extraEnv), cwd);

/** A wrapper that replaces globalThis.fetch, then starts the script as the CLI entry (process.argv[1]). */
function wrapper(): string {
  const d = tempDir("qa4f-wrap-");
  const file = join(d, "wrapper.mjs");
  const code = `
const token = process.env.SUPABASE_ACCESS_TOKEN;
const mode = process.env.QA4F_MODE;
const endpoint = process.env.QA4F_ENDPOINT;
const body = process.env.QA4F_BODY;
class LeakyError extends Error {}
globalThis.fetch = (url, init) => {
  if (url !== endpoint || init.method !== "GET") throw new Error("QA4F: unexpected request");
  const err = new LeakyError("boom " + token + " " + init.headers.Authorization);
  err.cause = { headers: init.headers, token };
  if (mode === "uncaught") { setTimeout(() => { throw err; }, 0); return new Promise(() => {}); }
  if (mode === "rejection") { Promise.reject(err); return new Promise(() => {}); }
  if (mode === "hang") { setInterval(() => {}, 1000); process.stdout.write("QA4F waiting\\n"); return new Promise(() => {}); }
  return Promise.resolve({ status: 200, text: async () => body });
};
process.argv[1] = ${JSON.stringify(SCRIPT)};
await import(${JSON.stringify(pathToFileURL(SCRIPT).href)});
`;
  fs.writeFileSync(file, code);
  return file;
}

/** Starts the wrapper (mode "hang"), sends SIGINT once the request is pending, returns the exit code and output. */
function interruptWhileWaiting(env: NodeJS.ProcessEnv): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [wrapper(), "--project-ref", REF], { cwd: tempDir("qa4f-int-"), env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("QA4F: no exit after SIGINT"));
    }, 30_000);
    const onData = (d: Buffer) => {
      out += d.toString("utf8");
      if (out.includes("QA4F waiting") && !child.killed) child.kill("SIGINT");
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out: out.replace(/\r\n/g, "\n").replace("QA4F waiting\n", "") });
    });
    child.stdin.end();
  });
}

beforeAll(() => {
  // No real request can leave the process: the script must use the injected fetch.
  vi.stubGlobal("fetch", () => {
    throw new Error("QA4F: unmocked global fetch");
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.mocked(fs.readFileSync).mockClear();
});

// =================================================================================================================
// A. The values file
// =================================================================================================================

const AC2: [string, Json, string, string | null, number, string][] = [
  ["rate_limit_sms_sent", 30, "per hour", "auth.rate_limit.sms_sent", 3, "1"],
  ["rate_limit_anonymous_users", 30, "per hour per IP", "auth.rate_limit.anonymous_users", 4, "1"],
  ["rate_limit_token_refresh", 150, "per 5 minutes per IP", "auth.rate_limit.token_refresh", 5, "1"],
  ["rate_limit_otp", 10, "per 5 minutes per IP (sign-ups and sign-ins)", "auth.rate_limit.sign_in_sign_ups", 6, "3"],
  ["rate_limit_verify", 5, "per 5 minutes per IP (OTP / magic link verifications)", "auth.rate_limit.token_verifications", 7, "1"],
  ["rate_limit_web3", 30, "per 5 minutes per IP", "auth.rate_limit.web3", 8, "1"],
  ["password_min_length", 12, "characters", "auth.minimum_password_length", 10, "1"],
  ["password_required_characters", "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789",
    "character sets (letters and digits)", "auth.password_requirements", 11, "1"],
  ["password_hibp_enabled", true, "on/off (leaked-password check)", null, 12, "1"],
  ["mailer_autoconfirm", false, 'on/off; false = "Confirm email" on', "auth.email.enable_confirmations", 13, "1"],
  ["security_update_password_require_reauthentication", true, "on/off", "auth.email.secure_password_change", 14, "1"],
  ["mailer_otp_exp", 900, "seconds", "auth.email.otp_expiry", 15, "1"],
  ["mailer_otp_length", 6, "characters", "auth.email.otp_length", 16, "1"],
  ["external_anonymous_users_enabled", false, "on/off", "auth.enable_anonymous_sign_ins", 18, "1"],
  ["security_manual_linking_enabled", false, "on/off", "auth.enable_manual_linking", 19, "1"],
  ["external_phone_enabled", false, "on/off", "auth.sms.enable_signup", 20, "1"],
];

// Task 4i F16: the template's auth.json. expected = a new hosted project's defaults; target, unit and CLI path are
// AC2's; each source cites a Supabase doc page or the pinned CLI's default, never a run of this repo's checklist.
const TEMPLATE_EXPECTED: Record<string, Json> = {
  rate_limit_sms_sent: 30, rate_limit_anonymous_users: 30, rate_limit_token_refresh: 150, rate_limit_otp: 30,
  rate_limit_verify: 30, rate_limit_web3: 30, password_min_length: 6, password_required_characters: "",
  password_hibp_enabled: false, mailer_autoconfirm: false, security_update_password_require_reauthentication: false,
  mailer_otp_exp: 3600, mailer_otp_length: 6, external_anonymous_users_enabled: false,
  security_manual_linking_enabled: false, external_phone_enabled: false,
};
function expectTemplateAuth(a: { managed: Entry[]; not_managed: Record<string, Json>[] }) {
  expect(a.managed.map((e) => e.key)).toEqual(AC2.map((r) => r[0]));
  for (const [key, value, unit, path] of AC2) {
    const e = entry(a.managed, key);
    expect(e.target, key).toStrictEqual(value);
    expect(e.unit, key).toBe(unit);
    expect(e.cli_config_path, key).toBe(path);
    expect(e.expected, key).toStrictEqual(TEMPLATE_EXPECTED[key]);
    expect(String(e.source), key).toMatch(/supabase\.com\/docs\/|Supabase CLI 3\.2\.0|new project, read \d{4}-\d{2}-\d{2}/);
    expect(String(e.source), key).not.toMatch(/\brun \d|checklist item/);
  }
  for (const nm of a.not_managed) {
    expect(String(nm.checklist ?? ""), String(nm.name)).not.toMatch(/item \d|\bR\d\b|task \d/);
    // qa-test 4ib-3: AC6's checklist pins are skipped in the template, so each entry must point at the README instead.
    expect(String(nm.checklist ?? ""), String(nm.name)).toBe("README: Production auth settings");
  }
}

function git(args: string[]): { code: number | null; stdout: string } {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", timeout: 30_000 });
  return { code: r.status, stdout: r.stdout ?? "" };
}
// Task 4ia (AC-A7): the checks on what task 4f's branch changed (AC1 second half, AC27, AC28) compared the current
// branch with origin/main, so any later branch that adds a migration, a DB test or a config.toml change failed them.
// They now check task 4f's own change (its squash merge on main) in the pilot-only pilot-history-prod-auth.test.ts.

/** AC1: secret-looking content in the values file. Returns the problems found. */
function fileSecretProblems(text: string): string[] {
  const p: string[] = [];
  if (/sbp_[A-Za-z0-9_]{8,}/.test(text)) p.push("access token");
  if (/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(text)) p.push("JWT");
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)) p.push("email address");
  if (/[a-z][a-z0-9+.-]*:\/\//i.test(text)) p.push("URL");
  if (/-----BEGIN/.test(text)) p.push("private key");
  for (const m of text.matchAll(/(?<![a-z])[a-z]{20}(?![a-z])/g)) {
    const around = (text[m.index - 1] ?? "") + (text[m.index + 20] ?? "");
    if (/[.@:/]/.test(around)) p.push("project ref");
  }
  const walk = (v: unknown, path: string) => {
    if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (/(pass|secret|token)$/i.test(k) && x !== null && typeof x !== "object") p.push(`secret field ${path}${k}`);
        walk(x, `${path}${k}.`);
      }
  };
  try {
    walk(JSON.parse(text), "");
  } catch {
    p.push("not JSON");
  }
  return [...new Set(p)];
}

describe("A. the values file (AC1-AC6)", () => {
  it("AC1: auth.json is valid JSON with no token, password, secret, credential URL, email address or project ref", () => {
    expect(() => JSON.parse(AUTH_TEXT)).not.toThrow();
    expect(fileSecretProblems(AUTH_TEXT)).toEqual([]);
    // not-managed entries carry names and reasons only, never values
    for (const nm of AUTH.not_managed) expect(Object.keys(nm).sort()).toEqual(["checklist", "keys", "name", "reason"]);
  });

  it("AC1 negative control: the scan finds a planted token, email, credential URL, ref and secret value", () => {
    const ref = newRef();
    const plants: [string, string][] = [
      ["access token", `"x": "${newToken()}"`],
      ["email address", `"x": "admin@${randomFrom(LOWER, 6)}.org"`],
      ["URL", `"x": "postgresql:${"//"}u:p@h/db"`],
      ["project ref", `"x": "${ref}.supabase.co"`],
      ["project ref", `"x": "db.${ref}"`],
      ["secret field smtp_pass", `"smtp_pass": "${randomFrom(LOWER, 8)}"`],
    ];
    for (const [what, plant] of plants) {
      const text = AUTH_TEXT.replace('"cli_version"', `${plant}, "cli_version"`);
      expect(fileSecretProblems(text).join(";"), what).toContain(what);
    }
  });

  it("F16 (task 4i): the template's auth.json source has a new project's defaults and this repo's targets", () => {
    const src = join(ROOT, "templates", "template-repo", "supabase", "production", "auth.json");
    // In the template the T source is not shipped (AC2 checks the exported file there instead); here it must exist.
    if (IN_TEMPLATE) return;
    expect(fs.existsSync(src), src).toBe(true);
    const tpl = JSON.parse(realRead(src)) as typeof FILE;
    expect(P.validateAuthFile(realRead(src)).error).toBeUndefined();
    expect(tpl.cli_version).toBe(FILE.cli_version);
    const strip = (e: Entry) => ({ ...e, expected: null, source: null });
    expect(tpl.managed.map(strip)).toEqual(FILE.managed.map(strip));
    expect(tpl.not_managed.map((n) => [n.name, n.keys])).toEqual(FILE.not_managed.map((n) => [n.name, n.keys]));
    expectTemplateAuth(tpl);
  });

  it("AC1: auth.json is tracked by git", () => {
    expect(git(["ls-files", "--error-unmatch", "supabase/production/auth.json"]).code).toBe(0);
  });

  it("AC-A7 (task 4ia): no check in this file depends on what the current branch changes", () => {
    const self = readLF(join(ROOT, "tests", "integration", "prod-auth.test.ts"));
    const code = self.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    for (const word of ["merge" + "-base", "origin" + "/main", "--name" + "-status"]) expect(code).not.toContain(word);
  });

  it("AC2: the managed list holds exactly the 16 keys of runs 1-3 with expected = target = the value, unit and source", () => {
    if (IN_TEMPLATE) return expectTemplateAuth(FILE);
    expect(AUTH.managed.map((e) => e.key)).toEqual(AC2.map((r) => r[0]));
    for (const [key, value, unit, path, item, runNo] of AC2) {
      const e = entry(AUTH.managed, key);
      expect(e.expected, key).toStrictEqual(value);
      expect(e.target, key).toStrictEqual(value);
      expect(e.unit, key).toBe(unit);
      expect(e.cli_config_path, key).toBe(path);
      expect(String(e.source), key).toMatch(new RegExp(`item ${item}\\b`));
      expect(String(e.source), key).toMatch(new RegExp(`run ${runNo}\\b`));
      // numbers are JSON integers, on/off JSON booleans, row 8 a string
      const want = typeof value === "number" ? "integer" : typeof value;
      expect(typeof e.target === "number" ? (Number.isInteger(e.target) ? "integer" : "float") : typeof e.target, key).toBe(want);
    }
    expect(entry(AUTH.managed, "password_required_characters").cli_mapping).toBe("letters_digits");
    expect(entry(AUTH.managed, "mailer_autoconfirm").cli_mapping).toBe("inverted");
  });

  /** AC3: the unit text agrees with the CLI description. Returns the keys that disagree. */
  function unitProblems(managed: Entry[]): string[] {
    const bad: string[] = [];
    for (const e of managed) {
      const d = typeof e.cli_description === "string" ? e.cli_description : "";
      const pairs: [boolean, boolean][] = [
        [e.unit.includes("per hour"), d.includes("per hour")],
        [e.unit.includes("per 5 minutes"), d.includes("in a 5 minute interval")],
        [e.unit.includes("seconds"), d.includes("Number of seconds")],
      ];
      if (pairs.some(([u, dd]) => u !== dd)) bad.push(e.key);
    }
    return bad;
  }

  it("AC3: cli_version is 3.2.0, every key with a config path has a description, and the units agree with it", () => {
    expect(AUTH.cli_version).toBe("3.2.0");
    for (const e of AUTH.managed) {
      if (e.cli_config_path === null) continue;
      expect(typeof e.cli_description === "string" && e.cli_description.length > 0, e.key).toBe(true);
    }
    expect(entry(AUTH.managed, "rate_limit_verify").cli_description).toBe(
      "Number of OTP or magic link verifications that can be made in a 5 minute interval per IP address.",
    );
    expect(unitProblems(AUTH.managed)).toEqual([]);
  });

  it("AC3 negative control: a unit in the wrong time base (L24) is caught", () => {
    const m = JSON.parse(authWith((a) => (entry(a.managed, "rate_limit_verify").unit = "per hour per IP"))).managed;
    expect(unitProblems(m)).toEqual(["rate_limit_verify"]);
    const m2 = JSON.parse(authWith((a) => (entry(a.managed, "mailer_otp_exp").unit = "minutes"))).managed;
    expect(unitProblems(m2)).toEqual(["mailer_otp_exp"]);
  });

  // AC4: the pinned CLI binary, read as bytes (never executed). Same candidates as node_modules/supabase/dist/supabase.js.
  const PLATFORM = process.platform === "win32" ? "windows" : process.platform;
  const BIN = [`${PLATFORM}-${process.arch}`, `${PLATFORM}-${process.arch}-musl`]
    .map((s) => join(ROOT, "node_modules", "@supabase", `cli-${s}`, "bin", process.platform === "win32" ? "supabase.exe" : "supabase"))
    .find((p) => fs.existsSync(p));
  let bin: Buffer | undefined;
  const inBin = (s: string) => bin!.indexOf(Buffer.from(s, "utf8")) >= 0;
  /** Keys whose description or API name is not in the binary. */
  const binProblems = (managed: Entry[]) =>
    managed.flatMap((e) => [
      ...(typeof e.cli_description === "string" && !inBin(e.cli_description) ? [`${e.key}: description not in the CLI`] : []),
      ...(!inBin(e.key) ? [`${e.key}: API key name not in the CLI`] : []),
    ]);

  it("AC4: every cli_description and API key name is in the pinned CLI 3.2.0 binary (and the password sets)", { timeout: TIMEOUT }, () => {
    expect(BIN, "the pinned CLI platform binary is installed in node_modules").toBeDefined();
    const binPkg = JSON.parse(realRead(join(BIN!, "..", "..", "package.json")));
    expect(binPkg.version).toBe("3.2.0");
    bin = fs.readFileSync(BIN!) as Buffer;
    expect(binProblems(AUTH.managed)).toEqual([]);
    // AC36's password_required_characters bound: every set string is the CLI's (JSON form, it holds `\` and `"`).
    for (const [name, s] of Object.entries(P.PASSWORD_SETS)) {
      expect(inBin(name), name).toBe(true);
      expect(inBin(JSON.stringify(s)), name).toBe(true);
    }
  });

  it("AC4 negative control: a changed description or an unknown key name fails with the key's name", { timeout: TIMEOUT }, () => {
    expect(bin, "AC4 ran first").toBeDefined();
    const m = JSON.parse(
      authWith((a) => {
        entry(a.managed, "rate_limit_verify").cli_description =
          "Number of OTP or magic link verifications that can be made in a 6 minute interval per IP address.";
        entry(a.managed, "mailer_otp_exp").key = "mailer_otp_exp_qa4f_unknown";
      }),
    ).managed;
    expect(binProblems(m)).toEqual([
      "rate_limit_verify: description not in the CLI",
      "mailer_otp_exp_qa4f_unknown: API key name not in the CLI",
    ]);
    bin = undefined;
  });

  // AC5: config.toml, with the same small section-aware parser as tests/integration/auth-config.test.ts.
  type TomlValue = string | number | boolean | string[];
  function parseToml(text: string): Map<string, Map<string, TomlValue>> {
    const sections = new Map<string, Map<string, TomlValue>>([["", new Map()]]);
    let current = sections.get("")!;
    const strip = (line: string) => {
      let inStr = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === "\\" && inStr) i++;
        else if (c === '"') inStr = !inStr;
        else if (c === "#" && !inStr) return line.slice(0, i);
      }
      return line;
    };
    const str = (raw: string) => {
      const m = /^"((?:[^"\\]|\\.)*)"$/.exec(raw);
      if (!m) throw new Error(`not a basic string: ${raw}`);
      return m[1].replace(/\\(["\\])/g, "$1");
    };
    const value = (raw: string): TomlValue => {
      if (raw === "true") return true;
      if (raw === "false") return false;
      if (/^[+-]?\d+$/.test(raw)) return Number.parseInt(raw, 10);
      if (/^[+-]?\d+\.\d+$/.test(raw)) return Number.parseFloat(raw);
      if (raw.startsWith('"')) return str(raw);
      if (raw.startsWith("[") && raw.endsWith("]")) {
        const inner = raw.slice(1, -1).trim();
        return inner === "" ? [] : inner.split(",").map((s) => s.trim()).filter(Boolean).map(str);
      }
      throw new Error(`unsupported value: ${raw}`);
    };
    for (const rawLine of text.split(/\r?\n/)) {
      const line = strip(rawLine).trim();
      if (line === "") continue;
      const sec = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
      if (sec) {
        current = new Map();
        sections.set(sec[1], current);
        continue;
      }
      const kv = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
      if (!kv) throw new Error(`unsupported line: ${line}`);
      current.set(kv[1], value(kv[2].trim()));
    }
    return sections;
  }
  const TOML = parseToml(readLF(join(ROOT, "supabase", "config.toml")));
  /** AC5: { mismatched keys, keys with no local value }. */
  function localProblems(managed: Entry[]): { mismatch: string[]; noLocal: string[] } {
    const mismatch: string[] = [];
    const noLocal: string[] = [];
    for (const e of managed) {
      if (e.cli_config_path === null) {
        noLocal.push(e.key);
        continue;
      }
      const parts = String(e.cli_config_path).split(".");
      const k = parts.pop()!;
      const v = TOML.get(parts.join("."))?.get(k);
      if (v === undefined) {
        noLocal.push(e.key);
        continue;
      }
      let mapped: Json;
      if (e.cli_mapping === "inverted") mapped = !v;
      else if (typeof e.cli_mapping === "string") mapped = v === e.cli_mapping ? P.PASSWORD_SETS[v] : `(config.toml has ${String(v)})`;
      else mapped = v as Json;
      if (mapped !== e.target && !(typeof e.exception === "string" && e.exception.trim() !== "")) mismatch.push(e.key);
    }
    return { mismatch, noLocal };
  }

  it("AC5: every target equals config.toml after the CLI mapping; rows 9 and 16 are listed as no local value", () => {
    expect(localProblems(AUTH.managed)).toEqual({
      mismatch: [],
      noLocal: ["password_hibp_enabled", "external_phone_enabled"],
    });
    // the two mappings are real: config.toml holds the CLI's names, not the API values
    expect(TOML.get("auth")?.get("password_requirements")).toBe("letters_digits");
    expect(TOML.get("auth.email")?.get("enable_confirmations")).toBe(true);
  });

  it("AC5 negative control: a difference fails unless the key has an exception note", () => {
    const changed = JSON.parse(authWith((a) => (entry(a.managed, "rate_limit_verify").target = 4))).managed;
    expect(localProblems(changed).mismatch).toEqual(["rate_limit_verify"]);
    const inverted = JSON.parse(authWith((a) => (entry(a.managed, "mailer_autoconfirm").target = true))).managed;
    expect(localProblems(inverted).mismatch).toEqual(["mailer_autoconfirm"]);
    const excused = JSON.parse(
      authWith((a) => {
        entry(a.managed, "rate_limit_verify").target = 4;
        entry(a.managed, "rate_limit_verify").exception = "production is stricter than local (QA4F fixture)";
      }),
    ).managed;
    expect(localProblems(excused).mismatch).toEqual([]);
  });

  it("AC6: the not-managed list names SMTP, email rate limit, SMTP interval, CAPTCHA, URLs and templates, with reasons", () => {
    const want: [RegExp, string[], RegExp[]][] = [
      [/SMTP/, ["smtp_host", "smtp_pass", "smtp_user"], [/item 1\b/, /R2/]],
      [/email rate limit/, ["rate_limit_email_sent"], [/item 2\b/, /SMTP/]],
      [/SMTP minimum interval/, ["smtp_max_frequency"], [/item 17\b/, /SMTP/]],
      [/CAPTCHA/, ["security_captcha_enabled", "security_captcha_secret"], [/item 9\b/, /R5/, /3b/]],
      [/site URL/, ["site_url", "uri_allow_list"], [/item 21\b/, /R3/]],
      [/email templates/, ["mailer_templates_*"], [/R4/]],
    ];
    for (const [name, keys, checklist] of want) {
      const nm = AUTH.not_managed.find((n) => name.test(String(n.name)));
      expect(nm, String(name)).toBeDefined();
      for (const k of keys) expect(nm!.keys as string[], `${name}: ${k}`).toContain(k);
      expect(String(nm!.reason).length, `${name}: reason`).toBeGreaterThan(10);
      if (!IN_TEMPLATE) for (const c of checklist) expect(String(nm!.checklist), `${name}: checklist`).toMatch(c);
    }
    const managed = new Set(AUTH.managed.map((e) => e.key));
    for (const nm of AUTH.not_managed) for (const k of nm.keys as string[]) expect(managed.has(k), k).toBe(false);
  });

  it("AC6: the script never sends a not-managed key (refused in the file; absent from every PATCH body, see AC20)", async () => {
    for (const k of ["rate_limit_email_sent", "smtp_max_frequency", "site_url", "smtp_host"]) {
      const text = authWith((a) => a.managed.push({ key: k, expected: 1, target: 1, unit: "x" } as Entry));
      const r = await run({ authJsonText: text });
      expect(r.code, k).toBe(1);
      expect(r.out).toContain(T.fileBad(`${k} is not allowed`));
      expect(r.calls).toEqual([]);
    }
  });
});

// =================================================================================================================
// B. Refusals and guards
// =================================================================================================================

describe("B. refusals and guards (AC7-AC11)", () => {
  it.each([
    ["check", false, JSON.stringify({ name: "supabase", version: "3.3.0" }), "3.3.0"],
    ["apply", true, JSON.stringify({ name: "supabase", version: "3.1.9" }), "3.1.9"],
    ["check", false, "{not json", "(version unreadable)"],
    ["apply", true, JSON.stringify({ name: "supabase" }), "(version unreadable)"],
  ])("AC7: %s mode with CLI package %s refuses before any request", async (_m, apply, pkg, shown) => {
    const r = await run({ apply, cliPackageJsonText: pkg });
    expect(r.code).toBe(1);
    expect(r.out).toContain(T.cli(shown));
    expect(r.calls).toEqual([]);
    expect(r.out).not.toContain(T.prompt);
    expect(r.raw).not.toHaveBeenCalled();
  });

  it("AC7 negative control: the installed 3.2.0 (read from node_modules) passes the version check", async () => {
    expect(JSON.parse(realRead(CLI_PKG)).version).toBe("3.2.0");
    const r = await run({ inject: false, responses: [{}] });
    expect(r.out).not.toContain("REFUSED: Supabase CLI");
    expect(r.code).toBe(0);
  });

  const AC8_CAUSES: [string, Record<string, Json | undefined>, string][] = [
    ["other value", { rate_limit_verify: 30 }, "30"],
    ["missing key", { rate_limit_verify: undefined }, "missing"],
    ["null", { rate_limit_verify: null }, "null"],
    ['wrong type ("5" for 5)', { rate_limit_verify: "5" }, '"5"'],
    ["wrong type (1 for true)", { password_hibp_enabled: 1 }, "1"],
    ["wrong type (5.5 for 5)", { rate_limit_verify: 5.5 }, "5.5"],
  ];
  for (const apply of [false, true]) {
    it.each(AC8_CAUSES)(`AC8 (${apply ? "apply" : "check"}): %s refuses with the full table, no PATCH, no prompt`, async (_c, over, shown) => {
      const r = await run({ apply, responses: [{ body: prodConfig(over) }], confirm: "yes\n" });
      expect(r.code).toBe(1);
      expect(methods(r)).toEqual(["GET"]);
      expect(r.out).not.toContain("Type yes");
      expect(r.lines).toContain("key | unit | expected | target | current | state");
      const key = Object.keys(over)[0];
      const e = entry(AUTH.managed, key);
      const tg = JSON.stringify(e.target);
      expect(r.lines).toContain(`${key} | ${e.unit} | ${tg} | ${tg} | ${shown} | unexpected`);
      for (const m of AUTH.managed) expect(r.out, m.key).toContain(`\n${m.key} | `);
      expect(r.lines).toContain(T.unexpected(1));
      expect(r.out).not.toContain(T.blockStart);
    });
  }

  it("AC8: the count names every unexpected key; a pending key alone is not unexpected (control)", async () => {
    const r = await run({ responses: [{ body: prodConfig({ rate_limit_otp: 99, mailer_autoconfirm: true }) }] });
    expect(r.lines).toContain(T.unexpected(2));
    const p = pendingAuth({ rate_limit_verify: 4 });
    const ok = await run({ authJsonText: p.text, responses: [{ body: prodConfig({}, AUTH.managed) }] });
    expect(ok.out).not.toContain("nobody expected");
    expect(ok.code).toBe(3);
  });

  const AC9: [string, string, string][] = [
    ["not valid JSON", AUTH_TEXT.slice(0, -5), "not valid JSON"],
    ["a duplicate managed key", authWith((a) => a.managed.push({ ...entry(a.managed, "rate_limit_otp") })), "duplicate managed key rate_limit_otp"],
    ["a key also not managed", authWith((a) => (a.not_managed[0].keys as string[]).push("rate_limit_verify")), "rate_limit_verify is both managed and not managed"],
    ["a key matching a not-managed pattern", authWith((a) => (a.not_managed[0].keys as string[]).push("rate_limit_*")), "rate_limit_sms_sent is both managed and not managed"],
    ["target and expected of different types", authWith((a) => (entry(a.managed, "mailer_otp_length").expected = "6")), "mailer_otp_length expected and target have different types"],
    ["a boolean expected for an integer target", authWith((a) => (entry(a.managed, "rate_limit_web3").expected = true)), "rate_limit_web3 expected and target have different types"],
    ["a missing unit", authWith((a) => delete (entry(a.managed, "mailer_otp_exp") as Partial<Entry>).unit), "mailer_otp_exp has no unit"],
    ["an empty unit", authWith((a) => (entry(a.managed, "mailer_otp_exp").unit = " ")), "mailer_otp_exp has no unit"],
  ];
  it.each(AC9)("AC9: %s refuses before any request and before the token", async (_c, text, reason) => {
    const r = await run({ authJsonText: text });
    expect(r.code).toBe(1);
    expect(r.out).toContain(T.fileBad(reason));
    expect(r.calls).toEqual([]);
    expect(r.out).not.toContain(T.prompt);
    expect(r.raw).not.toHaveBeenCalled();
  });

  it("AC9 negative control: the real auth.json passes validation", () => {
    expect(P.validateAuthFile(AUTH_TEXT).error).toBeUndefined();
    expect(P.validateAuthFile(AUTH_TEXT).file!.managed).toHaveLength(16);
  });

  const BAD_REFS = () => {
    const r = newRef();
    return [
      ["missing", []],
      ["missing value", ["--project-ref"]],
      ["19 letters", ["--project-ref", r.slice(1)]],
      ["21 letters", ["--project-ref", r + "q"]],
      ["upper case", ["--project-ref", r.toUpperCase()]],
      ["a digit", ["--project-ref", r.slice(1) + "7"]],
      ["a URL", ["--project-ref", `${r}.supabase.co`]],
      ["path injection", ["--project-ref", `${r}/../x`]],
      ["given twice", ["--project-ref", REF, "--project-ref", r]],
    ] as [string, string[]][];
  };
  it.each(BAD_REFS())("AC10: --project-ref %s exits 2 without echoing the value, before the token", async (_c, args) => {
    const r = await run({ args });
    expect(r.code).toBe(2);
    expect(r.lines).toContain(T.usageRef);
    for (const a of args.filter((x) => x !== "--project-ref" && x !== REF)) expect(r.out).not.toContain(a);
    expect(r.out).not.toContain(T.prompt);
    expect(r.raw).not.toHaveBeenCalled();
    expect(r.calls).toEqual([]);
  });

  it.each([
    ["an unknown flag", ["--project-ref", REF, "--force"], "usage error: unknown option"],
    ["a positional argument", ["--project-ref", REF, "extra"], "usage error: unknown option"],
    ["--check with --apply", ["--project-ref", REF, "--check", "--apply"], "usage error: --check and --apply can't be used together"],
    ["a base-URL flag", ["--project-ref", REF, "--api-url", "http://127.0.0.1:1"], "usage error: unknown option"],
  ])("AC10: %s exits 2 before the token", async (_c, args, text) => {
    const r = await run({ args });
    expect(r.code).toBe(2);
    expect(r.out).toContain(text);
    expect(r.out).not.toContain("127.0.0.1");
    expect(r.out).not.toContain("extra");
    expect(r.raw).not.toHaveBeenCalled();
    expect(r.calls).toEqual([]);
  });

  it("AC10 (CLI entry): a bad ref exits 2 without echoing it", () => {
    const bad = newRef().slice(2);
    const s = spawnScript(["--project-ref", bad]);
    expect(s.code).toBe(2);
    expect(s.out).toContain(T.usageRef);
    expect(s.out).not.toContain(bad);
  });

  it.each(["CI", "GITHUB_ACTIONS", "AI_AGENT", "CLAUDECODE"])("AC11: %s set (any value, even empty) refuses before the token", async (v) => {
    for (const value of ["1", "true", "false", "0", ""]) {
      const r = await run({ env: { [v]: value }, envToken: newToken() });
      expect(r.code, `${v}=${value}`).toBe(1);
      expect(r.lines[0]).toBe(T.agent);
      expect(r.out).not.toContain(T.fromEnv);
      expect(r.out).not.toContain(T.revokeEnv);
      expect(r.calls).toEqual([]);
    }
    const tty = await run({ env: { [v]: "1" } });
    expect(tty.out).not.toContain(T.prompt);
    expect(tty.raw).not.toHaveBeenCalled();
  });

  it.each(["CI", "GITHUB_ACTIONS", "AI_AGENT", "CLAUDECODE"])("AC11 (CLI entry): %s=1 refuses, exit 1", (v) => {
    const token = newToken();
    const s = spawnScript(["--project-ref", REF], { [v]: "1", SUPABASE_ACCESS_TOKEN: token });
    expect(s.code).toBe(1);
    expect(s.out.trim()).toBe(T.agent);
    expect(leakProblems(s.out, token)).toEqual([]);
  });

  it("AC11: no file under .github/ references prod-auth", () => {
    const dir = join(ROOT, ".github");
    const hits = listFiles(dir)
      .map((f) => join(dir, f))
      .filter((f) => fs.statSync(f).isFile() && /prod-auth/i.test(realRead(f)));
    expect(hits).toEqual([]);
  });
});

// =================================================================================================================
// C. The token
// =================================================================================================================

describe("C. the token (AC12-AC15)", () => {
  it("AC12: SUPABASE_ACCESS_TOKEN is used and named; no prompt", async () => {
    const token = newToken();
    const r = await run({ token, envToken: token, tty: false, responses: [{}] });
    expect(r.code).toBe(0);
    expect(r.lines[0]).toBe(T.fromEnv);
    expect(r.out).not.toContain(T.prompt);
    expect(r.calls[0].init.headers.Authorization).toBe(`Bearer ${token}`);
  });

  it("AC12: without the env var, a terminal gets the hidden prompt with echo off, restored after", async () => {
    const r = await run({ env: { SUPABASE_ACCESS_TOKEN: "" }, responses: [{}] });
    expect(r.code).toBe(0);
    expect(r.out.startsWith("Supabase access token (input hidden): ")).toBe(true);
    expect(r.out).not.toContain(T.fromEnv);
    expect(r.raw.mock.calls).toEqual([[true], [false]]);
    expect(r.calls[0].init.headers.Authorization).toBe(`Bearer ${r.token}`);
  });

  it.each([
    ["stdin is not a terminal", { tty: false }],
    ["the terminal can't hide input (no setRawMode)", { rawMode: false }],
  ])("AC12: %s and no env var: refused, nothing read", async (_c, o) => {
    const r = await run({ ...o, tokenInput: `${newToken()}\n` });
    expect(r.code).toBe(1);
    expect(r.out.trim()).toBe(T.noTerminal);
    expect(r.calls).toEqual([]);
  });

  it("AC12 (CLI entry): a pipe is refused; a .env file in the working directory is not read", () => {
    const cwd = tempDir("qa4f-env-");
    const token = newToken();
    fs.writeFileSync(join(cwd, ".env"), `SUPABASE_ACCESS_TOKEN=${token}\n`);
    const s = spawnScript(["--project-ref", REF], {}, cwd);
    expect(s.code).toBe(1);
    expect(s.out.trim()).toBe(T.noTerminal);
    expect(leakProblems(s.out, token)).toEqual([]);
    expect(s.filesAfter).toEqual(s.filesBefore);
    expect(SCRIPT_TEXT).not.toMatch(/dotenv|["'`]\.env["'`]|loadEnvFile/);
  });

  it.each([["--token"], ["--access-token"], ["-t"], ["--token=X"], ["X"]])("AC12: a token argument (%s) exits 2, not echoed", async (form) => {
    const token = newToken();
    const args = form === "X" ? [token] : form.endsWith("=X") ? [form.replace("X", token)] : [form, token];
    const r = await run({ token, args: ["--project-ref", REF, ...args] });
    expect(r.code).toBe(2);
    expect(r.out).toContain("usage error:");
    expect(r.raw).not.toHaveBeenCalled();
    expect(r.calls).toEqual([]);
  });

  const SHAPE: [string, (t: string) => Input][] = [
    ["empty (Enter)", () => "\r"],
    ["empty (end of input)", () => EOF],
    ["an inner space", (t) => `${t.slice(0, 20)} ${t.slice(20)}\r`],
    ["a tab", (t) => `${t}\t\r`],
    ["a bracketed-paste escape", (t) => `\u001b[200~${t}\u001b[201~\r`],
    ["a NUL", (t) => `${t}\u0000\r`],
  ];
  it.each(SHAPE)("AC13: a prompt token with %s is refused without the value", async (_c, make) => {
    const token = newToken();
    const r = await run({ token, tokenInput: make(token) });
    expect(r.code).toBe(1);
    expect(r.out).toContain(T.tokenShape);
    expect(r.calls).toEqual([]);
  });

  it.each([
    ["a space", (t: string) => `${t} x`],
    ["a line break inside", (t: string) => `${t.slice(0, 10)}\n${t.slice(10)}`],
    ["two line ends", (t: string) => `${t}\n\n`],
  ])("AC13: an env token with %s is refused without the value", async (_c, make) => {
    const token = newToken();
    const r = await run({ token, envToken: make(token), tty: false });
    expect(r.code).toBe(1);
    expect(r.out).toContain(T.tokenShape);
    expect(r.calls).toEqual([]);
  });

  it("AC14: the leak search finds the token, a slice of it and the header value (negative control)", () => {
    const token = newToken();
    expect(leakProblems(`x ${token} y`, token).length).toBeGreaterThan(0);
    expect(leakProblems(`x ${token.slice(13, 21)} y`, token)).toEqual(["token slice at 13"]);
    expect(leakProblems(`Authorization: Bearer ${token}`, token)).toContain("Authorization header value");
    expect(leakProblems("FAILED: network error", token)).toEqual([]);
  });

  // Every in-process run in this file checks AC14 (run()); these are the error paths the brief names.
  const ERR_PATHS: [string, Resp, string][] = [
    ["401", { status: 401, raw: "TOKEN_ECHO" }, T.refused(401, "read")],
    ["403", { status: 403, raw: "TOKEN_ECHO" }, T.refused(403, "read")],
    ["404", { status: 404, raw: "TOKEN_ECHO" }, "FAILED: project not found (HTTP 404): check --project-ref"],
    ["429", { status: 429, raw: "TOKEN_ECHO" }, "FAILED: rate limited by the Management API (HTTP 429): wait a minute"],
    ["500", { status: 500, raw: "TOKEN_ECHO" }, "FAILED: "],
    ["network error", { throws: "NETWORK" }, "FAILED: "],
    ["invalid JSON", { raw: "<html>TOKEN_ECHO" }, "FAILED: "],
  ];
  it.each(ERR_PATHS)("AC14 + AC25: GET %s: plain FAILED line, exit 1, no token, no body", async (_c, resp, text) => {
    const token = newToken();
    const echo = `{"error":"bad token ${token}","Authorization":"Bearer ${token}"}`;
    const r2: Resp = { ...resp };
    if (r2.raw) r2.raw = r2.raw.replace("TOKEN_ECHO", echo);
    if (r2.throws === "NETWORK") {
      const e = new TypeError(`fetch failed ${token}`);
      (e as Error & { cause?: unknown }).cause = new Error(`connect ECONNREFUSED Bearer ${token}`);
      r2.throws = e;
    }
    for (const envToken of [undefined, token]) {
      const r = await run({ token, envToken, tty: envToken ? false : true, responses: [{ ...r2 }] });
      expect(r.code).toBe(1);
      expect(r.out).toContain(text);
      expect(r.out).not.toContain("bad token");
      expect(r.out).not.toContain("<html>");
      expect(r.out).not.toContain("ECONNREFUSED");
      expect(methods(r)).toEqual(["GET"]);
    }
  });

  it("AC14 (CLI entry): spawned runs write no file in the working directory", () => {
    const token = newToken();
    for (const env of [{} as Record<string, string>, { SUPABASE_ACCESS_TOKEN: "x y" }, { SUPABASE_ACCESS_TOKEN: token.toUpperCase() }]) {
      const s = spawnScript(["--project-ref", REF], env);
      expect(s.code).toBe(1);
      expect(s.filesAfter).toEqual(s.filesBefore);
      expect(leakProblems(s.out, token)).toEqual([]);
      expect(leakProblems(s.out, token.toUpperCase())).toEqual([]);
    }
  });

  it("AC14 + AC23: the script imports no file-writing function and no child process", () => {
    const fsImport = /import\s*\{([^}]*)\}\s*from\s*"node:fs"/.exec(SCRIPT_TEXT);
    expect(fsImport).not.toBeNull();
    const names = fsImport![1].split(",").map((s) => s.trim()).filter(Boolean).sort();
    expect(names).toEqual(["readFileSync", "realpathSync"]);
    expect(SCRIPT_TEXT).not.toMatch(/child_process|\bspawn\w*\(|\bexec(File|Sync)?\(|\bfork\(|writeFile|appendFile|createWriteStream|\bmkdir|\bunlink/);
  });

  it("AC15: every call is exactly the endpoint with GET/PATCH and Bearer auth; env and flags can't change the host", async () => {
    // run() records a violation for any other URL, method or header; apply covers GET and PATCH.
    const p = pendingAuth({ rate_limit_verify: 4 });
    const env = { SUPABASE_API_URL: "http://127.0.0.1:1", SUPABASE_API_BASE: "http://127.0.0.1:1", API_URL: "http://127.0.0.1:1",
      SUPABASE_URL: "http://127.0.0.1:1", HTTPS_PROXY_QA4F: "x" };
    const r = await run({ env, apply: true, authJsonText: p.text, confirm: "yes\n",
      responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4 }) }] });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => [c.url, c.method])).toEqual([
      [ENDPOINT, "GET"], [ENDPOINT, "GET"], [ENDPOINT, "PATCH"], [ENDPOINT, "GET"],
    ]);
    // only these env vars are ever read by the script
    const read = new Set([...SCRIPT_TEXT.matchAll(/\benv\.([A-Z_]+)/g)].map((m) => m[1]));
    expect([...read].sort()).toEqual(["NODE_DEBUG", "NODE_OPTIONS", "NODE_TLS_REJECT_UNAUTHORIZED", "SUPABASE_ACCESS_TOKEN"]);
    expect(SCRIPT_TEXT).toContain('export const API_ORIGIN = "https://api.supabase.com";');
  });

  it("AC15 negative control: the mocked fetch flags another URL, method or a token outside the header", async () => {
    const token = newToken();
    const v: string[] = [];
    const f = mockFetch(token, [{}, {}, {}], [], v);
    const init = (h: Record<string, string>, method = "GET") => ({ method, headers: h, redirect: "error", signal: AbortSignal.timeout(1000) });
    await f(ENDPOINT.replace("api.", "evil."), init({ Authorization: `Bearer ${token}` }));
    await f(ENDPOINT, init({ Authorization: `Bearer ${token}` }, "POST"));
    await f(ENDPOINT, init({ Authorization: `Bearer ${token}`, "X-Token": token }));
    expect(v).toEqual([expect.stringMatching(/^AC15: URL/), "AC15: method POST", "AC15: token in header X-Token"]);
  });
});

// =================================================================================================================
// D. Check mode
// =================================================================================================================

const rowLine = (e: Entry, current: Json, state: string) => `${e.key} | ${e.unit} | ${JSON.stringify(current)} | ${state}`;
const NOT_MANAGED_LINE = `not managed by auth.json: ${AUTH.not_managed.map((n) => n.name).join(", ")}`;

describe("D. check mode (AC16-AC18)", () => {
  it.each([[[] as string[]], [["--check"]]])("AC16: all at target (flags %j): one GET, 16 rows, reminder, block, exit 0", async (extra) => {
    const r = await run({ args: ["--project-ref", REF, ...extra], responses: [{}] });
    expect(r.code).toBe(0);
    expect(methods(r)).toEqual(["GET"]);
    expect(r.lines).toContain("key | unit | current | state");
    for (const e of AUTH.managed) expect(r.lines).toContain(rowLine(e, e.target, "at target"));
    expect(r.lines).toContain(NOT_MANAGED_LINE);
    expect(r.lines).toContain(T.noChange);
    expect(r.out).not.toContain("pending");
    expect(blockOf(r)).toContain("- result: no change");
  });

  it("AC17: pending keys show expected -> target, the count line, no PATCH, exit 3", async () => {
    const p = pendingAuth({ rate_limit_verify: 4, mailer_otp_length: 8 });
    const r = await run({ authJsonText: p.text, responses: [{}] });
    expect(r.code).toBe(3);
    expect(methods(r)).toEqual(["GET"]);
    expect(r.lines).toContain(rowLine(entry(p.managed, "rate_limit_verify"), 5, "pending: 5 -> 4"));
    expect(r.lines).toContain(rowLine(entry(p.managed, "mailer_otp_length"), 6, "pending: 6 -> 8"));
    expect(r.lines).toContain(rowLine(entry(p.managed, "rate_limit_otp"), 10, "at target"));
    expect(r.lines).toContain(T.pending(2));
    expect(blockOf(r)).toContain("- result: pending");
  });

  it("AC18: non-managed fields (names and values) never appear, in check, apply, refusal and failure output", async () => {
    const token = newToken();
    const p = pendingAuth({ rate_limit_verify: 4 });
    const runs = [
      await run({ token, responses: [{}] }),
      await run({ token, authJsonText: p.text, responses: [{}] }),
      await run({ token, responses: [{ body: prodConfig({ rate_limit_verify: 99 }) }] }),
      await run({ token, apply: true, authJsonText: p.text, confirm: "yes\n",
        responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4 }) }] }),
      await run({ token, apply: true, authJsonText: p.text, confirm: "yes\n",
        responses: [{}, {}, { status: 500 }, {}] }),
      await run({ token, apply: true, authJsonText: p.text, confirm: "yes\n",
        responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4, smtp_pass: "changed-" + randomFrom(LOWER, 8) }) }] }),
    ];
    for (const r of runs) expect(leakProblems(r.out, token, SECRET_STRINGS)).toEqual([]);
  });

  it("AC18 negative control: the secret search finds a planted field name and value", () => {
    const token = newToken();
    expect(leakProblems(`smtp_pass | ${SECRET_FIELDS.smtp_pass}`, token, SECRET_STRINGS).length).toBe(2);
  });
});

// =================================================================================================================
// E. Apply mode
// =================================================================================================================

describe("E. apply mode (AC19-AC23)", () => {
  const p = pendingAuth({ rate_limit_verify: 4 });
  const p2 = pendingAuth({ rate_limit_verify: 4, mailer_otp_length: 8 });

  it("AC19: shows only the pending keys as current -> new, the at-target count, then asks for yes", async () => {
    const r = await run({ apply: true, authJsonText: p2.text, confirm: EOF, responses: [{}] });
    const i = r.lines.indexOf("key | unit | current -> new");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(r.lines.slice(i + 1, i + 3)).toEqual([
      `rate_limit_verify | ${entry(p2.managed, "rate_limit_verify").unit} | 5 -> 4`,
      "mailer_otp_length | characters | 6 -> 8",
    ]);
    expect(r.lines).toContain("14 key(s) already at target");
    expect(r.out).toContain(`${T.confirm(2)} `);
    expect(r.out).not.toMatch(/rate_limit_otp \| .* -> /);
  });

  it.each([
    ["y", "y\n"], ["YES", "YES\n"], ["empty", "\n"], ["yes with a space", "yes \n"], ["a leading space", " yes\n"],
    ["yess", "yess\n"], ["end of input", EOF],
  ] as [string, Input][])("AC19: answer %s aborts: no PATCH, exit 1", async (_c, confirm) => {
    const r = await run({ apply: true, authJsonText: p.text, confirm, responses: [{}] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain(T.aborted);
    expect(methods(r)).toEqual(["GET"]);
  });

  it.each([["yes\n"], ["yes\r\n"], ["yes\r"]])("AC19: exactly yes (line end %j) continues", async (confirm) => {
    const r = await run({ apply: true, authJsonText: p.text, confirm, responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4 }) }] });
    expect(r.code).toBe(0);
    expect(methods(r)).toEqual(["GET", "GET", "PATCH", "GET"]);
  });

  it("AC19: apply without a terminal refuses before the token and the GET (yes can't be piped)", async () => {
    const token = newToken();
    const r = await run({ token, apply: true, authJsonText: p.text, envToken: token, tty: false, confirm: "yes\n" });
    expect(r.code).toBe(1);
    expect(r.out.trim()).toBe(T.applyTerminal);
    expect(r.calls).toEqual([]);
    const s = spawnScript(["--project-ref", REF, "--apply"], { SUPABASE_ACCESS_TOKEN: token });
    expect(s.code).toBe(1);
    expect(s.out.trim()).toBe(T.applyTerminal);
  });

  it.each([["--yes"], ["-y"], ["--force"], ["--no-confirm"], ["--confirm=yes"]])("AC19: no flag skips the question (%s exits 2)", async (flag) => {
    const r = await run({ args: ["--project-ref", REF, "--apply", flag] });
    expect(r.code).toBe(2);
    expect(r.calls).toEqual([]);
  });

  it("AC20: after yes, GET, GET, one PATCH with exactly the pending keys, GET; before -> after OK; exit 0", async () => {
    const r = await run({ apply: true, authJsonText: p2.text, confirm: "yes\n",
      responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4, mailer_otp_length: 8 }) }] });
    expect(r.code).toBe(0);
    expect(methods(r)).toEqual(["GET", "GET", "PATCH", "GET"]);
    expect(r.calls[2].body).toStrictEqual({ rate_limit_verify: 4, mailer_otp_length: 8 });
    expect(r.calls[2].init.headers["Content-Type"]).toBe("application/json");
    expect(r.lines).toContain("key | unit | before -> after | result");
    for (const e of p2.managed) {
      const before = e.key === "rate_limit_verify" ? 5 : e.key === "mailer_otp_length" ? 6 : e.target;
      expect(r.lines).toContain(`${e.key} | ${e.unit} | ${JSON.stringify(before)} -> ${JSON.stringify(e.target)} | OK`);
    }
    expect(r.lines).toContain(T.others(0));
    expect(r.out).not.toContain("FAILED");
    expect(blockOf(r)).toContain("- result: applied");
  });

  it("AC20: the PATCH body never holds an at-target, not-managed or unknown key", async () => {
    const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n",
      responses: [{ body: prodConfig({ qa4f_unknown_key: 1 }) }, { body: prodConfig({ qa4f_unknown_key: 1 }) }, {},
        { body: prodConfig({ rate_limit_verify: 4, qa4f_unknown_key: 1 }) }] });
    expect(r.code).toBe(0);
    expect(Object.keys(r.calls[2].body!)).toEqual(["rate_limit_verify"]);
  });

  it("AC21: PATCH non-2xx: still one re-read, FAILED line, before/after table, block FAILED, exit 1, no retry", async () => {
    const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n", responses: [{}, {}, { status: 500, raw: "oops" }, {}] });
    expect(r.code).toBe(1);
    expect(methods(r)).toEqual(["GET", "GET", "PATCH", "GET"]);
    expect(r.out).toContain("FAILED: the Management API answered HTTP 500");
    expect(r.lines).toContain(T.failedKeys(1));
    expect(r.lines).toContain(`rate_limit_verify | ${entry(p.managed, "rate_limit_verify").unit} | 5 -> 5 | NOT AT TARGET`);
    expect(blockOf(r)).toContain("- result: FAILED");
  });

  it("AC21: PATCH 403 says 'allowed to change auth settings'", async () => {
    const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n", responses: [{}, {}, { status: 403 }, {}] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain(T.refused(403, "change"));
  });

  it("AC21: PATCH 2xx but the re-read shows a key not at target: FAILED, exit 1", async () => {
    const r = await run({ apply: true, authJsonText: p2.text, confirm: "yes\n",
      responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4 }) }] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain(T.failedKeys(1));
    expect(r.lines).toContain("mailer_otp_length | characters | 6 -> 6 | NOT AT TARGET");
    expect(blockOf(r)).toContain("- result: FAILED");
    expect(methods(r)).toEqual(["GET", "GET", "PATCH", "GET"]);
  });

  it("AC22: apply with every key at target: Nothing to change., no question, no PATCH, block, exit 0", async () => {
    const r = await run({ apply: true, confirm: "yes\n", responses: [{}] });
    expect(r.code).toBe(0);
    expect(methods(r)).toEqual(["GET"]);
    expect(r.lines).toContain(T.nothing);
    expect(r.out).not.toContain("Type yes");
    expect(blockOf(r)).toContain("- result: no change");
  });

  it("AC23: the script never reads config.toml; it reads only auth.json, the CLI package.json and itself", async () => {
    const r = await run({ inject: false, responses: [{}] });
    expect(r.code).toBe(0);
    const read = vi.mocked(fs.readFileSync).mock.calls.map((c) => {
      const a = c[0];
      return a instanceof URL ? fileURLToPath(a) : String(a);
    });
    const real = (x: string) => fs.realpathSync(x);
    expect(new Set(read.map(real))).toEqual(new Set([AUTH_JSON, CLI_PKG, SCRIPT].map(real)));
    expect(read.some((x) => x.includes("config.toml"))).toBe(false);
  });
});

// =================================================================================================================
// F. Output for the decision file
// =================================================================================================================

describe("F. decision block and plain errors (AC24, AC25)", () => {
  it("AC24: the block is last and holds time, mode, result, CLI version, auth.json hash and the 16-row table", async () => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    for (const [apply, text, responses, result] of [
      [false, AUTH_TEXT, [{}], "no change"],
      [false, p.text, [{}], "pending"],
      [true, p.text, [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4 }) }], "applied"],
    ] as [boolean, string, Resp[], string][]) {
      const r = await run({ apply, authJsonText: text, confirm: "yes\n", responses });
      const b = blockOf(r);
      expect(b[0]).toBe(T.blockStart);
      expect(b).toContain("- time: 2026-12-03 10:11:12 UTC");
      expect(b).toContain(`- mode: ${apply ? "apply" : "check"}`);
      expect(b).toContain(`- result: ${result}`);
      expect(b).toContain("- cli_version: 3.2.0");
      expect(b).toContain(`- auth.json sha256: ${createHash("sha256").update(text).digest("hex").slice(0, 12)}`);
      expect(b).toContain("| key | unit | before | after |");
      const rows = b.filter((l) => /^\| [a-z0-9_]+ \| /.test(l) && !l.startsWith("| key |"));
      expect(rows.map((l) => l.split(" | ")[0].slice(2))).toEqual(AUTH.managed.map((e) => e.key));
      if (result === "applied") expect(b).toContain(`| rate_limit_verify | ${entry(p.managed, "rate_limit_verify").unit} | 5 | 4 |`);
      const blockText = b.join("\n");
      expect(blockText).not.toMatch(/supabase\.com|https?:|api\./);
      expect(leakProblems(blockText, r.token, [REF, ...SECRET_STRINGS])).toEqual([]);
    }
  });

  it.each([
    [401, "read"], [403, "read"],
  ])("AC25: HTTP %i on the read says the token was refused (allowed to %s)", async (code, verb) => {
    const r = await run({ responses: [{ status: code as number }] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain(T.refused(code as number, verb as string));
  });

  it.each([
    [404, "FAILED: project not found (HTTP 404): check --project-ref"],
    [429, "FAILED: rate limited by the Management API (HTTP 429): wait a minute"],
    [500, "FAILED: the Management API answered HTTP 500"],
    [502, "FAILED: the Management API answered HTTP 502"],
  ])("AC25: HTTP %i -> %s, exit 1", async (code, text) => {
    const r = await run({ responses: [{ status: code as number, raw: "<h1>gateway body QA4F</h1>" }] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain(text);
    expect(r.out).not.toContain("QA4F");
    expect(r.out).not.toContain(T.blockStart);
  });

  it.each([
    ["a network error", { throws: new TypeError("fetch failed QA4F-body") }],
    ["a non-JSON body", { raw: "<html>QA4F-body</html>" }],
    ["a JSON array", { raw: "[1,2,3]" }],
    ["a JSON string", { raw: '"QA4F-body"' }],
    ["a body that can't be read", { textThrows: new Error("QA4F-body") }],
  ] as [string, Resp][])("AC25: %s is a short FAILED line without the body, exit 1", async (_c, resp) => {
    const r = await run({ responses: [resp] });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^FAILED: [^\n]{5,80}$/m);
    expect(r.out).not.toContain("QA4F");
  });
});

// =================================================================================================================
// G. Docs, rules, no regression
// =================================================================================================================

describe("G. docs, rules, no regression (AC26-AC28)", () => {
  it("AC26: the header comment says who runs it, the modes and exit codes, ref and token, managed keys only, revoke, result", () => {
    const lines = SCRIPT_TEXT.split("\n");
    const firstCode = lines.findIndex((l, i) => i > 0 && l.trim() !== "" && !l.startsWith("//"));
    const top = lines.slice(0, firstCode).join("\n");
    expect(top.split("\n").length).toBeGreaterThan(20);
    for (const re of [
      /the person, on their own\s+(\/\/\s*)?computer/i,
      /never an agent/i,
      /never CI/i,
      /--check/,
      /--apply/,
      /check mode/i,
      /0 ok/,
      /1 refused/,
      /2 usage/,
      /3 changes pending/,
      /--project-ref/,
      /hidden prompt/,
      /SUPABASE_ACCESS_TOKEN/,
      /only the managed keys/i,
      /revoke/i,
      /tasks\/decisions\//,
      /After merge/,
    ])
      expect(top, String(re)).toMatch(re);
  });

  const RULES = readLF(join(ROOT, "rules", "database-and-deploy.md"));
  it("AC27: rule 4 allows the person's read-only SELECTs and names prod-auth.mjs --apply with a reviewed auth.json", () => {
    const rule4 = RULES.split("\n").find((l) => l.startsWith("| 4 |"))!;
    expect(rule4).toContain("The person (never an agent) may run read-only verification `SELECT`s against production");
    expect(rule4).toContain(
      "Production auth settings change only through the person running `scripts/prod-auth.mjs --apply` with a reviewed `supabase/production/auth.json`",
    );
    const row = RULES.split("\n").find((l) => l.startsWith("| Auth emails, rate limits, CAPTCHA |"))!;
    const hosted = row.split(" | ")[1];
    expect(hosted).toContain("`supabase/production/auth.json`");
    expect(hosted).toContain("`scripts/prod-auth.mjs`");
    expect(hosted).toMatch(/Supabase dashboard/);
    expect(hosted).toContain("custom SMTP is mandatory for real users");
  });

  // Task 4ia: AC27 and the AC28 branch check moved to pilot-history-prod-auth.test.ts (task 4f's own change).

  it("AC28: no token-, JWT- or key-shaped literal in auth.json or this test file (gitleaks would flag it)", () => {
    const self = readLF(join(ROOT, "tests", "integration", "prod-auth.test.ts"));
    const scan = (t: string) => [
      ...(/sbp_(oauth_|v0_)?[a-f0-9]{40}/.test(t) ? ["token"] : []),
      ...(/eyJ[A-Za-z0-9_-]{10,}\.eyJ/.test(t) ? ["JWT"] : []),
      ...(/-----BEGIN [A-Z ]*PRIVATE KEY/.test(t) ? ["private key"] : []),
    ];
    expect(scan(self)).toEqual([]);
    expect(scan(AUTH_TEXT)).toEqual([]);
    expect(scan(`x ${newToken()} y`)).toEqual(["token"]); // negative control
  });
});

// =================================================================================================================
// I. Added by security
// =================================================================================================================

describe("I. added by security (AC33-AC41)", () => {
  const NODE_CASES: [string, Record<string, string>, string[], string][] = [
    ["NODE_DEBUG", { NODE_DEBUG: "http,fetch,QA4FVAL" }, [], "NODE_DEBUG"],
    ["NODE_OPTIONS", { NODE_OPTIONS: "--require ./QA4FVAL.js" }, [], "NODE_OPTIONS"],
    ["NODE_TLS_REJECT_UNAUTHORIZED=0", { NODE_TLS_REJECT_UNAUTHORIZED: "0" }, [], "NODE_TLS_REJECT_UNAUTHORIZED"],
    ["NODE_TLS_REJECT_UNAUTHORIZED empty", { NODE_TLS_REJECT_UNAUTHORIZED: "" }, [], "NODE_TLS_REJECT_UNAUTHORIZED"],
    ["execArgv", {}, ["--inspect=127.0.0.1:9229"], "execArgv"],
    ["several", { NODE_DEBUG: "QA4FVAL", NODE_OPTIONS: "QA4FVAL" }, ["--require=QA4FVAL"], "NODE_DEBUG, NODE_OPTIONS, execArgv"],
  ];
  it.each(NODE_CASES)("AC33: %s refuses, naming it without its value, before the token", async (_c, env, execArgv, names) => {
    const token = newToken();
    const withTok = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v === "" ? "" : `${v} ${token}`]));
    const ea = execArgv.map((a) => `${a}${token}`);
    for (const e of [withTok, { ...withTok, SUPABASE_ACCESS_TOKEN: token }]) {
      const r = await run({ token, env: e, execArgv: ea });
      expect(r.code).toBe(1);
      expect(r.out.trim()).toBe(T.node(names));
      expect(r.out).not.toContain("QA4FVAL");
      expect(r.out).not.toContain("127.0.0.1");
      expect(r.raw).not.toHaveBeenCalled();
      expect(r.calls).toEqual([]);
    }
  });

  it("AC33 negative controls: NODE_TLS_REJECT_UNAUTHORIZED=1, empty NODE_DEBUG/NODE_OPTIONS and no flags pass", async () => {
    const r = await run({ env: { NODE_TLS_REJECT_UNAUTHORIZED: "1", NODE_DEBUG: "", NODE_OPTIONS: "" }, responses: [{}] });
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("REFUSED");
  });

  it("AC33 (CLI entry): node flags (execArgv) and NODE_DEBUG are refused", () => {
    const token = newToken();
    const s = spawnNode(["--no-warnings", SCRIPT, "--project-ref", REF], cleanEnv({ SUPABASE_ACCESS_TOKEN: token }));
    expect(s.code).toBe(1);
    expect(s.out.trim()).toBe(T.node("execArgv"));
    const s2 = spawnScript(["--project-ref", REF], { NODE_DEBUG: "qa4fval", SUPABASE_ACCESS_TOKEN: token });
    expect(s2.code).toBe(1);
    expect(s2.out).toContain(T.node("NODE_DEBUG"));
    expect(s2.out).not.toContain("qa4fval");
    expect(leakProblems(s.out + s2.out, token)).toEqual([]);
  });

  const jwtLike = () =>
    [{ alg: "HS256", typ: "JWT" }, { role: "service_role", ref: newRef() }]
      .map((o) => Buffer.from(JSON.stringify(o)).toString("base64url"))
      .join(".") + "." + randomBytes(32).toString("base64url");
  const FORMAT: [string, () => string][] = [
    ["a JWT-shaped service key", jwtLike],
    ["a database password", () => randomFrom(LOWER + "ABCDEFGH0123456789", 32)],
    ["sbp_ + 39 hex", () => newToken().slice(0, -1)],
    ["sbp_ + 41 hex", () => newToken() + "a"],
    ["upper-case hex", () => "sbp_" + randomBytes(20).toString("hex").toUpperCase()],
    ["another prefix", () => "sbx_" + randomBytes(20).toString("hex")],
    ["a non-hex letter", () => newToken().slice(0, -1) + "g"],
  ];
  it.each(FORMAT)("AC34: %s (prompt and env var) is refused, never sent, never shown", async (_c, make) => {
    const secret = make();
    for (const viaEnv of [false, true]) {
      const r = await run(viaEnv ? { envToken: secret, tty: false } : { tokenInput: `${secret}\r` });
      expect(r.code).toBe(1);
      expect(r.out).toContain(T.tokenFormat);
      expect(r.calls).toEqual([]);
      expect(leakProblems(r.out, secret)).toEqual([]);
    }
  });

  it.each([
    ["sbp_ + 40 hex", () => newToken()],
    ["sbp_oauth_ + 40 hex", () => "sbp_oauth_" + randomBytes(20).toString("hex")],
    ["sbp_v0_ + 40 hex", () => "sbp_v0_" + randomBytes(20).toString("hex")],
  ])("AC34 negative control: %s is accepted (prompt and env var with a line end)", async (_c, make) => {
    const token = make();
    const a = await run({ token, tokenInput: `${token}\r`, responses: [{}] });
    expect(a.code).toBe(0);
    for (const end of ["\n", "\r\n"]) {
      const b = await run({ token, envToken: token + end, tty: false, responses: [{}] });
      expect(b.code).toBe(0);
      expect(b.calls[0].init.headers.Authorization).toBe(`Bearer ${token}`);
    }
  });

  it("AC35: every request asserts origin and path; a bad ref never reaches fetch", async () => {
    const token = newToken();
    const f = vi.fn();
    for (const ref of ["../../evil", `${REF}?x=1`, `${REF}#x`, `evil.com/${REF}`, `${REF}@evil.com`]) {
      const res = await P.apiRequest(f as unknown as FetchLike, { ref, token, method: "GET" });
      expect(res.ok).toBe(false);
    }
    const res2 = await P.apiRequest(f as unknown as FetchLike, { ref: REF, token, method: "DELETE" });
    expect(res2.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
    expect(SCRIPT_TEXT.match(/fetchImpl\(/g)).toHaveLength(1); // one function sends every request
  });

  it("AC35: a 302 with Location is FAILED, not followed, exit 1", async () => {
    const r = await run({ responses: [{ status: 302, raw: "Location: https://evil.example/x" }] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain("FAILED: unexpected redirect (HTTP 302), not followed");
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].init.redirect).toBe("error");
    expect(r.out).not.toContain("evil");
  });

  it("AC35: a redirect error and a timeout are FAILED, exit 1, no retry", async () => {
    const redirErr = new TypeError("fetch failed");
    (redirErr as Error & { cause?: unknown }).cause = new Error("unexpected redirect");
    const r = await run({ responses: [{ throws: redirErr }] });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^FAILED: /m);
    expect(r.calls).toHaveLength(1);
    const t = await run({ timeoutMs: 20, responses: [{ hang: true }] });
    expect(t.code).toBe(1);
    expect(t.lines).toContain("FAILED: no answer within 30 s (timed out)");
    expect(t.calls).toHaveLength(1);
  });

  it("AC35: a thrown error whose message, stack and cause hold the token (cause: a Request) leaks nothing", async () => {
    const token = newToken();
    class LeakyError extends Error {}
    const e = new LeakyError(`boom ${token}`);
    e.stack = `LeakyError: boom ${token}\n    at Bearer ${token}`;
    (e as Error & { cause?: unknown }).cause = new Request(ENDPOINT, { headers: { Authorization: `Bearer ${token}` } });
    const r = await run({ token, responses: [{ throws: e }] });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/^FAILED: /m);
    expect(r.out).not.toMatch(/LeakyError|boom|stack|cause|Request/);
  });

  it("AC35: an internal throw is 'FAILED: unexpected error (<name>)' only; echo is restored", async () => {
    const token = newToken();
    class LeakyError extends Error {}
    const r = await run({
      token,
      responses: [{}],
      now: () => {
        throw new LeakyError(`clock ${token}`);
      },
    });
    expect(r.code).toBe(1);
    expect(r.lines).toContain("FAILED: unexpected error (LeakyError)");
    expect(r.out).not.toContain("clock");
    expect(r.raw.mock.calls.at(-1)).toEqual([false]);
  });

  it("AC35: Ctrl+C at the hidden prompt aborts, sends nothing, and restores echo", async () => {
    const r = await run({ tokenInput: "sbp_12\u0003" });
    expect(r.code).toBe(1);
    expect(r.lines).toContain(T.aborted);
    expect(r.calls).toEqual([]);
    expect(r.raw.mock.calls).toEqual([[true], [false]]);
  });

  it("AC35: echo is restored after a failed request and after a refusal", async () => {
    for (const o of [{ responses: [{ status: 500 }] }, { responses: [{ body: prodConfig({ rate_limit_verify: 9 }) }] }]) {
      const r = await run(o);
      expect(r.code).toBe(1);
      expect(r.raw.mock.calls.at(-1)).toEqual([false]);
      expect(r.raw.mock.calls.filter((c) => c[0] === true)).toHaveLength(1);
    }
  });

  it.each([["uncaught"], ["rejection"]])("AC35 (CLI entry): an %s error holding the token prints only its name, exit 1", (mode) => {
    const token = newToken();
    const s = spawnNode([wrapper(), "--project-ref", REF], cleanEnv({ SUPABASE_ACCESS_TOKEN: token, QA4F_MODE: mode, QA4F_ENDPOINT: ENDPOINT }));
    expect(s.code).toBe(1);
    expect(s.out).toContain("FAILED: unexpected error (LeakyError)");
    expect(s.out).not.toMatch(/boom|Bearer|\n\s+at |cause|headers/);
    expect(leakProblems(s.out, token, [REF])).toEqual([]);
    expect(s.filesAfter).toEqual(s.filesBefore);
  });

  // AC36: the threat model T5 table (weakest allowed target per key).
  const T5: Record<string, { min?: number; max?: number; only?: Json[] }> = {
    rate_limit_sms_sent: { min: 1, max: 30 },
    rate_limit_anonymous_users: { min: 1, max: 30 },
    rate_limit_token_refresh: { min: 1, max: 150 },
    rate_limit_otp: { min: 1, max: 10 },
    rate_limit_verify: { min: 1, max: 5 },
    rate_limit_web3: { min: 1, max: 30 },
    password_min_length: { min: 12, max: 72 },
    password_hibp_enabled: { only: [true] },
    mailer_autoconfirm: { only: [false] },
    security_update_password_require_reauthentication: { only: [true] },
    mailer_otp_exp: { min: 60, max: 900 },
    mailer_otp_length: { min: 6, max: 10 },
    external_anonymous_users_enabled: { only: [false] },
    security_manual_linking_enabled: { only: [false] },
    external_phone_enabled: { only: [false] },
  };
  const setTarget = (key: string, v: Json) =>
    authWith((a) => {
      const e = entry(a.managed, key);
      e.target = v;
      e.expected = v;
    });

  it("AC36: the script's allowlist is exactly the 16 keys of AC2, with the T5 bounds", () => {
    expect(Object.keys(P.ALLOWED_KEYS).sort()).toEqual(AC2.map((r) => r[0]).sort());
    for (const [key, b] of Object.entries(T5)) {
      const s = P.ALLOWED_KEYS[key];
      if (b.only) expect(s.oneOf, key).toEqual(b.only);
      else expect([s.min, s.max], key).toEqual([b.min, b.max]);
    }
    expect(Object.isFrozen(P.ALLOWED_KEYS)).toBe(true);
  });

  const EDGES: [string, Json, boolean][] = [];
  for (const [key, b] of Object.entries(T5)) {
    if (b.only) {
      EDGES.push([key, b.only[0], true], [key, !b.only[0], false]);
    } else {
      // the allowed edges pass; one step weaker refuses (higher for limits and OTP expiry, lower for lengths)
      EDGES.push([key, b.min!, true], [key, b.max!, true], [key, b.max! + 1, false], [key, b.min! - 1, false]);
    }
  }
  EDGES.push(["rate_limit_verify", 4.5, false], ["password_required_characters", "abc", false]);
  for (const s of Object.values(P.PASSWORD_SETS)) EDGES.push(["password_required_characters", s, true]);
  it.each(EDGES)("AC36: %s target %j allowed=%s", (key, v, ok) => {
    const res = P.validateAuthFile(setTarget(key, v));
    if (ok) expect(res.error, `${key}=${JSON.stringify(v)}`).toBeUndefined();
    else if (typeof v === "number" && !Number.isInteger(v)) expect(res.error).toMatch(new RegExp(`^${key} target `));
    else expect(res.error).toBe(`${key} target is weaker than allowed`);
  });

  it.each([["hook_custom_access_token_uri"], ["hook_send_email_uri"], ["smtp_host"], ["site_url"], ["jwt_exp"], ["qa4f_unknown_key"]])(
    "AC36: %s in the managed list is refused before any request (main)",
    async (key) => {
      const r = await run({ authJsonText: authWith((a) => a.managed.push({ key, expected: "x", target: "x", unit: "x" } as Entry)) });
      expect(r.code).toBe(1);
      expect(r.out.trim()).toBe(T.fileBad(`${key} is not allowed`));
      expect(r.calls).toEqual([]);
      expect(r.raw).not.toHaveBeenCalled();
    },
  );

  it("AC36: a weaker target refuses in main too (rate_limit_verify 1000, autoconfirm on)", async () => {
    for (const [k, v] of [["rate_limit_verify", 1000], ["mailer_autoconfirm", true]] as [string, Json][]) {
      const r = await run({ authJsonText: authWith((a) => (entry(a.managed, k).target = v)) });
      expect(r.code).toBe(1);
      expect(r.out.trim()).toBe(T.fileBad(`${k} target is weaker than allowed`));
      expect(r.calls).toEqual([]);
    }
  });

  it("AC37: production changed between the first GET and yes: REFUSED, no PATCH, exit 1", async () => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    for (const second of [{ rate_limit_otp: 9 }, { rate_limit_verify: 3 }, { rate_limit_web3: undefined }]) {
      const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n", responses: [{}, { body: prodConfig(second) }] });
      expect(r.code).toBe(1);
      expect(methods(r)).toEqual(["GET", "GET"]);
      expect(r.lines).toContain(T.changed);
    }
  });

  it("AC37: the second GET failing is FAILED with no PATCH", async () => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n", responses: [{}, { status: 500 }] });
    expect(r.code).toBe(1);
    expect(methods(r)).toEqual(["GET", "GET"]);
  });

  it("AC38: a non-managed field changed during the run: only a count, result FAILED, exit 1", async () => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    const newSecret = "rotated-" + randomFrom(LOWER, 12);
    const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n",
      responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4, smtp_pass: newSecret, qa4f_new_field: "QA4Fnew" }) }] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain(T.others(2));
    expect(r.out).not.toContain(newSecret);
    expect(r.out).not.toContain("qa4f_new_field");
    expect(r.out).not.toContain("QA4Fnew");
    expect(blockOf(r)).toContain("- result: FAILED");
  });

  it.each([
    ["500", { status: 500 }],
    ["429", { status: 429 }],
    ["a network error", { throws: new TypeError("fetch failed") }],
    ["a timeout", { hang: true }],
  ] as [string, Resp][])("AC38: the re-read after the PATCH fails (%s): after unknown, state unknown, FAILED, no retry", async (_c, fail) => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n", timeoutMs: 20, responses: [{}, {}, {}, fail] });
    expect(r.code).toBe(1);
    expect(methods(r)).toEqual(["GET", "GET", "PATCH", "GET"]);
    expect(r.lines).toContain(T.unknown);
    const b = blockOf(r);
    expect(b).toContain("- result: FAILED");
    const rows = b.filter((l) => /^\| [a-z0-9_]+ \| /.test(l) && !l.startsWith("| key |"));
    expect(rows).toHaveLength(16);
    for (const l of rows) expect(l.endsWith("| unknown |"), l).toBe(true);
  });

  it("AC38: a PATCH that times out, then a failing re-read: state unknown, FAILED", async () => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    const r = await run({ apply: true, authJsonText: p.text, confirm: "yes\n", timeoutMs: 20,
      responses: [{}, {}, { hang: true }, { hang: true }] });
    expect(r.code).toBe(1);
    expect(r.lines).toContain("FAILED: no answer within 30 s (timed out)");
    expect(r.lines).toContain(T.unknown);
    expect(blockOf(r)).toContain("- result: FAILED");
  });

  it("AC39: the block holds the script's sha256 (12 hex) and no path, user or computer name", async () => {
    const r = await run({ inject: false, responses: [{}] });
    const b = blockOf(r).join("\n");
    const scriptSha = createHash("sha256").update(fs.readFileSync(SCRIPT) as Buffer).digest("hex").slice(0, 12);
    expect(b).toContain(`- prod-auth.mjs sha256: ${scriptSha}`);
    expect(b).toContain(`- auth.json sha256: ${createHash("sha256").update(FILE_TEXT).digest("hex").slice(0, 12)}`);
    const injected = await run({ scriptBytes: Buffer.from("qa4f script bytes"), responses: [{}] });
    expect(blockOf(injected)).toContain(`- prod-auth.mjs sha256: ${createHash("sha256").update("qa4f script bytes").digest("hex").slice(0, 12)}`);
    expect(b).not.toContain(ROOT);
    expect(b).not.toContain(homedir());
    expect(b).not.toMatch(/[A-Za-z]:\\|\/home\/|\/Users\/|\/root\b|file:/);
    const word = (s: string) => new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    const user = userInfo().username;
    if (user.length >= 3) expect(b).not.toMatch(word(user));
    if (hostname().length >= 3) expect(b).not.toMatch(word(hostname()));
  });

  it("AC40: every import is node:, nothing from node_modules is loaded, files are located from import.meta.url", () => {
    const specs = [...SCRIPT_TEXT.matchAll(/^\s*import\s[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
    expect(specs.length).toBeGreaterThan(0);
    for (const s of specs) expect(s.startsWith("node:"), s).toBe(true);
    expect(SCRIPT_TEXT).not.toMatch(/\bimport\(|\brequire\(|createRequire/);
    expect(SCRIPT_TEXT).toContain('new URL("../supabase/production/auth.json", import.meta.url)');
    expect(SCRIPT_TEXT).toContain('new URL("../node_modules/supabase/package.json", import.meta.url)');
    expect(SCRIPT_TEXT).not.toMatch(/process\.cwd\(\)|\bargv\b.*auth\.json/);
  });

  it("AC40 negative control: the import check flags a non-node: specifier", () => {
    const bad = `import x from "supabase";\nimport { a } from "node:fs";`;
    const specs = [...bad.matchAll(/^\s*import\s[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
    expect(specs.filter((s) => !s.startsWith("node:"))).toEqual(["supabase"]);
  });

  it("AC40 (CLI entry): a decoy auth.json and CLI package in the working directory are not used", () => {
    const cwd = tempDir("qa4f-decoy-");
    fs.mkdirSync(join(cwd, "supabase", "production"), { recursive: true });
    fs.writeFileSync(join(cwd, "supabase", "production", "auth.json"), "{decoy");
    fs.mkdirSync(join(cwd, "node_modules", "supabase"), { recursive: true });
    fs.writeFileSync(join(cwd, "node_modules", "supabase", "package.json"), JSON.stringify({ version: "9.9.9" }));
    fs.mkdirSync(join(cwd, "scripts"));
    const token = newToken();
    const s = spawnNode([wrapper(), "--project-ref", REF],
      cleanEnv({ SUPABASE_ACCESS_TOKEN: token, QA4F_MODE: "ok", QA4F_ENDPOINT: ENDPOINT, QA4F_BODY: JSON.stringify(prodConfig()) }), cwd);
    expect(s.out).not.toContain("REFUSED");
    expect(s.code).toBe(0);
    expect(s.out).toContain(T.noChange);
    expect(s.out).toContain(`- auth.json sha256: ${createHash("sha256").update(FILE_TEXT).digest("hex").slice(0, 12)}`);
    expect(s.out.trimEnd().split("\n").at(-1)).toBe(T.blockEnd);
    expect(s.filesAfter).toEqual(s.filesBefore);
    expect(leakProblems(s.out, token, [REF, ...SECRET_STRINGS])).toEqual([]);
  });

  it("AC41: env token: the env reminder comes right before the block (success)", async () => {
    const token = newToken();
    const r = await run({ token, envToken: token, tty: false, responses: [{}] });
    const lines = r.out.replace(/\n$/, "").split("\n");
    expect(lines[lines.indexOf(T.blockStart) - 1]).toBe(T.revokeEnv);
    expect(lines.filter((l) => l === T.revokeEnv)).toHaveLength(1);
  });

  it("AC41: prompt token: the prompt reminder comes right before the block (check, apply, nothing to change)", async () => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    for (const o of [
      { responses: [{}] },
      { apply: true, responses: [{}] },
      { apply: true, authJsonText: p.text, confirm: "yes\n" as Input, responses: [{}, {}, {}, { body: prodConfig({ rate_limit_verify: 4 }) }] },
      { apply: true, authJsonText: p.text, confirm: "yes\n" as Input, responses: [{}, {}, {}, { status: 500 }] },
    ] as RunOpts[]) {
      const r = await run(o);
      const lines = r.out.replace(/\n$/, "").split("\n");
      expect(lines[lines.indexOf(T.blockStart) - 1]).toBe(T.revokePrompt);
      expect(r.out).not.toContain(T.revokeEnv);
    }
  });

  it("AC41: on refusals and failures after the token was read, the reminder is the last line", async () => {
    const p = pendingAuth({ rate_limit_verify: 4 });
    const cases: [RunOpts, string][] = [
      [{ tokenInput: "\r" }, T.revokePrompt],
      [{ tokenInput: "nope\r" }, T.revokePrompt],
      [{ envToken: "x y", tty: false }, T.revokeEnv],
      [{ envToken: "sbp_nope", tty: false }, T.revokeEnv],
      [{ responses: [{ status: 401 }] }, T.revokePrompt],
      [{ responses: [{ throws: new TypeError("x") }] }, T.revokePrompt],
      [{ responses: [{ body: prodConfig({ rate_limit_verify: 9 }) }] }, T.revokePrompt],
      [{ apply: true, authJsonText: p.text, confirm: "no\n", responses: [{}] }, T.revokePrompt],
      [{ apply: true, authJsonText: p.text, confirm: "yes\n", responses: [{}, { body: prodConfig({ rate_limit_otp: 9 }) }] }, T.revokePrompt],
      [{ apply: true, authJsonText: p.text, envToken: newToken(), confirm: "yes\n", responses: [{}, { status: 500 }] }, T.revokeEnv],
    ];
    for (const [o, want] of cases) {
      const r = await run(o);
      expect(r.code).toBe(1);
      expect(lastLine(r), JSON.stringify(o.responses ?? o.tokenInput ?? o.envToken)).toBe(want);
    }
  });

  // The CLI entry's own exits (crash handlers, SIGINT) happen after the token was read too.
  it.each([["uncaught"], ["rejection"]])("AC41 (CLI entry): after an %s error once the token was read, the reminder is the last line", (mode) => {
    const token = newToken();
    const s = spawnNode([wrapper(), "--project-ref", REF], cleanEnv({ SUPABASE_ACCESS_TOKEN: token, QA4F_MODE: mode, QA4F_ENDPOINT: ENDPOINT }));
    expect(s.code).toBe(1);
    expect(s.out).toContain(T.fromEnv);
    expect(s.out).toContain("FAILED: unexpected error (LeakyError)");
    expect(s.out.trimEnd().split("\n").at(-1)).toBe(T.revokeEnv);
  });

  it.skipIf(process.platform === "win32")("AC41 + AC35 (CLI entry): Ctrl+C (SIGINT) while the request is pending: Aborted, then the reminder last", async () => {
    const token = newToken();
    const r = await interruptWhileWaiting(cleanEnv({ SUPABASE_ACCESS_TOKEN: token, QA4F_MODE: "hang", QA4F_ENDPOINT: ENDPOINT }));
    expect(r.code).toBe(1);
    expect(r.out).toContain(T.fromEnv);
    expect(r.out).toContain(T.aborted);
    expect(leakProblems(r.out, token, [REF])).toEqual([]);
    expect(r.out.trimEnd().split("\n").at(-1)).toBe(T.revokeEnv);
  });

  it("AC41: no reminder when no token was read (agent guard, usage error, file error)", async () => {
    for (const o of [
      { env: { CI: "1" }, envToken: newToken() },
      { args: ["--project-ref", "x"], envToken: newToken() },
      { authJsonText: "{", envToken: newToken() },
    ] as RunOpts[]) {
      const r = await run(o);
      expect(r.out).not.toContain("Revoke the token");
    }
  });
});
