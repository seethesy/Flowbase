# Flowbase Agent Workflow

Single source of truth for Claude Code and Codex when implementing Jira tickets and when creating or updating Jira items. Follow it exactly. Only a direct instruction from the developer in the current session overrides it.

## 1. Reference

| Item | Value |
|---|---|
| Repo | `github.com/seethesy/Flowbase`, default branch `main` |
| Jira site | `sybertechlabs.atlassian.net` (cloudId `2e465ee7-f0e8-493c-8e68-9e7a7649088b`) |
| Jira project | `FLOW` |
| Developer's Jira accountId | `712020:7101d867-639d-4ae5-a53d-d1e08e4bd946` |
| Statuses | To Do, In Progress, Done |
| Issue types | Epic, Story, Task, Bug (never Subtask) |
| Repo visibility | **Public** (ADR-27). Everything you commit or write in a PR is public. |
| Real business data | Private data repo `seethesy/Flowbase-Data`, cloned at `C:\Coding-Projects\Flowbase-Repo\Flowbase-Data`. Read-only for agents (ADR-27). |

| Agent | Worktree | Base branch | Ticket branch prefix |
|---|---|---|---|
| Claude Code | `Flowbase-Claude` | `Flowbase-Claude` | `claude/` |
| Codex | `Flowbase-Codex` | `Flowbase-Codex` | `codex/` |

Worktrees sit beside the main checkout in `C:\Coding-Projects\Flowbase-Repo\`. Claude and Codex may run at the same time. Work only in your own worktree and branches. Never touch the other agent's worktree or branches, or the main checkout (`Flowbase`). You may read `Flowbase-Data` when a ticket needs a real source file; never write to it.

**Cloud sessions** (Claude Code on the web, Claude projects) have no worktree. Use the branch the session assigns, even when it carries no key; then the key goes in the PR title and in every commit message. Use `gh api` where `gh pr` and `gh issue` are unavailable.

**Tokmizer** ([tokmizer.com](https://tokmizer.com/)) shortens command output (test runs, builds, `git log`) before it reaches you. Claude Code turns it on for this repo through `.claude/settings.json`; trust the folder and accept the plugin install once. Codex needs a one-time setup per machine: `npm install -g @tokmizer/plugin && tkr setup-codex && tkr telemetry off`, then approve the hook in `/hooks` and restart Codex. Usage stats are never sent from this repo. Tokmizer has no repo-level switch for stats alone, so the settings set `TOKMIZER_NETWORK=0` for Claude Code (no network at all, built-in rules only). On a machine where `tkr telemetry off` has been run, a developer may set `TOKMIZER_NETWORK` to `1` in `.claude/settings.local.json` to get rule updates. Savings stay on the machine; `tkr gain` shows them. Work with its shortened output; do not bypass it or re-run commands to get around it. When something you need was cut, run the `tkr restore <hash>` it names (`--grep <text>` or `--lines <a:b>` for a part).

## 2. Definitions

- **Done** = the ticket's PR has merged into `main`. A blocker in Done is satisfied: its code is in `main`.
- **Automation** (GitHub–Jira) performs every status transition: to In Progress when linked development starts, to Done when the PR merges into `main`. If a status looks wrong, report it to the developer. Do not fix it.
- **Issue key linking**: automation matches work to tickets by key, so every branch name, PR title, and commit message contains the key (`FLOW-123`).
- **CI** (`.github/workflows/ci.yml`) is the only test authority. It runs lint, typecheck, Vitest, build, and Playwright on every PR, as parallel jobs `static`, `unit`, `db (1)` and `db (2)` (FLOW-507) and Playwright shards `e2e (N)` (FLOW-285). `ci-ok` is the one required check; read a failure from the job it names. Playwright in CI runs only the `desktop` and `webkit-offline` projects; `mobile` is off in CI for now (FLOW-286). Each shard runs its own list of spec files from the time-balanced splitter (FLOW-496). One shard locally: `npm run test:e2e:ci -- $(node scripts/e2e-shards.mjs --shards 8 --shard 1)`. Never hand-edit the timing manifest `tests/e2e/timings.json`; only `node scripts/e2e-timings.mjs refresh` writes it (FLOW-497).
- **How much CI runs** (FLOW-548, `scripts/select-tests.mjs`; the `changes` job summary says what ran and why):
  - **Every PR push, draft or ready — affected tests.** `static` (lint, docs links, migration drift, build with both typechecks, chunk budget) always. Vitest runs `vitest related` on the PR's changed files, plus changed test files, tests that name a changed file (fixtures, JSON, CSS, SQL) and tests that scan the source tree. DB tests run only when something outside the screens changed. Playwright runs the smoke specs plus the specs of each area the PR changes (FLOW-315, `tests/e2e/areas.json`), one shard per about three minutes of predicted time (1 to 8). A changed shared foundation (`src/app/`, `src/components/`, `worker/*.ts`, `worker/db/`, config) or a file in no area runs every spec; shared test config (`package.json`, lockfile, Vitest/Vite/TS config, workflow) runs every Vitest suite; `drizzle/` or `worker/db/` runs the whole DB suite. Markdown and `docs/` run no tests.
  - **A push that only merges `main` into the branch — essentials.** When every new commit is a merge and the previous head passed `ci-ok`: `static`, the smoke specs on one shard, and Vitest related to the files changed by hand while resolving the merge. No DB tests.
  - **Merge to `main` — full suite.** Every Vitest suite, both DB shards and every spec on eight time-balanced shards. Production deploys only after it passes (`promote` moves the `production` branch); a failure opens the issue "CI: the full suite is failing on main". Fix it first.
  - A manual run (Actions → Platform quality → Run workflow on the branch) runs the full suite on a PR before merging; use it for risky cross-cutting changes.
  - Put new screens, routes, record modules and specs in their area's folder (README → Folder map); a file added to a flat folder (`src/services/`, `shared/`) goes into its area's `paths` in `tests/e2e/areas.json`. `tests/core/select-e2e.test.ts` fails on a spec in no area or a path that no longer exists.
- **Developer-only actions**: merging PRs (squash merge), closing rejected PRs, deciding what happens to their tickets.

## 3. Hard rules

Never:
- merge a PR, or commit to `main` or your base branch;
- run the full suite, the DB tests or `npm run build` locally (`npm run verify` and `npm run verify:e2e`, §4.5, run what they need themselves);
- run `git reset --hard`, `git clean`, `git stash`, `git checkout -- <path>`, `git rebase`, or `git push --force*`;
- discard, overwrite, or commit changes you did not make;
- invent product decisions, file paths, APIs, or issue keys;
- explore the repo beyond what the current task needs;
- commit, or paste into a PR, branch name or commit message, any secret, real business data or client or contact details, including files or rows from `Flowbase-Data`. Tests use synthetic fixtures with invented values that reproduce the real file's layout and quirks (ADR-27).

When blocked, stop and tell the developer the exact obstacle and what you need. Do not guess.

## 4. Implementing a ticket

Start only when the developer prompts you with a ticket key (or several keys, see §5).

### 4.1 Read
1. Fetch the ticket with description, comments, labels, status, and issue links. Read every AC, Q, and A.
2. **Blockers:** every `is blocked by` ticket must be Done, unless it is in the same batch (§5.1). Otherwise stop and report which blocker is not Done.
3. **Questions:** if any Q has no A:
   - Ask the developer each unanswered Q in chat, by number.
   - Meanwhile, implement only work the Q does not affect.
   - When the developer answers in chat, add it to the ticket description under the Q as `A#: <answer>`. When every Q has an A, remove `needs-decision`.
   - Never re-ask an answered Q.

### 4.2 Resume or start
1. Check for existing work:
   ```sh
   git branch -a --list "*FLOW-123*"
   gh pr list --state all --search "FLOW-123"
   ```
   - Open PR or existing branch: switch to it, continue from §4.3.
   - Closed, unmerged PR: stop and ask the developer.
2. Otherwise create the ticket branch:
   ```sh
   git status --porcelain            # must print nothing; otherwise stop and report
   git fetch origin
   git switch <base-branch>
   git merge --ff-only origin/main   # on failure: stop and report; never reset or rebase
   git switch -c <prefix>FLOW-123-short-slug
   ```
   Slug: 2–5 lowercase words, hyphenated.
3. One ticket or batch at a time per worktree. Create extra worktrees only when the developer asks.

### 4.3 Implement
- Deliver the ticket's ACs and requirements. Nothing else: no unrelated refactors, renames, or reformatting.
- Follow the existing patterns in the files you touch. Read only `docs/features/<area>.md` for the feature area you change and update its notes there instead of in the README. Use `docs/development.md` for build, database and deploy details.
- Feature notes (`docs/features/*.md`, `docs/page-layouts.md`, `docs/live-text-editing.md`) describe current behaviour. When a ticket changes or reverses a rule, **rewrite that rule in place** and delete the old wording; never append a "since FLOW-…" or "previously" note below it. Keep the ticket key beside the rule for context.
- Make routine technical decisions yourself. Ask only about product decisions (behavior, scope, security, cost, architecture).
- Reuse the shared building blocks (FLOW-313) instead of writing local copies:
  - Routes (`worker/hono.ts`): `idParam(c, what, name = "id")` for a uuid path parameter (404 for `what` otherwise), `queryParam(c, key)` for an optional query value, `archiveRoutes(routes, record, { path, what, guard, set, check? })` for POST `<path>/archive` and `/restore`, and `historyRoute(routes, record, { path, what, guard, read })` for GET `<path>/history`. Each takes the router's policy middleware as `guard`; audit logging stays in the record function.
  - Screens (`src/components/shared`): `ErrorText` for an error line (`<p role="alert" className="error-message">`, nothing when empty), and `FormDrawer` for a create/edit drawer (title, fields, `error`, `saving`, Save/Cancel labels; `before` for a stale-save conflict above the error).
- **Shared UI building blocks** (FLOW-546). Use these instead of writing a one-off; extend one when it lacks something, in the same PR:

  | Building block | Import from | Use for |
  |---|---|---|
  | Element registry `elementKinds`, `describeElement` (FLOW-524) | `src/app/live-edit/element-kinds.ts` | An editor element's name, inspector tabs, mini-toolbar actions and style options. Add or change an entry; never branch per kind in an inspector or toolbar. |
  | `Dialog`, `confirmDialog` (FLOW-537) | `src/components/shared/dialog.tsx` (also re-exported from `src/components/shared`) | Every confirmation and modal. The browser's `confirm()` is a lint error. |
  | `ColorField` | `src/app/live-edit/inspector-controls.tsx` | Every color setting: swatch, picker, Your colors, Default. No hex text box outside it. |
  | `SizePick` (S / M / L) | `src/app/live-edit/inspector-controls.tsx` | Every small / medium / large choice, with an optional exact value. |
  | `SpacingField` | `src/app/live-edit/inspector-controls.tsx` | Margin, padding and border spacing (Compact / Fit / Spacious / Custom). |
  | `Choice`, `Stepper` | `src/app/live-edit/inspector-controls.tsx` | A row of exclusive options; a clamped integer. |
  | Design tokens (FLOW-526) | `src/styles/tokens.css` | Colors, radius, shadows, spacing and every `z-index` (`var(--z-…)`). A raw `z-index` number in a stylesheet is a lint error. |
  | `expectNoCrowding` (FLOW-527) | `tests/e2e/no-crowding.ts` | The Playwright check that controls don't overlap, touch or spill out of their container. |
- Add a dependency only when the ticket requires it, with `npm install <pkg>` (the only npm command you may run), and justify it in the PR.
- Screen wording is editable live by the Admin (FLOW-240): wrap new or changed screen text in `<T id="area.screen.element">`, `<Plural>` or `useCopy` (placeholders), never a bare string. `npm run lint` fails on unwrapped text (FLOW-244). Key convention and exceptions: `docs/live-text-editing.md`.
- Every routed page must render a `PageGrid` with stable `Block` ids around its sections (FLOW-283). `tests/settings/page-layout-coverage.test.ts` follows routed components and fails for uncovered pages. Print views, sign-in and offline BEO screens are exempt; redirects render no page. Keep record data in its own editor.
- The Admin's saved wording and layouts are matched by key (FLOW-277). Renaming or removing a wording key, a layout `Block` id or a field-card id needs an entry in `shared/live-edit-renames.ts` (rename or `removed`); never rename a nav `copyId`. Regenerate `shared/generated/live-edit-keys.json` with `npm run live-edit:keys` (a generator, not a check) and commit it. CI fails on a stale manifest or a key lost without an entry. Details: `docs/live-text-editing.md`.
- Write or update tests for every delivered AC and for edge cases and regressions the change risks: Vitest in `tests/`, Playwright in `tests/e2e/`.
- **UI changes**: for every screen the change touches, add a Playwright check at **1280×800 with the editor open** (`startEditing`, the inspector docked) that the changed controls are visible and `expectNoCrowding` passes on them. Narrow screens hide crowding that wide ones don't.
- While coding you may run single checks (`npm run typecheck`, `npx eslint <files>`, `npx vitest run <test files>`). Before a push, run the pre-push checks in §4.5; CI remains the authority.
- **Background work** (FLOW-555): independent jobs, such as running the next spec group or researching the next ticket of a batch, may run as background subagents (Claude Code) while you write code. The code for one batch is never split across subagents. Codex runs the same jobs itself, one after another.
- Exclude generated files when reading diffs: `git diff origin/main... -- . ':!drizzle/meta' ':!package-lock.json' ':!shared/generated'`. Filter `gh pr diff` the same way; never read a snapshot diff.
- Commit message: `FLOW-123: <imperative summary>`. Stage only files you changed for this ticket.

### 4.4 Before the PR
1. Mark each AC delivered or not delivered. Unfinished or untested work is not delivered.
2. If any AC is not delivered, complete §6 first.
3. List manual checks the developer must do for anything automated tests cannot cover.

### 4.5 Open the PR
**Pre-push checks** (FLOW-553, FLOW-554). Before every push, including a push that only merges `main` (§4.6 step 3), both must pass:
1. `npm run verify`: what CI's `static` and `unit` jobs would run for the branch's diff from `origin/main` (both typechecks, ESLint on the changed files, docs links, the live-edit keys manifest, and Vitest on CI's affected selection from `scripts/select-tests.mjs`, including source-scanning tests). A docs-only branch runs only the docs link check. One line per check; full output only for a failure, with the whole log under `.git/flowbase-verify/`.
2. `npm run verify:e2e`: Playwright `desktop` on the specs CI's affected tier selects (smoke plus the changed areas, `scripts/select-e2e.mjs`), when the selection is not empty. It needs a local Postgres (`docs/development.md`, "Local Playwright before a push"); a cloud thread starts its own. When CI would run every spec (a shared foundation or an unmapped file changed), it runs the smoke specs and mapped areas and leaves the rest to CI. The full suite, the DB suite and `webkit-offline` stay CI-only.

Claude Code: run step 2 through the **`e2e-runner`** subagent, which returns only the failures. A `PreToolUse` hook (`.claude/settings.json`, `scripts/verify-hook.mjs`) runs both before any `git push` and blocks the push when either fails; a commit that already passed is not run again. Codex has no such hook: run `npm run verify` and then `npm run verify:e2e` yourself before every push, and push only when both pass. Fix a failure before pushing; never bypass the checks.

Push once, when all commits are ready. Every push to an open PR re-runs CI. Open it **ready for review**, not as a draft: since FLOW-548 draft and ready PRs run the same CI, the tests your change affects; the full suite runs after merge.
```sh
git push -u origin <branch>
gh pr create --base main --title "FLOW-123: <summary>" --body-file <file>
```
Body (omit empty sections):
```markdown
Jira: [FLOW-123](https://sybertechlabs.atlassian.net/browse/FLOW-123)

## Summary
- <what changed and why>

## Acceptance criteria
- [x] AC1 <short text>
- [ ] AC3 <short text> → FLOW-130

## Tests
- <test file>: <what it covers>

## Manual checks
- <steps for the developer>

## Follow-ups
- FLOW-130
```

### 4.6 CI and hand-off
1. `gh pr checks <pr> --watch`
2. On failure: Claude Code asks the **`ci-triage`** subagent (PR number or run id), including for CI auto-fix events, and works from the list it returns; never read `--log-failed` or job logs in the main conversation. Codex runs `node scripts/ci-failures.mjs --pr <number>` (or `--run <run id>`), which prints the same list. Fix, commit, run the pre-push checks (§4.5), push once. After 5 failed fix attempts, stop and report. When the developer has turned on CI auto-fix for the PR, the same limit applies to fixes you push on its events.
3. To bring the branch up to date with `main`, `git merge origin/main` and push that merge on its own, with no other changes, so CI runs only the essentials (§2). The pre-push checks (§4.5) run for this push too. Never rebase.
4. When CI passes, report to the developer: PR link, CI result (affected tests), follow-up tickets, manual checks. Then stop.

### 4.7 After hand-off
- Changes requested: same branch, same PR, then §4.6.
- Merged: nothing to do; automation moves the ticket to Done.
- Closed without merging: do nothing unless the developer instructs.

## 5. Multiple tickets

When asked to implement several tickets, or a batch (`batch-<slug>` label, §7.0), always use one Batch PR.

### 5.1 Batch PR
- A batch: fetch it with `project = FLOW AND labels = batch-<slug> ORDER BY key`, then implement in the order of each ticket's `Batch:` line (§7.3).
- Branch: lowest key, e.g. `claude/FLOW-12-short-slug`.
- PR title: every key, e.g. `FLOW-12, FLOW-13: <summary>`. Body: one AC checklist per ticket.
- Commits: the key(s) each commit serves.
- Apply §4.4 to every ticket in the batch.

## 6. Partial delivery

Allowed. Before opening the PR:
1. Create one follow-up ticket holding all undelivered ACs (several only if they are separate deliverables per §7.2). Use the §7.3 template, the original's issue type and Epic, summary `<summary> (follow-up to FLOW-123)`, and a `Relates` link to FLOW-123. Copy the context it needs; do not just point back.
2. In FLOW-123's description, append ` → moved to FLOW-130` to each moved AC. Never delete or reword the original AC.
3. For each ticket FLOW-123 blocks that needs moved functionality, add `FLOW-130 blocks <ticket>`. Keep the existing FLOW-123 link.
4. List the follow-ups in the PR (§4.5).

## 7. Creating and updating Jira items

### 7.0 Authoring flow
Applies whenever you create or update Jira items for new functionality. The `flow-tickets` skill runs these steps; the rules are here.
1. **Research** per §7.1, including existing tickets whose scope matches (reuse or update them) and tickets the new work contradicts or supersedes.
2. **Mockups**: for every new or changed screen, panel, dialog or UI state, make a mockup with invented data. Never commit mockups to the repo (ADR-27).
3. **Plan, then stop.** Post one message with: tickets to create and to update (summary, type, Epic, scope), the proposed `Blocks`/`Relates` links, the batches (below), the mockups, the conflicting tickets with the change you propose for each, numbered clarifying questions (each with options and a recommendation), and the Developer Questions (§7.4) you would put on each ticket. Create or change nothing until the developer confirms.
4. **Write** the confirmed items: §7.2–§7.5, with answered questions folded into Requirements and only open ones left as Qs. Attach each ticket's approved mockups as PNGs. Change conflicting tickets only as confirmed.
5. **Report**: every key created or updated, its batch, the final link graph, and the open Qs.

**Batches.** Group the tickets into batches an agent can implement as one Batch PR (§5.1): usually 2–5 tickets that touch the same area or depend on each other, ordered so that blockers come first. Label every ticket in a batch `batch-<slug>` (2–4 lowercase words, e.g. `batch-editor-presets`) and add its `Batch:` line (§7.3). A ticket that fits no batch gets no label. When you later add a ticket to an existing batch, update the order on every ticket in it.

### 7.1 Research first
- Search for duplicates and overlap (`project = FLOW AND text ~ "<keyword>"`). Update an existing ticket instead of creating a near-duplicate.
- Read the relevant code, tests, and docs. Verify every file, component, and API you cite exists.
- Turn unverified assumptions into Qs or label them as assumptions.
- Refer to real source files by their path in `Flowbase-Data`, never as files in the Flowbase repo, and never quote client or contact details from them (ADR-27).

### 7.2 Scope and fields
- One ticket = one coherent, independently verifiable deliverable that fits one PR. Split only when parts differ in dependencies, outcome, or verification.
- Type: Story = user-visible behavior; Task = technical or internal work; Bug = defect in existing behavior; Epic = feature area, set as the ticket's parent.
- Priority: set only when the developer gives one.
- New tickets: To Do, unassigned.
- Developer-only work (e.g. account setup, secrets, external configuration): a separate ticket assigned to the developer, with numbered steps and a completion check. Questions stay on the implementation ticket.

### 7.3 Description template
Use these headings in this order; omit empty ones.
```markdown
## Objective
What and why, 1–3 sentences.

## Requirements
Required behavior, constraints, explicit exclusions.

## Acceptance Criteria
- AC1: <objective, testable outcome>
- AC2: <edge case or regression outcome>

## Technical Context
Verified files, patterns, constraints. Reference code; do not paste it.

## Developer Questions
**Q1:** <question>. Context: <why it matters>. Options: A) … B) …. Recommendation: <option + reason>.

## Verification
Tests to add (Vitest, Playwright) and manual checks. Do not restate the CI pipeline. A UI ticket includes the 1280×800 editor-open Playwright check (§4.3).

## Dependencies
What this ticket needs from each blocker, only when the link alone does not make it clear.

## Batch
Batch: `batch-<slug>`, <n> of <total>.
```
- State what must be achieved; prescribe how only when technically required.
- No pseudocode, speculation, or rules already in this document.
- Use the project's existing terms (README, UI labels, type names).

### 7.4 Developer questions
- Ask only about decisions that materially change behavior, scope, security, cost, or architecture and are not already settled in code, docs, Jira, or prior answers. Routine implementation choices belong to the implementing agent.
- Number them Q1, Q2, … The developer answers as `A1:` under each Q.
- Add `needs-decision` while any Q is unanswered; remove it when all are answered.
- Questions are never blockers: they change no status and no links.
- Create a separate decision ticket only when one decision affects several tickets.

### 7.5 Dependencies
- `X blocks Y` means Y cannot be implemented until X is in `main`. Link only direct prerequisites; no transitive or circular links.
- Use `Relates` for related, non-blocking tickets.
- Never remove a link because its blocker is Done. Remove it only when the dependency is no longer needed.
- When you create, split, or rescope a ticket, re-check the links of every ticket it touches. On splits, apply §6 step 3.
