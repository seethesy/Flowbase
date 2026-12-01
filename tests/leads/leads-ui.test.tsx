import { TestAuth } from "../auth-provider";
import { choose } from "../dropdown-helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { ConvertLeadForm, LeadInbox } from "../../src/features/leads/leads";
import { CommunicationLog } from "../../src/features/common/communications";
import { NewLeadForm } from "../../src/features/leads/lead-entry";
import type { Client } from "../../shared/core-records";
import type { Lead } from "../../shared/leads";

const requestId = "81449b27-3ebd-41b3-bdad-58f725d7f319";
const now = "2026-10-22T09:00:00.000Z";
const lead = (overrides: Partial<Lead> = {}): Lead => ({
  id: "d0000000-0000-4000-8000-000000000001",
  receivedAt: now,
  channel: "webhook",
  source: "Bark",
  sourceLeadId: "bark-1",
  sourceLeadUrl: "",
  purchased: false,
  name: "Maya Ortiz",
  email: "maya@example.com",
  phone: "202-555-0142",
  eventDate: "2026-12-05",
  guestCount: 60,
  location: "Brooklyn, NY",
  eventType: "Wedding",
  budgetCents: null,
  message: "",
  status: "p_creation",
  lostReason: "",
  firstRespondedAt: null,
  firstResponseSeconds: null,
  assignedSalespersonId: null,
  convertedClientId: null,
  convertedEventId: null,
  mergedIntoLeadId: null,
  needsReview: false,
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});
const juniper: Client = {
  id: "c0000000-0000-4000-8000-000000000001",
  name: "Juniper & Co.",
  kind: "organization",
  assignedSalespersonId: null,
  notes: "",
  tags: [],
  contacts: [],
  possibleDuplicateOf: null,
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
};
type Handler = (
  init?: RequestInit,
  url?: URL,
) => Response | Promise<Response>;
// Routes by "METHOD /path?query", or by "METHOD /path" for any query (the
// handler gets the URL).
const mockApi = (routes: Record<string, Handler>) =>
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const method = init?.method ?? "GET";
    const url = new URL(String(input), "http://localhost");
    const key = `${method} ${String(input)}`;
    const handler = routes[key] ?? routes[`${method} ${url.pathname}`];
    if (!handler) throw new Error(`Unexpected request ${key}`);
    return handler(init, url);
  });
const mount = (node: ReactNode) =>
  render(
    <TestAuth>
      <MemoryRouter>{node}</MemoryRouter>
    </TestAuth>,
  );

it("lists leads, flags the ones that need review and filters by search", async () => {
  mockApi({
    "GET /api/leads/owners": () => Response.json([]),
    "GET /api/leads": (_init, url) => {
      // The search runs on the server (FLOW-179); stand in for it here.
      const search = (url?.searchParams.get("search") ?? "").toLowerCase();
      return Response.json(
        [
          lead({ status: "inquiry" }),
          lead({
            id: "d0000000-0000-4000-8000-000000000002",
            name: "Noah Kim",
            eventDate: null,
            needsReview: true,
            status: "inquiry",
          }),
        ].filter((row) => row.name.toLowerCase().includes(search)),
      );
    },
  });
  const user = userEvent.setup();
  mount(<LeadInbox />);
  expect(await screen.findByText("Noah Kim")).toBeInTheDocument();
  expect(screen.getByText("Maya Ortiz")).toBeInTheDocument();
  expect(screen.getAllByText("Needs review")).toHaveLength(1);
  await user.type(
    screen.getByRole("textbox", { name: "Search leads" }),
    "noah",
  );
  await waitFor(() =>
    expect(screen.queryByText("Maya Ortiz")).not.toBeInTheDocument(),
  );
  // The filtered list reloads behind a skeleton, so wait for it.
  expect(await screen.findByText("Noah Kim")).toBeInTheDocument();
  expect(screen.queryByText("Maya Ortiz")).not.toBeInTheDocument();
});

it("asks for owner and status filters from the API", async () => {
  const requested: string[] = [];
  vi.mocked(fetch).mockImplementation(async (input) => {
    requested.push(String(input));
    return Response.json([]);
  });
  const user = userEvent.setup();
  mount(<LeadInbox />);
  await screen.findByText("0 leads");
  await choose(user, screen.getByLabelText("Owners"), "unassigned");
  await choose(user, screen.getByLabelText("Statuses"), "Pitching");
  // The inbox also loads business settings (lead sources, FLOW-45). With no
  // status picked, Leads › Overview asks for every stage, Lost aside (FLOW-351).
  expect(requested.filter((path) => path.startsWith("/api/leads"))).toEqual([
    "/api/leads/owners",
    "/api/leads?status=inquiry%2Cpitching%2Cp_creation%2Cp_sent%2Cnegotiation%2Cclosing%2Cclosed",
    "/api/leads?status=inquiry%2Cpitching%2Cp_creation%2Cp_sent%2Cnegotiation%2Cclosing%2Cclosed&assigned=unassigned",
    "/api/leads?status=pitching&assigned=unassigned",
  ]);
});

it("warns about a matching client on convert and offers to link instead", async () => {
  const posts: unknown[] = [];
  const converted = lead({
    status: "closing",
    convertedClientId: juniper.id,
    convertedEventId: "e0000000-0000-4000-8000-000000000001",
  });
  mockApi({
    "GET /api/clients": () => Response.json([juniper]),
    "POST /api/leads/d0000000-0000-4000-8000-000000000001/convert": (init) => {
      const body = JSON.parse(String(init?.body));
      posts.push(body);
      return body.client.mode === "link"
        ? Response.json({
            lead: converted,
            client: { id: juniper.id, name: juniper.name },
            event: {
              id: "e0000000-0000-4000-8000-000000000001",
              title: "Juniper & Co. — Wedding",
            },
            proposal: {
              id: "f0000000-0000-4000-8000-000000000001",
              title: "Juniper & Co. — Wedding",
            },
          })
        : Response.json(
            {
              error: {
                code: "POSSIBLE_DUPLICATE",
                message: "A client with this email or phone already exists.",
                requestId,
              },
              duplicates: [{ id: juniper.id, name: juniper.name }],
            },
            { status: 409 },
          );
    },
  });
  const onConverted = vi.fn();
  const user = userEvent.setup();
  mount(
    <ConvertLeadForm
      lead={lead()}
      onClose={() => {}}
      onConverted={onConverted}
    />,
  );
  const dialog = screen.getByRole("dialog");
  // A Person client (the default) is named for its point of contact (FLOW-352).
  expect(within(dialog).getByLabelText("Point of contact name *")).toHaveValue(
    "Maya Ortiz",
  );
  expect(within(dialog).getByLabelText("Event date *")).toHaveValue(
    "2026-12-05",
  );
  await choose(user, within(dialog).getByRole("combobox", { name: "Start time * hour" }), "6");
  await choose(user, within(dialog).getByRole("combobox", { name: "Start time * AM or PM" }), "PM");
  await user.click(
    within(dialog).getByRole("button", { name: "Confirm Closing" }),
  );
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "A client with this email or phone already exists",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Link to Juniper & Co." }),
  );
  const picker = await within(dialog).findByLabelText("Existing client");
  await vi.waitFor(() => expect(picker).toHaveAttribute("data-value", juniper.id));
  await user.click(
    within(dialog).getByRole("button", { name: "Confirm Closing" }),
  );
  await vi.waitFor(() => expect(onConverted).toHaveBeenCalled());
  expect(posts).toEqual([
    {
      client: {
        mode: "create",
        name: "Maya Ortiz",
        kind: "person",
        allowDuplicate: false,
      },
      event: { title: "", date: "2026-12-05", startTime: "18:00" },
    },
    {
      client: { mode: "link", clientId: juniper.id },
      event: { title: "", date: "2026-12-05", startTime: "18:00" },
    },
  ]);
});

it("logs a conversation with a follow-up date on a lead (FLOW-120)", async () => {
  const posts: unknown[] = [];
  const entry = {
    id: "e0000000-0000-4000-8000-000000000001",
    leadId: "d0000000-0000-4000-8000-000000000001",
    clientId: null,
    eventId: null,
    kind: "call",
    occurredAt: now,
    summary: "Wants a tasting.",
    loggedById: null,
    loggedByName: "Admin",
    followUpDate: "2030-06-14",
    followUpTaskId: "e0000000-0000-4000-8000-000000000002",
    followUpOpen: true,
    createdAt: now,
  };
  let logged = false;
  mockApi({
    "GET /api/communications": () => Response.json(logged ? [entry] : []),
    "POST /api/communications": (init) => {
      posts.push(JSON.parse(String(init?.body)));
      logged = true;
      return Response.json(entry, { status: 201 });
    },
  });
  const user = userEvent.setup();
  mount(<CommunicationLog target={{ leadId: entry.leadId }} />);
  expect(await screen.findByText("Nothing logged yet.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Log conversation" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter a summary.");
  await user.type(screen.getByLabelText("Summary *"), "Wants a tasting.");
  fireEvent.change(screen.getByLabelText("Next follow-up"), {
    target: { value: "2030-06-14" },
  });
  await user.click(screen.getByRole("button", { name: "Log conversation" }));
  expect(await screen.findByText("Wants a tasting.")).toBeInTheDocument();
  expect(screen.getByText(/Follow-up Jun 14, 2030/)).toBeInTheDocument();
  expect(screen.getByText(/Admin/)).toBeInTheDocument();
  expect(posts).toEqual([
    {
      leadId: entry.leadId,
      kind: "call",
      summary: "Wants a tasting.",
      followUpDate: "2030-06-14",
    },
  ]);
});

it("saves a manual lead from the quick-entry form (FLOW-101)", async () => {
  const posts: unknown[] = [];
  const created = lead({ name: "Priya Shah", source: "Phone", channel: "manual" });
  mockApi({
    "GET /api/settings": () => Response.json({}),
    "POST /api/leads": (init) => {
      posts.push(JSON.parse(String(init?.body)));
      return Response.json(created, { status: 201 });
    },
  });
  const onCreated = vi.fn();
  const onClose = vi.fn();
  const user = userEvent.setup();
  mount(<NewLeadForm onClose={onClose} onCreated={onCreated} />);
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Save lead" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Enter the lead's name.");
  await user.type(within(dialog).getByLabelText("Name *"), "Priya Shah");
  await user.type(within(dialog).getByLabelText("Phone"), "202-555-0177");
  await user.type(within(dialog).getByLabelText("Guests"), "40");
  await user.type(within(dialog).getByLabelText("Budget ($)"), "$1500.50");
  await user.click(within(dialog).getByRole("button", { name: "Save lead" }));
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
  expect(onClose).toHaveBeenCalled();
  expect(posts).toEqual([
    expect.objectContaining({
      source: "Phone",
      name: "Priya Shah",
      phone: "202-555-0177",
      guestCount: 40,
      budgetCents: 150050,
      eventDate: null,
    }),
  ]);
});
