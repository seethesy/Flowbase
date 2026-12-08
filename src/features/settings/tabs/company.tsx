import { paymentMethods, paymentMethodLabels } from "../../../../shared/payments";
import { useEffect, useState, type FormEvent } from "react";
import { companyProfileSchema, MAX_LOGO_LENGTH, type CompanyProfile } from "../../../../shared/settings";
import { settingsApi, useBusinessSettings } from "../../../services/settings";
import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { Button, FormField, Section } from "../../../components/shared";
import { T } from "../../../app/copy";
import { DefaultsCard, SmsSettingsCard } from "./defaults";
import { EmailSettings } from "../../home/notifications";
import { usePermissions } from "../../../app/permissions";
import { messageOf, SaveMessages, useSaveState } from "./common";
import { SettingsFields } from "../settings-fields";
import { LayoutRow } from "../../../app/live-edit/layout-row";

export function CompanyTab() {
  const manage = usePermissions().can("settings.manage");
  return <PageGrid pageKey="settings.company">
    {manage && <Block id="company" name="Company" h={14}><CompanySettings /></Block>}
    <Block id="email-settings" name="Email settings" h={14}>
      <EmailSettings collapsible title={<T id="settings.settings-page.email-settings">Email settings</T>} />
    </Block>
    {manage && <Block id="defaults" name="Defaults" h={16}><DefaultsCard /></Block>}
    {manage && <Block id="sms-settings" name="SMS settings" h={10}><SmsSettingsCard /></Block>}
  </PageGrid>;
}

// Reads an image file, scales it to fit 600 × 240 and re-encodes it, so only a
// small PNG (or JPEG, when that's smaller) is stored.
async function resizeLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 600 / image.width, 240 / image.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    if (png.length <= MAX_LOGO_LENGTH) return png;
    const jpeg = canvas.toDataURL("image/jpeg", 0.85);
    if (jpeg.length <= MAX_LOGO_LENGTH) return jpeg;
    throw new Error("This logo is too detailed to store. Try a simpler image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function CompanySettings() {
  const settings = useBusinessSettings();
  const [draft, setDraft] = useState<CompanyProfile>(settings.company);
  useEffect(() => setDraft(settings.company), [settings.company]);
  const save = useSaveState();
  const set = <K extends keyof CompanyProfile>(key: K, value: CompanyProfile[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = companyProfileSchema.safeParse(draft);
    if (!parsed.success) return save.fail(parsed.error.issues[0].message);
    await save.run(() => settingsApi.saveCompany(parsed.data), "Company profile saved.");
  };
  const fields = [
    { id: "company-name", content: <FormField label={<T id="settings.company-settings.company-name">Company name *</T>}>
      <input value={draft.name} maxLength={200} onChange={(e) => set("name", e.target.value)} />
    </FormField> },
    { id: "website", content: <FormField label={<T id="settings.company-settings.website">Website</T>}>
      <input value={draft.website} maxLength={200} onChange={(e) => set("website", e.target.value)} />
    </FormField> },
    { id: "sales-contact", content: <FormField label={<T id="settings.company-settings.sales-contact">Sales contact</T>} hint={<T id="settings.company-settings.e-g-sales-sales-phone">e.g. Sales · sales@… · phone</T>}>
      <textarea rows={2} value={draft.salesContact} maxLength={500} onChange={(e) => set("salesContact", e.target.value)} />
    </FormField> },
    { id: "invoice-address", content: <FormField label={<T id="settings.company-settings.address">Company address</T>}><textarea value={draft.address} onChange={(e) => set("address", e.target.value)} /></FormField> },
    { id: "company-email", content: <FormField label={<T id="settings.company-settings.company-email">Email</T>}>
      <input type="email" value={draft.email} maxLength={254} onChange={(e) => set("email", e.target.value)} />
    </FormField> },
    { id: "company-phone", content: <FormField label={<T id="settings.company-settings.company-phone">Phone</T>}>
      <input type="tel" value={draft.phone} maxLength={50} onChange={(e) => set("phone", e.target.value)} />
    </FormField> },
    { id: "invoice-payment-text", content: <div className="invoice-payment-settings"><h3><T id="settings.company-settings.invoices">Invoices</T></h3>
      {paymentMethods.map((method) => <FormField key={method} label={paymentMethodLabels[method]}><textarea value={draft.invoicePaymentText[method]} onChange={(e) => set("invoicePaymentText", { ...draft.invoicePaymentText, [method]: e.target.value })} maxLength={4000} /></FormField>)}
    </div> },
    { id: "logo", content: <><FormField label={<T id="settings.company-settings.logo">Logo</T>} hint={<T id="settings.company-settings.png-jpeg-or-webp-resized">PNG, JPEG or WebP; resized before saving.</T>}>
      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        resizeLogo(file).then((logo) => set("logo", logo), (error) => save.fail(messageOf(error)));
      }} />
    </FormField>
      {draft.logo && <div className="settings-logo">
        <img src={draft.logo} alt="Logo preview" />
        <LayoutRow rowKey="company.logo-actions"><Button type="button" variant="outline" onClick={() => set("logo", null)}>
          <T id="settings.company-settings.remove-logo">Remove logo</T>
        </Button></LayoutRow>
      </div>}</> },
  ];
  return (
    <Section title={<T id="settings.company-settings.company-profile">Company profile</T>} collapsible>
      <LayoutRow rowKey="company.hint"><p className="settings-hint"><T id="settings.company-settings.shown-at-the-top-of">Shown at the top of printed documents.</T></p></LayoutRow>
      <form className="settings-form" noValidate onSubmit={(e) => void submit(e)}>
        <SaveMessages error={save.error} notice={save.notice} />
        <SettingsFields cardKey="company" fields={fields}>
          <div className="form-grid">{fields[0].content}{fields[1].content}</div>
          {fields.slice(2).map((field) => <div key={field.id}>{field.content}</div>)}
        </SettingsFields>
        <div className="form-actions">
          <LayoutRow rowKey="company.actions"><Button type="submit" disabled={save.busy}>
            <T id="settings.company-settings.save-company-profile">Save company profile</T>
          </Button></LayoutRow>
        </div>
      </form>
    </Section>
  );
}
