// claude.mjs: the engine adapter for the Claude Code CLI (task 6c; threat model specs/6c E1-E4). Loaded by
// scripts/lib/runner.mjs, never run on its own. An adapter says how ONE engine step runs inside the runner's Docker
// container; the runner builds and checks the container (mounts, user, network, limits) itself, so an adapter can't
// widen it. Contract (every adapter, 6f's included):
//   name       the adapter's name (= its file name without .mjs)
//   isolated   must be "docker": the runner refuses any other value (I4, E4); there is no host mode
//   env()      the container's extra environment: fixed names and plain values only, never a secret (I3). The runner
//              refuses a name holding TOKEN, KEY or SECRET and any value outside [A-Za-z0-9/:._,-]
//   models     the engine's model for each tier the runner picks: { small, default, strong }, each a plain name
//              ([a-z0-9][a-z0-9.-]*). The runner's dispatcher rules (runner.mjs modelFor) choose a tier per step; a
//              brief's Model row may name a tier or one of these names (the allow-list), nothing else
//   args(o)    the arguments after the image name; o is { budget, model } (model: one of models' values). The
//              image's entrypoint (entrypoint.sh) reads the token from the read-only file /run/secrets/claude into the
//              engine's own environment and the prompt from /in/prompt.md
//   parse(out, exit)  the engine's stdout and exit code -> { code: 0 | 1, cost: <finite number >= 0>, text: <string> }.
//              Engine output is untrusted: only these three values leave the adapter (P2), and text is read only by
//              the gate steps' fixed verdict pattern.
export const name = "claude";
export const isolated = "docker";
// Claude Code CLI aliases (`--model <alias>`), never dated model ids: the CLI maps each alias to its current model
export const models = Object.freeze({ small: "haiku", default: "sonnet", strong: "opus" });

export function env(o) {
  return {
    HOME: "/home/agent",
    DISABLE_AUTOUPDATER: "1", // E2: the CLI version is the image's
    DISABLE_TELEMETRY: "1",
    DISABLE_ERROR_REPORTING: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    HTTPS_PROXY: o.proxy, // I5: the only way out of the internal network
    HTTP_PROXY: o.proxy,
  };
}

// o: { budget, model } (budget: US dollars this step may spend; the runner's cap per run is checked again after each
// step, E3. model: one of `models`' values, chosen by the runner)
export function args(o) {
  if (!Object.values(models).includes(o.model)) throw new Error("claude adapter: the model is not one of its aliases");
  return [
    "-p", "--output-format", "json",
    "--max-budget-usd", String(o.budget),
    "--model", o.model,
    "--setting-sources", "user", // never the app repo's .claude/settings.json (hooks, permissions); the image's managed settings always apply
    "--no-session-persistence",
    "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', // E1: no MCP server, whatever the repo's .mcp.json says
    "--dangerously-skip-permissions", // only inside the container (I4); the container is the boundary, not these rules
  ];
}

// `claude -p --output-format json` prints one JSON object: {type: "result", subtype, is_error, total_cost_usd, result}
export function parse(out, exit) {
  let j = null;
  const lines = String(out).split(/\r?\n/).filter((l) => l.trim() !== "");
  for (const l of [String(out).trim(), lines[lines.length - 1] || ""]) {
    try { j = JSON.parse(l); break; } catch { j = null; }
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { code: 1, cost: 0, text: "", why: "the engine's answer is not JSON" };
  const cost = j.total_cost_usd;
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0 || cost > 1e6) return { code: 1, cost: 0, text: "", why: "the engine's cost is not a number from 0 up" };
  const okRun = exit === 0 && j.type === "result" && j.subtype === "success" && j.is_error === false;
  const text = typeof j.result === "string" ? j.result.slice(0, 200_000) : "";
  return okRun ? { code: 0, cost, text } : { code: 1, cost, text: "", why: `the engine did not finish its work (exit ${Number.isInteger(exit) ? exit : "?"})` };
}
