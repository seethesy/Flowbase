// @vitest-environment node
import { expect, it } from "vitest";
import { docButtonState } from "../../src/features/events/event-docs";

// FLOW-447: each Event details document button is enabled when there is a
// document, disabled (grey) when there isn't, and hidden when the viewer may
// not see that type.
it("enables, greys out or hides each document button", () => {
  expect(docButtonState({ allowed: true, url: "/proposals/p1", external: false })).toBe("enabled");
  expect(docButtonState({ allowed: true, url: "/documents/d1", external: false })).toBe("enabled");
  expect(docButtonState({ allowed: true, url: null, external: false })).toBe("disabled");
  expect(docButtonState({ allowed: false, url: null, external: false })).toBe("hidden");
  expect(docButtonState(undefined)).toBe("hidden");
});
