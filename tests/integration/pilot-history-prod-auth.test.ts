// Pilot-only (task 4ia AC-A4, AC-A7): the prod-auth.test.ts checks on what task 4f's branch changed (AC1 second half,
// AC27, AC28). They compared the current branch with origin/main, so any later branch that added a migration, a DB
// test or a config.toml change failed them (AC-A7). They now check task 4f's own change: its squash merge 2fe2656 on
// main against its parent 5e60e33. Needs this repository's history, so this file is never part of the template.
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const BASE_4F = "5e60e33";
const MERGE_4F = "2fe2656";
function git(args: string[]): { code: number | null; stdout: string } {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", timeout: 30_000 });
  return { code: r.status, stdout: r.stdout ?? "" };
}
const diff4f = () =>
  git(["diff", "--name-status", "--no-renames", BASE_4F, MERGE_4F])
    .stdout.split("\n")
    .filter(Boolean)
    .map((l) => l.split("\t") as [string, string]);

describe("pilot history: task 4f's own change (2fe2656 against 5e60e33)", () => {
  it("the two commits are in the history, and 5e60e33 is 2fe2656's parent", () => {
    expect(git(["rev-parse", "--verify", `${MERGE_4F}^`]).stdout.trim().startsWith(BASE_4F)).toBe(true);
  });

  it("AC1: task 4f added auth.json and changed no migration, DB test, seed or config.toml", () => {
    const diff = diff4f();
    expect(diff.length).toBeGreaterThan(0);
    expect(diff).toContainEqual(["A", "supabase/production/auth.json"]);
    for (const [status, path] of diff) {
      expect(path, `${status} ${path}`).not.toMatch(/^supabase\/(migrations|tests)\//);
      expect(path).not.toBe("supabase/seed.sql");
      expect(path).not.toBe("supabase/config.toml");
      if (path === "supabase/production/auth.json") expect(status).toBe("A");
    }
  });

  it("AC27: task 4f changed only rule 4 and the auth row in rules/database-and-deploy.md", () => {
    const d = git(["diff", "--no-color", "--unified=0", BASE_4F, MERGE_4F, "--", "rules/database-and-deploy.md"]).stdout.split("\n");
    const removed = d.filter((l) => l.startsWith("-") && !l.startsWith("---"));
    const added = d.filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    const prefixes = ["| 4 |", "| Auth emails, rate limits, CAPTCHA |"];
    expect(removed.map((l) => prefixes.findIndex((p) => l.slice(1).startsWith(p)))).toEqual([0, 1]);
    expect(added.map((l) => prefixes.findIndex((p) => l.slice(1).startsWith(p)))).toEqual([0, 1]);
  });

  it("AC28: task 4f left tests/integration/auth-config.test.ts unchanged", () => {
    expect(diff4f().filter(([, f]) => f === "tests/integration/auth-config.test.ts")).toEqual([]);
  });
});
