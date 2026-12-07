# Changelog

Framework changes in each template version. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). `TEMPLATE_VERSION` names the version and the source
commit this copy was exported from.

## [Unreleased]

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
