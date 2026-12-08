import { z } from "zod";
import { roleKeySchema } from "./access";
import { pipelineStatusSchema } from "./pipeline";
import { taskSummarySchema } from "./tasks";

export const homeDashboardSchema = z.object({
  myLeads: z.object({ id: z.uuid(), client: z.string(), event: z.string(), eventId: z.uuid().nullable(), date: z.string().nullable(), status: pipelineStatusSchema }).array().nullable(),
  upcomingEvents: z.object({ id: z.uuid(), date: z.iso.datetime(), event: z.string(), venue: z.string().nullable(), guests: z.number().nullable() }).array(),
  workingStaff: z.object({ id: z.uuid(), name: z.string(), position: z.string(), since: z.iso.datetime() }).array(),
  myTasks: taskSummarySchema.array(),
  allTasks: z.object({ task: taskSummarySchema, assigneeRoles: roleKeySchema.array() }).array().nullable(),
  roles: roleKeySchema.array(),
  hideCompletedTasksAfterDays: z.number().int(),
  // FLOW-724: how many approval requests wait for this person's decision; null
  // for people who can't see approvals.
  approvalsWaiting: z.number().int().nullable().default(null),
});
export type HomeDashboard = z.infer<typeof homeDashboardSchema>;
