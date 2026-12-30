import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const EXE_NAME = process.platform === 'win32' ? 'agent-trace-viewer.exe' : 'agent-trace-viewer';
const PKG_VERSION = (() => {
  try {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'enso-plugin.json'), 'utf8'));
    return typeof manifest.version === 'string' && manifest.version.trim()
      ? manifest.version.trim()
      : '0.2.2';
  } catch {
    return '0.2.2';
  }
})();
const RELEASE_BASE_URL = (
  process.env.AGENT_TRACE_VIEWER_RELEASE_BASE ||
  'https://github.com/Ye-LuoSheng/AgentTraceViewer/releases/download'
).replace(/\/+$/, '');
const MAX_IPC_BYTES = 900 * 1024;

let child = null;
let serverUrl = null;
let starting = null;
let lastError = null;
let disposed = false;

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

function versionedBinPath(dataDir) {
  return join(dataDir, 'bin', `v${PKG_VERSION}`, EXE_NAME);
}

function resolveBinaryPath(dataDir) {
  const candidates = [
    process.env.AGENT_TRACE_VIEWER_BIN,
    resolve(ROOT, '..', 'bin', EXE_NAME),
    join(ROOT, 'bin', EXE_NAME),
    dataDir ? versionedBinPath(dataDir) : null,
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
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

async function downloadReleaseBinary(dataDir) {
  if (!dataDir) {
    throw new Error('插件数据目录不可用，无法保存后端二进制');
  }
  const assetName = resolveReleaseAssetName();
  if (!assetName) {
    throw new Error(
      `暂不支持当前平台 ${process.platform}/${process.arch} 的预构建包，请自行编译后设置 AGENT_TRACE_VIEWER_BIN`,
    );
  }
  const tagBase = `${RELEASE_BASE_URL}/v${PKG_VERSION}`;
  const sumsUrl = `${tagBase}/SHA256SUMS.txt`;
  const sumsRes = await fetch(sumsUrl, { signal: AbortSignal.timeout(15000) });
  if (!sumsRes.ok) {
    throw new Error(`获取校验文件失败（HTTP ${sumsRes.status}）：${sumsUrl}`);
  }
  const expectedHash = parseSha256Sums(await sumsRes.text(), assetName);
  if (!expectedHash) {
    throw new Error(`SHA256SUMS.txt 中未找到 ${assetName}`);
  }

  const assetUrl = `${tagBase}/${assetName}`;
  const binRes = await fetch(assetUrl, { signal: AbortSignal.timeout(100000) });
  if (!binRes.ok) {
    throw new Error(`下载 ${assetName} 失败（HTTP ${binRes.status}）：${assetUrl}`);
  }
  const buf = Buffer.from(await binRes.arrayBuffer());
  const actualHash = createHash('sha256').update(buf).digest('hex');
  if (actualHash !== expectedHash) {
    throw new Error(`SHA-256 校验失败：期望 ${expectedHash}，实际 ${actualHash}`);
  }

  const destPath = versionedBinPath(dataDir);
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

async function waitForHealth(baseUrl, timeoutMs = 8000) {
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

function stopServer() {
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

async function ensureServer(dataDir) {
  if (disposed) {
    return setupPayload({ error: 'plugin disposed' });
  }
  if (child && serverUrl && child.exitCode === null && !child.killed) {
    return setupPayload({ ready: true, installed: true, url: serverUrl, error: null });
  }
  if (starting) return starting;

  starting = (async () => {
    const binPath = resolveBinaryPath(dataDir);
    if (!binPath) {
      lastError = null;
      return setupPayload({ ready: false, installed: false, url: null, error: null });
    }

    let port;
    try {
      port = await allocateFreePort();
    } catch (err) {
      lastError = `无法分配本地端口：${err?.message || String(err)}`;
      return setupPayload({ ready: false, installed: true, url: null, error: lastError });
    }

    const addr = `127.0.0.1:${port}`;
    const baseUrl = `http://${addr}`;
    const dbDir = join(dataDir, 'data');
    await mkdir(dbDir, { recursive: true });

    let stderrBuf = '';
    const proc = spawn(binPath, ['serve', '--addr', addr, '--data-dir', dbDir], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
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
      }
      if (!disposed && code !== 0 && code !== null) {
        lastError = stderrBuf.trim() || `process exited with code ${code}`;
      }
    });

    child = proc;
    serverUrl = baseUrl;
    lastError = null;

    const ok = await waitForHealth(baseUrl, 8000);
    if (!ok) {
      lastError = stderrBuf.trim() || `等待 ${baseUrl}/api/health 超时`;
      stopServer();
      return setupPayload({ ready: false, installed: true, url: null, error: lastError });
    }
    return setupPayload({ ready: true, installed: true, url: baseUrl, error: null });
  })().finally(() => {
    starting = null;
  });

  return starting;
}

function compactGraphPayload(data) {
  if (!data || typeof data !== 'object') return data;
  const serialized = JSON.stringify(data);
  if (Buffer.byteLength(serialized, 'utf8') <= MAX_IPC_BYTES) return data;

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

export function activate(enso) {
  disposed = false;
  process.env.ENSO_PLUGIN_DATA ||= enso.dataDir;
  let installing = null;

  enso.renderer.handle('status', () => ensureServer(enso.dataDir));

  enso.renderer.handle('install', async () => {
    installing ??= downloadReleaseBinary(enso.dataDir).finally(() => {
      installing = null;
    });
    try {
      await installing;
      lastError = null;
    } catch (err) {
      lastError = err?.message || String(err);
      return setupPayload({ ready: false, installed: false, url: null, error: lastError });
    }
    return ensureServer(enso.dataDir);
  });

  enso.renderer.handle('restart', async () => {
    stopServer();
    return ensureServer(enso.dataDir);
  });

  enso.renderer.handle('openExternal', async () => {
    const st = await ensureServer(enso.dataDir);
    if (!st.ready || !st.url) {
      throw Object.assign(new Error(st.error || '本地服务尚未就绪'), {
        code: 'BACKEND_NOT_READY',
        expected: true,
      });
    }
    await enso.ui.openExternal(st.url);
    return { ok: true, url: st.url };
  });

  enso.renderer.handle('api', async (args) => {
    const path = String(args?.path ?? '');
    if (!path.startsWith('/api/') || path.includes('..') || path.includes('\\')) {
      throw Object.assign(new Error('invalid api path'), { code: 'INVALID_ARGS', expected: true });
    }
    const method = String(args?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      throw Object.assign(new Error('unsupported method'), { code: 'INVALID_ARGS', expected: true });
    }
    const st = await ensureServer(enso.dataDir);
    if (!st.ready || !st.url) {
      throw Object.assign(new Error(st.error || '后端尚未安装或启动'), {
        code: 'BACKEND_NOT_READY',
        expected: true,
      });
    }
    const init = {
      method,
      headers: method === 'POST' ? { 'content-type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(args?.body ?? {}) : undefined,
      signal: AbortSignal.timeout(25000),
    };
    const res = await fetch(`${st.url}${path}`, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), {
        code: 'API_ERROR',
        expected: true,
      });
    }
    return compactGraphPayload(data);
  });
}

export function deactivate() {
  disposed = true;
  stopServer();
}
