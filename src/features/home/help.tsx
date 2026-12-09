import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Block, PageGrid } from "../../app/live-edit/page-grid";
import { T } from "../../app/copy";
import { usePermissions } from "../../app/permissions";
import type { Action } from "../../../shared/policy";
import { Button, PageHeader, Section } from "../../components/shared";
import { useBusinessSettings } from "../../services/settings";
import { WhatsNewCard } from "./whats-new";
import { appVersion } from "./changelog-data";
import "./help.css";

// Help & resources (FLOW-710): where to do the common jobs, who to ask, and
// the keyboard shortcuts. It replaced the prototype's "Room to grow" page.
const howTo: { id: string; task: ReactNode; area: ReactNode; to: string; permission?: Action }[] = [
  { id: "lead", task: <T id="help.how-to.lead">Add a lead and send a proposal</T>, area: <T id="help.how-to.lead.area">Leads</T>, to: "/leads", permission: "leads.read" },
  { id: "beo", task: <T id="help.how-to.beo">Build a BEO from an event</T>, area: <T id="help.how-to.beo.area">Events</T>, to: "/events/overview", permission: "events.read" },
  { id: "count", task: <T id="help.how-to.count">Count stock and make an order list</T>, area: <T id="help.how-to.count.area">Inventory</T>, to: "/inventory/order", permission: "inventory.read" },
  { id: "menu", task: <T id="help.how-to.menu">Plan an event's kitchen menu</T>, area: <T id="help.how-to.menu.area">Kitchen</T>, to: "/kitchen/overview", permission: "recipes.read" },
  { id: "availability", task: <T id="help.how-to.availability">Set my availability</T>, area: <T id="help.how-to.availability.area">Staff</T>, to: "/profile" },
];

export function HelpPage() {
  const permissions = usePermissions();
  const company = useBusinessSettings().company;
  const reach = [company.email, company.phone].filter(Boolean).join(" · ");
  return (
    <>
      <PageHeader pageKey="help.page" title={<T id="help.page.title">Help & resources</T>} />
      <PageGrid pageKey="help.page">
        {/* FLOW-798: what changed in this version, at the top. */}
        <Block id="whats-new" name="What's new" h={8}>
          <WhatsNewCard />
        </Block>
        <Block id="how-to" name="How do I…" h={8}>
          <Section title={<T id="help.how-to.title">How do I…</T>}>
            <ul className="help-links">
              {howTo.filter((item) => !item.permission || permissions.can(item.permission)).map((item) => (
                <li key={item.id}>
                  <Link to={item.to}>
                    <span>{item.task}</span>
                    <span className="muted">{item.area}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        </Block>
        <Block id="contact" name="Who to contact" h={5}>
          <Section title={<T id="help.contact.title">Who to contact</T>}>
            <p className="help-contact">
              <span>{company.name}</span>
              {reach ? <span className="muted">{reach}</span>
                : <span className="muted"><T id="help.contact.ask-admin">Ask your Admin for help.</T></span>}
            </p>
          </Section>
        </Block>
        <Block id="shortcuts" name="Shortcuts" h={5}>
          <Section title={<T id="help.shortcuts.title">Shortcuts</T>}>
            <ul className="help-shortcuts">
              {/* eslint-disable-next-line live-copy/no-literal-text -- key names on the keyboard, never edited */}
              <li><kbd>Ctrl</kbd> <kbd>K</kbd> <T id="help.shortcuts.search">search anything</T></li>
              {/* eslint-disable-next-line live-copy/no-literal-text -- a key name on the keyboard, never edited */}
              <li><kbd>Esc</kbd> <T id="help.shortcuts.close">close a drawer</T></li>
            </ul>
          </Section>
        </Block>
      </PageGrid>
      {/* FLOW-797: the version this site runs. */}
      <p className="help-version muted">
        <T id="help.page.version" values={{ version: appVersion }}>{"Flowbase version {version}"}</T>
      </p>
    </>
  );
}

// Any address no page answers (FLOW-710), and an Admin's own tab that no
// longer exists: it says which address was tried and goes back to the dashboard.
export function NotFoundPage() {
  const location = useLocation();
  return (
    <>
      <PageHeader pageKey="not-found.page" title={<T id="not-found.page.title">Page not found</T>} />
      <PageGrid pageKey="not-found.page">
        <Block id="content" name="Page not found" h={6}>
          <div className="not-found">
            <span className="not-found-mark" aria-hidden="true">?</span>
            <p className="muted">
              <T id="not-found.page.message" values={{ address: <code>{location.pathname}</code> }}>
                {"Nothing lives at {address}. It may have moved or been removed."}
              </T>
            </p>
            <Button asChild>
              <Link to="/"><T id="not-found.page.back">Back to dashboard</T></Link>
            </Button>
          </div>
        </Block>
      </PageGrid>
    </>
  );
}
