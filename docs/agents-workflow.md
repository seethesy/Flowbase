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
- change a Jira status or create statuses or issue types;
- merge a PR, or commit to `main` or your base branch;
- run the full suite, DB tests or build locally. One exception (FLOW-286): when a change touches the mobile nav drawer, the `AppShell` responsive layout or phone-only screens, run `npx playwright test --project=mobile` locally, because CI no longer runs that project;
- run `git reset --hard`, `git clean`, `git stash`, `git checkout -- <path>`, `git rebase`, or `git push --force*` (only exception: §5.3);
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
- Make routine technical decisions yourself. Ask only about product decisions (behavior, scope, security, cost, architecture).
- Reuse the shared building blocks (FLOW-313) instead of writing local copies:
  - Routes (`worker/hono.ts`): `idParam(c, what, name = "id")` for a uuid path parameter (404 for `what` otherwise), `queryParam(c, key)` for an optional query value, `archiveRoutes(routes, record, { path, what, guard, set, check? })` for POST `<path>/archive` and `/restore`, and `historyRoute(routes, record, { path, what, guard, read })` for GET `<path>/history`. Each takes the router's policy middleware as `guard`; audit logging stays in the record function.
  - Screens (`src/components/shared`): `ErrorText` for an error line (`<p role="alert" className="error-message">`, nothing when empty), and `FormDrawer` for a create/edit drawer (title, fields, `error`, `saving`, Save/Cancel labels; `before` for a stale-save conflict above the error).
- Add a dependency only when the ticket requires it, with `npm install <pkg>` (the only npm command you may run), and justify it in the PR.
- Screen wording is editable live by the Admin (FLOW-240): wrap new or changed screen text in `<T id="area.screen.element">`, `<Plural>` or `useCopy` (placeholders), never a bare string. `npm run lint` fails on unwrapped text (FLOW-244). Key convention and exceptions: `docs/live-text-editing.md`.
- Every routed page must render a `PageGrid` with stable `Block` ids around its sections (FLOW-283). `tests/settings/page-layout-coverage.test.ts` follows routed components and fails for uncovered pages. Print views, sign-in and offline BEO screens are exempt; redirects render no page. Keep record data in its own editor.
- The Admin's saved wording and layouts are matched by key (FLOW-277). Renaming or removing a wording key, a layout `Block` id or a field-card id needs an entry in `shared/live-edit-renames.ts` (rename or `removed`); never rename a nav `copyId`. Regenerate `shared/generated/live-edit-keys.json` with `npm run live-edit:keys` (a generator, not a check) and commit it. CI fails on a stale manifest or a key lost without an entry. Details: `docs/live-text-editing.md`.
- Write or update tests for every delivered AC and for edge cases and regressions the change risks: Vitest in `tests/`, Playwright in `tests/e2e/`.
- Before pushing, agents may run `npm run typecheck`, `npm run typecheck:worker`, `npx eslint <changed files>`, and `npx vitest run <changed or related unit/worker test files>`. DB tests and Playwright stay CI-only, except the mobile case above. CI remains the authority.
- Exclude generated files when reading diffs: `git diff origin/main... -- . ':!drizzle/meta' ':!package-lock.json' ':!shared/generated'`. Filter `gh pr diff` the same way; never read a snapshot diff.
- Commit message: `FLOW-123: <imperative summary>`. Stage only files you changed for this ticket.

### 4.4 Before the PR
1. Mark each AC delivered or not delivered. Unfinished or untested work is not delivered.
2. If any AC is not delivered, complete §6 first.
3. List manual checks the developer must do for anything automated tests cannot cover.

### 4.5 Open the PR
Push once, when all commits are ready. Every push to an open PR re-runs CI. Open it as a **draft**. CI runs only the tests your change affects (FLOW-548); the full suite runs after merge.
```sh
git push -u origin <branch>
gh pr create --draft --base main --title "FLOW-123: <summary>" --body-file <file>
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
2. On failure: `gh run view <run-id> --log-failed`, fix, commit, push once. After 5 failed fix attempts, stop and report.
3. When the draft's CI passes and every AC is delivered, mark the PR ready: `gh pr ready <pr>`. That starts no new CI run.
4. Report to the developer: PR link, CI result (affected tests), follow-up tickets, manual checks. Then stop.

### 4.7 After hand-off
- Changes requested: same branch, same PR, then §4.6.
- Merged: nothing to do; automation moves the ticket to Done.
- Closed without merging: do nothing unless the developer instructs.

## 5. Multiple tickets

Pick the strategy before starting and state it to the developer in one line.

### 5.1 Batch PR (default for related or dependent tickets)
Use when tickets touch the same files or systems, or one depends on another, and the combined change reviews as one unit. Never batch unrelated tickets to reduce PR count.
- Branch: lowest key, e.g. `claude/FLOW-12-short-slug`.
- PR title: every key, e.g. `FLOW-12, FLOW-13: <summary>`. Body: one AC checklist per ticket.
- Commits: the key(s) each commit serves.
- Apply §4.4 to every ticket in the batch.

### 5.2 Separate PRs (independent tickets)
One after another, each through §4 from a freshly synced base.

### 5.3 Stacked PRs (only when the developer asks)
- First branch from the synced base; each next branch from its predecessor. Each PR's base is its predecessor's branch and contains only its own ticket.
- After a lower PR merges, retarget the next one to `main` so it merges into `main`:
  ```sh
  git fetch origin
  git rebase --onto origin/main <merged-branch> <next-branch>
  git push --force-with-lease
  gh pr edit <next-pr> --base main
  ```
  This is the only permitted rebase and force-push, and only on your own unmerged ticket branches.
- Never stack on the other agent's branches.

## 6. Partial delivery

Allowed. Before opening the PR:
1. Create one follow-up ticket holding all undelivered ACs (several only if they are separate deliverables per §7.2). Use the §7.3 template, the original's issue type and Epic, summary `<summary> (follow-up to FLOW-123)`, and a `Relates` link to FLOW-123. Copy the context it needs; do not just point back.
2. In FLOW-123's description, append ` → moved to FLOW-130` to each moved AC. Never delete or reword the original AC.
3. For each ticket FLOW-123 blocks that needs moved functionality, add `FLOW-130 blocks <ticket>`. Keep the existing FLOW-123 link.
4. List the follow-ups in the PR (§4.5).

## 7. Creating and updating Jira items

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
Tests to add (Vitest, Playwright) and manual checks. Do not restate the CI pipeline.

## Dependencies
What this ticket needs from each blocker, only when the link alone does not make it clear.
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
