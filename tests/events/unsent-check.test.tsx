import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { proposalsApi } from "../../src/services/proposals";
import { useUnsentCheck } from "../../src/features/events/unsent-check";

// FLOW-395 (Ash, 2026-12-01): moving a record to P Sent or Closed by hand asks
// first when its primary proposal (the most recently created) isn't sent, or
// no contract is signed: Yes, send / Already Sent / Dismiss.

const EVENT = "11111111-1111-4111-8111-111111111111";
const OLDER = "22222222-2222-4222-8222-222222222222";
const NEWER = "33333333-3333-4333-8333-333333333333";

function Mover({ to, onMove }: { to: string; onMove: () => void }) {
  const unsent = useUnsentCheck();
  const location = useLocation();
  return (
    <>
      <button type="button" onClick={() => void unsent.check(EVENT, to, onMove)}>Move</button>
      <p data-testid="where">{location.pathname + location.search}</p>
      {unsent.alert}
    </>
  );
}
const renderMover = (to: string, onMove: () => void) =>
  render(
    <MemoryRouter initialEntries={["/events"]}>
      <Routes><Route path="*" element={<Mover to={to} onMove={onMove} />} /></Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(proposalsApi, "list").mockResolvedValue([
    { id: OLDER, createdAt: "2026-11-01T10:00:00.000Z" },
    { id: NEWER, createdAt: "2026-11-20T10:00:00.000Z" },
  ] as never);
});

it("asks before P Sent when the primary proposal isn't sent; Already Sent moves, Dismiss doesn't", async () => {
  const get = vi.spyOn(proposalsApi, "get").mockImplementation(async (id) => ({ id, sentAt: id === OLDER ? "2026-11-02T10:00:00.000Z" : null }) as never);
  const onMove = vi.fn();
  renderMover("p_sent", onMove);
  await userEvent.click(screen.getByRole("button", { name: "Move" }));
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("The proposal for this event has not been sent. Proceed?");
  // The newer proposal is the primary one, though the older one was sent.
  expect(get).toHaveBeenCalledWith(NEWER);
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(onMove).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Move" }));
  await userEvent.click(await screen.findByRole("button", { name: "Already Sent" }));
  expect(onMove).toHaveBeenCalledTimes(1);
});

it("Yes, send opens the primary proposal instead of moving", async () => {
  vi.spyOn(proposalsApi, "get").mockResolvedValue({ sentAt: null } as never);
  const onMove = vi.fn();
  renderMover("p_sent", onMove);
  await userEvent.click(screen.getByRole("button", { name: "Move" }));
  await userEvent.click(await screen.findByRole("button", { name: "Yes, send" }));
  expect(screen.getByTestId("where")).toHaveTextContent(`/events/${EVENT}?proposal=${NEWER}`);
  expect(onMove).not.toHaveBeenCalled();
});

it("asks before Closed when no contract is signed, and moves at once when one is", async () => {
  const contracts = vi.spyOn(proposalsApi, "contracts").mockResolvedValue([]);
  const onMove = vi.fn();
  renderMover("closed", onMove);
  await userEvent.click(screen.getByRole("button", { name: "Move" }));
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("The payment for this event has not been sent. Proceed?");
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  contracts.mockResolvedValue([{ id: "c" }] as never);
  await userEvent.click(screen.getByRole("button", { name: "Move" }));
  await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("doesn't ask for other statuses", async () => {
  const onMove = vi.fn();
  renderMover("negotiation", onMove);
  await userEvent.click(screen.getByRole("button", { name: "Move" }));
  await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1));
  expect(proposalsApi.list).not.toHaveBeenCalled();
});
