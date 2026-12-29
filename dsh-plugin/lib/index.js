import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, rename, unlink, writeFile } from "node:fs/promises";
import net from "node:net";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";

export const name = "dsh-agent-trace-viewer";
export const inject = ["typert"];

const PKG_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EXE_NAME = process.platform === "win32" ? "agent-trace-viewer.exe" : "agent-trace-viewer";
const PKG_VERSION = (() => {
  try {
    const pkg = JSON.parse(readFileSync(join(PKG_DIR, "package.json"), "utf8"));
    return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version.trim() : "0.2.1";
  } catch {
    return "0.2.1";
  }
})();
const RELEASE_BASE_URL = (
  process.env.AGENT_TRACE_VIEWER_RELEASE_BASE ||
  "https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/download"
).replace(/\/+$/, "");

const identity = (value) => value;
const passthroughSchema = { parse: identity };
const passthroughCodec = (symbol) => ({
  mode: "strict",
  typeSymbol: symbol,
  create: () => passthroughSchema,
});

const MANIFEST = {
  package: "dsh-agent-trace-viewer",
  face: "host",
  schemas: [],
  invocations: [
    {
      id: "dsh-agent-trace-viewer#agentTraceViewer/status",
      service: "agentTraceViewer",
      namespace: "agentTraceViewer",
      method: "status",
      invocation: { kind: "direct" },
      parameters: [],
      result: passthroughCodec("dsh-agent-trace-viewer#StatusResult"),
    },
    {
      id: "dsh-agent-trace-viewer#agentTraceViewer/restart",
      service: "agentTraceViewer",
      namespace: "agentTraceViewer",
      method: "restart",
      invocation: { kind: "direct" },
      parameters: [],
      result: passthroughCodec("dsh-agent-trace-viewer#StatusResult"),
    },
  ],
  model: { services: [], events: [], objects: [] },
};

function resolveDshHome() {
  return process.env.DSH_HOME || join(homedir(), ".dsh");
}

function resolveReleaseAssetName() {
  const key = `${process.platform}/${process.arch}`;
  switch (key) {
    case "win32/x64":
      return "agent-trace-viewer-windows-amd64.exe";
    case "darwin/arm64":
      return "agent-trace-viewer-darwin-arm64";
    case "darwin/x64":
      return "agent-trace-viewer-darwin-amd64";
    case "linux/x64":
      return "agent-trace-viewer-linux-amd64";
    case "linux/arm64":
      return "agent-trace-viewer-linux-arm64";
    default:
      return null;
  }
}

function resolveVersionedCachePath() {
  return join(resolveDshHome(), "cache", "agent-trace-viewer", `v${PKG_VERSION}`, EXE_NAME);
}

function resolveBinaryPath() {
  const candidates = [
    process.env.AGENT_TRACE_VIEWER_BIN,
    resolve(PKG_DIR, "..", "bin", EXE_NAME),
    join(PKG_DIR, "bin", EXE_NAME),
    resolveVersionedCachePath(),
  ].filter(Boolean);

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

function parseSha256Sums(text, assetName) {
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) continue;
    const rawFile = match[2].trim();
    if (rawFile === assetName || basename(rawFile) === assetName) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

async function downloadReleaseBinary(logger) {
  if (process.env.AGENT_TRACE_VIEWER_NO_DOWNLOAD === "1") {
    throw new Error(
      `auto-download disabled (AGENT_TRACE_VIEWER_NO_DOWNLOAD=1). Set AGENT_TRACE_VIEWER_BIN to your local ${EXE_NAME}.`,
    );
  }

  const assetName = resolveReleaseAssetName();
  if (!assetName) {
    throw new Error(
      `unsupported platform ${process.platform}/${process.arch} for prebuilt binary. Build from source and set AGENT_TRACE_VIEWER_BIN.`,
    );
  }

  const tagBase = `${RELEASE_BASE_URL}/v${PKG_VERSION}`;
  const sumsUrl = `${tagBase}/SHA256SUMS.txt`;
  const sumsRes = await fetch(sumsUrl, { signal: AbortSignal.timeout(15000) });
  if (!sumsRes.ok) {
    throw new Error(`failed to fetch checksums (${sumsRes.status}) from ${sumsUrl}`);
  }
  const sumsText = await sumsRes.text();
  const expectedHash = parseSha256Sums(sumsText, assetName);
  if (!expectedHash) {
    throw new Error(`checksum for ${assetName} not found in ${sumsUrl}`);
  }

  const destPath = resolveVersionedCachePath();
  logger?.info?.(
    `[dsh-agent-trace-viewer] downloading ${assetName} (v${PKG_VERSION}) to ${destPath}`,
  );

  const assetUrl = `${tagBase}/${assetName}`;
  const binRes = await fetch(assetUrl, { signal: AbortSignal.timeout(120000) });
  if (!binRes.ok) {
    throw new Error(`failed to download ${assetName} (${binRes.status}) from ${assetUrl}`);
  }
  const buf = Buffer.from(await binRes.arrayBuffer());
  const actualHash = createHash("sha256").update(buf).digest("hex");
  if (actualHash !== expectedHash) {
    throw new Error(
      `SHA-256 mismatch for ${assetName}: expected ${expectedHash}, got ${actualHash}`,
    );
  }

  await mkdir(dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp.${process.pid}.${Date.now()}`;
  try {
    await writeFile(tmpPath, buf);
    if (process.platform !== "win32") {
      await chmod(tmpPath, 0o755);
    }
    await rename(tmpPath, destPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }

  logger?.info?.(`[dsh-agent-trace-viewer] verified and cached ${assetName} at ${destPath}`);
  return destPath;
}

function allocateFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolvePort(port);
      });
    });
  });
}

async function waitForHealth(baseUrl, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch {
      // Wait for server socket
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

class TraceViewerRunner {
  constructor(logger) {
    this.logger = logger;
    this.child = null;
    this.url = null;
    this.lastError = null;
    this.starting = null;
    this.disposed = false;
  }

  async ensureStarted() {
    if (this.disposed) {
      return { ok: false, url: null, error: "plugin disposed" };
    }
    if (this.child && this.url && this.child.exitCode === null && !this.child.killed) {
      return { ok: true, url: this.url, error: null };
    }
    if (this.starting) return this.starting;

    this.starting = this.#startInternal().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  async #startInternal() {
    let binPath = resolveBinaryPath();
    if (!binPath) {
      try {
        binPath = await downloadReleaseBinary(this.logger);
      } catch (err) {
        const legacyCache = join(resolveDshHome(), "cache", "agent-trace-viewer", EXE_NAME);
        if (existsSync(legacyCache)) {
          this.logger?.warn?.(
            `[dsh-agent-trace-viewer] release download failed (${err?.message || String(err)}); falling back to cached ${legacyCache}`,
          );
          binPath = legacyCache;
        } else {
          const msg = `agent-trace-viewer binary not found (${EXE_NAME}) and download failed: ${err?.message || String(err)}. You can set AGENT_TRACE_VIEWER_BIN manually.`;
          this.lastError = msg;
          this.logger?.warn?.(`[dsh-agent-trace-viewer] ${msg}`);
          return { ok: false, url: null, error: msg };
        }
      }
    }

    let port;
    try {
      port = await allocateFreePort();
    } catch (err) {
      const msg = `failed to allocate local port: ${err?.message || String(err)}`;
      this.lastError = msg;
      return { ok: false, url: null, error: msg };
    }

    const addr = `127.0.0.1:${port}`;
    const baseUrl = `http://${addr}`;
    const dataDir = join(resolveDshHome(), "storages", "agent-trace-viewer");
    const args = [
      "serve",
      "--addr",
      addr,
      "--host-source",
      "DEEPSEEK_DSH",
      "--data-dir",
      dataDir,
    ];

    const child = spawn(binPath, args, {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });

    let stderrBuf = "";
    child.stderr?.on("data", (chunk) => {
      stderrBuf += chunk.toString("utf8");
      if (stderrBuf.length > 2000) stderrBuf = stderrBuf.slice(-2000);
    });

    child.on("error", (err) => {
      this.lastError = err?.message || String(err);
      this.logger?.error?.(`[dsh-agent-trace-viewer] process error: ${this.lastError}`);
    });

    child.on("exit", (code) => {
      if (this.child === child) {
        this.child = null;
        this.url = null;
      }
      if (!this.disposed && code !== 0 && code !== null) {
        this.lastError = stderrBuf.trim() || `process exited with code ${code}`;
      }
    });

    this.child = child;
    this.url = baseUrl;
    this.lastError = null;

    const healthy = await waitForHealth(baseUrl, 6000);
    if (!healthy) {
      const msg = stderrBuf.trim() || `timed out waiting for ${baseUrl}/api/health`;
      this.lastError = msg;
      this.stop();
      return { ok: false, url: null, error: msg };
    }

    this.logger?.info?.(`[dsh-agent-trace-viewer] listening at ${baseUrl}`);
    return { ok: true, url: baseUrl, error: null };
  }

  async restart() {
    this.stop();
    return this.ensureStarted();
  }

  stop() {
    const child = this.child;
    this.child = null;
    this.url = null;
    if (child && !child.killed && child.exitCode === null) {
      try {
        child.kill();
      } catch {
        // Ignore already exited
      }
    }
  }

  dispose() {
    this.disposed = true;
    this.stop();
  }
}

class AgentTraceViewerService extends TypertRemoteService {
  constructor(ctx, runner) {
    super(ctx, "agentTraceViewer");
    this.runner = runner;
  }

  async status() {
    return this.runner.ensureStarted();
  }

  async restart() {
    return this.runner.restart();
  }
}

export function apply(ctx) {
  const runner = new TraceViewerRunner(ctx.logger);
  new AgentTraceViewerService(ctx, runner);
  ctx.effect(() => ctx.typert.register(MANIFEST), "dsh-agent-trace-viewer: typert manifest");
  ctx.effect(() => () => runner.dispose(), "dsh-agent-trace-viewer: stop backend");
}
