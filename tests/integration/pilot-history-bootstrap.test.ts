// Pilot-only (task 4ia AC-A4): the history-pinned bootstrap-check tests, moved out of verify-fixes.test.ts without
// dropping an assertion. They read earlier versions of scripts/bootstrap-check.sh from this repository's history
// (main at 491996d, the base of task 4ca; main at 2ba244c, the base of task 4cb) and the pilot's own S19 decision
// file, so they can't run in a repository with a fresh history: this file is never part of the template.
//
// Task 4ia changed bootstrap-check on purpose: fix lines name the README's Phase 0 checklist step and "your merge-gate
// App" (AC-A3), a new [settings] section follows [merge-gate] (AC-A8 (a)-(c)), and unreadable merge-gate answers
// FAIL (AC-A8 (d)). The comparisons below therefore map the old fix texts to the new ones (TEXT_4IA, the complete list
// of 4ia's text changes) and drop the [settings] section before comparing; every other line, its order and the exit
// code must still be identical, and the summary must equal the old one plus the [settings] section's own counts.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import {
  bootstrap,
  CLOSE_LINE,
  DEC_FILE,
  DEC_NAME,
  DEC_PATH,
  E404,
  expectBootFail,
  expectMgCalls,
  FINDINGS,
  fixOf,
  type GhScenario,
  GOOD,
  MG_FAIL,
  MGE_PASS,
  mgSection,
  mgVar,
  outLines,
  P5_FIX_RE,
  posix,
  requiredChecks,
  RESULT_RE,
  ROOT,
  section,
  summary,
  tempDir,
  TEST_TIMEOUT,
} from "./bootstrap-fixture";

/** Old text -> the text task 4ia prints instead (AC-A3). Applied to the old script's output only. */
const TEXT_4IA: [string, string][] = [
  [
    "source the App automationtest-merge-gate by name, never 'Any source' (After-merge step P5 in tasks/4ca/TASK_BRIEF.md)",
    "source your merge-gate App by name, never 'Any source' (README, Phase 0 checklist step 7)",
  ],
  [
    ". Since task 4cb no workflow job posts a merge-gate check, so with this source no PR can merge (step P5 of tasks/4ca/TASK_BRIEF.md)",
    ". No workflow job posts a merge-gate check, so with this source no PR can merge",
  ],
  ["New environment merge-gate (step P3 in tasks/4ca/TASK_BRIEF.md);", "New environment merge-gate (it holds your merge-gate App's id and key);"],
  ["'Selected branches and tags', one rule: main", "'Selected branches and tags', one rule: main (README, Phase 0 checklist step 5)"],
  // Second round (qa-test, AC-A8): the production and secrets fix lines name their README step too.
  ["selected branches, main only", "selected branches, main only (README, Phase 0 checklist step 6)"],
  ["(not 'Protected branches only')", "(not 'Protected branches only') (README, Phase 0 checklist step 6)"],
  ["and delete the repository secret", "and delete the repository secret (README, Phase 0 checklist step 6)"],
  ["check that gh can read the repository's environments", "check that gh can read the repository's environments (README, Phase 0 checklist step 6)"],
  ["Actions secrets (names only)", "Actions secrets (names only) (README, Phase 0 checklist step 6)"],
];
const to4ia = (line: string) => TEXT_4IA.reduce((l, [a, b]) => l.split(a).join(b), line);
/** Output lines without the [settings] section (header, result and fix lines; it ends at a blank line or header). */
function withoutSettings(out: string): string[] {
  const ls = outLines(out);
  const i = ls.indexOf("[settings]");
  if (i < 0) return ls;
  let j = i + 1;
  while (j < ls.length && !/^\[.*\]$/.test(ls[j]) && ls[j] !== "") j++;
  return [...ls.slice(0, i), ...ls.slice(j)];
}
/** The old script's summary line with the new [settings] section's PASS/FAIL/SKIP lines added to its counts. */
function summaryPlusSettings(oldSummary: string, newOut: string): string {
  const s = section(newOut, "settings").filter((l) => RESULT_RE.test(l));
  const n = (k: string) => s.filter((l) => l.startsWith(`  ${k}  `)).length;
  const [p, f, k] = [n("PASS"), n("FAIL"), n("SKIP")];
  return oldSummary
    .replace(/^bootstrap-check: PASS (\d+)\/(\d+) \(/, (_, a, b) => `bootstrap-check: PASS ${+a + p}/${+b + p + f} (`)
    .replace(/^bootstrap-check: FAIL (\d+) of (\d+) /, (_, a, b) => `bootstrap-check: FAIL ${+a + f} of ${+b + p + f} `)
    .replace(/(\d+) skipped\)/, (_, a) => `${+a + k} skipped)`);
}
function scriptAt(sha: string, prefix: string): string {
  const show = spawnSync("git", ["show", `${sha}:scripts/bootstrap-check.sh`], { cwd: ROOT, encoding: "utf8" });
  if (show.status !== 0) throw new Error(`git show ${sha}:scripts/bootstrap-check.sh (needs the full history): ${show.stderr}`);
  const old = join(tempDir(prefix), "bootstrap-check.sh");
  writeFileSync(old, show.stdout);
  return posix(old);
}

// =====================================================================================================
// Task 4ca AC19 (from verify-fixes.test.ts D1): existing lines and their order unchanged against main at 491996d
// =====================================================================================================
const BASE_4CA = "491996d";
describe.concurrent("pilot history: bootstrap-check against the task 4ca base (AC19)", { timeout: TEST_TIMEOUT }, () => {
  // AC19: "Existing bootstrap lines and their order don't change": the script at the task's base, run with the same
  // stub, prints exactly the new script's output without the [merge-gate] section (the summary counts differ).
  // Task 4ia: without the [settings] section too.
  const SAME_SCENARIOS: [string, GhScenario | "no-gh", string[], Record<string, string>][] = [
    ["GOOD", GOOD, [], {}],
    ["--offline", GOOD, ["--offline"], {}],
    ["gh missing", "no-gh", [], {}],
    ["production 404", { ...GOOD, env: E404 }, [], {}],
    ["S19 accepted risk (decision open)", FINDINGS, [], DEC_FILE],
    ["merge-gate all FAIL", { ...GOOD, checks: requiredChecks(15368), mgEnv: E404 }, [], {}],
  ];
  for (const [label, sc, args, files] of SAME_SCENARIOS) {
    it(`AC19: existing lines and order unchanged against the base script (${label})`, async ({ expect }) => {
      const old = scriptAt(BASE_4CA, "qa4ca-base-");
      const [a, b] = await Promise.all([bootstrap(sc, args, files), bootstrap(sc, args, files, old)]);
      const strip = (ls: string[]) => {
        const i = ls.indexOf("[merge-gate]");
        let j = i + 1;
        while (i >= 0 && j < ls.length && !/^\[.*\]$/.test(ls[j]) && ls[j] !== "") j++;
        const kept = i >= 0 ? [...ls.slice(0, i), ...ls.slice(j)] : ls;
        return kept.filter((l) => !l.startsWith("bootstrap-check: "));
      };
      expect(outLines(a.stdout)).toContain("[merge-gate]");
      expect(strip(withoutSettings(a.stdout))).toEqual(strip(outLines(b.stdout)).map(to4ia));
    });
  }
});

// =====================================================================================================
// Task 4cb AC6 (from verify-fixes.test.ts D2): bootstrap-check after the judge job's rename, against main at 2ba244c
// =====================================================================================================
// Brief: tasks/4cb/TASK_BRIEF.md AC6. The only change 4cb allowed: the fix line under the "pinned to GitHub Actions
// (15368)" FAIL gains the 4cb sentence (since 4ia worded "No workflow job posts a merge-gate check, ..."). Every
// other line, its order and the exit code are identical to the base script's (after TEXT_4IA, without [settings]).
const BASE_4CB = "2ba244c";
const AC6_TEXT = "No workflow job posts a merge-gate check, so with this source no PR can merge";
let base4cbScript: string | undefined;
const base4cb = () => (base4cbScript ??= scriptAt(BASE_4CB, "qa4cb-base-"));

describe.concurrent("pilot history: bootstrap-check [merge-gate] after the rename (task 4cb AC6)", { timeout: TEST_TIMEOUT }, () => {
  it("AC6: required check merge-gate from app_id 15368 -> the existing FAIL line; its fix line also says no workflow job posts merge-gate", async ({ expect }) => {
    const r = await bootstrap({ ...GOOD, checks: requiredChecks(15368) });
    expect(mgSection(r), r.stdout).toEqual([MG_FAIL, MGE_PASS]);
    const fix = fixOf(r.stdout, MG_FAIL);
    expect(fix).toHaveLength(1);
    expect(fix[0]).toMatch(P5_FIX_RE);
    expect(fix[0]).toContain("(now: GitHub Actions, app id 15368)");
    expect(fix[0].toLowerCase()).toContain(AC6_TEXT.toLowerCase());
    expectBootFail(expect, r, 1);
    expectMgCalls(expect, r.calls);
  });

  it("AC6: the 4cb sentence is only on the 15368 fix line (any source, other app id: fix lines as at 2ba244c)", async ({ expect }) => {
    for (const sc of [{ ...GOOD, checks: requiredChecks(null) }, { ...GOOD, mgVar: mgVar("654321") }]) {
      const [a, b] = await Promise.all([bootstrap(sc), bootstrap(sc, [], {}, base4cb())]);
      expect(fixOf(a.stdout, MG_FAIL)).toEqual(fixOf(b.stdout, MG_FAIL).map(to4ia));
      expect(a.stdout).not.toContain(AC6_TEXT);
    }
  });

  // The 6 scenarios of 4ca AC20 (the "existing lines unchanged" set), now against the 4cb base: the whole output,
  // [merge-gate] section and summary included, and the exit code.
  const SCENARIOS_4CB: [string, GhScenario | "no-gh", string[], Record<string, string>, boolean][] = [
    ["GOOD", GOOD, [], {}, false],
    ["--offline", GOOD, ["--offline"], {}, false],
    ["gh missing", "no-gh", [], {}, false],
    ["production 404", { ...GOOD, env: E404 }, [], {}, false],
    ["S19 accepted risk (decision open)", FINDINGS, [], DEC_FILE, false],
    ["merge-gate all FAIL (15368 pin, environment 404)", { ...GOOD, checks: requiredChecks(15368), mgEnv: E404 }, [], {}, true],
  ];
  for (const [label, sc, args, files, pinned15368] of SCENARIOS_4CB) {
    it(`AC6: every line, its order and the exit code identical to ${BASE_4CB} (${label})`, async ({ expect }) => {
      const [a, b] = await Promise.all([bootstrap(sc, args, files), bootstrap(sc, args, files, base4cb())]);
      expect(a.code, a.stdout).toBe(b.code);
      const oldLines = outLines(b.stdout).map(to4ia);
      const newLines = withoutSettings(a.stdout);
      expect(newLines.length, a.stdout).toBe(oldLines.length);
      // The fix line right under the 15368 FAIL line is the only one allowed to differ.
      const failAt = oldLines.indexOf(MG_FAIL);
      const fixAt = pinned15368 ? oldLines.findIndex((l, k) => k > failAt && l.trimStart().startsWith("fix: ")) : -1;
      if (pinned15368) {
        expect(failAt).toBeGreaterThan(0);
        expect(newLines[failAt]).toBe(MG_FAIL);
        expect(newLines[fixAt]).not.toBe(oldLines[fixAt]);
        expect(newLines[fixAt].startsWith(oldLines[fixAt].replace(/\s+$/, ""))).toBe(true);
        expect(newLines[fixAt]).toContain(AC6_TEXT);
      }
      const sumAt = oldLines.findIndex((l) => l.startsWith("bootstrap-check: "));
      for (let k = 0; k < oldLines.length; k++) if (k !== fixAt && k !== sumAt) expect(newLines[k], `line ${k + 1}`).toBe(oldLines[k]);
      expect(summary(a.stdout)).toBe(summaryPlusSettings(summary(b.stdout), a.stdout));
    });
  }
});

// =====================================================================================================
// Task 4d AC35 with the pilot's own decision file (the framework tests use an inline copy of its text)
// =====================================================================================================
describe.concurrent("pilot history: the S19 decision file of this repository", { timeout: TEST_TIMEOUT }, () => {
  it("AC35: the real decision file gives the same output as the inline copy, and only mentions its close line in backticks", async ({ expect }) => {
    const real = readFileSync(join(ROOT, "tasks", "decisions", DEC_NAME), "utf8");
    expect(real.replace(/\r\n/g, "\n")).toContain(CLOSE_LINE);
    expect(real.replace(/\r\n/g, "\n").split("\n")).not.toContain(CLOSE_LINE);
    const [a, b] = await Promise.all([bootstrap(FINDINGS, [], { [DEC_PATH]: real }), bootstrap(FINDINGS, [], DEC_FILE)]);
    expect(a.stdout).toContain("  RISK  ");
    expect(a.stdout).toBe(b.stdout);
    expect(a.code).toBe(b.code);
  });
});
