# FLOW-600–604: unfinished batch-event-page checkpoint

This branch is **not ready for review or merge**. The user requested a push and handoff when usage remaining reached 10%; the account usage tool reported the five-hour allowance exhausted. This checkpoint push follows that explicit instruction despite incomplete verification. Do not mark any ticket Done or describe the batch as delivered.

## Latest continuation (2026-12-07)

The user resumed autonomous work with the same 10%-remaining handoff threshold. Changes after the initial checkpoint:

- Fixed a save race: saving Event details now installs the returned event immediately before another card can open; drafts retain their original updatedAt for stale-write protection.
- Scoped the record-edit context to Event details so unrelated custom cards do not become forms with it.
- Added Operations navigation beside the back link, an Open event link on Operations, an Operations breadcrumb, and legacy removed-card `?tab=` redirects. Operations no longer has the Event Cards menu. Its fallback back link goes to Production.
- Updated more lead, inventory, pull-list, nested-layout and card-edit regressions to the correct page. Pull-list tests now explicitly hide lists where exclusion is the subject; default visibility is all three lists.
- Added tests for second-viewer glance persistence, salesperson search/assignment/unassignment/audit, Payment opening a hidden card, readiness task deadlines and response lifecycle, Drinks active-proposal choices, and one-time layout reset. The DB tests are authored for CI and have NOT run locally.
- Structured active proposal documents now determine Drinks visibility without falling back to stale event drinks when their package list is empty. Staff glance shows assigned slots out of total slots. Readiness dates include weekday.
- Rewrote the contradictory Inventory and Production feature notes.

Two `npm run verify` runs passed during this continuation, including the affected frontend/Worker tests. The third verify also PASSED, including docs links, manifest, ESLint, both typechecks and affected frontend/Worker Vitest. It completed just as usage reached 9% remaining. The chained verify:e2e selected 83 spec files and began its build, then was stopped for handoff before a browser result. The final code therefore has a passing verify run but no passing verify:e2e run. No PR is open and no AC checklist is signed off.

Remaining priorities are browser failures and the print sweep, final visual inspection, Operations cleanup/access review, and verification of the newly added DB tests in CI. The original task list below includes items partially addressed above: do not redo them blindly. In particular, check the readiness browser test's editor remount/filter state, layout tests that exercise old page-wide Edit, and unconnected-looking baseline failures before changing assertions. The Operations layout still contains full Event facts/notes and some unused renderers, and its nav ownership is still Events Overview even though Production links to it.

## Resume

- Branch: `codex/FLOW-600-event-page`; base: `6e0f9ba5` from `origin/main`.
- Read `AGENTS.md` and `docs/agents-workflow.md`. Work in the Codex checkout only. No PR exists at checkpoint time; do not merge.
- Re-fetch Jira `project = FLOW AND labels = batch-event-page ORDER BY key` with descriptions, comments, labels and links. FLOW-600 through FLOW-604 are the batch. FLOW-580 and FLOW-587 were Done. No unanswered questions were in the ticket descriptions.
- User decisions: add an event-specific **Operations page under Events › Production** for removed tools; automatic readiness questions use **their related task's deadline**. Checks without a related task deadline remain undated; manual questions have an optional due date. The user authorized installation of a disposable local PostgreSQL instance.
- No Jira records/statuses have been changed. Read the flow-tickets authoring instructions before any Jira mutation.

## Implemented so far

- Up-to-six ordered At a glance fields saved in the page layout, with an editor Content panel and server schema validation.
- Event header Status/Cards/Documents; new two-column Event layout, card-scoped editing, rail cards, and defaults. Documents replaces the old row on the main Event page.
- `/events/:id/operations` retains tools removed from Event: lead details, planning, inventory holds/requests/needs, tasks, timeline, trucks, closeout, files, history and BEO generation. Production links to it. Operations also retains full Event facts and notes so extended fields remain editable.
- Salesperson name/initials and searchable assignment/unassignment; proposal rows reuse the name component.
- Shared readiness rows, counts, inline answers/dismissals, reopening and manual questions. New readiness_questions table; task-based checks obtain task dueAt.
- Migrations `0136_lovely_vulture.sql` (table) and `0137_flow_601_reset_event_layout.sql` (deletes saved `events.detail` layouts once; renumbered after merging main). Snapshot pruning removed 0134's snapshot normally.
- Drinks defaults based on active proposal/drinks data, with explicit event choices winning.
- Partial feature docs and regression updates. Generated wording/layout manifest refreshed before checkpoint.

## Verification evidence and caveats

- Earlier targeted tests: 34 passed across readiness-questions, salesperson, event-hub-ui, event-detail-blocks and live-edit-keys.
- Latest completed `npm run verify`: both typechecks, changed-file ESLint, docs links, manifest and Worker tests passed. Frontend: 201 files passed, one failed; 1597 tests passed, one timed out. The timeout was `tests/core/lint-rules.test.ts` at 5000ms while browser verification also ran. Do not assume a flake without rerunning sequentially.
- Additional edits were made after that run, so it does **not** verify the final checkpoint.
- `npm run verify:e2e` successfully connected to the new Postgres, built Vite and started 403 tests across 81 files, one worker. It was deliberately stopped at the usage handoff after about 350 tests, with numerous failures. The build/specs were loaded before several later fixes; rerun current files before interpreting old failures.
- Local logs: use `git rev-parse --git-common-dir`/`git rev-parse --git-dir`; logs are under the worktree git directory's `flowbase-verify/`, notably `playwright-desktop.log` and `Vitest-frontend-related-to-76-files.log`. Playwright `test-results/` contains failure context/screenshots. No browser test result is claimed as passing for the batch.
- Main failure groups: event-hub, readiness batch, event-warnings, planning-follow-ups, production-trucks, pull-associated/pull-list, card-fold-setting, card-grid/card-parts, edit-draft/edit-every-card, editor-selection, fields, layout-coverage/deletion/event-tabs/every-screen/spacing, multi-select and page-grid-editor/render checks. Some unrelated-looking failures need triage rather than weakened assertions.
- `git diff --check` passed immediately before checkpoint. Do not run standalone full-suite, DB-suite or build commands locally; use repository verification scripts.

## Highest-priority remaining work

1. Audit implementation against every Jira AC. Operations is a large adapted copy of old event-detail; remove irrelevant dead renderers and its misleading Cards menu, verify route/header/breadcrumb/navigation and all permissions. Main Event no longer renders removed tools, but legacy `?tab=...` links and redirect routes still need to land on Operations where appropriate. Preserve archived/lead warnings and access to all old functionality.
2. Finish stale-test sweep, especially `tests/e2e/leads`, `events/event-warnings`, `production-trucks`, and `settings/layout-event-tabs`, record editing and editor tests. A broad replacement moved every test in planning-follow-ups to Operations: only planning belongs there; pull-list/menu tests need the main Event route. Card-grid route replacements may have missed local variable names. Tests expecting global Event Edit must be redesigned for card-scoped editing or intentionally exercise Operations.
3. Verify actual layout at 1280×800 with editor docked and expectNoCrowding. Check rail width, order, bottom stretching, small screens and saved layouts. Latest batch glance/layout tests appeared to pass in the interrupted browser run, but readiness failed. Its Production URL was subsequently corrected to `/#/production`; verify response author fixture name and editor remount state. Check default-fold and narrow rail controls.
4. Salesperson: add browser coverage for eligible search/assign/Unassign, persistence and audit history; ensure directory permissions and cached data yield names for all allowed viewers. Check immediate assignment cannot be overwritten by another open card's stale draft.
5. Readiness: add database/API coverage (CI only) for task deadline mapping, asker/answer names, manual ask, answer validation, dismiss/reopen, stale signatures and permissions. Add end-to-end coverage on both screens. Cancel buttons were explicitly set to type=button just before checkpoint. Check notification behavior remains unchanged. Consider weekday in the due label.
6. Drinks: add coverage for no active proposal, active bar package, removal and explicit override. Current OR of proposal document drinks and event_drinks may use stale event data; determine correct current source. Check stored company defaults from prior versions, not just schema defaults.
7. Complete Documents Payment unfold/scroll test, BEO/active-proposal navigation, missing/hidden choices; ensure async loading does not present an empty menu incorrectly. Check record print sweep (FLOW-604), retained print destinations and all pull lists.
8. Complete AC tests for one-time layout replacement, shared glance choice/order across a second viewer, and Event card-scoped save/cancel. Update source-scanning registrations/rename removals after any block changes and rerun `npm run live-edit:keys`.
9. Rewrite contradictory feature docs in place: core-records still describes the old four Inventory cards and old Cards defaults; calendar Production paragraph still says only open readiness questions. Do not append conflicting historical rules.
10. Run `npm run verify`, then `npm run verify:e2e` sequentially, fix all failures, commit, push, open the single batch PR with all five keys, and follow CI using `node scripts/ci-failures.mjs --pr N`. No completion/ready PR until genuinely verified.

## AC-to-test map to complete

This is a plan, not a passing-results checklist. Replace it with actual AC evidence in the PR.

| Ticket | Planned evidence | Still incomplete |
| --- | --- | --- |
| FLOW-600 | `tests/settings/glance.test.ts`, `tests/e2e/events/event-page-batch.spec.ts` | Second-viewer persistence, final visual verification |
| FLOW-601 | batch spec, event-docs, event-page/hub/detail-cards, migration/API test | Migration test, complete layout/Drinks coverage, moved-tool navigation |
| FLOW-602 | `tests/events/salesperson.test.tsx`, batch browser test | Assign/unassign/search/audit browser test |
| FLOW-603 | readiness component tests, batch browser test, production-alerts DB tests | Backend additions and complete two-screen browser checks |
| FLOW-604 | batch header test plus existing print specs and a record-page sweep | Full retained/removed print coverage |

## Local database setup

PostgreSQL 17.12 portable binaries were downloaded from the official EDB link and verified against SHA256 `6ae2465747d38647b156ad2465b16a3e463e88e4b22bd8e154333144c7b04ef4`.

- Machine-local installation: `$env:USERPROFILE\.codex\tools\postgresql-17`.
- Binaries: `pgsql\bin`; data: `data-flowbase`; log: `flowbase.log`.
- Listening only on 127.0.0.1:5432, dedicated disposable `flowbase_ci` database, local role `flowbase`, trust authentication. No production or existing database was touched.
- Verification: `$env:DATABASE_URL='postgres://flowbase:flowbase@127.0.0.1:5432/flowbase_ci'; npm run verify:e2e`.
- PostgreSQL was restarted during the continuation with hidden `Start-Process pg_ctl` without `-Wait`; pg_isready confirmed 127.0.0.1:5432 accepts connections. It is left running. No verification processes remain after handoff; prior command session IDs are obsolete. Use pg_ctl stop/start normally.
- No database credentials or binaries were added to the repository. All fixtures are synthetic.
