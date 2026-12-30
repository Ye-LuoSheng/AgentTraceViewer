import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  ensureBackendStarted,
  installAndStartBackend,
  listTraceSessions,
  restartBackend,
  stopBackend,
} from "./server/backend";
import {
  traceInstallRpc,
  traceRestartRpc,
  traceSessionsRpc,
  traceStatusRpc,
} from "./shared/trace";

export default function contribute(server: PluginServerContext) {
  server.handle(traceStatusRpc, () => ensureBackendStarted());
  server.handle(traceInstallRpc, () => installAndStartBackend());
  server.handle(traceRestartRpc, () => restartBackend());
  server.handle(traceSessionsRpc, ({ limit }) => listTraceSessions(limit));

  return () => {
    stopBackend();
  };
}
