// Fixture for the task 6b tests (gate-app-*.test.ts, onboard-customer.test.ts): a fake GitHub on 127.0.0.1, a fake
// `gh` that sends the person's calls to it, a fake browser, and a sample framework checkout to run the scripts from.
// Not a test file. No real network, GitHub, key or token: the App key is a throwaway RSA key made at run time, tokens
// are random `ghs_` strings made by the fake, and identities are test@example.com.
//
//   - the fake API (FAKE_API, its own node process): keeps a small GitHub in a JSON state file (GATE_TEST_STATE), answers
//     the App's calls (JWT checked against the throwaway public key), installation-token calls and the person's calls
//     (from the fake gh), and logs every request as one JSON line (GATE_TEST_LOG): {method, url, who, body, kind}.
//     state.routes["<METHOD> <url or path>"] overrides one answer ({status, body, raw, hang, headers});
//     state.delays["<METHOD> <path>"] handles it that many ms late (dropped if the client is gone by then).
//   - the fake gh (bin/gh): `gh api -i --method M ... <path> [--input -]` -> the fake API with who=person, printed
//     like `gh api -i` (status line, headers, blank line, body); it logs {gh: argv} first.
//   - the fake browser (bin/xdg-open): opens the local manifest page, keeps the manifest (GATE_TEST_MANIFEST), then sends
//     the callbacks of GATE_TEST_BROWSER (default: one valid one) and logs each answer {browser, status}.
//   - fakeFramework(): this worktree's scripts/gate-app.sh, onboard-customer.sh and scripts/lib/ with a fake
//     scripts/gate-check.sh (GATE_TEST_GATE picks what it prints), committed as main with origin/main at it and origin
//     https://github.com/owner/fw.git (never contacted).
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

export const ROOT = process.cwd();
export const BASH = "bash";
const KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const PEM = KEYS.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
export const PUBLIC_PEM = KEYS.publicKey.export({ type: "spki", format: "pem" }).toString();
export const PEM_LINE = PEM.split("\n")[1];
export const APP_ID = 777;
export const REPO = "owner/erp";
export const REPO_ID = 9001;
export const HEAD = "a".repeat(39) + "1";
export const MARK = "ZqMarkerSecret" + "4711"; // client_secret / webhook_secret marker

// ---------------------------------------------------------------- temp dirs
const temps: string[] = [];
const servers: { kill: () => void }[] = [];
afterAll(() => {
  for (const s of servers) s.kill();
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
export function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}
const exe = (p: string, text: string) => { writeFileSync(p, text); chmodSync(p, 0o755); };
export const GIT_ENV = {
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_AUTHOR_DATE: "2026-12-01T10:00:00Z", GIT_COMMITTER_DATE: "2026-12-01T10:00:00Z",
};
export function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

// ---------------------------------------------------------------- the fake GitHub state
export interface Repo {
  id: number; full_name: string; owner: { login: string; type: string }; private: boolean; fork: boolean; archived: boolean;
  permissions: { admin: boolean }; default_branch: string;
  root: { name: string; type: string }[] | null; // the default branch's root listing; null = empty repo (404)
  workflows: Record<string, string>; // .github/workflows/<name> -> text
  actions: { default_workflow_permissions: string; can_approve_pull_request_reviews: boolean };
  labels: { name: string; description: string }[];
  protection: Record<string, unknown> | null; // GET shape
  rulesets: Record<string, unknown>[];
  pulls: Record<string, Record<string, unknown>>;
  issueEvents?: Record<string, unknown[]>; // task 6d-1b: a PR's label events (GET issues/<n>/events)
  issueLabels?: Record<string, string[]>; // and its label names now
}
export interface State {
  user: { login: string; id: number; plan: { name: string } };
  app: Record<string, unknown>;
  conversion: Record<string, unknown>;
  installation: { id: number; app_id: number; account: string; accountType?: string; selection: string; repos: string[] } | null;
  repos: Record<string, Repo>;
  alias: Record<string, string>; // the name asked -> the repo answered (a rename redirect)
  tokens: Record<string, { perms: Record<string, string>; repos: string[]; revoked: boolean }>;
  tokenPatch: Record<string, Record<string, unknown>>; // kind (push|gate|read|list) -> fields merged into the answer
  checkRuns: Record<string, unknown>[];
  listLag?: number;
  mergeAnswer?: Record<string, { status: number; body: unknown }>; // task 6fix: PUT pulls/<n>/merge answers by merge_method // how many check-run list reads still leave out the runs posted by report (GitHub's lag)
  readBack: Record<string, unknown> | null; // protection answered after a PUT, instead of what was written
  routes: Record<string, { status?: number; body?: unknown; raw?: string; hang?: boolean; headers?: Record<string, string>; who?: string }>;
  delays?: Record<string, number>; // "<METHOD> <path>" -> ms before the request is handled (dropped if the client left)
  nextId: number;
  bare?: string; // a bare git repo standing in for the app repo's git side: PRs (6c runner) read their heads from it
  // task 6d-1b: npm registry documents by package name (a string: a redirect there); GitHub's push list per ref
  // (else one push of the ref's tip at pushTime, or now)
  npmDocs?: Record<string, unknown>;
  activity?: Record<string, { after: string; timestamp: string }[]>;
  pushTime?: string;
}
export function repo(full: string, over: Partial<Repo> = {}): Repo {
  const [login] = full.split("/");
  return {
    id: REPO_ID, full_name: full, owner: { login, type: "User" }, private: false, fork: false, archived: false,
    permissions: { admin: true }, default_branch: "main", root: [{ name: "README.md", type: "file" }], workflows: {},
    actions: { default_workflow_permissions: "write", can_approve_pull_request_reviews: true }, labels: [], protection: null,
    rulesets: [], pulls: {}, ...over,
  };
}
export function pull(n: number, head = HEAD, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: n, state: "open", title: "t", body: "",
    head: { sha: head, ref: "feat/1a-cart", repo: { full_name: REPO } },
    base: { sha: "b".repeat(40), ref: "main", repo: { full_name: REPO } }, ...over,
  };
}
// protection already right (GET shape), pinned to the App
export function goodProtection(appId = APP_ID): Record<string, unknown> {
  return {
    required_status_checks: { strict: true, contexts: ["merge-gate"], checks: [{ context: "merge-gate", app_id: appId }] },
    enforce_admins: { enabled: true },
    required_pull_request_reviews: { required_approving_review_count: 0, dismiss_stale_reviews: false, require_code_owner_reviews: false },
    allow_force_pushes: { enabled: false }, allow_deletions: { enabled: false },
  };
}
export function freshState(over: Partial<State> = {}): State {
  return {
    user: { login: "owner", id: 42, plan: { name: "pro" } },
    app: { id: APP_ID, slug: "merge-gate-owner-ab12", owner: { login: "owner", type: "User" } },
    conversion: {},
    installation: { id: 55, app_id: APP_ID, account: "owner", selection: "selected", repos: [REPO] },
    repos: { [REPO]: repo(REPO) },
    alias: {}, tokens: {}, tokenPatch: {}, checkRuns: [], readBack: null, routes: {}, nextId: 1000,
    ...over,
  };
}

// ---------------------------------------------------------------- the fake API (its own process)
export const FAKE_API = String.raw`
const http = require("http"), fs = require("fs"), crypto = require("crypto"), cp = require("child_process");
const refOf = (S, ref) => { try { return cp.execFileSync("git", ["--git-dir", S.bare, "rev-parse", "--verify", "-q", ref + "^{commit}"]).toString().trim(); } catch { return ""; } };
const load = () => JSON.parse(fs.readFileSync(process.env.GATE_TEST_STATE, "utf8"));
const save = (S) => fs.writeFileSync(process.env.GATE_TEST_STATE, JSON.stringify(S));
const log = (o) => fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify(o) + "\n");
const kindOf = (p) => { const k = Object.keys(p || {}).filter((x) => x !== "metadata").sort().join(",");
  return { "contents,pull_requests": p && p.contents === "write" ? "push" : "read", checks: "gate", "": "list" }[k] || "other"; };
const srv = http.createServer((req, res) => {
  let raw = "";
  // state.delays["<METHOD> <path>"]: the request is handled that many ms late, as over a slow network; if the client
  // is gone by then, it is logged as {dropped: true} and never handled (it never "arrived")
  req.on("data", (d) => (raw += d)).on("end", () => {
    const wait = (load().delays || {})[req.method + " " + new URL(req.url, "http://x").pathname];
    if (!wait) return handle();
    let gone = false;
    res.on("close", () => { if (!res.writableEnded) gone = true; });
    setTimeout(() => (gone ? log({ method: req.method, url: req.url, dropped: true }) : handle()), wait);
  });
  const handle = () => {
    const S = load();
    const auth = req.headers.authorization || "";
    const u = new URL(req.url, "http://x"), p = u.pathname;
    let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { body = "<not json>"; }
    // task 6d-1b: the npm registry's package documents for the runner's dates (state npmDocs[name], else 404)
    if (p.startsWith("/npm-registry/") && req.method === "GET") {
      const name = decodeURIComponent(p.slice(14));
      log({ registry: name });
      const d = (S.npmDocs || {})[name];
      if (typeof d === "string") { res.writeHead(302, { location: d }); return res.end(); } // a redirect: the runner never follows one
      res.writeHead(d ? 200 : 404, { "content-type": "application/json" });
      return res.end(JSON.stringify(d || { error: "Not found" }));
    }
    let who = "none";
    if (auth === "person") who = "person";
    else if (auth.startsWith("Bearer ")) {
      const [h, c, sig] = auth.slice(7).split(".");
      let okJwt = false;
      try { okJwt = crypto.verify("RSA-SHA256", Buffer.from(h + "." + c), process.env.GATE_TEST_PUBLIC_PEM, Buffer.from(sig, "base64url"))
        && JSON.parse(Buffer.from(c, "base64url").toString()).iss === String(S.app.id); } catch {}
      who = okJwt ? "app" : "badjwt";
    } else if (auth.startsWith("token ")) who = S.tokens[auth.slice(6)] && !S.tokens[auth.slice(6)].revoked ? "token" : "badtoken";
    const tok = who === "token" ? S.tokens[auth.slice(6)] : null;
    const entry = { method: req.method, url: req.url, who, body: req.method === "GET" ? undefined : body };
    if (tok) entry.kind = kindOf(tok.perms);
    log(entry);
    const send = (code, o, headers = {}) => { res.writeHead(code, { "content-type": "application/json", ...headers }); res.end(o === undefined ? "" : JSON.stringify(o)); };
    const ov = S.routes[req.method + " " + req.url] || S.routes[req.method + " " + p];
    if (ov && (!ov.who || ov.who === who)) {
      if (ov.hang) return;
      res.writeHead(ov.status || 200, { "content-type": "application/json", ...(ov.headers || {}) });
      return res.end(ov.raw !== undefined ? ov.raw : JSON.stringify(ov.body));
    }
    let m;
    if (who === "badjwt" || who === "badtoken") return send(401, { message: "Bad credentials" });
    // the App (JWT)
    if (p === "/app" && who === "app") return send(200, S.app);
    if (p === "/user" && who === "person") return send(200, S.user);
    if ((m = p.match(/^\/app-manifests\/([^/]+)\/conversions$/)) && req.method === "POST") {
      return send(201, { id: S.app.id, slug: S.app.slug, owner: S.app.owner, client_id: "Iv1.x", client_secret: process.env.GATE_TEST_MARK,
        webhook_secret: process.env.GATE_TEST_MARK, permissions: { contents: "write", pull_requests: "write", checks: "write", metadata: "read" },
        events: [], pem: process.env.GATE_TEST_PEM, ...S.conversion });
    }
    const I = S.installation;
    const inInst = (name) => I && (I.selection === "all" || I.repos.includes(name));
    if ((m = p.match(/^\/repos\/([^/]+\/[^/]+)\/installation$/)) && who === "app") {
      if (!inInst(S.alias[m[1]] || m[1])) return send(404, { message: "Not Found" });
      return send(200, { id: I.id, app_id: I.app_id, account: { login: I.account, type: I.accountType || "User" }, repository_selection: I.selection });
    }
    if ((m = p.match(/^\/app\/installations\/(\d+)\/access_tokens$/)) && req.method === "POST" && who === "app") {
      if (!I || String(I.id) !== m[1]) return send(404, {});
      const names = Array.isArray(body.repository_ids)
        ? body.repository_ids.map((id) => Object.values(S.repos).find((r) => r.id === id && inInst(r.full_name))).map((r) => r && r.full_name)
        : I.repos;
      if (names.some((n) => !n)) return send(422, { message: "repository not in installation" });
      const token = "ghs_" + crypto.randomBytes(18).toString("hex");
      const perms = { ...(body.permissions || {}), metadata: "read" };
      S.tokens[token] = { perms, repos: names, revoked: false };
      save(S);
      const ans = { token, expires_at: new Date(Date.now() + 3600000).toISOString().replace(/\.\d+Z$/, "Z"), permissions: perms,
        repository_selection: "selected", repositories: names.map((n) => ({ id: S.repos[n] ? S.repos[n].id : 1, full_name: n })),
        ...(S.tokenPatch[kindOf(body.permissions)] || {}) };
      if (ans.token === "<same>") ans.token = token;
      else if (typeof ans.token === "string" && ans.token !== token) { S.tokens[ans.token] = S.tokens[token]; delete S.tokens[token]; save(S); } // a patched token can be used and revoked like the real one
      return send(201, ans);
    }
    if (p === "/installation/token" && req.method === "DELETE" && who === "token") {
      tok.revoked = true; save(S); return send(204);
    }
    if (p === "/installation/repositories" && who === "token") {
      const page = Number(u.searchParams.get("page") || 1), per = Number(u.searchParams.get("per_page") || 30);
      const all = tok.repos.map((n) => ({ id: S.repos[n] ? S.repos[n].id : 1, full_name: n }));
      const more = page * per < all.length;
      return send(200, { total_count: all.length, repositories: all.slice((page - 1) * per, page * per) },
        more ? { link: "<http://x/installation/repositories?per_page=" + per + "&page=" + (page + 1) + '>; rel="next"' } : {});
    }
    // repos: the person (gh) or a token that reaches the repo
    if (!(m = p.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/))) return send(404, { message: "no route" });
    const asked = m[1] + "/" + m[2], rest = m[3] || "";
    const name = S.alias[asked] || asked;
    const R = S.repos[name];
    if (!R) return send(404, { message: "Not Found" });
    if (who === "token" && !tok.repos.includes(name)) return send(404, { message: "Not Found" });
    if (who !== "token" && who !== "person") return send(401, {});
    const can = (perm, lvl) => who === "person" || (tok.perms[perm] === "write" || tok.perms[perm] === lvl);
    if (rest === "" && req.method === "GET") return send(200, { id: R.id, full_name: R.full_name, owner: R.owner, private: R.private, fork: R.fork,
      archived: R.archived, permissions: who === "person" ? R.permissions : undefined, default_branch: R.default_branch });
    if (rest === "/contents/" && can("contents", "read")) return R.root === null ? send(404, { message: "This repository is empty." }) : send(200, R.root);
    if (rest === "/contents/.github/workflows" && can("contents", "read")) {
      const names = Object.keys(R.workflows);
      return names.length ? send(200, names.map((n) => ({ name: n, path: ".github/workflows/" + n, type: "file" }))) : send(404, {});
    }
    if ((m = rest.match(/^\/contents\/\.github\/workflows\/([^/]+)$/)) && can("contents", "read")) {
      const t = R.workflows[m[1]]; if (t === undefined) return send(404, {});
      return send(200, { type: "file", encoding: "base64", content: Buffer.from(t).toString("base64") });
    }
    if (rest === "/actions/permissions/workflow" && who === "person") {
      if (req.method === "PUT") { R.actions = { ...R.actions, ...body }; save(S); return send(204); }
      return send(200, R.actions);
    }
    if ((m = rest.match(/^\/labels\/([^/]+)$/)) && can("pull_requests", "read")) {
      const l = R.labels.find((x) => x.name === decodeURIComponent(m[1])); return l ? send(200, l) : send(404, {});
    }
    if (rest === "/labels" && req.method === "POST" && who === "person") { R.labels.push({ name: body.name, description: body.description }); save(S); return send(201, body); }
    if ((m = rest.match(/^\/branches\/([^/]+)\/protection$/)) && who === "person") {
      if (req.method === "PUT") {
        const b = body, rsc = b.required_status_checks;
        R.protection = {
          required_status_checks: rsc && { strict: rsc.strict, contexts: rsc.checks.map((c) => c.context), checks: rsc.checks.map((c) => ({ context: c.context, app_id: c.app_id === undefined ? null : c.app_id })) },
          enforce_admins: { enabled: !!b.enforce_admins },
          required_pull_request_reviews: b.required_pull_request_reviews || undefined,
          allow_force_pushes: { enabled: !!b.allow_force_pushes }, allow_deletions: { enabled: !!b.allow_deletions },
          required_linear_history: { enabled: !!b.required_linear_history }, required_conversation_resolution: { enabled: !!b.required_conversation_resolution },
        };
        R.lastPut = b;
        if (S.readBack) R.protection = S.readBack;
        save(S); return send(200, R.protection);
      }
      return R.protection ? send(200, R.protection) : send(404, { message: "Branch not protected" });
    }
    if ((m = rest.match(/^\/branches\/([^/]+)$/)) && can("contents", "read")) {
      return send(200, { name: decodeURIComponent(m[1]), protected: !!R.protection,
        protection: R.protection ? { enabled: true, required_status_checks: R.protection.required_status_checks } : { enabled: false } });
    }
    if (rest === "/rulesets" && (who === "person" || req.method === "GET")) {
      if (req.method === "POST") { R.rulesets.push({ id: S.nextId++, ...body }); save(S); return send(201, {}); }
      return send(200, R.rulesets.map((r) => ({ id: r.id, name: r.name, target: r.target, enforcement: r.enforcement })));
    }
    // task 6fix: the rules GitHub applies to a branch (active branch rulesets that include it), readable by any token
    if ((m = rest.match(/^\/rules\/branches\/([^/]+)$/)) && req.method === "GET") {
      const b = decodeURIComponent(m[1]);
      const on = R.rulesets.filter((r) => r.target === "branch" && r.enforcement === "active" && ((r.conditions || {}).ref_name || { include: [] }).include
        .some((x) => x === "~ALL" || (x === "~DEFAULT_BRANCH" && b === R.default_branch) || x === "refs/heads/" + b));
      return send(200, on.flatMap((r) => (r.rules || []).map((x) => ({ ...x, ruleset_id: r.id }))));
    }
    // task 6fix: the App merging a PR the customer chose to merge automatically (state mergeAnswer overrides the answer)
    if ((m = rest.match(/^\/pulls\/(\d+)\/merge$/)) && req.method === "PUT" && who === "token") {
      if (tok.perms.contents !== "write") return send(403, { message: "Resource not accessible by integration" });
      const pr = R.pulls[m[1]];
      if (!pr) return send(404, {});
      const ans = (S.mergeAnswer || {})[body.merge_method];
      if (ans) return send(ans.status, ans.body);
      if (body.sha !== pr.head.sha) return send(409, { message: "Head branch was modified" });
      pr.state = "closed"; pr.merged = true; pr.merge_method = body.merge_method; save(S);
      return send(200, { merged: true, sha: "f".repeat(40) });
    }
    if ((m = rest.match(/^\/rulesets\/(\d+)$/)) && (who === "person" || req.method === "GET")) { const r = R.rulesets.find((x) => String(x.id) === m[1]); return r ? send(200, r) : send(404, {}); }
    if ((m = rest.match(/^\/pulls\/(\d+)$/)) && can("pull_requests", "read")) {
      const pr = R.pulls[m[1]];
      if (pr && S.bare && pr.html_url) { const h = refOf(S, "refs/heads/" + pr.head.ref); if (h) { pr.head.sha = h; save(S); } } // a push moves a runner PR's head
      return pr ? send(200, pr) : send(404, {});
    }
    // task 6d-1b (gate-check's risky-approved check, the person's gh): the branch's pushes (state activity[ref], else one
    // push of the ref's tip now, or at state pushTime), and a PR's label events and labels (repos[..].issueEvents/issueLabels)
    if (rest === "/activity" && who === "person") {
      const ref = u.searchParams.get("ref") || "";
      if (S.activity && S.activity[ref]) return send(200, S.activity[ref]);
      const tip = S.bare ? refOf(S, ref) : "";
      return send(200, tip ? [{ id: 1, before: "0".repeat(40), after: tip, ref, timestamp: S.pushTime || new Date().toISOString().replace(/\.\d+Z$/, "Z"), activity_type: "push" }] : []);
    }
    if ((m = rest.match(/^\/issues\/(\d+)\/events$/)) && who === "person") return send(200, (R.issueEvents || {})[m[1]] || []);
    if ((m = rest.match(/^\/issues\/(\d+)\/labels$/)) && who === "person") return send(200, ((R.issueLabels || {})[m[1]] || []).map((n) => ({ name: n })));
    // task 6c (the runner): open a PR with the push token, list the open PRs of a branch
    if (rest === "/pulls" && req.method === "POST" && who === "token") {
      if (tok.perms.pull_requests !== "write") return send(403, { message: "Resource not accessible by integration" });
      const sha = refOf(S, "refs/heads/" + body.head), base = refOf(S, "refs/heads/" + body.base);
      if (!sha || !base) return send(422, { message: "Validation Failed" });
      const n = Math.max(0, ...Object.keys(R.pulls).map(Number)) + 1;
      R.pulls[n] = { number: n, state: "open", title: body.title, body: body.body, html_url: "https://github.com/" + name + "/pull/" + n,
        head: { sha, ref: body.head, repo: { full_name: name } }, base: { sha: base, ref: body.base, repo: { full_name: name } } };
      save(S); return send(201, R.pulls[n]);
    }
    if (rest === "/pulls" && req.method === "GET" && can("pull_requests", "read")) {
      const h = u.searchParams.get("head") || "", st = u.searchParams.get("state") || "open";
      return send(200, Object.values(R.pulls).filter((p) => (!h || R.owner.login + ":" + p.head.ref === h) && (st === "all" || p.state === st)));
    }
    if (rest === "/check-runs" && req.method === "POST" && who === "token") {
      if (tok.perms.checks !== "write") return send(403, { message: "Resource not accessible by integration" });
      const run = { id: S.nextId++, name: body.name, head_sha: body.head_sha, conclusion: body.conclusion, app: { id: S.app.id }, body, posted: true };
      S.checkRuns.push(run); save(S); return send(201, { id: run.id });
    }
    if ((m = rest.match(/^\/commits\/([0-9a-f]{40})\/check-runs$/)) && who === "token" && tok.perms.checks) {
      const lag = (S.listLag || 0) > 0;
      if (lag) { S.listLag -= 1; save(S); }
      const runs = S.checkRuns.filter((r) => r.head_sha === m[1] && !(lag && r.posted)).map((r) => ({ id: r.id, name: r.name, app: r.app, conclusion: r.conclusion }));
      return send(200, { total_count: runs.length, check_runs: runs });
    }
    send(404, { message: "no route" });
  };
});
srv.listen(0, "127.0.0.1", () => console.log(srv.address().port));
`;

export const FAKE_GH = String.raw`#!/usr/bin/env node
const fs = require("fs"), http = require("http");
const argv = process.argv.slice(2);
fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify({ gh: argv }) + "\n");
if (argv[0] !== "api") { process.stderr.write("fake gh: only api\n"); process.exit(3); }
let method = "GET", path = "", input = false, inc = false, jq = "";
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--method") method = argv[++i]; else if (a === "-H") i++; else if (a === "--input") { input = true; i++; }
  else if (a === "-i") inc = true; else if (a === "--paginate") {} else if (a === "--jq") jq = argv[++i]; else path = a;
}
const body = input ? fs.readFileSync(0, "utf8") : undefined;
const u = new URL(process.env.GATE_TEST_API_URL + "/" + path);
const req = http.request(u, { method, headers: { authorization: "person", "content-type": "application/json" } }, (res) => {
  let out = ""; res.setEncoding("utf8").on("data", (d) => (out += d)).on("end", () => {
    if (inc) {
      let h = "HTTP/2.0 " + res.statusCode + " X\r\n";
      for (const [k, v] of Object.entries(res.headers)) h += k + ": " + v + "\r\n";
      process.stdout.write(h + "\r\n");
    }
    // --jq: the two forms gate-check uses, '.[]' (one JSON value per line) and '.[].name' (one raw name per line)
    if (jq && res.statusCode < 400) { const a = JSON.parse(out); out = a.map((x) => (jq === ".[].name" ? x.name : JSON.stringify(x)) + "\n").join(""); }
    process.stdout.write(out);
    if (res.statusCode >= 400) process.stderr.write("gh: (HTTP " + res.statusCode + ")\n");
    process.exit(res.statusCode >= 400 ? 1 : 0);
  });
});
req.on("error", () => process.exit(4));
if (body !== undefined) req.write(body);
req.end();
`;

// The fake browser. GATE_TEST_BROWSER: JSON list of callbacks, each {query, host} where query may hold STATE (the page's
// state) and host PORT; default one valid callback.
export const VALID_CODE = "abcdef0123456789abcdef";
export const FAKE_BROWSER = String.raw`#!/usr/bin/env node
const fs = require("fs"), http = require("http");
const url = process.argv[2];
const log = (o) => fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify(o) + "\n");
log({ open: url });
const port = new URL(url).port;
const get = (path, host) => new Promise((ok) => {
  const r = http.request({ host: "127.0.0.1", port, path, method: "GET", agent: false, headers: { host } }, (res) => {
    let t = ""; res.setEncoding("utf8").on("data", (d) => (t += d)).on("end", () => ok({ status: res.statusCode, text: t }));
  });
  r.on("error", (e) => ok({ status: 0, error: e.code })); r.end();
});
(async () => {
  const page = await get("/", "127.0.0.1:" + port);
  const state = (page.text.match(/state=([0-9a-f]+)/) || [])[1] || "";
  const man = (page.text.match(/name="manifest" value="([^"]*)"/) || [])[1] || "";
  fs.writeFileSync(process.env.GATE_TEST_MANIFEST, man.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  const plan = process.env.GATE_TEST_BROWSER ? JSON.parse(process.env.GATE_TEST_BROWSER) : [{ query: "code=${VALID_CODE}&state=STATE" }];
  for (const s of plan) {
    const r = await get("/done?" + s.query.replace("STATE", state), (s.host || "127.0.0.1:PORT").replace("PORT", port));
    log({ browser: s.query.replace("STATE", "<state>"), host: s.host || "", status: r.status });
    await new Promise((ok) => setTimeout(ok, 100));
  }
})();
`;

// ---------------------------------------------------------------- the person's side and a framework checkout
export interface Fx { tmp: string; home: string; keyDir: string; key: string; bin: string; stateFile: string; log: string; manifest: string; fw: string; ws: string; app: string }
export function fakeFramework(tmp: string, gateCheck = FAKE_GATE_CHECK): string {
  const fw = join(tmp, "fw");
  mkdirSync(join(fw, "scripts", "lib"), { recursive: true });
  for (const f of ["gate-app.sh", "onboard-customer.sh", "lib/gate-app.mjs", "lib/approval.mjs", "lib/destructive-sql.awk", "lib/scan.mjs", "lib/workspace.sh"]) {
    copyFileSync(join(ROOT, "scripts", f), join(fw, "scripts", f));
  }
  exe(join(fw, "scripts", "gate-check.sh"), gateCheck);
  git(fw, "init", "-q", "-b", "main");
  git(fw, "add", "-A");
  git(fw, "commit", "-q", "-m", "fw");
  git(fw, "remote", "add", "origin", "https://github.com/owner/fw.git");
  git(fw, "update-ref", "refs/remotes/origin/main", "HEAD");
  return fw;
}
// GATE_TEST_GATE: pass (default) | pass-wrong-line | fail | usage | sleep | other-head (same first 12 characters, then different) | mutate (applies GATE_TEST_GATE_PATCH, a
// JSON object of top-level state fields, or "pull.<n>" for a PR of owner/erp, to the fake's state, then passes). GATE_TEST_GATE_HEAD: the head it "read".
export const FAKE_GATE_CHECK = String.raw`#!/usr/bin/env bash
printf '{"gate": "%s"}
' "$*" >> "$GATE_TEST_LOG"
printf '{"gateEnv": {"operator": "%s", "ghToken": "%s", "githubToken": "%s"}}
' "$GATE_OPERATOR" "$(printf %.4s "$GH_TOKEN")" "$GITHUB_TOKEN" >> "$GATE_TEST_LOG"
h=$GATE_TEST_GATE_HEAD; [ -n "$h" ] || h=__HEAD__
read_line() { echo "  PASS  PR read from GitHub: open, in the workspace's app repo, not from a fork, head $1"; }
echo "gate-check (workspace mode) for PR 7"
case "$GATE_TEST_GATE" in
  ""|pass) read_line "$h"; echo "gate-check: PASS"; exit 0 ;;
  pass-wrong-line) read_line "$h"; echo "gate-check: FAIL"; exit 0 ;;
  other-head) read_line "$(printf %.12s "$h")bbbbbbbbbbbbbbbbbbbbbbbbbbbb"; echo "gate-check: PASS"; exit 0 ;;
  fail) echo "  FAIL  something"; echo "gate-check: FAIL"; exit 1 ;;
  usage) echo "gate-check: FAIL usage"; exit 2 ;;
  sleep) sleep 30; echo "gate-check: PASS"; exit 0 ;;
  slow) sleep 3; read_line "$h"; echo "gate-check: PASS"; exit 0 ;;
  mutate) node -e 'const fs=require("fs");const s=JSON.parse(fs.readFileSync(process.env.GATE_TEST_STATE,"utf8"));const p=JSON.parse(process.env.GATE_TEST_GATE_PATCH);
    for (const [k,v] of Object.entries(p)) { if (k.startsWith("pull.")) s.repos["owner/erp"].pulls[k.slice(5)]=v; else s[k]=v; }
    fs.writeFileSync(process.env.GATE_TEST_STATE, JSON.stringify(s))'
    read_line "$h"; echo "gate-check: PASS"; exit 0 ;;
esac
exit 3
`.replace("__HEAD__", HEAD);

export interface Opts { key?: boolean; record?: boolean; mode?: number; repos?: Record<string, number>; pem?: string; fw?: string }
export function setup(state: State, o: Opts = {}): Fx {
  const tmp = tempDir("gate-app-");
  const home = join(tmp, "home"), keyDir = join(home, ".gate-app"), key = join(keyDir, "key.pem"), bin = join(tmp, "bin");
  mkdirSync(keyDir, { recursive: true, mode: 0o700 });
  mkdirSync(bin);
  mkdirSync(join(tmp, "t"));
  if (o.key !== false) { writeFileSync(key, o.pem ?? PEM); chmodSync(key, o.mode ?? 0o600); }
  if (o.record !== false) writeFileSync(join(keyDir, "app.json"), JSON.stringify({ id: APP_ID, slug: "merge-gate-owner-ab12", owner: "owner" }));
  const repos = o.repos ?? { [REPO]: REPO_ID };
  if (Object.keys(repos).length) writeFileSync(join(keyDir, "repos.json"), JSON.stringify({ repos: Object.fromEntries(Object.entries(repos).map(([k, v]) => [k, { id: v }])) }));
  exe(join(bin, "gh"), FAKE_GH);
  exe(join(bin, "xdg-open"), FAKE_BROWSER);
  const stateFile = join(tmp, "state.json"), log = join(tmp, "log.jsonl"), manifest = join(tmp, "manifest.json");
  writeFileSync(stateFile, JSON.stringify(state));
  writeFileSync(log, ""); writeFileSync(manifest, "");
  const fw = o.fw ?? fakeFramework(tmp);
  // a workspace naming owner/erp, and an app dir (the fake gate-check never reads them)
  const ws = join(tmp, "ws"), app = join(tmp, "app");
  mkdirSync(ws); mkdirSync(app);
  writeFileSync(join(ws, "WORKSPACE"), "customer: acme\napp: owner/erp\n");
  git(ws, "init", "-q", "-b", "main"); git(ws, "add", "-A"); git(ws, "commit", "-q", "-m", "ws");
  return { tmp, home, keyDir, key, bin, stateFile, log, manifest, fw, ws, app };
}

export interface Call { gateEnv?: { operator: string; ghToken: string; githubToken: string }; method?: string; url?: string; who?: string; body?: Record<string, unknown>; kind?: string; gh?: string[]; gate?: string; open?: string; browser?: string; status?: number }
export interface Run { code: number | null; stdout: string; stderr: string; out: string; calls: Call[]; state: State; manifest: string }

async function startApi(fx: Fx): Promise<{ url: string; kill: () => void }> {
  const env = { ...process.env, GATE_TEST_STATE: fx.stateFile, GATE_TEST_LOG: fx.log, GATE_TEST_PEM: PEM, GATE_TEST_PUBLIC_PEM: PUBLIC_PEM, GATE_TEST_MARK: MARK };
  const api = spawn(process.execPath, ["-e", FAKE_API], { env, stdio: ["ignore", "pipe", "inherit"] });
  servers.push(api);
  const port = await new Promise<string>((ok) => api.stdout!.once("data", (d: Buffer) => ok(d.toString().trim())));
  return { url: `http://127.0.0.1:${port}`, kill: () => api.kill() };
}
export function baseEnv(fx: Fx, url: string, extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(GIT_|GH_|GITHUB_|GATE_|NODE_OPTIONS|NODE_DEBUG|GATE_TEST_|FAKE_|DB_LOCK_)|^(CI|TMPDIR|TEMP|TMP|HTTPS?_PROXY|https?_proxy)$/i.test(k)) delete env[k];
  }
  Object.assign(env, GIT_ENV, {
    HOME: fx.home, PATH: `${fx.bin}:${process.env.PATH}`, TMPDIR: join(fx.tmp, "t"), OSTYPE: "linux-gnu", NO_PROXY: "127.0.0.1",
    GATE_GITHUB_API: url, RUNNER_NPM_REGISTRY_API: `${url}/npm-registry`, GATE_TEST_API_URL: url, GATE_TEST_LOG: fx.log, GATE_TEST_STATE: fx.stateFile, GATE_TEST_MANIFEST: fx.manifest,
  });
  for (const [k, v] of Object.entries(extra)) { if (v === undefined) delete env[k]; else env[k] = v; }
  return env;
}
// fakeWindows(fx, o): %SystemRoot%\System32\whoami.exe and icacls.exe as scripts in <tmp>/win (the scripts run them by
// full path), with their answers in files there so a test can change them between runs: sid, sddl (what `/save`
// writes, as UTF-16LE like icacls), grant_exit, save_exit, whoami_exit. A successful `/grant:r *<SID>:F` makes the SDDL
// owner-only. Plain `icacls <file>` answers in Swedish (never read). Calls go to win/icacls.log. Returns the env to add.
export const MY_SID = "S-1-5-21-1111111111-2222222222-3333333333-1001";
export interface Win { sid?: string; sddl?: string; grant_exit?: number; save_exit?: number; whoami_exit?: number }
export function fakeWindows(fx: Fx, o: Win = {}): { env: Record<string, string>; dir: string; set: (o: Win) => void } {
  const dir = join(fx.tmp, "win");
  mkdirSync(join(dir, "System32"), { recursive: true });
  const set = (w: Win) => { for (const [k, v] of Object.entries(w)) writeFileSync(join(dir, k), String(v)); };
  set({ sid: MY_SID, sddl: `D:PAI(A;;FA;;;${MY_SID})(A;;FA;;;SY)(A;;FA;;;BA)`, grant_exit: 0, save_exit: 0, whoami_exit: 0, ...o });
  exe(join(dir, "System32", "whoami.exe"), `#!/usr/bin/env bash
d=$(dirname "$0")/..
[ "$*" = "/user /fo csv /nh" ] || exit 9
printf '"OTHERDOM\\\\tester","%s"\\r\\n' "$(cat "$d/sid")"
exit "$(cat "$d/whoami_exit")"
`);
  exe(join(dir, "System32", "icacls.exe"), `#!/usr/bin/env bash
d=$(dirname "$0")/..
printf '%s\n' "$*" >> "$d/icacls.log"
case "$*" in
  *" /grant:r "*) e=$(cat "$d/grant_exit"); [ "$e" = 0 ] && printf 'D:PAI(A;;FA;;;%s)' "$(printf %s "$4" | sed 's/^\\*//; s/:F$//')" > "$d/sddl"; exit "$e" ;;
  *" /save "*) e=$(cat "$d/save_exit"); [ "$e" = 0 ] || exit "$e"
    node -e 'require("fs").writeFileSync(process.argv[1], Buffer.from("\\ufeffkey.pem\\r\\n" + process.argv[2] + "\\r\\n", "utf16le"))' "$3" "$(cat "$d/sddl")"; exit 0 ;;
  *) echo "Bearbetade 1 filer; misslyckades med att bearbeta 0 filer"; exit 0 ;;
esac
`);
  return { env: { OSTYPE: "msys", SYSTEMROOT: dir }, dir, set };
}
// onlyTools(fx, tools): a folder holding just these tools (links to the real ones), for a PATH that has nothing else:
// a runner's own gh in /usr/bin must not be found (CI).
export function onlyTools(fx: Fx, tools: string[]): string {
  const d = join(fx.tmp, `only-${tools.join("-")}`);
  mkdirSync(d, { recursive: true });
  for (const t of tools) {
    const real = t === "node" ? process.execPath : spawnSync("bash", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout.trim();
    if (!real) throw new Error(`no ${t}`);
    symlinkSync(real, join(d, t));
  }
  return d;
}
export function readCalls(fx: Fx): Call[] {
  return readFileSync(fx.log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Call);
}
// run(fx, script, args, env): scripts/<script> of the fake framework, with the fake API up for the run
export async function run(fx: Fx, script: string, args: string[], extra: Record<string, string | undefined> = {}, wrap?: (cmd: string[]) => string[], limit = 90_000): Promise<Run> {
  writeFileSync(fx.log, "");
  const api = await startApi(fx);
  const env = baseEnv(fx, api.url, extra);
  const cmd = [BASH, join(fx.fw, "scripts", script), ...args];
  const [bin, ...rest] = wrap ? wrap(cmd) : cmd;
  const r = await new Promise<{ code: number | null; stdout: string; stderr: string }>((ok) => {
    const c = spawn(bin, rest, { cwd: fx.tmp, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    c.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    c.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    const t = setTimeout(() => c.kill("SIGKILL"), limit);
    c.on("close", (code) => { clearTimeout(t); ok({ code, stdout, stderr }); });
  });
  api.kill();
  return {
    ...r, out: r.stdout + r.stderr, calls: readCalls(fx),
    state: JSON.parse(readFileSync(fx.stateFile, "utf8")) as State, manifest: readFileSync(fx.manifest, "utf8"),
  };
}
export const apiCalls = (r: Run) => r.calls.filter((c) => c.method);
export const writes = (r: Run) => apiCalls(r).filter((c) => c.method !== "GET");
export const tokenPosts = (r: Run) => apiCalls(r).filter((c) => c.method === "POST" && /access_tokens$/.test(c.url ?? ""));
// task 6fix: the runner also mints read tokens (clone, fetch); a token that can WRITE is what "no token" rows are about
export const writeTokenPosts = (r: Run) => tokenPosts(r).filter((c) => Object.values((c.body?.permissions ?? {}) as Record<string, string>).includes("write"));
export const deletes = (r: Run) => apiCalls(r).filter((c) => c.method === "DELETE" && c.url === "/installation/token");
export const SECRET_MARKS = (r: Run) => [PEM_LINE, "eyJ", "ghs_", MARK].filter((m) => r.out.includes(m));
