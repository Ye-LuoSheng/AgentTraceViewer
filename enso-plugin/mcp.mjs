import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const EXE_NAME = process.platform === 'win32' ? 'agent-trace-viewer.exe' : 'agent-trace-viewer';
const PKG_VERSION = (() => {
  try {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'enso-plugin.json'), 'utf8'));
    return typeof manifest.version === 'string' && manifest.version.trim()
      ? manifest.version.trim()
      : '0.2.5';
  } catch {
    return '0.2.5';
  }
})();

const dataRoot =
  process.env.ENSO_PLUGIN_DATA ||
  resolve(ROOT, '..', '..', '..', 'data', 'yeluosheng.agenttrace');

const candidates = [
  process.env.AGENT_TRACE_VIEWER_BIN,
  resolve(ROOT, '..', 'bin', EXE_NAME),
  join(ROOT, 'bin', EXE_NAME),
  join(dataRoot, 'bin', `v${PKG_VERSION}`, EXE_NAME),
].filter(Boolean);

const binPath = candidates.find((p) => existsSync(p));
if (!binPath) {
  process.stderr.write(
    `[agent-trace-viewer] 未找到后端二进制 (${EXE_NAME})。请在 EnsoCode 侧栏打开「Agent Trace」并点击「下载并启动」，或设置环境变量 AGENT_TRACE_VIEWER_BIN。\n`,
  );
  process.exit(1);
}

const child = spawn(binPath, ['mcp', '--read-only', '--data-dir', join(dataRoot, 'data')], {
  stdio: 'inherit',
  windowsHide: true,
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
