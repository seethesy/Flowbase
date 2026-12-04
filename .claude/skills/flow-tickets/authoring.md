# FLOW ticket authoring rules

The rules for creating and updating FLOW Jira items (FLOW-558, moved here from `docs/agents-workflow.md`). Read this file in full before any ticket-authoring run, and before writing a follow-up ticket for partial delivery (agents workflow §6). The Jira site, project, statuses, issue types and the developer's accountId are in agents workflow §1; the hard rules in agents workflow §3 apply here too, above all: never paste real business data or client or contact details into a ticket (ADR-27).

## 1. Authoring flow
Applies whenever you create or update Jira items for new functionality. The `flow-tickets` skill (`SKILL.md`) runs these steps; the rules are here.
1. **Research** per §2, including existing tickets whose scope matches (reuse or update them) and tickets the new work contradicts or supersedes.
2. **Mockups**: for every new or changed screen, panel, dialog or UI state, make a mockup with invented data. Never commit mockups to the repo (ADR-27).
3. **Plan, then stop.** Post one message with: tickets to create and to update (summary, type, Epic, scope), the proposed `Blocks`/`Relates` links, the batches (below), the mockups, the conflicting tickets with the change you propose for each, numbered clarifying questions (each with options and a recommendation), and the Developer Questions (§5) you would put on each ticket. Create or change nothing until the developer confirms.
4. **Write** the confirmed items: §3–§6, with answered questions folded into Requirements and only open ones left as Qs. Attach each ticket's approved mockups as PNGs. Change conflicting tickets only as confirmed.
5. **Report**: every key created or updated, its batch, the final link graph, and the open Qs.

**Batches.** Group the tickets into batches an agent can implement as one Batch PR (agents workflow §5.1): usually 2–5 tickets that touch the same area or depend on each other, ordered so that blockers come first. Label every ticket in a batch `batch-<slug>` (2–4 lowercase words, e.g. `batch-editor-presets`) and add its `Batch:` line (§4). A ticket that fits no batch gets no label. When you later add a ticket to an existing batch, update the order on every ticket in it.

## 2. Research first
- Search for duplicates and overlap (`project = FLOW AND text ~ "<keyword>"`). Update an existing ticket instead of creating a near-duplicate.
- Read the relevant code, tests, and docs. Verify every file, component, and API you cite exists.
- Turn unverified assumptions into Qs or label them as assumptions.
- Refer to real source files by their path in `Flowbase-Data`, never as files in the Flowbase repo, and never quote client or contact details from them (ADR-27).

## 3. Scope and fields
- One ticket = one coherent, independently verifiable deliverable that fits one PR. Split only when parts differ in dependencies, outcome, or verification.
- Type: Story = user-visible behavior; Task = technical or internal work; Bug = defect in existing behavior; Epic = feature area, set as the ticket's parent.
- Priority: set only when the developer gives one.
- New tickets: To Do, unassigned.
- Developer-only work (e.g. account setup, secrets, external configuration): a separate ticket assigned to the developer, with numbered steps and a completion check. Questions stay on the implementation ticket.

## 4. Description template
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
Tests to add (Vitest, Playwright) and manual checks. Do not restate the CI pipeline. A UI ticket includes the 1280×800 editor-open Playwright check (agents workflow §4.3).

## Dependencies
What this ticket needs from each blocker, only when the link alone does not make it clear.

## Batch
Batch: `batch-<slug>`, <n> of <total>.
```
- State what must be achieved; prescribe how only when technically required.
- No pseudocode, speculation, or rules already in the agents workflow.
- Use the project's existing terms (README, UI labels, type names).

## 5. Developer questions
- Ask only about decisions that materially change behavior, scope, security, cost, or architecture and are not already settled in code, docs, Jira, or prior answers. Routine implementation choices belong to the implementing agent.
- Number them Q1, Q2, … The developer answers as `A1:` under each Q.
- Add `needs-decision` while any Q is unanswered; remove it when all are answered.
- Questions are never blockers: they change no status and no links.
- Create a separate decision ticket only when one decision affects several tickets.

## 6. Dependencies
- `X blocks Y` means Y cannot be implemented until X is in `main`. Link only direct prerequisites; no transitive or circular links.
- Use `Relates` for related, non-blocking tickets.
- Never remove a link because its blocker is Done. Remove it only when the dependency is no longer needed.
- When you create, split, or rescope a ticket, re-check the links of every ticket it touches. On splits, apply agents workflow §6 step 3.
