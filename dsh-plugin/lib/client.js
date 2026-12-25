window.__ModuleLoader__.load({
  id: "dsh-agent-trace-viewer",
  factory: (require) => {
    const bundleModule = { exports: {} };
    Object.defineProperty(bundleModule.exports, Symbol.toStringTag, { value: "Module" });

    const jsxRuntime = require("react/jsx-runtime");
    const React = require("react");

    const NS = "agent-trace-viewer";
    const PANEL_ID = "agent-trace-viewer";

    const zh = {
      nav: "Agent 图谱",
      loading: "正在启动 Agent 图谱服务…",
      retry: "重试启动",
      openExternal: "浏览器打开",
      errorPrefix: "服务启动失败：",
    };

    const en = {
      nav: "Agent Trace",
      loading: "Starting Agent Trace Viewer…",
      retry: "Retry",
      openExternal: "Open in browser",
      errorPrefix: "Failed to start: ",
    };

    const identity = (value) => value;
    const passthroughSchema = { parse: identity };
    const codec = (symbol) => ({
      mode: "strict",
      typeSymbol: symbol,
      create: () => passthroughSchema,
    });

    const CONTRIBUTION = {
      package: "dsh-agent-trace-viewer",
      descriptors: [
        {
          id: "dsh-agent-trace-viewer#agentTraceViewer/status",
          service: "agentTraceViewer",
          namespace: "agentTraceViewer",
          method: "status",
          invocation: { kind: "direct" },
          parameters: [],
          result: codec("dsh-agent-trace-viewer#StatusResult"),
        },
        {
          id: "dsh-agent-trace-viewer#agentTraceViewer/restart",
          service: "agentTraceViewer",
          namespace: "agentTraceViewer",
          method: "restart",
          invocation: { kind: "direct" },
          parameters: [],
          result: codec("dsh-agent-trace-viewer#StatusResult"),
        },
      ],
    };

    function PanelIcon() {
      return jsxRuntime.jsxs("svg", {
        width: 16,
        height: 16,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.9,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
        children: [
          jsxRuntime.jsx("circle", { cx: 5, cy: 12, r: 2.5 }),
          jsxRuntime.jsx("circle", { cx: 19, cy: 6, r: 2.5 }),
          jsxRuntime.jsx("circle", { cx: 19, cy: 18, r: 2.5 }),
          jsxRuntime.jsx("path", { d: "M7.5 11.2C11.8 11.2 12.2 6 16.5 6" }),
          jsxRuntime.jsx("path", { d: "M7.5 12.8C11.8 12.8 12.2 18 16.5 18" }),
        ],
      });
    }

    function detectTheme() {
      if (typeof document === "undefined") return "dark";
      const attr =
        document.documentElement.getAttribute("data-theme") ||
        document.body?.getAttribute("data-theme") ||
        "";
      if (attr.includes("light")) return "light";
      if (attr.includes("dark")) return "dark";
      if (document.documentElement.classList.contains("light")) return "light";
      if (document.documentElement.classList.contains("dark")) return "dark";
      if (window.matchMedia?.("(prefers-color-scheme: light)").matches) return "light";
      return "dark";
    }

    function detectLang(locale) {
      const raw = String(locale || (typeof navigator !== "undefined" ? navigator.language : "zh")).toLowerCase();
      return raw.startsWith("zh") ? "zh" : "en";
    }

    function TraceViewerPage(props) {
      const { getStatus, restartServer, t, getLocale } = props;
      const [state, setState] = React.useState({
        loading: true,
        url: null,
        error: null,
      });

      const load = React.useCallback(
        async (isRestart) => {
          setState({ loading: true, url: null, error: null });
          try {
            const res = isRestart ? await restartServer() : await getStatus();
            if (res && res.ok && res.url) {
              setState({ loading: false, url: res.url, error: null });
            } else {
              setState({
                loading: false,
                url: null,
                error: (res && res.error) || "unknown error",
              });
            }
          } catch (err) {
            setState({
              loading: false,
              url: null,
              error: err && err.message ? err.message : String(err),
            });
          }
        },
        [getStatus, restartServer],
      );

      React.useEffect(() => {
        void load(false);
      }, [load]);

      if (state.loading) {
        return jsxRuntime.jsx("div", {
          style: {
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 13,
            opacity: 0.72,
          },
          children: t("loading"),
        });
      }

      if (state.error || !state.url) {
        return jsxRuntime.jsxs("div", {
          style: {
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            padding: 24,
            textAlign: "center",
            fontSize: 13,
          },
          children: [
            jsxRuntime.jsx("div", {
              style: { color: "#ef4444", maxWidth: 520, wordBreak: "break-word" },
              children: t("errorPrefix") + (state.error || "unknown error"),
            }),
            jsxRuntime.jsx("button", {
              type: "button",
              onClick: () => void load(true),
              style: {
                padding: "6px 14px",
                borderRadius: 7,
                border: "1px solid rgba(148,163,184,0.35)",
                background: "transparent",
                color: "inherit",
                cursor: "pointer",
              },
              children: t("retry"),
            }),
          ],
        });
      }

      const iframeRef = React.useRef(null);

      React.useEffect(() => {
        if (!state.url || typeof document === "undefined") return undefined;
        const postTheme = () => {
          const win = iframeRef.current && iframeRef.current.contentWindow;
          if (!win) return;
          win.postMessage({ type: "atv:host-theme", theme: detectTheme() }, "*");
        };
        const observer = new MutationObserver(postTheme);
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class", "data-theme"],
        });
        const mq = window.matchMedia?.("(prefers-color-scheme: light)");
        if (mq && mq.addEventListener) mq.addEventListener("change", postTheme);
        return () => {
          observer.disconnect();
          if (mq && mq.removeEventListener) mq.removeEventListener("change", postTheme);
        };
      }, [state.url]);

      const theme = detectTheme();
      const lang = detectLang(getLocale());
      const src = `${state.url}/?embed=dsh&theme=${theme}&lang=${lang}`;

      return jsxRuntime.jsx("div", {
        style: {
          width: "100%",
          height: "100%",
          position: "relative",
          overflow: "hidden",
        },
        children: jsxRuntime.jsx("iframe", {
          ref: iframeRef,
          src,
          title: t("nav"),
          style: {
            width: "100%",
            height: "100%",
            border: "none",
            display: "block",
          },
        }),
      });
    }

    const inject = ["slots", "locale", "remote"];

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-agent-trace-viewer: dictionaries");
      const t = ctx.locale.bind(NS);
      const mount = ctx.remote.$mount(CONTRIBUTION);

      const callRemote = async (method) => {
        await mount;
        const remote = ctx.get("remote.agentTraceViewer");
        const result = await remote[method]();
        if (!result.ok) {
          throw new Error(result.error?.message || `agentTraceViewer.${method} failed`);
        }
        return result.value;
      };

      const getLocale = () => {
        try {
          if (typeof ctx.locale.current === "string") return ctx.locale.current;
          const snap = ctx.locale.getSnapshot?.();
          if (snap && typeof snap.locale === "string") return snap.locale;
        } catch {
          // Fallback to browser locale
        }
        return typeof navigator !== "undefined" ? navigator.language : "zh";
      };

      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 2,
            label: () => t("nav"),
            locale: NS,
          },
          PanelIcon,
        ),
      );

      ctx.slots.inject("main", () =>
        ctx.slots.register(
          {
            name: "main",
            key: PANEL_ID,
            locale: NS,
            inject: () => ({
              t,
              getLocale,
              getStatus: () => callRemote("status"),
              restartServer: () => callRemote("restart"),
            }),
          },
          TraceViewerPage,
        ),
      );
    }

    bundleModule.exports.NS = NS;
    bundleModule.exports.apply = apply;
    bundleModule.exports.inject = inject;
    return bundleModule.exports;
  },
});
