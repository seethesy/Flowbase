# Implement Epic in Flowbase

`docs/agents-workflow.md` is the source of truth for implementing FLOW issues (CLAUDE.md, AGENTS.md). Read it in full first. This file says where the generic skill maps onto it and where Flowbase is stricter. Where they differ, the workflow and this file win. Everything in `.claude/skills/implement-batch/references/flowbase.md` (readiness, validation, CI limit, PR body, changelog, partial delivery, reporting) applies to every batch of the epic too; read it as well.

## Scope

- An epic is a Linear project in team `FLOW` (`E00 Platform Foundation` … `E19 Marketing`). The repository is `seethesy/Flowbase` unless the developer names `flowbase-ops`; `Flowbase-Data` is private real data and read-only (§1).
- Leave out Done, Canceled and Duplicate issues, `manual-task` issues (the developer's), and issues with an unanswered question or `needs-decision` (§4.1). List each in the report with its reason.
- Issues have no parents or sub-issues here; the project is the grouping.

## Units of delivery

- The batch is the unit: issues whose title starts with `batch-<slug>:` and that carry the `batch` label, in their `Batch: n of m` order (§5.1). Order batches by their "blocks" relations, then by key. An unbatched issue is a batch of one.
- Default: **one Batch PR per batch** (§5.1), each from current `main` once the batches it depends on are merged. A batch that depends on an unmerged batch waits; an open PR does not satisfy a blocker. When the developer asks for fewer PRs, use the `combine-prs` skill to merge finished batch PRs into one.
- A cloud session has one assigned branch: there, deliver the epic as one PR on that branch holding every batch in order, with one AC checklist and `Closes` line per delivered issue, unless the developer asks otherwise.
- Open every PR **ready for review**, not as a draft (§4.5). Never merge.

## Parallel work

- Never split one batch's code across workers (§4.3). Separate batches may run in parallel only in separate worktrees and branches (Claude Code: `isolation: "worktree"`), never in the main checkout or the other agent's worktree (§1).
- Two batches that both add Drizzle migrations will clash on numbers. Run them one after another, or renumber at combine time as the `combine-prs` skill describes.

## Baseline and checks

- The baseline is `main`'s CI state, not a local full run: never run Playwright, the full suite, the DB tests or `npm run build` locally (§3). If `main` is red (the "CI: the full suite is failing on main" issue is open), fix that first (§2).
- Each batch passes `npm run verify` before its push; CI on its PR is the check. After 3 failed CI fix attempts on one PR, stop that batch and report it (§4.6); go on with batches that don't depend on it.

## Ledger and resume

Keep the ledger outside tracked files: `.git/flowbase-epic/<project-slug>.md` in your own worktree. A cloud session's container is lost when it ends, so also put the next ready frontier and the blocked issues in the last PR's Follow-ups section and the final report.

## Report

Use FLOW keys. Give the run order of the remaining batches and which batch blocks which, the PR links with CI results, and any manual checks as Windows PowerShell steps that say exactly where each runs.
