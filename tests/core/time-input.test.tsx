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
  expect(screen.getByRole("combobox", { name: "Start time" })).toHaveValue("2:30 PM");
  expect(document.querySelector("select")).toBeNull();
});

it("saves a typed 7pm as 19:00 and shows it back as 7:00 PM", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Controlled initial="14:30" onChange={onChange} />);
  const box = screen.getByRole("combobox", { name: "Start time" });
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
  const box = screen.getByRole("combobox", { name: "Start time" });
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
  await user.clear(screen.getByRole("combobox", { name: "Start time" }));
  expect(onChange.mock.calls.at(-1)?.[0]).toBe("");
});

// FLOW-434: Save is blocked while a time box can't read its text.
it("blocks a form's submit while a time is unreadable, and focuses that box", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(<TestAuth><form noValidate onSubmit={onSubmit}>
    <TimeInput aria-label="Start time" value="18:00" onChange={() => undefined} />
    <button type="submit">Save</button>
  </form></TestAuth>);
  const box = screen.getByRole("combobox", { name: "Start time" });
  await user.clear(box);
  await user.type(box, "after dinner");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(box).toHaveFocus();
  await user.clear(box);
  await user.type(box, "7");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

// FLOW-453: the box suggests times 15 minutes apart by default; a typed time
// between them still saves as typed.
it("suggests times every 15 minutes and still takes 7:10 PM", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Controlled initial="18:00" onChange={onChange} />);
  const box = screen.getByRole("combobox", { name: "Start time" });
  const list = document.getElementById(box.getAttribute("list")!)!;
  const options = [...list.querySelectorAll("option")].map((option) => option.value);
  expect(options).toHaveLength(96);
  expect(options).toContain("7:15 PM");
  await user.clear(box);
  await user.type(box, "7:10 PM");
  expect(onChange.mock.calls.at(-1)?.[0]).toBe("19:10");
});
