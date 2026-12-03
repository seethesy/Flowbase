import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, expect, it } from "vitest";
import { TestAuth } from "../auth-provider";
import { FoldableSections, Section } from "../../src/components/shared";
import { BlockFoldConfigContext, FoldAllButton, FoldAllProvider, readFolded } from "../../src/components/shared/card-fold";
import type { CardFoldConfig } from "../../shared/layout";

// FLOW-463: the Admin chooses which cards can collapse and how each starts.

const mount = (node: ReactNode) => render(<TestAuth>{node}</TestAuth>);
const inBlock = (fold: CardFoldConfig | null, node: ReactNode) => <BlockFoldConfigContext.Provider value={fold}>{node}</BlockFoldConfigContext.Provider>;

beforeEach(() => window.localStorage.clear());

it("shows no arrow on a card set to can't collapse, even on a screen that folds its cards (AC1)", () => {
  mount(<FoldableSections defaultOpen={false}>{inBlock({ allowed: false, start: "open" }, <Section title="Event details"><p>Venue</p></Section>)}</FoldableSections>);
  expect(screen.queryByRole("button", { name: /fold event details/i })).not.toBeInTheDocument();
  expect(screen.getByText("Venue")).toBeVisible();
});

it("starts collapsed for someone who never folded it (AC2)", () => {
  mount(inBlock({ allowed: true, start: "collapsed", stamp: "s1" }, <Section title="Payments"><p>Deposit</p></Section>));
  expect(screen.getByRole("button", { name: "Unfold Payments" })).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("Deposit")).not.toBeVisible();
});

it("resets a remembered choice once when the Admin changes how it starts, then remembers again (AC3)", async () => {
  const user = userEvent.setup();
  const card = (fold: CardFoldConfig) => inBlock(fold, <Section title="Payments"><p>Deposit</p></Section>);
  const first = mount(card({ allowed: true, start: "collapsed", stamp: "s1" }));
  await user.click(screen.getByRole("button", { name: "Unfold Payments" }));
  first.unmount();
  // Same stamp: the person's choice (open) counts.
  const again = mount(card({ allowed: true, start: "collapsed", stamp: "s1" }));
  expect(screen.getByText("Deposit")).toBeVisible();
  again.unmount();
  // The Admin changed the start state (new stamp): collapsed once.
  const changed = mount(card({ allowed: true, start: "collapsed", stamp: "s2" }));
  expect(screen.getByText("Deposit")).not.toBeVisible();
  await user.click(screen.getByRole("button", { name: "Unfold Payments" }));
  changed.unmount();
  mount(card({ allowed: true, start: "collapsed", stamp: "s2" }));
  expect(screen.getByText("Deposit")).toBeVisible();
});

it("Collapse all leaves cards that can't collapse open, and hides when no card can fold (AC4)", async () => {
  const user = userEvent.setup();
  const view = mount(
    <FoldAllProvider>
      <FoldAllButton />
      {inBlock({ allowed: false, start: "open" }, <Section title="Event details" collapsible><p>Venue</p></Section>)}
      {inBlock({ allowed: true, start: "open", stamp: "s1" }, <Section title="Payments"><p>Deposit</p></Section>)}
    </FoldAllProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Collapse" }));
  expect(screen.getByText("Venue")).toBeVisible();
  expect(screen.getByText("Deposit")).not.toBeVisible();
  view.unmount();
  mount(
    <FoldAllProvider>
      <FoldAllButton />
      {inBlock({ allowed: false, start: "open" }, <Section title="Event details" collapsible><p>Venue</p></Section>)}
    </FoldAllProvider>,
  );
  expect(screen.queryByRole("button", { name: /collapse|expand/i })).not.toBeInTheDocument();
});

it("applies to the block's outermost card only; nested cards keep the code's setting", () => {
  mount(inBlock({ allowed: true, start: "collapsed", stamp: "s1" },
    <Section title="Payments"><Section title="Schedule"><p>Due dates</p></Section></Section>));
  expect(screen.getByRole("button", { name: "Unfold Payments" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Schedule/ })).not.toBeInTheDocument();
});

it("reads stored choices with and without a stamp", () => {
  window.localStorage.setItem("k1", "open");
  window.localStorage.setItem("k2", "closed:s1");
  expect(readFolded("k1")).toBe(false);
  expect(readFolded("k1", "s1")).toBeNull();
  expect(readFolded("k2", "s1")).toBe(true);
  expect(readFolded("k2", "s2")).toBeNull();
  expect(readFolded("k2")).toBe(true);
});
