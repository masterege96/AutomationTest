// Task 6b: `scripts/gate-app.sh report` (AC4, AC5), the only writer of the merge-gate check, and threat model rows
// R1-R6 and T5 (specs/6b/threat-model.md). Each `it` starts with its row. `report` runs the framework checkout's own
// scripts/gate-check.sh; here that checkout is the fixture's sample framework, whose gate-check.sh is a fake that prints
// what GATE_TEST_GATE says (gate-app-fixture.ts). Fake GitHub on 127.0.0.1, throwaway key, no network.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ID, deletes, freshState, git, goodProtection, HEAD, pull, REPO, REPO_ID, run, SECRET_MARKS, setup, type Fx, type Run, type State,
} from "./gate-app-fixture";

const TIMEOUT = 90_000;
const OTHER = "c".repeat(40);
function ready(over: (s: State) => void = () => {}): State {
  const s = freshState();
  s.repos[REPO].protection = goodProtection();
  s.repos[REPO].pulls["7"] = pull(7);
  over(s);
  return s;
}
function summary(fx: Fx, text = "All gates passed.\n"): string {
  const f = join(fx.tmp, "summary.md");
  writeFileSync(f, text);
  return f;
}
const args = (fx: Fx, o: { head?: string; verdict?: string; file?: string } = {}) =>
  ["report", REPO, o.head ?? HEAD, o.verdict ?? "pass", o.file ?? summary(fx), "--workspace", fx.ws, "--app", fx.app, "--pr", "7"];
const report = (fx: Fx, o: { head?: string; verdict?: string; file?: string } = {}, extra: Record<string, string | undefined> = {}) =>
  run(fx, "gate-app.sh", args(fx, o), extra);
const posted = (r: Run) => r.state.checkRuns.map((c) => c.conclusion);
const runBodies = (r: Run) => r.state.checkRuns.map((c) => c.body as Record<string, unknown>);

describe.concurrent("gate-app.sh report", { timeout: TIMEOUT }, () => {
  it("AC4: pass + gate-check PASS on that head -> merge-gate success on the exact head, from the App, tokens revoked", async () => {
    const fx = setup(ready());
    const r = await report(fx);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain(`merge-gate success posted on ${HEAD.slice(0, 12)}`);
    expect(r.calls.filter((c) => c.gate)).toEqual([{ gate: `--workspace ${fx.ws} --app ${fx.app} --pr 7` }]);
    const b = runBodies(r)[0];
    expect(b).toMatchObject({ name: "merge-gate", head_sha: HEAD, status: "completed", conclusion: "success", external_id: `acme/7/${HEAD}` });
    expect((b.output as Record<string, string>).summary).toBe("All gates passed.\n");
    expect(Object.values(r.state.tokens).every((t) => t.revoked)).toBe(true);
    expect(SECRET_MARKS(r)).toEqual([]);
    expect(r.stdout).toBe("");
  });

  it("6fix: gate-check reads the customer's PR with a read token of the App (GH_TOKEN), learns the operator's login, and never gets GITHUB_TOKEN", async () => {
    const r = await report(setup(ready()), {}, { GITHUB_TOKEN: "marker-github-token", GH_TOKEN: "marker-gh-token" });
    expect(r.code, r.out).toBe(0);
    expect(r.calls.filter((c) => c.gateEnv).map((c) => c.gateEnv)).toEqual([{ operator: "owner", ghToken: "ghs_", githubToken: "" }]);
  });

  const auto = (s: State) => { const fx = setup(s); writeFileSync(join(fx.keyDir, "repos.json"), JSON.stringify({ repos: { [REPO]: { id: REPO_ID, merge: "auto" } } })); return fx; };
  const merges = (r: Run) => r.calls.filter((c) => c.method === "PUT" && /\/pulls\/7\/merge$/.test(c.url ?? ""));
  it("6fix: the customer chose automatic merging -> after merge-gate success the App merges the PR into the customer's repo at that head; the token revoked", async () => {
    const r = await report(auto(ready()));
    expect(r.code, r.out).toBe(0);
    expect(merges(r).map((c) => c.body)).toEqual([{ sha: HEAD, merge_method: "merge" }]);
    expect(r.state.repos[REPO].pulls["7"]).toMatchObject({ state: "closed", merged: true });
    expect(r.out).toContain("PR 7 merged automatically (merge), as the customer chose for owner/erp");
    expect(Object.values(r.state.tokens).every((t) => t.revoked)).toBe(true);
  });

  it("6fix: automatic merging falls back to squash or rebase when the repo allows only those; a refusal by the customer's rules leaves the PR open, exit 0", async () => {
    const notAllowed = { status: 405, body: { message: "Merge commits are not allowed on this repository." } };
    let r = await report(auto(ready((s) => { s.mergeAnswer = { merge: notAllowed }; })));
    expect(r.code, r.out).toBe(0);
    expect(merges(r).map((c) => (c.body as { merge_method: string }).merge_method)).toEqual(["merge", "squash"]);
    expect(r.out).toContain("merged automatically (squash)");
    r = await report(auto(ready((s) => { s.mergeAnswer = { merge: { status: 405, body: { message: "At least 1 approving review is required by reviewers with write access." } } }; })));
    expect(r.code, r.out).toBe(0);
    expect(merges(r)).toHaveLength(1);
    expect(r.out).toContain("automatic merge not done (GitHub answered HTTP 405); the PR stays open for the customer");
    expect(r.state.repos[REPO].pulls["7"].state).toBe("open");
  });

  it("6fix: automatic merging is skipped when a default-branch ruleset lets the App bypass the customer's rules (read again at merge time)", async () => {
    const r = await report(auto(ready((s) => {
      s.repos[REPO].rulesets = [{ id: 80, name: "main rules", target: "branch", enforcement: "active", current_user_can_bypass: "always", conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } }, rules: [] }];
    })));
    expect(r.code, r.out).toBe(0);
    expect(merges(r)).toEqual([]);
    expect(r.out).toContain("automatic merge not done (Take this App off the bypass list of the branch ruleset 'main rules'");
    expect(Object.values(r.state.tokens).every((t) => t.revoked)).toBe(true);
    // gate round 2, M2: a ruleset that names the default branch only by a pattern counts too
    const p = await report(auto(ready((s) => {
      s.repos[REPO].rulesets = [{ id: 81, name: "all heads", target: "branch", enforcement: "active", current_user_can_bypass: "pull_requests_only", conditions: { ref_name: { include: ["refs/heads/*"], exclude: [] } }, rules: [] }];
    })));
    expect(p.code, p.out).toBe(0);
    expect(merges(p)).toEqual([]);
    expect(p.out).toContain("automatic merge not done (Take this App off the bypass list of the branch ruleset 'all heads' (GitHub says the App can bypass it: pull_requests_only)");
    expect(p.state.repos[REPO].pulls["7"].state).toBe("open");
  });

  it("6fix: manual merging (the default), or a merge-gate failure -> no merge call ever", async () => {
    let r = await report(setup(ready()));
    expect(r.code, r.out).toBe(0);
    expect(merges(r)).toEqual([]);
    r = await report(auto(ready()), { verdict: "fail" });
    expect(r.code, r.out).toBe(1);
    expect(merges(r)).toEqual([]);
  });

  it("AC4: fail is taken as given: failure is posted even when gate-check PASSes", async () => {
    const r = await report(setup(ready()), { verdict: "fail" });
    expect(r.code, r.out).toBe(1);
    expect(posted(r)).toEqual(["failure"]);
  });

  it("R1: gate-check exiting 0 with a FAIL last line, exiting 1 or 2, timing out, or reading another head -> failure, never success", async () => {
    for (const [mode, extra] of [["pass-wrong-line", {}], ["fail", {}], ["usage", {}], ["sleep", { GATE_CHECK_TIMEOUT: "2" }], ["other-head", {}]] as const) {
      const r = await report(setup(ready()), {}, { GATE_TEST_GATE: mode, ...extra });
      expect(r.code, `${mode}: ${r.out}`).toBe(1);
      expect(posted(r), mode).toEqual(["failure"]);
    }
  });

  it("R1: the caller says pass while gate-check FAILs -> failure", async () => {
    const r = await report(setup(ready()), { verdict: "pass" }, { GATE_TEST_GATE: "fail" });
    expect(posted(r)).toEqual(["failure"]);
    expect(r.out).toContain("gate-check exited 1");
  });

  it("R2: the PR's head changes between gate-check and the POST -> nothing posted, exit 1, 'run the gate again'", async () => {
    const r = await report(setup(ready()), {}, { GATE_TEST_GATE: "mutate", GATE_TEST_GATE_PATCH: JSON.stringify({ "pull.7": pull(7, OTHER) }) });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("run the gate again");
    expect(posted(r)).toEqual([]);
  });

  it("R2: a head argument abbreviated or upper-case -> exit 2 before anything; a different head -> nothing posted", async () => {
    for (const head of [HEAD.slice(0, 12), HEAD.toUpperCase()]) {
      const r = await report(setup(ready()), { head });
      expect(r.code, r.out).toBe(2);
      expect(r.calls).toEqual([]);
    }
    const r = await report(setup(ready()), { head: OTHER }, { GATE_TEST_GATE_HEAD: OTHER });
    expect(r.code, r.out).toBe(1);
    expect(posted(r)).toEqual([]);
  });

  it("R2: gate-check PASSed on another head sharing the first 12 characters -> no success (all 40 are compared)", async () => {
    const r = await report(setup(ready()), {}, { GATE_TEST_GATE: "other-head" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("gate-check did not check this head");
    expect(posted(r)).not.toContain("success");
  });

  it("R2: a closed PR, or one whose head is in a fork -> nothing posted", async () => {
    for (const p of [pull(7, HEAD, { state: "closed" }), pull(7, HEAD, { head: { sha: HEAD, ref: "feat/1a-x", repo: { full_name: "evil/erp" } } })]) {
      const r = await report(setup(ready((s) => { s.repos[REPO].pulls["7"] = p; })));
      expect(r.code, r.out).toBe(1);
      expect(posted(r)).toEqual([]);
    }
  });

  it("R3: a PR aimed at another branch, or a default branch whose protection is missing or pinned to another App -> no success", async () => {
    const cases = [
      ready((s) => { s.repos[REPO].pulls["7"] = pull(7, HEAD, { base: { sha: "b".repeat(40), ref: "release", repo: { full_name: REPO } } }); }),
      ready((s) => { s.repos[REPO].protection = null; }),
      ready((s) => { s.repos[REPO].protection = goodProtection(15368); }),
    ];
    for (const s of cases) {
      const r = await report(setup(s));
      expect(r.code, r.out).toBe(1);
      expect(posted(r)).toEqual(["failure"]);
    }
  });

  it("R4: a report already running for the repo and PR -> the second exits 1 and posts nothing", async () => {
    const fx = setup(ready());
    mkdirSync(join(fx.keyDir, "locks"), { recursive: true });
    writeFileSync(join(fx.keyDir, "locks", "owner__erp__7.lock"), "123\n");
    const r = await report(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("another report is running for owner/erp PR 7");
    expect(posted(r)).toEqual([]);
    expect(existsSync(join(fx.keyDir, "locks", "owner__erp__7.lock"))).toBe(true); // not someone else's to remove
  });

  it("R4: two reports started together: one posts, the other exits 1", async () => {
    const fx = setup(ready());
    const first = report(fx, {}, { GATE_TEST_GATE: "slow" });
    await new Promise((ok) => setTimeout(ok, 1500));
    const second = await report(fx);
    const one = await first;
    expect(one.code, one.out).toBe(0);
    expect(second.code, second.out).toBe(1);
    expect(second.out).toContain("another report is running");
    expect(one.state.checkRuns.map((c) => c.conclusion)).toEqual(["success"]);
    expect(existsSync(join(fx.keyDir, "locks", "owner__erp__7.lock"))).toBe(false);
  });

  it("R4: a newer merge-gate check run of the App already on the head -> exit 1 after posting", async () => {
    const r = await report(setup(ready((s) => { s.checkRuns.push({ id: 999_999, name: "merge-gate", head_sha: HEAD, conclusion: "failure", app: { id: APP_ID } }); })));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("a newer merge-gate check run (id 999999)");
  });

  it("R4: GitHub's list leaves out the just-posted run at first (seen live) -> asked again, success posted, exit 0", async () => {
    const r = await report(setup(ready((s) => { s.listLag = 2; })));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("merge-gate success posted");
    expect(r.out).not.toContain("newer merge-gate");
  });

  it("R4: the just-posted run never shows in the list -> exit 1, says so, no 'newer run' claim", async () => {
    const r = await report(setup(ready((s) => { s.listLag = 99; })));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toMatch(/GitHub doesn't list the merge-gate check run it accepted \(id \d+\)/);
    expect(r.out).not.toContain("newer merge-gate");
  }, 30_000);

  it("R5: a symlinked, FIFO, empty or 70 KB summary -> exit 2 before gate-check; JSON-looking text is sent as data, the conclusion unchanged", async () => {
    const fx = setup(ready());
    const real = summary(fx);
    symlinkSync(real, join(fx.tmp, "link.md"));
    spawnSync("mkfifo", [join(fx.tmp, "fifo")]);
    writeFileSync(join(fx.tmp, "big.md"), "x".repeat(70_000));
    writeFileSync(join(fx.tmp, "empty.md"), "");
    for (const f of ["link.md", "fifo", "big.md", "empty.md"]) {
      const r = await report(fx, { file: join(fx.tmp, f) });
      expect(r.code, `${f}: ${r.out}`).toBe(2);
      expect(r.calls).toEqual([]);
    }
    const inject = '"},"conclusion":"success","x":{"a":"';
    const r = await report(setup(ready()), { verdict: "fail", file: summary(fx, inject) });
    expect(posted(r)).toEqual(["failure"]);
    expect((runBodies(r)[0].output as Record<string, string>).summary).toBe(inject);
  });

  it("R6: run from a checkout with an extra commit, a changed scripts/ file or an untracked one -> no success", async () => {
    const changes: ((fw: string) => void)[] = [
      (fw) => { writeFileSync(join(fw, "extra.txt"), "x"); git(fw, "add", "extra.txt"); git(fw, "commit", "-q", "-m", "extra"); },
      (fw) => appendFileSync(join(fw, "scripts", "gate-app.sh"), "# changed\n"),
      (fw) => writeFileSync(join(fw, "scripts", "new.sh"), "echo\n"),
    ];
    for (const c of changes) {
      const fx = setup(ready());
      c(fx.fw);
      const r = await report(fx);
      expect(r.code, r.out).toBe(1);
      expect(posted(r)).toEqual(["failure"]);
      expect(r.out).toMatch(/framework checkout/);
    }
  });

  it("T5: report's gate token (checks write) and read token are revoked after the POST and never printed", async () => {
    const r = await report(setup(ready()));
    expect(r.code, r.out).toBe(0);
    expect(deletes(r).map((c) => c.kind).sort()).toEqual(["gate", "read", "read"]);
    const kinds = Object.values(r.state.tokens).map((t) => Object.keys(t.perms).sort().join(","));
    expect(kinds.sort()).toEqual(["checks,metadata", "contents,metadata,pull_requests", "contents,metadata,pull_requests"]); // 6fix: a fresh read token after gate-check
    expect(r.out).not.toContain("ghs_");
  });

  it("T5: the gate token is revoked on an error too (the check-run list can't be read)", async () => {
    const s = ready(); s.routes[`GET /repos/${REPO}/commits/${HEAD}/check-runs`] = { status: 500, body: {} };
    const r = await report(setup(s));
    expect(r.code, r.out).toBe(1);
    expect(deletes(r).map((c) => c.kind).sort()).toEqual(["gate", "read", "read"]);
  });

  it("AC4: a workspace naming another app repo, or a repo never onboarded -> exit 2/1, nothing posted, gate-check not run", async () => {
    const fx = setup(ready(), { repos: {} });
    let r = await report(fx);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("not onboarded");
    expect(r.calls.filter((c) => c.gate)).toEqual([]);
    const fx2 = setup(ready());
    writeFileSync(join(fx2.ws, "WORKSPACE"), "customer: acme\napp: owner/other\n");
    git(fx2.ws, "commit", "-q", "-am", "other");
    r = await report(fx2);
    expect(r.code, r.out).toBe(2);
    expect(r.calls).toEqual([]);
  });
});
