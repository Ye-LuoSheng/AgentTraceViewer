import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const binDir = path.dirname(fileURLToPath(import.meta.url));
const exeName = process.platform === 'win32' ? 'agent-trace-viewer.exe' : 'agent-trace-viewer';
const exePath = path.join(binDir, exeName);

// Strip --data-dir <val> when <val> still contains an unexpanded ${...} placeholder.
const rawArgs = process.argv.slice(2);
const args = [];
for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === '--data-dir' && i + 1 < rawArgs.length && /\$\{[^}]+\}/.test(rawArgs[i + 1])) {
    i++;
    continue;
  }
  if (arg.startsWith('--data-dir=') && /\$\{[^}]+\}/.test(arg.slice('--data-dir='.length))) {
    continue;
  }
  args.push(arg);
}

const child = spawn(exePath, args, {
  stdio: 'inherit',
  windowsHide: true,
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!child.killed) child.kill(sig);
  });
}

child.on('error', (err) => {
  console.error(`agent-trace-viewer launcher failed: ${err.message}`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
