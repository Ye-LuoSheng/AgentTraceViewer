import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXE_NAME = process.platform === 'win32' ? 'agent-trace-viewer.exe' : 'agent-trace-viewer';
const PKG_VERSION = '0.2.4';
const RELEASE_BASE_URL = 'https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/download';
const PINNED_SHA256 = Object.freeze({
  'agent-trace-viewer-windows-amd64.exe':
    '5cd60d839a68de682955eed721ff60f8ff0a44881d1f6839d9c3ebb92451ec44',
  'agent-trace-viewer-darwin-arm64':
    'f63e707bcef9e106d1c6f6757292d64ba752b048b52b6714aff708b1ba4d87e0',
  'agent-trace-viewer-darwin-amd64':
    '4f529333acb60cc473b31e8397dbbb74aa2c25894b05aa78afc510cb5fa0df56',
  'agent-trace-viewer-linux-amd64':
    '9cfbaa5e1852edef6eaa3301fe918e627c0f76a469425505760ac4ce90c112ab',
  'agent-trace-viewer-linux-arm64':
    '6c638db6a91bcde92a5d708c43cee2e6b425b1261aa572dd2e2a625e0754212f',
});
const MAX_IPC_BYTES = 900 * 1024;

let child = null;
let serverUrl = null;
let serverToken = null;
let starting = null;
let lastError = null;
let disposed = false;

function pluginDataRoot() {
  return process.env.ORCA_PLUGIN_DATA || join(homedir(), '.cache', 'orca-agent-trace-viewer');
}

function resolveReleaseAssetName() {
  switch (`${process.platform}/${process.arch}`) {
    case 'win32/x64':
      return 'agent-trace-viewer-windows-amd64.exe';
    case 'darwin/arm64':
      return 'agent-trace-viewer-darwin-arm64';
    case 'darwin/x64':
      return 'agent-trace-viewer-darwin-amd64';
    case 'linux/x64':
      return 'agent-trace-viewer-linux-amd64';
    case 'linux/arm64':
      return 'agent-trace-viewer-linux-arm64';
    default:
      return null;
  }
}

function versionedBinPath() {
  return join(pluginDataRoot(), 'bin', `v${PKG_VERSION}`, EXE_NAME);
}

function resolveBinaryPath() {
  const candidates = [
    process.env.AGENT_TRACE_VIEWER_BIN,
    resolve(ROOT, '..', 'bin', EXE_NAME),
    join(ROOT, 'bin', EXE_NAME),
    versionedBinPath(),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

async function downloadReleaseBinary() {
  const assetName = resolveReleaseAssetName();
  if (!assetName) {
    throw new Error(
      `Unsupported platform ${process.platform}/${process.arch} for prebuilt binary. Build from source and set AGENT_TRACE_VIEWER_BIN.`,
    );
  }
  const expectedHash = PINNED_SHA256[assetName];
  if (!expectedHash) {
    throw new Error(`No pinned SHA-256 digest configured for ${assetName} (v${PKG_VERSION}).`);
  }

  const assetUrl = `${RELEASE_BASE_URL}/v${PKG_VERSION}/${assetName}`;
  const binRes = await fetch(assetUrl, { signal: AbortSignal.timeout(100000) });
  if (!binRes.ok) {
    throw new Error(`Failed to download ${assetName} (HTTP ${binRes.status}) from ${assetUrl}`);
  }
  const buf = Buffer.from(await binRes.arrayBuffer());
  const actualHash = createHash('sha256').update(buf).digest('hex');
  if (actualHash !== expectedHash) {
    throw new Error(`SHA-256 mismatch: expected ${expectedHash}, got ${actualHash}`);
  }

  const destPath = versionedBinPath();
  await mkdir(dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp.${process.pid}.${Date.now()}`;
  try {
    await writeFile(tmpPath, buf);
    if (process.platform !== 'win32') {
      await chmod(tmpPath, 0o755);
    }
    await rename(tmpPath, destPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
  return destPath;
}

function allocateFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolvePort(port);
      });
    });
  });
}

async function waitForHealth(baseUrl, token, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) return true;
    } catch {
      // Wait for loopback listener
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

function stopServer() {
  const proc = child;
  child = null;
  serverUrl = null;
  serverToken = null;
  if (proc && !proc.killed && proc.exitCode === null) {
    try {
      proc.kill();
    } catch {
      // Ignore already exited
    }
  }
}

function setupPayload(extra = {}) {
  return {
    ready: false,
    installed: false,
    url: null,
    version: PKG_VERSION,
    assetName: resolveReleaseAssetName(),
    error: lastError,
    ...extra,
  };
}

async function ensureServer() {
  if (disposed) {
    return setupPayload({ error: 'plugin disposed' });
  }
  if (child && serverUrl && serverToken && child.exitCode === null && !child.killed) {
    return setupPayload({ ready: true, installed: true, url: null, error: null });
  }
  if (starting) return starting;

  starting = (async () => {
    const binPath = resolveBinaryPath();
    if (!binPath) {
      lastError = null;
      return setupPayload({ ready: false, installed: false, url: null, error: null });
    }

    let port;
    try {
      port = await allocateFreePort();
    } catch (err) {
      lastError = `Failed to allocate local port: ${err?.message || String(err)}`;
      return setupPayload({ ready: false, installed: true, url: null, error: lastError });
    }

    const addr = `127.0.0.1:${port}`;
    const baseUrl = `http://${addr}`;
    const token = randomBytes(32).toString('hex');
    const dbDir = join(pluginDataRoot(), 'data');
    await mkdir(dbDir, { recursive: true });

    let stderrBuf = '';
    const proc = spawn(binPath, ['serve', '--addr', addr, '--data-dir', dbDir], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
      env: { ...process.env, AGENT_TRACE_VIEWER_AUTH_TOKEN: token },
    });
    proc.stderr?.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      if (stderrBuf.length > 2000) stderrBuf = stderrBuf.slice(-2000);
    });
    proc.on('error', (err) => {
      lastError = err?.message || String(err);
    });
    proc.on('exit', (code) => {
      if (child === proc) {
        child = null;
        serverUrl = null;
        serverToken = null;
      }
      if (!disposed && code !== 0 && code !== null) {
        lastError = stderrBuf.trim() || `process exited with code ${code}`;
      }
    });

    child = proc;
    serverUrl = baseUrl;
    serverToken = token;
    lastError = null;

    const ok = await waitForHealth(baseUrl, token, 8000);
    if (!ok) {
      lastError = stderrBuf.trim() || `Timed out waiting for ${baseUrl}/api/health`;
      stopServer();
      return setupPayload({ ready: false, installed: true, url: null, error: lastError });
    }
    return setupPayload({ ready: true, installed: true, url: null, error: null });
  })().finally(() => {
    starting = null;
  });

  return starting;
}

function compactGraphPayload(data) {
  if (!data || typeof data !== 'object') return data;
  if (Buffer.byteLength(JSON.stringify(data), 'utf8') <= MAX_IPC_BYTES) return data;

  const trimNode = (node) => {
    if (!node || typeof node !== 'object') return node;
    const out = { ...node };
    if (typeof out.stdoutPreview === 'string' && out.stdoutPreview.length > 280) {
      out.stdoutPreview = out.stdoutPreview.slice(0, 280) + '…';
    }
    if (typeof out.commandRaw === 'string' && out.commandRaw.length > 280) {
      out.commandRaw = out.commandRaw.slice(0, 280) + '…';
    }
    return out;
  };

  const next = { ...data };
  if (Array.isArray(next.allNodes)) next.allNodes = next.allNodes.map(trimNode);
  if (next.layout && Array.isArray(next.layout.nodes)) {
    next.layout = { ...next.layout, nodes: next.layout.nodes.map(trimNode) };
  }
  return next;
}

/** @type {import('orca/worker').Activate} */
export default async function activate(orca) {
  disposed = false;
  let installing = null;

  const onExit = () => stopServer();
  process.once('exit', onExit);

  orca.panels.handle('trace.status', () => ensureServer());

  orca.panels.handle('trace.install', async (params) => {
    if (params?.confirmed !== true) {
      throw Object.assign(new Error('Explicit confirmation required before downloading backend binary'), {
        code: 'invalid_params',
      });
    }
    installing ??= downloadReleaseBinary().finally(() => {
      installing = null;
    });
    try {
      await installing;
      lastError = null;
    } catch (err) {
      lastError = err?.message || String(err);
      return setupPayload({ ready: false, installed: false, url: null, error: lastError });
    }
    return ensureServer();
  });

  orca.panels.handle('trace.restart', async () => {
    stopServer();
    return ensureServer();
  });

  orca.panels.handle('trace.api', async (params) => {
    const path = String(params?.path ?? '');
    if (!path.startsWith('/api/') || path.includes('..') || path.includes('\\')) {
      throw Object.assign(new Error('Invalid api path'), { code: 'invalid_params' });
    }
    const method = String(params?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      throw Object.assign(new Error('Unsupported HTTP method'), { code: 'invalid_params' });
    }
    const st = await ensureServer();
    if (!st.ready || !serverUrl || !serverToken) {
      throw Object.assign(new Error(st.error || 'Backend is not installed or running'), {
        code: 'unavailable',
      });
    }
    const headers = { authorization: `Bearer ${serverToken}` };
    if (method === 'POST') headers['content-type'] = 'application/json';
    const init = {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(params?.body ?? {}) : undefined,
      signal: AbortSignal.timeout(25000),
    };
    const res = await fetch(`${serverUrl}${path}`, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), {
        code: 'action_failed',
      });
    }
    return compactGraphPayload(data);
  });

  return () => {
    disposed = true;
    process.removeListener('exit', onExit);
    stopServer();
  };
}
