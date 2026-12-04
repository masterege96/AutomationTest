# Decision: the template's `auth.json` keeps 10 Supabase CLI defaults as `expected` (F16, for now)

- **Date:** 2026-12-04 (19:31 UTC)
- **Task:** 4i, slice 4ib-2 (AC-F16; code review `specs/4ib2/review.md` finding 5)
- **Who:** the person, on a decision card in the project thread ("Accept for now, record it").
- **Source:** the project thread; the decision card's options as the orchestrator posted them.

## Decision

1. In `templates/template-repo/supabase/production/auth.json` (exported as the template's
   `supabase/production/auth.json`), 10 of the 16 managed keys keep `expected` = the Supabase CLI 3.2.0 `config.toml`
   defaults. They were not read from a new hosted Supabase project. Their `source` says so ("not yet read from a new
   hosted project: the first check run confirms").
2. `mailer_autoconfirm` cites the Supabase docs page as it reads now, without a "read <date>" note of a new project.
3. This is a deviation from AC-F16 ("a public doc URL or 'new project, read <date>'"), accepted for now. `target`
   values, the `managed` keys and `ALLOWED_KEYS` are unchanged.

## Why

A wrong `expected` value fails closed: `prod-auth.mjs` answers REFUSED on the customer's first check and changes
nothing; the template README ("Production auth settings") tells them to record what production shows in a
`tasks/decisions/` file through a PR. No `target` is ever weakened to make a check pass.

## Alternatives

- Make a throwaway hosted Supabase project once, read the 16 values, cite them as "new project, read <date>", then
  delete the project. Not done now: it needs the person's Supabase account and a token, and gains little while a
  wrong value already fails closed.

## Revisit

Before any sale of the template, or when a customer's first check reports REFUSED on one of these keys.
