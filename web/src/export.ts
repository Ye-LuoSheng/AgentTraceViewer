import type { Lang, Messages } from './i18n';
import { localizeNode } from './localize';
import {
  ToolCategory,
  formatDuration,
  formatTokens,
  isNodeFailed,
  sourceLabel,
  type GraphNode,
  type ResolvedTheme,
  type Session,
} from './types';

function safeFilename(title: string, ext: string): string {
  const clean = (title || 'agent-trace')
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
  return `${clean || 'agent-trace'}.${ext}`;
}

function downloadBlob(content: string, mime: string, filename: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHTML(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function collectSummary(nodes: GraphNode[], session: Session | null) {
  const turns = nodes
    .filter((n) => n.kind === 'TURN')
    .sort((a, b) => a.turnNumber - b.turnNumber);
  const steps = nodes.filter((n) => n.kind === 'TOOL' || n.kind === 'SERVER_OP');
  const failedSteps = steps.filter(isNodeFailed);
  const stepsByTurn = new Map<string, GraphNode[]>();
  for (const s of steps) {
    const arr = stepsByTurn.get(s.parentNodeId) ?? [];
    arr.push(s);
    stepsByTurn.set(s.parentNodeId, arr);
  }
  const fileMap = new Map<string, { path: string; writes: number; reads: number; failed: boolean }>();
  for (const s of steps) {
    if (!s.targetPath) continue;
    const isW = s.category === ToolCategory.FileWrite;
    const isR = s.category === ToolCategory.FileRead;
    if (!isW && !isR) continue;
    const cur = fileMap.get(s.targetPath) ?? { path: s.targetPath, writes: 0, reads: 0, failed: false };
    if (isW) cur.writes++;
    if (isR) cur.reads++;
    if (isNodeFailed(s)) cur.failed = true;
    fileMap.set(s.targetPath, cur);
  }
  const modifiedFiles = Array.from(fileMap.values())
    .filter((f) => f.writes > 0)
    .sort((a, b) => b.writes - a.writes || a.path.localeCompare(b.path));

  const root = nodes.find((n) => n.kind === 'SESSION' && n.delegationDepth === 0);
  const title = session?.title || root?.title || 'Agent Trace';
  const source = sourceLabel(session?.source || root?.source || '');
  const durationMs =
    root && root.durationMs > 0
      ? root.durationMs
      : turns.reduce((acc, t) => acc + (t.durationMs > 0 ? t.durationMs : 0), 0);
  const inTok = root?.inputTokens ?? turns.reduce((a, t) => a + t.inputTokens, 0);
  const outTok = root?.outputTokens ?? turns.reduce((a, t) => a + t.outputTokens, 0);
  const cacheTok = root?.cacheReadTokens ?? turns.reduce((a, t) => a + t.cacheReadTokens, 0);

  return { title, source, durationMs, inTok, outTok, cacheTok, turns, steps, failedSteps, stepsByTurn, modifiedFiles };
}

export function exportSessionMarkdown(
  session: Session | null,
  nodes: GraphNode[],
  lang: Lang,
  m: Messages,
): void {
  const s = collectSummary(nodes, session);
  const lines: string[] = [];
  lines.push(`# ${s.title}`);
  lines.push('');
  lines.push(`- **${m.fieldSource}**: ${s.source}`);
  lines.push(`- **${m.fieldDuration}**: ${formatDuration(s.durationMs) || '—'}`);
  lines.push(`- **Turns / Steps**: ${s.turns.length} / ${s.steps.length} (${s.failedSteps.length} failed)`);
  lines.push(
    `- **${m.fieldTokens}**: ${formatTokens(s.inTok + s.outTok + s.cacheTok)} (${m.tokenBreakdown(formatTokens(s.inTok), formatTokens(s.outTok), formatTokens(s.cacheTok))})`,
  );
  lines.push('');

  if (s.modifiedFiles.length > 0) {
    lines.push(`## ${lang === 'zh' ? '修改的文件' : 'Modified Files'}`);
    lines.push('');
    lines.push(`| ${lang === 'zh' ? '文件' : 'File'} | ${lang === 'zh' ? '写入次数' : 'Writes'} | ${lang === 'zh' ? '状态' : 'Status'} |`);
    lines.push('| :--- | ---: | :--- |');
    for (const f of s.modifiedFiles) {
      lines.push(`| \`${f.path}\` | ${f.writes} | ${f.failed ? 'failed' : 'ok'} |`);
    }
    lines.push('');
  }

  if (s.failedSteps.length > 0) {
    lines.push(`## ${lang === 'zh' ? '失败步骤' : 'Failed Steps'}`);
    lines.push('');
    for (const fs of s.failedSteps) {
      const loc = localizeNode(fs, lang, m);
      const exitStr = fs.exitCode !== null && fs.exitCode !== undefined ? ` (exit ${fs.exitCode})` : '';
      lines.push(`- **T${fs.turnNumber} · ${loc.title}**${exitStr}${fs.targetPath ? ` — \`${fs.targetPath}\`` : ''}`);
    }
    lines.push('');
  }

  lines.push(`## ${lang === 'zh' ? '逐轮记录' : 'Turns'}`);
  lines.push('');
  for (const t of s.turns) {
    const locT = localizeNode(t, lang, m);
    lines.push(`### ${locT.title}${t.durationMs > 0 ? ` · ${formatDuration(t.durationMs)}` : ''}`);
    if (t.promptText) {
      lines.push('');
      lines.push(`> ${t.promptText.replace(/\r?\n/g, '\n> ')}`);
    }
    const tSteps = s.stepsByTurn.get(t.nodeId) ?? [];
    if (tSteps.length > 0) {
      lines.push('');
      for (const st of tSteps) {
        const locS = localizeNode(st, lang, m);
        const flag = isNodeFailed(st) ? ' ❌' : '';
        const dur = st.durationMs > 0 ? ` (${formatDuration(st.durationMs)})` : '';
        lines.push(`- ${locS.title}${dur}${flag}`);
      }
    }
    const reply = (t.stdoutPreview || '').trim();
    if (reply && reply !== (t.promptText || '').trim()) {
      lines.push('');
      lines.push(reply);
    }
    lines.push('');
  }

  downloadBlob(lines.join('\n'), 'text/markdown;charset=utf-8', safeFilename(s.title, 'md'));
}

export function exportSessionHTML(
  session: Session | null,
  nodes: GraphNode[],
  lang: Lang,
  m: Messages,
  theme: ResolvedTheme,
): void {
  const s = collectSummary(nodes, session);
  const dark = theme === 'dark';
  const bg = dark ? '#0f131a' : '#f6f8fc';
  const card = dark ? '#161b24' : '#ffffff';
  const border = dark ? 'rgba(148,163,184,0.2)' : 'rgba(15,23,42,0.14)';
  const fg = dark ? '#e6edf3' : '#17202e';
  const muted = dark ? '#9aa6b8' : '#5b6980';
  const codeBg = dark ? '#0d1117' : '#f8fafc';

  const turnHTML = s.turns
    .map((t) => {
      const locT = localizeNode(t, lang, m);
      const tSteps = s.stepsByTurn.get(t.nodeId) ?? [];
      const stepsHTML = tSteps
        .map((st) => {
          const locS = localizeNode(st, lang, m);
          const failed = isNodeFailed(st);
          const code = st.commandRaw || st.stdoutPreview || '';
          return `<div class="step${failed ? ' fail' : ''}">
  <div class="step-head"><span>${escapeHTML(locS.title)}</span><span class="muted">${st.durationMs > 0 ? escapeHTML(formatDuration(st.durationMs)) : ''}${failed ? ' · FAIL' : ''}</span></div>
  ${code ? `<pre>${escapeHTML(code.slice(0, 1200))}</pre>` : ''}
</div>`;
        })
        .join('');
      const reply = (t.stdoutPreview || '').trim();
      const showReply = reply && reply !== (t.promptText || '').trim();
      return `<details class="turn" open>
  <summary><strong>${escapeHTML(locT.title)}</strong> <span class="muted">${escapeHTML(formatDuration(t.durationMs) || '')} · ${tSteps.length} steps</span></summary>
  ${t.promptText ? `<div class="prompt">${escapeHTML(t.promptText)}</div>` : ''}
  ${stepsHTML}
  ${showReply ? `<div class="reply"><pre>${escapeHTML(reply)}</pre></div>` : ''}
</details>`;
    })
    .join('\n');

  const filesHTML = s.modifiedFiles.length
    ? `<section class="card"><h2>${escapeHTML(lang === 'zh' ? '修改的文件' : 'Modified Files')}</h2><table><thead><tr><th>${lang === 'zh' ? '文件' : 'File'}</th><th>${lang === 'zh' ? '写入' : 'Writes'}</th></tr></thead><tbody>${s.modifiedFiles
        .map((f) => `<tr><td class="mono">${escapeHTML(f.path)}</td><td>${f.writes}${f.failed ? ' !' : ''}</td></tr>`)
        .join('')}</tbody></table></section>`
    : '';

  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHTML(s.title)} — Agent Trace</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; background: ${bg}; color: ${fg}; line-height: 1.5; }
  .wrap { max-width: 960px; margin: 0 auto; padding: 28px 20px 60px; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  h2 { margin: 0 0 10px; font-size: 15px; }
  .muted { color: ${muted}; font-size: 12px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 18px 0; }
  .card { background: ${card}; border: 1px solid ${border}; border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; }
  .kpi-val { font-family: ui-monospace, Consolas, monospace; font-size: 20px; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid ${border}; }
  .mono { font-family: ui-monospace, Consolas, monospace; word-break: break-all; }
  details.turn { background: ${card}; border: 1px solid ${border}; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; }
  details.turn summary { cursor: pointer; }
  .prompt { margin: 10px 0; padding: 9px 12px; border-left: 3px solid #3b82f6; background: ${codeBg}; border-radius: 4px; white-space: pre-wrap; font-size: 13px; }
  .step { border: 1px solid ${border}; border-radius: 8px; padding: 7px 10px; margin-top: 6px; }
  .step.fail { border-color: rgba(239,68,68,0.55); }
  .step-head { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 600; }
  .reply { margin-top: 10px; padding: 8px 10px; background: ${codeBg}; border: 1px solid ${border}; border-radius: 8px; }
  pre { margin: 6px 0 0; padding: 8px; background: ${codeBg}; border-radius: 6px; font-family: ui-monospace, Consolas, monospace; font-size: 11px; white-space: pre-wrap; word-break: break-word; overflow-x: auto; }
</style>
</head>
<body>
<div class="wrap">
  <h1>${escapeHTML(s.title)}</h1>
  <div class="muted">${escapeHTML(s.source)} · Exported by Agent Trace Viewer</div>
  <div class="kpis">
    <div class="card"><div class="muted">${escapeHTML(m.statsTotalDuration)}</div><div class="kpi-val">${escapeHTML(formatDuration(s.durationMs) || '—')}</div></div>
    <div class="card"><div class="muted">${escapeHTML(m.statsTotalTokens)}</div><div class="kpi-val">${escapeHTML(formatTokens(s.inTok + s.outTok + s.cacheTok))}</div></div>
    <div class="card"><div class="muted">Turns / Steps</div><div class="kpi-val">${s.turns.length} / ${s.steps.length}</div></div>
    <div class="card"><div class="muted">${escapeHTML(m.statsFailRate)}</div><div class="kpi-val">${s.steps.length ? ((s.failedSteps.length / s.steps.length) * 100).toFixed(1) : '0.0'}%</div></div>
  </div>
  ${filesHTML}
  ${turnHTML}
</div>
</body>
</html>`;

  downloadBlob(html, 'text/html;charset=utf-8', safeFilename(s.title, 'html'));
}
