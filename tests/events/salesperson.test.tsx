import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SalespersonName } from "../../src/features/events/event-salesperson";

it("shows initials and the person's name", () => {
  render(<SalespersonName id="38000000-0000-4000-8000-000000000001" name="Jordan Ellis" />);
  expect(screen.getByText("Jordan Ellis")).toBeInTheDocument();
  expect(screen.getByText("JE")).toBeInTheDocument();
});
it("never exposes an unmatched user id", async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json([]));
  const { container } = render(<SalespersonName id="38000000-0000-4000-8000-000000000099" />);
  expect(await screen.findByText("Unknown user")).toBeInTheDocument();
  expect(container).not.toHaveTextContent("38000000");
});
