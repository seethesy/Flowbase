import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { eq, sql } from "drizzle-orm";
import { pictureUrls } from "../../../worker/attachments/records";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import * as schema from "../../../worker/db/schema";
import { createApp } from "../../../worker/app";
import type { RunWithDb } from "../../../worker/hono";
import type { Actor, Role } from "../../../shared/access";
import type { Client, FlowEvent } from "../../../shared/core-records";
import { DOCX_TYPE, PDF_TYPE, type ProposalDetail, type ProposalUploadTicket } from "../../../shared/proposals";
import { rich, type DocumentTemplate, type TemplateSummary } from "../../../shared/document-template";
import type { StructuredContext } from "../../../shared/structured-document";

// FLOW-515 (templates, their versions and the default per type) and FLOW-517
// (a structured proposal generated from the default template and saved as a
// new version with its files and document), through the real API and database.
// FLOW-643: picture links only for files on records the viewer can open.

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL must point to the disposable CI Postgres service.");
const client = postgres(url, { max: 1 });
const db = drizzle(client, { schema });
const withDb: RunWithDb = (_env, run) => run(db);
const stored = new Map<string, number>();
const env = {
  ASSETS: { fetch },
  STORAGE_BUCKET: "files",
  SUPABASE_S3_ENDPOINT: "https://test.storage.supabase.co/storage/v1/s3",
  SUPABASE_S3_REGION: "us-east-1",
  SUPABASE_S3_ACCESS_KEY_ID: "key",
  SUPABASE_S3_SECRET_ACCESS_KEY: "secret",
  FILES: { head: async (key: string) => (stored.has(key) ? { size: stored.get(key) ?? 0 } : null) },
};
const people = {
  admin: "f5150000-0000-4000-8000-000000000001",
  sam: "f5150000-0000-4000-8000-000000000002",
  kit: "f5150000-0000-4000-8000-000000000003",
  sue: "f5150000-0000-4000-8000-000000000004",
};
const signedInAs = (userId: string, role: Role) => {
  const actor: Actor = { userId, role, employmentType: "full_time" };
  const app = createApp({ withDb, resolveActor: async () => actor });
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) }, env);
  const send = async <T>(method: string, path: string, body?: unknown, status = 200) => {
    const response = await call(method, path, body);
    expect(response.status, await response.clone().text()).toBe(status);
    return (await response.json()) as T;
  };
  return { call, send };
};
const admin = signedInAs(people.admin, "admin");
const sam = signedInAs(people.sam, "salesperson");
const kit = signedInAs(people.kit, "kitchen_staff");
const sue = signedInAs(people.sue, "salesperson");

const tables = sql`truncate table marketing_orders, consumable_allocations, event_requirements, event_bar_tiers, reservation_conflicts, reservations, approval_requests, proposal_mappings, proposal_change_log, proposal_version_mappings, contracts, addendums, proposal_edit_locks, proposal_versions, proposal_stage_history, proposals, document_template_versions, document_templates, lead_duplicates, leads, audit_log, event_status_history, event_staff_slots, event_shifts, event_areas, event_timeline_entries, payment_schedule_items, payments, event_salespeople, events, venue_contacts, venue_areas, venues, client_contacts, clients, attachments, ingest_receipts, jobs cascade`;
beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
});
beforeEach(async () => {
  stored.clear();
  await db.execute(tables);
});
afterAll(async () => {
  await db.execute(tables);
  await client.end();
});

const templates = () => admin.send<TemplateSummary[]>("GET", "/api/document-templates");
const defaultProposal = async () => {
  const found = (await templates()).find((one) => one.documentType === "proposal" && one.isDefault)!;
  return admin.send<DocumentTemplate>("GET", `/api/document-templates/${found.id}`);
};

describe("FLOW-515 document templates", () => {
  it("seeds the base default proposal, BEO and invoice, blocks in order (AC1)", async () => {
    const list = await templates();
    expect(list.filter((one) => one.isDefault).map((one) => one.documentType).sort()).toEqual(["beo", "invoice", "proposal"]);
    const base = await defaultProposal();
    expect(base.name).toBe("Base default proposal");
    expect(base.liveVersion?.number).toBe(1);
    expect(base.draft.blocks.map((block) => block.kind === "priced" ? `priced:${block.section}` : block.kind === "locked" ? `locked:${block.name}` : block.kind)).toEqual([
      "locked:Header", "fields", "locked:About Our Company", "team",
      "priced:catering_quote", "priced:drinks", "priced:staffing", "priced:rentals",
      "custom", "photos", "breakdown", "locked:Contract",
    ]);
    // Reading again seeds nothing more.
    expect((await templates()).length).toBe(list.length);
  });

  it("publishes an edited draft as the next live version and keeps the previous one (AC2)", async () => {
    const base = await defaultProposal();
    const blocks = [...base.draft.blocks, { id: "guests-note", kind: "locked", name: "Guests note", content: rich.doc(rich.p("For {guestCount} guests")) }];
    const saved = await admin.send<DocumentTemplate>("PUT", `/api/document-templates/${base.id}`, { name: base.name, content: { ...base.draft, blocks }, updatedAt: base.updatedAt });
    expect(saved.unpublished).toBe(true);
    expect(saved.liveVersion?.number).toBe(1);
    const published = await admin.send<DocumentTemplate>("POST", `/api/document-templates/${base.id}/publish`, {});
    expect(published.liveVersion?.number).toBe(2);
    expect(published.unpublished).toBe(false);
    expect(published.versions.map((version) => version.number)).toEqual([2, 1]);
  });

  it("refuses a stale draft save", async () => {
    const base = await defaultProposal();
    await admin.send("PUT", `/api/document-templates/${base.id}`, { name: "Renamed", content: base.draft, updatedAt: base.updatedAt });
    await admin.send("PUT", `/api/document-templates/${base.id}`, { name: "Again", content: base.draft, updatedAt: base.updatedAt }, 409);
  });

  it("refuses every template route to a non-Admin (AC3)", async () => {
    const base = await defaultProposal();
    for (const [method, path, body] of [
      ["GET", "/api/document-templates", undefined],
      ["GET", `/api/document-templates/${base.id}`, undefined],
      ["POST", "/api/document-templates", { name: "Mine", documentType: "proposal" }],
      ["PUT", `/api/document-templates/${base.id}`, { name: "Mine", content: base.draft }],
      ["POST", `/api/document-templates/${base.id}/publish`, {}],
      ["POST", `/api/document-templates/${base.id}/default`, {}],
    ] as const)
      for (const who of [sam, kit]) expect((await who.call(method, path, body)).status, `${method} ${path}`).toBe(403);
  });

  it("keeps exactly one default per document type (AC5)", async () => {
    const base = await defaultProposal();
    const second = await admin.send<DocumentTemplate>("POST", "/api/document-templates", { name: "Second proposal", documentType: "proposal", copyFrom: base.id }, 201);
    expect(second.isDefault).toBe(false);
    // Not published yet: it can't be the default.
    await admin.send("POST", `/api/document-templates/${second.id}/default`, {}, 409);
    await admin.send("POST", `/api/document-templates/${second.id}/publish`, {});
    const made = await admin.send<DocumentTemplate>("POST", `/api/document-templates/${second.id}/default`, {});
    expect(made.isDefault).toBe(true);
    const list = await templates();
    expect(list.filter((one) => one.documentType === "proposal" && one.isDefault).map((one) => one.id)).toEqual([second.id]);
    expect(list.find((one) => one.documentType === "beo")?.isDefault).toBe(true);
  });

  it("rejects an unknown block kind, priced section and field token (AC6)", async () => {
    const base = await defaultProposal();
    const save = (blocks: unknown[]) => admin.call("PUT", `/api/document-templates/${base.id}`, { name: base.name, content: { ...base.draft, blocks } });
    for (const blocks of [
      [{ id: "x", kind: "poster" }],
      [{ id: "x", kind: "priced", section: "desserts", heading: "DESSERTS" }],
      [{ id: "x", kind: "locked", name: "Bad", content: rich.doc(rich.p("For {shoeSize}")) }],
    ]) {
      const response = await save(blocks);
      expect(response.status).toBe(400);
    }
    const token = await (await save([{ id: "x", kind: "locked", name: "Bad", content: rich.doc(rich.p("For {shoeSize}")) }])).text();
    expect(token).toContain("Unknown field {shoeSize}");
  });
});

// --- FLOW-517 ------------------------------------------------------------------

const newEvent = async () => {
  const juniper = await sam.send<Client>("POST", "/api/clients", { name: "Juniper & Co.", kind: "organization", contacts: [] }, 201);
  return sam.send<FlowEvent>("POST", "/api/events", { title: "Winter gala", date: "2026-12-05", startTime: "19:00", endTime: "23:00", guestCount: 45, clientId: juniper.id }, 201);
};
const newProposal = (event: FlowEvent) => sam.send<ProposalDetail>("POST", "/api/proposals", { eventId: event.id, title: "Gala dinner" }, 201);

const files = { docx: { fileName: "Winter gala - Proposal.docx", contentType: DOCX_TYPE, size: 2048 }, pdf: { fileName: "Winter gala - Proposal.pdf", contentType: PDF_TYPE, size: 4096 } };
const saveVersion = async (proposalId: string, document: StructuredContext["document"]) => {
  const ticket = await sam.send<ProposalUploadTicket>("POST", `/api/proposals/${proposalId}/versions`, { ...files, document }, 201);
  for (const upload of ticket.uploads)
    stored.set(decodeURIComponent(new URL(upload.url).pathname.replace("/storage/v1/s3/files/", "")), files[upload.name].size);
  return sam.send<ProposalDetail>("POST", `/api/proposals/${proposalId}/versions/${ticket.versionId}/complete`);
};

describe("FLOW-517 structured proposals", () => {
  it("New from template fills the fields from the event (AC1)", async () => {
    await templates();
    const proposal = await newProposal(await newEvent());
    const fresh = await sam.send<StructuredContext>("POST", `/api/proposals/${proposal.id}/structured/new`, {});
    expect(fresh.versionId).toBeNull();
    expect(fresh.values).toMatchObject({ guestCount: "45", date: "December 5, 2026", startTime: "7:00 PM", endTime: "11:00 PM" });
    expect(fresh.template.name).toBe("Base default proposal");
    expect(fresh.document.templateVersion).toBe(1);
  });

  it("saves as a new version with its files, keeps the earlier one and reports the template version (AC6, AC7 of FLOW-515)", async () => {
    await templates();
    const proposal = await newProposal(await newEvent());
    const fresh = await sam.send<StructuredContext>("POST", `/api/proposals/${proposal.id}/structured/new`, {});
    const first = await saveVersion(proposal.id, { ...fresh.document, values: fresh.values, customSections: [
      { id: "trio", title: "String trio", content: rich.doc(rich.p("A trio plays during dinner.")), lines: [{ id: "l1", name: "String trio", amountCents: 120_000 }] },
    ] });
    const v1 = first.versions.find((version) => version.current)!;
    expect(v1).toMatchObject({ structured: true, templateVersion: 1 });
    expect(v1.docx).not.toBeNull();
    expect(v1.pdf).not.toBeNull();

    // AC4: the custom section is stored as saved.
    const reopened = await sam.send<StructuredContext>("GET", `/api/proposals/${proposal.id}/structured`);
    expect(reopened.versionNumber).toBe(v1.number);
    expect(reopened.document.customSections).toEqual([
      { id: "trio", title: "String trio", content: rich.doc(rich.p("A trio plays during dinner.")), lines: [{ id: "l1", name: "String trio", amountCents: 120_000 }] },
    ]);

    // The template moves on to v2; the saved version still reports v1 (FLOW-515 AC7).
    const base = await defaultProposal();
    await admin.send("PUT", `/api/document-templates/${base.id}`, { name: base.name, content: { ...base.draft, blocks: base.draft.blocks.slice(1) } });
    await admin.send("POST", `/api/document-templates/${base.id}/publish`, {});
    const again = await sam.send<StructuredContext>("GET", `/api/proposals/${proposal.id}/structured`);
    expect(again.template.number).toBe(1);
    expect(again.template.content.blocks[0].id).toBe("header");
    const used = (await admin.send<DocumentTemplate>("GET", `/api/document-templates/${base.id}`)).versions;
    expect(used.find((version) => version.number === 1)?.usedBy).toBe(1);

    // Version n+1; version n is unchanged.
    const second = await saveVersion(proposal.id, { ...reopened.document, schedule: [{ id: "s1", time: "7pm", description: "Doors" }] });
    const numbers = second.versions.map((version) => version.number);
    expect(numbers).toEqual([v1.number + 1, v1.number]);
    const [stored1] = await db.select().from(schema.proposalVersions).where(eq(schema.proposalVersions.id, v1.id));
    expect(stored1.document?.schedule).toEqual([]);
    expect(second.versions[0].current).toBe(true);
  });

  it("refuses a document naming a template version that doesn't exist", async () => {
    await templates();
    const proposal = await newProposal(await newEvent());
    const fresh = await sam.send<StructuredContext>("POST", `/api/proposals/${proposal.id}/structured/new`, {});
    const response = await sam.call("POST", `/api/proposals/${proposal.id}/versions`, { ...files, document: { ...fresh.document, templateVersion: 9 } });
    expect(response.status).toBe(400);
    // A structured version needs both files.
    expect((await sam.call("POST", `/api/proposals/${proposal.id}/versions`, { docx: files.docx, document: fresh.document })).status).toBe(400);
  });

  it("refuses New from template to someone who can't upload versions (AC8)", async () => {
    await templates();
    const proposal = await newProposal(await newEvent());
    expect((await kit.call("POST", `/api/proposals/${proposal.id}/structured/new`, {})).status).toBe(403);
    // A proposal with no structured version has nothing to open.
    expect((await sam.call("GET", `/api/proposals/${proposal.id}/structured`)).status).toBe(409);
  });
});

// --- FLOW-643 ------------------------------------------------------------------

// A ready picture on a record, as the photo upload leaves it.
const picture = async (recordType: string, recordId: string, group = "") => {
  const [row] = await db.insert(schema.attachments).values({
    recordType, recordId, group, fileName: "synthetic.jpg", status: "ready",
    variants: [{ name: "display", key: `${recordType}/${recordId}/${crypto.randomUUID()}-display.jpg`, contentType: "image/jpeg", size: 1000 }],
  }).returning();
  return row.id;
};
const photosOf = (ids: string[]) => ids.map((attachmentId, index) => ({ id: `p${index}`, attachmentId, caption: "" }));

describe("FLOW-643 picture links", () => {
  it("links only pictures on records the viewer can open; the proposal still loads (AC1, AC2)", async () => {
    await templates();
    const event = await newEvent();
    const proposal = await newProposal(event);
    // Sue's event: Sam (Own events) can't open it, the Admin can.
    const suesClient = await sue.send<Client>("POST", "/api/clients", { name: "Synthetic Sue Co.", kind: "organization", contacts: [] }, 201);
    const suesEvent = await sue.send<FlowEvent>("POST", "/api/events", { title: "Sue's launch", date: "2026-12-06", startTime: "18:00", endTime: "21:00", guestCount: 20, clientId: suesClient.id }, 201);
    const own = await picture("event", event.id);
    const foreign = await picture("event", suesEvent.id);
    const fresh = await sam.send<StructuredContext>("POST", `/api/proposals/${proposal.id}/structured/new`, {});
    await saveVersion(proposal.id, { ...fresh.document, values: fresh.values, photos: photosOf([own, foreign]) });

    const asSam = await sam.send<StructuredContext>("GET", `/api/proposals/${proposal.id}/structured`);
    expect(asSam.document.photos.map((photo) => photo.attachmentId)).toEqual([own, foreign]);
    expect(Object.keys(asSam.pictures)).toEqual([own]);
    const asAdmin = await admin.send<StructuredContext>("GET", `/api/proposals/${proposal.id}/structured`);
    expect(Object.keys(asAdmin.pictures).sort()).toEqual([own, foreign].sort());
  });

  it("keeps the template's logo for everyone who can open the document (AC2, template)", async () => {
    const base = await defaultProposal();
    const logo = await picture("document", base.id, "template");
    await admin.send("PUT", `/api/document-templates/${base.id}`, { name: base.name, content: { ...base.draft, style: { ...base.draft.style, logo: { attachmentId: logo, fileName: "logo.png" } } } });
    await admin.send("POST", `/api/document-templates/${base.id}/publish`, {});
    expect(Object.keys((await admin.send<DocumentTemplate>("GET", `/api/document-templates/${base.id}`)).pictures)).toEqual([logo]);
    const proposal = await newProposal(await newEvent());
    const fresh = await sam.send<StructuredContext>("POST", `/api/proposals/${proposal.id}/structured/new`, {});
    expect(Object.keys(fresh.pictures)).toEqual([logo]);
  });

  it("checks each parent record once, not each picture (AC3)", async () => {
    const event = await newEvent();
    let queries = 0;
    const counting = postgres(url, { max: 1, debug: () => { queries += 1; } });
    try {
      const countingDb = drizzle(counting, { schema });
      const actor: Actor = { userId: people.sam, role: "salesperson", employmentType: "full_time" };
      const one = [await picture("event", event.id)];
      const many = [...one];
      for (let index = 0; index < 5; index += 1) many.push(await picture("event", event.id));
      const storageEnv = env as unknown as Parameters<typeof pictureUrls>[2];
      // The connection's own first-use queries (type lookup) aren't the picture check's.
      await counting`select 1`;
      queries = 0;
      expect(Object.keys(await pictureUrls(countingDb, actor, storageEnv, one))).toHaveLength(1);
      const forOne = queries;
      queries = 0;
      expect(Object.keys(await pictureUrls(countingDb, actor, storageEnv, many))).toHaveLength(6);
      expect(queries).toBe(forOne);
      // One load of the pictures and one check of their event.
      expect(forOne).toBe(2);
    } finally {
      await counting.end();
    }
  });
});
