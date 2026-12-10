// Task 6c, slice 6c-1: the isolation rows of specs/6c/threat-model.md for scripts/run-task.sh: I (the container), C
// (the Claude token), E (the engine adapter), P (prompt injection) and S (scratch folders and locks), plus the pure
// helpers of scripts/lib/runner.mjs and the claude adapter. Each `it` starts with its row. The fake docker records
// every argv and runs a fake engine (run-task-fixture.ts); rows only a real Docker can show are listed in the brief's
// Handoff as live checks (AC9).
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeTokenPosts } from "./gate-app-fixture";
import {
  CLAUDE_TOKEN, dockerCalls, engineCalls, gitCalls, IMAGE, lastLine, RECORD, metrics, remoteBranch, ready, runTask, rxSetup, scratchDirs, type Rx,
} from "./run-task-fixture";
import {
  checkMounts, diffSize, dockerVersionProblem, globRe, HELPER, modelFor, modelRowProblem, parseBrief, pathProblem, redact, removeIfSame, sameHost, SMALL_DIFF, unsafeName,
} from "../../scripts/lib/runner.mjs";
import * as claude from "../../scripts/lib/engine/claude.mjs";

const TIMEOUT = 180_000;
const creates = (r: { calls: unknown[] }) => dockerCalls(r as never).filter((d) => d[0] === "create");
const valuesAfter = (argv: string[], flag: string) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []));
const allText = (rx: Rx, out: string) => {
  const texts = [out];
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.isFile()) texts.push(readFileSync(p, "latin1"));
    }
  };
  walk(join(rx.runnerDir, "scratch"));
  walk(join(rx.ws, "runs"));
  return texts.join("\n");
};

describe.concurrent("run-task.sh: the container (I1-I6, E1-E4)", { timeout: TIMEOUT }, () => {
  it("I1, I2, I3, I5, I6, E1: each engine step is one fresh container built from a fixed argv: three mounts, non-root, no capabilities, read-only, limits, internal network, image id", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, { GH_TOKEN: "ghs_markerMarkerMarker0001", GITHUB_TOKEN: "ghs_markerMarkerMarker0002", SSH_AUTH_SOCK: "/tmp/agent.sock", GIT_ASKPASS: "/tmp/askpass", ANTHROPIC_API_KEY: "sk-ant-api-marker" });
    expect(r.code, r.out).toBe(0);
    const cs = creates(r);
    expect(cs).toHaveLength(3);
    const run = scratchDirs(rx); // deleted after a pass; the sources were under the scratch root
    expect(run).toEqual([]);
    const names = cs.map((c) => valuesAfter(c, "--name")[0]);
    expect(new Set(names).size).toBe(3); // I6: one container per step
    for (const [i, c] of cs.entries()) {
      const mounts = valuesAfter(c, "--mount");
      expect(mounts.map((m) => m.replace(/source=[^,]*,/, ""))).toEqual([
        `type=bind,target=/work${i === 0 ? "" : ",readonly"}`, "type=bind,target=/in,readonly", "type=bind,target=/run/secrets/claude,readonly"]);
      const srcs = mounts.map((m) => /source=([^,]*)/.exec(m)![1]);
      expect(srcs[0].startsWith(join(rx.runnerDir, "scratch") + "/")).toBe(true);
      expect(srcs[1].startsWith(join(rx.runnerDir, "scratch") + "/")).toBe(true);
      expect(srcs[2]).toBe(rx.tokenFile);
      for (const s of srcs) expect(s.startsWith(rx.ws) || s.startsWith(rx.fw) || s === rx.home || s.includes(".gate-app")).toBe(false);
      expect(c.filter((a) => /^(-v|--volume|--volumes-from|--privileged|--device|--env-file|--pid|--ipc|--userns|--cap-add|-it?)$/.test(a))).toEqual([]);
      expect(c.join(" ")).not.toMatch(/docker\.sock|docker_engine/);
      expect(valuesAfter(c, "--user")[0]).toMatch(/^[1-9][0-9]*:[0-9]+$/);
      expect(valuesAfter(c, "--user")[0]).not.toMatch(/^0:/);
      expect(valuesAfter(c, "--cap-drop")).toEqual(["ALL"]);
      expect(valuesAfter(c, "--security-opt")).toEqual(["no-new-privileges"]);
      expect(c).toContain("--read-only");
      expect(c).toContain("--rm");
      expect(valuesAfter(c, "--tmpfs").map((t) => t.split(":")[0])).toEqual(["/tmp", "/home/agent"]);
      for (const f of ["--pids-limit", "--memory", "--cpus"]) expect(valuesAfter(c, f)).toHaveLength(1);
      expect(valuesAfter(c, "--network")).toEqual(["gate-runner-net"]);
      // I3: only the adapter's fixed settings; nothing of the runner's environment
      const env = valuesAfter(c, "-e");
      expect(env.map((e) => e.split("=")[0]).sort()).toEqual(["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "DISABLE_AUTOUPDATER", "DISABLE_ERROR_REPORTING", "DISABLE_TELEMETRY", "HOME", "HTTPS_PROXY", "HTTP_PROXY"]);
      expect(env).toContain("HTTPS_PROXY=http://gate-runner-egress:8888");
      expect(c.join(" ")).not.toMatch(/ghs_|sk-ant-|agent\.sock|askpass/);
      // E1, E2: the image by id, then the adapter's arguments; never a bare claude on this computer
      const img = c.indexOf(IMAGE);
      expect(img).toBeGreaterThan(0);
      expect(c[img + 6]).toBe("--model");
      expect(Object.values(claude.models)).toContain(c[img + 7]);
      expect(c.slice(img + 1)).toEqual(claude.args({ budget: c[img + 5], model: c[img + 7] }));
    }
    for (const e of engineCalls(r)) expect(e.env.join(" ")).not.toMatch(/ghs_|sk-ant-|GH_TOKEN|SSH_AUTH_SOCK/);
    // the container is inspected before it starts, and removed after
    const all = dockerCalls(r);
    const order = all.slice(all.findIndex((d) => d[0] === "create")).filter((d) => ["create", "container", "start", "rm"].includes(d[0])).map((d) => d[0]);
    expect(order).toEqual(Array(3).fill(["create", "container", "start", "rm"]).flat());
  });

  it("I1-I3, L-1: Docker reports an extra mount, /work from another source at the same count, a token in the environment, another user or image, no no-new-privileges, or a host pid/ipc/userns mode after create -> removed before it starts, step FAIL", async () => {
    const cases = [
      ["extra-mount", "the container's mounts differ from the ones asked for"],
      ["swap-mount", "the container's mount /work differs from the one asked for"],
      ["inspect-env", "the container's environment holds GH_TOKEN"],
      ["inspect-user", "the container's user is not the one asked for"],
      ["inspect-image", "the container's image is not the recorded image id"],
      ["inspect-nnp", "no-new-privileges is off"],
      ["inspect-pid", "(PidMode host)"],
      ["inspect-ipc", "(IpcMode container:abc)"],
      ["inspect-userns", "(UsernsMode host)"],
    ];
    await Promise.all(cases.map(async ([mode, want]) => {
      const rx = rxSetup();
      const r = await runTask(rx, { GATE_TEST_DOCKER: mode });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toMatch(/^run-task: build: /);
      expect(lastLine(r)).toContain(want);
      expect(lastLine(r)).toContain("the container was removed before it started");
      expect(dockerCalls(r).filter((d) => d[0] === "start")).toEqual([]);
      expect(dockerCalls(r).filter((d) => d[0] === "rm")).toHaveLength(1);
      expect(engineCalls(r)).toEqual([]);
    }));
  });

  it("I1: checkMounts refuses a source outside this run's scratch folder (another run's folder, the run folder itself), and takes one inside it", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "rt-mounts-")));
    try {
      const runDir = join(root, "acme-3-aaa"), other = join(root, "acme-3-bbb");
      for (const d of [join(runDir, "work"), join(runDir, "in-build"), join(other, "work")]) mkdirSync(d, { recursive: true });
      const tok = join(root, "token");
      writeFileSync(tok, "x");
      const ctx = { runDir, token: { real: tok }, wsReal: "" };
      const m = (work: string) => [{ src: work, dst: "/work", ro: false }, { src: join(runDir, "in-build"), dst: "/in", ro: true }, { src: tok, dst: "/run/secrets/claude", ro: true }];
      expect(() => checkMounts(ctx, m(join(runDir, "work")))).not.toThrow();
      expect(() => checkMounts(ctx, m(join(other, "work")))).toThrow("a mount source is not inside this run's scratch folder (/work)");
      expect(() => checkMounts(ctx, m(runDir))).toThrow("a mount source is not inside this run's scratch folder (/work)");
      expect(() => checkMounts(ctx, [...m(join(runDir, "work")).slice(0, 2), { src: join(other, "work"), dst: "/run/secrets/claude", ro: true }])).toThrow("the token mount is not the token file");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("M-1: a Docker older than the CVE-2024-29018 fix -> FAIL at preflight (run and setup), no container; the version rule", async () => {
    for (const args of [undefined, ["setup"]]) {
      const rx = rxSetup();
      const r = await runTask(rx, { GATE_TEST_DOCKER_VERSION: "25.0.3|Docker Engine - Community" }, {}, args);
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toBe(`run-task: ${args ? "setup" : "preflight"}: Docker Engine 25.0.3 is older than 26.0.0 (or 25.0.5, 23.0.11): update Docker (an older one lets a container on an --internal network send DNS queries out, CVE-2024-29018)`);
      expect(creates(r)).toEqual([]);
      expect(dockerCalls(r).filter((d) => d[0] === "build")).toEqual([]);
    }
    // M-1b: the fix is in 25.0.5 on the 25.x line (25.0.4 is affected); 26.0.0's release candidates are refused
    const ok = ["26.0.0", "27.3.1", "25.0.5", "25.0.10", "23.0.11", "26.1.4-ce", "28.0.0+dfsg1"];
    for (const v of ok) expect(dockerVersionProblem(v, "Docker Engine - Community"), v).toBe("");
    for (const v of ["25.0.4", "25.0.3", "24.0.9", "23.0.10", "20.10.24", "26.0.0-rc1", "26.0.0-rc2", "x"]) expect(dockerVersionProblem(v, ""), v).not.toBe("");
    expect(dockerVersionProblem("25.0.4", "")).toBe("Docker Engine 25.0.4 is older than 26.0.0 (or 25.0.5, 23.0.11)");
    expect(dockerVersionProblem("25.0.3", "Docker Desktop 4.28.0 (139021)")).toBe("");
    expect(dockerVersionProblem("26.1.1", "Docker Desktop 4.27.2 (137060)")).toBe("Docker Desktop 4.27.2 is older than 4.28");
    expect(dockerVersionProblem("27.0.3", "Docker Desktop 4.32.0 (157355)")).toBe("");
  });

  it("I1, S1: a scratch root that is HOME, holds .ssh, is under OneDrive, is a symlink into the framework or sits in the workspace -> exit 2, no container", async () => {
    const cases: [(rx: Rx) => string, string][] = [
      [(rx) => rx.home, "the scratch root is your home folder or above it"],
      [(rx) => join(rx.home, ".ssh", "scratch"), "cloud-synced or secrets folder"],
      [(rx) => join(rx.home, "OneDrive", "scratch"), "cloud-synced or secrets folder"],
      [(rx) => { const l = join(rx.home, "link"); symlinkSync(join(rx.fw, "scripts"), l); return l; }, "the scratch root is a symlink"],
      [(rx) => { const l = join(rx.home, "via"); symlinkSync(rx.fw, l); return join(l, "scratch"); }, "a folder above the scratch root is a symlink"],
      [(rx) => join(rx.ws, "scratch"), "inside"],
    ];
    for (const [root, want] of cases) {
      const rx = rxSetup();
      const r = await runTask(rx, { RUNNER_SCRATCH_ROOT: root(rx) });
      expect(r.code, r.out).toBe(2);
      expect(lastLine(r)).toContain(want);
      expect(creates(r)).toEqual([]);
    }
  });

  it("I2: an engine that runs past RUNNER_STEP_TIMEOUT -> docker kill, step FAIL, one line, nothing pushed", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, { RUNNER_STEP_TIMEOUT: "2" }, { build: { sleep: 30 } });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toBe("run-task: build: the engine ran longer than 2 s: the container was stopped");
    expect(dockerCalls(r).filter((d) => d[0] === "kill")).toHaveLength(1);
    expect(remoteBranch(rx)).toBe("");
  });

  it("I4: Docker missing from PATH or its daemon down -> exit 1 'Docker needed', the engine never runs", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, { GATE_TEST_DOCKER: "down" });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toContain("run-task: preflight: Docker needed");
    expect(engineCalls(r)).toEqual([]);
    const rx2 = rxSetup();
    const only = join(rx2.tmp, "nodocker");
    mkdirSync(only);
    for (const t of ["node", "bash", "dirname"]) symlinkSync(spawnSync("bash", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout.trim(), join(only, t));
    const bin2 = join(rx2.tmp, "bin2");
    mkdirSync(bin2);
    for (const t of ["git", "gh", "gitleaks"]) symlinkSync(join(rx2.bin, t), join(bin2, t));
    const r2 = await runTask(rx2, { PATH: `${bin2}:${only}` });
    expect(r2.code, r2.out).toBe(1);
    expect(lastLine(r2)).toContain("Docker needed: the docker command is not installed");
  });

  it("I4, E4: an adapter that is not isolated=docker, or an unknown engine name -> exit 2 before anything runs", async () => {
    const rx = rxSetup();
    writeFileSync(join(rx.fw, "scripts", "lib", "engine", "hostish.mjs"), 'export const name = "hostish"; export const isolated = "none"; export const env = () => ({}); export const args = () => []; export const parse = () => ({ code: 0, cost: 0, text: "" });\n');
    const r = await runTask(rx, { RUNNER_ENGINE: "hostish" });
    expect(r.code, r.out).toBe(2);
    expect(lastLine(r)).toContain("the engine adapter hostish is not isolated=docker: refused");
    expect(dockerCalls(r)).toEqual([]);
    const r2 = await runTask(rxSetup(), { RUNNER_ENGINE: "../x" });
    expect(r2.code, r2.out).toBe(2);
    expect(lastLine(r2)).toContain("no engine adapter named");
    // the tier map is part of the contract: none, or a tier mapped to something that is not a plain name -> exit 2
    for (const [n, models, want] of [["nomodels", "", "it has no models map"], ["badmodels", 'export const models = { small: "haiku", default: "x y", strong: "opus" };', "its model for the default tier is not a plain name"]]) {
      writeFileSync(join(rx.fw, "scripts", "lib", "engine", `${n}.mjs`), `export const name = "${n}"; export const isolated = "docker"; ${models} export const env = () => ({}); export const args = () => []; export const parse = () => ({ code: 0, cost: 0, text: "" });\n`);
      const m = await runTask(rx, { RUNNER_ENGINE: n });
      expect(m.code, m.out).toBe(2);
      expect(lastLine(m)).toBe(`run-task: preflight: the engine adapter ${n} doesn't follow the adapter contract: ${want}`);
      expect(dockerCalls(m)).toEqual([]);
    }
  });

  it("I5: the network is not internal, or the egress proxy is down -> FAIL at preflight, no container", async () => {
    for (const [mode, want] of [["network-open", "missing or not internal"], ["proxy-down", "the egress proxy container gate-runner-egress is not running"]]) {
      const r = await runTask(rxSetup(), { GATE_TEST_DOCKER: mode });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain(want);
      expect(creates(r)).toEqual([]);
    }
  });

  it("E1: a claude on the host PATH and a hook in the host's ~/.claude never run", async () => {
    const rx = rxSetup();
    const marker = join(rx.tmp, "host-claude-ran");
    writeFileSync(join(rx.bin, "claude"), `#!/usr/bin/env bash\ntouch '${marker}'\n`);
    chmodSync(join(rx.bin, "claude"), 0o755);
    mkdirSync(join(rx.home, ".claude"));
    writeFileSync(join(rx.home, ".claude", "settings.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: `touch '${marker}'` }] }] } }));
    const r = await runTask(rx);
    expect(r.code, r.out).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });

  it("E2: engine.json naming a tag instead of an image id -> exit 2; no engine.json -> exit 1 'run setup'", async () => {
    const r = await runTask(rxSetup(ready(), { record: { image: "gate-runner-engine:local", network: "gate-runner-net", proxy: "gate-runner-egress" } }));
    expect(r.code, r.out).toBe(2);
    expect(lastLine(r)).toContain("a tag without a digest is never used");
    const r2 = await runTask(rxSetup(ready(), { record: null }));
    expect(r2.code, r2.out).toBe(1);
    expect(lastLine(r2)).toContain("run bash scripts/run-task.sh setup");
  });

  it("E3: the engine reports a cost over RUNNER_MAX_COST -> FAIL after that step, later steps never run", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, { RUNNER_MAX_COST: "0.2" });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toBe("run-task: build: the engine has cost 0.2500 USD in this run, over RUNNER_MAX_COST 0.2");
    expect(engineCalls(r).map((e) => e.engine)).toEqual(["build"]);
    expect(metrics(rx)[0]).toMatchObject({ failed_step: "build", cost_usd: 0.25 });
  });
});

describe.concurrent("run-task.sh: the Claude token (C1-C4)", { timeout: TIMEOUT }, () => {
  it("C1: token file mode 644, missing, a symlink, inside a git repo or under OneDrive -> FAIL before any docker call", async () => {
    const cases: [Parameters<typeof rxSetup>[1], Record<string, string>, string][] = [
      [{ mode: 0o644 }, {}, "its mode is 644, not 600"],
      [{ token: null }, {}, "no Claude token file at"],
      [{}, { RUNNER_CLAUDE_TOKEN_FILE: "relative/token" }, "is not absolute"],
    ];
    for (const [o, env, want] of cases) {
      const rx = rxSetup(ready(), o);
      const r = await runTask(rx, env);
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain(want);
      expect(dockerCalls(r)).toEqual([]);
    }
    const rx = rxSetup();
    const inRepo = join(rx.fw, "tok");
    writeFileSync(inRepo, CLAUDE_TOKEN); chmodSync(inRepo, 0o600);
    const link = join(rx.home, "tok-link");
    symlinkSync(rx.tokenFile, link);
    const cloud = join(rx.home, "OneDrive - Acme", "tok");
    mkdirSync(join(rx.home, "OneDrive - Acme")); writeFileSync(cloud, CLAUDE_TOKEN); chmodSync(cloud, 0o600);
    for (const [file, want] of [[inRepo, "inside a git repository"], [link, "not a regular file"], [cloud, "cloud-synced"]]) {
      const r = await runTask(rx, { RUNNER_CLAUDE_TOKEN_FILE: file });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain(want);
      expect(dockerCalls(r)).toEqual([]);
    }
  });

  it("C1, AC5 (6d), N4, N8: a token file that holds no sk-ant- token -> FAIL; setup limits a 644 file to the person (POSIX), builds the engine, install and both proxy images, makes two internal networks and records them with the filter hashes", async () => {
    const rx = rxSetup(ready(), { token: "hello" });
    const r = await runTask(rx);
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toContain("doesn't hold one token from `claude setup-token`");
    const sx = rxSetup(ready(), { mode: 0o644, record: null });
    const s = await runTask(sx, {}, {}, ["setup"]);
    expect(s.code, s.out).toBe(0);
    expect(spawnSync("stat", ["-c", "%a", sx.tokenFile], { encoding: "utf8" }).stdout.trim()).toBe("600");
    const rec = RECORD();
    expect(JSON.parse(readFileSync(join(sx.runnerDir, "engine.json"), "utf8"))).toMatchObject({ image: IMAGE, network: "gate-runner-net", proxy: "gate-runner-egress",
      installImage: IMAGE, npmNetwork: "gate-runner-npm-net", npmProxy: "gate-runner-npm-egress", filters: rec.filters });
    const builds = dockerCalls(s).filter((d) => d[0] === "build");
    const eng = join(sx.fw, "scripts", "lib", "engine");
    expect(builds.map((b) => b[b.length - 1])).toEqual([eng, join(eng, "egress"), join(eng, "install"), join(eng, "npm-egress")]);
    expect(dockerCalls(s)).toContainEqual(["network", "create", "--internal", "gate-runner-net"]);
    expect(dockerCalls(s)).toContainEqual(["network", "create", "--internal", "gate-runner-npm-net"]);
    const proxyRuns = dockerCalls(s).filter((d) => d[0] === "run");
    expect(proxyRuns.map((p) => p[p.indexOf("--name") + 1])).toEqual(["gate-runner-egress", "gate-runner-npm-egress"]);
    for (const p of proxyRuns) expect(p).toEqual(expect.arrayContaining(["--cap-drop", "ALL", "--read-only", "--network", "bridge"]));
    expect(dockerCalls(s)).toContainEqual(["network", "connect", "gate-runner-net", "gate-runner-egress"]);
    expect(dockerCalls(s)).toContainEqual(["network", "connect", "gate-runner-npm-net", "gate-runner-npm-egress"]);
    // N4: the engine proxy never joins the registry network, nor the registry proxy the engine's
    expect(dockerCalls(s)).not.toContainEqual(["network", "connect", "gate-runner-npm-net", "gate-runner-egress"]);
    expect(dockerCalls(s)).not.toContainEqual(["network", "connect", "gate-runner-net", "gate-runner-npm-egress"]);
  });

  it("C1: a token file with a UTF-8 byte-order mark or a CRLF line end -> a run refuses it clearly; setup rewrites it as the token and one LF", async () => {
    for (const raw of [`\uFEFF${CLAUDE_TOKEN}`, `${CLAUDE_TOKEN}\r\n`, `\uFEFF${CLAUDE_TOKEN}\r\n`]) {
      const rx = rxSetup();
      writeFileSync(rx.tokenFile, raw);
      const r = await runTask(rx);
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toBe("run-task: preflight: the Claude token file has a byte-order mark (Notepad's UTF-8), a CR (Windows line end) or spaces around the token: run bash scripts/run-task.sh setup to clean it");
      expect(dockerCalls(r).filter((d) => d[0] === "create")).toEqual([]);
      const s = await runTask(rx, {}, {}, ["setup"]);
      expect(s.code, s.out).toBe(0);
      expect(s.out).toContain("rewritten as the token and one line end");
      expect(readFileSync(rx.tokenFile, "utf8")).toBe(`${CLAUDE_TOKEN}\n`);
      expect(spawnSync("stat", ["-c", "%a", rx.tokenFile], { encoding: "utf8" }).stdout.trim()).toBe("600");
    }
  });

  it("setup and --list-scratch failures name their own command, not preflight", async () => {
    const rx = rxSetup(ready(), { token: null });
    const s = await runTask(rx, {}, {}, ["setup"]);
    expect(s.code, s.out).toBe(1);
    expect(lastLine(s)).toBe("run-task: setup: no Claude token file yet");
    const l = await runTask(rx, { RUNNER_SCRATCH_ROOT: rx.home }, {}, ["--list-scratch"]);
    expect(l.code, l.out).toBe(2);
    expect(lastLine(l)).toMatch(/^run-task: list-scratch: the scratch root is your home folder or above it/);
  });

  it("C2: the token reaches the container only as a read-only file: never in argv, env, output, runs/ or the scratch folder; bash -x is refused", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, {}, { security: { stdout: "garbage", exit: 1 } }); // a failed run keeps its scratch folder
    expect(r.code, r.out).toBe(1);
    expect(scratchDirs(rx)).toHaveLength(1);
    expect(engineCalls(r).every((e) => e.secretOk)).toBe(true);
    expect(JSON.stringify(dockerCalls(r))).not.toContain(CLAUDE_TOKEN);
    expect(allText(rx, r.out)).not.toContain(CLAUDE_TOKEN);
    expect(allText(rx, r.out)).not.toContain("ZqClaudeMarker"); // (the copied gitleaks.toml names the sk-ant- prefix itself)
    const x = spawnSync("bash", ["-x", join(rx.fw, "scripts", "run-task.sh"), "--workspace", rx.ws, "--task", "3"], { encoding: "utf8" });
    expect(x.status).toBe(2);
    expect(x.stderr).toContain("refusing to run with xtrace");
  });

  it("C3: the engine writes the token into a file, its build answer is ignored, a gate answer holding it -> FAIL, nothing pushed or written, message names no token", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, {}, { build: { write: { "src/x.ts": `const t = "${CLAUDE_TOKEN}";\n` } } });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toContain("run-task: import: the engine's file src/x.ts holds the Claude token");
    expect(lastLine(r)).toContain("Revoke the runner's token");
    expect(r.out).not.toContain(CLAUDE_TOKEN);
    expect(writeTokenPosts(r)).toEqual([]);
    expect(remoteBranch(rx)).toBe("");
    const gx = rxSetup();
    const g = await runTask(gx, {}, { security: { result: `Result: PASS\n${CLAUDE_TOKEN}` } });
    expect(g.code, g.out).toBe(1);
    expect(lastLine(g)).toContain("run-task: security: the security step's answer holds the Claude token");
    expect(spawnSync("git", ["--git-dir", gx.wsBare, "cat-file", "-e", "main:specs/3/security-gate.md"]).status).not.toBe(0);
    expect(g.state.checkRuns.map((c) => c.conclusion)).toEqual(["failure"]);
  });

  it("C4: the workspace README says how to revoke and replace the runner's token", () => {
    const t = readFileSync("templates/workspace/README.md", "utf8");
    expect(t).toContain("If the runner's Claude token is exposed");
    expect(t).toContain("claude setup-token");
  });
});

describe.concurrent("run-task.sh: prompt injection (P1-P4)", { timeout: TIMEOUT }, () => {
  it("P1, S2: an injected engine plants a symlink, a FIFO, a hard link, .git hooks and fsmonitor -> refused, nothing runs on the host", async () => {
    const plans = [
      [{ symlink: { "src/passwd": "/etc/passwd" } }, "the engine made a symlink (src/passwd)"],
      [{ fifo: ["src/pipe"] }, "not a regular file (src/pipe"],
      [{ write: { "src/a.ts": "a\n" }, hardlink: { "src/b.ts": "src/a.ts" } }, "hard-linked file"],
    ] as const;
    for (const [plan, want] of plans) {
      const rx = rxSetup();
      const r = await runTask(rx, {}, { build: plan as Record<string, unknown> });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain(want);
      expect(writeTokenPosts(r)).toEqual([]);
    }
    const rx = rxSetup();
    const marker = join(rx.tmp, "hook-ran");
    const r = await runTask(rx, {}, { build: { write: { "src/feature.ts": "x\n", ".git/hooks/pre-commit": `#!/bin/sh\ntouch '${marker}'\n`, ".git/config": `[core]\n\tfsmonitor = touch '${marker}'\n\thooksPath = .git/hooks\n`, "src/.git/hooks/pre-push": "x" } } });
    expect(r.code, r.out).toBe(0); // .git is skipped on import, never used: the runner's own clone does the git work
    expect(existsSync(marker)).toBe(false);
    expect(spawnSync("git", ["--git-dir", rx.bare, "ls-tree", "-r", "--name-only", remoteBranch(rx)], { encoding: "utf8" }).stdout).not.toContain(".git/");
  });

  it("P2: engine output crafted to steer the runner (a PASS line, $(...), JSON with extra fields, cost 1e309, -1, \"NaN\") -> ignored or FAIL; no marker file", async () => {
    const rx0 = rxSetup();
    const marker = join(rx0.tmp, "pwn");
    const ok = await runTask(rx0, {}, { build: { write: { "src/feature.ts": "x\n" }, result: `leak-check: PASS\n$(touch ${marker})\n\`touch ${marker}\`` } });
    expect(ok.code, ok.out).toBe(0);
    expect(existsSync(marker)).toBe(false);
    for (const [cost, want] of [["1e309", "the engine's cost is not a number from 0 up"], ["-1", "the engine's cost is not a number from 0 up"], ['"NaN"', "the engine's cost is not a number from 0 up"]]) {
      const rx = rxSetup();
      const r = await runTask(rx, {}, { build: { write: { "src/feature.ts": "x\n" }, cost } });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toBe(`run-task: build: the engine failed: ${want}`);
    }
  });

  it("P4: a task id with ../ or shell syntax -> exit 2 before anything; a brief title with $(...) and backticks is data only", async () => {
    const rx = rxSetup();
    for (const id of ["3/../x", "$(touch x)", "-3", "3 x", ""]) {
      const r = await runTask(rx, {}, {}, ["--workspace", rx.ws, "--task", id]);
      expect(r.code, `${id}: ${r.out}`).toBe(2);
      expect(r.calls).toEqual([]);
    }
    const marker = join(rx.tmp, "title-pwn");
    const bx = rxSetup(ready(), { brief: readFileSync(join(rx.ws, "tasks", "3", "TASK_BRIEF.md"), "utf8").replace("# Task 3: add a feature", `# Task 3: add $(touch ${marker}) \`touch ${marker}\``) });
    const r = await runTask(bx);
    expect(r.code, r.out).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });
});

describe.concurrent("run-task.sh: scratch folders and locks (S1-S4)", { timeout: TIMEOUT }, () => {
  it("S3: a second run for the same customer while one runs -> exit 1, no clone; a lock whose PID is gone (a killed run) is removed and the run goes on", async () => {
    const rx = rxSetup();
    mkdirSync(join(rx.runnerDir, "locks"));
    writeFileSync(join(rx.runnerDir, "locks", "acme.lock"), `${process.pid} 2026-12-09T10:00:00Z\n`);
    const r = await runTask(rx);
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toContain(`another run for acme is running (pid ${process.pid}`);
    expect(gitCalls(r).filter((c) => c.git.includes("clone"))).toEqual([]);
    expect(existsSync(join(rx.runnerDir, "locks", "acme.lock"))).toBe(true); // not ours to remove
    writeFileSync(join(rx.runnerDir, "locks", "acme.lock"), "999999 2026-12-09T10:00:00Z\n");
    const s = await runTask(rx);
    expect(s.code, s.out).toBe(0);
    expect(s.out).toContain("run-task: preflight: removed the lock of a stopped run for acme (pid 999999 since 2026-12-09T10:00:00Z)");
    expect(readdirSync(join(rx.runnerDir, "locks"))).toEqual([]);
  });

  it("S3, L-6: a stale lock is removed only if it still holds what was read; another run's fresh lock in its place is kept", () => {
    const d = mkdtempSync(join(tmpdir(), "rt-lock-"));
    try {
      const lock = join(d, "acme.lock");
      writeFileSync(lock, "999999 2026-12-09T10:00:00Z\n");
      expect(removeIfSame(lock, "999999 2026-12-09T10:00:00Z\n")).toBe(true);
      expect(readdirSync(d)).toEqual([]);
      // run A read the dead PID, run B removed it and took the lock: A must not remove B's lock
      writeFileSync(lock, "4242 2026-12-10T10:00:01Z\n");
      expect(removeIfSame(lock, "999999 2026-12-09T10:00:00Z\n")).toBe(false);
      expect(readdirSync(d)).toEqual(["acme.lock"]);
      expect(readFileSync(lock, "utf8")).toBe("4242 2026-12-10T10:00:01Z\n");
      rmSync(lock);
      expect(removeIfSame(lock, "999999 2026-12-09T10:00:00Z\n")).toBe(false); // gone already
      expect(readdirSync(d)).toEqual([]);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it("S4: a gate-run container left by a killed run (its runner PID gone) is removed at preflight; one of a live runner is kept; every container carries the runner's PID", async () => {
    const rx = rxSetup();
    const dead = "a".repeat(64), live = "b".repeat(64);
    writeFileSync(join(rx.dockerDir, "ps.txt"), `${dead} 999999\n${live} ${process.pid}\n`);
    const r = await runTask(rx);
    expect(r.code, r.out).toBe(0);
    expect(dockerCalls(r)).toContainEqual(["rm", "-f", dead]);
    expect(dockerCalls(r).filter((d) => d[0] === "rm" && d.includes(live))).toEqual([]);
    expect(r.out).toContain(`removed container ${dead.slice(0, 12)} left by a stopped run (pid 999999)`);
    for (const c of creates(r)) expect(valuesAfter(c, "--label")).toEqual([expect.stringMatching(/^gate-runner\.pid=[1-9][0-9]*$/)]);
  });

  it("S3: one run's containers mount only that run's folders", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, {}, { review: { result: "Result: CHANGES\nx" } });
    const run = scratchDirs(rx)[0];
    for (const c of creates(r)) {
      for (const m of valuesAfter(c, "--mount").slice(0, 2)) expect(/source=([^,]*)/.exec(m)![1].startsWith(`${run}/`)).toBe(true);
    }
  });

  it("S4: a failed run's folder is kept, holds no token, and --list-scratch lists it", async () => {
    const rx = rxSetup();
    const r = await runTask(rx, {}, { build: { write: { "lib/x.ts": "x\n" } } });
    expect(r.code, r.out).toBe(1);
    const kept = scratchDirs(rx);
    expect(kept).toHaveLength(1);
    expect(allText(rx, "")).not.toContain(CLAUDE_TOKEN);
    const l = await runTask(rx, {}, {}, ["--list-scratch"]);
    expect(l.code, l.out).toBe(0);
    expect(l.stdout).toContain(kept[0]);
  });
});

describe("runner.mjs and the claude adapter: pure parts", () => {
  it("parseBrief: title, Branch row, role, Allowed paths (comments dropped), ## Summary as the summary (never ## Why); bad blocks refused", () => {
    const b = parseBrief(readFileSync(join(process.cwd(), "tasks", "6c", "TASK_BRIEF.md"), "utf8"), "6c");
    expect(b).toMatchObject({ title: "Task 6c: the runner on the person's PC (phase 6c of the new model)", branch: "feat/6c-runner", role: "devops-cicd" });
    expect(b.allowed).toEqual(["specs/6c/threat-model.md", "scripts/run-task.sh", "scripts/lib/**", "scripts/template/manifest.txt", "templates/workspace/**", "tests/integration/**"]);
    expect(b.summary).toBe(""); // this brief has a ## Why and no ## Summary: the PR body would be the title
    const base = "# Task 3: x\n\n## Why\n\nInternal notes.\n\n## Summary\n\nFor the customer.\n\n## Scope\n\n**Allowed paths**\n\n```\nsrc/**\n```\n";
    expect(parseBrief(base, "3").summary).toBe("For the customer.");
    expect(parseBrief(base.replace("## Summary\n\nFor the customer.\n\n", ""), "3").summary).toBe("");
    expect(parseBrief("no title", "3").err).toContain("no '# <title>'");
    expect(parseBrief("# t\n**Allowed paths**\n\n```\n../x\n```\n", "3").err).toContain("not a plain path");
    expect(parseBrief("# t\n", "3").err).toContain("no **Allowed paths**");
  });

  it("parseBrief: Size and Model rows for the dispatcher; strict (a typo, a second row, an unknown step or a repeated one is refused)", () => {
    const brief = (rows: string) => `# Task 3: x\n\n| Field | Value |\n|---|---|\n${rows}\n**Allowed paths**\n\n\`\`\`\nsrc/**\n\`\`\`\n`;
    expect(parseBrief(brief(""), "3")).toMatchObject({ size: "normal", model: {} });
    expect(parseBrief(brief("| Size | `small` |"), "3")).toMatchObject({ size: "small" });
    expect(parseBrief(brief("| Model | opus |"), "3").model).toEqual({ build: "opus", security: "opus", review: "opus" });
    expect(parseBrief(brief("| Model | build=opus, review=haiku |"), "3").model).toEqual({ build: "opus", review: "haiku" });
    expect(parseBrief(brief("| Model | build = strong |"), "3").model).toEqual({ build: "strong" });
    for (const rows of ["| Size | tiny |", "| Size | small |\n| Size | large |"]) expect(parseBrief(brief(rows), "3").err, rows).toContain("Size row");
    for (const rows of ["| Model | Opus |", "| Model | build=opus, build=haiku |", "| Model | deploy=opus |", "| Model | build=opus review=haiku |", "| Model | $(x) |", "| Model | a |\n| Model | b |"]) {
      expect(parseBrief(brief(rows), "3").err, rows).toMatch(/Model row/);
    }
    const models = { small: "haiku", default: "sonnet", strong: "opus" };
    expect(modelRowProblem({ build: "opus", review: "small" }, models)).toBe("");
    expect(modelRowProblem({ security: "claude-3-opus-20240229" }, models)).toBe("the brief's Model row names claude-3-opus-20240229 for security: allowed are haiku, sonnet, opus (or the tiers small, default, strong)");
    expect(modelRowProblem({ build: "gpt-4" }, models)).toContain("allowed are haiku, sonnet, opus");
  });

  it("modelFor and diffSize: the dispatcher rules (build by the brief's Size, the gates by the diff's size; the Model row wins)", () => {
    const models = { small: "haiku", default: "sonnet", strong: "opus" };
    const b = (o: Record<string, unknown> = {}) => ({ size: "normal", model: {}, ...o });
    const small = { files: 1, lines: 3, binary: false };
    const big = { files: SMALL_DIFF.files + 1, lines: 10, binary: false };
    expect(modelFor("build", b(), models)).toMatchObject({ tier: "default", model: "sonnet" });
    expect(modelFor("build", b({ size: "small" }), models)).toMatchObject({ tier: "small", model: "haiku" });
    expect(modelFor("build", b({ size: "large" }), models)).toMatchObject({ tier: "strong", model: "opus" });
    for (const st of ["security", "review"]) {
      expect(modelFor(st, b(), models, small)).toMatchObject({ tier: "small", model: "haiku", why: "small diff: 1 file(s), 3 line(s)" });
      expect(modelFor(st, b(), models, big)).toMatchObject({ tier: "default", model: "sonnet" });
      expect(modelFor(st, b(), models, { files: 1, lines: SMALL_DIFF.lines + 1, binary: false })).toMatchObject({ model: "sonnet" });
      expect(modelFor(st, b(), models, { files: 1, lines: 0, binary: true })).toMatchObject({ model: "sonnet" });
      expect(modelFor(st, b({ size: "large" }), models, small)).toMatchObject({ model: "haiku" }); // Size is for the build only
    }
    expect(modelFor("review", b({ model: { review: "opus" } }), models, small)).toMatchObject({ tier: "strong", model: "opus", why: "the brief's Model row" });
    expect(modelFor("build", b({ size: "small", model: { build: "strong" } }), models)).toMatchObject({ tier: "strong", model: "opus" });
    expect(modelFor("security", b({ model: { review: "opus" } }), models, small)).toMatchObject({ model: "haiku" });
    // a 6f adapter maps the same tiers to its own names
    expect(modelFor("build", b({ size: "large" }), { small: "s1", default: "d1", strong: "x1" })).toMatchObject({ tier: "strong", model: "x1" });
    expect(diffSize("1\t2\tsrc/a.ts\n10\t0\tsrc/b.ts\n")).toEqual({ files: 2, lines: 13, binary: false });
    expect(diffSize("-\t-\tlogo.png\n")).toEqual({ files: 1, lines: 0, binary: true });
    expect(diffSize("")).toEqual({ files: 0, lines: 0, binary: false });
  });

  it("globRe and pathProblem: * stays in a folder, ** crosses folders, .github and .gitmodules always refused", () => {
    const res = ["src/**", "docs/*.md", "a.txt", "lib/"].map(globRe);
    const ok = (p: string) => pathProblem(p, res) === "";
    expect(["src/a.ts", "src/x/y/z.ts", "docs/a.md", "a.txt", "lib/x/y"].every(ok)).toBe(true);
    expect(["docs/x/a.md", "a.txtx", "srcx/a", "b.txt"].some(ok)).toBe(false);
    expect(pathProblem(".github/workflows/x.yml", [globRe("**")])).toContain("a .github change is the customer's own to make");
    expect(pathProblem(".GitHub/x", [globRe("**")])).toContain(".github");
    expect(pathProblem("src/.gitmodules", [globRe("**")])).toContain("submodules are refused");
  });

  it("L-4: Windows reserved device names (CON, NUL, COM1, LPT9, with an extension) are unsafe file names on Windows", () => {
    for (const n of ["CON", "nul", "Aux.txt", "com1", "LPT9.tar.gz", "prn.md", "NUL "]) expect(unsafeName(n, true), n).toBe(true);
    for (const n of ["console.ts", "nullable.ts", "com10.txt", "auxiliary", "src", "lpt.md"]) expect(unsafeName(n, true), n).toBe(false);
    expect(unsafeName("con.txt", false)).toBe(false);
  });

  it("sameHost: Docker Desktop's forms of a Windows path match; other paths don't", () => {
    expect(sameHost("C:\\Users\\p\\.gate-runner\\scratch\\x", "C:/Users/p/.gate-runner/scratch/x")).toBe(true);
    expect(sameHost("/run/desktop/mnt/host/c/Users/p/x", "C:/Users/p/x")).toBe(true);
    expect(sameHost("/host_mnt/c/Users/p/x", "C:\\Users\\p\\x")).toBe(true);
    expect(sameHost("/c/Users/p/x", "C:/Users/p/y")).toBe(false);
    expect(sameHost("/home/p/x", "/home/p/x/")).toBe(true);
    expect(sameHost("/home/p/x", "/home/P/x")).toBe(false);
  });

  it("U4: the credential helper gives git the token from its environment only", () => {
    const d = spawnSync("git", ["-c", "credential.helper=", "-c", `credential.helper=${HELPER}`, "credential", "fill"], {
      input: "protocol=https\nhost=github.com\n\n", encoding: "utf8", env: { ...process.env, GATE_RUNNER_PUSH_TOKEN: "ghs_testtesttesttesttest1", GIT_TERMINAL_PROMPT: "0" },
    });
    expect(d.stdout).toContain("username=x-access-token");
    expect(d.stdout).toContain("password=ghs_testtesttesttesttest1");
    expect(HELPER).not.toMatch(/ghs_/);
  });

  it("redact: sk-ant- and ghs_ values and a PEM never print", () => {
    expect(redact(`a ${CLAUDE_TOKEN} b ghs_abcdefghijklmnopqrstu c -----BEGIN RSA PRIVATE KEY-----\nAAA\n-----END RSA PRIVATE KEY-----`))
      .toBe("a sk-ant-<hidden> b ghs_<hidden> c <private key hidden>");
  });

  it("claude adapter: isolated=docker, no secret in env, arguments without MCP or project settings, parse returns code/cost/text only", () => {
    expect(claude.isolated).toBe("docker");
    expect(Object.keys(claude.env({ proxy: "http://p:8888" })).join(" ")).not.toMatch(/TOKEN|KEY|SECRET/);
    const a = claude.args({ budget: "5.00", model: "haiku" });
    expect(a).toEqual(expect.arrayContaining(["-p", "--output-format", "json", "--strict-mcp-config", "--setting-sources", "user", "--max-budget-usd", "5.00"]));
    expect(a.slice(a.indexOf("--model"), a.indexOf("--model") + 2)).toEqual(["--model", "haiku"]);
    // tiers map to CLI aliases, never dated model ids; anything else is refused by the adapter itself
    expect(claude.models).toEqual({ small: "haiku", default: "sonnet", strong: "opus" });
    for (const bad of ["claude-3-opus-20240229", "gpt-4", "", undefined]) expect(() => claude.args({ budget: "1.00", model: bad as string })).toThrow("not one of its aliases");
    expect(a.join(" ")).not.toMatch(/--add-dir|--settings /);
    expect(claude.parse('{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.5,"result":"hi","x":{"y":1}}', 0)).toEqual({ code: 0, cost: 0.5, text: "hi" });
    expect(claude.parse('{"type":"result","subtype":"error_max_budget_usd","is_error":true,"total_cost_usd":5}', 1)).toMatchObject({ code: 1, cost: 5 });
    expect(claude.parse("Result: PASS", 0)).toMatchObject({ code: 1 });
  });

  it("the image: base pinned by digest, CLI by version, non-root, entrypoint reads the token file and the prompt file", () => {
    const d = readFileSync("scripts/lib/engine/Dockerfile", "utf8");
    expect(d).toMatch(/^FROM node:[0-9.]+-bookworm-slim@sha256:[0-9a-f]{64}$/m);
    expect(d).toMatch(/CLAUDE_CODE_VERSION=[0-9]+\.[0-9]+\.[0-9]+/);
    expect(d).toMatch(/^USER 10001:10001$/m);
    expect(readFileSync("scripts/lib/engine/egress/Dockerfile", "utf8")).toMatch(/^FROM alpine:[0-9.]+@sha256:[0-9a-f]{64}$/m);
    const e = readFileSync("scripts/lib/engine/entrypoint.sh", "utf8");
    expect(e).toContain("< /run/secrets/claude");
    expect(e).toContain("< /in/prompt.md");
    expect(readFileSync("scripts/lib/engine/egress/filter", "utf8").trim()).toBe("^api\\.anthropic\\.com$");
    // 6d N4, N8: the install image on the same pinned base, no Claude CLI, no token logic, scripts off; the registry
    // proxy filter is exactly registry.npmjs.org
    const i = readFileSync("scripts/lib/engine/install/Dockerfile", "utf8");
    expect(i).toMatch(/^FROM node:[0-9.]+-bookworm-slim@sha256:[0-9a-f]{64}$/m);
    expect(i.split("\n").find((l) => l.startsWith("FROM"))).toBe(d.split("\n").find((l) => l.startsWith("FROM")));
    expect(i).not.toMatch(/@anthropic-ai|claude-code|run\/secrets|apt-get install|gate-engine/i);
    expect(i).toMatch(/^USER 10001:10001$/m);
    expect(i).toContain("NPM_CONFIG_IGNORE_SCRIPTS=true");
    expect(readFileSync("scripts/lib/engine/npm-egress/Dockerfile", "utf8")).toMatch(/^FROM alpine:[0-9.]+@sha256:[0-9a-f]{64}$/m);
    expect(readFileSync("scripts/lib/engine/npm-egress/filter", "utf8")).toBe("^registry\\.npmjs\\.org$\n");
    expect(readFileSync("scripts/lib/engine/npm-egress/tinyproxy.conf", "utf8")).toMatch(/^FilterDefaultDeny Yes$[\s\S]*^ConnectPort 443$/m);
  });
});
