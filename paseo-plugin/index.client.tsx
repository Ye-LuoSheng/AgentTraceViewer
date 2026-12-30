import type { PluginClientContext } from "@getpaseo/plugin/client";
import { TraceSidebarItem } from "./client/sidebar-item";
import { TraceScreen } from "./client/trace-screen";
import { TRACE_SCREEN_ID, TRACE_TITLE } from "./shared/trace";

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: TRACE_SCREEN_ID, title: TRACE_TITLE, Component: TraceScreen });
  client.addSidebarHeaderItem({
    id: TRACE_SCREEN_ID,
    title: TRACE_TITLE,
    Component: TraceSidebarItem,
  });
  client.addCommandCenterItem({
    id: "open-agent-trace-viewer",
    title: "Open Agent Trace Viewer",
    icon: "Activity",
    keywords: ["trace", "graph", "timeline", "stats", "sessions"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: TRACE_SCREEN_ID });
    },
  });

  return () => {};
}
