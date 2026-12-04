import { test, expect } from "../auth-fixture";
import { randomUUID } from "node:crypto";
import { answerDialog } from "../dialog";

// A valid one-page PDF (FLOW-448: the document page draws every page).
const onePagePdf = (() => {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << >> >>",
    "<< /Length 27 >>\nstream\n0 0 1 rg 20 20 160 160 re f\nendstream",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body, "latin1");
})();

test("the Documents library shows types, filters and an upload form", async ({ page }) => {
  await page.goto("/#/documents");
  await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
  await expect(page.getByRole("button", { name: /All \d+/ })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Linked to" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Uploaded by" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Updated" })).toBeVisible();
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("PDF, Word, Excel, JPG, PNG or HEIC. Maximum 25 MB.")).toBeVisible();
  await expect(drawer.getByRole("combobox", { name: "Type" })).toBeVisible();
});

test("uploads, previews, deletes and restores a document", async ({ page }) => {
  const documents: { id: string; name: string; docType: string; recordType: string; recordId: string;
    protected: boolean; updatedAt: string; versions: { id: string; number: number; fileName: string;
      size: number; contentType: string; url: string; downloadUrl: string; createdAt: string; uploadedBy: string | null; uploaderName: string | null }[] }[] = [];
  const pending = new Map<string, { id: string; name: string; docType: string; fileName: string; size: number }>();
  const archived = new Map<string, typeof documents[number]>();
  const now = new Date().toISOString();
  let downloads = 0;
  page.on("download", () => { downloads += 1; });
  await page.route("**/r2-mock/**", (route) => route.fulfill({ status: 200, body: onePagePdf, contentType: "application/pdf" }));
  await page.route("**/api/documents**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const [, , , id, action] = url.pathname.split("/");
    if (request.method() === "GET" && !id) return route.fulfill({ json: documents });
    if (request.method() === "GET" && id && !action) {
      const document = documents.find((entry) => entry.id === id);
      return document ? route.fulfill({ json: document }) : route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "Document not found." } } });
    }
    if (request.method() === "POST" && !id) {
      const input = request.postDataJSON() as { name: string; docType: string; fileName: string; size: number };
      const uploadId = randomUUID();
      pending.set(uploadId, { id: randomUUID(), ...input });
      return route.fulfill({ status: 201, json: { id: uploadId, url: `${url.origin}/r2-mock/file.pdf`, headers: { "Content-Type": "application/pdf" } } });
    }
    if (action === "complete") {
      const upload = pending.get(id)!;
      const document = { id: upload.id, name: upload.name, docType: upload.docType,
        recordType: "document", recordId: upload.id, protected: false, updatedAt: now,
        versions: [{ id, number: 1, fileName: upload.fileName, size: upload.size,
          contentType: "application/pdf", url: `${url.origin}/r2-mock/file.pdf`, downloadUrl: `${url.origin}/r2-mock/file.pdf?download`, createdAt: now,
          uploadedBy: null, uploaderName: null }] };
      documents.push(document);
      return route.fulfill({ json: document });
    }
    if (request.method() === "PATCH" && id) {
      const document = documents.find((entry) => entry.id === id)!;
      Object.assign(document, request.postDataJSON());
      return route.fulfill({ json: document });
    }
    if (action === "archive" || action === "restore") {
      const document = action === "archive" ? documents.find((entry) => entry.id === id)! : archived.get(id)!;
      if (action === "archive") { documents.splice(documents.indexOf(document), 1); archived.set(id, document); }
      else { documents.push(document); archived.delete(id); }
      return route.fulfill({ json: { id, restored: action === "restore" } });
    }
    return route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "Not found" } } });
  });
  await page.goto("/#/documents");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await drawer.locator('input[type="file"]').setInputFiles({ name: "synthetic.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") });
  await drawer.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("row", { name: /synthetic.pdf/ })).toBeVisible();
  const uploadedRow = page.locator("tbody tr").first();
  await uploadedRow.getByRole("button", { name: "synthetic.pdf" }).click();
  await uploadedRow.getByRole("textbox").fill("Synthetic contract");
  await uploadedRow.getByRole("textbox").press("Enter");
  await expect(page.getByRole("row", { name: /Synthetic contract/ })).toBeVisible();
  // FLOW-369: no Open column; a plain cell (File) opens the document.
  await page.getByRole("row", { name: /Synthetic contract/ }).getByRole("cell").nth(2).click();
  // FLOW-448 AC1: the panel has the preview, then Open and Delete with space
  // between them, and no Versions list or Upload new version.
  const panel = page.getByRole("dialog");
  await expect(panel.getByTitle("Document preview")).toBeVisible();
  await expect(panel.getByText("Versions")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Upload new version" })).toHaveCount(0);
  const open = await panel.getByRole("button", { name: "Open", exact: true }).boundingBox();
  const remove = await panel.getByRole("button", { name: "Delete" }).boundingBox();
  expect(remove!.x - (open!.x + open!.width)).toBeGreaterThan(16);
  // FLOW-449: Delete is red (white on #a91e34).
  await expect(panel.getByRole("button", { name: "Delete" })).toHaveCSS("background-color", "rgb(169, 30, 52)");
  await expect(panel.getByRole("button", { name: "Delete" })).toHaveCSS("color", "rgb(255, 255, 255)");
  await panel.getByRole("button", { name: "Delete" }).click();
  await answerDialog(page, "Delete");
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("row", { name: /Synthetic contract/ })).toBeVisible();
  // AC2: Open goes to the document's own page with the whole PDF; a reload
  // keeps it and Back returns to Documents.
  await page.getByRole("row", { name: /Synthetic contract/ }).getByRole("cell").nth(2).click();
  await page.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
  const id = documents[0].id;
  await expect(page).toHaveURL(new RegExp(`#/documents/${id}$`));
  // Headless Chromium has no PDF viewer, so the panel's inline preview (an
  // iframe) is saved as a download there; real browsers show it (the signed
  // link says "inline", tests/worker/presign.test.ts). From here on nothing
  // may download: the page draws the PDF itself.
  downloads = 0;
  await expect(page.getByRole("heading", { name: "synthetic.pdf" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Page 1 of 1" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("img", { name: "Page 1 of 1" })).toBeVisible();
  // Q1 A: Download, Upload new version and Delete; earlier versions in History.
  await expect(page.getByRole("link", { name: "Download", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload new version" })).toBeVisible();
  await page.getByText(/History \(1 versions?\)/).click();
  await expect(page.getByText("Version 1: synthetic.pdf")).toBeVisible();
  await page.locator(".back-link").click();
  await expect(page).toHaveURL(/#\/documents$/);
  // Delete from the page returns to Documents with its Undo.
  await page.goto(`/#/documents/${id}`);
  await page.getByRole("button", { name: "Delete" }).click();
  await answerDialog(page, "Delete");
  await expect(page).toHaveURL(/#\/documents\?deleted=/);
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  // AC4: opening the document page never downloaded anything.
  expect(downloads).toBe(0);
});

// FLOW-448 AC3: a Proposal document opens its proposal page (FLOW-443).
test("opens a proposal document on its proposal page", async ({ page }) => {
  const proposalId = randomUUID();
  const now = new Date().toISOString();
  const document = { id: proposalId, name: "Gala proposal", docType: "proposal", recordType: "event", recordId: randomUUID(),
    protected: false, updatedAt: now, proposalId, versions: [{ id: randomUUID(), number: 1, fileName: "Gala.pdf", size: 10,
      contentType: "application/pdf", url: null, downloadUrl: null, createdAt: now, uploadedBy: null, uploaderName: null }] };
  await page.route("**/api/documents**", (route) => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith("/documents") ? [document] : document }));
  await page.goto("/#/documents");
  await page.getByRole("row", { name: /Gala proposal/ }).getByRole("cell").nth(2).click();
  await page.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/proposals/${proposalId}$`));
  // The document page's address forwards there too.
  await page.goto(`/#/documents/${proposalId}`);
  await expect(page).toHaveURL(new RegExp(`#/proposals/${proposalId}$`));
});

test("an upload that can't reach storage shows why and leaves no document (FLOW-331)", async ({ page }) => {
  const cancelled: string[] = [];
  const uploadId = randomUUID();
  // The browser's "Failed to fetch": a missing CORS rule or no network.
  await page.route("**/r2-mock/**", (route) => route.abort("failed"));
  await page.route("**/api/documents**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const [, , , id, action] = url.pathname.split("/");
    if (request.method() === "GET" && !id) return route.fulfill({ json: [] });
    if (request.method() === "POST" && !id)
      return route.fulfill({ status: 201, json: { id: uploadId, url: `${url.origin}/r2-mock/file.pdf`, headers: { "Content-Type": "application/pdf" } } });
    if (action === "cancel") {
      cancelled.push(id);
      return route.fulfill({ json: { id, cancelled: true } });
    }
    return route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "Not found" } } });
  });
  await page.goto("/#/documents");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await drawer.locator('input[type="file"]').setInputFiles({ name: "synthetic.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") });
  await drawer.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(drawer.getByRole("alert")).toHaveText("The file couldn't reach storage. Try again, or ask an Admin to check file storage settings.");
  expect(cancelled).toEqual([uploadId]);
  await expect(page.getByRole("row", { name: /synthetic.pdf/ })).toHaveCount(0);
  // The drawer stays open with the file, so the user can retry.
  await expect(drawer.getByRole("button", { name: "Upload", exact: true })).toBeEnabled();
});
