import { createElement, type ReactElement } from "react";
import { Platform } from "react-native";

export interface TraceWebFrameProps {
  src: string;
  title: string;
}

export function TraceWebFrame({ src, title }: TraceWebFrameProps): ReactElement | null {
  if (Platform.OS !== "web") return null;
  return createElement("iframe", {
    src,
    title,
    style: {
      width: "100%",
      height: "100%",
      border: "none",
      display: "block",
    },
  });
}
