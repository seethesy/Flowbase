import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "react-router-dom";
import { Eye, Printer } from "lucide-react";
import { kitchenDisplayLabels } from "../../../shared/kitchen-menu";
import type { KitchenEventDish, KitchenEventDrink, KitchenEventMenu } from "../../../shared/kitchen-overview";
import { formatBusinessWeekdayDate } from "../../../shared/time";
import { LabelT, T } from "../../app/copy";
import { GlanceTiles } from "../../app/live-edit/glance";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { TrailBackLink } from "../../app/navigation-trail";
import { useResource } from "../../app/useResource";
import { Button, ErrorText, LoadingSkeleton, PageHeader } from "../../components/shared";
import { PrintLayout } from "../../components/print/PrintLayout";
import { kitchenApi } from "../../services/kitchen";
import { time } from "../events/event-format";
import { RichTextView } from "../../components/rich-text/RichTextView";
import { isRichTextEmpty } from "../../../shared/rich-text-plain";
import "./kitchen-event-menu.css";

// The kitchen menu page of one event (FLOW-621), opened from Kitchen › Overview:
// Food ready by, # Servings and Sales manager, the event's notes (FLOW-678:
// read-only; the guests' allergies and dietary restrictions live there), the Menu (Dish
// with its category, Display, Allergens, Dietary, Notes, Recipe link) and the
// non-alcoholic drinks. Read-only. Print prints only the page content on Letter
// portrait with the event notes at the top; Print preview opens that
// layout on its own page (/print/kitchen/events/:id), without the app around it.

export const kitchenEventPrintPath = (eventId: string) => `/print/kitchen/events/${eventId}`;
const subtitleOf = (data: KitchenEventMenu) =>
  [formatBusinessWeekdayDate(data.date), data.venue].filter(Boolean).join(" · ");

// FLOW-678: the event's notes, read-only, where the guest allergies and
// dietary restrictions now live.
function EventNotes({ notes }: { notes: KitchenEventMenu["eventNotes"] }) {
  return (
    <section className="kitchen-allergies" aria-labelledby="kitchen-notes-title">
      <h2 id="kitchen-notes-title"><T id="kitchen-event-menu.notes.title">Event notes</T></h2>
      {isRichTextEmpty(notes)
        ? <p className="kitchen-allergies-text muted"><T id="kitchen-event-menu.notes.none">No notes yet</T></p>
        : <RichTextView doc={notes} className="kitchen-allergies-text" />}
    </section>
  );
}

function DisplayLabel({ display }: { display: KitchenEventDish["display"] }) {
  if (!display) return <>—</>;
  return <LabelT id="labels.kitchen-display" value={display}>{kitchenDisplayLabels[display]}</LabelT>;
}

// The Menu table. The page links each dish to its recipe; the printout has no links.
function DishTable({ dishes, links }: { dishes: KitchenEventDish[]; links: boolean }) {
  if (!dishes.length) return <p className="muted"><T id="kitchen-event-menu.menu.no-dishes">No dishes on the menu yet.</T></p>;
  return (
    <table className="kitchen-event-table" aria-label="Menu">
      <thead>
        <tr>
          <th scope="col"><T id="kitchen-event-menu.menu.dish">Dish</T></th>
          <th scope="col"><T id="kitchen-event-menu.menu.display">Display</T></th>
          <th scope="col"><T id="kitchen-event-menu.menu.allergens">Allergens</T></th>
          <th scope="col"><T id="kitchen-event-menu.menu.dietary">Dietary</T></th>
          <th scope="col"><T id="kitchen-event-menu.menu.notes">Notes</T></th>
          {links && <th scope="col"><T id="kitchen-event-menu.menu.recipe">Recipe</T></th>}
        </tr>
      </thead>
      <tbody>
        {dishes.map((dish) => (
          <tr key={dish.id}>
            <td>
              <strong>{dish.name}</strong>
              {dish.category && <small className="kitchen-event-category">{dish.category}</small>}
            </td>
            <td><DisplayLabel display={dish.display} /></td>
            <td>{dish.allergens.join(", ") || "—"}</td>
            <td>{dish.dietaryTags.join(", ") || "—"}</td>
            <td>{dish.notes || "—"}</td>
            {links && (
              <td>
                <Link to={`/recipes/${dish.recipeId}`} aria-label={`Recipe for ${dish.name}`}>
                  <T id="kitchen-event-menu.menu.open-recipe">Recipe</T>
                </Link>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DrinkTable({ drinks }: { drinks: KitchenEventDrink[] }) {
  if (!drinks.length) return <p className="muted"><T id="kitchen-event-menu.drinks.none">No non-alcoholic drinks on this event.</T></p>;
  return (
    <table className="kitchen-event-table" aria-label="Drinks (non-alcoholic)">
      <thead>
        <tr>
          <th scope="col"><T id="kitchen-event-menu.drinks.drink">Drink</T></th>
          <th scope="col"><T id="kitchen-event-menu.drinks.amount">Amount</T></th>
        </tr>
      </thead>
      <tbody>
        {drinks.map((drink, index) => (
          <tr key={`${drink.name}-${index}`}>
            <td>{drink.name}</td>
            <td>{drink.amount || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const tilesOf = (data: KitchenEventMenu) => [
  { key: "ready", label: <T id="kitchen-event-menu.glance.food-ready-by">Food ready by</T>, value: time(data.foodReadyTime) },
  { key: "servings", label: <T id="kitchen-event-menu.glance.servings"># Servings</T>, value: data.servings ?? "—" },
  { key: "sales", label: <T id="kitchen-event-menu.glance.sales-manager">Sales manager</T>, value: data.salesManager ?? "—" },
];

// The printed page (and Print preview): the event notes first, then the
// glance facts, the Menu and the drinks.
function KitchenEventDocument({ data, toolbar }: { data: KitchenEventMenu; toolbar?: ReactNode }) {
  return (
    <PrintLayout title={data.title} subtitle={subtitleOf(data)} toolbar={toolbar}>
      <div className="kitchen-event-document">
        <EventNotes notes={data.eventNotes} />
        <dl className="kitchen-event-facts">
          {tilesOf(data).map((tile) => (
            <div key={tile.key}><dt>{tile.label}</dt><dd>{tile.value}</dd></div>
          ))}
        </dl>
        <h2><T id="kitchen-event-menu.menu.title">Menu</T></h2>
        <DishTable dishes={data.dishes} links={false} />
        <h2><T id="kitchen-event-menu.drinks.title">Drinks (non-alcoholic)</T></h2>
        <DrinkTable drinks={data.drinks} />
      </div>
    </PrintLayout>
  );
}

// Print from the page: the printout is drawn beside the app (a portal on
// <body>), and while printing every other part of the page is left out.
function usePrintDocument() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add("printing-kitchen-event");
    const clear = () => { document.body.classList.remove("printing-kitchen-event"); setPrinting(false); };
    window.addEventListener("afterprint", clear, { once: true });
    const frame = requestAnimationFrame(() => window.print());
    return () => { cancelAnimationFrame(frame); window.removeEventListener("afterprint", clear); document.body.classList.remove("printing-kitchen-event"); };
  }, [printing]);
  return { printing, print: () => setPrinting(true) };
}

export function KitchenEventMenuPage() {
  const { id = "" } = useParams();
  const menu = useResource(["kitchen-event-menu", id], () => kitchenApi.eventMenu(id));
  const printer = usePrintDocument();
  const back = (
    <TrailBackLink to="/kitchen/overview">
      <T id="kitchen-event-menu.back">← Kitchen overview</T>
    </TrailBackLink>
  );
  if (menu.error) return <>{back}<ErrorText message={menu.error} /></>;
  const data = menu.data;
  if (!data) return <>{back}<LoadingSkeleton /></>;
  return (
    <>
      {back}
      <PageHeader pageKey="kitchen.event-menu" title={data.title} subtitle={subtitleOf(data)}>
        <Button onClick={printer.print}>
          <Printer size={16} aria-hidden />
          <T id="kitchen-event-menu.print">Print</T>
        </Button>
        <Button variant="outline" asChild>
          <Link to={kitchenEventPrintPath(data.eventId)}>
            <Eye size={16} aria-hidden />
            <T id="kitchen-event-menu.print-preview">Print preview</T>
          </Link>
        </Button>
      </PageHeader>
      <PageGrid pageKey="kitchen.event-menu">
        <Block id="allergies" name="Event notes" h={4}>
          <EventNotes notes={data.eventNotes} />
        </Block>
        <Block id="at-a-glance" name="At a glance" h={3}>
          <GlanceTiles tiles={tilesOf(data)} />
        </Block>
        <Block id="menu" name="Menu" h={12}>
          <section className="kitchen-event-section">
            <h2><T id="kitchen-event-menu.menu.title">Menu</T></h2>
            <DishTable dishes={data.dishes} links />
          </section>
        </Block>
        <Block id="drinks" name="Drinks" h={6}>
          <section className="kitchen-event-section">
            <h2><T id="kitchen-event-menu.drinks.title">Drinks (non-alcoholic)</T></h2>
            <DrinkTable drinks={data.drinks} />
          </section>
        </Block>
      </PageGrid>
      {printer.printing && createPortal(
        <div className="kitchen-event-print"><KitchenEventDocument data={data} /></div>,
        document.body,
      )}
    </>
  );
}

// Print preview (FLOW-621): the printed layout on its own page, outside the app.
export function KitchenEventMenuPrint() {
  const { id = "" } = useParams();
  const menu = useResource(["kitchen-event-menu", id], () => kitchenApi.eventMenu(id));
  if (menu.error) return <ErrorText message={menu.error} />;
  if (!menu.data) return <LoadingSkeleton />;
  return (
    <KitchenEventDocument
      data={menu.data}
      toolbar={(
        <Button variant="outline" asChild>
          <Link to={`/kitchen/events/${id}`}><T id="kitchen-event-menu.print-preview.back">Back to the kitchen menu</T></Link>
        </Button>
      )}
    />
  );
}
