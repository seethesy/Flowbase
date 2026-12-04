---
name: flow-tickets
description: Write or update FLOW Jira tickets for new Flowbase functionality - research, mockups, plan-then-confirm, batches, links. Use whenever asked to create, plan or update Jira tickets for features.
argument-hint: <features to ticket>
---

Ticket-authoring task for: $ARGUMENTS

The rules are in `docs/agents-workflow.md` §7 (authoring flow §7.0). Read that document in full first; this skill only sequences the steps.

1. **Research** (§7.1): search FLOW for duplicates, overlap and conflicts; read the code, tests and `docs/features/<area>.md` the features touch. Verify every path you will cite.
2. **Mockups** (§7.0 step 2): one per new or changed screen, panel, dialog or UI state, with invented data. Share them with the plan (as an artifact or images); never commit them.
3. **Plan message, then stop** (§7.0 step 3): tickets to create and to update, scope per ticket, proposed links, batches with order and Tokemizer decision, conflicting tickets with proposed changes, numbered clarifying questions with options and a recommendation, and the Developer Questions per ticket. Wait for the developer's confirmation.
4. **Write** (§7.2–§7.5): create or update the confirmed items with the §7.3 template, `batch-<slug>` labels and `Batch:` lines; attach approved mockup PNGs; apply confirmed changes to conflicting tickets; link per §7.5.
5. **Report**: keys created or updated, batches, final link graph, open Qs.
