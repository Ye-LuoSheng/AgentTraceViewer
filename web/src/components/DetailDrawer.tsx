import React, { useState } from 'react';
import { kindLabel, statusLabel, type Messages } from '../i18n';
import {
  formatDuration,
  formatTokens,
  isNodeFailed,
  nodeAccent,
  sourceLabel,
  type GraphNode,
} from '../types';

interface DetailDrawerProps {
  node: GraphNode;
  messages: Messages;
  canOpenFile?: boolean;
  onOpenFile?: (path: string) => void;
  onClose: () => void;
}

export const DetailDrawer: React.FC<DetailDrawerProps> = ({
  node,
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
          {node.badgeLabel || kindLabel(node.kind, m)}
        </span>
        <h2 title={node.title}>{node.title || m.detailTitle}</h2>
        <button className="icon-btn" title={m.closeDetail} onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="detail-body">
        {node.plainExplanation && (
          <div className="detail-explain">{node.plainExplanation}</div>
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
          <div className="code-section">
            <div className="code-section-head">
              <span>{m.fieldCommand}</span>
              <button
                className="mini-btn"
                onClick={() => copyText('cmd', node.commandRaw)}
              >
                {copiedKey === 'cmd' ? m.copied : m.copyCommand}
              </button>
            </div>
            <pre className="code-block">{node.commandRaw}</pre>
          </div>
        )}

        <div className="code-section">
          <div className="code-section-head">
            <span>{m.fieldOutput}</span>
            {outputText && (
              <button
                className="mini-btn"
                onClick={() => copyText('out', outputText)}
              >
                {copiedKey === 'out' ? m.copied : m.copyOutput}
              </button>
            )}
          </div>
          {outputText ? (
            <pre className="code-block">{outputText}</pre>
          ) : (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {m.noOutputPreview}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
