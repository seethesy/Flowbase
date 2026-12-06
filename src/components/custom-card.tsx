import { LayoutHeader } from "../app/live-edit/layout-deletion";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
// The app's client, named so pages render without a QueryClientProvider too (tests mount pages bare).
import { queryClient } from "../app/queryClient";
import { canReadField, fieldRegistry, type SourceKey } from "../../shared/fields";
import { cardTitle, layoutItemGone, type CardConfig } from "../../shared/layout";
import type { Actor } from "../../shared/access";
import { T } from "../app/copy";
import { usePermissions } from "../app/permissions";
import { cardRequestPath, cardsApi } from "../services/layout";
import { BoxesView, FieldEditorContext } from "./layout-boxes";
import { FieldLabel, FieldValue } from "./layout-fields";
import { NotesFold, noteLabel } from "../app/live-edit/notes-fold";
import { CONTENT_ORGANIZER_SOURCE } from "../../shared/organizers";
import { ErrorText, FoldBody, LoadingIndicator, rowOpenProps, useCardFolding } from "./shared";

// A custom card (FLOW-256): a title, a source (this record, a related list or a
// main list), and a table or boxes. The config is the same for everyone; the
// rows and fields come from the source's own API as the viewer, one request per
// card, so each viewer sees only what their role may.

type Record_ = { source: SourceKey; id: string } | null;

// The card's source and the related list's endpoint, or null when the card
// can't load on this page (a "This record" card off a record page).
function cardTarget(card: CardConfig, record: Record_): { source: SourceKey; relationPath: string | null } | null {
  if (card.source.type === "list") return { source: card.source.list, relationPath: null };
  if (!record) return null;
  if (card.source.type === "record") return { source: record.source, relationPath: null };
  const relationKey = card.source.relation;
  const relation = fieldRegistry[record.source].relations?.find((r) => r.key === relationKey);
  return relation ? { source: relation.source, relationPath: relation.path(record.id) } : null;
}

// Why a card with rows would render nothing (FLOW-326), or null when it shows
// something: no source on this page, or none of its columns or boxes can be
// shown to this viewer (unknown or unreadable fields, and no text boxes).
export function cardProblem(
  card: CardConfig,
  source: SourceKey | null,
  actor: Actor | null,
): "no-source" | "no-fields" | null {
  if (!source) return "no-source";
  const readable = (field: string) => actor !== null && canReadField(actor, source, field);
  if (card.display.type === "table")
    return card.display.columns.some((column) => readable(column.key)) ? null : "no-fields";
  const shown = card.display.boxes.filter((box) => !layoutItemGone(box));
  return shown.some((box) => box.kind !== "field" || readable(box.field!)) ? null : "no-fields";
}

// Reloads every card's rows: after a record page saves its Edit mode
// (FLOW-388), its "This record" cards show the saved values.
export const refreshCards = () => queryClient.invalidateQueries({ queryKey: ["layout-card"] });

// preview (FLOW-327): the card builder's live preview, without the header's
// layout controls.
export function CustomCard({ card, cardId, record, preview = false, titleHidden = false, organizer = false }: { card: CardConfig; cardId: string; record: Record_; preview?: boolean; titleHidden?: boolean; organizer?: boolean }) {
  const { actor } = usePermissions();
  const navigate = useNavigate();
  // FLOW-580: a Card or Note organizer shows its content and reads no rows.
  const contentOnly = Boolean(card.organizer);
  const target = contentOnly ? null : cardTarget(card, record);
  const path = target ? cardRequestPath(card, target.source, record?.id ?? null, target.relationPath) : null;
  const rows = useQuery({
    queryKey: ["layout-card", target?.source ?? null, cardId, path],
    queryFn: () => cardsApi.rows(path!, card.source.type === "record"),
    enabled: path !== null,
  }, queryClient);
  const source = target?.source;
  const problem = cardProblem(card, source ?? null, actor);
  // FLOW-463: a custom card folds when the Admin lets people collapse it. A
  // card without a heading has nowhere for the arrow, so it stays open.
  // FLOW-464: the old placeholder title "Heading" counts as none.
  const title = cardTitle(card);
  // FLOW-582: an organizer's title can be hidden (its block's style); a card
  // with its title hidden has nowhere for the fold arrow.
  const titled = Boolean(title);
  const folding = useCardFolding({ label: title, cardKey: `${cardId}.title`, collapsible: false });
  const fold = titled && !titleHidden && !preview ? folding : { ...folding, collapsible: false, folded: false, arrow: null };
  // A Note with its title hidden folds by its doc (FLOW-535), as before FLOW-580.
  const note = card.organizer === "note" && card.display.type === "boxes" ? card.display.boxes.find((box) => box.kind === "note" && !layoutItemGone(box)) : undefined;
  const heading = (
    <div className="section-heading">
      <h2>{title}</h2>
      {fold.arrow && <span className="section-heading-actions">{fold.arrow}</span>}
    </div>
  );
  return (
    <section className={`panel layout-card${contentOnly ? ` layout-card--${card.organizer}` : ""}${fold.folded && !fold.keepSpace ? " panel--folded" : ""}`} data-card-id={cardId} aria-label={titled && !titleHidden ? undefined : title || (card.display.type === "boxes" ? "Fields" : "Table")}>
      {/* FLOW-459: a card whose heading was deleted shows none. FLOW-582: an
          organizer's title is hidden, never deleted, so it has no Delete. */}
      {!titled ? null : preview || organizer ? (
        heading
      ) : (
        <LayoutHeader headerKey={`${cardId}.title`} name={`${title} header`}>
        {heading}
        </LayoutHeader>
      )}
      {contentOnly && card.display.type === "boxes" ? (
        note && titleHidden && !preview ? (
          <NotesFold label={noteLabel(note.noteTitle, note.text ?? "", title || "Note")} foldKey={`${cardId}.note`}>
            <BoxesView boxes={card.display} source={CONTENT_ORGANIZER_SOURCE.list} row={null} />
          </NotesFold>
        ) : (
          <FoldBody fold={fold}>
            <BoxesView boxes={card.display} source={CONTENT_ORGANIZER_SOURCE.list} row={null} />
          </FoldBody>
        )
      ) : (
      <FoldBody fold={fold}>
      {problem === "no-source" || !source ? (
        <p role="alert" className="error-message">
          <T id="layout.custom-card.no-source">This card's source isn't available on this page.</T>
        </p>
      ) : !path ? (
        <p className="muted">
          <T id="layout.custom-card.no-data">No data</T>
        </p>
      ) : rows.error ? (
        <ErrorText message={(rows.error as Error).message} />
      ) : !rows.data ? (
        <LoadingIndicator />
      ) : !rows.data.length ? (
        <p className="muted">
          <T id="layout.custom-card.no-data">No data</T>
        </p>
      ) : problem === "no-fields" ? (
        <p role="alert" className="error-message">
          <T id="layout.custom-card.no-fields">None of this card's fields can be shown. Edit the card and choose its fields again.</T>
        </p>
      ) : card.display.type === "table" ? (
        <div className="table-scroll layout-card-scroll">
          <table>
            <thead>
              <tr>
                {card.display.columns
                  .filter((column) => actor !== null && canReadField(actor, source, column.key))
                  .map((column) => (
                    <th key={column.key} style={column.width ? { width: column.width } : undefined}>
                      <FieldLabel source={source} field={column.key} />
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {rows.data.map((row, index) => {
                const href = fieldRegistry[source].recordRoute(row);
                return (
                  <tr key={typeof row.id === "string" ? row.id : index}
                    className={href ? "table-row-openable" : undefined}
                    {...(href ? rowOpenProps(() => navigate(href)) : {})}>
                    {card.display.type === "table" &&
                      card.display.columns
                        .filter((column) => actor !== null && canReadField(actor, source, column.key))
                        .map((column, i) => (
                          <td key={column.key}>
                            {i === 0 && href ? (
                              <Link to={href}>
                                <FieldValue source={source} field={column.key} row={row} />
                              </Link>
                            ) : (
                              <FieldValue source={source} field={column.key} row={row} />
                            )}
                          </td>
                        ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="layout-card-scroll">
          {rows.data.map((row, index) => {
            const href = card.source.type === "record" ? null : fieldRegistry[source].recordRoute(row);
            return (
              // FLOW-369: no Open link; the row itself opens the record.
              <div key={typeof row.id === "string" ? row.id : index}
                className={href ? "layout-card-row table-row-openable" : "layout-card-row"}
                {...(href ? { role: "link", tabIndex: 0, ...rowOpenProps(() => navigate(href)) } : {})}>
                {/* Record Edit mode (FLOW-388) reaches only "This record" boxes. */}
                {card.display.type === "boxes" && (card.source.type === "record"
                  ? <BoxesView boxes={card.display} source={source} row={row} />
                  : <FieldEditorContext.Provider value={null}><BoxesView boxes={card.display} source={source} row={row} /></FieldEditorContext.Provider>)}
              </div>
            );
          })}
        </div>
      )}
      </FoldBody>
      )}
    </section>
  );
}
