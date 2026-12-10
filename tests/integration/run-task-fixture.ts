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
//     GATE_TEST_PUSH_SLEEP seconds first), then runs the real git (GATE_TEST_GIT: drop-pkg or commit-other-tree, X5).
// GATE_TEST_PLAN (JSON, per step build|security|review) tells the fake engine what to do: write {path: text},
// symlink {path: target}, fifo [path], hardlink {new: existing}, rm [path], sleep <s>, cost <number or raw JSON text>,
// result <text>, stdout <raw>, exit <code>, exec [argv] (a host command, to move things under the runner's feet). Marker values stand in for every secret (CLAUDE_TOKEN).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
  const name = argv[argv.length - 1];
  if (argv[2] !== "--format" && !fs.existsSync(path.join(D, "net-" + name))) process.exit(1); // setup: not made yet
  out(mode === "network-open" || (mode === "npm-network-open" && name === "gate-runner-npm-net") ? "false" : "true"); process.exit(0);
}
// volumes (6d Q6): a folder D/vol/<name> with its owner pid in D/vol/<name>.pid; GATE_TEST_DOCKER=volume-fail refuses create
const VD = path.join(D, "vol");
const volDir = (n) => path.join(VD, n);
if (a0 === "volume" && a1 === "create") {
  if (mode === "volume-fail") { process.stderr.write("fake docker: no space\n"); process.exit(1); }
  const name = argv[argv.length - 1];
  const labels = Object.fromEntries(argv.flatMap((a, i) => (a === "--label" ? [argv[i + 1].split("=")] : [])));
  fs.mkdirSync(volDir(name), { recursive: true });
  fs.writeFileSync(volDir(name) + ".pid", labels["gate-runner.pid"] || "");
  // volume-exists: as Docker does for a name made beforehand, the labels of this create are not applied
  fs.writeFileSync(volDir(name) + ".labels", JSON.stringify(mode === "volume-exists" ? { ...labels, "gate-runner.nonce": "made-beforehand" } : labels));
  out(name); process.exit(0);
}
if (a0 === "volume" && a1 === "inspect") {
  const n = argv[argv.length - 1];
  let labels = {}; try { labels = JSON.parse(fs.readFileSync(volDir(n) + ".labels", "utf8")); } catch { process.exit(1); }
  out(JSON.stringify([{ Name: n, Driver: "local", Labels: labels, Options: null }])); process.exit(0);
}
if (a0 === "volume" && a1 === "rm") { const n = argv[argv.length - 1]; for (const x of ["", ".pid", ".labels"]) fs.rmSync(volDir(n) + x, { recursive: true, force: true }); process.exit(0); }
if (a0 === "volume" && a1 === "ls") {
  let names = []; try { names = fs.readdirSync(VD).filter((n) => n.endsWith(".pid")); } catch {}
  for (const f of names) out(f.slice(0, -4) + " " + fs.readFileSync(path.join(VD, f), "utf8"));
  process.exit(0);
}
if (a0 === "network" && a1 === "create") { fs.writeFileSync(path.join(D, "net-" + argv[argv.length - 1]), ""); process.exit(0); }
if (a0 === "container" && a1 === "inspect" && argv[2] === "--format") { const name = argv[argv.length - 1]; out(mode === "proxy-down" || (mode === "npm-proxy-down" && name === "gate-runner-npm-egress") ? "false" : "true"); process.exit(0); }
const parse = (av) => {
  const c = { mounts: [], env: [], capDrop: [], secOpt: [], net: "", ro: false, priv: false, user: "", image: "", cmd: [] };
  for (let i = 1; i < av.length; i++) {
    const x = av[i];
    if (x === "--mount") { const o = Object.fromEntries(av[++i].split(",").map((kv) => { const j = kv.indexOf("="); return j < 0 ? [kv, true] : [kv.slice(0, j), kv.slice(j + 1)]; }));
      c.mounts.push(o.type === "volume" ? { Type: "volume", Name: o.source, Source: "/var/lib/docker/volumes/" + o.source + "/_data", Destination: o.target, RW: !o.readonly, nocopy: !!o["volume-nocopy"] }
        : { Type: o.type, Source: o.source, Destination: o.target, RW: !o.readonly }); }
    else if (x === "-e") c.env.push(av[++i]);
    else if (x === "--network") c.net = av[++i];
    else if (x === "--cap-drop") c.capDrop.push(av[++i]);
    else if (x === "--read-only") c.ro = true;
    else if (x === "--privileged") c.priv = true;
    else if (x === "--user") c.user = av[++i];
    else if (x === "--security-opt") c.secOpt.push(av[++i]);
    else if (/^sha256:/.test(x) && !c.image) { c.image = x; c.cmd = av.slice(i + 1); break; }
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
  const kind = c.mounts.some((m) => m.Destination === "/install") ? "install" : c.mounts.some((m) => m.Destination === "/work/node_modules") ? "test" : c.mounts.some((m) => m.Destination === "/walker") ? "walk" : "engine";
  if (mode === "volume-as-bind" && kind === "test") { const m = c.mounts.find((x) => x.Destination === "/work/node_modules"); m.Type = "bind"; m.Source = process.env.HOME; delete m.Name; }
  if (mode === "volume-other" && kind === "test") c.mounts.find((x) => x.Destination === "/work/node_modules").Name = "gate-run-other-nm1";
  if (mode === "volume-rw" && kind === "test") c.mounts.find((x) => x.Destination === "/work/node_modules").RW = true;
  if (mode === "volume-type" && kind === "test") c.mounts.find((x) => x.Destination === "/work/node_modules").Type = "bind";
  if (mode === "tool-extra-mount" && kind !== "engine") c.mounts.push({ Type: "bind", Source: process.env.HOME, Destination: "/host", RW: true });
  if (mode === "tool-net" && kind === "test") c.net = "bridge";
  if (mode === "tool-token" && kind !== "engine") c.mounts.push({ Type: "bind", Source: "/x", Destination: "/run/secrets/claude", RW: false });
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
  const mnt = (d) => c.mounts.find((m) => m.Destination === d) || {};
  const src = (d) => (mnt(d).Type === "volume" ? volDir(mnt(d).Name) : mnt(d).Source);
  if (src("/walker")) {
    // the walk container: the runner's own walker, run here on the volume's folder in place of /nm
    const t = fs.mkdtempSync(path.join(D, "walker-"));
    for (const f of fs.readdirSync(src("/walker"))) fs.copyFileSync(path.join(src("/walker"), f), path.join(t, f));
    const w = path.join(t, "walk.mjs");
    fs.writeFileSync(w, fs.readFileSync(w, "utf8").replace('walkModules("/nm"', "walkModules(" + JSON.stringify(src("/nm")))); 
    fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify({ walk: c.cmd, net: c.net, mounts: c.mounts.map((m) => m.Destination + (m.RW ? ":rw" : ":ro")) }) + "\n");
    if (mode === "walk-garbage") { out("not json"); process.exit(0); }
    if (mode === "walk-exit") { out('{"files":1,"bytes":1}'); process.exit(1); }
    const ch = cp.spawn(process.execPath, [w, ...c.cmd.slice(2)], { stdio: ["ignore", "inherit", "inherit"] });
    fs.writeFileSync(path.join(D, id + ".pid"), String(ch.pid));
    ch.on("close", (code, sig) => process.exit(sig ? 137 : code));
    return;
  }
  const tool = src("/install") ? process.env.GATE_TEST_NPM : src("/work/node_modules") ? process.env.GATE_TEST_TESTER : "";
  if (tool) {
    const tenv = { PATH: process.env.PATH, GATE_TEST_LOG: process.env.GATE_TEST_LOG, GATE_TEST_PLAN: process.env.GATE_TEST_PLAN || "{}", GATE_TEST_REGISTRY: process.env.GATE_TEST_REGISTRY || "",
      GATE_TEST_DOCKER_DIR: D, INSTALL: src("/install") || "", NMDIR: src("/install/node_modules") || "", WORK: src("/work") || "", NM: src("/work/node_modules") || "", ARGV: JSON.stringify(c.cmd), CENV: JSON.stringify(c.env), NET: c.net,
      MOUNTS: JSON.stringify(c.mounts.map((m) => m.Destination + (m.RW ? ":rw" : ":ro"))) };
    const ch = cp.spawn(process.execPath, [tool], { env: tenv, stdio: ["ignore", "inherit", "inherit"] });
    fs.writeFileSync(path.join(D, id + ".pid"), String(ch.pid));
    ch.on("close", (code, sig) => process.exit(sig ? 137 : code));
    return;
  }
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

// FAKE_NPM: npm in the install container, against the fake registry (GATE_TEST_REGISTRY, JSON:
// { name: { version: { time, deps, scripts, bin, license, deprecated, files, symlinks, fifo, hardlink, setuid, bigMB } } }).
// `install --package-lock-only` resolves (old lockfile pins kept, --before honoured) and writes a v3 lockfile; `ci`
// writes node_modules from the lockfile. Lifecycle scripts "run" (a marker PWNED in the docker dir) unless all three
// switches are on: --ignore-scripts, NPM_CONFIG_IGNORE_SCRIPTS=true and ignore-scripts=true in --userconfig.
// GATE_TEST_PLAN.npm: { exit, stderr, lock (raw text written as the lockfile), rewriteLock, extra (a file next to
// node_modules), sleep }.
export const FAKE_NPM = String.raw`
const fs = require("fs"), path = require("path"), cp = require("child_process"), crypto = require("crypto");
const I = process.env.INSTALL, argv = JSON.parse(process.env.ARGV), env = JSON.parse(process.env.CENV);
const NMD = process.env.NMDIR || path.join(I, "node_modules"); // the volume (6d Q6)
const plan = (JSON.parse(process.env.GATE_TEST_PLAN || "{}").npm) || {};
let reg = {}; try { reg = JSON.parse(fs.readFileSync(process.env.GATE_TEST_REGISTRY, "utf8")); } catch {}
const ui = argv.indexOf("--userconfig");
// as npm 10: the user and global config files must differ (a flag wins over its NPM_CONFIG_ variable)
const cfg = (flag, name) => { const i = argv.indexOf(flag); if (i >= 0) return argv[i + 1]; const e = env.find((x) => x.startsWith(name + "=")); return e ? e.slice(name.length + 1) : ""; };
const userCfg = cfg("--userconfig", "NPM_CONFIG_USERCONFIG"), globalCfg = cfg("--globalconfig", "NPM_CONFIG_GLOBALCONFIG");
if (userCfg && userCfg === globalCfg) { process.stderr.write("Exit prior to config file resolving\ncause\ndouble-loading config \"" + globalCfg + "\" as \"global\", previously loaded as \"user\"\n"); process.exit(1); }
let rc = ""; try { rc = fs.readFileSync(path.join(I, path.basename(argv[ui + 1])), "utf8"); } catch {}
const ignore = argv.includes("--ignore-scripts") && env.includes("NPM_CONFIG_IGNORE_SCRIPTS=true") && /^ignore-scripts=true$/m.test(rc);
fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify({ npm: argv, env, net: process.env.NET, mounts: JSON.parse(process.env.MOUNTS), ignore, files: fs.readdirSync(I).sort() }) + "\n");
if (plan.sleep) cp.execFileSync("sleep", [String(plan.sleep)]);
if (plan.exit) { process.stderr.write(plan.stderr || "npm ERR! fake failure\n"); process.exit(plan.exit); }
const num = (v) => v.split(/[-+]/)[0].split(".").map(Number);
const cmp = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const sat = (v, r) => {
  if (r === "*" || r === "x") return true;
  const m = /^([\^~]?)([0-9.]+)$/.exec(r); if (!m) return false;
  const [a, b, c] = num(v), [x, y, z] = num(m[2]);
  if (m[1] === "") return cmp(v, m[2]) === 0;
  if (cmp(v, m[2]) < 0) return false;
  return m[1] === "^" ? a === x : a === x && b === y;
};
const pkg = JSON.parse(fs.readFileSync(path.join(I, "package.json"), "utf8"));
if (argv[1] === "install") {
  if (plan.lock !== undefined) { fs.writeFileSync(path.join(I, "package-lock.json"), plan.lock); process.exit(0); }
  const before = (argv.find((a) => a.startsWith("--before=")) || "").slice(9);
  let old = {}; try { old = JSON.parse(fs.readFileSync(path.join(I, "package-lock.json"), "utf8")).packages || {}; } catch {}
  const out = { "": { name: pkg.name, version: pkg.version, dependencies: pkg.dependencies, devDependencies: pkg.devDependencies } };
  const want = [...Object.entries(pkg.dependencies || {}).map(([n, r]) => [n, r, false]), ...Object.entries(pkg.devDependencies || {}).map(([n, r]) => [n, r, true])];
  while (want.length) {
    const [n, r, dev] = want.shift(); const k = "node_modules/" + n;
    if (out[k]) continue;
    let v;
    if (old[k] && sat(old[k].version, r)) v = old[k].version;
    else v = Object.keys(reg[n] || {}).filter((x) => sat(x, r) && (!before || reg[n][x].time <= before)).sort(cmp).pop();
    if (!v) { process.stderr.write("npm error code ETARGET\nnpm error notarget No matching version found for " + n + "@" + r + (before ? " with a date before " + new Date(before).toLocaleString() : "") + ".\n"); process.exit(1); }
    const m = reg[n][v];
    const e = { version: v, resolved: "https://registry.npmjs.org/" + n + "/-/" + n.replace(/^@[^/]+\//, "") + "-" + v + ".tgz", integrity: "sha512-" + crypto.createHash("sha512").update(n + v).digest("base64") };
    if (dev) e.dev = true;
    if (m.license) e.license = m.license;
    if (m.deps) e.dependencies = m.deps;
    if (m.bin) e.bin = m.bin;
    if (m.scripts && (m.scripts.install || m.scripts.postinstall || m.scripts.preinstall)) e.hasInstallScript = true;
    if (m.deprecated) e.deprecated = m.deprecated;
    out[k] = e;
    for (const [dn, dr] of Object.entries(m.deps || {})) want.push([dn, dr, dev]);
  }
  fs.writeFileSync(path.join(I, "package-lock.json"), JSON.stringify({ name: pkg.name, version: pkg.version, lockfileVersion: 3, requires: true, packages: out }, null, 2) + "\n");
  process.exit(0);
}
if (argv[1] === "ci") {
  const lock = JSON.parse(fs.readFileSync(path.join(I, "package-lock.json"), "utf8"));
  const binDir = path.join(NMD, ".bin");
  for (const [k, e] of Object.entries(lock.packages)) {
    if (!k) continue;
    const n = k.split("node_modules/").pop(), m = (reg[n] || {})[e.version] || {};
    const d = path.join(NMD, ...k.split("/").slice(1));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: n, version: e.version }));
    for (const [f, t] of Object.entries(m.files || {})) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
    for (const [f, t] of Object.entries(m.symlinks || {})) fs.symlinkSync(t, path.join(d, f));
    for (const f of m.fifo || []) cp.execFileSync("mkfifo", [path.join(d, f)]);
    for (const [f, t] of Object.entries(m.hardlink || {})) fs.linkSync(path.join(d, t), path.join(d, f));
    for (const f of m.setuid || []) fs.chmodSync(path.join(d, f), 0o4755);
    if (m.bigMB) fs.writeFileSync(path.join(d, "big.bin"), Buffer.alloc(m.bigMB << 20));
    for (const [b, t] of Object.entries(e.bin || {})) { fs.mkdirSync(binDir, { recursive: true }); fs.symlinkSync(path.relative(binDir, path.join(d, t)), path.join(binDir, b)); }
    if (!ignore && m.scripts && (m.scripts.postinstall || m.scripts.install)) fs.writeFileSync(path.join(process.env.GATE_TEST_DOCKER_DIR, "PWNED"), n);
  }
  if (!ignore && pkg.scripts && pkg.scripts.prepare) fs.writeFileSync(path.join(process.env.GATE_TEST_DOCKER_DIR, "PWNED"), "root prepare");
  if (plan.rewriteLock) fs.appendFileSync(path.join(I, "package-lock.json"), " ");
  if (plan.extra) fs.writeFileSync(path.join(I, plan.extra), "x");
  process.exit(0);
}
process.stderr.write("fake npm: unknown " + argv.join(" ") + "\n"); process.exit(3);
`;
// FAKE_TESTER: the test container. Logs its argv, env, mounts, network and what node_modules holds; then
// GATE_TEST_PLAN.test: { stdout (text), stdoutFile (raw bytes from a file), exit, sleep, write {path: text}, bigMB,
// files (that many empty files in the copy) }.
export const FAKE_TESTER = String.raw`
const fs = require("fs"), path = require("path"), cp = require("child_process");
const W = process.env.WORK, NM = process.env.NM;
const plan = (JSON.parse(process.env.GATE_TEST_PLAN || "{}").test) || {};
let nm = []; try { nm = fs.readdirSync(NM).sort(); } catch {}
let tree = []; const walk = (d, r) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === "node_modules") continue; const p = r ? r + "/" + e.name : e.name; if (e.isDirectory()) walk(path.join(d, e.name), p); else tree.push(p + "=" + fs.readFileSync(path.join(d, e.name), "utf8").length); } };
walk(W, "");
fs.appendFileSync(process.env.GATE_TEST_LOG, JSON.stringify({ test: JSON.parse(process.env.ARGV), env: JSON.parse(process.env.CENV), net: process.env.NET, mounts: JSON.parse(process.env.MOUNTS), nm, tree: tree.sort(), nmSrc: NM }) + "\n");
for (const [r, t] of Object.entries(plan.write || {})) { fs.mkdirSync(path.dirname(path.join(W, r)), { recursive: true }); fs.writeFileSync(path.join(W, r), t); }
if (plan.bigMB) fs.writeFileSync(path.join(W, "big.bin"), Buffer.alloc(plan.bigMB << 20));
if (plan.files) { fs.mkdirSync(path.join(W, "many")); for (let i = 0; i < plan.files; i++) fs.writeFileSync(path.join(W, "many", "f" + i), ""); }
const outBuf = Buffer.concat([plan.stdoutFile ? fs.readFileSync(plan.stdoutFile) : Buffer.alloc(0), Buffer.from(plan.stdout ?? "Tests: 1 passed\n")]);
process.stdout.write(outBuf, () => {
  if (plan.sleep) cp.execFileSync("sleep", [String(plan.sleep)]);
  process.exit(plan.exit ?? 0);
});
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
// GATE_TEST_GIT moves things under the runner's feet (X5): drop-pkg removes package.json from the index the runner
// writes its tree from; commit-other-tree commits the parent's tree instead of the one named
const mode = process.env.GATE_TEST_GIT || "", at = (w) => argv.indexOf(w);
if (mode === "drop-pkg" && at("write-tree") >= 0) cp.spawnSync(${JSON.stringify(real)}, [...argv.slice(0, at("write-tree")), "update-index", "--force-remove", "--", "package.json"], { stdio: "inherit" });
if (mode === "commit-other-tree" && at("commit-tree") >= 0) {
  const pre = argv.slice(0, at("commit-tree")), parent = argv[at("-p") + 1];
  argv[at("commit-tree") + 1] = cp.spawnSync(${JSON.stringify(real)}, [...pre, "rev-parse", parent + "^{tree}"], { encoding: "utf8" }).stdout.trim();
}
const r = cp.spawnSync(${JSON.stringify(real)}, argv, { stdio: "inherit" });
process.exit(r.status === null ? 1 : r.status);
`;

// rounds (task 6fix): the brief's Fix rounds row, "0" by default here so a rejection ends the run as before; "" leaves
// the row out (the runner's default, 2); spend: a Spend cap row
export const BRIEF = (o: { allowed?: string; branch?: string; title?: string; why?: string; summary?: string; rounds?: string; spend?: string } = {}) => `# ${o.title ?? "Task 3: add a feature"}

| Field | Value |
|-------|-------|
| State | READY |
${o.branch === "" ? "" : `| Branch | \`${o.branch ?? BRANCH}\` |\n`}| Owner role | backend-dev |
${(o.rounds ?? "0") === "" ? "" : `| Fix rounds | ${o.rounds ?? "0"} |\n`}${o.spend === undefined ? "" : `| Spend cap | ${o.spend} |\n`}

## Why

${o.why ?? "Add a small feature to the app."}
${o.summary === undefined ? "" : `\n## Summary\n\n${o.summary}\n`}
## Scope

**Allowed paths**

\`\`\`
${o.allowed ?? "src/**\ndocs/notes.md   # a note"}
\`\`\`
`;

export interface Rx extends Fx { remote: string; bare: string; wsBare: string; runnerDir: string; tokenFile: string; dockerDir: string; engine: string; npm: string; tester: string; registry: string }
export const INSTALL_IMAGE = "sha256:" + "d".repeat(64);
const fileHash = (p: string) => createHash("sha256").update(readFileSync(join(ROOT, "scripts", "lib", "engine", p))).digest("hex");
export const RECORD = () => ({ image: IMAGE, network: "gate-runner-net", proxy: "gate-runner-egress", installImage: INSTALL_IMAGE, npmNetwork: "gate-runner-npm-net", npmProxy: "gate-runner-npm-egress",
  filters: { egress: fileHash("egress/filter"), npm: fileHash("npm-egress/filter"), install: fileHash("install/Dockerfile") } });
// a fake registry entry: a version published `days` ago
export const pub = (days: number, o: Record<string, unknown> = {}) => ({ time: new Date(Date.now() - days * 86400_000).toISOString(), license: "MIT", ...o });
export const REGISTRY_DEFAULT = {
  vitest: { "2.1.0": pub(60, { deps: { tinyspy: "^1.0.0" }, bin: { vitest: "cli.js" }, files: { "cli.js": "cli" } }) },
  tinyspy: { "1.0.0": pub(90, { files: { "index.js": "spy" } }) },
  leftpad: { "1.0.0": pub(400, { files: { "index.js": "pad" } }), "1.0.1": pub(40, { files: { "index.js": "pad2" } }) },
};
export function ready(over: (s: State) => void = () => {}): State {
  const s = freshState();
  s.repos[REPO].protection = goodProtection();
  over(s);
  return s;
}
export interface RxOpts { brief?: string; deny?: string; appFiles?: Record<string, string>; token?: string | null; mode?: number; record?: Record<string, unknown> | null; registry?: Record<string, unknown> }
export function rxSetup(state: State = ready(), o: RxOpts = {}): Rx {
  const fx = setup(state);
  // the framework: the runner and what it runs from the framework checkout
  const files = ["run-task.sh", "gate-check.sh", "leak-check.mjs", "lib/runner.mjs", "lib/deps.mjs", "lib/scan.mjs", "lib/workspace.sh", "template/checks.txt", "template/gitleaks.toml"];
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
  if (o.record !== null) writeFileSync(join(runnerDir, "engine.json"), JSON.stringify(o.record ?? RECORD()));
  // fakes on PATH
  const dockerDir = join(fx.tmp, "docker");
  mkdirSync(dockerDir);
  exe(join(fx.bin, "docker"), FAKE_DOCKER);
  exe(join(fx.bin, "gitleaks"), FAKE_GITLEAKS);
  const realGit = spawnSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  exe(join(fx.bin, "git"), fakeGit(realGit));
  const engine = join(fx.tmp, "engine.js");
  writeFileSync(engine, FAKE_ENGINE);
  const npm = join(fx.tmp, "npm.js"), tester = join(fx.tmp, "tester.js"), registry = join(fx.tmp, "registry.json");
  writeFileSync(npm, FAKE_NPM);
  writeFileSync(tester, FAKE_TESTER);
  writeFileSync(registry, JSON.stringify(o.registry ?? REGISTRY_DEFAULT));
  return { ...fx, remote, bare, wsBare, runnerDir, tokenFile, dockerDir, engine, npm, tester, registry };
}
export type Plan = Record<string, Record<string, unknown>>;
export function runTask(rx: Rx, extra: Record<string, string | undefined> = {}, plan: Plan = {}, args?: string[], wrap?: (cmd: string[]) => string[]): Promise<Run> {
  return run(rx, "run-task.sh", args ?? ["--workspace", rx.ws, "--task", "3"], {
    GATE_TEST_DOCKER_DIR: rx.dockerDir, GATE_TEST_ENGINE: rx.engine, GATE_TEST_IMAGE: IMAGE, GATE_TEST_PLAN: JSON.stringify(plan),
    GATE_TEST_NPM: rx.npm, GATE_TEST_TESTER: rx.tester, GATE_TEST_REGISTRY: rx.registry, ...extra,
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
export const npmCalls = (r: Run) => r.calls.filter((c) => (c as { npm?: string[] }).npm) as unknown as { npm: string[]; env: string[]; net: string; mounts: string[]; ignore: boolean; files: string[] }[];
export const testCalls = (r: Run) => r.calls.filter((c) => (c as { test?: string[] }).test) as unknown as { test: string[]; env: string[]; net: string; mounts: string[]; nm: string[]; tree: string[]; nmSrc: string }[];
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
