#!/usr/bin/env node
// prod-auth.mjs: production auth settings as code (task 4f; tasks/4f/TASK_BRIEF.md, specs/4f/threat-model.md).
//
// WHO RUNS IT: the person, on their own computer, in PowerShell or cmd (not Git Bash: it can't hide the input).
// Never an agent, never CI: the script refuses when CI, GITHUB_ACTIONS, AI_AGENT or CLAUDECODE is set (an accident
// guard, not a security boundary). Step-by-step instructions: tasks/4f/TASK_BRIEF.md, "After merge, the person's steps".
//
// WHAT IT DOES: compares the production auth settings (Supabase Management API, GET/PATCH
// /v1/projects/<ref>/config/auth) with supabase/production/auth.json. It reads and changes only the managed keys in
// that file (and only keys on the fixed allowlist below); every other setting stays in the dashboard. It never runs
// the Supabase CLI or `supabase config push`, never reads config.toml or a .env file, and writes no file.
//
// MODES:
//   node scripts/prod-auth.mjs --project-ref <ref>            check mode (default; same as --check): GET only
//   node scripts/prod-auth.mjs --project-ref <ref> --apply    apply mode: shows current -> new, asks you to type
//                                                             "yes", re-reads, sends one PATCH with only the pending
//                                                             keys, re-reads and prints before -> after
// EXIT CODES: 0 ok (all at target / applied), 1 refused, failed or aborted, 2 usage error, 3 changes pending (check).
//
// REF: --project-ref <ref>, the 20-letter project ref (Project Settings > General). Never printed.
// TOKEN: a Supabase personal access token (sbp_...). Paste it at the hidden prompt (preferred). The env var
// SUPABASE_ACCESS_TOKEN also works but stays in the window afterwards; never pass the token as an argument (refused).
// Make the token right before the run, with the fewest permissions and shortest expiry offered, and REVOKE IT RIGHT
// AFTER EACH RUN (Dashboard > Access Tokens), check runs included: even a read token reads project secrets.
//
// RESULT: every successful run ends with a block starting `<!-- prod-auth.mjs result -->`. Paste that text block
// (never a screenshot) to the orchestrator; it goes into a tasks/decisions/ file. It holds no token, ref, host or path.
//
// Changing ALLOWED_KEYS below (adding a key or loosening a bound) is a change to this protected file: it needs the
// person's framework-change-approved label (threat model T5, brief AC36).

import { readFileSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import process from "node:process";

// ---------- fixed constants (no flag or env var changes these; AC15, AC40) ----------

export const API_ORIGIN = "https://api.supabase.com";
export const REQUEST_TIMEOUT_MS = 30_000;
export const REF_PATTERN = /^[a-z]{20}$/;
export const TOKEN_PATTERN = /^sbp_(oauth_|v0_)?[a-f0-9]{40}$/; // the pinned CLI 3.2.0's own check (AC34)
export const AGENT_ENV_VARS = Object.freeze(["CI", "GITHUB_ACTIONS", "AI_AGENT", "CLAUDECODE"]);
export const EXIT = Object.freeze({ OK: 0, FAIL: 1, USAGE: 2, PENDING: 3 });

export const AUTH_JSON_URL = new URL("../supabase/production/auth.json", import.meta.url);
export const CLI_PACKAGE_JSON_URL = new URL("../node_modules/supabase/package.json", import.meta.url);
export const SCRIPT_URL = new URL(import.meta.url);

// Password character sets the pinned CLI 3.2.0 maps auth.password_requirements to (copied from the CLI binary).
export const PASSWORD_SETS = Object.freeze({
  letters_digits: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789",
  lower_upper_letters_digits: "abcdefghijklmnopqrstuvwxyz:ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789",
  lower_upper_letters_digits_symbols:
    "abcdefghijklmnopqrstuvwxyz:ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789:!@#$%^&*()_+-=[]{};'\\\\:\"|<>?,./`~",
});

// AC36 / threat model T5: the only keys this script may ever send, each with the weakest allowed target.
const int = (min, max) => Object.freeze({ type: "integer", min, max });
const only = (...values) => Object.freeze({ oneOf: Object.freeze(values) });
export const ALLOWED_KEYS = Object.freeze({
  rate_limit_sms_sent: int(1, 30),
  rate_limit_anonymous_users: int(1, 30),
  rate_limit_token_refresh: int(1, 150),
  rate_limit_otp: int(1, 10),
  rate_limit_verify: int(1, 5),
  rate_limit_web3: int(1, 30),
  password_min_length: int(12, 72),
  password_required_characters: only(...Object.values(PASSWORD_SETS)),
  password_hibp_enabled: only(true),
  mailer_autoconfirm: only(false),
  security_update_password_require_reauthentication: only(true),
  mailer_otp_exp: int(60, 900),
  mailer_otp_length: int(6, 10),
  external_anonymous_users_enabled: only(false),
  security_manual_linking_enabled: only(false),
  external_phone_enabled: only(false),
});

// ---------- exact output texts ----------

export const MSG = Object.freeze({
  usageRef: "usage error: --project-ref must be the 20-letter project ref (Project Settings > General)",
  usageUnknown: "usage error: unknown option or argument (not shown); allowed: --project-ref <ref>, --check, --apply, --help",
  usageBoth: "usage error: --check and --apply can't be used together",
  usageLine: "usage: node scripts/prod-auth.mjs --project-ref <ref> [--check | --apply]",
  refusedAgent: "REFUSED: prod-auth.mjs is run by the person on their own computer, not in CI or by an agent",
  refusedNode: (names) =>
    `REFUSED: Node settings that can expose the token are set (${names.join(", ")}); run it in a fresh window without them`,
  refusedFile: (reason) => `REFUSED: auth.json is not valid: ${reason}`,
  refusedCli: (installed, wanted) =>
    `REFUSED: Supabase CLI ${installed} is installed, auth.json units were checked against ${wanted}; re-check the units first`,
  refusedNoTerminalToken:
    "REFUSED: no terminal for a hidden prompt; run it in PowerShell or cmd, or set SUPABASE_ACCESS_TOKEN",
  refusedApplyTerminal: "REFUSED: --apply needs a terminal to confirm",
  refusedTokenShape: "REFUSED: the token is empty or has spaces or line breaks",
  refusedTokenFormat: "REFUSED: that is not a Supabase access token (sbp_...)",
  refusedUnexpected: (n) =>
    `REFUSED: production holds values nobody expected (${n} keys). Nothing was changed. Tell the orchestrator; don't edit auth.json to match.`,
  refusedChanged: "REFUSED: production changed while waiting for yes; nothing was changed",
  tokenFromEnv: "token: from SUPABASE_ACCESS_TOKEN",
  tokenPrompt: "Supabase access token (input hidden): ",
  confirmPrompt: (n) => `Type yes to change these ${n} keys in production: `,
  aborted: "Aborted. Nothing was changed.",
  noChangeCheck: "No change sent (check mode).",
  pendingCheck: (n) => `${n} change(s) pending; run with --apply to apply them.`,
  nothingToChange: "Nothing to change.",
  notManaged: (names) => `not managed by auth.json: ${names.join(", ")}`,
  alreadyAtTarget: (n) => `${n} key(s) already at target`,
  otherChanged: (n) => `other settings changed during the run: ${n}`,
  failedKeys: (n) => `FAILED: ${n} keys not at target`,
  stateUnknown: "production state unknown: run the check mode again before anything else",
  revokeEnv:
    "The token is still set in this window: close it, or run Remove-Item Env:SUPABASE_ACCESS_TOKEN (PowerShell) / set SUPABASE_ACCESS_TOKEN= (cmd). Revoke the token now.",
  revokePrompt: "Revoke the token now (Dashboard > Access Tokens).",
  blockStart: "<!-- prod-auth.mjs result -->",
  blockEnd: "<!-- end prod-auth.mjs result -->",
  unexpectedError: (name) => `FAILED: unexpected error (${name})`,
  interruptedAfterPatch: "FAILED: interrupted after the change was sent",
});

// AC25 / AC35: plain failure texts. `verb` is "read" (GET) or "change" (PATCH).
export function failureText(failure, verb) {
  switch (failure.kind) {
    case "http":
      if (failure.status === 401 || failure.status === 403)
        return `FAILED: the token was refused (HTTP ${failure.status}): check that it is valid, not expired, and allowed to ${verb} auth settings`;
      if (failure.status === 404) return "FAILED: project not found (HTTP 404): check --project-ref";
      if (failure.status === 429) return "FAILED: rate limited by the Management API (HTTP 429): wait a minute";
      if (failure.status >= 300 && failure.status < 400)
        return `FAILED: unexpected redirect (HTTP ${failure.status}), not followed`;
      return `FAILED: the Management API answered HTTP ${failure.status}`;
    case "timeout":
      return `FAILED: no answer within ${Math.round(REQUEST_TIMEOUT_MS / 1000)} s (timed out)`;
    case "network":
      return "FAILED: network error or redirect (no usable answer)";
    case "json":
      return "FAILED: the answer was not a JSON object";
    default:
      return "FAILED: request failed";
  }
}

// ---------- pure helpers ----------

export function jsonType(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

/** Parses argv (without node and script path). Returns { help } or { mode, ref } or { usageError: <message> }. */
export function parseArgs(args) {
  if (args.includes("--help") || args.includes("-h")) return { help: true };
  let ref;
  let refSeen = false;
  let check = false;
  let apply = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--check") check = true;
    else if (a === "--apply") apply = true;
    else if (a === "--project-ref" || a.startsWith("--project-ref=")) {
      if (refSeen) return { usageError: MSG.usageRef };
      refSeen = true;
      if (a === "--project-ref") {
        ref = args[i + 1];
        i++;
      } else ref = a.slice("--project-ref=".length);
    } else return { usageError: MSG.usageUnknown };
  }
  if (check && apply) return { usageError: MSG.usageBoth };
  if (typeof ref !== "string" || !REF_PATTERN.test(ref)) return { usageError: MSG.usageRef };
  return { mode: apply ? "apply" : "check", ref };
}

/** AC11. Returns true when the script must refuse. A variable counts as set whatever its value (even empty). */
export function agentEnvSet(env) {
  return AGENT_ENV_VARS.some((k) => Object.prototype.hasOwnProperty.call(env, k) && env[k] !== undefined);
}

/** AC33. Returns the names (never values) of Node settings that can expose the token. */
export function riskyNodeSettings(env, execArgv) {
  const names = [];
  if (env.NODE_DEBUG) names.push("NODE_DEBUG");
  if (env.NODE_OPTIONS) names.push("NODE_OPTIONS");
  if (env.NODE_TLS_REJECT_UNAUTHORIZED !== undefined && env.NODE_TLS_REJECT_UNAUTHORIZED !== "1")
    names.push("NODE_TLS_REJECT_UNAUTHORIZED");
  if (Array.isArray(execArgv) && execArgv.length > 0) names.push("execArgv");
  return names;
}

function notManagedMatches(pattern, key) {
  return pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : pattern === key;
}

function withinBound(key, target) {
  const bound = ALLOWED_KEYS[key];
  if (bound.oneOf) return bound.oneOf.some((v) => v === target);
  return Number.isInteger(target) && target >= bound.min && target <= bound.max;
}

/**
 * AC9 + AC36. Validates the text of auth.json. Returns { file } or { error: <reason> } (reason has no value in it).
 * file = { cliVersion, managed: [{ key, expected, target, unit, ... }], notManaged: [{ name, keys }] }.
 */
export function validateAuthFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "not valid JSON" };
  }
  if (jsonType(data) !== "object") return { error: "the top level is not an object" };
  if (typeof data.cli_version !== "string" || data.cli_version === "") return { error: "cli_version is missing" };
  if (!Array.isArray(data.managed) || data.managed.length === 0) return { error: "the managed list is missing or empty" };
  const notManagedRaw = data.not_managed ?? [];
  if (!Array.isArray(notManagedRaw)) return { error: "the not_managed list is not a list" };
  const notManaged = [];
  for (const [i, nm] of notManagedRaw.entries()) {
    if (jsonType(nm) !== "object" || typeof nm.name !== "string" || nm.name === "")
      return { error: `not_managed entry ${i + 1} has no name` };
    const keys = nm.keys ?? [];
    if (!Array.isArray(keys) || keys.some((k) => typeof k !== "string" || k === ""))
      return { error: `not_managed entry ${i + 1} has invalid keys` };
    notManaged.push({ name: nm.name, keys });
  }
  const seen = new Set();
  const managed = [];
  for (const [i, m] of data.managed.entries()) {
    if (jsonType(m) !== "object" || typeof m.key !== "string" || m.key === "")
      return { error: `managed entry ${i + 1} has no key` };
    const key = m.key;
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_KEYS, key)) return { error: `${key} is not allowed` };
    if (seen.has(key)) return { error: `duplicate managed key ${key}` };
    seen.add(key);
    if (notManaged.some((nm) => nm.keys.some((p) => notManagedMatches(p, key))))
      return { error: `${key} is both managed and not managed` };
    if (typeof m.unit !== "string" || m.unit.trim() === "") return { error: `${key} has no unit` };
    if (!("expected" in m) || !("target" in m)) return { error: `${key} needs both expected and target` };
    const tt = jsonType(m.target);
    if (!["integer", "boolean", "string"].includes(tt)) return { error: `${key} target has an unsupported type` };
    if (jsonType(m.expected) !== tt) return { error: `${key} expected and target have different types` };
    if (!withinBound(key, m.target)) return { error: `${key} target is weaker than allowed` };
    managed.push({ ...m });
  }
  return { file: { cliVersion: data.cli_version, managed, notManaged } };
}

/** Reads the installed CLI version from the text of node_modules/supabase/package.json (AC7, AC40). */
export function cliVersionFrom(text) {
  if (typeof text !== "string") return null;
  try {
    const v = JSON.parse(text)?.version;
    return typeof v === "string" && /^[0-9A-Za-z.+-]{1,40}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** AC13 + AC34. Returns null when the token is fine, else the REFUSED line. Only the line end is trimmed. */
export function tokenProblem(raw) {
  const token = String(raw ?? "").replace(/\r?\n$/, "");
  if (token === "" || /[\s\u0000-\u001f\u007f-\u009f]/.test(token)) return { problem: MSG.refusedTokenShape };
  if (!TOKEN_PATTERN.test(token)) return { problem: MSG.refusedTokenFormat };
  return { token };
}

/** Key state per the brief's definitions. */
export function keyState(entry, config) {
  const has = Object.prototype.hasOwnProperty.call(config, entry.key);
  const current = has ? config[entry.key] : undefined;
  if (!has || current === null || jsonType(current) !== jsonType(entry.target)) return "unexpected";
  if (current === entry.target) return "at target";
  if (current === entry.expected) return "pending";
  return "unexpected";
}

export function classify(managed, config) {
  return managed.map((e) => {
    const has = Object.prototype.hasOwnProperty.call(config, e.key);
    return { ...e, current: has ? config[e.key] : undefined, missing: !has, state: keyState(e, config) };
  });
}

/** Display of a value in tables: JSON form, `missing` when absent; long or nested values shortened. */
export function fmt(v, missing = false) {
  if (missing || v === undefined) return "missing";
  if (v !== null && typeof v === "object") return Array.isArray(v) ? "(a list)" : "(an object)";
  const s = JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}...` : s;
}

const cell = (s) => String(s).replace(/\|/g, "\\|");
const row = (cells) => cells.map(cell).join(" | ");

function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  return `{${Object.keys(v)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
    .join(",")}}`;
}

/** AC38. Number of non-managed fields that differ between two GET responses (no names or values returned). */
export function countOtherChanges(before, after, managedKeys) {
  const skip = new Set(managedKeys);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  let n = 0;
  for (const k of keys) {
    if (skip.has(k)) continue;
    const hb = Object.prototype.hasOwnProperty.call(before, k);
    const ha = Object.prototype.hasOwnProperty.call(after, k);
    if (hb !== ha || canonical(before[k]) !== canonical(after[k])) n++;
  }
  return n;
}

export function sha12(bytes) {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 12);
}

/** AC24 + AC39. rows: [{ key, unit, before, after }] with display strings. */
export function decisionBlock({ now, mode, result, cliVersion, authSha, scriptSha, rows }) {
  const t = now.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
  return [
    MSG.blockStart,
    "",
    `- time: ${t}`,
    `- mode: ${mode}`,
    `- result: ${result}`,
    `- cli_version: ${cliVersion}`,
    `- auth.json sha256: ${authSha}`,
    `- prod-auth.mjs sha256: ${scriptSha}`,
    "",
    "| key | unit | before | after |",
    "|-----|------|--------|-------|",
    ...rows.map((r) => `| ${row([r.key, r.unit, r.before, r.after])} |`),
    "",
    MSG.blockEnd,
  ];
}

// ---------- requests (AC15, AC35) ----------

export function endpointUrl(ref) {
  return new URL(`/v1/projects/${ref}/config/auth`, API_ORIGIN);
}

/**
 * The one function every request goes through. Asserts origin and path, sends the token only as
 * `Authorization: Bearer`, never follows a redirect, has a timeout. Returns { ok: true, json } or
 * { ok: false, kind: "http"|"timeout"|"network"|"json", status? }. Never throws, never returns an error object.
 */
export async function apiRequest(fetchImpl, { ref, token, method, body, timeoutMs = REQUEST_TIMEOUT_MS }) {
  const url = endpointUrl(ref);
  if (
    url.origin !== API_ORIGIN ||
    url.pathname !== `/v1/projects/${ref}/config/auth` ||
    url.search !== "" ||
    url.hash !== "" ||
    !REF_PATTERN.test(ref) ||
    (method !== "GET" && method !== "PATCH")
  ) {
    return { ok: false, kind: "assert" };
  }
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const init = { method, headers, redirect: "error", signal: AbortSignal.timeout(timeoutMs) };
  if (method === "PATCH") {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetchImpl(url.href, init);
  } catch (e) {
    return { ok: false, kind: isTimeout(e) ? "timeout" : "network" };
  }
  let status;
  try {
    status = Number(res.status);
  } catch {
    return { ok: false, kind: "network" };
  }
  if (!(status >= 200 && status < 300)) return { ok: false, kind: "http", status };
  let text;
  try {
    text = await res.text();
  } catch (e) {
    return { ok: false, kind: isTimeout(e) ? "timeout" : "network" };
  }
  if (method === "PATCH") return { ok: true, json: null };
  try {
    const json = JSON.parse(text);
    if (jsonType(json) !== "object") return { ok: false, kind: "json" };
    return { ok: true, json };
  } catch {
    return { ok: false, kind: "json" };
  }
}

function isTimeout(e) {
  try {
    return e?.name === "TimeoutError" || e?.name === "AbortError";
  } catch {
    return false;
  }
}

// ---------- terminal input ----------

/**
 * Reads one line from a stream. Resolves { line } at the first \r or \n (the rest of that chunk is dropped),
 * { eof: true } at end of input, { interrupt: true } on Ctrl+C (raw mode). `hidden` handles backspace.
 */
export function readLine(stdin, { hidden = false } = {}) {
  return new Promise((resolve) => {
    let buf = "";
    const cleanup = () => {
      stdin.removeListener("data", onData);
      stdin.removeListener("end", onEnd);
      stdin.removeListener("error", onEnd);
      if (typeof stdin.pause === "function") stdin.pause();
    };
    const onData = (chunk) => {
      const s = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      for (const ch of s) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          return resolve({ line: buf });
        }
        if (hidden && ch === "\u0003") {
          cleanup();
          return resolve({ interrupt: true });
        }
        if (hidden && ch === "\u0004" && buf === "") {
          cleanup();
          return resolve({ eof: true });
        }
        if (hidden && (ch === "\u007f" || ch === "\b")) {
          buf = [...buf].slice(0, -1).join("");
          continue;
        }
        buf += ch;
      }
    };
    const onEnd = () => {
      cleanup();
      resolve(buf === "" ? { eof: true } : { line: buf });
    };
    stdin.on("data", onData);
    stdin.on("end", onEnd);
    stdin.on("error", onEnd);
    if (typeof stdin.resume === "function") stdin.resume();
  });
}

const canHidePrompt = (stdin) => Boolean(stdin && stdin.isTTY && typeof stdin.setRawMode === "function");

// ---------- main ----------

/**
 * Runs the script. Every dependency can be injected (tests); the CLI entry passes the real ones.
 * deps: {
 *   argv: string[]           arguments after the script path
 *   env: object              environment (default process.env)
 *   execArgv: string[]       Node flags (default process.execArgv)
 *   fetch: function          fetch implementation (default globalThis.fetch)
 *   stdin: stream            needs isTTY, setRawMode (for the hidden prompt), on/removeListener, resume/pause
 *   stdout: { write(s) }     all output goes here
 *   now: () => Date          clock for the decision block
 *   authJsonText, cliPackageJsonText, scriptBytes: optional file contents (default: read from the fixed paths)
 *   timeoutMs: number        request timeout (default 30 s)
 *   state: object            filled with { rawMode, patchSent } (the CLI entry uses it for Ctrl+C and crashes)
 * }
 * Returns the exit code. Never throws.
 */
export async function main(deps = {}) {
  const env = deps.env ?? process.env;
  const execArgv = deps.execArgv ?? process.execArgv;
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const stdin = deps.stdin ?? process.stdin;
  const stdout = deps.stdout ?? process.stdout;
  const now = deps.now ?? (() => new Date());
  const state = deps.state ?? {};
  state.rawMode = false;
  state.patchSent = false;
  const out = (line = "") => stdout.write(`${line}\n`);
  state.revokeLine = null; // AC41: set once the token was read (the CLI entry prints it on crash and Ctrl+C)
  const finish = (code) => {
    if (state.revokeLine) out(state.revokeLine);
    return code;
  };

  try {
    const args = parseArgs(deps.argv ?? process.argv.slice(2));
    if (args.help) {
      out(MSG.usageLine);
      out("Check mode (default) only reads. --apply asks you to type yes. Exit: 0 ok, 1 refused/failed/aborted, 2 usage, 3 pending.");
      out("Steps: tasks/4f/TASK_BRIEF.md, \"After merge, the person's steps\". Revoke the token after every run.");
      return EXIT.OK;
    }

    // AC11, AC33: before anything else, before a token is read.
    if (agentEnvSet(env)) {
      out(MSG.refusedAgent);
      return EXIT.FAIL;
    }
    const risky = riskyNodeSettings(env, execArgv);
    if (risky.length > 0) {
      out(MSG.refusedNode(risky));
      return EXIT.FAIL;
    }

    // AC10, AC12 (token-like flags are unknown options): exit 2, the given values are never echoed.
    if (args.usageError) {
      out(args.usageError);
      out(MSG.usageLine);
      return EXIT.USAGE;
    }
    const { mode, ref } = args;

    // AC9, AC36: the values file, from the fixed path.
    let authText;
    try {
      authText = deps.authJsonText ?? readFileSync(AUTH_JSON_URL, "utf8");
    } catch {
      out(MSG.refusedFile("the file can't be read"));
      return EXIT.FAIL;
    }
    const v = validateAuthFile(authText);
    if (v.error) {
      out(MSG.refusedFile(v.error));
      return EXIT.FAIL;
    }
    const file = v.file;

    // AC7, AC40: the installed CLI version, read as a file (nothing from node_modules is loaded).
    let cliText;
    try {
      cliText = deps.cliPackageJsonText ?? readFileSync(CLI_PACKAGE_JSON_URL, "utf8");
    } catch {
      cliText = undefined;
    }
    const installed = cliVersionFrom(cliText);
    if (installed !== file.cliVersion) {
      out(MSG.refusedCli(installed ?? "(version unreadable)", file.cliVersion));
      return EXIT.FAIL;
    }

    const authSha = sha12(Buffer.from(authText, "utf8"));
    let scriptBytes;
    try {
      scriptBytes = deps.scriptBytes ?? readFileSync(SCRIPT_URL);
    } catch {
      scriptBytes = Buffer.alloc(0);
    }
    const scriptSha = sha12(scriptBytes);

    // AC19: apply needs a terminal for "yes"; refuse before the token and the GET.
    if (mode === "apply" && !(stdin && stdin.isTTY)) {
      out(MSG.refusedApplyTerminal);
      return EXIT.FAIL;
    }

    // AC12, AC13, AC34, AC41: the token.
    let rawToken;
    const envToken = env.SUPABASE_ACCESS_TOKEN;
    if (typeof envToken === "string" && envToken !== "") {
      out(MSG.tokenFromEnv);
      rawToken = envToken;
      state.revokeLine = MSG.revokeEnv;
    } else {
      if (!canHidePrompt(stdin)) {
        out(MSG.refusedNoTerminalToken);
        return EXIT.FAIL;
      }
      stdout.write(MSG.tokenPrompt);
      let r;
      try {
        stdin.setRawMode(true);
        state.rawMode = true;
        r = await readLine(stdin, { hidden: true });
      } finally {
        try {
          stdin.setRawMode(false);
        } catch {
          // ignore: the terminal may already be gone
        }
        state.rawMode = false;
      }
      out();
      if (r.interrupt) {
        out(MSG.aborted);
        return EXIT.FAIL;
      }
      rawToken = r.eof ? "" : r.line;
      state.revokeLine = MSG.revokePrompt;
    }
    const t = tokenProblem(rawToken);
    rawToken = undefined;
    if (t.problem) {
      out(t.problem);
      return finish(EXIT.FAIL);
    }
    const token = t.token;
    const req = (method, body) =>
      apiRequest(fetchImpl, { ref, token, method, body, timeoutMs: deps.timeoutMs ?? REQUEST_TIMEOUT_MS });

    // First read.
    const first = await req("GET");
    if (!first.ok) {
      out(failureText(first, "read"));
      return finish(EXIT.FAIL);
    }
    const before = first.json;
    const rows = classify(file.managed, before);
    const unexpected = rows.filter((r) => r.state === "unexpected");
    const pending = rows.filter((r) => r.state === "pending");
    const block = (result, afterRows) =>
      decisionBlock({
        now: now(),
        mode,
        result,
        cliVersion: file.cliVersion,
        authSha,
        scriptSha,
        rows: afterRows,
      });
    const sameRows = rows.map((r) => ({ key: r.key, unit: r.unit, before: fmt(r.current, r.missing), after: fmt(r.current, r.missing) }));
    const notManagedLine = MSG.notManaged(file.notManaged.map((n) => n.name));

    // AC8: refuse in any mode.
    if (unexpected.length > 0) {
      out(row(["key", "unit", "expected", "target", "current", "state"]));
      for (const r of rows)
        out(row([r.key, r.unit, fmt(r.expected), fmt(r.target), fmt(r.current, r.missing), r.state]));
      out(MSG.refusedUnexpected(unexpected.length));
      return finish(EXIT.FAIL);
    }

    if (mode === "check") {
      // AC16, AC17.
      out(row(["key", "unit", "current", "state"]));
      for (const r of rows)
        out(row([r.key, r.unit, fmt(r.current), r.state === "pending" ? `pending: ${fmt(r.expected)} -> ${fmt(r.target)}` : r.state]));
      out(notManagedLine);
      out(MSG.noChangeCheck);
      if (pending.length > 0) out(MSG.pendingCheck(pending.length));
      if (state.revokeLine) out(state.revokeLine);
      state.revokeLine = null;
      for (const l of block(pending.length > 0 ? "pending" : "no change", sameRows)) out(l);
      return pending.length > 0 ? EXIT.PENDING : EXIT.OK;
    }

    // Apply mode.
    if (pending.length === 0) {
      // AC22.
      out(row(["key", "unit", "current", "state"]));
      for (const r of rows) out(row([r.key, r.unit, fmt(r.current), r.state]));
      out(notManagedLine);
      out(MSG.nothingToChange);
      if (state.revokeLine) out(state.revokeLine);
      state.revokeLine = null;
      for (const l of block("no change", sameRows)) out(l);
      return EXIT.OK;
    }

    // AC19.
    out(row(["key", "unit", "current -> new"]));
    for (const r of pending) out(row([r.key, r.unit, `${fmt(r.current)} -> ${fmt(r.target)}`]));
    out(MSG.alreadyAtTarget(rows.length - pending.length));
    out(notManagedLine);
    stdout.write(MSG.confirmPrompt(pending.length));
    const answer = await readLine(stdin);
    if (answer.eof || answer.interrupt) out();
    if (!answer.line || answer.line.replace(/\r$/, "") !== "yes") {
      out(MSG.aborted);
      return finish(EXIT.FAIL);
    }

    // AC37: re-read before the write.
    const second = await req("GET");
    if (!second.ok) {
      out(failureText(second, "read"));
      return finish(EXIT.FAIL);
    }
    const changed = file.managed.some((e) => {
      const hb = Object.prototype.hasOwnProperty.call(before, e.key);
      const ha = Object.prototype.hasOwnProperty.call(second.json, e.key);
      return hb !== ha || canonical(before[e.key]) !== canonical(second.json[e.key]);
    });
    if (changed) {
      out(MSG.refusedChanged);
      return finish(EXIT.FAIL);
    }

    // AC20: one key-scoped PATCH.
    const body = {};
    for (const r of pending) body[r.key] = r.target;
    state.patchSent = true;
    const patch = await req("PATCH", body);
    if (!patch.ok) out(failureText(patch, "change"));

    // AC20, AC21, AC38: re-read and report.
    const final = await req("GET");
    if (!final.ok) {
      out(failureText(final, "read"));
      out(MSG.stateUnknown);
      const unknownRows = rows.map((r) => ({ key: r.key, unit: r.unit, before: fmt(r.current), after: "unknown" }));
      out(row(["key", "unit", "before -> after", "result"]));
      for (const r of unknownRows) out(row([r.key, r.unit, `${r.before} -> unknown`, "unknown"]));
      out(MSG.failedKeys(rows.length));
      if (state.revokeLine) out(state.revokeLine);
      state.revokeLine = null;
      for (const l of block("FAILED", unknownRows)) out(l);
      return EXIT.FAIL;
    }
    const after = final.json;
    const afterRows = file.managed.map((e) => {
      const has = Object.prototype.hasOwnProperty.call(after, e.key);
      const val = has ? after[e.key] : undefined;
      const r = rows.find((x) => x.key === e.key);
      const ok = has && jsonType(val) === jsonType(e.target) && val === e.target;
      return { key: e.key, unit: e.unit, before: fmt(r.current), after: fmt(val, !has), ok };
    });
    out(row(["key", "unit", "before -> after", "result"]));
    for (const r of afterRows) out(row([r.key, r.unit, `${r.before} -> ${r.after}`, r.ok ? "OK" : "NOT AT TARGET"]));
    const others = countOtherChanges(before, after, file.managed.map((e) => e.key));
    out(MSG.otherChanged(others));
    const notAtTarget = afterRows.filter((r) => !r.ok).length;
    const failed = !patch.ok || notAtTarget > 0 || others > 0;
    if (failed) out(MSG.failedKeys(notAtTarget));
    if (state.revokeLine) out(state.revokeLine);
    state.revokeLine = null;
    for (const l of block(failed ? "FAILED" : "applied", afterRows)) out(l);
    return failed ? EXIT.FAIL : EXIT.OK;
  } catch (e) {
    out(MSG.unexpectedError(errorName(e)));
    return finish(EXIT.FAIL);
  } finally {
    if (state.rawMode) {
      try {
        stdin.setRawMode(false);
      } catch {
        // ignore
      }
      state.rawMode = false;
    }
  }
}

/** The constructor name of a thrown value only (AC35); never its message, stack or cause. */
export function errorName(e) {
  let name = "Error";
  try {
    const n = e?.constructor?.name;
    if (typeof n === "string" && /^[A-Za-z0-9_]{1,40}$/.test(n)) name = n;
  } catch {
    // keep "Error"
  }
  return name;
}

// ---------- CLI entry (wires the real dependencies) ----------

function isCliEntry() {
  try {
    return Boolean(process.argv[1]) && pathToFileURL(realpathSync(process.argv[1])).href === pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
  } catch {
    return false;
  }
}

if (isCliEntry()) {
  const state = { rawMode: false, patchSent: false, revokeLine: null };
  const restoreEcho = () => {
    try {
      if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") process.stdin.setRawMode(false);
    } catch {
      // ignore
    }
  };
  const bail = (line) => {
    restoreEcho();
    try {
      // AC41: the revoke reminder (a fixed MSG text, never token-derived) stays the last line.
      const reminder = state.revokeLine === MSG.revokeEnv || state.revokeLine === MSG.revokePrompt ? state.revokeLine : null;
      process.stdout.write(`\n${line}\n${reminder ? `${reminder}\n` : ""}`);
    } catch {
      // ignore
    }
    process.exit(EXIT.FAIL);
  };
  process.on("uncaughtException", (e) => bail(MSG.unexpectedError(errorName(e))));
  process.on("unhandledRejection", (e) => bail(MSG.unexpectedError(errorName(e))));
  process.on("SIGINT", () =>
    bail(state.patchSent ? `${MSG.interruptedAfterPatch}\n${MSG.stateUnknown}` : MSG.aborted),
  );
  process.on("exit", restoreEcho);
  const code = await main({ state });
  restoreEcho();
  process.stdin.pause();
  process.exitCode = code;
}
