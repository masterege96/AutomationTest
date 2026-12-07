# Task template: template maintenance (the template repository's own brief)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS (ongoing: one release PR per template version) |
| Owner role | git-release with the person |
| Branch | `release/template-<version>` |

This brief belongs to the canonical template repository only. `scripts/bootstrap-new-project.sh` removes it when you
set up a new project from the template, so your own project never carries it.

## Goal

Each new template version arrives as one pull request on a branch `release/template-<version>`. The pull request
replaces the framework files with a new export from the framework's source repository; `TEMPLATE_VERSION` names the
version and the source commit. `scripts/verify.sh` finds this brief from the branch name (`<type>/template-<name>`) and
uses the list below for its scope check.

**Allowed paths** (`tasks/**` is always allowed):

```
.claude-plugin/**
.env.example
.gitattributes
.github/**
.gitignore
.npmrc
.nvmrc
AGENTS.md
CHANGELOG.md
ORCHESTRATOR.md
PROJECT_CONTEXT.md
README.md
TEMPLATE_VERSION
app/**
eslint.config.mjs
next.config.ts
package-lock.json
package.json
playwright.config.ts
roles/**
rules/**
scripts/**
supabase/**
templates/**
tests/**
tsconfig.json
vitest.config.ts
```

## Before merging a release pull request

The person checks that the pull request's tree is the export of the named source commit (the one-line check in the
pull request body), and that `verify`, `db-check` and `secrets` are green.
