# FLOW issue authoring rules

The rules for creating and updating FLOW issues in Linear (FLOW-558, FLOW-756; moved here from `docs/agents-workflow.md`). Every FLOW ticket that existed before FLOW-754 came from Jira with the same key. Read this file in full before any issue-authoring run, and before writing a follow-up issue for partial delivery (agents workflow §6). The Linear workspace, team, statuses, type labels, projects and the developer's Linear user are in agents workflow §1; the hard rules in agents workflow §3 apply here too, above all: never paste real business data or client or contact details into an issue, its attachments or its screenshots (ADR-27).

## 1. Authoring flow
Applies whenever you create or update FLOW issues for new functionality. The `flowbase-issues` skill (`SKILL.md`) runs these steps; the rules are here.
1. **Research** per §2, including existing issues whose scope matches (reuse or update them) and issues the new work contradicts or supersedes.
2. **Mockups and prototypes only on request.** A **mockup** is a static, non-interactive PNG screenshot of the UI. A **prototype** is a live, interactive page (for example an HTML page published as an artifact) that shows how the UI behaves: clicks, states, flows. Make one only for the items the developer asks for, and only the kind they ask for ("mock up the Schedule page" is a mockup, "prototype the Schedule page" is a prototype), with invented data. Make none for the other items, even when they change a screen; describe their UI in the issue's Requirements instead. When a layout or interaction is hard to settle in words, you may offer a mockup or prototype as a question, but make it only once the developer says yes. Never commit mockups or prototypes to the repo (ADR-27).
3. **Plan, ask, then stop.** Post one message with: issues to create and to update (summary, type label, project, scope), the proposed "blocks" and "related" relations, the batches (below), the requested mockups and prototypes, the screens you will attach to each issue (§4.1), the conflicting issues with the change you propose for each, and every question the issues raise (§5), numbered, each with options and a recommendation. Create or change nothing until the developer has answered and confirmed.
4. **Write** the confirmed items: §3–§6, with every answer folded into Requirements. Attach the PNG screens to each issue (§4.1). Change conflicting issues only as confirmed.
5. **Report**: every key created or updated, its batch, the final relation graph, and the PNGs attached to each.

**Batches.** Group the issues into batches an agent can implement as one Batch PR (agents workflow §5.1): usually 2–5 issues that touch the same area or depend on each other, ordered so that blockers come first. Label every issue in a batch `batch-<slug>` (2–4 lowercase words, e.g. `batch-editor-presets`) and add its `Batch:` line (§4). An issue that fits no batch gets no label. When you later add an issue to an existing batch, update the order on every issue in it.

## 2. Research first
- Search the FLOW team's issues in Linear for duplicates and overlap, by keyword (it matches titles and descriptions). Update an existing issue instead of creating a near-duplicate.
- Read the relevant code, tests, and docs. Verify every file, component, and API you cite exists.
- Turn unverified assumptions into questions for the plan message (§5), or label them as assumptions.
- Refer to real source files by their path in `Flowbase-Data`, never as files in the Flowbase repo, and never quote client or contact details from them (ADR-27).

## 3. Scope and fields
- One issue = one coherent, independently verifiable deliverable that fits one PR. Split only when parts differ in dependencies, outcome, or verification.
- Type: exactly one label of Story = user-visible behavior; Task = technical or internal work; Bug = defect in existing behavior. Add labels without dropping existing ones.
- Feature area: set the issue's Linear project (the former Epics, e.g. "E00 Platform Foundation"). No parent issue and no sub-issues.
- Priority: set only when the developer gives one.
- New issues: Todo, unassigned, in the Flowbase team.
- **Manual tasks**: work only the developer can do (e.g. account setup, secrets, external configuration, manual checks) is a separate issue with the Task and `manual-task` labels, assigned to the developer's Linear user, with numbered steps and a completion check. Write each step for the developer's Windows PC: PowerShell commands, and say exactly where each step runs (which site and page, or which folder and terminal). `manual-task` replaces the older `setup` label and any "manual setup" or "developer setup" naming.

## 4. Description template
Use these headings in this order; omit empty ones. New issues have no questions section: every question is answered before the issue is written (§5).
```markdown
## Objective
What and why, 1–3 sentences.

## Requirements
Required behavior, constraints, explicit exclusions, and the decisions the developer made in the plan.

## Acceptance Criteria
- AC1: <objective, testable outcome>
- AC2: <edge case or regression outcome>

## Technical Context
Verified files, patterns, constraints. Reference code; do not paste it.

## Screens
The attached PNGs (§4.1), one line each: what it shows, and whether it is the current screen, a mockup or a prototype (with the prototype's link).

## Verification
Tests to add (Vitest, Playwright) and manual checks. Do not restate the CI pipeline. A UI issue includes the 1280×800 editor-open Playwright check (agents workflow §4.3).

## Dependencies
What this issue needs from each blocker, only when the relation alone does not make it clear.

## Batch
Batch: `batch-<slug>`, <n> of <total>.
```
- State what must be achieved; prescribe how only when technically required.
- No pseudocode, speculation, or rules already in the agents workflow.
- Use the project's existing terms (README, UI labels, type names).

### 4.1 PNG screens
Every issue that changes or adds UI gets PNG attachments of the screens it concerns, so the implementing agent and the developer see the screen without opening the app.
- **What to attach**: a screenshot of each current screen the issue changes, and the approved mockup PNGs, if any. For a prototype, attach a PNG of each key state and put its link in the Screens section. A new screen with no mockup gets a screenshot of the nearest existing screen it joins or resembles.
- **Where screenshots come from**: the app running locally on the development seed (`npm run db:seed`, `docs/development.md`), whose records are invented. Never screenshot production or any screen showing real business data (ADR-27). Crop or capture only the part of the page that matters, at 1280×800 unless the issue is about another size.
- **How to attach**: as Linear issue attachments (they show under the issue's Resources): `prepare_attachment_upload`, then PUT the raw bytes with the signed headers exactly as returned, then `create_attachment_from_upload`. Do one file at a time; the signed URL expires within a minute. Title each `<screen> (current)`, `<screen> (mockup)` or `<screen> (prototype)`.
- Keep the PNGs out of the repo.

## 5. Questions before filing
- Ask every question in the plan message (§1 step 3), before any issue is created or changed. Ask only about decisions that materially change behavior, scope, security, cost, or architecture and are not already settled in code, docs, existing issues, or prior answers. Routine implementation choices belong to the implementing agent.
- Number them Q1, Q2, …, each with its context, options and a recommendation.
- Write the answers into the Requirements of the issues they affect. When the developer confirms without answering a question (for example "proceed"), use the recommendation and write it as the decision.
- New issues carry no Developer Questions section and no `needs-decision` label. A question that comes up after filing is asked in chat and its answer written into the issue's Requirements.
- Older issues may still have a Developer Questions section; agents workflow §4.1 says how to handle them.

## 6. Dependencies
- Linear's "blocks" relation, `X blocks Y`, means Y cannot be implemented until X is in `main`. Add only direct prerequisites; no transitive or circular relations.
- Use the "related" relation for related, non-blocking issues.
- Never remove a relation because its blocker is Done. Remove it only when the dependency is no longer needed.
- When you create, split, or rescope an issue, re-check the relations of every issue it touches. On splits, apply agents workflow §6 step 3.
