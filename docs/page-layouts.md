# Page layouts (FLOW-253 to 256)

The Admin's live edit (FLOW-240) also changes page **layout**: blocks on the
page grid (columns sized as shares, each row a minimum height in px since
FLOW-528, with merged areas; FLOW-319 to 322, FLOW-357), table columns, field boxes and custom cards. There is one layout
per page, shared by everyone, saved by the same pencil → Save/Cancel session as
wording. With no saved layout a page renders exactly as its code does.

## Pieces

| Piece | Where |
| --- | --- |
| Field registry: every field a layout may show, per source, with its read rule | `shared/fields/` |
| `LayoutDoc` schema, limits, contrast check, server validation (`layoutProblems`) | `shared/layout.ts` |
| Page grid: model, conversion to version 5, view sizing, grid invariants (`gridProblems`, free places included) | `shared/page-grid.ts` (track math `shared/grid-tracks.ts`, versions 1–4 `shared/page-grid-v4.ts`) |
| Page grid editing operations (move, merge, columns, rows, stacks, add and restore, free placement), slot and name helpers, and track editing, loaded only with the editors so the app's first chunk stays under 500 kB | `shared/page-grid-edit.ts`, `shared/grid-tracks-edit.ts` |
| `fields=` projection and card queries (`where`, `orderBy`, `take`) | `worker/fields.ts`; card filters, sort and limit in the list's own SQL query (FLOW-308) in `worker/card-sql.ts` |
| `GET/PUT/DELETE /api/layout/:pageKey` (`layout.edit`, Admin), audit-logged | `worker/routes/settings/layout.ts`, `worker/records/settings/layout.ts` |
| Page grid in view mode and its sizing frame (`useGridFrame`) | `src/app/live-edit/page-grid.tsx` |
| Page grid editor: guides, dividers, tracks, merge, placement, and its `PageTools` for the rail's panels (adding, the page tree, Hidden, Deleted, Reset) | `src/app/live-edit/page-grid-editor.tsx` |
| The rail's Add, Structure and Deleted panels (FLOW-465, FLOW-466) | `src/app/live-edit/editor-panels.tsx` |
| The rail's Words panel (FLOW-466) | `src/app/live-edit/editor-words-menu.tsx` |
| The editor's Page menu and canvas navigation (FLOW-538) | `src/app/live-edit/page-menu.tsx`, `src/app/live-edit/edit-navigation.ts`, `src/app/last-record.ts` |
| Settings › Navigation and the icon library (FLOW-539) | `src/app/navigation-settings.tsx`, `src/app/nav-icons.ts`, `shared/nav-icon-names.ts` |
| Card grid editor for boxes inside cards and field cards (FLOW-390) | `src/app/live-edit/card-grid-editor.tsx`; shared canvas, guides and dividers in `grid-canvas.tsx` (no divider inside a merged area or a stack) |
| Record Edit mode in field boxes (FLOW-388) | `src/app/live-edit/record-editing.tsx`, `FieldEditorContext` in `src/components/layout-boxes.tsx` |
| Which blocks and tables are editable, and how (FLOW-392, FLOW-530 to 532) | `shared/layout-editability.ts` |
| Style tab (`StylePanel`: colors, presets, button colors, 4.5:1 guard; was the Style popover until FLOW-459) | `src/app/live-edit/layout-style.tsx` |
| Columns editor and layout-aware tables | `src/app/live-edit/column-picker.tsx`, `src/app/live-edit/table-layout.tsx`, `DataTable` |
| Field boxes on record pages | `src/app/live-edit/field-card.tsx` |
| Custom cards and their builder | `src/components/custom-card.tsx`, `src/app/live-edit/card-builder.tsx` |

## Added in FLOW-273

- Record pages on the grid: client (Overview tab), venue, vendor, staff and
  inventory item, each with a field card (`client-facts`, `venue-facts`,
  `vendor-facts`, `staff-facts`, `item-facts`). Other sections of those pages are
  not blocks yet.
- Column width: in edit mode every layout-aware table header has a drag handle
  (`role=separator`, also the left and right arrow keys, 10px a step); the width
  is saved with the table's columns (`columns[].width`, 40 to 1200).
- Edit mode matches added boxes: a field added as a box on the lead page gets an
  Edit input (Guests, `guestCount`, which `PUT /api/leads/:id` now accepts). Hiding a
  box only hides it; stored data is never changed.
- The Style tab also styles each box in a custom card's Boxes display.

## Added in FLOW-274

- Every section of the client (each tab), venue, vendor, staff and inventory item
  pages is a `Block`; a tab's block keeps its saved place while another tab shows.
- Proposals have a field card (`proposals.detail`, `proposal-facts`) around the
  facts at the top of a proposal's drawer.
- The record's Edit form hides an optional field whose box was hidden (client
  notes; venue address, jurisdiction and notes; vendor ordering fields; item code,
  group and description; staff phone). Creating a record always shows every field.
- Playwright coverage: `tests/e2e/settings/layout-coverage.spec.ts`.

## Added in FLOW-278

- Every main screen is on the grid: Calendar, Tasks (dashboard, all
  tasks, templates), Recipes and recipe books, SOPs, Sales (tracker and
  reports), the Proposals library, Approval queue, Lead dashboard, Production, Master inventory, Order
  lists, Kitchen orders, Stock counts, Time tracking, Operational reports,
  Imports, Settings, Usage, Operations and Users. Search (a dialog) and
  Notifications (a section of the profile page) are not pages.
- The event closeout tab has its own grid (`events.closeout`) inside the event's
  Closeout section: its blocks keep their saved place whatever the event page's
  layout is. A drag that starts in a nested grid (a tab's blocks, a card's
  boxes) moves only the nested item.
- Size without dragging: each block's bar had width presets (¼, ⅓, ½, ⅔, Full),
  "Fit content" (`fit`) and "Hide on phone" (`hidePhone`), and a focused block
  moved with the arrow keys. Since FLOW-321 page blocks use the page grid
  instead and keep only "Hide on phone"; boxes inside cards and field cards keep
  the presets and arrow keys (`src/app/live-edit/layout-sizes.ts`).
- Style tab (the Style popover until FLOW-459): presets (Standard, Elevated, Minimal, Plain, Highlight, Warning; "Card" became Standard), "Default look",
  text and background colors, no border or a border color, an accent stripe,
  corners, padding, title size and "Hide title bar". The 4.5:1 text/background
  check applies to every combination, presets included.
- Color palette (FLOW-456, `src/app/live-edit/color-palette.tsx`): every color
  control shows the Flowbase colors in a fixed order (`flowbaseColors` in
  `shared/layout-palette.ts`: White, Flowbase green, Dark green, Sidebar, Soft
  green, Background, Muted, Blue, Amber, Red #a91e34, the pipeline backgrounds,
  the task pastels), each named in its tooltip and aria-label, then **Your
  colors**: the Admin's saved colors, shared by all Admins, added with "+ Add
  color (hex)" and removed with ✕ (up to 24), then the hex input and Default.
  Your colors are stored in `ui_layout` under the reserved key `app.palette`
  (no migration), read with `GET /api/layout-palette` (everyone signed in) and
  saved with the live-edit Save (`PUT /api/layout-palette`, `layout.edit`,
  audit-logged). The page layout routes refuse the reserved key.
- Phones keep the page grid's arrangement and shares (FLOW-320; no stacking)
  and drop blocks set to hide on phone, leaving their cells empty. Boxes inside
  cards still stack below 900px.
- A record page's toolbar says the layout applies to every record of that type.
- A page holds up to 40 blocks.
- Playwright coverage: `tests/e2e/settings/layout-every-screen.spec.ts`.

## Added in FLOW-279

- Built-in cards that list records can be edited in place: a pencil on the
  block opens the card builder with the card's current setup, title and source
  locked (since FLOW-459: Edit opens the card's inspector Content tab). Saving stores `data` (filters, sort, rows, columns or boxes) on the
  builtin block; the card then renders through the custom-card path with
  `fields=`, so a viewer only gets fields their role can read. "Reset card"
  drops `data` and the code's card comes back. Editable cards and their code
  defaults are listed in `builtinCards` (`shared/layout.ts`), keyed
  `<pageKey>/<blockId>`, so the server checks the override's fields: Dashboard
  My Leads and Upcoming Events, and a client's Events. An edited card's title
  is the card's own name, not a wording key.
- Layout-aware tables added: master inventory, ingredients and supplies, bar
  and low stock (`layoutTables`). Ingredients and supplies share one page
  layout (`inventory.consumables`); bar is `inventory.bar`, low stock
  `inventory.low-stock`.
- Switching a custom card's source keeps the columns, boxes, filters and sort
  whose field the new source has, and names the ones it dropped.
- Playwright coverage: `tests/e2e/settings/layout-builtin-cards.spec.ts`.

## Card drawer and colored controls (FLOW-327)

- The Add card / Edit card drawer runs in this order: Title, Source (grouped
  This record / Related list / Main list), Display as (a Table | Boxes
  `SegmentedControl`, `src/components/ui/segmented-control.tsx`), Fields, Which
  rows (filters, collapsed until Add filter, then Sort and Rows), and a live
  preview of the first 3 rows (`CustomCard` with `preview`).
- Fields is one picker for both displays: search, the picked fields numbered
  in order with up/down arrows, then the rest. Table shows them as columns,
  Boxes as field boxes; text boxes are still added below the picker. Switching
  Table | Boxes carries the picked fields over.
- Save card stays disabled with the reason shown until the card has a source,
  a title and at least one field (`cardSaveProblem`). The card config format
  is unchanged, so saved cards open filled in and save back unchanged.
- Live-edit colors use existing tokens: primary for Add card and Save card;
  neutral outlines for Add text, Merge and Unmerge, with a pressed "No phone"
  filled; `--error` red for delete icons and Delete permanently; `--info`
  blue for Hide and Hidden items; muted ghost for Deleted items and Reset page
  layout.
- Tests: `tests/settings/card-builder.test.tsx`; Playwright in
  `tests/e2e/settings/layout-coverage.spec.ts`.

## Navigation by role (FLOW-284)

- An Admin chooses which roles see each sidebar heading and tab: Settings ›
  Roles & permissions › Navigation, or the "Who sees this" eye beside a heading
  or tab in live edit (saved with the live-edit Save). Both read and write the
  same setting.
- Stored per role as a list of hidden nav keys in `role_nav_hidden`
  (`GET /api/permissions/navigation` for everyone signed in, `PUT` Admin only,
  audit-logged). A heading's key is its `copyId` (`sales`); a tab's is
  `<heading copyId>.<tab copyId>` (`sales.venues`). Keys come from copyIds, so
  renaming a tab in live edit keeps the setting. Every key is listed under
  `nav` in `shared/generated/live-edit-keys.json`, and the API refuses others.
- It only narrows: a role sees a tab only if it isn't hidden **and** its own
  rule passes (area permission or `visible`). Hiding a heading hides every tab
  under it, and a heading with no visible tab is hidden. Hiding something from
  Admin hides it in Admin's normal view only (FLOW-406, below).
- The sidebar, the tab bar, the breadcrumb and the landing page all follow it.
  A direct link to a hidden page shows "Not available for your role" with a link
  to the role's first visible page; `/` goes to that page when the Dashboard's
  Overview is hidden.
- **Not a security boundary.** The API still answers by area permissions only.

## Making a page arrangeable

Wrap the page's sections in a `PageGrid` and each section in a `Block` with a
stable id (lowercase, hyphenated). Ids are saved: renaming one needs an entry
in `shared/live-edit-renames.ts` (FLOW-277, see `docs/live-text-editing.md`),
and `npm run live-edit:keys` must be run after adding a block. A block whose id
isn't a literal (built from a list) needs the full list in the PageGrid's
`blockIds` prop. Error and loading messages go outside the `PageGrid` or inside
a `Block`: with a saved layout only blocks render.

```tsx
<PageGrid pageKey="leads.detail" record={{ source: "leads", id: lead.id, row: lead }}>
  <Block id="notes" name="Notes" w={6} h={10}>
    <Section title={<T id="lead-detail.notes.title">Notes</T>}>…</Section>
  </Block>
</PageGrid>
```

- `pageKey` names the saved layout (`area.screen`). `record` makes "This record"
  and related-list cards available.
- `h` sets the block's row height in the code default grid (one column, a row
  per block, 22.5 px per unit of `h`, so the default 8 is a 180 px row;
  FLOW-357, FLOW-528); `w` no longer matters.
- A block that is sometimes absent (`{cond && <Block …>}`, another tab, a role
  that can't see it) keeps its saved cell; while it's absent, a row or column
  holding only absent blocks collapses (FLOW-320 A3).

A built-in card becomes editable when its `pageKey/blockId` has an entry in
`builtinCards` (its code default as a card config). Only record lists qualify:
notes, files, photos, floor plans, communications and planning keep Style,
Hide and move only.

A table becomes layout-aware when its `DataTable` `copyKey` is listed in
`layoutTables` (`shared/layout.ts`) and it sits inside a `PageGrid`. List its
locked row controls and its code-only columns (columns that aren't registry
fields) there. Field boxes: wrap the record's facts in a `FieldCard` and list
its key under `recordPages`. `useShownFields` tells the record's Edit form which
optional fields to show.

## Rules

- Layouts never change permissions or data. Viewers get only fields their role
  may read: tables drop the column, field cards drop the box, and `fields=`
  drops the value.
- Admin-entered text is plain text; colors are 6-digit hex only, checked for
  4.5:1 contrast on the client and the server.
- A dashboard or custom card can limit itself to some roles with `visibleTo`
  (FLOW-269): set from its Style popover or Settings › Roles & permissions. It
  also hides from a role that can't read the card's source area.
- At most 40 blocks and 12 custom cards per page; a page grid has 1 to 12
  columns and 1 to 40 rows; a card shows at most 100 rows.
- A card costs one list query (FLOW-308). The list endpoint runs it as the viewer,
  with its own row scope, and adds the card's filters, sort and `LIMIT take` in
  SQL when every filter and the sort are on plain columns of the source's table
  (`cardColumns` in `worker/card-sql.ts`). A filter or sort on a computed field,
  or on one with a read rule (hidden from some viewers), runs in memory on one
  page of at most 500 rows; related-record lists always do. The card is then
  applied again in memory on fields the viewer may read, so a hidden field filters
  and sorts as empty either way.
- A card never renders blank (FLOW-326, `cardProblem` in
  `src/components/custom-card.tsx`): with no source on this page it shows "This
  card's source isn't available on this page."; with rows but no column or box
  the viewer can be shown (unknown or unreadable fields, no text boxes) it says
  "None of this card's fields can be shown"; with no rows, "No data".
- The edit chrome (toolbar, popovers, builder) is not wrapped in `<T>`, like the
  live-edit chrome in `src/app`.

## Added in FLOW-280

- Event BEO, staff, trucks, payments, preparation, timeline and activity have
  independent section grids (`events.beo`, `events.staff`, `events.trucks`,
  `events.payments`, `events.preparation`, `events.timeline`, `events.activity`).
  Existing lists, timeline and BEO areas keep their own controls. Errors and
  drawers remain outside the inner grids.
- Staff and Inventory filters are separate blocks. The table retains `list`,
  including when loading or reporting an error, so existing saved layouts work.
- Browser coverage: `tests/e2e/settings/layout-event-tabs.spec.ts`.

## Added in FLOW-281

- In-place card editing also covers Dashboard Working Staff, client Proposal
  tracker, vendor Items they supply and venue Event history. Working Staff uses
  the dashboard's currently working shifts and original event visibility rules.
  Related lists retain their parent scope and the viewer's permissions.
- Recipes and SOP library tables choose and reorder columns, save widths and
  export the visible columns. SOP procedure content is never a layout field.
- Lead dashboard and time-report aggregate tables remain code-only: their rows
  combine different measures and are not individual registry records.
- Confirmed exclusions: `clients.client-detail` is a tab copy key, not a table;
  the legacy `proposals.tsx` component is unrouted. Staff shifts and item events
  cards do not exist on those detail pages and are excluded by the developer.
  Existing inventory planning holds/allocations keep their organizers.

## Added in FLOW-283

- SOP detail and creation use `sops.detail`: `sop-header-facts`, `procedure`,
  `edit-history` and attachments. Category/version can be removed independently;
  procedure content remains record data, edited only through Edit SOP.
- Newly covered pages: Documents, notification preferences on Profile, task
  detail, Archived, Collector health, inventory categories and sections, recipe
  detail, order detail, stock counting, import detail, Roles & permissions,
  coming-soon pages, placeholders and the newly merged photo gallery pages. Existing inventory planning and history
  blocks were verified; legacy unrouted Proposals is excluded by agreement.
- Documents' DataTable is layout-aware. SOP library column support is FLOW-281;
  FLOW-283 verifies it rather than adding a second implementation. Remaining
  inventory planning/history tables are plain HTML and keep their organizers.
- `tests/settings/page-layout-coverage.test.ts` follows every router component through
  local imports and re-exports, and rejects a route with no PageGrid. Printable,
  sign-in and offline BEO pages are exempt. Redirects do not render pages.
- Browser coverage: `tests/e2e/settings/layout-remaining-pages.spec.ts`; inventory coverage
  continues in `tests/e2e/settings/layout-coverage.spec.ts`.

## Added in FLOW-282

- Delete is separate from Hide. Blocks, field boxes, free text, section headers,
  page subtitles and layout-aware tables can be deleted with a named confirmation.
  The page title stays. A table can disappear independently of its containing block.
- Deleted items shows the name, kind, deleting user id and time. Restore preserves
  position, size, style and role visibility. Save shares changes; Cancel discards
  the entire pending layout edit. Only Admin (`layout.edit`) sees these controls.
- Permanent removal physically removes custom cards/text/inner text. Built-in
  blocks, field boxes, headers and tables retain tombstones; only Reset page layout
  brings them back. Reset's confirmation explains this. Deleted items do not count
  toward the 40 active blocks or 12 active custom cards.
- Deleted field boxes suppress their fields in record Edit forms, required
  ones too since FLOW-431 (the value is kept on save; New forms still ask). Stored record values, SOP content and table data
  never change. Deleted cards leave Roles & permissions; restoring retains roles.
- Layout audit snapshots include explicit delete/restore/permanent-delete actions.
- Coverage: `tests/settings/layout-deletion.test.ts`, `tests/e2e/settings/layout-deletion.spec.ts`,
  and the SOP lifecycle checks in `tests/e2e/settings/layout-remaining-pages.spec.ts`.

Integration with main preserves FLOW-296 aggregate column resizing (no registry field chooser), FLOW-266 inventory filters and shortcuts, and the Documents `documents-table` id.

## Row heights in px, version 6 (FLOW-528)

Since FLOW-528 a saved layout is `LayoutDoc` version 6: the version 5 grid
below, but every row's and stack row's `height` is a **minimum in px** (40 to
2000, whole px) instead of a percentage of the screen, so a row looks the same
on every screen height. Rows still grow to fit their content. Column widths are
unchanged (basis points, shown as %).

- **Conversion** (`asLatest`, `shared/page-grid.ts`): versions 1 to 4 become
  version 5 as before, then `convertV5` turns each height into
  `round(bp × 900 / 10000)` px (`rowPx`, a 900 px reference screen): 40% is
  360 px. Card grids (`boxGridOf`) convert the same way. `PUT /api/layout`
  accepts versions 5 and 6 and stores 6; versions 1 to 4 are refused ("Layouts
  are saved as version 5 or 6 page grids."). No SQL migration.
- A new row is 180 px (`NEW_ROW`), a new card row 54 px (`NEW_BOX_ROW`); the
  empty grid's one row is 900 px. Screen height is no longer read anywhere.
- **Editor**: the gutter shows "Row N · 360", the breadcrumb "Row 1 (360 px)",
  the Grid panel and inspector take exact px ("Row N height (px)"). Dragging a
  lower edge resizes in px at any zoom; its arrow keys step 10 px (Shift 50).
- **Active row**: the row under the pointer, or holding the selection or the
  picked cell, is tinted and outlined in the editor's indigo and the other
  rows' guides fade (`.layout-line-guides.is-active`, CSS `:hover` and `:has`).
  A bar above its right end ("Row N actions") has **quick actions**: + Row above, + Row
  below, + Column, Equal columns, Fit content (the row's content height,
  measured with `.grid-row.is-measuring`), Duplicate row and Delete row, each
  one undo step (`rowActions`, `grid-canvas.tsx`). The Grid panel repeats them
  for each row ("Row N quick actions").

## Page grid, version 5 (FLOW-454)

Since FLOW-454 ("Workspace Builder") a saved layout is a `LayoutDoc` version 5:
`grid.rows[i] = { height, cols, merges, stacks }`. Each row is its own height
(a percentage of the screen height, the FLOW-357 rule below, unchanged) and has
its **own columns**: shares of the content width in basis points, exactly 10000,
each at least 1%. Changing one row's columns or height never changes another
row's. `merges` are cells next to each other in that row joined into one area
(`{ x, w }`, two or more columns). Merging **across rows** is gone: instead a
cell (or merged area) can be split into a **stack** (`stacks[k] = { x, w, rows }`),
a column of sub-rows, each with its own height and its own columns like a row;
this lets one tall element sit beside two short ones. A stack has 2 to 40
sub-rows and can't be split again.

- An element's place: `y` (its row), `x`/`w` (its columns in its line) and, in
  a stack, `at` (the stack's column in the row) and `sub` (its sub-row); `h` is
  always 1. One element per cell, merged area or stack cell; empty cells stay.
- `gridProblems` (`shared/page-grid.ts`) validates version 5 and names the path
  (`grid.rows.0.cols`, `grid.rows.1.stacks.0.rows.1.height`, `blocks.3`, …) for
  the client schema and `PUT /api/layout`.
- Operations, per line (a row or a stack's sub-row): `moveBlock` (onto a taken
  cell: swap), `mergeCells` / `unmergeRegion` within a row, `addColumn` /
  `removeColumn` (only that line's columns change), `addRow` / `removeRow` (the
  page's rows, or a stack's), `setLineHeight` / `resizeLine`, `setColumnShare`,
  `dragLineDivider`, `splitIntoStack` / `unstack`, `addBlock`, `restoreBlock`.
  A new row is 20% of the screen with its neighbour's columns; a block added at
  "the bottom" gets a new one-column row. A locked element (FLOW-455) can't be
  moved, swapped away, merged over or stacked until unlocked.
- **Conversion** (`asLatest`, the server's `getLayout`, the client schema):
  versions 1 to 3 convert to version 4 as before (below), then `convertV4`:
  every row takes the version 4 columns and its one-row merged areas; rows
  joined by a region spanning several rows become one row (as tall as they were
  together, at most 200%), its columns split where no region crosses: a run
  covered by one full-height region is one cell holding that region's element,
  any other run becomes a stack with one sub-row per old row (their heights,
  columns and merges kept). Every element keeps its place and reading order.
  Until FLOW-528 `PUT` accepted versions 4 and 5 and stored version 5 (now:
  versions 5 and 6, stored as 6). No SQL migration.
- **Rendering** (`src/app/live-edit/grid-layout.tsx`, view and edit mode
  alike): the rows one under another, each its own CSS grid with its own
  `grid-template-columns`; a stack is a column of sub-rows sharing the row's
  height. `viewGrid` drops a column, row or stack row whose only occupants are
  absent (FLOW-320 A3). Phones keep each row's arrangement and shares.
- Pre-FLOW-454 notes on the version 3 and 4 grid follow; the row rule, the
  conversions from versions 1 and 2, the code default and view mode still hold.

### Before FLOW-454: version 3 and 4 (FLOW-319 to 322, rows FLOW-357)

A saved layout was a `LayoutDoc` version 3, in basis points (1% = 100):
`grid.cols` are shares of the content width (exactly 10000, every column at
least 1%); each of `grid.rows` is its own height, a percentage of the **screen
height** (the window's height less the app header, the same on every page of a
device), from 5% to 200%, with no total (FLOW-357). Rows adding up to more than
100% make the page scroll; less leaves space below. `grid.regions` are merged rectangles of two or more cells that never
overlap. Each shown block's `x`, `y`, `w`, `h` are track coordinates: a single
cell, or exactly a merged area (addressed by its top-left cell); two shown
blocks never share one. Hidden and deleted blocks keep their last place only as
a restore hint; a permanently removed block has none. `gridProblems`
(`shared/page-grid.ts`) checks all of this for the client schema and for
`PUT /api/layout`, whose 400 names the offending path.

- **Saved older layouts** convert on read (`asLatest`), on the server
  (`getLayout`) and in the client schema. Version 1 (`convertV1`): column edges
  at the shown blocks' left and right edges, row edges at their tops and
  bottoms, gaps as empty cells, a block overlapping an earlier one in a new row
  at the bottom; Fit content is dropped. Version 2 (`convertV2`, rows as shares
  totalling 100%): a row share `s` becomes `s`% of the screen height (raised to
  5% when under), which keeps today's look on a typical screen; card boxes go
  from 28px rows to pixels. The first Save writes version 3; `PUT` refuses
  versions 1 and 2. Reset page layout still deletes the row, so the page
  renders natively again.
- **Code default** in edit mode: one column, a row per built-in block, heights
  from their `h` (`codeRow`). A built-in added to the code after a save (or one that renders only
  after edit mode started) goes into a new row, as tall as its `h` says, spanning every column, above the row where the next built-in in code
  order starts (or at the bottom). A built-in the code dropped isn't sent by
  `GET /api/layout` (the key manifest says which exist): its cell stays empty.
- **Row math** (FLOW-357): dragging a row's lower edge (0.1% steps), its arrow
  keys (1%, Shift 5%) and an exact percentage change **only that row**; under 5%
  or over 200% is refused with the reason (a drag stops at the limits). A new
  row is 20%; removing a row leaves the others.
- **Column math**: dragging a divider changes only its two columns; an exact
  percentage rescales the others proportionally (to the nearest 0.1% when that
  totals exactly) and is refused if a column would go under 1%; a new column
  gets 1/(n+1); a removed column's share goes to the others; rounding goes by
  largest remainder.
- **Operations** (each returns the next document and an outcome to preview, or
  a refusal with no change): move (onto an occupied cell: swap), merge (refused
  with several blocks inside, naming them), unmerge (its block to the top-left
  cell), add and remove a row or column (a merged area spanning the point grows
  or shrinks; removing a track a block sits entirely in is refused), add a block
  into an empty cell or a new row at the bottom (straight there when the page
  has no empty cell), restore to the last place when it's free, else to the
  cell the Admin picks.
- **View mode** (`page-grid.tsx`): columns are `minmax(0, <share>fr)` of the
  content width, so each is (width − gaps) × share at every width, phones
  included. Each row is exactly `height% × screen height` px (`rowPixels`):
  no floor or minimum resizes it. A grid nested in another grid's cell (event
  section grids, closeout) follows the same rule and the outer cell scrolls
  (FLOW-357 A1). Folding a card (FLOW-347) doesn't shrink its row. Content
  larger than its cell scrolls inside it. No guides or controls render.
- **Full width** (FLOW-358): on record pages (client, lead, event, venue,
  vendor, staff, inventory item) the record heading and tab bar stay fixed above
  (A1) and the grid below spans the content area's full width on every tab:
  inside `.detail-grid` it takes every column of the wrapper.
- **Edit mode** (`page-grid-editor.tsx`) draws in the same frame (edit and view
  boxes match): the toolbar is fixed to the bottom of the screen (a nested
  grid's follows its frame in its cell) and the guides are overlaid; rows are
  drawn at exactly view mode's pixel heights. Every column boundary is a dotted
  blue divider (`role="separator"`, `aria-valuenow` the percentage; arrow keys
  1%, Shift 5%; drag shows both percentages), and so is every row's lower edge,
  the last row's included ("Lower edge of row N", the row's % of the screen
  height); every empty cell and merged area is outlined. Each track's label has its exact percentage and add and remove
  buttons. Cells are focusable: the arrow keys move between them, Shift and
  the arrow keys (or Shift and click) select a rectangle for Merge and Unmerge.
  A block moves by its handle, the one destination highlighted, or with Enter,
  the arrow keys and Enter. Add card and Add text ask for an empty cell or "New
  row at bottom"; Show and Restore use the last place or ask the same way.
  Every edit shows its outcome first (the grid draws it, with a line of text,
  also announced); Esc cancels.
- **Card boxes**: see "Card grids (FLOW-390)" below. (Version 3 placed them in
  pixels on 12 columns, FLOW-357 A2.)
- Playwright coverage: `tests/e2e/settings/page-grid-render.spec.ts`,
  `page-grid-editor.spec.ts` and `page-grid-cross-device.spec.ts`; model tests
  in `tests/settings/page-grid.test.ts`.

## Card headings (FLOW-363, retired by FLOW-464)

FLOW-363 gave every block without a heading of its own an `h2` reading "Heading" (`BlockHeading`, `src/app/live-edit/block-heading.tsx`, wording key `layout.block-heading.<page key>.<block id>`). FLOW-464 retires it with no data migration: the line shows only where the Admin renamed it (a saved wording for that key) and the block still has no heading of its own, as a real heading keeping the key; an unrenamed placeholder shows nothing. A renamed one is deleted like any other text (below). New cards start with no heading (`NEW_CARD_TITLE = ""`); a custom card saved with the old default title "Heading" and never renamed shows none (`cardTitle` in `shared/layout.ts`), and the card's Content tab offers "+ Add heading" (which starts from "New heading").

## Deleting any heading or text (FLOW-464)

- Any static wording on a page (a `<T id>`) can be deleted: the wording editor
  (`copy-editor.tsx`) offers **Delete text** when the words sit on a page grid
  and aren't a control's (buttons, links, tabs, inputs and their labels), a
  status pill, a table's header cell or a heading or subtitle that has its own
  Delete heading. It saves `LayoutDoc.texts[<wording key>] = { deleted }`
  (lifecycle like the other tombstones; an optional `style`, contrast-checked);
  `<T>` renders nothing for that key on that page. Record values aren't `<T>`,
  so they never offer it.
- Deleted texts list in the Deleted panel as “words” in <block name>, with who
  and when; Restore brings them back, Delete forever keeps them gone
  (`removed`). `layoutItems` lists them as `text/<key>`.
- A field box's label hides with "Show the field's label" (`labelHidden`), a
  table's header row with "Show the header row" (`headerHidden`).
- "Hide title bar" left the Style tab: a block saved with `style.titleHidden`
  lists in the Deleted panel as a deleted heading, and Restore clears it.
- A card with no visible heading is a region named after its block (view mode:
  `labelIfUntitled` in `page-grid.tsx`; a custom card's `section` gets
  `aria-label`).

## Cards grow to fit (FLOW-368)

In view mode each row's height (FLOW-357) is a minimum: `growingRowTemplate` (`shared/page-grid.ts`) sets `minmax(<px>, auto)`, and `.page-grid > .page-grid-block` doesn't scroll, so a card whose rows don't fit grows and pushes the rows below it down. The dashboard cards, custom cards and the calendar's events table dropped their fixed-height inner scrolls for the same reason; tables still page (8 rows). Version 5 (FLOW-454): each row's set height is its inline `min-height` in `GridLayout`; since FLOW-461 edit mode grows the same way, so it draws what view mode shows.

## Cards fill their whole cell (FLOW-461, replacing FLOW-389's rule)

FLOW-389 kept a card its own height ("a taller card never stretches its
neighbours"). Art reversed that on 2026-12-02: rows are equal-height.

- View mode: every page block stretches to its cell (`align-self: stretch`,
  `fillStyle` in `grid-layout.tsx`) and the card inside fills it at 100% width
  and height, through its heading and section wrappers, so its background,
  border and corners cover the whole cell or merged area. Its content stays at
  the top.
- A row keeps its set height (% of the screen, FLOW-357) as a minimum and grows
  to its tallest element (FLOW-368); every element in a grown row stretches to
  the new height. The same holds in a stack (its sub-rows share the extra
  space) and in card grids: field boxes fill their cells, so there are no gaps
  under short values.
- **Fill the whole space** (the inspector's Layout tab; on by default): off
  saves `fill: false` on the block or box, which then keeps FLOW-389's rule:
  its row's set height at least (inline `min-height`), then only as tall as its
  own content (`data-fill="false"`).
- Folded cards (FLOW-422) still shrink to their header. A row whose elements are
  all folded collapses; a folded card beside an open one shows its header and
  leaves the rest of its cell empty (folding is the viewer's choice).
- Edit mode draws the same rows with the same stretching (`GridLayout`), with
  the guides on top.
- Still from FLOW-389: a deletable header's delete button sits on the heading's
  line (`.layout-header`); field boxes never clip (rows grow, values wrap) and
  no guide or control covers a label or value: column percentages sit in the
  gap above a row, row heights in the gutter at its left, dividers in the gaps.
- Playwright: "cards fill their whole cell (FLOW-461)" in
  `tests/e2e/settings/page-grid-render.spec.ts` (AC1–AC5).

## Folded cards shrink to their header (FLOW-422)

Since FLOW-535 a block below folded cards also moves up when its whole width
above is folded (column-based collapse, below).

- View mode only: each foldable card (`Section`) reports its fold state to its
  page-grid block (`BlockFoldContext`, `src/components/shared/card-fold.tsx`).
  A block whose foldable cards are all folded drops its `min-height` and is
  header height (`data-folded="true"`).
- A kept row whose present blocks are all folded becomes `auto` in the row
  template (version 5: `lineFolded` drops the row's or stack row's `min-height`, `shared/page-grid.ts`), so the
  rows below move up; a row with any unfolded block keeps its set minimum, and
  a row no block covers keeps its authored space. Unfolding restores the set
  sizes. Nested page grids follow the same rule.
- Live edit is unchanged: the editor keeps the authored row sizes whatever is
  folded, and folding never touches the saved layout.

## Card grids (FLOW-390)

- Version 5 (FLOW-454): a card's grid is a version 5 grid too, so each card row
  has its own columns and a box's cell can be split into a stack, with the same
  operations and the same Grid panel (it edits the card's grid while one of its
  boxes is selected). Version 4 card grids and version 3 pixel boxes convert on
  read and on save (`boxGridOf`). The notes below describe version 4.
- `LayoutDoc` version 4: every card's boxes (a field card's `fieldBoxes[key]`,
  a custom or built-in card's Boxes `display`) carry their own `grid` with the
  page grid's rules: columns as shares of the card's width (exactly 100%),
  each row a percentage of the screen height (5% to 200%) that grows to fit its
  boxes (A1: same as pages), merged areas, one box per cell or merged area,
  empty cells kept. A box's `x`, `y`, `w`, `h` are track coordinates.
  `layoutProblems` requires the grid and checks it with `gridProblems`, naming
  `fieldBoxes.<card>.boxes.<n>` or `blocks.<n>.card.display.boxes.<n>`.
- Version 3 boxes (12 columns, pixel tops and heights) convert on read and on
  `PUT` (`convertBoxes`, `withBoxGrids`, `asLatest`): column lines at the
  boxes' left and right edges, row lines at their tops and bottoms (lines
  closer than 12px are one), rows sized from an 800px screen, each box in the
  cell or merged area covering its old rectangle; a box that would share cells
  with an earlier one goes into a new row at the bottom, so every box stays.
  `PUT` accepts versions 3 and 4 and stores version 4.
- The page grid's operations (`moveBlock`, `mergeCells`, `unmergeRegion`,
  `addTrack`, `removeTrack`, `addBlock`, `restoreBlock`, `setShare`,
  `dragDivider`, `resizeRow`) are generic over `{ grid, blocks }`; a card's
  boxes use them through `boxGridDoc` / `fromBoxGridDoc`.
- Editor (`card-grid-editor.tsx`, used by field cards and the card builder's
  Boxes display): dotted dividers with exact percentages and arrow keys (1%,
  Shift 5%), add and remove rows and columns, Shift-select and Merge/Unmerge,
  move a box by its handle or Enter + arrow keys + Enter (onto a box: swap),
  Add field / Add text into a picked empty cell or "New row at bottom",
  Hide (field boxes; required fields too since FLOW-431), Style, Delete,
  every edit previewed first, Esc cancels. Width presets and free drag are
  gone (`layout-grid-editor.tsx`, `layout-sizes.ts` removed;
  `react-grid-layout` is no longer imported).
- View mode draws the same grid (`BoxesView`); phones keep the card's columns
  and shares (AC5). A restored box returns to its cell, else the first empty
  cell or a new row at the bottom (`placeRestoredBox`).
- Tables inside cards keep their Columns editor (A2).
- Tests: `tests/settings/card-grid.test.ts`; Playwright
  `tests/e2e/settings/card-grid.spec.ts`.

## Workspace Builder editor (FLOW-455, FLOW-458, FLOW-459, FLOW-460, FLOW-480)

Art chose the "Workspace Builder" direction on 2026-12-02. It replaces the
pencil, the bottom toolbar's grid controls and the per-block bars with one
editor shell; every capability stays.

- **Entry**: a round pencil button in the header, named and titled **Edit
  page**, for Admins (`copy.edit`; FLOW-482 brought the icon back). While editing, the header becomes the editor's **top bar**
  (`src/app/live-edit/editor-shell.tsx`, loaded only then): the page's name and
  scope ("Applies to every event" on record pages), **Undo** and **Redo**
  (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y outside text fields), **Preview as…**
  a role (the pages as that role sees them, without edit chrome, until "Back to
  editing"), **Cancel** (discards everything) and **Save changes ▾** (Save and
  keep editing / Save and exit). No device-size switcher. Edit chrome is indigo
  (`#4f46e5`); the app keeps its green. The leave-page guard and edit mode
  across pages are unchanged.
- **Undo replaces preview/Apply**: every edit applies at once; a refused one
  says why in the top bar's status line. The history (`edit-history.ts`) covers
  every staged kind (wording, layout, nav visibility, nav arrangement) until Save
  or Cancel; typing into one field within a second is one step.
- **Tool rail** (left): Add, Structure, Grid, Menu, Words, Deleted. One panel at
  a time, docked (default; in the dock, see "Room to work" below), floating
  (drag its header) or closed; the choice and the floating place last for the
  edit session only (FLOW-536, see "Opens fresh" below). Grid is below; Add,
  Structure, Deleted, Words and Menu are FLOW-465 and FLOW-466 (next section).
  The bar at the bottom of the page keeps only the "pick a cell" prompt and
  the status line.
- **Selection**: a click (or focus and Enter) on a page block, a card's box,
  a heading or static text, a button or other row item, a filter bar or a
  layout-aware table selects it (FLOW-480, `selectable.tsx`): an indigo
  outline, the **breadcrumb** under the top bar ("Event page › Row 1 (360
  px) › Column 2 › Event details › Notes title"; Esc selects the parent:
  a heading's card, then the card's row), a floating **mini toolbar** above it
  and the **inspector** (dockable on the right, floating or closed; docked, it
  stays for the whole session and says "Select a card, a box, a heading…"
  until something is selected, so selecting never narrows the page). The
  innermost selectable element under the pointer wins. Mini toolbars:
  - block or box: Edit (opens the Content tab), Move, Lock, Hide, Delete;
  - heading or text: Edit words, Style (opens the Style tab), Delete heading
    (FLOW-282 rules until FLOW-464);
  - button or row item: Edit, Move left/right, Hide, Delete (FLOW-432);
  - filter bar: Edit, Hide; table: Edit, Hide, Delete.
  A button's first click selects it rather than pressing it (unless the click
  lands on its words, which opens the word editor); a click on a control
  inside a table or filter bar acts on the control and doesn't select.
  The old inline controls (FLOW-282 heading Style/Delete beside the heading,
  FLOW-432 row-item arrows, the Columns and Filters popovers,
  `layout-row-editor.tsx`, `layout-header-style.tsx`) are gone; every action
  is in the mini toolbar or the inspector.
  **Lock** saves `locked: true`: the element shows a "Locked" tag and can't be
  moved, resized (merged, stacked) or deleted until unlocked. Each session
  starts with nothing selected.
- **Inspector tabs** (`inspector-tabs.tsx`; each kind shows the tabs it has,
  and the last tab chosen stays while the next element has it):
  - **Card** (FLOW-459; replaces the Add/Edit card drawer, the Style popover,
    the block bar's Style and No phone, and the Note settings): **Content**
    (`CardContent` in `card-builder.tsx`: Heading with Delete heading, or
    "+ Add heading"; Shows; Display as; Fields with drag handles and, for
    boxes, "Label of X"; "+ Add field or text"; filters, sort, Row limit;
    the preview; Reset card for an edited built-in card; a built-in card of
    parts what it does and its parts (FLOW-530 to 532); a text block its
    words and, for a Note, its doc title and edit roles). Every change applies
    at once; incomplete settings say "Not applied yet: …" and apply once
    complete. **Layout** (`layout-panel.tsx`: Placement Snap to grid / Free,
    Free disabled until FLOW-462; Width in this row and Row height as exact
    %; Fill the whole space; Show on phones; Locked). **Style**
    (`StylePanel` in `layout-style.tsx`: presets Standard, Elevated, Minimal,
    Plain, Highlight, Warning and Default look; text, background, border and
    accent colors from the palette; No border, Corners, Shadow
    none/small/large; Spacing S/M/L/Custom…; Title size and Hide title bar;
    the 4.5:1 guard). **Visibility** (Visible to roles, the "Not a security
    setting" note, Hide for built-in cards, Delete). Add card puts a card
    titled "Heading" showing its source's name field on the page at once,
    selected with its Content tab open (FLOW-464 changes the heading).
  - **Box in a card**: Content (Show the field's label, or a text box's
    words and a Note's settings), Layout (no phone toggle), Style (box
    presets), Visibility (Hide for a field box, Delete).
  - **Heading / text** (FLOW-460): Content (Edit words, size S/M/L, Delete
    this heading), Style (inline: colors, spacing), Visibility (Visible to).
  - **Button / row item** (FLOW-460): Content (its words with Edit words;
    What it does, read-only), Style (button colors: presets Primary,
    Indigo, Outline, Soft green, Amber, Dark, Red and Default colors; custom
    fill, text and border from the palette; hover is the fill about 10%
    darker; the 4.5:1 guard on text against fill), Visibility. Saved in
    `rows[row].items[id].style` as `buttonFill`, `buttonText`,
    `buttonBorder`; `.layout-button-fill` recolors the item's button, Delete
    buttons included (they start red #a91e34; the FLOW-449 guard checks code
    defaults only). Hidden items save `hidden: true`; `visibleTo` hides an
    item from roles in view mode.
  - **Filter bar**: Content (a table's filters: add, rename, hide/show,
    reorder, remove, FLOW-391; or a row's items in order with hide/show),
    Style, Visibility. Saved in `rows[row].hidden`/`style`.
  - **Table**: Content with Columns (show/hide, drag, locked marked,
    "+ Add column", Delete column, Reset columns), Filters (its filter bar's
    list) and Rows (Rows per page default, saved as `tables[key].pageSize`:
    10/25/50/100, a person's own choice still wins; Show the header row,
    `headerHidden`); Visibility (Hide, `tables[key].hidden`; Delete).
  - Hidden tables, filter bars and row items are listed in **Hidden items**
    with Show.
- **Room for the page**: the page fits between the rail, a docked panel and a
  docked inspector (its width follows their margins); the page grid's bottom
  toolbar is centred in that space, and scrolling to an element keeps it clear
  of the top bar. Popovers draw above the panels.
- **Folding in live edit** (FLOW-422 AC4): a folded card keeps its body's
  space, unseen, so folding moves no row while rows grow to their content.
- **Canvas** (`grid-canvas.tsx`, page and card grids alike, FLOW-458): over each
  row its own columns' percentages with draggable dividers (only that row
  changes; arrow keys 1%, Shift 5%); in the gutter at its left its height as
  "Row 1 · 360" (px since FLOW-528), resized by dragging its lower edge (40–2000 px).
  Each percentage is one click from an exact value. Rows never show as shares
  of 100%. Empty cells are outlined with "+" to put a card or text there. A
  stack's rows show their dividers and lower edge; their exact sizes are in the
  Grid panel. Guides show only in edit mode.
- **Grid panel**: each row's height (exact px, FLOW-528) and columns (exact %),
  "+ Column", remove a column, "Split a cell ▾" (into a stack of two), Remove
  row; each stack's rows the same, "+ Stack row" and Unstack; "+ Add row" (180 px).
  Merge and "Split merged cell" act on the cells picked on the canvas (click a
  cell, then Shift and click another in the same row). **Show grid lines** off
  hides the guides but keeps the selection outline; **Snap to grid** (and Alt
  while dragging, which switches it the other way) is stored for free placement
  inside a cell, which FLOW-462 adds; until then a drop always lands on a cell.
- **Move**: drag the element itself, or its mini toolbar's Move; the drop target
  highlights and a taken cell swaps. Keyboard: Enter picks up, the arrow keys
  move between cells on screen, Enter drops, Esc cancels.
- Tests: `tests/settings/edit-history.test.ts`,
  `tests/settings/card-builder.test.tsx` (Content tab),
  `tests/settings/button-colors.test.ts`; Playwright
  `tests/e2e/settings/editor-shell.spec.ts` (FLOW-455 AC1–AC6, FLOW-480
  AC1–AC5, FLOW-460 AC1 and AC3, FLOW-459 AC3), `edit-every-card.spec.ts`
  (every built-in card's and table's inspector) and `page-grid-editor.spec.ts`
  (FLOW-458 AC1–AC5); specs use `tests/e2e/live-edit.ts` (`startEditing`,
  `saveAndExit`, `select`, `tool`, `selectElement`, `inspectorTab`,
  `blockTab`, `tableSettings`, `addCard`, `cardContent`, `phoneToggle`).

## Room to work: one dock, folded sidebar, Hide panels (FLOW-486)

- While editing there is no app sidebar at all (FLOW-538, `.shell-editing`
  sets `--sidebar-width: 0`); ending the edit brings it back as the Admin left
  it. Who sees a heading or tab is set on Settings › Navigation (FLOW-539).
  The section tabs' eye buttons stay.
- **One dock** on the right (`.editor-dock`): a docked panel and the docked
  inspector are its two tabs ("<Panel name>" | "Inspector"). Selecting an
  element that has settings shows Inspector; Esc to a row or nothing, or
  closing the inspector, shows the panel's tab again; the panel's rail button
  also brings its tab forward (a second press closes it). Either can still
  float. There is never a second docked column.
- **Resize**: drag the dock's inner edge (or focus it and use ←/→, Shift for
  bigger steps), 240–480 px, default 320; `dockWidth` in the editor's
  session state (not kept, FLOW-536).
- **Hide panels**: Ctrl+\ (Cmd+\ on Mac) or the top bar's Hide panels button
  hides or shows the dock and any floating panel at once; the rail, the
  selection and the mini toolbar keep working. Not remembered across sessions.
- At 1280×800 with a docked panel the page area is at least 780 px wide
  (68 sidebar + 64 rail + 320 dock).

## Opens fresh (FLOW-536)

- Every edit session opens in the **default view**: inspector docked on the
  right at 320 px, nothing selected, zoom Fit, no panel open or floating, grid
  lines and snap on. The editor's layout (`EditorPrefs` in
  `editor-context.tsx`) is plain React state reset to `defaultPrefs` when
  editing ends, so dock width, floating places and zoom work within a session
  and are never stored.
- Earlier versions stored it in `localStorage` as `flowbase.editor-prefs.<user>`;
  `forgetOldPrefs` deletes any such key when the app shell mounts.
- Recovery of unsaved layout changes after a reload (FLOW-468, `edit-draft.ts`)
  is the Admin's work, not editor layout, and stays.

## Fit-to-screen zoom (FLOW-490)

- While editing, the page's content (`.page-zoom` in `AppShell.tsx`, around the
  routed page; section tabs and notices stay outside) is laid out at its
  **reference width**: the width it has outside live edit on this screen (the
  viewport less the Admin's normal sidebar, within `main`'s 1800 px cap). It is
  then drawn with `transform: scale()` (`usePageZoom` in `editor-shell.tsx`,
  CSS variables `--page-ref-width`, `--page-zoom`, `--page-zoom-height`,
  `--page-spill`). So cards that sit side by side for staff sit side by side
  while editing.
- **Zoom control** in the top bar: Fit (default: scales the page to the space
  beside the rail and dock, never above 100%), 100%, − and + in 10% steps
  between 50% and 150%, and the current %. Ctrl/Cmd+scroll zooms; Ctrl/Cmd+0
  returns to Fit. Held as `zoom` ("fit" or a %) for the edit session only
  (FLOW-536).
  Preview as uses the same zoom.
- **Pointer math**: screen px are turned into layout px with `screenScale()`
  (`src/components/shared/screen-scale.ts`): row edges, column dividers and
  table column widths divide the pointer's movement by the zoom; free
  placement, moves and drops already work in proportions of on-screen boxes.
  Rows stay a % of the real screen height, so an edit at 75% saves what the
  same edit at 100% saves.
- The page grid's own toolbar is drawn beside the page (portalled into
  `.app-shell`), so it is neither scaled nor pinned to the zoomed page; a
  nested grid's toolbar stays in its cell. Drawers, dialogs, popovers and the
  editor's panels are portalled too and keep their normal size.
- Zoomed wider than the space (e.g. 100% beside the dock), the page scrolls
  sideways far enough to bring its right edge out from under the dock.

## The rail's panels (FLOW-465, FLOW-466)

Each page grid editor registers `PageTools` with its grid handle
(`editor-context.tsx`): adding, the page tree, moving, hide and lock, Hidden
and Deleted, and Reset. Nested page grids (a card holding a page of its own,
like an event's Timeline) register theirs too and follow the page's own.

- **Add**: search, All / Cards / Tables / Content, and tiles: Card, Card ·
  Standard / Elevated / Minimal (the presets set its style), Fields (one
  record's fields as boxes), Table, Text, Heading, Note and Divider (a new text
  variant, `pageTextVariants`, drawn as a line across its cell). A tile is
  dragged (HTML drag data `application/x-flowbase-add`) onto an empty cell,
  onto a cell of free elements (placed freely where dropped,
  `addFreeBlock`) or between two rows (a new one-column row there, 20% of the
  screen, `addBlockInNewRow`); or clicked, then a cell is picked (or "New row at
  bottom"; with no empty cell it goes in at once). New items start without a
  heading. The limits (40 blocks, 12 custom cards) disable a tile and say why.
  "Add to" picks a nested page grid when there is one. No page offers
  Admin-defined link buttons yet, so there is no Button tile; a filter belongs
  to its table or filter bar, so there is no Filter tile.
- **Structure**: the page header's elements, then rows → cells and stacks →
  elements (with their kind) → each element's headings, buttons, filter bars,
  tables and card boxes (read from the page). Click selects on the canvas (and
  opens the inspector); the canvas's selection is highlighted. Drag an element
  onto another (a taken cell swaps) or an empty cell, or press Alt+Up/Down on
  it, to move it by the canvas's rules. Hover shows Hide (the page's own
  cards) and Lock. Shift-click adds an element to the canvas's selection (or
  takes it out), for FLOW-467's group actions. Hidden and deleted elements
  aren't listed.
- **Deleted**: Hidden (n) with Show; Deleted (n) with who deleted it and when,
  Restore (to its last place, or a cell the Admin picks) and Delete forever
  (FLOW-282 rules: built-ins keep a tombstone, custom items go); deleted texts
  and headings too; "Reset this page to the original…" with its confirmation.
  `useDeletion` now saves the Admin's name as `by`.
- **Words**: search this page's wording (a result opens it in place); "Changed
  on this page" with the current words, "Was “<default>”" and Use original;
  saved edits that no longer match a screen (moved here from their notice).
  Editable words show a faint underline on hover instead of a dashed outline.
- The Menu panel is gone (FLOW-539): see Arranging the sidebar.

## Free placement inside a cell (FLOW-462)

Art (2026-12-02): an element can move freely, unsnapped, **inside its cell**
(or merged area or stack cell), never across the page, so the row and column
structure still lines up on phones. Applies to page blocks and to boxes
inside cards.

- **Model** (`shared/page-grid.ts`, `shared/layout.ts`): an element with
  `free: { x, y, w, h, z }` is Free; without it, Snap to grid (the default).
  `x`, `y`, `w` and `h` are basis points of the cell's width and height
  (100% = 10000), `z` its stacking order among the cell's free elements.
  A cell holds one snapped element **or** any number of free ones, which may
  overlap; never both. `gridProblems` (so `layoutProblems` and a PUT's 400)
  checks it, and that a free place stays inside its cell and is at least 5%
  each way. No SQL migration.
- **View mode** (`grid-layout.tsx`): a cell of free elements is one
  `position: relative` area (`.grid-free-area`) holding them absolutely at
  their percentages, back to front, so they keep the same % place at every
  width, phones included; content that doesn't fit scrolls inside the
  element. Fill (FLOW-461) doesn't apply to them. Hide on phone works the
  same.
- **Editing** (`grid-canvas.tsx`, `shared/page-grid-edit.ts`): the
  inspector's Layout tab has **Snap to grid | Free**. Free starts as the
  whole cell, in front. Snap back is refused, with the reason, while the cell
  holds other free elements; alone, the element fills its cell again.
  Dragging a free element moves it inside its cell (its Move handle, or
  Enter and the arrow keys, takes it to another cell, keeping its place
  there); its eight handles resize it (5% minimum). While dragging, pink
  guides show when an edge or centre lines up with another free element's or
  the cell's edges or centre, and it catches on them within 4px; holding Alt
  turns the catch off. The arrow keys nudge a selected free element by 0.5%
  of its cell, Shift+arrow by 5%. **Bring forward** / **Send back** (mini
  toolbar and inspector) step it through the cell's stacking order. With the
  Grid panel's Snap to grid off (FLOW-458; Alt flips it while dragging),
  dropping an element onto a cell makes it Free there, centred where it was
  dropped (half the cell each way, or its own size if it was free already).
  A snapped element can't drop onto a cell of free ones (turn Snap to grid
  off), nor a free one onto a snapped element's cell.
- Tests: `tests/settings/free-placement.test.ts` (model, bounds, order,
  nudge), `free-placement-render.test.tsx` (view mode); Playwright
  `tests/e2e/settings/free-placement.spec.ts` (AC1–AC5).

## Which cards can collapse (FLOW-463)

- **Model** (`shared/layout.ts`): a block may carry
  `fold: { allowed, start: "open" | "collapsed", stamp? }`. With no `fold`
  the code decides, as before (`Section collapsible`, `FoldableSections`,
  FLOW-347/350). No SQL migration.
- **Render** (`src/components/shared/card-fold.tsx`, `index.tsx`): the page
  grid gives each block's `fold` through `BlockFoldConfigContext`; the
  block's outermost card (`Section`, or a custom card via `useCardFolding` /
  `FoldBody`) takes it and its nested cards don't, so a nested grid's blocks
  (event tabs) use their own. `allowed: false`: no arrow, always open, not
  registered with Expand all / Collapse all (which hides when no card on the
  page can fold). A custom card folds only when allowed and it has a heading.
- **Remembered choice**: localStorage stores `open`/`closed`, plus
  `:<stamp>` when the card has one. A stored choice whose stamp isn't the
  card's current one doesn't count, so when the Admin changes Starts (or turns
  collapsing on) everyone sees the new start once, then their choice is
  remembered again.
- **Editor**: the Layout tab's "People can collapse this card", "Starts: Open
  / Collapsed" (each change a new stamp) and "Use the page's setting".
- Tests: `tests/core/card-fold-setting.test.tsx`; Playwright
  `tests/e2e/settings/card-fold-setting.spec.ts` (AC1–AC4).

## Select several elements (FLOW-467)

- **Selecting** (`editor-context.tsx`, `grid-canvas.tsx`): on a page grid,
  Shift-click adds or removes a block (`toggleSelect`); one on another grid
  starts a new selection. Ctrl/Cmd+A selects every block of the selection's
  grid (the page's own with nothing selected; `GridHandle.selectAll`). Esc
  clears. `editor.group` holds them in the order picked (the first is the
  anchor); `selection` is the last picked. Grouped frames get
  `data-grouped`; the last picked draws the group's mini toolbar. The
  breadcrumb and inspector title read "N selected".
- **Actions** (`page-grid-editor.tsx`, `shared/multi-select.ts`): mini toolbar
  Align (opens Layout; disabled with the reason for snapped elements or
  different cells), Lock/Unlock, Hide (only when every block is a built-in),
  Delete (one confirmation naming the count). Inspector: Layout (Align left,
  centre, right, top, middle, bottom; Distribute horizontally/vertically;
  Same width/height as the first selected), Style (options that differ show
  "(Mixed)" and a change applies only that option to all; a preset or
  Default look replaces the whole style), Visibility (roles, "Mixed" when they
  differ; not offered with text in the selection). Each action is one commit,
  so one Undo. Locked blocks are skipped by align, hide and delete, and the
  message says "N locked item(s) skipped".
- Readings: boxes inside a card grid and headings/buttons are selected one at
  a time; the Structure tree's Shift-click comes with FLOW-465.
- Tests: `tests/settings/multi-select.test.ts`; Playwright
  `tests/e2e/settings/multi-select.spec.ts` (AC1–AC4).

## Show a card only when… (FLOW-469)

- **Model** (`shared/show-when.ts`, `shared/layout.ts`): a block or a box may
  carry `showWhen: [{ field, op, value }]` (AND, at most 10), on the page
  record's source (`recordPages`). Operators by kind: pipeline status (a
  status labelled `labels.pipeline-status`: is, is not, is at or after, is
  before; Lost is off the order), choice (is, is not, is any of), yes/no,
  number and money (=, ≠, >, ≥, <, ≤; money entered in dollars), date (before,
  after, within the next N days, is set, is empty), text (contains, is empty,
  is set). `layoutProblems` refuses an unknown field, an operator that doesn't
  fit, a bad value, or conditions on a page without a record, with the path.
- **View mode** (`page-grid.tsx`, `layout-boxes.tsx`): an element whose
  conditions fail is left out and its cell stays empty, like a hidden block,
  re-checked whenever the page's record row changes (status change, Edit
  save). A field the viewer can't read counts as empty. Not a security
  boundary.
- **Edit mode**: everything shows; an element with conditions has a
  "Conditional" tag whose tooltip gives the rule. Preview as (FLOW-455)
  evaluates it. The Visibility tab's "Show only when…" / "+ Add condition"
  (`show-when-editor.tsx`) lists the record's fields the Admin can read.
- Tests: `tests/settings/show-when.test.ts`; Playwright
  `tests/e2e/settings/show-when.spec.ts` (AC1–AC4).

## Hidden on this record (FLOW-483)

- **Prop** (`page-grid.tsx`): `PageGrid`'s `hiddenHere` takes block ids hidden
  on the page's record (the Event page passes the event's Cards choices). View
  mode runs `hideHere` (`shared/page-grid.ts`) before `viewGrid`: a row whose
  present blocks are all hidden here counts them as absent, so it closes up; a
  row that still shows a block keeps the hidden one's cell empty, so its
  neighbours stay put. With no saved layout the hidden blocks are left out.
  It combines with role visibility and "Show only when": a block shows only if
  all of them allow it.
- **Edit mode** shows every block; a hidden one carries a "Hidden on this
  event" badge (bottom-left, `layout-hidden-here`).
- **`onVisibleIds`** tells the page which of its code blocks this viewer could
  see (role and conditions applied), for the event's Cards menu.
- Tests: `tests/events/event-cards.test.tsx`; Playwright
  `tests/e2e/events/event-cards.spec.ts`.

## Edit mode follows the layout (FLOW-388)

- A record page in Edit mode keeps its layout: its field card renders as in
  view mode, and every shown field box (in the field card or any "This record"
  card) becomes that field's input, in the box where it shows
  (`FieldEditorContext`, `recordFieldEditor`, `RecordEditing`). A field shown
  twice edits one draft value in both; a field not shown anywhere has no input.
  With no saved boxes the page's own facts show their inputs as before.
- Inputs come from the page by field key (the same inputs its facts use), or
  from the registry type for an `editable` field the draft has; a field the
  page marks `null` (a status changed in the page's own control) or a
  read-only one shows its value. List and related-list cards never turn into
  inputs. One Save sends one request; Cancel discards every card's edits;
  "This record" cards reload their values after Save.
- Done on the event and lead pages, and (FLOW-413) the client, venue and
  vendor pages, which share `useRecordEdit` and `RecordEditActions`
  (`src/components/shared/record-edit.tsx`): a draft from the record, one save
  through its update API with the loaded `updatedAt` (a stale save reloads the
  current version and says so), and "This record" cards reloaded after Save.
  Their contacts and a venue's areas edit in place in their own cards; the
  create drawers stay.
- FLOW-415: the inventory item page, the staff page and the proposal drawer's
  facts edit in place the same way. The item page's field-card fields (name,
  code, category, group, unit, description, and color or tier when placed in
  a card) are inputs where they show; its kind and classification, ratio,
  rental or service details and Active sit in a "More details" section under
  the field card while editing, and a consumable's purchasing in Purchasing
  (`src/features/inventory/inventory-item-edit.tsx`). A non-Admin's change to
  a Master item is still submitted for approval, not saved. The staff page's
  one Edit mode covers its facts, role, positions, SMS consent, details and
  notes in one request (Admin everything; the person their own phone,
  secondary email and SMS consent; nobody their own role); an account's email
  still changes through its own Change button. The proposal drawer edits its
  title and notes (notes moved into the facts card). `useRecordEdit` no longer
  needs `updatedAt` (staff records have none).
- Tests: `tests/settings/record-edit-boxes.test.tsx`; Playwright in
  `tests/e2e/settings/card-grid.spec.ts`,
  `tests/e2e/settings/record-edit-pages.spec.ts` and
  `tests/e2e/settings/record-edit-more-pages.spec.ts`.

## Every card and table editable (FLOW-392, FLOW-530 to 532)

- `builtinCards` adds the dashboard's My Tasks and All Tasks and an event's
  Tasks and Proposals; `layoutTables` adds All tasks, the kitchen overview and
  Payroll's two tables, so every DataTable on a routed page offers Columns
  (the legacy unrouted Proposals table is listed in `fixedTables`).
- `shared/layout-editability.ts` lists, per `<pageKey>/<blockId>`, the tables
  and field cards a block holds (`blockParts`), every other built-in card as a
  card of parts with what it does (`partBlocks`, `partKinds`), and the blocks
  with nothing to change (`fixedBlocks`): only `placeholder.page/content`.
  FLOW-392's info mark and "This card's content can't be changed here" are
  gone from the editor.
- `tests/settings/layout-editability.test.ts` fails for a block on a page grid
  (from the key manifest) that is in none of these, a stale entry, a block
  other than the placeholder in `fixedBlocks`, or a DataTable in neither
  `layoutTables` nor `fixedTables`.

## Every part of a built-in card (FLOW-530 to 532)

- Q2 A: what a built-in card does stays in code; each **part** of it is a
  FLOW-432 row item of the card's parts row. A part is renamed through its
  wording (FLOW-240), restyled (Style tab, S/M/L), moved up or down within the
  card, hidden, limited to some roles, or deleted to the Deleted panel
  (listed as a "Part") and restored.
- `CardParts` (`src/app/live-edit/layout-row.tsx`) makes the row, only in a
  block listed in `partBlocks`:
  - a `Section`'s body is the row `<heading key>.parts`;
  - what a page puts straight in a built-in block (no Section) is the row
    `<block id>.parts` (`page-grid.tsx`);
  - a lone wrapper (a card's `<form>`) is looked through, so its children are
    the parts and the form still submits;
  - a child that keeps parts of its own stays where the code puts it: a
    `LayoutRow`, `FilterRow`, `Section` / `FoldableSections` (marked
    `ownsParts`) or a nested `PageGrid`.
- A part's id follows the row item rules (its `LayoutItem id`, else its first
  wording key); a child with neither stays put. Names longer than 40
  characters are cut at a word. Repeated parts on every row of a list (the
  Lists card's Restore, row `lists.archived-row`) share one item.
- Q1 A: deleting a part that acts (a button, link or submit) warns "This
  removes <name> from this card: what it does stops working here until you
  restore it." FLOW-531 Q1 B: a Note's body can be deleted the same way.
  Hiding or deleting never changes permissions.
- FLOW-531: in a card of parts a heading's button has **Move into card**
  (`rows["<heading key>.actions"].items[id].inCard`, its look copied to the
  parts row, where it becomes the first part) and back, **Move to heading**.
- The Content tab of a card of parts says what the card does (`partKinds`)
  and lists its selectable parts (`card-parts.tsx`); choosing one selects it.
- Instrumented with `LayoutItem` where the generic row can't name a part:
  Files cards (`attachments.hint`, `attachments.files`), the Event's Notes
  body (`events.event-detail.notes-body`), the BEO tab's section headings and
  details (`event-beo.<block>.heading` / `.details`; Q1 A: the printed and
  offline BEO keep the BEO editor's layout), and Settings › Records' Lists
  value buttons (`lists.value-actions`, `lists.archived-row`).
- Saved in `LayoutDoc.rows` (no SQL migration); `rowItemSchema` gains
  `inCard`.
- Tests: `tests/settings/card-parts.test.tsx`,
  `tests/settings/layout-editability.test.ts`; Playwright
  `tests/e2e/settings/card-parts.spec.ts` and
  `tests/e2e/settings/card-grid.spec.ts`.

## Arranging the sidebar (FLOW-405)

- In live edit an Admin adds, renames, removes and reorders sidebar headings
  and the tabs under each heading. The arrangement is one document,
  `NavLayoutDoc` (`shared/navigation-layout.ts`), stored in `ui_layout` under
  the reserved key `app.navigation` (no migration; `GET /api/layout` skips it
  and `/api/layout/app.navigation` is refused). It is delivered with
  `GET /api/permissions` and saved with `PUT /api/permissions/navigation-layout`
  (`layout.edit`, audit-logged, validated by `navLayoutProblem`), in the same
  live-edit Save and Cancel as everything else.
- `mergeNav` puts the document's order first and appends any code heading or
  tab it doesn't name, so tabs added in code later show at the end. Removing a
  built-in hides it for everyone (its route shows "Not available"); removing an
  Admin's own heading or tab deletes it. Both go to the sidebar's **Removed**
  tray, where Restore brings them back; a removed custom tab keeps its page
  layout. The first tab of a heading is where the heading's link goes.
- An Admin's own tab is a blank grid page at `/<heading>/p/<tab>` (page key
  `custom.<heading>.<tab>`, `CustomTabPage` in `src/app/router.tsx`) filled
  with cards, notes and tables like an Overview page. A new heading starts with
  one such Overview tab. Ids are slugs of the first name; renaming keeps them.
- FLOW-466 moved all of it into the editor's **Menu** panel: headings with
  their tabs, dragged into order (a heading above another, a tab before
  another under its heading) or moved with the arrow buttons (keyboard); a
  click opens a heading or tab to rename it (a built-in's name is its live
  wording `nav.<id>`), set "Who sees this" (FLOW-284/406, the same checks as
  the sidebar's popover) or remove it; "+ Add heading" and "+ Tab"; a Removed
  section with Restore. Changes preview in the sidebar and save with Save
  changes. A tab stays under its own heading: its route and page layout
  belong to that heading, so a drop onto another heading says so. The
  sidebar's own arrow, rename, add and Removed controls are gone; its "Who
  sees this" popover stays. Role visibility applies to custom headings and
  tabs too.
- FLOW-539 moved it again, out of the editor to **Settings › Navigation**
  (Admin, `layout.edit`): a tree of headings and tabs dragged or arrowed into
  order, a name field per row (blank goes back to the default), Hide/Show,
  "Visible to" role checks, an icon picker (about 45 lucide icons from
  `navIcons`, with search and Default) and a live sidebar preview, with its
  own Save navigation / Discard changes. A built-in tab can now sit under
  another heading: the doc stores it there with `from: <home heading>`; it
  keeps its address, wording key and "Who sees" key (`homeKey`), and the
  breadcrumb follows the new heading. Headings and tabs carry an optional
  `icon` name; headings fall back to their built-in icon, tabs show one only
  when chosen (section tabs and the preview). Settings and the Dashboard can't
  be hidden from Admin. Documents saved by the old Menu panel still load.
- Code: `src/app/navigation-settings.tsx`, `src/app/nav-icons.ts`,
  `src/app/live-edit/nav-editor.tsx` (`useArrangement`, save), `src/app/navigation.ts`
  (`arrangedGroups`, `setNavLayoutPreview`), `src/components/layout/AppShell.tsx`.
  Tests: `tests/settings/navigation-layout.test.ts`,
  `tests/settings/navigation-settings.test.ts`,
  `tests/e2e/settings/navigation-settings.spec.ts`.

## Editing across pages: Page menu (FLOW-538)

- While editing, the canvas doesn't navigate: links, buttons, tabs and rows
  inside `.page-zoom` and `.section-tabs` are inert (`edit-guard.ts`), and a
  router PUSH to another path is blocked (`blocksEditorMove`). Back/forward
  and redirects still work, and stay in the editor.
- The top bar's **Page** menu lists the headings and tabs the Admin can open,
  the other pages, and **Records** (Event, Client, Venue, Vendor, Staff
  member, Inventory item, Proposal), with a search box; the current page is
  checked. A record kind opens the last one viewed on this device
  (`last-record.ts`), else the newest.
- Changes stay staged across pages; the top bar reads "N pages changed" when
  more than one page has changes, and Save / Cancel cover all of them. There
  is no prompt when switching pages.
- Tests: `tests/settings/edit-navigation.test.ts`,
  `tests/settings/live-copy.test.tsx`, `tests/e2e/settings/page-menu.spec.ts`.

## Hidden from Admin (FLOW-406)

- The role visibility controls and a block's "Visible to" include Admin.
  Hiding an item from Admin hides it in Admin's normal view only.
- Live edit shows the Admin everything (`setNavShowingAll`): items hidden from
  any role show dimmed (`nav-is-hidden`, `is-hidden-from`) with a "Hidden"
  badge whose tooltip lists the roles. A hidden page opened by URL offers
  Admins "Show in live edit". Settings and live edit can't be hidden from Admin.

## Table filters (FLOW-391)

- Every layout-aware table's filter bar can be arranged in live edit
  (the Filters button in the bar): add a filter on any `filterable` field of the
  table's source the Admin can read, rename an added filter, hide or show a
  built-in, remove an added one, and reorder them. Saved in
  `LayoutDoc.tableFilters[tableKey]` (checked by `layoutProblems`); Reset page
  layout brings the code's filters back.
- `<FilterBar table="…">` renders the arrangement (`LayoutFilterBar` in
  `src/components/table-filters.tsx`); a built-in filter is wrapped in
  `<FilterItem id name>` to be hideable and movable (Staff does; other bars keep
  their code filters fixed and take added filters after them). Search and
  toggles stay built-in.
- An added filter's control comes from its field type (`filterControl`):
  choices for a status, Any/Yes/No/Not set, a from–to date range, a people
  picker, a min–max number (money in dollars), or contains for text. What each
  viewer picks isn't saved to the layout.
- Filters combine with AND and a field the viewer can't read doesn't filter
  for them (`rowMatches` in `shared/table-filters.ts`). Tables that already
  have their rows filter in memory (`DataTable`). Paged lists send
  `tableWhere=<json>`: `worker/fields.ts` adds what it can to the list query as
  SQL (`tableWhereSql` in `worker/card-sql.ts`, plain columns only) and filters
  each page again in memory, keeping the paging headers. Lists without SQL
  columns (inventory) filter each page in memory, so a page can come back
  short; Load more continues.
- Tests: `tests/settings/table-filters.test.ts`,
  `tests/worker/layout-routes.test.ts`, `tests/e2e/staff/staff-table-filters.spec.ts`.

## Every card and table opens its editor (FLOW-414)

- `tests/e2e/settings/edit-every-card.spec.ts` opens every `builtinCards`
  card's inspector (Content with Row limit, then Layout, Style, Visibility;
  FLOW-459 AC2) and every sourced `layoutTables` table's inspector Columns on
  its page (FLOW-460 AC4), and fails if a card or table is added without a
  place in the sweep.

## Popovers above the page (FLOW-423)

Since FLOW-459/460 the Columns, Filters and Style popovers are gone (their
controls are in the inspector); the notes below still apply to the popovers
that remain (`FloatingPopover`).

- The Columns and Style popovers render through `FloatingPopover`
  (`src/app/live-edit/floating-popover.tsx`): a portal on `document.body`,
  fixed under the Columns button or in the block's top-right corner, flipped
  above or capped to the viewport (`placePopover`), scrolling inside itself.
  A card's height never changes and no card or grid block clips it. Escape or
  a click outside closes it; a Dropdown list opened from inside counts as inside.
- The Columns menu never shows two options with one name (`columnPickerRows`
  in `src/app/live-edit/column-labels.ts`): a registry field named like one of
  the table's own columns gets its source ("On hand (Inventory)"), and anything
  still alike is numbered. The inventory registry's text `category` is
  "Legacy category", as the rest of the app calls it.
- Tests: `tests/settings/column-picker-labels.test.ts`,
  `tests/e2e/settings/columns-menu.spec.ts`.

## Rows per page (FLOW-424)

- Every `DataTable` shows **Rows per page** (10, 25, 50, 100; 25 by default),
  the range and previous/next page. The choice is kept per person and table in
  `localStorage` (`flowbase.page-size.<user>.<tableKey>`,
  `src/components/shared/page-size.ts`); changing it returns to page 1, and so
  does a new list (its first row changes) or a new sort.
- API-paged lists pass their `usePagedList` as `paging`: the pager fetches the
  next API page when the page shown, or Next, needs rows not loaded yet, in
  place of Load more. While more exist the range reads "1–25 of 100+". The
  inventory lists, Order tab, vendors, clients, venues, past and lost events,
  the Calendar list and All tasks work this way; Export CSV still writes every
  matching row (`exportAll`). The Leads and Sales Overview lead tables use the
  same pager, with their own per-person, per-table page size. The old lead page
  size is carried into the shared storage key on first use. FLOW-481: their
  pager starts from the table's "Rows per page default" (`tables
  ["leads.inbox.table"].pageSize`, read with `usePageLayout` of the page), and
  the table's inspector shows that control (`TableLayout paged`).
- A record page's own tables (a client's Events, a venue's Event history) pass
  `allRows`: every row, no pager, so a record's lines are never on page 2 (Q1 A1).
- Tests: `tests/core/page-size.test.ts`, `tests/core/data-table-pager.test.tsx`,
  `tests/e2e/inventory/rows-per-page.spec.ts`, `tests/e2e/core/paging.spec.ts`.

## Delete column (FLOW-425)

- A table whose rows can be deleted names its record type in `layoutTables`
  (`deletable`). Its Columns menu then offers **Delete** (`DELETE_COLUMN`),
  shown, hidden and moved like any column and saved for everyone; the layout
  check refuses it on any other table.
- Each row's Delete cell is a trash button (`RowDeleteButton`,
  `src/components/shared/row-delete.tsx`, named "Delete <record name>" from the
  source's `titleField`). It asks first, then deletes through the table's own
  delete (`useDeletable`: archive, restorable from Settings › History), with
  the bulk bar's Undo toast and the server's skipped reasons. It never opens
  the row. A viewer without the record type's delete permission gets no Delete
  column. The lead table renders it in its own code.
- Not offered on the BEOs and Purchasing tables (no source, so no field
  Columns menu) or on tables with nothing to delete.

## Red Delete buttons (FLOW-449)

- FLOW-456: the app's red is `#a91e34` everywhere (`--error`, delete buttons,
  error text, live-edit trash icons, confirm dialogs); hover and pressed are
  `#8a1829`. Pipeline status colors keep their own reds (Closed `#a1261d`).

- Every button that deletes is red: a labelled one uses `Button
  variant="destructive"` (`btn-danger`, white on `#a91e34`, FLOW-456); an icon-only
  trash button, a table row's Delete and the proposal editor's Delete row,
  column and table use `variant="destructive-ghost"` (`btn-danger-ghost`, red
  text or icon on no fill). Live-edit trash icons keep `layout-delete` (red).
  Confirm dialogs' confirm button is always destructive.
- Contrast stays at least 4.5:1 in every state: hover and pressed darken to `#8a1829`, and
  disabled red buttons don't fade (they override `button:disabled`'s opacity).
- Not red (AC2): removing a filter in live edit only takes it off the view
  (`layout-delete--neutral`). Judgement calls made red because they delete
  data: releasing an equipment hold, removing a staffing slot, a pricing line,
  a BEO area, section, cue or photo, a payment, and a prep group.
- Guard: `tests/core/red-delete-buttons.test.ts` reads every component
  (`tests/core/delete-buttons.ts`) and fails on a `<Button>` or `<button>` that
  says "delete" or shows a trash icon without the red style; the AC2
  exceptions are listed there with their reason.
- Tests: `tests/settings/delete-column.test.ts`, `tests/core/row-delete.test.tsx`,
  `tests/e2e/settings/delete-column.spec.ts`.

## Spacing and borders per cell (FLOW-430)

FLOW-534 moved Spacing to the Layout tab with Compact / Fit / Spacious /
Custom (below); saved FLOW-430 values render as before.

- Ash picked option D: the Style popover's **Spacing** keeps the Compact /
  Normal / Roomy chips and adds **Custom…**, which opens sliders with px boxes
  for Padding, Margin, Border width and Radius, a Border style (solid, dashed,
  none) and **Edit sides ›** for each side on its own. Border color stays the
  existing color control.
- Saved in `styleSchema` (`shared/layout.ts`): `paddingPx`, `margin`,
  `borderWidth` (four sides each), `borderStyle`, `radiusPx`. Values are
  clamped (padding and margin 0–64, border 0–8, radius 0–32), not refused.
- Presets render exactly as before (AC3). Opening Custom… starts from the
  current preset's px (`presetPx`: compact 8, normal 16, roomy 28; corners 0,
  4, 16) or the cell's own default, so nothing moves; picking a chip again
  drops the custom values.
- Rendering (`layout-style-view.ts`): CSS variables plus `layout-custom-*`
  classes in `globals.css`. Padding and margin are capped at `8vw` per side so a
  card never overflows a phone.
- Applies to page blocks, card-grid boxes, headings and row items (FLOW-432).
- Tests: `tests/settings/layout-spacing.test.tsx`,
  `tests/e2e/settings/layout-spacing-rows.spec.ts`.

## Required field boxes can go too (FLOW-431)

- Every field box has Hide and Delete, registry `required` fields included
  (the Event title box, a proposal's title). The layout check no longer
  refuses a card without them.
- Q1 A1 = B: record Edit mode doesn't show a deleted or hidden required
  field; saving keeps its stored value, and the New forms still ask for it
  (they show every field).
- Still locked, on purpose: a built-in table's required column (the row's name
  that opens the record) and `locked` columns stay in the Columns menu, and a
  custom table card's required column stays checked. A custom Boxes card's
  required fields can now be unchecked.
- Tests: `tests/settings/required-field-boxes.test.tsx`,
  `tests/settings/layout.test.ts`.

## Buttons, headings, toggles and filters as layout items (FLOW-432)

- In live edit each of these is a selectable item with Move left/right, Style
  and Delete (to Deleted items, restorable): the page heading (`headers
  ["page-title"]`), card headings (`Section`, already deletable, now also
  styled), the page's action buttons (`PageHeader` children, row
  `page-actions`), a card heading's buttons (`Section action`, row
  `<heading key>.actions`), a FilterBar without a table (row
  `<block id>.filters`) and the Events › Overview calendar toolbar
  (`calendar.toolbar`, `calendar.view-switch`).
- Q1 A1 = A: an item moves only within its own row. Deleting hides the control
  only: permissions and the action are unchanged.
- Saved as `LayoutDoc.rows[rowKey] = { order, items: { [id]: { style,
  deleted, removed } } }`. `LayoutRow` (`src/app/live-edit/layout-row.tsx`)
  finds an item's id in a `<LayoutItem id>`, else the first wording key inside
  it (`<T id>`, a `copyId`, or a JSX label/placeholder/summary/title), so ids
  follow the wording key rules. A child with neither stays put. Items new in
  the code join at their code position after the saved order.
- Table filter bars keep FLOW-391's Filters popover (move, hide/show); Leads'
  Owners, Statuses and Sources are now `FilterItem`s there.
- Guard: `scripts/layout-row-coverage.mjs` +
  `tests/settings/layout-row-coverage.test.ts` fail on a PageHeader child
  (or a wrapper such as `EventsHeading`), Section action or FilterBar child
  with no id. Use `<LayoutItem id="<area>.<thing>" name="…">` for a component
  without wording of its own, or one whose wording changes with state.
- FLOW-481: the proposal page's Delete is a row item (`proposal-toolbar.end`,
  `LayoutItem id="proposals.delete"`, with the page's layout since the toolbar
  sits outside its PageGrid), so it is selected, recolored, moved and hidden
  like the others; unedited it stays #a91e34.
- Tests: `tests/settings/layout-row.test.tsx`,
  `tests/e2e/settings/layout-spacing-rows.spec.ts`; FLOW-481 in
  `tests/e2e/settings/editor-shell.spec.ts` and
  `tests/e2e/settings/layout-followups.spec.ts`.

## Loading indicator (FLOW-450, Q1 D)

- One indicator for the whole app (`src/components/shared/loading.tsx`):
  `LoadingIndicator` (and `LoadingSkeleton`, now the same thing) shows a
  spinner with a line saying what is loading ("Loading…" by default, "Loading
  proposal…", "Loading document…", "Loading screen…") in the place that is
  still loading. Its accessible name stays "Loading records"; it is a
  `role="status"` live region whose text is in the page from the start, so
  screen readers hear it.
- `TopLoadingBar` (in the app shell, across the top of the content area) runs
  while data a page asked for is still on its first load (TanStack Query
  queries with no data yet; background refreshes don't count) or while any
  in-place indicator is on screen: lazy pages, record pages, tables, cards and
  document previews.
- Neither shows for loads shorter than `LOADING_DELAY_MS` (200 ms), so fast
  pages don't flash. With `prefers-reduced-motion` the spinner and bar stand
  still.
- The proposal page and the document page keep the indicator until the PDF's
  pages are drawn, not just until the file arrives (`ProposalPdfView`); a
  failed load replaces it with the error. The Documents panel's PDF preview
  shows it until the browser has loaded the file.
- Tests: `tests/core/loading-indicator.test.tsx`, and the FLOW-450 test in
  `tests/e2e/sales/proposal-page.spec.ts` (held PDF request).

## Shared element descriptions and inspector controls (FLOW-524)

`src/app/live-edit/element-kinds.ts` describes the selectable elements and
organizers: display names, tabs, toolbar actions, applicable style options and
text-size defaults. Page and box profiles preserve their existing capabilities
(for example, page text has Layout and Style while inline subtitle text does
not). Record titles remain the element's label; generic names come from the
registry in Add, Structure, breadcrumbs and the inspector. New entries alone do
not make anything addable, and the saved layout document is unchanged.

`inspector-controls.tsx` provides `ColorField`, `SizePick`, `SpacingField` and
`Stepper`. ColorField opens a spectrum and hue picker with the Flowbase palette,
shared Your colors, hex input and Default. Escape closes it and returns focus to
the swatch. SizePick keeps the existing size labels and exact percentage
commit behavior; SpacingField keeps Compact / Normal / Roomy and Custom with
per-side values; Stepper clamps integer values and retains a discrete-choice
mode for the table's existing rows-per-page options. `grid-actions.tsx` shares
the page and box movement, lock, hide and stacking controls.

Tests: `tests/settings/element-kinds.test.tsx`, `inspector-controls.test.tsx`,
`color-palette.test.tsx`, and the existing editor Playwright specs. Color tests
open the swatch before using the picker; their save, contrast and palette
assertions remain in place.

## Nothing acts while editing; text sizes everywhere (FLOW-525)

- While live edit is on (not Preview), `guardPage()` (`src/app/live-edit/edit-guard.ts`)
  listens in the capture phase on the page content (`.page-zoom`): clicks, Enter or
  Space, typing, `submit`, `change` and `beforeinput` on buttons, links, row items,
  notes and form controls never reach them. The editor's own chrome (mini toolbars,
  guides, canvas inputs, tabs, dialogs, the word editor) is left alone. The sidebar
  and section tabs keep their old single-click wording until FLOW-538.
- One click (or focus + Enter) selects the innermost element (Q1 A). A double click on
  words opens the word editor; typing a printable key on a selected text opens it with
  the key added at the end (Q2 A, `appendOnOpen` in `src/app/copy.tsx`).
- Canvas text blocks and boxes (`CanvasTextInput`) stay read-only until a double click
  or a typed key. A Note opens only on a double click, never a key.
- Every text kind has S/M/L (`shared/text-style.ts`): heading 16/20/26, subheading
  14/16/19, body 13/15/17, label 12/13/14 px. The mini toolbar and Content tab show
  them; **Advanced ›** adds exact px (8–96), bold, italic, underline, strikethrough,
  highlight, align, line height and letter case, saved as `style.font`
  (`fontSchema`). Exact px wins over S/M/L; **Default text** clears `font`. Headings'
  older `titleSize` still reads as their size until changed.
- Button text is a label; the page subtitle is a subheading.

## Uncrowded editor controls (FLOW-527)

- The word editor's grid is `minmax(0, 1fr)` with `--gap-control` between fields and
  buttons; its key line takes its own row with an ellipsis. Visible-to checks wrap
  with `--gap-items` between items.
- `tests/e2e/no-crowding.ts` (`expectNoCrowding`) fails on a control overlapping a
  sibling, closer than 4 px to one on the same line, or past its container. Steppers
  and `[data-joined]` groups count as one control.

## Organizers and Content (FLOW-529)

- The Add panel has All / Organizers / Content tabs. Organizers: Rows (Standard,
  Elevated, Minimal), Fields, Table. Content: Text, Heading, Button, List, Note,
  Divider. Untitled cards are named "Rows" or "Fields"; nothing is called "Card".
- No "Add to" menu: the panel says **Adding to: …**. It is the selected organizer (a
  Fields card's own grid, an event tab's grid), else the page ("Event page"). Esc
  goes back to the page.
- A Fields card is edited in place on the canvas; content dropped into one of its
  empty cells goes there. Organizers can't go inside a Fields card.
- A Button links to a Flowbase page (`link: { page }`) or a web link (`link: { url }`,
  https only); a List has one item per line, bullets or numbers.
## An organizer's own grid (FLOW-533)

- A Fields card (a custom card showing boxes) or a built-in card whose
  values show as boxes keeps its own grid in its **Layout** tab, "Inside this
  organizer" (`organizer-grid-panel.tsx`): Rows and Columns (`Stepper`), each
  column's width in exact % (Apply widths; refused unless they total 100%,
  each at least 1%) and the Gap, Compact / Fit / Spacious (6×4, 12×8 and
  20×14 px between columns × rows; Fit is the old fixed gap). Below it, "This
  organizer on the page": placement, width, height, Fill, spacing, phones,
  lock and collapse, as before.
- Operations (`shared/organizer-grid.ts`) run on the boxes as a grid
  document (`boxGridDoc`) with the page grid's own: Rows adds or removes at
  the bottom (`addRow` / `removeRow`), Columns at the right of every row
  (`addColumn` / `removeColumn`; a changed row gets equal columns). Nothing
  removes a box: taking away a row or column that holds one is refused and
  names it ("Move Guests out of column 3 of row 1 first.").
- The gap is saved as `gap` on the boxes display and on `fieldBoxes`
  (`boxGapOptions`, absent = Fit); `boxGridOf`, `boxGridDoc` and
  `fromBoxGridDoc` carry it. No SQL migration.
- While the organizer or one of its boxes is selected the canvas draws its
  inner grid with the page grid's guides (`OrganizerCanvas`, the card grid
  editor without its add menus), so the Grid panel and the boxes' own
  inspectors work as for field cards.
- The **Content** tab keeps Heading, Shows, Display as, Fields, Which rows,
  the preview and **one "+ Add"** (a menu of the fields not shown yet and, on
  a boxes card, Heading, Text and Note), which puts it in the first empty cell
  or a new row. The "Box layout" grid editor and the Add text menus are gone
  from it. Field cards keep their grid editor on the canvas, unchanged.
- Tests: `tests/settings/organizer-grid.test.tsx`; Playwright
  `tests/e2e/settings/editor-organizer-spacing-fold.spec.ts`.

## Spacing you can see (FLOW-534)

- Spacing moved from the Style tab to the **Layout** tab of cards, Notes and
  boxes (headings, buttons and filter bars keep it in Style):
  **Compact / Fit / Spacious / Custom** (`SpacingField`). The quick actions
  are margin / padding 4/8, 8/14 and 16/24 px (Q1), saved as custom px
  (`margin`, `paddingPx`; `spacingPresets`, `spacingPresetOf` in
  `shared/layout.ts`), so FLOW-430's saved `padding: compact | normal | roomy`
  renders exactly as before (AC5) and the control notes "Saved earlier as …".
  A new card starts at Fit. Custom has − / + steppers for Padding, Margin and
  Border width plus Border style, and "Link sides" (off: top, right, bottom,
  left each). Corners got an exact px stepper in the Style tab instead of the
  old Radius slider.
- **Overlay** (`spacing-overlay.tsx`): while the pointer is over the control,
  focus is in it, or a value changes, the selected element's margin (orange),
  border (indigo line) and padding (green) are drawn over the canvas with
  their px values, re-measured every frame so each press shows at once.
- **Settings cards** (Q2): on `settings.*` pages a card without its own Fill
  setting doesn't fill its cell (`pageFillDefault`, `fillStyle`'s
  `fillDefault`), so a short card next to a tall one is only as tall as its
  content. Turning Fill on there saves `fill: true`.
- In edit mode a card stretched by its row labels the extra space
  **"Stretched to match row"** (`stretch-note.tsx`), on every page.
- Tests: `tests/settings/spacing-presets.test.tsx`,
  `layout-spacing.test.tsx`, `inspector-controls.test.tsx`; Playwright
  `editor-organizer-spacing-fold.spec.ts`, `layout-spacing-rows.spec.ts`.

## Column-based collapse and collapsible Notes (FLOW-535)

- View mode only: a block moves up into the space folded cards free above it
  when, across its whole width, everything directly above it is folded (or
  empty beside a folded card). Any open card above it keeps it in place, and
  authored empty space alone never moves anything (Q1). It replaces
  FLOW-422's "whole row folded" rule for moving things up (a fully folded row
  still collapses as before).
- `liftOffsets` (`shared/fold-placement.ts`) works on measured boxes: a
  block looks at the row above (a stack there counts by its bottom sub-row);
  a stack's lower sub-row looks at the sub-row above it; a block under a moved
  folded block follows it. Phones keep each row's arrangement, so on one
  column it is "move up when the card above is folded" (Q2).
- `GridView` (`page-grid.tsx`) measures with the grid's one ResizeObserver
  and recomputes on fold, unfold or a resize burst (once a frame), applying a
  negative top margin (`data-lifted`). The saved layout never changes;
  unfolding puts everything back. Live edit shows the saved layout.
- **Notes collapsible**: a Note (text block) gets "People can collapse this
  card" and Starts in its Layout tab, like cards, and built-in Notes blocks
  fold even when their content has no foldable card of its own
  (`NotesFold`, `notes-fold.tsx`; a card inside that takes the block's
  setting claims it through `BlockFoldClaimContext`, so there is one
  chevron). The folded label is the note's title, else its first line; the
  fold is remembered per person (FLOW-347/422).
- Tests: `tests/settings/fold-placement.test.tsx`; Playwright
  `editor-organizer-spacing-fold.spec.ts`.
