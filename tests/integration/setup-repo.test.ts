// Tests for scripts/setup-repo.sh (one-command Phase 0 setup) with a fake `gh` and a fake browser
// (setup-repo-stubs.ts). Each run uses a temporary git repo whose origin is github.com/owner/erp; git pushes go to a
// local bare repo through url.<bare>.insteadOf. bootstrap-check.sh is replaced by a stub (it has its own tests).
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { BASH, PATH_KEY, ROOT, cleanEnv, posix, tempDir, writeFiles } from "./bootstrap-fixture";
import { API_STUB, APP_ID, freshState, GH_STUB, OPEN_STUB, PEM, PUBLIC_PEM, type StubState } from "./setup-repo-stubs";

const SCRIPT = posix(join(ROOT, "scripts", "setup-repo.sh"));
const TIMEOUT = 60_000;

interface Call { method: string; path: string; body?: unknown }
interface Run { code: number; out: string; calls: Call[]; state: StubState; manifest: string; dir: string; bare: string }

function git(cwd: string, ...args: string[]) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

function setup(state: StubState, opts: { bootstrapped?: boolean } = {}) {
  const tmp = tempDir("setup-repo-");
  const dir = join(tmp, "repo"), bin = join(tmp, "bin"), bare = join(tmp, "bare.git");
  mkdirSync(dir); mkdirSync(bin);
  git(tmp, "init", "-q", "--bare", "-b", "main", bare);
  writeFiles(dir, {
    "PROJECT_CONTEXT.md": opts.bootstrapped === false ? "# {{PROJECT_NAME}}\n" : "# erp\n",
    "package.json": "{}\n", "package-lock.json": "{}\n", "supabase/config.toml": "\n",
    ".github/workflows/gate.yml": "name: gate\n",
    // the real bootstrap asks questions; this one fills the placeholder
    "scripts/bootstrap-new-project.sh": "printf '# erp\\n' > PROJECT_CONTEXT.md\n",
    "scripts/bootstrap-check.sh": "echo 'bootstrap-check: PASS 1/1 (0 skipped)'\n",
  });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com"); git(dir, "config", "user.name", "t");
  git(dir, "config", `url.${posix(bare)}.insteadOf`, "https://github.com/owner/erp.git");
  git(dir, "remote", "add", "origin", "https://github.com/owner/erp.git");
  git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", "init"); git(dir, "push", "-q", "origin", "main");
  writeFileSync(join(bin, "gh"), GH_STUB); chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(bin, "xdg-open"), OPEN_STUB); chmodSync(join(bin, "xdg-open"), 0o755);
  const stateFile = join(tmp, "state.json");
  writeFileSync(stateFile, JSON.stringify(state));
  return { tmp, dir, bin, bare, stateFile };
}

const servers: ReturnType<typeof spawn>[] = [];
afterAll(() => { for (const s of servers) s.kill(); });

async function run(fx: ReturnType<typeof setup>, args: string[] = [], extra: Record<string, string> = {}): Promise<Run> {
  const log = join(fx.tmp, "log.jsonl"), manifest = join(fx.tmp, "manifest.txt");
  writeFileSync(log, ""); writeFileSync(manifest, "");
  const stubEnv = { STUB_STATE: fx.stateFile, STUB_LOG: log, STUB_PEM: PEM, STUB_PUBLIC_PEM: PUBLIC_PEM, STUB_MANIFEST: manifest };
  const api = spawn(process.execPath, ["-e", API_STUB], { env: { ...process.env, ...stubEnv }, stdio: ["ignore", "pipe", "inherit"] });
  servers.push(api);
  const port = await new Promise<string>((ok) => api.stdout!.once("data", (d: Buffer) => ok(d.toString().trim())));
  const env = cleanEnv(fx.tmp, `${fx.bin}:${process.env[PATH_KEY]}`, {
    ...stubEnv, OSTYPE: "linux-gnu", SETUP_GITHUB_API: `http://127.0.0.1:${port}`, ...extra,
  });
  const r = spawnSync(BASH, [SCRIPT, ...args], { cwd: fx.dir, env, encoding: "utf8", input: "", timeout: TIMEOUT - 5_000 });
  api.kill();
  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Call);
  return {
    code: r.status ?? -1, out: (r.stdout ?? "") + (r.stderr ?? ""), calls,
    state: JSON.parse(readFileSync(fx.stateFile, "utf8")) as StubState, manifest: readFileSync(manifest, "utf8"), dir: fx.dir, bare: fx.bare,
  };
}
const writes = (r: Run) => r.calls.filter((c) => c.method !== "GET" && c.method !== "OPEN" && !c.method.startsWith("API "));

describe.concurrent("setup-repo.sh", { timeout: TIMEOUT }, () => {
  it("fresh public repo: sets everything, the key goes only to the merge-gate secret, ends with bootstrap-check PASS", async () => {
    const r = await run(setup(freshState()));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("setup-repo: DONE");
    expect(r.state.labels.sort()).toEqual(["destructive-approved", "drift", "framework-change-approved"]);
    for (const e of ["merge-gate", "production"]) {
      expect(r.state.envs[e].custom).toBe(true);
      expect(r.state.envs[e].policies.map((p) => `${p.type}:${p.name}`)).toEqual(["branch:main"]);
    }
    expect(r.state.workflow).toEqual({ default_workflow_permissions: "read", can_approve_pull_request_reviews: false });
    expect(r.state.policies).toHaveLength(1);
    expect(r.state.policies[0].body).toEqual({
      name: "allow-gate", enforcement: "active",
      conditions: { workflow_path: { include: [".github/workflows/gate.yml"], exclude: [] } },
      rules: [{ type: "restrict_action_events", parameters: { allowed_events: ["pull_request_target"] } }],
    });
    // the key: exactly one secret write, with the pem from GitHub's answer, never printed
    expect(r.calls.filter((c) => c.method === "SECRET")).toEqual([{ argv: ["secret", "set", "GATE_APP_PRIVATE_KEY", "--env", "merge-gate"], method: "SECRET", path: "merge-gate/GATE_APP_PRIVATE_KEY", body: "<the pem>" }]);
    expect(r.out).not.toContain(PEM.split("\n")[1]);
    expect(r.out).toContain("App installed on owner/erp only (checked with the App's own token)");
    expect(r.calls.some((c) => c.method === "API DELETE" && c.path === "/installation/token")).toBe(true);
    expect(r.state.envs["merge-gate"].vars.GATE_APP_ID).toBe(String(APP_ID));
    // the manifest: checks write + metadata read only, no events, not public, webhook off
    const m = JSON.parse(r.manifest.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
    expect(m.default_permissions).toEqual({ checks: "write", metadata: "read" });
    expect(m.default_events).toEqual([]);
    expect(m.public).toBe(false);
    expect(m.hook_attributes.active).toBe(false);
    expect(m.redirect_url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/done$/);
    // the install page is opened with this repo preselected
    expect(r.calls.find((c) => c.method === "OPEN" && c.path.startsWith("https://github.com/apps/"))?.path)
      .toBe("https://github.com/apps/erp-merge-gate-ab12/installations/new/permissions?suggested_target_id=42&repository_ids[]=9001");
    expect(r.state.protection).toEqual({
      required_status_checks: { strict: false, checks: [
        { context: "verify", app_id: 15368 }, { context: "db-check", app_id: 15368 },
        { context: "secrets", app_id: 15368 }, { context: "merge-gate", app_id: APP_ID }] },
      enforce_admins: true,
      required_pull_request_reviews: { required_approving_review_count: 0, dismiss_stale_reviews: false, require_code_owner_reviews: false },
      restrictions: null, allow_force_pushes: false, allow_deletions: false,
    });
  });

  it("second run on a finished repo: asks about the install (the key is gone from memory), changes nothing but protection", async () => {
    const fx = setup(freshState());
    expect((await run(fx)).code).toBe(0);
    const r = await run(fx, [], { SETUP_ANSWER: "y" });
    expect(r.out).toContain("App installed on owner/erp only (you checked)");
    expect(r.code, r.out).toBe(0);
    expect(writes(r).map((c) => `${c.method} ${c.path}`)).toEqual(["PUT repos/owner/erp/branches/main/protection"]);
    expect(r.calls.some((c) => c.method === "OPEN")).toBe(false);
  });

  it("--dry-run changes nothing and opens no browser", async () => {
    const r = await run(setup(freshState()), ["--dry-run"]);
    expect(r.code, r.out).toBe(0);
    expect(writes(r)).toEqual([]);
    expect(r.calls.some((c) => c.method === "OPEN")).toBe(false);
    expect(r.out).toContain("would: create label drift");
  });

  it("an allow-gate policy that allows more is reset to gate.yml + pull_request_target only", async () => {
    const s = freshState();
    s.policies = [{ id: 7, name: "allow-gate", body: { name: "allow-gate", enforcement: "active", conditions: { workflow_path: { include: ["~ALL"], exclude: [] } }, rules: [] } }];
    const r = await run(setup(s));
    expect(r.code, r.out).toBe(0);
    expect(r.state.policies).toHaveLength(1);
    expect((r.state.policies[0].body as { conditions: unknown }).conditions).toEqual({ workflow_path: { include: [".github/workflows/gate.yml"], exclude: [] } });
    expect(r.out).toContain("done: policy allow-gate: reset");
  });

  it("prints what it did, step by step", async () => {
    const r = await run(setup(freshState()));
    for (const line of ["done: create label drift", "done: environment merge-gate: branch rule main", "done: workflow token read-only",
      "done: policy allow-gate: gate.yml may run", "ok: App erp-merge-gate-ab12 (id 777) made", "ok: App installed on owner/erp only",
      "done: main: PR required"]) expect(r.out).toContain(line);
  });

  it("GATE_APP_ID set but no key: makes a new App and updates the variable", async () => {
    const s = freshState();
    s.envs["merge-gate"] = { custom: true, policies: [{ id: 3, name: "main", type: "branch" }], vars: { GATE_APP_ID: "123" }, secrets: {} };
    const r = await run(setup(s));
    expect(r.code, r.out).toBe(0);
    expect(r.state.envs["merge-gate"].vars.GATE_APP_ID).toBe(String(APP_ID));
    expect(r.state.envs["merge-gate"].secrets.GATE_APP_PRIVATE_KEY).toBe(PEM);
  });

  it("private repo on the Free plan stops before any change", async () => {
    const s = freshState(); s.repo.private = true;
    const r = await run(setup(s));
    expect(r.code).toBe(1);
    expect(r.out).toContain("your GitHub plan is Free");
    expect(writes(r)).toEqual([]);
  });

  it("private repo on Pro: no Actions policy, forking off", async () => {
    const s = freshState(); s.repo.private = true; s.user.plan.name = "pro";
    const r = await run(setup(s));
    expect(r.code, r.out).toBe(0);
    expect(r.state.policies).toEqual([]);
    expect(r.state.repo.allow_forking).toBe(false);
  });

  it("organization-owned repo stops before any change", async () => {
    const s = freshState(); s.repo.owner = { login: "acme", type: "Organization" };
    const r = await run(setup(s));
    expect(r.code).toBe(1);
    expect(r.out).toContain("owned by an organization");
    expect(writes(r)).toEqual([]);
  });

  it("an environment with extra branch rules keeps only main", async () => {
    const s = freshState();
    s.envs["merge-gate"] = { custom: true, policies: [{ id: 1, name: "dev", type: "branch" }, { id: 2, name: "main", type: "tag" }, { id: 3, name: "main", type: "branch" }], vars: {}, secrets: {} };
    const r = await run(setup(s));
    expect(r.code, r.out).toBe(0);
    expect(r.state.envs["merge-gate"].policies).toEqual([{ id: 3, name: "main", type: "branch" }]);
  });

  it("an App made under another account stops before its key is stored", async () => {
    const s = freshState(); s.appOwner = "someone-else";
    const r = await run(setup(s));
    expect(r.code).toBe(1);
    expect(r.out).toContain("belongs to 'someone-else', not to you (owner)");
    expect(r.calls.filter((c) => c.method === "SECRET")).toEqual([]);
    expect(r.state.protection).toBeNull();
  });

  it("a failed GitHub call shows gh's own message, even from inside $(...)", async () => {
    const s = freshState(); s.repo.full_name = "owner/elsewhere"; // GET repos/owner/erp then has no route: 404
    const r = await run(setup(s));
    expect(r.code).toBe(1);
    expect(r.out).toContain("could not read owner/erp (");
    expect(r.out).toContain("HTTP 404");
  });

  it("never passes GitHub's App answer or the key through a here-string (bash may put one in a temp file)", () => {
    const src = readFileSync(join(ROOT, "scripts/setup-repo.sh"), "utf8");
    expect(src.split("\n").filter((l) => /<<<\s*"?\$\{?(CONV|APP_PEM)\b/.test(l))).toEqual([]);
  });

  it("an install that reaches more than this repo stops before branch protection", async () => {
    const s = freshState(); s.installReaches = ["owner/erp", "owner/other"];
    const r = await run(setup(s));
    expect(r.code).toBe(1);
    expect(r.out).toContain("reaches owner/erp owner/other, not only owner/erp");
    expect(r.state.protection).toBeNull();
  });

  it("an install on all repositories stops before branch protection", async () => {
    const s = freshState(); s.installReaches = "ALL";
    const r = await run(setup(s));
    expect(r.code).toBe(1);
    expect(r.out).toContain("reaches ALL repositories, not only owner/erp");
    expect(r.state.protection).toBeNull();
  });

  it("second run with no terminal and no answer: stops before branch protection", async () => {
    const fx = setup(freshState());
    expect((await run(fx)).code).toBe(0);
    const s = JSON.parse(readFileSync(fx.stateFile, "utf8")) as StubState; s.protection = null; writeFileSync(fx.stateFile, JSON.stringify(s));
    const r = await run(fx);
    expect(r.code).toBe(1);
    expect(r.out).toContain("no terminal to ask in");
    expect(r.state.protection).toBeNull();
  });

  it("second run, answer n: opens the install page, then asks again", async () => {
    const fx = setup(freshState());
    expect((await run(fx)).code).toBe(0);
    const r = await run(fx, [], { SETUP_ANSWER: "n" });
    expect(r.code).toBe(1);
    expect(r.calls.some((c) => c.method === "OPEN" && c.path.startsWith("https://github.com/apps/"))).toBe(true);
    expect(r.out).toContain("isn't limited to owner/erp");
  });

  it("not bootstrapped yet: runs the bootstrap, commits and pushes main", async () => {
    const fx = setup(freshState(), { bootstrapped: false });
    const r = await run(fx);
    expect(r.code, r.out).toBe(0);
    expect(git(fx.bare, "log", "-1", "--format=%s", "main")).toBe("Bootstrap project (scripts/setup-repo.sh)");
    expect(git(fx.bare, "show", "main:PROJECT_CONTEXT.md")).toBe("# erp");
  });

  it("not bootstrapped and uncommitted changes: stops before any change", async () => {
    const fx = setup(freshState(), { bootstrapped: false });
    writeFileSync(join(fx.dir, "stray.txt"), "x");
    const r = await run(fx);
    expect(r.code).toBe(1);
    expect(r.out).toContain("uncommitted changes");
    expect(writes(r)).toEqual([]);
  });
});
