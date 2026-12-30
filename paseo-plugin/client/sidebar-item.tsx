import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { TRACE_SCREEN_ID } from "../shared/trace";

export function TraceSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Activity"
      active={currentScreen?.screenId === TRACE_SCREEN_ID}
      onPress={() => openScreen({ screenId: TRACE_SCREEN_ID })}
    />
  );
}
