import { describe, expect, it } from "vitest";
import { safeSourceUrl, sourceTone } from "../../src/features/leads/lead-source-bubble";

// FLOW-701: the Source bubble links only to a web page, tinted by its site.
describe("lead source bubble", () => {
  it("links only to http and https pages", () => {
    expect(safeSourceUrl("https://www.thumbtack.com/pro-leads/example")).toBe("https://www.thumbtack.com/pro-leads/example");
    expect(safeSourceUrl("http://example.com/lead")).toBe("http://example.com/lead");
    expect(safeSourceUrl("")).toBeNull();
    expect(safeSourceUrl(null)).toBeNull();
    expect(safeSourceUrl("javascript:alert(1)")).toBeNull();
    expect(safeSourceUrl("not a link")).toBeNull();
  });

  it("tints Thumbtack and The Knot, and any other linked source the same", () => {
    expect(sourceTone("Thumbtack")).toBe("thumbtack");
    expect(sourceTone("The Knot")).toBe("knot");
    expect(sourceTone("Bark")).toBe("linked");
  });
});
