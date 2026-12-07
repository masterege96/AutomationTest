# Changelog

Framework changes in each template version. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). `TEMPLATE_VERSION` names the version and the source
commit this copy was exported from.

## [Unreleased]

## [0.1.1] - 2026-12-07

### Added

- Claude Code plugin: this repository is a plugin marketplace with the plugin `agent-team`; every role loads as
  `/agent-team:<role>` (README, "Roles in Claude Code (plugin)"). Role files start with `name` / `description`
  frontmatter; `.claude-plugin/**` is a protected path.
- `scripts/check-rls.mjs`: static RLS self-check for db-architect and db-builder (RLS, a policy and an explicit grant
  or revoke for every table in an exposed schema).
- README "What the checks can't catch": one or more concrete limits per gate.

### Changed

- README step 7: a public repo needs a repository Actions policy that allows `pull_request_target` for
  `.github/workflows/gate.yml` only (GitHub blocks the event in public repos since 2026-12-02); ask the organization
  owner if an organization policy forbids it.
- `gate.yml`: the post-fetch check also fails on any `include.*` / `includeIf.*` key in the repository's git config.
- `bootstrap-check.sh`: a readable repository answer without a User or Organization owner says "unexpected owner
  type".

## [0.1.0] - 2026-12-07

### Added

- First release: roles, rules, orchestrator, task templates, merge gate (`gate.yml` with your own GitHub App), CI
  (`verify`, `db-check`, `secrets`), drift check, `bootstrap-new-project.sh` and `bootstrap-check.sh`.
- Private repositories: the gate fetches the PR head with the job's own read-only token (checked live on a private
  copy on 2026-12-07).
