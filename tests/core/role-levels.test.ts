import { afterEach, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { roles, type Actor, type EmploymentType, type Role } from "../../shared/access";
import { actions, can, eventScope, taskScope, clientScope, leadScope } from "../../shared/policy";
import { canBeSalesperson, defaultMatrix, salespersonRoleKeys, setPolicyMatrix, type AreaKey, type Level, type Matrix } from "../../shared/role-permissions";
import { canSeeField, canSeePayments, serializeFields } from "../../shared/visibility";

// FLOW-688: Part Time Staff is an ordinary role, and the Salesperson picker
// follows the Roles & permissions levels. FLOW-689: Marketing's Events level
// starts at Read.

const actor = (role: Role, employmentType?: EmploymentType): Actor => ({
  userId: "68800000-0000-4000-8000-000000000010",
  role,
  ...(employmentType && { employmentType }),
});
const edited = (role: string, area: AreaKey, level: Level, matrix: Matrix = defaultMatrix): Matrix => ({
  ...matrix,
  [role]: { ...matrix[role], [area]: level },
});
afterEach(() => setPolicyMatrix(null));

describe("FLOW-688", () => {
  it("leaves no full-time-or-above rule in code", () => {
    const sources = ["shared", "src", "worker"].flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file))
        .map((file) => join(root, file)),
    );
    expect(sources.length).toBeGreaterThan(100);
    for (const file of sources) expect(readFileSync(file, "utf8"), file).not.toMatch(/\bisFtPlus\b|\bsalespersonRoles\b/);
  });

  it("offers the Salesperson picker to roles whose Leads or Events level is Read, Own or Write", () => {
    // Seeded, every role can own events (Part Time Staff: Own, Marketing: Read).
    for (const role of roles) expect(canBeSalesperson(role), role).toBe(true);
    setPolicyMatrix(edited("part_time_staff", "events", "none"));
    expect(canBeSalesperson("part_time_staff")).toBe(false);
    expect(salespersonRoleKeys()).not.toContain("part_time_staff");
    setPolicyMatrix(edited("part_time_staff", "events", "own", edited("part_time_staff", "events", "none")));
    expect(canBeSalesperson("part_time_staff")).toBe(true);
    // Leads alone is enough.
    setPolicyMatrix(edited("kitchen_staff", "leads", "own", edited("kitchen_staff", "events", "none")));
    expect(canBeSalesperson("kitchen_staff")).toBe(true);
    // A role key nobody stored is never offered.
    expect(canBeSalesperson("nobody_knows")).toBe(false);
  });

  it("AC2: Part Time Staff's tasks follow their Tasks level", () => {
    const pat = actor("part_time_staff");
    expect(taskScope(pat)).toBe("own");
    expect(defaultMatrix.part_time_staff.tasks).toBe("own");
    setPolicyMatrix(edited("part_time_staff", "tasks", "write"));
    expect(taskScope(pat)).toBe("all");
    setPolicyMatrix(edited("part_time_staff", "tasks", "read"));
    expect(taskScope(pat)).toBe("all");
    expect(can(pat, "tasks.write")).toBe(false);
    // And a role seeded Write can be limited to its own.
    setPolicyMatrix(edited("staff", "tasks", "own"));
    expect(taskScope(actor("staff"))).toBe("own");
  });

  it("contact details and costs follow their areas", () => {
    const pat = actor("part_time_staff");
    const casey = actor("staff");
    expect(canSeeField(pat, "client_contact")).toBe(false);
    expect(canSeeField(casey, "client_contact")).toBe(true);
    expect(canSeeField(pat, "internal_cost")).toBe(false);
    setPolicyMatrix(edited("part_time_staff", "contacts", "read", edited("staff", "contacts", "none")));
    expect(canSeeField(pat, "client_contact")).toBe(true);
    expect(serializeFields(pat, "staff_member", { mobile: "2025550100", notes: "Great" })).toEqual({ mobile: "2025550100", notes: "Great" });
    expect(canSeeField(casey, "venue_contact")).toBe(false);
    // Their own phone stays theirs.
    expect(canSeeField(casey, "staff_contact", { subjectUserId: casey.userId })).toBe(true);
    setPolicyMatrix(edited("part_time_staff", "costs", "read"));
    expect(canSeeField(pat, "internal_cost")).toBe(true);
    expect(canSeeField(pat, "internal_cost", { view: "internal_recipe" })).toBe(true);
  });

  it("AC4: employment type changes nothing a person can see or do", () => {
    for (const role of roles) {
      const fullTime = actor(role, "full_time");
      const partTime = actor(role, "part_time");
      for (const action of actions) expect(can(partTime, action), `${role} ${action}`).toBe(can(fullTime, action));
      expect([clientScope(partTime), leadScope(partTime), eventScope(partTime), taskScope(partTime)]).toEqual([
        clientScope(fullTime), leadScope(fullTime), eventScope(fullTime), taskScope(fullTime),
      ]);
      expect(canSeeField(partTime, "client_contact")).toBe(canSeeField(fullTime, "client_contact"));
    }
  });
});

describe("FLOW-689", () => {
  it("seeds Marketing's Events level at Read: every event, read-only, no payments", () => {
    const dylan = actor("marketing");
    expect(defaultMatrix.marketing.events).toBe("read");
    expect(defaultMatrix.marketing.beos).toBe("read");
    expect(eventScope(dylan)).toBe("all");
    expect(can(dylan, "events.read")).toBe(true);
    expect(can(dylan, "events.write")).toBe(false);
    expect(canSeePayments(dylan)).toBe(false);
    expect(can(dylan, "leads.read") || can(dylan, "clients.read") || can(dylan, "proposals.read")).toBe(false);
    expect([defaultMatrix.marketing.leads, defaultMatrix.marketing.clients, defaultMatrix.marketing.proposals]).toEqual(["none", "none", "none"]);
  });

  it("gives any role at Events = Read every event", () => {
    const kit = actor("kitchen_staff");
    expect(eventScope(kit)).toBe("staffed");
    setPolicyMatrix(edited("kitchen_staff", "events", "read"));
    expect(eventScope(kit)).toBe("all");
    expect(can(kit, "events.write")).toBe(false);
  });
});
