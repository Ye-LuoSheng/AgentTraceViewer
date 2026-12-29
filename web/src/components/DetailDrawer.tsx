import React, { useState } from 'react';
import { kindLabel, statusLabel, type Lang, type Messages } from '../i18n';
import { localizeNode } from '../localize';
import {
  formatDuration,
  formatTokens,
  isNodeFailed,
  nodeAccent,
  sourceLabel,
  type GraphNode,
} from '../types';
import { CodeBlock } from './CodeBlock';

interface DetailDrawerProps {
  node: GraphNode;
  lang: Lang;
  messages: Messages;
  canOpenFile?: boolean;
  onOpenFile?: (path: string) => void;
  onClose: () => void;
}

export const DetailDrawer: React.FC<DetailDrawerProps> = ({
  node,
  lang,
  messages: m,
  canOpenFile,
  onOpenFile,
  onClose,
}) => {
  const [copiedKey, setCopiedKey] = useState<string>('');

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1500);
    } catch {
      // Fallback for restricted clipboard environments
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1500);
    }
  };

  const loc = localizeNode(node, lang, m);
  const accent = nodeAccent(node);
  const failed = isNodeFailed(node);
  const dur = formatDuration(node.durationMs);
  const totalTokens = node.inputTokens + node.outputTokens;
  const outputText = node.stdoutPreview || node.promptText || '';

  return (
    <aside className="detail-drawer">
      <div className="detail-header">
        <span
          className="node-badge"
          style={{ background: `${accent}26`, color: accent }}
        >
          {loc.badgeLabel || kindLabel(node.kind, m)}
        </span>
        <h2 title={loc.title}>{loc.title || m.detailTitle}</h2>
        <button className="icon-btn" title={m.closeDetail} onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="detail-body">
        {loc.plainExplanation && (
          <div className="detail-explain">{loc.plainExplanation}</div>
        )}

        <div className="meta-grid">
          <span className="meta-key">{m.fieldKind}</span>
          <span className="meta-val">{kindLabel(node.kind, m)}</span>

          <span className="meta-key">{m.fieldSource}</span>
          <span className="meta-val">{sourceLabel(node.source)}</span>

          <span className="meta-key">{m.fieldStatus}</span>
          <span
            className="meta-val"
            style={{ color: failed ? '#ef4444' : node.status === 'RUNNING' ? '#10b981' : undefined, fontWeight: 600 }}
          >
            {statusLabel(node.status, m)}
          </span>

          {node.toolName && (
            <>
              <span className="meta-key">{m.fieldTool}</span>
              <span className="meta-val mono">{node.toolName}</span>
            </>
          )}

          {dur && (
            <>
              <span className="meta-key">{m.fieldDuration}</span>
              <span className="meta-val mono">{dur}</span>
            </>
          )}

          {node.exitCode !== null && node.exitCode !== undefined && (
            <>
              <span className="meta-key">{m.fieldExitCode}</span>
              <span
                className="meta-val mono"
                style={{ color: node.exitCode === 0 ? '#10b981' : '#ef4444' }}
              >
                {node.exitCode}
              </span>
            </>
          )}

          {(node.hasUsage || totalTokens > 0) && (
            <>
              <span className="meta-key">{m.fieldTokens}</span>
              <span className="meta-val mono">
                {m.tokenBreakdown(
                  formatTokens(node.inputTokens),
                  formatTokens(node.outputTokens),
                  formatTokens(node.cacheReadTokens),
                )}
              </span>
            </>
          )}

          {node.cwd && (
            <>
              <span className="meta-key">{m.fieldCwd}</span>
              <span className="meta-val mono">{node.cwd}</span>
            </>
          )}

          {node.targetPath && (
            <>
              <span className="meta-key">{m.fieldPath}</span>
              <span className="meta-val mono">
                {node.targetPath}
                <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                  <button
                    className="mini-btn"
                    onClick={() => copyText('path', node.targetPath)}
                  >
                    {copiedKey === 'path' ? m.copied : m.copyPath}
                  </button>
                  {canOpenFile && onOpenFile && (
                    <button
                      className="mini-btn"
                      onClick={() => onOpenFile(node.targetPath)}
                    >
                      {m.openInSidePane}
                    </button>
                  )}
                </div>
              </span>
            </>
          )}
        </div>

        {node.commandRaw && (
          <CodeBlock
            title={m.fieldCommand}
            code={node.commandRaw}
            variant="command"
            copyLabel={m.copyCommand}
            copiedLabel={m.copied}
            revealLabel={m.revealSecret}
            hideLabel={m.hideSecret}
            copied={copiedKey === 'cmd'}
            onCopy={() => copyText('cmd', node.commandRaw)}
          />
        )}

        {outputText ? (
          <CodeBlock
            title={m.fieldOutput}
            code={outputText}
            variant="output"
            copyLabel={m.copyOutput}
            copiedLabel={m.copied}
            revealLabel={m.revealSecret}
            hideLabel={m.hideSecret}
            copied={copiedKey === 'out'}
            onCopy={() => copyText('out', outputText)}
          />
        ) : (
          <div className="code-section">
            <div className="code-section-head">
              <span>{m.fieldOutput}</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {m.noOutputPreview}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
