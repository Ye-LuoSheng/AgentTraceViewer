import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import type {
  DiscoverResponse,
  GetGraphRequest,
  GetGraphResponse,
  ListSessionsResponse,
  Session,
  Source,
  StatusResponse,
} from './types';

export interface InitToolPayload {
  sessions?: Session[];
  selectedSessionId?: string;
  source?: string;
  query?: string;
  revision?: number;
  syncing?: boolean;
  totalCount?: number;
  runningCount?: number;
  runningSubagentCount?: number;
  firstRunningSessionId?: string;
  hostSource?: Source;
  syncAllAgents?: boolean;
}

export interface TransportCallbacks {
  onToolInput?: (args: Record<string, unknown>) => void;
  onToolResult?: (payload: InitToolPayload) => void;
  onThemeChange?: (theme: 'light' | 'dark') => void;
  onLocaleChange?: (locale: string) => void;
}

export interface HostSetupState {
  ready: boolean;
  installed: boolean;
  url: string | null;
  version: string;
  assetName: string | null;
  error: string | null;
}

export type EnsoSetupState = HostSetupState;

interface EnsoHostAPI {
  theme?: 'light' | 'dark';
  onTheme?: (listener: (theme: 'light' | 'dark') => void) => () => void;
  call: (method: string, args?: Record<string, unknown>) => Promise<unknown>;
}

interface OrcaHostAPI {
  locale?: string;
  on?: (
    event: string,
    listener: (payload: { colorScheme?: string }) => void,
  ) => { dispose?: () => void } | (() => void);
  shell?: { openExternal?: (url: string) => Promise<unknown> };
  plugin?: {
    request: (
      method: string,
      params?: Record<string, unknown>,
      opts?: { timeoutMs?: number },
    ) => Promise<unknown>;
  };
}

export interface TraceTransport {
  mode: 'mcp-app' | 'http' | 'enso' | 'orca';
  listSessions(params: {
    source?: string;
    query?: string;
    limit?: number;
  }): Promise<ListSessionsResponse>;
  getGraph(params: GetGraphRequest): Promise<GetGraphResponse>;
  refreshSync(): Promise<StatusResponse>;
  discoverConversations(): Promise<DiscoverResponse>;
  applySelectiveSync(
    selectedIds: string[],
    unselectedIds: string[],
    manualOnly: boolean,
  ): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  setSyncAllAgents(enabled: boolean): Promise<StatusResponse>;
  getHostSetupState?: () => Promise<HostSetupState>;
  installHostBinary?: () => Promise<HostSetupState>;
  openExternal?: () => Promise<void>;
  openFileInHost?: (absPath: string) => Promise<boolean>;
  subscribeRevision?: (cb: (revision: number, syncing: boolean) => void) => () => void;
}

function toFileURI(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/');
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return `file:///${encodeURI(normalized)}`;
  }
  if (normalized.startsWith('/')) {
    return `file://${encodeURI(normalized)}`;
  }
  return `file:///${encodeURI(normalized)}`;
}

function extractStructured<T>(result: unknown): T {
  const obj = result as {
    isError?: boolean;
    structuredContent?: T;
    content?: Array<{ type?: string; text?: string }>;
  };
  if (obj?.isError) {
    const msg = obj.content?.find((c) => c.type === 'text')?.text ?? 'Tool call failed';
    throw new Error(msg);
  }
  if (obj?.structuredContent !== undefined) {
    return obj.structuredContent;
  }
  throw new Error('Missing structuredContent in MCP tool result');
}

function createMcpTransport(app: App): TraceTransport {
  const callApp = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const res = await app.callServerTool({ name, arguments: args });
    return extractStructured<T>(res);
  };

  return {
    mode: 'mcp-app',
    listSessions: (params) => callApp<ListSessionsResponse>('app_list_sessions', params),
    getGraph: (params) =>
      callApp<GetGraphResponse>('app_get_graph', params as unknown as Record<string, unknown>),
    refreshSync: () => callApp<StatusResponse>('app_refresh_sync'),
    discoverConversations: () => callApp<DiscoverResponse>('app_discover_conversations'),
    async applySelectiveSync(selectedIds, unselectedIds, manualOnly) {
      await callApp('app_apply_selective_sync', { selectedIds, unselectedIds, manualOnly });
    },
    async deleteSession(sessionId) {
      await callApp('app_delete_session', { sessionId });
    },
    setSyncAllAgents: (enabled) =>
      callApp<StatusResponse>('app_set_sync_all', { syncAllAgents: enabled }),
    async openFileInHost(absPath: string): Promise<boolean> {
      try {
        const schema = z.object({ isError: z.boolean().optional() }).passthrough();
        const req = {
          method: 'com.google.antigravity/toggle-aux-pane',
          params: { tabType: 'fileView', uri: toFileURI(absPath) },
        };
        const res = await app.request(req as Parameters<App['request']>[0], schema);
        return !res?.isError;
      } catch {
        return false;
      }
    },
    subscribeRevision(cb) {
      let stopped = false;
      let timerId: number | null = null;
      const schedule = (delayMs: number) => {
        if (stopped) return;
        timerId = window.setTimeout(tick, delayMs);
      };
      const tick = async () => {
        if (stopped) return;
        if (document.visibilityState !== 'visible') {
          schedule(2500);
          return;
        }
        let nextDelay = 2500;
        try {
          const res = await callApp<StatusResponse>('app_status');
          if (!stopped && res) {
            if ((res.runningCount ?? 0) > 0) nextDelay = 1000;
            cb(res.revision, res.syncing);
          }
        } catch {
          // Ignore transient poll errors
        } finally {
          schedule(nextDelay);
        }
      };
      schedule(1200);
      return () => {
        stopped = true;
        if (timerId !== null) window.clearTimeout(timerId);
      };
    },
  };
}

function createHttpTransport(): TraceTransport {
  const fetchJSON = async <T>(url: string, init?: RequestInit): Promise<T> => {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (data as { error?: string })?.error ?? `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data as T;
  };

  return {
    mode: 'http',
    listSessions(params) {
      const qs = new URLSearchParams();
      if (params.source) qs.set('source', params.source);
      if (params.query) qs.set('query', params.query);
      if (params.limit) qs.set('limit', String(params.limit));
      return fetchJSON<ListSessionsResponse>(`/api/sessions?${qs.toString()}`);
    },
    getGraph(params) {
      return fetchJSON<GetGraphResponse>('/api/graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
    },
    refreshSync() {
      return fetchJSON<StatusResponse>('/api/sync/refresh', { method: 'POST' });
    },
    discoverConversations() {
      return fetchJSON<DiscoverResponse>('/api/sync/candidates');
    },
    async applySelectiveSync(selectedIds, unselectedIds, manualOnly) {
      await fetchJSON('/api/sync/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedIds, unselectedIds, manualOnly }),
      });
    },
    async deleteSession(sessionId) {
      await fetchJSON('/api/sessions/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
    },
    setSyncAllAgents(enabled) {
      return fetchJSON<StatusResponse>('/api/settings/sync-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ syncAllAgents: enabled }),
      });
    },
    subscribeRevision(cb) {
      const es = new EventSource('/api/events');
      es.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as { revision?: number; syncing?: boolean };
          if (typeof parsed.revision === 'number') {
            cb(parsed.revision, Boolean(parsed.syncing));
          }
        } catch {
          // Ignore malformed keepalive
        }
      };
      return () => es.close();
    },
  };
}

function createEnsoTransport(
  enso: EnsoHostAPI,
  callbacks: TransportCallbacks,
): TraceTransport {
  if (enso.theme === 'light' || enso.theme === 'dark') {
    callbacks.onThemeChange?.(enso.theme);
  }
  if (typeof enso.onTheme === 'function') {
    enso.onTheme((theme) => {
      if (theme === 'light' || theme === 'dark') {
        callbacks.onThemeChange?.(theme);
      }
    });
  }

  const callApi = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    const res = await enso.call('api', { path, method, body });
    return res as T;
  };

  return {
    mode: 'enso',
    getHostSetupState: () => enso.call('status') as Promise<EnsoSetupState>,
    installHostBinary: () => enso.call('install') as Promise<EnsoSetupState>,
    openExternal: async () => {
      await enso.call('openExternal');
    },
    listSessions(params) {
      const qs = new URLSearchParams();
      if (params.source) qs.set('source', params.source);
      if (params.query) qs.set('query', params.query);
      if (params.limit) qs.set('limit', String(params.limit));
      return callApi<ListSessionsResponse>(`/api/sessions?${qs.toString()}`, 'GET');
    },
    getGraph(params) {
      return callApi<GetGraphResponse>('/api/graph', 'POST', params);
    },
    refreshSync() {
      return callApi<StatusResponse>('/api/sync/refresh', 'POST');
    },
    discoverConversations() {
      return callApi<DiscoverResponse>('/api/sync/candidates', 'GET');
    },
    async applySelectiveSync(selectedIds, unselectedIds, manualOnly) {
      await callApi('/api/sync/apply', 'POST', { selectedIds, unselectedIds, manualOnly });
    },
    async deleteSession(sessionId) {
      await callApi('/api/sessions/delete', 'POST', { sessionId });
    },
    setSyncAllAgents(enabled) {
      return callApi<StatusResponse>('/api/settings/sync-all', 'POST', { syncAllAgents: enabled });
    },
    subscribeRevision(cb) {
      let stopped = false;
      let timerId: number | null = null;
      const schedule = (delayMs: number) => {
        if (stopped) return;
        timerId = window.setTimeout(tick, delayMs);
      };
      const tick = async () => {
        if (stopped) return;
        if (document.visibilityState !== 'visible') {
          schedule(3000);
          return;
        }
        let nextDelay = 2500;
        try {
          const res = await callApi<StatusResponse>('/api/status', 'GET');
          if (!stopped && res && typeof res.revision === 'number') {
            if ((res.runningCount ?? 0) > 0) nextDelay = 1200;
            cb(res.revision, Boolean(res.syncing));
          }
        } catch {
          // Ignore transient poll errors while server restarts
        } finally {
          schedule(nextDelay);
        }
      };
      schedule(1400);
      return () => {
        stopped = true;
        if (timerId !== null) window.clearTimeout(timerId);
      };
    },
  };
}

function createOrcaTransport(
  orca: OrcaHostAPI,
  callbacks: TransportCallbacks,
): TraceTransport {
  if (orca.locale) {
    callbacks.onLocaleChange?.(orca.locale);
  }
  if (typeof orca.on === 'function') {
    orca.on('theme', ({ colorScheme }) => {
      if (colorScheme === 'light' || colorScheme === 'dark') {
        callbacks.onThemeChange?.(colorScheme);
      }
    });
  }

  const req = <T>(method: string, params: Record<string, unknown> = {}, timeoutMs = 30000): Promise<T> =>
    orca.plugin!.request(method, params, { timeoutMs }) as Promise<T>;

  const callApi = <T>(path: string, method = 'GET', body?: unknown): Promise<T> =>
    req<T>('trace.api', { path, method, body }, 30000);

  return {
    mode: 'orca',
    getHostSetupState: () => req<HostSetupState>('trace.status', {}, 15000),
    installHostBinary: () => req<HostSetupState>('trace.install', { confirmed: true }, 120000),
    openExternal: async () => {
      const st = await req<HostSetupState>('trace.status', {}, 10000);
      if (st?.url && orca.shell?.openExternal) {
        await orca.shell.openExternal(st.url);
      }
    },
    listSessions(params) {
      const qs = new URLSearchParams();
      if (params.source) qs.set('source', params.source);
      if (params.query) qs.set('query', params.query);
      if (params.limit) qs.set('limit', String(params.limit));
      return callApi<ListSessionsResponse>(`/api/sessions?${qs.toString()}`, 'GET');
    },
    getGraph(params) {
      return callApi<GetGraphResponse>('/api/graph', 'POST', params);
    },
    refreshSync() {
      return callApi<StatusResponse>('/api/sync/refresh', 'POST');
    },
    discoverConversations() {
      return callApi<DiscoverResponse>('/api/sync/candidates', 'GET');
    },
    async applySelectiveSync(selectedIds, unselectedIds, manualOnly) {
      await callApi('/api/sync/apply', 'POST', { selectedIds, unselectedIds, manualOnly });
    },
    async deleteSession(sessionId) {
      await callApi('/api/sessions/delete', 'POST', { sessionId });
    },
    setSyncAllAgents(enabled) {
      return callApi<StatusResponse>('/api/settings/sync-all', 'POST', { syncAllAgents: enabled });
    },
    subscribeRevision(cb) {
      let stopped = false;
      let timerId: number | null = null;
      const schedule = (delayMs: number) => {
        if (stopped) return;
        timerId = window.setTimeout(tick, delayMs);
      };
      const tick = async () => {
        if (stopped) return;
        if (document.visibilityState !== 'visible') {
          schedule(3000);
          return;
        }
        let nextDelay = 2500;
        try {
          const res = await callApi<StatusResponse>('/api/status', 'GET');
          if (!stopped && res && typeof res.revision === 'number') {
            if ((res.runningCount ?? 0) > 0) nextDelay = 1200;
            cb(res.revision, Boolean(res.syncing));
          }
        } catch {
          // Ignore transient poll errors while server restarts
        } finally {
          schedule(nextDelay);
        }
      };
      schedule(1400);
      return () => {
        stopped = true;
        if (timerId !== null) window.clearTimeout(timerId);
      };
    },
  };
}

export async function initTransport(callbacks: TransportCallbacks): Promise<TraceTransport> {
  const maybeEnso = (window as unknown as { enso?: EnsoHostAPI }).enso;
  if (maybeEnso && typeof maybeEnso.call === 'function') {
    return createEnsoTransport(maybeEnso, callbacks);
  }

  const maybeOrca = (window as unknown as { orca?: OrcaHostAPI }).orca;
  if (maybeOrca?.plugin && typeof maybeOrca.plugin.request === 'function') {
    return createOrcaTransport(maybeOrca, callbacks);
  }

  const params = new URLSearchParams(window.location.search);
  const embedMode = params.get('embed');
  if (embedMode === 'dsh' || embedMode === 'paseo') {
    return createHttpTransport();
  }

  const isIframe = (() => {
    try {
      return window.parent !== window;
    } catch {
      return true;
    }
  })();

  if (!isIframe) {
    return createHttpTransport();
  }

  const app = new App({ name: 'Agent Trace Viewer', version: '0.1.0' }, {});

  app.ontoolinput = ({ arguments: args }) => {
    if (args && typeof args === 'object') {
      callbacks.onToolInput?.(args as Record<string, unknown>);
    }
  };
  app.ontoolresult = (result) => {
    const sc = (result as { structuredContent?: InitToolPayload })?.structuredContent;
    if (sc) {
      callbacks.onToolResult?.(sc);
    }
  };
  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) {
      applyDocumentTheme(ctx.theme);
      callbacks.onThemeChange?.(ctx.theme === 'light' ? 'light' : 'dark');
    }
    if (ctx.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
    if (ctx.locale) {
      callbacks.onLocaleChange?.(ctx.locale);
    }
  };

  try {
    const timeout = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('mcp connect timeout')), 2000),
    );
    await Promise.race([app.connect(), timeout]);

    const ctx = app.getHostContext();
    if (ctx?.theme) {
      applyDocumentTheme(ctx.theme);
      callbacks.onThemeChange?.(ctx.theme === 'light' ? 'light' : 'dark');
    }
    if (ctx?.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
    if (ctx?.locale) {
      callbacks.onLocaleChange?.(ctx.locale);
    }
    return createMcpTransport(app);
  } catch {
    return createHttpTransport();
  }
}
