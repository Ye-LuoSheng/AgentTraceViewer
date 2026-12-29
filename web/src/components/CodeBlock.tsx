import React, { useMemo } from 'react';
import { Check, Copy, FileDiff, FileText, Terminal } from 'lucide-react';

interface CodeBlockProps {
  title: string;
  code: string;
  variant?: 'command' | 'output';
  copyLabel: string;
  copiedLabel: string;
  copied: boolean;
  onCopy: () => void;
}

type LineKind = 'plain' | 'add' | 'del' | 'hunk' | 'meta';

function detectDiff(lines: string[]): boolean {
  let hasHunk = false;
  let hasHeader = false;
  let addCount = 0;
  let delCount = 0;
  for (const line of lines) {
    if (line.startsWith('@@ ')) {
      hasHunk = true;
      break;
    }
    if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('diff --git ')) {
      hasHeader = true;
    } else if (line.startsWith('+')) {
      addCount++;
    } else if (line.startsWith('-')) {
      delCount++;
    }
  }
  return hasHunk || (hasHeader && (addCount > 0 || delCount > 0));
}

function classifyDiffLine(line: string): LineKind {
  if (line.startsWith('@@ ')) return 'hunk';
  if (line.startsWith('diff --git ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
    return 'meta';
  }
  if (line.startsWith('+')) return 'add';
  if (line.startsWith('-')) return 'del';
  return 'plain';
}

export const CodeBlock: React.FC<CodeBlockProps> = ({
  title,
  code,
  variant = 'output',
  copyLabel,
  copiedLabel,
  copied,
  onCopy,
}) => {
  const { lines, isDiff, showGutter, truncatedCount } = useMemo(() => {
    const raw = code.split(/\r?\n/);
    const maxLines = 400;
    const sliced = raw.length > maxLines ? raw.slice(0, maxLines) : raw;
    const diffMode = detectDiff(sliced);
    return {
      lines: sliced,
      isDiff: diffMode,
      showGutter: sliced.length > 1 || diffMode,
      truncatedCount: Math.max(0, raw.length - sliced.length),
    };
  }, [code]);

  const icon = isDiff ? (
    <FileDiff size={12} />
  ) : variant === 'command' ? (
    <Terminal size={12} />
  ) : (
    <FileText size={12} />
  );

  return (
    <div className={`bui-code${isDiff ? ' is-diff' : ''}`}>
      <div className="bui-code-head">
        <span className="bui-code-title">
          {icon}
          <span>{title}</span>
          <span className="bui-code-count">
            {lines.length + truncatedCount} {lines.length + truncatedCount === 1 ? 'line' : 'lines'}
          </span>
        </span>
        <button
          type="button"
          className={`bui-code-copy${copied ? ' copied' : ''}`}
          onClick={onCopy}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          <span>{copied ? copiedLabel : copyLabel}</span>
        </button>
      </div>
      <div className="bui-code-body">
        {lines.map((line, idx) => {
          const kind: LineKind = isDiff ? classifyDiffLine(line) : 'plain';
          return (
            <div key={idx} className={`bui-code-line is-${kind}`}>
              {showGutter && <span className="bui-line-no">{idx + 1}</span>}
              <span className="bui-line-text">{line || ' '}</span>
            </div>
          );
        })}
        {truncatedCount > 0 && (
          <div className="bui-code-truncated">… +{truncatedCount} more lines</div>
        )}
      </div>
    </div>
  );
};
