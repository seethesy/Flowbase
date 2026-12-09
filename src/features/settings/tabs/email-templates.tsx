import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import {
  emailAudienceLabels,
  emailAudiences,
  emailFieldLabels,
  emailFieldsFor,
  fieldToken,
  type EmailAudience,
  type EmailField,
  type EmailTemplate,
} from "../../../../shared/email-templates";
import { T, useCopy } from "../../../app/copy";
import { usePermissions } from "../../../app/permissions";
import type { Action } from "../../../../shared/policy";
import { useResource } from "../../../app/useResource";
import { Button, DetailDrawer, ErrorText, LoadingSkeleton, confirmDialog } from "../../../components/shared";
import { RichTextEditor } from "../../../components/rich-text/RichTextEditor";
import { emptyRichText, type RichTextDoc } from "../../../components/rich-text/extensions";
import { Dropdown } from "../../../components/ui/Dropdown";
import { RoundCheck } from "../../../components/ui/round-check";
import { emailTemplatesApi } from "../../../services/email-templates";
import { useSaveState } from "./common";
import "../../common/email-draft.css";

// FLOW-807: Settings › Templates › Email templates. Clients templates are kept
// by the Admin and Sales Managers (email_templates.manage), Influencers
// templates by anyone who may change Marketing (marketing.write). A template is
// shared with everyone who drafts emails, or kept to its owner.

export const emailTemplateAudiences = (can: (action: Action) => boolean): EmailAudience[] =>
  emailAudiences.filter((audience) => can(audience === "clients" ? "email_templates.manage" : "marketing.write"));

export function EmailTemplatesSection() {
  const { can } = usePermissions();
  const audiences = emailTemplateAudiences(can);
  const list = useResource(["email-templates"], () => emailTemplatesApi.list());
  const [editing, setEditing] = useState<EmailTemplate | "new" | null>(null);
  if (!audiences.length) return null;
  return (
    <section className="email-templates" aria-label="Email templates">
      <div className="email-templates-head">
        <div>
          <h2><T id="email-templates.title">Email templates</T></h2>
          <p className="muted">
            <T id="email-templates.hint">{"Emails people send again and again. Fields like {{client_first_name}} fill in from the event when someone drafts an email."}</T>
          </p>
        </div>
        <Button variant="outline" onClick={() => setEditing("new")}>
          <Plus size={14} aria-hidden /><T id="email-templates.new">New email template</T>
        </Button>
      </div>
      {list.error ? <ErrorText message={list.error} /> : !list.data ? <LoadingSkeleton compact /> : audiences.map((audience) => {
        const rows = list.data!.filter((one) => one.audience === audience);
        return (
          <div key={audience} className="email-templates-group">
            <h3>{emailAudienceLabels[audience]}</h3>
            {rows.length ? (
              <ul>
                {rows.map((one) => (
                  <li key={one.id}>
                    <div>
                      <strong>{one.name}</strong>
                      <small className="muted">
                        {one.subject || <T id="email-templates.no-subject">No subject</T>}
                        {" · "}
                        {one.shared
                          ? <T id="email-templates.shared">Shared</T>
                          : <T id="email-templates.personal" values={{ owner: one.ownerName ?? "its owner" }}>{"Personal ({owner})"}</T>}
                      </small>
                    </div>
                    {one.canEdit && (
                      <Button variant="ghost" aria-label={`Edit ${one.name}`} onClick={() => setEditing(one)}>
                        <T id="email-templates.edit">Edit</T>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="muted"><T id="email-templates.none">No templates yet.</T></p>}
          </div>
        );
      })}
      {editing && (
        <EmailTemplateCard
          template={editing === "new" ? null : editing}
          audiences={audiences}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); list.reload(); }}
        />
      )}
    </section>
  );
}

// "Insert field": the audience's fill-in fields, put in as {{key}}.
export function FieldPicker({ audience, label, onPick }: { audience: EmailAudience; label: string; onPick: (token: string) => void }) {
  const placeholder = useCopy("email-templates.insert-field", "Insert field");
  return (
    <Dropdown aria-label={label} value="" placeholder={placeholder}
      options={emailFieldsFor(audience).map((field: EmailField) => ({ value: field, label: emailFieldLabels[field] }))}
      onChange={(event) => { if (event.target.value) onPick(fieldToken(event.target.value as EmailField)); }} />
  );
}

function EmailTemplateCard({ template, audiences, onClose, onSaved }: {
  template: EmailTemplate | null;
  audiences: EmailAudience[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(template?.name ?? "");
  const [audience, setAudience] = useState<EmailAudience>(template?.audience ?? audiences[0]);
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState<RichTextDoc>((template?.body as RichTextDoc | undefined) ?? emptyRichText);
  const [shared, setShared] = useState(template?.shared ?? true);
  const save = useSaveState();
  const subjectBox = useRef<HTMLInputElement>(null);
  // Where the field goes: the caret as it was after the last key or click in
  // the box while it had focus (a drag ends in a mouse up). Picking from the
  // menu moves focus off the box first, and the browser answers 0 for the
  // selection of a box that has lost focus or that a script filled in rather
  // than typed into, so no reading is taken on change, select or blur, only
  // on those two events and only while the box is the active element;
  // nothing remembered puts the field at the end.
  const caret = useRef<{ start: number; end: number } | null>(null);
  const rememberCaret = () => {
    const box = subjectBox.current;
    if (!box || document.activeElement !== box) return;
    const start = box.selectionStart ?? box.value.length;
    caret.current = { start, end: box.selectionEnd ?? start };
  };
  const insertInSubject = (token: string) => {
    const at = Math.min(caret.current?.start ?? subject.length, subject.length);
    const end = Math.min(Math.max(caret.current?.end ?? at, at), subject.length);
    setSubject(subject.slice(0, at) + token + subject.slice(end));
    caret.current = { start: at + token.length, end: at + token.length };
  };
  const submit = async () => {
    if (!name.trim()) return save.fail("Enter a name.");
    const input = { name: name.trim(), audience, subject, body, shared };
    const ok = await save.run(() => (template ? emailTemplatesApi.update(template.id, input) : emailTemplatesApi.create(input)), "Saved.");
    if (ok) onSaved();
  };
  const remove = async () => {
    if (!template) return;
    const sure = await confirmDialog({
      title: <T id="email-templates.delete.title">Delete this email template?</T>,
      body: <T id="email-templates.delete.body">No one can draft from it after this. Emails already drafted stay in each event's activity.</T>,
      confirmLabel: <T id="email-templates.delete.confirm">Delete</T>,
      tone: "danger",
    });
    if (!sure) return;
    if (await save.run(() => emailTemplatesApi.archive(template.id), "Deleted.")) onSaved();
  };
  return (
    <DetailDrawer open card="lg" failed={save.error} onClose={onClose}
      title={template ? <T id="email-templates.card.edit">Edit email template</T> : <T id="email-templates.card.new">New email template</T>}
      footer={<>
        {template && (
          <span className="form-actions__note">
            <Button variant="destructive-outline" type="button" disabled={save.busy} onClick={() => void remove()}><T id="email-templates.card.delete">Delete</T></Button>
          </span>
        )}
        <Button variant="outline" type="button" onClick={onClose}><T id="email-templates.card.cancel">Cancel</T></Button>
        <Button type="button" disabled={save.busy} onClick={() => void submit()}><T id="email-templates.card.save">Save template</T></Button>
      </>}>
      <div className="email-template-form">
        <ErrorText message={save.error} />
        <label className="form-field">
          <span><T id="email-templates.card.name">Name</T></span>
          <input value={name} maxLength={120} autoFocus onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="form-field">
          <span><T id="email-templates.card.audience">For</T></span>
          <Dropdown aria-label="For" value={audience} disabled={audiences.length < 2}
            onChange={(event) => setAudience(event.target.value as EmailAudience)}
            options={audiences.map((one) => ({ value: one, label: emailAudienceLabels[one] }))} />
        </label>
        <div className="form-field">
          <span id="email-template-subject"><T id="email-templates.card.subject">Subject</T></span>
          <div className="email-template-subject">
            <input ref={subjectBox} aria-labelledby="email-template-subject" value={subject} maxLength={300}
              onChange={(event) => setSubject(event.target.value)}
              onKeyUp={rememberCaret} onMouseUp={rememberCaret} />
            <FieldPicker audience={audience} label="Insert field in subject" onPick={insertInSubject} />
          </div>
        </div>
        <div className="form-field">
          <span><T id="email-templates.card.body">Message</T></span>
          <RichTextEditor label="Message" value={body} onChange={setBody}
            tools={(insert) => <FieldPicker audience={audience} label="Insert field in message" onPick={insert} />} />
        </div>
        <label className="email-template-shared">
          <RoundCheck checked={shared} aria-label="Shared with everyone" onChange={(event) => setShared(event.target.checked)} />
          <span><T id="email-templates.card.shared">Shared with everyone who drafts emails</T></span>
        </label>
        {!shared && <p className="muted"><T id="email-templates.card.personal-hint">Only you will see this template.</T></p>}
      </div>
    </DetailDrawer>
  );
}
