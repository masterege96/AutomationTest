// Task 4ie (slice 4ie-2): the Claude Code plugin (AC-F1, AC-F2, AC-F5). Static checks only: the plugin is this
// repository's root, its manifests are in .claude-plugin/, and it ships the role files as prompts and nothing else.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
const plugin = JSON.parse(read(".claude-plugin/plugin.json"));
const market = JSON.parse(read(".claude-plugin/marketplace.json"));
// In this framework's source repo the export's manifest exists; in a copy made from the template, TEMPLATE_VERSION does.
const MANIFEST = "scripts/template/manifest.txt";
const IN_SOURCE = existsSync(join(ROOT, MANIFEST));
const ROLES = tracked
  .filter((p) => /^roles\/[^/]+\.md$/.test(p) && p !== "roles/README.md")
  .sort();

describe("plugin manifests (AC-F1, AC-F5)", () => {
  it("plugin.json has only descriptive keys and commands: no hooks, MCP or LSP servers, agents, skills paths, etc.", () => {
    expect(Object.keys(plugin).sort()).toEqual(["author", "commands", "description", "name", "version"]);
    expect(plugin.name).toBe("agent-team");
    expect(Object.keys(plugin.author)).toEqual(["name"]);
  });

  it("commands are exactly the role files (every roles/*.md but README.md), as ./ paths", () => {
    expect(ROLES.length).toBeGreaterThan(0);
    expect(plugin.commands).toEqual(ROLES.map((p) => `./${p}`));
  });

  it("plugin.json's version is the template version (the export's manifest, or TEMPLATE_VERSION in a copy)", () => {
    const v = IN_SOURCE
      ? /^version (\d+\.\d+\.\d+)$/m.exec(read(MANIFEST))?.[1]
      : /^template-version (\d+\.\d+\.\d+)$/m.exec(read("TEMPLATE_VERSION"))?.[1];
    expect(v).toBeTruthy();
    expect(plugin.version).toBe(v);
  });

  it("marketplace.json lists one plugin, this repo's root, under the same name, and nothing else", () => {
    expect(Object.keys(market).sort()).toEqual(["description", "name", "owner", "plugins"]);
    expect(market.name).toBe("agent-team-framework");
    expect(Object.keys(market.owner)).toEqual(["name"]);
    expect(market.plugins).toHaveLength(1);
    expect(Object.keys(market.plugins[0]).sort()).toEqual(["description", "name", "source"]);
    expect(market.plugins[0].name).toBe(plugin.name);
    expect(market.plugins[0].source).toBe("./");
  });

  it(".claude-plugin holds the two manifests only", () => {
    expect(tracked.filter((p) => p.startsWith(".claude-plugin/")).sort()).toEqual([
      ".claude-plugin/marketplace.json",
      ".claude-plugin/plugin.json",
    ]);
  });

  // The plugin root is the repo root, so Claude Code would also load these default locations if they existed.
  it("no default plugin component exists at the root (hooks, .mcp.json, .lsp.json, agents, skills, commands, bin, ...)", () => {
    // Case-insensitive: on macOS and Windows "Hooks/" is the same folder as "hooks/".
    const DEFAULTS = [/^hooks\//i, /^\.mcp\.json$/i, /^\.lsp\.json$/i, /^agents\//i, /^skills\//i, /^commands\//i,
      /^output-styles\//i, /^monitors\//i, /^workflows\//i, /^themes\//i, /^bin\//i, /^settings\.json$/i];
    expect(tracked.filter((p) => DEFAULTS.some((re) => re.test(p)))).toEqual([]);
  });

  it.runIf(IN_SOURCE)("the manifests, the roles and this test are exported unchanged (F lines)", () => {
    const manifest = read(MANIFEST).split("\n");
    for (const p of [".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", "tests/integration/plugin.test.ts", ...ROLES]) {
      expect(manifest).toContain(`F ${p}`);
    }
  });

  it(".claude-plugin is a protected path in gate-check.sh", () => {
    const spec = /^PROTECTED_SPEC=\(([^)]*)\)/m.exec(read("scripts/gate-check.sh"))?.[1] ?? "";
    expect(spec.split(/\s+/)).toContain(".claude-plugin");
  });
});

describe("roles as plugin prompts (AC-F2, AC-F5)", () => {
  it.each(ROLES)("%s starts with frontmatter of exactly name (= file name) and a one-line description", (p) => {
    const text = read(p);
    const m = /^---\n([\s\S]*?)\n---\n\n# Role: ([a-z-]+)\n/.exec(text);
    expect(m, `${p} must start with frontmatter, then "# Role: <name>"`).toBeTruthy();
    const lines = m![1].split("\n");
    const name = p.replace(/^roles\//, "").replace(/\.md$/, "");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(`name: ${name}`);
    expect(lines[1]).toMatch(/^description: "Use [^"\n]{20,300}"$/);
    expect(m![2]).toBe(name);
  });

  it.each(ROLES)("%s runs nothing when loaded: no !`command` injection, no allowed-tools, hooks or shell keys", (p) => {
    const text = read(p);
    expect(text).not.toMatch(/!`/);
    expect(text).not.toMatch(/^```!/m);
    const front = /^---\n([\s\S]*?)\n---/.exec(text)![1];
    expect(front).not.toMatch(/^(allowed-tools|hooks|shell|context|agent|model|disallowed-tools|paths):/m);
  });

  it.runIf(IN_SOURCE)("the template README documents the one-command install and how a role is loaded", () => {
    const readme = read("templates/template-repo/README.md");
    expect(readme).toContain("/plugin install agent-team --marketplace <owner>/<repo>");
    expect(readme).toContain("/agent-team:backend-dev");
  });
});
