## Staff directory

`/staff` (FLOW-40, `src/features/staff.tsx`, API `worker/routes/staff.ts` with logic in `worker/records/staff.ts`) lists every invited user except revoked invitations: name, email, mobile number, role, employment type, active flag (`status` is active), notes, qualified positions (labels from the `staff_position` list in business settings) and SMS consent (`users.sms_consent_at`, the opt-in date; STOP replies are the SMS channel's job, FLOW-52). The directory filters by position, employment type and inactive staff, and exports to CSV.

| Route | Purpose |
| --- | --- |
| `GET /api/staff` | The directory, for every signed-in role (`staff.read`) |
| `GET /api/staff/<id>` | One profile |
| `PATCH /api/staff/<id>` | `{name, mobile, role, employmentType, positions, notes, address, drives, hasCar, smsConsent}`, any subset. Anyone may change their own `mobile` and `smsConsent` (`staff.update_self`); everything else, and other people's profiles, needs `users.manage` (Admin). Positions must be active list values, except ones the profile already has. You can't change your own role. Audited as `user` |

**Profile details (FLOW-333)**, on every staff profile, with or without an account: Address (multi-line), Staff ID, Drives and Has a car (Yes, No or not set; `null` is not set), plus Notes as its own section on the profile. Admin edits address, drives and has a car on the profile; the directory is read-only (FLOW-407). The profile has one in-place Edit mode (FLOW-415) that follows the page layout and saves every field it shows, notes included, in one request. The Staff ID isn't stored or typed: it is the last 4 digits of the phone number, lengthened one digit at a time while another listed staff member's number ends the same way (`staffIds` in `shared/staff.ts`, worked out on every read), so adding someone whose number ends the same way lengthens both IDs. The directory filters by Drives and Has a car, and the four fields are table columns and CSV columns (address and ID are left out of the file for roles that can't read them). Address and Staff ID follow the mobile number's rule below; drives and has a car show to everyone who can see the directory.

A mobile number shows to FT+ and to the person themselves (`staff_contact` in `shared/visibility.ts`); notes show to FT+ only. Email stays the sign-in identity and isn't editable here: revoke and re-invite to change it. A name Admin sets before the first sign-in is kept; otherwise the Google name is used. The profile page shows the signed-in user's own profile.

**Read-only directory (FLOW-407).** No directory cell is an inline editor; a row (or its name) opens the staff page, whose **Edit** (FLOW-415; in the heading, on My profile above the cards) turns it into Edit mode in place, following the page layout (`docs/page-layouts.md`): Admin changes name, role (not their own), positions, phone, secondary email, SMS consent, status (staff without an account), address, drives, has a car and notes, and the primary email through its own Change flow; a person changes their own phone, secondary email and SMS consent only. Save sends one `PATCH /api/staff/<id>` with only the fields the viewer may change; Cancel and the leave guard work as on other record pages. The Staff ID stays worked out from the phone, and pay changes on Staffing › Payroll. The directory's bulk Change role (a selection action) stays.

## Staffing › Schedule (FLOW-410)

`/staffing/schedule` (`src/features/staff/schedule.tsx`, grid page `staffing.schedule`) has three blocks: **My shifts**, **All shifts** and the pinned **Notes** card (FLOW-355). Rows come from event staff assignments (`event_staff_slots` on `event_shifts`, `worker/records/staff/schedule.ts`) and are read-only: a row opens the event's Staff section (`/events/<id>?tab=staff`), where assignments change.

| Route | Purpose |
| --- | --- |
| `GET /api/schedule/my-shifts` | The signed-in person's slots whose shift ends today or later (`?past=1`: earlier ones, newest first); `staff.read` |
| `GET /api/schedule/all-shifts?from=&to=` | Every slot, assigned or open, whose shift starts in the local-date range (default today to 30 days out, at most 400 days). Admin and Sales Manager only (A1; a custom role acts as its based-on role), 403 for everyone else |

- Columns: Date, Event, (All shifts: Staff, "Open" for an unfilled slot), Position, Start, End and Call time (the event's arrival time) in 12-hour business time, Venue (and address) and the event's Status. Today's shifts and past ones take the task tables' row colors (FLOW-345). Both tables are layout-aware (`staffing.schedule.my-shifts`, `staffing.schedule.all-shifts`): columns can be picked and resized in live edit.
- My shifts has a **Show past** toggle. All shifts filters by date range (server) and by event, position and staff (multi-selects on the loaded rows; Staff includes Open).
- Other roles get All shifts through role permissions later (FLOW-410 A1).

