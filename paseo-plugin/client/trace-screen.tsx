import { openExternalUrl, type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import {
  type TraceSessionSummary,
  type TraceStatus,
  traceInstallRpc,
  traceRestartRpc,
  traceSessionsRpc,
  traceStatusRpc,
} from "../shared/trace";
import { TraceWebFrame } from "./web";

function isDarkColor(bg: string): boolean {
  const hex = bg.trim().replace("#", "");
  if (hex.length !== 6) return true;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

export function TraceScreen({ theme, layout }: PluginScreenProps) {
  const callStatus = useRpc(traceStatusRpc);
  const callInstall = useRpc(traceInstallRpc);
  const callRestart = useRpc(traceRestartRpc);
  const callSessions = useRpc(traceSessionsRpc);

  const [status, setStatus] = useState<TraceStatus | null>(null);
  const [sessions, setSessions] = useState<TraceSessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const st = await callStatus({});
      setStatus(st);
      if (st.ready && Platform.OS !== "web") {
        const res = await callSessions({ limit: 50 });
        setSessions(res.sessions);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [callStatus, callSessions]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleInstall = useCallback(async () => {
    setInstalling(true);
    setDeclined(false);
    setError(null);
    try {
      const st = await callInstall({ confirmed: true });
      setStatus(st);
      if (st.error) setError(st.error);
      if (st.ready && Platform.OS !== "web") {
        const res = await callSessions({ limit: 50 });
        setSessions(res.sessions);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  }, [callInstall, callSessions]);

  const handleRestart = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const st = await callRestart({});
      setStatus(st);
      if (st.error) setError(st.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [callRestart]);

  const dark = isDarkColor(theme.colors.surface0);
  const pad = layout.compact ? 14 : 20;

  if (loading && !status) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          backgroundColor: theme.colors.surface0,
        }}
      >
        <ActivityIndicator color={theme.colors.foreground} />
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
          Checking Agent Trace Viewer backend...
        </Text>
      </View>
    );
  }

  if (!status?.ready) {
    const needsDownload = Boolean(status && !status.installed);
    return (
      <View
        style={{
          flex: 1,
          padding: pad,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.surface0,
        }}
      >
        <View
          style={{
            width: "100%",
            maxWidth: 500,
            padding: 20,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
            gap: 12,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }}>
            {needsDownload ? "Download local backend binary?" : "Agent Trace Viewer backend stopped"}
          </Text>
          {needsDownload ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 20 }}>
              This plugin uses the local agent-trace-viewer Go binary (v{status?.version}) to read
              session logs and serve the trace UI on 127.0.0.1. Nothing is downloaded automatically.
              {status?.assetName ? `\nAsset: ${status.assetName}` : ""}
              {status?.downloadUrl ? `\nSource: ${status.downloadUrl}` : ""}
              {status?.installPath ? `\nTarget: ${status.installPath}` : ""}
              {"\nThe binary is verified against SHA256SUMS.txt before saving."}
            </Text>
          ) : (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 20 }}>
              The local loopback backend could not be reached. Check the error below or retry.
            </Text>
          )}
          {declined ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
              Download cancelled. No files were downloaded. You can also point AGENT_TRACE_VIEWER_BIN
              to a local binary.
            </Text>
          ) : null}
          {error || status?.error ? (
            <Text style={{ color: "#ef4444", fontSize: 12 }}>{error || status?.error}</Text>
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
            {needsDownload ? (
              <>
                <Pressable
                  disabled={installing}
                  onPress={() => void handleInstall()}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 9,
                    borderRadius: 8,
                    backgroundColor: "#2563eb",
                    opacity: installing ? 0.65 : 1,
                  }}
                >
                  <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "500" }}>
                    {installing ? "Downloading & verifying..." : "Download & Start"}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={installing}
                  onPress={() => setDeclined(true)}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                  }}
                >
                  <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>Decline</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                onPress={() => void handleRestart()}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 9,
                  borderRadius: 8,
                  backgroundColor: "#2563eb",
                }}
              >
                <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "500" }}>Retry</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    );
  }

  if (Platform.OS === "web" && status.url) {
    const iframeUrl = `${status.url}/?embed=paseo&theme=${dark ? "dark" : "light"}`;
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderBottomWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            Agent Trace Viewer · {status.url}
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable
              onPress={() => void handleRestart()}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>Restart</Text>
            </Pressable>
            <Pressable
              onPress={() => void openExternalUrl(status.url!)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>Open in browser</Text>
            </Pressable>
          </View>
        </View>
        <View style={{ flex: 1 }}>
          <TraceWebFrame src={iframeUrl} title="Agent Trace Viewer" />
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: pad, gap: 10 }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }}>
          Recent sessions ({sessions.length})
        </Text>
        <Pressable
          onPress={() => void refresh()}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: theme.colors.border,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>Refresh</Text>
        </Pressable>
      </View>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
        The full interactive graph canvas is available on web and desktop clients.
      </Text>
      {sessions.map((s) => (
        <View
          key={s.id}
          style={{
            padding: 12,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
            gap: 4,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "500" }}>
            {s.title || s.id}
          </Text>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {s.source} · {s.turnCount}T · {s.stepCount}S · {s.status}
          </Text>
          {s.cwd ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{s.cwd}</Text>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}
