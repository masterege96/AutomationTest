// Task 6b: `scripts/onboard-customer.sh <owner>/<repo> [--dry-run]` (AC2, AC5) and threat model rows P1-P7, T7, U2 and
// U3 (lists read to the last page) of specs/6b/threat-model.md. Each `it` starts with its row. The person's `gh` is a
// fake that sends every call to the fake GitHub on 127.0.0.1 (gate-app-fixture.ts); the App's own calls go there too.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ID, freshState, goodProtection, onlyTools, REPO, REPO_ID, repo, run, setup, tokenPosts, writes, type Fx, type Run, type State,
} from "./gate-app-fixture";

const TIMEOUT = 120_000;
const onboard = (fx: Fx, a: string[] = [REPO], extra: Record<string, string | undefined> = {}) => run(fx, "onboard-customer.sh", a, extra);
const fresh = (s: State = freshState()) => setup(s, { repos: {} });
// changes to the repo or its settings (token mint and revoke are not settings)
const settingWrites = (r: Run) => writes(r).filter((c) => !/access_tokens$/.test(c.url ?? "") && c.url !== "/installation/token");
const wf = (s: State, files: Record<string, string>) => { s.repos[REPO].workflows = files; return s; };
const lastPut = (r: Run) => (r.state.repos[REPO] as unknown as { lastPut?: Record<string, unknown> }).lastPut;
const protWith = (checks: unknown[], over: Record<string, unknown> = {}) => ({ ...goodProtection(), required_status_checks: { strict: true, contexts: [], checks }, ...over });

describe.concurrent("onboard-customer.sh", { timeout: TIMEOUT }, () => {
  it("AC2: a fresh repo gets Actions read-only, both labels, protection pinned to the App, a tag ruleset, and its id recorded", async () => {
    const fx = fresh();
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("onboard-customer: DONE (owner/erp)");
    const R = r.state.repos[REPO];
    expect(R.actions).toEqual({ default_workflow_permissions: "read", can_approve_pull_request_reviews: false });
    expect(R.labels.map((l) => l.name).sort()).toEqual(["destructive-approved", "risky-approved"]);
    expect(lastPut(r)).toEqual({
      required_status_checks: { strict: true, checks: [{ context: "merge-gate", app_id: APP_ID }] },
      enforce_admins: true,
      required_pull_request_reviews: { required_approving_review_count: 0, dismiss_stale_reviews: false, require_code_owner_reviews: false, require_last_push_approval: false },
      restrictions: null, required_linear_history: false, allow_force_pushes: false, allow_deletions: false, required_conversation_resolution: false,
      lock_branch: false, block_creations: false, allow_fork_syncing: false,
    });
    expect(R.rulesets.map((x) => [x.name, x.target, x.enforcement])).toEqual([["protect-tags", "tag", "active"]]);
    expect(JSON.parse(readFileSync(join(fx.keyDir, "repos.json"), "utf8"))).toEqual({ repos: { [REPO]: { id: REPO_ID } } });
  });

  it("AC2: GitHub's longer list token (with '_' and '-') is accepted and still revoked after use", async () => {
    const s = freshState({ tokenPatch: { list: { token: ["ghs", "Zz9".repeat(50) + "_a-b" + "C".repeat(40)].join("_") } } });
    const r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("onboard-customer: DONE (owner/erp)");
    expect(Object.values(r.state.tokens).every((t) => t.revoked)).toBe(true);
  });

  it("AC2: gh missing -> exit 1, nothing asked or changed", async () => {
    const fx = fresh();
    const r = await onboard(fx, [REPO], { PATH: onlyTools(fx, ["bash", "node", "dirname"]) });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("gh is not installed");
    expect(r.calls).toEqual([]);
  });

  it("P1: a workspace, the framework (by content or by name), a fork, an archived repo, another owner, an organization, a rename -> FAIL, zero writes", async () => {
    const cases: [string, State, string][] = [];
    const add = (want: string, f: (s: State) => void, arg = REPO) => { const s = freshState(); f(s); cases.push([arg, s, want]); };
    add("is a workspace repo", (s) => { s.repos[REPO].root = [{ name: "WORKSPACE", type: "file" }]; });
    add("looks like the framework", (s) => { s.repos[REPO].root = [{ name: "ORCHESTRATOR.md", type: "file" }, { name: "roles", type: "dir" }]; });
    add("owner/fw is the framework repo", (s) => { s.repos["owner/fw"] = repo("owner/fw", { id: 31 }); s.installation!.repos.push("owner/fw"); }, "owner/fw");
    add("is a fork", (s) => { s.repos[REPO].fork = true; });
    add("is archived", (s) => { s.repos[REPO].archived = true; });
    add("no admin rights", (s) => { s.repos[REPO].permissions.admin = false; });
    add("belongs to other, not to you", (s) => { s.repos["other/erp"] = repo("other/erp", { id: 32 }); s.installation!.repos.push("other/erp"); }, "other/erp");
    add("owned by an organization", (s) => { s.repos[REPO].owner = { login: "owner", type: "Organization" }; });
    add("with another name ('owner/erp'): renamed or moved", (s) => { s.alias["Owner/Erp"] = REPO; }, "Owner/Erp");
    add("GitHub answered HTTP 500", (s) => { s.routes[`GET /repos/${REPO}/contents/`] = { status: 500, body: {} }; });
    add("your GitHub plan is Free", (s) => { s.repos[REPO].private = true; s.user.plan.name = "free"; });
    add("renamed or moved (GitHub answers with a redirect)", (s) => { s.routes[`GET /repos/${REPO}`] = { status: 301, body: { message: "Moved Permanently" }, who: "person" }; });
    for (const [arg, s, want] of cases) {
      const r = await onboard(fresh(s), [arg]);
      expect(r.code, `${arg}: ${r.out}`).toBe(1);
      expect(r.out).toContain(want);
      expect(writes(r), r.out).toEqual([]);
    }
    for (const arg of ["../x", "-x", "a/b/c", "owner/erp --x"]) {
      const r = await onboard(fresh(), arg.split(" "));
      expect(r.code, arg).toBe(2);
      expect(r.calls).toEqual([]);
    }
  });

  it("P2: an install on all repositories, of another App or on another account, or a repo not in it -> FAIL, no setting changed", async () => {
    const cases: [string, (s: State) => void][] = [
      ["installed on ALL repositories", (s) => { s.installation!.selection = "all"; }],
      ["has an installation of another App", (s) => { s.installation!.app_id = 15368; }],
      ["is not on owner's account", (s) => { s.installation!.account = "someone"; }],
      ["the App is not installed on owner/erp", (s) => { s.installation!.repos = ["owner/other"]; s.repos["owner/other"] = repo("owner/other", { id: 5 }); }],
    ];
    for (const [want, f] of cases) {
      const s = freshState(); f(s);
      const r = await onboard(fresh(s));
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain(want);
      expect(settingWrites(r)).toEqual([]);
    }
  });

  // ~100 fake gh calls (one node process each): slow on a loaded runner, so this test has its own, longer limits
  it("P2: the installation also reaching a workspace (on page 2 of 101 repos) -> FAIL, no setting changed, list token revoked", { timeout: 300_000 }, async () => {
    const s = freshState();
    for (let i = 0; i < 100; i++) s.installation!.repos.push(`owner/app${i}`);
    s.repos["owner/app99"] = repo("owner/app99", { id: 99, root: [{ name: "WORKSPACE", type: "file" }] });
    const r = await run(fresh(s), "onboard-customer.sh", [REPO], {}, undefined, 280_000);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("also reaches owner/app99 is a workspace repo");
    expect(r.calls.some((c) => c.url === "/installation/repositories?per_page=100&page=2")).toBe(true);
    expect(settingWrites(r)).toEqual([]);
    expect(tokenPosts(r).map((c) => c.body)).toEqual([{ permissions: { metadata: "read" } }]);
    expect(Object.values(r.state.tokens).map((t) => t.revoked), r.out).toEqual([true]);
  });

  it("P3: Actions settings already right -> no PUT; wrong -> exactly one PUT with read and false", async () => {
    const s = freshState(); s.repos[REPO].actions = { default_workflow_permissions: "read", can_approve_pull_request_reviews: false };
    let r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    expect(settingWrites(r).filter((c) => /actions/.test(c.url ?? ""))).toEqual([]);
    r = await onboard(fresh());
    expect(settingWrites(r).filter((c) => /actions/.test(c.url ?? "")).map((c) => [c.method, c.body]))
      .toEqual([["PUT", { default_workflow_permissions: "read", can_approve_pull_request_reviews: false }]]);
  });

  it("P4: merge-gate pinned to another App, to -1, to null or missing, admins not enforced, or a bypass allowance -> replaced; other checks kept", async () => {
    const byp = { ...goodProtection(), required_pull_request_reviews: { required_approving_review_count: 1, bypass_pull_request_allowances: { users: [], teams: [], apps: [{ slug: "x" }] } } };
    const cases = [
      protWith([{ context: "ci", app_id: 15368 }, { context: "merge-gate", app_id: 15368 }]),
      protWith([{ context: "merge-gate", app_id: -1 }]), protWith([{ context: "merge-gate", app_id: null }]), protWith([{ context: "ci", app_id: 15368 }]),
      { ...goodProtection(), enforce_admins: { enabled: false } }, byp,
    ];
    for (const p of cases) {
      const s = freshState(); s.repos[REPO].protection = p;
      const r = await onboard(fresh(s));
      expect(r.code, r.out).toBe(0);
      const put = lastPut(r) as { required_status_checks: { checks: { context: string; app_id?: number }[] }; enforce_admins: boolean; required_pull_request_reviews: Record<string, unknown> };
      expect(put.required_status_checks.checks.filter((c) => c.context === "merge-gate")).toEqual([{ context: "merge-gate", app_id: APP_ID }]);
      expect(put.enforce_admins).toBe(true);
      expect(put.required_pull_request_reviews).not.toHaveProperty("bypass_pull_request_allowances");
      if (p === cases[0] || p === cases[3]) expect(put.required_status_checks.checks).toContainEqual({ context: "ci", app_id: 15368 });
    }
  });

  it("P4: already correct -> no PUT; a read-back that differs from what was written -> FAIL", async () => {
    const s = freshState(); s.repos[REPO].protection = goodProtection();
    let r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    expect(settingWrites(r).filter((c) => /protection/.test(c.url ?? ""))).toEqual([]);
    const s2 = freshState(); s2.readBack = goodProtection(15368);
    r = await onboard(fresh(s2));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("the protection GitHub shows after the change is not right");
  });

  it("P4: a ruleset letting an Integration bypass the default branch's PR rule -> FAIL before any change; elsewhere -> WARN", async () => {
    const rs = (inc: string[]) => ({ id: 61, name: "main-rules", target: "branch", enforcement: "active", bypass_actors: [{ actor_id: 1, actor_type: "Integration", bypass_mode: "always" }],
      conditions: { ref_name: { include: inc, exclude: [] } }, rules: [{ type: "pull_request" }] });
    const s = freshState(); s.repos[REPO].rulesets = [rs(["~DEFAULT_BRANCH"])];
    let r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("bypass the pull request rule on the default branch");
    expect(settingWrites(r)).toEqual([]);
    const s2 = freshState(); s2.repos[REPO].rulesets = [rs(["refs/heads/dev"])];
    r = await onboard(fresh(s2));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("WARN: ruleset 'main-rules' has an app or role in its bypass list");
  });

  it("P5: the protection PUT has strict: true; strict: false is corrected", async () => {
    const s = freshState(); s.repos[REPO].protection = { ...goodProtection(), required_status_checks: { strict: false, contexts: [], checks: [{ context: "merge-gate", app_id: APP_ID }] } };
    const r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    expect((lastPut(r) as { required_status_checks: { strict: boolean } }).required_status_checks.strict).toBe(true);
    expect(r.out).toContain("branch not required to be up to date (strict)");
  });

  it("P6: labels present -> no POST; absent -> one POST each, describing who may add it", async () => {
    const s = freshState(); s.repos[REPO].labels = [{ name: "destructive-approved", description: "other text" }, { name: "risky-approved", description: "x" }];
    let r = await onboard(fresh(s));
    expect(settingWrites(r).filter((c) => /labels/.test(c.url ?? ""))).toEqual([]);
    expect(r.state.repos[REPO].labels[0].description).toBe("other text");
    r = await onboard(fresh());
    const posts = settingWrites(r).filter((c) => /labels/.test(c.url ?? ""));
    expect(posts.map((c) => (c.body as { name: string }).name)).toEqual(["destructive-approved", "risky-approved"]);
    for (const p of posts) expect((p.body as { description: string }).description).toBe("Only owner adds this; counts only from owner's own label event");
  });

  it("P7: --dry-run sends only GETs and mints no token; a second normal run changes nothing", async () => {
    const fx = fresh();
    const d = await onboard(fx, [REPO, "--dry-run"]);
    expect(d.code, d.out).toBe(0);
    expect(writes(d)).toEqual([]);
    expect(tokenPosts(d)).toEqual([]);
    expect(d.out).toContain("would: check every repo of the installation");
    expect(d.out).toContain("DRY RUN done, nothing changed");
    const before = readFileSync(fx.stateFile, "utf8");
    expect(JSON.parse(before).repos[REPO].labels).toEqual([]);
    expect((await onboard(fx)).code).toBe(0);
    const again = await onboard(fx);
    expect(again.code, again.out).toBe(0);
    expect(settingWrites(again)).toEqual([]);
    expect(again.out).not.toContain("done:");
  });

  it("T7: default-branch workflows on repository_dispatch or tag pushes get a WARN naming the file; plain CI doesn't", async () => {
    const s = wf(freshState(), {
      "dispatch.yml": "on: repository_dispatch\njobs: {}\n",
      "tags.yml": "on:\n  push:\n    tags: [v*]\njobs: {}\n",
      "rel.yaml": "on:\n  release:\n    types: [published]\n",
      "ci.yml": "on: [pull_request]\npermissions:\n  contents: read\njobs: {}\n",
    });
    const r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    for (const f of ["dispatch.yml", "tags.yml", "rel.yaml"]) expect(r.out).toContain(`WARN: .github/workflows/${f} runs on a tag, release`);
    expect(r.out).not.toContain(".github/workflows/ci.yml");
  });

  it("T7: no tag ruleset -> WARN and one is added; an active one -> ok, no POST", async () => {
    let r = await onboard(fresh());
    expect(r.out).toContain("WARN: no active tag ruleset");
    expect(r.out).toContain("done: ruleset protect-tags");
    const s = freshState(); s.repos[REPO].rulesets = [{ id: 70, name: "tags", target: "tag", enforcement: "active", bypass_actors: [], conditions: {}, rules: [] }];
    r = await onboard(fresh(s));
    expect(r.out).toContain("ok: a tag ruleset is active");
    expect(settingWrites(r).filter((c) => /rulesets/.test(c.url ?? ""))).toEqual([]);
  });

  it("T7: a plan without rulesets -> WARN, onboarding still finishes", async () => {
    const s = freshState(); s.routes[`POST /repos/${REPO}/rulesets`] = { status: 403, body: { message: "Upgrade to GitHub Pro" } };
    const r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("could not add a tag ruleset (HTTP 403); tags stay unprotected");
  });

  it("AC2: a private repo when gh shows no plan -> onboarding goes on; a Free plan's 403 on the protection PUT stops with the Pro hint", async () => {
    const s = freshState(); s.repos[REPO].private = true; delete (s.user as { plan?: unknown }).plan;
    let r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    s.routes[`PUT /repos/${REPO}/branches/main/protection`] = { status: 403, body: { message: "Upgrade to GitHub Pro" } };
    r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("a private repo needs GitHub Pro");
  });

  it("U2: the recorded id differs from GitHub's (re-created or renamed) -> FAIL, zero writes", async () => {
    const fx = setup(freshState(), { repos: { [REPO]: 1234 } });
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("id 1234 was recorded");
    expect(writes(r)).toEqual([]);
  });

  it("U3: a list page withheld (HTTP 500 on page 2) -> FAIL, no setting changed", async () => {
    const s = freshState();
    for (let i = 0; i < 100; i++) s.installation!.repos.push(`owner/app${i}`);
    s.routes["GET /installation/repositories?per_page=100&page=2"] = { status: 500, body: {} };
    const r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(1);
    expect(settingWrites(r)).toEqual([]);
  });

  it("AC2: the key file is checked like every reader (mode 644 -> FAIL before any call)", async () => {
    const fx = setup(freshState(), { repos: {}, mode: 0o644 });
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.calls).toEqual([]);
    writeFileSync(join(fx.tmp, "unused"), "");
  });
});
