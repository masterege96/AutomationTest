// Fixture for the task 6c tests (run-task*.test.ts): scripts/run-task.sh run end to end with no Docker, Claude or
// GitHub. Not a test file. Built on gate-app-fixture.ts (fake GitHub API on 127.0.0.1, fake gh, sample framework):
//   - the sample framework also holds the runner (run-task.sh, lib/runner.mjs, lib/engine/**), leak-check.mjs, the real
//     gate-check.sh and workspace.sh (report runs them; gh is the fake), the template checks and three role files;
//   - remote/erp.git (bare) is "https://github.com/owner/erp.git" through url.insteadOf in the temp HOME's .gitconfig,
//     and the fake API reads PR heads from it; remote/ws-acme.git is the workspace's origin; ws/ is the person's checkout
//     with a brief tasks/3/TASK_BRIEF.md and deny.txt;
//   - bin/docker (FAKE_DOCKER) logs every argv, answers version (GATE_TEST_DOCKER_VERSION "<engine>|<platform>"),
//     ps (docker/ps.txt), inspect and network, keeps `create`'s argv and on `start -a` runs the fake engine
//     (FAKE_ENGINE) with the --mount sources as WORK, IN and SECRET; `kill` and `rm` stop it; GATE_TEST_DOCKER names a
//     fault (down, network-open, proxy-down, extra-mount, swap-mount, inspect-env|user|image|nnp|pid|ipc|userns);
//   - bin/gitleaks exits GATE_TEST_GITLEAKS (default 0); bin/git logs push/clone/ls-remote/fetch/commit-tree argv
//     (whether the push token variable and GIT_CONFIG_NOSYSTEM were set; a push with the token sleeps
//     GATE_TEST_PUSH_SLEEP seconds first), then runs the real git.
// GATE_TEST_PLAN (JSON, per step build|security|review) tells the fake engine what to do: write {path: text},
// symlink {path: target}, fifo [path], hardlink {new: existing}, rm [path], sleep <s>, cost <number or raw JSON text>,
// result <text>, stdout <raw>, exit <code>, exec [argv] (a host command, to move things under the runner's feet). Marker values stand in for every secret (CLAUDE_TOKEN).
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  freshState, git, goodProtection, REPO, ROOT, run, setup, type Fx, type Run, type State,
} from "./gate-app-fixture";

export const CLAUDE_TOKEN = "sk-ant-oat01-ZqClaudeMarker" + "4711abcdefghijklmnop";
export const IMAGE = "sha256:" + "e".repeat(64);
export const BRANCH = "feat/3-add-feature";
const exe = (p: string, text: string) => { writeFileSync(p, text); chmodSync(p, 0o755); };

export const FAKE_DOCKER = String.raw`#!/usr/bin/env node
const fs = require("fs"), path = require("path"), cp = require("child_process"), crypto = require("crypto");
const argv = process.argv.slice(2);
const D = process.env.GATE_TEST_DOCKER_DIR;
fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify({ docker: argv }) + "\n");
const mode = process.env.GATE_TEST_DOCKER || "";
const out = (s) => process.stdout.write(s + "\n");
const a0 = argv[0], a1 = argv[1];
if (a0 === "version") { if (mode === "down") { process.stderr.write("Cannot connect to the Docker daemon\n"); process.exit(1); } out(process.env.GATE_TEST_DOCKER_VERSION || "27.3.1|Docker Engine - Community"); process.exit(0); }
if (a0 === "ps") { try { process.stdout.write(fs.readFileSync(path.join(D, "ps.txt"), "utf8")); } catch {} process.exit(0); }
if (a0 === "image" && a1 === "inspect") { const n = argv[argv.length - 1]; out(n.startsWith("sha256:") ? n : process.env.GATE_TEST_IMAGE); process.exit(0); }
if (a0 === "network" && a1 === "inspect") {
  if (argv[2] !== "--format" && !fs.existsSync(path.join(D, "net"))) process.exit(1); // setup: not made yet
  out(mode === "network-open" ? "false" : "true"); process.exit(0);
}
if (a0 === "network" && a1 === "create") { fs.writeFileSync(path.join(D, "net"), ""); process.exit(0); }
if (a0 === "container" && a1 === "inspect" && argv[2] === "--format") { out(mode === "proxy-down" ? "false" : "true"); process.exit(0); }
const parse = (av) => {
  const c = { mounts: [], env: [], capDrop: [], secOpt: [], net: "", ro: false, priv: false, user: "", image: "" };
  for (let i = 1; i < av.length; i++) {
    const x = av[i];
    if (x === "--mount") { const o = Object.fromEntries(av[++i].split(",").map((kv) => { const j = kv.indexOf("="); return j < 0 ? [kv, true] : [kv.slice(0, j), kv.slice(j + 1)]; }));
      c.mounts.push({ Type: o.type, Source: o.source, Destination: o.target, RW: !o.readonly }); }
    else if (x === "-e") c.env.push(av[++i]);
    else if (x === "--network") c.net = av[++i];
    else if (x === "--cap-drop") c.capDrop.push(av[++i]);
    else if (x === "--read-only") c.ro = true;
    else if (x === "--privileged") c.priv = true;
    else if (x === "--user") c.user = av[++i];
    else if (x === "--security-opt") c.secOpt.push(av[++i]);
    else if (/^sha256:/.test(x) && !c.image) c.image = x;
  }
  return c;
};
if (a0 === "create") {
  const id = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(path.join(D, id + ".json"), JSON.stringify(argv));
  out(id); process.exit(0);
}
if (a0 === "container" && a1 === "inspect") {
  const av = JSON.parse(fs.readFileSync(path.join(D, argv[2] + ".json"), "utf8"));
  const c = parse(av);
  if (mode === "extra-mount") c.mounts.push({ Type: "bind", Source: process.env.HOME, Destination: "/host", RW: true });
  if (mode === "swap-mount") c.mounts.find((m) => m.Destination === "/work").Source = process.env.HOME; // same count, another source
  if (mode === "inspect-env") c.env.push("GH_TOKEN=ghs_x");
  const hc = { Privileged: c.priv, NetworkMode: c.net, ReadonlyRootfs: c.ro, CapDrop: c.capDrop, CapAdd: null, Devices: [], SecurityOpt: c.secOpt, PidMode: "", IpcMode: "private", UsernsMode: "" };
  let user = c.user, image = c.image;
  if (mode === "inspect-user") user = "0:0";
  if (mode === "inspect-image") image = "sha256:" + "f".repeat(64);
  if (mode === "inspect-nnp") hc.SecurityOpt = [];
  if (mode === "inspect-pid") hc.PidMode = "host";
  if (mode === "inspect-ipc") hc.IpcMode = "container:abc";
  if (mode === "inspect-userns") hc.UsernsMode = "host";
  out(JSON.stringify([{ Id: argv[2], Image: image, Mounts: c.mounts, HostConfig: hc, Config: { User: user, Image: c.image, Env: ["PATH=/usr/bin", ...c.env] } }]));
  process.exit(0);
}
if (a0 === "start") {
  const id = argv[2];
  const c = parse(JSON.parse(fs.readFileSync(path.join(D, id + ".json"), "utf8")));
  const src = (d) => (c.mounts.find((m) => m.Destination === d) || {}).Source;
  const env = { PATH: process.env.PATH, GATE_TEST_LOG: process.env.GATE_TEST_LOG, GATE_TEST_PLAN: process.env.GATE_TEST_PLAN || "{}",
    WORK: src("/work"), WORK_RW: String((c.mounts.find((m) => m.Destination === "/work") || {}).RW), IN: src("/in"), SECRET: src("/run/secrets/claude"),
    ENGINE_ENV: JSON.stringify(c.env) };
  const ch = cp.spawn(process.execPath, [process.env.GATE_TEST_ENGINE], { env, stdio: ["ignore", "inherit", "inherit"] });
  fs.writeFileSync(path.join(D, id + ".pid"), String(ch.pid));
  ch.on("close", (code, sig) => process.exit(sig ? 137 : code));
  return;
}
if (a0 === "kill") { try { process.kill(Number(fs.readFileSync(path.join(D, argv[1] + ".pid"), "utf8")), "SIGKILL"); } catch {} process.exit(0); }
if (a0 === "rm") { try { process.kill(Number(fs.readFileSync(path.join(D, argv[argv.length - 1] + ".pid"), "utf8")), "SIGKILL"); } catch {} process.exit(0); }
if (["build", "run", "network"].includes(a0)) { if (a0 === "build") out("sha256:" + "e".repeat(64)); process.exit(0); }
process.stderr.write("fake docker: unknown " + a0 + "\n"); process.exit(3);
`;

export const FAKE_ENGINE = String.raw`
const fs = require("fs"), path = require("path"), cp = require("child_process");
const W = process.env.WORK, IN = process.env.IN;
const prompt = fs.readFileSync(path.join(IN, "prompt.md"), "utf8");
const step = (/^Runner step: ([a-z]+)/.exec(prompt) || [])[1] || "?";
const plan = (JSON.parse(process.env.GATE_TEST_PLAN || "{}")[step]) || {};
let secret = ""; try { secret = fs.readFileSync(process.env.SECRET, "utf8"); } catch {}
fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify({ engine: step, workRw: process.env.WORK_RW, secretOk: secret.trim().startsWith("sk-ant-"), env: JSON.parse(process.env.ENGINE_ENV) }) + "\n");
const defaults = { build: { write: { "src/feature.ts": "export const feature = 1;\n" } }, security: { result: "Result: PASS\nNo findings." }, review: { result: "Result: APPROVE\nLooks fine." } };
const p = Object.keys(plan).length ? plan : defaults[step] || {};
const at = (r) => path.join(W, ...r.split("/"));
for (const [r, t] of Object.entries(p.write || {})) { fs.mkdirSync(path.dirname(at(r)), { recursive: true }); fs.writeFileSync(at(r), t); }
for (const [r, t] of Object.entries(p.symlink || {})) { fs.mkdirSync(path.dirname(at(r)), { recursive: true }); fs.symlinkSync(t, at(r)); }
for (const r of p.fifo || []) cp.execFileSync("mkfifo", [at(r)]);
for (const [n, e] of Object.entries(p.hardlink || {})) fs.linkSync(at(e), at(n));
for (const r of p.rm || []) fs.rmSync(at(r));
if (p.exec) cp.execFileSync(p.exec[0], p.exec.slice(1), { stdio: "ignore" });
if (p.sleep) cp.execFileSync("sleep", [String(p.sleep)]);
if (p.stdout !== undefined) { process.stdout.write(p.stdout); process.exit(p.exit ?? 0); }
const cost = p.cost === undefined ? "0.25" : (typeof p.cost === "number" ? String(p.cost) : p.cost);
process.stdout.write('{"type":"result","subtype":"success","is_error":false,"total_cost_usd":' + cost + ',"result":' + JSON.stringify(p.result ?? "Done.") + ',"extra":{"x":1}}\n');
process.exit(p.exit ?? 0);
`;

const FAKE_GITLEAKS = `#!/usr/bin/env bash
printf '{"gitleaks": true}\\n' >> "$GATE_TEST_LOG"
exit "\${GATE_TEST_GITLEAKS:-0}"
`;
const fakeGit = (real: string) => String.raw`#!/usr/bin/env node
const fs = require("fs"), cp = require("child_process");
const argv = process.argv.slice(2);
if (argv.some((a) => ["push", "clone", "ls-remote", "fetch", "commit-tree"].includes(a)) && process.env.GATE_TEST_LOG)
  fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify({ git: argv, tokEnv: !!process.env.GATE_RUNNER_PUSH_TOKEN, nosys: process.env.GIT_CONFIG_NOSYSTEM ?? null }) + "\n");
if (argv.includes("push") && process.env.GATE_RUNNER_PUSH_TOKEN && process.env.GATE_TEST_PUSH_SLEEP) cp.execFileSync("sleep", [process.env.GATE_TEST_PUSH_SLEEP]);
const r = cp.spawnSync(${JSON.stringify(real)}, argv, { stdio: "inherit" });
process.exit(r.status === null ? 1 : r.status);
`;

export const BRIEF = (o: { allowed?: string; branch?: string; title?: string; why?: string; summary?: string } = {}) => `# ${o.title ?? "Task 3: add a feature"}

| Field | Value |
|-------|-------|
| State | READY |
${o.branch === "" ? "" : `| Branch | \`${o.branch ?? BRANCH}\` |\n`}| Owner role | backend-dev |

## Why

${o.why ?? "Add a small feature to the app."}
${o.summary === undefined ? "" : `\n## Summary\n\n${o.summary}\n`}
## Scope

**Allowed paths**

\`\`\`
${o.allowed ?? "src/**\ndocs/notes.md   # a note"}
\`\`\`
`;

export interface Rx extends Fx { remote: string; bare: string; wsBare: string; runnerDir: string; tokenFile: string; dockerDir: string; engine: string }
export function ready(over: (s: State) => void = () => {}): State {
  const s = freshState();
  s.repos[REPO].protection = goodProtection();
  over(s);
  return s;
}
export interface RxOpts { brief?: string; deny?: string; appFiles?: Record<string, string>; token?: string | null; mode?: number; record?: Record<string, unknown> | null }
export function rxSetup(state: State = ready(), o: RxOpts = {}): Rx {
  const fx = setup(state);
  // the framework: the runner and what it runs from the framework checkout
  const files = ["run-task.sh", "gate-check.sh", "leak-check.mjs", "lib/runner.mjs", "lib/scan.mjs", "lib/workspace.sh", "template/checks.txt", "template/gitleaks.toml"];
  for (const d of readdirSync(join(ROOT, "scripts", "lib", "engine"), { recursive: true }) as string[]) files.push(`lib/engine/${d}`);
  for (const f of files) {
    const src = join(ROOT, "scripts", f);
    if (spawnSync("test", ["-d", src]).status === 0) { mkdirSync(join(fx.fw, "scripts", f), { recursive: true }); continue; }
    mkdirSync(dirname(join(fx.fw, "scripts", f)), { recursive: true });
    copyFileSync(src, join(fx.fw, "scripts", f));
  }
  mkdirSync(join(fx.fw, "roles"));
  for (const r of ["backend-dev", "security", "code-reviewer"]) copyFileSync(join(ROOT, "roles", `${r}.md`), join(fx.fw, "roles", `${r}.md`));
  git(fx.fw, "add", "-A");
  git(fx.fw, "commit", "-q", "-m", "runner");
  git(fx.fw, "update-ref", "refs/remotes/origin/main", "HEAD");
  // the app repo on "GitHub"
  const remote = join(fx.tmp, "remote"), bare = join(remote, "erp.git"), seed = join(fx.tmp, "seed");
  mkdirSync(seed, { recursive: true });
  for (const [p, t] of Object.entries(o.appFiles ?? { "README.md": "# erp\n", "src/app.ts": "export const app = 1;\n", "docs/notes.md": "notes\n" })) {
    mkdirSync(dirname(join(seed, p)), { recursive: true });
    writeFileSync(join(seed, p), t);
  }
  git(seed, "init", "-q", "-b", "main"); git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "app");
  git(fx.tmp, "clone", "-q", "--bare", seed, bare);
  const st = JSON.parse(readFileSync(fx.stateFile, "utf8")) as State;
  st.bare = bare;
  writeFileSync(fx.stateFile, JSON.stringify(st));
  writeFileSync(join(fx.home, ".gitconfig"), `[url "file://${bare}"]\n\tinsteadOf = https://github.com/owner/erp.git\n\tpushInsteadOf = https://github.com/owner/erp.git\n[user]\n\tname = Person\n\temail = person@example.com\n`);
  // the workspace: the person's checkout with origin remote/ws-acme.git
  writeFileSync(join(fx.ws, "deny.txt"), o.deny ?? "# deny list\ndeny zqcustomersecretvalue\n");
  mkdirSync(join(fx.ws, "tasks", "3"), { recursive: true });
  writeFileSync(join(fx.ws, "tasks", "3", "TASK_BRIEF.md"), o.brief ?? BRIEF());
  git(fx.ws, "add", "-A"); git(fx.ws, "commit", "-q", "-m", "brief");
  const wsBare = join(remote, "ws-acme.git");
  git(fx.tmp, "clone", "-q", "--bare", fx.ws, wsBare);
  git(fx.ws, "remote", "add", "origin", wsBare);
  git(fx.ws, "fetch", "-q", "origin");
  // the runner's folder: token file and engine record
  const runnerDir = join(fx.home, ".gate-runner"), tokenFile = join(runnerDir, "claude-token");
  mkdirSync(runnerDir, { mode: 0o700 });
  if (o.token !== null) { writeFileSync(tokenFile, `${o.token ?? CLAUDE_TOKEN}\n`); chmodSync(tokenFile, o.mode ?? 0o600); }
  if (o.record !== null) writeFileSync(join(runnerDir, "engine.json"), JSON.stringify(o.record ?? { image: IMAGE, network: "gate-runner-net", proxy: "gate-runner-egress" }));
  // fakes on PATH
  const dockerDir = join(fx.tmp, "docker");
  mkdirSync(dockerDir);
  exe(join(fx.bin, "docker"), FAKE_DOCKER);
  exe(join(fx.bin, "gitleaks"), FAKE_GITLEAKS);
  const realGit = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  exe(join(fx.bin, "git"), fakeGit(realGit));
  const engine = join(fx.tmp, "engine.js");
  writeFileSync(engine, FAKE_ENGINE);
  return { ...fx, remote, bare, wsBare, runnerDir, tokenFile, dockerDir, engine };
}
export type Plan = Record<string, Record<string, unknown>>;
export function runTask(rx: Rx, extra: Record<string, string | undefined> = {}, plan: Plan = {}, args?: string[], wrap?: (cmd: string[]) => string[]): Promise<Run> {
  return run(rx, "run-task.sh", args ?? ["--workspace", rx.ws, "--task", "3"], {
    GATE_TEST_DOCKER_DIR: rx.dockerDir, GATE_TEST_ENGINE: rx.engine, GATE_TEST_IMAGE: IMAGE, GATE_TEST_PLAN: JSON.stringify(plan), ...extra,
  }, wrap, 180_000);
}
// killWhen: a wrap for runTask that sends <signal> to the runner (run-task.sh execs node) once the log holds <text>;
// with group, to its whole process group (as Ctrl+C in a terminal does: git and other children get it too). With
// again (seconds), the same signal is sent a second time that long after the first.
export const killWhen = (log: string, text: string, signal = "TERM", o: { group?: boolean; again?: number } = {}) => (cmd: string[]) => ["bash", "-c",
  'L=$1 K=$2 S=$3 G=$4 A=$5; shift 5; set -m; "$@" & p=$!; exec 2>/dev/null; t=$p; [ "$G" = 1 ] && t=-$p; '
  + 'for i in $(seq 1 900); do grep -qF -- "$K" "$L" && break; sleep 0.1; done; kill -"$S" -- "$t"; '
  + 'if [ "$A" != 0 ]; then sleep "$A"; kill -"$S" -- "$t"; fi; wait "$p"',
  "kill-when", log, text, signal, o.group ? "1" : "0", String(o.again ?? 0), ...cmd];
export const dockerCalls = (r: Run) => r.calls.filter((c) => (c as { docker?: string[] }).docker).map((c) => (c as { docker: string[] }).docker);
export const engineCalls = (r: Run) => r.calls.filter((c) => (c as { engine?: string }).engine) as unknown as { engine: string; workRw: string; secretOk: boolean; env: string[] }[];
export const gitCalls = (r: Run) => r.calls.filter((c) => (c as { git?: string[] }).git) as unknown as { git: string[]; tokEnv: boolean; nosys: string | null }[];
export const remoteBranch = (rx: Rx) => spawnSync("git", ["--git-dir", rx.bare, "rev-parse", "-q", "--verify", `refs/heads/${BRANCH}`], { encoding: "utf8" }).stdout.trim();
export const lastLine = (r: Run) => r.stderr.trim().split("\n").pop() ?? "";
export function metrics(rx: Rx): Record<string, unknown>[] {
  const d = join(rx.ws, "runs", "3");
  let names: string[] = [];
  try { names = readdirSync(d); } catch { return []; }
  return names.sort().map((n) => JSON.parse(readFileSync(join(d, n), "utf8")) as Record<string, unknown>);
}
export function scratchDirs(rx: Rx): string[] {
  try { return readdirSync(join(rx.runnerDir, "scratch")).map((n) => join(rx.runnerDir, "scratch", n)); } catch { return []; }
}
