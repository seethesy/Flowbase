# Checking manual issues

Where to look for evidence that a manual step happened, from a cloud session or Claude Code. "Can't read" means: write the developer a one-minute check instead.

## Reference

| Item | Value |
| --- | --- |
| Production Supabase project | `flowbase-prod`, ref `lfsznrmrzxiohzydetbd` |
| Dev Supabase project | `flowbase-dev`, ref `qlnjdckcrawrcgcoecpl` |
| Cloudflare account | `198f242b0d80d010bf3ba7a2b2b351c2`, Worker `flowbase`, production at `https://acecrm.cloud` |
| Ops repo | `seethesy/flowbase-ops` (private): `.github/workflows/backup.yml`, `collector.yml` |
| Ops templates | `ops-templates/backup.yml`, `ops-templates/collector.yml` in Flowbase; their `ref:` is 40 zeros until the developer pins a SHA |
| Secret names | Worker: `worker/bindings.ts`. Ops: `docs/restore.md` (backup), `collector/README.md` (collector) |

## GitHub (`gh api`)

| What | Command | Notes |
| --- | --- | --- |
| Secret scanning, push protection, Dependabot security updates | `gh api repos/seethesy/Flowbase --jq .security_and_analysis` | Dependabot *alerts* endpoint is refused by the cloud proxy |
| Rulesets | `gh api repos/seethesy/Flowbase/rulesets`, then `.../rulesets/<id>` | Check `target` (`branch` or `tag`) and `conditions.ref_name.include` (`refs/heads/…` vs `refs/tags/…`) |
| Tags | `gh api repos/seethesy/Flowbase/git/matching-refs/tags/ops` | `ops-v1` should be gone once the ops repo runs pinned commits |
| What the ops repo runs | `gh api repos/seethesy/flowbase-ops/contents/.github/workflows/<file> --jq .content \| base64 -d \| grep -n "ref:\|secrets\."` | `ref: ops-v1` = old setup; a 40-character SHA = pinned. The secret names it reads show which setup is installed |
| Ops runs | `gh api "repos/seethesy/flowbase-ops/actions/runs?per_page=10" --jq '.workflow_runs[] \| "\(.name) \(.event) \(.conclusion) \(.created_at)"'` | Ops secret names and values are refused by the cloud proxy: can't read |
| Ops commits | `gh api "repos/seethesy/flowbase-ops/commits?per_page=8"` | When the workflows were last changed |
| Developer's commit email | `gh api "repos/seethesy/Flowbase/commits?author=seethesy&per_page=5" --jq '.[].commit.author.email'` | `…@users.noreply.github.com` = private email on |
| Commit to pin for ops | `for s in $(git log origin/main --first-parent --format=%H -5); do echo "$s $(gh api repos/seethesy/Flowbase/commits/$s/check-runs?per_page=100 --jq '[.check_runs[]\|select(.name=="ci-ok")\|"\(.name)=\(.conclusion)"]\|join(",")')"; done` | Newest with `ci-ok=success`. Then follow `docs/restore.md`, "Update the scripts the ops repo runs", step 1, for what changed |

## Supabase (MCP)

| What | Tool | Notes |
| --- | --- | --- |
| Security settings | `get_advisors` (security) on `lfsznrmrzxiohzydetbd` | WARN `auth_leaked_password_protection` = leaked-password protection off. The ~130 INFO "RLS Enabled No Policy" rows are expected (only the Worker reads the tables) |
| Invite emails, sign-in | `query_logs`, source `auth_logs`, `event_message like '%/invite%'` | 24-hour windows only; look for `status":200` vs `535 "Invalid username"` or `email_exists` |
| Data in tables (backup runs, receipts, calendar connections) | `execute_sql` | Refused on production by the session's safety rules: don't retry. Ask the developer to look at the screen that shows it |
| Realtime public access, SMTP settings, buckets, S3 keys | none | Can't read: dashboard check |

## Live site (public pages)

The cloud proxy blocks `acecrm.cloud`; open these in the built-in browser on the developer's computer when it is linked, else ask the developer.

| Page | Shows |
| --- | --- |
| `https://acecrm.cloud/api/health` | `database`, `jobs` (the health check) |
| `https://acecrm.cloud/api/ingest/website/config` | `enabled:true` and a `siteKey` once both Turnstile secrets are set |

Signed-in screens (for the developer's checks, not for the agent): Settings → **Connections** (`/settings?view=connections`, Admin) shows the System status card (web address, database, background jobs, **Nightly backup**, **Restore check**, **Email**) and each connection (DocuSign, Square, Eventbrite, Bark, Eventective, ZoomInfo, **Gmail lead mailbox**) with its last activity. Initials (top right) → **Manage users** lists Pending invites with **Resend invite**. **Calendar** shows **Connect Google Calendar** only when the calendar secrets exist.

## Linear

- Status, completion time and relations: `get_issue` with `fields`.
- Whether the GitHub app moves issues: `stateHistory` of an issue from a recently merged PR should show In Review then Done at the merge time.
- Code issues a manual issue depends on: Done = merged to `main` (workflow §2).

## Can't be read from a cloud session

Worker secret names and values (`npx wrangler secret list --env production` on the developer's PC), ops secret names, Cloudflare (R2 locks, tokens, Turnstile, Workers Builds variables), Google Cloud (APIs, clients, consent screen), Sentry, uptime monitors, Thumbtack, Square, Resend, Jira automation, the developer's local Claude Code and Codex setup. For each, write the exact page and what to look for.
