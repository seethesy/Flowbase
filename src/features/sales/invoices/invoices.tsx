import { Dialog } from "../../../components/shared/dialog";
import { Dropdown } from "../../../components/ui/Dropdown";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { invoiceBalance, invoiceStatuses, invoiceTotal, type Invoice, type InvoiceContent } from "../../../../shared/invoices";
import { paymentMethodLabels, paymentMethods, type PaymentMethod, formatCents } from "../../../../shared/payments";
import { utcToBusinessTime } from "../../../../shared/time";
import { usePermissions } from "../../../app/permissions";
import { useResource } from "../../../app/useResource";
import { queryClient } from "../../../app/queryClient";
import { InvoiceStatus } from "./invoice-status";
import { T, useCopy } from "../../../app/copy";
import { Block, PageGrid } from "../../../app/live-edit/page-grid";
import { Button, DataTable, ErrorText, FormField, PageHeader } from "../../../components/shared";
import type { ColumnDef } from "@tanstack/react-table";
import { invoicesApi } from "../../../services/invoices";
import { documentsApi } from "../../../services/documents";
import { paymentsApi } from "../../../services/payments";
import { DocumentPreview } from "../../documents/render/document-preview";
import { buildInvoiceModel } from "./invoice-model";
import "./invoices.css";

export function InvoicesPage() {
  const allowed = usePermissions().can("payments.record");
  const resource = useResource(["invoices"], () => invoicesApi.list(), { enabled: allowed });
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [pay, setPay] = useState<Invoice | null>(null);
  const [error, setError] = useState("");
  const allLabel = useCopy("invoices.all", "All");
  const rows = (resource.data ?? []).filter((row) => (status === "all" || row.status === status) && `${row.clientName} ${row.number}`.toLowerCase().includes(search.toLowerCase()));
  const viewPdf = async (invoice: Invoice) => {
    setError("");
    try {
      const document = await documentsApi.get(invoice.documentId);
      const url = document.versions[0]?.url;
      if (!url) throw new Error("The PDF is still being generated. Try again shortly.");
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (cause) { setError((cause as Error).message); }
  };
  return <><PageHeader pageKey="sales.invoices" title={<T id="invoices.title">Invoices</T>} /><PageGrid pageKey="sales.invoices"><Block id="invoices" name="Invoices" h={24}>
    {!allowed ? <p><T id="invoices.no-permission">Payments permission is required.</T></p> : <>
      <div className="invoice-filters">
        <FormField label={<T id="invoices.search">Search client or number</T>}><input value={search} onChange={(e) => setSearch(e.target.value)} /></FormField>
        <FormField label={<T id="invoices.filter">Status</T>}><Dropdown value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">{allLabel}</option>
          {invoiceStatuses.map((value) => <option key={value} value={value}>{value === "pending" ? <T id="invoices.status.pending">Pending</T> : value === "sent" ? <T id="invoices.status.sent">Sent</T> : <T id="invoices.status.paid">Paid</T>}</option>)}
        </Dropdown></FormField>
      </div>
      <p><T id="invoices.send-unavailable">Sending is unavailable until email and Square invoice delivery are connected.</T></p>
      <ErrorText message={error || resource.error} />
      {/* FLOW-596: the Data table look, sorting and the pager. */}
      <DataTable data={rows} columns={invoiceColumns(viewPdf, setPay)} copyKey="invoices.table" label={<T id="invoices.label">invoices</T>}
        empty={<T id="invoices.empty">No invoices match.</T>} />
      {pay && <PayInvoice invoice={pay} onClose={() => setPay(null)} onPaid={() => { setPay(null); resource.reload(); void queryClient.invalidateQueries({ queryKey: ["invoices"] }); void queryClient.invalidateQueries({ queryKey: ["event-payments", pay.eventId] }); }} />}
    </>}
  </Block></PageGrid></>;
}
function PayInvoice({ invoice, onClose, onPaid }: { invoice: Invoice; onClose: () => void; onPaid: () => void }) {
  const [amount, setAmount] = useState((invoice.balanceDue / 100).toFixed(2));
  const [date, setDate] = useState(utcToBusinessTime(new Date()).date);
  const [method, setMethod] = useState<PaymentMethod>(invoice.method ?? "cash");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setError("");
    try { await paymentsApi.record(invoice.eventId, { amountCents: Math.round(Number(amount) * 100), receivedOn: date, method, reference: invoice.number, note: "" }); onPaid(); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  return <Dialog open onClose={() => !busy && onClose()} title={<T id="invoices.mark-paid">Mark paid</T>} actions={<><Button variant="outline" disabled={busy} onClick={onClose}><T id="invoices.cancel">Cancel</T></Button><Button disabled={busy || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !date} onClick={() => void save()}><T id="invoices.record-payment">Record payment</T></Button></>}>
    <FormField label={<T id="invoices.amount">Amount</T>}><input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></FormField>
    <FormField label={<T id="invoices.payment-date">Payment date</T>}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
    <FormField label={<T id="invoices.method">Method</T>}><Dropdown value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{paymentMethods.map((value) => <option key={value} value={value}>{paymentMethodLabels[value]}</option>)}</Dropdown></FormField><ErrorText message={error} />
  </Dialog>;
}
export function InvoicePage() {
  const { id = "" } = useParams();
  const allowed = usePermissions().can("payments.record");
  const resource = useResource(["invoice", id], () => invoicesApi.get(id), { enabled: allowed });
  return <><PageHeader pageKey="sales.invoice" title={<T id="invoices.review-title">Review invoice</T>} /><PageGrid pageKey="sales.invoice"><Block id="document" name="Invoice document" h={36}><ErrorText message={resource.error} />
    {allowed && resource.data && <InvoiceEditor key={resource.data.updatedAt} invoice={resource.data} onSaved={() => { resource.reload(); void queryClient.invalidateQueries({ queryKey: ["invoices"] }); }} />}
  </Block></PageGrid></>;
}
function InvoiceEditor({ invoice, onSaved }: { invoice: Invoice; onSaved: () => void }) {
  const [content, setContent] = useState<InvoiceContent>(invoice.content);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const newAdjustment = useCopy("invoices.new-adjustment", "Adjustment");
  const editable = invoice.status === "pending";
  const model = useMemo(() => buildInvoiceModel({ ...invoice, content, amountTotal: invoiceTotal(content), balanceDue: invoiceBalance(invoiceTotal(content), invoice.paidToDate), needsLines: !content.lines.length }), [invoice, content]);
  const save = async () => { setBusy(true); setError(""); try { await invoicesApi.save(invoice.id, content, invoice.updatedAt); onSaved(); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); } };
  return <div className="invoice-editor">
    <div><p>{invoice.number} <InvoiceStatus status={invoice.status} /></p><ErrorText message={error} />
      <fieldset disabled={!editable || busy}>
        {content.lines.map((line, index) => <div className="invoice-edit-line" key={line.id}>
          <FormField label={<T id="invoices.section">Section</T>}><input value={line.section} onChange={(e) => setContent({ ...content, lines: content.lines.map((one, i) => i === index ? { ...one, section: e.target.value } : one) })} /></FormField>
          <FormField label={<T id="invoices.description">Description</T>}><textarea value={line.description} onChange={(e) => setContent({ ...content, lines: content.lines.map((one, i) => i === index ? { ...one, description: e.target.value } : one) })} /></FormField>
          <FormField label={<T id="invoices.amount">Amount</T>}><input type="number" step="0.01" min="0" value={line.amountCents / 100} onChange={(e) => setContent({ ...content, lines: content.lines.map((one, i) => i === index ? { ...one, amountCents: Math.round(Number(e.target.value) * 100) } : one) })} /></FormField>
          <Button variant="outline" onClick={() => setContent({ ...content, lines: content.lines.filter((_, i) => i !== index) })}><T id="invoices.remove-line">Remove line</T></Button>
        </div>)}
        <Button variant="outline" onClick={() => setContent({ ...content, lines: [...content.lines, { id: crypto.randomUUID(), section: "", description: "", amountCents: 0 }] })}><T id="invoices.add-line">Add line</T></Button>
        {content.adjustments.map((line, index) => <div className="invoice-edit-line" key={index}>
          <FormField label={<T id="invoices.adjustment">Fee, discount or tax</T>}><input value={line.label} onChange={(e) => setContent({ ...content, adjustments: content.adjustments.map((one, i) => i === index ? { ...one, label: e.target.value } : one) })} /></FormField>
          <FormField label={<T id="invoices.amount">Amount</T>}><input type="number" step="0.01" value={line.amountCents / 100} onChange={(e) => setContent({ ...content, adjustments: content.adjustments.map((one, i) => i === index ? { ...one, amountCents: Math.round(Number(e.target.value) * 100) } : one) })} /></FormField>
          <Button variant="outline" onClick={() => setContent({ ...content, adjustments: content.adjustments.filter((_, i) => i !== index) })}><T id="invoices.remove-adjustment">Remove adjustment</T></Button>
        </div>)}
        <Button variant="outline" onClick={() => setContent({ ...content, adjustments: [...content.adjustments, { label: newAdjustment, amountCents: 0 }] })}><T id="invoices.add-adjustment">Add fee, discount or tax</T></Button>
        <FormField label={<T id="invoices.payment-instructions">Payment instructions</T>}><textarea value={content.paymentText} onChange={(e) => setContent({ ...content, paymentText: e.target.value })} /></FormField>
        <Button disabled={busy} onClick={() => void save()}><T id="invoices.save">Save invoice</T></Button>
      </fieldset>
      <p><T id="invoices.pdf-refresh">The stored PDF refreshes after saving.</T></p>
    </div><DocumentPreview model={model} />
  </div>;
}

// FLOW-596: the invoice list's columns for DataTable, each sorting on its value.
function invoiceColumns(viewPdf: (invoice: Invoice) => Promise<void>, pay: (invoice: Invoice) => void): ColumnDef<Invoice, unknown>[] {
  return [
    {
      id: "number", header: "Number", accessorFn: (invoice) => invoice.number,
      cell: ({ row: { original: invoice } }) => <>{invoice.number}{invoice.needsLines && <div><T id="invoices.needs-lines">Needs lines</T></div>}</>,
    },
    { id: "client", header: "Client", accessorFn: (invoice) => invoice.clientName },
    { id: "event", header: "Event", accessorFn: (invoice) => invoice.eventTitle, cell: ({ row: { original: invoice } }) => <Link to={`/events/${invoice.eventId}`}>{invoice.eventTitle}</Link> },
    { id: "eventDate", header: "Event date", accessorFn: (invoice) => invoice.eventDate },
    { id: "method", header: "Method", accessorFn: (invoice) => (invoice.method ? paymentMethodLabels[invoice.method] : "—") },
    { id: "total", header: "Total", accessorFn: (invoice) => invoice.amountTotal, cell: ({ row }) => formatCents(row.original.amountTotal), meta: { numeric: true } },
    { id: "balance", header: "Balance due", accessorFn: (invoice) => invoice.balanceDue, cell: ({ row }) => formatCents(row.original.balanceDue), meta: { numeric: true } },
    { id: "status", header: "Status", accessorFn: (invoice) => invoice.status, cell: ({ row }) => <InvoiceStatus status={row.original.status} /> },
    { id: "sentOn", header: "Sent on", accessorFn: (invoice) => invoice.sentAt?.slice(0, 10) ?? "—" },
    { id: "paidOn", header: "Paid on", accessorFn: (invoice) => invoice.paidAt?.slice(0, 10) ?? "—" },
    {
      id: "actions", header: "Actions", enableSorting: false,
      cell: ({ row: { original: invoice } }) => <div className="invoice-actions">{invoice.status === "pending" ? <Link to={`/sales/invoices/${invoice.id}`}><T id="invoices.review">Review</T></Link> : <Button variant="outline" onClick={() => void viewPdf(invoice)}><T id="invoices.view-pdf">View PDF</T></Button>}
        {invoice.status !== "paid" && <><Button disabled>{invoice.status === "sent" ? <T id="invoices.resend">Resend</T> : <T id="invoices.send">Send</T>}</Button><Button variant="outline" disabled={invoice.needsLines || invoice.balanceDue <= 0} onClick={() => pay(invoice)}><T id="invoices.mark-paid">Mark paid</T></Button></>}
      </div>,
    },
  ];
}
