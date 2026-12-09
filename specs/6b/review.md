Result: APPROVE

## Fix review (14540e9, branch fix/6b-os-env)

Diff `origin/main..14540e9`: in both wrappers, `unset "$v"` becomes `export -n "$v"` in the allow-list loop, the
comment is updated, a test is added to gate-app-token.test.ts, and the orchestrator added a note to the brief.

Correctness (checked with bash 5.2, set -uo pipefail):
- `export -n` takes the name out of node's environment and keeps the shell's value. Planted OS, KEY, KEY_SET, HERE,
  REPO_RE, BASH, SHELLOPTS and BASHOPTS (the last two are readonly) all exit 0, none reaches `env`, and `$OS`/`$BASH`
  keep their values. The old `unset` would also have broken on an exported `BASH`.
- Names that are not valid identifiers (Windows `ProgramFiles(x86)`, `CommonProgramFiles(x86)`, `=C:`) are never
  listed by `compgen -e`, so `export -n` never runs on them and nothing fails under set -u. They do still reach node,
  exactly as they did with `unset`. This is harmless: node, git and gh read no such names, and none can be NODE_* or
  GIT_*. Also, the script has no `set -e`, so a failed `export -n` could never abort it.
- No other line can break this way. After the loop the only expansions are HERE, OS, KEY_SET, KEY, BASH and the
  arguments. All of them are set by the script or by bash itself, and `export -n` keeps them.

Tests: gate-app-token 24/24 and onboard-customer 19/19 pass. Mutation: with origin/main's gate-app.sh, the new test
fails at runtime ("line 64: HERE: unbound variable"), not only at the source grep.

Nits (no change required):
1. `scripts/gate-app.sh:49`, `scripts/onboard-customer.sh:41` (devops-cicd): "Every other exported variable is taken
   out" overstates it. Names that aren't identifiers (e.g. `ProgramFiles(x86)`) pass through. Worth adding one
   clause when this is next touched.
2. `tests/integration/gate-app-token.test.ts` (qa-test): only the source grep covers onboard-customer.sh, with no
   runtime case for it. `(await import("node:fs")).readFileSync` and `spawnSync("mkdir")` could use the already
   imported `readFileSync` and `mkdirSync`.

Earlier rounds: round 2 review of PR 53 (merged as 6b764b0), `git show 6b764b0:specs/6b/review.md`.
