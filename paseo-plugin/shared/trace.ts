import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const TRACE_SCREEN_ID = "agent-trace-viewer";
export const TRACE_TITLE = "Agent Trace";

export const TraceStatusSchema = z.object({
  ready: z.boolean(),
  installed: z.boolean(),
  url: z.string().nullable(),
  version: z.string(),
  assetName: z.string().nullable(),
  installPath: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  error: z.string().nullable(),
});

export type TraceStatus = z.output<typeof TraceStatusSchema>;

export const TraceSessionSummarySchema = z.object({
  id: z.string(),
  source: z.string(),
  title: z.string(),
  cwd: z.string(),
  status: z.string(),
  turnCount: z.number(),
  stepCount: z.number(),
  subagentCount: z.number(),
  updatedAtMs: z.number(),
});

export type TraceSessionSummary = z.output<typeof TraceSessionSummarySchema>;

export const traceStatusRpc = defineRpc({
  name: "trace.status",
  permissions: ["workspace.read"],
  input: z.object({}),
  output: TraceStatusSchema,
});

export const traceInstallRpc = defineRpc({
  name: "trace.install",
  permissions: ["daemon.manage"],
  input: z.object({ confirmed: z.literal(true) }),
  output: TraceStatusSchema,
});

export const traceRestartRpc = defineRpc({
  name: "trace.restart",
  permissions: ["daemon.manage"],
  input: z.object({}),
  output: TraceStatusSchema,
});

export const traceSessionsRpc = defineRpc({
  name: "trace.sessions",
  permissions: ["workspace.read"],
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    sessions: z.array(TraceSessionSummarySchema),
    runningCount: z.number(),
  }),
});
