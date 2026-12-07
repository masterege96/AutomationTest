// Tests for scripts/bootstrap-check.sh with a stub `gh` (fixture: bootstrap-fixture.ts).
// - S19: production Environment and repository secrets (task 4d AC25-AC31) and the S19 accepted risk (AC35-AC37).
// - [merge-gate]: the merge-gate App pin and environment (task 4ca AC18-AC20).
// - [settings] and the stricter unreadable handling: the rest of a new owner's Phase 0 (task 4ia AC-A3, AC-A8).
// Moved out of verify-fixes.test.ts in task 4ia; the history-pinned comparisons with earlier scripts live in the
// pilot-only file pilot-history-bootstrap.test.ts. This file needs no pilot file and no fixed commit (AC-A5).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import {
  AC27,
  APP_ID,
  BOOT_FAIL_RE,
  BP_GH_FAIL,
  bootstrap,
  CLOSE_LINE,
  closing,
  DEC_FILE,
  DEC_NAME,
  DEC_PATH,
  detailOf,
  E403,
  E404,
  ENV_CUSTOM,
  ENV_FAIL,
  type Expect,
  ENV_PASS,
  err,
  expectBootFail,
  expectBootFailWithRisk,
  expectBootPass,
  expectBootPassWithRisk,
  expectMgCalls,
  expectReadOnly,
  FINDINGS,
  fixOf,
  type GhScenario,
  GOOD,
  MG_ENV,
  MG_FAIL,
  MG_OFFLINE,
  MG_PASS,
  MG_SKIP,
  MGE_FAIL,
  MGE_FIX,
  MGE_PASS,
  mgSection,
  mgVar,
  noRiskText,
  outLines,
  P5_FIX_RE,
  POL_FAIL,
  POL_FIX,
  POL_PASS,
  POL_RISK,
  RISK_SUFFIX,
  policies,
  PROTECTION,
  requiredChecks,
  RESULT_RE,
  resultLines,
  S19_GH_FAIL,
  SEC_FAIL,
  SEC_FIX,
  SEC_FOUND_FAIL,
  SEC_PASS,
  SEC_RISK,
  section,
  secretsPage,
  summary,
  TEST_TIMEOUT,
} from "./bootstrap-fixture";

// Task 4ia constants (AC-A3, AC-A8).
const MGV_FIX = "Settings > Environments > merge-gate > Environment variables: GATE_APP_ID = your merge-gate App's id (README, Phase 0 checklist step 5)";
const SETTINGS_OFFLINE = "  SKIP  repository settings (offline mode: CI must run the full check)";

describe.concurrent("bootstrap-check S19 (AC25-AC31)", { timeout: TEST_TIMEOUT }, () => {
  for (const pretty of [false, true]) {
    it(`AC25: environment main-only and no SUPABASE_* repo secret -> three PASS lines, exit 0 (${pretty ? "pretty" : "compact"} JSON)`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, pretty });
      const gh = section(r.stdout, "github");
      expect(gh).toEqual([
        "  PASS  main requires PR review",
        "  PASS  main requires status checks",
        ENV_PASS,
        POL_PASS,
        SEC_PASS,
      ]);
      expect(r.code, r.stdout).toBe(0);
      expect(summary(r.stdout)).toMatch(/^bootstrap-check: PASS (\d+)\/\1 \(0 skipped\)$/);
      expect(r.calls).toContain("api --method GET repos/{owner}/{repo}/environments/production");
      expect(r.calls).toContain(
        "api --method GET repos/{owner}/{repo}/environments/production/deployment-branch-policies?per_page=100",
      );
      expect(r.calls).toContain("api --method GET --paginate repos/{owner}/{repo}/actions/secrets?per_page=100");
      expectReadOnly(expect, r.calls);
    });
  }

  it("AC26: environments/production returns 404 -> FAIL environment (with fix) and FAIL policy, exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, env: err("gh: Not Found (HTTP 404)") });
    expect(outLines(r.stdout)).toContain(ENV_FAIL);
    expect(fixOf(r.stdout, ENV_FAIL)).toEqual([
      "fix: Settings > Environments: create production, deployment branches: selected branches, main only (README, Phase 0 checklist step 6)",
    ]);
    expect(outLines(r.stdout)).toContain(POL_FAIL);
    expect(fixOf(r.stdout, POL_FAIL).length).toBe(1);
    expect(outLines(r.stdout)).toContain(SEC_PASS);
    // Task 4ca: the merge-gate environment's own policy listing is not production's (it has its own section).
    expect(r.calls.some((c) => c.includes("environments/production/deployment-branch-policies"))).toBe(false);
    expectBootFail(expect, r, 2);
  });

  for (const [label, sc] of AC27) {
    it(`AC27: ${label} -> FAIL production deploys only from main, with fix, exit 1`, async ({ expect }) => {
      const r = await bootstrap(sc);
      expect(outLines(r.stdout)).toContain(ENV_PASS);
      expect(outLines(r.stdout), r.stdout).toContain(POL_FAIL);
      expect(fixOf(r.stdout, POL_FAIL).length).toBe(1);
      expect(r.stdout).not.toContain(POL_PASS);
      expectBootFail(expect, r, 1);
      expectReadOnly(expect, r.calls);
    });
  }

  it("AC28: repo secrets SUPABASE_ACCESS_TOKEN and OTHER_TOKEN -> FAIL (found: SUPABASE_ACCESS_TOKEN) with fix", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, secrets: secretsPage("SUPABASE_ACCESS_TOKEN", "OTHER_TOKEN") });
    const line = `${SEC_FAIL} (found: SUPABASE_ACCESS_TOKEN)`;
    expect(outLines(r.stdout), r.stdout).toContain(line);
    expect(fixOf(r.stdout, line)).toHaveLength(1);
    expect(fixOf(r.stdout, line)[0]).toMatch(/production/);
    expect(r.stdout).not.toContain("OTHER_TOKEN");
    expectBootFail(expect, r, 1);
  });

  it("AC28: several SUPABASE_* names, a look-alike, and the match on a second page -> all listed, sorted", async ({ expect }) => {
    const page1 = secretsPage(...Array.from({ length: 100 }, (_, i) => `OTHER_${String(i).padStart(3, "0")}`), "NOT_SUPABASE_X");
    const page2 = secretsPage("SUPABASE_PROJECT_ID", "SUPABASE_DB_PASSWORD");
    const r = await bootstrap({ ...GOOD, secrets: JSON.stringify(page1, null, 2) + "\n" + JSON.stringify(page2) + "\n" });
    expect(outLines(r.stdout), r.stdout).toContain(`${SEC_FAIL} (found: SUPABASE_DB_PASSWORD, SUPABASE_PROJECT_ID)`);
    expect(r.calls).toContain("api --method GET --paginate repos/{owner}/{repo}/actions/secrets?per_page=100");
    expectBootFail(expect, r, 1);
  });

  it("AC29: --offline -> no gh call, SKIP line right after the branch-protection SKIP, nothing S19 PASSes", async ({ expect }) => {
    const r = await bootstrap(GOOD, ["--offline"]);
    expect(section(r.stdout, "github")).toEqual([
      "  SKIP  branch protection on main (offline mode: CI must run the full check)",
      "  SKIP  production environment and repo secrets (offline mode: CI must run the full check)",
    ]);
    expect(r.calls).toEqual([]);
    expect(r.code, r.stdout).toBe(0);
    // Task 4ca: --offline also SKIPs the two [merge-gate] lines (AC18/AC19); task 4ia: and the [settings] line, so 2 + 2 + 1.
    expect(section(r.stdout, "merge-gate")).toEqual(MG_OFFLINE);
    expect(section(r.stdout, "settings")).toEqual([SETTINGS_OFFLINE]);
    expect(summary(r.stdout)).toMatch(/^bootstrap-check: PASS (\d+)\/\1 \(5 skipped\)$/);
  });

  it("AC30: gh not on PATH -> FAIL after the branch-protection FAIL, exit 1", async ({ expect }) => {
    const r = await bootstrap("no-gh");
    const gh = section(r.stdout, "github").filter((l) => RESULT_RE.test(l));
    expect(gh).toEqual([BP_GH_FAIL, S19_GH_FAIL]);
    expectBootFail(expect, r, 2);
  });

  it("AC30: gh auth status fails -> same FAIL, and no gh api call", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, authRc: 1 });
    const gh = section(r.stdout, "github").filter((l) => RESULT_RE.test(l));
    expect(gh).toEqual([BP_GH_FAIL, S19_GH_FAIL]);
    expect(r.calls.every((c) => c === "auth status")).toBe(true);
    expectBootFail(expect, r, 2);
  });

  it("AC31: 403 on environments/production -> environment and policy FAIL with (could not read: HTTP 403)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, env: err("gh: Resource not accessible by integration (HTTP 403)") });
    expect(outLines(r.stdout)).toContain(`${ENV_FAIL} (could not read: HTTP 403)`);
    expect(outLines(r.stdout)).toContain(`${POL_FAIL} (could not read: HTTP 403)`);
    expect(r.stdout).not.toContain(ENV_PASS);
    expectBootFail(expect, r, 2);
  });

  it("AC31: 403 on the branch-policy listing -> policy FAIL with (could not read: HTTP 403)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, policies: err("gh: Resource not accessible by integration (HTTP 403)") });
    expect(outLines(r.stdout)).toContain(ENV_PASS);
    expect(outLines(r.stdout)).toContain(`${POL_FAIL} (could not read: HTTP 403)`);
    expectBootFail(expect, r, 1);
  });

  it("AC31: 403 on the secrets listing -> secrets FAIL with (could not read: HTTP 403), never PASS", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, secrets: err("gh: Resource not accessible by integration (HTTP 403)") });
    expect(outLines(r.stdout)).toContain(`${SEC_FAIL} (could not read: HTTP 403)`);
    expect(r.stdout).not.toContain(SEC_PASS);
    // Task 4ia: the [settings] GATE_APP_* line reads the same listing and FAILs too.
    expect(outLines(r.stdout)).toContain(`  FAIL  no repository-level GATE_APP_* secrets (could not read: HTTP 403)`);
    expectBootFail(expect, r, 2);
  });

  it("AC31: 404 on the secrets listing is an unreadable answer, not 'no secrets'", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, secrets: err("gh: Not Found (HTTP 404)") });
    expect(outLines(r.stdout)).toContain(`${SEC_FAIL} (could not read: HTTP 404)`);
    expect(outLines(r.stdout)).toContain(`  FAIL  no repository-level GATE_APP_* secrets (could not read: HTTP 404)`); // task 4ia: [settings] too
    expectBootFail(expect, r, 2);
  });

  it("AC31: gh api error without an HTTP code -> (could not read: gh api failed)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, env: err("error connecting to api.github.com") });
    expect(outLines(r.stdout)).toContain(`${ENV_FAIL} (could not read: gh api failed)`);
    expect(outLines(r.stdout)).toContain(`${POL_FAIL} (could not read: gh api failed)`);
    expectBootFail(expect, r, 2);
  });
});


describe.concurrent("bootstrap-check S19 accepted risk (AC35-AC37)", { timeout: TEST_TIMEOUT }, () => {
  it("AC35: decision open, policy null + SUPABASE_ACCESS_TOKEN -> two RISK lines with fix lines, no S19 FAIL, exit 0", async ({ expect }) => {
    const r = await bootstrap(FINDINGS, [], DEC_FILE);
    expect(section(r.stdout, "github")).toEqual([
      "  PASS  main requires PR review",
      "  PASS  main requires status checks",
      ENV_PASS,
      POL_RISK,
      `        ${POL_FIX} (now: all branches)`,
      SEC_RISK,
      `        ${SEC_FIX}`,
    ]);
    expect(r.stdout).not.toContain("  FAIL  ");
    expect(r.stdout).not.toContain("OTHER_TOKEN");
    expectBootPassWithRisk(expect, r, 2);
    expect(summary(r.stdout)).toMatch(/^bootstrap-check: PASS (\d+)\/(\d+) \(2 accepted risks, 0 skipped\)$/);
    expectReadOnly(expect, r.calls);
  });

  // N7 (gate round 1): only "no deployment branch policy / all branches" (AC27a) is the accepted risk. AC27b-e and an
  // empty custom list FAIL even while the decision is open (contract change recorded by devops-cicd; stricter).
  for (const [label, sc] of AC27) {
    if (label.startsWith("(a)")) {
      it(`AC35/N7: decision open, AC27 ${label} -> RISK policy line with fix, '1 accepted risk', exit 0`, async ({ expect }) => {
        const r = await bootstrap(sc, [], DEC_FILE);
        expect(outLines(r.stdout), r.stdout).toContain(POL_RISK);
        expect(detailOf(r.stdout, POL_RISK).filter((l) => l.startsWith(POL_FIX))).toHaveLength(1);
        expect(r.stdout).not.toContain(POL_FAIL);
        expect(outLines(r.stdout)).toContain(SEC_PASS);
        expectBootPassWithRisk(expect, r, 1);
      });
    } else {
      it(`AC35/N7: decision open, AC27 ${label} -> still FAIL production deploys only from main, no RISK, exit 1`, async ({ expect }) => {
        const r = await bootstrap(sc, [], DEC_FILE);
        expect(outLines(r.stdout), r.stdout).toContain(POL_FAIL);
        expect(fixOf(r.stdout, POL_FAIL).filter((l) => l.startsWith(POL_FIX))).toHaveLength(1);
        expect(r.stdout).not.toContain(POL_RISK);
        expect(outLines(r.stdout)).toContain(SEC_PASS);
        expect(noRiskText(r.stdout), r.stdout).toBe(true);
        expectBootFailWithRisk(expect, r, 1, 0);
      });
    }
  }

  const NAMED = ["SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD", "SUPABASE_PROJECT_ID"];
  const NAMED_SUBSETS = [["SUPABASE_DB_PASSWORD"], ["SUPABASE_PROJECT_ID", "SUPABASE_ACCESS_TOKEN"], NAMED];
  for (const subset of NAMED_SUBSETS) {
    it(`AC35/N7: decision open, repo secrets ${subset.join(" + ")} (named in the decision) -> RISK listing them, exit 0`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, secrets: secretsPage("OTHER_TOKEN", ...subset) }, [], DEC_FILE);
      const line = `  RISK  no repository-level SUPABASE_* secrets (found: ${[...subset].sort().join(", ")})${RISK_SUFFIX}`;
      expect(outLines(r.stdout), r.stdout).toContain(line);
      expect(detailOf(r.stdout, line)).toEqual([SEC_FIX]);
      expectBootPassWithRisk(expect, r, 1);
    });
  }

  for (const extra of [["SUPABASE_SERVICE_ROLE_KEY"], ["SUPABASE_URL", "SUPABASE_ANON_KEY"]]) {
    it(`AC35/N7: decision open, the named secrets plus ${extra.join(", ")} -> FAIL listing every SUPABASE_* name, no RISK`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, secrets: secretsPage(...NAMED, "OTHER_TOKEN", ...extra) }, [], DEC_FILE);
      const line = `${SEC_FAIL} (found: ${[...NAMED, ...extra].sort().join(", ")})`;
      expect(outLines(r.stdout), r.stdout).toContain(line);
      expect(detailOf(r.stdout, line)).toEqual([SEC_FIX]);
      expect(noRiskText(r.stdout), r.stdout).toBe(true);
      expectBootFailWithRisk(expect, r, 1, 0);
    });
  }

  it("AC35/N7: decision open, only an unnamed SUPABASE_* secret -> FAIL, no RISK", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, secrets: secretsPage("SUPABASE_SERVICE_ROLE_KEY") }, [], DEC_FILE);
    expect(outLines(r.stdout), r.stdout).toContain(`${SEC_FAIL} (found: SUPABASE_SERVICE_ROLE_KEY)`);
    expectBootFailWithRisk(expect, r, 1, 0);
  });

  it("AC35/N7: decision open, policy null + an unnamed secret -> policy RISK, secrets FAIL, 'FAIL 1 of <t> (1 accepted risk, ...)'", async ({ expect }) => {
    const r = await bootstrap({ ...FINDINGS, secrets: secretsPage("SUPABASE_ACCESS_TOKEN", "SUPABASE_JWT_SECRET") }, [], DEC_FILE);
    expect(outLines(r.stdout)).toContain(POL_RISK);
    expect(outLines(r.stdout)).toContain(`${SEC_FAIL} (found: SUPABASE_ACCESS_TOKEN, SUPABASE_JWT_SECRET)`);
    expectBootFailWithRisk(expect, r, 1, 1);
  });

  it("AC35: decision open, only the secrets finding -> one RISK, '1 accepted risk', exit 0", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, secrets: FINDINGS.secrets }, [], DEC_FILE);
    expect(outLines(r.stdout)).toContain(POL_PASS);
    expect(outLines(r.stdout)).toContain(SEC_RISK);
    expect(detailOf(r.stdout, SEC_RISK)).toEqual([SEC_FIX]);
    expectBootPassWithRisk(expect, r, 1);
  });

  it("AC35: the decision file's own (backticked) mention of the close line is not an exact line", ({ expect }) => {
    const own = DEC_FILE[DEC_PATH].replace(/\r\n/g, "\n");
    expect(own).toContain(CLOSE_LINE);
    expect(own.split("\n")).not.toContain(CLOSE_LINE);
  });

  // AC36: the same gh answers, decision closed or missing -> exactly the pre-change AC27a/AC28 output.
  const AC36_SETUPS: [string, Record<string, string>][] = [
    ["closing file (LF)", { ...DEC_FILE, ...closing(`# Decision: secrets moved\n\n${CLOSE_LINE}\n`) }],
    ["closing file (CRLF)", { ...DEC_FILE, ...closing(`# Decision: secrets moved\r\n\r\n${CLOSE_LINE}\r\n- **Date:** 2026-12-01\r\n`) }],
    ["closing line is the last line without a newline", { ...DEC_FILE, ...closing(`# Decision\n${CLOSE_LINE}`) }],
    ["closing file in a subfolder of tasks/decisions", { ...DEC_FILE, "tasks/decisions/2026/close.md": `${CLOSE_LINE}\n` }],
    ["decision file missing (no tasks/decisions)", {}],
    ["decision file missing, other decisions present", { "tasks/decisions/2026-11-20-x-other.md": "# Other\n" }],
  ];
  for (const [label, files] of AC36_SETUPS) {
    it(`AC36: ${label} -> AC27a and AC28 FAIL lines with fix, no RISK text, old summary, exit 1`, async ({ expect }) => {
      const r = await bootstrap(FINDINGS, [], files);
      expect(section(r.stdout, "github")).toEqual([
        "  PASS  main requires PR review",
        "  PASS  main requires status checks",
        ENV_PASS,
        POL_FAIL,
        `        ${POL_FIX} (now: all branches)`,
        SEC_FOUND_FAIL,
        `        ${SEC_FIX}`,
      ]);
      expect(noRiskText(r.stdout), r.stdout).toBe(true);
      expectBootFailWithRisk(expect, r, 2, 0);
      expect(summary(r.stdout)).toMatch(BOOT_FAIL_RE);
    });
  }

  it("AC36: closed and missing give byte-identical output (both are the pre-change behaviour)", async ({ expect }) => {
    const [closed, missing] = await Promise.all([
      bootstrap(FINDINGS, [], { ...DEC_FILE, ...closing(`${CLOSE_LINE}\r\n`) }),
      bootstrap(FINDINGS, [], {}),
    ]);
    expect(closed.stdout).toBe(missing.stdout);
    expect(closed.code).toBe(1);
    expect(missing.code).toBe(1);
  });

  const NOT_CLOSING: [string, string][] = [
    ["indented", `  ${CLOSE_LINE}\n`],
    ["tab-indented", `\t${CLOSE_LINE}\n`],
    ["list prefix", `- ${CLOSE_LINE}\n`],
    ["bold", `**${CLOSE_LINE}**\n`],
    ["in backticks", `\`${CLOSE_LINE}\`\n`],
    ["trailing text", `${CLOSE_LINE} (done)\n`],
    ["trailing space", `${CLOSE_LINE} \n`],
    ["other case", `closes decision: ${DEC_NAME}\n`],
    ["another decision's name", "Closes decision: 2026-11-25-4d-something-else.md\n"],
    ["path instead of name", `Closes decision: ${DEC_PATH}\n`],
  ];
  for (const [label, body] of NOT_CLOSING) {
    it(`AC36: a close line that is not exact (${label}) does not close the decision -> still RISK, exit 0`, async ({ expect }) => {
      const r = await bootstrap(FINDINGS, [], { ...DEC_FILE, ...closing(`# Not a close\n\n${body}`) });
      expect(outLines(r.stdout), r.stdout).toContain(POL_RISK);
      expect(outLines(r.stdout)).toContain(SEC_RISK);
      expectBootPassWithRisk(expect, r, 2);
    });
  }

  it("AC36: an exact close line outside tasks/decisions/ does not close the decision", async ({ expect }) => {
    const r = await bootstrap(FINDINGS, [], { ...DEC_FILE, "tasks/4i/TASK_BRIEF.md": `${CLOSE_LINE}\n`, "notes.md": `${CLOSE_LINE}\n` });
    expect(outLines(r.stdout)).toContain(POL_RISK);
    expectBootPassWithRisk(expect, r, 2);
  });

  it("AC36: decision files are only read as text, never executed", async ({ expect }) => {
    const r = await bootstrap(FINDINGS, [], {
      ...DEC_FILE,
      "tasks/decisions/2026-11-26-x $(touch PWNED1).md": "$(touch PWNED2)\n`touch PWNED3`\n",
    });
    expect(outLines(r.stdout)).toContain(POL_RISK);
    for (const n of ["PWNED1", "PWNED2", "PWNED3"]) {
      expect(existsSync(join(r.repo, n))).toBe(false);
      expect(existsSync(join(r.repo, "tasks", "decisions", n))).toBe(false);
    }
  });

  it("AC37: decision open and the AC25 settings -> three PASS lines, no risk text, exit 0", async ({ expect }) => {
    const r = await bootstrap(GOOD, [], DEC_FILE);
    expect(section(r.stdout, "github")).toEqual([
      "  PASS  main requires PR review",
      "  PASS  main requires status checks",
      ENV_PASS,
      POL_PASS,
      SEC_PASS,
    ]);
    expect(noRiskText(r.stdout)).toBe(true);
    expect(summary(r.stdout)).toMatch(/^bootstrap-check: PASS (\d+)\/\1 \(0 skipped\)$/);
    expectBootPassWithRisk(expect, r, 0);
  });

  it("AC37: decision open, environment 404 -> both environment lines FAIL (not RISK); secrets finding is RISK", async ({ expect }) => {
    const r = await bootstrap({ ...FINDINGS, env: err("gh: Not Found (HTTP 404)") }, [], DEC_FILE);
    expect(outLines(r.stdout)).toContain(ENV_FAIL);
    expect(outLines(r.stdout)).toContain(POL_FAIL);
    expect(r.stdout).not.toContain(POL_RISK);
    expect(outLines(r.stdout)).toContain(SEC_RISK);
    expectBootFailWithRisk(expect, r, 2, 1);
  });

  // Task 4ia: the [settings] GATE_APP_* line reads the same secrets listing, so 1 + 1 FAIL lines.
  it("AC37: decision open, 403 on secrets + policy null -> 'FAIL 2 of <t> checks failed (1 accepted risk, 0 skipped)', exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...FINDINGS, secrets: err("gh: Resource not accessible by integration (HTTP 403)") }, [], DEC_FILE);
    expect(outLines(r.stdout)).toContain(POL_RISK);
    expect(outLines(r.stdout)).toContain(`${SEC_FAIL} (could not read: HTTP 403)`);
    expect(r.stdout).not.toMatch(/RISK {2}no repository-level/);
    expect(outLines(r.stdout)).toContain(`  FAIL  no repository-level GATE_APP_* secrets (could not read: HTTP 403)`);
    expectBootFailWithRisk(expect, r, 2, 1);
    expect(summary(r.stdout)).toMatch(/^bootstrap-check: FAIL 2 of \d+ checks failed \(1 accepted risk, 0 skipped\)\. /);
  });

  it("AC37: decision open, 404 on the secrets listing -> FAIL (could not read: HTTP 404), not RISK or PASS", async ({ expect }) => {
    const r = await bootstrap({ ...FINDINGS, secrets: err("gh: Not Found (HTTP 404)") }, [], DEC_FILE);
    expect(outLines(r.stdout)).toContain(`${SEC_FAIL} (could not read: HTTP 404)`);
    expect(outLines(r.stdout)).toContain(`  FAIL  no repository-level GATE_APP_* secrets (could not read: HTTP 404)`); // task 4ia: [settings] too
    expectBootFailWithRisk(expect, r, 2, 1);
  });

  it("AC37: decision open, 403 on the branch-policy listing -> policy FAIL (could not read: HTTP 403), not RISK", async ({ expect }) => {
    const r = await bootstrap(
      { ...FINDINGS, env: ENV_CUSTOM, policies: err("gh: Resource not accessible by integration (HTTP 403)") },
      [],
      DEC_FILE,
    );
    expect(outLines(r.stdout)).toContain(`${POL_FAIL} (could not read: HTTP 403)`);
    expect(r.stdout).not.toContain(POL_RISK);
    expect(outLines(r.stdout)).toContain(SEC_RISK);
    expectBootFailWithRisk(expect, r, 1, 1);
  });

  it("AC37: decision open, 403 on environments/production -> both lines FAIL (could not read: HTTP 403)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, env: err("gh: Resource not accessible by integration (HTTP 403)") }, [], DEC_FILE);
    expect(outLines(r.stdout)).toContain(`${ENV_FAIL} (could not read: HTTP 403)`);
    expect(outLines(r.stdout)).toContain(`${POL_FAIL} (could not read: HTTP 403)`);
    expect(noRiskText(r.stdout)).toBe(true);
    expectBootFailWithRisk(expect, r, 2, 0);
  });

  it("AC37: decision open, gh auth fails -> AC30 FAIL unchanged, no RISK", async ({ expect }) => {
    const r = await bootstrap({ ...FINDINGS, authRc: 1 }, [], DEC_FILE);
    expect(section(r.stdout, "github").filter((l) => RESULT_RE.test(l))).toEqual([BP_GH_FAIL, S19_GH_FAIL]);
    expect(noRiskText(r.stdout)).toBe(true);
    expectBootFailWithRisk(expect, r, 2, 0);
  });

  it("AC37: decision open, --offline -> AC29 SKIP unchanged, no gh call, no RISK", async ({ expect }) => {
    const r = await bootstrap(FINDINGS, ["--offline"], DEC_FILE);
    expect(section(r.stdout, "github")).toEqual([
      "  SKIP  branch protection on main (offline mode: CI must run the full check)",
      "  SKIP  production environment and repo secrets (offline mode: CI must run the full check)",
    ]);
    expect(r.calls).toEqual([]);
    expect(noRiskText(r.stdout)).toBe(true);
    expect(section(r.stdout, "merge-gate")).toEqual(MG_OFFLINE); // task 4ca: 2 more SKIP lines
    expect(section(r.stdout, "settings")).toEqual([SETTINGS_OFFLINE]); // task 4ia: 1 more
    expect(summary(r.stdout)).toMatch(/^bootstrap-check: PASS (\d+)\/\1 \(5 skipped\)$/);
  });
});


describe.concurrent("bootstrap-check [merge-gate] App pin and environment (task 4ca AC18-AC20)", { timeout: TEST_TIMEOUT }, () => {
  it("AC18/AC19: pinned to the App (123456), GATE_APP_ID equal, environment main only -> two PASS lines, exit 0", async ({ expect }) => {
    const r = await bootstrap(GOOD);
    expect(mgSection(r)).toEqual([`${MG_PASS} (app id ${APP_ID})`, MGE_PASS]);
    expectBootPass(expect, r);
    expect(r.calls).toContain("api --method GET repos/{owner}/{repo}/branches/main/protection/required_status_checks");
    expect(r.calls).toContain("api --method GET repos/{owner}/{repo}/environments/merge-gate/variables/GATE_APP_ID");
    expect(r.calls).toContain("api --method GET repos/{owner}/{repo}/environments/merge-gate");
    expect(r.calls).toContain("api --method GET repos/{owner}/{repo}/environments/merge-gate/deployment-branch-policies?per_page=100");
    expectMgCalls(expect, r.calls);
    // The section comes right after [github]; every other section keeps its place.
    const heads = outLines(r.stdout).filter((l) => /^\[.*\]$/.test(l));
    expect(heads[heads.indexOf("[github]") + 1]).toBe("[merge-gate]");
  });

  const PIN_FAILS: [string, GhScenario, string][] = [
    ["pinned to 15368 (GitHub Actions)", { ...GOOD, checks: requiredChecks(15368) }, "GitHub Actions, app id 15368"],
    ["app_id null (any source)", { ...GOOD, checks: requiredChecks(null) }, "any source"],
    ["app_id -1 (any source)", { ...GOOD, checks: requiredChecks(-1) }, "any source"],
    ["no app_id key", { ...GOOD, checks: requiredChecks(undefined) }, "any source"],
    [
      "no merge-gate entry",
      { ...GOOD, checks: { strict: true, contexts: ["verify"], checks: [{ context: "verify", app_id: 15368 }] } },
      "merge-gate is not a required check",
    ],
    ["GATE_APP_ID differs (654321)", { ...GOOD, mgVar: mgVar("654321") }, "pinned app id 123456, but GATE_APP_ID is 654321"],
    ["required_status_checks 404 (none on main)", { ...GOOD, checks: E404 }, "no required status checks on main"],
  ];
  for (const [label, sc, now] of PIN_FAILS) {
    it(`AC18/AC20: ${label} -> FAIL with the P5 fix line, exit 1`, async ({ expect }) => {
      const r = await bootstrap(sc);
      expect(mgSection(r), r.stdout).toContain(MG_FAIL);
      expect(r.stdout).not.toContain(MG_PASS);
      const fix = fixOf(r.stdout, MG_FAIL);
      expect(fix).toHaveLength(1);
      expect(fix[0]).toMatch(P5_FIX_RE);
      expect(fix[0]).toContain(`(now: ${now})`);
      expect(mgSection(r)).toContain(MGE_PASS);
      expectBootFail(expect, r, 1);
      expectMgCalls(expect, r.calls);
    });
  }

  // Task 4ia (AC-A8 (d)): GATE_APP_ID unreadable or missing FAILs (it was a PASS "(App id not compared)" before).
  for (const [label, v, why] of [
    ["403", E403, "(GATE_APP_ID (could not read: HTTP 403))"],
    ["404", E404, "(GATE_APP_ID missing)"],
  ] as const) {
    it(`AC18/AC20, 4ia AC-A8 (d): GATE_APP_ID not readable (${label}) -> FAIL naming README step 5, exit 1`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, mgVar: v });
      const line = `${MG_FAIL} (app id ${APP_ID}) ${why}`;
      expect(mgSection(r), r.stdout).toEqual([line, MGE_PASS]);
      expect(fixOf(r.stdout, line)).toEqual([`fix: ${MGV_FIX}`]);
      expect(r.stdout).not.toContain("App id not compared");
      expectBootFail(expect, r, 1);
    });
  }

  it("AC19: a GATE_APP_ID value that is not a number is never printed -> FAIL, exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, mgVar: mgVar("zz-not-an-id-zz") });
    expect(mgSection(r)).toContain(MG_FAIL);
    expect(r.stdout + r.stderr).not.toContain("zz-not-an-id-zz");
    expectBootFail(expect, r, 1);
  });

  // Task 4ia (AC-A8 (d)): an unreadable pin FAILs (it SKIPped before); [settings] can't read protection either.
  it("AC18/AC20, 4ia AC-A8 (d): 403 on branch protection -> FAIL (could not read) AND the [github] FAIL, exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, protection: E403, checks: E403 });
    expect(mgSection(r)).toEqual([`${MG_FAIL} (could not read: HTTP 403)`, MGE_PASS]);
    expect(section(r.stdout, "github")).toContain("  FAIL  branch protection on main");
    expect(resultLines(r.stdout).filter((l) => l.startsWith("  FAIL  main") && l.endsWith("(could not read: HTTP 403)"))).toHaveLength(3);
    expectBootFail(expect, r, 5);
  });

  it("AC18/AC20: gh missing -> SKIP lines AND the existing [github] FAIL lines, exit 1", async ({ expect }) => {
    const r = await bootstrap("no-gh");
    expect(mgSection(r)).toEqual([MG_SKIP, "  SKIP  GitHub Environment merge-gate (can't read environments)"]);
    expect(section(r.stdout, "github").filter((l) => RESULT_RE.test(l))).toEqual([BP_GH_FAIL, S19_GH_FAIL]);
    expectBootFail(expect, r, 2);
  });

  it("AC18/AC20: gh not signed in -> same SKIP lines, no gh api call, exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, authRc: 1 });
    expect(mgSection(r)).toEqual([MG_SKIP, "  SKIP  GitHub Environment merge-gate (can't read environments)"]);
    expect(r.calls.every((c) => c === "auth status")).toBe(true);
    expectBootFail(expect, r, 2);
  });

  it("AC18/AC19: --offline -> two SKIP lines, no gh call", async ({ expect }) => {
    const r = await bootstrap(GOOD, ["--offline"]);
    expect(mgSection(r)).toEqual(MG_OFFLINE);
    expect(r.calls).toEqual([]);
    expectBootPass(expect, r);
  });

  const ENV_FAILS: [string, GhScenario, string | null][] = [
    ["environment missing (404)", { ...GOOD, mgEnv: E404 }, "(now: missing)"],
    ["all branches (deployment_branch_policy null)", { ...GOOD, mgEnv: { ...MG_ENV, deployment_branch_policy: null } }, "(now: all branches)"],
    ["all branches (no deployment_branch_policy key)", { ...GOOD, mgEnv: { id: 2, name: "merge-gate" } }, "(now: all branches)"],
    [
      "protected branches",
      { ...GOOD, mgEnv: { ...MG_ENV, deployment_branch_policy: { protected_branches: true, custom_branch_policies: false } } },
      "(now: protected branches)",
    ],
    [
      "neither protected nor custom",
      { ...GOOD, mgEnv: { ...MG_ENV, deployment_branch_policy: { protected_branches: false, custom_branch_policies: false } } },
      null,
    ],
    ["two rules (main and release)", { ...GOOD, mgPolicies: policies({ name: "main", type: "branch" }, { name: "release", type: "branch" }) }, "(now: 2 rule(s)"],
    ["one rule *", { ...GOOD, mgPolicies: policies({ name: "*", type: "branch" }) }, "(now: 1 rule(s)"],
    ["one tag rule main", { ...GOOD, mgPolicies: policies({ name: "main", type: "tag" }) }, "(now: 1 rule(s)"],
    ["no rules", { ...GOOD, mgPolicies: policies() }, "(now: 0 rule(s)"],
  ];
  for (const [label, sc, now] of ENV_FAILS) {
    it(`AC19/AC20: environment ${label} -> FAIL with the deployment-branches fix, exit 1`, async ({ expect }) => {
      const r = await bootstrap(sc);
      expect(mgSection(r), r.stdout).toEqual([`${MG_PASS} (app id ${APP_ID})`, MGE_FAIL]);
      const fix = fixOf(r.stdout, MGE_FAIL);
      expect(fix).toHaveLength(1);
      expect(fix[0]).toContain(MGE_FIX);
      if (now) expect(fix[0]).toContain(now);
      expectBootFail(expect, r, 1);
      expectMgCalls(expect, r.calls);
    });
  }

  // Task 4ia (AC-A8 (d)): unreadable environment or branch policy FAILs (it SKIPped and the run could PASS before).
  it("AC19/AC20, 4ia AC-A8 (d): environment not readable (403) -> FAIL, never PASS, exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, mgEnv: E403 });
    const line = `${MGE_FAIL} (could not read: HTTP 403)`;
    expect(mgSection(r)).toEqual([`${MG_PASS} (app id ${APP_ID})`, line]);
    expect(fixOf(r.stdout, line)).toEqual([`fix: ${MGE_FIX}`]);
    expectBootFail(expect, r, 1);
  });

  it("AC19, 4ia AC-A8 (d): deployment-branch-policies not readable (403) -> FAIL, never PASS, exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, mgPolicies: E403 });
    const line = `${MGE_FAIL} (deployment branches (could not read: HTTP 403))`;
    expect(mgSection(r)).toEqual([`${MG_PASS} (app id ${APP_ID})`, line]);
    expect(fixOf(r.stdout, line)).toEqual([`fix: ${MGE_FIX}`]);
    expectBootFail(expect, r, 1);
  });

});

// =====================================================================================================
// Task 4ia: [settings] (AC-A8 (a)-(c)) and the fix lines of a new owner (AC-A3)
// =====================================================================================================
const BYPASS = "  PASS  main: admins can't bypass the protection";
const FORCE = "  PASS  main: force pushes and deletion blocked";
const CHECKS3 = "  PASS  main requires verify, db-check, secrets from GitHub Actions";
const WFTOK = "  PASS  Actions: default workflow token is read-only";
const WFAPP = "  PASS  Actions can't approve pull requests";
const GATESEC = "  PASS  no repository-level GATE_APP_* secrets";
const ORGSEC = "  PASS  no organization secrets named GATE_APP_* or SUPABASE_*";
// Task 4ic (AC-E7): [settings] starts with the repository owner line.
const OWNER = "  PASS  merge-gate label approval: personal-account repo";
const OWNER_ORG_FAIL = "  FAIL  merge-gate label approval needs a personal-account repo (owner is an organization)";
const SETTINGS_PASS = [OWNER, BYPASS, FORCE, CHECKS3, WFTOK, WFAPP, GATESEC, ORGSEC];
const fail = (pass: string) => pass.replace(/^ {2}PASS {2}/, "  FAIL  ");
const settings = (r: { stdout: string }) => section(r.stdout, "settings").filter((l) => RESULT_RE.test(l));
const STEP = (n: number) => `(README, Phase 0 checklist step ${n})`;
/** Owner values of the framework's source repo and pilot task paths never appear in bootstrap-check output. */
// Written with regex escapes (\x69 = i, \x34 = 4) so this framework file holds no owner value, not even split: the
// template export's deny list ignores punctuation between letters and digits.
const PILOT_TEXT = new RegExp(["automat\\x69on-?tests?", "60\\x343332", "tasks\\/[0-9a-z]+\\/", "step P[0-9]"].join("|"), "i");
const WF_FIX =
  "fix: Settings > Actions > General > Workflow permissions: 'Read repository contents', 'Allow GitHub Actions to create and approve pull requests' off (README, Phase 0 checklist step 7)";
const SEC_MOVE_FIX =
  "fix: store it only as an Environment secret (merge-gate or production) and delete the repository or organization secret (README, Phase 0 checklist step 5)";
const protection = (over: Record<string, unknown>) => ({ ...PROTECTION, ...over });
const checksOf = (...c: { context: string; app_id?: number }[]) => ({
  ...PROTECTION,
  required_status_checks: { strict: true, contexts: c.map((x) => x.context), checks: c },
});

describe.concurrent("bootstrap-check [settings] and new-owner fix lines (task 4ia AC-A3, AC-A8)", { timeout: TEST_TIMEOUT }, () => {
  for (const pretty of [false, true]) {
    it(`AC-A8: the README's settings -> eight PASS lines after [merge-gate], read-only calls, exit 0 (${pretty ? "pretty" : "compact"} JSON)`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, pretty });
      expect(settings(r)).toEqual(SETTINGS_PASS);
      expectBootPass(expect, r);
      expect(summary(r.stdout)).toMatch(/^bootstrap-check: PASS (\d+)\/\1 \(0 skipped\)$/);
      const heads = outLines(r.stdout).filter((l) => /^\[.*\]$/.test(l));
      expect(heads[heads.indexOf("[merge-gate]") + 1]).toBe("[settings]");
      for (const p of [
        "api --method GET repos/{owner}/{repo}/branches/main/protection",
        "api --method GET repos/{owner}/{repo}/actions/permissions/workflow",
        "api --method GET --paginate repos/{owner}/{repo}/actions/organization-secrets?per_page=100",
      ]) {
        expect(r.calls).toContain(p);
      }
      expectReadOnly(expect, r.calls);
      // Every call except the [github] section's older protection read (plain `gh api`, a GET) names GET.
      for (const c of r.calls.filter((c) => c.startsWith("api ") && c !== "api repos/{owner}/{repo}/branches/main/protection")) {
        expect(c).toMatch(/^api --method GET /);
      }
    });
  }

  const A_FAILS: [string, GhScenario, string, string][] = [
    ["(a) enforce_admins off", { ...GOOD, protection: protection({ enforce_admins: { url: "x", enabled: false } }) }, fail(BYPASS), STEP(7)],
    ["(a) no enforce_admins key", { ...GOOD, protection: protection({ enforce_admins: undefined }) }, fail(BYPASS), STEP(7)],
    ["(a) force pushes allowed", { ...GOOD, protection: protection({ allow_force_pushes: { enabled: true } }) }, `${fail(FORCE)} (now allowed: force pushes)`, STEP(7)],
    ["(a) deletion allowed", { ...GOOD, protection: protection({ allow_deletions: { enabled: true } }) }, `${fail(FORCE)} (now allowed: deletion)`, STEP(7)],
    [
      "(a) force pushes and deletion allowed",
      { ...GOOD, protection: protection({ allow_force_pushes: { enabled: true }, allow_deletions: { enabled: true } }) },
      `${fail(FORCE)} (now allowed: force pushes, deletion)`,
      STEP(7),
    ],
    [
      "(a) secrets not required",
      { ...GOOD, protection: checksOf({ context: "verify", app_id: 15368 }, { context: "db-check", app_id: 15368 }) },
      `${fail(CHECKS3)} (missing or another source: secrets)`,
      STEP(7),
    ],
    [
      "(a) verify from another App, db-check from any source",
      { ...GOOD, protection: checksOf({ context: "verify", app_id: 999 }, { context: "db-check" }, { context: "secrets", app_id: 15368 }) },
      `${fail(CHECKS3)} (missing or another source: verify, db-check)`,
      STEP(7),
    ],
    [
      "(b) default workflow token write",
      { ...GOOD, wfPerms: { default_workflow_permissions: "write", can_approve_pull_request_reviews: false } },
      fail(WFTOK),
      STEP(7),
    ],
    [
      "(b) Actions may approve pull requests",
      { ...GOOD, wfPerms: { default_workflow_permissions: "read", can_approve_pull_request_reviews: true } },
      fail(WFAPP),
      STEP(7),
    ],
    ["(c) repository secret GATE_APP_PRIVATE_KEY", { ...GOOD, secrets: secretsPage("OTHER_TOKEN", "GATE_APP_PRIVATE_KEY") }, `${fail(GATESEC)} (found: GATE_APP_PRIVATE_KEY)`, STEP(5)],
    ["(c) organization secret SUPABASE_X", { ...GOOD, orgSecrets: secretsPage("SUPABASE_X", "ORG_OTHER") }, `${fail(ORGSEC)} (found: SUPABASE_X)`, STEP(5)],
    [
      "(c) organization secrets GATE_APP_ID and SUPABASE_DB_URL",
      { ...GOOD, orgSecrets: secretsPage("SUPABASE_DB_URL", "GATE_APP_ID") },
      `${fail(ORGSEC)} (found: GATE_APP_ID, SUPABASE_DB_URL)`,
      STEP(5),
    ],
  ];
  for (const [label, sc, line, step] of A_FAILS) {
    it(`AC-A8 ${label} -> FAIL line with one fix naming the README step, exit 1`, async ({ expect }) => {
      const r = await bootstrap(sc);
      expect(settings(r), r.stdout).toContain(line);
      const fix = fixOf(r.stdout, line);
      expect(fix).toHaveLength(1);
      expect(fix[0]).toContain(step);
      expect(r.stdout).not.toMatch(PILOT_TEXT);
      expect(r.stdout).not.toContain("ORG_OTHER");
      expectBootFail(expect, r, 1);
      expectReadOnly(expect, r.calls);
    });
  }

  it("AC-A8 (b): the workflow-permission fixes are the exact Actions settings line", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, wfPerms: { default_workflow_permissions: "write", can_approve_pull_request_reviews: true } });
    expect(fixOf(r.stdout, fail(WFTOK))).toEqual([WF_FIX]);
    expect(fixOf(r.stdout, fail(WFAPP))).toEqual([WF_FIX]);
    expectBootFail(expect, r, 2);
  });

  it("AC-A8 (c): a GATE_APP_* secret's fix says to keep it only as an Environment secret", async ({ expect }) => {
    const line = `${fail(GATESEC)} (found: GATE_APP_PRIVATE_KEY)`;
    const r = await bootstrap({ ...GOOD, secrets: secretsPage("GATE_APP_PRIVATE_KEY") });
    expect(fixOf(r.stdout, line)).toEqual([SEC_MOVE_FIX]);
    expect(section(r.stdout, "github")).toContain(SEC_PASS); // the S19 line looks at SUPABASE_* only
  });

  it("AC-A8 (c): organization-secrets 404 on a personal-account repo -> PASS (personal account: none)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, orgSecrets: E404 });
    expect(settings(r)).toContain(`${ORGSEC} (personal account: none)`);
    expect(r.calls).toContain("api --method GET repos/{owner}/{repo}");
    expectBootPass(expect, r);
  });

  // GitHub answers the organization-secrets listing of a user-owned repository with 422 "Validation Failed" (the
  // person's full-mode run on the pilot, 2026-12-04): treated like 404, still only when the repo's own owner is a User.
  it("AC-A8 (c): organization-secrets 422 on a personal-account repo -> PASS (personal account: none)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, orgSecrets: err("gh: Validation Failed (HTTP 422)") });
    expect(settings(r)).toContain(`${ORGSEC} (personal account: none)`);
    expect(r.calls).toContain("api --method GET repos/{owner}/{repo}");
    expectBootPass(expect, r);
  });

  const E422 = err("gh: Validation Failed (HTTP 422)");
  const UNREADABLE: [string, GhScenario, string[]][] = [
    ["organization-secrets 422, owner an organization", { ...GOOD, orgSecrets: E422, repo: { id: 1, owner: { login: "qa-org", type: "Organization" } } }, [`${fail(ORGSEC)} (could not read: HTTP 422)`]],
    ["organization-secrets 422, repository unreadable", { ...GOOD, orgSecrets: E422, repo: E403 }, [`${fail(ORGSEC)} (could not read: HTTP 422)`]],
    [
      "organization-secrets 422, organization-owned fork of a personal repo",
      { ...GOOD, orgSecrets: E422, repo: { id: 1, owner: { login: "qa-org", type: "Organization" }, parent: { owner: { login: "qa-person", type: "User" } } } },
      [`${fail(ORGSEC)} (could not read: HTTP 422)`],
    ],
    ["organization-secrets 500", { ...GOOD, orgSecrets: err("gh: Server Error (HTTP 500)") }, [`${fail(ORGSEC)} (could not read: HTTP 500)`]],
    ["organization-secrets 404, owner an organization", { ...GOOD, orgSecrets: E404, repo: { id: 1, owner: { login: "qa-org", type: "Organization" } } }, [`${fail(ORGSEC)} (could not read: HTTP 404)`]],
    ["organization-secrets 404, repository unreadable", { ...GOOD, orgSecrets: E404, repo: E403 }, [`${fail(ORGSEC)} (could not read: HTTP 404)`]],
    ["organization-secrets 403", { ...GOOD, orgSecrets: E403 }, [`${fail(ORGSEC)} (could not read: HTTP 403)`]],
    ["workflow permissions 403", { ...GOOD, wfPerms: E403 }, [`${fail(WFTOK)} (could not read: HTTP 403)`, `${fail(WFAPP)} (could not read: HTTP 403)`]],
    ["secrets listing 403", { ...GOOD, secrets: E403 }, [`${fail(GATESEC)} (could not read: HTTP 403)`]],
  ];
  for (const [label, sc, lines] of UNREADABLE) {
    it(`AC-A8 (c)/(d): ${label} -> FAIL (could not read), never PASS`, async ({ expect }) => {
      const r = await bootstrap(sc);
      for (const l of lines) {
        expect(settings(r), r.stdout).toContain(l);
        expect(fixOf(r.stdout, l)).toHaveLength(1);
      }
      expect(r.code).toBe(1);
    });
  }

  it("AC-A8 (d): gh missing -> one SKIP line in [settings]; the [github] FAIL lines keep the run red", async ({ expect }) => {
    const r = await bootstrap("no-gh");
    expect(settings(r)).toEqual(["  SKIP  repository settings (can't read them)"]);
    expectBootFail(expect, r, 2);
  });

  it("AC-A8: --offline -> one SKIP line, no gh call", async ({ expect }) => {
    const r = await bootstrap(GOOD, ["--offline"]);
    expect(settings(r)).toEqual([SETTINGS_OFFLINE]);
    expect(r.calls).toEqual([]);
  });

  // AC-A3: each merge-gate FAIL's fix names "your merge-gate App" and the README step (the environment-missing case too);
  // no App name, app id of the source repo, pilot task path or "step P<n>".
  const A3: [string, GhScenario, string, RegExp][] = [
    ["pinned to GitHub Actions (15368)", { ...GOOD, checks: requiredChecks(15368) }, MG_FAIL, /your merge-gate App .*step 7\).*No workflow job posts a merge-gate check/],
    ["any source", { ...GOOD, checks: requiredChecks(null) }, MG_FAIL, /your merge-gate App .*step 7\) \(now: any source\)$/],
    [
      "no merge-gate entry",
      { ...GOOD, checks: { strict: true, contexts: ["verify"], checks: [{ context: "verify", app_id: 15368 }] } },
      MG_FAIL,
      /your merge-gate App .*step 7\) \(now: merge-gate is not a required check\)$/,
    ],
    ["merge-gate environment missing", { ...GOOD, mgEnv: E404 }, MGE_FAIL, /^fix: Settings > Environments > New environment merge-gate \(it holds your merge-gate App's id and key\); .*\(README, Phase 0 checklist step 5\) \(now: missing\)$/],
  ];
  for (const [label, sc, line, re] of A3) {
    it(`AC-A3: ${label} -> fix names the README Phase 0 step, no App name, app id or pilot task path`, async ({ expect }) => {
      const r = await bootstrap(sc);
      const fix = fixOf(r.stdout, line);
      expect(fix, r.stdout).toHaveLength(1);
      expect(fix[0]).toMatch(re);
      expect(fix[0]).toContain("README, Phase 0 checklist step");
      expect(fix[0]).toContain("your merge-gate App"); // AC-A3: every case, the environment-missing one included
      expect(r.stdout).not.toMatch(PILOT_TEXT);
      expect(r.stdout).not.toMatch(/Since task/);
    });
  }
});

// =====================================================================================================
// qa-test (task 4ia): more AC-A8 FAIL cases and threat-model rows T12-T14 (specs/4i/threat-model.md section 8, F11)
// =====================================================================================================
// Each case changes one stub answer from GOOD (the README's settings). Fail closed: a missing key or an unreadable
// answer is never a PASS; look-alike names and values are never a FAIL or printed.
const FIX_STEP_RE = /^fix: .*\(README, Phase 0 checklist step \d+\)/;
/** Every FAIL line in `lines` has exactly one fix line, and it names a README Phase 0 checklist step. */
function expectFixesNameStep(expect: Expect, out: string, lines: string[]) {
  for (const l of lines) {
    const fix = fixOf(out, l);
    expect(fix, `${l}\n${out}`).toHaveLength(1);
    expect(fix[0], l).toMatch(FIX_STEP_RE);
  }
}

describe.concurrent("bootstrap-check [settings]: qa-test additions (task 4ia AC-A8, F11, T12-T14)", { timeout: TEST_TIMEOUT }, () => {
  // ---------- (a) branch protection ----------
  for (const [label, v, code] of [
    ["403", E403, "HTTP 403"],
    ["404 (main not protected)", E404, "HTTP 404"],
    ["error without an HTTP code", err("error connecting to api.github.com"), null],
  ] as const) {
    it(`AC-A8 (a): branch protection ${label} -> the three main lines FAIL (could not read), never PASS, exit 1`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, protection: v });
      const why = code ? `(could not read: ${code})` : "(could not read: gh api failed)";
      const lines = [BYPASS, FORCE, CHECKS3].map((p) => `${fail(p)} ${why}`);
      expect(settings(r), r.stdout).toEqual([OWNER, ...lines, WFTOK, WFAPP, GATESEC, ORGSEC]);
      expectFixesNameStep(expect, r.stdout, lines);
      expect(section(r.stdout, "github")).toContain("  FAIL  branch protection on main");
      expectBootFail(expect, r, 4);
      expectReadOnly(expect, r.calls);
    });
  }

  it("AC-A8 (a): enforce_admins off while another protection object is enabled -> still FAIL (no match across objects)", async ({ expect }) => {
    const r = await bootstrap({
      ...GOOD,
      protection: protection({
        required_signatures: { url: "x", enabled: true },
        enforce_admins: { url: "x", enabled: false },
        required_linear_history: { enabled: true },
      }),
    });
    expect(settings(r), r.stdout).toEqual([OWNER, fail(BYPASS), FORCE, CHECKS3, WFTOK, WFAPP, GATESEC, ORGSEC]);
    expectBootFail(expect, r, 1);
  });

  for (const [label, over, why] of [
    ["allow_force_pushes key missing", { allow_force_pushes: undefined }, "force pushes"],
    ["allow_deletions key missing", { allow_deletions: undefined }, "deletion"],
    ["both keys missing", { allow_force_pushes: undefined, allow_deletions: undefined }, "force pushes, deletion"],
  ] as const) {
    it(`AC-A8 (a): ${label} -> FAIL (now allowed: ${why}), fail closed`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, protection: protection(over) });
      const line = `${fail(FORCE)} (now allowed: ${why})`;
      expect(settings(r), r.stdout).toContain(line);
      expectFixesNameStep(expect, r.stdout, [line]);
      expectBootFail(expect, r, 1);
    });
  }

  const CHECK_CASES: [string, Record<string, unknown>, string][] = [
    [
      "every check from another source (null, -1, another App)",
      checksOf({ context: "verify", app_id: 999 }, { context: "db-check", app_id: -1 }, { context: "secrets" }),
      "verify, db-check, secrets",
    ],
    [
      "app id 153680 and 1536 (look-alikes of 15368)",
      checksOf({ context: "verify", app_id: 153680 }, { context: "db-check", app_id: 1536 }, { context: "secrets", app_id: 15368 }),
      "verify, db-check",
    ],
    [
      "look-alike contexts verify-extra, xdb-check, secrets2 from GitHub Actions",
      checksOf({ context: "verify-extra", app_id: 15368 }, { context: "xdb-check", app_id: 15368 }, { context: "secrets2", app_id: 15368 }),
      "verify, db-check, secrets",
    ],
    [
      "only the legacy contexts list, no checks array",
      { ...PROTECTION, required_status_checks: { strict: true, contexts: ["verify", "db-check", "secrets"] } },
      "verify, db-check, secrets",
    ],
    ["no required_status_checks at all", { ...PROTECTION, required_status_checks: undefined }, "verify, db-check, secrets"],
  ];
  for (const [label, prot, missing] of CHECK_CASES) {
    it(`AC-A8 (a): ${label} -> FAIL (missing or another source: ${missing})`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, protection: prot });
      const line = `${fail(CHECKS3)} (missing or another source: ${missing})`;
      expect(settings(r), r.stdout).toContain(line);
      expectFixesNameStep(expect, r.stdout, [line]);
      expect(r.code).toBe(1);
    });
  }

  it("AC-A8 (a): checks with app_id before context (key order) and extra required checks -> PASS", async ({ expect }) => {
    const prot = {
      ...PROTECTION,
      required_status_checks: {
        strict: true,
        contexts: ["lint", "verify", "db-check", "secrets"],
        checks: [{ app_id: 15368, context: "secrets" }, { context: "lint", app_id: 42 }, { app_id: 15368, context: "verify" }, { context: "db-check", app_id: 15368 }],
      },
    };
    const r = await bootstrap({ ...GOOD, protection: prot, pretty: true });
    expect(settings(r), r.stdout).toEqual(SETTINGS_PASS);
    expectBootPass(expect, r);
  });

  // ---------- (b) Actions workflow permissions ----------
  for (const [label, wf, lines] of [
    ["empty answer {}", {}, [fail(WFTOK), fail(WFAPP)]],
    ["default_workflow_permissions null", { default_workflow_permissions: null, can_approve_pull_request_reviews: false }, [fail(WFTOK)]],
    ["can_approve_pull_request_reviews missing", { default_workflow_permissions: "read" }, [fail(WFAPP)]],
    ["write and approve (both wrong)", { default_workflow_permissions: "write", can_approve_pull_request_reviews: true }, [fail(WFTOK), fail(WFAPP)]],
  ] as const) {
    it(`AC-A8 (b): workflow permissions ${label} -> FAIL, fail closed`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, wfPerms: wf });
      for (const l of lines) expect(settings(r), r.stdout).toContain(l);
      expectFixesNameStep(expect, r.stdout, [...lines]);
      expectBootFail(expect, r, lines.length);
      expect(r.calls).toContain("api --method GET repos/{owner}/{repo}/actions/permissions/workflow");
    });
  }

  // ---------- (c) repository and organization secrets ----------
  it("AC-A8 (c): repository secrets GATE_APP_ID and GATE_APP_PRIVATE_KEY on the second page -> FAIL listing both, sorted", async ({ expect }) => {
    const page1 = secretsPage(...Array.from({ length: 100 }, (_, i) => `OTHER_${String(i).padStart(3, "0")}`));
    const page2 = secretsPage("GATE_APP_PRIVATE_KEY", "GATE_APP_ID");
    const r = await bootstrap({ ...GOOD, secrets: JSON.stringify(page1, null, 2) + "\n" + JSON.stringify(page2) + "\n" });
    const line = `${fail(GATESEC)} (found: GATE_APP_ID, GATE_APP_PRIVATE_KEY)`;
    expect(settings(r), r.stdout).toContain(line);
    expectFixesNameStep(expect, r.stdout, [line]);
    expect(r.stdout).not.toContain("OTHER_0");
    expectBootFail(expect, r, 1);
  });

  it("AC-A8 (c): organization secret GATE_APP_PRIVATE_KEY on the second page -> FAIL naming it", async ({ expect }) => {
    const page1 = secretsPage(...Array.from({ length: 100 }, (_, i) => `ORG_${String(i).padStart(3, "0")}`));
    const page2 = secretsPage("GATE_APP_PRIVATE_KEY");
    const r = await bootstrap({ ...GOOD, orgSecrets: JSON.stringify(page1) + "\n" + JSON.stringify(page2, null, 2) + "\n" });
    const line = `${fail(ORGSEC)} (found: GATE_APP_PRIVATE_KEY)`;
    expect(settings(r), r.stdout).toContain(line);
    expectFixesNameStep(expect, r.stdout, [line]);
    expect(r.stdout).not.toContain("ORG_0");
    expectBootFail(expect, r, 1);
  });

  it("AC-A8 (c): look-alike names (MY_SUPABASE_URL, GATE_APPX, XGATE_APP_ID, supabase_url) in repo and org secrets -> PASS", async ({ expect }) => {
    const names = ["MY_SUPABASE_URL", "GATE_APPX", "XGATE_APP_ID", "NOT_GATE_APP_KEY"];
    const r = await bootstrap({ ...GOOD, secrets: secretsPage("OTHER_TOKEN", ...names), orgSecrets: secretsPage(...names, "supabase_url") });
    expect(settings(r), r.stdout).toEqual(SETTINGS_PASS);
    expect(section(r.stdout, "github")).toContain(SEC_PASS);
    for (const n of names) expect(r.stdout).not.toContain(n);
    expectBootPass(expect, r);
  });

  it("AC-A8 (c): a secret entry that carried a value would never be printed, only the name", async ({ expect }) => {
    const canary = ["qa", "canary", "value", "4ia"].join("-");
    const withValue = (name: string) => ({ total_count: 1, secrets: [{ name, value: canary, created_at: "2026-12-04T00:00:00Z" }] });
    const r = await bootstrap({ ...GOOD, secrets: withValue("GATE_APP_PRIVATE_KEY"), orgSecrets: withValue("SUPABASE_X") });
    expect(settings(r)).toContain(`${fail(GATESEC)} (found: GATE_APP_PRIVATE_KEY)`);
    expect(settings(r)).toContain(`${fail(ORGSEC)} (found: SUPABASE_X)`);
    expect(r.stdout + r.stderr).not.toContain(canary);
    expectBootFail(expect, r, 2);
  });

  // Task 4ic (AC-E7) updated this test: the owner is read once, at the top of [settings]; an organization owner is the
  // new FAIL line, and the org-secrets line still PASSes (readable, none matching).
  it("AC-A8 (c), AC-E7: organization-owned repo with readable org secrets and none matching -> secrets PASS, owner line FAIL", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, orgSecrets: secretsPage("ORG_DEPLOY_KEY"), repo: { id: 1, owner: { login: "qa-org", type: "Organization" } } });
    expect(settings(r), r.stdout).toEqual([OWNER_ORG_FAIL, ...SETTINGS_PASS.slice(1)]);
    expect(r.calls.filter((c) => c === "api --method GET repos/{owner}/{repo}")).toHaveLength(1);
    expect(fixOf(r.stdout, OWNER_ORG_FAIL)).toEqual([`fix: make the repository under your personal account ${STEP(1)}`]);
    expectBootFail(expect, r, 1);
  });

  // Threat model T12 (b): a fork or template copy owned by an organization still has organization secrets. GitHub's
  // repository answer then carries other owner objects (parent, source, template_repository) that may be a User; only
  // the repository's own owner decides "personal account".
  for (const [label, key] of [
    ["fork of a personal repo (parent and source owner User)", "fork"],
    ["created from a personal template (template_repository owner User)", "template"],
  ] as const) {
    it(`AC-A8 (c), T12: org-secrets 404 on an organization-owned ${label} -> FAIL (could not read), never PASS`, async ({ expect }) => {
      const userRepo = { id: 9, name: "upstream", owner: { login: "qa-person", id: 8, type: "User", site_admin: false } };
      const orgOwner = { login: "qa-org", id: 7, type: "Organization", site_admin: false };
      const repo =
        key === "fork"
          ? { id: 1, name: "fixture", owner: orgOwner, fork: true, parent: userRepo, source: userRepo, organization: orgOwner }
          : { id: 1, name: "fixture", owner: orgOwner, template_repository: userRepo, organization: orgOwner };
      // GitHub lists "owner" before "parent"/"source"/"template_repository"; put the nested User first as well, to
      // show the answer is not read by position.
      for (const order of ["owner-first", "nested-first"] as const) {
        const body = order === "owner-first" ? repo : { ...Object.fromEntries(Object.entries(repo).filter(([k]) => k !== "owner")), owner: orgOwner };
        const r = await bootstrap({ ...GOOD, orgSecrets: E404, repo: body });
        expect(settings(r), `${order}\n${r.stdout}`).toContain(`${fail(ORGSEC)} (could not read: HTTP 404)`);
        expect(r.stdout).not.toContain("(personal account: none)");
        expect(r.code).toBe(1);
      }
    });
  }

  // ---------- (d) unreadable answers in full mode: FAIL, and the fix names the README step ----------
  it("AC-A8 (d): gh not signed in -> one SKIP line in [settings], no gh api call, the [github] FAILs keep the run red", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, authRc: 1 });
    expect(settings(r)).toEqual(["  SKIP  repository settings (can't read them)"]);
    expect(r.calls.filter((c) => c.startsWith("api "))).toEqual([]);
    expectBootFail(expect, r, 2);
  });

  it("AC-A8 (d): the README's settings with the S19 decision open -> [settings] all PASS, exit 0 (the pilot's own case)", async ({ expect }) => {
    const r = await bootstrap(FINDINGS, [], DEC_FILE);
    expect(settings(r), r.stdout).toEqual(SETTINGS_PASS);
    expectBootPassWithRisk(expect, r, 2);
  });

  // AC-A8: "Each FAIL's fix names the README Phase 0 step." The unreadable cases of (c) and (d).
  const UNREADABLE_FIX: [string, GhScenario, string[]][] = [
    ["repository secrets listing 403", { ...GOOD, secrets: E403 }, [`${fail(GATESEC)} (could not read: HTTP 403)`]],
    ["organization secrets listing 403", { ...GOOD, orgSecrets: E403 }, [`${fail(ORGSEC)} (could not read: HTTP 403)`]],
    ["production environment 403", { ...GOOD, env: E403 }, [`${ENV_FAIL} (could not read: HTTP 403)`, `${POL_FAIL} (could not read: HTTP 403)`]],
    ["production branch-policy listing 403", { ...GOOD, policies: E403 }, [`${POL_FAIL} (could not read: HTTP 403)`]],
    ["merge-gate environment 403", { ...GOOD, mgEnv: E403 }, [`${MGE_FAIL} (could not read: HTTP 403)`]],
    ["GATE_APP_ID 403", { ...GOOD, mgVar: E403 }, [`${MG_FAIL} (app id ${APP_ID}) (GATE_APP_ID (could not read: HTTP 403))`]],
    ["workflow permissions 403", { ...GOOD, wfPerms: E403 }, [`${fail(WFTOK)} (could not read: HTTP 403)`, `${fail(WFAPP)} (could not read: HTTP 403)`]],
  ];
  for (const [label, sc, lines] of UNREADABLE_FIX) {
    it(`AC-A8 (d): ${label} -> FAIL whose fix names the README Phase 0 step`, async ({ expect }) => {
      const r = await bootstrap(sc);
      for (const l of lines) expect(outLines(r.stdout), r.stdout).toContain(l);
      expectFixesNameStep(expect, r.stdout, lines);
      expect(r.code).toBe(1);
    });
  }
});

// ---------- task 4ic (AC-E7, threat model T9): the repository owner line at the top of [settings] ----------
// qa-test additions: personal, organization and unreadable owners in full mode; offline and "gh not signed in" unchanged.
// Only the repository's own top-level owner.type decides (never a parent, source or template_repository owner).
describe.concurrent("bootstrap-check [settings] repository owner line (task 4ic AC-E7)", { timeout: TEST_TIMEOUT }, () => {
  const REPO_GET = "api --method GET repos/{owner}/{repo}";
  const OWNER_FIX = `fix: make the repository under your personal account ${STEP(1)}`;
  const UNREAD_FIX = `fix: gh needs read access to this repository ${STEP(1)}`;
  const OWNER_UNREAD = (why: string) => `${fail(OWNER)} (could not read: ${why})`;
  const OWNER_UNREAD_RE = /^ {2}FAIL {2}merge-gate label approval: personal-account repo \(could not read: [^)]+\)$/;
  const orgOwner = { login: "qa-org", id: 7, type: "Organization", site_admin: false };
  const userRepo = { id: 9, name: "upstream", owner: { login: "qa-person", id: 8, type: "User", site_admin: false } };

  it("personal-account repo (owner User) -> PASS as the first [settings] line, one read-only owner lookup, exit 0", async ({ expect }) => {
    const r = await bootstrap(GOOD);
    expect(settings(r)[0]).toBe(OWNER);
    expect(settings(r), r.stdout).toEqual(SETTINGS_PASS);
    expect(r.calls.filter((c) => c === REPO_GET)).toHaveLength(1);
    expectReadOnly(expect, r.calls);
    expectBootPass(expect, r);
  });

  it("organization-owned repo, org secrets readable and none matching -> only the owner line FAILs, fix names README step 1, exit 1", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, repo: { id: 1, name: "fixture", owner: orgOwner, organization: orgOwner } });
    expect(settings(r), r.stdout).toEqual([OWNER_ORG_FAIL, ...SETTINGS_PASS.slice(1)]);
    expect(fixOf(r.stdout, OWNER_ORG_FAIL)).toEqual([OWNER_FIX]);
    expect(r.stdout).not.toContain(OWNER);
    expect(r.calls.filter((c) => c === REPO_GET)).toHaveLength(1);
    expectBootFail(expect, r, 1);
  });

  it("organization-owned repo, org secrets 404 -> owner FAIL and org-secrets FAIL (could not read), still one owner lookup", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, orgSecrets: E404, repo: { id: 1, owner: orgOwner } });
    expect(settings(r), r.stdout).toEqual([OWNER_ORG_FAIL, ...SETTINGS_PASS.slice(1, -1), `${fail(ORGSEC)} (could not read: HTTP 404)`]);
    expect(r.calls.filter((c) => c === REPO_GET)).toHaveLength(1);
    expectBootFail(expect, r, 2);
  });

  for (const [label, repo] of [
    ["fork of a personal repo (parent and source owner User)", { id: 1, name: "fixture", owner: orgOwner, fork: true, parent: userRepo, source: userRepo }],
    ["created from a personal template", { id: 1, name: "fixture", owner: orgOwner, template_repository: userRepo }],
    ["fork, nested User objects before owner", { id: 1, parent: userRepo, source: userRepo, template_repository: userRepo, owner: orgOwner }],
  ] as const) {
    it(`organization-owned ${label} -> the organization FAIL line, never PASS`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, repo });
      expect(settings(r)[0], r.stdout).toBe(OWNER_ORG_FAIL);
      expect(r.stdout).not.toContain(OWNER);
      expect(r.code).toBe(1);
    });
  }

  const PERSONAL_NESTED_ORG = { id: 1, owner: userRepo.owner, parent: { owner: orgOwner }, organization: orgOwner };
  it("personal-account repo whose nested objects name an organization -> PASS (only the top-level owner counts)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, repo: PERSONAL_NESTED_ORG });
    expect(settings(r)[0], r.stdout).toBe(OWNER);
    expect(r.stdout).not.toContain(OWNER_ORG_FAIL);
  });

  for (const [label, answer, why] of [
    ["403", E403, "HTTP 403"],
    ["404", E404, "HTTP 404"],
    ["500", err("gh: Server Error (HTTP 500)"), "HTTP 500"],
    ["gh error without an HTTP code", err("gh: connection reset by peer"), "gh api failed"],
  ] as const) {
    it(`owner unreadable (${label}) -> FAIL (could not read: ${why}) first in [settings], fix names README step 1, never PASS`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, repo: answer });
      const line = OWNER_UNREAD(why);
      expect(settings(r)[0], r.stdout).toBe(line);
      expect(settings(r).slice(1)).toEqual(SETTINGS_PASS.slice(1));
      expect(fixOf(r.stdout, line)).toEqual([UNREAD_FIX]);
      expect(r.stdout).not.toContain(OWNER + "\n");
      expect(r.stdout).not.toContain(OWNER_ORG_FAIL);
      expectBootFail(expect, r, 1);
    });
  }

  for (const [label, answer] of [
    ["owner type Bot", { id: 1, owner: { login: "qa-bot", type: "Bot" } }],
    ["owner type in lower case (user)", { id: 1, owner: { login: "qa-owner", type: "user" } }],
    ["owner type empty", { id: 1, owner: { login: "qa-owner", type: "" } }],
    ["owner type a number", { id: 1, owner: { login: "qa-owner", type: 1 } }],
    ["owner type an array", { id: 1, owner: { login: "qa-owner", type: ["User"] } }],
    ["no owner", { id: 1, name: "fixture" }],
    ["owner null", { id: 1, owner: null }],
    ["owner a string", { id: 1, owner: "User" }],
    ["no top-level owner, only a nested User", { id: 1, parent: userRepo, source: userRepo, template_repository: userRepo }],
    ["a JSON array", [{ owner: { type: "User" } }]],
    ["the JSON string \"User\"", '"User"\n'],
    ["plain text User", "User\n"],
    ["not JSON", '{"owner":{"type":"User"}\n'],
    ["empty answer", ""],
  ] as const) {
    it(`owner answer readable but not a User/Organization owner (${label}) -> FAIL (could not read: unexpected owner type), never PASS`, async ({ expect }) => {
      const r = await bootstrap({ ...GOOD, repo: answer });
      expect(settings(r)[0], r.stdout).toMatch(OWNER_UNREAD_RE);
      // Task 4ie (4ic follow-up 2): the read worked, so the reason names the owner type, not gh.
      expect(settings(r)[0]).toBe(OWNER_UNREAD("unexpected owner type"));
      expect(fixOf(r.stdout, settings(r)[0])).toEqual([`fix: node must be installed, and the repository must be under your personal account ${STEP(1)}`]);
      expect(r.stdout).not.toContain(OWNER_ORG_FAIL);
      expect(outLines(r.stdout)).not.toContain(OWNER);
      expectBootFail(expect, r, 1);
    });
  }

  it("--offline -> [settings] is the one SKIP line, no owner line, no gh call (unchanged)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, repo: { id: 1, owner: orgOwner } }, ["--offline"]);
    expect(settings(r)).toEqual([SETTINGS_OFFLINE]);
    expect(r.stdout).not.toContain("merge-gate label approval");
    expect(r.calls).toEqual([]);
  });

  it("gh not signed in -> [settings] is the one SKIP line, no owner line, no gh api call (unchanged)", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, authRc: 1, repo: { id: 1, owner: orgOwner } });
    expect(settings(r)).toEqual(["  SKIP  repository settings (can't read them)"]);
    expect(r.stdout).not.toContain("merge-gate label approval");
    expect(r.calls.filter((c) => c.startsWith("api "))).toEqual([]);
  });
});
