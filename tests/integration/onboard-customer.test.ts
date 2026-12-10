// Task 6b, reworked by task 6fix (tasks/decisions/2026-12-10-6fix-customer-in-charge.md):
// `scripts/onboard-customer.sh <owner>/<repo> [--merge manual|auto] [--dry-run]` and threat model rows P1-P7, T7, U2
// and U3 (lists read to the last page) of specs/6b/threat-model.md. The CUSTOMER owns the repo (their account or their
// organization) and sets up its safety rules; onboarding only READS it through short-lived App tokens, prints what is
// missing as the customer's checklist and records the repo only when the required items are there. Each `it` starts
// with its row. Fixture: gate-app-fixture.ts (fake GitHub on 127.0.0.1); gh is never used.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ID, freshState, goodProtection, onlyTools, REPO, REPO_ID, repo, run, setup, tokenPosts, writes, type Fx, type Run, type State,
} from "./gate-app-fixture";

const TIMEOUT = 120_000;
const onboard = (fx: Fx, a: string[] = [REPO], extra: Record<string, string | undefined> = {}) => run(fx, "onboard-customer.sh", a, extra);
const fresh = (s: State = ready()) => setup(s, { repos: {} });
// anything sent to GitHub but the App's own token mints and revokes
const repoWrites = (r: Run) => writes(r).filter((c) => !/access_tokens$/.test(c.url ?? "") && c.url !== "/installation/token");
const recorded = (fx: Fx) => (existsSync(join(fx.keyDir, "repos.json")) ? JSON.parse(readFileSync(join(fx.keyDir, "repos.json"), "utf8")) : null);
const LABELS = [{ name: "destructive-approved", description: "" }, { name: "risky-approved", description: "" }];
// a customer repo whose owner did the checklist's required items: merge-gate pinned to the App, both labels
function ready(s: State = freshState(), name = REPO): State {
  s.repos[name].protection = goodProtection();
  s.repos[name].labels = LABELS.map((l) => ({ ...l }));
  return s;
}
const mgRuleset = (integration: number, over: Record<string, unknown> = {}) => ({
  id: 80, name: "main rules", target: "branch", enforcement: "active", bypass_actors: [], current_user_can_bypass: "never", conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
  rules: [{ type: "pull_request", parameters: {} }, { type: "non_fast_forward" }, { type: "deletion" },
    { type: "required_status_checks", parameters: { required_status_checks: [{ context: "merge-gate", integration_id: integration }], strict_required_status_checks_policy: true } }],
  ...over,
});

describe.concurrent("onboard-customer.sh", { timeout: TIMEOUT }, () => {
  it("6fix, AC2: a customer repo with the required rules -> DONE, recorded with merge manual; read-only tokens only, all revoked; nothing in the repo changes; no gh", async () => {
    const fx = fresh();
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("onboard-customer: DONE (owner/erp)");
    expect(r.out).toContain("read only: nothing in the customer's repo changes");
    expect(recorded(fx)).toEqual({ repos: { [REPO]: { id: REPO_ID, merge: "manual" } } });
    expect(repoWrites(r)).toEqual([]);
    expect(r.calls.filter((c) => c.gh)).toEqual([]);
    expect(tokenPosts(r).map((c) => c.body)).toEqual([{ permissions: { metadata: "read" } }, { repository_ids: [REPO_ID], permissions: { contents: "read", pull_requests: "read" } }]);
    expect(Object.values(r.state.tokens).map((t) => t.revoked)).toEqual([true, true]);
    // the advice the App can't verify is still on the customer's checklist, not REQUIRED
    expect(r.out).toContain("[ ] Settings > Actions > General > Workflow permissions");
    expect(r.out).toContain("[ ] Protect tags with a tag ruleset");
    expect(r.out).not.toContain("[REQUIRED]");
    expect(r.out).toContain("merging: by the customer (you merge each PR yourself)");
  });

  it("6fix: a repo of the customer's organization (owner and installation an Organization) -> DONE", async () => {
    const name = "acme-co/shop";
    const s = freshState({ repos: { [name]: repo(name, { id: 4242, owner: { login: "acme-co", type: "Organization" } }) } });
    s.installation = { id: 55, app_id: APP_ID, account: "acme-co", accountType: "Organization", selection: "selected", repos: [name] };
    const fx = fresh(ready(s, name));
    const r = await onboard(fx, [name]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("owned by the customer's organization acme-co");
    expect(recorded(fx)).toEqual({ repos: { [name]: { id: 4242, merge: "manual" } } });
  });

  it("6fix: a fresh repo with nothing set up -> exit 1, the customer's checklist names each REQUIRED item, nothing recorded, nothing changed", async () => {
    const fx = fresh(freshState());
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("== The customer's checklist for owner/erp");
    expect(r.out).toContain("[REQUIRED] Require the status check 'merge-gate' from the App merge-gate-owner-ab12 on 'main'");
    expect(r.out).toContain("[REQUIRED] Create the label 'destructive-approved'");
    expect(r.out).toContain("[REQUIRED] Create the label 'risky-approved'");
    expect(r.out).toContain("it counts only from you, never from the operator or a bot");
    expect(r.out).toContain("[REQUIRED] Block force pushes to 'main' (in the ruleset: 'Block force pushes')"); // no branch protection rule
    expect(r.out).toContain("4 required items of the customer's checklist are missing: owner/erp is not recorded");
    expect(recorded(fx)).toBeNull();
    expect(repoWrites(r)).toEqual([]);
    expect(Object.values(r.state.tokens).every((t) => t.revoked)).toBe(true);
  });

  it("6fix, P4: merge-gate pinned by a ruleset of this App -> ok (pull request, force push and deletion rules seen); of another App or no App -> REQUIRED", async () => {
    let s = ready(); s.repos[REPO].protection = null; s.repos[REPO].rulesets = [mgRuleset(APP_ID)];
    let r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("ok: main: merge-gate required from App 777 only");
    expect(r.out).toContain("ok: main: changes only through a pull request (ruleset)");
    expect(r.out).toContain("ok: main: no force push (ruleset)");
    expect(r.out).toContain("ok: main: no deletion (ruleset)");
    for (const other of [15368, 0]) {
      s = ready(); s.repos[REPO].protection = null; s.repos[REPO].rulesets = [mgRuleset(other)];
      r = await onboard(fresh(s));
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("[REQUIRED] Require the status check 'merge-gate'");
    }
    s = ready(); s.repos[REPO].protection = { ...goodProtection(), required_status_checks: { strict: true, contexts: ["merge-gate"], checks: [{ context: "merge-gate", app_id: 15368 }] } };
    r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("doesn't require the merge-gate check from this App");
  });

  it("6fix: --merge auto is the customer's choice, recorded; a later run without --merge keeps it; --merge manual changes it back", async () => {
    const fx = fresh();
    let r = await onboard(fx, [REPO, "--merge", "auto"]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("merging: automatic");
    expect(recorded(fx).repos[REPO]).toEqual({ id: REPO_ID, merge: "auto" });
    r = await onboard(fx);
    expect(r.code, r.out).toBe(0);
    expect(r.out).not.toContain("done: recorded");
    expect(recorded(fx).repos[REPO]).toEqual({ id: REPO_ID, merge: "auto" });
    r = await onboard(fx, [REPO, "--dry-run", "--merge", "manual"]);
    expect(r.out).toContain("would: record owner/erp (id 9001, merge manual)");
    expect(recorded(fx).repos[REPO].merge).toBe("auto");
    r = await onboard(fx, [REPO, "--merge", "manual"]);
    expect(recorded(fx).repos[REPO]).toEqual({ id: REPO_ID, merge: "manual" });
  });

  it("6fix: no gh on PATH is fine (only bash, node, git and dirname)", async () => {
    const fx = fresh();
    const r = await onboard(fx, [REPO], { PATH: onlyTools(fx, ["bash", "node", "dirname", "git"]) });
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("onboard-customer: DONE (owner/erp)");
  });

  it("P1: a workspace, the framework (by content or by name), a fork, an archived repo, a rename -> FAIL, nothing recorded, zero writes", async () => {
    const cases: [string, State, string][] = [];
    const add = (want: string, f: (s: State) => void, arg = REPO) => { const s = ready(); f(s); cases.push([arg, s, want]); };
    add("is a workspace repo", (s) => { s.repos[REPO].root = [{ name: "WORKSPACE", type: "file" }]; });
    add("looks like the framework", (s) => { s.repos[REPO].root = [{ name: "ORCHESTRATOR.md", type: "file" }, { name: "roles", type: "dir" }]; });
    add("owner/fw is the framework repo", (s) => { s.repos["owner/fw"] = repo("owner/fw", { id: 31 }); s.installation!.repos.push("owner/fw"); }, "owner/fw");
    add("is a fork", (s) => { s.repos[REPO].fork = true; });
    add("is archived", (s) => { s.repos[REPO].archived = true; });
    add("GitHub names this repo 'owner/erp': use its exact current name", (s) => { s.alias["Owner/Erp"] = REPO; }, "Owner/Erp");
    add("GitHub answered HTTP 500", (s) => { s.routes[`GET /repos/${REPO}/contents/`] = { status: 500, body: {} }; });
    add("renamed or moved (GitHub answers with a redirect)", (s) => { s.routes[`GET /repos/${REPO}`] = { status: 301, body: { message: "Moved Permanently" }, who: "token" }; });
    for (const [arg, s, want] of cases) {
      const fx = fresh(s);
      const r = await onboard(fx, [arg]);
      expect(r.code, `${arg}: ${r.out}`).toBe(1);
      expect(r.out).toContain(want);
      expect(repoWrites(r), r.out).toEqual([]);
      expect(recorded(fx)).toBeNull();
    }
    for (const arg of ["../x", "-x", "a/b/c", "owner/erp --x", "owner/erp --merge", "owner/erp --merge sometimes", "owner/erp --dry-run --dry-run", "owner/erp --merge auto --merge manual"]) {
      const r = await onboard(fresh(), arg.split(" "));
      expect(r.code, arg).toBe(2);
      expect(r.calls).toEqual([]);
    }
  });

  it("P2: an install on all repositories, of another App or on another account, or a repo not in it -> FAIL, nothing recorded", async () => {
    const cases: [string, (s: State) => void][] = [
      ["installed on ALL repositories", (s) => { s.installation!.selection = "all"; }],
      ["has an installation of another App", (s) => { s.installation!.app_id = 15368; }],
      ["is not on the account that owns it", (s) => { s.installation!.account = "someone"; }],
      ["the App is not installed on owner/erp", (s) => { s.installation!.repos = ["owner/other"]; s.repos["owner/other"] = repo("owner/other", { id: 5 }); }],
    ];
    for (const [want, f] of cases) {
      const s = ready(); f(s);
      const fx = fresh(s);
      const r = await onboard(fx);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain(want);
      expect(repoWrites(r)).toEqual([]);
      expect(recorded(fx)).toBeNull();
    }
  });

  it("P2: the installation also reaching a workspace (on page 2 of 101 repos) -> FAIL; list, read and scan tokens all read-only and revoked", { timeout: 300_000 }, async () => {
    const s = ready();
    for (let i = 0; i < 100; i++) s.installation!.repos.push(`owner/app${i}`);
    s.repos["owner/app99"] = repo("owner/app99", { id: 99, root: [{ name: "WORKSPACE", type: "file" }] });
    const r = await run(fresh(s), "onboard-customer.sh", [REPO], {}, undefined, 280_000);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("also reaches owner/app99 is a workspace repo");
    expect(r.calls.some((c) => c.url === "/installation/repositories?per_page=100&page=2")).toBe(true);
    expect(repoWrites(r)).toEqual([]);
    expect(tokenPosts(r).map((c) => c.body)).toEqual([{ permissions: { metadata: "read" } },
      { repository_ids: [REPO_ID], permissions: { contents: "read", pull_requests: "read" } }, { permissions: { contents: "read" } }]);
    expect(Object.values(r.state.tokens).map((t) => t.revoked), r.out).toEqual([true, true, true]);
  });

  it("6fix, P4: a default-branch ruleset this App may bypass (GitHub's current_user_can_bypass not 'never', or missing as the App can't read it) -> REQUIRED; a ruleset pin without force-push blocking -> REQUIRED", async () => {
    for (const [can, want] of [["always", "can bypass it: always"], ["pull_requests_only", "can bypass it: pull_requests_only"], [undefined, "may bypass it: the answer can't be read"]] as const) {
      const s = ready(); s.repos[REPO].rulesets = [mgRuleset(APP_ID, { current_user_can_bypass: can, bypass_actors: undefined })];
      const fx = fresh(s);
      const r = await onboard(fx);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain(`[REQUIRED] Take this App off the bypass list of the branch ruleset 'main rules' (GitHub says the App ${want}), so nothing skips merge-gate on 'main'`);
      expect(recorded(fx)).toBeNull();
    }
    // gate round 2, M2: a pattern (or any include list) can cover the default branch, so every active branch ruleset counts
    for (const include of [["refs/heads/*"], ["refs/heads/ma*"], ["refs/heads/dev"]]) {
      const s = ready();
      s.repos[REPO].rulesets = [mgRuleset(APP_ID), mgRuleset(APP_ID, { id: 83, name: "pattern", rules: [], conditions: { ref_name: { include, exclude: [] } }, current_user_can_bypass: "always", bypass_actors: undefined })];
      const fx = fresh(s);
      const r = await onboard(fx);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("[REQUIRED] Take this App off the bypass list of the branch ruleset 'pattern' (GitHub says the App can bypass it: always)");
      expect(recorded(fx)).toBeNull();
    }
    // a disabled or a tag ruleset does not count
    {
      const s = ready();
      s.repos[REPO].rulesets = [mgRuleset(APP_ID), mgRuleset(APP_ID, { id: 84, name: "off", enforcement: "disabled", current_user_can_bypass: "always" }),
        mgRuleset(APP_ID, { id: 85, name: "tags", target: "tag", rules: [], current_user_can_bypass: "always" })];
      const r = await onboard(fresh(s));
      expect(r.out).not.toContain("Take this App off the bypass list");
    }
    const s = ready(); s.repos[REPO].protection = null;
    s.repos[REPO].rulesets = [mgRuleset(APP_ID, { rules: (mgRuleset(APP_ID).rules as { type: string }[]).filter((x) => x.type !== "non_fast_forward") })];
    const r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("[REQUIRED] Block force pushes to 'main'");
  });

  it("6fix (gate round 4): a ruleset whose details can't be read stops onboarding (fail closed), nothing recorded", async () => {
    for (const body of [[], null]) {
      const s = ready(); s.repos[REPO].rulesets = [mgRuleset(APP_ID)];
      s.routes["GET /repos/owner/erp/rulesets/80"] = { status: 200, body };
      const fx = fresh(s);
      const r = await onboard(fx);
      expect(r.code, r.out).not.toBe(0);
      expect(r.out).toMatch(/STOPPED: (GET \/repos\/owner\/erp\/rulesets\/80: the answer is not a JSON object|a ruleset can't be read)/);
      expect(recorded(fx)).toBeNull();
    }
  });

  it("P4: a ruleset letting an Integration bypass the default branch's PR rule -> REQUIRED, not recorded; elsewhere -> WARN only", async () => {
    let s = ready(); s.repos[REPO].rulesets = [mgRuleset(APP_ID, { id: 81, name: "bypassed", bypass_actors: [{ actor_type: "Integration", actor_id: 1, bypass_mode: "always" }] })];
    let r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("[REQUIRED] Remove the bypass list of the ruleset 'bypassed'");
    s = ready(); s.repos[REPO].rulesets = [mgRuleset(APP_ID, { id: 82, name: "other branch", conditions: { ref_name: { include: ["refs/heads/dev"], exclude: [] } }, bypass_actors: [{ actor_type: "RepositoryRole", actor_id: 5 }] })];
    r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("WARN: ruleset 'other branch' has an app or role in its bypass list");
  });

  it("P7: --dry-run reads and records nothing; a normal run then records; a second run records nothing new", async () => {
    const fx = fresh();
    const d = await onboard(fx, [REPO, "--dry-run"]);
    expect(d.code, d.out).toBe(0);
    expect(repoWrites(d)).toEqual([]);
    expect(d.out).toContain("would: record owner/erp (id 9001, merge manual) in repos.json");
    expect(d.out).toContain("DRY RUN done, nothing recorded");
    expect(recorded(fx)).toBeNull();
    expect((await onboard(fx)).code).toBe(0);
    const again = await onboard(fx);
    expect(again.code, again.out).toBe(0);
    expect(repoWrites(again)).toEqual([]);
    expect(again.out).not.toContain("done:");
  });

  it("T7: default-branch workflows on repository_dispatch or tag pushes get a WARN naming the file; plain CI doesn't", async () => {
    const s = ready();
    s.repos[REPO].workflows = {
      "dispatch.yml": "on: repository_dispatch\njobs: {}\n",
      "tags.yml": "on:\n  push:\n    tags: [v*]\njobs: {}\n",
      "rel.yaml": "on:\n  release:\n    types: [published]\n",
      "ci.yml": "on: [pull_request]\npermissions:\n  contents: read\njobs: {}\n",
    };
    const r = await onboard(fresh(s));
    expect(r.code, r.out).toBe(0);
    for (const f of ["dispatch.yml", "tags.yml", "rel.yaml"]) expect(r.out).toContain(`WARN: .github/workflows/${f} runs on a tag, release`);
    expect(r.out).not.toContain(".github/workflows/ci.yml");
  });

  it("T7: no tag ruleset -> on the checklist (not required); an active one -> ok", async () => {
    let r = await onboard(fresh());
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("[ ] Protect tags with a tag ruleset");
    const s = ready(); s.repos[REPO].rulesets = [{ id: 70, name: "tags", target: "tag", enforcement: "active", bypass_actors: [], conditions: {}, rules: [] }];
    r = await onboard(fresh(s));
    expect(r.out).toContain("ok: a tag ruleset is active");
    expect(r.out).not.toContain("Protect tags");
  });

  it("U2: the recorded id differs from GitHub's (re-created or renamed) -> FAIL, zero writes", async () => {
    const fx = setup(ready(), { repos: { [REPO]: 1234 } });
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("id 1234 was recorded");
    expect(repoWrites(r)).toEqual([]);
  });

  it("U3: a list page withheld (HTTP 500 on page 2) -> FAIL, nothing recorded", async () => {
    const s = ready();
    for (let i = 0; i < 100; i++) s.installation!.repos.push(`owner/app${i}`);
    s.routes["GET /installation/repositories?per_page=100&page=2"] = { status: 500, body: {} };
    const fx = fresh(s);
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(1);
    expect(recorded(fx)).toBeNull();
  });

  it("AC2: the key file is checked like every reader (mode 644 -> FAIL before any call)", async () => {
    const fx = setup(ready(), { repos: {}, mode: 0o644 });
    const r = await onboard(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.calls).toEqual([]);
    writeFileSync(join(fx.tmp, "unused"), "");
  });
});
