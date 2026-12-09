import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Mail, SquareArrowOutUpRight } from "lucide-react";
import {
  bodyText,
  fillText,
  gmailComposeUrl,
  missingFields,
  previewParts,
  type EmailFill,
  type EmailTemplate,
} from "../../../shared/email-templates";
import { T, useCopy } from "../../app/copy";
import { usePermissions } from "../../app/permissions";
import { useResource } from "../../app/useResource";
import { Button, DetailDrawer, ErrorText, LoadingSkeleton } from "../../components/shared";
import { Dropdown } from "../../components/ui/Dropdown";
import { emailTemplatesApi } from "../../services/email-templates";
import "./email-draft.css";

// FLOW-807: Email on the event page and the lead card. A centered card: pick a
// Clients template, the fields fill in from the event (an empty one shows as
// "[Event date]", highlighted in the preview), edit the text, then Open in
// Gmail (its compose window, in a new tab) or Copy. Nothing is sent from the
// app. Each draft is noted in the event's communication log.

export function EmailButton({ eventId }: { eventId: string }) {
  const { can } = usePermissions();
  const [open, setOpen] = useState(false);
  if (!can("clients.read")) return null;
  return <>
    <Button variant="outline" onClick={() => setOpen(true)}><Mail size={14} aria-hidden /><T id="email-draft.open">Email</T></Button>
    {open && <EmailDraftCard eventId={eventId} onClose={() => setOpen(false)} />}
  </>;
}

type Draft = { to: string; subject: string; body: string };
export const draftFrom = (template: EmailTemplate, fill: EmailFill): Draft => ({
  to: fill.to,
  subject: fillText(template.subject, fill.values),
  body: fillText(bodyText(template.body), fill.values),
});

// The filled text with every missing field marked.
export function FilledPreview({ text }: { text: string }) {
  return <>{previewParts(text).map((part, index) => part.missing
    ? <mark key={index} className="email-missing">{part.text}</mark>
    : <span key={index}>{part.text}</span>)}</>;
}

function EmailDraftCard({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const { can } = usePermissions();
  const client = useQueryClient();
  const templates = useResource(["email-templates", "clients"], () => emailTemplatesApi.list("clients"));
  const fill = useResource(["email-fill", eventId], () => emailTemplatesApi.fill(eventId));
  const [templateId, setTemplateId] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const logged = useRef(new Set<string>());
  const pickPlaceholder = useCopy("email-draft.pick", "Pick a template");
  const template = templates.data?.find((one) => one.id === templateId) ?? null;

  const pick = (id: string) => {
    const chosen = templates.data?.find((one) => one.id === id);
    setTemplateId(id);
    setNotice("");
    if (chosen && fill.data) setDraft(draftFrom(chosen, fill.data));
  };
  const set = (key: keyof Draft, value: string) => setDraft((current) => (current ? { ...current, [key]: value } : current));
  // Logged once per template: "Email drafted from Proposal sent".
  const noteUse = async () => {
    if (!template || !can("clients.write") || logged.current.has(template.id)) return;
    logged.current.add(template.id);
    try {
      await emailTemplatesApi.used(template.id, eventId);
      void client.invalidateQueries({ queryKey: ["communications", "eventId", eventId] });
    } catch (cause) {
      logged.current.delete(template.id);
      setError((cause as Error).message);
    }
  };
  const gmail = draft ? gmailComposeUrl(draft) : null;
  const missing = draft ? missingFields(`${draft.subject}\n${draft.body}`) : [];
  const openGmail = () => {
    if (!gmail) return;
    window.open(gmail, "_blank", "noopener,noreferrer");
    void noteUse();
  };
  const copy = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
      setNotice("Copied. Paste it into your email.");
      void noteUse();
    } catch {
      setError("Couldn't copy. Select the text and copy it yourself.");
    }
  };

  const loading = !templates.data || !fill.data;
  return (
    <DetailDrawer open card="lg" onClose={onClose}
      title={<T id="email-draft.title">Draft an email</T>}
      description={<T id="email-draft.description">Pick a template. The fields fill in from this event; edit anything before you send it from Gmail.</T>}
      footer={<>
        {draft && !gmail && <span className="form-actions__note"><T id="email-draft.too-long">Too long for a Gmail link. Copy it instead.</T></span>}
        <Button variant="outline" type="button" disabled={!draft} onClick={() => void copy()}><Copy size={14} aria-hidden /><T id="email-draft.copy">Copy</T></Button>
        <Button type="button" disabled={!gmail} onClick={openGmail}><SquareArrowOutUpRight size={14} aria-hidden /><T id="email-draft.gmail">Open in Gmail</T></Button>
      </>}>
      <ErrorText message={templates.error || fill.error || error} />
      {loading ? (!templates.error && !fill.error && <LoadingSkeleton compact />) : (
        <div className="email-draft">
          <label className="form-field">
            <span><T id="email-draft.template">Template</T></span>
            <Dropdown aria-label="Template" value={templateId} placeholder={pickPlaceholder}
              options={templates.data!.map((one) => ({ value: one.id, label: one.name, text: one.name }))}
              onChange={(event) => pick(event.target.value)} />
          </label>
          {!templates.data!.length && <p className="muted"><T id="email-draft.no-templates">No email templates yet. They're made in Settings › Templates.</T></p>}
          {draft && <>
            <label className="form-field">
              <span><T id="email-draft.to">To</T></span>
              <input type="email" value={draft.to} onChange={(event) => set("to", event.target.value)} />
            </label>
            <label className="form-field">
              <span><T id="email-draft.subject">Subject</T></span>
              <input value={draft.subject} onChange={(event) => set("subject", event.target.value)} />
            </label>
            <label className="form-field">
              <span><T id="email-draft.body">Message</T></span>
              <textarea rows={10} value={draft.body} onChange={(event) => set("body", event.target.value)} />
            </label>
            <section className="email-draft-preview" aria-label="Preview">
              <h3><T id="email-draft.preview">Preview</T></h3>
              {missing.length > 0 && (
                <p className="email-draft-missing" role="note">
                  <T id="email-draft.missing" values={{ count: missing.length }}>{"{count} field(s) have no value. They're highlighted: type them in before you send."}</T>
                </p>
              )}
              <p className="email-draft-subject"><strong><FilledPreview text={draft.subject} /></strong></p>
              <div className="email-draft-body"><FilledPreview text={draft.body} /></div>
            </section>
            {notice && <p role="status">{notice}</p>}
          </>}
        </div>
      )}
    </DetailDrawer>
  );
}
