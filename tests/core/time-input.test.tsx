import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { TimeInput } from "../../src/components/shared/time-input";
import { TestAuth } from "../auth-provider";

// FLOW-434: a time is a typed text box that saves the stored HH:mm time.
function Controlled({ initial, onChange }: { initial: string; onChange: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  return <TestAuth><TimeInput aria-label="Start time" value={value}
    onChange={(event) => { setValue(event.target.value); onChange(event.target.value); }} /></TestAuth>;
}

it("shows 14:30 as 2:30 PM in a text box", () => {
  render(<TestAuth><TimeInput aria-label="Start time" value="14:30" /></TestAuth>);
  expect(screen.getByRole("textbox", { name: "Start time" })).toHaveValue("2:30 PM");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it("saves a typed 7pm as 19:00 and shows it back as 7:00 PM", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Controlled initial="14:30" onChange={onChange} />);
  const box = screen.getByRole("textbox", { name: "Start time" });
  await user.clear(box);
  await user.type(box, "7pm");
  await user.tab();
  expect(onChange.mock.calls.at(-1)?.[0]).toBe("19:00");
  expect(box).toHaveValue("7:00 PM");
});

it("refuses text it can't read and keeps the last good time", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Controlled initial="18:00" onChange={onChange} />);
  const box = screen.getByRole("textbox", { name: "Start time" });
  await user.clear(box);
  await user.type(box, "soonish");
  await user.tab();
  expect(screen.getByRole("alert")).toHaveTextContent("Use a time like 7:30 PM");
  expect(box).toHaveAttribute("aria-invalid", "true");
  expect(box).toHaveValue("soonish");
  // Clearing emitted "", but no unreadable value is ever saved.
  expect(onChange.mock.calls.map(([value]) => value)).not.toContain("soonish");
  await user.clear(box);
  await user.type(box, "6:30 PM");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(onChange.mock.calls.at(-1)?.[0]).toBe("18:30");
});

it("clears the time when the box is emptied", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Controlled initial="18:00" onChange={onChange} />);
  await user.clear(screen.getByRole("textbox", { name: "Start time" }));
  expect(onChange.mock.calls.at(-1)?.[0]).toBe("");
});
