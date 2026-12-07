// Stubs for tests/integration/setup-repo.test.ts: a fake `gh` that keeps a small GitHub in a JSON state file and
// logs every call, and a fake browser opener (`xdg-open`) that plays the person's clicks. Not a test file.
// No real network or GitHub call: the only HTTP is to the script's own server on 127.0.0.1.

import { generateKeyPairSync } from "node:crypto";

// a real (throwaway) RSA key: the script signs an App token (JWT) with it, and the fake API checks the signature
const KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const PEM = KEYS.privateKey.export({ type: "pkcs1", format: "pem" }).toString().trim();
export const PUBLIC_PEM = KEYS.publicKey.export({ type: "spki", format: "pem" }).toString();
export const APP_ID = 777;

export interface StubState {
  user: { login: string; id: number; plan: { name: string } };
  repo: { full_name: string; id: number; private: boolean; owner: { login: string; type: string }; permissions: { admin: boolean }; allow_forking?: boolean };
  labels: string[];
  envs: Record<string, { custom: boolean; policies: { id: number; name: string; type: string }[]; vars: Record<string, string>; secrets: Record<string, string> }>;
  workflow: { default_workflow_permissions: string; can_approve_pull_request_reviews: boolean };
  policies: { id: number; name: string; body: unknown }[];
  installations: { id: number; app_id: number; repos: string[] | "ALL" }[];
  installReaches?: string[] | "ALL"; // what the fake person's Install click grants (default: only the repo)
  appOwner?: string; // the account the browser made the App under (default: the signed-in user)
  protection: unknown;
  nextId: number;
}

export function freshState(over: Partial<StubState> = {}): StubState {
  return {
    user: { login: "owner", id: 42, plan: { name: "free" } },
    repo: { full_name: "owner/erp", id: 9001, private: false, owner: { login: "owner", type: "User" }, permissions: { admin: true } },
    labels: [],
    envs: {},
    workflow: { default_workflow_permissions: "write", can_approve_pull_request_reviews: true },
    policies: [],
    installations: [],
    protection: null,
    nextId: 100,
    ...over,
  };
}

// The fake gh. STUB_STATE: state file; STUB_LOG: one JSON line per call {argv, method, path, body}.
export const GH_STUB = String.raw`#!/usr/bin/env node
const fs = require("fs");
const S = JSON.parse(fs.readFileSync(process.env.STUB_STATE, "utf8"));
const argv = process.argv.slice(2);
const save = () => fs.writeFileSync(process.env.STUB_STATE, JSON.stringify(S));
const log = (o) => fs.appendFileSync(process.env.STUB_LOG, JSON.stringify(o) + "\n");
const out = (o) => { process.stdout.write(JSON.stringify(o)); process.exit(0); };
const fail = (code) => { process.stderr.write("gh: Not Found (HTTP " + code + ")\n"); process.exit(1); };
const stdin = () => { try { return fs.readFileSync(0, "utf8"); } catch { return ""; } };
if (argv[0] === "auth") process.exit(0);
if (argv[0] === "secret" && argv[1] === "set") {
  const name = argv[2], env = argv[argv.indexOf("--env") + 1];
  const v = stdin();
  log({ argv: ["secret", "set", name, "--env", env], method: "SECRET", path: env + "/" + name, body: v === process.env.STUB_PEM ? "<the pem>" : "<other value>" });
  S.envs[env].secrets[name] = v; save(); process.exit(0);
}
if (argv[0] !== "api") { process.stderr.write("stub gh: unknown " + argv.join(" ")); process.exit(3); }
let method = "GET", path = "", body = {}, input = false;
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--method") method = argv[++i];
  else if (a === "-H") i++;
  else if (a === "--input") { input = true; i++; }
  else if (a === "-f" || a === "-F") { const [k, ...v] = argv[++i].split("="); let val = v.join("="); if (a === "-F" && (val === "true" || val === "false")) val = val === "true"; body[k] = val; }
  else path = a;
}
if (input) body = JSON.parse(stdin() || "{}");
const [p, q] = path.split("?");
log({ method, path: p, body: method === "GET" ? undefined : body });
const R = "repos/" + S.repo.full_name;
let m;
if (p === "user" && method === "GET") out(S.user);
if (p === R && method === "GET") out(S.repo);
if (p === R && method === "PATCH") { Object.assign(S.repo, body); save(); out(S.repo); }
if ((m = p.match(/^repos\/[^/]+\/[^/]+\/labels\/(.+)$/))) { if (S.labels.includes(m[1])) out({ name: m[1] }); fail(404); }
if (p === R + "/labels" && method === "POST") { S.labels.push(body.name); save(); out({ name: body.name }); }
if ((m = p.match(/^repos\/[^/]+\/[^/]+\/environments\/([^/]+)$/))) {
  const e = m[1];
  if (method === "PUT") { S.envs[e] = S.envs[e] || { custom: false, policies: [], vars: {}, secrets: {} }; S.envs[e].custom = !!body.deployment_branch_policy?.custom_branch_policies; save(); }
  if (!S.envs[e]) fail(404);
  out({ name: e, deployment_branch_policy: S.envs[e].custom ? { protected_branches: false, custom_branch_policies: true } : null });
}
if ((m = p.match(/^repos\/[^/]+\/[^/]+\/environments\/([^/]+)\/deployment-branch-policies(?:\/(\d+))?$/))) {
  const E = S.envs[m[1]]; if (!E) fail(404);
  if (method === "GET") out({ total_count: E.policies.length, branch_policies: E.policies });
  if (method === "POST") { E.policies.push({ id: S.nextId++, name: body.name, type: body.type }); save(); out({}); }
  if (method === "DELETE") { E.policies = E.policies.filter((x) => String(x.id) !== m[2]); save(); process.exit(0); }
}
if ((m = p.match(/^repos\/[^/]+\/[^/]+\/environments\/([^/]+)\/variables(?:\/([^/]+))?$/))) {
  const E = S.envs[m[1]]; if (!E) fail(404);
  if (method === "GET") { if (m[2] in E.vars) out({ name: m[2], value: E.vars[m[2]] }); fail(404); }
  if (method === "PATCH") { if (!(m[2] in E.vars)) fail(404); E.vars[m[2]] = body.value; save(); process.exit(0); }
  if (method === "POST") { E.vars[body.name] = body.value; save(); out({}); }
}
if ((m = p.match(/^repos\/[^/]+\/[^/]+\/environments\/([^/]+)\/secrets\/([^/]+)$/))) {
  const E = S.envs[m[1]]; if (E && m[2] in E.secrets) out({ name: m[2] }); fail(404);
}
if (p === R + "/actions/permissions/workflow") { if (method === "PUT") { Object.assign(S.workflow, body); save(); process.exit(0); } out(S.workflow); }
if ((m = p.match(/^repos\/[^/]+\/[^/]+\/actions\/policies(?:\/(\d+))?$/))) {
  if (method === "GET" && m[1]) out(S.policies.find((y) => String(y.id) === m[1]).body);
  if (method === "GET") out(S.policies.map((x) => ({ id: x.id, name: x.name })));
  if (method === "POST") { S.policies.push({ id: S.nextId++, name: body.name, body }); save(); out({}); }
  if (method === "PUT") { const x = S.policies.find((y) => String(y.id) === m[1]); x.body = body; save(); out({}); }
}
if ((m = p.match(/^app-manifests\/([^/]+)\/conversions$/)) && method === "POST") out({ id: ${APP_ID}, slug: "erp-merge-gate-ab12", owner: { login: S.appOwner || S.user.login }, pem: process.env.STUB_PEM });
if (p === "apps/${APP_ID}") out({ slug: "erp-merge-gate-ab12" });
if (p === R + "/branches/main/protection" && method === "PUT") { if (S.repo.private && S.user.plan.name === "free") fail(403); S.protection = body; save(); out({}); }
process.stderr.write("stub gh: no route " + method + " " + p + "\n"); fail(404);
`;

// The fake browser: plays the person's clicks. For the local page it reads the form's state and calls back with a
// code; for GitHub's install page it records an installation and calls back with its id.
export const OPEN_STUB = String.raw`#!/usr/bin/env node
const fs = require("fs");
const url = process.argv[2];
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ method: "OPEN", path: url }) + "\n");
const base = "http://127.0.0.1:" + process.env.SETUP_PORT;
(async () => {
  if (url === base + "/") {
    const html = await (await fetch(url)).text();
    const state = decodeURIComponent(html.match(/state=([^"&]+)/)[1]);
    if (!html.includes("https://github.com/settings/apps/new")) process.exit(4);
    fs.writeFileSync(process.env.STUB_MANIFEST, html.match(/name="manifest" value="([^"]*)"/)[1]);
    await fetch(base + "/done?code=abcdef0123456789abcdef&state=" + state);
  } else if (url.startsWith("https://github.com/apps/")) {
    const S = JSON.parse(fs.readFileSync(process.env.STUB_STATE, "utf8"));
    S.installations.push({ id: 55, app_id: ${APP_ID}, repos: S.installReaches || [S.repo.full_name] });
    fs.writeFileSync(process.env.STUB_STATE, JSON.stringify(S));
    await fetch(base + "/done?installation_id=55&setup_action=install");
  }
})();
`;

// The fake api.github.com for the App's own calls (JWT, installation token). A separate process, so it keeps serving
// while the test waits for the script. Prints its port on stdout. Checks the JWT's signature with STUB_PUBLIC_PEM.
export const API_STUB = String.raw`
const http = require("http"), fs = require("fs"), crypto = require("crypto");
const srv = http.createServer((req, res) => {
  const S = JSON.parse(fs.readFileSync(process.env.STUB_STATE, "utf8"));
  const auth = req.headers.authorization || "";
  fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ method: "API " + req.method, path: req.url }) + "\n");
  const send = (code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(o === undefined ? "" : JSON.stringify(o)); };
  const jwtOk = () => {
    const [h, p, sig] = auth.replace(/^Bearer /, "").split(".");
    if (!sig) return false;
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    return crypto.verify("RSA-SHA256", Buffer.from(h + "." + p), process.env.STUB_PUBLIC_PEM, Buffer.from(sig, "base64url")) && claims.iss === String(${APP_ID});
  };
  const inst = S.installations.filter((i) => i.app_id === ${APP_ID});
  if (req.url.startsWith("/app/installations?")) return jwtOk() ? send(200, inst.map((i) => ({ id: i.id, account: { login: S.repo.owner.login } }))) : send(401, {});
  let m;
  if ((m = req.url.match(/^\/app\/installations\/(\d+)\/access_tokens$/)) && req.method === "POST") {
    if (!jwtOk()) return send(401, {});
    const i = inst.find((x) => String(x.id) === m[1]);
    return send(201, { token: "inst-" + i.id, repository_selection: i.repos === "ALL" ? "all" : "selected" });
  }
  const i = inst.find((x) => auth === "token inst-" + x.id);
  if (!i) return send(401, {});
  if (req.url.startsWith("/installation/repositories")) return send(200, { repositories: i.repos.map((r) => ({ full_name: r })) });
  if (req.url === "/installation/token" && req.method === "DELETE") return send(204);
  send(404, {});
});
srv.listen(0, "127.0.0.1", () => console.log(srv.address().port));
`;
