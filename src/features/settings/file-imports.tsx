import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { FlowEvent } from "../../../shared/core-records";
import { extractBeo, eventFromSummary } from "../../../shared/beo-import";
import {
  checkProposalFiles,
  importedProposalStage,
  proposalStageLabels,
  proposalStages,
  type ProposalStage,
} from "../../../shared/proposals";
import {
  importOutcomeLabels,
  matchByName,
  matchByText,
  matchEvent,
  outcomesCsv,
  pairFiles,
  parseFileName,
  type FileOutcome,
} from "../../../shared/import-file-match";
import { useResource } from "../../app/useResource";
import { usePermissions } from "../../app/permissions";
import { LabelT, T } from "../../app/copy";
import { Button, ErrorText, FormDrawer, LoadingSkeleton, PageHeader, Section } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { allPages, eventsApi } from "../../services/core";
import { proposalsApi, uploadProposalVersion } from "../../services/proposals";
import { beoApi } from "../../services/beo";
import { uploadDocument } from "../../services/documents";
import { useUploadError } from "../common/upload-error";
import { readBeoFile } from "../beo/beo-import-read";
import { BeoReviewFields, reviewedValues, reviewOf, type Review } from "../beo/import-beo";
import { date as eventDay } from "../events/event-format";
import "../inventory/inventory.css";
import "./imports.css";

// Bulk file imports on Settings › Imports (FLOW-403), Admin only: many proposal
// files or many BEO files at once. Each file is matched to its event in the
// browser, from its name ("Luana_ Holiday Party 12.5.docx") and, failing that,
// its text; a review lists every file with its event (searchable, or Skip).
// Every file must be matched or skipped before Confirm (AC3). Nothing is stored
// until then; Confirm goes through the usual upload and import paths, and a
// summary lists each file's outcome, downloadable as CSV (AC4).

const SKIP = "skip";
const adminOnly = <p role="alert"><T id="imports.files.admin-only">Only an Admin can import files.</T></p>;

function useAllEvents() {
  return useResource(["events", "file-import"], () => allPages((cursor) => eventsApi.list({}, cursor)), { reference: true });
}

const eventText = (event: FlowEvent) => `${event.title} · ${eventDay(event.date)}`;

// The searchable event choice of a row: an event, or Skip.
function EventChoice({ label, events, eventId, skip, onChange }: {
  label: string;
  events: FlowEvent[];
  eventId: string | null;
  skip: boolean;
  onChange: (choice: { eventId: string | null; skip: boolean }) => void;
}) {
  return (
    <Dropdown
      aria-label={label}
      searchable
      value={skip ? SKIP : (eventId ?? "")}
      options={[
        { value: "", label: <T id="imports.files.choose-event">Choose an event</T>, text: "Choose an event" },
        { value: SKIP, label: <T id="imports.files.skip">Skip this file</T>, text: "Skip this file" },
        ...events.map((event) => ({ value: event.id, label: eventText(event), text: eventText(event) })),
      ]}
      onValueChange={(value) => onChange(value === SKIP ? { eventId, skip: true } : { eventId: value || null, skip: false })}
    />
  );
}

type How = "name" | "text" | "picked" | null;
function MatchNote({ how }: { how: How }) {
  if (how === "picked") return null;
  if (how === "name") return <small className="muted"><T id="imports.files.matched-by-name">Matched by file name</T></small>;
  if (how === "text") return <small className="muted"><T id="imports.files.matched-by-text">Matched by the text</T></small>;
  return <small className="muted"><T id="imports.files.no-match">No match: choose the event or skip</T></small>;
}

function FilePicker({ label, onFiles, busy }: { label: string; onFiles: (files: File[]) => void; busy: boolean }) {
  return (
    <Section title={<T id="imports.files.choose-files">Choose files</T>}>
      <p className="muted"><T id="imports.files.choose-files-hint">Word (.docx) and PDF files. Nothing is saved until you confirm.</T></p>
      <input aria-label={label} type="file" multiple disabled={busy}
        accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => onFiles([...(e.target.files ?? [])])} />
      {busy && <p role="status"><T id="imports.files.reading">Reading the files…</T></p>}
    </Section>
  );
}

// AC4: every file's outcome, and the same as a CSV file.
function OutcomeSummary({ outcomes, name }: { outcomes: FileOutcome[]; name: string }) {
  const counts = useMemo(() => {
    const count = (outcome: FileOutcome["outcome"]) => outcomes.filter((row) => row.outcome === outcome).length;
    return { created: count("created"), versions: count("version_added"), replaced: count("replaced"), skipped: count("skipped"), failed: count("failed") };
  }, [outcomes]);
  const download = () => {
    const url = URL.createObjectURL(new Blob([outcomesCsv(outcomes)], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name} import summary.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Section title={<T id="imports.files.summary">Import summary</T>}>
      <p role="status">
        <T id="imports.files.summary-counts" values={counts}>{"{created} created, {versions} versions added, {replaced} replaced, {skipped} skipped, {failed} failed."}</T>
      </p>
      <Button variant="outline" onClick={download}><T id="imports.files.download-csv">Download summary (CSV)</T></Button>
      <div className="table-scroll">
        <table className="stock-table" aria-label="Import summary">
          <thead>
            <tr>
              <th><T id="imports.files.column-file">File</T></th>
              <th><T id="imports.files.column-event">Event</T></th>
              <th><T id="imports.files.column-outcome">Outcome</T></th>
              <th><T id="imports.files.column-detail">Detail</T></th>
            </tr>
          </thead>
          <tbody>
            {outcomes.map((row, index) => (
              <tr key={`${row.file}-${index}`}>
                <td>{row.file}</td>
                <td>{row.event}</td>
                <td><LabelT id="labels.import-outcome" value={row.outcome}>{importOutcomeLabels[row.outcome]}</LabelT></td>
                <td>{row.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function Page({ title, subtitle, children }: { title: ReactNode; subtitle: ReactNode; children: ReactNode }) {
  return (
    <>
      <PageHeader eyebrow={<T id="imports.files.imports">Imports</T>} title={title} subtitle={subtitle}>
        <Button asChild variant="outline">
          <Link to="/settings?view=records"><T id="imports.files.all-imports">All imports</T></Link>
        </Button>
      </PageHeader>
      {children}
    </>
  );
}

const textOf = async (file: File) => (await readBeoFile(file)).map((block) => [block.text, ...(block.rows ?? []).flat()].join(" ")).join("\n");
const unmatchedMessage = "Choose the event for every file, or skip it, before importing.";

// ---------- Proposals ----------

type ProposalRow = {
  key: string;
  label: string;
  files: File[];
  title: string;
  eventId: string | null;
  how: How;
  skip: boolean;
  // "" takes the event's status (A1).
  stage: ProposalStage | "";
  // add: a version on the event's proposal (or the one this import made);
  // new: a proposal of its own.
  mode: "add" | "new";
  problem: string;
};

export function ProposalFileImport() {
  return usePermissions().can("imports.run") ? <ProposalFileImportPage /> : adminOnly;
}

function ProposalFileImportPage() {
  const events = useAllEvents();
  const [rows, setRows] = useState<ProposalRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcomes, setOutcomes] = useState<FileOutcome[] | null>(null);
  const uploadError = useUploadError();
  const list = useMemo(() => events.data ?? [], [events.data]);
  const byId = useMemo(() => new Map(list.map((event) => [event.id, event])), [list]);

  const read = async (files: File[]) => {
    setBusy(true);
    setError("");
    setOutcomes(null);
    const next: ProposalRow[] = [];
    for (const group of pairFiles(files)) {
      const hint = parseFileName(group.files[0].name);
      let match = matchEvent(list, hint);
      const word = group.files.find((file) => /\.docx$/i.test(file.name)) ?? group.files[0];
      if (!match.eventId) {
        const text = await textOf(word).catch(() => "");
        match = matchEvent(list, hint, text);
      }
      const problem = checkProposalFiles(group.files) ?? "";
      next.push({
        key: group.base, label: group.files.map((file) => file.name).join(" + "), files: group.files,
        title: hint.title || group.base, eventId: match.eventId, how: match.how, skip: false, stage: "", mode: "add", problem,
      });
    }
    setRows(next);
    setBusy(false);
  };

  const change = (index: number, patch: Partial<ProposalRow>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const confirm = async () => {
    if (rows.some((row) => !row.skip && !row.eventId)) return setError(unmatchedMessage);
    setBusy(true);
    setError("");
    const done: FileOutcome[] = [];
    // The proposal each event's files go on in this import (one per event).
    const made = new Map<string, string>();
    for (const row of rows) {
      const event = row.eventId ? byId.get(row.eventId) : undefined;
      const base = { file: row.label, event: event ? eventText(event) : "" };
      if (row.skip) { done.push({ ...base, outcome: "skipped", detail: "Skipped in the review." }); continue; }
      if (row.problem) { done.push({ ...base, outcome: "failed", detail: row.problem }); continue; }
      if (!event) { done.push({ ...base, outcome: "failed", detail: "The event wasn't found." }); continue; }
      let proposalId: string | undefined;
      let created = false;
      try {
        if (row.mode === "add") {
          proposalId = made.get(event.id);
          if (!proposalId) proposalId = (await proposalsApi.list(event.id)).find((proposal) => proposal.stage !== "lost")?.id;
        }
        if (!proposalId) {
          proposalId = (await proposalsApi.create({ eventId: event.id, title: row.title.trim() || event.title })).id;
          created = true;
        }
        made.set(event.id, proposalId);
        await uploadProposalVersion(proposalId, row.files);
        if (created || row.stage)
          await proposalsApi.importStage(proposalId, { stage: row.stage || importedProposalStage(event.status) });
        done.push({ ...base, outcome: created ? "created" : "version_added", detail: "" });
      } catch (cause) {
        const reason = uploadError(cause);
        done.push({ ...base, outcome: "failed", detail: created ? `The proposal was created, but: ${reason}` : reason });
      }
    }
    setOutcomes(done);
    setRows([]);
    setBusy(false);
  };

  return (
    <Page
      title={<T id="imports.files.proposals-title">Import proposals</T>}
      subtitle={<T id="imports.files.proposals-subtitle">{"Many proposal files at once. A .docx and a PDF with the same name are one version. Each file goes on the event its name (or text) points to."}</T>}
    >
      {events.error ? <ErrorText message={events.error} /> : !events.data ? <LoadingSkeleton /> : (
        <>
          <PageGrid pageKey="imports.files">
          <Block id="files" name="Files" h={6}>
          <FilePicker label="Proposal files" onFiles={read} busy={busy} />
          </Block>
          <Block id="review" name="Review" h={14}>
          {rows.length > 0 && (
            <Section title={<T id="imports.files.review">Review</T>}>
              <ErrorText message={error} />
              <div className="table-scroll">
                <table className="stock-table" aria-label="Proposal files">
                  <thead>
                    <tr>
                      <th><T id="imports.files.column-file">File</T></th>
                      <th><T id="imports.files.column-event">Event</T></th>
                      <th><T id="imports.files.column-title">Title</T></th>
                      <th><T id="imports.files.column-stage">Stage</T></th>
                      <th><T id="imports.files.column-goes-on">Goes on</T></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const event = row.eventId ? byId.get(row.eventId) : undefined;
                      const inherited = importedProposalStage(event?.status);
                      return (
                        <tr key={row.key} aria-label={row.label}>
                          <td>{row.label}{row.problem && <p role="alert" className="error-text">{row.problem}</p>}</td>
                          <td>
                            <EventChoice label={`Event for ${row.label}`} events={list} eventId={row.eventId} skip={row.skip}
                              onChange={(choice) => change(index, { ...choice, how: choice.eventId === row.eventId ? row.how : choice.eventId ? "picked" : null })} />
                            {!row.skip && <MatchNote how={row.how} />}
                          </td>
                          <td><input aria-label={`Title for ${row.label}`} value={row.title} maxLength={200} onChange={(e) => change(index, { title: e.target.value })} /></td>
                          <td>
                            <Dropdown aria-label={`Stage for ${row.label}`} value={row.stage}
                              options={[
                                { value: "", label: `From the event: ${proposalStageLabels[inherited]}`, text: `From the event: ${proposalStageLabels[inherited]}` },
                                ...proposalStages.map((stage) => ({ value: stage, label: proposalStageLabels[stage], text: proposalStageLabels[stage] })),
                              ]}
                              onValueChange={(value) => change(index, { stage: value as ProposalStage | "" })} />
                          </td>
                          <td>
                            <Dropdown aria-label={`Goes on for ${row.label}`} value={row.mode}
                              options={[
                                { value: "add", label: <T id="imports.files.mode-add">{"The event's proposal (new version)"}</T>, text: "The event's proposal (new version)" },
                                { value: "new", label: <T id="imports.files.mode-new">A new proposal</T>, text: "A new proposal" },
                              ]}
                              onValueChange={(value) => change(index, { mode: value as "add" | "new" })} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Button onClick={confirm} disabled={busy}><T id="imports.files.confirm-proposals">Import proposals</T></Button>
            </Section>
          )}
          </Block>
          <Block id="summary" name="Import summary" h={10}>
          {outcomes && <OutcomeSummary outcomes={outcomes} name="Proposals" />}
          </Block>
          </PageGrid>
        </>
      )}
    </Page>
  );
}

// ---------- BEOs ----------

type BeoRow = {
  key: string;
  file: File;
  review: Review | null;
  readError: string;
  eventId: string | null;
  how: How;
  skip: boolean;
  // For an event that already has a BEO: replace it, or skip the file.
  replace: boolean;
};

export function BeoFileImport() {
  return usePermissions().can("imports.run") ? <BeoFileImportPage /> : adminOnly;
}

function BeoFileImportPage() {
  const events = useAllEvents();
  const withBeo = useResource(["beos", "file-import"], async () => new Set((await beoApi.list({ when: "all" })).map((row) => row.eventId)), { reference: true });
  const [rows, setRows] = useState<BeoRow[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcomes, setOutcomes] = useState<FileOutcome[] | null>(null);
  const uploadError = useUploadError();
  const list = useMemo(() => events.data ?? [], [events.data]);
  const byId = useMemo(() => new Map(list.map((event) => [event.id, event])), [list]);
  const hasBeo = (eventId: string | null) => Boolean(eventId && withBeo.data?.has(eventId));

  const read = async (files: File[]) => {
    setBusy(true);
    setError("");
    setOutcomes(null);
    const next: BeoRow[] = [];
    for (const [index, file] of files.entries()) {
      const row: BeoRow = { key: `${index}-${file.name}`, file, review: null, readError: "", eventId: null, how: null, skip: false, replace: false };
      try {
        const blocks = await readBeoFile(file);
        const draft = extractBeo(blocks);
        row.review = reviewOf(file, draft);
        // The name first; then the BEO's own title and date; then its text.
        const hint = parseFileName(file.name);
        let eventId = matchByName(list, hint);
        let how: How = eventId ? "name" : null;
        if (!eventId) {
          const summary = eventFromSummary(draft);
          const [year, month, day] = summary.date ? summary.date.split("-").map(Number) : [null, null, null];
          eventId = matchByName(list, { base: hint.base, title: summary.title, month, day, year })
            ?? matchByText(list, blocks.map((block) => [block.text, ...(block.rows ?? []).flat()].join(" ")).join("\n"));
          how = eventId ? "text" : null;
        }
        row.eventId = eventId;
        row.how = how;
      } catch (cause) {
        row.readError = (cause as Error).message;
      }
      next.push(row);
    }
    setRows(next);
    setBusy(false);
  };

  const change = (index: number, patch: Partial<BeoRow>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const confirm = async () => {
    if (rows.some((row) => !row.skip && !row.readError && !row.eventId)) return setError(unmatchedMessage);
    setBusy(true);
    setError("");
    const done: FileOutcome[] = [];
    const given = new Set<string>();
    for (const row of rows) {
      const event = row.eventId ? byId.get(row.eventId) : undefined;
      const base = { file: row.file.name, event: event ? eventText(event) : "" };
      if (row.skip) { done.push({ ...base, outcome: "skipped", detail: "Skipped in the review." }); continue; }
      if (row.readError || !row.review) { done.push({ ...base, outcome: "failed", detail: row.readError || "The file couldn't be read." }); continue; }
      if (!event) { done.push({ ...base, outcome: "failed", detail: "The event wasn't found." }); continue; }
      const existing = hasBeo(event.id) || given.has(event.id);
      if (existing && !row.replace) {
        done.push({ ...base, outcome: "skipped", detail: given.has(event.id) ? "Another file in this import already gave the event its BEO." : "The event already has a BEO." });
        continue;
      }
      try {
        const result = await beoApi.importFile({ eventId: event.id, ...reviewedValues(row.review) });
        given.add(event.id);
        let detail = "";
        try {
          await uploadDocument(row.file, { name: `BEO - ${event.title}`.slice(0, 200), docType: "beo", recordType: "event", recordId: result.eventId });
        } catch (cause) {
          detail = `The BEO was saved, but the file wasn't stored in Documents: ${uploadError(cause)}`;
        }
        done.push({ ...base, outcome: existing ? "replaced" : "created", detail });
      } catch (cause) {
        done.push({ ...base, outcome: "failed", detail: uploadError(cause) });
      }
    }
    setOutcomes(done);
    setRows([]);
    setBusy(false);
  };

  const reviewing = open !== null ? rows[open] : null;
  return (
    <Page
      title={<T id="imports.files.beos-title">Import BEOs</T>}
      subtitle={<T id="imports.files.beos-subtitle">{"Many BEO files at once. Each is read like Import BEO, matched to its event and can be reviewed before importing."}</T>}
    >
      {events.error || withBeo.error ? <ErrorText message={events.error ?? withBeo.error ?? ""} /> : !events.data || !withBeo.data ? <LoadingSkeleton /> : (
        <>
          <PageGrid pageKey="imports.files">
          <Block id="files" name="Files" h={6}>
          <FilePicker label="BEO files" onFiles={read} busy={busy} />
          </Block>
          <Block id="review" name="Review" h={14}>
          {rows.length > 0 && (
            <Section title={<T id="imports.files.review">Review</T>}>
              <ErrorText message={error} />
              <div className="table-scroll">
                <table className="stock-table" aria-label="BEO files">
                  <thead>
                    <tr>
                      <th><T id="imports.files.column-file">File</T></th>
                      <th><T id="imports.files.column-event">Event</T></th>
                      <th><T id="imports.files.column-existing">Existing BEO</T></th>
                      <th><T id="imports.files.column-review">Review</T></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={row.key} aria-label={row.file.name}>
                        <td>{row.file.name}{row.readError && <p role="alert" className="error-text">{row.readError}</p>}</td>
                        <td>
                          {!row.readError && (
                            <>
                              <EventChoice label={`Event for ${row.file.name}`} events={list} eventId={row.eventId} skip={row.skip}
                                onChange={(choice) => change(index, { ...choice, how: choice.eventId === row.eventId ? row.how : choice.eventId ? "picked" : null })} />
                              {!row.skip && <MatchNote how={row.how} />}
                            </>
                          )}
                        </td>
                        <td>
                          {!row.skip && hasBeo(row.eventId) ? (
                            <Dropdown aria-label={`Existing BEO for ${row.file.name}`} value={row.replace ? "replace" : "skip"}
                              options={[
                                { value: "skip", label: <T id="imports.files.existing-skip">Has a BEO: skip</T>, text: "Has a BEO: skip" },
                                { value: "replace", label: <T id="imports.files.existing-replace">Has a BEO: replace</T>, text: "Has a BEO: replace" },
                              ]}
                              onValueChange={(value) => change(index, { replace: value === "replace" })} />
                          ) : <span className="muted">—</span>}
                        </td>
                        <td>
                          {row.review && (
                            <Button variant="outline" aria-label={`Review ${row.file.name}`} onClick={() => setOpen(index)}>
                              <T id="imports.files.review-file">Review</T>
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button onClick={confirm} disabled={busy}><T id="imports.files.confirm-beos">Import BEOs</T></Button>
            </Section>
          )}
          </Block>
          <Block id="summary" name="Import summary" h={10}>
          {outcomes && <OutcomeSummary outcomes={outcomes} name="BEOs" />}
          </Block>
          </PageGrid>
          {reviewing?.review && open !== null && (
            <FormDrawer wide onClose={() => setOpen(null)}
              title={<T id="imports.files.review-title" values={{ file: reviewing.file.name }}>{"Review {file}"}</T>}
              description={<T id="imports.files.review-description">Fix or skip anything; it is saved when you import the BEOs.</T>}
              onSubmit={() => setOpen(null)}
              saveLabel={<T id="imports.files.review-done">Done</T>}
              cancelLabel={<T id="imports.files.review-close">Close</T>}>
              <BeoReviewFields review={reviewing.review} onChange={(review) => change(open, { review })} />
            </FormDrawer>
          )}
        </>
      )}
    </Page>
  );
}
