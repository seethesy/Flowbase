import { useState, type ReactNode } from "react";
import { formatBusinessDateTime, formatBusinessTime } from "../../../shared/time";
import { formatPhone } from "../../../shared/phone";
import { useParams } from "react-router-dom";
import {
  ANNOTATED_GROUP,
  areaPhotoGroups,
  beoPartLabels,
  beoParts,
  beoStatusLabels,
  isDrinkCourse,
  displayTimeRange,
  staffLine,
  type BeoContact,
  type BeoPart,
} from "../../../shared/beo";
import { useResource } from "../../app/useResource";
import { LoadingSkeleton, ErrorText } from "../../components/shared";
import { PrintLayout } from "../../components/print/PrintLayout";
import { beoApi } from "../../services/beo";
import { AreaPhotos } from "./beo-photos";
import "./beo-print.css";

// The printable BEO (FLOW-149, ADR-17): generated in the browser from the viewer's
// own role-filtered projection (FLOW-148), so a part-time user's printout never
// holds client or venue contact details. The parts print in the order of
// beoParts (FLOW-361); the footer shows the BEO status and when it was printed,
// so an outdated printout can be recognised.

const qty = (quantity: number | null, tbd: boolean) => (tbd || quantity === null ? "TBD" : quantity);

function Contact({ contact, hidden }: { contact: BeoContact; hidden: boolean }) {
  const details = [formatPhone(contact.phone), contact.email].filter(Boolean).join(" · ");
  return (
    <li>
      {contact.name} ({contact.role})
      {!hidden && details && ` · ${details}`}
    </li>
  );
}

const box = (ticked: boolean) => (ticked ? "☑" : "☐");
// "*GF", "**nut allergy" style marks after a menu or drink line, as the team writes them.
const marks = (line: { dietaryTags: string[]; allergens: string[]; notes: string }) =>
  [line.notes, ...line.dietaryTags.map((tag) => `*${tag}`), ...line.allergens.map((allergen) => `**${allergen} allergy`)]
    .filter(Boolean)
    .join(", ");

// The printable BEO in the team's sample layout (FLOW-361): Event summary, Menu,
// Drinks, Staff, Schedule (the short list, then the Time / Event / Details
// table), Layout, Setup/Decor list, the pull lists by location (Left / Arrived /
// Qty / Item / Unload) and Photos of space.
export function BeoPrint() {
  const { id = "" } = useParams();
  const beo = useResource(["event-beo", id], () => beoApi.get(id));
  // Taken when the page opens, which is when the printout is made.
  const [printedAt] = useState(() => formatBusinessDateTime(new Date()));
  if (beo.error) return <ErrorText message={beo.error} />;
  if (!beo.data) return <LoadingSkeleton />;
  const { content, status } = beo.data;
  const hidden = content.event.contactHidden;
  const summary = content.summary;
  const courses = content.foodSetup.courses.filter((course) => !isDrinkCourse(course.course));
  const drinks = content.foodSetup.courses.filter((course) => isDrinkCourse(course.course));
  const transportation = (summary.transportation ?? []).join(" & ") || content.setupCleanup.transportationNotes;
  const courseList = (list: typeof courses, empty: string) => (
    <>
      {list.length === 0 && <p>{empty}</p>}
      {list.map((course) => (
        <div key={course.course}>
          <h3>{course.course}</h3>
          <ol>
            {course.lines.map((line, i) => (
              <li key={`${line.name}${i}`}>
                {line.name}
                {!line.tbd && line.quantity !== null ? ` × ${line.quantity}` : ""}
                {marks(line) && ` - ${marks(line)}`}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </>
  );
  const entries = content.timeline.flatMap((day) =>
    day.entries.map((entry) => ({ ...entry, date: day.date, isEventDay: day.isEventDay })),
  );
  const sections: Record<BeoPart, ReactNode> = {
    header: null,
    summary: (
      <>
        <table className="print-table">
          <tbody>
            <tr><th>Client Name</th><td>{content.event.client || "—"}</td></tr>
            <tr><th>Date</th><td>{summary.date}</td></tr>
            <tr><th>Address</th><td>{[content.event.venue, content.event.address].filter(Boolean).join(" · ") || "—"}</td></tr>
            <tr><th># of Guests</th><td>{summary.guestCount ?? "TBD"}</td></tr>
            <tr><th>Event Type</th><td>{[summary.eventType, summary.serviceType, summary.foodServiceStyle].filter(Boolean).join(" · ") || "—"}</td></tr>
            <tr><th>Components</th><td>{summary.components || "—"}</td></tr>
            <tr><th>Transportation</th><td>{transportation || "—"}</td></tr>
            <tr><th>Crew arrives</th><td>{formatBusinessTime(summary.arrivalTime) || "TBD"}</td></tr>
            <tr><th>Dress code</th><td>{summary.dressCode || "—"}</td></tr>
          </tbody>
        </table>
        <h3>Duration</h3>
        <ul className="beo-print-checklist">
          <li><strong>{displayTimeRange(summary.setupStart ?? null, summary.setupEnd ?? null) || "TBD"}</strong> Set Up</li>
          <li><strong>{formatBusinessTime(summary.startTime)}{summary.endTime ? `–${formatBusinessTime(summary.endTime)}` : ""}</strong> Event</li>
          <li><strong>{displayTimeRange(summary.breakdownStart ?? null, summary.breakdownEnd ?? null) || "TBD"}</strong> Breakdown</li>
        </ul>
        {(content.event.pointOfContact || content.event.clientContacts.length > 0 || content.event.venueContacts.length > 0) && (
          <>
            <h3>Contacts</h3>
            <ul>
              {content.event.pointOfContact && <Contact contact={content.event.pointOfContact} hidden={hidden} />}
              {content.event.clientContacts.map((c, i) => <Contact key={`c${i}`} contact={c} hidden={hidden} />)}
              {content.event.venueContacts.map((c, i) => <Contact key={`v${i}`} contact={c} hidden={hidden} />)}
            </ul>
            {hidden && <p>Phone numbers and emails are for full-time staff.</p>}
          </>
        )}
      </>
    ),
    menu: (
      <>
        {content.foodSetup.leavesKitchenTime && <p>Food leaves the kitchen at {formatBusinessTime(content.foodSetup.leavesKitchenTime)}.</p>}
        {courseList(courses, "No dishes yet.")}
      </>
    ),
    drinks: courseList(drinks, "No drinks yet."),
    staff: (
      <>
        <p>
          Captain: {content.staff.productionLead ?? "OPEN"}
          {content.staff.assistantLeads.length > 0 && ` · Assistants: ${content.staff.assistantLeads.join(", ")}`}
        </p>
        {content.staff.shifts.map((shift, i) => (
          <div key={`${shift.kind}${i}`}>
            <h3>
              {shift.kindLabel} · {shift.date} {formatBusinessTime(shift.startTime)}–{formatBusinessTime(shift.endTime)}
            </h3>
            {shift.activities && <p>{shift.activities}</p>}
            <ul className="beo-print-checklist">
              {shift.slots.map((slot, j) => <li key={`${slot.label}${j}`}>{staffLine(slot)}</li>)}
            </ul>
          </div>
        ))}
      </>
    ),
    schedule: (
      <>
        <h3>Schedule (list)</h3>
        <ul className="beo-print-checklist" data-testid="beo-schedule-list">
          {content.timeline.flatMap((day) => [
            ...day.shifts.map((shift, i) => (
              <li key={`${day.date}s${i}`}>
                {!day.isEventDay && `${day.date} `}{formatBusinessTime(shift.startTime)}–{formatBusinessTime(shift.endTime)} {shift.kindLabel}
                {shift.activities && `: ${shift.activities}`}
              </li>
            )),
            ...day.entries.map((entry, i) => (
              <li key={`${day.date}e${i}`}>
                {!day.isEventDay && `${day.date} `}{formatBusinessTime(entry.startTime)}{entry.endTime ? `–${formatBusinessTime(entry.endTime)}` : ""} {entry.activity}
              </li>
            )),
          ])}
        </ul>
        <h3>Schedule (table)</h3>
        <table className="print-table beo-print-grid" data-testid="beo-schedule-table">
          <thead>
            <tr><th>TIME</th><th>EVENT</th><th>DETAILS</th></tr>
          </thead>
          <tbody>
            {entries.map((entry, i) => (
              <tr key={i}>
                <td>{!entry.isEventDay && `${entry.date} `}{formatBusinessTime(entry.startTime)}{entry.endTime ? `–${formatBusinessTime(entry.endTime)}` : ""}</td>
                <td>{entry.activity}</td>
                <td>{[entry.who, entry.where].filter(Boolean).join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {content.runOfShow.enabled && content.runOfShow.rows.length > 0 && (
          <>
            <h3>Run of show</h3>
            <table className="print-table beo-print-grid">
              <thead>
                <tr><th>Time</th><th>Cue</th><th>Owner</th><th>Notes</th></tr>
              </thead>
              <tbody>
                {content.runOfShow.rows.map((row, i) => (
                  <tr key={i}><td>{formatBusinessTime(row.time)}</td><td>{row.cue}</td><td>{row.owner}</td><td>{row.notes}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </>
    ),
    layout: (
      <>
        {content.layout.areas.map((area) => (
          <div key={area.id} className="beo-print-area">
            <h3>{area.name}</h3>
            {area.notes && <p>{area.notes}</p>}
            <AreaPhotos area={area} groups={[ANNOTATED_GROUP]} />
          </div>
        ))}
        {content.layout.loadInNotes && <p>Load-in: {content.layout.loadInNotes}</p>}
        {content.layout.parkingNotes && <p>Parking: {content.layout.parkingNotes}</p>}
      </>
    ),
    setup_decor: (
      <>
        {content.setupCleanup.setupDetails && <p>{content.setupCleanup.setupDetails}</p>}
        {content.setupCleanup.areas.length > 0 && (
          <table className="print-table beo-print-grid">
            <thead>
              <tr><th>Item</th><th>Photo</th></tr>
            </thead>
            <tbody>
              {content.setupCleanup.areas.map((area) => (
                <tr key={area.id}>
                  <td><strong>{area.name}</strong>{area.notes && <p>{area.notes}</p>}</td>
                  <td><AreaPhotos area={area} groups={areaPhotoGroups.setup.map((g) => g.group)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {content.setupCleanup.cleanup.map((group) => (
          <div key={group.section}>
            <h3>{group.section}</h3>
            <ul className="beo-print-checklist">
              {group.items.map((item) => <li key={item.id}>☐ {item.label}</li>)}
            </ul>
          </div>
        ))}
      </>
    ),
    pull_lists: (
      <>
        {(content.pullLists ?? []).length === 0 && <p>No pull list yet.</p>}
        {(content.pullLists ?? []).map((list) => (
          <div key={list.location} className="beo-print-area">
            <h3>Inventory - {list.location}</h3>
            <table className="print-table beo-print-grid" data-testid="beo-pull-list">
              <thead>
                <tr><th>Left</th><th>Arrived</th><th>Qty</th><th>Item</th><th>Unload</th></tr>
              </thead>
              <tbody>
                {list.lines.map((line, i) => (
                  <tr key={`${line.name}${i}`}>
                    <td>{box(line.left)}</td>
                    <td>{box(false)}</td>
                    <td>{qty(line.quantity, line.tbd)}</td>
                    <td>{line.name}</td>
                    <td>{line.unload}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </>
    ),
    photos: (
      <>
        {content.layout.areas.map((area) => (
          <div key={area.id} className="beo-print-area">
            <h3>{area.name}</h3>
            <AreaPhotos area={area} groups={areaPhotoGroups.layout.map((g) => g.group)} />
          </div>
        ))}
        {content.layout.areas.length === 0 && <p>No photos yet.</p>}
      </>
    ),
    notes: <p>{content.notes.additionalNotes || "None."}</p>,
  };
  return (
    <PrintLayout
      title={`BEO ${content.event.title}`}
      subtitle={content.header.eventDate}
      footer={
        <p data-testid="beo-print-footer">
          BEO status: {status ? beoStatusLabels[status] : "Not generated (preview)"} · Printed at {printedAt}
        </p>
      }
    >
      {beoParts.filter((part) => part !== "header").map((part) => (
        <section className="print-section beo-print-section" key={part} data-section={part}>
          <h2>{beoPartLabels[part].toUpperCase()}</h2>
          {sections[part]}
        </section>
      ))}
    </PrintLayout>
  );
}
