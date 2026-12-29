import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, FileCode2, FileDiff, Search, X } from 'lucide-react';
import { useGlideIndicator } from '../hooks/useGlideIndicator';
import type { Lang, Messages } from '../i18n';
import { localizeNode } from '../localize';
import {
  ToolCategory,
  compactPath,
  formatDuration,
  isNodeFailed,
  type GraphNode,
} from '../types';
import { CodeBlock } from './CodeBlock';

interface FilesViewProps {
  nodes: GraphNode[];
  lang: Lang;
  messages: Messages;
  canOpenFile?: boolean;
  onOpenFile?: (path: string) => void;
  onSelectNode: (nodeId: string) => void;
}

interface FileEntry {
  path: string;
  base: string;
  writeCount: number;
  readCount: number;
  totalDurMs: number;
  failed: boolean;
  steps: GraphNode[];
}

function getBaseName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || p;
}

export const FilesView: React.FC<FilesViewProps> = ({
  nodes,
  lang,
  messages: m,
  canOpenFile,
  onOpenFile,
  onSelectNode,
}) => {
  const [query, setQuery] = useState('');
  const [includeReads, setIncludeReads] = useState(false);
  const [selectedPath, setSelectedPath] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const glide = useGlideIndicator<HTMLDivElement>();

  const files = useMemo<FileEntry[]>(() => {
    const map = new Map<string, FileEntry>();
    for (const n of nodes) {
      if (n.kind !== 'TOOL' || !n.targetPath.trim()) continue;
      const isW = n.category === ToolCategory.FileWrite;
      const isR = n.category === ToolCategory.FileRead;
      if (!isW && !(includeReads && isR)) continue;
      const p = n.targetPath.trim();
      let entry = map.get(p);
      if (!entry) {
        entry = {
          path: p,
          base: getBaseName(p),
          writeCount: 0,
          readCount: 0,
          totalDurMs: 0,
          failed: false,
          steps: [],
        };
        map.set(p, entry);
      }
      if (isW) entry.writeCount++;
      if (isR) entry.readCount++;
      if (n.durationMs > 0) entry.totalDurMs += n.durationMs;
      if (isNodeFailed(n)) entry.failed = true;
      entry.steps.push(n);
    }

    const q = query.trim().toLowerCase();
    const list = Array.from(map.values()).filter((f) =>
      q ? f.path.toLowerCase().includes(q) || f.base.toLowerCase().includes(q) : true,
    );
    list.sort((a, b) => {
      if (b.writeCount !== a.writeCount) return b.writeCount - a.writeCount;
      if (b.readCount !== a.readCount) return b.readCount - a.readCount;
      return a.path.localeCompare(b.path);
    });
    for (const f of list) {
      f.steps.sort((a, b) => a.turnNumber - b.turnNumber || a.stepNumber - b.stepNumber);
    }
    return list;
  }, [nodes, includeReads, query]);

  const activeFile = useMemo(() => {
    if (!files.length) return null;
    return files.find((f) => f.path === selectedPath) ?? files[0];
  }, [files, selectedPath]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1500);
  };

  return (
    <div className="panel-view">
      <div className="panel-toolbar">
        <div className="panel-toolbar-left">
          <div className="conv-toolbar-search">
            <Search size={12} className="canvas-search-icon" style={{ left: 8 }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={m.filesSearchPlaceholder}
            />
            {query && (
              <button
                type="button"
                className="canvas-search-clear"
                onClick={() => setQuery('')}
              >
                <X size={11} />
              </button>
            )}
          </div>
          <span className="filter-match-count">{m.filesCount(files.length)}</span>
        </div>

        <div className="panel-toolbar-right">
          <button
            type="button"
            className={`mini-filter-pill${includeReads ? ' active' : ''}`}
            onClick={() => setIncludeReads((v) => !v)}
          >
            {includeReads ? m.filesWritesAndReads : m.filesWritesOnly}
          </button>
        </div>
      </div>

      {files.length === 0 ? (
        <div className="panel-empty">{m.filesEmpty}</div>
      ) : (
        <div className="files-shell">
          <aside className="files-sidebar">
            <div
              className="files-list"
              ref={glide.listRef}
              onMouseLeave={glide.onListLeave}
            >
              <div className="glide-pill" style={glide.glideStyle} aria-hidden="true" />
              {files.map((f) => {
                const isActive = activeFile?.path === f.path;
                return (
                  <button
                    key={f.path}
                    type="button"
                    className={`file-list-item${isActive ? ' selected' : ''}${f.failed ? ' failed' : ''}`}
                    onMouseEnter={(e) => glide.onItemEnter(e.currentTarget)}
                    onClick={() => setSelectedPath(f.path)}
                  >
                    <div className="file-item-top">
                      {f.writeCount > 0 ? (
                        <FileDiff size={13} style={{ color: '#f59e0b', flexShrink: 0 }} />
                      ) : (
                        <FileCode2 size={13} style={{ color: '#38bdf8', flexShrink: 0 }} />
                      )}
                      <span className="file-item-name" title={f.path}>
                        {f.base}
                      </span>
                      <span className="conv-step-count">×{f.writeCount + f.readCount}</span>
                    </div>
                    <div className="file-item-sub">
                      <span className="file-item-dir">{compactPath(f.path)}</span>
                      {f.failed && <span className="node-pill fail">{m.statusFailed}</span>}
                      {f.totalDurMs > 0 && (
                        <span className="tabular-nums">{formatDuration(f.totalDurMs)}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {activeFile && (
            <section className="files-detail">
              <div className="files-detail-head">
                <div className="files-detail-path" title={activeFile.path}>
                  {activeFile.path}
                </div>
                <div className="files-detail-actions">
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => copyText('path', activeFile.path)}
                  >
                    {copiedKey === 'path' ? <Check size={11} /> : <Copy size={11} />}
                    <span>{copiedKey === 'path' ? m.copied : m.copyPath}</span>
                  </button>
                  {canOpenFile && onOpenFile && (
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => onOpenFile(activeFile.path)}
                    >
                      <ExternalLink size={11} />
                      <span>{m.openInSidePane}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="files-steps">
                {activeFile.steps.map((st) => {
                  const loc = localizeNode(st, lang, m);
                  const failed = isNodeFailed(st);
                  return (
                    <article key={st.nodeId} className={`files-step-card${failed ? ' failed' : ''}`}>
                      <div className="files-step-head">
                        <span className="conv-turn-badge">
                          T{st.turnNumber} · #{st.stepNumber}
                        </span>
                        <span className="files-step-title">{loc.title}</span>
                        {st.durationMs > 0 && (
                          <span className="node-pill tabular-nums">{formatDuration(st.durationMs)}</span>
                        )}
                        {failed && <span className="node-pill fail">{m.statusFailed}</span>}
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() => onSelectNode(st.nodeId)}
                        >
                          {m.convViewDetail}
                        </button>
                      </div>
                      {st.commandRaw && (
                        <CodeBlock
                          title={m.fieldCommand}
                          code={st.commandRaw}
                          variant="command"
                          copyLabel={m.copyCommand}
                          copiedLabel={m.copied}
                          copied={copiedKey === `cmd:${st.nodeId}`}
                          onCopy={() => copyText(`cmd:${st.nodeId}`, st.commandRaw)}
                        />
                      )}
                      {st.stdoutPreview && (
                        <CodeBlock
                          title={m.fieldOutput}
                          code={st.stdoutPreview}
                          variant="output"
                          copyLabel={m.copyOutput}
                          copiedLabel={m.copied}
                          copied={copiedKey === `out:${st.nodeId}`}
                          onCopy={() => copyText(`out:${st.nodeId}`, st.stdoutPreview)}
                        />
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
