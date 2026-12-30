import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, rename, unlink, writeFile } from "node:fs/promises";
import net from "node:net";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { TraceSessionSummary, TraceStatus } from "../shared/trace";

const PKG_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EXE_NAME = process.platform === "win32" ? "agent-trace-viewer.exe" : "agent-trace-viewer";
const PKG_VERSION = (() => {
  try {
    const pkg = JSON.parse(readFileSync(join(PKG_DIR, "package.json"), "utf8"));
    return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version.trim() : "0.2.3";
  } catch {
    return "0.2.3";
  }
})();
const RELEASE_BASE_URL = (
  process.env.AGENT_TRACE_VIEWER_RELEASE_BASE ||
  "https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/download"
).replace(/\/+$/, "");

let child: ChildProcess | null = null;
let serverUrl: string | null = null;
let starting: Promise<TraceStatus> | null = null;
let installing: Promise<string> | null = null;
let lastError: string | null = null;

function paseoDataRoot(): string {
  const base = process.env.PASEO_HOME || join(homedir(), ".paseo");
  return join(base, "data", "agent-trace-viewer");
}

function resolveReleaseAssetName(): string | null {
  switch (`${process.platform}/${process.arch}`) {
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

function versionedBinPath(): string {
  return join(paseoDataRoot(), "bin", `v${PKG_VERSION}`, EXE_NAME);
}

function resolveBinaryPath(): string | null {
  const candidates = [
    process.env.AGENT_TRACE_VIEWER_BIN,
    resolve(PKG_DIR, "..", "bin", EXE_NAME),
    join(PKG_DIR, "bin", EXE_NAME),
    versionedBinPath(),
  ].filter((p): p is string => Boolean(p));
  return candidates.find((p) => existsSync(p)) ?? null;
}

function buildDownloadUrl(assetName: string | null): string | null {
  if (!assetName) return null;
  return `${RELEASE_BASE_URL}/v${PKG_VERSION}/${assetName}`;
}

function parseSha256Sums(text: string, assetName: string): string | null {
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

async function downloadReleaseBinary(): Promise<string> {
  const assetName = resolveReleaseAssetName();
  if (!assetName) {
    throw new Error(
      `Unsupported platform ${process.platform}/${process.arch}. Build from source and set AGENT_TRACE_VIEWER_BIN.`,
    );
  }
  const tagBase = `${RELEASE_BASE_URL}/v${PKG_VERSION}`;
  const sumsUrl = `${tagBase}/SHA256SUMS.txt`;
  const sumsRes = await fetch(sumsUrl, { signal: AbortSignal.timeout(15000) });
  if (!sumsRes.ok) {
    throw new Error(`Failed to fetch checksums (HTTP ${sumsRes.status}) from ${sumsUrl}`);
  }
  const expectedHash = parseSha256Sums(await sumsRes.text(), assetName);
  if (!expectedHash) {
    throw new Error(`Checksum for ${assetName} not found in ${sumsUrl}`);
  }

  const assetUrl = `${tagBase}/${assetName}`;
  const binRes = await fetch(assetUrl, { signal: AbortSignal.timeout(100000) });
  if (!binRes.ok) {
    throw new Error(`Failed to download ${assetName} (HTTP ${binRes.status}) from ${assetUrl}`);
  }
  const buf = Buffer.from(await binRes.arrayBuffer());
  const actualHash = createHash("sha256").update(buf).digest("hex");
  if (actualHash !== expectedHash) {
    throw new Error(`SHA-256 mismatch: expected ${expectedHash}, got ${actualHash}`);
  }

  const destPath = versionedBinPath();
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
  return destPath;
}

function allocateFreePort(): Promise<number> {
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

async function waitForHealth(baseUrl: string, timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      // Wait for local loopback socket
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

function makeStatus(overrides: Partial<TraceStatus>): TraceStatus {
  const assetName = resolveReleaseAssetName();
  return {
    ready: false,
    installed: false,
    url: null,
    version: PKG_VERSION,
    assetName,
    installPath: versionedBinPath(),
    downloadUrl: buildDownloadUrl(assetName),
    error: lastError,
    ...overrides,
  };
}

export function stopBackend(): void {
  const proc = child;
  child = null;
  serverUrl = null;
  if (proc && !proc.killed && proc.exitCode === null) {
    try {
      proc.kill();
    } catch {
      // Ignore already exited
    }
  }
}

export async function ensureBackendStarted(): Promise<TraceStatus> {
  if (child && serverUrl && child.exitCode === null && !child.killed) {
    return makeStatus({ ready: true, installed: true, url: serverUrl, error: null });
  }
  if (starting) return starting;

  starting = (async () => {
    const binPath = resolveBinaryPath();
    if (!binPath) {
      lastError = null;
      return makeStatus({ ready: false, installed: false, url: null, error: null });
    }

    let port: number;
    try {
      port = await allocateFreePort();
    } catch (err) {
      lastError = `Failed to allocate local port: ${err instanceof Error ? err.message : String(err)}`;
      return makeStatus({ ready: false, installed: true, url: null, error: lastError });
    }

    const addr = `127.0.0.1:${port}`;
    const baseUrl = `http://${addr}`;
    const dbDir = join(paseoDataRoot(), "data");
    await mkdir(dbDir, { recursive: true });

    let stderrBuf = "";
    const proc = spawn(binPath, ["serve", "--addr", addr, "--data-dir", dbDir], {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
      if (stderrBuf.length > 2000) stderrBuf = stderrBuf.slice(-2000);
    });
    proc.on("error", (err) => {
      lastError = err.message;
    });
    proc.on("exit", (code) => {
      if (child === proc) {
        child = null;
        serverUrl = null;
      }
      if (code !== 0 && code !== null) {
        lastError = stderrBuf.trim() || `Process exited with code ${code}`;
      }
    });

    child = proc;
    serverUrl = baseUrl;
    lastError = null;

    const healthy = await waitForHealth(baseUrl, 8000);
    if (!healthy) {
      lastError = stderrBuf.trim() || `Timed out waiting for ${baseUrl}/api/health`;
      stopBackend();
      return makeStatus({ ready: false, installed: true, url: null, error: lastError });
    }
    return makeStatus({ ready: true, installed: true, url: baseUrl, error: null });
  })().finally(() => {
    starting = null;
  });

  return starting;
}

export async function installAndStartBackend(): Promise<TraceStatus> {
  if (!resolveBinaryPath()) {
    installing ??= downloadReleaseBinary().finally(() => {
      installing = null;
    });
    try {
      await installing;
      lastError = null;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      return makeStatus({ ready: false, installed: false, url: null, error: lastError });
    }
  }
  return ensureBackendStarted();
}

export async function restartBackend(): Promise<TraceStatus> {
  stopBackend();
  return ensureBackendStarted();
}

export async function listTraceSessions(limit: number): Promise<{
  sessions: TraceSessionSummary[];
  runningCount: number;
}> {
  const st = await ensureBackendStarted();
  if (!st.ready || !st.url) {
    return { sessions: [], runningCount: 0 };
  }
  const res = await fetch(`${st.url}/api/sessions?limit=${encodeURIComponent(String(limit))}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Backend returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    sessions?: Array<Partial<TraceSessionSummary>>;
    runningCount?: number;
  };
  const sessions: TraceSessionSummary[] = (data.sessions ?? []).map((s) => ({
    id: String(s.id ?? ""),
    source: String(s.source ?? ""),
    title: String(s.title ?? ""),
    cwd: String(s.cwd ?? ""),
    status: String(s.status ?? ""),
    turnCount: Number(s.turnCount ?? 0),
    stepCount: Number(s.stepCount ?? 0),
    subagentCount: Number(s.subagentCount ?? 0),
    updatedAtMs: Number(s.updatedAtMs ?? 0),
  }));
  return { sessions, runningCount: Number(data.runningCount ?? 0) };
}
