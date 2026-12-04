// Pilot-only (task 4ia AC-A4): the task-scripts tests that read this repository's own task history, moved out of
// task-scripts.test.ts without dropping an assertion: AC5 (board.sh on this repo's briefs), AC9 (lessons.sh on this
// repo's archive and lessons) and AC10 (the frozen archives against main at 5c3aa7e). They need the pilot's tasks/ and
// its git history, so this file is never part of the template.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const BASH =
  process.platform === "win32" ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash";
const script = (name: string) => join(ROOT, "scripts", name).split("\\").join("/");
const TEST_TIMEOUT = 120_000;
type Run = { code: number | null; stdout: string; stderr: string };
function run(name: "board.sh" | "lessons.sh", cwd: string, args: string[] = []): Run {
  const r = spawnSync(BASH, [script(name), ...args], { cwd, encoding: "utf8", timeout: 30_000 });
  if (r.error) throw r.error;
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
function git(args: string[]): Run {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", timeout: 30_000 });
  if (r.error) throw r.error;
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
const lines = (s: string) => s.split("\n").filter((l) => l !== "");
const HEADER = ["| Id | Title | State | Owner |", "|----|-------|-------|-------|"];
const STATES = ["BACKLOG", "SPEC_READY", "IN_PROGRESS", "IN_REVIEW", "VERIFYING", "DONE", "BLOCKED"];

describe("pilot history: scripts/board.sh on this repo", { timeout: TEST_TIMEOUT }, () => {
  it("AC5: on this repo, board.md is gone and the briefs carry its states (3c DONE per the orchestrator), exit 0", () => {
    expect(existsSync(join(ROOT, "tasks", "board.md"))).toBe(false);
    const r = run("board.sh", ROOT);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    const out = lines(r.stdout);
    expect(out.slice(0, 2)).toEqual(HEADER);
    const rows = new Map(out.slice(2).map((l) => {
      const c = l.split(" | ");
      return [c[0].replace(/^\| /, ""), c[2]] as const;
    }));
    // board.md at origin/main 5c3aa7e, word for word. DONE is final; the two VERIFYING rows may only move on to DONE.
    const done = ["0", "1", "2a", "2c", "2d", "2e"];
    for (const id of done) expect(rows.get(id), `tasks/${id}`).toBe("DONE");
    expect(["VERIFYING (the person: dashboard items 1-21, item 22 before any real user)", "DONE"]).toContain(rows.get("2b"));
    expect(["VERIFYING (the person: release checklist R1-R10 in the brief)", "DONE"]).toContain(rows.get("3"));
    expect(rows.get("3c")).toBe("DONE");
    expect(rows.has("4a")).toBe(true);
    // Every row's State starts with a valid word (exit 0 already says so; this names the row if not).
    for (const [id, state] of rows) expect(STATES, `tasks/${id}: ${state}`).toContain(state.split(/[ (]/)[0]);
  });
});

describe("pilot history: scripts/lessons.sh on this repo", { timeout: TEST_TIMEOUT }, () => {
  it("AC9: on this repo, the archive part is exactly the 14 open lessons (L16, L19, L23 closed by tasks/4a), exit 0", () => {
    const r = run("lessons.sh", ROOT);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    const out = lines(r.stdout);
    const archive = out.filter((l) => / tasks\/lessons\.md: /.test(l)).map((l) => l.split(" ")[0]);
    // Later tasks may close more archived lessons with their own Closes: lines; those drop out of the expected list.
    const closesElsewhere = new Set<string>();
    for (const d of readdirSync(join(ROOT, "tasks"))) {
      const f = join(ROOT, "tasks", d, "lessons.md");
      if (d === "4a" || !existsSync(f)) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/^[ \t]*Closes:(.*)$/gm)) for (const id of m[1].split(",")) closesElsewhere.add(id.trim());
    }
    const expected = ["L5", "L11", "L12", "L13", "L14", "L15", "L17", "L20", "L21", "L22", "L24", "L25", "L26", "L27"];
    expect(archive).toEqual(expected.filter((id) => !closesElsewhere.has(id)));
    expect(readFileSync(join(ROOT, "tasks", "4a", "lessons.md"), "utf8")).toMatch(/^Closes: L16, L19, L23$/m);
    // Archive lines come first; per-task lines (4a's own, if any) after them.
    const firstPerTask = out.findIndex((l) => /^L[^ ]+\.\d+ tasks\/[^/]+\/lessons\.md: /.test(l));
    if (firstPerTask >= 0) expect(firstPerTask).toBe(archive.length);
    const total = out.length - 1;
    expect(out.at(-1)).toBe(`lessons.sh: ${total} open (${archive.length} archive, ${total - archive.length} per-task)`);
  });
});

// The branch base named in AC5. CI checks out with fetch-depth 0 (ci.yml), so it is there; a shallow clone without it
// skips this test rather than guessing.
const BASE = "5c3aa7e";
const hasBase = git(["cat-file", "-e", `${BASE}^{commit}`]).code === 0;

describe("pilot history: frozen archives (static, git)", { timeout: TEST_TIMEOUT }, () => {
  it.skipIf(!hasBase).each([
    ["tasks/lessons.md", "# Lessons", "frozen; new entries go to tasks/<id>/lessons.md"],
    ["tasks/decisions.md", "# Decisions", "frozen; new entries go to tasks/decisions/"],
  ])("AC10: %s differs from the base only by one header line under the title", (file, title, phrase) => {
    const d = git(["diff", "--no-color", "--unified=0", BASE, "--", file]);
    expect(d.code).toBe(0);
    const body = d.stdout.split("\n");
    const added = body.filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    const removed = body.filter((l) => l.startsWith("-") && !l.startsWith("---"));
    expect(removed).toEqual([]);
    expect(added).toHaveLength(1);
    expect(added[0]).toContain(phrase);
    const now = readFileSync(join(ROOT, file), "utf8").split(/\r?\n/);
    expect(now[0]).toBe(title);
    expect(now[1]).toContain(phrase);
  });

});
