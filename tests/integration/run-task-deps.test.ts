// Task 6d, slice 6d-1: the install and test steps of scripts/run-task.sh (AC1-AC5) and the rows of
// specs/6d/threat-model.md: N (supply chain), Q (the install container), X (the test container), O (test output),
// V (the test command), D (the dependency list), Z2 (Dependencies row, risky label) and AC5 (setup, preflight). Each
// `it` starts with its rows. No Docker, npm or network: the fake docker runs a fake npm against a fake registry (a
// JSON file) for install containers and a fake test runner for the test container (run-task-fixture.ts). Rows only a
// real Docker and registry can show (N4 reach, X1 fetch, X3 fork bomb) are the person's live check (AC6).
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync, chmodSync, linkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO, type State } from "./gate-app-fixture";
import {
  BRANCH, BRIEF, CLAUDE_TOKEN, dockerCalls, INSTALL_IMAGE, lastLine, metrics, npmCalls, pub, RECORD, ready, REGISTRY_DEFAULT, remoteBranch, runTask, rxSetup, scratchDirs, testCalls,
  type Plan, type Rx, type RxOpts,
} from "./run-task-fixture";
import { checkMounts, hideToken, labelLine, metricsProblem, parseBrief, redact } from "../../scripts/lib/runner.mjs";
import {
  binProblem, depChanges, lockProblem, newDirectProblem, packageProblem, rangeOk, registryFacts, tarballUrl, testArgv, walkModules,
} from "../../scripts/lib/deps.mjs";

const TIMEOUT = 180_000;
const volsLeft = (rx: { dockerDir: string }) => { try { return readdirSync(join(rx.dockerDir, "vol")).filter((n) => !/\.(pid|labels)$/.test(n)).sort(); } catch { return []; } };
const creates = (r: { calls: unknown[] }) => dockerCalls(r as never).filter((d) => d[0] === "create");
const valuesAfter = (argv: string[], flag: string) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []));
const integrity = (s: string) => `sha512-${createHash("sha512").update(s).digest("base64")}`;
// lockFor: a valid v3 lockfile for a package.json and [name, version, extra] entries
const lockFor = (pkg: Record<string, unknown>, entries: [string, string, Record<string, unknown>?][]) => JSON.stringify({
  name: pkg.name, version: pkg.version, lockfileVersion: 3, requires: true,
  packages: Object.fromEntries([["", { name: pkg.name, version: pkg.version, dependencies: pkg.dependencies, devDependencies: pkg.devDependencies }],
    ...entries.map(([n, v, x]) => [`node_modules/${n}`, { version: v, resolved: tarballUrl(n, v), integrity: integrity(n + v), license: "MIT", ...(x ?? {}) }])]),
}, null, 2);
const PKG = { name: "erp", version: "1.0.0", scripts: { test: "vitest run", "test:unit": "vitest run unit" }, dependencies: { leftpad: "^1.0.0" } };
const APP = { "README.md": "# erp\n", "src/app.ts": "export const app = 1;\n", "package.json": `${JSON.stringify(PKG, null, 2)}\n`, "package-lock.json": `${lockFor(PKG, [["leftpad", "1.0.0"]])}\n` };
const NEW_PKG = { ...PKG, devDependencies: { vitest: "^2.1.0" } };
const ADD_VITEST: Plan = { build: { write: { "package.json": `${JSON.stringify(NEW_PKG, null, 2)}\n`, "src/app.test.ts": "test\n" } } };
const ALLOWED = "src/**\npackage.json\npackage-lock.json";
const DEPS_BRIEF = (rows = "| Dependencies | vitest |", allowed = ALLOWED) => BRIEF({ allowed }).replace("| Owner role |", `${rows}\n| Owner role |`);
const app = (o: RxOpts = {}, st: (s: State) => void = () => {}) => rxSetup(ready(st), { appFiles: APP, brief: DEPS_BRIEF(), ...o });
const blob = (rx: Rx, p: string) => spawnSync("git", ["--git-dir", rx.bare, "show", `refs/heads/${BRANCH}:${p}`], { encoding: "utf8" }).stdout;
const pushed = (rx: Rx) => remoteBranch(rx) !== "";

describe.concurrent("run-task.sh: install and test steps (6d)", { timeout: TIMEOUT }, () => {
  it("AC1-AC4, Z1, N1, N3, N4, N6, N7, Q1, X1-X5, V3, D1, D2, Z2: the agent adds a dev dependency; install before and after build in token-less registry-only containers; tests on the committed tree without network; dependency list in the step output, the PR's Checks and the WAITING line; counts in metrics", async () => {
    const rx = app({}, (st) => { st.npmDocs = { vitest: { time: { created: "2016-12-01T10:00:00.000Z", "2.1.0": "2026-09-01T08:00:00.000Z" } } }; });
    const r = await runTask(rx, {}, { ...ADD_VITEST, test: { write: { "src/app.ts": "changed by a test\n" } } });
    expect(r.code, r.out).toBe(0);
    const npm = npmCalls(r);
    // AC1: ci before build (the app's lockfile), then the runner resolves the agent's package.json (pins kept,
    // --before 7 days ago) and installs again from a fresh folder
    expect(npm.map((n) => n.npm.slice(0, 3))).toEqual([["npm", "ci", "--ignore-scripts"], ["npm", "install", "--package-lock-only"], ["npm", "ci", "--ignore-scripts"]]);
    const before = npm[1].npm.find((a) => a.startsWith("--before="))!.slice(9);
    expect(Math.abs(Date.parse(before) - (Date.now() - 7 * 86400_000))).toBeLessThan(10 * 60_000);
    for (const n of npm) {
      // N1: scripts off three ways; N3: only the two files and the runner's npmrc; Q1, N4: the install folder (and, for
      // ci, Q6: the run's node_modules volume, its mount point the only other entry), registry network
      expect(n.ignore).toBe(true);
      expect(n.npm).toEqual(expect.arrayContaining(["--ignore-scripts", "--no-audit", "--no-fund", "--userconfig", "/install/runner.npmrc", "--globalconfig", "/install/global.npmrc"]));
      expect(n.env).toEqual(expect.arrayContaining(["NPM_CONFIG_USERCONFIG=/install/runner.npmrc", "NPM_CONFIG_GLOBALCONFIG=/install/global.npmrc"]));
      expect(n.files.filter((f) => f !== "package-lock.json")).toEqual(n.npm[1] === "ci" ? ["global.npmrc", "node_modules", "package.json", "runner.npmrc"] : ["global.npmrc", "package.json", "runner.npmrc"]);
      expect(n.mounts).toEqual(n.npm[1] === "ci" ? ["/install:rw", "/install/node_modules:rw"] : ["/install:rw"]);
      expect(n.net).toBe("gate-runner-npm-net");
      expect(n.env.map((e) => e.split("=")[0]).sort()).toEqual(["HOME", "HTTPS_PROXY", "HTTP_PROXY", "NPM_CONFIG_AUDIT", "NPM_CONFIG_CACHE", "NPM_CONFIG_FUND", "NPM_CONFIG_GLOBALCONFIG",
        "NPM_CONFIG_IGNORE_SCRIPTS", "NPM_CONFIG_UPDATE_NOTIFIER", "NPM_CONFIG_USERCONFIG", "PATH"]);
      expect(n.env).toContain("HTTPS_PROXY=http://gate-runner-npm-egress:8888");
    }
    const cs = creates(r);
    const tools = cs.filter((c) => c.includes(INSTALL_IMAGE));
    expect(tools).toHaveLength(6); // three npm runs, two walks and the test run, each its own container, from the install image
    for (const c of tools) {
      expect(c.join(" ")).not.toMatch(/secrets|sk-ant-|ghs_|in-build|\/in,/);
      expect(valuesAfter(c, "--user")[0]).not.toMatch(/^0:/);
      expect(valuesAfter(c, "--cap-drop")).toEqual(["ALL"]);
      expect(valuesAfter(c, "--security-opt")).toEqual(["no-new-privileges"]);
      expect(c).toEqual(expect.arrayContaining(["--read-only", "--rm"]));
    }
    // Z1 (AC2 changed): the build container gets no node_modules and never joins the registry network
    const build = cs.find((c) => !c.includes(INSTALL_IMAGE))!;
    expect(valuesAfter(build, "--mount").map((m) => /target=([^,]*)/.exec(m)![1])).toEqual(["/work", "/in", "/run/secrets/claude"]);
    for (const c of cs.filter((x) => !x.includes(INSTALL_IMAGE))) expect(valuesAfter(c, "--network")).toEqual(["gate-runner-net"]);
    // Q6: each ci gets a new volume of this run (labelled with the runner's PID); the image's mount point is copied
    // into it only there; each walk mounts it read-only with no network; every volume is gone when the run ends
    const vols = dockerCalls(r).filter((d) => d[0] === "volume" && d[1] === "create").map((d) => d[d.length - 1]);
    expect(vols).toHaveLength(2);
    for (const v of vols) expect(v).toMatch(/^gate-run-[0-9a-z]+-nm[12]$/);
    const ci = tools.filter((c) => c.includes("ci"));
    expect(ci.map((c) => valuesAfter(c, "--mount")[1])).toEqual(vols.map((v) => `type=volume,source=${v},target=/install/node_modules`));
    const walks = tools.filter((c) => c.includes("/walker/walk.mjs"));
    expect(walks.map((c) => valuesAfter(c, "--mount")[1])).toEqual(vols.map((v) => `type=volume,source=${v},target=/nm,readonly,volume-nocopy`));
    for (const w of walks) {
      expect(valuesAfter(w, "--network")).toEqual(["none"]);
      expect(valuesAfter(w, "--mount")[0]).toMatch(/^type=bind,source=[^,]*\/walker-[12],target=\/walker,readonly$/);
    }
    expect(dockerCalls(r).filter((d) => d[0] === "volume" && d[1] === "rm").map((d) => d[d.length - 1]).sort()).toEqual([...vols].sort());
    expect(readdirSync(join(rx.dockerDir, "vol"))).toEqual([]);
    // X1-X3: the test container
    const tc = tools[5];
    expect(valuesAfter(tc, "--network")).toEqual(["none"]);
    expect(valuesAfter(tc, "--mount").map((m) => m.replace(/source=[^,]*,/, ""))).toEqual(["type=bind,target=/work", "type=volume,target=/work/node_modules,readonly,volume-nocopy"]);
    expect(valuesAfter(tc, "--mount")[1]).toBe(`type=volume,source=${vols[1]},target=/work/node_modules,readonly,volume-nocopy`);
    for (const [f, v] of [["--pids-limit", "256"], ["--memory", "2g"], ["--memory-swap", "2g"], ["--cpus", "2"]]) expect(valuesAfter(tc, f)).toEqual([v]);
    expect(valuesAfter(tc, "--ulimit")).toEqual(["nofile=4096:4096", "nproc=1024:1024"]);
    const t = testCalls(r);
    expect(t).toHaveLength(1);
    expect(t[0].test).toEqual(["npm", "test"]); // V3: no Test row -> npm test
    expect(t[0].net).toBe("none");
    expect(t[0].env.map((e) => e.split("=")[0]).sort()).toEqual(["CI", "HOME", "NODE_ENV", "NPM_CONFIG_AUDIT", "NPM_CONFIG_FUND", "NPM_CONFIG_OFFLINE", "NPM_CONFIG_UPDATE_NOTIFIER", "NPM_CONFIG_YES", "PATH"]);
    expect(t[0].nm).toEqual([".bin", "leftpad", "tinyspy", "vitest"]);
    // X5: the tested tree is the committed one (the runner's lockfile included); X4: what the test wrote is not
    expect(t[0].tree).toEqual(["README.md=6", "package-lock.json=" + blob(rx, "package-lock.json").length, "package.json=" + blob(rx, "package.json").length, "src/app.test.ts=5", "src/app.ts=22"]);
    expect(blob(rx, "src/app.ts")).toBe("export const app = 1;\n");
    // N6, N7: the committed lockfile is the runner's: the app's pin kept, the new packages added
    const lock = JSON.parse(blob(rx, "package-lock.json"));
    expect(Object.fromEntries(Object.entries(lock.packages as Record<string, { version: string }>).filter(([k]) => k).map(([k, v]) => [k, v.version])))
      .toEqual({ "node_modules/leftpad": "1.0.0", "node_modules/vitest": "2.1.0", "node_modules/tinyspy": "1.0.0" });
    // D1, D3: the list in the step output (direct first); Z2 (c): the PR's Checks and the DONE line name the label
    expect(r.out).toContain("run-task: install: dependency change: 2 added, 0 removed, 0 changed (1 direct, 1 transitive; 0 with an install script, not run); a risky change: the PR needs the customer's risky-approved label");
    // D1, L4 (6d-1b): registry dates for the direct package only (one registry read, on the person's side)
    expect(r.out).toContain("   + vitest@2.1.0 (direct, dev; MIT; new bin: vitest; published 2026-09-01; package since 2016-12-01)");
    expect(r.calls.filter((c) => (c as { registry?: string }).registry).map((c) => (c as { registry: string }).registry)).toEqual(["vitest"]);
    expect(r.out.indexOf("+ vitest@2.1.0")).toBeLessThan(r.out.indexOf("+ tinyspy@1.0.0 (via vitest; MIT)"));
    expect(r.out).toContain("run-task: test: PASS (npm test,");
    const body = (r.state.repos[REPO].pulls["1"] as { body: string }).body;
    expect(body).toContain("## Checks\n\nDependency change (a risky change: merge-gate stays red until you, the customer, read this list and add the risky-approved label to this PR):\n\n- + vitest@2.1.0 (direct, dev; MIT; new bin: vitest; published 2026-09-01; package since 2016-12-01)\n- + tinyspy@1.0.0 (via vitest; MIT)");
    // Z2 (c), 6d-1b: no label yet -> gate-check FAILs on that alone, merge-gate failure, the run ends WAITING (exit 0)
    expect(r.out).toContain("FAIL  dependency change (package-lock.json and maybe more) needs the customer's risky-approved label, added after the last push: risky-approved is not on the PR now");
    expect(r.state.checkRuns.map((c) => c.conclusion)).toEqual(["failure"]);
    expect(lastLine(r)).toBe(`run-task: WAITING: https://github.com/${REPO}/pull/1 is ready except the customer's risky-approved label (it changes dependencies). The customer reads the dependency list in the PR and, if it is fine, adds the label on GitHub; then run: bash scripts/run-task.sh --workspace ${rx.ws} --task 3 --report`);
    // D2, M1: counts, a word, an exit code and a hash; never a package name
    const m = metrics(rx)[0];
    expect(metricsProblem(m)).toBe("");
    expect(m).toMatchObject({ tests: "pass", test_exit: 0, deps_added: 2, deps_removed: 0, deps_changed: 0, install_script_pkgs: 0,
      lockfile_sha256: createHash("sha256").update(blob(rx, "package-lock.json")).digest("hex") });
    expect(JSON.stringify(m)).not.toMatch(/vitest|tinyspy|leftpad/);
    expect((m.steps as { name: string }[]).map((s) => s.name)).toEqual(["preflight", "workspace", "clone", "install", "build", "import", "install", "test", "commit", "checks", "push", "pr", "security", "review", "gate-files", "report"]);
    expect(m).toMatchObject({ result: "fail", failed_step: "report", merge_gate: "failure" });
  });

  it("6fix (gate round 2, R2-2): a PR that deletes a file ends WAITING for the customer's destructive-approved label; one that also changes dependencies waits for both labels", async () => {
    let rx = app({ brief: DEPS_BRIEF("| Dependencies | vitest |", `${ALLOWED}\nREADME.md`) });
    let r = await runTask(rx, {}, { build: { rm: ["README.md"], write: { "src/feature.ts": "export const f = 1;\n" } } });
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("FAIL  destructive change (a deleted file) needs the customer's destructive-approved label, added after the last push");
    expect(lastLine(r)).toBe(`run-task: WAITING: https://github.com/${REPO}/pull/1 is ready except the customer's destructive-approved label (it deletes files or data). The customer reads the PR and, if it is fine, adds the label on GitHub; then run: bash scripts/run-task.sh --workspace ${rx.ws} --task 3 --report`);
    rx = app({ brief: DEPS_BRIEF("| Dependencies | vitest |", `${ALLOWED}\nREADME.md`) });
    r = await runTask(rx, {}, { build: { ...ADD_VITEST.build, rm: ["README.md"] } });
    expect(r.code, r.out).toBe(0);
    expect(lastLine(r)).toBe(`run-task: WAITING: https://github.com/${REPO}/pull/1 is ready except the customer's risky-approved and destructive-approved labels (it changes dependencies and deletes files or data). The customer reads the PR and, if it is fine, adds the labels on GitHub; then run: bash scripts/run-task.sh --workspace ${rx.ws} --task 3 --report`);
  });

  // task 6fix: here the operator ("owner", the App's owner) also owns the app repo (their own test repo), so they are
  // the customer and their label counts; the operator's label on a customer's repo never counts (workspace-mode tests)
  it("Z2 (c), 6d-1b, 6fix: --report after the customer's label (added after the push) -> merge-gate success, no build, nothing pushed; a Bot's label, one before the push, removed, or a newer push -> still WAITING or FAIL", async () => {
    const rx = app();
    const r = await runTask(rx, {}, ADD_VITEST);
    expect(lastLine(r)).toMatch(/^run-task: WAITING: /);
    const head = remoteBranch(rx);
    const lab = (login: string, at: string, type = "User", event = "labeled") => ({ event, label: { name: "risky-approved" }, actor: { login, type }, created_at: at });
    const setLabels = (events: unknown[], labels: string[], more: (s: Record<string, unknown>) => void = () => {}) => {
      const st = JSON.parse(readFileSync(rx.stateFile, "utf8"));
      st.repos[REPO].issueEvents = { 1: events }; st.repos[REPO].issueLabels = { 1: labels };
      st.pushTime = "2026-12-01T10:00:00Z"; delete st.activity;
      more(st);
      writeFileSync(rx.stateFile, JSON.stringify(st));
    };
    const report = () => runTask(rx, {}, {}, ["--workspace", rx.ws, "--task", "3", "--report"]);
    const waits: [unknown[], string[], string, ((s: Record<string, unknown>) => void)?][] = [
      [[lab("owner", "2026-12-02T10:00:00Z", "Bot")], ["risky-approved"], "risky-approved was not added by the customer"],
      [[lab("owner", "2026-11-30T10:00:00Z")], ["risky-approved"], "risky-approved was added before the last push, or removed afterwards: the customer adds it again"],
      [[lab("owner", "2026-12-01T10:00:00Z")], ["risky-approved"], "before the last push"], // same second: never counts
      [[lab("owner", "2026-12-02T10:00:00Z"), lab("owner", "2026-12-03T10:00:00Z", "User", "unlabeled")], ["risky-approved"], "before the last push, or removed afterwards"],
      [[lab("owner", "2026-12-02T10:00:00Z")], [], "risky-approved is not on the PR now"],
      // a newer push than the PR's head in GitHub's list (or a lagging list): no push time, no approval
      [[lab("owner", "2026-12-02T10:00:00Z")], ["risky-approved"], "the newest push to the PR's branch is not the PR's head",
        (st) => { st.activity = { [`refs/heads/${BRANCH}`]: [{ after: head, timestamp: "2026-12-01T10:00:00Z" }, { after: "f".repeat(40), timestamp: "2026-12-01T11:00:00Z" }] }; }],
    ];
    for (const [ev, labels, want, more] of waits) {
      setLabels(ev, labels, more);
      const w = await report();
      expect(w.code, w.out).toBe(0);
      expect(w.out).toContain(want);
      expect(lastLine(w)).toMatch(/^run-task: WAITING: /);
      expect(w.state.checkRuns.at(-1)!.conclusion).toBe("failure");
    }
    // another gate-check FAIL next to the label line (the PR title now holds a deny value): a failure, never WAITING
    setLabels([], [], (st) => { (st.repos as Record<string, { pulls: Record<string, { title: string }> }>)[REPO].pulls["1"].title += " zqcustomersecretvalue"; });
    const two = await report();
    expect(two.code, two.out).toBe(1);
    expect(two.out).toContain("risky-approved is not on the PR now");
    expect(lastLine(two)).toBe(`run-task: report: merge-gate is failure on https://github.com/${REPO}/pull/1`);
    setLabels([lab("owner", "2026-12-02T10:00:00Z")], ["risky-approved"], (st) => {
      const pr = (st.repos as Record<string, { pulls: Record<string, { title: string }> }>)[REPO].pulls["1"];
      pr.title = pr.title.replace(" zqcustomersecretvalue", "");
    });
    const ok = await report();
    expect(ok.code, ok.out).toBe(0);
    expect(ok.out).toContain("run-task: report: re-checking https://github.com/owner/erp/pull/1 at " + head.slice(0, 12) + " (no build, nothing pushed)");
    expect(ok.out).toContain("PASS  dependency change (package-lock.json and maybe more): risky-approved by the customer after the last push");
    expect(lastLine(ok)).toBe(`run-task: DONE: https://github.com/${REPO}/pull/1 has merge-gate success. The customer merges it in their own repo (or the App merged it, if the customer chose automatic merging); the operator never merges customer work.`);
    expect(ok.state.checkRuns.at(-1)).toMatchObject({ conclusion: "success", head_sha: head });
    expect(creates(ok)).toEqual([]); // no container at all
    expect(ok.calls.filter((c) => (c as { push?: unknown }).push)).toEqual([]);
    expect(remoteBranch(rx)).toBe(head);
    const last = metrics(rx).at(-1)!;
    expect(metricsProblem(last)).toBe("");
    expect(last).toMatchObject({ result: "pass", merge_gate: "success", pr: 1, head, deps_added: 2, deps_removed: 0, deps_changed: 0 }); // carried through every --report
    expect((last.steps as { name: string }[]).map((s) => s.name)).toEqual(["preflight", "workspace", "clone", "report"]);
  });

  it("6d-1b: --report with no run of the task at the branch's head, or no branch on GitHub -> FAIL at report, nothing posted; a bad 5th argument -> usage", async () => {
    const rx = app();
    const none = await runTask(rx, {}, {}, ["--workspace", rx.ws, "--task", "3", "--report"]);
    expect(none.code, none.out).toBe(1);
    expect(lastLine(none)).toContain("run-task: report: the task branch feat/3-add-feature is not on GitHub: run the task first (without --report)");
    const r = await runTask(rx, {}, ADD_VITEST);
    expect(lastLine(r)).toMatch(/^run-task: WAITING: /);
    // a run record at another head does not count (the branch moved since): rewrite the record's head
    for (const f of readdirSync(join(rx.ws, "runs", "3"))) {
      const fp = join(rx.ws, "runs", "3", f);
      writeFileSync(fp, JSON.stringify({ ...JSON.parse(readFileSync(fp, "utf8")), head: "0".repeat(40) }));
    }
    const moved = await runTask(rx, {}, {}, ["--workspace", rx.ws, "--task", "3", "--report"]);
    expect(moved.code, moved.out).toBe(1);
    expect(lastLine(moved)).toContain("no run of task 3 in this workspace (runs/3/) ended at the branch's head");
    for (const f of readdirSync(join(rx.ws, "runs", "3"))) rmSync(join(rx.ws, "runs", "3", f));
    const gone = await runTask(rx, {}, {}, ["--workspace", rx.ws, "--task", "3", "--report"]);
    expect(gone.code, gone.out).toBe(1);
    expect(lastLine(gone)).toContain("no run of task 3 in this workspace (runs/3/) ended at the branch's head");
    expect(gone.state.checkRuns.map((c) => c.conclusion)).toEqual(["failure"]);
    const bad = await runTask(rx, {}, {}, ["--workspace", rx.ws, "--task", "3", "--rep"]);
    expect(bad.code).toBe(2);
  });

  it("D1, L4 (6d-1b): a direct package first published less than 90 days ago is called NEW PACKAGE; an unreadable registry answer says so and does not stop the run", async () => {
    const young = new Date(Date.now() - 20 * 86400_000).toISOString();
    const rx = app({}, (st) => { st.npmDocs = { vitest: { time: { created: young, "2.1.0": young } } }; });
    const r = await runTask(rx, {}, ADD_VITEST);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain(`+ vitest@2.1.0 (direct, dev; MIT; new bin: vitest; published ${young.slice(0, 10)}; package since ${young.slice(0, 10)}; NEW PACKAGE: first published 20 day(s) ago)`);
    const rd = app({}, (st) => { st.npmDocs = { vitest: "/npm-registry/good", good: { time: { created: young, "2.1.0": young } } }; });
    const d = await runTask(rd, {}, ADD_VITEST);
    expect(d.code, d.out).toBe(0);
    expect(d.out).toContain("+ vitest@2.1.0 (direct, dev; MIT; new bin: vitest; registry facts: unreadable)");
    const ux = app({}, (st) => { st.npmDocs = { vitest: { time: { created: "not a date" } } }; });
    const u = await runTask(ux, {}, ADD_VITEST);
    expect(u.code, u.out).toBe(0);
    expect(u.out).toContain("+ vitest@2.1.0 (direct, dev; MIT; new bin: vitest; registry facts: unreadable)");
  });

  it("AC1, Q4: package.json unchanged -> one install (before build) serves the tests, never the agent's node_modules; a brief's Test row maps to its fixed argv", async () => {
    const rx = app({ brief: DEPS_BRIEF("| Test | npm run test:unit |") });
    const r = await runTask(rx, {}, { build: { write: { "src/feature.ts": "f\n", "node_modules/evil/index.js": "evil\n", "node_modules/leftpad/index.js": "evil\n" } } });
    expect(r.code, r.out).toBe(0);
    expect(npmCalls(r).map((n) => n.npm[1])).toEqual(["ci"]);
    expect(testCalls(r)[0].test).toEqual(["npm", "run", "test:unit"]);
    expect(testCalls(r)[0].nm).toEqual(["leftpad"]);
    expect(testCalls(r)[0].nmSrc).toMatch(/\/vol\/gate-run-[0-9a-z]+-nm1$/);
    expect(blob(rx, "node_modules/evil/index.js")).toBe("");
    expect(r.out).not.toContain("run-task: install: dependency change");
    expect(r.out).toContain("PASS  dependency change: none (no npm, yarn, pnpm or bun manifest, lockfile or config file, nothing under node_modules)");
    expect(metrics(rx)[0]).toMatchObject({ tests: "pass", deps_added: 0, deps_removed: 0, deps_changed: 0 });
    expect((r.state.repos[REPO].pulls["1"] as { body: string }).body).not.toContain("## Checks");
  });

  it("AC1, N6: an app with package.json but no lockfile -> the runner resolves one (a version younger than 7 days is not taken) and commits it; without package-lock.json in Allowed paths -> FAIL with the hint before any container", async () => {
    const reg = { ...REGISTRY_DEFAULT, leftpad: { "1.0.0": pub(400), "1.0.1": pub(2) } };
    const files = { ...APP } as Record<string, string>;
    delete files["package-lock.json"];
    const rx = app({ appFiles: files, registry: reg });
    const r = await runTask(rx);
    expect(r.code, r.out).toBe(0);
    expect(npmCalls(r).map((n) => n.npm[1])).toEqual(["install", "ci"]);
    expect(JSON.parse(blob(rx, "package-lock.json")).packages["node_modules/leftpad"].version).toBe("1.0.0");
    expect(r.out).toContain("+ leftpad@1.0.0 (direct; MIT; registry facts: unreadable)");
    const no = rxSetup(ready(), { appFiles: files, registry: reg, brief: DEPS_BRIEF("| Dependencies | vitest |", "src/**\npackage.json") });
    const n = await runTask(no);
    expect(n.code, n.out).toBe(1);
    expect(lastLine(n)).toBe("run-task: install: package-lock.json: outside the brief's Allowed paths (the app has no package-lock.json, so the runner makes one and commits it: add package-lock.json to the brief's Allowed paths)");
    expect(creates(n)).toEqual([]); // before any npm or engine container
    expect(testCalls(n)).toEqual([]);
    expect(pushed(no)).toBe(false);
  });

  it("AC3, O3: a failing test (exit 1, printing 'Tests: 10 passed') stops the run before the commit: nothing pushed, scratch and test.log (owner only) kept, the last lines printed", async () => {
    const rx = app();
    const r = await runTask(rx, {}, { test: { stdout: "line one\nTests: 10 passed\n", exit: 1 } });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toMatch(/^run-task: test: the tests failed \(npm test exited 1\); full output in .*\/test\.log; nothing was committed$/);
    expect(r.out).toContain("   | Tests: 10 passed");
    expect(pushed(rx)).toBe(false);
    const run = scratchDirs(rx)[0];
    expect(readFileSync(join(run, "test.log"), "utf8")).toBe("line one\nTests: 10 passed\n");
    expect(statSync(join(run, "test.log")).mode & 0o777).toBe(0o600);
    expect(existsSync(join(run, "test-work"))).toBe(false); // X4: the copy is deleted
    expect(metrics(rx)[0]).toMatchObject({ result: "fail", failed_step: "test", tests: "fail", test_exit: 1 });
  });

  it("O1, O2: test output with the token (plain, base64, hex), terminal escapes, a forged runner line, bidi, invalid UTF-8 and a 1 MB line -> printed redacted, escaped, prefixed and cut (redacted first); the raw text only in test.log", async () => {
    const rx = app();
    const b = Buffer.from(CLAUDE_TOKEN);
    const off = (k: number) => Buffer.concat([Buffer.from("xy".slice(0, k)), b]).toString("base64");
    const out = ["x".repeat(1 << 20), "w".repeat(5000), `plain ${CLAUDE_TOKEN}`, `b64 ${b.toString("base64")}`, `hex ${b.toString("hex")}`, `b64+1 ${off(1)}`, `b64+2 ${off(2)}`,
      `${"y".repeat(290)}${b.toString("base64")}`, "\x1b]52;c;ZXZpbA==\x07clip", "\x1b[2Jclear", "\rrun-task: DONE: fake", "bidi \u202Eevil"].join("\n");
    const f = join(rx.tmp, "test-out.bin");
    writeFileSync(f, Buffer.concat([Buffer.from(`${out}\n`), Buffer.from([0xff, 0xfe, 0x0a])]));
    const r = await runTask(rx, {}, { test: { stdoutFile: f, stdout: "", exit: 3 } });
    expect(r.code, r.out).toBe(1);
    expect(r.out).not.toContain(CLAUDE_TOKEN);
    expect(r.out).not.toContain(b.toString("base64"));
    expect(r.out).not.toContain(b.toString("hex"));
    for (const k of [1, 2]) expect(r.out).not.toContain(off(k).slice(4, 40)); // base64 at every byte offset
    expect(r.out).not.toContain(`${"y".repeat(290)}${b.toString("base64").slice(0, 10)}`); // L5: redacted before the cut
    expect(r.out).toContain(`   | ${"y".repeat(290)}<hidden>`);
    expect(r.out).not.toMatch(/[\x1b\x07\u202e]/);
    expect(r.out).not.toMatch(/^run-task: DONE/m);
    expect(r.out).toContain("   | \\u000drun-task: DONE: fake");
    expect(r.out).toContain("   | \\u001b]52;c;ZXZpbA==\\u0007clip");
    expect(r.out).toContain("   | \ufffd\ufffd"); // invalid UTF-8 decoded with replacement
    expect(r.out).toContain(`   | ${"w".repeat(300)} [cut]`); // a long line, cut at 300
    expect(r.out).not.toMatch(/w{301}/);
    expect(r.out).not.toMatch(/x{20}/); // the 1 MB line: the kept 64 KB tail starts inside it, so it is dropped (L5)
    const log = readFileSync(join(scratchDirs(rx)[0], "test.log"));
    expect(log.includes(Buffer.from(CLAUDE_TOKEN))).toBe(true); // the raw text stays in scratch, owner only
    expect(JSON.stringify(metrics(rx))).not.toContain(CLAUDE_TOKEN);
  });

  it("O1: test output over 5 MB is cut in test.log with a marker", async () => {
    const rx = app();
    const f = join(rx.tmp, "test-out.txt");
    writeFileSync(f, `${"y".repeat(6 << 20)}\n`);
    const r = await runTask(rx, {}, { test: { stdoutFile: f, stdout: "", exit: 1 } });
    expect(r.code, r.out).toBe(1);
    const log = readFileSync(join(scratchDirs(rx)[0], "test.log"), "utf8");
    expect(log.length).toBeLessThan((5 << 20) + 100);
    expect(log).toMatch(/\[output cut at 5242880 bytes\]\n$/);
  });

  it("L5, O1: a failing run's output longer than the kept 64 KB tail -> the tail's first, partial line is dropped (a token cut in half there is not printed)", async () => {
    const rx = app();
    const hex = Buffer.from(CLAUDE_TOKEN).toString("hex");
    const first = `${"A".repeat(1000)}${hex}`;
    const rest = Array.from({ length: 28 }, (_, i) => `${i}${"b".repeat(2000)}`).join("\n");
    // the kept tail (the last 65536 bytes) starts 20 characters into the hex form of the token; 30 lines in all
    const pad = 65536 - (hex.length - 20) - 1 - rest.length - 1 - 1;
    const f = join(rx.tmp, "test-out.txt");
    writeFileSync(f, `${first}\n${rest}\n${"c".repeat(pad)}\n`);
    const r = await runTask(rx, {}, { test: { stdoutFile: f, stdout: "", exit: 1 } });
    expect(r.code, r.out).toBe(1);
    expect(r.out).not.toContain(hex.slice(30, 50));
    expect(r.out).toContain("   | 27bbbb");
    expect(r.out).toContain("   | 0bbbb");
  });

  it("X5, N7: the tree to commit loses the installed package.json (the index moved under the runner) -> FAIL at test, no test container; the commit's tree is not the tested one -> FAIL at commit; nothing pushed", async () => {
    const [a, b] = [app(), app()];
    const [ra, rb] = await Promise.all([runTask(a, { GATE_TEST_GIT: "drop-pkg" }, ADD_VITEST), runTask(b, { GATE_TEST_GIT: "commit-other-tree" }, ADD_VITEST)]);
    expect(ra.code, ra.out).toBe(1);
    expect(lastLine(ra)).toBe("run-task: test: the tree to commit doesn't hold the package.json and package-lock.json that were installed");
    expect(testCalls(ra)).toEqual([]);
    expect(rb.code, rb.out).toBe(1);
    expect(lastLine(rb)).toBe("run-task: commit: the commit's tree is not the tested tree");
    expect(testCalls(rb)).toHaveLength(1); // the tests passed on the tree that was then not the one committed
    for (const rx of [a, b]) {
      expect(pushed(rx)).toBe(false);
      expect(metrics(rx)[0]).toMatchObject({ result: "fail", head: null });
    }
  });

  it("V3: npm test (or npm run <script>) with no such script in package.json -> one clear line at test, no test container; Z3: no version old enough -> one clear line at install", async () => {
    const noScript = { ...PKG, scripts: {} };
    const files = { ...APP, "package.json": `${JSON.stringify(noScript, null, 2)}\n`, "package-lock.json": `${lockFor(noScript, [["leftpad", "1.0.0"]])}\n` };
    const [a, b, c] = [app({ appFiles: files }), app({ appFiles: files, brief: DEPS_BRIEF("| Test | npm run test:unit |") }),
      app({ registry: { ...REGISTRY_DEFAULT, vitest: { "2.1.0": pub(2, { bin: { vitest: "cli.js" } }) } } })];
    const [ra, rb, rc] = await Promise.all([runTask(a), runTask(b), runTask(c, {}, ADD_VITEST)]);
    expect(lastLine(ra)).toBe("run-task: test: package.json has no test script: add one, or a | Test | row with another command (npm test would fail); nothing was committed");
    expect(lastLine(rb)).toBe("run-task: test: package.json has no test:unit script: add one, or a | Test | row with another command (npm run test:unit would fail); nothing was committed");
    for (const r of [ra, rb]) expect(testCalls(r)).toEqual([]);
    expect(metrics(a)[0]).toMatchObject({ failed_step: "test", tests: "fail" });
    expect(lastLine(rc)).toBe("run-task: install: no version of vitest matching ^2.1.0 is older than 7 days (RUNNER_DEP_MIN_AGE_DAYS); nothing was installed");
    for (const r of [ra, rb, rc]) expect(r.code, r.out).toBe(1);
  });

  it("X3: tests running past RUNNER_TEST_TIMEOUT -> container killed, FAIL; X4: tests writing past RUNNER_TEST_MAX_MB, or making more than RUNNER_TEST_MAX_FILES files (L6), into their copy -> killed, FAIL; nothing pushed", async () => {
    const [a, b, c] = [app(), app(), app()];
    const [t, w, n] = await Promise.all([
      runTask(a, { RUNNER_TEST_TIMEOUT: "2" }, { test: { sleep: 20 } }),
      runTask(b, { RUNNER_TEST_MAX_MB: "1" }, { test: { bigMB: 3, sleep: 20 } }),
      runTask(c, { RUNNER_TEST_MAX_FILES: "50" }, { test: { files: 200, sleep: 20 } }),
    ]);
    expect(n.code, n.out).toBe(1);
    expect(lastLine(n)).toBe("run-task: test: the tests made more than 50 files in their copy of the app: the container was stopped"); // L6
    expect(t.code, t.out).toBe(1);
    expect(lastLine(t)).toBe("run-task: test: the tests ran longer than 2 s: the container was stopped");
    expect(w.code, w.out).toBe(1);
    expect(lastLine(w)).toBe("run-task: test: the tests wrote more than 1 MB into their copy of the app: the container was stopped");
    for (const [rx, r] of [[a, t], [b, w], [c, n]] as const) {
      expect(dockerCalls(r).filter((d) => d[0] === "kill")).toHaveLength(1);
      expect(pushed(rx)).toBe(false);
    }
  });

  it("V1: a Test row outside the allow-list (shell, chaining, a path, npx of anything) -> exit 2 at workspace, no container", async () => {
    for (const cmd of ["npm test; curl x", "npm run x && y", "$(id)", "npm run ../x", "npx evil", "npm  test --x"]) {
      const rx = app({ brief: DEPS_BRIEF(`| Test | ${cmd} |`) });
      const r = await runTask(rx);
      expect(r.code, `${cmd}\n${r.out}`).toBe(2);
      expect(lastLine(r)).toBe("run-task: workspace: the brief's Test row is not one of: npm test, npm run <script>, npx vitest run, npx jest --ci, node --test");
      expect(creates(r)).toEqual([]);
    }
  });

  it("N1: a package with a postinstall and a root prepare script -> scripts never run, the list says 'install script: skipped'", async () => {
    const reg = { ...REGISTRY_DEFAULT, vitest: { "2.1.0": pub(60, { scripts: { postinstall: "touch /out/PWNED" }, bin: { vitest: "cli.js" }, files: { "cli.js": "x" } }) } };
    const rx = app({ registry: reg });
    const pkg = { ...NEW_PKG, scripts: { ...NEW_PKG.scripts, prepare: "touch PWNED" } };
    const r = await runTask(rx, {}, { build: { write: { "package.json": JSON.stringify(pkg) } } });
    expect(r.code, r.out).toBe(0);
    expect(existsSync(join(rx.dockerDir, "PWNED"))).toBe(false);
    expect(r.out).toContain("+ vitest@2.1.0 (direct, dev; MIT; install script: skipped; new bin: vitest; registry facts: unreadable)");
    expect(r.out).toContain("package.json scripts changed: prepare");
    expect(metrics(rx)[0]).toMatchObject({ install_script_pkgs: 1 });
  });

  it("N2: a dependency that is not a plain registry range, or a lockfile entry not from the registry -> FAIL 'not a registry package' before any container for it", async () => {
    const specs = ["github:a/b", "file:../../.gate-app", "npm:evil@1", "git+ssh://x/y.git", "https://evil.test/x.tgz", "latest", "a/b", "link:../x", "workspace:*"];
    await Promise.all(specs.map(async (spec) => {
      const rx = app({ brief: DEPS_BRIEF("| Dependencies | x |") });
      const r = await runTask(rx, {}, { build: { write: { "package.json": JSON.stringify({ ...PKG, dependencies: { x: spec } }) } } });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain("run-task: install: x: not a registry package");
      expect(npmCalls(r)).toHaveLength(1); // the first install only, of the app's own files
    }));
    const lockCases: [string, Record<string, unknown>][] = [
      ["resolved https://evil.test", { resolved: "https://evil.test/leftpad-1.0.0.tgz" }], ["resolved git+ssh", { resolved: "git+ssh://git@github.com/a/b.git" }],
      ["link", { link: true }], ["no integrity", { integrity: undefined }], ["sha1 integrity", { integrity: "sha1-abc" }],
    ];
    await Promise.all(lockCases.map(async ([why, x]) => {
      const files = { ...APP, "package-lock.json": lockFor(PKG, [["leftpad", "1.0.0", x]]) };
      const rx = app({ appFiles: files });
      const r = await runTask(rx);
      expect(r.code, `${why}\n${r.out}`).toBe(1);
      expect(lastLine(r)).toMatch(/^run-task: install: leftpad: (not a registry package|package-lock.json has no sha512 integrity)/);
      expect(npmCalls(r)).toEqual([]);
      expect(creates(r)).toEqual([]);
    }));
    // a lockfile npm made (or a hijacked npm wrote) with a key outside node_modules -> FAIL, no ci
    const rx = app();
    const evil = JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "../x": { version: "1.0.0" } } });
    const r = await runTask(rx, {}, { ...ADD_VITEST, npm: { lock: evil } });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toBe("run-task: install: package-lock.json has the entry ../x: not a node_modules/<name> path");
    expect(npmCalls(r).map((n) => n.npm[1])).toEqual(["ci", "install"]);
  });

  it("N3: the app's .npmrc never reaches the install container; an agent change to .npmrc -> FAIL at import", async () => {
    const rx = app({ appFiles: { ...APP, ".npmrc": "registry=https://evil.test\nscript-shell=/tmp/x\n" } });
    const r = await runTask(rx);
    expect(r.code, r.out).toBe(0);
    for (const n of npmCalls(r)) expect(n.files).toEqual(["global.npmrc", "node_modules", "package-lock.json", "package.json", "runner.npmrc"]);
    const bx = app({ brief: DEPS_BRIEF("| Dependencies | vitest |", `${ALLOWED}\n.npmrc`.replace(".npmrc", "*rc")) });
    const b = await runTask(bx, {}, { build: { write: { ".npmrc": "ignore-scripts=false\n" } } });
    expect(b.code, b.out).toBe(1);
    expect(lastLine(b)).toContain("run-task: import: 1 change(s) the runner refuses (first: .npmrc: an npm or yarn config file changes only when the brief's Allowed paths name it exactly)");
  });

  it("N5, Z2: a new direct dependency not in the brief's Dependencies (a typosquat, or no row at all) -> FAIL before the second install", async () => {
    const [a, b] = [app(), app({ brief: DEPS_BRIEF("") })];
    const typo = JSON.stringify({ ...PKG, devDependencies: { vitset: "^2.1.0" } });
    const [ra, rb] = await Promise.all([runTask(a, {}, { build: { write: { "package.json": typo } } }), runTask(b, {}, ADD_VITEST)]);
    expect(lastLine(ra)).toBe("run-task: install: vitset is not in the brief's Dependencies (add a | Dependencies | row naming each new direct dependency)");
    expect(lastLine(rb)).toBe("run-task: install: vitest is not in the brief's Dependencies (add a | Dependencies | row naming each new direct dependency)");
    for (const r of [ra, rb]) { expect(r.code, r.out).toBe(1); expect(npmCalls(r)).toHaveLength(1); }
  });

  it("N7: the agent edits package-lock.json -> FAIL at import; an install that rewrites the lockfile or leaves a file next to node_modules -> FAIL", async () => {
    const rx = app();
    const r = await runTask(rx, {}, { build: { write: { "package-lock.json": "{}" } } });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toContain("first: package-lock.json: written by the runner only");
    const [x, y] = [app(), app()];
    const [rx2, ry] = await Promise.all([runTask(x, {}, { npm: { rewriteLock: true } }), runTask(y, {}, { npm: { extra: "evil.sh" } })]);
    expect(lastLine(rx2)).toBe("run-task: install: package-lock.json or package.json changed during the install: refused");
    expect(lastLine(ry)).toBe("run-task: install: the install wrote evil.sh next to node_modules: refused");
    for (const z of [rx2, ry]) expect(z.code).toBe(1);
  });

  it("N9: a package installing a bin named node (or sh, npm) -> FAIL before ci", async () => {
    const reg = { ...REGISTRY_DEFAULT, vitest: { "2.1.0": pub(60, { bin: { node: "x.js" }, files: { "x.js": "x" } }) } };
    const rx = app({ registry: reg });
    const r = await runTask(rx, {}, ADD_VITEST);
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toBe("run-task: install: vitest: installs a command named node, like a tool of the test image: refused");
    expect(npmCalls(r).map((n) => n.npm[1])).toEqual(["ci", "install"]);
  });

  it("Q2, Q3: node_modules with a symlink to /run/secrets/claude or out of the tree, a FIFO, a hard link, a setuid file, or over the size cap -> FAIL, the install folder removed", async () => {
    const cases: [Record<string, unknown>, string, Record<string, string>?][] = [
      [{ symlinks: { link: "/run/secrets/claude" } }, "is a symlink to an absolute path"],
      [{ symlinks: { link: "../../../../" } }, "is a symlink leading outside node_modules"],
      [{ fifo: ["f"] }, "is not a regular file (a FIFO, socket or device)"],
      [{ files: { "a.js": "a" }, hardlink: { "b.js": "a.js" } }, "is a hard-linked file"],
      [{ files: { "a.js": "a" }, setuid: ["a.js"] }, "has a setuid or setgid bit"],
      [{ bigMB: 2 }, "node_modules is larger than 1 MB", { RUNNER_MODULES_MAX_MB: "1" }],
    ];
    await Promise.all(cases.map(async ([x, want, env]) => {
      const rx = app({ registry: { ...REGISTRY_DEFAULT, leftpad: { "1.0.0": pub(400, x) } } });
      const r = await runTask(rx, env ?? {});
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain(want);
      expect(lastLine(r)).toMatch(/^run-task: install: /);
      expect(readdirSync(scratchDirs(rx)[0]).filter((d) => d.startsWith("install-") || d.startsWith("walker-"))).toEqual([]);
      expect(volsLeft(rx)).toEqual([]); // Q6: the volume too
      expect(creates(r).filter((c) => !c.includes(INSTALL_IMAGE))).toEqual([]); // no build
    }));
  });

  it("Q6: the volume can't be made, the walk gives no answer, or Docker reports a host folder or another volume at node_modules -> FAIL, no build, no volume left; a stopped run's volume is removed at the next preflight, a live run's kept", async () => {
    const cases: [string, string][] = [
      ["volume-fail", "run-task: install: docker could not create the node_modules volume"],
      ["volume-exists", "run-task: install: a Docker volume named gate-run-"],
      ["walk-garbage", "run-task: install: the check of node_modules didn't finish (exit 0)"],
      ["walk-exit", "run-task: install: the check of node_modules didn't finish (exit 1)"],
      ["volume-as-bind", "the container's mount /work/node_modules differs from the one asked for: the container was removed before it started"],
      ["volume-other", "the container's mount /work/node_modules differs from the one asked for: the container was removed before it started"],
      ["volume-rw", "the container's mount /work/node_modules differs from the one asked for: the container was removed before it started"],
      ["volume-type", "the container's mount /work/node_modules differs from the one asked for: the container was removed before it started"],
    ];
    await Promise.all(cases.map(async ([mode, want]) => {
      const rx = app();
      const r = await runTask(rx, { GATE_TEST_DOCKER: mode });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain(want);
      // S1: a volume that was there before is not this run's: left alone (in the fake, the one the create "found")
      expect(volsLeft(rx)).toEqual(mode === "volume-exists" ? [expect.stringMatching(/^gate-run-[0-9a-z]+-nm1$/)] : []);
      expect(pushed(rx)).toBe(false);
      if (mode.startsWith("volume-") && mode !== "volume-as-bind" && mode !== "volume-other" && mode !== "volume-rw" && mode !== "volume-type") {
        expect(readdirSync(scratchDirs(rx)[0]).filter((d) => d.startsWith("install-") || d.startsWith("walker-"))).toEqual([]);
      }
    }));
    const rx = app();
    const vd = join(rx.dockerDir, "vol");
    mkdirSync(join(vd, "gate-run-old111111-nm1"), { recursive: true });
    writeFileSync(join(vd, "gate-run-old111111-nm1.pid"), "999999"); // no such process
    mkdirSync(join(vd, "gate-run-live22222-nm1"), { recursive: true });
    writeFileSync(join(vd, "gate-run-live22222-nm1.pid"), String(process.pid)); // alive
    mkdirSync(join(vd, "someone-elses-volume"), { recursive: true });
    writeFileSync(join(vd, "someone-elses-volume.pid"), "999999"); // dead PID, but not a runner name: kept
    const r = await runTask(rx);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("run-task: preflight: removed volume gate-run-old111111-nm1 left by a stopped run (pid 999999)");
    expect(volsLeft(rx)).toEqual(["gate-run-live22222-nm1", "someone-elses-volume"]);
  });

  it("Q1, X2: Docker reports an extra mount or the token file on an install or test container, or a network on the test container -> removed before it starts, FAIL", async () => {
    for (const [mode, want] of [["tool-extra-mount", "the container's mounts differ"], ["tool-token", "the container's mounts differ"], ["tool-net", "the container has a network (it must have none)"]]) {
      const rx = app();
      const r = await runTask(rx, { GATE_TEST_DOCKER: mode });
      expect(r.code, r.out).toBe(1);
      expect(lastLine(r)).toContain(want);
      expect(lastLine(r)).toContain("the container was removed before it started");
      expect(pushed(rx)).toBe(false);
    }
  });

  it("section 9: npm failing (a registry 500, npm missing) -> one line at install, no build, no commit", async () => {
    const rx = app();
    const r = await runTask(rx, {}, { npm: { exit: 1, stderr: "npm ERR! 500 Internal Server Error - GET https://registry.npmjs.org/leftpad\n" } });
    expect(r.code, r.out).toBe(1);
    expect(lastLine(r)).toBe("run-task: install: npm ci failed (exit 1); nothing was installed");
    expect(r.out).toContain("   | npm ERR! 500 Internal Server Error");
    expect(creates(r).filter((c) => !c.includes(INSTALL_IMAGE))).toEqual([]);
    expect(volsLeft(rx)).toEqual([]);
  });

  it("AC5: preflight FAILs when the registry network is not internal, its proxy is down, the install image or the record of it is missing, or a proxy filter changed since setup", async () => {
    const cases: [Record<string, string>, RxOpts, string, number][] = [
      [{ GATE_TEST_DOCKER: "npm-network-open" }, {}, "the Docker network gate-runner-npm-net is missing or not internal", 1],
      [{ GATE_TEST_DOCKER: "npm-proxy-down" }, {}, "the registry proxy container gate-runner-npm-egress is not running", 1],
      [{}, { record: { image: RECORD().image, network: "gate-runner-net", proxy: "gate-runner-egress" } }, "engine.json has no install image (the runner's install and test steps are newer than your setup): run bash scripts/run-task.sh setup", 1],
      [{}, { record: { ...RECORD(), installImage: "gate-runner-install:local" } }, "engine.json: the install image is not an image id", 2],
      [{}, { record: { ...RECORD(), filters: { ...RECORD().filters, npm: "0".repeat(64) } } }, "the registry proxy's filter (scripts/lib/engine/npm-egress/filter) differs from the one setup built", 1],
      // Q6: a setup from before the volume (its install image has no node_modules mount point), or an older Dockerfile
      [{}, { record: { ...RECORD(), filters: { egress: RECORD().filters.egress, npm: RECORD().filters.npm } } }, "the install image is older than the runner (node_modules now lives in a Docker volume): run bash scripts/run-task.sh setup", 1],
      [{}, { record: { ...RECORD(), filters: { ...RECORD().filters, install: "0".repeat(64) } } }, "the install image's Dockerfile (scripts/lib/engine/install/Dockerfile) differs from the one setup built", 1],
    ];
    await Promise.all(cases.map(async ([env, o, want, code]) => {
      const r = await runTask(app(o), env);
      expect(r.code, r.out).toBe(code);
      expect(lastLine(r)).toContain(`run-task: preflight: ${want}`);
      expect(creates(r)).toEqual([]);
    }));
  });
});

describe("deps.mjs and the runner's 6d parts: pure", () => {
  it("N2: rangeOk takes plain ranges only; packageProblem refuses every non-registry form and the refused fields", () => {
    for (const ok of ["1.2.3", "^1.2.3", "~1.2.3", ">=1.2.3 <2.0.0", "1.x", "*", "1.2.3 - 2.0.0", "^1.0.0 || ^2.0.0", "1.0.0-beta.1"]) expect(rangeOk(ok), ok).toBe(true);
    for (const bad of ["github:a/b", "a/b", "git+ssh://x", "https://x/y.tgz", "file:x", "link:x", "workspace:*", "npm:evil@1", "latest", "next", "", "^1.2.3; rm", "v1.2.3", " "]) expect(rangeOk(bad), bad).toBe(false);
    const p = (j: unknown) => packageProblem(Buffer.from(JSON.stringify(j)));
    expect(p({ dependencies: { a: "^1.0.0" }, devDependencies: { "@s/b": "1.0.0" } }).err).toBeUndefined();
    for (const f of ["workspaces", "bundleDependencies", "bundledDependencies", "publishConfig"]) expect(p({ [f]: [] }).err).toContain(`package.json has ${f}: refused`);
    expect(p({ dependencies: { "Bad Name": "1.0.0" } }).err).toContain("not a valid package name");
    expect(p({ dependencies: { "\u001b[31m": "1.0.0" } }).err).toContain("holds ??31m: not a valid package name");
    expect(p({ overrides: { a: "github:x/y" } }).err).toContain("overrides sets a to github?x/y");
    expect(p({ overrides: { a: "$a" } }).err).toContain("not a registry version range");
    expect(p({ overrides: { "a@^1": { b: "1.0.0" } } }).err).toBeUndefined();
    expect(packageProblem(Buffer.from("not json")).err).toContain("not a JSON object");
  });

  it("N2: lockProblem: v3 only, node_modules keys without .., resolved exactly the registry tarball of that name and version, sha512, no link, no bundled, no alias", () => {
    const pkg = { name: "x", version: "1.0.0", dependencies: { a: "^1.0.0" } };
    const ok = (x: Record<string, unknown> = {}, key = "a") => Buffer.from(lockFor(pkg, [[key, "1.0.0", x]]));
    expect(lockProblem(ok()).err).toBeUndefined();
    expect(lockProblem(ok({}, "@s/b")).err).toBeUndefined();
    expect(lockProblem(Buffer.from(JSON.stringify({ lockfileVersion: 2, packages: {} }))).err).toContain("not lockfileVersion 3");
    expect(lockProblem(ok({ resolved: tarballUrl("b", "1.0.0") })).err).toContain("a: not a registry package");
    expect(lockProblem(ok({ name: "b" })).err).toContain("an alias");
    expect(lockProblem(ok({ inBundle: true })).err).toContain("a link or a bundled package");
    expect(lockProblem(ok({ version: "latest" })).err).toContain("no plain version");
    expect(lockProblem(ok({ bin: { "a/b": "x" } })).err).toContain("bin name");
    // L3: a package with its own shrinkwrap; nit: legacy names with capitals (JSONStream) are registry packages
    expect(lockProblem(ok({ hasShrinkwrap: true })).err).toBe("a: has its own npm-shrinkwrap.json (hasShrinkwrap in package-lock.json): refused (its packages would not be checked)");
    expect(lockProblem(ok({}, "JSONStream")).err).toBeUndefined();
    expect(lockProblem(ok({ resolved: tarballUrl("jsonstream", "1.0.0") }, "JSONStream")).err).toContain("JSONStream: not a registry package");
    for (const key of ["../a", "node_modules/../a", "node_modules/a/../../b", "x/a", "node_modules/@S/a", "node_modules/a b", "node_modules/Node_Modules"]) {
      const j = JSON.parse(lockFor(pkg, [])); j.packages[key] = { version: "1.0.0" };
      expect(lockProblem(Buffer.from(JSON.stringify(j))).err, key).toMatch(/not a node_modules\/<name> path/);
    }
  });

  it("N9, Z2: binProblem refuses tool names; newDirectProblem lets only the brief's names in (exact, case and scope)", () => {
    const e = (bin: Record<string, string>) => new Map([["node_modules/a", { name: "a", version: "1.0.0", entry: { bin } }]]);
    for (const b of ["node", "npm", "npx", "sh", "bash", "env", "NODE"]) expect(binProblem(e({ [b]: "x" }))).toContain(`installs a command named ${b}`);
    expect(binProblem(e({ vitest: "x" }))).toBe("");
    const d = (names: string[]) => new Map(names.map((n) => [n, { spec: "1.0.0", section: "dependencies" }]));
    expect(newDirectProblem(d(["a"]), d(["a", "vitest"]), ["vitest"])).toBe("");
    expect(newDirectProblem(null, d(["Vitest"]), ["vitest"])).toBe("Vitest is a legacy package name (capital letters): a new direct dependency must have a lower-case name");
    expect(newDirectProblem(d(["JSONStream"]), d(["JSONStream"]), [])).toBe(""); // an app's existing legacy dependency stays
    expect(packageProblem(Buffer.from(JSON.stringify({ dependencies: { JSONStream: "^1.3.5" } }))).err).toBeUndefined();
    expect(newDirectProblem(null, d(["@x/vitest"]), ["vitest"])).toContain("@x/vitest is not in");
    expect(newDirectProblem(d(["a"]), d(["a"]), [])).toBe("");
  });

  it("D1, D3: depChanges lists added, changed and removed packages, flagged ones first, then direct, then transitive with their parent", () => {
    const ent = (list: [string, string, Record<string, unknown>?][]) => new Map(list.map(([n, v, x]) => [`node_modules/${n}`, { name: n, version: v, entry: { version: v, license: "MIT", ...(x ?? {}) } }]));
    const base = ent([["a", "1.0.0"], ["gone", "1.0.0"]]);
    const now = ent([["a", "1.1.0"], ["b", "2.0.0", { dependencies: { c: "^1" } }], ["c", "1.0.0"], ...Array.from({ length: 500 }, (_, i) => [`t${i}`, "1.0.0", {}] as [string, string, Record<string, unknown>]),
      ["evil", "1.0.0", { hasInstallScript: true }]]);
    const d = depChanges(base, now, { dependencies: { a: "^1", gone: "1" } }, { dependencies: { a: "^1", b: "^2" }, scripts: { test: "x" } });
    expect(d.counts).toMatchObject({ added: 503, removed: 1, changed: 1, installScripts: 1 });
    expect(d.lines[0]).toBe("+ evil@1.0.0 (via ?; MIT; install script: skipped)");
    expect(d.lines.slice(1, 3)).toEqual(["+ b@2.0.0 (direct; MIT)", "~ a@1.0.0 -> 1.1.0 (direct; MIT)"]);
    expect(d.lines).toContain("+ c@1.0.0 (via b; MIT)");
    expect(d.lines).toContain("- gone@1.0.0 (direct)");
    expect(d.pkgNotes).toEqual(["package.json scripts changed: test"]);
    // 6d-1b: directNew points at the added or changed direct lines (never removed or transitive ones)
    expect(d.directNew).toEqual([{ at: 1, name: "b", version: "2.0.0" }, { at: 2, name: "a", version: "1.1.0" }]);
  });

  it("D1, L4 (6d-1b): registryFacts gives the version's publish date and the package's creation date; under 90 days is NEW PACKAGE; anything odd is unreadable", () => {
    const NOW = Date.parse("2026-12-10T12:00:00Z");
    const doc = (created: unknown, v: unknown = "2026-09-01T08:00:00.000Z") => ({ time: { created, "2.1.0": v } });
    expect(registryFacts(doc("2016-12-01T10:00:00.000Z"), "2.1.0", NOW)).toEqual({ text: "published 2026-09-01; package since 2016-12-01", young: false });
    expect(registryFacts(doc("2026-09-11T12:00:00Z"), "2.1.0", NOW)).toEqual({ text: "published 2026-09-01; package since 2026-09-11", young: false }); // 90 days: not new
    expect(registryFacts(doc("2026-09-11T12:00:01Z"), "2.1.0", NOW)).toEqual({ text: "published 2026-09-01; package since 2026-09-11; NEW PACKAGE: first published 89 day(s) ago", young: true });
    expect(registryFacts(doc("2026-12-10T11:00:00Z"), "2.1.0", NOW).text).toContain("NEW PACKAGE: first published 0 day(s) ago");
    expect(registryFacts(doc("2026-12-11T11:00:00Z"), "2.1.0", NOW).text).toContain("NEW PACKAGE: first published 0 day(s) ago"); // a clock ahead: never negative
    expect(registryFacts(doc("2016-12-01T10:00:00Z"), "2.1.0", NOW, 5000).young).toBe(true);
    for (const bad of [null, "x", {}, { time: null }, { time: "x" }, doc("not a date"), doc("2016-12-01"), doc("2016-12-01T10:00:00Z", 5), doc("2016-13-45T10:00:00Z"),
      { time: { created: "2016-12-01T10:00:00Z" } }, doc("2016-12-01T10:00:00Z\n; NEW")]) {
      expect(registryFacts(bad, "2.1.0", NOW), JSON.stringify(bad)).toEqual({ text: "registry facts: unreadable", young: false });
    }
    expect(registryFacts({ time: Object.assign(Object.create({ "2.1.0": "2026-09-01T08:00:00Z" }), { created: "2016-12-01T10:00:00Z" }) }, "2.1.0", NOW).text).toBe("registry facts: unreadable"); // own keys only
  });

  it("Z2 (c), 6d-1b: labelLine takes gate-check's label line for every printed file name, and nothing else", () => {
    for (const n of ["package.json", ".npmrc", "node_modules", ".yarn", "pnpm-lock.yaml", "bun.lockb"]) {
      expect(labelLine(`    |    |   FAIL  dependency change (${n} and maybe more) needs the customer's risky-approved label, added after the last push: x`), n).toBe(true);
    }
    expect(labelLine("    |    |   FAIL  dependency change (package.json and maybe more) needs owner's risky-approved label, added after the last push: x")).toBe(false); // the old wording
    expect(labelLine("  FAIL  dependency change: GitHub's pushes, label events or labels can't be read (approval exit 2)")).toBe(false);
    expect(labelLine("  FAIL  leak check: x")).toBe(false);
    // task 6fix: gate-check's destructive line, for each of its fixed phrases, and nothing else
    for (const w of ["a deleted file", "a file whose type changed", "a renamed .sql file", "a change git can't classify", "an emptied file", "a changed symlink or submodule", "a changed .gitattributes file", "a .sql file that git converts on checkout", "a .sql path in the repo that is not a regular file", "a .sql statement that deletes or rewrites data"]) {
      expect(labelLine(`    |    |   FAIL  destructive change (${w}) needs the customer's destructive-approved label, added after the last push: x`), w).toBe(true);
      expect(labelLine(`  FAIL  destructive change (${w}) needs the customer's risky-approved label, added after the last push: x`), w).toBe(false);
    }
    expect(labelLine("  FAIL  destructive change (db/x.sql) needs the customer's destructive-approved label, added after the last push: x")).toBe(false);
    expect(labelLine("  FAIL  destructive change: GitHub's pushes, label events or labels can't be read (approval exit 2)")).toBe(false);
    expect(labelLine("  FAIL  destructive change: a changed .sql file can't be read")).toBe(false);
  });

  it("V1: testArgv maps the allowed forms to fixed argv and nothing else", () => {
    expect(testArgv("npm test")).toEqual(["npm", "test"]);
    expect(testArgv("npm run test:unit")).toEqual(["npm", "run", "test:unit"]);
    expect(testArgv("npx vitest run")).toEqual(["npx", "--no", "vitest", "run"]);
    expect(testArgv("npx jest --ci")).toEqual(["npx", "--no", "jest", "--ci"]);
    expect(testArgv("node --test")).toEqual(["node", "--test"]);
    for (const bad of ["npm test; curl x", "npm run x && y", "$(id)", "npm run ../x", "npx evil", "npm run X", "bash -c x", "npm test `id`"]) expect(testArgv(bad), bad).toBeNull();
  });

  it("Q2, Q3: walkModules reads with lstat only: npm's relative .bin links pass; links out, absolute links, FIFOs, hard links, setuid and size are refused", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "rt-nm-")));
    try {
      const mk = (name: string) => { const d = join(root, name, "node_modules"); mkdirSync(join(d, "a"), { recursive: true }); mkdirSync(join(d, ".bin")); writeFileSync(join(d, "a", "cli.js"), "x"); symlinkSync("../a/cli.js", join(d, ".bin", "a")); return d; };
      expect(walkModules(mk("ok"))).toEqual({ files: 4, bytes: 1 });
      const abs = mk("abs"); symlinkSync("/etc/passwd", join(abs, "a", "l"));
      expect(walkModules(abs).err).toContain("node_modules/a/l is a symlink to an absolute path");
      const out = mk("out"); symlinkSync("../../..", join(out, "a", "l"));
      expect(walkModules(out).err).toContain("leading outside node_modules");
      const fifo = mk("fifo"); spawnSync("mkfifo", [join(fifo, "a", "f")]);
      expect(walkModules(fifo).err).toContain("not a regular file");
      const hl = mk("hl"); linkSync(join(hl, "a", "cli.js"), join(hl, "a", "h.js"));
      expect(walkModules(hl).err).toContain("hard-linked");
      const su = mk("su"); chmodSync(join(su, "a", "cli.js"), 0o4755);
      expect(walkModules(su).err).toContain("setuid or setgid");
      expect(walkModules(su, { win: true }).err).toBeUndefined(); // mode bits mean nothing on Windows
      expect(walkModules(mk("big"), { bytes: 0 }).err).toContain("larger than");
      expect(walkModules(mk("many"), { files: 2 }).err).toContain("more than 2 files");
      // L1: a chain of links that looks inside on paper, link by link, but leads out once the first link is followed
      const ch = mk("chain"), g = join(ch, "a", "b", "c", "d", "e", "f", "g");
      mkdirSync(g, { recursive: true });
      symlinkSync("../../../../../..", join(g, "s")); // = node_modules/a
      symlinkSync("s/../../../../../../../etc/passwd", join(g, "L"));
      expect(readFileSync(join(g, "L"), "utf8")).toBe(readFileSync("/etc/passwd", "utf8")); // the kernel's view
      expect(walkModules(ch).err).toContain("node_modules/a/b/c/d/e/f/g/L is a symlink leading outside node_modules");
      const ok2 = mk("chain-ok"); symlinkSync("../a", join(ok2, "a", "self")); symlinkSync("../a/self/cli.js", join(ok2, ".bin", "two"));
      expect(walkModules(ok2).err).toBeUndefined(); // a chain that stays inside passes
      const loop = mk("loop"); symlinkSync("y", join(loop, "a", "x")); symlinkSync("x", join(loop, "a", "y"));
      expect(walkModules(loop).err).toContain("a chain of more than 40 symlinks");
      // L2: a .bin entry by a tool's name (npm links .bin from the tarball's package.json, not the lockfile's bin)
      for (const tool of ["node", "npm", "npx", "sh", "bash", "env", "git", "NODE", "node.cmd"]) {
        const b = mk(`bin-${tool.replace(".", "-")}`); symlinkSync("../a/cli.js", join(b, ".bin", tool));
        expect(walkModules(b).err, tool).toContain(`node_modules/.bin/${tool} is a command named like a tool of the test image`);
      }
      const nested = mk("bin-nested"); mkdirSync(join(nested, "a", "node_modules", ".bin"), { recursive: true }); writeFileSync(join(nested, "a", "node_modules", ".bin", "sh"), "x");
      expect(walkModules(nested).err).toContain("node_modules/a/node_modules/.bin/sh is a command named like a tool");
      const fine = mk("bin-file"); writeFileSync(join(fine, "a", "node"), "x"); // outside .bin: an ordinary file
      expect(walkModules(fine).err).toBeUndefined();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("parseBrief: Dependencies and Test rows (strict); none or no row means no new dependency, no Test row means npm test", () => {
    const base = "# Task 3: x\n\n| Field | Value |\n|---|---|\n| Owner role | backend-dev |\nROWS\n\n**Allowed paths**\n\n```\nsrc/**\n```\n";
    const b = (rows: string) => parseBrief(base.replace("ROWS", rows), "3");
    expect(b("")).toMatchObject({ deps: [], test: "npm test" });
    expect(b("| Dependencies | vitest, @testing-library/dom |\n| Test | `npx vitest run` |")).toMatchObject({ deps: ["vitest", "@testing-library/dom"], test: "npx vitest run" });
    expect(b("| Dependencies | none |")).toMatchObject({ deps: [] });
    expect(b("| Dependencies | Vitest |").err).toContain("not a comma-separated list of npm package names");
    expect(b("| Dependencies | a |\n| Dependencies | b |").err).toContain("more than one Dependencies row");
    expect(b("| Test | npm test && x |").err).toContain("the brief's Test row is not one of");
  });

  it("Q1, X2, Q6: checkMounts has one fixed list per container: lock /install only (rw), install /install and the run's node_modules volume (rw), walk /walker and the volume (read-only), test /work and the volume (read-only), none the token file", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "rt-tm-")));
    try {
      const runDir = join(root, "run");
      for (const d of ["install-1/node_modules", "test-work", "walker-1"]) mkdirSync(join(runDir, d), { recursive: true });
      const tok = join(root, "token"); writeFileSync(tok, "x");
      const vol = "gate-run-abc123def-nm1";
      const ctx = { runDir, token: { real: tok }, wsReal: "", runId: "abc123def", volumes: new Set([vol]) };
      const inst = { src: join(runDir, "install-1"), dst: "/install", ro: false };
      const nmv = { vol, dst: "/install/node_modules", ro: false };
      expect(() => checkMounts(ctx, [inst], "lock")).not.toThrow();
      expect(() => checkMounts(ctx, [inst, nmv], "lock")).toThrow("not the fixed one");
      expect(() => checkMounts(ctx, [inst, nmv], "install")).not.toThrow();
      expect(() => checkMounts(ctx, [inst], "install")).toThrow("not the fixed one");
      expect(() => checkMounts(ctx, [{ ...inst, ro: true }, nmv], "install")).toThrow("not the fixed one");
      expect(() => checkMounts(ctx, [inst, { src: tok, dst: "/run/secrets/claude", ro: true }], "install")).toThrow("not the fixed one");
      expect(() => checkMounts(ctx, [{ src: tok, dst: "/install", ro: false }], "lock")).toThrow("must not have it");
      // Q6: node_modules is this run's own volume, never a host folder, another run's volume or one it didn't make
      expect(() => checkMounts(ctx, [inst, { src: join(runDir, "install-1", "node_modules"), dst: "/install/node_modules", ro: false }], "install")).toThrow("not this run's own node_modules volume");
      expect(() => checkMounts(ctx, [inst, { ...nmv, vol: "gate-run-other99x-nm1" }], "install")).toThrow("not this run's own node_modules volume");
      expect(() => checkMounts({ ...ctx, volumes: new Set() }, [inst, nmv], "install")).toThrow("not this run's own node_modules volume");
      expect(() => checkMounts(ctx, [{ vol, dst: "/install", ro: false }, nmv], "install")).toThrow("not this run's own node_modules volume");
      const wk = [{ src: join(runDir, "walker-1"), dst: "/walker", ro: true }, { vol, dst: "/nm", ro: true }];
      expect(() => checkMounts(ctx, wk, "walk")).not.toThrow();
      expect(() => checkMounts(ctx, [wk[0], { ...wk[1], ro: false }], "walk")).toThrow("not the fixed one");
      expect(() => checkMounts(ctx, [{ ...wk[0], src: tok }, wk[1]], "walk")).toThrow("must not have it");
      const t = [{ src: join(runDir, "test-work"), dst: "/work", ro: false }, { vol, dst: "/work/node_modules", ro: true }];
      expect(() => checkMounts(ctx, t, "test")).not.toThrow();
      expect(() => checkMounts(ctx, [t[0], { ...t[1], ro: false }], "test")).toThrow("not the fixed one");
      expect(() => checkMounts(ctx, [t[0], { src: join(runDir, "install-1", "node_modules"), dst: "/work/node_modules", ro: true }], "test")).toThrow("not this run's own node_modules volume");
      expect(() => checkMounts(ctx, [{ ...t[0], src: root }, t[1]], "test")).toThrow("not inside this run's scratch folder");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("O1: redact hides the token's base64 and hex forms once the token is known; D2: metricsProblem refuses a name where a count goes", () => {
    expect(redact(`x ${Buffer.from("sk-ant-unknown").toString("base64")}`)).toContain(Buffer.from("sk-ant-unknown").toString("base64")); // unknown tokens: only the sk-ant- pattern
    const tok = "sk-ant-oat01-PureTestToken0123456789abcdef";
    hideToken(tok);
    for (const pre of ["", "x", "xy", "xyz", "{\"t\":\""]) for (const post of ["", "!", "!!"]) for (const enc of ["base64", "base64url"] as const) {
      const e = Buffer.from(`${pre}${tok}${post}`).toString(enc);
      const shown = redact(`out ${e} end`);
      expect(shown, `${JSON.stringify(pre)} ${enc}`).toContain("<hidden>");
      // what stays: the encoded prefix, at most one mixed group on each side and the padding
      expect(shown.replace("<hidden>", "").length, `${JSON.stringify(pre)} ${enc}`).toBeLessThanOrEqual("out  end".length + Math.ceil(pre.length / 3) * 4 + 12);
    }
    expect(redact(`h ${Buffer.from(`x${tok}`).toString("hex")}`)).toContain("<hidden>");
    const m = { schema: 3, task: "3", started: "2026-12-10T00:00:00Z", ended: "2026-12-10T00:00:01Z", result: "fail", failed_step: "test", steps: [], fix_loops: 0, cost_usd: 0, pr: null, head: null,
      merge_gate: null, engine: null, image: null, tests: "fail", test_exit: 1, deps_added: 1, deps_removed: 0, deps_changed: 0, install_script_pkgs: 0, lockfile_sha256: "a".repeat(64) };
    expect(metricsProblem(m)).toBe("");
    expect(metricsProblem({ ...m, deps_added: "vitest" })).toBe("deps_added");
    expect(metricsProblem({ ...m, tests: "Tests: 1 passed" })).toBe("tests");
    expect(metricsProblem({ ...m, lockfile_sha256: "vitest" })).toBe("lockfile_sha256");
    expect(metricsProblem({ ...m, test_exit: 999 })).toBe("test_exit");
  });
});
