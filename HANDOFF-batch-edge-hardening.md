# Batch edge hardening handoff

User asked to implement batch-edge-hardening and, at 10% usage remaining, push to GitHub and hand off to another agent. Do not merge.

## Checkout and branch
- Checkout: C:/Coding-Projects/Flowbase-Repo/Flowbase-Codex
- Branch: codex/FLOW-640-edge-hardening
- Commit: 39670c52 (FLOW-640, FLOW-641: Harden browser responses and public intake)
- Base: origin/main 7d1af191 at start. Existing main CI was green when checked. GitHub issue #220 is stale relative to the green main run; do not change its status.
- PR body draft (local): C:/Coding-Projects/Flowbase-Repo/batch-edge-hardening-pr.md. Its validation paragraph must be updated: verify failed, not running.
- Read AGENTS.md and docs/agents-workflow.md before work. Current workflow forbids local Playwright, DB tests and direct builds. Run npm run verify before every push; CI runs browser/DB specs. Do not reset, rebase, force-push or merge.

## Implemented
FLOW-640: global Worker security headers; all static assets pass through Worker; retained cache rules; inquiry-only framing exemption; HSTS only acecrm.cloud; dynamic Auth/storage/Sentry origins; local Excalidraw font bundling; PDF.js evaluation disabled; shared CSP failure fixture and framing/editor browser tests.
FLOW-641: runtime public Turnstile config, external inquiry script, server verification before receipt storage, no stored verification tokens, atomic receipt counting/store/outbox with per-source advisory transaction lock, independent collector/usage tokens with fallback and rotation, collector and ops-template updates, disabled Cloudflare invocation logs with cited evidence.

## Tests and verification
- Final npm run verify FAILED: all static checks and full frontend suite passed; Worker suite has 838 passing, 8 skipped and 5 failing tests, all tests/worker/check-health.test.ts. Child process expected exit 1 but gets 3221226505. Preserving SystemRoot did NOT fix the suite. Node installed here is 24.15.0; repo requires 22.23.4. Reproduce using the required Node version, or diagnose process.exit(1) after fetch on Windows. Do not weaken assertions. The earlier standalone reproduction used an invalid-port URL and therefore did not reproduce the actual HTTP-response failure.
- Previous full frontend suite passed; previous Worker run had only existing Windows child-process health-check failures. SystemRoot preservation fixes startup with a minimal environment, but the HTTP-response failure persists; this portability edit is committed and may be retained or refined.
- Existing CSS source-scanning test normalized CRLF to LF for Windows.
- New DB tests use max:10 connections and assert both per-sender and source-wide limits plus receipt/job counts. DB tests are CI-only.
- Browser tests include a real Cloudflare documented always-pass Turnstile widget; the pending-challenge case mocks only the external script. Existing unconfigured tests remain. Browser tests are CI-only.
- All ordinary app browser test entry points now use tests/e2e/security-fixture.ts. The framing test intentionally uses a separate context to assert the expected denial.

## Next actions
1. This is an unfinished checkpoint pushed at the user-requested 10% usage threshold despite the known verification failures. No PR was opened. Fix verification first, then open one ready-for-review batch PR with both FLOW-640 and FLOW-641 in its title.
2. Watch gh pr checks. For failures use node scripts/ci-failures.mjs --pr <number>; do not dump entire job logs. Fix, commit, npm run verify, push. Maximum five CI fix attempts.
3. Check CSP failures carefully, especially Excalidraw fonts, PDF blob/data previews, offline service worker and the live editor. New font assets are emitted by vite.config.ts; diagrams set EXCALIDRAW_ASSET_PATH only in production builds. No unsafe-eval or inline scripts are permitted.
4. The browser and Worker Sentry DSNs currently need the same ingest origin (policy reads SENTRY_DSN); confirm the production setup/manual Sentry test. If their hosts differ, support the actual browser origin without wildcarding unrelated origins.
5. Confirm deployed invocation logging is disabled and masked custom logs do not persist token URLs. Evidence: https://developers.cloudflare.com/workers/observability/logs/workers-logs/#invocation-logs . Historical logs are not erased; rotate token in FLOW-659.
6. Production manual checks: Google OAuth, realtime, upload/download, PDF preview, rich text/diagram editor, Sentry delivery, cross-origin framing, curl headers, and live inquiry after setting Turnstile keys. The public inquiry has no Admin editor; its crowding test runs standalone at 1280x800.
7. Update PR validation text after CI. Jira statuses are automation-owned; do not transition them. No follow-up Jira tickets were created: all batch functionality is implemented, awaiting verification.

## Checkpoint status
The primary usage window reached 90% used (10% remaining). Implementation is committed; verification and delivery are unfinished. No CI fix attempts yet and no PR yet. Push this branch checkpoint only; do not merge or mark tickets Done.
