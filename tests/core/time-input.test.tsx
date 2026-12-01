import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TimeInput } from "../../src/components/shared/time-input";
import { TestAuth } from "../auth-provider";

it("shows 14:30 as 2:30 PM and emits HH:mm after editing", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<TestAuth><TimeInput aria-label="Start time" value="14:30" onChange={onChange} /></TestAuth>);
  expect(screen.getByRole("combobox", { name: "Start time hour" })).toHaveAttribute("data-value", "2");
  expect(screen.getByRole("combobox", { name: "Start time minute" })).toHaveAttribute("data-value", "30");
  expect(screen.getByRole("combobox", { name: "Start time AM or PM" })).toHaveAttribute("data-value", "PM");
  await user.click(screen.getByRole("combobox", { name: "Start time hour" }));
  await user.click(screen.getByRole("option", { name: "3" }));
  expect(onChange.mock.calls.at(-1)?.[0].target.value).toBe("15:30");
});
