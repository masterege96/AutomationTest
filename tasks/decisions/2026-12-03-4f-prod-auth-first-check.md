# Decision: production auth settings match `supabase/production/auth.json` (first prod-auth check run)

- **Date:** 2026-12-03 (11:53 UTC)
- **Task:** 4f (live checks AC29-AC31; recorded by task 4fa)
- **Who:** the person. After PR #27 merged as `2fe2656` (11:47:42 UTC), the orchestrator stopped its Remote Control
  session on the person's PC (security condition C3). The person then made a short-lived Supabase access token, ran
  `node scripts/prod-auth.mjs --project-ref <ref>` in PowerShell on main, pasted the token at the hidden prompt, and
  sent the result block below in the project thread (11:53:26 UTC), as text and nothing else (C4).
- **Source:** the project thread. No agent saw the token, ran the script, or called production.

## Result block (as sent by the person, HTML entities decoded)

```
<!-- prod-auth.mjs result -->

- time: 2026-12-03 11:53:08 UTC
- mode: check
- result: no change
- cli_version: 3.2.0
- auth.json sha256: 440448351866
- prod-auth.mjs sha256: 78dc7ddf071e

| key | unit | before | after |
|-----|------|--------|-------|
| rate_limit_sms_sent | per hour | 30 | 30 |
| rate_limit_anonymous_users | per hour per IP | 30 | 30 |
| rate_limit_token_refresh | per 5 minutes per IP | 150 | 150 |
| rate_limit_otp | per 5 minutes per IP (sign-ups and sign-ins) | 10 | 10 |
| rate_limit_verify | per 5 minutes per IP (OTP / magic link verifications) | 5 | 5 |
| rate_limit_web3 | per 5 minutes per IP | 30 | 30 |
| password_min_length | characters | 12 | 12 |
| password_required_characters | character sets (letters and digits) | "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789" | "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789" |
| password_hibp_enabled | on/off (leaked-password check) | true | true |
| mailer_autoconfirm | on/off; false = "Confirm email" on | false | false |
| security_update_password_require_reauthentication | on/off | true | true |
| mailer_otp_exp | seconds | 900 | 900 |
| mailer_otp_length | characters | 6 | 6 |
| external_anonymous_users_enabled | on/off | false | false |
| security_manual_linking_enabled | on/off | false | false |
| external_phone_enabled | on/off | false | false |

<!-- end prod-auth.mjs result -->
```

## Decision

1. All 16 managed keys in production equal their `expected` and `target` values in `supabase/production/auth.json`;
   the check run sent no change (AC29). This also confirms the values of runs 1-3, which until now were recorded only
   "as reported" (`tasks/decisions.md`, 2026-11-25).
2. The block's sha256 prefixes match the files on main at `2fe2656`, checked by the orchestrator with `sha256sum`:
   `supabase/production/auth.json` `440448351866`, `scripts/prod-auth.mjs` `78dc7ddf071e`. So the run used the
   merged, reviewed script and values file.
3. The block holds no token, project ref, host or URL (AC30; checked by the orchestrator before committing).
4. The token was made for this run only and revoked right after it (AC31): the person wrote "revoked" in the
   project thread at 12:04:13 UTC. This is the person's report; agents can't see the token list.
5. AC32 (the first live `--apply`) stays open until a reviewed PR changes a `target`; until then the write path is
   proven only by the mocked tests AC19-AC22.
